//! Task 35's production bridge between the document mutation cursor and
//! Task 34's frame-owning forGroup core. Geometry remains in `evaluation`;
//! this module owns only statement-boundary scalar execution.

use super::super::bindings::select_collection_match_arm;
use super::super::bindings::ScalarDocumentBindingResolver;
use super::*;
use crate::evaluation::conditional_dependency_runtime::ConditionalDependencyGraph;
use crate::evaluation::for_group::PreparedForGroupIterations;
use crate::evaluation::geometry_value_runtime::evaluate_geometry_value_program_parts;
use crate::evaluation::local_loop_inspection::{
    Route as InspectionRoute, ScalarCarryInspectionPhase,
};
use crate::evaluation::scalar_expression_runtime::{
    evaluate_document_typed_expression, lookup_for_group_geometry_property_observed,
    lookup_geometry_property, lookup_geometry_value_binder_property,
    lookup_geometry_value_property, resolve_for_group_geometry_builtin_target,
    resolve_for_group_geometry_carry_target_with_receipt, ForGroupGeometryPropertyRequest,
};
use crate::evaluation::scalars::for_group_execution_core::{
    ForGroupExecutionEnvironment, ForGroupExecutionError, ForGroupExecutionPlan,
    ForGroupExecutionRunOutcome, ForGroupIterationContext, LoopRead,
};
use crate::evaluation::scalars::geometry_builtin_runtime::{
    geometry_builtin_runtime_target_value, resolve_geometry_carry_target,
};
use crate::evaluation::scalars::mutation_payload::{
    ValidatedImmutableGeometryCarry, ValidatedImmutableGeometryCarryTargetPlan,
    ValidatedImmutableGeometryCollectionSource,
};
use crate::evaluation::types::{
    ForGroupGeneratedOccurrenceStep, GeometryInputCollectionNode, GeometryInputCollectionSource,
    GeometryInputTarget, GeometryValueOccurrence,
};
use crate::evaluation::ElementId;
use std::collections::{HashMap, HashSet};

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum ForGroupExecutionStatement {
    Element {
        source_order: usize,
        template_element_id: String,
    },
    Exit {
        source_order: usize,
    },
}

impl ForGroupExecutionStatement {
    pub(crate) fn source_order(&self) -> usize {
        match self {
            Self::Element { source_order, .. } | Self::Exit { source_order } => *source_order,
        }
    }
}

struct CarrySeedContext<'a> {
    owner_statement_id: &'a str,
    runtime_owner_id: &'a str,
    source_order: usize,
    module_demand: Option<&'a crate::evaluation::module_demand::ModuleDemandExecution>,
    ancestor_occurrence_path: &'a [ForGroupGeneratedOccurrenceStep],
}

struct CarryCommitContext<'a> {
    owner_statement_id: &'a str,
    owner_element_id: &'a str,
    graph_carry: Option<(&'a str, &'a str, Option<&'a str>)>,
    current_occurrence: Option<(&'a str, usize, &'a HashSet<ElementId>)>,
    ancestor_geometry_ids: &'a HashMap<ElementId, ElementId>,
    ancestor_occurrence_path: &'a [ForGroupGeneratedOccurrenceStep],
    module_demand: Option<&'a crate::evaluation::module_demand::ModuleDemandExecution>,
    ordinal: usize,
}

