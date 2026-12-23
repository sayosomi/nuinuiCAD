use serde_json::{json, Value};
use std::collections::HashMap;

use super::errors::dependency_error;
use super::numeric_expression::evaluate_numeric_or_push;
use super::selected_transformation_geometry;
use super::types::{
    element_id, element_name, element_type, find_element_name, DependencyError, ElementId,
    EvaluationState, GeometryValueOccurrence, Point,
};

pub(crate) fn computed_point(
    id: impl Into<String>,
    name: impl Into<String>,
    x: f64,
    y: f64,
) -> Value {
    json!({
        "kind": "point",
        "elementId": id.into(),
        "name": name.into(),
        "x": x,
        "y": y
    })
}

pub(crate) fn point_from_geometry(value: &Value) -> Option<Point> {
    if value.get("kind")?.as_str()? != "point" {
        return None;
    }
    Some(Point {
        element_id: value.get("elementId")?.as_str()?.to_owned(),
        name: value.get("name")?.as_str()?.to_owned(),
        x: value.get("x")?.as_f64()?,
        y: value.get("y")?.as_f64()?,
    })
}

pub(crate) fn point_from_value(value: &Value) -> Option<Point> {
    Some(Point {
        element_id: value.get("elementId")?.as_str()?.to_owned(),
        name: value.get("name")?.as_str()?.to_owned(),
        x: value.get("x")?.as_f64()?,
        y: value.get("y")?.as_f64()?,
    })
}

fn point_from_identity_free_value(value: &Value) -> Option<Point> {
    Some(Point {
        element_id: String::new(),
        name: String::new(),
        x: value.get("x")?.as_f64()?,
        y: value.get("y")?.as_f64()?,
    })
}

fn point_from_geometry_value(value: &Value) -> Option<Point> {
    point_from_value(value).or_else(|| point_from_identity_free_value(value))
}

fn anchor_stage_path(anchor: &Value) -> Option<Vec<String>> {
    anchor
        .get("stagePath")?
        .as_array()?
        .iter()
        .map(|part| part.as_str().map(ToOwned::to_owned))
        .collect()
}

pub(crate) fn point_anchor_for_element(element: &Value) -> Option<Value> {
    if element_type(element) != Some("offsetPoint")
        && element_type(element) != Some("polarOffsetPoint")
    {
        return None;
    }
    element.get("fromPoint").cloned().or_else(|| {
        element
            .get("fromPointId")
            .and_then(Value::as_str)
            .map(|point_id| {
                json!({
                    "mode": "reference",
                    "pointId": point_id
                })
            })
    })
}

pub(crate) fn anchor_reference_element_id(anchor: &Value) -> Option<ElementId> {
    if anchor_stage_path(anchor)
        .as_deref()
        .is_some_and(|path| !(path.is_empty() || (path.len() == 1 && path[0] == "final")))
    {
        return None;
    }
    match anchor.get("mode")?.as_str()? {
        "reference" => anchor.get("pointId")?.as_str().map(ToOwned::to_owned),
        "derived" => anchor.get("elementId")?.as_str().map(ToOwned::to_owned),
        _ => None,
    }
}

