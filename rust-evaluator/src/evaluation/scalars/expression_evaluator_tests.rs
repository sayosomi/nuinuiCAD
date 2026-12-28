//! Tests for `expression_evaluator.rs`/`expression_evaluator_ops.rs`.
//!
//! Reuses `test/fixtures/typed-expressions.json` (Task 16's shared vectors,
//! already partially exercised by `expression_payload_tests.rs`'s
//! decode-only checks) as the primary parity proof, following that file's
//! own `include_str!`/`inject_dummy_spans` pattern rather than exporting new
//! cross-test-module surface for it.

use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::time::Instant;

use serde_json::{json, Value};

use super::expression_evaluator::{evaluate_typed_expression, ScalarEvaluationEnvironment};
use super::expression_payload::{
    validate_typed_expression_payload, MAX_TYPED_EXPRESSION_NODE_COUNT,
};
use super::geometry_builtin_runtime::{GeometryBuiltinRuntimeError, GeometryBuiltinRuntimeTarget};
use super::scalar_payload::decode_scalar_evaluation;
use super::types::{
    BindingId, BuiltinFunctionName, GeometryEndpointKey, GeometryInterfaceType,
    ScalarBinaryOperator, ScalarEvaluation, ScalarEvaluationErrorContext,
    ScalarExpressionResolvedGeometryTarget, ScalarSpan, ScalarType, ScalarUnaryOperator,
    ScalarValue, TypedBuiltinArgument, TypedScalarCallTarget, TypedScalarExpression,
};

// --- shared-vector parity loop --------------------------------------------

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

/// Same dummy-span injection `expression_payload_tests.rs` already does for
/// the same reason (this fixture's `ast` nodes omit `span`/`nameSpan` since
/// no evaluator - TS's or this one's - ever reads them).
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

/// Built from a vector's `bindings`/`tripwireBindingIds`. `lookup_binding`
/// panics on a tripwire id (the short-circuit proof, mirroring TS's own
/// `buildMockEnvironment`) or on any id the vector didn't register.
struct FixtureEnvironment {
    bindings: HashMap<String, ScalarEvaluation>,
    tripwire_ids: HashSet<String>,
}

impl ScalarEvaluationEnvironment for FixtureEnvironment {
    fn lookup_binding(&self, binding_id: &str) -> ScalarEvaluation {
        assert!(
            !self.tripwire_ids.contains(binding_id),
            "must not look up {binding_id} - short-circuit tripwire"
        );
        self.bindings
            .get(binding_id)
            .cloned()
            .unwrap_or_else(|| panic!("vector has no binding registered for {binding_id}"))
    }
}

#[test]
fn evaluates_every_shared_vector_matching_its_expected_result() {
    let vectors = fixture_vectors();
    assert!(!vectors.is_empty(), "expected at least one shared vector");

    for vector in vectors {
        let name = vector["name"].as_str().unwrap_or("<unnamed>").to_owned();

        let mut ast = vector["ast"].clone();
        inject_dummy_spans(&mut ast);
        let node = validate_typed_expression_payload(&ast)
            .unwrap_or_else(|error| panic!("vector \"{name}\" ast failed to decode: {error:?}"));

        let bindings_json = vector["bindings"]
            .as_object()
            .unwrap_or_else(|| panic!("vector \"{name}\" bindings must be an object"));
        let mut bindings = HashMap::new();
        for (binding_id, evaluation_json) in bindings_json {
            let evaluation = decode_scalar_evaluation(evaluation_json).unwrap_or_else(|error| {
                panic!("vector \"{name}\" binding \"{binding_id}\" failed to decode: {error:?}")
            });
            bindings.insert(binding_id.clone(), evaluation);
        }

        let tripwire_ids: HashSet<String> = vector["tripwireBindingIds"]
            .as_array()
            .map(|ids| {
                ids.iter()
                    .filter_map(|id| id.as_str().map(str::to_owned))
                    .collect()
            })
            .unwrap_or_default();

        let expected = decode_scalar_evaluation(&vector["expected"]).unwrap_or_else(|error| {
            panic!("vector \"{name}\" expected failed to decode: {error:?}")
        });

        let environment = FixtureEnvironment {
            bindings,
            tripwire_ids,
        };
        let actual = evaluate_typed_expression(&node, &environment);
        assert_eq!(actual, expected, "vector \"{name}\" mismatch");
    }
}

// --- direct-construction tests (mirroring expressionEvaluator.test.ts) ---

fn span() -> ScalarSpan {
    ScalarSpan { start: 0, end: 0 }
}

fn number_literal(value: f64) -> TypedScalarExpression {
    TypedScalarExpression::NumberLiteral {
        span: span(),
        value,
        r#type: ScalarType::Number,
    }
}

fn boolean_literal(value: bool) -> TypedScalarExpression {
    TypedScalarExpression::BooleanLiteral {
        span: span(),
        value,
        r#type: ScalarType::Boolean,
    }
}

fn none_literal(r#type: ScalarType) -> TypedScalarExpression {
    TypedScalarExpression::NoneLiteral {
        span: span(),
        r#type,
    }
}

fn coalesce(
    left: TypedScalarExpression,
    right: TypedScalarExpression,
    r#type: ScalarType,
) -> TypedScalarExpression {
    TypedScalarExpression::Binary {
        span: span(),
        operator: ScalarBinaryOperator::Coalesce,
        left: Box::new(left),
        right: Box::new(right),
        r#type: Some(r#type),
    }
}

fn value_if(
    condition: bool,
    then_branch: TypedScalarExpression,
    else_branch: TypedScalarExpression,
    r#type: ScalarType,
) -> TypedScalarExpression {
    TypedScalarExpression::ValueIf {
        span: span(),
        condition: Box::new(boolean_literal(condition)),
        then_branch: Box::new(then_branch),
        else_branch: Box::new(else_branch),
        r#type: Some(r#type),
    }
}

fn reference(name: &str, binding_id: &str, r#type: ScalarType) -> TypedScalarExpression {
    TypedScalarExpression::Reference {
        span: span(),
        name_span: span(),
        name: name.to_owned(),
        binding_id: Some(binding_id.to_owned()),
        r#type: Some(r#type),
    }
}

fn builtin_call(
    name: BuiltinFunctionName,
    args: Vec<TypedScalarExpression>,
    r#type: ScalarType,
) -> TypedScalarExpression {
    TypedScalarExpression::Call {
        span: span(),
        name_span: span(),
        name: "source-name-is-not-dispatch".to_owned(),
        target: TypedScalarCallTarget::Builtin(name),
        args: args
            .into_iter()
            .map(|expression| TypedBuiltinArgument::Scalar {
                expression: Box::new(expression),
            })
            .collect(),
        r#type: Some(r#type),
    }
}

fn geometry_argument(
    expected_geometry_type: GeometryInterfaceType,
    statement_id: &str,
    statement_index: usize,
    target_geometry_type: GeometryInterfaceType,
) -> TypedBuiltinArgument {
    TypedBuiltinArgument::GeometryReference {
        expected_geometry_type,
        target: Some(ScalarExpressionResolvedGeometryTarget {
            statement_id: statement_id.to_owned(),
            statement_index: statement_index as f64,
            geometry_type: target_geometry_type,
            point_key: None,
            stage_path: None,
            geometry_value_occurrence: None,
            geometry_value_binder_id: None,
            for_group_template_element_id: None,
            for_group_target_source_order: None,
            for_group_index: None,
            loop_member: None,
        }),
    }
}

fn geometry_endpoint_argument(
    endpoint_key: GeometryEndpointKey,
    statement_id: &str,
    statement_index: usize,
) -> TypedBuiltinArgument {
    TypedBuiltinArgument::GeometryEndpoint {
        endpoint_key,
        target: Some(ScalarExpressionResolvedGeometryTarget {
            statement_id: statement_id.to_owned(),
            statement_index: statement_index as f64,
            geometry_type: GeometryInterfaceType::Path,
            point_key: None,
            stage_path: None,
            geometry_value_occurrence: None,
            geometry_value_binder_id: None,
            for_group_template_element_id: None,
            for_group_target_source_order: None,
            for_group_index: None,
            loop_member: None,
        }),
    }
}

fn geometry_call(
    name: BuiltinFunctionName,
    args: Vec<TypedBuiltinArgument>,
    r#type: ScalarType,
) -> TypedScalarExpression {
    TypedScalarExpression::Call {
        span: span(),
        name_span: span(),
        name: "source-name-is-not-dispatch".to_owned(),
        target: TypedScalarCallTarget::Builtin(name),
        args,
        r#type: Some(r#type),
    }
}

struct PanicEnvironment;

impl ScalarEvaluationEnvironment for PanicEnvironment {
    fn lookup_binding(&self, binding_id: &str) -> ScalarEvaluation {
        panic!("must not look up {binding_id} - short-circuit tripwire");
    }
}

struct CountingEnvironment {
    calls: RefCell<usize>,
}

impl ScalarEvaluationEnvironment for CountingEnvironment {
    fn lookup_binding(&self, _binding_id: &str) -> ScalarEvaluation {
        *self.calls.borrow_mut() += 1;
        ScalarEvaluation::Ok {
            r#type: ScalarType::Number,
            value: ScalarValue::Number(9.0),
        }
    }
}

