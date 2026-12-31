//! Directed interval extraction on the captured evaluated prefix. No source mutation.
use serde_json::{json, Value};

use super::bezier_math::{
    cubic_derivative, cubic_point, distance, interpolate, solve_real_quadratic, value_point, Point,
};
use super::bezier_path::approximate_segment_length;
use super::offset_types::offset_line_endpoint_measurements_from_values;
use super::path_reverse_geometry::reverse_line_like_geometry;
use super::point_anchor::computed_point;
use super::split_line_evaluator::split_offset_segment;

use super::tangent_exact_predicates::{
    certify_cubic_tangent_interior, cubic_has_second_endpoint_hit, directed_collinearity,
    exact_radial_distance, first_exact_cubic_derivative, inside_signed_sweep, same_analytic_angle,
    CubicInteriorProof,
};

const EPS: f64 = 1e-9;
const TOLERANCE_MM: f64 = 0.001;

pub(crate) enum ExtractBoundary {
    Start,
    End,
    Point(Point),
}
#[derive(Debug, PartialEq)]
pub(crate) struct ExtractError {
    pub(crate) code: &'static str,
    pub(crate) boundary: Option<&'static str>,
}
#[derive(Debug)]
pub(crate) struct ExtractInterval {
    pub(crate) geometry: Value,
    pub(crate) left: (usize, f64),
    pub(crate) right: (usize, f64),
}
fn error(code: &'static str) -> ExtractError {
    ExtractError {
        code,
        boundary: None,
    }
}
fn field(v: &Value, key: &str) -> Option<f64> {
    v.get(key)?.as_f64().filter(|n| n.is_finite())
}
fn point_field(v: &Value, key: &str) -> Option<Point> {
    let p = value_point(v.get(key)?)?;
    (p.x.is_finite() && p.y.is_finite()).then_some(p)
}
fn point_value(p: Point) -> Value {
    computed_point(String::new(), String::new(), p.x, p.y)
}

