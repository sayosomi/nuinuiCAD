//! #3687 native behavior witnesses for offset descendants. These are legacy
//! materialized evaluator contracts, not a new SDK geometry implementation.
use super::bezier_math::{distance, Point};
use super::bezier_path::approximate_segment_length;
use super::extract_path_interval::{
    extract_path_interval, path_distance, tangent_angle, ExtractBoundary,
};
use super::line_path::{geometry_length, point_at_distance_from_endpoint};
use super::path_reverse_geometry::reverse_line_like_geometry;
use super::{evaluate_document_input, EvaluationInput, EvaluationPayload};
use serde_json::{json, Value};

fn coordinate(x: f64, y: f64) -> Value {
    json!({"mode":"coordinate","x":x,"y":y})
}
fn native(elements: &[Value]) -> EvaluationPayload {
    let input: EvaluationInput = serde_json::from_value(json!({"elements":elements})).unwrap();
    evaluate_document_input(input)
}
fn geometry<'a>(result: &'a EvaluationPayload, id: &str) -> &'a Value {
    result
        .computed_geometry
        .iter()
        .find(|g| g["elementId"] == id)
        .unwrap()
}
fn segments(g: &Value) -> &[Value] {
    g["segments"].as_array().unwrap()
}
fn length(g: &Value) -> f64 {
    g["length"].as_f64().unwrap()
}
fn stored_sum(g: &Value) -> f64 {
    segments(g).iter().map(length).sum()
}
fn point(v: &Value) -> Point {
    Point {
        x: v["x"].as_f64().unwrap(),
        y: v["y"].as_f64().unwrap(),
    }
}
fn close(a: f64, b: f64) {
    assert!((a - b).abs() < 1e-9, "{a} != {b}");
}
fn same_point(a: &Value, b: &Value) {
    close(point(a).x, point(b).x);
    close(point(a).y, point(b).y);
}
fn curve_elements(side: &str, offset: f64) -> Vec<Value> {
    vec![
        json!({"id":"curve","name":"curve","type":"bezierCurve","activity":"visible","startPoint":coordinate(0.,0.),"endPoint":coordinate(100.,0.),"startHandleAngleDeg":0,"startHandleLength":65,"endHandleAngleDeg":45,"endHandleLength":65,"intermediatePoints":[]}),
        json!({"id":"ofs","name":"ofs","type":"offsetLine","activity":"visible","baseLineIds":["curve"],"offset":offset,"side":side,"closed":false}),
    ]
}
fn mixed_elements() -> Vec<Value> {
    vec![
        json!({"id":"arc","name":"arc","type":"arcLine","activity":"visible","centerPoint":coordinate(0.,0.),"radius":10,"startAngleDeg":0,"endAngleDeg":90,"direction":"counterclockwise"}),
        json!({"id":"curve","name":"curve","type":"bezierCurve","activity":"visible","startPoint":coordinate(0.,10.),"endPoint":coordinate(50.,60.),"startHandleAngleDeg":30,"startHandleLength":20,"endHandleAngleDeg":60,"endHandleLength":20,"intermediatePoints":[]}),
        json!({"id":"ofs","name":"ofs","type":"offsetLine","activity":"visible","baseLineIds":["arc","curve"],"offset":3,"side":"right","closed":false}),
    ]
}
fn cubic_midpoint(s: &Value) -> Point {
    assert_eq!(s["kind"], "bezier");
    let a = point(&s["start"]);
    let b = point(&s["control1"]);
    let c = point(&s["control2"]);
    let d = point(&s["end"]);
    Point {
        x: (a.x + 3. * b.x + 3. * c.x + d.x) / 8.,
        y: (a.y + 3. * b.y + 3. * c.y + d.y) / 8.,
    }
}
fn split(elements: &[Value], source: &str, at: Point) -> EvaluationPayload {
    let mut all = elements.to_vec();
    all.push(
        json!({"id":"cut","name":"cut","type":"freePoint","activity":"visible","x":at.x,"y":at.y}),
    );
    all.push(json!({"id":"far","name":"far","type":"splitLine","activity":"visible","baseLineId":source,"splitPoint":{"mode":"reference","pointId":"cut"}}));
    native(&all)
}
fn trim_start(elements: &[Value], source: &str, at: Point) -> EvaluationPayload {
    let mut all = elements.to_vec();
    all.push(json!({"id":"trim","name":"trim","type":"extendTrim","activity":"visible","endpoint":{"lineId":source,"endpointKey":"start"},"point":coordinate(at.x,at.y)}));
    native(&all)
}
fn join(elements: &[Value], ids: &[&str]) -> EvaluationPayload {
    let mut all = elements.to_vec();
    all.push(json!({"id":"joined","name":"joined","type":"joinedPath","activity":"visible","pathIds":ids,"closed":false}));
    native(&all)
}

