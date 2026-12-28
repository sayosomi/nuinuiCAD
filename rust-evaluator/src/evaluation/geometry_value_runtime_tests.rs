use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

use super::geometry_value_runtime::{
    decode_geometry_value_program, evaluate_geometry_value_entry, EmptyBindingResolver,
};
use super::types::{EvaluationState, GeometryInputTarget, GeometryValueOccurrence};
use super::{evaluate_document_input, serialize_computed_geometry_values, EvaluationInput};

fn number(value: f64) -> Value {
    json!({
        "kind": "numberLiteral",
        "span": { "start": 0, "end": 1 },
        "value": value,
        "type": { "kind": "number" }
    })
}

fn boolean(value: bool) -> Value {
    json!({
        "kind": "booleanLiteral",
        "span": { "start": 0, "end": 1 },
        "value": value,
        "type": { "kind": "boolean" }
    })
}

fn choice(value: &str) -> Value {
    json!({
        "kind": "choiceLiteral",
        "span": { "start": 0, "end": value.len() },
        "value": value,
        "type": { "kind": "choice", "options": ["counterclockwise", "clockwise"] }
    })
}

fn side_choice(value: &str) -> Value {
    json!({
        "kind": "choiceLiteral",
        "span": { "start": 0, "end": value.len() },
        "value": value,
        "type": { "kind": "choice", "options": ["right", "left"] }
    })
}

#[test]
fn issue3312_ordinary_selector_metadata_is_exact_and_excludes_legacy_and_frame_values() {
    use super::geometry_value_runtime::{
        ordinary_geometry_value_collection_selector_bindings, ordinary_geometry_value_source_order,
    };
    let reference = |id: &str, r#type| json!({"kind":"reference", "span":{"start":0,"end":1}, "nameSpan":{"start":0,"end":1}, "name":id, "bindingId":id, "type":{"kind":r#type}});
    let target = json!({"kind":"geometryValue", "occurrence":{"sourceStatementId":"member","instancePath":[]},"geometryType":"point"});
    let leaf = json!({"kind":"leaf","targets":[target]});
    let entry = json!({"sourceStatementId":"selected", "sourceStatementIndex":1, "declaredInterfaceType":"point",
        "occurrence":{"sourceStatementId":"selected","instancePath":[]}, "sourceExecutionPosition":2.5, "executionPosition":7,
        "construction":{"kind":"offsetPoint","from":{"kind":"target","target":{"kind":"geometryInputTarget","geometryType":"point","target":{"kind":"collectionIndex","collectionValueId":"C","collectionLength":null,"targetSourceOrder":2.5,
            "index":reference("index","number"),"members":[],"value":{"kind":"if","condition":reference("flag","boolean"),"sourceOrder":2.5,"thenBranch":leaf,"elseBranch":leaf}}}},
            "dx":reference("ordinary-offset","number"),"dy":number(1.0)}});
    let decode = |entry: Value| {
        decode_geometry_value_program(Some(&json!([entry])))
            .unwrap()
            .pop()
            .unwrap()
    };
    let program = decode(entry.clone());
    assert_eq!(ordinary_geometry_value_source_order(&program), Some(2));
    assert_eq!(
        ordinary_geometry_value_collection_selector_bindings(&program, &HashMap::new()),
        HashSet::from(["index".to_owned(), "flag".to_owned()])
    );
    let mut legacy = entry.clone();
    legacy
        .as_object_mut()
        .unwrap()
        .remove("sourceExecutionPosition");
    let mut lazy = entry.clone();
    lazy["lazy"] = json!(true);
    let mut framed = entry;
    framed["frameOwnerIds"] = json!(["frame"]);
    for rejected in [legacy, lazy, framed] {
        let program = decode(rejected);
        assert_eq!(ordinary_geometry_value_source_order(&program), None);
        assert!(
            ordinary_geometry_value_collection_selector_bindings(&program, &HashMap::new())
                .is_empty()
        );
    }
}

#[test]
fn incompatible_geometry_value_constructions_emit_occurrence_owned_errors() {
    let coordinate_occurrence = json!({
        "sourceStatementId": "value:point",
        "instancePath": ["instance:one"]
    });
    let segment_occurrence = json!({
        "sourceStatementId": "value:line",
        "instancePath": ["instance:two", "instance:nested"]
    });
    let program = vec![
        json!({
            "sourceStatementId": "value:point",
            "sourceStatementIndex": 1,
            "declaredInterfaceType": "line",
            "occurrence": coordinate_occurrence,
            "executionPosition": 1.0,
            "construction": {
                "kind": "coordinate",
                "x": number(1.0),
                "y": number(2.0)
            }
        }),
        json!({
            "sourceStatementId": "value:line",
            "sourceStatementIndex": 2,
            "declaredInterfaceType": "point",
            "occurrence": segment_occurrence,
            "executionPosition": 2.0,
            "construction": {
                "kind": "segment",
                "start": { "kind": "coordinate", "x": number(0.0), "y": number(0.0) },
                "end": { "kind": "coordinate", "x": number(10.0), "y": number(0.0) }
            }
        }),
    ];

    let result = evaluate_document_input(input(Vec::new(), program));

    assert!(result.errors.is_empty());
    assert!(result.computed_geometry_values.is_empty());
    assert_eq!(result.geometry_value_errors.len(), 2);
    assert_eq!(
        result.geometry_value_errors[0]
            .occurrence
            .source_statement_id,
        "value:point"
    );
    assert_eq!(
        result.geometry_value_errors[0].occurrence.instance_path,
        vec!["instance:one"]
    );
    assert_eq!(
        result.geometry_value_errors[1]
            .occurrence
            .source_statement_id,
        "value:line"
    );
    assert_eq!(
        result.geometry_value_errors[1].occurrence.instance_path,
        vec!["instance:two", "instance:nested"]
    );
    assert_eq!(
        result.geometry_value_errors[0].message,
        "Geometry value construction is incompatible with its declared interface type."
    );

    let serialized = serde_json::to_value(&result).expect("EvaluationPayload must serialize");
    assert_eq!(
        serialized["geometryValueErrors"],
        json!([
            {
                "occurrence": {
                    "sourceStatementId": "value:point",
                    "instancePath": ["instance:one"]
                },
                "message": "Geometry value construction is incompatible with its declared interface type."
            },
            {
                "occurrence": {
                    "sourceStatementId": "value:line",
                    "instancePath": ["instance:two", "instance:nested"]
                },
                "message": "Geometry value construction is incompatible with its declared interface type."
            }
        ])
    );
}

#[test]
fn empty_geometry_value_error_channel_is_omitted_from_payload() {
    let result = evaluate_document_input(input(Vec::new(), Vec::new()));
    let serialized = serde_json::to_value(&result).expect("EvaluationPayload must serialize");
    assert!(serialized.get("geometryValueErrors").is_none());
}

#[test]
fn geometry_value_if_and_match_evaluate_only_the_selected_branch() {
    let if_occurrence = json!({
        "sourceStatementId": "value:if",
        "instancePath": []
    });
    let match_occurrence = json!({
        "sourceStatementId": "value:match",
        "instancePath": []
    });
    let coordinate = |x: f64, y: f64| {
        json!({
            "kind": "coordinate",
            "x": number(x),
            "y": number(y)
        })
    };
    let program = vec![
        json!({
            "sourceStatementId": "value:if",
            "sourceStatementIndex": 1,
            "declaredInterfaceType": "point",
            "occurrence": if_occurrence,
            "executionPosition": 1.0,
            "construction": {
                "kind": "if",
                "condition": boolean(true),
                "thenBranch": coordinate(1.0, 2.0),
                "elseBranch": {
                    "kind": "between",
                    "start": { "kind": "coordinate", "x": number(0.0), "y": number(0.0) },
                    "end": { "kind": "coordinate", "x": number(0.0), "y": number(0.0) },
                    "placement": { "kind": "ratio", "value": number(0.5) }
                }
            }
        }),
        json!({
            "sourceStatementId": "value:match",
            "sourceStatementIndex": 2,
            "declaredInterfaceType": "point",
            "occurrence": match_occurrence,
            "executionPosition": 2.0,
            "construction": {
                "kind": "match",
                "scrutinee": choice("counterclockwise"),
                "arms": [
                    { "label": "counterclockwise", "expression": coordinate(3.0, 4.0) },
                    { "label": "clockwise", "expression": {
                        "kind": "between",
                        "start": { "kind": "coordinate", "x": number(0.0), "y": number(0.0) },
                        "end": { "kind": "coordinate", "x": number(0.0), "y": number(0.0) },
                        "placement": { "kind": "ratio", "value": number(0.5) }
                    } }
                ]
            }
        }),
    ];

    let result = evaluate_document_input(input(Vec::new(), program));
    assert!(result.errors.is_empty());
    assert!(result.geometry_value_errors.is_empty());
    assert_eq!(result.computed_geometry_values.len(), 2);
    assert_eq!(
        result.computed_geometry_values[0]["value"],
        json!({ "kind": "point", "x": 1.0, "y": 2.0 })
    );
    assert_eq!(
        result.computed_geometry_values[1]["value"],
        json!({ "kind": "point", "x": 3.0, "y": 4.0 })
    );
}

#[test]
fn computed_geometry_value_payload_preserves_mapped_occurrence_identity() {
    let mapped_occurrence = |mapped_member_index| {
        json!({
            "sourceStatementId": "value:mapped",
            "instancePath": ["instance:A"],
            "mappedMemberIndex": mapped_member_index
        })
    };
    let ordinary_occurrence = json!({
        "sourceStatementId": "value:ordinary",
        "instancePath": ["instance:ordinary"]
    });
    let program = vec![
        json!({
            "sourceStatementId": "value:mapped",
            "sourceStatementIndex": 1,
            "declaredInterfaceType": "point",
            "occurrence": mapped_occurrence(0),
            "executionPosition": 1.0,
            "construction": {
                "kind": "coordinate",
                "x": number(1.0),
                "y": number(2.0)
            }
        }),
        json!({
            "sourceStatementId": "value:mapped",
            "sourceStatementIndex": 1,
            "declaredInterfaceType": "point",
            "occurrence": mapped_occurrence(1),
            "executionPosition": 2.0,
            "construction": {
                "kind": "coordinate",
                "x": number(3.0),
                "y": number(4.0)
            }
        }),
        json!({
            "sourceStatementId": "value:ordinary",
            "sourceStatementIndex": 2,
            "declaredInterfaceType": "point",
            "occurrence": ordinary_occurrence,
            "executionPosition": 3.0,
            "construction": {
                "kind": "coordinate",
                "x": number(5.0),
                "y": number(6.0)
            }
        }),
    ];

    let result = evaluate_document_input(input(Vec::new(), program));

    assert!(result.errors.is_empty());
    assert!(result.geometry_value_errors.is_empty());
    assert_eq!(result.computed_geometry_values.len(), 3);
    assert_eq!(
        result.computed_geometry_values[0]["occurrence"],
        json!({
            "sourceStatementId": "value:mapped",
            "instancePath": ["instance:A"],
            "mappedMemberIndex": 0
        })
    );
    assert_eq!(
        result.computed_geometry_values[1]["occurrence"],
        json!({
            "sourceStatementId": "value:mapped",
            "instancePath": ["instance:A"],
            "mappedMemberIndex": 1
        })
    );
    assert_eq!(
        result.computed_geometry_values[2]["occurrence"],
        json!({
            "sourceStatementId": "value:ordinary",
            "instancePath": ["instance:ordinary"]
        })
    );

    let serialized = serde_json::to_value(&result).expect("EvaluationPayload must serialize");
    let serialized_occurrences = serialized["computedGeometryValues"]
        .as_array()
        .expect("computed geometry values must serialize as an array");
    assert_eq!(
        serialized_occurrences[0]["occurrence"]["mappedMemberIndex"],
        0
    );
    assert_eq!(
        serialized_occurrences[1]["occurrence"]["mappedMemberIndex"],
        1
    );
    assert!(!serialized_occurrences[2]["occurrence"]
        .as_object()
        .expect("occurrence must serialize as an object")
        .contains_key("mappedMemberIndex"));
}

