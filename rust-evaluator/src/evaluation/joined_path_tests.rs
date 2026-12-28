use super::edge_extend_test_support::*;
use super::*;
use serde_json::json;
use std::collections::{HashMap, HashSet};

#[test]
fn evaluates_ordered_joined_paths_with_reversal_and_closed_validation() {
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
            free_point("b", "B", 10.0, 0.0),
            free_point("c", "C", 10.0, 10.0),
            free_point("d", "D", 20.0, 0.0),
            line("first", "First", "a", "b"),
            line("backward", "Backward", "d", "b"),
            element(json!({
                "id": "joined",
                "name": "Joined",
                "type": "joinedPath",
                "activity": "visible",
                "pathIds": ["first", "backward"],
                "closed": false
            })),
            line("bc", "BC", "b", "c"),
            line("ca", "CA", "c", "a"),
            element(json!({
                "id": "closed",
                "name": "Closed",
                "type": "joinedPath",
                "activity": "visible",
                "pathIds": ["first", "bc", "ca"],
                "closed": true
            })),
            element(json!({
                "id": "duplicates",
                "name": "Duplicates",
                "type": "joinedPath",
                "activity": "visible",
                "pathIds": ["first", "first"],
                "closed": false
            })),
        ],
        evaluation_limit_index: None,
        drawing_modifiers: None,
        scalar_expression_payload: None,
        scalar_program: None,
        binding_versions: None,
    });

    let joined = geometry(&result, "joined");
    assert_eq!(joined["kind"], json!("joinedPath"));
    assert_eq!(joined["pathIds"], json!(["first", "backward"]));
    assert_eq!(joined["segments"][1]["start"]["x"], json!(10.0));
    assert_eq!(joined["segments"][1]["end"]["x"], json!(20.0));
    assert_eq!(
        geometry(&result, "closed")["segments"]
            .as_array()
            .unwrap()
            .len(),
        3
    );
    assert_eq!(
        geometry(&result, "duplicates")["pathIds"],
        json!(["first", "first"])
    );
    assert_eq!(
        geometry(&result, "duplicates")["segments"]
            .as_array()
            .unwrap()
            .len(),
        2
    );
}

