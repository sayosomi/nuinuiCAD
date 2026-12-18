use serde_json::{json, Value};
use std::collections::HashMap;

use super::bezier_path::approximate_segment_length;
use super::errors::numeric_error;
use super::math::normalize_degrees;
use super::numeric_expression::{
    evaluate_numeric_or_push, numeric_value_with_observation, LegacyNumericObservation,
    LegacyNumericSelection,
};
use super::point_anchor::{
    anchor_reference_element_id, computed_point, point_anchor_or_error,
    point_anchor_or_error_with_coordinate_evaluator,
};
use super::types::{element_id, element_name, insert_geometry, EvaluationState, Point};

const BEZIER_LENGTH_STEPS: usize = 32;

struct IntermediatePoint {
    slot_id: String,
    point: Point,
    angle_deg: f64,
    incoming_length: f64,
    outgoing_length: f64,
}

fn handle_point(point: &Point, angle_deg: f64, length: f64) -> Value {
    let angle_rad = angle_deg.to_radians();
    json!({
        "x": point.x + angle_rad.cos() * length,
        "y": point.y + angle_rad.sin() * length
    })
}

fn anchor_point_id(anchor: &Value) -> Option<String> {
    anchor_reference_element_id(anchor)
}

pub(crate) fn evaluate_bezier_curve(
    element: &Value,
    local_variables: &(HashMap<String, f64>, HashMap<String, String>),
    state: &mut EvaluationState,
) {
    evaluate_bezier_curve_with_knots(element, local_variables, state, |knot, id, state| {
        evaluate_knot::<false>(element, knot, id, local_variables, state, None)
    });
}

#[derive(Clone, Copy)]
enum KnotNumericField {
    PointX,
    PointY,
    Angle,
    Incoming,
    Outgoing,
}

impl KnotNumericField {
    fn axis(self) -> Option<&'static str> {
        match self {
            Self::PointX => Some("x"),
            Self::PointY => Some("y"),
            _ => None,
        }
    }

    fn value_key(self) -> Option<&'static str> {
        match self {
            Self::Angle => Some("handleAngleDeg"),
            Self::Incoming => Some("incomingHandleLength"),
            Self::Outgoing => Some("outgoingHandleLength"),
            _ => None,
        }
    }
}

fn legacy_knot_slot(key: &str) -> Option<(&str, KnotNumericField)> {
    let (id, field) = key.strip_prefix("intermediate:")?.split_once(':')?;
    if id.is_empty() || id.len() > 128 {
        return None;
    }
    let field = match field {
        "point:x" => KnotNumericField::PointX,
        "point:y" => KnotNumericField::PointY,
        "handleAngleDeg" => KnotNumericField::Angle,
        "incomingHandleLength" => KnotNumericField::Incoming,
        "outgoingHandleLength" => KnotNumericField::Outgoing,
        _ => return None,
    };
    Some((id, field))
}

pub(crate) fn is_legacy_bezier_knot_slot(key: &str) -> bool {
    legacy_knot_slot(key).is_some()
}

/// A knot operand must refer to exactly one stable ID in a bounded actual
/// knot list. Equal coordinates or equal expression strings are not IDs.
fn find_knot<T>(knots: &[T], id: &str, slot_id: impl Fn(&T) -> Option<&str>) -> Option<usize> {
    if knots.len() > 20_000 {
        return None;
    }
    let mut matches = knots
        .iter()
        .enumerate()
        .filter(|(_, knot)| slot_id(knot) == Some(id));
    let (index, _) = matches.next()?;
    matches.next().is_none().then_some(index)
}

pub(crate) fn legacy_bezier_knot_operand<'a>(element: &'a Value, key: &str) -> Option<&'a Value> {
    let (id, field) = legacy_knot_slot(key)?;
    let knots = element.get("intermediatePoints")?.as_array()?;
    let knot = knots.get(find_knot(knots, id, |knot| knot.get("id")?.as_str())?)?;
    let anchor = knot.get("point")?;
    if anchor.get("mode")?.as_str()? != "coordinate" {
        return None;
    }
    if let Some(axis) = field.axis() {
        anchor.get(axis)
    } else {
        knot.get(field.value_key()?)
    }
}