#[test]
fn coalesce_returns_present_value_without_evaluating_its_rhs() {
    let optional_number = ScalarType::Optional {
        value_type: Box::new(ScalarType::Number),
    };
    let node = coalesce(
        reference("value", "binding:value", optional_number.clone()),
        reference("rhs", "binding:rhs", ScalarType::Number),
        ScalarType::Number,
    );
    struct PresentEnvironment;
    impl ScalarEvaluationEnvironment for PresentEnvironment {
        fn lookup_binding(&self, binding_id: &str) -> ScalarEvaluation {
            assert_eq!(binding_id, "binding:value");
            ScalarEvaluation::Ok {
                r#type: optional_number_type(),
                value: ScalarValue::Number(7.0),
            }
        }
    }
    fn optional_number_type() -> ScalarType {
        ScalarType::Optional {
            value_type: Box::new(ScalarType::Number),
        }
    }

    assert_eq!(
        evaluate_typed_expression(&node, &PresentEnvironment),
        ScalarEvaluation::Ok {
            r#type: ScalarType::Number,
            value: ScalarValue::Number(7.0),
        }
    );
}

#[test]
fn coalesce_evaluates_rhs_only_for_none() {
    let optional_number = ScalarType::Optional {
        value_type: Box::new(ScalarType::Number),
    };
    let node = coalesce(
        none_literal(optional_number),
        reference("rhs", "binding:rhs", ScalarType::Number),
        ScalarType::Number,
    );
    let environment = CountingEnvironment {
        calls: RefCell::new(0),
    };
    assert_eq!(
        evaluate_typed_expression(&node, &environment),
        ScalarEvaluation::Ok {
            r#type: ScalarType::Number,
            value: ScalarValue::Number(9.0),
        }
    );
    assert_eq!(*environment.calls.borrow(), 1);
}

#[test]
fn and_with_a_false_left_never_evaluates_a_right_side_unary_operand() {
    let node = TypedScalarExpression::Binary {
        span: span(),
        operator: ScalarBinaryOperator::And,
        left: Box::new(boolean_literal(false)),
        right: Box::new(TypedScalarExpression::Unary {
            span: span(),
            operator: ScalarUnaryOperator::Not,
            operand: Box::new(reference("x", "binding:x", ScalarType::Boolean)),
            r#type: Some(ScalarType::Boolean),
        }),
        r#type: Some(ScalarType::Boolean),
    };
    let result = evaluate_typed_expression(&node, &PanicEnvironment);
    assert_eq!(
        result,
        ScalarEvaluation::Ok {
            r#type: ScalarType::Boolean,
            value: ScalarValue::Boolean(false),
        }
    );
}

#[test]
fn or_with_a_true_left_never_evaluates_a_right_side_unary_operand() {
    let node = TypedScalarExpression::Binary {
        span: span(),
        operator: ScalarBinaryOperator::Or,
        left: Box::new(boolean_literal(true)),
        right: Box::new(TypedScalarExpression::Unary {
            span: span(),
            operator: ScalarUnaryOperator::Not,
            operand: Box::new(reference("x", "binding:x", ScalarType::Boolean)),
            r#type: Some(ScalarType::Boolean),
        }),
        r#type: Some(ScalarType::Boolean),
    };
    let result = evaluate_typed_expression(&node, &PanicEnvironment);
    assert_eq!(
        result,
        ScalarEvaluation::Ok {
            r#type: ScalarType::Boolean,
            value: ScalarValue::Boolean(true),
        }
    );
}

#[test]
fn value_if_evaluates_only_the_selected_branch() {
    let node = value_if(
        false,
        reference("then", "binding:then", ScalarType::Number),
        number_literal(20.0),
        ScalarType::Number,
    );
    let result = evaluate_typed_expression(&node, &PanicEnvironment);
    assert_eq!(
        result,
        ScalarEvaluation::Ok {
            r#type: ScalarType::Number,
            value: ScalarValue::Number(20.0),
        }
    );
}

struct PoisonedEnvironment;

impl ScalarEvaluationEnvironment for PoisonedEnvironment {
    fn lookup_binding(&self, _binding_id: &str) -> ScalarEvaluation {
        ScalarEvaluation::Error {
            r#type: ScalarType::Number,
            issue_code: "poisoned-binding".to_owned(),
            binding_id: Some("binding:poisoned".to_owned()),
            context: None,
        }
    }
}

#[test]
fn carries_the_original_issue_code_and_binding_id_through_nested_group_unary_binary_reference() {
    let reference_node = reference("poisoned", "binding:poisoned", ScalarType::Number);
    let binary = TypedScalarExpression::Binary {
        span: span(),
        operator: ScalarBinaryOperator::Add,
        left: Box::new(reference_node),
        right: Box::new(number_literal(1.0)),
        r#type: Some(ScalarType::Number),
    };
    let unary = TypedScalarExpression::Unary {
        span: span(),
        operator: ScalarUnaryOperator::Negate,
        operand: Box::new(binary),
        r#type: Some(ScalarType::Number),
    };
    let group = TypedScalarExpression::Group {
        span: span(),
        expression: Box::new(unary),
        r#type: Some(ScalarType::Number),
    };

    let result = evaluate_typed_expression(&group, &PoisonedEnvironment);
    assert_eq!(
        result,
        ScalarEvaluation::Error {
            r#type: ScalarType::Number,
            issue_code: "poisoned-binding".to_owned(),
            binding_id: Some("binding:poisoned".to_owned()),
            context: None,
        }
    );
}

struct FixedEnvironment {
    bindings: HashMap<BindingId, ScalarEvaluation>,
}

impl ScalarEvaluationEnvironment for FixedEnvironment {
    fn lookup_binding(&self, binding_id: &str) -> ScalarEvaluation {
        self.bindings
            .get(binding_id)
            .cloned()
            .unwrap_or_else(|| panic!("no binding registered for {binding_id}"))
    }
}

struct GeometryEnvironment {
    bindings: HashMap<BindingId, ScalarEvaluation>,
    geometry: ScalarEvaluation,
}

struct GeometryBuiltinEnvironment {
    targets: HashMap<String, Result<GeometryBuiltinRuntimeTarget, GeometryBuiltinRuntimeError>>,
    looked_up: RefCell<Vec<String>>,
}

impl ScalarEvaluationEnvironment for GeometryBuiltinEnvironment {
    fn lookup_binding(&self, binding_id: &str) -> ScalarEvaluation {
        panic!("scalar binding lookup must not occur for geometry builtin: {binding_id}");
    }

    fn lookup_geometry_builtin_target(
        &self,
        target: &ScalarExpressionResolvedGeometryTarget,
    ) -> Result<GeometryBuiltinRuntimeTarget, GeometryBuiltinRuntimeError> {
        self.looked_up
            .borrow_mut()
            .push(target.statement_id.clone());
        self.targets
            .get(&target.statement_id)
            .cloned()
            .unwrap_or(Err(GeometryBuiltinRuntimeError::Unavailable))
    }
}

fn runtime_point(id: &str, x: f64, y: f64) -> GeometryBuiltinRuntimeTarget {
    GeometryBuiltinRuntimeTarget::Point(crate::evaluation::types::Point {
        element_id: id.to_owned(),
        name: id.to_owned(),
        x,
        y,
    })
}

fn runtime_line(id: &str, start: (f64, f64), end: (f64, f64)) -> GeometryBuiltinRuntimeTarget {
    GeometryBuiltinRuntimeTarget::Line {
        start: crate::evaluation::types::Point {
            element_id: format!("{id}-start"),
            name: format!("{id}-start"),
            x: start.0,
            y: start.1,
        },
        end: crate::evaluation::types::Point {
            element_id: format!("{id}-end"),
            name: format!("{id}-end"),
            x: end.0,
            y: end.1,
        },
    }
}

fn runtime_path_line(id: &str, start: (f64, f64), end: (f64, f64)) -> GeometryBuiltinRuntimeTarget {
    GeometryBuiltinRuntimeTarget::GeometryValuePath {
        value: json!({
            "kind": "line",
            "elementId": id,
            "name": id,
            "start": { "x": start.0, "y": start.1 },
            "end": { "x": end.0, "y": end.1 },
            "length": (end.0 - start.0).hypot(end.1 - start.1)
        }),
    }
}

impl ScalarEvaluationEnvironment for GeometryEnvironment {
    fn lookup_binding(&self, binding_id: &str) -> ScalarEvaluation {
        self.bindings
            .get(binding_id)
            .cloned()
            .unwrap_or_else(|| panic!("no binding registered for {binding_id}"))
    }

    fn lookup_geometry_property(
        &self,
        _element_id: &str,
        _property: &str,
        _target_source_order: f64,
        _property_type: &ScalarType,
    ) -> ScalarEvaluation {
        self.geometry.clone()
    }
}

struct RecordingEnvironment {
    bindings: HashMap<BindingId, ScalarEvaluation>,
    looked_up: RefCell<Vec<BindingId>>,
}

impl ScalarEvaluationEnvironment for RecordingEnvironment {
    fn lookup_binding(&self, binding_id: &str) -> ScalarEvaluation {
        self.looked_up.borrow_mut().push(binding_id.to_owned());
        self.bindings
            .get(binding_id)
            .cloned()
            .unwrap_or_else(|| panic!("no binding registered for {binding_id}"))
    }
}

