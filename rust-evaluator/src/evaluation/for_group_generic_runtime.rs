//! Recursive expansion runtime for the generic (non-mutation-owned) forGroup
//! iteration path. Mirrors `ForGroupExecutionRuntime`'s shape - same owned
//! template-id filtering and explicit ancestor-iteration-variable threading.
//! It shares the prepared iteration sequence with the mutation runtime and
//! adds typed ancestor values through a narrow resolver adapter, without a
//! mutation scheduler or statement-frame environment.

use super::*;
use crate::evaluation::for_group::{
    expand_for_group_iteration_from_template, for_group_owned_template_ids,
    iteration_local_variables, prepare_for_group_iterations, record_for_group_expected_occurrences,
    IterationScalarBindingResolver, PreparedForGroupIterations,
};
use crate::evaluation::types::element_name;

pub(super) struct GenericForGroupRuntime<'a> {
    original_elements: &'a [Value],
    transformation_recipes: &'a [Value],
    base_effective_enabled_ids: &'a HashSet<ElementId>,
    entries_by_element_id: &'a HashMap<ElementId, Vec<ValidatedPropertyBinding>>,
    numeric_entries_by_element_id: &'a HashMap<ElementId, Vec<ValidatedNumericBinding>>,
    show_generated_by_element_id: &'a HashMap<ElementId, ValidatedPropertyBinding>,
    condition_by_element_id: &'a HashMap<ElementId, TypedScalarExpression>,
    text_templates_by_element_id: &'a HashMap<ElementId, ValidatedTextTemplate>,
    source_statement_indices: &'a HashMap<ElementId, usize>,
    active_scalar_binding_resolver: Option<&'a dyn ScalarDocumentBindingResolver>,
    effective_visible_element_ids: &'a mut Vec<ElementId>,
    effective_enabled_ids: &'a mut HashSet<ElementId>,
    effective_enabled_order: &'a mut Vec<ElementId>,
    conditional_group_states: &'a mut HashMap<ElementId, Option<&'static str>>,
    condition_inactive_ids: &'a mut HashSet<ElementId>,
    for_group_effective_show_generated_ids: &'a mut Vec<ElementId>,
    visibility_admissions: Option<&'a mut Vec<GeneratedVisibilityAdmission>>,
    record_fields: Vec<(String, ScalarEvaluation)>,
    loop_capture: Option<&'a mut scalars::inspection::GenericLoopCapture>,
}

impl<'a> GenericForGroupRuntime<'a> {
    #[allow(clippy::too_many_arguments)]
    pub(super) fn new(
        original_elements: &'a [Value],
        transformation_recipes: &'a [Value],
        base_effective_enabled_ids: &'a HashSet<ElementId>,
        entries_by_element_id: &'a HashMap<ElementId, Vec<ValidatedPropertyBinding>>,
        numeric_entries_by_element_id: &'a HashMap<ElementId, Vec<ValidatedNumericBinding>>,
        show_generated_by_element_id: &'a HashMap<ElementId, ValidatedPropertyBinding>,
        condition_by_element_id: &'a HashMap<ElementId, TypedScalarExpression>,
        text_templates_by_element_id: &'a HashMap<ElementId, ValidatedTextTemplate>,
        source_statement_indices: &'a HashMap<ElementId, usize>,
        active_scalar_binding_resolver: Option<&'a dyn ScalarDocumentBindingResolver>,
        effective_visible_element_ids: &'a mut Vec<ElementId>,
        effective_enabled_ids: &'a mut HashSet<ElementId>,
        effective_enabled_order: &'a mut Vec<ElementId>,
        conditional_group_states: &'a mut HashMap<ElementId, Option<&'static str>>,
        condition_inactive_ids: &'a mut HashSet<ElementId>,
        for_group_effective_show_generated_ids: &'a mut Vec<ElementId>,
        visibility_admissions: Option<&'a mut Vec<GeneratedVisibilityAdmission>>,
    ) -> Self {
        Self {
            original_elements,
            transformation_recipes,
            base_effective_enabled_ids,
            entries_by_element_id,
            numeric_entries_by_element_id,
            show_generated_by_element_id,
            condition_by_element_id,
            text_templates_by_element_id,
            source_statement_indices,
            active_scalar_binding_resolver,
            effective_visible_element_ids,
            effective_enabled_ids,
            effective_enabled_order,
            conditional_group_states,
            condition_inactive_ids,
            for_group_effective_show_generated_ids,
            visibility_admissions,
            record_fields: Vec::new(),
            loop_capture: None,
        }
    }

