//! Calculation-only call demand is a projection of the canonical graph.
//! This owner neither evaluates geometry nor orders scheduler work.
use std::collections::{HashMap, HashSet};

use super::conditional_dependency_runtime::{
    geometry_value_endpoint_id, ConditionalDependencyGraph, ModuleDemandProjection,
    ModuleDemandScope,
};
use super::geometry_value_runtime::GeometryValueProgramEntry;
use super::scalars::{ValidatedBindingVersions, ValidatedScalarProgram};
use super::types::{element_id, ElementId, EvaluationState, ModuleMaterializationSnapshotInput};

pub(super) struct ModuleDemandExecution {
    pub(super) sparse_instance_ids: HashSet<ElementId>,
    sparse_elements: HashSet<ElementId>,
    sparse_values: HashSet<String>,
    sparse_bindings: HashSet<String>,
    ordinary_value_roots: Vec<String>,
    ordinary_binding_roots: Vec<String>,
    known_leaves: HashSet<String>,
    versions_by_binding: Vec<(String, String)>,
    projection: Option<ModuleDemandProjection>,
    previous_roots: Vec<String>,
    previous_branches: HashMap<String, String>,
    previous_conditional_groups: HashMap<ElementId, Option<&'static str>>,
    requested_instance_ids: HashSet<ElementId>,
    snapshot_members: HashMap<ElementId, Vec<ElementId>>,
    instance_paths: HashMap<ElementId, Vec<String>>,
    binding_owners: HashMap<String, ElementId>,
    value_owner_paths: Vec<(String, Vec<String>)>,
}

impl ModuleDemandExecution {
    pub(super) fn new(
        scope: &ModuleDemandScope,
        snapshots: &[ModuleMaterializationSnapshotInput],
        geometry_values: &[GeometryValueProgramEntry],
        binding_versions: Option<&ValidatedBindingVersions>,
        scalar_program: Option<&ValidatedScalarProgram>,
    ) -> Self {
        let sparse_instance_ids = scope.sparse_instance_ids.clone();
        let mut sparse_elements = sparse_instance_ids.clone();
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
        let mut ordinary_binding_roots = Vec::new();
        let mut versions_by_binding = Vec::new();
        if let Some(versions) = binding_versions {
            for version in &versions.versions {
                let id = format!("binding:{}", version.binding_id);
                let version_id = format!("version:{}", version.version_id);
                known_leaves.insert(id.clone());
                known_leaves.insert(version_id.clone());
                versions_by_binding.push((version.binding_id.clone(), version_id));
                if !sparse_bindings.contains(&version.binding_id) {
                    ordinary_binding_roots.push(id);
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
                    ordinary_binding_roots.push(id);
                }
            }
        }
        Self {
            sparse_instance_ids,
            sparse_elements,
            sparse_values,
            sparse_bindings,
            ordinary_value_roots,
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
            binding_owners: scope.binding_owners.clone(),
            value_owner_paths,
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
            && &self.previous_conditional_groups == conditional_groups
            && &self.previous_branches == branch_selections
        {
            return Ok(false);
        }
        let mut roots = self.ordinary_binding_roots.clone();
        roots.extend(self.ordinary_value_roots.iter().cloned());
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
            && self.previous_roots == roots
            && &self.previous_branches == branch_selections
        {
            self.previous_conditional_groups = conditional_groups.clone();
            return Ok(false);
        }
        self.previous_roots = roots.clone();
        self.previous_branches = branch_selections.clone();
        self.previous_conditional_groups = conditional_groups.clone();
        let projection = match graph.project_module_demand(
            &self.sparse_instance_ids,
            &roots,
            &known_leaves,
            branch_selections,
        ) {
            Ok(value) => value,
            Err(error) => {
                self.projection = None;
                self.requested_instance_ids.clear();
                return Err(error);
            }
        };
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
        self.requested_instance_ids = requested;
        self.projection = Some(projection);
        Ok(true)
    }

    fn endpoint_demanded(&self, id: &str) -> bool {
        self.projection
            .as_ref()
            .is_some_and(|projection| projection.endpoint_ids.contains(id))
    }

    pub(super) fn requests_instance(&self, id: &str) -> bool {
        !self.sparse_instance_ids.contains(id) || self.requested_instance_ids.contains(id)
    }

    pub(super) fn allows_element(&self, id: &str) -> bool {
        !self.sparse_elements.contains(id)
            || self.sparse_instance_ids.contains(id)
            || self.endpoint_demanded(&format!("element:{id}"))
    }
    pub(super) fn allows_geometry_value(&self, entry: &GeometryValueProgramEntry) -> bool {
        let key = geometry_value_endpoint_id(&entry.occurrence);
        !self.sparse_values.contains(&key) || self.endpoint_demanded(&key)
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
        required
    }
    pub(super) fn sparse_binding_ids(&self) -> HashSet<String> {
        self.sparse_bindings.clone()
    }
    pub(super) fn allows_controller(&self, id: &str, source_endpoint: &str) -> bool {
        // Ordinary roots keep their existing controller admission. A private
        // controller can be evaluated only when its source is demanded.
        self.projection
            .as_ref()
            .is_some_and(|p| p.pending_controller_ids.contains(id))
            || self.endpoint_demanded(source_endpoint)
    }
}
