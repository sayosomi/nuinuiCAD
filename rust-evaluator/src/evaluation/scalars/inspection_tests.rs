use super::inspection::InspectionSelector;
use crate::evaluation::types::EvaluationInput;
use serde_json::{json, Value};

#[test]
fn omitted_selector_and_present_null_are_distinct_before_validation() {
    let absent: EvaluationInput = serde_json::from_value(json!({"elements": []})).unwrap();
    let null: EvaluationInput =
        serde_json::from_value(json!({"elements": [], "inspectionSelector": null})).unwrap();
    assert!(absent.inspection_selector.is_none());
    assert_eq!(null.inspection_selector, Some(Value::Null));
    assert!(InspectionSelector::parse(null.inspection_selector.as_ref().unwrap()).is_none());
}

#[test]
fn counts_all_owner_nodes_before_accepting_a_path() {
    use super::inspection::InspectionFrame;
    use super::types::{ScalarBinaryOperator, ScalarSpan, ScalarType, TypedScalarExpression};
    let span = ScalarSpan { start: 0, end: 1 };
    let leaf = || TypedScalarExpression::NumberLiteral {
        span,
        value: 1.0,
        r#type: ScalarType::Number,
    };
    let binary = (0..9_999).fold(leaf(), |left, _| TypedScalarExpression::Binary {
        span,
        r#type: Some(ScalarType::Number),
        operator: ScalarBinaryOperator::Add,
        left: Box::new(left),
        right: Box::new(leaf()),
    });
    let group = |expression| TypedScalarExpression::Group {
        span,
        r#type: Some(ScalarType::Number),
        expression: Box::new(expression),
    };
    let selector = InspectionSelector::parse(&json!({
        "mode":"ordinary", "bindingId":"owner", "sourceOrder":0, "rootSpan":{"start":0,"end":1},
        "targetSpan":{"start":0,"end":1}, "targetPath":[]
    }))
    .unwrap();
    let at_limit = group(binary);
    assert!(InspectionFrame::with_drawable_proof(&selector, &at_limit, |_| false).is_some());
    assert!(InspectionFrame::with_drawable_proof(&selector, &group(at_limit), |_| false).is_none());
}

#[test]
fn applies_conservative_json_boundary_before_retaining_wire_rows() {
    use super::bindings::scalar_evaluation_json;
    use super::inspection::InspectionFrame;
    use super::types::{
        ScalarEvaluation, ScalarSpan, ScalarType, ScalarValue, TypedScalarExpression,
    };

    fn oracle(value: &Value) -> usize {
        match value {
            Value::String(value) => 2 + 6 * value.encode_utf16().count(),
            Value::Number(_) => 32,
            Value::Bool(true) => 4,
            Value::Bool(false) => 5,
            Value::Null => 4,
            Value::Array(values) => {
                2 + values.len().saturating_sub(1) + values.iter().map(oracle).sum::<usize>()
            }
            Value::Object(fields) => {
                2 + fields.len().saturating_sub(1)
                    + fields
                        .iter()
                        .map(|(key, value)| 3 + 6 * key.encode_utf16().count() + oracle(value))
                        .sum::<usize>()
            }
        }
    }

    const CAP: usize = 1_048_576;
    let span = json!({"start":1, "end":4});
    let mut address = json!({
        "mode":"ordered", "bindingId":"owner", "sourceOrder":1, "rootSpan":span,
        "targetPath":[], "targetSpan":span, "versionId":"v", "statementId":"s"
    });
    let arg = json!({"role":"argument", "index":0});
    assert_eq!(oracle(&arg), 145);
    let depth = (CAP - oracle(&address) + 1) / (oracle(&arg) + 1);
    address["targetPath"] = json!(vec![arg.clone(); depth]);
    assert!(oracle(&address) <= CAP);
    assert!(InspectionSelector::parse(&address).is_some());
    address["targetPath"].as_array_mut().unwrap().push(arg);
    assert!(oracle(&address) > CAP);
    assert!(InspectionSelector::parse(&address).is_none());

    address["targetPath"] = json!([]);
    address["bindingId"] = json!("e\"\\".repeat(4_000));
    let selector = InspectionSelector::parse(&address).unwrap();
    let envelope = |text: &str| {
        json!({
            "selector":address, "status":"ok", "ownerRoot":{"kind":"string","value":text},
            "nodes":[{"path":[],"span":span,"value":{"kind":"string","value":text}}]
        })
    };
    let max = (CAP - oracle(&envelope(""))) / 12;
    for count in [max, max + 1] {
        let text = "\n".repeat(count);
        let expected = envelope(&text);
        assert_eq!(oracle(&expected) <= CAP, count == max);
        assert!(serde_json::to_vec(&expected).unwrap().len() < CAP);
        let node = TypedScalarExpression::StringLiteral {
            span: ScalarSpan { start: 1, end: 4 },
            value: text.clone(),
            r#type: ScalarType::String,
        };
        let evaluated = ScalarEvaluation::Ok {
            r#type: ScalarType::String,
            value: ScalarValue::String(text),
        };
        let mut frame = InspectionFrame::with_drawable_proof(&selector, &node, |_| false).unwrap();
        frame.observe(&node, &evaluated);
        let actual = frame.result(&selector, &scalar_evaluation_json(&evaluated));
        if count == max {
            assert_eq!(actual, Some(expected));
        } else {
            assert_eq!(actual, None);
        }
    }
}