#[test]
fn reverses_only_the_first_path_after_authored_orientation_fails() {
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
            free_point("open_start", "Open Start", 10.0, 0.0),
            free_point("open_zero", "Open Zero", 0.0, 0.0),
            free_point("open_middle", "Open Middle", 20.0, 0.0),
            free_point("open_end", "Open End", 30.0, 0.0),
            free_point("two_start", "Two Start", 10.0, 10.0),
            free_point("two_zero", "Two Zero", 0.0, 10.0),
            free_point("two_end", "Two End", 20.0, 10.0),
            free_point("reverse_start", "Reverse Start", 10.0, 20.0),
            free_point("reverse_zero", "Reverse Zero", 0.0, 20.0),
            free_point("reverse_middle", "Reverse Middle", 20.0, 20.0),
            free_point("reverse_end", "Reverse End", 30.0, 20.0),
            free_point("triangle_start", "Triangle Start", 10.0, 40.0),
            free_point("triangle_zero", "Triangle Zero", 0.0, 40.0),
            free_point("triangle_top", "Triangle Top", 10.0, 50.0),
            free_point("ambiguous_start", "Ambiguous Start", 0.0, 60.0),
            free_point("ambiguous_end", "Ambiguous End", 10.0, 60.0),
            line("open_a", "Open A", "open_start", "open_zero"),
            line("open_b", "Open B", "open_start", "open_middle"),
            line("open_c", "Open C", "open_middle", "open_end"),
            line("two_a", "Two A", "two_start", "two_zero"),
            line("two_b", "Two B", "two_start", "two_end"),
            line("reverse_a", "Reverse A", "reverse_start", "reverse_zero"),
            line("reverse_b", "Reverse B", "reverse_middle", "reverse_start"),
            line("reverse_c", "Reverse C", "reverse_end", "reverse_middle"),
            line(
                "triangle_a",
                "Triangle A",
                "triangle_start",
                "triangle_zero",
            ),
            line("triangle_b", "Triangle B", "triangle_start", "triangle_top"),
            line("triangle_c", "Triangle C", "triangle_top", "triangle_zero"),
            line(
                "ambiguous_a",
                "Ambiguous A",
                "ambiguous_start",
                "ambiguous_end",
            ),
            line(
                "ambiguous_b",
                "Ambiguous B",
                "ambiguous_end",
                "ambiguous_start",
            ),
            element(
                json!({ "id": "open_three", "name": "Open Three", "type": "joinedPath", "activity": "visible", "pathIds": ["open_a", "open_b", "open_c"], "closed": false }),
            ),
            element(
                json!({ "id": "two", "name": "Two", "type": "joinedPath", "activity": "visible", "pathIds": ["two_a", "two_b"], "closed": false }),
            ),
            element(
                json!({ "id": "start_to_end", "name": "Start To End", "type": "joinedPath", "activity": "visible", "pathIds": ["reverse_a", "reverse_b", "reverse_c"], "closed": false }),
            ),
            element(
                json!({ "id": "triangle", "name": "Triangle", "type": "joinedPath", "activity": "visible", "pathIds": ["triangle_a", "triangle_b", "triangle_c"], "closed": true }),
            ),
            element(
                json!({ "id": "ambiguous", "name": "Ambiguous", "type": "joinedPath", "activity": "visible", "pathIds": ["ambiguous_a", "ambiguous_b"], "closed": false }),
            ),
        ],
        evaluation_limit_index: None,
        drawing_modifiers: None,
        scalar_expression_payload: None,
        scalar_program: None,
        binding_versions: None,
    });

    assert!(
        result.errors.is_empty(),
        "unexpected diagnostics: {:?}",
        result.errors
    );
    assert_eq!(
        geometry(&result, "open_three")["pathIds"],
        json!(["open_a", "open_b", "open_c"])
    );
    assert_eq!(geometry(&result, "open_three")["length"], json!(30.0));
    assert_eq!(geometry(&result, "open_three")["closed"], json!(false));
    assert_eq!(
        geometry(&result, "open_three")["segments"]
            .as_array()
            .unwrap()
            .len(),
        3
    );
    assert_eq!(
        geometry(&result, "open_three")["segments"][0]["start"]["x"],
        json!(0.0)
    );
    assert_eq!(
        geometry(&result, "open_three")["segments"][0]["start"]["y"],
        json!(0.0)
    );
    assert_eq!(
        geometry(&result, "open_three")["segments"][2]["end"]["x"],
        json!(30.0)
    );
    assert_eq!(
        geometry(&result, "open_three")["segments"][2]["end"]["y"],
        json!(0.0)
    );
    assert_eq!(geometry(&result, "two")["length"], json!(20.0));
    assert_eq!(
        geometry(&result, "start_to_end")["segments"][1]["start"]["x"],
        json!(10.0)
    );
    assert_eq!(
        geometry(&result, "start_to_end")["segments"][2]["end"]["x"],
        json!(30.0)
    );
    assert_eq!(geometry(&result, "triangle")["start"]["x"], json!(0.0));
    assert_eq!(geometry(&result, "triangle")["start"]["y"], json!(40.0));
    assert_eq!(geometry(&result, "triangle")["end"]["x"], json!(0.0));
    assert_eq!(geometry(&result, "triangle")["end"]["y"], json!(40.0));
    assert_eq!(geometry(&result, "triangle")["closed"], json!(true));
    assert_eq!(
        geometry(&result, "triangle")["segments"]
            .as_array()
            .unwrap()
            .len(),
        3
    );
    assert_close(
        geometry(&result, "triangle")["length"].as_f64().unwrap(),
        20.0 + 200.0_f64.sqrt(),
    );
    assert_eq!(
        geometry(&result, "ambiguous")["segments"][0]["start"]["x"],
        json!(0.0)
    );
    assert_eq!(
        geometry(&result, "ambiguous")["segments"][0]["end"]["x"],
        json!(10.0)
    );
    assert_eq!(geometry(&result, "open_a")["start"]["x"], json!(10.0));
    assert_eq!(geometry(&result, "open_a")["end"]["x"], json!(0.0));
    assert_eq!(
        geometry(&result, "open_three")["start"]["elementId"],
        json!("open_zero")
    );
    assert_eq!(
        geometry(&result, "open_three")["end"]["elementId"],
        json!("open_end")
    );
}

#[test]
fn first_path_retry_uses_shared_epsilon_without_snapping() {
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
            free_point("a_start", "A Start", 10.0, 30.0),
            free_point("a_end", "A End", 0.0, 30.0),
            free_point("inside_start", "Inside Start", 10.0 + 0.5e-9, 30.0),
            free_point("outside_start", "Outside Start", 10.0 + 1.5e-9, 30.0),
            free_point("tail_end", "Tail End", 20.0, 30.0),
            line("first", "First", "a_start", "a_end"),
            line("inside", "Inside", "inside_start", "tail_end"),
            line("outside", "Outside", "outside_start", "tail_end"),
            element(
                json!({ "id": "inside_join", "name": "Inside Join", "type": "joinedPath", "activity": "visible", "pathIds": ["first", "inside"], "closed": false }),
            ),
            element(
                json!({ "id": "outside_join", "name": "Outside Join", "type": "joinedPath", "activity": "visible", "pathIds": ["first", "outside"], "closed": false }),
            ),
        ],
        evaluation_limit_index: None,
        drawing_modifiers: None,
        scalar_expression_payload: None,
        scalar_program: None,
        binding_versions: None,
    });

    assert_eq!(result.errors.len(), 1);
    assert!(result.errors[0].message.contains("接続していません"));
    assert!(geometry_missing(&result, "outside_join"));
    let inside = geometry(&result, "inside_join");
    assert_eq!(inside["start"]["x"], json!(0.0));
    assert_eq!(inside["start"]["y"], json!(30.0));
    assert_eq!(inside["segments"][1]["start"]["x"], json!(10.0 + 0.5e-9));
    assert_eq!(geometry(&result, "first")["start"]["x"], json!(10.0));
    assert_eq!(geometry(&result, "first")["end"]["x"], json!(0.0));
}