fn cubic_roots([a, b, c, d]: [f64; 4], [r0, r1, r2, r3]: [f64; 4], exact_end: bool) -> Vec<f64> {
    let value = |t: f64| {
        if !exact_end {
            return ((a * t + b) * t + c) * t + d;
        }
        // Use the original control residuals near a known terminal root;
        // the expanded polynomial can cancel and invent a sign change.
        let lerp = |left: f64, right: f64| (1.0 - t) * left + t * right;
        let (a0, a1, a2) = (lerp(r0, r1), lerp(r1, r2), lerp(r2, r3));
        lerp(lerp(a0, a1), lerp(a1, a2))
    };
    let mut cuts = vec![0.0, 1.0];
    cuts.extend(
        solve_real_quadratic(3.0 * a, 2.0 * b, c)
            .into_iter()
            .filter(|t| *t > 0.0 && *t < 1.0),
    );
    cuts.sort_by(f64::total_cmp);
    let mut roots: Vec<f64> = cuts
        .iter()
        .copied()
        .filter(|t| value(*t).abs() <= 1e-10)
        .collect();
    for window in cuts.windows(2) {
        let (mut lo, mut hi) = (window[0], window[1]);
        if value(lo) * value(hi) >= 0.0 {
            continue;
        }
        for _ in 0..64 {
            let mid = (lo + hi) / 2.0;
            if value(lo) * value(mid) <= 0.0 {
                hi = mid;
            } else {
                lo = mid;
            }
        }
        roots.push((lo + hi) / 2.0);
    }
    if exact_end {
        for root in &mut roots {
            if 1.0 - *root <= EPS {
                *root = 1.0;
            }
        }
    }
    roots.sort_by(f64::total_cmp);
    roots.dedup_by(|a, b| (*a - *b).abs() <= EPS);
    roots
}
fn point_at(s: &Value, t: f64) -> Option<Point> {
    match s.get("kind")?.as_str()? {
        "line" => Some(interpolate(
            point_field(s, "start")?,
            point_field(s, "end")?,
            t,
        )),
        "bezier" => cubic_point(s, t),
        "arc" => {
            let c = point_field(s, "center")?;
            let angle = (field(s, "startAngleDeg")? + field(s, "sweepAngleDeg")? * t).to_radians();
            let radius = field(s, "radius")?;
            Some(Point {
                x: c.x + radius * angle.cos(),
                y: c.y + radius * angle.sin(),
            })
        }
        _ => None,
    }
}
fn segment_stations(s: &Value, p: Point) -> Option<Vec<f64>> {
    if !p.x.is_finite() || !p.y.is_finite() {
        return Some(vec![]);
    }
    let start = point_field(s, "start")?;
    let end = point_field(s, "end")?;
    match s.get("kind")?.as_str()? {
        "line" => {
            let (dx, dy) = (end.x - start.x, end.y - start.y);
            let t = ((p.x - start.x) * dx + (p.y - start.y) * dy) / (dx * dx + dy * dy);
            Some(
                if (-EPS..=1.0 + EPS).contains(&t)
                    && distance(interpolate(start, end, t), p) <= TOLERANCE_MM
                {
                    vec![t.clamp(0.0, 1.0)]
                } else {
                    vec![]
                },
            )
        }
        "arc" => {
            let center = point_field(s, "center")?;
            if (distance(center, p) - field(s, "radius")?).abs() > TOLERANCE_MM {
                return Some(vec![]);
            }
            let angle = (p.y - center.y).atan2(p.x - center.x).to_degrees();
            let start_angle = field(s, "startAngleDeg")?;
            let sweep = field(s, "sweepAngleDeg")?;
            let normalize = |n: f64| ((n % 360.0) + 360.0) % 360.0;
            let first = if distance(start, p) <= EPS {
                0.0
            } else if sweep > 0.0 {
                normalize(angle - start_angle)
            } else {
                normalize(start_angle - angle)
            };
            let mut hits: Vec<f64> = [first, first + 360.0, first + 720.0]
                .into_iter()
                .map(|v| v / sweep.abs())
                .filter(|t| (-EPS..=1.0 + EPS).contains(t))
                .collect();
            if distance(end, p) <= EPS {
                hits.push(1.0);
            }
            hits.sort_by(f64::total_cmp);
            hits.dedup_by(|a, b| (*a - *b).abs() <= EPS);
            Some(hits.into_iter().map(|t| t.clamp(0.0, 1.0)).collect())
        }
        "bezier" => {
            let c1 = point_field(s, "control1")?;
            let c2 = point_field(s, "control2")?;
            let coefficients = |s: f64, c1: f64, c2: f64, e: f64, p: f64| {
                [
                    -s + 3.0 * c1 - 3.0 * c2 + e,
                    3.0 * s - 6.0 * c1 + 3.0 * c2,
                    -3.0 * s + 3.0 * c1,
                    s - p,
                ]
            };
            let x = coefficients(start.x, c1.x, c2.x, end.x, p.x);
            let y = coefficients(start.y, c1.y, c2.y, end.y, p.y);
            let magnitude = |c: [f64; 4]| c[..3].iter().map(|n| n.abs()).fold(0.0, f64::max);
            let (c, residuals) = if magnitude(x) >= magnitude(y) {
                (x, [start.x - p.x, c1.x - p.x, c2.x - p.x, end.x - p.x])
            } else {
                (y, [start.y - p.y, c1.y - p.y, c2.y - p.y, end.y - p.y])
            };
            // Matching only the chosen coordinate does not identify the endpoint.
            let exact_end = end.x == p.x && end.y == p.y;
            Some(
                cubic_roots(c, residuals, exact_end)
                    .into_iter()
                    .filter(|t| cubic_point(s, *t).is_some_and(|q| distance(q, p) <= TOLERANCE_MM))
                    .collect(),
            )
        }
        _ => None,
    }
}
fn source_segments(source: &Value) -> Option<Vec<Value>> {
    let kind = source.get("kind")?.as_str()?;
    let values = match kind {
        "line" => vec![source.clone()],
        "arcLine" => {
            let mut s = source.clone();
            s["kind"] = json!("arc");
            vec![s]
        }
        "bezierCurve" | "polyline" | "offsetLine" | "joinedPath" => {
            source.get("segments")?.as_array()?.clone()
        }
        _ => return None,
    };
    values
        .into_iter()
        .map(|raw| {
            let mut s = json!({
                "kind": if kind == "bezierCurve" { "bezier" } else if kind == "polyline" { "line" } else { raw.get("kind")?.as_str()? },
                "start": raw.get("start")?, "end": raw.get("end")?
            });
            match s["kind"].as_str()? {
                "bezier" => { s["control1"] = raw.get("control1")?.clone(); s["control2"] = raw.get("control2")?.clone(); },
                "arc" => { for key in ["center", "radius", "startAngleDeg", "sweepAngleDeg"] { s[key] = raw.get(key)?.clone(); } },
                _ => {}
            }
            let start = point_field(&s, "start")?;
            let end = point_field(&s, "end")?;
            s["start"] = if s["start"].get("elementId").is_some() {
                s["start"].clone()
            } else {
                point_value(start)
            };
            s["end"] = if s["end"].get("elementId").is_some() {
                s["end"].clone()
            } else {
                point_value(end)
            };
            if kind == "bezierCurve" {
                s["kind"] = json!("bezier");
            }
            let length = match s.get("kind")?.as_str()? {
                "line" => distance(start, end),
                "bezier" => {
                    point_field(&s, "control1")?;
                    point_field(&s, "control2")?;
                    approximate_segment_length(&s, 32)?
                }
                "arc" => {
                    let center = point_field(&s, "center")?;
                    s["center"] = if s["center"].get("elementId").is_some() {
                        s["center"].clone()
                    } else {
                        point_value(center)
                    };
                    if field(&s, "radius")? <= EPS || field(&s, "sweepAngleDeg")?.abs() <= EPS {
                        return None;
                    }
                    let angle = field(&s, "startAngleDeg")?;
                    let end_angle = angle + field(&s, "sweepAngleDeg")?;
                    if !end_angle.is_finite() || end_angle == angle {
                        return None;
                    }
                    field(&s, "radius")? * field(&s, "sweepAngleDeg")?.to_radians().abs()
                }
                _ => return None,
            };
            if !length.is_finite() || length <= EPS {
                return None;
            }
            s["length"] = json!(length);
            Some(s)
        })
        .collect()
}

fn validated_segments(source: &Value) -> Result<Vec<Value>, ExtractError> {
    let invalid = || error("invalid-source");
    let segments = source_segments(source).ok_or_else(invalid)?;
    if segments.is_empty() {
        return Err(invalid());
    }
    check_connectivity(&segments)?;
    Ok(segments)
}

