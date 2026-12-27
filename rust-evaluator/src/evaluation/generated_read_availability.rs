//! Shared, request-local authority for generated reads whose independent
//! producer was evaluated by the dependency scheduler before its authored
//! statement position. The ordinary source-order gate remains authoritative
//! for a shared ordered frame and any unproved read.
use super::{
    conditional_dependency_runtime::{
        encode_identity_tuple, ConditionalDependencyGraph, GeneratedReadPrerequisite,
    },
    types::{
        element_id, element_type, parent_group_id, ForGroupGeneratedRow,
        GeneratedReadBindingOwnershipInput, ModuleMaterializationSnapshotInput,
    },
    ElementId,
};
use serde_json::Value;
use std::{
    cell::RefCell,
    collections::{HashMap, HashSet},
    rc::Rc,
};

#[derive(Clone, Default)]
pub(crate) struct GeneratedReadAvailability(Option<Rc<RefCell<Authority>>>);

struct Authority {
    /// Complete decoded scope census, not runtime-ID spellings.
    consumers: HashMap<String, Option<ElementId>>,
    template_groups: HashMap<ElementId, ElementId>,
    template_instances: HashMap<ElementId, ElementId>,
    active: HashMap<(String, ElementId), Vec<GeneratedReadPrerequisite>>,
    producer_groups: HashSet<ElementId>,
    completed_groups: HashSet<ElementId>,
    excluded_instances: HashSet<ElementId>,
    current_consumer: Option<String>,
}

pub(crate) struct GeneratedReadScope {
    authority: GeneratedReadAvailability,
    previous: Option<String>,
}
impl Drop for GeneratedReadScope {
    fn drop(&mut self) {
        if let Some(authority) = &self.authority.0 {
            authority.borrow_mut().current_consumer = self.previous.take();
        }
    }
}

/// Exact static Module ancestry. ForGroup ancestors outside the producer
/// instance require their own occurrence proof and are not admitted here.
fn ancestry<'a>(
    id: &str,
    elements: &HashMap<ElementId, &'a Value>,
    snapshots: &HashMap<ElementId, &'a ModuleMaterializationSnapshotInput>,
) -> Option<(Option<ElementId>, Vec<ElementId>, bool)> {
    let mut current = elements.get(id).copied()?;
    let mut ancestors = HashSet::new();
    let mut modules = Vec::new();
    let mut loops = Vec::new();
    let mut loops_above_module = false;
    while let Some(parent) = parent_group_id(current) {
        if !ancestors.insert(parent.clone()) {
            return None;
        }
        current = elements.get(&parent).copied()?;
        match element_type(current) {
            Some("moduleInstance") => {
                if !snapshots.contains_key(&parent) {
                    return None;
                }
                modules.push(parent);
            }
            Some("forGroup") => {
                if modules.is_empty() {
                    loops.push(parent);
                } else {
                    loops_above_module = true;
                }
            }
            Some("group" | "conditionalGroup") => {}
            _ => return None,
        }
    }
    for (depth, id) in modules.iter().rev().enumerate() {
        let path = &snapshots.get(id)?.instance_path;
        if path.len() != depth + 1 {
            return None;
        }
        if depth > 0 {
            let ancestor = &snapshots
                .get(&modules[modules.len() - depth])?
                .instance_path;
            if !path.starts_with(ancestor) {
                return None;
            }
        }
    }
    Some((modules.first().cloned(), loops, loops_above_module))
}

