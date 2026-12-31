use serde_json::{json, Value};

use super::super::bezier_math::Point as BmPoint;
use super::super::offset_types::offset_line_endpoint_measurements_from_values;
use super::super::point_anchor::computed_point;
use super::super::split_line_evaluator::{
    best_sample_hit, refine_offset_sample_hit, split_offset_shape, SampleKind, SampleSegment,
};
use super::super::types::Point as ComputedPoint;
use super::primitives::{value_point, Point, EPSILON, TOLERANCE_MM};
use super::EndpointMoveResult;

fn to_bm_point(point: Point) -> BmPoint {
    BmPoint {
        x: point.x,
        y: point.y,
    }
}

fn segment_length(segment: &Value) -> f64 {
    segment.get("length").and_then(Value::as_f64).unwrap_or(0.0)
}

fn to_sample_segments(segments: &[Value]) -> Option<Vec<SampleSegment>> {
    segments
        .iter()
        .map(|segment| {
            Some(SampleSegment {
                length: segment.get("length").and_then(Value::as_f64)?,
                segment: segment.clone(),
                kind: match segment.get("kind").and_then(Value::as_str)? {
                    "line" => SampleKind::Line,
                    "bezier" => SampleKind::Bezier,
                    "arc" => SampleKind::Arc,
                    _ => return None,
                },
            })
        })
        .collect()
}

fn normalize_direction(start: Point, end: Point) -> Option<Point> {
    let dx = end.x - start.x;
    let dy = end.y - start.y;
    let length = dx.hypot(dy);
    if length > EPSILON {
        Some(Point {
            x: dx / length,
            y: dy / length,
        })
    } else {
        None
    }
}

fn arc_tangent_direction(angle_deg: f64, sweep_angle_deg: f64) -> Point {
    let angle_rad = angle_deg.to_radians();
    let sign = if sweep_angle_deg >= 0.0 { 1.0 } else { -1.0 };
    Point {
        x: -angle_rad.sin() * sign,
        y: angle_rad.cos() * sign,
    }
}

// Analytic forward tangent direction at a segment's start/end, used (unlike a
// chord-sampled approach) so extension checks and appended extension segments
// stay exact for bezier/arc offset sub-segments.
fn segment_start_forward(segment: &Value) -> Option<Point> {
    match segment.get("kind")?.as_str()? {
        "line" => {
            let start = segment.get("start").and_then(value_point)?;
            let end = segment.get("end").and_then(value_point)?;
            normalize_direction(start, end)
        }
        "bezier" => {
            let start = segment.get("start").and_then(value_point)?;
            let control1 = segment.get("control1").and_then(value_point)?;
            let control2 = segment.get("control2").and_then(value_point)?;
            let end = segment.get("end").and_then(value_point)?;
            normalize_direction(start, control1)
                .or_else(|| normalize_direction(start, control2))
                .or_else(|| normalize_direction(start, end))
        }
        "arc" => {
            let start_angle_deg = segment.get("startAngleDeg")?.as_f64()?;
            let sweep_angle_deg = segment.get("sweepAngleDeg")?.as_f64()?;
            Some(arc_tangent_direction(start_angle_deg, sweep_angle_deg))
        }
        _ => None,
    }
}

fn segment_end_forward(segment: &Value) -> Option<Point> {
    match segment.get("kind")?.as_str()? {
        "line" => {
            let start = segment.get("start").and_then(value_point)?;
            let end = segment.get("end").and_then(value_point)?;
            normalize_direction(start, end)
        }
        "bezier" => {
            let start = segment.get("start").and_then(value_point)?;
            let control1 = segment.get("control1").and_then(value_point)?;
            let control2 = segment.get("control2").and_then(value_point)?;
            let end = segment.get("end").and_then(value_point)?;
            normalize_direction(control2, end)
                .or_else(|| normalize_direction(control1, end))
                .or_else(|| normalize_direction(start, end))
        }
        "arc" => {
            let start_angle_deg = segment.get("startAngleDeg")?.as_f64()?;
            let sweep_angle_deg = segment.get("sweepAngleDeg")?.as_f64()?;
            Some(arc_tangent_direction(
                start_angle_deg + sweep_angle_deg,
                sweep_angle_deg,
            ))
        }
        _ => None,
    }
}

fn segment_endpoint(segment: &Value, key: &str) -> Option<Point> {
    segment.get(key).and_then(value_point)
}