pub(crate) fn committed_bezier_knot_operand(geometry: &Value, key: &str) -> Option<f64> {
    let (id, field) = legacy_knot_slot(key)?;
    let ids = geometry.get("intermediateSlotIds")?.as_array()?;
    let index = find_knot(ids, id, Value::as_str)?;
    if let Some(axis) = field.axis() {
        let segments = geometry.get("segments")?.as_array()?;
        let preceding = segments.get(index)?.get("end")?;
        let following = segments.get(index + 1)?.get("start")?;
        let curve_id = geometry.get("elementId")?.as_str()?;
        if preceding != following
            || preceding.get("elementId")?.as_str()? != format!("{curve_id}:intermediate:{id}")
        {
            return None;
        }
        preceding
            .get(axis)?
            .as_f64()
            .filter(|value| value.is_finite())
    } else {
        let handles = geometry.get("intermediateHandleParameters")?.as_array()?;
        let handle = handles.get(index)?;
        if handle.get("slotId")?.as_str()? != id {
            return None;
        }
        handle
            .get(field.value_key()?)?
            .as_f64()
            .filter(|value| value.is_finite())
    }
}

struct KnotObservation {
    field: KnotNumericField,
    selection: Option<LegacyNumericSelection>,
    captured: Option<(f64, LegacyNumericObservation)>,
}

impl KnotObservation {
    fn numeric(
        &mut self,
        value: &Value,
        element: &Value,
        local_variables: &(HashMap<String, f64>, HashMap<String, String>),
        state: &mut EvaluationState,
    ) -> Option<f64> {
        match numeric_value_with_observation(
            value,
            state,
            element,
            &local_variables.0,
            &local_variables.1,
            self.selection.take()?,
        ) {
            Ok((number, observation)) => {
                self.captured = observation.map(|observation| (number, observation));
                Some(number)
            }
            Err(error) => {
                numeric_error(state, element, error);
                None
            }
        }
    }
}

pub(crate) fn evaluate_bezier_curve_with_legacy_observation(
    element: &Value,
    local_variables: &(HashMap<String, f64>, HashMap<String, String>),
    state: &mut EvaluationState,
    key: &str,
    selection: LegacyNumericSelection,
) -> Option<LegacyNumericObservation> {
    let Some((id, field)) =
        legacy_knot_slot(key).filter(|_| legacy_bezier_knot_operand(element, key).is_some())
    else {
        evaluate_bezier_curve(element, local_variables, state);
        return None;
    };
    let mut witness = KnotObservation {
        field,
        selection: Some(selection),
        captured: None,
    };
    let owner = evaluate_bezier_curve_with_knots(
        element,
        local_variables,
        state,
        |knot, actual_id, state| {
            if id == actual_id {
                evaluate_knot::<true>(
                    element,
                    knot,
                    actual_id,
                    local_variables,
                    state,
                    Some(&mut witness),
                )
            } else {
                evaluate_knot::<false>(element, knot, actual_id, local_variables, state, None)
            }
        },
    )?;
    let (root, observation) = witness.captured?;
    let geometry = state.computed_geometry.get(&owner)?;
    // A scalar can be finite even when a later handle or control point
    // overflows. Keep ordinary geometry intact but do not publish that row.
    if !geometry.get("length")?.as_f64()?.is_finite()
        || !geometry.get("segments")?.as_array()?.iter().all(|segment| {
            ["start", "end", "control1", "control2"]
                .into_iter()
                .all(|part| {
                    segment.get(part).is_some_and(|point| {
                        ["x", "y"].into_iter().all(|axis| {
                            point
                                .get(axis)
                                .and_then(Value::as_f64)
                                .is_some_and(f64::is_finite)
                        })
                    })
                })
        })
    {
        return None;
    }
    let actual = committed_bezier_knot_operand(geometry, key)?;
    (actual.to_bits() == root.to_bits()).then_some(observation)
}

