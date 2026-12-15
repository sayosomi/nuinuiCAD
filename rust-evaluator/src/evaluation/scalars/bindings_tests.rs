//! Tests for `bindings.rs`'s `ScalarBindingResolver` - the Task 23 refactor
//! from a one-shot sweep to an on-demand, memoized resolver. Broader
//! whole-document coverage (binding resolution and poison propagation)
//! stays in `scalar_program_integration_tests.rs`; these are focused on the
//! resolver's own new behavior: out-of-order resolution, memoization, and
//! the defense-in-depth cycle guard.

use std::collections::HashMap;

use super::bindings::{
    scalar_evaluation_json, ScalarBindingResolver, ScalarDocumentBindingResolver,
};
use super::program_payload::{ValidatedScalarProgram, ValidatedScalarProgramStatement};
use super::types::{
    ScalarEvaluation, ScalarEvaluationErrorContext, ScalarExpressionResolvedOptionalMemberTarget,
    ScalarSpan, ScalarType, ScalarValue, TypedScalarExpression,
};
use crate::evaluation::scalar_expression_runtime;
use crate::evaluation::types::{EvaluationState, GeometryInputCollectionNode, GeometryInputTarget};

const SPAN: ScalarSpan = ScalarSpan { start: 0, end: 0 };

fn number_literal(value: f64) -> TypedScalarExpression {
    TypedScalarExpression::NumberLiteral {
        span: SPAN,
        value,
        r#type: ScalarType::Number,
    }
}

// Safe mechanism discriminator: the same serial diamond as frozen C1, reduced
// to eight diamonds so Base can expose call-depth growth without overflowing.
#[test]
fn dependency_diamonds_use_bounded_native_resolution_depth() {
    use super::types::ScalarBinaryOperator;
    let binary = |operator, left, right| TypedScalarExpression::Binary {
        span: SPAN,
        operator,
        left: Box::new(left),
        right: Box::new(right),
        r#type: Some(ScalarType::Number),
    };
    let mut statements = vec![declare("root", 0, number_literal(7.0))];
    let mut previous = "root".to_owned();
    for i in 0..8 {
        let left = format!("left{i}");
        let right = format!("right{i}");
        let join = format!("join{i}");
        statements.push(declare(
            &left,
            3 * i + 1,
            binary(
                ScalarBinaryOperator::Add,
                reference(&previous, &previous),
                number_literal(1.0),
            ),
        ));
        statements.push(declare(
            &right,
            3 * i + 2,
            binary(
                ScalarBinaryOperator::Add,
                reference(&previous, &previous),
                number_literal(2.0),
            ),
        ));
        statements.push(declare(
            &join,
            3 * i + 3,
            binary(
                ScalarBinaryOperator::Sub,
                binary(
                    ScalarBinaryOperator::Add,
                    reference(&left, &left),
                    reference(&right, &right),
                ),
                reference(&previous, &previous),
            ),
        ));
        previous = join;
    }
    statements.reverse();
    let program = program(statements);
    let resolver = ScalarBindingResolver::new(&program);
    let result = resolver.resolve(&previous, &empty_state());
    assert_eq!(scalar_evaluation_json(&result)["value"]["value"], 31.0);
    eprintln!(
        "#1474 eight-diamond native resolver depth={}",
        resolver.peak_native_depth.get()
    );
    assert!(
        resolver.peak_native_depth.get() <= 2,
        "binding dependencies must use heap continuations, not native recursion"
    );
    assert_eq!(resolver.finalize(&mut empty_state()).len(), 25);
    assert_eq!(resolver.started_bindings.borrow().len(), 25);
    assert!(resolver
        .started_bindings
        .borrow()
        .values()
        .all(|count| *count == 1));
}

