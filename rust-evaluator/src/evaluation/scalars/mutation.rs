//! Task 32/33 in-place mutation cursor. Conditional selection is registered
//! by Task 25's Rust runtime; this module never parses or evaluates a branch.
mod for_group_scheduler;
use super::super::scalar_expression_runtime::{
    lookup_for_group_geometry_property, lookup_geometry_collection_length,
    lookup_geometry_collection_presence, lookup_geometry_property,
    lookup_geometry_property_with_resolver, lookup_geometry_value_binder_property,
    lookup_geometry_value_property, lookup_optional_geometry_property,
    resolve_for_group_geometry_builtin_target, resolve_geometry_collection_endpoint_target,
    ForGroupGeometryPropertyRequest,
};
use super::bindings::ScalarDocumentBindingResolver;
use super::bindings::{
    evaluate_collection_range, index_collection_range, record_field_path_matches,
    record_type_identity_matches, result_for_declared_type, result_for_scalar_type,
    scalar_evaluation_json, select_collection_match_arm, ScalarRecordMapBinderContext,
};
use super::expression_evaluator::{evaluate_typed_expression, ScalarEvaluationEnvironment};
use super::inspection::{InspectionFrame, InspectionSelector};
use super::mutation_payload::{
    InitialState, ValidatedBindingCatalogOrder, ValidatedBindingVersion,
    ValidatedBindingVersionKind, ValidatedBindingVersions, ValidatedRecordIterationProjection,
};
use super::program_payload::{
    ValidatedScalarProgramCollectionMember, ValidatedScalarProgramCollectionValue,
    ValidatedScalarProgramRecordFieldIdentity,
};
use super::scalar_payload::scalar_value_matches_type;
use super::types::{
    BindingId, ScalarEvaluation, ScalarExpressionResolvedOptionalMemberTarget, ScalarType,
    ScalarValue,
};
use crate::evaluation::geometry_value_runtime::{
    evaluate_geometry_value_entry, GeometryValueProgramEntry,
};
use crate::evaluation::types::EvaluationState;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::sync::Arc;

pub(crate) use for_group_scheduler::{
    capture_selected_geometry_collection_target, ForGroupExecutionStatement,
};

const BINDING_UNAVAILABLE: &str = "evaluation-binding-unavailable";
const RUNTIME_VALUE_TYPE_MISMATCH: &str = "evaluation-runtime-value-type-mismatch";

struct ScopeFrame {
    scope_id: String,
    exit_source_order: usize,
    locals: HashSet<BindingId>,
}

#[derive(Debug, Clone, PartialEq)]
pub(crate) struct CollectionCarrySnapshot {
    pub(crate) value_id: String,
    pub(crate) local_bindings: HashMap<BindingId, ScalarEvaluation>,
    pub(crate) collection_carry_snapshots: Option<Arc<HashMap<String, CollectionCarrySnapshot>>>,
    pub(crate) error: Option<ScalarEvaluation>,
}

/// Minimal original ordered state for a scheduler-admitted retained event.
pub(crate) struct RetainedOrderedFrameSelection<'a> {
    pub(crate) required_bindings: &'a HashSet<String>,
    pub(crate) pending_bindings: &'a HashSet<String>,
    pub(crate) required_controls: &'a HashSet<String>,
    pub(crate) pending_controls: &'a HashSet<String>,
    pub(crate) collection_carries: &'a HashSet<String>,
}
pub(crate) struct RetainedOrderedFrameContext {
    pub(crate) environment: super::ForGroupExecutionEnvironment<ScalarEvaluation>,
    controls: HashMap<String, Option<String>>,
    pending_controls: HashSet<String>,
    pub(crate) collection_snapshots: HashMap<String, CollectionCarrySnapshot>,
}
impl RetainedOrderedFrameContext {
    #[cfg(test)]
    pub(crate) fn control(&self, owner: &str) -> Option<&Option<String>> {
        self.controls.get(owner)
    }
    pub(crate) fn settle_control(
        &mut self,
        owner: &str,
        branch: Option<String>,
    ) -> Result<(), super::ForGroupExecutionError> {
        if !self.pending_controls.remove(owner) {
            return Err(super::ForGroupExecutionError::InvalidRetainedOperation);
        }
        self.controls.insert(owner.into(), branch);
        Ok(())
    }
}

/// Generated cell already owned by its original actual frame; resume through
/// the ordinary geometry dispatcher without another expansion or publication.
pub(crate) struct RetainedGeneratedCell {
    pub(crate) generated: Value,
    pub(crate) template_id: String,
    pub(crate) instance_is_visible: bool,
    pub(crate) loop_id: Option<String>,
    pub(crate) ancestor_iteration_variables: Vec<Value>,
    pub(crate) current_iteration_variable: Value,
    pub(crate) occurrence_path: Vec<crate::evaluation::types::ForGroupGeneratedOccurrenceStep>,
    pub(crate) text_iteration_binding_id: Option<String>,
}
enum RetainedOrderedPayload {
    Version { index: usize, sequence: usize },
    Element(RetainedGeneratedCell),
}
struct RetainedOrderedEvent {
    key: String,
    waits: Vec<crate::evaluation::generated_ordinal_rows::ScopedOrdinalWait>,
    dependencies: Vec<String>,
    binding_receipts: HashMap<String, String>,
    control_receipts: HashMap<String, String>,
    context: RetainedOrderedFrameContext,
    geometry_ids: HashMap<String, String>,
    geometry_binders: HashMap<String, crate::evaluation::types::GeometryInputTarget>,
    none_binders: HashSet<String>,
    record_aliases: HashMap<String, CollectionCarrySnapshot>,
    geometry_carries: HashMap<crate::evaluation::types::GeometryValueOccurrence, Option<Value>>,
    geometry_collections:
        HashMap<String, Option<Arc<crate::evaluation::types::GeometryInputCollectionNode>>>,
    payload: RetainedOrderedPayload,
    journal_token: Option<crate::evaluation::schedule_journal::RetainedEventToken>,
}
struct RetainedOrderedFrontier {
    waits: Vec<crate::evaluation::generated_ordinal_rows::ScopedOrdinalWait>,
    dependencies: HashSet<String>,
    required_bindings: HashSet<String>,
    pending_bindings: HashSet<String>,
    required_controls: HashSet<String>,
    pending_controls: HashSet<String>,
    binding_receipts: HashMap<String, String>,
    control_receipts: HashMap<String, String>,
    guard_selections: HashMap<String, (String, ScalarEvaluation)>,
}
pub(crate) struct ScalarMutationResolver<'a> {
    geometry_requests: super::geometry_builtin_runtime::GeometryMaterializationRequests,
    geometry_collection_generation_by_owner: HashMap<String, usize>,
    program: &'a ValidatedBindingVersions,
    inspection_selector: Option<&'a InspectionSelector>,
    inspection: Option<InspectionFrame>,
    graph_carry_inspection: Option<GraphCarryInspection>,
    current: HashMap<BindingId, ScalarEvaluation>,
    next_version_index: usize,
    pending_dependency_versions: Vec<usize>,
    // A demand filter is independent of the existing version/order scheduler.
    // Undemanded call-local versions stay queued until selected, never execute
    // merely because the document cursor has passed their declaration.
    module_demand: Option<(HashSet<String>, HashSet<String>)>,
    retained_dependency_scopes: HashSet<String>,
    history: Vec<Value>,
    conditional_results: HashMap<String, Option<String>>,
    loop_conditional_results: Vec<HashMap<String, Option<String>>>,
    frames: Vec<ScopeFrame>,
    collection_carry_snapshots: HashMap<String, CollectionCarrySnapshot>,
    active_whole_record_iteration_aliases: HashMap<String, CollectionCarrySnapshot>,
    active_frame_geometry_ids: HashMap<String, String>,
    retained_admission_path: Vec<crate::evaluation::types::ForGroupGeneratedOccurrenceStep>,
    retained_ordered_events: Vec<RetainedOrderedEvent>,
    retained_binding_values: HashMap<String, ScalarEvaluation>,
    retained_control_values: HashMap<String, Option<String>>,
    retained_draining: bool,
    last_retained_release_revision: usize,
    loop_execution_sequence: usize,
    latest_loop_version_sequence: HashMap<String, usize>,
    retained_context_active: bool,
}

#[derive(Default)]
struct GraphCarryInspection {
    invocations: u8,
    next_committed: bool,
    retired: bool,
    remaining_generated_probes: usize,
}

pub(crate) struct DependencyBindingSchedule<'a> {
    pub(crate) early_binding_ids: &'a HashSet<String>,
    pub(crate) execution_positions: &'a HashMap<String, f64>,
    pub(crate) prerequisites: &'a HashMap<String, HashSet<String>>,
}

pub(crate) struct GeometryValueReleaseContext<'a> {
    pub(crate) program: &'a [GeometryValueProgramEntry],
    pub(crate) execution_positions: &'a [f64],
    pub(crate) selector_binding_ids_by_index: &'a [HashSet<String>],
    pub(crate) binding_schedule: &'a DependencyBindingSchedule<'a>,
    pub(crate) dependency_ready_binding_ids: &'a HashSet<String>,
    pub(crate) dependency_order_available: bool,
    pub(crate) dependency_execution_position: Option<f64>,
    pub(crate) release_allowed: &'a [bool],
    pub(crate) source_position_fence: bool,
    pub(crate) carry_release_occurrences: &'a HashSet<super::super::types::GeometryValueOccurrence>,
    pub(crate) prerequisites_ready:
        &'a dyn Fn(&GeometryValueProgramEntry, &EvaluationState, &[bool]) -> bool,
    pub(crate) evaluated: &'a mut [bool],
}

