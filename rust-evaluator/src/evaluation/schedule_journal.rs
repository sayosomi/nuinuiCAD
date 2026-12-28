//! Request-scoped schedule evidence. The ordinary geometry payload remains
//! the runtime publication; this journal observes actual scheduler entries
//! and exits before any output tables are serialized. No second evaluator.
use super::generated_ordinal_rows::{PendingScopedCountReceipt, TerminalScopedCountReceipt};
use serde::Serialize;
use serde_json::Value;

use super::for_group::{PreparedForGroupIterations, PreparedGeometryMembers};
use super::scalars::scalar_evaluation_json;
use super::types::{
    element_id, EvaluationState, ForGroupGeneratedOccurrenceStep, GeometryInputCollectionNode,
    GeometryInputCollectionSource, GeometryInputTarget, GeometryValueOccurrence,
    OptionalGeometryIterationMember,
};

const MAX_EVENTS: usize = 100_000;
const MAX_MEMBERS: usize = 100_000;
const MAX_RECEIPT_BYTES: usize = 32 * 1024 * 1024;

struct WireSize(usize);
impl std::io::Write for WireSize {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        self.0 = self.0.saturating_add(bytes.len());
        Ok(bytes.len())
    }
    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
enum ReceiptStatus {
    Complete,
    Overflow,
    Incomplete,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeScheduleReceipt {
    schema_version: u32,
    status: ReceiptStatus,
    coverage: Vec<&'static str>,
    events: Vec<ScheduleEvent>,
}

/// Authored event identity. A retained event is not a second loop or carry commit.
#[derive(Debug, Clone, Serialize, PartialEq, Eq, Hash)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub(crate) enum RetainedEndpoint {
    BindingVersion {
        version_id: String,
        binding_id: String,
    },
    Element {
        template_element_id: String,
        runtime_element_id: String,
    },
}

