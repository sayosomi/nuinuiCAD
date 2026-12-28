use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

use super::point_anchor::{computed_point, resolve_derived_point};
use super::scalar_expression_runtime::{
    evaluate_document_typed_expression, lookup_geometry_collection_node_length_result,
};
use super::scalars::{ScalarDocumentBindingResolver, ScalarEvaluation, ScalarType, ScalarValue};
use super::types::{
    CollectionPointKey, ElementId, EvaluationCommandError, EvaluationState,
    GeometryInputCollectionNode, GeometryInputTarget, GeometryValueOccurrence,
    OptionalGeometryIterationMember, OptionalGeometryIterationSource,
};

pub(crate) type GeometryInputTargets =
    HashMap<ElementId, HashMap<String, Vec<GeometryInputTarget>>>;

const PENDING_GEOMETRY_MAP_BINDER_ID: &str = "pending-geometry-map-binder";

pub(crate) fn range_map_source_member(
    value_id: &str,
    captured_members: Option<&[f64]>,
    index: usize,
    execution_position: f64,
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &EvaluationState,
) -> Result<f64, String> {
    if let Some(members) = captured_members {
        return members
            .get(index)
            .copied()
            .ok_or_else(|| "evaluation-collection-index-invalid".to_owned());
    }
    match resolver.resolve_collection_index(
        value_id,
        index as f64,
        &ScalarType::Number,
        None,
        execution_position,
        state,
    ) {
        ScalarEvaluation::Ok {
            value: ScalarValue::Number(value),
            ..
        } if value.is_finite() => Ok(value),
        ScalarEvaluation::Error { issue_code, .. } => Err(issue_code),
        _ => Err("evaluation-runtime-value-type-mismatch".to_owned()),
    }
}

pub(crate) fn geometry_collection_match_selection(
    evaluation: ScalarEvaluation,
    binder_id: Option<&str>,
) -> Result<(String, Vec<(String, ScalarEvaluation)>), String> {
    match evaluation {
        ScalarEvaluation::Ok {
            r#type: ScalarType::Choice { .. },
            value: ScalarValue::Choice { value, .. },
        } if binder_id.is_none() => Ok((value, Vec::new())),
        ScalarEvaluation::Ok {
            r#type: ScalarType::Optional { .. },
            value: ScalarValue::None,
        } => Ok(("none".to_owned(), Vec::new())),
        ScalarEvaluation::Ok {
            r#type: ScalarType::Optional { value_type },
            value,
        } => Ok((
            "some".to_owned(),
            binder_id
                .map(|id| {
                    (
                        id.to_owned(),
                        ScalarEvaluation::Ok {
                            r#type: *value_type,
                            value,
                        },
                    )
                })
                .into_iter()
                .collect(),
        )),
        ScalarEvaluation::Error { issue_code, .. } => Err(issue_code),
        ScalarEvaluation::Ok { .. } => Err("evaluation-runtime-value-type-mismatch".to_owned()),
    }
}

pub(crate) type DecodedGeometryCollections = (
    HashMap<String, GeometryInputCollectionNode>,
    HashMap<String, OptionalGeometryIterationSource>,
);

pub(crate) fn decode_geometry_collection_nodes(
    value: Option<&Value>,
) -> Result<DecodedGeometryCollections, EvaluationCommandError> {
    let mut ordinary = HashMap::new();
    let mut optional = HashMap::new();
    let Some(value) = value else {
        return Ok((ordinary, optional));
    };
    let entries = value
        .as_array()
        .ok_or_else(|| invalid("geometryCollectionNodes must be an array"))?;
    for (index, entry) in entries.iter().enumerate() {
        let context = format!("geometryCollectionNodes[{index}]");
        let object = entry
            .as_object()
            .ok_or_else(|| invalid(format!("{context} must be an object")))?;
        let id = non_empty_string(object, "collectionValueId", &context)?;
        if let Some(source) = object.get("optionalIterationSource") {
            reject_unexpected_fields(
                object,
                &["collectionValueId", "optionalIterationSource"],
                &context,
            )?;
            if ordinary.contains_key(&id) || optional.contains_key(&id) {
                return Err(invalid(format!(
                    "{context} duplicates an optional iteration source ID"
                )));
            }
            optional.insert(id, decode_optional_iteration_source(source, &context)?);
        } else {
            reject_unexpected_fields(object, &["collectionValueId", "value"], &context)?;
            if optional.contains_key(&id) {
                return Err(invalid(format!(
                    "{context} duplicates an optional iteration source ID"
                )));
            }
            let node = decode_collection_node(
                object
                    .get("value")
                    .ok_or_else(|| invalid(format!("{context}.value is required")))?,
                &format!("{context}.value"),
            )?;
            ordinary.insert(id, node);
        }
    }
    Ok((ordinary, optional))
}

fn decode_optional_iteration_source(
    value: &Value,
    context: &str,
) -> Result<OptionalGeometryIterationSource, EvaluationCommandError> {
    let object = value
        .as_object()
        .ok_or_else(|| invalid(format!("{context} optional source must be an object")))?;
    reject_unexpected_fields(object, &["geometryType", "members"], context)?;
    let geometry_type = non_empty_string(object, "geometryType", context)?;
    if !matches!(geometry_type.as_str(), "point" | "line" | "path") {
        return Err(invalid(format!(
            "{context} optional source has an invalid geometry interface"
        )));
    }
    let members = object
        .get("members")
        .and_then(Value::as_array)
        .ok_or_else(|| invalid(format!("{context} optional source must have a member list")))?;
    let decoded = members
        .iter()
        .enumerate()
        .map(|(index, value)| {
            let label = format!("{context}.members[{index}]");
            let object = value
                .as_object()
                .ok_or_else(|| invalid(format!("{label} must be an object")))?;
            match non_empty_string(object, "kind", &label)?.as_str() {
                "none" | "unavailable" => {
                    reject_unexpected_fields(object, &["kind"], &label)?;
                    Ok(if object["kind"] == "none" {
                        OptionalGeometryIterationMember::None
                    } else {
                        OptionalGeometryIterationMember::Unavailable
                    })
                }
                "some" => {
                    reject_unexpected_fields(object, &["kind", "target"], &label)?;
                    let target = decode_target(
                        object
                            .get("target")
                            .ok_or_else(|| invalid(format!("{label}.target is required")))?,
                        &label,
                    )?;
                    let actual = match &target {
                        GeometryInputTarget::Drawable { geometry_type, .. }
                        | GeometryInputTarget::GeometryValue { geometry_type, .. } => {
                            geometry_type.as_str()
                        }
                        GeometryInputTarget::Coordinate { .. } => "point",
                        _ => {
                            return Err(invalid(format!(
                                "{label} must contain an exact geometry target"
                            )))
                        }
                    };
                    if actual != geometry_type {
                        return Err(invalid(format!(
                            "{label} does not match the optional source interface"
                        )));
                    }
                    Ok(OptionalGeometryIterationMember::Some(Box::new(target)))
                }
                _ => Err(invalid(format!("{label} unknown optional geometry tag"))),
            }
        })
        .collect::<Result<Vec<_>, _>>()?;
    Ok(OptionalGeometryIterationSource {
        geometry_type,
        members: decoded,
    })
}

/// Selects one member from the compiler-provided geometry collection node.
/// Mapped geometry values are materialized here for statement-for binders;
/// other deferred collection and occurrence targets remain unavailable.
pub(crate) fn resolve_geometry_collection_iteration_member(
    state: &mut EvaluationState,
    resolver: &dyn ScalarDocumentBindingResolver,
    collection_value_id: &str,
    index: usize,
    current_source_order: Option<f64>,
) -> Result<GeometryInputTarget, String> {
    // Clone the shared node handle so its immutable compiled tree remains in
    // evaluator state while a selected map member materializes mutably.
    let Some(node) = state.read_geometry_collection(collection_value_id).cloned() else {
        return Err("evaluation-collection-index-unavailable".to_owned());
    };
    resolve_geometry_collection_node_member(
        &node,
        index,
        resolver,
        state,
        current_source_order,
        &mut HashSet::new(),
    )
}

/// Read-only counterpart for scalar geometry endpoints. It walks the same
/// compiler-provided collection nodes and branch expressions as iteration
/// materialization, while returning the selected occurrence identity without
/// mutating evaluator state.
pub(crate) fn resolve_geometry_collection_endpoint_member(
    state: &EvaluationState,
    resolver: &dyn ScalarDocumentBindingResolver,
    collection_value_id: &str,
    index: usize,
    current_source_order: Option<f64>,
) -> Result<(GeometryInputTarget, Vec<(String, ScalarEvaluation)>), String> {
    let Some(node) = state.read_geometry_collection(collection_value_id).cloned() else {
        return Err("evaluation-collection-index-unavailable".to_owned());
    };
    let mut captures = Vec::new();
    let target = resolve_geometry_collection_endpoint_node_member(
        node.as_ref(),
        index,
        resolver,
        state,
        current_source_order,
        &mut HashSet::new(),
        &mut captures,
    )?;
    Ok((target, captures))
}

