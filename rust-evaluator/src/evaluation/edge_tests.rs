use super::edge_extend_test_support::*;
use super::endpoint_move::{move_endpoint, EndpointMoveResult};
use super::line_intersections::find_line_intersections;
use super::types::Point as ComputedPoint;
use super::*;
use serde_json::json;

fn endpoint_move_path(kind: &str) -> serde_json::Value {
    let mut geometry = json!({
        "kind": kind,
        "elementId": "owner",
        "name": "Path",
        "start": { "x": 0.0, "y": 0.0 },
        "end": { "x": 10.0, "y": 0.0 },
        "segments": [{
            "kind": "bezier",
            "start": { "x": 0.0, "y": 0.0 },
            "control1": { "x": 3.0, "y": 0.0 },
            "control2": { "x": 7.0, "y": 0.0 },
            "end": { "x": 10.0, "y": 0.0 },
            "length": 10.0
        }],
        "closed": false,
        "length": 10.0
    });
    if kind == "joinedPath" {
        geometry["pathIds"] = json!([]);
    } else {
        geometry["baseLineIds"] = json!(["base-a"]);
    }
    geometry
}

fn move_path_endpoint(
    geometry: &serde_json::Value,
    endpoint_key: &str,
    x: f64,
    y: f64,
) -> serde_json::Value {
    let target = ComputedPoint {
        element_id: "target".to_owned(),
        name: "Target".to_owned(),
        x,
        y,
    };
    match move_endpoint(geometry, endpoint_key, &target, serde_json::Value::Null) {
        EndpointMoveResult::Geometry(result) => result,
        EndpointMoveResult::Error(message) => panic!("endpoint move failed: {message}"),
    }
}

#[test]
fn issue1591_joined_path_endpoint_extension_preserves_empty_path_ids_and_stations() {
    let mut joined_path = endpoint_move_path("joinedPath");
    let stations = json!({
        "left": { "segmentIndex": 0, "t": 0.0 },
        "right": { "segmentIndex": 0, "t": 0.6 }
    });
    joined_path["extractionStations"] = stations.clone();
    joined_path["baseLineIds"] = json!(["invalid-for-joined-path"]);

    let moved = move_path_endpoint(&joined_path, "start", -5.0, 0.0);

    assert_eq!(moved["kind"], "joinedPath");
    assert_eq!(moved["pathIds"], json!([]));
    assert_eq!(moved["extractionStations"], stations);
    assert!(moved.get("baseLineIds").is_none());
    assert_eq!(moved["closed"], json!(false));
    assert_eq!(moved["start"]["x"], json!(-5.0));
    assert_eq!(moved["end"]["x"], json!(10.0));
    assert_eq!(moved["length"], json!(15.0));
    assert_eq!(moved["startTangentAngleDeg"], json!(0.0));
    assert_eq!(moved["endTangentAngleDeg"], json!(180.0));
    assert_eq!(moved["segments"].as_array().unwrap().len(), 2);
    assert_eq!(moved["segments"][1], joined_path["segments"][0]);
}

#[test]
fn issue1591_joined_path_truncation_preserves_path_ids_without_fabricating_stations() {
    let mut joined_path = endpoint_move_path("joinedPath");
    joined_path["pathIds"] = json!(["source-path"]);
    joined_path["baseLineIds"] = json!(["invalid-for-joined-path"]);

    let moved = move_path_endpoint(&joined_path, "end", 5.0, 0.0);

    assert_eq!(moved["kind"], "joinedPath");
    assert_eq!(moved["pathIds"], json!(["source-path"]));
    assert!(moved.get("extractionStations").is_none());
    assert!(moved.get("baseLineIds").is_none());
    assert_eq!(moved["closed"], json!(false));
    assert_eq!(moved["start"]["x"], json!(0.0));
    assert_eq!(moved["end"]["x"], json!(5.0));
    assert_eq!(moved["length"], json!(5.0));
    assert_eq!(moved["startTangentAngleDeg"], json!(0.0));
    assert_eq!(moved["endTangentAngleDeg"], json!(180.0));
    assert_eq!(moved["segments"].as_array().unwrap().len(), 1);
}

