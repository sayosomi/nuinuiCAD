//! Calculation-only call demand is a projection of the canonical graph.
//! This owner neither evaluates geometry nor orders scheduler work.
use std::cell::RefCell;
use std::collections::{BTreeSet, HashMap, HashSet};
use std::sync::Arc;

use super::conditional_dependency_runtime::{
    geometry_value_endpoint_id, ConditionalDependencyGraph, ModuleCarryPhase, ModuleDemandIndex,
    ModuleDemandProjection, ModuleDemandScope,
};
use super::geometry_value_runtime::GeometryValueProgramEntry;
use super::scalars::{
    ScalarDocumentBindingResolver, ScalarEvaluation, ValidatedBindingVersions,
    ValidatedScalarProgram,
};
use super::types::{
    element_id, ElementId, EvaluationState, ForGroupGeneratedOccurrenceStep, ForGroupGeneratedRow,
    ModuleMaterializationSnapshotInput,
};

/// Shared decoded executable binding census; not a name or ID-prefix lookup.
pub(super) fn executable_binding_ids(
    binding_versions: Option<&ValidatedBindingVersions>,
    scalar_program: Option<&ValidatedScalarProgram>,
) -> HashSet<String> {
    if let Some(versions) = binding_versions {
        versions
            .binding_ids
            .iter()
            .cloned()
            .chain(
                versions
                    .for_group_owners_by_element_id
                    .values()
                    .map(|owner| owner.iteration_binding_id.clone()),
            )
            .collect::<HashSet<_>>()
    } else if let Some(program) = scalar_program {
        program
            .statements
            .iter()
            .flat_map(|row| {
                std::iter::once(row.binding_id.clone())
                    .chain(row.iteration_owner_binding_id.clone())
            })
            .collect()
    } else {
        HashSet::new()
    }
}

/// Validate scope against the actual materialized input, not a textual
/// prefix of generated ids. Compiler-only sparse transport is never silently
/// treated as ordinary evaluation when its identity proof is missing.
pub(super) fn validate_scope(
    scope: &ModuleDemandScope,
    snapshots: &[ModuleMaterializationSnapshotInput],
    elements: &[serde_json::Value],
    binding_versions: Option<&ValidatedBindingVersions>,
    scalar_program: Option<&ValidatedScalarProgram>,
) -> Result<(), String> {
    let mut by_id = HashMap::new();
    let mut by_path = HashMap::new();
    let module_ids = elements
        .iter()
        .filter(|element| element.get("type").and_then(|v| v.as_str()) == Some("moduleInstance"))
        .filter_map(element_id)
        .collect::<HashSet<_>>();
    for snapshot in snapshots {
        if snapshot.instance_path.is_empty()
            || !module_ids.contains(&snapshot.instance_id)
            || by_id
                .insert(snapshot.instance_id.as_str(), snapshot)
                .is_some()
            || by_path
                .insert(snapshot.instance_path.as_slice(), snapshot)
                .is_some()
        {
            return Err("unproved calculation-only module snapshot".into());
        }
    }
    for id in &scope.sparse_instance_ids {
        let Some(snapshot) = by_id.get(id.as_str()) else {
            return Err("unknown calculation-only module instance".into());
        };
        if snapshots.iter().any(|child| {
            child.instance_path.starts_with(&snapshot.instance_path)
                && !scope.sparse_instance_ids.contains(&child.instance_id)
        }) {
            return Err("incomplete calculation-only descendant scope".into());
        }
    }
    let known = executable_binding_ids(binding_versions, scalar_program);
    let classified = scope
        .binding_owners
        .keys()
        .cloned()
        .chain(scope.ordinary_binding_ids.iter().cloned())
        .collect::<HashSet<_>>();
    if known != classified {
        return Err("incomplete calculation-only runtime binding partition".into());
    }
    // The actual parent graph supplies the nearest Module execution owner,
    // including control containers omitted by the geometry snapshot roster.
    let parent_by_id = elements
        .iter()
        .filter_map(|element| {
            Some((
                element_id(element)?,
                super::types::parent_group_id(element)?,
            ))
        })
        .collect::<HashMap<_, _>>();
    let module_owner_for = |element: &str| {
        let mut seen = HashSet::new();
        let mut parent = parent_by_id.get(element);
        while let Some(id) = parent {
            if !seen.insert(id) {
                break;
            }
            if module_ids.contains(id) {
                return Some(id.clone());
            }
            parent = parent_by_id.get(id);
        }
        None
    };
    let mut expected = HashMap::new();
    let mut expected_ordinary_owners: HashMap<String, Option<ElementId>> = HashMap::new();
    let mut optional = HashMap::new();
    let mut collection_values = HashMap::new();
    if let Some(versions) = binding_versions {
        for (element, owner) in &versions.for_group_owners_by_element_id {
            if let Some(plan) = versions.immutable_for_groups.get(&owner.owner_statement_id) {
                for binding in plan
                    .carries
                    .iter()
                    .map(|carry| &carry.binding_id)
                    .chain(plan.geometry_carries.iter().map(|carry| &carry.binding_id))
                {
                    if scope.binding_owners.contains_key(binding) {
                        expected.insert(binding.clone(), element.clone());
                    }
                }
                // An ordinary authored loop has its own exact plan, never an
                // invented sparse-instance identity. Module-owned loops remain
                // subject to the existing sparse binding partition.
                for carry in &plan.carries {
                    if scope.ordinary_binding_ids.contains(&carry.binding_id) {
                        expected.insert(carry.binding_id.clone(), element.clone());
                        expected_ordinary_owners
                            .insert(carry.binding_id.clone(), module_owner_for(element));
                    }
                }
                for carry in &plan.collection_carries {
                    collection_values
                        .insert(carry.binding_id.clone(), carry.collection_value_id.clone());
                }
                for carry in &plan.geometry_collection_carries {
                    collection_values
                        .insert(carry.binding_id.clone(), carry.collection_value_id.clone());
                }
                for binding in plan
                    .collection_carries
                    .iter()
                    .map(|carry| &carry.binding_id)
                    .chain(
                        plan.geometry_collection_carries
                            .iter()
                            .map(|carry| &carry.binding_id),
                    )
                {
                    if scope.binding_owners.contains_key(binding) {
                        optional.insert(binding.clone(), element.clone());
                    }
                }
            }
        }
    }
    let mut supplied = HashMap::new();
    for phase in &scope.carry_phases {
        if phase.collection_access.as_ref().is_some_and(|access| {
            collection_values.get(&phase.binding_id) != Some(&access.value_id)
        }) {
            return Err("unproved collection carry phase value identity".into());
        }
        if expected.get(&phase.binding_id) == Some(&phase.owner_element_id) {
            let ordinary_owner = expected_ordinary_owners.get(&phase.binding_id);
            if ordinary_owner
                .is_some_and(|owner| !phase.scalar_carry || owner != &phase.instance_id)
                || ordinary_owner.is_none() && phase.instance_id.is_none()
                || phase.access_endpoint_id != format!("binding:{}", phase.binding_id)
                || supplied
                    .insert(phase.binding_id.clone(), phase.owner_element_id.clone())
                    .is_some()
            {
                return Err("invalid scalar or geometry carry phase".into());
            }
        } else if optional.get(&phase.binding_id) != Some(&phase.owner_element_id) {
            return Err("unknown calculation-only collection carry phase".into());
        }
    }
    if supplied != expected {
        return Err("incomplete calculation-only carry phase ownership".into());
    }
    Ok(())
}

struct NestedFrameDemand {
    template: ElementId,
    leaf_owner: ElementId,
    root_owner: ElementId,
    ordinal: usize,
    controllers: HashSet<String>,
    ancestors: HashSet<ElementId>,
    endpoints: HashSet<String>,
    capture_template: Option<ElementId>,
}
fn occurrence_path_has_prefix(
    path: &[ForGroupGeneratedOccurrenceStep],
    prefix: &[ForGroupGeneratedOccurrenceStep],
) -> bool {
    path.len() >= prefix.len()
        && path.iter().zip(prefix).all(|(a, b)| {
            a.template_for_group_id == b.template_for_group_id
                && a.iteration_index == b.iteration_index
        })
}
#[derive(Clone)]
struct CarryExecutionScope {
    template: ElementId,
    count: usize,
    parent: Option<(ElementId, usize)>,
}
pub(super) struct ModuleDemandExecution {
    pub(super) sparse_instance_ids: HashSet<ElementId>,
    sparse_elements: HashSet<ElementId>,
    failed_generated_calls: RefCell<HashSet<ElementId>>,
    sparse_values: HashSet<String>,
    sparse_bindings: HashSet<String>,
    atomic_global_bindings: HashSet<String>,
    scalar_carry_ids: HashSet<String>,
    atomic_demand_by_instance: HashMap<ElementId, BTreeSet<String>>,
    ordinary_value_roots: Vec<String>,
    query_endpoint_ids: Vec<String>,
    generated_query_frames: HashMap<ElementId, Vec<String>>,
    ordinary_binding_roots: Vec<(String, Vec<(ElementId, String)>)>,
    known_leaves: HashSet<String>,
    versions_by_binding: Vec<(String, String)>,
    projection: Option<ModuleDemandProjection>,
    previous_roots: Vec<String>,
    previous_branches: HashMap<String, String>,
    previous_conditional_groups: HashMap<ElementId, Option<&'static str>>,
    requested_instance_ids: HashSet<ElementId>,
    snapshot_members: HashMap<ElementId, Vec<ElementId>>,
    instance_paths: HashMap<ElementId, Vec<String>>,
    actual_reads: ActualReads,
    registered_rows: RefCell<HashSet<ElementId>>,
    binding_owners: HashMap<String, ElementId>,
    value_owner_paths: Vec<(String, Vec<String>)>,
    frame_demands: HashMap<ElementId, HashMap<usize, HashSet<String>>>,
    loop_member_capture_frames: HashMap<ElementId, HashMap<usize, HashSet<ElementId>>>,
    frame_module_owners: HashMap<ElementId, ElementId>,
    expanded_frame_demand_owners: Vec<ElementId>,
    frame_selections: HashMap<ElementId, HashMap<usize, HashMap<String, String>>>,
    pending_frame_controllers: HashMap<ElementId, HashMap<usize, HashSet<String>>>,
    pending_frame_indices: HashMap<ElementId, HashMap<usize, Vec<Arc<ModuleDemandIndex>>>>,
    frame_controller_ids: HashSet<String>,
    carry_bindings_by_owner: HashMap<ElementId, Vec<String>>,
    ordinary_carry_demand_owners: HashSet<ElementId>,
    carry_scopes: HashMap<ElementId, CarryExecutionScope>,
    binding_frame_owner: HashMap<String, ElementId>,
    frame_sparse_prerequisite_bindings: HashSet<String>,
    carry_scope_receipts: RefCell<Vec<(ElementId, CarryExecutionScope)>>,
    carry_phases_by_access: HashMap<String, ModuleCarryPhase>,
    carry_seed_bindings: HashMap<ElementId, HashSet<String>>,
    carry_next_bindings: HashMap<ElementId, HashMap<usize, HashSet<String>>>,
    carry_seed_prerequisites: HashMap<ElementId, HashSet<String>>,
    pending_seed_controllers: HashMap<ElementId, HashSet<String>>,
    pending_seed_indices: HashMap<ElementId, Vec<Arc<ModuleDemandIndex>>>,
    frame_dirty: bool,
    nested_frames: Vec<NestedFrameDemand>,
    frame_receipts: RefCell<Vec<(ElementId, usize, String, String)>>,
    changed_frame_owners: HashSet<ElementId>,
}

