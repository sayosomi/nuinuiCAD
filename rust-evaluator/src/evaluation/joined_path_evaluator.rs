use serde_json::{json, Value};

use super::bezier_path::approximate_segment_length;
use super::errors::{dependency_error, geometry_error};
use super::line_geometry_input::resolve_line_geometry_inputs;
use super::materialize_geometry_value;
use super::offset_types::{
    line_length, offset_line_endpoint_measurements, value_point, OffsetPoint, OffsetSegment,
    EPSILON,
};
use super::path_reverse_geometry::reverse_line_like_geometry;
use super::types::{element_id, element_name, find_element_name, insert_geometry, EvaluationState};

fn point_distance(a: &OffsetPoint, b: &OffsetPoint) -> f64 {
    line_length(*a, *b)
}

fn endpoints(geometry: &Value) -> Option<(Value, Value)> {
    match geometry.get("kind")?.as_str()? {
        "bezierCurve" => {
            let segments = geometry.get("segments")?.as_array()?;
            Some((
                segments.first()?.get("start")?.clone(),
                segments.last()?.get("end")?.clone(),
            ))
        }
        "line" | "arcLine" | "offsetLine" | "joinedPath" | "polyline" => {
            Some((geometry.get("start")?.clone(), geometry.get("end")?.clone()))
        }
        _ => None,
    }
}

fn exact_segments(geometry: &Value) -> Option<Vec<Value>> {
    match geometry.get("kind")?.as_str()? {
        "line" => Some(vec![json!({
            "kind": "line",
            "start": geometry.get("start")?,
            "end": geometry.get("end")?,
            "length": geometry.get("length")?
        })]),
        "arcLine" => Some(vec![json!({
            "kind": "arc",
            "center": geometry.get("center")?,
            "start": geometry.get("start")?,
            "end": geometry.get("end")?,
            "radius": geometry.get("radius")?,
            "startAngleDeg": geometry.get("startAngleDeg")?,
            "sweepAngleDeg": geometry.get("sweepAngleDeg")?,
            "length": geometry.get("length")?
        })]),
        "bezierCurve" => geometry
            .get("segments")?
            .as_array()?
            .iter()
            .map(|segment| {
                // A joined segment owns coordinates and controls, not the source
                // curve's editable-knot identity fields.
                Some(json!({ "kind": "bezier", "start": segment.get("start")?,
                    "control1": segment.get("control1")?, "control2": segment.get("control2")?,
                    "end": segment.get("end")?, "length": approximate_segment_length(segment, 32)? }))
            })
            .collect(),
        "polyline" | "offsetLine" | "joinedPath" => geometry.get("segments")?.as_array().cloned(),
        _ => None,
    }
}

fn offset_segment(value: &Value) -> Option<OffsetSegment> {
    let kind = value.get("kind")?.as_str()?;
    match kind {
        "line" => Some(OffsetSegment::Line {
            start: value_point(value.get("start")?)?,
            end: value_point(value.get("end")?)?,
            length: value.get("length")?.as_f64()?,
        }),
        "bezier" => Some(OffsetSegment::Bezier {
            start: value_point(value.get("start")?)?,
            control1: value_point(value.get("control1")?)?,
            control2: value_point(value.get("control2")?)?,
            end: value_point(value.get("end")?)?,
            length: value.get("length")?.as_f64()?,
        }),
        "arc" => Some(OffsetSegment::Arc {
            center: value_point(value.get("center")?)?,
            start: value_point(value.get("start")?)?,
            end: value_point(value.get("end")?)?,
            radius: value.get("radius")?.as_f64()?,
            start_angle_deg: value.get("startAngleDeg")?.as_f64()?,
            sweep_angle_deg: value.get("sweepAngleDeg")?.as_f64()?,
            length: value.get("length")?.as_f64()?,
        }),
        _ => None,
    }
}

enum JoinedPathOrientationFailure {
    Continuity(String),
    Closure(String),
    Invalid(String),
}

impl JoinedPathOrientationFailure {
    fn message(self) -> String {
        match self {
            Self::Continuity(message) | Self::Closure(message) | Self::Invalid(message) => message,
        }
    }
}

