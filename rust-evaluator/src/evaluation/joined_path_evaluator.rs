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

fn valid_point(value: Option<&Value>) -> bool {
    value.and_then(value_point).is_some()
}

fn valid_joined_primitive(value: &Value) -> bool {
    match value.get("kind").and_then(Value::as_str) {
        Some("line") => {
            valid_point(value.get("start"))
                && valid_point(value.get("end"))
                && value.get("length").and_then(Value::as_f64).is_some()
        }
        Some("bezier") => {
            valid_point(value.get("start"))
                && valid_point(value.get("control1"))
                && valid_point(value.get("control2"))
                && valid_point(value.get("end"))
                && value.get("length").and_then(Value::as_f64).is_some()
        }
        Some("arc") => {
            valid_point(value.get("center"))
                && valid_point(value.get("start"))
                && valid_point(value.get("end"))
                && value.get("radius").and_then(Value::as_f64).is_some()
                && value.get("startAngleDeg").and_then(Value::as_f64).is_some()
                && value.get("sweepAngleDeg").and_then(Value::as_f64).is_some()
                && value.get("length").and_then(Value::as_f64).is_some()
        }
        _ => false,
    }
}

fn valid_join_source_geometry(geometry: &Value) -> bool {
    match geometry.get("kind").and_then(Value::as_str) {
        Some("line") => {
            valid_point(geometry.get("start"))
                && valid_point(geometry.get("end"))
                && geometry.get("length").and_then(Value::as_f64).is_some()
        }
        Some("arcLine") => {
            valid_point(geometry.get("center"))
                && valid_point(geometry.get("start"))
                && valid_point(geometry.get("end"))
                && geometry.get("radius").and_then(Value::as_f64).is_some()
                && geometry
                    .get("startAngleDeg")
                    .and_then(Value::as_f64)
                    .is_some()
                && geometry
                    .get("sweepAngleDeg")
                    .and_then(Value::as_f64)
                    .is_some()
                && geometry.get("length").and_then(Value::as_f64).is_some()
        }
        Some("bezierCurve") => geometry
            .get("segments")
            .and_then(Value::as_array)
            .is_some_and(|segments| {
                segments.iter().all(|segment| {
                    valid_point(segment.get("start"))
                        && valid_point(segment.get("control1"))
                        && valid_point(segment.get("control2"))
                        && valid_point(segment.get("end"))
                })
            }),
        Some("polyline" | "offsetLine" | "joinedPath") => geometry
            .get("segments")
            .and_then(Value::as_array)
            .is_some_and(|segments| segments.iter().all(valid_joined_primitive)),
        _ => false,
    }
}