#[test]
fn retries_first_path_when_only_authored_closure_fails() {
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
            free_point("a_start", "A Start", 0.0, 160.0),
            free_point("a_end", "A End", 1.5e-9, 160.0),
            free_point("b_start", "B Start", 0.75e-9, 160.0),
            free_point("b_end", "B End", 2.0e-9, 160.0),
            line("a", "A", "a_start", "a_end"),
            line("b", "B", "b_start", "b_end"),
            element(
                json!({ "id": "open", "name": "Open", "type": "joinedPath", "activity": "visible", "pathIds": ["a", "b"], "closed": false }),
            ),
            element(
                json!({ "id": "closed", "name": "Closed", "type": "joinedPath", "activity": "visible", "pathIds": ["a", "b"], "closed": true }),
            ),
        ],
        evaluation_limit_index: None,
        drawing_modifiers: None,
        scalar_expression_payload: None,
        scalar_program: None,
        binding_versions: None,
    });

    assert!(
        result.errors.is_empty(),
        "unexpected diagnostics: {:?}",
        result.errors
    );
    let open = geometry(&result, "open");
    assert_eq!(open["closed"], json!(false));
    assert_eq!(open["segments"].as_array().unwrap().len(), 2);
    assert_eq!(open["segments"][0]["start"]["x"], json!(0.0));
    assert_eq!(open["segments"][0]["start"]["y"], json!(160.0));
    assert_eq!(open["segments"][0]["end"]["x"], json!(1.5e-9));
    assert_eq!(open["segments"][0]["end"]["y"], json!(160.0));
    assert_eq!(open["segments"][1]["start"]["x"], json!(0.75e-9));
    assert_eq!(open["segments"][1]["start"]["y"], json!(160.0));
    assert_eq!(open["segments"][1]["end"]["x"], json!(2.0e-9));
    assert_eq!(open["segments"][1]["end"]["y"], json!(160.0));
    assert_eq!(open["start"]["y"], json!(160.0));
    assert_eq!(open["end"]["y"], json!(160.0));
    assert!((open["length"].as_f64().unwrap() - 2.75e-9).abs() < 1e-24);

    let closed = geometry(&result, "closed");
    assert_eq!(closed["closed"], json!(true));
    assert_eq!(closed["start"]["x"], json!(1.5e-9));
    assert_eq!(closed["start"]["y"], json!(160.0));
    assert_eq!(closed["end"]["x"], json!(2.0e-9));
    assert_eq!(closed["end"]["y"], json!(160.0));
    assert_eq!(closed["segments"].as_array().unwrap().len(), 2);
    assert_eq!(closed["segments"][0]["start"]["x"], json!(1.5e-9));
    assert_eq!(closed["segments"][0]["start"]["y"], json!(160.0));
    assert_eq!(closed["segments"][0]["end"]["x"], json!(0.0));
    assert_eq!(closed["segments"][0]["end"]["y"], json!(160.0));
    assert_eq!(closed["segments"][1]["start"]["x"], json!(0.75e-9));
    assert_eq!(closed["segments"][1]["start"]["y"], json!(160.0));
    assert_eq!(closed["segments"][1]["end"]["x"], json!(2.0e-9));
    assert_eq!(closed["segments"][1]["end"]["y"], json!(160.0));
    assert!((closed["length"].as_f64().unwrap() - 2.75e-9).abs() < 1e-24);

    assert_eq!(geometry(&result, "a")["start"]["x"], json!(0.0));
    assert_eq!(geometry(&result, "a")["start"]["y"], json!(160.0));
    assert_eq!(geometry(&result, "a")["end"]["x"], json!(1.5e-9));
    assert_eq!(geometry(&result, "a")["end"]["y"], json!(160.0));
    assert_eq!(geometry(&result, "b")["start"]["x"], json!(0.75e-9));
    assert_eq!(geometry(&result, "b")["start"]["y"], json!(160.0));
    assert_eq!(geometry(&result, "b")["end"]["x"], json!(2.0e-9));
    assert_eq!(geometry(&result, "b")["end"]["y"], json!(160.0));
}

