//! Rust-side typed scalar expression payload validation. Turns untyped
//! `serde_json::Value` crossing
//! the IPC boundary into validated Rust enums mirroring TypeScript's
//! `ScalarType`/`ScalarValue`/`ScalarEvaluation` and
//! `TypedScalarExpression` shapes, fail-closed on any structural
//! or semantic inconsistency. Evaluation consumes that validated data only
//! after the production geometry pass, through the document binding adapter.

// The binding evaluator is the production caller of the pure expression
// evaluator. The narrow `allow(dead_code)` annotations remain for helpers
// exercised directly by compatibility tests.
mod angle_math;
mod bindings;
mod builtin_function_semantics;
mod condition_evaluation_trace;
mod condition_expression_payload;
#[allow(dead_code)]
mod expression_evaluator;
#[allow(dead_code)]
mod expression_evaluator_ops;
mod expression_leaf_payload;
mod expression_payload;
mod expression_shape_payload;
#[allow(dead_code)]
mod for_group_execution_core;
pub(crate) mod geometry_builtin_runtime;
pub(crate) mod inspection;
mod issue;
mod json_helpers;
mod mutation;
mod mutation_payload;
mod program_payload;
mod property_binding_payload;
mod scalar_payload;
mod text;
mod text_property_binding_payload;
mod text_template_payload;
mod types;

#[cfg(any(test, target_arch = "wasm32"))]
pub(crate) use angle_math::atan2_degrees_360;
pub(crate) use angle_math::{degrees_to_radians, normalize_degrees_360};
#[cfg(any(test, target_arch = "wasm32"))]
pub(crate) use builtin_function_semantics::spread_angle;

#[cfg(test)]
mod bindings_tests;
#[cfg(test)]
mod builtin_function_semantics_tests;
#[cfg(test)]
mod condition_evaluation_trace_tests;
#[cfg(test)]
mod condition_expression_payload_tests;
#[cfg(test)]
mod expression_evaluator_tests;
#[cfg(test)]
mod expression_payload_tests;
#[cfg(test)]
mod for_group_execution_core_tests;
#[cfg(test)]
mod geometry_builtin_runtime_tests;
#[cfg(test)]
mod inspection_tests;
#[cfg(test)]
mod mutation_payload_tests;
#[cfg(test)]
mod program_payload_tests;
#[cfg(test)]
mod property_binding_payload_tests;
#[cfg(test)]
mod scalar_payload_tests;
#[cfg(test)]
mod string_builtin_tests;
#[cfg(test)]
mod text_property_binding_payload_tests;
#[cfg(test)]
mod text_template_payload_tests;
#[cfg(test)]
mod text_tests;

pub(crate) use bindings::{
    scalar_evaluation_json, ScalarBindingResolver, ScalarDocumentBindingResolver,
};
pub(crate) use condition_evaluation_trace::evaluate_condition_trace_using;
pub(crate) use condition_expression_payload::{
    validate_condition_expressions_payload, ValidatedConditionExpression,
};
#[allow(unused_imports)]
pub(crate) use expression_evaluator::{
    evaluate_typed_expression, evaluate_typed_expression_internal, ExpressionEvaluation,
    ExpressionObserver, ScalarEvaluationEnvironment,
};
pub(crate) use expression_payload::validate_typed_expression_payload;
pub(crate) use expression_shape_payload::{
    decode_geometry_target_payload, ordinary_drawable_call_stages,
};
pub(crate) use for_group_execution_core::{
    ForGroupExecutionEnvironment, ForGroupExecutionError, ForGroupExecutionRunOutcome,
    ForGroupIterationContext, LoopRead,
};
pub(crate) use geometry_builtin_runtime::{
    resolve_geometry_builtin_target, GeometryBuiltinRuntimeError, GeometryBuiltinRuntimeTarget,
};
pub(crate) use mutation::capture_selected_geometry_collection_target;
pub(crate) use mutation::{
    CollectionCarrySnapshot, DependencyBindingSchedule, ForGroupExecutionStatement,
    GeometryValueReleaseContext, RetainedGeneratedCell, ScalarMutationResolver,
};
pub(crate) use mutation_payload::{
    document_reference_binding_ids, validate_binding_versions_for_inspection,
    validate_binding_versions_payload, ValidatedBindingVersion, ValidatedBindingVersionKind,
    ValidatedBindingVersions, ValidatedImmutableForGroupPlan,
    ValidatedImmutableGeometryCarryTargetPlan, ValidatedImmutableGeometryCollectionSource,
};
pub(crate) use program_payload::{
    validate_scalar_program_for_inspection, validate_scalar_program_payload,
    ValidatedScalarProgram, ValidatedScalarProgramCollection,
    ValidatedScalarProgramCollectionValue, ValidatedScalarProgramStatement,
};
pub(crate) use property_binding_payload::{
    declared_type as declared_scalar_expression_type, validate_property_bindings_payload,
    ValidatedPropertyBinding,
};
pub(crate) use scalar_payload::{decode_scalar_type, scalar_value_matches_type};
pub(crate) use text::{
    evaluate_text_template_segments, NumericExpressionHoleEvaluator, TextTemplateHoleOrigin,
};
pub(crate) use text_property_binding_payload::validate_text_property_bindings_payload;
pub(crate) use text_template_payload::{validate_text_templates_payload, ValidatedTextTemplate};
pub(crate) use types::{
    BuiltinFunctionName, GeometryInterfaceType, ScalarBinaryOperator, ScalarEvaluation,
    ScalarEvaluationErrorContext, ScalarExpressionOptionalMemberReceiver,
    ScalarExpressionResolvedGeometryProperty, ScalarExpressionResolvedGeometryTarget,
    ScalarExpressionResolvedOptionalMemberTarget, ScalarType, ScalarValue, TypedBuiltinArgument,
    TypedScalarCallTarget, TypedScalarExpression,
};