#[test]
fn issue1591_offset_line_endpoint_extension_and_truncation_retain_base_line_ids() {
    let mut offset_line = endpoint_move_path("offsetLine");
    offset_line["offsetDistance"] = json!(7.0);
    offset_line["offsetSide"] = json!("right");

    let extended = move_path_endpoint(&offset_line, "start", -5.0, 0.0);
    assert_eq!(extended["kind"], "offsetLine");
    assert_eq!(extended["baseLineIds"], json!(["base-a"]));
    assert_eq!(extended["offsetDistance"], json!(7.0));
    assert_eq!(extended["offsetSide"], json!("right"));
    assert!(extended.get("pathIds").is_none());
    assert!(extended.get("extractionStations").is_none());
    assert_eq!(extended["closed"], json!(false));
    assert_eq!(extended["start"]["x"], json!(-5.0));
    assert_eq!(extended["end"]["x"], json!(10.0));
    assert_eq!(extended["length"], json!(15.0));
    assert_eq!(extended["startTangentAngleDeg"], json!(0.0));
    assert_eq!(extended["endTangentAngleDeg"], json!(180.0));

    let truncated = move_path_endpoint(&offset_line, "end", 5.0, 0.0);
    assert_eq!(truncated["kind"], "offsetLine");
    assert_eq!(truncated["baseLineIds"], json!(["base-a"]));
    assert_eq!(truncated["offsetDistance"], json!(7.0));
    assert_eq!(truncated["offsetSide"], json!("right"));
    assert!(truncated.get("pathIds").is_none());
    assert!(truncated.get("extractionStations").is_none());
    assert_eq!(truncated["closed"], json!(false));
    assert_eq!(truncated["start"]["x"], json!(0.0));
    assert_eq!(truncated["end"]["x"], json!(5.0));
    assert_eq!(truncated["length"], json!(5.0));
    assert_eq!(truncated["startTangentAngleDeg"], json!(0.0));
    assert_eq!(truncated["endTangentAngleDeg"], json!(180.0));
}

#[test]
fn endpoint_move_reuses_tangent_measurement_past_directionless_terminal_segments() {
    for kind in ["offsetLine", "joinedPath"] {
        for reversed in [false, true] {
            let mut path = endpoint_move_path(kind);
            let tiny = 1e-12;
            let (a, b, c, d, terminal, opposite, target, expected) = if reversed {
                (
                    10.0,
                    10.0 - tiny / 3.0,
                    10.0 - 2.0 * tiny / 3.0,
                    10.0 - tiny,
                    "end",
                    "start",
                    5.0,
                    180.0,
                )
            } else {
                (
                    0.0,
                    tiny / 3.0,
                    2.0 * tiny / 3.0,
                    tiny,
                    "start",
                    "end",
                    5.0,
                    0.0,
                )
            };
            let short = json!({"kind":"bezier","start":{"x":a,"y":0.0},
                "control1":{"x":b,"y":0.0},"control2":{"x":c,"y":0.0},"end":{"x":d,"y":0.0},"length":tiny});
            let mut straight = json!({"kind":"line","start":{"x":d,"y":0.0},"end":{"x":10.0,"y":0.0},"length":10.0-tiny});
            let segments = if reversed {
                straight["start"]["x"] = json!(0.0);
                straight["end"]["x"] = json!(d);
                let mut short = short;
                short["start"]["x"] = json!(d);
                short["control1"]["x"] = json!(c);
                short["control2"]["x"] = json!(b);
                short["end"]["x"] = json!(a);
                vec![straight, short]
            } else {
                vec![short, straight]
            };
            path["segments"] = json!(segments);
            let moved = move_path_endpoint(&path, opposite, target, 0.0);
            assert_eq!(moved[format!("{terminal}TangentAngleDeg")], json!(expected));
            assert_eq!(moved["segments"].as_array().unwrap().len(), 2);
        }
    }
}