#[test]
fn dependency_chain_and_missing_binding_preserve_results_and_cache_isolation() {
    let mut statements = vec![declare("root", 0, number_literal(13.0))];
    let mut previous = "root".to_owned();
    for i in 0..64 {
        let id = format!("chain{i}");
        statements.push(declare(&id, i + 1, reference(&previous, &previous)));
        previous = id;
    }
    let program = program(statements);
    let resolver = ScalarBindingResolver::new(&program);
    assert_eq!(
        scalar_evaluation_json(&resolver.resolve(&previous, &empty_state()))["value"]["value"],
        13.0
    );
    assert!(resolver.peak_native_depth.get() <= 2);
    assert_eq!(
        scalar_evaluation_json(&resolver.resolve("missing", &empty_state()))["issueCode"],
        "evaluation-binding-unavailable"
    );
    let other = ValidatedScalarProgram {
        statements: vec![declare("root", 0, number_literal(29.0))],
        collection_values: Vec::new(),
    };
    assert_eq!(
        scalar_evaluation_json(&ScalarBindingResolver::new(&other).resolve("root", &empty_state()))
            ["value"]["value"],
        29.0
    );
}

#[test]
fn deferred_dependencies_do_not_activate_inactive_branches() {
    let mut statements = vec![declare("root", 0, number_literal(9.0))];
    let mut previous = "root".to_owned();
    for i in 0..32 {
        let id = format!("selected{i}");
        statements.push(declare(
            &id,
            i + 1,
            TypedScalarExpression::ValueIf {
                span: SPAN,
                condition: Box::new(TypedScalarExpression::BooleanLiteral {
                    span: SPAN,
                    value: true,
                    r#type: ScalarType::Boolean,
                }),
                then_branch: Box::new(reference(&previous, &previous)),
                // A synthetic cycle is deliberately only in the inactive branch.
                else_branch: Box::new(reference(&id, &id)),
                r#type: Some(ScalarType::Number),
            },
        ));
        previous = id;
    }
    let program = program(statements);
    let resolver = ScalarBindingResolver::new(&program);
    assert_eq!(
        scalar_evaluation_json(&resolver.resolve(&previous, &empty_state()))["value"]["value"],
        9.0
    );
    assert!(resolver.peak_native_depth.get() <= 2);
}

fn length_of_a() -> TypedScalarExpression {
    TypedScalarExpression::GeometryProperty {
        span: SPAN,
        element_name_span: SPAN,
        property_span: SPAN,
        element_name: "A".to_owned(),
        element_id: "A".to_owned(),
        collection_value_id: None,
        collection_length: None,
        stage_path: None,
        geometry_value_occurrence: None,
        geometry_value_binder_id: None,
        for_group_template_element_id: None,
        for_group_target_source_order: None,
        for_group_index: None,
        geometry_value_point_key: None,
        geometry_collection_property_argument: None,
        geometry_collection_declared_member_type: None,
        geometry_collection_point_key: None,
        property: "length".to_owned(),
        target_source_order: 0.0,
        r#type: ScalarType::Number,
    }
}

#[test]
fn deferred_transient_geometry_is_retryable_after_state_progress() {
    let program = program(vec![
        declare("length", 0, length_of_a()),
        declare("sink", 1, reference("length", "length")),
    ]);
    let resolver = ScalarBindingResolver::new(&program);
    let mut state = empty_state();
    for _ in 0..2 {
        assert_eq!(
            scalar_evaluation_json(&resolver.resolve("sink", &state))["issueCode"],
            "evaluation-geometry-property-unavailable"
        );
    }
    state.computed_geometry.insert("A".to_owned(), serde_json::json!({ "kind":"line", "start":{"x":0,"y":0}, "end":{"x":17,"y":0}, "length":17 }));
    assert_eq!(
        scalar_evaluation_json(&resolver.resolve("sink", &state))["value"]["value"],
        17.0
    );
    assert_eq!(resolver.started_bindings.borrow()["length"], 3);
    assert_eq!(resolver.started_bindings.borrow()["sink"], 3);
}