#[test]
fn native_curve_split_and_trim_have_different_public_lengths_for_retained_controls() {
    let elements = curve_elements("right", 3.);
    let baseline = native(&elements);
    assert!(baseline.errors.is_empty());
    let original = geometry(&baseline, "ofs");
    assert_eq!(segments(original).len(), 3);
    close(length(original), 113.21845370992855);
    close(length(original), stored_sum(original));
    let at = cubic_midpoint(&segments(original)[0]);
    let divided = split(&elements, "ofs", at);
    assert!(divided.errors.is_empty(), "{:?}", divided.errors);
    let near = geometry(&divided, "ofs");
    let far = geometry(&divided, "far");
    assert_eq!(near["kind"], "offsetLine");
    assert_eq!(far["kind"], "offsetLine");
    assert_eq!(&segments(far)[1..], &segments(original)[1..]);
    close(length(near), 36.22995542087885);
    close(length(far), 76.99503420414575);
    use super::split_line_evaluator::{
        split_identity_free_measured, SplitOrigin, CUBIC_MEASUREMENTS,
    };
    let mut contributions = [vec![], vec![]];
    CUBIC_MEASUREMENTS.with(|count| count.set(0));
    let (left, right) = split_identity_free_measured(
        original,
        SplitOrigin::OffsetLine,
        at,
        &mut contributions,
        &mut None,
    )
    .unwrap();
    assert_eq!(CUBIC_MEASUREMENTS.with(|count| count.get()), 4);
    for (index, (actual, expected)) in [(&left, near), (&right, far)].into_iter().enumerate() {
        assert_eq!(length(actual), length(expected));
        assert_eq!(
            contributions[index],
            segments(expected)
                .iter()
                .map(|s| approximate_segment_length(s, 32).unwrap())
                .collect::<Vec<_>>()
        );
    }
    close(stored_sum(far), 76.99246455062493);
    assert!(length(far) > stored_sum(far));
    close(
        length(far),
        segments(far)
            .iter()
            .map(|s| approximate_segment_length(s, 32).unwrap())
            .sum(),
    );
    let clipped = trim_start(&elements, "ofs", at);
    assert!(clipped.errors.is_empty(), "{:?}", clipped.errors);
    let trimmed = geometry(&clipped, "ofs");
    assert_eq!(trimmed["kind"], "offsetLine");
    assert_eq!(&segments(trimmed)[1..], &segments(original)[1..]);
    close(length(trimmed), stored_sum(trimmed));
    assert!(length(far) - length(trimmed) > 0.001);
    same_point(&far["end"], &trimmed["end"]);
    let reader_length = path_distance(far, point(&far["start"]), point(&far["end"])).unwrap();
    close(reader_length, length(far));
    let original_public = geometry_length(original).unwrap();
    let at_ratio_one = point_at_distance_from_endpoint(original, "start", original_public).unwrap();
    let end = point(&original["end"]);
    assert!(
        distance(
            Point {
                x: at_ratio_one.0,
                y: at_ratio_one.1
            },
            end
        ) > 1e-4
    );
    let from_other = point_at_distance_from_endpoint(original, "end", original_public).unwrap();
    let start = point(&original["start"]);
    assert!(
        distance(
            Point {
                x: from_other.0,
                y: from_other.1
            },
            start
        ) > 1e-4
    );
    let measured = path_distance(original, start, end).unwrap();
    assert!(measured > original_public);
    for (direction, endpoint) in [("start", end), ("end", start)] {
        let (x, y) = point_at_distance_from_endpoint(original, direction, measured).unwrap();
        close(distance(Point { x, y }, endpoint), 0.);
        let (x, y) = point_at_distance_from_endpoint(original, direction, measured + 1.).unwrap();
        close(distance(Point { x, y }, endpoint), 1.);
    }
    let mut station_elements = elements.clone();
    for (direction, edge) in [
        ("start", &segments(original)[0]),
        ("end", segments(original).last().unwrap()),
    ] {
        let near_joint = approximate_segment_length(edge, 32).unwrap();
        for (label, kind, value) in [
            ("ratio", "ratio", 1.),
            ("near_endpoint", "distance", 0.0005),
            ("before_joint", "distance", near_joint - 0.0005),
            ("after_joint", "distance", near_joint + 0.0005),
            ("beyond", "distance", original_public + 1.),
        ] {
            let id = format!("{direction}_{label}");
            station_elements.push(json!({"id":id,"name":id,"type":"lineDivisionPoint","activity":"visible","endpoint":{"lineId":"ofs","endpointKey":direction},"placement":{"kind":kind,"value":value}}));
        }
    }
    let placed = native(&station_elements);
    assert!(placed.errors.is_empty(), "{:?}", placed.errors);
    // Pin the actual document evaluator's placements. The ratio=1 case is
    // deliberately not the geometric endpoint. The native traversal uses
    // 32-step cubic station lengths, unlike the stored offset lengths.
    // Both sides of the *respective* first traversal junction are checked,
    // so selecting the wrong primitive or shifting a station is detectable.
    for (id, x, y) in [
        ("start_ratio", 102.117260203643, -2.125380394172),
        ("start_near_endpoint", 0.000499970177, -3.000000000919),
        ("start_before_joint", 55.762738091753, -19.901277277600),
        ("start_after_joint", 55.763626660786, -19.901735961802),
        ("start_beyond", 102.826450019009, -1.420362872345),
        ("end_ratio", 0.005741526623, -3.000000121194),
        ("end_near_endpoint", 102.120966791385, -2.121673895057),
        ("end_before_joint", 75.076183994710, -22.235553041592),
        ("end_after_joint", 75.075235577143, -22.235869771638),
        ("end_beyond", -0.994198789575, -2.989137106393),
    ] {
        let actual = point(geometry(&placed, id));
        close(actual.x, x);
        close(actual.y, y);
    }
    close(at_ratio_one.0, point(geometry(&placed, "start_ratio")).x);
    close(at_ratio_one.1, point(geometry(&placed, "start_ratio")).y);
    close(from_other.0, point(geometry(&placed, "end_ratio")).x);
    close(from_other.1, point(geometry(&placed, "end_ratio")).y);
    let endpoint = point(&original["start"]);
    assert!(!split(&elements, "ofs", endpoint).errors.is_empty());
}