#[test]
fn edge_extends_and_trims_two_line_endpoints() {
    let result = evaluate_document_input(EvaluationInput {
        inspection_selector: None,
        evaluation_order: None,
        geometry_input_targets: None,
        geometry_collection_nodes: None,
        geometry_value_program: None,
        module_materialization: None,
        property_bindings: None,
        condition_expressions: None,
        text_templates: None,
        text_property_bindings: None,
        transformation_recipes: None,
        source_statement_indices: None,
        elements: vec![
            free_point("a", "A", 0.0, 0.0),
            free_point("b", "B", 100.0, 0.0),
            free_point("c", "C", 150.0, 80.0),
            free_point("d", "D", 150.0, 160.0),
            line("ab", "AB", "a", "b"),
            line("cd", "CD", "c", "d"),
            element(json!({
                "id": "edge",
                "name": "エッジ",
                "type": "edge",
                "activity": "visible",
                "endpoint1": { "lineId": "ab", "endpointKey": "end" },
                "endpoint2": { "lineId": "cd", "endpointKey": "start" },
                "intersectionIndex": 0
            })),
        ],
        evaluation_limit_index: None,
        drawing_modifiers: None,
        scalar_expression_payload: None,
        scalar_program: None,
        binding_versions: None,
    });

    assert!(result.errors.is_empty());
    assert!(geometry_missing(&result, "edge"));
    assert_close(geometry(&result, "ab")["end"]["x"].as_f64().unwrap(), 150.0);
    assert_close(geometry(&result, "ab")["end"]["y"].as_f64().unwrap(), 0.0);
    assert_close(
        geometry(&result, "cd")["start"]["x"].as_f64().unwrap(),
        150.0,
    );
    assert_close(geometry(&result, "cd")["start"]["y"].as_f64().unwrap(), 0.0);
}

fn open_joined_path_geometry(kind: &str, y: f64) -> serde_json::Value {
    json!({
        "kind": kind,
        "start": { "x": 0.0, "y": y },
        "end": { "x": 10.0, "y": y },
        "segments": [{
            "kind": "bezier",
            "start": { "x": 0.0, "y": y },
            "control1": { "x": 3.0, "y": y },
            "control2": { "x": 7.0, "y": y },
            "end": { "x": 10.0, "y": y },
            "length": 10.0
        }],
        "closed": false,
        "length": 10.0
    })
}

fn vertical_extension_control() -> serde_json::Value {
    json!({
        "kind": "line",
        "start": { "x": -5.0, "y": -2.0 },
        "end": { "x": -5.0, "y": 2.0 },
        "length": 4.0
    })
}

#[test]
fn issue1591_joined_path_endpoint_extensions_match_offset_lines_for_both_tiny_offsets() {
    for y in [1.7789e-11, -1.7789e-11] {
        let joined_path = open_joined_path_geometry("joinedPath", y);
        let offset_line = open_joined_path_geometry("offsetLine", y);
        let vertical = vertical_extension_control();
        let joined = find_line_intersections(&joined_path, &vertical, true).unwrap();
        let offset = find_line_intersections(&offset_line, &vertical, true).unwrap();

        assert!(joined.error.is_none());
        assert!(offset.error.is_none());
        assert_eq!(joined.intersections.len(), 1);
        assert_eq!(offset.intersections.len(), 1);
        let joined_hit = joined.intersections[0];
        let offset_hit = offset.intersections[0];
        assert!((joined_hit.x - offset_hit.x).abs() < 1e-12);
        assert!((joined_hit.y - offset_hit.y).abs() < 1e-12);
        assert!((joined_hit.x + 5.0).abs() < 1e-12);
        assert!((joined_hit.y - y).abs() < 1e-12);
    }
}

#[test]
fn issue1591_closed_joined_path_and_offset_line_do_not_receive_endpoint_extensions() {
    let closed_segments = json!([
        { "kind": "line", "start": { "x": 0.0, "y": 0.0 }, "end": { "x": 10.0, "y": 0.0 }, "length": 10.0 },
        { "kind": "line", "start": { "x": 10.0, "y": 0.0 }, "end": { "x": 10.0, "y": 10.0 }, "length": 10.0 },
        { "kind": "line", "start": { "x": 10.0, "y": 10.0 }, "end": { "x": 0.0, "y": 10.0 }, "length": 10.0 },
        { "kind": "line", "start": { "x": 0.0, "y": 10.0 }, "end": { "x": 0.0, "y": 0.0 }, "length": 10.0 }
    ]);
    let joined_path = json!({
        "kind": "joinedPath", "start": { "x": 0.0, "y": 0.0 },
        "end": { "x": 0.0, "y": 0.0 }, "segments": closed_segments.clone(),
        "closed": true, "length": 40.0
    });
    let offset_line = json!({
        "kind": "offsetLine", "start": { "x": 0.0, "y": 0.0 },
        "end": { "x": 0.0, "y": 0.0 }, "segments": closed_segments,
        "closed": true, "length": 40.0
    });
    let outside = json!({
        "kind": "line", "start": { "x": -1.0, "y": -1.0 },
        "end": { "x": -1.0, "y": 1.0 }, "length": 2.0
    });

    assert_eq!(
        find_line_intersections(&joined_path, &outside, true)
            .unwrap()
            .intersections
            .len(),
        0
    );
    assert_eq!(
        find_line_intersections(&offset_line, &outside, true)
            .unwrap()
            .intersections
            .len(),
        0
    );
}