fn resolve_geometry_collection_endpoint_node_member(
    node: &GeometryInputCollectionNode,
    index: usize,
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &EvaluationState,
    _current_source_order: Option<f64>,
    seen_value_ids: &mut HashSet<String>,
    captures: &mut Vec<(String, ScalarEvaluation)>,
) -> Result<GeometryInputTarget, String> {
    match node {
        GeometryInputCollectionNode::CapturedMatch { bindings, branch } => {
            let old_len = captures.len();
            captures.extend(bindings.iter().cloned());
            let selected = super::scalar_expression_runtime::with_collection_lexical_bindings(
                state,
                bindings,
                || {
                    resolve_geometry_collection_endpoint_node_member(
                        branch,
                        index,
                        resolver,
                        state,
                        _current_source_order,
                        seen_value_ids,
                        captures,
                    )
                },
            );
            if selected.is_err() {
                captures.truncate(old_len);
            }
            selected
        }
        GeometryInputCollectionNode::None => {
            Err("evaluation-collection-index-unavailable".to_owned())
        }
        GeometryInputCollectionNode::Leaf { targets } => {
            let target = targets
                .get(index)
                .ok_or_else(|| "evaluation-collection-index-invalid".to_owned())?;
            match target {
                GeometryInputTarget::CapturedUnavailable { .. } => {
                    clone_static_geometry_input_target(target)
                }
                GeometryInputTarget::RangeNumber(_) => {
                    Err("evaluation-collection-index-invalid".to_owned())
                }
                GeometryInputTarget::Drawable {
                    element_id,
                    geometry_type,
                    point_key,
                    stage_path,
                } => Ok(GeometryInputTarget::Drawable {
                    element_id: resolver
                        .capture_drawable_element_id(element_id)
                        .into_owned(),
                    geometry_type: geometry_type.clone(),
                    point_key: point_key.clone(),
                    stage_path: stage_path.clone(),
                }),
                GeometryInputTarget::GeometryValue {
                    occurrence,
                    geometry_type,
                    point_key,
                    stage_path,
                } => Ok(GeometryInputTarget::GeometryValue {
                    occurrence: occurrence.clone(),
                    geometry_type: geometry_type.clone(),
                    point_key: point_key.clone(),
                    stage_path: stage_path.clone(),
                }),
                GeometryInputTarget::GeometryValueMap { .. } => {
                    clone_selected_geometry_target(target, state)
                }
                GeometryInputTarget::Coordinate { anchor } => Ok(GeometryInputTarget::Coordinate {
                    anchor: anchor.clone(),
                }),
                GeometryInputTarget::CollectionValue { .. }
                | GeometryInputTarget::CollectionIndex { .. }
                | GeometryInputTarget::ForGroupOccurrence { .. } => {
                    Err("evaluation-collection-index-unavailable".to_owned())
                }
            }
        }
        GeometryInputCollectionNode::CarryReference {
            collection_value_id,
            ..
        } => {
            if !seen_value_ids.insert(collection_value_id.clone()) {
                return Err("evaluation-collection-index-unavailable".to_owned());
            }
            let result = state
                .read_geometry_collection(collection_value_id)
                .cloned()
                .ok_or_else(|| "evaluation-collection-index-unavailable".to_owned())
                .and_then(|source_node| {
                    resolve_geometry_collection_endpoint_node_member(
                        source_node.as_ref(),
                        index,
                        resolver,
                        state,
                        _current_source_order,
                        seen_value_ids,
                        captures,
                    )
                });
            seen_value_ids.remove(collection_value_id);
            result
        }
        GeometryInputCollectionNode::GeometryValueMap {
            source,
            source_statement_id,
            instance_path,
            binder_id,
            geometry_type,
            declared_interface_type,
            program,
            execution_position,
            runtime_generation,
            ..
        } => {
            let source_node = match source {
                super::types::GeometryInputCollectionSource::Scalar {
                    value_id,
                    captured_members,
                } => GeometryInputTarget::RangeNumber(range_map_source_member(
                    value_id,
                    captured_members.as_deref(),
                    index,
                    *execution_position,
                    resolver,
                    state,
                )?),
                super::types::GeometryInputCollectionSource::Value(value_id) => {
                    if !seen_value_ids.insert(value_id.clone()) {
                        return Err("evaluation-collection-index-unavailable".to_owned());
                    }
                    let selected = state
                        .read_geometry_collection(value_id)
                        .cloned()
                        .ok_or_else(|| "evaluation-collection-index-unavailable".to_owned())?;
                    let result = resolve_geometry_collection_endpoint_node_member(
                        selected.as_ref(),
                        index,
                        resolver,
                        state,
                        _current_source_order,
                        seen_value_ids,
                        captures,
                    );
                    seen_value_ids.remove(value_id);
                    result?
                }
                super::types::GeometryInputCollectionSource::Node(node) => {
                    resolve_geometry_collection_endpoint_node_member(
                        node.as_ref(),
                        index,
                        resolver,
                        state,
                        _current_source_order,
                        seen_value_ids,
                        captures,
                    )?
                }
            };
            Ok(GeometryInputTarget::GeometryValueMap {
                occurrence: GeometryValueOccurrence {
                    source_statement_id: source_statement_id.clone(),
                    instance_path: instance_path.clone(),
                    mapped_member_index: Some(index),
                    runtime_generation: *runtime_generation,
                },
                binder_id: binder_id.clone(),
                geometry_type: geometry_type.clone(),
                point_key: None,
                source: Box::new(source_node),
                program: program.clone(),
                execution_position: *execution_position,
                declared_interface_type: declared_interface_type.clone(),
            })
        }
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
            } => resolve_geometry_collection_endpoint_node_member(
                then_branch,
                index,
                resolver,
                state,
                _current_source_order,
                seen_value_ids,
                captures,
            ),
            ScalarEvaluation::Ok {
                value: ScalarValue::Boolean(false),
                ..
            } => resolve_geometry_collection_endpoint_node_member(
                else_branch,
                index,
                resolver,
                state,
                _current_source_order,
                seen_value_ids,
                captures,
            ),
            ScalarEvaluation::Error { issue_code, .. } => Err(issue_code),
            ScalarEvaluation::Ok { .. } => Err("evaluation-runtime-value-type-mismatch".to_owned()),
        },
        GeometryInputCollectionNode::Match {
            scrutinee,
            source_order,
            arms,
            scalar_binder_id,
            ..
        } => {
            let (label, bindings) = geometry_collection_match_selection(
                evaluate_document_typed_expression(scrutinee, resolver, state, Some(*source_order)),
                scalar_binder_id.as_deref(),
            )?;
            let (_, branch) = arms
                .iter()
                .find(|(candidate, _)| candidate == &label)
                .ok_or_else(|| "evaluation-runtime-value-type-mismatch".to_owned())?;
            let old_len = captures.len();
            captures.extend(bindings.iter().cloned());
            let selected = super::scalar_expression_runtime::with_collection_lexical_bindings(
                state,
                &bindings,
                || {
                    resolve_geometry_collection_endpoint_node_member(
                        branch,
                        index,
                        resolver,
                        state,
                        _current_source_order,
                        seen_value_ids,
                        captures,
                    )
                },
            );
            if selected.is_err() {
                captures.truncate(old_len);
            }
            selected
        }
        GeometryInputCollectionNode::Coalesce {
            left_branch,
            right_branch,
        } => resolve_geometry_collection_endpoint_node_member(
            left_branch,
            index,
            resolver,
            state,
            _current_source_order,
            seen_value_ids,
            captures,
        )
        .or_else(|issue| {
            if issue.starts_with("evaluation-range-")
                || !matches!(
                    lookup_geometry_collection_node_length_result(left_branch, resolver, state),
                    Ok(None)
                )
            {
                return Err(issue);
            }
            resolve_geometry_collection_endpoint_node_member(
                right_branch,
                index,
                resolver,
                state,
                _current_source_order,
                seen_value_ids,
                captures,
            )
        }),
    }
}

fn resolve_selected_collection_member_in_scope(
    branch: &GeometryInputCollectionNode,
    index: usize,
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &mut EvaluationState,
    current_source_order: Option<f64>,
    seen_value_ids: &mut HashSet<String>,
    bindings: Vec<(String, ScalarEvaluation)>,
) -> Result<GeometryInputTarget, String> {
    let has_bindings = !bindings.is_empty();
    super::scalar_expression_runtime::with_lexical_geometry_bindings(state, bindings, |state| {
        let target = resolve_geometry_collection_node_member(
            branch,
            index,
            resolver,
            state,
            current_source_order,
            seen_value_ids,
        )?;
        if !has_bindings {
            return Ok(target);
        }
        if matches!(target, GeometryInputTarget::GeometryValueMap { .. }) {
            let mut members =
                materialize_target(&target, Some(resolver), state, current_source_order, false)?;
            if members.len() != 1 {
                return Err("evaluation-collection-index-invalid".to_owned());
            }
            return Ok(members.remove(0));
        }
        // The selected coordinate may read lexical bindings unavailable after this arm.
        // Freeze through the same frame capture as carry, not a second constructor path.
        Ok(
            super::scalars::capture_selected_geometry_collection_target(&target, state, resolver)
                .unwrap_or(target),
        )
    })
}

fn resolve_geometry_collection_node_member(
    node: &GeometryInputCollectionNode,
    index: usize,
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &mut EvaluationState,
    current_source_order: Option<f64>,
    seen_value_ids: &mut HashSet<String>,
) -> Result<GeometryInputTarget, String> {
    match node {
        GeometryInputCollectionNode::CapturedMatch { bindings, branch } => {
            resolve_selected_collection_member_in_scope(
                branch,
                index,
                resolver,
                state,
                current_source_order,
                seen_value_ids,
                bindings.clone(),
            )
        }
        GeometryInputCollectionNode::None => {
            Err("evaluation-collection-index-unavailable".to_owned())
        }
        GeometryInputCollectionNode::Leaf { targets } => {
            let target = targets
                .get(index)
                .ok_or_else(|| "evaluation-collection-index-invalid".to_owned())?;
            match target {
                GeometryInputTarget::CapturedUnavailable { .. } => {
                    clone_static_geometry_input_target(target)
                }
                GeometryInputTarget::RangeNumber(_) => {
                    Err("evaluation-collection-index-invalid".to_owned())
                }
                GeometryInputTarget::Drawable {
                    element_id,
                    geometry_type,
                    point_key,
                    stage_path,
                } => Ok(GeometryInputTarget::Drawable {
                    element_id: resolver
                        .capture_drawable_element_id(element_id)
                        .into_owned(),
                    geometry_type: geometry_type.clone(),
                    point_key: point_key.clone(),
                    stage_path: stage_path.clone(),
                }),
                GeometryInputTarget::GeometryValue {
                    occurrence,
                    geometry_type,
                    point_key,
                    stage_path,
                } => Ok(GeometryInputTarget::GeometryValue {
                    occurrence: occurrence.clone(),
                    geometry_type: geometry_type.clone(),
                    point_key: point_key.clone(),
                    stage_path: stage_path.clone(),
                }),
                GeometryInputTarget::Coordinate { anchor } => Ok(GeometryInputTarget::Coordinate {
                    anchor: anchor.clone(),
                }),
                GeometryInputTarget::GeometryValueMap { .. }
                | GeometryInputTarget::ForGroupOccurrence { .. } => {
                    let mut members = materialize_target(
                        target,
                        Some(resolver),
                        state,
                        current_source_order,
                        false,
                    )?;
                    if members.len() != 1 {
                        return Err("evaluation-collection-index-invalid".to_owned());
                    }
                    match members.pop().expect("one materialized map member") {
                        member @ (GeometryInputTarget::GeometryValue { .. }
                        | GeometryInputTarget::Drawable { .. }) => Ok(member),
                        _ => Err("evaluation-collection-index-unavailable".to_owned()),
                    }
                }
                GeometryInputTarget::CollectionValue { .. }
                | GeometryInputTarget::CollectionIndex { .. } => {
                    Err("evaluation-collection-index-unavailable".to_owned())
                }
            }
        }
        GeometryInputCollectionNode::CarryReference {
            collection_value_id,
            ..
        } => {
            if !seen_value_ids.insert(collection_value_id.clone()) {
                return Err("evaluation-collection-index-unavailable".to_owned());
            }
            let result = state
                .read_geometry_collection(collection_value_id)
                .cloned()
                .ok_or_else(|| "evaluation-collection-index-unavailable".to_owned())
                .and_then(|source_node| {
                    resolve_geometry_collection_node_member(
                        source_node.as_ref(),
                        index,
                        resolver,
                        state,
                        current_source_order,
                        seen_value_ids,
                    )
                });
            seen_value_ids.remove(collection_value_id);
            result
        }
        GeometryInputCollectionNode::GeometryValueMap {
            source,
            source_statement_id,
            instance_path,
            binder_id,
            geometry_type,
            declared_interface_type,
            program,
            execution_position,
            runtime_generation,
            ..
        } => {
            let mut source_target = if let super::types::GeometryInputCollectionSource::Scalar {
                value_id,
                captured_members,
            } = source
            {
                GeometryInputTarget::RangeNumber(range_map_source_member(
                    value_id,
                    captured_members.as_deref(),
                    index,
                    *execution_position,
                    resolver,
                    state,
                )?)
            } else {
                let source_node = match source {
                    super::types::GeometryInputCollectionSource::Scalar { .. } => unreachable!(),
                    super::types::GeometryInputCollectionSource::Value(value_id) => {
                        if !seen_value_ids.insert(value_id.clone()) {
                            return Err("evaluation-collection-index-unavailable".to_owned());
                        }
                        state
                            .read_geometry_collection(value_id)
                            .cloned()
                            .ok_or_else(|| "evaluation-collection-index-unavailable".to_owned())?
                    }
                    super::types::GeometryInputCollectionSource::Node(node) => node.clone(),
                };
                let source_target = resolve_geometry_collection_node_member(
                    source_node.as_ref(),
                    index,
                    resolver,
                    state,
                    current_source_order,
                    seen_value_ids,
                );
                if let super::types::GeometryInputCollectionSource::Value(value_id) = source {
                    seen_value_ids.remove(value_id);
                }
                source_target?
            };
            if matches!(source_target, GeometryInputTarget::GeometryValueMap { .. }) {
                let mut materialized = materialize_target(
                    &source_target,
                    Some(resolver),
                    state,
                    current_source_order,
                    false,
                )?;
                if materialized.len() != 1 {
                    return Err("evaluation-collection-index-invalid".to_owned());
                }
                source_target = materialized.remove(0);
            }
            Ok(GeometryInputTarget::GeometryValueMap {
                occurrence: GeometryValueOccurrence {
                    source_statement_id: source_statement_id.clone(),
                    instance_path: instance_path.clone(),
                    mapped_member_index: Some(index),
                    runtime_generation: *runtime_generation,
                },
                binder_id: binder_id.clone(),
                geometry_type: geometry_type.clone(),
                point_key: None,
                source: Box::new(source_target),
                program: program.clone(),
                execution_position: *execution_position,
                declared_interface_type: declared_interface_type.clone(),
            })
        }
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
            } => resolve_geometry_collection_node_member(
                then_branch,
                index,
                resolver,
                state,
                current_source_order,
                seen_value_ids,
            ),
            ScalarEvaluation::Ok {
                value: ScalarValue::Boolean(false),
                ..
            } => resolve_geometry_collection_node_member(
                else_branch,
                index,
                resolver,
                state,
                current_source_order,
                seen_value_ids,
            ),
            ScalarEvaluation::Error { issue_code, .. } => Err(issue_code),
            ScalarEvaluation::Ok { .. } => Err("evaluation-runtime-value-type-mismatch".to_owned()),
        },
        GeometryInputCollectionNode::Match {
            scrutinee,
            source_order,
            arms,
            scalar_binder_id,
            ..
        } => {
            let (label, bindings) = geometry_collection_match_selection(
                evaluate_document_typed_expression(scrutinee, resolver, state, Some(*source_order)),
                scalar_binder_id.as_deref(),
            )?;
            let (_, branch) = arms
                .iter()
                .find(|(candidate, _)| candidate == &label)
                .ok_or_else(|| "evaluation-runtime-value-type-mismatch".to_owned())?;
            resolve_selected_collection_member_in_scope(
                branch,
                index,
                resolver,
                state,
                current_source_order,
                seen_value_ids,
                bindings,
            )
        }
        GeometryInputCollectionNode::Coalesce {
            left_branch,
            right_branch,
        } => resolve_geometry_collection_node_member(
            left_branch,
            index,
            resolver,
            state,
            current_source_order,
            seen_value_ids,
        )
        .or_else(|issue| {
            if issue.starts_with("evaluation-range-")
                || !matches!(
                    lookup_geometry_collection_node_length_result(left_branch, resolver, state),
                    Ok(None)
                )
            {
                return Err(issue);
            }
            resolve_geometry_collection_node_member(
                right_branch,
                index,
                resolver,
                state,
                current_source_order,
                seen_value_ids,
            )
        }),
    }
}