#[test]
fn native_join_and_auto_reverse_do_not_normalize_offset_segments() {
    let elements = curve_elements("right", 3.);
    let baseline = native(&elements);
    let original = geometry(&baseline, "ofs");
    let joined = join(&elements, &["ofs"]);
    assert!(joined.errors.is_empty(), "{:?}", joined.errors);
    let joined_path = geometry(&joined, "joined");
    assert_eq!(joined_path["kind"], "joinedPath");
    assert_eq!(segments(joined_path), segments(original));
    close(length(joined_path), length(original));
    let mut joined_elements = elements.clone();
    joined_elements.push(json!({"id":"joined","name":"joined","type":"joinedPath","activity":"visible","pathIds":["ofs"],"closed":false}));
    let chopped = split(
        &joined_elements,
        "joined",
        cubic_midpoint(&segments(original)[0]),
    );
    assert!(chopped.errors.is_empty(), "{:?}", chopped.errors);
    let far = geometry(&chopped, "far");
    assert_eq!(far["kind"], "joinedPath");
    close(length(far), 76.99503420414575);
    close(stored_sum(far), 76.99246455062493);
    let near = geometry(&chopped, "joined");
    close(length(near), 36.22995542087885);
    assert_eq!(near["end"], far["start"]);
    assert_eq!(&segments(far)[1..], &segments(original)[1..]);

    use super::split_line_evaluator::{split_identity_free_geometry, SplitOrigin};
    let at = cubic_midpoint(&segments(original)[0]);
    let (left, right) =
        split_identity_free_geometry(joined_path, SplitOrigin::OffsetJoined, at).unwrap();
    for (actual, legacy) in [(&left, near), (&right, far)] {
        assert_eq!(actual["kind"], "joinedPath");
        assert_eq!(actual["closed"], false);
        for field in ["start", "end", "length", "segments"] {
            assert_eq!(actual[field], legacy[field], "{field}");
        }
    }
    let (_, ordinary) =
        split_identity_free_geometry(joined_path, SplitOrigin::Ordinary, at).unwrap();
    assert_eq!(length(&ordinary), stored_sum(far));
    assert_ne!(length(&ordinary), length(far));
    assert!(split_identity_free_geometry(original, SplitOrigin::OffsetJoined, at).is_err());
    let legacy_rev = reverse_line_like_geometry(original).unwrap();
    close(length(&legacy_rev), length(original));
    assert!(stored_sum(&legacy_rev) - length(&legacy_rev) > 0.001);
    let sdk_rev = super::path_reverse_geometry::reverse_identity_free_path(original).unwrap();
    close(length(&sdk_rev), length(original));
    close(stored_sum(&sdk_rev), stored_sum(original));
    let legacy_double = reverse_line_like_geometry(&legacy_rev).unwrap();
    same_point(&legacy_double["start"], &original["start"]);
    same_point(&legacy_double["end"], &original["end"]);
    close(length(&legacy_double), length(original));
    assert!(stored_sum(&legacy_double) - length(&legacy_double) > 0.001);
    let end = point(&original["end"]);
    let mut lead_elements = elements.clone();
    lead_elements.push(json!({"id":"lead","name":"lead","type":"line","activity":"visible","startPoint":coordinate(end.x+10.,end.y),"endPoint":coordinate(end.x,end.y)}));
    let auto = join(&lead_elements, &["lead", "ofs"]);
    assert!(auto.errors.is_empty(), "{:?}", auto.errors);
    let auto_path = geometry(&auto, "joined");
    same_point(&auto_path["end"], &original["start"]);
    close(length(auto_path), 10. + stored_sum(&legacy_rev));
    assert!((length(auto_path) - (10. + length(original))).abs() > 0.001);
}

#[test]
fn native_extract_retains_sampled_arc_endpoint_without_neighbour_and_remeasures_cubics() {
    let elements = mixed_elements();
    let baseline = native(&elements);
    assert!(baseline.errors.is_empty(), "{:?}", baseline.errors);
    let original = geometry(&baseline, "ofs");
    let old = segments(original);
    assert_eq!(old.len(), 2);
    assert_eq!(old[0]["kind"], "arc");
    assert_eq!(old[1]["kind"], "bezier");
    let inward = old[0]["radius"].as_f64().unwrap()
        - distance(point(&old[0]["center"]), point(&old[0]["end"]));
    assert!(inward > 0.001);
    let whole = extract_path_interval(
        original,
        &ExtractBoundary::Start,
        &ExtractBoundary::End,
        "whole",
        "whole",
    )
    .unwrap();
    let new = segments(&whole.geometry);
    assert_eq!(whole.geometry["kind"], "joinedPath");
    close(length(&whole.geometry), stored_sum(&whole.geometry));
    assert!(length(&whole.geometry) > length(original));
    close(
        length(&new[1]),
        approximate_segment_length(&old[1], 32).unwrap(),
    );
    same_point(&new[0]["end"], &old[0]["end"]);
    let arc_only = extract_path_interval(
        original,
        &ExtractBoundary::Start,
        &ExtractBoundary::Point(point(&old[0]["end"])),
        "arc",
        "arc",
    )
    .unwrap();
    assert_eq!(segments(&arc_only.geometry).len(), 1);
    let arc = &segments(&arc_only.geometry)[0];
    assert_eq!(arc["kind"], "arc");
    same_point(&arc["end"], &old[0]["end"]);
    close(length(arc), length(&old[0]));
    let back = reverse_line_like_geometry(&arc_only.geometry).unwrap();
    same_point(&back["start"], &old[0]["end"]);
    let arc_start = point(&old[0]["start"]);
    let arc_end = point(&old[0]["end"]);
    assert!(
        path_distance(&arc_only.geometry, arc_start, arc_end).is_err(),
        "native station lookup rejects its inward standalone arc endpoint"
    );
    assert!(tangent_angle(&arc_only.geometry, arc_end).is_err());
    let center = point(&old[0]["center"]);
    let radius = old[0]["radius"].as_f64().unwrap();
    let angle = (old[0]["startAngleDeg"].as_f64().unwrap()
        + old[0]["sweepAngleDeg"].as_f64().unwrap() / 2.)
        .to_radians();
    let midpoint = Point {
        x: center.x + radius * angle.cos(),
        y: center.y + radius * angle.sin(),
    };
    let fresh_cut = extract_path_interval(
        original,
        &ExtractBoundary::Start,
        &ExtractBoundary::Point(midpoint),
        "cut",
        "cut",
    )
    .unwrap();
    let cut_arc = &segments(&fresh_cut.geometry)[0];
    assert_eq!(cut_arc["kind"], "arc");
    let actual = point(&cut_arc["end"]);
    close(distance(actual, center), radius);
    close(distance(actual, midpoint), 0.);
    assert!(tangent_angle(&fresh_cut.geometry, actual).is_ok());
}