#[test]
fn selected_inspection_retries_transient_dependency_and_publishes_only_stable_frame() {
    use super::inspection::{take_test_counts, InspectionSelector};
    let span = ScalarSpan { start: 8, end: 14 };
    let sink = TypedScalarExpression::Reference {
        span,
        name_span: span,
        name: "length".into(),
        binding_id: Some("length".into()),
        r#type: Some(ScalarType::Number),
    };
    let program = program(vec![
        declare("length", 0, length_of_a()),
        declare("sink", 1, sink),
        declare("other", 2, number_literal(41.0)),
    ]);
    let selector = InspectionSelector::parse(&serde_json::json!({
        "mode": "ordinary", "bindingId": "sink", "sourceOrder": 1,
        "rootSpan": {"start": 8, "end": 14}, "targetPath": [], "targetSpan": {"start": 8, "end": 14}
    }))
    .unwrap();
    let _ = take_test_counts();
    let mut state = empty_state();
    let control = ScalarBindingResolver::new(&program);
    let _ = control.resolve("other", &state);
    let _ = control.resolve("sink", &state);
    assert_eq!(take_test_counts(), [0, 0, 0]);

    let resolver = ScalarBindingResolver::new(&program).with_inspection(Some(&selector));
    let _ = resolver.resolve("other", &state);
    assert_eq!(take_test_counts(), [0, 0, 0]);
    for _ in 0..2 {
        let failed = scalar_evaluation_json(&resolver.resolve("sink", &state));
        assert_eq!(
            failed["issueCode"],
            "evaluation-geometry-property-unavailable"
        );
        assert_eq!(
            resolver.inspected_owner(&failed),
            None,
            "transient frame cannot publish"
        );
        assert_eq!(take_test_counts(), [1, 1, 0]);
    }
    state.computed_geometry.insert(
        "A".into(),
        serde_json::json!({
            "kind": "line", "start":{"x":0,"y":0}, "end":{"x":17,"y":0}, "length":17
        }),
    );
    let stable = scalar_evaluation_json(&resolver.resolve("sink", &state));
    assert_eq!(
        resolver.inspected_owner(&stable).unwrap()["nodes"][0]["value"]["value"],
        17.0
    );
    assert_eq!(take_test_counts(), [1, 1, 1]);
    assert_eq!(resolver.started_bindings.borrow()["length"], 3);
    assert_eq!(resolver.started_bindings.borrow()["sink"], 3);
    assert_eq!(resolver.started_bindings.borrow()["other"], 1);
    let _ = resolver.resolve("sink", &state);
    assert_eq!(
        take_test_counts(),
        [0, 0, 0],
        "a stable cache hit does not capture again"
    );
}

fn reference(name: &str, binding_id: &str) -> TypedScalarExpression {
    TypedScalarExpression::Reference {
        span: SPAN,
        name_span: SPAN,
        name: name.to_owned(),
        binding_id: Some(binding_id.to_owned()),
        r#type: Some(ScalarType::Number),
    }
}

fn optional_collection_length(collection_value_id: &str) -> TypedScalarExpression {
    TypedScalarExpression::OptionalMember {
        span: SPAN,
        receiver_span: SPAN,
        operator_span: SPAN,
        member_span: SPAN,
        member: "length".to_owned(),
        target: Some(
            ScalarExpressionResolvedOptionalMemberTarget::CollectionLength {
                collection_value_id: collection_value_id.to_owned(),
                collection_length: None,
                target_source_order: 0.0,
            },
        ),
        r#type: Some(ScalarType::Optional {
            value_type: Box::new(ScalarType::Number),
        }),
    }
}

fn declare(
    binding_id: &str,
    source_order: usize,
    initializer: TypedScalarExpression,
) -> ValidatedScalarProgramStatement {
    ValidatedScalarProgramStatement {
        binding_id: binding_id.to_owned(),
        scope_id: "root".to_owned(),
        source_order,
        declared_type: ScalarType::Number,
        initializer: Ok(initializer),
    }
}

fn program(statements: Vec<ValidatedScalarProgramStatement>) -> ValidatedScalarProgram {
    ValidatedScalarProgram {
        statements,
        collection_values: Vec::new(),
    }
}