#[test]
fn edge_trims_a_bezier_and_a_line() {
    let result = evaluate_document_input(EvaluationInput {
        inspection_selector: None,
        evaluation_order: None,
        geometry_input_targets: None,
        geometry_collection_nodes: None,
        geometry_value_program: None,
        module_materialization: None,
        property_bindings: None,
        condition_expressions: None,
        text_templates: None,
        text_property_bindings: None,
        transformation_recipes: None,
        source_statement_indices: None,
        elements: vec![
            free_point("start", "始点", 0.0, 0.0),
            free_point("end", "終点", 100.0, 0.0),
            free_point("c", "C", 50.0, -50.0),
            free_point("d", "D", 50.0, 50.0),
            arch_curve("curve", "曲線", "start", "end"),
            line("vline", "縦線", "c", "d"),
            element(json!({
                "id": "edge",
                "name": "エッジ",
                "type": "edge",
                "activity": "visible",
                "endpoint1": { "lineId": "curve", "endpointKey": "end" },
                "endpoint2": { "lineId": "vline", "endpointKey": "start" },
                "intersectionIndex": 0
            })),
        ],
        evaluation_limit_index: None,
        drawing_modifiers: None,
        scalar_expression_payload: None,
        scalar_program: None,
        binding_versions: None,
    });

    assert!(result.errors.is_empty());
    // The arch apex is at (50, 30); both trim there.
    let curve = geometry(&result, "curve");
    let moved_end = &curve["segments"].as_array().unwrap().last().unwrap()["end"];
    assert_close(moved_end["x"].as_f64().unwrap(), 50.0);
    assert_close(moved_end["y"].as_f64().unwrap(), 30.0);
    assert_close(
        geometry(&result, "vline")["start"]["x"].as_f64().unwrap(),
        50.0,
    );
    assert_close(
        geometry(&result, "vline")["start"]["y"].as_f64().unwrap(),
        30.0,
    );
}

#[test]
fn edge_trims_two_bezier_curves() {
    let result = evaluate_document_input(EvaluationInput {
        inspection_selector: None,
        evaluation_order: None,
        geometry_input_targets: None,
        geometry_collection_nodes: None,
        geometry_value_program: None,
        module_materialization: None,
        property_bindings: None,
        condition_expressions: None,
        text_templates: None,
        text_property_bindings: None,
        transformation_recipes: None,
        source_statement_indices: None,
        elements: vec![
            free_point("start", "始点", 0.0, 0.0),
            free_point("end", "終点", 100.0, 0.0),
            free_point("vstart", "縦始点", 50.0, -40.0),
            free_point("vend", "縦終点", 50.0, 80.0),
            arch_curve("curve", "曲線", "start", "end"),
            element(json!({
                "id": "vcurve",
                "name": "縦曲線",
                "type": "bezierCurve",
                "activity": "visible",
                "startPoint": { "mode": "reference", "pointId": "vstart" },
                "startHandleAngleDeg": 90,
                "startHandleLength": 40,
                "intermediatePoints": [],
                "endPoint": { "mode": "reference", "pointId": "vend" },
                "endHandleAngleDeg": 270,
                "endHandleLength": 40
            })),
            element(json!({
                "id": "edge",
                "name": "エッジ",
                "type": "edge",
                "activity": "visible",
                "endpoint1": { "lineId": "curve", "endpointKey": "end" },
                "endpoint2": { "lineId": "vcurve", "endpointKey": "start" },
                "intersectionIndex": 0
            })),
        ],
        evaluation_limit_index: None,
        drawing_modifiers: None,
        scalar_expression_payload: None,
        scalar_program: None,
        binding_versions: None,
    });

    assert!(result.errors.is_empty());
    // Both curves pass through (50, 30); the 2D-Newton corner lands there.
    let curve = geometry(&result, "curve");
    let vcurve = geometry(&result, "vcurve");
    let curve_end = &curve["segments"].as_array().unwrap().last().unwrap()["end"];
    let vcurve_start = &vcurve["segments"][0]["start"];
    assert_close_within(curve_end["x"].as_f64().unwrap(), 50.0, 1e-5);
    assert_close_within(curve_end["y"].as_f64().unwrap(), 30.0, 1e-5);
    assert_close_within(vcurve_start["x"].as_f64().unwrap(), 50.0, 1e-5);
    assert_close_within(vcurve_start["y"].as_f64().unwrap(), 30.0, 1e-5);
}