pub(crate) struct OrdinaryFrameDemand {
    pub(crate) endpoint_ids: HashSet<String>,
    inactive_elements: HashSet<ElementId>,
}
impl ModuleDemandExecution {
    pub(super) fn new(
        graph: &ConditionalDependencyGraph,
        scope: &ModuleDemandScope,
        snapshots: &[ModuleMaterializationSnapshotInput],
        elements: &[serde_json::Value],
        geometry_values: &[GeometryValueProgramEntry],
        binding_versions: Option<&ValidatedBindingVersions>,
        scalar_program: Option<&ValidatedScalarProgram>,
    ) -> Self {
        let sparse_instance_ids = scope.sparse_instance_ids.clone();
        let mut sparse_elements = sparse_instance_ids.clone();
        // The snapshot lists drawable geometry, not every execution owner.
        // Join the same materialized parent relation used by the evaluator.
        let mut children: HashMap<ElementId, Vec<ElementId>> = HashMap::new();
        for element in elements {
            if let (Some(parent), Some(id)) =
                (super::types::parent_group_id(element), element_id(element))
            {
                children.entry(parent).or_default().push(id);
            }
        }
        let mut pending = sparse_instance_ids.iter().cloned().collect::<Vec<_>>();
        let mut cursor = 0;
        while cursor < pending.len() {
            let owner = pending[cursor].clone();
            cursor += 1;
            for id in children.get(&owner).into_iter().flatten() {
                if sparse_elements.insert(id.clone()) {
                    pending.push(id.clone());
                }
            }
        }
        let mut sparse_paths = Vec::new();
        let mut snapshot_members = HashMap::new();
        let mut instance_paths = HashMap::new();
        for snapshot in snapshots {
            if sparse_instance_ids.contains(&snapshot.instance_id) {
                sparse_elements.extend(snapshot.descendant_ids.iter().cloned());
                sparse_paths.push(&snapshot.instance_path);
                snapshot_members.insert(
                    snapshot.instance_id.clone(),
                    snapshot.descendant_ids.clone(),
                );
                instance_paths.insert(snapshot.instance_id.clone(), snapshot.instance_path.clone());
            }
        }
        let sparse_bindings = scope.binding_owners.keys().cloned().collect::<HashSet<_>>();
        let mut sparse_values = HashSet::new();
        let mut ordinary_value_roots = Vec::new();
        let mut value_owner_paths = Vec::new();
        let mut known_leaves = HashSet::new();
        for entry in geometry_values {
            let id = geometry_value_endpoint_id(&entry.occurrence);
            known_leaves.insert(id.clone());
            if sparse_paths
                .iter()
                .any(|path| entry.occurrence.instance_path.starts_with(path))
            {
                value_owner_paths.push((id.clone(), entry.occurrence.instance_path.clone()));
                sparse_values.insert(id);
            } else if !entry.lazy {
                ordinary_value_roots.push(id);
            }
        }
        let eager_values = ordinary_value_roots
            .iter()
            .map(String::as_str)
            .collect::<HashSet<_>>();
        let mut ordinary_carry_demand_owners = scope
            .carry_phases
            .iter()
            .filter(|phase| {
                scope.ordinary_binding_ids.contains(&phase.binding_id)
                    && graph.carry_phase_has_sparse_read(
                        phase,
                        &sparse_elements,
                        &sparse_bindings,
                        &sparse_values,
                        &eager_values,
                    )
            })
            .map(|phase| phase.owner_element_id.clone())
            .collect::<HashSet<_>>();
        let parent_by_id = elements
            .iter()
            .filter_map(|element| {
                Some((
                    element_id(element)?,
                    super::types::parent_group_id(element)?,
                ))
            })
            .collect::<HashMap<_, _>>();
        let loop_ids = elements
            .iter()
            .filter(|e| super::types::element_type(e) == Some("forGroup"))
            .filter_map(element_id)
            .collect::<HashSet<_>>();
        for owner in ordinary_carry_demand_owners.clone() {
            let mut parent = parent_by_id.get(&owner);
            let mut seen = HashSet::new();
            while let Some(id) = parent {
                if !seen.insert(id) {
                    break;
                }
                if loop_ids.contains(id) {
                    ordinary_carry_demand_owners.insert(id.clone());
                }
                parent = parent_by_id.get(id);
            }
        }
        let mut carry_bindings_by_owner: HashMap<ElementId, Vec<String>> = HashMap::new();
        for phase in &scope.carry_phases {
            carry_bindings_by_owner
                .entry(phase.owner_element_id.clone())
                .or_default()
                .push(phase.access_endpoint_id.clone());
        }
        let mut binding_frame_owner = HashMap::new();
        if let Some(versions) = binding_versions {
            let owners = versions
                .for_group_owners_by_element_id
                .iter()
                .map(|(id, owner)| (owner.owner_statement_id.as_str(), id))
                .collect::<HashMap<_, _>>();
            for version in &versions.versions {
                if let Some(owner) = version
                    .control
                    .get("ownerChain")
                    .and_then(|v| v.as_array())
                    .into_iter()
                    .flatten()
                    .rev()
                    .find(|owner| owner.get("kind").and_then(|v| v.as_str()) == Some("forGroup"))
                {
                    if let Some(id) = owner
                        .get("ownerStatementId")
                        .and_then(|v| v.as_str())
                        .and_then(|owner| owners.get(owner))
                    {
                        binding_frame_owner
                            .insert(format!("binding:{}", version.binding_id), (*id).clone());
                    }
                }
            }
        }
        // Nearest actual Module invocation for each loop template. A nested
        // sparse call must not borrow a parent's (or sibling's) readiness edge.
        let module_ids = elements
            .iter()
            .filter(|element| super::types::element_type(element) == Some("moduleInstance"))
            .filter_map(element_id)
            .collect::<HashSet<_>>();
        let mut frame_module_owners = HashMap::new();
        for id in &loop_ids {
            let mut seen = HashSet::new();
            let mut parent = parent_by_id.get(id);
            while let Some(owner) = parent {
                if !seen.insert(owner) {
                    break;
                }
                if module_ids.contains(owner) {
                    if sparse_instance_ids.contains(owner) {
                        frame_module_owners.insert(id.clone(), owner.clone());
                    }
                    break;
                }
                parent = parent_by_id.get(owner);
            }
        }
        let mut sparse_frame_owners = HashSet::new();
        for id in &sparse_instance_ids {
            let mut parent = parent_by_id.get(id);
            while let Some(owner) = parent {
                if loop_ids.contains(owner) {
                    if !sparse_elements.contains(owner) {
                        sparse_frame_owners.insert(owner.clone());
                    }
                    break;
                }
                parent = parent_by_id.get(owner);
            }
        }
        let frame_sparse_prerequisite_bindings = graph.frame_bindings_with_sparse_prerequisites(
            &sparse_elements,
            &sparse_bindings,
            &sparse_values,
            &binding_frame_owner,
            &sparse_frame_owners,
        );
        let mut ordinary_binding_roots = Vec::new();
        let mut versions_by_binding = Vec::new();
        if let Some(versions) = binding_versions {
            let groups_by_owner = versions
                .conditional_owners_by_element_id
                .iter()
                .map(|(element, owner)| (owner.as_str(), element))
                .collect::<HashMap<_, _>>();
            for version in &versions.versions {
                let id = format!("binding:{}", version.binding_id);
                let version_id = format!("version:{}", version.version_id);
                known_leaves.insert(id.clone());
                known_leaves.insert(version_id.clone());
                versions_by_binding.push((version.binding_id.clone(), version_id));
                if !sparse_bindings.contains(&version.binding_id) {
                    let controls = version
                        .control
                        .get("ownerChain")
                        .and_then(|v| v.as_array())
                        .into_iter()
                        .flatten()
                        .take_while(|owner| {
                            owner.get("kind").and_then(|v| v.as_str()) != Some("forGroup")
                        })
                        .filter_map(|owner| {
                            if owner.get("kind")?.as_str()? != "conditionalBranch" {
                                return None;
                            }
                            let element =
                                groups_by_owner.get(owner.get("ownerStatementId")?.as_str()?)?;
                            Some((
                                (*element).clone(),
                                owner.get("branch")?.as_str()?.to_owned(),
                            ))
                        })
                        .collect::<Vec<_>>();
                    ordinary_binding_roots.push((id, controls));
                }
            }
        }
        if let Some(program) = scalar_program {
            for statement in &program.statements {
                let id = format!("binding:{}", statement.binding_id);
                known_leaves.insert(id.clone());
                if !sparse_bindings.contains(&statement.binding_id)
                    && statement.iteration_owner_binding_id.is_none()
                {
                    ordinary_binding_roots.push((id, Vec::new()));
                }
            }
        }
        let atomic_global_bindings = if let Some(versions) = binding_versions {
            versions
                .versions
                .iter()
                .filter(|version| {
                    version
                        .control
                        .get("ownerChain")
                        .and_then(serde_json::Value::as_array)
                        .is_some_and(Vec::is_empty)
                })
                .map(|version| version.binding_id.clone())
                .collect()
        } else {
            scalar_program
                .into_iter()
                .flat_map(|program| {
                    program
                        .statements
                        .iter()
                        .filter(|statement| statement.iteration_owner_binding_id.is_none())
                        .map(|statement| statement.binding_id.clone())
                })
                .collect()
        };
        let scalar_carry_ids = binding_versions
            .into_iter()
            .flat_map(|versions| {
                versions
                    .immutable_for_groups
                    .values()
                    .flat_map(|plan| plan.carries.iter().map(|carry| carry.binding_id.clone()))
            })
            .collect();
        Self {
            sparse_instance_ids,
            sparse_elements,
            failed_generated_calls: RefCell::default(),
            sparse_values,
            sparse_bindings,
            atomic_global_bindings,
            scalar_carry_ids,
            atomic_demand_by_instance: HashMap::new(),
            ordinary_value_roots,
            query_endpoint_ids: scope.query_endpoint_ids.clone(),
            generated_query_frames: HashMap::new(),
            ordinary_binding_roots,
            known_leaves,
            versions_by_binding,
            projection: None,
            previous_roots: Vec::new(),
            previous_branches: HashMap::new(),
            previous_conditional_groups: HashMap::new(),
            requested_instance_ids: HashSet::new(),
            snapshot_members,
            instance_paths,
            actual_reads: ActualReads(Some(Default::default())),
            registered_rows: RefCell::default(),
            binding_owners: scope.binding_owners.clone(),
            value_owner_paths,
            frame_demands: HashMap::new(),
            loop_member_capture_frames: HashMap::new(),
            frame_module_owners,
            expanded_frame_demand_owners: Vec::new(),
            frame_selections: HashMap::new(),
            pending_frame_controllers: HashMap::new(),
            pending_frame_indices: HashMap::new(),
            frame_controller_ids: HashSet::new(),
            carry_bindings_by_owner,
            ordinary_carry_demand_owners,
            carry_scopes: HashMap::new(),
            binding_frame_owner,
            frame_sparse_prerequisite_bindings,
            carry_scope_receipts: RefCell::new(Vec::new()),
            carry_phases_by_access: scope
                .carry_phases
                .iter()
                .map(|phase| (phase.access_endpoint_id.clone(), phase.clone()))
                .collect(),
            carry_seed_bindings: HashMap::new(),
            carry_next_bindings: HashMap::new(),
            carry_seed_prerequisites: HashMap::new(),
            pending_seed_controllers: HashMap::new(),
            pending_seed_indices: HashMap::new(),
            frame_dirty: false,
            nested_frames: Vec::new(),
            frame_receipts: RefCell::new(Vec::new()),
            changed_frame_owners: HashSet::new(),
        }
    }

