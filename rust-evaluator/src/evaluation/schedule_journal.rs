//! Request-scoped schedule evidence. The ordinary geometry payload remains
//! the runtime publication; this journal observes actual scheduler entries
//! and exits before any output tables are serialized. No second evaluator.
use serde::Serialize;
use serde_json::Value;

use super::for_group::{PreparedForGroupIterations, PreparedGeometryMembers};
use super::scalars::scalar_evaluation_json;
use super::types::{
    element_id, ForGroupGeneratedOccurrenceStep, GeometryInputTarget, GeometryValueOccurrence,
    OptionalGeometryIterationMember,
};

const MAX_EVENTS: usize = 100_000;
const MAX_MEMBERS: usize = 100_000;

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

#[derive(Debug, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
enum ScheduleEvent {
    LoopEnter {
        invocation_id: usize,
        template_for_group_id: String,
        runtime_for_group_id: String,
        ancestor_occurrence_path: Vec<ForGroupGeneratedOccurrenceStep>,
        iteration_binding_id: String,
        source: IterationSource,
        members: Vec<IterationMember>,
    },
    LoopExit {
        invocation_id: usize,
        completed: bool,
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
        _ => MemberValue::UnsupportedTarget,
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
    members: usize,
    status: ReceiptStatus,
}

impl ScheduleJournal {
    pub(crate) fn new() -> Self {
        Self {
            events: Vec::new(),
            open: Vec::new(),
            members: 0,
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
        self.members += count;
        self.events.push(ScheduleEvent::LoopEnter {
            invocation_id,
            template_for_group_id: template_id,
            runtime_for_group_id: runtime_id,
            ancestor_occurrence_path: path.to_vec(),
            iteration_binding_id: iteration_binding_id.to_owned(),
            source,
            members,
        });
        self.open.push(OpenInvocation {
            id: invocation_id,
            count,
            next: 0,
            active: None,
        });
        Some(invocation_id)
    }

    fn push_event(&mut self, event: ScheduleEvent) {
        if self.status != ReceiptStatus::Complete {
            return;
        }
        if self.events.len() >= MAX_EVENTS {
            self.status = ReceiptStatus::Overflow;
            return;
        }
        self.events.push(event);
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

    pub(crate) fn binding_version(&mut self, version: Value) {
        if self.status != ReceiptStatus::Complete {
            return;
        }
        let Some((invocation_id, ordinal)) = self
            .open
            .last()
            .and_then(|open| open.active.map(|ordinal| (open.id, ordinal)))
        else {
            self.status = ReceiptStatus::Incomplete;
            return;
        };
        self.push_event(ScheduleEvent::BindingVersion {
            invocation_id,
            ordinal,
            version,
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

    pub(crate) fn finish(mut self) -> NativeScheduleReceipt {
        if self.status == ReceiptStatus::Complete && !self.open.is_empty() {
            self.status = ReceiptStatus::Incomplete;
        }
        NativeScheduleReceipt {
            schema_version: 1,
            status: self.status,
            coverage: vec![
                "loopInvocation",
                "iterationFrame",
                "scalarVersion",
                "scalarCarry",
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
                range_bounds: None,
                iteration_values: vec![],
                iteration_value_overrides: vec![],
                geometry_members: PreparedGeometryMembers::Ordinary(vec![]),
            },
        )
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
}
