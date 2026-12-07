use super::*;
use serde_json::json;

fn evaluate_text(font_size: f64, angle: Option<serde_json::Value>) -> EvaluationPayload {
    let mut element = json!({
        "id": "text",
        "name": "注記",
        "type": "text",
        "activity": "visible",
        "text": "注記",
        "anchor": null,
        "fontSize": font_size
    });
    if let Some(angle) = angle {
        element["angleDeg"] = angle;
    }
    evaluate_document(EvaluationInput {
        inspection_selector: None,
        evaluation_order: None,
        geometry_input_targets: None,
        geometry_collection_nodes: None,
        geometry_value_program: None,
        module_materialization: None,
        property_bindings: None,
        control_boolean_bindings: None,
        condition_expressions: None,
        text_templates: None,
        text_property_bindings: None,
        transformation_recipes: None,
        source_statement_indices: None,
        elements: vec![element],
        evaluation_limit_index: None,
        drawing_modifiers: None,
        scalar_expression_payload: None,
        scalar_program: None,
        binding_versions: None,
    })
    .expect("text evaluation should reach the production evaluator")
}

#[test]
fn text_evaluation_preserves_positive_font_size() {
    let result = evaluate_text(3.0, None);

    assert!(result.errors.is_empty());
    let geometry = result
        .computed_geometry
        .iter()
        .find(|geometry| geometry["elementId"] == json!("text"))
        .expect("expected computed text geometry");
    assert_eq!(geometry["fontSize"], json!(3.0));
}

#[test]
fn text_evaluation_rejects_zero_font_size() {
    let result = evaluate_text(0.0, None);

    assert!(result.computed_geometry.is_empty());
    assert_eq!(result.errors.len(), 1);
    assert_eq!(result.errors[0].element_id, "text");
    assert_eq!(result.errors[0].missing_dependency_id, "text");
    assert_eq!(
        result.errors[0].message,
        "注記 の文字サイズは0より大きい値で指定してください。"
    );
}

#[test]
fn text_evaluation_rejects_negative_font_size() {
    let result = evaluate_text(-1.0, None);

    assert!(result.computed_geometry.is_empty());
    assert_eq!(result.errors.len(), 1);
    assert_eq!(result.errors[0].element_id, "text");
    assert_eq!(result.errors[0].missing_dependency_id, "text");
    assert_eq!(
        result.errors[0].message,
        "注記 の文字サイズは0より大きい値で指定してください。"
    );
}

#[test]
fn text_evaluation_propagates_optional_label_angle_and_rejects_invalid_input() {
    for (input, expected) in [
        (None, 0.0),
        (Some(json!(0.0)), 0.0),
        (Some(json!(-30.0)), -30.0),
        (Some(json!(360.0)), 360.0),
    ] {
        let result = evaluate_text(4.0, input);
        assert!(result.errors.is_empty());
        assert_eq!(result.computed_geometry[0]["angleDeg"], json!(expected));
    }
    let invalid = evaluate_text(4.0, Some(json!(null)));
    assert!(invalid.computed_geometry.is_empty());
    assert_eq!(invalid.errors.len(), 1);
}
