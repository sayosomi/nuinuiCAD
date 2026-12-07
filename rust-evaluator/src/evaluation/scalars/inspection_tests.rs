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
