//! Canonical roster for an authored ordinal: a generated Module call owns
//! its own nested loop occurrences. Root and static Module collections keep
//! their existing global/template roster.
use super::scalars::ScalarDocumentBindingResolver;
use super::types::{
    element_id, element_name, element_type, parent_group_id, EvaluationState,
    ForGroupGeneratedOccurrenceStep, ForGroupGeneratedRow, GeometryInputTarget,
};
use serde_json::Value;
use std::collections::{HashMap, HashSet};

fn scope_owner<'a>(
    state: &'a EvaluationState,
    template: &str,
    runtime_id: impl FnOnce(&str) -> Option<String>,
) -> Result<Option<(String, &'a ForGroupGeneratedRow)>, String> {
    let unavailable = || "evaluation-collection-index-unavailable".to_owned();
    let mut current = state
        .elements_by_id
        .get(template)
        .and_then(|index| state.elements.get(*index))
        .ok_or_else(unavailable)?;
    let mut seen = HashSet::new();
    let mut nearest_owner = None;
    let mut generated_owner = None;
    while let Some(parent) = parent_group_id(current) {
        if !seen.insert(parent.clone()) {
            return Err(unavailable());
        }
        current = state
            .elements_by_id
            .get(&parent)
            .and_then(|index| state.elements.get(*index))
            .ok_or_else(unavailable)?;
        match element_type(current) {
            Some("moduleInstance") if nearest_owner.is_none() => nearest_owner = Some(parent),
            Some("forGroup") if generated_owner.is_none() => {
                generated_owner = nearest_owner.clone()
            }
            _ => {}
        }
    }
    // A forGroup above the nearest Module (not its own inner loop) proves
    // that this call has generated occurrences. Root/static Module reads
    // need no extra scan of the generated roster.
    if let Some(owner) = generated_owner {
        let runtime = runtime_id(&owner).ok_or_else(unavailable)?;
        let row = state
            .scoped_generated_expected_counts
            .published_owner(&owner, &runtime, &state.for_group_generated_rows)
            .ok_or_else(unavailable)?;
        if row.occurrence_path.is_empty() {
            return Err(unavailable());
        }
        Ok(Some((owner, row)))
    } else {
        Ok(None)
    }
}

pub(crate) fn generated_ordinal_rows<'a>(
    state: &'a EvaluationState,
    resolver: &dyn ScalarDocumentBindingResolver,
    template: &str,
) -> Result<Vec<&'a ForGroupGeneratedRow>, String> {
    let scope = scope_owner(state, template, |owner| {
        resolver.current_geometry_element_id(owner)
    })?;
    let prefix = scope
        .as_ref()
        .map(|(_, row)| row.occurrence_path.as_slice());
    Ok(state
        .for_group_generated_rows
        .iter()
        .filter(|row| {
            row.template_element_id == template
                && prefix.as_ref().map_or(true, |path| {
                    row.occurrence_path.len() >= path.len()
                        && row.occurrence_path.iter().zip(path.iter()).all(|(a, b)| {
                            a.template_for_group_id == b.template_for_group_id
                                && a.iteration_index == b.iteration_index
                        })
                })
        })
        .collect())
}

pub(crate) fn implicit_geometry_ordinal_count(
    state: &EvaluationState,
    resolver: &dyn ScalarDocumentBindingResolver,
    template: &str,
    current_rows: usize,
) -> Result<ScopedCountReceipt, String> {
    Ok(
        match scope_owner(state, template, |owner| {
            resolver.current_geometry_element_id(owner)
        })? {
            Some((_, row)) => state
                .scoped_generated_expected_counts
                .receipt(&row.generated_element_id, template),
            None => ScopedCountReceipt::Complete(current_rows),
        },
    )
}