#[test]
fn evaluates_number_boolean_nested_reference_and_geometry_builtin_calls() {
    let environment = GeometryEnvironment {
        bindings: HashMap::from([(
            "binding:value".to_owned(),
            ScalarEvaluation::Ok {
                r#type: ScalarType::Number,
                value: ScalarValue::Number(-5.0),
            },
        )]),
        geometry: ScalarEvaluation::Ok {
            r#type: ScalarType::Number,
            value: ScalarValue::Number(12.3),
        },
    };

    let nested = builtin_call(
        BuiltinFunctionName::RoundTo,
        vec![
            builtin_call(
                BuiltinFunctionName::Max,
                vec![
                    builtin_call(
                        BuiltinFunctionName::Abs,
                        vec![reference("value", "binding:value", ScalarType::Number)],
                        ScalarType::Number,
                    ),
                    number_literal(4.0),
                ],
                ScalarType::Number,
            ),
            number_literal(0.5),
        ],
        ScalarType::Number,
    );
    assert_eq!(
        evaluate_typed_expression(&nested, &environment),
        ScalarEvaluation::Ok {
            r#type: ScalarType::Number,
            value: ScalarValue::Number(5.0),
        }
    );

    let geometry_call = builtin_call(
        BuiltinFunctionName::Round,
        vec![
            TypedScalarExpression::GeometryProperty {
                span: span(),
                element_name_span: span(),
                property_span: span(),
                element_name: "line".to_owned(),
                element_id: "element:line".to_owned(),
                collection_value_id: None,
                collection_length: None,
                stage_path: None,
                geometry_value_occurrence: None,
                geometry_value_binder_id: None,
                geometry_carry: false,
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
            },
            number_literal(0.0),
        ],
        ScalarType::Number,
    );
    assert_eq!(
        evaluate_typed_expression(&geometry_call, &environment),
        ScalarEvaluation::Ok {
            r#type: ScalarType::Number,
            value: ScalarValue::Number(12.0),
        }
    );

    let boolean_call = builtin_call(
        BuiltinFunctionName::IsClose,
        vec![
            number_literal(10.24),
            number_literal(10.26),
            number_literal(0.1),
        ],
        ScalarType::Boolean,
    );
    assert_eq!(
        evaluate_typed_expression(&boolean_call, &environment),
        ScalarEvaluation::Ok {
            r#type: ScalarType::Boolean,
            value: ScalarValue::Boolean(true),
        }
    );
}

#[test]
fn evaluates_collection_length_without_geometry_runtime_lookup() {
    let environment = GeometryEnvironment {
        bindings: HashMap::new(),
        geometry: ScalarEvaluation::Error {
            r#type: ScalarType::Number,
            issue_code: "must-not-read-geometry".to_owned(),
            binding_id: None,
            context: None,
        },
    };
    let expression = TypedScalarExpression::GeometryProperty {
        span: span(),
        element_name_span: span(),
        property_span: span(),
        element_name: "items".to_owned(),
        element_id: String::new(),
        collection_value_id: Some("statement:items".to_owned()),
        collection_length: Some(4.0),
        stage_path: None,
        geometry_value_occurrence: None,
        geometry_value_binder_id: None,
        geometry_carry: false,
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
    };
    assert_eq!(
        evaluate_typed_expression(&expression, &environment),
        ScalarEvaluation::Ok {
            r#type: ScalarType::Number,
            value: ScalarValue::Number(4.0),
        }
    );
}

#[test]
fn evaluates_builtin_arguments_left_to_right_and_stops_at_the_first_error() {
    let environment = RecordingEnvironment {
        bindings: HashMap::from([
            (
                "binding:first".to_owned(),
                ScalarEvaluation::Error {
                    r#type: ScalarType::Number,
                    issue_code: "first-argument-error".to_owned(),
                    binding_id: Some("binding:first".to_owned()),
                    context: None,
                },
            ),
            (
                "binding:second".to_owned(),
                ScalarEvaluation::Ok {
                    r#type: ScalarType::Number,
                    value: ScalarValue::Number(20.0),
                },
            ),
        ]),
        looked_up: RefCell::new(Vec::new()),
    };
    let node = builtin_call(
        BuiltinFunctionName::Min,
        vec![
            reference("first", "binding:first", ScalarType::Number),
            reference("second", "binding:second", ScalarType::Number),
        ],
        ScalarType::Number,
    );
    assert_eq!(
        evaluate_typed_expression(&node, &environment),
        ScalarEvaluation::Error {
            r#type: ScalarType::Number,
            issue_code: "first-argument-error".to_owned(),
            binding_id: Some("binding:first".to_owned()),
            context: None,
        }
    );
    assert_eq!(environment.looked_up.into_inner(), vec!["binding:first"]);
}

#[test]
fn maps_builtin_runtime_argument_and_non_finite_errors() {
    let environment = PanicEnvironment;
    let invalid = builtin_call(
        BuiltinFunctionName::Sqrt,
        vec![number_literal(-1.0)],
        ScalarType::Number,
    );
    assert_eq!(
        evaluate_typed_expression(&invalid, &environment),
        ScalarEvaluation::Error {
            r#type: ScalarType::Number,
            issue_code: "evaluation-sqrt-negative-input".to_owned(),
            binding_id: None,
            context: None,
        }
    );

    let non_finite = builtin_call(
        BuiltinFunctionName::RoundTo,
        vec![number_literal(f64::MAX), number_literal(f64::from_bits(1))],
        ScalarType::Number,
    );
    assert_eq!(
        evaluate_typed_expression(&non_finite, &environment),
        ScalarEvaluation::Error {
            r#type: ScalarType::Number,
            issue_code: "evaluation-non-finite-result".to_owned(),
            binding_id: None,
            context: None,
        }
    );
}

#[test]
fn uses_static_type_null_error_for_an_untyped_call() {
    let node = TypedScalarExpression::Call {
        span: span(),
        name_span: span(),
        name: "abs".to_owned(),
        target: TypedScalarCallTarget::Builtin(BuiltinFunctionName::Abs),
        args: vec![TypedBuiltinArgument::Scalar {
            expression: Box::new(number_literal(1.0)),
        }],
        r#type: None,
    };
    assert_eq!(
        evaluate_typed_expression(&node, &PanicEnvironment),
        ScalarEvaluation::Error {
            r#type: ScalarType::Number,
            issue_code: "evaluation-static-type-null".to_owned(),
            binding_id: None,
            context: None,
        }
    );
}

#[test]
fn static_type_null_geometry_call_does_not_lookup_geometry_targets() {
    let node = TypedScalarExpression::Call {
        span: span(),
        name_span: span(),
        name: "distance".to_owned(),
        target: TypedScalarCallTarget::Builtin(BuiltinFunctionName::Distance),
        args: vec![
            TypedBuiltinArgument::GeometryReference {
                expected_geometry_type: GeometryInterfaceType::Point,
                target: None,
            },
            TypedBuiltinArgument::GeometryReference {
                expected_geometry_type: GeometryInterfaceType::Point,
                target: None,
            },
        ],
        r#type: None,
    };
    let environment = GeometryBuiltinEnvironment {
        targets: HashMap::new(),
        looked_up: RefCell::new(Vec::new()),
    };
    let result = evaluate_typed_expression(&node, &environment);
    assert_eq!(
        result,
        ScalarEvaluation::Error {
            r#type: ScalarType::Number,
            issue_code: "evaluation-static-type-null".to_owned(),
            binding_id: None,
            context: None,
        }
    );
    assert!(environment.looked_up.into_inner().is_empty());
}

#[test]
fn geometry_lookup_uses_resolved_statement_id_identity() {
    let node = geometry_call(
        BuiltinFunctionName::Distance,
        vec![
            geometry_argument(
                GeometryInterfaceType::Point,
                "resolved-point-id",
                1,
                GeometryInterfaceType::Point,
            ),
            geometry_argument(
                GeometryInterfaceType::Point,
                "second-point-id",
                2,
                GeometryInterfaceType::Point,
            ),
        ],
        ScalarType::Number,
    );
    let environment = GeometryBuiltinEnvironment {
        targets: HashMap::from([
            (
                "resolved-point-id".to_owned(),
                Ok(runtime_point("first", 0.0, 0.0)),
            ),
            (
                "second-point-id".to_owned(),
                Ok(runtime_point("second", 3.0, 4.0)),
            ),
        ]),
        looked_up: RefCell::new(Vec::new()),
    };
    assert_eq!(
        evaluate_typed_expression(&node, &environment),
        ScalarEvaluation::Ok {
            r#type: ScalarType::Number,
            value: ScalarValue::Number(5.0),
        }
    );
    assert_eq!(
        environment.looked_up.into_inner(),
        vec!["resolved-point-id".to_owned(), "second-point-id".to_owned()]
    );
}

#[test]
fn evaluates_distance_for_normal_same_and_negative_coordinates() {
    let cases = [
        ("first", (0.0, 0.0), "second", (3.0, 4.0), 5.0),
        ("same", (2.0, -3.0), "same", (2.0, -3.0), 0.0),
        ("negative", (-2.0, -3.0), "positive", (4.0, 5.0), 10.0),
    ];

    for (first_id, first, second_id, second, expected) in cases {
        let node = geometry_call(
            BuiltinFunctionName::Distance,
            vec![
                geometry_argument(
                    GeometryInterfaceType::Point,
                    first_id,
                    1,
                    GeometryInterfaceType::Point,
                ),
                geometry_argument(
                    GeometryInterfaceType::Point,
                    second_id,
                    2,
                    GeometryInterfaceType::Point,
                ),
            ],
            ScalarType::Number,
        );
        let environment = GeometryBuiltinEnvironment {
            targets: HashMap::from([
                (
                    first_id.to_owned(),
                    Ok(runtime_point(first_id, first.0, first.1)),
                ),
                (
                    second_id.to_owned(),
                    Ok(runtime_point(second_id, second.0, second.1)),
                ),
            ]),
            looked_up: RefCell::new(Vec::new()),
        };

        assert_eq!(
            evaluate_typed_expression(&node, &environment),
            ScalarEvaluation::Ok {
                r#type: ScalarType::Number,
                value: ScalarValue::Number(expected),
            }
        );
    }
}