#[test]
fn iteration_declarations_are_admitted_by_scope_and_never_cached_in_the_document() {
    let binder_id = "binding:iteration:loop";
    let local = |id, scope, initializer| {
        let mut statement = declare(id, 2, initializer);
        statement.scope_id = String::from(scope);
        statement
    };
    let p = program(vec![
        declare("global", 1, number_literal(99.0)),
        local("local", "for:loop", reference("i", binder_id)),
        // A literal in a different loop would succeed in the document resolver,
        // so refusal cannot be satisfied by merely failing its initializer.
        local("foreign", "for:other", number_literal(500.0)),
    ]);
    let state = empty_state();
    let document = ScalarBindingResolver::new(&p);
    let number = |value| ScalarEvaluation::Ok {
        r#type: ScalarType::Number,
        value: ScalarValue::Number(value),
    };
    let frame = |value| {
        document
            .iteration_declaration_resolver(
                ["for:loop".to_owned()].into_iter().collect(),
                [(binder_id.to_owned(), number(value))]
                    .into_iter()
                    .collect(),
                None,
            )
            .expect("active declaration scope")
    };
    let first = frame(12.0);
    let second = frame(13.0);
    for (resolver, expected) in [(&first, 12.0), (&second, 13.0), (&first, 12.0)] {
        assert!(matches!(
            resolver.resolve_binding("local", &state),
            ScalarEvaluation::Ok { value: ScalarValue::Number(value), .. } if value == expected
        ));
        assert!(matches!(
            resolver.resolve_binding("global", &state),
            ScalarEvaluation::Ok {
                value: ScalarValue::Number(99.0),
                ..
            }
        ));
        assert!(matches!(
            resolver.resolve_binding("foreign", &state),
            ScalarEvaluation::Error { issue_code, .. } if issue_code == "evaluation-binding-unavailable"
        ));
    }
    assert!(matches!(
        document.resolve_binding("local", &state),
        ScalarEvaluation::Error { issue_code, .. } if issue_code == "evaluation-binding-unavailable"
    ));
}

pub(super) fn empty_state() -> EvaluationState {
    EvaluationState {
        effective_style: Default::default(),
        completed_transformation_recipe_indices: std::collections::HashSet::new(),
        completed_transformation_targets: HashMap::new(),
        transformation_dependency_plans: None,
        geometry_input_targets: HashMap::new(),
        geometry_collection_nodes: HashMap::new(),
        geometry_value_binders: HashMap::new(),
        generated_input_values: Default::default(),
        for_group_generated_rows: Vec::new(),
        for_group_expected_occurrence_count_by_template_id: HashMap::new(),
        elements: Vec::new(),
        elements_by_id: HashMap::new(),
        drawing_modifiers: serde_json::json!([]),
        group_states: HashMap::new(),
        computed_geometry: HashMap::new(),
        mirror_copy_previews: HashMap::new(),
        mirror_copy_preview_order: Vec::new(),
        base_transformation_geometry: HashMap::new(),
        transformation_stage_geometry: HashMap::new(),
        computed_geometry_values: HashMap::new(),
        lazy_geometry_value_programs: HashMap::new(),
        computed_geometry_order: Vec::new(),
        pre_mutation_geometry: HashMap::new(),
        geometry_mutation_executions: Vec::new(),
        condition_evaluation_traces: Vec::new(),
        instance_base_geometry: HashMap::new(),
        errors: Vec::new(),
        geometry_value_errors: Vec::new(),
        warnings: Vec::new(),
    }
}

#[test]
fn resolves_bindings_out_of_array_order_and_caches_each_at_most_once() {
    let program = program(vec![
        declare("binding:a", 0, number_literal(10.0)),
        declare("binding:b", 1, reference("a", "binding:a")),
        declare("binding:c", 2, reference("b", "binding:b")),
    ]);
    let state = empty_state();
    let resolver = ScalarBindingResolver::new(&program);

    // Ask for "c" first - it recurses through "b" into "a" on demand.
    let c = resolver.resolve("binding:c", &state);
    match c {
        ScalarEvaluation::Ok { value, .. } => {
            assert_eq!(value, ScalarValue::Number(10.0));
        }
        other => panic!("expected Ok, got {other:?}"),
    }

    // Re-asking for "a" must hit the cache (same value, and importantly
    // this must not panic from a re-entrant RefCell borrow).
    let a = resolver.resolve("binding:a", &state);
    match a {
        ScalarEvaluation::Ok { value, .. } => {
            assert_eq!(value, ScalarValue::Number(10.0));
        }
        other => panic!("expected Ok, got {other:?}"),
    }
}