fn invalid(message: impl Into<String>) -> EvaluationCommandError {
    EvaluationCommandError {
        code: "geometry-input-targets-invalid".to_owned(),
        message: message.into(),
    }
}

fn reject_unexpected_fields(
    object: &serde_json::Map<String, Value>,
    allowed: &[&str],
    context: &str,
) -> Result<(), EvaluationCommandError> {
    if let Some(field) = object
        .keys()
        .find(|field| !allowed.contains(&field.as_str()))
    {
        return Err(invalid(format!("{context}.{field} is not supported")));
    }
    Ok(())
}

fn non_empty_string(
    object: &serde_json::Map<String, Value>,
    key: &str,
    context: &str,
) -> Result<String, EvaluationCommandError> {
    object
        .get(key)
        .and_then(Value::as_str)
        .filter(|value| !value.is_empty())
        .map(ToOwned::to_owned)
        .ok_or_else(|| invalid(format!("{context}.{key} must be a non-empty string")))
}

fn optional_stage_path(
    object: &serde_json::Map<String, Value>,
    context: &str,
) -> Result<Option<Vec<String>>, EvaluationCommandError> {
    let Some(value) = object.get("stagePath") else {
        return Ok(None);
    };
    if value.is_null() {
        return Ok(None);
    }
    let path = value
        .as_array()
        .ok_or_else(|| invalid(format!("{context}.stagePath must be an array")))?;
    path.iter()
        .enumerate()
        .map(|(index, part)| {
            part.as_str()
                .filter(|value| !value.is_empty())
                .map(ToOwned::to_owned)
                .ok_or_else(|| {
                    invalid(format!(
                        "{context}.stagePath[{index}] must be a non-empty string"
                    ))
                })
        })
        .collect::<Result<Vec<_>, _>>()
        .map(Some)
}

fn decode_occurrence(
    value: &Value,
    context: &str,
) -> Result<GeometryValueOccurrence, EvaluationCommandError> {
    let object = value
        .as_object()
        .ok_or_else(|| invalid(format!("{context} must be an object")))?;
    reject_unexpected_fields(
        object,
        &[
            "sourceStatementId",
            "instancePath",
            "mappedMemberIndex",
            "runtimeGeneration",
        ],
        context,
    )?;
    let source_statement_id = non_empty_string(object, "sourceStatementId", context)?;
    let instance_path = object
        .get("instancePath")
        .and_then(Value::as_array)
        .ok_or_else(|| invalid(format!("{context}.instancePath must be an array")))?
        .iter()
        .enumerate()
        .map(|(index, part)| {
            part.as_str()
                .filter(|value| !value.is_empty())
                .map(ToOwned::to_owned)
                .ok_or_else(|| {
                    invalid(format!(
                        "{context}.instancePath[{index}] must be a non-empty string"
                    ))
                })
        })
        .collect::<Result<Vec<_>, _>>()?;
    let mapped_member_index = object
        .get("mappedMemberIndex")
        .and_then(Value::as_u64)
        .map(|value| {
            usize::try_from(value)
                .map_err(|_| invalid(format!("{context}.mappedMemberIndex is too large")))
        })
        .transpose()?;
    let runtime_generation = object
        .get("runtimeGeneration")
        .and_then(Value::as_u64)
        .map(|value| {
            usize::try_from(value)
                .map_err(|_| invalid(format!("{context}.runtimeGeneration is too large")))
        })
        .transpose()?;
    Ok(GeometryValueOccurrence {
        source_statement_id,
        instance_path,
        mapped_member_index,
        runtime_generation,
    })
}

fn decode_collection_source(
    value: &Value,
    context: &str,
) -> Result<super::types::GeometryInputCollectionSource, EvaluationCommandError> {
    let object = value
        .as_object()
        .ok_or_else(|| invalid(format!("{context} must be an object")))?;
    match non_empty_string(object, "kind", context)?.as_str() {
        "scalar" => {
            reject_unexpected_fields(object, &["kind", "valueId"], context)?;
            Ok(super::types::GeometryInputCollectionSource::Scalar {
                value_id: non_empty_string(object, "valueId", context)?,
                captured_members: None,
            })
        }
        "value" => {
            reject_unexpected_fields(object, &["kind", "valueId"], context)?;
            Ok(super::types::GeometryInputCollectionSource::Value(
                non_empty_string(object, "valueId", context)?,
            ))
        }
        "node" => {
            reject_unexpected_fields(object, &["kind", "node"], context)?;
            let node = decode_collection_node(
                object
                    .get("node")
                    .ok_or_else(|| invalid(format!("{context}.node is required")))?,
                &format!("{context}.node"),
            )?;
            Ok(super::types::GeometryInputCollectionSource::Node(
                std::sync::Arc::new(node),
            ))
        }
        _ => Err(invalid(format!(
            "{context}.kind must be value, scalar, or node"
        ))),
    }
}

pub(crate) fn decode_collection_node(
    value: &Value,
    context: &str,
) -> Result<GeometryInputCollectionNode, EvaluationCommandError> {
    let object = value
        .as_object()
        .ok_or_else(|| invalid(format!("{context} must be an object")))?;
    let kind = non_empty_string(object, "kind", context)?;
    match kind.as_str() {
        "none" => {
            reject_unexpected_fields(object, &["kind"], context)?;
            Ok(GeometryInputCollectionNode::None)
        }
        "leaf" => {
            reject_unexpected_fields(object, &["kind", "targets"], context)?;
            let targets = object
                .get("targets")
                .and_then(Value::as_array)
                .ok_or_else(|| invalid(format!("{context}.targets must be an array")))?
                .iter()
                .enumerate()
                .map(|(index, target)| {
                    decode_target(target, &format!("{context}.targets[{index}]"))
                })
                .collect::<Result<Vec<_>, _>>()?;
            if targets.iter().any(|target| {
                matches!(
                    target,
                    GeometryInputTarget::CollectionIndex { .. }
                        | GeometryInputTarget::CollectionValue { .. }
                        | GeometryInputTarget::ForGroupOccurrence { .. }
                )
            }) {
                return Err(invalid(format!(
                    "{context}.targets must contain only resolved geometry targets"
                )));
            }
            Ok(GeometryInputCollectionNode::Leaf { targets })
        }
        "carryReference" => {
            reject_unexpected_fields(
                object,
                &["kind", "collectionValueId", "geometryType"],
                context,
            )?;
            let collection_value_id = non_empty_string(object, "collectionValueId", context)?;
            let source_binding_id = collection_value_id.strip_prefix("carry-collection:");
            if !source_binding_id.is_some_and(|value| {
                value
                    .strip_prefix("binding:")
                    .is_some_and(|binding_id| !binding_id.is_empty())
                    || value
                        .strip_prefix("module-binding:")
                        .is_some_and(|binding_id| !binding_id.is_empty())
            }) {
                return Err(invalid(format!(
                    "{context}.collectionValueId must be a canonical carry collection identity"
                )));
            }
            let geometry_type = non_empty_string(object, "geometryType", context)?;
            if !["point", "line", "path"].contains(&geometry_type.as_str()) {
                return Err(invalid(format!(
                    "{context}.geometryType must be point, line, or path"
                )));
            }
            Ok(GeometryInputCollectionNode::CarryReference {
                collection_value_id,
                geometry_type,
            })
        }
        "geometryValueMap" => {
            reject_unexpected_fields(
                object,
                &[
                    "kind",
                    "source",
                    "sourceStatementId",
                    "instancePath",
                    "binderId",
                    "geometryType",
                    "declaredInterfaceType",
                    "program",
                    "executionPosition",
                    "runtimeGeneration",
                    "frameOwnerIds",
                ],
                context,
            )?;
            let source = decode_collection_source(
                object
                    .get("source")
                    .ok_or_else(|| invalid(format!("{context}.source is required")))?,
                &format!("{context}.source"),
            )?;
            let instance_path = object
                .get("instancePath")
                .and_then(Value::as_array)
                .ok_or_else(|| invalid(format!("{context}.instancePath must be an array")))?
                .iter()
                .enumerate()
                .map(|(index, part)| {
                    part.as_str()
                        .filter(|value| !value.is_empty())
                        .map(ToOwned::to_owned)
                        .ok_or_else(|| {
                            invalid(format!(
                                "{context}.instancePath[{index}] must be a non-empty string"
                            ))
                        })
                })
                .collect::<Result<Vec<_>, _>>()?;
            let geometry_type = non_empty_string(object, "geometryType", context)?;
            let declared_interface_type =
                non_empty_string(object, "declaredInterfaceType", context)?;
            if !["point", "line", "path"].contains(&geometry_type.as_str())
                || !["point", "line", "path"].contains(&declared_interface_type.as_str())
            {
                return Err(invalid(format!(
                    "{context} geometry types must be point, line, or path"
                )));
            }
            let execution_position = object
                .get("executionPosition")
                .and_then(Value::as_f64)
                .filter(|value| value.is_finite())
                .ok_or_else(|| invalid(format!("{context}.executionPosition must be finite")))?;
            let runtime_generation = object
                .get("runtimeGeneration")
                .and_then(Value::as_u64)
                .map(|value| {
                    usize::try_from(value)
                        .map_err(|_| invalid(format!("{context}.runtimeGeneration is too large")))
                })
                .transpose()?;
            let frame_owner_ids = object
                .get("frameOwnerIds")
                .map(|owners| {
                    owners
                        .as_array()
                        .ok_or_else(|| {
                            invalid(format!("{context}.frameOwnerIds must be an array"))
                        })?
                        .iter()
                        .map(|owner| {
                            owner
                                .as_str()
                                .filter(|id| !id.is_empty())
                                .map(ToOwned::to_owned)
                                .ok_or_else(|| {
                                    invalid(format!(
                                        "{context}.frameOwnerIds must contain non-empty strings"
                                    ))
                                })
                        })
                        .collect::<Result<Vec<_>, _>>()
                })
                .transpose()?
                .unwrap_or_default();
            let program = super::geometry_value_runtime::decode_geometry_value_node(
                object
                    .get("program")
                    .ok_or_else(|| invalid(format!("{context}.program is required")))?,
            )
            .map_err(|error| invalid(format!("{context}.program is invalid: {error}")))?;
            Ok(GeometryInputCollectionNode::GeometryValueMap {
                source,
                source_statement_id: non_empty_string(object, "sourceStatementId", context)?,
                instance_path,
                binder_id: non_empty_string(object, "binderId", context)?,
                geometry_type,
                declared_interface_type,
                program: std::sync::Arc::new(program),
                execution_position,
                runtime_generation,
                frame_owner_ids,
            })
        }
        "if" => {
            reject_unexpected_fields(
                object,
                &[
                    "kind",
                    "condition",
                    "sourceOrder",
                    "thenBranch",
                    "elseBranch",
                ],
                context,
            )?;
            let condition = super::scalars::validate_typed_expression_payload(
                object
                    .get("condition")
                    .ok_or_else(|| invalid(format!("{context}.condition is required")))?,
            )
            .map_err(|issue| invalid(format!("{context}.condition is invalid: {issue:?}")))?;
            let then_branch = decode_collection_node(
                object
                    .get("thenBranch")
                    .ok_or_else(|| invalid(format!("{context}.thenBranch is required")))?,
                &format!("{context}.thenBranch"),
            )?;
            let else_branch = decode_collection_node(
                object
                    .get("elseBranch")
                    .ok_or_else(|| invalid(format!("{context}.elseBranch is required")))?,
                &format!("{context}.elseBranch"),
            )?;
            let source_order = object
                .get("sourceOrder")
                .and_then(Value::as_f64)
                .filter(|value| value.is_finite() && *value >= 0.0)
                .ok_or_else(|| {
                    invalid(format!(
                        "{context}.sourceOrder must be a non-negative number"
                    ))
                })?;
            Ok(GeometryInputCollectionNode::If {
                condition: std::sync::Arc::new(condition),
                source_order,
                then_branch: Box::new(then_branch),
                else_branch: Box::new(else_branch),
            })
        }
        "match" => {
            reject_unexpected_fields(
                object,
                &["kind", "scrutinee", "sourceOrder", "arms", "matchValueId"],
                context,
            )?;
            let scrutinee = super::scalars::validate_typed_expression_payload(
                object
                    .get("scrutinee")
                    .ok_or_else(|| invalid(format!("{context}.scrutinee is required")))?,
            )
            .map_err(|issue| invalid(format!("{context}.scrutinee is invalid: {issue:?}")))?;
            let mut scalar_binder_id = None;
            let arms = object
                .get("arms")
                .and_then(Value::as_array)
                .ok_or_else(|| invalid(format!("{context}.arms must be an array")))?
                .iter()
                .enumerate()
                .map(|(index, arm)| {
                    let arm_object = arm.as_object().ok_or_else(|| {
                        invalid(format!("{context}.arms[{index}] must be an object"))
                    })?;
                    reject_unexpected_fields(
                        arm_object,
                        &["label", "value", "binderId"],
                        &format!("{context}.arms[{index}]"),
                    )?;
                    let label =
                        non_empty_string(arm_object, "label", &format!("{context}.arms[{index}]"))?;
                    if arm_object.contains_key("binderId") {
                        if label != "some" || scalar_binder_id.is_some() ||
                           !matches!(super::scalars::declared_scalar_expression_type(&scrutinee), Some(ScalarType::Optional { .. })) {
                            return Err(invalid(format!("{context}.arms[{index}].binderId is not a scalar optional some binder")));
                        }
                        scalar_binder_id = Some(non_empty_string(arm_object, "binderId", &format!("{context}.arms[{index}]"))?);
                    }
                    let value = decode_collection_node(
                        arm_object.get("value").ok_or_else(|| {
                            invalid(format!("{context}.arms[{index}].value is required"))
                        })?,
                        &format!("{context}.arms[{index}].value"),
                    )?;
                    Ok((label, value))
                })
                .collect::<Result<Vec<_>, EvaluationCommandError>>()?;
            let source_order = object
                .get("sourceOrder")
                .and_then(Value::as_f64)
                .filter(|value| value.is_finite() && *value >= 0.0)
                .ok_or_else(|| {
                    invalid(format!(
                        "{context}.sourceOrder must be a non-negative number"
                    ))
                })?;
            let match_value_id = non_empty_string(object, "matchValueId", context)?;
            Ok(GeometryInputCollectionNode::Match {
                match_value_id,
                scrutinee: std::sync::Arc::new(scrutinee),
                source_order,
                arms,
                scalar_binder_id,
            })
        }
        "coalesce" => {
            reject_unexpected_fields(object, &["kind", "leftBranch", "rightBranch"], context)?;
            let left_branch = decode_collection_node(
                object
                    .get("leftBranch")
                    .ok_or_else(|| invalid(format!("{context}.leftBranch is required")))?,
                &format!("{context}.leftBranch"),
            )?;
            let right_branch = decode_collection_node(
                object
                    .get("rightBranch")
                    .ok_or_else(|| invalid(format!("{context}.rightBranch is required")))?,
                &format!("{context}.rightBranch"),
            )?;
            Ok(GeometryInputCollectionNode::Coalesce {
                left_branch: Box::new(left_branch),
                right_branch: Box::new(right_branch),
            })
        }
        _ => Err(invalid(format!("{context}.kind is unsupported"))),
    }
}