fn endpoint_metadata(segments: &[Value]) -> (Value, Value, Value, Value) {
    let start = segments
        .first()
        .and_then(|segment| segment.get("start"))
        .cloned()
        .unwrap_or(Value::Null);
    let end = segments
        .last()
        .and_then(|segment| segment.get("end"))
        .cloned()
        .unwrap_or(Value::Null);
    let (_, _, start_tangent, end_tangent) =
        offset_line_endpoint_measurements_from_values(segments);
    (start, end, start_tangent, end_tangent)
}

struct MovedPath {
    segments: Vec<Value>,
    extension: bool,
}

impl MovedPath {
    fn geometry(self, kind: &str) -> Value {
        let segments = self.segments;
        let (start, end, start_tangent, end_tangent) = endpoint_metadata(&segments);
        let length = segments.iter().map(segment_length).sum::<f64>();
        json!({"kind":kind,"start":start,"end":end,"segments":segments,"closed":false,
            "length":length,"startTangentAngleDeg":start_tangent,"endTangentAngleDeg":end_tangent})
    }
}

fn document_geometry(line: &Value, endpoint: &str, mut moved: MovedPath) -> Option<Value> {
    let id = line["elementId"].as_str()?;
    let name = line["name"].as_str()?;
    let kind = line["kind"].as_str().unwrap_or("offsetLine");
    let start = endpoint == "start";
    let label = if start { "始点" } else { "終点" };
    let terminal = if start {
        moved.segments.first_mut()?
    } else {
        moved.segments.last_mut()?
    };
    let point = value_point(&terminal[endpoint])?;
    terminal[endpoint] = computed_point(
        format!("{id}:{endpoint}"),
        format!("{name}.{label}"),
        point.x,
        point.y,
    );
    if moved.extension {
        let key = if start { "end" } else { "start" };
        let anchor = value_point(&terminal[key])?;
        terminal[key] = computed_point(
            format!("{id}:extension:{endpoint}"),
            format!("{name}.延長{label}"),
            anchor.x,
            anchor.y,
        );
    }
    let mut geometry = moved.geometry(kind);
    geometry["elementId"] = json!(id);
    geometry["name"] = json!(name);
    match kind {
        "joinedPath" => {
            geometry["pathIds"] = line.get("pathIds").cloned().unwrap_or_else(|| json!([]));
            if let Some(extraction_stations) = line.get("extractionStations") {
                geometry["extractionStations"] = extraction_stations.clone();
            }
        }
        "offsetLine" => {
            geometry["baseLineIds"] = line
                .get("baseLineIds")
                .cloned()
                .unwrap_or_else(|| json!([]));
            // Endpoint edits change the path, not the authored offset
            // parameters. Preserve the same optional publication metadata
            // as the TypeScript analytic path reconstruction.
            for key in ["offsetDistance", "offsetSide"] {
                if let Some(value) = line.get(key) {
                    geometry[key] = value.clone();
                }
            }
        }
        _ => {
            geometry["baseLineIds"] = line
                .get("baseLineIds")
                .cloned()
                .unwrap_or_else(|| json!([]));
        }
    }
    Some(geometry)
}

enum MoveError {
    Closed,
    Direction,
    Zero,
    Split,
    OffTangent,
}

