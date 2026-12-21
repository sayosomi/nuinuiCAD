use super::bezier_math::Point;
use super::extract_path_interval::{
    extract_path_interval, tangent_angle, ExtractBoundary, ExtractInterval,
};
use serde_json::{json, Value};

fn p(x: f64, y: f64) -> Value {
    json!({"x": x, "y": y})
}
fn bound(x: f64, y: f64) -> ExtractBoundary {
    ExtractBoundary::Point(Point { x, y })
}
fn line() -> Value {
    json!({"kind":"line","start":p(0.0,0.0),"end":p(100.0,0.0),"length":100.0})
}
fn extract(s: &Value, a: ExtractBoundary, b: ExtractBoundary) -> ExtractInterval {
    extract_path_interval(s, &a, &b, "part", "part").unwrap()
}
fn near(a: f64, b: f64) {
    assert!((a - b).abs() < 1e-9, "{a} != {b}");
}

#[test]
fn tangent_at_stationary_join_rejects_nonfinite_input() {
    let mut joined = json!({"kind":"joinedPath","closed":false,"segments":[
        {"kind":"line","start":p(0.0,0.0),"end":p(10.0,0.0)},
        {"kind":"bezier","start":p(10.0,0.0),"control1":p(10.0,0.0),"control2":p(20.0,0.0),"end":p(30.0,0.0)}
    ]});
    let seam = Point { x: 10.0, y: 0.0 };
    assert_eq!(tangent_angle(&joined, seam), Ok(0.0));
    assert_eq!(
        tangent_angle(
            &joined,
            Point {
                x: f64::INFINITY,
                y: 0.0
            }
        )
        .unwrap_err()
        .code,
        "invalid-source"
    );
    // JSON cannot represent a nonfinite control; this is its null wire value.
    joined["segments"][1]["control2"] = p(f64::INFINITY, 0.0);
    assert_eq!(
        tangent_angle(&joined, seam).unwrap_err().code,
        "invalid-source"
    );
}

