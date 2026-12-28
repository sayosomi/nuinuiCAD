//! Runtime activation of compiler-owned conditional dependency edges.
//!
//! This module does not parse source or resolve names. It validates the graph
//! facts and typed controller expressions emitted by the TypeScript compiler,
//! then projects the single canonical edge set into the selected runtime
//! branch for readiness and cycle diagnostics.

use std::cell::OnceCell;
use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use serde::Deserialize;
use serde_json::Value;

use super::scalars::{
    ordinary_drawable_call_stages, validate_typed_expression_payload,
    ScalarDocumentBindingResolver, ScalarEvaluation, ScalarType, ScalarValue,
    TypedScalarExpression,
};
use super::types::{DependencyError, ElementId, EvaluationState, GeometryValueOccurrence};

#[cfg(test)]
thread_local! {
    static GEOMETRY_READINESS_CALLS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
    static GEOMETRY_READINESS_RECURSIVE_CALLS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
    static GEOMETRY_READINESS_EDGE_VISITS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
    static READINESS_EDGE_VISITS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
    static SCHEDULED_NONEMPTY_CALLS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
    static EARLY_PROJECTION_EDGE_VISITS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
    static MODULE_PREREQUISITE_EDGE_VISITS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
    static CONTROLLER_CANDIDATE_INVOCATIONS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
    static CONTROLLER_CANDIDATE_GRAPH_GUARDED_EDGE_COUNT: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
    static CONTROLLER_CANDIDATE_GRAPH_TOTAL_EDGE_COUNT: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
    static CONTROLLER_CANDIDATE_INNER_PREREQUISITE_EDGE_VISITS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
    static CONTROLLER_CANDIDATE_NONEMPTY_RESULTS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
    static CONTROLLER_CANDIDATE_EDGE_VISITS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawConditionalDependencyGraph {
    edges: Vec<RawConditionalDependencyEdge>,
    module_demand: Option<RawModuleDemand>,
    #[serde(default)]
    ordered_generated_occurrence_reads: Vec<RawOrderedGeneratedOccurrenceRead>,
    #[serde(default)]
    retained_logical_activations: Vec<RawRetainedLogicalActivation>,
    #[serde(default)]
    loop_member_demands: Vec<RawLoopMemberDemand>,
    #[serde(default)]
    conditional_frame_preparations: Vec<ConditionalFramePreparation>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct RawLoopMemberDemand {
    target: Value,
    index: Value,
    source_endpoint_id: String,
    activation: Option<RawConditionalDependencyActivation>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ConditionalFramePreparation {
    owner_element_id: String,
    producer_endpoint_id: String,
    reader_endpoint_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct RawRetainedLogicalActivation {
    edge_identity: String,
    alternatives: Vec<RawConditionalDependencyActivation>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct RawOrderedGeneratedOccurrenceRead {
    source_endpoint_id: String,
    template_element_id: String,
    index: Value,
    stage_path: Vec<String>,
    target_source_order: f64,
    activation: Option<RawConditionalDependencyActivation>,
    #[serde(default)]
    stage_fence_only: bool,
    stage_edge_kind: Option<String>,
    stage_activation: Option<RawConditionalDependencyActivation>,
}

#[derive(Debug)]
pub(crate) struct OrderedGeneratedOccurrenceRead {
    pub(crate) template_element_id: String,
    pub(crate) index: TypedScalarExpression,
    index_wire: Value,
    pub(crate) target_source_order: f64,
    stage_path: Vec<String>,
    stage_fence_only: bool,
    stage_edge_kind: Option<String>,
    activation: Option<ConditionalDependencyActivation>,
    stage_activation: Option<ConditionalDependencyActivation>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawModuleDemand {
    sparse_instance_ids: Vec<ElementId>,
    binding_owners: Vec<RawModuleDemandBindingOwner>,
    ordinary_binding_ids: Vec<String>,
    #[serde(default)]
    carry_phases: Vec<ModuleCarryPhase>,
    #[serde(default)]
    query_endpoint_ids: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawModuleDemandBindingOwner {
    binding_id: String,
    instance_id: ElementId,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Deserialize)]
#[serde(rename_all = "camelCase")]
enum ModuleCarryPhaseRole {
    Access,
    Initializer,
    Next,
}
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ModuleCarryCollectionAccess {
    pub(crate) value_id: String,
    kind: String,
    ordinal: usize,
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ModuleCarryAccessDispatch {
    binding_id: String,
    access_kind: String,
    selector_id: String,
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ModuleCarryPhaseIdentity {
    binding_id: String,
    access_endpoint_id: String,
    role: ModuleCarryPhaseRole,
    collection_access: Option<ModuleCarryCollectionAccess>,
}
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ModuleCarryPhase {
    pub(crate) binding_id: String,
    pub(crate) owner_element_id: ElementId,
    pub(crate) instance_id: Option<ElementId>,
    #[serde(default)]
    pub(crate) scalar_carry: bool,
    pub(crate) access_endpoint_id: String,
    pub(crate) initializer_endpoint_id: String,
    pub(crate) next_endpoint_id: String,
    pub(crate) collection_access: Option<ModuleCarryCollectionAccess>,
}
#[derive(Debug)]
pub(crate) struct ModuleDemandScope {
    pub(crate) sparse_instance_ids: HashSet<ElementId>,
    pub(crate) binding_owners: HashMap<String, ElementId>,
    pub(crate) ordinary_binding_ids: HashSet<String>,
    pub(crate) carry_phases: Vec<ModuleCarryPhase>,
    pub(crate) query_endpoint_ids: Vec<String>,
    carry_member_phases: HashMap<(String, String, usize), String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "kebab-case")]
enum ModuleCompletionDependency {
    SnapshotMember,
    SnapshotReader,
    EagerExport,
}

#[derive(Debug, PartialEq, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
enum ModuleDemandIndexTarget {
    Collection {
        value_id: String,
        length: Option<usize>,
    },
    Generated {
        template_element_id: ElementId,
        stage_path: Vec<String>,
    },
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawModuleDemandIndex {
    id: String,
    source_endpoint_id: String,
    expression: Value,
    target: ModuleDemandIndexTarget,
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawModuleDemandIndexRequirement {
    selector: RawModuleDemandIndex,
    ordinal: Option<usize>,
    after_guard_count: Option<usize>,
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawModuleGeneratedDemand {
    template_element_id: ElementId,
    stage_path: Vec<String>,
    loop_member_binder_id: Option<String>,
    #[serde(default)]
    singleton_loop_member: bool,
    selector: RawModuleDemandIndex,
    #[serde(default)]
    requirements: Vec<RawModuleDemandIndexRequirement>,
}
#[derive(Debug, PartialEq)]
pub(crate) struct ModuleDemandIndex {
    pub(crate) id: String,
    pub(crate) source_endpoint_id: String,
    pub(crate) expression: TypedScalarExpression,
    target: ModuleDemandIndexTarget,
}
impl ModuleDemandIndex {
    pub(crate) fn fact_key(&self) -> String {
        format!("module-index:{}", self.id)
    }
    pub(crate) fn accepts(&self, value: f64) -> bool {
        value.is_finite()
            && value >= 0.0
            && value.fract() == 0.0
            && value <= 9_007_199_254_740_991.0
            && match &self.target {
                ModuleDemandIndexTarget::Collection {
                    length: Some(length),
                    ..
                } => value < *length as f64,
                _ => true,
            }
    }
    fn selected(&self, facts: &HashMap<String, String>) -> Option<usize> {
        let value = match &self.expression {
            TypedScalarExpression::NumberLiteral { value, .. } => *value,
            _ => facts.get(&self.fact_key())?.parse::<f64>().ok()?,
        };
        self.accepts(value).then_some(value as usize)
    }
}
#[derive(Debug)]
struct ModuleDemandIndexRequirement {
    selector: Arc<ModuleDemandIndex>,
    ordinal: Option<usize>,
    after_guard_count: Option<usize>,
}
impl ModuleDemandIndexRequirement {
    fn incompatible(&self, facts: &HashMap<String, String>) -> bool {
        self.selector
            .selected(facts)
            .zip(self.ordinal)
            .is_some_and(|(selected, ordinal)| selected != ordinal)
    }
}
#[derive(Debug)]
struct ModuleGeneratedDemand {
    template_element_id: ElementId,
    stage_path: Vec<String>,
    loop_member_binder_id: Option<String>,
    singleton_loop_member: bool,
    selector: Arc<ModuleDemandIndex>,
    requirements: Vec<ModuleDemandIndexRequirement>,
}
#[derive(Debug, PartialEq, Eq, Hash)]
pub(crate) struct SelectedGeneratedOccurrence {
    pub(crate) template_element_id: ElementId,
    pub(crate) stage_path: Vec<String>,
    pub(crate) loop_member_binder_id: Option<String>,
    pub(crate) singleton_loop_member: bool,
    pub(crate) ordinal: usize,
    pub(crate) generation_endpoint_id: String,
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawConditionalDependencyEdge {
    #[serde(default)]
    kind: String,
    from: RawConditionalDependencyEndpoint,
    to: RawConditionalDependencyEndpoint,
    #[serde(default)]
    span: Option<RawConditionalDependencySpan>,
    requiredness: Option<String>,
    activation: Option<RawConditionalDependencyActivation>,
    module_completion: Option<ModuleCompletionDependency>,
    demand_index_alternatives: Option<Vec<Vec<RawModuleDemandIndexRequirement>>>,
    #[serde(default)]
    generated_selection_stage: bool,
    #[serde(default)]
    temporal_carry_demand: bool,
    #[serde(default)]
    module_carry_demand_only: bool,
    module_conservative_scheduling_owner: Option<ElementId>,
    module_carry_phase_identity: Option<ModuleCarryPhaseIdentity>,
    module_carry_access_dispatch: Option<ModuleCarryAccessDispatch>,
    #[serde(default)]
    generated_occurrence_demands: Vec<RawModuleGeneratedDemand>,
    reason: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawConditionalDependencySpan {
    start: usize,
    end: usize,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawConditionalDependencyEndpoint {
    kind: String,
    id: String,
    name: String,
    #[serde(default)]
    owner_id: Option<String>,
    #[serde(default)]
    stage_path: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawConditionalDependencyActivation {
    #[serde(default)]
    guards: Vec<RawConditionalDependencyGuard>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawConditionalDependencyGuard {
    controller_id: String,
    branch: String,
    controller_kind: Option<String>,
    static_selection: Option<String>,
    controller_expression: Option<Value>,
    controller_binder_id: Option<String>,
}

#[derive(Debug)]
struct ConditionalDependencyEdge {
    kind: String,
    from: ConditionalDependencyEndpoint,
    to: ConditionalDependencyEndpoint,
    span: Option<(usize, usize)>,
    requiredness: Option<String>,
    activation: Option<ConditionalDependencyActivation>,
    module_completion: Option<ModuleCompletionDependency>,
    reason: Option<String>,
    demand_index_alternatives: Option<Vec<Vec<ModuleDemandIndexRequirement>>>,
    generated_selection_stage: bool,
    temporal_carry_demand: bool,
    module_carry_demand_only: bool,
    module_conservative_scheduling_owner: Option<ElementId>,
    module_carry_phase_identity: Option<ModuleCarryPhaseIdentity>,
    module_carry_access_dispatch: Option<ModuleCarryAccessDispatch>,
    generated_occurrence_demands: Vec<ModuleGeneratedDemand>,
}

#[derive(Debug)]
struct ConditionalDependencyEndpoint {
    kind: String,
    id: String,
    name: String,
    owner_id: Option<String>,
    stage_path: Vec<String>,
}

#[derive(Debug)]
struct ConditionalDependencyActivation {
    guards: Vec<ConditionalDependencyGuard>,
}

#[derive(Debug)]
struct ConditionalDependencyGuard {
    controller_id: String,
    branch: String,
    controller_kind: Option<String>,
    static_selection: Option<String>,
    controller_expression: Option<TypedScalarExpression>,
    controller_binder_id: Option<String>,
}

#[derive(Debug)]
enum DependencyEndpointLocation {
    From(usize),
    To(usize),
}

#[derive(Debug)]
struct GeometryPrerequisiteNode {
    first_occurrence: DependencyEndpointLocation,
    outgoing: Vec<GeometryPrerequisiteEdge>,
}

#[derive(Debug)]
struct GeometryPrerequisiteEdge {
    edge_index: usize,
    target_index: usize,
}

#[derive(Debug)]
pub(crate) struct ConditionalDependencyGraph {
    edges: Vec<ConditionalDependencyEdge>,
    guarded_edge_indices: Vec<usize>,
    module_occurrence_edge_indices_by_from: HashMap<String, Vec<usize>>,
    geometry_prerequisite_index_by_key: HashMap<String, usize>,
    geometry_prerequisite_nodes: Vec<GeometryPrerequisiteNode>,
    module_demand: Option<ModuleDemandScope>,
    ordered_generated_occurrence_reads: HashMap<String, Vec<OrderedGeneratedOccurrenceRead>>,
    retained_logical_activations: HashMap<usize, Vec<ConditionalDependencyActivation>>,
    pub(crate) loop_member_targets: Vec<super::loop_member_runtime::LoopMemberRuntimeTarget>,
    conditional_frame_preparations: Vec<ConditionalFramePreparation>,
}

/// Execution demand over the compiler's existing active dependency graph.
pub(crate) struct ModuleDemandProjection {
    pub(crate) endpoint_ids: HashSet<String>,
    pub(crate) completion_wait_indices: Vec<usize>,
    pub(crate) pending_controller_ids: HashSet<String>,
    pub(crate) pending_controller_sources: HashSet<String>,
    pub(crate) pending_indices: HashMap<String, Arc<ModuleDemandIndex>>,
    pub(crate) generated_occurrences: HashSet<SelectedGeneratedOccurrence>,
    pub(crate) pending_generation_endpoints: HashSet<String>,
}

pub(crate) struct ActivatedConditionalDependencies {
    pub(crate) evaluation_order: Vec<ElementId>,
    pub(crate) dependency_order: Vec<String>,
    pub(crate) cycles: Vec<DependencyError>,
}

pub(crate) struct ConditionalDependencyControllerCandidate<'a> {
    pub(crate) controller_id: String,
    pub(crate) source_endpoint_id: String,
    pub(crate) controller_kind: Option<String>,
    pub(crate) expression: Option<&'a TypedScalarExpression>,
    pub(crate) branches: Vec<String>,
    pub(crate) prerequisite_endpoint_ids: Vec<String>,
    lexical_guards: &'a [ConditionalDependencyGuard],
}

struct DependencyReadinessContext<'a> {
    branch_selections: &'a HashMap<String, String>,
    resolver: &'a dyn ScalarDocumentBindingResolver,
    state: &'a EvaluationState,
    completed_element_ids: Option<&'a HashSet<ElementId>>,
    evaluated_geometry_values: &'a [bool],
    geometry_value_index_by_endpoint_id: &'a HashMap<String, usize>,
}

struct GeometryDependencyReadinessContext<'a> {
    branch_selections: &'a HashMap<String, String>,
    state: &'a EvaluationState,
    completed_element_ids: Option<&'a HashSet<ElementId>>,
}

struct GeometryPropertyReadinessContext<'a> {
    outgoing_edges: &'a HashMap<String, Vec<&'a ConditionalDependencyEdge>>,
    endpoints: &'a HashMap<String, &'a ConditionalDependencyEndpoint>,
    branch_selections: &'a HashMap<String, String>,
    resolver: &'a dyn ScalarDocumentBindingResolver,
    state: &'a EvaluationState,
    completed_element_ids: Option<&'a HashSet<ElementId>>,
    evaluated_geometry_values: &'a [bool],
    geometry_value_index_by_endpoint_id: &'a HashMap<String, usize>,
    source_order_by_binding_id: Option<&'a HashMap<String, usize>>,
}

/// Exact active data-dependency evidence for a particular generated template.
pub(super) struct GeneratedReadPrerequisite {
    pub(super) consumer: String,
    pub(super) template_id: ElementId,
    pub(super) group_id: ElementId,
    pub(super) stage_path: Vec<String>,
    /// Sparse demand proves only selected ordinals, not every generated row.
    pub(super) ordinals: Option<HashSet<usize>>,
}

/// A borrowed projection of the canonical edges, scoped to one evaluation.
/// Branch activation and all readiness state remain query-time facts.
pub(crate) struct DependencyScheduledBindingTopology<'a> {
    outgoing_edges: HashMap<String, Vec<&'a ConditionalDependencyEdge>>,
    endpoints: HashMap<String, &'a ConditionalDependencyEndpoint>,
}

pub(crate) struct DependencyScheduledBindingReadiness<'a> {
    pub(crate) candidate_binding_ids: &'a [String],
    pub(crate) source_order_by_binding_id: &'a HashMap<String, usize>,
    pub(crate) branch_selections: &'a HashMap<String, String>,
    pub(crate) resolver: &'a dyn ScalarDocumentBindingResolver,
    pub(crate) state: &'a EvaluationState,
    pub(crate) completed_element_ids: Option<&'a HashSet<ElementId>>,
    pub(crate) evaluated_geometry_values: &'a [bool],
    pub(crate) geometry_value_index_by_endpoint_id: &'a HashMap<String, usize>,
}

fn decode_module_demand_index(
    raw: RawModuleDemandIndex,
    _source: &str,
    registry: &mut HashMap<String, Arc<ModuleDemandIndex>>,
) -> Result<Arc<ModuleDemandIndex>, String> {
    if raw.id.is_empty() || raw.source_endpoint_id.is_empty() {
        return Err("invalid module demand index identity".into());
    }
    let selector = ModuleDemandIndex {
        id: raw.id,
        source_endpoint_id: raw.source_endpoint_id,
        expression: validate_typed_expression_payload(&raw.expression).map_err(|e| e.message)?,
        target: raw.target,
    };
    if let Some(existing) = registry.get(&selector.id) {
        if existing.as_ref() != &selector {
            return Err("conflicting module demand index identities".into());
        }
        return Ok(Arc::clone(existing));
    }
    let id = selector.id.clone();
    let selector = Arc::new(selector);
    registry.insert(id, Arc::clone(&selector));
    Ok(selector)
}
fn decode_module_demand_requirements(
    raw: Vec<RawModuleDemandIndexRequirement>,
    source: &str,
    registry: &mut HashMap<String, Arc<ModuleDemandIndex>>,
) -> Result<Vec<ModuleDemandIndexRequirement>, String> {
    raw.into_iter()
        .map(|requirement| {
            Ok(ModuleDemandIndexRequirement {
                selector: decode_module_demand_index(requirement.selector, source, registry)?,
                ordinal: requirement.ordinal,
                after_guard_count: requirement.after_guard_count,
            })
        })
        .collect()
}
fn decode_activation(
    raw: Option<RawConditionalDependencyActivation>,
) -> Result<Option<ConditionalDependencyActivation>, String> {
    raw.map(|raw_activation| {
        let guards = raw_activation
            .guards
            .into_iter()
            .map(|raw_guard| {
                let controller_expression = raw_guard
                    .controller_expression
                    .as_ref()
                    .map(validate_typed_expression_payload)
                    .transpose()
                    .map_err(|error| error.message)?;
                if raw_guard.controller_binder_id.as_ref().is_some_and(|id| {
                    id.is_empty()
                        || raw_guard.branch != "match:some"
                        || controller_expression.is_none()
                }) {
                    return Err("invalid optional match controller binder".to_owned());
                }
                Ok::<_, String>(ConditionalDependencyGuard {
                    controller_id: raw_guard.controller_id,
                    branch: raw_guard.branch,
                    controller_kind: raw_guard.controller_kind,
                    static_selection: raw_guard.static_selection,
                    controller_expression,
                    controller_binder_id: raw_guard.controller_binder_id,
                })
            })
            .collect::<Result<Vec<_>, _>>()?;
        Ok::<_, String>(ConditionalDependencyActivation { guards })
    })
    .transpose()
}
pub(crate) fn decode_conditional_dependency_graph(
    payload: Option<&Value>,
) -> Result<Option<ConditionalDependencyGraph>, String> {
    let Some(payload) = payload else {
        return Ok(None);
    };
    let raw: RawConditionalDependencyGraph = serde_json::from_value(payload.clone())
        .map_err(|error| format!("conditional dependency graph payload is invalid: {error}"))?;
    let mut edges = Vec::with_capacity(raw.edges.len());
    let mut demand_indices = HashMap::new();
    for raw_edge in raw.edges {
        // Completion provenance is an explicit compiler-owned wire fact.
        // A malformed role must never suppress a genuine value dependency.
        let role_is_valid = match raw_edge.module_completion {
            None => true,
            Some(ModuleCompletionDependency::SnapshotMember) => {
                raw_edge.from.kind == "module-occurrence"
                    && matches!(raw_edge.to.kind.as_str(), "element" | "geometry-value")
            }
            Some(ModuleCompletionDependency::SnapshotReader) => {
                matches!(raw_edge.from.kind.as_str(), "element" | "geometry-value")
                    && raw_edge.to.kind == "module-occurrence"
            }
            Some(ModuleCompletionDependency::EagerExport) => {
                raw_edge.from.kind == "element" && raw_edge.to.kind == "geometry-value"
            }
        };
        if !role_is_valid {
            return Err("invalid module completion dependency provenance".to_owned());
        }
        let activation = decode_activation(raw_edge.activation)?;
        let source = format!("{}:{}", raw_edge.from.kind, raw_edge.from.id);
        if raw.module_demand.is_none()
            && (raw_edge.demand_index_alternatives.is_some()
                || !raw_edge.generated_occurrence_demands.is_empty()
                || raw_edge.generated_selection_stage
                || raw_edge.temporal_carry_demand
                || raw_edge.module_carry_demand_only
                || raw_edge.module_conservative_scheduling_owner.is_some()
                || raw_edge.module_carry_phase_identity.is_some()
                || raw_edge.module_carry_access_dispatch.is_some())
        {
            return Err("module demand metadata without calculation-only scope".into());
        }
        let demand_index_alternatives = raw_edge
            .demand_index_alternatives
            .map(|alternatives| {
                alternatives
                    .into_iter()
                    .map(|requirements| {
                        decode_module_demand_requirements(
                            requirements,
                            &source,
                            &mut demand_indices,
                        )
                    })
                    .collect::<Result<Vec<_>, String>>()
            })
            .transpose()?;
        let generated_occurrence_demands=raw_edge.generated_occurrence_demands.into_iter().map(|request|{
            let selector=decode_module_demand_index(request.selector,&source,&mut demand_indices)?;
            if !matches!(&selector.target,ModuleDemandIndexTarget::Generated{template_element_id,stage_path} if template_element_id==&request.template_element_id&&stage_path==&request.stage_path){
                return Err("invalid generated occurrence demand".to_owned());
            }
            if request.loop_member_binder_id.as_ref().is_some_and(|id|id.is_empty()) ||
               request.stage_path.is_empty()!=request.loop_member_binder_id.is_some() ||
               (request.singleton_loop_member && (request.loop_member_binder_id.is_none() ||
                   !matches!(&selector.expression,TypedScalarExpression::NumberLiteral{value,..} if *value==0.0))) {
                return Err("invalid loop-member generated capture demand".to_owned());
            }
            Ok(ModuleGeneratedDemand{template_element_id:request.template_element_id,stage_path:request.stage_path,selector,
                loop_member_binder_id:request.loop_member_binder_id,singleton_loop_member:request.singleton_loop_member,
                requirements:decode_module_demand_requirements(request.requirements,&source,&mut demand_indices)?})
        }).collect::<Result<Vec<_>,String>>()?;
        edges.push(ConditionalDependencyEdge {
            kind: raw_edge.kind,
            from: ConditionalDependencyEndpoint {
                kind: raw_edge.from.kind,
                id: raw_edge.from.id,
                name: raw_edge.from.name,
                owner_id: raw_edge.from.owner_id,
                stage_path: raw_edge.from.stage_path,
            },
            to: ConditionalDependencyEndpoint {
                kind: raw_edge.to.kind,
                id: raw_edge.to.id,
                name: raw_edge.to.name,
                owner_id: raw_edge.to.owner_id,
                stage_path: raw_edge.to.stage_path,
            },
            requiredness: raw_edge.requiredness,
            span: raw_edge.span.map(|span| (span.start, span.end)),
            activation,
            module_completion: raw_edge.module_completion,
            demand_index_alternatives,
            generated_occurrence_demands,
            generated_selection_stage: raw_edge.generated_selection_stage,
            temporal_carry_demand: raw_edge.temporal_carry_demand,
            module_carry_demand_only: raw_edge.module_carry_demand_only,
            module_carry_phase_identity: raw_edge.module_carry_phase_identity,
            module_carry_access_dispatch: raw_edge.module_carry_access_dispatch,
            module_conservative_scheduling_owner: raw_edge
                .module_conservative_scheduling_owner
                .filter(|id| {
                    raw.module_demand
                        .as_ref()
                        .is_some_and(|scope| scope.sparse_instance_ids.contains(id))
                }),
            reason: raw_edge.reason,
        });
    }
    // A stage-only scheduling edge can be suppressed for demand only when
    // its exact indexed expansion request is present at the same consumer.
    let receipts = edges
        .iter()
        .flat_map(|edge| {
            edge.generated_occurrence_demands
                .iter()
                .map(move |request| {
                    (
                        endpoint_key(&edge.from),
                        request.template_element_id.clone(),
                        request.stage_path.clone(),
                    )
                })
        })
        .collect::<HashSet<_>>();
    for edge in &edges {
        if edge.generated_selection_stage
            && (edge.to.kind != "geometry-stage"
                || edge.to.owner_id.as_ref().map_or(true, |owner| {
                    !receipts.contains(&(
                        endpoint_key(&edge.from),
                        owner.clone(),
                        edge.to.stage_path.clone(),
                    ))
                }))
        {
            return Err("unproved generated stage selection dependency".into());
        }
        let guard_count = edge
            .activation
            .as_ref()
            .map_or(0, |activation| activation.guards.len());
        if edge
            .demand_index_alternatives
            .as_ref()
            .is_some_and(|alternatives| {
                alternatives.is_empty()
                    || alternatives.iter().any(|requirements| {
                        requirements.is_empty()
                            || requirements.iter().any(|r| {
                                r.after_guard_count.is_some_and(|count| count > guard_count)
                            })
                    })
            })
        {
            return Err("invalid module demand index activation path".into());
        }
    }
    let mut graph = ConditionalDependencyGraph::from_edges(edges);
    let mut loop_member_targets = HashSet::new();
    let mut loop_member_census = HashSet::new();
    for read in raw.loop_member_demands {
        if read.source_endpoint_id.is_empty() {
            return Err("missing loop-member demand source endpoint".into());
        }
        if !read.index.is_null() {
            if read
                .index
                .get("type")
                .and_then(|value| value.get("kind"))
                .and_then(Value::as_str)
                != Some("number")
            {
                return Err("invalid loop-member ordinal".into());
            }
            validate_typed_expression_payload(&read.index).map_err(|error| error.message)?;
        }
        let target = super::loop_member_runtime::LoopMemberRuntimeTarget::decode(&read.target)?;
        loop_member_census.insert((
            read.source_endpoint_id,
            target.template_element_id.clone(),
            target.binder_id.clone(),
            read.index.is_null(),
        ));
        let activation = decode_activation(read.activation)?;
        if !activation.as_ref().is_some_and(|activation| {
            activation
                .guards
                .iter()
                .any(|guard| guard.static_selection.as_deref() == Some("unselected"))
        }) {
            loop_member_targets.insert(target);
        }
    }
    for edge in &graph.edges {
        for request in &edge.generated_occurrence_demands {
            if let Some(binder) = &request.loop_member_binder_id {
                if !loop_member_census.contains(&(
                    endpoint_key(&edge.from),
                    request.template_element_id.clone(),
                    binder.clone(),
                    request.singleton_loop_member,
                )) {
                    return Err("unproved loop-member generated capture demand".into());
                }
            }
        }
    }
    graph.loop_member_targets = loop_member_targets.into_iter().collect();

    let mut preparation_ids = HashSet::new();
    let no_branches = HashMap::new();
    for candidate in raw.conditional_frame_preparations {
        let owner_key = format!("element:{}", candidate.owner_element_id);
        let reader = graph.endpoint_for_key(&candidate.reader_endpoint_id);
        let producer = graph.endpoint_for_key(&candidate.producer_endpoint_id);
        let proved_read = graph
            .geometry_prerequisite_index_by_key
            .get(&candidate.reader_endpoint_id)
            .is_some_and(|index| {
                graph.geometry_prerequisite_nodes[*index]
                    .outgoing
                    .iter()
                    .any(|read| {
                        let edge = &graph.edges[read.edge_index];
                        endpoint_key(&edge.to) == candidate.producer_endpoint_id
                            && edge.reason.is_none()
                            && !edge.temporal_carry_demand
                            && !edge.module_carry_demand_only
                            && edge.module_conservative_scheduling_owner.is_none()
                            && edge.module_completion.is_none()
                            && edge_may_be_active(edge, &no_branches)
                    })
            });
        if candidate.owner_element_id.is_empty()
            || candidate.reader_endpoint_id == owner_key
            || !graph
                .geometry_prerequisite_index_by_key
                .contains_key(&owner_key)
            || reader.is_none()
            || !producer.is_some_and(|endpoint| endpoint.kind == "geometry-value")
            || !proved_read
            || !preparation_ids.insert((
                candidate.owner_element_id.clone(),
                candidate.producer_endpoint_id.clone(),
            ))
        {
            return Err("unproved conditional frame preparation".to_owned());
        }
        graph.conditional_frame_preparations.push(candidate);
    }
    if !raw.retained_logical_activations.is_empty() {
        let identities = graph
            .edges
            .iter()
            .enumerate()
            .map(|(index, edge)| (retained_edge_identity(edge), index))
            .collect::<HashMap<_, _>>();
        for read in raw.retained_logical_activations {
            let index = identities
                .get(&read.edge_identity)
                .copied()
                .ok_or_else(|| "unproved retained logical edge".to_owned())?;
            let alternatives = read
                .alternatives
                .into_iter()
                .map(|activation| {
                    decode_activation(Some(activation)).map(|activation| activation.unwrap())
                })
                .collect::<Result<Vec<_>, _>>()?;
            if alternatives.is_empty()
                || alternatives
                    .iter()
                    .any(|activation| activation.guards.is_empty())
                || graph
                    .retained_logical_activations
                    .insert(index, alternatives)
                    .is_some()
            {
                return Err("invalid retained logical edge alternatives".into());
            }
        }
    }
    if raw.ordered_generated_occurrence_reads.len() > 100_000 {
        return Err("ordered generated occurrence read budget exceeded".into());
    }
    for read in raw.ordered_generated_occurrence_reads {
        if !["binding:", "version:", "element:"].iter().any(|prefix| {
            read.source_endpoint_id
                .strip_prefix(prefix)
                .is_some_and(|id| !id.is_empty())
        }) || read.template_element_id.is_empty()
            || read.stage_path.is_empty()
            || read.stage_path.iter().any(String::is_empty)
            || !read.target_source_order.is_finite()
            || read.target_source_order < 0.0
            || read.target_source_order.fract() != 0.0
            || read
                .index
                .get("type")
                .and_then(|value| value.get("kind"))
                .and_then(Value::as_str)
                != Some("number")
            || read.stage_fence_only
                && !matches!(
                    read.stage_edge_kind.as_deref(),
                    Some("geometry-property" | "geometry")
                )
        {
            return Err("invalid ordered generated occurrence read".into());
        }
        let index =
            validate_typed_expression_payload(&read.index).map_err(|error| error.message)?;
        graph
            .ordered_generated_occurrence_reads
            .entry(read.source_endpoint_id)
            .or_default()
            .push(OrderedGeneratedOccurrenceRead {
                template_element_id: read.template_element_id,
                index,
                index_wire: read.index,
                target_source_order: read.target_source_order,
                stage_path: read.stage_path,
                stage_fence_only: read.stage_fence_only,
                stage_edge_kind: read.stage_edge_kind,
                activation: decode_activation(read.activation)?,
                stage_activation: decode_activation(read.stage_activation)?,
            });
    }
    if demand_indices.values().any(|selector| {
        !graph
            .geometry_prerequisite_index_by_key
            .contains_key(&selector.source_endpoint_id)
    }) {
        return Err("unproved module demand index source".into());
    }
    if let Some(raw_demand) = raw.module_demand {
        let mut sparse_instance_ids = HashSet::new();
        for id in raw_demand.sparse_instance_ids {
            if id.is_empty() || !sparse_instance_ids.insert(id) {
                return Err("invalid calculation-only module instance identity".to_owned());
            }
        }
        let mut binding_owners = HashMap::new();
        for owner in raw_demand.binding_owners {
            if owner.binding_id.is_empty()
                || !sparse_instance_ids.contains(&owner.instance_id)
                || binding_owners
                    .insert(owner.binding_id, owner.instance_id)
                    .is_some()
            {
                return Err("invalid calculation-only module binding owner".to_owned());
            }
        }
        let mut ordinary_binding_ids = HashSet::new();
        for binding in raw_demand.ordinary_binding_ids {
            if binding.is_empty()
                || binding_owners.contains_key(&binding)
                || !ordinary_binding_ids.insert(binding)
            {
                return Err("invalid ordinary module-demand binding partition".into());
            }
        }
        let mut phase_ids = HashSet::new();
        let mut phase_accesses = HashSet::new();
        for phase in &raw_demand.carry_phases {
            if let Some(access) = &phase.collection_access {
                let key = encode_identity_tuple(&[
                    phase.binding_id.clone(),
                    format!("literal:{}", access.ordinal),
                    access.kind.clone(),
                ]);
                let expected = |role: &str| {
                    format!(
                        "binding:{}",
                        encode_identity_tuple(&[
                            "module-collection-carry".to_owned(),
                            key.clone(),
                            role.to_owned()
                        ])
                    )
                };
                if phase.access_endpoint_id != expected("access")
                    || phase.initializer_endpoint_id != expected("initializer")
                    || phase.next_endpoint_id != expected("next")
                {
                    return Err("invalid collection carry member phase identity".into());
                }
            }
            if phase.collection_access.is_none() {
                let expected = |role: &str| {
                    format!(
                        "binding:{}",
                        encode_identity_tuple(&[
                            "module-carry-phase".to_owned(),
                            phase.binding_id.clone(),
                            role.to_owned()
                        ])
                    )
                };
                if phase.access_endpoint_id != format!("binding:{}", phase.binding_id)
                    || phase.initializer_endpoint_id != expected("initializer")
                    || phase.next_endpoint_id != expected("next")
                {
                    return Err("unproved calculation-only carry phase receipt identity".into());
                }
            }
            let ordinary = ordinary_binding_ids.contains(&phase.binding_id);
            let owner_is_proved = match phase.instance_id.as_ref() {
                Some(instance) => {
                    binding_owners.get(&phase.binding_id) == Some(instance)
                        || (ordinary
                            && phase.scalar_carry
                            && !sparse_instance_ids.contains(instance)
                            && phase.collection_access.is_none())
                }
                None => ordinary && phase.scalar_carry && phase.collection_access.is_none(),
            };
            if !owner_is_proved
                || !phase_accesses.insert(phase.access_endpoint_id.clone())
                || !graph
                    .geometry_prerequisite_index_by_key
                    .contains_key(&phase.access_endpoint_id)
                || [&phase.initializer_endpoint_id, &phase.next_endpoint_id]
                    .iter()
                    .any(|id| {
                        !phase_ids.insert((*id).clone())
                            || !graph.geometry_prerequisite_index_by_key.contains_key(*id)
                    })
            {
                return Err("unproved calculation-only carry phase identity".into());
            }
        }
        // Every transported phase root has an independent compiler edge
        // receipt for its exact access, role and originating runtime slot.
        let by_access = raw_demand
            .carry_phases
            .iter()
            .map(|phase| (phase.access_endpoint_id.as_str(), phase))
            .collect::<HashMap<_, _>>();
        let ordinary_phase_bindings = raw_demand
            .carry_phases
            .iter()
            .filter(|phase| ordinary_binding_ids.contains(&phase.binding_id))
            .map(|phase| phase.binding_id.as_str())
            .collect::<HashSet<_>>();
        let mut proved = HashSet::new();
        for edge in &graph.edges {
            let Some(receipt) = edge.module_carry_phase_identity.as_ref() else {
                continue;
            };
            if !binding_owners.contains_key(&receipt.binding_id)
                && !ordinary_phase_bindings.contains(receipt.binding_id.as_str())
            {
                continue;
            }
            let Some(phase) = by_access.get(receipt.access_endpoint_id.as_str()) else {
                return Err("missing calculation-only carry phase receipt".into());
            };
            let expected = match receipt.role {
                ModuleCarryPhaseRole::Access => &phase.access_endpoint_id,
                ModuleCarryPhaseRole::Initializer => &phase.initializer_endpoint_id,
                ModuleCarryPhaseRole::Next => &phase.next_endpoint_id,
            };
            let target_matches = match receipt.role {
                ModuleCarryPhaseRole::Access
                    if phase.access_endpoint_id != format!("binding:{}", phase.binding_id) =>
                {
                    edge.to.kind == "binding" && edge.to.id == phase.binding_id
                }
                _ => edge.to.kind == "element" && edge.to.id == phase.owner_element_id,
            };
            if !edge.module_carry_demand_only
                || phase.binding_id != receipt.binding_id
                || phase.collection_access != receipt.collection_access
                || endpoint_key(&edge.from) != *expected
                || !target_matches
                || !proved.insert((receipt.access_endpoint_id.clone(), receipt.role))
            {
                return Err("unproved calculation-only carry phase receipt identity".into());
            }
        }
        if proved.len() != raw_demand.carry_phases.len() * 3 {
            return Err("incomplete calculation-only carry phase receipts".into());
        }
        let mut carry_member_phases = HashMap::new();
        for phase in &raw_demand.carry_phases {
            if let Some(access) = &phase.collection_access {
                if carry_member_phases
                    .insert(
                        (
                            phase.binding_id.clone(),
                            access.kind.clone(),
                            access.ordinal,
                        ),
                        phase.access_endpoint_id.clone(),
                    )
                    .is_some()
                {
                    return Err("duplicate collection carry member phase".into());
                }
            }
        }
        let mut proved_dispatch_domains = HashSet::new();
        for edge in &graph.edges {
            let Some(dispatch) = &edge.module_carry_access_dispatch else {
                continue;
            };
            if edge.to.kind != "binding"
                || edge.to.id != dispatch.binding_id
                || !edge.module_carry_demand_only
                || (!binding_owners.contains_key(&dispatch.binding_id)
                    && !ordinary_binding_ids.contains(&dispatch.binding_id))
            {
                return Err("invalid collection carry dispatch binding identity".into());
            }
            if ordinary_binding_ids.contains(&dispatch.binding_id) {
                continue;
            }
            let selector = edge
                .demand_index_alternatives
                .as_ref()
                .into_iter()
                .flatten()
                .flatten()
                .find(|requirement| requirement.selector.id == dispatch.selector_id)
                .map(|r| &r.selector);
            let Some(ModuleDemandIndex {
                target:
                    ModuleDemandIndexTarget::Collection {
                        value_id,
                        length: Some(bound),
                    },
                ..
            }) = selector.map(|s| s.as_ref())
            else {
                return Err("unproved collection carry dispatch selector".into());
            };
            if *bound > carry_member_phases.len()
                || (proved_dispatch_domains.insert((
                    dispatch.binding_id.clone(),
                    dispatch.access_kind.clone(),
                    value_id.clone(),
                    *bound,
                )) && (0..*bound).any(|ordinal| {
                    let key = (
                        dispatch.binding_id.clone(),
                        dispatch.access_kind.clone(),
                        ordinal,
                    );
                    carry_member_phases
                        .get(&key)
                        .and_then(|id| by_access.get(id.as_str()))
                        .and_then(|phase| phase.collection_access.as_ref())
                        .map_or(true, |access| &access.value_id != value_id)
                }))
            {
                return Err("incomplete collection carry dispatch phases".into());
            }
        }
        graph.module_demand = Some(ModuleDemandScope {
            sparse_instance_ids,
            binding_owners,
            ordinary_binding_ids,
            carry_phases: raw_demand.carry_phases,
            query_endpoint_ids: raw_demand.query_endpoint_ids,
            carry_member_phases,
        });
    }
    Ok(Some(graph))
}

pub(super) fn encode_identity_tuple(parts: &[String]) -> String {
    let mut encoded = String::new();
    for part in parts {
        encoded.push_str(&part.encode_utf16().count().to_string());
        encoded.push(':');
        encoded.push_str(part);
    }
    encoded
}

pub(crate) fn local_module_binding_prefix(instance_path: &[String]) -> String {
    let mut parts = vec!["local".to_owned()];
    parts.extend(instance_path.iter().cloned());
    format!("module-binding:{}", encode_identity_tuple(&parts))
}

pub(crate) fn geometry_value_endpoint_id(occurrence: &GeometryValueOccurrence) -> String {
    let mut parts = vec![
        if occurrence.runtime_generation.is_some() {
            "geometry-value-map-generation".to_owned()
        } else if occurrence.mapped_member_index.is_some() {
            "geometry-value-map-member".to_owned()
        } else {
            "geometry-value".to_owned()
        },
        occurrence.source_statement_id.clone(),
    ];
    parts.extend(occurrence.instance_path.iter().cloned());
    if let Some(generation) = occurrence.runtime_generation {
        parts.push(generation.to_string());
    }
    if let Some(index) = occurrence.mapped_member_index {
        parts.push(index.to_string());
    }
    format!("geometry-value:{}", encode_identity_tuple(&parts))
}

fn endpoint_key(endpoint: &ConditionalDependencyEndpoint) -> String {
    format!("{}:{}", endpoint.kind, endpoint.id)
}
fn retained_edge_identity(edge: &ConditionalDependencyEdge) -> String {
    let activation = edge
        .activation
        .as_ref()
        .map(|a| {
            format!(
                "|{}",
                a.guards
                    .iter()
                    .map(|guard| format!(
                        "{}:{}:{}:{}",
                        guard.controller_id,
                        guard.controller_kind.as_deref().unwrap_or("scalar"),
                        guard.branch,
                        guard.static_selection.as_deref().unwrap_or("dynamic")
                    ))
                    .collect::<Vec<_>>()
                    .join(">")
            )
        })
        .unwrap_or_default();
    format!(
        "{}|{}|{}{}",
        endpoint_key(&edge.from),
        edge.kind,
        endpoint_key(&edge.to),
        activation
    )
}

fn diagnostic_endpoint_id(endpoint: &ConditionalDependencyEndpoint) -> String {
    if endpoint.kind == "element" {
        endpoint.id.clone()
    } else {
        endpoint_key(endpoint)
    }
}

pub(crate) fn branch_for_controller_value(
    value: &ScalarValue,
    controller_type: &ScalarType,
    branches: &HashSet<String>,
) -> Option<String> {
    if branches.iter().any(|branch| branch.starts_with("match:")) {
        // A choice option may itself be named `some` or `none`. Optional
        // matching instead selects presence, including present booleans or
        // choices. Use the compiler's controller type, never the label.
        return match (controller_type, value) {
            (ScalarType::Optional { .. }, ScalarValue::None) => Some("match:none".to_owned()),
            (ScalarType::Optional { .. }, _) => Some("match:some".to_owned()),
            (ScalarType::Choice { options }, ScalarValue::Choice { value, .. })
                if options.contains(value) =>
            {
                Some(format!("match:{value}"))
            }
            _ => None,
        };
    }
    if branches.contains("right") || branches.contains("left") {
        return Some(
            if matches!(value, ScalarValue::None) {
                "right"
            } else {
                "left"
            }
            .to_owned(),
        );
    }
    if branches.contains("then") || branches.contains("else") {
        return match (controller_type, value) {
            (ScalarType::Boolean, ScalarValue::Boolean(value)) => {
                Some(if *value { "then" } else { "else" }.to_owned())
            }
            _ => None,
        };
    }
    None
}

/// Ordinary projection can exclude a guarded feedback edge only on a known
/// opposite branch. A controller that has not run remains a possible path.
fn edge_may_be_active(
    edge: &ConditionalDependencyEdge,
    branch_selections: &HashMap<String, String>,
) -> bool {
    edge.requiredness.as_deref() != Some("conditional")
        || edge.activation.as_ref().map_or(true, |activation| {
            activation
                .guards
                .iter()
                .all(|guard| match guard.static_selection.as_deref() {
                    Some("selected") => true,
                    Some("unselected") => false,
                    _ => branch_selections
                        .get(&guard.controller_id)
                        .map_or(true, |branch| branch == &guard.branch),
                })
        })
}

fn edge_is_active(
    edge: &ConditionalDependencyEdge,
    branch_selections: &HashMap<String, String>,
) -> bool {
    if edge.generated_selection_stage
        || edge.temporal_carry_demand
        || edge.module_carry_demand_only
        || edge.module_conservative_scheduling_owner.is_some()
    {
        return false;
    }
    edge_activation_is_ready(edge, branch_selections)
}

fn edge_activation_is_ready(
    edge: &ConditionalDependencyEdge,
    branch_selections: &HashMap<String, String>,
) -> bool {
    if edge
        .demand_index_alternatives
        .as_ref()
        .is_some_and(|alternatives| {
            !alternatives.iter().any(|requirements| {
                requirements.iter().all(|requirement| {
                    requirement.selector.selected(branch_selections).is_some()
                        && !requirement.incompatible(branch_selections)
                })
            })
        })
    {
        return false;
    }
    if edge.requiredness.as_deref() != Some("conditional") {
        return true;
    }
    let Some(activation) = edge.activation.as_ref() else {
        // Preserve established readiness for structured geometry products that
        // are conditional but do not expose a controller AST at this owner
        // boundary. Compiler-resolved activation facts are filtered below.
        return true;
    };
    activation
        .guards
        .iter()
        .all(|guard| match guard.static_selection.as_deref() {
            Some("selected") => true,
            Some("unselected") => false,
            _ => branch_selections
                .get(&guard.controller_id)
                .is_some_and(|branch| branch == &guard.branch),
        })
}

fn activation_path_matches(
    guards: &[ConditionalDependencyGuard],
    prefix: &[ConditionalDependencyGuard],
) -> bool {
    guards.len() == prefix.len()
        && guards.iter().zip(prefix).all(|(guard, expected)| {
            guard.controller_id == expected.controller_id
                && guard.branch == expected.branch
                && guard.static_selection == expected.static_selection
        })
}

fn activation_path_is_active(
    guards: &[ConditionalDependencyGuard],
    branch_selections: &HashMap<String, String>,
) -> bool {
    guards
        .iter()
        .all(|guard| match guard.static_selection.as_deref() {
            Some("selected") => true,
            Some("unselected") => false,
            _ => branch_selections
                .get(&guard.controller_id)
                .is_some_and(|branch| branch == &guard.branch),
        })
}

fn element_geometry_prerequisite_ready(
    state: &EvaluationState,
    element_id: &str,
    completed: Option<&HashSet<ElementId>>,
) -> bool {
    state.computed_geometry.contains_key(element_id)
        || (completed.is_some_and(|ids| ids.contains(element_id))
            && state
                .elements_by_id
                .get(element_id)
                .and_then(|index| state.elements.get(*index))
                .and_then(|element| element.get("type"))
                .and_then(Value::as_str)
                == Some("forGroup"))
}

// Stage endpoints retain authored template identity. Readiness must use the
// same generated-occurrence/stage boundary as the existing recipe scheduler.
fn geometry_stage_prerequisite_ready(
    endpoint: &ConditionalDependencyEndpoint,
    state: &EvaluationState,
    completed: Option<&HashSet<ElementId>>,
) -> bool {
    let Some(owner_id) = endpoint.owner_id.as_ref() else {
        return false;
    };
    if !super::has_for_group_ancestor(owner_id, state) {
        return super::transformation_stage_available(owner_id, &endpoint.stage_path, state);
    }
    let empty = HashSet::new();
    let failed = state
        .errors
        .iter()
        .map(|error| error.element_id.clone())
        .collect();
    super::transformation_plan_dependency_available(
        &serde_json::json!({ "ownerId": owner_id, "stagePath": endpoint.stage_path }),
        state,
        &super::ElementCompletionFacts {
            completed: completed.unwrap_or(&empty),
            failed: &failed,
        },
        None,
    )
}

fn geometry_property_prerequisites_are_ready(
    endpoint_id: &str,
    context: &GeometryPropertyReadinessContext<'_>,
    readiness_by_endpoint: &mut HashMap<String, bool>,
    visiting: &mut HashSet<String>,
) -> bool {
    if let Some(ready) = readiness_by_endpoint.get(endpoint_id) {
        return *ready;
    }
    if !visiting.insert(endpoint_id.to_owned()) {
        return false;
    }
    let ready =
        context
            .endpoints
            .get(endpoint_id)
            .is_some_and(|endpoint| match endpoint.kind.as_str() {
                "geometry-value" => context
                    .geometry_value_index_by_endpoint_id
                    .get(endpoint_id)
                    .and_then(|index| context.evaluated_geometry_values.get(*index))
                    .copied()
                    .unwrap_or(false),
                "geometry-stage" => geometry_stage_prerequisite_ready(
                    endpoint,
                    context.state,
                    context.completed_element_ids,
                ),
                "element" => element_geometry_prerequisite_ready(
                    context.state,
                    &endpoint.id,
                    context.completed_element_ids,
                ),
                "module-occurrence" => context.state.instance_base_geometry.contains_key(
                    endpoint
                        .id
                        .strip_prefix("module-occurrence:")
                        .unwrap_or(&endpoint.id),
                ),
                "style-property" => context
                    .outgoing_edges
                    .get(endpoint_id)
                    .into_iter()
                    .flatten()
                    .filter(|edge| edge_is_active(edge, context.branch_selections))
                    .all(|edge| {
                        geometry_property_prerequisites_are_ready(
                            &endpoint_key(&edge.to),
                            context,
                            readiness_by_endpoint,
                            visiting,
                        )
                    }),
                "binding" => {
                    let prerequisites_ready = context
                        .outgoing_edges
                        .get(endpoint_id)
                        .into_iter()
                        .flatten()
                        .filter(|edge| edge_is_active(edge, context.branch_selections))
                        .all(|edge| {
                            geometry_property_prerequisites_are_ready(
                                &endpoint_key(&edge.to),
                                context,
                                readiness_by_endpoint,
                                visiting,
                            )
                        });
                    prerequisites_ready
                        && matches!(
                            context
                                .resolver
                                .resolve_binding(&endpoint.id, context.state),
                            super::scalars::ScalarEvaluation::Ok { .. }
                        )
                }
                _ => true,
            });
    visiting.remove(endpoint_id);
    readiness_by_endpoint.insert(endpoint_id.to_owned(), ready);
    ready
}

type RetainedGuardSelections = Vec<(String, String, ScalarEvaluation)>;
type RetainedGuardLocals = (HashMap<String, ScalarEvaluation>, RetainedGuardSelections);
type RetainedDirectInput = (String, String, bool, RetainedGuardSelections);

fn retained_guard_locals(
    activation: Option<&ConditionalDependencyActivation>,
    evaluate: &mut impl FnMut(
        &TypedScalarExpression,
        &HashMap<String, ScalarEvaluation>,
    ) -> ScalarEvaluation,
) -> Option<RetainedGuardLocals> {
    let mut locals = HashMap::new();
    let mut receipts = Vec::new();
    if activation.is_none() {
        return Some((locals, receipts));
    }
    let active = activation.is_some_and(|activation| {
        activation.guards.iter().all(|guard| {
            match guard.static_selection.as_deref() {
                Some("selected") => return true,
                Some("unselected") => return false,
                _ => {}
            }
            let Some(expression) = guard
                .controller_expression
                .as_ref()
                .filter(|_| guard.controller_kind.as_deref() != Some("geometry-value-coalesce"))
            else {
                return false;
            };
            let evaluation = evaluate(expression, &locals);
            let ScalarEvaluation::Ok { r#type, value } = &evaluation else {
                return false;
            };
            let branch =
                branch_for_controller_value(value, r#type, &HashSet::from([guard.branch.clone()]));
            if branch.as_deref() != Some(guard.branch.as_str()) {
                return false;
            }
            if guard.branch == "match:some" {
                if let (ScalarType::Optional { value_type }, Some(binder)) =
                    (r#type, guard.controller_binder_id.as_ref())
                {
                    if !matches!(value, ScalarValue::None) {
                        locals.insert(
                            binder.clone(),
                            ScalarEvaluation::Ok {
                                r#type: value_type.as_ref().clone(),
                                value: value.clone(),
                            },
                        );
                    }
                }
            }
            receipts.push((
                guard.controller_id.clone(),
                guard.branch.clone(),
                evaluation,
            ));
            true
        })
    });
    active.then_some((locals, receipts))
}

#[derive(Clone)]
struct OrderedReadGuardAuthority<'a> {
    branch: String,
    expression: Option<&'a Value>,
    selection: Option<&'static str>,
    binder: Option<&'a str>,
    controller_start: Option<u64>,
    logical: bool,
}

type OrderedPropertyKey = (String, String, Vec<String>, u64);

fn indexed_property_wire_key(node: &Value) -> Option<OrderedPropertyKey> {
    let occurrence = node.get("kind").and_then(Value::as_str) == Some("forGroupOccurrence");
    if !occurrence && node.get("kind").and_then(Value::as_str) != Some("geometryProperty") {
        return None;
    }
    if node.get("forGroupInputBindingId").is_some() {
        return None;
    }
    let template = if occurrence {
        "templateElementId"
    } else {
        "forGroupOccurrenceTemplateElementId"
    };
    let index = if occurrence {
        "index"
    } else {
        "forGroupOccurrenceIndex"
    };
    let stage = match node.get("stagePath") {
        None => vec!["final".into()],
        Some(value) => value
            .as_array()?
            .iter()
            .map(|step| step.as_str().map(str::to_owned))
            .collect::<Option<Vec<_>>>()?,
    };
    let index = node.get(index)?;
    if index.is_null() {
        return None;
    }
    Some((
        node.get(template)?.as_str()?.to_owned(),
        index.to_string(),
        stage,
        node.get("targetSourceOrder")?.as_f64()?.to_bits(),
    ))
}
fn ordered_property_key(read: &OrderedGeneratedOccurrenceRead) -> OrderedPropertyKey {
    (
        read.template_element_id.clone(),
        read.index_wire.to_string(),
        read.stage_path.clone(),
        read.target_source_order.to_bits(),
    )
}

/// Validate the compiler's direct, typed lazy guard path without evaluating
/// any branch. An indirect collection projection without direct typed guard
/// authority is deliberately not a retained indexed read.
#[derive(Hash, PartialEq, Eq)]
enum LogicalReadKey {
    Binding(String),
    Stage(String, Vec<String>),
}
#[derive(Default)]
struct DirectGuardAuthority<'a> {
    indexed: HashMap<OrderedPropertyKey, Vec<Vec<OrderedReadGuardAuthority<'a>>>>,
    logical: HashMap<LogicalReadKey, Vec<Vec<OrderedReadGuardAuthority<'a>>>>,
}
fn logical_read_wire_key(node: &Value) -> Option<LogicalReadKey> {
    let kind = node.get("kind").and_then(Value::as_str)?;
    if kind == "reference" {
        return Some(LogicalReadKey::Binding(
            node.get("bindingId")?.as_str()?.to_owned(),
        ));
    }
    if !matches!(kind, "geometryProperty" | "forGroupOccurrence") {
        return None;
    }
    if node.get("forGroupInputBindingId").is_some() {
        return None;
    }
    if node
        .get("forGroupOccurrenceIndex")
        .is_some_and(|value| !value.is_null())
        || node.get("index").is_some_and(|value| !value.is_null())
    {
        return None;
    }
    let owner = node
        .get("forGroupOccurrenceTemplateElementId")
        .or_else(|| node.get("templateElementId"))
        .or_else(|| node.get("elementId"))?
        .as_str()?
        .to_owned();
    let stage = match node.get("stagePath") {
        None => vec!["final".into()],
        Some(value) => value
            .as_array()?
            .iter()
            .map(|step| step.as_str().map(str::to_owned))
            .collect::<Option<Vec<_>>>()?,
    };
    Some(LogicalReadKey::Stage(owner, stage))
}
fn logical_edge_key(edge: &ConditionalDependencyEdge) -> Option<LogicalReadKey> {
    match edge.to.kind.as_str() {
        "binding" => Some(LogicalReadKey::Binding(edge.to.id.clone())),
        "geometry-stage" => Some(LogicalReadKey::Stage(
            edge.to.owner_id.clone()?,
            edge.to.stage_path.clone(),
        )),
        _ => None,
    }
}
fn direct_guard_authority<'a>(
    roots: &[&'a Value],
    budget: &mut usize,
) -> Result<DirectGuardAuthority<'a>, String> {
    let mut pending = roots
        .iter()
        .map(|value| (*value, Vec::<OrderedReadGuardAuthority>::new()))
        .collect::<Vec<_>>();
    let mut authorities = DirectGuardAuthority::default();
    while let Some((node, path)) = pending.pop() {
        if *budget == 0 {
            return Err("ordered generated occurrence evidence budget exceeded".into());
        }
        *budget -= 1;
        if let Some(key) = indexed_property_wire_key(node) {
            authorities
                .indexed
                .entry(key)
                .or_default()
                .push(path.clone());
        }
        if let Some(key) = logical_read_wire_key(node) {
            authorities
                .logical
                .entry(key)
                .or_default()
                .push(path.clone());
        }
        if node.get("kind").and_then(Value::as_str) == Some("call") {
            for (owner, stage) in ordinary_drawable_call_stages(node)
                .map_err(|_| "unproved ordered generated occurrence read".to_owned())?
            {
                authorities
                    .logical
                    .entry(LogicalReadKey::Stage(owner, stage))
                    .or_default()
                    .push(path.clone());
            }
        }
        let Some(object) = node.as_object() else {
            if let Some(array) = node.as_array() {
                pending.extend(array.iter().map(|value| (value, path.clone())));
            }
            continue;
        };
        let span = node
            .get("span")
            .and_then(|span| span.get("start"))
            .and_then(Value::as_u64);
        let kind = node.get("kind").and_then(Value::as_str);
        let mut special = HashSet::new();
        let mut branch = |child: &'static str,
                          controller: Option<&'a Value>,
                          label: String,
                          selection: Option<&'static str>,
                          binder: Option<&'a str>,
                          value: Option<&'a Value>| {
            special.insert(child);
            if let Some(value) = value {
                let mut current = path.clone();
                current.push(OrderedReadGuardAuthority {
                    branch: label,
                    expression: if selection.is_none() {
                        controller
                    } else {
                        None
                    },
                    selection,
                    binder,
                    controller_start: span,
                    logical: kind == Some("binary")
                        && matches!(
                            node.get("operator").and_then(Value::as_str),
                            Some("&&" | "||")
                        ),
                });
                pending.push((value, current));
            }
        };
        match kind {
            Some("valueIf") => {
                let controller = node.get("condition");
                let literal = controller
                    .filter(|value| {
                        value.get("kind").and_then(Value::as_str) == Some("booleanLiteral")
                    })
                    .and_then(|value| value.get("value"))
                    .and_then(Value::as_bool);
                for (child, label, selected) in
                    [("thenBranch", "then", true), ("elseBranch", "else", false)]
                {
                    branch(
                        child,
                        controller,
                        label.into(),
                        literal.map(|value| {
                            if value == selected {
                                "selected"
                            } else {
                                "unselected"
                            }
                        }),
                        None,
                        node.get(child),
                    );
                }
            }
            Some("binary")
                if matches!(
                    node.get("operator").and_then(Value::as_str),
                    Some("&&" | "||")
                ) =>
            {
                let controller = node.get("left");
                let required = node.get("operator").and_then(Value::as_str) == Some("&&");
                let literal = controller
                    .filter(|value| {
                        value.get("kind").and_then(Value::as_str) == Some("booleanLiteral")
                    })
                    .and_then(|value| value.get("value"))
                    .and_then(Value::as_bool);
                branch(
                    "right",
                    controller,
                    if required { "then" } else { "else" }.into(),
                    literal.map(|value| {
                        if value == required {
                            "selected"
                        } else {
                            "unselected"
                        }
                    }),
                    None,
                    node.get("right"),
                );
            }
            Some("binary") if node.get("operator").and_then(Value::as_str) == Some("??") => {
                let controller = node.get("left");
                let selection =
                    controller.and_then(|value| match value.get("kind").and_then(Value::as_str) {
                        Some("noneLiteral") => Some("selected"),
                        Some(
                            "numberLiteral" | "stringLiteral" | "booleanLiteral" | "choiceLiteral",
                        ) => Some("unselected"),
                        _ => None,
                    });
                branch(
                    "right",
                    controller,
                    "right".into(),
                    selection,
                    None,
                    node.get("right"),
                );
            }
            Some("valueMatch") => {
                let controller = node.get("scrutinee");
                let literal = controller
                    .filter(|value| {
                        value.get("kind").and_then(Value::as_str) == Some("choiceLiteral")
                    })
                    .and_then(|value| value.get("value"))
                    .and_then(Value::as_str);
                for arm in node
                    .get("arms")
                    .and_then(Value::as_array)
                    .into_iter()
                    .flatten()
                {
                    let Some(label) = arm.get("label").and_then(Value::as_str) else {
                        continue;
                    };
                    branch(
                        "arms",
                        controller,
                        format!("match:{label}"),
                        literal.map(|value| {
                            if value == label {
                                "selected"
                            } else {
                                "unselected"
                            }
                        }),
                        if label == "some" {
                            arm.get("binderId").and_then(Value::as_str)
                        } else {
                            None
                        },
                        arm.get("expression"),
                    );
                }
            }
            _ => {}
        }
        for (field, value) in object {
            if !special.contains(field.as_str()) && (value.is_object() || value.is_array()) {
                pending.push((value, path.clone()));
            }
        }
    }
    Ok(authorities)
}

fn direct_guard_matches(
    source: &str,
    guards: &[ConditionalDependencyGuard],
    path: &[OrderedReadGuardAuthority],
) -> bool {
    guards.len() == path.len()
        && guards.iter().zip(path).all(|(guard, expected)| {
            guard.branch == expected.branch
                && guard.static_selection.as_deref() == expected.selection
                && guard.controller_binder_id.as_deref() == expected.binder
                && guard.controller_id.starts_with(source)
                && expected.controller_start.is_some_and(|start| {
                    guard.controller_id.ends_with(&format!("\0scalar:{start}"))
                })
                && match (guard.controller_expression.as_ref(), expected.expression) {
                    (Some(actual), Some(raw)) => validate_typed_expression_payload(raw)
                        .is_ok_and(|decoded| &decoded == actual),
                    (None, None) => true,
                    _ => false,
                }
        })
}

impl OrderedGeneratedOccurrenceRead {
    fn matches_stage(&self, edge: &ConditionalDependencyEdge) -> bool {
        self.stage_fence_only
            && self.stage_edge_kind.as_deref() == Some(edge.kind.as_str())
            && edge.to.kind == "geometry-stage"
            && edge.to.owner_id.as_deref() == Some(self.template_element_id.as_str())
            && edge.to.stage_path == self.stage_path
            && activation_path_matches(
                self.stage_activation
                    .as_ref()
                    .or(self.activation.as_ref())
                    .map(|a| a.guards.as_slice())
                    .unwrap_or_default(),
                edge.activation
                    .as_ref()
                    .map(|a| a.guards.as_slice())
                    .unwrap_or_default(),
            )
    }
}

impl ConditionalDependencyGraph {
    fn from_edges(edges: Vec<ConditionalDependencyEdge>) -> Self {
        let mut guarded_edge_indices = Vec::new();
        let mut module_occurrence_edge_indices_by_from = HashMap::<String, Vec<usize>>::new();
        let mut geometry_prerequisite_index_by_key = HashMap::new();
        let mut geometry_prerequisite_nodes = Vec::new();
        for (edge_index, edge) in edges.iter().enumerate() {
            if edge
                .activation
                .as_ref()
                .is_some_and(|activation| !activation.guards.is_empty())
            {
                guarded_edge_indices.push(edge_index);
            }
            let from_key = endpoint_key(&edge.from);
            if edge.to.kind == "module-occurrence" {
                module_occurrence_edge_indices_by_from
                    .entry(from_key.clone())
                    .or_default()
                    .push(edge_index);
            }

            // Preserve the first match of the readiness walk's original
            // from-then-to lookup, and retain input order for outgoing edges.
            let [from_index, target_index] = [
                (from_key, DependencyEndpointLocation::From(edge_index)),
                (
                    endpoint_key(&edge.to),
                    DependencyEndpointLocation::To(edge_index),
                ),
            ]
            .map(|(key, first_occurrence)| {
                *geometry_prerequisite_index_by_key
                    .entry(key)
                    .or_insert_with(|| {
                        let index = geometry_prerequisite_nodes.len();
                        geometry_prerequisite_nodes.push(GeometryPrerequisiteNode {
                            first_occurrence,
                            outgoing: Vec::new(),
                        });
                        index
                    })
            });
            geometry_prerequisite_nodes[from_index]
                .outgoing
                .push(GeometryPrerequisiteEdge {
                    edge_index,
                    target_index,
                });
        }
        Self {
            edges,
            guarded_edge_indices,
            module_occurrence_edge_indices_by_from,
            geometry_prerequisite_index_by_key,
            geometry_prerequisite_nodes,
            module_demand: None,
            ordered_generated_occurrence_reads: HashMap::new(),
            retained_logical_activations: HashMap::new(),
            loop_member_targets: Vec::new(),
            conditional_frame_preparations: Vec::new(),
        }
    }

    fn endpoint_for_key(&self, key: &str) -> Option<&ConditionalDependencyEndpoint> {
        let index = *self.geometry_prerequisite_index_by_key.get(key)?;
        Some(
            match self.geometry_prerequisite_nodes[index].first_occurrence {
                DependencyEndpointLocation::From(edge_index) => &self.edges[edge_index].from,
                DependencyEndpointLocation::To(edge_index) => &self.edges[edge_index].to,
            },
        )
    }

    /// Join each scheduling-only candidate to the ordered Root/Example
    /// frame, exact external eager occurrence and canonical authored read.
    /// All scalar/program/frame metadata here has already passed the normal
    /// request decoders. No runtime source names are resolved.
    pub(crate) fn validate_conditional_frame_preparations(
        &self,
        elements: &[Value],
        versions: Option<&super::scalars::ValidatedBindingVersions>,
        scalar_program: Option<&super::scalars::ValidatedScalarProgram>,
        values: &[super::geometry_value_runtime::GeometryValueProgramEntry],
    ) -> Result<(), String> {
        if self.conditional_frame_preparations.is_empty() {
            return Ok(());
        }
        let failure = || "unproved conditional frame preparation owner or occurrence".to_owned();
        let versions = versions.ok_or_else(failure)?;
        let elements = elements
            .iter()
            .filter_map(|element| super::types::element_id(element).map(|id| (id, element)))
            .collect::<HashMap<_, _>>();
        let values = values
            .iter()
            .map(|entry| (geometry_value_endpoint_id(&entry.occurrence), entry))
            .collect::<HashMap<_, _>>();
        let loop_by_statement = versions
            .for_group_owners_by_element_id
            .iter()
            .map(|(id, row)| (row.owner_statement_id.as_str(), id.as_str()))
            .collect::<HashMap<_, _>>();
        let loop_by_binder = versions
            .for_group_owners_by_element_id
            .iter()
            .map(|(id, row)| (row.iteration_binding_id.as_str(), id.as_str()))
            .collect::<HashMap<_, _>>();
        let versions_by_id = versions
            .versions
            .iter()
            .map(|version| (version.version_id.as_str(), version))
            .collect::<HashMap<_, _>>();
        let mut versions_by_binding = HashMap::new();
        for version in &versions.versions {
            versions_by_binding
                .entry(version.binding_id.as_str())
                .or_insert(version);
        }
        let scalar_by_id = scalar_program
            .into_iter()
            .flat_map(|program| &program.statements)
            .map(|row| (row.binding_id.as_str(), row))
            .collect::<HashMap<_, _>>();
        // Cache physical ancestry for every exact reader/owner pair. A
        // generated child can belong to an ancestor ordered frame, but not
        // to a sibling or to a foreign Module instance.
        let mut ancestry_cache = HashMap::<(String, String), bool>::new();
        let mut in_frame = |element_id: &str, owner_id: &str| {
            *ancestry_cache
                .entry((element_id.to_owned(), owner_id.to_owned()))
                .or_insert_with(|| {
                    let mut current = elements.get(element_id).copied();
                    let mut seen = HashSet::new();
                    while let Some(element) = current {
                        let Some(id) = super::types::element_id(element) else {
                            return false;
                        };
                        if !seen.insert(id.clone())
                            || super::types::element_type(element) == Some("moduleInstance")
                        {
                            return false;
                        }
                        if id == owner_id {
                            return true;
                        }
                        current = super::types::parent_group_id(element)
                            .and_then(|parent| elements.get(&parent).copied());
                    }
                    false
                })
        };
        for candidate in &self.conditional_frame_preparations {
            let owner = versions
                .for_group_owners_by_element_id
                .get(&candidate.owner_element_id)
                .filter(|owner| !owner.module_execution_owner)
                .ok_or_else(failure)?;
            if !versions
                .immutable_for_groups
                .contains_key(&owner.owner_statement_id)
                || elements
                    .get(&candidate.owner_element_id)
                    .and_then(|element| super::types::element_type(element))
                    != Some("forGroup")
            {
                return Err(failure());
            }
            let producer = values
                .get(&candidate.producer_endpoint_id)
                .ok_or_else(failure)?;
            if producer.lazy
                || !producer.occurrence.instance_path.is_empty()
                || !producer.frame_owner_ids.is_empty()
                || versions
                    .element_source_orders
                    .get(&candidate.owner_element_id)
                    .map_or(true, |order| {
                        producer.source_execution_position >= *order as f64
                    })
            {
                return Err(failure());
            }
            let reader = self
                .endpoint_for_key(&candidate.reader_endpoint_id)
                .ok_or_else(failure)?;
            let reader_belongs = match reader.kind.as_str() {
                "element" => {
                    reader.id != candidate.owner_element_id
                        && in_frame(&reader.id, &candidate.owner_element_id)
                }
                "geometry-stage" | "transformation-recipe" | "style-property" => reader
                    .owner_id
                    .as_ref()
                    .is_some_and(|id| in_frame(id, &candidate.owner_element_id)),
                "geometry-value" => {
                    values
                        .get(&candidate.reader_endpoint_id)
                        .is_some_and(|entry| {
                            entry.occurrence.instance_path.is_empty()
                                && entry.frame_owner_ids.iter().any(|id| {
                                    loop_by_statement.get(id.as_str()).is_some_and(|element| {
                                        in_frame(element, &candidate.owner_element_id)
                                    })
                                })
                        })
                }
                "binding" | "version" => {
                    let row = if reader.kind == "version" {
                        versions_by_id.get(reader.id.as_str())
                    } else {
                        versions_by_binding.get(reader.id.as_str())
                    };
                    row.is_some_and(|version| {
                        version
                            .control
                            .get("ownerChain")
                            .and_then(Value::as_array)
                            .is_some_and(|chain| {
                                chain.iter().any(|scope| {
                                    scope.get("kind").and_then(Value::as_str) == Some("forGroup")
                                        && scope
                                            .get("ownerStatementId")
                                            .and_then(Value::as_str)
                                            .and_then(|id| loop_by_statement.get(id))
                                            .is_some_and(|element| {
                                                in_frame(element, &candidate.owner_element_id)
                                            })
                                })
                            })
                    }) || (reader.kind == "binding"
                        && scalar_by_id
                            .get(reader.id.as_str())
                            .and_then(|row| row.iteration_owner_binding_id.as_deref())
                            .and_then(|id| loop_by_binder.get(id))
                            .is_some_and(|element| in_frame(element, &candidate.owner_element_id)))
                }
                _ => false,
            };
            if !reader_belongs {
                return Err(failure());
            }
        }
        Ok(())
    }

    pub(crate) fn frame_bindings_with_sparse_prerequisites(
        &self,
        sparse_elements: &HashSet<ElementId>,
        sparse_bindings: &HashSet<String>,
        sparse_values: &HashSet<String>,
        binding_frame_owner: &HashMap<String, ElementId>,
        sparse_frame_owners: &HashSet<ElementId>,
    ) -> HashSet<String> {
        let mut reverse: HashMap<String, Vec<&ConditionalDependencyEdge>> = HashMap::new();
        let mut potential = HashSet::new();
        if sparse_frame_owners.is_empty() {
            return HashSet::new();
        }
        for edge in &self.edges {
            if edge.module_completion.is_some()
                || edge.generated_selection_stage
                || edge.temporal_carry_demand
                || edge.module_conservative_scheduling_owner.is_some()
                || edge.activation.as_ref().is_some_and(|activation| {
                    activation
                        .guards
                        .iter()
                        .any(|guard| guard.static_selection.as_deref() == Some("unselected"))
                })
            {
                continue;
            }
            let from = &edge.from;
            if !matches!(from.kind.as_str(), "binding" | "version" | "geometry-value") {
                continue;
            }
            let to = &edge.to;
            let target_key = endpoint_key(to);
            let sparse = match to.kind.as_str() {
                "binding" => sparse_bindings.contains(&to.id),
                "element" => sparse_elements.contains(&to.id),
                "geometry-stage" | "transformation-recipe" | "style-property" => to
                    .owner_id
                    .as_ref()
                    .is_some_and(|id| sparse_elements.contains(id)),
                "geometry-value" => sparse_values.contains(&target_key),
                _ => false,
            };
            if sparse {
                potential.insert(target_key.clone());
            }
            reverse.entry(target_key).or_default().push(edge);
        }
        let mut queue: Vec<_> = potential.iter().cloned().collect();
        let mut cursor = 0;
        let mut result = HashSet::new();
        while cursor < queue.len() {
            for edge in reverse.get(&queue[cursor]).into_iter().flatten() {
                let from = &edge.from;
                let key = endpoint_key(from);
                if from.kind == "binding"
                    && binding_frame_owner
                        .get(&key)
                        .is_some_and(|owner| sparse_frame_owners.contains(owner))
                {
                    result.insert(from.id.clone());
                }
                if potential.insert(key.clone()) {
                    queue.push(key);
                }
            }
            cursor += 1;
        }
        result
    }

    pub(crate) fn carry_phase_has_sparse_read(
        &self,
        phase: &ModuleCarryPhase,
        sparse_elements: &HashSet<ElementId>,
        sparse_bindings: &HashSet<String>,
        sparse_values: &HashSet<String>,
        eager_values: &HashSet<&str>,
    ) -> bool {
        let mut pending = vec![
            phase.initializer_endpoint_id.as_str(),
            phase.next_endpoint_id.as_str(),
        ];
        let mut seen = HashSet::new();
        while let Some(key) = pending.pop() {
            if !seen.insert(key.to_owned()) {
                continue;
            }
            let Some(index) = self.geometry_prerequisite_index_by_key.get(key) else {
                continue;
            };
            for dependency in &self.geometry_prerequisite_nodes[*index].outgoing {
                let to = &self.edges[dependency.edge_index].to;
                let needed = match to.kind.as_str() {
                    "binding" => sparse_bindings.contains(&to.id),
                    "element" => sparse_elements.contains(&to.id),
                    "geometry-stage" | "transformation-recipe" | "style-property" => to
                        .owner_id
                        .as_ref()
                        .is_some_and(|id| sparse_elements.contains(id)),
                    "geometry-value" => sparse_values.contains(&endpoint_key(to)),
                    _ => false,
                };
                if needed {
                    return true;
                }
                if matches!(to.kind.as_str(), "binding" | "version" | "geometry-value") {
                    let target_key = endpoint_key(to);
                    if to.kind != "geometry-value" || !eager_values.contains(target_key.as_str()) {
                        if let Some((stored, _)) = self
                            .geometry_prerequisite_index_by_key
                            .get_key_value(&target_key)
                        {
                            pending.push(stored.as_str());
                        }
                    }
                }
            }
        }
        false
    }

    pub(super) fn generated_read_prerequisites(
        &self,
        template_groups: &HashMap<ElementId, ElementId>,
        branch_selections: &HashMap<String, String>,
    ) -> Vec<GeneratedReadPrerequisite> {
        if template_groups.is_empty() {
            return Vec::new();
        }
        let groups = template_groups.values().collect::<HashSet<_>>();
        let exact_read = |edge: &ConditionalDependencyEdge| {
            matches!(edge.kind.as_str(), "geometry" | "geometry-property")
                && matches!(edge.from.kind.as_str(), "element" | "binding")
                && ((edge.requiredness.as_deref() == Some("required")
                    && edge
                        .activation
                        .as_ref()
                        .map_or(true, |activation| activation.guards.is_empty()))
                    || (edge.requiredness.as_deref() == Some("conditional")
                        && edge
                            .activation
                            .as_ref()
                            .is_some_and(|activation| !activation.guards.is_empty())))
                && !edge.temporal_carry_demand
                && !edge.module_carry_demand_only
                && edge.module_conservative_scheduling_owner.is_none()
        };
        let mut group_edges: HashMap<(String, &str), Vec<&ConditionalDependencyEdge>> =
            HashMap::new();
        for edge in &self.edges {
            if exact_read(edge)
                && edge.to.kind == "element"
                && groups.contains(&edge.to.id)
                && edge_is_active(edge, branch_selections)
            {
                group_edges
                    .entry((endpoint_key(&edge.from), &edge.to.id))
                    .or_default()
                    .push(edge);
            }
        }
        let mut result = Vec::new();
        for edge in &self.edges {
            if !exact_read(edge)
                || edge.to.kind != "geometry-stage"
                || !edge_activation_is_ready(edge, branch_selections)
            {
                continue;
            }
            let Some(template_id) = edge.to.owner_id.as_ref() else {
                continue;
            };
            let Some(group_id) = template_groups.get(template_id) else {
                continue;
            };
            if edge.to.stage_path.is_empty()
                || edge.to.id != super::transformation_stage_key(template_id, &edge.to.stage_path)
            {
                continue;
            }

            let consumer = endpoint_key(&edge.from);
            let Some(prerequisites) = group_edges.get(&(consumer.clone(), group_id.as_str()))
            else {
                continue;
            };
            let ordinals = if edge.generated_selection_stage {
                let selected: HashSet<_> = prerequisites
                    .iter()
                    .flat_map(|prerequisite| {
                        prerequisite
                            .generated_occurrence_demands
                            .iter()
                            .filter_map(|request| {
                                (request.template_element_id == *template_id
                                    && request.stage_path == edge.to.stage_path
                                    && request.requirements.iter().all(|requirement| {
                                        !requirement.incompatible(branch_selections)
                                            && requirement
                                                .selector
                                                .selected(branch_selections)
                                                .is_some()
                                    }))
                                .then(|| request.selector.selected(branch_selections))
                                .flatten()
                            })
                    })
                    .collect();
                if selected.is_empty() {
                    continue;
                }
                Some(selected)
            } else {
                None
            };
            result.push(GeneratedReadPrerequisite {
                consumer,
                template_id: template_id.clone(),
                group_id: group_id.clone(),
                stage_path: edge.to.stage_path.clone(),
                ordinals,
            });
        }
        result
    }

    pub(crate) fn module_demand(&self) -> Option<&ModuleDemandScope> {
        self.module_demand.as_ref()
    }

    pub(crate) fn module_completion_wait_instances(
        &self,
        demand: &ModuleDemandProjection,
    ) -> HashSet<ElementId> {
        demand
            .completion_wait_indices
            .iter()
            .filter_map(|index| {
                self.edges
                    .get(*index)?
                    .to
                    .id
                    .strip_prefix("module-occurrence:")
                    .map(str::to_owned)
            })
            .collect()
    }

    pub(crate) fn style_demand_roots(
        &self,
        ordinary_active_elements: &HashSet<ElementId>,
    ) -> Vec<String> {
        self.edges
            .iter()
            .filter(|edge| {
                edge.from.kind == "style-property"
                    && edge
                        .from
                        .owner_id
                        .as_ref()
                        .is_some_and(|id| ordinary_active_elements.contains(id))
            })
            .map(|edge| endpoint_key(&edge.from))
            .collect()
    }

    /// Project demand through the same dependency adjacency and activation
    /// machinery used by ordinary readiness. Full graph remains the source of
    /// static validation and ordering; this only limits execution demand.
    pub(crate) fn project_module_demand(
        &self,
        sparse_instance_ids: &HashSet<ElementId>,
        seed_endpoint_ids: &[String],
        known_leaf_endpoint_ids: &HashSet<String>,
        branch_selections: &HashMap<String, String>,
    ) -> Result<ModuleDemandProjection, String> {
        self.project_module_demand_with_temporal(
            sparse_instance_ids,
            seed_endpoint_ids,
            known_leaf_endpoint_ids,
            branch_selections,
            false,
            true,
        )
    }
    pub(crate) fn project_module_demand_with_temporal(
        &self,
        sparse_instance_ids: &HashSet<ElementId>,
        seed_endpoint_ids: &[String],
        known_leaf_endpoint_ids: &HashSet<String>,
        branch_selections: &HashMap<String, String>,
        include_temporal: bool,
        expand_generated: bool,
    ) -> Result<ModuleDemandProjection, String> {
        let mut queue = Vec::new();
        let mut endpoint_ids = HashSet::new();
        let mut completion_wait_indices = Vec::new();
        let mut unresolved = HashSet::new();
        let mut pending_indices = HashMap::new();
        let mut generated_occurrences = HashSet::new();
        let mut pending_generation_endpoints = HashSet::new();
        for seed in seed_endpoint_ids {
            if !self.geometry_prerequisite_index_by_key.contains_key(seed)
                && !known_leaf_endpoint_ids.contains(seed)
            {
                return Err(format!("unproved module demand seed: {seed}"));
            }
            if endpoint_ids.insert(seed.clone()) {
                queue.push(seed.clone());
            }
        }
        // A normal enclosing snapshot includes nested call descendants as
        // members. Preserve its completion fence without expanding a sparse
        // child's unused work through that indirect path.
        let mut sparse_member_endpoint_ids = HashSet::new();
        for instance_id in sparse_instance_ids {
            let key = format!("module-occurrence:module-occurrence:{instance_id}");
            if let Some(index) = self.geometry_prerequisite_index_by_key.get(&key) {
                for entry in &self.geometry_prerequisite_nodes[*index].outgoing {
                    let edge = &self.edges[entry.edge_index];
                    if edge.module_completion == Some(ModuleCompletionDependency::SnapshotMember) {
                        sparse_member_endpoint_ids.insert(endpoint_key(&edge.to));
                    }
                }
            }
        }
        let sparse_completion = |edge: &ConditionalDependencyEdge| {
            if edge.module_completion == Some(ModuleCompletionDependency::SnapshotMember)
                && sparse_member_endpoint_ids.contains(&endpoint_key(&edge.to))
            {
                return true;
            }
            let owner = match edge.module_completion {
                Some(ModuleCompletionDependency::SnapshotMember) => {
                    edge.from.id.strip_prefix("module-occurrence:")
                }
                Some(ModuleCompletionDependency::SnapshotReader) => {
                    edge.to.id.strip_prefix("module-occurrence:")
                }
                Some(ModuleCompletionDependency::EagerExport) => Some(edge.from.id.as_str()),
                None => None,
            };
            owner.is_some_and(|id| sparse_instance_ids.contains(id))
        };
        let mut cursor = 0;
        while cursor < queue.len() {
            let source = queue[cursor].clone();
            cursor += 1;
            let Some(index) = self.geometry_prerequisite_index_by_key.get(&source) else {
                continue;
            };
            for entry in &self.geometry_prerequisite_nodes[*index].outgoing {
                let edge = &self.edges[entry.edge_index];
                if edge
                    .module_carry_access_dispatch
                    .as_ref()
                    .is_some_and(|dispatch| {
                        self.module_demand.as_ref().map_or(true, |scope| {
                            !scope.binding_owners.contains_key(&dispatch.binding_id)
                        })
                    })
                {
                    continue;
                }
                if edge.generated_selection_stage
                    || edge.temporal_carry_demand && !include_temporal
                    || edge.module_conservative_scheduling_owner.is_some()
                {
                    continue;
                }
                let completion = sparse_completion(edge);
                if completion {
                    if !edge_is_active(edge, branch_selections) {
                        continue;
                    }
                    if edge.reason.is_some() {
                        return Err(format!("unproved module demand edge: {source}"));
                    }
                    if edge.module_completion == Some(ModuleCompletionDependency::SnapshotReader) {
                        completion_wait_indices.push(entry.edge_index);
                    }
                    continue;
                }
                let guards = if edge.requiredness.as_deref() == Some("conditional") {
                    edge.activation
                        .as_ref()
                        .map(|a| a.guards.as_slice())
                        .unwrap_or(&[])
                } else {
                    &[]
                };
                if guards.iter().any(|guard| {
                    guard.static_selection.as_deref() == Some("unselected")
                        || (guard.static_selection.as_deref() != Some("selected")
                            && branch_selections
                                .get(&guard.controller_id)
                                .is_some_and(|branch| branch != &guard.branch))
                }) {
                    continue;
                }
                let default_alternative = vec![Vec::new()];
                let mut local_indices = HashMap::new();
                let mut local_controllers = HashSet::new();
                let mut follows = false;
                for requirements in edge
                    .demand_index_alternatives
                    .as_ref()
                    .unwrap_or(&default_alternative)
                {
                    if requirements
                        .iter()
                        .any(|r| r.incompatible(branch_selections))
                    {
                        continue;
                    }
                    let mut pending = false;
                    for position in 0..=guards.len() {
                        if let Some(requirement) = requirements.iter().find(|r| {
                            r.after_guard_count.unwrap_or(guards.len()) <= position
                                && r.selector.selected(branch_selections).is_none()
                        }) {
                            local_indices.insert(
                                requirement.selector.id.clone(),
                                Arc::clone(&requirement.selector),
                            );
                            pending = true;
                            break;
                        }
                        if let Some(guard) = guards.get(position) {
                            if guard.static_selection.as_deref() != Some("selected")
                                && !branch_selections.contains_key(&guard.controller_id)
                            {
                                local_controllers.insert(guard.controller_id.clone());
                                pending = true;
                                break;
                            }
                        }
                    }
                    if !pending {
                        follows = true;
                        break;
                    }
                }
                if !follows {
                    pending_indices.extend(local_indices);
                    unresolved.extend(local_controllers);
                    continue;
                }
                if edge.reason.is_some() {
                    return Err(format!("unproved module demand edge: {source}"));
                }
                if let Some(dispatch) = &edge.module_carry_access_dispatch {
                    let ordinal = edge
                        .demand_index_alternatives
                        .as_ref()
                        .into_iter()
                        .flatten()
                        .flatten()
                        .find(|requirement| requirement.selector.id == dispatch.selector_id)
                        .and_then(|r| r.selector.selected(branch_selections))
                        .ok_or_else(|| "unresolved collection carry dispatch index".to_owned())?;
                    let target = self
                        .module_demand
                        .as_ref()
                        .and_then(|scope| {
                            scope.carry_member_phases.get(&(
                                dispatch.binding_id.clone(),
                                dispatch.access_kind.clone(),
                                ordinal,
                            ))
                        })
                        .ok_or_else(|| "unproved collection carry dispatch member".to_owned())?;
                    if endpoint_ids.insert(target.clone()) {
                        queue.push(target.clone());
                    }
                }
                for request in &edge.generated_occurrence_demands {
                    if request.requirements.iter().any(|r| {
                        r.incompatible(branch_selections)
                            || r.selector.selected(branch_selections).is_none()
                    }) {
                        continue;
                    }
                    let Some(ordinal) = request.selector.selected(branch_selections) else {
                        pending_indices
                            .insert(request.selector.id.clone(), Arc::clone(&request.selector));
                        pending_generation_endpoints.insert(endpoint_key(&edge.to));
                        continue;
                    };
                    let template_stage = format!(
                        "geometry-stage:{}\0*\0{}",
                        request.template_element_id,
                        request.stage_path.join(".")
                    );
                    if request.loop_member_binder_id.is_none()
                        && !self
                            .geometry_prerequisite_index_by_key
                            .contains_key(&template_stage)
                    {
                        return Err(format!(
                            "unproved generated template stage: {template_stage}"
                        ));
                    }
                    generated_occurrences.insert(SelectedGeneratedOccurrence {
                        template_element_id: request.template_element_id.clone(),
                        stage_path: request.stage_path.clone(),
                        loop_member_binder_id: request.loop_member_binder_id.clone(),
                        singleton_loop_member: request.singleton_loop_member,
                        ordinal,
                        generation_endpoint_id: endpoint_key(&edge.to),
                    });
                    if expand_generated
                        && request.loop_member_binder_id.is_none()
                        && endpoint_ids.insert(template_stage.clone())
                    {
                        queue.push(template_stage);
                    }
                }
                let target = endpoint_key(&edge.to);
                if endpoint_ids.insert(target.clone()) {
                    queue.push(target);
                }
            }
        }
        let pending_controllers: Vec<_> = if unresolved.is_empty() {
            Vec::new()
        } else {
            self.controller_candidates(branch_selections)
                .into_iter()
                .filter(|candidate| {
                    unresolved.contains(&candidate.controller_id)
                        && endpoint_ids.contains(&candidate.source_endpoint_id)
                })
                .collect()
        };
        let pending_controller_sources = pending_controllers
            .iter()
            .map(|candidate| candidate.source_endpoint_id.clone())
            .collect();
        let pending_controller_ids = pending_controllers
            .into_iter()
            .map(|candidate| candidate.controller_id)
            .collect();
        if let Some(controller) = unresolved.difference(&pending_controller_ids).next() {
            return Err(format!("unproved module demand controller: {controller}"));
        }
        Ok(ModuleDemandProjection {
            endpoint_ids,
            completion_wait_indices,
            pending_controller_ids,
            pending_controller_sources,
            pending_indices,
            generated_occurrences,
            pending_generation_endpoints,
        })
    }

    /// Binding IDs that directly or transitively depend on a geometry
    /// property. Scalar forwarding declarations participate in the same
    /// dependency ordering as the geometry-derived binding they expose.
    pub(crate) fn bindings_with_active_geometry_property_dependency(
        &self,
        branch_selections: &HashMap<String, String>,
    ) -> HashSet<String> {
        let mut binding_dependents = HashMap::<String, Vec<String>>::new();
        let mut geometry_dependent_bindings = HashSet::new();
        for edge in &self.edges {
            if !edge_is_active(edge, branch_selections) || edge.from.kind != "binding" {
                continue;
            }
            match edge.to.kind.as_str() {
                "element" | "geometry-value" | "geometry-stage" | "module-occurrence"
                | "style-property" => {
                    geometry_dependent_bindings.insert(edge.from.id.clone());
                }
                "binding" => binding_dependents
                    .entry(edge.to.id.clone())
                    .or_default()
                    .push(edge.from.id.clone()),
                _ => {}
            }
        }
        let mut pending = geometry_dependent_bindings
            .iter()
            .cloned()
            .collect::<Vec<_>>();
        while let Some(dependency_id) = pending.pop() {
            for dependent_id in binding_dependents.get(&dependency_id).into_iter().flatten() {
                if geometry_dependent_bindings.insert(dependent_id.clone()) {
                    pending.push(dependent_id.clone());
                }
            }
        }
        geometry_dependent_bindings
    }

    /// Keep geometry-controlled bindings in the existing dependency schedule,
    /// including when selection removes all active geometry prerequisites.
    /// Readiness separately excludes only controllers that are still pending.
    pub(crate) fn bindings_with_geometry_controller(
        &self,
        branch_selections: &HashMap<String, String>,
        pending_only: bool,
    ) -> HashSet<String> {
        self.controller_candidates(branch_selections)
            .into_iter()
            .filter(|candidate| {
                !pending_only || !branch_selections.contains_key(&candidate.controller_id)
            })
            .filter_map(|candidate| {
                let binding_id = candidate.source_endpoint_id.strip_prefix("binding:")?;
                self.edges
                    .iter()
                    .any(|edge| {
                        edge.from.kind == "binding"
                            && edge.from.id == binding_id
                            && matches!(
                                edge.to.kind.as_str(),
                                "element"
                                    | "geometry-value"
                                    | "geometry-stage"
                                    | "module-occurrence"
                                    | "style-property"
                            )
                    })
                    .then(|| binding_id.to_owned())
            })
            .collect()
    }

    pub(crate) fn frame_direct_binding_dependencies<'a>(
        &'a self,
        endpoint_id: &str,
        branch_selections: &HashMap<String, String>,
        inspect_guards: bool,
        mut evaluate_controller: impl FnMut(
            &TypedScalarExpression,
            &HashMap<String, ScalarEvaluation>,
        ) -> ScalarEvaluation,
    ) -> (Vec<&'a str>, bool) {
        let mut bindings = Vec::new();
        let mut pending = false;
        for entry in self
            .geometry_prerequisite_index_by_key
            .get(endpoint_id)
            .into_iter()
            .flat_map(|index| &self.geometry_prerequisite_nodes[*index].outgoing)
        {
            let edge = &self.edges[entry.edge_index];
            if edge.to.kind != "binding"
                || (!inspect_guards && edge.requiredness.as_deref() == Some("conditional"))
            {
                continue;
            }
            let active = edge.requiredness.as_deref() != Some("conditional")
                || edge.activation.as_ref().map_or(true, |activation| {
                    let mut locals = HashMap::new();
                    activation.guards.iter().all(|guard| {
                        match guard.static_selection.as_deref() {
                            Some("selected") => return true,
                            Some("unselected") => return false,
                            _ => {}
                        }
                        if let Some(expression) =
                            guard.controller_expression.as_ref().filter(|_| {
                                guard.controller_kind.as_deref() != Some("geometry-value-coalesce")
                            })
                        {
                            match evaluate_controller(expression, &locals) {
                                ScalarEvaluation::Ok { r#type, value } => {
                                    let branch = branch_for_controller_value(
                                        &value,
                                        &r#type,
                                        &HashSet::from([guard.branch.clone()]),
                                    );
                                    if branch.as_deref() == Some("match:some")
                                        && guard.branch == "match:some"
                                    {
                                        if let (
                                            ScalarType::Optional { value_type },
                                            Some(binder_id),
                                        ) = (&r#type, guard.controller_binder_id.as_ref())
                                        {
                                            if !matches!(value, ScalarValue::None) {
                                                locals.insert(
                                                    binder_id.clone(),
                                                    ScalarEvaluation::Ok {
                                                        r#type: value_type.as_ref().clone(),
                                                        value,
                                                    },
                                                );
                                            }
                                        }
                                    }
                                    branch.as_deref() == Some(guard.branch.as_str())
                                }
                                ScalarEvaluation::Error { .. } => {
                                    pending = true;
                                    false
                                }
                            }
                        } else {
                            branch_selections.get(&guard.controller_id) == Some(&guard.branch)
                        }
                    })
                });
            if active {
                bindings.push(edge.to.id.as_str());
            }
        }
        (bindings, pending)
    }

    /// Binding endpoints on an active forward scalar dependency edge. Both
    /// sides must enter the existing dependency schedule so the prerequisite
    /// can execute before its dependent even when ordinary source progression
    /// has not reached it yet.
    pub(crate) fn bindings_with_active_forward_binding_dependency(
        &self,
        branch_selections: &HashMap<String, String>,
        source_order_by_binding_id: &HashMap<String, usize>,
    ) -> HashSet<String> {
        let mut scheduled_binding_ids = HashSet::new();
        for edge in &self.edges {
            if !edge_is_active(edge, branch_selections)
                || edge.from.kind != "binding"
                || edge.to.kind != "binding"
            {
                continue;
            }
            let Some(dependent_source_order) = source_order_by_binding_id.get(&edge.from.id) else {
                continue;
            };
            let Some(prerequisite_source_order) = source_order_by_binding_id.get(&edge.to.id)
            else {
                continue;
            };
            if prerequisite_source_order > dependent_source_order {
                scheduled_binding_ids.insert(edge.from.id.clone());
                scheduled_binding_ids.insert(edge.to.id.clone());
            }
        }
        scheduled_binding_ids
    }

    /// Immutable binding prerequisites of forward geometry inputs and recipes.
    /// Follow active edges; control-owned declarations keep their event fence.
    pub(crate) fn early_geometry_input_bindings(
        &self,
        branch_selections: &HashMap<String, String>,
        binding_orders: &HashMap<String, usize>,
        element_orders: &HashMap<String, usize>,
        linear_bindings: &HashSet<String>,
        geometry_value_orders: &HashMap<String, usize>,
        geometry_value_selector_bindings: &HashMap<String, HashSet<String>>,
    ) -> HashSet<String> {
        let mut prerequisites = HashMap::<&str, Vec<&str>>::new();
        // The source clock of an eager immutable value may be later than a
        // legitimate forward reader. Propagate the earliest ordinary reader
        // clock through exact active value-to-value dependencies. Only typed
        // collection-selector bindings can seed the early binding closure.
        let mut value_orders = if geometry_value_selector_bindings.is_empty() {
            HashMap::new()
        } else {
            geometry_value_orders.clone()
        };
        let mut value_dependencies = HashMap::<String, Vec<String>>::new();
        for edge in &self.edges {
            #[cfg(test)]
            EARLY_PROJECTION_EDGE_VISITS.with(|count| count.set(count.get() + 1));
            if edge.from.kind == "binding"
                && edge.to.kind == "binding"
                && edge_is_active(edge, branch_selections)
            {
                prerequisites
                    .entry(&edge.from.id)
                    .or_default()
                    .push(&edge.to.id);
            }
            if !value_orders.is_empty()
                && edge.to.kind == "geometry-value"
                && edge.module_completion.is_none()
                && edge_is_active(edge, branch_selections)
            {
                let target_key = endpoint_key(&edge.to);
                if let Some(target_order) = value_orders.get_mut(&target_key) {
                    if edge.from.kind == "geometry-value" {
                        let source_key = endpoint_key(&edge.from);
                        if geometry_value_orders.contains_key(&source_key) {
                            value_dependencies
                                .entry(source_key)
                                .or_default()
                                .push(target_key);
                        }
                    } else {
                        let reader_order = match edge.from.kind.as_str() {
                            "element" => element_orders.get(&edge.from.id),
                            "binding" if linear_bindings.contains(&edge.from.id) => {
                                binding_orders.get(&edge.from.id)
                            }
                            _ => None,
                        };
                        if let Some(reader_order) = reader_order {
                            *target_order = (*target_order).min(*reader_order);
                        }
                    }
                }
            }
        }
        // One minimum-clock traversal; a node is finalized only once, even
        // when many readers or alias paths converge (or a cycle is present).
        let mut pending_values = std::collections::BinaryHeap::from(
            value_orders
                .iter()
                .map(|(key, order)| std::cmp::Reverse((*order, key.clone())))
                .collect::<Vec<_>>(),
        );
        let mut finalized_values = HashSet::new();
        while let Some(std::cmp::Reverse((order, key))) = pending_values.pop() {
            if !finalized_values.insert(key.clone()) {
                continue;
            }
            for target in value_dependencies.get(&key).into_iter().flatten() {
                if let Some(target_order) = value_orders.get_mut(target) {
                    if order < *target_order {
                        *target_order = order;
                        pending_values.push(std::cmp::Reverse((order, target.clone())));
                    }
                }
            }
        }
        let mut early = HashSet::new();
        for edge in &self.edges {
            #[cfg(test)]
            EARLY_PROJECTION_EDGE_VISITS.with(|count| count.set(count.get() + 1));
            let recipe = edge.from.kind == "transformation-recipe";
            if edge.to.kind != "binding" || !edge_is_active(edge, branch_selections) {
                continue;
            }
            let consumer_order = match edge.from.kind.as_str() {
                "element" => element_orders.get(&edge.from.id),
                "geometry-value" => {
                    let key = endpoint_key(&edge.from);
                    if !geometry_value_selector_bindings
                        .get(&key)
                        .is_some_and(|ids| ids.contains(&edge.to.id))
                    {
                        continue;
                    }
                    value_orders.get(&key)
                }
                _ if recipe => None,
                _ => continue,
            };
            if !recipe && consumer_order.is_none() {
                continue;
            }
            let mut pending = vec![edge.to.id.as_str()];
            let mut closure = HashSet::new();
            let mut has_forward = recipe;
            while let Some(binding_id) = pending.pop() {
                if !linear_bindings.contains(binding_id) || !closure.insert(binding_id) {
                    continue;
                }
                has_forward |= binding_orders
                    .get(binding_id)
                    .is_some_and(|order| consumer_order.is_some_and(|consumer| order > consumer));
                pending.extend(prerequisites.get(binding_id).into_iter().flatten().copied());
            }
            if has_forward {
                early.extend(closure.into_iter().map(str::to_owned));
            }
        }
        early
    }

    /// Scalar bindings referenced by if/match selectors in immutable geometry
    /// values. Source ranges associate the selector expressions with existing
    /// canonical graph edges; binding identities are never resolved here.
    pub(crate) fn bindings_with_active_geometry_value_selector_dependency(
        &self,
        branch_selections: &HashMap<String, String>,
        selector_spans_by_endpoint_id: &HashMap<String, Vec<(usize, usize)>>,
    ) -> HashSet<String> {
        self.geometry_value_selector_binding_ids_by_endpoint_id(
            branch_selections,
            selector_spans_by_endpoint_id,
        )
        .into_values()
        .flatten()
        .collect()
    }

    /// Direct canonical binding dependencies for each geometry-value selector.
    /// The source spans distinguish if/match selector edges from other scalar
    /// inputs to the same geometry value; binding IDs remain graph-owned.
    pub(crate) fn geometry_value_selector_binding_ids_by_endpoint_id(
        &self,
        branch_selections: &HashMap<String, String>,
        selector_spans_by_endpoint_id: &HashMap<String, Vec<(usize, usize)>>,
    ) -> HashMap<String, HashSet<String>> {
        let mut bindings_by_endpoint_id = HashMap::<String, HashSet<String>>::new();
        for edge in &self.edges {
            if edge.from.kind != "geometry-value"
                || edge.to.kind != "binding"
                || !edge_is_active(edge, branch_selections)
            {
                continue;
            }
            let Some((edge_start, edge_end)) = edge.span else {
                continue;
            };
            let endpoint_id = endpoint_key(&edge.from);
            if selector_spans_by_endpoint_id
                .get(&endpoint_id)
                .is_some_and(|selector_spans| {
                    selector_spans
                        .iter()
                        .any(|(start, end)| edge_start >= *start && edge_end <= *end)
                })
            {
                bindings_by_endpoint_id
                    .entry(endpoint_id)
                    .or_default()
                    .insert(edge.to.id.clone());
            }
        }
        bindings_by_endpoint_id
    }

    pub(crate) fn active_scheduled_binding_prerequisites(
        &self,
        branch_selections: &HashMap<String, String>,
        scheduled_binding_ids: &HashSet<String>,
    ) -> HashMap<String, HashSet<String>> {
        let mut prerequisites_by_binding_id = HashMap::<String, HashSet<String>>::new();
        for edge in &self.edges {
            if edge.from.kind != "binding"
                || edge.to.kind != "binding"
                || !edge_is_active(edge, branch_selections)
                || !scheduled_binding_ids.contains(&edge.from.id)
                || !scheduled_binding_ids.contains(&edge.to.id)
            {
                continue;
            }
            prerequisites_by_binding_id
                .entry(edge.from.id.clone())
                .or_default()
                .insert(edge.to.id.clone());
        }
        prerequisites_by_binding_id
    }

    pub(crate) fn ready_dependency_scheduled_binding_ids<'graph>(
        &'graph self,
        readiness: DependencyScheduledBindingReadiness<'_>,
        topology: &OnceCell<DependencyScheduledBindingTopology<'graph>>,
    ) -> HashSet<String> {
        if readiness.candidate_binding_ids.is_empty() {
            return HashSet::new();
        }
        #[cfg(test)]
        SCHEDULED_NONEMPTY_CALLS.with(|count| count.set(count.get() + 1));
        let topology = topology.get_or_init(|| {
            let mut outgoing_edges = HashMap::<String, Vec<&ConditionalDependencyEdge>>::new();
            let mut endpoints = HashMap::<String, &ConditionalDependencyEndpoint>::new();
            for edge in &self.edges {
                #[cfg(test)]
                READINESS_EDGE_VISITS.with(|count| count.set(count.get() + 1));
                let from_id = endpoint_key(&edge.from);
                let to_id = endpoint_key(&edge.to);
                endpoints.entry(from_id.clone()).or_insert(&edge.from);
                endpoints.entry(to_id.clone()).or_insert(&edge.to);
                outgoing_edges.entry(from_id).or_default().push(edge);
            }
            DependencyScheduledBindingTopology {
                outgoing_edges,
                endpoints,
            }
        });

        let context = GeometryPropertyReadinessContext {
            outgoing_edges: &topology.outgoing_edges,
            endpoints: &topology.endpoints,
            branch_selections: readiness.branch_selections,
            resolver: readiness.resolver,
            state: readiness.state,
            completed_element_ids: readiness.completed_element_ids,
            evaluated_geometry_values: readiness.evaluated_geometry_values,
            geometry_value_index_by_endpoint_id: readiness.geometry_value_index_by_endpoint_id,
            source_order_by_binding_id: Some(readiness.source_order_by_binding_id),
        };
        let pending_controllers =
            self.bindings_with_geometry_controller(readiness.branch_selections, true);
        let selected_candidate_ids = readiness
            .candidate_binding_ids
            .iter()
            .filter(|id| !pending_controllers.contains(*id))
            .cloned()
            .collect::<Vec<_>>();
        let mut ready = Self::ready_geometry_dependent_binding_ids_from_context(
            &selected_candidate_ids,
            &context,
        );
        let candidate_ids = readiness
            .candidate_binding_ids
            .iter()
            .cloned()
            .collect::<HashSet<_>>();
        let mut readiness_by_endpoint = HashMap::new();
        let mut visiting = HashSet::new();
        let mut progressed = true;
        while progressed {
            progressed = false;
            for binding_id in &selected_candidate_ids {
                if ready.contains(binding_id) {
                    continue;
                }
                let endpoint_id = format!("binding:{binding_id}");
                let prerequisites = context.outgoing_edges.get(&endpoint_id);
                let prerequisites_ready = prerequisites.map_or(true, |edges| {
                    edges
                        .iter()
                        .filter(|edge| edge_is_active(edge, context.branch_selections))
                        .all(|edge| {
                            if edge.to.kind == "binding"
                                && candidate_ids.contains(&edge.to.id)
                                && ready.contains(&edge.to.id)
                            {
                                return true;
                            }
                            if edge.to.kind == "binding"
                                && !candidate_ids.contains(&edge.to.id)
                                && context.source_order_by_binding_id.is_some_and(
                                    |source_order_by_binding_id| {
                                        source_order_by_binding_id
                                            .get(&edge.to.id)
                                            .zip(source_order_by_binding_id.get(binding_id))
                                            .is_some_and(|(prerequisite, dependent)| {
                                                prerequisite < dependent
                                            })
                                    },
                                )
                            {
                                return true;
                            }
                            geometry_property_prerequisites_are_ready(
                                &endpoint_key(&edge.to),
                                &context,
                                &mut readiness_by_endpoint,
                                &mut visiting,
                            )
                        })
                });
                if !prerequisites_ready {
                    continue;
                }
                ready.insert(binding_id.clone());
                progressed = true;
            }
        }
        ready
    }

    pub(crate) fn has_activation(&self) -> bool {
        !self.guarded_edge_indices.is_empty()
    }

    pub(crate) fn controller_candidates(
        &self,
        branch_selections: &HashMap<String, String>,
    ) -> Vec<ConditionalDependencyControllerCandidate<'_>> {
        #[cfg(test)]
        {
            CONTROLLER_CANDIDATE_INVOCATIONS.with(|count| count.set(count.get() + 1));
            CONTROLLER_CANDIDATE_GRAPH_GUARDED_EDGE_COUNT.with(|count| {
                if count.get() == 0 {
                    count.set(self.guarded_edge_indices.len());
                }
            });
            CONTROLLER_CANDIDATE_GRAPH_TOTAL_EDGE_COUNT.with(|count| {
                if count.get() == 0 {
                    count.set(self.edges.len());
                }
            });
        }
        let mut candidates = HashMap::<String, ConditionalDependencyControllerCandidate<'_>>::new();
        for edge_index in &self.guarded_edge_indices {
            #[cfg(test)]
            CONTROLLER_CANDIDATE_EDGE_VISITS.with(|count| count.set(count.get() + 1));
            let edge = &self.edges[*edge_index];
            let Some(activation) = edge.activation.as_ref() else {
                continue;
            };
            let mut source_endpoint_id = None;
            let mut source_outgoing = None;
            let mut source_outgoing_resolved = false;
            for (guard_index, guard) in activation.guards.iter().enumerate() {
                let is_geometry_coalesce =
                    guard.controller_kind.as_deref() == Some("geometry-value-coalesce");
                let expression = guard.controller_expression.as_ref();
                if expression.is_none() && !is_geometry_coalesce {
                    continue;
                }
                let prefix = &activation.guards[..guard_index];
                if !activation_path_is_active(prefix, branch_selections) {
                    continue;
                }
                let source_endpoint_id =
                    source_endpoint_id.get_or_insert_with(|| endpoint_key(&edge.from));
                if !source_outgoing_resolved {
                    source_outgoing = self
                        .geometry_prerequisite_index_by_key
                        .get(source_endpoint_id)
                        .map(|index| self.geometry_prerequisite_nodes[*index].outgoing.as_slice());
                    source_outgoing_resolved = true;
                }
                let candidate = candidates
                    .entry(guard.controller_id.clone())
                    .or_insert_with(|| ConditionalDependencyControllerCandidate {
                        controller_id: guard.controller_id.clone(),
                        source_endpoint_id: source_endpoint_id.clone(),
                        controller_kind: guard.controller_kind.clone(),
                        expression,
                        branches: Vec::new(),
                        prerequisite_endpoint_ids: Vec::new(),
                        lexical_guards: prefix,
                    });
                // Module atomicity forwards this activation to consumers.
                // Their prerequisites must not become the producer's own
                // controller prerequisites (which would wait for its output).
                if candidate.source_endpoint_id != *source_endpoint_id {
                    continue;
                }
                if !candidate.branches.contains(&guard.branch) {
                    candidate.branches.push(guard.branch.clone());
                }
                for prerequisite in source_outgoing.unwrap_or_default() {
                    #[cfg(test)]
                    CONTROLLER_CANDIDATE_INNER_PREREQUISITE_EDGE_VISITS
                        .with(|count| count.set(count.get() + 1));
                    let prerequisite = &self.edges[prerequisite.edge_index];
                    let prerequisite_guards = prerequisite
                        .activation
                        .as_ref()
                        .map(|activation| activation.guards.as_slice())
                        .unwrap_or_default();
                    if !activation_path_matches(prerequisite_guards, prefix)
                        || !edge_is_active(prerequisite, branch_selections)
                    {
                        continue;
                    }
                    let endpoint_id = endpoint_key(&prerequisite.to);
                    if !candidate.prerequisite_endpoint_ids.contains(&endpoint_id) {
                        candidate.prerequisite_endpoint_ids.push(endpoint_id);
                    }
                }
            }
        }
        #[cfg(test)]
        if !candidates.is_empty() {
            CONTROLLER_CANDIDATE_NONEMPTY_RESULTS.with(|count| count.set(count.get() + 1));
        }
        candidates.into_values().collect()
    }

    fn bindings_for_lexical_guards(
        guards: &[ConditionalDependencyGuard],
        selections: &HashMap<String, String>,
        evaluations: &HashMap<String, ScalarEvaluation>,
    ) -> Option<HashMap<String, ScalarEvaluation>> {
        let mut locals = HashMap::new();
        for guard in guards {
            if !activation_path_is_active(std::slice::from_ref(guard), selections) {
                return None;
            }
            let Some(id) = guard.controller_binder_id.as_ref() else {
                continue;
            };
            let Some(ScalarEvaluation::Ok {
                r#type: ScalarType::Optional { value_type },
                value,
            }) = evaluations.get(&guard.controller_id)
            else {
                return None;
            };
            if matches!(value, ScalarValue::None) {
                return None;
            }
            locals.insert(
                id.clone(),
                ScalarEvaluation::Ok {
                    r#type: value_type.as_ref().clone(),
                    value: value.clone(),
                },
            );
        }
        Some(locals)
    }

    pub(crate) fn controller_lexical_bindings(
        &self,
        candidate: &ConditionalDependencyControllerCandidate<'_>,
        selections: &HashMap<String, String>,
        evaluations: &HashMap<String, ScalarEvaluation>,
        inline_captures: Option<&[String]>,
    ) -> Option<HashMap<String, ScalarEvaluation>> {
        let mut locals =
            Self::bindings_for_lexical_guards(candidate.lexical_guards, selections, evaluations)?;
        if let Some(captures) = inline_captures {
            let mut active = self
                .edges
                .iter()
                .filter(|edge| {
                    endpoint_key(&edge.to) == candidate.source_endpoint_id
                        && edge.from.kind != "module-occurrence"
                        && edge.kind == "geometry"
                })
                .filter_map(|edge| {
                    let guards = edge
                        .activation
                        .as_ref()
                        .map(|a| a.guards.as_slice())
                        .unwrap_or_default();
                    let locals =
                        Self::bindings_for_lexical_guards(guards, selections, evaluations)?;
                    captures
                        .iter()
                        .all(|id| locals.contains_key(id))
                        .then_some(locals)
                });
            let captured = active.next()?;
            if active.next().is_some() {
                return None;
            }
            locals.extend(captured);
        }
        Some(locals)
    }

    #[allow(clippy::too_many_arguments)]
    pub(crate) fn endpoint_is_ready(
        &self,
        endpoint_id: &str,
        branch_selections: &HashMap<String, String>,
        resolver: &dyn ScalarDocumentBindingResolver,
        state: &EvaluationState,
        evaluated_geometry_values: &[bool],
        geometry_value_index_by_endpoint_id: &HashMap<String, usize>,
        completed_element_ids: Option<&HashSet<ElementId>>,
    ) -> bool {
        self.endpoint_is_ready_inner(
            endpoint_id,
            &DependencyReadinessContext {
                branch_selections,
                resolver,
                state,
                completed_element_ids,
                evaluated_geometry_values,
                geometry_value_index_by_endpoint_id,
            },
            &mut HashSet::new(),
        )
    }

    pub(crate) fn geometry_prerequisites_are_ready(
        &self,
        endpoint_id: &str,
        branch_selections: &HashMap<String, String>,
        state: &EvaluationState,
        completed_element_ids: Option<&HashSet<ElementId>>,
    ) -> bool {
        #[cfg(test)]
        GEOMETRY_READINESS_CALLS.with(|count| count.set(count.get() + 1));
        let context = GeometryDependencyReadinessContext {
            branch_selections,
            state,
            completed_element_ids,
        };
        self.geometry_prerequisite_index_by_key
            .get(endpoint_id)
            .map_or(true, |&index| {
                self.active_geometry_prerequisites_are_ready(index, &context, &mut HashSet::new())
            })
    }

    /// A rank-sorted release pass can still skip a predecessor at its source
    /// fence. Read the current pass's completion state before releasing aliases.
    pub(crate) fn geometry_value_prerequisites_are_ready(
        &self,
        endpoint_id: &str,
        branch_selections: &HashMap<String, String>,
        evaluated: &[bool],
        index_by_endpoint_id: &HashMap<String, usize>,
    ) -> bool {
        self.edges
            .iter()
            .filter(|edge| {
                endpoint_key(&edge.from) == endpoint_id
                    && edge.to.kind == "geometry-value"
                    && edge_is_active(edge, branch_selections)
            })
            .all(|edge| {
                index_by_endpoint_id
                    .get(&endpoint_key(&edge.to))
                    .and_then(|index| evaluated.get(*index))
                    .copied()
                    .unwrap_or(false)
            })
    }

    /// Whether an active, evaluated drawable depends on this geometry value.
    /// Terminal release uses this to distinguish unavailable values that can
    /// still produce user-facing diagnostics from Module occurrences excluded
    /// by the current evaluation limit.
    pub(crate) fn geometry_value_has_evaluated_element_consumer(
        &self,
        endpoint_id: &str,
        branch_selections: &HashMap<String, String>,
        evaluated_element_ids: &HashSet<ElementId>,
    ) -> bool {
        let mut dependents_by_prerequisite =
            HashMap::<String, Vec<&ConditionalDependencyEndpoint>>::new();
        for edge in &self.edges {
            if edge_is_active(edge, branch_selections) {
                dependents_by_prerequisite
                    .entry(endpoint_key(&edge.to))
                    .or_default()
                    .push(&edge.from);
            }
        }

        let mut pending = vec![endpoint_id.to_owned()];
        let mut visited = HashSet::new();
        while let Some(prerequisite_id) = pending.pop() {
            if !visited.insert(prerequisite_id.clone()) {
                continue;
            }
            for dependent in dependents_by_prerequisite
                .get(&prerequisite_id)
                .into_iter()
                .flatten()
            {
                if dependent.kind == "element" && evaluated_element_ids.contains(&dependent.id) {
                    return true;
                }
                pending.push(endpoint_key(dependent));
            }
        }
        false
    }

    #[cfg(test)]
    pub(crate) fn ready_geometry_dependent_binding_ids(
        &self,
        candidate_binding_ids: &[String],
        branch_selections: &HashMap<String, String>,
        resolver: &dyn ScalarDocumentBindingResolver,
        state: &EvaluationState,
        evaluated_geometry_values: &[bool],
        geometry_value_index_by_endpoint_id: &HashMap<String, usize>,
    ) -> HashSet<String> {
        if candidate_binding_ids.is_empty() {
            return HashSet::new();
        }
        let mut outgoing_edges = HashMap::<String, Vec<&ConditionalDependencyEdge>>::new();
        let mut endpoints = HashMap::<String, &ConditionalDependencyEndpoint>::new();
        for edge in &self.edges {
            #[cfg(test)]
            READINESS_EDGE_VISITS.with(|count| count.set(count.get() + 1));
            let from_id = endpoint_key(&edge.from);
            let to_id = endpoint_key(&edge.to);
            endpoints.entry(from_id.clone()).or_insert(&edge.from);
            endpoints.entry(to_id.clone()).or_insert(&edge.to);
            if edge_is_active(edge, branch_selections) {
                outgoing_edges.entry(from_id).or_default().push(edge);
            }
        }

        let context = GeometryPropertyReadinessContext {
            outgoing_edges: &outgoing_edges,
            endpoints: &endpoints,
            branch_selections,
            resolver,
            state,
            evaluated_geometry_values,
            geometry_value_index_by_endpoint_id,
            source_order_by_binding_id: None,
            completed_element_ids: None,
        };
        Self::ready_geometry_dependent_binding_ids_from_context(candidate_binding_ids, &context)
    }

    fn ready_geometry_dependent_binding_ids_from_context(
        candidate_binding_ids: &[String],
        context: &GeometryPropertyReadinessContext<'_>,
    ) -> HashSet<String> {
        let mut ready = HashSet::new();
        let mut readiness_by_endpoint = HashMap::new();
        let mut visiting = HashSet::new();
        for binding_id in candidate_binding_ids {
            let endpoint_id = format!("binding:{binding_id}");
            let Some(prerequisites) = context.outgoing_edges.get(&endpoint_id) else {
                continue;
            };
            if !prerequisites.is_empty()
                && prerequisites
                    .iter()
                    .filter(|edge| edge_is_active(edge, context.branch_selections))
                    .all(|edge| {
                        geometry_property_prerequisites_are_ready(
                            &endpoint_key(&edge.to),
                            context,
                            &mut readiness_by_endpoint,
                            &mut visiting,
                        )
                    })
            {
                ready.insert(binding_id.clone());
            }
        }
        ready
    }

    pub(crate) fn geometry_prerequisites_have_failed(
        &self,
        endpoint_id: &str,
        branch_selections: &HashMap<String, String>,
        state: &EvaluationState,
    ) -> bool {
        if state.errors.is_empty() {
            return false;
        }
        let current_element_id = endpoint_id.strip_prefix("element:").unwrap_or(endpoint_id);
        self.edges
            .iter()
            .filter(|edge| {
                #[cfg(test)]
                READINESS_EDGE_VISITS.with(|count| count.set(count.get() + 1));
                endpoint_key(&edge.from) == endpoint_id && edge_is_active(edge, branch_selections)
            })
            .any(|edge| {
                if !matches!(edge.to.kind.as_str(), "element" | "geometry-stage") {
                    return false;
                }
                let dependency_id = edge.to.owner_id.as_deref().unwrap_or(&edge.to.id);
                dependency_id != current_element_id
                    && state
                        .errors
                        .iter()
                        .any(|error| error.element_id == dependency_id)
            })
    }

    pub(crate) fn unavailable_module_instance_prerequisite(
        &self,
        endpoint_id: &str,
        branch_selections: &HashMap<String, String>,
        failed_instance_ids: &HashSet<ElementId>,
        included_instance_ids: &HashSet<ElementId>,
    ) -> Option<(ElementId, bool)> {
        let mut excluded_instance_id = None;
        for edge_index in self
            .module_occurrence_edge_indices_by_from
            .get(endpoint_id)
            .into_iter()
            .flatten()
        {
            let edge = &self.edges[*edge_index];
            #[cfg(test)]
            MODULE_PREREQUISITE_EDGE_VISITS.with(|count| count.set(count.get() + 1));
            if !edge_is_active(edge, branch_selections) {
                continue;
            }
            let instance_id = edge
                .to
                .id
                .strip_prefix("module-occurrence:")
                .unwrap_or(&edge.to.id);
            if failed_instance_ids.contains(instance_id) {
                return Some((instance_id.to_owned(), true));
            }
            if !included_instance_ids.contains(instance_id) {
                excluded_instance_id = Some(instance_id.to_owned());
            }
        }
        excluded_instance_id.map(|instance_id| (instance_id, false))
    }

    /// Canonical direct selected data prerequisites for a retained frame
    /// admission. Do not admit unknown guarded or temporal carry edges.
    /// The caller maps the returned template endpoints to its actual frame.
    pub(super) fn retained_direct_inputs(
        &self,
        endpoint: &str,
        branches: &HashMap<String, String>,
        mut could_wait: impl FnMut(&str, &str) -> bool,
        mut evaluate: impl FnMut(
            &TypedScalarExpression,
            &HashMap<String, ScalarEvaluation>,
        ) -> ScalarEvaluation,
    ) -> Vec<RetainedDirectInput> {
        let mut result = Vec::new();
        for entry in self
            .geometry_prerequisite_index_by_key
            .get(endpoint)
            .into_iter()
            .flat_map(|i| &self.geometry_prerequisite_nodes[*i].outgoing)
        {
            let edge = &self.edges[entry.edge_index];
            if edge.reason.is_some()
                || edge.module_completion.is_some()
                || edge.temporal_carry_demand
                || edge.module_conservative_scheduling_owner.is_some()
                || edge.generated_selection_stage
                || edge.module_carry_demand_only
                || self
                    .ordered_reads(endpoint)
                    .iter()
                    .any(|read| read.matches_stage(edge))
            {
                continue;
            }
            let target = &edge.to;
            let id = if target.kind == "geometry-stage" {
                target.owner_id.as_ref().unwrap_or(&target.id)
            } else {
                &target.id
            };
            let mut receipts = Vec::new();
            let active = if let Some(alternatives) =
                self.retained_logical_activations.get(&entry.edge_index)
            {
                could_wait(&target.kind, id)
                    && alternatives.iter().any(|activation| {
                        retained_guard_locals(Some(activation), &mut evaluate).is_some_and(
                            |(_locals, selected)| {
                                receipts = selected;
                                true
                            },
                        )
                    })
            } else if edge.requiredness.as_deref() != Some("conditional") {
                edge_is_active(edge, branches)
            } else if !could_wait(&target.kind, id) {
                false
            } else {
                edge.activation.is_some()
                    && retained_guard_locals(edge.activation.as_ref(), &mut evaluate).is_some_and(
                        |(_locals, selected)| {
                            receipts = selected;
                            true
                        },
                    )
            };
            result.push((target.kind.clone(), id.clone(), active, receipts));
        }
        result
    }

    /// The separate ordered projection cannot invent a dependency. Join
    /// every row to its actual compiler-typed property operand and owner
    /// from the same validated request. Ordinary graph edges remain intact.
    pub(crate) fn validate_ordered_generated_occurrence_reads(
        &self,
        input: &super::types::EvaluationInput,
    ) -> Result<(), String> {
        if input.module_materialization.is_none()
            && self.ordered_generated_occurrence_reads.is_empty()
            && self.retained_logical_activations.is_empty()
        {
            return Ok(());
        }
        let failure = || "unproved ordered generated occurrence read".to_owned();
        let mut expressions: HashMap<String, Vec<&Value>> = HashMap::new();
        let mut source_orders: HashMap<String, f64> = HashMap::new();
        fn rows(value: Option<&Value>) -> &[Value] {
            value
                .and_then(Value::as_array)
                .map(Vec::as_slice)
                .unwrap_or_default()
        }
        if let Some(program) = input.binding_versions.as_ref() {
            for version in rows(program.get("versions")) {
                for (field, prefix) in [("bindingId", "binding:"), ("versionId", "version:")] {
                    if let Some(id) = version.get(field).and_then(Value::as_str) {
                        let key = format!("{prefix}{id}");
                        if let Some(order) = version.get("sourceOrder").and_then(Value::as_f64) {
                            source_orders.insert(key.clone(), order);
                        }
                        if let Some(expression) = version.get("initializer") {
                            expressions.entry(key).or_default().push(expression);
                        }
                    }
                }
            }
            for row in rows(program.get("elementSourceOrders")) {
                if let (Some(id), Some(order)) = (
                    row.get("elementId").and_then(Value::as_str),
                    row.get("sourceOrder").and_then(Value::as_f64),
                ) {
                    source_orders.insert(format!("element:{id}"), order);
                }
            }
        }
        for row in rows(
            input
                .scalar_program
                .as_ref()
                .and_then(|p| p.get("statements")),
        ) {
            if let Some(id) = row.get("bindingId").and_then(Value::as_str) {
                let key = format!("binding:{id}");
                if let Some(order) = row.get("sourceOrder").and_then(Value::as_f64) {
                    source_orders.insert(key.clone(), order);
                }
                if let Some(expression) = row.get("declaration").and_then(|d| d.get("initializer"))
                {
                    expressions.entry(key).or_default().push(expression);
                }
            }
        }
        for row in rows(input.source_statement_indices.as_ref()) {
            if let (Some(id), Some(order)) = (
                row.get("elementId").and_then(Value::as_str),
                row.get("statementIndex").and_then(Value::as_f64),
            ) {
                source_orders
                    .entry(format!("element:{id}"))
                    .or_insert(order);
            }
        }
        for payload in [
            input
                .scalar_expression_payload
                .as_ref()
                .and_then(|p| p.get("numericBindings")),
            input.condition_expressions.as_ref(),
            input.property_bindings.as_ref(),
            input.text_templates.as_ref(),
            input.text_property_bindings.as_ref(),
        ] {
            for row in rows(payload) {
                if let Some(id) = row.get("elementId").and_then(Value::as_str) {
                    expressions
                        .entry(format!("element:{id}"))
                        .or_default()
                        .push(row);
                }
            }
        }
        let elements = input
            .elements
            .iter()
            .filter_map(|element| super::types::element_id(element).map(|id| (id, element)))
            .collect::<HashMap<_, _>>();
        // Mandatory direct proof is scoped by the actual materialized Module
        // and physical loop ancestry, not by the supplied optional metadata.
        let mut scoped_cache: HashMap<String, bool> = HashMap::new();
        let mut generated_scope = |id: &str| {
            *scoped_cache.entry(id.to_owned()).or_insert_with(|| {
                let mut current = elements.get(id).copied();
                let mut module = current
                    .is_some_and(|e| super::types::element_type(e) == Some("moduleInstance"));
                let mut seen = HashSet::new();
                while let Some(parent) = current.and_then(super::types::parent_group_id) {
                    if !seen.insert(parent.clone()) {
                        return false;
                    }
                    current = elements.get(&parent).copied();
                    match current.and_then(super::types::element_type) {
                        Some("moduleInstance") => module = true,
                        Some("forGroup") if module => return true,
                        _ => {}
                    }
                }
                false
            })
        };
        let binding_owners = input
            .module_materialization
            .as_ref()
            .and_then(|m| m.generated_read_binding_ownership.as_ref())
            .into_iter()
            .flat_map(|m| &m.binding_owners)
            .map(|o| (o.binding_id.as_str(), o.instance_id.as_str()))
            .collect::<HashMap<_, _>>();
        let program = input.binding_versions.as_ref();
        let loop_owners = rows(program.and_then(|p| p.get("forGroupOwners")))
            .iter()
            .filter_map(|r| {
                Some((
                    r.get("ownerStatementId")?.as_str()?,
                    r.get("elementId")?.as_str()?,
                ))
            })
            .collect::<HashMap<_, _>>();
        let mut binding_loops = HashMap::<String, HashSet<String>>::new();
        let mut loop_cache = HashMap::<String, HashSet<String>>::new();
        let mut element_loops = |id: &str| {
            loop_cache
                .entry(id.to_owned())
                .or_insert_with(|| {
                    let mut result = HashSet::new();
                    let mut current = elements.get(id).copied();
                    let mut seen = HashSet::new();
                    while let Some(parent) = current.and_then(super::types::parent_group_id) {
                        if !seen.insert(parent.clone()) {
                            break;
                        }
                        current = elements.get(&parent).copied();
                        if current.and_then(super::types::element_type) == Some("forGroup") {
                            result.insert(parent);
                        }
                    }
                    result
                })
                .clone()
        };
        for version in rows(program.and_then(|p| p.get("versions"))) {
            let Some(binding) = version.get("bindingId").and_then(Value::as_str) else {
                continue;
            };
            let mut loops = HashSet::new();
            for frame in rows(version.get("control").and_then(|c| c.get("ownerChain"))) {
                if frame.get("kind").and_then(Value::as_str) != Some("forGroup") {
                    continue;
                }
                if let Some(owner) = frame
                    .get("ownerStatementId")
                    .and_then(Value::as_str)
                    .and_then(|o| loop_owners.get(o))
                {
                    loops.insert((*owner).to_owned());
                    loops.extend(element_loops(owner));
                }
            }
            binding_loops
                .entry(format!("binding:{binding}"))
                .or_insert(loops);
        }
        let mut mandatory = HashMap::new();
        let mut module_cache = HashMap::<String, Option<String>>::new();
        let mut module_owner = |id: &str| {
            module_cache
                .entry(id.to_owned())
                .or_insert_with(|| {
                    let mut current = elements.get(id).copied();
                    let mut seen = HashSet::new();
                    while let Some(element) = current {
                        if super::types::element_type(element) == Some("moduleInstance") {
                            return super::types::element_id(element);
                        }
                        let parent = super::types::parent_group_id(element)?;
                        if !seen.insert(parent.clone()) {
                            return None;
                        }
                        current = elements.get(&parent).copied();
                    }
                    None
                })
                .clone()
        };
        for source in expressions.keys() {
            let owner = source.strip_prefix("element:").or_else(|| {
                source
                    .strip_prefix("binding:")
                    .and_then(|id| binding_owners.get(id).copied())
            });
            if let Some(owner) = owner.filter(|id| generated_scope(id)) {
                mandatory.insert(source.clone(), module_owner(owner));
            }
        }
        if mandatory.is_empty()
            && self.ordered_generated_occurrence_reads.is_empty()
            && self.retained_logical_activations.is_empty()
        {
            return Ok(());
        }
        let mut budget = 1_000_000usize;
        let mut proved_templates = HashSet::new();
        let mut sources = self
            .ordered_generated_occurrence_reads
            .keys()
            .cloned()
            .collect::<HashSet<_>>();
        let mut logical_by_source: HashMap<
            String,
            Vec<(usize, &Vec<ConditionalDependencyActivation>)>,
        > = HashMap::new();
        for (index, alternatives) in &self.retained_logical_activations {
            let source = endpoint_key(&self.edges[*index].from);
            sources.insert(source.clone());
            logical_by_source
                .entry(source)
                .or_default()
                .push((*index, alternatives));
        }
        sources.extend(mandatory.keys().cloned());
        for source in &sources {
            let reads = self
                .ordered_generated_occurrence_reads
                .get(source)
                .map(Vec::as_slice)
                .unwrap_or_default();
            let direct_authority = direct_guard_authority(
                expressions
                    .get(source)
                    .map(Vec::as_slice)
                    .ok_or_else(failure)?,
                &mut budget,
            )?;
            if let Some(reader_module) = mandatory.get(source) {
                for entry in self
                    .geometry_prerequisite_index_by_key
                    .get(source)
                    .into_iter()
                    .flat_map(|i| &self.geometry_prerequisite_nodes[*i].outgoing)
                {
                    let edge = &self.edges[entry.edge_index];
                    if edge.reason.is_some()
                        || edge.module_completion.is_some()
                        || edge.temporal_carry_demand
                        || edge.module_conservative_scheduling_owner.is_some()
                        || edge.generated_selection_stage
                        || edge.module_carry_demand_only
                    {
                        continue;
                    }
                    let Some(paths) =
                        logical_edge_key(edge).and_then(|key| direct_authority.logical.get(&key))
                    else {
                        continue;
                    };
                    let ordinary = edge
                        .activation
                        .as_ref()
                        .map(|a| a.guards.as_slice())
                        .unwrap_or_default();
                    let mut applicable = paths
                        .iter()
                        .filter(|path| {
                            let nonlogical = path
                                .iter()
                                .filter(|g| !g.logical)
                                .cloned()
                                .collect::<Vec<_>>();
                            direct_guard_matches(source, ordinary, &nonlogical)
                        })
                        .peekable();
                    if applicable.peek().is_some()
                        && applicable.all(|p| p.iter().any(|g| g.logical))
                        && !self
                            .retained_logical_activations
                            .contains_key(&entry.edge_index)
                    {
                        return Err(failure());
                    }
                }
                let reader_loops = source
                    .strip_prefix("element:")
                    .map(&mut element_loops)
                    .or_else(|| binding_loops.get(source).cloned())
                    .unwrap_or_default();
                for (key, paths) in &direct_authority.indexed {
                    let (template, _, _, order) = key;
                    if !generated_scope(template)
                        || module_owner(template).as_ref() != reader_module.as_ref()
                        || !source_orders
                            .get(source)
                            .is_some_and(|s| f64::from_bits(*order) < *s)
                        || !element_loops(template).is_subset(&reader_loops)
                    {
                        continue;
                    }
                    for path in paths {
                        if !reads.iter().any(|r| {
                            ordered_property_key(r) == *key
                                && direct_guard_matches(
                                    source,
                                    r.activation
                                        .as_ref()
                                        .map(|a| a.guards.as_slice())
                                        .unwrap_or_default(),
                                    path,
                                )
                        }) {
                            return Err(failure());
                        }
                    }
                }
            }
            for read in reads {
                let source_order = source_orders.get(source).ok_or_else(failure)?;
                let key = ordered_property_key(read);
                let full_guards = read
                    .activation
                    .as_ref()
                    .map(|a| a.guards.as_slice())
                    .unwrap_or_default();
                let ordinary_guards = read
                    .stage_activation
                    .as_ref()
                    .or(read.activation.as_ref())
                    .map(|a| a.guards.as_slice())
                    .unwrap_or_default();
                if !source_order.is_finite()
                    || !direct_authority.indexed.get(&key).is_some_and(|paths| {
                        paths.iter().any(|path| {
                            if !direct_guard_matches(source, full_guards, path) {
                                return false;
                            }
                            if !read.stage_fence_only {
                                return true;
                            }
                            let ordinary = path
                                .iter()
                                .filter(|guard| !guard.logical)
                                .cloned()
                                .collect::<Vec<_>>();
                            direct_guard_matches(source, ordinary_guards, &ordinary)
                        })
                    })
                {
                    return Err(failure());
                }
                // A stage fence must not hide a coincident authored ordinary
                // unindexed read of this same stage under the same path.
                if read.stage_fence_only
                    && direct_authority
                        .logical
                        .get(&LogicalReadKey::Stage(
                            read.template_element_id.clone(),
                            read.stage_path.clone(),
                        ))
                        .is_some_and(|paths| {
                            paths.iter().any(|path| {
                                let ordinary = path
                                    .iter()
                                    .filter(|guard| !guard.logical)
                                    .cloned()
                                    .collect::<Vec<_>>();
                                direct_guard_matches(source, ordinary_guards, &ordinary)
                            })
                        })
                {
                    return Err(failure());
                }
                if proved_templates.insert(read.template_element_id.clone()) {
                    let mut element = elements
                        .get(&read.template_element_id)
                        .copied()
                        .ok_or_else(failure)?;
                    let mut module = false;
                    let mut generated_scope = false;
                    let mut ancestors = HashSet::new();
                    while let Some(parent) = super::types::parent_group_id(element) {
                        if !ancestors.insert(parent.clone()) {
                            return Err(failure());
                        }
                        element = elements.get(&parent).copied().ok_or_else(failure)?;
                        match super::types::element_type(element) {
                            Some("moduleInstance") => module = true,
                            Some("forGroup") if module => {
                                generated_scope = true;
                                break;
                            }
                            _ => {}
                        }
                    }
                    if !generated_scope {
                        return Err(failure());
                    }
                }
                if read.stage_fence_only
                    && !self
                        .geometry_prerequisite_index_by_key
                        .get(source)
                        .is_some_and(|index| {
                            self.geometry_prerequisite_nodes[*index]
                                .outgoing
                                .iter()
                                .any(|entry| read.matches_stage(&self.edges[entry.edge_index]))
                        })
                {
                    return Err(failure());
                }
            }
            for (index, alternatives) in logical_by_source.get(source).into_iter().flatten() {
                let edge = &self.edges[*index];
                let key = logical_edge_key(edge).ok_or_else(failure)?;
                let paths = direct_authority.logical.get(&key).ok_or_else(failure)?;
                let ordinary = edge
                    .activation
                    .as_ref()
                    .map(|a| a.guards.as_slice())
                    .unwrap_or_default();
                let applicable = paths
                    .iter()
                    .filter(|path| {
                        let nonlogical = path
                            .iter()
                            .filter(|guard| !guard.logical)
                            .cloned()
                            .collect::<Vec<_>>();
                        direct_guard_matches(source, ordinary, &nonlogical)
                    })
                    .collect::<Vec<_>>();
                if applicable.is_empty()
                    || applicable.iter().any(|path| {
                        !path.iter().any(|guard| guard.logical)
                            || !alternatives
                                .iter()
                                .any(|a| direct_guard_matches(source, &a.guards, path))
                    })
                    || alternatives.iter().any(|a| {
                        !applicable
                            .iter()
                            .any(|path| direct_guard_matches(source, &a.guards, path))
                    })
                {
                    return Err(failure());
                }
            }
        }
        Ok(())
    }

    pub(crate) fn ordered_reads(&self, endpoint: &str) -> &[OrderedGeneratedOccurrenceRead] {
        self.ordered_generated_occurrence_reads
            .get(endpoint)
            .map(Vec::as_slice)
            .unwrap_or_default()
    }
    pub(crate) fn evaluate_ordered_read_index(
        read: &OrderedGeneratedOccurrenceRead,
        mut evaluate: impl FnMut(
            &TypedScalarExpression,
            &HashMap<String, ScalarEvaluation>,
        ) -> ScalarEvaluation,
    ) -> Option<(usize, RetainedGuardSelections)> {
        let (locals, guards) = retained_guard_locals(read.activation.as_ref(), &mut evaluate)?;
        let ScalarEvaluation::Ok {
            value: ScalarValue::Number(value),
            ..
        } = evaluate(&read.index, &locals)
        else {
            return None;
        };
        if !value.is_finite()
            || value < 0.0
            || value.fract() != 0.0
            || value > 9_007_199_254_740_991.0
        {
            return None;
        }
        Some((value as usize, guards))
    }

    // Snapshot-reader edges include transitive scheduling fences. Only project
    // direct data inputs into a concrete frame. The scalar evaluator appends
    // the selected conditional reads before the frame is retired.
    pub(super) fn generated_inputs(
        &self,
        template: &str,
        frame: &HashMap<ElementId, ElementId>,
    ) -> HashSet<String> {
        let mut inputs = HashSet::new();
        for entry in self
            .geometry_prerequisite_index_by_key
            .get(&format!("element:{template}"))
            .into_iter()
            .flat_map(|i| &self.geometry_prerequisite_nodes[*i].outgoing)
        {
            let edge = &self.edges[entry.edge_index];
            if edge.to.kind == "module-occurrence"
                || !edge.generated_occurrence_demands.is_empty()
                || !edge_is_active(edge, &HashMap::new())
            {
                continue;
            }
            let owner = match edge.to.kind.as_str() {
                "geometry-stage" => edge.to.owner_id.as_ref(),
                "element" => Some(&edge.to.id),
                _ => None,
            };
            if let Some(id) = owner {
                if !self
                    .module_demand()
                    .is_some_and(|scope| scope.sparse_instance_ids.contains(id))
                {
                    let runtime = frame.get(id).unwrap_or(id);
                    inputs.insert(format!("element:{runtime}"));
                    if edge.to.kind == "geometry-stage" {
                        inputs.insert(format!(
                            "geometry-stage:{}",
                            super::transformation_stage_key(runtime, &edge.to.stage_path)
                        ));
                    }
                }
            } else {
                inputs.insert(endpoint_key(&edge.to));
            }
        }
        inputs
    }

    /// The selected demand graph can grow after a provisional snapshot read.
    /// At publication, withdraw the transitive consumers of every failed
    /// calculation-only occurrence using the canonical active edges.
    pub(crate) fn withdrawn_module_consumers(
        &self,
        failed_endpoints: impl Iterator<Item = String>,
        branch_selections: &HashMap<String, String>,
        actual_readers: impl FnOnce() -> HashMap<String, Vec<String>>,
        allows_endpoint: impl Fn(&str, &str, Option<&str>) -> bool,
    ) -> HashSet<String> {
        let mut pending = failed_endpoints.collect::<Vec<_>>();
        if pending.is_empty() {
            return HashSet::new();
        }
        let mut reverse: HashMap<String, Vec<&ConditionalDependencyEndpoint>> = HashMap::new();
        for edge in self.edges.iter().filter(|edge| {
            edge.module_completion != Some(ModuleCompletionDependency::SnapshotReader)
                // Concrete publications carry output and predecessor edges,
                // including unchanged checkpoints of skipped invocations.
                && !(edge.to.kind == "transformation-recipe"
                    && matches!(edge.from.kind.as_str(), "geometry-stage" | "transformation-recipe"))
                // Static prerequisites include unselected recipe arguments.
                // The invocation records executed scalar lookups.
                && !(edge.from.kind == "transformation-recipe" && edge.to.kind == "binding")
                && edge_is_active(edge, branch_selections)
                && allows_endpoint(
                    &edge.from.kind,
                    &edge.from.id,
                    edge.from.owner_id.as_deref(),
                )
        }) {
            reverse
                .entry(endpoint_key(&edge.to))
                .or_default()
                .push(&edge.from);
        }
        let readers = actual_readers();
        let mut visited = HashSet::new();
        while let Some(key) = pending.pop() {
            if !visited.insert(key.clone()) {
                continue;
            }
            if let Some(ids) = readers.get(&key) {
                pending.extend(ids.iter().cloned());
            }
            for source in reverse.get(&key).into_iter().flatten() {
                pending.push(endpoint_key(source));
                if source.kind == "style-property" {
                    if let Some(owner) = &source.owner_id {
                        pending.push(format!("element:{owner}"));
                    }
                }
            }
        }
        visited
    }

    pub(crate) fn binding_ids_depending_on_module_bindings(
        &self,
        local_binding_prefixes: &[String],
        branch_selections: &HashMap<String, String>,
    ) -> HashSet<String> {
        let mut unavailable_bindings = HashSet::new();
        let mut pending = self
            .edges
            .iter()
            .flat_map(|edge| [&edge.from, &edge.to])
            .filter(|endpoint| {
                endpoint.kind == "binding"
                    && local_binding_prefixes
                        .iter()
                        .any(|prefix| endpoint.id.starts_with(prefix))
            })
            .map(endpoint_key)
            .collect::<Vec<_>>();
        let mut visited = HashSet::new();
        while let Some(endpoint_id) = pending.pop() {
            if !visited.insert(endpoint_id.clone()) {
                continue;
            }
            for edge in self.edges.iter().filter(|edge| {
                endpoint_key(&edge.to) == endpoint_id && edge_is_active(edge, branch_selections)
            }) {
                if edge.from.kind != "binding" {
                    continue;
                }
                unavailable_bindings.insert(edge.from.id.clone());
                pending.push(endpoint_key(&edge.from));
            }
        }
        unavailable_bindings
    }

    fn active_geometry_prerequisites_are_ready(
        &self,
        endpoint_index: usize,
        context: &GeometryDependencyReadinessContext<'_>,
        visiting: &mut HashSet<usize>,
    ) -> bool {
        self.geometry_prerequisite_nodes[endpoint_index]
            .outgoing
            .iter()
            .all(|prerequisite| {
                #[cfg(test)]
                GEOMETRY_READINESS_EDGE_VISITS.with(|count| count.set(count.get() + 1));
                !edge_is_active(
                    &self.edges[prerequisite.edge_index],
                    context.branch_selections,
                ) || self.geometry_prerequisite_is_ready_inner(
                    prerequisite.target_index,
                    context,
                    visiting,
                )
            })
    }

    fn geometry_prerequisite_is_ready_inner(
        &self,
        endpoint_index: usize,
        context: &GeometryDependencyReadinessContext<'_>,
        visiting: &mut HashSet<usize>,
    ) -> bool {
        #[cfg(test)]
        GEOMETRY_READINESS_RECURSIVE_CALLS.with(|count| count.set(count.get() + 1));
        if !visiting.insert(endpoint_index) {
            return false;
        }
        let endpoint = match self.geometry_prerequisite_nodes[endpoint_index].first_occurrence {
            DependencyEndpointLocation::From(edge_index) => &self.edges[edge_index].from,
            DependencyEndpointLocation::To(edge_index) => &self.edges[edge_index].to,
        };
        let ready = match endpoint.kind.as_str() {
            // Geometry-value prerequisites are released in the same canonical
            // rank-sorted pass; only drawable prerequisites can be pending on
            // the element loop when this readiness snapshot is taken.
            "geometry-value" => true,
            "geometry-stage" => geometry_stage_prerequisite_ready(
                endpoint,
                context.state,
                context.completed_element_ids,
            ),
            "element" => element_geometry_prerequisite_ready(
                context.state,
                &endpoint.id,
                context.completed_element_ids,
            ),
            "module-occurrence" => context.state.instance_base_geometry.contains_key(
                endpoint
                    .id
                    .strip_prefix("module-occurrence:")
                    .unwrap_or(&endpoint.id),
            ),
            "binding" | "style-property" => {
                self.active_geometry_prerequisites_are_ready(endpoint_index, context, visiting)
            }
            _ => true,
        };
        visiting.remove(&endpoint_index);
        ready
    }

    fn endpoint_is_ready_inner(
        &self,
        endpoint_id: &str,
        context: &DependencyReadinessContext<'_>,
        visiting: &mut HashSet<String>,
    ) -> bool {
        if !visiting.insert(endpoint_id.to_owned()) {
            return false;
        }
        let endpoint = self
            .edges
            .iter()
            .flat_map(|edge| [&edge.from, &edge.to])
            .find(|endpoint| endpoint_key(endpoint) == endpoint_id);
        let Some(endpoint) = endpoint else {
            visiting.remove(endpoint_id);
            return false;
        };
        let ready = match endpoint.kind.as_str() {
            "geometry-value" => context
                .geometry_value_index_by_endpoint_id
                .get(endpoint_id)
                .and_then(|index| context.evaluated_geometry_values.get(*index))
                .copied()
                .unwrap_or(false),
            "geometry-stage" => geometry_stage_prerequisite_ready(
                endpoint,
                context.state,
                context.completed_element_ids,
            ),
            "element" => element_geometry_prerequisite_ready(
                context.state,
                &endpoint.id,
                context.completed_element_ids,
            ),
            "module-occurrence" => context.state.instance_base_geometry.contains_key(
                endpoint
                    .id
                    .strip_prefix("module-occurrence:")
                    .unwrap_or(&endpoint.id),
            ),
            "style-property" => self
                .edges
                .iter()
                .filter(|edge| {
                    endpoint_key(&edge.from) == endpoint_id
                        && edge_is_active(edge, context.branch_selections)
                })
                .all(|edge| {
                    self.endpoint_is_ready_inner(&endpoint_key(&edge.to), context, visiting)
                }),
            "binding" => {
                let prerequisites_ready = self
                    .edges
                    .iter()
                    .filter(|edge| {
                        endpoint_key(&edge.from) == endpoint_id
                            && edge_is_active(edge, context.branch_selections)
                    })
                    .all(|edge| {
                        self.endpoint_is_ready_inner(&endpoint_key(&edge.to), context, visiting)
                    });
                prerequisites_ready
                    && matches!(
                        context
                            .resolver
                            .resolve_binding(&endpoint.id, context.state),
                        super::scalars::ScalarEvaluation::Ok { .. }
                    )
            }
            _ => false,
        };
        visiting.remove(endpoint_id);
        ready
    }

    /// Scheduling-only frame preparation. The selected frame closure supplies
    /// the demanded endpoints; neither this query nor the resulting ranks add
    /// any demand. The source loop and exact materialized Module owner must
    /// agree with the compiler-authored conservative preparation edge.
    pub(crate) fn selected_geometry_preparation_indices(
        &self,
        frame_template: &str,
        instance_owner: &str,
        selected_endpoints: &HashSet<&str>,
        result: &mut HashSet<usize>,
    ) {
        let key = format!("element:{frame_template}");
        let Some(index) = self.geometry_prerequisite_index_by_key.get(&key) else {
            return;
        };
        for entry in &self.geometry_prerequisite_nodes[*index].outgoing {
            let edge = &self.edges[entry.edge_index];
            if edge.from.kind == "element"
                && edge.from.id == frame_template
                && edge.to.kind == "geometry-value"
                && edge.module_conservative_scheduling_owner.as_deref() == Some(instance_owner)
                && edge.span.is_none()
                && edge.reason.is_none()
                && edge.module_completion.is_none()
                && !edge.generated_selection_stage
                && !edge.temporal_carry_demand
                && !edge.module_carry_demand_only
                && selected_endpoints.contains(endpoint_key(&edge.to).as_str())
            {
                result.insert(entry.edge_index);
            }
        }
    }

    #[cfg(test)]
    pub(crate) fn project(
        &self,
        element_ids: &[ElementId],
        evaluation_limit_index: usize,
        branch_selections: &HashMap<String, String>,
    ) -> ActivatedConditionalDependencies {
        self.project_with_selected_preparations(
            element_ids,
            evaluation_limit_index,
            branch_selections,
            &HashSet::new(),
        )
    }

    /// The ordinary graph projection alone owns dynamic preparation order.
    /// Use a reverse index over possible edges; each candidate owner needs
    /// one traversal, not one graph search per member. Accepted dependencies
    /// are scheduling-only and never become value-demand or controller edges.
    fn conditional_frame_preparation_dependencies(
        &self,
        branch_selections: &HashMap<String, String>,
    ) -> Vec<(String, String)> {
        if self.conditional_frame_preparations.is_empty() {
            return Vec::new();
        }
        let mut reverse = HashMap::<String, HashSet<String>>::new();
        for edge in &self.edges {
            if edge.temporal_carry_demand
                || edge.module_carry_demand_only
                || !edge_may_be_active(edge, branch_selections)
            {
                continue;
            }
            reverse
                .entry(endpoint_key(&edge.to))
                .or_default()
                .insert(endpoint_key(&edge.from));
        }
        let mut owner_order = Vec::new();
        let mut candidates = HashMap::<&str, Vec<&ConditionalFramePreparation>>::new();
        for row in &self.conditional_frame_preparations {
            let key = row.owner_element_id.as_str();
            if !candidates.contains_key(key) {
                owner_order.push(key);
            }
            candidates.entry(key).or_default().push(row);
        }
        let mut admitted = Vec::new();
        for owner in owner_order {
            let owner_key = format!("element:{owner}");
            let mut pending = vec![owner_key.clone()];
            let mut readers = HashSet::new();
            while let Some(current) = pending.pop() {
                if !readers.insert(current.clone()) {
                    continue;
                }
                if let Some(dependents) = reverse.get(&current) {
                    pending.extend(dependents.iter().cloned());
                }
            }
            for row in &candidates[owner] {
                if readers.contains(&row.producer_endpoint_id) {
                    continue;
                }
                admitted.push((owner_key.clone(), row.producer_endpoint_id.clone()));
                reverse
                    .entry(row.producer_endpoint_id.clone())
                    .or_default()
                    .insert(owner_key.clone());
            }
        }
        admitted
    }

    pub(crate) fn project_with_selected_preparations(
        &self,
        element_ids: &[ElementId],
        evaluation_limit_index: usize,
        branch_selections: &HashMap<String, String>,
        selected_preparations: &HashSet<usize>,
    ) -> ActivatedConditionalDependencies {
        let mut endpoint_by_id = HashMap::<String, &ConditionalDependencyEndpoint>::new();
        let mut dependencies_by_node = HashMap::<String, Vec<String>>::new();
        let mut endpoint_order = Vec::<String>::new();
        for (index, edge) in self.edges.iter().enumerate() {
            let from = endpoint_key(&edge.from);
            let to = endpoint_key(&edge.to);
            if !endpoint_by_id.contains_key(&from) {
                endpoint_order.push(from.clone());
                endpoint_by_id.insert(from.clone(), &edge.from);
            }
            if !endpoint_by_id.contains_key(&to) {
                endpoint_order.push(to.clone());
                endpoint_by_id.insert(to.clone(), &edge.to);
            }
            if !(edge_is_active(edge, branch_selections)
                || selected_preparations.contains(&index)
                    && edge_activation_is_ready(edge, branch_selections))
            {
                continue;
            }
            let dependencies = dependencies_by_node.entry(from).or_default();
            if !dependencies.contains(&to) {
                dependencies.push(to);
            }
        }
        for (from, to) in self.conditional_frame_preparation_dependencies(branch_selections) {
            let dependencies = dependencies_by_node.entry(from).or_default();
            if !dependencies.contains(&to) {
                dependencies.push(to);
            }
        }
        let mut traversal = DependencyTraversal {
            dependencies_by_node: &dependencies_by_node,
            endpoint_by_id: &endpoint_by_id,
            visit_state: HashMap::new(),
            stack: Vec::new(),
            ordered_endpoints: Vec::new(),
            cycles: Vec::new(),
            cycle_keys: HashSet::new(),
        };
        for node_id in endpoint_order {
            traversal.visit(&node_id);
        }
        let mut evaluation_order = traversal
            .ordered_endpoints
            .iter()
            .filter_map(|id| endpoint_by_id.get(id))
            .filter(|endpoint| endpoint.kind == "element")
            .map(|endpoint| endpoint.id.clone())
            .collect::<Vec<_>>();
        for element_id in element_ids.iter().take(evaluation_limit_index) {
            if !evaluation_order.contains(element_id) {
                evaluation_order.push(element_id.clone());
            }
        }
        ActivatedConditionalDependencies {
            evaluation_order,
            dependency_order: traversal.ordered_endpoints,
            cycles: traversal.cycles,
        }
    }
}

struct DependencyTraversal<'a> {
    dependencies_by_node: &'a HashMap<String, Vec<String>>,
    endpoint_by_id: &'a HashMap<String, &'a ConditionalDependencyEndpoint>,
    visit_state: HashMap<String, u8>,
    stack: Vec<String>,
    ordered_endpoints: Vec<String>,
    cycles: Vec<DependencyError>,
    cycle_keys: HashSet<String>,
}

impl<'a> DependencyTraversal<'a> {
    fn visit(&mut self, node_id: &str) {
        // Enter/exit frames preserve the recursive edge encounter order and
        // active cycle path without consuming one native stack frame per node.
        let mut pending = vec![(node_id.to_owned(), false)];
        while let Some((node_id, exiting)) = pending.pop() {
            if exiting {
                self.stack.pop();
                self.visit_state.insert(node_id.clone(), 2);
                self.ordered_endpoints.push(node_id);
                continue;
            }
            match self.visit_state.get(&node_id).copied() {
                Some(2) => continue,
                Some(1) => {
                    let start = self.stack.iter().position(|id| id == &node_id).unwrap_or(0);
                    let cycle_ids = self.stack[start..]
                        .iter()
                        .cloned()
                        .chain(std::iter::once(node_id.to_owned()))
                        .collect::<Vec<_>>();
                    let key = cycle_ids.join("|");
                    if self.cycle_keys.insert(key) {
                        let cycle_endpoints = cycle_ids
                            .iter()
                            .filter_map(|id| self.endpoint_by_id.get(id))
                            .collect::<Vec<_>>();
                        let first = cycle_endpoints.first();
                        let second = cycle_endpoints.get(1).or(first);
                        if let Some(first) = first {
                            self.cycles.push(DependencyError {
                                generated_template_element_id: None,
                                code: Some("dependency-cycle".into()),
                                element_id: diagnostic_endpoint_id(first),
                                element_name: first.name.clone(),
                                missing_dependency_id: second
                                    .map(|endpoint| endpoint_key(endpoint))
                                    .unwrap_or_default(),
                                missing_dependency_name: second
                                    .map(|endpoint| endpoint.name.clone().into()),
                                message: format!(
                                    "依存関係 cycle: {}",
                                    cycle_endpoints
                                        .iter()
                                        .map(|endpoint| endpoint.name.as_str())
                                        .collect::<Vec<_>>()
                                        .join(" -> ")
                                ),
                            });
                        }
                    }
                    continue;
                }
                _ => {}
            }
            self.visit_state.insert(node_id.clone(), 1);
            self.stack.push(node_id.clone());
            let dependencies = self
                .dependencies_by_node
                .get(&node_id)
                .cloned()
                .unwrap_or_default();
            pending.push((node_id, true));
            for dependency_id in dependencies.into_iter().rev() {
                pending.push((dependency_id, false));
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::evaluation::scalars::{ScalarEvaluation, ScalarType};

    #[test]
    fn issue2941_runtime_demand_uses_active_data_edges_and_preserves_completion_wait() {
        let endpoint = |kind: &str, id: &str| serde_json::json!({"kind":kind,"id":id,"name":id});
        let read = endpoint("element", "read");
        let module = endpoint("module-occurrence", "module-occurrence:call");
        let chosen = endpoint("geometry-value", "selected");
        let first = endpoint("binding", "first");
        let second = endpoint("binding", "second");
        let control = endpoint("binding", "control");
        let guard = |branch: &str| {
            serde_json::json!({
                "guards":[{
                    "controllerId":"choose","branch":branch,
                    "controllerExpression":{"kind":"booleanLiteral","span":{"start":0,"end":1},
                        "value":true,"type":{"kind":"boolean"}}
                }]
            })
        };
        let input = serde_json::json!({"edges":[
            {"from":read,"to":module,"moduleCompletion":"snapshot-reader"},
            {"from":read,"to":chosen},
            {"from":module,"to":endpoint("element","unrelated"),"moduleCompletion":"snapshot-member"},
            {"from":module,"to":chosen,"moduleCompletion":"snapshot-member"},
            {"from":chosen,"to":control},
            {"from":chosen,"to":first,"requiredness":"conditional","activation":guard("then")},
            {"from":chosen,"to":second,"requiredness":"conditional","activation":guard("else")}
        ]});
        let graph = decode_conditional_dependency_graph(Some(&input))
            .expect("valid graph")
            .unwrap();
        let seeds = ["element:read".to_owned()];
        let sparse = HashSet::from(["call".to_owned()]);
        let leaves = HashSet::new();
        let waiting = graph
            .project_module_demand(&sparse, &seeds, &leaves, &HashMap::new())
            .unwrap();
        assert_eq!(
            waiting.endpoint_ids,
            HashSet::from([
                "element:read".to_owned(),
                "geometry-value:selected".to_owned(),
                "binding:control".to_owned()
            ])
        );
        assert_eq!(
            waiting.pending_controller_ids,
            HashSet::from(["choose".to_owned()])
        );
        assert_eq!(waiting.completion_wait_indices, vec![0]);
        for (branch, selected, excluded) in
            [("then", "first", "second"), ("else", "second", "first")]
        {
            let demand = graph
                .project_module_demand(
                    &sparse,
                    &seeds,
                    &leaves,
                    &HashMap::from([("choose".to_owned(), branch.to_owned())]),
                )
                .unwrap();
            assert!(demand.endpoint_ids.contains(&format!("binding:{selected}")));
            assert!(!demand.endpoint_ids.contains(&format!("binding:{excluded}")));
            assert!(!demand.endpoint_ids.contains("element:unrelated"));
            assert!(demand.pending_controller_ids.is_empty());
        }
        let ordinary = graph
            .project_module_demand(
                &HashSet::new(),
                &seeds,
                &leaves,
                &HashMap::from([("choose".to_owned(), "then".to_owned())]),
            )
            .unwrap();
        assert!(ordinary.endpoint_ids.contains("element:unrelated"));
        assert!(ordinary.completion_wait_indices.is_empty());
        assert!(graph
            .project_module_demand(
                &sparse,
                &["element:forged".to_owned()],
                &leaves,
                &HashMap::new()
            )
            .is_err());
        let parent = endpoint("module-occurrence", "module-occurrence:parent");
        let mut nested = input.clone();
        nested["edges"].as_array_mut().unwrap().extend([
            serde_json::json!({"from":read,"to":parent,"moduleCompletion":"snapshot-reader"}),
            serde_json::json!({"from":parent,"to":endpoint("element","unrelated"),"moduleCompletion":"snapshot-member"}),
            serde_json::json!({"from":parent,"to":endpoint("element","normalSibling"),"moduleCompletion":"snapshot-member"})
        ]);
        let nested_graph = decode_conditional_dependency_graph(Some(&nested))
            .unwrap()
            .unwrap();
        let nested_demand = nested_graph
            .project_module_demand(
                &sparse,
                &seeds,
                &leaves,
                &HashMap::from([("choose".to_owned(), "then".to_owned())]),
            )
            .unwrap();
        assert!(nested_demand.endpoint_ids.contains("element:normalSibling"));
        assert!(!nested_demand.endpoint_ids.contains("element:unrelated"));
        let mut malformed = input;
        malformed["edges"][1]["moduleCompletion"] = serde_json::json!("snapshot-reader");
        assert!(decode_conditional_dependency_graph(Some(&malformed)).is_err());
    }

    // Generate the same input for both builds from the repository root:
    // npm exec -- tsx test/fixtures/issue-1681/generate-input.ts > /tmp/issue-1681-input.json
    // ISSUE1681_READINESS_INPUT=/tmp/issue-1681-input.json cargo test --release --manifest-path rust-evaluator/Cargo.toml --lib issue1681_geometry_readiness_benchmark -- --ignored --nocapture --test-threads=1
    #[test]
    #[ignore = "explicit release benchmark; uses the compiler-generated Issue #1681 input"]
    fn issue1681_geometry_readiness_benchmark() {
        let path = std::env::var_os("ISSUE1681_READINESS_INPUT")
            .expect("set ISSUE1681_READINESS_INPUT to the generated benchmark input");
        let input = std::fs::read_to_string(path).unwrap();
        let graph_edges = serde_json::from_str::<Value>(&input).unwrap()["scalarExpressionPayload"]
            ["conditionalDependencyGraph"]["edges"]
            .as_array()
            .unwrap()
            .len();
        let mut expected = None;
        for sample in 0..=5 {
            let request = serde_json::from_str(&input).unwrap();
            GEOMETRY_READINESS_CALLS.with(|count| count.set(0));
            GEOMETRY_READINESS_RECURSIVE_CALLS.with(|count| count.set(0));
            GEOMETRY_READINESS_EDGE_VISITS.with(|count| count.set(0));
            let started = std::time::Instant::now();
            let evaluated = crate::evaluate_document(request).unwrap();
            let elapsed = started.elapsed();
            let calls = GEOMETRY_READINESS_CALLS.with(|count| count.get());
            let recursive_calls = GEOMETRY_READINESS_RECURSIVE_CALLS.with(|count| count.get());
            let visits = GEOMETRY_READINESS_EDGE_VISITS.with(|count| count.get());
            assert!(calls > 0 && recursive_calls > 0);
            assert!(evaluated.errors.is_empty());
            assert!(evaluated.geometry_value_errors.is_empty());
            assert!(evaluated.warnings.is_empty());
            let payload = serde_json::to_value(evaluated).unwrap();
            assert_eq!(payload["computedGeometry"].as_array().unwrap().len(), 300);
            assert_eq!(
                payload["computedGeometryValues"].as_array().unwrap().len(),
                150
            );
            if let Some(expected) = &expected {
                assert_eq!(&payload, expected);
            } else {
                expected = Some(payload);
            }
            if sample > 0 {
                eprintln!(
                    "sample={sample} time_ms={:.3} graph_edges={graph_edges} calls={calls} recursive_calls={recursive_calls} edge_visits={visits}",
                    elapsed.as_secs_f64() * 1_000.0
                );
            }
        }
    }

    #[test]
    fn geometry_readiness_visits_only_outgoing_edges_in_graph_order() {
        let mut edges = (0..64)
            .map(|index| {
                required_edge(
                    endpoint("binding", &format!("unrelated-{index}"), "unrelated"),
                    endpoint("element", "point", "Point"),
                )
            })
            .collect::<Vec<_>>();
        edges.extend([
            required_edge(
                endpoint("geometry-value", "root", "root"),
                endpoint("binding", "scalar", "scalar"),
            ),
            required_edge(
                endpoint("binding", "scalar", "scalar"),
                endpoint("element", "point", "Point"),
            ),
            required_edge(
                endpoint("geometry-value", "root", "root"),
                endpoint("geometry-value", "alias", "alias"),
            ),
        ]);
        let graph = ConditionalDependencyGraph::from_edges(edges);
        let mut state = empty_evaluation_state();
        let selections = HashMap::new();
        let ready = |state: &EvaluationState| {
            graph.geometry_prerequisites_are_ready("geometry-value:root", &selections, state, None)
        };

        GEOMETRY_READINESS_EDGE_VISITS.with(|count| count.set(0));
        assert!(
            !ready(&state),
            "a missing drawable blocks its scalar consumer"
        );
        GEOMETRY_READINESS_EDGE_VISITS.with(|count| assert_eq!(count.get(), 2));

        state
            .computed_geometry
            .insert("point".to_owned(), Value::Null);
        GEOMETRY_READINESS_EDGE_VISITS.with(|count| count.set(0));
        assert!(
            ready(&state),
            "geometry values are released by the ordered value pass"
        );
        GEOMETRY_READINESS_EDGE_VISITS.with(|count| assert_eq!(count.get(), 3));

        GEOMETRY_READINESS_EDGE_VISITS.with(|count| count.set(0));
        assert!(graph.geometry_prerequisites_are_ready(
            "geometry-value:unknown",
            &selections,
            &state,
            None,
        ));
        GEOMETRY_READINESS_EDGE_VISITS.with(|count| assert_eq!(count.get(), 0));
    }

    #[test]
    fn geometry_readiness_uses_current_branch_and_module_occurrence() {
        let graph = decode_conditional_dependency_graph(Some(&serde_json::json!({
            "edges": [
                {
                    "from": {"kind":"geometry-value","id":"root","name":"root"},
                    "to": {"kind":"binding","id":"scalar","name":"scalar"}
                },
                {
                    "from": {"kind":"binding","id":"scalar","name":"scalar"},
                    "to": {"kind":"binding","id":"scalar","name":"scalar"},
                    "requiredness":"conditional",
                    "activation":{"guards":[{"controllerId":"gate","branch":"then"}]}
                },
                {
                    "from": {"kind":"binding","id":"scalar","name":"scalar"},
                    "to": {"kind":"module-occurrence","id":"module-occurrence:one","name":"One"},
                    "requiredness":"conditional",
                    "activation":{"guards":[{"controllerId":"gate","branch":"else"}]}
                }
            ]
        })))
        .unwrap()
        .unwrap();
        let mut state = empty_evaluation_state();
        let ready = |selections: &HashMap<String, String>, state: &EvaluationState| {
            graph.geometry_prerequisites_are_ready("geometry-value:root", selections, state, None)
        };
        let then = HashMap::from([("gate".to_owned(), "then".to_owned())]);
        let otherwise = HashMap::from([("gate".to_owned(), "else".to_owned())]);
        assert!(ready(&HashMap::new(), &state));
        assert!(
            !ready(&then, &state),
            "the selected scalar cycle blocks readiness"
        );
        state
            .instance_base_geometry
            .insert("two".to_owned(), vec![]);
        assert!(
            !ready(&otherwise, &state),
            "another module occurrence does not satisfy the edge"
        );
        state
            .instance_base_geometry
            .insert("one".to_owned(), vec![]);
        assert!(ready(&otherwise, &state));
        assert!(!ready(&then, &state));
        state.instance_base_geometry.remove("one");
        assert!(!ready(&otherwise, &state));
    }

    #[test]
    fn geometry_readiness_uses_first_stage_endpoint_and_current_availability() {
        let mut stage = endpoint("geometry-stage", "stage", "Stage");
        stage.owner_id = Some("owner".to_owned());
        stage.stage_path = vec!["base".to_owned()];
        let graph = ConditionalDependencyGraph::from_edges(vec![
            required_edge(endpoint("geometry-value", "root", "root"), stage),
            required_edge(
                endpoint("geometry-stage", "stage", "Stage"),
                endpoint("element", "owner", "Owner"),
            ),
        ]);
        let mut state = empty_evaluation_state();
        let selections = HashMap::new();
        let ready = |state: &EvaluationState| {
            graph.geometry_prerequisites_are_ready("geometry-value:root", &selections, state, None)
        };
        assert!(!ready(&state));
        state
            .computed_geometry
            .insert("owner".to_owned(), Value::Null);
        assert!(
            !ready(&state),
            "final geometry does not satisfy the base stage"
        );
        state
            .base_transformation_geometry
            .insert("owner".to_owned(), Value::Null);
        assert!(ready(&state));
        state.base_transformation_geometry.clear();
        assert!(!ready(&state));
    }

    fn no_module_occurrence_graph_payload(edge_count: usize, query_count: usize) -> Value {
        assert!(query_count > 0);
        let edges = (0..edge_count)
            .map(|index| {
                let element_index = index % query_count;
                serde_json::json!({
                    "from": {
                        "kind": "element",
                        "id": format!("element-{element_index}"),
                        "name": format!("Element{element_index}")
                    },
                    "to": {
                        "kind": "binding",
                        "id": format!("binding-{index}"),
                        "name": format!("Binding{index}")
                    },
                    "requiredness": "required"
                })
            })
            .collect::<Vec<_>>();
        serde_json::json!({ "edges": edges })
    }

    #[test]
    fn module_prerequisite_lookup_skips_unrelated_edges_without_module_occurrences() {
        let edge_count = 64;
        let query_count = 8;
        let payload = no_module_occurrence_graph_payload(edge_count, query_count);
        let payload_edges = payload["edges"].as_array().unwrap();
        assert!(!payload_edges
            .iter()
            .any(|edge| { edge["to"]["kind"].as_str() == Some("module-occurrence") }));
        // Independent graph oracle: no compiler-supplied module-occurrence
        // prerequisite means every endpoint query has the semantic answer None.
        let expected = None;
        let graph = decode_conditional_dependency_graph(Some(&payload))
            .unwrap()
            .unwrap();
        let selections = HashMap::new();
        let failed = HashSet::new();
        let included = HashSet::new();
        MODULE_PREREQUISITE_EDGE_VISITS.with(|count| count.set(0));
        for index in 0..query_count {
            assert_eq!(
                graph.unavailable_module_instance_prerequisite(
                    &format!("element:element-{index}"),
                    &selections,
                    &failed,
                    &included,
                ),
                expected,
            );
        }
        let edge_visits = MODULE_PREREQUISITE_EDGE_VISITS.with(|count| count.get());
        let independently_expected_full_scan_visits = query_count * edge_count;
        assert_eq!(
            edge_visits,
            0,
            "module-free lookup must avoid unrelated edge visits and endpoint-key work; base full-scan discriminator expects {independently_expected_full_scan_visits} visits, observed {edge_visits}",
        );
    }

    #[test]
    fn module_prerequisite_lookup_empty_graph_control() {
        let graph = decode_conditional_dependency_graph(Some(&serde_json::json!({
            "edges": []
        })))
        .unwrap()
        .unwrap();
        let selections = HashMap::new();
        let failed = HashSet::new();
        let included = HashSet::new();
        MODULE_PREREQUISITE_EDGE_VISITS.with(|count| count.set(0));
        for endpoint_id in ["element:first", "element:second", "element:third"] {
            assert_eq!(
                graph.unavailable_module_instance_prerequisite(
                    endpoint_id,
                    &selections,
                    &failed,
                    &included,
                ),
                None,
            );
        }
        assert_eq!(MODULE_PREREQUISITE_EDGE_VISITS.with(|count| count.get()), 0,);
    }

    fn module_prerequisite_semantics_payload() -> Value {
        serde_json::json!({
            "edges": [
                {
                    "from": { "kind": "element", "id": "target", "name": "Target" },
                    "to": { "kind": "module-occurrence", "id": "module-occurrence:excluded-first", "name": "ExcludedFirst" },
                    "requiredness": "required"
                },
                {
                    "from": { "kind": "element", "id": "other", "name": "Other" },
                    "to": { "kind": "module-occurrence", "id": "module-occurrence:unrelated", "name": "Unrelated" },
                    "requiredness": "required"
                },
                {
                    "from": { "kind": "element", "id": "target", "name": "Target" },
                    "to": { "kind": "binding", "id": "ordinary-binding", "name": "OrdinaryBinding" },
                    "requiredness": "required"
                },
                {
                    "from": { "kind": "element", "id": "target", "name": "Target" },
                    "to": { "kind": "module-occurrence", "id": "module-occurrence:candidate-first", "name": "CandidateFirst" },
                    "requiredness": "required"
                },
                {
                    "from": { "kind": "element", "id": "target", "name": "Target" },
                    "to": { "kind": "module-occurrence", "id": "module-occurrence:excluded-last", "name": "ExcludedLast" },
                    "requiredness": "required"
                },
                {
                    "from": { "kind": "element", "id": "target", "name": "Target" },
                    "to": { "kind": "module-occurrence", "id": "module-occurrence:candidate-last", "name": "CandidateLast" },
                    "requiredness": "required"
                },
                {
                    "from": { "kind": "element", "id": "target", "name": "Target" },
                    "to": { "kind": "module-occurrence", "id": "module-occurrence:then-only", "name": "ThenOnly" },
                    "requiredness": "conditional",
                    "activation": { "guards": [{ "controllerId": "controller", "branch": "then" }] }
                },
                {
                    "from": { "kind": "element", "id": "target", "name": "Target" },
                    "to": { "kind": "module-occurrence", "id": "module-occurrence:else-only", "name": "ElseOnly" },
                    "requiredness": "conditional",
                    "activation": { "guards": [{ "controllerId": "controller", "branch": "else" }] }
                },
                {
                    "from": { "kind": "element", "id": "target", "name": "Target" },
                    "to": { "kind": "module-occurrence", "id": "module-occurrence:static-selected", "name": "StaticSelected" },
                    "requiredness": "conditional",
                    "activation": { "guards": [{ "controllerId": "static", "branch": "then", "staticSelection": "selected" }] }
                },
                {
                    "from": { "kind": "element", "id": "target", "name": "Target" },
                    "to": { "kind": "module-occurrence", "id": "module-occurrence:static-unselected", "name": "StaticUnselected" },
                    "requiredness": "conditional",
                    "activation": { "guards": [{ "controllerId": "static", "branch": "else", "staticSelection": "unselected" }] }
                }
            ]
        })
    }

    #[test]
    fn module_prerequisite_resolution_preserves_activation_and_priority() {
        let payload = module_prerequisite_semantics_payload();
        let graph = decode_conditional_dependency_graph(Some(&payload))
            .unwrap()
            .unwrap();
        let then = HashMap::from([("controller".to_owned(), "then".to_owned())]);
        let else_branch = HashMap::from([("controller".to_owned(), "else".to_owned())]);
        let all_active_then = HashSet::from([
            "excluded-first".to_owned(),
            "candidate-first".to_owned(),
            "excluded-last".to_owned(),
            "candidate-last".to_owned(),
            "then-only".to_owned(),
            "static-selected".to_owned(),
        ]);
        let failed = HashSet::new();

        // Reuse one decoded graph with changing branch and instance state.
        assert_eq!(
            graph.unavailable_module_instance_prerequisite(
                "element:target",
                &then,
                &failed,
                &all_active_then,
            ),
            None,
            "included and available active prerequisites are ready; inactive guards are ignored",
        );

        let excluding_two = HashSet::from([
            "candidate-first".to_owned(),
            "candidate-last".to_owned(),
            "then-only".to_owned(),
            "static-selected".to_owned(),
        ]);
        assert_eq!(
            graph.unavailable_module_instance_prerequisite(
                "element:target",
                &then,
                &failed,
                &excluding_two,
            ),
            Some(("excluded-last".to_owned(), false)),
            "when none failed, preserve the last active excluded prerequisite in graph order",
        );

        let two_failures =
            HashSet::from(["candidate-first".to_owned(), "candidate-last".to_owned()]);
        assert_eq!(
            graph.unavailable_module_instance_prerequisite(
                "element:target",
                &then,
                &two_failures,
                &all_active_then,
            ),
            Some(("candidate-first".to_owned(), true)),
            "return the first active failed prerequisite, even when a later one also failed",
        );

        let late_failure = HashSet::from(["candidate-last".to_owned()]);
        assert_eq!(
            graph.unavailable_module_instance_prerequisite(
                "element:target",
                &then,
                &late_failure,
                &excluding_two,
            ),
            Some(("candidate-last".to_owned(), true)),
            "a failed prerequisite takes priority over earlier excluded prerequisites",
        );

        let all_active_else = HashSet::from([
            "excluded-first".to_owned(),
            "candidate-first".to_owned(),
            "excluded-last".to_owned(),
            "candidate-last".to_owned(),
            "else-only".to_owned(),
            "static-selected".to_owned(),
        ]);
        assert_eq!(
            graph.unavailable_module_instance_prerequisite(
                "element:target",
                &else_branch,
                &failed,
                &all_active_else,
            ),
            None,
            "the else selection activates else-only and deactivates then-only",
        );

        assert_eq!(
            graph.unavailable_module_instance_prerequisite(
                "element:target",
                &then,
                &HashSet::from(["unrelated".to_owned()]),
                &all_active_then,
            ),
            None,
            "other source endpoints and non-module target kinds do not affect this query",
        );
    }

    #[test]
    fn module_prerequisite_graph_decode_rejects_invalid_payloads() {
        assert!(
            decode_conditional_dependency_graph(Some(&serde_json::json!({
                "edges": [{ "from": {}, "to": {} }]
            })))
            .is_err()
        );
        assert!(decode_conditional_dependency_graph(Some(&serde_json::json!({
            "edges": [{
                "from": { "kind": "element", "id": "target", "name": "Target" },
                "to": { "kind": "module-occurrence", "id": "module-occurrence:one", "name": "One" },
                "requiredness": "conditional",
                "activation": { "guards": [{
                    "controllerId": "controller", "branch": "then",
                    "controllerExpression": { "kind": "invalid" }
                }] }
            }]
        })))
        .is_err());
    }

    #[test]
    fn empty_error_readiness_does_not_scan_unrelated_edges() {
        let payload: Value = serde_json::from_str(include_str!(
            "../../../test/fixtures/issue-1474/continuation-2/R2-graph.json"
        ))
        .unwrap();
        let graph = decode_conditional_dependency_graph(Some(&payload))
            .unwrap()
            .unwrap();
        let mut state = empty_evaluation_state();
        let selections = HashMap::new();
        READINESS_EDGE_VISITS.with(|count| count.set(0));
        for edge in graph
            .edges
            .iter()
            .filter(|edge| edge.from.kind == "element" && edge.from.name.starts_with("Fan"))
        {
            assert!(!graph.geometry_prerequisites_have_failed(
                &endpoint_key(&edge.from),
                &selections,
                &state
            ));
        }
        let visits = READINESS_EDGE_VISITS.with(|count| count.get());
        eprintln!("#1474 empty-error readiness edge visits={visits}");
        assert_eq!(
            visits, 0,
            "no prerequisite can have failed when the error set is empty"
        );
        let edge = graph
            .edges
            .iter()
            .find(|edge| edge.from.kind == "element" && edge.from.name == "Fan0")
            .unwrap();
        let dependency_id = edge.to.owner_id.as_deref().unwrap_or(&edge.to.id);
        state.errors.push(DependencyError {
            generated_template_element_id: None,
            code: None,
            element_id: "unrelated".to_owned(),
            element_name: "unrelated".to_owned(),
            missing_dependency_id: "missing".to_owned(),
            missing_dependency_name: None,
            message: "control".to_owned(),
        });
        assert!(!graph.geometry_prerequisites_have_failed(
            &endpoint_key(&edge.from),
            &selections,
            &state
        ));
        state.errors[0].element_id = dependency_id.to_owned();
        assert!(graph.geometry_prerequisites_have_failed(
            &endpoint_key(&edge.from),
            &selections,
            &state
        ));
    }

    #[test]
    fn issue_1476_diamond_projection_preserves_order_on_default_stack() {
        for (name, fixture) in [
            (
                "D1",
                include_str!("../../../test/fixtures/issue-1476/stage6/D1-r1-projection.json"),
            ),
            (
                "D3",
                include_str!("../../../test/fixtures/issue-1476/stage6/D3-r1-projection.json"),
            ),
        ] {
            let payload: Value = serde_json::from_str(fixture).unwrap();
            let graph = decode_conditional_dependency_graph(Some(&payload["graph"]))
                .unwrap()
                .unwrap();
            let element_ids: Vec<String> =
                serde_json::from_value(payload["elementIds"].clone()).unwrap();
            let expected: Vec<String> =
                serde_json::from_value(payload["expectedDependencyOrder"].clone()).unwrap();
            eprintln!("#1476 projecting {name} with {} edges", graph.edges.len());
            let projected = graph.project(&element_ids, element_ids.len(), &HashMap::new());
            assert!(projected.cycles.is_empty());
            assert_eq!(
                projected.dependency_order, expected,
                "frozen edge encounter order"
            );
            let ranks = projected
                .dependency_order
                .iter()
                .enumerate()
                .map(|(rank, id)| (id.as_str(), rank))
                .collect::<HashMap<_, _>>();
            for edge in &graph.edges {
                assert!(
                    ranks[endpoint_key(&edge.to).as_str()]
                        < ranks[endpoint_key(&edge.from).as_str()],
                    "every prerequisite precedes its dependent"
                );
            }
            assert_eq!(projected.evaluation_order.len(), element_ids.len());
            assert_eq!(
                projected.evaluation_order.iter().collect::<HashSet<_>>(),
                element_ids.iter().collect::<HashSet<_>>()
            );
            eprintln!("#1476 {name} projection order and dependency controls PASS");
        }
    }

    #[test]
    fn issue_1476_projection_preserves_conditional_cycle_diagnostics() {
        let graph = ConditionalDependencyGraph::from_edges(vec![
            required_edge(endpoint("element", "a", "A"), endpoint("element", "b", "B")),
            ConditionalDependencyEdge {
                kind: "geometry".to_owned(),
                module_completion: None,
                demand_index_alternatives: None,
                generated_occurrence_demands: Vec::new(),
                generated_selection_stage: false,
                temporal_carry_demand: false,
                module_carry_demand_only: false,
                module_conservative_scheduling_owner: None,
                module_carry_phase_identity: None,
                module_carry_access_dispatch: None,
                reason: None,
                from: endpoint("element", "b", "B"),
                to: endpoint("element", "a", "A"),
                span: None,
                requiredness: Some("conditional".to_owned()),
                activation: Some(ConditionalDependencyActivation {
                    guards: vec![ConditionalDependencyGuard {
                        controller_binder_id: None,
                        controller_id: "controller".to_owned(),
                        branch: "then".to_owned(),
                        controller_kind: None,
                        static_selection: None,
                        controller_expression: None,
                    }],
                }),
            },
        ]);
        let ids = vec!["a".to_owned(), "b".to_owned(), "unconnected".to_owned()];
        let inactive = graph.project(&ids, ids.len(), &HashMap::new());
        assert!(inactive.cycles.is_empty());
        assert_eq!(inactive.evaluation_order, ["b", "a", "unconnected"]);
        let active = graph.project(
            &ids,
            ids.len(),
            &HashMap::from([("controller".to_owned(), "then".to_owned())]),
        );
        assert_eq!(active.evaluation_order, inactive.evaluation_order);
        assert_eq!(active.cycles.len(), 1);
        let cycle = &active.cycles[0];
        assert_eq!(cycle.code.as_deref(), Some("dependency-cycle"));
        assert_eq!(cycle.element_id, "a");
        assert_eq!(cycle.missing_dependency_id, "element:b");
        assert_eq!(cycle.message, "依存関係 cycle: A -> B -> A");
    }

    #[test]
    fn conditional_frame_preparation_requires_every_possible_feedback_path_to_be_excluded() {
        let edge = |from_kind: &str, from_id: &str, to_kind: &str, to_id: &str| {
            serde_json::json!({
                "kind":"geometry",
                "from":{"kind":from_kind,"id":from_id,"name":from_id},
                "to":{"kind":to_kind,"id":to_id,"name":to_id},
                "requiredness":"required"
            })
        };
        let mut a_feedback = edge("geometry-value", "a", "element", "one");
        a_feedback["requiredness"] = serde_json::json!("conditional");
        a_feedback["activation"] =
            serde_json::json!({"guards":[{"controllerId":"gate-a","branch":"else"}]});
        let mut b_feedback = edge("geometry-value", "b", "element", "two");
        b_feedback["requiredness"] = serde_json::json!("conditional");
        b_feedback["activation"] =
            serde_json::json!({"guards":[{"controllerId":"gate-b","branch":"else"}]});
        let payload = serde_json::json!({
            "edges":[
                edge("element","child-one","geometry-value","a"),
                edge("element","child-two","geometry-value","b"),
                a_feedback,b_feedback,
                edge("geometry-value","a","element","two"),
                edge("geometry-value","b","element","one")
            ],
            "conditionalFramePreparations":[
                {"ownerElementId":"one","producerEndpointId":"geometry-value:a","readerEndpointId":"element:child-one"},
                {"ownerElementId":"two","producerEndpointId":"geometry-value:b","readerEndpointId":"element:child-two"}
            ]
        });
        let graph = decode_conditional_dependency_graph(Some(&payload))
            .unwrap()
            .unwrap();
        assert!(graph
            .conditional_frame_preparation_dependencies(&HashMap::new())
            .is_empty());
        let selected = HashMap::from([
            ("gate-a".to_owned(), "then".to_owned()),
            ("gate-b".to_owned(), "then".to_owned()),
        ]);
        // Both individually acyclic candidates would create a scheduling
        // cycle together. The second owner observes the first admitted edge.
        assert_eq!(
            graph.conditional_frame_preparation_dependencies(&selected),
            vec![("element:one".to_owned(), "geometry-value:a".to_owned())]
        );
        let ids = vec![
            "one".to_owned(),
            "two".to_owned(),
            "child-one".to_owned(),
            "child-two".to_owned(),
        ];
        assert!(graph.project(&ids, ids.len(), &selected).cycles.is_empty());
        let selected_feedback = HashMap::from([
            ("gate-a".to_owned(), "else".to_owned()),
            ("gate-b".to_owned(), "else".to_owned()),
        ]);
        assert!(graph
            .conditional_frame_preparation_dependencies(&selected_feedback)
            .is_empty());
        let mut duplicate = payload.clone();
        duplicate["conditionalFramePreparations"]
            .as_array_mut()
            .unwrap()
            .push(payload["conditionalFramePreparations"][0].clone());
        assert!(decode_conditional_dependency_graph(Some(&duplicate)).is_err());
    }

    #[test]
    fn selected_frame_preparation_only_changes_the_proved_owner_rank() {
        let mut a = required_edge(
            endpoint("element", "loop", "Loop"),
            endpoint("geometry-value", "a", "A"),
        );
        a.module_conservative_scheduling_owner = Some("inner".to_owned());
        let mut b = required_edge(
            endpoint("element", "loop", "Loop"),
            endpoint("geometry-value", "b", "B"),
        );
        b.module_conservative_scheduling_owner = Some("inner".to_owned());
        let mut foreign = required_edge(
            endpoint("element", "loop", "Loop"),
            endpoint("geometry-value", "foreign", "Foreign"),
        );
        foreign.module_conservative_scheduling_owner = Some("sibling".to_owned());
        // A deliberately cyclic unavailable alternative must not affect the
        // selected acyclic route. If it is actually selected, fail closed.
        let graph = ConditionalDependencyGraph::from_edges(vec![
            a,
            b,
            foreign,
            required_edge(
                endpoint("geometry-value", "b", "B"),
                endpoint("element", "loop", "Loop"),
            ),
        ]);
        let ids = vec!["loop".to_owned()];
        let mut indices = HashSet::new();
        graph.selected_geometry_preparation_indices(
            "loop",
            "wrong",
            &HashSet::from(["geometry-value:a"]),
            &mut indices,
        );
        assert!(indices.is_empty());
        graph.selected_geometry_preparation_indices(
            "loop",
            "inner",
            &HashSet::from(["geometry-value:a", "geometry-value:foreign"]),
            &mut indices,
        );
        assert_eq!(indices, HashSet::from([0]));
        let selected =
            graph.project_with_selected_preparations(&ids, ids.len(), &HashMap::new(), &indices);
        assert!(selected.cycles.is_empty());
        let rank = |key: &str| {
            selected
                .dependency_order
                .iter()
                .position(|id| id == key)
                .unwrap()
        };
        assert!(rank("geometry-value:a") < rank("element:loop"));
        assert!(rank("element:loop") < rank("geometry-value:b"));
        // No selected preparation becomes an execution-demand edge.
        let demand = graph
            .project_module_demand(
                &HashSet::from(["inner".to_owned()]),
                &["element:loop".to_owned()],
                &HashSet::new(),
                &HashMap::new(),
            )
            .unwrap();
        assert!(!demand.endpoint_ids.contains("geometry-value:a"));
        assert!(!demand.endpoint_ids.contains("geometry-value:b"));
        indices.clear();
        graph.selected_geometry_preparation_indices(
            "loop",
            "inner",
            &HashSet::from(["geometry-value:b"]),
            &mut indices,
        );
        assert_eq!(indices, HashSet::from([1]));
        assert!(!graph
            .project_with_selected_preparations(&ids, ids.len(), &HashMap::new(), &indices)
            .cycles
            .is_empty());
    }

    #[test]
    fn empty_candidate_readiness_does_not_rebuild_unrelated_topology() {
        let payload: Value = serde_json::from_str(include_str!(
            "../../../test/fixtures/issue-1474/continuation-2/R2-graph.json"
        ))
        .unwrap();
        let graph = decode_conditional_dependency_graph(Some(&payload))
            .unwrap()
            .unwrap();
        let state = empty_evaluation_state();
        let resolver = AvailabilityResolver {
            available_binding_ids: HashSet::new(),
        };
        let source_orders = HashMap::new();
        let selections = HashMap::new();
        let geometry_indices = HashMap::new();
        READINESS_EDGE_VISITS.with(|count| count.set(0));
        let empty = decode_conditional_dependency_graph(Some(&serde_json::json!({"edges":[]})))
            .unwrap()
            .unwrap();
        assert!(empty
            .ready_dependency_scheduled_binding_ids(
                DependencyScheduledBindingReadiness {
                    candidate_binding_ids: &[],
                    source_order_by_binding_id: &source_orders,
                    branch_selections: &selections,
                    resolver: &resolver,
                    state: &state,
                    completed_element_ids: None,
                    evaluated_geometry_values: &[],
                    geometry_value_index_by_endpoint_id: &geometry_indices,
                },
                &OnceCell::new()
            )
            .is_empty());
        assert_eq!(
            READINESS_EDGE_VISITS.with(|count| count.get()),
            0,
            "adjacent empty graph control"
        );
        for _ in 0..8 {
            assert!(graph
                .ready_dependency_scheduled_binding_ids(
                    DependencyScheduledBindingReadiness {
                        candidate_binding_ids: &[],
                        source_order_by_binding_id: &source_orders,
                        branch_selections: &selections,
                        resolver: &resolver,
                        state: &state,
                        completed_element_ids: None,
                        evaluated_geometry_values: &[],
                        geometry_value_index_by_endpoint_id: &geometry_indices,
                    },
                    &OnceCell::new()
                )
                .is_empty());
            assert!(graph
                .ready_geometry_dependent_binding_ids(
                    &[],
                    &selections,
                    &resolver,
                    &state,
                    &[],
                    &geometry_indices
                )
                .is_empty());
        }
        let visits = READINESS_EDGE_VISITS.with(|count| count.get());
        eprintln!("#1474 empty-candidate readiness edge visits={visits} for 16 queries / 29 edges");
        assert_eq!(
            visits, 0,
            "an empty query must not scan or allocate a copy of the topology"
        );
    }

    #[test]
    fn issue_1476_stage7_source_backed_readiness_builds_topology_at_most_once() {
        // The canonical numeric expressions retain the sealed graph and binding identities.
        let input: Value = serde_json::from_str(include_str!(
            "../../../test/fixtures/issue-1476/stage7/R4-S0-canonical-input.json"
        ))
        .unwrap();
        let edge_count = input["scalarExpressionPayload"]["conditionalDependencyGraph"]["edges"]
            .as_array()
            .unwrap()
            .len();
        READINESS_EDGE_VISITS.with(|count| count.set(0));
        SCHEDULED_NONEMPTY_CALLS.with(|count| count.set(0));
        let result = crate::evaluate_document(serde_json::from_value(input).unwrap()).unwrap();
        let payload = serde_json::to_value(result).unwrap();
        assert_eq!(payload["errors"], serde_json::json!([]));
        assert_eq!(payload["computedGeometry"].as_array().unwrap().len(), 13);
        assert_eq!(
            payload["forGroupGeneratedRows"].as_array().unwrap().len(),
            12
        );
        let calls = SCHEDULED_NONEMPTY_CALLS.with(|count| count.get());
        let visits = READINESS_EDGE_VISITS.with(|count| count.get());
        assert!(calls > 1, "must reach repeated nonempty production calls");
        eprintln!("Stage7 R4-S0 nonempty={calls} topology_edge_visits={visits} E={edge_count}");
        assert!(
            visits <= edge_count,
            "an evaluation must not reconstruct graph-wide topology for every readiness query: {visits} > {edge_count}"
        );
    }

    #[test]
    fn issue_1606_dynamic_geometry_property_is_ready_before_text_consumer() {
        for selected in [true, false] {
            // Captured from the canonical compiler and production Node lowering;
            // no hand-built dependency edges or alternate evaluator payload.
            let mut input: Value = serde_json::from_str(include_str!(
                "../../../test/fixtures/issue-1606/dynamic-ordinary-input.json"
            ))
            .unwrap();
            input["bindingVersions"]["versions"][0]["initializer"]["value"] =
                serde_json::json!(selected);
            let payload = serde_json::to_value(
                crate::evaluate_document(serde_json::from_value(input).unwrap()).unwrap(),
            )
            .unwrap();
            assert_eq!(payload["errors"], serde_json::json!([]));
            let text = payload["computedGeometry"]
                .as_array()
                .unwrap()
                .iter()
                .find(|geometry| geometry["kind"] == "text")
                .expect("selected property must be available during text evaluation");
            assert_eq!(
                text["text"],
                if selected {
                    "length = 70 mm"
                } else {
                    "length = 17 mm"
                }
            );
        }
    }

    #[test]
    fn issue_1476_stage7_typed_text_reads_available_arc_direction() {
        READINESS_EDGE_VISITS.with(|count| count.set(0));
        let input = serde_json::from_str(include_str!(
            "../../../test/fixtures/issue-1476/stage7/R6-S0-input.json"
        ))
        .unwrap();
        let payload = serde_json::to_value(crate::evaluate_document(input).unwrap()).unwrap();
        let values = payload["computedScalarBindings"]
            .as_array()
            .unwrap()
            .iter()
            .map(|entry| entry["evaluation"]["value"]["value"].clone())
            .collect::<Vec<_>>();
        assert_eq!(
            values,
            vec![
                serde_json::json!("clockwise"),
                serde_json::json!(true),
                serde_json::json!("clockwise")
            ]
        );
        assert_eq!(payload["errors"], serde_json::json!([]));
        let geometry = payload["computedGeometry"].as_array().unwrap();
        assert_eq!(geometry.len(), 7);
        let note = geometry.iter().find(|g| g["name"] == "Note").unwrap();
        assert_eq!(note["text"], "clockwise=true");
        assert_eq!(note["fontSize"], 3.0);
        assert!(note["anchor"].is_null());
        READINESS_EDGE_VISITS.with(|count| assert_eq!(count.get(), 0));
    }

    #[test]
    fn issue_1476_stage7_source_backed_queries_reuse_current_early_projection() {
        let input: Value = serde_json::from_str(include_str!(
            "../../../test/fixtures/issue-1476/stage7/R4-S0-canonical-input.json"
        ))
        .unwrap();
        let edge_count = input["scalarExpressionPayload"]["conditionalDependencyGraph"]["edges"]
            .as_array()
            .unwrap()
            .len();
        // This source has no graph activation guards. Its initial early set and
        // execution-position projection are the only two necessary projections.
        assert!(
            input["scalarExpressionPayload"]["conditionalDependencyGraph"]["edges"]
                .as_array()
                .unwrap()
                .iter()
                .all(|edge| edge.get("activation").is_none())
        );
        EARLY_PROJECTION_EDGE_VISITS.with(|count| count.set(0));
        let payload = serde_json::to_value(
            crate::evaluate_document(serde_json::from_value(input).unwrap()).unwrap(),
        )
        .unwrap();
        assert_eq!(payload["errors"], serde_json::json!([]));
        let visits = EARLY_PROJECTION_EDGE_VISITS.with(|count| count.get());
        eprintln!("Stage7 R4-S0 early_projection_edge_visits={visits} E={edge_count}");
        assert!(
            visits <= 4 * edge_count,
            "queries must reuse the current early-binding projection: {visits} > {}",
            4 * edge_count
        );
    }

    #[test]
    fn issue_1476_stage7_reused_topology_reads_current_branch_and_availability() {
        let payload = serde_json::json!({"edges":[{
            "from":{"kind":"binding","id":"value","name":"value"},
            "to":{"kind":"element","id":"point","name":"point"},
            "requiredness":"conditional",
            "activation":{"guards":[{"controllerId":"gate","branch":"then"}]}
        }]});
        let graph = decode_conditional_dependency_graph(Some(&payload))
            .unwrap()
            .unwrap();
        let topology = OnceCell::new();
        let candidates = vec!["value".to_owned()];
        let source_orders = HashMap::new();
        let geometry_indices = HashMap::new();
        let resolver = AvailabilityResolver {
            available_binding_ids: HashSet::new(),
        };
        let mut state = empty_evaluation_state();
        let query = |branch: &str, state: &EvaluationState| {
            graph.ready_dependency_scheduled_binding_ids(
                DependencyScheduledBindingReadiness {
                    candidate_binding_ids: &candidates,
                    source_order_by_binding_id: &source_orders,
                    branch_selections: &HashMap::from([("gate".to_owned(), branch.to_owned())]),
                    resolver: &resolver,
                    state,
                    completed_element_ids: None,
                    evaluated_geometry_values: &[],
                    geometry_value_index_by_endpoint_id: &geometry_indices,
                },
                &topology,
            )
        };
        READINESS_EDGE_VISITS.with(|count| count.set(0));
        assert_eq!(query("else", &state), HashSet::from(["value".to_owned()]));
        assert!(query("then", &state).is_empty());
        state.computed_geometry.insert(
            "point".to_owned(),
            serde_json::json!({"kind":"point","x":1,"y":2}),
        );
        assert_eq!(query("then", &state), HashSet::from(["value".to_owned()]));
        state.computed_geometry.clear();
        assert!(query("then", &state).is_empty());
        assert_eq!(query("else", &state), HashSet::from(["value".to_owned()]));
        READINESS_EDGE_VISITS.with(|count| assert_eq!(count.get(), 1));
    }

    struct AvailabilityResolver {
        available_binding_ids: HashSet<String>,
    }

    impl ScalarDocumentBindingResolver for AvailabilityResolver {
        fn resolve_binding(&self, binding_id: &str, _state: &EvaluationState) -> ScalarEvaluation {
            if self.available_binding_ids.contains(binding_id) {
                ScalarEvaluation::Ok {
                    r#type: ScalarType::Number,
                    value: ScalarValue::Number(1.0),
                }
            } else {
                ScalarEvaluation::Error {
                    r#type: ScalarType::Number,
                    issue_code: "evaluation-binding-unavailable".to_owned(),
                    binding_id: Some(binding_id.to_owned()),
                    context: None,
                }
            }
        }
    }

    fn endpoint(kind: &str, id: &str, name: &str) -> ConditionalDependencyEndpoint {
        ConditionalDependencyEndpoint {
            kind: kind.to_owned(),
            id: id.to_owned(),
            name: name.to_owned(),
            owner_id: None,
            stage_path: Vec::new(),
        }
    }

    fn required_edge(
        from: ConditionalDependencyEndpoint,
        to: ConditionalDependencyEndpoint,
    ) -> ConditionalDependencyEdge {
        ConditionalDependencyEdge {
            kind: "geometry".to_owned(),
            module_completion: None,
            demand_index_alternatives: None,
            generated_occurrence_demands: Vec::new(),
            generated_selection_stage: false,
            temporal_carry_demand: false,
            module_carry_demand_only: false,
            module_conservative_scheduling_owner: None,
            module_carry_phase_identity: None,
            module_carry_access_dispatch: None,
            reason: None,
            from,
            to,
            span: None,
            requiredness: Some("required".to_owned()),
            activation: None,
        }
    }

    fn required_edge_with_span(
        from: ConditionalDependencyEndpoint,
        to: ConditionalDependencyEndpoint,
        span: (usize, usize),
    ) -> ConditionalDependencyEdge {
        ConditionalDependencyEdge {
            kind: "geometry".to_owned(),
            module_completion: None,
            demand_index_alternatives: None,
            generated_occurrence_demands: Vec::new(),
            generated_selection_stage: false,
            temporal_carry_demand: false,
            module_carry_demand_only: false,
            module_conservative_scheduling_owner: None,
            module_carry_phase_identity: None,
            module_carry_access_dispatch: None,
            reason: None,
            from,
            to,
            span: Some(span),
            requiredness: Some("required".to_owned()),
            activation: None,
        }
    }

    fn empty_evaluation_state() -> EvaluationState {
        EvaluationState {
            generated_read_availability: Default::default(),
            actual_reads: Default::default(),
            local_loop_inspection: None,
            effective_style: Default::default(),
            elements: Vec::new(),
            elements_by_id: HashMap::new(),
            drawing_modifiers: Value::Null,
            group_states: HashMap::new(),
            computed_geometry: HashMap::new(),
            mirror_copy_previews: HashMap::new(),
            mirror_copy_preview_order: Vec::new(),
            base_transformation_geometry: HashMap::new(),
            transformation_stage_geometry: HashMap::new(),
            completed_transformation_recipe_indices: HashSet::new(),
            completed_transformation_targets: HashMap::new(),
            transformation_dependency_plans: None,
            computed_geometry_order: Vec::new(),
            computed_geometry_values: HashMap::new(),
            explicit_none_geometry_values: Default::default(),
            lazy_geometry_value_programs: HashMap::new(),
            geometry_input_targets: HashMap::new(),
            geometry_collection_nodes: HashMap::new(),
            geometry_frame_map_sources: None,
            optional_geometry_iteration_sources: Default::default(),
            explicit_none_geometry_binders: std::collections::HashSet::new(),
            geometry_match_scalar_bindings: Default::default(),
            geometry_value_binders: HashMap::new(),
            loop_member_frames: Default::default(),
            generated_input_values: Default::default(),
            for_group_generated_rows: Vec::new(),
            for_group_expected_occurrence_count_by_template_id: HashMap::new(),
            scoped_generated_expected_counts: Default::default(),
            schedule_journal: None,
            pre_mutation_geometry: HashMap::new(),
            consumed_geometry_inputs: HashMap::new(),
            generated_occurrence_input_inspection: None,
            geometry_mutation_executions: Vec::new(),
            condition_evaluation_traces: Default::default(),
            instance_base_geometry: HashMap::new(),
            errors: Vec::new(),
            geometry_value_errors: Vec::new(),
            retired_geometry_value_errors: Vec::new(),
            inactive_geometry_value_instance_paths: Vec::new(),
            warnings: Vec::new(),
        }
    }

    #[test]
    fn issue_1476_controller_guardless_scan_avoids_full_edge_walk() {
        let edge_state = |graph: &ConditionalDependencyGraph| {
            graph
                .edges
                .iter()
                .map(|edge| {
                    (
                        edge.from.kind.clone(),
                        edge.from.id.clone(),
                        edge.to.kind.clone(),
                        edge.to.id.clone(),
                        edge.span,
                        edge.requiredness.clone(),
                        edge.activation.as_ref().map(|activation| {
                            activation
                                .guards
                                .iter()
                                .map(|guard| {
                                    (
                                        guard.controller_id.clone(),
                                        guard.branch.clone(),
                                        guard.controller_kind.clone(),
                                        guard.static_selection.clone(),
                                    )
                                })
                                .collect::<Vec<_>>()
                        }),
                    )
                })
                .collect::<Vec<_>>()
        };

        let mut guardless_candidate_visits = Vec::new();
        for edge_count in [64, 256] {
            let graph = ConditionalDependencyGraph::from_edges(
                (0..edge_count)
                    .map(|index| {
                        required_edge(
                            endpoint(
                                "element",
                                &format!("unrelated-source-{index}"),
                                &format!("UnrelatedSource{index}"),
                            ),
                            endpoint(
                                "binding",
                                &format!("unrelated-target-{index}"),
                                &format!("UnrelatedTarget{index}"),
                            ),
                        )
                    })
                    .collect(),
            );
            let before = edge_state(&graph);

            CONTROLLER_CANDIDATE_EDGE_VISITS.with(|count| count.set(0));
            for _ in 0..8 {
                assert!(graph.controller_candidates(&HashMap::new()).is_empty());
            }
            let candidate_visits = CONTROLLER_CANDIDATE_EDGE_VISITS.with(std::cell::Cell::get);

            for _ in 0..8 {
                assert!(!graph.has_activation());
            }

            eprintln!(
                "#1476 guardless edges={edge_count} queries=8 controller_candidate_visits={candidate_visits}; Base full-scan visits expect {}",
                edge_count * 8,
            );
            guardless_candidate_visits.push(candidate_visits);
            assert_eq!(
                edge_state(&graph),
                before,
                "queries must not mutate the graph"
            );
        }

        let empty = ConditionalDependencyGraph::from_edges(Vec::new());
        assert!(!empty.has_activation());
        assert!(empty.controller_candidates(&HashMap::new()).is_empty());

        let mut empty_guards_edge = required_edge(
            endpoint("element", "empty-guards-source", "EmptyGuardsSource"),
            endpoint("binding", "empty-guards-target", "EmptyGuardsTarget"),
        );
        empty_guards_edge.activation = Some(ConditionalDependencyActivation { guards: vec![] });
        let empty_guards = ConditionalDependencyGraph::from_edges(vec![empty_guards_edge]);
        assert!(!empty_guards.has_activation());
        assert!(empty_guards
            .controller_candidates(&HashMap::new())
            .is_empty());

        let boolean_expression = || {
            validate_typed_expression_payload(&serde_json::json!({
                "kind": "booleanLiteral",
                "span": { "start": 0, "end": 1 },
                "value": true,
                "type": { "kind": "boolean" }
            }))
            .expect("valid boolean controller expression")
        };
        let make_guard =
            |controller_id: &str,
             branch: &str,
             controller_kind: Option<&str>,
             static_selection: Option<&str>,
             controller_expression: Option<TypedScalarExpression>| {
                ConditionalDependencyGuard {
                    controller_binder_id: None,
                    controller_id: controller_id.to_owned(),
                    branch: branch.to_owned(),
                    controller_kind: controller_kind.map(str::to_owned),
                    static_selection: static_selection.map(str::to_owned),
                    controller_expression,
                }
            };
        let make_conditional_edge =
            |from_id: &str, to_id: &str, guards: Vec<ConditionalDependencyGuard>| {
                ConditionalDependencyEdge {
                    kind: "geometry".to_owned(),
                    module_completion: None,
                    demand_index_alternatives: None,
                    generated_occurrence_demands: Vec::new(),
                    generated_selection_stage: false,
                    temporal_carry_demand: false,
                    module_carry_demand_only: false,
                    module_conservative_scheduling_owner: None,
                    module_carry_phase_identity: None,
                    module_carry_access_dispatch: None,
                    reason: None,
                    from: endpoint("geometry-value", from_id, from_id),
                    to: endpoint("binding", to_id, to_id),
                    span: None,
                    requiredness: Some("conditional".to_owned()),
                    activation: Some(ConditionalDependencyActivation { guards }),
                }
            };
        let unrelated_edge = |index: usize| {
            required_edge(
                endpoint(
                    "element",
                    &format!("mixed-unrelated-source-{index}"),
                    &format!("MixedUnrelatedSource{index}"),
                ),
                endpoint(
                    "binding",
                    &format!("mixed-unrelated-target-{index}"),
                    &format!("MixedUnrelatedTarget{index}"),
                ),
            )
        };
        let outer_guard = |branch: &str| {
            make_guard(
                "outer-controller",
                branch,
                None,
                None,
                Some(boolean_expression()),
            )
        };
        let coalesce_guard = |branch: &str| {
            make_guard(
                "coalesce-controller",
                branch,
                Some("geometry-value-coalesce"),
                None,
                None,
            )
        };

        let guarded_positive_control = ConditionalDependencyGraph::from_edges(vec![
            make_conditional_edge(
                "positive-source",
                "positive-left",
                vec![make_guard(
                    "positive-controller",
                    "left",
                    Some("geometry-value-coalesce"),
                    None,
                    None,
                )],
            ),
            make_conditional_edge(
                "positive-source",
                "positive-right",
                vec![make_guard(
                    "positive-controller",
                    "right",
                    Some("geometry-value-coalesce"),
                    None,
                    None,
                )],
            ),
        ]);
        assert!(guarded_positive_control.has_activation());
        CONTROLLER_CANDIDATE_EDGE_VISITS.with(|count| count.set(0));
        let positive_candidates = guarded_positive_control.controller_candidates(&HashMap::new());
        let positive_guarded_visits = CONTROLLER_CANDIDATE_EDGE_VISITS.with(std::cell::Cell::get);
        assert_eq!(positive_candidates.len(), 1);
        assert_eq!(positive_candidates[0].branches, vec!["left", "right"]);
        assert_eq!(
            positive_guarded_visits, 2,
            "a graph containing only two guarded edges must increment the candidate visit counter twice"
        );
        for _ in 0..8 {
            assert!(guarded_positive_control.has_activation());
        }

        let mut semantic_edges = (0..16).map(unrelated_edge).collect::<Vec<_>>();
        semantic_edges.push(required_edge(
            endpoint("geometry-value", "coalesce-source", "CoalesceSource"),
            endpoint("binding", "coalesce-pre-a", "CoalescePrerequisiteA"),
        ));
        semantic_edges.push(required_edge(
            endpoint("geometry-value", "coalesce-source", "CoalesceSource"),
            endpoint("binding", "coalesce-pre-b", "CoalescePrerequisiteB"),
        ));
        semantic_edges.push(make_conditional_edge(
            "coalesce-source",
            "coalesce-left",
            vec![coalesce_guard("left")],
        ));
        semantic_edges.push(make_conditional_edge(
            "coalesce-source",
            "coalesce-right",
            vec![coalesce_guard("right")],
        ));
        semantic_edges.extend((16..32).map(unrelated_edge));
        semantic_edges.push(required_edge(
            endpoint("geometry-value", "nested-source", "NestedSource"),
            endpoint("binding", "nested-pre", "NestedPrerequisite"),
        ));
        semantic_edges.push(make_conditional_edge(
            "nested-source",
            "outer-then-branch",
            vec![outer_guard("then")],
        ));
        semantic_edges.push(make_conditional_edge(
            "nested-source",
            "outer-else-branch",
            vec![outer_guard("else")],
        ));
        semantic_edges.push(make_conditional_edge(
            "nested-source",
            "then-pre",
            vec![make_guard("outer-controller", "then", None, None, None)],
        ));
        semantic_edges.push(make_conditional_edge(
            "nested-source",
            "else-pre",
            vec![make_guard("outer-controller", "else", None, None, None)],
        ));
        semantic_edges.push(make_conditional_edge(
            "nested-source",
            "inner-left",
            vec![
                outer_guard("then"),
                make_guard(
                    "inner-controller",
                    "left",
                    Some("geometry-value-coalesce"),
                    None,
                    None,
                ),
            ],
        ));
        semantic_edges.push(make_conditional_edge(
            "nested-source",
            "inner-right",
            vec![
                outer_guard("then"),
                make_guard(
                    "inner-controller",
                    "right",
                    Some("geometry-value-coalesce"),
                    None,
                    None,
                ),
            ],
        ));

        let static_selected = make_guard("static-selector", "then", None, Some("selected"), None);
        let static_unselected =
            make_guard("static-selector", "else", None, Some("unselected"), None);
        semantic_edges.push(make_conditional_edge(
            "nested-source",
            "static-selected-pre",
            vec![outer_guard("then"), static_selected],
        ));
        semantic_edges.push(make_conditional_edge(
            "nested-source",
            "static-unselected-pre",
            vec![outer_guard("then"), static_unselected],
        ));
        semantic_edges.push(make_conditional_edge(
            "nested-source",
            "static-coalesce-left",
            vec![
                outer_guard("then"),
                make_guard("static-selector", "then", None, Some("selected"), None),
                make_guard(
                    "static-coalesce",
                    "left",
                    Some("geometry-value-coalesce"),
                    None,
                    None,
                ),
            ],
        ));
        semantic_edges.push(make_conditional_edge(
            "nested-source",
            "static-coalesce-right",
            vec![
                outer_guard("then"),
                make_guard("static-selector", "then", None, Some("selected"), None),
                make_guard(
                    "static-coalesce",
                    "right",
                    Some("geometry-value-coalesce"),
                    None,
                    None,
                ),
            ],
        ));
        semantic_edges.push(make_conditional_edge(
            "nested-source",
            "inactive-static-coalesce",
            vec![
                outer_guard("then"),
                make_guard("static-selector", "else", None, Some("unselected"), None),
                make_guard(
                    "inactive-static-coalesce",
                    "left",
                    Some("geometry-value-coalesce"),
                    None,
                    None,
                ),
            ],
        ));
        semantic_edges.extend((32..64).map(unrelated_edge));
        let semantic_graph = ConditionalDependencyGraph::from_edges(semantic_edges);
        assert!(semantic_graph.has_activation());
        let semantic_state = edge_state(&semantic_graph);

        let initially_selected = semantic_graph.controller_candidates(&HashMap::new());
        let coalesce = initially_selected
            .iter()
            .find(|candidate| candidate.controller_id == "coalesce-controller")
            .expect("geometry coalesce remains a controller candidate");
        assert_eq!(
            coalesce.source_endpoint_id,
            "geometry-value:coalesce-source"
        );
        assert_eq!(
            coalesce.controller_kind.as_deref(),
            Some("geometry-value-coalesce")
        );
        assert!(coalesce.expression.is_none());
        assert_eq!(coalesce.branches, vec!["left", "right"]);
        assert_eq!(
            coalesce.prerequisite_endpoint_ids,
            vec!["binding:coalesce-pre-a", "binding:coalesce-pre-b"]
        );
        let outer = initially_selected
            .iter()
            .find(|candidate| candidate.controller_id == "outer-controller")
            .expect("typed controller expression remains eligible");
        assert_eq!(outer.source_endpoint_id, "geometry-value:nested-source");
        assert!(matches!(
            outer.expression,
            Some(TypedScalarExpression::BooleanLiteral { value: true, .. })
        ));
        assert_eq!(outer.branches, vec!["then", "else"]);
        assert_eq!(outer.prerequisite_endpoint_ids, vec!["binding:nested-pre"]);
        assert!(!initially_selected
            .iter()
            .any(|candidate| candidate.controller_id == "inner-controller"));
        let outer_branches = outer.branches.iter().cloned().collect::<HashSet<_>>();
        assert_eq!(
            branch_for_controller_value(
                &ScalarValue::Boolean(true),
                &ScalarType::Boolean,
                &outer_branches
            ),
            Some("then".to_owned())
        );
        assert_eq!(
            branch_for_controller_value(
                &ScalarValue::Boolean(false),
                &ScalarType::Boolean,
                &outer_branches
            ),
            Some("else".to_owned())
        );

        let then_selection = HashMap::from([
            ("outer-controller".to_owned(), "then".to_owned()),
            ("static-selector".to_owned(), "unselected".to_owned()),
        ]);
        let active_candidates = semantic_graph.controller_candidates(&then_selection);
        let inner = active_candidates
            .iter()
            .find(|candidate| candidate.controller_id == "inner-controller")
            .expect("inner candidate is enabled by the active outer branch");
        assert_eq!(inner.branches, vec!["left", "right"]);
        assert_eq!(
            inner.prerequisite_endpoint_ids,
            vec!["binding:outer-then-branch", "binding:then-pre"]
        );
        let static_coalesce = active_candidates
            .iter()
            .find(|candidate| candidate.controller_id == "static-coalesce")
            .expect("static selected prefix ignores a conflicting dynamic selection");
        assert_eq!(static_coalesce.branches, vec!["left", "right"]);
        assert_eq!(
            static_coalesce.prerequisite_endpoint_ids,
            vec!["binding:static-selected-pre"]
        );
        assert!(!active_candidates
            .iter()
            .any(|candidate| candidate.controller_id == "inactive-static-coalesce"));
        let selected_static_edge = semantic_graph
            .edges
            .iter()
            .find(|edge| edge.to.id == "static-selected-pre")
            .unwrap();
        let unselected_static_edge = semantic_graph
            .edges
            .iter()
            .find(|edge| edge.to.id == "static-unselected-pre")
            .unwrap();
        assert!(edge_is_active(selected_static_edge, &then_selection));
        assert!(!edge_is_active(unselected_static_edge, &then_selection));

        let else_selection = HashMap::from([
            ("outer-controller".to_owned(), "else".to_owned()),
            ("static-selector".to_owned(), "selected".to_owned()),
        ]);
        let inactive_candidates = semantic_graph.controller_candidates(&else_selection);
        assert!(!inactive_candidates
            .iter()
            .any(|candidate| candidate.controller_id == "inner-controller"));
        assert!(!inactive_candidates
            .iter()
            .any(|candidate| candidate.controller_id == "static-coalesce"));
        let active_again = semantic_graph.controller_candidates(&then_selection);
        assert!(active_again
            .iter()
            .any(|candidate| candidate.controller_id == "inner-controller"));
        assert_eq!(edge_state(&semantic_graph), semantic_state);

        let module_graph = ConditionalDependencyGraph::from_edges(
            decode_conditional_dependency_graph(Some(&module_prerequisite_semantics_payload()))
                .unwrap()
                .unwrap()
                .edges,
        );
        let module_then = HashMap::from([("controller".to_owned(), "then".to_owned())]);
        let all_active_then = HashSet::from([
            "excluded-first".to_owned(),
            "candidate-first".to_owned(),
            "excluded-last".to_owned(),
            "candidate-last".to_owned(),
            "then-only".to_owned(),
            "static-selected".to_owned(),
        ]);
        let excluding_two = HashSet::from([
            "candidate-first".to_owned(),
            "candidate-last".to_owned(),
            "then-only".to_owned(),
            "static-selected".to_owned(),
        ]);
        assert_eq!(
            module_graph.unavailable_module_instance_prerequisite(
                "element:target",
                &module_then,
                &HashSet::new(),
                &all_active_then,
            ),
            None
        );
        assert_eq!(
            module_graph.unavailable_module_instance_prerequisite(
                "element:target",
                &module_then,
                &HashSet::new(),
                &excluding_two,
            ),
            Some(("excluded-last".to_owned(), false))
        );
        assert_eq!(
            module_graph.unavailable_module_instance_prerequisite(
                "element:target",
                &module_then,
                &HashSet::from(["candidate-first".to_owned()]),
                &excluding_two,
            ),
            Some(("candidate-first".to_owned(), true))
        );
        eprintln!("#1476 semantic controls=PASS");

        assert_eq!(
            guardless_candidate_visits,
            vec![0, 0],
            "guardless controller scans must do zero repeated unrelated work; Base full-scan visits are 512 and 2048",
        );
    }

    #[test]
    fn forwarded_activation_keeps_controller_prerequisites_at_its_producer() {
        let conditional = |from| ConditionalDependencyEdge {
            kind: "geometry".to_owned(),
            module_completion: None,
            demand_index_alternatives: None,
            generated_occurrence_demands: Vec::new(),
            generated_selection_stage: false,
            temporal_carry_demand: false,
            module_carry_demand_only: false,
            module_conservative_scheduling_owner: None,
            module_carry_phase_identity: None,
            module_carry_access_dispatch: None,
            reason: None,
            from,
            to: endpoint("binding", "selected", "selected"),
            span: None,
            requiredness: Some("conditional".to_owned()),
            activation: Some(ConditionalDependencyActivation {
                guards: vec![ConditionalDependencyGuard {
                    controller_binder_id: None,
                    controller_id: "geometry-value:chosen\0choice".to_owned(),
                    branch: "then".to_owned(),
                    controller_kind: None,
                    static_selection: None,
                    controller_expression: Some(
                        validate_typed_expression_payload(&serde_json::json!({
                            "kind": "booleanLiteral", "span": { "start": 0, "end": 1 },
                            "value": true, "type": { "kind": "boolean" }
                        }))
                        .expect("valid typed controller"),
                    ),
                }],
            }),
        };
        let graph = ConditionalDependencyGraph::from_edges(vec![
            required_edge(
                endpoint("geometry-value", "chosen", "chosen"),
                endpoint("binding", "flag", "flag"),
            ),
            conditional(endpoint("geometry-value", "chosen", "chosen")),
            required_edge(
                endpoint("element", "outside", "outside"),
                endpoint("geometry-value", "chosen", "chosen"),
            ),
            conditional(endpoint("element", "outside", "outside")),
        ]);
        let candidates = graph.controller_candidates(&HashMap::new());
        assert_eq!(candidates.len(), 1);
        assert_eq!(candidates[0].source_endpoint_id, "geometry-value:chosen");
        assert_eq!(
            candidates[0].prerequisite_endpoint_ids,
            vec!["binding:flag"]
        );
    }

    #[test]
    fn issue3312_early_selection_uses_actual_eager_reader_clock_and_active_binding_closure() {
        let value = |name| endpoint("geometry-value", name, name);
        let binding = |name| endpoint("binding", name, name);
        let mut guarded = required_edge(value("chosen"), binding("unused"));
        guarded.requiredness = Some("conditional".to_owned());
        guarded.activation = Some(ConditionalDependencyActivation {
            guards: vec![ConditionalDependencyGuard {
                controller_id: "choose".to_owned(),
                branch: "else".to_owned(),
                controller_kind: None,
                static_selection: None,
                controller_expression: None,
                controller_binder_id: None,
            }],
        });
        let mut temporal = required_edge(value("chosen"), binding("temporal"));
        temporal.temporal_carry_demand = true;
        let graph = ConditionalDependencyGraph::from_edges(vec![
            required_edge(endpoint("element", "reader", "reader"), value("alias")),
            required_edge(value("alias"), value("chosen")),
            required_edge(value("chosen"), value("alias")), // clock traversal is cycle-safe
            required_edge(value("chosen"), binding("index")),
            required_edge(binding("index"), binding("prerequisite")),
            required_edge(value("chosen"), binding("other-numeric-operand")),
            required_edge(value("sibling"), binding("sibling-index")),
            required_edge(value("lazy-or-frame"), binding("frame-index")),
            guarded,
            temporal,
        ]);
        let binding_orders = HashMap::from([
            ("index".to_owned(), 2),
            ("prerequisite".to_owned(), 1),
            ("other-numeric-operand".to_owned(), 3),
            ("unused".to_owned(), 4),
            ("sibling-index".to_owned(), 2),
            ("frame-index".to_owned(), 4),
            ("temporal".to_owned(), 5),
        ]);
        let ordinary_values = HashMap::from([
            ("geometry-value:chosen".to_owned(), 4),
            ("geometry-value:alias".to_owned(), 5),
            ("geometry-value:sibling".to_owned(), 6),
        ]);
        let selector_bindings = HashMap::from([
            (
                "geometry-value:chosen".to_owned(),
                HashSet::from([
                    "index".to_owned(),
                    "unused".to_owned(),
                    "temporal".to_owned(),
                ]),
            ),
            (
                "geometry-value:sibling".to_owned(),
                HashSet::from(["sibling-index".to_owned()]),
            ),
            (
                "geometry-value:lazy-or-frame".to_owned(),
                HashSet::from(["frame-index".to_owned()]),
            ),
        ]);
        let linear = binding_orders.keys().cloned().collect::<HashSet<_>>();
        let elements = HashMap::from([("reader".to_owned(), 0)]);
        let selected = HashMap::from([("choose".to_owned(), "then".to_owned())]);
        assert_eq!(
            graph.early_geometry_input_bindings(
                &selected,
                &binding_orders,
                &elements,
                &linear,
                &ordinary_values,
                &selector_bindings
            ),
            HashSet::from(["index".to_owned(), "prerequisite".to_owned()])
        );
        // Without the actual earlier reader, both index and its dependencies
        // are authored prior to the eager value; they need no early admission.
        assert!(graph
            .early_geometry_input_bindings(
                &selected,
                &binding_orders,
                &HashMap::new(),
                &linear,
                &ordinary_values,
                &selector_bindings
            )
            .is_empty());
        // The alternative selector is authorized only once its real guard is selected.
        let selected = HashMap::from([("choose".to_owned(), "else".to_owned())]);
        assert_eq!(
            graph.early_geometry_input_bindings(
                &selected,
                &binding_orders,
                &elements,
                &linear,
                &ordinary_values,
                &selector_bindings
            ),
            HashSet::from([
                "index".to_owned(),
                "prerequisite".to_owned(),
                "unused".to_owned()
            ])
        );
    }

    #[test]
    fn geometry_value_selector_bindings_use_canonical_selector_spans() {
        let graph = ConditionalDependencyGraph::from_edges(vec![
            required_edge_with_span(
                endpoint("geometry-value", "chosen", "chosen"),
                endpoint("binding", "flag", "flag"),
                (12, 17),
            ),
            required_edge_with_span(
                endpoint("geometry-value", "chosen", "chosen"),
                endpoint("binding", "leafValue", "leaf value"),
                (30, 37),
            ),
            ConditionalDependencyEdge {
                kind: "geometry".to_owned(),
                module_completion: None,
                demand_index_alternatives: None,
                generated_occurrence_demands: Vec::new(),
                generated_selection_stage: false,
                temporal_carry_demand: false,
                module_carry_demand_only: false,
                module_conservative_scheduling_owner: None,
                module_carry_phase_identity: None,
                module_carry_access_dispatch: None,
                reason: None,
                from: endpoint("geometry-value", "chosen", "chosen"),
                to: endpoint("binding", "nestedFlag", "nested flag"),
                span: Some((15, 19)),
                requiredness: Some("conditional".to_owned()),
                activation: Some(ConditionalDependencyActivation {
                    guards: vec![ConditionalDependencyGuard {
                        controller_binder_id: None,
                        controller_id: "outer-controller".to_owned(),
                        branch: "then".to_owned(),
                        controller_kind: None,
                        static_selection: None,
                        controller_expression: None,
                    }],
                }),
            },
            required_edge_with_span(
                endpoint("element", "other", "other"),
                endpoint("binding", "otherFlag", "other flag"),
                (15, 19),
            ),
        ]);

        let selector_spans = HashMap::from([("geometry-value:chosen".to_owned(), vec![(10, 20)])]);
        assert_eq!(
            graph.geometry_value_selector_binding_ids_by_endpoint_id(
                &HashMap::new(),
                &selector_spans,
            ),
            HashMap::from([(
                "geometry-value:chosen".to_owned(),
                HashSet::from(["flag".to_owned()]),
            )]),
            "selector readiness should use canonical binding IDs per geometry-value occurrence"
        );
        assert_eq!(
            graph.bindings_with_active_geometry_value_selector_dependency(
                &HashMap::new(),
                &selector_spans,
            ),
            HashSet::from(["flag".to_owned()]),
            "only unconditional canonical binding edges inside selector spans should be scheduled"
        );
        assert_eq!(
            graph.bindings_with_active_geometry_value_selector_dependency(
                &HashMap::from([("outer-controller".to_owned(), "then".to_owned())]),
                &selector_spans,
            ),
            HashSet::from(["flag".to_owned(), "nestedFlag".to_owned()]),
            "active nested selectors should use their canonical conditional prerequisite edge"
        );
    }

    #[test]
    fn geometry_dependency_classification_and_readiness_follow_exact_forwarding_bindings() {
        let inner_20 = "module-binding:inner-20";
        let outer_20 = "module-binding:outer-20";
        let root_20 = "binding:root-20";
        let inner_40 = "module-binding:inner-40";
        let outer_40 = "module-binding:outer-40";
        let root_40 = "binding:root-40";
        let graph = ConditionalDependencyGraph::from_edges(vec![
            required_edge(
                endpoint("binding", inner_20, "Inner20.value"),
                endpoint("geometry-value", "shape-20", "Shape20.length"),
            ),
            required_edge(
                endpoint("binding", outer_20, "Outer20.value"),
                endpoint("binding", inner_20, "Inner20.value"),
            ),
            required_edge(
                endpoint("binding", root_20, "Root20.value"),
                endpoint("binding", outer_20, "Outer20.value"),
            ),
            required_edge(
                endpoint("binding", inner_40, "Inner40.value"),
                endpoint("geometry-value", "shape-40", "Shape40.length"),
            ),
            required_edge(
                endpoint("binding", outer_40, "Outer40.value"),
                endpoint("binding", inner_40, "Inner40.value"),
            ),
            required_edge(
                endpoint("binding", root_40, "Root40.value"),
                endpoint("binding", outer_40, "Outer40.value"),
            ),
        ]);
        let branch_selections = HashMap::new();
        let geometry_dependent_binding_ids =
            graph.bindings_with_active_geometry_property_dependency(&branch_selections);
        assert_eq!(
            geometry_dependent_binding_ids,
            HashSet::from([
                inner_20.to_owned(),
                outer_20.to_owned(),
                root_20.to_owned(),
                inner_40.to_owned(),
                outer_40.to_owned(),
                root_40.to_owned(),
            ]),
            "required binding-to-binding edges must carry geometry dependency through the full per-instance forwarding chain"
        );

        let candidates =
            [inner_20, outer_20, root_20, inner_40, outer_40, root_40].map(str::to_owned);
        let geometry_value_index_by_endpoint_id = HashMap::from([
            ("geometry-value:shape-20".to_owned(), 0),
            ("geometry-value:shape-40".to_owned(), 1),
        ]);
        let evaluated_geometry_values = [true, true];
        let state = empty_evaluation_state();

        let unavailable_children = AvailabilityResolver {
            available_binding_ids: HashSet::new(),
        };
        let ready = graph.ready_geometry_dependent_binding_ids(
            &candidates,
            &branch_selections,
            &unavailable_children,
            &state,
            &evaluated_geometry_values,
            &geometry_value_index_by_endpoint_id,
        );
        assert!(ready.contains(inner_20));
        assert!(ready.contains(inner_40));
        assert!(
            !ready.contains(outer_20) && !ready.contains(root_20),
            "ready geometry alone must not release forwarding bindings while their exact child binding is unavailable"
        );

        let only_inner_20_available = AvailabilityResolver {
            available_binding_ids: HashSet::from([inner_20.to_owned()]),
        };
        let ready = graph.ready_geometry_dependent_binding_ids(
            &candidates,
            &branch_selections,
            &only_inner_20_available,
            &state,
            &evaluated_geometry_values,
            &geometry_value_index_by_endpoint_id,
        );
        assert!(ready.contains(outer_20));
        assert!(!ready.contains(root_20));
        assert!(!ready.contains(outer_40) && !ready.contains(root_40));

        let exact_20_chain_available = AvailabilityResolver {
            available_binding_ids: HashSet::from([inner_20.to_owned(), outer_20.to_owned()]),
        };
        let ready = graph.ready_geometry_dependent_binding_ids(
            &candidates,
            &branch_selections,
            &exact_20_chain_available,
            &state,
            &evaluated_geometry_values,
            &geometry_value_index_by_endpoint_id,
        );
        assert!(ready.contains(outer_20) && ready.contains(root_20));
        assert!(!ready.contains(outer_40) && !ready.contains(root_40));
    }

    #[test]
    fn say_465_schedules_active_forward_scalar_prerequisites_by_binding_identity() {
        let outer = "module-binding:outer";
        let child = "module-binding:child";
        let edge = required_edge(
            endpoint("binding", outer, "Outer.Forwarded"),
            endpoint("binding", child, "Nested.Value"),
        );
        let graph = ConditionalDependencyGraph::from_edges(vec![edge]);
        let branch_selections = HashMap::new();
        let source_order_by_binding_id =
            HashMap::from([(outer.to_owned(), 1), (child.to_owned(), 3)]);
        assert_eq!(
            graph.bindings_with_active_forward_binding_dependency(
                &branch_selections,
                &source_order_by_binding_id,
            ),
            HashSet::from([outer.to_owned(), child.to_owned()]),
        );
        assert!(graph
            .bindings_with_active_forward_binding_dependency(
                &branch_selections,
                &HashMap::from([(outer.to_owned(), 3), (child.to_owned(), 1)]),
            )
            .is_empty());

        let unavailable = AvailabilityResolver {
            available_binding_ids: HashSet::new(),
        };
        let candidate_binding_ids = [outer.to_owned(), child.to_owned()];
        let state = empty_evaluation_state();
        let geometry_value_index_by_endpoint_id = HashMap::new();
        let ready = graph.ready_dependency_scheduled_binding_ids(
            DependencyScheduledBindingReadiness {
                candidate_binding_ids: &candidate_binding_ids,
                source_order_by_binding_id: &source_order_by_binding_id,
                branch_selections: &branch_selections,
                resolver: &unavailable,
                state: &state,
                completed_element_ids: None,
                evaluated_geometry_values: &[],
                geometry_value_index_by_endpoint_id: &geometry_value_index_by_endpoint_id,
            },
            &OnceCell::new(),
        );
        assert_eq!(ready, HashSet::from([outer.to_owned(), child.to_owned()]));

        let conditional_graph =
            ConditionalDependencyGraph::from_edges(vec![ConditionalDependencyEdge {
                kind: "geometry".to_owned(),
                module_completion: None,
                demand_index_alternatives: None,
                generated_occurrence_demands: Vec::new(),
                generated_selection_stage: false,
                temporal_carry_demand: false,
                module_carry_demand_only: false,
                module_conservative_scheduling_owner: None,
                module_carry_phase_identity: None,
                module_carry_access_dispatch: None,
                reason: None,
                from: endpoint("binding", outer, "Outer.Forwarded"),
                to: endpoint("binding", child, "Nested.Value"),
                span: None,
                requiredness: Some("conditional".to_owned()),
                activation: Some(ConditionalDependencyActivation {
                    guards: vec![ConditionalDependencyGuard {
                        controller_binder_id: None,
                        controller_id: "controller".to_owned(),
                        branch: "then".to_owned(),
                        controller_kind: None,
                        static_selection: None,
                        controller_expression: None,
                    }],
                }),
            }]);
        assert!(conditional_graph
            .bindings_with_active_forward_binding_dependency(
                &branch_selections,
                &source_order_by_binding_id,
            )
            .is_empty());
        assert_eq!(
            conditional_graph.bindings_with_active_forward_binding_dependency(
                &HashMap::from([("controller".to_owned(), "then".to_owned())]),
                &source_order_by_binding_id,
            ),
            HashSet::from([outer.to_owned(), child.to_owned()]),
        );
    }

    #[cfg(any(target_os = "macos", target_os = "linux"))]
    #[test]
    fn issue_1718_source_backed_controller_candidates_measurement() {
        use std::os::raw::c_long;
        use std::time::Instant;

        #[repr(C)]
        struct Timespec {
            tv_sec: c_long,
            tv_nsec: c_long,
        }

        #[cfg(target_os = "macos")]
        const THREAD_CPUTIME_CLOCK_ID: i32 = 16;
        #[cfg(target_os = "linux")]
        const THREAD_CPUTIME_CLOCK_ID: i32 = 3;

        extern "C" {
            fn clock_gettime(clock_id: i32, value: *mut Timespec) -> i32;
        }

        fn thread_cpu_nanoseconds() -> u128 {
            let mut value = Timespec {
                tv_sec: 0,
                tv_nsec: 0,
            };
            let result = unsafe { clock_gettime(THREAD_CPUTIME_CLOCK_ID, &mut value) };
            assert_eq!(result, 0, "thread CPU clock must be available");
            (value.tv_sec as u128) * 1_000_000_000 + value.tv_nsec as u128
        }

        let input_value: Value = serde_json::from_str(include_str!(
            "../../../test/fixtures/issue-1718/prepared-rust-input.json"
        ))
        .expect("compiler-prepared Rust input");
        let measurement_phase =
            std::env::var("ISSUE1718_MEASUREMENT_PHASE").unwrap_or_else(|_| "optimized".into());
        let input_edges = input_value["scalarExpressionPayload"]["conditionalDependencyGraph"]
            ["edges"]
            .as_array()
            .expect("canonical dependency graph edges");
        let expected_edge_count = input_edges.len();
        let expected_guarded_edge_count = input_edges
            .iter()
            .filter(|edge| {
                edge["activation"]["guards"]
                    .as_array()
                    .is_some_and(|guards| !guards.is_empty())
            })
            .count();
        let candidate_graph_payload =
            input_value["scalarExpressionPayload"]["conditionalDependencyGraph"].clone();
        let candidate_graph = decode_conditional_dependency_graph(Some(&candidate_graph_payload))
            .unwrap()
            .unwrap();
        let nested_source_id = "binding:issue1718:root:7";
        let nested_source_endpoint_id = "binding:binding:issue1718:root:7";
        let nested_endpoint_id = candidate_graph
            .edges
            .iter()
            .find(|edge| edge.from.kind == "binding" && edge.from.id == nested_source_id)
            .map(|edge| endpoint_key(&edge.to))
            .expect("the Nested binding has a geometry prerequisite");
        let outer_controller_id = format!("binding:{nested_source_id}\0scalar:23");
        let inner_controller_id = format!("binding:{nested_source_id}\0scalar:43");
        let static_controller_id = "binding:binding:issue1718:root:8\0scalar:23";
        let candidate_fields = |branch_selections: &HashMap<String, String>| {
            candidate_graph
                .controller_candidates(branch_selections)
                .into_iter()
                .map(|candidate| {
                    (
                        candidate.controller_id,
                        (
                            candidate.source_endpoint_id,
                            candidate.branches,
                            candidate.prerequisite_endpoint_ids,
                        ),
                    )
                })
                .collect::<HashMap<_, _>>()
        };
        let initial_candidates = candidate_fields(&HashMap::new());
        let (source, branches, prerequisites) = initial_candidates
            .get(&outer_controller_id)
            .expect("outer dynamic guard");
        assert_eq!(source, nested_source_endpoint_id);
        assert_eq!(branches, &["then", "else"]);
        assert_eq!(prerequisites, std::slice::from_ref(&nested_endpoint_id));
        assert!(!initial_candidates.contains_key(&inner_controller_id));
        assert!(!initial_candidates.contains_key(static_controller_id));
        let selected_candidates = candidate_fields(&HashMap::from([(
            outer_controller_id.clone(),
            "then".to_owned(),
        )]));
        let (source, branches, prerequisites) = selected_candidates
            .get(&inner_controller_id)
            .expect("nested dynamic guard is exposed under the selected outer branch");
        assert_eq!(source, nested_source_endpoint_id);
        assert_eq!(branches, &["then", "else"]);
        assert_eq!(prerequisites, &[nested_endpoint_id]);
        let mut expected_payload: Option<Value> = None;
        let mut measurements = Vec::new();

        for sample in 1..=3 {
            let request: crate::evaluation::EvaluationInput =
                serde_json::from_value(input_value.clone()).unwrap();
            CONTROLLER_CANDIDATE_INVOCATIONS.with(|count| count.set(0));
            CONTROLLER_CANDIDATE_GRAPH_GUARDED_EDGE_COUNT.with(|count| count.set(0));
            CONTROLLER_CANDIDATE_GRAPH_TOTAL_EDGE_COUNT.with(|count| count.set(0));
            CONTROLLER_CANDIDATE_EDGE_VISITS.with(|count| count.set(0));
            CONTROLLER_CANDIDATE_INNER_PREREQUISITE_EDGE_VISITS.with(|count| count.set(0));
            CONTROLLER_CANDIDATE_NONEMPTY_RESULTS.with(|count| count.set(0));
            SCHEDULED_NONEMPTY_CALLS.with(|count| count.set(0));

            let cpu_started = thread_cpu_nanoseconds();
            let wall_started = Instant::now();
            let evaluated = crate::evaluation::evaluate_document(request).unwrap();
            let wall_ns = wall_started.elapsed().as_nanos();
            let cpu_ns = thread_cpu_nanoseconds() - cpu_started;
            let payload = serde_json::to_value(evaluated).unwrap();
            assert_eq!(payload["errors"], serde_json::json!([]));
            assert!(
                payload["geometryValueErrors"].is_null()
                    || payload["geometryValueErrors"] == serde_json::json!([])
            );
            assert_eq!(payload["warnings"], serde_json::json!([]));
            if let Some(previous) = &expected_payload {
                assert_eq!(
                    &payload, previous,
                    "output and ordered diagnostics are stable"
                );
            } else {
                expected_payload = Some(payload.clone());
            }

            let invocations = CONTROLLER_CANDIDATE_INVOCATIONS.with(std::cell::Cell::get);
            let guarded_edges =
                CONTROLLER_CANDIDATE_GRAPH_GUARDED_EDGE_COUNT.with(std::cell::Cell::get);
            let total_edges =
                CONTROLLER_CANDIDATE_GRAPH_TOTAL_EDGE_COUNT.with(std::cell::Cell::get);
            let outer_visits = CONTROLLER_CANDIDATE_EDGE_VISITS.with(std::cell::Cell::get);
            let inner_visits =
                CONTROLLER_CANDIDATE_INNER_PREREQUISITE_EDGE_VISITS.with(std::cell::Cell::get);
            let scheduled_nonempty_calls = SCHEDULED_NONEMPTY_CALLS.with(std::cell::Cell::get);
            let candidate_nonempty_results =
                CONTROLLER_CANDIDATE_NONEMPTY_RESULTS.with(std::cell::Cell::get);
            assert!(
                invocations > 0,
                "production evaluation must query candidates"
            );
            assert_eq!(guarded_edges, expected_guarded_edge_count);
            assert_eq!(total_edges, expected_edge_count);
            assert_eq!(outer_visits, invocations * guarded_edges);
            assert!(
                scheduled_nonempty_calls > 0,
                "scheduled-binding path must be nonempty"
            );
            assert!(
                candidate_nonempty_results > 0,
                "controller candidate results must be nonempty"
            );

            eprintln!(
                "#1718 {measurement_phase} sample={sample} rust_cpu_ms={:.3} rust_wall_ms={:.3} invocations={invocations} guarded_edges={guarded_edges} total_edges={total_edges} outer_guarded_visits={outer_visits} inner_prerequisite_visits={inner_visits} scheduled_nonempty_calls={scheduled_nonempty_calls} candidate_nonempty_results={candidate_nonempty_results} output_bytes={}",
                cpu_ns as f64 / 1_000_000.0,
                wall_ns as f64 / 1_000_000.0,
                serde_json::to_vec(&payload).unwrap().len()
            );
            measurements.push((outer_visits, inner_visits));
        }

        assert!(
            measurements
                .iter()
                .all(|(outer, inner)| *inner <= *outer * 16),
            "same-source traversal must stay within a bounded outgoing-edge factor: {measurements:?}"
        );
    }
}
