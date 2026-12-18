use serde_json::{json, Value};
use std::collections::HashMap;

use super::errors::{geometry_error, numeric_error};
use super::geometry_value_kernels::{
    direct_arc_geometry_kernel, polar_line_geometry_kernel, segment_geometry_kernel,
    through_arc_geometry_kernel, StructuralArcLine, StructuralPoint,
};
use super::numeric_expression::{
    evaluate_numeric_or_push, numeric_value_with_observation, LegacyNumericObservation,
    LegacyNumericSelection,
};
use super::point_anchor::{
    anchor_reference_element_id, computed_point, point_anchor_or_error,
    point_anchor_or_error_with_coordinate_evaluator,
};
use super::types::{element_id, element_name, insert_geometry, EvaluationState, Point};

pub(crate) fn evaluate_line(
    element: &Value,
    local_variables: &(HashMap<String, f64>, HashMap<String, String>),
    state: &mut EvaluationState,
) {
    evaluate_segment(element, state, |name, anchor, state| {
        point_anchor_or_error(
            element,
            anchor,
            name,
            state,
            &local_variables.0,
            &local_variables.1,
        )
    });
}

/// Connect a single already-proven parser selection to the actual coordinate
/// arm of the chosen anchor. Neither the sibling coordinate nor endpoint is
/// re-evaluated or used as a fallback.
pub(crate) fn evaluate_line_with_legacy_observation(
    element: &Value,
    local_variables: &(HashMap<String, f64>, HashMap<String, String>),
    state: &mut EvaluationState,
    key: &str,
    selection: LegacyNumericSelection,
) -> Option<LegacyNumericObservation> {
    let (selected_anchor, selected_axis) = match key {
        "startPoint:x" => ("start", "x"),
        "startPoint:y" => ("start", "y"),
        "endPoint:x" => ("end", "x"),
        "endPoint:y" => ("end", "y"),
        _ => {
            evaluate_line(element, local_variables, state);
            return None;
        }
    };
    let mut observer = LegacyAnchorObservation::new(selected_axis, selection);
    evaluate_segment(element, state, |name, anchor, state| {
        if name != selected_anchor {
            return point_anchor_or_error(
                element,
                anchor,
                name,
                state,
                &local_variables.0,
                &local_variables.1,
            );
        }
        observer.resolve(element, anchor, name, local_variables, state)
    })?;
    observer.captured.map(|(_, observation)| observation)
}

struct LegacyAnchorObservation<'a> {
    selected_axis: &'a str,
    selection: Option<LegacyNumericSelection>,
    captured: Option<(f64, LegacyNumericObservation)>,
}

impl<'a> LegacyAnchorObservation<'a> {
    fn new(selected_axis: &'a str, selection: LegacyNumericSelection) -> Self {
        Self {
            selected_axis,
            selection: Some(selection),
            captured: None,
        }
    }

    fn resolve(
        &mut self,
        element: &Value,
        anchor: &Value,
        name: &str,
        local_variables: &(HashMap<String, f64>, HashMap<String, String>),
        state: &mut EvaluationState,
    ) -> Option<Point> {
        point_anchor_or_error_with_coordinate_evaluator(
            element,
            anchor,
            name,
            state,
            |axis, value, state| {
                if axis != self.selected_axis {
                    return evaluate_numeric_or_push(
                        value,
                        state,
                        element,
                        &local_variables.0,
                        &local_variables.1,
                    );
                }
                match numeric_value_with_observation(
                    value,
                    state,
                    element,
                    &local_variables.0,
                    &local_variables.1,
                    self.selection.take()?,
                ) {
                    Ok((number, observation)) => {
                        self.captured = observation.map(|observed| (number, observed));
                        Some(number)
                    }
                    Err(error) => {
                        numeric_error(state, element, error);
                        None
                    }
                }
            },
        )
    }
}