#[test]
fn extract_line_and_reverse_analytic_oracle() {
    let source = line();
    let before = source.clone();
    for (a, b) in [(40.0, 70.0), (70.0, 40.0)] {
        let r = extract(&source, bound(a, 0.0), bound(b, 0.0));
        near(r.geometry["length"].as_f64().unwrap(), 30.0);
        near(r.geometry["start"]["x"].as_f64().unwrap(), a);
        near(r.geometry["end"]["x"].as_f64().unwrap(), b);
        near(
            r.geometry["startTangentAngleDeg"].as_f64().unwrap(),
            if a < b { 0.0 } else { 180.0 },
        );
    }
    assert_eq!(source, before);
}
#[test]
fn extract_arc_analytic_oracle() {
    let source = json!({"kind":"arcLine","center":p(0.0,0.0),"radius":100.0,"start":p(100.0,0.0),"end":p(-100.0,0.0),"startAngleDeg":0.0,"sweepAngleDeg":180.0,"length":100.0*std::f64::consts::PI});
    let polar = |d: f64| bound(100.0 * d.to_radians().cos(), 100.0 * d.to_radians().sin());
    for (a, b) in [(30.0, 120.0), (120.0, 30.0)] {
        let r = extract(&source, polar(a), polar(b));
        near(
            r.geometry["length"].as_f64().unwrap(),
            50.0 * std::f64::consts::PI,
        );
        near(
            r.geometry["segments"][0]["sweepAngleDeg"].as_f64().unwrap(),
            b - a,
        );
        near(
            r.geometry["segments"][0]["startAngleDeg"].as_f64().unwrap(),
            a,
        );
    }
}
#[test]
fn extract_subcubic_independent_de_casteljau_oracle() {
    let source = json!({"kind":"bezierCurve","segments":[{"start":p(0.0,0.0),"control1":p(0.0,40.0),"control2":p(100.0,40.0),"end":p(100.0,0.0)}]});
    for reverse in [false, true] {
        let (a, b) = if reverse {
            (84.375, 15.625)
        } else {
            (15.625, 84.375)
        };
        let r = extract(&source, bound(a, 22.5), bound(b, 22.5));
        let expected = if reverse {
            [
                (84.375, 22.5),
                (65.625, 32.5),
                (34.375, 32.5),
                (15.625, 22.5),
            ]
        } else {
            [
                (15.625, 22.5),
                (34.375, 32.5),
                (65.625, 32.5),
                (84.375, 22.5),
            ]
        };
        for (key, (x, y)) in ["start", "control1", "control2", "end"]
            .iter()
            .zip(expected)
        {
            near(r.geometry["segments"][0][key]["x"].as_f64().unwrap(), x);
            near(r.geometry["segments"][0][key]["y"].as_f64().unwrap(), y);
        }
        assert_eq!(r.left, (0, if reverse { 0.75 } else { 0.25 }));
        assert_eq!(r.right, (0, if reverse { 0.25 } else { 0.75 }));
    }
}
#[test]
fn cubic_endpoint_roundoff_does_not_create_a_second_station_2685() {
    use super::extract_path_interval::path_distance;
    use super::path_reverse_geometry::reverse_line_like_geometry;
    // Handles produced by the real DSL's vertical 90°/270° tangents.
    let start = Point { x: 0.0, y: 0.0 };
    let end = Point { x: 100.0, y: 0.0 };
    let source = json!({"kind":"bezierCurve","segments":[{"start":p(start.x,start.y),
        "control1":p(2.4492935982947065e-15,40.0),"control2":p(100.00000000000001,40.0),"end":p(end.x,end.y)}]});
    let literal = extract(&source, ExtractBoundary::Start, ExtractBoundary::End);
    let via_point = extract(&source, ExtractBoundary::Start, bound(end.x, end.y));
    assert_eq!(via_point.right, (0, 1.0));
    assert_eq!(via_point.geometry, literal.geometry);
    near(path_distance(&source, end, end).unwrap(), 0.0);
    near(
        path_distance(&source, start, end).unwrap(),
        literal.geometry["length"].as_f64().unwrap(),
    );
    assert_eq!(
        path_distance(&source, Point { x: 100.0, y: -0.01 }, end)
            .unwrap_err()
            .code,
        "off-source"
    );
    let reversed = reverse_line_like_geometry(&literal.geometry).unwrap();
    assert_eq!(
        extract(&reversed, bound(end.x, end.y), ExtractBoundary::End).geometry,
        extract(&reversed, ExtractBoundary::Start, ExtractBoundary::End).geometry
    );
    near(path_distance(&reversed, end, end).unwrap(), 0.0);
}

#[test]
fn matching_one_axis_does_not_snap_a_different_point_to_the_endpoint_2685() {
    use super::extract_path_interval::path_distance;
    let end = Point {
        x: 1073741824.0,
        y: 1073741824.0,
    };
    let probe = Point {
        x: end.x,
        y: end.y - 1.5,
    };
    let source = json!({"kind":"bezierCurve","segments":[{"start":p(0.0,0.0),
        "control1":p(0.0,0.0),"control2":p(1073741825.0,0.0),"end":p(end.x,end.y)}]});
    near(path_distance(&source, probe, probe).unwrap(), 0.0);
    let cut = extract(&source, ExtractBoundary::Start, bound(probe.x, probe.y));
    assert!(cut.right.1 < 1.0 && cut.right.1 > 1.0 - 1e-9);
    assert!((cut.geometry["end"]["y"].as_f64().unwrap() - probe.y).abs() < 0.001);
}

#[test]
fn genuine_revisit_near_cubic_endpoint_stays_ambiguous_2685() {
    use super::extract_path_interval::path_distance;
    // x(t) = 100(1-t)(t-r), y(t) = 0. Preserve the two real roots r and 1.
    let r = 0.999;
    let end = Point { x: 0.0, y: 0.0 };
    let source = json!({"kind":"bezierCurve","segments":[{"start":p(-100.0*r,0.0),
        "control1":p(-100.0*r+100.0*(1.0+r)/3.0,0.0),"control2":p(100.0*(1.0-r)/3.0,0.0),"end":p(end.x,end.y)}]});
    assert_eq!(
        path_distance(&source, end, end).unwrap_err().code,
        "ambiguous-station"
    );
    let failure = extract_path_interval(
        &source,
        &ExtractBoundary::Start,
        &bound(end.x, end.y),
        "p",
        "p",
    )
    .unwrap_err();
    assert_eq!(failure.code, "ambiguous-station");
    assert_eq!(failure.boundary, Some("right"));
}