#[test]
fn raw_roles_are_closed_before_selector_deserialization_or_budgeting() {
    let selector_for = |role: Value| {
        json!({
            "mode": "ordinary", "bindingId": "source", "sourceOrder": 1,
            "rootSpan": {"start": 1, "end": 4}, "targetSpan": {"start": 1, "end": 2},
            "targetPath": [role]
        })
    };
    for role in ["left", "right", "operand", "expression"] {
        assert!(InspectionSelector::parse(&selector_for(json!({"role": role}))).is_some());
        assert!(
            InspectionSelector::parse(&selector_for(json!({"role": role, "extra": true})))
                .is_none()
        );
        assert!(
            InspectionSelector::parse(&selector_for(json!({"role": role, "index": 0}))).is_none()
        );
    }
    assert!(
        InspectionSelector::parse(&selector_for(json!({"role": "argument", "index": 0}))).is_some()
    );
    for malformed in [
        json!({"role": "argument"}),
        json!({"role": "argument", "index": 0.5}),
        json!({"role": "argument", "index": 20_000}),
        json!({"role": "argument", "index": 0, "extra": true}),
        json!({"role": "left", "\n": "\"\\\n".repeat(67_000)}),
    ] {
        assert!(InspectionSelector::parse(&selector_for(malformed)).is_none());
    }
}