#[test]
fn native_gap_join_and_extract_disagree_on_connectivity_and_closed_split_is_explicit() {
    let elements = curve_elements("left", 30.);
    let baseline = native(&elements);
    assert!(baseline.errors.is_empty());
    let source = geometry(&baseline, "ofs");
    assert!(segments(source)
        .windows(2)
        .any(|v| distance(point(&v[0]["end"]), point(&v[1]["start"])) > 7.));
    let joined = join(&elements, &["ofs"]);
    assert!(joined.errors.is_empty(), "{:?}", joined.errors);
    let path = geometry(&joined, "joined");
    assert_eq!(segments(path), segments(source));
    let extract = extract_path_interval(
        source,
        &ExtractBoundary::Start,
        &ExtractBoundary::End,
        "extracted",
        "extracted",
    );
    assert_eq!(extract.unwrap_err().code, "invalid-source");
    for gapped in [source, path] {
        assert_eq!(
            super::extract_path_interval::extract_retained_interval(
                gapped,
                &ExtractBoundary::Start,
                &ExtractBoundary::End
            )
            .unwrap_err()
            .code,
            "invalid-source"
        );
    }
    let closed = vec![
        json!({"id":"rect","name":"rect","type":"polyline","activity":"visible","points":[coordinate(0.,0.),coordinate(50.,0.),coordinate(50.,30.),coordinate(0.,30.)],"closed":true}),
        json!({"id":"ofs","name":"ofs","type":"offsetLine","activity":"visible","baseLineIds":["rect"],"offset":3,"side":"right","closed":true}),
    ];
    let scene = native(&closed);
    assert!(scene.errors.is_empty(), "{:?}", scene.errors);
    let offset = geometry(&scene, "ofs");
    assert_eq!(offset["closed"], true);
    let first = &segments(offset)[0];
    let a = point(&first["start"]);
    let b = point(&first["end"]);
    let cut = split(
        &closed,
        "ofs",
        Point {
            x: (a.x + b.x) / 2.,
            y: (a.y + b.y) / 2.,
        },
    );
    assert!(cut.errors.is_empty(), "{:?}", cut.errors);
    assert_eq!(geometry(&cut, "ofs")["closed"], false);
    assert_eq!(geometry(&cut, "far")["closed"], false);
}

#[test]
fn native_join_offset_lineage_preserves_internal_gaps_and_remeasures_only_auto_oriented_source() {
    for (side, distance, expected_length, expected_auto, expected_gap) in [
        (
            "left",
            30.,
            94.91516722399469,
            104.91553724086606,
            7.474246833676323,
        ),
        ("right", 3., 113.21845370992855, 123.22419557661998, 0.),
    ] {
        let mut elements = curve_elements(side, distance);
        let baseline = native(&elements);
        assert!(baseline.errors.is_empty());
        let root = geometry(&baseline, "ofs");
        close(length(root), expected_length);
        let max_gap = segments(root)
            .windows(2)
            .map(|s| super::bezier_math::distance(point(&s[0]["end"]), point(&s[1]["start"])))
            .fold(0., f64::max);
        close(max_gap, expected_gap);
        for (name, source) in [("joined", "ofs"), ("chain", "joined")] {
            elements.push(json!({"id":name,"name":name,"type":"joinedPath","activity":"visible","pathIds":[source],"closed":false}));
        }
        let end = point(&root["end"]);
        elements.push(json!({"id":"lead","name":"lead","type":"line","activity":"visible","startPoint":coordinate(end.x+10.,end.y),"endPoint":coordinate(end.x,end.y)}));
        for (name, source) in [("auto", "ofs"), ("auto_chain", "joined")] {
            elements.push(json!({"id":name,"name":name,"type":"joinedPath","activity":"visible","pathIds":["lead",source],"closed":false}));
        }
        let result = native(&elements);
        assert!(result.errors.is_empty(), "{:?}", result.errors);
        for name in ["joined", "chain"] {
            let joined = geometry(&result, name);
            assert_eq!(segments(joined), segments(root));
            close(length(joined), expected_length);
        }
        let auto = geometry(&result, "auto");
        let auto_chain = geometry(&result, "auto_chain");
        assert_eq!(segments(auto), segments(auto_chain));
        close(length(auto), expected_auto);
        assert!((length(auto) - (10. + length(root))).abs() > 1e-4);
        same_point(&auto["end"], &root["start"]);
        let mut invalid = elements.clone();
        invalid.push(json!({"id":"disjoint","name":"disjoint","type":"line","activity":"visible","startPoint":coordinate(900.,900.),"endPoint":coordinate(910.,900.)}));
        invalid.push(json!({"id":"bad","name":"bad","type":"joinedPath","activity":"visible","pathIds":["ofs","disjoint"],"closed":false}));
        invalid.push(json!({"id":"bad_closed","name":"bad_closed","type":"joinedPath","activity":"visible","pathIds":["ofs"],"closed":true}));
        let rejected = native(&invalid);
        assert_eq!(rejected.errors.len(), 2);
        assert!(rejected
            .computed_geometry
            .iter()
            .all(|g| g["elementId"] != "bad" && g["elementId"] != "bad_closed"));
    }
}