#[test]
fn scalar_geometry_property_stage_selection_uses_selected_snapshot() {
    let geometry_property =
        |stage_path: Option<Vec<String>>, property: &str| TypedScalarExpression::GeometryProperty {
            span: SPAN,
            element_name_span: SPAN,
            property_span: SPAN,
            element_name: "A".to_owned(),
            element_id: "element:A".to_owned(),
            collection_value_id: None,
            collection_length: None,
            stage_path,
            geometry_value_occurrence: None,
            geometry_value_binder_id: None,
            for_group_template_element_id: None,
            for_group_target_source_order: None,
            for_group_index: None,
            geometry_value_point_key: None,
            geometry_collection_property_argument: None,
            geometry_collection_declared_member_type: None,
            geometry_collection_point_key: None,
            property: property.to_owned(),
            target_source_order: 0.0,
            r#type: ScalarType::Number,
        };
    let program = program(vec![
        declare(
            "binding:base-length",
            1,
            geometry_property(Some(vec!["base".to_owned()]), "length"),
        ),
        declare(
            "binding:named-length",
            2,
            geometry_property(Some(vec!["first".to_owned()]), "length"),
        ),
        declare(
            "binding:explicit-final-length",
            3,
            geometry_property(Some(vec!["final".to_owned()]), "length"),
        ),
        declare(
            "binding:implicit-final-length",
            4,
            geometry_property(None, "length"),
        ),
        declare(
            "binding:base-endpoint-x",
            5,
            geometry_property(Some(vec!["base".to_owned()]), "endPoint.x"),
        ),
        declare(
            "binding:named-endpoint-x",
            6,
            geometry_property(Some(vec!["first".to_owned()]), "endPoint.x"),
        ),
        declare(
            "binding:final-endpoint-x",
            7,
            geometry_property(Some(vec!["final".to_owned()]), "endPoint.x"),
        ),
    ]);
    let resolver = ScalarBindingResolver::new(&program);
    let mut state = empty_state();
    state.base_transformation_geometry.insert(
        "element:A".to_owned(),
        serde_json::json!({
            "kind": "line",
            "start": {"x": 0.0, "y": 0.0},
            "end": {"x": 10.0, "y": 0.0},
            "length": 10.0
        }),
    );
    state.transformation_stage_geometry.insert(
        "element:A\u{0}*\u{0}first".to_owned(),
        serde_json::json!({
            "kind": "line",
            "start": {"x": 5.0, "y": 0.0},
            "end": {"x": 25.0, "y": 0.0},
            "length": 20.0
        }),
    );
    state.computed_geometry.insert(
        "element:A".to_owned(),
        serde_json::json!({
            "kind": "line",
            "start": {"x": 20.0, "y": 0.0},
            "end": {"x": 60.0, "y": 0.0},
            "length": 40.0
        }),
    );

    for (binding_id, expected) in [
        ("binding:base-length", 10.0),
        ("binding:named-length", 20.0),
        ("binding:explicit-final-length", 40.0),
        ("binding:implicit-final-length", 40.0),
        ("binding:base-endpoint-x", 10.0),
        ("binding:named-endpoint-x", 25.0),
        ("binding:final-endpoint-x", 60.0),
    ] {
        assert_eq!(
            resolver.resolve(binding_id, &state),
            ScalarEvaluation::Ok {
                r#type: ScalarType::Number,
                value: ScalarValue::Number(expected),
            },
            "unexpected result for {binding_id}"
        );
    }
}

#[test]
fn geometry_collection_match_selects_optional_some_and_none_arms() {
    let program = program(Vec::new());
    let resolver = ScalarBindingResolver::new(&program);
    let mut state = empty_state();
    let none_scrutinee = optional_collection_length("absent-source");
    let some_scrutinee = optional_collection_length("present-source");
    state.geometry_collection_nodes.insert(
        "absent-source".to_owned(),
        std::sync::Arc::new(GeometryInputCollectionNode::None),
    );
    state.geometry_collection_nodes.insert(
        "present-source".to_owned(),
        std::sync::Arc::new(GeometryInputCollectionNode::Leaf {
            targets: Vec::new(),
        }),
    );
    for (value_id, scrutinee, expected_length) in [
        ("absent-result", none_scrutinee, Some(1.0)),
        ("present-result", some_scrutinee, Some(2.0)),
    ] {
        state.geometry_collection_nodes.insert(
            value_id.to_owned(),
            std::sync::Arc::new(GeometryInputCollectionNode::Match {
                scrutinee: std::sync::Arc::new(scrutinee),
                source_order: 1.0,
                arms: vec![
                    (
                        "none".to_owned(),
                        GeometryInputCollectionNode::Leaf {
                            targets: vec![GeometryInputTarget::Coordinate {
                                anchor: serde_json::json!({"x": 1.0, "y": 1.0}),
                            }],
                        },
                    ),
                    (
                        "some".to_owned(),
                        GeometryInputCollectionNode::Leaf {
                            targets: vec![
                                GeometryInputTarget::Coordinate {
                                    anchor: serde_json::json!({"x": 2.0, "y": 2.0}),
                                },
                                GeometryInputTarget::Coordinate {
                                    anchor: serde_json::json!({"x": 3.0, "y": 3.0}),
                                },
                            ],
                        },
                    ),
                ],
            }),
        );
        assert_eq!(
            scalar_expression_runtime::lookup_geometry_collection_length(
                &state,
                &resolver,
                value_id,
                &mut std::collections::HashSet::new(),
            ),
            expected_length
        );
    }
}

