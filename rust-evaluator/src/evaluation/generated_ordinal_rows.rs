//! Canonical roster for an authored ordinal: a generated Module call owns
//! its own nested loop occurrences. Root and static Module collections keep
//! their existing global/template roster.
use super::scalars::ScalarDocumentBindingResolver;
use super::types::{
    element_type, parent_group_id, EvaluationState, ForGroupGeneratedOccurrenceStep,
    ForGroupGeneratedRow,
};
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

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum ScopedCountReceipt {
    Pending,
    Failed,
    Complete(usize),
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
}

impl ScopedGeneratedExpectedCounts {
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

    fn record(
        &mut self,
        scope: String,
        loop_template: &str,
        runtime: String,
        parent: Option<String>,
        count: ScopedCountReceipt,
        owned_templates: Vec<String>,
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
        entry.invocations.insert(runtime, receipt);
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

pub(crate) fn record_scoped_generated_loop(
    state: &mut EvaluationState,
    template: &str,
    runtime: &str,
    frame: &HashMap<String, String>,
    path: &[ForGroupGeneratedOccurrenceStep],
    count: ScopedCountReceipt,
    owned_templates: Vec<String>,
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
    state.scoped_generated_expected_counts.record(
        runtime_owner,
        template,
        runtime.to_owned(),
        parent_loop,
        count,
        owned_templates,
        parent_frame,
    );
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