#[test]
fn reverses_first_bezier_arc_and_multi_primitive_path_with_independent_results() {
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
            free_point("curve_start", "Curve Start", 10.0, 0.0),
            free_point("curve_end", "Curve End", 0.0, 0.0),
            free_point("curve_next", "Curve Next", 20.0, 0.0),
            free_point("arc_center", "Arc Center", 0.0, 100.0),
            free_point("arc_tail_start", "Arc Tail Start", 0.0, 110.0),
            free_point("arc_tail_end", "Arc Tail End", 0.0, 120.0),
            free_point("multi_start", "Multi Start", 10.0, 200.0),
            free_point("multi_middle", "Multi Middle", 10.0, 210.0),
            free_point("multi_end", "Multi End", 0.0, 210.0),
            free_point("multi_tail_end", "Multi Tail End", 20.0, 200.0),
            element(json!({
                "id": "curve", "name": "Curve", "type": "bezierCurve", "activity": "visible",
                "startPoint": { "mode": "reference", "pointId": "curve_start" },
                "startHandleAngleDeg": 180.0, "startHandleLength": 2.0, "intermediatePoints": [],
                "endPoint": { "mode": "reference", "pointId": "curve_end" },
                "endHandleAngleDeg": 180.0, "endHandleLength": 3.0
            })),
            line("curve_tail", "Curve Tail", "curve_start", "curve_next"),
            element(json!({
                "id": "arc", "name": "Arc", "type": "arcLine", "activity": "visible",
                "centerPoint": { "mode": "reference", "pointId": "arc_center" },
                "radius": 10.0, "startAngleDeg": 90.0, "endAngleDeg": 0.0, "direction": "clockwise"
            })),
            line("arc_tail", "Arc Tail", "arc_tail_start", "arc_tail_end"),
            element(json!({
                "id": "multi", "name": "Multi", "type": "polyline", "activity": "visible",
                "points": [
                    { "mode": "reference", "pointId": "multi_start" },
                    { "mode": "reference", "pointId": "multi_middle" },
                    { "mode": "reference", "pointId": "multi_end" }
                ], "closed": false
            })),
            line("multi_tail", "Multi Tail", "multi_start", "multi_tail_end"),
            element(
                json!({ "id": "curve_join", "name": "Curve Join", "type": "joinedPath", "activity": "visible", "pathIds": ["curve", "curve_tail"], "closed": false }),
            ),
            element(
                json!({ "id": "arc_join", "name": "Arc Join", "type": "joinedPath", "activity": "visible", "pathIds": ["arc", "arc_tail"], "closed": false }),
            ),
            element(
                json!({ "id": "multi_join", "name": "Multi Join", "type": "joinedPath", "activity": "visible", "pathIds": ["multi", "multi_tail"], "closed": false }),
            ),
        ],
        evaluation_limit_index: None,
        drawing_modifiers: None,
        scalar_expression_payload: None,
        scalar_program: None,
        binding_versions: None,
    });

    assert!(
        result.errors.is_empty(),
        "unexpected diagnostics: {:?}",
        result.errors
    );
    let curve_join = geometry(&result, "curve_join");
    assert_eq!(curve_join["start"]["x"], json!(0.0));
    assert_eq!(curve_join["start"]["y"], json!(0.0));
    assert_eq!(curve_join["end"]["x"], json!(20.0));
    assert_eq!(curve_join["end"]["y"], json!(0.0));
    assert_eq!(curve_join["length"], json!(20.0));
    assert_eq!(curve_join["startTangentAngleDeg"], json!(0.0));
    assert_eq!(curve_join["endTangentAngleDeg"], json!(180.0));
    assert_eq!(curve_join["segments"][0]["control1"]["x"], json!(3.0));
    assert_close(
        curve_join["segments"][0]["control1"]["y"].as_f64().unwrap(),
        0.0,
    );
    assert_eq!(curve_join["segments"][0]["control2"]["x"], json!(8.0));
    assert_close(
        curve_join["segments"][0]["control2"]["y"].as_f64().unwrap(),
        0.0,
    );
    assert_eq!(curve_join["segments"][0]["end"]["x"], json!(10.0));
    assert_eq!(
        geometry(&result, "curve")["segments"][0]["control1"]["x"],
        json!(8.0)
    );
    assert_eq!(
        geometry(&result, "curve")["segments"][0]["control2"]["x"],
        json!(3.0)
    );

    let arc_join = geometry(&result, "arc_join");
    assert_eq!(arc_join["start"]["x"], json!(10.0));
    assert_eq!(arc_join["start"]["y"], json!(100.0));
    assert_eq!(arc_join["end"]["x"], json!(0.0));
    assert_eq!(arc_join["end"]["y"], json!(120.0));
    assert_close(
        arc_join["length"].as_f64().unwrap(),
        10.0 + 5.0 * std::f64::consts::PI,
    );
    assert_eq!(arc_join["startTangentAngleDeg"], json!(90.0));
    assert_eq!(arc_join["endTangentAngleDeg"], json!(270.0));
    assert_eq!(arc_join["segments"][0]["startAngleDeg"], json!(0.0));
    assert_eq!(arc_join["segments"][0]["sweepAngleDeg"], json!(90.0));
    assert_close(
        arc_join["segments"][0]["length"].as_f64().unwrap(),
        5.0 * std::f64::consts::PI,
    );
    assert_eq!(arc_join["segments"][0]["start"]["x"], json!(10.0));
    assert_eq!(arc_join["segments"][0]["start"]["y"], json!(100.0));
    assert_close(arc_join["segments"][0]["end"]["x"].as_f64().unwrap(), 0.0);
    assert_eq!(arc_join["segments"][0]["end"]["y"], json!(110.0));
    assert_eq!(geometry(&result, "arc")["sweepAngleDeg"], json!(-90.0));

    let multi_join = geometry(&result, "multi_join");
    assert_eq!(multi_join["start"]["x"], json!(0.0));
    assert_eq!(multi_join["start"]["y"], json!(210.0));
    assert_eq!(multi_join["end"]["x"], json!(20.0));
    assert_eq!(multi_join["end"]["y"], json!(200.0));
    assert_eq!(multi_join["length"], json!(30.0));
    assert_eq!(multi_join["startTangentAngleDeg"], json!(0.0));
    assert_eq!(multi_join["endTangentAngleDeg"], json!(180.0));
    assert_eq!(multi_join["segments"].as_array().unwrap().len(), 3);
    assert_eq!(multi_join["segments"][0]["start"]["x"], json!(0.0));
    assert_eq!(multi_join["segments"][0]["start"]["y"], json!(210.0));
    assert_eq!(multi_join["segments"][1]["end"]["x"], json!(10.0));
    assert_eq!(multi_join["segments"][1]["end"]["y"], json!(200.0));
    assert_eq!(multi_join["segments"][2]["start"]["x"], json!(10.0));
    assert_eq!(multi_join["segments"][2]["start"]["y"], json!(200.0));
    assert_eq!(
        geometry(&result, "multi")["segments"][0]["start"]["x"],
        json!(10.0)
    );
    assert_eq!(
        geometry(&result, "multi")["segments"][1]["end"]["x"],
        json!(0.0)
    );
}