#[inline]
fn evaluate_knot<const OBSERVE: bool>(
    element: &Value,
    knot: &Value,
    id: &str,
    local_variables: &(HashMap<String, f64>, HashMap<String, String>),
    state: &mut EvaluationState,
    mut witness: Option<&mut KnotObservation>,
) -> Option<IntermediatePoint> {
    let anchor = knot.get("point")?;
    let anchor_key = format!("intermediate:{id}");
    let coordinate_axis = if OBSERVE {
        witness.as_ref().and_then(|witness| witness.field.axis())
    } else {
        None
    };
    let point = if let (Some(axis), Some(observer)) = (coordinate_axis, witness.as_deref_mut()) {
        point_anchor_or_error_with_coordinate_evaluator(
            element,
            anchor,
            &anchor_key,
            state,
            |actual_axis, value, state| {
                if axis == actual_axis {
                    observer.numeric(value, element, local_variables, state)
                } else {
                    evaluate_numeric_or_push(
                        value,
                        state,
                        element,
                        &local_variables.0,
                        &local_variables.1,
                    )
                }
            },
        )
    } else {
        point_anchor_or_error(
            element,
            anchor,
            &anchor_key,
            state,
            &local_variables.0,
            &local_variables.1,
        )
    }?;
    let mut evaluate_handle = |key: &str, state: &mut EvaluationState| {
        let value = knot.get(key).unwrap_or(&Value::Null);
        if OBSERVE {
            if let Some(observer) = witness
                .as_deref_mut()
                .filter(|observer| observer.field.value_key() == Some(key))
            {
                return observer.numeric(value, element, local_variables, state);
            }
        }
        evaluate_numeric_or_push(
            value,
            state,
            element,
            &local_variables.0,
            &local_variables.1,
        )
    };
    let angle_deg = evaluate_handle("handleAngleDeg", state)?;
    let incoming_length = evaluate_handle("incomingHandleLength", state)?;
    let outgoing_length = evaluate_handle("outgoingHandleLength", state)?;
    Some(IntermediatePoint {
        slot_id: id.to_owned(),
        point,
        angle_deg,
        incoming_length,
        outgoing_length,
    })
}

