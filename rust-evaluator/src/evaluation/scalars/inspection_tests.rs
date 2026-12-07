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
    assert!(InspectionFrame::new(&selector, &at_limit).is_some());
    assert!(InspectionFrame::new(&selector, &group(at_limit)).is_none());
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
        let mut frame = InspectionFrame::new(&selector, &node).unwrap();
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