#[test]
fn edge_extends_a_bezier_along_its_handle_angle() {
    let result = evaluate_document_input(EvaluationInput {
        inspection_selector: None,
        evaluation_order: None,
        geometry_input_targets: None,
        geometry_collection_nodes: None,
        geometry_value_program: None,
        module_materialization: None,
        property_bindings: None,
        condition_expressions: None,
        text_templates: None,
        text_property_bindings: None,
        transformation_recipes: None,
        source_statement_indices: None,
        elements: vec![
            free_point("start", "始点", 0.0, 0.0),
            free_point("end", "終点", 50.0, 0.0),
            free_point("c", "C", 80.0, -20.0),
            free_point("d", "D", 80.0, 20.0),
            element(json!({
                "id": "curve",
                "name": "曲線",
                "type": "bezierCurve",
                "activity": "visible",
                "startPoint": { "mode": "reference", "pointId": "start" },
                "startHandleAngleDeg": 0,
                "startHandleLength": 15,
                "intermediatePoints": [],
                "endPoint": { "mode": "reference", "pointId": "end" },
                "endHandleAngleDeg": 0,
                "endHandleLength": 15
            })),
            line("vline", "縦線", "c", "d"),
            element(json!({
                "id": "edge",
                "name": "エッジ",
                "type": "edge",
                "activity": "visible",
                "endpoint1": { "lineId": "curve", "endpointKey": "end" },
                "endpoint2": { "lineId": "vline", "endpointKey": "start" },
                "intersectionIndex": 0
            })),
        ],
        evaluation_limit_index: None,
        drawing_modifiers: None,
        scalar_expression_payload: None,
        scalar_program: None,
        binding_versions: None,
    });

    assert!(result.errors.is_empty());
    // The straight end tangent (angle 0) extends to meet the vertical line at x = 80.
    let curve = geometry(&result, "curve");
    let moved_end = &curve["segments"].as_array().unwrap().last().unwrap()["end"];
    assert_close(moved_end["x"].as_f64().unwrap(), 80.0);
    assert_close(moved_end["y"].as_f64().unwrap(), 0.0);
    assert_close(
        geometry(&result, "vline")["start"]["x"].as_f64().unwrap(),
        80.0,
    );
}

