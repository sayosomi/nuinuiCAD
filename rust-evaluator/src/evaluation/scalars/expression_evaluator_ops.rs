//! Per-operator combination logic for `expression_evaluator.rs`'s iterative
//! work stack: reference trust-boundary evaluation, and the `Finish*`/
//! `ContinueLogical` handlers that combine already-resolved child result(s)
//! popped off `output`. None of these functions recurse into
//! `evaluate_typed_expression` or push an `Eval` for anything they don't
//! already hold a direct child reference to - the traversal itself lives
//! entirely in `expression_evaluator.rs`.
//!
//! Mirrors `src/scalars/expressionEvaluator.ts` field-for-field, including
//! its exact `evaluation-*` issue-code vocabulary.

use super::super::geometry_value_kernels::{line_distance_geometry_kernel, StructuralPoint};
use super::super::numeric_expression::computed_reference_value;
use super::angle_math::atan2_degrees_360;
use super::builtin_function_semantics::{
    evaluate_builtin_function, BuiltinFunctionError, BuiltinFunctionValue,
};
use super::expression_evaluator::{
    evaluate_typed_expression_with_local_binding, EvalWork, ExpressionObserver,
    ScalarEvaluationEnvironment,
};
use super::geometry_builtin_runtime::{
    validate_geometry_builtin_arguments_with_dynamic_targets, GeometryBuiltinRuntimeError,
    GeometryBuiltinRuntimeTarget,
};
use super::scalar_payload::{scalar_type_assignable, scalar_value_matches_type};
use super::types::{
    BindingId, BuiltinFunctionName, ScalarBinaryOperator, ScalarEvaluation,
    ScalarEvaluationErrorContext, ScalarType, ScalarUnaryOperator, ScalarValue,
    TypedBuiltinArgument, TypedScalarCallTarget, TypedScalarExpression,
};

/// Documented placeholder used only when a node's static `type` is `None`.
/// `ScalarEvaluation`'s `type` field is non-nullable, so an honest "no
/// static type" cannot be represented in-band; mirrors
/// `expressionEvaluator.ts`'s `STATIC_TYPE_NULL_PLACEHOLDER` (itself mirrors
/// `expressionTypecheck.ts`'s existing "unknown -> number" default).
/// Consumers must key off `issue_code == "evaluation-static-type-null"`,
/// never off `.r#type`, to detect this case.
fn static_type_null_placeholder() -> ScalarType {
    ScalarType::Number
}

/// Mirrors TS's `staticTypeNullError(bindingId?)`: `binding_id` is passed
/// through verbatim (not always omitted) - a `reference` node whose
/// `bindingId` is set but whose `type` is `None` (a resolved binding with a
/// malformed declared type) still reports that `bindingId` in the error,
/// per `expressionEvaluator.ts:51-54`'s `node.bindingId ?? undefined`. Every
/// other node kind that can fail this way (`unary`/`binary`/`group`/
/// `choiceLiteral`) has no `bindingId` field at all, so callers there always
/// pass `None`.
pub(crate) fn static_type_null_error(binding_id: Option<BindingId>) -> ScalarEvaluation {
    ScalarEvaluation::Error {
        r#type: static_type_null_placeholder(),
        issue_code: "evaluation-static-type-null".to_owned(),
        binding_id,
        context: None,
    }
}

/// Re-stamps an already-produced error to `r#type`, keeping `issue_code`/
/// `binding_id` verbatim. Only valid to call when `source` is
/// `ScalarEvaluation::Error` - mirrors TS's `propagateError`, which is typed
/// to only accept the error variant.
fn propagate_error(r#type: ScalarType, source: ScalarEvaluation) -> ScalarEvaluation {
    match source {
        ScalarEvaluation::Error {
            issue_code,
            binding_id,
            context,
            ..
        } => ScalarEvaluation::Error {
            r#type,
            issue_code,
            binding_id,
            context,
        },
        ScalarEvaluation::Ok { .. } => {
            unreachable!("propagate_error must only be called with an error result")
        }
    }
}

/// By the time a value reaches here it has already passed either the
/// reference trust-boundary check (`evaluate_reference`) or is a literal/
/// computed value that is self-consistent with its own static type by
/// construction (guaranteed by Task 15's typecheck, mirrored by Task 17's
/// payload validation). A mismatch here would be an invariant violation in
/// this module, not an expected runtime failure - mirrors
/// `expressionEvaluator.ts`'s own documented rationale for its analogous
/// `numberValueOf`/`booleanValueOf` helpers.
fn number_value_of(value: &ScalarValue) -> Option<f64> {
    match value {
        ScalarValue::Number(number) => Some(*number),
        _ => None,
    }
}

