//! Recursive expansion runtime for the generic (non-mutation-owned) forGroup
//! iteration path. Mirrors `ForGroupExecutionRuntime`'s shape - same owned
//! template-id filtering and explicit ancestor-iteration-variable threading.
//! It shares the prepared iteration sequence with the mutation runtime and
//! adds typed ancestor values through a narrow resolver adapter. A generated
//! nested template with an ordered owner is handed to the existing scheduler
//! with that concrete occurrence's frame inputs.

use super::*;
use crate::evaluation::for_group::{
    expand_for_group_iteration_from_template, for_group_owned_template_ids,
    is_root_number_collection_iteration, iteration_local_variables, prepare_for_group_iterations,
    record_for_group_expected_occurrences, IterationScalarBindingResolver,
    PreparedForGroupIterations,
};
use crate::evaluation::text_evaluator::TextIterationNumber;
use crate::evaluation::types::element_name;

pub(super) struct GenericForGroupRuntime<'a> {
    module_demand: Option<&'a super::module_demand::ModuleDemandExecution>,
    dependency_graph: Option<&'a ConditionalDependencyGraph>,
    branch_selections: &'a HashMap<String, String>,
    original_elements: &'a [Value],
    transformation_recipes: &'a [Value],
    base_effective_enabled_ids: &'a HashSet<ElementId>,
    entries_by_element_id: &'a HashMap<ElementId, Vec<ValidatedPropertyBinding>>,
    numeric_entries_by_element_id: &'a HashMap<ElementId, Vec<ValidatedNumericBinding>>,
    condition_by_element_id: &'a HashMap<ElementId, TypedScalarExpression>,
    text_templates_by_element_id: &'a HashMap<ElementId, ValidatedTextTemplate>,
    source_statement_indices: &'a HashMap<ElementId, usize>,
    fallback_scalar_binding_resolver: Option<&'a dyn ScalarDocumentBindingResolver>,
    effective_visible_element_ids: &'a mut Vec<ElementId>,
    effective_enabled_ids: &'a mut HashSet<ElementId>,
    effective_enabled_order: &'a mut Vec<ElementId>,
    conditional_group_states: &'a mut HashMap<ElementId, Option<&'static str>>,
    condition_inactive_ids: &'a mut HashSet<ElementId>,
    visibility_admissions: Option<&'a mut Vec<GeneratedVisibilityAdmission>>,
    record_fields: Vec<(String, ScalarEvaluation)>,
    pub(super) replay_requested: bool,
}

impl<'a> GenericForGroupRuntime<'a> {
    #[allow(clippy::too_many_arguments)]
    pub(super) fn new(
        dependency_graph: Option<&'a ConditionalDependencyGraph>,
        branch_selections: &'a HashMap<String, String>,
        original_elements: &'a [Value],
        transformation_recipes: &'a [Value],
        base_effective_enabled_ids: &'a HashSet<ElementId>,
        entries_by_element_id: &'a HashMap<ElementId, Vec<ValidatedPropertyBinding>>,
        numeric_entries_by_element_id: &'a HashMap<ElementId, Vec<ValidatedNumericBinding>>,
        condition_by_element_id: &'a HashMap<ElementId, TypedScalarExpression>,
        text_templates_by_element_id: &'a HashMap<ElementId, ValidatedTextTemplate>,
        source_statement_indices: &'a HashMap<ElementId, usize>,
        fallback_scalar_binding_resolver: Option<&'a dyn ScalarDocumentBindingResolver>,
        effective_visible_element_ids: &'a mut Vec<ElementId>,
        effective_enabled_ids: &'a mut HashSet<ElementId>,
        effective_enabled_order: &'a mut Vec<ElementId>,
        conditional_group_states: &'a mut HashMap<ElementId, Option<&'static str>>,
        condition_inactive_ids: &'a mut HashSet<ElementId>,
        visibility_admissions: Option<&'a mut Vec<GeneratedVisibilityAdmission>>,
    ) -> Self {
        Self {
            module_demand: None,
            dependency_graph,
            branch_selections,
            original_elements,
            transformation_recipes,
            base_effective_enabled_ids,
            entries_by_element_id,
            numeric_entries_by_element_id,
            condition_by_element_id,
            text_templates_by_element_id,
            source_statement_indices,
            fallback_scalar_binding_resolver,
            effective_visible_element_ids,
            effective_enabled_ids,
            effective_enabled_order,
            conditional_group_states,
            condition_inactive_ids,
            visibility_admissions,
            record_fields: Vec::new(),
            replay_requested: false,
        }
    }

    pub(super) fn with_module_demand(
        mut self,
        demand: Option<&'a super::module_demand::ModuleDemandExecution>,
    ) -> Self {
        self.module_demand = demand;
        self
    }

