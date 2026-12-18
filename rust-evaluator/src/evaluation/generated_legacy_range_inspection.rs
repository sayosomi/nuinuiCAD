//! Selected ordinary root range reductions. The generic loop's binder receipt
//! owns retirement; this collector does not drive any iteration or evaluation.
use std::collections::HashMap;
use std::ops::Range;
use std::rc::Rc;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::local_loop_inspection::{bounded_json_bytes, Route};
use super::numeric_binding_runtime::{
    LegacyNumericBindingSelection, LegacyNumericBindingSelectionKind, ValidatedNumericBinding,
};
use super::scalars::ValidatedBindingVersions;
use super::types::{element_type, EvaluationState, ForGroupGeneratedOccurrenceStep};

const MAX_BYTES: usize = 1_048_576;
const MAX_ROWS: usize = 1_000;
const MAX_OBSERVATION_WORK: usize = 20_000;

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct GeneratedLegacySelector {
    execution_mode: ExecutionMode,
    pub(super) owner_element_id: String,
    owner_statement_id: String,
    owner_statement_index: usize,
    scope_id: String,
    pub(super) iteration_binding_id: String,
    pub(super) template_element_id: String,
    template_statement_id: String,
    template_statement_index: usize,
    pub(super) parameter_key: String,
    normalized_expression: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    operator_span: Option<WireSpan>,
    #[serde(skip_serializing_if = "Option::is_none")]
    reference_span: Option<WireSpan>,
    #[serde(skip_serializing_if = "Option::is_none")]
    reference_binding_id: Option<String>,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
enum ExecutionMode {
    Generic,
    Ordered,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct WireSpan {
    start: usize,
    end: usize,
}

impl GeneratedLegacySelector {
    pub(super) fn parse(packet: &Value) -> Option<Self> {
        let packet = packet.as_object()?;
        if packet.len() != 2 || packet.get("mode")?.as_str()? != "generatedLegacyRange" {
            return None;
        }
        let raw = packet.get("selector")?;
        bounded_json_bytes(raw, MAX_BYTES)?;
        let selector = Self::deserialize(raw).ok()?;
        if selector.owner_element_id.is_empty()
            || selector.template_element_id.is_empty()
            || selector.owner_element_id == selector.template_element_id
            || selector.owner_statement_id != selector.owner_element_id
            || selector.template_statement_id != selector.template_element_id
            || selector.owner_statement_index >= selector.template_statement_index
            || selector.template_statement_index as u64 > 9_007_199_254_740_991
            || !matches!(selector.parameter_key.as_str(), "x" | "y")
        {
            return None;
        }
        // Distinguish omitted keys from explicit null before admitting either
        // exact envelope. The enum selector must be disjoint on the wire.
        match (
            raw.get("operatorSpan"),
            raw.get("referenceSpan"),
            raw.get("referenceBindingId"),
        ) {
            (Some(_), None, None) => {
                let span = selector.operator_span.as_ref()?;
                if span.start == 0 || span.start.checked_add(1) != Some(span.end) {
                    return None;
                }
                let mut units = selector
                    .normalized_expression
                    .encode_utf16()
                    .skip(span.start);
                let operator = units.next()?;
                (matches!(operator, 42 | 43 | 45 | 47) && units.next().is_some())
                    .then_some(selector)
            }
            (None, Some(_), Some(_)) => {
                let span = selector.reference_span.as_ref()?;
                let binding = selector.reference_binding_id.as_deref()?;
                if binding.is_empty()
                    || span.start >= span.end
                    || span.end > selector.normalized_expression.encode_utf16().count()
                {
                    return None;
                }
                Some(selector)
            }
            _ => None,
        }
    }

    pub(super) fn binder_packet(&self) -> Value {
        json!({
            "mode":"localRange","selector":{
                "ownerElementId":self.owner_element_id, "ownerStatementId":self.owner_statement_id,
                "scopeId":self.scope_id, "iterationBindingId":self.iteration_binding_id,
                "requiresExecutionOrdering":self.is_ordered(), "selected":{"kind":"binder"}
            }
        })
    }

    pub(super) fn is_ordered(&self) -> bool {
        matches!(self.execution_mode, ExecutionMode::Ordered)
    }

    pub(super) fn admits_execution(&self, versions: Option<&ValidatedBindingVersions>) -> bool {
        if !self.is_ordered() {
            return versions.is_none();
        }
        let Some(versions) = versions else {
            return false;
        };
        let Some(owner) = versions
            .for_group_owners_by_element_id
            .get(&self.owner_element_id)
        else {
            return false;
        };
        let orders = versions
            .element_source_orders
            .get(&self.owner_element_id)
            .zip(
                versions
                    .element_source_orders
                    .get(&self.template_element_id),
            );
        !owner.module_execution_owner
            && owner.record_projection.is_none()
            && owner.owner_statement_id == self.owner_statement_id
            && owner.scope_id == self.scope_id
            && owner.iteration_binding_id == self.iteration_binding_id
            // Compiler statement indices and scheduler source orders are
            // different domains. Statement indices are checked separately.
            && orders.is_some_and(|(&start, &child)| start < child && child < owner.exit_source_order)
            && versions
                .immutable_for_groups
                .get(&self.owner_statement_id)
                .map_or(true, |plan| {
                    plan.carries.is_empty()
                        && plan.geometry_carries.is_empty()
                        && plan.collection_carries.is_empty()
                        && plan.geometry_collection_carries.is_empty()
                })
    }

    pub(super) fn admits(
        &self,
        elements: &[Value],
        index_by_id: &HashMap<String, usize>,
        statements: &HashMap<String, usize>,
    ) -> bool {
        let get = |id: &str| index_by_id.get(id).and_then(|index| elements.get(*index));
        get(&self.owner_element_id).is_some_and(|owner| {
            element_type(owner) == Some("forGroup")
                && owner.get("parentGroupId").map_or(true, Value::is_null)
                && owner.get("iterationSource").is_none()
                && owner.get("carries").map_or(true, |value| {
                    value.is_null() || value.as_array().is_some_and(Vec::is_empty)
                })
        }) && get(&self.template_element_id).is_some_and(|template| {
            element_type(template) == Some("freePoint")
                && template["parentGroupId"].as_str() == Some(self.owner_element_id.as_str())
                && template.get(&self.parameter_key).is_some_and(|slot| {
                    slot["kind"] == "expression"
                        && slot["expression"].as_str() == Some(self.normalized_expression.as_str())
                })
        }) && statements.get(&self.owner_element_id) == Some(&self.owner_statement_index)
            && statements.get(&self.template_element_id) == Some(&self.template_statement_index)
    }

    pub(super) fn splice_selection<'a>(
        &'a self,
        actual_id: &'a str,
    ) -> Option<LegacyNumericBindingSelection<'a>> {
        let (span, kind) = if let Some(span) = &self.operator_span {
            (span, LegacyNumericBindingSelectionKind::Operator)
        } else {
            (
                self.reference_span.as_ref()?,
                LegacyNumericBindingSelectionKind::RawReference {
                    binding_id: self.reference_binding_id.as_deref()?,
                },
            )
        };
        Some(LegacyNumericBindingSelection {
            element_id: actual_id,
            binding_owner_id: &self.template_element_id,
            parameter_key: &self.parameter_key,
            normalized_expression: &self.normalized_expression,
            normalized_range_utf16: span.start..span.end,
            kind,
        })
    }

    fn admits_result_span(&self, span: &Range<usize>) -> bool {
        if let Some(operator) = &self.operator_span {
            operator.end < span.end
                && (span.start < operator.start
                    || span.start == operator.start
                        && matches!(
                            self.normalized_expression
                                .encode_utf16()
                                .nth(operator.start),
                            Some(43 | 45)
                        ))
        } else {
            self.reference_span
                .as_ref()
                .is_some_and(|reference| span.start == reference.start && span.end == reference.end)
        }
    }

    pub(super) fn admits_entries(&self, entries: &[ValidatedNumericBinding]) -> bool {
        let mut selected = entries
            .iter()
            .filter(|entry| entry.matches_parameter_key(&self.parameter_key));
        selected.next().is_some_and(|entry| {
            entry.matches_legacy_binder(
                &self.template_element_id,
                &self.normalized_expression,
                &self.iteration_binding_id,
            ) && if let (Some(binding), Some(span)) = (
                self.reference_binding_id.as_deref(),
                self.reference_span.as_ref(),
            ) {
                entry.matches_canonical_legacy_reference(binding, &(span.start..span.end))
            } else {
                self.operator_span.is_some()
            }
        }) && selected.next().is_none()
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Row {
    generated_element_id: String,
    ordinal: usize,
    binder: f64,
    coordinate: f64,
    value: f64,
    span: WireSpan,
}

struct Receipt {
    row: Row,
    coordinates: (u64, u64),
}

struct Frame {
    ordinal: usize,
    binder: f64,
    error_count: usize,
    attempted: bool,
    duplicate: bool,
    pending: Option<Receipt>,
}

pub(super) struct GeneratedLegacyRangeInspection {
    selector: Rc<GeneratedLegacySelector>,
    frame: Option<Frame>,
    rows: Vec<Receipt>,
    bytes: usize,
    remaining_work: usize,
    truncated: bool,
}

impl GeneratedLegacyRangeInspection {
    pub(super) fn new(selector: GeneratedLegacySelector) -> Option<Self> {
        let bytes = bounded_json_bytes(
            &json!({
                "selector":selector, "status":"truncated","rows":[]
            }),
            MAX_BYTES,
        )?;
        Some(Self {
            selector: Rc::new(selector),
            frame: None,
            rows: Vec::new(),
            bytes,
            remaining_work: MAX_OBSERVATION_WORK,
            truncated: false,
        })
    }

    pub(super) fn matches_owner_route(&self, owner: &str, route: Route) -> bool {
        owner == self.selector.owner_element_id
            && self.selector.is_ordered() == (route == Route::Ordered)
    }

    pub(super) fn begin_frame(
        &mut self,
        (owner, route): (&str, Route),
        iteration_binding: &str,
        ordinal: usize,
        binder: f64,
        error_count: usize,
        budget: bool,
    ) {
        if !budget
            || self.truncated
            || self.rows.len() >= MAX_ROWS
            || !self.matches_owner_route(owner, route)
            || iteration_binding != self.selector.iteration_binding_id
            || self.frame.is_some()
            || !binder.is_finite()
        {
            return;
        }
        self.frame = Some(Frame {
            ordinal,
            binder,
            error_count,
            attempted: false,
            duplicate: false,
            pending: None,
        });
    }

    pub(super) fn allows_splice(&mut self) -> bool {
        self.charge_work(self.selector.normalized_expression.len())
    }

    pub(super) fn allows_parser(&mut self, actual_expression_bytes: usize) -> bool {
        // UTF-8 bytes conservatively bound the number of observed tokens.
        // An exhausted observer never changes the existing evaluation.
        self.charge_work(actual_expression_bytes)
    }

    fn charge_work(&mut self, amount: usize) -> bool {
        if let Some(remaining) = self.remaining_work.checked_sub(amount) {
            self.remaining_work = remaining;
            true
        } else {
            self.truncated = true;
            false
        }
    }

    pub(super) fn attempt(
        &mut self,
        template_id: &str,
        generated: &Value,
        actual_id: &str,
        path: &[ForGroupGeneratedOccurrenceStep],
        collision: bool,
    ) -> Option<Rc<GeneratedLegacySelector>> {
        let frame = self.frame.as_mut()?;
        if template_id != self.selector.template_element_id {
            return None;
        }
        let [step] = path else { return None };
        if step.template_for_group_id != self.selector.owner_element_id
            || step.iteration_index != frame.ordinal
            || generated["parentGroupId"].as_str() != Some(self.selector.owner_element_id.as_str())
            || element_type(generated) != Some("freePoint")
            || actual_id
                != super::for_group::generated_for_element_id(
                    &self.selector.owner_element_id,
                    template_id,
                    frame.ordinal,
                )
        {
            return None;
        }
        if frame.attempted || collision {
            frame.duplicate = true;
            frame.pending = None;
            return None;
        }
        frame.attempted = true;
        Some(self.selector.clone())
    }

    pub(super) fn record(
        &mut self,
        generated_element_id: &str,
        span: Range<usize>,
        value: f64,
        geometry: &Value,
    ) {
        let Some(frame) = self.frame.as_mut() else {
            return;
        };
        if frame.duplicate
            || !frame.attempted
            || frame.pending.is_some()
            || !value.is_finite()
            || !self.selector.admits_result_span(&span)
            || geometry["elementId"].as_str() != Some(generated_element_id)
        {
            return;
        }
        let Some(coordinates) = coordinate_bits(geometry) else {
            return;
        };
        let coordinate = f64::from_bits(if self.selector.parameter_key == "x" {
            coordinates.0
        } else {
            coordinates.1
        });
        frame.pending = Some(Receipt {
            row: Row {
                generated_element_id: generated_element_id.to_owned(),
                ordinal: frame.ordinal,
                binder: frame.binder,
                coordinate,
                value,
                span: WireSpan {
                    start: span.start,
                    end: span.end,
                },
            },
            coordinates,
        });
    }

    pub(super) fn retire(
        &mut self,
        owner: &str,
        route: Route,
        terminal: Option<&Value>,
        error_count: usize,
    ) {
        if !self.matches_owner_route(owner, route) {
            return;
        }
        let (route, terminal_kind) = match route {
            Route::Generic => ("generic", "retired"),
            Route::Ordered => ("ordered", "committed"),
        };
        let Some(frame) = self.frame.take() else {
            return;
        };
        let Some(receipt) = frame.pending else { return };
        if frame.duplicate
            || frame.error_count != error_count
            || !terminal.is_some_and(|row| {
                row["ordinal"].as_u64() == Some(frame.ordinal as u64)
                    && row["binder"]
                        .as_f64()
                        .is_some_and(|value| value.to_bits() == frame.binder.to_bits())
                    && row["route"] == route
                    && row["terminal"] == terminal_kind
            })
        {
            return;
        }
        let padding = usize::from(!self.rows.is_empty()) + 64;
        let remaining = MAX_BYTES.saturating_sub(self.bytes + padding);
        let Ok(row) = serde_json::to_value(&receipt.row) else {
            return;
        };
        let Some(bytes) = bounded_json_bytes(&row, remaining) else {
            self.truncated = true;
            return;
        };
        self.bytes += bytes + padding;
        self.rows.push(receipt);
    }

    pub(super) fn result(
        &self,
        state: &EvaluationState,
        terminal_truncated: bool,
    ) -> Option<Value> {
        let rows = self
            .rows
            .iter()
            .filter(|receipt| {
                let id = &receipt.row.generated_element_id;
                state.computed_geometry.get(id).is_some_and(|point| {
                    state.base_transformation_geometry.get(id) == Some(point)
                        && coordinate_bits(point) == Some(receipt.coordinates)
                })
            })
            .map(|receipt| &receipt.row)
            .collect::<Vec<_>>();
        let result = json!({
            "selector":self.selector.as_ref(),
            "status": if self.truncated || terminal_truncated { "truncated" } else { "complete" },
            "rows":rows,
        });
        bounded_json_bytes(&result, MAX_BYTES).map(|_| result)
    }
}

fn coordinate_bits(point: &Value) -> Option<(u64, u64)> {
    if point["kind"] != "point" {
        return None;
    }
    let read = |axis| {
        point
            .get(axis)
            .and_then(Value::as_f64)
            .filter(|value| value.is_finite())
    };
    Some((read("x")?.to_bits(), read("y")?.to_bits()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn evaluate(request: Value) -> super::super::types::EvaluationPayload {
        super::super::evaluate_document(serde_json::from_value(request).unwrap()).unwrap()
    }

    fn fixture(late_failure: bool) -> Value {
        let expression = "offset + i + 4";
        let point = |id| {
            json!({
                "id":id,"name":id,"type":"freePoint","activity":"visible","parentGroupId":"loop",
                "x":{"kind":"expression","expression":expression},"y":9
            })
        };
        let sidecar = |id| {
            json!({
                "elementId":id,"parameterKey":"x","expression":expression,"references":[
                    {"bindingId":"binding:offset","name":"offset","expressionStart":0,"expressionEnd":6},
                    {"bindingId":"binding:iteration:loop","name":"i","expressionStart":9,"expressionEnd":10}
                ]
            })
        };
        let mut request = json!({
            "elements":[
                {"id":"loop","name":"","type":"forGroup","activity":"visible",
                 "variableName":"i","min":0,"max":1,"step":1},
                point("p"),point("twin")
            ],
            "sourceStatementIndices":[
                {"elementId":"loop","statementIndex":2},{"elementId":"p","statementIndex":3},
                {"elementId":"twin","statementIndex":4}
            ],
            "scalarProgram":{"statements":[{
                "kind":"declare","bindingId":"binding:offset","scopeId":"root","sourceOrder":1,"declaration":{
                    "bindingKind":"const","declaredType":{"kind":"number"},
                    "initializer":{"kind":"numberLiteral","span":{"start":0,"end":3},"value":-12,"type":{"kind":"number"}}
                }
            }]},
            "scalarExpressionPayload":{"numericBindings":[sidecar("p"),sidecar("twin")]},
            "inspectionSelector":{"mode":"generatedLegacyRange","selector":{
                "executionMode":"generic","ownerElementId":"loop","ownerStatementId":"loop","ownerStatementIndex":2,
                "scopeId":"for:loop","iterationBindingId":"binding:iteration:loop",
                "templateElementId":"p","templateStatementId":"p","templateStatementIndex":3,
                "parameterKey":"x","normalizedExpression":expression,"operatorSpan":{"start":7,"end":8}
            }}
        });
        if late_failure {
            request["elements"].as_array_mut().unwrap().push(json!({
                "id":"bad","name":"Bad","type":"freePoint","activity":"visible","parentGroupId":"loop",
                "x":{"kind":"expression","expression":"1/0"},"y":0
            }));
        }
        request
    }

    #[test]
    fn actual_generic_retirement_exposes_only_the_selected_generated_sidecar_reduction() {
        let request = fixture(false);
        let mut baseline = request.clone();
        baseline
            .as_object_mut()
            .unwrap()
            .remove("inspectionSelector");
        let baseline = evaluate(baseline);
        let selector = &request["inspectionSelector"]["selector"];
        let actual = evaluate(request.clone());
        assert_eq!(actual.computed_geometry, baseline.computed_geometry);
        assert!(actual.local_loop_inspection_result.is_none());
        assert_eq!(
            actual.generated_legacy_range_inspection_result,
            Some(json!({
                "selector":selector,"status":"complete","rows":[
                    {"generatedElementId":"p@loop:0","ordinal":0,"binder":0.0,"coordinate":-8.0,"value":-12.0,"span":{"start":0,"end":10}},
                    {"generatedElementId":"p@loop:1","ordinal":1,"binder":1.0,"coordinate":-7.0,"value":-11.0,"span":{"start":0,"end":10}}
                ]
            }))
        );
        let mut second = request;
        second["inspectionSelector"]["selector"]["operatorSpan"] = json!({"start":11,"end":12});
        let second = evaluate(second)
            .generated_legacy_range_inspection_result
            .unwrap();
        assert_eq!(second["rows"][0]["value"].as_f64(), Some(-8.0));
        assert_eq!(second["rows"][1]["value"].as_f64(), Some(-7.0));
        assert_eq!(second["rows"][1]["span"]["end"], json!(14));

        let failing = evaluate(fixture(true));
        assert_eq!(failing.errors.len(), 2);
        assert_eq!(
            failing.generated_legacy_range_inspection_result.unwrap()["rows"],
            json!([])
        );
    }

    fn ordered_fixture(late_failure: bool) -> Value {
        let mut request = fixture(late_failure);
        request.as_object_mut().unwrap().remove("scalarProgram");
        request["inspectionSelector"]["selector"]["executionMode"] = json!("ordered");
        request["bindingVersions"] = json!({
            "versions":[
                {
                    "versionId":"version:offset","statementId":"version:offset","kind":"declare",
                    "bindingId":"binding:offset","bindingKind":"const","declaredType":{"kind":"number"},
                    "sourceOrder":2,"scopeId":"root",
                    "control":{"scopeId":"root","ownerChain":[],"kind":"linear"},
                    "initialState":{"kind":"uncomputed"},
                    "initializer":{"kind":"numberLiteral","span":{"start":0,"end":3},"value":-12,"type":{"kind":"number"}}
                },
                {
                    "versionId":"version:local","statementId":"version:local","kind":"declare",
                    "bindingId":"binding:local","bindingKind":"const","declaredType":{"kind":"number"},
                    "sourceOrder":12, "scopeId":"for:loop","scopeExitSourceOrder":16,
                    "control":{"scopeId":"for:loop","scopeExitSourceOrder":16,"kind":"forGroup",
                        "ownerChain":[{"kind":"forGroup","ownerStatementId":"loop","scopeId":"for:loop","exitSourceOrder":16}]},
                    "initialState":{"kind":"uncomputed"},
                    "initializer":{"kind":"reference","span":{"start":0,"end":1},"nameSpan":{"start":0,"end":1},
                        "name":"i","bindingId":"binding:iteration:loop","type":{"kind":"number"}}
                }
            ],
            "forGroupOwners":[{"ownerStatementId":"loop","elementId":"loop","scopeId":"for:loop",
                "exitSourceOrder":16,"iterationBindingId":"binding:iteration:loop"}],
            "elementSourceOrders":[{"elementId":"loop","sourceOrder":9},
                {"elementId":"p","sourceOrder":13},{"elementId":"twin","sourceOrder":14}]
        });
        if late_failure {
            request["bindingVersions"]["elementSourceOrders"]
                .as_array_mut()
                .unwrap()
                .push(json!({"elementId":"bad","sourceOrder":15}));
        }
        request
    }

    #[test]
    fn actual_ordered_exit_exposes_only_the_committed_carry_free_owner() {
        for late_failure in [false, true] {
            let request = ordered_fixture(late_failure);
            let mut baseline = request.clone();
            baseline
                .as_object_mut()
                .unwrap()
                .remove("inspectionSelector");
            let normal = evaluate(baseline);
            let actual = evaluate(request.clone());
            assert_eq!(actual.computed_geometry, normal.computed_geometry);
            assert!(actual.local_loop_inspection_result.is_none());
            let result = actual.generated_legacy_range_inspection_result.unwrap();
            assert_eq!(
                result["selector"],
                request["inspectionSelector"]["selector"]
            );
            assert_eq!(result["status"], "complete");
            let rows = result["rows"].as_array().unwrap();
            if late_failure {
                assert_eq!(actual.errors.len(), 2);
                assert!(rows.is_empty());
            } else {
                assert_eq!(rows.len(), 2);
                assert_eq!(rows[0]["generatedElementId"], "p@loop:0");
                assert_eq!(rows[0]["value"].as_f64(), Some(-12.0));
                assert_eq!(rows[1]["generatedElementId"], "p@loop:1");
                assert_eq!(rows[1]["coordinate"].as_f64(), Some(-7.0));
                assert_eq!(rows[1]["value"].as_f64(), Some(-11.0));
            }
        }
        let mut wrong_mode = ordered_fixture(false);
        wrong_mode["inspectionSelector"]["selector"]["executionMode"] = json!("generic");
        assert!(evaluate(wrong_mode)
            .generated_legacy_range_inspection_result
            .is_none());

        let mut no_owner = ordered_fixture(false);
        no_owner["bindingVersions"]["versions"]
            .as_array_mut()
            .unwrap()
            .pop();
        no_owner["bindingVersions"]["forGroupOwners"] = json!([]);
        assert!(evaluate(no_owner)
            .generated_legacy_range_inspection_result
            .is_none());
    }

    fn select_reference(request: &mut Value, binding: &str, start: usize, end: usize) {
        let select = &mut request["inspectionSelector"]["selector"];
        select.as_object_mut().unwrap().remove("operatorSpan");
        select["referenceSpan"] = json!({"start":start,"end":end});
        select["referenceBindingId"] = json!(binding);
    }

    #[test]
    fn generated_raw_references_relocate_and_echo_the_resolved_operand_not_the_authored_unary() {
        for ordered in [false, true] {
            let make = if ordered { ordered_fixture } else { fixture };
            for (binding, start, end, expected) in [
                ("binding:offset", 0, 6, [-12.0, -12.0]),
                ("binding:iteration:loop", 9, 10, [0.0, 1.0]),
            ] {
                let mut request = make(false);
                select_reference(&mut request, binding, start, end);
                let actual = evaluate(request.clone());
                assert!(actual.errors.is_empty());
                let result = actual.generated_legacy_range_inspection_result.unwrap();
                assert_eq!(
                    result["selector"],
                    request["inspectionSelector"]["selector"]
                );
                assert!(result["selector"].get("operatorSpan").is_none());
                let rows = result["rows"].as_array().unwrap();
                assert_eq!(rows.len(), 2);
                for (index, (row, expected)) in rows.iter().zip(expected).enumerate() {
                    assert_eq!(row["value"].as_f64(), Some(expected));
                    assert_eq!(row["coordinate"].as_f64(), Some(-8.0 + index as f64));
                    assert_eq!(row["span"], json!({"start":start,"end":end}));
                    assert_eq!(row["generatedElementId"], format!("p@loop:{index}"));
                }
            }
            let mut unary = make(false);
            let expression = "-offset + i + 4";
            unary["elements"][1]["x"]["expression"] = json!(expression);
            unary["scalarExpressionPayload"]["numericBindings"][0]["expression"] =
                json!(expression);
            unary["scalarExpressionPayload"]["numericBindings"][0]["references"] = json!([
                {"bindingId":"binding:offset","name":"offset","expressionStart":1,"expressionEnd":7},
                {"bindingId":"binding:iteration:loop","name":"i","expressionStart":10,"expressionEnd":11}
            ]);
            unary["inspectionSelector"]["selector"]["normalizedExpression"] = json!(expression);
            select_reference(&mut unary, "binding:offset", 1, 7);
            let actual = evaluate(unary);
            assert!(actual.errors.is_empty());
            let result = actual.generated_legacy_range_inspection_result.unwrap();
            let rows = result["rows"].as_array().unwrap();
            assert_eq!(rows.len(), 2);
            for (index, row) in rows.iter().enumerate() {
                assert_eq!(row["value"].as_f64(), Some(-12.0));
                assert_eq!(row["coordinate"].as_f64(), Some(16.0 + index as f64));
                assert_eq!(row["span"], json!({"start":1,"end":7}));
            }

            let mut later_failure = make(true);
            select_reference(&mut later_failure, "binding:offset", 0, 6);
            assert_eq!(
                evaluate(later_failure)
                    .generated_legacy_range_inspection_result
                    .unwrap()["rows"],
                json!([]),
            );
        }
    }

    #[test]
    fn generated_raw_reference_schema_and_exact_canonical_reference_gate_are_closed() {
        let mut genuine = fixture(false);
        select_reference(&mut genuine, "binding:offset", 0, 6);
        for (key, value) in [
            ("operatorSpan", json!({"start":7,"end":8})),
            ("operatorSpan", Value::Null),
            ("referenceBindingId", Value::Null),
            ("referenceSpan", Value::Null),
            ("referenceBindingId", json!("")),
        ] {
            let mut forged = genuine.clone();
            forged["inspectionSelector"]["selector"][key] = value;
            assert!(
                evaluate(forged)
                    .generated_legacy_range_inspection_result
                    .is_none(),
                "{key}"
            );
        }
        for (binding, start, end) in [
            ("binding:iteration:loop", 0, 6),
            ("binding:unknown", 0, 6),
            ("binding:offset", 1, 6),
            ("binding:offset", 0, 7),
            ("binding:offset", 0, 10),
        ] {
            let mut forged = genuine.clone();
            select_reference(&mut forged, binding, start, end);
            let output = evaluate(forged);
            assert!(output.errors.is_empty());
            assert_eq!(
                output.generated_legacy_range_inspection_result.unwrap()["rows"],
                json!([])
            );
        }
        let mut wrong_mode = genuine.clone();
        wrong_mode["inspectionSelector"]["selector"]["executionMode"] = json!("ordered");
        assert!(evaluate(wrong_mode)
            .generated_legacy_range_inspection_result
            .is_none());
        let mut duplicate = genuine;
        let refs = duplicate["scalarExpressionPayload"]["numericBindings"][0]["references"]
            .as_array_mut()
            .unwrap();
        refs.insert(1, refs[0].clone());
        let actual = super::super::evaluate_document(serde_json::from_value(duplicate).unwrap());
        assert!(actual.is_err());
    }

    #[test]
    fn generated_work_budget_does_not_change_evaluation() {
        let mut request = fixture(false);
        let expression = format!("offset + i{}+ 4", " ".repeat(MAX_OBSERVATION_WORK));
        request["elements"][1]["x"]["expression"] = json!(expression);
        request["scalarExpressionPayload"]["numericBindings"][0]["expression"] = json!(expression);
        request["inspectionSelector"]["selector"]["normalizedExpression"] = json!(expression);
        let mut untouched = request.clone();
        untouched
            .as_object_mut()
            .unwrap()
            .remove("inspectionSelector");
        let normal = evaluate(untouched);
        let actual = evaluate(request);
        assert!(actual.errors.is_empty());
        assert_eq!(actual.computed_geometry, normal.computed_geometry);
        let result = actual.generated_legacy_range_inspection_result.unwrap();
        assert_eq!(result["status"], "truncated");
        assert_eq!(result["rows"], json!([]));
    }

    #[test]
    fn generated_legacy_wire_fails_closed_for_forged_source_authority_and_typed_entries() {
        let baseline = fixture(false);
        for (field, wrong) in [
            ("ownerStatementIndex", json!(1)),
            ("templateStatementIndex", json!(4)),
            ("templateStatementId", json!("twin")),
            ("scopeId", json!("for:wrong")),
            ("iterationBindingId", json!("binding:iteration:wrong")),
            ("normalizedExpression", json!("offset - i + 4")),
        ] {
            let mut request = baseline.clone();
            request["inspectionSelector"]["selector"][field] = wrong;
            assert!(
                evaluate(request)
                    .generated_legacy_range_inspection_result
                    .is_none(),
                "{field}"
            );
        }
        let mut typed = baseline.clone();
        typed["scalarExpressionPayload"]["numericBindings"][0]["typedExpression"] = json!({
            "kind":"numberLiteral","span":{"start":0,"end":1},"value":0,"type":{"kind":"number"}
        });
        let actual = evaluate(typed);
        assert!(actual.errors.is_empty());
        assert_eq!(
            actual.generated_legacy_range_inspection_result.unwrap()["rows"],
            json!([])
        );
    }
}