impl<'a> ScalarMutationResolver<'a> {
    pub(crate) fn suspend_geometry_demand_for_selected_read(
        &self,
    ) -> super::geometry_builtin_runtime::SelectedGeometryDemandGuard<'_> {
        self.geometry_requests.suspend_for_selected_read()
    }
    pub(crate) fn new(program: &'a ValidatedBindingVersions) -> Self {
        Self {
            program,
            inspection_selector: None,
            inspection: None,
            graph_carry_inspection: None,
            geometry_requests: Default::default(),
            geometry_collection_generation_by_owner: HashMap::new(),
            current: HashMap::new(),
            next_version_index: 0,
            pending_dependency_versions: Vec::new(),
            module_demand: None,
            retained_dependency_scopes: HashSet::new(),
            history: Vec::new(),
            conditional_results: HashMap::new(),
            loop_conditional_results: Vec::new(),
            frames: Vec::new(),
            collection_carry_snapshots: HashMap::new(),
            active_whole_record_iteration_aliases: HashMap::new(),
            active_frame_geometry_ids: HashMap::new(),
            retained_admission_path: Vec::new(),
            retained_ordered_events: Vec::new(),
            retained_binding_values: HashMap::new(),
            retained_control_values: HashMap::new(),
            retained_draining: false,
            last_retained_release_revision: 0,
            loop_execution_sequence: 0,
            latest_loop_version_sequence: HashMap::new(),
            retained_context_active: false,
        }
    }
    pub(crate) fn with_inspection(mut self, selector: Option<&'a InspectionSelector>) -> Self {
        self.inspection_selector = selector;
        self.graph_carry_inspection = selector
            .and_then(InspectionSelector::graph_carry_witness)
            .map(|_| GraphCarryInspection {
                remaining_generated_probes: 20_000,
                ..GraphCarryInspection::default()
            });
        self
    }

    pub(crate) fn inspected_owner(&self, evaluation: &Value) -> Option<Value> {
        let selector = self.inspection_selector?;
        if selector.graph_carry_witness().is_some()
            && !self
                .graph_carry_inspection
                .as_ref()
                .is_some_and(|proof| proof.invocations == 1 && proof.retired)
        {
            return None;
        }
        self.inspection.as_ref()?.result(selector, evaluation)
    }

    pub(crate) fn set_module_demand(
        &mut self,
        sparse_binding_ids: HashSet<String>,
        demanded_binding_ids: HashSet<String>,
    ) {
        self.module_demand = Some((sparse_binding_ids, demanded_binding_ids));
    }

    fn module_binding_is_sparse(&self, binding_id: &str) -> bool {
        self.module_demand
            .as_ref()
            .is_some_and(|(sparse, _)| sparse.contains(binding_id))
    }

    fn should_queue_dependency_version(
        &self,
        version: &ValidatedBindingVersion,
        schedule: &DependencyBindingSchedule<'_>,
    ) -> bool {
        Self::is_dependency_scheduled_version(version)
            && (schedule
                .execution_positions
                .contains_key(&version.binding_id)
                || (self.module_binding_is_sparse(&version.binding_id)
                    && !self.module_binding_is_demanded(&version.binding_id)))
    }

    fn module_binding_is_demanded(&self, binding_id: &str) -> bool {
        self.module_demand
            .as_ref()
            .map_or(true, |(sparse, demanded)| {
                !sparse.contains(binding_id) || demanded.contains(binding_id)
            })
    }

    pub(crate) fn advance_before_statement(
        &mut self,
        source_order: usize,
        state: &mut EvaluationState,
    ) {
        while self.next_version_index < self.program.versions.len() {
            let version_source_order = self.program.versions[self.next_version_index].source_order;
            if version_source_order >= source_order {
                break;
            }
            self.retire_before(version_source_order);
            self.next_version_index += 1;
            let version = &self.program.versions[self.next_version_index - 1];
            self.execute(version, state);
        }
        self.retire_before(source_order);
    }
    pub(crate) fn advance_before_with_execution_position(
        &mut self,
        source_order: usize,
        dependency_execution_position: Option<f64>,
        binding_schedule: &DependencyBindingSchedule<'_>,
        dependency_ready_binding_ids: &HashSet<String>,
        dependency_order_available: bool,
        state: &mut EvaluationState,
    ) {
        let Some(dependency_execution_position) =
            dependency_execution_position.filter(|_| dependency_order_available)
        else {
            self.advance_before_statement(source_order, state);
            return;
        };
        while self.next_version_index < self.program.versions.len() {
            let version = &self.program.versions[self.next_version_index];
            if version.source_order >= source_order {
                break;
            }
            self.retire_before(version.source_order);
            let version_index = self.next_version_index;
            self.next_version_index += 1;
            if self.should_queue_dependency_version(version, binding_schedule) {
                self.queue_dependency_version(version_index);
            } else {
                self.advance_pending_dependency_versions_through(
                    dependency_execution_position,
                    binding_schedule,
                    state,
                    None,
                    dependency_ready_binding_ids,
                    false,
                );
                self.execute(version, state);
            }
        }
        self.retire_before(source_order);
        self.advance_pending_dependency_versions_through(
            dependency_execution_position,
            binding_schedule,
            state,
            None,
            dependency_ready_binding_ids,
            dependency_execution_position.is_infinite(),
        );
    }
    pub(crate) fn advance_before_with_geometry_values(
        &mut self,
        source_order: usize,
        geometry_execution_position: f64,
        state: &mut EvaluationState,
        mut geometry_values: GeometryValueReleaseContext<'_>,
    ) -> bool {
        let next_version_index_before = self.next_version_index;
        let history_len_before = self.history.len();
        let evaluated_count_before = geometry_values
            .evaluated
            .iter()
            .filter(|evaluated| **evaluated)
            .count();
        if geometry_values.dependency_order_available
            && geometry_values.dependency_execution_position.is_some()
        {
            let dependency_execution_position = geometry_values
                .dependency_execution_position
                .expect("checked dependency execution position");
            while self.next_version_index < self.program.versions.len() {
                let version = &self.program.versions[self.next_version_index];
                if version.source_order >= source_order {
                    break;
                }
                self.retire_before(version.source_order);
                let version_index = self.next_version_index;
                self.next_version_index += 1;
                if self.should_queue_dependency_version(version, geometry_values.binding_schedule) {
                    self.queue_dependency_version(version_index);
                } else {
                    let version_geometry_execution_position = geometry_values
                        .binding_schedule
                        .execution_positions
                        .get(&version.binding_id)
                        .copied()
                        .unwrap_or(geometry_execution_position);
                    self.evaluate_geometry_values_through(
                        version_geometry_execution_position,
                        version.source_order,
                        &mut geometry_values,
                        state,
                        false,
                    );
                    let dependency_ready_binding_ids =
                        geometry_values.dependency_ready_binding_ids.clone();
                    self.advance_pending_dependency_versions_through(
                        dependency_execution_position,
                        geometry_values.binding_schedule,
                        state,
                        Some(&mut geometry_values),
                        &dependency_ready_binding_ids,
                        false,
                    );
                    self.execute(version, state);
                }
            }
            self.retire_before(source_order);
            let dependency_ready_binding_ids = geometry_values.dependency_ready_binding_ids.clone();
            self.advance_pending_dependency_versions_through(
                dependency_execution_position,
                geometry_values.binding_schedule,
                state,
                Some(&mut geometry_values),
                &dependency_ready_binding_ids,
                false,
            );
            self.evaluate_geometry_values_through(
                geometry_execution_position,
                source_order,
                &mut geometry_values,
                state,
                false,
            );
            return self.next_version_index != next_version_index_before
                || self.history.len() != history_len_before
                || geometry_values
                    .evaluated
                    .iter()
                    .filter(|evaluated| **evaluated)
                    .count()
                    > evaluated_count_before;
        }
        while self.next_version_index < self.program.versions.len() {
            let version_source_order = self.program.versions[self.next_version_index].source_order;
            if version_source_order >= source_order {
                break;
            }
            self.retire_before(version_source_order);
            let version = &self.program.versions[self.next_version_index];
            let version_geometry_execution_position = geometry_values
                .binding_schedule
                .execution_positions
                .get(&version.binding_id)
                .copied()
                .unwrap_or(geometry_execution_position);
            self.evaluate_geometry_values_through(
                version_geometry_execution_position,
                version_source_order,
                &mut geometry_values,
                state,
                false,
            );
            self.next_version_index += 1;
            let version = &self.program.versions[self.next_version_index - 1];
            self.execute(version, state);
        }
        self.retire_before(source_order);
        self.evaluate_geometry_values_through(
            geometry_execution_position,
            source_order,
            &mut geometry_values,
            state,
            false,
        );
        self.next_version_index != next_version_index_before
            || self.history.len() != history_len_before
            || geometry_values
                .evaluated
                .iter()
                .filter(|evaluated| **evaluated)
                .count()
                > evaluated_count_before
    }
    pub(crate) fn release_terminal_geometry_values(
        &self,
        geometry_execution_position: f64,
        source_order: usize,
        state: &mut EvaluationState,
        mut geometry_values: GeometryValueReleaseContext<'_>,
    ) {
        self.evaluate_geometry_values_through(
            geometry_execution_position,
            source_order,
            &mut geometry_values,
            state,
            true,
        );
    }
    fn selector_binding_is_pending(
        &self,
        binding_ids: &HashSet<String>,
        state: &EvaluationState,
    ) -> bool {
        binding_ids.iter().any(|binding_id| {
            self.program.binding_ids.contains(binding_id)
                && matches!(
                    self.resolve(binding_id, state),
                    ScalarEvaluation::Error { issue_code, .. }
                        if issue_code == BINDING_UNAVAILABLE
                )
        })
    }
    fn evaluate_geometry_values_through(
        &self,
        geometry_execution_position: f64,
        source_order: usize,
        geometry_values: &mut GeometryValueReleaseContext<'_>,
        state: &mut EvaluationState,
        release_pending_scalar_inputs: bool,
    ) {
        let resolver: &dyn ScalarDocumentBindingResolver = self;
        let mut entry_indices = (0..geometry_values.program.len()).collect::<Vec<_>>();
        entry_indices.sort_by(|left, right| {
            geometry_values
                .execution_positions
                .get(*left)
                .copied()
                .unwrap_or(geometry_values.program[*left].execution_position)
                .total_cmp(
                    &geometry_values
                        .execution_positions
                        .get(*right)
                        .copied()
                        .unwrap_or(geometry_values.program[*right].execution_position),
                )
                .then_with(|| left.cmp(right))
        });
        for index in entry_indices {
            let entry = &geometry_values.program[index];
            let release_position = geometry_values
                .execution_positions
                .get(index)
                .copied()
                .unwrap_or(entry.execution_position);
            if geometry_values
                .evaluated
                .get(index)
                .copied()
                .unwrap_or(true)
                || !geometry_values
                    .release_allowed
                    .get(index)
                    .copied()
                    .unwrap_or(true)
                // Ordered statements use the authored source clock, not a
                // topological rank shifted by a later carry reader. The
                // actual prerequisites and scalar controllers remain gated.
                || (release_position > geometry_execution_position && !(geometry_values.source_position_fence && !entry.lazy && geometry_values.carry_release_occurrences.contains(&entry.occurrence)))
                || (geometry_values.source_position_fence
                    && entry.source_execution_position > source_order as f64)
                || !(geometry_values.prerequisites_ready)(entry, state, geometry_values.evaluated)
            {
                continue;
            }
            // A value can reach this release pass before its scalar inputs
            // become visible. Keep both root and Module occurrences pending
            // until the canonical binding prerequisites have executed.
            if geometry_values
                .selector_binding_ids_by_index
                .get(index)
                .is_some_and(|binding_ids| {
                    !release_pending_scalar_inputs
                        && self.selector_binding_is_pending(binding_ids, state)
                })
            {
                continue;
            }
            if !entry.lazy {
                evaluate_geometry_value_entry(entry, resolver, state);
            }
            if let Some(evaluated) = geometry_values.evaluated.get_mut(index) {
                *evaluated = true;
            }
        }
    }
    pub(crate) fn finalize(
        &mut self,
        state: &mut EvaluationState,
        binding_schedule: &DependencyBindingSchedule<'_>,
        dependency_ready_binding_ids: &HashSet<String>,
        dependency_order_available: bool,
    ) {
        self.advance_before_with_execution_position(
            usize::MAX,
            Some(f64::INFINITY),
            binding_schedule,
            dependency_ready_binding_ids,
            dependency_order_available,
            state,
        );
        self.retained_dependency_scopes.clear();
        self.retire_before(usize::MAX);
    }
    pub(crate) fn is_dependency_scheduled_version(version: &ValidatedBindingVersion) -> bool {
        let kind = version.control.get("kind").and_then(Value::as_str);
        // Branch-local document versions still wait for a runtime branch
        // result; any version in a loop uses the frame scheduler instead.
        let document_owned = kind == Some("linear")
            || (kind == Some("conditionalBranch")
                && version
                    .control
                    .get("ownerChain")
                    .and_then(Value::as_array)
                    .is_some_and(|chain| {
                        !chain.iter().any(|owner| {
                            owner.get("kind").and_then(Value::as_str) == Some("forGroup")
                        })
                    }));
        // Catalog order owns materialization; the projected dependency position owns scheduling.
        document_owned
            && match version.catalog_order {
                Some(ValidatedBindingCatalogOrder::Source)
                | Some(ValidatedBindingCatalogOrder::Append)
                | None => true,
            }
    }
    fn queue_dependency_version(&mut self, index: usize) {
        if self.pending_dependency_versions.contains(&index) {
            return;
        }
        let version = &self.program.versions[index];
        if self.history.iter().any(|entry| {
            entry.get("versionId").and_then(Value::as_str) == Some(version.version_id.as_str())
        }) {
            return;
        }
        self.pending_dependency_versions.push(index);
        // A later source statement may produce geometry for an earlier
        // selected branch. Release its frames after the document graph drains.
        if let Some(chain) = version.control.get("ownerChain").and_then(Value::as_array) {
            self.retained_dependency_scopes
                .extend(chain.iter().filter_map(|owner| {
                    if owner.get("kind").and_then(Value::as_str) != Some("conditionalBranch") {
                        return None;
                    }
                    owner
                        .get("scopeId")
                        .and_then(Value::as_str)
                        .map(str::to_owned)
                }));
        }
    }
    fn dependency_scope_is_live(&self, version: &ValidatedBindingVersion) -> bool {
        version
            .control
            .get("ownerChain")
            .and_then(Value::as_array)
            .and_then(|chain| chain.last())
            .and_then(|owner| owner.get("scopeId"))
            .and_then(Value::as_str)
            .map_or(true, |scope_id| {
                self.frames.iter().any(|frame| frame.scope_id == scope_id)
            })
    }
    fn advance_pending_dependency_versions_through(
        &mut self,
        dependency_execution_position: f64,
        binding_schedule: &DependencyBindingSchedule<'_>,
        state: &mut EvaluationState,
        mut geometry_values: Option<&mut GeometryValueReleaseContext<'_>>,
        dependency_ready_binding_ids: &HashSet<String>,
        flush_unranked: bool,
    ) {
        // Queue only the graph-proven forward-input prerequisite closure.
        for (index, version) in self.program.versions.iter().enumerate() {
            if binding_schedule
                .early_binding_ids
                .contains(&version.binding_id)
            {
                self.queue_dependency_version(index);
            }
        }
        let mut ready = self
            .pending_dependency_versions
            .iter()
            .filter_map(|version_index| {
                let version = &self.program.versions[*version_index];
                let rank = binding_schedule
                    .execution_positions
                    .get(&version.binding_id)
                    .copied()?;
                let prerequisites_executed = binding_schedule
                    .prerequisites
                    .get(&version.binding_id)
                    .map_or(true, |prerequisites| {
                        prerequisites
                            .iter()
                            .all(|binding_id| self.current.contains_key(binding_id))
                    });
                (rank <= dependency_execution_position
                    && self.module_binding_is_demanded(&version.binding_id)
                    && dependency_ready_binding_ids.contains(&version.binding_id)
                    && prerequisites_executed
                    && self.inactive_control_status(version).is_none()
                    && self.dependency_scope_is_live(version))
                .then_some((*version_index, rank))
            })
            .collect::<Vec<_>>();
        while !ready.is_empty() {
            ready.sort_by(|(left_index, left_rank), (right_index, right_rank)| {
                let left = &self.program.versions[*left_index];
                let right = &self.program.versions[*right_index];
                left_rank
                    .total_cmp(right_rank)
                    .then_with(|| left.source_order.cmp(&right.source_order))
                    .then_with(|| left.version_id.cmp(&right.version_id))
            });
            let ready_indices = ready
                .iter()
                .map(|(index, _)| *index)
                .collect::<HashSet<_>>();
            self.pending_dependency_versions
                .retain(|index| !ready_indices.contains(index));
            for (version_index, rank) in ready {
                let version = &self.program.versions[version_index];
                if let Some(geometry_values) = geometry_values.as_deref_mut() {
                    self.evaluate_geometry_values_through(
                        rank,
                        version.source_order,
                        geometry_values,
                        state,
                        false,
                    );
                }
                self.execute(version, state);
            }
            ready = self
                .pending_dependency_versions
                .iter()
                .filter_map(|version_index| {
                    let version = &self.program.versions[*version_index];
                    let rank = binding_schedule
                        .execution_positions
                        .get(&version.binding_id)
                        .copied()?;
                    let prerequisites_executed = binding_schedule
                        .prerequisites
                        .get(&version.binding_id)
                        .map_or(true, |prerequisites| {
                            prerequisites
                                .iter()
                                .all(|binding_id| self.current.contains_key(binding_id))
                        });
                    (rank <= dependency_execution_position
                        && self.module_binding_is_demanded(&version.binding_id)
                        && dependency_ready_binding_ids.contains(&version.binding_id)
                        && prerequisites_executed
                        && self.inactive_control_status(version).is_none()
                        && self.dependency_scope_is_live(version))
                    .then_some((*version_index, rank))
                })
                .collect();
        }
        if flush_unranked {
            self.pending_dependency_versions.sort_by(|left, right| {
                let left = &self.program.versions[*left];
                let right = &self.program.versions[*right];
                binding_schedule
                    .execution_positions
                    .get(&left.binding_id)
                    .copied()
                    .unwrap_or(f64::INFINITY)
                    .total_cmp(
                        &binding_schedule
                            .execution_positions
                            .get(&right.binding_id)
                            .copied()
                            .unwrap_or(f64::INFINITY),
                    )
                    .then_with(|| left.source_order.cmp(&right.source_order))
                    .then_with(|| left.version_id.cmp(&right.version_id))
            });
            let remaining = std::mem::take(&mut self.pending_dependency_versions);
            for version_index in remaining {
                let version = &self.program.versions[version_index];
                if !self.module_binding_is_demanded(&version.binding_id) {
                    continue;
                }
                if let Some(geometry_values) = geometry_values.as_deref_mut() {
                    self.evaluate_geometry_values_through(
                        dependency_execution_position,
                        version.source_order,
                        geometry_values,
                        state,
                        false,
                    );
                }
                if self.inactive_control_status(version).is_none()
                    && !self.dependency_scope_is_live(version)
                {
                    if !self.history.iter().any(|entry| {
                        entry.get("versionId").and_then(Value::as_str)
                            == Some(version.version_id.as_str())
                    }) {
                        self.history.push(json!({"versionId": version.version_id, "statementId": version.statement_id, "bindingId": version.binding_id, "status": "skipped-control"}));
                    }
                    continue;
                }
                self.execute(version, state);
            }
        }
    }
    pub(crate) fn element_source_orders(&self) -> &HashMap<String, usize> {
        &self.program.element_source_orders
    }

    pub(crate) fn source_order_for_element(&self, element_id: &str) -> Option<usize> {
        self.program.element_source_orders.get(element_id).copied()
    }
    pub(crate) fn register_conditional_result(&mut self, element_id: &str, branch: Option<&str>) {
        let Some(owner_id) = self
            .program
            .conditional_owners_by_element_id
            .get(element_id)
            .cloned()
        else {
            return;
        };
        let result = branch.map(str::to_owned);
        if let Some(results) = self.loop_conditional_results.last_mut() {
            results.insert(owner_id, result);
            return;
        }
        if self.conditional_results.contains_key(&owner_id) {
            return;
        }
        self.conditional_results
            .insert(owner_id.clone(), result.clone());
        let Some(branch) = result else {
            return;
        };
        for version in &self.program.versions {
            let Some(chain) = version.control.get("ownerChain").and_then(Value::as_array) else {
                continue;
            };
            for owner in chain {
                if owner.get("kind").and_then(Value::as_str) == Some("conditionalBranch")
                    && owner.get("ownerStatementId").and_then(Value::as_str)
                        == Some(owner_id.as_str())
                    && owner.get("branch").and_then(Value::as_str) == Some(branch.as_str())
                {
                    let scope_id = owner
                        .get("scopeId")
                        .and_then(Value::as_str)
                        .unwrap_or_default()
                        .to_owned();
                    let exit = owner
                        .get("exitSourceOrder")
                        .and_then(Value::as_u64)
                        .unwrap_or(0) as usize;
                    self.frames.push(ScopeFrame {
                        scope_id,
                        exit_source_order: exit,
                        locals: HashSet::new(),
                    });
                    return;
                }
            }
        }
    }
    pub(crate) fn resolve(&self, binding_id: &str, _state: &EvaluationState) -> ScalarEvaluation {
        if self.program.binding_ids.contains(binding_id) {
            self.lookup_current(binding_id)
        } else {
            ScalarEvaluation::Error {
                r#type: ScalarType::Number,
                issue_code: "evaluation-binding-unavailable".to_owned(),
                binding_id: Some(binding_id.to_owned()),
                context: None,
            }
        }
    }
    pub(crate) fn computed_bindings(&self) -> Vec<Value> {
        let mut computed = self.program.versions.iter().filter(|version| matches!(version.kind, ValidatedBindingVersionKind::Declare { .. }) &&
            version.control.get("ownerChain").and_then(Value::as_array).is_some_and(Vec::is_empty))
            .filter_map(|version| self.current.get(&version.binding_id).map(|evaluation| json!({"bindingId": version.binding_id, "evaluation": scalar_evaluation_json(evaluation)}))).collect::<Vec<_>>();
        for plan in self.program.immutable_for_groups.values() {
            for carry in &plan.carries {
                if let Some(evaluation) = self.current.get(&carry.binding_id) {
                    computed.push(json!({"bindingId": carry.binding_id, "evaluation": scalar_evaluation_json(evaluation)}));
                }
            }
        }
        computed
    }

    pub(crate) fn is_immutable_carry_binding(&self, binding_id: &str) -> bool {
        self.program.immutable_for_groups.values().any(|plan| {
            plan.carries
                .iter()
                .any(|carry| carry.binding_id == binding_id || carry.next_binding_id == binding_id)
                || plan
                    .geometry_carries
                    .iter()
                    .any(|carry| carry.binding_id == binding_id)
                || plan
                    .collection_carries
                    .iter()
                    .any(|carry| carry.binding_id == binding_id)
                || plan
                    .geometry_collection_carries
                    .iter()
                    .any(|carry| carry.binding_id == binding_id)
        })
    }

    pub(crate) fn resolve_collection_carry_snapshot(
        &self,
        value_id: &str,
    ) -> CollectionCarrySnapshot {
        Self::resolve_collection_carry_snapshot_from(value_id, &self.collection_carry_snapshots)
    }

    fn resolve_collection_carry_snapshot_from(
        value_id: &str,
        snapshots: &HashMap<String, CollectionCarrySnapshot>,
    ) -> CollectionCarrySnapshot {
        let mut current = value_id.to_owned();
        let mut local_bindings = HashMap::new();
        let mut collection_carry_snapshots = None;
        let mut error = None;
        let mut seen = HashSet::new();
        while seen.insert(current.clone()) {
            let Some(snapshot) = snapshots.get(&current) else {
                break;
            };
            for (binding_id, value) in &snapshot.local_bindings {
                local_bindings
                    .entry(binding_id.clone())
                    .or_insert_with(|| value.clone());
            }
            if let Some(snapshot_error) = &snapshot.error {
                error = Some(snapshot_error.clone());
                collection_carry_snapshots = snapshot
                    .collection_carry_snapshots
                    .clone()
                    .or(collection_carry_snapshots);
                current = snapshot.value_id.clone();
                break;
            }
            collection_carry_snapshots = snapshot
                .collection_carry_snapshots
                .clone()
                .or(collection_carry_snapshots);
            current = snapshot.value_id.clone();
        }
        CollectionCarrySnapshot {
            value_id: current,
            local_bindings,
            collection_carry_snapshots,
            error,
        }
    }

    fn captured_loop_member_record(&self, owner: &str) -> Option<CollectionCarrySnapshot> {
        let alias = self
            .program
            .generic_whole_record_aliases
            .get(owner)
            .or_else(|| {
                self.program
                    .for_group_owners_by_element_id
                    .get(owner)?
                    .whole_record_alias
                    .as_ref()
            })?;
        self.active_whole_record_iteration_aliases
            .get(&alias.alias_value_id)
            .cloned()
    }
    fn captured_loop_member_record_field(
        &self,
        snapshot: &CollectionCarrySnapshot,
        path: &[(String, usize)],
        r#type: &ScalarType,
        state: &EvaluationState,
    ) -> ScalarEvaluation {
        let Some((record_statement_id, field_index)) = path.last() else {
            return super::super::loop_member_runtime::unavailable(r#type);
        };
        if let Some(error) = snapshot.error.clone() {
            return result_for_scalar_type(error, r#type);
        }
        if self.program.collection_values.iter().any(|value| {
            value.value_id == snapshot.value_id
                && matches!(value.value, ValidatedScalarProgramCollectionValue::None)
        }) {
            return if matches!(r#type, ScalarType::Optional { .. }) {
                ScalarEvaluation::Ok {
                    r#type: r#type.clone(),
                    value: ScalarValue::None,
                }
            } else {
                super::super::loop_member_runtime::unavailable(r#type)
            };
        }
        let field = ValidatedScalarProgramRecordFieldIdentity {
            record_statement_id: record_statement_id.clone(),
            field_index: *field_index,
            r#type: r#type.clone(),
            field_path: Some(
                path.iter()
                    .map(|(id, index)| {
                        super::program_payload::ValidatedScalarProgramRecordFieldPathEntry {
                            record_statement_id: id.clone(),
                            field_index: *index,
                        }
                    })
                    .collect(),
            ),
        };
        self.resolve_record_field_with_bindings(
            &snapshot.value_id,
            0.0,
            &field,
            state,
            &mut HashSet::new(),
            &snapshot.local_bindings,
            snapshot.collection_carry_snapshots.as_ref(),
        )
    }
    pub(crate) fn generic_whole_record_alias(
        &self,
        owner_id: &str,
    ) -> Option<super::mutation_payload::ValidatedWholeRecordIteration> {
        self.program
            .generic_whole_record_aliases
            .get(owner_id)
            .cloned()
    }

    #[cfg(test)]
    pub(crate) fn set_whole_record_iteration(
        &mut self,
        alias: &super::mutation_payload::ValidatedWholeRecordIteration,
        index: usize,
        count: usize,
    ) {
        self.set_selected_record_iteration(alias, index, count, None);
    }

    pub(crate) fn set_selected_record_iteration(
        &mut self,
        alias: &super::mutation_payload::ValidatedWholeRecordIteration,
        index: usize,
        count: usize,
        selected: Option<&CollectionCarrySnapshot>,
    ) {
        self.retire_whole_record_iteration(alias);
        let ids = if let Some(snapshot) = selected {
            alias.selected_leaves.get(&snapshot.value_id)
        } else if alias.selected_leaves.is_empty() {
            Some(&alias.member_value_ids)
        } else {
            None
        };
        if let Some(ids) = ids.filter(|ids| ids.len() == count) {
            if let Some(member) = ids.get(index) {
                let mut snapshot = selected
                    .cloned()
                    .unwrap_or_else(|| CollectionCarrySnapshot {
                        value_id: String::new(),
                        local_bindings: HashMap::new(),
                        collection_carry_snapshots: None,
                        error: None,
                    });
                snapshot.value_id = member.clone();
                self.active_whole_record_iteration_aliases
                    .insert(alias.alias_value_id.clone(), snapshot);
            }
        }
    }

    pub(crate) fn retire_whole_record_iteration(
        &mut self,
        alias: &super::mutation_payload::ValidatedWholeRecordIteration,
    ) {
        self.active_whole_record_iteration_aliases
            .remove(&alias.alias_value_id);
    }

    fn collection_carry_context(
        &self,
        value_id: &str,
        local_bindings: &HashMap<BindingId, ScalarEvaluation>,
        inherited_snapshots: Option<&Arc<HashMap<String, CollectionCarrySnapshot>>>,
        state: &EvaluationState,
    ) -> CollectionCarrySnapshot {
        let record = if inherited_snapshots.is_none() {
            self.active_whole_record_iteration_aliases.get(value_id)
        } else {
            None
        };
        let value_id = record.map_or(value_id, |record| record.value_id.as_str());
        let mut snapshot = match inherited_snapshots
            .or_else(|| record.and_then(|r| r.collection_carry_snapshots.as_ref()))
        {
            Some(redirects) => Self::resolve_collection_carry_snapshot_from(value_id, redirects),
            None => self.resolve_collection_carry_snapshot(value_id),
        };
        if let Some(ValidatedScalarProgramCollectionValue::LoopMemberRecord {
            runtime,
            index,
            type_identity,
            source_order,
        }) = self
            .program
            .collection_values
            .iter()
            .find(|node| node.value_id == snapshot.value_id)
            .map(|node| &node.value)
        {
            let ordinal = match index.as_ref().map(|index| {
                evaluate_typed_expression(
                    index,
                    &MutationEnvironment {
                        resolver: self,
                        state,
                        source_order: *source_order,
                        local_binding_id: None,
                        local_binding: None,
                        local_bindings: Some(local_bindings),
                        record_map_context: None,
                        collection_carry_snapshots: inherited_snapshots,
                        collection_traversal_seen: None,
                    },
                )
            }) {
                None => Ok(None),
                Some(ScalarEvaluation::Ok {
                    value: ScalarValue::Number(value),
                    ..
                }) if value.is_finite()
                    && value >= 0.0
                    && value.fract() == 0.0
                    && value <= 9_007_199_254_740_991.0 =>
                {
                    Ok(Some(value as usize))
                }
                Some(ScalarEvaluation::Error { issue_code, .. }) => Err(issue_code),
                _ => Err("evaluation-collection-index-invalid".to_owned()),
            };
            match ordinal.and_then(|ordinal| {
                super::super::loop_member_runtime::lookup_record(
                    state,
                    self,
                    runtime,
                    type_identity,
                    ordinal,
                )
            }) {
                Ok(selected) => snapshot = selected,
                Err(issue_code) => {
                    snapshot.error = Some(ScalarEvaluation::Error {
                        r#type: ScalarType::Number,
                        issue_code,
                        binding_id: None,
                        context: None,
                    })
                }
            }
        }
        let mut merged = local_bindings.clone();
        // A carried value owns its captured scalar closure on the first read
        // as well as when traversing an inherited collection generation.
        // Stable body binding IDs may already name the consuming iteration;
        // they must not overwrite the values captured by the previous one.
        if let Some(record) = record {
            merged.extend(record.local_bindings.clone());
        }
        merged.extend(snapshot.local_bindings);
        CollectionCarrySnapshot {
            value_id: snapshot.value_id,
            local_bindings: merged,
            collection_carry_snapshots: snapshot
                .collection_carry_snapshots
                .or_else(|| inherited_snapshots.cloned()),
            error: snapshot.error,
        }
    }

    fn collection_value_has_carry_snapshot(
        &self,
        value_id: &str,
        inherited_snapshots: Option<&Arc<HashMap<String, CollectionCarrySnapshot>>>,
    ) -> bool {
        // Record-field indexing uses a projected collection identity. Follow
        // its canonical aliases and field projection to the escaped carry.
        let snapshots = inherited_snapshots.map_or(&self.collection_carry_snapshots, Arc::as_ref);
        let mut current = value_id.to_owned();
        let mut seen = HashSet::new();
        while seen.insert(current.clone()) {
            if snapshots.contains_key(&current) {
                return true;
            }
            let Some(value) = self
                .program
                .collection_values
                .iter()
                .find(|value| value.value_id == current)
            else {
                return false;
            };
            match &value.value {
                ValidatedScalarProgramCollectionValue::Alias(target)
                | ValidatedScalarProgramCollectionValue::GeometryMapCardinality(target) => {
                    current = target.clone()
                }
                ValidatedScalarProgramCollectionValue::RecordField {
                    source_value_id, ..
                } => current = source_value_id.clone(),
                _ => return false,
            }
        }
        false
    }

    fn collection_traversal_key(
        value_id: &str,
        snapshots: Option<&Arc<HashMap<String, CollectionCarrySnapshot>>>,
    ) -> String {
        let context_id = snapshots.map_or(0, |snapshots| Arc::as_ptr(snapshots) as usize);
        format!("{context_id}:{value_id}")
    }

    pub(crate) fn history(&self) -> Vec<Value> {
        self.history.clone()
    }
    pub(super) fn record_history(&mut self, entry: Value, sequence: usize) {
        let Some(version_id) = entry.get("versionId").and_then(Value::as_str) else {
            self.history.push(entry);
            return;
        };
        if self
            .latest_loop_version_sequence
            .get(version_id)
            .is_some_and(|previous| *previous > sequence)
        {
            return;
        }
        self.latest_loop_version_sequence
            .insert(version_id.to_owned(), sequence);
        if let Some(index) = self.history.iter().position(|current| {
            current.get("versionId").and_then(Value::as_str) == Some(version_id)
        }) {
            self.history[index] = entry;
        } else {
            self.history.push(entry);
        }
    }
    fn retire_before(&mut self, source_order: usize) {
        for index in (0..self.frames.len()).rev() {
            if self.frames[index].exit_source_order >= source_order
                || self
                    .retained_dependency_scopes
                    .contains(&self.frames[index].scope_id)
            {
                continue;
            }
            for binding_id in self.frames[index].locals.clone() {
                self.current.remove(&binding_id);
            }
            self.frames.remove(index);
        }
    }
    fn inactive_control_status(&self, version: &ValidatedBindingVersion) -> Option<&'static str> {
        let Some(chain) = version.control.get("ownerChain").and_then(Value::as_array) else {
            return Some("inactive-control");
        };
        for owner in chain {
            match owner.get("kind").and_then(Value::as_str) {
                Some("forGroup") => return Some("skipped-control"),
                Some("conditionalBranch")
                    if self
                        .conditional_result(
                            owner
                                .get("ownerStatementId")
                                .and_then(Value::as_str)
                                .unwrap_or_default(),
                        )
                        .is_some_and(|result| {
                            result.as_deref() == owner.get("branch").and_then(Value::as_str)
                        }) => {}
                _ => return Some("inactive-control"),
            }
        }
        None
    }
    pub(super) fn push_loop_conditional_results(&mut self) {
        self.loop_conditional_results.push(HashMap::new());
    }
    pub(super) fn reset_loop_conditional_results(&mut self) {
        if let Some(results) = self.loop_conditional_results.last_mut() {
            results.clear();
        }
    }
    pub(super) fn pop_loop_conditional_results(&mut self) {
        self.loop_conditional_results.pop();
    }
    pub(crate) fn retain_ordered_frame(
        &self,
        environment: &super::ForGroupExecutionEnvironment<ScalarEvaluation>,
        selection: RetainedOrderedFrameSelection<'_>,
    ) -> Result<RetainedOrderedFrameContext, super::ForGroupExecutionError> {
        use super::ForGroupExecutionError;
        let mut controls = HashMap::new();
        for owner in selection.pending_controls {
            if self.conditional_result(owner).is_some() {
                return Err(ForGroupExecutionError::InvalidRetainedOperation);
            }
        }
        for owner in selection.required_controls {
            if selection.pending_controls.contains(owner) {
                continue;
            }
            let value = self
                .conditional_result(owner)
                .ok_or_else(|| ForGroupExecutionError::MissingRetainedBinding(owner.clone()))?;
            controls.insert(owner.clone(), value.clone());
        }
        let mut collection_snapshots = HashMap::new();
        for id in selection.collection_carries {
            let snapshot = self
                .collection_carry_snapshots
                .get(id)
                .ok_or_else(|| ForGroupExecutionError::MissingRetainedBinding(id.clone()))?;
            collection_snapshots.insert(id.clone(), snapshot.clone());
        }
        Ok(RetainedOrderedFrameContext {
            environment: environment
                .retain_frame(selection.required_bindings, selection.pending_bindings)?,
            controls,
            pending_controls: selection.pending_controls.clone(),
            collection_snapshots,
        })
    }
    pub(super) fn conditional_result(&self, owner_id: &str) -> Option<&Option<String>> {
        self.loop_conditional_results
            .iter()
            .rev()
            .find_map(|results| results.get(owner_id))
            .or_else(|| self.conditional_results.get(owner_id))
    }
    fn execute(&mut self, version: &ValidatedBindingVersion, state: &mut EvaluationState) {
        if !self.module_binding_is_demanded(&version.binding_id) {
            return;
        }
        // A frame may have executed this version before the document cursor
        // reaches its source position. Preserve that execution and do not
        // append a second, skipped-control record during the later drain.
        if self.history.iter().any(|entry| {
            entry.get("versionId").and_then(Value::as_str) == Some(version.version_id.as_str())
        }) {
            return;
        }
        if let Some(status) = self.inactive_control_status(version) {
            self.history.push(json!({"versionId": version.version_id, "statementId": version.statement_id, "bindingId": version.binding_id, "status": status}));
            return;
        }
        let _consumer = state.actual_reads.enter("version", &version.version_id);
        let _selected_scalar = state
            .generated_occurrence_input_inspection
            .as_ref()
            .and_then(|request| request.scalar_scope(version));
        let _generated_read_consumer = state
            .generated_read_availability
            .enter_binding(&version.binding_id);
        let mut capture = None;
        let evaluation = match (&version.initial_state, &version.kind) {
            (InitialState::Poisoned, _)
            | (_, ValidatedBindingVersionKind::Declare { initializer: None }) => {
                ScalarEvaluation::Error {
                    r#type: version.declared_type.clone(),
                    issue_code: "poisoned-binding".to_owned(),
                    binding_id: Some(version.binding_id.clone()),
                    context: None,
                }
            }
            (
                _,
                ValidatedBindingVersionKind::Declare {
                    initializer: Some(expression),
                },
            ) => {
                capture = self
                    .inspection_selector
                    .filter(|selector| {
                        selector.binding_id == version.binding_id
                            && selector.source_order == version.source_order
                            && selector.version_id.as_deref() == Some(&version.version_id)
                            && selector.statement_id.as_deref() == Some(&version.statement_id)
                            && version
                                .control
                                .get("ownerChain")
                                .and_then(Value::as_array)
                                .is_some_and(Vec::is_empty)
                    })
                    .and_then(|selector| {
                        InspectionFrame::with_escaped_carry_proof(
                            selector,
                            expression,
                            state,
                            &|binding_id, charge| {
                                let selected_graph_carry = selector.graph_carry_witness();
                                if selected_graph_carry.is_some_and(|(_, _, expected, _, _)| {
                                    binding_id != expected
                                        || !self.graph_carry_inspection.as_ref().is_some_and(
                                            |proof| proof.invocations == 1 && proof.retired,
                                        )
                                }) {
                                    return false;
                                }
                                if !charge() {
                                    return false;
                                }
                                let Some(
                                    crate::evaluation::types::GeometryInputTarget::GeometryValue {
                                        occurrence,
                                        ..
                                    },
                                ) = state.geometry_value_binders.get(binding_id)
                                else {
                                    return false;
                                };
                                if occurrence.source_statement_id != binding_id
                                    || !occurrence.instance_path.is_empty()
                                    || occurrence.mapped_member_index.is_some()
                                    || occurrence.runtime_generation.is_some()
                                    || !state.computed_geometry_values.contains_key(occurrence)
                                {
                                    return false;
                                }
                                let mut matched = false;
                                for plan in self.program.immutable_for_groups.values() {
                                    if !charge() {
                                        return false;
                                    }
                                    for carry in &plan.geometry_carries {
                                        if !charge() {
                                            return false;
                                        }
                                        if carry.binding_id != binding_id {
                                            continue;
                                        }
                                        if matched {
                                            return false;
                                        }
                                        // Count the complete census, independent of hash iteration
                                        // order and identical to the TypeScript budget.
                                        let mut proven_owner = false;
                                        for (element_id, owner) in
                                            &self.program.for_group_owners_by_element_id
                                        {
                                            if !charge() {
                                                return false;
                                            }
                                            if owner.owner_statement_id != plan.owner_statement_id {
                                                continue;
                                            }
                                            if let Some((element, statement, _, next, Some(template))) =
                                                selected_graph_carry
                                            {
                                                // The selected generated witness has already proved a
                                                // completed retirement at the direct canonical row.
                                                // Module structural scope exit can follow this immediate
                                                // consumer's scalar position; it is not the carry's
                                                // commit position. Require the exact named owner and
                                                // direct next on its own schedule, not a later frame.
                                                proven_owner |= element_id == element
                                                    && owner.owner_statement_id == statement
                                                    && owner.module_execution_owner
                                                    && carry.next_source_order <= version.source_order
                                                    && matches!(
                                                        &carry.next,
                                                        super::mutation_payload::ValidatedImmutableGeometryCarryTargetPlan::Target(target)
                                                        if target.statement_id == next
                                                            && target.for_group_template_element_id.as_deref() == Some(template)
                                                            && target.for_group_index.is_none()
                                                    );
                                            } else if owner.exit_source_order <= version.source_order {
                                                proven_owner = true;
                                            }
                                        }
                                        if !proven_owner {
                                            return false;
                                        }
                                        matched = true;
                                    }
                                }
                                matched
                            },
                            self.program.record_collection_inspection.as_ref(),
                        )
                    });
                if let Some(capture) = capture.as_mut() {
                    self.evaluate_with_inspection(expression, version, state, Some(capture))
                } else {
                    self.evaluate(expression, version, state)
                }
            }
        };
        state
            .actual_reads
            .publish_version(&version.binding_id, &version.version_id);
        self.current
            .insert(version.binding_id.clone(), evaluation.clone());
        if let Some(request) = state.generated_occurrence_input_inspection.as_ref() {
            request.observe_static_export_binding(version, &evaluation);
        }
        if matches!(version.kind, ValidatedBindingVersionKind::Declare { .. })
            && !version
                .control
                .get("ownerChain")
                .and_then(Value::as_array)
                .is_some_and(Vec::is_empty)
        {
            if let Some(scope_id) = version
                .control
                .get("ownerChain")
                .and_then(Value::as_array)
                .and_then(|chain| chain.last())
                .and_then(|owner| owner.get("scopeId"))
                .and_then(Value::as_str)
            {
                if let Some(frame) = self
                    .frames
                    .iter_mut()
                    .rev()
                    .find(|frame| frame.scope_id == scope_id)
                {
                    frame.locals.insert(version.binding_id.clone());
                }
            }
        }
        self.history.push(json!({"versionId": version.version_id, "statementId": version.statement_id, "bindingId": version.binding_id, "status": if matches!(evaluation, ScalarEvaluation::Error { .. }) { "poisoned" } else { "executed" }, "evaluation": scalar_evaluation_json(&evaluation)}));
        if capture.is_some() && matches!(evaluation, ScalarEvaluation::Ok { .. }) {
            #[cfg(test)]
            super::inspection::record_test_count(2);
            self.inspection = capture;
        }
    }
    pub(super) fn evaluate(
        &self,
        expression: &super::types::TypedScalarExpression,
        version: &ValidatedBindingVersion,
        state: &mut EvaluationState,
    ) -> ScalarEvaluation {
        self.evaluate_with_inspection(expression, version, state, None)
    }

    fn evaluate_with_inspection(
        &self,
        expression: &super::types::TypedScalarExpression,
        version: &ValidatedBindingVersion,
        state: &mut EvaluationState,
        mut capture: Option<&mut InspectionFrame>,
    ) -> ScalarEvaluation {
        let mut execution = super::expression_evaluator::ExpressionEvaluation::new(expression);
        let evaluation =
            crate::evaluation::scalar_expression_runtime::drive_expression_geometry_demands(
                self,
                state,
                |state| {
                    let environment = MutationEnvironment {
                        resolver: self,
                        state,
                        source_order: version.source_order as f64,
                        local_binding_id: None,
                        local_binding: None,
                        local_bindings: None,
                        record_map_context: None,
                        collection_carry_snapshots: None,
                        collection_traversal_seen: None,
                    };
                    if let Some(capture) = capture.as_deref_mut() {
                        let frame = std::cell::RefCell::new(capture);
                        execution.resume_with_bounded_nested_observer(
                            &environment,
                            &mut |node, evaluation| frame.borrow_mut().observe(node, evaluation),
                            &|| frame.borrow().remaining_observation_budget(),
                        )
                    } else {
                        execution.resume(&environment)
                    }
                },
            );
        result_for_declared_type(evaluation, &version.declared_type, &version.binding_id)
    }
    pub(super) fn lookup_current(&self, binding_id: &str) -> ScalarEvaluation {
        self.current
            .get(binding_id)
            .cloned()
            .unwrap_or_else(|| ScalarEvaluation::Error {
                r#type: self
                    .program
                    .declared_types
                    .get(binding_id)
                    .cloned()
                    .unwrap_or(ScalarType::Number),
                issue_code: BINDING_UNAVAILABLE.to_owned(),
                binding_id: Some(binding_id.to_owned()),
                context: None,
            })
    }

    // Optional frame members reuse the nominal record-field resolver; only a
    // validated explicit None descriptor can supply a successful absence.
    fn resolve_generic_record_fields_with_bindings(
        &self,
        owner: &str,
        index: f64,
        state: &EvaluationState,
        bindings: &HashMap<BindingId, ScalarEvaluation>,
    ) -> Vec<(BindingId, ScalarEvaluation)> {
        let Some(projection) = self.program.generic_record_projections.get(owner) else {
            return Vec::new();
        };
        projection
            .fields
            .iter()
            .map(|(id, field)| {
                let _field = state.actual_reads.local(id);
                (
                    id.clone(),
                    self.resolve_iteration_record_field(
                        projection, index, field, state, bindings, None,
                    ),
                )
            })
            .collect()
    }

    #[allow(clippy::too_many_arguments)]
    fn resolve_iteration_record_field(
        &self,
        projection: &ValidatedRecordIterationProjection,
        index: f64,
        field: &ValidatedScalarProgramRecordFieldIdentity,
        state: &EvaluationState,
        local_bindings: &HashMap<BindingId, ScalarEvaluation>,
        snapshots: Option<&Arc<HashMap<String, CollectionCarrySnapshot>>>,
    ) -> ScalarEvaluation {
        if let Some(binder) = projection.selected_binder_value_id.as_ref() {
            // The selected member already owns the branch's captured scalar
            // bindings; read singleton ordinal zero, never reselect the array.
            return self.resolve_record_field_with_bindings(
                binder,
                0.0,
                field,
                state,
                &mut HashSet::new(),
                local_bindings,
                None,
            );
        }
        let Some(ids) = &projection.optional_member_value_ids else {
            return self.resolve_record_field_with_bindings(
                &projection.source_value_id,
                index,
                field,
                state,
                &mut HashSet::new(),
                local_bindings,
                snapshots,
            );
        };
        let member = (index.is_finite() && index >= 0.0 && index.fract() == 0.0)
            .then(|| ids.get(index as usize))
            .flatten()
            .and_then(|id| {
                self.program
                    .collection_values
                    .iter()
                    .find(|collection| &collection.value_id == id)
            });
        match member {
            Some(member) if matches!(member.value, ValidatedScalarProgramCollectionValue::None) => {
                ScalarEvaluation::Ok {
                    r#type: field.r#type.clone(),
                    value: ScalarValue::None,
                }
            }
            Some(member) => {
                let mut required_field = field.clone();
                required_field.r#type = ScalarType::Number;
                let value = self.resolve_record_field_with_bindings(
                    &member.value_id,
                    0.0,
                    &required_field,
                    state,
                    &mut HashSet::new(),
                    local_bindings,
                    snapshots,
                );
                result_for_declared_type(value, &field.r#type, &member.value_id)
            }
            None => ScalarEvaluation::Error {
                r#type: field.r#type.clone(),
                issue_code: "evaluation-collection-index-unavailable".to_owned(),
                binding_id: None,
                context: None,
            },
        }
    }

    // The recursive record projection carries scalar locals, snapshot generation,
    // and the traversal set through the same descriptor walk.
    #[allow(clippy::too_many_arguments)]
    fn resolve_record_field_with_bindings(
        &self,
        collection_value_id: &str,
        index: f64,
        field: &ValidatedScalarProgramRecordFieldIdentity,
        state: &EvaluationState,
        seen: &mut HashSet<String>,
        local_bindings: &HashMap<BindingId, ScalarEvaluation>,
        inherited_snapshots: Option<&Arc<HashMap<String, CollectionCarrySnapshot>>>,
    ) -> ScalarEvaluation {
        state.actual_reads.read("binding", collection_value_id);
        let context = self.collection_carry_context(
            collection_value_id,
            local_bindings,
            inherited_snapshots,
            state,
        );
        if let Some(error) = context.error {
            return result_for_scalar_type(error, &field.r#type);
        }
        let redirected = context.value_id;
        let collection_carry_snapshots = context.collection_carry_snapshots.as_ref();
        let local_bindings = &context.local_bindings;
        if redirected != collection_value_id {
            return self.resolve_record_field_with_bindings(
                &redirected,
                index,
                field,
                state,
                seen,
                local_bindings,
                collection_carry_snapshots,
            );
        }
        let traversal_key =
            Self::collection_traversal_key(collection_value_id, collection_carry_snapshots);
        if !seen.insert(traversal_key) {
            return ScalarEvaluation::Error {
                r#type: field.r#type.clone(),
                issue_code: "evaluation-collection-index-unavailable".to_owned(),
                binding_id: None,
                context: None,
            };
        }
        let Some(value) = self
            .program
            .collection_values
            .iter()
            .find(|candidate| candidate.value_id == collection_value_id)
        else {
            return ScalarEvaluation::Error {
                r#type: field.r#type.clone(),
                issue_code: "evaluation-collection-index-unavailable".to_owned(),
                binding_id: None,
                context: None,
            };
        };
        match &value.value {
            ValidatedScalarProgramCollectionValue::Alias(target)
            | ValidatedScalarProgramCollectionValue::GeometryMapCardinality(target) => self
                .resolve_record_field_with_bindings(
                    target,
                    index,
                    field,
                    state,
                    seen,
                    local_bindings,
                    collection_carry_snapshots,
                ),
            ValidatedScalarProgramCollectionValue::RecordField {
                source_value_id,
                field: source_field,
                ..
            } if record_field_path_matches(
                &source_field.record_statement_id,
                source_field.field_index,
                source_field.field_path.as_deref(),
                field,
            ) =>
            {
                self.resolve_record_field_with_bindings(
                    source_value_id,
                    index,
                    field,
                    state,
                    seen,
                    local_bindings,
                    collection_carry_snapshots,
                )
            }
            ValidatedScalarProgramCollectionValue::RecordMap {
                source_value_id,
                binder_fields,
                fields,
                source_order,
                ..
            } => {
                let Some(mapped_field) = fields.iter().find(|candidate| {
                    record_field_path_matches(
                        &candidate.record_statement_id,
                        candidate.field_index,
                        candidate.field_path.as_deref(),
                        field,
                    )
                }) else {
                    return ScalarEvaluation::Error {
                        r#type: field.r#type.clone(),
                        issue_code: RUNTIME_VALUE_TYPE_MISMATCH.to_owned(),
                        binding_id: None,
                        context: None,
                    };
                };
                let record_map_context =
                    ScalarRecordMapBinderContext::new(source_value_id, index, binder_fields, seen);
                let environment = MutationEnvironment {
                    resolver: self,
                    state,
                    source_order: *source_order as f64,
                    local_binding_id: None,
                    local_binding: None,
                    local_bindings: Some(local_bindings),
                    record_map_context: Some(&record_map_context),
                    collection_carry_snapshots,
                    collection_traversal_seen: Some(seen),
                };
                result_for_declared_type(
                    evaluate_typed_expression(&mapped_field.body, &environment),
                    &mapped_field.r#type,
                    collection_value_id,
                )
            }
            ValidatedScalarProgramCollectionValue::If {
                condition,
                then_value_id,
                else_value_id,
                source_order,
            } => {
                let environment = MutationEnvironment {
                    resolver: self,
                    state,
                    source_order: *source_order,
                    local_binding_id: None,
                    local_binding: None,
                    local_bindings: Some(local_bindings),
                    record_map_context: None,
                    collection_carry_snapshots,
                    collection_traversal_seen: Some(seen),
                };
                let selected = match evaluate_typed_expression(condition, &environment) {
                    ScalarEvaluation::Ok {
                        value: ScalarValue::Boolean(true),
                        ..
                    } => then_value_id,
                    ScalarEvaluation::Ok {
                        value: ScalarValue::Boolean(false),
                        ..
                    } => else_value_id,
                    error @ ScalarEvaluation::Error { .. } => {
                        return result_for_scalar_type(error, &field.r#type);
                    }
                    _ => {
                        return ScalarEvaluation::Error {
                            r#type: field.r#type.clone(),
                            issue_code: RUNTIME_VALUE_TYPE_MISMATCH.to_owned(),
                            binding_id: None,
                            context: None,
                        };
                    }
                };
                self.resolve_record_field_with_bindings(
                    selected,
                    index,
                    field,
                    state,
                    seen,
                    local_bindings,
                    collection_carry_snapshots,
                )
            }
            ValidatedScalarProgramCollectionValue::Coalesce {
                left_value_id,
                right_value_id,
                ..
            } => {
                let left_present = match self.resolve_collection_presence_with_bindings(
                    left_value_id,
                    state,
                    &mut seen.clone(),
                    local_bindings,
                    collection_carry_snapshots,
                ) {
                    Ok(present) => present,
                    Err(error) => return result_for_scalar_type(error, &field.r#type),
                };
                let selected = match left_present {
                    Some(true) => left_value_id,
                    Some(false) => right_value_id,
                    None => {
                        return ScalarEvaluation::Error {
                            r#type: field.r#type.clone(),
                            issue_code: "evaluation-collection-index-unavailable".to_owned(),
                            binding_id: None,
                            context: None,
                        }
                    }
                };
                self.resolve_record_field_with_bindings(
                    selected,
                    index,
                    field,
                    state,
                    seen,
                    local_bindings,
                    collection_carry_snapshots,
                )
            }
            ValidatedScalarProgramCollectionValue::Match {
                scrutinee,
                arms,
                source_order,
            } => {
                let environment = MutationEnvironment {
                    resolver: self,
                    state,
                    source_order: *source_order,
                    local_binding_id: None,
                    local_binding: None,
                    local_bindings: Some(local_bindings),
                    record_map_context: None,
                    collection_carry_snapshots,
                    collection_traversal_seen: Some(seen),
                };
                let selected = match select_collection_match_arm(
                    scrutinee,
                    evaluate_typed_expression(scrutinee, &environment),
                    arms,
                ) {
                    Ok(selected) => selected,
                    Err(error) => return result_for_scalar_type(error, &field.r#type),
                };
                let mut branch_bindings = local_bindings.clone();
                if let Some((binding_id, value)) = selected.local_binding {
                    branch_bindings.insert(binding_id, value);
                }
                self.resolve_record_field_with_bindings(
                    &selected.arm.value_id,
                    index,
                    field,
                    state,
                    seen,
                    &branch_bindings,
                    collection_carry_snapshots,
                )
            }
            ValidatedScalarProgramCollectionValue::Literal(members) => {
                if let Some(ValidatedScalarProgramCollectionMember::RecordReference {
                    type_identity,
                    target_value_id,
                    ..
                }) = members.get(index as usize)
                {
                    if !record_type_identity_matches(type_identity, field) {
                        return ScalarEvaluation::Error {
                            r#type: field.r#type.clone(),
                            issue_code: RUNTIME_VALUE_TYPE_MISMATCH.to_owned(),
                            binding_id: None,
                            context: None,
                        };
                    }
                    return self.resolve_record_field_with_bindings(
                        target_value_id,
                        0.0,
                        field,
                        state,
                        seen,
                        local_bindings,
                        collection_carry_snapshots,
                    );
                }
                let Some(ValidatedScalarProgramCollectionMember::Record { fields, .. }) =
                    members.get(index as usize)
                else {
                    return ScalarEvaluation::Error {
                        r#type: field.r#type.clone(),
                        issue_code: "evaluation-collection-index-invalid".to_owned(),
                        binding_id: None,
                        context: None,
                    };
                };
                let Some(member_field) = fields.iter().find(|candidate| {
                    record_field_path_matches(
                        &candidate.record_statement_id,
                        candidate.field_index,
                        candidate.field_path.as_deref(),
                        field,
                    )
                }) else {
                    return ScalarEvaluation::Error {
                        r#type: field.r#type.clone(),
                        issue_code: RUNTIME_VALUE_TYPE_MISMATCH.to_owned(),
                        binding_id: None,
                        context: None,
                    };
                };
                state
                    .actual_reads
                    .read_member(collection_value_id, &member_field.binding_id);
                result_for_declared_type(
                    local_bindings
                        .get(&member_field.binding_id)
                        .cloned()
                        .unwrap_or_else(|| self.resolve(&member_field.binding_id, state)),
                    &field.r#type,
                    &member_field.binding_id,
                )
            }
            _ => ScalarEvaluation::Error {
                r#type: field.r#type.clone(),
                issue_code: "evaluation-collection-index-unavailable".to_owned(),
                binding_id: None,
                context: None,
            },
        }
    }

    fn resolve_collection_presence_with_bindings(
        &self,
        collection_value_id: &str,
        state: &EvaluationState,
        seen: &mut HashSet<String>,
        local_bindings: &HashMap<BindingId, ScalarEvaluation>,
        inherited_snapshots: Option<&Arc<HashMap<String, CollectionCarrySnapshot>>>,
    ) -> Result<Option<bool>, ScalarEvaluation> {
        state.actual_reads.read("binding", collection_value_id);
        let context = self.collection_carry_context(
            collection_value_id,
            local_bindings,
            inherited_snapshots,
            state,
        );
        if let Some(error) = context.error {
            return Err(error);
        }
        let redirected = context.value_id;
        let collection_carry_snapshots = context.collection_carry_snapshots.as_ref();
        let local_bindings = &context.local_bindings;
        if redirected != collection_value_id {
            return self.resolve_collection_presence_with_bindings(
                &redirected,
                state,
                seen,
                local_bindings,
                collection_carry_snapshots,
            );
        }
        let traversal_key =
            Self::collection_traversal_key(collection_value_id, collection_carry_snapshots);
        if !seen.insert(traversal_key) {
            return Ok(None);
        }
        let Some(value) = self
            .program
            .collection_values
            .iter()
            .find(|candidate| candidate.value_id == collection_value_id)
        else {
            return Ok(lookup_geometry_collection_presence(
                state,
                self,
                collection_value_id,
                &mut HashSet::new(),
            ));
        };
        match &value.value {
            ValidatedScalarProgramCollectionValue::LoopMemberRecord { .. } => Err(
                super::super::loop_member_runtime::unavailable(&ScalarType::Number),
            ),
            ValidatedScalarProgramCollectionValue::None => Ok(Some(false)),
            ValidatedScalarProgramCollectionValue::Literal(_) => Ok(Some(true)),
            ValidatedScalarProgramCollectionValue::Range {
                bounds,
                source_order,
            } => evaluate_collection_range(
                bounds,
                &MutationEnvironment {
                    resolver: self,
                    state,
                    source_order: *source_order,
                    local_binding_id: None,
                    local_binding: None,
                    local_bindings: Some(local_bindings),
                    record_map_context: None,
                    collection_carry_snapshots,
                    collection_traversal_seen: Some(seen),
                },
            )
            .map(|_| Some(true)),
            ValidatedScalarProgramCollectionValue::Alias(target)
            | ValidatedScalarProgramCollectionValue::GeometryMapCardinality(target) => self
                .resolve_collection_presence_with_bindings(
                    target,
                    state,
                    seen,
                    local_bindings,
                    collection_carry_snapshots,
                ),
            ValidatedScalarProgramCollectionValue::Map {
                source_value_id, ..
            }
            | ValidatedScalarProgramCollectionValue::RecordMap {
                source_value_id, ..
            }
            | ValidatedScalarProgramCollectionValue::RecordField {
                source_value_id, ..
            } => self.resolve_collection_presence_with_bindings(
                source_value_id,
                state,
                seen,
                local_bindings,
                collection_carry_snapshots,
            ),
            ValidatedScalarProgramCollectionValue::If {
                condition,
                then_value_id,
                else_value_id,
                source_order,
            } => {
                let environment = MutationEnvironment {
                    resolver: self,
                    state,
                    source_order: *source_order,
                    local_binding_id: None,
                    local_binding: None,
                    local_bindings: Some(local_bindings),
                    record_map_context: None,
                    collection_carry_snapshots,
                    collection_traversal_seen: Some(seen),
                };
                match evaluate_typed_expression(condition, &environment) {
                    ScalarEvaluation::Ok {
                        value: ScalarValue::Boolean(value),
                        ..
                    } => self.resolve_collection_presence_with_bindings(
                        if value { then_value_id } else { else_value_id },
                        state,
                        seen,
                        local_bindings,
                        collection_carry_snapshots,
                    ),
                    error @ ScalarEvaluation::Error { .. } => Err(error),
                    _ => Err(ScalarEvaluation::Error {
                        r#type: ScalarType::Boolean,
                        issue_code: RUNTIME_VALUE_TYPE_MISMATCH.to_owned(),
                        binding_id: None,
                        context: None,
                    }),
                }
            }
            ValidatedScalarProgramCollectionValue::Match {
                scrutinee,
                arms,
                source_order,
            } => {
                let environment = MutationEnvironment {
                    resolver: self,
                    state,
                    source_order: *source_order,
                    local_binding_id: None,
                    local_binding: None,
                    local_bindings: Some(local_bindings),
                    record_map_context: None,
                    collection_carry_snapshots,
                    collection_traversal_seen: Some(seen),
                };
                let selected = select_collection_match_arm(
                    scrutinee,
                    evaluate_typed_expression(scrutinee, &environment),
                    arms,
                )?;
                let mut branch_bindings = local_bindings.clone();
                if let Some((binding_id, value)) = selected.local_binding {
                    branch_bindings.insert(binding_id, value);
                }
                self.resolve_collection_presence_with_bindings(
                    &selected.arm.value_id,
                    state,
                    seen,
                    &branch_bindings,
                    collection_carry_snapshots,
                )
            }
            ValidatedScalarProgramCollectionValue::Coalesce {
                left_value_id,
                right_value_id,
                ..
            } => match self.resolve_collection_presence_with_bindings(
                left_value_id,
                state,
                &mut seen.clone(),
                local_bindings,
                collection_carry_snapshots,
            )? {
                Some(true) => Ok(Some(true)),
                Some(false) => self.resolve_collection_presence_with_bindings(
                    right_value_id,
                    state,
                    seen,
                    local_bindings,
                    collection_carry_snapshots,
                ),
                None => Ok(None),
            },
        }
    }

    fn resolve_collection_index(
        &self,
        collection_value_id: &str,
        index: f64,
        element_type: &ScalarType,
        collection_length: Option<f64>,
        _target_source_order: f64,
        state: &EvaluationState,
    ) -> ScalarEvaluation {
        self.resolve_collection_index_with_bindings(
            collection_value_id,
            index,
            element_type,
            collection_length,
            state,
            &HashMap::new(),
            None,
        )
    }

    // Keep the existing collection-index entry point explicit about its runtime context.
    #[allow(clippy::too_many_arguments)]
    fn resolve_collection_index_with_bindings(
        &self,
        collection_value_id: &str,
        index: f64,
        element_type: &ScalarType,
        collection_length: Option<f64>,
        state: &EvaluationState,
        local_bindings: &HashMap<BindingId, ScalarEvaluation>,
        inherited_snapshots: Option<&Arc<HashMap<String, CollectionCarrySnapshot>>>,
    ) -> ScalarEvaluation {
        let mut seen = HashSet::new();
        self.resolve_collection_index_with_seen(
            collection_value_id,
            index,
            element_type,
            collection_length,
            state,
            local_bindings,
            inherited_snapshots,
            &mut seen,
        )
    }

    // The recursive index walk needs the incoming locals, snapshot generation,
    // and shared cycle set together.
    #[allow(clippy::too_many_arguments)]
    fn resolve_collection_index_with_seen(
        &self,
        collection_value_id: &str,
        index: f64,
        element_type: &ScalarType,
        collection_length: Option<f64>,
        state: &EvaluationState,
        local_bindings: &HashMap<BindingId, ScalarEvaluation>,
        inherited_snapshots: Option<&Arc<HashMap<String, CollectionCarrySnapshot>>>,
        seen: &mut HashSet<String>,
    ) -> ScalarEvaluation {
        if !index.is_finite()
            || index.fract() != 0.0
            || index < 0.0
            || collection_length.is_some_and(|length| index >= length)
        {
            return ScalarEvaluation::Error {
                r#type: element_type.clone(),
                issue_code: "evaluation-collection-index-invalid".to_owned(),
                binding_id: None,
                context: None,
            };
        }
        let mut current = collection_value_id.to_owned();
        let mut carried_local_bindings = local_bindings.clone();
        let mut carried_collection_snapshots = inherited_snapshots.cloned();
        let member = loop {
            state.actual_reads.read("binding", &current);
            let context = self.collection_carry_context(
                &current,
                &carried_local_bindings,
                carried_collection_snapshots.as_ref(),
                state,
            );
            if let Some(error) = context.error {
                return result_for_scalar_type(error, element_type);
            }
            let redirected = context.value_id;
            carried_collection_snapshots = context.collection_carry_snapshots;
            if redirected != current {
                current = redirected;
                carried_local_bindings = context.local_bindings;
                continue;
            }
            carried_local_bindings = context.local_bindings;
            let local_bindings = &carried_local_bindings;
            let traversal_key =
                Self::collection_traversal_key(&current, carried_collection_snapshots.as_ref());
            if !seen.insert(traversal_key) {
                return ScalarEvaluation::Error {
                    r#type: element_type.clone(),
                    issue_code: "evaluation-collection-index-unavailable".to_owned(),
                    binding_id: None,
                    context: None,
                };
            }
            let Some(value) = self
                .program
                .collection_values
                .iter()
                .find(|value| value.value_id == current)
            else {
                return ScalarEvaluation::Error {
                    r#type: element_type.clone(),
                    issue_code: "evaluation-collection-index-unavailable".to_owned(),
                    binding_id: None,
                    context: None,
                };
            };
            match &value.value {
                ValidatedScalarProgramCollectionValue::LoopMemberRecord { .. } => {
                    return super::super::loop_member_runtime::unavailable(element_type)
                }
                ValidatedScalarProgramCollectionValue::None => {
                    return ScalarEvaluation::Error {
                        r#type: element_type.clone(),
                        issue_code: "evaluation-collection-index-unavailable".to_owned(),
                        binding_id: None,
                        context: None,
                    };
                }
                ValidatedScalarProgramCollectionValue::Alias(target)
                | ValidatedScalarProgramCollectionValue::GeometryMapCardinality(target) => {
                    current = target.clone()
                }
                ValidatedScalarProgramCollectionValue::Literal(members) => {
                    break members.get(index as usize)
                }
                ValidatedScalarProgramCollectionValue::Range {
                    bounds,
                    source_order,
                } => {
                    return index_collection_range(
                        bounds,
                        &MutationEnvironment {
                            resolver: self,
                            state,
                            source_order: *source_order,
                            local_binding_id: None,
                            local_binding: None,
                            local_bindings: Some(local_bindings),
                            record_map_context: None,
                            collection_carry_snapshots: carried_collection_snapshots.as_ref(),
                            collection_traversal_seen: Some(seen),
                        },
                        index as usize,
                        element_type,
                    );
                }
                ValidatedScalarProgramCollectionValue::Map {
                    source_value_id,
                    source_element_type,
                    result_element_type,
                    binder_id,
                    body,
                    source_order,
                } => {
                    // Source-member resolution is a completed sibling of the map
                    // body. Its traversal path must not poison another member
                    // read of that same incoming snapshot from the body.
                    let source = self.resolve_collection_index_with_seen(
                        source_value_id,
                        index,
                        source_element_type,
                        None,
                        state,
                        local_bindings,
                        carried_collection_snapshots.as_ref(),
                        &mut seen.clone(),
                    );
                    if matches!(source, ScalarEvaluation::Error { .. }) {
                        return source;
                    }
                    let mut map_bindings = local_bindings.clone();
                    map_bindings.insert(binder_id.clone(), source.clone());
                    let environment = MutationEnvironment {
                        resolver: self,
                        state,
                        source_order: *source_order as f64,
                        local_binding_id: None,
                        local_binding: None,
                        local_bindings: Some(&map_bindings),
                        record_map_context: None,
                        collection_carry_snapshots: carried_collection_snapshots.as_ref(),
                        collection_traversal_seen: Some(seen),
                    };
                    let mapped = evaluate_typed_expression(body, &environment);
                    return match mapped {
                        ScalarEvaluation::Ok { r#type, value }
                            if r#type == *result_element_type
                                && scalar_value_matches_type(&r#type, &value) =>
                        {
                            ScalarEvaluation::Ok { r#type, value }
                        }
                        ScalarEvaluation::Ok { .. } => ScalarEvaluation::Error {
                            r#type: result_element_type.clone(),
                            issue_code: RUNTIME_VALUE_TYPE_MISMATCH.to_owned(),
                            binding_id: None,
                            context: None,
                        },
                        error @ ScalarEvaluation::Error { .. } => error,
                    };
                }
                ValidatedScalarProgramCollectionValue::RecordField {
                    source_value_id,
                    field,
                    ..
                } => {
                    return self.resolve_record_field_with_bindings(
                        source_value_id,
                        index,
                        field,
                        state,
                        &mut HashSet::new(),
                        local_bindings,
                        carried_collection_snapshots.as_ref(),
                    );
                }
                ValidatedScalarProgramCollectionValue::RecordMap { .. } => {
                    return ScalarEvaluation::Error {
                        r#type: element_type.clone(),
                        issue_code: "evaluation-collection-index-unavailable".to_owned(),
                        binding_id: None,
                        context: None,
                    };
                }
                ValidatedScalarProgramCollectionValue::If {
                    condition,
                    then_value_id,
                    else_value_id,
                    source_order,
                } => {
                    let environment = MutationEnvironment {
                        resolver: self,
                        state,
                        source_order: *source_order,
                        local_binding_id: None,
                        local_binding: None,
                        local_bindings: Some(local_bindings),
                        record_map_context: None,
                        collection_carry_snapshots: carried_collection_snapshots.as_ref(),
                        collection_traversal_seen: Some(seen),
                    };
                    let condition = evaluate_typed_expression(condition, &environment);
                    let selected = match condition {
                        ScalarEvaluation::Ok {
                            r#type: ScalarType::Boolean,
                            value: ScalarValue::Boolean(value),
                        } => {
                            if value {
                                then_value_id
                            } else {
                                else_value_id
                            }
                        }
                        error @ ScalarEvaluation::Error { .. } => {
                            return result_for_scalar_type(error, element_type);
                        }
                        _ => {
                            return ScalarEvaluation::Error {
                                r#type: element_type.clone(),
                                issue_code: RUNTIME_VALUE_TYPE_MISMATCH.to_owned(),
                                binding_id: None,
                                context: None,
                            };
                        }
                    };
                    return self.resolve_collection_index_with_seen(
                        selected,
                        index,
                        element_type,
                        None,
                        state,
                        local_bindings,
                        carried_collection_snapshots.as_ref(),
                        seen,
                    );
                }
                ValidatedScalarProgramCollectionValue::Match {
                    scrutinee,
                    arms,
                    source_order,
                } => {
                    let environment = MutationEnvironment {
                        resolver: self,
                        state,
                        source_order: *source_order,
                        local_binding_id: None,
                        local_binding: None,
                        local_bindings: Some(local_bindings),
                        record_map_context: None,
                        collection_carry_snapshots: carried_collection_snapshots.as_ref(),
                        collection_traversal_seen: Some(seen),
                    };
                    let selected = match select_collection_match_arm(
                        scrutinee,
                        evaluate_typed_expression(scrutinee, &environment),
                        arms,
                    ) {
                        Ok(selected) => selected,
                        Err(error) => return result_for_scalar_type(error, element_type),
                    };
                    let mut branch_bindings = local_bindings.clone();
                    if let Some((binding_id, value)) = selected.local_binding {
                        branch_bindings.insert(binding_id, value);
                    }
                    return self.resolve_collection_index_with_seen(
                        &selected.arm.value_id,
                        index,
                        element_type,
                        None,
                        state,
                        &branch_bindings,
                        carried_collection_snapshots.as_ref(),
                        seen,
                    );
                }
                ValidatedScalarProgramCollectionValue::Coalesce {
                    left_value_id,
                    right_value_id,
                    ..
                } => {
                    let left_present = match self.resolve_collection_presence_with_bindings(
                        left_value_id,
                        state,
                        &mut seen.clone(),
                        local_bindings,
                        carried_collection_snapshots.as_ref(),
                    ) {
                        Ok(present) => present,
                        Err(error) => return result_for_scalar_type(error, element_type),
                    };
                    let selected = match left_present {
                        Some(true) => left_value_id,
                        Some(false) => right_value_id,
                        None => {
                            return ScalarEvaluation::Error {
                                r#type: element_type.clone(),
                                issue_code: "evaluation-collection-index-unavailable".to_owned(),
                                binding_id: None,
                                context: None,
                            };
                        }
                    };
                    return self.resolve_collection_index_with_seen(
                        selected,
                        index,
                        element_type,
                        None,
                        state,
                        local_bindings,
                        carried_collection_snapshots.as_ref(),
                        seen,
                    );
                }
            }
        };
        let Some(member) = member else {
            return ScalarEvaluation::Error {
                r#type: element_type.clone(),
                issue_code: "evaluation-collection-index-invalid".to_owned(),
                binding_id: None,
                context: None,
            };
        };
        let result = match member {
            ValidatedScalarProgramCollectionMember::Literal { r#type, value } => {
                ScalarEvaluation::Ok {
                    r#type: r#type.clone(),
                    value: value.clone(),
                }
            }
            ValidatedScalarProgramCollectionMember::Binding { r#type, binding_id } => {
                if r#type != element_type {
                    return ScalarEvaluation::Error {
                        r#type: element_type.clone(),
                        issue_code: RUNTIME_VALUE_TYPE_MISMATCH.to_owned(),
                        binding_id: None,
                        context: None,
                    };
                }
                state
                    .actual_reads
                    .read_member(collection_value_id, binding_id);
                carried_local_bindings
                    .get(binding_id)
                    .cloned()
                    .unwrap_or_else(|| self.resolve(binding_id, state))
            }
            ValidatedScalarProgramCollectionMember::Record { .. }
            | ValidatedScalarProgramCollectionMember::RecordReference { .. } => {
                return ScalarEvaluation::Error {
                    r#type: element_type.clone(),
                    issue_code: "evaluation-collection-index-unavailable".to_owned(),
                    binding_id: None,
                    context: None,
                };
            }
        };
        match result {
            ScalarEvaluation::Ok {
                r#type: result_type,
                value,
            } if result_type == *element_type
                && scalar_value_matches_type(&result_type, &value) =>
            {
                ScalarEvaluation::Ok {
                    r#type: result_type,
                    value,
                }
            }
            ScalarEvaluation::Ok { .. } => ScalarEvaluation::Error {
                r#type: element_type.clone(),
                issue_code: RUNTIME_VALUE_TYPE_MISMATCH.to_owned(),
                binding_id: None,
                context: None,
            },
            error @ ScalarEvaluation::Error { .. } => error,
        }
    }

    fn resolve_collection_length(
        &self,
        collection_value_id: &str,
        state: &EvaluationState,
        seen: &mut HashSet<String>,
    ) -> Option<f64> {
        self.resolve_collection_length_with_bindings(
            collection_value_id,
            state,
            seen,
            &HashMap::new(),
            None,
        )
        .ok()
        .flatten()
    }

    fn select_record_iteration_source_with_bindings(
        &self,
        id: &str,
        state: &EvaluationState,
        bindings: &HashMap<BindingId, ScalarEvaluation>,
    ) -> Option<CollectionCarrySnapshot> {
        // None is a genuine absent collection, whereas an error or missing
        // source cannot select the coalesce fallback.
        fn visit(
            resolver: &ScalarMutationResolver<'_>,
            id: &str,
            state: &EvaluationState,
            bindings: &HashMap<BindingId, ScalarEvaluation>,
            snapshots: Option<&Arc<HashMap<String, CollectionCarrySnapshot>>>,
            seen: &mut HashSet<String>,
        ) -> Option<(bool, CollectionCarrySnapshot)> {
            state.actual_reads.read("binding", id);
            let context = resolver.collection_carry_context(id, bindings, snapshots, state);
            if context.error.is_some() {
                return None;
            }
            let key = ScalarMutationResolver::collection_traversal_key(
                &context.value_id,
                context.collection_carry_snapshots.as_ref(),
            );
            if !seen.insert(key.clone()) {
                return None;
            }
            let result = (|| {
                let node = resolver
                    .program
                    .collection_values
                    .iter()
                    .find(|node| node.value_id == context.value_id)?;
                let locals = &context.local_bindings;
                let inherited = context.collection_carry_snapshots.as_ref();
                let evaluate = |expr, order| {
                    evaluate_typed_expression(
                        expr,
                        &MutationEnvironment {
                            resolver,
                            state,
                            source_order: order,
                            local_binding_id: None,
                            local_binding: None,
                            local_bindings: Some(locals),
                            record_map_context: None,
                            collection_carry_snapshots: inherited,
                            collection_traversal_seen: None,
                        },
                    )
                };
                match &node.value {
                    ValidatedScalarProgramCollectionValue::Literal(_) => {
                        Some((true, context.clone()))
                    }
                    ValidatedScalarProgramCollectionValue::None => Some((false, context.clone())),
                    ValidatedScalarProgramCollectionValue::Alias(target) => {
                        visit(resolver, target, state, locals, inherited, seen)
                    }
                    ValidatedScalarProgramCollectionValue::If {
                        condition,
                        then_value_id,
                        else_value_id,
                        source_order,
                    } => {
                        if let ScalarEvaluation::Ok {
                            r#type: ScalarType::Boolean,
                            value: ScalarValue::Boolean(branch),
                        } = evaluate(condition, *source_order)
                        {
                            visit(
                                resolver,
                                if branch { then_value_id } else { else_value_id },
                                state,
                                locals,
                                inherited,
                                seen,
                            )
                        } else {
                            None
                        }
                    }
                    ValidatedScalarProgramCollectionValue::Match {
                        scrutinee,
                        arms,
                        source_order,
                    } => {
                        let selected = select_collection_match_arm(
                            scrutinee,
                            evaluate(scrutinee, *source_order),
                            arms,
                        )
                        .ok()?;
                        let mut captured = locals.clone();
                        if let Some((id, value)) = selected.local_binding {
                            captured.insert(id, value);
                        }
                        visit(
                            resolver,
                            &selected.arm.value_id,
                            state,
                            &captured,
                            inherited,
                            seen,
                        )
                    }
                    ValidatedScalarProgramCollectionValue::Coalesce {
                        left_value_id,
                        right_value_id,
                        ..
                    } => {
                        let left = visit(resolver, left_value_id, state, locals, inherited, seen)?;
                        if left.0 {
                            Some(left)
                        } else {
                            visit(resolver, right_value_id, state, locals, inherited, seen)
                        }
                    }
                    _ => None,
                }
            })();
            seen.remove(&key);
            result
        }
        let (present, selected) = visit(self, id, state, bindings, None, &mut HashSet::new())?;
        present.then_some(selected)
    }

    fn resolve_collection_length_with_bindings(
        &self,
        collection_value_id: &str,
        state: &EvaluationState,
        seen: &mut HashSet<String>,
        local_bindings: &HashMap<BindingId, ScalarEvaluation>,
        inherited_snapshots: Option<&Arc<HashMap<String, CollectionCarrySnapshot>>>,
    ) -> Result<Option<f64>, ScalarEvaluation> {
        state.actual_reads.read("binding", collection_value_id);
        let context = self.collection_carry_context(
            collection_value_id,
            local_bindings,
            inherited_snapshots,
            state,
        );
        if let Some(error) = context.error {
            return Err(error);
        }
        let redirected = context.value_id;
        let collection_carry_snapshots = context.collection_carry_snapshots.as_ref();
        let local_bindings = &context.local_bindings;
        if redirected != collection_value_id {
            return self.resolve_collection_length_with_bindings(
                &redirected,
                state,
                seen,
                local_bindings,
                collection_carry_snapshots,
            );
        }
        let Some(value) = self
            .program
            .collection_values
            .iter()
            .find(|candidate| candidate.value_id == collection_value_id)
        else {
            return Ok(lookup_geometry_collection_length(
                state,
                self,
                collection_value_id,
                seen,
            ));
        };
        let traversal_key =
            Self::collection_traversal_key(collection_value_id, collection_carry_snapshots);
        if !seen.insert(traversal_key.clone()) {
            return Ok(None);
        }
        let result = match &value.value {
            ValidatedScalarProgramCollectionValue::LoopMemberRecord { .. } => Err(
                super::super::loop_member_runtime::unavailable(&ScalarType::Number),
            ),
            ValidatedScalarProgramCollectionValue::None => Ok(None),
            ValidatedScalarProgramCollectionValue::Alias(target)
            | ValidatedScalarProgramCollectionValue::GeometryMapCardinality(target) => self
                .resolve_collection_length_with_bindings(
                    target,
                    state,
                    seen,
                    local_bindings,
                    collection_carry_snapshots,
                ),
            ValidatedScalarProgramCollectionValue::Literal(members) => {
                Ok(Some(members.len() as f64))
            }
            ValidatedScalarProgramCollectionValue::Range {
                bounds,
                source_order,
            } => evaluate_collection_range(
                bounds,
                &MutationEnvironment {
                    resolver: self,
                    state,
                    source_order: *source_order,
                    local_binding_id: None,
                    local_binding: None,
                    local_bindings: Some(local_bindings),
                    record_map_context: None,
                    collection_carry_snapshots,
                    collection_traversal_seen: Some(seen),
                },
            )
            .map(|values| Some(values.len() as f64)),
            ValidatedScalarProgramCollectionValue::Map {
                source_value_id, ..
            } => self.resolve_collection_length_with_bindings(
                source_value_id,
                state,
                seen,
                local_bindings,
                collection_carry_snapshots,
            ),
            ValidatedScalarProgramCollectionValue::RecordMap {
                source_value_id, ..
            }
            | ValidatedScalarProgramCollectionValue::RecordField {
                source_value_id, ..
            } => self.resolve_collection_length_with_bindings(
                source_value_id,
                state,
                seen,
                local_bindings,
                collection_carry_snapshots,
            ),
            ValidatedScalarProgramCollectionValue::If {
                condition,
                then_value_id,
                else_value_id,
                source_order,
            } => {
                let environment = MutationEnvironment {
                    resolver: self,
                    state,
                    source_order: *source_order,
                    local_binding_id: None,
                    local_binding: None,
                    local_bindings: Some(local_bindings),
                    record_map_context: None,
                    collection_carry_snapshots,
                    collection_traversal_seen: Some(seen),
                };
                match evaluate_typed_expression(condition, &environment) {
                    ScalarEvaluation::Ok {
                        r#type: ScalarType::Boolean,
                        value: ScalarValue::Boolean(selected),
                    } => self.resolve_collection_length_with_bindings(
                        if selected {
                            then_value_id
                        } else {
                            else_value_id
                        },
                        state,
                        seen,
                        local_bindings,
                        collection_carry_snapshots,
                    ),
                    error @ ScalarEvaluation::Error { .. } => Err(error),
                    _ => Err(ScalarEvaluation::Error {
                        r#type: ScalarType::Boolean,
                        issue_code: RUNTIME_VALUE_TYPE_MISMATCH.to_owned(),
                        binding_id: None,
                        context: None,
                    }),
                }
            }
            ValidatedScalarProgramCollectionValue::Match {
                scrutinee,
                arms,
                source_order,
            } => {
                let environment = MutationEnvironment {
                    resolver: self,
                    state,
                    source_order: *source_order,
                    local_binding_id: None,
                    local_binding: None,
                    local_bindings: Some(local_bindings),
                    record_map_context: None,
                    collection_carry_snapshots,
                    collection_traversal_seen: Some(seen),
                };
                let selected = select_collection_match_arm(
                    scrutinee,
                    evaluate_typed_expression(scrutinee, &environment),
                    arms,
                )
                .map_err(|error| result_for_scalar_type(error, &ScalarType::Number))?;
                let mut branch_bindings = local_bindings.clone();
                if let Some((binding_id, value)) = selected.local_binding {
                    branch_bindings.insert(binding_id, value);
                }
                self.resolve_collection_length_with_bindings(
                    &selected.arm.value_id,
                    state,
                    seen,
                    &branch_bindings,
                    collection_carry_snapshots,
                )
            }
            ValidatedScalarProgramCollectionValue::Coalesce {
                left_value_id,
                right_value_id,
                ..
            } => {
                let left_present = self.resolve_collection_presence_with_bindings(
                    left_value_id,
                    state,
                    &mut seen.clone(),
                    local_bindings,
                    collection_carry_snapshots,
                )?;
                match left_present {
                    Some(true) => self.resolve_collection_length_with_bindings(
                        left_value_id,
                        state,
                        seen,
                        local_bindings,
                        collection_carry_snapshots,
                    ),
                    Some(false) => self.resolve_collection_length_with_bindings(
                        right_value_id,
                        state,
                        seen,
                        local_bindings,
                        collection_carry_snapshots,
                    ),
                    None => Ok(None),
                }
            }
        };
        seen.remove(&traversal_key);
        result
    }
}
struct MutationEnvironment<'a, 'b, 'c> {
    resolver: &'a ScalarMutationResolver<'a>,
    state: &'b EvaluationState,
    source_order: f64,
    local_binding_id: Option<&'c str>,
    local_binding: Option<&'c ScalarEvaluation>,
    local_bindings: Option<&'c HashMap<BindingId, ScalarEvaluation>>,
    record_map_context: Option<&'c ScalarRecordMapBinderContext>,
    collection_carry_snapshots: Option<&'c Arc<HashMap<String, CollectionCarrySnapshot>>>,
    collection_traversal_seen: Option<&'c HashSet<String>>,
}
impl ScalarEvaluationEnvironment for MutationEnvironment<'_, '_, '_> {
    fn lookup_loop_member(
        &self,
        target: &crate::evaluation::loop_member_runtime::LoopMemberRuntimeTarget,
        projection: &crate::evaluation::loop_member_runtime::LoopMemberProjection,
        ordinal: Option<usize>,
        r#type: &ScalarType,
    ) -> ScalarEvaluation {
        crate::evaluation::loop_member_runtime::lookup_scalar(
            self.state,
            self.resolver,
            target,
            projection,
            ordinal,
            r#type,
        )
    }

    fn has_deferred_binding(&self) -> bool {
        self.resolver.has_geometry_materialization_demand()
    }
    fn defer_geometry_materialization(
        &self,
        demand: super::geometry_builtin_runtime::GeometryMaterializationDemand,
    ) {
        self.resolver.defer_geometry_materialization(demand);
    }

    fn lookup_binding(&self, binding_id: &str) -> ScalarEvaluation {
        self.state.actual_reads.read("binding", binding_id);
        if let Some(context) = self.record_map_context {
            if let Some(binder_field) = context
                .binder_fields
                .iter()
                .find(|field| field.binding_id == binding_id)
            {
                let field = ValidatedScalarProgramRecordFieldIdentity {
                    record_statement_id: binder_field.record_statement_id.clone(),
                    field_index: binder_field.field_index,
                    r#type: binder_field.r#type.clone(),
                    field_path: binder_field.field_path.clone(),
                };
                let mut seen = context.seen.clone();
                let empty_bindings = HashMap::new();
                return self.resolver.resolve_record_field_with_bindings(
                    &context.source_value_id,
                    context.index,
                    &field,
                    self.state,
                    &mut seen,
                    self.local_bindings.unwrap_or(&empty_bindings),
                    self.collection_carry_snapshots,
                );
            }
        }
        if let Some(local_bindings) = self.local_bindings {
            if let Some(value) = local_bindings.get(binding_id) {
                return value.clone();
            }
        }
        if self.local_binding_id == Some(binding_id) {
            if let Some(value) = self.local_binding {
                return value.clone();
            }
        }
        if let Some(value) = self
            .state
            .geometry_match_scalar_bindings
            .borrow()
            .get(binding_id)
        {
            return value.clone();
        }
        self.resolver.resolve(binding_id, self.state)
    }
    fn lookup_geometry_property(
        &self,
        element_id: &str,
        property: &str,
        target_source_order: f64,
        property_type: &ScalarType,
    ) -> ScalarEvaluation {
        lookup_geometry_property(
            self.state,
            element_id,
            property,
            target_source_order,
            Some(self.source_order),
            property_type,
        )
    }

    fn lookup_geometry_property_at_stage(
        &self,
        element_id: &str,
        stage_path: Option<&[String]>,
        property: &str,
        _target_source_order: f64,
        property_type: &ScalarType,
    ) -> ScalarEvaluation {
        lookup_geometry_property_with_resolver(
            self.state,
            Some(self.resolver),
            element_id,
            stage_path,
            property,
            property_type,
        )
    }

    fn lookup_geometry_value_property(
        &self,
        occurrence: &super::super::types::GeometryValueOccurrence,
        point_key: Option<&str>,
        property: &str,
        target_source_order: f64,
        property_type: &ScalarType,
    ) -> ScalarEvaluation {
        lookup_geometry_value_property(
            self.state,
            Some(self.resolver),
            occurrence,
            point_key,
            property,
            target_source_order,
            Some(self.source_order),
            property_type,
        )
    }

    fn lookup_geometry_value_binder_property(
        &self,
        binder_id: &str,
        point_key: Option<&str>,
        property: &str,
        target_source_order: f64,
        property_type: &ScalarType,
    ) -> ScalarEvaluation {
        lookup_geometry_value_binder_property(
            self.state,
            Some(self.resolver),
            binder_id,
            point_key,
            property,
            target_source_order,
            Some(self.source_order),
            property_type,
        )
    }

    fn lookup_for_group_geometry_property(
        &self,
        template_element_id: &str,
        index: Option<&super::types::TypedScalarExpression>,
        point_key: Option<&str>,
        stage_path: Option<&[String]>,
        property: &str,
        target_source_order: f64,
        property_type: &ScalarType,
    ) -> ScalarEvaluation {
        lookup_for_group_geometry_property(
            self.state,
            self.resolver,
            ForGroupGeometryPropertyRequest {
                current_element_ids: None,
                template_element_id,
                index,
                point_key,
                stage_path,
                property,
                target_source_order,
                current_source_order: Some(self.source_order),
                property_type,
            },
        )
    }

    fn lookup_for_group_geometry_property_observed<'node>(
        &self,
        template_element_id: &str,
        index: &'node super::types::TypedScalarExpression,
        point_key: Option<&str>,
        stage_path: Option<&[String]>,
        property: &str,
        target_source_order: f64,
        property_type: &ScalarType,
        observer: &mut super::expression_evaluator::ExpressionObserver<'node, '_>,
    ) -> ScalarEvaluation {
        crate::evaluation::scalar_expression_runtime::lookup_for_group_geometry_property_observed(
            self.state,
            self.resolver,
            ForGroupGeometryPropertyRequest {
                current_element_ids: None,
                template_element_id,
                index: Some(index),
                point_key,
                stage_path,
                property,
                target_source_order,
                current_source_order: Some(self.source_order),
                property_type,
            },
            Some(observer),
        )
    }

    fn lookup_geometry_builtin_target(
        &self,
        target: &super::types::ScalarExpressionResolvedGeometryTarget,
    ) -> Result<
        super::geometry_builtin_runtime::GeometryBuiltinRuntimeTarget,
        super::geometry_builtin_runtime::GeometryBuiltinRuntimeError,
    > {
        resolve_for_group_geometry_builtin_target(
            self.state,
            self.resolver,
            self.source_order,
            target,
        )
    }

    fn lookup_geometry_builtin_target_observed<'node>(
        &self,
        target: &super::types::ScalarExpressionResolvedGeometryTarget,
        index: &'node super::types::TypedScalarExpression,
        observe: &mut super::expression_evaluator::ExpressionObserver<'node, '_>,
    ) -> Result<
        super::geometry_builtin_runtime::GeometryBuiltinRuntimeTarget,
        super::geometry_builtin_runtime::GeometryBuiltinRuntimeError,
    > {
        crate::evaluation::scalar_expression_runtime::resolve_for_group_geometry_builtin_target_observed(
            self.state, self.resolver, self.source_order, target, index, observe)
    }

    fn lookup_geometry_collection_endpoint_target(
        &self,
        endpoint: &super::types::TypedBuiltinArgument,
        index: f64,
    ) -> Result<
        super::geometry_builtin_runtime::GeometryBuiltinRuntimeTarget,
        super::geometry_builtin_runtime::GeometryBuiltinRuntimeError,
    > {
        resolve_geometry_collection_endpoint_target(
            self.state,
            self.resolver,
            endpoint,
            index,
            Some(self.source_order),
            None,
        )
    }

    fn lookup_collection_index(
        &self,
        collection_value_id: &str,
        index: f64,
        element_type: &ScalarType,
        collection_length: Option<f64>,
        target_source_order: f64,
    ) -> ScalarEvaluation {
        let has_carry_snapshot = self.resolver.collection_value_has_carry_snapshot(
            collection_value_id,
            self.collection_carry_snapshots,
        );
        // Keep the source-order fence unless a statement-for carry snapshot
        // proves that this value has already escaped its owner.
        if target_source_order >= self.source_order && !has_carry_snapshot {
            return ScalarEvaluation::Error {
                r#type: element_type.clone(),
                issue_code: "evaluation-collection-index-unavailable".to_owned(),
                binding_id: None,
                context: None,
            };
        }
        let empty_bindings = HashMap::new();
        let mut seen = self.collection_traversal_seen.cloned().unwrap_or_default();
        self.resolver.resolve_collection_index_with_seen(
            collection_value_id,
            index,
            element_type,
            collection_length,
            self.state,
            self.local_bindings.unwrap_or(&empty_bindings),
            self.collection_carry_snapshots,
            &mut seen,
        )
    }

    fn lookup_geometry_endpoint_collection_index(
        &self,
        collection_value_id: &str,
        index: f64,
        element_type: &ScalarType,
        collection_length: Option<f64>,
        _target_source_order: f64,
    ) -> ScalarEvaluation {
        // The compiler has already authorized this numeric expression as the
        // selector for a dynamic geometry endpoint. Resolve it through the
        // canonical immutable collection graph; only an actually unresolved
        // binding is reported as an unavailable collection index.
        let empty_bindings = HashMap::new();
        let mut seen = self.collection_traversal_seen.cloned().unwrap_or_default();
        let resolved = self.resolver.resolve_collection_index_with_seen(
            collection_value_id,
            index,
            element_type,
            collection_length,
            self.state,
            self.local_bindings.unwrap_or(&empty_bindings),
            self.collection_carry_snapshots,
            &mut seen,
        );
        if matches!(
            &resolved,
            ScalarEvaluation::Error { issue_code, .. } if issue_code == BINDING_UNAVAILABLE
        ) {
            return ScalarEvaluation::Error {
                r#type: element_type.clone(),
                issue_code: "evaluation-collection-index-unavailable".to_owned(),
                binding_id: None,
                context: None,
            };
        }
        resolved
    }

    fn lookup_collection_length(&self, collection_value_id: &str) -> Option<f64> {
        let empty_bindings = HashMap::new();
        let mut seen = self.collection_traversal_seen.cloned().unwrap_or_default();
        self.resolver
            .resolve_collection_length_with_bindings(
                collection_value_id,
                self.state,
                &mut seen,
                self.local_bindings.unwrap_or(&empty_bindings),
                self.collection_carry_snapshots,
            )
            .ok()
            .flatten()
    }

    fn lookup_collection_length_evaluation(
        &self,
        collection_value_id: &str,
    ) -> Result<Option<f64>, ScalarEvaluation> {
        let empty_bindings = HashMap::new();
        let mut seen = self.collection_traversal_seen.cloned().unwrap_or_default();
        self.resolver.resolve_collection_length_with_bindings(
            collection_value_id,
            self.state,
            &mut seen,
            self.local_bindings.unwrap_or(&empty_bindings),
            self.collection_carry_snapshots,
        )
    }

    fn lookup_optional_member_in_frame(
        &self,
        target: &ScalarExpressionResolvedOptionalMemberTarget,
        r#type: &ScalarType,
        captures: &[(String, ScalarEvaluation)],
    ) -> ScalarEvaluation {
        if matches!(
            target,
            ScalarExpressionResolvedOptionalMemberTarget::GeometryPresence { .. }
        ) {
            return crate::evaluation::scalar_expression_runtime::lookup_optional_geometry_property_with_captures(
                self.state,self.resolver,target,r#type,Some(self.source_order),captures);
        }
        self.lookup_optional_member(target, r#type)
    }
    fn lookup_optional_member(
        &self,
        target: &ScalarExpressionResolvedOptionalMemberTarget,
        r#type: &ScalarType,
    ) -> ScalarEvaluation {
        match target {
            ScalarExpressionResolvedOptionalMemberTarget::CollectionLength {
                target_source_order,
                ..
            }
            | ScalarExpressionResolvedOptionalMemberTarget::RecordField {
                target_source_order,
                ..
            } => {
                if *target_source_order > self.source_order {
                    return ScalarEvaluation::Error {
                        r#type: r#type.clone(),
                        issue_code: "evaluation-collection-index-unavailable".to_owned(),
                        binding_id: None,
                        context: None,
                    };
                }
                let empty_bindings = HashMap::new();
                let traversal_seen = self.collection_traversal_seen.cloned().unwrap_or_default();
                self.resolver
                    .resolve_optional_collection_member_with_bindings(
                        target,
                        r#type,
                        self.state,
                        self.local_bindings.unwrap_or(&empty_bindings),
                        self.collection_carry_snapshots,
                        Some(&traversal_seen),
                    )
            }
            ScalarExpressionResolvedOptionalMemberTarget::GeometryPresence { .. }
            | ScalarExpressionResolvedOptionalMemberTarget::GeometryProperty { .. } => {
                lookup_optional_geometry_property(
                    self.state,
                    self.resolver,
                    target,
                    r#type,
                    Some(self.source_order),
                )
            }
        }
    }
}

impl ScalarMutationResolver<'_> {
    fn resolve_optional_collection_member_with_bindings(
        &self,
        target: &ScalarExpressionResolvedOptionalMemberTarget,
        r#type: &ScalarType,
        state: &EvaluationState,
        local_bindings: &HashMap<BindingId, ScalarEvaluation>,
        collection_carry_snapshots: Option<&Arc<HashMap<String, CollectionCarrySnapshot>>>,
        traversal_seen: Option<&HashSet<String>>,
    ) -> ScalarEvaluation {
        let none = || ScalarEvaluation::Ok {
            r#type: r#type.clone(),
            value: ScalarValue::None,
        };
        match target {
            ScalarExpressionResolvedOptionalMemberTarget::CollectionLength {
                collection_value_id,
                ..
            } => {
                let mut seen = traversal_seen.cloned().unwrap_or_default();
                match self.resolve_collection_presence_with_bindings(
                    collection_value_id,
                    state,
                    &mut seen,
                    local_bindings,
                    collection_carry_snapshots,
                ) {
                    Ok(Some(false)) => none(),
                    Ok(Some(true)) => {
                        let mut seen = traversal_seen.cloned().unwrap_or_default();
                        match self.resolve_collection_length_with_bindings(
                            collection_value_id,
                            state,
                            &mut seen,
                            local_bindings,
                            collection_carry_snapshots,
                        ) {
                            Ok(Some(length)) => ScalarEvaluation::Ok {
                                r#type: r#type.clone(),
                                value: ScalarValue::Number(length),
                            },
                            Ok(None) => ScalarEvaluation::Error {
                                r#type: r#type.clone(),
                                issue_code: "evaluation-collection-property-unavailable".to_owned(),
                                binding_id: None,
                                context: None,
                            },
                            Err(error) => result_for_scalar_type(error, r#type),
                        }
                    }
                    Ok(None) => ScalarEvaluation::Error {
                        r#type: r#type.clone(),
                        issue_code: "evaluation-collection-property-unavailable".to_owned(),
                        binding_id: None,
                        context: None,
                    },
                    Err(error) => result_for_scalar_type(error, r#type),
                }
            }
            ScalarExpressionResolvedOptionalMemberTarget::RecordField {
                collection_value_id,
                collection_length: _,
                field,
                ..
            } => {
                let mut seen = traversal_seen.cloned().unwrap_or_default();
                match self.resolve_collection_presence_with_bindings(
                    collection_value_id,
                    state,
                    &mut seen,
                    local_bindings,
                    collection_carry_snapshots,
                ) {
                    Ok(Some(false)) => none(),
                    Ok(Some(true)) => {
                        let field = ValidatedScalarProgramRecordFieldIdentity {
                        record_statement_id: field.record_statement_id.clone(),
                        field_index: field.field_index,
                        r#type: field.r#type.clone(),
                        field_path: (!field.field_path.is_empty()).then(|| {
                            field
                                .field_path
                                .iter()
                                .map(|(statement_id, field_index)| {
                                    super::program_payload::ValidatedScalarProgramRecordFieldPathEntry {
                                        record_statement_id: statement_id.clone(),
                                        field_index: *field_index,
                                    }
                                })
                                .collect()
                        }),
                    };
                        let mut seen = traversal_seen.cloned().unwrap_or_default();
                        match self.resolve_record_field_with_bindings(
                            collection_value_id,
                            0.0,
                            &field,
                            state,
                            &mut seen,
                            local_bindings,
                            collection_carry_snapshots,
                        ) {
                            ScalarEvaluation::Ok { value, .. }
                                if scalar_value_matches_type(r#type, &value) =>
                            {
                                ScalarEvaluation::Ok {
                                    r#type: r#type.clone(),
                                    value,
                                }
                            }
                            ScalarEvaluation::Ok { .. } => ScalarEvaluation::Error {
                                r#type: r#type.clone(),
                                issue_code: RUNTIME_VALUE_TYPE_MISMATCH.to_owned(),
                                binding_id: None,
                                context: None,
                            },
                            ScalarEvaluation::Error { issue_code, .. } => ScalarEvaluation::Error {
                                r#type: r#type.clone(),
                                issue_code,
                                binding_id: None,
                                context: None,
                            },
                        }
                    }
                    Ok(None) => ScalarEvaluation::Error {
                        r#type: r#type.clone(),
                        issue_code: "evaluation-collection-index-unavailable".to_owned(),
                        binding_id: None,
                        context: None,
                    },
                    Err(error) => result_for_scalar_type(error, r#type),
                }
            }
            ScalarExpressionResolvedOptionalMemberTarget::GeometryPresence { .. }
            | ScalarExpressionResolvedOptionalMemberTarget::GeometryProperty { .. } => {
                ScalarEvaluation::Error {
                    r#type: r#type.clone(),
                    issue_code: "evaluation-optional-member-unavailable".to_owned(),
                    binding_id: None,
                    context: None,
                }
            }
        }
    }
}

#[cfg(test)]
#[path = "mutation_tests.rs"]
mod tests;
struct SelectedStaticExportResolver<'a, 'program> {
    base: &'a ScalarMutationResolver<'program>,
    bindings: &'a HashMap<BindingId, ScalarEvaluation>,
}
impl ScalarDocumentBindingResolver for SelectedStaticExportResolver<'_, '_> {
    fn capture_loop_member_record(&self, owner: &str) -> Option<CollectionCarrySnapshot> {
        self.base.captured_loop_member_record(owner)
    }
    fn resolve_loop_member_record_field(
        &self,
        snapshot: &CollectionCarrySnapshot,
        path: &[(String, usize)],
        r#type: &ScalarType,
        state: &EvaluationState,
    ) -> ScalarEvaluation {
        self.base
            .captured_loop_member_record_field(snapshot, path, r#type, state)
    }

    fn resolve_binding(&self, binding_id: &str, state: &EvaluationState) -> ScalarEvaluation {
        self.bindings
            .get(binding_id)
            .cloned()
            .unwrap_or_else(|| self.base.resolve(binding_id, state))
    }
    fn resolve_collection_index(
        &self,
        id: &str,
        index: f64,
        element_type: &ScalarType,
        length: Option<f64>,
        _order: f64,
        state: &EvaluationState,
    ) -> ScalarEvaluation {
        self.base.resolve_collection_index_with_bindings(
            id,
            index,
            element_type,
            length,
            state,
            self.bindings,
            None,
        )
    }
    fn resolve_collection_length(
        &self,
        id: &str,
        state: &EvaluationState,
        seen: &mut HashSet<String>,
    ) -> Option<f64> {
        self.base
            .resolve_collection_length_with_bindings(id, state, seen, self.bindings, None)
            .ok()
            .flatten()
    }
    fn resolve_collection_length_evaluation(
        &self,
        id: &str,
        state: &EvaluationState,
        seen: &mut HashSet<String>,
    ) -> Result<Option<f64>, ScalarEvaluation> {
        self.base
            .resolve_collection_length_with_bindings(id, state, seen, self.bindings, None)
    }
    fn resolve_optional_collection_member(
        &self,
        target: &ScalarExpressionResolvedOptionalMemberTarget,
        ty: &ScalarType,
        state: &EvaluationState,
    ) -> ScalarEvaluation {
        self.base.resolve_optional_collection_member_with_bindings(
            target,
            ty,
            state,
            self.bindings,
            None,
            None,
        )
    }
}
impl ScalarDocumentBindingResolver for ScalarMutationResolver<'_> {
    fn loop_member_binder_matches(&self, owner: &str, binder: &str) -> bool {
        self.for_group_iteration_binding_id(owner).map_or_else(
            || binder == format!("binding:iteration:{owner}"),
            |actual| actual == binder,
        )
    }

    fn capture_loop_member_record(&self, owner: &str) -> Option<CollectionCarrySnapshot> {
        self.captured_loop_member_record(owner)
    }
    fn resolve_loop_member_record_field(
        &self,
        snapshot: &CollectionCarrySnapshot,
        path: &[(String, usize)],
        r#type: &ScalarType,
        state: &EvaluationState,
    ) -> ScalarEvaluation {
        self.captured_loop_member_record_field(snapshot, path, r#type, state)
    }

    fn select_record_iteration_source(
        &self,
        id: &str,
        state: &EvaluationState,
        bindings: &HashMap<BindingId, ScalarEvaluation>,
    ) -> Option<CollectionCarrySnapshot> {
        self.select_record_iteration_source_with_bindings(id, state, bindings)
    }

    fn selected_static_export_resolver<'a>(
        &'a self,
        bindings: &'a HashMap<BindingId, ScalarEvaluation>,
    ) -> Option<Box<dyn ScalarDocumentBindingResolver + 'a>> {
        Some(Box::new(SelectedStaticExportResolver {
            base: self,
            bindings,
        }))
    }

    fn peek_binding(&self, binding_id: &str) -> Option<ScalarEvaluation> {
        self.current.get(binding_id).cloned()
    }
    fn resolve_generic_record_fields(
        &self,
        owner: &str,
        index: f64,
        state: &EvaluationState,
    ) -> Vec<(BindingId, ScalarEvaluation)> {
        self.resolve_generic_record_fields_with_bindings(owner, index, state, &HashMap::new())
    }
    fn defer_geometry_materialization(
        &self,
        demand: super::geometry_builtin_runtime::GeometryMaterializationDemand,
    ) {
        self.geometry_requests.request(demand);
    }
    fn has_geometry_materialization_demand(&self) -> bool {
        self.geometry_requests.is_pending()
    }
    fn take_geometry_materialization_demand(
        &self,
    ) -> Option<super::geometry_builtin_runtime::GeometryMaterializationDemand> {
        self.geometry_requests.take()
    }

    fn refresh_geometry_materialization_occurrence(
        &self,
        occurrence: &crate::evaluation::types::GeometryValueOccurrence,
    ) {
        self.geometry_requests.refresh_frame_occurrence(occurrence);
    }

    fn resolve_binding(&self, binding_id: &str, state: &EvaluationState) -> ScalarEvaluation {
        self.resolve(binding_id, state)
    }

    fn resolve_collection_index(
        &self,
        collection_value_id: &str,
        index: f64,
        element_type: &ScalarType,
        collection_length: Option<f64>,
        target_source_order: f64,
        state: &EvaluationState,
    ) -> ScalarEvaluation {
        self.resolve_collection_index(
            collection_value_id,
            index,
            element_type,
            collection_length,
            target_source_order,
            state,
        )
    }

    fn resolve_collection_length(
        &self,
        collection_value_id: &str,
        state: &EvaluationState,
        seen: &mut HashSet<String>,
    ) -> Option<f64> {
        self.resolve_collection_length(collection_value_id, state, seen)
    }

    fn resolve_collection_length_evaluation(
        &self,
        collection_value_id: &str,
        state: &EvaluationState,
        seen: &mut HashSet<String>,
    ) -> Result<Option<f64>, ScalarEvaluation> {
        self.resolve_collection_length_with_bindings(
            collection_value_id,
            state,
            seen,
            &HashMap::new(),
            None,
        )
    }

    fn resolve_optional_collection_member(
        &self,
        target: &ScalarExpressionResolvedOptionalMemberTarget,
        r#type: &ScalarType,
        state: &EvaluationState,
    ) -> ScalarEvaluation {
        self.resolve_optional_collection_member_with_bindings(
            target,
            r#type,
            state,
            &HashMap::new(),
            None,
            None,
        )
    }
}