impl ScalarMutationResolver<'_> {
    fn retained_binding_key(
        &self,
        binding: &str,
        path: &[ForGroupGeneratedOccurrenceStep],
    ) -> String {
        let template = self
            .program
            .versions
            .iter()
            .find(|version| version.binding_id == binding)
            .and_then(|version| version.control["ownerChain"].as_array())
            .and_then(|chain| {
                chain
                    .iter()
                    .rev()
                    .find(|owner| owner["kind"].as_str() == Some("forGroup"))
            })
            .and_then(|owner| owner["ownerStatementId"].as_str())
            .and_then(|owner| {
                self.program
                    .for_group_owners_by_element_id
                    .iter()
                    .find(|(_, row)| row.owner_statement_id == owner)
                    .map(|(template, _)| template)
            });
        let depth = template
            .and_then(|template| {
                path.iter()
                    .position(|step| &step.template_for_group_id == template)
            })
            .map(|index| index + 1)
            .unwrap_or(path.len());
        serde_json::to_string(&("binding", binding, &path[..depth]))
            .expect("retained binding identity")
    }

    #[allow(clippy::too_many_arguments)] // Admission reads the original frame and its complete selected dependency context.
    fn retained_frontier(
        &self,
        graph: &ConditionalDependencyGraph,
        branches: &HashMap<String, String>,
        endpoint: &str,
        source_order: usize,
        environment: &ForGroupExecutionEnvironment<ScalarEvaluation>,
        state: &mut EvaluationState,
        controls: &[String],
        output: Option<&str>,
        own_controller: Option<&str>,
    ) -> Option<RetainedOrderedFrontier> {
        if self.retained_admission_path.is_empty()
            || self.retained_context_active
            || !state.scoped_generated_expected_counts.has_pending_waits()
        {
            return None;
        }
        let mut frontier = RetainedOrderedFrontier {
            waits: Vec::new(),
            dependencies: HashSet::new(),
            required_bindings: HashSet::new(),
            pending_bindings: HashSet::new(),
            required_controls: HashSet::new(),
            pending_controls: HashSet::new(),
            binding_receipts: HashMap::new(),
            control_receipts: HashMap::new(),
            guard_selections: HashMap::new(),
        };
        let add_pending =
            |frontier: &mut RetainedOrderedFrontier, key: String, state: &EvaluationState| {
                let waits = state.scoped_generated_expected_counts.pending_waits(&key);
                if waits.is_empty() {
                    return false;
                }
                frontier.dependencies.insert(key);
                for wait in waits {
                    if !frontier.waits.contains(&wait) {
                        frontier.waits.push(wait);
                    }
                }
                true
            };
        let add_binding =
            |frontier: &mut RetainedOrderedFrontier, binding: &str, state: &EvaluationState| {
                let key = self.retained_binding_key(binding, &self.retained_admission_path);
                if add_pending(frontier, key.clone(), state) {
                    frontier.pending_bindings.insert(binding.into());
                    frontier.binding_receipts.insert(binding.into(), key);
                } else if environment.read(binding).is_some() {
                    frontier.required_bindings.insert(binding.into());
                }
            };
        let add_control =
            |frontier: &mut RetainedOrderedFrontier, owner: &str, state: &EvaluationState| {
                let template = self
                    .program
                    .conditional_owners_by_element_id
                    .iter()
                    .find(|(_, value)| value.as_str() == owner)
                    .map(|(template, _)| template);
                let Some(runtime) =
                    template.and_then(|template| self.active_frame_geometry_ids.get(template))
                else {
                    return;
                };
                if add_pending(frontier, format!("element:{runtime}"), state) {
                    frontier.pending_controls.insert(owner.into());
                    frontier
                        .control_receipts
                        .insert(owner.into(), runtime.clone());
                } else if self.conditional_result(owner).is_some() {
                    frontier.required_controls.insert(owner.into());
                }
            };
        let mut pending = vec![endpoint.to_owned()];
        let mut seen = HashSet::new();
        while let Some(endpoint) = pending.pop() {
            if !seen.insert(endpoint.clone()) {
                continue;
            }
            for read in graph.ordered_reads(&endpoint) {
                if read.target_source_order >= source_order as f64 {
                    continue;
                }
                let resolver = ForGroupExecutionBindingResolver {
                    resolver: self,
                    environment,
                };
                let Ok(rows) = crate::evaluation::generated_ordinal_rows::generated_ordinal_rows(
                    state,
                    &resolver,
                    &read.template_element_id,
                ) else {
                    continue;
                };
                if !rows.iter().any(|row| {
                    state
                        .scoped_generated_expected_counts
                        .ordered_wait_pending(&format!("element:{}", row.generated_element_id))
                }) {
                    continue;
                }
                let selected = ConditionalDependencyGraph::evaluate_ordered_read_index(
                    read,
                    |expr, locals| {
                        let _selected = self.suspend_geometry_demand_for_selected_read();
                        let lookup = ForGroupExecutionEvaluationEnvironment {
                            resolver: self,
                            environment,
                            state,
                            source_order,
                            locals: Some(locals),
                        };
                        super::super::expression_evaluator::evaluate_typed_expression(expr, &lookup)
                    },
                );
                let Some((ordinal, guards)) = selected else {
                    continue;
                };
                let Some(row) = rows.get(ordinal) else {
                    continue;
                };
                if add_pending(
                    &mut frontier,
                    format!("element:{}", row.generated_element_id),
                    state,
                ) {
                    for (controller, branch, evaluation) in guards {
                        frontier
                            .guard_selections
                            .insert(controller, (branch, evaluation));
                    }
                }
            }
            for (kind, id, selected, guards) in graph.retained_direct_inputs(
                &endpoint,
                branches,
                |kind, id| match kind {
                    "binding" => state.scoped_generated_expected_counts.ordered_wait_pending(
                        &self.retained_binding_key(id, &self.retained_admission_path),
                    ),
                    "version" => self
                        .program
                        .versions
                        .iter()
                        .find(|version| version.version_id == id)
                        .is_some_and(|version| {
                            state.scoped_generated_expected_counts.ordered_wait_pending(
                                &self.retained_binding_key(
                                    &version.binding_id,
                                    &self.retained_admission_path,
                                ),
                            )
                        }),
                    "element" | "geometry-stage" => self
                        .active_frame_geometry_ids
                        .get(id)
                        .is_some_and(|runtime| {
                            state
                                .scoped_generated_expected_counts
                                .ordered_wait_pending(&format!("element:{runtime}"))
                        }),
                    "geometry-value" => true,
                    _ => false,
                },
                |expr, locals| {
                    // Canonical selected-read guard suppresses all materialization
                    // requests, including nested collection/property resolution.
                    let _selected = self.suspend_geometry_demand_for_selected_read();
                    let lookup = ForGroupExecutionEvaluationEnvironment {
                        resolver: self,
                        environment,
                        state,
                        source_order,
                        locals: Some(locals),
                    };
                    super::super::expression_evaluator::evaluate_typed_expression(expr, &lookup)
                },
            ) {
                if !selected {
                    if kind == "binding" && environment.read(&id).is_some() {
                        frontier.required_bindings.insert(id);
                    }
                    continue;
                }
                for (controller, branch, evaluation) in guards {
                    frontier
                        .guard_selections
                        .insert(controller, (branch, evaluation));
                }
                match kind.as_str() {
                    "binding" => add_binding(&mut frontier, &id, state),
                    "version" => {
                        if let Some(version) = self
                            .program
                            .versions
                            .iter()
                            .find(|version| version.version_id == id)
                        {
                            add_binding(&mut frontier, &version.binding_id, state)
                        }
                    }
                    "element" | "geometry-stage" => {
                        if let Some(runtime) = self.active_frame_geometry_ids.get(&id) {
                            add_pending(&mut frontier, format!("element:{runtime}"), state);
                        }
                        if let Some(owner) = self.program.conditional_owners_by_element_id.get(&id)
                        {
                            add_control(&mut frontier, owner, state);
                        }
                    }
                    "geometry-value" => pending.push(format!("geometry-value:{id}")),
                    _ => {}
                }
            }
        }
        for owner in controls {
            add_control(&mut frontier, owner, state);
        }
        if frontier.waits.is_empty() {
            return None;
        }
        if let Some(output) = output {
            frontier.pending_bindings.insert(output.into());
        }
        if let Some(controller) = own_controller {
            frontier.pending_controls.insert(controller.into());
        }
        Some(frontier)
    }

    #[allow(clippy::too_many_arguments)] // Retire the original event with its scheduler-owned identity and snapshot.
    fn admit_retained_ordered_event(
        &mut self,
        mut frontier: RetainedOrderedFrontier,
        key: String,
        payload: RetainedOrderedPayload,
        endpoint: crate::evaluation::schedule_journal::RetainedEndpoint,
        source_order: usize,
        environment: &ForGroupExecutionEnvironment<ScalarEvaluation>,
        state: &mut EvaluationState,
    ) -> Result<(), ForGroupExecutionError> {
        if state
            .scoped_generated_expected_counts
            .ordered_wait_pending(&key)
        {
            return Ok(());
        }
        let plans = self
            .retained_admission_path
            .iter()
            .filter_map(|step| {
                self.program
                    .for_group_owners_by_element_id
                    .get(&step.template_for_group_id)
            })
            .filter_map(|owner| {
                self.program
                    .immutable_for_groups
                    .get(&owner.owner_statement_id)
            })
            .collect::<Vec<_>>();
        let collection_carries = plans
            .iter()
            .flat_map(|plan| &plan.collection_carries)
            .filter(|carry| {
                self.collection_carry_snapshots
                    .contains_key(&carry.collection_value_id)
            })
            .map(|carry| carry.collection_value_id.clone())
            .collect::<HashSet<_>>();
        let geometry_carries = plans
            .iter()
            .flat_map(|plan| &plan.geometry_carries)
            .map(|carry| {
                let occurrence = GeometryValueOccurrence {
                    source_statement_id: carry.binding_id.clone(),
                    instance_path: vec![],
                    mapped_member_index: None,
                    runtime_generation: None,
                };
                let value = state.computed_geometry_values.get(&occurrence).cloned();
                (occurrence, value)
            })
            .collect();
        let geometry_collections = plans
            .iter()
            .flat_map(|plan| &plan.geometry_collection_carries)
            .map(|carry| {
                (
                    carry.collection_value_id.clone(),
                    state
                        .geometry_collection_nodes
                        .get(&carry.collection_value_id)
                        .cloned(),
                )
            })
            .collect();
        if !collection_carries.is_empty() || !self.active_whole_record_iteration_aliases.is_empty()
        {
            frontier.required_bindings.extend(
                environment
                    .visible_bindings()
                    .into_keys()
                    .filter(|id| !frontier.pending_bindings.contains(id)),
            );
        }
        let context = self.retain_ordered_frame(
            environment,
            RetainedOrderedFrameSelection {
                required_bindings: &frontier.required_bindings,
                pending_bindings: &frontier.pending_bindings,
                required_controls: &frontier.required_controls,
                pending_controls: &frontier.pending_controls,
                collection_carries: &collection_carries,
            },
        )?;
        let proof = frontier.waits.iter().find_map(|wait| {
            state
                .scoped_generated_expected_counts
                .pending_receipt(&wait.scope, &wait.template)
                .map(|proof| (wait, proof))
        });
        let journal_token = state.schedule_journal.as_mut().and_then(|journal| {
            proof.as_ref().and_then(|(wait, proof)| {
                journal.retain_event(
                    endpoint,
                    source_order,
                    &wait.scope,
                    &wait.template,
                    &wait.producer,
                    proof,
                    {
                        let mut entries = frontier
                            .guard_selections
                            .iter()
                            .map(|(controller, (branch, evaluation))| {
                                crate::evaluation::schedule_journal::RetainedGuardProof {
                                    controller_id: controller.clone(),
                                    branch: branch.clone(),
                                    evaluation: crate::evaluation::scalars::scalar_evaluation_json(
                                        evaluation,
                                    ),
                                }
                            })
                            .collect::<Vec<_>>();
                        entries.sort_by(|a, b| a.controller_id.cmp(&b.controller_id));
                        entries
                    },
                    {
                        let mut seen = HashSet::from([(wait.scope.clone(), wait.template.clone())]);
                        frontier
                            .waits
                            .iter()
                            .filter_map(|other| {
                                if !seen.insert((other.scope.clone(), other.template.clone())) {
                                    return None;
                                }
                                let proof = state
                                    .scoped_generated_expected_counts
                                    .pending_receipt(&other.scope, &other.template)?;
                                Some((
                                    crate::evaluation::schedule_journal::RetainedWaitProof {
                                        scope: other.scope.clone(),
                                        target_template: other.template.clone(),
                                        producer: other.producer.clone(),
                                    },
                                    proof,
                                ))
                            })
                            .collect()
                    },
                )
            })
        });
        state
            .scoped_generated_expected_counts
            .register_ordered_waits(key.clone(), frontier.waits.clone());
        self.retained_ordered_events.push(RetainedOrderedEvent {
            key,
            waits: frontier.waits,
            dependencies: frontier.dependencies.into_iter().collect(),
            binding_receipts: frontier.binding_receipts,
            control_receipts: frontier.control_receipts,
            context,
            geometry_ids: self.active_frame_geometry_ids.clone(),
            geometry_binders: state
                .geometry_value_binders
                .iter()
                .map(|(id, target)| {
                    clone_geometry_input_target(target)
                        .map(|target| (id.clone(), target))
                        .ok_or_else(|| ForGroupExecutionError::MissingRetainedBinding(id.clone()))
                })
                .collect::<Result<_, _>>()?,
            none_binders: state.explicit_none_geometry_binders.clone(),
            record_aliases: self.active_whole_record_iteration_aliases.clone(),
            geometry_carries,
            geometry_collections,
            payload,
            journal_token,
        });
        Ok(())
    }

    fn execute_or_retain_for_group_version(
        &mut self,
        index: usize,
        graph: Option<&ConditionalDependencyGraph>,
        branches: &HashMap<String, String>,
        environment: &mut ForGroupExecutionEnvironment<ScalarEvaluation>,
        state: &mut EvaluationState,
    ) -> Result<(), ForGroupExecutionError> {
        let sequence = self.loop_execution_sequence;
        self.loop_execution_sequence += 1;
        if !state.scoped_generated_expected_counts.has_pending_waits() {
            return self.execute_for_group_version(index, environment, state, sequence);
        }
        let version = &self.program.versions[index];
        let binding = version.binding_id.clone();
        let key = self.retained_binding_key(&binding, &self.retained_admission_path);
        if state
            .scoped_generated_expected_counts
            .ordered_wait_pending(&key)
        {
            return Ok(());
        }
        let controls = version.control["ownerChain"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|owner| owner["kind"].as_str() == Some("conditionalBranch"))
            .filter_map(|owner| owner["ownerStatementId"].as_str().map(str::to_owned))
            .collect::<Vec<_>>();
        if let Some(frontier) = graph.and_then(|graph| {
            self.retained_frontier(
                graph,
                branches,
                &format!("binding:{binding}"),
                version.source_order,
                environment,
                state,
                &controls,
                Some(&binding),
                None,
            )
        }) {
            let endpoint = crate::evaluation::schedule_journal::RetainedEndpoint::BindingVersion {
                version_id: version.version_id.clone(),
                binding_id: binding,
            };
            return self.admit_retained_ordered_event(
                frontier,
                key,
                RetainedOrderedPayload::Version { index, sequence },
                endpoint,
                version.source_order,
                environment,
                state,
            );
        }
        self.execute_for_group_version(index, environment, state, sequence)
    }

    pub(crate) fn retain_ordered_generated_cell(
        &mut self,
        cell: RetainedGeneratedCell,
        graph: Option<&ConditionalDependencyGraph>,
        branches: &HashMap<String, String>,
        environment: &ForGroupExecutionEnvironment<ScalarEvaluation>,
        state: &mut EvaluationState,
    ) -> Result<bool, ForGroupExecutionError> {
        let Some(id) = crate::evaluation::types::element_id(&cell.generated) else {
            return Ok(false);
        };
        let key = format!("element:{id}");
        if state
            .scoped_generated_expected_counts
            .ordered_wait_pending(&key)
        {
            return Ok(true);
        }
        let template = cell.template_id.clone();
        let controller = self
            .program
            .conditional_owners_by_element_id
            .get(&template)
            .cloned();
        let source_order = self
            .source_order_for_element(&template)
            .ok_or(ForGroupExecutionError::InvalidRetainedOperation)?;
        let Some(frontier) = graph.and_then(|graph| {
            self.retained_frontier(
                graph,
                branches,
                &format!("element:{template}"),
                source_order,
                environment,
                state,
                &[],
                None,
                controller.as_deref(),
            )
        }) else {
            return Ok(false);
        };
        self.admit_retained_ordered_event(
            frontier,
            key,
            RetainedOrderedPayload::Element(cell),
            crate::evaluation::schedule_journal::RetainedEndpoint::Element {
                template_element_id: template,
                runtime_element_id: id,
            },
            source_order,
            environment,
            state,
        )?;
        Ok(true)
    }

    /// Bounded quiescence never evaluates an unresolved future value. Each
    /// actual retained consumer gets its own terminal unavailable result.
    pub(crate) fn fail_remaining_retained_ordered_events(&mut self, state: &mut EvaluationState) {
        for event in std::mem::take(&mut self.retained_ordered_events) {
            state
                .scoped_generated_expected_counts
                .remove_ordered_waits(&event.key);
            match event.payload {
                RetainedOrderedPayload::Version { index, .. } => {
                    let version = &self.program.versions[index];
                    self.retained_binding_values.insert(
                        event.key,
                        ScalarEvaluation::Error {
                            r#type: version.declared_type.clone(),
                            issue_code: "evaluation-collection-index-unavailable".into(),
                            binding_id: Some(version.binding_id.clone()),
                            context: None,
                        },
                    );
                }
                RetainedOrderedPayload::Element(cell) => {
                    state.errors.push(crate::evaluation::geometry_error(&cell.generated,
                        format!("{} の geometry collection index を評価できません。(evaluation-collection-index-unavailable)",crate::evaluation::types::element_name(&cell.generated))));
                }
            }
        }
    }

    pub(crate) fn release_retained_ordered_events<F>(
        &mut self,
        state: &mut EvaluationState,
        mut run_element: F,
    ) -> Result<(), ForGroupExecutionError>
    where
        F: FnMut(
            &mut Self,
            &mut ForGroupExecutionEnvironment<ScalarEvaluation>,
            RetainedGeneratedCell,
            &HashMap<String, String>,
            &mut EvaluationState,
        ) -> Result<(), ForGroupExecutionError>,
    {
        use crate::evaluation::generated_ordinal_rows::ScopedCountReceipt;
        let revision = state.scoped_generated_expected_counts.ordered_revision();
        if self.retained_draining
            || self.retained_ordered_events.is_empty()
            || self.last_retained_release_revision == revision
        {
            return Ok(());
        }
        self.retained_draining = true;
        let result = (|| {
            let mut cursor = 0;
            while cursor < self.retained_ordered_events.len() {
                let event = &self.retained_ordered_events[cursor];
                if event.dependencies.iter().any(|key| {
                    state
                        .scoped_generated_expected_counts
                        .ordered_wait_pending(key)
                }) || event.waits.iter().any(|wait| {
                    state
                        .scoped_generated_expected_counts
                        .receipt(&wait.scope, &wait.template)
                        == ScopedCountReceipt::Pending
                }) {
                    cursor += 1;
                    continue;
                }
                let mut event = self.retained_ordered_events.remove(cursor);
                state
                    .scoped_generated_expected_counts
                    .remove_ordered_waits(&event.key);
                for (binding, key) in &event.binding_receipts {
                    let value = self.retained_binding_values.get(key).cloned().unwrap_or(
                        ScalarEvaluation::Error {
                            r#type: ScalarType::Number,
                            issue_code: "evaluation-binding-unavailable".into(),
                            binding_id: Some(binding.clone()),
                            context: None,
                        },
                    );
                    event.context.environment.declare_local(binding, value)?;
                }
                for (owner, runtime) in &event.control_receipts {
                    event.context.settle_control(
                        owner,
                        self.retained_control_values.get(runtime).cloned().flatten(),
                    )?;
                }
                let proof = event.journal_token.as_ref().and_then(|token| {
                    state
                        .scoped_generated_expected_counts
                        .terminal_receipt(&token.scope, &token.target_template)
                });
                let additional = event
                    .journal_token
                    .as_ref()
                    .map(|token| {
                        token
                            .additional_waits
                            .iter()
                            .filter_map(|wait| {
                                state
                                    .scoped_generated_expected_counts
                                    .terminal_receipt(&wait.scope, &wait.target_template)
                            })
                            .collect::<Vec<_>>()
                    })
                    .unwrap_or_default();
                let journal_active = event
                    .journal_token
                    .as_ref()
                    .zip(proof.as_ref())
                    .is_some_and(|(token, proof)| {
                        state.schedule_journal.as_mut().is_some_and(|journal| {
                            journal.begin_retained_event(token, proof, &additional)
                        })
                    });
                let saved_ids = std::mem::replace(
                    &mut self.active_frame_geometry_ids,
                    event.geometry_ids.clone(),
                );
                let saved_controls = std::mem::take(&mut self.conditional_results);
                let saved_loop = std::mem::replace(
                    &mut self.loop_conditional_results,
                    vec![event.context.controls],
                );
                let saved_collections = std::mem::replace(
                    &mut self.collection_carry_snapshots,
                    event.context.collection_snapshots,
                );
                let saved_binders =
                    std::mem::replace(&mut state.geometry_value_binders, event.geometry_binders);
                let saved_none = std::mem::replace(
                    &mut state.explicit_none_geometry_binders,
                    event.none_binders,
                );
                let saved_records = std::mem::replace(
                    &mut self.active_whole_record_iteration_aliases,
                    event.record_aliases,
                );
                let mut saved_geometry_carries = HashMap::new();
                for (id, value) in event.geometry_carries {
                    let previous = if let Some(value) = value {
                        state.computed_geometry_values.insert(id.clone(), value)
                    } else {
                        state.computed_geometry_values.remove(&id)
                    };
                    saved_geometry_carries.insert(id, previous);
                }
                let mut saved_geometry_collections = HashMap::new();
                for (id, value) in event.geometry_collections {
                    let previous = if let Some(value) = value {
                        state.geometry_collection_nodes.insert(id.clone(), value)
                    } else {
                        state.geometry_collection_nodes.remove(&id)
                    };
                    saved_geometry_collections.insert(id, previous);
                }
                self.retained_context_active = true;
                let outcome = match event.payload {
                    RetainedOrderedPayload::Version { index, sequence } => self
                        .execute_for_group_version(
                            index,
                            &mut event.context.environment,
                            state,
                            sequence,
                        )
                        .map(|_| {
                            let binding = &self.program.versions[index].binding_id;
                            let value = event
                                .context
                                .environment
                                .read(binding)
                                .map(scalar_evaluation_for_loop_read);
                            let completed = !matches!(value, Some(ScalarEvaluation::Error { .. }));
                            if let Some(value) = value {
                                self.retained_binding_values
                                    .insert(event.key.clone(), value);
                            }
                            completed
                        }),
                    RetainedOrderedPayload::Element(cell) => {
                        let id = crate::evaluation::types::element_id(&cell.generated)
                            .unwrap_or_default();
                        let template = cell.template_id.clone();
                        let error_start = state.errors.len();
                        run_element(self,&mut event.context.environment,cell,&event.geometry_ids,state).map(|_|{
                            let control=self.program.conditional_owners_by_element_id.get(&template).and_then(|owner|self.conditional_result(owner)).cloned();
                            if let Some(result)=control.as_ref(){self.retained_control_values.insert(id.clone(),result.clone());}
                            let inactive=state.group_states.get(&id).is_some_and(|group|group.disabled_by_group_id.is_some());
                            let completed=state.errors.len()==error_start&&(state.computed_geometry.contains_key(&id)||control.is_some_and(|value|value.is_some())||inactive);
                            if journal_active{
                                if let Some(journal)=state.schedule_journal.as_mut(){
                                    if inactive{journal.generated_element_outcome(&id,&template,crate::evaluation::schedule_journal::GeneratedElementOutcome::Inactive,None);}
                                    else if state.errors.len()>error_start{journal.generated_element_outcome_if_unobserved(&id,&template,crate::evaluation::schedule_journal::GeneratedElementOutcome::Failed,None);}
                                }
                            }
                            completed
                        })
                    }
                };
                for (id, value) in saved_geometry_carries {
                    if let Some(value) = value {
                        state.computed_geometry_values.insert(id, value);
                    } else {
                        state.computed_geometry_values.remove(&id);
                    }
                }
                for (id, value) in saved_geometry_collections {
                    if let Some(value) = value {
                        state.geometry_collection_nodes.insert(id, value);
                    } else {
                        state.geometry_collection_nodes.remove(&id);
                    }
                }
                state.geometry_value_binders = saved_binders;
                state.explicit_none_geometry_binders = saved_none;
                self.active_whole_record_iteration_aliases = saved_records;
                self.retained_context_active = false;
                self.active_frame_geometry_ids = saved_ids;
                self.conditional_results = saved_controls;
                self.loop_conditional_results = saved_loop;
                self.collection_carry_snapshots = saved_collections;
                let completed = outcome?;
                if journal_active {
                    if let Some(journal) = state.schedule_journal.as_mut() {
                        journal
                            .end_retained_event(event.journal_token.as_ref().unwrap(), completed);
                    }
                }
                cursor = 0;
            }
            Ok(())
        })();
        self.retained_draining = false;
        self.last_retained_release_revision =
            state.scoped_generated_expected_counts.ordered_revision();
        result
    }

    pub(crate) fn for_group_binding_resolver<'resolver, 'environment>(
        &'resolver self,
        environment: &'environment ForGroupExecutionEnvironment<ScalarEvaluation>,
    ) -> ForGroupExecutionBindingResolver<'resolver, 'resolver, 'environment> {
        ForGroupExecutionBindingResolver {
            resolver: self,
            environment,
        }
    }
    pub(crate) fn has_for_group_owner(&self, element_id: &str) -> bool {
        self.program
            .for_group_owners_by_element_id
            .contains_key(element_id)
    }

    pub(crate) fn for_group_exit_source_order(&self, element_id: &str) -> Option<usize> {
        self.program
            .for_group_owners_by_element_id
            .get(element_id)
            .map(|owner| owner.exit_source_order)
    }

    pub(crate) fn for_group_iteration_binding_id(&self, element_id: &str) -> Option<&str> {
        self.program
            .for_group_owners_by_element_id
            .get(element_id)
            .map(|owner| owner.iteration_binding_id.as_str())
    }

    pub(crate) fn for_group_owner_statement_id(&self, element_id: &str) -> Option<&str> {
        self.program
            .for_group_owners_by_element_id
            .get(element_id)
            .map(|owner| owner.owner_statement_id.as_str())
    }

    pub(crate) fn begin_for_group_environment(
        &self,
    ) -> ForGroupExecutionEnvironment<ScalarEvaluation> {
        ForGroupExecutionEnvironment::new(self.current.clone())
    }

    pub(crate) fn commit_for_group_environment(
        &mut self,
        environment: &ForGroupExecutionEnvironment<ScalarEvaluation>,
    ) {
        self.current = environment.final_values();
    }

    fn immutable_carries_for(
        &self,
        owner_statement_id: &str,
    ) -> &[super::super::mutation_payload::ValidatedImmutableForGroupCarry] {
        self.program
            .immutable_for_groups
            .get(owner_statement_id)
            .map_or(&[], |plan| {
                debug_assert_eq!(plan.owner_statement_id, owner_statement_id);
                plan.carries.as_slice()
            })
    }

    fn geometry_collection_source_node(
        &self,
        source: &ValidatedImmutableGeometryCollectionSource,
        nodes: &HashMap<String, std::sync::Arc<GeometryInputCollectionNode>>,
        runtime_generation: Option<usize>,
        state: &EvaluationState,
        resolver: &dyn ScalarDocumentBindingResolver,
    ) -> Option<GeometryInputCollectionNode> {
        let mut seen = HashSet::new();
        let node = match source {
            ValidatedImmutableGeometryCollectionSource::Value(value_id) => {
                state.actual_reads.read("binding", value_id);
                seen.insert(value_id.clone());
                nodes.get(value_id)?.as_ref()
            }
            ValidatedImmutableGeometryCollectionSource::Node(node) => node.as_ref(),
        };
        capture_geometry_collection_node(
            node,
            nodes,
            runtime_generation,
            &mut seen,
            state,
            resolver,
        )
    }

    fn install_geometry_carry(
        &self,
        state: &mut EvaluationState,
        carry: &ValidatedImmutableGeometryCarry,
        value: &super::super::geometry_builtin_runtime::GeometryBuiltinRuntimeTarget,
    ) {
        let geometry_type = match &carry.initializer {
            ValidatedImmutableGeometryCarryTargetPlan::Target(target) => &target.geometry_type,
            _ => &carry.declared_type,
        };
        self.install_geometry_carry_value(state, &carry.binding_id, geometry_type, value);
    }

    fn install_geometry_carry_value(
        &self,
        state: &mut EvaluationState,
        binding_id: &str,
        geometry_type: &super::super::types::GeometryInterfaceType,
        value: &super::super::geometry_builtin_runtime::GeometryBuiltinRuntimeTarget,
    ) {
        let occurrence = GeometryValueOccurrence {
            source_statement_id: binding_id.to_owned(),
            instance_path: Vec::new(),
            mapped_member_index: None,
            runtime_generation: None,
        };
        state.actual_reads.geometry_slot(&occurrence);
        state.computed_geometry_values.insert(
            occurrence.clone(),
            geometry_builtin_runtime_target_value(value),
        );
        state.geometry_value_binders.insert(
            binding_id.to_owned(),
            GeometryInputTarget::GeometryValue {
                occurrence,
                geometry_type: geometry_type_name(geometry_type),
                point_key: None,
                stage_path: None,
            },
        );
    }

    fn remove_geometry_carry_value(&self, state: &mut EvaluationState, binding_id: &str) {
        state.geometry_value_binders.remove(binding_id);
        state
            .computed_geometry_values
            .remove(&GeometryValueOccurrence {
                source_statement_id: binding_id.to_owned(),
                instance_path: Vec::new(),
                mapped_member_index: None,
                runtime_generation: None,
            });
    }

    fn select_geometry_carry_target<'target>(
        &self,
        plan: &'target ValidatedImmutableGeometryCarryTargetPlan,
        resolver: &dyn ScalarDocumentBindingResolver,
        state: &EvaluationState,
        source_order: usize,
    ) -> Result<
        &'target ValidatedImmutableGeometryCarryTargetPlan,
        super::super::geometry_builtin_runtime::GeometryBuiltinRuntimeError,
    > {
        match plan {
            ValidatedImmutableGeometryCarryTargetPlan::Target(_)
            | ValidatedImmutableGeometryCarryTargetPlan::CollectionIndex(_)
            | ValidatedImmutableGeometryCarryTargetPlan::Construction { .. } => Ok(plan),
            ValidatedImmutableGeometryCarryTargetPlan::If {
                condition,
                then_target,
                else_target,
            } => {
                let evaluation = evaluate_document_typed_expression(
                    condition,
                    resolver,
                    state,
                    Some(source_order as f64),
                );
                match evaluation {
                    ScalarEvaluation::Ok {
                        value: super::super::types::ScalarValue::Boolean(value),
                        ..
                    } => self.select_geometry_carry_target(
                        if value { then_target } else { else_target },
                        resolver,
                        state,
                        source_order,
                    ),
                    ScalarEvaluation::Ok { .. } => Err(super::super::geometry_builtin_runtime::GeometryBuiltinRuntimeError::InvalidArgument),
                    ScalarEvaluation::Error { issue_code, .. } => Err(super::super::geometry_builtin_runtime::GeometryBuiltinRuntimeError::EvaluationIssue(issue_code)),
                }
            }
            ValidatedImmutableGeometryCarryTargetPlan::Match { scrutinee, arms } => {
                let evaluation = evaluate_document_typed_expression(
                    scrutinee,
                    resolver,
                    state,
                    Some(source_order as f64),
                );
                let label = match evaluation {
                    ScalarEvaluation::Ok {
                        value: super::super::types::ScalarValue::Choice { value, .. },
                        ..
                    } => value,
                    ScalarEvaluation::Ok {
                        value: super::super::types::ScalarValue::None,
                        ..
                    } => "none".to_owned(),
                    ScalarEvaluation::Ok { .. } => "some".to_owned(),
                    ScalarEvaluation::Error { issue_code, .. } => return Err(
                        super::super::geometry_builtin_runtime::GeometryBuiltinRuntimeError::EvaluationIssue(issue_code),
                    ),
                };
                let (_, selected) = arms.iter().find(|(arm_label, _)| *arm_label == label)
                    .ok_or(super::super::geometry_builtin_runtime::GeometryBuiltinRuntimeError::InvalidArgument)?;
                self.select_geometry_carry_target(selected, resolver, state, source_order)
            }
        }
    }

    fn seed_for_group_carries(
        &mut self,
        environment: &mut ForGroupExecutionEnvironment<ScalarEvaluation>,
        state: &mut EvaluationState,
        context: CarrySeedContext<'_>,
    ) -> Result<(), ForGroupExecutionError> {
        let CarrySeedContext {
            owner_statement_id,
            runtime_owner_id,
            source_order,
            module_demand,
            ancestor_occurrence_path,
        } = context;
        let mut seed_receipt = state.schedule_journal.is_some().then(Vec::new);
        let mut seeds = Vec::new();
        for carry in self.immutable_carries_for(owner_statement_id) {
            let mut selected = state
                .generated_occurrence_input_inspection
                .as_ref()
                .and_then(|request| {
                    request.carry_scope(
                        owner_statement_id,
                        &carry.binding_id,
                        crate::evaluation::generated_occurrence_input_inspection::CarryPhase::Seed,
                        &carry.initializer,
                        &environment.selected_frame_contexts(),
                        ancestor_occurrence_path,
                    )
                });
            if !self.module_binding_is_demanded(&carry.binding_id)
                || module_demand.is_some_and(|demand| {
                    !demand.allows_carry_seed(runtime_owner_id, &carry.binding_id)
                })
            {
                environment.seed(
                    &carry.binding_id,
                    ScalarEvaluation::Error {
                        r#type: carry.declared_type.clone(),
                        issue_code: "evaluation-binding-unavailable".to_owned(),
                        binding_id: Some(carry.binding_id.clone()),
                        context: None,
                    },
                )?;
                continue;
            }
            let _scope = state.actual_reads.carry(&carry.binding_id, &mut seeds);
            let initial = self.evaluate_for_group(
                &carry.initializer,
                &carry.declared_type,
                &carry.binding_id,
                source_order,
                environment,
                state,
            );
            if let Some(values) = seed_receipt.as_mut() {
                values.push(json!({"bindingId":carry.binding_id,"evaluation":scalar_evaluation_json(&initial)}));
            }
            let success = !matches!(initial, ScalarEvaluation::Error { .. });
            let inspection = state.local_loop_inspection.as_mut().filter(|request| {
                request.wants_carry_observation(
                    owner_statement_id,
                    &carry.binding_id,
                    ScalarCarryInspectionPhase::Seed,
                )
            });
            let observed = inspection.as_ref().map(|_| initial.clone());
            environment.seed(&carry.binding_id, initial)?;
            if let Some(request) = inspection {
                let committed = match environment.read(&carry.binding_id) {
                    Some(LoopRead::Slot(value)) if Some(&value) == observed.as_ref() => Some(value),
                    _ => None,
                };
                request.observe_carry_commit(committed);
            }
            if success {
                if let Some(scope) = selected.as_mut() {
                    scope.commit();
                }
            }
        }
        if let (Some(journal), Some(values)) = (state.schedule_journal.as_mut(), seed_receipt) {
            journal.scalar_carry(true, owner_statement_id, values);
        }
        let plan = self.program.immutable_for_groups.get(owner_statement_id);
        if let Some(plan) = plan {
            let observing = state.schedule_journal.is_some();
            let mut collection_receipt = Vec::new();
            let mut geometry_receipt = Vec::new();
            let mut geometry_collection_receipt = Vec::new();
            for carry in &plan.collection_carries {
                if module_demand.is_some_and(|demand| {
                    !demand.allows_carry_seed(runtime_owner_id, &carry.binding_id)
                }) {
                    self.collection_carry_snapshots
                        .remove(&carry.collection_value_id);
                    continue;
                }
                if observing {
                    collection_receipt.push(json!({"bindingId":carry.binding_id,"valueId":carry.collection_value_id,
                        "selectedValueId":carry.initializer_value_id,"localBindings":[],"status":"value"}));
                }
                let _scope = state
                    .actual_reads
                    .carry(&carry.collection_value_id, &mut seeds);
                state
                    .actual_reads
                    .read("binding", &carry.initializer_value_id);
                self.collection_carry_snapshots.insert(
                    carry.collection_value_id.clone(),
                    CollectionCarrySnapshot {
                        value_id: carry.initializer_value_id.clone(),
                        local_bindings: HashMap::new(),
                        collection_carry_snapshots: None,
                        error: None,
                    },
                );
            }
            let resolver = self.for_group_binding_resolver(environment);
            if !plan.geometry_carries.is_empty() || !plan.geometry_collection_carries.is_empty() {
                state.actual_reads.geometry_carry_owner(runtime_owner_id);
            }
            for carry in &plan.geometry_carries {
                if !self.module_binding_is_demanded(&carry.binding_id)
                    || module_demand.is_some_and(|demand| {
                        !demand.allows_carry_seed(runtime_owner_id, &carry.binding_id)
                    })
                {
                    self.remove_geometry_carry_value(state, &carry.binding_id);
                    continue;
                }
                let _scope = state.actual_reads.carry(&carry.binding_id, &mut seeds);
                let mut target = None;
                let resolved = match &carry.initializer {
                    ValidatedImmutableGeometryCarryTargetPlan::Target(initializer) =>
                        resolve_for_group_geometry_carry_target_with_receipt(
                            state, &resolver, f64::INFINITY, initializer, &mut target,
                        ),
                    ValidatedImmutableGeometryCarryTargetPlan::CollectionIndex(initializer) =>
                        resolve_point_collection_carry(state, &resolver, source_order as f64, initializer, &mut target),
                    _ => Err(super::super::geometry_builtin_runtime::GeometryBuiltinRuntimeError::InvalidArgument),
                };
                if observing {
                    geometry_receipt.push(json!({"bindingId":carry.binding_id,"target":target,
                        "status":if resolved.is_ok(){"value"}else{"unavailable"}}));
                }
                if let Ok(value) = resolved {
                    self.install_geometry_carry(state, carry, &value);
                } else {
                    self.remove_geometry_carry_value(state, &carry.binding_id);
                }
            }
            for carry in &plan.geometry_collection_carries {
                if module_demand.is_some_and(|demand| {
                    !demand.allows_carry_seed(runtime_owner_id, &carry.binding_id)
                }) {
                    state
                        .geometry_collection_nodes
                        .remove(&carry.collection_value_id);
                    continue;
                }
                let _scope = state
                    .actual_reads
                    .carry(&carry.collection_value_id, &mut seeds);
                let captured = self.geometry_collection_source_node(
                    &carry.initializer,
                    &state.geometry_collection_nodes,
                    None,
                    state,
                    &resolver,
                );
                if observing {
                    geometry_collection_receipt.push(json!({"bindingId":carry.binding_id,"valueId":carry.collection_value_id,
                        "node":captured.as_ref().map(crate::evaluation::schedule_journal::geometry_collection_receipt),
                        "status":if captured.is_some(){"value"}else{"unavailable"}}));
                }
                if let Some(node) = captured {
                    state
                        .geometry_collection_nodes
                        .insert(carry.collection_value_id.clone(), std::sync::Arc::new(node));
                } else {
                    state
                        .geometry_collection_nodes
                        .remove(&carry.collection_value_id);
                }
            }
            if let Some(journal) = state.schedule_journal.as_mut() {
                journal.typed_carry(owner_statement_id, "seed", "collection", collection_receipt);
                journal.typed_carry(owner_statement_id, "seed", "geometry", geometry_receipt);
                journal.typed_carry(
                    owner_statement_id,
                    "seed",
                    "geometryCollection",
                    geometry_collection_receipt,
                );
            }
        }
        state.actual_reads.commit_carries(seeds);
        Ok(())
    }

    fn commit_for_group_carries<const OBSERVE_GRAPH_CARRY: bool>(
        &mut self,
        context: CarryCommitContext<'_>,
        environment: &mut ForGroupExecutionEnvironment<ScalarEvaluation>,
        state: &mut EvaluationState,
    ) -> Result<(), ForGroupExecutionError> {
        let CarryCommitContext {
            owner_statement_id,
            owner_element_id,
            graph_carry,
            current_occurrence,
            ancestor_geometry_ids,
            ancestor_occurrence_path,
            module_demand,
            ordinal,
        } = context;
        let runtime_owner_id = current_occurrence
            .map(|(group, _, _)| group)
            .unwrap_or(owner_element_id);
        // Re-entering an inner owner must not reuse its previous captured ID.
        // Existing Node snapshots retain their identity during capture.
        let geometry_generation = self
            .program
            .immutable_for_groups
            .get(owner_statement_id)
            .filter(|plan| !plan.geometry_collection_carries.is_empty())
            .map(|_| {
                let next = self
                    .geometry_collection_generation_by_owner
                    .entry(owner_statement_id.to_owned())
                    .or_default();
                let generation = *next;
                *next += 1;
                generation
            });
        let carries = self.immutable_carries_for(owner_statement_id);
        let mut commits = Vec::new();
        let mut next_values = Vec::with_capacity(carries.len());
        let current_path = state
            .generated_occurrence_input_inspection
            .as_ref()
            .map(|_| {
                let mut path = ancestor_occurrence_path.to_vec();
                path.push(ForGroupGeneratedOccurrenceStep {
                    template_for_group_id: owner_element_id.to_owned(),
                    iteration_index: ordinal,
                });
                path
            });
        for carry in carries {
            let mut selected = state
                .generated_occurrence_input_inspection
                .as_ref()
                .and_then(|request| {
                    request.carry_scope(
                        owner_statement_id,
                        &carry.binding_id,
                        crate::evaluation::generated_occurrence_input_inspection::CarryPhase::Next,
                        &carry.next_expression,
                        &environment.selected_frame_contexts(),
                        current_path.as_deref().unwrap_or_default(),
                    )
                });
            if !self.module_binding_is_demanded(&carry.binding_id)
                || module_demand.is_some_and(|demand| {
                    !demand.allows_carry_next(runtime_owner_id, ordinal, &carry.binding_id)
                })
            {
                continue;
            }
            let _scope = state.actual_reads.carry(&carry.binding_id, &mut commits);
            let next = self.evaluate_for_group(
                &carry.next_expression,
                &carry.declared_type,
                &carry.next_binding_id,
                carry.next_source_order,
                environment,
                state,
            );
            if let Some(scope) = selected.as_mut() {
                scope.detach_scope();
            }
            next_values.push((carry.binding_id.clone(), next, selected));
        }
        let iteration_bindings = environment
            .visible_bindings()
            .into_iter()
            .map(|(binding_id, value)| (binding_id, scalar_evaluation_for_loop_read(value)))
            .collect::<HashMap<_, _>>();
        let commit_receipt = state.schedule_journal.is_some().then(|| {
            next_values.iter().map(|(binding_id,value,_)|
            json!({"bindingId":binding_id,"evaluation":scalar_evaluation_json(value)})).collect()
        });
        for (binding_id, value, mut selected) in next_values {
            let success = !matches!(value, ScalarEvaluation::Error { .. });
            let inspection = state.local_loop_inspection.as_mut().filter(|request| {
                request.wants_carry_observation(
                    owner_statement_id,
                    &binding_id,
                    ScalarCarryInspectionPhase::Next,
                )
            });
            let observed = inspection.as_ref().map(|_| value.clone());
            environment.commit(&binding_id, value)?;
            if let Some(request) = inspection {
                let committed = match environment.read(&binding_id) {
                    Some(LoopRead::Slot(value)) if Some(&value) == observed.as_ref() => Some(value),
                    _ => None,
                };
                request.observe_carry_commit(committed);
            }
            if success {
                if let Some(scope) = selected.as_mut() {
                    scope.commit();
                }
            }
        }
        if let (Some(journal), Some(values)) = (state.schedule_journal.as_mut(), commit_receipt) {
            journal.scalar_carry(false, owner_statement_id, values);
        }
        let Some(plan) = self.program.immutable_for_groups.get(owner_statement_id) else {
            return Ok(());
        };
        let collection_snapshot = std::sync::Arc::new(self.collection_carry_snapshots.clone());
        let collection_next_values = {
            let resolver = self.for_group_binding_resolver(environment);
            plan.collection_carries
                .iter()
                .filter(|carry| {
                    module_demand.map_or(true, |demand| {
                        demand.allows_carry_next(runtime_owner_id, ordinal, &carry.binding_id)
                    })
                })
                .map(|carry| {
                    let _scope = state
                        .actual_reads
                        .carry(&carry.collection_value_id, &mut commits);
                    let snapshot = resolve_collection_carry_snapshot_with_context(
                        &carry.next_value_id,
                        collection_snapshot.as_ref(),
                        collection_snapshot.clone(),
                        &self.program.collection_values,
                        &iteration_bindings,
                        |id| state.actual_reads.forward_collection(id),
                        |expression, source_order, local_bindings| {
                            let resolver = ForGroupExecutionBindingResolverWithLocals {
                                resolver: &resolver,
                                local_bindings,
                            };
                            evaluate_document_typed_expression(
                                expression,
                                &resolver,
                                state,
                                Some(source_order),
                            )
                        },
                    );
                    if let Some(value) = &snapshot {
                        state
                            .actual_reads
                            .capture_bindings(value.local_bindings.keys());
                    }
                    (carry.collection_value_id.clone(), snapshot)
                })
                .collect::<Vec<_>>()
        };
        if let Some(journal) = state.schedule_journal.as_mut() {
            let values = collection_next_values.iter().zip(&plan.collection_carries).map(|((id,next),carry)| {
                let mut local_bindings = next.as_ref().map(|snapshot|snapshot.local_bindings.iter()
                    .map(|(id,value)|json!({"bindingId":id,"evaluation":scalar_evaluation_json(value)})).collect::<Vec<_>>()).unwrap_or_default();
                local_bindings.sort_by(|left,right|left["bindingId"].as_str().cmp(&right["bindingId"].as_str()));
                json!({"bindingId":carry.binding_id,"valueId":id,"selectedValueId":next.as_ref().map(|snapshot|&snapshot.value_id),
                    "localBindings":local_bindings,"status":if next.as_ref().is_some_and(|snapshot|snapshot.error.is_none()){"value"}else{"unavailable"}})
            }).collect();
            journal.typed_carry(owner_statement_id, "commit", "collection", values);
        }
        for (value_id, next) in collection_next_values {
            if let Some(next) = next {
                self.collection_carry_snapshots.insert(value_id, next);
            } else {
                self.collection_carry_snapshots.remove(&value_id);
            }
        }

        let resolver = self.for_group_binding_resolver(environment);
        let snapshot_resolver = ForGroupExecutionBindingResolverWithLocals {
            resolver: &resolver,
            local_bindings: &iteration_bindings,
        };
        let mut current_geometry_ids = ancestor_geometry_ids.clone();
        if let Some((group, ordinal, owned)) = current_occurrence {
            for template in owned {
                current_geometry_ids.insert(
                    template.clone(),
                    crate::evaluation::for_group::generated_for_element_id(
                        group, template, ordinal,
                    ),
                );
            }
        }
        // Replayed sparse iterations must resolve a local unindexed target to
        // this frame, not the most recently appended later row. Reuse the
        // existing exact iteration resolver for geometry value expressions.
        let snapshot_resolver=crate::evaluation::for_group::IterationScalarBindingResolver::from_exact_iteration_bindings(&snapshot_resolver,&[],&[],&[])
            .with_geometry_element_ids(Some(&current_geometry_ids));
        let iteration_binding_id = self
            .program
            .for_group_owners_by_element_id
            .values()
            .find(|owner| owner.owner_statement_id == owner_statement_id)
            .map(|owner| owner.iteration_binding_id.clone());
        // Only selected generated retirement sets this receipt; the
        // ordinary next-value collection retains its original shape.
        let mut remaining_generated_probes = if OBSERVE_GRAPH_CARRY {
            self.graph_carry_inspection
                .as_ref()
                .map(|proof| proof.remaining_generated_probes)
        } else {
            None
        };
        let mut selected_generated_occurrence = false;
        let geometry_next_values = plan
            .geometry_carries
            .iter().filter(|carry|self.module_binding_is_demanded(&carry.binding_id)&&module_demand.map_or(true,|demand|demand.allows_carry_next(runtime_owner_id,ordinal,&carry.binding_id)))
            .map(|carry| {
                let _scope = state.actual_reads.carry(&carry.binding_id,&mut commits);
                let selected_plan = self.select_geometry_carry_target(
                    &carry.next,
                    &snapshot_resolver,
                    state,
                    carry.next_source_order,
                );
                if let Ok(ValidatedImmutableGeometryCarryTargetPlan::CollectionIndex(target)) = selected_plan {
                    let mut observed_target = None;
                    let resolved=resolve_point_collection_carry(state,&snapshot_resolver,carry.next_source_order as f64,target,&mut observed_target);
                    return (carry,None,resolved,observed_target);
                }
                let selected_target = match selected_plan {
                    Ok(ValidatedImmutableGeometryCarryTargetPlan::Target(target)) => Some(target.clone()),
                    Ok(ValidatedImmutableGeometryCarryTargetPlan::Construction {
                        source_statement_id,
                        source_statement_index,
                        occurrence,
                        geometry_type,
                        construction,
                    }) => {
                        state.actual_reads.carry_geometry(occurrence);
                        state.computed_geometry_values.remove(occurrence);
                        state.geometry_value_errors.retain(|error| &error.occurrence != occurrence);
                        evaluate_geometry_value_program_parts(
                            source_statement_id,
                            match geometry_type {
                                super::super::types::GeometryInterfaceType::Point => "point",
                                super::super::types::GeometryInterfaceType::Line => "line",
                                super::super::types::GeometryInterfaceType::Path => "path",
                            },
                            occurrence,
                            carry.next_source_order as f64,
                            construction,
                            &snapshot_resolver,
                            state,
                        );
                        Some(super::super::types::ScalarExpressionResolvedGeometryTarget {
                            statement_id: source_statement_id.clone(),
                            statement_index: *source_statement_index as f64,
                            geometry_type: *geometry_type,
                            point_key: None,
                            stage_path: None,
                            geometry_value_occurrence: Some(occurrence.clone()),
                            geometry_value_binder_id: None,
                            for_group_template_element_id: None,
                            for_group_target_source_order: None,
                            for_group_index: None,
                            loop_member: None,
                        })
                    }
                    Ok(_) => None,
                    Err(_) => None,
                };
                let mut observed_target = None;
                let resolved = match selected_target.as_ref() {
                    Some(target) => {
                        if let Some(occurrence) = target.geometry_value_occurrence.as_ref() {
                            if let Some(source) = state.lazy_geometry_value_programs.get(occurrence) {
                                if let Ok(entries) = crate::evaluation::geometry_value_runtime::decode_geometry_value_program(Some(
                                    &Value::Array(vec![source.clone()]),
                                )) {
                                    state.computed_geometry_values.remove(occurrence);
                                    crate::evaluation::geometry_value_runtime::evaluate_geometry_value_entry(
                                        &entries[0], &snapshot_resolver, state,
                                    );
                                }
                            }
                        }
                        // A body-local drawable denotes the current iteration's row.
                        // Explicit occurrence targets must retain their index and use
                        // the canonical indexed resolver below instead.
                        let template_element_id = (target.for_group_template_element_id.is_none()
                            && state
                                .for_group_generated_rows
                                .iter()
                                .any(|row| row.template_element_id == target.statement_id))
                        .then_some(target.statement_id.as_str());
                        // An unindexed occurrence proven to be owned by this loop
                        // denotes this iteration. Use the same ID construction as
                        // expansion so a missing row cannot borrow a prior one.
                        let current_id = current_occurrence
                            .filter(|_| matches!(carry.next, ValidatedImmutableGeometryCarryTargetPlan::Target(_)))
                            .and_then(|(runtime_group, index, owned)| {
                                let template = target.for_group_template_element_id.as_ref()?;
                                (target.for_group_index.is_none() && owned.contains(template)).then(|| {
                                    crate::evaluation::for_group::generated_for_element_id(runtime_group, template, index)
                                })
                            });
                        let resolved = if let Some(current_id) = current_id {
                            if OBSERVE_GRAPH_CARRY {
                                if let (Some((binding, expected, Some(template))), Some((loop_id, ordinal, _)), Some(remaining)) =
                                    (graph_carry, current_occurrence, remaining_generated_probes.as_mut())
                                {
                                    // Only this exact generated read can provide
                                    // evidence. Charge each probe to one selected
                                    // request budget, never to the ordinary path.
                                    if *remaining > 0 && binding == carry.binding_id
                                        && expected == target.statement_id
                                        && target.for_group_template_element_id.as_deref() == Some(template)
                                        && state.computed_geometry.contains_key(&current_id)
                                    {
                                        *remaining -= 1;
                                        for row in state.for_group_generated_rows.iter().rev() {
                                            if *remaining == 0 {
                                                break;
                                            }
                                            *remaining -= 1;
                                            if row.generated_element_id != current_id {
                                                continue;
                                            }
                                            selected_generated_occurrence = row.template_element_id == template &&
                                                row.for_group_id == loop_id && row.iteration_index == ordinal &&
                                                row.occurrence_path.len() == 1 &&
                                                row.occurrence_path[0].template_for_group_id == owner_element_id &&
                                                row.occurrence_path[0].iteration_index == ordinal;
                                            break;
                                        }
                                    }
                                }
                            }
                            let mut runtime_target = target.clone();
                            runtime_target.statement_id = current_id;
                            runtime_target.statement_index = -1.0;
                            runtime_target.for_group_template_element_id = None;
                            runtime_target.for_group_target_source_order = None;
                            if state.schedule_journal.is_some() {
                                observed_target = Some(crate::evaluation::schedule_journal::resolved_geometry_target_receipt(&runtime_target,state));
                            }
                            resolve_geometry_carry_target(state, f64::INFINITY, &runtime_target)
                        } else if let Some(template_element_id) = template_element_id {
                            let exact = current_geometry_ids.get(template_element_id).cloned();
                            if let Some(id) = exact {
                                let mut runtime_target = target.clone();
                                runtime_target.statement_id = id;
                                runtime_target.statement_index = -1.0;
                                runtime_target.for_group_template_element_id = None;
                                runtime_target.for_group_target_source_order = None;
                                runtime_target.for_group_index = None;
                                if state.schedule_journal.is_some() {
                                observed_target = Some(crate::evaluation::schedule_journal::resolved_geometry_target_receipt(&runtime_target,state));
                            }
                            resolve_geometry_carry_target(state, f64::INFINITY, &runtime_target)
                            } else {
                                Err(super::super::geometry_builtin_runtime::GeometryBuiltinRuntimeError::CollectionIndexUnavailable)
                            }
                        } else {
                            resolve_for_group_geometry_carry_target_with_receipt(
                                state,&snapshot_resolver,f64::INFINITY,target,&mut observed_target,
                            )
                        };
                        resolved
                    }
                    None => Err(super::super::geometry_builtin_runtime::GeometryBuiltinRuntimeError::InvalidArgument),
                };
                (carry, selected_target, resolved, observed_target)
            })
            .collect::<Vec<_>>();
        if let Some(journal) = state.schedule_journal.as_mut() {
            let values = geometry_next_values.iter().map(|(carry,_,resolved,target)|
                json!({"bindingId":carry.binding_id,"target":target,"status":if resolved.is_ok(){"value"}else{"unavailable"}})).collect();
            journal.typed_carry(owner_statement_id, "commit", "geometry", values);
        }
        let mut selected_next = None;
        for (carry, selected_target, resolved, _) in geometry_next_values {
            if OBSERVE_GRAPH_CARRY {
                if let Some((binding, next, generated)) = graph_carry {
                    if binding == carry.binding_id {
                        // Seed and next share a storage key; only this real next
                        // installation can attest to the selected value.
                        selected_next = Some(
                            resolved.is_ok()
                                && (if generated.is_some() {
                                    selected_generated_occurrence
                                } else {
                                    selected_target.as_ref().is_some_and(|target| {
                                        target.statement_id == next
                                            && target.for_group_template_element_id.is_none()
                                    })
                                }),
                        );
                    }
                }
            }
            match resolved {
                Ok(value) => {
                    self.install_geometry_carry_value(
                        state,
                        &carry.binding_id,
                        selected_target
                            .as_ref()
                            .map(|target| &target.geometry_type)
                            .unwrap_or(&carry.declared_type),
                        &value,
                    );
                }
                Err(_)
                    if iteration_binding_id
                        .as_deref()
                        .is_some_and(|iteration_binding_id| {
                            selected_target
                                .as_ref()
                                .and_then(|target| target.geometry_value_binder_id.as_deref())
                                == Some(iteration_binding_id)
                        }) =>
                {
                    // A failed collection iteration member consumes the next
                    // geometry carry as unavailable. Keep it from silently
                    // retaining the prior iteration's or initializer's value.
                    self.remove_geometry_carry_value(state, &carry.binding_id);
                }
                Err(_) => {
                    self.remove_geometry_carry_value(state, &carry.binding_id);
                    if let Some(index) = state.elements_by_id.get(owner_element_id).copied() {
                        let element = &state.elements[index];
                        let element_name = if crate::evaluation::types::element_type(element)
                            == Some("forGroup")
                        {
                            "forブロック".to_owned()
                        } else {
                            crate::evaluation::types::element_display_name(element)
                        };
                        let mut error = super::super::super::errors::geometry_error(
                            element,
                            format!("{} の carry next geometry を評価できません。", element_name),
                        );
                        error.element_name = element_name;
                        error.missing_dependency_id = carry.binding_id.clone();
                        error.missing_dependency_name = Some(carry.binding_id.clone().into());
                        state.errors.push(error);
                    }
                }
            }
        }
        let geometry_collection_snapshot = state.geometry_collection_nodes.clone();
        let geometry_collection_next_values = plan
            .geometry_collection_carries
            .iter()
            .filter(|carry| {
                module_demand.map_or(true, |demand| {
                    demand.allows_carry_next(runtime_owner_id, ordinal, &carry.binding_id)
                })
            })
            .map(|carry| {
                let _scope = state
                    .actual_reads
                    .carry(&carry.collection_value_id, &mut commits);
                (
                    carry,
                    self.geometry_collection_source_node(
                        &carry.next,
                        &geometry_collection_snapshot,
                        geometry_generation,
                        state,
                        &snapshot_resolver,
                    ),
                )
            })
            .collect::<Vec<_>>();
        if let Some(journal) = state.schedule_journal.as_mut() {
            let values = geometry_collection_next_values.iter().map(|(carry,node)|
                json!({"bindingId":carry.binding_id,"valueId":carry.collection_value_id,
                    "node":node.as_ref().map(crate::evaluation::schedule_journal::geometry_collection_receipt),
                    "status":if node.is_some(){"value"}else{"unavailable"}})).collect();
            journal.typed_carry(owner_statement_id, "commit", "geometryCollection", values);
        }
        for (carry, node) in geometry_collection_next_values {
            if let Some(node) = node {
                state
                    .geometry_collection_nodes
                    .insert(carry.collection_value_id.clone(), std::sync::Arc::new(node));
            } else if let Some(index) = state.elements_by_id.get(owner_element_id).copied() {
                let mut error = super::super::super::errors::geometry_error(
                    &state.elements[index],
                    format!(
                        "{} の carry next collection を評価できません。",
                        owner_element_id
                    ),
                );
                error.missing_dependency_id = carry.binding_id.clone();
                error.missing_dependency_name = Some(carry.binding_id.clone().into());
                state.errors.push(error);
            }
        }
        drop(snapshot_resolver);
        state.actual_reads.commit_carries(commits);
        if OBSERVE_GRAPH_CARRY {
            if let (Some(next), Some(witness)) =
                (selected_next, self.graph_carry_inspection.as_mut())
            {
                witness.next_committed = next;
                if let Some(remaining) = remaining_generated_probes {
                    witness.remaining_generated_probes = remaining;
                }
            }
        }
        Ok(())
    }

    pub(crate) fn consume_for_group_source_range(
        &mut self,
        owner_statement_id: &str,
        _exit_source_order: usize,
    ) {
        while self.next_version_index < self.program.versions.len() {
            let version = &self.program.versions[self.next_version_index];
            let belongs_to_owner = version
                .control
                .get("ownerChain")
                .and_then(Value::as_array)
                .is_some_and(|chain| {
                    chain.iter().any(|owner| {
                        owner.get("kind").and_then(Value::as_str) == Some("forGroup")
                            && owner.get("ownerStatementId").and_then(Value::as_str)
                                == Some(owner_statement_id)
                    })
                });
            // Source ranges can overlap independent Module execution positions.
            // Only this loop's compiler-owned declarations belong to its cursor.
            if !belongs_to_owner {
                break;
            }
            self.next_version_index += 1;
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn prepare_frame_input_dependencies(
        &mut self,
        graph: &ConditionalDependencyGraph,
        branch_selections: &HashMap<String, String>,
        loop_bindings: &HashMap<String, usize>,
        ordinary_frame: Option<&HashSet<String>>,
        module_demand: Option<&crate::evaluation::module_demand::ModuleDemandExecution>,
        ordinary_scope: bool,
        has_inputs: bool,
        executed: &mut HashSet<usize>,
        endpoint_id: String,
        source_order: usize,
        environment: &mut ForGroupExecutionEnvironment<ScalarEvaluation>,
        state: &mut EvaluationState,
    ) -> Result<(), ForGroupExecutionError> {
        if loop_bindings.is_empty() {
            return Ok(());
        }
        // Resolve guards against this iteration, then release only the
        // canonical prerequisite closure. Sparse frames retain input-only release.
        enum Visit {
            Dependencies(String, usize),
            Enter(usize),
            Exit(usize),
        }
        let is_input = |id: &str| id.starts_with("binding:numeric-construction-input:");
        loop {
            let mut stack = vec![Visit::Dependencies(endpoint_id.clone(), source_order)];
            let mut visiting = HashSet::new();
            let mut ready = HashSet::new();
            let mut adjacency = HashMap::new();
            let mut blocked = HashSet::new();
            let mut ordered = Vec::new();
            let mut reaches_input = false;
            while let Some(step) = stack.pop() {
                match step {
                    Visit::Dependencies(endpoint, order) => {
                        let (bindings, pending) = graph.frame_direct_binding_dependencies(
                            &endpoint,
                            branch_selections,
                            has_inputs,
                            |expression, locals| {
                                self.evaluate_frame_expression(
                                    expression,
                                    order,
                                    environment,
                                    state,
                                    Some(locals),
                                    None,
                                )
                            },
                        );
                        stack.extend(
                            bindings
                                .iter()
                                .rev()
                                .filter_map(|id| loop_bindings.get(*id).copied().map(Visit::Enter)),
                        );
                        adjacency.insert(endpoint, (bindings, pending));
                    }
                    Visit::Enter(index) => {
                        let version = &self.program.versions[index];
                        if ordinary_frame.is_some_and(|frame| {
                            module_demand.is_some_and(|demand| {
                                demand.frame_binding_requires_demand(&version.binding_id)
                            }) && !frame.contains(&format!("binding:{}", version.binding_id))
                        }) {
                            continue;
                        }
                        // Do not release input slots across an unselected or
                        // not-yet-selected statement branch.
                        if !self.for_group_control_active(version) {
                            blocked.insert(version.binding_id.clone());
                            continue;
                        }
                        reaches_input |= is_input(&version.binding_id);
                        if ready.contains(&index)
                            || (executed.contains(&index) && is_input(&version.binding_id))
                        {
                            continue;
                        }
                        if !visiting.insert(index) {
                            return Ok(());
                        }
                        stack.push(Visit::Exit(index));
                        stack.push(Visit::Dependencies(
                            format!("binding:{}", version.binding_id),
                            version.source_order,
                        ));
                    }
                    Visit::Exit(index) => {
                        visiting.remove(&index);
                        ready.insert(index);
                        if executed.contains(&index) {
                            continue;
                        }
                        let binding_id = &self.program.versions[index].binding_id;
                        if adjacency.get(&format!("binding:{binding_id}")).is_some_and(
                            |(bindings, pending)| {
                                *pending || bindings.iter().any(|id| blocked.contains(*id))
                            },
                        ) {
                            blocked.insert(binding_id.clone());
                        } else {
                            ordered.push(index);
                        }
                    }
                }
            }
            if (!ordinary_scope && !reaches_input) || ordered.is_empty() {
                break;
            }
            for index in ordered {
                if executed.insert(index) {
                    self.execute_or_retain_for_group_version(
                        index,
                        Some(graph),
                        branch_selections,
                        environment,
                        state,
                    )?;
                }
            }
            if blocked.is_empty()
                && !adjacency
                    .get(&endpoint_id)
                    .is_some_and(|(_, pending)| *pending)
            {
                break;
            }
        }
        Ok(())
    }

    pub(crate) fn observes_graph_carry_owner(&self, element_id: &str) -> bool {
        self.inspection_selector
            .and_then(|selector| selector.graph_carry_witness())
            .is_some_and(|(element, statement, _, _, _)| {
                element == element_id
                    && self.for_group_owner_statement_id(element_id) == Some(statement)
            })
    }

    #[allow(clippy::too_many_arguments)]
    pub(crate) fn run_for_group<const GENERATED: bool, const GRAPH_CARRY: bool, F>(
        &mut self,
        element_id: &str,
        environment: &mut ForGroupExecutionEnvironment<ScalarEvaluation>,
        prepared_iterations: PreparedForGroupIterations,
        statements: Vec<ForGroupExecutionStatement>,
        state: &mut EvaluationState,
        dependency_graph: Option<&ConditionalDependencyGraph>,
        branch_selections: &HashMap<String, String>,
        generated_owner: Option<(&str, &HashSet<ElementId>)>,
        ancestor_geometry_ids: &HashMap<ElementId, ElementId>,
        ancestor_occurrence_path: &[ForGroupGeneratedOccurrenceStep],
        frame_demands: Option<&HashMap<usize, HashSet<String>>>,
        module_demand: Option<&crate::evaluation::module_demand::ModuleDemandExecution>,
        mut execute_statement: F,
    ) -> Result<ForGroupExecutionRunOutcome, ForGroupExecutionError>
    where
        F: FnMut(
            &mut Self,
            &mut ForGroupExecutionEnvironment<ScalarEvaluation>,
            ForGroupIterationContext<'_, ForGroupExecutionStatement>,
            Option<&crate::evaluation::module_demand::OrdinaryFrameDemand>,
            &mut EvaluationState,
        ) -> Result<ForGroupExecutionRunOutcome, ForGroupExecutionError>,
    {
        let PreparedForGroupIterations {
            member_reads,
            range_bounds: _,
            iteration_values,
            iteration_value_overrides,
            geometry_members,
            selected_record_source,
        } = prepared_iterations;
        let owner = self
            .program
            .for_group_owners_by_element_id
            .get(element_id)
            .expect("validated forGroup mutation payload must contain the owner")
            .clone();
        let loop_versions = self.loop_versions_for(&owner.owner_statement_id);

        if let Some(request) = state.local_loop_inspection.as_mut() {
            let seed_collection_proven = request.seed_collection_source(&owner.owner_statement_id)
                .is_some_and(|id| {
                    use super::super::program_payload::{ValidatedScalarProgramCollectionMember as Member, ValidatedScalarProgramCollectionValue as Collection};
                    self.program.collection_values.iter().find(|value| value.value_id == id)
                        .is_some_and(|value| matches!(&value.value, Collection::Literal(members)
                            if members.len() == iteration_values.len() && members.iter().all(|member|
                                matches!(member, Member::Literal { r#type: ScalarType::Number, .. } |
                                    Member::Binding { r#type: ScalarType::Number, .. }))))
                        && iteration_value_overrides.len() == iteration_values.len()
                        && iteration_value_overrides.iter().all(|value| matches!(value,
                            Some(ScalarEvaluation::Ok { r#type: ScalarType::Number, value: ScalarValue::Number(number) }) if number.is_finite()))
                });
            request.prove_carry_phase(
                &owner.owner_statement_id,
                self.program
                    .immutable_for_groups
                    .get(&owner.owner_statement_id),
                self.source_order_for_element(element_id)
                    .unwrap_or_default(),
                owner.exit_source_order,
                seed_collection_proven,
            );
            if let Some(address) = request.ordered_const_address(&owner.owner_statement_id) {
                let proven = loop_versions
                    .iter()
                    .map(|&i| &self.program.versions[i])
                    .any(|version| {
                        version.version_id == address.statement_id
                            && version.statement_id == address.statement_id
                            && version.binding_id == address.selector.binding_id
                            && request.exact_ordered_owner_chain(
                                &version.control,
                                &owner.owner_statement_id,
                            )
                            && match &version.kind {
                                ValidatedBindingVersionKind::Declare {
                                    initializer: Some(root),
                                } => {
                                    address.matches(
                                        version.source_order,
                                        &version.declared_type,
                                        root,
                                    ) && request.matches_ordered_const_root(root)
                                }
                                _ => false,
                            }
                    });
                request.set_ordered_const_proof(proven);
            }
        }
        let ordinary_scope = module_demand.is_some() && frame_demands.is_none();
        let has_inputs = loop_versions.iter().any(|&index| {
            self.program.versions[index]
                .binding_id
                .starts_with("binding:numeric-construction-input:")
        });
        let loop_bindings: HashMap<String, usize> =
            if dependency_graph.is_some() && (ordinary_scope || has_inputs) {
                loop_versions
                    .iter()
                    .map(|&index| (self.program.versions[index].binding_id.clone(), index))
                    .collect()
            } else {
                HashMap::new()
            };
        let mut executed = HashSet::new();
        let mut version_index = 0usize;
        let mut ordinary_frame = None;
        let mut selections = HashMap::new();
        let mut ordinary_frame_dirty = true;
        enum DeferredFrameEvent {
            Binding(usize),
            Element(ForGroupExecutionStatement),
        }
        let mut deferred = Vec::<DeferredFrameEvent>::new();
        let mut active_iteration = None;
        let plan = ForGroupExecutionPlan {
            loop_scope_id: owner.scope_id,
            iteration_binding_id: owner.iteration_binding_id,
            iteration_values,
            iteration_value_overrides,
            generated_statements: statements,
        };
        // Snapshot the incoming collection context before this loop seeds its own
        // carries. Resolve fields only when the corresponding iteration is entered.
        let record_snapshot = owner
            .record_projection
            .as_ref()
            .filter(|_| !plan.iteration_values.is_empty())
            .map(|projection| {
                let bindings = self
                    .for_group_binding_resolver(environment)
                    .visible_bindings();
                let snapshots = std::sync::Arc::new(self.collection_carry_snapshots.clone());
                (projection, bindings, snapshots)
            });
        let graph_carry = if GRAPH_CARRY {
            let selected = self
                .inspection_selector
                .and_then(|selector| selector.graph_carry_witness())
                .filter(|(element, statement, _, _, _)| {
                    *element == element_id && *statement == owner.owner_statement_id
                })
                .map(|(_, _, binding, next, generated)| (binding, next, generated));
            if let (Some(_), Some(witness)) = (selected, self.graph_carry_inspection.as_mut()) {
                witness.invocations = witness.invocations.saturating_add(1);
                witness.next_committed = false;
                witness.retired = false;
            }
            selected
        } else {
            None
        };
        let saved_retained_path = std::mem::take(&mut self.retained_admission_path);
        let saved_geometry_ids = std::mem::replace(
            &mut self.active_frame_geometry_ids,
            ancestor_geometry_ids.clone(),
        );
        if let Err(error) = self.seed_for_group_carries(
            environment,
            state,
            CarrySeedContext {
                owner_statement_id: &owner.owner_statement_id,
                runtime_owner_id: generated_owner.map(|(id, _)| id).unwrap_or(element_id),
                source_order: self
                    .source_order_for_element(element_id)
                    .unwrap_or_default(),
                module_demand,
                ancestor_occurrence_path,
            },
        ) {
            self.active_frame_geometry_ids = saved_geometry_ids;
            self.retained_admission_path = saved_retained_path;
            return Err(error);
        }
        self.push_loop_conditional_results();
        let geometry_binding_id = self
            .program
            .for_group_owners_by_element_id
            .get(element_id)
            .expect("validated forGroup mutation payload must contain the owner")
            .iteration_binding_id
            .clone();
        let mut geometry_members = geometry_members;
        let mut active_geometry_iteration = None;
        let mut previous_geometry_binder: Option<(String, Option<GeometryInputTarget>, bool)> =
            None;
        let outcome = environment.run(&plan, |environment, context| {
            let _selected_geometry_frame = state
                .generated_occurrence_input_inspection
                .as_ref()
                .and_then(|request| {
                    request.geometry_frame_scope(
                        ancestor_occurrence_path,
                        element_id,
                        context.iteration_index,
                    )
                });

            if active_geometry_iteration != Some(context.iteration_index) {
                if let Some((binding_id, previous, previous_none)) = previous_geometry_binder.take()
                {
                    state.geometry_value_binders.remove(&binding_id);
                    state.explicit_none_geometry_binders.remove(&binding_id);
                    if previous_none {
                        state
                            .explicit_none_geometry_binders
                            .insert(binding_id.clone());
                    }
                    if let Some(previous) = previous {
                        state.geometry_value_binders.insert(binding_id, previous);
                    }
                }
                let previous = state.geometry_value_binders.remove(&geometry_binding_id);
                let previous_none = state
                    .explicit_none_geometry_binders
                    .remove(&geometry_binding_id);
                if geometry_members.is_explicit_none(context.iteration_index) {
                    state
                        .explicit_none_geometry_binders
                        .insert(geometry_binding_id.clone());
                }
                if let Some(member) = geometry_members.take_target(context.iteration_index) {
                    state
                        .geometry_value_binders
                        .insert(geometry_binding_id.clone(), member);
                }
                previous_geometry_binder =
                    Some((geometry_binding_id.clone(), previous, previous_none));
                active_geometry_iteration = Some(context.iteration_index);
            }
            if active_iteration != Some(context.iteration_index) {
                state.actual_reads.bind_member(
                    context.iteration_binding_id,
                    &member_reads,
                    context.iteration_index,
                );
                active_iteration = Some(context.iteration_index);
                if let Some(request) = state.generated_occurrence_input_inspection.as_ref() {
                    request.register_local_frame(&environment.selected_frame_contexts());
                }
                self.active_frame_geometry_ids = ancestor_geometry_ids.clone();
                self.retained_admission_path = ancestor_occurrence_path.to_vec();
                self.retained_admission_path
                    .push(ForGroupGeneratedOccurrenceStep {
                        template_for_group_id: element_id.into(),
                        iteration_index: context.iteration_index,
                    });

                if let Some((group, owned)) = generated_owner {
                    self.active_frame_geometry_ids
                        .extend(owned.iter().map(|template| {
                            (
                                template.clone(),
                                crate::evaluation::for_group::generated_for_element_id(
                                    group,
                                    template,
                                    context.iteration_index,
                                ),
                            )
                        }));
                }
                if let Some(journal) = state.schedule_journal.as_mut() {
                    journal.begin_iteration(context.iteration_index);
                }
                if let Some(alias) = &owner.whole_record_alias {
                    self.set_selected_record_iteration(
                        alias,
                        context.iteration_index,
                        plan.iteration_values.len(),
                        selected_record_source.as_ref(),
                    );
                }
                if GENERATED {
                    let diagnostic_count = state.frame_diagnostic_count();
                    if let Some(request) = state.local_loop_inspection.as_mut().filter(|request| {
                        request.generated_legacy.as_ref().is_some_and(|capture| {
                            capture.matches_owner_route(
                                &owner.owner_statement_id,
                                InspectionRoute::Ordered,
                            )
                        })
                    }) {
                        if let Some(LoopRead::Iteration(actual_binder)) =
                            environment.read_current_binder(context.iteration_binding_id)
                        {
                            if actual_binder.to_bits() == context.iteration_value.to_bits() {
                                request.begin_generated_frame(
                                    &owner.owner_statement_id,
                                    InspectionRoute::Ordered,
                                    context.iteration_binding_id,
                                    context.iteration_index,
                                    actual_binder,
                                    diagnostic_count,
                                );
                            }
                        }
                    }
                }
                if let Some((projection, bindings, snapshots)) = &record_snapshot {
                    let fields = projection
                        .fields
                        .iter()
                        .map(|(binding_id, field)| {
                            let index = if projection.optional_member_value_ids.is_some() {
                                context.iteration_index as f64
                            } else {
                                context.iteration_value
                            };
                            let _field = state.actual_reads.local(binding_id);
                            let value = self.resolve_iteration_record_field(
                                projection,
                                index,
                                field,
                                state,
                                bindings,
                                Some(snapshots),
                            );
                            (binding_id.clone(), value)
                        })
                        .collect();
                    let fields: Vec<_> = fields;
                    if let Some(journal) = state.schedule_journal.as_mut() {
                        journal.record_fields(&fields);
                    }
                    environment.install_readonly_record_fields(fields.into_iter().collect())?;
                }
                crate::evaluation::geometry_value_runtime::refresh_lazy_geometry_frame(
                    state,
                    &owner.owner_statement_id,
                    false,
                    |occurrence| self.geometry_requests.refresh_frame_occurrence(occurrence),
                );
                version_index = 0;
                executed.clear();
                self.reset_loop_conditional_results();
                selections.clear();
                deferred.clear();
                ordinary_frame_dirty = true;
            }
            let refresh_ordinary_frame = ordinary_frame_dirty;
            if refresh_ordinary_frame {
                if let (Some(demand), Some(graph), Some((_, templates))) =
                    (module_demand, dependency_graph, generated_owner)
                {
                    let resolver = self.for_group_binding_resolver(environment);
                    ordinary_frame = demand.ordinary_frame(
                        element_id,
                        templates,
                        graph,
                        branch_selections,
                        state,
                        Some(&resolver),
                        |id| selections.get(id).copied(),
                        (
                            generated_owner.map(|(id, _)| id).unwrap_or(element_id),
                            context.iteration_index,
                        ),
                    );
                }
                ordinary_frame_dirty = false;
            }
            // Revisit only events that were deferred before the actual
            // condition receipt released their endpoint. This is the same
            // live frame and source-order clock, not another loop execution.
            let mut cursor = 0;
            while refresh_ordinary_frame && cursor < deferred.len() {
                let endpoint = match &deferred[cursor] {
                    DeferredFrameEvent::Binding(index) => {
                        format!("binding:{}", self.program.versions[*index].binding_id)
                    }
                    DeferredFrameEvent::Element(ForGroupExecutionStatement::Element {
                        template_element_id,
                        ..
                    }) => format!("element:{template_element_id}"),
                    DeferredFrameEvent::Element(ForGroupExecutionStatement::Exit { .. }) => {
                        unreachable!()
                    }
                };
                if !ordinary_frame
                    .as_ref()
                    .is_some_and(|frame| frame.endpoint_ids.contains(&endpoint))
                {
                    cursor += 1;
                    continue;
                }
                let event = deferred.remove(cursor);
                let order = match &event {
                    DeferredFrameEvent::Binding(index) => {
                        if executed.contains(index) {
                            continue;
                        }
                        self.program.versions[*index].source_order
                    }
                    DeferredFrameEvent::Element(statement) => statement.source_order(),
                };
                if let (Some(demand), Some(graph)) = (module_demand, dependency_graph) {
                    let resolver = self.for_group_binding_resolver(environment);
                    if demand.carry_frame_receipts(
                        (
                            generated_owner.map(|(id, _)| id).unwrap_or(element_id),
                            context.iteration_index,
                            Some(&endpoint),
                        ),
                        graph,
                        branch_selections,
                        &resolver,
                        state,
                    ) {
                        return Ok(ForGroupExecutionRunOutcome::Stopped);
                    }
                    self.prepare_frame_input_dependencies(
                        graph,
                        branch_selections,
                        &loop_bindings,
                        ordinary_frame.as_ref().map(|frame| &frame.endpoint_ids),
                        module_demand,
                        ordinary_scope,
                        has_inputs,
                        &mut executed,
                        endpoint,
                        order,
                        environment,
                        state,
                    )?;
                }
                match event {
                    DeferredFrameEvent::Binding(index) => {
                        if executed.insert(index) {
                            self.execute_or_retain_for_group_version(
                                index,
                                dependency_graph,
                                branch_selections,
                                environment,
                                state,
                            )?;
                        }
                    }
                    DeferredFrameEvent::Element(statement) => {
                        let selected = ForGroupIterationContext {
                            statement: &statement,
                            ..context.clone()
                        };
                        let trace_start = state.condition_evaluation_traces.revision();
                        let outcome = execute_statement(
                            self,
                            environment,
                            selected,
                            ordinary_frame.as_ref(),
                            state,
                        )?;
                        if outcome == ForGroupExecutionRunOutcome::Stopped {
                            return Ok(outcome);
                        }
                        if let ForGroupExecutionStatement::Element {
                            template_element_id,
                            ..
                        } = &statement
                        {
                            if let Some(branch) = self
                                .active_frame_geometry_ids
                                .get(template_element_id)
                                .and_then(|id| {
                                    state
                                        .condition_evaluation_traces
                                        .branch_since(id, trace_start)
                                })
                            {
                                selections.insert(template_element_id.clone(), branch);
                                if let (Some(demand), Some(graph), Some((_, templates))) =
                                    (module_demand, dependency_graph, generated_owner)
                                {
                                    let resolver = self.for_group_binding_resolver(environment);
                                    ordinary_frame = demand.ordinary_frame(
                                        element_id,
                                        templates,
                                        graph,
                                        branch_selections,
                                        state,
                                        Some(&resolver),
                                        |id| selections.get(id).copied(),
                                        (
                                            generated_owner.map(|(id, _)| id).unwrap_or(element_id),
                                            context.iteration_index,
                                        ),
                                    );
                                    cursor = 0;
                                }
                            }
                        }
                    }
                }
            }
            while version_index < loop_versions.len()
                && self.program.versions[loop_versions[version_index]].source_order
                    < context.statement.source_order()
            {
                let version_index_in_program = loop_versions[version_index];
                version_index += 1;
                if ordinary_frame.as_ref().is_some_and(|endpoints| {
                    let binding = &self.program.versions[version_index_in_program].binding_id;
                    module_demand
                        .is_some_and(|demand| demand.frame_binding_requires_demand(binding))
                        && !endpoints
                            .endpoint_ids
                            .contains(&format!("binding:{binding}"))
                }) {
                    deferred.push(DeferredFrameEvent::Binding(version_index_in_program));
                    continue;
                }
                if executed.contains(&version_index_in_program)
                    || ordinary_frame.is_none()
                        && frame_demands.is_some_and(|frames| {
                            !frames
                                .get(&context.iteration_index)
                                .is_some_and(|endpoints| {
                                    endpoints.contains(&format!(
                                        "binding:{}",
                                        self.program.versions[version_index_in_program].binding_id
                                    ))
                                })
                        })
                {
                    continue;
                }
                if let Some(graph) = dependency_graph.filter(|_| !loop_bindings.is_empty()) {
                    let endpoint = format!(
                        "binding:{}",
                        self.program.versions[version_index_in_program].binding_id
                    );
                    self.prepare_frame_input_dependencies(
                        graph,
                        branch_selections,
                        &loop_bindings,
                        ordinary_frame.as_ref().map(|frame| &frame.endpoint_ids),
                        module_demand,
                        ordinary_scope,
                        has_inputs,
                        &mut executed,
                        endpoint,
                        self.program.versions[version_index_in_program].source_order,
                        environment,
                        state,
                    )?;
                    executed.insert(version_index_in_program);
                }
                if let (Some(demand), Some(graph)) = (module_demand, dependency_graph) {
                    let resolver = self.for_group_binding_resolver(environment);
                    if demand.carry_frame_receipts(
                        (
                            generated_owner.map(|(id, _)| id).unwrap_or(element_id),
                            context.iteration_index,
                            Some(&format!(
                                "binding:{}",
                                self.program.versions[version_index_in_program].binding_id
                            )),
                        ),
                        graph,
                        branch_selections,
                        &resolver,
                        state,
                    ) {
                        return Ok(ForGroupExecutionRunOutcome::Stopped);
                    }
                }
                self.execute_or_retain_for_group_version(
                    version_index_in_program,
                    dependency_graph,
                    branch_selections,
                    environment,
                    state,
                )?;
            }
            if let (
                Some(demand),
                Some(graph),
                ForGroupExecutionStatement::Element {
                    template_element_id,
                    ..
                },
            ) = (module_demand, dependency_graph, context.statement)
            {
                let resolver = self.for_group_binding_resolver(environment);
                if demand.carry_frame_receipts(
                    (
                        generated_owner.map(|(id, _)| id).unwrap_or(element_id),
                        context.iteration_index,
                        Some(&format!("element:{template_element_id}")),
                    ),
                    graph,
                    branch_selections,
                    &resolver,
                    state,
                ) {
                    return Ok(ForGroupExecutionRunOutcome::Stopped);
                }
            }
            if let (
                Some(graph),
                ForGroupExecutionStatement::Element {
                    template_element_id,
                    ..
                },
            ) = (
                dependency_graph.filter(|_| !loop_bindings.is_empty()),
                context.statement,
            ) {
                let endpoint = format!("element:{template_element_id}");
                if ordinary_frame.as_ref().map_or_else(
                    || {
                        frame_demands.map_or(true, |frames| {
                            frames
                                .get(&context.iteration_index)
                                .is_some_and(|endpoints| endpoints.contains(&endpoint))
                        })
                    },
                    |frame| frame.endpoint_ids.contains(&endpoint),
                ) {
                    self.prepare_frame_input_dependencies(
                        graph,
                        branch_selections,
                        &loop_bindings,
                        ordinary_frame.as_ref().map(|frame| &frame.endpoint_ids),
                        module_demand,
                        ordinary_scope,
                        has_inputs,
                        &mut executed,
                        endpoint,
                        context.statement.source_order(),
                        environment,
                        state,
                    )?;
                }
            }
            if matches!(context.statement, ForGroupExecutionStatement::Exit { .. }) {
                if let (Some(demand), Some(graph)) = (module_demand, dependency_graph) {
                    let resolver = self.for_group_binding_resolver(environment);
                    if demand.carry_frame_receipts(
                        (
                            generated_owner.map(|(id, _)| id).unwrap_or(element_id),
                            context.iteration_index,
                            None,
                        ),
                        graph,
                        branch_selections,
                        &resolver,
                        state,
                    ) {
                        return Ok(ForGroupExecutionRunOutcome::Stopped);
                    }
                }
                self.commit_for_group_carries::<GRAPH_CARRY>(
                    CarryCommitContext {
                        owner_statement_id: &owner.owner_statement_id,
                        owner_element_id: element_id,
                        graph_carry,
                        current_occurrence: generated_owner
                            .map(|(group_id, owned)| (group_id, context.iteration_index, owned)),
                        ancestor_geometry_ids,
                        ancestor_occurrence_path,
                        module_demand,
                        ordinal: context.iteration_index,
                    },
                    environment,
                    state,
                )?;
                let diagnostic_count = state.frame_diagnostic_count();
                if let Some(request) = state.local_loop_inspection.as_mut() {
                    let projected_field = request
                        .record_field_binding()
                        .and_then(|id| environment.read_current_record_field(id));
                    request.ordered_exit(
                        &owner.owner_statement_id,
                        &context,
                        environment.read_current_binder(&plan.iteration_binding_id),
                        projected_field,
                        state.geometry_value_binders.get(&plan.iteration_binding_id),
                        |id| environment.read_current_local(id),
                    );
                    if GENERATED {
                        request.retire_generated_frame(
                            &owner.owner_statement_id,
                            InspectionRoute::Ordered,
                            diagnostic_count,
                        );
                    }
                }
            }
            if let ForGroupExecutionStatement::Element {
                template_element_id,
                ..
            } = context.statement
            {
                if ordinary_frame.as_ref().is_some_and(|frame| {
                    !frame
                        .endpoint_ids
                        .contains(&format!("element:{template_element_id}"))
                }) {
                    deferred.push(DeferredFrameEvent::Element(context.statement.clone()));
                }
            }
            let at_exit = matches!(context.statement, ForGroupExecutionStatement::Exit { .. });
            let statement = context.statement;
            let trace_start = state.condition_evaluation_traces.revision();
            let outcome =
                execute_statement(self, environment, context, ordinary_frame.as_ref(), state);
            if let ForGroupExecutionStatement::Element {
                template_element_id,
                ..
            } = statement
            {
                if let Some(branch) = self
                    .active_frame_geometry_ids
                    .get(template_element_id)
                    .and_then(|id| {
                        state
                            .condition_evaluation_traces
                            .branch_since(id, trace_start)
                    })
                {
                    selections.insert(template_element_id.clone(), branch);
                    ordinary_frame_dirty = true;
                }
            }
            if at_exit {
                if let Some(journal) = state.schedule_journal.as_mut() {
                    journal.end_iteration(matches!(
                        &outcome,
                        Ok(ForGroupExecutionRunOutcome::Completed)
                    ));
                }
            }
            outcome
        });
        if let Some((binding_id, previous, previous_none)) = previous_geometry_binder.take() {
            state.geometry_value_binders.remove(&binding_id);
            state.explicit_none_geometry_binders.remove(&binding_id);
            if previous_none {
                state
                    .explicit_none_geometry_binders
                    .insert(binding_id.clone());
            }
            if let Some(previous) = previous {
                state.geometry_value_binders.insert(binding_id, previous);
            }
        }
        if let Some(alias) = &owner.whole_record_alias {
            self.retire_whole_record_iteration(alias);
        }
        self.pop_loop_conditional_results();
        self.active_frame_geometry_ids = saved_geometry_ids;
        self.retained_admission_path = saved_retained_path;
        if GRAPH_CARRY {
            if let (Some(_), Some(witness)) = (graph_carry, self.graph_carry_inspection.as_mut()) {
                witness.retired = matches!(&outcome, Ok(ForGroupExecutionRunOutcome::Completed))
                    && witness.next_committed;
            }
        }
        outcome
    }

    pub(crate) fn generated_input_binding_ids_for_group(
        &self,
        template_id: &str,
    ) -> HashSet<String> {
        let Some(owner) = self.program.for_group_owners_by_element_id.get(template_id) else {
            return HashSet::new();
        };
        self.loop_versions_for(&owner.owner_statement_id)
            .into_iter()
            .map(|index| &self.program.versions[index].binding_id)
            .filter(|id| id.starts_with("binding:numeric-construction-input:"))
            .cloned()
            .collect()
    }

    fn loop_versions_for(&self, owner_statement_id: &str) -> Vec<usize> {
        self.program
            .versions
            .iter()
            .enumerate()
            .filter(|(_, version)| {
                let Some(chain) = version.control.get("ownerChain").and_then(Value::as_array)
                else {
                    return false;
                };
                let Some(index) = chain.iter().position(|owner| {
                    owner.get("kind").and_then(Value::as_str) == Some("forGroup")
                        && owner.get("ownerStatementId").and_then(Value::as_str)
                            == Some(owner_statement_id)
                }) else {
                    return false;
                };
                !self.is_immutable_carry_binding(&version.binding_id)
                    && !chain[index + 1..]
                        .iter()
                        .any(|owner| owner.get("kind").and_then(Value::as_str) == Some("forGroup"))
            })
            .map(|(index, _)| index)
            .collect()
    }

    fn execute_for_group_version(
        &mut self,
        version_index: usize,
        environment: &mut ForGroupExecutionEnvironment<ScalarEvaluation>,
        state: &mut EvaluationState,
        sequence: usize,
    ) -> Result<(), ForGroupExecutionError> {
        let version = &self.program.versions[version_index];
        if !self.for_group_control_active(version) {
            let entry = json!({"versionId":version.version_id,"statementId":version.statement_id,"bindingId":version.binding_id,"status":"inactive-control"});
            if let Some(journal) = state.schedule_journal.as_mut() {
                journal.binding_version(entry.clone());
            }
            self.record_history(entry, sequence);
            return Ok(());
        }
        let _consumer = state.actual_reads.local(&version.binding_id);
        let mut local_probe = None;
        let mut generated_local = state
            .generated_occurrence_input_inspection
            .as_ref()
            .and_then(|request| {
                request.local_scope(version, &environment.selected_frame_contexts())
            });
        let evaluation = match (&version.initial_state, &version.kind) {
            (InitialState::Poisoned, _)
            | (_, ValidatedBindingVersionKind::Declare { initializer: None }) => {
                ScalarEvaluation::Error {
                    r#type: version.declared_type.clone(),
                    issue_code: "poisoned-binding".to_owned(),
                    binding_id: Some(version.binding_id.clone()),
                    context: None,
                }
            }
            (
                _,
                ValidatedBindingVersionKind::Declare {
                    initializer: Some(expression),
                },
            ) => {
                local_probe = state.local_loop_inspection.as_ref().and_then(|request| {
                    request.ordered_probe(&version.version_id, expression, state)
                });
                let witness = local_probe.as_mut().and_then(|probe| probe.frame_mut());
                let evaluation = self.evaluate_frame_expression(
                    expression,
                    version.source_order,
                    environment,
                    state,
                    None,
                    witness,
                );
                result_for_declared_type(evaluation, &version.declared_type, &version.binding_id)
            }
        };
        let version_id = version.version_id.clone();
        let statement_id = version.statement_id.clone();
        let binding_id = version.binding_id.clone();
        environment.declare_local(&binding_id, evaluation.clone())?;
        if !matches!(evaluation, ScalarEvaluation::Error { .. }) {
            if let Some(scope) = generated_local.as_mut() {
                scope.commit();
            }
        }
        if let (Some(request), Some(probe)) = (state.local_loop_inspection.as_mut(), local_probe) {
            request.set_ordered_probe(probe);
        }
        let entry = json!({
            "versionId": version_id,
            "statementId": statement_id,
            "bindingId": binding_id,
            "status": if matches!(evaluation, ScalarEvaluation::Error { .. }) { "poisoned" } else { "executed" },
            "evaluation": scalar_evaluation_json(&evaluation)
        });
        if let Some(journal) = state.schedule_journal.as_mut() {
            journal.binding_version(entry.clone());
        }
        self.record_history(entry, sequence);
        Ok(())
    }

    fn for_group_control_active(&self, version: &ValidatedBindingVersion) -> bool {
        let Some(chain) = version.control.get("ownerChain").and_then(Value::as_array) else {
            return false;
        };
        chain
            .iter()
            .all(|owner| match owner.get("kind").and_then(Value::as_str) {
                Some("forGroup") => true,
                Some("conditionalBranch") => self
                    .conditional_result(
                        owner
                            .get("ownerStatementId")
                            .and_then(Value::as_str)
                            .unwrap_or_default(),
                    )
                    .is_some_and(|result| {
                        result.as_deref() == owner.get("branch").and_then(Value::as_str)
                    }),
                _ => false,
            })
    }

    fn evaluate_for_group(
        &self,
        expression: &super::super::types::TypedScalarExpression,
        declared_type: &ScalarType,
        binding_id: &str,
        source_order: usize,
        environment: &ForGroupExecutionEnvironment<ScalarEvaluation>,
        state: &mut EvaluationState,
    ) -> ScalarEvaluation {
        let evaluation = self.evaluate_frame_expression(
            expression,
            source_order,
            environment,
            state,
            None,
            None,
        );
        result_for_declared_type(evaluation, declared_type, binding_id)
    }

    fn evaluate_frame_expression(
        &self,
        expression: &super::super::types::TypedScalarExpression,
        source_order: usize,
        environment: &ForGroupExecutionEnvironment<ScalarEvaluation>,
        state: &mut EvaluationState,
        locals: Option<&HashMap<String, ScalarEvaluation>>,
        mut witness: Option<&mut super::super::inspection::InspectionFrame>,
    ) -> ScalarEvaluation {
        let resolver = ForGroupExecutionBindingResolver {
            resolver: self,
            environment,
        };
        let mut execution =
            super::super::expression_evaluator::ExpressionEvaluation::new(expression);
        crate::evaluation::scalar_expression_runtime::drive_expression_geometry_demands(
            &resolver,
            state,
            |state| {
                let lookup = ForGroupExecutionEvaluationEnvironment {
                    resolver: self,
                    environment,
                    state,
                    source_order,
                    locals,
                };
                if let Some(frame) = witness.as_deref_mut() {
                    if let Some(target) = frame.borrowed_loop_index_target() {
                        let frame = std::cell::RefCell::new(frame);
                        execution.resume_with_bounded_loop_index_observer(
                            &lookup,
                            &mut |node, result| frame.borrow_mut().observe(node, result),
                            &|| frame.borrow().remaining_observation_budget(),
                            target,
                            &mut |succeeded, overflow| {
                                frame
                                    .borrow_mut()
                                    .observe_borrowed_loop_reach(succeeded, overflow)
                            },
                        )
                    } else {
                        execution.resume_with_observer(&lookup, &mut |node, result| {
                            frame.observe(node, result)
                        })
                    }
                } else {
                    execution.resume(&lookup)
                }
            },
        )
    }
}

#[cfg(test)]
pub(super) fn resolve_collection_carry_snapshot(
    value_id: &str,
    redirects: &HashMap<String, CollectionCarrySnapshot>,
    collection_values: &[super::super::program_payload::ValidatedScalarProgramCollection],
    iteration_bindings: &HashMap<String, ScalarEvaluation>,
    evaluate_expression: impl FnMut(
        &super::super::types::TypedScalarExpression,
        f64,
        &HashMap<String, ScalarEvaluation>,
    ) -> ScalarEvaluation,
) -> Option<CollectionCarrySnapshot> {
    resolve_collection_carry_snapshot_with_context(
        value_id,
        redirects,
        std::sync::Arc::new(redirects.clone()),
        collection_values,
        iteration_bindings,
        |_| {},
        evaluate_expression,
    )
}

pub(super) fn resolve_collection_carry_snapshot_with_context(
    value_id: &str,
    redirects: &HashMap<String, CollectionCarrySnapshot>,
    snapshot_context: std::sync::Arc<HashMap<String, CollectionCarrySnapshot>>,
    collection_values: &[super::super::program_payload::ValidatedScalarProgramCollection],
    iteration_bindings: &HashMap<String, ScalarEvaluation>,
    read_snapshot: impl Fn(&str),
    mut evaluate_expression: impl FnMut(
        &super::super::types::TypedScalarExpression,
        f64,
        &HashMap<String, ScalarEvaluation>,
    ) -> ScalarEvaluation,
) -> Option<CollectionCarrySnapshot> {
    let mut current = value_id.to_owned();
    let mut local_bindings = HashMap::new();
    let mut captured_snapshots = None;
    let mut seen = HashMap::new();
    loop {
        if seen.insert(current.clone(), ()).is_some() {
            break;
        }
        if let Some(snapshot) = redirects.get(&current) {
            read_snapshot(&current);
            for (binding_id, value) in &snapshot.local_bindings {
                local_bindings
                    .entry(binding_id.clone())
                    .or_insert_with(|| value.clone());
            }
            captured_snapshots = snapshot
                .collection_carry_snapshots
                .clone()
                .or(captured_snapshots);
            if let Some(error) = &snapshot.error {
                return Some(CollectionCarrySnapshot {
                    value_id: snapshot.value_id.clone(),
                    local_bindings,
                    collection_carry_snapshots: captured_snapshots,
                    error: Some(error.clone()),
                });
            }
            current = snapshot.value_id.clone();
            continue;
        }
        let Some(value) = collection_values
            .iter()
            .find(|value| value.value_id == current)
        else {
            break;
        };
        match &value.value {
            ValidatedScalarProgramCollectionValue::LoopMemberRecord{..}=>return None,
            super::super::program_payload::ValidatedScalarProgramCollectionValue::Alias(target) | super::super::program_payload::ValidatedScalarProgramCollectionValue::GeometryMapCardinality(target) => {
                current = target.clone();
            }
            super::super::program_payload::ValidatedScalarProgramCollectionValue::If {
                condition,
                then_value_id,
                else_value_id,
                source_order,
            } => {
                let condition = evaluate_expression(condition, *source_order, &local_bindings);
                let selected = match condition {
                    ScalarEvaluation::Ok {
                        r#type: ScalarType::Boolean,
                        value: ScalarValue::Boolean(selected),
                    } => selected,
                    error @ ScalarEvaluation::Error { .. } => {
                        return Some(CollectionCarrySnapshot {
                            value_id: current,
                            local_bindings,
                            collection_carry_snapshots: captured_snapshots,
                            error: Some(error),
                        });
                    }
                    ScalarEvaluation::Ok { r#type, .. } => {
                        return Some(CollectionCarrySnapshot {
                            value_id: current,
                            local_bindings,
                            collection_carry_snapshots: captured_snapshots,
                            error: Some(ScalarEvaluation::Error {
                                r#type,
                                issue_code: "evaluation-runtime-value-type-mismatch".to_owned(),
                                binding_id: None,
                                context: None,
                            }),
                        });
                    }
                };
                current = if selected {
                    then_value_id.clone()
                } else {
                    else_value_id.clone()
                };
            }
            super::super::program_payload::ValidatedScalarProgramCollectionValue::Match {
                scrutinee,
                arms,
                source_order,
            } => {
                let selected = match select_collection_match_arm(
                    scrutinee,
                    evaluate_expression(scrutinee, *source_order, &local_bindings),
                    arms,
                ) {
                    Ok(selected) => selected,
                    Err(error) => {
                        return Some(CollectionCarrySnapshot {
                            value_id: current,
                            local_bindings,
                            collection_carry_snapshots: captured_snapshots,
                            error: Some(error),
                        });
                    }
                };
                if let Some((binding_id, value)) = selected.local_binding {
                    local_bindings.insert(binding_id, value);
                }
                current = selected.arm.value_id.clone();
            }
            super::super::program_payload::ValidatedScalarProgramCollectionValue::Map {
                binder_id,
                ..
            } => {
                for (binding_id, value) in iteration_bindings {
                    if binding_id != binder_id && !local_bindings.contains_key(binding_id) {
                        local_bindings.insert(binding_id.clone(), value.clone());
                    }
                }
                return Some(CollectionCarrySnapshot {
                    value_id: current,
                    local_bindings,
                    collection_carry_snapshots: Some(
                        captured_snapshots.unwrap_or_else(|| snapshot_context.clone()),
                    ),
                    error: None,
                });
            }
            super::super::program_payload::ValidatedScalarProgramCollectionValue::RecordMap {
                binder_fields,
                ..
            } => {
                let excluded = binder_fields
                    .iter()
                    .map(|field| field.binding_id.as_str())
                    .collect::<std::collections::HashSet<_>>();
                for (binding_id, value) in iteration_bindings {
                    if !excluded.contains(binding_id.as_str())
                        && !local_bindings.contains_key(binding_id)
                    {
                        local_bindings.insert(binding_id.clone(), value.clone());
                    }
                }
                return Some(CollectionCarrySnapshot {
                    value_id: current,
                    local_bindings,
                    collection_carry_snapshots: Some(
                        captured_snapshots.unwrap_or_else(|| snapshot_context.clone()),
                    ),
                    error: None,
                });
            }
            _ => {
                if let super::super::program_payload::ValidatedScalarProgramCollectionValue::Literal(members) = &value.value {
                    for member in members {
                        if let super::super::program_payload::ValidatedScalarProgramCollectionMember::Binding { binding_id, .. } = member {
                            if let Some(value) = iteration_bindings.get(binding_id) {
                                local_bindings.entry(binding_id.clone()).or_insert_with(|| value.clone());
                            }
                        }
                    }
                }
                let is_lazy = !matches!(
                    value.value,
                    super::super::program_payload::ValidatedScalarProgramCollectionValue::None
                        | super::super::program_payload::ValidatedScalarProgramCollectionValue::Literal(_)
                );
                if is_lazy {
                    for (binding_id, value) in iteration_bindings {
                        if !local_bindings.contains_key(binding_id) {
                            local_bindings.insert(binding_id.clone(), value.clone());
                        }
                    }
                }
                return Some(CollectionCarrySnapshot {
                    value_id: current,
                    local_bindings,
                    collection_carry_snapshots: is_lazy
                        .then(|| captured_snapshots.unwrap_or_else(|| snapshot_context.clone())),
                    error: None,
                });
            }
        }
    }
    Some(CollectionCarrySnapshot {
        value_id: current,
        local_bindings,
        collection_carry_snapshots: captured_snapshots,
        error: None,
    })
}

/// Select and materialize one member through the established geometry input
/// lane, then capture its point in this carry frame. Never convert a
/// collection ID to a drawable ID or infer a point from a path name.
fn resolve_point_collection_carry(
    state: &mut EvaluationState,
    resolver: &dyn ScalarDocumentBindingResolver,
    source_order: f64,
    target: &GeometryInputTarget,
    observed_target: &mut Option<Value>,
) -> Result<
    super::super::geometry_builtin_runtime::GeometryBuiltinRuntimeTarget,
    super::super::geometry_builtin_runtime::GeometryBuiltinRuntimeError,
> {
    use super::super::geometry_builtin_runtime::{
        GeometryBuiltinRuntimeError as Error, GeometryBuiltinRuntimeTarget as Target,
    };
    let GeometryInputTarget::CollectionIndex {
        collection_value_id,
        ..
    } = target
    else {
        return Err(Error::InvalidArgument);
    };
    let (ordinal, mut member) =
        crate::evaluation::line_geometry_input::materialize_geometry_collection_index_for_carry(
            target,
            resolver,
            state,
            source_order,
        )
        .map_err(Error::EvaluationIssue)?;
    if let GeometryInputTarget::Drawable { element_id, .. } = &mut member {
        if let Some(exact) = resolver.current_geometry_element_id(element_id) {
            *element_id = exact;
        }
    }
    if state.schedule_journal.is_some() {
        *observed_target = Some(
            json!({"kind":"collectionIndex","collectionValueId":collection_value_id,
            "index":ordinal,"member":crate::evaluation::schedule_journal::geometry_target_receipt(&member)}),
        );
    }
    if !matches!(&member, GeometryInputTarget::Coordinate { .. })
        && !matches!(&member, GeometryInputTarget::Drawable { geometry_type, .. } |
            GeometryInputTarget::GeometryValue { geometry_type, .. } if geometry_type == "point")
    {
        return Err(Error::InvalidArgument);
    }
    let (x, y) = crate::evaluation::geometry_value_runtime::point_from_input_target(
        &member, state, None, None,
    )
    .ok_or(Error::CollectionIndexUnavailable)?;
    Ok(Target::GeometryValuePoint { x, y })
}

fn geometry_type_name(geometry_type: &super::super::types::GeometryInterfaceType) -> String {
    match geometry_type {
        super::super::types::GeometryInterfaceType::Point => "point",
        super::super::types::GeometryInterfaceType::Line => "line",
        super::super::types::GeometryInterfaceType::Path => "path",
    }
    .to_owned()
}

pub(crate) fn capture_selected_geometry_collection_target(
    target: &GeometryInputTarget,
    state: &EvaluationState,
    resolver: &dyn ScalarDocumentBindingResolver,
) -> Option<GeometryInputTarget> {
    capture_geometry_collection_target(target, state, resolver, &mut HashSet::new())
}

fn capture_geometry_collection_target(
    target: &GeometryInputTarget,
    state: &EvaluationState,
    resolver: &dyn ScalarDocumentBindingResolver,
    seen: &mut HashSet<GeometryValueOccurrence>,
) -> Option<GeometryInputTarget> {
    if let GeometryInputTarget::Drawable {
        element_id,
        geometry_type,
        point_key,
        stage_path,
    } = target
    {
        let captured_id = resolver
            .capture_drawable_element_id(element_id)
            .into_owned();
        return Some(GeometryInputTarget::Drawable {
            element_id: captured_id,
            geometry_type: geometry_type.clone(),
            point_key: point_key.clone(),
            stage_path: stage_path.clone(),
        });
    }
    let GeometryInputTarget::GeometryValue {
        occurrence,
        point_key: None,
        stage_path,
        ..
    } = target
    else {
        return clone_geometry_input_target(target);
    };
    if stage_path
        .as_ref()
        .is_some_and(|path| path.iter().any(|prefix| prefix != "final"))
    {
        return clone_geometry_input_target(target);
    }
    let Some(entry) = state.lazy_geometry_value_programs.get(occurrence) else {
        return clone_geometry_input_target(target);
    };
    let construction = entry.get("construction")?;
    if construction.get("kind").and_then(Value::as_str) == Some("coordinate") {
        // The current producer frame owns the canonical scalar bindings;
        // freeze its numeric coordinate before retiring that frame.
        let evaluate = |component: &str| -> Result<f64, String> {
            let unavailable = || "evaluation-geometry-value-unavailable".to_owned();
            let expression = crate::evaluation::scalars::validate_typed_expression_payload(
                construction.get(component).ok_or_else(unavailable)?,
            )
            .map_err(|_| unavailable())?;
            match evaluate_document_typed_expression(&expression, resolver, state, None) {
                ScalarEvaluation::Ok {
                    value: ScalarValue::Number(value),
                    ..
                } if value.is_finite() => Ok(value),
                ScalarEvaluation::Error { issue_code, .. } => Err(issue_code),
                _ => Err(unavailable()),
            }
        };
        let coordinate = evaluate("x").and_then(|x| evaluate("y").map(|y| (x, y)));
        return Some(match coordinate {
            Ok((x, y)) => GeometryInputTarget::Coordinate {
                anchor: serde_json::json!({"mode":"coordinate", "x":x, "y":y}),
            },
            Err(issue_code) => GeometryInputTarget::CapturedUnavailable {
                geometry_type: "point".to_owned(),
                issue_code,
            },
        });
    }
    if construction.get("kind").and_then(Value::as_str) == Some("reference")
        && construction.pointer("/target/kind").and_then(Value::as_str)
            == Some("forGroupOccurrence")
    {
        let target = construction.get("target")?;
        let index = target
            .get("index")
            .filter(|value| !value.is_null())
            .map(crate::evaluation::scalars::validate_typed_expression_payload)
            .transpose()
            .ok()?;
        let element_id =
            crate::evaluation::scalar_expression_runtime::for_group_occurrence_element_id(
                state,
                resolver,
                target.get("templateElementId")?.as_str()?,
                index.as_ref(),
                target.get("targetSourceOrder")?.as_f64()?,
                None,
                None,
            )
            .ok()?;
        return Some(GeometryInputTarget::Drawable {
            element_id,
            geometry_type: target.get("geometryType")?.as_str()?.to_owned(),
            point_key: target
                .get("pointKey")
                .and_then(Value::as_str)
                .map(ToOwned::to_owned),
            stage_path: target
                .get("stagePath")
                .and_then(Value::as_array)
                .and_then(|parts| {
                    parts
                        .iter()
                        .map(|part| part.as_str().map(ToOwned::to_owned))
                        .collect::<Option<Vec<_>>>()
                }),
        });
    }
    if construction.get("kind").and_then(Value::as_str) != Some("reference")
        || construction.pointer("/target/kind").and_then(Value::as_str)
            != Some("geometryInputTarget")
    {
        return clone_geometry_input_target(target);
    }
    if !seen.insert(occurrence.clone()) {
        return None;
    }
    let indexed = crate::evaluation::line_geometry_input::decode_target(
        construction.pointer("/target/target")?,
        "captured indexed alias",
    )
    .ok()?;
    let GeometryInputTarget::CollectionIndex {
        point_key,
        collection_value_id,
        index,
        ..
    } = indexed
    else {
        return None;
    };
    let ScalarEvaluation::Ok {
        value: ScalarValue::Number(index),
        ..
    } = evaluate_document_typed_expression(&index, resolver, state, None)
    else {
        return None;
    };
    if !index.is_finite() || index < 0.0 || index.fract() != 0.0 {
        return None;
    }
    let (selected, bindings) =
        crate::evaluation::line_geometry_input::resolve_geometry_collection_endpoint_member(
            state,
            resolver,
            &collection_value_id,
            index as usize,
            None,
        )
        .ok()?;
    let captured = crate::evaluation::scalar_expression_runtime::with_collection_lexical_bindings(
        state,
        &bindings,
        || capture_geometry_collection_target(&selected, state, resolver, seen),
    );
    seen.remove(occurrence);
    captured.and_then(|target| {
        crate::evaluation::line_geometry_input::project_selected_collection_point(target, point_key)
            .ok()
    })
}

fn capture_geometry_collection_node(
    node: &GeometryInputCollectionNode,
    nodes: &HashMap<String, std::sync::Arc<GeometryInputCollectionNode>>,
    runtime_generation: Option<usize>,
    seen_value_ids: &mut HashSet<String>,
    state: &EvaluationState,
    resolver: &dyn ScalarDocumentBindingResolver,
) -> Option<GeometryInputCollectionNode> {
    match node {
        GeometryInputCollectionNode::CapturedMatch { .. } => clone_geometry_collection_node(node),
        GeometryInputCollectionNode::Leaf { targets } => Some(GeometryInputCollectionNode::Leaf {
            targets: targets
                .iter()
                .map(|target| {
                    capture_geometry_collection_target(target, state, resolver, &mut HashSet::new())
                        .or_else(|| {
                            // Preserve an unavailable member of a present typed
                            // collection; only its consumer can report failure.
                            let geometry_type = match target {
                                GeometryInputTarget::Drawable { geometry_type, .. }
                                | GeometryInputTarget::GeometryValue { geometry_type, .. }
                                | GeometryInputTarget::GeometryValueMap { geometry_type, .. }
                                | GeometryInputTarget::ForGroupOccurrence {
                                    geometry_type, ..
                                }
                                | GeometryInputTarget::CapturedUnavailable {
                                    geometry_type, ..
                                } => geometry_type.clone(),
                                GeometryInputTarget::Coordinate { .. } => "point".to_owned(),
                                _ => return None,
                            };
                            Some(GeometryInputTarget::CapturedUnavailable {
                                geometry_type,
                                issue_code: "evaluation-geometry-value-unavailable".to_owned(),
                            })
                        })
                })
                .collect::<Option<Vec<_>>>()?,
        }),
        GeometryInputCollectionNode::CarryReference {
            collection_value_id,
            ..
        } => {
            if !seen_value_ids.insert(collection_value_id.clone()) {
                return None;
            }
            state.actual_reads.read("binding", collection_value_id);
            let captured = nodes.get(collection_value_id).and_then(|source_node| {
                capture_geometry_collection_node(
                    source_node,
                    nodes,
                    runtime_generation,
                    seen_value_ids,
                    state,
                    resolver,
                )
            });
            seen_value_ids.remove(collection_value_id);
            captured
        }
        GeometryInputCollectionNode::GeometryValueMap {
            source,
            source_statement_id,
            instance_path,
            binder_id,
            geometry_type,
            declared_interface_type,
            program,
            execution_position,
            runtime_generation: existing_generation,
            frame_owner_ids,
        } => {
            let (captured_source, captured_generation) = match source {
                GeometryInputCollectionSource::Scalar {
                    value_id,
                    captured_members,
                } => {
                    if let Some(members) = captured_members {
                        (
                            GeometryInputCollectionSource::Scalar {
                                value_id: value_id.clone(),
                                captured_members: Some(members.clone()),
                            },
                            *existing_generation,
                        )
                    } else {
                        let length = resolver
                            .resolve_collection_length(value_id, state, &mut HashSet::new())
                            .filter(|length| {
                                (0.0..=1000.0).contains(length) && length.fract() == 0.0
                            })? as usize;
                        let members = (0..length)
                            .map(|index| {
                                crate::evaluation::line_geometry_input::range_map_source_member(
                                    value_id,
                                    None,
                                    index,
                                    *execution_position,
                                    resolver,
                                    state,
                                )
                            })
                            .collect::<Result<Vec<_>, _>>()
                            .ok()?;
                        (
                            GeometryInputCollectionSource::Scalar {
                                value_id: value_id.clone(),
                                captured_members: Some(std::sync::Arc::from(members)),
                            },
                            runtime_generation.or(*existing_generation),
                        )
                    }
                }
                GeometryInputCollectionSource::Value(value_id) => {
                    if !seen_value_ids.insert(value_id.clone()) {
                        return None;
                    }
                    state.actual_reads.read("binding", value_id);
                    let captured = nodes.get(value_id).and_then(|source_node| {
                        capture_geometry_collection_node(
                            source_node,
                            nodes,
                            None,
                            seen_value_ids,
                            state,
                            resolver,
                        )
                    });
                    seen_value_ids.remove(value_id);
                    (
                        GeometryInputCollectionSource::Node(std::sync::Arc::new(captured?)),
                        runtime_generation.or(*existing_generation),
                    )
                }
                // A Node source is already an immutable, captured generation.
                // Re-labeling it at the new carry commit can make two carries
                // that share one map expression reuse the same occurrence ID.
                GeometryInputCollectionSource::Node(node) => (
                    GeometryInputCollectionSource::Node(node.clone()),
                    *existing_generation,
                ),
            };
            Some(GeometryInputCollectionNode::GeometryValueMap {
                source: captured_source,
                source_statement_id: source_statement_id.clone(),
                instance_path: instance_path.clone(),
                binder_id: binder_id.clone(),
                geometry_type: geometry_type.clone(),
                declared_interface_type: declared_interface_type.clone(),
                program: program.clone(),
                execution_position: *execution_position,
                runtime_generation: captured_generation,
                frame_owner_ids: frame_owner_ids.clone(),
            })
        }
        GeometryInputCollectionNode::If {
            condition,
            source_order,
            then_branch,
            else_branch,
        } => {
            let ScalarEvaluation::Ok {
                value: ScalarValue::Boolean(selected),
                ..
            } = evaluate_document_typed_expression(condition, resolver, state, Some(*source_order))
            else {
                return None;
            };
            capture_geometry_collection_node(
                if selected { then_branch } else { else_branch },
                nodes,
                runtime_generation,
                seen_value_ids,
                state,
                resolver,
            )
        }
        GeometryInputCollectionNode::Match {
            scrutinee,
            source_order,
            arms,
            scalar_binder_id,
            ..
        } => {
            let (label, bindings) =
                crate::evaluation::line_geometry_input::geometry_collection_match_selection(
                    evaluate_document_typed_expression(
                        scrutinee,
                        resolver,
                        state,
                        Some(*source_order),
                    ),
                    scalar_binder_id.as_deref(),
                )
                .ok()?;
            let (_, branch) = arms.iter().find(|(candidate, _)| candidate == &label)?;
            let captured =
                crate::evaluation::scalar_expression_runtime::with_collection_lexical_bindings(
                    state,
                    &bindings,
                    || {
                        capture_geometry_collection_node(
                            branch,
                            nodes,
                            runtime_generation,
                            seen_value_ids,
                            state,
                            resolver,
                        )
                    },
                )?;
            Some(if bindings.is_empty() {
                captured
            } else {
                GeometryInputCollectionNode::CapturedMatch {
                    bindings,
                    branch: Box::new(captured),
                }
            })
        }
        GeometryInputCollectionNode::Coalesce {
            left_branch,
            right_branch,
        } => {
            let left = capture_geometry_collection_node(
                left_branch,
                nodes,
                runtime_generation,
                seen_value_ids,
                state,
                resolver,
            )?;
            if matches!(left, GeometryInputCollectionNode::None) {
                capture_geometry_collection_node(
                    right_branch,
                    nodes,
                    runtime_generation,
                    seen_value_ids,
                    state,
                    resolver,
                )
            } else {
                Some(left)
            }
        }
        _ => clone_geometry_collection_node(node),
    }
}

fn clone_geometry_collection_node(
    node: &GeometryInputCollectionNode,
) -> Option<GeometryInputCollectionNode> {
    match node {
        GeometryInputCollectionNode::CapturedMatch { bindings, branch } => {
            Some(GeometryInputCollectionNode::CapturedMatch {
                bindings: bindings.clone(),
                branch: Box::new(clone_geometry_collection_node(branch)?),
            })
        }
        GeometryInputCollectionNode::None => Some(GeometryInputCollectionNode::None),
        GeometryInputCollectionNode::Leaf { targets } => Some(GeometryInputCollectionNode::Leaf {
            targets: targets
                .iter()
                .map(clone_geometry_input_target)
                .collect::<Option<Vec<_>>>()?,
        }),
        GeometryInputCollectionNode::CarryReference {
            collection_value_id,
            geometry_type,
        } => Some(GeometryInputCollectionNode::CarryReference {
            collection_value_id: collection_value_id.clone(),
            geometry_type: geometry_type.clone(),
        }),
        GeometryInputCollectionNode::GeometryValueMap {
            source,
            source_statement_id,
            instance_path,
            binder_id,
            geometry_type,
            declared_interface_type,
            program,
            execution_position,
            runtime_generation,
            frame_owner_ids,
        } => Some(GeometryInputCollectionNode::GeometryValueMap {
            source: match source {
                GeometryInputCollectionSource::Scalar {
                    value_id,
                    captured_members,
                } => GeometryInputCollectionSource::Scalar {
                    value_id: value_id.clone(),
                    captured_members: captured_members.clone(),
                },
                GeometryInputCollectionSource::Value(value_id) => {
                    GeometryInputCollectionSource::Value(value_id.clone())
                }
                GeometryInputCollectionSource::Node(node) => {
                    GeometryInputCollectionSource::Node(node.clone())
                }
            },
            source_statement_id: source_statement_id.clone(),
            instance_path: instance_path.clone(),
            binder_id: binder_id.clone(),
            geometry_type: geometry_type.clone(),
            declared_interface_type: declared_interface_type.clone(),
            program: program.clone(),
            execution_position: *execution_position,
            runtime_generation: *runtime_generation,
            frame_owner_ids: frame_owner_ids.clone(),
        }),
        GeometryInputCollectionNode::If { .. }
        | GeometryInputCollectionNode::Match { .. }
        | GeometryInputCollectionNode::Coalesce { .. } => None,
    }
}

fn clone_geometry_input_target(target: &GeometryInputTarget) -> Option<GeometryInputTarget> {
    match target {
        GeometryInputTarget::CapturedUnavailable {
            geometry_type,
            issue_code,
        } => Some(GeometryInputTarget::CapturedUnavailable {
            geometry_type: geometry_type.clone(),
            issue_code: issue_code.clone(),
        }),
        GeometryInputTarget::RangeNumber(value) => Some(GeometryInputTarget::RangeNumber(*value)),
        GeometryInputTarget::Drawable {
            element_id,
            geometry_type,
            point_key,
            stage_path,
        } => Some(GeometryInputTarget::Drawable {
            element_id: element_id.clone(),
            geometry_type: geometry_type.clone(),
            point_key: point_key.clone(),
            stage_path: stage_path.clone(),
        }),
        GeometryInputTarget::GeometryValue {
            occurrence,
            geometry_type,
            point_key,
            stage_path,
        } => Some(GeometryInputTarget::GeometryValue {
            occurrence: occurrence.clone(),
            geometry_type: geometry_type.clone(),
            point_key: point_key.clone(),
            stage_path: stage_path.clone(),
        }),
        GeometryInputTarget::Coordinate { anchor } => Some(GeometryInputTarget::Coordinate {
            anchor: anchor.clone(),
        }),
        GeometryInputTarget::GeometryValueMap {
            occurrence,
            binder_id,
            geometry_type,
            point_key,
            source,
            program,
            execution_position,
            declared_interface_type,
        } => Some(GeometryInputTarget::GeometryValueMap {
            occurrence: occurrence.clone(),
            binder_id: binder_id.clone(),
            geometry_type: geometry_type.clone(),
            point_key: point_key.clone(),
            source: Box::new(clone_geometry_input_target(source)?),
            program: program.clone(),
            execution_position: *execution_position,
            declared_interface_type: declared_interface_type.clone(),
        }),
        GeometryInputTarget::ForGroupOccurrence { .. }
        | GeometryInputTarget::CollectionValue { .. }
        | GeometryInputTarget::CollectionIndex { .. } => None,
    }
}

pub(crate) struct ForGroupExecutionBindingResolver<'resolver, 'program, 'environment> {
    resolver: &'resolver ScalarMutationResolver<'program>,
    environment: &'environment ForGroupExecutionEnvironment<ScalarEvaluation>,
}

struct ForGroupExecutionBindingResolverWithLocals<
    'resolver,
    'base,
    'program,
    'environment,
    'bindings,
> {
    resolver: &'resolver ForGroupExecutionBindingResolver<'base, 'program, 'environment>,
    local_bindings: &'bindings HashMap<String, ScalarEvaluation>,
}

impl ForGroupExecutionBindingResolverWithLocals<'_, '_, '_, '_, '_> {
    fn visible_bindings(&self) -> HashMap<String, ScalarEvaluation> {
        let mut bindings = self.resolver.visible_bindings();
        bindings.extend(self.local_bindings.clone());
        bindings
    }
}

impl ForGroupExecutionBindingResolver<'_, '_, '_> {
    fn visible_bindings(&self) -> HashMap<String, ScalarEvaluation> {
        self.environment
            .visible_bindings()
            .into_iter()
            .map(|(binding_id, value)| (binding_id, scalar_evaluation_for_loop_read(value)))
            .collect()
    }
}

impl ScalarDocumentBindingResolver
    for ForGroupExecutionBindingResolverWithLocals<'_, '_, '_, '_, '_>
{
    fn select_record_iteration_source(
        &self,
        id: &str,
        state: &EvaluationState,
        bindings: &HashMap<BindingId, ScalarEvaluation>,
    ) -> Option<CollectionCarrySnapshot> {
        let mut locals = self.visible_bindings();
        locals.extend(bindings.clone());
        self.resolver
            .resolver
            .select_record_iteration_source_with_bindings(id, state, &locals)
    }

    fn current_geometry_element_id(&self, template_id: &str) -> Option<String> {
        self.resolver.current_geometry_element_id(template_id)
    }
    fn defer_geometry_materialization(
        &self,
        demand: crate::evaluation::scalars::geometry_builtin_runtime::GeometryMaterializationDemand,
    ) {
        self.resolver.defer_geometry_materialization(demand);
    }
    fn has_geometry_materialization_demand(&self) -> bool {
        self.resolver.has_geometry_materialization_demand()
    }
    fn take_geometry_materialization_demand(
        &self,
    ) -> Option<crate::evaluation::scalars::geometry_builtin_runtime::GeometryMaterializationDemand>
    {
        self.resolver.take_geometry_materialization_demand()
    }

    fn resolve_binding(&self, binding_id: &str, state: &EvaluationState) -> ScalarEvaluation {
        self.local_bindings
            .get(binding_id)
            .cloned()
            .unwrap_or_else(|| self.resolver.resolve_binding(binding_id, state))
    }

    fn resolve_collection_index(
        &self,
        collection_value_id: &str,
        index: f64,
        element_type: &ScalarType,
        collection_length: Option<f64>,
        _target_source_order: f64,
        state: &EvaluationState,
    ) -> ScalarEvaluation {
        let local_bindings = self.visible_bindings();
        self.resolver
            .resolver
            .resolve_collection_index_with_bindings(
                collection_value_id,
                index,
                element_type,
                collection_length,
                state,
                &local_bindings,
                None,
            )
    }

    fn resolve_collection_length(
        &self,
        collection_value_id: &str,
        state: &EvaluationState,
        seen: &mut std::collections::HashSet<String>,
    ) -> Option<f64> {
        let local_bindings = self.visible_bindings();
        self.resolver
            .resolver
            .resolve_collection_length_with_bindings(
                collection_value_id,
                state,
                seen,
                &local_bindings,
                None,
            )
            .ok()
            .flatten()
    }

    fn resolve_collection_length_evaluation(
        &self,
        collection_value_id: &str,
        state: &EvaluationState,
        seen: &mut std::collections::HashSet<String>,
    ) -> Result<Option<f64>, ScalarEvaluation> {
        let local_bindings = self.visible_bindings();
        self.resolver
            .resolver
            .resolve_collection_length_with_bindings(
                collection_value_id,
                state,
                seen,
                &local_bindings,
                None,
            )
    }

    fn resolve_optional_collection_member(
        &self,
        target: &super::super::types::ScalarExpressionResolvedOptionalMemberTarget,
        r#type: &ScalarType,
        state: &EvaluationState,
    ) -> ScalarEvaluation {
        let local_bindings = self.visible_bindings();
        self.resolver
            .resolver
            .resolve_optional_collection_member_with_bindings(
                target,
                r#type,
                state,
                &local_bindings,
                None,
                None,
            )
    }
}

fn scalar_evaluation_for_loop_read(read: LoopRead<ScalarEvaluation>) -> ScalarEvaluation {
    match read {
        LoopRead::Iteration(value) => ScalarEvaluation::Ok {
            r#type: ScalarType::Number,
            value: super::super::types::ScalarValue::Number(value),
        },
        LoopRead::TypedIteration(value) | LoopRead::Slot(value) => value,
    }
}

impl ScalarDocumentBindingResolver for ForGroupExecutionBindingResolver<'_, '_, '_> {
    fn resolve_generic_record_fields(
        &self,
        owner: &str,
        index: f64,
        state: &EvaluationState,
    ) -> Vec<(BindingId, ScalarEvaluation)> {
        self.resolver.resolve_generic_record_fields_with_bindings(
            owner,
            index,
            state,
            &self.visible_bindings(),
        )
    }

    fn loop_member_binder_matches(&self, owner: &str, binder: &str) -> bool {
        self.resolver.loop_member_binder_matches(owner, binder)
    }

    fn capture_loop_member_record(&self, owner: &str) -> Option<CollectionCarrySnapshot> {
        self.resolver.captured_loop_member_record(owner)
    }
    fn resolve_loop_member_record_field(
        &self,
        snapshot: &CollectionCarrySnapshot,
        path: &[(String, usize)],
        r#type: &ScalarType,
        state: &EvaluationState,
    ) -> ScalarEvaluation {
        self.resolver
            .captured_loop_member_record_field(snapshot, path, r#type, state)
    }

    fn select_record_iteration_source(
        &self,
        id: &str,
        state: &EvaluationState,
        bindings: &HashMap<BindingId, ScalarEvaluation>,
    ) -> Option<CollectionCarrySnapshot> {
        let mut locals = self.visible_bindings();
        locals.extend(bindings.clone());
        self.resolver
            .select_record_iteration_source_with_bindings(id, state, &locals)
    }

    fn current_geometry_element_id(&self, template_id: &str) -> Option<String> {
        self.resolver
            .active_frame_geometry_ids
            .get(template_id)
            .cloned()
    }
    fn defer_geometry_materialization(
        &self,
        demand: crate::evaluation::scalars::geometry_builtin_runtime::GeometryMaterializationDemand,
    ) {
        self.resolver.defer_geometry_materialization(demand);
    }
    fn has_geometry_materialization_demand(&self) -> bool {
        self.resolver.has_geometry_materialization_demand()
    }
    fn take_geometry_materialization_demand(
        &self,
    ) -> Option<crate::evaluation::scalars::geometry_builtin_runtime::GeometryMaterializationDemand>
    {
        self.resolver.take_geometry_materialization_demand()
    }

    fn resolve_binding(&self, binding_id: &str, state: &EvaluationState) -> ScalarEvaluation {
        self.environment
            .read(binding_id)
            .map(scalar_evaluation_for_loop_read)
            .unwrap_or_else(|| {
                if self.environment.is_retained() {
                    ScalarEvaluation::Error {
                        r#type: ScalarType::Number,
                        issue_code: "evaluation-binding-unavailable".into(),
                        binding_id: Some(binding_id.into()),
                        context: None,
                    }
                } else {
                    self.resolver.resolve(binding_id, state)
                }
            })
    }

    fn resolve_collection_index(
        &self,
        collection_value_id: &str,
        index: f64,
        element_type: &ScalarType,
        collection_length: Option<f64>,
        _target_source_order: f64,
        state: &EvaluationState,
    ) -> ScalarEvaluation {
        // A nested statement-for reads its source through these accessors.
        // Preserve the current frame for conditional selectors and members,
        // just as expression evaluation and carry snapshot capture do.
        self.resolver.resolve_collection_index_with_bindings(
            collection_value_id,
            index,
            element_type,
            collection_length,
            state,
            &self.visible_bindings(),
            None,
        )
    }

    fn resolve_collection_length(
        &self,
        collection_value_id: &str,
        state: &EvaluationState,
        seen: &mut std::collections::HashSet<String>,
    ) -> Option<f64> {
        self.resolve_collection_length_evaluation(collection_value_id, state, seen)
            .ok()
            .flatten()
    }

    fn resolve_collection_length_evaluation(
        &self,
        collection_value_id: &str,
        state: &EvaluationState,
        seen: &mut std::collections::HashSet<String>,
    ) -> Result<Option<f64>, ScalarEvaluation> {
        let local_bindings = self.visible_bindings();
        self.resolver.resolve_collection_length_with_bindings(
            collection_value_id,
            state,
            seen,
            &local_bindings,
            None,
        )
    }

    fn resolve_optional_collection_member(
        &self,
        target: &super::super::types::ScalarExpressionResolvedOptionalMemberTarget,
        r#type: &ScalarType,
        state: &EvaluationState,
    ) -> ScalarEvaluation {
        self.resolver
            .resolve_optional_collection_member_with_bindings(
                target,
                r#type,
                state,
                &self.visible_bindings(),
                None,
                None,
            )
    }
}

struct ForGroupExecutionEvaluationEnvironment<'a, 'b> {
    resolver: &'a ScalarMutationResolver<'a>,
    environment: &'b ForGroupExecutionEnvironment<ScalarEvaluation>,
    state: &'b EvaluationState,
    source_order: usize,
    locals: Option<&'b HashMap<String, ScalarEvaluation>>,
}

impl ForGroupExecutionEvaluationEnvironment<'_, '_> {
    // Both generated-target lookups evaluate the typed ordinal again. The
    // ordinal must see the same frame and locals as direct scalar reads.
    fn with_frame_index_resolver<R>(
        &self,
        lookup: impl FnOnce(&dyn ScalarDocumentBindingResolver) -> R,
    ) -> R {
        let iteration = self.resolver.for_group_binding_resolver(self.environment);
        match &self.locals {
            Some(local_bindings) => lookup(&ForGroupExecutionBindingResolverWithLocals {
                resolver: &iteration,
                local_bindings,
            }),
            None => lookup(&iteration),
        }
    }
}

impl ScalarEvaluationEnvironment for ForGroupExecutionEvaluationEnvironment<'_, '_> {
    fn lookup_loop_member(
        &self,
        target: &crate::evaluation::loop_member_runtime::LoopMemberRuntimeTarget,
        projection: &crate::evaluation::loop_member_runtime::LoopMemberProjection,
        ordinal: Option<usize>,
        r#type: &ScalarType,
    ) -> ScalarEvaluation {
        let resolver = ForGroupExecutionBindingResolver {
            resolver: self.resolver,
            environment: self.environment,
        };
        crate::evaluation::loop_member_runtime::lookup_scalar(
            self.state, &resolver, target, projection, ordinal, r#type,
        )
    }

    fn has_deferred_binding(&self) -> bool {
        self.resolver.has_geometry_materialization_demand()
    }
    fn defer_geometry_materialization(
        &self,
        demand: crate::evaluation::scalars::geometry_builtin_runtime::GeometryMaterializationDemand,
    ) {
        self.resolver.defer_geometry_materialization(demand);
    }
    fn lookup_geometry_collection_endpoint_target(
        &self,
        endpoint: &super::super::types::TypedBuiltinArgument,
        index: f64,
    ) -> Result<
        super::super::geometry_builtin_runtime::GeometryBuiltinRuntimeTarget,
        super::super::geometry_builtin_runtime::GeometryBuiltinRuntimeError,
    > {
        let resolver = ForGroupExecutionBindingResolver {
            resolver: self.resolver,
            environment: self.environment,
        };
        crate::evaluation::scalar_expression_runtime::resolve_geometry_collection_endpoint_target(
            self.state,
            &resolver,
            endpoint,
            index,
            Some(self.source_order as f64),
            None,
        )
    }

    fn lookup_binding(&self, binding_id: &str) -> ScalarEvaluation {
        self.state.actual_reads.read("binding", binding_id);
        self.locals
            .and_then(|locals| locals.get(binding_id))
            .cloned()
            .or_else(|| {
                self.environment
                    .read(binding_id)
                    .map(scalar_evaluation_for_loop_read)
            })
            .or_else(|| {
                self.state
                    .geometry_match_scalar_bindings
                    .borrow()
                    .get(binding_id)
                    .cloned()
            })
            .unwrap_or_else(|| {
                if self.environment.is_retained() {
                    ScalarEvaluation::Error {
                        r#type: ScalarType::Number,
                        issue_code: "evaluation-binding-unavailable".into(),
                        binding_id: Some(binding_id.into()),
                        context: None,
                    }
                } else {
                    self.resolver.resolve(binding_id, self.state)
                }
            })
    }

    fn lookup_optional_member_in_frame(
        &self,
        target: &super::super::types::ScalarExpressionResolvedOptionalMemberTarget,
        r#type: &ScalarType,
        captures: &[(String, ScalarEvaluation)],
    ) -> ScalarEvaluation {
        use super::super::types::ScalarExpressionResolvedOptionalMemberTarget as Target;
        self.with_frame_index_resolver(|resolver|match target{
            Target::GeometryPresence{..}|Target::GeometryProperty{..} =>
                crate::evaluation::scalar_expression_runtime::lookup_optional_geometry_property_with_captures(
                    self.state,resolver,target,r#type,Some(self.source_order as f64),captures
                ),
            Target::CollectionLength{..}|Target::RecordField{..} =>
                resolver.resolve_optional_collection_member(target,r#type,self.state),
        })
    }
    fn lookup_optional_member(
        &self,
        target: &super::super::types::ScalarExpressionResolvedOptionalMemberTarget,
        r#type: &ScalarType,
    ) -> ScalarEvaluation {
        self.lookup_optional_member_in_frame(target, r#type, &[])
    }

    fn lookup_collection_index(
        &self,
        collection_value_id: &str,
        index: f64,
        element_type: &ScalarType,
        collection_length: Option<f64>,
        target_source_order: f64,
    ) -> ScalarEvaluation {
        if target_source_order >= self.source_order as f64 {
            return ScalarEvaluation::Error {
                r#type: element_type.clone(),
                issue_code: "evaluation-collection-index-unavailable".to_owned(),
                binding_id: None,
                context: None,
            };
        }
        let local_bindings = self
            .environment
            .visible_bindings()
            .into_iter()
            .map(|(binding_id, value)| (binding_id, scalar_evaluation_for_loop_read(value)))
            .collect::<HashMap<_, _>>();
        self.resolver.resolve_collection_index_with_bindings(
            collection_value_id,
            index,
            element_type,
            collection_length,
            self.state,
            &local_bindings,
            None,
        )
    }

    fn lookup_collection_length(&self, collection_value_id: &str) -> Option<f64> {
        let local_bindings = self
            .environment
            .visible_bindings()
            .into_iter()
            .map(|(binding_id, value)| (binding_id, scalar_evaluation_for_loop_read(value)))
            .collect::<HashMap<_, _>>();
        self.resolver
            .resolve_collection_length_with_bindings(
                collection_value_id,
                self.state,
                &mut HashSet::new(),
                &local_bindings,
                None,
            )
            .ok()
            .flatten()
    }

    fn lookup_collection_length_evaluation(
        &self,
        collection_value_id: &str,
    ) -> Result<Option<f64>, ScalarEvaluation> {
        let local_bindings = self
            .environment
            .visible_bindings()
            .into_iter()
            .map(|(binding_id, value)| (binding_id, scalar_evaluation_for_loop_read(value)))
            .collect::<HashMap<_, _>>();
        self.resolver.resolve_collection_length_with_bindings(
            collection_value_id,
            self.state,
            &mut HashSet::new(),
            &local_bindings,
            None,
        )
    }

    fn lookup_geometry_property(
        &self,
        element_id: &str,
        property: &str,
        target_source_order: f64,
        property_type: &ScalarType,
    ) -> ScalarEvaluation {
        lookup_geometry_property(
            self.state,
            self.resolver
                .active_frame_geometry_ids
                .get(element_id)
                .map(String::as_str)
                .unwrap_or(element_id),
            property,
            target_source_order,
            Some(self.source_order as f64),
            property_type,
        )
    }

    fn lookup_geometry_value_property(
        &self,
        occurrence: &GeometryValueOccurrence,
        point_key: Option<&str>,
        property: &str,
        target_source_order: f64,
        property_type: &ScalarType,
    ) -> ScalarEvaluation {
        lookup_geometry_value_property(
            self.state,
            Some(self.resolver),
            occurrence,
            point_key,
            property,
            target_source_order,
            Some(self.source_order as f64),
            property_type,
        )
    }

    fn lookup_geometry_value_binder_property(
        &self,
        binder_id: &str,
        point_key: Option<&str>,
        property: &str,
        target_source_order: f64,
        property_type: &ScalarType,
    ) -> ScalarEvaluation {
        lookup_geometry_value_binder_property(
            self.state,
            Some(self.resolver),
            binder_id,
            point_key,
            property,
            target_source_order,
            Some(self.source_order as f64),
            property_type,
        )
    }

    fn lookup_for_group_geometry_property(
        &self,
        template_element_id: &str,
        index: Option<&super::super::types::TypedScalarExpression>,
        point_key: Option<&str>,
        stage_path: Option<&[String]>,
        property: &str,
        target_source_order: f64,
        property_type: &ScalarType,
    ) -> ScalarEvaluation {
        self.with_frame_index_resolver(|index_resolver| {
            lookup_for_group_geometry_property(
                self.state,
                index_resolver,
                ForGroupGeometryPropertyRequest {
                    current_element_ids: Some(&self.resolver.active_frame_geometry_ids),
                    template_element_id,
                    index,
                    point_key,
                    stage_path,
                    property,
                    target_source_order,
                    current_source_order: Some(self.source_order as f64),
                    property_type,
                },
            )
        })
    }

    fn lookup_for_group_geometry_property_observed<'node>(
        &self,
        template_element_id: &str,
        index: &'node super::super::types::TypedScalarExpression,
        point_key: Option<&str>,
        stage_path: Option<&[String]>,
        property: &str,
        target_source_order: f64,
        property_type: &ScalarType,
        observer: &mut super::super::expression_evaluator::ExpressionObserver<'node, '_>,
    ) -> ScalarEvaluation {
        self.lookup_frame_geometry_property(
            ForGroupGeometryPropertyRequest {
                current_element_ids: Some(&self.resolver.active_frame_geometry_ids),
                template_element_id,
                index: Some(index),
                point_key,
                stage_path,
                property,
                target_source_order,
                current_source_order: Some(self.source_order as f64),
                property_type,
            },
            Some(observer),
        )
    }

    fn lookup_geometry_builtin_target_observed<'node>(
        &self,
        target: &super::super::types::ScalarExpressionResolvedGeometryTarget,
        index: &'node super::super::types::TypedScalarExpression,
        observe: &mut super::super::expression_evaluator::ExpressionObserver<'node, '_>,
    ) -> Result<
        super::super::geometry_builtin_runtime::GeometryBuiltinRuntimeTarget,
        super::super::geometry_builtin_runtime::GeometryBuiltinRuntimeError,
    > {
        self.with_frame_index_resolver(|resolver|crate::evaluation::scalar_expression_runtime::resolve_for_group_geometry_builtin_target_observed(
            self.state, resolver, self.source_order as f64, target, index, observe))
    }

    fn lookup_geometry_builtin_target(
        &self,
        target: &super::super::types::ScalarExpressionResolvedGeometryTarget,
    ) -> Result<
        super::super::geometry_builtin_runtime::GeometryBuiltinRuntimeTarget,
        super::super::geometry_builtin_runtime::GeometryBuiltinRuntimeError,
    > {
        let lookup = |index_resolver: &dyn ScalarDocumentBindingResolver| {
            resolve_for_group_geometry_builtin_target(
                self.state,
                index_resolver,
                self.source_order as f64,
                target,
            )
        };
        self.with_frame_index_resolver(lookup)
    }
}

impl ForGroupExecutionEvaluationEnvironment<'_, '_> {
    fn lookup_frame_geometry_property<'node>(
        &self,
        request: ForGroupGeometryPropertyRequest<'_, 'node>,
        observer: Option<&mut super::super::expression_evaluator::ExpressionObserver<'node, '_>>,
    ) -> ScalarEvaluation {
        self.with_frame_index_resolver(|index_resolver| {
            lookup_for_group_geometry_property_observed(
                self.state,
                index_resolver,
                request,
                observer,
            )
        })
    }
}