#[test]
fn joined_path_consumes_its_compiler_selected_drawable_stage_snapshot() {
    let owner = "owner".to_owned();
    let joined = json!({
        "id": "joined",
        "name": "Joined",
        "type": "joinedPath",
        "activity": "visible",
        "pathIds": [owner],
        "closed": false
    });
    let final_geometry = json!({
        "kind": "line",
        "elementId": owner,
        "name": "Owner",
        "start": { "x": 0.0, "y": 50.0 },
        "end": { "x": 10.0, "y": 50.0 },
        "length": 10.0
    });
    let shifted_geometry = json!({
        "kind": "line",
        "elementId": owner,
        "name": "Owner",
        "start": { "x": 0.0, "y": 20.0 },
        "end": { "x": 10.0, "y": 20.0 },
        "length": 10.0
    });
    let mut state = EvaluationState {
        generated_read_availability: Default::default(),
        actual_reads: Default::default(),
        local_loop_inspection: None,
        effective_style: Default::default(),
        elements: vec![
            element(json!({ "id": owner, "name": "Owner", "type": "line" })),
            joined.clone(),
        ],
        elements_by_id: HashMap::from([(owner.clone(), 0), ("joined".to_owned(), 1)]),
        drawing_modifiers: json!([]),
        group_states: HashMap::new(),
        computed_geometry: HashMap::from([(owner.clone(), final_geometry)]),
        mirror_copy_previews: HashMap::new(),
        mirror_copy_preview_order: Vec::new(),
        base_transformation_geometry: HashMap::new(),
        transformation_stage_geometry: HashMap::from([(
            "owner\0*\0shifted".to_owned(),
            shifted_geometry,
        )]),
        completed_transformation_recipe_indices: HashSet::new(),
        completed_transformation_targets: HashMap::new(),
        transformation_dependency_plans: None,
        computed_geometry_order: Vec::new(),
        computed_geometry_values: HashMap::new(),
        explicit_none_geometry_values: Default::default(),
        lazy_geometry_value_programs: HashMap::new(),
        geometry_input_targets: HashMap::from([(
            "joined".to_owned(),
            HashMap::from([(
                "pathIds".to_owned(),
                vec![GeometryInputTarget::Drawable {
                    element_id: owner,
                    geometry_type: "line".to_owned(),
                    point_key: None,
                    stage_path: Some(vec!["shifted".to_owned()]),
                }],
            )]),
        )]),
        geometry_collection_nodes: HashMap::new(),
        geometry_frame_map_sources: None,
        optional_geometry_iteration_sources: Default::default(),
        explicit_none_geometry_binders: std::collections::HashSet::new(),
        geometry_match_scalar_bindings: Default::default(),
        geometry_value_binders: HashMap::new(),
        loop_member_frames: Default::default(),
        generated_input_values: Default::default(),
        for_group_generated_rows: Vec::new(),
        for_group_expected_occurrence_count_by_template_id: HashMap::new(),
        scoped_generated_expected_counts: Default::default(),
        schedule_journal: None,
        pre_mutation_geometry: HashMap::new(),
        consumed_geometry_inputs: HashMap::new(),
        generated_occurrence_input_inspection: None,
        geometry_mutation_executions: Vec::new(),
        condition_evaluation_traces: Default::default(),
        instance_base_geometry: HashMap::new(),
        errors: Vec::new(),
        geometry_value_errors: Vec::new(),
        retired_geometry_value_errors: Vec::new(),
        inactive_geometry_value_instance_paths: Vec::new(),
        warnings: Vec::new(),
    };

    super::joined_path_evaluator::evaluate_joined_path(&joined, &mut state);

    assert!(state.errors.is_empty());
    let geometry = state
        .computed_geometry
        .get("joined")
        .expect("joined geometry");
    assert_eq!(geometry["start"]["y"], json!(20.0));
    assert_eq!(geometry["end"]["y"], json!(20.0));
    assert_eq!(geometry["length"], json!(10.0));
}