    pub(super) fn refresh(
        &mut self,
        graph: &ConditionalDependencyGraph,
        state: &EvaluationState,
        evaluated_ids: &HashSet<ElementId>,
        template_descendant_ids: &HashSet<ElementId>,
        conditional_groups: &HashMap<ElementId, Option<&'static str>>,
        branch_selections: &HashMap<String, String>,
    ) -> Result<bool, String> {
        if self.projection.is_some()
            && !self.frame_dirty
            && &self.previous_conditional_groups == conditional_groups
            && &self.previous_branches == branch_selections
        {
            return Ok(false);
        }
        let mut roots = self
            .ordinary_binding_roots
            .iter()
            .filter(|(_, controls)| {
                controls.iter().all(|(owner, branch)| {
                    conditional_groups.get(owner).and_then(|state| *state) == Some(branch.as_str())
                })
            })
            .map(|(root, _)| root.clone())
            .collect::<Vec<_>>();
        roots.extend(self.ordinary_value_roots.iter().cloned());
        let mut query_frames = HashMap::<ElementId, Vec<String>>::new();
        self.generated_query_frames.clear();
        for endpoint in &self.query_endpoint_ids {
            let binding = endpoint.strip_prefix("binding:").is_some_and(|id| {
                self.sparse_bindings.contains(id) && self.known_leaves.contains(endpoint)
            });
            let value = self.sparse_values.contains(endpoint);
            let element = endpoint
                .strip_prefix("geometry-stage:")
                .and_then(|key| key.strip_suffix("\0*\0final"))
                .is_some_and(|id| {
                    self.snapshot_members
                        .values()
                        .any(|members| members.iter().any(|member| member == id))
                        && !self.sparse_instance_ids.contains(id)
                });
            let range = endpoint.strip_prefix("element:").is_some_and(|id| {
                self.sparse_elements.contains(id)
                    && state
                        .elements_by_id
                        .get(id)
                        .and_then(|index| state.elements.get(*index))
                        .and_then(super::types::element_type)
                        == Some("forGroup")
            });
            if !(binding || value || element || range) {
                return Err("Unproved calculation-only query endpoint".into());
            }
            roots.push(endpoint.clone());
            // A binder still needs a frame filter, even with no body reads.
            let Some(owner) = endpoint
                .strip_prefix("element:")
                .map(str::to_owned)
                .or_else(|| self.binding_frame_owner.get(endpoint).cloned())
            else {
                continue;
            };
            let frame_roots = query_frames.entry(owner.clone()).or_default();
            frame_roots.push(endpoint.clone());
            if frame_roots.len() > 1 {
                if let Some(selected) = self.generated_query_frames.get_mut(&owner) {
                    selected.push(endpoint.clone());
                }
                continue;
            }
            let mut current = Some(owner.clone());
            while let Some(id) = current {
                let element = state
                    .elements_by_id
                    .get(&id)
                    .and_then(|index| state.elements.get(*index));
                if element.and_then(super::types::element_type) == Some("forGroup") {
                    roots.push(format!("element:{id}"));
                    if id != owner
                        && !self.sparse_elements.contains(&id)
                        && !self.carry_bindings_by_owner.contains_key(&owner)
                    {
                        self.generated_query_frames
                            .insert(owner.clone(), frame_roots.clone());
                    }
                }
                current = element.and_then(super::types::parent_group_id);
            }
        }
        let mut ordinary_active_elements = HashSet::new();
        let mut known_leaves = self.known_leaves.clone();
        for element in &state.elements {
            let Some(id) = element_id(element) else {
                continue;
            };
            let key = format!("element:{id}");
            known_leaves.insert(key.clone());
            if !evaluated_ids.contains(&id)
                || self.sparse_elements.contains(&id)
                || template_descendant_ids.contains(&id)
                || super::inactive_conditional_group_id(element, state, conditional_groups)
                    .is_some()
            {
                continue;
            }
            ordinary_active_elements.insert(id);
            roots.push(key);
        }
        roots.extend(graph.style_demand_roots(&ordinary_active_elements));
        roots.sort_unstable();
        roots.dedup();
        if self.projection.is_some()
            && !self.frame_dirty
            && self.previous_roots == roots
            && &self.previous_branches == branch_selections
        {
            self.previous_conditional_groups = conditional_groups.clone();
            return Ok(false);
        }
        self.previous_roots = roots.clone();
        self.previous_branches = branch_selections.clone();
        self.previous_conditional_groups = conditional_groups.clone();
        self.frame_dirty = false;
        let mut projection = match graph.project_module_demand_with_temporal(
            &self.sparse_instance_ids,
            &roots,
            &known_leaves,
            branch_selections,
            false,
            false,
        ) {
            Ok(value) => value,
            Err(error) => {
                self.projection = None;
                self.requested_instance_ids.clear();
                return Err(error);
            }
        };
        // Exact selected template closures belong to their iteration frame,
        // not to every occurrence of the authored template. The same graph
        // traversal composes prerequisites for every independently selected
        // flat occurrence. Nested generated paths retain their runtime row
        // identity and are handled by their actual expansion owner.
        let previous_frames = std::mem::take(&mut self.frame_demands);
        self.pending_frame_controllers.clear();
        self.pending_frame_indices.clear();
        self.frame_controller_ids.clear();
        self.nested_frames.clear();
        self.loop_member_capture_frames.clear();
        let mut frame_endpoint_ids = HashSet::new();
        let mut final_carry_accesses = self
            .carry_phases_by_access
            .keys()
            .filter(|id| projection.endpoint_ids.contains(*id))
            .cloned()
            .collect::<HashSet<_>>();
        let mut incoming_carry_accesses: HashMap<ElementId, HashMap<usize, HashSet<String>>> =
            HashMap::new();
        let mut generated_request_keys = HashSet::new();
        let mut released_generation_endpoints = HashSet::new();
        macro_rules! process_generated_requests {
            ($requests:expr) => {{
                let mut changed = false;
                for request in $requests {
                    let key = (
                        request.template_element_id.clone(),
                        request.stage_path.clone(),
                        request.ordinal,
                        request.generation_endpoint_id.clone(),
                        request.loop_member_binder_id.clone(),
                    );
                    if !generated_request_keys.insert(key) {
                        continue;
                    }
                    changed = true;
                    released_generation_endpoints.insert(request.generation_endpoint_id.clone());
                    let Some(owner) = request.generation_endpoint_id.strip_prefix("element:")
                    else {
                        continue;
                    };
                    let mut next = Some(request.template_element_id.clone());
                    let mut nested = false;
                    let mut ancestor_loops = Vec::new();
                    let mut ancestor_gates = Vec::new();
                    let mut visited = HashSet::new();
                    while let Some(id) = next {
                        if !visited.insert(id.clone()) {
                            nested = true;
                            break;
                        }
                        if id == owner {
                            break;
                        }
                        let element = state
                            .elements_by_id
                            .get(&id)
                            .and_then(|index| state.elements.get(*index));
                        if id != request.template_element_id
                            && element.and_then(|e| e.get("type")).and_then(|v| v.as_str())
                                == Some("conditionalGroup")
                        {
                            ancestor_gates.push(id.clone());
                        }
                        if id != request.template_element_id
                            && element.and_then(|e| e.get("type")).and_then(|v| v.as_str())
                                == Some("forGroup")
                        {
                            nested = true;
                            ancestor_loops.push(id.clone());
                        }
                        next = element
                            .and_then(|e| e.get("parentGroupId"))
                            .and_then(|v| v.as_str())
                            .map(str::to_owned);
                    }
                    let stage = format!(
                        "geometry-stage:{}\0*\0{}",
                        request.template_element_id,
                        request.stage_path.join(".")
                    );
                    let facts =
                        self.frame_branch_selections(owner, request.ordinal, branch_selections);
                    let capture = request.loop_member_binder_id.is_some();
                    let mut frame_seeds = if capture {
                        ancestor_gates
                            .iter()
                            .map(|id| format!("element:{id}"))
                            .collect()
                    } else {
                        vec![stage]
                    };
                    frame_seeds.extend(ancestor_loops.iter().map(|id| format!("element:{id}")));
                    let frame = graph.project_module_demand(
                        &self.sparse_instance_ids,
                        &frame_seeds,
                        &known_leaves,
                        &facts,
                    )?;
                    frame_endpoint_ids.extend(frame.endpoint_ids.iter().cloned());
                    for endpoint in &frame.endpoint_ids {
                        if let Some(phase) = self.carry_phases_by_access.get(endpoint) {
                            if phase.owner_element_id == owner && !nested {
                                incoming_carry_accesses
                                    .entry(owner.to_owned())
                                    .or_default()
                                    .entry(request.ordinal)
                                    .or_default()
                                    .insert(endpoint.clone());
                            } else if !visited.contains(&phase.owner_element_id) {
                                final_carry_accesses.insert(endpoint.clone());
                            }
                        }
                    }
                    self.frame_controller_ids
                        .extend(frame.pending_controller_ids.iter().cloned());
                    if let Some(local) = self
                        .frame_selections
                        .get(owner)
                        .and_then(|frames| frames.get(&request.ordinal))
                    {
                        self.frame_controller_ids.extend(local.keys().cloned());
                    }
                    if nested {
                        if let Some(leaf_owner) = ancestor_loops.first() {
                            self.nested_frames.push(NestedFrameDemand {
                                template: request.template_element_id.clone(),
                                leaf_owner: leaf_owner.clone(),
                                root_owner: owner.to_owned(),
                                ordinal: request.ordinal,
                                controllers: frame.pending_controller_ids,
                                ancestors: visited,
                                endpoints: frame.endpoint_ids,
                                capture_template: capture
                                    .then(|| request.template_element_id.clone()),
                            });
                        }
                        continue;
                    }
                    self.pending_frame_controllers
                        .entry(owner.to_owned())
                        .or_default()
                        .entry(request.ordinal)
                        .or_default()
                        .extend(frame.pending_controller_ids);
                    self.pending_frame_indices
                        .entry(owner.to_owned())
                        .or_default()
                        .entry(request.ordinal)
                        .or_default()
                        .extend(frame.pending_indices.into_values());
                    if capture {
                        self.loop_member_capture_frames
                            .entry(owner.to_owned())
                            .or_default()
                            .entry(request.ordinal)
                            .or_default()
                            .insert(request.template_element_id.clone());
                    }
                    self.frame_demands
                        .entry(owner.to_owned())
                        .or_default()
                        .entry(request.ordinal)
                        .or_default()
                        .extend(frame.endpoint_ids);
                }
                changed
            }};
        }
        process_generated_requests!(&projection.generated_occurrences);
        self.carry_seed_bindings.clear();
        self.carry_next_bindings.clear();
        self.carry_seed_prerequisites.clear();
        self.pending_seed_controllers.clear();
        self.pending_seed_indices.clear();
        let mut nested_final_accesses: HashMap<(ElementId, usize, ElementId), HashSet<String>> =
            HashMap::new();
        let is_descendant = |child: &str, ancestor: &str| {
            let mut current = state
                .elements_by_id
                .get(child)
                .and_then(|index| state.elements.get(*index))
                .and_then(super::types::parent_group_id);
            while let Some(id) = current {
                if id == ancestor {
                    return true;
                }
                current = state
                    .elements_by_id
                    .get(&id)
                    .and_then(|index| state.elements.get(*index))
                    .and_then(super::types::parent_group_id);
            }
            false
        };
        let mut propagated = true;
        while propagated {
            propagated = false;
            for (owner, scope) in &self.carry_scopes.clone() {
                let Some(bindings) = self.carry_bindings_by_owner.get(&scope.template).cloned()
                else {
                    continue;
                };
                let count = scope.count;
                let final_accesses = if let Some((parent, ordinal)) = &scope.parent {
                    nested_final_accesses
                        .get(&(parent.clone(), *ordinal, scope.template.clone()))
                        .cloned()
                        .unwrap_or_default()
                } else {
                    final_carry_accesses.clone()
                };
                let ordinary = bindings
                    .iter()
                    .filter(|id| {
                        self.carry_phases_by_access
                            .get(*id)
                            .is_some_and(|phase| !self.sparse_bindings.contains(&phase.binding_id))
                    })
                    .cloned()
                    .collect::<HashSet<_>>();
                let mut needed = bindings
                    .iter()
                    .filter(|id| final_accesses.contains(*id) || ordinary.contains(*id))
                    .cloned()
                    .collect::<HashSet<_>>();
                let incoming = incoming_carry_accesses.get(owner).cloned();
                if needed.is_empty() && incoming.is_none() {
                    continue;
                }
                let mut external_prerequisites = HashSet::new();
                macro_rules! include_endpoint {
                    ($endpoint:expr,$ordinal:expr) => {{
                        let endpoint = $endpoint;
                        let ordinal: Option<usize> = $ordinal;
                        frame_endpoint_ids.insert(endpoint.clone());
                        if let Some(phase) = self.carry_phases_by_access.get(endpoint) {
                            if phase.owner_element_id != scope.template {
                                let mut joined = false;
                                if let Some(ordinal) = ordinal.filter(|_| {
                                    is_descendant(&phase.owner_element_id, &scope.template)
                                }) {
                                    if nested_final_accesses
                                        .entry((
                                            owner.clone(),
                                            ordinal,
                                            phase.owner_element_id.clone(),
                                        ))
                                        .or_default()
                                        .insert(endpoint.clone())
                                    {
                                        propagated = true;
                                    }
                                    joined = true;
                                }
                                let mut parent = scope.parent.clone();
                                while let Some((parent_owner, parent_ordinal)) =
                                    parent.filter(|_| !joined)
                                {
                                    let Some(ancestor) = self.carry_scopes.get(&parent_owner)
                                    else {
                                        break;
                                    };
                                    if ancestor.template == phase.owner_element_id {
                                        if incoming_carry_accesses
                                            .entry(parent_owner)
                                            .or_default()
                                            .entry(parent_ordinal)
                                            .or_default()
                                            .insert(endpoint.clone())
                                        {
                                            propagated = true;
                                        }
                                        joined = true;
                                    } else if is_descendant(
                                        &phase.owner_element_id,
                                        &ancestor.template,
                                    ) {
                                        if nested_final_accesses
                                            .entry((
                                                parent_owner,
                                                parent_ordinal,
                                                phase.owner_element_id.clone(),
                                            ))
                                            .or_default()
                                            .insert(endpoint.clone())
                                        {
                                            propagated = true;
                                        }
                                        joined = true;
                                    }
                                    parent = ancestor.parent.clone();
                                }
                                if !joined && final_carry_accesses.insert(endpoint.clone()) {
                                    propagated = true;
                                }
                            }
                        }
                        let mut lexical_owner = self.binding_frame_owner.get(endpoint).cloned();
                        if let Some(element) = endpoint.strip_prefix("element:") {
                            let mut cursor = state
                                .elements_by_id
                                .get(element)
                                .and_then(|i| state.elements.get(*i))
                                .and_then(super::types::parent_group_id);
                            while let Some(id) = cursor {
                                let parent = state
                                    .elements_by_id
                                    .get(&id)
                                    .and_then(|i| state.elements.get(*i));
                                if parent.and_then(super::types::element_type) == Some("forGroup") {
                                    lexical_owner = Some(id);
                                    break;
                                }
                                cursor = parent.and_then(super::types::parent_group_id);
                            }
                        }
                        let mut parent_frame = scope.parent.clone();
                        while let (Some(lexical), Some((parent, ordinal))) =
                            (lexical_owner.as_ref(), parent_frame)
                        {
                            let Some(ancestor) = self.carry_scopes.get(&parent) else {
                                break;
                            };
                            if ancestor.template == *lexical {
                                self.frame_demands
                                    .entry(parent)
                                    .or_default()
                                    .entry(ordinal)
                                    .or_default()
                                    .insert(endpoint.clone());
                                break;
                            }
                            parent_frame = ancestor.parent.clone();
                        }
                        if let Some(id) = endpoint.strip_prefix("element:") {
                            if id != scope.template && !template_descendant_ids.contains(id) {
                                external_prerequisites.insert(id.to_owned());
                            }
                        }
                    }};
                }
                for ordinal in (0..count).rev() {
                    let body_reads = incoming
                        .as_ref()
                        .and_then(|frames| frames.get(&ordinal))
                        .cloned()
                        .unwrap_or_default();
                    if needed.is_empty() {
                        needed = body_reads;
                        continue;
                    }
                    self.carry_next_bindings
                        .entry(owner.clone())
                        .or_default()
                        .insert(
                            ordinal,
                            needed
                                .iter()
                                .filter_map(|id| {
                                    self.carry_phases_by_access
                                        .get(id)
                                        .map(|phase| phase.binding_id.clone())
                                })
                                .collect(),
                        );
                    let seeds = needed
                        .iter()
                        .filter_map(|id| {
                            self.carry_phases_by_access
                                .get(id)
                                .map(|phase| phase.next_endpoint_id.clone())
                        })
                        .collect::<Vec<_>>();
                    let facts = self.frame_branch_selections(owner, ordinal, branch_selections);
                    let frame = graph.project_module_demand_with_temporal(
                        &self.sparse_instance_ids,
                        &seeds,
                        &known_leaves,
                        &facts,
                        true,
                        false,
                    )?;
                    if process_generated_requests!(&frame.generated_occurrences) {
                        propagated = true;
                    }
                    for endpoint in &frame.endpoint_ids {
                        include_endpoint!(endpoint, Some(ordinal));
                    }
                    needed = bindings
                        .iter()
                        .filter(|id| frame.endpoint_ids.contains(*id))
                        .cloned()
                        .chain(body_reads)
                        .chain(ordinary.iter().cloned())
                        .collect();
                    self.frame_demands
                        .entry(owner.clone())
                        .or_default()
                        .entry(ordinal)
                        .or_default()
                        .extend(frame.endpoint_ids);
                    let controllers = graph
                        .controller_candidates(&facts)
                        .into_iter()
                        .filter(|candidate| {
                            frame
                                .pending_controller_ids
                                .contains(&candidate.controller_id)
                        })
                        .map(|candidate| candidate.controller_id)
                        .collect::<HashSet<_>>();
                    self.frame_controller_ids
                        .extend(controllers.iter().cloned());
                    self.pending_frame_controllers
                        .entry(owner.clone())
                        .or_default()
                        .entry(ordinal)
                        .or_default()
                        .extend(controllers);
                    self.pending_frame_indices
                        .entry(owner.clone())
                        .or_default()
                        .entry(ordinal)
                        .or_default()
                        .extend(frame.pending_indices.into_values());
                }
                self.carry_seed_bindings
                    .entry(owner.clone())
                    .or_default()
                    .extend(needed.iter().filter_map(|id| {
                        self.carry_phases_by_access
                            .get(id)
                            .map(|phase| phase.binding_id.clone())
                    }));
                let seeds = needed
                    .iter()
                    .filter_map(|id| {
                        self.carry_phases_by_access
                            .get(id)
                            .map(|phase| phase.initializer_endpoint_id.clone())
                    })
                    .collect::<Vec<_>>();
                let seed_facts = self.frame_branch_selections(owner, usize::MAX, branch_selections);
                let seed = graph.project_module_demand_with_temporal(
                    &self.sparse_instance_ids,
                    &seeds,
                    &known_leaves,
                    &seed_facts,
                    false,
                    false,
                )?;
                if process_generated_requests!(&seed.generated_occurrences) {
                    propagated = true;
                }
                for endpoint in &seed.endpoint_ids {
                    include_endpoint!(endpoint, None);
                }
                self.frame_controller_ids
                    .extend(seed.pending_controller_ids.iter().cloned());
                self.pending_seed_controllers
                    .insert(owner.clone(), seed.pending_controller_ids);
                self.pending_seed_indices
                    .insert(owner.clone(), seed.pending_indices.into_values().collect());
                self.carry_seed_prerequisites
                    .entry(owner.clone())
                    .or_default()
                    .extend(external_prerequisites.iter().cloned());
                let mut root = owner.clone();
                while let Some((parent, _)) = self
                    .carry_scopes
                    .get(&root)
                    .and_then(|scope| scope.parent.as_ref())
                {
                    root = parent.clone();
                }
                if root != *owner {
                    self.carry_seed_prerequisites
                        .entry(root)
                        .or_default()
                        .extend(external_prerequisites);
                }
            }
        }
        if !query_frames.is_empty() {
            for (owner, scope) in &self.carry_scopes {
                let Some(frame_roots) = query_frames.get(&scope.template) else {
                    continue;
                };
                for ordinal in 0..scope.count {
                    let mut facts = branch_selections.clone();
                    if let Some(selected) = self
                        .frame_selections
                        .get(owner)
                        .and_then(|frames| frames.get(&ordinal))
                    {
                        facts.extend(selected.clone());
                    }
                    let frame = graph.project_module_demand(
                        &self.sparse_instance_ids,
                        frame_roots,
                        &known_leaves,
                        &facts,
                    )?;
                    frame_endpoint_ids.extend(frame.endpoint_ids.iter().cloned());
                    self.frame_demands
                        .entry(owner.clone())
                        .or_default()
                        .entry(ordinal)
                        .or_default()
                        .extend(frame.endpoint_ids);
                    self.frame_controller_ids
                        .extend(frame.pending_controller_ids.iter().cloned());
                    self.pending_frame_controllers
                        .entry(owner.clone())
                        .or_default()
                        .entry(ordinal)
                        .or_default()
                        .extend(frame.pending_controller_ids);
                    self.pending_frame_indices
                        .entry(owner.clone())
                        .or_default()
                        .entry(ordinal)
                        .or_default()
                        .extend(frame.pending_indices.into_values());
                }
            }
        }
        self.expanded_frame_demand_owners = self
            .frame_demands
            .iter()
            .filter(|(owner, frames)| {
                frames.iter().any(|(ordinal, endpoints)| {
                    previous_frames
                        .get(*owner)
                        .and_then(|old| old.get(ordinal))
                        .map_or(true, |old| !endpoints.is_subset(old))
                })
            })
            .map(|(owner, _)| owner.clone())
            .collect();
        self.atomic_demand_by_instance.clear();
        for (binding, owner) in &self.binding_owners {
            let key = format!("binding:{binding}");
            if (self.atomic_global_bindings.contains(binding)
                && (projection.endpoint_ids.contains(&key) || frame_endpoint_ids.contains(&key)))
                || (self.scalar_carry_ids.contains(binding)
                    && projection.endpoint_ids.contains(&key))
            {
                self.atomic_demand_by_instance
                    .entry(owner.clone())
                    .or_default()
                    .insert(binding.clone());
            }
        }
        projection.endpoint_ids.extend(frame_endpoint_ids);
        projection
            .pending_generation_endpoints
            .retain(|key| !released_generation_endpoints.contains(key));
        // Frame-selected prerequisites can request a new provider. Publish
        // completion against the final union, just as the reference scheduler.
        let mut requested = graph.module_completion_wait_instances(&projection);
        let required_binding_ids = self
            .sparse_bindings
            .iter()
            .filter(|id| projection.endpoint_ids.contains(&format!("binding:{id}")))
            .collect::<HashSet<_>>();
        for (id, path) in &self.instance_paths {
            let geometry = self.snapshot_members.get(id).is_some_and(|members| {
                members.iter().any(|member| {
                    projection
                        .endpoint_ids
                        .contains(&format!("element:{member}"))
                })
            });
            let value = self.value_owner_paths.iter().any(|(value, owner_path)| {
                owner_path.starts_with(path) && projection.endpoint_ids.contains(value)
            });
            let binding = required_binding_ids.iter().any(|binding| {
                self.binding_owners
                    .get(*binding)
                    .and_then(|owner| self.instance_paths.get(owner))
                    .is_some_and(|owner_path| owner_path.starts_with(path))
            });
            if geometry || value || binding {
                requested.insert(id.clone());
            }
        }
        self.expanded_frame_demand_owners
            .extend(self.changed_frame_owners.drain());
        self.expanded_frame_demand_owners.sort_unstable();
        self.expanded_frame_demand_owners.dedup();
        self.requested_instance_ids = requested;
        self.projection = Some(projection);
        Ok(true)
    }