#[test]
fn evaluates_angle_in_normalized_degrees() {
    let cases = [
        ("right", (1.0, 0.0), 0.0),
        ("up", (0.0, 1.0), 90.0),
        ("left", (-1.0, 0.0), 180.0),
        ("down", (0.0, -1.0), 270.0),
        ("diagonal", (1.0, 1.0), 45.0),
        ("same", (0.0, 0.0), 0.0),
    ];

    for (target_id, coordinates, expected) in cases {
        let node = geometry_call(
            BuiltinFunctionName::Angle,
            vec![
                geometry_argument(
                    GeometryInterfaceType::Point,
                    "origin",
                    1,
                    GeometryInterfaceType::Point,
                ),
                geometry_argument(
                    GeometryInterfaceType::Point,
                    target_id,
                    2,
                    GeometryInterfaceType::Point,
                ),
            ],
            ScalarType::Number,
        );
        let environment = GeometryBuiltinEnvironment {
            targets: HashMap::from([
                ("origin".to_owned(), Ok(runtime_point("origin", 0.0, 0.0))),
                (
                    target_id.to_owned(),
                    Ok(runtime_point(target_id, coordinates.0, coordinates.1)),
                ),
            ]),
            looked_up: RefCell::new(Vec::new()),
        };

        assert_eq!(
            evaluate_typed_expression(&node, &environment),
            ScalarEvaluation::Ok {
                r#type: ScalarType::Number,
                value: ScalarValue::Number(expected),
            }
        );
    }
}

#[test]
fn evaluates_line_distance_to_the_infinite_line() {
    let cases = [
        (
            "horizontal-point",
            (10.0, 3.0),
            "horizontal-line",
            (0.0, 0.0),
            (1.0, 0.0),
            3.0,
        ),
        (
            "vertical-point",
            (-3.0, 5.0),
            "vertical-line",
            (2.0, 0.0),
            (2.0, 10.0),
            5.0,
        ),
        (
            "diagonal-point",
            (2.0, 0.0),
            "diagonal-line",
            (0.0, 0.0),
            (2.0, 2.0),
            2.0_f64.sqrt(),
        ),
        (
            "on-line-point",
            (7.0, 0.0),
            "on-line",
            (0.0, 0.0),
            (1.0, 0.0),
            0.0,
        ),
    ];

    for (point_id, point, line_id, start, end, expected) in cases {
        let node = geometry_call(
            BuiltinFunctionName::LineDistance,
            vec![
                geometry_argument(
                    GeometryInterfaceType::Point,
                    point_id,
                    1,
                    GeometryInterfaceType::Point,
                ),
                geometry_argument(
                    GeometryInterfaceType::Line,
                    line_id,
                    2,
                    GeometryInterfaceType::Line,
                ),
            ],
            ScalarType::Number,
        );
        let environment = GeometryBuiltinEnvironment {
            targets: HashMap::from([
                (
                    point_id.to_owned(),
                    Ok(runtime_point(point_id, point.0, point.1)),
                ),
                (line_id.to_owned(), Ok(runtime_line(line_id, start, end))),
            ]),
            looked_up: RefCell::new(Vec::new()),
        };

        let ScalarEvaluation::Ok { value, .. } = evaluate_typed_expression(&node, &environment)
        else {
            panic!("lineDistance should evaluate successfully");
        };
        let ScalarValue::Number(actual) = value else {
            panic!("lineDistance should return a number");
        };
        assert!(
            (actual - expected).abs() <= 1e-12,
            "actual={actual}, expected={expected}"
        );
    }
}

#[test]
fn evaluates_line_angle_as_the_directionless_smaller_angle() {
    let cases = [
        (
            "horizontal",
            (0.0, 0.0),
            (10.0, 0.0),
            "parallel",
            (0.0, 5.0),
            (10.0, 5.0),
            0.0,
        ),
        (
            "horizontal",
            (0.0, 0.0),
            (10.0, 0.0),
            "reversed-parallel",
            (10.0, 5.0),
            (0.0, 5.0),
            0.0,
        ),
        (
            "horizontal",
            (0.0, 0.0),
            (10.0, 0.0),
            "vertical",
            (3.0, -2.0),
            (3.0, 8.0),
            90.0,
        ),
        (
            "horizontal",
            (0.0, 0.0),
            (10.0, 0.0),
            "diagonal",
            (100.0, 100.0),
            (101.0, 101.0),
            45.0,
        ),
        (
            "horizontal",
            (0.0, 0.0),
            (10.0, 0.0),
            "direction-135",
            (20.0, 20.0),
            (19.0, 21.0),
            45.0,
        ),
        (
            "reverse-horizontal",
            (10.0, 0.0),
            (0.0, 0.0),
            "diagonal",
            (100.0, 100.0),
            (101.0, 101.0),
            45.0,
        ),
        (
            "horizontal",
            (0.0, 0.0),
            (10.0, 0.0),
            "reverse-diagonal",
            (101.0, 101.0),
            (100.0, 100.0),
            45.0,
        ),
        (
            "diagonal",
            (100.0, 100.0),
            (101.0, 101.0),
            "horizontal",
            (0.0, 0.0),
            (10.0, 0.0),
            45.0,
        ),
    ];

    for (first_id, first_start, first_end, second_id, second_start, second_end, expected) in cases {
        let node = geometry_call(
            BuiltinFunctionName::LineAngle,
            vec![
                geometry_endpoint_argument(GeometryEndpointKey::Start, first_id, 1),
                geometry_endpoint_argument(GeometryEndpointKey::End, second_id, 2),
            ],
            ScalarType::Number,
        );
        let environment = GeometryBuiltinEnvironment {
            targets: HashMap::from([
                (
                    first_id.to_owned(),
                    Ok(runtime_path_line(first_id, first_start, first_end)),
                ),
                (
                    second_id.to_owned(),
                    Ok(runtime_path_line(second_id, second_start, second_end)),
                ),
            ]),
            looked_up: RefCell::new(Vec::new()),
        };

        let ScalarEvaluation::Ok { value, .. } = evaluate_typed_expression(&node, &environment)
        else {
            panic!("lineAngle should evaluate successfully");
        };
        let ScalarValue::Number(actual) = value else {
            panic!("lineAngle should return a number");
        };
        assert!(
            (actual - expected).abs() <= 1e-12,
            "actual={actual}, expected={expected}"
        );
    }
}

#[test]
fn zero_length_endpoint_tangent_has_a_distinct_runtime_failure_for_line_angle() {
    for (first_start, first_end, second_start, second_end) in [
        ((0.0, 0.0), (0.0, 0.0), (0.0, 0.0), (1.0, 0.0)),
        ((0.0, 0.0), (1.0, 0.0), (0.0, 0.0), (0.0, 0.0)),
    ] {
        let node = geometry_call(
            BuiltinFunctionName::LineAngle,
            vec![
                geometry_endpoint_argument(GeometryEndpointKey::Start, "first", 1),
                geometry_endpoint_argument(GeometryEndpointKey::End, "second", 2),
            ],
            ScalarType::Number,
        );
        let environment = GeometryBuiltinEnvironment {
            targets: HashMap::from([
                (
                    "first".to_owned(),
                    Ok(runtime_path_line("first", first_start, first_end)),
                ),
                (
                    "second".to_owned(),
                    Ok(runtime_path_line("second", second_start, second_end)),
                ),
            ]),
            looked_up: RefCell::new(Vec::new()),
        };

        assert_eq!(
            evaluate_typed_expression(&node, &environment),
            ScalarEvaluation::Error {
                r#type: ScalarType::Number,
                issue_code: "evaluation-geometry-endpoint-tangent-unavailable".to_owned(),
                binding_id: None,
                context: None,
            }
        );
    }
}

#[test]
fn maps_geometry_non_finite_result_to_evaluation_non_finite_result() {
    let node = geometry_call(
        BuiltinFunctionName::Distance,
        vec![
            geometry_argument(
                GeometryInterfaceType::Point,
                "minimum",
                1,
                GeometryInterfaceType::Point,
            ),
            geometry_argument(
                GeometryInterfaceType::Point,
                "maximum",
                2,
                GeometryInterfaceType::Point,
            ),
        ],
        ScalarType::Number,
    );
    let environment = GeometryBuiltinEnvironment {
        targets: HashMap::from([
            (
                "minimum".to_owned(),
                Ok(runtime_point("minimum", -f64::MAX, 0.0)),
            ),
            (
                "maximum".to_owned(),
                Ok(runtime_point("maximum", f64::MAX, 0.0)),
            ),
        ]),
        looked_up: RefCell::new(Vec::new()),
    };

    assert_eq!(
        evaluate_typed_expression(&node, &environment),
        ScalarEvaluation::Error {
            r#type: ScalarType::Number,
            issue_code: "evaluation-non-finite-result".to_owned(),
            binding_id: None,
            context: None,
        }
    );
}