fn orient_joined_sources(
    sources: &[Value],
    path_names: &[String],
    name: &str,
    closed: bool,
    reverse_first: bool,
) -> Result<Vec<Value>, JoinedPathOrientationFailure> {
    let mut oriented = Vec::<Value>::new();
    for (index, authored_source) in sources.iter().enumerate() {
        let source = if index == 0 && reverse_first {
            reverse_line_like_geometry(authored_source).ok_or_else(|| {
                JoinedPathOrientationFailure::Invalid(format!(
                    "{} の最初の path を反転できません。",
                    name
                ))
            })?
        } else {
            authored_source.clone()
        };
        let Some((start, end)) = endpoints(&source) else {
            return Err(JoinedPathOrientationFailure::Invalid(format!(
                "{} の path「{}」には有効な始点または終点がありません。",
                name,
                path_names.get(index).map(String::as_str).unwrap_or("paths")
            )));
        };
        if let Some(previous) = oriented.last() {
            let Some((_, current_end)) = endpoints(previous) else {
                return Err(JoinedPathOrientationFailure::Invalid(format!(
                    "{} の chain end を解決できません。",
                    name
                )));
            };
            let (Some(current_end), Some(authored_start), Some(authored_end)) = (
                value_point(&current_end),
                value_point(&start),
                value_point(&end),
            ) else {
                return Err(JoinedPathOrientationFailure::Invalid(format!(
                    "{} の path endpoint geometry が無効です。",
                    name
                )));
            };
            if point_distance(&authored_start, &current_end) <= EPSILON {
                oriented.push(source);
            } else if point_distance(&authored_end, &current_end) <= EPSILON {
                let reversed = reverse_line_like_geometry(&source).ok_or_else(|| {
                    JoinedPathOrientationFailure::Invalid(format!(
                        "{} の path「{}」を反転できません。",
                        name,
                        path_names.get(index).map(String::as_str).unwrap_or("paths")
                    ))
                })?;
                oriented.push(reversed);
            } else {
                return Err(JoinedPathOrientationFailure::Continuity(format!(
                    "{} の path「{}」は現在の chain end に接続していません。path の順序または向きを確認してください。",
                    name,
                    path_names.get(index).map(String::as_str).unwrap_or("paths")
                )));
            }
        } else {
            oriented.push(source);
        }
    }

    let Some(first) = oriented.first().and_then(endpoints) else {
        return Err(JoinedPathOrientationFailure::Invalid(format!(
            "{} の chain start を解決できません。",
            name
        )));
    };
    let Some(last) = oriented.last().and_then(endpoints) else {
        return Err(JoinedPathOrientationFailure::Invalid(format!(
            "{} の chain end を解決できません。",
            name
        )));
    };
    if closed {
        let (Some(first_start), Some(last_end)) = (value_point(&first.0), value_point(&last.1))
        else {
            return Err(JoinedPathOrientationFailure::Invalid(format!(
                "{} の closed endpoint geometry が無効です。",
                name
            )));
        };
        if point_distance(&first_start, &last_end) > EPSILON {
            return Err(JoinedPathOrientationFailure::Closure(format!(
                "{} は closed: true ですが、最後の path.end が最初の path.start に接続していません。閉じるための線分は自動生成されません。",
                name
            )));
        }
    }
    Ok(oriented)
}