#[test]
fn extract_divisions_overlap_and_distinct_equal_intervals() {
    let source = line();
    for (a, b, length) in [
        (0.0, 40.0, 40.0),
        (40.0, 70.0, 30.0),
        (70.0, 100.0, 30.0),
        (0.0, 70.0, 70.0),
        (40.0, 100.0, 60.0),
    ] {
        near(
            extract(&source, bound(a, 0.0), bound(b, 0.0)).geometry["length"]
                .as_f64()
                .unwrap(),
            length,
        );
    }
    let first = extract(&source, bound(40.0, 0.0), bound(70.0, 0.0));
    let second = extract_path_interval(
        &source,
        &bound(40.0, 0.0),
        &bound(70.0, 0.0),
        "other",
        "other",
    )
    .unwrap();
    assert_ne!(first.geometry["elementId"], second.geometry["elementId"]);
}
#[test]
fn extract_joined_offset_polyline_and_recomputation() {
    for kind in ["polyline", "offsetLine", "joinedPath"] {
        let mut source = json!({"kind":kind,"closed":false,"segments":[
            {"kind":"line","start":p(0.0,0.0),"end":p(100.0,0.0),"length":100.0},
            {"kind":"line","start":p(100.0,0.0),"end":p(100.0,100.0),"length":100.0}]});
        let r = extract(&source, bound(40.0, 0.0), bound(100.0, 70.0));
        near(r.geometry["length"].as_f64().unwrap(), 130.0);
        assert_eq!(r.geometry["segments"].as_array().unwrap().len(), 2);
        assert_eq!(
            extract(&source, bound(100.0, 0.0), ExtractBoundary::End).left,
            (1, 0.0)
        );
        source["segments"][0]["start"]["y"] = json!(10.0);
        source["segments"][0]["end"]["y"] = json!(10.0);
        source["segments"][1]["start"]["y"] = json!(10.0);
        assert_eq!(
            extract_path_interval(&source, &bound(40.0, 0.0), &ExtractBoundary::End, "p", "p")
                .unwrap_err()
                .code,
            "off-source"
        );
        near(
            extract(&source, bound(40.0, 10.0), bound(100.0, 70.0)).geometry["length"]
                .as_f64()
                .unwrap(),
            120.0,
        );
    }
}
#[test]
fn extract_ambiguous_crossings_and_retraced_cubic_fail_closed() {
    let crossing = json!({"kind":"joinedPath","segments":[
        {"kind":"line","start":p(0.0,0.0),"end":p(100.0,100.0)},
        {"kind":"line","start":p(100.0,100.0),"end":p(0.0,100.0)},
        {"kind":"line","start":p(0.0,100.0),"end":p(100.0,0.0)}]});
    let e = extract_path_interval(
        &crossing,
        &ExtractBoundary::Start,
        &bound(50.0, 50.0),
        "p",
        "p",
    )
    .unwrap_err();
    assert_eq!(e.code, "ambiguous-station");
    assert_eq!(e.boundary, Some("right"));
    let retraced = json!({"kind":"bezierCurve","segments":[{"start":p(0.0,0.0),"control1":p(200.0,0.0),"control2":p(-100.0,0.0),"end":p(100.0,0.0)}]});
    assert_eq!(
        extract_path_interval(
            &retraced,
            &bound(50.0, 0.0),
            &ExtractBoundary::End,
            "p",
            "p"
        )
        .unwrap_err()
        .code,
        "ambiguous-station"
    );
}
#[test]
fn extract_invalid_source_and_boundary_cases() {
    let source = line();
    assert_eq!(
        extract_path_interval(&source, &bound(40.0, 0.0), &bound(40.0, 0.0), "p", "p")
            .unwrap_err()
            .code,
        "zero-interval"
    );
    assert_eq!(
        extract_path_interval(&source, &bound(40.0, 2.0), &ExtractBoundary::End, "p", "p")
            .unwrap_err()
            .code,
        "off-source"
    );
    for invalid in [
        json!({"kind":"point","x":0,"y":0}),
        json!({"kind":"image"}),
        json!({"kind":"text"}),
        json!({"kind":"joinedPath","segments":[]}),
    ] {
        assert_eq!(
            extract_path_interval(
                &invalid,
                &ExtractBoundary::Start,
                &ExtractBoundary::End,
                "p",
                "p"
            )
            .unwrap_err()
            .code,
            "invalid-source"
        );
    }
    let closed = json!({"kind":"polyline","closed":true,"segments":[{"kind":"line","start":p(0.0,0.0),"end":p(1.0,0.0)}]});
    assert_eq!(
        extract_path_interval(
            &closed,
            &ExtractBoundary::Start,
            &ExtractBoundary::End,
            "p",
            "p"
        )
        .unwrap_err()
        .code,
        "invalid-source"
    );
}

