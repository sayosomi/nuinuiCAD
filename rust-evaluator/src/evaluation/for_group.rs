use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

use super::for_group_ancestor_reference::{
    remap_ancestor_element_references, remap_current_invocation_numeric_references,
};
use super::numeric_expression::evaluate_numeric_or_push;
use super::scalars::{
    decode_scalar_type, ScalarDocumentBindingResolver, ScalarEvaluation, ScalarType, ScalarValue,
};
use super::types::{
    element_display_name, element_id, element_name, element_type,
    element_type_without_own_drawable_geometry, DependencyError, ElementId, EvaluationState,
    ForGroupGeneratedOccurrenceStep, ForGroupGeneratedRow, GeometryInputTarget,
    OptionalGeometryIterationMember,
};

pub(crate) struct PreparedForGroupIterations {
    pub(crate) range_bounds: Option<[f64; 3]>,
    pub(crate) iteration_values: Vec<f64>,
    pub(crate) member_reads: Vec<usize>,
    pub(crate) iteration_value_overrides: Vec<Option<ScalarEvaluation>>,
    pub(crate) geometry_members: PreparedGeometryMembers,
    pub(crate) selected_record_source: Option<super::scalars::CollectionCarrySnapshot>,
}

pub(crate) enum PreparedGeometryMembers {
    Ordinary(Vec<Option<GeometryInputTarget>>),
    Optional(Vec<OptionalGeometryIterationMember>),
}

#[cfg(test)]
thread_local! {
    static OBSERVED_OPTIONAL_GEOMETRY_INSTALLS: std::cell::RefCell<Option<Vec<(usize, String)>>> =
        const { std::cell::RefCell::new(None) };
}

impl PreparedGeometryMembers {
    pub(crate) fn is_explicit_none(&self, index: usize) -> bool {
        matches!(self, Self::Optional(members)
            if matches!(members.get(index), Some(OptionalGeometryIterationMember::None)))
    }

    pub(crate) fn take_target(&mut self, index: usize) -> Option<GeometryInputTarget> {
        match self {
            Self::Ordinary(members) => members.get_mut(index).and_then(Option::take),
            Self::Optional(members) => {
                let member = members.get_mut(index)?;
                #[cfg(test)]
                OBSERVED_OPTIONAL_GEOMETRY_INSTALLS.with_borrow_mut(|trace| {
                    if let Some(trace) = trace {
                        let observed = match member {
                            OptionalGeometryIterationMember::Some(target) => {
                                match target.as_ref() {
                                    GeometryInputTarget::Drawable { element_id, .. } => {
                                        element_id.clone()
                                    }
                                    _ => "some".to_owned(),
                                }
                            }
                            OptionalGeometryIterationMember::None => "none".to_owned(),
                            OptionalGeometryIterationMember::Unavailable => {
                                "unavailable".to_owned()
                            }
                        };
                        trace.push((index, observed));
                    }
                });
                member.take_target()
            }
        }
    }
}

// Numeric binding materialization consumes the actual controls before range
// expansion. Keep the loop's dependency and share that invocation's receipt
// across its values. Collection members instead have individual producers.
pub(super) fn range_control_scope(
    element: &Value,
    state: &EvaluationState,
    receipt: &mut Option<usize>,
) -> Option<super::module_demand::ReadScope> {
    if element_type(element) != Some("forGroup") || element.get("iterationSourceValueId").is_some()
    {
        return None;
    }
    let frame = state.actual_reads.frame();
    if frame == 0 {
        return None;
    }
    *receipt = Some(frame);
    let id = frame.to_string();
    state.actual_reads.read("local", &id);
    Some(state.actual_reads.enter("local", &id))
}