pub(crate) fn decode_target(
    value: &Value,
    context: &str,
) -> Result<GeometryInputTarget, EvaluationCommandError> {
    let object = value
        .as_object()
        .ok_or_else(|| invalid(format!("{context} must be an object")))?;
    let kind = non_empty_string(object, "kind", context)?;
    match kind.as_str() {
        "drawable" => {
            reject_unexpected_fields(
                object,
                &["kind", "elementId", "geometryType", "pointKey", "stagePath"],
                context,
            )?;
            let geometry_type = non_empty_string(object, "geometryType", context)?;
            if geometry_type != "point" && geometry_type != "line" && geometry_type != "path" {
                return Err(invalid(format!(
                    "{context}.geometryType must be point, line, or path"
                )));
            }
            Ok(GeometryInputTarget::Drawable {
                element_id: non_empty_string(object, "elementId", context)?,
                geometry_type,
                point_key: object
                    .get("pointKey")
                    .and_then(Value::as_str)
                    .map(ToOwned::to_owned),
                stage_path: optional_stage_path(object, context)?,
            })
        }
        "forGroupOccurrence" => {
            reject_unexpected_fields(
                object,
                &[
                    "kind",
                    "templateElementId",
                    "geometryType",
                    "pointKey",
                    "stagePath",
                    "targetSourceOrder",
                    "index",
                ],
                context,
            )?;
            let geometry_type = non_empty_string(object, "geometryType", context)?;
            if geometry_type != "point" && geometry_type != "line" && geometry_type != "path" {
                return Err(invalid(format!(
                    "{context}.geometryType must be point, line, or path"
                )));
            }
            let target_source_order = object
                .get("targetSourceOrder")
                .and_then(Value::as_f64)
                .filter(|value| value.is_finite())
                .ok_or_else(|| {
                    invalid(format!(
                        "{context}.targetSourceOrder must be a finite number"
                    ))
                })?;
            let index = match object.get("index") {
                None | Some(Value::Null) => None,
                Some(value) => Some(
                    super::scalars::validate_typed_expression_payload(value).map_err(|issue| {
                        invalid(format!("{context}.index is invalid: {issue:?}"))
                    })?,
                ),
            };
            Ok(GeometryInputTarget::ForGroupOccurrence {
                template_element_id: non_empty_string(object, "templateElementId", context)?,
                geometry_type,
                point_key: object
                    .get("pointKey")
                    .and_then(Value::as_str)
                    .map(ToOwned::to_owned),
                target_source_order,
                stage_path: optional_stage_path(object, context)?,
                index: index.map(Box::new),
            })
        }
        "geometryValue" => {
            reject_unexpected_fields(
                object,
                &[
                    "kind",
                    "occurrence",
                    "geometryType",
                    "pointKey",
                    "stagePath",
                ],
                context,
            )?;
            let geometry_type = non_empty_string(object, "geometryType", context)?;
            if geometry_type != "point" && geometry_type != "line" && geometry_type != "path" {
                return Err(invalid(format!(
                    "{context}.geometryType must be point, line, or path"
                )));
            }
            Ok(GeometryInputTarget::GeometryValue {
                occurrence: decode_occurrence(
                    object
                        .get("occurrence")
                        .ok_or_else(|| invalid(format!("{context}.occurrence is required")))?,
                    &format!("{context}.occurrence"),
                )?,
                geometry_type,
                point_key: object
                    .get("pointKey")
                    .and_then(Value::as_str)
                    .map(ToOwned::to_owned),
                stage_path: optional_stage_path(object, context)?,
            })
        }
        "geometryCarry" => {
            reject_unexpected_fields(
                object,
                &["kind", "bindingId", "geometryType", "pointKey", "stagePath"],
                context,
            )?;
            let geometry_type = non_empty_string(object, "geometryType", context)?;
            if geometry_type != "point" && geometry_type != "line" && geometry_type != "path" {
                return Err(invalid(format!(
                    "{context}.geometryType must be point, line, or path"
                )));
            }
            Ok(GeometryInputTarget::GeometryValue {
                occurrence: GeometryValueOccurrence {
                    source_statement_id: non_empty_string(object, "bindingId", context)?,
                    instance_path: Vec::new(),
                    mapped_member_index: None,
                    runtime_generation: None,
                },
                geometry_type,
                point_key: object
                    .get("pointKey")
                    .and_then(Value::as_str)
                    .map(ToOwned::to_owned),
                stage_path: optional_stage_path(object, context)?,
            })
        }
        "geometryValueMap" => {
            reject_unexpected_fields(
                object,
                &[
                    "kind",
                    "occurrence",
                    "binderId",
                    "geometryType",
                    "pointKey",
                    "source",
                    "program",
                    "executionPosition",
                    "declaredInterfaceType",
                ],
                context,
            )?;
            let geometry_type = non_empty_string(object, "geometryType", context)?;
            if geometry_type != "point" && geometry_type != "line" && geometry_type != "path" {
                return Err(invalid(format!(
                    "{context}.geometryType must be point, line, or path"
                )));
            }
            let declared_interface_type =
                non_empty_string(object, "declaredInterfaceType", context)?;
            if declared_interface_type != "point"
                && declared_interface_type != "line"
                && declared_interface_type != "path"
            {
                return Err(invalid(format!(
                    "{context}.declaredInterfaceType must be point, line, or path"
                )));
            }
            let execution_position = object
                .get("executionPosition")
                .and_then(Value::as_f64)
                .filter(|value| value.is_finite())
                .ok_or_else(|| invalid(format!("{context}.executionPosition must be finite")))?;
            let source = decode_target(
                object
                    .get("source")
                    .ok_or_else(|| invalid(format!("{context}.source is required")))?,
                &format!("{context}.source"),
            )?;
            if matches!(
                source,
                GeometryInputTarget::CollectionIndex { .. }
                    | GeometryInputTarget::GeometryValueMap { .. }
                    | GeometryInputTarget::ForGroupOccurrence { .. }
            ) {
                return Err(invalid(format!(
                    "{context}.source must be an already-resolved geometry target"
                )));
            }
            let program = super::geometry_value_runtime::decode_geometry_value_node(
                object
                    .get("program")
                    .ok_or_else(|| invalid(format!("{context}.program is required")))?,
            )
            .map_err(|error| invalid(format!("{context}.program is invalid: {error}")))?;
            Ok(GeometryInputTarget::GeometryValueMap {
                occurrence: decode_occurrence(
                    object
                        .get("occurrence")
                        .ok_or_else(|| invalid(format!("{context}.occurrence is required")))?,
                    &format!("{context}.occurrence"),
                )?,
                binder_id: non_empty_string(object, "binderId", context)?,
                geometry_type,
                point_key: object
                    .get("pointKey")
                    .and_then(Value::as_str)
                    .map(ToOwned::to_owned),
                source: Box::new(source),
                program: std::sync::Arc::new(program),
                execution_position,
                declared_interface_type,
            })
        }
        "coordinate" => {
            reject_unexpected_fields(object, &["kind", "anchor"], context)?;
            let anchor = object
                .get("anchor")
                .ok_or_else(|| invalid(format!("{context}.anchor is required")))?;
            if !anchor.is_object() {
                return Err(invalid(format!("{context}.anchor must be an object")));
            }
            Ok(GeometryInputTarget::Coordinate {
                anchor: anchor.clone(),
            })
        }
        "collectionValue" => {
            reject_unexpected_fields(
                object,
                &["kind", "collectionValueId", "targetSourceOrder", "value"],
                context,
            )?;
            let target_source_order = object
                .get("targetSourceOrder")
                .and_then(Value::as_f64)
                .filter(|value| value.is_finite())
                .ok_or_else(|| {
                    invalid(format!(
                        "{context}.targetSourceOrder must be a finite number"
                    ))
                })?;
            let value = decode_collection_node(
                object
                    .get("value")
                    .ok_or_else(|| invalid(format!("{context}.value is required")))?,
                &format!("{context}.value"),
            )?;
            Ok(GeometryInputTarget::CollectionValue {
                collection_value_id: non_empty_string(object, "collectionValueId", context)?,
                target_source_order,
                value,
            })
        }
        "collectionIndex" => {
            reject_unexpected_fields(
                object,
                &[
                    "kind",
                    "collectionValueId",
                    "collectionLength",
                    "targetSourceOrder",
                    "index",
                    "members",
                    "value",
                    "pointKey",
                ],
                context,
            )?;
            let point_key = match object.get("pointKey") {
                None => None,
                Some(Value::String(value)) if value == "start" => Some(CollectionPointKey::Start),
                Some(Value::String(value)) if value == "end" => Some(CollectionPointKey::End),
                _ => return Err(invalid(format!("{context}.pointKey must be start or end"))),
            };
            let collection_length = match object.get("collectionLength") {
                None | Some(Value::Null) => None,
                Some(value) => {
                    let length = value.as_f64().ok_or_else(|| {
                        invalid(format!(
                            "{context}.collectionLength must be a number or null"
                        ))
                    })?;
                    if !length.is_finite() || length < 0.0 || length.fract() != 0.0 {
                        return Err(invalid(format!(
                            "{context}.collectionLength must be a non-negative integer"
                        )));
                    }
                    Some(length)
                }
            };
            let target_source_order = object
                .get("targetSourceOrder")
                .and_then(Value::as_f64)
                .filter(|value| value.is_finite())
                .ok_or_else(|| {
                    invalid(format!(
                        "{context}.targetSourceOrder must be a finite number"
                    ))
                })?;
            let index = super::scalars::validate_typed_expression_payload(
                object
                    .get("index")
                    .ok_or_else(|| invalid(format!("{context}.index is required")))?,
            )
            .map_err(|issue| invalid(format!("{context}.index is invalid: {issue:?}")))?;
            let members = object
                .get("members")
                .and_then(Value::as_array)
                .ok_or_else(|| invalid(format!("{context}.members must be an array")))?
                .iter()
                .enumerate()
                .map(|(member_index, member)| {
                    decode_target(member, &format!("{context}.members[{member_index}]"))
                })
                .collect::<Result<Vec<_>, _>>()?;
            let value = object
                .get("value")
                .map(|value| decode_collection_node(value, &format!("{context}.value")))
                .transpose()?;
            if members.iter().any(|member| {
                matches!(
                    member,
                    GeometryInputTarget::CollectionIndex { .. }
                        | GeometryInputTarget::CollectionValue { .. }
                )
            }) {
                return Err(invalid(format!(
                    "{context}.members must not contain collectionIndex targets"
                )));
            }
            Ok(GeometryInputTarget::CollectionIndex {
                point_key,
                collection_value_id: non_empty_string(object, "collectionValueId", context)?,
                collection_length,
                target_source_order,
                index: Box::new(index),
                members,
                value,
            })
        }
        _ => Err(invalid(format!("{context}.kind is unsupported"))),
    }
}