#[test]
fn uses_shared_epsilon_and_preserves_authored_bezier_orientation_on_a_tie() {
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
            free_point("b", "B", 10.0, 0.0),
            free_point("inside", "Inside", 10.0 + 0.5e-9, 0.0),
            free_point("outside", "Outside", 10.0 + 1.5e-9, 0.0),
            free_point("inside_end", "Inside End", 10.0 + 0.5e-9, 10.0),
            free_point("outside_end", "Outside End", 10.0 + 1.5e-9, 10.0),
            free_point("curve_start", "Curve Start", 0.0, 10.0),
            line("first", "First", "a", "b"),
            line("inside_line", "Inside Line", "inside", "inside_end"),
            line("outside_line", "Outside Line", "outside", "outside_end"),
            arch_curve("reversed_curve", "Reversed Curve", "curve_start", "b"),
            arch_curve("tie_curve", "Tie Curve", "inside", "inside_end"),
            element(json!({
                "id": "inside_join",
                "name": "Inside Join",
                "type": "joinedPath",
                "activity": "visible",
                "pathIds": ["first", "inside_line"],
                "closed": false
            })),
            element(json!({
                "id": "outside_join",
                "name": "Outside Join",
                "type": "joinedPath",
                "activity": "visible",
                "pathIds": ["first", "outside_line"],
                "closed": false
            })),
            element(json!({
                "id": "reversed_join",
                "name": "Reversed Join",
                "type": "joinedPath",
                "activity": "visible",
                "pathIds": ["first", "reversed_curve"],
                "closed": false
            })),
            element(json!({
                "id": "tie_join",
                "name": "Tie Join",
                "type": "joinedPath",
                "activity": "visible",
                "pathIds": ["first", "tie_curve"],
                "closed": false
            })),
        ],
        evaluation_limit_index: None,
        drawing_modifiers: None,
        scalar_expression_payload: None,
        scalar_program: None,
        binding_versions: None,
    });

    assert!(!geometry_missing(&result, "inside_join"));
    assert!(geometry_missing(&result, "outside_join"));

    let reversed_curve = &geometry(&result, "reversed_curve")["segments"][0];
    let reversed_join = &geometry(&result, "reversed_join")["segments"][1];
    assert_eq!(reversed_join["start"], reversed_curve["end"]);
    assert_eq!(reversed_join["control1"], reversed_curve["control2"]);
    assert_eq!(reversed_join["control2"], reversed_curve["control1"]);
    assert_eq!(reversed_join["end"], reversed_curve["start"]);

    let tie_curve = &geometry(&result, "tie_curve")["segments"][0];
    let tie_join = &geometry(&result, "tie_join")["segments"][1];
    assert_eq!(tie_join["start"], tie_curve["start"]);
    assert_eq!(tie_join["control1"], tie_curve["control1"]);
    assert_eq!(tie_join["control2"], tie_curve["control2"]);
    assert_eq!(tie_join["end"], tie_curve["end"]);
}