/// Selects one of the two compiled statement-for sources and prepares the
/// iteration data shared by mutation and generic execution. Collection member
/// values never replace numeric occurrence indexes.
pub(crate) fn prepare_for_group_iterations(
    element: &Value,
    local_variables: &(HashMap<String, f64>, HashMap<String, String>),
    resolver: Option<&dyn ScalarDocumentBindingResolver>,
    current_source_order: Option<f64>,
    range_read: Option<usize>,
    state: &mut EvaluationState,
) -> Result<PreparedForGroupIterations, super::generated_ordinal_rows::ScopedCountReceipt> {
    use super::generated_ordinal_rows::ScopedCountReceipt;
    let has_collection_metadata = [
        "iterationSource",
        "iterationSourceValueId",
        "iterationSourceOrder",
        "iterationElementValueType",
        "iterationElementType",
    ]
    .iter()
    .any(|field| element.get(field).is_some());
    if !has_collection_metadata {
        return prepare_for_group_range(element, local_variables, state).map(
            |(range_bounds, iteration_values)| PreparedForGroupIterations {
                selected_record_source: None,
                member_reads: range_read
                    .map_or_else(Vec::new, |frame| vec![frame; iteration_values.len()]),
                range_bounds: Some(range_bounds),
                iteration_value_overrides: vec![None; iteration_values.len()],
                geometry_members: PreparedGeometryMembers::Ordinary(
                    std::iter::repeat_with(|| None)
                        .take(iteration_values.len())
                        .collect(),
                ),
                iteration_values,
            },
        );
    }

    let source_id = element
        .get("iterationSourceValueId")
        .and_then(Value::as_str)
        .unwrap_or_default();
    let source_name = element
        .get("iterationSource")
        .and_then(Value::as_str)
        .unwrap_or(source_id);
    let collection_source = element
        .get("iterationSourceValueId")
        .and_then(Value::as_str)
        .zip(element.get("iterationElementValueType"));
    let Some((collection_value_id, element_value_type)) = collection_source else {
        push_collection_iteration_source_error(element, source_id, source_name, state);
        return Err(ScopedCountReceipt::Failed);
    };
    if let Some(source) = state
        .optional_geometry_iteration_sources
        .get(collection_value_id)
    {
        let expected = element_value_type
            .get("valueType")
            .and_then(|value| value.get("kind"))
            .and_then(Value::as_str);
        if element_value_type.get("kind").and_then(Value::as_str) != Some("optional")
            || expected != Some(source.geometry_type.as_str())
            || element.get("iterationElementType").is_some()
        {
            push_collection_iteration_source_error(element, source_id, source_name, state);
            return Err(ScopedCountReceipt::Failed);
        }
        let geometry_members = source
            .members
            .iter()
            .map(|member| match member {
                OptionalGeometryIterationMember::Some(target) => {
                    super::line_geometry_input::clone_selected_geometry_target(target, state)
                        .map(|target| OptionalGeometryIterationMember::Some(Box::new(target)))
                        .unwrap_or(OptionalGeometryIterationMember::Unavailable)
                }
                OptionalGeometryIterationMember::None => OptionalGeometryIterationMember::None,
                OptionalGeometryIterationMember::Unavailable => {
                    OptionalGeometryIterationMember::Unavailable
                }
            })
            .collect::<Vec<_>>();
        let length = geometry_members.len();
        return Ok(PreparedForGroupIterations {
            selected_record_source: None,
            member_reads: vec![],
            range_bounds: None,
            iteration_values: (0..length).map(|index| index as f64).collect(),
            iteration_value_overrides: vec![None; length],
            geometry_members: PreparedGeometryMembers::Optional(geometry_members),
        });
    }
    let Some(resolver) = resolver else {
        push_collection_iteration_source_error(element, source_id, source_name, state);
        return Err(ScopedCountReceipt::Failed);
    };
    let selected_leaves = element
        .pointer("/recordIterationFrame/selectedLeaves")
        .and_then(Value::as_array);
    let selected_record_source = selected_leaves.and_then(|_| {
        resolver.select_record_iteration_source(collection_value_id, state, &HashMap::new())
    });
    let length = if let Some(leaves) = selected_leaves {
        selected_record_source
            .as_ref()
            .and_then(|selected| {
                leaves.iter().find(|leaf| {
                    leaf.get("literalValueId").and_then(Value::as_str)
                        == Some(selected.value_id.as_str())
                })
            })
            .and_then(|leaf| leaf.get("memberValueIds").and_then(Value::as_array))
            .map(|members| members.len() as f64)
    } else {
        resolver.resolve_collection_length(collection_value_id, state, &mut HashSet::new())
    };
    let Some(length) = length else {
        push_collection_iteration_source_error(element, source_id, source_name, state);
        return Err(ScopedCountReceipt::Failed);
    };
    if !length.is_finite() || length < 0.0 || length.fract() != 0.0 {
        push_collection_iteration_source_error(element, source_id, source_name, state);
        return Err(ScopedCountReceipt::Failed);
    }

    let iteration_values = (0..length as usize)
        .map(|index| index as f64)
        .collect::<Vec<_>>();
    let mut member_reads = Vec::new();
    let target_source_order = element
        .get("iterationSourceOrder")
        .and_then(Value::as_f64)
        .or_else(|| current_source_order.map(|source_order| source_order - 1.0))
        .unwrap_or_default();
    if let Some(element_type) = element.get("iterationElementType") {
        let Ok(element_type) = decode_scalar_type(element_type) else {
            push_collection_iteration_source_error(element, source_id, source_name, state);
            return Err(ScopedCountReceipt::Failed);
        };
        let iteration_value_overrides = iteration_values
            .iter()
            .copied()
            .map(|index| {
                let _member = state.actual_reads.member(&mut member_reads);
                Some(resolver.resolve_collection_index(
                    collection_value_id,
                    index,
                    &element_type,
                    Some(length),
                    target_source_order,
                    state,
                ))
            })
            .collect();
        return Ok(PreparedForGroupIterations {
            selected_record_source,
            range_bounds: None,
            iteration_values,
            member_reads,
            iteration_value_overrides,
            geometry_members: PreparedGeometryMembers::Ordinary(
                std::iter::repeat_with(|| None)
                    .take(length as usize)
                    .collect(),
            ),
        });
    }

    let is_geometry_value = element
        .get("iterationElementValueType")
        .and_then(|value_type| value_type.get("kind"))
        .and_then(Value::as_str)
        .is_some_and(|kind| matches!(kind, "point" | "line" | "path"));
    let geometry_members = if is_geometry_value {
        // A failed member remains absent at its own index so the geometry
        // binder reports unavailable when a body expression actually uses it.
        iteration_values
            .iter()
            .map(|index| {
                let _member = state.actual_reads.member(&mut member_reads);
                super::line_geometry_input::resolve_geometry_collection_iteration_member(
                    state,
                    resolver,
                    collection_value_id,
                    *index as usize,
                    current_source_order,
                )
                .ok()
            })
            .collect()
    } else {
        std::iter::repeat_with(|| None)
            .take(iteration_values.len())
            .collect()
    };
    Ok(PreparedForGroupIterations {
        selected_record_source,
        range_bounds: None,
        member_reads,
        geometry_members: PreparedGeometryMembers::Ordinary(geometry_members),
        iteration_value_overrides: vec![None; iteration_values.len()],
        iteration_values,
    })
}

fn push_collection_iteration_source_error(
    element: &Value,
    source_id: &str,
    source_name: &str,
    state: &mut EvaluationState,
) {
    state.errors.push(DependencyError {
        generated_template_element_id: None,
        code: None,
        element_id: element_id(element).unwrap_or_default(),
        element_name: element_name(element),
        missing_dependency_id: source_id.to_owned(),
        missing_dependency_name: Some(source_name.to_owned().into()),
        message: format!(
            "{} の collection iteration source を評価できません。",
            element_name(element)
        ),
    });
}

pub(super) fn is_root_number_collection_iteration(template: &Value) -> bool {
    template["parentGroupId"].is_null()
        && template["iterationSourceValueId"].is_string()
        && template["iterationElementType"]["kind"] == "number"
}

/// Materializes only the runtime bindings owned by enclosing/current
/// forGroup iterations. Element-owned numeric variable declarations are not
/// part of the persisted or generated element JSON.
pub(crate) fn iteration_local_variables(
    iteration_variables: &[Value],
) -> (HashMap<String, f64>, HashMap<String, String>) {
    let mut values = HashMap::new();
    let mut names = HashMap::new();
    for variable in iteration_variables {
        let Some(id) = variable.get("id").and_then(Value::as_str) else {
            continue;
        };
        let Some(name) = variable.get("name").and_then(Value::as_str) else {
            continue;
        };
        let Some(value) = variable.get("value").and_then(Value::as_f64) else {
            continue;
        };
        names.insert(id.to_owned(), name.to_owned());
        values.insert(id.to_owned(), value);
        names.insert(name.to_owned(), name.to_owned());
        values.insert(name.to_owned(), value);
    }
    (values, names)
}

/// Adds the currently active forGroup iteration variables to the ordinary
/// document binding resolver without changing the resolver's document-wide
/// semantics. Generated geometry targets use this narrow adapter when an
/// occurrence index is an authored loop-variable expression such as `@Mark[i]`.
pub(crate) struct IterationScalarBindingResolver<'a> {
    base: &'a dyn ScalarDocumentBindingResolver,
    values: HashMap<String, f64>,
    typed_values: HashMap<String, ScalarEvaluation>,
    declarations: Option<Box<dyn ScalarDocumentBindingResolver + 'a>>,
    geometry_element_ids: Option<&'a HashMap<ElementId, ElementId>>,
}

