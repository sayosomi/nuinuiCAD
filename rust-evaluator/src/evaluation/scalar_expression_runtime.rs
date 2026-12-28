//! Shared document runtime adapter for already-validated typed scalar
//! expressions. The expression evaluator remains pure; this module only
//! connects stable binding IDs and resolved geometry-property targets to the
//! current document evaluation state.

use super::numeric_expression::computed_reference_value;
use super::numeric_expression::parameter_value;
use super::scalars::{
    evaluate_typed_expression, evaluate_typed_expression_internal, ExpressionObserver,
    ScalarDocumentBindingResolver, ScalarEvaluation, ScalarEvaluationEnvironment,
    ScalarExpressionOptionalMemberReceiver, ScalarExpressionResolvedGeometryProperty,
    ScalarExpressionResolvedGeometryTarget, ScalarExpressionResolvedOptionalMemberTarget,
    ScalarType, ScalarValue, TypedBuiltinArgument, TypedScalarExpression,
};
use super::scalars::{GeometryBuiltinRuntimeError, GeometryBuiltinRuntimeTarget};
use super::types::{
    EvaluationState, GeometryInputCollectionNode, GeometryInputTarget, GeometryValueOccurrence,
};
use crate::evaluation::line_geometry_input::resolve_geometry_collection_endpoint_member;
use crate::evaluation::scalars::geometry_builtin_runtime;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

struct ResolverEnvironment<'a> {
    resolver: &'a dyn ScalarDocumentBindingResolver,
    state: &'a EvaluationState,
    current_source_order: Option<f64>,
    geometry_element_ids: Option<&'a HashMap<String, String>>,
}

/// Borrow the resolver already scoped to the current text evaluation frame.
pub(super) fn text_scalar_environment<'a>(
    resolver: &'a dyn ScalarDocumentBindingResolver,
    state: &'a EvaluationState,
) -> impl ScalarEvaluationEnvironment + 'a {
    ResolverEnvironment {
        resolver,
        state,
        current_source_order: None,
        geometry_element_ids: None,
    }
}

pub(crate) struct ForGroupGeometryPropertyRequest<'a, 'node> {
    pub(crate) current_element_ids: Option<&'a HashMap<String, String>>,
    pub(crate) template_element_id: &'a str,
    pub(crate) index: Option<&'node TypedScalarExpression>,
    pub(crate) point_key: Option<&'a str>,
    pub(crate) stage_path: Option<&'a [String]>,
    pub(crate) property: &'a str,
    pub(crate) target_source_order: f64,
    pub(crate) current_source_order: Option<f64>,
    pub(crate) property_type: &'a ScalarType,
}

fn unavailable_geometry_property(property_type: &ScalarType) -> ScalarEvaluation {
    ScalarEvaluation::Error {
        r#type: property_type.clone(),
        issue_code: "evaluation-geometry-property-unavailable".to_owned(),
        binding_id: None,
        context: None,
    }
}

pub(crate) fn for_group_occurrence_element_id(
    state: &EvaluationState,
    resolver: &dyn ScalarDocumentBindingResolver,
    template_element_id: &str,
    index: Option<&TypedScalarExpression>,
    target_source_order: f64,
    current_source_order: Option<f64>,
    stage_path: Option<&[String]>,
) -> Result<String, String> {
    for_group_occurrence_element_id_observed(
        state,
        resolver,
        GeneratedOccurrenceRead {
            template_element_id,
            index,
            target_source_order,
            current_source_order,
            stage_path,
        },
        None,
    )
}

struct GeneratedOccurrenceRead<'a, 'node> {
    template_element_id: &'a str,
    index: Option<&'node TypedScalarExpression>,
    target_source_order: f64,
    current_source_order: Option<f64>,
    stage_path: Option<&'a [String]>,
}

fn for_group_occurrence_element_id_observed<'node>(
    state: &EvaluationState,
    resolver: &dyn ScalarDocumentBindingResolver,
    request: GeneratedOccurrenceRead<'_, 'node>,
    observer: Option<&mut ExpressionObserver<'node, '_>>,
) -> Result<String, String> {
    let GeneratedOccurrenceRead {
        template_element_id,
        index,
        target_source_order,
        current_source_order,
        stage_path,
    } = request;
    let requires_dependency_proof =
        current_source_order.is_some_and(|source_order| target_source_order >= source_order);
    let stage = stage_path.unwrap_or_default();
    if requires_dependency_proof
        && !state
            .generated_read_availability
            .may_read(template_element_id, stage)
    {
        return Err("evaluation-collection-index-unavailable".to_owned());
    }
    if index.is_none() && !requires_dependency_proof {
        if let Some(runtime_id) = resolver.current_geometry_element_id(template_element_id) {
            state.actual_reads.read("element", &runtime_id);
            return Ok(runtime_id);
        }
    }
    let (row, ordinal) = for_group_occurrence_row(
        state,
        resolver,
        template_element_id,
        index,
        current_source_order,
        observer,
    )?;
    if !state
        .computed_geometry
        .contains_key(&row.generated_element_id)
        || (requires_dependency_proof
            && !state.generated_read_availability.allows_row(
                template_element_id,
                stage,
                row,
                ordinal,
            ))
    {
        return Err("evaluation-collection-index-unavailable".to_owned());
    }
    state
        .actual_reads
        .read("element", &row.generated_element_id);
    if let (Some(index), Some(inspection)) =
        (index, state.generated_occurrence_input_inspection.as_ref())
    {
        inspection.observe_scalar(index, template_element_id, &row.generated_element_id);
    }
    Ok(row.generated_element_id.clone())
}

fn for_group_occurrence_row<'a, 'node>(
    state: &'a EvaluationState,
    resolver: &dyn ScalarDocumentBindingResolver,
    template_element_id: &str,
    index: Option<&'node TypedScalarExpression>,
    current_source_order: Option<f64>,
    observer: Option<&mut ExpressionObserver<'node, '_>>,
) -> Result<(&'a super::types::ForGroupGeneratedRow, usize), String> {
    let rows = super::generated_ordinal_rows::generated_ordinal_rows(
        state,
        resolver,
        template_element_id,
    )?;
    let ordinal = if let Some(index) = index {
        let evaluation = if let Some(observer) = observer {
            evaluate_typed_expression_internal(
                index,
                &ResolverEnvironment {
                    resolver,
                    state,
                    current_source_order,
                    geometry_element_ids: None,
                },
                Some(observer),
            )
        } else {
            evaluate_document_typed_expression(index, resolver, state, current_source_order)
        };
        match evaluation {
            ScalarEvaluation::Ok {
                value: ScalarValue::Number(value),
                ..
            } if value.is_finite() && value.fract() == 0.0 && value >= 0.0 => value as usize,
            ScalarEvaluation::Error { issue_code, .. } => return Err(issue_code),
            ScalarEvaluation::Ok { .. } => {
                return Err("evaluation-collection-index-invalid".to_owned())
            }
        }
    } else if state
        .for_group_expected_occurrence_count_by_template_id
        .get(template_element_id)
        .copied()
        .unwrap_or(rows.len())
        == 1
        && rows.len() == 1
    {
        0
    } else {
        return Err("evaluation-collection-index-unavailable".to_owned());
    };
    rows.get(ordinal)
        .map(|row| (*row, ordinal))
        .ok_or_else(|| "evaluation-collection-index-invalid".to_owned())
}

pub(crate) fn lookup_for_group_geometry_property(
    state: &EvaluationState,
    resolver: &dyn ScalarDocumentBindingResolver,
    request: ForGroupGeometryPropertyRequest<'_, '_>,
) -> ScalarEvaluation {
    lookup_for_group_geometry_property_observed(state, resolver, request, None)
}

pub(crate) fn lookup_for_group_geometry_property_observed<'node>(
    state: &EvaluationState,
    resolver: &dyn ScalarDocumentBindingResolver,
    request: ForGroupGeometryPropertyRequest<'_, 'node>,
    observer: Option<&mut ExpressionObserver<'node, '_>>,
) -> ScalarEvaluation {
    lookup_generated_property(state, resolver, request, observer)
}

