use std::cmp::Ordering;

use super::division_placement::DivisionPlacementKind;
use super::math::{arc_tangent_angles, positive_sweep_degrees, CIRCLE_EPSILON};
use super::scalars::degrees_to_radians;

#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct StructuralPoint {
    pub(crate) x: f64,
    pub(crate) y: f64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct StructuralSegment {
    pub(crate) start: StructuralPoint,
    pub(crate) end: StructuralPoint,
    pub(crate) length: f64,
    pub(crate) start_angle_deg: Option<f64>,
    pub(crate) end_angle_deg: Option<f64>,
    pub(crate) start_tangent_angle_deg: Option<f64>,
    pub(crate) end_tangent_angle_deg: Option<f64>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct StructuralArcLine {
    pub(crate) center: StructuralPoint,
    pub(crate) start: StructuralPoint,
    pub(crate) end: StructuralPoint,
    pub(crate) radius: f64,
    pub(crate) start_angle_deg: f64,
    pub(crate) end_angle_deg: f64,
    pub(crate) start_tangent_angle_deg: f64,
    pub(crate) end_tangent_angle_deg: f64,
    pub(crate) sweep_angle_deg: f64,
    pub(crate) length: f64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct StructuralPolylineSegment {
    pub(crate) start: StructuralPoint,
    pub(crate) end: StructuralPoint,
    pub(crate) length: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub(crate) struct StructuralPolyline {
    pub(crate) segments: Vec<StructuralPolylineSegment>,
    pub(crate) closed: bool,
    pub(crate) start: StructuralPoint,
    pub(crate) end: StructuralPoint,
    pub(crate) length: f64,
    pub(crate) start_tangent_angle_deg: Option<f64>,
    pub(crate) end_tangent_angle_deg: Option<f64>,
}

pub(crate) fn coordinate_geometry_kernel(x: f64, y: f64) -> StructuralPoint {
    StructuralPoint { x, y }
}

pub(crate) fn offset_point_geometry_kernel(
    from: StructuralPoint,
    dx: f64,
    dy: f64,
) -> StructuralPoint {
    StructuralPoint {
        x: from.x + dx,
        y: from.y + dy,
    }
}

pub(crate) fn polar_point_geometry_kernel(
    from: StructuralPoint,
    angle_deg: f64,
    distance: f64,
) -> StructuralPoint {
    let angle_rad = degrees_to_radians(angle_deg);
    StructuralPoint {
        x: from.x + angle_rad.cos() * distance,
        y: from.y + angle_rad.sin() * distance,
    }
}

pub(crate) fn division_point_geometry_kernel(
    start: StructuralPoint,
    end: StructuralPoint,
    placement_kind: DivisionPlacementKind,
    placement_value: f64,
) -> Option<StructuralPoint> {
    let vector_x = end.x - start.x;
    let vector_y = end.y - start.y;
    if matches!(placement_kind, DivisionPlacementKind::Ratio) {
        return Some(StructuralPoint {
            x: start.x + vector_x * placement_value,
            y: start.y + vector_y * placement_value,
        });
    }
    let length = vector_x.hypot(vector_y);
    (length > CIRCLE_EPSILON).then_some(StructuralPoint {
        x: start.x + (vector_x / length) * placement_value,
        y: start.y + (vector_y / length) * placement_value,
    })
}

fn angle_from_to(start: StructuralPoint, end: StructuralPoint) -> Option<f64> {
    let dx = end.x - start.x;
    let dy = end.y - start.y;
    let length = dx.hypot(dy);
    (length > CIRCLE_EPSILON).then(|| {
        let normalized = dy.atan2(dx).to_degrees().rem_euclid(360.0);
        if normalized.abs() < CIRCLE_EPSILON || (360.0 - normalized).abs() < CIRCLE_EPSILON {
            0.0
        } else {
            normalized
        }
    })
}

pub(crate) fn segment_geometry_kernel(
    start: StructuralPoint,
    end: StructuralPoint,
) -> StructuralSegment {
    let start_angle_deg = angle_from_to(start, end);
    let end_angle_deg = angle_from_to(end, start);
    StructuralSegment {
        start,
        end,
        length: (end.x - start.x).hypot(end.y - start.y),
        start_angle_deg,
        end_angle_deg,
        start_tangent_angle_deg: start_angle_deg,
        end_tangent_angle_deg: end_angle_deg,
    }
}

pub(crate) fn common_tangent_geometry_kernel(
    first_center: StructuralPoint,
    first_radius: f64,
    second_center: StructuralPoint,
    second_radius: f64,
    kind: &str,
    side: &str,
) -> Result<StructuralSegment, Vec<String>> {
    let mut errors = Vec::new();
    if first_radius.partial_cmp(&CIRCLE_EPSILON) != Some(Ordering::Greater) {
        errors.push(
            "first の半径が0以下です。共通接線には半径のある円弧を指定してください。".to_owned(),
        );
    }
    if second_radius.partial_cmp(&CIRCLE_EPSILON) != Some(Ordering::Greater) {
        errors.push(
            "second の半径が0以下です。共通接線には半径のある円弧を指定してください。".to_owned(),
        );
    }
    if !errors.is_empty() {
        return Err(errors);
    }

    let dx = second_center.x - first_center.x;
    let dy = second_center.y - first_center.y;
    let center_distance = dx.hypot(dy);
    if center_distance <= CIRCLE_EPSILON {
        return Err(vec![
            if (first_radius - second_radius).abs() <= CIRCLE_EPSILON {
                "2つの円が同一円のため、共通接線を1本に決定できません。".to_owned()
            } else {
                "2つの円が同心円のため、共通接線は存在しません。".to_owned()
            },
        ]);
    }

    let internal = kind == "internal";
    let second_radius_sign = if internal { -1.0 } else { 1.0 };
    let threshold = if internal {
        first_radius + second_radius
    } else {
        (first_radius - second_radius).abs()
    };
    if center_distance < threshold - CIRCLE_EPSILON {
        return Err(vec![format!(
            "kind: {kind} の共通接線は存在しません。2つの円の位置・半径または kind を変更してください。"
        )]);
    }
    if center_distance <= threshold + CIRCLE_EPSILON {
        return Err(vec!["2つの接点が一致するため、有限長の共通接線として表現できません。2つの円の位置・半径または kind を変更してください。".to_owned()]);
    }

    let cosine =
        ((first_radius - second_radius_sign * second_radius) / center_distance).clamp(-1.0, 1.0);
    let sine_squared = 1.0 - cosine * cosine;
    let sine = if sine_squared < 0.0 && sine_squared > -CIRCLE_EPSILON {
        0.0
    } else {
        sine_squared.max(0.0).sqrt()
    };
    let ux = dx / center_distance;
    let uy = dy / center_distance;
    let vx = -uy;
    let vy = ux;
    let side_sign = if side == "right" { -1.0 } else { 1.0 };
    let nx = cosine * ux + side_sign * sine * vx;
    let ny = cosine * uy + side_sign * sine * vy;
    let start = StructuralPoint {
        x: first_center.x + first_radius * nx,
        y: first_center.y + first_radius * ny,
    };
    let end = StructuralPoint {
        x: second_center.x + second_radius_sign * second_radius * nx,
        y: second_center.y + second_radius_sign * second_radius * ny,
    };
    let line = segment_geometry_kernel(start, end);
    if line.length <= CIRCLE_EPSILON {
        return Err(vec!["2つの接点が一致するため、有限長の共通接線として表現できません。2つの円の位置・半径または kind を変更してください。".to_owned()]);
    }
    Ok(line)
}

/// Perpendicular distance to the infinite supporting line of the exact
/// endpoints. Preserve the native evaluator formula and degenerate cutoff.
pub(crate) fn line_distance_geometry_kernel(
    point: StructuralPoint,
    start: StructuralPoint,
    end: StructuralPoint,
) -> Option<f64> {
    let dx = end.x - start.x;
    let dy = end.y - start.y;
    let length = dx.hypot(dy);
    if length <= CIRCLE_EPSILON {
        return None;
    }
    Some((dx * (start.y - point.y) - (start.x - point.x) * dy).abs() / length)
}

pub(crate) fn polar_line_geometry_kernel(
    start: StructuralPoint,
    angle_deg: f64,
    length: f64,
) -> StructuralSegment {
    segment_geometry_kernel(start, polar_point_geometry_kernel(start, angle_deg, length))
}

pub(crate) fn polyline_geometry_kernel(
    points: &[StructuralPoint],
    closed: bool,
) -> Option<StructuralPolyline> {
    let minimum = if closed { 3 } else { 2 };
    if points.len() < minimum
        || points
            .iter()
            .any(|point| !point.x.is_finite() || !point.y.is_finite())
    {
        return None;
    }
    let mut segments = points
        .windows(2)
        .map(|pair| StructuralPolylineSegment {
            start: pair[0],
            end: pair[1],
            length: (pair[1].x - pair[0].x).hypot(pair[1].y - pair[0].y),
        })
        .collect::<Vec<_>>();
    let first = *points.first()?;
    let last = *points.last()?;
    if closed && (last.x - first.x).hypot(last.y - first.y) > CIRCLE_EPSILON {
        segments.push(StructuralPolylineSegment {
            start: last,
            end: first,
            length: (first.x - last.x).hypot(first.y - last.y),
        });
    }
    let first_nonzero = segments
        .iter()
        .find(|segment| segment.length > CIRCLE_EPSILON);
    let last_nonzero = segments
        .iter()
        .rev()
        .find(|segment| segment.length > CIRCLE_EPSILON);
    Some(StructuralPolyline {
        length: segments.iter().map(|segment| segment.length).sum(),
        start_tangent_angle_deg: first_nonzero
            .and_then(|segment| angle_from_to(segment.start, segment.end)),
        end_tangent_angle_deg: last_nonzero
            .and_then(|segment| angle_from_to(segment.end, segment.start)),
        segments,
        closed,
        start: first,
        end: if closed { first } else { last },
    })
}

pub(crate) fn direct_arc_geometry_kernel(
    center: StructuralPoint,
    radius: f64,
    start_angle_deg: f64,
    end_angle_deg: f64,
    direction: &str,
) -> StructuralArcLine {
    let sweep_angle_deg = if direction == "clockwise" {
        -positive_sweep_degrees(end_angle_deg, start_angle_deg)
    } else {
        positive_sweep_degrees(start_angle_deg, end_angle_deg)
    };
    let (start_tangent_angle_deg, end_tangent_angle_deg) =
        arc_tangent_angles(start_angle_deg, end_angle_deg, sweep_angle_deg);
    let start_angle_rad = start_angle_deg.to_radians();
    let end_angle_rad = end_angle_deg.to_radians();
    StructuralArcLine {
        center,
        start: StructuralPoint {
            x: center.x + start_angle_rad.cos() * radius,
            y: center.y + start_angle_rad.sin() * radius,
        },
        end: StructuralPoint {
            x: center.x + end_angle_rad.cos() * radius,
            y: center.y + end_angle_rad.sin() * radius,
        },
        radius,
        start_angle_deg,
        end_angle_deg,
        start_tangent_angle_deg,
        end_tangent_angle_deg,
        sweep_angle_deg,
        length: radius * sweep_angle_deg.to_radians().abs(),
    }
}

pub(crate) fn through_arc_geometry_kernel(
    point1: StructuralPoint,
    point2: StructuralPoint,
    point3: StructuralPoint,
    start_angle_deg: f64,
    end_angle_deg: f64,
) -> Option<StructuralArcLine> {
    let denominator = 2.0
        * (point1.x * (point2.y - point3.y)
            + point2.x * (point3.y - point1.y)
            + point3.x * (point1.y - point2.y));
    if denominator.abs() < CIRCLE_EPSILON {
        return None;
    }

    let point1_squared = point1.x * point1.x + point1.y * point1.y;
    let point2_squared = point2.x * point2.x + point2.y * point2.y;
    let point3_squared = point3.x * point3.x + point3.y * point3.y;
    let center_x = (point1_squared * (point2.y - point3.y)
        + point2_squared * (point3.y - point1.y)
        + point3_squared * (point1.y - point2.y))
        / denominator;
    let center_y = (point1_squared * (point3.x - point2.x)
        + point2_squared * (point1.x - point3.x)
        + point3_squared * (point2.x - point1.x))
        / denominator;
    let radius = (point1.x - center_x).hypot(point1.y - center_y);

    if !center_x.is_finite()
        || !center_y.is_finite()
        || !radius.is_finite()
        || radius <= CIRCLE_EPSILON
    {
        return None;
    }
    Some(direct_arc_geometry_kernel(
        StructuralPoint {
            x: center_x,
            y: center_y,
        },
        radius,
        start_angle_deg,
        end_angle_deg,
        "counterclockwise",
    ))
}

#[cfg(test)]
mod tests {
    use super::{
        coordinate_geometry_kernel, direct_arc_geometry_kernel, polar_line_geometry_kernel,
        polar_point_geometry_kernel, polyline_geometry_kernel, segment_geometry_kernel,
        through_arc_geometry_kernel, StructuralPoint,
    };

    #[test]
    fn structural_polar_kernels_share_endpoint_and_line_measurements() {
        let start = coordinate_geometry_kernel(10.0, 20.0);
        let end = polar_point_geometry_kernel(start, 30.0, 100.0);
        let line = polar_line_geometry_kernel(start, 30.0, 100.0);

        assert!((end.x - (10.0 + 30_f64.to_radians().cos() * 100.0)).abs() < 1e-12);
        assert!((end.y - (20.0 + 30_f64.to_radians().sin() * 100.0)).abs() < 1e-12);
        assert_eq!(line.start, start);
        assert_eq!(line.end, end);
        assert!((line.length - 100.0).abs() < 1e-12);
        assert!((line.start_angle_deg.unwrap() - 30.0).abs() < 1e-12);
        assert!((line.end_angle_deg.unwrap() - 210.0).abs() < 1e-12);
    }

    #[test]
    fn structural_segment_is_identity_free_and_deterministic() {
        let start = coordinate_geometry_kernel(0.0, 0.0);
        let end = coordinate_geometry_kernel(3.0, 4.0);
        assert_eq!(
            segment_geometry_kernel(start, end),
            super::StructuralSegment {
                start: StructuralPoint { x: 0.0, y: 0.0 },
                end: StructuralPoint { x: 3.0, y: 4.0 },
                length: 5.0,
                start_angle_deg: Some(53.13010235415598),
                end_angle_deg: Some(233.13010235415598),
                start_tangent_angle_deg: Some(53.13010235415598),
                end_tangent_angle_deg: Some(233.13010235415598),
            }
        );
    }

    #[test]
    fn structural_direct_arc_is_identity_free_and_directional() {
        let arc = direct_arc_geometry_kernel(
            coordinate_geometry_kernel(0.0, 0.0),
            10.0,
            0.0,
            90.0,
            "clockwise",
        );
        assert_eq!(arc.start, StructuralPoint { x: 10.0, y: 0.0 });
        assert!(arc.end.x.abs() < 1e-12);
        assert!((arc.end.y - 10.0).abs() < 1e-12);
        assert_eq!(arc.sweep_angle_deg, -270.0);
        assert_eq!(arc.length, 10.0 * 270.0_f64.to_radians());
    }

    #[test]
    fn structural_through_arc_solves_a_circle_and_is_identity_free() {
        let arc = through_arc_geometry_kernel(
            coordinate_geometry_kernel(10.0, 0.0),
            coordinate_geometry_kernel(0.0, 10.0),
            coordinate_geometry_kernel(-10.0, 0.0),
            30.0,
            120.0,
        )
        .expect("three non-collinear points define a circle");

        assert!(arc.center.x.abs() < 1e-12);
        assert!(arc.center.y.abs() < 1e-12);
        assert!((arc.radius - 10.0).abs() < 1e-12);
        assert_eq!(arc.start_angle_deg, 30.0);
        assert_eq!(arc.end_angle_deg, 120.0);
        assert_eq!(arc.sweep_angle_deg, 90.0);
        assert_eq!(arc.length, 10.0 * 90.0_f64.to_radians());
        assert!((arc.start.x - 10.0 * 30.0_f64.to_radians().cos()).abs() < 1e-12);
        assert!((arc.end.y - 10.0 * 120.0_f64.to_radians().sin()).abs() < 1e-12);
    }

    #[test]
    fn structural_through_arc_rejects_duplicate_and_collinear_points() {
        let duplicate = through_arc_geometry_kernel(
            coordinate_geometry_kernel(0.0, 0.0),
            coordinate_geometry_kernel(0.0, 0.0),
            coordinate_geometry_kernel(1.0, 1.0),
            0.0,
            90.0,
        );
        let collinear = through_arc_geometry_kernel(
            coordinate_geometry_kernel(0.0, 0.0),
            coordinate_geometry_kernel(1.0, 1.0),
            coordinate_geometry_kernel(2.0, 2.0),
            0.0,
            90.0,
        );

        assert!(duplicate.is_none());
        assert!(collinear.is_none());
    }

    #[test]
    fn structural_polyline_preserves_open_and_closed_geometry() {
        let points = [
            coordinate_geometry_kernel(0.0, 0.0),
            coordinate_geometry_kernel(3.0, 4.0),
            coordinate_geometry_kernel(3.0, 0.0),
        ];
        let open = polyline_geometry_kernel(&points, false).expect("open polyline");
        assert_eq!(open.segments.len(), 2);
        assert_eq!(open.length, 9.0);
        assert_eq!(open.end, points[2]);
        let closed = polyline_geometry_kernel(&points, true).expect("closed polyline");
        assert_eq!(closed.segments.len(), 3);
        assert_eq!(closed.length, 12.0);
        assert_eq!(closed.end, points[0]);
    }
}