pub(crate) fn decode_geometry_input_targets(
    payload: Option<&Value>,
) -> Result<GeometryInputTargets, EvaluationCommandError> {
    let Some(payload) = payload else {
        return Ok(HashMap::new());
    };
    let entries = payload
        .as_array()
        .ok_or_else(|| invalid("geometryInputTargets must be an array"))?;
    let mut output = HashMap::new();
    for (index, entry) in entries.iter().enumerate() {
        let context = format!("geometryInputTargets[{index}]");
        let object = entry
            .as_object()
            .ok_or_else(|| invalid(format!("{context} must be an object")))?;
        reject_unexpected_fields(object, &["elementId", "parameters"], &context)?;
        let element_id = non_empty_string(object, "elementId", &context)?;
        if output.contains_key(&element_id) {
            return Err(invalid(format!("{context}.elementId is duplicated")));
        }
        let parameters = object
            .get("parameters")
            .and_then(Value::as_array)
            .ok_or_else(|| invalid(format!("{context}.parameters must be an array")))?;
        let mut by_parameter = HashMap::new();
        for (parameter_index, parameter) in parameters.iter().enumerate() {
            let parameter_context = format!("{context}.parameters[{parameter_index}]");
            let parameter_object = parameter
                .as_object()
                .ok_or_else(|| invalid(format!("{parameter_context} must be an object")))?;
            reject_unexpected_fields(
                parameter_object,
                &["parameterKey", "target"],
                &parameter_context,
            )?;
            let parameter_key =
                non_empty_string(parameter_object, "parameterKey", &parameter_context)?;
            if by_parameter.contains_key(&parameter_key) {
                return Err(invalid(format!(
                    "{parameter_context}.parameterKey is duplicated"
                )));
            }
            let target_value = parameter_object
                .get("target")
                .ok_or_else(|| invalid(format!("{parameter_context}.target is required")))?;
            let targets = if let Some(targets) = target_value.as_array() {
                targets
                    .iter()
                    .enumerate()
                    .map(|(target_index, target)| {
                        decode_target(
                            target,
                            &format!("{parameter_context}.target[{target_index}]"),
                        )
                    })
                    .collect::<Result<Vec<_>, _>>()?
            } else {
                vec![decode_target(
                    target_value,
                    &format!("{parameter_context}.target"),
                )?]
            };
            by_parameter.insert(parameter_key, targets);
        }
        output.insert(element_id, by_parameter);
    }
    Ok(output)
}

fn is_point_anchor_parameter(element: &Value, parameter_key: &str) -> bool {
    (element.get("type").and_then(Value::as_str) == Some("polyline")
        && parameter_key
            .strip_prefix("points:")
            .and_then(|index| index.parse::<usize>().ok())
            .is_some())
        || (parameter_key == "source"
            && element.get("type").and_then(Value::as_str) == Some("materializedPoint"))
        || matches!(
            parameter_key,
            "points"
                | "start"
                | "end"
                | "startPoint"
                | "endPoint"
                | "from"
                | "fromPoint"
                | "base"
                | "basePoint"
                | "splitPoint"
                | "point"
                | "centerPoint"
                | "point1"
                | "point2"
                | "point3"
                | "axisPoint1"
                | "axisPoint2"
                | "originPoint"
                | "anchor"
        )
        || (parameter_key.starts_with("intermediate:") && parameter_key.ends_with(":point"))
}

fn point_anchor_for_target(
    target: &GeometryInputTarget,
    allow_line_path_endpoint: bool,
) -> Option<Value> {
    match target {
        GeometryInputTarget::Drawable {
            geometry_type,
            element_id,
            point_key,
            stage_path,
        } if geometry_type == "point"
            || (allow_line_path_endpoint
                && (geometry_type == "line" || geometry_type == "path")
                && matches!(point_key.as_deref(), Some("start" | "end"))) =>
        {
            Some(match point_key {
                Some(point_key) => json!({
                    "mode": "derived",
                    "elementId": element_id,
                    "pointKey": point_key,
                    "stagePath": stage_path,
                }),
                None => {
                    json!({ "mode": "reference", "pointId": element_id, "stagePath": stage_path })
                }
            })
        }
        GeometryInputTarget::GeometryValue {
            geometry_type,
            occurrence,
            point_key,
            stage_path,
        } if geometry_type == "point"
            || (allow_line_path_endpoint
                && (geometry_type == "line" || geometry_type == "path")
                && matches!(point_key.as_deref(), Some("start" | "end"))) =>
        {
            let mut anchor = json!({
                "mode": "geometryValue",
                "occurrence": {
                    "sourceStatementId": occurrence.source_statement_id,
                    "instancePath": occurrence.instance_path,
                },
            });
            if let Some(mapped_member_index) = occurrence.mapped_member_index {
                anchor["occurrence"]["mappedMemberIndex"] = json!(mapped_member_index);
            }
            if let Some(runtime_generation) = occurrence.runtime_generation {
                anchor["occurrence"]["runtimeGeneration"] = json!(runtime_generation);
            }
            if let Some(point_key) = point_key {
                anchor["pointKey"] = Value::String(point_key.clone());
            }
            if let Some(stage_path) = stage_path {
                anchor["stagePath"] = json!(stage_path);
            }
            Some(anchor)
        }
        GeometryInputTarget::Coordinate { anchor } => Some(anchor.clone()),
        GeometryInputTarget::GeometryValueMap { .. }
        | GeometryInputTarget::CollectionValue { .. }
        | GeometryInputTarget::CollectionIndex { .. }
        | GeometryInputTarget::ForGroupOccurrence { .. } => None,
        _ => None,
    }
}

fn materialize_collection_node_with_seen(
    node: &GeometryInputCollectionNode,
    resolver: Option<&dyn ScalarDocumentBindingResolver>,
    state: &mut EvaluationState,
    current_source_order: Option<f64>,
    seen_value_ids: &mut HashSet<String>,
) -> Result<Vec<GeometryInputTarget>, String> {
    match node {
        GeometryInputCollectionNode::CapturedMatch { bindings, branch } => {
            super::scalar_expression_runtime::with_lexical_geometry_bindings(
                state,
                bindings.clone(),
                |state| {
                    materialize_collection_node_with_seen(
                        branch,
                        resolver,
                        state,
                        current_source_order,
                        seen_value_ids,
                    )
                },
            )
        }
        GeometryInputCollectionNode::None => {
            Err("evaluation-collection-index-unavailable".to_owned())
        }
        GeometryInputCollectionNode::Leaf { targets } => targets
            .iter()
            .map(|target| materialize_target(target, resolver, state, current_source_order, false))
            .collect::<Result<Vec<_>, _>>()
            .map(|groups| groups.into_iter().flatten().collect()),
        GeometryInputCollectionNode::CarryReference {
            collection_value_id,
            ..
        } => {
            if !seen_value_ids.insert(collection_value_id.clone()) {
                return Err("evaluation-collection-index-unavailable".to_owned());
            }
            let result = state
                .read_geometry_collection(collection_value_id)
                .cloned()
                .ok_or_else(|| "evaluation-collection-index-unavailable".to_owned())
                .and_then(|source_node| {
                    materialize_collection_node_with_seen(
                        source_node.as_ref(),
                        resolver,
                        state,
                        current_source_order,
                        seen_value_ids,
                    )
                });
            seen_value_ids.remove(collection_value_id);
            result
        }
        GeometryInputCollectionNode::GeometryValueMap { .. } => {
            let Some(resolver) = resolver else {
                return Err("evaluation-binding-unavailable".to_owned());
            };
            let length = lookup_geometry_collection_node_length_result(node, resolver, state)?
                .filter(|length| length.is_finite() && *length >= 0.0 && length.fract() == 0.0)
                .and_then(|length| usize::try_from(length as u64).ok())
                .ok_or_else(|| "evaluation-collection-index-unavailable".to_owned())?;
            (0..length)
                .map(|index| {
                    let target = resolve_geometry_collection_node_member(
                        node,
                        index,
                        resolver,
                        state,
                        current_source_order,
                        &mut HashSet::new(),
                    )?;
                    materialize_target(&target, Some(resolver), state, current_source_order, false)
                })
                .collect::<Result<Vec<_>, _>>()
                .map(|groups| groups.into_iter().flatten().collect())
        }
        GeometryInputCollectionNode::If {
            condition,
            source_order,
            then_branch,
            else_branch,
        } => {
            let Some(resolver) = resolver else {
                return Err("evaluation-binding-unavailable".to_owned());
            };
            match evaluate_document_typed_expression(
                condition,
                resolver,
                state,
                Some(*source_order),
            ) {
                ScalarEvaluation::Ok {
                    value: ScalarValue::Boolean(value),
                    ..
                } => materialize_collection_node_with_seen(
                    if value { then_branch } else { else_branch },
                    Some(resolver),
                    state,
                    current_source_order,
                    seen_value_ids,
                ),
                ScalarEvaluation::Error { issue_code, .. } => Err(issue_code),
                ScalarEvaluation::Ok { .. } => {
                    Err("evaluation-runtime-value-type-mismatch".to_owned())
                }
            }
        }
        GeometryInputCollectionNode::Match {
            scrutinee,
            source_order,
            arms,
            scalar_binder_id,
            ..
        } => {
            let Some(resolver) = resolver else {
                return Err("evaluation-binding-unavailable".to_owned());
            };
            let (label, bindings) = geometry_collection_match_selection(
                evaluate_document_typed_expression(scrutinee, resolver, state, Some(*source_order)),
                scalar_binder_id.as_deref(),
            )?;
            let (_, branch) = arms
                .iter()
                .find(|(candidate, _)| candidate == &label)
                .ok_or_else(|| "evaluation-runtime-value-type-mismatch".to_owned())?;
            super::scalar_expression_runtime::with_lexical_geometry_bindings(
                state,
                bindings,
                |state| {
                    materialize_collection_node_with_seen(
                        branch,
                        Some(resolver),
                        state,
                        current_source_order,
                        seen_value_ids,
                    )
                },
            )
        }
        GeometryInputCollectionNode::Coalesce {
            left_branch,
            right_branch,
        } => {
            match materialize_collection_node_with_seen(
                left_branch,
                resolver,
                state,
                current_source_order,
                seen_value_ids,
            ) {
                Ok(value) => Ok(value),
                Err(issue)
                    if issue.starts_with("evaluation-range-")
                        || resolver.is_some_and(|resolver| {
                            !matches!(
                                lookup_geometry_collection_node_length_result(
                                    left_branch,
                                    resolver,
                                    state
                                ),
                                Ok(None)
                            )
                        }) =>
                {
                    Err(issue)
                }
                Err(_) => materialize_collection_node_with_seen(
                    right_branch,
                    resolver,
                    state,
                    current_source_order,
                    seen_value_ids,
                ),
            }
        }
    }
}