#[inline]
fn evaluate_segment(
    element: &Value,
    state: &mut EvaluationState,
    mut resolve_anchor: impl FnMut(&'static str, &Value, &mut EvaluationState) -> Option<Point>,
) -> Option<()> {
    let start_anchor = element.get("startPoint")?;
    let end_anchor = element.get("endPoint")?;
    let start = resolve_anchor("start", start_anchor, state)?;
    let end = resolve_anchor("end", end_anchor, state)?;
    let structural = segment_geometry_kernel(
        StructuralPoint {
            x: start.x,
            y: start.y,
        },
        StructuralPoint { x: end.x, y: end.y },
    );
    let id = element_id(element).unwrap_or_default();
    insert_geometry(
        state,
        id.clone(),
        json!({
            "kind": "line",
            "elementId": id,
            "name": element_name(element),
            "startPointId": anchor_reference_element_id(start_anchor),
            "endPointId": anchor_reference_element_id(end_anchor),
            "start": computed_point(start.element_id, start.name, start.x, start.y),
            "end": computed_point(end.element_id, end.name, end.x, end.y),
            "length": structural.length,
            "startAngleDeg": structural.start_angle_deg,
            "endAngleDeg": structural.end_angle_deg,
            "startTangentAngleDeg": structural.start_tangent_angle_deg,
            "endTangentAngleDeg": structural.end_tangent_angle_deg
        }),
    );
    Some(())
}

pub(crate) fn evaluate_polyline(
    element: &Value,
    local_variables: &(HashMap<String, f64>, HashMap<String, String>),
    state: &mut EvaluationState,
) {
    evaluate_polyline_vertices(element, state, |_, anchor, name, state| {
        point_anchor_or_error(
            element,
            anchor,
            name,
            state,
            &local_variables.0,
            &local_variables.1,
        )
    });
}

/// Explicit address for a direct authored coordinate vertex, never a
/// geometry-derived or synthesized member. The cap mirrors Source admission.
pub(crate) fn legacy_polyline_slot(key: &str) -> Option<(usize, &str)> {
    let (ordinal, axis) = key.strip_prefix("points:")?.split_once(':')?;
    if !matches!(axis, "x" | "y")
        || ordinal.is_empty()
        || ordinal.len() > 5
        || ordinal.starts_with('0') && ordinal.len() != 1
        || !ordinal.bytes().all(|byte| byte.is_ascii_digit())
    {
        return None;
    }
    let index = ordinal.parse().ok()?;
    (index < 20_000).then_some((index, axis))
}

/// Geometry preserves every authored adjacent segment, even zero-length
/// edges. Resolve the ordinal from those exact positions, never by matching
/// equal coordinate values or by enumerating the nonzero tangent segments.
pub(crate) fn committed_polyline_coordinate(
    geometry: &Value,
    index: usize,
    axis: &str,
) -> Option<f64> {
    let segments = geometry.get("segments")?.as_array()?;
    let endpoint = if index == 0 {
        let point = segments.first()?.get("start")?;
        if geometry.get("start")? != point {
            return None;
        }
        point
    } else {
        let preceding = segments.get(index - 1)?.get("end")?;
        if let Some(next) = segments.get(index) {
            if next.get("start")? != preceding {
                return None;
            }
        } else if !geometry.get("closed")?.as_bool()? && geometry.get("end")? != preceding {
            return None;
        }
        preceding
    };
    let id = geometry.get("elementId")?.as_str()?;
    let expected_id = format!("{id}:point{}", index + 1);
    if endpoint.get("elementId")?.as_str()? != expected_id {
        return None;
    }
    endpoint
        .get(axis)?
        .as_f64()
        .filter(|value| value.is_finite())
}

pub(crate) fn evaluate_polyline_with_legacy_observation(
    element: &Value,
    local_variables: &(HashMap<String, f64>, HashMap<String, String>),
    state: &mut EvaluationState,
    key: &str,
    selection: LegacyNumericSelection,
) -> Option<LegacyNumericObservation> {
    let Some((selected_index, selected_axis)) = legacy_polyline_slot(key) else {
        evaluate_polyline(element, local_variables, state);
        return None;
    };
    let mut observer = LegacyAnchorObservation::new(selected_axis, selection);
    let mut all_finite = true;
    let id = evaluate_polyline_vertices(element, state, |index, anchor, name, state| {
        let point = if index == selected_index {
            observer.resolve(element, anchor, name, local_variables, state)
        } else {
            point_anchor_or_error(
                element,
                anchor,
                name,
                state,
                &local_variables.0,
                &local_variables.1,
            )
        }?;
        all_finite &= point.x.is_finite() && point.y.is_finite();
        Some(point)
    })?;
    let (root, observed) = observer.captured?;
    let actual = committed_polyline_coordinate(
        state.computed_geometry.get(&id)?,
        selected_index,
        selected_axis,
    )?;
    (all_finite && actual.to_bits() == root.to_bits()).then_some(observed)
}

#[inline]
fn evaluate_polyline_vertices(
    element: &Value,
    state: &mut EvaluationState,
    mut resolve: impl FnMut(usize, &Value, &str, &mut EvaluationState) -> Option<Point>,
) -> Option<String> {
    let anchors = element.get("points").and_then(Value::as_array)?;
    let closed = element
        .get("closed")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let minimum = if closed { 3 } else { 2 };
    if anchors.len() < minimum {
        state.errors.push(geometry_error(
            element,
            format!(
                "{} は{}つ以上の点が必要です。",
                element_name(element),
                minimum
            ),
        ));
        return None;
    }
    let points = anchors
        .iter()
        .enumerate()
        .map(|(index, anchor)| resolve(index, anchor, &format!("point{}", index + 1), state))
        .collect::<Option<Vec<_>>>()?;

    let mut segments = Vec::new();
    for pair in points.windows(2) {
        let start = &pair[0];
        let end = &pair[1];
        segments.push(json!({
            "kind": "line",
            "start": computed_point(start.element_id.clone(), start.name.clone(), start.x, start.y),
            "end": computed_point(end.element_id.clone(), end.name.clone(), end.x, end.y),
            "length": (end.x - start.x).hypot(end.y - start.y)
        }));
    }
    if closed {
        let first = points.first().expect("polyline cardinality validated");
        let last = points.last().expect("polyline cardinality validated");
        if (last.x - first.x).hypot(last.y - first.y) > super::math::CIRCLE_EPSILON {
            segments.push(json!({
                "kind": "line",
                "start": computed_point(last.element_id.clone(), last.name.clone(), last.x, last.y),
                "end": computed_point(first.element_id.clone(), first.name.clone(), first.x, first.y),
                "length": (first.x - last.x).hypot(first.y - last.y)
            }));
        }
    }
    let nonzero = segments
        .iter()
        .filter_map(|segment| {
            let start = segment
                .get("start")
                .and_then(super::point_anchor::point_from_value)?;
            let end = segment
                .get("end")
                .and_then(super::point_anchor::point_from_value)?;
            (segment.get("length")?.as_f64()? > super::math::CIRCLE_EPSILON).then_some((start, end))
        })
        .collect::<Vec<_>>();
    let start_tangent = nonzero
        .first()
        .and_then(|(start, end)| super::math::angle_from_to(start, end));
    let end_tangent = nonzero
        .last()
        .and_then(|(start, end)| super::math::angle_from_to(end, start));
    let id = element_id(element).unwrap_or_default();
    let first = points.first().expect("polyline cardinality validated");
    let last = if closed {
        first.clone()
    } else {
        segments
            .last()
            .and_then(|segment| segment.get("end"))
            .and_then(super::point_anchor::point_from_value)
            .unwrap_or_else(|| {
                points
                    .last()
                    .expect("polyline cardinality validated")
                    .clone()
            })
    };
    let length = segments
        .iter()
        .filter_map(|segment| segment.get("length").and_then(Value::as_f64))
        .sum::<f64>();
    insert_geometry(
        state,
        id.clone(),
        json!({
            "kind": "polyline",
            "elementId": id,
            "name": element_name(element),
            "segments": segments,
            "closed": closed,
            "start": computed_point(first.element_id.clone(), first.name.clone(), first.x, first.y),
            "end": computed_point(last.element_id, last.name, last.x, last.y),
            "length": length,
            "startTangentAngleDeg": start_tangent,
            "endTangentAngleDeg": end_tangent
        }),
    );
    Some(id)
}

pub(crate) fn evaluate_angle_length_line(
    element: &Value,
    local_variables: &(HashMap<String, f64>, HashMap<String, String>),
    state: &mut EvaluationState,
) {
    let Some(start_anchor) = element.get("startPoint") else {
        return;
    };
    let Some(start) = point_anchor_or_error(
        element,
        start_anchor,
        "start",
        state,
        &local_variables.0,
        &local_variables.1,
    ) else {
        return;
    };
    let Some(angle_deg) = evaluate_numeric_or_push(
        element.get("angleDeg").unwrap_or(&Value::Null),
        state,
        element,
        &local_variables.0,
        &local_variables.1,
    ) else {
        return;
    };
    let Some(length) = evaluate_numeric_or_push(
        element.get("length").unwrap_or(&Value::Null),
        state,
        element,
        &local_variables.0,
        &local_variables.1,
    ) else {
        return;
    };

    let structural = polar_line_geometry_kernel(
        StructuralPoint {
            x: start.x,
            y: start.y,
        },
        angle_deg,
        length,
    );
    let end = Point {
        element_id: format!("{}:end", element_id(element).unwrap_or_default()),
        name: format!("{}.終点", element_name(element)),
        x: structural.end.x,
        y: structural.end.y,
    };
    let id = element_id(element).unwrap_or_default();
    insert_geometry(
        state,
        id.clone(),
        json!({
            "kind": "line",
            "elementId": id,
            "name": element_name(element),
            "startPointId": anchor_reference_element_id(start_anchor),
            "endPointId": null,
            "start": computed_point(format!("{id}:start"), format!("{}.始点", element_name(element)), start.x, start.y),
            "end": computed_point(end.element_id, end.name, end.x, end.y),
            "length": structural.length,
            "startAngleDeg": structural.start_angle_deg,
            "endAngleDeg": structural.end_angle_deg,
            "startTangentAngleDeg": structural.start_tangent_angle_deg,
            "endTangentAngleDeg": structural.end_tangent_angle_deg
        }),
    );
}

pub(crate) fn evaluate_arc_line(
    element: &Value,
    local_variables: &(HashMap<String, f64>, HashMap<String, String>),
    state: &mut EvaluationState,
) {
    let Some(center_anchor) = element.get("centerPoint") else {
        return;
    };
    let Some(center) = point_anchor_or_error(
        element,
        center_anchor,
        "center",
        state,
        &local_variables.0,
        &local_variables.1,
    ) else {
        return;
    };
    let Some(radius) = evaluate_numeric_or_push(
        element.get("radius").unwrap_or(&Value::Null),
        state,
        element,
        &local_variables.0,
        &local_variables.1,
    ) else {
        return;
    };
    let Some(start_angle_deg) = evaluate_numeric_or_push(
        element.get("startAngleDeg").unwrap_or(&Value::Null),
        state,
        element,
        &local_variables.0,
        &local_variables.1,
    ) else {
        return;
    };
    let Some(end_angle_deg) = evaluate_numeric_or_push(
        element.get("endAngleDeg").unwrap_or(&Value::Null),
        state,
        element,
        &local_variables.0,
        &local_variables.1,
    ) else {
        return;
    };
    if radius.partial_cmp(&0.0) != Some(std::cmp::Ordering::Greater) {
        state.errors.push(geometry_error(
            element,
            format!(
                "{} の半径は0より大きい値で指定してください。",
                element_name(element)
            ),
        ));
        return;
    }
    let direction = element
        .get("direction")
        .and_then(Value::as_str)
        .unwrap_or("counterclockwise");
    let structural = direct_arc_geometry_kernel(
        StructuralPoint {
            x: center.x,
            y: center.y,
        },
        radius,
        start_angle_deg,
        end_angle_deg,
        direction,
    );
    let id = element_id(element).unwrap_or_default();
    insert_arc_line_geometry(
        state,
        ArcGeometry {
            id,
            name: element_name(element),
            center_point_id: anchor_reference_element_id(center_anchor),
            center,
            structural,
        },
    );
}

pub(crate) fn evaluate_three_point_arc_line(
    element: &Value,
    local_variables: &(HashMap<String, f64>, HashMap<String, String>),
    state: &mut EvaluationState,
) {
    let Some(point1) = point_anchor_or_error(
        element,
        element.get("point1").unwrap_or(&Value::Null),
        "point1",
        state,
        &local_variables.0,
        &local_variables.1,
    ) else {
        return;
    };
    let Some(point2) = point_anchor_or_error(
        element,
        element.get("point2").unwrap_or(&Value::Null),
        "point2",
        state,
        &local_variables.0,
        &local_variables.1,
    ) else {
        return;
    };
    let Some(point3) = point_anchor_or_error(
        element,
        element.get("point3").unwrap_or(&Value::Null),
        "point3",
        state,
        &local_variables.0,
        &local_variables.1,
    ) else {
        return;
    };
    let Some(start_angle_deg) = evaluate_numeric_or_push(
        element.get("startAngleDeg").unwrap_or(&Value::Null),
        state,
        element,
        &local_variables.0,
        &local_variables.1,
    ) else {
        return;
    };
    let Some(end_angle_deg) = evaluate_numeric_or_push(
        element.get("endAngleDeg").unwrap_or(&Value::Null),
        state,
        element,
        &local_variables.0,
        &local_variables.1,
    ) else {
        return;
    };
    let Some(structural) = through_arc_geometry_kernel(
        StructuralPoint {
            x: point1.x,
            y: point1.y,
        },
        StructuralPoint {
            x: point2.x,
            y: point2.y,
        },
        StructuralPoint {
            x: point3.x,
            y: point3.y,
        },
        start_angle_deg,
        end_angle_deg,
    ) else {
        state.errors.push(geometry_error(
            element,
            format!(
                "{} は点1・点2・点3から円を作れません。3点が重複しているか、一直線上にあります。別の3点を指定してください。",
                element_name(element)
            ),
        ));
        return;
    };

    let id = element_id(element).unwrap_or_default();
    insert_arc_line_geometry(
        state,
        ArcGeometry {
            id: id.clone(),
            name: element_name(element),
            center_point_id: None,
            center: Point {
                element_id: format!("{id}:center"),
                name: format!("{}.中心点", element_name(element)),
                x: structural.center.x,
                y: structural.center.y,
            },
            structural,
        },
    );
}

struct ArcGeometry {
    id: String,
    name: String,
    center_point_id: Option<String>,
    center: Point,
    structural: StructuralArcLine,
}

fn insert_arc_line_geometry(state: &mut EvaluationState, arc: ArcGeometry) {
    let structural = arc.structural;
    insert_geometry(
        state,
        arc.id.clone(),
        json!({
            "kind": "arcLine",
            "elementId": arc.id,
            "name": arc.name,
            "centerPointId": arc.center_point_id,
            "center": computed_point(arc.center.element_id, arc.center.name, arc.center.x, arc.center.y),
            "start": computed_point(format!("{}:start", arc.id), format!("{}.始点", arc.name), structural.start.x, structural.start.y),
            "end": computed_point(format!("{}:end", arc.id), format!("{}.終点", arc.name), structural.end.x, structural.end.y),
            "radius": structural.radius,
            "startAngleDeg": structural.start_angle_deg,
            "endAngleDeg": structural.end_angle_deg,
            "startTangentAngleDeg": structural.start_tangent_angle_deg,
            "endTangentAngleDeg": structural.end_tangent_angle_deg,
            "sweepAngleDeg": structural.sweep_angle_deg,
            "length": structural.length
        }),
    );
}