    #[allow(clippy::too_many_arguments)]
    pub(super) fn run<const GRAPH_REQUEST: bool>(
        &mut self,
        mutation_resolver: &mut Option<ScalarMutationResolver<'_>>,
        template_for_group: &Value,
        instance_for_group: &Value,
        prepared_iterations: PreparedForGroupIterations,
        ancestor_iteration_variables: &[Value],
        ancestor_iteration_binding_ids: &[String],
        ancestor_iteration_value_overrides: &[Option<scalars::ScalarEvaluation>],
        ancestor_element_id_map: &HashMap<ElementId, ElementId>,
        ancestor_occurrence_path: &[types::ForGroupGeneratedOccurrenceStep],
        state: &mut EvaluationState,
    ) {
        // Decide once per owner. The ordinary specialization cannot touch
        // generated inspection state within the iteration or drawable loops.
        let generated = state
            .local_loop_inspection
            .as_ref()
            .and_then(|request| request.generated_legacy.as_ref())
            .is_some_and(|request| {
                ancestor_occurrence_path.is_empty()
                    && template_for_group
                        .get("id")
                        .and_then(Value::as_str)
                        .is_some_and(|owner| {
                            instance_for_group.get("id").and_then(Value::as_str) == Some(owner)
                                && request.matches_owner_route(
                                    owner,
                                    local_loop_inspection::Route::Generic,
                                )
                        })
            });
        if generated {
            self.run_owner::<GRAPH_REQUEST, true>(
                mutation_resolver,
                template_for_group,
                instance_for_group,
                prepared_iterations,
                ancestor_iteration_variables,
                ancestor_iteration_binding_ids,
                ancestor_iteration_value_overrides,
                ancestor_element_id_map,
                ancestor_occurrence_path,
                state,
            )
        } else {
            self.run_owner::<GRAPH_REQUEST, false>(
                mutation_resolver,
                template_for_group,
                instance_for_group,
                prepared_iterations,
                ancestor_iteration_variables,
                ancestor_iteration_binding_ids,
                ancestor_iteration_value_overrides,
                ancestor_element_id_map,
                ancestor_occurrence_path,
                state,
            )
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn run_owner<const GRAPH_REQUEST: bool, const GENERATED: bool>(
        &mut self,
        mutation_resolver: &mut Option<ScalarMutationResolver<'_>>,
        template_for_group: &Value,
        instance_for_group: &Value,
        prepared_iterations: PreparedForGroupIterations,
        ancestor_iteration_variables: &[Value],
        ancestor_iteration_binding_ids: &[String],
        ancestor_iteration_value_overrides: &[Option<scalars::ScalarEvaluation>],
        ancestor_element_id_map: &HashMap<ElementId, ElementId>,
        ancestor_occurrence_path: &[types::ForGroupGeneratedOccurrenceStep],
        state: &mut EvaluationState,
    ) {
        let template_for_group_id = element_id(template_for_group)
            .expect("forGroup template must have a validated element id");
        if let (Some(demand), Some(parent), Some(runtime_id)) = (
            self.module_demand,
            ancestor_occurrence_path.last(),
            element_id(instance_for_group),
        ) {
            let parent_owner = ancestor_element_id_map
                .get(&parent.template_for_group_id)
                .cloned()
                .unwrap_or_else(|| parent.template_for_group_id.clone());
            if demand.register_nested_carry_frames(
                &runtime_id,
                &template_for_group_id,
                prepared_iterations.iteration_values.len(),
                parent_owner,
                parent.iteration_index,
            ) {
                self.replay_requested = true;
                return;
            }
        }
        let iteration_binding_id = format!("binding:iteration:{template_for_group_id}");
        let journal_invocation = state.schedule_journal.as_mut().and_then(|journal| {
            journal.enter_loop(
                template_for_group,
                instance_for_group,
                ancestor_occurrence_path,
                &iteration_binding_id,
                &prepared_iterations,
            )
        });
        let PreparedForGroupIterations {
            member_reads,
            range_bounds: _,
            iteration_values,
            iteration_value_overrides,
            mut geometry_members,
            selected_record_source,
        } = prepared_iterations;
        let observing = state.local_loop_inspection.as_mut().map_or(
            local_loop_inspection::Observation::None,
            |request| {
                request.begin(
                    template_for_group,
                    instance_for_group,
                    (ancestor_occurrence_path, ancestor_iteration_variables),
                    local_loop_inspection::Route::Generic,
                    iteration_values.len(),
                    (
                        iteration_value_overrides.iter().any(Option::is_some),
                        template_for_group["iterationSourceValueId"]
                            .as_str()
                            .and_then(|id| state.geometry_collection_nodes.get(id))
                            .is_some_and(|node| {
                                matches!(
                                    node.as_ref(),
                                    types::GeometryInputCollectionNode::Leaf { .. }
                                )
                            }),
                    ),
                )
            },
        );
        let owned_template_ids_vec =
            for_group_owned_template_ids(self.original_elements, &template_for_group_id);
        if let Some(runtime) = element_id(instance_for_group) {
            super::generated_ordinal_rows::record_scoped_generated_loop(
                state,
                &template_for_group_id,
                &runtime,
                ancestor_element_id_map,
                ancestor_occurrence_path,
                super::generated_ordinal_rows::ScopedCountReceipt::Complete(iteration_values.len()),
                super::generated_ordinal_rows::ScopedLoopCountReason::Prepared,
                || owned_template_ids_vec.iter().cloned(),
            );
        }
        record_for_group_expected_occurrences(
            self.original_elements,
            &template_for_group_id,
            iteration_values.len(),
            state,
        );
        let owned_template_ids: HashSet<ElementId> = owned_template_ids_vec.into_iter().collect();
        let loop_id = element_id(instance_for_group);
        let instance_is_visible = loop_id
            .as_ref()
            .is_some_and(|id| self.effective_visible_element_ids.contains(id));

        let previous_geometry_binder = state.geometry_value_binders.remove(&iteration_binding_id);
        let previous_none = state
            .explicit_none_geometry_binders
            .remove(&iteration_binding_id);
        let ancestor_record_field_count = self.record_fields.len();
        let whole_record_alias = if selected_record_source.is_some()
            || (ancestor_occurrence_path.is_empty()
                && loop_id.as_deref() == Some(template_for_group_id.as_str()))
        {
            mutation_resolver
                .as_ref()
                .and_then(|resolver| resolver.generic_whole_record_alias(&template_for_group_id))
        } else {
            None
        };
        for (iteration_index, variable_value) in iteration_values.iter().copied().enumerate() {
            let _selected_geometry_frame = state
                .generated_occurrence_input_inspection
                .as_ref()
                .and_then(|request| {
                    request.geometry_frame_scope(
                        ancestor_occurrence_path,
                        &template_for_group_id,
                        iteration_index,
                    )
                });

            state
                .actual_reads
                .bind_member(&iteration_binding_id, &member_reads, iteration_index);
            if let Some(journal) = state.schedule_journal.as_mut() {
                journal.begin_iteration(iteration_index);
            }
            if let (Some(resolver), Some(alias)) =
                (mutation_resolver.as_mut(), whole_record_alias.as_ref())
            {
                resolver.set_selected_record_iteration(
                    alias,
                    iteration_index,
                    iteration_values.len(),
                    selected_record_source.as_ref(),
                );
            }
            if GENERATED && observing == local_loop_inspection::Observation::Selected {
                let diagnostic_count = state.frame_diagnostic_count();
                if let Some(request) = state.local_loop_inspection.as_mut() {
                    request.begin_generated_frame(
                        &template_for_group_id,
                        local_loop_inspection::Route::Generic,
                        &iteration_binding_id,
                        iteration_index,
                        variable_value,
                        diagnostic_count,
                    );
                }
            }
            if geometry_members.is_explicit_none(iteration_index) {
                state
                    .explicit_none_geometry_binders
                    .insert(iteration_binding_id.clone());
            }
            if let Some(member) = geometry_members.take_target(iteration_index) {
                state
                    .geometry_value_binders
                    .insert(iteration_binding_id.clone(), member);
            }
            self.record_fields.truncate(ancestor_record_field_count);
            let document_resolver = mutation_resolver
                .as_ref()
                .map(|resolver| resolver as &dyn ScalarDocumentBindingResolver)
                .or(self.fallback_scalar_binding_resolver);
            super::geometry_value_runtime::refresh_lazy_geometry_frame(
                state,
                &template_for_group_id,
                true,
                |occurrence| {
                    if let Some(resolver) = document_resolver {
                        resolver.refresh_geometry_materialization_occurrence(occurrence);
                    }
                },
            );
            if let Some(resolver) = document_resolver {
                let fields = resolver.resolve_generic_record_fields(
                    &template_for_group_id,
                    variable_value,
                    state,
                );
                if let Some(journal) = state.schedule_journal.as_mut() {
                    journal.record_fields(&fields);
                }
                self.record_fields.extend(fields);
            }
            let (generated, rows, iteration_variable, occurrence_path) =
                expand_for_group_iteration_from_template(
                    self.original_elements,
                    instance_for_group,
                    Some(&template_for_group_id),
                    iteration_index,
                    variable_value,
                    ancestor_element_id_map,
                    ancestor_occurrence_path,
                );
            for row in rows
                .into_iter()
                .filter(|row| owned_template_ids.contains(&row.template_element_id))
            {
                if let Some(journal) = state.schedule_journal.as_mut() {
                    journal.generated_row(&row);
                }
                if self
                    .module_demand
                    .map_or(true, |demand| demand.register_row(&row))
                {
                    state
                        .scoped_generated_expected_counts
                        .publish(&row, state.for_group_generated_rows.len());
                    state.for_group_generated_rows.push(row);
                }
            }
            let mut child_ancestor_iteration_variables = ancestor_iteration_variables.to_vec();
            child_ancestor_iteration_variables.push(iteration_variable);
            let mut child_ancestor_iteration_binding_ids = ancestor_iteration_binding_ids.to_vec();
            child_ancestor_iteration_binding_ids.push(iteration_binding_id.clone());
            let mut child_ancestor_iteration_value_overrides =
                ancestor_iteration_value_overrides.to_vec();
            child_ancestor_iteration_value_overrides.push(
                iteration_value_overrides
                    .get(iteration_index)
                    .cloned()
                    .unwrap_or(None),
            );
            let mut child_ancestor_element_id_map = ancestor_element_id_map.clone();
            for (generated_element, template_id) in &generated {
                if owned_template_ids.contains(template_id) {
                    if let Some(generated_id) = element_id(generated_element) {
                        child_ancestor_element_id_map.insert(template_id.clone(), generated_id);
                    }
                }
            }
            // Preserve the ordinary per-iteration declaration cache for the
            // static resolver. The mutation resolver has no declaration cache
            // here and is reborrowed for each drawable, so a nested ordered
            // occurrence can commit before the next sibling reads its result.
            let iteration_resolver = self
                .fallback_scalar_binding_resolver
                .filter(|_| mutation_resolver.is_none())
                .map(|resolver| {
                    IterationScalarBindingResolver::new(
                        resolver,
                        &child_ancestor_iteration_variables,
                        &child_ancestor_iteration_binding_ids,
                        &child_ancestor_iteration_value_overrides,
                    )
                    .with_local_declarations(&child_ancestor_iteration_binding_ids)
                    .with_geometry_element_ids(Some(&child_ancestor_element_id_map))
                });
            let active_resolver = iteration_resolver
                .as_ref()
                .map(|resolver| resolver as &dyn ScalarDocumentBindingResolver);
            let text_iteration_number = if ancestor_occurrence_path.is_empty()
                && is_root_number_collection_iteration(template_for_group)
            {
                child_ancestor_iteration_variables
                    .last()
                    .zip(
                        child_ancestor_iteration_value_overrides
                            .last()
                            .and_then(Option::as_ref),
                    )
                    .and_then(|(variable, value)| TextIterationNumber::from_frame(variable, value))
            } else {
                None
            };
            let mut selections = HashMap::new();
            let mut ordinary_frame_dirty = true;
            let mut ordinary_frame = None;
            // Pending cells stay in the source-ordered frame until an
            // actual condition receipt releases them. Retired cells are taken
            // exactly once, without cloning the ordinary geometry payload.
            let mut pending: Vec<_> = generated.into_iter().map(Some).collect();
            let mut cursor = 0;
            while cursor < pending.len() {
                let index = cursor;
                cursor += 1;
                let Some((generated_element, template_id)) = pending[index].as_ref() else {
                    continue;
                };
                if ordinary_frame_dirty {
                    ordinary_frame = if let (Some(demand), Some(graph)) =
                        (self.module_demand, self.dependency_graph)
                    {
                        let mutation_frame = mutation_resolver.as_ref().map(|resolver| {
                            IterationScalarBindingResolver::from_exact_iteration_bindings(
                                resolver,
                                &child_ancestor_iteration_variables,
                                &child_ancestor_iteration_binding_ids,
                                &child_ancestor_iteration_value_overrides,
                            )
                            .with_geometry_element_ids(Some(&child_ancestor_element_id_map))
                        });
                        let resolver = mutation_frame
                            .as_ref()
                            .map(|frame| frame as &dyn ScalarDocumentBindingResolver)
                            .or(active_resolver);
                        demand.ordinary_frame(
                            &template_for_group_id,
                            &owned_template_ids,
                            graph,
                            self.branch_selections,
                            state,
                            resolver,
                            |id| selections.get(id).copied(),
                            (
                                loop_id.as_deref().unwrap_or(&template_for_group_id),
                                iteration_index,
                            ),
                        )
                    } else {
                        None
                    };
                    ordinary_frame_dirty = false;
                }
                if !owned_template_ids.contains(template_id) {
                    pending[index] = None;
                    continue;
                }
                if let Some(demand) = self.module_demand {
                    if !demand.allows_generated(
                        ordinary_frame.as_ref(),
                        &template_for_group_id,
                        &template_for_group_id,
                        template_id,
                        iteration_index,
                        &occurrence_path,
                        &state.for_group_generated_rows,
                    ) {
                        continue;
                    }
                    if let Some(id) = element_id(generated_element)
                        .filter(|id| state.computed_geometry.contains_key(id))
                    {
                        if let Some(request) = state.generated_occurrence_input_inspection.as_ref()
                        {
                            request.confirm_retained_geometry_consumer(&id, &occurrence_path);
                        }
                        pending[index] = None;
                        continue;
                    }
                }
                if let (Some(demand), Some(graph)) = (self.module_demand, self.dependency_graph) {
                    let mutation_frame = mutation_resolver.as_ref().map(|resolver| {
                        IterationScalarBindingResolver::from_exact_iteration_bindings(
                            resolver,
                            &child_ancestor_iteration_variables,
                            &child_ancestor_iteration_binding_ids,
                            &child_ancestor_iteration_value_overrides,
                        )
                    });
                    let frame = mutation_frame
                        .as_ref()
                        .map(|resolver| resolver as &dyn ScalarDocumentBindingResolver)
                        .or(active_resolver);
                    if frame.is_some_and(|frame| {
                        demand.nested_frame_receipts(
                            template_id,
                            &occurrence_path,
                            graph,
                            self.branch_selections,
                            frame,
                            state,
                        )
                    }) {
                        self.replay_requested = true;
                        break;
                    }
                }
                let (generated_element, template_id) =
                    pending[index].take().expect("admitted pending frame cell");
                let error_start = state.errors.len();
                let trace_start = state.condition_evaluation_traces.revision();
                let control_owner = matches!(
                    element_type(&generated_element),
                    Some("group" | "conditionalGroup" | "forGroup")
                )
                .then(|| (element_id(&generated_element), template_id.clone()));
                self.run_generated_element::<GRAPH_REQUEST, GENERATED>(
                    mutation_resolver,
                    generated_element,
                    template_id,
                    instance_is_visible,
                    loop_id.as_deref(),
                    &child_ancestor_iteration_variables,
                    &child_ancestor_iteration_binding_ids,
                    &child_ancestor_iteration_value_overrides,
                    &child_ancestor_element_id_map,
                    &occurrence_path,
                    active_resolver,
                    text_iteration_number,
                    state,
                );
                if let Some((Some(generated_id), template_id)) = control_owner {
                    if let Some(branch) = state
                        .condition_evaluation_traces
                        .branch_since(&generated_id, trace_start)
                    {
                        selections.insert(template_id.clone(), branch);
                        ordinary_frame_dirty = true;
                        if ordinary_frame.is_some() {
                            cursor = 0;
                        }
                    }
                    super::errors::attribute_generated_control_errors(
                        &mut state.errors[error_start..],
                        &generated_id,
                        &template_id,
                    );
                }
                if self.replay_requested {
                    break;
                }
            }
            if let (Some(resolver), Some(alias)) =
                (mutation_resolver.as_mut(), whole_record_alias.as_ref())
            {
                resolver.retire_whole_record_iteration(alias);
            }
            let active_geometry = state.geometry_value_binders.remove(&iteration_binding_id);
            state
                .explicit_none_geometry_binders
                .remove(&iteration_binding_id);
            if self.replay_requested {
                if let Some(journal) = state.schedule_journal.as_mut() {
                    journal.end_iteration(false);
                }
                break;
            }
            if observing == local_loop_inspection::Observation::Selected {
                let diagnostic_count = state.frame_diagnostic_count();
                if let Some(request) = state.local_loop_inspection.as_mut() {
                    request.generic_retire(
                        iteration_index,
                        variable_value,
                        iteration_value_overrides
                            .get(iteration_index)
                            .and_then(Option::as_ref),
                        active_geometry.as_ref(),
                        |address, byte_budget| {
                            iteration_resolver.as_ref().map_or(
                                // The mutation adapter has no local declaration resolver.
                                // Preserve its existing unproven result rather than
                                // implying a proven inactive declaration.
                                if mutation_resolver.is_some() {
                                    local_loop_inspection::Observed::Unproven
                                } else {
                                    local_loop_inspection::Observed::Unreached
                                },
                                |resolver| {
                                    resolver.inspect_retired_local(
                                        address,
                                        &iteration_binding_id,
                                        byte_budget,
                                    )
                                },
                            )
                        },
                    );
                    if GENERATED {
                        request.retire_generated_frame(
                            &template_for_group_id,
                            local_loop_inspection::Route::Generic,
                            diagnostic_count,
                        );
                    }
                }
            } else if observing == local_loop_inspection::Observation::Parent {
                if let Some(request) = state.local_loop_inspection.as_mut() {
                    request.retire_outer(
                        &template_for_group_id,
                        iteration_index,
                        variable_value,
                        local_loop_inspection::Route::Generic,
                    );
                }
            }
            if let Some(journal) = state.schedule_journal.as_mut() {
                if let Some(resolver) = iteration_resolver.as_ref() {
                    let (observations, overflow) = resolver.take_local_schedule_observations();
                    journal.local_scalar_observations(observations, overflow);
                }
                journal.end_iteration(true);
            }
        }
        if observing != local_loop_inspection::Observation::None {
            if let Some(request) = state.local_loop_inspection.as_mut() {
                request.finish(observing, !self.replay_requested);
            }
        }
        if let Some(journal) = state.schedule_journal.as_mut() {
            journal.exit_loop(journal_invocation, !self.replay_requested);
        }
        self.record_fields.truncate(ancestor_record_field_count);
        if previous_none {
            state
                .explicit_none_geometry_binders
                .insert(iteration_binding_id.clone());
        }
        if let Some(previous) = previous_geometry_binder {
            state
                .geometry_value_binders
                .insert(iteration_binding_id, previous);
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn run_generated_element<const GRAPH_REQUEST: bool, const GENERATED: bool>(
        &mut self,
        mutation_resolver: &mut Option<ScalarMutationResolver<'_>>,
        mut generated_element: Value,
        template_id: ElementId,
        instance_is_visible: bool,
        loop_id: Option<&str>,
        ancestor_iteration_variables: &[Value],
        ancestor_iteration_binding_ids: &[String],
        ancestor_iteration_value_overrides: &[Option<scalars::ScalarEvaluation>],
        ancestor_element_id_map: &HashMap<ElementId, ElementId>,
        occurrence_path: &[types::ForGroupGeneratedOccurrenceStep],
        fallback_iteration_resolver: Option<&dyn ScalarDocumentBindingResolver>,
        iteration_number: Option<TextIterationNumber<'_>>,
        state: &mut EvaluationState,
    ) {
        let Some(generated_id) = element_id(&generated_element) else {
            return;
        };
        if state
            .scoped_generated_expected_counts
            .has_pending_consumer(&generated_id)
        {
            return;
        }
        let _consumer = state.actual_reads.enter("element", &generated_id);
        let _selected_geometry_consumer = state
            .generated_occurrence_input_inspection
            .as_ref()
            .and_then(|request| request.geometry_consumer_scope(&generated_id));

        let selected_legacy = if GENERATED {
            state
                .local_loop_inspection
                .as_mut()
                .and_then(|request| request.generated_legacy.as_mut())
                .and_then(|request| {
                    request.attempt(
                        &template_id,
                        &generated_element,
                        &generated_id,
                        occurrence_path,
                        state.elements_by_id.contains_key(&generated_id),
                    )
                })
                .filter(|_| {
                    mutation_resolver.is_none()
                        && !self.entries_by_element_id.contains_key(&template_id)
                        && !state.geometry_input_targets.contains_key(&template_id)
                        && !state.computed_geometry.contains_key(&generated_id)
                })
        } else {
            None
        };
        let tracked_legacy_id = if GENERATED {
            selected_legacy.as_ref().map(|_| generated_id.clone())
        } else {
            None
        };
        let mut legacy_projection = None;
        let mut legacy_observation = None;
        // Nested loop containers have no generated drawable row to remove
        // later. Exclude calculation-only occurrences at admission.
        let drawable_scope = !self
            .module_demand
            .is_some_and(|demand| demand.is_sparse_template(&template_id));
        admit_generated_runtime_element(
            state,
            &generated_element,
            GeneratedRuntimeAdmission {
                id: &generated_id,
                template_id: &template_id,
                loop_id,
                instance_is_visible,
                drawable_scope,
                may_replay: self.module_demand.is_some(),
            },
            self.effective_visible_element_ids,
            self.visibility_admissions.as_deref_mut(),
        );
        if let Some(condition_group_id) =
            inactive_conditional_group_id(&generated_element, state, self.conditional_group_states)
        {
            if element_type(&generated_element) == Some("forGroup")
                && self
                    .conditional_group_states
                    .get(&condition_group_id)
                    .copied()
                    .flatten()
                    .is_some()
            {
                super::generated_ordinal_rows::record_scoped_generated_loop(
                    state,
                    &template_id,
                    &generated_id,
                    ancestor_element_id_map,
                    occurrence_path,
                    super::generated_ordinal_rows::ScopedCountReceipt::Complete(0),
                    super::generated_ordinal_rows::ScopedLoopCountReason::Inactive,
                    || for_group_owned_template_ids(self.original_elements, &template_id),
                );
            }
            self.condition_inactive_ids.insert(generated_id.clone());
            state
                .group_states
                .entry(generated_id)
                .or_default()
                .disabled_by_group_id = Some(condition_group_id);
            return;
        }
        if !self.base_effective_enabled_ids.contains(&template_id) {
            return;
        }
        if self.effective_enabled_ids.insert(generated_id.clone()) {
            self.effective_enabled_order.push(generated_id.clone());
        }
        let local_variables = iteration_local_variables(ancestor_iteration_variables);
        let condition_source_order = mutation_resolver
            .as_ref()
            .and_then(|resolver| resolver.source_order_for_element(&template_id))
            .or_else(|| self.source_statement_indices.get(&template_id).copied());
        let mutation_iteration_resolver = mutation_resolver.as_ref().map(|resolver| {
            IterationScalarBindingResolver::new(
                resolver,
                ancestor_iteration_variables,
                ancestor_iteration_binding_ids,
                ancestor_iteration_value_overrides,
            )
            .with_geometry_element_ids(Some(ancestor_element_id_map))
        });
        let active_resolver = mutation_iteration_resolver
            .as_ref()
            .map(|resolver| resolver as &dyn ScalarDocumentBindingResolver)
            .or(fallback_iteration_resolver);
        super::loop_member_runtime::LoopMemberFrames::capture_scalar(
            state,
            &template_id,
            &generated_id,
            occurrence_path,
            |state, target, range| {
                let position = ancestor_iteration_binding_ids
                    .iter()
                    .rposition(|id| id == &target.binder_id);
                if let Some(position) = position {
                    if let Some(value) = ancestor_iteration_value_overrides
                        .get(position)
                        .and_then(Option::as_ref)
                    {
                        return Some(value.clone());
                    }
                    if !range {
                        return None;
                    }
                    let values = &ancestor_iteration_variables[ancestor_iteration_variables
                        .len()
                        .saturating_sub(ancestor_iteration_binding_ids.len())..];
                    return values
                        .get(position)
                        .and_then(|value| value.get("value"))
                        .and_then(Value::as_f64)
                        .map(super::loop_member_runtime::range_value);
                }
                active_resolver.map(|resolver| resolver.resolve_binding(&target.binder_id, state))
            },
            active_resolver,
        );
        if let (Some(demand), Some(leaf)) = (self.module_demand, occurrence_path.last()) {
            let runtime_owner = ancestor_element_id_map
                .get(&leaf.template_for_group_id)
                .map(String::as_str)
                .unwrap_or(&leaf.template_for_group_id);
            if demand.capture_only_generated(
                &leaf.template_for_group_id,
                runtime_owner,
                &template_id,
                leaf.iteration_index,
                occurrence_path,
                &state.for_group_generated_rows,
            ) {
                return;
            }
        }
        // Publication only. Never feed these reads back into frame admission.
        if let (Some(demand), Some(graph)) = (self.module_demand, self.dependency_graph) {
            demand.record_generated_reads(
                &generated_id,
                graph.generated_inputs(&template_id, ancestor_element_id_map),
            );
        }
        let mut range_read = None;
        if let Some(entries) = self.numeric_entries_by_element_id.get(&template_id) {
            let ordinary = active_resolver
                .expect("scalar_binding_resolver must exist when numeric bindings exist");
            let numeric_resolver = (!self.record_fields.is_empty()).then(|| {
                IterationScalarBindingResolver::new(
                    mutation_resolver
                        .as_ref()
                        .map(|resolver| resolver as &dyn ScalarDocumentBindingResolver)
                        .or(self.fallback_scalar_binding_resolver)
                        .expect("generic record fields require the base scalar resolver"),
                    ancestor_iteration_variables,
                    ancestor_iteration_binding_ids,
                    ancestor_iteration_value_overrides,
                )
                .with_record_fields(&self.record_fields)
                .with_local_declarations(ancestor_iteration_binding_ids)
            });
            let resolver = numeric_resolver
                .as_ref()
                .map(|p| p as &dyn ScalarDocumentBindingResolver)
                .unwrap_or(ordinary);
            let _controls =
                super::for_group::range_control_scope(&generated_element, state, &mut range_read);
            let outcome = if GENERATED {
                if let Some(selection) = selected_legacy
                    .as_ref()
                    .zip(tracked_legacy_id.as_deref())
                    .filter(|(selector, _)| {
                        selector.admits_entries(entries)
                            && state
                                .local_loop_inspection
                                .as_mut()
                                .and_then(|request| request.generated_legacy.as_mut())
                                .is_some_and(|request| request.allows_splice())
                    })
                    .and_then(|(selector, actual_id)| selector.splice_selection(actual_id))
                {
                    apply_numeric_bindings_for_legacy_observation(
                        &generated_element,
                        Some(entries),
                        resolver,
                        self.source_statement_indices.get(&template_id).copied(),
                        state,
                        Some(ancestor_element_id_map),
                        selection,
                    )
                    .map(|(element, projection)| {
                        legacy_projection = projection;
                        element
                    })
                } else {
                    apply_numeric_bindings_in_frame(
                        &generated_element,
                        Some(entries),
                        resolver,
                        self.source_statement_indices.get(&template_id).copied(),
                        state,
                        Some(ancestor_element_id_map),
                    )
                }
            } else {
                apply_numeric_bindings_in_frame(
                    &generated_element,
                    Some(entries),
                    resolver,
                    self.source_statement_indices.get(&template_id).copied(),
                    state,
                    Some(ancestor_element_id_map),
                )
            };
            match outcome {
                Ok(materialized) => generated_element = materialized,
                Err(errors) => {
                    state.errors.extend(errors);
                    if element_type(&generated_element) == Some("forGroup") {
                        super::generated_ordinal_rows::record_scoped_generated_loop(
                            state,
                            &template_id,
                            &generated_id,
                            ancestor_element_id_map,
                            occurrence_path,
                            super::generated_ordinal_rows::ScopedCountReceipt::Failed,
                            super::generated_ordinal_rows::ScopedLoopCountReason::Failed,
                            || for_group_owned_template_ids(self.original_elements, &template_id),
                        );
                    }
                    return;
                }
            }
        }
        if GENERATED {
            if let Some(selector) = selected_legacy
                .as_ref()
                .filter(|_| legacy_projection.is_some())
            {
                let actual_expression_bytes = generated_element[&selector.parameter_key]
                    ["expression"]
                    .as_str()
                    .map(str::len);
                if !state
                    .local_loop_inspection
                    .as_mut()
                    .and_then(|request| request.generated_legacy.as_mut())
                    .is_some_and(|request| {
                        actual_expression_bytes.is_some_and(|bytes| request.allows_parser(bytes))
                    })
                {
                    legacy_projection = None;
                }
            }
        }
        let generated_index = state.elements_by_id[&generated_id];
        state.elements[generated_index] = generated_element.clone();

        if element_type(&generated_element) == Some("forGroup") {
            let nested_template = self
                .original_elements
                .iter()
                .find(|element| element_id(element).as_deref() == Some(template_id.as_str()))
                .expect("generated forGroup must retain its source template");
            let nested_source_order = self
                .source_statement_indices
                .get(&template_id)
                .map(|source_order| *source_order as f64);
            let nested_prepared_iterations = match prepare_for_group_iterations(
                &generated_element,
                &local_variables,
                active_resolver,
                nested_source_order,
                range_read,
                state,
            ) {
                Ok(prepared) => prepared,
                Err(receipt) => {
                    super::generated_ordinal_rows::record_scoped_generated_loop(
                        state,
                        &template_id,
                        &generated_id,
                        ancestor_element_id_map,
                        occurrence_path,
                        receipt,
                        super::generated_ordinal_rows::ScopedLoopCountReason::preparation_error(
                            receipt,
                        ),
                        || for_group_owned_template_ids(self.original_elements, &template_id),
                    );
                    return;
                }
            };
            drop(mutation_iteration_resolver);
            if let Some(resolver) = mutation_resolver
                .as_mut()
                .filter(|resolver| resolver.has_for_group_owner(&template_id))
            {
                // The template is already registered as this concrete child.
                // Use the normal scheduler to seed/retire each invocation;
                // the parent generic loop has no ordered frame to share.
                let mut environment = resolver.begin_for_group_environment();
                let mut runtime = ForGroupExecutionRuntime::new(
                    self.dependency_graph,
                    self.branch_selections,
                    self.original_elements,
                    self.transformation_recipes,
                    self.base_effective_enabled_ids,
                    self.entries_by_element_id,
                    self.numeric_entries_by_element_id,
                    self.condition_by_element_id,
                    self.text_templates_by_element_id,
                    self.effective_visible_element_ids,
                    self.effective_enabled_ids,
                    self.effective_enabled_order,
                    self.conditional_group_states,
                    self.condition_inactive_ids,
                    self.visibility_admissions.as_deref_mut(),
                )
                .with_module_demand(self.module_demand)
                .with_generic_ancestor_bindings(
                    ancestor_iteration_variables,
                    ancestor_iteration_binding_ids,
                    ancestor_iteration_value_overrides,
                );
                let outcome = runtime
                    .run::<GRAPH_REQUEST>(
                        resolver,
                        &mut environment,
                        nested_template,
                        &generated_element,
                        nested_prepared_iterations,
                        ancestor_iteration_variables,
                        ancestor_element_id_map,
                        occurrence_path,
                        state,
                    )
                    .expect("validated forGroup scheduler must not mutate an iteration binding");
                if outcome == ForGroupExecutionRunOutcome::Stopped
                    && self
                        .module_demand
                        .is_some_and(|demand| demand.has_frame_receipts())
                {
                    self.replay_requested = true;
                } else {
                    resolver.commit_for_group_environment(&environment);
                }
                return;
            }
            self.run::<GRAPH_REQUEST>(
                mutation_resolver,
                nested_template,
                &generated_element,
                nested_prepared_iterations,
                ancestor_iteration_variables,
                ancestor_iteration_binding_ids,
                ancestor_iteration_value_overrides,
                ancestor_element_id_map,
                occurrence_path,
                state,
            );
            return;
        }

        if let Some(resolver) = active_resolver {
            if !self.entries_by_element_id.contains_key(&template_id)
                && !self.text_templates_by_element_id.contains_key(&template_id)
                && super::generated_ordinal_rows::retain_pending_source_leaf(
                    state,
                    &generated_element,
                    &template_id,
                    condition_source_order.map(|order| order as f64),
                    ancestor_element_id_map,
                    occurrence_path,
                    &local_variables,
                )
            {
                return;
            }
            if let Err(error) = materialize_geometry_input_targets_for_runtime(
                state,
                &mut generated_element,
                &template_id,
                &generated_id,
                Some(resolver),
                None,
                Some(ancestor_element_id_map),
            ) {
                state.errors.push(geometry_error(
                    &generated_element,
                    format!(
                        "{} の geometry collection index を評価できません。({error})",
                        element_name(&generated_element)
                    ),
                ));
                return;
            }
            state.elements[generated_index] = generated_element.clone();
        }

        // Bound properties live on the template statement/element, not on a
        // forGroup-generated clone's own synthetic id - look up by
        // template_id, so every iteration sees the same resolved value
        // uniformly (boolean/choice bindings never vary per iteration; that
        // is loop-mutation territory, out of scope here).
        match self.entries_by_element_id.get(&template_id) {
            Some(entries) if !entries.is_empty() => {
                let resolver = active_resolver
                    .expect("scalar_binding_resolver must exist when property bindings exist");
                match apply_property_bindings(
                    &generated_element,
                    Some(entries),
                    resolver,
                    state,
                    None,
                ) {
                    Ok(materialized_element) => {
                        state.elements[generated_index] = materialized_element.clone();
                        evaluate_element_by_type(
                            generated_id,
                            materialized_element,
                            local_variables,
                            self.conditional_group_states,
                            ConditionalGroupContext {
                                lookup_id: &template_id,
                                by_element_id: self.condition_by_element_id,
                                scalar_binding_resolver: active_resolver,
                                source_order: condition_source_order,
                                geometry_element_ids: Some(ancestor_element_id_map),
                            },
                            TextTemplateContext {
                                lookup_id: &template_id,
                                by_element_id: self.text_templates_by_element_id,
                                scalar_binding_resolver: active_resolver,
                                iteration_number,
                                raw_observer: None,
                            },
                            state,
                        )
                    }
                    Err(error) => state.errors.push(error),
                }
            }
            _ => evaluate_element_by_type_with_numeric_observer(
                generated_id,
                generated_element,
                local_variables,
                self.conditional_group_states,
                ConditionalGroupContext {
                    lookup_id: &template_id,
                    by_element_id: self.condition_by_element_id,
                    scalar_binding_resolver: active_resolver,
                    source_order: condition_source_order,
                    geometry_element_ids: Some(ancestor_element_id_map),
                },
                TextTemplateContext {
                    lookup_id: &template_id,
                    by_element_id: self.text_templates_by_element_id,
                    scalar_binding_resolver: active_resolver,
                    iteration_number,
                    raw_observer: None,
                },
                (
                    state,
                    None,
                    if GENERATED {
                        selected_legacy
                            .as_ref()
                            .zip(legacy_projection.as_ref())
                            .map(|(selector, projection)| {
                                (
                                    selector.parameter_key.as_str(),
                                    projection.parser_selection(),
                                    &mut legacy_observation,
                                )
                            })
                    } else {
                        None
                    },
                ),
            ),
        }
        if GENERATED {
            if let (Some(observation), Some(projection), Some(id)) = (
                legacy_observation,
                legacy_projection,
                tracked_legacy_id.as_deref(),
            ) {
                if let (Some((span, value)), Some(geometry), Some(request)) = (
                    projection.project_observation(observation),
                    state.computed_geometry.get(id),
                    state
                        .local_loop_inspection
                        .as_mut()
                        .and_then(|request| request.generated_legacy.as_mut()),
                ) {
                    request.record(id, span, value, geometry);
                }
            }
        }
        execute_transformation_recipes_through(
            self.transformation_recipes,
            self.numeric_entries_by_element_id,
            active_resolver,
            &ElementCompletionFacts {
                completed: &HashSet::new(),
                failed: &HashSet::new(),
            },
            state,
            Some(ancestor_element_id_map),
            self.conditional_group_states,
            self.module_demand,
        );
    }
}