fn lookup_generated_property<'node>(
    state: &EvaluationState,
    resolver: &dyn ScalarDocumentBindingResolver,
    request: ForGroupGeometryPropertyRequest<'_, 'node>,
    observer: Option<&mut ExpressionObserver<'node, '_>>,
) -> ScalarEvaluation {
    if request
        .property
        .starts_with("binding:numeric-construction-input:")
    {
        let result = for_group_occurrence_row(
            state,
            resolver,
            request.template_element_id,
            request.index,
            request.current_source_order,
            None,
        )
        .and_then(|(row, _)| {
            state
                .generated_input_values
                .get(&(row.for_group_id.clone(), row.iteration_index))
                .and_then(|values| values.get(request.property))
                .cloned()
                .ok_or_else(|| "evaluation-collection-index-unavailable".to_owned())
        });
        return result.unwrap_or_else(|issue_code| ScalarEvaluation::Error {
            r#type: ScalarType::Number,
            issue_code,
            binding_id: Some(request.property.to_owned()),
            context: None,
        });
    }
    let current_id = request
        .current_element_ids
        .filter(|_| request.index.is_none())
        .and_then(|ids| ids.get(request.template_element_id));
    let generated_id = if let Some(id) = current_id {
        id.clone()
    } else {
        match for_group_occurrence_element_id_observed(
            state,
            resolver,
            GeneratedOccurrenceRead {
                template_element_id: request.template_element_id,
                index: request.index,
                target_source_order: request.target_source_order,
                current_source_order: request.current_source_order,
                stage_path: request.stage_path,
            },
            observer,
        ) {
            Ok(id) => id,
            Err(issue_code) => {
                return ScalarEvaluation::Error {
                    r#type: request.property_type.clone(),
                    issue_code,
                    binding_id: None,
                    context: None,
                }
            }
        }
    };
    if request.point_key.is_some() {
        let Some(geometry) =
            geometry_builtin_runtime::selected_geometry(state, &generated_id, request.stage_path)
        else {
            return unavailable_geometry_property(request.property_type);
        };
        let Some(point) = request
            .point_key
            .and_then(|key| super::point_anchor::resolve_derived_point(geometry, key, state))
        else {
            return unavailable_geometry_property(request.property_type);
        };
        let value = match request.property {
            "x" => Some(point.x),
            "y" => Some(point.y),
            _ => None,
        };
        return value
            .map(|value| ScalarEvaluation::Ok {
                r#type: ScalarType::Number,
                value: ScalarValue::Number(value),
            })
            .unwrap_or_else(|| unavailable_geometry_property(request.property_type));
    }
    lookup_geometry_property_with_resolver(
        state,
        Some(resolver),
        &generated_id,
        request.stage_path,
        request.property,
        request.property_type,
    )
}

pub(crate) fn resolve_for_group_geometry_builtin_target(
    state: &EvaluationState,
    resolver: &dyn ScalarDocumentBindingResolver,
    current_source_order: f64,
    target: &super::scalars::ScalarExpressionResolvedGeometryTarget,
) -> Result<super::scalars::GeometryBuiltinRuntimeTarget, super::scalars::GeometryBuiltinRuntimeError>
{
    resolve_for_group_geometry_target_with_mode(
        state,
        resolver,
        current_source_order,
        target,
        geometry_builtin_runtime::GeometryBuiltinTargetResolutionMode::StrictBuiltinArgument,
        None,
        None,
    )
}

pub(crate) fn resolve_for_group_geometry_builtin_target_observed<'node>(
    state: &EvaluationState,
    resolver: &dyn ScalarDocumentBindingResolver,
    current_source_order: f64,
    target: &ScalarExpressionResolvedGeometryTarget,
    index: &'node TypedScalarExpression,
    observer: &mut ExpressionObserver<'node, '_>,
) -> Result<GeometryBuiltinRuntimeTarget, GeometryBuiltinRuntimeError> {
    resolve_for_group_geometry_target_with_mode(
        state,
        resolver,
        current_source_order,
        target,
        geometry_builtin_runtime::GeometryBuiltinTargetResolutionMode::StrictBuiltinArgument,
        Some((index, observer)),
        None,
    )
}

pub(crate) fn resolve_for_group_geometry_carry_target(
    state: &EvaluationState,
    resolver: &dyn ScalarDocumentBindingResolver,
    current_source_order: f64,
    target: &super::scalars::ScalarExpressionResolvedGeometryTarget,
) -> Result<super::scalars::GeometryBuiltinRuntimeTarget, super::scalars::GeometryBuiltinRuntimeError>
{
    resolve_for_group_geometry_target_with_mode(
        state,
        resolver,
        current_source_order,
        target,
        geometry_builtin_runtime::GeometryBuiltinTargetResolutionMode::ImmutableCarryValue,
        None,
        None,
    )
}

pub(crate) fn resolve_for_group_geometry_carry_target_with_receipt(
    state: &EvaluationState,
    resolver: &dyn ScalarDocumentBindingResolver,
    current_source_order: f64,
    target: &super::scalars::ScalarExpressionResolvedGeometryTarget,
    observed_target: &mut Option<Value>,
) -> Result<GeometryBuiltinRuntimeTarget, GeometryBuiltinRuntimeError> {
    resolve_for_group_geometry_target_with_mode(
        state,
        resolver,
        current_source_order,
        target,
        geometry_builtin_runtime::GeometryBuiltinTargetResolutionMode::ImmutableCarryValue,
        None,
        Some(observed_target),
    )
}

pub(crate) fn resolve_loop_member_geometry_snapshot<'a, 'node>(
    state: &'a EvaluationState,
    resolver: &dyn ScalarDocumentBindingResolver,
    current_source_order: f64,
    target: &ScalarExpressionResolvedGeometryTarget,
    observed_index: Option<(
        &'node TypedScalarExpression,
        &mut ExpressionObserver<'node, '_>,
    )>,
) -> Result<Option<&'a Value>, GeometryBuiltinRuntimeError> {
    let Some((runtime, projection)) = target.loop_member.as_deref() else {
        return Err(GeometryBuiltinRuntimeError::Unavailable);
    };
    let evaluated = if let Some((index, observer)) = observed_index {
        Some(evaluate_typed_expression_internal(
            index,
            &ResolverEnvironment {
                resolver,
                state,
                current_source_order: Some(current_source_order),
                geometry_element_ids: None,
            },
            Some(observer),
        ))
    } else {
        target.for_group_index.as_deref().map(|index| {
            evaluate_document_typed_expression(index, resolver, state, Some(current_source_order))
        })
    };
    let ordinal = match evaluated {
        None => None,
        Some(ScalarEvaluation::Ok {
            value: ScalarValue::Number(value),
            ..
        }) if value.is_finite()
            && value >= 0.0
            && value.fract() == 0.0
            && value <= 9_007_199_254_740_991.0 =>
        {
            Some(value as usize)
        }
        Some(ScalarEvaluation::Error { issue_code, .. }) => {
            return Err(GeometryBuiltinRuntimeError::EvaluationIssue(issue_code))
        }
        _ => return Err(GeometryBuiltinRuntimeError::CollectionIndexInvalid),
    };
    super::loop_member_runtime::lookup_geometry_snapshot(
        state, resolver, runtime, projection, ordinal,
    )
    .map_err(|code| {
        if code == "evaluation-collection-index-invalid" {
            GeometryBuiltinRuntimeError::CollectionIndexInvalid
        } else {
            GeometryBuiltinRuntimeError::CollectionIndexUnavailable
        }
    })
}

