use super::inspection::InspectionSelector;
use crate::evaluation::types::EvaluationInput;
use serde_json::{json, Value};

#[test]
fn transformation_wire_rejects_the_full_byte_budget_before_owning_any_field() {
    use super::inspection::TransformationNumericInspectionSelector as Selector;
    let selector = |id: String, owner: String| {
        json!({
            "mode":"transformation", "ownerKind":"transformationNumeric", "recipeId":id, "sourceStatementId":id,
            "sourceStatementIndex":3, "sourceOrder":3, "construction":"move", "stageName":"$prefix:3",
            "targets":[{"ownerId":owner,"stagePath":[]}], "parameterPath":"scale", "parameterKey":"scale",
            "rootSpan":{"start":0,"end":1}, "targetSpan":{"start":0,"end":1},"targetPath":[]
        })
    };
    let normal = selector("id".into(), "line".into());
    assert!(Selector::bounded_wire_shape(&normal).is_some());
    assert!(Selector::parse(&normal).is_some());
    // A small target does not make an oversized non-target field permissible.
    let oversized_id = selector("x".repeat(1_048_577), "line".into());
    assert!(Selector::bounded_wire_shape(&oversized_id).is_none());
    assert!(Selector::parse(&oversized_id).is_none());
    // Each subtotal is below 1 MiB; their combined conservative bound is not.
    let aggregate = selector("x".repeat(35_000), "t".repeat(130_000));
    assert!(Selector::bounded_wire_shape(&aggregate).is_none());
    assert!(Selector::parse(&aggregate).is_none());
}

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
        loop_member: None,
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
        collection_selection: None,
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
            geometry_carry: false,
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
fn drawable_legacy_ordinary_and_ordered_addresses_observe_actual_free_point_commit() {
    use crate::evaluation::evaluate_document;
    let element = json!({
        "id":"p", "name":"Point", "type":"freePoint", "activity":"visible",
        "x":{"kind":"expression","expression":"2 + 3 + 4"},
        "y":{"kind":"expression","expression":"1 + 6 + 2"},
    });
    let evaluate = |request| evaluate_document(serde_json::from_value(request).unwrap()).unwrap();
    for mode in ["ordinary", "ordered"] {
        let mut request = json!({"elements":[element.clone()]});
        if mode == "ordered" {
            request["bindingVersions"] = json!({
                "versions": [], "elementSourceOrders": [{"elementId":"p", "sourceOrder":0}]
            });
        }
        let baseline = evaluate(request.clone());
        assert_eq!(baseline.computed_geometry[0]["x"].as_f64(), Some(9.0));
        assert_eq!(baseline.computed_geometry[0]["y"].as_f64(), Some(9.0));
        for (axis, operator, value, end) in [("x", 2, 5.0, 5), ("y", 2, 7.0, 5), ("x", 6, 9.0, 9)] {
            let selector = json!({
                "ownerKind":"drawableLegacyNumeric","mode":mode,"elementId":"p","parameterKey":axis,
                "rootSpan":{"start":0,"end":9},
                "targetSpan":{"start":operator,"end":operator+1},"targetPath":[]
            });
            request["inspectionSelector"] = selector.clone();
            let result = evaluate(request.clone());
            assert_eq!(result.computed_geometry, baseline.computed_geometry);
            assert!(result.errors.is_empty());
            assert_eq!(
                result.inspection_result,
                Some(json!({
                    "selector":selector, "status":"ok", "ownerRoot":{"kind":"number","value":9.0},
                    "nodes":[{"path":[],"span":{"start":0,"end":end},"value":{"kind":"number","value":value}}]
                }))
            );
        }
    }
}

