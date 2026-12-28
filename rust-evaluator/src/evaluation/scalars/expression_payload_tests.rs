use serde_json::{json, Map, Value};

use super::expression_payload::{
    validate_typed_expression_payload, MAX_SCALAR_EXPRESSION_DEPTH, MAX_TYPED_EXPRESSION_NODE_COUNT,
};
use super::issue::ScalarPayloadIssueCode as Code;
use super::types::{
    BuiltinFunctionName, GeometryInterfaceType, ScalarType, TypedBuiltinArgument,
    TypedScalarCallTarget, TypedScalarExpression,
};

// --- golden decode: shared TS/Rust vectors -------------------------------
//
// Reuses test/fixtures/typed-expressions.json as-is (Task 16's shared
// vectors, also consumed by Task 18's Rust evaluator parity suite) rather
// than duplicating it in a Rust-only format. The fixture's own `_notes`
// document that `ast` nodes omit `span`/`nameSpan` because the evaluator
// never reads them; since Task 17's schema requires them (per the wire type
// TS actually produces), this test injects dummy {start:0,end:0} spans
// before decoding - the exact same thing TS's own test-only loader,
// src/scalars/testSupport/typedExpressionVectorFixture.ts, already does for
// the same reason.

const FIXTURE_JSON: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../test/fixtures/typed-expressions.json"
));

const AST_NODE_KINDS: [&str; 12] = [
    "numberLiteral",
    "stringLiteral",
    "booleanLiteral",
    "noneLiteral",
    "choiceLiteral",
    "reference",
    "unary",
    "binary",
    "group",
    "valueIf",
    "valueMatch",
    "call",
];

/// Only injects into AST-node objects (`kind` is one of the 9 node kinds)
/// and only recurses through AST child fields (`operand`/`left`/`right`/
/// `expression`) - deliberately does *not* walk into `type` (a
/// `ScalarType`, whose objects also happen to have a `kind` field, e.g.
/// `{"kind":"number"}`, but never carry spans) or `value`/`bindingId`/`name`
/// leaf fields.
fn inject_dummy_spans(value: &mut Value) {
    let Value::Object(map) = value else { return };
    let kind = map.get("kind").and_then(Value::as_str).map(str::to_owned);
    if let Some(kind) = kind.as_deref() {
        if AST_NODE_KINDS.contains(&kind) {
            map.entry("span".to_owned())
                .or_insert_with(|| json!({"start": 0, "end": 0}));
            if kind == "reference" {
                map.entry("nameSpan".to_owned())
                    .or_insert_with(|| json!({"start": 0, "end": 0}));
            }
        }
    }
    if map.contains_key("label") && map.contains_key("expression") {
        map.entry("labelSpan".to_owned())
            .or_insert_with(|| json!({"start": 0, "end": 0}));
    }
    for key in [
        "operand",
        "left",
        "right",
        "expression",
        "condition",
        "thenBranch",
        "elseBranch",
        "scrutinee",
    ] {
        if let Some(child) = map.get_mut(key) {
            inject_dummy_spans(child);
        }
    }
    if let Some(Value::Array(args)) = map.get_mut("args") {
        for argument in args {
            inject_dummy_spans(argument);
        }
    }
    if let Some(Value::Array(arms)) = map.get_mut("arms") {
        for arm in arms {
            inject_dummy_spans(arm);
        }
    }
}

fn fixture_vectors() -> Vec<Value> {
    let fixture: Value = serde_json::from_str(FIXTURE_JSON).expect("fixture must be valid JSON");
    fixture["vectors"]
        .as_array()
        .expect("fixture must have a vectors array")
        .clone()
}

#[test]
fn decodes_every_shared_vector_ast_without_a_dedicated_rust_fixture() {
    let vectors = fixture_vectors();
    assert!(!vectors.is_empty(), "expected at least one shared vector");
    for vector in vectors {
        let name = vector["name"].as_str().unwrap_or("<unnamed>");
        let mut ast = vector["ast"].clone();
        inject_dummy_spans(&mut ast);
        let result = validate_typed_expression_payload(&ast);
        assert!(
            result.is_ok(),
            "vector \"{name}\" failed to decode: {:?}",
            result.err()
        );
    }
}

#[test]
fn golden_vector_choice_option_order_survives_decode_distinctly() {
    let vectors = fixture_vectors();
    let vector = vectors
        .into_iter()
        .find(|vector| vector["name"] == "choice-equality-mismatched-literal-option-order-is-false")
        .expect("expected the choice option-order vector in the shared fixture");
    let mut ast = vector["ast"].clone();
    inject_dummy_spans(&mut ast);
    let decoded = validate_typed_expression_payload(&ast).unwrap();
    // TypedScalarExpression implements Drop (see types.rs), so its fields
    // can never be moved out by pattern destructuring - match by reference
    // and clone out just the small pieces this assertion actually needs.
    match &decoded {
        TypedScalarExpression::Binary { left, right, .. } => {
            let left_options = match left.as_ref() {
                TypedScalarExpression::ChoiceLiteral {
                    r#type: Some(ScalarType::Choice { options }),
                    ..
                } => options.clone(),
                other => panic!("expected a resolved choiceLiteral, got {other:?}"),
            };
            let right_options = match right.as_ref() {
                TypedScalarExpression::ChoiceLiteral {
                    r#type: Some(ScalarType::Choice { options }),
                    ..
                } => options.clone(),
                other => panic!("expected a resolved choiceLiteral, got {other:?}"),
            };
            assert_ne!(
                left_options, right_options,
                "the vector's whole point is mismatched option order"
            );
        }
        other => panic!("expected a binary node, got {other:?}"),
    }
}

