//! SDK endpoint processing for a certified, open straight-sided path.
//! Unlike a joined path, consecutive equal vertices are valid. They occupy
//! one physical station, not multiple independent trim choices.
use super::super::geometry_value_kernels::StructuralPoint as Point;
use super::super::geometry_value_runtime::{identity_free_polyline_value, polyline_json};
use super::primitives::{EPSILON, TOLERANCE_MM};
use serde_json::Value;

fn read_point(value: &Value) -> Result<Point, String> {
    let p = Point {
        x: value["x"].as_f64().ok_or("Missing polyline coordinate")?,
        y: value["y"].as_f64().ok_or("Missing polyline coordinate")?,
    };
    if !p.x.is_finite() || !p.y.is_finite() {
        return Err("Invalid polyline coordinate".into());
    }
    Ok(p)
}

fn distance(a: Point, b: Point) -> f64 {
    (b.x - a.x).hypot(b.y - a.y)
}

fn moved_points(mut points: Vec<Point>, target: Point) -> Result<Vec<Point>, String> {
    // Work in traversal order with the moved endpoint at the end. A
    // vertex station is the last ordinal of its consecutive equal run;
    // interior stations retain the segment ordinal. Never compare large
    // cumulative lengths: rounding could merge distinct physical stations.
    let mut hit: Option<(usize, bool, Point)> = None;
    let mut terminal = None;
    for (i, pair) in points.windows(2).enumerate() {
        let [a, b] = [pair[0], pair[1]];
        let length = distance(a, b);
        if !length.is_finite() {
            return Err("Invalid polyline length".into());
        }
        if length <= EPSILON {
            // Tiny but nonidentical edges do not carry a reliable direction.
            if a != b {
                return Err("Degenerate polyline segment".into());
            }
            continue;
        }
        let (dx, dy) = ((b.x - a.x) / length, (b.y - a.y) / length);
        let (tx, ty) = (target.x - a.x, target.y - a.y);
        let projection = tx * dx + ty * dy;
        if projection >= -EPSILON
            && projection <= length + EPSILON
            && (tx * dy - ty * dx).abs() <= TOLERANCE_MM
        {
            let along = projection.clamp(0., length);
            let (mut index, vertex, point) = if along <= EPSILON {
                (i, true, a)
            } else if length - along <= EPSILON {
                (i + 1, true, b)
            } else {
                (
                    i,
                    false,
                    Point {
                        x: a.x + along * dx,
                        y: a.y + along * dy,
                    },
                )
            };
            if vertex {
                while index + 1 < points.len() && points[index + 1] == point {
                    index += 1;
                }
            }
            let candidate = (index, vertex, point);
            if hit.is_some_and(|old| old != candidate) {
                return Err("Ambiguous polyline target station".into());
            }
            hit = Some(candidate);
        }
        terminal = Some((i, dx, dy));
    }
    let (last, dx, dy) = terminal.ok_or("Cannot move an all-zero polyline")?;
    let anchor = *points.last().ok_or("Missing polyline endpoint")?;
    let (tx, ty) = (target.x - anchor.x, target.y - anchor.y);
    let forward = tx * dx + ty * dy;
    let outward =
        forward.is_finite() && forward > EPSILON && (tx * dy - ty * dx).abs() <= TOLERANCE_MM;
    if let Some((index, vertex, point)) = hit {
        if outward {
            return Err("Ambiguous polyline target station".into());
        }
        // Vertex hits retain the complete original equal-coordinate run;
        // interior hits append just the new point, never a zero-length edge.
        points.truncate(index + 1);
        if !vertex {
            points.push(point);
        }
        if points.iter().all(|p| *p == points[0]) {
            return Err("Endpoint move would produce a zero-length polyline".into());
        }
        return Ok(points);
    }
    if !outward {
        return Err("Target is off path or its outward endpoint tangent".into());
    }
    // Replace the terminal vertex and any adjacent equal copies together so
    // the extension itself remains one straight terminal segment.
    let extended = Point {
        x: anchor.x + forward * dx,
        y: anchor.y + forward * dy,
    };
    for p in &mut points[last + 1..] {
        *p = extended;
    }
    Ok(points)
}

pub(in crate::evaluation) fn move_polyline_endpoint(
    source: &Value,
    endpoint: &str,
    target: Point,
) -> Result<Value, String> {
    if source["closed"].as_bool() != Some(false) {
        return Err("Cannot move a closed polyline endpoint".into());
    }
    if !matches!(endpoint, "start" | "end") || !target.x.is_finite() || !target.y.is_finite() {
        return Err("Invalid polyline endpoint or target".into());
    }
    let segments = source["segments"]
        .as_array()
        .filter(|s| !s.is_empty())
        .ok_or("Missing polyline segments")?;
    let mut points = vec![read_point(&segments[0]["start"])?];
    for segment in segments {
        if read_point(&segment["start"])? != *points.last().unwrap() {
            return Err("Disconnected polyline".into());
        }
        points.push(read_point(&segment["end"])?);
    }
    if endpoint == "start" {
        points.reverse();
    }
    let mut points = moved_points(points, target)?;
    if endpoint == "start" {
        points.reverse();
    }
    let result = polyline_json(&points, false)
        .and_then(|value| identity_free_polyline_value(&value))
        .ok_or("Invalid moved polyline")?;
    if result["length"]
        .as_f64()
        .map_or(true, |n| !n.is_finite() || n <= EPSILON)
    {
        return Err("Endpoint move would produce a zero-length polyline".into());
    }
    Ok(result)
}
