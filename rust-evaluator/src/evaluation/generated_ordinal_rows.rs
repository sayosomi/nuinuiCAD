//! Canonical roster for an authored ordinal: a generated Module call owns
//! its own nested loop occurrences. Root and static Module collections keep
//! their existing global/template roster.
use super::scalars::ScalarDocumentBindingResolver;
use super::types::{element_type, parent_group_id, EvaluationState, ForGroupGeneratedRow};
use std::collections::HashSet;

pub(crate) fn generated_ordinal_rows<'a>(
    state: &'a EvaluationState,
    resolver: &dyn ScalarDocumentBindingResolver,
    template: &str,
) -> Result<Vec<&'a ForGroupGeneratedRow>, String> {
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
    let prefix = if let Some(owner) = generated_owner {
        let runtime = resolver
            .current_geometry_element_id(&owner)
            .ok_or_else(unavailable)?;
        let mut matches = state.for_group_generated_rows.iter().filter(|row| {
            row.template_element_id == owner
                && row.generated_element_id == runtime
                && row.element_type == "moduleInstance"
        });
        let row = matches.next().ok_or_else(unavailable)?;
        if matches.next().is_some() || row.occurrence_path.is_empty() {
            return Err(unavailable());
        }
        Some(row.occurrence_path.as_slice())
    } else {
        None
    };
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