#[test]
fn computed_geometry_value_payload_preserves_static_order_and_sorts_runtime_occurrences() {
    let occurrence =
        |source_statement_id: &str,
         instance_path: &[&str],
         mapped_member_index: Option<usize>,
         runtime_generation: Option<usize>| GeometryValueOccurrence {
            source_statement_id: source_statement_id.to_owned(),
            instance_path: instance_path
                .iter()
                .map(|part| (*part).to_owned())
                .collect(),
            mapped_member_index,
            runtime_generation,
        };
    let static_z = occurrence("static:z", &[], None, None);
    let static_a = occurrence("static:a", &[], None, None);
    let static_missing = occurrence("static:failed", &[], None, None);
    let runtime_one = occurrence("runtime:mapped", &["instance:A"], Some(1), Some(0));
    let runtime_zero = occurrence("runtime:mapped", &["instance:A"], Some(0), Some(0));
    let runtime_other = occurrence("runtime:other", &["instance:B"], Some(0), Some(1));
    let carry_input = occurrence("carry:cursor", &[], None, None);

    let entries = vec![
        (
            runtime_one.clone(),
            json!({ "kind": "point", "x": 4.0, "y": 5.0 }),
        ),
        (
            static_a.clone(),
            json!({ "kind": "point", "x": 2.0, "y": 3.0 }),
        ),
        (
            runtime_other.clone(),
            json!({ "kind": "point", "x": 8.0, "y": 9.0 }),
        ),
        (
            static_z.clone(),
            json!({ "kind": "point", "x": 0.0, "y": 1.0 }),
        ),
        (
            runtime_zero.clone(),
            json!({ "kind": "point", "x": 2.0, "y": 3.0 }),
        ),
        (
            carry_input,
            json!({ "kind": "point", "elementId": "source", "name": "Source", "x": 5.0, "y": 6.0 }),
        ),
    ];
    let values = entries.iter().cloned().collect::<HashMap<_, _>>();
    let reversed_values = entries.into_iter().rev().collect::<HashMap<_, _>>();
    let static_program_order = [&static_z, &static_a, &static_z, &static_missing];

    let serialized = serialize_computed_geometry_values(static_program_order, &values);
    let serialized_again =
        serialize_computed_geometry_values(static_program_order, &reversed_values);

    assert_eq!(serialized, serialized_again);
    assert_eq!(
        serialized
            .iter()
            .map(|entry| entry["occurrence"].clone())
            .collect::<Vec<_>>(),
        vec![
            json!({ "sourceStatementId": "static:z", "instancePath": [] }),
            json!({ "sourceStatementId": "static:a", "instancePath": [] }),
            json!({
                "sourceStatementId": "runtime:mapped",
                "instancePath": ["instance:A"],
                "mappedMemberIndex": 0,
                "runtimeGeneration": 0
            }),
            json!({
                "sourceStatementId": "runtime:mapped",
                "instancePath": ["instance:A"],
                "mappedMemberIndex": 1,
                "runtimeGeneration": 0
            }),
            json!({
                "sourceStatementId": "runtime:other",
                "instancePath": ["instance:B"],
                "mappedMemberIndex": 0,
                "runtimeGeneration": 1
            }),
        ]
    );
    assert_eq!(serialized.len(), values.len() - 1);
    assert!(serialized
        .iter()
        .all(|entry| entry["occurrence"]["sourceStatementId"] != "static:failed"));
    assert!(serialized
        .iter()
        .all(|entry| entry["occurrence"]["sourceStatementId"] != "carry:cursor"));
}

fn input(elements: Vec<Value>, program: Vec<Value>) -> EvaluationInput {
    EvaluationInput {
        inspection_selector: None,
        evaluation_order: None,
        geometry_input_targets: None,
        geometry_collection_nodes: None,
        elements,
        evaluation_limit_index: None,
        drawing_modifiers: None,
        scalar_expression_payload: None,
        scalar_program: None,
        binding_versions: None,
        property_bindings: None,
        condition_expressions: None,
        text_templates: None,
        text_property_bindings: None,
        transformation_recipes: None,
        source_statement_indices: None,
        geometry_value_program: Some(Value::Array(program)),
        module_materialization: None,
    }
}

#[test]
fn pure_join_reverses_its_first_resolved_drawable_path_without_mutating_inputs() {
    let target = |statement_id: &str, statement_index| {
        json!({
            "kind": "drawable",
            "statementId": statement_id,
            "statementIndex": statement_index,
            "geometryType": "line",
            "stagePath": ["final"]
        })
    };
    let occurrence = json!({ "sourceStatementId": "value:joined", "instancePath": [] });
    let program = vec![json!({
        "sourceStatementId": "value:joined",
        "sourceStatementIndex": 7,
        "declaredInterfaceType": "path",
        "occurrence": occurrence,
        "executionPosition": 7.0,
        "construction": {
            "kind": "joinedPath",
            "paths": [target("first", 4), target("second", 5), target("third", 6)],
            "closed": boolean(false)
        }
    })];
    let result = evaluate_document_input(input(
        vec![
            super::edge_extend_test_support::free_point("a10", "A10", 10.0, 0.0),
            super::edge_extend_test_support::free_point("a0", "A0", 0.0, 0.0),
            super::edge_extend_test_support::free_point("b20", "B20", 20.0, 0.0),
            super::edge_extend_test_support::free_point("c30", "C30", 30.0, 0.0),
            super::edge_extend_test_support::line("first", "First", "a10", "a0"),
            super::edge_extend_test_support::line("second", "Second", "a10", "b20"),
            super::edge_extend_test_support::line("third", "Third", "b20", "c30"),
        ],
        program,
    ));

    assert!(
        result.errors.is_empty(),
        "unexpected diagnostics: {:?}",
        result.errors
    );
    assert!(
        result.geometry_value_errors.is_empty(),
        "unexpected value diagnostics: {:?}",
        result.geometry_value_errors
    );
    assert_eq!(result.computed_geometry_values.len(), 1);
    let joined = &result.computed_geometry_values[0]["value"];
    assert_eq!(joined["kind"], json!("joinedPath"));
    assert_eq!(joined["start"], json!({"x": 0.0, "y": 0.0}));
    assert_eq!(joined["end"], json!({"x": 30.0, "y": 0.0}));
    assert_eq!(joined["closed"], json!(false));
    assert_eq!(joined["length"], json!(30.0));
    assert_eq!(joined["segments"].as_array().unwrap().len(), 3);
    assert_eq!(joined["segments"][0]["start"], json!({"x": 0.0, "y": 0.0}));
    assert_eq!(joined["segments"][2]["end"], json!({"x": 30.0, "y": 0.0}));
    let source = result
        .computed_geometry
        .iter()
        .find(|geometry| geometry["elementId"] == "first")
        .unwrap();
    assert_eq!(source["start"]["x"], json!(10.0));
    assert_eq!(source["end"]["x"], json!(0.0));
}

#[test]
fn pure_join_first_path_retry_uses_shared_epsilon_without_snapping() {
    let program = vec![json!({
        "sourceStatementId": "value:epsilon_join",
        "sourceStatementIndex": 6,
        "declaredInterfaceType": "path",
        "occurrence": { "sourceStatementId": "value:epsilon_join", "instancePath": [] },
        "executionPosition": 6.0,
        "construction": {
            "kind": "joinedPath",
            "paths": [
                { "kind": "drawable", "statementId": "first", "statementIndex": 4, "geometryType": "line", "stagePath": ["final"] },
                { "kind": "drawable", "statementId": "near", "statementIndex": 5, "geometryType": "line", "stagePath": ["final"] }
            ],
            "closed": boolean(false)
        }
    })];
    let result = evaluate_document_input(input(
        vec![
            super::edge_extend_test_support::free_point("a10", "A10", 10.0, 10.0),
            super::edge_extend_test_support::free_point("a0", "A0", 0.0, 10.0),
            super::edge_extend_test_support::free_point(
                "near_start",
                "Near Start",
                10.0 + 0.5e-9,
                10.0,
            ),
            super::edge_extend_test_support::free_point("near_end", "Near End", 20.0, 10.0),
            super::edge_extend_test_support::line("first", "First", "a10", "a0"),
            super::edge_extend_test_support::line("near", "Near", "near_start", "near_end"),
        ],
        program,
    ));

    assert!(
        result.errors.is_empty(),
        "unexpected diagnostics: {:?}",
        result.errors
    );
    assert!(
        result.geometry_value_errors.is_empty(),
        "unexpected value diagnostics: {:?}",
        result.geometry_value_errors
    );
    let joined = &result.computed_geometry_values[0]["value"];
    assert_eq!(joined["start"], json!({ "x": 0.0, "y": 10.0 }));
    assert_eq!(joined["segments"][1]["start"]["x"], json!(10.0 + 0.5e-9));
    let source = result
        .computed_geometry
        .iter()
        .find(|geometry| geometry["elementId"] == "first")
        .unwrap();
    assert_eq!(source["start"]["x"], json!(10.0));
    assert_eq!(source["end"]["x"], json!(0.0));
}

#[test]
fn pure_join_retries_when_only_authored_closure_fails() {
    let target = |statement_id: &str, statement_index| {
        json!({
            "kind": "drawable",
            "statementId": statement_id,
            "statementIndex": statement_index,
            "geometryType": "line",
            "stagePath": ["final"]
        })
    };
    let entry = |name: &str, statement_index: usize, closed| {
        json!({
            "sourceStatementId": name,
            "sourceStatementIndex": statement_index,
            "declaredInterfaceType": "path",
            "occurrence": { "sourceStatementId": name, "instancePath": [] },
            "executionPosition": statement_index as f64,
            "construction": {
                "kind": "joinedPath",
                "paths": [target("a", 4), target("b", 5)],
                "closed": boolean(closed)
            }
        })
    };
    let result = evaluate_document_input(input(
        vec![
            super::edge_extend_test_support::free_point("a_start", "A Start", 0.0, 160.0),
            super::edge_extend_test_support::free_point("a_end", "A End", 1.5e-9, 160.0),
            super::edge_extend_test_support::free_point("b_start", "B Start", 0.75e-9, 160.0),
            super::edge_extend_test_support::free_point("b_end", "B End", 2.0e-9, 160.0),
            super::edge_extend_test_support::line("a", "A", "a_start", "a_end"),
            super::edge_extend_test_support::line("b", "B", "b_start", "b_end"),
        ],
        vec![
            entry("value:open", 6, false),
            entry("value:closed", 7, true),
        ],
    ));

    assert!(
        result.errors.is_empty(),
        "unexpected diagnostics: {:?}",
        result.errors
    );
    assert!(
        result.geometry_value_errors.is_empty(),
        "unexpected value diagnostics: {:?}",
        result.geometry_value_errors
    );
    let open = &result.computed_geometry_values[0]["value"];
    assert_eq!(open["closed"], json!(false));
    assert_eq!(open["segments"].as_array().unwrap().len(), 2);
    assert_eq!(open["start"]["x"], json!(0.0));
    assert_eq!(open["start"]["y"], json!(160.0));
    assert_eq!(open["end"]["x"], json!(2.0e-9));
    assert_eq!(open["end"]["y"], json!(160.0));
    assert_eq!(open["segments"][0]["start"]["x"], json!(0.0));
    assert_eq!(open["segments"][0]["start"]["y"], json!(160.0));
    assert_eq!(open["segments"][0]["end"]["x"], json!(1.5e-9));
    assert_eq!(open["segments"][0]["end"]["y"], json!(160.0));
    assert_eq!(open["segments"][1]["start"]["x"], json!(0.75e-9));
    assert_eq!(open["segments"][1]["start"]["y"], json!(160.0));
    assert_eq!(open["segments"][1]["end"]["x"], json!(2.0e-9));
    assert_eq!(open["segments"][1]["end"]["y"], json!(160.0));
    assert!((open["length"].as_f64().unwrap() - 2.75e-9).abs() < 1e-24);

    let closed = &result.computed_geometry_values[1]["value"];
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

    let a = result
        .computed_geometry
        .iter()
        .find(|geometry| geometry["elementId"] == "a")
        .unwrap();
    let b = result
        .computed_geometry
        .iter()
        .find(|geometry| geometry["elementId"] == "b")
        .unwrap();
    assert_eq!(a["start"]["x"], json!(0.0));
    assert_eq!(a["start"]["y"], json!(160.0));
    assert_eq!(a["end"]["x"], json!(1.5e-9));
    assert_eq!(a["end"]["y"], json!(160.0));
    assert_eq!(b["start"]["x"], json!(0.75e-9));
    assert_eq!(b["start"]["y"], json!(160.0));
    assert_eq!(b["end"]["x"], json!(2.0e-9));
    assert_eq!(b["end"]["y"], json!(160.0));
}

