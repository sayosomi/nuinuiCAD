use serde_json::Value;
use std::collections::HashMap;

use super::division_placement::{decode_division_placement, DivisionPlacementKind};
use super::errors::{geometry_error, numeric_error};
use super::geometry_value_kernels::{
    coordinate_geometry_kernel, division_point_geometry_kernel, polar_point_geometry_kernel,
    StructuralPoint,
};
use super::numeric_expression::{
    evaluate_numeric_or_push, numeric_value_with_observation, LegacyNumericObservation,
    LegacyNumericSelection,
};
use super::point_anchor::{
    computed_point, get_computed_point_or_error, point_anchor_for_element, point_anchor_or_error,
};
use super::types::{element_id, element_name, insert_geometry, EvaluationState};
use super::{observe_literal_numeric, LiteralNumericObserver};

pub(crate) fn evaluate_free_point(
    element: &Value,
    local_variables: &(HashMap<String, f64>, HashMap<String, String>),
    state: &mut EvaluationState,
    literal_observer: Option<LiteralNumericObserver<'_>>,
) {
    let coordinates = evaluate_free_point_coordinates(element, state, |_, value, state| {
        evaluate_numeric_or_push(
            value,
            state,
            element,
            &local_variables.0,
            &local_variables.1,
        )
    });
    if let (Some(observer), Some((x, y))) = (literal_observer, coordinates) {
        observe_literal_numeric(observer, &[("x", x), ("y", y)]);
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum FreePointAxis {
    X,
    Y,
}

/// The caller must have selected a canonical legacy slot on this exact
/// invocation. The parser byte selection is already materialized for that
/// slot; this function never redirects a miss to the other axis.
pub(crate) fn evaluate_free_point_with_legacy_observation(
    element: &Value,
    local_variables: &(HashMap<String, f64>, HashMap<String, String>),
    state: &mut EvaluationState,
    axis: FreePointAxis,
    selection: LegacyNumericSelection,
) -> Option<LegacyNumericObservation> {
    let mut selection = Some(selection);
    let mut captured = None;
    let (x, y) = evaluate_free_point_coordinates(element, state, |actual_axis, value, state| {
        if actual_axis != axis {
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
            selection.take()?,
        ) {
            Ok((number, observation)) => {
                captured = observation;
                Some(number)
            }
            Err(error) => {
                numeric_error(state, element, error);
                None
            }
        }
    })?;
    // Keep ordinary geometry/diagnostic behavior even if a number cannot
    // become a finite coordinate in committed geometry.
    if x.is_finite() && y.is_finite() {
        captured
    } else {
        None
    }
}

#[inline]
fn evaluate_free_point_coordinates(
    element: &Value,
    state: &mut EvaluationState,
    mut evaluate: impl FnMut(FreePointAxis, &Value, &mut EvaluationState) -> Option<f64>,
) -> Option<(f64, f64)> {
    // Evaluate both slots even if x fails, as in the ordinary path.
    let x = evaluate(
        FreePointAxis::X,
        element.get("x").unwrap_or(&Value::Null),
        state,
    );
    let y = evaluate(
        FreePointAxis::Y,
        element.get("y").unwrap_or(&Value::Null),
        state,
    );
    let (x, y) = (x?, y?);
    let id = element_id(element).unwrap_or_default();
    let point = coordinate_geometry_kernel(x, y);
    insert_geometry(
        state,
        id.clone(),
        computed_point(id, element_name(element), point.x, point.y),
    );
    Some((x, y))
}

pub(crate) fn evaluate_offset_point(
    element: &Value,
    local_variables: &(HashMap<String, f64>, HashMap<String, String>),
    state: &mut EvaluationState,
) {
    let Some(anchor) = point_anchor_for_element(element) else {
        return;
    };
    let from_point = if anchor.get("mode").and_then(Value::as_str) == Some("reference") {
        get_computed_point_or_error(
            element,
            anchor
                .get("pointId")
                .and_then(Value::as_str)
                .unwrap_or_default(),
            state,
        )
    } else {
        point_anchor_or_error(
            element,
            &anchor,
            "from",
            state,
            &local_variables.0,
            &local_variables.1,
        )
    };
    let Some(from_point) = from_point else {
        return;
    };
    let dx = evaluate_numeric_or_push(
        element.get("dx").unwrap_or(&Value::Null),
        state,
        element,
        &local_variables.0,
        &local_variables.1,
    );
    let dy = evaluate_numeric_or_push(
        element.get("dy").unwrap_or(&Value::Null),
        state,
        element,
        &local_variables.0,
        &local_variables.1,
    );
    let (Some(dx), Some(dy)) = (dx, dy) else {
        return;
    };
    let id = element_id(element).unwrap_or_default();
    insert_geometry(
        state,
        id.clone(),
        computed_point(
            id,
            element_name(element),
            from_point.x + dx,
            from_point.y + dy,
        ),
    );
}

pub(crate) fn evaluate_polar_offset_point(
    element: &Value,
    local_variables: &(HashMap<String, f64>, HashMap<String, String>),
    state: &mut EvaluationState,
    literal_observer: Option<LiteralNumericObserver<'_>>,
) {
    if let Some(id) = element_id(element) {
        state.consumed_geometry_inputs.remove(&id);
    }
    let Some(anchor) = point_anchor_for_element(element) else {
        return;
    };
    let from_point = if anchor.get("mode").and_then(Value::as_str) == Some("reference") {
        get_computed_point_or_error(
            element,
            anchor
                .get("pointId")
                .and_then(Value::as_str)
                .unwrap_or_default(),
            state,
        )
    } else {
        point_anchor_or_error(
            element,
            &anchor,
            "from",
            state,
            &local_variables.0,
            &local_variables.1,
        )
    };
    let Some(from_point) = from_point else {
        return;
    };
    let angle_deg = evaluate_numeric_or_push(
        element.get("angleDeg").unwrap_or(&Value::Null),
        state,
        element,
        &local_variables.0,
        &local_variables.1,
    );
    let distance = evaluate_numeric_or_push(
        element.get("distance").unwrap_or(&Value::Null),
        state,
        element,
        &local_variables.0,
        &local_variables.1,
    );
    let (Some(angle_deg), Some(distance)) = (angle_deg, distance) else {
        return;
    };
    let point = polar_point_geometry_kernel(
        super::geometry_value_kernels::StructuralPoint {
            x: from_point.x,
            y: from_point.y,
        },
        angle_deg,
        distance,
    );
    let id = element_id(element).unwrap_or_default();
    insert_geometry(
        state,
        id.clone(),
        computed_point(id.clone(), element_name(element), point.x, point.y),
    );
    if !id.is_empty()
        && [
            angle_deg,
            distance,
            from_point.x,
            from_point.y,
            point.x,
            point.y,
        ]
        .into_iter()
        .all(f64::is_finite)
    {
        use super::types::{
            ConsumedGeometryInput, ConsumedGeometryInputReceipt, ConsumedGeometryPoint,
        };
        let origin_element_id = (anchor.get("mode").and_then(Value::as_str) == Some("reference"))
            .then_some(from_point.element_id);
        state.consumed_geometry_inputs.insert(
            id.clone(),
            ConsumedGeometryInputReceipt {
                element_id: id,
                input: ConsumedGeometryInput::Polar {
                    angle_deg,
                    distance,
                    origin: ConsumedGeometryPoint {
                        x: from_point.x,
                        y: from_point.y,
                    },
                    origin_element_id,
                },
            },
        );
    }
    if let Some(observer) = literal_observer {
        observe_literal_numeric(observer, &[("angleDeg", angle_deg), ("distance", distance)]);
    }
}

pub(crate) fn evaluate_division_point(
    element: &Value,
    local_variables: &(HashMap<String, f64>, HashMap<String, String>),
    state: &mut EvaluationState,
    literal_observer: Option<LiteralNumericObserver<'_>>,
) {
    let start = point_anchor_or_error(
        element,
        element.get("startPoint").unwrap_or(&Value::Null),
        "start",
        state,
        &local_variables.0,
        &local_variables.1,
    );
    let end = point_anchor_or_error(
        element,
        element.get("endPoint").unwrap_or(&Value::Null),
        "end",
        state,
        &local_variables.0,
        &local_variables.1,
    );
    let (Some(start), Some(end)) = (start, end) else {
        return;
    };

    let (kind, placement_value) = decode_division_placement(element);
    let structural_start = StructuralPoint {
        x: start.x,
        y: start.y,
    };
    let structural_end = StructuralPoint { x: end.x, y: end.y };
    let (point, applied) = match kind {
        DivisionPlacementKind::Distance => {
            let Some(distance) = evaluate_numeric_or_push(
                placement_value,
                state,
                element,
                &local_variables.0,
                &local_variables.1,
            ) else {
                return;
            };
            let Some(point) =
                division_point_geometry_kernel(structural_start, structural_end, kind, distance)
            else {
                state.errors.push(geometry_error(
                    element,
                    format!(
                        "{} は始点と終点が同じ位置のため、距離方向を決められません。始点と終点を別の位置にしてください。",
                        element_name(element)
                    ),
                ));
                return;
            };
            (point, distance)
        }
        DivisionPlacementKind::Ratio => {
            let Some(ratio) = evaluate_numeric_or_push(
                placement_value,
                state,
                element,
                &local_variables.0,
                &local_variables.1,
            ) else {
                return;
            };
            let Some(point) =
                division_point_geometry_kernel(structural_start, structural_end, kind, ratio)
            else {
                return;
            };
            (point, ratio)
        }
    };

    let id = element_id(element).unwrap_or_default();
    insert_geometry(
        state,
        id.clone(),
        computed_point(id, element_name(element), point.x, point.y),
    );
    if let Some(observer) = literal_observer {
        let key = match kind {
            DivisionPlacementKind::Distance => "distance",
            DivisionPlacementKind::Ratio => "ratio",
        };
        observe_literal_numeric(observer, &[(key, applied)]);
    }
}