fn can_reverse_join_source(geometry: &Value) -> bool {
    match geometry.get("kind").and_then(Value::as_str) {
        Some("line") => {
            geometry.get("startPointId").is_some() && geometry.get("endPointId").is_some()
        }
        Some("arcLine") => true,
        Some("bezierCurve") => {
            [
                "startPointId",
                "endPointId",
                "startHandleAngleDeg",
                "endHandleAngleDeg",
                "startHandleLength",
                "endHandleLength",
            ]
            .iter()
            .all(|field| geometry.get(*field).is_some())
                && geometry
                    .get("intermediateSlotIds")
                    .and_then(Value::as_array)
                    .is_some()
                && geometry
                    .get("segments")
                    .and_then(Value::as_array)
                    .is_some_and(|segments| {
                        !segments.is_empty()
                            && segments.iter().all(|segment| {
                                ["startPointId", "endPointId", "control1", "control2"]
                                    .iter()
                                    .all(|field| segment.get(*field).is_some())
                            })
                    })
        }
        Some("polyline" | "offsetLine" | "joinedPath") => geometry
            .get("segments")
            .and_then(Value::as_array)
            .is_some_and(|segments| !segments.is_empty()),
        _ => false,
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
    can_reverse: impl Fn(usize) -> bool,
    source_endpoints: &[(OffsetPoint, OffsetPoint)],
    path_names: &[String],
    name: &str,
    closed: bool,
    reverse_first: bool,
) -> Result<Vec<bool>, JoinedPathOrientationFailure> {
    let mut reversals = Vec::with_capacity(source_endpoints.len());
    let mut chain_start = None;
    let mut chain_end = None;
    for (index, (authored_start, authored_end)) in source_endpoints.iter().enumerate() {
        let reversed = if index == 0 {
            reverse_first
        } else {
            let previous_end = chain_end.expect("previous path endpoint");
            if point_distance(authored_start, &previous_end) <= EPSILON {
                false
            } else if point_distance(authored_end, &previous_end) <= EPSILON {
                true
            } else {
                return Err(JoinedPathOrientationFailure::Continuity(format!(
                    "{} の path「{}」は現在の chain end に接続していません。path の順序または向きを確認してください。",
                    name,
                    path_names.get(index).map(String::as_str).unwrap_or("paths")
                )));
            }
        };
        if reversed && !can_reverse(index) {
            let message = if index == 0 {
                format!("{} の最初の path を反転できません。", name)
            } else {
                format!(
                    "{} の path「{}」を反転できません。",
                    name,
                    path_names.get(index).map(String::as_str).unwrap_or("paths")
                )
            };
            return Err(JoinedPathOrientationFailure::Invalid(message));
        }
        if index == 0 {
            chain_start = Some(if reversed {
                *authored_end
            } else {
                *authored_start
            });
        }
        chain_end = Some(if reversed {
            *authored_start
        } else {
            *authored_end
        });
        reversals.push(reversed);
    }
    if closed {
        let first_start = chain_start.expect("non-empty validated input");
        let last_end = chain_end.expect("non-empty validated input");
        if point_distance(&first_start, &last_end) > EPSILON {
            return Err(JoinedPathOrientationFailure::Closure(format!(
                "{} は closed: true ですが、最後の path.end が最初の path.start に接続していません。閉じるための線分は自動生成されません。",
                name
            )));
        }
    }
    Ok(reversals)
}

// Geometry-only result assembly is shared with the SDK. Document IDs and
// diagnostics remain exclusively in the materialized caller.
fn assembled_joined_geometry(
    segments: Vec<Value>,
    start: Value,
    end: Value,
    closed: bool,
) -> Option<Value> {
    let measurements = segments
        .iter()
        .map(offset_segment)
        .collect::<Option<Vec<_>>>()?;
    let length = segments
        .iter()
        .filter_map(|segment| segment.get("length").and_then(Value::as_f64))
        .sum::<f64>();
    let (_, _, start_tangent, end_tangent) = offset_line_endpoint_measurements(&measurements);
    Some(json!({
        "kind":"joinedPath", "segments":segments, "closed":closed, "length":length,
        "start":start, "end":end, "startTangentAngleDeg":start_tangent, "endTangentAngleDeg":end_tangent
    }))
}

// Exact primitive geometry, with no document IDs or angle-based endpoint
// reconstruction. The orientation oracle is the same as materialized join.
#[cfg(any(test, target_arch = "wasm32"))]
pub(crate) fn join_identity_free_paths(
    sources: &[Value],
    closed: bool,
    native_offset_origin: &[bool],
) -> Result<Value, String> {
    use super::path_reverse_geometry::reverse_identity_free_path;
    let bad = || "Cannot join canonical path primitives".to_owned();
    if sources.is_empty() {
        return Err("Join requires at least one path".into());
    }
    if sources.len() != native_offset_origin.len() {
        return Err(bad());
    }
    fn primitives(source: &Value) -> Option<Vec<Value>> {
        let mut segments = exact_segments(source)?;
        // Identity-free polyline edges intentionally omit a redundant kind.
        if source.get("kind")?.as_str()? == "polyline" {
            for segment in &mut segments {
                segment["kind"] = json!("line");
            }
        }
        Some(segments)
    }
    // Use physical endpoint coordinates for orientation without measuring
    // cubic primitives until the chosen orientation is known.
    let endpoints = sources
        .iter()
        .map(|source| {
            let (start, end) = match source.get("kind")?.as_str()? {
                "bezierCurve" | "polyline" | "joinedPath" => {
                    let segments = source.get("segments")?.as_array()?;
                    (
                        segments.first()?.get("start")?,
                        segments.last()?.get("end")?,
                    )
                }
                _ => (source.get("start")?, source.get("end")?),
            };
            Some((value_point(start)?, value_point(end)?))
        })
        .collect::<Option<Vec<_>>>()
        .ok_or_else(bad)?;
    let path_names = (0..sources.len())
        .map(|i| format!("paths[{i}]"))
        .collect::<Vec<_>>();
    let authored = orient_joined_sources(|_| true, &endpoints, &path_names, "Join", closed, false);
    let reversals = match authored {
        Ok(reversals) => reversals,
        Err(failure) if sources.len() >= 2 => {
            orient_joined_sources(|_| true, &endpoints, &path_names, "Join", closed, true)
                .map_err(|_| failure.message())?
        }
        Err(failure) => return Err(failure.message()),
    };
    let mut segments = Vec::new();
    for ((source, reversed), offset_origin) in
        sources.iter().zip(reversals).zip(native_offset_origin)
    {
        if reversed {
            // Materialized join auto-orients offset-origin primitives using
            // the legacy native kernel, which can remeasure the cubic length.
            // Explicit reverse and the existing ordinary SDK join stay exact.
            let next = if *offset_origin {
                reverse_line_like_geometry(source)
            } else {
                reverse_identity_free_path(source)
            }
            .ok_or_else(bad)?;
            segments.extend(primitives(&next).ok_or_else(bad)?);
        } else {
            segments.extend(primitives(source).ok_or_else(bad)?);
        }
    }
    let start = segments
        .first()
        .and_then(|s| s.get("start"))
        .cloned()
        .ok_or_else(bad)?;
    let end = segments
        .last()
        .and_then(|s| s.get("end"))
        .cloned()
        .ok_or_else(bad)?;
    assembled_joined_geometry(segments, start, end, closed).ok_or_else(bad)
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
    let mut source_endpoints = Vec::new();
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
        if !valid_join_source_geometry(&source) {
            state.errors.push(geometry_error(
                element,
                format!(
                    "{} の path primitive を正確に結合できません。",
                    element_name(element)
                ),
            ));
            return;
        }
        let (Some(start), Some(end)) = (value_point(&start), value_point(&end)) else {
            state.errors.push(geometry_error(
                element,
                format!(
                    "{} の path endpoint geometry が無効です。",
                    element_name(element)
                ),
            ));
            return;
        };
        source_endpoints.push((start, end));
        sources.push(source);
        path_names.push(path_name);
    }

    let closed = element
        .get("closed")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let name = element_name(element);
    let authored_attempt = orient_joined_sources(
        |index| can_reverse_join_source(&sources[index]),
        &source_endpoints,
        &path_names,
        &name,
        closed,
        false,
    );
    let reversals = match authored_attempt {
        Ok(reversals) => reversals,
        Err(
            authored_failure @ (JoinedPathOrientationFailure::Continuity(_)
            | JoinedPathOrientationFailure::Closure(_)),
        ) if sources.len() >= 2 => {
            match orient_joined_sources(
                |index| can_reverse_join_source(&sources[index]),
                &source_endpoints,
                &path_names,
                &name,
                closed,
                true,
            ) {
                Ok(reversals) => reversals,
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
    let oriented_sources = sources
        .into_iter()
        .zip(reversals)
        .enumerate()
        .map(|(index, (source, reversed))| {
            if !reversed {
                return Some(source);
            }
            reverse_line_like_geometry(&source).or_else(|| {
                state.errors.push(geometry_error(
                    element,
                    if index == 0 {
                        format!("{} の最初の path を反転できません。", name)
                    } else {
                        format!(
                            "{} の path「{}」を反転できません。",
                            name,
                            path_names.get(index).map(String::as_str).unwrap_or("paths")
                        )
                    },
                ));
                None
            })
        })
        .collect::<Option<Vec<_>>>();
    let Some(sources) = oriented_sources else {
        return;
    };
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
    let Some(mut geometry) =
        assembled_joined_geometry(segments, first_endpoints.0, last_endpoints.1, closed)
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
    geometry["elementId"] = json!(joined_path_id);
    geometry["name"] = json!(element_name(element));
    geometry["pathIds"] = json!(selected_ids);
    insert_geometry(state, joined_path_id, geometry);
}