#[test]
fn drawable_legacy_address_fails_closed_on_stale_wrong_or_uncommitted_slots() {
    use crate::evaluation::evaluate_document;
    let element = json!({
        "id":"p", "name":"Point", "type":"freePoint", "activity":"visible",
        "x":{"kind":"expression","expression":"2 + 3 + 4"}, "y":9,
    });
    let selector = json!({
        "ownerKind":"drawableLegacyNumeric","mode":"ordinary","elementId":"p","parameterKey":"x",
        "rootSpan":{"start":0,"end":9},"targetSpan":{"start":2,"end":3},"targetPath":[]
    });
    let evaluate = |elements, selector| {
        evaluate_document(
            serde_json::from_value(json!({
                "elements":elements, "inspectionSelector":selector,
            }))
            .unwrap(),
        )
        .unwrap()
    };
    for (field, bad) in [
        ("rootSpan", json!({"start":0,"end":10})),
        ("targetSpan", json!({"start":3,"end":4})),
        ("mode", json!("ordered")),
        ("parameterKey", json!("y")),
        ("elementId", json!("other")),
    ] {
        let mut wrong = selector.clone();
        wrong[field] = bad;
        assert_eq!(
            evaluate(vec![element.clone()], wrong.clone()).inspection_result,
            Some(json!({"selector":wrong,"status":"unavailable","reason":"not-provable"})),
        );
    }
    let mut broken = element.clone();
    broken["y"] = json!({"kind":"expression","expression":"1/0"});
    let result = evaluate(vec![broken], selector.clone());
    assert!(result.computed_geometry.is_empty());
    assert_eq!(result.errors.len(), 1);
    assert_eq!(
        result.inspection_result,
        Some(json!({"selector":selector,"status":"unavailable","reason":"not-provable"})),
    );
    let result = evaluate(vec![element.clone(), element], selector.clone());
    assert_eq!(
        result.inspection_result,
        Some(json!({"selector":selector,"status":"unavailable","reason":"not-provable"})),
    );
    let mut malformed = selector;
    malformed["targetPath"] = json!([{"role":"left"}]);
    assert!(evaluate(Vec::<Value>::new(), malformed)
        .inspection_result
        .is_none());
}

#[test]
fn drawable_legacy_dispatch_refuses_unproven_same_slot_root_sidecars() {
    use crate::evaluation::evaluate_document;
    let expression = "2 + n + 4";
    let selector = json!({
        "ownerKind":"drawableLegacyNumeric","mode":"ordered","elementId":"p","parameterKey":"x",
        "rootSpan":{"start":0,"end":9},"targetSpan":{"start":2,"end":3},"targetPath":[]
    });
    let mut request = json!({
        "inspectionSelector": selector,
        "elements":[{"id":"p","name":"P","type":"freePoint","activity":"visible",
            "x":{"kind":"expression","expression":expression},"y":0}],
        "bindingVersions": {
            "versions": [{
                "versionId":"version:n","statementId":"version:n","kind":"declare",
                "bindingId":"binding:n","bindingKind":"const","declaredType":{"kind":"number"},
                "sourceOrder":0,"scopeId":"scope:root",
                "control":{"scopeId":"scope:root","ownerChain":[],"kind":"linear"},
                "initialState":{"kind":"uncomputed"},
                "initializer":{"kind":"numberLiteral","span":{"start":0,"end":1},"value":5,"type":{"kind":"number"}}
            }],
            "elementSourceOrders":[{"elementId":"p","sourceOrder":1}]
        },
        "scalarExpressionPayload":{"numericBindings":[{
            "elementId":"p","parameterKey":"x","expression":expression,
            "references":[{"bindingId":"binding:n","name":"n","expressionStart":4,"expressionEnd":5}]
        }]}
    });
    let evaluate = |request| evaluate_document(serde_json::from_value(request).unwrap()).unwrap();
    let actual = evaluate(request.clone());
    assert!(actual.errors.is_empty(), "{:?}", actual.errors);
    assert_eq!(actual.computed_geometry[0]["x"].as_f64(), Some(11.0));
    assert_eq!(
        actual.inspection_result,
        Some(json!({
            "selector":selector,"status":"unavailable","reason":"not-provable"
        }))
    );
    request["scalarExpressionPayload"]["numericBindings"][0]["typedExpression"] = json!({
        "kind":"numberLiteral","span":{"start":0,"end":9},"value":11,"type":{"kind":"number"}
    });
    let typed = evaluate(request);
    assert_eq!(typed.computed_geometry, actual.computed_geometry);
    assert_eq!(
        typed.inspection_result,
        Some(json!({
            "selector":selector,"status":"unavailable","reason":"not-provable"
        }))
    );
}