#[test]
fn geometry_runtime_kind_mismatch_is_unavailable() {
    let node = geometry_call(
        BuiltinFunctionName::Distance,
        vec![
            geometry_argument(
                GeometryInterfaceType::Point,
                "point-id",
                1,
                GeometryInterfaceType::Point,
            ),
            geometry_argument(
                GeometryInterfaceType::Point,
                "line-id",
                2,
                GeometryInterfaceType::Point,
            ),
        ],
        ScalarType::Number,
    );
    let environment = GeometryBuiltinEnvironment {
        targets: HashMap::from([(
            "point-id".to_owned(),
            Ok(runtime_line("line", (0.0, 0.0), (2.0, 0.0))),
        )]),
        looked_up: RefCell::new(Vec::new()),
    };
    assert_eq!(
        evaluate_typed_expression(&node, &environment),
        ScalarEvaluation::Error {
            r#type: ScalarType::Number,
            issue_code: "evaluation-geometry-builtin-unavailable".to_owned(),
            binding_id: None,
            context: None,
        }
    );
}

#[test]
fn geometry_runtime_disabled_is_distinct_from_unavailable() {
    let disabled_target = ScalarExpressionResolvedGeometryTarget {
        statement_id: "disabled".to_owned(),
        statement_index: 1.0,
        geometry_type: GeometryInterfaceType::Point,
        point_key: None,
        stage_path: None,
        geometry_value_occurrence: None,
        geometry_value_binder_id: None,
        for_group_template_element_id: None,
        for_group_target_source_order: None,
        for_group_index: None,
        loop_member: None,
    };
    let node = geometry_call(
        BuiltinFunctionName::Distance,
        vec![
            geometry_argument(
                GeometryInterfaceType::Point,
                "disabled",
                1,
                GeometryInterfaceType::Point,
            ),
            geometry_argument(
                GeometryInterfaceType::Point,
                "disabled",
                1,
                GeometryInterfaceType::Point,
            ),
        ],
        ScalarType::Number,
    );
    let environment = GeometryBuiltinEnvironment {
        targets: HashMap::from([(
            "disabled".to_owned(),
            Err(GeometryBuiltinRuntimeError::Disabled(Box::new(
                disabled_target.clone(),
            ))),
        )]),
        looked_up: RefCell::new(Vec::new()),
    };
    assert_eq!(
        evaluate_typed_expression(&node, &environment),
        ScalarEvaluation::Error {
            r#type: ScalarType::Number,
            issue_code: "evaluation-geometry-builtin-disabled".to_owned(),
            binding_id: None,
            context: Some(ScalarEvaluationErrorContext::GeometryBuiltinTarget {
                target_element_id: "disabled".to_owned(),
                point_key: None,
            }),
        }
    );
}

#[test]
fn geometry_runtime_disabled_reports_first_failed_target_and_preserves_derived_point_key() {
    let first_target = ScalarExpressionResolvedGeometryTarget {
        statement_id: "first".to_owned(),
        statement_index: 1.0,
        geometry_type: GeometryInterfaceType::Point,
        point_key: None,
        stage_path: None,
        geometry_value_occurrence: None,
        geometry_value_binder_id: None,
        for_group_template_element_id: None,
        for_group_target_source_order: None,
        for_group_index: None,
        loop_member: None,
    };
    let second_target = ScalarExpressionResolvedGeometryTarget {
        statement_id: "second".to_owned(),
        statement_index: 2.0,
        geometry_type: GeometryInterfaceType::Point,
        point_key: Some("start".to_owned()),
        stage_path: None,
        geometry_value_occurrence: None,
        geometry_value_binder_id: None,
        for_group_template_element_id: None,
        for_group_target_source_order: None,
        for_group_index: None,
        loop_member: None,
    };
    let node = geometry_call(
        BuiltinFunctionName::Distance,
        vec![
            TypedBuiltinArgument::GeometryReference {
                expected_geometry_type: GeometryInterfaceType::Point,
                target: Some(first_target.clone()),
            },
            TypedBuiltinArgument::GeometryReference {
                expected_geometry_type: GeometryInterfaceType::Point,
                target: Some(second_target.clone()),
            },
        ],
        ScalarType::Number,
    );
    let environment = GeometryBuiltinEnvironment {
        targets: HashMap::from([
            ("first".to_owned(), Ok(runtime_point("first", 0.0, 0.0))),
            (
                "second".to_owned(),
                Err(GeometryBuiltinRuntimeError::Disabled(Box::new(
                    second_target.clone(),
                ))),
            ),
        ]),
        looked_up: RefCell::new(Vec::new()),
    };
    assert_eq!(
        evaluate_typed_expression(&node, &environment),
        ScalarEvaluation::Error {
            r#type: ScalarType::Number,
            issue_code: "evaluation-geometry-builtin-disabled".to_owned(),
            binding_id: None,
            context: Some(ScalarEvaluationErrorContext::GeometryBuiltinTarget {
                target_element_id: "second".to_owned(),
                point_key: Some("start".to_owned()),
            }),
        }
    );
    assert_eq!(environment.looked_up.into_inner(), vec!["first", "second"]);

    let first_disabled_target = first_target.clone();
    let both_disabled = GeometryBuiltinEnvironment {
        targets: HashMap::from([
            (
                "first".to_owned(),
                Err(GeometryBuiltinRuntimeError::Disabled(Box::new(
                    first_disabled_target,
                ))),
            ),
            (
                "second".to_owned(),
                Err(GeometryBuiltinRuntimeError::Disabled(Box::new(
                    second_target,
                ))),
            ),
        ]),
        looked_up: RefCell::new(Vec::new()),
    };
    let both_result = evaluate_typed_expression(
        &TypedScalarExpression::Call {
            span: span(),
            name_span: span(),
            name: "source-name-is-not-dispatch".to_owned(),
            target: TypedScalarCallTarget::Builtin(BuiltinFunctionName::Distance),
            args: vec![
                TypedBuiltinArgument::GeometryReference {
                    expected_geometry_type: GeometryInterfaceType::Point,
                    target: Some(ScalarExpressionResolvedGeometryTarget {
                        statement_id: "first".to_owned(),
                        statement_index: 1.0,
                        geometry_type: GeometryInterfaceType::Point,
                        point_key: None,
                        stage_path: None,
                        geometry_value_occurrence: None,
                        geometry_value_binder_id: None,
                        for_group_template_element_id: None,
                        for_group_target_source_order: None,
                        for_group_index: None,
                        loop_member: None,
                    }),
                },
                TypedBuiltinArgument::GeometryReference {
                    expected_geometry_type: GeometryInterfaceType::Point,
                    target: Some(ScalarExpressionResolvedGeometryTarget {
                        statement_id: "second".to_owned(),
                        statement_index: 2.0,
                        geometry_type: GeometryInterfaceType::Point,
                        point_key: Some("start".to_owned()),
                        stage_path: None,
                        geometry_value_occurrence: None,
                        geometry_value_binder_id: None,
                        for_group_template_element_id: None,
                        for_group_target_source_order: None,
                        for_group_index: None,
                        loop_member: None,
                    }),
                },
            ],
            r#type: Some(ScalarType::Number),
        },
        &both_disabled,
    );
    assert!(matches!(
        both_result,
        ScalarEvaluation::Error {
            context: Some(ScalarEvaluationErrorContext::GeometryBuiltinTarget {
                target_element_id,
                point_key: None,
            }),
            ..
        } if target_element_id == "first"
    ));
    assert_eq!(both_disabled.looked_up.into_inner(), vec!["first"]);
}

#[test]
fn zero_length_line_is_an_invalid_builtin_argument() {
    let node = geometry_call(
        BuiltinFunctionName::LineDistance,
        vec![
            geometry_argument(
                GeometryInterfaceType::Point,
                "point-id",
                1,
                GeometryInterfaceType::Point,
            ),
            geometry_argument(
                GeometryInterfaceType::Line,
                "line-id",
                2,
                GeometryInterfaceType::Line,
            ),
        ],
        ScalarType::Number,
    );
    let environment = GeometryBuiltinEnvironment {
        targets: HashMap::from([
            ("point-id".to_owned(), Ok(runtime_point("point", 0.0, 0.0))),
            (
                "line-id".to_owned(),
                Ok(runtime_line("line", (0.0, 0.0), (0.0, 0.0))),
            ),
        ]),
        looked_up: RefCell::new(Vec::new()),
    };
    assert_eq!(
        evaluate_typed_expression(&node, &environment),
        ScalarEvaluation::Error {
            r#type: ScalarType::Number,
            issue_code: "evaluation-zero-length-line".to_owned(),
            binding_id: None,
            context: None,
        }
    );
}

#[test]
fn choice_equality_different_value_same_options_is_false() {
    let options = vec!["right".to_owned(), "left".to_owned()];
    let a = ScalarEvaluation::Ok {
        r#type: ScalarType::Choice {
            options: options.clone(),
        },
        value: ScalarValue::Choice {
            value: "right".to_owned(),
            options: options.clone(),
        },
    };
    let b = ScalarEvaluation::Ok {
        r#type: ScalarType::Choice {
            options: options.clone(),
        },
        value: ScalarValue::Choice {
            value: "left".to_owned(),
            options: options.clone(),
        },
    };
    let node = TypedScalarExpression::Binary {
        span: span(),
        operator: ScalarBinaryOperator::Eq,
        left: Box::new(reference(
            "a",
            "binding:a",
            ScalarType::Choice {
                options: options.clone(),
            },
        )),
        right: Box::new(reference(
            "b",
            "binding:b",
            ScalarType::Choice {
                options: options.clone(),
            },
        )),
        r#type: Some(ScalarType::Boolean),
    };
    let environment = FixedEnvironment {
        bindings: HashMap::from([("binding:a".to_owned(), a), ("binding:b".to_owned(), b)]),
    };
    let result = evaluate_typed_expression(&node, &environment);
    assert_eq!(
        result,
        ScalarEvaluation::Ok {
            r#type: ScalarType::Boolean,
            value: ScalarValue::Boolean(false),
        }
    );
}