#[test]
fn pure_join_uses_computed_reversed_arc_endpoint_at_epsilon_boundary() {
    let radius = 20_000_000.0_f64;
    let authored_start_y = radius * 0.1_f64.to_radians().sin();
    let reversed_end_y = radius * ((0.1_f64 + 179.9_f64) - 179.9_f64).to_radians().sin();
    let actual_tail_y = 34_906.56731796444_f64;
    let authored_tail_y = 34_906.56731796642_f64;
    assert!((reversed_end_y - actual_tail_y).abs() < 1e-9);
    assert!((reversed_end_y - authored_tail_y).abs() > 1e-9);
    assert!((authored_start_y - authored_tail_y).abs() < 1e-9);

    let occurrence = |name: &str| json!({ "sourceStatementId": name, "instancePath": [] });
    let entry = |name: &str, index: usize, construction: Value| {
        json!({
            "sourceStatementId": name,
            "sourceStatementIndex": index,
            "declaredInterfaceType": "path",
            "occurrence": occurrence(name),
            "executionPosition": index as f64,
            "construction": construction
        })
    };
    let target = |name: &str, index: usize| {
        json!({
            "kind": "geometryValue",
            "statementId": name,
            "statementIndex": index,
            "geometryType": "path",
            "occurrence": occurrence(name)
        })
    };
    let point = |x: f64, y: f64| json!({ "kind": "coordinate", "x": number(x), "y": number(y) });
    let segment = |y: f64| {
        json!({
            "kind": "segment",
            "start": point(19_999_969.538265754, y),
            "end": point(19_999_979.538265754, y)
        })
    };
    let join = |name: &str, index: usize, tail_name: &str, tail_index: usize| {
        entry(
            name,
            index,
            json!({
                "kind": "joinedPath",
                "paths": [target("value:boundary_arc", 0), target(tail_name, tail_index)],
                "closed": boolean(false)
            }),
        )
    };
    let result = evaluate_document_input(input(
        Vec::new(),
        vec![
            entry(
                "value:boundary_arc",
                0,
                json!({
                    "kind": "arc",
                    "center": point(0.0, 0.0),
                    "radius": number(radius),
                    "startAngleDeg": number(0.1),
                    "endAngleDeg": number(180.0),
                    "direction": choice("counterclockwise")
                }),
            ),
            entry("value:actual_tail", 1, segment(actual_tail_y)),
            entry("value:authored_tail", 2, segment(authored_tail_y)),
            join("value:actual_join", 3, "value:actual_tail", 1),
            join("value:authored_join", 4, "value:authored_tail", 2),
        ],
    ));
    assert!(result.errors.is_empty());
    assert_eq!(result.geometry_value_errors.len(), 1);
    assert_eq!(
        result.geometry_value_errors[0]
            .occurrence
            .source_statement_id,
        "value:authored_join"
    );
    assert_eq!(
        result.geometry_value_errors[0].message,
        "join geometry value construction paths are not continuous in the specified order."
    );
    let value = |source_id: &str| {
        result
            .computed_geometry_values
            .iter()
            .find(|entry| entry["occurrence"]["sourceStatementId"] == source_id)
            .map(|entry| &entry["value"])
            .expect("successful geometry value")
    };
    let arc = value("value:boundary_arc");
    let actual_tail = value("value:actual_tail");
    let authored_tail = value("value:authored_tail");
    let actual = value("value:actual_join");
    let expected_reversed_end_y = radius * ((0.1_f64 + 179.9_f64) - 179.9_f64).to_radians().sin();
    assert!(
        (actual["segments"][0]["end"]["y"].as_f64().unwrap() - expected_reversed_end_y).abs()
            < 1e-9
    );
    assert_eq!(actual["segments"][1]["start"]["y"], json!(actual_tail_y));
    assert_eq!(arc["startAngleDeg"], json!(0.1));
    assert_eq!(arc["sweepAngleDeg"], json!(179.9));
    assert_eq!(actual_tail["start"]["y"], json!(actual_tail_y));
    assert_eq!(authored_tail["start"]["y"], json!(authored_tail_y));
    assert!(result
        .computed_geometry_values
        .iter()
        .all(|entry| entry["occurrence"]["sourceStatementId"] != "value:authored_join"));
}