pub(crate) fn evaluate_joined_path(element: &Value, state: &mut EvaluationState) {
    let Some(path_ids) = element.get("pathIds").and_then(Value::as_array) else {
        state.errors.push(geometry_error(
            element,
            format!("{} の paths を解決できません。", element_name(element)),
        ));
        return;
    };
    let path_ids = path_ids
        .iter()
        .filter_map(Value::as_str)
        .map(ToOwned::to_owned)
        .collect::<Vec<_>>();
    let joined_path_id = element_id(element).unwrap_or_default();
    let inputs = resolve_line_geometry_inputs(state, &joined_path_id, "pathIds", &path_ids);
    if inputs.is_empty() {
        state.errors.push(geometry_error(
            element,
            format!(
                "{} の paths は空にできません。少なくとも1つの path を指定してください。",
                element_name(element)
            ),
        ));
        return;
    }

    let mut sources: Vec<Value> = Vec::new();
    let mut path_names = Vec::new();
    let mut selected_ids = Vec::new();
    for (index, (path_id, geometry)) in inputs.into_iter().enumerate() {
        let path_name = path_id
            .as_deref()
            .map(|id| find_element_name(state, id).unwrap_or_else(|| id.to_owned()))
            .unwrap_or_else(|| format!("paths[{index}]"));
        let missing_geometry = || match path_id.as_deref() {
            Some(id) => dependency_error(state, element, id),
            None => geometry_error(
                element,
                format!(
                    "{} の {} の geometry を評価できません。",
                    element_name(element),
                    path_name
                ),
            ),
        };
        let source = geometry.and_then(|geometry| {
            if geometry.get("elementId").is_some() {
                Some(geometry)
            } else {
                materialize_geometry_value(element, &geometry)
            }
        });
        let Some(source) = source.filter(|source| {
            matches!(
                source.get("kind").and_then(Value::as_str),
                Some("line" | "arcLine" | "bezierCurve" | "polyline" | "offsetLine" | "joinedPath")
            )
        }) else {
            state.errors.push(missing_geometry());
            return;
        };
        if let Some(id) = path_id.as_ref() {
            selected_ids.push(id.clone());
        }
        let Some((start, end)) = endpoints(&source) else {
            state.errors.push(geometry_error(
                element,
                format!(
                    "{} の path「{}」には有効な始点または終点がありません。",
                    element_name(element),
                    path_name
                ),
            ));
            return;
        };
        let Some(validated_segments) = exact_segments(&source) else {
            state.errors.push(geometry_error(
                element,
                format!(
                    "{} の path primitive を正確に結合できません。",
                    element_name(element)
                ),
            ));
            return;
        };
        if validated_segments
            .iter()
            .map(offset_segment)
            .collect::<Option<Vec<_>>>()
            .is_none()
        {
            state.errors.push(geometry_error(
                element,
                format!(
                    "{} の path primitive を正確に結合できません。",
                    element_name(element)
                ),
            ));
            return;
        }
        if value_point(&start).is_none() || value_point(&end).is_none() {
            state.errors.push(geometry_error(
                element,
                format!(
                    "{} の path endpoint geometry が無効です。",
                    element_name(element)
                ),
            ));
            return;
        }
        sources.push(source);
        path_names.push(path_name);
    }

    let closed = element
        .get("closed")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let name = element_name(element);
    let authored_attempt = orient_joined_sources(&sources, &path_names, &name, closed, false);
    let oriented_sources = match authored_attempt {
        Ok(oriented) => oriented,
        Err(
            authored_failure @ (JoinedPathOrientationFailure::Continuity(_)
            | JoinedPathOrientationFailure::Closure(_)),
        ) if sources.len() >= 2 => {
            match orient_joined_sources(&sources, &path_names, &name, closed, true) {
                Ok(oriented) => oriented,
                Err(JoinedPathOrientationFailure::Invalid(message)) => {
                    state.errors.push(geometry_error(element, message));
                    return;
                }
                Err(_) => {
                    state
                        .errors
                        .push(geometry_error(element, authored_failure.message()));
                    return;
                }
            }
        }
        Err(failure) => {
            state
                .errors
                .push(geometry_error(element, failure.message()));
            return;
        }
    };
    let sources = oriented_sources;
    let Some(first_endpoints) = sources.first().and_then(endpoints) else {
        return;
    };
    let Some(last_endpoints) = sources.last().and_then(endpoints) else {
        return;
    };

    let Some(segment_groups) = sources
        .iter()
        .map(exact_segments)
        .collect::<Option<Vec<_>>>()
    else {
        state.errors.push(geometry_error(
            element,
            format!(
                "{} の path primitive を正確に結合できません。",
                element_name(element)
            ),
        ));
        return;
    };
    let segments = segment_groups.into_iter().flatten().collect::<Vec<_>>();
    let Some(measurements) = segments
        .iter()
        .map(offset_segment)
        .collect::<Option<Vec<_>>>()
    else {
        state.errors.push(geometry_error(
            element,
            format!(
                "{} の path primitive を正確に結合できません。",
                element_name(element)
            ),
        ));
        return;
    };
    let length = segments
        .iter()
        .filter_map(|segment| segment.get("length").and_then(Value::as_f64))
        .sum::<f64>();
    let (_, _, start_tangent, end_tangent) = offset_line_endpoint_measurements(&measurements);
    let geometry = json!({
        "kind": "joinedPath",
        "elementId": joined_path_id,
        "name": element_name(element),
        "pathIds": selected_ids,
        "segments": segments,
        "closed": closed,
        "length": length,
        "start": first_endpoints.0,
        "end": last_endpoints.1,
        "startTangentAngleDeg": start_tangent,
        "endTangentAngleDeg": end_tangent
    });
    insert_geometry(state, joined_path_id, geometry);
}