#[test]
fn extract_mixed_segments_reversed_source_and_captured_provenance() {
    use super::path_reverse_geometry::reverse_line_like_geometry;
    let source = json!({"kind":"offsetLine","closed":false,"segments":[
        {"kind":"bezier","start":p(0.0,0.0),"control1":p(0.0,40.0),"control2":p(100.0,40.0),"end":p(100.0,0.0)},
        {"kind":"arc","center":p(150.0,0.0),"radius":50.0,"start":p(100.0,0.0),"end":p(200.0,0.0),"startAngleDeg":180.0,"sweepAngleDeg":180.0}]});
    let r = extract(&source, bound(15.625, 22.5), bound(150.0, -50.0));
    assert_eq!(r.left, (0, 0.25));
    assert_eq!(r.right, (1, 0.5));
    assert_eq!(r.geometry["segments"][0]["kind"], "bezier");
    assert_eq!(r.geometry["segments"][1]["kind"], "arc");
    near(
        r.geometry["segments"][1]["sweepAngleDeg"].as_f64().unwrap(),
        90.0,
    );
    let whole = extract(&source, ExtractBoundary::Start, ExtractBoundary::End);
    let reversed = reverse_line_like_geometry(&whole.geometry).unwrap();
    let backward = extract(&reversed, bound(150.0, -50.0), bound(15.625, 22.5));
    assert_eq!(backward.left, (0, 0.5));
    assert_eq!(backward.right, (1, 0.75));
    near(
        r.geometry["length"].as_f64().unwrap(),
        backward.geometry["length"].as_f64().unwrap(),
    );
}

#[test]
fn extract_subcubic_after_rotation_reflection_translation() {
    let source = json!({"kind":"bezierCurve","segments":[{"start":p(70.0,30.0),"control1":p(30.0,30.0),"control2":p(30.0,-70.0),"end":p(70.0,-70.0)}]});
    let r = extract(&source, bound(47.5, 14.375), bound(47.5, -54.375));
    let shape = [
        (47.5, 14.375),
        (37.5, -4.375),
        (37.5, -35.625),
        (47.5, -54.375),
    ];
    for (key, (x, y)) in ["start", "control1", "control2", "end"].iter().zip(shape) {
        near(r.geometry["segments"][0][key]["x"].as_f64().unwrap(), x);
        near(r.geometry["segments"][0][key]["y"].as_f64().unwrap(), y);
    }
}

#[test]
fn extract_rejects_disconnected_and_unstable_sources_and_accepts_value_polylines() {
    let disconnected = json!({"kind":"joinedPath","segments":[
        {"kind":"line","start":p(0.0,0.0),"end":p(100.0,0.0)},
        {"kind":"line","start":p(200.0,0.0),"end":p(300.0,0.0)}]});
    let unstable = json!({"kind":"arcLine","center":p(0.0,0.0),"radius":100.0,"start":p(100.0,0.0),"end":p(-100.0,0.0),"startAngleDeg":1e300,"sweepAngleDeg":180.0});
    for s in [disconnected, unstable] {
        assert_eq!(
            extract_path_interval(&s, &ExtractBoundary::Start, &ExtractBoundary::End, "p", "p")
                .unwrap_err()
                .code,
            "invalid-source"
        );
    }
    let source = json!({"kind":"polyline","closed":false,"segments":[{"start":p(0.0,0.0),"end":p(100.0,0.0),"length":100.0}]});
    near(
        extract(&source, bound(40.0, 0.0), bound(70.0, 0.0)).geometry["length"]
            .as_f64()
            .unwrap(),
        30.0,
    );
}

