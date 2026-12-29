//! Generated-element runtime for Task 35 mutation-owned forGroups.
//! Scheduler frame lifetime stays in `scalars::mutation`; this adapter owns
//! geometry lifecycle, nested template expansion, and iteration-local control
//! registration.

use super::*;
use crate::evaluation::for_group::{
    expand_for_group_iteration_from_template, for_group_owned_template_ids,
    is_root_number_collection_iteration, iteration_local_variables, prepare_for_group_iterations,
    record_for_group_expected_occurrences, IterationScalarBindingResolver,
    PreparedForGroupIterations,
};
use crate::evaluation::scalars::{ForGroupExecutionEnvironment, ForGroupExecutionError};
use crate::evaluation::text_evaluator::TextIterationNumber;
use crate::evaluation::types::element_name;

struct GenericAncestorBindings<'a> {
    variables: &'a [Value],
    binding_ids: &'a [String],
    value_overrides: &'a [Option<scalars::ScalarEvaluation>],
}

pub(super) struct ForGroupExecutionRuntime<'a> {
    generic_ancestor_bindings: Option<GenericAncestorBindings<'a>>,
    pub(super) sibling_inspection: Option<local_loop_inspection::SiblingModuleLoopInspection>,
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
    effective_visible_element_ids: &'a mut Vec<ElementId>,
    effective_enabled_ids: &'a mut HashSet<ElementId>,
    effective_enabled_order: &'a mut Vec<ElementId>,
    conditional_group_states: &'a mut HashMap<ElementId, Option<&'static str>>,
    condition_inactive_ids: &'a mut HashSet<ElementId>,
    visibility_admissions: Option<&'a mut Vec<GeneratedVisibilityAdmission>>,
}