#[test]
fn drawable_legacy_root_segment_observes_exact_committed_anchor_axes() {
    use crate::evaluation::evaluate_document;
    let expr = |source| json!({"kind":"expression","expression":source});
    let line = json!({
        "id":"l","name":"Line","type":"line","activity":"visible",
        "startPoint":{"mode":"coordinate","x":expr("2 + 3 + 4"),"y":expr("1 + 6 + 2")},
        "endPoint":{"mode":"coordinate","x":expr("4 + 4 + 1"),"y":expr("3 + 4 + 8")}
    });
    let addr = |axis, at| {
        json!({
            "ownerKind":"drawableLegacyNumeric","mode":"ordinary","elementId":"l","parameterKey":axis,
            "rootSpan":{"start":0,"end":9},"targetSpan":{"start":at,"end":at+1},"targetPath":[]
        })
    };
    let evaluate = |request| evaluate_document(serde_json::from_value(request).unwrap()).unwrap();
    let baseline = evaluate(json!({"elements":[line.clone()]}));
    assert!(baseline.errors.is_empty());
    assert_eq!(
        baseline.computed_geometry[0]["start"]["x"].as_f64(),
        Some(9.0)
    );
    assert_eq!(
        baseline.computed_geometry[0]["end"]["y"].as_f64(),
        Some(15.0)
    );
    for (axis, at, root, child, end) in [
        ("startPoint:x", 2, 9.0, 5.0, 5),
        ("startPoint:y", 2, 9.0, 7.0, 5),
        ("endPoint:x", 2, 9.0, 8.0, 5),
        ("endPoint:y", 2, 15.0, 7.0, 5),
        ("endPoint:y", 6, 15.0, 15.0, 9),
    ] {
        let selector = addr(axis, at);
        let result = evaluate(json!({"elements":[line.clone()],"inspectionSelector":selector}));
        assert!(result.errors.is_empty());
        assert_eq!(result.computed_geometry, baseline.computed_geometry);
        assert_eq!(
            result.inspection_result,
            Some(json!({
                "selector":selector, "status":"ok","ownerRoot":{"kind":"number","value":root},
                "nodes":[{"path":[],"span":{"start":0,"end":end},"value":{"kind":"number","value":child}}]
            }))
        );
    }

    let selector = addr("startPoint:x", 2);
    let negative = [
        ("/startPoint/x", json!(9), true),
        ("/startPoint/x", json!(null), false),
        ("/startPoint/x", expr(" 2 +3+4  "), true),
        ("/startPoint/y", expr("1/0"), false),
        ("/endPoint/y", expr("1/0"), false),
        ("/endPoint/y", json!(null), false),
    ];
    for (pointer, operand, committed) in negative {
        let mut changed = line.clone();
        *changed.pointer_mut(pointer).unwrap() = operand;
        let actual = evaluate(json!({"elements":[changed],"inspectionSelector":selector}));
        assert_eq!(!actual.computed_geometry.is_empty(), committed, "{pointer}");
        assert_eq!(
            actual.inspection_result,
            Some(json!({
                "selector":selector,"status":"unavailable","reason":"not-provable"
            }))
        );
    }
    for owner_kind in ["drawableNumeric", "drawableNumericLiteral"] {
        let mut wrong = selector.clone();
        wrong["ownerKind"] = json!(owner_kind);
        assert!(
            evaluate(json!({"elements":[line.clone()],"inspectionSelector":wrong}))
                .inspection_result
                .is_none()
        );
    }

    let mut ordered = selector.clone();
    ordered["mode"] = json!("ordered");
    let ordered_result = evaluate(json!({
        "elements":[line.clone()], "inspectionSelector":ordered,
        "bindingVersions":{"versions":[],"elementSourceOrders":[{"elementId":"l","sourceOrder":0}]}
    }));
    assert_eq!(ordered_result.computed_geometry, baseline.computed_geometry);
    assert_eq!(
        ordered_result.inspection_result,
        Some(json!({
            "selector":ordered,"status":"unavailable","reason":"not-provable"
        }))
    );

    let wrong = addr("x", 2);
    assert_eq!(
        evaluate(json!({"elements":[line],"inspectionSelector":wrong})).inspection_result,
        Some(json!({
            "selector":wrong,"status":"unavailable","reason":"not-provable"
        }))
    );
}