#[test]
fn edge_reports_geometry_errors() {
    let same_line = evaluate_document_input(EvaluationInput {
        inspection_selector: None,
        evaluation_order: None,
        geometry_input_targets: None,
        geometry_collection_nodes: None,
        geometry_value_program: None,
        module_materialization: None,
        property_bindings: None,
        condition_expressions: None,
        text_templates: None,
        text_property_bindings: None,
        transformation_recipes: None,
        source_statement_indices: None,
        elements: vec![
            free_point("a", "A", 0.0, 0.0),
            free_point("b", "B", 100.0, 0.0),
            line("ab", "AB", "a", "b"),
            element(json!({
                "id": "edge",
                "name": "エッジ",
                "type": "edge",
                "activity": "visible",
                "endpoint1": { "lineId": "ab", "endpointKey": "end" },
                "endpoint2": { "lineId": "ab", "endpointKey": "start" },
                "intersectionIndex": 0
            })),
        ],
        evaluation_limit_index: None,
        drawing_modifiers: None,
        scalar_expression_payload: None,
        scalar_program: None,
        binding_versions: None,
    });
    assert!(same_line.errors[0].message.contains("同じ線"));

    let parallel = evaluate_document_input(EvaluationInput {
        inspection_selector: None,
        evaluation_order: None,

        geometry_input_targets: None,
        geometry_collection_nodes: None,
        geometry_value_program: None,
        module_materialization: None,
        property_bindings: None,
        condition_expressions: None,
        text_templates: None,
        text_property_bindings: None,
        transformation_recipes: None,
        source_statement_indices: None,
        elements: vec![
            free_point("a", "A", 0.0, 0.0),
            free_point("b", "B", 100.0, 0.0),
            free_point("c", "C", 0.0, 20.0),
            free_point("d", "D", 100.0, 20.0),
            line("ab", "AB", "a", "b"),
            line("cd", "CD", "c", "d"),
            element(json!({
                "id": "edge",
                "name": "エッジ",
                "type": "edge",
                "activity": "visible",
                "endpoint1": { "lineId": "ab", "endpointKey": "end" },
                "endpoint2": { "lineId": "cd", "endpointKey": "start" },
                "intersectionIndex": 0
            })),
        ],
        evaluation_limit_index: None,
        drawing_modifiers: None,
        scalar_expression_payload: None,
        scalar_program: None,
        binding_versions: None,
    });
    assert!(parallel.errors[0].message.contains("交点"));

    let invalid_index = evaluate_document_input(EvaluationInput {
        inspection_selector: None,
        evaluation_order: None,

        geometry_input_targets: None,
        geometry_collection_nodes: None,
        geometry_value_program: None,
        module_materialization: None,
        property_bindings: None,
        condition_expressions: None,
        text_templates: None,
        text_property_bindings: None,
        transformation_recipes: None,
        source_statement_indices: None,
        elements: vec![
            free_point("a", "A", 0.0, 0.0),
            free_point("b", "B", 100.0, 0.0),
            free_point("c", "C", 50.0, -20.0),
            free_point("d", "D", 50.0, 20.0),
            line("ab", "AB", "a", "b"),
            line("cd", "CD", "c", "d"),
            element(json!({
                "id": "edge",
                "name": "エッジ",
                "type": "edge",
                "activity": "visible",
                "endpoint1": { "lineId": "ab", "endpointKey": "end" },
                "endpoint2": { "lineId": "cd", "endpointKey": "start" },
                "intersectionIndex": 0.5
            })),
        ],
        evaluation_limit_index: None,
        drawing_modifiers: None,
        scalar_expression_payload: None,
        scalar_program: None,
        binding_versions: None,
    });
    assert!(invalid_index.errors[0].message.contains("0以上の整数"));
}

fn issue2923_offset_line(a: (f64, f64), b: (f64, f64), delta: (f64, f64)) -> serde_json::Value {
    let start = json!({"x":a.0+delta.0,"y":a.1+delta.1});
    let end = json!({"x":b.0+delta.0,"y":b.1+delta.1});
    let length = (b.0 - a.0).hypot(b.1 - a.1);
    json!({"kind":"offsetLine","start":start,"end":end,"length":length,"closed":false,
        "segments":[{"kind":"line","start":start,"end":end,"length":length}]})
}

#[test]
fn issue2923_edge_tangent_extensions_keep_a_single_finite_contact_after_translation() {
    for delta in [
        (0.0, 0.0),
        (116.25155969772146, -20.0),
        (116.35155969772146, -19.9),
        (-199.45, 217.89),
    ] {
        let first = issue2923_offset_line((0.0, 0.0), (3.0, 4.0), delta);
        let second = issue2923_offset_line((0.0, 0.0), (-3.0, -4.0), delta);
        for (a, b) in [(&first, &second), (&second, &first)] {
            let result = super::line_intersections::find_edge_intersections(a, b, true).unwrap();
            assert!(result.error.is_none(), "{delta:?} {:?}", result.error);
            assert_eq!(result.intersections.len(), 1);
            let contact = result.intersections[0];
            assert!((contact.x - delta.0).abs() < 1e-8);
            assert!((contact.y - delta.1).abs() < 1e-8);
            assert!(contact.line1_distance.abs() < 1e-8);
            assert!(contact.line2_distance.abs() < 1e-8);
        }
    }
}