#[test]
fn ordinary_geometry_call_rejects_unproved_carriers_and_does_not_expose_operands() {
    use super::inspection::InspectionFrame;
    use super::types::{
        BuiltinFunctionName, GeometryInterfaceType, ScalarExpressionResolvedGeometryTarget,
        ScalarSpan, ScalarType, TypedBuiltinArgument, TypedScalarCallTarget, TypedScalarExpression,
    };
    use crate::evaluation::types::GeometryValueOccurrence;

    let span = ScalarSpan { start: 1, end: 13 };
    let mut address = json!({
        "mode":"ordinary", "bindingId":"owner", "sourceOrder":3, "rootSpan":{"start":1,"end":13},
        "targetSpan":{"start":1,"end":13}, "targetPath":[]
    });
    let selector = InspectionSelector::parse(&address).unwrap();
    let static_target = ScalarExpressionResolvedGeometryTarget {
        statement_id: "geometry-value".to_owned(),
        statement_index: 1.5,
        geometry_type: GeometryInterfaceType::Point,
        point_key: None,
        stage_path: None,
        geometry_value_occurrence: Some(GeometryValueOccurrence {
            source_statement_id: "geometry-value".to_owned(),
            instance_path: vec![],
            mapped_member_index: None,
            runtime_generation: None,
        }),
        geometry_value_binder_id: None,
        for_group_template_element_id: None,
        for_group_target_source_order: None,
        for_group_index: None,
    };
    let call = |target| TypedScalarExpression::Call {
        span,
        name_span: ScalarSpan { start: 1, end: 9 },
        name: "distance".to_owned(),
        target: TypedScalarCallTarget::Builtin(BuiltinFunctionName::Distance),
        r#type: Some(ScalarType::Number),
        args: vec![
            TypedBuiltinArgument::GeometryReference {
                expected_geometry_type: GeometryInterfaceType::Point,
                target: Some(static_target.clone()),
            },
            TypedBuiltinArgument::GeometryReference {
                expected_geometry_type: GeometryInterfaceType::Point,
                target,
            },
        ],
    };
    assert!(InspectionFrame::with_drawable_proof(
        &selector,
        &call(Some(static_target.clone())),
        |_| false
    )
    .is_some());
    address["targetPath"] = json!([{"role":"argument","index":1}]);
    let opaque = InspectionSelector::parse(&address).unwrap();
    assert!(InspectionFrame::with_drawable_proof(
        &opaque,
        &call(Some(static_target.clone())),
        |_| false
    )
    .is_none());

    let mut wrong_identity = static_target.clone();
    wrong_identity.statement_id = "different-owner".to_owned();
    let mut mapped = static_target.clone();
    mapped
        .geometry_value_occurrence
        .as_mut()
        .unwrap()
        .mapped_member_index = Some(0);
    let mut imported = static_target.clone();
    imported
        .geometry_value_occurrence
        .as_mut()
        .unwrap()
        .instance_path
        .push("module".to_owned());
    let mut wrong_stage = static_target.clone();
    wrong_stage.stage_path = Some(vec!["base".to_owned()]);
    for target in [
        None,
        Some(wrong_identity),
        Some(mapped),
        Some(imported),
        Some(wrong_stage),
    ] {
        assert!(
            InspectionFrame::with_drawable_proof(&selector, &call(target), |_| false).is_none()
        );
    }
}

#[test]
fn coordinate_and_declaration_descriptors_are_closed_and_disjoint() {
    use super::inspection::DrawableNumericInspectionSelector;
    let descriptor = json!({
        "ownerKind":"drawableNumeric", "mode":"ordinary", "elementId":"point-1", "parameterKey":"x",
        "rootSpan":{"start":0,"end":5}, "targetSpan":{"start":0,"end":1}, "targetPath":[{"role":"left"}]
    });
    let accepted = DrawableNumericInspectionSelector::parse(&descriptor).unwrap();
    assert_eq!(accepted.element_id, "point-1");
    assert_eq!(accepted.parameter_key(), "x");
    assert_eq!(accepted.unavailable().unwrap()["selector"], descriptor);
    assert!(InspectionSelector::parse(&descriptor).is_none());
    let mut invalid = descriptor.clone();
    invalid["bindingId"] = json!("invented");
    assert!(DrawableNumericInspectionSelector::parse(&invalid).is_none());
    invalid = descriptor.clone();
    invalid["parameterKey"] = json!("radius");
    assert!(DrawableNumericInspectionSelector::parse(&invalid).is_none());
    invalid = descriptor;
    invalid["targetPath"] = json!([{"role":"left", "ignored": 0}]);
    assert!(DrawableNumericInspectionSelector::parse(&invalid).is_none());
}

#[test]
fn coordinate_literal_is_a_closed_empty_route_with_one_finite_row() {
    use super::inspection::DrawableNumericInspectionSelector;
    let address = json!({
        "ownerKind":"drawableNumericLiteral", "mode":"ordinary", "elementId":"point-1", "parameterKey":"x",
        "rootSpan":{"start":0,"end":4}, "targetSpan":{"start":0,"end":4}, "targetPath":[]
    });
    let parsed = DrawableNumericInspectionSelector::parse(&address).unwrap();
    assert!(parsed.is_literal());
    assert!(InspectionSelector::parse(&address).is_none());
    assert_eq!(
        parsed.literal_result(-2.5),
        Some(
            json!({ "selector": address, "status": "ok", "ownerRoot": {"kind":"number","value":-2.5},
            "nodes":[{"path":[],"span":{"start":0,"end":4},"value":{"kind":"number","value":-2.5}}] })
        )
    );
    assert!(parsed.literal_result(f64::INFINITY).is_none());
    let mut wrong = address.clone();
    wrong["targetPath"] = json!([{"role":"left"}]);
    assert!(DrawableNumericInspectionSelector::parse(&wrong).is_none());
    wrong = address;
    wrong["targetSpan"]["end"] = json!(3);
    assert!(DrawableNumericInspectionSelector::parse(&wrong).is_none());
}