pub(crate) fn resolve_derived_point(
    source: &Value,
    point_key: &str,
    _state: &EvaluationState,
) -> Option<Point> {
    match source.get("kind")?.as_str()? {
        "line" => {
            if point_key == "start" {
                source.get("start").and_then(point_from_geometry_value)
            } else if point_key == "end" {
                source.get("end").and_then(point_from_geometry_value)
            } else {
                None
            }
        }
        "arcLine" => {
            if point_key == "center" {
                source.get("center").and_then(point_from_geometry_value)
            } else if point_key == "start" {
                source.get("start").and_then(point_from_geometry_value)
            } else if point_key == "end" {
                source.get("end").and_then(point_from_geometry_value)
            } else {
                None
            }
        }
        "offsetLine" | "joinedPath" => {
            if point_key == "start" {
                source.get("start").and_then(point_from_geometry_value)
            } else if point_key == "end" {
                source.get("end").and_then(point_from_geometry_value)
            } else {
                None
            }
        }
        "polyline" => {
            if point_key == "start" {
                source.get("start").and_then(point_from_geometry_value)
            } else if point_key == "end" {
                source.get("end").and_then(point_from_geometry_value)
            } else {
                None
            }
        }
        "bezierCurve" => {
            if point_key == "start" {
                source
                    .get("segments")?
                    .as_array()?
                    .first()?
                    .get("start")
                    .and_then(|value| {
                        point_from_value(value).or_else(|| point_from_identity_free_value(value))
                    })
            } else if point_key == "end" {
                source
                    .get("segments")?
                    .as_array()?
                    .last()?
                    .get("end")
                    .and_then(|value| {
                        point_from_value(value).or_else(|| point_from_identity_free_value(value))
                    })
            } else {
                let intermediate_id = point_key.strip_prefix("intermediate:")?;
                let index = source
                    .get("intermediateSlotIds")?
                    .as_array()?
                    .iter()
                    .position(|point| point.as_str() == Some(intermediate_id))?;
                source
                    .get("segments")?
                    .as_array()?
                    .get(index)?
                    .get("end")
                    .and_then(point_from_value)
            }
        }
        _ => None,
    }
}

pub(crate) fn point_anchor_or_error(
    element: &Value,
    anchor: &Value,
    anchor_key: &str,
    state: &mut EvaluationState,
    local_variables: &HashMap<String, f64>,
    local_variable_names: &HashMap<String, String>,
) -> Option<Point> {
    point_anchor_or_error_with_coordinate_evaluator(
        element,
        anchor,
        anchor_key,
        state,
        |_, value, state| {
            evaluate_numeric_or_push(value, state, element, local_variables, local_variable_names)
        },
    )
}