fn resolve_for_group_geometry_target_with_mode<'node>(
    state: &EvaluationState,
    resolver: &dyn ScalarDocumentBindingResolver,
    current_source_order: f64,
    target: &super::scalars::ScalarExpressionResolvedGeometryTarget,
    mode: geometry_builtin_runtime::GeometryBuiltinTargetResolutionMode,
    observed_index: Option<(
        &'node TypedScalarExpression,
        &mut ExpressionObserver<'node, '_>,
    )>,
    observed_target: Option<&mut Option<Value>>,
) -> Result<super::scalars::GeometryBuiltinRuntimeTarget, super::scalars::GeometryBuiltinRuntimeError>
{
    let resolve_target = match mode {
        geometry_builtin_runtime::GeometryBuiltinTargetResolutionMode::StrictBuiltinArgument => {
            super::scalars::resolve_geometry_builtin_target
        }
        geometry_builtin_runtime::GeometryBuiltinTargetResolutionMode::ImmutableCarryValue => {
            geometry_builtin_runtime::resolve_geometry_carry_target
        }
    };
    if let Some((_, projection)) = target.loop_member.as_deref() {
        let geometry = resolve_loop_member_geometry_snapshot(
            state,
            resolver,
            current_source_order,
            target,
            observed_index,
        )?
        .ok_or(GeometryBuiltinRuntimeError::Unavailable)?;
        let mut projected = target.clone();
        if target.geometry_type == super::scalars::GeometryInterfaceType::Point {
            projected.point_key = projection.geometry_point_key.clone();
        }
        return geometry_builtin_runtime::resolve_immutable_geometry_builtin_target(
            state, geometry, &projected, mode,
        );
    }
    if let Some(template_element_id) = target.for_group_template_element_id.as_deref() {
        let order = target
            .for_group_target_source_order
            .unwrap_or(target.statement_index);
        let generated_id = match observed_index {
            Some((index, observe)) => for_group_occurrence_element_id_observed(
                state,
                resolver,
                GeneratedOccurrenceRead {
                    template_element_id,
                    index: Some(index),
                    target_source_order: order,
                    current_source_order: Some(current_source_order),
                    stage_path: target.stage_path.as_deref(),
                },
                Some(observe),
            ),
            None => for_group_occurrence_element_id(
                state,
                resolver,
                template_element_id,
                target.for_group_index.as_deref(),
                order,
                Some(current_source_order),
                target.stage_path.as_deref(),
            ),
        }
        .map_err(|issue_code| match issue_code.as_str() {
            "evaluation-collection-index-invalid" => {
                super::scalars::GeometryBuiltinRuntimeError::CollectionIndexInvalid
            }
            "evaluation-collection-index-unavailable" => {
                super::scalars::GeometryBuiltinRuntimeError::CollectionIndexUnavailable
            }
            _ => super::scalars::GeometryBuiltinRuntimeError::EvaluationIssue(issue_code),
        })?;
        let mut bound = target.clone();
        bound.statement_id = generated_id;
        bound.statement_index = -1.0;
        bound.for_group_template_element_id = None;
        bound.for_group_target_source_order = None;
        bound.for_group_index = None;
        if let Some(observed) = observed_target {
            if state.schedule_journal.is_some() {
                *observed = Some(super::schedule_journal::resolved_geometry_target_receipt(
                    &bound, state,
                ));
            }
        }
        return resolve_target(state, current_source_order, &bound);
    }
    if mode == geometry_builtin_runtime::GeometryBuiltinTargetResolutionMode::StrictBuiltinArgument
    {
        let occurrence = target.geometry_value_occurrence.as_ref().or_else(|| {
            let binder = target.geometry_value_binder_id.as_ref()?;
            match state.geometry_value_binders.get(binder)? {
                GeometryInputTarget::GeometryValue { occurrence, .. } => Some(occurrence),
                _ => None,
            }
        });
        if let Some(demand) = occurrence.and_then(|occurrence| {
            lazy_geometry_value_demand(state, occurrence, current_source_order)
        }) {
            return Err(GeometryBuiltinRuntimeError::MaterializationDemand(demand));
        }
    }
    // Bare drawable targets (not bound values or explicit ordinal reads)
    // must capture the actual owner frame before their immutable value or
    // read receipt is produced. A stored binder is never remapped here.
    let bound;
    let target = if target.geometry_value_occurrence.is_none()
        && target.geometry_value_binder_id.is_none()
    {
        let id = resolver.capture_drawable_element_id(&target.statement_id);
        if id.as_ref() != target.statement_id {
            bound = ScalarExpressionResolvedGeometryTarget {
                statement_id: id.into_owned(),
                statement_index: -1.0,
                ..target.clone()
            };
            &bound
        } else {
            target
        }
    } else {
        target
    };
    if let Some(observed) = observed_target {
        if state.schedule_journal.is_some() {
            *observed = Some(super::schedule_journal::resolved_geometry_target_receipt(
                target, state,
            ));
        }
    }
    resolve_target(state, current_source_order, target)
}

#[derive(Debug)]
enum GeometryCollectionLengthLookup {
    Error(String),
    Unavailable,
    Absent,
    Present(f64),
}

fn geometry_collection_length_for_node(
    node: &GeometryInputCollectionNode,
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &EvaluationState,
    seen: &mut HashSet<String>,
) -> GeometryCollectionLengthLookup {
    match node {
        GeometryInputCollectionNode::CapturedMatch { bindings, branch } => {
            with_collection_lexical_bindings(state, bindings, || {
                geometry_collection_length_for_node(branch, resolver, state, seen)
            })
        }
        GeometryInputCollectionNode::None => GeometryCollectionLengthLookup::Absent,
        GeometryInputCollectionNode::Leaf { targets } => {
            GeometryCollectionLengthLookup::Present(targets.len() as f64)
        }
        GeometryInputCollectionNode::CarryReference {
            collection_value_id,
            ..
        } => lookup_geometry_collection_optional_length(state, resolver, collection_value_id, seen),
        GeometryInputCollectionNode::GeometryValueMap { source, .. } => match source {
            super::types::GeometryInputCollectionSource::Scalar {
                value_id,
                captured_members,
            } => {
                if let Some(values) = captured_members {
                    return GeometryCollectionLengthLookup::Present(values.len() as f64);
                }
                match resolver.resolve_collection_length_evaluation(
                    value_id,
                    state,
                    &mut HashSet::new(),
                ) {
                    Ok(Some(length)) => GeometryCollectionLengthLookup::Present(length),
                    Err(ScalarEvaluation::Error { issue_code, .. }) => {
                        GeometryCollectionLengthLookup::Error(issue_code)
                    }
                    _ => GeometryCollectionLengthLookup::Unavailable,
                }
            }
            super::types::GeometryInputCollectionSource::Value(value_id) => {
                lookup_geometry_collection_optional_length(state, resolver, value_id, seen)
            }
            super::types::GeometryInputCollectionSource::Node(node) => {
                geometry_collection_length_for_node(node, resolver, state, seen)
            }
        },
        GeometryInputCollectionNode::If {
            condition,
            source_order,
            then_branch,
            else_branch,
        } => match evaluate_document_typed_expression(
            condition,
            resolver,
            state,
            Some(*source_order),
        ) {
            ScalarEvaluation::Ok {
                value: ScalarValue::Boolean(true),
                ..
            } => geometry_collection_length_for_node(then_branch, resolver, state, seen),
            ScalarEvaluation::Ok {
                value: ScalarValue::Boolean(false),
                ..
            } => geometry_collection_length_for_node(else_branch, resolver, state, seen),
            _ => GeometryCollectionLengthLookup::Unavailable,
        },
        GeometryInputCollectionNode::Match {
            scrutinee,
            source_order,
            arms,
            scalar_binder_id,
            ..
        } => {
            let evaluation =
                evaluate_document_typed_expression(scrutinee, resolver, state, Some(*source_order));
            let Ok((label, bindings)) =
                super::line_geometry_input::geometry_collection_match_selection(
                    evaluation,
                    scalar_binder_id.as_deref(),
                )
            else {
                return GeometryCollectionLengthLookup::Unavailable;
            };
            arms.iter()
                .find(|(arm_label, _)| arm_label == &label)
                .map(|(_, branch)| {
                    with_collection_lexical_bindings(state, &bindings, || {
                        geometry_collection_length_for_node(branch, resolver, state, seen)
                    })
                })
                .unwrap_or(GeometryCollectionLengthLookup::Unavailable)
        }
        GeometryInputCollectionNode::Coalesce {
            left_branch,
            right_branch,
        } => match geometry_collection_length_for_node(left_branch, resolver, state, seen) {
            resolved @ (GeometryCollectionLengthLookup::Present(_)
            | GeometryCollectionLengthLookup::Error(_)) => resolved,
            GeometryCollectionLengthLookup::Absent
            | GeometryCollectionLengthLookup::Unavailable => {
                geometry_collection_length_for_node(right_branch, resolver, state, seen)
            }
        },
    }
}

fn lookup_geometry_collection_optional_length(
    state: &EvaluationState,
    resolver: &dyn ScalarDocumentBindingResolver,
    collection_value_id: &str,
    seen: &mut HashSet<String>,
) -> GeometryCollectionLengthLookup {
    if !seen.insert(collection_value_id.to_owned()) {
        return GeometryCollectionLengthLookup::Unavailable;
    }
    state
        .read_geometry_collection(collection_value_id)
        .map(|node| geometry_collection_length_for_node(node, resolver, state, seen))
        .unwrap_or(GeometryCollectionLengthLookup::Unavailable)
}

pub(crate) fn lookup_geometry_collection_node_length(
    node: &GeometryInputCollectionNode,
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &EvaluationState,
) -> Option<f64> {
    lookup_geometry_collection_node_length_result(node, resolver, state)
        .ok()
        .flatten()
}

pub(crate) fn lookup_geometry_collection_node_length_result(
    node: &GeometryInputCollectionNode,
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &EvaluationState,
) -> Result<Option<f64>, String> {
    match geometry_collection_length_for_node(node, resolver, state, &mut HashSet::new()) {
        GeometryCollectionLengthLookup::Present(length) => Ok(Some(length)),
        GeometryCollectionLengthLookup::Error(issue_code) => Err(issue_code),
        GeometryCollectionLengthLookup::Absent | GeometryCollectionLengthLookup::Unavailable => {
            Ok(None)
        }
    }
}

