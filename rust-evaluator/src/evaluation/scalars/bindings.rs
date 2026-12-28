//! Runtime evaluation for an already-resolved nui1 scalar program.

use super::inspection::{InspectionFrame, InspectionSelector};
use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use serde_json::{json, Value};

use super::super::scalar_expression_runtime::{
    lookup_for_group_geometry_property, lookup_geometry_collection_length,
    lookup_geometry_collection_presence, lookup_geometry_property,
    lookup_geometry_property_with_resolver, lookup_geometry_value_binder_property,
    lookup_geometry_value_property, lookup_optional_geometry_property,
    resolve_for_group_geometry_builtin_target, resolve_geometry_collection_endpoint_target,
    ForGroupGeometryPropertyRequest,
};
use super::expression_evaluator::{
    evaluate_typed_expression, static_expression_type, ExpressionEvaluation,
    ScalarEvaluationEnvironment,
};
use super::program_payload::{
    ValidatedScalarProgram, ValidatedScalarProgramCollectionMember,
    ValidatedScalarProgramCollectionValue, ValidatedScalarProgramMatchArm,
    ValidatedScalarProgramRecordField, ValidatedScalarProgramRecordFieldIdentity,
    ValidatedScalarProgramRecordFieldPathEntry, ValidatedScalarProgramStatement,
};
use super::scalar_payload::{scalar_type_assignable, scalar_value_matches_type};
use super::types::{
    BindingId, ScalarEvaluation, ScalarEvaluationErrorContext,
    ScalarExpressionResolvedOptionalMemberTarget, ScalarType, ScalarValue, TypedScalarExpression,
};
use crate::evaluation::types::EvaluationState;

const BINDING_UNAVAILABLE: &str = "evaluation-binding-unavailable";
const RUNTIME_VALUE_TYPE_MISMATCH: &str = "evaluation-runtime-value-type-mismatch";
const BINDING_CYCLE_GUARD: &str = "evaluation-binding-cycle-guard";

fn runtime_value_type_mismatch(r#type: ScalarType) -> ScalarEvaluation {
    ScalarEvaluation::Error {
        r#type,
        issue_code: RUNTIME_VALUE_TYPE_MISMATCH.to_owned(),
        binding_id: None,
        context: None,
    }
}

pub(super) fn evaluate_collection_range(
    bounds: &[Box<TypedScalarExpression>; 3],
    environment: &impl ScalarEvaluationEnvironment,
) -> Result<Vec<f64>, ScalarEvaluation> {
    use crate::evaluation::for_group::{ascending_range_values, AscendingRangeError};
    let mut values = [0.0; 3];
    for (slot, expression) in values.iter_mut().zip(bounds) {
        match evaluate_typed_expression(expression, environment) {
            ScalarEvaluation::Ok {
                r#type: ScalarType::Number,
                value: ScalarValue::Number(value),
            } => *slot = value,
            error @ ScalarEvaluation::Error { .. } => return Err(error),
            _ => return Err(runtime_value_type_mismatch(ScalarType::Number)),
        }
    }
    ascending_range_values(values[0], values[1], values[2]).map_err(|error| {
        ScalarEvaluation::Error {
            r#type: ScalarType::Number,
            issue_code: match error {
                AscendingRangeError::NonFiniteMin => "evaluation-range-non-finite-min",
                AscendingRangeError::NonFiniteMax => "evaluation-range-non-finite-max",
                AscendingRangeError::NonFiniteStep => "evaluation-range-non-finite-step",
                AscendingRangeError::MinGreaterThanMax => "evaluation-range-min-greater-than-max",
                AscendingRangeError::NonPositiveStep => "evaluation-range-non-positive-step",
                AscendingRangeError::IterationLimit => "evaluation-range-iteration-limit",
            }
            .to_owned(),
            binding_id: None,
            context: None,
        }
    })
}

pub(super) fn index_collection_range(
    bounds: &[Box<TypedScalarExpression>; 3],
    environment: &impl ScalarEvaluationEnvironment,
    index: usize,
    element_type: &ScalarType,
) -> ScalarEvaluation {
    if *element_type != ScalarType::Number {
        return runtime_value_type_mismatch(element_type.clone());
    }
    match evaluate_collection_range(bounds, environment) {
        Ok(values) => values.get(index).map_or(
            ScalarEvaluation::Error {
                r#type: ScalarType::Number,
                issue_code: "evaluation-collection-index-invalid".into(),
                binding_id: None,
                context: None,
            },
            |value| ScalarEvaluation::Ok {
                r#type: ScalarType::Number,
                value: ScalarValue::Number(*value),
            },
        ),
        Err(error) => result_for_scalar_type(error, element_type),
    }
}

pub(super) fn result_for_scalar_type(
    evaluation: ScalarEvaluation,
    r#type: &ScalarType,
) -> ScalarEvaluation {
    match evaluation {
        ScalarEvaluation::Error {
            issue_code,
            binding_id,
            context,
            ..
        } => ScalarEvaluation::Error {
            r#type: r#type.clone(),
            issue_code,
            binding_id,
            context,
        },
        _ => runtime_value_type_mismatch(r#type.clone()),
    }
}

pub(super) struct SelectedCollectionMatchArm<'a> {
    pub(super) arm: &'a ValidatedScalarProgramMatchArm,
    pub(super) local_binding: Option<(BindingId, ScalarEvaluation)>,
}

struct RecordFieldLookup<'a> {
    index: f64,
    field: &'a ValidatedScalarProgramRecordFieldIdentity,
    collection_length: Option<f64>,
}

pub(super) fn select_collection_match_arm<'a>(
    scrutinee_expression: &TypedScalarExpression,
    scrutinee: ScalarEvaluation,
    arms: &'a [ValidatedScalarProgramMatchArm],
) -> Result<SelectedCollectionMatchArm<'a>, ScalarEvaluation> {
    let static_type = static_expression_type(scrutinee_expression);
    let mismatch_type = static_type.clone().unwrap_or(ScalarType::Number);
    let mismatch = || ScalarEvaluation::Error {
        r#type: mismatch_type.clone(),
        issue_code: RUNTIME_VALUE_TYPE_MISMATCH.to_owned(),
        binding_id: None,
        context: None,
    };
    let ScalarEvaluation::Ok {
        r#type: runtime_type,
        value,
    } = scrutinee
    else {
        return Err(scrutinee);
    };
    let Some(static_type) = static_type else {
        return Err(mismatch());
    };
    if runtime_type != static_type || !scalar_value_matches_type(&static_type, &value) {
        return Err(mismatch());
    }
    let (label, present_value) = match (&static_type, &value) {
        (ScalarType::Choice { .. }, ScalarValue::Choice { value, .. }) => (value.as_str(), None),
        (ScalarType::Optional { .. }, ScalarValue::None) => ("none", None),
        (ScalarType::Optional { .. }, value) => ("some", Some(value.clone())),
        _ => return Err(mismatch()),
    };
    let Some(arm) = arms.iter().find(|arm| arm.label == label) else {
        return Err(mismatch());
    };
    let local_binding = if arm.collection_binder_id.is_some() {
        // Collection binders are materialized by the collection-value alias
        // graph and must never be converted into scalar local bindings here.
        None
    } else if let Some(value) = present_value {
        if let (Some(binding_id), Some(binding_type)) = (&arm.binder_id, &arm.binder_type) {
            if !matches!(&static_type, ScalarType::Optional { value_type } if value_type.as_ref() == binding_type)
                || !scalar_value_matches_type(binding_type, &value)
            {
                return Err(mismatch());
            }
            Some((
                binding_id.clone(),
                ScalarEvaluation::Ok {
                    r#type: binding_type.clone(),
                    value,
                },
            ))
        } else {
            None
        }
    } else {
        None
    };
    Ok(SelectedCollectionMatchArm { arm, local_binding })
}