/// Preserve a selected mapped program and its recursively selected source.
pub(crate) fn clone_selected_geometry_target(
    target: &GeometryInputTarget,
    state: &EvaluationState,
) -> Result<GeometryInputTarget, String> {
    if let GeometryInputTarget::GeometryValueMap {
        occurrence,
        binder_id,
        geometry_type,
        point_key,
        source,
        program,
        execution_position,
        declared_interface_type,
    } = target
    {
        // Only a realized operand may shed its mapped program. This is a
        // read-only scalar cache hit, not a change to ordinary materialization
        // (carry snapshots must still refresh through that existing path).
        if state.computed_geometry_values.contains_key(occurrence)
            || state
                .geometry_value_errors
                .iter()
                .any(|error| error.occurrence == *occurrence)
        {
            return Ok(GeometryInputTarget::GeometryValue {
                occurrence: occurrence.clone(),
                geometry_type: geometry_type.clone(),
                point_key: point_key.clone(),
                stage_path: None,
            });
        }
        return Ok(GeometryInputTarget::GeometryValueMap {
            occurrence: occurrence.clone(),
            binder_id: binder_id.clone(),
            geometry_type: geometry_type.clone(),
            point_key: point_key.clone(),
            source: Box::new(clone_selected_geometry_target(source, state)?),
            program: program.clone(),
            execution_position: *execution_position,
            declared_interface_type: declared_interface_type.clone(),
        });
    }
    clone_static_geometry_input_target(target)
}

fn clone_static_geometry_input_target(
    target: &GeometryInputTarget,
) -> Result<GeometryInputTarget, String> {
    match target {
        GeometryInputTarget::CapturedUnavailable {
            geometry_type,
            issue_code,
        } => Ok(GeometryInputTarget::CapturedUnavailable {
            geometry_type: geometry_type.clone(),
            issue_code: issue_code.clone(),
        }),
        GeometryInputTarget::RangeNumber(value) => Ok(GeometryInputTarget::RangeNumber(*value)),
        GeometryInputTarget::Drawable {
            element_id,
            geometry_type,
            point_key,
            stage_path,
        } => Ok(GeometryInputTarget::Drawable {
            element_id: element_id.clone(),
            geometry_type: geometry_type.clone(),
            point_key: point_key.clone(),
            stage_path: stage_path.clone(),
        }),
        GeometryInputTarget::GeometryValue {
            occurrence,
            geometry_type,
            point_key,
            stage_path,
        } => Ok(GeometryInputTarget::GeometryValue {
            occurrence: occurrence.clone(),
            geometry_type: geometry_type.clone(),
            point_key: point_key.clone(),
            stage_path: stage_path.clone(),
        }),
        GeometryInputTarget::Coordinate { anchor } => Ok(GeometryInputTarget::Coordinate {
            anchor: anchor.clone(),
        }),
        GeometryInputTarget::ForGroupOccurrence { .. }
        | GeometryInputTarget::GeometryValueMap { .. }
        | GeometryInputTarget::CollectionValue { .. }
        | GeometryInputTarget::CollectionIndex { .. } => {
            Err("evaluation-collection-index-unavailable".to_owned())
        }
    }
}

pub(crate) fn materialize_collection_node(
    node: &GeometryInputCollectionNode,
    resolver: Option<&dyn ScalarDocumentBindingResolver>,
    state: &mut EvaluationState,
    current_source_order: Option<f64>,
) -> Result<Vec<GeometryInputTarget>, String> {
    materialize_collection_node_with_seen(
        node,
        resolver,
        state,
        current_source_order,
        &mut HashSet::new(),
    )
}

/// Preserve the selected member identity and its stage while projecting the
/// compiler-authored endpoint. Captured failures stay failures.
pub(crate) fn project_selected_collection_point(
    mut target: GeometryInputTarget,
    point_key: Option<CollectionPointKey>,
) -> Result<GeometryInputTarget, String> {
    let Some(selector) = point_key else {
        return Ok(target);
    };
    match &mut target {
        GeometryInputTarget::CapturedUnavailable { .. } => return Ok(target),
        GeometryInputTarget::Drawable {
            geometry_type,
            point_key,
            ..
        }
        | GeometryInputTarget::GeometryValue {
            geometry_type,
            point_key,
            ..
        }
        | GeometryInputTarget::ForGroupOccurrence {
            geometry_type,
            point_key,
            ..
        }
        | GeometryInputTarget::GeometryValueMap {
            geometry_type,
            point_key,
            ..
        } => {
            if point_key.is_some() || !matches!(geometry_type.as_str(), "line" | "path") {
                return Err("evaluation-geometry-property-unavailable".to_owned());
            }
            *geometry_type = "point".to_owned();
            *point_key = Some(selector.as_str().to_owned());
        }
        _ => return Err("evaluation-geometry-property-unavailable".to_owned()),
    }
    Ok(target)
}
fn project_selected_collection_targets(
    targets: Vec<GeometryInputTarget>,
    point_key: Option<CollectionPointKey>,
) -> Result<Vec<GeometryInputTarget>, String> {
    if point_key.is_none() {
        return Ok(targets);
    }
    if targets.len() != 1 {
        return Err("evaluation-collection-index-invalid".to_owned());
    }
    targets
        .into_iter()
        .map(|target| project_selected_collection_point(target, point_key))
        .collect()
}

fn materialize_selected_collection_member(
    node: &GeometryInputCollectionNode,
    index: usize,
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &mut EvaluationState,
    current_source_order: Option<f64>,
) -> Result<Vec<GeometryInputTarget>, String> {
    let selected = resolve_geometry_collection_node_member(
        node,
        index,
        resolver,
        state,
        current_source_order,
        &mut HashSet::new(),
    )?;
    let mut materialized = materialize_target(
        &selected,
        Some(resolver),
        state,
        current_source_order,
        false,
    )?;
    if materialized.len() != 1 {
        return Err("evaluation-collection-index-invalid".to_owned());
    }
    let selected = materialized.remove(0);
    if matches!(
        selected,
        GeometryInputTarget::CollectionIndex { .. }
            | GeometryInputTarget::CollectionValue { .. }
            | GeometryInputTarget::GeometryValueMap { .. }
            | GeometryInputTarget::ForGroupOccurrence { .. }
    ) {
        return Err("evaluation-collection-index-invalid".to_owned());
    }
    match &selected {
        GeometryInputTarget::Drawable {
            element_id,
            stage_path,
            ..
        } => state.actual_reads.stage(element_id, stage_path.as_deref()),
        GeometryInputTarget::GeometryValue { occurrence, .. } => {
            state.actual_reads.geometry(occurrence)
        }
        _ => {}
    }
    Ok(vec![selected])
}

pub(crate) fn materialize_geometry_value_occurrence(
    occurrence: &super::GeometryValueOccurrence,
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &mut EvaluationState,
) -> Result<(), String> {
    if let Some(source) = state.lazy_geometry_value_programs.get(occurrence) {
        let entries = super::geometry_value_runtime::decode_geometry_value_program(Some(
            &Value::Array(vec![source.clone()]),
        ))
        .map_err(|_| "evaluation-geometry-value-unavailable".to_owned())?;
        state.computed_geometry_values.remove(occurrence);
        super::geometry_value_runtime::evaluate_geometry_value_entry(&entries[0], resolver, state);
    }
    Ok(())
}

fn materialize_target(
    target: &GeometryInputTarget,
    resolver: Option<&dyn ScalarDocumentBindingResolver>,
    state: &mut EvaluationState,
    current_source_order: Option<f64>,
    allow_equal_source_order: bool,
) -> Result<Vec<GeometryInputTarget>, String> {
    match target {
        GeometryInputTarget::CapturedUnavailable { issue_code, .. } => Err(issue_code.clone()),
        GeometryInputTarget::GeometryValue { occurrence, .. }
            if occurrence.mapped_member_index.is_none() =>
        {
            if let Some(resolver) = resolver {
                materialize_geometry_value_occurrence(occurrence, resolver, state)?;
            }
            Ok(vec![clone_static_geometry_input_target(target)?])
        }
        GeometryInputTarget::GeometryValueMap {
            occurrence,
            binder_id,
            geometry_type,
            point_key,
            source,
            program,
            execution_position,
            declared_interface_type,
        } => {
            let Some(resolver) = resolver else {
                return Err("evaluation-binding-unavailable".to_owned());
            };
            if let GeometryInputTarget::RangeNumber(value) = source.as_ref() {
                let previous = state
                    .geometry_value_binders
                    .insert(binder_id.clone(), GeometryInputTarget::RangeNumber(*value));
                super::geometry_value_runtime::evaluate_geometry_value_program_parts(
                    &occurrence.source_statement_id,
                    declared_interface_type,
                    occurrence,
                    *execution_position,
                    program,
                    resolver,
                    state,
                );
                state.geometry_value_binders.remove(binder_id);
                if let Some(previous) = previous {
                    state
                        .geometry_value_binders
                        .insert(binder_id.clone(), previous);
                }
                return Ok(vec![GeometryInputTarget::GeometryValue {
                    occurrence: occurrence.clone(),
                    geometry_type: geometry_type.clone(),
                    point_key: point_key.clone(),
                    stage_path: None,
                }]);
            }
            let synthetic_coordinate = match source.as_ref() {
                GeometryInputTarget::Coordinate { anchor } => anchor
                    .get("x")
                    .and_then(Value::as_f64)
                    .zip(anchor.get("y").and_then(Value::as_f64))
                    .map(|(x, y)| json!({ "kind": "point", "x": x, "y": y })),
                _ => None,
            };
            if let Some(coordinate) = synthetic_coordinate {
                state
                    .computed_geometry
                    .insert(binder_id.clone(), coordinate);
            }
            let binder_source = if matches!(
                source.as_ref(),
                GeometryInputTarget::ForGroupOccurrence { .. }
                    | GeometryInputTarget::GeometryValueMap { .. }
                    | GeometryInputTarget::GeometryValue { .. }
            ) {
                let mut targets =
                    materialize_target(source, Some(resolver), state, current_source_order, false)?;
                if targets.len() != 1 {
                    return Err("evaluation-collection-index-invalid".to_owned());
                }
                targets.remove(0)
            } else {
                clone_static_geometry_input_target(source)?
            };
            let pending_binder_source = clone_static_geometry_input_target(&binder_source)?;
            state
                .geometry_value_binders
                .insert(binder_id.clone(), binder_source);
            let previous_pending_binder = state.geometry_value_binders.insert(
                PENDING_GEOMETRY_MAP_BINDER_ID.to_owned(),
                pending_binder_source,
            );
            super::geometry_value_runtime::evaluate_geometry_value_program_parts(
                &occurrence.source_statement_id,
                declared_interface_type,
                occurrence,
                *execution_position,
                program,
                resolver,
                state,
            );
            state.geometry_value_binders.remove(binder_id);
            state
                .geometry_value_binders
                .remove(PENDING_GEOMETRY_MAP_BINDER_ID);
            if let Some(previous_binder) = previous_pending_binder {
                state
                    .geometry_value_binders
                    .insert(PENDING_GEOMETRY_MAP_BINDER_ID.to_owned(), previous_binder);
            }
            state.computed_geometry.remove(binder_id);
            if !state.computed_geometry_values.contains_key(occurrence)
                && !state
                    .geometry_value_errors
                    .iter()
                    .any(|error| error.occurrence == *occurrence)
            {
                return Err("evaluation-geometry-value-unavailable".to_owned());
            }
            Ok(vec![GeometryInputTarget::GeometryValue {
                occurrence: occurrence.clone(),
                geometry_type: geometry_type.clone(),
                point_key: point_key.clone(),
                stage_path: None,
            }])
        }
        GeometryInputTarget::ForGroupOccurrence {
            template_element_id,
            geometry_type,
            point_key,
            stage_path,
            target_source_order,
            index,
        } => {
            let requires_dependency_proof = current_source_order
                .is_some_and(|source_order| *target_source_order >= source_order);
            let stage = stage_path.as_deref().unwrap_or_default();
            if requires_dependency_proof
                && !state
                    .generated_read_availability
                    .may_read(template_element_id, stage)
            {
                return Err("evaluation-collection-index-unavailable".to_owned());
            }
            let Some(resolver) = resolver else {
                return Err("evaluation-binding-unavailable".to_owned());
            };
            let rows = super::generated_ordinal_rows::generated_ordinal_rows(
                state,
                resolver,
                template_element_id,
            )?;
            let ordinal = if let Some(index) = index.as_deref() {
                match evaluate_document_typed_expression(
                    index,
                    resolver,
                    state,
                    current_source_order,
                ) {
                    ScalarEvaluation::Ok {
                        value: ScalarValue::Number(value),
                        ..
                    } if value.is_finite() && value.fract() == 0.0 && value >= 0.0 => {
                        value as usize
                    }
                    ScalarEvaluation::Error { issue_code, .. } => return Err(issue_code),
                    ScalarEvaluation::Ok { .. } => {
                        return Err("evaluation-collection-index-invalid".to_owned())
                    }
                }
            } else if rows.len() == 1
                && super::generated_ordinal_rows::implicit_geometry_ordinal_count(
                    state,
                    resolver,
                    template_element_id,
                    rows.len(),
                )? == super::generated_ordinal_rows::ScopedCountReceipt::Complete(1)
            {
                0
            } else {
                return Err("evaluation-collection-index-unavailable".to_owned());
            };
            let row = rows
                .get(ordinal)
                .ok_or_else(|| "evaluation-collection-index-invalid".to_owned())?;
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
            Ok(vec![GeometryInputTarget::Drawable {
                element_id: row.generated_element_id.clone(),
                geometry_type: geometry_type.clone(),
                point_key: point_key.clone(),
                stage_path: stage_path.clone(),
            }])
        }
        GeometryInputTarget::CollectionValue {
            collection_value_id: _collection_value_id,
            target_source_order,
            value,
        } => {
            if current_source_order.is_some_and(|source_order| *target_source_order >= source_order)
            {
                return Err("evaluation-collection-index-unavailable".to_owned());
            }
            materialize_collection_node(value, resolver, state, current_source_order)
        }
        GeometryInputTarget::CollectionIndex { .. } => materialize_collection_index_target(
            target,
            resolver,
            state,
            current_source_order,
            allow_equal_source_order,
        )
        .map(|(_, targets)| targets),
        _ => Ok(vec![clone_static_geometry_input_target(target)?]),
    }
}