#[test]
fn flat_numeric_descriptors_check_type_active_placement_and_actual_literal_field() {
    use super::inspection::DrawableNumericInspectionSelector;
    let mut address = json!({
        "ownerKind":"drawableNumeric", "mode":"ordinary", "elementId":"point-1", "parameterKey":"distance",
        "rootSpan":{"start":0,"end":5}, "targetSpan":{"start":0,"end":5}, "targetPath":[]
    });
    let distance = DrawableNumericInspectionSelector::parse(&address).unwrap();
    assert_eq!(
        distance.terminal_kind(&json!({"type":"polarOffsetPoint"})),
        Some("point")
    );
    assert_eq!(
        distance.terminal_kind(
            &json!({"type":"divisionPoint","placement":{"kind":"distance","value":5}})
        ),
        Some("point")
    );
    assert!(distance
        .terminal_kind(&json!({"type":"divisionPoint","placement":{"kind":"ratio","value":0.5}}))
        .is_none());
    assert!(distance
        .terminal_kind(&json!({"type":"freePoint"}))
        .is_none());
    address["ownerKind"] = json!("drawableNumericLiteral");
    let literal = DrawableNumericInspectionSelector::parse(&address).unwrap();
    assert!(literal.matches_finite_literal_slot(
        &json!({"type":"divisionPoint","placement":{"kind":"distance","value":5}})
    ));
    assert!(!literal.matches_finite_literal_slot(
        &json!({"type":"divisionPoint","placement":{"kind":"ratio","value":0.5}})
    ));
    assert!(!literal.matches_finite_literal_slot(
        &json!({"type":"polarOffsetPoint","distance":{"kind":"expression","expression":"5"}})
    ));
    address["ownerKind"] = json!("drawableNumeric");
    address["parameterKey"] = json!("fontSize");
    let size = DrawableNumericInspectionSelector::parse(&address).unwrap();
    assert_eq!(size.terminal_kind(&json!({"type":"text"})), Some("text"));
    assert!(size
        .terminal_kind(&json!({"type":"polarOffsetPoint"}))
        .is_none());
}

#[test]
fn array_inspection_index_is_closed_and_restricted_to_ordered_declarations() {
    use super::{
        inspection::InspectionFrame,
        types::{ScalarSpan, ScalarType, TypedScalarExpression},
    };
    let mut selector = json!({
        "mode":"ordered","bindingId":"array-read","versionId":"version","statementId":"stmt","sourceOrder":3,
        "rootSpan":{"start":0,"end":8},"targetSpan":{"start":6,"end":7},"targetPath":[{"role":"index"}]
    });
    let node = |collection_id: &str, source_order| TypedScalarExpression::CollectionIndex {
        span: ScalarSpan { start: 0, end: 8 },
        name_span: ScalarSpan { start: 0, end: 5 },
        name: "items".to_owned(),
        collection_value_id: Some(collection_id.to_owned()),
        collection_length: Some(2.0),
        target_source_order: Some(source_order),
        index: Box::new(TypedScalarExpression::NumberLiteral {
            span: ScalarSpan { start: 6, end: 7 },
            value: 1.0,
            r#type: ScalarType::Number,
        }),
        r#type: Some(ScalarType::Number),
    };
    let valid = InspectionSelector::parse(&selector).unwrap();
    assert!(InspectionFrame::with_drawable_proof(&valid, &node("array", 0.0), |_| false).is_some());
    selector["targetPath"][0]["index"] = 0.into();
    assert!(InspectionSelector::parse(&selector).is_none());
    let ordinary = json!({
        "mode":"ordinary","bindingId":"array-read","sourceOrder":3,
        "rootSpan":{"start":0,"end":8},"targetSpan":{"start":6,"end":7},"targetPath":[{"role":"index"}]
    });
    assert!(InspectionSelector::parse(&ordinary).is_none());
    let mut ordinary_root = ordinary;
    ordinary_root["targetPath"] = json!([]);
    ordinary_root["targetSpan"] = ordinary_root["rootSpan"].clone();
    let ordinary_root = InspectionSelector::parse(&ordinary_root).unwrap();
    assert!(
        InspectionFrame::with_drawable_proof(&ordinary_root, &node("array", 0.0), |_| true)
            .is_none()
    );
    assert!(
        InspectionFrame::with_drawable_proof(&valid, &node("array", -1.0), |_| false).is_none()
    );
    assert!(InspectionFrame::with_drawable_proof(&valid, &node("", 0.0), |_| false).is_none());
}