/// Actual prepared/settled count fact, emitted at the invocation owner.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ScopedLoopCountProof {
    pub(crate) scope: String,
    pub(crate) scope_template: String,
    pub(crate) template_loop: String,
    pub(crate) runtime_loop: String,
    pub(crate) parent_template_loop: Option<String>,
    pub(crate) parent_runtime_loop: Option<String>,
    pub(crate) parent_ordinal: Option<usize>,
    pub(crate) count: Option<usize>,
    pub(crate) reason: super::generated_ordinal_rows::ScopedLoopCountReason,
    pub(crate) owned_templates: Vec<String>,
    pub(crate) occurrence_path: Vec<ForGroupGeneratedOccurrenceStep>,
}
#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) enum GeneratedElementOutcome {
    Computed,
    Condition,
    Failed,
    Inactive,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RetainedGuardProof {
    pub controller_id: String,
    pub branch: String,
    pub evaluation: Value,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RetainedWaitProof {
    pub scope: String,
    pub target_template: String,
    pub producer: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct RetainedEventToken {
    token_id: usize,
    invocation_id: usize,
    ordinal: usize,
    endpoint: RetainedEndpoint,
    source_order: usize,
    pub(crate) scope: String,
    pub(crate) target_template: String,
    producer: String,
    guard_selections: Vec<RetainedGuardProof>,
    pub(crate) additional_waits: Vec<RetainedWaitProof>,
}

#[derive(Debug, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
enum ScheduleEvent {
    ModuleDemand {
        owner: Option<String>,
        ordinal: Option<usize>,
        key: String,
        selection: String,
    },
    LoopEnter {
        invocation_id: usize,
        template_for_group_id: String,
        runtime_for_group_id: String,
        ancestor_occurrence_path: Vec<ForGroupGeneratedOccurrenceStep>,
        iteration_binding_id: String,
        source: IterationSource,
        members: Vec<IterationMember>,
        #[serde(skip_serializing_if = "Option::is_none")]
        selected_record_source: Option<SelectedRecordSource>,
    },
    LoopExit {
        invocation_id: usize,
        completed: bool,
    },
    RecordFields {
        invocation_id: usize,
        ordinal: usize,
        values: Vec<Value>,
    },
    GeneratedRow {
        invocation_id: usize,
        ordinal: usize,
        generated_element_id: String,
        template_element_id: String,
    },
    FrameEnter {
        invocation_id: usize,
        ordinal: usize,
    },
    FrameExit {
        invocation_id: usize,
        ordinal: usize,
        completed: bool,
    },
    BindingVersion {
        invocation_id: usize,
        ordinal: usize,
        version: Value,
    },
    ScopedLoopCount {
        proof: ScopedLoopCountProof,
    },
    GeneratedElementOutcome {
        invocation_id: usize,
        ordinal: usize,
        runtime_element_id: String,
        template_element_id: String,
        outcome: GeneratedElementOutcome,
        branch: Option<String>,
    },
    RetainedEventAdmit {
        token_id: usize,
        invocation_id: usize,
        ordinal: usize,
        endpoint: RetainedEndpoint,
        source_order: usize,
        scope: String,
        target_template: String,
        producer: String,
        guard_selections: Vec<RetainedGuardProof>,
        additional_waits: Vec<RetainedWaitProof>,
    },
    RetainedEventBegin {
        token_id: usize,
        receipt: TerminalScopedCountReceipt,
        additional_receipts: Vec<TerminalScopedCountReceipt>,
    },
    RetainedEventEnd {
        token_id: usize,
        completed: bool,
    },
    GeometryValue {
        invocation_id: Option<usize>,
        ordinal: Option<usize>,
        occurrence: GeometryValueOccurrence,
        declared_interface_type: String,
        phase: &'static str,
        path: Vec<String>,
        status: &'static str,
    },
    GeometryControl {
        invocation_id: Option<usize>,
        ordinal: Option<usize>,
        occurrence: GeometryValueOccurrence,
        path: Vec<String>,
        selection: String,
    },
    TypedCarry {
        invocation_id: usize,
        ordinal: Option<usize>,
        owner_statement_id: String,
        phase: &'static str,
        carry_type: &'static str,
        values: Vec<Value>,
    },
    LocalScalar {
        invocation_id: usize,
        ordinal: usize,
        observation: Value,
    },
    Transformation {
        invocation_id: Option<usize>,
        ordinal: Option<usize>,
        recipe_id: String,
        status: &'static str,
        targets: Vec<Value>,
        checkpoints: Vec<String>,
    },
    ScalarCarrySeed {
        invocation_id: usize,
        owner_statement_id: String,
        values: Vec<Value>,
    },
    ScalarCarryCommit {
        invocation_id: usize,
        ordinal: usize,
        owner_statement_id: String,
        values: Vec<Value>,
    },
}

#[derive(Debug, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
enum IterationSource {
    Range {
        min: f64,
        max: f64,
        step: f64,
    },
    Collection {
        value_id: String,
        element_value_type: Value,
    },
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct IterationMember {
    ordinal: usize,
    variable_value: f64,
    value: MemberValue,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct SelectedRecordSource {
    literal_value_id: String,
    member_value_ids: Vec<String>,
}

#[derive(Debug, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
enum MemberValue {
    Ordinal,
    Scalar {
        evaluation: Value,
    },
    Drawable {
        element_id: String,
        geometry_type: String,
        point_key: Option<String>,
        stage_path: Option<Vec<String>>,
    },
    GeometryValue {
        occurrence: GeometryValueOccurrence,
        geometry_type: String,
        point_key: Option<String>,
        stage_path: Option<Vec<String>>,
    },
    GeometryValueMap {
        occurrence: GeometryValueOccurrence,
        binder_id: String,
        geometry_type: String,
        point_key: Option<String>,
        source: Box<MemberValue>,
    },
    Coordinate {
        anchor: Value,
    },
    Number {
        value: f64,
    },
    ExplicitNone,
    Unavailable,
    // No claim of a selected geometry identity for unhandled target forms.
    UnsupportedTarget,
}

fn geometry_identity(target: &GeometryInputTarget) -> MemberValue {
    match target {
        GeometryInputTarget::Drawable {
            element_id,
            geometry_type,
            point_key,
            stage_path,
        } => MemberValue::Drawable {
            element_id: element_id.clone(),
            geometry_type: geometry_type.clone(),
            point_key: point_key.clone(),
            stage_path: stage_path.clone(),
        },
        GeometryInputTarget::GeometryValue {
            occurrence,
            geometry_type,
            point_key,
            stage_path,
        } => MemberValue::GeometryValue {
            occurrence: occurrence.clone(),
            geometry_type: geometry_type.clone(),
            point_key: point_key.clone(),
            stage_path: stage_path.clone(),
        },
        GeometryInputTarget::GeometryValueMap {
            occurrence,
            binder_id,
            geometry_type,
            point_key,
            source,
            ..
        } => MemberValue::GeometryValueMap {
            occurrence: occurrence.clone(),
            binder_id: binder_id.clone(),
            geometry_type: geometry_type.clone(),
            point_key: point_key.clone(),
            source: Box::new(geometry_identity(source)),
        },
        GeometryInputTarget::Coordinate { anchor } => MemberValue::Coordinate {
            anchor: anchor.clone(),
        },
        GeometryInputTarget::RangeNumber(value) => MemberValue::Number { value: *value },
        _ => MemberValue::UnsupportedTarget,
    }
}

/// Captured reference/collection identity, not a second geometric calculation.
pub(crate) fn geometry_target_receipt(target: &GeometryInputTarget) -> Value {
    serde_json::to_value(geometry_identity(target)).expect("serialized schedule target")
}

pub(crate) fn resolved_geometry_target_receipt(
    target: &super::scalars::ScalarExpressionResolvedGeometryTarget,
    state: &EvaluationState,
) -> Value {
    use serde_json::json;
    let interface = match target.geometry_type {
        super::scalars::GeometryInterfaceType::Point => "point",
        super::scalars::GeometryInterfaceType::Line => "line",
        super::scalars::GeometryInterfaceType::Path => "path",
    };
    json!({"statementId":target.statement_id,"geometryType":interface,
        "pointKey":target.point_key,"stagePath":target.stage_path,
        "occurrence":target.geometry_value_occurrence,"binderId":target.geometry_value_binder_id,
        "binderTarget":target.geometry_value_binder_id.as_ref().and_then(|id|state.geometry_value_binders.get(id)).map(geometry_target_receipt)})
}

pub(crate) fn geometry_collection_receipt(node: &GeometryInputCollectionNode) -> Value {
    use serde_json::json;
    match node {
        GeometryInputCollectionNode::None => json!({"kind":"none"}),
        GeometryInputCollectionNode::Leaf { targets } => {
            json!({"kind":"leaf","members":targets.iter().map(geometry_target_receipt).collect::<Vec<_>>()})
        }
        GeometryInputCollectionNode::GeometryValueMap {
            source,
            source_statement_id,
            instance_path,
            binder_id,
            geometry_type,
            runtime_generation,
            ..
        } => {
            let source = match source {
                GeometryInputCollectionSource::Scalar {
                    value_id,
                    captured_members,
                } => {
                    json!({"kind":"scalar","valueId":value_id,"members":captured_members.as_deref()})
                }
                GeometryInputCollectionSource::Value(id) => json!({"kind":"value","valueId":id}),
                GeometryInputCollectionSource::Node(node) => geometry_collection_receipt(node),
            };
            json!({"kind":"geometryValueMap","sourceStatementId":source_statement_id,"instancePath":instance_path,
                "binderId":binder_id,"geometryType":geometry_type,"runtimeGeneration":runtime_generation,"source":source})
        }
        GeometryInputCollectionNode::Coalesce {
            left_branch,
            right_branch,
        } => {
            json!({"kind":"coalesce","left":geometry_collection_receipt(left_branch),"right":geometry_collection_receipt(right_branch)})
        }
        _ => json!({"kind":"unsupportedTarget"}),
    }
}

fn member_value(
    prepared: &PreparedForGroupIterations,
    ordinal: usize,
    expects_value: bool,
) -> MemberValue {
    if let Some(evaluation) = prepared
        .iteration_value_overrides
        .get(ordinal)
        .and_then(Option::as_ref)
    {
        return MemberValue::Scalar {
            evaluation: scalar_evaluation_json(evaluation),
        };
    }
    match &prepared.geometry_members {
        PreparedGeometryMembers::Ordinary(members) => members
            .get(ordinal)
            .and_then(Option::as_ref)
            .map(geometry_identity)
            .unwrap_or(if expects_value {
                MemberValue::Unavailable
            } else {
                MemberValue::Ordinal
            }),
        PreparedGeometryMembers::Optional(members) => match members.get(ordinal) {
            Some(OptionalGeometryIterationMember::Some(target)) => geometry_identity(target),
            Some(OptionalGeometryIterationMember::None) => MemberValue::ExplicitNone,
            Some(OptionalGeometryIterationMember::Unavailable) | None => MemberValue::Unavailable,
        },
    }
}

/// Internal owner only. An invocation is admitted once per actual runtime
/// call (including an empty collection), not inferred from generated rows.
#[derive(Debug)]
struct OpenInvocation {
    id: usize,
    count: usize,
    next: usize,
    active: Option<usize>,
}
#[derive(Debug)]
pub(crate) struct ScheduleJournal {
    events: Vec<ScheduleEvent>,
    open: Vec<OpenInvocation>,
    roots: std::collections::HashMap<String, usize>,
    retired: std::collections::HashSet<usize>,
    retained_events: std::collections::HashMap<usize, RetainedEventToken>,
    retained_endpoints: std::collections::HashSet<(usize, usize, RetainedEndpoint)>,
    active_retained: Option<(RetainedEventToken, Option<bool>, Option<usize>)>,
    next_retained_token: usize,
    proof_events: Vec<(usize, ScheduleEvent)>,
    proof_wire_bytes: usize,
    proof_overflow: bool,
    computed_producers: std::collections::HashSet<String>,
    members: usize,
    wire_bytes: usize,
    status: ReceiptStatus,
}

impl ScheduleJournal {
    pub(crate) fn new() -> Self {
        Self {
            events: Vec::new(),
            open: Vec::new(),
            roots: Default::default(),
            retired: Default::default(),
            retained_events: Default::default(),
            retained_endpoints: Default::default(),
            active_retained: None,
            next_retained_token: 0,
            proof_events: Vec::new(),
            proof_wire_bytes: 0,
            proof_overflow: false,
            computed_producers: Default::default(),
            members: 0,
            wire_bytes: 0,
            status: ReceiptStatus::Complete,
        }
    }

    pub(crate) fn enter_loop(
        &mut self,
        template: &Value,
        runtime: &Value,
        path: &[ForGroupGeneratedOccurrenceStep],
        iteration_binding_id: &str,
        prepared: &PreparedForGroupIterations,
    ) -> Option<usize> {
        if self.status != ReceiptStatus::Complete {
            return None;
        }
        let Some((template_id, runtime_id)) = element_id(template).zip(element_id(runtime)) else {
            self.status = ReceiptStatus::Incomplete;
            return None;
        };
        let count = prepared.iteration_values.len();
        if self.events.len().saturating_add(2) > MAX_EVENTS
            || self.members.saturating_add(count) > MAX_MEMBERS
        {
            self.status = ReceiptStatus::Overflow;
            return None;
        }
        let source = if let Some([min, max, step]) = prepared.range_bounds {
            IterationSource::Range { min, max, step }
        } else if let Some(value_id) = template
            .get("iterationSourceValueId")
            .and_then(Value::as_str)
        {
            let Some(element_value_type) = template.get("iterationElementValueType") else {
                self.status = ReceiptStatus::Incomplete;
                return None;
            };
            IterationSource::Collection {
                value_id: value_id.to_owned(),
                element_value_type: element_value_type.clone(),
            }
        } else {
            self.status = ReceiptStatus::Incomplete;
            return None;
        };
        let invocation_id = self.events.len();
        let expects_value = template.get("iterationElementType").is_some()
            || template
                .get("iterationElementValueType")
                .and_then(|ty| ty.get("kind"))
                .and_then(Value::as_str)
                .is_some_and(|kind| matches!(kind, "point" | "line" | "path" | "optional"));
        let members = prepared
            .iteration_values
            .iter()
            .copied()
            .enumerate()
            .map(|(ordinal, variable_value)| IterationMember {
                ordinal,
                variable_value,
                value: member_value(prepared, ordinal, expects_value),
            })
            .collect();
        let selected_record_source =
            if let Some(snapshot) = prepared.selected_record_source.as_ref() {
                let Some(members) = template
                    .pointer("/recordIterationFrame/selectedLeaves")
                    .and_then(Value::as_array)
                    .and_then(|leaves| {
                        leaves.iter().find(|leaf| {
                            leaf.get("literalValueId").and_then(Value::as_str)
                                == Some(snapshot.value_id.as_str())
                        })
                    })
                    .and_then(|leaf| leaf.get("memberValueIds").and_then(Value::as_array))
                    .filter(|rows| rows.len() == count)
                    .and_then(|rows| {
                        rows.iter()
                            .map(|row| row.as_str().map(str::to_owned))
                            .collect::<Option<Vec<_>>>()
                    })
                else {
                    self.status = ReceiptStatus::Incomplete;
                    return None;
                };
                Some(SelectedRecordSource {
                    literal_value_id: snapshot.value_id.clone(),
                    member_value_ids: members,
                })
            } else {
                None
            };
        self.members += count;
        if self.open.is_empty() {
            self.roots.insert(runtime_id.clone(), invocation_id);
        }
        self.push_event(ScheduleEvent::LoopEnter {
            invocation_id,
            template_for_group_id: template_id,
            runtime_for_group_id: runtime_id,
            ancestor_occurrence_path: path.to_vec(),
            iteration_binding_id: iteration_binding_id.to_owned(),
            source,
            members,
            selected_record_source,
        });
        if self.status != ReceiptStatus::Complete {
            return None;
        }
        self.open.push(OpenInvocation {
            id: invocation_id,
            count,
            next: 0,
            active: None,
        });
        Some(invocation_id)
    }

    // Committed facts only. The demand owner may precede loop entry, so
    // the current journal stack does not identify the selected iteration.
    pub(super) fn demand_facts(
        &mut self,
        owner: Option<&str>,
        ordinal: Option<usize>,
        facts: &std::collections::HashMap<String, String>,
    ) {
        for (key, selection) in facts {
            if self.status != ReceiptStatus::Complete {
                break;
            }
            self.push_event(ScheduleEvent::ModuleDemand {
                owner: owner.map(str::to_owned),
                ordinal,
                key: key.clone(),
                selection: selection.clone(),
            });
        }
    }

    fn push_event(&mut self, event: ScheduleEvent) {
        if self.active_retained.is_some()
            && !matches!(
                event,
                ScheduleEvent::BindingVersion { .. }
                    | ScheduleEvent::LocalScalar { .. }
                    | ScheduleEvent::GeometryValue { .. }
                    | ScheduleEvent::GeometryControl { .. }
                    | ScheduleEvent::Transformation { .. }
                    | ScheduleEvent::GeneratedElementOutcome { .. }
                    | ScheduleEvent::RetainedEventEnd { .. }
            )
        {
            self.status = ReceiptStatus::Incomplete;
            return;
        }

        if self.status != ReceiptStatus::Complete {
            return;
        }
        if self.events.len() >= MAX_EVENTS {
            self.status = ReceiptStatus::Overflow;
            return;
        }
        let mut size = WireSize(0);
        if serde_json::to_writer(&mut size, &event).is_err() {
            self.status = ReceiptStatus::Incomplete;
            return;
        }
        self.wire_bytes = self.wire_bytes.saturating_add(size.0).saturating_add(1);
        if self.wire_bytes > MAX_RECEIPT_BYTES {
            self.status = ReceiptStatus::Overflow;
            return;
        }
        self.events.push(event);
    }

    /// Optional retention evidence is buffered at its actual event position.
    /// Ordinary receipts retain their original event/member/byte budget and
    /// indexes. If a retained token exists, finish interleaves these facts and
    /// remaps invocation IDs once, preserving exact chronology.
    fn push_retention_proof(&mut self, event: ScheduleEvent) {
        if self.status != ReceiptStatus::Complete || self.proof_overflow {
            return;
        }
        if self.active_retained.is_some() && matches!(event, ScheduleEvent::ScopedLoopCount { .. })
        {
            self.status = ReceiptStatus::Incomplete;
            return;
        }
        let mut size = WireSize(0);
        if serde_json::to_writer(&mut size, &event).is_err() {
            self.proof_overflow = true;
            return;
        }
        self.proof_wire_bytes = self
            .proof_wire_bytes
            .saturating_add(size.0)
            .saturating_add(1);
        if self.proof_events.len() >= MAX_EVENTS || self.proof_wire_bytes > MAX_RECEIPT_BYTES {
            self.proof_overflow = true;
            return;
        }
        self.proof_events.push((self.events.len(), event));
    }
    fn interleave_retention_proof(&mut self) {
        if self.proof_overflow
            || self.events.len().saturating_add(self.proof_events.len()) > MAX_EVENTS
            || self.wire_bytes.saturating_add(self.proof_wire_bytes) > MAX_RECEIPT_BYTES
        {
            self.status = ReceiptStatus::Overflow;
            return;
        }
        let original = std::mem::take(&mut self.events);
        let mut facts = std::mem::take(&mut self.proof_events)
            .into_iter()
            .peekable();
        self.events = Vec::with_capacity(original.len() + facts.size_hint().0);
        for (position, event) in original.into_iter().enumerate() {
            while facts.peek().is_some_and(|(index, _)| *index == position) {
                self.events
                    .push(facts.next().expect("peeked proof event").1);
            }
            self.events.push(event);
        }
        self.events.extend(facts.map(|(_, event)| event));
    }

    pub(crate) fn record_fields(&mut self, fields: &[(String, super::scalars::ScalarEvaluation)]) {
        if fields.is_empty() {
            return;
        }
        let (Some(invocation_id), Some(ordinal)) = self.frame_context() else {
            self.status = ReceiptStatus::Incomplete;
            return;
        };
        let mut values=fields.iter().map(|(id,value)|serde_json::json!({"bindingId":id,"evaluation":scalar_evaluation_json(value)})).collect::<Vec<_>>();
        values.sort_by(|left, right| left["bindingId"].as_str().cmp(&right["bindingId"].as_str()));
        self.push_event(ScheduleEvent::RecordFields {
            invocation_id,
            ordinal,
            values,
        });
    }

    pub(crate) fn generated_row(&mut self, row: &super::types::ForGroupGeneratedRow) {
        let (Some(invocation_id), Some(ordinal)) = self.frame_context() else {
            self.status = ReceiptStatus::Incomplete;
            return;
        };
        if ordinal != row.iteration_index {
            self.status = ReceiptStatus::Incomplete;
            return;
        }
        self.push_event(ScheduleEvent::GeneratedRow {
            invocation_id,
            ordinal,
            generated_element_id: row.generated_element_id.clone(),
            template_element_id: row.template_element_id.clone(),
        });
    }

    pub(crate) fn begin_iteration(&mut self, ordinal: usize) {
        if self.status != ReceiptStatus::Complete {
            return;
        }
        let Some(open) = self.open.last_mut() else {
            self.status = ReceiptStatus::Incomplete;
            return;
        };
        if open.active.is_some() || ordinal != open.next || ordinal >= open.count {
            self.status = ReceiptStatus::Incomplete;
            return;
        }
        open.active = Some(ordinal);
        let invocation_id = open.id;
        self.push_event(ScheduleEvent::FrameEnter {
            invocation_id,
            ordinal,
        });
    }

    pub(crate) fn end_iteration(&mut self, completed: bool) {
        if self.status != ReceiptStatus::Complete {
            return;
        }
        let Some(open) = self.open.last_mut() else {
            self.status = ReceiptStatus::Incomplete;
            return;
        };
        let Some(ordinal) = open.active.take() else {
            self.status = ReceiptStatus::Incomplete;
            return;
        };
        open.next += 1;
        let invocation_id = open.id;
        self.push_event(ScheduleEvent::FrameExit {
            invocation_id,
            ordinal,
            completed,
        });
    }

    pub(crate) fn generated_element_outcome_if_unobserved(
        &mut self,
        runtime: &str,
        template: &str,
        outcome: GeneratedElementOutcome,
        branch: Option<&str>,
    ) {
        if self
            .active_retained
            .as_ref()
            .is_some_and(|(_, observed, _)| observed.is_none())
        {
            self.generated_element_outcome(runtime, template, outcome, branch);
        }
    }

    pub(crate) fn generated_element_outcome(
        &mut self,
        runtime: &str,
        template: &str,
        outcome: GeneratedElementOutcome,
        branch: Option<&str>,
    ) {
        if self.proof_overflow || self.status != ReceiptStatus::Complete {
            return;
        }
        let (Some(invocation_id), Some(ordinal)) = self.frame_context() else {
            return;
        };
        // Ordinary document elements evaluated in a nested dependency request
        // do not masquerade as generated outcomes.
        if runtime == template {
            return;
        }
        if let Some((token, observed, count)) = self.active_retained.as_mut() {
            if observed.is_some()
                || !matches!(&token.endpoint,RetainedEndpoint::Element{template_element_id,runtime_element_id}
                if template_element_id==template&&runtime_element_id==runtime)
            {
                self.status = ReceiptStatus::Incomplete;
                return;
            }
            let completed = matches!(
                outcome,
                GeneratedElementOutcome::Computed | GeneratedElementOutcome::Inactive
            ) || outcome == GeneratedElementOutcome::Condition && branch.is_some();
            if completed && *count != Some(1) && outcome != GeneratedElementOutcome::Inactive {
                self.status = ReceiptStatus::Incomplete;
                return;
            }
            *observed = Some(completed);
        }
        if outcome == GeneratedElementOutcome::Computed {
            self.computed_producers.insert(runtime.into());
        }
        self.push_retention_proof(ScheduleEvent::GeneratedElementOutcome {
            invocation_id,
            ordinal,
            runtime_element_id: runtime.into(),
            template_element_id: template.into(),
            outcome,
            branch: branch.map(str::to_owned),
        });
    }

    pub(crate) fn scoped_loop_count(&mut self, proof: ScopedLoopCountProof) {
        self.push_retention_proof(ScheduleEvent::ScopedLoopCount { proof });
    }

    /// Called only at scheduler admission in the real original frame.
    #[allow(clippy::too_many_arguments)] // The journal admits the exact original endpoint, frame, and scoped waits together.
    pub(crate) fn retain_event(
        &mut self,
        endpoint: RetainedEndpoint,
        source_order: usize,
        scope: &str,
        target_template: &str,
        producer: &str,
        pending_receipt: &PendingScopedCountReceipt,
        guard_selections: Vec<RetainedGuardProof>,
        additional_waits: Vec<(RetainedWaitProof, PendingScopedCountReceipt)>,
    ) -> Option<RetainedEventToken> {
        if self.status != ReceiptStatus::Complete {
            return None;
        }
        if self.proof_overflow {
            self.status = ReceiptStatus::Overflow;
            return None;
        }
        if self.active_retained.is_some()
            || scope.is_empty()
            || target_template.is_empty()
            || producer.is_empty()
            || !self.computed_producers.contains(producer)
            || !pending_receipt.matches(scope, target_template)
        {
            self.status = ReceiptStatus::Incomplete;
            return None;
        }
        let mut identities =
            std::collections::HashSet::from([(scope.to_owned(), target_template.to_owned())]);
        if additional_waits.iter().any(|(wait, proof)| {
            !proof.matches(&wait.scope, &wait.target_template)
                || !self.computed_producers.contains(&wait.producer)
                || !identities.insert((wait.scope.clone(), wait.target_template.clone()))
        }) {
            self.status = ReceiptStatus::Incomplete;
            return None;
        }
        let additional_waits = additional_waits
            .into_iter()
            .map(|(wait, _)| wait)
            .collect::<Vec<_>>();
        let (Some(invocation_id), Some(ordinal)) = self.frame_context() else {
            self.status = ReceiptStatus::Incomplete;
            return None;
        };
        if !self
            .retained_endpoints
            .insert((invocation_id, ordinal, endpoint.clone()))
        {
            self.status = ReceiptStatus::Incomplete;
            return None;
        }
        let token = RetainedEventToken {
            token_id: self.next_retained_token,
            invocation_id,
            ordinal,
            endpoint,
            source_order,
            scope: scope.into(),
            target_template: target_template.into(),
            producer: producer.into(),
            guard_selections: guard_selections.clone(),
            additional_waits: additional_waits.clone(),
        };
        self.next_retained_token += 1;
        self.push_event(ScheduleEvent::RetainedEventAdmit {
            token_id: token.token_id,
            invocation_id,
            ordinal,
            endpoint: token.endpoint.clone(),
            source_order,
            scope: scope.into(),
            target_template: target_template.into(),
            producer: producer.into(),
            guard_selections,
            additional_waits,
        });
        if self.status != ReceiptStatus::Complete {
            return None;
        }
        self.retained_events.insert(token.token_id, token.clone());
        Some(token)
    }

    /// The proof is minted by ScopedGeneratedExpectedCounts, never the visible
    /// rows or a guessed future count. Foreign or duplicate release invalidates
    /// the evidence instead of relabelling an ordinary live-frame event.
    pub(crate) fn begin_retained_event(
        &mut self,
        token: &RetainedEventToken,
        receipt: &TerminalScopedCountReceipt,
        additional_receipts: &[TerminalScopedCountReceipt],
    ) -> bool {
        if self.status != ReceiptStatus::Complete {
            return false;
        }
        if self.active_retained.is_some()
            || self.retained_events.get(&token.token_id) != Some(token)
            || !receipt.matches(&token.scope, &token.target_template)
            || additional_receipts.len() != token.additional_waits.len()
            || additional_receipts
                .iter()
                .zip(&token.additional_waits)
                .any(|(receipt, wait)| !receipt.matches(&wait.scope, &wait.target_template))
        {
            self.status = ReceiptStatus::Incomplete;
            return false;
        }
        self.retained_events.remove(&token.token_id);
        self.push_event(ScheduleEvent::RetainedEventBegin {
            token_id: token.token_id,
            receipt: receipt.clone(),
            additional_receipts: additional_receipts.to_vec(),
        });
        if self.status != ReceiptStatus::Complete {
            return false;
        }
        let count = if additional_receipts
            .iter()
            .all(|receipt| receipt.count() == Some(1))
        {
            receipt.count()
        } else {
            None
        };
        self.active_retained = Some((token.clone(), None, count));
        true
    }

    pub(crate) fn end_retained_event(&mut self, token: &RetainedEventToken, completed: bool) {
        let Some((active, observed, _)) = self.active_retained.take() else {
            self.status = ReceiptStatus::Incomplete;
            return;
        };
        if &active != token || observed != Some(completed) {
            self.status = ReceiptStatus::Incomplete;
            return;
        }
        self.push_event(ScheduleEvent::RetainedEventEnd {
            token_id: token.token_id,
            completed,
        });
    }

    pub(crate) fn binding_version(&mut self, version: Value) {
        if self.status != ReceiptStatus::Complete {
            return;
        }
        let (Some(invocation_id), Some(ordinal)) = self.frame_context() else {
            self.status = ReceiptStatus::Incomplete;
            return;
        };
        if let Some((token, observed, count)) = self.active_retained.as_mut() {
            if observed.is_some()
                || !matches!(&token.endpoint,RetainedEndpoint::BindingVersion{version_id,binding_id}
                if version["versionId"].as_str()==Some(version_id.as_str()) && version["bindingId"].as_str()==Some(binding_id.as_str()))
            {
                self.status = ReceiptStatus::Incomplete;
                return;
            }
            let status = version["status"].as_str();
            let completed = matches!(
                status,
                Some("executed" | "inactive-control" | "skipped-control")
            );
            if status == Some("executed") && *count != Some(1) {
                self.status = ReceiptStatus::Incomplete;
                return;
            }
            *observed = Some(completed);
        }
        self.push_event(ScheduleEvent::BindingVersion {
            invocation_id,
            ordinal,
            version,
        });
    }

    fn frame_context(&self) -> (Option<usize>, Option<usize>) {
        if let Some((token, _, _)) = self.active_retained.as_ref() {
            return (Some(token.invocation_id), Some(token.ordinal));
        }
        self.open
            .last()
            .map_or((None, None), |open| (Some(open.id), open.active))
    }

    pub(crate) fn geometry_value(
        &mut self,
        occurrence: &GeometryValueOccurrence,
        declared_interface_type: &str,
        phase: &'static str,
        path: &[String],
        status: &'static str,
    ) {
        let (invocation_id, ordinal) = self.frame_context();
        self.push_event(ScheduleEvent::GeometryValue {
            invocation_id,
            ordinal,
            occurrence: occurrence.clone(),
            declared_interface_type: declared_interface_type.to_owned(),
            phase,
            path: path.to_vec(),
            status,
        });
    }

    pub(crate) fn geometry_control(
        &mut self,
        occurrence: &GeometryValueOccurrence,
        path: &[String],
        selection: &str,
    ) {
        let (invocation_id, ordinal) = self.frame_context();
        self.push_event(ScheduleEvent::GeometryControl {
            invocation_id,
            ordinal,
            occurrence: occurrence.clone(),
            path: path.to_vec(),
            selection: selection.to_owned(),
        });
    }

    pub(crate) fn typed_carry(
        &mut self,
        owner_statement_id: &str,
        phase: &'static str,
        carry_type: &'static str,
        values: Vec<Value>,
    ) {
        if values.is_empty() {
            return;
        }
        let (Some(invocation_id), ordinal) = self.frame_context() else {
            self.status = ReceiptStatus::Incomplete;
            return;
        };
        if (phase == "seed") != ordinal.is_none() {
            self.status = ReceiptStatus::Incomplete;
            return;
        }
        self.push_event(ScheduleEvent::TypedCarry {
            invocation_id,
            ordinal,
            owner_statement_id: owner_statement_id.to_owned(),
            phase,
            carry_type,
            values,
        });
    }

    pub(crate) fn local_scalar_observations(&mut self, observations: Vec<Value>, overflow: bool) {
        if overflow {
            self.status = ReceiptStatus::Overflow;
            return;
        }
        let (Some(invocation_id), Some(ordinal)) = self.frame_context() else {
            self.status = ReceiptStatus::Incomplete;
            return;
        };
        for observation in observations {
            self.push_event(ScheduleEvent::LocalScalar {
                invocation_id,
                ordinal,
                observation,
            });
        }
    }

    pub(crate) fn transformation(
        &mut self,
        recipe_id: &str,
        status: &'static str,
        targets: Vec<Value>,
        checkpoints: Vec<String>,
    ) {
        let (invocation_id, ordinal) = self.frame_context();
        self.push_event(ScheduleEvent::Transformation {
            invocation_id,
            ordinal,
            recipe_id: recipe_id.to_owned(),
            status,
            targets,
            checkpoints,
        });
    }

    pub(crate) fn scalar_carry(
        &mut self,
        seed: bool,
        owner_statement_id: &str,
        values: Vec<Value>,
    ) {
        if self.status != ReceiptStatus::Complete || values.is_empty() {
            return;
        }
        let Some(open) = self.open.last() else {
            self.status = ReceiptStatus::Incomplete;
            return;
        };
        let invocation_id = open.id;
        let event = match (seed, open.active) {
            (true, None) => ScheduleEvent::ScalarCarrySeed {
                invocation_id,
                owner_statement_id: owner_statement_id.to_owned(),
                values,
            },
            (false, Some(ordinal)) => ScheduleEvent::ScalarCarryCommit {
                invocation_id,
                ordinal,
                owner_statement_id: owner_statement_id.to_owned(),
                values,
            },
            _ => {
                self.status = ReceiptStatus::Incomplete;
                return;
            }
        };
        self.push_event(event);
    }

    pub(crate) fn exit_loop(&mut self, invocation_id: Option<usize>, completed: bool) {
        let Some(invocation_id) = invocation_id else {
            return;
        };
        if self.status != ReceiptStatus::Complete {
            return;
        }
        if self.open.last().is_some_and(|open| open.active.is_some()) {
            if completed {
                self.status = ReceiptStatus::Incomplete;
                return;
            }
            self.end_iteration(false);
        }
        let Some(open) = self.open.pop() else {
            self.status = ReceiptStatus::Incomplete;
            return;
        };
        if open.id != invocation_id || completed && open.next != open.count {
            self.status = ReceiptStatus::Incomplete;
            return;
        }
        self.push_event(ScheduleEvent::LoopExit {
            invocation_id,
            completed,
        });
    }

    // Only the scheduler can discard a speculative invocation. Keep its
    // cost in the journal budget, and retire its entire nested interval.
    pub(super) fn retire_demand_attempt(&mut self, owner: &str) {
        if let Some(start) = self.roots.remove(owner) {
            self.retired.insert(start);
        }
    }

    fn compact_attempts(&mut self) {
        use ScheduleEvent::*;
        let mut skip = None;
        let mut positions = std::collections::HashMap::new();
        let mut next = 0;
        self.events.retain_mut(|event| {
            if let LoopEnter { invocation_id, .. } = event {
                if self.retired.contains(invocation_id) {
                    skip = Some(*invocation_id);
                } else if skip.is_none() {
                    positions.insert(*invocation_id, next);
                }
            }
            if skip.is_some() {
                if matches!(event, LoopExit { invocation_id, .. } if Some(*invocation_id) == skip) {
                    skip = None;
                }
                return false;
            }
            let slot = match event {
                LoopEnter { invocation_id, .. }
                | LoopExit { invocation_id, .. }
                | RecordFields { invocation_id, .. }
                | GeneratedRow { invocation_id, .. }
                | GeneratedElementOutcome { invocation_id, .. }
                | FrameEnter { invocation_id, .. }
                | FrameExit { invocation_id, .. }
                | BindingVersion { invocation_id, .. }
                | TypedCarry { invocation_id, .. }
                | LocalScalar { invocation_id, .. }
                | ScalarCarrySeed { invocation_id, .. }
                | ScalarCarryCommit { invocation_id, .. } => Some(invocation_id),
                GeometryValue { invocation_id, .. }
                | GeometryControl { invocation_id, .. }
                | Transformation { invocation_id, .. } => invocation_id.as_mut(),
                RetainedEventAdmit { invocation_id, .. } => Some(invocation_id),
                ScopedLoopCount { .. }
                | RetainedEventBegin { .. }
                | RetainedEventEnd { .. }
                | ModuleDemand { .. } => None,
            };
            if let Some(id) = slot {
                *id = positions[id];
            }
            next += 1;
            true
        });
        if skip.is_some() {
            self.status = ReceiptStatus::Incomplete;
        }
    }

    pub(crate) fn finish(mut self) -> NativeScheduleReceipt {
        if self.status == ReceiptStatus::Complete
            && (!self.open.is_empty()
                || !self.retained_events.is_empty()
                || self.active_retained.is_some())
        {
            self.status = ReceiptStatus::Incomplete;
        }
        if self.status == ReceiptStatus::Complete {
            if self.retained_endpoints.is_empty() {
                if !self.retired.is_empty() {
                    self.compact_attempts();
                }
            } else if !self.retired.is_empty() {
                // Retiring a speculative invocation can also retire its
                // retained token. Do not relabel such mixed evidence until
                // the scheduler supplies exact token retirement.
                self.status = ReceiptStatus::Incomplete;
            } else {
                self.interleave_retention_proof();
                if self.status == ReceiptStatus::Complete {
                    self.compact_attempts();
                }
            }
        }
        NativeScheduleReceipt {
            schema_version: 1,
            status: self.status,
            coverage: vec![
                "loopInvocation",
                "iterationFrame",
                "scalarVersion",
                "scalarCarry",
                "geometryValue",
                "geometryControl",
                "transformation",
                "localScalar",
                "typedCarry",
                "generatedRow",
                "recordFields",
                "moduleDemand",
            ],
            events: self.events,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn empty_collection() -> (Value, PreparedForGroupIterations) {
        (
            json!({"id":"L","iterationSourceValueId":"values","iterationElementValueType":{"kind":"number"},"iterationElementType":{"kind":"number"}}),
            PreparedForGroupIterations {
                selected_record_source: None,
                member_reads: vec![],
                range_bounds: None,
                iteration_values: vec![],
                iteration_value_overrides: vec![],
                geometry_members: PreparedGeometryMembers::Ordinary(vec![]),
            },
        )
    }

    #[test]
    fn replay_retires_only_the_scheduler_selected_attempt() {
        let mut journal = ScheduleJournal::new();
        let (template, iterations) = empty_collection();
        for id in ["L", "Other", "L"] {
            let invocation =
                journal.enter_loop(&template, &json!({"id":id}), &[], "i", &iterations);
            journal.exit_loop(invocation, true);
            if id == "Other" {
                journal.retire_demand_attempt("L");
            }
        }
        let receipt = journal.finish();
        assert_eq!(receipt.status, ReceiptStatus::Complete);
        assert_eq!(receipt.events.len(), 4);
        assert!(
            matches!(&receipt.events[0], ScheduleEvent::LoopEnter { invocation_id: 0, runtime_for_group_id, .. } if runtime_for_group_id=="Other")
        );
        assert!(matches!(
            &receipt.events[3],
            ScheduleEvent::LoopExit {
                invocation_id: 2,
                completed: true
            }
        ));
    }

    #[test]
    fn explicit_empty_invocation_is_not_absence_and_missing_exit_is_incomplete() {
        let (owner, prepared) = empty_collection();
        let mut journal = ScheduleJournal::new();
        let id = journal.enter_loop(&owner, &owner, &[], "binding:iteration:L", &prepared);
        assert_eq!(id, Some(0));
        journal.exit_loop(id, true);
        let complete = journal.finish();
        assert_eq!(complete.status, ReceiptStatus::Complete);
        assert_eq!(complete.events.len(), 2);
        let mut journal = ScheduleJournal::new();
        journal.enter_loop(&owner, &owner, &[], "binding:iteration:L", &prepared);
        assert_eq!(journal.finish().status, ReceiptStatus::Incomplete);
    }

    #[test]
    fn overflow_is_explicit_and_never_issues_complete_evidence() {
        let owner = json!({"id":"L"});
        let prepared = PreparedForGroupIterations {
            selected_record_source: None,
            member_reads: vec![],
            range_bounds: Some([0.0, 1.0, 1.0]),
            iteration_values: vec![0.0, 1.0],
            iteration_value_overrides: vec![None, None],
            geometry_members: PreparedGeometryMembers::Ordinary(vec![None, None]),
        };
        let mut journal = ScheduleJournal::new();
        journal.members = MAX_MEMBERS - 1;
        assert!(journal
            .enter_loop(&owner, &owner, &[], "binding:iteration:L", &prepared)
            .is_none());
        let receipt = journal.finish();
        assert_eq!(receipt.status, ReceiptStatus::Overflow);
        assert!(receipt.events.is_empty());
    }
    fn retained_fixture() -> (ScheduleJournal, RetainedEventToken, usize, usize) {
        use super::super::generated_ordinal_rows::ScopedLoopCountReason;
        let prepared = PreparedForGroupIterations {
            selected_record_source: None,
            member_reads: vec![],
            range_bounds: Some([0.0, 0.0, 1.0]),
            iteration_values: vec![0.0],
            iteration_value_overrides: vec![None],
            geometry_members: PreparedGeometryMembers::Ordinary(vec![None]),
        };
        let two = PreparedForGroupIterations {
            selected_record_source: None,
            member_reads: vec![],
            range_bounds: Some([0.0, 1.0, 1.0]),
            iteration_values: vec![0.0, 1.0],
            iteration_value_overrides: vec![None, None],
            geometry_members: PreparedGeometryMembers::Ordinary(vec![None, None]),
        };
        let mut journal = ScheduleJournal::new();
        let root = journal
            .enter_loop(&json!({"id":"R"}), &json!({"id":"R"}), &[], "i", &prepared)
            .unwrap();
        journal.begin_iteration(0);
        let row = |template: &str,
                   runtime: &str,
                   owner: &str,
                   path: Vec<ForGroupGeneratedOccurrenceStep>| {
            super::super::types::ForGroupGeneratedRow {
                for_group_id: owner.into(),
                template_element_id: template.into(),
                generated_element_id: runtime.into(),
                iteration_index: 0,
                occurrence_path: path,
                variable_name: "i".into(),
                variable_value: 0.0,
                element_name: template.into(),
                element_type: "freePoint".into(),
            }
        };
        let root_path = vec![ForGroupGeneratedOccurrenceStep {
            template_for_group_id: "R".into(),
            iteration_index: 0,
        }];
        let scope = "M@R:0";
        let outer_runtime = "O@R:0";
        let inner_runtime = "L@O@R:0:0";
        let producer = "P@L@O@R:0:0:0";
        journal.generated_row(&row("M", scope, "R", root_path.clone()));
        let outer = journal
            .enter_loop(
                &json!({"id":"O"}),
                &json!({"id":outer_runtime}),
                &root_path,
                "n",
                &two,
            )
            .unwrap();
        journal.scoped_loop_count(ScopedLoopCountProof {
            scope: scope.into(),
            scope_template: "M".into(),
            template_loop: "O".into(),
            runtime_loop: outer_runtime.into(),
            parent_template_loop: None,
            parent_runtime_loop: None,
            parent_ordinal: None,
            count: Some(2),
            reason: ScopedLoopCountReason::Prepared,
            owned_templates: vec!["L".into()],
            occurrence_path: root_path.clone(),
        });
        journal.begin_iteration(0);
        let mut outer_path = root_path.clone();
        outer_path.push(ForGroupGeneratedOccurrenceStep {
            template_for_group_id: "O".into(),
            iteration_index: 0,
        });
        let inner = journal
            .enter_loop(
                &json!({"id":"L"}),
                &json!({"id":inner_runtime}),
                &outer_path,
                "j",
                &prepared,
            )
            .unwrap();
        journal.scoped_loop_count(ScopedLoopCountProof {
            scope: scope.into(),
            scope_template: "M".into(),
            template_loop: "L".into(),
            runtime_loop: inner_runtime.into(),
            parent_template_loop: Some("O".into()),
            parent_runtime_loop: Some(outer_runtime.into()),
            parent_ordinal: Some(0),
            count: Some(1),
            reason: ScopedLoopCountReason::Prepared,
            owned_templates: vec!["P".into()],
            occurrence_path: outer_path.clone(),
        });
        journal.begin_iteration(0);
        let mut inner_path = outer_path;
        inner_path.push(ForGroupGeneratedOccurrenceStep {
            template_for_group_id: "L".into(),
            iteration_index: 0,
        });
        journal.generated_row(&row("P", producer, inner_runtime, inner_path));
        journal.generated_element_outcome(producer, "P", GeneratedElementOutcome::Computed, None);
        let token = journal
            .retain_event(
                RetainedEndpoint::BindingVersion {
                    version_id: "v".into(),
                    binding_id: "N".into(),
                },
                4,
                scope,
                "P",
                producer,
                &super::super::generated_ordinal_rows::pending_test_receipt(scope, "P"),
                vec![],
                vec![],
            )
            .unwrap();
        journal.end_iteration(true);
        journal.exit_loop(Some(inner), true);
        journal.end_iteration(true);
        journal.begin_iteration(1);
        let mut second_path = root_path;
        second_path.push(ForGroupGeneratedOccurrenceStep {
            template_for_group_id: "O".into(),
            iteration_index: 1,
        });
        journal.scoped_loop_count(ScopedLoopCountProof {
            scope: scope.into(),
            scope_template: "M".into(),
            template_loop: "L".into(),
            runtime_loop: "L@O@R:0:1".into(),
            parent_template_loop: Some("O".into()),
            parent_runtime_loop: Some(outer_runtime.into()),
            parent_ordinal: Some(1),
            count: Some(0),
            reason: ScopedLoopCountReason::Inactive,
            owned_templates: vec!["P".into()],
            occurrence_path: second_path,
        });
        (journal, token, root, outer)
    }
    fn retained_version() -> Value {
        json!({"versionId":"v","statementId":"statement","bindingId":"N","status":"executed","evaluation":{"status":"ok","type":{"kind":"number"},"value":{"kind":"number","value":12}}})
    }

    #[test]
    fn retained_event_journals_original_closed_frame_after_actual_terminal_receipt() {
        let (mut journal, token, root, outer) = retained_fixture();
        let receipt = super::super::generated_ordinal_rows::terminal_test_receipt("M@R:0", "P", 1);
        assert!(journal.begin_retained_event(&token, &receipt, &[]));
        journal.binding_version(retained_version());
        journal.end_retained_event(&token, true);
        journal.end_iteration(true);
        journal.exit_loop(Some(outer), true);
        journal.end_iteration(true);
        journal.exit_loop(Some(root), true);
        let result = journal.finish();
        assert_eq!(result.status, ReceiptStatus::Complete);
        let original_id = result
            .events
            .iter()
            .find_map(|event| match event {
                ScheduleEvent::LoopEnter {
                    invocation_id,
                    runtime_for_group_id,
                    ..
                } if runtime_for_group_id == "L@O@R:0:0" => Some(*invocation_id),
                _ => None,
            })
            .unwrap();
        assert!(
            matches!(result.events.iter().find(|event|matches!(event,ScheduleEvent::BindingVersion{..})),
            Some(ScheduleEvent::BindingVersion{invocation_id,ordinal,..}) if *invocation_id==original_id && *ordinal==token.ordinal)
        );
    }

    #[test]
    fn retained_event_rejects_foreign_duplicate_and_incomplete_release() {
        for invalid in [
            "foreign",
            "duplicate",
            "unfinished",
            "wrong-version",
            "structural",
        ] {
            let (mut journal, token, root, outer) = retained_fixture();
            let receipt = super::super::generated_ordinal_rows::terminal_test_receipt(
                if invalid == "foreign" {
                    "other"
                } else {
                    "M@R:0"
                },
                "P",
                1,
            );
            if invalid == "foreign" {
                assert!(!journal.begin_retained_event(&token, &receipt, &[]));
            } else {
                assert!(journal.begin_retained_event(&token, &receipt, &[]));
                if invalid == "wrong-version" {
                    let mut version = retained_version();
                    version["versionId"] = json!("foreign");
                    journal.binding_version(version);
                } else if invalid == "structural" {
                    journal.end_iteration(true);
                } else {
                    journal.binding_version(retained_version());
                    if invalid == "duplicate" {
                        journal.end_retained_event(&token, true);
                        assert!(!journal.begin_retained_event(&token, &receipt, &[]));
                    }
                }
            }
            journal.end_iteration(true);
            journal.exit_loop(Some(outer), true);
            journal.end_iteration(true);
            journal.exit_loop(Some(root), true);
            assert_eq!(
                journal.finish().status,
                ReceiptStatus::Incomplete,
                "{invalid}"
            );
        }
    }
}