#[test]
fn native_extract_reverse_preserves_forward_total_and_remeasures_reversed_controls() {
    let scene = native(&curve_elements("right", 3.));
    assert!(scene.errors.is_empty());
    let source = geometry(&scene, "ofs");
    let start = ExtractBoundary::Start;
    let end = ExtractBoundary::End;
    let forward = extract_path_interval(source, &start, &end, "id", "name").unwrap();
    let reverse = extract_path_interval(source, &end, &start, "id", "name").unwrap();
    assert_eq!(
        reverse.geometry,
        reverse_line_like_geometry(&forward.geometry).unwrap()
    );
    assert_eq!(length(&reverse.geometry), stored_sum(&forward.geometry));
    let (actual, contributions, reverse_sum) =
        super::extract_path_interval::extract_retained_interval(source, &end, &start).unwrap();
    assert!(reverse_sum);
    assert_eq!(
        contributions,
        segments(&forward.geometry)
            .iter()
            .rev()
            .map(length)
            .collect::<Vec<_>>()
    );
    assert_eq!(segments(&actual.geometry), segments(&reverse.geometry));
    assert_eq!(actual.left, (2, 1.));
    assert_eq!(actual.right, (0, 0.));
    for segment in segments(&actual.geometry) {
        assert_eq!(
            length(segment),
            approximate_segment_length(segment, 32).unwrap()
        );
    }
}

#[test]
fn native_extract_closed_wrap_and_crossing_keep_source_stations() {
    let scene = native(&[
        json!({"id":"rect","name":"rect","type":"polyline","activity":"visible","points":[coordinate(0.,0.),coordinate(50.,0.),coordinate(50.,30.),coordinate(0.,30.)],"closed":true}),
        json!({"id":"ofs","name":"ofs","type":"offsetLine","activity":"visible","baseLineIds":["rect"],"offset":3,"side":"right","closed":true}),
    ]);
    assert!(scene.errors.is_empty());
    let source = geometry(&scene, "ofs");
    let midpoint = |s: &Value| {
        let a = point(&s["start"]);
        let b = point(&s["end"]);
        ExtractBoundary::Point(Point {
            x: (a.x + b.x) / 2.,
            y: (a.y + b.y) / 2.,
        })
    };
    let edges = segments(source);
    let left = midpoint(edges.last().unwrap());
    let right = midpoint(&edges[0]);
    let old = extract_path_interval(source, &left, &right, "", "").unwrap();
    let (wrap, _, reverse_sum) =
        super::extract_path_interval::extract_retained_interval(source, &left, &right).unwrap();
    assert_eq!(wrap.geometry, old.geometry);
    assert!(!reverse_sum);
    assert_eq!(wrap.left, (edges.len() - 1, 0.5));
    assert_eq!(wrap.right, (0, 0.5));
    assert_eq!(segments(&wrap.geometry).len(), 2);
    assert_eq!(wrap.geometry["closed"], false);
    assert_eq!(
        extract_path_interval(
            source,
            &ExtractBoundary::Start,
            &ExtractBoundary::End,
            "",
            ""
        )
        .unwrap_err()
        .code,
        "zero-interval"
    );

    let crossing = join(
        &[
            json!({"id":"line","name":"line","type":"line","activity":"visible","startPoint":coordinate(0.,0.),"endPoint":coordinate(10.,0.)}),
            json!({"id":"ofs","name":"ofs","type":"offsetLine","activity":"visible","baseLineIds":["line"],"offset":2,"side":"right","closed":false}),
            json!({"id":"tail","name":"tail","type":"polyline","activity":"visible","points":[coordinate(10.,-2.),coordinate(5.,3.),coordinate(5.,-7.)],"closed":false}),
        ],
        &["ofs", "tail"],
    );
    assert!(crossing.errors.is_empty(), "{:?}", crossing.errors);
    for (x, code) in [(5., "ambiguous-station"), (99., "off-source")] {
        let at = ExtractBoundary::Point(Point { x, y: -2. });
        let joined = geometry(&crossing, "joined");
        let old = extract_path_interval(joined, &at, &ExtractBoundary::End, "", "").unwrap_err();
        assert_eq!(old.code, code);
        assert_eq!(old.boundary, Some("left"));
        assert_eq!(
            super::extract_path_interval::extract_retained_interval(
                joined,
                &at,
                &ExtractBoundary::End
            )
            .unwrap_err(),
            old
        );
    }
}