/// Use the same selected-index materialization for drawing/geometry values
/// and immutable point carry. The selected ordinal is retained by the
/// carry schedule receipt; ordinary input materialization discards it.
fn materialize_collection_index_target(
    target: &GeometryInputTarget,
    resolver: Option<&dyn ScalarDocumentBindingResolver>,
    state: &mut EvaluationState,
    current_source_order: Option<f64>,
    allow_equal_source_order: bool,
) -> Result<(usize, Vec<GeometryInputTarget>), String> {
    let GeometryInputTarget::CollectionIndex {
        point_key,
        collection_value_id,
        collection_length,
        target_source_order,
        index,
        members,
        value,
    } = target
    else {
        return Err("evaluation-collection-index-invalid".to_owned());
    };

    state.actual_reads.read("binding", collection_value_id);
    if current_source_order.is_some_and(|source_order| {
        *target_source_order > source_order
            || (!allow_equal_source_order && *target_source_order == source_order)
    }) {
        return Err("evaluation-collection-index-unavailable".to_owned());
    }
    let Some(resolver) = resolver else {
        return Err("evaluation-binding-unavailable".to_owned());
    };
    let index =
        match evaluate_document_typed_expression(index, resolver, state, current_source_order) {
            ScalarEvaluation::Ok {
                value: ScalarValue::Number(index),
                ..
            } if index.is_finite()
                && index.fract() == 0.0
                && index >= 0.0
                && collection_length.map_or(true, |length| index < length) =>
            {
                index as usize
            }
            ScalarEvaluation::Ok { .. } => {
                return Err("evaluation-collection-index-invalid".to_owned())
            }
            ScalarEvaluation::Error { issue_code, .. } => return Err(issue_code),
        };
    if let Some(value) = value.as_ref() {
        return project_selected_collection_targets(
            materialize_selected_collection_member(
                value,
                index,
                resolver,
                state,
                current_source_order,
            )?,
            *point_key,
        )
        .map(|targets| (index, targets));
    }
    if members.is_empty() {
        if let Some(value) = state.read_geometry_collection(collection_value_id).cloned() {
            return project_selected_collection_targets(
                materialize_selected_collection_member(
                    value.as_ref(),
                    index,
                    resolver,
                    state,
                    current_source_order,
                )?,
                *point_key,
            )
            .map(|targets| (index, targets));
        }
    }
    let member = members
        .get(index)
        .ok_or_else(|| "evaluation-collection-index-invalid".to_owned())?;
    project_selected_collection_targets(
        materialize_target(member, Some(resolver), state, current_source_order, false)?,
        *point_key,
    )
    .map(|targets| (index, targets))
}

pub(crate) fn materialize_geometry_collection_index_for_carry(
    target: &GeometryInputTarget,
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &mut EvaluationState,
    current_source_order: f64,
) -> Result<(usize, GeometryInputTarget), String> {
    let (index, mut targets) = materialize_collection_index_target(
        target,
        Some(resolver),
        state,
        Some(current_source_order),
        true,
    )?;
    if targets.len() != 1 {
        return Err("evaluation-collection-index-invalid".to_owned());
    }
    Ok((index, targets.remove(0)))
}

pub(crate) fn materialize_geometry_input_target_for_geometry_value(
    target: &GeometryInputTarget,
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &mut EvaluationState,
    current_source_order: f64,
) -> Result<GeometryInputTarget, String> {
    // Compiler-resolved immutable aliases can share a dense runtime event
    // position with their earlier collection declaration. The compiler has
    // already validated authored dependency order, so permit equality only
    // for this geometry-value program selection path.
    let mut targets = materialize_target(
        target,
        Some(resolver),
        state,
        Some(current_source_order),
        true,
    )?;
    if targets.len() != 1 {
        return Err("evaluation-collection-index-invalid".to_owned());
    }
    Ok(targets.remove(0))
}

/// Resolves deferred geometry collection indexes at the same document/runtime
/// position as the consuming element. The target members are already lowered
/// identities; this function only evaluates the typed numeric index and never
/// reparses the authored reference.
pub(crate) fn materialize_geometry_input_targets(
    state: &mut EvaluationState,
    element: &mut Value,
    element_id: &str,
    resolver: Option<&dyn ScalarDocumentBindingResolver>,
    current_source_order: Option<f64>,
) -> Result<(), String> {
    materialize_geometry_input_targets_for_runtime(
        state,
        element,
        element_id,
        element_id,
        resolver,
        current_source_order,
        None,
    )
}

pub(crate) fn materialize_geometry_input_targets_for_runtime(
    state: &mut EvaluationState,
    element: &mut Value,
    target_element_id: &str,
    runtime_element_id: &str,
    resolver: Option<&dyn ScalarDocumentBindingResolver>,
    current_source_order: Option<f64>,
    element_id_map: Option<&HashMap<ElementId, ElementId>>,
) -> Result<(), String> {
    let frame_resolver = resolver.map(|base| {
        super::for_group::IterationScalarBindingResolver::new(base, &[], &[], &[])
            .with_geometry_element_ids(element_id_map)
    });
    let resolver = frame_resolver
        .as_ref()
        .map(|r| r as &dyn ScalarDocumentBindingResolver);
    let Some(parameters) = state.geometry_input_targets.remove(target_element_id) else {
        return Ok(());
    };
    let materialized_parameters = (|| {
        let mut materialized_parameters = HashMap::new();
        for (parameter_key, targets) in &parameters {
            let target_count = targets.len();
            let reads_iteration_line = parameter_key == "source"
                && target_count == 1
                && element.get("type").and_then(Value::as_str) == Some("materializedLine");
            let mut materialized_by_member = targets
                .iter()
                .map(|target| {
                    // Only line from(source: ...) may interpret its bare source
                    // as frame-local. Module lowering can request a path view
                    // of the source; keep that view and its stage unchanged.
                    let frame_source = match (reads_iteration_line, target) {
                        (
                            true,
                            GeometryInputTarget::ForGroupOccurrence {
                                template_element_id,
                                geometry_type,
                                point_key: None,
                                stage_path,
                                target_source_order,
                                index: None,
                            },
                        ) if matches!(geometry_type.as_str(), "line" | "path") => resolver
                            .and_then(|frame| {
                                frame.current_geometry_element_id(template_element_id)
                            })
                            .map(|id| (id, geometry_type, stage_path, *target_source_order)),
                        _ => None,
                    };
                    if let Some((element_id, geometry_type, stage_path, target_order)) =
                        frame_source
                    {
                        if current_source_order.is_some_and(|order| target_order >= order)
                            || !state.computed_geometry.contains_key(&element_id)
                        {
                            return Err("evaluation-collection-index-unavailable".to_owned());
                        }
                        return Ok(vec![GeometryInputTarget::Drawable {
                            element_id,
                            geometry_type: geometry_type.clone(),
                            point_key: None,
                            stage_path: stage_path.clone(),
                        }]);
                    }
                    materialize_target(target, resolver, state, current_source_order, false)
                })
                .collect::<Result<Vec<_>, _>>()?;
            for (ordinal, member) in materialized_by_member.iter_mut().enumerate() {
                for target in member.iter_mut() {
                    if let GeometryInputTarget::Drawable { element_id, .. } = target {
                        if let Some(runtime_id) = element_id_map.and_then(|ids| ids.get(element_id))
                        {
                            *element_id = runtime_id.clone();
                        }
                    }
                }
                if let Some(inspection) = state.generated_occurrence_input_inspection.as_mut() {
                    inspection.observe(
                        target_element_id,
                        runtime_element_id,
                        parameter_key,
                        ordinal,
                        member,
                    );
                }
            }
            let materialized = materialized_by_member
                .into_iter()
                .flatten()
                .collect::<Vec<_>>();
            if parameter_key == "points" && !materialized.is_empty() {
                let anchors = materialized
                    .iter()
                    .filter_map(|target| point_anchor_for_target(target, true))
                    .collect::<Vec<_>>();
                if anchors.len() == materialized.len() {
                    if let Some(object) = element.as_object_mut() {
                        object.insert(parameter_key.clone(), Value::Array(anchors));
                    }
                }
            }
            if parameter_key == "baseLineIds"
                && element.get("type").and_then(Value::as_str) == Some("symmetricCopyLine")
            {
                if let Some(object) = element.as_object_mut() {
                    object.insert(
                        parameter_key.clone(),
                        Value::Array(
                            materialized
                                .iter()
                                .map(|target| match target {
                                    GeometryInputTarget::Drawable { element_id, .. } => {
                                        Value::String(element_id.clone())
                                    }
                                    _ => Value::String(String::new()),
                                })
                                .collect(),
                        ),
                    );
                }
            } else if target_count == 1 && materialized.len() == 1 {
                if let Some(anchor) = materialized.first().and_then(|target| {
                    point_anchor_for_target(
                        target,
                        is_point_anchor_parameter(element, parameter_key),
                    )
                }) {
                    if let Some(index) = parameter_key
                        .strip_prefix("points:")
                        .and_then(|index| index.parse::<usize>().ok())
                    {
                        if let Some(point) = element
                            .get_mut("points")
                            .and_then(Value::as_array_mut)
                            .and_then(|points| points.get_mut(index))
                        {
                            *point = anchor;
                        }
                    } else if let Some(knot_id) = parameter_key
                        .strip_prefix("intermediate:")
                        .and_then(|key| key.strip_suffix(":point"))
                    {
                        // Runtime parameter keys use a stable authored knot ID,
                        // never an ordinal guessed from the current geometry.
                        let knots = element
                            .get_mut("intermediatePoints")
                            .and_then(Value::as_array_mut)
                            .ok_or_else(|| "evaluation-invalid-geometry-input-slot".to_owned())?;
                        let mut matches = knots
                            .iter_mut()
                            .filter(|knot| knot.get("id").and_then(Value::as_str) == Some(knot_id));
                        let knot = matches
                            .next()
                            .ok_or_else(|| "evaluation-invalid-geometry-input-slot".to_owned())?;
                        if matches.next().is_some() {
                            return Err("evaluation-invalid-geometry-input-slot".to_owned());
                        }
                        let point = knot
                            .get_mut("point")
                            .ok_or_else(|| "evaluation-invalid-geometry-input-slot".to_owned())?;
                        *point = anchor;
                    } else if let Some(object) = element.as_object_mut() {
                        object.insert(parameter_key.clone(), anchor);
                    }
                }
            }
            materialized_parameters.insert(parameter_key.clone(), materialized);
        }
        Ok::<_, String>(materialized_parameters)
    })();
    if target_element_id != runtime_element_id {
        // Generated elements share compiler-authored input targets by template
        // ID. Keep those deferred targets intact so each occurrence resolves
        // against the current immutable carry snapshot. The materialized
        // targets belong to this generated occurrence only.
        state
            .geometry_input_targets
            .insert(target_element_id.to_owned(), parameters);
    }
    let materialized_parameters = materialized_parameters?;
    state
        .geometry_input_targets
        .insert(runtime_element_id.to_owned(), materialized_parameters);
    Ok(())
}