#[test]
fn drawable_legacy_root_polyline_observes_exact_vertex_through_committed_zero_length_edges() {
    use crate::evaluation::evaluate_document;
    let expr = |source| json!({"kind":"expression","expression":source});
    let mut polyline = json!({
        "id":"p","name":"Polyline","type":"polyline","activity":"visible","closed":true,
        "points":[
            {"mode":"coordinate","x":expr("2 + 3 + 4"),"y":expr("1 + 6 + 2")},
            {"mode":"coordinate","x":expr("4 + 4 + 1"),"y":expr("3 + 5 + 1")},
            {"mode":"coordinate","x":expr("1 + 7 + 1"),"y":expr("3 + 4 + 8")}
        ]
    });
    let selector = |key, operator| {
        json!({
            "ownerKind":"drawableLegacyNumeric","mode":"ordinary","elementId":"p","parameterKey":key,
            "rootSpan":{"start":0,"end":9},"targetSpan":{"start":operator,"end":operator+1},"targetPath":[]
        })
    };
    let evaluate = |request| evaluate_document(serde_json::from_value(request).unwrap()).unwrap();
    for closed in [true, false] {
        polyline["closed"] = json!(closed);
        let baseline = evaluate(json!({"elements":[polyline.clone()]}));
        assert!(baseline.errors.is_empty());
        assert_eq!(
            baseline.computed_geometry[0]["segments"][0]["length"].as_f64(),
            Some(0.0)
        );
        for (key, operator, root, child, end) in [
            ("points:0:x", 2, 9.0, 5.0, 5),
            ("points:0:y", 2, 9.0, 7.0, 5),
            ("points:1:x", 2, 9.0, 8.0, 5),
            ("points:1:y", 6, 9.0, 9.0, 9),
            ("points:2:x", 2, 9.0, 8.0, 5),
            ("points:2:y", 2, 15.0, 7.0, 5),
        ] {
            let address = selector(key, operator);
            let result =
                evaluate(json!({"elements":[polyline.clone()],"inspectionSelector":address}));
            assert!(result.errors.is_empty());
            assert_eq!(result.computed_geometry, baseline.computed_geometry);
            assert_eq!(
                result.inspection_result,
                Some(json!({
                    "selector":address,"status":"ok","ownerRoot":{"kind":"number","value":root},
                    "nodes":[{"path":[],"span":{"start":0,"end":end},"value":{"kind":"number","value":child}}]
                }))
            );
        }
    }
    for key in [
        "points:00:x",
        "points:+1:x",
        "points:-1:x",
        "points:1:z",
        "points:20000:y",
        "points:1:x:0",
    ] {
        let result =
            evaluate(json!({"elements":[polyline.clone()],"inspectionSelector":selector(key,2)}));
        assert!(result.inspection_result.is_none(), "{key}");
    }
    let missing = selector("points:3:x", 2);
    let result = evaluate(json!({"elements":[polyline.clone()],"inspectionSelector":missing}));
    assert_eq!(
        result.inspection_result,
        Some(json!({
            "selector":missing,"status":"unavailable","reason":"not-provable"
        }))
    );
    let mut ordered = selector("points:0:x", 2);
    ordered["mode"] = json!("ordered");
    let result = evaluate(json!({
        "elements":[polyline.clone()],"inspectionSelector":ordered,
        "bindingVersions":{"versions":[],"elementSourceOrders":[{"elementId":"p","sourceOrder":0}]}
    }));
    assert_eq!(
        result.inspection_result,
        Some(json!({
            "selector":ordered,"status":"unavailable","reason":"not-provable"
        }))
    );
    for kind in ["drawableNumeric", "drawableNumericLiteral"] {
        let mut typed = selector("points:0:x", 2);
        typed["ownerKind"] = json!(kind);
        assert!(
            evaluate(json!({"elements":[polyline.clone()],"inspectionSelector":typed}))
                .inspection_result
                .is_none()
        );
    }
    let target = selector("points:0:x", 2);
    for (path, bad, committed) in [
        ("/points/0/x", json!(9), true),
        ("/points/0/x", expr(" 2 +3+4  "), true),
        ("/points/0/y", expr("1/0"), false),
        ("/points/2/y", expr("1/0"), false),
    ] {
        let mut variant = polyline.clone();
        *variant.pointer_mut(path).unwrap() = bad;
        let actual = evaluate(json!({"elements":[variant],"inspectionSelector":target}));
        assert_eq!(!actual.computed_geometry.is_empty(), committed, "{path}");
        assert_eq!(
            actual.inspection_result,
            Some(json!({
                "selector":target,"status":"unavailable","reason":"not-provable"
            }))
        );
    }
    let duplicate = evaluate(json!({
        "elements":[polyline.clone(),polyline],"inspectionSelector":target
    }));
    assert_eq!(
        duplicate.inspection_result,
        Some(json!({
            "selector":target,"status":"unavailable","reason":"not-provable"
        }))
    );
}