fn is_transient_unavailable_evaluation(evaluation: &ScalarEvaluation) -> bool {
    matches!(
        evaluation,
        ScalarEvaluation::Error { issue_code, .. }
            if matches!(
                issue_code.as_str(),
                "evaluation-geometry-property-unavailable"
                    | "evaluation-geometry-builtin-unavailable"
                    | "evaluation-collection-property-unavailable"
                    | "evaluation-collection-index-unavailable"
                    | "evaluation-optional-member-unavailable"
            )
    )
}

pub(crate) trait ScalarDocumentBindingResolver {
    /// Request-local read of actually executed static conditional bindings
    /// after their ordinary scope retires. Ordinary resolution is unchanged.
    fn selected_static_export_resolver<'a>(
        &'a self,
        _bindings: &'a HashMap<BindingId, ScalarEvaluation>,
    ) -> Option<Box<dyn ScalarDocumentBindingResolver + 'a>> {
        None
    }
    fn peek_binding(&self, _binding_id: &str) -> Option<ScalarEvaluation> {
        None
    }
    fn take_local_schedule_observations(&self) -> (Vec<Value>, bool) {
        (Vec::new(), false)
    }

    fn inspect_retired_local(
        &self,
        _address: &crate::evaluation::local_loop_inspection::LocalConstAddress,
        _owner_binding_id: &str,
        _byte_budget: usize,
    ) -> crate::evaluation::local_loop_inspection::Observed {
        crate::evaluation::local_loop_inspection::Observed::Unproven
    }

    fn defer_geometry_materialization(
        &self,
        _demand: super::geometry_builtin_runtime::GeometryMaterializationDemand,
    ) {
    }
    fn has_geometry_materialization_demand(&self) -> bool {
        false
    }
    fn take_geometry_materialization_demand(
        &self,
    ) -> Option<super::geometry_builtin_runtime::GeometryMaterializationDemand> {
        None
    }

    fn refresh_geometry_materialization_occurrence(
        &self,
        _occurrence: &crate::evaluation::types::GeometryValueOccurrence,
    ) {
    }

    /// The existing generated frame owns template -> runtime identity. An
    /// unindexed ancestor reference may consume that exact identity directly.
    fn current_geometry_element_id(&self, _template_id: &str) -> Option<String> {
        None
    }

    /// Project a bare drawable at the moment it is selected or captured.
    /// Only the existing exact frame identity is authoritative; a static or
    /// already-captured runtime identity remains itself.
    fn capture_drawable_element_id<'id>(&self, element_id: &'id str) -> std::borrow::Cow<'id, str> {
        self.current_geometry_element_id(element_id)
            .map(std::borrow::Cow::Owned)
            .unwrap_or(std::borrow::Cow::Borrowed(element_id))
    }

    // Only the ordinary declaration resolver owns an iteration-local scalar
    // program. Ordered evaluation keeps its own frame mechanics.
    fn iteration_declaration_resolver<'frame>(
        &'frame self,
        _owner_binding_ids: HashSet<BindingId>,
        _binders: HashMap<BindingId, ScalarEvaluation>,
    ) -> Option<Box<dyn ScalarDocumentBindingResolver + 'frame>> {
        None
    }

    fn select_record_iteration_source(
        &self,
        _id: &str,
        _state: &EvaluationState,
        _bindings: &HashMap<BindingId, ScalarEvaluation>,
    ) -> Option<super::mutation::CollectionCarrySnapshot> {
        None
    }

    fn resolve_generic_record_fields(
        &self,
        _owner: &str,
        _index: f64,
        _state: &EvaluationState,
    ) -> Vec<(BindingId, ScalarEvaluation)> {
        Vec::new()
    }
    fn loop_member_binder_matches(&self, owner: &str, binder: &str) -> bool {
        binder == format!("binding:iteration:{owner}")
    }
    fn capture_loop_member_record(
        &self,
        _owner: &str,
    ) -> Option<super::mutation::CollectionCarrySnapshot> {
        None
    }
    fn resolve_loop_member_record_field(
        &self,
        _snapshot: &super::mutation::CollectionCarrySnapshot,
        _path: &[(String, usize)],
        r#type: &ScalarType,
        _state: &EvaluationState,
    ) -> ScalarEvaluation {
        super::super::loop_member_runtime::unavailable(r#type)
    }
    fn resolve_binding(&self, binding_id: &str, state: &EvaluationState) -> ScalarEvaluation;

    fn resolve_collection_index(
        &self,
        _collection_value_id: &str,
        _index: f64,
        element_type: &ScalarType,
        _collection_length: Option<f64>,
        _target_source_order: f64,
        _state: &EvaluationState,
    ) -> ScalarEvaluation {
        ScalarEvaluation::Error {
            r#type: element_type.clone(),
            issue_code: "evaluation-collection-index-unavailable".to_owned(),
            binding_id: None,
            context: None,
        }
    }

    fn resolve_collection_length(
        &self,
        _collection_value_id: &str,
        _state: &EvaluationState,
        _seen: &mut HashSet<String>,
    ) -> Option<f64> {
        None
    }

    fn resolve_collection_length_evaluation(
        &self,
        collection_value_id: &str,
        state: &EvaluationState,
        seen: &mut HashSet<String>,
    ) -> Result<Option<f64>, ScalarEvaluation> {
        Ok(self.resolve_collection_length(collection_value_id, state, seen))
    }

    fn resolve_optional_collection_member(
        &self,
        _target: &ScalarExpressionResolvedOptionalMemberTarget,
        r#type: &ScalarType,
        _state: &EvaluationState,
    ) -> ScalarEvaluation {
        ScalarEvaluation::Error {
            r#type: r#type.clone(),
            issue_code: "evaluation-optional-member-unavailable".to_owned(),
            binding_id: None,
            context: None,
        }
    }
}

fn unavailable_binding(binding_id: &str) -> ScalarEvaluation {
    ScalarEvaluation::Error {
        r#type: ScalarType::Number,
        issue_code: BINDING_UNAVAILABLE.to_owned(),
        binding_id: Some(binding_id.to_owned()),
        context: None,
    }
}

