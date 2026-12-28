//! End-to-end coverage of typed conditional-group expressions and their
//! interaction with generated occurrences through evaluate_document_input.

use super::*;
use serde_json::{json, Value};

fn input(
    elements: Vec<Value>,
    scalar_program: Option<Value>,
    condition_expressions: Option<Value>,
) -> EvaluationInput {
    EvaluationInput {
        inspection_selector: None,
        evaluation_order: None,
        geometry_input_targets: None,
        geometry_collection_nodes: None,
        geometry_value_program: None,
        module_materialization: None,
        elements,
        evaluation_limit_index: None,
        drawing_modifiers: None,
        scalar_expression_payload: None,
        scalar_program,
        binding_versions: None,
        property_bindings: None,
        condition_expressions,
        text_templates: None,
        text_property_bindings: None,
        transformation_recipes: None,
        source_statement_indices: None,
    }
}

fn boolean_literal(value: bool) -> Value {
    json!({ "kind": "booleanLiteral", "span": {"start": 0, "end": 1}, "value": value, "type": {"kind": "boolean"} })
}

fn boolean_reference(binding_id: &str) -> Value {
    json!({ "kind": "reference", "span": {"start": 0, "end": 1}, "nameSpan": {"start": 0, "end": 1}, "name": binding_id, "bindingId": binding_id, "type": {"kind": "boolean"} })
}

fn condition_expression_entry(element_id: &str, expression: Value) -> Value {
    json!({ "elementId": element_id, "expression": expression })
}

fn boolean_statement(binding_id: &str, initializer: Value) -> Value {
    json!({
        "kind": "declare",
        "bindingId": binding_id,
        "scopeId": "root",
        "sourceOrder": 0,
        "declaration": {"bindingKind": "const", "declaredType": {"kind": "boolean"}, "initializer": initializer}
    })
}

fn program(statements: Vec<Value>) -> Value {
    json!({ "statements": statements })
}

fn point(id: &str, x: f64, y: f64) -> Value {
    json!({ "id": id, "name": id, "type": "freePoint", "activity": "visible", "x": x, "y": y })
}

fn line(id: &str, start: &str, end: &str) -> Value {
    json!({
        "id": id, "name": id, "type": "line", "activity": "visible",
        "startPoint": {"mode": "reference", "pointId": start},
        "endPoint": {"mode": "reference", "pointId": end}
    })
}

fn geometry_length_positive_expression(element_id: &str, target_source_order: usize) -> Value {
    json!({
        "kind": "binary",
        "span": {"start": 0, "end": 16},
        "operator": ">",
        "left": {
            "kind": "geometryProperty",
            "span": {"start": 0, "end": 11},
            "elementNameSpan": {"start": 1, "end": 3},
            "propertySpan": {"start": 4, "end": 10},
            "elementName": "ab",
            "elementId": element_id,
            "property": "length",
            "targetSourceOrder": target_source_order,
            "type": {"kind": "number"}
        },
        "right": {"kind": "numberLiteral", "span": {"start": 14, "end": 15}, "value": 0, "type": {"kind": "number"}},
        "type": {"kind": "boolean"}
    })
}

fn conditional_group(id: &str, condition: Value) -> Value {
    json!({
        "id": id, "name": id, "type": "conditionalGroup", "activity": "visible",
        "condition": condition, "expanded": true, "elseExpanded": true
    })
}

fn branch_point(id: &str, parent_id: &str, branch: &str) -> Value {
    json!({
        "id": id, "name": id, "type": "freePoint", "parentGroupId": parent_id,
        "conditionalBranch": branch, "activity": "visible", "x": 0, "y": 0
    })
}

fn for_group(id: &str, count: f64) -> Value {
    json!({
        "id": id, "name": id, "type": "forGroup", "activity": "visible",
        "variableName": "i", "min": 0, "max": count - 1.0, "step": 1.0
    })
}

#[test]
fn boolean_literal_condition_selects_the_then_branch() {
    let result = evaluate_document_input(input(
        vec![
            conditional_group("if", json!(0.0)),
            branch_point("then-point", "if", "then"),
            branch_point("else-point", "if", "else"),
        ],
        Some(program(vec![])),
        Some(json!([condition_expression_entry(
            "if",
            boolean_literal(true)
        )])),
    ));

    assert!(result.errors.is_empty());
    assert!(result
        .computed_geometry
        .iter()
        .any(|geometry| geometry["elementId"] == json!("then-point")));
    assert!(result
        .computed_geometry
        .iter()
        .all(|geometry| geometry["elementId"] != json!("else-point")));
    assert_eq!(result.condition_inactive_element_ids, vec!["else-point"]);
}

