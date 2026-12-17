//! Resolve typed conditional-group expressions through the existing
//! document binding resolver. No source parsing is performed here.

use std::collections::HashSet;

use serde_json::Value;

use super::scalar_expression_runtime::lookup_geometry_property;
use super::scalars::{
    evaluate_condition_expression_with_trace, ScalarDocumentBindingResolver, ScalarEvaluation,
    ScalarEvaluationEnvironment, ScalarType, TypedScalarExpression,
};
use super::types::EvaluationState;

/// Adapts `(resolver, state)` to the pure expression evaluator's
/// environment trait - `resolver.resolve` already does its own memoized
/// cycle-guarded lookup, so this is a zero-cost forwarding shim, never a
/// second resolver.
struct ResolverEnvironment<'a> {
    resolver: &'a dyn ScalarDocumentBindingResolver,
    state: &'a EvaluationState,
}

impl<'a> ScalarEvaluationEnvironment for ResolverEnvironment<'a> {
    fn lookup_binding(&self, binding_id: &str) -> ScalarEvaluation {
        self.resolver.resolve_binding(binding_id, self.state)
    }

    fn lookup_collection_length(&self, collection_value_id: &str) -> Option<f64> {
        self.resolver.resolve_collection_length(
            collection_value_id,
            self.state,
            &mut HashSet::new(),
        )
    }

    fn lookup_collection_length_evaluation(
        &self,
        collection_value_id: &str,
    ) -> Result<Option<f64>, ScalarEvaluation> {
        self.resolver.resolve_collection_length_evaluation(
            collection_value_id,
            self.state,
            &mut HashSet::new(),
        )
    }

    fn lookup_geometry_property(
        &self,
        element_id: &str,
        property: &str,
        target_source_order: f64,
        property_type: &ScalarType,
    ) -> ScalarEvaluation {
        lookup_geometry_property(
            self.state,
            element_id,
            property,
            target_source_order,
            None,
            property_type,
        )
    }
}

fn active_branch_for_condition_evaluation(evaluation: &ScalarEvaluation) -> Option<&'static str> {
    match evaluation {
        ScalarEvaluation::Ok {
            r#type: ScalarType::Boolean,
            value: super::scalars::ScalarValue::Boolean(true),
        } => Some("then"),
        ScalarEvaluation::Ok {
            r#type: ScalarType::Boolean,
            value: super::scalars::ScalarValue::Boolean(false),
        } => Some("else"),
        _ => None,
    }
}

/// Shared adapter for compiler-owned runtime controllers. Callers still use
/// the same typed scalar evaluator and document binding resolver; this only
/// uses the document environment for graph activation, including optional
/// record/collection projections used by geometry-valued record matches.
pub(crate) fn evaluate_scalar_expression_with_document_resolver(
    expression: &TypedScalarExpression,
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &EvaluationState,
) -> ScalarEvaluation {
    super::scalar_expression_runtime::evaluate_document_typed_expression(
        expression,
        resolver,
        state,
        Some(f64::INFINITY),
    )
}

/// Evaluates a `conditionalGroup` condition exactly once through the existing
/// typed expression evaluator, returning both the active branch and the trace
/// of expression nodes that were actually reached.
pub(crate) fn resolve_conditional_group_condition(
    expression: &TypedScalarExpression,
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &EvaluationState,
) -> (Option<&'static str>, Value) {
    let environment = ResolverEnvironment { resolver, state };
    let (evaluation, trace) = evaluate_condition_expression_with_trace(expression, &environment);
    (active_branch_for_condition_evaluation(&evaluation), trace)
}