#[test]
fn path_distance_open_closed_and_wound_arc_stations() {
    use super::extract_path_interval::path_distance;
    let line = json!({"kind":"line", "start":{"x":0,"y":0}, "end":{"x":100,"y":0}});
    assert_eq!(
        path_distance(&line, Point { x: 20.0, y: 0.0 }, Point { x: 70.0, y: 0.0 }).unwrap(),
        50.0
    );
    assert_eq!(
        path_distance(&line, Point { x: 70.0, y: 0.0 }, Point { x: 20.0, y: 0.0 }).unwrap(),
        50.0
    );
    let mut circle = json!({"kind":"arcLine","center":{"x":0,"y":0},"radius":10,"startAngleDeg":0,"sweepAngleDeg":360,"start":{"x":10,"y":0},"end":{"x":10,"y":0}});
    let seam = Point { x: 10.0, y: 0.0 };
    let top = Point { x: 0.0, y: 10.0 };
    assert!(
        (path_distance(&circle, seam, top).unwrap() - 5.0 * std::f64::consts::PI).abs() < 1e-10
    );
    assert_eq!(path_distance(&circle, seam, seam).unwrap(), 0.0);
    circle["sweepAngleDeg"] = json!(720);
    let error = path_distance(&circle, seam, seam).unwrap_err();
    assert_eq!(error.code, "ambiguous-station");
    assert_eq!(error.boundary, Some("point1"));
}

#[test]
fn path_distance_rejects_off_path_nonfinite_and_degenerate_geometry() {
    use super::extract_path_interval::path_distance;
    let line = json!({"kind":"line", "start":{"x":0,"y":0}, "end":{"x":100,"y":0}});
    let on = Point { x: 20.0, y: 0.0 };
    let off = Point { x: 70.0, y: 5.0 };
    assert_eq!(
        path_distance(&line, on, off).unwrap_err().boundary,
        Some("point2")
    );
    assert_eq!(
        path_distance(&line, off, on).unwrap_err().boundary,
        Some("point1")
    );
    assert_eq!(
        path_distance(
            &line,
            Point {
                x: f64::INFINITY,
                y: 0.0
            },
            on
        )
        .unwrap_err()
        .code,
        "invalid-source"
    );
    let zero = json!({"kind":"line", "start":{"x":0,"y":0}, "end":{"x":0,"y":0}});
    assert_eq!(
        path_distance(&zero, on, on).unwrap_err().code,
        "invalid-source"
    );
}

