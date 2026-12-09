use serde_json::Value;
use std::collections::HashMap;

use super::division_placement::{decode_division_placement, DivisionPlacementKind};
use super::errors::geometry_error;
use super::geometry_value_kernels::{
    coordinate_geometry_kernel, division_point_geometry_kernel, polar_point_geometry_kernel,
    StructuralPoint,
};
use super::numeric_expression::evaluate_numeric_or_push;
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
    let x = evaluate_numeric_or_push(
        element.get("x").unwrap_or(&Value::Null),
        state,
        element,
        &local_variables.0,
        &local_variables.1,
    );
    let y = evaluate_numeric_or_push(
        element.get("y").unwrap_or(&Value::Null),
        state,
        element,
        &local_variables.0,
        &local_variables.1,
    );
    let (Some(x), Some(y)) = (x, y) else {
        return;
    };
    let id = element_id(element).unwrap_or_default();
    let point = coordinate_geometry_kernel(x, y);
    insert_geometry(
        state,
        id.clone(),
        computed_point(id, element_name(element), point.x, point.y),
    );
    if let Some(observer) = literal_observer {
        observe_literal_numeric(observer, &[("x", x), ("y", y)]);
    }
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
        computed_point(id, element_name(element), point.x, point.y),
    );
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