#[test]
fn reverses_directed_arcs_broad_paths_and_nested_joined_paths_exactly() {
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
            free_point("b", "B", 10.0, 0.0),
            free_point("center", "Center", 0.0, 0.0),
            free_point("broad_start", "Broad Start", 20.0, 0.0),
            free_point("broad_middle", "Broad Middle", 10.0, 0.0),
            free_point("prefix_start", "Prefix Start", -10.0, 0.0),
            line("first", "First", "a", "b"),
            element(json!({
                "id": "degenerate",
                "name": "Degenerate",
                "type": "polyline",
                "activity": "visible",
                "points": [
                    { "mode": "reference", "pointId": "a" },
                    { "mode": "reference", "pointId": "a" },
                    { "mode": "reference", "pointId": "b" },
                    { "mode": "reference", "pointId": "b" }
                ],
                "closed": false
            })),
            element(json!({
                "id": "zero",
                "name": "Zero",
                "type": "polyline",
                "activity": "visible",
                "points": [
                    { "mode": "reference", "pointId": "a" },
                    { "mode": "reference", "pointId": "a" }
                ],
                "closed": false
            })),
            element(json!({
                "id": "arc",
                "name": "Arc",
                "type": "arcLine",
                "activity": "visible",
                "centerPoint": { "mode": "reference", "pointId": "center" },
                "radius": 10.0,
                "startAngleDeg": 90.0,
                "endAngleDeg": 0.0,
                "direction": "clockwise"
            })),
            element(json!({
                "id": "broad",
                "name": "Broad",
                "type": "polyline",
                "activity": "visible",
                "points": [
                    { "mode": "reference", "pointId": "broad_start" },
                    { "mode": "reference", "pointId": "broad_middle" },
                    { "mode": "reference", "pointId": "b" }
                ],
                "closed": false
            })),
            line("nested_a", "Nested A", "broad_middle", "a"),
            line("nested_b", "Nested B", "broad_start", "broad_middle"),
            line("prefix", "Prefix", "prefix_start", "a"),
            element(json!({
                "id": "nested",
                "name": "Nested",
                "type": "joinedPath",
                "activity": "visible",
                "pathIds": ["nested_b", "nested_a"],
                "closed": false
            })),
            element(json!({
                "id": "arc_join",
                "name": "Arc Join",
                "type": "joinedPath",
                "activity": "visible",
                "pathIds": ["first", "arc"],
                "closed": false
            })),
            element(json!({
                "id": "broad_join",
                "name": "Broad Join",
                "type": "joinedPath",
                "activity": "visible",
                "pathIds": ["first", "broad"],
                "closed": false
            })),
            element(json!({
                "id": "nested_join",
                "name": "Nested Join",
                "type": "joinedPath",
                "activity": "visible",
                "pathIds": ["prefix", "nested"],
                "closed": false
            })),
            element(json!({
                "id": "degenerate_join",
                "name": "Degenerate Join",
                "type": "joinedPath",
                "activity": "visible",
                "pathIds": ["degenerate"],
                "closed": false
            })),
            element(json!({
                "id": "zero_join",
                "name": "Zero Join",
                "type": "joinedPath",
                "activity": "visible",
                "pathIds": ["zero"],
                "closed": false
            })),
        ],
        evaluation_limit_index: None,
        drawing_modifiers: None,
        scalar_expression_payload: None,
        scalar_program: None,
        binding_versions: None,
    });

    let arc_segment = &geometry(&result, "arc_join")["segments"][1];
    assert_eq!(arc_segment["startAngleDeg"], json!(0.0));
    assert_eq!(arc_segment["sweepAngleDeg"], json!(90.0));
    assert_close(arc_segment["start"]["x"].as_f64().unwrap(), 10.0);
    assert_close(arc_segment["end"]["y"].as_f64().unwrap(), 10.0);

    let broad_source = geometry(&result, "broad")["segments"].as_array().unwrap();
    let broad_join = geometry(&result, "broad_join")["segments"]
        .as_array()
        .unwrap();
    for (source, actual) in broad_source.iter().rev().zip(broad_join.iter().skip(1)) {
        assert_eq!(actual["kind"], json!("line"));
        assert_eq!(actual["start"], source["end"]);
        assert_eq!(actual["end"], source["start"]);
        assert_eq!(actual["length"], source["length"]);
    }

    let nested_join = geometry(&result, "nested_join")["segments"]
        .as_array()
        .unwrap();
    assert_eq!(nested_join[0]["start"]["x"], json!(-10.0));
    assert_eq!(nested_join[0]["end"]["x"], json!(0.0));
    assert_eq!(nested_join[1]["start"]["x"], json!(0.0));
    assert_eq!(nested_join[1]["end"]["x"], json!(10.0));
    assert_eq!(nested_join[2]["start"]["x"], json!(10.0));
    assert_eq!(nested_join[2]["end"]["x"], json!(20.0));

    assert_eq!(
        geometry(&result, "degenerate_join")["startTangentAngleDeg"],
        json!(0.0)
    );
    assert_eq!(
        geometry(&result, "degenerate_join")["endTangentAngleDeg"],
        json!(180.0)
    );
    assert_eq!(
        geometry(&result, "zero_join")["startTangentAngleDeg"],
        json!(null)
    );
    assert_eq!(
        geometry(&result, "zero_join")["endTangentAngleDeg"],
        json!(null)
    );
}