fn check_connectivity(segments: &[Value]) -> Result<(), ExtractError> {
    let invalid = || error("invalid-source");
    for pair in segments.windows(2) {
        if distance(
            point_field(&pair[0], "end").ok_or_else(invalid)?,
            point_field(&pair[1], "start").ok_or_else(invalid)?,
        ) > TOLERANCE_MM
        {
            return Err(invalid());
        }
    }
    Ok(())
}

#[cfg(any(test, target_arch = "wasm32"))]
pub(super) fn check_endpoint_stations(segments: &[Value], target: Point) -> Result<(), String> {
    check_connectivity(segments).map_err(|e| e.code.to_owned())?;
    // Zero hits can still be a valid tangent extension.
    if stations_for(segments, target, false)
        .map_err(|e| e.code.to_owned())?
        .len()
        > 1
    {
        return Err("ambiguous-station".into());
    }
    Ok(())
}

fn stations_for(segments: &[Value], p: Point, closed: bool) -> Result<Vec<f64>, ExtractError> {
    let mut hits = vec![];
    for (i, s) in segments.iter().enumerate() {
        hits.extend(
            segment_stations(s, p)
                .ok_or_else(|| error("invalid-source"))?
                .into_iter()
                .map(|t| {
                    let station = i as f64 + t;
                    if closed && (station - segments.len() as f64).abs() <= EPS {
                        0.0
                    } else {
                        station
                    }
                }),
        );
    }
    hits.sort_by(f64::total_cmp);
    hits.dedup_by(|a, b| (*a - *b).abs() <= EPS);
    Ok(hits)
}