impl<'a> IterationScalarBindingResolver<'a> {
    pub(crate) fn new(
        base: &'a dyn ScalarDocumentBindingResolver,
        iteration_variables: &[Value],
        iteration_binding_ids: &[String],
        iteration_value_overrides: &[Option<ScalarEvaluation>],
    ) -> Self {
        Self::from_iteration_bindings(
            base,
            iteration_variables,
            iteration_binding_ids,
            iteration_value_overrides,
            iteration_local_variables(iteration_variables).0,
        )
    }

    /// Typed consumers already carry a canonical binding ID and need no
    /// alternate lookup by display name or generated variable identity.
    pub(crate) fn from_exact_iteration_bindings(
        base: &'a dyn ScalarDocumentBindingResolver,
        iteration_variables: &[Value],
        iteration_binding_ids: &[String],
        iteration_value_overrides: &[Option<ScalarEvaluation>],
    ) -> Self {
        Self::from_iteration_bindings(
            base,
            iteration_variables,
            iteration_binding_ids,
            iteration_value_overrides,
            HashMap::new(),
        )
    }

    fn from_iteration_bindings(
        base: &'a dyn ScalarDocumentBindingResolver,
        iteration_variables: &[Value],
        iteration_binding_ids: &[String],
        iteration_value_overrides: &[Option<ScalarEvaluation>],
        mut values: HashMap<String, f64>,
    ) -> Self {
        // An ordered ancestor already resolves its canonical binders through
        // the base resolver. Its raw variables form a prefix for legacy
        // evaluation; the generic binder IDs correspond to the remaining tail.
        let typed_variables = &iteration_variables[iteration_variables
            .len()
            .saturating_sub(iteration_binding_ids.len())..];
        for (binding_id, variable) in iteration_binding_ids.iter().zip(typed_variables) {
            if let Some(value) = variable.get("value").and_then(Value::as_f64) {
                values.insert(binding_id.clone(), value);
            }
        }
        let typed_values = iteration_binding_ids
            .iter()
            .zip(iteration_value_overrides)
            .filter_map(|(binding_id, value)| {
                value
                    .as_ref()
                    .cloned()
                    .map(|value| (binding_id.clone(), value))
            })
            .collect();
        Self {
            base,
            values,
            typed_values,
            declarations: None,
            geometry_element_ids: None,
        }
    }
    pub(crate) fn with_record_fields(mut self, fields: &[(String, ScalarEvaluation)]) -> Self {
        self.typed_values.extend(fields.iter().cloned());
        self
    }
    pub(crate) fn with_local_declarations(mut self, iteration_binding_ids: &[String]) -> Self {
        let binders = iteration_binding_ids
            .iter()
            .filter_map(|id| {
                self.typed_values
                    .get(id)
                    .cloned()
                    .or_else(|| {
                        self.values
                            .get(id)
                            .copied()
                            .map(|value| ScalarEvaluation::Ok {
                                r#type: ScalarType::Number,
                                value: ScalarValue::Number(value),
                            })
                    })
                    .map(|value| (id.clone(), value))
            })
            .collect();
        self.declarations = self.base.iteration_declaration_resolver(
            iteration_binding_ids.iter().cloned().collect(),
            binders,
        );
        self
    }

    pub(crate) fn take_local_schedule_observations(&self) -> (Vec<Value>, bool) {
        self.declarations.as_deref().map_or_else(
            || (Vec::new(), false),
            ScalarDocumentBindingResolver::take_local_schedule_observations,
        )
    }

    pub(crate) fn inspect_retired_local(
        &self,
        address: &super::local_loop_inspection::LocalConstAddress,
        owner_binding_id: &str,
        byte_budget: usize,
    ) -> super::local_loop_inspection::Observed {
        self.declarations.as_deref().map_or(
            super::local_loop_inspection::Observed::Unproven,
            |declarations| {
                declarations.inspect_retired_local(address, owner_binding_id, byte_budget)
            },
        )
    }

    fn declaration_resolver(&self) -> &dyn ScalarDocumentBindingResolver {
        self.declarations.as_deref().unwrap_or(self.base)
    }

    pub(crate) fn with_geometry_element_ids(
        mut self,
        ids: Option<&'a HashMap<ElementId, ElementId>>,
    ) -> Self {
        self.geometry_element_ids = ids;
        self
    }
}