#[test]
fn compares_multi_byte_and_emoji_strings_by_exact_equality() {
    let node = TypedScalarExpression::Binary {
        span: span(),
        operator: ScalarBinaryOperator::Eq,
        left: Box::new(TypedScalarExpression::StringLiteral {
            span: span(),
            value: "前身頃🧵".to_owned(),
            r#type: ScalarType::String,
        }),
        right: Box::new(TypedScalarExpression::StringLiteral {
            span: span(),
            value: "前身頃🧵".to_owned(),
            r#type: ScalarType::String,
        }),
        r#type: Some(ScalarType::Boolean),
    };
    let result = evaluate_typed_expression(&node, &PanicEnvironment);
    assert_eq!(
        result,
        ScalarEvaluation::Ok {
            r#type: ScalarType::Boolean,
            value: ScalarValue::Boolean(true),
        }
    );
}

#[test]
fn does_not_round_float_arithmetic() {
    let node = TypedScalarExpression::Binary {
        span: span(),
        operator: ScalarBinaryOperator::Add,
        left: Box::new(number_literal(0.1)),
        right: Box::new(number_literal(0.2)),
        r#type: Some(ScalarType::Number),
    };
    let result = evaluate_typed_expression(&node, &PanicEnvironment);
    assert_eq!(
        result,
        ScalarEvaluation::Ok {
            r#type: ScalarType::Number,
            value: ScalarValue::Number(0.1 + 0.2),
        }
    );
}

#[test]
fn reference_as_an_arithmetic_operand_is_checked_and_stops_the_whole_expression() {
    let mismatched = FixedEnvironment {
        bindings: HashMap::from([(
            "binding:x".to_owned(),
            ScalarEvaluation::Ok {
                r#type: ScalarType::String,
                value: ScalarValue::String("not a number".to_owned()),
            },
        )]),
    };
    let node = TypedScalarExpression::Binary {
        span: span(),
        operator: ScalarBinaryOperator::Add,
        left: Box::new(reference("x", "binding:x", ScalarType::Number)),
        right: Box::new(number_literal(1.0)),
        r#type: Some(ScalarType::Number),
    };
    let result = evaluate_typed_expression(&node, &mismatched);
    assert_eq!(
        result,
        ScalarEvaluation::Error {
            r#type: ScalarType::Number,
            issue_code: "evaluation-runtime-value-type-mismatch".to_owned(),
            binding_id: Some("binding:x".to_owned()),
            context: None,
        }
    );
}

#[test]
fn reference_as_an_equality_operand_is_checked() {
    let mismatched = FixedEnvironment {
        bindings: HashMap::from([(
            "binding:x".to_owned(),
            ScalarEvaluation::Ok {
                r#type: ScalarType::String,
                value: ScalarValue::String("not a number".to_owned()),
            },
        )]),
    };
    let node = TypedScalarExpression::Binary {
        span: span(),
        operator: ScalarBinaryOperator::Eq,
        left: Box::new(reference("x", "binding:x", ScalarType::Number)),
        right: Box::new(number_literal(1.0)),
        r#type: Some(ScalarType::Boolean),
    };
    let result = evaluate_typed_expression(&node, &mismatched);
    assert_eq!(
        result,
        ScalarEvaluation::Error {
            r#type: ScalarType::Boolean,
            issue_code: "evaluation-runtime-value-type-mismatch".to_owned(),
            binding_id: Some("binding:x".to_owned()),
            context: None,
        }
    );
}

// --- long flat binary chain: stack safety (Rust-only) ---------------------

struct UnreachableEnvironment;

impl ScalarEvaluationEnvironment for UnreachableEnvironment {
    fn lookup_binding(&self, binding_id: &str) -> ScalarEvaluation {
        panic!("no reference should be reached while evaluating a pure-literal tree: {binding_id}");
    }
}

/// Builds a flat left-deep `+` chain, `depth` levels deep, via a `for` loop
/// (no recursion in the builder either). Total node count is `2 * depth + 1`
/// (one binary + one new leaf per level, plus the root leaf).
fn build_flat_plus_chain(depth: usize) -> TypedScalarExpression {
    let mut node = number_literal(0.0);
    for _ in 0..depth {
        node = TypedScalarExpression::Binary {
            span: span(),
            operator: ScalarBinaryOperator::Add,
            left: Box::new(node),
            right: Box::new(number_literal(1.0)),
            r#type: Some(ScalarType::Number),
        };
    }
    node
}

/// Spawns a worker thread with an explicit 2 MiB stack - the same
/// deliberately conservative choice `expression_payload_tests.rs` already
/// uses for its own analogous decode-time stack-safety proof.
fn run_on_bounded_stack<F: FnOnce() + Send + 'static>(work: F) {
    std::thread::Builder::new()
        .stack_size(2 * 1024 * 1024)
        .spawn(work)
        .expect("failed to spawn bounded-stack worker thread")
        .join()
        .expect("bounded-stack worker thread panicked (would indicate an unsafe implementation)");
}

#[test]
fn evaluates_a_long_flat_binary_chain_without_overflowing_a_bounded_stack() {
    // This is the regression this task exists to prevent: a naive recursive
    // `fn eval(node) { ... eval(node.left) ... }` would overflow this exact
    // stack at this exact depth. Depth is chosen so the total node count
    // stays within Task 17's own MAX_TYPED_EXPRESSION_NODE_COUNT budget -
    // the same budget its own decode-time stack-safety test already proves
    // safe to *decode*; this proves *evaluating* the result is safe too.
    let depth = (MAX_TYPED_EXPRESSION_NODE_COUNT - 1) / 2;
    run_on_bounded_stack(move || {
        let node = build_flat_plus_chain(depth);
        let result = evaluate_typed_expression(&node, &UnreachableEnvironment);
        assert_eq!(
            result,
            ScalarEvaluation::Ok {
                r#type: ScalarType::Number,
                value: ScalarValue::Number(depth as f64),
            }
        );
        // `node` and `result` both drop normally here, at the end of the
        // closure, on this bounded stack - `node`'s custom iterative `Drop`
        // (types.rs) already proves the *tree*'s destruction is safe; this
        // proves *evaluating* it is too.
    });
}

// --- ignored performance baseline -----------------------------------------

const WARM_UP_RUNS: usize = 5;
const TRIALS: usize = 21;

struct TimingStats {
    median_ms: f64,
    p95_ms: f64,
}

fn timing_stats(samples: &mut [f64]) -> TimingStats {
    samples.sort_by(f64::total_cmp);
    TimingStats {
        median_ms: samples[samples.len() / 2],
        p95_ms: samples[(samples.len() * 95).div_ceil(100).saturating_sub(1)],
    }
}

/// Iteratively pairs leaves into a balanced tree (same technique as
/// `src/scalars/expressionEvaluator.test.ts`'s own `buildBalancedSumTree`
/// and `expression_payload_tests.rs`'s `build_balanced_tree`), so this stays
/// linear-in-node-count rather than linear-in-stack-depth.
fn build_balanced_sum_tree(leaf_count: usize) -> TypedScalarExpression {
    let mut level: Vec<TypedScalarExpression> =
        (0..leaf_count).map(|_| number_literal(1.0)).collect();
    while level.len() > 1 {
        let mut next = Vec::with_capacity(level.len().div_ceil(2));
        let mut iter = level.into_iter();
        while let Some(left) = iter.next() {
            match iter.next() {
                Some(right) => next.push(TypedScalarExpression::Binary {
                    span: span(),
                    operator: ScalarBinaryOperator::Add,
                    left: Box::new(left),
                    right: Box::new(right),
                    r#type: Some(ScalarType::Number),
                }),
                None => next.push(left),
            }
        }
        level = next;
    }
    level.into_iter().next().unwrap()
}

fn measure_wall_time(leaf_count: usize) -> (ScalarEvaluation, TimingStats) {
    let node = build_balanced_sum_tree(leaf_count);
    let environment = UnreachableEnvironment;

    let correctness = evaluate_typed_expression(&node, &environment);
    for _ in 0..WARM_UP_RUNS {
        let _ = evaluate_typed_expression(&node, &environment);
    }

    let mut samples = Vec::with_capacity(TRIALS);
    for _ in 0..TRIALS {
        let started = Instant::now();
        let _ = evaluate_typed_expression(&node, &environment);
        samples.push(started.elapsed().as_secs_f64() * 1_000.0);
    }
    (correctness, timing_stats(&mut samples))
}