fn interval_segments(segments: &[Value], lo: f64, hi: f64) -> Result<Vec<Value>, ExtractError> {
    let invalid = || error("invalid-source");
    let mut selected = vec![];
    for (i, s) in segments.iter().enumerate() {
        let from = (lo - i as f64).max(0.0);
        let to = (hi - i as f64).min(1.0);
        if to - from <= EPS {
            continue;
        }
        let mut cut = s.clone();
        if to < 1.0 {
            cut = split_offset_segment(&cut, to, point_at(s, to).ok_or_else(invalid)?)
                .ok_or_else(invalid)?
                .0;
        }
        if from > 0.0 {
            cut = split_offset_segment(&cut, from / to, point_at(s, from).ok_or_else(invalid)?)
                .ok_or_else(invalid)?
                .1;
        }
        selected.push(cut);
    }
    Ok(selected)
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum TangentAt {
    Start,
    End,
    Interior,
}
struct TangentHit {
    index: usize,
    at: TangentAt,
    radial: Option<f64>,
    parameter: Option<f64>,
}

fn same_tangent_point(a: Point, b: Point) -> bool {
    a.x == b.x && a.y == b.y
}
fn vector_axis(x: f64, y: f64) -> Option<f64> {
    if y == 0.0 && x != 0.0 {
        Some(if x > 0.0 { 0.0 } else { 180.0 })
    } else if x == 0.0 && y != 0.0 {
        Some(if y > 0.0 { 90.0 } else { 270.0 })
    } else {
        None
    }
}

enum TangentDirection {
    Vector {
        is_cubic: bool,
        from: Point,
        to: Point,
        degrees: f64,
        axis: Option<f64>,
    },
    Arc {
        start: f64,
        sweep: f64,
        offset: f64,
        degrees: f64,
        axis: Option<f64>,
    },
}
impl TangentDirection {
    fn degrees(&self) -> f64 {
        match self {
            Self::Vector { degrees, .. } | Self::Arc { degrees, .. } => *degrees,
        }
    }
}
fn tangent_direction(
    s: &Value,
    h: &TangentHit,
    proved_open_joint: bool,
) -> Result<TangentDirection, ExtractError> {
    let invalid = || error("invalid-source");
    let kind = s["kind"].as_str().ok_or_else(invalid)?;
    let start = point_field(s, "start").ok_or_else(invalid)?;
    let end = point_field(s, "end").ok_or_else(invalid)?;
    if kind == "arc" {
        let angle = h
            .radial
            .unwrap_or(field(s, "startAngleDeg").ok_or_else(invalid)?);
        let full = field(s, "sweepAngleDeg").ok_or_else(invalid)?;
        let sweep = if h.at == TangentAt::End { full } else { 0.0 };
        let offset = if full > 0.0 { 90.0 } else { -90.0 };
        let axis = [0.0, 90.0, 180.0, 270.0]
            .into_iter()
            .find(|d| same_analytic_angle(angle, sweep, offset, *d, 0.0, 0.0) == Some(true));
        return Ok(TangentDirection::Arc {
            start: angle,
            sweep,
            offset,
            degrees: (angle % 360.0 + sweep) % 360.0 + offset,
            axis,
        });
    }
    let is_cubic = kind == "bezier";
    let (from, to, rounding) = if is_cubic {
        let c1 = point_field(s, "control1").ok_or_else(invalid)?;
        let c2 = point_field(s, "control2").ok_or_else(invalid)?;
        let scale = [(start, c1), (c1, c2), (c2, end)]
            .into_iter()
            .map(|(a, b)| (b.x - a.x).abs().max((b.y - a.y).abs()))
            .fold(0.0, f64::max);
        let at_start = h.at == TangentAt::Start;
        let (mut a, mut b) = if at_start { (start, c1) } else { (c2, end) };
        if proved_open_joint && h.parameter.is_none() && same_tangent_point(a, b) {
            // The first distinct control away from the endpoint determines
            // the one-sided direction. Preserve the forward vector at either end.
            if at_start {
                b = if same_tangent_point(c2, start) {
                    end
                } else {
                    c2
                };
            } else if h.at == TangentAt::End {
                a = if same_tangent_point(c1, end) {
                    start
                } else {
                    c1
                };
            }
        }
        (a, b, 32.0 * f64::EPSILON * scale)
    } else {
        (start, end, 0.0)
    };
    let (x, y) = if let Some(t) = h.parameter {
        let velocity = cubic_derivative(s, t).ok_or_else(invalid)?;
        (velocity.x, velocity.y)
    } else {
        (to.x - from.x, to.y - from.y)
    };
    if !x.is_finite() || !y.is_finite() {
        return Err(invalid());
    }
    if is_cubic
        && (if h.parameter.is_some() {
            x.abs().max(y.abs()) <= rounding
        } else {
            same_tangent_point(from, to)
        })
    {
        return Err(error("unsupported-stationary"));
    }
    Ok(TangentDirection::Vector {
        is_cubic,
        from,
        to,
        degrees: y.atan2(x).to_degrees(),
        axis: vector_axis(x, y),
    })
}

fn same_tangent_direction(a: &TangentDirection, b: &TangentDirection) -> Option<bool> {
    use TangentDirection::{Arc, Vector};
    match (a, b) {
        (
            Arc {
                start: a,
                sweep: da,
                offset: oa,
                ..
            },
            Arc {
                start: b,
                sweep: db,
                offset: ob,
                ..
            },
        ) => same_analytic_angle(*a, *da, *oa, *b, *db, *ob),
        (
            Vector {
                is_cubic: ac,
                from: a0,
                to: a1,
                axis: ax,
                ..
            },
            Vector {
                is_cubic: bc,
                from: b0,
                to: b1,
                axis: bx,
                ..
            },
        ) => {
            let same = directed_collinearity(*a0, *a1, *b0, *b1)?;
            if same && *ac && *bc && (ax.is_none() || bx.is_none()) {
                None
            } else {
                Some(same)
            }
        }
        (
            Arc {
                start,
                sweep,
                offset,
                axis,
                ..
            },
            Vector { axis: vector, .. },
        )
        | (
            Vector { axis: vector, .. },
            Arc {
                start,
                sweep,
                offset,
                axis,
                ..
            },
        ) => match vector {
            Some(v) => same_analytic_angle(*start, *sweep, *offset, *v, 0.0, 0.0),
            None => axis.map(|_| false),
        },
    }
}

fn cubic_parameter_proposals(stations: &[f64]) -> Vec<f64> {
    let mut candidates = stations.to_vec();
    for &t in stations {
        for bits in 1..=16 {
            let denominator = (1_u32 << bits) as f64;
            let dyadic = (t * denominator).round() / denominator;
            if (t - dyadic).abs() <= EPS && !candidates.contains(&dyadic) {
                candidates.push(dyadic);
            }
        }
    }
    candidates
}

fn tangent_on_joined_segments(
    source: &Value,
    segments: &[Value],
    p: Point,
) -> Result<f64, ExtractError> {
    let invalid = || error("invalid-source");
    let closed = source["closed"].as_bool() == Some(true);
    let all_lines = segments.iter().all(|s| s["kind"] == "line");
    let all_arcs = segments.iter().all(|s| s["kind"] == "arc");
    let has_cubic = segments.iter().any(|s| s["kind"] == "bezier");
    let line_cubic =
        segments.len() == 2 && has_cubic && segments.iter().any(|s| s["kind"] == "line");
    let first = point_field(&segments[0], "start").ok_or_else(invalid)?;
    let last = point_field(segments.last().ok_or_else(invalid)?, "end").ok_or_else(invalid)?;
    if !(source["kind"] == "joinedPath" || source["kind"] == "polyline" && all_lines)
        || closed != same_tangent_point(first, last)
        || !(all_lines || segments.len() == 2 && (!closed || all_arcs))
        || closed && !same_tangent_point(first, p)
    {
        return Err(error("unsupported-segments"));
    }
    for (index, s) in segments.iter().enumerate() {
        if index > 0
            && !same_tangent_point(
                point_field(&segments[index - 1], "end").ok_or_else(invalid)?,
                point_field(s, "start").ok_or_else(invalid)?,
            )
            || s["kind"] == "arc" && field(s, "sweepAngleDeg").ok_or_else(invalid)?.abs() >= 360.0
        {
            return Err(error("unsupported-segments"));
        }
    }
    let mut hits = Vec::<TangentHit>::new();
    let mut uncertain = false;
    let mut nearby_straight_station = false;
    for (index, s) in segments.iter().enumerate() {
        let start = point_field(s, "start").ok_or_else(invalid)?;
        let end = point_field(s, "end").ok_or_else(invalid)?;
        let kind = s["kind"].as_str().ok_or_else(invalid)?;
        let at_start = same_tangent_point(p, start);
        let at_end = same_tangent_point(p, end);
        if at_start || at_end {
            if at_start && at_end {
                return Err(error("ambiguous-station"));
            }
            if kind == "bezier" {
                let c1 = point_field(s, "control1").ok_or_else(invalid)?;
                let c2 = point_field(s, "control2").ok_or_else(invalid)?;
                match cubic_has_second_endpoint_hit(at_start, start, c1, c2, end) {
                    Some(true) => return Err(error("ambiguous-station")),
                    Some(false) => (),
                    None => uncertain = true,
                }
            }
            hits.push(TangentHit {
                index,
                at: if at_start {
                    TangentAt::Start
                } else {
                    TangentAt::End
                },
                radial: None,
                parameter: None,
            });
            continue;
        }
        let mut membership_unproved = false;
        if kind == "line" {
            let inside = p.x > start.x.min(end.x) && p.x < start.x.max(end.x)
                || p.y > start.y.min(end.y) && p.y < start.y.max(end.y);
            if inside {
                match directed_collinearity(start, p, start, end) {
                    Some(true) => {
                        hits.push(TangentHit {
                            index,
                            at: TangentAt::Interior,
                            radial: None,
                            parameter: None,
                        });
                        continue;
                    }
                    Some(false) => (),
                    None => {
                        uncertain = true;
                        membership_unproved = true;
                    }
                }
            }
        } else if kind == "arc" {
            let center = point_field(s, "center").ok_or_else(invalid)?;
            let radius = field(s, "radius").ok_or_else(invalid)?;
            // Transport the exact endpoint angle only on the same analytic
            // circle; this does not grant new interior positives.
            if all_arcs {
                let other = &segments[if index == 0 { 1 } else { 0 }];
                let other_center = point_field(other, "center").ok_or_else(invalid)?;
                if same_tangent_point(center, other_center)
                    && radius == field(other, "radius").ok_or_else(invalid)?
                {
                    let at_other_start =
                        same_tangent_point(p, point_field(other, "start").ok_or_else(invalid)?);
                    let at_other_end =
                        same_tangent_point(p, point_field(other, "end").ok_or_else(invalid)?);
                    if at_other_start || at_other_end {
                        let offset = if at_other_start {
                            0.0
                        } else {
                            field(other, "sweepAngleDeg").ok_or_else(invalid)?
                        };
                        match inside_signed_sweep(
                            field(other, "startAngleDeg").ok_or_else(invalid)?,
                            field(s, "startAngleDeg").ok_or_else(invalid)?,
                            field(s, "sweepAngleDeg").ok_or_else(invalid)?,
                            offset,
                        ) {
                            Some(true) => return Err(error("ambiguous-station")),
                            Some(false) => (),
                            None => uncertain = true,
                        }
                    }
                }
            }
            if let Some(radial) = vector_axis(p.x - center.x, p.y - center.y) {
                let x_axis = radial == 0.0 || radial == 180.0;
                match exact_radial_distance(
                    if x_axis { p.x } else { p.y },
                    if x_axis { center.x } else { center.y },
                    radius,
                ) {
                    Some(true) => match inside_signed_sweep(
                        radial,
                        field(s, "startAngleDeg").ok_or_else(invalid)?,
                        field(s, "sweepAngleDeg").ok_or_else(invalid)?,
                        0.0,
                    ) {
                        Some(true) => {
                            hits.push(TangentHit {
                                index,
                                at: TangentAt::Interior,
                                radial: Some(radial),
                                parameter: None,
                            });
                            continue;
                        }
                        Some(false) => (),
                        None => uncertain = true,
                    },
                    Some(false) => (),
                    None => uncertain = true,
                }
            }
        }
        let stations = segment_stations(s, p).ok_or_else(invalid)?;
        if kind == "bezier" && line_cubic {
            let c1 = point_field(s, "control1").ok_or_else(invalid)?;
            let c2 = point_field(s, "control2").ok_or_else(invalid)?;
            let mut parameter = None;
            for t in cubic_parameter_proposals(&stations) {
                match certify_cubic_tangent_interior(start, c1, c2, end, p, t) {
                    Some(CubicInteriorProof::Repeat) => return Err(error("ambiguous-station")),
                    Some(CubicInteriorProof::Unique) => {
                        parameter = Some(t);
                        break;
                    }
                    _ => (),
                }
            }
            if parameter.is_some() {
                hits.push(TangentHit {
                    index,
                    at: TangentAt::Interior,
                    radial: None,
                    parameter,
                });
                continue;
            }
        }
        if stations.iter().any(|&t| {
            kind != "arc"
                || (if t == 0.0 {
                    Some(start)
                } else if t == 1.0 {
                    Some(end)
                } else {
                    point_at(s, t)
                })
                .is_some_and(|q| distance(q, p) <= TOLERANCE_MM)
        }) {
            uncertain = true;
            if all_lines && !membership_unproved {
                nearby_straight_station = true;
            }
        }
    }
    if hits.len() > 2 {
        return Err(error("ambiguous-station"));
    }
    let a = hits.first();
    let b = hits.get(1);
    if let (Some(a), Some(b)) = (a, b) {
        if !(a.at == TangentAt::End && b.at == TangentAt::Start && a.index + 1 == b.index
            || closed
                && a.index == 0
                && a.at == TangentAt::Start
                && b.index == segments.len() - 1
                && b.at == TangentAt::End)
        {
            return Err(error("ambiguous-station"));
        }
    }
    if !closed && a.is_some_and(|hit| hit.at == TangentAt::Interior) && nearby_straight_station {
        return Err(error("ambiguous-station"));
    }
    if uncertain {
        return Err(error("unsupported-membership"));
    }
    let a = a.ok_or_else(|| error("off-source"))?;
    if has_cubic && b.is_none() && a.parameter.is_none()
        || a.at == TangentAt::Interior
            && !all_lines
            && a.parameter.is_none()
            && (segments[a.index]["kind"] != "arc" || all_arcs || has_cubic)
    {
        return Err(error("unsupported-segments"));
    }
    let proved_open_joint = !closed && segments.len() == 2 && b.is_some();
    let first_segment = &segments[a.index];
    let first = tangent_direction(first_segment, a, proved_open_joint)?;
    if let Some(b) = b {
        let second_segment = &segments[b.index];
        let second = tangent_direction(second_segment, b, proved_open_joint)?;
        let same = if first_segment["kind"] == "arc" && second_segment["kind"] == "arc" {
            let center = point_field(first_segment, "center").ok_or_else(invalid)?;
            let other_center = point_field(second_segment, "center").ok_or_else(invalid)?;
            if same_tangent_point(center, other_center)
                && field(first_segment, "radius").ok_or_else(invalid)?
                    == field(second_segment, "radius").ok_or_else(invalid)?
            {
                // The proven shared endpoint has one radial on this circle.
                // The sweep sign orients it without comparing rounded angles.
                let (x, y) = (p.x - center.x, p.y - center.y);
                if x.is_finite() && y.is_finite() && (x != 0.0 || y != 0.0) {
                    Some(
                        (field(first_segment, "sweepAngleDeg").ok_or_else(invalid)? > 0.0)
                            == (field(second_segment, "sweepAngleDeg").ok_or_else(invalid)? > 0.0),
                    )
                } else {
                    None
                }
            } else {
                same_tangent_direction(&first, &second)
            }
        } else {
            same_tangent_direction(&first, &second)
        };
        match same {
            Some(true) => (),
            Some(false) => return Err(error("ambiguous-direction")),
            None => return Err(error("unsupported-membership")),
        }
    }
    let degrees = first.degrees();
    if !degrees.is_finite() {
        return Err(invalid());
    }
    let angle = degrees.rem_euclid(360.0);
    Ok(if angle >= 360.0 || angle == 0.0 {
        0.0
    } else {
        angle
    })
}

/// Do not change ordinary nonzero derivative behavior. This fallback is
/// used only after the original route has rejected a stationary derivative.
fn stationary_cubic_tangent(s: &Value, p: Point, stations: &[f64]) -> Result<f64, ExtractError> {
    let invalid = || error("invalid-source");
    let start = point_field(s, "start").ok_or_else(invalid)?;
    let end = point_field(s, "end").ok_or_else(invalid)?;
    let c1 = point_field(s, "control1").ok_or_else(invalid)?;
    let c2 = point_field(s, "control2").ok_or_else(invalid)?;
    let unsupported = || error("unsupported-stationary");
    for t in cubic_parameter_proposals(stations) {
        if t == 0.0 || t == 1.0 {
            if !same_tangent_point(p, if t == 0.0 { start } else { end }) {
                continue;
            }
            if cubic_has_second_endpoint_hit(t == 0.0, start, c1, c2, end)
                .ok_or_else(unsupported)?
            {
                return Err(error("ambiguous-station"));
            }
        } else {
            match certify_cubic_tangent_interior(start, c1, c2, end, p, t) {
                Some(CubicInteriorProof::Repeat) => return Err(error("ambiguous-station")),
                Some(CubicInteriorProof::Unique) => (),
                _ => continue,
            }
        }
        let (order, d) =
            first_exact_cubic_derivative(start, c1, c2, end, t).ok_or_else(unsupported)?;
        if order == 1 {
            return Err(unsupported());
        }
        let even = order % 2 == 0;
        if t != 0.0 && t != 1.0 && even {
            return Err(error("ambiguous-direction"));
        }
        let sign = if t == 1.0 && even { -1.0 } else { 1.0 };
        let angle = (sign * d.y)
            .atan2(sign * d.x)
            .to_degrees()
            .rem_euclid(360.0);
        return Ok(if angle >= 360.0 || angle == 0.0 {
            0.0
        } else {
            angle
        });
    }
    Err(unsupported())
}

/// Read the forward tangent on the exact evaluated path. Keep the original
/// single-segment membership separate from the joined-path station proof.
pub(crate) fn tangent_angle(source: &Value, point: Point) -> Result<f64, ExtractError> {
    let invalid = || error("invalid-source");
    if !point.x.is_finite() || !point.y.is_finite() {
        return Err(invalid());
    }
    let segments = validated_segments(source)?;
    let [segment] = segments.as_slice() else {
        return tangent_on_joined_segments(source, &segments, point);
    };
    let kind = segment
        .get("kind")
        .and_then(Value::as_str)
        .ok_or_else(invalid)?;
    if kind == "arc" {
        let center = point_field(segment, "center").ok_or_else(invalid)?;
        if point.x == center.x && point.y == center.y {
            return Err(error("off-source"));
        }
    }
    let mut stations = segment_stations(segment, point).ok_or_else(invalid)?;
    // Confirm the Euclidean tolerance after shared parameter clamping.
    if kind == "arc" {
        let start = point_field(segment, "start").ok_or_else(invalid)?;
        let end = point_field(segment, "end").ok_or_else(invalid)?;
        stations.retain(|&t| {
            let position = if t == 0.0 {
                Some(start)
            } else if t == 1.0 {
                Some(end)
            } else {
                point_at(segment, t)
            };
            position.is_some_and(|position| distance(position, point) <= TOLERANCE_MM)
        });
    }
    let [t] = stations.as_slice() else {
        return Err(error(if stations.is_empty() {
            "off-source"
        } else {
            "ambiguous-station"
        }));
    };
    let degrees = if kind == "arc" {
        let start = field(segment, "startAngleDeg").ok_or_else(invalid)?;
        let sweep = field(segment, "sweepAngleDeg").ok_or_else(invalid)?;
        (start % 360.0 + sweep * t) % 360.0 + if sweep > 0.0 { 90.0 } else { -90.0 }
    } else {
        let velocity = match kind {
            "bezier" => cubic_derivative(segment, *t).ok_or_else(invalid)?,
            "line" => {
                let start = point_field(segment, "start").ok_or_else(invalid)?;
                let end = point_field(segment, "end").ok_or_else(invalid)?;
                Point {
                    x: end.x - start.x,
                    y: end.y - start.y,
                }
            }
            _ => return Err(invalid()),
        };
        if !velocity.x.is_finite() || !velocity.y.is_finite() {
            return Err(invalid());
        }
        // Control-vector rounding must not produce an arbitrary angle at
        // a stationary point. The scale is invariant under translation.
        let rounding = if kind == "bezier" {
            let start = point_field(segment, "start").ok_or_else(invalid)?;
            let end = point_field(segment, "end").ok_or_else(invalid)?;
            let c1 = point_field(segment, "control1").ok_or_else(invalid)?;
            let c2 = point_field(segment, "control2").ok_or_else(invalid)?;
            let scale = [(start, c1), (c1, c2), (c2, end)]
                .into_iter()
                .map(|(a, b)| (b.x - a.x).abs().max((b.y - a.y).abs()))
                .fold(0.0, f64::max);
            32.0 * f64::EPSILON * scale
        } else {
            0.0
        };
        if velocity.x.abs().max(velocity.y.abs()) <= rounding {
            if kind == "bezier" && source["closed"].as_bool() != Some(true) {
                return stationary_cubic_tangent(segment, point, &stations);
            }
            return Err(error("unsupported-stationary"));
        }
        velocity.y.atan2(velocity.x).to_degrees()
    };
    if !degrees.is_finite() {
        return Err(invalid());
    }
    let angle = degrees.rem_euclid(360.0);
    Ok(if angle >= 360.0 || angle == 0.0 {
        0.0
    } else {
        angle
    })
}

pub(crate) fn path_distance(
    source: &Value,
    point1: Point,
    point2: Point,
) -> Result<f64, ExtractError> {
    let invalid = || error("invalid-source");
    let segments = validated_segments(source)?;
    if !point1.x.is_finite()
        || !point1.y.is_finite()
        || !point2.x.is_finite()
        || !point2.y.is_finite()
    {
        return Err(invalid());
    }
    let total: f64 = segments.iter().filter_map(|s| field(s, "length")).sum();
    if !total.is_finite() {
        return Err(invalid());
    }
    let closed = source
        .get("closed")
        .and_then(Value::as_bool)
        .unwrap_or(false)
        || distance(
            point_field(&segments[0], "start").ok_or_else(invalid)?,
            point_field(segments.last().ok_or_else(invalid)?, "end").ok_or_else(invalid)?,
        ) <= EPS;
    let mut stations = vec![];
    for (boundary, p) in [("point1", point1), ("point2", point2)] {
        let hits = stations_for(&segments, p, closed)?;
        if hits.len() != 1 {
            return Err(ExtractError {
                code: if hits.is_empty() {
                    "off-source"
                } else {
                    "ambiguous-station"
                },
                boundary: Some(boundary),
            });
        }
        stations.push(hits[0]);
    }
    let (a, b) = (stations[0], stations[1]);
    if (a - b).abs() <= EPS {
        return Ok(0.0);
    }
    let interval: f64 = interval_segments(&segments, a.min(b), a.max(b))?
        .iter()
        .filter_map(|s| field(s, "length"))
        .sum();
    if !interval.is_finite() {
        return Err(invalid());
    }
    Ok(if closed {
        interval.min((total - interval).max(0.0))
    } else {
        interval
    })
}

pub(crate) fn extract_path_interval(
    source: &Value,
    left: &ExtractBoundary,
    right: &ExtractBoundary,
    element_id: &str,
    name: &str,
) -> Result<ExtractInterval, ExtractError> {
    extract_path_interval_with_reverse(
        source,
        left,
        right,
        element_id,
        name,
        reverse_line_like_geometry,
    )
}

// The SDK retains exact segment lengths and does not require document
// identities. Legacy materialized reversal can recompute individual cubic
// lengths in reverse order while preserving the original total.
#[cfg(any(test, target_arch = "wasm32"))]
pub(crate) fn extract_identity_free_interval(
    source: &Value,
    left: &ExtractBoundary,
    right: &ExtractBoundary,
) -> Result<ExtractInterval, ExtractError> {
    extract_path_interval_with_reverse(
        source,
        left,
        right,
        "",
        "",
        super::path_reverse_geometry::reverse_identity_free_path,
    )
}

// Capture the selected lengths before materialized reversal remeasures
// cubics. A closed wrap never calls the reversal callback.
#[cfg(any(test, target_arch = "wasm32"))]
pub(crate) fn extract_retained_interval(
    source: &Value,
    left: &ExtractBoundary,
    right: &ExtractBoundary,
) -> Result<(ExtractInterval, Vec<f64>, bool), ExtractError> {
    let lengths = |path: &Value| {
        path["segments"]
            .as_array()?
            .iter()
            .map(|s| field(s, "length"))
            .collect::<Option<Vec<_>>>()
    };
    let mut reversed = None;
    let result = extract_path_interval_with_reverse(source, left, right, "", "", |forward| {
        let mut contributions = lengths(forward)?;
        contributions.reverse();
        reversed = Some(contributions);
        reverse_line_like_geometry(forward)
    })?;
    let reverse_sum = reversed.is_some();
    let contributions = reversed
        .or_else(|| lengths(&result.geometry))
        .ok_or_else(|| error("invalid-source"))?;
    Ok((result, contributions, reverse_sum))
}

fn extract_path_interval_with_reverse(
    source: &Value,
    left: &ExtractBoundary,
    right: &ExtractBoundary,
    element_id: &str,
    name: &str,
    reverse: impl FnOnce(&Value) -> Option<Value>,
) -> Result<ExtractInterval, ExtractError> {
    let invalid = || error("invalid-source");
    let segments = validated_segments(source)?;
    let seam_gap = distance(
        point_field(&segments[0], "start").ok_or_else(invalid)?,
        point_field(segments.last().ok_or_else(invalid)?, "end").ok_or_else(invalid)?,
    );
    let explicitly_closed = source
        .get("closed")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    if explicitly_closed && seam_gap > TOLERANCE_MM {
        return Err(invalid());
    }
    // An exact single turn closes by its sweep; separately evaluated
    // endpoints may round apart. Check both against the arc parameterization.
    let only = &segments[0];
    let full_circle = segments.len() == 1
        && only["kind"] == "arc"
        && field(only, "sweepAngleDeg").is_some_and(|sweep| sweep.abs() == 360.0)
        && [(0.0, "start"), (1.0, "end")].into_iter().all(|(t, key)| {
            point_at(only, t)
                .zip(point_field(only, key))
                .is_some_and(|(expected, actual)| distance(expected, actual) <= TOLERANCE_MM)
        });
    let closed = explicitly_closed || seam_gap <= EPS || full_circle;
    // Keep the original rejection for a full turn inside a source that is
    // itself open.
    if !closed
        && segments.iter().any(|s| {
            s["kind"] == "arc" && field(s, "sweepAngleDeg").is_some_and(|n| n.abs() >= 360.0 - EPS)
        })
    {
        return Err(error("closed-source"));
    }
    let mut stations = vec![];
    for (boundary, bound) in [("left", left), ("right", right)] {
        match bound {
            ExtractBoundary::Start => stations.push(0.0),
            ExtractBoundary::End => stations.push(if closed { 0.0 } else { segments.len() as f64 }),
            ExtractBoundary::Point(p) => {
                // Match the evaluated seam before the angle solver can round
                // a duplicate. A proven single turn has no other endpoint visit.
                if full_circle
                    && ["start", "end"].into_iter().any(|key| {
                        point_field(only, key).is_some_and(|end| distance(end, *p) <= EPS)
                    })
                {
                    stations.push(0.0);
                    continue;
                }
                let hits = stations_for(&segments, *p, closed)?;
                if hits.len() != 1 {
                    return Err(ExtractError {
                        code: if hits.is_empty() {
                            "off-source"
                        } else {
                            "ambiguous-station"
                        },
                        boundary: Some(boundary),
                    });
                }
                stations.push(hits[0]);
            }
        }
    }
    let (a, b) = (stations[0], stations[1]);
    if (a - b).abs() <= EPS {
        return Err(error("zero-interval"));
    }
    let selected = if closed && a > b {
        let mut tail = interval_segments(&segments, a, segments.len() as f64)?;
        tail.extend(interval_segments(&segments, 0.0, b)?);
        tail
    } else {
        interval_segments(&segments, a.min(b), a.max(b))?
    };
    let length: f64 = selected
        .iter()
        .map(|s| field(s, "length").ok_or_else(invalid))
        .sum::<Result<_, _>>()?;
    if !length.is_finite() {
        return Err(invalid());
    }
    if length <= EPS {
        return Err(error("zero-interval"));
    }
    let (start, end, start_tangent, end_tangent) =
        offset_line_endpoint_measurements_from_values(&selected);
    let path_ids: Vec<Value> = source.get("elementId").cloned().into_iter().collect();
    let geometry = json!({ "kind": "joinedPath", "elementId": element_id, "name": name, "pathIds": path_ids, "closed": false, "segments": selected, "length": length, "start": start, "end": end, "startTangentAngleDeg": start_tangent, "endTangentAngleDeg": end_tangent });
    let station = |n: f64| {
        if n == segments.len() as f64 {
            (segments.len() - 1, 1.0)
        } else {
            (n.floor() as usize, n.fract())
        }
    };
    Ok(ExtractInterval {
        geometry: if !closed && a > b {
            reverse(&geometry).ok_or_else(invalid)?
        } else {
            geometry
        },
        left: station(a),
        right: station(b),
    })
}