#[test]
fn drawable_legacy_bezier_knot_requires_exact_unique_stable_slot_and_final_curve() {
    use crate::evaluation::evaluate_document;
    let expr = |value| json!({"kind":"expression","expression":value});
    let knot = |id, x| {
        json!({
            "id":id,"point":{"mode":"coordinate","x":expr(x),"y":2},
            "handleAngleDeg":expr("10 + 1 + 4"),
            "incomingHandleLength":expr("1 + 2 + 1"),
            "outgoingHandleLength":expr("1 + 3 + 1"),
        })
    };
    let curve = json!({
        "id":"c","name":"Curve","type":"bezierCurve","activity":"visible",
        "startPoint":{"mode":"coordinate","x":0,"y":0},"endPoint":{"mode":"coordinate","x":20,"y":0},
        "startHandleAngleDeg":0,"startHandleLength":2,"endHandleAngleDeg":0,"endHandleLength":2,
        "intermediatePoints":[knot("knot-a","2 + 3 + 4"),knot("knot-b","1 + 6 + 2")]
    });
    let address = |key, width, plus| {
        json!({
            "ownerKind":"drawableLegacyNumeric","mode":"ordinary","elementId":"c","parameterKey":key,
            "rootSpan":{"start":0,"end":width},"targetSpan":{"start":plus,"end":plus+1},"targetPath":[]
        })
    };
    let evaluate = |request| evaluate_document(serde_json::from_value(request).unwrap()).unwrap();
    let baseline = evaluate(json!({"elements":[curve.clone()]}));
    assert!(baseline.errors.is_empty());
    assert_eq!(
        baseline.computed_geometry[0]["intermediateSlotIds"],
        json!(["knot-a", "knot-b"])
    );
    assert_eq!(
        baseline.computed_geometry[0]["segments"][0]["end"]["x"].as_f64(),
        Some(9.0)
    );
    assert_eq!(
        baseline.computed_geometry[0]["segments"][1]["end"]["x"].as_f64(),
        Some(9.0)
    );
    for (key, width, plus, root, first, end) in [
        ("intermediate:knot-a:point:x", 9, 2, 9.0, 5.0, 5),
        ("intermediate:knot-b:point:x", 9, 2, 9.0, 7.0, 5),
        ("intermediate:knot-b:point:x", 9, 6, 9.0, 9.0, 9),
        ("intermediate:knot-b:handleAngleDeg", 10, 3, 15.0, 11.0, 6),
        (
            "intermediate:knot-a:incomingHandleLength",
            9,
            2,
            4.0,
            3.0,
            5,
        ),
        (
            "intermediate:knot-b:outgoingHandleLength",
            9,
            2,
            5.0,
            4.0,
            5,
        ),
    ] {
        let selector = address(key, width, plus);
        let actual = evaluate(json!({"elements":[curve.clone()],"inspectionSelector":selector}));
        assert_eq!(actual.computed_geometry, baseline.computed_geometry);
        assert_eq!(
            actual.inspection_result,
            Some(json!({
                "selector":selector,"status":"ok","ownerRoot":{"kind":"number","value":root},
                "nodes":[{"path":[],"span":{"start":0,"end":end},"value":{"kind":"number","value":first}}]
            }))
        );
    }
    let target = address("intermediate:knot-a:point:x", 9, 2);
    for (path, bad, committed) in [
        ("/intermediatePoints/1/id", json!("knot-a"), true),
        ("/intermediatePoints/0/point/y", expr("1/0"), false),
        (
            "/intermediatePoints/1/outgoingHandleLength",
            expr("1/0"),
            false,
        ),
        ("/endHandleLength", expr("1/0"), false),
    ] {
        let mut changed = curve.clone();
        *changed.pointer_mut(path).unwrap() = bad;
        let actual = evaluate(json!({"elements":[changed],"inspectionSelector":target}));
        assert_eq!(!actual.computed_geometry.is_empty(), committed, "{path}");
        assert_eq!(
            actual.inspection_result,
            Some(json!({
                "selector":target,"status":"unavailable","reason":"not-provable"
            }))
        );
    }
    let mut overflow = curve.clone();
    overflow["intermediatePoints"][1]["outgoingHandleLength"] =
        json!({"kind":"expression","expression":"9".repeat(310)});
    let actual = evaluate(json!({"elements":[overflow],"inspectionSelector":target}));
    assert_eq!(actual.computed_geometry.len(), 1);
    assert_eq!(
        actual.inspection_result,
        Some(json!({
            "selector":target,"status":"unavailable","reason":"not-provable"
        }))
    );
    let missing = address("intermediate:unknown:point:x", 9, 2);
    let actual = evaluate(json!({"elements":[curve],"inspectionSelector":missing}));
    assert_eq!(
        actual.inspection_result,
        Some(json!({
            "selector":missing,"status":"unavailable","reason":"not-provable"
        }))
    );
}