#[test]
fn bare_boolean_binding_reference_condition_selects_the_correct_branch() {
    let result = evaluate_document_input(input(
        vec![
            conditional_group("if", json!(0.0)),
            branch_point("then-point", "if", "then"),
            branch_point("else-point", "if", "else"),
        ],
        Some(program(vec![boolean_statement(
            "binding:flag",
            boolean_literal(false),
        )])),
        Some(json!([condition_expression_entry(
            "if",
            boolean_reference("binding:flag")
        )])),
    ));

    assert!(result.errors.is_empty());
    assert!(result
        .computed_geometry
        .iter()
        .any(|geometry| geometry["elementId"] == json!("else-point")));
    assert!(result
        .computed_geometry
        .iter()
        .all(|geometry| geometry["elementId"] != json!("then-point")));
    assert_eq!(result.condition_inactive_element_ids, vec!["then-point"]);
}

#[test]
fn a_poisoned_typed_condition_disables_both_branches() {
    // Referencing a bindingId that does not exist in the scalar program's
    // own statements is exactly the poison path `ScalarBindingResolver`
    // fails closed on - matching the legacy poison test's shape.
    let result = evaluate_document_input(input(
        vec![
            conditional_group("if", json!(0.0)),
            branch_point("then-point", "if", "then"),
            branch_point("else-point", "if", "else"),
        ],
        Some(program(vec![])),
        Some(json!([condition_expression_entry(
            "if",
            boolean_reference("binding:missing")
        )])),
    ));

    assert!(result
        .computed_geometry
        .iter()
        .all(|geometry| geometry["elementId"] != json!("then-point")));
    assert!(result
        .computed_geometry
        .iter()
        .all(|geometry| geometry["elementId"] != json!("else-point")));
    let mut inactive = result.condition_inactive_element_ids.clone();
    inactive.sort();
    assert_eq!(inactive, vec!["else-point", "then-point"]);
}

#[test]
fn a_plain_legacy_numeric_condition_with_no_condition_expressions_is_unaffected() {
    let result = evaluate_document_input(input(
        vec![
            conditional_group("if", json!(1.0)),
            branch_point("then-point", "if", "then"),
            branch_point("else-point", "if", "else"),
        ],
        None,
        None,
    ));

    assert!(result.errors.is_empty());
    assert!(result
        .computed_geometry
        .iter()
        .any(|geometry| geometry["elementId"] == json!("then-point")));
    assert_eq!(result.condition_inactive_element_ids, vec!["else-point"]);
}

#[test]
fn evaluates_a_resolved_geometry_property_condition_against_prior_geometry() {
    let result = evaluate_document_input(input(
        vec![
            point("a", 0.0, 0.0),
            point("b", 10.0, 0.0),
            line("ab", "a", "b"),
            conditional_group("if", json!(0.0)),
            branch_point("then-point", "if", "then"),
            branch_point("else-point", "if", "else"),
        ],
        Some(program(vec![])),
        Some(json!([condition_expression_entry(
            "if",
            geometry_length_positive_expression("ab", 2)
        )])),
    ));

    assert!(result.errors.is_empty());
    assert!(result
        .computed_geometry
        .iter()
        .any(|geometry| geometry["elementId"] == json!("then-point")));
    assert!(result
        .computed_geometry
        .iter()
        .all(|geometry| geometry["elementId"] != json!("else-point")));
}

#[test]
fn generated_visibility_follows_the_authored_drawable_gate_without_affecting_rows() {
    let evaluate = |visible: bool| {
        let mut member = point("mark", 10.0, 20.0);
        member["parentGroupId"] = json!("loop");
        member["visible"] = json!(visible);
        evaluate_document_input(input(vec![for_group("loop", 3.0), member], None, None))
    };
    let shown = evaluate(true);
    let hidden = evaluate(false);
    assert!(shown.errors.is_empty());
    assert!(hidden.errors.is_empty());
    assert_eq!(shown.for_group_generated_rows.len(), 3);
    assert_eq!(hidden.for_group_generated_rows.len(), 3);
    for (ordinal, (visible, invisible)) in shown
        .for_group_generated_rows
        .iter()
        .zip(&hidden.for_group_generated_rows)
        .enumerate()
    {
        let id = &visible.generated_element_id;
        assert_eq!(visible.iteration_index, ordinal);
        assert_eq!(&invisible.generated_element_id, id);
        assert!(shown.effective_visible_element_ids.contains(id));
        assert!(!hidden.effective_visible_element_ids.contains(id));
        let geometry = |result: &EvaluationPayload| {
            result
                .computed_geometry
                .iter()
                .find(|geometry| geometry["elementId"] == json!(id))
                .cloned()
        };
        assert!(geometry(&shown).is_some());
        assert_eq!(geometry(&shown), geometry(&hidden));
    }
}

