use serde_json::{json, Value};

use super::super::geometry_value_kernels::{
    segment_geometry_kernel, StructuralPoint, StructuralSegment,
};
use super::super::point_anchor::computed_point;
use super::super::types::Point as ComputedPoint;
use super::primitives::{line_distance, value_point, Point, EPSILON, TOLERANCE_MM};
use super::EndpointMoveResult;

fn computed_line(
    line: &Value,
    shape: StructuralSegment,
    start_point_id: Value,
    end_point_id: Value,
) -> Option<Value> {
    let element_id = line.get("elementId")?.as_str()?;
    let name = line.get("name")?.as_str()?;
    Some(json!({
        "kind": "line",
        "elementId": element_id,
        "name": name,
        "startPointId": start_point_id,
        "endPointId": end_point_id,
        "start": computed_point(format!("{element_id}:start"), format!("{name}.始点"), shape.start.x, shape.start.y),
        "end": computed_point(format!("{element_id}:end"), format!("{name}.終点"), shape.end.x, shape.end.y),
        "length": shape.length,
        "startAngleDeg": shape.start_angle_deg,
        "endAngleDeg": shape.end_angle_deg,
        "startTangentAngleDeg": shape.start_tangent_angle_deg,
        "endTangentAngleDeg": shape.end_tangent_angle_deg
    }))
}

// Endpoint calculations intentionally use the legacy tolerance and preserve
// the authored target (rather than projecting it onto the infinite line).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum LineEndpointError {
    OffLine,
    ZeroLength,
}

pub(super) fn moved_line_shape(
    start: Point,
    end: Point,
    endpoint_key: &str,
    target: Point,
) -> Result<StructuralSegment, LineEndpointError> {
    if line_distance(target, start, end).map_or(true, |value| value > TOLERANCE_MM) {
        return Err(LineEndpointError::OffLine);
    }
    let next_start = if endpoint_key == "start" {
        target
    } else {
        start
    };
    let next_end = if endpoint_key == "end" { target } else { end };
    let shape = segment_geometry_kernel(
        StructuralPoint {
            x: next_start.x,
            y: next_start.y,
        },
        StructuralPoint {
            x: next_end.x,
            y: next_end.y,
        },
    );
    if shape.length <= EPSILON {
        return Err(LineEndpointError::ZeroLength);
    }
    Ok(shape)
}

pub(super) fn move_line_endpoint(
    line: &Value,
    endpoint_key: &str,
    target: &ComputedPoint,
    target_point_id: Value,
) -> EndpointMoveResult {
    let Some(start) = line.get("start").and_then(value_point) else {
        return EndpointMoveResult::Error("端点を変更できません。".to_owned());
    };
    let Some(end) = line.get("end").and_then(value_point) else {
        return EndpointMoveResult::Error("端点を変更できません。".to_owned());
    };
    let target_point = Point {
        x: target.x,
        y: target.y,
    };
    let shape = match moved_line_shape(start, end, endpoint_key, target_point) {
        Ok(endpoints) => endpoints,
        Err(LineEndpointError::OffLine) => {
            return EndpointMoveResult::Error(format!(
                "{} の{}は、指定点が直線上または延長線上にないため移動できません。",
                line.get("name").and_then(Value::as_str).unwrap_or_default(),
                if endpoint_key == "start" {
                    "始点"
                } else {
                    "終点"
                }
            ))
        }
        Err(LineEndpointError::ZeroLength) => {
            return EndpointMoveResult::Error(format!(
                "{} の端点移動後の長さが0になるため、変更できません。",
                line.get("name").and_then(Value::as_str).unwrap_or_default()
            ))
        }
    };
    let geometry = computed_line(
        line,
        shape,
        if endpoint_key == "start" {
            target_point_id.clone()
        } else {
            line.get("startPointId").cloned().unwrap_or(Value::Null)
        },
        if endpoint_key == "end" {
            target_point_id
        } else {
            line.get("endPointId").cloned().unwrap_or(Value::Null)
        },
    );
    geometry.map_or_else(
        || {
            EndpointMoveResult::Error(format!(
                "{} の端点移動後の長さが0になるため、変更できません。",
                line.get("name").and_then(Value::as_str).unwrap_or_default()
            ))
        },
        EndpointMoveResult::Geometry,
    )
}
