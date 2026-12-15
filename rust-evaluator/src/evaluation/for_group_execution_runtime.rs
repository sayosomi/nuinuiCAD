//! Generated-element runtime for Task 35 mutation-owned forGroups.
//! Scheduler frame lifetime stays in `scalars::mutation`; this adapter owns
//! geometry lifecycle, nested template expansion, and iteration-local control
//! registration.

use super::*;
use crate::evaluation::for_group::{
    expand_for_group_iteration_from_template, for_group_owned_template_ids,
    iteration_local_variables, prepare_for_group_iterations, record_for_group_expected_occurrences,
    PreparedForGroupIterations,
};
use crate::evaluation::scalars::{ForGroupExecutionEnvironment, ForGroupExecutionError};
use crate::evaluation::types::element_name;

pub(super) struct ForGroupExecutionRuntime<'a> {
    dependency_graph: Option<&'a ConditionalDependencyGraph>,
    branch_selections: &'a HashMap<String, String>,
    original_elements: &'a [Value],
    transformation_recipes: &'a [Value],
    base_effective_enabled_ids: &'a HashSet<ElementId>,
    entries_by_element_id: &'a HashMap<ElementId, Vec<ValidatedPropertyBinding>>,
    numeric_entries_by_element_id: &'a HashMap<ElementId, Vec<ValidatedNumericBinding>>,
    show_generated_by_element_id: &'a HashMap<ElementId, ValidatedPropertyBinding>,
    condition_by_element_id: &'a HashMap<ElementId, TypedScalarExpression>,
    text_templates_by_element_id: &'a HashMap<ElementId, ValidatedTextTemplate>,
    effective_visible_element_ids: &'a mut Vec<ElementId>,
    effective_enabled_ids: &'a mut HashSet<ElementId>,
    effective_enabled_order: &'a mut Vec<ElementId>,
    conditional_group_states: &'a mut HashMap<ElementId, Option<&'static str>>,
    condition_inactive_ids: &'a mut HashSet<ElementId>,
    for_group_effective_show_generated_ids: &'a mut Vec<ElementId>,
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
        show_generated_by_element_id: &'a HashMap<ElementId, ValidatedPropertyBinding>,
        condition_by_element_id: &'a HashMap<ElementId, TypedScalarExpression>,
        text_templates_by_element_id: &'a HashMap<ElementId, ValidatedTextTemplate>,
        effective_visible_element_ids: &'a mut Vec<ElementId>,
        effective_enabled_ids: &'a mut HashSet<ElementId>,
        effective_enabled_order: &'a mut Vec<ElementId>,
        conditional_group_states: &'a mut HashMap<ElementId, Option<&'static str>>,
        condition_inactive_ids: &'a mut HashSet<ElementId>,
        for_group_effective_show_generated_ids: &'a mut Vec<ElementId>,
        visibility_admissions: Option<&'a mut Vec<GeneratedVisibilityAdmission>>,
    ) -> Self {
        Self {
            dependency_graph,
            branch_selections,
            original_elements,
            transformation_recipes,
            base_effective_enabled_ids,
            entries_by_element_id,
            numeric_entries_by_element_id,
            show_generated_by_element_id,
            condition_by_element_id,
            text_templates_by_element_id,
            effective_visible_element_ids,
            effective_enabled_ids,
            effective_enabled_order,
            conditional_group_states,
            condition_inactive_ids,
            for_group_effective_show_generated_ids,
            visibility_admissions,
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub(super) fn run(
        &mut self,
        resolver: &mut ScalarMutationResolver<'_>,
        environment: &mut ForGroupExecutionEnvironment<scalars::ScalarEvaluation>,
        template_for_group: &Value,
        instance_for_group: &Value,
        prepared_iterations: PreparedForGroupIterations,
        show_generated: bool,
        ancestor_iteration_variables: &[Value],
        ancestor_element_id_map: &HashMap<ElementId, ElementId>,
        ancestor_occurrence_path: &[types::ForGroupGeneratedOccurrenceStep],
        state: &mut EvaluationState,
        inspection: Option<&mut scalars::inspection::OrderedLoopCapture>,
    ) -> Result<ForGroupExecutionRunOutcome, ForGroupExecutionError> {
        let template_for_group_id = element_id(template_for_group)
            .expect("forGroup template must have a validated element id");
        record_for_group_expected_occurrences(
            self.original_elements,
            &template_for_group_id,
            prepared_iterations.iteration_values.len(),
            state,
        );
        let owned_template_ids_vec =
            for_group_owned_template_ids(self.original_elements, &template_for_group_id);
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
        let local_root = inspection.is_some()
            && loop_id.as_deref() == Some(template_for_group_id.as_str())
            && ancestor_iteration_variables.is_empty()
            && ancestor_occurrence_path.is_empty()
            && !template_for_group
                .get("parentGroupId")
                .is_some_and(|value| !value.is_null());
        let (inspection, mut descendant) = if let Some(capture) = inspection {
            if capture.selected_ancestor().is_some_and(|(outer, inner)|
                local_root && outer == template_for_group_id && owned_template_ids.len() == 1 &&
                owned_template_ids.contains(inner) && matches!(statements.as_slice(),
                    [ForGroupExecutionStatement::Element { template_element_id, .. }, ForGroupExecutionStatement::Exit { .. }]
                    if template_element_id == inner)) {
                let admissible = !prepared_iterations.iteration_value_overrides.iter().any(Option::is_some) &&
                    !prepared_iterations.geometry_members.iter().any(Option::is_some) &&
                    ["iterationSource", "iterationSourceValueId", "iterationRecordProjection"].iter()
                        .all(|key| !template_for_group.get(key).is_some_and(|value| !value.is_null())) &&
                    resolver.for_group_inspection_binder(&template_for_group_id).is_some_and(|binder|
                        capture.begin_ancestor(&template_for_group_id, &template_for_group_id, binder));
                (None, admissible.then_some(capture))
            } else {
                let actual_parent = instance_for_group.get("parentGroupId").and_then(Value::as_str);
                let eligible_path = if let Some((outer, _)) = capture.selected_ancestor() {
                    actual_parent == Some(outer) && ancestor_iteration_variables.len() == 1 &&
                        loop_id.as_deref().is_some_and(|instance| capture.stage_nested(
                            &template_for_group_id, instance, ancestor_occurrence_path))
                } else { local_root };
                let eligible = eligible_path && capture.is_selected_template(&template_for_group_id) &&
                    capture.matches_iteration_source(template_for_group,
                        prepared_iterations.iteration_value_overrides.iter().any(Option::is_some)) &&
                    statements.len() == owned_template_ids.len() + 1 &&
                    self.original_elements.iter().filter(|template|
                        template.get("parentGroupId").and_then(Value::as_str) == Some(template_for_group_id.as_str()))
                        .all(|template| matches!(element_type(template), Some("freePoint" | "line")));
                (eligible.then_some(capture), None)
            }
        } else {
            (None, None)
        };
        resolver.run_for_group(
            &template_for_group_id,
            environment,
            prepared_iterations,
            statements,
            state,
            self.dependency_graph,
            self.branch_selections,
            inspection,
            |resolver, environment, context, state| {
                let ForGroupExecutionStatement::Element {
                    template_element_id,
                    ..
                } = context.statement
                else {
                    if let Some(capture) = descendant.as_deref_mut() {
                        capture.ancestor_exit();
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
                    if let Some(capture) = descendant.as_deref_mut() {
                        capture.ancestor_iteration(context.iteration_index);
                    }
                    expanded_iteration = Some(context.iteration_index);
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
                let outcome = self.run_generated_statement(
                    resolver,
                    environment,
                    template_element_id,
                    &generated,
                    &rows,
                    show_generated,
                    instance_is_visible,
                    loop_id.as_deref(),
                    ancestor_iteration_variables,
                    &current_child_ancestor_element_id_map,
                    &current_iteration_variable,
                    &current_occurrence_path,
                    state,
                    descendant.as_deref_mut(),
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
                );
                Ok(outcome)
            },
        )
    }

    #[allow(clippy::too_many_arguments)]
    fn run_generated_statement(
        &mut self,
        resolver: &mut ScalarMutationResolver<'_>,
        environment: &mut ForGroupExecutionEnvironment<scalars::ScalarEvaluation>,
        template_element_id: &str,
        generated: &[(Value, ElementId)],
        rows: &[types::ForGroupGeneratedRow],
        show_generated: bool,
        instance_is_visible: bool,
        loop_id: Option<&str>,
        ancestor_iteration_variables: &[Value],
        ancestor_element_id_map: &HashMap<ElementId, ElementId>,
        current_iteration_variable: &Value,
        current_occurrence_path: &[types::ForGroupGeneratedOccurrenceStep],
        state: &mut EvaluationState,
        mut inspection: Option<&mut scalars::inspection::OrderedLoopCapture>,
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
            state.for_group_generated_rows.push(row);
        }
        let Some(generated_id) = element_id(&generated_element) else {
            return Ok(ForGroupExecutionRunOutcome::Completed);
        };
        if show_generated {
            if let (Some(admissions), Some(loop_id)) =
                (self.visibility_admissions.as_mut(), loop_id)
            {
                admissions.push(GeneratedVisibilityAdmission {
                    id: generated_id.clone(),
                    loop_id: loop_id.to_owned(),
                    template_id: template_id.clone(),
                });
            }
        }
        if show_generated
            && instance_is_visible
            && self.effective_visible_element_ids.contains(&template_id)
        {
            self.effective_visible_element_ids
                .push(generated_id.clone());
        }
        state
            .elements_by_id
            .insert(generated_id.clone(), state.elements.len());
        state.elements.push(generated_element.clone());
        if let Some(condition_group_id) =
            inactive_conditional_group_id(&generated_element, state, self.conditional_group_states)
        {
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
        if let Some(entries) = self.numeric_entries_by_element_id.get(&template_id) {
            match apply_numeric_bindings_in_frame(
                &generated_element,
                Some(entries),
                &loop_binding_resolver,
                resolver.source_order_for_element(&template_id),
                state,
                Some(ancestor_element_id_map),
            ) {
                Ok(materialized) => generated_element = materialized,
                Err(errors) => {
                    state.errors.extend(errors);
                    return Ok(ForGroupExecutionRunOutcome::Completed);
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
            let nested_source_order = resolver
                .source_order_for_element(&template_id)
                .map(|source_order| source_order as f64);
            let Some(nested_prepared_iterations) = prepare_for_group_iterations(
                &generated_element,
                &local_variables,
                Some(&loop_binding_resolver),
                nested_source_order,
                state,
            ) else {
                return Ok(ForGroupExecutionRunOutcome::Completed);
            };
            let nested_show_generated = self.record_effective_show_generated(
                &generated_element,
                &template_id,
                resolver,
                environment,
                state,
            );
            let mut child_ancestor_iteration_variables = ancestor_iteration_variables.to_vec();
            child_ancestor_iteration_variables.push(current_iteration_variable.clone());
            let outcome = self.run(
                resolver,
                environment,
                template_for_group,
                &generated_element,
                nested_prepared_iterations,
                nested_show_generated,
                &child_ancestor_iteration_variables,
                ancestor_element_id_map,
                current_occurrence_path,
                state,
                inspection.as_deref_mut(),
            )?;
            if outcome == ForGroupExecutionRunOutcome::Completed {
                if let Some(capture) = inspection {
                    capture.complete_nested();
                }
            }
            return Ok(outcome);
        }

        match self.entries_by_element_id.get(&template_id) {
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
                        state,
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
                state,
            ),
        }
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
        state: &mut EvaluationState,
    ) -> Result<ForGroupExecutionRunOutcome, ForGroupExecutionError> {
        let loop_binding_resolver = resolver.for_group_binding_resolver(environment);
        let is_conditional = element_type(&generated_element) == Some("conditionalGroup");
        evaluate_element_by_type(
            generated_id.clone(),
            generated_element,
            local_variables,
            self.conditional_group_states,
            ConditionalGroupContext {
                lookup_id: &template_id,
                by_element_id: self.condition_by_element_id,
                scalar_binding_resolver: Some(&loop_binding_resolver),
            },
            TextTemplateContext {
                lookup_id: &template_id,
                by_element_id: self.text_templates_by_element_id,
                scalar_binding_resolver: Some(&loop_binding_resolver),
            },
            state,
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

    fn record_effective_show_generated(
        &mut self,
        instance_for_group: &Value,
        template_for_group_id: &str,
        resolver: &ScalarMutationResolver<'_>,
        environment: &ForGroupExecutionEnvironment<scalars::ScalarEvaluation>,
        state: &EvaluationState,
    ) -> bool {
        let literal = instance_for_group
            .get("showGenerated")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        let loop_binding_resolver = resolver.for_group_binding_resolver(environment);
        let effective = self
            .show_generated_by_element_id
            .get(template_for_group_id)
            .map(|entry| {
                resolve_for_group_effective_show_generated(
                    Some(entry),
                    literal,
                    &loop_binding_resolver,
                    state,
                )
            })
            .unwrap_or(literal);
        if effective {
            if let Some(id) = element_id(instance_for_group) {
                self.for_group_effective_show_generated_ids.push(id);
            }
        }
        effective
    }
}