#[test]
fn point_references_project_drawable_geometry_values_and_selected_stages() {
    let owner_id = "drawable:line";
    let source_occurrence = GeometryValueOccurrence {
        source_statement_id: "value:line".to_owned(),
        instance_path: Vec::new(),
        mapped_member_index: None,
        runtime_generation: None,
    };
    let point_occurrence = |source_statement_id: &str| GeometryValueOccurrence {
        source_statement_id: source_statement_id.to_owned(),
        instance_path: Vec::new(),
        mapped_member_index: None,
        runtime_generation: None,
    };
    let drawable_line = |start_x: f64, start_y: f64, end_x: f64, end_y: f64| {
        json!({
            "kind": "line",
            "start": {
                "kind": "point",
                "elementId": format!("{owner_id}:start"),
                "name": "A.start",
                "x": start_x,
                "y": start_y
            },
            "end": {
                "kind": "point",
                "elementId": format!("{owner_id}:end"),
                "name": "A.end",
                "x": end_x,
                "y": end_y
            }
        })
    };
    let target = |kind: &str,
                  statement_id: &str,
                  geometry_type: &str,
                  point_key: Option<&str>,
                  stage_path: Option<Value>,
                  occurrence: Option<Value>,
                  binder_id: Option<&str>| {
        let mut target = json!({
            "kind": kind,
            "statementId": statement_id,
            "statementIndex": 0,
            "geometryType": geometry_type
        });
        if let Some(point_key) = point_key {
            target["pointKey"] = json!(point_key);
        }
        if let Some(stage_path) = stage_path {
            target["stagePath"] = stage_path;
        }
        if let Some(occurrence) = occurrence {
            target["occurrence"] = occurrence;
        }
        if let Some(binder_id) = binder_id {
            target["binderId"] = json!(binder_id);
        }
        target
    };
    let occurrence_json = |source_statement_id: &str| json!({ "sourceStatementId": source_statement_id, "instancePath": [] });
    let reference = |source_statement_id: &str, index: u64, target: Value| {
        json!({
            "sourceStatementId": source_statement_id,
            "sourceStatementIndex": index,
            "declaredInterfaceType": "point",
            "occurrence": occurrence_json(source_statement_id),
            "executionPosition": index as f64,
            "construction": { "kind": "reference", "target": target }
        })
    };

    let program = json!([
        reference(
            "value:drawable-start",
            0,
            target(
                "drawable",
                owner_id,
                "line",
                Some("start"),
                None,
                None,
                None
            )
        ),
        reference(
            "value:alias-of-alias",
            1,
            target(
                "geometryValue",
                "value:drawable-start",
                "point",
                None,
                None,
                Some(occurrence_json("value:drawable-start")),
                None
            )
        ),
        reference(
            "value:base-start",
            2,
            target(
                "drawable",
                owner_id,
                "line",
                Some("start"),
                Some(json!(["base"])),
                None,
                None
            )
        ),
        reference(
            "value:named-stage-start",
            3,
            target(
                "drawable",
                owner_id,
                "line",
                Some("start"),
                Some(json!(["moved"])),
                None,
                None
            )
        ),
        reference(
            "value:explicit-final-start",
            4,
            target(
                "drawable",
                owner_id,
                "line",
                Some("start"),
                Some(json!(["final"])),
                None,
                None
            )
        ),
        reference(
            "value:value-backed-start",
            5,
            target(
                "geometryValue",
                "value:line",
                "line",
                Some("start"),
                None,
                Some(occurrence_json("value:line")),
                None
            )
        ),
        reference(
            "value:binder-stage-end",
            6,
            target(
                "geometryValueForBinder",
                "binder:base-end",
                "line",
                None,
                None,
                None,
                Some("binder:base-end")
            )
        ),
        reference(
            "value:binder-stage-override",
            7,
            target(
                "geometryValueForBinder",
                "binder:base-end",
                "line",
                Some("start"),
                Some(json!(["moved"])),
                None,
                Some("binder:base-end")
            )
        ),
        reference(
            "value:point-target-type",
            8,
            target(
                "drawable",
                owner_id,
                "point",
                Some("start"),
                None,
                None,
                None
            )
        ),
        reference(
            "value:unavailable-point",
            9,
            target(
                "drawable",
                owner_id,
                "line",
                Some("missing"),
                None,
                None,
                None
            )
        )
    ]);
    let entries = decode_geometry_value_program(Some(&program)).expect("valid point references");
    let mut state = EvaluationState {
        generated_read_availability: Default::default(),
        actual_reads: Default::default(),
        local_loop_inspection: None,
        effective_style: Default::default(),
        lazy_geometry_value_programs: HashMap::new(),
        elements: Vec::new(),
        elements_by_id: HashMap::new(),
        drawing_modifiers: Value::Array(Vec::new()),
        group_states: HashMap::new(),
        computed_geometry: HashMap::from([(
            owner_id.to_owned(),
            drawable_line(10.0, 1.0, 20.0, 1.0),
        )]),
        mirror_copy_previews: HashMap::new(),
        mirror_copy_preview_order: Vec::new(),
        base_transformation_geometry: HashMap::from([(
            owner_id.to_owned(),
            drawable_line(0.0, 1.0, 10.0, 1.0),
        )]),
        transformation_stage_geometry: HashMap::from([(
            super::transformation_stage_key(owner_id, &["moved".to_owned()]),
            drawable_line(30.0, 2.0, 40.0, 2.0),
        )]),
        completed_transformation_recipe_indices: HashSet::new(),
        completed_transformation_targets: HashMap::new(),
        transformation_dependency_plans: None,
        computed_geometry_order: Vec::new(),
        explicit_none_geometry_values: Default::default(),
        computed_geometry_values: HashMap::from([(
            source_occurrence.clone(),
            json!({
                "kind": "line",
                "start": { "x": 3.0, "y": 4.0 },
                "end": { "x": 9.0, "y": 8.0 }
            }),
        )]),
        geometry_input_targets: HashMap::new(),
        geometry_collection_nodes: HashMap::new(),
        geometry_frame_map_sources: None,
        optional_geometry_iteration_sources: Default::default(),
        explicit_none_geometry_binders: std::collections::HashSet::new(),
        geometry_match_scalar_bindings: Default::default(),
        geometry_value_binders: HashMap::from([(
            "binder:base-end".to_owned(),
            GeometryInputTarget::Drawable {
                element_id: owner_id.to_owned(),
                geometry_type: "line".to_owned(),
                point_key: Some("end".to_owned()),
                stage_path: Some(vec!["base".to_owned()]),
            },
        )]),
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

    for entry in &entries {
        evaluate_geometry_value_entry(entry, &EmptyBindingResolver::default(), &mut state);
    }

    let value = |source_statement_id: &str| {
        state
            .computed_geometry_values
            .get(&point_occurrence(source_statement_id))
            .cloned()
    };
    assert_eq!(
        value("value:drawable-start"),
        Some(json!({ "kind": "point", "x": 10.0, "y": 1.0 }))
    );
    assert_eq!(
        value("value:alias-of-alias"),
        Some(json!({ "kind": "point", "x": 10.0, "y": 1.0 }))
    );
    assert_eq!(
        value("value:base-start"),
        Some(json!({ "kind": "point", "x": 0.0, "y": 1.0 }))
    );
    assert_eq!(
        value("value:named-stage-start"),
        Some(json!({ "kind": "point", "x": 30.0, "y": 2.0 }))
    );
    assert_eq!(
        value("value:explicit-final-start"),
        Some(json!({ "kind": "point", "x": 10.0, "y": 1.0 }))
    );
    assert_eq!(
        value("value:value-backed-start"),
        Some(json!({ "kind": "point", "x": 3.0, "y": 4.0 }))
    );
    assert_eq!(
        value("value:binder-stage-end"),
        Some(json!({ "kind": "point", "x": 10.0, "y": 1.0 }))
    );
    assert_eq!(
        value("value:binder-stage-override"),
        Some(json!({ "kind": "point", "x": 30.0, "y": 2.0 }))
    );
    assert_eq!(
        value("value:point-target-type"),
        Some(json!({ "kind": "point", "x": 10.0, "y": 1.0 }))
    );
    assert_eq!(value("value:unavailable-point"), None);
    assert_eq!(state.geometry_value_errors.len(), 1);
    assert_eq!(
        state.geometry_value_errors[0].message,
        "Geometry value reference is unavailable at runtime."
    );
    assert!(state
        .computed_geometry_values
        .values()
        .filter(|value| value.get("kind").and_then(Value::as_str) == Some("point"))
        .all(|value| value.as_object().is_some_and(|object| {
            object.len() == 3 && !object.contains_key("elementId") && !object.contains_key("name")
        })));
}

#[test]
fn geometry_references_project_selected_drawable_stages_and_immutable_aliases() {
    let line_geometry = |owner: &str, start_x: f64, end_x: f64| {
        json!({
            "kind": "line",
            "elementId": owner,
            "name": owner,
            "startPointId": format!("{owner}:start-id"),
            "endPointId": format!("{owner}:end-id"),
            "start": { "kind": "point", "elementId": format!("{owner}:start"), "name": "Start", "x": start_x, "y": 0.0 },
            "end": { "kind": "point", "elementId": format!("{owner}:end"), "name": "End", "x": end_x, "y": 0.0 },
            "length": end_x - start_x,
            "startAngleDeg": 0.0,
            "endAngleDeg": 0.0,
            "startTangentAngleDeg": 0.0,
            "endTangentAngleDeg": 0.0
        })
    };
    let path_geometry = |owner: &str, start_x: f64, end_x: f64| {
        json!({
            "kind": "polyline",
            "elementId": owner,
            "name": owner,
            "segments": [{
                "elementId": format!("{owner}:segment"),
                "start": { "kind": "point", "elementId": format!("{owner}:start"), "name": "Start", "x": start_x, "y": 5.0 },
                "end": { "kind": "point", "elementId": format!("{owner}:end"), "name": "End", "x": end_x, "y": 5.0 },
                "length": end_x - start_x
            }],
            "closed": false,
            "start": { "kind": "point", "elementId": format!("{owner}:start"), "name": "Start", "x": start_x, "y": 5.0 },
            "end": { "kind": "point", "elementId": format!("{owner}:end"), "name": "End", "x": end_x, "y": 5.0 },
            "length": end_x - start_x,
            "startTangentAngleDeg": 0.0,
            "endTangentAngleDeg": 0.0
        })
    };
    let occurrence = |source_statement_id: &str| GeometryValueOccurrence {
        source_statement_id: source_statement_id.to_owned(),
        instance_path: Vec::new(),
        mapped_member_index: None,
        runtime_generation: None,
    };
    let occurrence_json = |source_statement_id: &str| json!({ "sourceStatementId": source_statement_id, "instancePath": [] });
    let drawable_target = |statement_id: &str, geometry_type: &str, stage_path: Option<Value>| {
        let mut target = json!({
            "kind": "drawable",
            "statementId": statement_id,
            "statementIndex": 0,
            "geometryType": geometry_type
        });
        if let Some(stage_path) = stage_path {
            target["stagePath"] = stage_path;
        }
        target
    };
    let value_target = |statement_id: &str, geometry_type: &str| {
        json!({
            "kind": "geometryValue",
            "statementId": statement_id,
            "statementIndex": 0,
            "geometryType": geometry_type,
            "occurrence": occurrence_json(statement_id)
        })
    };
    let binder_target = |stage_path: Option<Value>| {
        let mut target = json!({
            "kind": "geometryValueForBinder",
            "statementId": "binder:line",
            "statementIndex": 0,
            "geometryType": "line",
            "binderId": "binder:line"
        });
        if let Some(stage_path) = stage_path {
            target["stagePath"] = stage_path;
        }
        target
    };
    let references = vec![
        (
            "value:base-line",
            "line",
            drawable_target("drawable:line", "line", Some(json!(["base"]))),
        ),
        (
            "value:line-alias",
            "line",
            value_target("value:base-line", "line"),
        ),
        (
            "value:line-chain",
            "line",
            value_target("value:line-alias", "line"),
        ),
        (
            "value:named-line",
            "line",
            drawable_target("drawable:line", "line", Some(json!(["moved"]))),
        ),
        (
            "value:explicit-final-line",
            "line",
            drawable_target("drawable:line", "line", Some(json!(["final"]))),
        ),
        (
            "value:implicit-final-line",
            "line",
            drawable_target("drawable:line", "line", None),
        ),
        (
            "value:base-path",
            "path",
            drawable_target("drawable:path", "path", Some(json!(["base"]))),
        ),
        (
            "value:path-alias",
            "path",
            value_target("value:base-path", "path"),
        ),
        (
            "value:path-chain",
            "path",
            value_target("value:path-alias", "path"),
        ),
        (
            "value:named-path",
            "path",
            drawable_target("drawable:path", "path", Some(json!(["moved"]))),
        ),
        (
            "value:explicit-final-path",
            "path",
            drawable_target("drawable:path", "path", Some(json!(["final"]))),
        ),
        (
            "value:implicit-final-path",
            "path",
            drawable_target("drawable:path", "path", None),
        ),
        ("value:binder-base-line", "line", binder_target(None)),
        (
            "value:binder-stage-override-line",
            "line",
            binder_target(Some(json!(["moved"]))),
        ),
    ];
    let program = references
        .iter()
        .enumerate()
        .map(|(index, (source_id, interface_type, target))| {
            json!({
                "sourceStatementId": source_id,
                "sourceStatementIndex": index,
                "declaredInterfaceType": interface_type,
                "occurrence": occurrence_json(source_id),
                "executionPosition": index as f64,
                "construction": { "kind": "reference", "target": target }
            })
        })
        .collect::<Vec<_>>();
    let entries = decode_geometry_value_program(Some(&Value::Array(program)))
        .expect("valid selected line and path references");

    let line_base = line_geometry("drawable:line", 0.0, 10.0);
    let line_named = line_geometry("drawable:line", 20.0, 30.0);
    let line_final = line_geometry("drawable:line", 40.0, 50.0);
    let path_base = path_geometry("drawable:path", 0.0, 10.0);
    let path_named = path_geometry("drawable:path", 20.0, 30.0);
    let path_final = path_geometry("drawable:path", 40.0, 50.0);
    let mut state = EvaluationState {
        generated_read_availability: Default::default(),
        actual_reads: Default::default(),
        local_loop_inspection: None,
        effective_style: Default::default(),
        lazy_geometry_value_programs: HashMap::new(),
        elements: Vec::new(),
        elements_by_id: HashMap::new(),
        drawing_modifiers: Value::Array(Vec::new()),
        group_states: HashMap::new(),
        computed_geometry: HashMap::from([
            ("drawable:line".to_owned(), line_final.clone()),
            ("drawable:path".to_owned(), path_final.clone()),
        ]),
        mirror_copy_previews: HashMap::new(),
        mirror_copy_preview_order: Vec::new(),
        base_transformation_geometry: HashMap::from([
            ("drawable:line".to_owned(), line_base.clone()),
            ("drawable:path".to_owned(), path_base.clone()),
        ]),
        transformation_stage_geometry: HashMap::from([
            (
                super::transformation_stage_key("drawable:line", &["moved".to_owned()]),
                line_named.clone(),
            ),
            (
                super::transformation_stage_key("drawable:path", &["moved".to_owned()]),
                path_named.clone(),
            ),
        ]),
        completed_transformation_recipe_indices: HashSet::new(),
        completed_transformation_targets: HashMap::new(),
        transformation_dependency_plans: None,
        computed_geometry_order: Vec::new(),
        computed_geometry_values: HashMap::new(),
        explicit_none_geometry_values: Default::default(),
        geometry_input_targets: HashMap::new(),
        geometry_collection_nodes: HashMap::new(),
        geometry_frame_map_sources: None,
        optional_geometry_iteration_sources: Default::default(),
        explicit_none_geometry_binders: std::collections::HashSet::new(),
        geometry_match_scalar_bindings: Default::default(),
        geometry_value_binders: HashMap::from([(
            "binder:line".to_owned(),
            GeometryInputTarget::Drawable {
                element_id: "drawable:line".to_owned(),
                geometry_type: "line".to_owned(),
                point_key: None,
                stage_path: Some(vec!["base".to_owned()]),
            },
        )]),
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

    for entry in &entries {
        evaluate_geometry_value_entry(entry, &EmptyBindingResolver::default(), &mut state);
    }

    let value = |source_id: &str| state.computed_geometry_values.get(&occurrence(source_id));
    let expected_line = |geometry: &Value| {
        let start = geometry.get("start").expect("line start");
        let end = geometry.get("end").expect("line end");
        json!({
            "kind": "line",
            "start": { "x": start["x"], "y": start["y"] },
            "end": { "x": end["x"], "y": end["y"] },
            "length": geometry["length"],
            "startAngleDeg": geometry["startAngleDeg"],
            "endAngleDeg": geometry["endAngleDeg"],
            "startTangentAngleDeg": geometry["startTangentAngleDeg"],
            "endTangentAngleDeg": geometry["endTangentAngleDeg"]
        })
    };
    let expected_path = |geometry: &Value| {
        let segment = &geometry["segments"][0];
        json!({
            "kind": "polyline",
            "segments": [{
                "start": { "x": segment["start"]["x"], "y": segment["start"]["y"] },
                "end": { "x": segment["end"]["x"], "y": segment["end"]["y"] },
                "length": segment["length"]
            }],
            "closed": false,
            "start": { "x": geometry["start"]["x"], "y": geometry["start"]["y"] },
            "end": { "x": geometry["end"]["x"], "y": geometry["end"]["y"] },
            "length": geometry["length"],
            "startTangentAngleDeg": geometry["startTangentAngleDeg"],
            "endTangentAngleDeg": geometry["endTangentAngleDeg"]
        })
    };

    for source_id in [
        "value:base-line",
        "value:line-alias",
        "value:line-chain",
        "value:binder-base-line",
    ] {
        assert_eq!(
            value(source_id),
            Some(&expected_line(&line_base)),
            "{source_id}"
        );
    }
    for source_id in ["value:named-line", "value:binder-stage-override-line"] {
        assert_eq!(
            value(source_id),
            Some(&expected_line(&line_named)),
            "{source_id}"
        );
    }
    for source_id in ["value:explicit-final-line", "value:implicit-final-line"] {
        assert_eq!(
            value(source_id),
            Some(&expected_line(&line_final)),
            "{source_id}"
        );
    }
    for source_id in ["value:base-path", "value:path-alias", "value:path-chain"] {
        assert_eq!(
            value(source_id),
            Some(&expected_path(&path_base)),
            "{source_id}"
        );
    }
    assert_eq!(value("value:named-path"), Some(&expected_path(&path_named)));
    for source_id in ["value:explicit-final-path", "value:implicit-final-path"] {
        assert_eq!(
            value(source_id),
            Some(&expected_path(&path_final)),
            "{source_id}"
        );
    }
    assert!(state.geometry_value_errors.is_empty());
    assert!(state.computed_geometry_values.values().all(|value| {
        !value.as_object().is_some_and(|object| {
            object.contains_key("elementId")
                || object.contains_key("name")
                || object.contains_key("startPointId")
        })
    }));
}

#[test]
fn geometry_references_project_exact_identity_free_values_from_drawables_and_values() {
    let point = |id: &str, x: f64, y: f64| {
        json!({
            "kind": "point",
            "elementId": id,
            "name": format!("{id}.point"),
            "x": x,
            "y": y,
            "pointId": format!("{id}.source")
        })
    };
    let line = json!({
        "kind": "line",
        "elementId": "line:id",
        "name": "Line",
        "startPointId": "line:start-id",
        "endPointId": "line:end-id",
        "start": point("line:start", 0.0, 0.0),
        "end": point("line:end", 3.0, 4.0),
        "length": 5.0,
        "startAngleDeg": 53.13010235415598,
        "endAngleDeg": 53.13010235415598,
        "startTangentAngleDeg": 53.13010235415598,
        "endTangentAngleDeg": 53.13010235415598,
        "drawableMetadata": { "keep": false }
    });
    let arc_line = json!({
        "kind": "arcLine",
        "elementId": "arc:id",
        "name": "Arc",
        "centerPointId": "arc:center-id",
        "startPointId": "arc:start-id",
        "endPointId": "arc:end-id",
        "center": point("arc:center", 0.0, 0.0),
        "start": point("arc:start", 10.0, 0.0),
        "end": point("arc:end", 0.0, 10.0),
        "radius": 10.0,
        "startAngleDeg": 0.0,
        "endAngleDeg": 90.0,
        "startTangentAngleDeg": 90.0,
        "endTangentAngleDeg": 180.0,
        "sweepAngleDeg": 90.0,
        "length": 15.707963267948966
    });
    let bezier = json!({
        "kind": "bezierCurve",
        "elementId": "bezier:id",
        "name": "Bezier",
        "intermediatePointIds": ["bezier:intermediate"],
        "intermediateSlotIds": ["bezier:slot"],
        "segments": [{
            "elementId": "bezier:segment",
            "start": point("bezier:start", 0.0, 0.0),
            "control1": point("bezier:control1", 1.0, 2.0),
            "control2": point("bezier:control2", 3.0, 2.0),
            "end": point("bezier:end", 4.0, 0.0),
            "drawableHandleData": true
        }],
        "length": 5.268
    });
    let polyline = json!({
        "kind": "polyline",
        "elementId": "polyline:id",
        "name": "Polyline",
        "pointIds": ["polyline:a", "polyline:b", "polyline:c"],
        "segments": [
            { "elementId": "polyline:segment-a", "start": point("polyline:a", 0.0, 0.0), "end": point("polyline:b", 3.0, 4.0), "length": 5.0 },
            { "elementId": "polyline:segment-b", "start": point("polyline:b", 3.0, 4.0), "end": point("polyline:c", 3.0, 0.0), "length": 4.0 }
        ],
        "closed": false,
        "start": point("polyline:a", 0.0, 0.0),
        "end": point("polyline:c", 3.0, 0.0),
        "length": 9.0,
        "startTangentAngleDeg": 53.13010235415598,
        "endTangentAngleDeg": -90.0
    });
    let mixed_segments = json!([
        { "kind": "line", "elementId": "offset:line", "start": point("offset:line:start", 0.0, 0.0), "end": point("offset:line:end", 1.0, 0.0), "length": 1.0, "baseLineIds": ["base:line"] },
        { "kind": "bezier", "elementId": "offset:bezier", "start": point("offset:bezier:start", 1.0, 0.0), "control1": point("offset:bezier:control1", 2.0, 1.0), "control2": point("offset:bezier:control2", 3.0, 1.0), "end": point("offset:bezier:end", 4.0, 0.0), "length": 3.5, "baseLineIds": ["base:bezier"] },
        { "kind": "arc", "elementId": "offset:arc", "center": point("offset:arc:center", 4.0, 1.0), "start": point("offset:arc:start", 4.0, 0.0), "end": point("offset:arc:end", 5.0, 1.0), "radius": 1.0, "startAngleDeg": -90.0, "sweepAngleDeg": 90.0, "length": std::f64::consts::FRAC_PI_2, "centerPointId": "offset:arc:center-id" }
    ]);
    let path_value = |kind: &str| {
        json!({
            "kind": kind,
            "elementId": format!("{kind}:id"),
            "name": kind,
            "pathIds": ["source:path"],
            "baseLineIds": ["source:line"],
            "start": point("path:start", 0.0, 0.0),
            "end": point("path:end", 5.0, 1.0),
            "segments": mixed_segments,
            "closed": false,
            "length": 6.070796326794897,
            "startTangentAngleDeg": 0.0,
            "endTangentAngleDeg": 90.0
        })
    };
    let geometries = vec![
        (
            "point",
            "point",
            json!({ "kind": "point", "elementId": "point:id", "name": "Point", "x": 2.0, "y": 3.0 }),
            json!({ "kind": "point", "x": 2.0, "y": 3.0 }),
        ),
        (
            "line",
            "line",
            line,
            json!({
                "kind": "line", "start": { "x": 0.0, "y": 0.0 }, "end": { "x": 3.0, "y": 4.0 }, "length": 5.0,
                "startAngleDeg": 53.13010235415598, "endAngleDeg": 53.13010235415598,
                "startTangentAngleDeg": 53.13010235415598, "endTangentAngleDeg": 53.13010235415598
            }),
        ),
        (
            "arcLine",
            "path",
            arc_line,
            json!({
                "kind": "arcLine", "center": { "x": 0.0, "y": 0.0 }, "start": { "x": 10.0, "y": 0.0 }, "end": { "x": 0.0, "y": 10.0 },
                "radius": 10.0, "startAngleDeg": 0.0, "endAngleDeg": 90.0, "startTangentAngleDeg": 90.0,
                "endTangentAngleDeg": 180.0, "sweepAngleDeg": 90.0, "length": 15.707963267948966
            }),
        ),
        (
            "bezierCurve",
            "path",
            bezier,
            json!({
                "kind": "bezierCurve", "segments": [{
                    "start": { "x": 0.0, "y": 0.0 }, "control1": { "x": 1.0, "y": 2.0 },
                    "control2": { "x": 3.0, "y": 2.0 }, "end": { "x": 4.0, "y": 0.0 }
                }], "length": 5.268
            }),
        ),
        (
            "polyline",
            "path",
            polyline,
            json!({
                "kind": "polyline", "segments": [
                    { "start": { "x": 0.0, "y": 0.0 }, "end": { "x": 3.0, "y": 4.0 }, "length": 5.0 },
                    { "start": { "x": 3.0, "y": 4.0 }, "end": { "x": 3.0, "y": 0.0 }, "length": 4.0 }
                ], "closed": false, "start": { "x": 0.0, "y": 0.0 }, "end": { "x": 3.0, "y": 0.0 },
                "length": 9.0, "startTangentAngleDeg": 53.13010235415598, "endTangentAngleDeg": -90.0
            }),
        ),
        (
            "offsetLine",
            "path",
            path_value("offsetLine"),
            json!({
                "kind": "offsetLine", "start": { "x": 0.0, "y": 0.0 }, "end": { "x": 5.0, "y": 1.0 },
                "segments": [
                    { "kind": "line", "start": { "x": 0.0, "y": 0.0 }, "end": { "x": 1.0, "y": 0.0 }, "length": 1.0 },
                    { "kind": "bezier", "start": { "x": 1.0, "y": 0.0 }, "control1": { "x": 2.0, "y": 1.0 }, "control2": { "x": 3.0, "y": 1.0 }, "end": { "x": 4.0, "y": 0.0 }, "length": 3.5 },
                    { "kind": "arc", "center": { "x": 4.0, "y": 1.0 }, "start": { "x": 4.0, "y": 0.0 }, "end": { "x": 5.0, "y": 1.0 }, "radius": 1.0, "startAngleDeg": -90.0, "sweepAngleDeg": 90.0, "length": std::f64::consts::FRAC_PI_2 }
                ], "closed": false, "length": 6.070796326794897,
                "startTangentAngleDeg": 0.0, "endTangentAngleDeg": 90.0
            }),
        ),
        (
            "joinedPath",
            "path",
            path_value("joinedPath"),
            json!({
                "kind": "joinedPath", "start": { "x": 0.0, "y": 0.0 }, "end": { "x": 5.0, "y": 1.0 },
                "segments": [
                    { "kind": "line", "start": { "x": 0.0, "y": 0.0 }, "end": { "x": 1.0, "y": 0.0 }, "length": 1.0 },
                    { "kind": "bezier", "start": { "x": 1.0, "y": 0.0 }, "control1": { "x": 2.0, "y": 1.0 }, "control2": { "x": 3.0, "y": 1.0 }, "end": { "x": 4.0, "y": 0.0 }, "length": 3.5 },
                    { "kind": "arc", "center": { "x": 4.0, "y": 1.0 }, "start": { "x": 4.0, "y": 0.0 }, "end": { "x": 5.0, "y": 1.0 }, "radius": 1.0, "startAngleDeg": -90.0, "sweepAngleDeg": 90.0, "length": std::f64::consts::FRAC_PI_2 }
                ], "closed": false, "length": 6.070796326794897,
                "startTangentAngleDeg": 0.0, "endTangentAngleDeg": 90.0
            }),
        ),
    ];

    let mut computed_geometry = HashMap::new();
    let mut computed_geometry_values = HashMap::new();
    let mut program = Vec::new();
    let mut expected = HashMap::new();
    for (index, (kind, interface_type, drawable, value)) in geometries.into_iter().enumerate() {
        let drawable_id = format!("drawable:{kind}");
        let materialized_id = format!("materialized:{kind}");
        let materialized_occurrence = GeometryValueOccurrence {
            source_statement_id: materialized_id.clone(),
            instance_path: Vec::new(),
            mapped_member_index: None,
            runtime_generation: None,
        };
        computed_geometry.insert(drawable_id.clone(), drawable.clone());
        computed_geometry_values.insert(materialized_occurrence.clone(), drawable);

        for (alias_index, (alias_id, target)) in [
            (
                format!("alias:drawable:{kind}"),
                json!({ "kind": "drawable", "statementId": drawable_id, "statementIndex": 0, "geometryType": interface_type }),
            ),
            (
                format!("alias:value:{kind}"),
                json!({ "kind": "geometryValue", "statementId": materialized_id, "statementIndex": 0, "geometryType": interface_type, "occurrence": materialized_occurrence }),
            ),
        ]
        .into_iter()
        .enumerate()
        {
            let occurrence = GeometryValueOccurrence {
                source_statement_id: alias_id.clone(),
                instance_path: Vec::new(),
                mapped_member_index: None,
                runtime_generation: None,
            };
            program.push(json!({
                "sourceStatementId": alias_id,
                "sourceStatementIndex": index * 2 + alias_index,
                "declaredInterfaceType": interface_type,
                "occurrence": { "sourceStatementId": occurrence.source_statement_id, "instancePath": [] },
                "executionPosition": (index * 2 + alias_index) as f64,
                "construction": { "kind": "reference", "target": target }
            }));
            expected.insert(occurrence, value.clone());
        }
    }

    computed_geometry.insert(
        "drawable:unsupported".to_owned(),
        json!({ "kind": "unsupportedGeometry", "elementId": "unsupported:id" }),
    );
    program.push(json!({
        "sourceStatementId": "alias:unsupported",
        "sourceStatementIndex": expected.len(),
        "declaredInterfaceType": "path",
        "occurrence": { "sourceStatementId": "alias:unsupported", "instancePath": [] },
        "executionPosition": expected.len() as f64,
        "construction": {
            "kind": "reference",
            "target": { "kind": "drawable", "statementId": "drawable:unsupported", "statementIndex": 0, "geometryType": "path" }
        }
    }));

    let entries = decode_geometry_value_program(Some(&Value::Array(program)))
        .expect("valid drawable and value references");
    let mut state = EvaluationState {
        generated_read_availability: Default::default(),
        actual_reads: Default::default(),
        local_loop_inspection: None,
        effective_style: Default::default(),
        lazy_geometry_value_programs: HashMap::new(),
        elements: Vec::new(),
        elements_by_id: HashMap::new(),
        drawing_modifiers: Value::Array(Vec::new()),
        group_states: HashMap::new(),
        computed_geometry,
        mirror_copy_previews: HashMap::new(),
        mirror_copy_preview_order: Vec::new(),
        base_transformation_geometry: HashMap::new(),
        transformation_stage_geometry: HashMap::new(),
        completed_transformation_recipe_indices: HashSet::new(),
        completed_transformation_targets: HashMap::new(),
        transformation_dependency_plans: None,
        computed_geometry_order: Vec::new(),
        computed_geometry_values,
        explicit_none_geometry_values: Default::default(),
        geometry_input_targets: HashMap::new(),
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

    for entry in &entries {
        evaluate_geometry_value_entry(entry, &EmptyBindingResolver::default(), &mut state);
    }

    assert_eq!(state.geometry_value_errors.len(), 1);
    assert_eq!(
        state.geometry_value_errors[0].message,
        "Geometry value reference is unavailable at runtime."
    );
    assert_eq!(state.computed_geometry_values.len(), expected.len() + 7);
    assert!(!state
        .computed_geometry_values
        .contains_key(&GeometryValueOccurrence {
            source_statement_id: "alias:unsupported".to_owned(),
            instance_path: Vec::new(),
            mapped_member_index: None,
            runtime_generation: None,
        }));
    for (occurrence, value) in expected {
        assert_eq!(
            state.computed_geometry_values.get(&occurrence),
            Some(&value),
            "{} did not match its canonical structural projection",
            occurrence.source_statement_id
        );
    }
}

#[test]
fn pure_bezier_feature_points_accept_pure_sources_and_remain_identity_free() {
    let curve_occurrence = json!({
        "sourceStatementId": "value:curve",
        "instancePath": []
    });
    let extreme_occurrence = json!({
        "sourceStatementId": "value:extreme",
        "instancePath": []
    });
    let bulge_occurrence = json!({
        "sourceStatementId": "value:bulge",
        "instancePath": []
    });
    let curve_target = json!({
        "kind": "geometryValue",
        "statementId": "value:curve",
        "statementIndex": 0,
        "geometryType": "path",
        "occurrence": curve_occurrence.clone()
    });
    let curve = json!({
        "kind": "bezier",
        "start": { "kind": "coordinate", "x": number(0.0), "y": number(0.0) },
        "end": { "kind": "coordinate", "x": number(10.0), "y": number(0.0) },
        "startAngleDeg": number(90.0),
        "startLength": number(10.0),
        "endAngleDeg": number(-90.0),
        "endLength": number(10.0),
        "intermediates": []
    });
    let feature_source = json!({ "kind": "target", "target": curve_target.clone() });
    let program = vec![
        json!({
            "sourceStatementId": "value:curve",
            "sourceStatementIndex": 0,
            "declaredInterfaceType": "path",
            "occurrence": curve_occurrence,
            "executionPosition": 0.0,
            "construction": curve
        }),
        json!({
            "sourceStatementId": "value:extreme",
            "sourceStatementIndex": 1,
            "declaredInterfaceType": "point",
            "occurrence": extreme_occurrence,
            "executionPosition": 1.0,
            "construction": {
                "kind": "bezierExtremePoint",
                "source": feature_source,
                "segmentIndex": number(0.0),
                "direction": number(450.0)
            }
        }),
        json!({
            "sourceStatementId": "value:bulge",
            "sourceStatementIndex": 2,
            "declaredInterfaceType": "point",
            "occurrence": bulge_occurrence,
            "executionPosition": 2.0,
            "construction": {
                "kind": "bezierBulgePoint",
                "source": { "kind": "target", "target": curve_target },
                "segmentIndex": number(0.0)
            }
        }),
    ];

    let result = evaluate_document_input(input(Vec::new(), program));

    assert!(result.errors.is_empty());
    assert!(result.geometry_value_errors.is_empty());
    assert!(result.computed_geometry.is_empty());
    assert_eq!(result.computed_geometry_values.len(), 3);
    for value in result.computed_geometry_values.iter().skip(1) {
        assert_eq!(value["value"]["kind"], "point");
        assert!((value["value"]["x"].as_f64().unwrap() - 5.0).abs() < 1e-10);
        assert!((value["value"]["y"].as_f64().unwrap() - 7.5).abs() < 1e-10);
        assert!(value["value"].get("elementId").is_none());
        assert!(value["value"].get("name").is_none());
    }
}

#[test]
fn pure_bezier_feature_points_report_occurrence_owned_source_and_segment_errors() {
    let source_occurrence = json!({
        "sourceStatementId": "value:source",
        "instancePath": []
    });
    let invalid_occurrence = json!({
        "sourceStatementId": "value:invalid",
        "instancePath": ["instance:one"]
    });
    let source_target = json!({
        "kind": "geometryValue",
        "statementId": "value:source",
        "statementIndex": 0,
        "geometryType": "path",
        "occurrence": source_occurrence.clone()
    });
    let source = json!({
        "kind": "segment",
        "start": { "kind": "coordinate", "x": number(0.0), "y": number(0.0) },
        "end": { "kind": "coordinate", "x": number(10.0), "y": number(0.0) }
    });
    let program = vec![
        json!({
            "sourceStatementId": "value:source",
            "sourceStatementIndex": 0,
            "declaredInterfaceType": "path",
            "occurrence": source_occurrence,
            "executionPosition": 0.0,
            "construction": source
        }),
        json!({
            "sourceStatementId": "value:invalid",
            "sourceStatementIndex": 1,
            "declaredInterfaceType": "point",
            "occurrence": invalid_occurrence.clone(),
            "executionPosition": 1.0,
            "construction": {
                "kind": "bezierExtremePoint",
                "source": { "kind": "target", "target": source_target },
                "segmentIndex": number(0.0),
                "direction": number(90.0)
            }
        }),
    ];
    let result = evaluate_document_input(input(Vec::new(), program));
    assert!(result.errors.is_empty());
    assert_eq!(result.computed_geometry_values.len(), 1);
    assert_eq!(result.geometry_value_errors.len(), 1);
    assert_eq!(
        result.geometry_value_errors[0].occurrence.instance_path,
        vec!["instance:one"]
    );
    assert_eq!(
        result.geometry_value_errors[0].message,
        "Bezier feature-point construction requires a computed Bezier curve source."
    );

    let source_occurrence = json!({
        "sourceStatementId": "value:curve",
        "instancePath": []
    });
    let feature_occurrence = json!({
        "sourceStatementId": "value:feature",
        "instancePath": []
    });
    let curve_target = json!({
        "kind": "geometryValue",
        "statementId": "value:curve",
        "statementIndex": 0,
        "geometryType": "path",
        "occurrence": source_occurrence.clone()
    });
    let curve = json!({
        "kind": "bezier",
        "start": { "kind": "coordinate", "x": number(0.0), "y": number(0.0) },
        "end": { "kind": "coordinate", "x": number(10.0), "y": number(0.0) },
        "startAngleDeg": number(0.0),
        "startLength": number(0.0),
        "endAngleDeg": number(0.0),
        "endLength": number(0.0),
        "intermediates": []
    });
    let range_program = vec![
        json!({
            "sourceStatementId": "value:curve",
            "sourceStatementIndex": 0,
            "declaredInterfaceType": "path",
            "occurrence": source_occurrence,
            "executionPosition": 0.0,
            "construction": curve
        }),
        json!({
            "sourceStatementId": "value:feature",
            "sourceStatementIndex": 1,
            "declaredInterfaceType": "point",
            "occurrence": feature_occurrence,
            "executionPosition": 1.0,
            "construction": {
                "kind": "bezierBulgePoint",
                "source": { "kind": "target", "target": curve_target },
                "segmentIndex": number(1.0)
            }
        }),
    ];
    let result = evaluate_document_input(input(Vec::new(), range_program));
    assert!(result.errors.is_empty());
    assert_eq!(result.computed_geometry_values.len(), 1);
    assert_eq!(
        result.geometry_value_errors[0].message,
        "bezierBulgePoint segmentIndex 1 is outside the source Bezier segment range (1 segments)."
    );
}

#[test]
fn coordinate_value_stays_out_of_drawable_geometry_and_feeds_a_line() {
    let occurrence = json!({
        "sourceStatementId": "value:p",
        "instancePath": []
    });
    let element = json!({
        "id": "drawable:line",
        "name": "L",
        "type": "line",
        "activity": "visible",
        "startPoint": { "mode": "geometryValue", "occurrence": occurrence.clone() },
        "endPoint": { "mode": "coordinate", "x": 30, "y": 20 }
    });
    let program = json!({
        "sourceStatementId": "value:p",
        "sourceStatementIndex": 0,
        "declaredInterfaceType": "point",
        "occurrence": occurrence,
        "executionPosition": -0.5,
        "construction": {
            "kind": "coordinate",
            "x": number(10.0),
            "y": number(20.0)
        }
    });

    let result = evaluate_document_input(input(vec![element], vec![program]));
    assert_eq!(result.errors.len(), 0);
    assert_eq!(result.computed_geometry_values.len(), 1);
    assert_eq!(result.computed_geometry.len(), 1);
    assert_eq!(result.evaluated_element_ids, vec!["drawable:line"]);
    assert_eq!(result.effective_visible_element_ids, vec!["drawable:line"]);
    assert_eq!(result.effective_enabled_element_ids, vec!["drawable:line"]);
    assert_eq!(result.computed_geometry_values[0]["value"]["kind"], "point");
    assert_eq!(result.computed_geometry[0]["start"]["x"], 10.0);
    assert_eq!(result.computed_geometry[0]["length"], 20.0);
}

#[test]
fn polar_point_and_line_values_use_identity_free_geometry_and_defaults() {
    let point_occurrence = json!({
        "sourceStatementId": "value:polar-point",
        "instancePath": []
    });
    let default_point_occurrence = json!({
        "sourceStatementId": "value:polar-default-point",
        "instancePath": []
    });
    let line_occurrence = json!({
        "sourceStatementId": "value:polar-line",
        "instancePath": []
    });
    let point_target = json!({
        "kind": "geometryValue",
        "statementId": "value:polar-point",
        "statementIndex": 1,
        "geometryType": "point",
        "occurrence": point_occurrence.clone()
    });
    let program = vec![
        json!({
            "sourceStatementId": "value:polar-point",
            "sourceStatementIndex": 1,
            "declaredInterfaceType": "point",
            "occurrence": point_occurrence,
            "executionPosition": 1.0,
            "construction": {
                "kind": "polarPoint",
                "from": { "kind": "coordinate", "x": number(10.0), "y": number(20.0) },
                "angleDeg": number(90.0),
                "distance": number(20.0)
            }
        }),
        json!({
            "sourceStatementId": "value:polar-default-point",
            "sourceStatementIndex": 2,
            "declaredInterfaceType": "point",
            "occurrence": default_point_occurrence,
            "executionPosition": 2.0,
            "construction": {
                "kind": "polarPoint",
                "from": { "kind": "coordinate", "x": number(10.0), "y": number(20.0) },
                "angleDeg": number(0.0),
                "distance": number(0.0)
            }
        }),
        json!({
            "sourceStatementId": "value:polar-line",
            "sourceStatementIndex": 3,
            "declaredInterfaceType": "line",
            "occurrence": line_occurrence,
            "executionPosition": 3.0,
            "construction": {
                "kind": "polarLine",
                "start": { "kind": "target", "target": point_target },
                "angleDeg": number(30.0),
                "length": number(100.0)
            }
        }),
    ];

    let result = evaluate_document_input(input(Vec::new(), program));
    assert!(result.errors.is_empty());
    assert!(result.geometry_value_errors.is_empty());
    assert_eq!(result.computed_geometry.len(), 0);
    assert_eq!(result.computed_geometry_values.len(), 3);

    let point = &result.computed_geometry_values[0]["value"];
    assert_eq!(point["kind"], "point");
    assert!((point["x"].as_f64().unwrap() - 10.0).abs() < 1e-12);
    assert_eq!(point["y"], 40.0);
    assert!(point.get("elementId").is_none());
    assert!(point.get("name").is_none());

    let default_point = &result.computed_geometry_values[1]["value"];
    assert_eq!(
        default_point,
        &json!({ "kind": "point", "x": 10.0, "y": 20.0 })
    );

    let line = &result.computed_geometry_values[2]["value"];
    assert_eq!(line["kind"], "line");
    assert!((line["start"]["x"].as_f64().unwrap() - 10.0).abs() < 1e-12);
    assert_eq!(line["start"]["y"], 40.0);
    assert!(
        (line["end"]["x"].as_f64().unwrap() - (10.0 + 30_f64.to_radians().cos() * 100.0)).abs()
            < 1e-12
    );
    assert!(
        (line["end"]["y"].as_f64().unwrap() - (40.0 + 30_f64.to_radians().sin() * 100.0)).abs()
            < 1e-12
    );
    assert!((line["length"].as_f64().unwrap() - 100.0).abs() < 1e-12);
    assert!(line.get("elementId").is_none());
    assert!(line.get("name").is_none());
}

#[test]
fn offset_point_and_line_values_stay_identity_free_and_reuse_drawable_geometry() {
    let point_occurrence = json!({
        "sourceStatementId": "value:point",
        "instancePath": []
    });
    let path_occurrence = json!({
        "sourceStatementId": "value:path",
        "instancePath": []
    });
    let elements = vec![
        json!({
            "id": "drawable:point",
            "name": "P",
            "type": "freePoint",
            "activity": "visible",
            "x": 1,
            "y": 2
        }),
        json!({
            "id": "drawable:line",
            "name": "L",
            "type": "line",
            "activity": "visible",
            "startPoint": { "mode": "coordinate", "x": 0, "y": 0 },
            "endPoint": { "mode": "coordinate", "x": 10, "y": 0 }
        }),
    ];
    let program = vec![
        json!({
            "sourceStatementId": "value:point",
            "sourceStatementIndex": 2,
            "declaredInterfaceType": "point",
            "occurrence": point_occurrence,
            "executionPosition": 1.5,
            "construction": {
                "kind": "offsetPoint",
                "from": {
                    "kind": "target",
                    "target": { "kind": "drawable", "statementId": "drawable:point", "statementIndex": 0, "geometryType": "point" }
                },
                "dx": number(3.0),
                "dy": number(-4.0)
            }
        }),
        json!({
            "sourceStatementId": "value:path",
            "sourceStatementIndex": 3,
            "declaredInterfaceType": "path",
            "occurrence": path_occurrence,
            "executionPosition": 2.5,
            "construction": {
                "kind": "offsetPath",
                "sources": [{ "kind": "drawable", "statementId": "drawable:line", "statementIndex": 1, "geometryType": "line" }],
                "distance": number(2.0),
                "side": side_choice("right"),
                "closed": boolean(false),
                "suppressTrimWarnings": boolean(false)
            }
        }),
    ];

    let result = evaluate_document_input(input(elements, program));
    assert!(result.errors.is_empty());
    assert_eq!(result.computed_geometry.len(), 2);
    assert_eq!(result.computed_geometry_values.len(), 2);
    assert_eq!(
        result.computed_geometry_values[0]["value"],
        json!({ "kind": "point", "x": 4.0, "y": -2.0 })
    );
    let path = &result.computed_geometry_values[1]["value"];
    assert_eq!(path["kind"], "offsetLine");
    assert_eq!(path["start"], json!({ "x": 0.0, "y": -2.0 }));
    assert_eq!(path["end"], json!({ "x": 10.0, "y": -2.0 }));
    assert_eq!(path.as_object().map(serde_json::Map::len), Some(8));
    assert!(path.get("elementId").is_none());
    assert!(path.get("name").is_none());
    assert_eq!(path["segments"][0]["kind"], "line");
    assert_eq!(
        path["segments"][0].as_object().map(serde_json::Map::len),
        Some(4)
    );
    assert!(path["segments"][0].get("elementId").is_none());
    assert!(path["segments"][0]["start"].get("elementId").is_none());
    assert_eq!(
        path["segments"][0]["start"]
            .as_object()
            .map(serde_json::Map::len),
        Some(2)
    );
}

#[test]
fn drawable_free_point_and_immutable_coordinate_share_the_coordinate_kernel() {
    let occurrence = json!({
        "sourceStatementId": "value:p",
        "instancePath": []
    });
    let drawable = json!({
        "id": "drawable:point",
        "name": "P",
        "type": "freePoint",
        "activity": "visible",
        "x": 10,
        "y": 20
    });
    let program = json!({
        "sourceStatementId": "value:p",
        "sourceStatementIndex": 0,
        "declaredInterfaceType": "point",
        "occurrence": occurrence,
        "executionPosition": -0.5,
        "construction": {
            "kind": "coordinate",
            "x": number(10.0),
            "y": number(20.0)
        }
    });

    let result = evaluate_document_input(input(vec![drawable], vec![program]));
    assert_eq!(result.errors.len(), 0);
    assert_eq!(result.computed_geometry[0]["x"], 10.0);
    assert_eq!(result.computed_geometry[0]["y"], 20.0);
    assert_eq!(result.computed_geometry_values[0]["value"]["x"], 10.0);
    assert_eq!(result.computed_geometry_values[0]["value"]["y"], 20.0);
    assert!(result.computed_geometry_values[0]["value"]
        .get("elementId")
        .is_none());
}

#[test]
fn drawable_and_value_segments_share_the_same_structural_numeric_fields() {
    let occurrence = json!({
        "sourceStatementId": "value:line",
        "instancePath": []
    });
    let element = json!({
        "id": "drawable:line",
        "name": "L",
        "type": "line",
        "activity": "visible",
        "startPoint": { "mode": "coordinate", "x": 0, "y": 0 },
        "endPoint": { "mode": "coordinate", "x": 3, "y": 4 }
    });
    let program = json!({
        "sourceStatementId": "value:line",
        "sourceStatementIndex": 0,
        "declaredInterfaceType": "line",
        "occurrence": occurrence,
        "executionPosition": -0.5,
        "construction": {
            "kind": "segment",
            "start": { "kind": "coordinate", "x": number(0.0), "y": number(0.0) },
            "end": { "kind": "coordinate", "x": number(3.0), "y": number(4.0) }
        }
    });

    let result = evaluate_document_input(input(vec![element], vec![program]));
    assert!(result.errors.is_empty());
    let drawable = &result.computed_geometry[0];
    let value = &result.computed_geometry_values[0]["value"];
    for field in ["length", "startAngleDeg", "endAngleDeg"] {
        assert_eq!(
            drawable[field], value[field],
            "structural field {field} diverged"
        );
    }
    for field in ["start", "end"] {
        assert_eq!(
            drawable[field]["x"], value[field]["x"],
            "structural field {field}.x diverged"
        );
        assert_eq!(
            drawable[field]["y"], value[field]["y"],
            "structural field {field}.y diverged"
        );
    }
    assert_eq!(drawable["start"]["elementId"], json!("drawable:line:start"));
    assert!(value["start"].get("elementId").is_none());
}

#[test]
fn direct_arc_value_uses_identity_free_arc_geometry_and_feeds_endpoint_anchor() {
    let occurrence = json!({
        "sourceStatementId": "value:arc",
        "instancePath": []
    });
    let element = json!({
        "id": "drawable:line",
        "name": "L",
        "type": "line",
        "activity": "visible",
        "startPoint": { "mode": "geometryValue", "occurrence": occurrence.clone(), "pointKey": "start" },
        "endPoint": { "mode": "coordinate", "x": 0, "y": 10 }
    });
    let program = json!({
        "sourceStatementId": "value:arc",
        "sourceStatementIndex": 0,
        "declaredInterfaceType": "path",
        "occurrence": occurrence,
        "executionPosition": -0.5,
        "construction": {
            "kind": "arc",
            "center": { "kind": "coordinate", "x": number(0.0), "y": number(0.0) },
            "radius": number(10.0),
            "startAngleDeg": number(0.0),
            "endAngleDeg": number(90.0),
            "direction": choice("counterclockwise")
        }
    });

    let result = evaluate_document_input(input(vec![element], vec![program]));
    assert!(result.errors.is_empty());
    let value = &result.computed_geometry_values[0]["value"];
    assert_eq!(value["kind"], "arcLine");
    assert_eq!(value["center"], json!({ "x": 0.0, "y": 0.0 }));
    assert_eq!(value["start"], json!({ "x": 10.0, "y": 0.0 }));
    assert_eq!(value["radius"], 10.0);
    assert_eq!(value["sweepAngleDeg"], 90.0);
    assert!(value.get("elementId").is_none());
    assert!(value.get("name").is_none());
    assert!(value.get("centerPointId").is_none());
    assert_eq!(result.computed_geometry[0]["start"]["x"], 10.0);
    assert_eq!(result.computed_geometry[0]["start"]["y"], 0.0);
}

#[test]
fn through_value_shares_structural_arc_fields_with_drawable_three_point_arc() {
    let occurrence = json!({
        "sourceStatementId": "value:through",
        "instancePath": []
    });
    let drawable = json!({
        "id": "drawable:through",
        "name": "Arc",
        "type": "threePointArcLine",
        "activity": "visible",
        "point1": { "mode": "coordinate", "x": 10, "y": 0 },
        "point2": { "mode": "coordinate", "x": 0, "y": 10 },
        "point3": { "mode": "coordinate", "x": -10, "y": 0 },
        "startAngleDeg": 30,
        "endAngleDeg": 120
    });
    let program = json!({
        "sourceStatementId": "value:through",
        "sourceStatementIndex": 0,
        "declaredInterfaceType": "path",
        "occurrence": occurrence,
        "executionPosition": -0.5,
        "construction": {
            "kind": "through",
            "point1": { "kind": "coordinate", "x": number(10.0), "y": number(0.0) },
            "point2": { "kind": "coordinate", "x": number(0.0), "y": number(10.0) },
            "point3": { "kind": "coordinate", "x": number(-10.0), "y": number(0.0) },
            "startAngleDeg": number(30.0),
            "endAngleDeg": number(120.0)
        }
    });

    let result = evaluate_document_input(input(vec![drawable], vec![program]));

    assert!(result.errors.is_empty());
    assert_eq!(result.computed_geometry_values.len(), 1);
    let value = &result.computed_geometry_values[0]["value"];
    let drawable = &result.computed_geometry[0];
    for field in [
        "radius",
        "startAngleDeg",
        "endAngleDeg",
        "startTangentAngleDeg",
        "endTangentAngleDeg",
        "sweepAngleDeg",
        "length",
    ] {
        assert_eq!(
            drawable[field], value[field],
            "structural field {field} diverged"
        );
    }
    for field in ["center", "start", "end"] {
        assert_eq!(
            drawable[field]["x"], value[field]["x"],
            "structural field {field}.x diverged"
        );
        assert_eq!(
            drawable[field]["y"], value[field]["y"],
            "structural field {field}.y diverged"
        );
    }
    assert_eq!(drawable["elementId"], json!("drawable:through"));
    assert_eq!(drawable["name"], json!("Arc"));
    assert!(value.get("elementId").is_none());
    assert!(value.get("name").is_none());
}

#[test]
fn pure_polyline_values_preserve_open_closed_geometry_without_identity() {
    let open_occurrence = json!({
        "sourceStatementId": "value:polyline-open",
        "instancePath": []
    });
    let closed_occurrence = json!({
        "sourceStatementId": "value:polyline-closed",
        "instancePath": ["instance:one"]
    });
    let points = |closed: bool| {
        json!({
            "kind": "polyline",
            "points": [
                { "kind": "coordinate", "x": number(0.0), "y": number(0.0) },
                { "kind": "coordinate", "x": number(3.0), "y": number(4.0) },
                { "kind": "coordinate", "x": number(3.0), "y": number(0.0) }
            ],
            "closed": boolean(closed)
        })
    };
    let program = vec![
        json!({
            "sourceStatementId": "value:polyline-open",
            "sourceStatementIndex": 0,
            "declaredInterfaceType": "path",
            "occurrence": open_occurrence,
            "executionPosition": 0.0,
            "construction": points(false)
        }),
        json!({
            "sourceStatementId": "value:polyline-closed",
            "sourceStatementIndex": 1,
            "declaredInterfaceType": "path",
            "occurrence": closed_occurrence,
            "executionPosition": 1.0,
            "construction": points(true)
        }),
    ];

    let result = evaluate_document_input(input(Vec::new(), program));

    assert!(result.errors.is_empty());
    assert!(result.geometry_value_errors.is_empty());
    assert_eq!(result.computed_geometry_values.len(), 2);
    let open = &result.computed_geometry_values[0]["value"];
    let closed = &result.computed_geometry_values[1]["value"];
    assert_eq!(open["kind"], "polyline");
    assert_eq!(open["closed"], false);
    assert_eq!(open["length"], 9.0);
    assert_eq!(open["segments"].as_array().map(Vec::len), Some(2));
    assert_eq!(open["end"], json!({ "x": 3.0, "y": 0.0 }));
    assert_eq!(closed["kind"], "polyline");
    assert_eq!(closed["closed"], true);
    assert_eq!(closed["length"], 12.0);
    assert_eq!(closed["segments"].as_array().map(Vec::len), Some(3));
    assert_eq!(closed["end"], json!({ "x": 0.0, "y": 0.0 }));
    assert!(open.get("elementId").is_none());
    assert!(open.get("name").is_none());
}

#[test]
fn invalid_pure_polyline_cardinality_uses_occurrence_owned_error() {
    let occurrence = json!({
        "sourceStatementId": "value:polyline-invalid",
        "instancePath": []
    });
    let program = vec![json!({
        "sourceStatementId": "value:polyline-invalid",
        "sourceStatementIndex": 0,
        "declaredInterfaceType": "path",
        "occurrence": occurrence,
        "executionPosition": 0.0,
        "construction": {
            "kind": "polyline",
            "points": [{ "kind": "coordinate", "x": number(0.0), "y": number(0.0) }],
            "closed": boolean(false)
        }
    })];

    let result = evaluate_document_input(input(Vec::new(), program));

    assert!(result.errors.is_empty());
    assert!(result.computed_geometry_values.is_empty());
    assert_eq!(result.geometry_value_errors.len(), 1);
    assert_eq!(
        result.geometry_value_errors[0].message,
        "Polyline geometry value construction requires at least 2 finite points."
    );
    assert!(!serde_json::to_string(&result.geometry_value_errors)
        .expect("geometry value errors serialize")
        .contains("elementId"));
}

#[test]
fn invalid_through_values_use_exact_occurrence_owned_errors_without_drawable_identity() {
    let program = [
        ("value:through-duplicate", Vec::<&str>::new(), 0.0, 0.0, 0.0, 0.0, 1.0, 1.0),
        ("value:through-collinear", vec!["instance:one"], 0.0, 0.0, 1.0, 1.0, 2.0, 2.0),
    ]
    .into_iter()
    .map(|(source_statement_id, instance_path, point1_x, point1_y, point2_x, point2_y, point3_x, point3_y)| {
        json!({
            "sourceStatementId": source_statement_id,
            "sourceStatementIndex": 0,
            "declaredInterfaceType": "path",
            "occurrence": {
                "sourceStatementId": source_statement_id,
                "instancePath": instance_path
            },
            "executionPosition": 0.0,
            "construction": {
                "kind": "through",
                "point1": { "kind": "coordinate", "x": number(point1_x), "y": number(point1_y) },
                "point2": { "kind": "coordinate", "x": number(point2_x), "y": number(point2_y) },
                "point3": { "kind": "coordinate", "x": number(point3_x), "y": number(point3_y) },
                "startAngleDeg": number(0.0),
                "endAngleDeg": number(90.0)
            }
        })
    })
    .collect();

    let result = evaluate_document_input(input(Vec::new(), program));

    assert!(result.errors.is_empty());
    assert!(result.computed_geometry_values.is_empty());
    assert_eq!(result.geometry_value_errors.len(), 2);
    assert_eq!(
        result.geometry_value_errors[0].occurrence,
        super::types::GeometryValueOccurrence {
            source_statement_id: "value:through-duplicate".to_owned(),
            instance_path: Vec::new(),
            mapped_member_index: None,
            runtime_generation: None
        }
    );
    assert_eq!(
        result.geometry_value_errors[1].occurrence,
        super::types::GeometryValueOccurrence {
            source_statement_id: "value:through-collinear".to_owned(),
            instance_path: vec!["instance:one".to_owned()],
            mapped_member_index: None,
            runtime_generation: None
        }
    );
    assert!(result.geometry_value_errors.iter().all(|error| {
        error.message == "点1・点2・点3から円を作れません。3点が重複しているか、一直線上にあります。別の3点を指定してください。"
    }));
    let serialized = serde_json::to_value(&result).expect("EvaluationPayload must serialize");
    assert!(!serialized["geometryValueErrors"]
        .to_string()
        .contains("elementId"));
}

#[test]
fn invalid_direct_arc_radius_uses_occurrence_owned_errors_without_computed_values() {
    let program = [
        ("value:arc-zero", Vec::<&str>::new(), 0.0),
        ("value:arc-negative", vec!["instance:one"], -5.0),
    ]
    .into_iter()
    .map(|(source_statement_id, instance_path, radius)| {
        json!({
            "sourceStatementId": source_statement_id,
            "sourceStatementIndex": 0,
            "declaredInterfaceType": "path",
            "occurrence": {
                "sourceStatementId": source_statement_id,
                "instancePath": instance_path
            },
            "executionPosition": 0.0,
            "construction": {
                "kind": "arc",
                "center": { "kind": "coordinate", "x": number(0.0), "y": number(0.0) },
                "radius": number(radius),
                "startAngleDeg": number(0.0),
                "endAngleDeg": number(90.0),
                "direction": choice("counterclockwise")
            }
        })
    })
    .collect();

    let result = evaluate_document_input(input(Vec::new(), program));

    assert!(result.errors.is_empty());
    assert!(result.computed_geometry_values.is_empty());
    assert_eq!(result.geometry_value_errors.len(), 2);
    assert_eq!(
        result.geometry_value_errors[0]
            .occurrence
            .source_statement_id,
        "value:arc-zero"
    );
    assert!(result.geometry_value_errors[0]
        .occurrence
        .instance_path
        .is_empty());
    assert_eq!(
        result.geometry_value_errors[1]
            .occurrence
            .source_statement_id,
        "value:arc-negative"
    );
    assert_eq!(
        result.geometry_value_errors[1].occurrence.instance_path,
        vec!["instance:one"]
    );
    assert!(result
        .geometry_value_errors
        .iter()
        .all(|error| error.message == "円弧の半径は0より大きい値で指定してください。"));

    let serialized = serde_json::to_value(&result).expect("EvaluationPayload must serialize");
    assert_eq!(
        serialized["geometryValueErrors"][1],
        json!({
            "occurrence": {
                "sourceStatementId": "value:arc-negative",
                "instancePath": ["instance:one"]
            },
            "message": "円弧の半径は0より大きい値で指定してください。"
        })
    );
    assert!(!serialized["geometryValueErrors"]
        .to_string()
        .contains("elementId"));
}

#[test]
fn discriminated_geometry_value_target_reaches_a_read_only_intersection_consumer() {
    let occurrence = json!({
        "sourceStatementId": "value:line",
        "instancePath": []
    });
    let drawable_line = json!({
        "id": "vertical",
        "name": "vertical",
        "type": "line",
        "activity": "visible",
        "startPoint": { "mode": "coordinate", "x": 5, "y": -5 },
        "endPoint": { "mode": "coordinate", "x": 5, "y": 5 }
    });
    let intersection = json!({
        "id": "hit",
        "name": "hit",
        "type": "intersectionPoint",
        "activity": "visible",
        "line1Id": "missing-authored-id",
        "line2Id": "vertical",
        "intersectionIndex": 0,
        "useExtensions": false
    });
    let program = json!({
        "sourceStatementId": "value:line",
        "sourceStatementIndex": 0,
        "declaredInterfaceType": "line",
        "occurrence": occurrence,
        "executionPosition": -0.5,
        "construction": {
            "kind": "segment",
            "start": { "kind": "coordinate", "x": number(0.0), "y": number(0.0) },
            "end": { "kind": "coordinate", "x": number(10.0), "y": number(0.0) }
        }
    });
    let mut evaluation_input = input(vec![drawable_line, intersection], vec![program]);
    evaluation_input.geometry_input_targets = Some(json!([
        {
            "elementId": "hit",
            "parameters": [
                {
                    "parameterKey": "line1Id",
                    "target": {
                        "kind": "geometryValue",
                        "occurrence": occurrence,
                        "geometryType": "line"
                    }
                }
            ]
        }
    ]));

    let result = evaluate_document_input(evaluation_input);
    assert!(result.errors.is_empty());
    assert_eq!(result.computed_geometry[1]["x"], 5.0);
    assert_eq!(result.computed_geometry[1]["y"], 0.0);
}

#[test]
fn module_runtime_position_allows_geometry_property_read_after_backing_drawable() {
    let source = json!({
        "id": "source",
        "name": "source",
        "type": "freePoint",
        "activity": "visible",
        "x": 0,
        "y": 42
    });
    let property = json!({
        "kind": "geometryProperty",
        "span": { "start": 0, "end": 1 },
        "elementNameSpan": { "start": 0, "end": 1 },
        "propertySpan": { "start": 0, "end": 1 },
        "elementName": "source",
        "elementId": "source",
        "property": "y",
        "targetSourceOrder": 3.0,
        "type": { "kind": "number" }
    });
    let program = json!({
        "sourceStatementId": "value:module-point",
        "sourceStatementIndex": 1,
        "declaredInterfaceType": "point",
        "occurrence": { "sourceStatementId": "value:module-point", "instancePath": ["instance"] },
        "executionPosition": 4.5,
        "construction": { "kind": "coordinate", "x": number(0.0), "y": property }
    });
    let elements = vec![
        json!({ "id": "earlier-0", "name": "earlier-0", "type": "freePoint", "activity": "visible", "x": 0, "y": 0 }),
        json!({ "id": "earlier-1", "name": "earlier-1", "type": "freePoint", "activity": "visible", "x": 0, "y": 0 }),
        json!({ "id": "earlier-2", "name": "earlier-2", "type": "freePoint", "activity": "visible", "x": 0, "y": 0 }),
        source,
    ];
    let result = evaluate_document_input(input(elements, vec![program]));

    assert!(result.errors.is_empty());
    assert_eq!(
        result.computed_geometry_values[0]["value"],
        json!({ "kind": "point", "x": 0.0, "y": 42.0 })
    );
}

#[test]
fn pure_division_points_are_identity_free_and_feed_drawable_consumers() {
    let line_occurrence = json!({
        "sourceStatementId": "value:line",
        "instancePath": []
    });
    let between_ratio_occurrence = json!({
        "sourceStatementId": "value:between-ratio",
        "instancePath": []
    });
    let between_distance_occurrence = json!({
        "sourceStatementId": "value:between-distance",
        "instancePath": []
    });
    let on_line_ratio_occurrence = json!({
        "sourceStatementId": "value:on-line-ratio",
        "instancePath": []
    });
    let on_line_distance_occurrence = json!({
        "sourceStatementId": "value:on-line-distance",
        "instancePath": []
    });
    let line_target = json!({
        "kind": "geometryValue",
        "statementId": "value:line",
        "statementIndex": 0,
        "geometryType": "line",
        "occurrence": line_occurrence.clone()
    });
    let elements = vec![json!({
        "id": "drawable:consumer",
        "name": "Consumer",
        "type": "line",
        "activity": "visible",
        "startPoint": {
            "mode": "geometryValue",
            "occurrence": on_line_ratio_occurrence.clone()
        },
        "endPoint": {
            "mode": "geometryValue",
            "occurrence": between_distance_occurrence.clone()
        }
    })];
    let program = vec![
        json!({
            "sourceStatementId": "value:line",
            "sourceStatementIndex": 0,
            "declaredInterfaceType": "line",
            "occurrence": line_occurrence,
            "executionPosition": -5.0,
            "construction": {
                "kind": "segment",
                "start": { "kind": "coordinate", "x": number(0.0), "y": number(0.0) },
                "end": { "kind": "coordinate", "x": number(100.0), "y": number(0.0) }
            }
        }),
        json!({
            "sourceStatementId": "value:between-ratio",
            "sourceStatementIndex": 1,
            "declaredInterfaceType": "point",
            "occurrence": between_ratio_occurrence,
            "executionPosition": -4.0,
            "construction": {
                "kind": "between",
                "start": { "kind": "coordinate", "x": number(0.0), "y": number(0.0) },
                "end": { "kind": "coordinate", "x": number(100.0), "y": number(0.0) },
                "placement": { "kind": "ratio", "value": number(0.5) }
            }
        }),
        json!({
            "sourceStatementId": "value:between-distance",
            "sourceStatementIndex": 2,
            "declaredInterfaceType": "point",
            "occurrence": between_distance_occurrence,
            "executionPosition": -3.0,
            "construction": {
                "kind": "between",
                "start": { "kind": "coordinate", "x": number(0.0), "y": number(0.0) },
                "end": { "kind": "coordinate", "x": number(100.0), "y": number(0.0) },
                "placement": { "kind": "distance", "value": number(25.0) }
            }
        }),
        json!({
            "sourceStatementId": "value:on-line-ratio",
            "sourceStatementIndex": 3,
            "declaredInterfaceType": "point",
            "occurrence": on_line_ratio_occurrence,
            "executionPosition": -2.0,
            "construction": {
                "kind": "onLine",
                "line": { "kind": "target", "target": line_target.clone() },
                "endpointKey": "start",
                "placement": { "kind": "ratio", "value": number(0.5) }
            }
        }),
        json!({
            "sourceStatementId": "value:on-line-distance",
            "sourceStatementIndex": 4,
            "declaredInterfaceType": "point",
            "occurrence": on_line_distance_occurrence,
            "executionPosition": -1.0,
            "construction": {
                "kind": "onLine",
                "line": { "kind": "target", "target": line_target },
                "endpointKey": "end",
                "placement": { "kind": "distance", "value": number(25.0) }
            }
        }),
    ];
    let result = evaluate_document_input(input(elements, program));

    assert!(result.errors.is_empty());
    assert!(result.geometry_value_errors.is_empty());
    assert_eq!(result.computed_geometry.len(), 1);
    assert_eq!(result.computed_geometry_values.len(), 5);
    assert_eq!(result.computed_geometry[0]["start"]["x"], 50.0);
    assert_eq!(result.computed_geometry[0]["end"]["x"], 25.0);
    for entry in &result.computed_geometry_values {
        assert!(entry["value"].get("elementId").is_none());
        assert!(entry["value"].get("name").is_none());
    }
}

#[test]
fn pure_division_points_report_occurrence_owned_degenerate_errors() {
    let line_occurrence = json!({
        "sourceStatementId": "value:zero-line",
        "instancePath": []
    });
    let line_target = json!({
        "kind": "geometryValue",
        "statementId": "value:zero-line",
        "statementIndex": 0,
        "geometryType": "line",
        "occurrence": line_occurrence.clone()
    });
    let between_occurrence = json!({
        "sourceStatementId": "value:between-distance",
        "instancePath": ["instance:one"]
    });
    let on_line_occurrence = json!({
        "sourceStatementId": "value:on-line-distance",
        "instancePath": ["instance:one"]
    });
    let program = vec![
        json!({
            "sourceStatementId": "value:zero-line",
            "sourceStatementIndex": 0,
            "declaredInterfaceType": "line",
            "occurrence": line_occurrence,
            "executionPosition": -3.0,
            "construction": {
                "kind": "segment",
                "start": { "kind": "coordinate", "x": number(0.0), "y": number(0.0) },
                "end": { "kind": "coordinate", "x": number(0.0), "y": number(0.0) }
            }
        }),
        json!({
            "sourceStatementId": "value:between-distance",
            "sourceStatementIndex": 1,
            "declaredInterfaceType": "point",
            "occurrence": between_occurrence,
            "executionPosition": -2.0,
            "construction": {
                "kind": "between",
                "start": { "kind": "coordinate", "x": number(0.0), "y": number(0.0) },
                "end": { "kind": "coordinate", "x": number(0.0), "y": number(0.0) },
                "placement": { "kind": "distance", "value": number(1.0) }
            }
        }),
        json!({
            "sourceStatementId": "value:on-line-distance",
            "sourceStatementIndex": 2,
            "declaredInterfaceType": "point",
            "occurrence": on_line_occurrence,
            "executionPosition": -1.0,
            "construction": {
                "kind": "onLine",
                "line": { "kind": "target", "target": line_target },
                "endpointKey": "start",
                "placement": { "kind": "distance", "value": number(1.0) }
            }
        }),
    ];

    let result = evaluate_document_input(input(Vec::new(), program));

    assert!(result.errors.is_empty());
    assert_eq!(result.computed_geometry_values.len(), 1);
    assert_eq!(result.geometry_value_errors.len(), 2);
    assert_eq!(
        result.geometry_value_errors[0].message,
        "between construction cannot determine a distance direction because its endpoints coincide."
    );
    assert_eq!(
        result.geometry_value_errors[1].message,
        "onLine construction cannot determine a point from the referenced line. Specify a usable line-like geometry."
    );
    assert_eq!(
        result.geometry_value_errors[0].occurrence.instance_path,
        vec!["instance:one"]
    );
    assert_eq!(
        result.geometry_value_errors[1].occurrence.instance_path,
        vec!["instance:one"]
    );
}