#[test]
fn extract_closed_square_follows_source_direction_and_normalizes_the_seam() {
    use super::path_reverse_geometry::reverse_line_like_geometry;
    let source = json!({"kind":"joinedPath","closed":true,"segments":[
        {"kind":"line","start":p(0.0,0.0),"end":p(10.0,0.0)},
        {"kind":"line","start":p(10.0,0.0),"end":p(10.0,10.0)},
        {"kind":"line","start":p(10.0,10.0),"end":p(0.0,10.0)},
        {"kind":"line","start":p(0.0,10.0),"end":p(0.0,0.0)}]});
    let a = || bound(5.0, 0.0);
    let b = || bound(10.0, 5.0);
    let forward = extract(&source, a(), b());
    let complement = extract(&source, b(), a());
    assert_eq!(forward.geometry["length"], json!(10.0));
    assert_eq!(complement.geometry["length"], json!(30.0));
    assert_eq!(complement.geometry["closed"], json!(false));
    assert_eq!(complement.left, (1, 0.5));
    assert_eq!(complement.right, (0, 0.5));
    let lengths: Vec<f64> = complement.geometry["segments"]
        .as_array()
        .unwrap()
        .iter()
        .map(|segment| segment["length"].as_f64().unwrap())
        .collect();
    assert_eq!(lengths, [5.0, 10.0, 10.0, 5.0]);
    let reverse_source = reverse_line_like_geometry(&source).unwrap();
    assert_eq!(
        extract(&reverse_source, a(), b()).geometry["length"],
        json!(30.0)
    );
    let reverse_part = reverse_line_like_geometry(&forward.geometry).unwrap();
    assert_eq!(reverse_part["length"], json!(10.0));
    assert_eq!(reverse_part["start"], forward.geometry["end"]);

    for seam in [
        ExtractBoundary::Start,
        ExtractBoundary::End,
        bound(0.0, 0.0),
    ] {
        let result = extract_path_interval(&source, &seam, &a(), "p", "p").unwrap();
        assert_eq!(result.left, (0, 0.0));
        assert_eq!(result.geometry["length"], json!(5.0));
        assert_eq!(
            extract_path_interval(&source, &seam, &ExtractBoundary::End, "p", "p")
                .unwrap_err()
                .code,
            "zero-interval"
        );
    }
    let mut repeat = source.clone();
    let once = source["segments"].as_array().unwrap();
    repeat["segments"] = json!([once.as_slice(), once.as_slice()].concat());
    assert_eq!(
        extract_path_interval(&repeat, &ExtractBoundary::Start, &b(), "p", "p")
            .unwrap_err()
            .code,
        "ambiguous-station"
    );
}

#[test]
fn extract_closed_arc_retains_both_signed_complementary_sweeps() {
    for sweep in [360.0_f64, -360.0] {
        let source = json!({"kind":"arcLine","start":p(10.0,0.0),"end":p(10.0,0.0),
            "center":p(0.0,0.0),"radius":10.0,"startAngleDeg":0.0,"sweepAngleDeg":sweep});
        let at_quarter = || bound(0.0, 10.0 * sweep.signum());
        let quarter = extract(&source, ExtractBoundary::Start, at_quarter());
        let remainder = extract(&source, at_quarter(), ExtractBoundary::End);
        for (part, fraction) in [(quarter, 0.25), (remainder, 0.75)] {
            let segment = &part.geometry["segments"][0];
            assert_eq!(segment["kind"], json!("arc"));
            near(segment["sweepAngleDeg"].as_f64().unwrap(), sweep * fraction);
            near(
                part.geometry["length"].as_f64().unwrap(),
                fraction * 20.0 * std::f64::consts::PI,
            );
        }
    }
}

#[test]
fn extract_single_full_turn_accepts_rounded_but_not_corrupt_endpoints() {
    let radius = 10_000_000.0;
    for sweep in [360.0_f64, -360.0] {
        let rounded_y = radius * sweep.to_radians().sin();
        assert!(rounded_y.abs() > 1e-9);
        let mut source = json!({"kind":"arcLine","start":p(radius,0.0),"end":p(radius,rounded_y),
            "center":p(0.0,0.0),"radius":radius,"startAngleDeg":0.0,"sweepAngleDeg":sweep});
        let at_quarter = || bound(0.0, radius * sweep.signum());
        let quarter = extract(&source, ExtractBoundary::Start, at_quarter());
        let remainder = extract(&source, at_quarter(), ExtractBoundary::End);
        assert_eq!(
            quarter.geometry["segments"][0]["sweepAngleDeg"],
            json!(sweep / 4.0)
        );
        assert_eq!(
            remainder.geometry["segments"][0]["sweepAngleDeg"],
            json!(sweep * 0.75)
        );
        for seam in [
            ExtractBoundary::Start,
            bound(radius, 0.0),
            bound(radius, rounded_y),
        ] {
            assert_eq!(
                extract_path_interval(&source, &seam, &ExtractBoundary::End, "p", "p")
                    .unwrap_err()
                    .code,
                "zero-interval"
            );
        }
        source["end"] = p(radius, 1.0);
        assert_eq!(
            extract_path_interval(&source, &ExtractBoundary::Start, &at_quarter(), "p", "p")
                .unwrap_err()
                .code,
            "closed-source"
        );
    }
}