#[test]
#[ignore]
fn performance_typed_expression_evaluator_baseline() {
    let (small_result, small_stats) = measure_wall_time(250);
    let (large_result, large_stats) = measure_wall_time(1_000);

    assert_eq!(
        small_result,
        ScalarEvaluation::Ok {
            r#type: ScalarType::Number,
            value: ScalarValue::Number(250.0),
        }
    );
    assert_eq!(
        large_result,
        ScalarEvaluation::Ok {
            r#type: ScalarType::Number,
            value: ScalarValue::Number(1_000.0),
        }
    );

    let scaling_ratio = large_stats.median_ms / small_stats.median_ms.max(f64::EPSILON);
    eprintln!(
        "[typedExpressionEvaluator baseline] {}",
        json!({
            "area": "typedExpressionEvaluator",
            "metric": "wallTimeMs",
            "warmUpRuns": WARM_UP_RUNS,
            "trials": TRIALS,
            "small": { "nodeCount": 250, "medianMs": small_stats.median_ms, "p95Ms": small_stats.p95_ms },
            "large": { "nodeCount": 1_000, "medianMs": large_stats.median_ms, "p95Ms": large_stats.p95_ms },
            "scalingRatio": scaling_ratio,
        })
    );
    assert!(small_stats.median_ms.is_finite() && small_stats.p95_ms.is_finite());
    assert!(large_stats.median_ms.is_finite() && large_stats.p95_ms.is_finite());
    assert!(scaling_ratio.is_finite());
}

#[test]
fn mapped_geometry_demand_retains_the_selected_condition_and_dynamic_index() {
    use super::expression_evaluator::ExpressionEvaluation;
    use super::geometry_builtin_runtime::{
        GeometryMaterializationDemand, GeometryMaterializationRequests,
    };
    use crate::evaluation::types::{GeometryInputTarget, GeometryValueOccurrence};
    struct DemandEnvironment {
        reads: RefCell<Vec<String>>,
        ready: std::cell::Cell<bool>,
        requests: GeometryMaterializationRequests,
    }
    impl ScalarEvaluationEnvironment for DemandEnvironment {
        fn lookup_binding(&self, id: &str) -> ScalarEvaluation {
            self.reads.borrow_mut().push(id.to_owned());
            match id {
                "condition" => ScalarEvaluation::Ok {
                    r#type: ScalarType::Boolean,
                    value: ScalarValue::Boolean(true),
                },
                "index" => ScalarEvaluation::Ok {
                    r#type: ScalarType::Number,
                    value: ScalarValue::Number(1.0),
                },
                _ => panic!("dormant binding reached: {id}"),
            }
        }
        fn has_deferred_binding(&self) -> bool {
            self.requests.is_pending()
        }
        fn defer_geometry_materialization(&self, demand: GeometryMaterializationDemand) {
            self.requests.request(demand);
        }
        fn lookup_geometry_builtin_target(
            &self,
            _: &ScalarExpressionResolvedGeometryTarget,
        ) -> Result<GeometryBuiltinRuntimeTarget, GeometryBuiltinRuntimeError> {
            Ok(GeometryBuiltinRuntimeTarget::GeometryValuePoint { x: 0.0, y: 0.0 })
        }
        fn lookup_geometry_collection_endpoint_target(
            &self,
            _: &TypedBuiltinArgument,
            index: f64,
        ) -> Result<GeometryBuiltinRuntimeTarget, GeometryBuiltinRuntimeError> {
            assert_eq!(index, 1.0);
            if self.ready.get() {
                return Ok(GeometryBuiltinRuntimeTarget::GeometryValuePoint { x: 10.0, y: 0.0 });
            }
            Err(GeometryBuiltinRuntimeError::MaterializationDemand(
                GeometryMaterializationDemand {
                    target: std::sync::Arc::new(GeometryInputTarget::GeometryValueMap {
                        occurrence: GeometryValueOccurrence {
                            source_statement_id: "mapped".to_owned(),
                            instance_path: vec![],
                            mapped_member_index: Some(1),
                            runtime_generation: None,
                        },
                        binder_id: "binder".to_owned(),
                        geometry_type: "point".to_owned(),
                        point_key: None,
                        source: Box::new(GeometryInputTarget::Coordinate {
                            anchor: json!({"mode":"coordinate","x":10,"y":0}),
                        }),
                        program: std::sync::Arc::new(
                            crate::evaluation::geometry_value_runtime::decode_geometry_value_node(
                                &json!({"kind":"none"}),
                            )
                            .unwrap(),
                        ),
                        execution_position: 0.0,
                        declared_interface_type: "point".to_owned(),
                    }),
                    source_order: 3.0,
                    captured_bindings: Vec::new(),
                },
            ))
        }
    }
    let selected = geometry_call(
        BuiltinFunctionName::Distance,
        vec![
            TypedBuiltinArgument::GeometryCollectionArgument {
                endpoint_key: None,
                expected_geometry_type: GeometryInterfaceType::Point,
                collection_value_id: "mapped".to_owned(),
                collection_length: Some(2.0),
                target_source_order: 0.0,
                stage_path: None,
                index: Box::new(reference("index", "index", ScalarType::Number)),
            },
            geometry_argument(
                GeometryInterfaceType::Point,
                "origin",
                0,
                GeometryInterfaceType::Point,
            ),
        ],
        ScalarType::Number,
    );
    let expression = TypedScalarExpression::ValueIf {
        span: span(),
        condition: Box::new(reference("condition", "condition", ScalarType::Boolean)),
        then_branch: Box::new(selected),
        else_branch: Box::new(reference("dormant", "dormant", ScalarType::Number)),
        r#type: Some(ScalarType::Number),
    };
    let environment = DemandEnvironment {
        reads: RefCell::new(vec![]),
        ready: std::cell::Cell::new(false),
        requests: Default::default(),
    };
    let mut execution = ExpressionEvaluation::new(&expression);
    assert!(execution.resume(&environment).is_none());
    let demand = environment
        .requests
        .take()
        .expect("selected occurrence demand");
    assert_eq!(demand.occurrence().mapped_member_index, Some(1));
    assert_eq!(demand.source_order, 3.0);
    environment.ready.set(true);
    assert_eq!(
        execution.resume(&environment),
        Some(ScalarEvaluation::Ok {
            r#type: ScalarType::Number,
            value: ScalarValue::Number(10.0)
        })
    );
    assert_eq!(*environment.reads.borrow(), ["condition", "index"]);
    assert!(!environment.requests.is_pending());
}

#[test]
fn optional_match_observes_only_committed_arm_after_binding_suspend() {
    use super::expression_evaluator::ExpressionEvaluation;
    use super::types::TypedScalarValueMatchArm;
    use std::cell::Cell;

    fn optional() -> ScalarType {
        ScalarType::Optional {
            value_type: Box::new(ScalarType::Number),
        }
    }
    fn number(value: f64) -> ScalarEvaluation {
        ScalarEvaluation::Ok {
            r#type: ScalarType::Number,
            value: ScalarValue::Number(value),
        }
    }
    fn add(left: TypedScalarExpression, right: TypedScalarExpression) -> TypedScalarExpression {
        TypedScalarExpression::Binary {
            span: span(),
            operator: ScalarBinaryOperator::Add,
            left: Box::new(left),
            right: Box::new(right),
            r#type: Some(ScalarType::Number),
        }
    }
    fn selected(
        scrutinee: &str,
        binder_id: &str,
        expression: TypedScalarExpression,
    ) -> TypedScalarExpression {
        TypedScalarExpression::ValueMatch {
            span: span(),
            scrutinee: Box::new(reference(scrutinee, scrutinee, optional())),
            arms: vec![
                TypedScalarValueMatchArm {
                    label: "some".into(),
                    label_span: span(),
                    binder: Some("value".into()),
                    binder_span: Some(span()),
                    binder_id: Some(binder_id.into()),
                    binder_type: Some(ScalarType::Number),
                    expression,
                },
                TypedScalarValueMatchArm {
                    label: "none".into(),
                    label_span: span(),
                    binder: None,
                    binder_span: None,
                    binder_id: None,
                    binder_type: None,
                    expression: reference("dormant", "dormant", ScalarType::Number),
                },
            ],
            r#type: Some(ScalarType::Number),
        }
    }
    #[derive(Default)]
    struct Environment {
        pending: Cell<bool>,
        ready: Cell<bool>,
        later_reads: Cell<usize>,
    }
    impl ScalarEvaluationEnvironment for Environment {
        fn lookup_binding(&self, id: &str) -> ScalarEvaluation {
            match id {
                "outer" | "inner" => ScalarEvaluation::Ok {
                    r#type: optional(),
                    value: ScalarValue::Number(if id == "outer" { 7.0 } else { 3.0 }),
                },
                "later" => {
                    self.later_reads.set(self.later_reads.get() + 1);
                    if self.ready.get() {
                        number(5.0)
                    } else {
                        self.pending.set(true);
                        ScalarEvaluation::Error {
                            r#type: ScalarType::Number,
                            issue_code: "deferred".into(),
                            binding_id: Some(id.into()),
                            context: None,
                        }
                    }
                }
                _ => panic!("dormant reference or leaked local binder: {id}"),
            }
        }
        fn has_deferred_binding(&self) -> bool {
            self.pending.get()
        }
    }
    let expression = selected(
        "outer",
        "outer-value",
        add(
            reference("value", "outer-value", ScalarType::Number),
            selected(
                "inner",
                "inner-value",
                add(
                    reference("value", "inner-value", ScalarType::Number),
                    reference("later", "later", ScalarType::Number),
                ),
            ),
        ),
    );
    let environment = Environment::default();
    let mut execution = ExpressionEvaluation::new(&expression);
    let mut observed = Vec::new();
    let mut resume = |observed: &mut Vec<(Option<String>, ScalarEvaluation)>| {
        execution.resume_with_observer(&environment, &mut |node, result| {
            let id = match node {
                TypedScalarExpression::Reference { binding_id, .. } => binding_id.clone(),
                _ => None,
            };
            observed.push((id, result.clone()));
        })
    };
    let optional_result = |value| ScalarEvaluation::Ok {
        r#type: optional(),
        value: ScalarValue::Number(value),
    };
    assert_eq!(resume(&mut observed), None);
    assert!(environment.pending.replace(false));
    assert_eq!(environment.later_reads.get(), 1);
    assert_eq!(observed, [(Some("outer".into()), optional_result(7.0))]);
    environment.ready.set(true);
    assert_eq!(resume(&mut observed), Some(number(15.0)));
    assert_eq!(environment.later_reads.get(), 2);
    assert_eq!(
        observed,
        [
            (Some("outer".into()), optional_result(7.0)),
            (Some("outer-value".into()), number(7.0)),
            (Some("inner".into()), optional_result(3.0)),
            (Some("inner-value".into()), number(3.0)),
            (Some("later".into()), number(5.0)),
            (None, number(8.0)),
            (None, number(8.0)),
            (None, number(15.0)),
            (None, number(15.0)),
        ]
    );
}