#[test]
fn a_typed_condition_inside_a_for_group_template_resolves_the_same_branch_on_every_iteration() {
    let line_a = point("a", 0.0, 0.0);
    let line_b = point("b", 10.0, 0.0);
    let base_line = json!({
        "id": "ab", "name": "ab", "type": "line", "activity": "visible",
        "startPoint": {"mode": "reference", "pointId": "a"},
        "endPoint": {"mode": "reference", "pointId": "b"}
    });
    let for_group_el = for_group("loop", 3.0);
    let if_el = json!({
        "id": "if", "name": "if", "type": "conditionalGroup", "parentGroupId": "loop",
        "activity": "visible", "condition": 0.0, "expanded": true, "elseExpanded": true
    });
    let then_line = json!({
        "id": "then-line", "name": "then-line", "type": "copyLine", "parentGroupId": "if",
        "conditionalBranch": "then", "activity": "visible",
        "startPoint": {"mode": "reference", "pointId": "a"},
        "endPoint": {"mode": "reference", "pointId": "b"},
        "scale": 1, "angleDeg": 0, "mirrorX": false, "baseLineIds": ["ab"]
    });
    let else_line = json!({
        "id": "else-line", "name": "else-line", "type": "copyLine", "parentGroupId": "if",
        "conditionalBranch": "else", "activity": "visible",
        "startPoint": {"mode": "reference", "pointId": "a"},
        "endPoint": {"mode": "reference", "pointId": "b"},
        "scale": 1, "angleDeg": 0, "mirrorX": true, "baseLineIds": ["ab"]
    });

    let result = evaluate_document_input(input(
        vec![
            line_a,
            line_b,
            base_line,
            for_group_el,
            if_el,
            then_line,
            else_line,
        ],
        Some(program(vec![boolean_statement(
            "binding:flag",
            boolean_literal(true),
        )])),
        Some(json!([condition_expression_entry(
            "if",
            boolean_reference("binding:flag")
        )])),
    ));

    assert!(result.errors.is_empty());
    let then_rows: Vec<_> = result
        .for_group_generated_rows
        .iter()
        .filter(|row| row.template_element_id == "then-line")
        .collect();
    let else_rows: Vec<_> = result
        .for_group_generated_rows
        .iter()
        .filter(|row| row.template_element_id == "else-line")
        .collect();
    assert_eq!(then_rows.len(), 3);
    assert_eq!(else_rows.len(), 3);
    for row in &then_rows {
        assert!(result
            .computed_geometry
            .iter()
            .any(|geometry| geometry["elementId"] == json!(row.generated_element_id)));
    }
    for row in &else_rows {
        assert!(result
            .computed_geometry
            .iter()
            .all(|geometry| geometry["elementId"] != json!(row.generated_element_id)));
        assert!(result
            .condition_inactive_element_ids
            .contains(&row.generated_element_id));
    }
}

#[test]
fn generated_condition_receipt_revision_distinguishes_replay_from_retained_frame() {
    use super::control_boolean_runtime::ConditionReceipts;
    let mut receipts = ConditionReceipts::default();
    let empty = receipts.revision();
    receipts.record("if@loop:0", Some("then"), json!({"value": true}));
    assert_eq!(
        receipts.branch_since("if@loop:0", empty),
        Some(Some("then"))
    );
    let after_first = receipts.revision();
    receipts.record("if@loop:1", Some("else"), json!({"value": false}));
    assert_eq!(receipts.branch_since("if@loop:0", after_first), None);
    assert_eq!(
        receipts.branch_since("if@loop:1", after_first),
        Some(Some("else"))
    );
    let replay = receipts.revision();
    // Even an identical replay is a fresh receipt, whereas an error is a
    // reached receipt with no branch, not an unobserved/pending condition.
    receipts.record("if@loop:0", Some("then"), json!({"value": true}));
    assert_eq!(
        receipts.branch_since("if@loop:0", replay),
        Some(Some("then"))
    );
    let before_error = receipts.revision();
    receipts.record("if@loop:0", None, json!({"error": true}));
    assert_eq!(receipts.branch_since("if@loop:0", before_error), Some(None));
    assert_eq!(receipts.branch_since("if@loop:1", before_error), None);
    assert_eq!(
        receipts.into_publication(),
        vec![
            json!({"elementId":"if@loop:0","trace":{"error":true}}),
            json!({"elementId":"if@loop:1","trace":{"value":false}}),
        ]
    );
}