#[test]
fn retained_endpoints_match_materialized_trim_and_sequential_edges() {
    use super::geometry_value_runtime::identity_free_geometry_value;
    let call = |geometry: Value| {
        let reply = super::direct_geometry::test_request(geometry);
        assert_eq!(reply["ok"], true, "{reply}");
        reply["geometry"].clone()
    };
    call(json!({"op":"nativePathInit","instance":"36920000000000000000000000000000"}));
    let offset = |source: Value, d: f64| {
        call(
            json!({"op":"offsetLine","sources":[source],"distance":d,"side":"right","closed":false,"suppressTrimWarnings":false,"retention":"required"}),
        )
    };
    let moved = |source: &Value, key: &str, at: Point| {
        call(
            json!({"op":"extendTrim","source":source["reference"],"endpoint":key,"target":[at.x.to_string(),at.y.to_string()]}),
        )
    };
    let elements = curve_elements("right", 3.);
    let baseline = native(&elements);
    let root = offset(
        identity_free_geometry_value(geometry(&baseline, "curve")).unwrap(),
        3.,
    );
    let at = cubic_midpoint(&segments(geometry(&baseline, "ofs"))[0]);
    let trimmed = trim_start(&elements, "ofs", at);
    let actual = moved(&root, "start", at);
    assert_eq!(
        actual["path"],
        identity_free_geometry_value(geometry(&trimmed, "ofs")).unwrap()
    );
    assert_eq!(length(&actual["path"]), stored_sum(&actual["path"]));

    let line = |id: &str, a, b, c, d| json!({"id":id,"name":id,"type":"line","activity":"visible","startPoint":coordinate(a,b),"endPoint":coordinate(c,d)});
    let mut elements = vec![
        line("base", 0., 0., 10., 0.),
        json!({"id":"ofs","name":"ofs","type":"offsetLine","activity":"visible","baseLineIds":["base"],"offset":2,"side":"right","closed":false}),
        line("left", 2., -6., 2., 2.),
        line("right", 9., -6., 7., 2.),
    ];
    let original = native(&elements);
    let root = offset(
        identity_free_geometry_value(geometry(&original, "base")).unwrap(),
        2.,
    );
    let mut current = root.clone();
    for (id, key, guide, x, len) in [
        ("one", "start", "left", 2., 8.),
        ("two", "end", "right", 7.999999999999999, 5.999999999999999),
    ] {
        elements.push(json!({"id":id,"name":id,"type":"edge","activity":"visible",
            "endpoint1":{"lineId":"ofs","endpointKey":key},"endpoint2":{"lineId":guide,"endpointKey":"start"},"intersectionIndex":0}));
        let legacy = native(&elements);
        assert!(legacy.errors.is_empty(), "{:?}", legacy.errors);
        let expected = geometry(&legacy, "ofs");
        assert_eq!(expected[key]["x"], x);
        assert_eq!(expected["length"], len);
        assert_eq!(expected["start"]["x"], 2.);
        same_point(&expected[key], &geometry(&legacy, guide)["start"]);
        let next = moved(&current, key, Point { x, y: -2. });
        assert_eq!(
            next["path"],
            identity_free_geometry_value(expected).unwrap()
        );
        assert_ne!(next["reference"], current["reference"]);
        current = next;
    }
    assert_eq!(
        moved(&root, "end", Point { x: 6., y: -2. })["path"]["length"],
        6.
    );
}

#[test]
fn retained_endpoint_rejects_invalid_sources_without_allocating() {
    use super::direct_geometry::test_request;
    let call = |geometry: Value| {
        let reply = test_request(geometry);
        assert_eq!(reply["ok"], true, "{reply}");
        reply["geometry"].clone()
    };
    let instance = "36920000000000000000000000000001";
    call(json!({"op":"nativePathInit","instance":instance}));
    let offset = |source: Value, d: f64, side: &str| {
        call(
            json!({"op":"offsetLine","sources":[source],"distance":d,"side":side,"closed":false,"suppressTrimWarnings":false,"retention":"required"}),
        )
    };
    let root = offset(
        json!({"kind":"line","start":{"x":0,"y":0},"end":{"x":10,"y":0},"length":10}),
        2.,
        "right",
    );
    let tail = call(json!({"op":"polyline","points":[[10,-2],[5,3],[5,-7]],"closed":false}));
    let crossing = call(
        json!({"op":"join","paths":[root["reference"],tail["path"]],"closed":false,"retention":"required"}),
    );
    let curve = native(&curve_elements("left", 30.));
    let gap = offset(
        super::geometry_value_runtime::identity_free_geometry_value(geometry(&curve, "curve"))
            .unwrap(),
        30.,
        "left",
    );
    let stats = || call(json!({"op":"nativePathStats","instance":instance}));
    let reject = |source: &Value, x: f64, message: &str| {
        let before = stats();
        let reply = test_request(
            json!({"op":"extendTrim","source":source,"endpoint":"start","target":[x,-2]}),
        );
        assert_eq!(reply["ok"], false, "{reply}");
        assert!(
            reply["error"].as_str().unwrap().contains(message),
            "{reply}"
        );
        assert_eq!(stats(), before);
    };
    reject(&root["path"], 2., "Retained");
    reject(&crossing["path"], 2., "Retained");
    reject(&crossing["reference"], 5., "ambiguous-station");
    reject(&gap["reference"], 5., "invalid-source");
    reject(&root["reference"], 10., "zero-length");
    let mut wrong = root["reference"].clone();
    wrong["generation"] = crossing["reference"]["generation"].clone();
    reject(&wrong, 2., "retired");
    call(json!({"op":"nativePathRelease","reference":root["reference"]}));
    reject(&root["reference"], 2., "retired");
}