fn boolean_value_of(value: &ScalarValue) -> Option<bool> {
    match value {
        ScalarValue::Boolean(boolean) => Some(*boolean),
        _ => None,
    }
}

pub(super) fn runtime_value_type_mismatch(r#type: ScalarType) -> ScalarEvaluation {
    ScalarEvaluation::Error {
        r#type,
        issue_code: "evaluation-runtime-value-type-mismatch".to_owned(),
        binding_id: None,
        context: None,
    }
}

fn finite_number_result(r#type: ScalarType, value: f64) -> ScalarEvaluation {
    if value.is_finite() {
        ScalarEvaluation::Ok {
            r#type,
            value: ScalarValue::Number(value),
        }
    } else {
        ScalarEvaluation::Error {
            r#type,
            issue_code: "evaluation-non-finite-result".to_owned(),
            binding_id: None,
            context: None,
        }
    }
}

fn finish_builtin_call(
    target: TypedScalarCallTarget,
    r#type: ScalarType,
    values: &[f64],
) -> ScalarEvaluation {
    let TypedScalarCallTarget::Builtin(name) = target;
    match evaluate_builtin_function(name, values) {
        super::builtin_function_semantics::BuiltinFunctionEvaluation::Ok(
            BuiltinFunctionValue::Number(value),
        ) => finite_number_result(r#type, value),
        super::builtin_function_semantics::BuiltinFunctionEvaluation::Ok(
            BuiltinFunctionValue::Boolean(value),
        ) => ScalarEvaluation::Ok {
            r#type,
            value: ScalarValue::Boolean(value),
        },
        super::builtin_function_semantics::BuiltinFunctionEvaluation::Error(error) => {
            let issue_code = match error {
                BuiltinFunctionError::InvalidArgument => "evaluation-invalid-builtin-argument",
                BuiltinFunctionError::SqrtNegativeInput => "evaluation-sqrt-negative-input",
                BuiltinFunctionError::RoundToNonPositiveStep => {
                    "evaluation-round-to-non-positive-step"
                }
                BuiltinFunctionError::IsCloseNegativeTolerance => {
                    "evaluation-is-close-negative-tolerance"
                }
                BuiltinFunctionError::TanOddMultipleOf90 => "evaluation-tan-odd-multiple-of-90",
                BuiltinFunctionError::AsinOutOfRange => "evaluation-asin-out-of-range",
                BuiltinFunctionError::AcosOutOfRange => "evaluation-acos-out-of-range",
                BuiltinFunctionError::NonFiniteResult => "evaluation-non-finite-result",
            };
            ScalarEvaluation::Error {
                r#type,
                issue_code: issue_code.to_owned(),
                binding_id: None,
                context: None,
            }
        }
    }
}

/// Evaluates call arguments one at a time from left to right. A continuation
/// is re-pushed only after the current argument succeeds, so an argument
/// error prevents every later argument from being evaluated. The explicit
/// `string` builtin consumes its validated choice value here before the
/// numeric-only builtin semantics path.
pub(crate) fn continue_builtin_call<'a>(
    target: TypedScalarCallTarget,
    r#type: ScalarType,
    args: &'a [TypedBuiltinArgument],
    next_index: usize,
    mut values: Vec<f64>,
    work: &mut Vec<EvalWork<'a>>,
    output: &mut Vec<ScalarEvaluation>,
) {
    if next_index >= args.len() {
        output.push(finish_builtin_call(target, r#type, &values));
        return;
    }

    let argument = output
        .pop()
        .expect("builtin argument must already be resolved before its continuation");
    let ScalarEvaluation::Ok { value, .. } = &argument else {
        output.push(propagate_error(r#type, argument));
        return;
    };

    if matches!(
        target,
        TypedScalarCallTarget::Builtin(BuiltinFunctionName::String)
    ) {
        if args.len() != 1 || next_index != 0 {
            output.push(ScalarEvaluation::Error {
                r#type,
                issue_code: "evaluation-invalid-builtin-argument".to_owned(),
                binding_id: None,
                context: None,
            });
            return;
        }
        output.push(match value {
            ScalarValue::Choice { value, .. } => ScalarEvaluation::Ok {
                r#type,
                value: ScalarValue::String(value.clone()),
            },
            _ => runtime_value_type_mismatch(r#type),
        });
        return;
    }

    let Some(number) = number_value_of(value) else {
        output.push(runtime_value_type_mismatch(r#type));
        return;
    };
    values.push(number);

    let next_index = next_index + 1;
    if next_index < args.len() {
        let TypedBuiltinArgument::Scalar { expression } = &args[next_index] else {
            output.push(ScalarEvaluation::Error {
                r#type,
                issue_code: "evaluation-invalid-builtin-argument".to_owned(),
                binding_id: None,
                context: None,
            });
            return;
        };
        work.push(EvalWork::ContinueBuiltinCall {
            target,
            r#type,
            args,
            next_index,
            values,
        });
        work.push(EvalWork::Eval(expression));
    } else {
        output.push(finish_builtin_call(target, r#type, &values));
    }
}

pub(crate) fn evaluate_geometry_builtin_call<'node>(
    name: BuiltinFunctionName,
    r#type: ScalarType,
    arguments: &'node [TypedBuiltinArgument],
    dynamic_endpoint_targets: &[Option<GeometryBuiltinRuntimeTarget>],
    environment: &(impl ScalarEvaluationEnvironment + ?Sized),
    mut observer: Option<&mut super::expression_evaluator::ExpressionObserver<'node, '_>>,
) -> ScalarEvaluation {
    match validate_geometry_builtin_arguments_with_dynamic_targets(
        name,
        arguments,
        dynamic_endpoint_targets,
        |target, authored| {
            if let (Some(index), Some(observer)) =
                (authored.for_group_index.as_deref(), observer.as_deref_mut())
            {
                environment.lookup_geometry_builtin_target_observed(target, index, observer)
            } else {
                environment.lookup_geometry_builtin_target(target)
            }
        },
    ) {
        Ok(runtime_targets) => {
            if name == BuiltinFunctionName::LineAngle {
                let endpoint_key = |argument: &TypedBuiltinArgument| match argument {
                    TypedBuiltinArgument::GeometryEndpoint { endpoint_key, .. } => {
                        Some(*endpoint_key)
                    }
                    TypedBuiltinArgument::GeometryCollectionArgument { endpoint_key, .. } => {
                        *endpoint_key
                    }
                    _ => None,
                };
                let [Some(first_key), Some(second_key)] = arguments
                    .first()
                    .and_then(endpoint_key)
                    .zip(arguments.get(1).and_then(endpoint_key))
                    .map(|(first, second)| [Some(first), Some(second)])
                    .unwrap_or([None, None])
                else {
                    return ScalarEvaluation::Error {
                        r#type,
                        issue_code: "evaluation-invalid-builtin-argument".to_owned(),
                        binding_id: None,
                        context: None,
                    };
                };
                let [GeometryBuiltinRuntimeTarget::GeometryValuePath {
                    value: first_geometry,
                }, GeometryBuiltinRuntimeTarget::GeometryValuePath {
                    value: second_geometry,
                }] = runtime_targets.as_slice()
                else {
                    return ScalarEvaluation::Error {
                        r#type,
                        issue_code: "evaluation-geometry-builtin-unavailable".to_owned(),
                        binding_id: None,
                        context: None,
                    };
                };
                let first_angle =
                    computed_reference_value(first_geometry, first_key.property_name());
                let second_angle =
                    computed_reference_value(second_geometry, second_key.property_name());
                let (Some(first_angle), Some(second_angle)) = (first_angle, second_angle) else {
                    return ScalarEvaluation::Error {
                        r#type,
                        issue_code: "evaluation-geometry-endpoint-tangent-unavailable".to_owned(),
                        binding_id: None,
                        context: None,
                    };
                };
                if !first_angle.is_finite() || !second_angle.is_finite() {
                    return ScalarEvaluation::Error {
                        r#type,
                        issue_code: "evaluation-geometry-endpoint-tangent-unavailable".to_owned(),
                        binding_id: None,
                        context: None,
                    };
                }
                let delta = (first_angle - second_angle).abs().rem_euclid(180.0);
                return finite_number_result(r#type, delta.min(180.0 - delta));
            }
            if name == BuiltinFunctionName::PathDistance {
                if let [path, first, second] = runtime_targets.as_slice() {
                    if let Some(((x1, y1), (x2, y2))) = point_xy(first).zip(point_xy(second)) {
                        let path =
                            super::geometry_builtin_runtime::geometry_builtin_runtime_target_value(
                                path,
                            );
                        return match crate::evaluation::extract_path_interval::path_distance(
                            &path,
                            crate::evaluation::bezier_math::Point { x: x1, y: y1 },
                            crate::evaluation::bezier_math::Point { x: x2, y: y2 },
                        ) {
                            Ok(value) => finite_number_result(r#type, value),
                            Err(error) => ScalarEvaluation::Error {
                                r#type,
                                issue_code: format!(
                                    "evaluation-path-distance-{}{}",
                                    error.code,
                                    error.boundary.map(|b| format!("-{b}")).unwrap_or_default()
                                ),
                                binding_id: None,
                                context: None,
                            },
                        };
                    }
                }
            }
            if name == BuiltinFunctionName::TangentAngle {
                if let [path, point] = runtime_targets.as_slice() {
                    if let Some((x, y)) = point_xy(point) {
                        let path =
                            super::geometry_builtin_runtime::geometry_builtin_runtime_target_value(
                                path,
                            );
                        return match crate::evaluation::extract_path_interval::tangent_angle(
                            &path,
                            crate::evaluation::bezier_math::Point { x, y },
                        ) {
                            Ok(value) => finite_number_result(r#type, value),
                            Err(error) => ScalarEvaluation::Error {
                                r#type,
                                issue_code: format!("evaluation-tangent-angle-{}", error.code),
                                binding_id: None,
                                context: None,
                            },
                        };
                    }
                }
            }
            let result = match (name, runtime_targets.as_slice()) {
                (BuiltinFunctionName::Distance, [first, second]) => point_xy(first)
                    .zip(point_xy(second))
                    .map(|((first_x, first_y), (second_x, second_y))| {
                        (second_x - first_x).hypot(second_y - first_y)
                    }),
                (BuiltinFunctionName::Angle, [first, second]) => point_xy(first)
                    .zip(point_xy(second))
                    .map(|((first_x, first_y), (second_x, second_y))| {
                        atan2_degrees_360(second_y - first_y, second_x - first_x)
                    }),
                (BuiltinFunctionName::LineDistance, [point, line]) => {
                    point_xy(point).zip(line_xy(line)).and_then(
                        |((point_x, point_y), ((start_x, start_y), (end_x, end_y)))| {
                            line_distance_geometry_kernel(
                                StructuralPoint {
                                    x: point_x,
                                    y: point_y,
                                },
                                StructuralPoint {
                                    x: start_x,
                                    y: start_y,
                                },
                                StructuralPoint { x: end_x, y: end_y },
                            )
                        },
                    )
                }
                _ => None,
            };
            result.map_or_else(
                || ScalarEvaluation::Error {
                    r#type: r#type.clone(),
                    issue_code: "evaluation-geometry-builtin-unavailable".to_owned(),
                    binding_id: None,
                    context: None,
                },
                |value| finite_number_result(r#type.clone(), value),
            )
        }
        Err(GeometryBuiltinRuntimeError::MaterializationDemand(demand)) => {
            environment.defer_geometry_materialization(demand);
            ScalarEvaluation::Error {
                r#type,
                issue_code: "evaluation-geometry-builtin-unavailable".to_owned(),
                binding_id: None,
                context: None,
            }
        }
        Err(GeometryBuiltinRuntimeError::Unavailable) => ScalarEvaluation::Error {
            r#type,
            issue_code: "evaluation-geometry-builtin-unavailable".to_owned(),
            binding_id: None,
            context: None,
        },
        Err(GeometryBuiltinRuntimeError::InvalidArgument) => ScalarEvaluation::Error {
            r#type,
            issue_code: "evaluation-invalid-builtin-argument".to_owned(),
            binding_id: None,
            context: None,
        },
        Err(GeometryBuiltinRuntimeError::CollectionIndexInvalid) => ScalarEvaluation::Error {
            r#type,
            issue_code: "evaluation-collection-index-invalid".to_owned(),
            binding_id: None,
            context: None,
        },
        Err(GeometryBuiltinRuntimeError::CollectionIndexUnavailable) => ScalarEvaluation::Error {
            r#type,
            issue_code: "evaluation-collection-index-unavailable".to_owned(),
            binding_id: None,
            context: None,
        },
        Err(GeometryBuiltinRuntimeError::EvaluationIssue(issue_code)) => ScalarEvaluation::Error {
            r#type,
            issue_code,
            binding_id: None,
            context: None,
        },
        Err(GeometryBuiltinRuntimeError::Disabled(target)) => ScalarEvaluation::Error {
            r#type,
            issue_code: "evaluation-geometry-builtin-disabled".to_owned(),
            binding_id: None,
            context: Some(ScalarEvaluationErrorContext::GeometryBuiltinTarget {
                target_element_id: target.statement_id,
                point_key: target.point_key,
            }),
        },
        Err(GeometryBuiltinRuntimeError::ZeroLengthLine) => ScalarEvaluation::Error {
            r#type,
            issue_code: "evaluation-zero-length-line".to_owned(),
            binding_id: None,
            context: None,
        },
    }
}

fn point_xy(target: &GeometryBuiltinRuntimeTarget) -> Option<(f64, f64)> {
    match target {
        GeometryBuiltinRuntimeTarget::Point(point) => Some((point.x, point.y)),
        GeometryBuiltinRuntimeTarget::GeometryValuePoint { x, y } => Some((*x, *y)),
        _ => None,
    }
}

fn line_xy(target: &GeometryBuiltinRuntimeTarget) -> Option<((f64, f64), (f64, f64))> {
    match target {
        GeometryBuiltinRuntimeTarget::Line { start, end } => {
            Some(((start.x, start.y), (end.x, end.y)))
        }
        GeometryBuiltinRuntimeTarget::GeometryValueLine { start, end } => Some((*start, *end)),
        _ => None,
    }
}

/// The one real trust boundary in this module: a reference's value crosses
/// from the caller-supplied environment. Validated unconditionally here -
/// not deferred to whichever parent happens to consume it - so a bare
/// top-level reference, a reference under a no-op `group`, an operand of
/// unary/binary, and an equality operand are all covered by the same check.
/// Mirrors `expressionEvaluator.ts`'s `evaluateReference` exactly, including
/// forwarding the environment's own error **unmodified** (not re-stamped to
/// this reference's declared type) - only the mismatch case below
/// constructs a new error.
pub(crate) fn evaluate_reference(
    node_type: &Option<ScalarType>,
    binding_id: &Option<BindingId>,
    environment: &(impl ScalarEvaluationEnvironment + ?Sized),
) -> ScalarEvaluation {
    let (Some(declared_type), Some(id)) = (node_type, binding_id) else {
        return static_type_null_error(binding_id.clone());
    };

    let result = environment.lookup_binding(id);
    match &result {
        ScalarEvaluation::Error { .. } => result,
        ScalarEvaluation::Ok {
            r#type: runtime_type,
            value,
        } => {
            if declared_type != runtime_type || !scalar_value_matches_type(runtime_type, value) {
                return ScalarEvaluation::Error {
                    r#type: declared_type.clone(),
                    issue_code: "evaluation-runtime-value-type-mismatch".to_owned(),
                    binding_id: Some(id.clone()),
                    context: None,
                };
            }
            result
        }
    }
}

/// Combines a unary operand's already-resolved result (top of `output`) with
/// the unary node's own `operator`/`r#type`. `!` negates a boolean; `-`/`+`
/// act on a number (`+` is identity, matching TS).
pub(crate) fn finish_unary(
    operator: ScalarUnaryOperator,
    r#type: ScalarType,
    output: &mut Vec<ScalarEvaluation>,
) {
    let operand = output
        .pop()
        .expect("unary operand must already be resolved (post-order evaluation invariant)");
    let ScalarEvaluation::Ok { value, .. } = &operand else {
        output.push(propagate_error(r#type, operand));
        return;
    };

    let result = match operator {
        ScalarUnaryOperator::Not => {
            boolean_value_of(value).map(|value| ScalarValue::Boolean(!value))
        }
        ScalarUnaryOperator::Negate => {
            number_value_of(value).map(|value| ScalarValue::Number(-value))
        }
        ScalarUnaryOperator::Plus => number_value_of(value).map(ScalarValue::Number),
    };
    output.push(match result {
        Some(value) => ScalarEvaluation::Ok { r#type, value },
        None => runtime_value_type_mismatch(r#type),
    });
}

/// `&&`/`||`: the only short-circuiting operators. Pops the already-resolved
/// left result; on error, propagates immediately (the actual short-circuit
/// gate - `right` is never pushed in that case). Otherwise checks whether
/// left's boolean value already determines the result (`&&` + `false`,
/// `||` + `true`) and, if not, defers to `FinishLogicalRight` after pushing
/// `right` for evaluation.
pub(crate) fn continue_logical<'a>(
    operator: ScalarBinaryOperator,
    r#type: ScalarType,
    right: &'a TypedScalarExpression,
    work: &mut Vec<EvalWork<'a>>,
    output: &mut Vec<ScalarEvaluation>,
) {
    let left = output
        .pop()
        .expect("logical left must already be resolved (post-order evaluation invariant)");
    let ScalarEvaluation::Ok { value, .. } = &left else {
        output.push(propagate_error(r#type, left));
        return;
    };
    let Some(left_value) = boolean_value_of(value) else {
        output.push(runtime_value_type_mismatch(r#type));
        return;
    };
    let short_circuits = match operator {
        ScalarBinaryOperator::And => !left_value,
        ScalarBinaryOperator::Or => left_value,
        _ => unreachable!("continue_logical is only ever pushed for And/Or"),
    };
    if short_circuits {
        output.push(ScalarEvaluation::Ok {
            r#type,
            value: ScalarValue::Boolean(left_value),
        });
        return;
    }

    work.push(EvalWork::FinishLogicalRight { r#type });
    work.push(EvalWork::Eval(right));
}

/// Evaluates a value-if condition first and schedules exactly one branch.
/// The unselected branch is never placed on the work stack, so its bindings
/// and runtime errors remain unreachable just like TS's reference evaluator.
pub(crate) fn continue_value_if<'a>(
    r#type: ScalarType,
    then_branch: &'a TypedScalarExpression,
    else_branch: &'a TypedScalarExpression,
    work: &mut Vec<EvalWork<'a>>,
    output: &mut Vec<ScalarEvaluation>,
) {
    let condition = output
        .pop()
        .expect("value-if condition must already be resolved before its continuation");
    match condition {
        ScalarEvaluation::Error {
            issue_code,
            binding_id,
            context,
            ..
        } => output.push(ScalarEvaluation::Error {
            r#type,
            issue_code,
            binding_id,
            context,
        }),
        ScalarEvaluation::Ok {
            r#type: ScalarType::Boolean,
            value: ScalarValue::Boolean(value),
        } => {
            work.push(EvalWork::FinishValueIf {
                r#type: r#type.clone(),
            });
            work.push(EvalWork::Eval(if value {
                then_branch
            } else {
                else_branch
            }));
        }
        _ => output.push(runtime_value_type_mismatch(r#type)),
    }
}

/// Re-stamps the selected branch result to the value-if type and enforces the
/// same runtime type/value trust-boundary check as the TypeScript evaluator.
pub(crate) fn finish_value_if(r#type: ScalarType, output: &mut Vec<ScalarEvaluation>) {
    let selected = output
        .pop()
        .expect("selected value-if branch must already be resolved");
    match selected {
        ScalarEvaluation::Error {
            issue_code,
            binding_id,
            context,
            ..
        } => output.push(ScalarEvaluation::Error {
            r#type,
            issue_code,
            binding_id,
            context,
        }),
        ScalarEvaluation::Ok {
            r#type: result_type,
            value,
        } if scalar_type_assignable(&result_type, &r#type)
            && scalar_value_matches_type(&r#type, &value) =>
        {
            output.push(ScalarEvaluation::Ok { r#type, value });
        }
        ScalarEvaluation::Ok { .. } => output.push(runtime_value_type_mismatch(r#type)),
    }
}

/// Evaluates a value-match scrutinee first and schedules only the arm selected
/// by its runtime choice member. The static scrutinee type is checked against
/// the evaluated result before any arm is reached, matching the TypeScript
/// reference evaluator's runtime trust boundary.
pub(super) fn continue_value_match<'a>(
    r#type: ScalarType,
    scrutinee_type: ScalarType,
    arms: &'a [super::types::TypedScalarValueMatchArm],
    environment: &(impl ScalarEvaluationEnvironment + ?Sized),
    work: &mut Vec<EvalWork<'a>>,
    output: &mut Vec<ScalarEvaluation>,
    observer: Option<&mut ExpressionObserver<'a, '_>>,
) {
    let scrutinee = output
        .pop()
        .expect("value-match scrutinee must already be resolved before its continuation");
    let ScalarEvaluation::Ok {
        r#type: runtime_type,
        value,
    } = scrutinee
    else {
        output.push(propagate_error(r#type, scrutinee));
        return;
    };
    if scrutinee_type != runtime_type || !scalar_value_matches_type(&runtime_type, &value) {
        output.push(runtime_value_type_mismatch(r#type));
        return;
    }
    let (label, present_value) = match (&scrutinee_type, &value) {
        (ScalarType::Choice { .. }, ScalarValue::Choice { value, .. }) => (value.as_str(), None),
        (ScalarType::Optional { .. }, ScalarValue::None) => ("none", None),
        (ScalarType::Optional { .. }, value) => ("some", Some(value.clone())),
        _ => {
            output.push(runtime_value_type_mismatch(r#type));
            return;
        }
    };
    let Some(arm) = arms.iter().find(|arm| arm.label == label) else {
        output.push(runtime_value_type_mismatch(r#type));
        return;
    };
    if let (Some(binder_id), Some(binder_type), Some(present_value)) =
        (&arm.binder_id, &arm.binder_type, present_value)
    {
        let selected = evaluate_typed_expression_with_local_binding(
            &arm.expression,
            environment,
            binder_id,
            binder_type.clone(),
            present_value,
            observer,
        );
        output.push(selected);
        finish_value_match(r#type, output);
        return;
    }
    work.push(EvalWork::FinishValueMatch {
        r#type: r#type.clone(),
    });
    work.push(EvalWork::Eval(&arm.expression));
}

/// Re-stamps and validates the selected value-match arm result against the
/// match expression's already-established result type. Unselected arms are
/// never placed on the work stack.
pub(crate) fn finish_value_match(r#type: ScalarType, output: &mut Vec<ScalarEvaluation>) {
    let selected = output
        .pop()
        .expect("selected value-match arm must already be resolved");
    match selected {
        ScalarEvaluation::Error {
            issue_code,
            binding_id,
            context,
            ..
        } => output.push(ScalarEvaluation::Error {
            r#type,
            issue_code,
            binding_id,
            context,
        }),
        ScalarEvaluation::Ok {
            r#type: result_type,
            value,
        } if scalar_type_assignable(&result_type, &r#type)
            && scalar_value_matches_type(&r#type, &value) =>
        {
            output.push(ScalarEvaluation::Ok { r#type, value });
        }
        ScalarEvaluation::Ok { .. } => output.push(runtime_value_type_mismatch(r#type)),
    }
}

/// Pops the already-resolved right operand of a non-short-circuited `&&`/
/// `||`; on error, propagates; else the result is simply the right operand's
/// own boolean value (matches TS returning `booleanValueOf(right.value)`
/// directly, not re-combining with left).
pub(crate) fn finish_logical_right(r#type: ScalarType, output: &mut Vec<ScalarEvaluation>) {
    let right = output
        .pop()
        .expect("logical right must already be resolved (post-order evaluation invariant)");
    let ScalarEvaluation::Ok { value, .. } = &right else {
        output.push(propagate_error(r#type, right));
        return;
    };
    output.push(match boolean_value_of(value) {
        Some(value) => ScalarEvaluation::Ok {
            r#type,
            value: ScalarValue::Boolean(value),
        },
        None => runtime_value_type_mismatch(r#type),
    });
}

/// `??` evaluates its right child only after the left result is confirmed to
/// be the canonical `None` value. The result keeps the right operand's type,
/// including its optional wrapper when both sides are optional.
pub(crate) fn continue_coalesce<'a>(
    r#type: ScalarType,
    right: &'a TypedScalarExpression,
    work: &mut Vec<EvalWork<'a>>,
    output: &mut Vec<ScalarEvaluation>,
) {
    let left = output
        .pop()
        .expect("coalesce left must already be resolved (post-order evaluation invariant)");
    let ScalarEvaluation::Ok {
        r#type: left_type,
        value,
    } = left
    else {
        output.push(propagate_error(r#type, left));
        return;
    };
    let expected_type = if matches!(r#type, ScalarType::Optional { .. }) {
        r#type.clone()
    } else {
        ScalarType::Optional {
            value_type: Box::new(r#type.clone()),
        }
    };
    if left_type != expected_type || !scalar_value_matches_type(&expected_type, &value) {
        output.push(runtime_value_type_mismatch(r#type));
        return;
    }
    if !matches!(value, ScalarValue::None) {
        output.push(ScalarEvaluation::Ok { r#type, value });
        return;
    }
    work.push(EvalWork::FinishCoalesce {
        r#type: r#type.clone(),
    });
    work.push(EvalWork::Eval(right));
}

pub(crate) fn finish_coalesce(r#type: ScalarType, output: &mut Vec<ScalarEvaluation>) {
    let right = output
        .pop()
        .expect("coalesce right must already be resolved (post-order evaluation invariant)");
    let ScalarEvaluation::Ok {
        r#type: right_type,
        value,
    } = right
    else {
        output.push(propagate_error(r#type, right));
        return;
    };
    if right_type == r#type && scalar_value_matches_type(&r#type, &value) {
        output.push(ScalarEvaluation::Ok { r#type, value });
    } else {
        output.push(runtime_value_type_mismatch(r#type));
    }
}

/// Combines the two already-resolved, unconditionally-evaluated operands of
/// every non-short-circuiting binary operator (`==`/`!=` and the 8
/// arithmetic/comparison operators). Pops `right` then `left` (`right` was
/// pushed to `output` second); if `left` errored, that error wins even if
/// `right` also errored - matches the fixture's own documented convention
/// ("for binary operators other than && and ||... if both error, the LEFT
/// operand's error wins").
pub(crate) fn finish_eager_binary(
    operator: ScalarBinaryOperator,
    r#type: ScalarType,
    output: &mut Vec<ScalarEvaluation>,
) {
    let right = output
        .pop()
        .expect("binary right must already be resolved (post-order evaluation invariant)");
    let left = output
        .pop()
        .expect("binary left must already be resolved (post-order evaluation invariant)");

    let (left_value, right_value) = match (&left, &right) {
        (ScalarEvaluation::Error { .. }, _) => {
            output.push(propagate_error(r#type, left));
            return;
        }
        (_, ScalarEvaluation::Error { .. }) => {
            output.push(propagate_error(r#type, right));
            return;
        }
        (ScalarEvaluation::Ok { value: left, .. }, ScalarEvaluation::Ok { value: right, .. }) => {
            (left, right)
        }
    };

    if matches!(
        operator,
        ScalarBinaryOperator::Eq | ScalarBinaryOperator::NotEq
    ) {
        // Choice-identity-aware equality for free: `ScalarValue`'s derived
        // `PartialEq` compares a `Choice` variant's `value` *and* `options`
        // (in order, by length+element), which is exactly D07's choice-
        // identity rule - the same comparison TS's hand-written
        // `scalarValuesEqual` performs. No second implementation needed.
        let equal = left_value == right_value;
        let result = if matches!(operator, ScalarBinaryOperator::Eq) {
            equal
        } else {
            !equal
        };
        output.push(ScalarEvaluation::Ok {
            r#type,
            value: ScalarValue::Boolean(result),
        });
        return;
    }

    if matches!(operator, ScalarBinaryOperator::Add) && matches!(r#type, ScalarType::String) {
        let result = match (left_value, right_value) {
            (ScalarValue::String(left), ScalarValue::String(right)) => ScalarEvaluation::Ok {
                r#type,
                value: ScalarValue::String(left.clone() + right),
            },
            _ => runtime_value_type_mismatch(r#type),
        };
        output.push(result);
        return;
    }

    let (Some(left_number), Some(right_number)) =
        (number_value_of(left_value), number_value_of(right_value))
    else {
        output.push(runtime_value_type_mismatch(r#type));
        return;
    };
    let result = match operator {
        ScalarBinaryOperator::Add => finite_number_result(r#type, left_number + right_number),
        ScalarBinaryOperator::Sub => finite_number_result(r#type, left_number - right_number),
        ScalarBinaryOperator::Mul => finite_number_result(r#type, left_number * right_number),
        ScalarBinaryOperator::Pow => finite_number_result(r#type, left_number.powf(right_number)),
        ScalarBinaryOperator::Div => {
            let quotient = left_number / right_number;
            if right_number == 0.0 {
                ScalarEvaluation::Error {
                    r#type,
                    issue_code: "evaluation-divide-by-zero".to_owned(),
                    binding_id: None,
                    context: None,
                }
            } else {
                finite_number_result(r#type, quotient)
            }
        }
        ScalarBinaryOperator::Remainder => {
            if right_number == 0.0 {
                ScalarEvaluation::Error {
                    r#type,
                    issue_code: "evaluation-remainder-by-zero".to_owned(),
                    binding_id: None,
                    context: None,
                }
            } else {
                finite_number_result(r#type, left_number % right_number)
            }
        }
        ScalarBinaryOperator::Lt => ScalarEvaluation::Ok {
            r#type,
            value: ScalarValue::Boolean(left_number < right_number),
        },
        ScalarBinaryOperator::LtEq => ScalarEvaluation::Ok {
            r#type,
            value: ScalarValue::Boolean(left_number <= right_number),
        },
        ScalarBinaryOperator::Gt => ScalarEvaluation::Ok {
            r#type,
            value: ScalarValue::Boolean(left_number > right_number),
        },
        ScalarBinaryOperator::GtEq => ScalarEvaluation::Ok {
            r#type,
            value: ScalarValue::Boolean(left_number >= right_number),
        },
        ScalarBinaryOperator::Eq | ScalarBinaryOperator::NotEq => {
            unreachable!("handled above")
        }
        ScalarBinaryOperator::Or | ScalarBinaryOperator::And => {
            unreachable!("Or/And never reach finish_eager_binary")
        }
        ScalarBinaryOperator::Coalesce => {
            unreachable!("Coalesce never reaches finish_eager_binary")
        }
    };
    output.push(result);
}