pub(crate) fn resolve_geometry_collection_endpoint_target(
    state: &EvaluationState,
    resolver: &dyn ScalarDocumentBindingResolver,
    endpoint: &TypedBuiltinArgument,
    index: f64,
    current_source_order: Option<f64>,
    current_element_ids: Option<&HashMap<String, String>>,
) -> Result<GeometryBuiltinRuntimeTarget, GeometryBuiltinRuntimeError> {
    let TypedBuiltinArgument::GeometryCollectionArgument {
        collection_value_id,
        target_source_order,
        stage_path,
        expected_geometry_type,
        ..
    } = endpoint
    else {
        return Err(GeometryBuiltinRuntimeError::InvalidArgument);
    };
    if !index.is_finite() || index.fract() != 0.0 || index < 0.0 {
        return Err(GeometryBuiltinRuntimeError::CollectionIndexInvalid);
    }
    let node = state
        .read_geometry_collection(collection_value_id)
        .cloned()
        .ok_or(GeometryBuiltinRuntimeError::CollectionIndexUnavailable)?;
    // When cardinality is unavailable, let the selected source resolve so a
    // structured range error survives instead of becoming "index unavailable".
    if lookup_geometry_collection_node_length(node.as_ref(), resolver, state)
        .is_some_and(|length| index >= length)
    {
        return Err(GeometryBuiltinRuntimeError::CollectionIndexInvalid);
    }
    let (member, selected_match_bindings) = resolve_geometry_collection_endpoint_member(
        state,
        resolver,
        collection_value_id,
        index as usize,
        current_source_order,
    )
    .map_err(|issue_code| match issue_code.as_str() {
        "evaluation-collection-index-invalid" => {
            GeometryBuiltinRuntimeError::CollectionIndexInvalid
        }
        "evaluation-collection-index-unavailable" => {
            GeometryBuiltinRuntimeError::CollectionIndexUnavailable
        }
        _ => GeometryBuiltinRuntimeError::EvaluationIssue(issue_code),
    })?;
    if let GeometryInputTarget::CapturedUnavailable { issue_code, .. } = &member {
        return Err(GeometryBuiltinRuntimeError::EvaluationIssue(
            issue_code.clone(),
        ));
    }
    // Demand the selected source prerequisite first, retaining both lowered
    // programs and binder identities for a nested map. No other member is read.
    let mut selected = &member;
    while let GeometryInputTarget::GeometryValueMap {
        occurrence, source, ..
    } = selected
    {
        if let GeometryInputTarget::GeometryValueMap {
            occurrence: source_occurrence,
            ..
        } = source.as_ref()
        {
            if !state
                .computed_geometry_values
                .contains_key(source_occurrence)
                && !state
                    .geometry_value_errors
                    .iter()
                    .any(|error| error.occurrence == *source_occurrence)
            {
                selected = source;
                continue;
            }
        }
        if !state.computed_geometry_values.contains_key(occurrence)
            && !state
                .geometry_value_errors
                .iter()
                .any(|error| error.occurrence == *occurrence)
        {
            // Reuse the existing selected-target clone, preserving the map payload.
            return Err(GeometryBuiltinRuntimeError::MaterializationDemand(
                super::scalars::geometry_builtin_runtime::GeometryMaterializationDemand {
                    target: std::sync::Arc::new(
                        super::line_geometry_input::clone_selected_geometry_target(selected, state)
                            .map_err(GeometryBuiltinRuntimeError::EvaluationIssue)?,
                    ),
                    source_order: current_source_order.unwrap_or(*target_source_order),
                    captured_bindings: selected_match_bindings.clone(),
                },
            ));
        }
        break;
    }
    if let GeometryInputTarget::GeometryValue { occurrence, .. } = &member {
        if state.lazy_geometry_value_programs.contains_key(occurrence)
            && !state.computed_geometry_values.contains_key(occurrence)
            && !state
                .geometry_value_errors
                .iter()
                .any(|error| error.occurrence == *occurrence)
        {
            return Err(GeometryBuiltinRuntimeError::MaterializationDemand(
                super::scalars::geometry_builtin_runtime::GeometryMaterializationDemand {
                    target: std::sync::Arc::new(
                        super::line_geometry_input::clone_selected_geometry_target(&member, state)
                            .map_err(GeometryBuiltinRuntimeError::EvaluationIssue)?,
                    ),
                    source_order: current_source_order.unwrap_or(*target_source_order),
                    captured_bindings: selected_match_bindings.clone(),
                },
            ));
        }
    }
    if let GeometryInputTarget::Coordinate { anchor } = &member {
        if *expected_geometry_type != super::scalars::GeometryInterfaceType::Point {
            return Err(GeometryBuiltinRuntimeError::Unavailable);
        }
        let (x, y) = anchor
            .get("x")
            .and_then(Value::as_f64)
            .zip(anchor.get("y").and_then(Value::as_f64))
            .ok_or(GeometryBuiltinRuntimeError::Unavailable)?;
        return Ok(GeometryBuiltinRuntimeTarget::GeometryValuePoint { x, y });
    }
    let (statement_id, point_key, member_stage_path, geometry_value_occurrence) = match member {
        GeometryInputTarget::Drawable {
            element_id,
            point_key,
            stage_path,
            ..
        } => (element_id, point_key, stage_path, None),
        GeometryInputTarget::GeometryValue {
            occurrence,
            point_key,
            stage_path,
            ..
        } => (
            occurrence.source_statement_id.clone(),
            point_key,
            stage_path,
            Some(occurrence),
        ),
        GeometryInputTarget::GeometryValueMap {
            occurrence,
            point_key,
            ..
        } => (
            occurrence.source_statement_id.clone(),
            point_key,
            None,
            Some(occurrence),
        ),
        _ => return Err(GeometryBuiltinRuntimeError::CollectionIndexUnavailable),
    };
    // An ordinary selected drawable belongs to the active generated frame
    // just like a direct unindexed geometry reference. The resolver has
    // already established that exact template-to-occurrence mapping.
    let current_member_id = geometry_value_occurrence
        .is_none()
        .then(|| {
            current_element_ids
                .and_then(|ids| ids.get(&statement_id))
                .cloned()
                .or_else(|| resolver.current_geometry_element_id(&statement_id))
        })
        .flatten();
    let target = ScalarExpressionResolvedGeometryTarget {
        statement_index: if current_member_id.is_some() {
            -1.0
        } else {
            *target_source_order
        },
        statement_id: current_member_id.unwrap_or(statement_id),
        geometry_type: *expected_geometry_type,
        point_key,
        stage_path: stage_path.clone().or(member_stage_path),
        geometry_value_occurrence,
        geometry_value_binder_id: None,
        for_group_template_element_id: None,
        for_group_target_source_order: None,
        for_group_index: None,
        loop_member: None,
    };
    resolve_for_group_geometry_builtin_target(
        state,
        resolver,
        current_source_order.unwrap_or(*target_source_order),
        &target,
    )
}

pub(crate) fn lookup_geometry_collection_presence(
    state: &EvaluationState,
    resolver: &dyn ScalarDocumentBindingResolver,
    collection_value_id: &str,
    seen: &mut HashSet<String>,
) -> Option<bool> {
    match lookup_geometry_collection_optional_length(state, resolver, collection_value_id, seen) {
        GeometryCollectionLengthLookup::Absent => Some(false),
        GeometryCollectionLengthLookup::Present(_) => Some(true),
        GeometryCollectionLengthLookup::Unavailable | GeometryCollectionLengthLookup::Error(_) => {
            None
        }
    }
}

pub(crate) fn lookup_geometry_collection_length(
    state: &EvaluationState,
    resolver: &dyn ScalarDocumentBindingResolver,
    collection_value_id: &str,
    seen: &mut HashSet<String>,
) -> Option<f64> {
    match lookup_geometry_collection_optional_length(state, resolver, collection_value_id, seen) {
        GeometryCollectionLengthLookup::Present(length) => Some(length),
        GeometryCollectionLengthLookup::Absent
        | GeometryCollectionLengthLookup::Unavailable
        | GeometryCollectionLengthLookup::Error(_) => None,
    }
}

// Demand the same whole immutable occurrence for either a property or a
// geometry argument. Its declared interface comes from the compiler-owned
// lazy program; the materializer uses the currently running scalar frame.
fn lazy_geometry_value_demand(
    state: &EvaluationState,
    occurrence: &GeometryValueOccurrence,
    source_order: f64,
) -> Option<super::scalars::geometry_builtin_runtime::GeometryMaterializationDemand> {
    if state.computed_geometry_values.contains_key(occurrence)
        || state.explicit_none_geometry_values.contains(occurrence)
        || state
            .geometry_value_errors
            .iter()
            .any(|error| error.occurrence == *occurrence)
    {
        return None;
    }
    let geometry_type = state
        .lazy_geometry_value_programs
        .get(occurrence)?
        .get("declaredInterfaceType")?
        .as_str()?
        .to_owned();
    Some(
        super::scalars::geometry_builtin_runtime::GeometryMaterializationDemand {
            target: std::sync::Arc::new(GeometryInputTarget::GeometryValue {
                occurrence: occurrence.clone(),
                geometry_type,
                point_key: None,
                stage_path: None,
            }),
            source_order,
            captured_bindings: vec![],
        },
    )
}

// A direct construction operand has no suspended scalar expression. Use
// the existing resolver's per-frame request guard before entering the
// immutable materializer, so cycles and failures do not recurse indefinitely.
pub(crate) fn materialize_reached_geometry_value(
    state: &mut EvaluationState,
    resolver: &dyn ScalarDocumentBindingResolver,
    occurrence: &GeometryValueOccurrence,
    source_order: f64,
) {
    if let Some(demand) = lazy_geometry_value_demand(state, occurrence, source_order) {
        resolver.defer_geometry_materialization(demand);
        if let Some(demand) = resolver.take_geometry_materialization_demand() {
            with_lexical_geometry_bindings(state, demand.captured_bindings, |state| {
                let _ = super::line_geometry_input::materialize_geometry_input_target_for_geometry_value(
                    demand.target.as_ref(), resolver, state, demand.source_order,
                );
            });
        }
    }
}