impl<'a> ForGroupExecutionRuntime<'a> {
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
        effective_visible_element_ids: &'a mut Vec<ElementId>,
        effective_enabled_ids: &'a mut HashSet<ElementId>,
        effective_enabled_order: &'a mut Vec<ElementId>,
        conditional_group_states: &'a mut HashMap<ElementId, Option<&'static str>>,
        condition_inactive_ids: &'a mut HashSet<ElementId>,
        visibility_admissions: Option<&'a mut Vec<GeneratedVisibilityAdmission>>,
    ) -> Self {
        Self {
            module_demand: None,
            generic_ancestor_bindings: None,
            sibling_inspection: None,
            dependency_graph,
            branch_selections,
            original_elements,
            transformation_recipes,
            base_effective_enabled_ids,
            entries_by_element_id,
            numeric_entries_by_element_id,
            condition_by_element_id,
            text_templates_by_element_id,
            effective_visible_element_ids,
            effective_enabled_ids,
            effective_enabled_order,
            conditional_group_states,
            condition_inactive_ids,
            visibility_admissions,
        }
    }

    pub(super) fn with_generic_ancestor_bindings(
        mut self,
        variables: &'a [Value],
        binding_ids: &'a [String],
        value_overrides: &'a [Option<scalars::ScalarEvaluation>],
    ) -> Self {
        self.generic_ancestor_bindings = Some(GenericAncestorBindings {
            variables,
            binding_ids,
            value_overrides,
        });
        self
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
        resolver: &mut ScalarMutationResolver<'_>,
        environment: &mut ForGroupExecutionEnvironment<scalars::ScalarEvaluation>,
        template_for_group: &Value,
        instance_for_group: &Value,
        prepared_iterations: PreparedForGroupIterations,
        ancestor_iteration_variables: &[Value],
        ancestor_element_id_map: &HashMap<ElementId, ElementId>,
        ancestor_occurrence_path: &[types::ForGroupGeneratedOccurrenceStep],
        state: &mut EvaluationState,
    ) -> Result<ForGroupExecutionRunOutcome, ForGroupExecutionError> {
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
                                    local_loop_inspection::Route::Ordered,
                                )
                        })
            });
        if generated {
            self.run_owner::<GRAPH_REQUEST, true, false>(
                resolver,
                environment,
                template_for_group,
                instance_for_group,
                prepared_iterations,
                ancestor_iteration_variables,
                ancestor_element_id_map,
                ancestor_occurrence_path,
                state,
            )
        } else if GRAPH_REQUEST
            && template_for_group
                .get("id")
                .and_then(Value::as_str)
                .is_some_and(|owner| resolver.observes_graph_carry_owner(owner))
        {
            self.run_owner::<GRAPH_REQUEST, false, true>(
                resolver,
                environment,
                template_for_group,
                instance_for_group,
                prepared_iterations,
                ancestor_iteration_variables,
                ancestor_element_id_map,
                ancestor_occurrence_path,
                state,
            )
        } else {
            self.run_owner::<GRAPH_REQUEST, false, false>(
                resolver,
                environment,
                template_for_group,
                instance_for_group,
                prepared_iterations,
                ancestor_iteration_variables,
                ancestor_element_id_map,
                ancestor_occurrence_path,
                state,
            )
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn run_owner<const GRAPH_REQUEST: bool, const GENERATED: bool, const GRAPH_CARRY: bool>(
        &mut self,
        resolver: &mut ScalarMutationResolver<'_>,
        environment: &mut ForGroupExecutionEnvironment<scalars::ScalarEvaluation>,
        template_for_group: &Value,
        instance_for_group: &Value,
        prepared_iterations: PreparedForGroupIterations,
        ancestor_iteration_variables: &[Value],
        ancestor_element_id_map: &HashMap<ElementId, ElementId>,
        ancestor_occurrence_path: &[types::ForGroupGeneratedOccurrenceStep],
        state: &mut EvaluationState,
    ) -> Result<ForGroupExecutionRunOutcome, ForGroupExecutionError> {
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
                return Ok(ForGroupExecutionRunOutcome::Stopped);
            }
            if let Some(graph) = self.dependency_graph {
                let binding_resolver = resolver.for_group_binding_resolver(environment);
                if demand.nested_seed_receipts(
                    &runtime_id,
                    graph,
                    self.branch_selections,
                    &binding_resolver,
                    state,
                ) {
                    return Ok(ForGroupExecutionRunOutcome::Stopped);
                }
            }
        }
        let iteration_binding_id = resolver
            .for_group_iteration_binding_id(&template_for_group_id)
            .unwrap_or_default();
        let journal_invocation = state.schedule_journal.as_mut().and_then(|journal| {
            journal.enter_loop(
                template_for_group,
                instance_for_group,
                ancestor_occurrence_path,
                iteration_binding_id,
                &prepared_iterations,
            )
        });
        let mut sibling_child = false;
        if let Some(group) = self.sibling_inspection.as_mut() {
            if group.is_outer(&template_for_group_id) {
                group.begin_outer(
                    template_for_group,
                    instance_for_group,
                    prepared_iterations.iteration_values.len(),
                );
            } else if state.local_loop_inspection.is_none() {
                state.local_loop_inspection =
                    group.begin_child(&template_for_group_id, ancestor_occurrence_path);
                sibling_child = state.local_loop_inspection.is_some();
            }
        }
        let owned_template_ids_vec =
            for_group_owned_template_ids(self.original_elements, &template_for_group_id);
        let generated_owner_has_unsupported_descendant = GENERATED
            && state
                .local_loop_inspection
                .as_ref()
                .and_then(|request| request.generated_legacy.as_ref())
                .is_some_and(|request| {
                    request.matches_owner_route(
                        &template_for_group_id,
                        local_loop_inspection::Route::Ordered,
                    ) && owned_template_ids_vec.iter().any(|id| {
                        state
                            .elements_by_id
                            .get(id)
                            .and_then(|index| state.elements.get(*index))
                            .and_then(element_type)
                            .is_some_and(|kind| matches!(kind, "forGroup" | "moduleInstance"))
                    })
                });
        let observing = state
            .local_loop_inspection
            .as_mut()
            .filter(|_| !generated_owner_has_unsupported_descendant)
            .map_or(local_loop_inspection::Observation::None, |request| {
                request.begin(
                    template_for_group,
                    instance_for_group,
                    (ancestor_occurrence_path, ancestor_iteration_variables),
                    local_loop_inspection::Route::Ordered,
                    prepared_iterations.iteration_values.len(),
                    (
                        prepared_iterations
                            .iteration_value_overrides
                            .iter()
                            .any(Option::is_some),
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
            });
        if let Some(runtime) = element_id(instance_for_group) {
            super::generated_ordinal_rows::record_scoped_generated_loop(
                state,
                &template_for_group_id,
                &runtime,
                ancestor_element_id_map,
                ancestor_occurrence_path,
                super::generated_ordinal_rows::ScopedCountReceipt::Complete(
                    prepared_iterations.iteration_values.len(),
                ),
                super::generated_ordinal_rows::ScopedLoopCountReason::Prepared,
                || owned_template_ids_vec.iter().cloned(),
            );
        }
        record_for_group_expected_occurrences(
            self.original_elements,
            &template_for_group_id,
            prepared_iterations.iteration_values.len(),
            state,
        );
        let owned_template_ids: HashSet<ElementId> =
            owned_template_ids_vec.iter().cloned().collect();
        let statements = owned_template_ids_vec
            .into_iter()
            .filter_map(|template_element_id| {
                resolver
                    .source_order_for_element(&template_element_id)
                    .map(|source_order| ForGroupExecutionStatement::Element {
                        source_order,
                        template_element_id,
                    })
            })
            .chain(
                resolver
                    .for_group_exit_source_order(&template_for_group_id)
                    .map(|source_order| ForGroupExecutionStatement::Exit { source_order }),
            )
            .collect::<Vec<_>>();
        let mut expanded_iteration = None;
        let mut published_templates = HashSet::new();
        let mut generated = Vec::new();
        let mut rows = Vec::new();
        let mut current_iteration_variable = Value::Null;
        let mut current_occurrence_path = ancestor_occurrence_path.to_vec();
        let mut current_child_ancestor_element_id_map = ancestor_element_id_map.clone();
        let loop_id = element_id(instance_for_group);
        let instance_is_visible = loop_id
            .as_ref()
            .is_some_and(|id| self.effective_visible_element_ids.contains(id));
        let input_binding_ids =
            resolver.generated_input_binding_ids_for_group(&template_for_group_id);
        let sparse = self
            .module_demand
            .filter(|demand| demand.is_sparse_template(&template_for_group_id));
        let nested_frames = sparse.and_then(|demand| {
            demand.nested_frame_demands(
                &template_for_group_id,
                ancestor_occurrence_path,
                &state.for_group_generated_rows,
                prepared_iterations.iteration_values.len(),
            )
        });
        let execution = resolver.run_for_group::<GENERATED, GRAPH_CARRY, _>(
            &template_for_group_id,
            environment,
            prepared_iterations,
            statements,
            state,
            self.dependency_graph,
            self.branch_selections,
            loop_id.as_deref().map(|id| (id, &owned_template_ids)),
            ancestor_element_id_map,
            ancestor_occurrence_path,
            sparse
                .and_then(|demand| {
                    demand.frame_demands(loop_id.as_deref().unwrap_or(&template_for_group_id))
                })
                .or(nested_frames.as_ref()),
            self.module_demand,
            |resolver, environment, context, ordinary_frame, state| {
                let ForGroupExecutionStatement::Element {
                    template_element_id,
                    ..
                } = context.statement
                else {
                    if let Some(group) = self
                        .sibling_inspection
                        .as_mut()
                        .filter(|group| group.is_outer(&template_for_group_id))
                    {
                        let binder = environment.read_current_binder(context.iteration_binding_id);
                        group.outer_exit(&context, binder);
                    }
                    if let (Some(demand), Some(endpoints)) = (self.module_demand, ordinary_frame) {
                        for binding in endpoints
                            .endpoint_ids
                            .iter()
                            .filter_map(|key| key.strip_prefix("binding:"))
                        {
                            if let Some(scalars::LoopRead::Slot(value)) = environment.read(binding)
                            {
                                demand.record_call_binding(
                                    binding,
                                    &current_child_ancestor_element_id_map,
                                    matches!(value, scalars::ScalarEvaluation::Error { .. }),
                                );
                            }
                        }
                    }
                    if let Some(request) = state
                        .generated_occurrence_input_inspection
                        .as_ref()
                        .filter(|request| {
                            request.has_public_exports()
                                && expanded_iteration == Some(context.iteration_index)
                        })
                    {
                        let _no_new_demand = resolver.suspend_geometry_demand_for_selected_read();
                        let loop_resolver = resolver.for_group_binding_resolver(environment);
                        request.capture_public_exports_for_frame(
                            state,
                            &loop_resolver,
                            &current_occurrence_path,
                        );
                    }
                    // Snapshot resolved authored input slots before leaving this frame.
                    // The frame identity is the generated loop instance plus its ordinal.
                    if let Some(loop_id) =
                        loop_id.as_ref().filter(|_| !input_binding_ids.is_empty())
                    {
                        let loop_resolver = resolver.for_group_binding_resolver(environment);
                        let values = input_binding_ids
                            .iter()
                            .map(|id| {
                                let value = loop_resolver.resolve_binding(id, state);
                                (id.clone(), value)
                            })
                            .collect();
                        state
                            .generated_input_values
                            .insert((loop_id.clone(), context.iteration_index), values);
                    }
                    return Ok(ForGroupExecutionRunOutcome::Completed);
                };
                if expanded_iteration != Some(context.iteration_index) {
                    expanded_iteration = Some(context.iteration_index);
                    published_templates.clear();
                    let expanded = expand_for_group_iteration_from_template(
                        self.original_elements,
                        instance_for_group,
                        Some(&template_for_group_id),
                        context.iteration_index,
                        context.iteration_value,
                        ancestor_element_id_map,
                        ancestor_occurrence_path,
                    );
                    generated = expanded.0;
                    rows = expanded.1;
                    current_iteration_variable = expanded.2;
                    current_occurrence_path = expanded.3;
                    current_child_ancestor_element_id_map = ancestor_element_id_map.clone();
                    for (generated_element, template_id) in &generated {
                        if owned_template_ids.contains(template_id) {
                            if let Some(generated_id) = element_id(generated_element) {
                                current_child_ancestor_element_id_map
                                    .insert(template_id.clone(), generated_id);
                            }
                        }
                    }
                }
                let error_start = state.errors.len();
                let outcome = self.run_generated_statement::<GRAPH_REQUEST, GENERATED>(
                    resolver,
                    environment,
                    template_element_id,
                    ordinary_frame,
                    published_templates.insert(template_element_id.clone()),
                    &generated,
                    &rows,
                    instance_is_visible,
                    loop_id.as_deref(),
                    ancestor_iteration_variables,
                    &current_child_ancestor_element_id_map,
                    &current_iteration_variable,
                    &current_occurrence_path,
                    if ancestor_occurrence_path.is_empty()
                        && is_root_number_collection_iteration(template_for_group)
                    {
                        Some(context.iteration_binding_id)
                    } else {
                        None
                    },
                    state,
                )?;
                if state.errors.len() > error_start
                    && !rows
                        .iter()
                        .any(|row| row.template_element_id == *template_element_id)
                {
                    if let Some(generated_id) =
                        current_child_ancestor_element_id_map.get(template_element_id)
                    {
                        super::errors::attribute_generated_control_errors(
                            &mut state.errors[error_start..],
                            generated_id,
                            template_element_id,
                        );
                    }
                }
                resolver.release_retained_ordered_events(
                    state,
                    |resolver, environment, cell, ids, state| {
                        let template = cell.template_id.clone();
                        let generated = [(cell.generated, template.clone())];
                        self.run_generated_statement::<false, false>(
                            resolver,
                            environment,
                            &template,
                            None,
                            false,
                            &generated,
                            &[],
                            cell.instance_is_visible,
                            cell.loop_id.as_deref(),
                            &cell.ancestor_iteration_variables,
                            ids,
                            &cell.current_iteration_variable,
                            &cell.occurrence_path,
                            cell.text_iteration_binding_id.as_deref(),
                            state,
                        )?;
                        let loop_resolver = resolver.for_group_binding_resolver(environment);
                        execute_transformation_recipes_through(
                            self.transformation_recipes,
                            self.numeric_entries_by_element_id,
                            Some(&loop_resolver),
                            &ElementCompletionFacts {
                                completed: &HashSet::new(),
                                failed: &HashSet::new(),
                            },
                            state,
                            Some(ids),
                            self.conditional_group_states,
                            self.module_demand,
                        );
                        Ok(())
                    },
                )?;
                let loop_resolver = resolver.for_group_binding_resolver(environment);
                execute_transformation_recipes_through(
                    self.transformation_recipes,
                    self.numeric_entries_by_element_id,
                    Some(&loop_resolver),
                    &ElementCompletionFacts {
                        completed: &HashSet::new(),
                        failed: &HashSet::new(),
                    },
                    state,
                    Some(&current_child_ancestor_element_id_map),
                    self.conditional_group_states,
                    self.module_demand,
                );
                Ok(outcome)
            },
        );
        if observing != local_loop_inspection::Observation::None {
            if let Some(request) = state.local_loop_inspection.as_mut() {
                request.finish(
                    observing,
                    matches!(&execution, Ok(ForGroupExecutionRunOutcome::Completed)),
                );
            }
        }
        if let Some(group) = self.sibling_inspection.as_mut() {
            if sibling_child {
                if let Some(capture) = state.local_loop_inspection.take() {
                    group.finish_child(capture);
                }
            } else if group.is_outer(&template_for_group_id) {
                group.finish_outer(matches!(
                    &execution,
                    Ok(ForGroupExecutionRunOutcome::Completed)
                ));
            }
        }
        if let Some(journal) = state.schedule_journal.as_mut() {
            journal.exit_loop(
                journal_invocation,
                matches!(&execution, Ok(ForGroupExecutionRunOutcome::Completed)),
            );
        }
        execution
    }

    #[allow(clippy::too_many_arguments)]
    fn run_generated_statement<const GRAPH_REQUEST: bool, const GENERATED: bool>(
        &mut self,
        resolver: &mut ScalarMutationResolver<'_>,
        environment: &mut ForGroupExecutionEnvironment<scalars::ScalarEvaluation>,
        template_element_id: &str,
        ordinary_frame: Option<&super::module_demand::OrdinaryFrameDemand>,
        first_statement_visit: bool,
        generated: &[(Value, ElementId)],
        rows: &[types::ForGroupGeneratedRow],
        instance_is_visible: bool,
        loop_id: Option<&str>,
        ancestor_iteration_variables: &[Value],
        ancestor_element_id_map: &HashMap<ElementId, ElementId>,
        current_iteration_variable: &Value,
        current_occurrence_path: &[types::ForGroupGeneratedOccurrenceStep],
        text_iteration_binding_id: Option<&str>,
        state: &mut EvaluationState,
    ) -> Result<ForGroupExecutionRunOutcome, ForGroupExecutionError> {
        let Some((mut generated_element, template_id)) = generated
            .iter()
            .find(|(_, candidate)| candidate == template_element_id)
            .cloned()
        else {
            return Ok(ForGroupExecutionRunOutcome::Completed);
        };
        if let Some(row) = rows
            .iter()
            .find(|row| row.template_element_id == template_id)
            .cloned()
        {
            if first_statement_visit {
                if let Some(journal) = state.schedule_journal.as_mut() {
                    journal.generated_row(&row);
                }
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
        if let (Some(demand), Some(step)) = (self.module_demand, current_occurrence_path.last()) {
            if !demand.allows_generated(
                ordinary_frame,
                &step.template_for_group_id,
                loop_id.unwrap_or(&step.template_for_group_id),
                &template_id,
                step.iteration_index,
                current_occurrence_path,
                &state.for_group_generated_rows,
            ) {
                return Ok(ForGroupExecutionRunOutcome::Completed);
            }
        }
        let Some(generated_id) = element_id(&generated_element) else {
            return Ok(ForGroupExecutionRunOutcome::Completed);
        };
        if state
            .scoped_generated_expected_counts
            .has_pending_consumer(&generated_id)
        {
            return Ok(ForGroupExecutionRunOutcome::Completed);
        }
        if state.scoped_generated_expected_counts.has_pending_waits()
            && resolver.retain_ordered_generated_cell(
                scalars::RetainedGeneratedCell {
                    generated: generated_element.clone(),
                    template_id: template_id.clone(),
                    instance_is_visible,
                    loop_id: loop_id.map(str::to_owned),
                    ancestor_iteration_variables: ancestor_iteration_variables.to_vec(),
                    current_iteration_variable: current_iteration_variable.clone(),
                    occurrence_path: current_occurrence_path.to_vec(),
                    text_iteration_binding_id: text_iteration_binding_id.map(str::to_owned),
                },
                self.dependency_graph,
                self.branch_selections,
                environment,
                state,
            )?
        {
            return Ok(ForGroupExecutionRunOutcome::Completed);
        }
        let _consumer = state.actual_reads.enter("element", &generated_id);
        let _selected_geometry_consumer = state
            .generated_occurrence_input_inspection
            .as_ref()
            .and_then(|request| request.geometry_consumer_scope(&generated_id));

        if self.module_demand.is_some() && state.computed_geometry.contains_key(&generated_id) {
            if let Some(request) = state.generated_occurrence_input_inspection.as_ref() {
                request.confirm_retained_geometry_consumer(&generated_id, current_occurrence_path);
            }
            return Ok(ForGroupExecutionRunOutcome::Completed);
        }
        if let (Some(demand), Some(graph)) = (self.module_demand, self.dependency_graph) {
            let loop_resolver = resolver.for_group_binding_resolver(environment);
            let inherited = self.generic_ancestor_bindings.as_ref().map(|ancestors| {
                IterationScalarBindingResolver::from_exact_iteration_bindings(
                    &loop_resolver,
                    ancestors.variables,
                    ancestors.binding_ids,
                    ancestors.value_overrides,
                )
            });
            let frame = inherited
                .as_ref()
                .map(|r| r as &dyn ScalarDocumentBindingResolver)
                .unwrap_or(&loop_resolver);
            if demand.nested_frame_receipts(
                &template_id,
                current_occurrence_path,
                graph,
                self.branch_selections,
                frame,
                state,
            ) {
                return Ok(ForGroupExecutionRunOutcome::Completed);
            }
        }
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
                        current_occurrence_path,
                        state.elements_by_id.contains_key(&generated_id),
                    )
                })
                .filter(|_| {
                    self.generic_ancestor_bindings.is_none()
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
                    current_occurrence_path,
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
            return Ok(ForGroupExecutionRunOutcome::Completed);
        }
        if !self.base_effective_enabled_ids.contains(&template_id) {
            return Ok(ForGroupExecutionRunOutcome::Completed);
        }
        if self.effective_enabled_ids.insert(generated_id.clone()) {
            self.effective_enabled_order.push(generated_id.clone());
        }
        let loop_binding_resolver = resolver.for_group_binding_resolver(environment);
        super::loop_member_runtime::LoopMemberFrames::capture_scalar(
            state,
            &template_id,
            &generated_id,
            current_occurrence_path,
            |_, target, range| {
                use super::scalars::LoopRead;
                match environment.read(&target.binder_id) {
                    Some(LoopRead::TypedIteration(value)) => Some(value),
                    Some(LoopRead::Iteration(value)) if range => {
                        Some(super::loop_member_runtime::range_value(value))
                    }
                    _ => {
                        let ancestors = self.generic_ancestor_bindings.as_ref()?;
                        let position = ancestors
                            .binding_ids
                            .iter()
                            .rposition(|id| id == &target.binder_id)?;
                        if let Some(value) = ancestors
                            .value_overrides
                            .get(position)
                            .and_then(Option::as_ref)
                        {
                            return Some(value.clone());
                        }
                        if !range {
                            return None;
                        }
                        let values = &ancestors.variables[ancestors
                            .variables
                            .len()
                            .saturating_sub(ancestors.binding_ids.len())..];
                        values
                            .get(position)
                            .and_then(|value| value.get("value"))
                            .and_then(Value::as_f64)
                            .map(super::loop_member_runtime::range_value)
                    }
                }
            },
            Some(&loop_binding_resolver),
        );
        if let (Some(demand), Some(leaf)) = (self.module_demand, current_occurrence_path.last()) {
            let runtime_owner = ancestor_element_id_map
                .get(&leaf.template_for_group_id)
                .map(String::as_str)
                .unwrap_or(&leaf.template_for_group_id);
            if demand.capture_only_generated(
                &leaf.template_for_group_id,
                runtime_owner,
                &template_id,
                leaf.iteration_index,
                current_occurrence_path,
                &state.for_group_generated_rows,
            ) {
                return Ok(ForGroupExecutionRunOutcome::Completed);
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
            // These IDs belong only to the enclosing generic occurrence, not to
            // an ordered frame. Give an already-admitted drawable read the same
            // read-only values used by the parent, without adding scheduler slots.
            let ancestor_resolver = self.generic_ancestor_bindings.as_ref().map(|ancestors| {
                IterationScalarBindingResolver::from_exact_iteration_bindings(
                    &loop_binding_resolver,
                    ancestors.variables,
                    ancestors.binding_ids,
                    ancestors.value_overrides,
                )
            });
            let numeric_resolver = ancestor_resolver.as_ref().map_or(
                &loop_binding_resolver as &dyn ScalarDocumentBindingResolver,
                |ancestors| ancestors,
            );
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
                        numeric_resolver,
                        resolver.source_order_for_element(&template_id),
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
                        numeric_resolver,
                        resolver.source_order_for_element(&template_id),
                        state,
                        Some(ancestor_element_id_map),
                    )
                }
            } else {
                apply_numeric_bindings_in_frame(
                    &generated_element,
                    Some(entries),
                    numeric_resolver,
                    resolver.source_order_for_element(&template_id),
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
                            current_occurrence_path,
                            super::generated_ordinal_rows::ScopedCountReceipt::Failed,
                            super::generated_ordinal_rows::ScopedLoopCountReason::Failed,
                            || for_group_owned_template_ids(self.original_elements, &template_id),
                        );
                    }
                    return Ok(ForGroupExecutionRunOutcome::Completed);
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
        let mut iteration_variables = ancestor_iteration_variables.to_vec();
        if !current_iteration_variable.is_null() {
            iteration_variables.push(current_iteration_variable.clone());
        }
        let local_variables = iteration_local_variables(&iteration_variables);

        if !self.entries_by_element_id.contains_key(&template_id)
            && !self.text_templates_by_element_id.contains_key(&template_id)
            && super::generated_ordinal_rows::retain_pending_source_leaf(
                state,
                &generated_element,
                &template_id,
                resolver
                    .source_order_for_element(&template_id)
                    .map(|order| order as f64),
                ancestor_element_id_map,
                current_occurrence_path,
                &local_variables,
            )
        {
            return Ok(ForGroupExecutionRunOutcome::Completed);
        }
        if let Err(error) = materialize_geometry_input_targets_for_runtime(
            state,
            &mut generated_element,
            &template_id,
            &generated_id,
            Some(&loop_binding_resolver),
            resolver
                .source_order_for_element(&template_id)
                .map(|source_order| source_order as f64),
            Some(ancestor_element_id_map),
        ) {
            state.errors.push(geometry_error(
                &generated_element,
                format!(
                    "{} の geometry collection index を評価できません。({error})",
                    element_name(&generated_element)
                ),
            ));
            return Ok(ForGroupExecutionRunOutcome::Completed);
        }
        state.elements[generated_index] = generated_element.clone();
        if element_type(&generated_element) == Some("forGroup") {
            let template_for_group = self
                .original_elements
                .iter()
                .find(|element| element_id(element).as_deref() == Some(template_id.as_str()))
                .expect("generated forGroup must retain its source template");
            let nested_has_ordered_owner = resolver.has_for_group_owner(&template_id);
            if !nested_has_ordered_owner {
                // Only a root ordered parent -> ordinary leaf loop can use
                // this adapter. A deeper chain would need ancestor bindings
                // or scheduler state that the read-only frame cannot provide.
                let is_two_level_chain = current_occurrence_path.len() == 1
                    && self.generic_ancestor_bindings.is_none()
                    && {
                        let child_template_ids =
                            for_group_owned_template_ids(self.original_elements, &template_id);
                        !self.original_elements.iter().any(|element| {
                            element_type(element) == Some("forGroup")
                                && element_id(element)
                                    .is_some_and(|id| child_template_ids.contains(&id))
                        })
                    };
                if !is_two_level_chain {
                    state.errors.push(geometry_error(
                        &generated_element,
                        format!(
                            "{}: deeper nesting through an ordinary child of an ordered forGroup is not supported",
                            element_name(&generated_element)
                        ),
                    ));
                    return Ok(ForGroupExecutionRunOutcome::Completed);
                }
            }
            let nested_source_order = resolver
                .source_order_for_element(&template_id)
                .map(|source_order| source_order as f64);
            let nested_prepared_iterations = match prepare_for_group_iterations(
                &generated_element,
                &local_variables,
                Some(&loop_binding_resolver),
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
                        current_occurrence_path,
                        receipt,
                        super::generated_ordinal_rows::ScopedLoopCountReason::preparation_error(
                            receipt,
                        ),
                        || for_group_owned_template_ids(self.original_elements, &template_id),
                    );
                    return Ok(ForGroupExecutionRunOutcome::Completed);
                }
            };
            let mut child_ancestor_iteration_variables = ancestor_iteration_variables.to_vec();
            child_ancestor_iteration_variables.push(current_iteration_variable.clone());
            if !nested_has_ordered_owner {
                // The canonical template is an ordinary loop. Its generated
                // occurrence reads the current parent frame without running
                // another ordered owner or committing the parent's environment.
                let mut runtime = GenericForGroupRuntime::new(
                    self.dependency_graph,
                    self.branch_selections,
                    self.original_elements,
                    self.transformation_recipes,
                    self.base_effective_enabled_ids,
                    self.entries_by_element_id,
                    self.numeric_entries_by_element_id,
                    self.condition_by_element_id,
                    self.text_templates_by_element_id,
                    resolver.element_source_orders(),
                    Some(&loop_binding_resolver),
                    self.effective_visible_element_ids,
                    self.effective_enabled_ids,
                    self.effective_enabled_order,
                    self.conditional_group_states,
                    self.condition_inactive_ids,
                    self.visibility_admissions.as_deref_mut(),
                )
                .with_module_demand(self.module_demand);
                runtime.run::<GRAPH_REQUEST>(
                    &mut None,
                    template_for_group,
                    &generated_element,
                    nested_prepared_iterations,
                    &child_ancestor_iteration_variables,
                    &[],
                    &[],
                    ancestor_element_id_map,
                    current_occurrence_path,
                    state,
                );
                return Ok(if runtime.replay_requested {
                    ForGroupExecutionRunOutcome::Stopped
                } else {
                    ForGroupExecutionRunOutcome::Completed
                });
            }
            return self.run::<GRAPH_REQUEST>(
                resolver,
                environment,
                template_for_group,
                &generated_element,
                nested_prepared_iterations,
                &child_ancestor_iteration_variables,
                ancestor_element_id_map,
                current_occurrence_path,
                state,
            );
        }

        let iteration_number = text_iteration_binding_id
            .filter(|_| element_type(&generated_element) == Some("text"))
            .and_then(|id| {
                TextIterationNumber::from_frame(
                    current_iteration_variable,
                    &loop_binding_resolver.resolve_binding(id, state),
                )
            });
        let actual = match self.entries_by_element_id.get(&template_id) {
            Some(entries) if !entries.is_empty() => match apply_property_bindings(
                &generated_element,
                Some(entries),
                &loop_binding_resolver,
                state,
                resolver.source_order_for_element(&template_id),
            ) {
                Ok(materialized_element) => {
                    state.elements[generated_index] = materialized_element.clone();
                    self.evaluate_generated_element(
                        resolver,
                        environment,
                        generated_id,
                        materialized_element,
                        template_id,
                        local_variables,
                        iteration_number,
                        ancestor_element_id_map,
                        state,
                        None,
                    )
                }
                Err(error) => {
                    state.errors.push(error);
                    Ok(ForGroupExecutionRunOutcome::Completed)
                }
            },
            _ => self.evaluate_generated_element(
                resolver,
                environment,
                generated_id,
                generated_element,
                template_id,
                local_variables,
                iteration_number,
                ancestor_element_id_map,
                state,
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
        };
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
        actual
    }

    #[allow(clippy::too_many_arguments)]
    fn evaluate_generated_element(
        &mut self,
        resolver: &mut ScalarMutationResolver<'_>,
        environment: &ForGroupExecutionEnvironment<scalars::ScalarEvaluation>,
        generated_id: ElementId,
        generated_element: Value,
        template_id: ElementId,
        local_variables: (HashMap<String, f64>, HashMap<String, String>),
        iteration_number: Option<TextIterationNumber<'_>>,
        geometry_element_ids: &HashMap<ElementId, ElementId>,
        state: &mut EvaluationState,
        legacy_observer: Option<LegacyCoordinateObserver<'_>>,
    ) -> Result<ForGroupExecutionRunOutcome, ForGroupExecutionError> {
        let loop_binding_resolver = resolver.for_group_binding_resolver(environment);
        let is_conditional = element_type(&generated_element) == Some("conditionalGroup");
        evaluate_element_by_type_with_numeric_observer(
            generated_id.clone(),
            generated_element,
            local_variables,
            self.conditional_group_states,
            ConditionalGroupContext {
                lookup_id: &template_id,
                by_element_id: self.condition_by_element_id,
                scalar_binding_resolver: Some(&loop_binding_resolver),
                source_order: resolver.source_order_for_element(&template_id),
                geometry_element_ids: Some(geometry_element_ids),
            },
            TextTemplateContext {
                lookup_id: &template_id,
                by_element_id: self.text_templates_by_element_id,
                scalar_binding_resolver: Some(&loop_binding_resolver),
                iteration_number,
                raw_observer: None,
            },
            (state, None, legacy_observer),
        );
        if is_conditional {
            let branch = self
                .conditional_group_states
                .get(&generated_id)
                .copied()
                .flatten();
            resolver.register_conditional_result(&template_id, branch);
        }
        Ok(ForGroupExecutionRunOutcome::Completed)
    }
}