impl GeneratedReadAvailability {
    pub(super) fn new(
        elements: &[Value],
        snapshots: &[ModuleMaterializationSnapshotInput],
        ownership: Option<&GeneratedReadBindingOwnershipInput>,
        known_bindings: &HashSet<String>,
        ordered_bindings: &HashSet<String>,
        binding_scopes: &HashMap<String, Option<String>>,
    ) -> Self {
        let Some(ownership) = ownership else {
            return Self::default();
        };
        let element_index = elements
            .iter()
            .filter_map(|element| element_id(element).map(|id| (id, element)))
            .collect::<HashMap<_, _>>();
        if element_index.len() != elements.len() {
            return Self::default();
        }
        let snapshot_index = snapshots
            .iter()
            .map(|snapshot| (snapshot.instance_id.clone(), snapshot))
            .collect::<HashMap<_, _>>();
        if snapshot_index.len() != snapshots.len()
            || snapshots
                .iter()
                .map(|snapshot| &snapshot.instance_path)
                .collect::<HashSet<_>>()
                .len()
                != snapshots.len()
            || snapshots.iter().any(|snapshot| {
                snapshot.instance_path.is_empty()
                    || element_index
                        .get(&snapshot.instance_id)
                        .and_then(|element| element_type(element))
                        != Some("moduleInstance")
            })
        {
            return Self::default();
        }
        let mut partition = HashMap::<String, Option<ElementId>>::new();
        for root in &ownership.root_binding_ids {
            if partition.insert(root.clone(), None).is_some() {
                return Self::default();
            }
        }
        for owner in &ownership.binding_owners {
            if !snapshot_index.contains_key(&owner.instance_id)
                || partition
                    .insert(owner.binding_id.clone(), Some(owner.instance_id.clone()))
                    .is_some()
            {
                return Self::default();
            }
        }
        if partition.keys().cloned().collect::<HashSet<_>>() != *known_bindings {
            return Self::default();
        }
        let mut template_groups = HashMap::new();
        let mut template_instances = HashMap::new();
        let mut consumers = HashMap::new();
        let mut static_instances = HashSet::new();
        for snapshot in snapshots {
            if ancestry(&snapshot.instance_id, &element_index, &snapshot_index)
                .is_some_and(|(_, loops, above)| loops.is_empty() && !above)
            {
                static_instances.insert(snapshot.instance_id.clone());
            }
        }
        for (id, element) in &element_index {
            let Some((instance, loops, above)) = ancestry(id, &element_index, &snapshot_index)
            else {
                continue;
            };
            if loops.is_empty() && !above && element_type(element) != Some("forGroup") {
                consumers.insert(format!("element:{id}"), instance.clone());
            }
            let Some(instance) = instance else {
                continue;
            };
            if above
                || !static_instances.contains(&instance)
                || matches!(
                    element_type(element),
                    Some("group" | "conditionalGroup" | "forGroup" | "moduleInstance")
                )
            {
                continue;
            }
            let Some(group) = loops.last() else {
                continue;
            };
            if !snapshot_index
                .get(&instance)
                .is_some_and(|snapshot| snapshot.descendant_ids.iter().any(|member| member == id))
            {
                continue;
            }
            template_groups.insert(id.clone(), group.clone());
            template_instances.insert(id.clone(), instance);
        }
        if template_groups.is_empty() {
            return Self::default();
        }
        for (id, instance) in partition {
            if ordered_bindings.contains(&id)
                || instance
                    .as_ref()
                    .is_some_and(|owner| !static_instances.contains(owner))
            {
                continue;
            }
            // Verify the existing decoded lexical scope against the proposed
            // materialized owner. Match a canonical encoded snapshot path,
            // never a binding ID, and require one complete remaining source
            // scope field. A root declaration cannot masquerade as a Module.
            let Some(Some(scope)) = binding_scopes.get(&id) else {
                continue;
            };
            let verified_owner = if let Some(encoded) = scope.strip_prefix("module-instance-scope:")
            {
                let matching = snapshots
                    .iter()
                    .filter(|snapshot| {
                        let prefix = encode_identity_tuple(&snapshot.instance_path);
                        let Some(rest) = encoded.strip_prefix(&prefix) else {
                            return false;
                        };
                        let Some((length, source_scope)) = rest.split_once(':') else {
                            return false;
                        };
                        length.parse::<usize>().ok() == Some(source_scope.encode_utf16().count())
                            && !source_scope.is_empty()
                    })
                    .map(|snapshot| snapshot.instance_id.clone())
                    .collect::<Vec<_>>();
                if matching.len() != 1 {
                    continue;
                }
                Some(matching[0].clone())
            } else {
                None
            };
            if verified_owner != instance {
                continue;
            }
            consumers.insert(format!("binding:{id}"), instance);
        }
        let producer_groups = template_groups.values().cloned().collect();
        Self(Some(Rc::new(RefCell::new(Authority {
            consumers,
            template_groups,
            template_instances,
            active: HashMap::new(),
            producer_groups,
            completed_groups: HashSet::new(),
            excluded_instances: HashSet::new(),
            current_consumer: None,
        }))))
    }
    pub(super) fn refresh(
        &self,
        graph: &ConditionalDependencyGraph,
        facts: &HashMap<String, String>,
    ) {
        let Some(authority) = &self.0 else {
            return;
        };
        let mut authority = authority.borrow_mut();
        let candidates = graph.generated_read_prerequisites(&authority.template_groups, facts);
        authority.active.clear();
        for candidate in candidates {
            let Some(consumer) = authority.consumers.get(&candidate.consumer) else {
                continue;
            };
            let Some(producer) = authority.template_instances.get(&candidate.template_id) else {
                continue;
            };
            if consumer.as_ref() == Some(producer) {
                continue;
            }
            authority
                .active
                .entry((candidate.consumer.clone(), candidate.template_id.clone()))
                .or_default()
                .push(candidate);
        }
    }
    pub(crate) fn enter_element(&self, id: &str) -> GeneratedReadScope {
        self.enter(self.0.as_ref().map(|_| format!("element:{id}")))
    }
    pub(crate) fn enter_binding(&self, id: &str) -> GeneratedReadScope {
        self.enter(self.0.as_ref().map(|_| format!("binding:{id}")))
    }
    pub(crate) fn suspend(&self) -> GeneratedReadScope {
        self.enter(None)
    }
    fn enter(&self, id: Option<String>) -> GeneratedReadScope {
        let previous = self.0.as_ref().and_then(|authority| {
            let mut authority = authority.borrow_mut();
            let next = id.filter(|id| authority.consumers.contains_key(id));
            std::mem::replace(&mut authority.current_consumer, next)
        });
        GeneratedReadScope {
            authority: self.clone(),
            previous,
        }
    }
    pub(super) fn complete_group(&self, id: &str) {
        if let Some(authority) = &self.0 {
            let mut authority = authority.borrow_mut();
            if authority.producer_groups.contains(id) {
                authority.completed_groups.insert(id.to_owned());
            }
        }
    }
    pub(super) fn retire_group(&self, id: &str) {
        if let Some(authority) = &self.0 {
            authority.borrow_mut().completed_groups.remove(id);
        }
    }
    pub(super) fn exclude_instance(&self, id: &str) {
        if let Some(authority) = &self.0 {
            authority
                .borrow_mut()
                .excluded_instances
                .insert(id.to_owned());
        }
    }
    pub(crate) fn may_read(&self, template: &str, stage: &[String]) -> bool {
        self.with_prerequisites(template, stage, |_, _| true)
    }
    pub(crate) fn allows_row(
        &self,
        template: &str,
        stage: &[String],
        row: &ForGroupGeneratedRow,
        ordinal: usize,
    ) -> bool {
        self.with_prerequisites(template, stage, |_, prerequisite| {
            row.template_element_id == template
                && row
                    .occurrence_path
                    .first()
                    .is_some_and(|step| step.template_for_group_id == prerequisite.group_id)
                && prerequisite
                    .ordinals
                    .as_ref()
                    .map_or(true, |ordinals| ordinals.contains(&ordinal))
        })
    }
    fn with_prerequisites(
        &self,
        template: &str,
        stage: &[String],
        accept: impl Fn(&Authority, &GeneratedReadPrerequisite) -> bool,
    ) -> bool {
        let Some(authority) = &self.0 else {
            return false;
        };
        let authority = authority.borrow();
        let Some(consumer) = &authority.current_consumer else {
            return false;
        };
        authority
            .active
            .get(&(consumer.clone(), template.to_owned()))
            .is_some_and(|prerequisites| {
                prerequisites.iter().any(|prerequisite| {
                    (prerequisite.stage_path == stage
                        || (stage.is_empty() && prerequisite.stage_path.as_slice() == ["final"]))
                        && authority.completed_groups.contains(&prerequisite.group_id)
                        && authority
                            .template_instances
                            .get(template)
                            .is_some_and(|instance| {
                                !authority.excluded_instances.contains(instance)
                            })
                        && accept(&authority, prerequisite)
                })
            })
    }
}