#[allow(clippy::too_many_arguments)] // Matches the typed property read address plus its demand owner.
pub(crate) fn lookup_geometry_value_property(
    state: &EvaluationState,
    resolver: Option<&dyn ScalarDocumentBindingResolver>,
    occurrence: &GeometryValueOccurrence,
    point_key: Option<&str>,
    property: &str,
    target_source_order: f64,
    current_source_order: Option<f64>,
    property_type: &ScalarType,
) -> ScalarEvaluation {
    // Presence in the separate value store is the runtime source-order check.
    // Value execution positions may be fractional within a source statement
    // gap, while the scalar resolver's current position is statement-based.
    let _ = (target_source_order, current_source_order);
    let Some(geometry) = state.read_geometry_value(occurrence) else {
        if let (Some(resolver), Some(order)) = (resolver, current_source_order) {
            if let Some(demand) = lazy_geometry_value_demand(state, occurrence, order) {
                resolver.defer_geometry_materialization(demand);
            }
        }
        return unavailable_geometry_property(property_type);
    };
    let value = if let Some(point_key) = point_key {
        // Immutable Bézier endpoints live in the segment sequence, not
        // top-level fields. Use the same exact derived-point resolver as
        // geometry arguments and drawable endpoint property reads.
        super::point_anchor::resolve_derived_point(geometry, point_key, state).and_then(|point| {
            match property {
                "x" => Some(point.x),
                "y" => Some(point.y),
                _ => None,
            }
        })
    } else if geometry.get("kind").and_then(Value::as_str) == Some("point") {
        geometry.get(property).and_then(Value::as_f64)
    } else {
        computed_reference_value(geometry, property)
    };
    value
        .map(|value| ScalarEvaluation::Ok {
            r#type: ScalarType::Number,
            value: ScalarValue::Number(value),
        })
        .unwrap_or_else(|| unavailable_geometry_property(property_type))
}

#[allow(clippy::too_many_arguments)] // Binder resolution preserves the complete property read address.
pub(crate) fn lookup_geometry_value_binder_property(
    state: &EvaluationState,
    resolver: Option<&dyn ScalarDocumentBindingResolver>,
    binder_id: &str,
    point_key: Option<&str>,
    property: &str,
    target_source_order: f64,
    current_source_order: Option<f64>,
    property_type: &ScalarType,
) -> ScalarEvaluation {
    let Some(source) = state.geometry_value_binders.get(binder_id) else {
        return unavailable_geometry_property(property_type);
    };
    match source {
        GeometryInputTarget::CapturedUnavailable { .. } | GeometryInputTarget::RangeNumber(_) => {
            unavailable_geometry_property(property_type)
        }
        GeometryInputTarget::Drawable { element_id, .. } => lookup_geometry_property(
            state,
            element_id,
            property,
            target_source_order,
            current_source_order,
            property_type,
        ),
        GeometryInputTarget::GeometryValue { occurrence, .. } => lookup_geometry_value_property(
            state,
            resolver,
            occurrence,
            point_key,
            property,
            target_source_order,
            current_source_order,
            property_type,
        ),
        GeometryInputTarget::Coordinate { anchor } => {
            let value = match property {
                "x" => anchor.get("x").and_then(Value::as_f64),
                "y" => anchor.get("y").and_then(Value::as_f64),
                _ => None,
            };
            value
                .map(|value| ScalarEvaluation::Ok {
                    r#type: ScalarType::Number,
                    value: ScalarValue::Number(value),
                })
                .unwrap_or_else(|| unavailable_geometry_property(property_type))
        }
        GeometryInputTarget::GeometryValueMap { .. }
        | GeometryInputTarget::CollectionValue { .. }
        | GeometryInputTarget::CollectionIndex { .. }
        | GeometryInputTarget::ForGroupOccurrence { .. } => {
            unavailable_geometry_property(property_type)
        }
    }
}

/// Resolves an already-validated geometry-property reference against the
/// current evaluator-owned state. Numeric properties keep the canonical
/// computed-geometry accessor; choice properties read the current effective
/// element value and carry the supplied option list through unchanged.
pub(crate) fn lookup_geometry_property(
    state: &EvaluationState,
    element_id: &str,
    property: &str,
    _target_source_order: f64,
    _current_source_order: Option<f64>,
    property_type: &ScalarType,
) -> ScalarEvaluation {
    state.actual_reads.read("element", element_id);
    lookup_geometry_property_at_stage(
        state,
        element_id,
        None,
        property,
        _target_source_order,
        _current_source_order,
        property_type,
    )
}