#[test]
fn golden_vector_unresolved_reference_decodes_with_null_binding_and_type() {
    let vectors = fixture_vectors();
    let vector = vectors
        .into_iter()
        .find(|vector| vector["name"] == "reference-null-binding-id-fails-closed")
        .expect("expected the unresolved-reference vector in the shared fixture");
    let mut ast = vector["ast"].clone();
    inject_dummy_spans(&mut ast);
    let decoded = validate_typed_expression_payload(&ast).unwrap();
    match &decoded {
        TypedScalarExpression::Reference {
            binding_id, r#type, ..
        } => {
            assert!(binding_id.is_none());
            assert!(r#type.is_none());
        }
        other => panic!("expected a reference node, got {other:?}"),
    }
}

// --- malformed payload table: Rust-only adversarial cases -----------------

fn number_literal() -> Value {
    json!({"kind": "numberLiteral", "span": {"start": 0, "end": 1}, "value": 1.0, "type": {"kind": "number"}})
}

fn value_if_payload() -> Value {
    json!({
        "kind": "valueIf",
        "span": {"start": 0, "end": 35},
        "condition": {"kind": "booleanLiteral", "span": {"start": 4, "end": 8}, "value": true, "type": {"kind": "boolean"}},
        "thenBranch": {"kind": "numberLiteral", "span": {"start": 12, "end": 14}, "value": 10.0, "type": {"kind": "number"}},
        "elseBranch": {"kind": "numberLiteral", "span": {"start": 23, "end": 25}, "value": 20.0, "type": {"kind": "number"}},
        "type": {"kind": "number"}
    })
}

fn value_match_payload() -> Value {
    json!({
        "kind": "valueMatch",
        "span": {"start": 0, "end": 39},
        "scrutinee": {
            "kind": "choiceLiteral",
            "span": {"start": 6, "end": 11},
            "value": "small",
            "type": {"kind": "choice", "options": ["small", "large"]}
        },
        "arms": [
            {
                "label": "small",
                "labelSpan": {"start": 14, "end": 19},
                "expression": {"kind": "numberLiteral", "span": {"start": 23, "end": 24}, "value": 5.0, "type": {"kind": "number"}}
            },
            {
                "label": "large",
                "labelSpan": {"start": 25, "end": 30},
                "expression": {"kind": "numberLiteral", "span": {"start": 34, "end": 36}, "value": 10.0, "type": {"kind": "number"}}
            }
        ],
        "type": {"kind": "number"}
    })
}

fn reference_literal() -> Value {
    json!({
        "kind": "reference", "span": {"start": 0, "end": 1}, "nameSpan": {"start": 0, "end": 1},
        "name": "x", "bindingId": "binding:x", "type": {"kind": "number"}
    })
}

#[test]
fn decodes_value_if_with_three_typed_children() {
    let decoded = validate_typed_expression_payload(&value_if_payload())
        .expect("value-if payload should decode");
    match &decoded {
        TypedScalarExpression::ValueIf {
            condition,
            then_branch,
            else_branch,
            r#type: Some(ScalarType::Number),
            ..
        } => {
            assert!(matches!(
                condition.as_ref(),
                TypedScalarExpression::BooleanLiteral { value: true, .. }
            ));
            assert!(
                matches!(then_branch.as_ref(), TypedScalarExpression::NumberLiteral { value, .. } if *value == 10.0)
            );
            assert!(
                matches!(else_branch.as_ref(), TypedScalarExpression::NumberLiteral { value, .. } if *value == 20.0)
            );
        }
        other => panic!("expected value-if root, got {other:?}"),
    }
}

#[test]
fn decodes_value_match_with_scrutinee_and_authored_arm_order() {
    let decoded = validate_typed_expression_payload(&value_match_payload())
        .expect("value-match payload should decode");
    match &decoded {
        TypedScalarExpression::ValueMatch {
            scrutinee,
            arms,
            r#type: Some(ScalarType::Number),
            ..
        } => {
            assert!(matches!(
                scrutinee.as_ref(),
                TypedScalarExpression::ChoiceLiteral { value, .. } if value == "small"
            ));
            assert_eq!(
                arms.iter()
                    .map(|arm| arm.label.as_str())
                    .collect::<Vec<_>>(),
                ["small", "large"]
            );
            assert!(matches!(
                &arms[1].expression,
                TypedScalarExpression::NumberLiteral { value, .. } if *value == 10.0
            ));
        }
        other => panic!("expected value-match root, got {other:?}"),
    }
}

#[test]
fn rejects_value_match_arm_with_an_unexpected_field() {
    let mut payload = value_match_payload();
    payload["arms"][0]["extra"] = json!(true);
    let error = validate_typed_expression_payload(&payload).unwrap_err();
    assert_eq!(error.code, Code::UnexpectedField);
}

fn geometry_property_literal() -> Value {
    geometry_property_with_type(json!({"kind": "number"}))
}

fn geometry_property_with_type(r#type: Value) -> Value {
    json!({
        "kind": "geometryProperty", "span": {"start": 0, "end": 1},
        "elementNameSpan": {"start": 0, "end": 1}, "propertySpan": {"start": 0, "end": 1},
        "elementName": "line", "elementId": "element:line", "property": "length",
        "targetSourceOrder": 0, "type": r#type
    })
}

fn collection_length_property_literal(length: usize) -> Value {
    json!({
        "kind": "geometryProperty", "span": {"start": 0, "end": 1},
        "elementNameSpan": {"start": 0, "end": 1}, "propertySpan": {"start": 0, "end": 1},
        "elementName": "items", "elementId": null,
        "collectionValueId": "statement:items", "collectionLength": length,
        "property": "length", "targetSourceOrder": 0, "type": {"kind": "number"}
    })
}

fn builtin_call(name: &str, args: Vec<Value>) -> Value {
    builtin_call_with_type(name, args, json!({"kind": "number"}))
}

fn builtin_call_with_type(name: &str, args: Vec<Value>, r#type: Value) -> Value {
    let args = args
        .into_iter()
        .map(|expression| json!({"kind": "scalar", "expression": expression}))
        .collect::<Vec<_>>();
    json!({
        "kind": "call", "span": {"start": 0, "end": 1}, "nameSpan": {"start": 0, "end": 1},
        "name": name, "target": {"kind": "builtin", "name": name}, "args": args,
        "type": r#type
    })
}

fn builtin_call_with_target_name(name: &str, target_name: &str, args: Vec<Value>) -> Value {
    let args = args
        .into_iter()
        .map(|expression| json!({"kind": "scalar", "expression": expression}))
        .collect::<Vec<_>>();
    json!({
        "kind": "call", "span": {"start": 0, "end": 1}, "nameSpan": {"start": 0, "end": 1},
        "name": name, "target": {"kind": "builtin", "name": target_name}, "args": args,
        "type": {"kind": "number"}
    })
}

fn geometry_target(id: &str, index: usize, geometry_type: &str) -> Value {
    json!({
        "statementId": id,
        "statementIndex": index,
        "geometryType": geometry_type
    })
}

fn derived_geometry_target(id: &str, index: usize, geometry_type: &str, point_key: &str) -> Value {
    json!({
        "statementId": id,
        "statementIndex": index,
        "geometryType": geometry_type,
        "pointKey": point_key
    })
}

fn geometry_argument(expected_geometry_type: &str, target: Option<Value>) -> Value {
    json!({
        "kind": "geometryReference",
        "expectedGeometryType": expected_geometry_type,
        "target": target
    })
}

fn geometry_endpoint_argument(endpoint_key: &str, target: Option<Value>) -> Value {
    json!({
        "kind": "geometryEndpoint",
        "endpointKey": endpoint_key,
        "target": target
    })
}

fn geometry_call_with_type(name: &str, args: Vec<Value>, r#type: Value) -> Value {
    json!({
        "kind": "call", "span": {"start": 0, "end": 1}, "nameSpan": {"start": 0, "end": 1},
        "name": name, "target": {"kind": "builtin", "name": name}, "args": args,
        "type": r#type
    })
}

fn geometry_call(name: &str, args: Vec<Value>) -> Value {
    geometry_call_with_type(name, args, json!({"kind": "number"}))
}

#[test]
fn decodes_derived_point_geometry_target_and_keeps_direct_payload_compatible() {
    let derived = geometry_call(
        "distance",
        vec![
            geometry_argument(
                "point",
                Some(derived_geometry_target("line", 1, "point", "start")),
            ),
            geometry_argument("point", Some(geometry_target("point", 2, "point"))),
        ],
    );
    let decoded =
        validate_typed_expression_payload(&derived).expect("derived target should decode");
    match &decoded {
        TypedScalarExpression::Call { args, .. } => match &args[0] {
            TypedBuiltinArgument::GeometryReference {
                target: Some(target),
                ..
            } => {
                assert_eq!(target.point_key.as_deref(), Some("start"));
            }
            other => panic!("expected derived geometry argument, got {other:?}"),
        },
        other => panic!("expected call, got {other:?}"),
    }

    let direct = geometry_call(
        "distance",
        vec![
            geometry_argument("point", Some(geometry_target("a", 1, "point"))),
            geometry_argument("point", Some(geometry_target("b", 2, "point"))),
        ],
    );
    let decoded =
        validate_typed_expression_payload(&direct).expect("old direct target should decode");
    assert!(matches!(decoded, TypedScalarExpression::Call { .. }));
}

#[test]
fn rejects_invalid_derived_geometry_target_shapes() {
    let point_key_non_point = geometry_call(
        "lineDistance",
        vec![
            geometry_argument("point", Some(geometry_target("a", 1, "point"))),
            geometry_argument(
                "line",
                Some(derived_geometry_target("line", 2, "line", "start")),
            ),
        ],
    );
    assert!(validate_typed_expression_payload(&point_key_non_point).is_err());

    let empty_point_key = geometry_call(
        "distance",
        vec![
            geometry_argument(
                "point",
                Some(derived_geometry_target("line", 1, "point", "")),
            ),
            geometry_argument("point", Some(geometry_target("b", 2, "point"))),
        ],
    );
    assert!(validate_typed_expression_payload(&empty_point_key).is_err());

    let raw_name = geometry_call(
        "distance",
        vec![
            geometry_argument("point", Some(json!({"name": "AB.start"}))),
            geometry_argument("point", Some(geometry_target("b", 2, "point"))),
        ],
    );
    assert!(validate_typed_expression_payload(&raw_name).is_err());
}

#[test]
fn decodes_builtin_call_and_preserves_nested_argument_order_and_references() {
    let payload = builtin_call(
        "min",
        vec![
            builtin_call("abs", vec![reference_literal()]),
            geometry_property_literal(),
        ],
    );
    let decoded = validate_typed_expression_payload(&payload).unwrap();
    match &decoded {
        TypedScalarExpression::Call {
            name, args, target, ..
        } => {
            assert_eq!(name, "min");
            assert_eq!(args.len(), 2);
            assert!(matches!(
                target,
                super::types::TypedScalarCallTarget::Builtin(_)
            ));
            assert!(matches!(
                &args[0],
                TypedBuiltinArgument::Scalar { expression }
                    if matches!(&**expression, TypedScalarExpression::Call { .. })
            ));
            assert!(matches!(
                &args[1],
                TypedBuiltinArgument::Scalar { expression }
                    if matches!(&**expression, TypedScalarExpression::GeometryProperty { .. })
            ));
        }
        other => panic!("expected a call node, got {other:?}"),
    }
}

#[test]
fn geometry_property_payload_accepts_number_and_choice_and_preserves_resolved_fields() {
    for r#type in [
        json!({"kind": "number"}),
        json!({"kind": "choice", "options": ["counterclockwise", "clockwise"]}),
    ] {
        let decoded =
            validate_typed_expression_payload(&geometry_property_with_type(r#type.clone()))
                .expect("number and choice geometry properties should decode");
        let TypedScalarExpression::GeometryProperty {
            element_id,
            property,
            target_source_order,
            r#type: decoded_type,
            ..
        } = &decoded
        else {
            panic!("expected a geometryProperty node");
        };
        assert_eq!(element_id, "element:line");
        assert_eq!(property, "length");
        assert_eq!(*target_source_order, 0.0);
        if r#type["kind"] == json!("number") {
            assert_eq!(decoded_type, &ScalarType::Number);
        } else {
            assert_eq!(
                decoded_type,
                &ScalarType::Choice {
                    options: vec!["counterclockwise".to_owned(), "clockwise".to_owned()]
                }
            );
        }
    }
}

#[test]
fn collection_length_property_payload_preserves_identity_without_drawable_id() {
    let decoded =
        validate_typed_expression_payload(&collection_length_property_literal(3)).unwrap();
    let TypedScalarExpression::GeometryProperty {
        element_id,
        collection_value_id,
        collection_length,
        geometry_value_occurrence,
        property,
        r#type,
        ..
    } = &decoded
    else {
        panic!("expected a geometryProperty node");
    };
    assert!(element_id.is_empty());
    assert_eq!(collection_value_id.as_deref(), Some("statement:items"));
    assert_eq!(*collection_length, Some(3.0));
    assert!(geometry_value_occurrence.is_none());
    assert_eq!(property, "length");
    assert_eq!(r#type, &ScalarType::Number);
}

#[test]
fn geometry_property_payload_rejects_string_and_boolean_types_in_this_slice() {
    for r#type in [json!({"kind": "string"}), json!({"kind": "boolean"})] {
        let error = validate_typed_expression_payload(&geometry_property_with_type(r#type))
            .expect_err("out-of-slice geometry property types must fail closed");
        assert_eq!(error.code, Code::LiteralTypeMismatch);
    }
}

#[test]
fn style_read_payload_requires_exact_schema_and_drawable_target() {
    let mut color = geometry_property_with_type(json!({"kind": "string"}));
    color["property"] = json!("style.color");
    assert!(validate_typed_expression_payload(&color).is_ok());

    let mut fill = color.clone();
    fill["property"] = json!("style.fill");
    fill["type"] = json!({"kind": "optional", "valueType": {"kind": "string"}});
    assert!(validate_typed_expression_payload(&fill).is_ok());

    let mut indexed = fill.clone();
    indexed["elementId"] = Value::Null;
    indexed["forGroupOccurrenceTemplateElementId"] = json!("element:line-template");
    indexed["forGroupOccurrenceIndex"] = number_literal();
    assert!(validate_typed_expression_payload(&indexed).is_ok());

    let mut wrong_type = color.clone();
    wrong_type["type"] = json!({"kind": "number"});
    let mut unknown = color.clone();
    unknown["property"] = json!("style.visible");
    let mut no_drawable = color.clone();
    no_drawable["elementId"] = Value::Null;
    let mut mixed = indexed.clone();
    mixed["elementId"] = json!("element:line");
    let mut binder = color;
    binder["geometryValueBinderId"] = json!("binder:unrelated");
    for invalid in [wrong_type, unknown, no_drawable, mixed, binder] {
        assert_eq!(
            validate_typed_expression_payload(&invalid)
                .unwrap_err()
                .code,
            Code::LiteralTypeMismatch
        );
    }
}

#[test]
fn decodes_scalar_wrapper_arguments() {
    let decoded =
        validate_typed_expression_payload(&builtin_call("abs", vec![number_literal()])).unwrap();
    let TypedScalarExpression::Call { args, .. } = &decoded else {
        panic!("expected call");
    };
    assert!(matches!(
        &args[0],
        TypedBuiltinArgument::Scalar { expression }
            if matches!(&**expression, TypedScalarExpression::NumberLiteral { .. })
    ));
}

#[test]
fn decodes_spread_angle_scalar_wrapper_arguments_without_argument_names() {
    let decoded = validate_typed_expression_payload(&builtin_call(
        "spreadAngle",
        vec![number_literal(), number_literal()],
    ))
    .unwrap();
    let TypedScalarExpression::Call { args, target, .. } = &decoded else {
        panic!("expected call");
    };
    assert!(matches!(
        target,
        TypedScalarCallTarget::Builtin(BuiltinFunctionName::SpreadAngle)
    ));
    assert!(matches!(
        &args[..],
        [
            TypedBuiltinArgument::Scalar { .. },
            TypedBuiltinArgument::Scalar { .. }
        ]
    ));
}

#[test]
fn decodes_distance_point_point_geometry_wrappers() {
    let decoded = validate_typed_expression_payload(&geometry_call(
        "distance",
        vec![
            geometry_argument("point", Some(geometry_target("point-a", 1, "point"))),
            geometry_argument("point", Some(geometry_target("point-b", 2, "point"))),
        ],
    ))
    .unwrap();
    assert!(matches!(
        &decoded,
        TypedScalarExpression::Call {
            args,
            ..
        } if matches!(
            (&args[0], &args[1]),
            (
                TypedBuiltinArgument::GeometryReference {
                    expected_geometry_type: GeometryInterfaceType::Point,
                    ..
                },
                TypedBuiltinArgument::GeometryReference {
                    expected_geometry_type: GeometryInterfaceType::Point,
                    ..
                }
            )
        )
    ));
}

#[test]
fn decodes_angle_point_point_geometry_wrappers() {
    assert!(validate_typed_expression_payload(&geometry_call(
        "angle",
        vec![
            geometry_argument("point", Some(geometry_target("a", 1, "point"))),
            geometry_argument("point", Some(geometry_target("b", 2, "point"))),
        ],
    ))
    .is_ok());
}

#[test]
fn decodes_line_distance_point_line_geometry_wrappers() {
    assert!(validate_typed_expression_payload(&geometry_call(
        "lineDistance",
        vec![
            geometry_argument("point", Some(geometry_target("point", 1, "point"))),
            geometry_argument("line", Some(geometry_target("line", 2, "line"))),
        ],
    ))
    .is_ok());
}

#[test]
fn decodes_line_angle_endpoint_wrappers_and_rejects_old_line_arguments() {
    let decoded = validate_typed_expression_payload(&geometry_call(
        "lineAngle",
        vec![
            geometry_endpoint_argument("start", Some(geometry_target("line-a", 1, "path"))),
            geometry_endpoint_argument("end", Some(geometry_target("line-b", 2, "path"))),
        ],
    ))
    .unwrap();
    let TypedScalarExpression::Call { args, target, .. } = &decoded else {
        panic!("expected a builtin call");
    };
    assert!(matches!(
        target,
        TypedScalarCallTarget::Builtin(BuiltinFunctionName::LineAngle)
    ));
    assert!(matches!(
        &args[..],
        [
            TypedBuiltinArgument::GeometryEndpoint {
                endpoint_key: super::types::GeometryEndpointKey::Start,
                target: Some(first),
            },
            TypedBuiltinArgument::GeometryEndpoint {
                endpoint_key: super::types::GeometryEndpointKey::End,
                target: Some(second),
            }
        ] if first.geometry_type == GeometryInterfaceType::Path
            && second.geometry_type == GeometryInterfaceType::Path
    ));

    assert!(validate_typed_expression_payload(&geometry_call(
        "lineAngle",
        vec![
            geometry_argument("line", Some(geometry_target("line-a", 1, "line"))),
            geometry_argument("line", Some(geometry_target("line-b", 2, "line"))),
        ],
    ))
    .is_err());
}

#[test]
fn preserves_resolved_geometry_target_identity_and_rejects_raw_source_name() {
    let decoded = validate_typed_expression_payload(&geometry_call(
        "distance",
        vec![
            geometry_argument("point", Some(geometry_target("element-id", 12, "point"))),
            geometry_argument("point", Some(geometry_target("other", 13, "point"))),
        ],
    ))
    .unwrap();
    let TypedScalarExpression::Call { args, .. } = &decoded else {
        panic!("expected call");
    };
    let TypedBuiltinArgument::GeometryReference {
        target: Some(target),
        ..
    } = &args[0]
    else {
        panic!("expected resolved geometry target");
    };
    assert_eq!(target.statement_id, "element-id");
    assert_eq!(target.statement_index, 12.0);
    assert_eq!(target.geometry_type, GeometryInterfaceType::Point);

    let mut malformed = geometry_call(
        "distance",
        vec![
            geometry_argument("point", Some(geometry_target("a", 1, "point"))),
            geometry_argument("point", Some(geometry_target("b", 2, "point"))),
        ],
    );
    malformed["args"][0]["target"]["sourceName"] = json!("legacy-name");
    assert_eq!(
        validate_typed_expression_payload(&malformed)
            .unwrap_err()
            .code,
        Code::UnexpectedField
    );
}

#[test]
fn rejects_malformed_geometry_interface_and_target_fields() {
    let mut unknown_expected = geometry_call(
        "distance",
        vec![
            geometry_argument("triangle", Some(geometry_target("a", 1, "point"))),
            geometry_argument("point", Some(geometry_target("b", 2, "point"))),
        ],
    );
    assert_eq!(
        validate_typed_expression_payload(&unknown_expected)
            .unwrap_err()
            .code,
        Code::UnknownKind
    );

    unknown_expected["args"][0]["expectedGeometryType"] = json!("point");
    unknown_expected["args"][0]["target"]["geometryType"] = json!("triangle");
    assert_eq!(
        validate_typed_expression_payload(&unknown_expected)
            .unwrap_err()
            .code,
        Code::UnknownKind
    );

    let empty_id = geometry_call(
        "distance",
        vec![
            geometry_argument("point", Some(geometry_target("", 1, "point"))),
            geometry_argument("point", Some(geometry_target("b", 2, "point"))),
        ],
    );
    assert_eq!(
        validate_typed_expression_payload(&empty_id)
            .unwrap_err()
            .code,
        Code::InvalidFieldType
    );

    let invalid_index = geometry_call(
        "distance",
        vec![
            geometry_argument(
                "point",
                Some(json!({
                    "statementId": "a",
                    "statementIndex": -1,
                    "geometryType": "point"
                })),
            ),
            geometry_argument("point", Some(geometry_target("b", 2, "point"))),
        ],
    );
    assert_eq!(
        validate_typed_expression_payload(&invalid_index)
            .unwrap_err()
            .code,
        Code::InvalidFieldType
    );
}

#[test]
fn rejects_old_raw_scalar_argument_shape() {
    let mut payload = builtin_call("abs", vec![number_literal()]);
    payload["args"] = json!([number_literal()]);
    assert_eq!(
        validate_typed_expression_payload(&payload)
            .unwrap_err()
            .code,
        Code::UnknownKind
    );
}

#[test]
fn rejects_non_null_call_argument_consistency_errors() {
    let wrong_arity = builtin_call("abs", vec![number_literal(), number_literal()]);
    assert_eq!(
        validate_typed_expression_payload(&wrong_arity)
            .unwrap_err()
            .code,
        Code::InvalidBuiltinArgument
    );

    let kind_mismatch = geometry_call(
        "distance",
        vec![
            json!({"kind": "scalar", "expression": number_literal()}),
            geometry_argument("point", Some(geometry_target("b", 2, "point"))),
        ],
    );
    assert_eq!(
        validate_typed_expression_payload(&kind_mismatch)
            .unwrap_err()
            .code,
        Code::InvalidBuiltinArgument
    );

    let null_target = geometry_call(
        "distance",
        vec![
            geometry_argument("point", None),
            geometry_argument("point", Some(geometry_target("b", 2, "point"))),
        ],
    );
    assert_eq!(
        validate_typed_expression_payload(&null_target)
            .unwrap_err()
            .code,
        Code::InvalidBuiltinArgument
    );

    let type_mismatch = geometry_call(
        "distance",
        vec![
            geometry_argument("point", Some(geometry_target("a", 1, "line"))),
            geometry_argument("point", Some(geometry_target("b", 2, "point"))),
        ],
    );
    assert_eq!(
        validate_typed_expression_payload(&type_mismatch)
            .unwrap_err()
            .code,
        Code::InvalidBuiltinArgument
    );
}

#[test]
fn semantic_invalid_call_shapes_decode_when_static_type_is_null() {
    let wrong_arity =
        builtin_call_with_type("abs", vec![number_literal(), number_literal()], Value::Null);
    assert!(validate_typed_expression_payload(&wrong_arity).is_ok());

    let geometry_invalid = geometry_call_with_type(
        "distance",
        vec![
            geometry_argument("point", None),
            geometry_argument("line", Some(geometry_target("b", 2, "line"))),
        ],
        Value::Null,
    );
    assert!(validate_typed_expression_payload(&geometry_invalid).is_ok());
}

#[test]
fn call_dispatch_identity_does_not_re_resolve_the_source_name() {
    let payload = builtin_call_with_target_name("not-a-builtin", "abs", vec![number_literal()]);
    assert!(validate_typed_expression_payload(&payload).is_ok());
}

#[test]
fn rejects_unknown_call_target_kind() {
    let mut payload = builtin_call("abs", vec![number_literal()]);
    payload["target"]["kind"] = json!("userFunction");
    let error = validate_typed_expression_payload(&payload).unwrap_err();
    assert_eq!(error.code, Code::UnknownKind);
}

#[test]
fn rejects_unknown_builtin_target_name() {
    let payload = builtin_call_with_target_name("abs", "unknown", vec![number_literal()]);
    let error = validate_typed_expression_payload(&payload).unwrap_err();
    assert_eq!(error.code, Code::UnknownKind);
}

#[test]
fn rejects_null_call_target() {
    let mut payload = builtin_call("abs", vec![number_literal()]);
    payload["target"] = Value::Null;
    let error = validate_typed_expression_payload(&payload).unwrap_err();
    assert_eq!(error.code, Code::NotAnObject);
}

#[test]
fn rejects_malformed_call_target_and_unexpected_target_fields() {
    let mut missing_name = builtin_call("abs", vec![number_literal()]);
    missing_name["target"] = json!({"kind": "builtin"});
    assert_eq!(
        validate_typed_expression_payload(&missing_name)
            .unwrap_err()
            .code,
        Code::MissingField
    );

    let mut extra_field = builtin_call("abs", vec![number_literal()]);
    extra_field["target"]["extra"] = json!(true);
    assert_eq!(
        validate_typed_expression_payload(&extra_field)
            .unwrap_err()
            .code,
        Code::UnexpectedField
    );
}

#[test]
fn rejects_malformed_call_args_and_unexpected_call_fields() {
    let mut missing_args = builtin_call("abs", vec![number_literal()]);
    missing_args.as_object_mut().unwrap().remove("args");
    assert_eq!(
        validate_typed_expression_payload(&missing_args)
            .unwrap_err()
            .code,
        Code::MissingField
    );

    let mut non_array_args = builtin_call("abs", vec![number_literal()]);
    non_array_args["args"] = json!("not-an-array");
    assert_eq!(
        validate_typed_expression_payload(&non_array_args)
            .unwrap_err()
            .code,
        Code::InvalidFieldType
    );

    let mut extra_field = builtin_call("abs", vec![number_literal()]);
    extra_field["extra"] = json!(true);
    assert_eq!(
        validate_typed_expression_payload(&extra_field)
            .unwrap_err()
            .code,
        Code::UnexpectedField
    );
}

#[test]
fn rejects_unknown_node_kind() {
    let payload = json!({"kind": "mystery", "span": {"start": 0, "end": 1}});
    let error = validate_typed_expression_payload(&payload).unwrap_err();
    assert_eq!(error.code, Code::UnknownKind);
}

#[test]
fn rejects_node_missing_a_required_field() {
    let payload = json!({"kind": "numberLiteral", "span": {"start": 0, "end": 1}, "type": {"kind": "number"}});
    let error = validate_typed_expression_payload(&payload).unwrap_err();
    assert_eq!(error.code, Code::MissingField);
}

#[test]
fn rejects_node_with_an_unexpected_extra_field() {
    let mut payload = number_literal();
    payload
        .as_object_mut()
        .unwrap()
        .insert("extra".to_owned(), json!(true));
    let error = validate_typed_expression_payload(&payload).unwrap_err();
    assert_eq!(error.code, Code::UnexpectedField);
}

#[test]
fn rejects_wrong_json_type_for_a_field() {
    let payload = json!({"kind": "numberLiteral", "span": {"start": 0, "end": 1}, "value": "not a number", "type": {"kind": "number"}});
    let error = validate_typed_expression_payload(&payload).unwrap_err();
    assert_eq!(error.code, Code::InvalidFieldType);
}

#[test]
fn rejects_literal_node_whose_declared_type_kind_does_not_match_its_own_kind() {
    let payload = json!({"kind": "numberLiteral", "span": {"start": 0, "end": 1}, "value": 1.0, "type": {"kind": "string"}});
    let error = validate_typed_expression_payload(&payload).unwrap_err();
    assert_eq!(error.code, Code::LiteralTypeMismatch);
}

#[test]
fn rejects_reference_with_a_non_null_type_but_a_null_binding_id() {
    // TS can never produce this: `type` is only set after a *successful*
    // resolution, which always sets `bindingId` too.
    let payload = json!({
        "kind": "reference", "span": {"start": 0, "end": 1}, "nameSpan": {"start": 0, "end": 1},
        "name": "x", "bindingId": null, "type": {"kind": "number"}
    });
    let error = validate_typed_expression_payload(&payload).unwrap_err();
    assert_eq!(error.code, Code::InconsistentReferenceBinding);
}

#[test]
fn accepts_reference_with_a_non_null_binding_id_and_a_null_type() {
    // Legal: a resolved binding with a malformed declared type (Task 10
    // already diagnosed it elsewhere) - the reverse combination is fine.
    let payload = json!({
        "kind": "reference", "span": {"start": 0, "end": 1}, "nameSpan": {"start": 0, "end": 1},
        "name": "x", "bindingId": "binding:x", "type": null
    });
    assert!(validate_typed_expression_payload(&payload).is_ok());
}

#[test]
fn rejects_empty_string_binding_id() {
    let payload = json!({
        "kind": "reference", "span": {"start": 0, "end": 1}, "nameSpan": {"start": 0, "end": 1},
        "name": "x", "bindingId": "", "type": null
    });
    let error = validate_typed_expression_payload(&payload).unwrap_err();
    assert_eq!(error.code, Code::InvalidBindingId);
}

#[test]
fn rejects_non_string_binding_id() {
    let payload = json!({
        "kind": "reference", "span": {"start": 0, "end": 1}, "nameSpan": {"start": 0, "end": 1},
        "name": "x", "bindingId": 12345, "type": null
    });
    let error = validate_typed_expression_payload(&payload).unwrap_err();
    assert_eq!(error.code, Code::InvalidBindingId);
}

#[test]
fn rejects_invalid_binary_operator() {
    let payload = json!({
        "kind": "binary", "span": {"start": 0, "end": 1}, "operator": "^=",
        "left": number_literal(), "right": number_literal(), "type": {"kind": "number"}
    });
    let error = validate_typed_expression_payload(&payload).unwrap_err();
    assert_eq!(error.code, Code::InvalidOperator);
}

#[test]
fn accepts_power_and_remainder_binary_operators() {
    for operator in ["^", "%"] {
        let payload = json!({
            "kind": "binary", "span": {"start": 0, "end": 1}, "operator": operator,
            "left": number_literal(), "right": number_literal(), "type": {"kind": "number"}
        });
        assert!(
            validate_typed_expression_payload(&payload).is_ok(),
            "operator {operator}"
        );
    }
}

#[test]
fn rejects_span_with_start_after_end() {
    let payload = json!({"kind": "numberLiteral", "span": {"start": 5, "end": 1}, "value": 1.0, "type": {"kind": "number"}});
    let error = validate_typed_expression_payload(&payload).unwrap_err();
    assert_eq!(error.code, Code::InvalidSpan);
}

// --- choice mismatch --------------------------------------------------

#[test]
fn rejects_choice_literal_value_not_a_member_of_its_declared_options() {
    let payload = json!({
        "kind": "choiceLiteral", "span": {"start": 0, "end": 1},
        "value": "up", "type": {"kind": "choice", "options": ["right", "left"]}
    });
    let error = validate_typed_expression_payload(&payload).unwrap_err();
    assert_eq!(error.code, Code::InvalidChoiceMember);
}

#[test]
fn rejects_choice_literal_with_a_non_choice_declared_type() {
    let payload = json!({
        "kind": "choiceLiteral", "span": {"start": 0, "end": 1},
        "value": "right", "type": {"kind": "string"}
    });
    let error = validate_typed_expression_payload(&payload).unwrap_err();
    assert_eq!(error.code, Code::LiteralTypeMismatch);
}

#[test]
fn accepts_choice_literal_with_a_null_type() {
    let payload = json!({"kind": "choiceLiteral", "span": {"start": 0, "end": 1}, "value": "right", "type": null});
    assert!(validate_typed_expression_payload(&payload).is_ok());
}

// --- guards: unary/group nesting depth (payload policy, mirrors a real TS
// wire contract) and node count (the only bound on flat binary chains) ---

/// Builds a flat left-deep `+` chain, `depth` levels deep, whose innermost
/// leaf is a `reference` node (exercising `nameSpan` decode, not just
/// `span`). A `binary` node never increments the unary/group nesting
/// counter (see `MAX_SCALAR_EXPRESSION_DEPTH`'s doc in
/// expression_payload.rs), so this is bounded only by the node-count guard.
///
/// Deliberately does **not** use the `json!({"left": node, ...})` macro
/// form to embed the accumulated `node` each iteration - discovered during
/// this task's implementation that `json!`'s embedding of an
/// already-`Value` expression routes through a `Serialize`-based
/// `to_value` conversion, which walks (and so recurses over) the *entire*
/// existing structure being embedded, not just the new fields. For a
/// `node` whose own depth grows every iteration, that makes each loop
/// iteration's cost - and stack use - scale with the current depth, i.e.
/// the same class of stack-overflow risk this whole test exists to rule
/// out, just hiding in the *test's own fixture construction* instead of in
/// `validate_typed_expression_payload`. Building the wrapping object via
/// direct `Map::insert` instead is a plain, non-recursive move - confirmed
/// safe at this depth by an isolated repro during implementation.
fn build_flat_binary_chain_with_reference_leaf(depth: usize) -> Value {
    let mut node = reference_literal();
    for _ in 0..depth {
        let mut object = Map::new();
        object.insert("kind".to_owned(), Value::String("binary".to_owned()));
        object.insert("span".to_owned(), json!({"start": 0, "end": 1}));
        object.insert("operator".to_owned(), Value::String("+".to_owned()));
        object.insert("type".to_owned(), json!({"kind": "number"}));
        object.insert("left".to_owned(), node);
        object.insert("right".to_owned(), number_literal());
        node = Value::Object(object);
    }
    node
}

/// Iteratively pairs leaves into a balanced tree (same technique as
/// src/scalars/expressionEvaluator.test.ts's buildBalancedSumTree) so this
/// helper itself never recurses deeply - only decode's bounded
/// O(log leafCount) work is exercised, letting the node-count guard be
/// tested independently of the nesting-depth guard.
fn wrap_binary(left: Value, right: Value) -> Value {
    let mut object = Map::new();
    object.insert("kind".to_owned(), Value::String("binary".to_owned()));
    object.insert("span".to_owned(), json!({"start": 0, "end": 1}));
    object.insert("operator".to_owned(), Value::String("+".to_owned()));
    object.insert("type".to_owned(), json!({"kind": "number"}));
    object.insert("left".to_owned(), left);
    object.insert("right".to_owned(), right);
    Value::Object(object)
}

fn build_balanced_tree(leaf_count: usize) -> Value {
    let mut level: Vec<Value> = (0..leaf_count).map(|_| number_literal()).collect();
    while level.len() > 1 {
        let mut next = Vec::with_capacity(level.len().div_ceil(2));
        let mut iter = level.into_iter();
        while let Some(left) = iter.next() {
            match iter.next() {
                Some(right) => next.push(wrap_binary(left, right)),
                None => next.push(left),
            }
        }
        level = next;
    }
    level.into_iter().next().unwrap()
}

/// See `build_flat_binary_chain_with_reference_leaf`'s doc comment for why
/// this uses direct `Map::insert` rather than `json!({"expression": node,
/// ...})` to wrap the accumulated `node` each iteration.
fn build_nested_group_chain(depth: usize) -> Value {
    let mut node = number_literal();
    for _ in 0..depth {
        let mut object = Map::new();
        object.insert("kind".to_owned(), Value::String("group".to_owned()));
        object.insert("span".to_owned(), json!({"start": 0, "end": 1}));
        object.insert("type".to_owned(), json!({"kind": "number"}));
        object.insert("expression".to_owned(), node);
        node = Value::Object(object);
    }
    node
}

fn build_nested_call_chain(depth: usize) -> Value {
    let mut node = number_literal();
    for _ in 0..depth {
        let mut argument = Map::new();
        argument.insert("kind".to_owned(), Value::String("scalar".to_owned()));
        argument.insert("expression".to_owned(), node);
        let mut object = Map::new();
        object.insert("kind".to_owned(), Value::String("call".to_owned()));
        object.insert("span".to_owned(), json!({"start": 0, "end": 1}));
        object.insert("nameSpan".to_owned(), json!({"start": 0, "end": 1}));
        object.insert("name".to_owned(), Value::String("abs".to_owned()));
        object.insert(
            "target".to_owned(),
            json!({"kind": "builtin", "name": "abs"}),
        );
        object.insert(
            "args".to_owned(),
            Value::Array(vec![Value::Object(argument)]),
        );
        object.insert("type".to_owned(), json!({"kind": "number"}));
        node = Value::Object(object);
    }
    node
}

fn build_wide_call_tree(call_count: usize) -> Value {
    let mut level: Vec<Value> = (0..call_count)
        .map(|_| builtin_call("abs", vec![number_literal()]))
        .collect();
    while level.len() > 1 {
        let mut next = Vec::with_capacity(level.len().div_ceil(2));
        let mut iter = level.into_iter();
        while let Some(left) = iter.next() {
            match iter.next() {
                Some(right) => next.push(builtin_call("min", vec![left, right])),
                None => next.push(left),
            }
        }
        level = next;
    }
    level.into_iter().next().unwrap()
}

/// Spawns a worker thread with an explicit 2 MiB stack - the default size
/// for a spawned/worker thread, and the realistic conservative case for
/// where a production Rust worker or host transport handler might actually run
/// (deliberately not relying on the generous ~8 MiB default main-thread stack a
/// `cargo test` process itself typically gets). Used only for the long-chain
/// test below:
/// both decoding *and* dropping the result happen inside the closure, on
/// this bounded stack, so it proves both halves of the pipeline are safe.
fn run_on_bounded_stack<F: FnOnce() + Send + 'static>(work: F) {
    std::thread::Builder::new()
        .stack_size(2 * 1024 * 1024)
        .spawn(work)
        .expect("failed to spawn bounded-stack worker thread")
        .join()
        .expect("bounded-stack worker thread panicked (would indicate an unsafe implementation)");
}

#[test]
fn accepts_a_long_flat_binary_chain_within_the_node_count_budget() {
    // This is the regression the redesign exists for: a flat binary chain
    // is bounded only by MAX_TYPED_EXPRESSION_NODE_COUNT, not by any
    // recursion-depth concern, because decoding
    // (validate_typed_expression_payload, expression_payload.rs) and
    // destruction of its *output* (TypedScalarExpression's custom Drop,
    // types.rs) are both iterative. Depth is chosen so the total node
    // count (2 * depth + 1, one binary + one new leaf per level, plus the
    // root leaf) stays within budget. Verified, not assumed, safe on a
    // deliberately conservative 2 MiB worker-thread stack.
    let depth = (MAX_TYPED_EXPRESSION_NODE_COUNT - 1) / 2;
    run_on_bounded_stack(move || {
        let payload = build_flat_binary_chain_with_reference_leaf(depth);
        let result = validate_typed_expression_payload(&payload);
        assert!(
            result.is_ok(),
            "a {depth}-level flat binary chain must decode: {:?}",
            result.err()
        );
        // The *input* `payload` is a plain serde_json::Value tree, and is
        // deliberately never dropped normally here. serde_json's own Value
        // enum has no custom iterative Drop, confirmed by an isolated
        // repro during this task's implementation: a bare deep Value
        // (built the same direct-Map::insert way as this test's own
        // fixture, to rule out the json!()-embedding issue described on
        // `build_flat_binary_chain_with_reference_leaf`) genuinely
        // overflows this exact 2 MiB stack on a normal drop at this depth,
        // even though building it does not. A deep Value tree is therefore
        // unsafe to drop by default *regardless of who holds it* - a
        // pre-existing serde_json characteristic shared by any host boundary
        // that accepts a raw Value (e.g. EvaluationInput.elements), not
        // something Task 17 introduces or is scoped to fix -
        // validate_typed_expression_payload
        // only ever borrows its input, never owns or drops it. Forgetting
        // this test's own constructed payload (leaked, harmless for a
        // short-lived test process) isolates *this task's* actual claim -
        // that the validator and its output survive - from that unrelated,
        // out-of-scope limitation in the input type it was handed.
        std::mem::forget(payload);
        // `result` (and the TypedScalarExpression tree inside it, since
        // it's Ok) *is* this task's responsibility, and drops normally
        // here at the end of the closure - proving that half of the
        // pipeline is genuinely safe, not just the input-handling half.
    });
}

#[test]
fn accepts_unary_group_nesting_exactly_at_the_limit() {
    let payload = build_nested_group_chain(MAX_SCALAR_EXPRESSION_DEPTH);
    let result = validate_typed_expression_payload(&payload);
    assert!(
        result.is_ok(),
        "group nesting exactly at the limit must decode: {:?}",
        result.err()
    );
}

#[test]
fn rejects_unary_group_nesting_one_level_past_the_limit() {
    // Unlike a flat binary chain, TS's own parser genuinely cannot produce
    // a payload past this - see MAX_SCALAR_EXPRESSION_DEPTH's doc comment
    // in expression_payload.rs for the exact TS-side wire contract this
    // mirrors (verified against expressionParser.ts's `enterNesting` call
    // sites, not assumed).
    let payload = build_nested_group_chain(MAX_SCALAR_EXPRESSION_DEPTH + 1);
    let error = validate_typed_expression_payload(&payload).unwrap_err();
    assert_eq!(error.code, Code::DepthExceeded);
}

#[test]
fn accepts_nested_calls_exactly_at_the_shared_expression_depth_limit() {
    let payload = build_nested_call_chain(MAX_SCALAR_EXPRESSION_DEPTH);
    assert!(validate_typed_expression_payload(&payload).is_ok());
}

#[test]
fn rejects_nested_calls_one_level_past_the_shared_expression_depth_limit() {
    let payload = build_nested_call_chain(MAX_SCALAR_EXPRESSION_DEPTH + 1);
    let error = validate_typed_expression_payload(&payload).unwrap_err();
    assert_eq!(error.code, Code::DepthExceeded);
}

#[test]
fn call_nodes_count_toward_the_existing_node_count_limit() {
    let payload = build_wide_call_tree(MAX_TYPED_EXPRESSION_NODE_COUNT / 2);
    let error = validate_typed_expression_payload(&payload).unwrap_err();
    assert_eq!(error.code, Code::NodeCountExceeded);
}

#[test]
fn rejects_a_wide_shallow_tree_past_the_node_count_limit_independent_of_depth() {
    // A balanced tree of enough leaves exceeds the node-count budget while
    // staying only ~log2(leaf_count) deep - proves the node-count guard
    // fires on its own, not as a side effect of the nesting-depth guard.
    let leaf_count = MAX_TYPED_EXPRESSION_NODE_COUNT;
    let payload = build_balanced_tree(leaf_count);
    let error = validate_typed_expression_payload(&payload).unwrap_err();
    assert_eq!(error.code, Code::NodeCountExceeded);
}

#[test]
fn accepts_a_wide_shallow_tree_within_the_node_count_limit() {
    let leaf_count = MAX_TYPED_EXPRESSION_NODE_COUNT / 4;
    let payload = build_balanced_tree(leaf_count);
    let result = validate_typed_expression_payload(&payload);
    assert!(
        result.is_ok(),
        "a balanced tree well under the node budget must decode: {:?}",
        result.err()
    );
}

#[test]
fn decodes_indexed_point_property_with_exact_collection_and_rejects_mismatched_member() {
    let payload = json!({
        "kind": "geometryProperty", "span": {"start": 0, "end": 11},
        "elementNameSpan": {"start": 0, "end": 6}, "propertySpan": {"start": 10, "end": 11},
        "elementName": "Points", "elementId": null, "property": "y",
        "targetSourceOrder": 1, "type": {"kind": "number"},
        "geometryCollectionDeclaredMemberType": "point",
        "geometryCollectionPropertyArgument": {
            "kind": "geometryReference", "expectedGeometryType": "point",
            "target": {
                "kind": "geometryCollectionIndex", "statementId": "statement:points",
                "statementIndex": 1, "geometryType": "point", "collectionValueId": "statement:points",
                "collectionLength": 2, "targetSourceOrder": 1, "index": number_literal()
            }
        }
    });
    let decoded = validate_typed_expression_payload(&payload).unwrap();
    let TypedScalarExpression::GeometryProperty {
        element_id,
        property,
        geometry_collection_declared_member_type,
        geometry_collection_property_argument,
        ..
    } = &decoded
    else {
        panic!("expected indexed geometry property");
    };
    assert!(element_id.is_empty());
    assert_eq!(property, "y");
    assert_eq!(
        *geometry_collection_declared_member_type,
        Some(GeometryInterfaceType::Point)
    );
    assert!(matches!(
        geometry_collection_property_argument.as_deref(),
        Some(TypedBuiltinArgument::GeometryCollectionArgument {
            expected_geometry_type: GeometryInterfaceType::Point, collection_value_id, ..
        }) if collection_value_id == "statement:points"
    ));
    let mut mismatched = payload;
    mismatched["geometryCollectionDeclaredMemberType"] = json!("path");
    assert_eq!(
        validate_typed_expression_payload(&mismatched)
            .unwrap_err()
            .code,
        Code::LiteralTypeMismatch
    );
}

#[test]
fn resolved_geometry_target_variants_agree_with_drawable_stage_proof() {
    use super::expression_shape_payload::ordinary_drawable_call_stages;

    let target = geometry_target("selected", 1, "point");
    // Every legitimate target variant from the compiler's typed union,
    // including the original omitted drawable kind and unindexed legacy form.
    let variants = [
        (None, json!({}), true),
        (Some("drawable"), json!({"stagePath":["base"]}), true),
        (
            Some("geometryValue"),
            json!({"occurrence":{"sourceStatementId":"value","instancePath":[]}}),
            false,
        ),
        (
            Some("geometryValueForBinder"),
            json!({"binderId":"binding:member"}),
            false,
        ),
        (
            Some("geometryCarry"),
            json!({"bindingId":"binding:carry"}),
            false,
        ),
        (
            Some("forGroupOccurrence"),
            json!({"templateElementId":"template","targetSourceOrder":1,"index":number_literal()}),
            false,
        ),
        (
            Some("forGroupOccurrence"),
            json!({"templateElementId":"template","targetSourceOrder":1,"index":null}),
            false,
        ),
        (
            Some("forGroupOccurrence"),
            json!({"templateElementId":"template","targetSourceOrder":1}),
            false,
        ),
        (
            Some("geometryCollectionIndex"),
            json!({"collectionValueId":"collection","collectionLength":2,"targetSourceOrder":1,"index":number_literal()}),
            false,
        ),
    ];
    for (kind, extra, ordinary) in variants {
        let mut receiver = target.clone();
        if let Some(kind) = kind {
            receiver["kind"] = json!(kind);
        }
        receiver
            .as_object_mut()
            .unwrap()
            .extend(extra.as_object().unwrap().clone());
        let call = geometry_call(
            "distance",
            vec![
                geometry_argument("point", Some(receiver.clone())),
                geometry_argument("point", Some(geometry_target("anchor", 0, "point"))),
            ],
        );
        assert!(
            validate_typed_expression_payload(&call).is_ok(),
            "valid {receiver}"
        );
        let mut expected = vec![];
        if ordinary {
            expected.push((
                "selected".to_owned(),
                vec![if kind.is_some() { "base" } else { "final" }.to_owned()],
            ));
        }
        expected.push(("anchor".to_owned(), vec!["final".to_owned()]));
        assert_eq!(
            ordinary_drawable_call_stages(&call).unwrap(),
            expected,
            "valid {receiver}"
        );

        // Every required semantic identity must stay in its own variant.
        let fields = receiver.as_object().unwrap();
        for field in [
            "occurrence",
            "binderId",
            "bindingId",
            "templateElementId",
            "targetSourceOrder",
            "collectionValueId",
        ] {
            if !fields.contains_key(field) {
                continue;
            }
            let mut missing = receiver.clone();
            missing.as_object_mut().unwrap().remove(field);
            let call = geometry_call(
                "distance",
                vec![
                    geometry_argument("point", Some(missing.clone())),
                    geometry_argument("point", Some(geometry_target("anchor", 0, "point"))),
                ],
            );
            assert!(
                validate_typed_expression_payload(&call).is_err(),
                "missing {field}: {missing}"
            );
            assert!(
                ordinary_drawable_call_stages(&call).is_err(),
                "missing {field}: {missing}"
            );
        }
        // Inject a field belonging to another runtime interpretation, not
        // merely a different value of the same valid identity.
        let mut mixed = receiver.clone();
        if kind == Some("geometryValue") {
            mixed["binderId"] = json!("binding:wrong");
        } else {
            mixed["occurrence"] = json!({"sourceStatementId":"wrong","instancePath":[]});
        }
        let call = geometry_call(
            "distance",
            vec![
                geometry_argument("point", Some(mixed.clone())),
                geometry_argument("point", Some(geometry_target("anchor", 0, "point"))),
            ],
        );
        assert!(
            validate_typed_expression_payload(&call).is_err(),
            "mixed {mixed}"
        );
        assert!(
            ordinary_drawable_call_stages(&call).is_err(),
            "mixed {mixed}"
        );
    }

    for kind in [
        json!(null),
        json!(3),
        json!("geometryValue"),
        json!("geometryValueForBinder"),
        json!("geometryCarry"),
        json!("forGroupOccurrence"),
        json!("geometryCollectionIndex"),
    ] {
        let mut missing = target.clone();
        missing["kind"] = kind;
        let call = geometry_call(
            "distance",
            vec![
                geometry_argument("point", Some(missing.clone())),
                geometry_argument("point", Some(geometry_target("anchor", 0, "point"))),
            ],
        );
        assert!(
            validate_typed_expression_payload(&call).is_err(),
            "invalid {missing}"
        );
        assert!(
            ordinary_drawable_call_stages(&call).is_err(),
            "invalid {missing}"
        );
    }
}
