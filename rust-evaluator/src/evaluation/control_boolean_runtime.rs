//! Resolve typed conditional-group expressions through the canonical
//! document expression environment. No source parsing occurs here.
use std::collections::HashMap;

use serde_json::Value;

use super::scalars::{
    ScalarDocumentBindingResolver, ScalarEvaluation, ScalarType, TypedScalarExpression,
};
use super::types::EvaluationState;

/// A generated condition can execute again when its containing demand
/// frame re-enters. The current wire publication still has exactly one
/// receipt per runtime element, while the scheduler can distinguish a
/// freshly executed condition from a retained receipt of an earlier pass.
#[derive(Default)]
pub(crate) struct ConditionReceipts {
    rows: Vec<Value>,
    by_element: HashMap<String, (usize, usize, Option<&'static str>)>,
    revision: usize,
}

impl ConditionReceipts {
    pub(crate) fn revision(&self) -> usize {
        self.revision
    }

    pub(crate) fn record(&mut self, id: &str, branch: Option<&'static str>, trace: Value) {
        self.revision += 1;
        let row = serde_json::json!({"elementId": id, "trace": trace});
        if let Some(entry) = self.by_element.get_mut(id) {
            self.rows[entry.0] = row;
            entry.1 = self.revision;
            entry.2 = branch;
        } else {
            self.by_element
                .insert(id.to_owned(), (self.rows.len(), self.revision, branch));
            self.rows.push(row);
        }
    }

    // Some(None) is the actual error/inactive receipt; None is not reached
    // since this scheduler observation begun.
    pub(crate) fn branch_since(&self, id: &str, revision: usize) -> Option<Option<&'static str>> {
        self.by_element
            .get(id)
            .filter(|entry| entry.1 > revision)
            .map(|entry| entry.2)
    }

    pub(crate) fn into_publication(self) -> Vec<Value> {
        self.rows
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
    state: &mut EvaluationState,
    source_order: Option<usize>,
    geometry_element_ids: Option<&HashMap<String, String>>,
) -> (Option<&'static str>, Value) {
    let (evaluation, trace) =
        super::scalar_expression_runtime::evaluate_document_condition_with_trace(
            expression,
            resolver,
            state,
            source_order.map(|order| order as f64),
            geometry_element_ids,
        );
    (active_branch_for_condition_evaluation(&evaluation), trace)
}