#[test]
fn generated_builtin_commits_only_the_original_borrow_after_deferral() {
    use super::expression_evaluator::{ExpressionEvaluation, ExpressionObserver};
    use std::cell::Cell;
    use std::ptr;

    fn observed_number(value: f64) -> ScalarEvaluation {
        ScalarEvaluation::Ok {
            r#type: ScalarType::Number,
            value: ScalarValue::Number(value),
        }
    }

    struct Environment<'node> {
        original_index: &'node TypedScalarExpression,
        original_target: &'node ScalarExpressionResolvedGeometryTarget,
        ready: Cell<bool>,
        pending: Cell<bool>,
        attempts: Cell<usize>,
    }
    impl ScalarEvaluationEnvironment for Environment<'_> {
        fn lookup_binding(&self, _: &str) -> ScalarEvaluation {
            panic!("this fixture must not look up another binding")
        }
        fn has_deferred_binding(&self) -> bool {
            self.pending.get()
        }
        fn lookup_geometry_builtin_target(
            &self,
            target: &ScalarExpressionResolvedGeometryTarget,
        ) -> Result<GeometryBuiltinRuntimeTarget, GeometryBuiltinRuntimeError> {
            assert_eq!(target.statement_id, "anchor");
            Ok(runtime_point("anchor", 0.0, 0.0))
        }
        fn lookup_geometry_builtin_target_observed<'node>(
            &self,
            normalized: &ScalarExpressionResolvedGeometryTarget,
            borrowed: &'node TypedScalarExpression,
            observer: &mut ExpressionObserver<'node, '_>,
        ) -> Result<GeometryBuiltinRuntimeTarget, GeometryBuiltinRuntimeError> {
            self.attempts.set(self.attempts.get() + 1);
            assert!(ptr::eq(self.original_index, borrowed));
            // The surrounding target is a normalized copy; the adapter
            // still receives the compiler's original borrowed scalar.
            assert!(!ptr::eq(self.original_target, normalized));
            if !self.ready.get() {
                observer(borrowed, &observed_number(99.0));
                self.pending.set(true);
                return Err(GeometryBuiltinRuntimeError::Unavailable);
            }
            observer(borrowed, &observed_number(1.0));
            Ok(runtime_point("picked", 20.0, 0.0))
        }
    }

    let mut argument = geometry_argument(
        GeometryInterfaceType::Point,
        "loop-point",
        1,
        GeometryInterfaceType::Point,
    );
    let TypedBuiltinArgument::GeometryReference {
        target: Some(target),
        ..
    } = &mut argument
    else {
        panic!("expected the ordinary geometry carrier")
    };
    target.for_group_template_element_id = Some("loop-point".to_owned());
    target.for_group_target_source_order = Some(1.0);
    target.for_group_index = Some(std::sync::Arc::new(number_literal(1.0)));
    let root = geometry_call(
        BuiltinFunctionName::Distance,
        vec![
            argument,
            geometry_argument(
                GeometryInterfaceType::Point,
                "anchor",
                0,
                GeometryInterfaceType::Point,
            ),
        ],
        ScalarType::Number,
    );
    let TypedScalarExpression::Call { args, .. } = &root else {
        unreachable!()
    };
    let TypedBuiltinArgument::GeometryReference {
        target: Some(target),
        ..
    } = &args[0]
    else {
        unreachable!()
    };
    let index = target.for_group_index.as_deref().unwrap();
    let environment = Environment {
        original_index: index,
        original_target: target,
        ready: Cell::new(false),
        pending: Cell::new(false),
        attempts: Cell::new(0),
    };
    let mut execution = ExpressionEvaluation::new(&root);
    let mut observations = Vec::new();
    let mut resume = |observations: &mut Vec<(bool, ScalarEvaluation)>| {
        execution.resume_with_bounded_nested_observer(
            &environment,
            &mut |node, result| observations.push((ptr::eq(node, index), result.clone())),
            &|| (4, 1024),
        )
    };
    assert!(resume(&mut observations).is_none());
    assert!(observations.is_empty());
    environment.pending.set(false);
    environment.ready.set(true);
    assert_eq!(resume(&mut observations), Some(observed_number(20.0)));
    assert_eq!(
        observations,
        [(true, observed_number(1.0)), (false, observed_number(20.0))]
    );
    assert_eq!(environment.attempts.get(), 2);

    // Repeat the exact borrowed route after the prefix budget is exhausted.
    // A deferred attempt may witness an index, but it cannot publish reach
    // and no nested value is retained after a successful replay either.
    environment.ready.set(false);
    environment.pending.set(false);
    environment.attempts.set(0);
    let mut execution = ExpressionEvaluation::new(&root);
    let mut observed = Vec::new();
    let mut reaches = Vec::new();
    let mut resume = |observed: &mut Vec<(bool, ScalarEvaluation)>,
                      reaches: &mut Vec<(bool, bool)>| {
        execution.resume_with_bounded_loop_index_observer(
            &environment,
            &mut |node, result| observed.push((ptr::eq(node, index), result.clone())),
            &|| (0, 0),
            ptr::from_ref(index) as usize,
            &mut |success, overflow| reaches.push((success, overflow)),
        )
    };
    assert!(resume(&mut observed, &mut reaches).is_none());
    assert!(observed.is_empty());
    assert!(reaches.is_empty());
    environment.pending.set(false);
    environment.ready.set(true);
    assert_eq!(
        resume(&mut observed, &mut reaches),
        Some(observed_number(20.0))
    );
    assert_eq!(observed, [(false, observed_number(20.0))]);
    assert_eq!(reaches, [(true, true)]);
    assert_eq!(environment.attempts.get(), 2);
}

#[test]
fn scoped_collection_selection_reads_outer_once_before_selected_member() {
    struct Env {
        ordinal: f64,
        accesses: RefCell<Vec<String>>,
    }
    impl ScalarEvaluationEnvironment for Env {
        fn lookup_binding(&self, id: &str) -> ScalarEvaluation {
            self.accesses.borrow_mut().push(id.to_owned());
            ScalarEvaluation::Ok {
                r#type: ScalarType::Number,
                value: ScalarValue::Number(if id == "outer" { self.ordinal } else { 1.0 }),
            }
        }
        fn lookup_collection_index(
            &self,
            id: &str,
            index: f64,
            ty: &ScalarType,
            _len: Option<f64>,
            _order: f64,
        ) -> ScalarEvaluation {
            self.accesses.borrow_mut().push(id.to_owned());
            assert_eq!(index, 1.0);
            ScalarEvaluation::Ok {
                r#type: ty.clone(),
                value: ScalarValue::Number(20.0),
            }
        }
    }
    let reference = |name: &str| json!({"kind":"reference","span":{"start":0,"end":0},"nameSpan":{"start":0,"end":0},"name":name,"bindingId":name,"type":{"kind":"number"}});
    let payload = json!({"kind":"collectionIndex","span":{"start":0,"end":0},"nameSpan":{"start":0,"end":0},
        "name":"items.xs","collectionValueId":null,"collectionLength":null,"targetSourceOrder":1,
        "collectionSelection":{"index":reference("outer"),"candidateValueIds":["first","second"]},
        "index":reference("inner"),"type":{"kind":"number"}});
    let expression = validate_typed_expression_payload(&payload).unwrap();
    for ordinal in [1.0, -1.0, 2.0, 0.5] {
        let env = Env {
            ordinal,
            accesses: RefCell::new(Vec::new()),
        };
        let result = evaluate_typed_expression(&expression, &env);
        if ordinal == 1.0 {
            assert!(matches!(
                result,
                ScalarEvaluation::Ok {
                    value: ScalarValue::Number(20.0),
                    ..
                }
            ));
            assert_eq!(*env.accesses.borrow(), vec!["outer", "inner", "second"]);
        } else {
            assert!(
                matches!(result, ScalarEvaluation::Error { issue_code, .. } if issue_code == "evaluation-collection-index-invalid")
            );
            assert_eq!(*env.accesses.borrow(), vec!["outer"]);
        }
    }
    let mut ambiguous = payload.clone();
    ambiguous["collectionValueId"] = json!("direct");
    assert!(validate_typed_expression_payload(&ambiguous).is_err());
    let mut over_budget = payload;
    over_budget["collectionSelection"]["candidateValueIds"] =
        json!(vec!["member"; MAX_TYPED_EXPRESSION_NODE_COUNT]);
    assert!(validate_typed_expression_payload(&over_budget).is_err());
}