#[test]
fn drawable_reversal_of_nested_arc_uses_its_computed_endpoint_fields() {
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
            free_point("center", "Center", 0.0, 0.0),
            free_point(
                "tail_start",
                "Tail Start",
                19_999_969.538265754,
                34_906.567317966175,
            ),
            free_point(
                "tail_end",
                "Tail End",
                19_999_979.538265754,
                34_906.567317966175,
            ),
            element(json!({
                "id": "arc",
                "name": "Arc",
                "type": "arcLine",
                "activity": "visible",
                "centerPoint": { "mode": "reference", "pointId": "center" },
                "radius": 20_000_000.0,
                "startAngleDeg": 0.1,
                "endAngleDeg": 180.0,
                "direction": "counterclockwise"
            })),
            element(json!({
                "id": "nested_arc",
                "name": "Nested Arc",
                "type": "joinedPath",
                "activity": "visible",
                "pathIds": ["arc"],
                "closed": false
            })),
            line("tail", "Tail", "tail_start", "tail_end"),
            element(json!({
                "id": "nested_arc_join",
                "name": "Nested Arc Join",
                "type": "joinedPath",
                "activity": "visible",
                "pathIds": ["nested_arc", "tail"],
                "closed": false
            })),
        ],
        evaluation_limit_index: None,
        drawing_modifiers: None,
        scalar_expression_payload: None,
        scalar_program: None,
        binding_versions: None,
    });

    assert!(
        result.errors.is_empty(),
        "unexpected diagnostics: {:?}",
        result.errors
    );
    let authored_nested = geometry(&result, "nested_arc");
    let joined = geometry(&result, "nested_arc_join");
    let source_arc = &authored_nested["segments"][0];
    let reversed_arc = &joined["segments"][0];
    assert_eq!(source_arc["startAngleDeg"], json!(0.1));
    assert_eq!(source_arc["sweepAngleDeg"], json!(179.9));
    assert_eq!(reversed_arc["startAngleDeg"], json!(180.0));
    assert_eq!(reversed_arc["sweepAngleDeg"], json!(-179.9));
    assert_eq!(reversed_arc["end"], source_arc["start"]);
    assert_eq!(
        joined["segments"][1]["start"]["x"],
        json!(19_999_969.538265754)
    );
    assert_eq!(
        joined["segments"][1]["start"]["y"],
        json!(34_906.567317966175)
    );
    assert_eq!(joined["pathIds"], json!(["nested_arc", "tail"]));
}

#[test]
fn rejects_empty_and_discontinuous_joined_paths() {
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
            free_point("b", "B", 10.0, 0.0),
            free_point("c", "C", 20.0, 0.0),
            free_point("d", "D", 30.0, 0.0),
            line("first", "First", "a", "b"),
            line("next", "Next", "b", "c"),
            line("disconnected", "Disconnected", "c", "d"),
            element(
                json!({ "id": "empty", "name": "Empty", "type": "joinedPath", "activity": "visible", "pathIds": [], "closed": false }),
            ),
            element(
                json!({ "id": "discontinuous", "name": "Discontinuous", "type": "joinedPath", "activity": "visible", "pathIds": ["first", "disconnected"], "closed": false }),
            ),
            element(
                json!({ "id": "unclosable", "name": "Unclosable", "type": "joinedPath", "activity": "visible", "pathIds": ["first", "next"], "closed": true }),
            ),
            element(
                json!({ "id": "missing", "name": "Missing", "type": "joinedPath", "activity": "visible", "pathIds": ["first", "not-found"], "closed": false }),
            ),
        ],
        evaluation_limit_index: None,
        drawing_modifiers: None,
        scalar_expression_payload: None,
        scalar_program: None,
        binding_versions: None,
    });
    assert!(geometry_missing(&result, "empty"));
    assert!(geometry_missing(&result, "discontinuous"));
    assert!(geometry_missing(&result, "unclosable"));
    assert!(geometry_missing(&result, "missing"));
    assert_eq!(result.errors.len(), 4);
    assert!(result
        .errors
        .iter()
        .any(|error| error.message.contains("closed: true")));
    assert!(result
        .errors
        .iter()
        .any(|error| error.message.contains("接続していません")));
    assert!(result
        .errors
        .iter()
        .any(|error| error.missing_dependency_id == "not-found"));
}