impl ScalarDocumentBindingResolver for IterationScalarBindingResolver<'_> {
    fn loop_member_binder_matches(&self, owner: &str, binder: &str) -> bool {
        self.base.loop_member_binder_matches(owner, binder)
    }

    fn capture_loop_member_record(
        &self,
        owner: &str,
    ) -> Option<super::scalars::CollectionCarrySnapshot> {
        self.base.capture_loop_member_record(owner)
    }
    fn resolve_loop_member_record_field(
        &self,
        snapshot: &super::scalars::CollectionCarrySnapshot,
        path: &[(String, usize)],
        r#type: &ScalarType,
        state: &EvaluationState,
    ) -> ScalarEvaluation {
        self.base
            .resolve_loop_member_record_field(snapshot, path, r#type, state)
    }

    fn select_record_iteration_source(
        &self,
        id: &str,
        state: &EvaluationState,
        bindings: &HashMap<String, ScalarEvaluation>,
    ) -> Option<super::scalars::CollectionCarrySnapshot> {
        let mut locals = self.typed_values.clone();
        for (id, value) in &self.values {
            locals.entry(id.clone()).or_insert(ScalarEvaluation::Ok {
                r#type: ScalarType::Number,
                value: ScalarValue::Number(*value),
            });
        }
        locals.extend(bindings.clone());
        self.base.select_record_iteration_source(id, state, &locals)
    }

    fn defer_geometry_materialization(
        &self,
        demand: super::scalars::geometry_builtin_runtime::GeometryMaterializationDemand,
    ) {
        self.declaration_resolver()
            .defer_geometry_materialization(demand);
    }
    fn has_geometry_materialization_demand(&self) -> bool {
        self.declaration_resolver()
            .has_geometry_materialization_demand()
    }
    fn take_geometry_materialization_demand(
        &self,
    ) -> Option<super::scalars::geometry_builtin_runtime::GeometryMaterializationDemand> {
        self.declaration_resolver()
            .take_geometry_materialization_demand()
    }

    fn refresh_geometry_materialization_occurrence(
        &self,
        occurrence: &crate::evaluation::types::GeometryValueOccurrence,
    ) {
        self.declaration_resolver()
            .refresh_geometry_materialization_occurrence(occurrence);
    }

    fn resolve_optional_collection_member(
        &self,
        target: &super::scalars::ScalarExpressionResolvedOptionalMemberTarget,
        r#type: &ScalarType,
        state: &EvaluationState,
    ) -> ScalarEvaluation {
        self.base
            .resolve_optional_collection_member(target, r#type, state)
    }
    fn current_geometry_element_id(&self, template_id: &str) -> Option<String> {
        self.geometry_element_ids
            .and_then(|ids| ids.get(template_id))
            .cloned()
            .or_else(|| self.base.current_geometry_element_id(template_id))
    }

    fn resolve_binding(&self, binding_id: &str, state: &EvaluationState) -> ScalarEvaluation {
        self.typed_values
            .get(binding_id)
            .cloned()
            .or_else(|| {
                self.values
                    .get(binding_id)
                    .copied()
                    .map(|value| ScalarEvaluation::Ok {
                        r#type: ScalarType::Number,
                        value: ScalarValue::Number(value),
                    })
            })
            .unwrap_or_else(|| {
                self.declaration_resolver()
                    .resolve_binding(binding_id, state)
            })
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
        self.base.resolve_collection_index(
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
        if let Some(node) = state.geometry_collection_nodes.get(collection_value_id) {
            return super::scalar_expression_runtime::lookup_geometry_collection_node_length(
                node, self, state,
            );
        }
        self.base
            .resolve_collection_length(collection_value_id, state, seen)
    }

    fn resolve_collection_length_evaluation(
        &self,
        collection_value_id: &str,
        state: &EvaluationState,
        seen: &mut HashSet<String>,
    ) -> Result<Option<f64>, ScalarEvaluation> {
        if let Some(node) = state.geometry_collection_nodes.get(collection_value_id) {
            return super::scalar_expression_runtime::lookup_geometry_collection_node_length_result(node,self,state)
                .map_err(|issue_code| ScalarEvaluation::Error {
                    r#type:ScalarType::Number,
                    issue_code,
                    binding_id:None,
                context:None,
                });
        }
        self.base
            .resolve_collection_length_evaluation(collection_value_id, state, seen)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum AscendingRangeError {
    NonFiniteMin,
    NonFiniteMax,
    NonFiniteStep,
    MinGreaterThanMax,
    NonPositiveStep,
    IterationLimit,
}

/// The single numeric range rule for statement-for and value-for. The caller
/// supplies resolved numbers from its own lexical/evaluation frame.
pub(crate) fn ascending_range_values(
    min: f64,
    max: f64,
    step: f64,
) -> Result<Vec<f64>, AscendingRangeError> {
    if !min.is_finite() {
        return Err(AscendingRangeError::NonFiniteMin);
    }
    if !max.is_finite() {
        return Err(AscendingRangeError::NonFiniteMax);
    }
    if !step.is_finite() {
        return Err(AscendingRangeError::NonFiniteStep);
    }
    if min > max {
        return Err(AscendingRangeError::MinGreaterThanMax);
    }
    if step <= 0.0 {
        return Err(AscendingRangeError::NonPositiveStep);
    }
    let mut values = Vec::new();
    for iteration_index in 0..=1000 {
        let value = min + iteration_index as f64 * step;
        if !matches!(
            value.partial_cmp(&max),
            Some(std::cmp::Ordering::Less | std::cmp::Ordering::Equal)
        ) {
            break;
        }
        values.push(value);
        if values.len() > 1000 {
            return Err(AscendingRangeError::IterationLimit);
        }
    }
    Ok(values)
}

/// Reads and validates a forGroup element's min/max/step. Shared by the
/// mutation-scheduler and generic forGroup runtimes - this has no
/// resolver/environment dependency, so the same validation applies
/// uniformly regardless of which runtime is driving the loop.
fn prepare_for_group_range(
    element: &Value,
    local_variables: &(HashMap<String, f64>, HashMap<String, String>),
    state: &mut EvaluationState,
) -> Result<([f64; 3], Vec<f64>), super::generated_ordinal_rows::ScopedCountReceipt> {
    use super::generated_ordinal_rows::ScopedCountReceipt;
    let min = evaluate_numeric_or_push(
        element.get("min").unwrap_or(&Value::Null),
        state,
        element,
        &local_variables.0,
        &local_variables.1,
    );
    let max = evaluate_numeric_or_push(
        element.get("max").unwrap_or(&Value::Null),
        state,
        element,
        &local_variables.0,
        &local_variables.1,
    );
    let step = evaluate_numeric_or_push(
        element.get("step").unwrap_or(&Value::Null),
        state,
        element,
        &local_variables.0,
        &local_variables.1,
    );
    let (min, max, step) = min
        .zip(max)
        .zip(step)
        .map(|((a, b), c)| (a, b, c))
        .ok_or(ScopedCountReceipt::Failed)?;
    match ascending_range_values(min, max, step) {
        Ok(values) => Ok(([min, max, step], values)),
        Err(reason) => {
            let name = element_name(element);
            let message = match reason {
                AscendingRangeError::NonFiniteMin => {
                    format!("{name} の min は有限の値にしてください。")
                }
                AscendingRangeError::NonFiniteMax => {
                    format!("{name} の max は有限の値にしてください。")
                }
                AscendingRangeError::NonFiniteStep => {
                    format!("{name} の step は有限の値にしてください。")
                }
                AscendingRangeError::MinGreaterThanMax => {
                    format!("{name} の min は max 以下にしてください。")
                }
                AscendingRangeError::NonPositiveStep => {
                    format!("{name} の step は0より大きい値にしてください。")
                }
                AscendingRangeError::IterationLimit => {
                    format!("{name} の範囲は1000回以下にしてください。")
                }
            };
            state.errors.push(DependencyError {
                generated_template_element_id: None,
                code: None,
                element_id: element_id(element).unwrap_or_default(),
                element_name: name,
                missing_dependency_id: element_id(element).unwrap_or_default(),
                missing_dependency_name: Some(element_name(element).into()),
                message,
            });
            Err(ScopedCountReceipt::Complete(0))
        }
    }
}

#[cfg(test)]
pub(crate) fn for_group_loop_values(
    element: &Value,
    local_variables: &(HashMap<String, f64>, HashMap<String, String>),
    state: &mut EvaluationState,
) -> Option<Vec<f64>> {
    prepare_for_group_range(element, local_variables, state)
        .ok()
        .map(|(_, values)| values)
}

pub(super) fn generated_for_element_id(
    for_group_id: &str,
    template_element_id: &str,
    iteration_index: usize,
) -> ElementId {
    format!("{template_element_id}@{for_group_id}:{iteration_index}")
}

#[cfg(test)]
thread_local! {
    static TEMPLATE_HIERARCHY_VISITS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
    static TEMPLATE_MEMBERSHIP_CHECKS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}

struct ForGroupTemplateIndex<'a> {
    elements_by_id: HashMap<&'a str, &'a Value>,
    children_by_parent: HashMap<&'a str, Vec<&'a str>>,
    order: HashMap<&'a str, usize>,
}

impl<'a> ForGroupTemplateIndex<'a> {
    fn new(elements: &'a [Value]) -> Self {
        let mut index = Self {
            elements_by_id: HashMap::new(),
            children_by_parent: HashMap::new(),
            order: HashMap::new(),
        };
        for (position, element) in elements.iter().enumerate() {
            #[cfg(test)]
            TEMPLATE_HIERARCHY_VISITS.with(|count| count.set(count.get() + 1));
            let Some(id) = element.get("id").and_then(Value::as_str) else {
                continue;
            };
            index.elements_by_id.entry(id).or_insert(element);
            index.order.insert(id, position);
            if let Some(parent) = element.get("parentGroupId").and_then(Value::as_str) {
                index.children_by_parent.entry(parent).or_default().push(id);
            }
        }
        index
    }

    fn element(&self, id: &str) -> Option<&'a Value> {
        #[cfg(test)]
        TEMPLATE_HIERARCHY_VISITS.with(|count| count.set(count.get() + 1));
        self.elements_by_id.get(id).copied()
    }

    fn descendants(&self, group_id: &str) -> Vec<ElementId> {
        let mut descendants = Vec::new();
        let mut stack = self
            .children_by_parent
            .get(group_id)
            .cloned()
            .unwrap_or_default();
        while let Some(id) = stack.pop() {
            #[cfg(test)]
            TEMPLATE_HIERARCHY_VISITS.with(|count| count.set(count.get() + 1));
            descendants.push(id.to_owned());
            if let Some(children) = self.children_by_parent.get(id) {
                stack.extend(children.iter().copied());
            }
        }
        descendants.sort_by_key(|id| self.order.get(id.as_str()).copied().unwrap_or_default());
        descendants
    }
}

fn descendant_ids_for_group(elements: &[Value], group_id: &str) -> Vec<ElementId> {
    ForGroupTemplateIndex::new(elements).descendants(group_id)
}

pub(crate) fn for_group_template_descendant_ids(elements: &[Value]) -> HashSet<ElementId> {
    let mut ids = HashSet::new();
    for element in elements {
        if element_type(element) != Some("forGroup") {
            continue;
        }
        if let Some(group_id) = element_id(element) {
            for descendant_id in descendant_ids_for_group(elements, &group_id) {
                ids.insert(descendant_id);
            }
        }
    }
    ids
}

/// Source-order template statement ids owned directly by one forGroup entry
/// (used by both the mutation-scheduler runtime and the generic
/// per-iteration path). Descendants of a nested forGroup belong to that
/// nested invocation instead.
pub(crate) fn for_group_owned_template_ids(
    elements: &[Value],
    for_group_id: &str,
) -> Vec<ElementId> {
    let index = ForGroupTemplateIndex::new(elements);
    index
        .descendants(for_group_id)
        .into_iter()
        .filter(|template_id| {
            let mut parent_id = index
                .element(template_id)
                .and_then(|element| element.get("parentGroupId"))
                .and_then(Value::as_str);
            while let Some(id) = parent_id {
                if id == for_group_id {
                    return true;
                }
                let parent = index.element(id);
                if parent.is_some_and(|element| element_type(element) == Some("forGroup")) {
                    return false;
                }
                parent_id = parent
                    .and_then(|element| element.get("parentGroupId"))
                    .and_then(Value::as_str);
            }
            true
        })
        .collect()
}

/// Records the total occurrence count that a generated drawable will have
/// after this invocation, including enclosing forGroup expansion. Evaluation
/// is still incremental; this side table only prevents a bare `@Name` from
/// selecting the first row before later rows have been materialized.
pub(crate) fn record_for_group_expected_occurrences(
    elements: &[Value],
    template_for_group_id: &str,
    iteration_count: usize,
    state: &mut EvaluationState,
) {
    let mut enclosing_count = 1usize;
    let mut parent_id = elements
        .iter()
        .find(|element| element_id(element).as_deref() == Some(template_for_group_id))
        .and_then(|element| element.get("parentGroupId"))
        .and_then(Value::as_str);
    while let Some(id) = parent_id {
        let Some(parent) = elements
            .iter()
            .find(|element| element_id(element).as_deref() == Some(id))
        else {
            break;
        };
        if element_type(parent) == Some("forGroup") {
            enclosing_count = enclosing_count.saturating_mul(
                state
                    .for_group_expected_occurrence_count_by_template_id
                    .get(id)
                    .copied()
                    .unwrap_or(1),
            );
        }
        parent_id = parent.get("parentGroupId").and_then(Value::as_str);
    }
    let expected_count = enclosing_count.saturating_mul(iteration_count);
    state
        .for_group_expected_occurrence_count_by_template_id
        .insert(template_for_group_id.to_owned(), expected_count);
    for template_id in for_group_owned_template_ids(elements, template_for_group_id) {
        state
            .for_group_expected_occurrence_count_by_template_id
            .insert(template_id, expected_count);
    }
}

fn remap_json_ids(value: &mut Value, id_map: &HashMap<ElementId, ElementId>) {
    match value {
        Value::String(text) => {
            if let Some(mapped) = id_map.get(text) {
                *text = mapped.clone();
            }
        }
        Value::Array(items) => {
            for item in items {
                remap_json_ids(item, id_map);
            }
        }
        Value::Object(map) => {
            for nested in map.values_mut() {
                remap_json_ids(nested, id_map);
            }
        }
        _ => {}
    }
}

fn iteration_label(variable_name: &str, variable_value: f64) -> String {
    if variable_value.fract() == 0.0 {
        format!("{variable_name}={variable_value:.0}")
    } else {
        format!("{variable_name}={variable_value:.7}")
            .trim_end_matches('0')
            .trim_end_matches('.')
            .to_owned()
    }
}

/// `for_group` may be a generated nested instance, while its body still comes
/// from the original template statement identified by `template_for_group_id`.
/// `ancestor_element_id_map` carries template-id ->
/// generated-id pairs owned by enclosing forGroup invocations, so a nested
/// body can reference geometry generated by an outer loop - see
/// `for_group_ancestor_reference.rs` for why this is applied through a
/// field-specific remap rather than folded into `remap_json_ids` below.
type ForGroupExpansionResult = (
    Vec<(Value, ElementId)>,
    Vec<ForGroupGeneratedRow>,
    Value,
    Vec<ForGroupGeneratedOccurrenceStep>,
);

pub(crate) fn expand_for_group_iteration_from_template(
    elements: &[Value],
    for_group: &Value,
    template_for_group_id: Option<&str>,
    iteration_index: usize,
    variable_value: f64,
    ancestor_element_id_map: &HashMap<ElementId, ElementId>,
    ancestor_occurrence_path: &[ForGroupGeneratedOccurrenceStep],
) -> ForGroupExpansionResult {
    let Some(for_group_id) = element_id(for_group) else {
        return (
            Vec::new(),
            Vec::new(),
            Value::Null,
            ancestor_occurrence_path.to_vec(),
        );
    };
    let Some(template_for_group_id) = template_for_group_id else {
        return (
            Vec::new(),
            Vec::new(),
            Value::Null,
            ancestor_occurrence_path.to_vec(),
        );
    };
    let mut occurrence_path = ancestor_occurrence_path.to_vec();
    occurrence_path.push(ForGroupGeneratedOccurrenceStep {
        template_for_group_id: template_for_group_id.to_owned(),
        iteration_index,
    });
    let variable_name = for_group
        .get("variableName")
        .and_then(Value::as_str)
        .filter(|value| !value.trim().is_empty())
        .unwrap_or("i")
        .to_owned();
    let iteration_variable = json!({
        "id": format!("{for_group_id}:iteration"),
        "name": variable_name,
        "value": variable_value
    });
    let template_ids = descendant_ids_for_group(elements, template_for_group_id)
        .into_iter()
        .collect::<HashSet<_>>();
    let template_elements = elements
        .iter()
        .filter(|element| {
            element_id(element).is_some_and(|id| {
                #[cfg(test)]
                TEMPLATE_MEMBERSHIP_CHECKS.with(|count| count.set(count.get() + 1));
                template_ids.contains(&id)
            })
        })
        .cloned()
        .collect::<Vec<_>>();
    let id_map = template_elements
        .iter()
        .filter_map(|element| {
            let id = element_id(element)?;
            Some((
                id.clone(),
                generated_for_element_id(&for_group_id, &id, iteration_index),
            ))
        })
        .collect::<HashMap<_, _>>();
    let mut generated = Vec::new();
    let mut rows = Vec::new();

    for template in template_elements {
        let Some(template_id) = element_id(&template) else {
            continue;
        };
        let Some(generated_id) = id_map.get(&template_id).cloned() else {
            continue;
        };
        let mut element = template.clone();
        // Descendant-to-descendant parents (e.g. a conditionalGroup nested
        // inside the forGroup body) are covered by this id_map remap.
        remap_json_ids(&mut element, &id_map);
        if let Some(object) = element.as_object_mut() {
            object.insert("id".to_owned(), Value::String(generated_id.clone()));
            let generated_name =
                if element_type_without_own_drawable_geometry(element_type(&template)) {
                    String::new()
                } else {
                    format!(
                        "[{}] {}",
                        iteration_label(&variable_name, variable_value),
                        element_name(&template)
                    )
                };
            object.insert("name".to_owned(), Value::String(generated_name));
            // A direct child's parentGroupId equals the template forGroup's
            // own id, which is never a member of id_map (only its
            // descendants are) - remap it explicitly to this call's runtime
            // instance id. Fixed up as its own field rather than added to
            // id_map/remap_json_ids, which would blindly rewrite every
            // matching string anywhere in the JSON tree, not just this
            // field.
            if object.get("parentGroupId").and_then(Value::as_str) == Some(template_for_group_id) {
                object.insert(
                    "parentGroupId".to_owned(),
                    Value::String(for_group_id.clone()),
                );
            }
        }
        // remap_json_ids above only rewrites a JSON string that exactly
        // equals an id_map key, which misses numeric-expression fields
        // (the id sits inside a larger string like "<id>.x + 10") - extend
        // coverage to those before also applying the ancestor map.
        remap_current_invocation_numeric_references(&mut element, &id_map);
        remap_ancestor_element_references(&mut element, ancestor_element_id_map);
        if !matches!(
            element_type(&element),
            Some("group" | "conditionalGroup" | "forGroup")
        ) {
            rows.push(ForGroupGeneratedRow {
                for_group_id: for_group_id.clone(),
                template_element_id: template_id.clone(),
                generated_element_id: generated_id.clone(),
                iteration_index,
                occurrence_path: occurrence_path.clone(),
                variable_name: variable_name.clone(),
                variable_value,
                element_name: element_display_name(&element),
                element_type: element_type(&element).unwrap_or_default().to_owned(),
            });
        }
        generated.push((element, template_id));
    }

    (generated, rows, iteration_variable, occurrence_path)
}

#[cfg(test)]
mod tests {
    use super::for_group_loop_values;
    use super::{
        descendant_ids_for_group, expand_for_group_iteration_from_template,
        for_group_owned_template_ids, TEMPLATE_HIERARCHY_VISITS, TEMPLATE_MEMBERSHIP_CHECKS,
    };
    use crate::evaluation::types::{element_id, element_type, EvaluationState};
    use serde_json::{json, Value};
    use std::collections::HashMap;

    fn state_for(element: Value) -> EvaluationState {
        let id = element["id"].as_str().unwrap().to_owned();
        EvaluationState {
            generated_read_availability: Default::default(),
            actual_reads: Default::default(),
            local_loop_inspection: None,
            effective_style: Default::default(),
            completed_transformation_recipe_indices: std::collections::HashSet::new(),
            completed_transformation_targets: HashMap::new(),
            transformation_dependency_plans: None,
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
            elements: vec![element],
            elements_by_id: HashMap::from([(id, 0)]),
            drawing_modifiers: json!([]),
            group_states: HashMap::new(),
            computed_geometry: HashMap::new(),
            mirror_copy_previews: HashMap::new(),
            mirror_copy_preview_order: Vec::new(),
            base_transformation_geometry: HashMap::new(),
            transformation_stage_geometry: HashMap::new(),
            computed_geometry_values: HashMap::new(),
            explicit_none_geometry_values: Default::default(),
            lazy_geometry_value_programs: HashMap::new(),
            computed_geometry_order: Vec::new(),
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
    fn captures_drawable_collection_members_only_from_exact_current_frame() {
        use super::super::geometry_value_runtime::EmptyBindingResolver;
        use super::super::line_geometry_input::resolve_geometry_collection_iteration_member;
        use crate::evaluation::scalars::ScalarDocumentBindingResolver;
        use crate::evaluation::types::{GeometryInputCollectionNode, GeometryInputTarget};
        use std::sync::Arc;

        let mut state = state_for(json!({"id":"loop","type":"forGroup"}));
        let targets = ["template", "static", "template@outer:0"]
            .into_iter()
            .map(|id| GeometryInputTarget::Drawable {
                element_id: id.to_owned(),
                geometry_type: "point".to_owned(),
                point_key: Some("end".to_owned()),
                stage_path: Some(vec!["stage".to_owned()]),
            })
            .collect();
        state.geometry_collection_nodes.insert(
            "items".into(),
            Arc::new(GeometryInputCollectionNode::Leaf { targets }),
        );
        let base = EmptyBindingResolver::default();
        let ids = HashMap::from([("template".into(), "template@outer:1".into())]);
        let frame = super::IterationScalarBindingResolver::from_exact_iteration_bindings(
            &base,
            &[],
            &[],
            &[],
        )
        .with_geometry_element_ids(Some(&ids));
        for (index, expected) in ["template@outer:1", "static", "template@outer:0"]
            .iter()
            .enumerate()
        {
            let selected = resolve_geometry_collection_iteration_member(
                &mut state, &frame, "items", index, None,
            )
            .expect("selected drawable");
            assert!(
                matches!(selected, GeometryInputTarget::Drawable { element_id, geometry_type, point_key, stage_path }
                if element_id == *expected && geometry_type == "point" && point_key.as_deref()==Some("end")
                    && stage_path.as_deref()==Some(&["stage".to_owned()]))
            );
        }
        let next_ids = HashMap::from([("template".into(), "template@outer:2".into())]);
        let next = super::IterationScalarBindingResolver::from_exact_iteration_bindings(
            &base,
            &[],
            &[],
            &[],
        )
        .with_geometry_element_ids(Some(&next_ids));
        assert_eq!(
            next.capture_drawable_element_id("template@outer:1"),
            "template@outer:1"
        );
        assert_eq!(
            next.capture_drawable_element_id("template"),
            "template@outer:2"
        );
        // No current mapping is not evidence for an unrelated prior row.
        assert_eq!(base.capture_drawable_element_id("template"), "template");
    }

    #[test]
    fn drawable_carry_seed_rejects_disabled_or_missing_current_identity_even_with_live_sibling() {
        use super::super::geometry_value_runtime::EmptyBindingResolver;
        use super::super::scalar_expression_runtime::resolve_for_group_geometry_carry_target;
        use crate::evaluation::scalars::{
            GeometryBuiltinRuntimeError, GeometryInterfaceType,
            ScalarExpressionResolvedGeometryTarget,
        };

        let sibling = "template@outer:0";
        let disabled = "template@outer:1";
        let mut state = state_for(
            json!({"id":sibling,"name":"Base","type":"freePoint","activity":"visible","enabled":true,"visible":true}),
        );
        state.elements_by_id.insert(disabled.into(), 1);
        state.elements.push(json!({"id":disabled,"name":"Base","type":"freePoint","activity":"disabled","enabled":false,"visible":true}));
        for id in [sibling, disabled] {
            state.computed_geometry.insert(
                id.into(),
                json!({"kind":"point","elementId":id,"name":"Base","x":7,"y":0}),
            );
        }
        let target = ScalarExpressionResolvedGeometryTarget {
            statement_id: "template".into(),
            statement_index: 1.0,
            geometry_type: GeometryInterfaceType::Point,
            point_key: None,
            stage_path: None,
            geometry_value_occurrence: None,
            geometry_value_binder_id: None,
            for_group_template_element_id: None,
            for_group_target_source_order: None,
            for_group_index: None,
            loop_member: None,
        };
        let base = EmptyBindingResolver::default();
        for (id, is_disabled) in [(disabled, true), ("template@outer:2", false)] {
            let ids = HashMap::from([("template".into(), id.into())]);
            let frame = super::IterationScalarBindingResolver::from_exact_iteration_bindings(
                &base,
                &[],
                &[],
                &[],
            )
            .with_geometry_element_ids(Some(&ids));
            let result = resolve_for_group_geometry_carry_target(&state, &frame, 2.0, &target);
            if is_disabled {
                assert!(matches!(
                    result,
                    Err(GeometryBuiltinRuntimeError::Disabled(_))
                ));
            } else {
                assert!(matches!(
                    result,
                    Err(GeometryBuiltinRuntimeError::Unavailable)
                ));
            }
        }
    }

    #[test]
    fn prepares_exact_optional_geometry_members_without_losing_absence_or_ordinals() {
        use super::super::line_geometry_input::decode_geometry_collection_nodes;
        use super::{
            prepare_for_group_iterations, OptionalGeometryIterationMember, PreparedGeometryMembers,
        };
        use crate::evaluation::types::GeometryInputTarget;
        let element = json!({
            "id": "loop", "type": "forGroup", "iterationSource": "items",
            "iterationSourceValueId": "source",
            "iterationElementValueType": { "kind": "optional", "valueType": { "kind": "point" } }
        });
        let payload = json!([{"collectionValueId":"source", "optionalIterationSource":{
            "geometryType":"point","members":[
                {"kind":"some","target":{"kind":"drawable","geometryType":"point","elementId":"first"}},
                {"kind":"none"}, {"kind":"unavailable"},
                {"kind":"some","target":{"kind":"drawable","geometryType":"point","elementId":"last"}}
            ]
        }}]);
        let (_, sources) = decode_geometry_collection_nodes(Some(&payload)).unwrap();
        let mut state = state_for(element.clone());
        state.optional_geometry_iteration_sources = sources;
        let prepared = prepare_for_group_iterations(
            &element,
            &(HashMap::new(), HashMap::new()),
            None,
            None,
            None,
            &mut state,
        )
        .unwrap();
        assert_eq!(prepared.iteration_values, vec![0.0, 1.0, 2.0, 3.0]);
        let PreparedGeometryMembers::Optional(members) = &prepared.geometry_members else {
            panic!("optional frame must preserve tags");
        };
        let labels: Vec<_> = members
            .iter()
            .map(|member| match member {
                OptionalGeometryIterationMember::Some(target) => match target.as_ref() {
                    GeometryInputTarget::Drawable { element_id, .. } => element_id.as_str(),
                    _ => panic!("wire supplied exact drawable identities"),
                },
                OptionalGeometryIterationMember::None => "none",
                OptionalGeometryIterationMember::Unavailable => "unavailable",
            })
            .collect();
        assert_eq!(labels, ["first", "none", "unavailable", "last"]);
        assert!(state.errors.is_empty());
        state.optional_geometry_iteration_sources.clear();
        assert!(prepare_for_group_iterations(
            &element,
            &(HashMap::new(), HashMap::new()),
            None,
            None,
            None,
            &mut state
        )
        .is_err());
        assert_eq!(state.errors[0].missing_dependency_id, "source");
    }

    #[test]
    fn optional_geometry_tags_reach_live_generic_and_ordered_binder_installs() {
        use super::OBSERVED_OPTIONAL_GEOMETRY_INSTALLS;
        use crate::evaluation::evaluate_document;
        // Stdio inputs captured from the actual compiler, with one explicit
        // unavailable injection at the prepared-member boundary per case.
        let wires: Vec<Value> = serde_json::from_str(include_str!(
            "../../../test/fixtures/issue-2497/optional-frame-wires.json"
        ))
        .unwrap();
        for (ordered, mut wire) in wires.into_iter().enumerate() {
            assert_eq!(wire.get("bindingVersions").is_some(), ordered == 1);
            let entries = wire["geometryCollectionNodes"].as_array_mut().unwrap();
            let source = entries
                .iter_mut()
                .find(|entry| entry.get("optionalIterationSource").is_some())
                .unwrap();
            let members = source["optionalIterationSource"]["members"]
                .as_array_mut()
                .unwrap();
            let first = members[0]["target"]["elementId"]
                .as_str()
                .unwrap()
                .to_owned();
            let last = members[3]["target"]["elementId"]
                .as_str()
                .unwrap()
                .to_owned();
            assert_ne!(first, last);
            members[2] = json!({"kind":"unavailable"});
            OBSERVED_OPTIONAL_GEOMETRY_INSTALLS.with_borrow_mut(|trace| *trace = Some(Vec::new()));
            let evaluated = evaluate_document(serde_json::from_value(wire).unwrap());
            let observed =
                OBSERVED_OPTIONAL_GEOMETRY_INSTALLS.with_borrow_mut(|trace| trace.take().unwrap());
            let result = evaluated.expect("compiled fixture must be an actual runnable evaluation");
            assert!(result.errors.is_empty());
            assert_eq!(
                observed,
                vec![
                    (0, first),
                    (1, "none".to_owned()),
                    (2, "unavailable".to_owned()),
                    (3, last)
                ]
            );
        }
    }

    fn range_element(min: f64, max: f64, step: f64) -> Value {
        json!({
            "id": "loop",
            "name": "loop",
            "type": "forGroup",
            "activity": "visible",
            "variableName": "i",
            "min": min,
            "max": max,
            "step": step
        })
    }

    fn issue1476_chain_elements(large: bool) -> Vec<Value> {
        serde_json::from_str(if large {
            include_str!(
                "../../../test/fixtures/issue-1476/stage6/dependency-chain-1000-v1-elements.json"
            )
        } else {
            include_str!(
                "../../../test/fixtures/issue-1476/stage6/dependency-chain-250-v1-elements.json"
            )
        })
        .unwrap()
    }

    #[test]
    fn issue_1476_template_hierarchy_skips_repeated_unrelated_scans() {
        let mut counts = Vec::new();
        for large in [false, true] {
            let elements = issue1476_chain_elements(large);
            let group = elements
                .iter()
                .find(|e| element_type(e) == Some("forGroup"))
                .unwrap();
            let group_id = element_id(group).unwrap();
            let expected = elements
                .iter()
                .filter(|e| e.get("parentGroupId").and_then(Value::as_str) == Some(&group_id))
                .filter_map(element_id)
                .collect::<Vec<_>>();
            assert_eq!(expected.len(), if large { 1000 } else { 250 });
            TEMPLATE_HIERARCHY_VISITS.with(|count| count.set(0));
            for _ in 0..8 {
                assert_eq!(descendant_ids_for_group(&elements, &group_id), expected);
                assert_eq!(for_group_owned_template_ids(&elements, &group_id), expected);
                assert!(descendant_ids_for_group(&elements, "not-a-group").is_empty());
            }
            let visits = TEMPLATE_HIERARCHY_VISITS.with(|count| count.get());
            assert!(
                visits > expected.len(),
                "positive control: hierarchy work must be observed"
            );
            eprintln!(
                "#1476 hierarchy elements={} descendants={} queries=24 visits={visits}",
                elements.len(),
                expected.len()
            );
            counts.push((visits, elements.len() * 8 * 8));
        }
        assert!(counts.iter().all(|(visits, bound)| visits <= bound), "hierarchy queries must inspect only their index construction and reachable ancestry: {counts:?}");
    }

    #[test]
    fn issue_1476_template_membership_avoids_linear_search_per_element() {
        let mut counts = Vec::new();
        for large in [false, true] {
            let elements = issue1476_chain_elements(large);
            let group = elements
                .iter()
                .find(|e| element_type(e) == Some("forGroup"))
                .unwrap();
            let group_id = element_id(group).unwrap();
            let templates = elements
                .iter()
                .filter(|e| e.get("parentGroupId").and_then(Value::as_str) == Some(&group_id))
                .filter_map(element_id)
                .collect::<Vec<_>>();
            TEMPLATE_MEMBERSHIP_CHECKS.with(|count| count.set(0));
            let (generated, rows, _, path) = expand_for_group_iteration_from_template(
                &elements,
                group,
                Some(&group_id),
                0,
                0.0,
                &HashMap::new(),
                &[],
            );
            assert_eq!(rows.len(), templates.len());
            assert_eq!(
                generated.iter().map(|(_, id)| id).collect::<Vec<_>>(),
                templates.iter().collect::<Vec<_>>()
            );
            for (index, row) in rows.iter().enumerate() {
                assert_eq!(row.template_element_id, templates[index]);
                assert_eq!(
                    row.generated_element_id,
                    format!("{}@{group_id}:0", templates[index])
                );
                assert_eq!(row.for_group_id, group_id);
                assert_eq!(row.iteration_index, 0);
                assert_eq!(row.occurrence_path.len(), 1);
                assert_eq!(row.occurrence_path[0].template_for_group_id, group_id);
                assert_eq!(generated[index].0["parentGroupId"], group_id);
            }
            assert_eq!(path.len(), 1);
            let checks = TEMPLATE_MEMBERSHIP_CHECKS.with(|count| count.get());
            assert!(
                checks > 0,
                "positive control: actual membership checks are counted"
            );
            eprintln!(
                "#1476 membership elements={} descendants={} checks={checks}",
                elements.len(),
                templates.len()
            );
            counts.push((checks, elements.len()));
        }
        assert!(
            counts.iter().all(|(checks, bound)| checks <= bound),
            "one membership lookup per source element is sufficient: {counts:?}"
        );
    }

    #[test]
    fn generates_exact_min_max_step_values_without_clamping() {
        let element = range_element(0.0, 10.0, 3.0);
        let mut state = state_for(element.clone());
        let values = for_group_loop_values(&element, &(HashMap::new(), HashMap::new()), &mut state)
            .expect("valid range");
        assert_eq!(values, vec![0.0, 3.0, 6.0, 9.0]);
    }

    #[test]
    fn rejects_invalid_ranges_and_enforces_the_iteration_limit() {
        for (min, max, step, expected_message) in [
            (6.0, 5.0, 1.0, "min は max 以下"),
            (0.0, 1.0, 0.0, "step は0より大きい"),
        ] {
            let element = range_element(min, max, step);
            let mut state = state_for(element.clone());
            assert!(
                for_group_loop_values(&element, &(HashMap::new(), HashMap::new()), &mut state)
                    .is_none()
            );
            assert_eq!(state.errors.len(), 1);
            assert!(state.errors[0].message.contains(expected_message));
        }

        let element = range_element(0.0, 1000.0, 1.0);
        let mut state = state_for(element.clone());
        assert!(
            for_group_loop_values(&element, &(HashMap::new(), HashMap::new()), &mut state)
                .is_none()
        );
        assert_eq!(state.errors.len(), 1);
        assert!(state.errors[0].message.contains("1000回以下"));
    }
}