#[test]
fn certified_arc_consumers_match_materialized_unwrapped_split_and_offset() {
    use super::direct_geometry::test_request;
    use super::geometry_value_runtime::identity_free_geometry_value;
    let run = |request| {
        let reply = test_request(request);
        assert_eq!(reply["ok"], true, "{reply}");
        reply["geometry"].clone()
    };
    let compare = |out: &Value, legacy: &Value| {
        let shape = identity_free_geometry_value(legacy).unwrap();
        assert_eq!(out["path"].to_string(), shape.to_string());
    };
    run(json!({"op":"nativePathInit","instance":"3692".repeat(8)}));
    for (start, end, direction) in [(350, 400, "counterclockwise"), (10, -40, "clockwise")] {
        let mut doc = vec![
            json!({"id":"arc","name":"arc","type":"arcLine","activity":"visible","centerPoint":coordinate(0.,0.),"radius":10,"startAngleDeg":start,"endAngleDeg":end,"direction":direction}),
            json!({"id":"back","name":"","type":"pathReverse","activity":"visible","targetLineId":"arc"}),
            json!({"id":"ofs","name":"ofs","type":"offsetLine","activity":"visible","baseLineIds":["arc"],"offset":1,"side":"right","closed":false}),
        ];
        let legacy = native(&doc);
        assert!(legacy.errors.is_empty(), "{:?}", legacy.errors);
        let root = run(
            json!({"op":"certifiedPrimitive","construction":{"op":"arc","center":[0,0],"radius":10,"startAngle":start,"endAngle":end,"direction":direction}}),
        );
        let arc = run(json!({"op":"ordinaryDerive","operation":{"kind":"reverse","source":root}}));
        compare(&arc, geometry(&legacy, "arc"));
        let parts = run(
            json!({"op":"ordinaryDerive","operation":{"kind":"split","source":arc,"at":[10,0]}}),
        );
        let cut = split(&doc[..2], "arc", Point { x: 10., y: 0. });
        assert!(cut.errors.is_empty(), "{:?}", cut.errors);
        compare(&parts["near"], geometry(&cut, "arc"));
        compare(&parts["far"], geometry(&cut, "far"));
        let request = json!({"op":"offsetLine","sources":[arc],"distance":1,"side":"right","closed":false,"suppressTrimWarnings":false});
        let stats = || run(json!({"op":"nativePathStats","instance":"3692".repeat(8)}));
        let before = stats();
        let mut optional = request.clone();
        optional["retention"] = json!("ifCapacity");
        for invalid in [request, optional] {
            assert_eq!(test_request(invalid)["ok"], false);
            assert_eq!(stats(), before);
        }
        let offset = run(
            json!({"op":"offsetLine","sources":[arc],"distance":1,"side":"right","closed":false,"suppressTrimWarnings":false,"retention":"required"}),
        );
        compare(&offset, geometry(&legacy, "ofs"));
        let output = |value: &Value| {
            let mut receipt = json!({"path":value["path"],"reference":value["reference"]});
            if let Some(m) = value.get("measurement") {
                receipt["measurement"] = m.clone();
            }
            receipt
        };
        let verify = |operation: Value, outputs: Vec<Value>| {
            let request =
                json!({"op":"nativePathVerifyExact","operation":operation,"outputs":outputs});
            let before = stats();
            run(request.clone());
            assert_eq!(stats(), before);
            request
        };
        let mut proof = verify(
            json!({"kind":"offsetLine","sources":[arc],"distance":1,"side":"right","closed":false,"suppressTrimWarnings":false}),
            vec![output(&offset)],
        );
        proof["operation"]["distance"] = json!(-1);
        assert_eq!(test_request(proof)["ok"], false);
        let joined = run(
            json!({"op":"join","paths":[offset["reference"]],"closed":false,"exact":true,"retention":"required"}),
        );
        let mut proof = verify(
            json!({"kind":"join","paths":[offset["reference"]],"closed":false}),
            vec![output(&joined)],
        );
        proof["operation"]["closed"] = json!(true);
        assert_eq!(test_request(proof)["ok"], false);
        doc.push(json!({"id":"undo","name":"","type":"pathReverse","activity":"visible","targetLineId":"ofs"}));
        let reversed = run(json!({"op":"reverse","path":offset["reference"],"exact":true}));
        let legacy = native(&doc);
        assert!(legacy.errors.is_empty(), "{:?}", legacy.errors);
        compare(&reversed, geometry(&legacy, "ofs"));
        let mut proof = verify(
            json!({"kind":"reverse","path":offset["reference"]}),
            vec![output(&reversed)],
        );
        proof["operation"]["path"] = joined["reference"].clone();
        assert_eq!(test_request(proof)["ok"], false);
        let x = if start == 350 { 9. } else { 11. };
        let cut = split(&doc, "ofs", Point { x, y: 0. });
        assert!(cut.errors.is_empty(), "{:?}", cut.errors);
        let parts = run(
            json!({"op":"split","source":reversed["reference"],"at":[x,0],"retention":"required","exact":true}),
        );
        let mut proof = verify(
            json!({"kind":"split","source":reversed["reference"],"at":[x,0],"station":parts["station"]}),
            vec![output(&parts["near"]), output(&parts["far"])],
        );
        proof["outputs"].as_array_mut().unwrap().reverse();
        assert_eq!(test_request(proof)["ok"], false);
        for (side, id) in [("near", "ofs"), ("far", "far")] {
            compare(&parts[side], geometry(&cut, id));
            assert_eq!(
                parts[side]["measurement"]["contributions"][0],
                geometry(&cut, id)["length"]
            );
        }
    }
}