/// One winning paint and its supplier, both from the same authored cell.
pub(super) fn resolve_effective_style_paint(
    state: &EvaluationState,
    resolver: &dyn ScalarDocumentBindingResolver,
    element_id: &str,
    slot: &'static str,
    stage_path: Option<&[String]>,
    visiting: &mut HashSet<(String, &'static str)>,
) -> Option<(Value, Option<String>, Value)> {
    geometry_builtin_runtime::selected_geometry(state, element_id, stage_path)?;
    resolve_effective_style_paint_cell(state, resolver, element_id, slot, visiting)
}

/// Materialize a paint value for an actually evaluated drawing owner. Preview
/// owners have no geometry snapshot, and this does not authorize geometry
/// property reads from them. Both callers use the same winning-cell resolver.
pub(super) fn resolve_effective_style_paint_for_presentation(
    state: &EvaluationState,
    resolver: &dyn ScalarDocumentBindingResolver,
    element_id: &str,
    slot: &'static str,
    visiting: &mut HashSet<(String, &'static str)>,
) -> Option<(Value, Option<String>, Value)> {
    if !state.computed_geometry.contains_key(element_id)
        && !state.mirror_copy_previews.contains_key(element_id)
    {
        return None;
    }
    resolve_effective_style_paint_cell(state, resolver, element_id, slot, visiting)
}

fn resolve_effective_style_paint_cell(
    state: &EvaluationState,
    resolver: &dyn ScalarDocumentBindingResolver,
    element_id: &str,
    slot: &'static str,
    visiting: &mut HashSet<(String, &'static str)>,
) -> Option<(Value, Option<String>, Value)> {
    let style = state.effective_style.get(element_id).or_else(|| {
        let row = state
            .for_group_generated_rows
            .iter()
            .find(|row| row.generated_element_id == element_id)?;
        state.effective_style.get(&row.template_element_id)
    })?;
    if !super::activity::activity_allows_evaluation(style.activity.activity) {
        return None;
    }
    let base = || {
        let paint = &style.resolution[slot]["value"];
        let supplier = if paint.is_null() || paint["kind"] == "none" {
            None
        } else {
            style.scalar_source_names.get(slot).cloned()
        };
        let winner = if slot == "color" {
            json!(style.color_base_winner)
        } else {
            style.resolution[slot]["winner"].clone()
        };
        (paint.clone(), supplier, winner)
    };
    let Some(mut cell) = style.paint_reads.get(slot) else {
        return Some(base());
    };
    let key = (element_id.to_owned(), slot);
    if !visiting.insert(key.clone()) {
        return None;
    }
    let result = (|| {
        let mut winner = style.resolution[slot]["winner"].clone();
        let mut preceding = style.previous_color_paints.iter().rev();
        while !matches!(
            cell.read.as_ref(),
            TypedScalarExpression::GeometryProperty { .. }
        ) {
            let scalar = evaluate_document_typed_expression(&cell.read, resolver, state, None);
            match scalar {
                ScalarEvaluation::Ok {
                    value: ScalarValue::None,
                    ..
                } if slot == "fill" => {
                    return Some((json!({"kind": "none"}), None, winner));
                }
                ScalarEvaluation::Ok {
                    value: ScalarValue::None,
                    ..
                } => {
                    let Some((previous, previous_winner)) = preceding.next() else {
                        return Some(base());
                    };
                    cell = previous;
                    winner = json!(previous_winner);
                }
                ScalarEvaluation::Ok {
                    value: ScalarValue::String(hex),
                    ..
                } => {
                    let hex = hex.to_ascii_lowercase();
                    return super::activity::is_normalized_style_hex(&hex).then(|| {
                        (
                            json!({"kind": "fixed", "hex": hex}),
                            cell.scalar_source_name.clone(),
                            winner,
                        )
                    });
                }
                _ => return None,
            }
        }
        let TypedScalarExpression::GeometryProperty {
            element_id: source_id,
            for_group_template_element_id,
            for_group_target_source_order,
            for_group_index,
            property,
            stage_path,
            target_source_order,
            ..
        } = cell.read.as_ref()
        else {
            return None;
        };
        let source_slot = match property.as_str() {
            "style.color" => "color",
            "style.fill" => "fill",
            _ => return None,
        };
        let generated;
        let source_id = if let Some(template) = for_group_template_element_id {
            generated = for_group_occurrence_element_id(
                state,
                resolver,
                template,
                for_group_index.as_deref(),
                for_group_target_source_order.unwrap_or(*target_source_order),
                None,
                stage_path.as_deref(),
            )
            .ok()?;
            &generated
        } else {
            source_id
        };
        let (paint, supplier, _) = resolve_effective_style_paint(
            state,
            resolver,
            source_id,
            source_slot,
            stage_path.as_deref(),
            visiting,
        )?;
        if paint.is_null() || paint["kind"] == "none" {
            return cell
                .fallback
                .clone()
                .map(|fallback| (fallback, None, winner.clone()))
                .or_else(|| {
                    (slot == "fill").then(|| (serde_json::json!({ "kind": "none" }), None, winner))
                });
        }
        Some((paint, supplier, winner))
    })();
    visiting.remove(&key);
    result
}

pub(crate) fn lookup_geometry_property_at_stage(
    state: &EvaluationState,
    element_id: &str,
    stage_path: Option<&[String]>,
    property: &str,
    _target_source_order: f64,
    _current_source_order: Option<f64>,
    property_type: &ScalarType,
) -> ScalarEvaluation {
    lookup_geometry_property_with_resolver(
        state,
        None,
        element_id,
        stage_path,
        property,
        property_type,
    )
}

pub(crate) fn lookup_geometry_property_with_resolver(
    state: &EvaluationState,
    resolver: Option<&dyn ScalarDocumentBindingResolver>,
    element_id: &str,
    stage_path: Option<&[String]>,
    property: &str,
    property_type: &ScalarType,
) -> ScalarEvaluation {
    let geometry = super::selected_transformation_geometry(state, element_id, stage_path);
    if let Some(style_type) = super::activity::effective_style_wire_type(property) {
        if property_type != &style_type || geometry.is_none() {
            return unavailable_geometry_property(property_type);
        }
        let style = state.effective_style.get(element_id).or_else(|| {
            let row = state
                .for_group_generated_rows
                .iter()
                .find(|row| row.generated_element_id == element_id)?;
            state.effective_style.get(&row.template_element_id)
        });
        let Some(style) = style
            .filter(|style| super::activity::activity_allows_evaluation(style.activity.activity))
        else {
            return unavailable_geometry_property(property_type);
        };
        let origin = super::activity::style_origin_value_selector(property);
        let slot = match origin.unwrap_or(property) {
            "style.width" => "widthPx",
            "style.fillOpacity" => "fillOpacity",
            "style.color" => "color",
            "style.fill" => "fill",
            "style.lineType" => "lineType",
            _ => return unavailable_geometry_property(property_type),
        };
        let dependent = if style.paint_reads.contains_key(slot) {
            let Some(result) = resolve_effective_style_paint(
                state,
                resolver.unwrap_or(&super::geometry_value_runtime::EmptyBindingResolver::default()),
                element_id,
                if slot == "color" { "color" } else { "fill" },
                stage_path,
                &mut HashSet::new(),
            ) else {
                return unavailable_geometry_property(property_type);
            };
            Some(result)
        } else {
            None
        };
        let raw = dependent
            .as_ref()
            .map(|(paint, _, _)| paint)
            .unwrap_or(&style.resolution[slot]["value"]);
        if origin.is_some() {
            let source_name = match &dependent {
                Some((_, name, _)) => name.as_ref(),
                None if slot == "fill" && (raw.is_null() || raw["kind"] == "none") => None,
                None => style.scalar_source_names.get(slot),
            };
            return ScalarEvaluation::Ok {
                r#type: style_type,
                value: source_name
                    .map(|name| ScalarValue::String(name.clone()))
                    .unwrap_or(ScalarValue::None),
            };
        }
        let value = match property_type {
            ScalarType::Number => raw.as_f64().map(ScalarValue::Number),
            ScalarType::Choice { options } => raw
                .as_str()
                .filter(|value| options.iter().any(|option| option == value))
                .map(|value| ScalarValue::Choice {
                    value: value.to_owned(),
                    options: options.clone(),
                }),
            ScalarType::String | ScalarType::Optional { .. } => match raw["kind"].as_str() {
                Some("themeRole") => raw["role"]
                    .as_str()
                    .map(|value| ScalarValue::String(value.to_owned())),
                Some("fixed") => raw["hex"]
                    .as_str()
                    .map(|value| ScalarValue::String(value.to_owned())),
                Some("none") | None
                    if property == "style.fill" && (raw.is_null() || raw["kind"] == "none") =>
                {
                    Some(ScalarValue::None)
                }
                _ => None,
            },
            _ => None,
        };
        return value
            .map(|value| ScalarEvaluation::Ok {
                r#type: style_type,
                value,
            })
            .unwrap_or_else(|| unavailable_geometry_property(property_type));
    }
    match property_type {
        ScalarType::Number => geometry
            .and_then(|geometry| computed_reference_value(geometry, property))
            .map(|value| ScalarEvaluation::Ok {
                r#type: ScalarType::Number,
                value: ScalarValue::Number(value),
            })
            .unwrap_or_else(|| unavailable_geometry_property(property_type)),
        ScalarType::Choice { options } => {
            if geometry.is_none() {
                return unavailable_geometry_property(property_type);
            }
            let Some(element) = state
                .elements_by_id
                .get(element_id)
                .and_then(|index| state.elements.get(*index))
            else {
                return unavailable_geometry_property(property_type);
            };

            let value = if element.get("type").and_then(Value::as_str) == Some("arcLine")
                && property == "direction"
            {
                let Some(geometry) = geometry else {
                    return unavailable_geometry_property(property_type);
                };
                if geometry.get("kind").and_then(Value::as_str) != Some("arcLine") {
                    return unavailable_geometry_property(property_type);
                }
                let Some(sweep) = geometry.get("sweepAngleDeg").and_then(Value::as_f64) else {
                    return unavailable_geometry_property(property_type);
                };
                if sweep > 0.0 {
                    "counterclockwise"
                } else if sweep < 0.0 {
                    "clockwise"
                } else {
                    parameter_value(element, property)
                        .and_then(Value::as_str)
                        .unwrap_or("counterclockwise")
                }
            } else {
                let Some(value) = parameter_value(element, property).and_then(Value::as_str) else {
                    return unavailable_geometry_property(property_type);
                };
                value
            };

            if options.iter().any(|option| option == value) {
                ScalarEvaluation::Ok {
                    r#type: property_type.clone(),
                    value: ScalarValue::Choice {
                        value: value.to_owned(),
                        options: options.clone(),
                    },
                }
            } else {
                unavailable_geometry_property(property_type)
            }
        }
        ScalarType::String | ScalarType::Boolean | ScalarType::Optional { .. } => {
            unavailable_geometry_property(property_type)
        }
    }
}

pub(crate) fn lookup_optional_geometry_property(
    state: &EvaluationState,
    resolver: &dyn ScalarDocumentBindingResolver,
    target: &ScalarExpressionResolvedOptionalMemberTarget,
    r#type: &ScalarType,
    current_source_order: Option<f64>,
) -> ScalarEvaluation {
    lookup_optional_geometry_property_with_captures(
        state,
        resolver,
        target,
        r#type,
        current_source_order,
        &[],
    )
}

pub(crate) fn lookup_optional_geometry_property_with_captures(
    state: &EvaluationState,
    resolver: &dyn ScalarDocumentBindingResolver,
    target: &ScalarExpressionResolvedOptionalMemberTarget,
    r#type: &ScalarType,
    current_source_order: Option<f64>,
    captures: &[(String, ScalarEvaluation)],
) -> ScalarEvaluation {
    if let ScalarExpressionResolvedOptionalMemberTarget::GeometryPresence { target } = target {
        let result = current_source_order
            .ok_or(GeometryBuiltinRuntimeError::Unavailable)
            .and_then(|order| {
                optional_geometry_target_present(state, resolver, order, target, captures)
            });
        return match result {
            Ok(present) if matches!(r#type, ScalarType::Optional { value_type } if value_type.as_ref() == &ScalarType::Boolean) => {
                ScalarEvaluation::Ok {
                    r#type: r#type.clone(),
                    value: if present {
                        ScalarValue::Boolean(true)
                    } else {
                        ScalarValue::None
                    },
                }
            }
            _ => ScalarEvaluation::Error {
                r#type: r#type.clone(),
                issue_code: "evaluation-geometry-property-unavailable".to_owned(),
                binding_id: None,
                context: None,
            },
        };
    }
    let ScalarExpressionResolvedOptionalMemberTarget::GeometryProperty {
        reference,
        receiver,
    } = target
    else {
        return ScalarEvaluation::Error {
            r#type: r#type.clone(),
            issue_code: "evaluation-optional-member-unavailable".to_owned(),
            binding_id: None,
            context: None,
        };
    };
    let Some(current_source_order) = current_source_order else {
        return ScalarEvaluation::Error {
            r#type: r#type.clone(),
            issue_code: "evaluation-geometry-property-unavailable".to_owned(),
            binding_id: None,
            context: None,
        };
    };
    let receiver_present = match receiver.as_ref() {
        ScalarExpressionOptionalMemberReceiver::Collection {
            collection_value_id,
            ..
        } => resolver
            .resolve_collection_length(collection_value_id, state, &mut HashSet::new())
            .is_some(),
        ScalarExpressionOptionalMemberReceiver::GeometryValue(target) => {
            match optional_geometry_target_present(
                state,
                resolver,
                current_source_order,
                target,
                captures,
            ) {
                Ok(present) => present,
                Err(_) => {
                    return ScalarEvaluation::Error {
                        r#type: r#type.clone(),
                        issue_code: "evaluation-geometry-property-unavailable".to_owned(),
                        binding_id: None,
                        context: None,
                    }
                }
            }
        }
    };
    if !receiver_present {
        return ScalarEvaluation::Ok {
            r#type: r#type.clone(),
            value: ScalarValue::None,
        };
    }

    let result = match reference {
        ScalarExpressionResolvedGeometryProperty::Drawable {
            element_id,
            property,
            stage_path,
            target_source_order,
            r#type: property_type,
        } => lookup_geometry_property_at_stage(
            state,
            element_id,
            stage_path.as_deref(),
            property,
            *target_source_order,
            Some(current_source_order),
            property_type,
        ),
        ScalarExpressionResolvedGeometryProperty::ForGroupOccurrence {
            template_element_id,
            property,
            stage_path,
            target_source_order,
            point_key,
            r#type: property_type,
            ..
        } => lookup_for_group_geometry_property(
            state,
            resolver,
            ForGroupGeometryPropertyRequest {
                current_element_ids: None,
                template_element_id,
                index: None,
                point_key: point_key.as_deref(),
                stage_path: stage_path.as_deref(),
                property,
                target_source_order: *target_source_order,
                current_source_order: Some(current_source_order),
                property_type,
            },
        ),
        ScalarExpressionResolvedGeometryProperty::GeometryValue {
            occurrence,
            property,
            point_key,
            target_source_order,
            r#type: property_type,
            ..
        } => lookup_geometry_value_property(
            state,
            Some(resolver),
            occurrence,
            point_key.as_deref(),
            property,
            *target_source_order,
            Some(current_source_order),
            property_type,
        ),
        ScalarExpressionResolvedGeometryProperty::GeometryValueForBinder {
            binder_id,
            property,
            point_key,
            target_source_order,
            r#type: property_type,
            ..
        } => lookup_geometry_value_binder_property(
            state,
            Some(resolver),
            binder_id,
            point_key.as_deref(),
            property,
            *target_source_order,
            Some(current_source_order),
            property_type,
        ),
        ScalarExpressionResolvedGeometryProperty::Collection {
            collection_value_id,
            collection_length,
            r#type: property_type,
            ..
        } => resolver
            .resolve_collection_length(collection_value_id, state, &mut HashSet::new())
            .or(*collection_length)
            .map(|length| ScalarEvaluation::Ok {
                r#type: property_type.clone(),
                value: ScalarValue::Number(length),
            })
            .unwrap_or_else(|| unavailable_geometry_property(property_type)),
    };
    match result {
        ScalarEvaluation::Ok { value, .. }
            if super::scalars::scalar_value_matches_type(r#type, &value) =>
        {
            ScalarEvaluation::Ok {
                r#type: r#type.clone(),
                value,
            }
        }
        ScalarEvaluation::Ok { .. } => ScalarEvaluation::Error {
            r#type: r#type.clone(),
            issue_code: "evaluation-runtime-value-type-mismatch".to_owned(),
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

/// Optional member access only needs the receiver's presence. It must not use
/// the ordinary geometry-builtin validator here: a `path` receiver and a
/// zero-length line are both valid values for property reads even though they
/// are not valid arguments for every geometry builtin.
fn optional_geometry_value_present(
    state: &EvaluationState,
    resolver: &dyn ScalarDocumentBindingResolver,
    occurrence: &GeometryValueOccurrence,
    source_order: f64,
    captures: &[(String, ScalarEvaluation)],
) -> Result<bool, GeometryBuiltinRuntimeError> {
    if state.computed_geometry_values.contains_key(occurrence) {
        Ok(true)
    } else if state.explicit_none_geometry_values.contains(occurrence) {
        Ok(false)
    } else {
        // Presence and property access share the exact reached receiver demand.
        // Until the resumed expression sees its value or explicit none, this
        // is unavailable (never absent); a failed construction stays failed.
        if let Some(mut demand) = lazy_geometry_value_demand(state, occurrence, source_order) {
            demand.captured_bindings = captures.to_vec();
            resolver.defer_geometry_materialization(demand);
        }
        Err(GeometryBuiltinRuntimeError::EvaluationIssue(
            "evaluation-geometry-property-unavailable".to_owned(),
        ))
    }
}

fn optional_geometry_target_present(
    state: &EvaluationState,
    resolver: &dyn ScalarDocumentBindingResolver,
    current_source_order: f64,
    target: &super::scalars::ScalarExpressionResolvedGeometryTarget,
    captures: &[(String, ScalarEvaluation)],
) -> Result<bool, GeometryBuiltinRuntimeError> {
    if let Some(binder_id) = &target.geometry_value_binder_id {
        let Some(source) = state.geometry_value_binders.get(binder_id) else {
            return Ok(false);
        };
        return match source {
            GeometryInputTarget::CapturedUnavailable { issue_code, .. } => Err(
                GeometryBuiltinRuntimeError::EvaluationIssue(issue_code.clone()),
            ),
            GeometryInputTarget::RangeNumber(_) => Ok(false),
            GeometryInputTarget::Drawable { element_id, .. } => {
                let mut bound = target.clone();
                bound.geometry_value_binder_id = None;
                bound.geometry_value_occurrence = None;
                bound.statement_id = element_id.clone();
                bound.statement_index = -1.0;
                optional_geometry_target_present(
                    state,
                    resolver,
                    current_source_order,
                    &bound,
                    captures,
                )
            }
            GeometryInputTarget::GeometryValue { occurrence, .. }
            | GeometryInputTarget::GeometryValueMap { occurrence, .. } => {
                optional_geometry_value_present(
                    state,
                    resolver,
                    occurrence,
                    current_source_order,
                    captures,
                )
            }
            GeometryInputTarget::Coordinate { .. } => Ok(true),
            GeometryInputTarget::ForGroupOccurrence { .. }
            | GeometryInputTarget::CollectionValue { .. }
            | GeometryInputTarget::CollectionIndex { .. } => Ok(false),
        };
    }
    if let Some(occurrence) = &target.geometry_value_occurrence {
        return optional_geometry_value_present(
            state,
            resolver,
            occurrence,
            current_source_order,
            captures,
        );
    }
    if let Some(template_element_id) = target.for_group_template_element_id.as_deref() {
        let generated_id = for_group_occurrence_element_id(
            state,
            resolver,
            template_element_id,
            target.for_group_index.as_deref(),
            target
                .for_group_target_source_order
                .unwrap_or(target.statement_index),
            Some(current_source_order),
            target.stage_path.as_deref(),
        )
        .map_err(GeometryBuiltinRuntimeError::EvaluationIssue)?;
        return Ok(state.computed_geometry.contains_key(&generated_id));
    }
    if !state.elements_by_id.contains_key(&target.statement_id) {
        return Ok(false);
    }
    Ok(geometry_builtin_runtime::selected_geometry(
        state,
        &target.statement_id,
        target.stage_path.as_deref(),
    )
    .is_some())
}

impl ResolverEnvironment<'_> {
    // Every direct scalar geometry operand observes the same concrete
    // generated identity as the ordinary input resolver, including when it
    // is evaluated recursively inside an explicit ordinal.
    fn frame_element_id<'a>(&'a self, element_id: &str) -> Option<std::borrow::Cow<'a, str>> {
        self.geometry_element_ids
            .and_then(|ids| ids.get(element_id))
            .map(|id| std::borrow::Cow::Borrowed(id.as_str()))
            .or_else(|| {
                self.resolver
                    .current_geometry_element_id(element_id)
                    .map(std::borrow::Cow::Owned)
            })
    }
}

impl ScalarEvaluationEnvironment for ResolverEnvironment<'_> {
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
        demand: super::scalars::geometry_builtin_runtime::GeometryMaterializationDemand,
    ) {
        self.resolver.defer_geometry_materialization(demand);
    }
    fn lookup_binding(&self, binding_id: &str) -> ScalarEvaluation {
        if let Some(value) = self
            .state
            .geometry_match_scalar_bindings
            .borrow()
            .get(binding_id)
        {
            return value.clone();
        }
        self.state.actual_reads.read("binding", binding_id);

        if let Some(GeometryInputTarget::RangeNumber(value)) =
            self.state.geometry_value_binders.get(binding_id)
        {
            return ScalarEvaluation::Ok {
                r#type: ScalarType::Number,
                value: ScalarValue::Number(*value),
            };
        }
        self.resolver.resolve_binding(binding_id, self.state)
    }

    fn lookup_geometry_property(
        &self,
        element_id: &str,
        property: &str,
        target_source_order: f64,
        property_type: &ScalarType,
    ) -> ScalarEvaluation {
        let generated_id = self.frame_element_id(element_id);
        let element_id = generated_id.as_deref().unwrap_or(element_id);
        lookup_geometry_property(
            self.state,
            element_id,
            property,
            target_source_order,
            self.current_source_order,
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
        let generated_id = self.frame_element_id(element_id);
        let element_id = generated_id.as_deref().unwrap_or(element_id);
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
        occurrence: &GeometryValueOccurrence,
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
            self.current_source_order,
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
            self.current_source_order,
            property_type,
        )
    }

    fn lookup_for_group_geometry_property(
        &self,
        template_element_id: &str,
        index: Option<&TypedScalarExpression>,
        point_key: Option<&str>,
        stage_path: Option<&[String]>,
        property: &str,
        target_source_order: f64,
        property_type: &ScalarType,
    ) -> ScalarEvaluation {
        lookup_generated_property(
            self.state,
            self.resolver,
            ForGroupGeometryPropertyRequest {
                current_element_ids: self.geometry_element_ids,
                template_element_id,
                index,
                point_key,
                stage_path,
                property,
                target_source_order,
                current_source_order: self.current_source_order,
                property_type,
            },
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
        self.resolver.resolve_collection_length_evaluation(
            collection_value_id,
            self.state,
            &mut HashSet::new(),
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
            return lookup_optional_geometry_property_with_captures(
                self.state,
                self.resolver,
                target,
                r#type,
                self.current_source_order,
                captures,
            );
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
                    self.current_source_order,
                )
            }
        }
    }

    fn lookup_geometry_builtin_target(
        &self,
        target: &super::scalars::ScalarExpressionResolvedGeometryTarget,
    ) -> Result<GeometryBuiltinRuntimeTarget, GeometryBuiltinRuntimeError> {
        let Some(source_order) = self.current_source_order else {
            return Err(GeometryBuiltinRuntimeError::Unavailable);
        };
        if let Some(generated_id) = self.frame_element_id(&target.statement_id) {
            let mut target = target.clone();
            target.statement_id = generated_id.into_owned();
            target.statement_index = -1.0;
            return resolve_for_group_geometry_builtin_target(
                self.state,
                self.resolver,
                source_order,
                &target,
            );
        }
        resolve_for_group_geometry_builtin_target(self.state, self.resolver, source_order, target)
    }

    fn lookup_geometry_collection_endpoint_target(
        &self,
        endpoint: &TypedBuiltinArgument,
        index: f64,
    ) -> Result<GeometryBuiltinRuntimeTarget, GeometryBuiltinRuntimeError> {
        resolve_geometry_collection_endpoint_target(
            self.state,
            self.resolver,
            endpoint,
            index,
            self.current_source_order,
            self.geometry_element_ids,
        )
    }
}

/// Evaluates a typed expression using the document's existing scalar binding
/// resolver and computed geometry state. No source text is parsed here.
pub(crate) fn evaluate_document_typed_expression(
    expression: &TypedScalarExpression,
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &EvaluationState,
    current_source_order: Option<f64>,
) -> ScalarEvaluation {
    evaluate_document_typed_expression_in_frame(
        expression,
        resolver,
        state,
        current_source_order,
        None,
    )
}

/// Same read-only property evaluation, observing the already reached AST.
pub(crate) fn evaluate_document_property_expression_with_observer(
    expression: &TypedScalarExpression,
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &EvaluationState,
    current_source_order: Option<f64>,
    frame: &mut super::scalars::inspection::InspectionFrame,
) -> ScalarEvaluation {
    evaluate_typed_expression_internal(
        expression,
        &ResolverEnvironment {
            resolver,
            state,
            current_source_order,
            geometry_element_ids: None,
        },
        Some(&mut |node, value| frame.observe(node, value)),
    )
}

pub(crate) fn evaluate_document_typed_expression_in_frame(
    expression: &TypedScalarExpression,
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &EvaluationState,
    current_source_order: Option<f64>,
    geometry_element_ids: Option<&HashMap<String, String>>,
) -> ScalarEvaluation {
    evaluate_typed_expression(
        expression,
        &ResolverEnvironment {
            resolver,
            state,
            current_source_order,
            geometry_element_ids,
        },
    )
}

// One scoped binding store for scalar geometry arms, selected collection arms,
// and deferred materialization. Both read-only selection and mutable evaluation
// restore the same previous frame, including nested shadowing.
fn install_lexical_geometry_bindings(
    state: &EvaluationState,
    bindings: impl IntoIterator<Item = (String, ScalarEvaluation)>,
) -> Vec<(String, Option<ScalarEvaluation>)> {
    let mut values = state.geometry_match_scalar_bindings.borrow_mut();
    bindings
        .into_iter()
        .map(|(id, value)| {
            let old = values.insert(id.clone(), value);
            (id, old)
        })
        .collect()
}

fn restore_lexical_geometry_bindings(
    state: &EvaluationState,
    previous: Vec<(String, Option<ScalarEvaluation>)>,
) {
    let mut values = state.geometry_match_scalar_bindings.borrow_mut();
    for (id, old) in previous.into_iter().rev() {
        if let Some(value) = old {
            values.insert(id, value);
        } else {
            values.remove(&id);
        }
    }
}

pub(crate) fn with_collection_lexical_bindings<T>(
    state: &EvaluationState,
    bindings: &[(String, ScalarEvaluation)],
    run: impl FnOnce() -> T,
) -> T {
    let previous = install_lexical_geometry_bindings(state, bindings.iter().cloned());
    let result = run();
    restore_lexical_geometry_bindings(state, previous);
    result
}

pub(crate) fn with_lexical_geometry_bindings<T>(
    state: &mut EvaluationState,
    bindings: impl IntoIterator<Item = (String, ScalarEvaluation)>,
    run: impl FnOnce(&mut EvaluationState) -> T,
) -> T {
    let previous = install_lexical_geometry_bindings(state, bindings);
    let result = run(state);
    restore_lexical_geometry_bindings(state, previous);
    result
}

/// Resume the reached expression only after the canonical geometry owner has
/// materialized its selected occurrence. Failed demands are bounded by the
/// resolver's request guard; their existing geometry diagnostics remain intact.
pub(crate) fn drive_expression_geometry_demands(
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &mut EvaluationState,
    mut resume: impl FnMut(&EvaluationState) -> Option<ScalarEvaluation>,
) -> ScalarEvaluation {
    loop {
        if let Some(evaluation) = resume(state) {
            return evaluation;
        }
        let demand = resolver
            .take_geometry_materialization_demand()
            .expect("suspended geometry lookup owns a demand");
        with_lexical_geometry_bindings(state, demand.captured_bindings, |state| {
            let _ =
                super::line_geometry_input::materialize_geometry_input_target_for_geometry_value(
                    demand.target.as_ref(),
                    resolver,
                    state,
                    demand.source_order,
                );
        });
    }
}

/// Conditions observe the same reached expression as all other scalar
/// consumers. Supply the exact source clock and generated frame instead of
/// a condition-specific property-only environment.
pub(super) fn evaluate_document_condition_with_trace(
    expression: &TypedScalarExpression,
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &mut EvaluationState,
    source_order: Option<f64>,
    geometry_element_ids: Option<&HashMap<String, String>>,
) -> (ScalarEvaluation, Value) {
    let mut running = super::scalars::ExpressionEvaluation::new(expression);
    super::scalars::evaluate_condition_trace_using(expression, |observe| {
        drive_expression_geometry_demands(resolver, state, |state| {
            let environment = ResolverEnvironment {
                resolver,
                state,
                current_source_order: source_order,
                geometry_element_ids,
            };
            running.resume_with_observer(&environment, &mut |node, value| observe(node, value))
        })
    })
}

pub(crate) fn evaluate_document_typed_expression_with_geometry_demands(
    expression: &TypedScalarExpression,
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &mut EvaluationState,
    current_source_order: Option<f64>,
    geometry_element_ids: Option<&HashMap<String, String>>,
) -> ScalarEvaluation {
    evaluate_document_typed_expression_with_optional_observer(
        expression,
        resolver,
        state,
        current_source_order,
        geometry_element_ids,
        None,
    )
}

pub(crate) fn evaluate_document_typed_expression_with_optional_observer(
    expression: &TypedScalarExpression,
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &mut EvaluationState,
    current_source_order: Option<f64>,
    geometry_element_ids: Option<&HashMap<String, String>>,
    mut frame: Option<&mut super::scalars::inspection::InspectionFrame>,
) -> ScalarEvaluation {
    let mut expression = super::scalars::ExpressionEvaluation::new(expression);
    drive_expression_geometry_demands(resolver, state, |state| {
        let environment = ResolverEnvironment {
            resolver,
            state,
            current_source_order,
            geometry_element_ids,
        };
        if let Some(frame) = frame.as_deref_mut() {
            expression
                .resume_with_observer(&environment, &mut |node, value| frame.observe(node, value))
        } else {
            expression.resume(&environment)
        }
    })
}