    /// Union only already-proved frame endpoints for scheduling rank. Actual
    /// evaluation admission remains per frame and per current demand receipt.
    pub(super) fn selected_geometry_preparations(
        &self,
        graph: &ConditionalDependencyGraph,
    ) -> HashSet<usize> {
        let mut selected_by_template: HashMap<&str, HashSet<&str>> = HashMap::new();
        for (owner, frames) in &self.frame_demands {
            let template = self
                .carry_scopes
                .get(owner)
                .map(|scope| scope.template.as_str())
                .unwrap_or(owner);
            if !self.frame_module_owners.contains_key(template) {
                continue;
            }
            let selected = selected_by_template.entry(template).or_default();
            for endpoints in frames.values() {
                selected.extend(
                    endpoints
                        .iter()
                        .filter(|id| id.starts_with("geometry-value:"))
                        .map(String::as_str),
                );
            }
        }
        // An exact generated nested frame has a canonical ancestor roster;
        // its geometry prerequisites may need to release before an enclosing
        // loop starts, but only for that proven selected occurrence.
        for frame in &self.nested_frames {
            for owner in &frame.ancestors {
                if !self.frame_module_owners.contains_key(owner) {
                    continue;
                }
                selected_by_template.entry(owner).or_default().extend(
                    frame
                        .endpoints
                        .iter()
                        .filter(|id| id.starts_with("geometry-value:"))
                        .map(String::as_str),
                );
            }
        }
        let mut result = HashSet::new();
        for (template, selected) in selected_by_template {
            graph.selected_geometry_preparation_indices(
                template,
                &self.frame_module_owners[template],
                &selected,
                &mut result,
            );
        }
        result
    }