#[inline]
fn evaluate_bezier_curve_with_knots(
    element: &Value,
    local_variables: &(HashMap<String, f64>, HashMap<String, String>),
    state: &mut EvaluationState,
    mut resolve_knot: impl FnMut(&Value, &str, &mut EvaluationState) -> Option<IntermediatePoint>,
) -> Option<String> {
    let start_anchor = element.get("startPoint")?;
    let end_anchor = element.get("endPoint")?;
    let start = point_anchor_or_error(
        element,
        start_anchor,
        "start",
        state,
        &local_variables.0,
        &local_variables.1,
    )?;
    let end = point_anchor_or_error(
        element,
        end_anchor,
        "end",
        state,
        &local_variables.0,
        &local_variables.1,
    )?;

    let mut intermediate_points = Vec::new();
    let mut intermediate_slot_ids = Vec::new();
    for intermediate in element
        .get("intermediatePoints")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        let id = intermediate.get("id").and_then(Value::as_str)?;
        intermediate_slot_ids.push(id.to_owned());
        intermediate_points.push(resolve_knot(intermediate, id, state)?);
    }

    let start_handle_angle_deg = evaluate_numeric_or_push(
        element.get("startHandleAngleDeg").unwrap_or(&Value::Null),
        state,
        element,
        &local_variables.0,
        &local_variables.1,
    )?;
    let start_handle_length = evaluate_numeric_or_push(
        element.get("startHandleLength").unwrap_or(&Value::Null),
        state,
        element,
        &local_variables.0,
        &local_variables.1,
    )?;
    let end_handle_angle_deg = evaluate_numeric_or_push(
        element.get("endHandleAngleDeg").unwrap_or(&Value::Null),
        state,
        element,
        &local_variables.0,
        &local_variables.1,
    )?;
    let end_handle_length = evaluate_numeric_or_push(
        element.get("endHandleLength").unwrap_or(&Value::Null),
        state,
        element,
        &local_variables.0,
        &local_variables.1,
    )?;

    let anchors = std::iter::once(start.clone())
        .chain(
            intermediate_points
                .iter()
                .map(|intermediate| intermediate.point.clone()),
        )
        .chain(std::iter::once(end.clone()))
        .collect::<Vec<_>>();
    let outgoing_handles = std::iter::once(handle_point(
        &start,
        start_handle_angle_deg,
        start_handle_length,
    ))
    .chain(intermediate_points.iter().map(|intermediate| {
        handle_point(
            &intermediate.point,
            intermediate.angle_deg,
            intermediate.outgoing_length,
        )
    }))
    .collect::<Vec<_>>();
    let incoming_handles = intermediate_points
        .iter()
        .map(|intermediate| {
            handle_point(
                &intermediate.point,
                intermediate.angle_deg + 180.0,
                intermediate.incoming_length,
            )
        })
        .chain(std::iter::once(handle_point(
            &end,
            end_handle_angle_deg + 180.0,
            end_handle_length,
        )))
        .collect::<Vec<_>>();

    let segments = anchors
        .windows(2)
        .enumerate()
        .map(|(index, pair)| {
            json!({
                "startPointId": pair[0].element_id,
                "endPointId": pair[1].element_id,
                "start": computed_point(pair[0].element_id.clone(), pair[0].name.clone(), pair[0].x, pair[0].y),
                "control1": outgoing_handles[index],
                "control2": incoming_handles[index],
                "end": computed_point(pair[1].element_id.clone(), pair[1].name.clone(), pair[1].x, pair[1].y)
            })
        })
        .collect::<Vec<_>>();
    let length = segments
        .iter()
        .filter_map(|segment| approximate_segment_length(segment, BEZIER_LENGTH_STEPS))
        .sum::<f64>();
    let intermediate_point_ids = element
        .get("intermediatePoints")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|intermediate| intermediate.get("point"))
        .filter_map(anchor_point_id)
        .collect::<Vec<_>>();

    let id = element_id(element).unwrap_or_default();
    insert_geometry(
        state,
        id.clone(),
        json!({
            "kind": "bezierCurve",
            "elementId": id,
            "name": element_name(element),
            "startPointId": anchor_point_id(start_anchor),
            "endPointId": anchor_point_id(end_anchor),
            "intermediatePointIds": intermediate_point_ids,
            "intermediateSlotIds": intermediate_slot_ids,
            "intermediateHandleParameters": intermediate_points.iter().map(|intermediate| json!({
                "slotId": &intermediate.slot_id,
                "handleAngleDeg": intermediate.angle_deg,
                "incomingHandleLength": intermediate.incoming_length,
                "outgoingHandleLength": intermediate.outgoing_length
            })).collect::<Vec<_>>(),
            "segments": segments,
            "length": length,
            "startTangentAngleDeg": normalize_degrees(
                start_handle_angle_deg + if start_handle_length < 0.0 { 180.0 } else { 0.0 }
            ),
            "endTangentAngleDeg": normalize_degrees(
                end_handle_angle_deg + 180.0 + if end_handle_length < 0.0 { 180.0 } else { 0.0 }
            ),
            "startHandleAngleDeg": start_handle_angle_deg,
            "startHandleLength": start_handle_length,
            "endHandleAngleDeg": end_handle_angle_deg,
            "endHandleLength": end_handle_length
        }),
    );
    Some(id)
}