/// A loop-member singleton needs an actual cardinality receipt, rather than
/// the one row that might have been materialized by sparse selection.
pub(crate) fn loop_member_ordinal_count(
    state: &EvaluationState,
    resolver: &dyn ScalarDocumentBindingResolver,
    template: &str,
    current_rows: usize,
) -> Result<ScopedCountReceipt, String> {
    Ok(
        match scope_owner(state, template, |owner| {
            resolver.current_geometry_element_id(owner)
        })? {
            Some((_, row)) => state
                .scoped_generated_expected_counts
                .receipt(&row.generated_element_id, template),
            None => ScopedCountReceipt::Complete(
                state
                    .for_group_expected_occurrence_count_by_template_id
                    .get(template)
                    .copied()
                    .unwrap_or(current_rows),
            ),
        },
    )
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum ScopedLoopCountReason {
    Prepared,
    Inactive,
    InvalidRange,
    Failed,
}
impl ScopedLoopCountReason {
    pub(crate) fn preparation_error(receipt: ScopedCountReceipt) -> Self {
        if receipt == ScopedCountReceipt::Complete(0) {
            Self::InvalidRange
        } else {
            Self::Failed
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum ScopedCountReceipt {
    Pending,
    Failed,
    Complete(usize),
}

/// A scheduler can retain an event only while a known actual scope is
/// incomplete, not for an already settled or unknown unrelated scope.
pub(crate) struct PendingScopedCountReceipt {
    scope: String,
    template: String,
}
impl PendingScopedCountReceipt {
    pub(crate) fn matches(&self, scope: &str, template: &str) -> bool {
        self.scope == scope && self.template == template
    }
}

/// Terminal evidence can only be minted by the actual scope count ledger.
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TerminalScopedCountReceipt {
    scope: String,
    template: String,
    count: Option<usize>,
}
impl TerminalScopedCountReceipt {
    pub(crate) fn matches(&self, scope: &str, template: &str) -> bool {
        self.scope == scope && self.template == template
    }
    pub(crate) fn count(&self) -> Option<usize> {
        self.count
    }
}

#[derive(Clone, PartialEq, Eq)]
struct InvocationReceipt {
    count: ScopedCountReceipt,
    parent_frame: Option<(String, usize)>,
}

#[derive(Default)]
struct LoopCardinality {
    parent: Option<String>,
    invocations: HashMap<String, InvocationReceipt>,
    conflicted: bool,
}

#[derive(Default)]
struct Scope {
    loops: HashMap<String, LoopCardinality>,
    template_owners: HashMap<String, String>,
}

#[derive(Default)]
pub(crate) struct ScopedGeneratedExpectedCounts {
    scopes: HashMap<String, Scope>,
    // The row append path owns the index; duplicate runtime owners fail closed.
    published_module_owners: HashMap<String, Option<usize>>,
    retained: HashMap<String, Vec<RetainedSourceEvent>>,
    pending_consumers: HashSet<String>,
    ordered_waits: HashMap<String, Vec<ScopedOrdinalWait>>,
    source_waits: HashMap<String, ScopedOrdinalWait>,
    ordered_revision: usize,
}

impl ScopedGeneratedExpectedCounts {
    pub(crate) fn has_pending_waits(&self) -> bool {
        !self.source_waits.is_empty() || !self.ordered_waits.is_empty()
    }
    pub(crate) fn ordered_revision(&self) -> usize {
        self.ordered_revision
    }
    pub(crate) fn pending_waits(&self, key: &str) -> Vec<ScopedOrdinalWait> {
        if let Some(waits) = self.ordered_waits.get(key) {
            return waits.clone();
        }
        if let Some(id) = key.strip_prefix("element:") {
            if let Some(wait) = self.source_waits.get(id) {
                return vec![wait.clone()];
            }
        }
        vec![]
    }
    pub(crate) fn register_ordered_waits(&mut self, key: String, waits: Vec<ScopedOrdinalWait>) {
        self.ordered_waits.insert(key, waits);
        self.ordered_revision = self.ordered_revision.saturating_add(1);
    }
    pub(crate) fn remove_ordered_waits(&mut self, key: &str) {
        self.ordered_waits.remove(key);
        self.ordered_revision = self.ordered_revision.saturating_add(1);
    }
    pub(crate) fn ordered_wait_pending(&self, key: &str) -> bool {
        !self.pending_waits(key).is_empty()
    }
    pub(crate) fn has_pending_consumer(&self, id: &str) -> bool {
        self.pending_consumers.contains(id)
    }
    pub(crate) fn publish(&mut self, row: &ForGroupGeneratedRow, index: usize) {
        if row.element_type != "moduleInstance" {
            return;
        }
        let previous = self
            .published_module_owners
            .entry(row.generated_element_id.clone());
        use std::collections::hash_map::Entry;
        match previous {
            Entry::Occupied(mut entry) => {
                entry.insert(None);
            }
            Entry::Vacant(entry) => {
                entry.insert(Some(index));
            }
        }
    }
    fn published_owner<'a>(
        &self,
        template: &str,
        runtime: &str,
        rows: &'a [ForGroupGeneratedRow],
    ) -> Option<&'a ForGroupGeneratedRow> {
        let index = self.published_module_owners.get(runtime)?.as_ref()?;
        rows.get(*index).filter(|row| {
            row.template_element_id == template
                && row.generated_element_id == runtime
                && row.element_type == "moduleInstance"
        })
    }

    #[allow(clippy::too_many_arguments)] // Keep physical parent and exact count authority together.
    fn record(
        &mut self,
        scope: String,
        loop_template: &str,
        runtime: String,
        parent: Option<String>,
        count: ScopedCountReceipt,
        owned_templates: impl IntoIterator<Item = String>,
        parent_frame: Option<(String, usize)>,
    ) {
        let scope = self.scopes.entry(scope).or_default();
        let entry = scope
            .loops
            .entry(loop_template.to_owned())
            .or_insert_with(|| LoopCardinality {
                parent: parent.clone(),
                ..Default::default()
            });
        let receipt = InvocationReceipt {
            count,
            parent_frame,
        };
        if entry.parent != parent
            || parent.is_some() != receipt.parent_frame.is_some()
            || entry
                .invocations
                .get(&runtime)
                .is_some_and(|previous| previous != &receipt)
        {
            entry.conflicted = true;
        }
        let changed = entry.invocations.get(&runtime) != Some(&receipt);
        entry.invocations.insert(runtime, receipt);
        if changed {
            self.ordered_revision = self.ordered_revision.saturating_add(1);
        }

        for template in owned_templates {
            if let Some(previous) = scope
                .template_owners
                .get(&template)
                .filter(|previous| previous.as_str() != loop_template)
            {
                if let Some(loop_) = scope.loops.get_mut(previous) {
                    loop_.conflicted = true;
                }
                if let Some(loop_) = scope.loops.get_mut(loop_template) {
                    loop_.conflicted = true;
                }
            } else {
                scope
                    .template_owners
                    .insert(template, loop_template.to_owned());
            }
        }
    }

    pub(crate) fn pending_receipt(
        &self,
        scope: &str,
        template: &str,
    ) -> Option<PendingScopedCountReceipt> {
        if self
            .scopes
            .get(scope)?
            .template_owners
            .contains_key(template)
            && self.receipt(scope, template) == ScopedCountReceipt::Pending
        {
            Some(PendingScopedCountReceipt {
                scope: scope.into(),
                template: template.into(),
            })
        } else {
            None
        }
    }
    pub(crate) fn terminal_receipt(
        &self,
        scope: &str,
        template: &str,
    ) -> Option<TerminalScopedCountReceipt> {
        let count = match self.receipt(scope, template) {
            ScopedCountReceipt::Complete(count) => Some(count),
            ScopedCountReceipt::Failed => None,
            ScopedCountReceipt::Pending => return None,
        };
        Some(TerminalScopedCountReceipt {
            scope: scope.into(),
            template: template.into(),
            count,
        })
    }

    pub(crate) fn receipt(&self, scope: &str, template: &str) -> ScopedCountReceipt {
        let Some(scope) = self.scopes.get(scope) else {
            return ScopedCountReceipt::Pending;
        };
        let Some(owner) = scope.template_owners.get(template) else {
            return ScopedCountReceipt::Pending;
        };
        fn total(scope: &Scope, id: &str, seen: &mut HashSet<String>) -> ScopedCountReceipt {
            use ScopedCountReceipt::*;
            if !seen.insert(id.to_owned()) {
                return Failed;
            }
            let Some(loop_) = scope.loops.get(id) else {
                return Pending;
            };
            if loop_.conflicted {
                return Failed;
            }
            let expected = match loop_
                .parent
                .as_deref()
                .map(|parent| total(scope, parent, seen))
                .unwrap_or(Complete(1))
            {
                Complete(count) => count,
                unresolved => return unresolved,
            };
            if loop_.invocations.len() > expected {
                return Failed;
            }
            let mut covered = HashSet::new();
            let mut sum: usize = 0;
            for receipt in loop_.invocations.values() {
                if let Some(parent) = loop_.parent.as_ref() {
                    let Some((runtime, ordinal)) = receipt.parent_frame.as_ref() else {
                        return Failed;
                    };
                    let parent_count = scope
                        .loops
                        .get(parent)
                        .and_then(|loop_| loop_.invocations.get(runtime))
                        .map(|r| r.count);
                    if !parent_count
                        .is_some_and(|count| matches!(count, Complete(n) if *ordinal < n))
                        || !covered.insert((runtime, ordinal))
                    {
                        return Failed;
                    }
                }
                let Complete(count) = receipt.count else {
                    return receipt.count;
                };
                let Some(next) = sum.checked_add(count) else {
                    return Failed;
                };
                sum = next;
            }
            if loop_.invocations.len() == expected {
                Complete(sum)
            } else {
                Pending
            }
        }
        total(scope, owner, &mut HashSet::new())
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub(crate) struct ScopedOrdinalWait {
    pub(crate) scope: String,
    pub(crate) template: String,
    pub(crate) producer: String,
}

struct RetainedSourceEvent {
    consumer: Value,
    consumer_template: String,
    target_template: String,
    producer: String,
    source_order: f64,
    frame: HashMap<String, String>,
    path: Vec<ForGroupGeneratedOccurrenceStep>,
    local_variables: (HashMap<String, f64>, HashMap<String, String>),
    journal_token: Option<super::schedule_journal::RetainedEventToken>,
}

struct RetainedSourceResolver<'a>(&'a HashMap<String, String>);
impl ScalarDocumentBindingResolver for RetainedSourceResolver<'_> {
    fn current_geometry_element_id(&self, template: &str) -> Option<String> {
        self.0.get(template).cloned()
    }
    fn resolve_binding(
        &self,
        binding: &str,
        _: &EvaluationState,
    ) -> super::scalars::ScalarEvaluation {
        super::scalars::ScalarEvaluation::Error {
            r#type: super::scalars::ScalarType::Number,
            issue_code: "evaluation-binding-unavailable".into(),
            binding_id: Some(binding.into()),
            context: None,
        }
    }
}

/// A prepared source-only drawable has no remaining mutable scalar reads.
/// Retain only actual frame identity and its original order; the ordinary
/// materializer/evaluator will execute once when the scoped receipt closes.
pub(crate) fn retain_pending_source_leaf(
    state: &mut EvaluationState,
    element: &Value,
    template: &str,
    source_order: Option<f64>,
    frame: &HashMap<String, String>,
    path: &[ForGroupGeneratedOccurrenceStep],
    local_variables: &(HashMap<String, f64>, HashMap<String, String>),
) -> bool {
    let Some(source_order) = source_order else {
        return false;
    };
    if path.is_empty()
        || matches!(
            element_type(element),
            None | Some("text" | "group" | "forGroup" | "moduleInstance" | "conditionalGroup")
        )
        || !super::geometry_mutation_target_ids(element).is_empty()
    {
        return false;
    }
    let Some(parameters) = state
        .geometry_input_targets
        .get(template)
        .filter(|p| p.len() == 1)
    else {
        return false;
    };
    let Some((parameter, targets)) = parameters.iter().next() else {
        return false;
    };
    let [GeometryInputTarget::ForGroupOccurrence {
        template_element_id,
        target_source_order,
        geometry_type,
        point_key,
        index: None,
        ..
    }] = targets.as_slice()
    else {
        return false;
    };
    if element_type(element) == Some("materializedLine")
        && parameter == "source"
        && point_key.is_none()
        && matches!(geometry_type.as_str(), "line" | "path")
    {
        return false;
    }
    if *target_source_order >= source_order {
        return false;
    }
    let target_template = template_element_id.clone();
    let resolver = RetainedSourceResolver(frame);
    let Ok(Some((_, scope_row))) =
        scope_owner(state, &target_template, |owner| frame.get(owner).cloned())
    else {
        return false;
    };
    let scope = scope_row.generated_element_id.clone();
    if state
        .scoped_generated_expected_counts
        .receipt(&scope, &target_template)
        != ScopedCountReceipt::Pending
    {
        return false;
    }
    let Ok(rows) = generated_ordinal_rows(state, &resolver, &target_template) else {
        return false;
    };
    let [row] = rows.as_slice() else {
        return false;
    };
    if !state
        .computed_geometry
        .contains_key(&row.generated_element_id)
        && !state
            .scoped_generated_expected_counts
            .pending_consumers
            .contains(&row.generated_element_id)
    {
        return false;
    }
    let producer = row.generated_element_id.clone();
    let Some(consumer_id) = element_id(element) else {
        return false;
    };
    if !state
        .scoped_generated_expected_counts
        .pending_consumers
        .insert(consumer_id.clone())
    {
        return true;
    }
    state.scoped_generated_expected_counts.source_waits.insert(
        consumer_id.clone(),
        ScopedOrdinalWait {
            scope: scope.clone(),
            template: target_template.clone(),
            producer: producer.clone(),
        },
    );
    let pending_proof = state
        .scoped_generated_expected_counts
        .pending_receipt(&scope, &target_template);
    let journal_token = state.schedule_journal.as_mut().and_then(|journal| {
        pending_proof.as_ref().and_then(|proof| {
            journal.retain_event(
                super::schedule_journal::RetainedEndpoint::Element {
                    template_element_id: template.into(),
                    runtime_element_id: consumer_id.clone(),
                },
                source_order as usize,
                &scope,
                &target_template,
                &producer,
                proof,
                vec![],
                vec![],
            )
        })
    });
    state
        .scoped_generated_expected_counts
        .retained
        .entry(scope)
        .or_default()
        .push(RetainedSourceEvent {
            consumer: element.clone(),
            consumer_template: template.into(),
            target_template,
            producer,
            source_order,
            frame: frame.clone(),
            path: path.to_vec(),
            local_variables: local_variables.clone(),
            journal_token,
        });
    true
}

fn release_retained_sources(state: &mut EvaluationState, scope: &str, terminal: bool) {
    let Some(events) = state
        .scoped_generated_expected_counts
        .retained
        .remove(scope)
    else {
        return;
    };
    for mut event in events {
        let receipt = state
            .scoped_generated_expected_counts
            .receipt(scope, &event.target_template);
        if receipt == ScopedCountReceipt::Pending && !terminal {
            state
                .scoped_generated_expected_counts
                .retained
                .entry(scope.into())
                .or_default()
                .push(event);
            continue;
        }
        let Some(id) = element_id(&event.consumer) else {
            continue;
        };
        state
            .scoped_generated_expected_counts
            .pending_consumers
            .remove(&id);
        state
            .scoped_generated_expected_counts
            .source_waits
            .remove(&id);
        state.scoped_generated_expected_counts.ordered_revision = state
            .scoped_generated_expected_counts
            .ordered_revision
            .saturating_add(1);
        let consumer_identity = state.for_group_generated_rows.iter().any(|row| {
            row.generated_element_id == id
                && row.template_element_id == event.consumer_template
                && row.occurrence_path.len() == event.path.len()
                && row.occurrence_path.iter().zip(&event.path).all(|(a, b)| {
                    a.template_for_group_id == b.template_for_group_id
                        && a.iteration_index == b.iteration_index
                })
        });
        let resolver = RetainedSourceResolver(&event.frame);
        let unique = consumer_identity
            && receipt == ScopedCountReceipt::Complete(1)
            && generated_ordinal_rows(state, &resolver, &event.target_template).is_ok_and(|rows| {
                rows.len() == 1
                    && rows[0].generated_element_id == event.producer
                    && state.computed_geometry.contains_key(&event.producer)
            });
        let terminal_proof = state
            .scoped_generated_expected_counts
            .terminal_receipt(scope, &event.target_template);
        let journal_active = event
            .journal_token
            .as_ref()
            .zip(terminal_proof.as_ref())
            .is_some_and(|(token, proof)| {
                state
                    .schedule_journal
                    .as_mut()
                    .is_some_and(|journal| journal.begin_retained_event(token, proof, &[]))
            });
        let _reads = state.actual_reads.enter("element", &id);
        let error_start = state.errors.len();
        let mut observed = false;
        if unique {
            if let Err(error) =
                super::line_geometry_input::materialize_geometry_input_targets_for_runtime(
                    state,
                    &mut event.consumer,
                    &event.consumer_template,
                    &id,
                    Some(&resolver),
                    Some(event.source_order),
                    Some(&event.frame),
                )
            {
                state.errors.push(super::geometry_error(
                    &event.consumer,
                    format!(
                        "{} の geometry collection index を評価できません。({error})",
                        element_name(&event.consumer)
                    ),
                ));
            } else {
                if let Some(index) = state.elements_by_id.get(&id).copied() {
                    state.elements[index] = event.consumer.clone();
                }
                super::evaluate_element_by_type(
                    id.clone(),
                    event.consumer,
                    event.local_variables,
                    &mut HashMap::new(),
                    super::ConditionalGroupContext {
                        lookup_id: &event.consumer_template,
                        by_element_id: &HashMap::new(),
                        scalar_binding_resolver: None,
                        source_order: Some(event.source_order as usize),
                        geometry_element_ids: Some(&event.frame),
                    },
                    super::TextTemplateContext {
                        lookup_id: &event.consumer_template,
                        by_element_id: &HashMap::new(),
                        scalar_binding_resolver: None,
                        iteration_number: None,
                        raw_observer: None,
                    },
                    state,
                );
                observed = true;
            }
        } else {
            state.errors.push(super::geometry_error(&event.consumer, format!("{} の geometry collection index を評価できません。(evaluation-collection-index-unavailable)", element_name(&event.consumer))));
        }
        if journal_active {
            if let Some(journal) = state.schedule_journal.as_mut() {
                let completed =
                    state.errors.len() == error_start && state.computed_geometry.contains_key(&id);
                if !observed {
                    journal.generated_element_outcome(
                        &id,
                        &event.consumer_template,
                        super::schedule_journal::GeneratedElementOutcome::Failed,
                        None,
                    );
                }
                journal.end_retained_event(event.journal_token.as_ref().unwrap(), completed);
            }
        }
    }
}

pub(crate) fn fail_remaining_retained_sources(state: &mut EvaluationState) {
    let scopes = state
        .scoped_generated_expected_counts
        .retained
        .keys()
        .cloned()
        .collect::<Vec<_>>();
    for scope in scopes {
        release_retained_sources(state, &scope, true);
    }
}
#[allow(clippy::too_many_arguments)] // Record the complete actual loop invocation and its parent evidence.
pub(crate) fn record_scoped_generated_loop<I: IntoIterator<Item = String>>(
    state: &mut EvaluationState,
    template: &str,
    runtime: &str,
    frame: &HashMap<String, String>,
    path: &[ForGroupGeneratedOccurrenceStep],
    count: ScopedCountReceipt,
    reason: ScopedLoopCountReason,
    owned_templates: impl FnOnce() -> I,
) {
    let Ok(Some((owner, row))) = scope_owner(state, template, |id| frame.get(id).cloned()) else {
        return;
    };
    if frame.get(template).map(String::as_str) != Some(runtime) {
        return;
    }
    let runtime_owner = row.generated_element_id.clone();
    let mut parent = state
        .elements_by_id
        .get(template)
        .and_then(|index| state.elements.get(*index))
        .and_then(parent_group_id);
    let mut parent_loop = None;
    while let Some(id) = parent.clone() {
        if id == owner {
            break;
        }
        let Some(element) = state
            .elements_by_id
            .get(&id)
            .and_then(|index| state.elements.get(*index))
        else {
            return;
        };
        if element_type(element) == Some("forGroup") {
            parent_loop = Some(id);
            break;
        }
        parent = parent_group_id(element);
    }
    if parent_loop.is_none() && parent.as_deref() != Some(owner.as_str()) {
        return;
    }
    let parent_frame = if let Some(parent) = parent_loop.as_deref() {
        let Some(runtime_loop) = frame.get(parent) else {
            return;
        };
        let mut steps = path
            .iter()
            .filter(|step| step.template_for_group_id == parent);
        let Some(step) = steps.next() else {
            return;
        };
        if steps.next().is_some() {
            return;
        }
        Some((runtime_loop.clone(), step.iteration_index))
    } else {
        None
    };
    let owned_templates: Vec<String> = owned_templates().into_iter().collect();
    if let Some(journal) = state.schedule_journal.as_mut() {
        journal.scoped_loop_count(super::schedule_journal::ScopedLoopCountProof {
            scope: runtime_owner.clone(),
            scope_template: owner,
            template_loop: template.into(),
            runtime_loop: runtime.into(),
            parent_template_loop: parent_loop.clone(),
            parent_runtime_loop: parent_frame.as_ref().map(|(id, _)| id.clone()),
            parent_ordinal: parent_frame.as_ref().map(|(_, ordinal)| *ordinal),
            count: match count {
                ScopedCountReceipt::Complete(count) => Some(count),
                _ => None,
            },
            reason,
            owned_templates: owned_templates.clone(),
            occurrence_path: path.to_vec(),
        });
    }
    state.scoped_generated_expected_counts.record(
        runtime_owner.clone(),
        template,
        runtime.to_owned(),
        parent_loop,
        count,
        owned_templates,
        parent_frame,
    );
    release_retained_sources(state, &runtime_owner, false);
}

#[cfg(test)]
pub(crate) fn pending_test_receipt(scope: &str, template: &str) -> PendingScopedCountReceipt {
    let mut counts = ScopedGeneratedExpectedCounts::default();
    counts.record(
        scope.into(),
        "outer",
        "outerRuntime".into(),
        None,
        ScopedCountReceipt::Complete(2),
        vec![],
        None,
    );
    counts.record(
        scope.into(),
        "child",
        "first".into(),
        Some("outer".into()),
        ScopedCountReceipt::Complete(1),
        vec![template.into()],
        Some(("outerRuntime".into(), 0)),
    );
    counts.pending_receipt(scope, template).unwrap()
}
#[cfg(test)]
pub(crate) fn terminal_test_receipt(
    scope: &str,
    template: &str,
    count: usize,
) -> TerminalScopedCountReceipt {
    let mut counts = ScopedGeneratedExpectedCounts::default();
    counts.record(
        scope.into(),
        "L",
        "runtime".into(),
        None,
        ScopedCountReceipt::Complete(count),
        vec![template.into()],
        None,
    );
    counts.terminal_receipt(scope, template).unwrap()
}

#[cfg(test)]
mod tests {
    use super::{ScopedCountReceipt::*, ScopedGeneratedExpectedCounts};
    #[test]
    fn actual_scope_receipts_wait_for_future_invocation_and_keep_owners_separate() {
        let mut counts = ScopedGeneratedExpectedCounts::default();
        for scope in ["a", "b"] {
            counts.record(
                scope.into(),
                "outer",
                format!("{scope}outer"),
                None,
                Complete(2),
                vec![],
                None,
            );
            counts.record(
                scope.into(),
                "inner",
                format!("{scope}first"),
                Some("outer".into()),
                Complete(1),
                vec!["point".into()],
                Some((format!("{scope}outer"), 0)),
            );
            assert_eq!(counts.receipt(scope, "point"), Pending);
        }
        counts.record(
            "a".into(),
            "inner",
            "asecond".into(),
            Some("outer".into()),
            Complete(0),
            vec!["point".into()],
            Some(("aouter".into(), 1)),
        );
        assert_eq!(counts.receipt("a", "point"), Complete(1));
        assert_eq!(counts.receipt("b", "point"), Pending);
        counts.record(
            "b".into(),
            "inner",
            "bsecond".into(),
            Some("outer".into()),
            Complete(1),
            vec!["point".into()],
            Some(("bouter".into(), 1)),
        );
        assert_eq!(counts.receipt("b", "point"), Complete(2));
    }

    #[test]
    fn failed_conflicting_and_foreign_receipts_cannot_prove_count() {
        let mut counts = ScopedGeneratedExpectedCounts::default();
        for scope in ["failed", "conflict", "foreign"] {
            counts.record(
                scope.into(),
                "outer",
                format!("{scope}outer"),
                None,
                Complete(2),
                vec![],
                None,
            );
            counts.record(
                scope.into(),
                "inner",
                format!("{scope}first"),
                Some("outer".into()),
                Complete(1),
                vec!["point".into()],
                Some((format!("{scope}outer"), 0)),
            );
        }
        counts.record(
            "failed".into(),
            "inner",
            "second".into(),
            Some("outer".into()),
            Failed,
            vec!["point".into()],
            Some(("failedouter".into(), 1)),
        );
        counts.record(
            "conflict".into(),
            "inner",
            "conflictfirst".into(),
            Some("outer".into()),
            Complete(0),
            vec!["point".into()],
            Some(("conflictouter".into(), 0)),
        );
        counts.record(
            "foreign".into(),
            "inner",
            "second".into(),
            Some("outer".into()),
            Complete(0),
            vec!["point".into()],
            Some(("failedouter".into(), 1)),
        );
        for scope in ["failed", "conflict", "foreign"] {
            assert_eq!(counts.receipt(scope, "point"), Failed);
        }
    }
}