    fn endpoint_demanded(&self, id: &str) -> bool {
        self.projection
            .as_ref()
            .is_some_and(|projection| projection.endpoint_ids.contains(id))
    }

    pub(super) fn calculation_only_element_ids(
        &self,
        rows: &[ForGroupGeneratedRow],
    ) -> HashSet<ElementId> {
        self.sparse_elements
            .iter()
            .cloned()
            .chain(
                rows.iter()
                    .filter(|row| self.sparse_elements.contains(&row.template_element_id))
                    .map(|row| row.generated_element_id.clone()),
            )
            .collect()
    }
    pub(super) fn atomic_scalar_bindings(&self, id: &str) -> impl Iterator<Item = &str> {
        self.atomic_demand_by_instance
            .get(id)
            .into_iter()
            .flatten()
            .map(String::as_str)
    }

    pub(super) fn receipts(&self) -> ActualReads {
        self.actual_reads.clone()
    }

    // A controller can suspend a parent after an earlier nested invocation.
    // Keep the first ordinal of each occurrence across scheduler re-entry.
    pub(super) fn register_row(&self, row: &ForGroupGeneratedRow) -> bool {
        self.registered_rows
            .borrow_mut()
            .insert(row.generated_element_id.clone())
    }

    pub(super) fn record_generated_reads(&self, id: &str, inputs: HashSet<String>) {
        let mut graph = self.actual_reads.0.as_ref().unwrap().borrow_mut();
        let owner = format!("element:{id}");
        for input in inputs {
            let endpoint = input
                .strip_prefix("binding:")
                .and_then(|id| graph.current.get(id))
                .filter(|v| v.starts_with("carry:") || v.starts_with("local:"))
                .cloned()
                .unwrap_or(input);
            graph
                .inputs
                .entry(owner.clone())
                .or_default()
                .insert(endpoint);
        }
    }

    // Build only for late failure. A read of any exported member also
    // consumes its owning call atomically, even if that member succeeded.
    pub(super) fn actual_readers(&self) -> HashMap<String, Vec<String>> {
        let member_owners: HashMap<_, _> = self
            .snapshot_members
            .iter()
            .flat_map(|(owner, ids)| ids.iter().map(move |id| (id.as_str(), owner)))
            .collect();
        let versions: HashMap<_, _> = self
            .versions_by_binding
            .iter()
            .map(|(binding, version)| (version, binding.as_str()))
            .collect();
        let mut readers: HashMap<String, Vec<String>> = HashMap::new();
        for (id, inputs) in self.actual_reads.0.as_ref().unwrap().borrow().inputs.iter() {
            for input in inputs {
                readers.entry(input.clone()).or_default().push(id.clone());
                let owner = input
                    .strip_prefix("binding:")
                    .or_else(|| versions.get(input).copied())
                    .and_then(|key| self.binding_owners.get(key))
                    .or_else(|| {
                        input
                            .strip_prefix("element:")
                            .and_then(|key| member_owners.get(key).copied())
                    });
                if let Some(owner) = owner {
                    readers
                        .entry(format!("module-occurrence:module-occurrence:{owner}"))
                        .or_default()
                        .push(id.clone());
                }
            }
        }
        readers
    }

    pub(super) fn allows_withdrawal_endpoint(
        &self,
        kind: &str,
        id: &str,
        owner: Option<&str>,
    ) -> bool {
        let key = format!("{kind}:{id}");
        if kind == "module-occurrence" {
            return id
                .strip_prefix("module-occurrence:")
                .map_or(true, |id| self.requests_instance(id));
        }
        if kind == "element" && self.sparse_instance_ids.contains(id) {
            return self.requests_instance(id);
        }
        // The loop owner aggregates the geometry seeds and next targets for
        // scheduling. Actual readers use their individual snapshot instead.
        let reads = self.actual_reads.0.as_ref().unwrap().borrow();
        if reads.current.contains_key(&key) && kind == "geometry-value"
            || kind == "element" && reads.geometry_carry_owners.contains(id)
            || kind == "binding"
                && reads
                    .current
                    .get(id)
                    .is_some_and(|key| key.starts_with("carry:"))
        {
            return false;
        }
        let sparse = match kind {
            "element" => self.sparse_elements.contains(id),
            "geometry-stage" | "style-property" | "transformation-recipe" => {
                owner.is_some_and(|owner| self.sparse_elements.contains(owner))
            }
            "binding" => self.sparse_bindings.contains(id),
            "version" => self.versions_by_binding.iter().any(|(binding, version)| {
                version == &key && self.sparse_bindings.contains(binding)
            }),
            "geometry-value" => self.sparse_values.contains(&key),
            _ => false,
        };
        !sparse || self.endpoint_demanded(&key)
    }
    pub(super) fn is_sparse_instance(&self, id: &str) -> bool {
        self.sparse_instance_ids.contains(id)
    }
    pub(super) fn requests_instance(&self, id: &str) -> bool {
        !self.sparse_instance_ids.contains(id) || self.requested_instance_ids.contains(id)
    }