#[test]
fn raw_text_selector_checks_closed_shape_and_actual_utf16_parser_interval() {
    use super::inspection::TextRawNumericInspectionSelector;
    use crate::evaluation::numeric_expression::{LegacyNumericObservation, LegacyNumericSelection};
    let request = json!({"ownerKind":"textRawNumeric","mode":"ordinary","elementId":"T","parameterKey":"text",
        "ordinal":3,"raw":" 2　+3 ","sourceRevision":7,"contentSpan":{"start":10,"end":16},
        "rootSpan":{"start":0,"end":4},"targetSpan":{"start":2,"end":3},"targetPath":[]});
    let selector = TextRawNumericInspectionSelector::parse(&request).unwrap();
    assert!(
        matches!(selector.parser_selection(3," 2　+3 ","2　+3"),Some(LegacyNumericSelection::Operator(range)) if range== (4..5))
    );
    assert!(selector.parser_selection(1, " 2　+3 ", "2　+3").is_none());
    assert!(selector.parser_selection(3, " 2　+3 ", "2+3").is_none());
    let result = selector
        .result(
            5.,
            &LegacyNumericObservation {
                value: 5.,
                consumed: 0..6,
            },
        )
        .unwrap();
    assert_eq!(result["selector"], request);
    assert_eq!(
        result["nodes"][0],
        json!({"path":[],"span":{"start":0,"end":4},"value":{"kind":"number","value":5.0}})
    );
    assert!(selector
        .result(
            5.,
            &LegacyNumericObservation {
                value: 5.,
                consumed: 0..2
            }
        )
        .is_none());
    for (key, value) in [
        ("ordinal", json!(20_000)),
        ("targetSpan", json!({"start":2,"end":4})),
        ("raw", json!("8+9")),
        ("rootSpan", json!({"start":0,"end":6})),
        ("contentSpan", json!({"start":10,"end":17})),
        ("ownerKind", json!("drawableLegacyNumeric")),
        ("sourceRevision", json!(-1)),
        ("parameterKey", json!("x")),
        ("targetPath", json!([{"role":"left"}])),
    ] {
        let mut wrong = request.clone();
        wrong[key] = value;
        assert!(
            TextRawNumericInspectionSelector::parse(&wrong).is_none(),
            "{key}"
        );
    }
    let mut extra = request.clone();
    extra["extra"] = json!(true);
    assert!(TextRawNumericInspectionSelector::parse(&extra).is_none());
}