#[test]
fn collection_length_only_bypasses_drawable_provenance_for_exact_ordered_shape() {
    use super::{
        inspection::InspectionFrame,
        types::{ScalarSpan, ScalarType, TypedScalarExpression},
    };
    let span = ScalarSpan { start: 0, end: 12 };
    let node = |id: Option<&str>,
                drawable: &str,
                property: &str,
                length,
                order,
                stage_path,
                binder: Option<&str>| {
        TypedScalarExpression::GeometryProperty {
            span,
            element_name_span: ScalarSpan { start: 0, end: 5 },
            property_span: ScalarSpan { start: 6, end: 12 },
            element_name: "items".into(),
            element_id: drawable.into(),
            collection_value_id: id.map(str::to_owned),
            collection_length: length,
            geometry_value_occurrence: None,
            geometry_value_binder_id: binder.map(str::to_owned),
            geometry_value_point_key: None,
            for_group_template_element_id: None,
            for_group_target_source_order: None,
            for_group_index: None,
            geometry_collection_property_argument: None,
            geometry_collection_declared_member_type: None,
            geometry_collection_point_key: None,
            property: property.into(),
            stage_path,
            target_source_order: order,
            r#type: ScalarType::Number,
        }
    };
    let ordered = InspectionSelector::parse(&json!({
        "mode":"ordered","bindingId":"owner","versionId":"version","statementId":"stmt","sourceOrder":3,
        "rootSpan":{"start":0,"end":12},"targetSpan":{"start":0,"end":12},"targetPath":[]
    })).unwrap();
    let ordinary = InspectionSelector::parse(&json!({
        "mode":"ordinary","bindingId":"owner","sourceOrder":3,
        "rootSpan":{"start":0,"end":12},"targetSpan":{"start":0,"end":12},"targetPath":[]
    }))
    .unwrap();
    let actual = node(Some("array"), "", "length", Some(2.0), 0.0, None, None);
    assert!(
        InspectionFrame::with_drawable_proof(&ordered, &actual, |_| panic!("not a drawable"))
            .is_some()
    );
    assert!(InspectionFrame::with_drawable_proof(&ordinary, &actual, |_| true).is_none());
    for malformed in [
        node(None, "", "length", Some(2.0), 0.0, None, None),
        node(Some(""), "", "length", Some(2.0), 0.0, None, None),
        node(
            Some("array"),
            "drawable",
            "length",
            Some(2.0),
            0.0,
            None,
            None,
        ),
        node(Some("array"), "", "length", Some(-1.0), 0.0, None, None),
        node(Some("array"), "", "length", Some(0.5), 0.0, None, None),
        node(Some("array"), "", "length", Some(2.0), -1.0, None, None),
        node(
            Some("array"),
            "",
            "length",
            Some(2.0),
            0.0,
            Some(vec![]),
            None,
        ),
        node(
            Some("array"),
            "",
            "length",
            Some(2.0),
            0.0,
            None,
            Some("binder"),
        ),
        node(Some("array"), "", "x", Some(2.0), 0.0, None, None),
    ] {
        assert!(InspectionFrame::with_drawable_proof(&ordered, &malformed, |_| true).is_none());
    }
    let drawable = node(None, "shape", "length", None, 0.0, None, None);
    assert!(
        InspectionFrame::with_drawable_proof(&ordinary, &drawable, |id| id == "shape").is_some()
    );
    assert!(InspectionFrame::with_drawable_proof(&ordinary, &drawable, |_| false).is_none());
}