pub(crate) fn resolve_geometry_input_target(
    state: &EvaluationState,
    target: &GeometryInputTarget,
) -> Option<Value> {
    match target {
        GeometryInputTarget::CapturedUnavailable { .. } | GeometryInputTarget::RangeNumber(_) => {
            None
        }
        GeometryInputTarget::Drawable {
            element_id,
            point_key,
            stage_path,
            ..
        } => {
            let source =
                super::selected_transformation_geometry(state, element_id, stage_path.as_deref())?;
            project_geometry_input_point(source, point_key.as_deref(), state)
        }
        GeometryInputTarget::GeometryValue {
            occurrence,
            point_key,
            ..
        } => {
            let source = state.read_geometry_value(occurrence)?;
            project_geometry_input_point(source, point_key.as_deref(), state)
        }
        GeometryInputTarget::Coordinate { anchor } => Some(anchor.clone()),
        GeometryInputTarget::GeometryValueMap { .. }
        | GeometryInputTarget::CollectionValue { .. }
        | GeometryInputTarget::CollectionIndex { .. }
        | GeometryInputTarget::ForGroupOccurrence { .. } => None,
    }
}

fn project_geometry_input_point(
    source: &Value,
    point_key: Option<&str>,
    state: &EvaluationState,
) -> Option<Value> {
    let Some(point_key) = point_key else {
        return Some(source.clone());
    };
    let point = resolve_derived_point(source, point_key, state)?;
    Some(computed_point(
        point.element_id,
        point.name,
        point.x,
        point.y,
    ))
}

fn geometry_for_target(state: &EvaluationState, target: &GeometryInputTarget) -> Option<Value> {
    match target {
        GeometryInputTarget::CapturedUnavailable { .. } | GeometryInputTarget::RangeNumber(_) => {
            None
        }
        GeometryInputTarget::Drawable { geometry_type, .. }
            if geometry_type != "line" && geometry_type != "path" =>
        {
            None
        }
        GeometryInputTarget::GeometryValue { geometry_type, .. }
            if geometry_type != "line" && geometry_type != "path" =>
        {
            None
        }
        GeometryInputTarget::Drawable {
            element_id,
            stage_path,
            ..
        } => super::selected_transformation_geometry(state, element_id, stage_path.as_deref())
            .cloned(),
        GeometryInputTarget::GeometryValue { occurrence, .. } => {
            state.read_geometry_value(occurrence).cloned()
        }
        GeometryInputTarget::GeometryValueMap { .. }
        | GeometryInputTarget::Coordinate { .. }
        | GeometryInputTarget::CollectionValue { .. }
        | GeometryInputTarget::CollectionIndex { .. }
        | GeometryInputTarget::ForGroupOccurrence { .. } => None,
    }
}

pub(crate) fn resolve_line_geometry_input(
    state: &EvaluationState,
    element_id: &str,
    parameter_key: &str,
    fallback_id: &str,
) -> Option<Value> {
    let target = state
        .geometry_input_targets
        .get(element_id)
        .and_then(|parameters| parameters.get(parameter_key))
        .and_then(|targets| targets.first());
    if let Some(target) = target {
        return geometry_for_target(state, target);
    }
    state.computed_geometry.get(fallback_id).cloned()
}

pub(crate) fn resolve_line_geometry_input_at(
    state: &EvaluationState,
    element_id: &str,
    parameter_key: &str,
    index: usize,
    fallback_id: &str,
) -> Option<Value> {
    let targets = state
        .geometry_input_targets
        .get(element_id)
        .and_then(|parameters| parameters.get(parameter_key));
    if let Some(targets) = targets {
        return targets
            .get(index)
            .and_then(|target| geometry_for_target(state, target));
    }
    state.computed_geometry.get(fallback_id).cloned()
}

pub(crate) fn resolve_line_geometry_inputs(
    state: &EvaluationState,
    element_id: &str,
    parameter_key: &str,
    fallback_ids: &[ElementId],
) -> Vec<(Option<ElementId>, Option<Value>)> {
    if let Some(targets) = state
        .geometry_input_targets
        .get(element_id)
        .and_then(|parameters| parameters.get(parameter_key))
    {
        return targets
            .iter()
            .map(|target| {
                let id = match target {
                    GeometryInputTarget::Drawable { element_id, .. } => Some(element_id.clone()),
                    _ => None,
                };
                (id, geometry_for_target(state, target))
            })
            .collect();
    }
    fallback_ids
        .iter()
        .map(|id| (Some(id.clone()), state.computed_geometry.get(id).cloned()))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::{decode_collection_node, decode_geometry_input_targets};
    use serde_json::json;

    #[test]
    fn collection_endpoint_projection_preserves_exact_selected_owner_and_stage() {
        use super::{
            project_selected_collection_point, CollectionPointKey, GeometryInputTarget,
            GeometryValueOccurrence,
        };
        let stage = Some(vec!["firstMove".to_owned()]);
        let drawable = GeometryInputTarget::Drawable {
            element_id: "selected:generated".to_owned(),
            geometry_type: "line".to_owned(),
            point_key: None,
            stage_path: stage.clone(),
        };
        assert_eq!(
            project_selected_collection_point(drawable, Some(CollectionPointKey::Start)).unwrap(),
            GeometryInputTarget::Drawable {
                element_id: "selected:generated".to_owned(),
                geometry_type: "point".to_owned(),
                point_key: Some("start".to_owned()),
                stage_path: stage.clone()
            }
        );
        let occurrence = GeometryValueOccurrence {
            source_statement_id: "exact-source".to_owned(),
            instance_path: vec!["second-instance".to_owned()],
            mapped_member_index: Some(2),
            runtime_generation: Some(3),
        };
        let value = GeometryInputTarget::GeometryValue {
            occurrence: occurrence.clone(),
            geometry_type: "path".to_owned(),
            point_key: None,
            stage_path: stage.clone(),
        };
        assert_eq!(
            project_selected_collection_point(value, Some(CollectionPointKey::End)).unwrap(),
            GeometryInputTarget::GeometryValue {
                occurrence,
                geometry_type: "point".to_owned(),
                point_key: Some("end".to_owned()),
                stage_path: stage
            }
        );
        for (geometry_type, point_key) in [("point", None), ("path", Some("start".to_owned()))] {
            assert!(project_selected_collection_point(
                GeometryInputTarget::Drawable {
                    element_id: "wrong-member".to_owned(),
                    geometry_type: geometry_type.to_owned(),
                    point_key,
                    stage_path: None
                },
                Some(CollectionPointKey::End)
            )
            .is_err());
        }
        let failure = GeometryInputTarget::CapturedUnavailable {
            geometry_type: "line".to_owned(),
            issue_code: "evaluation-division-by-zero".to_owned(),
        };
        assert!(
            matches!(project_selected_collection_point(failure,Some(CollectionPointKey::End)),Ok(GeometryInputTarget::CapturedUnavailable {issue_code,..}) if issue_code=="evaluation-division-by-zero")
        );
    }

    #[test]
    fn rejects_runtime_numeric_snapshots_in_authored_geometry_input_wire() {
        let context = "geometryCollectionNodes[0].value.source";
        assert!(super::decode_collection_source(
            &json!({"kind": "scalar", "valueId": "range"}),
            context
        )
        .is_ok());
        for source in [
            json!({"kind": "scalar", "valueId": "forged", "capturedMembers": [7]}),
            json!({"kind": "scalar", "valueId": ""}),
            json!({"kind": "scalar", "valueId": 2}),
            json!({"kind": "rangeNumber", "value": 7}),
        ] {
            assert!(super::decode_collection_source(&source, context).is_err());
        }
    }

    #[test]
    fn decodes_canonical_whole_carry_collection_references() {
        let decoded = decode_collection_node(
            &json!({
                "kind": "carryReference",
                "collectionValueId": "carry-collection:module-binding:[\"carry\",\"instance-one\",\"binding:owner:carry\"]",
                "geometryType": "path"
            }),
            "geometryCollectionNodes[0].value",
        )
        .expect("valid typed carry collection reference");
        assert!(matches!(
            decoded,
            super::super::types::GeometryInputCollectionNode::CarryReference {
                collection_value_id,
                geometry_type
            } if collection_value_id.starts_with("carry-collection:module-binding:") && geometry_type == "path"
        ));
    }

    #[test]
    fn rejects_malformed_whole_carry_collection_references() {
        for value in [
            json!({ "kind": "carryReference", "collectionValueId": "carry-collection:binding:owner" }),
            json!({ "kind": "carryReference", "collectionValueId": "other:binding:owner", "geometryType": "point" }),
            json!({ "kind": "carryReference", "collectionValueId": "carry-collection:binding:owner", "geometryType": "number" }),
            json!({ "kind": "carryReference", "collectionValueId": "carry-collection:binding:owner", "geometryType": "point", "members": [] }),
        ] {
            assert!(decode_collection_node(&value, "geometryCollectionNodes[0].value").is_err());
        }
    }

    #[test]
    fn decodes_drawable_and_immutable_value_targets_without_coercing_identity() {
        let decoded = decode_geometry_input_targets(Some(&json!([
            {
                "elementId": "consumer",
                "parameters": [
                    {
                        "parameterKey": "line1Id",
                        "target": {
                            "kind": "geometryValue",
                            "occurrence": { "sourceStatementId": "value:line", "instancePath": ["instance"] },
                            "geometryType": "path"
                        }
                    },
                    {
                        "parameterKey": "line2Id",
                        "target": { "kind": "drawable", "elementId": "authored-line", "geometryType": "line" }
                    }
                ]
            }
        ])))
        .expect("valid geometry input target payload");
        assert_eq!(decoded["consumer"].len(), 2);
        assert!(matches!(
            decoded["consumer"]["line1Id"][0],
            super::super::types::GeometryInputTarget::GeometryValue { .. }
        ));
    }

    #[test]
    fn rejects_duplicate_parameter_targets() {
        let result = decode_geometry_input_targets(Some(&json!([
            {
                "elementId": "consumer",
                "parameters": [
                    { "parameterKey": "line1Id", "target": { "kind": "drawable", "elementId": "a", "geometryType": "line" } },
                    { "parameterKey": "line1Id", "target": { "kind": "drawable", "elementId": "b", "geometryType": "line" } }
                ]
            }
        ])));
        assert!(result.is_err());
    }
}