#[test]
fn issue2923_edge_rejects_true_overlap_and_extension_only_overlap() {
    let first = issue2923_offset_line((0.0, 0.0), (3.0, 4.0), (0.0, 0.0));
    for (a, b) in [((1.5, 2.0), (4.5, 6.0)), ((6.0, 8.0), (9.0, 12.0))] {
        let second = issue2923_offset_line(a, b, (0.0, 0.0));
        assert!(
            super::line_intersections::find_edge_intersections(&first, &second, true)
                .unwrap()
                .error
                .is_some()
        );
    }
}

fn issue2923_offset_path(points: &[(f64, f64)], delta: (f64, f64)) -> serde_json::Value {
    let mut length = 0.0;
    let segments = points
        .windows(2)
        .map(|pair| {
            let a = pair[0];
            let b = pair[1];
            let segment = issue2923_offset_line(a, b, delta);
            length += segment["length"].as_f64().unwrap();
            segment["segments"][0].clone()
        })
        .collect::<Vec<_>>();
    json!({"kind":"offsetLine","start":segments[0]["start"],"end":segments.last().unwrap()["end"],"length":length,"closed":false,"segments":segments})
}

#[test]
fn issue2923_edge_keeps_isolated_extended_roots_and_distance_order() {
    for delta in [
        (0.0, 0.0),
        (116.25155969772146, -20.0),
        (116.35155969772146, -19.9),
        (-199.45, 217.89),
    ] {
        let first = issue2923_offset_path(&[(0.0, 0.0), (3.0, 4.0), (6.0, 4.0)], delta);
        let second = issue2923_offset_path(
            &[
                (0.0, 0.0),
                (-3.0, -4.0),
                (-3.0, -8.0),
                (10.0, -8.0),
                (10.0, 10.0),
            ],
            delta,
        );
        let finite =
            super::line_intersections::find_edge_intersections(&first, &second, false).unwrap();
        assert!(finite.error.is_none());
        assert_eq!(finite.intersections.len(), 1);
        let result =
            super::line_intersections::find_edge_intersections(&first, &second, true).unwrap();
        assert!(result.error.is_none(), "{delta:?} {:?}", result.error);
        assert_eq!(result.intersections.len(), 2);
        for (root, (x, y, d1, d2)) in result
            .intersections
            .iter()
            .zip([(0.0, 0.0, 0.0, 0.0), (10.0, 4.0, 12.0, 34.0)])
        {
            assert!((root.x - delta.0 - x).abs() < 1e-7);
            assert!((root.y - delta.1 - y).abs() < 1e-7);
            assert!((root.line1_distance - d1).abs() < 1e-7);
            assert!((root.line2_distance - d2).abs() < 1e-7);
        }
    }
}

#[test]
fn issue2923_edge_keeps_real_curved_offset_tangent_contact_under_translation() {
    let fixtures: serde_json::Value = serde_json::from_str(include_str!(
        "../../../test/fixtures/evaluation/issue2923TangentContact.json"
    ))
    .unwrap();
    for fixture in fixtures.as_array().unwrap() {
        for extensions in [false, true] {
            for swapped in [false, true] {
                let (a, b) = if swapped {
                    (&fixture["second"], &fixture["first"])
                } else {
                    (&fixture["first"], &fixture["second"])
                };
                let result =
                    super::line_intersections::find_edge_intersections(a, b, extensions).unwrap();
                assert!(result.error.is_none(), "{:?}", result.error);
                assert_eq!(result.intersections.len(), 1);
                let r = result.intersections[0];
                let station = fixture["secondStation"].as_f64().unwrap();
                assert!((r.x - fixture["contact"]["x"].as_f64().unwrap()).abs() < 1e-7);
                assert!((r.y - fixture["contact"]["y"].as_f64().unwrap()).abs() < 1e-7);
                assert!((r.line1_distance - if swapped { station } else { 0.0 }).abs() < 1e-3);
                assert!((r.line2_distance - if swapped { 0.0 } else { station }).abs() < 1e-3);
                let finite = super::line_intersections::find_edge_intersections(a, b, false)
                    .unwrap()
                    .intersections[0];
                assert!((r.line1_distance - finite.line1_distance).abs() < 1e-8);
                assert!((r.line2_distance - finite.line2_distance).abs() < 1e-8);
            }
        }
    }
}