#[test]
fn optional_coalesce_selected_right_needs_exact_enclosing_witness() {
    use super::{
        inspection::InspectionFrame,
        types::{
            ScalarBinaryOperator, ScalarEvaluation, ScalarExpressionResolvedOptionalMemberTarget,
            ScalarSpan, ScalarType, ScalarValue, TypedScalarExpression,
        },
    };
    let span = |start, end| ScalarSpan { start, end };
    let root = TypedScalarExpression::Binary {
        span: span(0, 19),
        operator: ScalarBinaryOperator::Coalesce,
        left: Box::new(TypedScalarExpression::OptionalMember {
            span: span(0, 13),
            receiver_span: span(0, 5),
            operator_span: span(5, 7),
            member_span: span(7, 13),
            member: "length".into(),
            target: Some(
                ScalarExpressionResolvedOptionalMemberTarget::CollectionLength {
                    collection_value_id: "items".into(),
                    collection_length: Some(0.0),
                    target_source_order: 0.5,
                },
            ),
            r#type: Some(ScalarType::Optional {
                value_type: Box::new(ScalarType::Number),
            }),
        }),
        right: Box::new(TypedScalarExpression::NumberLiteral {
            span: span(17, 19),
            value: 17.0,
            r#type: ScalarType::Number,
        }),
        r#type: Some(ScalarType::Number),
    };
    let selector_data = json!({
        "mode":"ordered","bindingId":"binding:owner","versionId":"owner","statementId":"owner","sourceOrder":3,
        "rootSpan":{"start":0,"end":19},"targetSpan":{"start":17,"end":19},"targetPath":[{"role":"right"}]
    });
    let selector = InspectionSelector::parse(&selector_data).unwrap();
    let TypedScalarExpression::Binary { left, right, .. } = &root else {
        unreachable!()
    };
    let absent = ScalarEvaluation::Ok {
        r#type: ScalarType::Optional {
            value_type: Box::new(ScalarType::Number),
        },
        value: ScalarValue::None,
    };
    let present_equal = ScalarEvaluation::Ok {
        r#type: ScalarType::Optional {
            value_type: Box::new(ScalarType::Number),
        },
        value: ScalarValue::Number(17.0),
    };
    let wrong_type = ScalarEvaluation::Ok {
        r#type: ScalarType::Optional {
            value_type: Box::new(ScalarType::Boolean),
        },
        value: ScalarValue::None,
    };
    let failed = ScalarEvaluation::Error {
        r#type: ScalarType::Optional {
            value_type: Box::new(ScalarType::Number),
        },
        issue_code: "not-available".into(),
        binding_id: None,
        context: None,
    };
    let value = ScalarEvaluation::Ok {
        r#type: ScalarType::Number,
        value: ScalarValue::Number(17.0),
    };
    let publication =
        json!({"status":"ok","type":{"kind":"number"},"value":{"kind":"number","value":17.0}});
    let expected = json!({"selector":selector_data,"status":"ok","ownerRoot":{"kind":"number","value":17.0},
        "nodes":[{"path":[],"span":{"start":17,"end":19},"value":{"kind":"number","value":17.0}}]});
    for (witnesses, should_report) in [
        (vec![&absent], true),
        (vec![], false),
        (vec![&present_equal], false),
        (vec![&absent, &absent], false),
        (vec![&wrong_type], false),
        (vec![&failed], false),
    ] {
        let mut frame = InspectionFrame::with_drawable_proof(&selector, &root, |_| true).unwrap();
        for witness in witnesses {
            frame.observe(left, witness);
        }
        frame.observe(right, &value);
        frame.observe(&root, &value);
        let result = frame.result(&selector, &publication);
        if should_report {
            assert_eq!(result, Some(expected.clone()));
        } else {
            assert!(result.is_none());
        }
    }
    let mut foreign = selector_data;
    foreign["bindingId"] = json!("module-binding:local");
    let foreign = InspectionSelector::parse(&foreign).unwrap();
    assert!(InspectionFrame::with_drawable_proof(&foreign, &root, |_| true).is_none());
}