#[inline]
pub(super) fn point_anchor_or_error_with_coordinate_evaluator(
    element: &Value,
    anchor: &Value,
    anchor_key: &str,
    state: &mut EvaluationState,
    mut evaluate: impl FnMut(&'static str, &Value, &mut EvaluationState) -> Option<f64>,
) -> Option<Point> {
    match anchor.get("mode").and_then(Value::as_str) {
        Some("reference") => {
            let point_id = anchor.get("pointId")?.as_str()?;
            let stage_path = anchor_stage_path(anchor);
            let selected_stage = stage_path
                .as_deref()
                .is_some_and(|path| !(path.is_empty() || (path.len() == 1 && path[0] == "final")));
            let point = selected_transformation_geometry(state, point_id, stage_path.as_deref())
                .and_then(point_from_geometry);
            if point.is_none() {
                state
                    .errors
                    .push(dependency_error(state, element, point_id));
            }
            point.map(|point| {
                if selected_stage {
                    Point {
                        element_id: format!(
                            "{}:{anchor_key}",
                            element_id(element).unwrap_or_default()
                        ),
                        name: format!("{}.{anchor_key}", element_name(element)),
                        ..point
                    }
                } else {
                    point
                }
            })
        }
        Some("derived") => {
            let source_id = anchor.get("elementId")?.as_str()?;
            let point_key = anchor.get("pointKey")?.as_str()?;
            let stage_path = anchor_stage_path(anchor);
            let selected_stage = stage_path
                .as_deref()
                .is_some_and(|path| !(path.is_empty() || (path.len() == 1 && path[0] == "final")));
            let point = selected_transformation_geometry(state, source_id, stage_path.as_deref())
                .and_then(|source| resolve_derived_point(source, point_key, state));
            if point.is_none() {
                state
                    .errors
                    .push(dependency_error(state, element, source_id));
            }
            point.map(|point| {
                if selected_stage {
                    Point {
                        element_id: format!(
                            "{}:{anchor_key}",
                            element_id(element).unwrap_or_default()
                        ),
                        name: format!("{}.{anchor_key}", element_name(element)),
                        ..point
                    }
                } else {
                    Point {
                        element_id: format!("{source_id}:{point_key}"),
                        name: format!(
                            "{}.{}",
                            find_element_name(state, source_id)
                                .unwrap_or_else(|| source_id.to_owned()),
                            point_key
                        ),
                        ..point
                    }
                }
            })
        }
        Some("coordinate") => {
            let x = evaluate("x", anchor.get("x").unwrap_or(&Value::Null), state);
            let y = evaluate("y", anchor.get("y").unwrap_or(&Value::Null), state);
            let (Some(x), Some(y)) = (x, y) else {
                return None;
            };
            Some(Point {
                element_id: format!("{}:{anchor_key}", element_id(element).unwrap_or_default()),
                name: format!("{}.{anchor_key}", element_name(element)),
                x,
                y,
            })
        }
        Some("geometryValue") => {
            let occurrence = anchor.get("occurrence")?.as_object()?;
            let source_statement_id = occurrence.get("sourceStatementId")?.as_str()?.to_owned();
            let instance_path = occurrence
                .get("instancePath")?
                .as_array()?
                .iter()
                .map(|value| value.as_str().map(ToOwned::to_owned))
                .collect::<Option<Vec<_>>>()?;
            let mapped_member_index = occurrence
                .get("mappedMemberIndex")
                .and_then(Value::as_u64)
                .and_then(|value| usize::try_from(value).ok());
            let runtime_generation = occurrence
                .get("runtimeGeneration")
                .and_then(Value::as_u64)
                .and_then(|value| usize::try_from(value).ok());
            let occurrence = GeometryValueOccurrence {
                source_statement_id,
                instance_path,
                mapped_member_index,
                runtime_generation,
            };
            let Some(geometry) = state.computed_geometry_values.get(&occurrence) else {
                // A missing immutable input fails its consuming drawable just
                // like an unavailable drawable input. Module atomicity and
                // dependent suppression use this exact owner diagnostic.
                state.errors.push(DependencyError {
                    generated_template_element_id: None,
                    code: None,
                    element_id: element_id(element).unwrap_or_default(),
                    element_name: element_name(element),
                    missing_dependency_id: occurrence.source_statement_id.clone(),
                    missing_dependency_name: Some(occurrence.source_statement_id.clone().into()),
                    message: format!(
                        "{} は immutable geometry value を参照していますが、先に評価できません。",
                        element_name(element)
                    ),
                });
                return None;
            };
            let point = if let Some(point_key) = anchor.get("pointKey").and_then(Value::as_str) {
                let value = if geometry.get("kind").and_then(Value::as_str) == Some("bezierCurve") {
                    let segments = geometry.get("segments")?.as_array()?;
                    match point_key {
                        "start" => segments.first()?.get("start")?,
                        "end" => segments.last()?.get("end")?,
                        _ => return None,
                    }
                } else {
                    geometry.get(point_key)?
                };
                point_from_identity_free_value(value)?
            } else {
                Point {
                    element_id: String::new(),
                    name: String::new(),
                    x: geometry.get("x")?.as_f64()?,
                    y: geometry.get("y")?.as_f64()?,
                }
            };
            Some(Point {
                element_id: format!("{}:{anchor_key}", element_id(element).unwrap_or_default()),
                name: format!("{}.{anchor_key}", element_name(element)),
                x: point.x,
                y: point.y,
            })
        }
        _ => None,
    }
}

pub(crate) fn get_computed_point_or_error(
    element: &Value,
    point_id: &str,
    state: &mut EvaluationState,
) -> Option<Point> {
    let point = state
        .computed_geometry
        .get(point_id)
        .and_then(point_from_geometry);
    if point.is_none() {
        state
            .errors
            .push(dependency_error(state, element, point_id));
    }
    point
}
