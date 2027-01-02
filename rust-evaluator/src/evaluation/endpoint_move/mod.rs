use serde_json::Value;

use super::types::Point as ComputedPoint;

mod arc;
mod bezier;
#[cfg(any(test, target_arch = "wasm32"))]
pub(super) use bezier::move_bezier_shape;
mod line;
mod offset;
#[cfg(any(test, target_arch = "wasm32"))]
pub(super) use offset::move_retained_endpoint;
mod primitives;
#[cfg(any(test, target_arch = "wasm32"))]
mod polyline;
#[cfg(any(test, target_arch = "wasm32"))]
pub(super) use polyline::move_polyline_endpoint;

pub(crate) enum EndpointMoveResult {
    Geometry(Value),
    Error(String),
}

pub(crate) fn is_supported_line_geometry(geometry: &Value) -> bool {
    matches!(
        geometry.get("kind").and_then(Value::as_str),
        Some("line" | "arcLine" | "bezierCurve" | "offsetLine" | "joinedPath")
    )
}

pub(crate) fn move_endpoint(
    geometry: &Value,
    endpoint_key: &str,
    target: &ComputedPoint,
    target_point_id: Value,
) -> EndpointMoveResult {
    match geometry.get("kind").and_then(Value::as_str) {
        Some("line") => line::move_line_endpoint(geometry, endpoint_key, target, target_point_id),
        Some("arcLine") => arc::move_arc_endpoint(geometry, endpoint_key, target),
        Some("bezierCurve") => {
            bezier::move_bezier_endpoint(geometry, endpoint_key, target, target_point_id)
        }
        Some("offsetLine") => offset::move_offset_endpoint(geometry, endpoint_key, target),
        Some("joinedPath") => offset::move_offset_endpoint(geometry, endpoint_key, target),
        _ => EndpointMoveResult::Error("端点を変更できません。".to_owned()),
    }
}

// Narrow identity-free entry for the existing line/arc endpoint behavior.
// Other geometry kinds require their own retained source/handle authority.
#[cfg(any(test, target_arch = "wasm32"))]
pub(super) enum SimpleEndpointShape {
    Line(super::geometry_value_kernels::StructuralSegment),
    Arc(super::geometry_value_kernels::StructuralArcLine),
}

#[cfg(any(test, target_arch = "wasm32"))]
pub(super) fn move_simple_endpoint(
    geometry: &Value,
    endpoint_key: &str,
    target: super::geometry_value_kernels::StructuralPoint,
) -> Result<SimpleEndpointShape, String> {
    use primitives::{value_point, Point};
    let point = |key| {
        geometry
            .get(key)
            .and_then(value_point)
            .ok_or_else(|| "Missing endpoint geometry".to_owned())
    };
    let number = |key| {
        geometry
            .get(key)
            .and_then(Value::as_f64)
            .ok_or_else(|| "Missing arc geometry".to_owned())
    };
    let target = Point {
        x: target.x,
        y: target.y,
    };
    if !matches!(endpoint_key, "start" | "end") {
        return Err("Invalid endpoint".into());
    }
    match geometry.get("kind").and_then(Value::as_str) {
        Some("line") => {
            let shape =
                line::moved_line_shape(point("start")?, point("end")?, endpoint_key, target)
                    .map_err(|error| {
                        match error {
                            line::LineEndpointError::OffLine => {
                                "Target is not on the line or its extension"
                            }
                            line::LineEndpointError::ZeroLength => {
                                "Endpoint move would produce a zero-length line"
                            }
                        }
                        .to_owned()
                    })?;
            Ok(SimpleEndpointShape::Line(shape))
        }
        Some("arcLine") => {
            let arc = arc::moved_arc_shape(
                point("center")?,
                number("radius")?,
                number("startAngleDeg")?,
                number("endAngleDeg")?,
                number("sweepAngleDeg")?,
                endpoint_key,
                target,
            )
            .map_err(|error| {
                match error {
                    arc::ArcEndpointError::ZeroRadius => "Cannot move endpoint of zero-radius arc",
                    arc::ArcEndpointError::OffCircle => "Target is not on the arc circle",
                    arc::ArcEndpointError::ZeroSweep => {
                        "Endpoint move would produce a zero-length arc"
                    }
                }
                .to_owned()
            })?;
            Ok(SimpleEndpointShape::Arc(arc))
        }
        _ => Err("Endpoint move requires a supported line or arc".into()),
    }
}