#[test]
fn geometry_collection_optional_match_selects_indexed_some_and_none_members() {
    let program = program(Vec::new());
    let resolver = ScalarBindingResolver::new(&program);
    let mut state = empty_state();
    state.geometry_collection_nodes.insert(
        "absent-source".to_owned(),
        std::sync::Arc::new(GeometryInputCollectionNode::None),
    );
    state.geometry_collection_nodes.insert(
        "present-source".to_owned(),
        std::sync::Arc::new(GeometryInputCollectionNode::Leaf {
            targets: vec![GeometryInputTarget::Coordinate {
                anchor: serde_json::json!({"x": 7.0, "y": 8.0}),
            }],
        }),
    );

    for (value_id, scrutinee, expected_x) in [
        ("absent-result", "absent-source", 1.0),
        ("present-result", "present-source", 7.0),
    ] {
        state.geometry_collection_nodes.insert(
            value_id.to_owned(),
            std::sync::Arc::new(GeometryInputCollectionNode::Match {
                scrutinee: std::sync::Arc::new(optional_collection_length(scrutinee)),
                source_order: 1.0,
                arms: vec![
                    (
                        "none".to_owned(),
                        GeometryInputCollectionNode::Leaf {
                            targets: vec![GeometryInputTarget::Coordinate {
                                anchor: serde_json::json!({"x": 1.0, "y": 2.0}),
                            }],
                        },
                    ),
                    (
                        "some".to_owned(),
                        GeometryInputCollectionNode::Leaf {
                            targets: vec![GeometryInputTarget::Coordinate {
                                anchor: serde_json::json!({"x": 7.0, "y": 8.0}),
                            }],
                        },
                    ),
                ],
            }),
        );

        let target =
            super::super::line_geometry_input::resolve_geometry_collection_iteration_member(
                &mut state,
                &resolver,
                value_id,
                0,
                Some(2.0),
            )
            .expect("optional geometry collection match selects a member");
        match target {
            GeometryInputTarget::Coordinate { anchor } => {
                assert_eq!(anchor["x"], expected_x);
            }
            other => panic!("expected coordinate target, got {other:?}"),
        }
    }
}

#[test]
fn finalize_output_order_matches_program_statements_order_even_when_resolved_out_of_order_first() {
    let program = program(vec![
        declare("binding:a", 0, number_literal(1.0)),
        declare("binding:b", 1, number_literal(2.0)),
        declare("binding:c", 2, number_literal(3.0)),
    ]);
    let mut state = empty_state();
    let resolver = ScalarBindingResolver::new(&program);

    // Force "c" to be cached before finalize ever walks the array.
    resolver.resolve("binding:c", &state);

    let output = resolver.finalize(&mut state);
    let binding_ids: Vec<&str> = output
        .iter()
        .map(|entry| entry["bindingId"].as_str().unwrap())
        .collect();
    assert_eq!(binding_ids, vec!["binding:a", "binding:b", "binding:c"]);
}

#[test]
fn returns_a_cycle_guard_error_instead_of_infinite_recursing_on_a_synthetic_cyclic_program() {
    let program = program(vec![
        declare("binding:a", 0, reference("b", "binding:b")),
        declare("binding:b", 1, reference("a", "binding:a")),
    ]);
    let state = empty_state();
    let resolver = ScalarBindingResolver::new(&program);

    let result = resolver.resolve("binding:a", &state);
    match result {
        ScalarEvaluation::Error { issue_code, .. } => {
            assert_eq!(issue_code, "evaluation-binding-cycle-guard");
        }
        other => panic!("expected a cycle-guard error, got {other:?}"),
    }
}