#[test]
fn retained_transform_matches_materialized_identity_and_binds_exact_measurement() {
    use super::direct_geometry::test_request;
    use super::geometry_value_runtime::identity_free_geometry_value;
    let run = |request| {
        let reply = test_request(request);
        assert_eq!(reply["ok"], true, "{reply}");
        reply["geometry"].clone()
    };
    run(json!({"op":"nativePathInit","instance":"3656".repeat(8)}));
    for mut doc in [curve_elements("right", 3.), mixed_elements()] {
        let before = native(&doc);
        let sources: Vec<_> = doc.last().unwrap()["baseLineIds"]
            .as_array()
            .unwrap()
            .iter()
            .map(|id| {
                identity_free_geometry_value(geometry(&before, id.as_str().unwrap())).unwrap()
            })
            .collect();
        let root = run(
            json!({"op":"offsetLine","sources":sources,"distance":3,"side":"right",
            "closed":false,"suppressTrimWarnings":false,"retention":"required"}),
        );
        doc.push(json!({"id":"pivot","name":"pivot","type":"freePoint","activity":"visible","x":0,"y":0}));
        doc.push(json!({"id":"move","name":"move","type":"move","activity":"visible",
            "startPoint":{"mode":"reference","pointId":"pivot"},"angleDeg":0,"scale":1,"baseLineIds":["ofs"]}));
        let legacy = native(&doc);
        assert!(legacy.errors.is_empty(), "{:?}", legacy.errors);
        let expected = identity_free_geometry_value(geometry(&legacy, "ofs")).unwrap();
        let spec =
            json!({"kind":"move","from":[0,0],"to":[0,0],"angle":0,"scale":1,"mirrorX":false});
        let out =
            run(json!({"op":"nativePathTransform","path":root["reference"],"transform":spec}));
        assert_ne!(root["path"]["length"], expected["length"]);
        assert_eq!(out["path"], expected);
        let lengths: Vec<_> = segments(&expected).iter().map(length).collect();
        assert_eq!(
            out["measurement"],
            json!({"contributions":lengths,"reverseSum":false})
        );
        let proof = json!({"op":"nativePathVerifyExact","operation":{"kind":"transform",
            "path":root["reference"],"transform":spec},"outputs":[{"path":out["path"],
            "measurement":out["measurement"],"reference":out["reference"]}]});
        run(proof.clone());
        let raw = run(json!({"op":"nativePathTransform","path":root["path"],"transform":spec}));
        assert_eq!(raw["path"], expected);
        assert_eq!(raw["measurement"], out["measurement"]);
        let mut raw_proof = proof.clone();
        raw_proof["outputs"][0]["reference"] = raw["reference"].clone();
        assert_eq!(test_request(raw_proof.clone())["ok"], false);
        raw_proof["operation"]["path"] = root["path"].clone();
        run(raw_proof.clone());
        let reversed = run(json!({"op":"reverse","path":root["reference"]}));
        assert!(reversed.get("reference").is_none());
        let request = json!({"op":"nativePathTransform","path":reversed["path"],"transform":spec});
        // Reverse before the move, just as the raw SDK path was reversed.
        // The old native owner remeasures a trimmed arc at its actual new start.
        let mut reversed_doc = doc.clone();
        reversed_doc.insert(reversed_doc.len() - 1, json!({"id":"undo","name":"","type":"pathReverse","activity":"visible","targetLineId":"ofs"}));
        let reversed_legacy = native(&reversed_doc);
        assert!(
            reversed_legacy.errors.is_empty(),
            "{:?}",
            reversed_legacy.errors
        );
        let reversed_expected =
            identity_free_geometry_value(geometry(&reversed_legacy, "ofs")).unwrap();
        let moved = run(request);
        assert_eq!(moved["path"], reversed_expected);
        assert_eq!(moved["path"]["start"], expected["end"]);
        assert_eq!(moved["path"]["end"], expected["start"]);
        run(json!({"op":"nativePathRelease","reference":moved["reference"]}));
        raw_proof["operation"]["path"] = reversed["path"].clone();
        assert_eq!(test_request(raw_proof.clone())["ok"], false);
        let mut invalid = root["path"].clone();
        invalid["length"] = expected["length"].clone();
        raw_proof["operation"]["path"] = invalid.clone();
        assert_eq!(test_request(raw_proof)["ok"], false);
        let request = json!({"op":"nativePathTransform","path":invalid,"transform":spec});
        assert_eq!(test_request(request)["ok"], false);
        run(json!({"op":"nativePathRelease","reference":raw["reference"]}));
        let mut wrong = proof.clone();
        wrong["operation"]["transform"]["scale"] = json!(2);
        assert_eq!(test_request(wrong)["ok"], false);
        let mut swapped = proof.clone();
        swapped["operation"]["path"] = out["reference"].clone();
        assert_eq!(test_request(swapped)["ok"], false);
        let mut altered = proof.clone();
        altered["outputs"][0]["measurement"]["contributions"]
            .as_array_mut()
            .unwrap()
            .reverse();
        assert_eq!(test_request(altered)["ok"], false);
        run(json!({"op":"nativePathRelease","reference":root["reference"]}));
        assert_eq!(test_request(proof)["ok"], false);
    }
}