#[test]
fn issue2923_edge_rejects_unrelated_overlap_even_with_a_finite_contact() {
    let a = issue2923_offset_path(&[(0.0, 0.0), (3.0, 4.0), (6.0, 4.0)], (0.0, 0.0));
    let b = issue2923_offset_path(
        &[
            (0.0, 0.0),
            (-3.0, -4.0),
            (-3.0, -8.0),
            (10.0, -8.0),
            (10.0, 4.0),
            (12.0, 4.0),
        ],
        (0.0, 0.0),
    );
    let finite = super::line_intersections::find_edge_intersections(&a, &b, false).unwrap();
    assert!(finite.error.is_none());
    assert_eq!(finite.intersections.len(), 1);
    assert!(
        super::line_intersections::find_edge_intersections(&a, &b, true)
            .unwrap()
            .error
            .is_some()
    );
    let a = issue2923_offset_line((0.0, 0.0), (10.0, 0.0), (0.0, 0.0));
    let b = issue2923_offset_line((0.0, 1.0), (10.0, 1.0), (0.0, 0.0));
    let result = super::line_intersections::find_edge_intersections(&a, &b, true).unwrap();
    assert!(result.error.is_none());
    assert!(result.intersections.is_empty());
}

#[test]
fn issue2923_edge_retains_isolated_extension_roots_near_suppressed_overlap_boundaries() {
    for gap in [5e-6, 2e-5] {
        let a = issue2923_offset_path(
            &[
                (0.0, 0.0),
                (2.0, 0.0),
                (2.0, 1.0),
                (-2.0, 1.0),
                (-2.0, gap),
                (-3.0, gap),
            ],
            (0.0, 0.0),
        );
        let b = issue2923_offset_path(
            &[
                (0.0, 0.0),
                (-10.0, 0.0),
                (-10.0, 1.0),
                (-5.0, 1.0),
                (-5.0, gap),
                (-4.0, 1.0),
            ],
            (0.0, 0.0),
        );
        let result = super::line_intersections::find_edge_intersections(&a, &b, true).unwrap();
        assert!(result.error.is_none(), "{gap} {:?}", result.error);
        assert_eq!(result.intersections.len(), 3);
        for (x, y) in [(-10.0, gap), (-5.0, gap), (0.0, 0.0)] {
            assert!(result
                .intersections
                .iter()
                .any(|p| (p.x - x).abs() < 1e-9 && (p.y - y).abs() < 1e-9));
        }
    }
}
#[test]
fn issue2923_edge_preserves_represented_oblique_tiny_straight_intervals() {
    for sep in [2e-10, 5e-10, 1e-9] {
        for origin in [0.0, 1000.0, 1e6] {
            let delta = (origin, origin);
            let a = issue2923_offset_line((0.0, 0.0), (10.0, 10.0), delta);
            let parallel = issue2923_offset_line((0.0, sep), (10.0, 10.0 + sep), delta);
            let overlap = issue2923_offset_line((10.0 - sep, 10.0 - sep), (20.0, 20.0), delta);
            let gap = issue2923_offset_line((10.0 + sep, 10.0 + sep), (20.0, 20.0), delta);
            let touch = issue2923_offset_line((10.0, 10.0), (20.0, 20.0), delta);
            for swapped in [false, true] {
                let run = |b: &Value, extensions| {
                    if swapped {
                        super::line_intersections::find_edge_intersections(b, &a, extensions)
                            .unwrap()
                    } else {
                        super::line_intersections::find_edge_intersections(&a, b, extensions)
                            .unwrap()
                    }
                };
                let result = run(&parallel, true);
                assert!(
                    result.error.is_none() && result.intersections.is_empty(),
                    "{sep} {origin} {:?} {}",
                    result.error,
                    result.intersections.len()
                );
                assert!(run(&overlap, false).error.is_some());
                let result = run(&gap, false);
                assert!(result.error.is_none() && result.intersections.is_empty());
                assert!(run(&gap, true).error.is_some());
                let result = run(&touch, true);
                assert!(result.error.is_none() && result.intersections.len() == 1);
            }
        }
    }
}