    pub(super) fn allows_recipe(&self, recipe: &serde_json::Value) -> bool {
        let sparse = recipe
            .get("runtimeInstancePath")
            .and_then(|value| value.as_array())
            .is_some_and(|path| {
                self.instance_paths.values().any(|owner| {
                    owner.len() <= path.len()
                        && owner.iter().zip(path).all(|(a, b)| b.as_str() == Some(a))
                })
            })
            || recipe
                .get("targets")
                .and_then(|value| value.as_array())
                .is_some_and(|targets| {
                    targets.iter().any(|target| {
                        target
                            .get("ownerId")
                            .and_then(|value| value.as_str())
                            .is_some_and(|id| self.sparse_elements.contains(id))
                    })
                });
        !sparse
            || recipe
                .get("id")
                .and_then(|value| value.as_str())
                .is_some_and(|id| {
                    self.endpoint_demanded(&format!("transformation-recipe:recipe:{id}"))
                })
    }
    pub(super) fn frame_branch_selections(
        &self,
        owner: &str,
        ordinal: usize,
        global: &HashMap<String, String>,
    ) -> HashMap<String, String> {
        let mut facts = global.clone();
        if let Some(local) = self
            .frame_selections
            .get(owner)
            .and_then(|frames| frames.get(&ordinal))
        {
            facts.extend(local.clone());
        }
        facts
    }
    pub(crate) fn allows_carry_seed(&self, owner: &str, id: &str) -> bool {
        !self.sparse_bindings.contains(id)
            || self
                .carry_seed_bindings
                .get(owner)
                .is_some_and(|ids| ids.contains(id))
    }
    pub(crate) fn allows_carry_next(&self, owner: &str, ordinal: usize, id: &str) -> bool {
        !self.sparse_bindings.contains(id)
            || self
                .carry_next_bindings
                .get(owner)
                .and_then(|frames| frames.get(&ordinal))
                .is_some_and(|ids| ids.contains(id))
    }
    pub(super) fn carry_seed_prerequisites(&self, owner: &str) -> Option<&HashSet<String>> {
        self.carry_seed_prerequisites.get(owner)
    }
    pub(super) fn pending_seed_controllers(&self, owner: &str) -> HashSet<String> {
        self.pending_seed_controllers
            .get(owner)
            .cloned()
            .unwrap_or_default()
    }
    pub(super) fn pending_seed_indices(&self, owner: &str) -> Vec<Arc<ModuleDemandIndex>> {
        self.pending_seed_indices
            .get(owner)
            .cloned()
            .unwrap_or_default()
    }
    fn has_ordinary_carry_phases(&self, owner: &str) -> bool {
        self.ordinary_carry_demand_owners.contains(owner)
    }
    pub(super) fn register_carry_frames(&mut self, owner: &str, count: usize) -> bool {
        if (!self.sparse_elements.contains(owner) && !self.has_ordinary_carry_phases(owner))
            || self
                .carry_scopes
                .get(owner)
                .is_some_and(|scope| scope.count == count)
        {
            return false;
        }
        self.carry_scopes.insert(
            owner.to_owned(),
            CarryExecutionScope {
                template: owner.to_owned(),
                count,
                parent: None,
            },
        );
        self.frame_dirty = true;
        true
    }
    pub(super) fn nested_seed_receipts(
        &self,
        owner: &str,
        graph: &ConditionalDependencyGraph,
        global: &HashMap<String, String>,
        resolver: &dyn ScalarDocumentBindingResolver,
        state: &EvaluationState,
    ) -> bool {
        let _probe = self.actual_reads.suspend();
        let _unproved_generated_consumer = state.generated_read_availability.suspend();
        let facts = self.frame_branch_selections(owner, usize::MAX, global);
        let mut changed = false;
        for selector in self.pending_seed_indices(owner) {
            if let ScalarEvaluation::Ok {
                value: super::scalars::ScalarValue::Number(value),
                ..
            } = super::evaluate_scalar_expression_with_document_resolver(
                &selector.expression,
                resolver,
                state,
            ) {
                if selector.accepts(value) {
                    let receipt = (
                        owner.to_owned(),
                        usize::MAX,
                        selector.fact_key(),
                        format!("{value}"),
                    );
                    let mut receipts = self.frame_receipts.borrow_mut();
                    if !receipts.contains(&receipt) {
                        receipts.push(receipt);
                    }
                    changed = true;
                }
            }
        }
        let pending = self.pending_seed_controllers(owner);
        for candidate in graph.controller_candidates(&facts) {
            if !pending.contains(&candidate.controller_id) {
                continue;
            }
            let Some(expression) = candidate.expression else {
                continue;
            };
            if let ScalarEvaluation::Ok { r#type, value } =
                super::evaluate_scalar_expression_with_document_resolver(
                    expression, resolver, state,
                )
            {
                let branches = candidate.branches.iter().cloned().collect::<HashSet<_>>();
                if let Some(branch) = super::branch_for_controller_value(&value, &r#type, &branches)
                {
                    let receipt = (
                        owner.to_owned(),
                        usize::MAX,
                        candidate.controller_id,
                        branch,
                    );
                    let mut receipts = self.frame_receipts.borrow_mut();
                    if !receipts.contains(&receipt) {
                        receipts.push(receipt);
                    }
                    changed = true;
                }
            }
        }
        changed
    }
    pub(super) fn register_nested_carry_frames(
        &self,
        owner: &str,
        template: &str,
        count: usize,
        parent: ElementId,
        ordinal: usize,
    ) -> bool {
        // A carry-free query is projected at actual frame entry. Stopping to
        // register a carry scope here would replay its enclosing inspection.
        if (!self.sparse_elements.contains(template) && !self.has_ordinary_carry_phases(template))
            || self.generated_query_frames.contains_key(template)
            || self
                .carry_scopes
                .get(owner)
                .is_some_and(|scope| scope.count == count)
        {
            return false;
        }
        let mut receipts = self.carry_scope_receipts.borrow_mut();
        if !receipts.iter().any(|(id, _)| id == owner) {
            receipts.push((
                owner.to_owned(),
                CarryExecutionScope {
                    template: template.to_owned(),
                    count,
                    parent: Some((parent, ordinal)),
                },
            ));
        }
        true
    }
    pub(super) fn requires_actual_carry_frame(&self, owner: &str) -> bool {
        self.carry_bindings_by_owner.contains_key(
            self.carry_scopes
                .get(owner)
                .map(|scope| scope.template.as_str())
                .unwrap_or(owner),
        )
    }
    pub(super) fn pending_frame_indices(
        &self,
        owner: &str,
    ) -> Vec<(usize, Arc<ModuleDemandIndex>)> {
        self.pending_frame_indices
            .get(owner)
            .into_iter()
            .flat_map(|frames| {
                frames.iter().flat_map(|(ordinal, indices)| {
                    indices
                        .iter()
                        .map(|selector| (*ordinal, Arc::clone(selector)))
                })
            })
            .collect()
    }
    pub(super) fn pending_frame_controllers(&self, owner: &str) -> Vec<(usize, String)> {
        self.pending_frame_controllers
            .get(owner)
            .into_iter()
            .flat_map(|frames| {
                frames
                    .iter()
                    .flat_map(|(ordinal, ids)| ids.iter().map(|id| (*ordinal, id.clone())))
            })
            .collect()
    }
    pub(super) fn journal_frame_selections(
        &self,
        journal: &mut super::schedule_journal::ScheduleJournal,
    ) {
        for (owner, frames) in &self.frame_selections {
            for (&ordinal, facts) in frames {
                journal.demand_facts(
                    Some(owner),
                    (ordinal != usize::MAX).then_some(ordinal),
                    facts,
                );
            }
        }
    }

    pub(super) fn record_frame_selection(
        &mut self,
        owner: &str,
        ordinal: usize,
        controller: String,
        branch: String,
    ) -> bool {
        let selections = self
            .frame_selections
            .entry(owner.to_owned())
            .or_default()
            .entry(ordinal)
            .or_default();
        if selections.contains_key(&controller) {
            return false;
        }
        selections.insert(controller, branch);
        self.frame_dirty = true;
        self.changed_frame_owners.insert(owner.to_owned());
        true
    }
    pub(super) fn is_sparse_template(&self, id: &str) -> bool {
        self.sparse_elements.contains(id)
    }
    pub(super) fn drain_frame_receipts(&mut self) {
        for (id, scope) in std::mem::take(self.carry_scope_receipts.get_mut()) {
            let mut root = scope
                .parent
                .as_ref()
                .map(|(id, _)| id.clone())
                .unwrap_or(id.clone());
            while let Some((parent, _)) = self
                .carry_scopes
                .get(&root)
                .and_then(|scope| scope.parent.as_ref())
            {
                root = parent.clone();
            }
            self.carry_scopes.insert(id, scope);
            self.frame_dirty = true;
            self.changed_frame_owners.insert(root);
        }
        let receipts = std::mem::take(self.frame_receipts.get_mut());
        for (owner, ordinal, controller, branch) in receipts {
            self.record_frame_selection(&owner, ordinal, controller, branch);
        }
    }
    pub(super) fn has_frame_receipts(&self) -> bool {
        !self.frame_receipts.borrow().is_empty() || !self.carry_scope_receipts.borrow().is_empty()
    }
    pub(crate) fn carry_frame_receipts(
        &self,
        site: (&str, usize, Option<&str>),
        graph: &ConditionalDependencyGraph,
        global: &HashMap<String, String>,
        resolver: &dyn ScalarDocumentBindingResolver,
        state: &EvaluationState,
    ) -> bool {
        let _probe = self.actual_reads.suspend();
        let _unproved_generated_consumer = state.generated_read_availability.suspend();
        let (owner, ordinal, source_endpoint) = site;
        let owns_source = |source: &str| {
            source_endpoint.map_or_else(
                || {
                    self.carry_bindings_by_owner
                        .get(
                            self.carry_scopes
                                .get(owner)
                                .map(|scope| scope.template.as_str())
                                .unwrap_or(owner),
                        )
                        .is_some_and(|bindings| {
                            bindings.iter().any(|id| {
                                self.carry_phases_by_access
                                    .get(id)
                                    .is_some_and(|phase| phase.next_endpoint_id == source)
                            })
                        })
                },
                |endpoint| endpoint == source,
            )
        };
        let pending = self
            .pending_frame_controllers
            .get(owner)
            .and_then(|frames| frames.get(&ordinal));
        let facts = self.frame_branch_selections(owner, ordinal, global);
        let mut defer = false;
        for selector in self
            .pending_frame_indices
            .get(owner)
            .and_then(|frames| frames.get(&ordinal))
            .into_iter()
            .flatten()
        {
            if !owns_source(&selector.source_endpoint_id) {
                continue;
            }
            let evaluation = super::evaluate_scalar_expression_with_document_resolver(
                &selector.expression,
                resolver,
                state,
            );
            if let ScalarEvaluation::Ok {
                value: super::scalars::ScalarValue::Number(value),
                ..
            } = evaluation
            {
                if selector.accepts(value) {
                    let receipt = (
                        owner.to_owned(),
                        ordinal,
                        selector.fact_key(),
                        format!("{value}"),
                    );
                    let mut receipts = self.frame_receipts.borrow_mut();
                    if !receipts.contains(&receipt) {
                        receipts.push(receipt);
                    }
                    defer = true;
                }
            }
        }
        for candidate in graph.controller_candidates(&facts) {
            if !pending.is_some_and(|ids| ids.contains(&candidate.controller_id))
                || !owns_source(&candidate.source_endpoint_id)
            {
                continue;
            }
            let Some(expression) = candidate.expression else {
                continue;
            };
            let evaluation = super::evaluate_scalar_expression_with_document_resolver(
                expression, resolver, state,
            );
            if let ScalarEvaluation::Ok { value, r#type } = evaluation {
                let branches = candidate.branches.iter().cloned().collect::<HashSet<_>>();
                if let Some(branch) = super::branch_for_controller_value(&value, &r#type, &branches)
                {
                    let receipt = (owner.to_owned(), ordinal, candidate.controller_id, branch);
                    let mut receipts = self.frame_receipts.borrow_mut();
                    if !receipts.contains(&receipt) {
                        receipts.push(receipt);
                    }
                    defer = true;
                }
            }
        }
        defer
    }
    /// Late nested-frame control facts come from the existing generated
    /// iteration resolver. The document scheduler receives them after the
    /// current invocation and releases newly demanded external dependencies
    /// before selecting that same occurrence again.
    pub(super) fn nested_frame_receipts(
        &self,
        template: &str,
        path: &[ForGroupGeneratedOccurrenceStep],
        graph: &ConditionalDependencyGraph,
        global: &HashMap<String, String>,
        resolver: &dyn ScalarDocumentBindingResolver,
        state: &EvaluationState,
    ) -> bool {
        let _probe = self.actual_reads.suspend();
        let _unproved_generated_consumer = state.generated_read_availability.suspend();
        let endpoint = format!("element:{template}");
        let mut defer = false;
        for request in &self.nested_frames {
            if request.controllers.is_empty()
                || !request.endpoints.contains(&endpoint)
                || path.last().map_or(true, |step| {
                    step.template_for_group_id != request.leaf_owner
                })
            {
                continue;
            }
            let members = state
                .for_group_generated_rows
                .iter()
                .filter(|row| row.template_element_id == request.template);
            let ordinal = members
                .clone()
                .position(|row| {
                    row.occurrence_path.len() == path.len()
                        && occurrence_path_has_prefix(&row.occurrence_path, path)
                })
                .unwrap_or_else(|| members.count());
            if ordinal != request.ordinal {
                continue;
            }
            let facts = self.frame_branch_selections(&request.root_owner, ordinal, global);
            for candidate in graph.controller_candidates(&facts) {
                if !request.controllers.contains(&candidate.controller_id) {
                    continue;
                }
                let Some(expression) = candidate.expression else {
                    continue;
                };
                let evaluation = super::evaluate_scalar_expression_with_document_resolver(
                    expression, resolver, state,
                );
                if let ScalarEvaluation::Ok { value, r#type } = evaluation {
                    let branches = candidate.branches.iter().cloned().collect::<HashSet<_>>();
                    if let Some(branch) =
                        super::branch_for_controller_value(&value, &r#type, &branches)
                    {
                        let receipt = (
                            request.root_owner.clone(),
                            ordinal,
                            candidate.controller_id,
                            branch,
                        );
                        let mut receipts = self.frame_receipts.borrow_mut();
                        if !receipts.contains(&receipt) {
                            receipts.push(receipt);
                        }
                        defer = true;
                    }
                } else if candidate.source_endpoint_id == endpoint {
                    defer = true;
                }
            }
        }
        defer
    }
    pub(super) fn expanded_frame_demand_owners(&self) -> &[ElementId] {
        &self.expanded_frame_demand_owners
    }
    pub(crate) fn frame_binding_requires_demand(&self, id: &str) -> bool {
        self.sparse_bindings.contains(id) || self.frame_sparse_prerequisite_bindings.contains(id)
    }

    pub(super) fn frame_demands(&self, owner: &str) -> Option<&HashMap<usize, HashSet<String>>> {
        self.frame_demands.get(owner)
    }
    pub(super) fn nested_frame_demands(
        &self,
        owner: &str,
        prefix: &[ForGroupGeneratedOccurrenceStep],
        rows: &[ForGroupGeneratedRow],
        count: usize,
    ) -> Option<HashMap<usize, HashSet<String>>> {
        let mut applicable = false;
        let mut frames = HashMap::<usize, HashSet<String>>::new();
        for request in self
            .nested_frames
            .iter()
            .filter(|request| request.leaf_owner == owner)
        {
            applicable = true;
            let members = rows
                .iter()
                .filter(|row| row.template_element_id == request.template);
            let base = members
                .clone()
                .position(|row| occurrence_path_has_prefix(&row.occurrence_path, prefix))
                .unwrap_or_else(|| members.count());
            if request.ordinal >= base && request.ordinal - base < count {
                frames
                    .entry(request.ordinal - base)
                    .or_default()
                    .extend(request.endpoints.iter().cloned());
            }
        }
        applicable.then_some(frames)
    }
    pub(super) fn record_call_binding(
        &self,
        binding: &str,
        ids: &HashMap<ElementId, ElementId>,
        failed: bool,
    ) {
        if let Some(id) = self
            .binding_owners
            .get(binding)
            .and_then(|owner| ids.get(owner))
        {
            if failed {
                self.failed_generated_calls.borrow_mut().insert(id.clone());
            }
            // At frame exit the binding still identifies this exact local execution.
            let mut graph = self.actual_reads.0.as_ref().unwrap().borrow_mut();
            if let Some(local) = graph
                .current
                .get(binding)
                .filter(|key| key.starts_with("local:"))
                .cloned()
            {
                graph
                    .inputs
                    .entry(local)
                    .or_default()
                    .insert(format!("element:{id}"));
            }
        }
    }

    // Keep template-level failures out of the document failure set. Join
    // each failed member to the complete generated path of its owning call.
    pub(super) fn withdrawn_generated(&self, state: &EvaluationState) -> HashSet<ElementId> {
        let rows = &state.for_group_generated_rows;
        let mut failed = self.failed_generated_calls.borrow().clone();
        failed.extend(state.errors.iter().map(|error| error.element_id.clone()));
        let mut ids = HashSet::new();
        for row in rows
            .iter()
            .filter(|row| failed.contains(&row.generated_element_id))
        {
            for (instance, members) in &self.snapshot_members {
                if instance != &row.template_element_id
                    && !members.contains(&row.template_element_id)
                {
                    continue;
                }
                let Some(call) = rows.iter().find(|candidate| {
                    &candidate.template_element_id == instance
                        && occurrence_path_has_prefix(
                            &row.occurrence_path,
                            &candidate.occurrence_path,
                        )
                }) else {
                    continue;
                };
                ids.insert(call.generated_element_id.clone());
                for candidate in rows {
                    if occurrence_path_has_prefix(&candidate.occurrence_path, &call.occurrence_path)
                        && members.contains(&candidate.template_element_id)
                    {
                        ids.insert(candidate.generated_element_id.clone());
                    }
                }
            }
        }
        ids
    }

    // Ordinary loop bodies are roots only in their actual execution frame.
    // Conditional children inherit the selection of their lexical parents.
    #[allow(clippy::too_many_arguments)]
    pub(crate) fn ordinary_frame(
        &self,
        owner: &str,
        templates: &HashSet<ElementId>,
        graph: &ConditionalDependencyGraph,
        branches: &HashMap<String, String>,
        state: &mut EvaluationState,
        resolver: Option<&dyn ScalarDocumentBindingResolver>,
        selection: impl Fn(&str) -> Option<Option<&'static str>>,
        actual_frame: (&str, usize),
    ) -> Option<OrdinaryFrameDemand> {
        let selected_loop = self.generated_query_frames.get(owner);
        if selected_loop.is_none()
            && (self.sparse_elements.contains(owner)
                || !templates
                    .iter()
                    .any(|id| self.sparse_instance_ids.contains(id)))
        {
            return None;
        }
        let mut seeds = Vec::new();
        let mut inactive_elements = HashSet::new();
        for id in templates
            .iter()
            .filter(|id| !self.sparse_elements.contains(*id))
        {
            let mut child = &state.elements[state.elements_by_id[id]];
            let mut guards = Vec::new();
            while let Some(parent_id) = super::types::parent_group_id(child) {
                if parent_id == owner {
                    break;
                }
                let parent = &state.elements[state.elements_by_id[&parent_id]];
                if super::types::element_type(parent) == Some("conditionalGroup") {
                    guards.push((
                        parent_id.to_owned(),
                        child
                            .get("conditionalBranch")
                            .and_then(|v| v.as_str())
                            .unwrap_or("then")
                            .to_owned(),
                    ));
                }
                child = parent;
            }
            let mut active = true;
            for (guard, branch) in guards.into_iter().rev() {
                match selection(&guard) {
                    Some(selected) if selected == Some(branch.as_str()) => {}
                    Some(_) => {
                        inactive_elements.insert(id.clone());
                        active = false;
                        break;
                    }
                    None => {
                        active = false;
                        break;
                    }
                }
            }
            if active {
                seeds.push(format!("element:{id}"));
            }
        }
        if let Some(endpoints) = selected_loop {
            seeds.extend(endpoints.iter().cloned());
        } else {
            for (id, endpoints) in &self.generated_query_frames {
                if templates.contains(id) {
                    seeds.push(format!("element:{id}"));
                    seeds.extend(endpoints.iter().cloned());
                }
            }
        }
        let leaves = seeds.iter().cloned().collect();
        let temporal = self
            .frame_demands
            .get(actual_frame.0)
            .and_then(|frames| frames.get(&actual_frame.1));
        let finish = |mut endpoint_ids: HashSet<String>, inactive_elements: HashSet<ElementId>| {
            if let Some(temporal) = temporal {
                endpoint_ids.extend(temporal.iter().cloned());
            }
            OrdinaryFrameDemand {
                endpoint_ids,
                inactive_elements,
            }
        };
        let mut facts = branches.clone();
        loop {
            let frame = match graph.project_module_demand(
                &self.sparse_instance_ids,
                &seeds,
                &leaves,
                &facts,
            ) {
                Ok(frame) => frame,
                Err(message) => {
                    state.errors.push(super::errors::geometry_error(
                        &state.elements[state.elements_by_id[owner]],
                        message,
                    ));
                    return Some(OrdinaryFrameDemand {
                        endpoint_ids: HashSet::new(),
                        inactive_elements,
                    });
                }
            };
            let Some(resolver) = resolver else {
                return Some(finish(frame.endpoint_ids, inactive_elements));
            };
            let before = facts.len();
            if !frame.pending_controller_ids.is_empty() {
                for candidate in graph.controller_candidates(&facts) {
                    if !frame
                        .pending_controller_ids
                        .contains(&candidate.controller_id)
                        || facts.contains_key(&candidate.controller_id)
                    {
                        continue;
                    }
                    let Some(expression) = candidate.expression else {
                        continue;
                    };
                    if let ScalarEvaluation::Ok { value, r#type } =
                        super::evaluate_scalar_expression_with_document_resolver(
                            expression, resolver, state,
                        )
                    {
                        let choices = candidate.branches.iter().cloned().collect();
                        if let Some(branch) =
                            super::branch_for_controller_value(&value, &r#type, &choices)
                        {
                            facts.insert(candidate.controller_id, branch);
                        }
                    }
                }
            }
            if facts.len() == before {
                return Some(finish(frame.endpoint_ids, inactive_elements));
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub(super) fn allows_generated(
        &self,
        ordinary_frame: Option<&OrdinaryFrameDemand>,
        owner: &str,
        runtime_owner: &str,
        template: &str,
        ordinal: usize,
        path: &[ForGroupGeneratedOccurrenceStep],
        rows: &[ForGroupGeneratedRow],
    ) -> bool {
        if let Some(frame) = ordinary_frame {
            return frame.endpoint_ids.contains(&format!("element:{template}"))
                || frame.inactive_elements.contains(template);
        }
        // Indexed consumers do not turn ordinary loops into sparse loops.
        if !self.is_sparse_template(owner) {
            return true;
        }
        if let Some(frames) = self.frame_demands.get(runtime_owner) {
            return self
                .loop_member_capture_frames
                .get(runtime_owner)
                .and_then(|orders| orders.get(&ordinal))
                .is_some_and(|templates| templates.contains(template))
                || frames
                    .get(&ordinal)
                    .is_some_and(|ids| ids.contains(&format!("element:{template}")));
        }
        let endpoint = format!("element:{template}");
        let mut nested_candidate = false;
        for request in &self.nested_frames {
            if request.leaf_owner != owner && request.ancestors.contains(template) {
                return true;
            }
            if request.leaf_owner != owner
                || (!request.endpoints.contains(&endpoint)
                    && request.capture_template.as_deref() != Some(template))
            {
                continue;
            }
            nested_candidate = true;
            let members = rows
                .iter()
                .filter(|row| row.template_element_id == request.template);
            let actual = members
                .clone()
                .position(|row| {
                    row.occurrence_path.len() == path.len()
                        && occurrence_path_has_prefix(&row.occurrence_path, path)
                })
                .unwrap_or_else(|| members.count());
            if actual == request.ordinal {
                return true;
            }
        }
        if nested_candidate {
            return false;
        }
        self.allows_element(template)
    }
    pub(super) fn capture_only_generated(
        &self,
        owner: &str,
        runtime_owner: &str,
        template: &str,
        ordinal: usize,
        path: &[ForGroupGeneratedOccurrenceStep],
        rows: &[ForGroupGeneratedRow],
    ) -> bool {
        if !self.is_sparse_template(owner) {
            return false;
        }
        let endpoint = format!("element:{template}");
        if self
            .frame_demands
            .get(runtime_owner)
            .and_then(|frames| frames.get(&ordinal))
            .is_some_and(|ids| ids.contains(&endpoint))
        {
            return false;
        }
        if self
            .loop_member_capture_frames
            .get(runtime_owner)
            .and_then(|frames| frames.get(&ordinal))
            .is_some_and(|ids| ids.contains(template))
        {
            return true;
        }
        let mut capture = false;
        let mut drawable = false;
        for request in &self.nested_frames {
            if request.leaf_owner != owner
                || (request.capture_template.as_deref() != Some(template)
                    && !request.endpoints.contains(&endpoint))
            {
                continue;
            }
            let members = rows
                .iter()
                .filter(|row| row.template_element_id == request.template);
            let actual = members
                .clone()
                .position(|row| {
                    row.occurrence_path.len() == path.len()
                        && occurrence_path_has_prefix(&row.occurrence_path, path)
                })
                .unwrap_or_else(|| members.count());
            if actual == request.ordinal {
                capture |= request.capture_template.as_deref() == Some(template);
                drawable |= request.endpoints.contains(&endpoint);
            }
        }
        capture && !drawable
    }
    pub(super) fn allows_element(&self, id: &str) -> bool {
        let endpoint = format!("element:{id}");
        if self.projection.as_ref().is_some_and(|projection| {
            projection.pending_generation_endpoints.contains(&endpoint)
                && !projection
                    .generated_occurrences
                    .iter()
                    .any(|request| request.generation_endpoint_id == endpoint)
        }) {
            return false;
        }
        !self.sparse_elements.contains(id)
            || self.sparse_instance_ids.contains(id)
            || self.endpoint_demanded(&format!("element:{id}"))
    }
    fn pending_index_source(&self, key: &str) -> bool {
        self.projection.as_ref().is_some_and(|projection| {
            projection
                .pending_indices
                .values()
                .any(|index| index.source_endpoint_id == key)
        })
    }
    pub(super) fn pending_indices(&self) -> Vec<Arc<ModuleDemandIndex>> {
        self.projection
            .as_ref()
            .map(|projection| projection.pending_indices.values().cloned().collect())
            .unwrap_or_default()
    }
    pub(super) fn allows_geometry_value(&self, entry: &GeometryValueProgramEntry) -> bool {
        let key = geometry_value_endpoint_id(&entry.occurrence);
        (!self.sparse_values.contains(&key) || self.endpoint_demanded(&key))
            && !self.pending_index_source(&key)
    }
    pub(super) fn demanded_binding_ids(&self) -> HashSet<String> {
        let mut required = self
            .sparse_bindings
            .iter()
            .filter(|id| self.endpoint_demanded(&format!("binding:{id}")))
            .cloned()
            .collect::<HashSet<_>>();
        required.extend(
            self.versions_by_binding
                .iter()
                .filter(|(id, version)| {
                    self.sparse_bindings.contains(id) && self.endpoint_demanded(version)
                })
                .map(|(id, _)| id.clone()),
        );
        required.retain(|id| {
            let key = format!("binding:{id}");
            !self.pending_index_source(&key)
                && !self
                    .projection
                    .as_ref()
                    .is_some_and(|p| p.pending_controller_sources.contains(&key))
        });
        required
    }
    pub(super) fn sparse_binding_ids(&self) -> HashSet<String> {
        self.sparse_bindings.clone()
    }
    pub(super) fn allows_controller(&self, id: &str, source_endpoint: &str) -> bool {
        // Ordinary roots keep their existing controller admission. A private
        // controller can be evaluated only when its source is demanded.
        if self.frame_controller_ids.contains(id) {
            return false;
        }
        self.projection
            .as_ref()
            .is_some_and(|p| p.pending_controller_ids.contains(id))
            || (!self.pending_index_source(source_endpoint)
                && !self.sparse_values.contains(source_endpoint)
                && !source_endpoint
                    .strip_prefix("binding:")
                    .is_some_and(|id| self.sparse_bindings.contains(id))
                && self.endpoint_demanded(source_endpoint))
    }
}

// Publication-only edges. A scope guard restores the suspended consumer when
// a lookup enters a declaration, a nested occurrence, or a deferred expression.
#[derive(Clone, Default)]
pub(crate) struct ActualReads(Option<std::rc::Rc<RefCell<ReadGraph>>>);
#[derive(Default)]
struct ReadGraph {
    last_publication: HashMap<String, String>,
    owner: Option<String>,
    inputs: HashMap<String, HashSet<String>>,
    current: HashMap<String, String>,
    geometry_carry_owners: HashSet<String>,
    geometry_slots: HashMap<String, String>,
    captured: HashMap<String, HashMap<String, String>>,
    next: usize,
}
pub(crate) struct ReadScope(ActualReads, Option<String>);
impl Drop for ReadScope {
    fn drop(&mut self) {
        if let Some(graph) = &self.0 .0 {
            graph.borrow_mut().owner = self.1.take();
        }
    }
}
impl ActualReads {
    pub(super) fn suspend(&self) -> ReadScope {
        let previous = self.0.as_ref().and_then(|g| g.borrow_mut().owner.take());
        ReadScope(self.clone(), previous)
    }

    pub(crate) fn enter(&self, kind: &str, id: &str) -> ReadScope {
        let previous = self
            .0
            .as_ref()
            .and_then(|g| g.borrow_mut().owner.replace(format!("{kind}:{id}")));
        ReadScope(self.clone(), previous)
    }
    // An inline geometry construction reuses its occurrence storage on every
    // iteration. Its inputs belong to this commit, not the shared template.
    pub(crate) fn carry_geometry(&self, occurrence: &super::GeometryValueOccurrence) {
        let Some(graph) = &self.0 else { return };
        let mut g = graph.borrow_mut();
        if let Some(owner) = g.owner.clone() {
            let key = super::conditional_dependency_runtime::geometry_value_endpoint_id(occurrence);
            g.current.insert(key.clone(), owner.clone());
            g.inputs.insert(key, HashSet::from([owner]));
        }
    }
    pub(crate) fn geometry_owner(
        &self,
        occurrence: &super::GeometryValueOccurrence,
    ) -> Option<ReadScope> {
        let graph = self.0.as_ref()?;
        let key = super::conditional_dependency_runtime::geometry_value_endpoint_id(occurrence);
        let mut g = graph.borrow_mut();
        if g.current.contains_key(&key) {
            return None;
        }
        let previous = g.owner.replace(key);
        Some(ReadScope(self.clone(), previous))
    }
    pub(crate) fn geometry(&self, occurrence: &super::GeometryValueOccurrence) {
        let Some(graph) = &self.0 else { return };
        let mut g = graph.borrow_mut();
        if let Some(owner) = g.owner.clone() {
            let key = super::conditional_dependency_runtime::geometry_value_endpoint_id(occurrence);
            let input = g.current.get(&key).cloned().unwrap_or(key);
            if input != owner {
                g.inputs.entry(owner).or_default().insert(input);
            }
        }
    }
    pub(crate) fn frame(&self) -> usize {
        self.0.as_ref().map_or(0, |g| {
            let mut g = g.borrow_mut();
            g.next += 1;
            g.next
        })
    }
    // Capture identities only. A literal collection does not consume every
    // member when it is committed. The selected member adds the edge later.
    pub(crate) fn capture_bindings<'a>(&self, ids: impl Iterator<Item = &'a String>) {
        let Some(graph) = &self.0 else { return };
        let mut graph = graph.borrow_mut();
        let Some(owner) = graph.owner.clone() else {
            return;
        };
        for id in ids {
            if let Some(endpoint) = graph.current.get(id).cloned() {
                graph
                    .captured
                    .entry(owner.clone())
                    .or_default()
                    .entry(id.clone())
                    .or_insert(endpoint);
            }
        }
    }
    pub(crate) fn forward_collection(&self, id: &str) {
        self.read("binding", id);
        let Some(graph) = &self.0 else { return };
        let mut graph = graph.borrow_mut();
        let Some(owner) = graph.owner.clone() else {
            return;
        };
        if let Some(bindings) = graph
            .current
            .get(id)
            .and_then(|key| graph.captured.get(key))
            .cloned()
        {
            graph.captured.insert(owner, bindings);
        }
    }
    pub(crate) fn read_member(&self, collection: &str, id: &str) {
        let Some(graph) = &self.0 else { return };
        let mut graph = graph.borrow_mut();
        let Some(owner) = graph.owner.clone() else {
            return;
        };
        let endpoint = graph
            .current
            .get(collection)
            .and_then(|key| graph.captured.get(key))
            .and_then(|bindings| bindings.get(id))
            .or_else(|| graph.current.get(id))
            .cloned()
            .unwrap_or_else(|| format!("binding:{id}"));
        graph.inputs.entry(owner).or_default().insert(endpoint);
    }
    // The synthetic value slot and the binding share a snapshot. Register
    // the slot now but publish it only at the simultaneous commit.
    pub(crate) fn geometry_slot(&self, occurrence: &super::GeometryValueOccurrence) {
        if let Some(graph) = &self.0 {
            graph.borrow_mut().geometry_slots.insert(
                occurrence.source_statement_id.clone(),
                geometry_value_endpoint_id(occurrence),
            );
        }
    }
    pub(crate) fn geometry_carry_owner(&self, id: &str) {
        if let Some(graph) = &self.0 {
            graph
                .borrow_mut()
                .geometry_carry_owners
                .insert(id.to_owned());
        }
    }
    pub(crate) fn carry(&self, binding: &str, pending: &mut Vec<(String, String)>) -> ReadScope {
        let frame = self.frame();
        if self.0.is_some() {
            pending.push((binding.to_owned(), format!("carry:{frame}")));
        }
        self.enter("carry", &frame.to_string())
    }
    // All next expressions observe the same incoming snapshot. Only the
    // latest committed endpoint escapes through the authored binding.
    pub(crate) fn commit_carries(&self, pending: Vec<(String, String)>) {
        if let Some(graph) = &self.0 {
            let mut graph = graph.borrow_mut();
            for (id, endpoint) in pending {
                graph
                    .inputs
                    .insert(format!("binding:{id}"), HashSet::from([endpoint.clone()]));
                if let Some(key) = graph.geometry_slots.get(&id).cloned() {
                    graph
                        .inputs
                        .insert(key.clone(), HashSet::from([endpoint.clone()]));
                    graph.current.insert(key, endpoint.clone());
                }
                graph.current.insert(id, endpoint);
            }
        }
    }
    pub(crate) fn publish_version(&self, id: &str, version: &str) {
        if let Some(graph) = &self.0 {
            let mut graph = graph.borrow_mut();
            let endpoint = format!("version:{version}");
            graph.current.insert(id.into(), endpoint.clone());
            graph
                .inputs
                .insert(format!("binding:{id}"), HashSet::from([endpoint]));
        }
    }
    // History retains the last local execution. Never link all occurrences
    // back through a shared authored declaration.
    pub(crate) fn withdrawn_local(&self, id: &str, unavailable: &HashSet<String>) -> bool {
        self.0.as_ref().is_some_and(|graph| {
            graph
                .borrow()
                .current
                .get(id)
                .is_some_and(|key| key.starts_with("local:") && unavailable.contains(key))
        })
    }
    // Materialization precedes execution. Keep each member's reads detached
    // from the loop owner until its ordinal becomes the active frame.
    pub(crate) fn member(&self, members: &mut Vec<usize>) -> ReadScope {
        let frame = self.frame();
        if self.0.is_some() {
            members.push(frame);
        }
        self.enter("local", &frame.to_string())
    }

    pub(crate) fn bind_member(&self, id: &str, members: &[usize], index: usize) {
        if let (Some(graph), Some(frame)) = (&self.0, members.get(index)) {
            graph
                .borrow_mut()
                .current
                .insert(id.into(), format!("local:{frame}"));
        }
    }

    pub(crate) fn local(&self, id: &str) -> ReadScope {
        let frame = self.frame();
        if let Some(g) = &self.0 {
            g.borrow_mut()
                .current
                .insert(id.into(), format!("local:{frame}"));
        }
        self.enter("local", &frame.to_string())
    }
    pub(crate) fn stage(&self, id: &str, path: Option<&[String]>) {
        if self.0.is_none() {
            return;
        }
        self.read("element", id);
        let key = match path {
            Some(path) if !path.is_empty() => super::transformation_stage_key(id, path),
            _ => format!("{id}\0*\0final"),
        };
        self.read("geometry-stage", &key);
    }

    pub(super) fn previous_publication(&self, id: &str) {
        let Some(graph) = &self.0 else { return };
        let mut graph = graph.borrow_mut();
        if let (Some(owner), Some(previous)) =
            (graph.owner.clone(), graph.last_publication.get(id).cloned())
        {
            graph.inputs.entry(owner).or_default().insert(previous);
        }
    }

    pub(super) fn publish_stage(&self, key: &str) {
        let Some(graph) = &self.0 else { return };
        let mut graph = graph.borrow_mut();
        if let Some(owner) = graph.owner.clone() {
            graph
                .inputs
                .entry(format!("geometry-stage:{key}"))
                .or_default()
                .insert(owner);
        }
    }

    pub(super) fn publish_current(&self, id: &str) {
        let Some(graph) = &self.0 else { return };
        self.publish_stage(&format!("{id}\0*\0final"));
        let mut graph = graph.borrow_mut();
        if let Some(owner) = graph.owner.clone() {
            graph.last_publication.insert(id.into(), owner);
        }
    }

    pub(crate) fn read(&self, kind: &str, id: &str) {
        let Some(graph) = &self.0 else { return };
        let mut g = graph.borrow_mut();
        let Some(owner) = g.owner.clone() else { return };
        let input = if kind == "binding" {
            g.current.get(id).cloned()
        } else {
            None
        }
        .unwrap_or_else(|| format!("{kind}:{id}"));
        g.inputs.entry(owner).or_default().insert(input);
    }
}
