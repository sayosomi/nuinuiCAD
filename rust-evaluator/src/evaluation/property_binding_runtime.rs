//! Materializes compiled property-binding sources into
//! resolved literal values on an element clone, immediately before that
//! element is dispatched to its per-type evaluator. Mirrors
//! `src/geometry/propertyBindingRuntime.ts` - see that file's module
//! comment for the full design rationale.
//!
//! This module never re-parses source and never re-resolves a binding name:
//! `ValidatedPropertyBinding` entries arrive already elementId-keyed and
//! already validated (`property_binding_payload.rs`); this module only ever
//! does one binding-resolver lookup per bound property per element, via a
//! caller-supplied `ScalarBindingResolver` - it never evaluates a scalar
//! program itself.

use serde_json::Value;

use super::errors::geometry_error;
use super::scalar_expression_runtime::{
    evaluate_document_property_expression_with_observer, evaluate_document_typed_expression,
};
use super::scalars::inspection::{DrawablePropertyInspectionSelector, InspectionFrame};
use super::scalars::{
    ScalarDocumentBindingResolver, ScalarEvaluation, ScalarType, ScalarValue,
    ValidatedPropertyBinding,
};
use super::types::{element_name, DependencyError, EvaluationState};

/// Whether a resolved runtime `ScalarValue` is actually usable for a
/// property's own canonical `expected_type` - not
/// `scalar_value_matches_type` (scalar_payload.rs), which requires the
/// value's own option list to be structurally identical to the type being
/// checked against and would incorrectly reject the legitimate D07 case: a
/// binding declared with a narrower choice type than the property it is
/// assigned to. A kind mismatch (including a poisoned/Error evaluation,
/// handled by the caller before this is reached) already falls through to
/// `false` here.
fn scalar_value_satisfies_expected_type(value: &ScalarValue, expected_type: &ScalarType) -> bool {
    match (value, expected_type) {
        (ScalarValue::Number(_), ScalarType::Number) => true,
        (ScalarValue::String(_), ScalarType::String) => true,
        (ScalarValue::Boolean(_), ScalarType::Boolean) => true,
        (ScalarValue::Choice { value, .. }, ScalarType::Choice { options }) => {
            options.contains(value)
        }
        _ => false,
    }
}

fn scalar_value_to_json(value: &ScalarValue) -> Value {
    match value {
        ScalarValue::Number(value) => Value::from(*value),
        ScalarValue::String(value) => Value::String(value.clone()),
        ScalarValue::Boolean(value) => Value::Bool(*value),
        ScalarValue::Choice { value, .. } => Value::String(value.clone()),
        ScalarValue::None => Value::Null,
    }
}

fn property_binding_failure_message(element: &Value, parameter_key: &str) -> String {
    let name = element_name(element);
    format!(
        "\"{name}\" の \"{parameter_key}\" に紐づく変数の評価に失敗したか、値が許可された型・選択肢と一致しません。"
    )
}

/// Request-local observation, retired unless the exact property was applied
/// once and its actual ordinary drawable invocation finishes successfully.
pub(crate) struct PropertyInspectionObservation<'a> {
    selector: &'a DrawablePropertyInspectionSelector,
    count: u8,
    observed: Option<(ScalarValue, Option<InspectionFrame>)>,
}

impl<'a> PropertyInspectionObservation<'a> {
    pub(crate) fn new(selector: &'a DrawablePropertyInspectionSelector) -> Self {
        Self {
            selector,
            count: 0,
            observed: None,
        }
    }

    pub(crate) fn consumed(
        self,
        element: &Value,
    ) -> Option<(ScalarValue, Option<InspectionFrame>)> {
        let slot = self.selector.slot_value(element)?;
        if self.selector.is_literal() {
            return (self.count == 0).then_some((slot, None));
        }
        let observation = self.observed?;
        (self.count == 1 && scalar_value_to_json(&observation.0) == scalar_value_to_json(&slot))
            .then_some(observation)
    }
}