#[test]
fn scalar_evaluation_json_round_trips_geometry_builtin_target_context() {
    let evaluation = ScalarEvaluation::Error {
        r#type: ScalarType::Number,
        issue_code: "evaluation-geometry-builtin-disabled".to_owned(),
        binding_id: None,
        context: Some(ScalarEvaluationErrorContext::GeometryBuiltinTarget {
            target_element_id: "shoulder".to_owned(),
            point_key: Some("start".to_owned()),
        }),
    };
    let payload = scalar_evaluation_json(&evaluation);
    assert_eq!(payload["context"]["kind"], "geometryBuiltinTarget");
    assert_eq!(payload["context"]["targetElementId"], "shoulder");
    assert_eq!(payload["context"]["pointKey"], "start");
    assert_eq!(
        super::scalar_payload::decode_scalar_evaluation(&payload).unwrap(),
        evaluation
    );
}

#[test]
fn generic_loop_probe_reads_only_the_retired_stable_cache() {
    use super::inspection::{InspectionMode, LoopInspectionSelector};
    use serde_json::json;
    const BINDING: &str = "binding:local";
    const ITERATION: &str = "binding:iteration:loop";
    let span = ScalarSpan { start: 8, end: 14 };
    let initializer = TypedScalarExpression::Reference {
        span,
        name_span: span,
        name: "length".into(),
        binding_id: Some("length".into()),
        r#type: Some(ScalarType::Number),
    };
    let mut selected = declare(BINDING, 2, initializer);
    selected.scope_id = "for:loop".into();
    let mut dependency = declare("length", 1, length_of_a());
    dependency.scope_id = "for:loop".into();
    let program = program(vec![dependency, selected]);
    let document = ScalarBindingResolver::new(&program);
    let selector = LoopInspectionSelector::parse(&json!({
        "kind":"loop-const-name","mode":"ordinary","route":"generic","ownerStatementId":"loop","ownerElementId":"loop",
        "scopeId":"for:loop","iterationBindingId":ITERATION,"bindingId":BINDING,"statementId":"local","sourceOrder":2,
        "rootSpan":{"start":8,"end":14},"targetSpan":{"start":8,"end":14},"targetPath":[]
    })).expect("closed selector");
    for lane in [
        "unreached",
        "transient",
        "fresh-retry",
        "suspended-continuation",
    ] {
        let mut state = empty_state();
        let mut capture = selector
            .generic_loop_capture(InspectionMode::Ordinary)
            .unwrap();
        assert!(capture.begin_root("loop", "loop", ITERATION));
        let probe = capture.begin_iteration(0, 5.0, None).unwrap();
        let resolver = document
            .iteration_declaration_resolver(
                ["for:loop".into()].into_iter().collect(),
                HashMap::new(),
                Some(probe),
            )
            .expect("fresh actual scoped resolver");
        if matches!(lane, "transient" | "fresh-retry") {
            let failed = scalar_evaluation_json(&resolver.resolve_binding(BINDING, &state));
            assert_eq!(
                failed["issueCode"],
                "evaluation-geometry-property-unavailable"
            );
        }
        if matches!(lane, "fresh-retry" | "suspended-continuation") {
            state.computed_geometry.insert(
                "A".into(),
                json!({
                    "kind":"line", "start":{"x":0,"y":0}, "end":{"x":17,"y":0}, "length":17
                }),
            );
            let stable = scalar_evaluation_json(&resolver.resolve_binding(BINDING, &state));
            assert_eq!(stable["value"]["value"], 17.0);
        }
        resolver.retire_iteration_inspection();
        capture.complete_root();
        let proved = capture.result();
        if lane == "suspended-continuation" {
            let proved =
                proved.expect("first producer resumes after reaching its uncached dependency");
            assert_eq!(proved["witness"]["producer"]["starts"], 1);
            assert_eq!(proved["ownerRoot"]["value"], 17.0);
        } else {
            assert!(proved.is_none(), "{lane} must not publish");
        }
    }
}