    pub(super) fn with_loop_capture(
        mut self,
        capture: Option<&'a mut scalars::inspection::GenericLoopCapture>,
    ) -> Self {
        self.loop_capture = capture;
        self
    }

    #[allow(clippy::too_many_arguments)]
    pub(super) fn run(
        &mut self,
        template_for_group: &Value,
        instance_for_group: &Value,
        prepared_iterations: PreparedForGroupIterations,
        effective_show_generated: bool,
        ancestor_iteration_variables: &[Value],
        ancestor_iteration_binding_ids: &[String],
        ancestor_iteration_value_overrides: &[Option<scalars::ScalarEvaluation>],
        ancestor_element_id_map: &HashMap<ElementId, ElementId>,
        ancestor_occurrence_path: &[types::ForGroupGeneratedOccurrenceStep],
        state: &mut EvaluationState,
    ) {
        let template_for_group_id = element_id(template_for_group)
            .expect("forGroup template must have a validated element id");
        let PreparedForGroupIterations {
            iteration_values,
            iteration_value_overrides,
            mut geometry_members,
        } = prepared_iterations;
        record_for_group_expected_occurrences(
            self.original_elements,
            &template_for_group_id,
            iteration_values.len(),
            state,
        );
        let owned_template_ids: HashSet<ElementId> =
            for_group_owned_template_ids(self.original_elements, &template_for_group_id)
                .into_iter()
                .collect();
        let loop_id = element_id(instance_for_group);
        let instance_is_visible = loop_id
            .as_ref()
            .is_some_and(|id| self.effective_visible_element_ids.contains(id));

        let iteration_binding_id = format!("binding:iteration:{template_for_group_id}");
        let local_root = self.loop_capture.is_some()
            && ancestor_occurrence_path.is_empty()
            && ancestor_iteration_variables.is_empty()
            && !template_for_group
                .get("parentGroupId")
                .is_some_and(|value| !value.is_null());
        let observe_ancestor = self.loop_capture.as_mut().is_some_and(|capture| {
            let Some((outer, _, inner)) = capture.selected_ancestor() else {
                return false;
            };
            if !local_root
                || outer != template_for_group_id
                || owned_template_ids.len() != 1
                || !owned_template_ids.contains(inner)
                || geometry_members.iter().any(Option::is_some)
                || iteration_value_overrides.iter().any(Option::is_some)
                || [
                    "iterationSource",
                    "iterationSourceValueId",
                    "iterationRecordProjection",
                ]
                .iter()
                .any(|key| {
                    template_for_group
                        .get(key)
                        .is_some_and(|value| !value.is_null())
                })
            {
                return false;
            }
            loop_id.as_deref().is_some_and(|instance| {
                capture.begin_ancestor(&template_for_group_id, instance, &iteration_binding_id)
            })
        });
        let observe_loop = self.loop_capture.as_mut().is_some_and(|capture| {
            let eligible_path = if let Some((outer, binder, _)) = capture.selected_ancestor() {
                ancestor_iteration_binding_ids.len() == 1
                    && ancestor_iteration_binding_ids[0] == binder
                    && instance_for_group
                        .get("parentGroupId")
                        .and_then(Value::as_str)
                        == Some(outer)
            } else {
                local_root
            };
            if !capture.is_selected_template(&template_for_group_id)
                || !eligible_path
                || !capture.matches_iteration_source(
                    template_for_group,
                    iteration_value_overrides.iter().any(Option::is_some),
                )
                || self.original_elements.iter().any(|template| {
                    template.get("parentGroupId").and_then(Value::as_str)
                        == Some(template_for_group_id.as_str())
                        && !matches!(element_type(template), Some("freePoint" | "line"))
                })
            {
                return false;
            }
            loop_id.as_deref().is_some_and(|instance| {
                capture.begin_loop(
                    &template_for_group_id,
                    instance,
                    &iteration_binding_id,
                    ancestor_occurrence_path,
                )
            })
        });
        let previous_geometry_binder = state.geometry_value_binders.remove(&iteration_binding_id);
        let ancestor_record_field_count = self.record_fields.len();
        for (iteration_index, variable_value) in iteration_values.iter().copied().enumerate() {
            if observe_ancestor {
                if let Some(capture) = self.loop_capture.as_mut() {
                    capture.ancestor_iteration(iteration_index);
                }
            }
            let probe = if observe_loop {
                self.loop_capture.as_mut().and_then(|capture| {
                    capture.begin_iteration(
                        iteration_index,
                        variable_value,
                        iteration_value_overrides
                            .get(iteration_index)
                            .and_then(Option::as_ref),
                    )
                })
            } else {
                None
            };
            if let Some(member) = geometry_members
                .get_mut(iteration_index)
                .and_then(Option::take)
            {
                state
                    .geometry_value_binders
                    .insert(iteration_binding_id.clone(), member);
            }
            self.record_fields.truncate(ancestor_record_field_count);
            if let Some(resolver) = self.active_scalar_binding_resolver {
                self.record_fields
                    .extend(resolver.resolve_generic_record_fields(
                        &template_for_group_id,
                        variable_value,
                        state,
                    ));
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
                state.for_group_generated_rows.push(row);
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
            // The resolver is owned by this actual iteration, including
            // shadowing binder identities and all of its lazy results.
            let has_probe = probe.is_some();
            let iteration_resolver = self.active_scalar_binding_resolver.map(|resolver| {
                IterationScalarBindingResolver::new(
                    resolver,
                    &child_ancestor_iteration_variables,
                    &child_ancestor_iteration_binding_ids,
                    &child_ancestor_iteration_value_overrides,
                )
                .with_local_declarations(&child_ancestor_iteration_binding_ids, probe)
            });
            let active_resolver = iteration_resolver
                .as_ref()
                .map(|resolver| resolver as &dyn ScalarDocumentBindingResolver);
            for (generated_element, template_id) in generated {
                if !owned_template_ids.contains(&template_id) {
                    continue;
                }
                self.run_generated_element(
                    generated_element,
                    template_id,
                    effective_show_generated,
                    instance_is_visible,
                    loop_id.as_deref(),
                    &child_ancestor_iteration_variables,
                    &child_ancestor_iteration_binding_ids,
                    &child_ancestor_iteration_value_overrides,
                    &child_ancestor_element_id_map,
                    &occurrence_path,
                    active_resolver,
                    state,
                );
            }
            if has_probe {
                if let Some(resolver) = iteration_resolver.as_ref() {
                    resolver.retire_inspection();
                }
            }
            state.geometry_value_binders.remove(&iteration_binding_id);
        }
        self.record_fields.truncate(ancestor_record_field_count);
        if let Some(previous) = previous_geometry_binder {
            state
                .geometry_value_binders
                .insert(iteration_binding_id, previous);
        }
        if observe_loop {
            if let Some(capture) = self.loop_capture.as_mut() {
                capture.complete_root();
            }
        }
        if observe_ancestor {
            if let Some(capture) = self.loop_capture.as_mut() {
                capture.complete_ancestor();
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn run_generated_element(
        &mut self,
        mut generated_element: Value,
        template_id: ElementId,
        effective_show_generated: bool,
        instance_is_visible: bool,
        loop_id: Option<&str>,
        ancestor_iteration_variables: &[Value],
        ancestor_iteration_binding_ids: &[String],
        ancestor_iteration_value_overrides: &[Option<scalars::ScalarEvaluation>],
        ancestor_element_id_map: &HashMap<ElementId, ElementId>,
        occurrence_path: &[types::ForGroupGeneratedOccurrenceStep],
        active_resolver: Option<&dyn ScalarDocumentBindingResolver>,
        state: &mut EvaluationState,
    ) {
        let Some(generated_id) = element_id(&generated_element) else {
            return;
        };
        if effective_show_generated {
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
        if effective_show_generated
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
            return;
        }
        if !self.base_effective_enabled_ids.contains(&template_id) {
            return;
        }
        if self.effective_enabled_ids.insert(generated_id.clone()) {
            self.effective_enabled_order.push(generated_id.clone());
        }
        let local_variables = iteration_local_variables(ancestor_iteration_variables);
        if let Some(entries) = self.numeric_entries_by_element_id.get(&template_id) {
            let ordinary = active_resolver
                .expect("scalar_binding_resolver must exist when numeric bindings exist");
            let numeric_resolver = (!self.record_fields.is_empty()).then(|| {
                IterationScalarBindingResolver::new(
                    self.active_scalar_binding_resolver
                        .expect("generic record fields require the base scalar resolver"),
                    ancestor_iteration_variables,
                    ancestor_iteration_binding_ids,
                    ancestor_iteration_value_overrides,
                )
                .with_record_fields(&self.record_fields)
                .with_local_declarations(ancestor_iteration_binding_ids, None)
            });
            let resolver = numeric_resolver
                .as_ref()
                .map(|p| p as &dyn ScalarDocumentBindingResolver)
                .unwrap_or(ordinary);
            match apply_numeric_bindings_in_frame(
                &generated_element,
                Some(entries),
                resolver,
                self.source_statement_indices.get(&template_id).copied(),
                state,
                Some(ancestor_element_id_map),
            ) {
                Ok(materialized) => generated_element = materialized,
                Err(errors) => {
                    state.errors.extend(errors);
                    return;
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
            let Some(nested_prepared_iterations) = prepare_for_group_iterations(
                &generated_element,
                &local_variables,
                active_resolver,
                nested_source_order,
                state,
            ) else {
                return;
            };
            let nested_effective_show_generated =
                self.record_effective_show_generated(&generated_element, &template_id, state);
            self.run(
                nested_template,
                &generated_element,
                nested_prepared_iterations,
                nested_effective_show_generated,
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
                            },
                            TextTemplateContext {
                                lookup_id: &template_id,
                                by_element_id: self.text_templates_by_element_id,
                                scalar_binding_resolver: active_resolver,
                            },
                            state,
                        )
                    }
                    Err(error) => state.errors.push(error),
                }
            }
            _ => evaluate_element_by_type(
                generated_id,
                generated_element,
                local_variables,
                self.conditional_group_states,
                ConditionalGroupContext {
                    lookup_id: &template_id,
                    by_element_id: self.condition_by_element_id,
                    scalar_binding_resolver: active_resolver,
                },
                TextTemplateContext {
                    lookup_id: &template_id,
                    by_element_id: self.text_templates_by_element_id,
                    scalar_binding_resolver: active_resolver,
                },
                state,
            ),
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
        );
    }

    fn record_effective_show_generated(
        &mut self,
        instance_for_group: &Value,
        template_for_group_id: &str,
        state: &EvaluationState,
    ) -> bool {
        let literal = instance_for_group
            .get("showGenerated")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        let effective = match self.show_generated_by_element_id.get(template_for_group_id) {
            Some(entry) => {
                let resolver = self.active_scalar_binding_resolver.expect(
                    "scalar_binding_resolver must exist when control_boolean_bindings exist",
                );
                resolve_for_group_effective_show_generated(Some(entry), literal, resolver, state)
            }
            None => literal,
        };
        if effective {
            if let Some(id) = element_id(instance_for_group) {
                self.for_group_effective_show_generated_ids.push(id);
            }
        }
        effective
    }
}