/// Resolves and applies every bound property for `element` (looked up by
/// the caller under the appropriate id - the element's own id, or its
/// forGroup *template* id for a generated clone - before calling this),
/// via `resolver` (never re-evaluating a scalar program). Fails closed on
/// eval failure/poison, runtime type mismatch, or choice-option mismatch: the
/// caller must not evaluate or draw the element in that case. Returns a
/// clone of `element` unchanged when `entries` is `None`/empty.
#[allow(clippy::result_large_err)]
fn apply_property_bindings_filtered(
    element: &Value,
    entries: Option<&Vec<ValidatedPropertyBinding>>,
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &EvaluationState,
    current_source_order: Option<usize>,
    allowed_keys: Option<&[&str]>,
    mut observation: Option<&mut PropertyInspectionObservation>,
) -> Result<Value, DependencyError> {
    let Some(entries) = entries else {
        return Ok(element.clone());
    };
    let entries = entries
        .iter()
        .filter(|entry| {
            allowed_keys
                .map(|keys| keys.iter().any(|key| *key == entry.parameter_key))
                .unwrap_or(true)
        })
        .collect::<Vec<_>>();
    if entries.is_empty() {
        return Ok(element.clone());
    }

    let mut materialized = element.clone();
    let Some(object) = materialized.as_object_mut() else {
        return Ok(materialized);
    };

    for entry in entries {
        let selected = observation
            .as_deref_mut()
            .filter(|selected| selected.selector.parameter_key() == entry.parameter_key);
        let mut frame = None;
        if let Some(selected) = selected.as_ref() {
            frame = entry.expression.as_ref().and_then(|expression| {
                InspectionFrame::for_drawable_property(selected.selector, expression, state)
            });
        }
        let evaluation = if let Some(expression) = entry.expression.as_ref() {
            if let Some(frame) = frame.as_mut() {
                evaluate_document_property_expression_with_observer(
                    expression,
                    resolver,
                    state,
                    current_source_order.map(|order| order as f64),
                    frame,
                )
            } else {
                evaluate_document_typed_expression(
                    expression,
                    resolver,
                    state,
                    current_source_order.map(|order| order as f64),
                )
            }
        } else if let Some(binding_id) = entry.binding_id.as_ref() {
            resolver.resolve_binding(binding_id, state)
        } else {
            ScalarEvaluation::Error {
                r#type: entry.expected_type.clone(),
                issue_code: "property-binding-missing-source".to_owned(),
                binding_id: None,
                context: None,
            }
        };
        match evaluation {
            ScalarEvaluation::Ok { value, .. }
                if scalar_value_satisfies_expected_type(&value, &entry.expected_type) =>
            {
                if let Some(selected) = selected {
                    selected.count = selected.count.saturating_add(1).min(2);
                    if selected.count == 1
                        && entry.expected_type == selected.selector.property_type()
                        && (frame.is_some()
                            || entry
                                .binding_id
                                .as_deref()
                                .is_some_and(|id| selected.selector.matches_binding(id)))
                    {
                        selected.observed = Some((value.clone(), frame));
                    }
                }
                object.insert(entry.parameter_key.clone(), scalar_value_to_json(&value));
            }
            _ => {
                return Err(geometry_error(
                    element,
                    property_binding_failure_message(element, &entry.parameter_key),
                ));
            }
        }
    }

    Ok(materialized)
}

#[allow(clippy::result_large_err)]
pub(crate) fn apply_property_bindings(
    element: &Value,
    entries: Option<&Vec<ValidatedPropertyBinding>>,
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &EvaluationState,
    current_source_order: Option<usize>,
) -> Result<Value, DependencyError> {
    apply_property_bindings_filtered(
        element,
        entries,
        resolver,
        state,
        current_source_order,
        None,
        None,
    )
}

#[allow(clippy::result_large_err)]
pub(crate) fn apply_property_bindings_for_inspection(
    element: &Value,
    entries: Option<&Vec<ValidatedPropertyBinding>>,
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &EvaluationState,
    current_source_order: Option<usize>,
    observation: &mut PropertyInspectionObservation,
) -> Result<Value, DependencyError> {
    apply_property_bindings_filtered(
        element,
        entries,
        resolver,
        state,
        current_source_order,
        None,
        Some(observation),
    )
}

/// Resolves only the direct computation/presentation gates. This pass runs
/// before the normal property-binding materialization so a false gate cannot
/// cause construction parameters, conditions, or iteration inputs to run.
#[allow(clippy::result_large_err)]
pub(crate) fn apply_gate_bindings(
    element: &Value,
    entries: Option<&Vec<ValidatedPropertyBinding>>,
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &EvaluationState,
    current_source_order: Option<usize>,
) -> Result<Value, DependencyError> {
    apply_property_bindings_filtered(
        element,
        entries,
        resolver,
        state,
        current_source_order,
        Some(&["enabled", "visible"]),
        None,
    )
}