#[test]
fn loop_selector_has_separate_closed_routes_without_changing_the_declaration_parser() {
    use super::inspection::LoopInspectionSelector;
    let binder = json!({
        "kind":"loop-binder", "mode":"ordinary", "route":"generic", "ownerStatementId":"for-id",
        "ownerElementId":"for-element", "scopeId":"body", "iterationBindingId":"loop-i", "bindingId":"loop-i"
    });
    let mut generic_in_ordered_document = binder.clone();
    generic_in_ordered_document["mode"] = json!("ordered");
    let mut ordered = generic_in_ordered_document.clone();
    ordered["route"] = json!("ordered");
    ordered["templateSequence"] = json!([{"elementId":"line-element","sourceOrder":3}]);
    ordered["exitSourceOrder"] = json!(4);
    let mut ordered_const = ordered.clone();
    ordered_const["kind"] = json!("loop-const-expression");
    ordered_const["bindingId"] = json!("body-value");
    ordered_const["statementId"] = json!("const-id");
    ordered_const["sourceOrder"] = json!(2);
    ordered_const["versionId"] = json!("executed-version");
    ordered_const["rootSpan"] = json!({"start":9,"end":14});
    ordered_const["targetSpan"] = json!({"start":13,"end":14});
    ordered_const["targetPath"] = json!([{"role":"right"}]);
    for selector in [
        &binder,
        &generic_in_ordered_document,
        &ordered,
        &ordered_const,
    ] {
        let parsed = LoopInspectionSelector::parse(selector).expect("closed loop selector");
        assert_eq!(serde_json::to_value(parsed).unwrap(), *selector);
        assert!(InspectionSelector::parse(selector).is_none());
    }
    for (mut selector, key, value) in [
        (binder.clone(), "rootSpan", json!({"start":0,"end":1})),
        (binder, "bindingId", json!("not-the-loop-binder")),
        (ordered.clone(), "mode", json!("ordinary")),
        (
            ordered.clone(),
            "templateSequence",
            json!([{"elementId":"line","sourceOrder":4}]),
        ),
        (
            ordered,
            "templateSequence",
            json!([{"elementId":"line","sourceOrder":2},{"elementId":"line","sourceOrder":3}]),
        ),
        (ordered_const.clone(), "sourceOrder", json!(4)),
        (
            ordered_const,
            "targetPath",
            json!([{"role":"right","extra":true}]),
        ),
    ] {
        selector[key] = value;
        assert!(
            LoopInspectionSelector::parse(&selector).is_none(),
            "{key}: {selector}"
        );
    }
}

#[test]
fn nested_range_selector_has_a_closed_distinct_parent_identity() {
    use super::inspection::LoopInspectionSelector;
    let input = json!({
        "kind": "loop-binder", "mode": "ordinary", "route": "generic",
        "ownerStatementId": "inner", "ownerElementId": "inner", "scopeId": "for:inner",
        "iterationBindingId": "binding:iteration:inner", "bindingId": "binding:iteration:inner",
        "ancestor": {
            "ownerStatementId": "outer", "ownerElementId": "outer", "scopeId": "for:outer",
            "iterationBindingId": "binding:iteration:outer"
        }
    });
    let parsed = LoopInspectionSelector::parse(&input).expect("closed nested selector");
    assert_eq!(serde_json::to_value(parsed).unwrap(), input);
    for (key, value) in [
        ("ownerElementId", json!("inner")),
        ("scopeId", Value::Null),
        ("unknown", json!(1)),
    ] {
        let mut invalid = input.clone();
        invalid["ancestor"][key] = value;
        assert!(LoopInspectionSelector::parse(&invalid).is_none());
    }
    let mut collection = input.clone();
    collection["collection"] = json!({"valueId":"list","sourceOrder":0,"elementType":"number"});
    assert!(LoopInspectionSelector::parse(&collection).is_none());
}