pub(crate) fn result_for_declared_type(
    result: ScalarEvaluation,
    declared_type: &ScalarType,
    binding_id: &str,
) -> ScalarEvaluation {
    match &result {
        ScalarEvaluation::Error {
            issue_code,
            binding_id,
            context,
            ..
        } => ScalarEvaluation::Error {
            r#type: declared_type.clone(),
            issue_code: issue_code.clone(),
            binding_id: binding_id.clone(),
            context: context.clone(),
        },
        ScalarEvaluation::Ok { r#type, value }
            if scalar_type_assignable(r#type, declared_type)
                && scalar_value_matches_type(declared_type, value) =>
        {
            ScalarEvaluation::Ok {
                r#type: declared_type.clone(),
                value: value.clone(),
            }
        }
        ScalarEvaluation::Ok { .. } => ScalarEvaluation::Error {
            r#type: declared_type.clone(),
            issue_code: RUNTIME_VALUE_TYPE_MISMATCH.to_owned(),
            binding_id: Some(binding_id.to_owned()),
            context: None,
        },
    }
}

fn record_field_result(
    result: ScalarEvaluation,
    field: &ValidatedScalarProgramRecordFieldIdentity,
) -> ScalarEvaluation {
    match result {
        ScalarEvaluation::Ok { r#type, value }
            if r#type == field.r#type && scalar_value_matches_type(&r#type, &value) =>
        {
            ScalarEvaluation::Ok { r#type, value }
        }
        ScalarEvaluation::Ok { .. } => ScalarEvaluation::Error {
            r#type: field.r#type.clone(),
            issue_code: RUNTIME_VALUE_TYPE_MISMATCH.to_owned(),
            binding_id: None,
            context: None,
        },
        error @ ScalarEvaluation::Error { .. } => error,
    }
}

pub(super) fn record_field_path_matches(
    record_statement_id: &str,
    field_index: usize,
    field_path: Option<&[super::program_payload::ValidatedScalarProgramRecordFieldPathEntry]>,
    expected: &ValidatedScalarProgramRecordFieldIdentity,
) -> bool {
    let candidate_path = field_path
        .map(|path| {
            path.iter()
                .map(|entry| (entry.record_statement_id.as_str(), entry.field_index))
                .collect::<Vec<_>>()
        })
        .unwrap_or_else(|| vec![(record_statement_id, field_index)]);
    let expected_path = expected
        .field_path
        .as_deref()
        .map(|path| {
            path.iter()
                .map(|entry| (entry.record_statement_id.as_str(), entry.field_index))
                .collect::<Vec<_>>()
        })
        .unwrap_or_else(|| vec![(expected.record_statement_id.as_str(), expected.field_index)]);
    candidate_path == expected_path
}

fn record_field_matches(
    candidate: &ValidatedScalarProgramRecordField,
    expected: &ValidatedScalarProgramRecordFieldIdentity,
) -> bool {
    record_field_path_matches(
        &candidate.record_statement_id,
        candidate.field_index,
        candidate.field_path.as_deref(),
        expected,
    )
}

pub(super) fn record_type_identity_matches(
    type_identity: &str,
    field: &ValidatedScalarProgramRecordFieldIdentity,
) -> bool {
    field
        .field_path
        .as_deref()
        .and_then(|path| path.first())
        .map(|entry| entry.record_statement_id.as_str())
        .unwrap_or(field.record_statement_id.as_str())
        == type_identity
}

/// Resolves one binding's value on demand, memoized for stable results during
/// one `evaluate_document` call. Transient unavailable geometry results are
/// intentionally retryable as graph predecessors become ready. `program` is
/// borrowed for this resolver's whole
/// lifetime (it is never mutated during evaluation), but `state` is passed
/// per call rather than stored - `state` is still being mutated by the
/// caller's own per-element loop, so this resolver must never hold a live
/// borrow of it across calls.
type BindingEvaluationFrame<'a> = (
    &'a ValidatedScalarProgramStatement,
    Option<ExpressionEvaluation<'a>>,
    Option<InspectionFrame>,
);

struct IterationDeclarationFrame<'a> {
    document: &'a dyn ScalarDocumentBindingResolver,
    owner_binding_ids: HashSet<BindingId>,
    binders: HashMap<BindingId, ScalarEvaluation>,
}

pub(crate) struct ScalarBindingResolver<'a> {
    receipt_frame: std::cell::OnceCell<usize>,
    geometry_requests: super::geometry_builtin_runtime::GeometryMaterializationRequests,
    suspended_frames: RefCell<Option<Vec<BindingEvaluationFrame<'a>>>>,
    inspection_selector: Option<&'a InspectionSelector>,
    inspection: RefCell<Option<InspectionFrame>>,
    local_probe_failure: std::cell::Cell<Option<bool>>,

    program: &'a ValidatedScalarProgram,
    statement_by_binding_id: Rc<HashMap<&'a str, &'a ValidatedScalarProgramStatement>>,
    iteration_owner_ids: Rc<HashSet<&'a str>>,
    iteration: Option<IterationDeclarationFrame<'a>>,
    cache: RefCell<HashMap<BindingId, ScalarEvaluation>>,
    local_schedule_observations: RefCell<Vec<Value>>,
    local_schedule_overflow: std::cell::Cell<bool>,
    in_progress: RefCell<HashSet<BindingId>>,
    deferred_binding: RefCell<Option<BindingId>>,
    // Retryable results are shared only within one resolve call / state view.
    // They must never become stable memoized results across geometry updates.
    request_results: RefCell<HashMap<BindingId, ScalarEvaluation>>,
    #[cfg(test)]
    native_depth: std::cell::Cell<usize>,
    #[cfg(test)]
    pub(super) peak_native_depth: std::cell::Cell<usize>,
    #[cfg(test)]
    pub(super) started_bindings: RefCell<HashMap<BindingId, usize>>,
}

#[cfg(test)]
struct NativeResolutionDepth<'a>(&'a std::cell::Cell<usize>);

#[cfg(test)]
impl Drop for NativeResolutionDepth<'_> {
    fn drop(&mut self) {
        self.0.set(self.0.get() - 1);
    }
}

pub(super) struct ScalarRecordMapBinderContext {
    pub(super) source_value_id: String,
    pub(super) index: f64,
    pub(super) binder_fields: Vec<ValidatedScalarProgramRecordField>,
    pub(super) seen: HashSet<String>,
}

impl ScalarRecordMapBinderContext {
    pub(super) fn new(
        source_value_id: &str,
        index: f64,
        binder_fields: &[ValidatedScalarProgramRecordField],
        seen: &HashSet<String>,
    ) -> Self {
        Self {
            source_value_id: source_value_id.to_owned(),
            index,
            binder_fields: binder_fields.to_vec(),
            seen: seen.clone(),
        }
    }
}

impl<'a> ScalarBindingResolver<'a> {
    pub(crate) fn new(program: &'a ValidatedScalarProgram) -> Self {
        let mut statement_by_binding_id = HashMap::new();
        let mut iteration_owner_ids = HashSet::new();
        for statement in &program.statements {
            statement_by_binding_id.insert(statement.binding_id.as_str(), statement);
            if let Some(owner) = statement.iteration_owner_binding_id.as_deref() {
                iteration_owner_ids.insert(owner);
            }
        }
        Self::with_index(
            program,
            Rc::new(statement_by_binding_id),
            Rc::new(iteration_owner_ids),
            None,
        )
    }

    fn with_index(
        program: &'a ValidatedScalarProgram,
        statement_by_binding_id: Rc<HashMap<&'a str, &'a ValidatedScalarProgramStatement>>,
        iteration_owner_ids: Rc<HashSet<&'a str>>,
        iteration: Option<IterationDeclarationFrame<'a>>,
    ) -> Self {
        Self {
            program,
            receipt_frame: Default::default(),
            geometry_requests: Default::default(),
            suspended_frames: RefCell::new(None),
            inspection_selector: None,
            inspection: RefCell::new(None),
            local_probe_failure: std::cell::Cell::new(None),
            statement_by_binding_id,
            iteration_owner_ids,
            iteration,
            cache: RefCell::new(HashMap::new()),
            local_schedule_observations: RefCell::new(Vec::new()),
            local_schedule_overflow: std::cell::Cell::new(false),
            in_progress: RefCell::new(HashSet::new()),
            deferred_binding: RefCell::new(None),
            request_results: RefCell::new(HashMap::new()),
            #[cfg(test)]
            native_depth: std::cell::Cell::new(0),
            #[cfg(test)]
            peak_native_depth: std::cell::Cell::new(0),
            #[cfg(test)]
            started_bindings: RefCell::new(HashMap::new()),
        }
    }