fn moved_path(
    line: &Value,
    endpoint_key: &str,
    target_point: Point,
) -> Result<MovedPath, MoveError> {
    if line["closed"].as_bool() == Some(true) {
        return Err(MoveError::Closed);
    }
    let segments = line["segments"]
        .as_array()
        .filter(|s| !s.is_empty())
        .ok_or(MoveError::Direction)?;
    let sample_segments = to_sample_segments(segments).ok_or(MoveError::Direction)?;
    let target_bm = to_bm_point(target_point);
    let (hit, _) = best_sample_hit(target_bm, &sample_segments);
    let start = endpoint_key == "start";
    if let Some(hit) = hit
        .and_then(|h| refine_offset_sample_hit(target_bm, segments, &h))
        .filter(|h| h.distance_from_line <= TOLERANCE_MM)
    {
        let i = hit.segment_index;
        if (start && i + 1 == segments.len() && hit.local_t >= 1. - EPSILON)
            || (!start && i == 0 && hit.local_t <= EPSILON)
        {
            return Err(MoveError::Zero);
        }
        let (left, right) = split_offset_shape(
            &segments[i],
            hit.local_t,
            hit.point,
            |_, p| json!({"x":p.x,"y":p.y}),
        )
        .ok_or(MoveError::Split)?;
        let mut out = if start {
            segments[i..].to_vec()
        } else {
            segments[..=i].to_vec()
        };
        let index = if start { 0 } else { i };
        out[index] = if start { right } else { left };
        // Legacy uses the refined hit even for a recomputed cubic split.
        out[index][endpoint_key] = json!({"x":hit.point.x,"y":hit.point.y});
        return Ok(MovedPath {
            segments: out,
            extension: false,
        });
    }
    let index = if start { 0 } else { segments.len() - 1 };
    let terminal = &segments[index];
    let forward = if start {
        segment_start_forward(terminal)
    } else {
        segment_end_forward(terminal)
    }
    .ok_or(MoveError::Direction)?;
    let anchor = segment_endpoint(terminal, endpoint_key).ok_or(MoveError::Direction)?;
    let tangent_distance =
        ((target_point.x - anchor.x) * forward.y - (target_point.y - anchor.y) * forward.x).abs();
    if tangent_distance > TOLERANCE_MM {
        return Err(MoveError::OffTangent);
    }
    let other = if start { "end" } else { "start" };
    let extension = terminal["kind"] != "line";
    let mut out = segments.to_vec();
    if extension {
        let mut line = json!({"kind":"line"});
        line[other] = json!({"x":anchor.x,"y":anchor.y});
        out.insert(if start { 0 } else { segments.len() }, line);
    }
    let updated = if start {
        out.first_mut()
    } else {
        out.last_mut()
    }
    .ok_or(MoveError::Direction)?;
    let opposite = segment_endpoint(updated, other).unwrap_or(anchor);
    updated[endpoint_key] = json!({"x":target_point.x,"y":target_point.y});
    updated["length"] = json!((target_point.x - opposite.x).hypot(target_point.y - opposite.y));
    Ok(MovedPath {
        segments: out,
        extension,
    })
}

pub(super) fn move_offset_endpoint(
    line: &Value,
    endpoint_key: &str,
    target: &ComputedPoint,
) -> EndpointMoveResult {
    let name = line["name"].as_str().unwrap_or_default();
    match moved_path(
        line,
        endpoint_key,
        Point {
            x: target.x,
            y: target.y,
        },
    )
    .and_then(|m| document_geometry(line, endpoint_key, m).ok_or(MoveError::Zero))
    {
        Ok(g) => EndpointMoveResult::Geometry(g),
        Err(e) => EndpointMoveResult::Error(match e {
            MoveError::Closed => format!("{name} は閉じた線のため、端点を変更できません。"),
            MoveError::Direction => {
                format!("{name} は端点方向を決められないため、変更できません。")
            }
            MoveError::Zero => format!("{name} の端点移動後の長さが0になるため、変更できません。"),
            MoveError::Split => format!("{name} の端点を変更できません。"),
            MoveError::OffTangent => format!(
                "{name} の{}は、指定点が線上または端点接線の延長上にないため移動できません。",
                if endpoint_key == "start" {
                    "始点"
                } else {
                    "終点"
                }
            ),
        }),
    }
}

#[cfg(any(test, target_arch = "wasm32"))]
pub(in crate::evaluation) fn move_retained_endpoint(
    line: &Value,
    endpoint: &str,
    target: BmPoint,
) -> Result<Value, String> {
    let segments = line["segments"]
        .as_array()
        .ok_or("Missing retained primitives")?;
    // Admission only. Never replace the stored lengths or the legacy refined hit.
    super::super::extract_path_interval::check_endpoint_stations(segments, target)?;
    let moved = moved_path(
        line,
        endpoint,
        Point {
            x: target.x,
            y: target.y,
        },
    )
    .map_err(|e| match e {
        MoveError::Closed => "Cannot move a closed path endpoint",
        MoveError::Direction => "Missing endpoint direction",
        MoveError::Zero => "Endpoint move would produce a zero-length path",
        MoveError::Split => "Cannot trim path",
        MoveError::OffTangent => "Target is off path and endpoint tangent",
    })?;
    Ok(moved.geometry(line["kind"].as_str().ok_or("Missing retained kind")?))
}