    pub(crate) fn with_inspection(mut self, selector: Option<&'a InspectionSelector>) -> Self {
        self.inspection_selector = selector;
        self
    }

    pub(crate) fn inspected_owner(&self, evaluation: &Value) -> Option<Value> {
        self.inspection
            .borrow()
            .as_ref()?
            .result(self.inspection_selector?, evaluation)
    }

    /// Resolves `binding_id` against `state`'s current (possibly still
    /// in-progress) contents, caching stable results. Safe to call at any
    /// point during the caller's per-element loop; transient unavailable
    /// geometry results may be evaluated again after their prerequisites run.
    pub(crate) fn resolve(&self, binding_id: &str, state: &EvaluationState) -> ScalarEvaluation {
        #[cfg(test)]
        let _native_depth = {
            self.native_depth.set(self.native_depth.get() + 1);
            self.peak_native_depth
                .set(self.peak_native_depth.get().max(self.native_depth.get()));
            NativeResolutionDepth(&self.native_depth)
        };
        if let Some(iteration) = &self.iteration {
            if let Some(value) = iteration.binders.get(binding_id) {
                return value.clone();
            }
            match self
                .statement_by_binding_id
                .get(binding_id)
                .and_then(|statement| statement.iteration_owner_binding_id.as_ref())
            {
                Some(owner) if iteration.owner_binding_ids.contains(owner) => {}
                Some(_) => return unavailable_binding(binding_id),
                None => return iteration.document.resolve_binding(binding_id, state),
            }
        } else if self
            .statement_by_binding_id
            .get(binding_id)
            .is_some_and(|statement| statement.iteration_owner_binding_id.is_some())
        {
            return unavailable_binding(binding_id);
        }
        let endpoint = |id: &str| {
            if self.iteration.is_some() {
                format!(
                    "frame:{}:{id}",
                    self.receipt_frame
                        .get_or_init(|| state.actual_reads.frame())
                )
            } else {
                id.to_owned()
            }
        };
        if self.iteration.is_some() {
            state.actual_reads.read("binding", &endpoint(binding_id));
        }
        if let Some(cached) = self.cache.borrow().get(binding_id) {
            return cached.clone();
        }

        if let Some(result) = self.request_results.borrow().get(binding_id) {
            return result.clone();
        }

        let Some(statement) = self.statement_by_binding_id.get(binding_id).copied() else {
            return unavailable_binding(binding_id);
        };

        let resuming = self
            .suspended_frames
            .borrow()
            .as_ref()
            .is_some_and(|frames| frames[0].0.binding_id == binding_id);
        if !resuming && self.in_progress.borrow().contains(binding_id) {
            // Defense-in-depth only - see module comment. Should be
            // unreachable for any program that passed Task 13's compile-time
            // acyclicity checks.
            return ScalarEvaluation::Error {
                r#type: statement.declared_type.clone(),
                issue_code: BINDING_CYCLE_GUARD.to_owned(),
                binding_id: Some(binding_id.to_owned()),
                context: None,
            };
        }

        if !resuming && !self.in_progress.borrow().is_empty() {
            let mut deferred = self.deferred_binding.borrow_mut();
            if deferred.is_none() {
                *deferred = Some(binding_id.to_owned());
            }
            return unavailable_binding(binding_id);
        }

        // Follow only lookups actually reached by the expression evaluator.
        // Suspended AST frames preserve short circuit / match state without
        // scanning (and accidentally activating) unselected prerequisites.
        let frame = |statement: &'a ValidatedScalarProgramStatement| {
            #[cfg(test)]
            {
                *self
                    .started_bindings
                    .borrow_mut()
                    .entry(statement.binding_id.clone())
                    .or_default() += 1;
            }
            let capture = self
                .inspection_selector
                .filter(|selector| {
                    selector.binding_id == statement.binding_id
                        && selector.source_order == statement.source_order
                })
                .and_then(|selector| {
                    self.inspection.borrow_mut().take();
                    InspectionFrame::new(selector, statement.initializer.as_ref().ok()?, state)
                })
                .or_else(|| {
                    use crate::evaluation::local_loop_inspection::LocalProbe;
                    let iteration = self.iteration.as_ref()?;
                    let request = state.local_loop_inspection.as_ref()?;
                    if !request.has_exact_local_frame(&iteration.owner_binding_ids) {
                        return None;
                    }
                    let probe = request.generic_probe(statement, state)?;
                    match probe {
                        LocalProbe::Frame(frame) => Some(frame),
                        LocalProbe::Budget => {
                            self.local_probe_failure.set(Some(true));
                            None
                        }
                        LocalProbe::Unproven => {
                            self.local_probe_failure.set(Some(false));
                            None
                        }
                    }
                });
            (
                statement,
                statement
                    .initializer
                    .as_ref()
                    .ok()
                    .map(ExpressionEvaluation::new),
                capture,
            )
        };
        self.in_progress.borrow_mut().insert(binding_id.to_owned());
        let mut frames = self
            .suspended_frames
            .borrow_mut()
            .take()
            .unwrap_or_else(|| vec![frame(statement)]);
        loop {
            let (statement, expression, capture) = frames
                .last_mut()
                .expect("root frame remains until completion");
            let _consumer = state
                .actual_reads
                .enter("binding", &endpoint(&statement.binding_id));
            let _generated_read_consumer = state
                .generated_read_availability
                .enter_binding(&statement.binding_id);
            let environment = ResolvingEnvironment {
                resolver: self,
                state,
                source_order: statement.source_order as f64,
                local_binding_id: None,
                local_binding: None,
                local_bindings: None,
                record_map_context: None,
            };
            let evaluation = if let Some(expression) = expression {
                if let Some(capture) = capture.as_mut() {
                    expression.resume_with_observer(&environment, &mut |node, evaluation| {
                        capture.observe(node, evaluation);
                    })
                } else {
                    expression.resume(&environment)
                }
            } else {
                Some(ScalarEvaluation::Error {
                    r#type: statement.declared_type.clone(),
                    issue_code: statement
                        .initializer
                        .as_ref()
                        .expect_err("invalid initializer")
                        .clone(),
                    binding_id: Some(statement.binding_id.clone()),
                    context: None,
                })
            };
            let Some(evaluation) = evaluation else {
                if self.has_geometry_materialization_demand() {
                    *self.suspended_frames.borrow_mut() = Some(frames);
                    return unavailable_binding(binding_id);
                }
                let dependency = self
                    .deferred_binding
                    .borrow_mut()
                    .take()
                    .expect("suspended binding lookup");
                let dependency_statement = self.statement_by_binding_id[dependency.as_str()];
                self.in_progress.borrow_mut().insert(dependency);
                frames.push(frame(dependency_statement));
                continue;
            };
            let evaluation = result_for_declared_type(
                evaluation,
                &statement.declared_type,
                &statement.binding_id,
            );
            if state.schedule_journal.is_some() {
                if let Some(owner) = statement
                    .iteration_owner_binding_id
                    .as_ref()
                    .filter(|_| self.iteration.is_some())
                {
                    let mut observations = self.local_schedule_observations.borrow_mut();
                    if observations.len() < 100_000 {
                        observations.push(json!({
                            "bindingId": statement.binding_id, "ownerBindingId": owner,
                            "sourceOrder": statement.source_order, "evaluation": scalar_evaluation_json(&evaluation),
                            "transient": is_transient_unavailable_evaluation(&evaluation),
                        }));
                    } else {
                        self.local_schedule_overflow.set(true);
                    }
                }
            }
            self.in_progress.borrow_mut().remove(&statement.binding_id);
            if is_transient_unavailable_evaluation(&evaluation) {
                self.request_results
                    .borrow_mut()
                    .insert(statement.binding_id.clone(), evaluation.clone());
            } else {
                self.cache
                    .borrow_mut()
                    .insert(statement.binding_id.clone(), evaluation.clone());
                if matches!(evaluation, ScalarEvaluation::Ok { .. })
                    || capture
                        .as_ref()
                        .is_some_and(InspectionFrame::is_loop_occurrence)
                {
                    if let Some(capture) = capture.take() {
                        #[cfg(test)]
                        super::inspection::record_test_count(2);
                        *self.inspection.borrow_mut() = Some(capture);
                    }
                }
            }
            frames.pop();
            if frames.is_empty() {
                self.request_results.borrow_mut().clear();
                return evaluation;
            }
        }
    }

    fn resolve_collection_presence_with_bindings(
        &self,
        collection_value_id: &str,
        state: &EvaluationState,
        seen: &mut HashSet<String>,
        local_bindings: &HashMap<BindingId, ScalarEvaluation>,
    ) -> Result<Option<bool>, ScalarEvaluation> {
        if !seen.insert(collection_value_id.to_owned()) {
            return Ok(None);
        }
        let value = self
            .program
            .collection_values
            .iter()
            .find(|candidate| candidate.value_id == collection_value_id);
        let Some(value) = value else {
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
                &ResolvingEnvironment {
                    resolver: self,
                    state,
                    source_order: *source_order,
                    local_binding_id: None,
                    local_binding: None,
                    local_bindings: Some(local_bindings),
                    record_map_context: None,
                },
            )
            .map(|_| Some(true)),
            ValidatedScalarProgramCollectionValue::Alias(target)
            | ValidatedScalarProgramCollectionValue::GeometryMapCardinality(target) => {
                self.resolve_collection_presence_with_bindings(target, state, seen, local_bindings)
            }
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
            ),
            ValidatedScalarProgramCollectionValue::If {
                condition,
                then_value_id,
                else_value_id,
                source_order,
            } => {
                let environment = ResolvingEnvironment {
                    resolver: self,
                    state,
                    source_order: *source_order,
                    local_binding_id: None,
                    local_binding: None,
                    local_bindings: Some(local_bindings),
                    record_map_context: None,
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
                let environment = ResolvingEnvironment {
                    resolver: self,
                    state,
                    source_order: *source_order,
                    local_binding_id: None,
                    local_binding: None,
                    local_bindings: Some(local_bindings),
                    record_map_context: None,
                };
                let selected = select_collection_match_arm(
                    scrutinee,
                    evaluate_typed_expression(scrutinee, &environment),
                    arms,
                )
                .map_err(|error| match error {
                    ScalarEvaluation::Error {
                        issue_code,
                        binding_id,
                        context,
                        ..
                    } => ScalarEvaluation::Error {
                        r#type: ScalarType::Boolean,
                        issue_code,
                        binding_id,
                        context,
                    },
                    success => success,
                })?;
                let mut branch_bindings = local_bindings.clone();
                if let Some((binding_id, value)) = selected.local_binding {
                    branch_bindings.insert(binding_id, value);
                }
                self.resolve_collection_presence_with_bindings(
                    &selected.arm.value_id,
                    state,
                    seen,
                    &branch_bindings,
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
            )? {
                Some(true) => Ok(Some(true)),
                Some(false) => self.resolve_collection_presence_with_bindings(
                    right_value_id,
                    state,
                    seen,
                    local_bindings,
                ),
                None => Ok(None),
            },
        }
    }

    /// Walks `program.statements` in array order and pulls each value from
    /// the stable-result memoized resolver, producing the
    /// same `computed_scalar_bindings` shape/order the original one-shot
    /// implementation did - independent of whatever order (if any) the
    /// caller's own per-element loop resolved bindings in beforehand.
    pub(crate) fn finalize(&self, state: &mut EvaluationState) -> Vec<Value> {
        self.finalize_with_demand(state, |_| true)
    }

    pub(crate) fn finalize_with_demand(
        &self,
        state: &mut EvaluationState,
        demanded: impl Fn(&str) -> bool,
    ) -> Vec<Value> {
        let mut output = Vec::new();
        for statement in &self.program.statements {
            if statement.iteration_owner_binding_id.is_some() || !demanded(&statement.binding_id) {
                continue;
            }
            let evaluation =
                crate::evaluation::scalar_expression_runtime::drive_expression_geometry_demands(
                    self,
                    state,
                    |state| {
                        let evaluation = self.resolve(&statement.binding_id, state);
                        (!self.has_geometry_materialization_demand()).then_some(evaluation)
                    },
                );
            output.push(json!({
                "bindingId": statement.binding_id,
                "evaluation": scalar_evaluation_json(&evaluation),
            }));
        }
        output
    }

    fn resolve_record_field_with_seen(
        &self,
        collection_value_id: &str,
        lookup: RecordFieldLookup<'_>,
        state: &EvaluationState,
        seen: &mut HashSet<String>,
        local_bindings: &HashMap<BindingId, ScalarEvaluation>,
    ) -> ScalarEvaluation {
        let RecordFieldLookup {
            index,
            field,
            collection_length,
        } = lookup;
        if !index.is_finite()
            || index.fract() != 0.0
            || index < 0.0
            || collection_length.is_some_and(|length| index >= length)
        {
            return ScalarEvaluation::Error {
                r#type: field.r#type.clone(),
                issue_code: "evaluation-collection-index-invalid".to_owned(),
                binding_id: None,
                context: None,
            };
        }
        let mut current = collection_value_id;
        let mut current_local_bindings = local_bindings.clone();
        loop {
            if !seen.insert(current.to_owned()) {
                return unavailable_binding(current);
            }
            let Some(value) = self
                .program
                .collection_values
                .iter()
                .find(|value| value.value_id == current)
            else {
                return unavailable_binding(current);
            };
            if let ValidatedScalarProgramCollectionValue::RecordField {
                source_value_id,
                field: source_field,
                ..
            } = &value.value
            {
                if !record_field_path_matches(
                    &source_field.record_statement_id,
                    source_field.field_index,
                    source_field.field_path.as_deref(),
                    field,
                ) {
                    return unavailable_binding(current);
                }
                current = source_value_id;
                continue;
            }
            match &value.value {
                ValidatedScalarProgramCollectionValue::LoopMemberRecord { .. } => {
                    return super::super::loop_member_runtime::unavailable(&field.r#type)
                }
                ValidatedScalarProgramCollectionValue::Alias(target)
                | ValidatedScalarProgramCollectionValue::GeometryMapCardinality(target) => {
                    current = target
                }
                ValidatedScalarProgramCollectionValue::None => {
                    return unavailable_binding(current);
                }
                ValidatedScalarProgramCollectionValue::Literal(members) => {
                    if let Some(ValidatedScalarProgramCollectionMember::RecordReference {
                        type_identity,
                        target_value_id,
                        ..
                    }) = members.get(index as usize)
                    {
                        if !record_type_identity_matches(type_identity, field) {
                            return unavailable_binding(current);
                        }
                        return self.resolve_record_field_with_seen(
                            target_value_id,
                            RecordFieldLookup {
                                index: 0.0,
                                field,
                                collection_length: Some(1.0),
                            },
                            state,
                            seen,
                            &current_local_bindings,
                        );
                    }
                    let Some(ValidatedScalarProgramCollectionMember::Record {
                        type_identity,
                        fields,
                    }) = members.get(index as usize)
                    else {
                        return unavailable_binding(current);
                    };
                    if !record_type_identity_matches(type_identity, field) {
                        return unavailable_binding(current);
                    }
                    let Some(member_field) = fields
                        .iter()
                        .find(|candidate| record_field_matches(candidate, field))
                    else {
                        return unavailable_binding(current);
                    };
                    let result = result_for_declared_type(
                        current_local_bindings
                            .get(&member_field.binding_id)
                            .cloned()
                            .unwrap_or_else(|| self.resolve(&member_field.binding_id, state)),
                        &member_field.r#type,
                        &member_field.binding_id,
                    );
                    return record_field_result(result, field);
                }
                ValidatedScalarProgramCollectionValue::RecordMap {
                    source_value_id,
                    binder_fields,
                    fields,
                    source_order,
                    source_type_identity,
                    result_type_identity,
                } => {
                    if !binder_fields.iter().all(|candidate| {
                        let root = candidate
                            .field_path
                            .as_deref()
                            .and_then(|path| path.first())
                            .map(|entry| entry.record_statement_id.as_str())
                            .unwrap_or(candidate.record_statement_id.as_str());
                        root == source_type_identity
                    }) || !fields.iter().all(|candidate| {
                        let root = candidate
                            .field_path
                            .as_deref()
                            .and_then(|path| path.first())
                            .map(|entry| entry.record_statement_id.as_str())
                            .unwrap_or(candidate.record_statement_id.as_str());
                        root == result_type_identity
                    }) || !record_type_identity_matches(result_type_identity, field)
                    {
                        return unavailable_binding(current);
                    }
                    let Some(mapped_field) = fields.iter().find(|candidate| {
                        record_field_path_matches(
                            &candidate.record_statement_id,
                            candidate.field_index,
                            candidate.field_path.as_deref(),
                            field,
                        )
                    }) else {
                        return unavailable_binding(current);
                    };
                    let record_map_context = ScalarRecordMapBinderContext::new(
                        source_value_id,
                        index,
                        binder_fields,
                        seen,
                    );
                    let environment = ResolvingEnvironment {
                        resolver: self,
                        state,
                        source_order: *source_order as f64,
                        local_binding_id: None,
                        local_binding: None,
                        local_bindings: Some(&current_local_bindings),
                        record_map_context: Some(&record_map_context),
                    };
                    let result = result_for_declared_type(
                        evaluate_typed_expression(&mapped_field.body, &environment),
                        &mapped_field.r#type,
                        current,
                    );
                    return record_field_result(result, field);
                }
                ValidatedScalarProgramCollectionValue::If {
                    condition,
                    then_value_id,
                    else_value_id,
                    source_order,
                } => {
                    let environment = ResolvingEnvironment {
                        resolver: self,
                        state,
                        source_order: *source_order,
                        local_binding_id: None,
                        local_binding: None,
                        local_bindings: Some(&current_local_bindings),
                        record_map_context: None,
                    };
                    current = match evaluate_typed_expression(condition, &environment) {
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
                        _ => return runtime_value_type_mismatch(field.r#type.clone()),
                    };
                }
                ValidatedScalarProgramCollectionValue::Match {
                    scrutinee,
                    arms,
                    source_order,
                } => {
                    let environment = ResolvingEnvironment {
                        resolver: self,
                        state,
                        source_order: *source_order,
                        local_binding_id: None,
                        local_binding: None,
                        local_bindings: Some(&current_local_bindings),
                        record_map_context: None,
                    };
                    let selected = match select_collection_match_arm(
                        scrutinee,
                        evaluate_typed_expression(scrutinee, &environment),
                        arms,
                    ) {
                        Ok(selected) => selected,
                        Err(error) => return result_for_scalar_type(error, &field.r#type),
                    };
                    if let Some((binding_id, value)) = selected.local_binding {
                        current_local_bindings.insert(binding_id, value);
                    }
                    current = &selected.arm.value_id;
                }
                ValidatedScalarProgramCollectionValue::RecordField { .. }
                | ValidatedScalarProgramCollectionValue::Range { .. }
                | ValidatedScalarProgramCollectionValue::Map { .. } => {
                    return unavailable_binding(current);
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
                        &current_local_bindings,
                    ) {
                        Ok(present) => present,
                        Err(error) => return result_for_scalar_type(error, &field.r#type),
                    };
                    current = match left_present {
                        Some(true) => left_value_id,
                        Some(false) => right_value_id,
                        None => return unavailable_binding(current),
                    };
                }
            }
        }
    }

    pub(crate) fn resolve_collection_index(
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
        )
    }

    fn resolve_collection_index_with_bindings(
        &self,
        collection_value_id: &str,
        index: f64,
        element_type: &ScalarType,
        collection_length: Option<f64>,
        state: &EvaluationState,
        local_bindings: &HashMap<BindingId, ScalarEvaluation>,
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
        let mut current = collection_value_id;
        let mut seen = HashSet::new();
        let member = loop {
            if !seen.insert(current.to_owned()) {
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
                    current = target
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
                        &ResolvingEnvironment {
                            resolver: self,
                            state,
                            source_order: *source_order,
                            local_binding_id: None,
                            local_binding: None,
                            local_bindings: Some(local_bindings),
                            record_map_context: None,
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
                    let source = self.resolve_collection_index_with_bindings(
                        source_value_id,
                        index,
                        source_element_type,
                        None,
                        state,
                        local_bindings,
                    );
                    let ScalarEvaluation::Ok { .. } = source else {
                        return source;
                    };
                    let mut map_bindings = local_bindings.clone();
                    map_bindings.insert(binder_id.clone(), source.clone());
                    let environment = ResolvingEnvironment {
                        resolver: self,
                        state,
                        source_order: *source_order as f64,
                        local_binding_id: None,
                        local_binding: None,
                        local_bindings: Some(&map_bindings),
                        record_map_context: None,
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
                    return self.resolve_record_field_with_seen(
                        source_value_id,
                        RecordFieldLookup {
                            index,
                            field,
                            collection_length,
                        },
                        state,
                        &mut HashSet::new(),
                        local_bindings,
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
                    let environment = ResolvingEnvironment {
                        resolver: self,
                        state,
                        source_order: *source_order,
                        local_binding_id: None,
                        local_binding: None,
                        local_bindings: Some(local_bindings),
                        record_map_context: None,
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
                        _ => return runtime_value_type_mismatch(element_type.clone()),
                    };
                    return self.resolve_collection_index_with_bindings(
                        selected,
                        index,
                        element_type,
                        None,
                        state,
                        local_bindings,
                    );
                }
                ValidatedScalarProgramCollectionValue::Match {
                    scrutinee,
                    arms,
                    source_order,
                } => {
                    let environment = ResolvingEnvironment {
                        resolver: self,
                        state,
                        source_order: *source_order,
                        local_binding_id: None,
                        local_binding: None,
                        local_bindings: Some(local_bindings),
                        record_map_context: None,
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
                    return self.resolve_collection_index_with_bindings(
                        &selected.arm.value_id,
                        index,
                        element_type,
                        None,
                        state,
                        &branch_bindings,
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
                    return self.resolve_collection_index_with_bindings(
                        selected,
                        index,
                        element_type,
                        None,
                        state,
                        local_bindings,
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
                local_bindings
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
                issue_code: "evaluation-runtime-value-type-mismatch".to_owned(),
                binding_id: None,
                context: None,
            },
            error @ ScalarEvaluation::Error { .. } => error,
        }
    }

    pub(crate) fn resolve_collection_length(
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
        )
        .ok()
        .flatten()
    }

    fn resolve_collection_length_with_bindings(
        &self,
        collection_value_id: &str,
        state: &EvaluationState,
        seen: &mut HashSet<String>,
        local_bindings: &HashMap<BindingId, ScalarEvaluation>,
    ) -> Result<Option<f64>, ScalarEvaluation> {
        let Some(value) = self
            .program
            .collection_values
            .iter()
            .find(|value| value.value_id == collection_value_id)
        else {
            return Ok(lookup_geometry_collection_length(
                state,
                self,
                collection_value_id,
                seen,
            ));
        };
        if !seen.insert(collection_value_id.to_owned()) {
            return Ok(None);
        }
        match &value.value {
            ValidatedScalarProgramCollectionValue::LoopMemberRecord { .. } => Err(
                super::super::loop_member_runtime::unavailable(&ScalarType::Number),
            ),
            ValidatedScalarProgramCollectionValue::None => Ok(None),
            ValidatedScalarProgramCollectionValue::Literal(members) => {
                Ok(Some(members.len() as f64))
            }
            ValidatedScalarProgramCollectionValue::Range {
                bounds,
                source_order,
            } => evaluate_collection_range(
                bounds,
                &ResolvingEnvironment {
                    resolver: self,
                    state,
                    source_order: *source_order,
                    local_binding_id: None,
                    local_binding: None,
                    local_bindings: Some(local_bindings),
                    record_map_context: None,
                },
            )
            .map(|values| Some(values.len() as f64)),
            ValidatedScalarProgramCollectionValue::Alias(target)
            | ValidatedScalarProgramCollectionValue::GeometryMapCardinality(target) => {
                self.resolve_collection_length_with_bindings(target, state, seen, local_bindings)
            }
            ValidatedScalarProgramCollectionValue::Map {
                source_value_id, ..
            } => self.resolve_collection_length_with_bindings(
                source_value_id,
                state,
                seen,
                local_bindings,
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
            ),
            ValidatedScalarProgramCollectionValue::If {
                condition,
                then_value_id,
                else_value_id,
                source_order,
            } => {
                let environment = ResolvingEnvironment {
                    resolver: self,
                    state,
                    source_order: *source_order,
                    local_binding_id: None,
                    local_binding: None,
                    local_bindings: Some(local_bindings),
                    record_map_context: None,
                };
                match evaluate_typed_expression(condition, &environment) {
                    ScalarEvaluation::Ok {
                        value: ScalarValue::Boolean(true),
                        ..
                    } => self.resolve_collection_length_with_bindings(
                        then_value_id,
                        state,
                        seen,
                        local_bindings,
                    ),
                    ScalarEvaluation::Ok {
                        value: ScalarValue::Boolean(false),
                        ..
                    } => self.resolve_collection_length_with_bindings(
                        else_value_id,
                        state,
                        seen,
                        local_bindings,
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
                let environment = ResolvingEnvironment {
                    resolver: self,
                    state,
                    source_order: *source_order,
                    local_binding_id: None,
                    local_binding: None,
                    local_bindings: Some(local_bindings),
                    record_map_context: None,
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
                )?;
                match left_present {
                    Some(true) => self.resolve_collection_length_with_bindings(
                        left_value_id,
                        state,
                        seen,
                        local_bindings,
                    ),
                    Some(false) => self.resolve_collection_length_with_bindings(
                        right_value_id,
                        state,
                        seen,
                        local_bindings,
                    ),
                    None => Ok(None),
                }
            }
        }
    }
}

impl ScalarDocumentBindingResolver for ScalarBindingResolver<'_> {
    fn peek_binding(&self, binding_id: &str) -> Option<ScalarEvaluation> {
        self.cache.borrow().get(binding_id).cloned()
    }
    fn take_local_schedule_observations(&self) -> (Vec<Value>, bool) {
        (
            self.local_schedule_observations.take(),
            self.local_schedule_overflow.replace(false),
        )
    }

    fn inspect_retired_local(
        &self,
        address: &crate::evaluation::local_loop_inspection::LocalConstAddress,
        owner_binding_id: &str,
        byte_budget: usize,
    ) -> crate::evaluation::local_loop_inspection::Observed {
        use crate::evaluation::local_loop_inspection::Observed;
        let binding = &address.selector.binding_id;
        let Some(statement) = self.statement_by_binding_id.get(binding.as_str()) else {
            return Observed::Unproven;
        };
        if !self
            .iteration
            .as_ref()
            .is_some_and(|frame| frame.owner_binding_ids.contains(owner_binding_id))
            || statement.iteration_owner_binding_id.as_deref() != Some(owner_binding_id)
            || !statement
                .inspection_scope_id
                .as_deref()
                .is_some_and(|id| address.matches_lexical_scope(id, owner_binding_id))
            || !statement.initializer.as_ref().is_ok_and(|root| {
                address.matches(statement.source_order, &statement.declared_type, root)
            })
        {
            return Observed::Unproven;
        }
        if address.expression {
            address.observe_partial(
                self.cache.borrow().get(binding),
                self.inspection.borrow().as_ref(),
                self.local_probe_failure.get(),
            )
        } else {
            address.observe(self.cache.borrow().get(binding), byte_budget)
        }
    }

    fn defer_geometry_materialization(
        &self,
        demand: super::geometry_builtin_runtime::GeometryMaterializationDemand,
    ) {
        self.geometry_requests.request(demand);
    }
    fn has_geometry_materialization_demand(&self) -> bool {
        self.geometry_requests.is_pending()
            || self
                .iteration
                .as_ref()
                .is_some_and(|iteration| iteration.document.has_geometry_materialization_demand())
    }
    fn take_geometry_materialization_demand(
        &self,
    ) -> Option<super::geometry_builtin_runtime::GeometryMaterializationDemand> {
        self.geometry_requests.take().or_else(|| {
            self.iteration
                .as_ref()?
                .document
                .take_geometry_materialization_demand()
        })
    }

    fn refresh_geometry_materialization_occurrence(
        &self,
        occurrence: &crate::evaluation::types::GeometryValueOccurrence,
    ) {
        self.geometry_requests.refresh_frame_occurrence(occurrence);
        if let Some(iteration) = self.iteration.as_ref() {
            iteration
                .document
                .refresh_geometry_materialization_occurrence(occurrence);
        }
    }

    fn iteration_declaration_resolver<'frame>(
        &'frame self,
        owner_binding_ids: HashSet<BindingId>,
        binders: HashMap<BindingId, ScalarEvaluation>,
    ) -> Option<Box<dyn ScalarDocumentBindingResolver + 'frame>> {
        if !owner_binding_ids
            .iter()
            .any(|owner| self.iteration_owner_ids.contains(owner.as_str()))
        {
            return None;
        }
        Some(Box::new(ScalarBindingResolver::with_index(
            self.program,
            Rc::clone(&self.statement_by_binding_id),
            Rc::clone(&self.iteration_owner_ids),
            Some(IterationDeclarationFrame {
                document: self,
                owner_binding_ids,
                binders,
            }),
        )))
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
        )
    }

    fn resolve_optional_collection_member(
        &self,
        target: &ScalarExpressionResolvedOptionalMemberTarget,
        r#type: &ScalarType,
        state: &EvaluationState,
    ) -> ScalarEvaluation {
        let none = || ScalarEvaluation::Ok {
            r#type: r#type.clone(),
            value: ScalarValue::None,
        };
        match target {
            ScalarExpressionResolvedOptionalMemberTarget::CollectionLength {
                collection_value_id,
                ..
            } => match self.resolve_collection_presence_with_bindings(
                collection_value_id,
                state,
                &mut HashSet::new(),
                &HashMap::new(),
            ) {
                Ok(Some(false)) => none(),
                Ok(Some(true)) => match self.resolve_collection_length_with_bindings(
                    collection_value_id,
                    state,
                    &mut HashSet::new(),
                    &HashMap::new(),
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
                },
                Ok(None) => ScalarEvaluation::Error {
                    r#type: r#type.clone(),
                    issue_code: "evaluation-collection-property-unavailable".to_owned(),
                    binding_id: None,
                    context: None,
                },
                Err(error) => result_for_scalar_type(error, r#type),
            },
            ScalarExpressionResolvedOptionalMemberTarget::RecordField {
                collection_value_id,
                collection_length,
                field,
                ..
            } => match self.resolve_collection_presence_with_bindings(
                collection_value_id,
                state,
                &mut HashSet::new(),
                &HashMap::new(),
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
                                    ValidatedScalarProgramRecordFieldPathEntry {
                                        record_statement_id: statement_id.clone(),
                                        field_index: *field_index,
                                    }
                                })
                                .collect()
                        }),
                    };
                    let result = self.resolve_record_field_with_seen(
                        collection_value_id,
                        RecordFieldLookup {
                            index: 0.0,
                            field: &field,
                            collection_length: *collection_length,
                        },
                        state,
                        &mut HashSet::new(),
                        &HashMap::new(),
                    );
                    match result {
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
                        error @ ScalarEvaluation::Error { .. } => {
                            result_for_scalar_type(error, r#type)
                        }
                    }
                }
                Ok(None) => ScalarEvaluation::Error {
                    r#type: r#type.clone(),
                    issue_code: "evaluation-collection-index-unavailable".to_owned(),
                    binding_id: None,
                    context: None,
                },
                Err(error) => result_for_scalar_type(error, r#type),
            },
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

struct ResolvingEnvironment<'a, 'b, 'c, 'p> {
    resolver: &'a ScalarBindingResolver<'p>,
    state: &'b EvaluationState,
    source_order: f64,
    local_binding_id: Option<&'c str>,
    local_binding: Option<&'c ScalarEvaluation>,
    local_bindings: Option<&'c HashMap<BindingId, ScalarEvaluation>>,
    record_map_context: Option<&'c ScalarRecordMapBinderContext>,
}

impl ScalarEvaluationEnvironment for ResolvingEnvironment<'_, '_, '_, '_> {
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

    fn defer_geometry_materialization(
        &self,
        demand: super::geometry_builtin_runtime::GeometryMaterializationDemand,
    ) {
        self.resolver.defer_geometry_materialization(demand);
    }

    fn has_deferred_binding(&self) -> bool {
        self.resolver.deferred_binding.borrow().is_some()
            || self.resolver.has_geometry_materialization_demand()
    }
    fn lookup_binding(&self, binding_id: &str) -> ScalarEvaluation {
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
                let empty_local_bindings = HashMap::new();
                return self.resolver.resolve_record_field_with_seen(
                    &context.source_value_id,
                    RecordFieldLookup {
                        index: context.index,
                        field: &field,
                        collection_length: None,
                    },
                    self.state,
                    &mut seen,
                    self.local_bindings.unwrap_or(&empty_local_bindings),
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
        self.state.actual_reads.read("binding", binding_id);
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

    fn lookup_geometry_value_binder_property(
        &self,
        binder_id: &str,
        point_key: Option<&str>,
        property: &str,
        target_source_order: f64,
        property_type: &ScalarType,
    ) -> ScalarEvaluation {
        // The generic scalar declaration resolver owns just the active
        // lexical iteration. Do not use a document cache or an unrelated
        // geometry member for a field read.
        if !self
            .resolver
            .iteration
            .as_ref()
            .is_some_and(|frame| frame.owner_binding_ids.contains(binder_id))
        {
            return ScalarEvaluation::Error {
                r#type: property_type.clone(),
                issue_code: "evaluation-geometry-property-unavailable".to_owned(),
                binding_id: None,
                context: None,
            };
        }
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

    fn lookup_collection_index(
        &self,
        collection_value_id: &str,
        index: f64,
        element_type: &ScalarType,
        collection_length: Option<f64>,
        target_source_order: f64,
    ) -> ScalarEvaluation {
        self.resolver.resolve_collection_index(
            collection_value_id,
            index,
            element_type,
            collection_length,
            target_source_order,
            self.state,
        )
    }

    fn lookup_collection_length(&self, collection_value_id: &str) -> Option<f64> {
        self.resolver.resolve_collection_length(
            collection_value_id,
            self.state,
            &mut HashSet::new(),
        )
    }

    fn lookup_collection_length_evaluation(
        &self,
        collection_value_id: &str,
    ) -> Result<Option<f64>, ScalarEvaluation> {
        let empty_bindings = HashMap::new();
        self.resolver.resolve_collection_length_with_bindings(
            collection_value_id,
            self.state,
            &mut HashSet::new(),
            self.local_bindings.unwrap_or(&empty_bindings),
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
            ScalarExpressionResolvedOptionalMemberTarget::CollectionLength { .. }
            | ScalarExpressionResolvedOptionalMemberTarget::RecordField { .. } => self
                .resolver
                .resolve_optional_collection_member(target, r#type, self.state),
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
}

fn scalar_type_json(scalar_type: &ScalarType) -> Value {
    match scalar_type {
        ScalarType::Number => json!({ "kind": "number" }),
        ScalarType::String => json!({ "kind": "string" }),
        ScalarType::Boolean => json!({ "kind": "boolean" }),
        ScalarType::Choice { options } => json!({ "kind": "choice", "options": options }),
        ScalarType::Optional { value_type } => {
            json!({ "kind": "optional", "valueType": scalar_type_json(value_type) })
        }
    }
}

fn scalar_value_json(value: &ScalarValue) -> Value {
    match value {
        ScalarValue::Number(value) => json!({ "kind": "number", "value": value }),
        ScalarValue::String(value) => json!({ "kind": "string", "value": value }),
        ScalarValue::Boolean(value) => json!({ "kind": "boolean", "value": value }),
        ScalarValue::Choice { value, options } => {
            json!({ "kind": "choice", "value": value, "options": options })
        }
        ScalarValue::None => json!({ "kind": "none" }),
    }
}

pub(crate) fn scalar_evaluation_json(evaluation: &ScalarEvaluation) -> Value {
    match evaluation {
        ScalarEvaluation::Ok { r#type, value } => json!({
            "status": "ok",
            "type": scalar_type_json(r#type),
            "value": scalar_value_json(value),
        }),
        ScalarEvaluation::Error {
            r#type,
            issue_code,
            binding_id,
            context,
        } => {
            let mut value = json!({
                "status": "error",
                "type": scalar_type_json(r#type),
                "issueCode": issue_code,
            });
            if let Some(binding_id) = binding_id {
                value["bindingId"] = Value::String(binding_id.clone());
            }
            if let Some(context) = context {
                value["context"] = match context {
                    ScalarEvaluationErrorContext::GeometryBuiltinTarget {
                        target_element_id,
                        point_key,
                    } => {
                        let mut context = json!({
                            "kind": "geometryBuiltinTarget",
                            "targetElementId": target_element_id,
                        });
                        if let Some(point_key) = point_key {
                            context["pointKey"] = Value::String(point_key.clone());
                        }
                        context
                    }
                };
            }
            value
        }
    }
}
