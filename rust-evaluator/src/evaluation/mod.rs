mod activity;
#[cfg(test)]
mod activity_tests;
#[cfg(test)]
mod bezier_curve_tests;
mod bezier_evaluator;
mod bezier_feature_point_evaluator;
mod bezier_math;
#[cfg(test)]
mod bezier_math_tests;
mod bezier_path;
mod common_tangent_evaluator;
#[cfg(test)]
mod common_tangent_evaluator_tests;
mod conditional_dependency_runtime;
mod control_boolean_runtime;
#[cfg(test)]
mod control_boolean_runtime_tests;
mod corner_radius_evaluator;
mod corner_radius_path;
#[cfg(test)]
mod corner_radius_tests;
mod corner_radius_trim;
#[cfg(any(test, target_arch = "wasm32"))]
mod direct_geometry;
mod division_placement;
mod edge_extend_evaluator;
#[cfg(test)]
mod edge_extend_test_support;
#[cfg(test)]
mod edge_tests;
mod endpoint_move;
mod errors;
#[cfg(test)]
mod extend_trim_tests;
mod extract_path_interval;
#[cfg(test)]
mod extract_path_interval_tests;
mod for_group;
mod for_group_ancestor_reference;
#[cfg(test)]
mod for_group_ancestor_reference_tests;
mod for_group_execution_runtime;
mod schedule_journal;
pub use schedule_journal::NativeScheduleReceipt;
mod for_group_generic_runtime;
#[cfg(test)]
mod for_group_generic_runtime_tests;
#[cfg(test)]
mod for_group_tests;
mod generated_legacy_range_inspection;
mod generated_occurrence_input_inspection;
mod generated_ordinal_rows;
mod generated_read_availability;
mod geometry_collection_authority;
mod geometry_value_kernels;
mod geometry_value_runtime;
#[cfg(test)]
mod geometry_value_runtime_tests;
mod groups;
mod image_evaluator;
#[cfg(test)]
mod image_evaluator_tests;
#[cfg(test)]
mod incomplete_numeric_expression_tests;
mod intersection_point_evaluator;
#[cfg(test)]
mod intersection_point_tests;
mod joined_path_evaluator;
#[cfg(test)]
mod joined_path_tests;
mod line_copy_geometry;
mod line_copy_move_evaluator;
#[cfg(test)]
mod line_copy_move_tests;
mod line_division_point_evaluator;
#[cfg(test)]
mod line_evaluator_tests;
mod line_evaluators;
mod line_geometry_input;
mod line_intersections;
mod line_path;
#[cfg(test)]
mod line_path_tests;
mod line_tangent_offset_point_evaluator;
#[cfg(test)]
mod line_tangent_offset_point_tests;
mod line_transform;
mod local_loop_inspection;
mod loop_member_runtime;
#[cfg(test)]
mod materialized_tests;
mod math;
mod module_demand;
mod numeric_binding_runtime;
mod numeric_expression;
mod offset_bezier;
#[cfg(test)]
mod offset_derived_oracle_tests;
mod offset_joins;
mod offset_line_evaluator;
#[cfg(test)]
mod offset_line_tests;
mod offset_paths;
mod offset_projection;
mod offset_source_segments;
mod offset_types;
mod path_reverse_evaluator;
#[cfg(test)]
mod path_reverse_evaluator_tests;
mod path_reverse_geometry;
#[cfg(test)]
mod performance_test_support;
#[cfg(test)]
mod performance_tests;
mod point_anchor;
mod point_evaluators;
#[cfg(test)]
mod point_evaluators_tests;
#[cfg(test)]
mod polyline_tests;
mod property_binding_runtime;
#[cfg(test)]
mod property_binding_runtime_tests;
#[cfg(test)]
mod pure_typed_production_performance_tests;
#[cfg(test)]
mod scalar_expression_payload_compat_tests;
mod scalar_expression_runtime;
#[cfg(test)]
mod scalar_program_integration_tests;
#[cfg(test)]
mod scalar_program_performance_tests;
mod scalars;
mod split_line_evaluator;
#[cfg(test)]
mod split_line_tests;
mod tangent_exact_predicates;
mod text_evaluator;
#[cfg(test)]
mod text_evaluator_tests;
mod text_template_runtime;
#[cfg(test)]
mod text_template_runtime_tests;
#[cfg(test)]
mod three_point_arc_line_tests;
mod types;

use std::collections::{HashMap, HashSet};

use serde::Deserialize;
use serde_json::{json, Value};

use activity::{
    effective_activity_by_runtime, effective_drawing_modifier_resolution_by_runtime,
    effective_drawing_modifier_runtime_by_element_id, effective_drawing_modifier_stroke_by_runtime,
};
use bezier_evaluator::{evaluate_bezier_curve, evaluate_bezier_curve_with_legacy_observation};
use bezier_feature_point_evaluator::{evaluate_bezier_bulge_point, evaluate_bezier_extreme_point};
use common_tangent_evaluator::evaluate_common_tangent_line;
use conditional_dependency_runtime::{
    branch_for_controller_value, decode_conditional_dependency_graph, encode_identity_tuple,
    geometry_value_endpoint_id, local_module_binding_prefix, ConditionalDependencyGraph,
    DependencyScheduledBindingReadiness,
};
use control_boolean_runtime::{
    evaluate_scalar_expression_with_document_resolver, resolve_conditional_group_condition,
};
use corner_radius_evaluator::evaluate_corner_radius_arc_line;
use edge_extend_evaluator::{
    evaluate_edge, evaluate_edge_with_commit, evaluate_extend_trim,
    evaluate_extend_trim_with_commit,
};
use errors::geometry_error;
use for_group::{
    for_group_template_descendant_ids, iteration_local_variables, prepare_for_group_iterations,
};
use for_group_execution_runtime::ForGroupExecutionRuntime;
use for_group_generic_runtime::GenericForGroupRuntime;
use groups::{effective_element_ids, group_state_by_element_id};
use image_evaluator::evaluate_image;
use intersection_point_evaluator::evaluate_intersection_point;
use joined_path_evaluator::evaluate_joined_path;
use line_copy_move_evaluator::{
    evaluate_copy_line, evaluate_move, evaluate_move_with_commit, evaluate_symmetric_copy_line,
    evaluate_symmetric_move, evaluate_symmetric_move_with_commit,
};
use line_division_point_evaluator::evaluate_line_division_point;
use line_evaluators::{
    evaluate_angle_length_line, evaluate_arc_line, evaluate_line,
    evaluate_line_with_legacy_observation, evaluate_polyline,
    evaluate_polyline_with_legacy_observation, evaluate_three_point_arc_line,
};
use line_geometry_input::{
    decode_geometry_collection_nodes, decode_geometry_input_targets,
    materialize_geometry_input_targets, materialize_geometry_input_targets_for_runtime,
    resolve_geometry_input_target, GeometryInputTargets,
};
use line_intersections::is_self_intersecting_closed_path;
use line_tangent_offset_point_evaluator::evaluate_line_tangent_offset_point;
use numeric_binding_runtime::{
    apply_numeric_bindings, apply_numeric_bindings_at_recipe_position,
    apply_numeric_bindings_for_drawable_inspection, apply_numeric_bindings_for_legacy_observation,
    apply_numeric_bindings_for_transformation_inspection, apply_numeric_bindings_in_frame,
    validate_scoped_numeric_bindings_payload, LegacyNumericBindingSelection,
    LegacyNumericBindingSelectionKind, ValidatedNumericBinding,
};
use numeric_expression::{
    evaluate_numeric_or_push, numeric_value, LegacyNumericObservation, LegacyNumericSelection,
};
use offset_line_evaluator::evaluate_offset_line;
use path_reverse_evaluator::evaluate_path_reverse;
use point_anchor::{point_from_geometry, resolve_derived_point};
use point_evaluators::{
    evaluate_division_point, evaluate_free_point, evaluate_free_point_with_legacy_observation,
    evaluate_offset_point, evaluate_polar_offset_point, FreePointAxis,
};
use property_binding_runtime::{
    apply_gate_bindings, apply_property_bindings, apply_property_bindings_for_inspection,
    PropertyInspectionObservation,
};
use scalars::inspection::{
    bounded_published_value, drawable_provenance, DrawableNumericInspectionSelector,
    DrawablePropertyInspectionSelector, InspectionFrame, InspectionMode, InspectionSelector,
    TextRawNumericInspectionSelector, TransformationNumericInspectionSelector,
};
use scalars::{
    validate_binding_versions_payload, validate_condition_expressions_payload,
    validate_property_bindings_payload, validate_scalar_program_for_inspection,
    validate_scalar_program_payload, validate_text_property_bindings_payload,
    validate_text_templates_payload, validate_typed_expression_payload, DependencyBindingSchedule,
    ForGroupExecutionRunOutcome, ForGroupExecutionStatement, GeometryValueReleaseContext,
    ScalarBindingResolver, ScalarDocumentBindingResolver, ScalarEvaluation, ScalarMutationResolver,
    ScalarValue, TypedScalarExpression, ValidatedBindingVersions, ValidatedConditionExpression,
    ValidatedPropertyBinding, ValidatedScalarProgram, ValidatedTextTemplate,
};
use split_line_evaluator::evaluate_split_line;
use text_evaluator::{evaluate_text, TextTemplateContext};
use types::{
    element_display_name, element_id, element_name, element_type, insert_geometry, DependencyError,
    EffectiveDrawingModifierStroke, ElementId, EvaluationState, EvaluationWarning,
    GeometryInputTarget, GeometryMutationExecution, GeometryValueOccurrence,
    ModuleLoopMaterializationCensus,
};
pub use types::{EvaluationCommandError, EvaluationInput, EvaluationPayload};

#[cfg(test)]
#[derive(Clone, Debug, Default)]
pub(super) struct Issue1519StageProbeMetrics {
    pub(super) capture_calls: u64,
    pub(super) capture_elapsed_ns: u64,
    pub(super) snapshot_inspections: u64,
    pub(super) uncaptured_snapshot_inspections: u64,
    pub(super) irrelevant_snapshot_inspections: u64,
    pub(super) irrelevant_uncaptured_snapshot_inspections: u64,
    pub(super) snapshot_index_build_elapsed_ns: u64,
    pub(super) snapshot_index_build_snapshot_visits: u64,
    pub(super) snapshot_index_build_descendant_id_visits: u64,
    pub(super) descendant_completion_id_visits: u64,
    pub(super) descendant_completion_checks: u64,
    pub(super) readiness_calls: u64,
    pub(super) readiness_elapsed_ns: u64,
    pub(super) candidate_binding_ids_total: u64,
    pub(super) candidate_binding_ids_max_per_call: u64,
    pub(super) candidate_version_entries_scanned: u64,
    pub(super) candidate_duplicate_ids_total: u64,
    pub(super) candidate_duplicate_ids_max_per_call: u64,
    pub(super) candidate_selection_builds: u64,
    pub(super) candidate_selection_cache_hits: u64,
    pub(super) candidate_empty_projection_shortcuts: u64,
    pub(super) candidate_ids_built_total: u64,
    pub(super) candidate_ids_reused_total: u64,
    pub(super) repeated_input_version_entries_scanned: u64,
    pub(super) repeated_input_candidate_ids_rebuilt: u64,
    pub(super) candidate_construction_elapsed_ns: u64,
    pub(super) readiness_query_elapsed_ns: u64,
    pub(super) ready_binding_ids_total: u64,
    pub(super) ready_binding_ids_max_per_call: u64,
    pub(super) readiness_source_order_changes: u64,
    pub(super) readiness_distinct_source_orders: u64,
    pub(super) readiness_early_eligibility_changes: u64,
    pub(super) readiness_execution_position_eligibility_changes: u64,
    pub(super) readiness_repeated_candidate_input_states: u64,
    pub(super) readiness_repeated_input_candidate_mismatches: u64,
    pub(super) readiness_repeated_input_ready_outputs_unchanged: u64,
    pub(super) readiness_repeated_input_ready_outputs_changed: u64,
    last_readiness_source_order: Option<usize>,
    seen_readiness_source_orders: HashSet<usize>,
    last_readiness_early_eligibility: Option<HashSet<String>>,
    last_readiness_execution_position_ids: Option<HashSet<String>>,
    last_readiness_candidate_ids: Option<Vec<String>>,
    last_readiness_ready_ids: Option<HashSet<String>>,
}

#[cfg(test)]
std::thread_local! {
    static ISSUE1519_STAGE_PROBE_ACTIVE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    static ISSUE1519_STAGE_PROBE_METRICS: std::cell::RefCell<Option<Issue1519StageProbeMetrics>> = const { std::cell::RefCell::new(None) };
}

#[cfg(test)]
pub(super) fn issue1519_stage_probe_begin() {
    ISSUE1519_STAGE_PROBE_METRICS.with(|metrics| {
        assert!(
            metrics.borrow().is_none(),
            "#1519 stage probe already active"
        );
        *metrics.borrow_mut() = Some(Issue1519StageProbeMetrics::default());
    });
    ISSUE1519_STAGE_PROBE_ACTIVE.with(|active| active.set(true));
}

#[cfg(test)]
pub(super) fn issue1519_stage_probe_finish() -> Issue1519StageProbeMetrics {
    ISSUE1519_STAGE_PROBE_ACTIVE.with(|active| active.set(false));
    ISSUE1519_STAGE_PROBE_METRICS.with(|metrics| {
        metrics
            .borrow_mut()
            .take()
            .expect("#1519 stage probe was not active")
    })
}

#[cfg(test)]
fn issue1519_stage_probe_is_active() -> bool {
    ISSUE1519_STAGE_PROBE_ACTIVE.with(std::cell::Cell::get)
}

#[cfg(test)]
fn issue1519_elapsed_ns(duration: std::time::Duration) -> u64 {
    duration.as_nanos().min(u64::MAX as u128) as u64
}

#[cfg(test)]
fn issue1519_record_capture(
    elapsed: std::time::Duration,
    snapshot_inspections: u64,
    uncaptured_snapshot_inspections: u64,
    irrelevant_snapshot_inspections: u64,
    irrelevant_uncaptured_snapshot_inspections: u64,
    descendant_completion_id_visits: u64,
    descendant_completion_checks: u64,
) {
    ISSUE1519_STAGE_PROBE_METRICS.with(|metrics| {
        let mut metrics = metrics.borrow_mut();
        let metrics = metrics
            .as_mut()
            .expect("#1519 capture instrumentation without an active probe");
        metrics.capture_calls += 1;
        metrics.capture_elapsed_ns = metrics
            .capture_elapsed_ns
            .saturating_add(issue1519_elapsed_ns(elapsed));
        metrics.snapshot_inspections += snapshot_inspections;
        metrics.uncaptured_snapshot_inspections += uncaptured_snapshot_inspections;
        metrics.irrelevant_snapshot_inspections += irrelevant_snapshot_inspections;
        metrics.irrelevant_uncaptured_snapshot_inspections +=
            irrelevant_uncaptured_snapshot_inspections;
        metrics.descendant_completion_id_visits += descendant_completion_id_visits;
        metrics.descendant_completion_checks += descendant_completion_checks;
    });
}

#[cfg(test)]
fn issue1519_record_snapshot_index_build(
    elapsed: std::time::Duration,
    snapshot_visits: u64,
    descendant_id_visits: u64,
) {
    ISSUE1519_STAGE_PROBE_METRICS.with(|metrics| {
        let mut metrics = metrics.borrow_mut();
        let metrics = metrics
            .as_mut()
            .expect("#1519 snapshot index instrumentation without an active probe");
        metrics.snapshot_index_build_elapsed_ns = metrics
            .snapshot_index_build_elapsed_ns
            .saturating_add(issue1519_elapsed_ns(elapsed));
        metrics.snapshot_index_build_snapshot_visits += snapshot_visits;
        metrics.snapshot_index_build_descendant_id_visits += descendant_id_visits;
    });
}

fn effective_module_snapshot_completion_id(
    state: &EvaluationState,
    descendant_id: &ElementId,
) -> ElementId {
    let mut completion_id = descendant_id.clone();
    let mut parent_id = state
        .elements_by_id
        .get(descendant_id)
        .and_then(|index| state.elements.get(*index))
        .and_then(types::parent_group_id);
    while let Some(current_id) = parent_id {
        let Some(parent) = state
            .elements_by_id
            .get(&current_id)
            .and_then(|index| state.elements.get(*index))
        else {
            break;
        };
        if element_type(parent) == Some("forGroup") {
            completion_id = current_id;
        }
        parent_id = types::parent_group_id(parent);
    }
    completion_id
}

#[cfg(test)]
struct Issue1519ReadinessProbeCall<'a> {
    elapsed: std::time::Duration,
    candidate_construction_elapsed: std::time::Duration,
    readiness_query_elapsed: std::time::Duration,
    version_entries_scanned: u64,
    candidate_selection_built: bool,
    candidate_selection_cache_hit: bool,
    candidate_empty_projection_shortcut: bool,
    candidate_binding_ids: &'a [String],
    ready_binding_ids: &'a HashSet<String>,
    source_order: usize,
    early_binding_ids: &'a HashSet<String>,
    execution_positions: &'a HashMap<String, f64>,
}

#[cfg(test)]
fn issue1519_record_readiness(probe: Issue1519ReadinessProbeCall<'_>) {
    let Issue1519ReadinessProbeCall {
        elapsed,
        candidate_construction_elapsed,
        readiness_query_elapsed,
        version_entries_scanned,
        candidate_selection_built,
        candidate_selection_cache_hit,
        candidate_empty_projection_shortcut,
        candidate_binding_ids,
        ready_binding_ids,
        source_order,
        early_binding_ids,
        execution_positions,
    } = probe;
    ISSUE1519_STAGE_PROBE_METRICS.with(|metrics| {
        let mut metrics = metrics.borrow_mut();
        let metrics = metrics
            .as_mut()
            .expect("#1519 readiness instrumentation without an active probe");
        let source_order_changed = metrics
            .last_readiness_source_order
            .is_some_and(|last| last != source_order);
        if source_order_changed {
            metrics.readiness_source_order_changes += 1;
        }
        if metrics.seen_readiness_source_orders.insert(source_order) {
            metrics.readiness_distinct_source_orders += 1;
        }
        let early_eligibility_changed = metrics
            .last_readiness_early_eligibility
            .as_ref()
            .is_some_and(|last| last != early_binding_ids);
        if early_eligibility_changed {
            metrics.readiness_early_eligibility_changes += 1;
        }
        let execution_position_ids = metrics.last_readiness_execution_position_ids.as_ref();
        let execution_position_eligibility_changed = execution_position_ids.is_some_and(|last| {
            last.len() != execution_positions.len()
                || execution_positions
                    .keys()
                    .any(|binding_id| !last.contains(binding_id))
        });
        if execution_position_eligibility_changed {
            metrics.readiness_execution_position_eligibility_changes += 1;
        }
        let same_candidate_input_state = metrics.last_readiness_source_order == Some(source_order)
            && !early_eligibility_changed
            && !execution_position_eligibility_changed;
        if same_candidate_input_state {
            metrics.readiness_repeated_candidate_input_states += 1;
            if metrics.last_readiness_candidate_ids.as_deref() != Some(candidate_binding_ids) {
                metrics.readiness_repeated_input_candidate_mismatches += 1;
            } else if metrics.last_readiness_ready_ids.as_ref() == Some(ready_binding_ids) {
                metrics.readiness_repeated_input_ready_outputs_unchanged += 1;
            } else {
                metrics.readiness_repeated_input_ready_outputs_changed += 1;
            }
            metrics.repeated_input_version_entries_scanned += version_entries_scanned;
            if candidate_selection_built {
                metrics.repeated_input_candidate_ids_rebuilt += candidate_binding_ids.len() as u64;
            }
        }
        if candidate_selection_built {
            metrics.candidate_selection_builds += 1;
            metrics.candidate_ids_built_total += candidate_binding_ids.len() as u64;
        }
        if candidate_selection_cache_hit {
            metrics.candidate_selection_cache_hits += 1;
            metrics.candidate_ids_reused_total += candidate_binding_ids.len() as u64;
        }
        if candidate_empty_projection_shortcut {
            metrics.candidate_empty_projection_shortcuts += 1;
        }
        metrics.last_readiness_source_order = Some(source_order);
        if early_eligibility_changed || metrics.last_readiness_early_eligibility.is_none() {
            metrics.last_readiness_early_eligibility = Some(early_binding_ids.clone());
        }
        if execution_position_eligibility_changed
            || metrics.last_readiness_execution_position_ids.is_none()
        {
            metrics.last_readiness_execution_position_ids =
                Some(execution_positions.keys().cloned().collect());
        }
        metrics.last_readiness_candidate_ids = Some(candidate_binding_ids.to_vec());
        metrics.last_readiness_ready_ids = Some(ready_binding_ids.clone());
        let unique_candidate_ids = candidate_binding_ids.iter().collect::<HashSet<_>>().len();
        let duplicate_candidate_ids = candidate_binding_ids.len() - unique_candidate_ids;
        let ready_binding_count = ready_binding_ids.len() as u64;
        metrics.readiness_calls += 1;
        metrics.readiness_elapsed_ns = metrics
            .readiness_elapsed_ns
            .saturating_add(issue1519_elapsed_ns(elapsed));
        metrics.candidate_construction_elapsed_ns = metrics
            .candidate_construction_elapsed_ns
            .saturating_add(issue1519_elapsed_ns(candidate_construction_elapsed));
        metrics.readiness_query_elapsed_ns = metrics
            .readiness_query_elapsed_ns
            .saturating_add(issue1519_elapsed_ns(readiness_query_elapsed));
        metrics.candidate_version_entries_scanned += version_entries_scanned;
        metrics.candidate_binding_ids_total += candidate_binding_ids.len() as u64;
        metrics.candidate_binding_ids_max_per_call = metrics
            .candidate_binding_ids_max_per_call
            .max(candidate_binding_ids.len() as u64);
        metrics.candidate_duplicate_ids_total += duplicate_candidate_ids as u64;
        metrics.candidate_duplicate_ids_max_per_call = metrics
            .candidate_duplicate_ids_max_per_call
            .max(duplicate_candidate_ids as u64);
        metrics.ready_binding_ids_total += ready_binding_count;
        metrics.ready_binding_ids_max_per_call = metrics
            .ready_binding_ids_max_per_call
            .max(ready_binding_count);
    });
}

/// An ordinary string collection binder is not a document declaration.
/// For a direct text binding, use the concrete element's authored ancestor
/// chain and the decoded collection program as its only admission proof.
/// A direct ID may be offered to the existing array decoder only if every
/// use of that extra ID in this payload has the same proof.
fn scoped_string_iteration_binding_ids<'a>(
    input: &EvaluationInput,
    payload: &'a Value,
    scalar_program: Option<&ValidatedScalarProgram>,
    binding_versions: Option<&ValidatedBindingVersions>,
    declared_ids: &HashSet<&str>,
) -> HashSet<&'a str> {
    let Some(entries) = payload.as_array() else {
        return HashSet::new();
    };
    if !entries.iter().any(|entry| {
        entry
            .get("bindingId")
            .and_then(Value::as_str)
            .is_some_and(|id| !declared_ids.contains(id))
    }) {
        return HashSet::new();
    }
    let string_collections = match (scalar_program, binding_versions) {
        (Some(program), None) => program.string_collection_value_ids(),
        (None, Some(versions)) => versions.string_collection_value_ids(),
        _ => return HashSet::new(),
    };
    let mut elements = HashMap::new();
    for element in &input.elements {
        let Some(id) = element.get("id").and_then(Value::as_str) else {
            continue;
        };
        elements
            .entry(id)
            .and_modify(|entry| *entry = None)
            .or_insert(Some(element));
    }
    let element_for = |id: &str| elements.get(id).and_then(|value| *value);
    let has_owner = |entry: &Value, binding_id: &str| {
        let Some(mut element) = entry
            .get("elementId")
            .and_then(Value::as_str)
            .and_then(element_for)
        else {
            return false;
        };
        if element_type(element) != Some("text")
            || entry.get("parameterKey").and_then(Value::as_str) != Some("text")
            || !entry.get("expectedType").is_some_and(|value| {
                matches!(
                    scalars::decode_scalar_type(value),
                    Ok(scalars::ScalarType::String)
                )
            })
        {
            return false;
        }
        let mut visited = HashSet::new();
        let mut owns_id = false;
        while let Some(parent) = element
            .get("parentGroupId")
            .filter(|value| !value.is_null())
        {
            let Some(owner_id) = parent.as_str().filter(|id| !id.is_empty()) else {
                return false;
            };
            if !visited.insert(owner_id) {
                return false;
            }
            let Some(owner) = element_for(owner_id) else {
                return false;
            };
            if element_type(owner) == Some("moduleInstance") {
                // A Module's own loop may supply a binder, but never a loop
                // outside its instance boundary.
                return owns_id;
            }
            if !matches!(
                element_type(owner),
                Some("forGroup" | "group" | "conditionalGroup")
            ) {
                return false;
            }
            let ordered_owner = binding_versions
                .and_then(|versions| versions.for_group_owners_by_element_id.get(owner_id));
            let owns_binding = match ordered_owner {
                Some(ordered) if ordered.module_execution_owner => owner_id
                    .strip_prefix("module-runtime:10:moduleBody")
                    .is_some_and(|tuple| {
                        ordered.owner_statement_id == format!("module-owner:{tuple}")
                            && ordered.iteration_binding_id == format!("module-iteration:{tuple}")
                            && ordered.iteration_binding_id == binding_id
                    }),
                Some(ordered) => {
                    ordered.owner_statement_id == owner_id
                        && ordered.iteration_binding_id == format!("binding:iteration:{owner_id}")
                        && ordered.iteration_binding_id == binding_id
                }
                None => binding_id == format!("binding:iteration:{owner_id}"),
            };
            if element_type(owner) == Some("forGroup") && owns_binding {
                owns_id = owner
                    .get("iterationSourceValueId")
                    .and_then(Value::as_str)
                    .is_some_and(|collection| string_collections.contains(collection))
                    && owner
                        .get("iterationElementValueType")
                        .and_then(|value| value.get("kind"))
                        .and_then(Value::as_str)
                        == Some("string")
                    && owner.get("iterationElementType").is_some_and(|value| {
                        matches!(
                            scalars::decode_scalar_type(value),
                            Ok(scalars::ScalarType::String)
                        )
                    });
            }
            element = owner;
        }
        owns_id
    };
    let mut admissions = HashMap::<&str, bool>::new();
    for entry in entries {
        let Some(id) = entry.get("bindingId").and_then(Value::as_str) else {
            continue;
        };
        if !declared_ids.contains(id) {
            let permitted = has_owner(entry, id);
            admissions
                .entry(id)
                .and_modify(|all| *all &= permitted)
                .or_insert(permitted);
        }
    }
    admissions
        .into_iter()
        .filter_map(|(id, admitted)| admitted.then_some(id))
        .collect()
}

/// Decodes+validates `input.property_bindings` against the already-decoded
/// `scalar_program`'s own statement binding ids and `input.elements`' actual
/// types. Validation order matters: `scalar_program` must be decoded first,
/// since an absent/empty `valid_binding_ids` set (no scalar program at all)
/// is exactly what makes every property-binding entry fail closed here,
/// rather than silently falling back to literal values (see
/// `property_binding_payload.rs`'s own doc comment).
fn decode_property_bindings(
    input: &EvaluationInput,
    scalar_program: Option<&ValidatedScalarProgram>,
    binding_versions: Option<&ValidatedBindingVersions>,
) -> Result<Option<Vec<ValidatedPropertyBinding>>, EvaluationCommandError> {
    let Some(payload) = input.property_bindings.as_ref() else {
        return Ok(None);
    };
    let element_type_by_id: HashMap<&str, &str> = input
        .elements
        .iter()
        .filter_map(|element| Some((element.get("id")?.as_str()?, element.get("type")?.as_str()?)))
        .collect();
    let mut valid_binding_ids = decoded_binding_ids(scalar_program, binding_versions);
    let iteration_ids = scoped_string_iteration_binding_ids(
        input,
        payload,
        scalar_program,
        binding_versions,
        &valid_binding_ids,
    );
    valid_binding_ids.extend(iteration_ids);
    validate_property_bindings_payload(payload, &element_type_by_id, &valid_binding_ids)
        .map(Some)
        .map_err(|error| EvaluationCommandError {
            code: error.code.as_str().to_owned(),
            message: error.message,
        })
}

fn decode_numeric_bindings(
    input: &EvaluationInput,
    scalar_program: Option<&ValidatedScalarProgram>,
    binding_versions: Option<&ValidatedBindingVersions>,
    geometry_collection_nodes: &HashMap<String, types::GeometryInputCollectionNode>,
) -> Result<Option<Vec<ValidatedNumericBinding>>, EvaluationCommandError> {
    let regular_payload = input
        .scalar_expression_payload
        .as_ref()
        .and_then(|value| value.get("numericBindings"));
    let transformation_numeric_payload = input
        .transformation_recipes
        .as_ref()
        .and_then(|value| value.get("numericBindings"));
    if regular_payload.is_none() && transformation_numeric_payload.is_none() {
        return Ok(None);
    }

    // Transformation inputs use the ordinary numeric-binding validator and
    // materializer. Give each recipe a synthetic parameter surface matching
    // the TypeScript evaluator's operation element, keyed by its stable recipe
    // id, so Rust never recovers scalar references from source names.
    let recipes = input.transformation_recipes.as_ref().and_then(|value| {
        value
            .get("recipes")
            .and_then(Value::as_array)
            .or_else(|| value.as_array())
    });
    let mut transformation_elements = Vec::<Value>::new();
    let mut recipe_ids = HashSet::<String>::new();
    if let Some(recipes) = recipes {
        for recipe in recipes {
            let Some(id) = recipe.get("id").and_then(Value::as_str) else {
                continue;
            };
            let Some(construction) = recipe.get("construction").and_then(Value::as_str) else {
                continue;
            };
            let Some(operation) = recipe.get("operation").and_then(Value::as_object) else {
                continue;
            };
            let element_type = match construction {
                "edge" => "edge",
                "extend" => "extendTrim",
                "move" => "move",
                "mirrorMove" => "symmetricMove",
                "reverse" => "pathReverse",
                _ => continue,
            };
            let mut synthetic = json!({"id": id, "name": construction, "type": element_type});
            for key in [
                "intersectionIndex",
                "point",
                "startPoint",
                "endPoint",
                "scale",
                "angleDeg",
                "axisPoint1",
                "axisPoint2",
            ] {
                if let Some(value) = operation.get(key) {
                    synthetic[key] = value.clone();
                }
            }
            recipe_ids.insert(id.to_owned());
            transformation_elements.push(synthetic);
        }
    }
    let mut elements_by_id: HashMap<&str, &Value> = input
        .elements
        .iter()
        .filter_map(|element| Some((element.get("id")?.as_str()?, element)))
        .collect();
    for element in &transformation_elements {
        let id = element
            .get("id")
            .and_then(Value::as_str)
            .unwrap_or_default();
        if elements_by_id.insert(id, element).is_some() {
            return Err(EvaluationCommandError {
                code: "numeric-binding-payload-invalid".to_owned(),
                message: "transformation recipe id collides with an element id".to_owned(),
            });
        }
    }

    let mut combined_payload = Vec::<Value>::new();
    if let Some(payload) = regular_payload {
        let Some(entries) = payload.as_array() else {
            return Err(EvaluationCommandError {
                code: "numeric-binding-payload-invalid".to_owned(),
                message: "numericBindings must be an array".to_owned(),
            });
        };
        combined_payload.extend(entries.iter().cloned());
    }
    if let Some(payload) = transformation_numeric_payload {
        let Some(entries) = payload.as_array() else {
            return Err(EvaluationCommandError {
                code: "numeric-binding-payload-invalid".to_owned(),
                message: "transformation numericBindings must be an array".to_owned(),
            });
        };
        for entry in entries {
            let Some(object) = entry.as_object() else {
                return Err(EvaluationCommandError {
                    code: "numeric-binding-payload-invalid".to_owned(),
                    message: "transformation numeric binding must be an object".to_owned(),
                });
            };
            if object.keys().any(|key| {
                !matches!(
                    key.as_str(),
                    "recipeId"
                        | "elementId"
                        | "parameterPath"
                        | "parameterKey"
                        | "expression"
                        | "references"
                        | "typedExpression"
                )
            }) {
                return Err(EvaluationCommandError {
                    code: "numeric-binding-payload-invalid".to_owned(),
                    message: "transformation numeric binding has an unexpected field".to_owned(),
                });
            }
            let recipe_id = object
                .get("recipeId")
                .and_then(Value::as_str)
                .unwrap_or_default();
            if object
                .get("elementId")
                .and_then(Value::as_str)
                .is_some_and(|element_id| element_id != recipe_id)
            {
                return Err(EvaluationCommandError {
                    code: "numeric-binding-payload-invalid".to_owned(),
                    message: "transformation numeric binding elementId does not match its recipeId"
                        .to_owned(),
                });
            }
            let parameter_path = object
                .get("parameterPath")
                .and_then(Value::as_str)
                .unwrap_or_default();
            if recipe_id.is_empty() || !recipe_ids.contains(recipe_id) || parameter_path.is_empty()
            {
                return Err(EvaluationCommandError {
                    code: "numeric-binding-payload-invalid".to_owned(),
                    message:
                        "transformation numeric binding does not match a recipe and operation path"
                            .to_owned(),
                });
            }
            let expected_parameter_key = if let Some(base) = parameter_path.strip_suffix(".x") {
                format!("{base}:x")
            } else if let Some(base) = parameter_path.strip_suffix(".y") {
                format!("{base}:y")
            } else {
                parameter_path.to_owned()
            };
            if object.get("parameterKey").and_then(Value::as_str)
                != Some(expected_parameter_key.as_str())
            {
                return Err(EvaluationCommandError {
                    code: "numeric-binding-payload-invalid".to_owned(),
                    message: "transformation numeric binding parameter path is not canonical"
                        .to_owned(),
                });
            }
            let mut normalized = json!({
                "elementId": recipe_id,
                "parameterKey": expected_parameter_key,
                "expression": object.get("expression").cloned().unwrap_or(Value::Null),
                "references": object.get("references").cloned().unwrap_or(Value::Null),
            });
            if let Some(typed_expression) = object.get("typedExpression") {
                normalized["typedExpression"] = typed_expression.clone();
            }
            combined_payload.push(normalized);
        }
    }
    if combined_payload.is_empty() {
        return Ok(Some(Vec::new()));
    }
    let mut valid_binding_ids = decoded_binding_ids(scalar_program, binding_versions);
    if let Some(versions) = binding_versions {
        valid_binding_ids.extend(versions.binding_ids.iter().map(String::as_str));
        valid_binding_ids.extend(
            versions
                .for_group_owners_by_element_id
                .values()
                .map(|owner| owner.iteration_binding_id.as_str()),
        );
    }
    let canonical_document_iteration_ids = input
        .elements
        .iter()
        .filter(|element| element_type(element) == Some("forGroup"))
        .filter_map(element_id)
        .map(|owner_id| format!("binding:iteration:{owner_id}"))
        .collect::<Vec<_>>();
    valid_binding_ids.extend(canonical_document_iteration_ids.iter().map(String::as_str));
    // This proof is offered per consumer, not to the global scalar binding
    // set. Bind the existing execution ID to its concrete authored loop and
    // its decoded geometry collection, then check ancestry at each use.
    let mut duplicate_ids = HashSet::new();
    let mut seen_ids = HashSet::new();
    for id in input
        .elements
        .iter()
        .filter_map(|element| element.get("id")?.as_str())
    {
        if !seen_ids.insert(id) {
            duplicate_ids.insert(id);
        }
    }
    let geometry_iteration_by_owner: HashMap<_, _> = input
        .elements
        .iter()
        .filter_map(|owner| {
            let owner_id = owner.get("id")?.as_str()?;
            let kind = owner
                .get("iterationElementValueType")?
                .get("kind")?
                .as_str()?;
            if !duplicate_ids.is_empty()
                || element_type(owner) != Some("forGroup")
                || !matches!(kind, "point" | "line" | "path")
                || !geometry_collection_nodes
                    .contains_key(owner.get("iterationSourceValueId")?.as_str()?)
            {
                return None;
            }
            let binding_id = binding_versions
                .and_then(|versions| versions.for_group_owners_by_element_id.get(owner_id))
                .map(|owner| owner.iteration_binding_id.clone())
                .unwrap_or_else(|| format!("binding:iteration:{owner_id}"));
            Some((owner_id, (binding_id, kind)))
        })
        .collect();
    validate_scoped_numeric_bindings_payload(
        &Value::Array(combined_payload),
        &elements_by_id,
        &valid_binding_ids,
        &geometry_iteration_by_owner,
        binding_versions,
        input
            .scalar_expression_payload
            .as_ref()
            .and_then(|value| value.get("geometryCarryPropertyReads")),
    )
    .map(Some)
    .map_err(|message| EvaluationCommandError {
        code: "numeric-binding-payload-invalid".to_owned(),
        message,
    })
}

/// Decodes+validates `input.condition_expressions` against `input.elements`'
/// actual types (each entry's owner must be a `conditionalGroup`). Unlike
/// the two binding decoders above, this has no `scalar_program`-derived
/// `valid_binding_ids` gate: a condition expression's references are
/// resolved through the same `ScalarBindingResolver` as everything else,
/// but the expression itself is a self-contained AST already validated
/// structurally by `validate_typed_expression_payload` - no separate
/// bindingId allowlist to check it against here.
fn decode_condition_expressions(
    input: &EvaluationInput,
) -> Result<Option<Vec<ValidatedConditionExpression>>, EvaluationCommandError> {
    let Some(payload) = input.condition_expressions.as_ref() else {
        return Ok(None);
    };
    let element_type_by_id: HashMap<&str, &str> = input
        .elements
        .iter()
        .filter_map(|element| Some((element.get("id")?.as_str()?, element.get("type")?.as_str()?)))
        .collect();
    validate_condition_expressions_payload(payload, &element_type_by_id)
        .map(Some)
        .map_err(|error| EvaluationCommandError {
            code: error.code.as_str().to_owned(),
            message: error.message,
        })
}

fn decoded_binding_ids<'a>(
    scalar_program: Option<&'a ValidatedScalarProgram>,
    binding_versions: Option<&'a ValidatedBindingVersions>,
) -> HashSet<&'a str> {
    scalar_program
        .map(|program| {
            program
                .statements
                .iter()
                .map(|statement| statement.binding_id.as_str())
                .collect()
        })
        .unwrap_or_else(|| {
            binding_versions
                .map(|versions| versions.binding_ids.iter().map(String::as_str).collect())
                .unwrap_or_default()
        })
}

fn text_element_types(input: &EvaluationInput) -> HashMap<&str, &str> {
    input
        .elements
        .iter()
        .filter_map(|element| Some((element.get("id")?.as_str()?, element.get("type")?.as_str()?)))
        .collect()
}

fn decode_text_templates(
    input: &EvaluationInput,
    scalar_program: Option<&ValidatedScalarProgram>,
    binding_versions: Option<&ValidatedBindingVersions>,
) -> Result<Option<Vec<ValidatedTextTemplate>>, EvaluationCommandError> {
    let Some(payload) = input.text_templates.as_ref() else {
        return Ok(None);
    };
    validate_text_templates_payload(
        payload,
        &text_element_types(input),
        scalar_program.is_some() || binding_versions.is_some(),
    )
    .map(Some)
    .map_err(|error| EvaluationCommandError {
        code: error.code.as_str().to_owned(),
        message: error.message,
    })
}

fn decode_text_property_bindings(
    input: &EvaluationInput,
    scalar_program: Option<&ValidatedScalarProgram>,
    binding_versions: Option<&ValidatedBindingVersions>,
) -> Result<Option<Vec<ValidatedPropertyBinding>>, EvaluationCommandError> {
    let Some(payload) = input.text_property_bindings.as_ref() else {
        return Ok(None);
    };
    let mut valid_binding_ids = decoded_binding_ids(scalar_program, binding_versions);
    let iteration_ids = scoped_string_iteration_binding_ids(
        input,
        payload,
        scalar_program,
        binding_versions,
        &valid_binding_ids,
    );
    valid_binding_ids.extend(iteration_ids);
    validate_text_property_bindings_payload(payload, &text_element_types(input), &valid_binding_ids)
        .map(Some)
        .map_err(|error| EvaluationCommandError {
            code: error.code.as_str().to_owned(),
            message: error.message,
        })
}

pub fn evaluate_document(
    input: EvaluationInput,
) -> Result<EvaluationPayload, EvaluationCommandError> {
    evaluate_document_with_schedule_capture(input, false)
}

pub fn evaluate_document_with_schedule_receipt(
    input: EvaluationInput,
) -> Result<(EvaluationPayload, NativeScheduleReceipt), EvaluationCommandError> {
    let mut payload = evaluate_document_with_schedule_capture(input, true)?;
    let receipt = payload
        .schedule_receipt
        .take()
        .expect("enabled schedule capture always issues receipt");
    Ok((payload, receipt))
}

fn evaluate_document_with_schedule_capture(
    input: EvaluationInput,
    capture_schedule_receipt: bool,
) -> Result<EvaluationPayload, EvaluationCommandError> {
    if let Some(payload) = input.scalar_expression_payload.as_ref() {
        let _ = validate_typed_expression_payload(payload);
    }
    let scalar_program = input
        .scalar_program
        .as_ref()
        .map(|program| {
            match input
                .inspection_selector
                .as_ref()
                .and_then(local_loop_inspection::requested_const_binding)
            {
                Some(binding) => validate_scalar_program_for_inspection(program, Some(binding)),
                None => validate_scalar_program_payload(program),
            }
        })
        .transpose()
        .map_err(|error| EvaluationCommandError {
            code: error.code.as_str().to_owned(),
            message: error.message,
        })?;
    let binding_versions = input
        .binding_versions
        .as_ref()
        .map(|payload| {
            if input.inspection_selector.is_some() {
                scalars::validate_binding_versions_for_inspection(
                    payload,
                    &input.elements,
                    input.inspection_selector.as_ref(),
                )
            } else {
                validate_binding_versions_payload(payload, &input.elements)
            }
        })
        .transpose()
        .map_err(|error| EvaluationCommandError {
            code: error.code.as_str().to_owned(),
            message: error.message,
        })?;
    if scalar_program.is_some() && binding_versions.is_some() {
        return Err(EvaluationCommandError {
            code: "scalar-payload-invalid-field-type".to_owned(),
            message: "scalarProgram and bindingVersions are mutually exclusive".to_owned(),
        });
    }
    let property_bindings =
        decode_property_bindings(&input, scalar_program.as_ref(), binding_versions.as_ref())?;
    let (geometry_collection_nodes, optional_geometry_iteration_sources) =
        decode_geometry_collection_nodes(input.geometry_collection_nodes.as_ref())?;
    let numeric_bindings = decode_numeric_bindings(
        &input,
        scalar_program.as_ref(),
        binding_versions.as_ref(),
        &geometry_collection_nodes,
    )?;
    let condition_expressions = decode_condition_expressions(&input)?;
    let text_templates =
        decode_text_templates(&input, scalar_program.as_ref(), binding_versions.as_ref())?;
    let text_property_bindings =
        decode_text_property_bindings(&input, scalar_program.as_ref(), binding_versions.as_ref())?;
    let geometry_value_program = geometry_value_runtime::decode_geometry_value_program(
        input.geometry_value_program.as_ref(),
    )?;
    let geometry_input_targets =
        decode_geometry_input_targets(input.geometry_input_targets.as_ref())?;
    geometry_collection_authority::validate_geometry_collection_match_authority(
        &geometry_collection_nodes,
        &geometry_input_targets,
        &geometry_value_program,
        binding_versions.as_ref(),
        binding_versions
            .as_ref()
            .map(|p| p.collection_values.as_slice())
            .or_else(|| {
                scalar_program
                    .as_ref()
                    .map(|p| p.collection_values.as_slice())
            })
            .unwrap_or(&[]),
    )?;
    let module_parameter_occurrence_targets = decode_module_parameter_occurrence_targets(&input)?;
    let conditional_dependency_graph = decode_conditional_dependency_graph(
        input
            .scalar_expression_payload
            .as_ref()
            .and_then(|payload| payload.get("conditionalDependencyGraph")),
    )
    .map_err(|message| EvaluationCommandError {
        code: "conditional-dependency-graph-invalid".to_owned(),
        message,
    })?;
    if let Some(graph) = conditional_dependency_graph.as_ref() {
        graph
            .validate_conditional_frame_preparations(
                &input.elements,
                binding_versions.as_ref(),
                scalar_program.as_ref(),
                &geometry_value_program,
            )
            .map_err(|message| EvaluationCommandError {
                code: "conditional-dependency-graph-invalid".into(),
                message,
            })?;
        graph
            .validate_ordered_generated_occurrence_reads(&input)
            .map_err(|message| EvaluationCommandError {
                code: "conditional-dependency-graph-invalid".into(),
                message,
            })?;
    }
    if let Some(scope) = conditional_dependency_graph
        .as_ref()
        .and_then(|graph| graph.module_demand())
    {
        module_demand::validate_scope(
            scope,
            input
                .module_materialization
                .as_ref()
                .map(|m| m.instances.as_slice())
                .unwrap_or(&[]),
            &input.elements,
            binding_versions.as_ref(),
            scalar_program.as_ref(),
        )
        .map_err(|message| EvaluationCommandError {
            code: "module-demand-unproved".into(),
            message,
        })?;
    }
    Ok(evaluate_document_input_with_scalar_program(
        input,
        DecodedScalarPayloads {
            scalar_program,
            binding_versions,
            property_bindings,
            numeric_bindings,
            condition_expressions,
            text_templates,
            text_property_bindings,
            geometry_value_program,
            geometry_input_targets,
            module_parameter_occurrence_targets,
            geometry_collection_nodes,
            optional_geometry_iteration_sources,
            conditional_dependency_graph,
        },
        capture_schedule_receipt,
    ))
}

type ModuleParameterOccurrenceTargets =
    HashMap<ElementId, Vec<(String, types::GeometryInputTarget)>>;

struct DecodedScalarPayloads {
    scalar_program: Option<ValidatedScalarProgram>,
    binding_versions: Option<ValidatedBindingVersions>,
    property_bindings: Option<Vec<ValidatedPropertyBinding>>,
    numeric_bindings: Option<Vec<ValidatedNumericBinding>>,
    condition_expressions: Option<Vec<ValidatedConditionExpression>>,
    text_templates: Option<Vec<ValidatedTextTemplate>>,
    text_property_bindings: Option<Vec<ValidatedPropertyBinding>>,
    geometry_value_program: Vec<geometry_value_runtime::GeometryValueProgramEntry>,
    geometry_input_targets: GeometryInputTargets,
    module_parameter_occurrence_targets: ModuleParameterOccurrenceTargets,
    geometry_collection_nodes: HashMap<String, types::GeometryInputCollectionNode>,
    optional_geometry_iteration_sources: HashMap<String, types::OptionalGeometryIterationSource>,
    conditional_dependency_graph: Option<ConditionalDependencyGraph>,
}

fn decode_module_parameter_occurrence_targets(
    input: &EvaluationInput,
) -> Result<ModuleParameterOccurrenceTargets, EvaluationCommandError> {
    let mut by_instance = HashMap::<_, Vec<_>>::new();
    let Some(materialization) = input.module_materialization.as_ref() else {
        return Ok(by_instance);
    };
    if materialization.parameter_occurrence_requests.is_empty() {
        return Ok(by_instance);
    }
    let instance_ids: HashSet<_> = materialization
        .instances
        .iter()
        .map(|instance| &instance.instance_id)
        .collect();
    let mut seen = HashSet::new();
    for request in &materialization.parameter_occurrence_requests {
        let target = line_geometry_input::decode_target(
            &request.target,
            "module parameter occurrence target",
        )?;
        if !matches!(
            target,
            types::GeometryInputTarget::ForGroupOccurrence { .. }
        ) || !instance_ids.contains(&request.instance_id)
            || request.binding_key.is_empty()
            || !seen.insert(&request.binding_key)
        {
            return Err(EvaluationCommandError {
                code: "module-parameter-occurrence-invalid".to_owned(),
                message:
                    "Expected a unique Module parameter binding and a generated occurrence target"
                        .to_owned(),
            });
        }
        by_instance
            .entry(request.instance_id.clone())
            .or_default()
            .push((request.binding_key.clone(), target));
    }
    Ok(by_instance)
}

fn inactive_conditional_group_id(
    element: &Value,
    state: &EvaluationState,
    conditional_group_states: &HashMap<ElementId, Option<&'static str>>,
) -> Option<ElementId> {
    let mut child = element;
    let mut parent_id = child
        .get("parentGroupId")
        .and_then(Value::as_str)
        .map(ToOwned::to_owned);
    let mut visited = HashSet::<ElementId>::new();
    while let Some(current_parent_id) = parent_id {
        if !visited.insert(current_parent_id.clone()) {
            return None;
        }
        let parent_index = state.elements_by_id.get(&current_parent_id).copied()?;
        let parent = state.elements.get(parent_index)?;
        if element_type(parent) == Some("conditionalGroup") {
            let active_branch = conditional_group_states
                .get(&current_parent_id)
                .copied()
                .flatten();
            let branch = child
                .get("conditionalBranch")
                .and_then(Value::as_str)
                .unwrap_or("then");
            if active_branch != Some(branch) {
                return Some(current_parent_id);
            }
        }
        child = parent;
        parent_id = child
            .get("parentGroupId")
            .and_then(Value::as_str)
            .map(ToOwned::to_owned);
    }
    None
}

/// Bundles Task 25's typed-condition lookup inputs into one argument so
/// `evaluate_element_by_type` doesn't grow an unbounded parameter list -
/// `lookup_id` is the caller's own id for a top-level `conditionalGroup`, or
/// its template id for a generated clone (mirroring the property-binding
/// `template_id` lookup two scopes up), so a `conditionalGroup` written
/// inside a `forGroup` template resolves the same active branch on every
/// iteration.
struct ConditionalGroupContext<'a> {
    lookup_id: &'a ElementId,
    by_element_id: &'a HashMap<ElementId, TypedScalarExpression>,
    scalar_binding_resolver: Option<&'a dyn ScalarDocumentBindingResolver>,
    source_order: Option<usize>,
    geometry_element_ids: Option<&'a HashMap<String, String>>,
}

fn geometry_mutation_target_ids(element: &Value) -> Vec<ElementId> {
    let endpoint_line_id = |key: &str| {
        element
            .get(key)
            .and_then(|endpoint| endpoint.get("lineId"))
            .and_then(Value::as_str)
            .map(ToOwned::to_owned)
    };
    let mut target_ids = match element_type(element) {
        Some("edge") => [endpoint_line_id("endpoint1"), endpoint_line_id("endpoint2")]
            .into_iter()
            .flatten()
            .collect::<Vec<_>>(),
        Some("extendTrim") => endpoint_line_id("endpoint").into_iter().collect(),
        Some("pathReverse") => element
            .get("targetLineId")
            .and_then(Value::as_str)
            .map(ToOwned::to_owned)
            .into_iter()
            .collect(),
        Some("move" | "symmetricMove") => element
            .get("baseLineIds")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .map(ToOwned::to_owned)
            .collect(),
        _ => Vec::new(),
    };
    let mut seen = HashSet::new();
    target_ids.retain(|target_id| seen.insert(target_id.clone()));
    target_ids
}

fn materialized_point_value(id: &str, name: &str, key: &str, value: &Value) -> Option<Value> {
    Some(json!({
        "kind": "point",
        "elementId": format!("{id}:{key}"),
        "name": format!("{name}.{key}"),
        "x": value.get("x")?.clone(),
        "y": value.get("y")?.clone(),
    }))
}

fn materialize_geometry_value(element: &Value, value: &Value) -> Option<Value> {
    let id = element_id(element)?;
    // Publications carry the authored name, including a legal empty name.
    // The diagnostic display fallback is not a geometry identity.
    let name = element_name(element);
    let kind = value.get("kind")?.as_str()?.to_owned();
    let mut object = value.as_object()?.clone();
    object.insert("elementId".to_owned(), Value::String(id.clone()));
    object.insert("name".to_owned(), Value::String(name.clone()));
    match kind.as_str() {
        "point" => {}
        "line" => {
            let start = materialized_point_value(&id, &name, "start", object.get("start")?)?;
            let end = materialized_point_value(&id, &name, "end", object.get("end")?)?;
            object.insert("startPointId".to_owned(), start["elementId"].clone());
            object.insert("endPointId".to_owned(), end["elementId"].clone());
            object.insert("start".to_owned(), start);
            object.insert("end".to_owned(), end);
        }
        "arcLine" => {
            let center = materialized_point_value(&id, &name, "center", object.get("center")?)?;
            let start = materialized_point_value(&id, &name, "start", object.get("start")?)?;
            let end = materialized_point_value(&id, &name, "end", object.get("end")?)?;
            object.insert("centerPointId".to_owned(), center["elementId"].clone());
            object.insert("center".to_owned(), center);
            object.insert("start".to_owned(), start);
            object.insert("end".to_owned(), end);
        }
        "bezierCurve" => {
            let segments = object.get("segments")?.as_array()?.clone();
            let mut materialized_segments = Vec::with_capacity(segments.len());
            for (index, segment) in segments.iter().enumerate() {
                let mut segment_object = segment.as_object()?.clone();
                let start = materialized_point_value(
                    &id,
                    &name,
                    &format!("segment{index}:start"),
                    segment_object.get("start")?,
                )?;
                let end = materialized_point_value(
                    &id,
                    &name,
                    &format!("segment{index}:end"),
                    segment_object.get("end")?,
                )?;
                segment_object.insert("startPointId".to_owned(), start["elementId"].clone());
                segment_object.insert("endPointId".to_owned(), end["elementId"].clone());
                segment_object.insert("start".to_owned(), start);
                segment_object.insert("end".to_owned(), end);
                materialized_segments.push(Value::Object(segment_object));
            }
            let start_point_id = materialized_segments
                .first()
                .and_then(|segment| segment.get("startPointId"))
                .cloned()
                .unwrap_or(Value::Null);
            let end_point_id = materialized_segments
                .last()
                .and_then(|segment| segment.get("endPointId"))
                .cloned()
                .unwrap_or(Value::Null);
            object.insert("startPointId".to_owned(), start_point_id);
            object.insert("endPointId".to_owned(), end_point_id);
            object.insert("intermediatePointIds".to_owned(), json!([]));
            object.insert("intermediateSlotIds".to_owned(), json!([]));
            object.insert("startTangentAngleDeg".to_owned(), Value::Null);
            object.insert("endTangentAngleDeg".to_owned(), Value::Null);
            object.insert("startHandleAngleDeg".to_owned(), json!(0));
            object.insert("startHandleLength".to_owned(), json!(0));
            object.insert("endHandleAngleDeg".to_owned(), json!(0));
            object.insert("endHandleLength".to_owned(), json!(0));
            object.insert("segments".to_owned(), Value::Array(materialized_segments));
        }
        "polyline" => {
            let segments = object.get("segments")?.as_array()?.clone();
            let mut materialized_segments = Vec::with_capacity(segments.len());
            for (index, segment) in segments.iter().enumerate() {
                let mut segment_object = segment.as_object()?.clone();
                let start = materialized_point_value(
                    &id,
                    &name,
                    &format!("segment{index}:start"),
                    segment_object.get("start")?,
                )?;
                let end = materialized_point_value(
                    &id,
                    &name,
                    &format!("segment{index}:end"),
                    segment_object.get("end")?,
                )?;
                segment_object.insert("start".to_owned(), start);
                segment_object.insert("end".to_owned(), end);
                segment_object.insert("kind".to_owned(), Value::String("line".to_owned()));
                materialized_segments.push(Value::Object(segment_object));
            }
            let start = materialized_point_value(&id, &name, "start", object.get("start")?)?;
            let end = materialized_point_value(&id, &name, "end", object.get("end")?)?;
            object.insert("start".to_owned(), start);
            object.insert("end".to_owned(), end);
            object.insert("segments".to_owned(), Value::Array(materialized_segments));
        }
        "offsetLine" | "joinedPath" => {
            let segments = object.get("segments")?.as_array()?.clone();
            let mut materialized_segments = Vec::with_capacity(segments.len());
            for (index, segment) in segments.iter().enumerate() {
                let mut segment_object = segment.as_object()?.clone();
                let segment_kind = segment_object.get("kind")?.as_str()?.to_owned();
                let prefix = format!("segment{index}");
                match segment_kind.as_str() {
                    "line" | "bezier" => {
                        let start = materialized_point_value(
                            &id,
                            &name,
                            &format!("{prefix}:start"),
                            segment_object.get("start")?,
                        )?;
                        let end = materialized_point_value(
                            &id,
                            &name,
                            &format!("{prefix}:end"),
                            segment_object.get("end")?,
                        )?;
                        segment_object.insert("start".to_owned(), start);
                        segment_object.insert("end".to_owned(), end);
                    }
                    "arc" => {
                        let center = materialized_point_value(
                            &id,
                            &name,
                            &format!("{prefix}:center"),
                            segment_object.get("center")?,
                        )?;
                        let start = materialized_point_value(
                            &id,
                            &name,
                            &format!("{prefix}:start"),
                            segment_object.get("start")?,
                        )?;
                        let end = materialized_point_value(
                            &id,
                            &name,
                            &format!("{prefix}:end"),
                            segment_object.get("end")?,
                        )?;
                        segment_object.insert("center".to_owned(), center);
                        segment_object.insert("start".to_owned(), start);
                        segment_object.insert("end".to_owned(), end);
                    }
                    _ => return None,
                }
                materialized_segments.push(Value::Object(segment_object));
            }
            for key in ["start", "end"] {
                if let Some(coordinate) = object.get(key).filter(|value| !value.is_null()) {
                    object.insert(
                        key.to_owned(),
                        materialized_point_value(&id, &name, key, coordinate)?,
                    );
                }
            }
            object.insert("segments".to_owned(), Value::Array(materialized_segments));
            if kind == "offsetLine" {
                object.insert("baseLineIds".to_owned(), json!([]));
            } else {
                object.insert("pathIds".to_owned(), json!([]));
            }
        }
        _ => return None,
    }
    Some(Value::Object(object))
}

fn rekey_materialized_points(
    value: &mut Value,
    source_id: &str,
    source_name: &str,
    destination_id: &str,
    destination_name: &str,
) {
    match value {
        Value::Array(values) => values.iter_mut().for_each(|value| {
            rekey_materialized_points(
                value,
                source_id,
                source_name,
                destination_id,
                destination_name,
            )
        }),
        Value::Object(object) => {
            if object.get("kind").and_then(Value::as_str) == Some("point") {
                if let Some(point_id) = object.get("elementId").and_then(Value::as_str) {
                    let suffix = point_id
                        .strip_prefix(&format!("{source_id}:"))
                        .unwrap_or(point_id)
                        .to_owned();
                    object.insert(
                        "elementId".to_owned(),
                        Value::String(format!("{destination_id}:{suffix}")),
                    );
                    if let Some(point_name) = object.get("name").and_then(Value::as_str) {
                        let name_suffix = point_name
                            .strip_prefix(&format!("{source_name}."))
                            .unwrap_or(&suffix)
                            .to_owned();
                        object.insert(
                            "name".to_owned(),
                            Value::String(format!("{destination_name}.{name_suffix}")),
                        );
                    }
                }
            }
            object.values_mut().for_each(|value| {
                rekey_materialized_points(
                    value,
                    source_id,
                    source_name,
                    destination_id,
                    destination_name,
                )
            });
        }
        _ => {}
    }
}

fn evaluate_materialized_element(
    element: &Value,
    id: &ElementId,
    local_variables: &(HashMap<String, f64>, HashMap<String, String>),
    state: &mut EvaluationState,
) {
    let target = state
        .geometry_input_targets
        .get(id)
        .and_then(|parameters| parameters.get("source"))
        .and_then(|targets| targets.first());
    let Some(target) = target else {
        state.errors.push(geometry_error(
            element,
            format!(
                "{} の source geometry が利用できません。依存先を確認してください。",
                element_display_name(element)
            ),
        ));
        return;
    };
    let is_geometry_value = matches!(target, GeometryInputTarget::GeometryValue { .. });
    let coordinate_anchor = match (element_type(element), target) {
        (Some("materializedPoint"), GeometryInputTarget::Coordinate { anchor }) => {
            Some(anchor.clone())
        }
        _ => None,
    };
    let is_coordinate = coordinate_anchor.is_some();
    let source_error_count = state.errors.len();
    let geometry = if let Some(anchor) = coordinate_anchor {
        let x = anchor.get("x").and_then(|value| {
            evaluate_numeric_or_push(
                value,
                state,
                element,
                &local_variables.0,
                &local_variables.1,
            )
        });
        let y = anchor.get("y").and_then(|value| {
            evaluate_numeric_or_push(
                value,
                state,
                element,
                &local_variables.0,
                &local_variables.1,
            )
        });
        x.zip(y).and_then(|(x, y)| {
            materialize_geometry_value(element, &json!({ "kind": "point", "x": x, "y": y }))
        })
    } else {
        resolve_geometry_input_target(state, target)
    };
    let Some(mut geometry) = geometry else {
        if state.errors.len() == source_error_count {
            state.errors.push(geometry_error(
                element,
                format!(
                    "{} の source geometry が利用できません。依存先を確認してください。",
                    element_display_name(element)
                ),
            ));
        }
        return;
    };
    if is_geometry_value {
        let Some(materialized) = materialize_geometry_value(element, &geometry) else {
            state.errors.push(geometry_error(
                element,
                format!(
                    "{} の source geometry が利用できません。依存先を確認してください。",
                    element_display_name(element)
                ),
            ));
            return;
        };
        geometry = materialized;
    } else if !is_coordinate {
        let source_id = geometry
            .get("elementId")
            .and_then(Value::as_str)
            .map(ToOwned::to_owned);
        let source_name = geometry
            .get("name")
            .and_then(Value::as_str)
            .map(ToOwned::to_owned);
        if let (Some(source_id), Some(source_name)) = (source_id, source_name) {
            rekey_materialized_points(
                &mut geometry,
                &source_id,
                &source_name,
                id,
                &element_name(element),
            );
        }
    }
    if let Some(object) = geometry.as_object_mut() {
        object.insert("elementId".to_owned(), Value::String(id.clone()));
        object.insert("name".to_owned(), Value::String(element_name(element)));
    }
    insert_geometry(state, id.clone(), geometry);
}

fn evaluate_element_by_type(
    id: ElementId,
    element: Value,
    local_variables: (HashMap<String, f64>, HashMap<String, String>),
    conditional_group_states: &mut HashMap<ElementId, Option<&'static str>>,
    condition_context: ConditionalGroupContext,
    text_context: TextTemplateContext,
    state: &mut EvaluationState,
) {
    evaluate_element_by_type_with_numeric_observer(
        id,
        element,
        local_variables,
        conditional_group_states,
        condition_context,
        text_context,
        (state, None, None),
    );
}

type LegacyCoordinateObserver<'a> = (
    &'a str,
    LegacyNumericSelection,
    &'a mut Option<LegacyNumericObservation>,
);
type LiteralNumericObserver<'a> = (&'a str, &'a mut Option<f64>);

fn observe_literal_numeric((key, observed): LiteralNumericObserver<'_>, slots: &[(&str, f64)]) {
    *observed = slots
        .iter()
        .find(|(slot, value)| *slot == key && value.is_finite())
        .map(|(_, value)| *value);
}

fn evaluate_element_by_type_with_numeric_observer(
    id: ElementId,
    element: Value,
    local_variables: (HashMap<String, f64>, HashMap<String, String>),
    conditional_group_states: &mut HashMap<ElementId, Option<&'static str>>,
    condition_context: ConditionalGroupContext,
    text_context: TextTemplateContext,
    (state, literal_observer, legacy_observer): (
        &mut EvaluationState,
        Option<LiteralNumericObserver<'_>>,
        Option<LegacyCoordinateObserver<'_>>,
    ),
) {
    let capture_id = id.clone();
    let mutation_target_ids = geometry_mutation_target_ids(&element);
    let error_count_before_element_evaluation = state.errors.len();
    match element_type(&element) {
        Some("conditionalGroup") => {
            let active_branch = match condition_context
                .by_element_id
                .get(condition_context.lookup_id)
            {
                Some(expression) => {
                    let resolver = condition_context.scalar_binding_resolver.expect(
                        "scalar_binding_resolver must exist when condition_expressions exist",
                    );
                    let (active_branch, trace) = resolve_conditional_group_condition(
                        expression,
                        resolver,
                        state,
                        condition_context.source_order,
                        condition_context.geometry_element_ids,
                    );
                    if let Some(request) = state.local_loop_inspection.as_mut() {
                        request.observe_condition(
                            condition_context.lookup_id,
                            &element,
                            expression,
                            &trace,
                        );
                    }
                    state
                        .condition_evaluation_traces
                        .record(&id, active_branch, trace);
                    active_branch
                }
                None => {
                    let condition = element.get("condition").unwrap_or(&Value::Null).clone();
                    evaluate_numeric_or_push(
                        &condition,
                        state,
                        &element,
                        &local_variables.0,
                        &local_variables.1,
                    )
                    .map(|value| if value == 0.0 { "else" } else { "then" })
                }
            };
            conditional_group_states.insert(id.clone(), active_branch);
        }
        Some("group" | "forGroup" | "moduleInstance") => {}
        Some("materializedPoint" | "materializedLine" | "materializedPath") => {
            evaluate_materialized_element(&element, &id, &local_variables, state)
        }
        Some("freePoint") => {
            if let Some((key @ ("x" | "y"), selection, observed)) = legacy_observer {
                let axis = if key == "x" {
                    FreePointAxis::X
                } else {
                    FreePointAxis::Y
                };
                *observed = evaluate_free_point_with_legacy_observation(
                    &element,
                    &local_variables,
                    state,
                    axis,
                    selection,
                );
            } else {
                evaluate_free_point(&element, &local_variables, state, literal_observer);
            }
        }
        Some("offsetPoint") => evaluate_offset_point(&element, &local_variables, state),
        Some("polarOffsetPoint") => {
            evaluate_polar_offset_point(&element, &local_variables, state, literal_observer)
        }
        Some("divisionPoint") => {
            evaluate_division_point(&element, &local_variables, state, literal_observer)
        }
        Some("lineDivisionPoint") => {
            evaluate_line_division_point(&element, &local_variables, state)
        }
        Some("lineTangentOffsetPoint") => {
            evaluate_line_tangent_offset_point(&element, &local_variables, state)
        }
        Some("bezierExtremePoint") => {
            evaluate_bezier_extreme_point(&element, &local_variables, state)
        }
        Some("bezierBulgePoint") => evaluate_bezier_bulge_point(&element, &local_variables, state),
        Some("intersectionPoint") => evaluate_intersection_point(&element, &local_variables, state),
        Some("line") => {
            if let Some((key, selection, observed)) = legacy_observer {
                *observed = evaluate_line_with_legacy_observation(
                    &element,
                    &local_variables,
                    state,
                    key,
                    selection,
                );
            } else {
                evaluate_line(&element, &local_variables, state);
            }
        }
        Some("polyline") => {
            if let Some((key, selection, observed)) = legacy_observer {
                *observed = evaluate_polyline_with_legacy_observation(
                    &element,
                    &local_variables,
                    state,
                    key,
                    selection,
                );
            } else {
                evaluate_polyline(&element, &local_variables, state);
            }
        }
        Some("angleLengthLine") => evaluate_angle_length_line(&element, &local_variables, state),
        Some("commonTangentLine") => evaluate_common_tangent_line(&element, state),
        Some("arcLine") => evaluate_arc_line(&element, &local_variables, state),
        Some("threePointArcLine") => {
            evaluate_three_point_arc_line(&element, &local_variables, state)
        }
        Some("cornerRadiusArcLine") => {
            evaluate_corner_radius_arc_line(&element, &local_variables, state)
        }
        Some("bezierCurve") => {
            if let Some((key, selection, observed)) = legacy_observer {
                *observed = evaluate_bezier_curve_with_legacy_observation(
                    &element,
                    &local_variables,
                    state,
                    key,
                    selection,
                );
            } else {
                evaluate_bezier_curve(&element, &local_variables, state);
            }
        }
        Some("offsetLine") => evaluate_offset_line(&element, &local_variables, state),
        Some("joinedPath") => evaluate_joined_path(&element, state),
        Some("splitLine") => evaluate_split_line(&element, &local_variables, state),
        Some("edge") => evaluate_edge(&element, &local_variables, state),
        Some("extendTrim") => evaluate_extend_trim(&element, &local_variables, state),
        Some("copyLine") => evaluate_copy_line(&element, &local_variables, state),
        Some("symmetricCopyLine") => {
            evaluate_symmetric_copy_line(&element, &local_variables, state)
        }
        Some("move") => evaluate_move(&element, &local_variables, state),
        Some("symmetricMove") => evaluate_symmetric_move(&element, &local_variables, state),
        Some("pathReverse") => evaluate_path_reverse(&element, state),
        Some("image") => evaluate_image(&element, &local_variables, state),
        Some("text") => evaluate_text(
            &element,
            &local_variables,
            text_context,
            state,
            literal_observer,
        ),
        _ => {}
    }
    if !mutation_target_ids.is_empty()
        && state.errors.len() == error_count_before_element_evaluation
    {
        state
            .geometry_mutation_executions
            .push(GeometryMutationExecution {
                mutation_element_id: capture_id.clone(),
                target_element_ids: mutation_target_ids,
            });
    }
    if let Some(journal) = state.schedule_journal.as_mut() {
        use schedule_journal::GeneratedElementOutcome;
        let observed = if state.errors.len() > error_count_before_element_evaluation {
            Some((GeneratedElementOutcome::Failed, None))
        } else if state.computed_geometry.contains_key(&id) {
            Some((GeneratedElementOutcome::Computed, None))
        } else if element_type(&element) == Some("conditionalGroup") {
            conditional_group_states
                .get(&id)
                .map(|branch| (GeneratedElementOutcome::Condition, *branch))
        } else {
            None
        };
        if let Some((outcome, branch)) = observed {
            journal.generated_element_outcome(&id, condition_context.lookup_id, outcome, branch);
        }
    }
    if !state.pre_mutation_geometry.contains_key(&capture_id) {
        if let Some(geometry) = state.computed_geometry.get(&capture_id) {
            state
                .pre_mutation_geometry
                .insert(capture_id, geometry.clone());
        }
    }
    if !state.base_transformation_geometry.contains_key(&id) {
        if let Some(geometry) = state.computed_geometry.get(&id) {
            state
                .base_transformation_geometry
                .insert(id, geometry.clone());
        }
    }
}

#[derive(Clone)]
struct RuntimeTransformationTarget {
    source: String,
    owner_id: ElementId,
    runtime_owner_id: ElementId,
    stage_path: Vec<String>,
    endpoint_key: Option<String>,
}

struct ElementCompletionFacts<'a> {
    completed: &'a HashSet<ElementId>,
    failed: &'a HashSet<ElementId>,
}

fn transformation_stage_key(runtime_owner_id: &str, stage_path: &[String]) -> String {
    format!("{}\u{0}*\u{0}{}", runtime_owner_id, stage_path.join("."))
}

fn transformation_recipe_error(
    recipe: &Value,
    target: Option<&RuntimeTransformationTarget>,
    state: &mut EvaluationState,
    message: impl Into<String>,
) {
    let recipe_id = recipe
        .get("id")
        .and_then(Value::as_str)
        .unwrap_or("transformation")
        .to_owned();
    state.errors.push(DependencyError {
        generated_template_element_id: None,
        code: None,
        element_id: recipe_id,
        element_name: recipe
            .get("construction")
            .and_then(Value::as_str)
            .unwrap_or("transformation")
            .to_owned(),
        missing_dependency_id: target
            .map(|target| target.owner_id.clone())
            .unwrap_or_default(),
        missing_dependency_name: target.map(|target| target.source.clone().into()),
        message: message.into(),
    });
}

fn has_for_group_ancestor(owner_id: &str, state: &EvaluationState) -> bool {
    let mut parent_id = state
        .elements_by_id
        .get(owner_id)
        .and_then(|index| state.elements.get(*index))
        .and_then(types::parent_group_id);
    let mut visited = HashSet::new();
    while let Some(current_id) = parent_id {
        if !visited.insert(current_id.clone()) {
            return false;
        }
        let Some(parent) = state
            .elements_by_id
            .get(&current_id)
            .and_then(|index| state.elements.get(*index))
        else {
            return false;
        };
        if element_type(parent) == Some("forGroup") {
            return true;
        }
        parent_id = types::parent_group_id(parent);
    }
    false
}

fn generated_owner_groups_resolved(
    owner_id: &str,
    state: &EvaluationState,
    completion: &ElementCompletionFacts<'_>,
) -> bool {
    let mut parent_id = state
        .elements_by_id
        .get(owner_id)
        .and_then(|index| state.elements.get(*index))
        .and_then(types::parent_group_id);
    let mut visited = HashSet::new();
    let mut outermost_group_id = None;
    while let Some(current_id) = parent_id {
        if !visited.insert(current_id.to_owned()) {
            return false;
        }
        let Some(parent) = state
            .elements_by_id
            .get(&current_id)
            .and_then(|index| state.elements.get(*index))
        else {
            return false;
        };
        if element_type(parent) == Some("forGroup") {
            outermost_group_id = Some(current_id.to_owned());
        }
        parent_id = types::parent_group_id(parent);
    }
    let Some(outermost_group_id) = outermost_group_id else {
        return false;
    };
    has_for_group_ancestor(&outermost_group_id, state)
        || (completion.completed.contains(&outermost_group_id)
            && !completion.failed.contains(&outermost_group_id))
}

fn transformation_stage_available(
    runtime_owner_id: &str,
    stage_path: &[String],
    state: &EvaluationState,
) -> bool {
    if stage_path.is_empty() || stage_path == ["final".to_owned()] {
        state.computed_geometry.contains_key(runtime_owner_id)
    } else if stage_path == ["base".to_owned()] {
        state
            .base_transformation_geometry
            .contains_key(runtime_owner_id)
    } else {
        state
            .transformation_stage_geometry
            .contains_key(&transformation_stage_key(runtime_owner_id, stage_path))
    }
}

fn runtime_transformation_targets(
    recipe: &Value,
    source_target: &Value,
    state: &mut EvaluationState,
    scope: Option<&HashMap<ElementId, ElementId>>,
) -> Vec<RuntimeTransformationTarget> {
    let Some(owner_id) = source_target.get("ownerId").and_then(Value::as_str) else {
        return Vec::new();
    };
    let target = RuntimeTransformationTarget {
        source: source_target
            .get("source")
            .and_then(Value::as_str)
            .unwrap_or(owner_id)
            .to_owned(),
        owner_id: owner_id.to_owned(),
        runtime_owner_id: owner_id.to_owned(),
        stage_path: source_target
            .get("stagePath")
            .and_then(Value::as_array)
            .map(|path| {
                path.iter()
                    .filter_map(Value::as_str)
                    .map(ToOwned::to_owned)
                    .collect()
            })
            .unwrap_or_default(),
        endpoint_key: source_target
            .get("endpointKey")
            .and_then(Value::as_str)
            .map(ToOwned::to_owned),
    };
    let rows = state
        .for_group_generated_rows
        .iter()
        .filter(|row| row.template_element_id == target.owner_id)
        .collect::<Vec<_>>();
    if let Some(index_text) = source_target.get("occurrenceIndex").and_then(Value::as_str) {
        let index = index_text.parse::<usize>().ok();
        let Some(row) = index.and_then(|index| rows.get(index)) else {
            if scope.is_some() {
                return Vec::new();
            }
            transformation_recipe_error(
                recipe,
                Some(&target),
                state,
                format!(
                    "generated occurrence「{}」はこの評価位置では利用できません。",
                    target.source
                ),
            );
            return Vec::new();
        };
        if scope.is_some_and(|scope| scope.get(owner_id) != Some(&row.generated_element_id)) {
            return Vec::new();
        }
        return vec![RuntimeTransformationTarget {
            runtime_owner_id: row.generated_element_id.clone(),
            ..target
        }];
    }
    if has_for_group_ancestor(&target.owner_id, state) {
        return rows
            .into_iter()
            .filter(|row| {
                scope.map_or(true, |scope| {
                    scope.get(owner_id) == Some(&row.generated_element_id)
                })
            })
            .map(|row| RuntimeTransformationTarget {
                runtime_owner_id: row.generated_element_id.clone(),
                ..target.clone()
            })
            .collect();
    }
    vec![target]
}

fn transformation_plan_dependency_available(
    dependency: &Value,
    state: &EvaluationState,
    completion: &ElementCompletionFacts<'_>,
    scope: Option<&HashMap<ElementId, ElementId>>,
) -> bool {
    let Some(owner_id) = dependency.get("ownerId").and_then(Value::as_str) else {
        return false;
    };
    let rows = state
        .for_group_generated_rows
        .iter()
        .filter(|row| row.template_element_id == owner_id)
        .collect::<Vec<_>>();
    let stage_path = dependency
        .get("stagePath")
        .and_then(Value::as_array)
        .map(|path| {
            path.iter()
                .filter_map(Value::as_str)
                .map(ToOwned::to_owned)
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    if dependency.get("occurrenceIndex").is_none() {
        if let Some(runtime_id) = scope.and_then(|scope| scope.get(owner_id)) {
            return transformation_stage_available(runtime_id, &stage_path, state);
        }
    }
    if has_for_group_ancestor(owner_id, state) {
        let Some(expected_count) = state
            .for_group_expected_occurrence_count_by_template_id
            .get(owner_id)
            .copied()
        else {
            return false;
        };
        if let Some(index_text) = dependency.get("occurrenceIndex").and_then(Value::as_str) {
            let selected = index_text
                .parse::<usize>()
                .ok()
                .and_then(|index| rows.get(index));
            let Some(row) = selected else {
                return generated_owner_groups_resolved(owner_id, state, completion);
            };
            return transformation_stage_available(&row.generated_element_id, &stage_path, state);
        }
        if rows.len() != expected_count {
            return false;
        }
        if expected_count == 0 {
            return generated_owner_groups_resolved(owner_id, state, completion);
        }
        return rows.iter().all(|row| {
            state
                .computed_geometry
                .contains_key(&row.generated_element_id)
                && !state
                    .errors
                    .iter()
                    .any(|error| error.element_id == row.generated_element_id)
                && transformation_stage_available(&row.generated_element_id, &stage_path, state)
        });
    }
    transformation_stage_available(owner_id, &stage_path, state)
}

fn transformation_recipe_plan_ready(
    recipe_index: usize,
    is_move: bool,
    skipped: bool,
    scalar_binding_resolver: Option<&dyn ScalarDocumentBindingResolver>,
    state: &EvaluationState,
    completion: &ElementCompletionFacts<'_>,
    scope: Option<&HashMap<ElementId, ElementId>>,
) -> bool {
    let Some(plan) = state
        .transformation_dependency_plans
        .as_ref()
        .and_then(Value::as_array)
        .and_then(|plans| {
            plans.iter().find(|plan| {
                plan.get("recipeIndex")
                    .and_then(Value::as_u64)
                    .is_some_and(|index| index as usize == recipe_index)
            })
        })
    else {
        return true;
    };
    let predecessors_ready = plan
        .get("predecessorRecipeIndices")
        .and_then(Value::as_array)
        .map(|predecessors| {
            predecessors.iter().all(|predecessor| {
                predecessor.as_u64().is_some_and(|index| {
                    state
                        .completed_transformation_recipe_indices
                        .contains(&(index as usize))
                        || scope.is_some_and(|scope| {
                            state
                                .transformation_dependency_plans
                                .as_ref()
                                .and_then(Value::as_array)
                                .and_then(|plans| {
                                    plans.iter().find(|prior| {
                                        prior.get("recipeIndex").and_then(Value::as_u64)
                                            == Some(index)
                                    })
                                })
                                .and_then(|prior| prior.get("ownerIds"))
                                .and_then(Value::as_array)
                                .is_some_and(|owners| {
                                    owners.iter().all(|owner| {
                                        owner
                                            .as_str()
                                            .and_then(|owner| scope.get(owner))
                                            .is_some_and(|runtime_id| {
                                                state
                                                    .completed_transformation_targets
                                                    .get(&(index as usize))
                                                    .is_some_and(|done| done.contains(runtime_id))
                                            })
                                    })
                                })
                        })
                })
            })
        })
        .unwrap_or(true);
    if !predecessors_ready {
        return false;
    }
    if !skipped
        && plan
            .get("geometryValuePrerequisites")
            .and_then(Value::as_array)
            .is_some_and(|occurrences| {
                occurrences.iter().any(|occurrence| {
                    geometry_value_runtime::decode_geometry_value_occurrence_payload(occurrence)
                        .ok()
                        .map_or(true, |occurrence| {
                            !state.computed_geometry_values.contains_key(&occurrence)
                                && !state.lazy_geometry_value_programs.contains_key(&occurrence)
                        })
                })
            })
    {
        return false;
    }
    let scalar_prerequisites_ready = skipped
        || plan
            .get("scalarPrerequisites")
            .and_then(Value::as_array)
            .map(|binding_ids| {
                binding_ids.iter().all(|binding_id| {
                    let Some(binding_id) = binding_id.as_str() else {
                        return false;
                    };
                    scalar_binding_resolver.is_some_and(|resolver| {
                        match resolver.resolve_binding(binding_id, state) {
                            ScalarEvaluation::Ok { .. } => true,
                            ScalarEvaluation::Error { issue_code, .. } => {
                                issue_code != "evaluation-binding-unavailable"
                            }
                        }
                    })
                })
            })
            .unwrap_or(true);
    if !scalar_prerequisites_ready {
        return false;
    }
    ["prerequisites", "argumentDependencies"]
        .iter()
        .all(|field| {
            if skipped && *field == "argumentDependencies" {
                return true;
            }
            plan.get(*field)
                .and_then(Value::as_array)
                .map(|dependencies| {
                    dependencies.iter().all(|dependency| {
                        transformation_plan_dependency_available(
                            dependency, state, completion, scope,
                        ) || (*field == "argumentDependencies"
                            && is_move
                            && dependency
                                .get("ownerId")
                                .and_then(Value::as_str)
                                .is_some_and(|owner| {
                                    let id = scope
                                        .and_then(|scope| scope.get(owner))
                                        .map_or(owner, String::as_str);
                                    completion.completed.contains(id)
                                        && !state.base_transformation_geometry.contains_key(id)
                                }))
                    })
                })
                .unwrap_or(true)
        })
}

fn transformation_synthetic_element(
    recipe: &Value,
    targets: &[RuntimeTransformationTarget],
    scope: Option<&HashMap<ElementId, ElementId>>,
) -> Option<Value> {
    let operation = recipe.get("operation")?;
    let construction = recipe.get("construction")?.as_str()?;
    let base = json!({
        "id": recipe.get("id")?,
        "name": construction,
        "activity": "visible"
    });
    Some(match construction {
        "edge" => json!({
            "id": base["id"], "name": base["name"], "activity": "visible", "type": "edge",
            "endpoint1": {"lineId": targets.first()?.runtime_owner_id, "endpointKey": targets.first()?.endpoint_key.as_ref()?},
            "endpoint2": {"lineId": targets.get(1)?.runtime_owner_id, "endpointKey": targets.get(1)?.endpoint_key.as_ref()?},
            "intersectionIndex": operation.get("intersectionIndex")?
        }),
        "extend" => json!({
            "id": base["id"], "name": base["name"], "activity": "visible", "type": "extendTrim",
            "endpoint": {"lineId": targets.first()?.runtime_owner_id, "endpointKey": targets.first()?.endpoint_key.as_ref()?},
            "point": operation.get("point")?
        }),
        "move" => {
            let mut element = json!({
                "id": base["id"], "name": base["name"], "activity": "visible", "type": "move",
                "startPoint": operation.get("startPoint")?,
                "scale": operation.get("scale")?, "angleDeg": operation.get("angleDeg")?,
                "mirrorX": operation.get("mirrorX")?,
                "baseLineIds": targets.iter().map(|target| target.runtime_owner_id.clone()).collect::<Vec<_>>()
            });
            if let Some(end_point) = operation.get("endPoint") {
                element["endPoint"] = end_point.clone();
            }
            element
        }
        "mirrorMove" => {
            // The active generated frame supplies the exact axis identities.
            // An axis outside that frame keeps its resolved authored ID.
            let axis_in_frame = |field: &str| {
                let mut anchor = operation.get(field)?.clone();
                if anchor.get("mode").and_then(Value::as_str) == Some("reference") {
                    if let Some(generated_id) = anchor
                        .get("pointId")
                        .and_then(Value::as_str)
                        .and_then(|id| scope?.get(id))
                    {
                        anchor["pointId"] = Value::String(generated_id.clone());
                    }
                }
                Some(anchor)
            };
            json!({
                "id": base["id"], "name": base["name"], "activity": "visible", "type": "symmetricMove",
                "axisPoint1": axis_in_frame("axisPoint1")?, "axisPoint2": axis_in_frame("axisPoint2")?,
                "baseLineIds": targets.iter().map(|target| target.runtime_owner_id.clone()).collect::<Vec<_>>()
            })
        }
        "reverse" => json!({
            "id": base["id"], "name": base["name"], "activity": "visible", "type": "pathReverse",
            "targetLineId": targets.first()?.runtime_owner_id
        }),
        _ => return None,
    })
}

impl EvaluationState {
    pub(crate) fn frame_diagnostic_count(&self) -> usize {
        self.errors.len()
            + self.geometry_value_errors.len()
            + self.retired_geometry_value_errors.len()
    }

    fn read_geometry_collection(
        &self,
        id: &str,
    ) -> Option<&std::sync::Arc<types::GeometryInputCollectionNode>> {
        self.actual_reads.read("binding", id);
        self.geometry_collection_nodes.get(id)
    }

    // A value lookup consumes its exact occurrence, including when reached
    // through a binder, point projection or selected collection member.
    fn read_geometry_value(&self, occurrence: &GeometryValueOccurrence) -> Option<&Value> {
        self.actual_reads.geometry(occurrence);
        self.computed_geometry_values.get(occurrence)
    }
}

pub(crate) fn selected_transformation_geometry<'a>(
    state: &'a EvaluationState,
    element_id: &str,
    stage_path: Option<&[String]>,
) -> Option<&'a Value> {
    state.actual_reads.stage(element_id, stage_path);
    match stage_path {
        None => state.computed_geometry.get(element_id),
        Some(path) if path.is_empty() || (path.len() == 1 && path[0] == "final") => {
            state.computed_geometry.get(element_id)
        }
        Some(path) if path.len() == 1 && path[0] == "base" => {
            state.base_transformation_geometry.get(element_id)
        }
        Some(path) => state
            .transformation_stage_geometry
            .get(&transformation_stage_key(element_id, path)),
    }
}

fn materialize_transformation_value(value: &Value, state: &EvaluationState) -> Value {
    if value.get("kind").and_then(Value::as_str) == Some("expression") {
        let locals = HashMap::new();
        return numeric_value(value, state, value, &locals, &HashMap::new())
            .map(Value::from)
            .unwrap_or_else(|_| value.clone());
    }
    if value.get("mode").and_then(Value::as_str) == Some("derived") {
        if let (Some(element_id), Some(point_key)) = (
            value.get("elementId").and_then(Value::as_str),
            value.get("pointKey").and_then(Value::as_str),
        ) {
            if let Some(geometry) = selected_transformation_geometry(
                state,
                element_id,
                value
                    .get("stagePath")
                    .and_then(|path| {
                        path.as_array().map(|parts| {
                            parts
                                .iter()
                                .filter_map(Value::as_str)
                                .map(ToOwned::to_owned)
                                .collect::<Vec<_>>()
                        })
                    })
                    .as_deref(),
            ) {
                if let Some(point) = resolve_derived_point(geometry, point_key, state) {
                    return json!({ "mode": "coordinate", "x": point.x, "y": point.y });
                }
            }
        }
    }
    if value.get("mode").and_then(Value::as_str) == Some("reference") {
        if let Some(point_id) = value.get("pointId").and_then(Value::as_str) {
            if let Some(geometry) = selected_transformation_geometry(
                state,
                point_id,
                value
                    .get("stagePath")
                    .and_then(|path| {
                        path.as_array().map(|parts| {
                            parts
                                .iter()
                                .filter_map(Value::as_str)
                                .map(ToOwned::to_owned)
                                .collect::<Vec<_>>()
                        })
                    })
                    .as_deref(),
            ) {
                if let Some(point) = point_from_geometry(geometry) {
                    return json!({ "mode": "coordinate", "x": point.x, "y": point.y });
                }
            }
        }
    }
    if let Some(array) = value.as_array() {
        return Value::Array(
            array
                .iter()
                .map(|item| materialize_transformation_value(item, state))
                .collect(),
        );
    }
    if let Some(object) = value.as_object() {
        return Value::Object(
            object
                .iter()
                .map(|(key, child)| (key.clone(), materialize_transformation_value(child, state)))
                .collect(),
        );
    }
    value.clone()
}

struct TransformationInspection {
    selector: TransformationNumericInspectionSelector,
    attempts: u8,
    committed: Option<CommittedTransformationInspection>,
}

struct CommittedTransformationInspection {
    frame: InspectionFrame,
    value: f64,
    checkpoints: Vec<String>,
}

impl TransformationInspection {
    fn result(self, state: &EvaluationState, all_targets_published: bool) -> Option<Value> {
        let selector = &self.selector;
        let committed = self.committed.filter(|candidate| {
            self.attempts == 1
                && all_targets_published
                && candidate.checkpoints.iter().all(|key| {
                    offset_paths::is_line_like_geometry(
                        state.transformation_stage_geometry.get(key),
                    )
                })
        });
        committed
            .as_ref()
            .and_then(|candidate| {
                candidate
                    .frame
                    .transformation_numeric_result(selector, candidate.value)
            })
            .or_else(|| selector.unavailable())
    }
}

#[derive(Default)]
struct TransformationDispatch<'a> {
    candidate_recipe_indices: Option<&'a HashSet<usize>>,
    module_demand: Option<&'a module_demand::ModuleDemandExecution>,
    scope: Option<&'a HashMap<ElementId, ElementId>>,
    conditional_group_states: Option<&'a HashMap<ElementId, Option<&'static str>>>,
    inspection: Option<&'a mut TransformationInspection>,
}

#[derive(PartialEq)]
enum TransformationGuard {
    Active,
    Skipped,
    Waiting,
}

fn transformation_guard(
    recipe: &Value,
    conditional_group_states: Option<&HashMap<ElementId, Option<&'static str>>>,
    scope: Option<&HashMap<ElementId, ElementId>>,
    mut controllers: Option<&mut Vec<ElementId>>,
) -> TransformationGuard {
    if let Some(guards) = recipe
        .get("runtimeConditionalGuards")
        .and_then(Value::as_array)
    {
        for guard in guards {
            let Some(controller) = guard.get("controllerId").and_then(Value::as_str) else {
                return TransformationGuard::Waiting;
            };
            let runtime_id = scope
                .and_then(|scope| scope.get(controller))
                .map_or(controller, String::as_str);
            let Some(active) = conditional_group_states.and_then(|states| states.get(runtime_id))
            else {
                return TransformationGuard::Waiting;
            };
            let Some(active) = *active else {
                return TransformationGuard::Waiting;
            };
            if let Some(ids) = controllers.as_mut() {
                ids.push(runtime_id.to_owned());
            }
            if Some(active) != guard.get("branch").and_then(Value::as_str) {
                return TransformationGuard::Skipped;
            }
        }
    }
    TransformationGuard::Active
}

fn record_transformation_checkpoint(
    state: &mut EvaluationState,
    key: String,
    geometry: Value,
    observed_checkpoints: &mut Option<Vec<String>>,
) {
    if let Some(checkpoints) = observed_checkpoints.as_mut() {
        checkpoints.push(key.clone());
    }
    state.actual_reads.publish_stage(&key);
    state.transformation_stage_geometry.insert(key, geometry);
}

enum TransformationInvocation<'a> {
    Active {
        inspection: Option<&'a mut TransformationInspection>,
        scope: Option<&'a HashMap<ElementId, ElementId>>,
    },
    Skipped,
}

fn execute_transformation_invocation(
    (recipe, recipe_index): (&Value, usize),
    controllers: &[ElementId],
    targets: &[RuntimeTransformationTarget],
    numeric_entries_by_element_id: &HashMap<ElementId, Vec<ValidatedNumericBinding>>,
    scalar_binding_resolver: Option<&dyn ScalarDocumentBindingResolver>,
    state: &mut EvaluationState,
    invocation: TransformationInvocation<'_>,
) {
    let skipped = matches!(&invocation, TransformationInvocation::Skipped);
    let mut checkpoints = state.schedule_journal.is_some().then(Vec::new);
    let completed = execute_transformation_invocation_observed(
        (recipe, recipe_index, controllers),
        targets,
        numeric_entries_by_element_id,
        scalar_binding_resolver,
        state,
        invocation,
        &mut checkpoints,
    );
    if let (Some(journal), Some(checkpoints)) = (state.schedule_journal.as_mut(), checkpoints) {
        let targets = targets
            .iter()
            .map(|target| {
                serde_json::json!({
                    "ownerId": target.owner_id, "runtimeOwnerId": target.runtime_owner_id,
                    "stagePath": target.stage_path, "endpointKey": target.endpoint_key,
                })
            })
            .collect();
        journal.transformation(
            recipe.get("id").and_then(Value::as_str).unwrap_or_default(),
            if !completed {
                "failed"
            } else if skipped {
                "skipped"
            } else {
                "executed"
            },
            targets,
            checkpoints,
        );
    }
}

fn execute_transformation_invocation_observed(
    recipe: (&Value, usize, &[ElementId]),
    targets: &[RuntimeTransformationTarget],
    numeric_entries_by_element_id: &HashMap<ElementId, Vec<ValidatedNumericBinding>>,
    scalar_binding_resolver: Option<&dyn ScalarDocumentBindingResolver>,
    state: &mut EvaluationState,
    invocation: TransformationInvocation<'_>,
    stage_receipt: &mut Option<Vec<String>>,
) -> bool {
    let (recipe, recipe_index, controllers) = recipe;
    let recipe_id = recipe.get("id").and_then(Value::as_str).unwrap_or_default();
    if targets.is_empty() {
        return false;
    }
    // A template can run once per row. Couple only targets that actually
    // execute together. Skipped targets retain independent input prefixes.
    let skipped = matches!(invocation, TransformationInvocation::Skipped);
    let begin = |reads: &module_demand::ActualReads, targets: &[RuntimeTransformationTarget]| {
        let frame = reads.frame();
        if frame == 0 {
            return None;
        }
        let scope = reads.enter("local", &frame.to_string());
        for controller in controllers {
            reads.read("element", controller);
        }
        if !skipped {
            reads.read("transformation-recipe", &format!("recipe:{recipe_id}"));
        }
        for target in targets {
            reads.read("element", &target.runtime_owner_id);
            reads.previous_publication(&target.runtime_owner_id);
        }
        Some(scope)
    };
    let _invocation = (!skipped).then(|| begin(&state.actual_reads, targets));
    let mut inputs = HashMap::<ElementId, Value>::new();
    for target in targets {
        let input = if target.stage_path.is_empty()
            || (target.stage_path.len() == 1 && target.stage_path[0] == "final")
        {
            state
                .computed_geometry
                .get(&target.runtime_owner_id)
                .cloned()
        } else if target.stage_path == ["base".to_owned()] {
            state
                .base_transformation_geometry
                .get(&target.runtime_owner_id)
                .cloned()
        } else {
            state
                .transformation_stage_geometry
                .get(&transformation_stage_key(
                    &target.runtime_owner_id,
                    &target.stage_path,
                ))
                .cloned()
        };
        let Some(input) = input else {
            transformation_recipe_error(
                recipe,
                Some(target),
                state,
                format!(
                    "transformation target「{}」の stage geometry は利用できません。",
                    target.source
                ),
            );
            return false;
        };
        inputs.insert(target.runtime_owner_id.clone(), input);
    }
    let original = targets
        .iter()
        .map(|target| {
            (
                target.runtime_owner_id.clone(),
                state
                    .computed_geometry
                    .get(&target.runtime_owner_id)
                    .cloned(),
            )
        })
        .collect::<HashMap<_, _>>();
    for (id, input) in inputs {
        state.computed_geometry.insert(id, input);
    }
    let mut observed = None;
    let mut selection = None;
    let mut kernel_committed = false;
    if let TransformationInvocation::Active { inspection, scope } = invocation {
        let selected = inspection.filter(|request| request.selector.recipe_id == recipe_id);
        let selected = selected.and_then(|request| {
            request.attempts = request.attempts.saturating_add(1);
            request.committed = None;
            (request.attempts == 1).then_some(request)
        });

        let Some(raw_synthetic) = transformation_synthetic_element(recipe, targets, scope) else {
            return false;
        };
        let error_count_before = state.errors.len();
        let source_order = recipe
            .get("runtimeSourceOrder")
            .or_else(|| recipe.get("sourceStatementIndex"))
            .and_then(Value::as_u64)
            .map(|order| order as usize);
        selection = selected.filter(|request| {
            let selector = &request.selector;
            let Some(source_targets) = recipe.get("targets").and_then(Value::as_array) else {
                return false;
            };
            let mut authored = drawable_provenance(state);
            recipe.get("construction").and_then(Value::as_str)
                == Some(selector.construction.as_str())
                && recipe.pointer("/operation/kind").and_then(Value::as_str)
                    == Some(selector.construction.as_str())
                && recipe.get("enabled").and_then(Value::as_bool) == Some(true)
                && recipe.get("sourceStatementId").and_then(Value::as_str)
                    == Some(selector.source_statement_id.as_str())
                && recipe.get("sourceStatementIndex").and_then(Value::as_u64)
                    == Some(selector.source_statement_index as u64)
                && source_order == Some(selector.source_order)
                && recipe.get("stageName").and_then(Value::as_str)
                    == Some(selector.stage_name.as_str())
                && recipe
                    .get("recipeOwnerPath")
                    .and_then(Value::as_array)
                    .is_some_and(Vec::is_empty)
                && recipe.get("runtimeInstancePath").is_none()
                && source_targets.len() == selector.targets.len()
                && targets.len() == selector.targets.len()
                && selector
                    .targets
                    .iter()
                    .zip(source_targets)
                    .zip(targets)
                    .all(|((requested, source), target)| {
                        let owner = requested.owner_id.as_str();
                        source.get("ownerId").and_then(Value::as_str) == Some(owner)
                            && source
                                .get("stagePath")
                                .and_then(Value::as_array)
                                .is_some_and(Vec::is_empty)
                            && source.get("occurrenceIndex").is_none()
                            && source.get("endpointKey").and_then(Value::as_str)
                                == requested.endpoint_key.as_deref()
                            && target.owner_id == owner
                            && target.runtime_owner_id == owner
                            && target.stage_path.is_empty()
                            && target.endpoint_key == requested.endpoint_key
                            && authored(owner)
                            && offset_paths::is_line_like_geometry(
                                state.computed_geometry.get(owner),
                            )
                    })
        });

        let scalar_materialized = if let Some(entries) =
            numeric_entries_by_element_id.get(recipe_id)
        {
            let materialized_module = recipe
                .get("runtimeInstancePath")
                .and_then(Value::as_array)
                .is_some_and(|path| !path.is_empty());
            let measurements_only = materialized_module
                && !entries.is_empty()
                && entries
                    .iter()
                    .all(ValidatedNumericBinding::is_binding_free_direct_path_distance);
            let empty_resolver = geometry_value_runtime::EmptyBindingResolver::default();
            // This binding-free expression needs geometry stages, not a
            // canonical scalar-program resolver.
            let resolver = scalar_binding_resolver.or_else(|| {
                measurements_only.then_some(&empty_resolver as &dyn ScalarDocumentBindingResolver)
            });
            let Some(resolver) = resolver else {
                state.errors.push(geometry_error(
                    &raw_synthetic,
                    "transformation numeric bindings require the compiled scalar binding resolver"
                        .to_owned(),
                ));
                for (id, previous) in &original {
                    if let Some(previous) = previous {
                        state.computed_geometry.insert(id.clone(), previous.clone());
                    } else {
                        state.computed_geometry.remove(id);
                    }
                }
                return false;
            };
            let materialized = if let Some(request) = selection.as_ref() {
                apply_numeric_bindings_for_transformation_inspection(
                    &raw_synthetic,
                    entries,
                    resolver,
                    source_order,
                    state,
                    &request.selector,
                    &mut observed,
                )
            } else if materialized_module
                && entries
                    .iter()
                    .any(ValidatedNumericBinding::is_binding_free_direct_path_distance)
            {
                let recipe_position = recipe
                    .get("runtimeSourceOrder")
                    .or_else(|| recipe.get("sourceStatementIndex"))
                    .and_then(Value::as_f64);
                apply_numeric_bindings_at_recipe_position(
                    &raw_synthetic,
                    entries,
                    resolver,
                    source_order,
                    recipe_position,
                    state,
                )
            } else {
                apply_numeric_bindings(&raw_synthetic, Some(entries), resolver, source_order, state)
            };
            match materialized {
                Ok(materialized) => materialized,
                Err(errors) => {
                    state.errors.extend(errors);
                    for target in targets {
                        let id = &target.runtime_owner_id;
                        if target.stage_path.is_empty() || target.stage_path == ["final".to_owned()]
                        {
                            state.computed_geometry.remove(id);
                        } else if let Some(previous) = original.get(id).and_then(Option::as_ref) {
                            state.computed_geometry.insert(id.clone(), previous.clone());
                        } else {
                            state.computed_geometry.remove(id);
                        }
                    }
                    return false;
                }
            }
        } else {
            raw_synthetic
        };
        let synthetic = materialize_transformation_value(&scalar_materialized, state);
        kernel_committed = if recipe
            .get("enabled")
            .and_then(Value::as_bool)
            .unwrap_or(true)
        {
            let local_variables = (HashMap::new(), HashMap::new());
            match recipe.get("construction").and_then(Value::as_str) {
                Some("edge") => evaluate_edge_with_commit(&synthetic, &local_variables, state),
                Some("extend") => {
                    evaluate_extend_trim_with_commit(&synthetic, &local_variables, state)
                }
                Some("move") => evaluate_move_with_commit(&synthetic, &local_variables, state),
                Some("mirrorMove") => {
                    evaluate_symmetric_move_with_commit(&synthetic, &local_variables, state)
                }
                Some("reverse") => {
                    evaluate_path_reverse(&synthetic, state);
                    false
                }
                _ => false,
            }
        } else {
            false
        };
        if state.errors.len() != error_count_before {
            let is_move = recipe.get("construction").and_then(Value::as_str) == Some("move");
            for target in targets {
                let id = &target.runtime_owner_id;
                if is_move && target.stage_path.is_empty() {
                    state.computed_geometry.remove(id);
                } else if let Some(previous) = original.get(id).and_then(Option::as_ref) {
                    state.computed_geometry.insert(id.clone(), previous.clone());
                } else {
                    state.computed_geometry.remove(id);
                }
            }
            return false;
        }
    }
    let stage_name = recipe.get("stageName").and_then(Value::as_str);
    let alias = recipe
        .get("id")
        .and_then(Value::as_str)
        .map(|id| format!("$recipe-prefix:{id}"));
    let mut observed_checkpoints = observed.as_ref().map(|_| Vec::new());
    let mut terminal_targets = 0;
    for target in targets {
        let Some(output) = state
            .computed_geometry
            .get(&target.runtime_owner_id)
            .cloned()
        else {
            continue;
        };
        let _unchanged = skipped.then(|| begin(&state.actual_reads, std::slice::from_ref(target)));
        if target.stage_path.is_empty() {
            state.actual_reads.publish_current(&target.runtime_owner_id);
        }
        if let Some(stage_name) = stage_name {
            if let Some(alias) = alias.as_ref().filter(|alias| {
                target.stage_path.is_empty()
                    && state
                        .transformation_dependency_plans
                        .as_ref()
                        .and_then(Value::as_array)
                        .and_then(|plans| plans.get(recipe_index))
                        .filter(|plan| plan.get("recipeId") == recipe.get("id"))
                        .and_then(|plan| plan.get("outputStages"))
                        .and_then(Value::as_array)
                        .is_some_and(|stages| {
                            stages.iter().any(|stage| {
                                stage.get("ownerId").and_then(Value::as_str)
                                    == Some(target.owner_id.as_str())
                                    && stage
                                        .get("stagePath")
                                        .and_then(Value::as_array)
                                        .is_some_and(|path| {
                                            path.len() == 1
                                                && path[0].as_str() == Some(alias.as_str())
                                        })
                            })
                        })
            }) {
                let key =
                    transformation_stage_key(&target.runtime_owner_id, std::slice::from_ref(alias));
                if let Some(receipt) = stage_receipt.as_mut() {
                    receipt.push(key.clone());
                }
                record_transformation_checkpoint(
                    state,
                    key,
                    output.clone(),
                    &mut observed_checkpoints,
                );
            }
            let mut path = target.stage_path.clone();
            path.push(stage_name.to_owned());
            let key = transformation_stage_key(&target.runtime_owner_id, &path);
            if let Some(receipt) = stage_receipt.as_mut() {
                receipt.push(key.clone());
            }
            record_transformation_checkpoint(state, key, output.clone(), &mut observed_checkpoints);
            if observed_checkpoints.is_some() && offset_paths::is_line_like_geometry(Some(&output))
            {
                terminal_targets += 1;
            }
            path.push("final".to_owned());
            let key = transformation_stage_key(&target.runtime_owner_id, &path);
            if let Some(receipt) = stage_receipt.as_mut() {
                receipt.push(key.clone());
            }
            record_transformation_checkpoint(state, key, output, &mut observed_checkpoints);
        } else if !target.stage_path.is_empty() {
            let mut path = target.stage_path.clone();
            path.push("final".to_owned());
            let key = transformation_stage_key(&target.runtime_owner_id, &path);
            if let Some(receipt) = stage_receipt.as_mut() {
                receipt.push(key.clone());
            }
            state.actual_reads.publish_stage(&key);
            state.transformation_stage_geometry.insert(key, output);
        }
    }
    if let (Some(request), Some((frame, value)), Some(checkpoints)) =
        (selection, observed, observed_checkpoints)
    {
        if kernel_committed && terminal_targets == request.selector.targets.len() {
            request.committed = Some(CommittedTransformationInspection {
                frame,
                value,
                checkpoints,
            });
        }
    }
    for target in targets {
        if !target.stage_path.is_empty() {
            if let Some(previous) = original
                .get(&target.runtime_owner_id)
                .and_then(Clone::clone)
            {
                state
                    .computed_geometry
                    .insert(target.runtime_owner_id.clone(), previous);
            }
        }
    }
    true
}

#[allow(clippy::too_many_arguments)]
fn execute_transformation_recipes_through(
    recipes: &[Value],
    numeric_entries_by_element_id: &HashMap<ElementId, Vec<ValidatedNumericBinding>>,
    scalar_binding_resolver: Option<&dyn ScalarDocumentBindingResolver>,
    completion: &ElementCompletionFacts<'_>,
    state: &mut EvaluationState,
    scope: Option<&HashMap<ElementId, ElementId>>,
    conditional_group_states: &HashMap<ElementId, Option<&'static str>>,
    module_demand: Option<&module_demand::ModuleDemandExecution>,
) {
    execute_transformation_recipes_selected(
        recipes,
        numeric_entries_by_element_id,
        scalar_binding_resolver,
        completion,
        state,
        TransformationDispatch {
            scope,
            module_demand,
            conditional_group_states: Some(conditional_group_states),
            ..TransformationDispatch::default()
        },
    );
}

fn execute_transformation_recipes_selected(
    recipes: &[Value],
    numeric_entries_by_element_id: &HashMap<ElementId, Vec<ValidatedNumericBinding>>,
    scalar_binding_resolver: Option<&dyn ScalarDocumentBindingResolver>,
    completion: &ElementCompletionFacts<'_>,
    state: &mut EvaluationState,
    mut dispatch: TransformationDispatch<'_>,
) -> bool {
    let TransformationDispatch {
        candidate_recipe_indices,
        scope,
        conditional_group_states,
        module_demand,
        ..
    } = dispatch;
    for (recipe_index, recipe) in recipes.iter().enumerate() {
        if candidate_recipe_indices.is_some_and(|indices| !indices.contains(&recipe_index))
            || module_demand.is_some_and(|demand| !demand.allows_recipe(recipe))
        {
            continue;
        }
        if state
            .completed_transformation_recipe_indices
            .contains(&recipe_index)
        {
            continue;
        }
        let source_targets = recipe
            .get("targets")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        if scope.is_some_and(|scope| {
            source_targets.iter().any(|target| {
                target
                    .get("ownerId")
                    .and_then(Value::as_str)
                    .map_or(true, |owner| !scope.contains_key(owner))
            })
        }) {
            continue;
        }
        // A selector for a different generated occurrence publishes an
        // unchanged anonymous prefix in this frame, with the same owner id.
        if let (Some(scope), Some(prefix)) =
            (scope, recipe.get("stageName").and_then(Value::as_str))
        {
            let already_done = source_targets.iter().all(|target| {
                target
                    .get("ownerId")
                    .and_then(Value::as_str)
                    .and_then(|owner| scope.get(owner))
                    .is_some_and(|id| {
                        state
                            .completed_transformation_targets
                            .get(&recipe_index)
                            .is_some_and(|done| done.contains(id))
                    })
            });
            if already_done {
                continue;
            }
            let is_noop = source_targets.iter().any(|target| {
                runtime_transformation_targets(recipe, target, state, Some(scope)).is_empty()
            });
            if is_noop {
                let predecessors_ready =
                    recipes[..recipe_index]
                        .iter()
                        .enumerate()
                        .all(|(prior_index, prior)| {
                            prior
                                .get("targets")
                                .and_then(Value::as_array)
                                .map_or(true, |targets| {
                                    targets.iter().all(|target| {
                                        let owner = target.get("ownerId").and_then(Value::as_str);
                                        let shared = source_targets.iter().any(|current| {
                                            current.get("ownerId").and_then(Value::as_str) == owner
                                        });
                                        !shared
                                            || owner.and_then(|owner| scope.get(owner)).is_some_and(
                                                |id| {
                                                    state
                                                        .completed_transformation_targets
                                                        .get(&prior_index)
                                                        .is_some_and(|done| done.contains(id))
                                                },
                                            )
                                    })
                                })
                        });
                if predecessors_ready {
                    for target in &source_targets {
                        if let Some(id) = target
                            .get("ownerId")
                            .and_then(Value::as_str)
                            .and_then(|owner| scope.get(owner))
                        {
                            if state
                                .completed_transformation_targets
                                .get(&recipe_index)
                                .is_some_and(|done| done.contains(id))
                            {
                                continue;
                            }
                            if let Some(geometry) = state.computed_geometry.get(id).cloned() {
                                let key = transformation_stage_key(id, &[prefix.to_owned()]);
                                if let Some(journal) = state.schedule_journal.as_mut() {
                                    journal.transformation(recipe.get("id").and_then(Value::as_str).unwrap_or_default(), "prefix",
                                        vec![serde_json::json!({"ownerId": target.get("ownerId"), "runtimeOwnerId": id, "stagePath": [], "endpointKey": target.get("endpointKey")})],
                                        vec![key.clone()]);
                                }
                                let _stage = state.actual_reads.enter("geometry-stage", &key);
                                state.actual_reads.previous_publication(id);
                                state.transformation_stage_geometry.insert(key, geometry);
                                state
                                    .completed_transformation_targets
                                    .entry(recipe_index)
                                    .or_default()
                                    .insert(id.clone());
                            }
                        }
                    }
                }
                continue;
            }
        }
        let mut controllers = Vec::new();
        let guard = transformation_guard(
            recipe,
            conditional_group_states,
            scope,
            module_demand.map(|_| &mut controllers),
        );
        if guard == TransformationGuard::Waiting {
            // Generated controllers have no root receipt. A global dispatch
            // may retire (but cannot rerun) fully receipted generated frames.
            if scope.is_none()
                && !source_targets.is_empty()
                && source_targets.iter().all(|target| {
                    let Some(owner_id) = target.get("ownerId").and_then(Value::as_str) else {
                        return false;
                    };
                    if target.get("occurrenceIndex").is_some() {
                        return false;
                    }
                    let Some(expected) = state
                        .for_group_expected_occurrence_count_by_template_id
                        .get(owner_id)
                    else {
                        return false;
                    };
                    let rows = state
                        .for_group_generated_rows
                        .iter()
                        .filter(|row| row.template_element_id == owner_id)
                        .collect::<Vec<_>>();
                    *expected == rows.len()
                        && generated_owner_groups_resolved(owner_id, state, completion)
                        && rows.iter().all(|row| {
                            state
                                .completed_transformation_targets
                                .get(&recipe_index)
                                .is_some_and(|done| done.contains(&row.generated_element_id))
                        })
                })
            {
                state
                    .completed_transformation_recipe_indices
                    .insert(recipe_index);
            }
            continue;
        }
        let skipped = guard == TransformationGuard::Skipped;
        if !transformation_recipe_plan_ready(
            recipe_index,
            recipe.get("construction").and_then(Value::as_str) == Some("move"),
            skipped,
            scalar_binding_resolver,
            state,
            completion,
            scope,
        ) {
            continue;
        }
        if let Some(resolver) = scalar_binding_resolver.filter(|_| !skipped) {
            let occurrences = state
                .transformation_dependency_plans
                .as_ref()
                .and_then(Value::as_array)
                .and_then(|plans| {
                    plans.iter().find(|plan| {
                        plan.get("recipeIndex").and_then(Value::as_u64) == Some(recipe_index as u64)
                    })
                })
                .and_then(|plan| plan.get("geometryValuePrerequisites"))
                .and_then(Value::as_array)
                .map(|values| {
                    values
                        .iter()
                        .filter_map(|value| {
                            geometry_value_runtime::decode_geometry_value_occurrence_payload(value)
                                .ok()
                        })
                        .collect::<Vec<_>>()
                })
                .unwrap_or_default();
            let mut ready = true;
            for occurrence in occurrences {
                if line_geometry_input::materialize_geometry_value_occurrence(
                    &occurrence,
                    resolver,
                    state,
                )
                .is_err()
                    || !state.computed_geometry_values.contains_key(&occurrence)
                {
                    ready = false;
                    break;
                }
            }
            if !ready {
                continue;
            }
        }
        let source_targets = recipe
            .get("targets")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        if source_targets.iter().any(|target| {
            !transformation_plan_dependency_available(target, state, completion, scope)
        }) {
            continue;
        }
        let targets = source_targets
            .iter()
            .map(|target| {
                runtime_transformation_targets(recipe, target, state, scope)
                    .into_iter()
                    .filter(|target| {
                        !state
                            .completed_transformation_targets
                            .get(&recipe_index)
                            .is_some_and(|done| done.contains(&target.runtime_owner_id))
                    })
                    .collect::<Vec<_>>()
            })
            .collect::<Vec<_>>();
        if targets.iter().flatten().any(|target| {
            if target.stage_path.is_empty()
                || (target.stage_path.len() == 1 && target.stage_path[0] == "final")
            {
                !state
                    .computed_geometry
                    .contains_key(&target.runtime_owner_id)
            } else if target.stage_path == ["base".to_owned()] {
                !state
                    .base_transformation_geometry
                    .contains_key(&target.runtime_owner_id)
            } else {
                !state
                    .transformation_stage_geometry
                    .contains_key(&transformation_stage_key(
                        &target.runtime_owner_id,
                        &target.stage_path,
                    ))
            }
        }) {
            continue;
        }
        if !targets.is_empty() && targets.iter().any(Vec::is_empty) {
            // Empty bulk selections are resolved no-ops. A missing indexed
            // occurrence has already emitted its diagnostic and must not be
            // retried at every scheduler boundary.
            if scope.is_none() {
                state
                    .completed_transformation_recipe_indices
                    .insert(recipe_index);
            }
        } else if !targets.is_empty() {
            let runtime_ids = targets
                .iter()
                .flatten()
                .map(|target| target.runtime_owner_id.clone())
                .collect::<Vec<_>>();
            if recipe.get("construction").and_then(Value::as_str) == Some("edge")
                && targets.iter().any(|targets| targets.len() > 1)
            {
                let count = targets.iter().map(Vec::len).max().unwrap_or(0);
                for index in 0..count {
                    let pair = targets
                        .iter()
                        .map(|targets| {
                            targets
                                .get(index)
                                .or_else(|| (targets.len() == 1).then(|| &targets[0]))
                                .cloned()
                        })
                        .collect::<Option<Vec<_>>>();
                    if let Some(pair) = pair {
                        execute_transformation_invocation(
                            (recipe, recipe_index),
                            &controllers,
                            &pair,
                            numeric_entries_by_element_id,
                            scalar_binding_resolver,
                            state,
                            if skipped {
                                TransformationInvocation::Skipped
                            } else {
                                TransformationInvocation::Active {
                                    inspection: dispatch.inspection.as_deref_mut(),
                                    scope,
                                }
                            },
                        );
                    }
                }
            } else if recipe.get("construction").and_then(Value::as_str) == Some("reverse") {
                for target in targets.iter().flatten() {
                    execute_transformation_invocation(
                        (recipe, recipe_index),
                        &controllers,
                        std::slice::from_ref(target),
                        numeric_entries_by_element_id,
                        scalar_binding_resolver,
                        state,
                        if skipped {
                            TransformationInvocation::Skipped
                        } else {
                            TransformationInvocation::Active {
                                inspection: dispatch.inspection.as_deref_mut(),
                                scope,
                            }
                        },
                    );
                }
            } else {
                execute_transformation_invocation(
                    (recipe, recipe_index),
                    &controllers,
                    &targets.into_iter().flatten().collect::<Vec<_>>(),
                    numeric_entries_by_element_id,
                    scalar_binding_resolver,
                    state,
                    if skipped {
                        TransformationInvocation::Skipped
                    } else {
                        TransformationInvocation::Active {
                            inspection: dispatch.inspection.as_deref_mut(),
                            scope,
                        }
                    },
                );
            }
            state
                .completed_transformation_targets
                .entry(recipe_index)
                .or_default()
                .extend(runtime_ids);
            if scope.is_none() {
                state
                    .completed_transformation_recipe_indices
                    .insert(recipe_index);
                if candidate_recipe_indices.is_none()
                    && recipe.get("construction").and_then(Value::as_str) == Some("move")
                    && recipe
                        .get("runtimeInstancePath")
                        .and_then(Value::as_array)
                        .is_some_and(|path| !path.is_empty())
                {
                    // Publish the body snapshot before subsequent caller recipes.
                    return true;
                }
            }
        }
    }
    false
}

#[cfg(test)]
fn evaluate_document_input(input: EvaluationInput) -> EvaluationPayload {
    // Task 17 shadow validator: when a typed-expression payload is present,
    // defensively validate it. The result is intentionally discarded -
    // Task 21 connects it to real evaluation. No caller populates this
    // field today, so this branch never runs in current production use.
    if let Some(payload) = input.scalar_expression_payload.as_ref() {
        let _ = validate_typed_expression_payload(payload);
    }
    let scalar_program = input
        .scalar_program
        .as_ref()
        .map(|program| {
            match input
                .inspection_selector
                .as_ref()
                .and_then(local_loop_inspection::requested_const_binding)
            {
                Some(binding) => validate_scalar_program_for_inspection(program, Some(binding)),
                None => validate_scalar_program_payload(program),
            }
        })
        .transpose()
        .expect("evaluation test input scalar_program must be valid");
    let binding_versions = input
        .binding_versions
        .as_ref()
        .map(|payload| {
            if input.inspection_selector.is_some() {
                scalars::validate_binding_versions_for_inspection(
                    payload,
                    &input.elements,
                    input.inspection_selector.as_ref(),
                )
            } else {
                validate_binding_versions_payload(payload, &input.elements)
            }
        })
        .transpose()
        .expect("evaluation test input binding_versions must be valid");
    let property_bindings =
        decode_property_bindings(&input, scalar_program.as_ref(), binding_versions.as_ref())
            .expect("evaluation test input property_bindings must be valid");
    let (geometry_collection_nodes, optional_geometry_iteration_sources) =
        decode_geometry_collection_nodes(input.geometry_collection_nodes.as_ref())
            .expect("evaluation test input geometry_collection_nodes must be valid");
    let numeric_bindings = decode_numeric_bindings(
        &input,
        scalar_program.as_ref(),
        binding_versions.as_ref(),
        &geometry_collection_nodes,
    )
    .expect("evaluation test input numeric_bindings must be valid");
    let condition_expressions = decode_condition_expressions(&input)
        .expect("evaluation test input condition_expressions must be valid");
    let text_templates =
        decode_text_templates(&input, scalar_program.as_ref(), binding_versions.as_ref())
            .expect("evaluation test input text_templates must be valid");
    let text_property_bindings =
        decode_text_property_bindings(&input, scalar_program.as_ref(), binding_versions.as_ref())
            .expect("evaluation test input text_property_bindings must be valid");
    let geometry_value_program = geometry_value_runtime::decode_geometry_value_program(
        input.geometry_value_program.as_ref(),
    )
    .expect("evaluation test input geometry_value_program must be valid");
    let geometry_input_targets =
        decode_geometry_input_targets(input.geometry_input_targets.as_ref())
            .expect("evaluation test input geometry_input_targets must be valid");
    let conditional_dependency_graph = decode_conditional_dependency_graph(
        input
            .scalar_expression_payload
            .as_ref()
            .and_then(|payload| payload.get("conditionalDependencyGraph")),
    )
    .expect("evaluation test input conditional_dependency_graph must be valid");
    if let Some(graph) = conditional_dependency_graph.as_ref() {
        graph
            .validate_conditional_frame_preparations(
                &input.elements,
                binding_versions.as_ref(),
                scalar_program.as_ref(),
                &geometry_value_program,
            )
            .expect("conditional frame preparation payload must be valid");
        graph
            .validate_ordered_generated_occurrence_reads(&input)
            .expect("ordered generated occurrence read payload must be valid");
    }
    let module_parameter_occurrence_targets = decode_module_parameter_occurrence_targets(&input)
        .expect("evaluation test input module parameter occurrences must be valid");
    evaluate_document_input_with_scalar_program(
        input,
        DecodedScalarPayloads {
            scalar_program,
            binding_versions,
            property_bindings,
            numeric_bindings,
            condition_expressions,
            text_templates,
            text_property_bindings,
            geometry_value_program,
            geometry_input_targets,
            module_parameter_occurrence_targets,
            geometry_collection_nodes,
            optional_geometry_iteration_sources,
            conditional_dependency_graph,
        },
        false,
    )
}

fn discard_module_instance_geometry(
    state: &mut EvaluationState,
    snapshot: &types::ModuleMaterializationSnapshotInput,
    isolation: Option<&types::ExtractFailureIsolation>,
) {
    let instance_path = &snapshot.instance_path;
    let mut descendant_ids = snapshot
        .descendant_ids
        .iter()
        .cloned()
        .collect::<HashSet<_>>();
    descendant_ids.extend(
        state
            .for_group_generated_rows
            .iter()
            .filter(|row| snapshot.descendant_ids.contains(&row.template_element_id))
            .map(|row| row.generated_element_id.clone()),
    );
    state.instance_base_geometry.remove(&snapshot.instance_id);
    if let Some(isolation) = isolation {
        let failures = state
            .errors
            .iter()
            .filter(|error| descendant_ids.contains(&error.element_id))
            .collect::<Vec<_>>();
        let value_failures = state
            .geometry_value_errors
            .iter()
            .filter(|error| {
                !instance_path.is_empty()
                    && instance_path
                        .iter()
                        .zip(&error.occurrence.instance_path)
                        .all(|(a, b)| a == b)
                    && error.occurrence.instance_path.len() >= instance_path.len()
            })
            .collect::<Vec<_>>();
        if !failures.is_empty() || !value_failures.is_empty() {
            let isolated_elements = failures.iter().all(|error| {
                let id = state
                    .for_group_generated_rows
                    .iter()
                    .find(|row| row.generated_element_id == error.element_id)
                    .map(|row| &row.template_element_id)
                    .unwrap_or(&error.element_id);
                isolation.element_ids.contains(id)
            });
            if isolated_elements
                && value_failures.iter().all(|error| {
                    isolation
                        .value_source_statement_ids
                        .contains(&error.occurrence.source_statement_id)
                })
            {
                return;
            }
        }
    }
    state
        .computed_geometry
        .retain(|id, _| !descendant_ids.contains(id));
    state
        .mirror_copy_previews
        .retain(|id, _| !descendant_ids.contains(id));
    state
        .mirror_copy_preview_order
        .retain(|id| !descendant_ids.contains(id));
    state
        .base_transformation_geometry
        .retain(|id, _| !descendant_ids.contains(id));
    state
        .pre_mutation_geometry
        .retain(|id, _| !descendant_ids.contains(id));
    state
        .computed_geometry_order
        .retain(|id| !descendant_ids.contains(id));
    state.transformation_stage_geometry.retain(|key, _| {
        !descendant_ids
            .iter()
            .any(|id| key.starts_with(&format!("{id}\u{0}")))
    });
    state.computed_geometry_values.retain(|occurrence, _| {
        occurrence.instance_path.len() < instance_path.len()
            || !instance_path
                .iter()
                .zip(&occurrence.instance_path)
                .all(|(left, right)| left == right)
    });
    state.explicit_none_geometry_values.retain(|occurrence| {
        occurrence.instance_path.len() < instance_path.len()
            || !instance_path
                .iter()
                .zip(&occurrence.instance_path)
                .all(|(left, right)| left == right)
    });
    state.geometry_mutation_executions.retain(|execution| {
        !descendant_ids.contains(&execution.mutation_element_id)
            && !execution
                .target_element_ids
                .iter()
                .any(|id| descendant_ids.contains(id))
    });
}

struct GeneratedVisibilityAdmission {
    id: ElementId,
    loop_id: ElementId,
    template_id: ElementId,
}

struct GeneratedRuntimeAdmission<'a> {
    id: &'a str,
    template_id: &'a str,
    loop_id: Option<&'a str>,
    instance_is_visible: bool,
    drawable_scope: bool,
    may_replay: bool,
}

// A demand expansion can re-enter a previously admitted ordinary (including
// container-only) occurrence. Retain its exact runtime identity and replace
// the current payload, but do not repeat its metadata admission. This does
// not retire its evaluation: the scheduler still runs the live container.
fn admit_generated_runtime_element(
    state: &mut EvaluationState,
    generated_element: &Value,
    admission: GeneratedRuntimeAdmission<'_>,
    effective_visible_element_ids: &mut Vec<ElementId>,
    visibility_admissions: Option<&mut Vec<GeneratedVisibilityAdmission>>,
) {
    let existing = if admission.may_replay {
        state.elements_by_id.get(admission.id).copied()
    } else {
        None
    };
    if existing.is_none() && admission.drawable_scope {
        if let (Some(admissions), Some(loop_id)) = (visibility_admissions, admission.loop_id) {
            admissions.push(GeneratedVisibilityAdmission {
                id: admission.id.to_owned(),
                loop_id: loop_id.to_owned(),
                template_id: admission.template_id.to_owned(),
            });
        }
    }
    if admission.drawable_scope
        && admission.instance_is_visible
        && effective_visible_element_ids
            .iter()
            .any(|id| id == admission.template_id)
        && (existing.is_none()
            || !effective_visible_element_ids
                .iter()
                .any(|id| id == admission.id))
    {
        effective_visible_element_ids.push(admission.id.to_owned());
    }
    if let Some(index) = existing {
        state.elements[index] = generated_element.clone();
    } else {
        state
            .elements_by_id
            .insert(admission.id.to_owned(), state.elements.len());
        state.elements.push(generated_element.clone());
    }
}

fn ordered_enabled_drawable(
    id: &str,
    state: &EvaluationState,
    bound_enabled_ids: &HashSet<ElementId>,
) -> bool {
    let lookup = |id| {
        state
            .elements_by_id
            .get(id)
            .and_then(|index| state.elements.get(*index))
    };
    let Some(mut element) = lookup(id) else {
        return false;
    };
    let kind = element_type(element);
    if kind.is_none()
        || types::element_type_without_own_drawable_geometry(kind)
        || matches!(
            kind,
            Some(
                "group"
                    | "conditionalGroup"
                    | "forGroup"
                    | "moduleInstance"
                    | "materializedPoint"
                    | "materializedLine"
                    | "materializedPath"
                    | "splitLine"
                    | "copyLine"
                    | "symmetricCopyLine"
            )
        )
    {
        return false;
    }
    let mut seen = HashSet::new();
    while let Some(parent_field) = element.get("parentGroupId").filter(|v| !v.is_null()) {
        let Some(parent_id) = parent_field.as_str() else {
            return false;
        };
        if bound_enabled_ids.contains(parent_id) || !seen.insert(parent_id) {
            return false;
        }
        let Some(parent) = lookup(parent_id).filter(|parent| element_type(parent) == Some("group"))
        else {
            return false;
        };
        element = parent;
    }
    true
}

// Select inspection work before the two document indexes. No-selector uses
// the original inserts/filter-map with no duplicate discriminant or callback.
fn numeric_inspection_element_index<const TRACK: bool>(
    elements: &[Value],
    mut duplicate: impl FnMut(&str),
) -> HashMap<ElementId, usize> {
    let mut index_by_id = HashMap::new();
    for (index, element) in elements.iter().enumerate() {
        if let Some(id) = element_id(element) {
            if TRACK {
                if index_by_id.insert(id, index).is_some() {
                    if let Some(id) = element["id"].as_str() {
                        duplicate(id);
                    }
                }
            } else {
                index_by_id.insert(id, index);
            }
        }
    }
    index_by_id
}

fn numeric_inspection_statement_index<const TRACK: bool>(
    entries: Option<&Value>,
    mut observe: impl FnMut(&str),
) -> HashMap<ElementId, usize> {
    entries
        .and_then(Value::as_array)
        .map(|entries| {
            entries
                .iter()
                .filter_map(|entry| {
                    let element_id = entry.get("elementId")?.as_str()?;
                    if TRACK {
                        observe(element_id);
                    }
                    Some((
                        element_id.to_owned(),
                        entry.get("statementIndex")?.as_u64()? as usize,
                    ))
                })
                .collect()
        })
        .unwrap_or_default()
}

fn evaluate_document_input_with_scalar_program(
    input: EvaluationInput,
    decoded: DecodedScalarPayloads,
    capture_schedule_receipt: bool,
) -> EvaluationPayload {
    let inspection_selector = input
        .inspection_selector
        .as_ref()
        .and_then(InspectionSelector::parse)
        .map(|mut selector| {
            selector.bind_graph_line_proof(
                input
                    .module_materialization
                    .as_ref()
                    .and_then(|module| module.selected_graph_line_proof.as_ref()),
            );
            selector
        });
    if inspection_selector
        .as_ref()
        .and_then(InspectionSelector::graph_carry_witness)
        .is_some()
    {
        evaluate_document_input_with_graph_carry::<true>(
            input,
            decoded,
            inspection_selector,
            capture_schedule_receipt,
        )
    } else {
        evaluate_document_input_with_graph_carry::<false>(
            input,
            decoded,
            inspection_selector,
            capture_schedule_receipt,
        )
    }
}

fn evaluate_document_input_with_graph_carry<const GRAPH_REQUEST: bool>(
    input: EvaluationInput,
    decoded: DecodedScalarPayloads,
    inspection_selector: Option<InspectionSelector>,
    capture_schedule_receipt: bool,
) -> EvaluationPayload {
    let DecodedScalarPayloads {
        scalar_program,
        binding_versions,
        property_bindings,
        numeric_bindings,
        condition_expressions,
        text_templates,
        text_property_bindings,
        geometry_value_program,
        geometry_input_targets,
        module_parameter_occurrence_targets,
        geometry_collection_nodes,
        optional_geometry_iteration_sources,
        conditional_dependency_graph,
    } = decoded;
    let carry_release_occurrences = geometry_collection_authority::carry_release_occurrences(
        &geometry_collection_nodes,
        binding_versions.as_ref(),
    );
    let (paired_input, paired_terminal) = input
        .inspection_selector
        .as_ref()
        .filter(|_| {
            input.evaluation_limit_index.is_none() && input.module_materialization.is_none()
        })
        .and_then(|packet| {
            generated_occurrence_input_inspection::parse_local_range_generated_pair(
                packet,
                &input.elements,
                binding_versions.as_ref()?,
                &geometry_input_targets,
            )
        })
        .unzip();
    let paired_generated_input = paired_input.is_some();
    let generated_occurrence_input_inspection = paired_input.or_else(|| {
        input
            .inspection_selector
            .as_ref()
            .filter(|_| input.evaluation_limit_index.is_none())
            .and_then(|packet| {
                generated_occurrence_input_inspection::GeneratedOccurrenceInputInspection::parse(
                    packet,
                    &geometry_input_targets,
                    &input.elements,
                    binding_versions.as_ref(),
                    numeric_bindings.as_deref(),
                    input.module_materialization.as_ref(),
                    input.geometry_value_program.as_ref(),
                )
            })
    });
    let drawable_inspection_selector = input
        .inspection_selector
        .as_ref()
        .and_then(DrawableNumericInspectionSelector::parse);
    let drawable_property_selector = input
        .inspection_selector
        .as_ref()
        .and_then(DrawablePropertyInspectionSelector::parse);
    let text_raw_selector = input
        .inspection_selector
        .as_ref()
        .and_then(TextRawNumericInspectionSelector::parse);
    let unique_raw_text = text_raw_selector.as_ref().is_some_and(|selector| {
        input
            .elements
            .iter()
            .filter(|element| {
                element.get("id").and_then(Value::as_str) == Some(selector.element_id.as_str())
            })
            .take(2)
            .count()
            == 1
    });
    let mut text_raw_attempts = 0u8;
    let mut inspected_raw_text = None;
    let mut property_attempts = 0u8;
    let mut inspected_property = None;
    let duplicate_property_owner = drawable_property_selector.as_ref().is_some_and(|selector| {
        input
            .elements
            .iter()
            .filter(|element| {
                element.get("id").and_then(Value::as_str) == Some(selector.element_id.as_str())
            })
            .take(2)
            .count()
            != 1
    });
    let mut transformation_inspection = input
        .inspection_selector
        .as_ref()
        .filter(|_| input.module_materialization.is_none())
        .and_then(TransformationNumericInspectionSelector::parse)
        .map(|selector| TransformationInspection {
            selector,
            attempts: 0,
            committed: None,
        });
    let mut inspected_coordinate = None;
    let mut inspected_literal_coordinate = None;
    let mut inspected_legacy_coordinate = None;
    let legacy_root_scope = input.module_materialization.is_none();
    let generated_legacy_selector = input
        .inspection_selector
        .as_ref()
        .filter(|_| {
            input.evaluation_limit_index.is_none() && input.module_materialization.is_none()
        })
        .and_then(generated_legacy_range_inspection::GeneratedLegacySelector::parse);
    let mut duplicate_generated_legacy_owner = false;
    let mut duplicate_legacy_owner = false;
    let mut coordinate_attempts = 0u8;
    let evaluation_limit_index = input
        .evaluation_limit_index
        .unwrap_or(input.elements.len())
        .min(input.elements.len());
    let drawing_modifiers = input
        .drawing_modifiers
        .unwrap_or_else(|| Value::Array(Vec::new()));
    let selected_legacy_element = drawable_inspection_selector
        .as_ref()
        .filter(|selector| selector.is_legacy())
        .map(|selector| selector.element_id.as_str());
    let element_index_by_id =
        if selected_legacy_element.is_some() || generated_legacy_selector.is_some() {
            numeric_inspection_element_index::<true>(&input.elements, |id| {
                duplicate_legacy_owner |= selected_legacy_element == Some(id);
                duplicate_generated_legacy_owner |=
                    generated_legacy_selector.as_ref().is_some_and(|selector| {
                        id == selector.owner_element_id || id == selector.template_element_id
                    });
            })
        } else {
            numeric_inspection_element_index::<false>(&input.elements, |_| {})
        };
    let evaluation_indices = if let Some(order) = input.evaluation_order.as_ref() {
        let mut indices = Vec::with_capacity(evaluation_limit_index);
        let mut seen = HashSet::new();
        for id in order {
            if let Some(index) = element_index_by_id.get(id).copied() {
                if index < evaluation_limit_index && seen.insert(index) {
                    indices.push(index);
                }
            }
        }
        for index in 0..evaluation_limit_index {
            if seen.insert(index) {
                indices.push(index);
            }
        }
        indices
    } else {
        (0..evaluation_limit_index).collect()
    };
    let evaluated_elements = evaluation_indices
        .iter()
        .map(|index| input.elements[*index].clone())
        .collect::<Vec<_>>();
    let transformation_payload = input.transformation_recipes.clone();
    let transformation_recipes = transformation_payload
        .as_ref()
        .and_then(|value| value.get("recipes"))
        .and_then(Value::as_array)
        .cloned()
        .or_else(|| {
            transformation_payload
                .as_ref()
                .and_then(Value::as_array)
                .cloned()
        })
        .unwrap_or_default();
    let transformation_dependency_plans = transformation_payload
        .as_ref()
        .and_then(|value| value.get("dependencyPlans"))
        .cloned();
    let mut generated_statement_matches = (0u8, 0u8);
    let source_statement_indices = if let Some(selector) = generated_legacy_selector.as_ref() {
        numeric_inspection_statement_index::<true>(input.source_statement_indices.as_ref(), |id| {
            if id == selector.owner_element_id {
                generated_statement_matches.0 = generated_statement_matches.0.saturating_add(1);
            } else if id == selector.template_element_id {
                generated_statement_matches.1 = generated_statement_matches.1.saturating_add(1);
            }
        })
    } else {
        numeric_inspection_statement_index::<false>(input.source_statement_indices.as_ref(), |_| {})
    };
    let instance_snapshots = input
        .module_materialization
        .as_ref()
        .map(|materialization| materialization.instances.clone())
        .unwrap_or_default();
    let mut module_parameter_occurrences = Vec::new();
    let extract_failure_isolation = input
        .module_materialization
        .as_ref()
        .and_then(|materialization| materialization.extract_failure_isolation.as_ref());
    let evaluated_ids: HashSet<ElementId> =
        evaluated_elements.iter().filter_map(element_id).collect();
    let source_effective_drawing_modifier_runtime =
        effective_drawing_modifier_runtime_by_element_id(&input.elements, Some(&drawing_modifiers));
    let activities = effective_activity_by_runtime(&source_effective_drawing_modifier_runtime);
    let group_states = group_state_by_element_id(&input.elements, &activities);
    let elements_by_id: HashMap<_, _> = input
        .elements
        .iter()
        .enumerate()
        .filter_map(|(index, element)| element_id(element).map(|id| (id, index)))
        .collect();
    let generated_terminal = generated_legacy_selector
        .filter(|selector| {
            !duplicate_generated_legacy_owner
                && generated_statement_matches == (1, 1)
                && selector.admits_execution(binding_versions.as_ref())
                && selector.admits(&input.elements, &elements_by_id, &source_statement_indices)
        })
        .and_then(|selector| {
            let mut terminal = local_loop_inspection::LocalLoopInspection::parse(
                &selector.binder_packet(),
                selector.is_ordered(),
            )?;
            terminal.generated_legacy = Some(
                generated_legacy_range_inspection::GeneratedLegacyRangeInspection::new(selector)?,
            );
            Some(terminal)
        });
    let local_loop_inspection = input
        .inspection_selector
        .as_ref()
        .filter(|_| input.evaluation_limit_index.is_none())
        .and_then(|request| {
            let inspection = local_loop_inspection::LocalLoopInspection::parse(
                request,
                binding_versions.is_some(),
            )?;
            if inspection.carry_phase_owner().is_some_and(|owner| {
                input
                    .elements
                    .iter()
                    .filter(|element| element.get("id").and_then(Value::as_str) == Some(owner))
                    .take(2)
                    .count()
                    != 1
            }) {
                return None;
            }
            let Some((loop_id, instance_id)) = inspection.module_target() else {
                return input.module_materialization.is_none().then_some(inspection);
            };
            let materialization = input.module_materialization.as_ref()?;
            let [instance] = materialization.instances.as_slice() else {
                return None;
            };
            let owner = binding_versions
                .as_ref()?
                .for_group_owners_by_element_id
                .get(loop_id)?;
            let element = input.elements.get(*elements_by_id.get(loop_id)?)?;
            let parent = input.elements.get(*elements_by_id.get(instance_id)?)?;
            let parent_is_admitted = if let Some(outer_id) = inspection.generated_module_outer() {
                let outer = input.elements.get(*elements_by_id.get(outer_id)?)?;
                parent["parentGroupId"].as_str() == Some(outer_id)
                    && element_type(outer) == Some("forGroup")
                    && outer.get("parentGroupId").map_or(true, Value::is_null)
                    && outer.get("iterationSource").map_or(true, Value::is_null)
            } else {
                true // The existing nongenerated Module lane keeps its original checks.
            };
            (parent_is_admitted
                && instance.instance_id == instance_id
                && instance.instance_path.len() == 1
                && element_type(parent) == Some("moduleInstance")
                && element["parentGroupId"].as_str() == Some(instance_id)
                && owner.module_execution_owner
                && inspection.matches_module_owner(
                    &owner.owner_statement_id,
                    &owner.scope_id,
                    &owner.iteration_binding_id,
                ))
            .then_some(inspection)
        });
    let local_loop_inspection = generated_terminal
        .or(local_loop_inspection)
        .or(paired_terminal);

    let mut module_loop_inspection_batch = input
        .inspection_selector
        .as_ref()
        .filter(|_| input.evaluation_limit_index.is_none())
        .and_then(|request| {
            let versions = binding_versions.as_ref()?;
            let materialization = input.module_materialization.as_ref()?;
            if materialization.instances.len() > 256 {
                return None;
            }
            let batch = local_loop_inspection::ModuleLoopInspectionBatch::parse(request, true)?;
            let instances = materialization
                .instances
                .iter()
                .map(|instance| (instance.instance_id.as_str(), instance))
                .collect::<HashMap<_, _>>();
            if instances.len() != materialization.instances.len() {
                return None;
            }
            let proof = materialization.loop_inspection_census.as_ref()?;
            let budget = 1_048_576usize;
            let selector_bytes =
                local_loop_inspection::bounded_json_bytes(request.get("selector")?, budget)?;
            local_loop_inspection::bounded_json_bytes(proof, budget.checked_sub(selector_bytes)?)?;
            if proof.get("instances")?.as_array()?.len() != instances.len() {
                return None;
            }
            let proof = ModuleLoopMaterializationCensus::deserialize(proof).ok()?;
            if proof.definition.statement_id.is_empty() || proof.loop_statement_id.is_empty() {
                return None;
            }
            // Compiler provenance supplies the authored definition for every actual
            // snapshot. Reconstruct the requested loop's canonical owners here;
            // the selector is not evidence about completeness or relatedness.
            let mut seen = HashSet::new();
            let mut expected = HashMap::new();
            let mut remaining_owner_bytes = selector_bytes;
            let mut remaining_paths = 20_000usize;
            for entry in &proof.instances {
                let id = entry.instance_id.as_str();
                let path = &instances.get(id)?.instance_path;
                if !seen.insert(id)
                    || entry.definition.statement_id.is_empty()
                    || path.is_empty()
                    || path.len() > 256
                {
                    return None;
                }
                remaining_paths = remaining_paths.checked_sub(path.len())?;
                if entry.definition != proof.definition {
                    continue;
                }
                // Even malformed identities cannot cause unbounded scratch
                // construction by repeating a long authored statement ID.
                remaining_owner_bytes =
                    remaining_owner_bytes.checked_sub(proof.loop_statement_id.len())?;
                for segment in path {
                    remaining_owner_bytes = remaining_owner_bytes.checked_sub(segment.len())?;
                }
                let parts = std::iter::once("moduleBody".to_owned())
                    .chain(path.iter().cloned())
                    .chain(std::iter::once(proof.loop_statement_id.clone()))
                    .collect::<Vec<_>>();
                expected.insert(
                    id,
                    format!("module-runtime:{}", encode_identity_tuple(&parts)),
                );
            }
            let mut remaining_parents = 20_000usize;
            for member in batch.members() {
                let loop_id = member["ownerElementId"].as_str()?;
                let instance_id = member["moduleInstanceId"].as_str()?;
                if expected.remove(instance_id)?.as_str() != loop_id {
                    return None;
                }
                let instance = instances.get(instance_id)?;
                let owner = versions.for_group_owners_by_element_id.get(loop_id)?;
                let element = input.elements.get(*elements_by_id.get(loop_id)?)?;
                if instance.instance_path.is_empty() || instance.instance_path.len() > 256 {
                    return None;
                }
                let generated = if let Some(outer_id) =
                    member.pointer("/ancestor/ownerId").and_then(Value::as_str)
                {
                    let outer = input.elements.get(*elements_by_id.get(outer_id)?)?;
                    let parent = input.elements.get(*elements_by_id.get(instance_id)?)?;
                    if instance.instance_path.len() != 1
                        || element_type(parent) != Some("moduleInstance")
                        || parent["parentGroupId"].as_str() != Some(outer_id)
                        || element_type(outer) != Some("forGroup")
                        || !outer.get("parentGroupId").map_or(true, Value::is_null)
                        || !outer.get("iterationSource").map_or(true, Value::is_null)
                        || !versions
                            .for_group_owners_by_element_id
                            .contains_key(outer_id)
                    {
                        return None;
                    }
                    true
                } else {
                    false
                };
                remaining_parents = remaining_parents.checked_sub(instance.instance_path.len())?;
                let mut next = (!generated).then_some(instance_id);
                for depth in (1..=if generated {
                    0
                } else {
                    instance.instance_path.len()
                })
                    .rev()
                {
                    let id = next?;
                    let ancestor = instances.get(id)?;
                    let parent = input.elements.get(*elements_by_id.get(id)?)?;
                    if element_type(parent) != Some("moduleInstance")
                        || ancestor.instance_path != instance.instance_path[..depth]
                        || depth == 1 && !parent.get("parentGroupId").map_or(true, Value::is_null)
                    {
                        return None;
                    }
                    next = parent["parentGroupId"].as_str();
                }
                if next.is_some()
                    || element_type(element) != Some("forGroup")
                    || element["parentGroupId"].as_str() != Some(instance_id)
                    || !owner.module_execution_owner
                    || member["ownerStatementId"].as_str()
                        != Some(owner.owner_statement_id.as_str())
                    || member["scopeId"].as_str() != Some(owner.scope_id.as_str())
                    || member["iterationBindingId"].as_str()
                        != Some(owner.iteration_binding_id.as_str())
                    || (member["selected"]["kind"] == "binder"
                        && member["selected"]["sourceOrder"].as_u64()
                            != versions
                                .element_source_orders
                                .get(loop_id)
                                .map(|position| *position as u64))
                {
                    return None;
                }
            }
            expected.is_empty().then_some(batch)
        });
    let generated_read_availability = if let Some(ownership) = input
        .module_materialization
        .as_ref()
        .and_then(|materialization| materialization.generated_read_binding_ownership.as_ref())
    {
        let generated_binding_ids = module_demand::executable_binding_ids(
            binding_versions.as_ref(),
            scalar_program.as_ref(),
        );
        let mut ordered_read_bindings = HashSet::new();
        let mut binding_scopes = HashMap::<String, Option<String>>::new();
        if let Some(versions) = binding_versions.as_ref() {
            for version in &versions.versions {
                if version
                    .control
                    .get("ownerChain")
                    .and_then(Value::as_array)
                    .is_some_and(|owners| {
                        owners
                            .iter()
                            .any(|owner| owner["kind"].as_str() == Some("forGroup"))
                    })
                {
                    ordered_read_bindings.insert(version.binding_id.clone());
                }
                let scope = version
                    .control
                    .get("scopeId")
                    .and_then(Value::as_str)
                    .map(str::to_owned);
                binding_scopes
                    .entry(version.binding_id.clone())
                    .and_modify(|previous| {
                        if *previous != scope {
                            *previous = None;
                        }
                    })
                    .or_insert(scope);
            }
        } else if let Some(program) = scalar_program.as_ref() {
            for statement in &program.statements {
                if statement.iteration_owner_binding_id.is_some() {
                    ordered_read_bindings.insert(statement.binding_id.clone());
                }
                binding_scopes.insert(
                    statement.binding_id.clone(),
                    statement.inspection_scope_id.clone(),
                );
            }
        }
        generated_read_availability::GeneratedReadAvailability::new(
            &input.elements,
            &instance_snapshots,
            Some(ownership),
            &generated_binding_ids,
            &ordered_read_bindings,
            &binding_scopes,
        )
    } else {
        Default::default()
    };
    let mut state = EvaluationState {
        generated_read_availability,
        actual_reads: Default::default(),
        schedule_journal: capture_schedule_receipt.then(schedule_journal::ScheduleJournal::new),
        local_loop_inspection,
        effective_style: source_effective_drawing_modifier_runtime,
        lazy_geometry_value_programs: input
            .geometry_value_program
            .as_ref()
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .zip(geometry_value_program.iter())
            .filter(|(_, entry)| {
                entry.lazy
                    && (entry.occurrence.mapped_member_index.is_none()
                        || !entry.frame_owner_ids.is_empty())
            })
            .map(|(source, entry)| (entry.occurrence.clone(), source.clone()))
            .collect(),
        elements_by_id,
        elements: input.elements,
        group_states,
        drawing_modifiers,
        computed_geometry: HashMap::new(),
        mirror_copy_previews: HashMap::new(),
        mirror_copy_preview_order: Vec::new(),
        base_transformation_geometry: HashMap::new(),
        transformation_stage_geometry: HashMap::new(),
        completed_transformation_recipe_indices: HashSet::new(),
        completed_transformation_targets: HashMap::new(),
        transformation_dependency_plans,
        computed_geometry_values: HashMap::new(),
        explicit_none_geometry_values: Default::default(),
        geometry_input_targets,
        geometry_frame_map_sources: None,
        geometry_collection_nodes: geometry_collection_nodes
            .into_iter()
            .map(|(value_id, node)| (value_id, std::sync::Arc::new(node)))
            .collect(),
        optional_geometry_iteration_sources,
        explicit_none_geometry_binders: std::collections::HashSet::new(),
        geometry_match_scalar_bindings: Default::default(),
        geometry_value_binders: HashMap::new(),
        loop_member_frames: loop_member_runtime::LoopMemberFrames::from_targets(
            conditional_dependency_graph
                .as_ref()
                .map(|graph| graph.loop_member_targets.as_slice())
                .unwrap_or(&[]),
        ),
        generated_input_values: Default::default(),
        for_group_generated_rows: Vec::new(),
        for_group_expected_occurrence_count_by_template_id: HashMap::new(),
        scoped_generated_expected_counts: Default::default(),
        computed_geometry_order: Vec::new(),
        pre_mutation_geometry: HashMap::new(),
        consumed_geometry_inputs: HashMap::new(),
        generated_occurrence_input_inspection,
        geometry_mutation_executions: Vec::new(),
        condition_evaluation_traces: Default::default(),
        instance_base_geometry: HashMap::new(),
        errors: Vec::new(),
        geometry_value_errors: Vec::new(),
        retired_geometry_value_errors: Vec::new(),
        inactive_geometry_value_instance_paths: Vec::new(),
        warnings: Vec::new(),
    };
    let module_instance_ids_within_evaluation_limit = instance_snapshots
        .iter()
        .filter(|snapshot| {
            evaluated_ids.contains(&snapshot.instance_id)
                && snapshot
                    .descendant_ids
                    .iter()
                    .all(|id| evaluated_ids.contains(id))
        })
        .map(|snapshot| snapshot.instance_id.clone())
        .collect::<HashSet<_>>();
    // An immutable read of an excluded public instance must be unavailable
    // before scalar/geometry-value evaluation, just like an inactive branch.
    for snapshot in &instance_snapshots {
        if !module_instance_ids_within_evaluation_limit.contains(&snapshot.instance_id) {
            state
                .generated_read_availability
                .exclude_instance(&snapshot.instance_id);
            geometry_value_runtime::mark_geometry_value_instance_inactive(
                &mut state,
                &snapshot.instance_path,
            );
        }
    }
    let mut conditional_group_states = HashMap::<ElementId, Option<&'static str>>::new();
    let mut condition_inactive_ids = HashSet::<ElementId>::new();
    let mut effective_enabled_ids = HashSet::<ElementId>::new();
    let mut effective_enabled_order = Vec::<ElementId>::new();
    let template_descendant_ids = for_group_template_descendant_ids(&state.elements);
    let mut completed_element_ids = HashSet::<ElementId>::new();
    let mut captured_instance_ids = HashSet::<ElementId>::new();
    let mut completed_instance_ids = HashSet::<ElementId>::new();
    let mut failed_instance_ids = HashSet::<ElementId>::new();
    let mut failed_element_ids = HashSet::<ElementId>::new();
    let mut evaluation_limit_excluded_element_ids = HashSet::<ElementId>::new();
    #[cfg(test)]
    let issue1519_snapshot_index_build_started =
        issue1519_stage_probe_is_active().then(std::time::Instant::now);
    let mut snapshot_completion_candidates_by_id = HashMap::<ElementId, Vec<usize>>::new();
    let mut snapshot_exclusion_candidates_by_id = HashMap::<ElementId, Vec<usize>>::new();
    #[cfg(test)]
    let mut issue1519_snapshot_index_snapshot_visits = 0_u64;
    #[cfg(test)]
    let mut issue1519_snapshot_index_descendant_id_visits = 0_u64;
    let snapshot_completion_ids_by_index = if geometry_value_program.is_empty() {
        let mut completion_ids_by_snapshot = Vec::with_capacity(instance_snapshots.len());
        for (snapshot_index, snapshot) in instance_snapshots.iter().enumerate() {
            #[cfg(test)]
            if issue1519_snapshot_index_build_started.is_some() {
                issue1519_snapshot_index_snapshot_visits += 1;
            }
            // Snapshots outside the fixed evaluation window are already
            // terminally unavailable. The former scan marked them captured
            // on its first call and no other owner reads this private set.
            if !module_instance_ids_within_evaluation_limit.contains(&snapshot.instance_id) {
                captured_instance_ids.insert(snapshot.instance_id.clone());
                completion_ids_by_snapshot.push(Vec::new());
                continue;
            }
            let mut indexed_completion_ids = HashSet::new();
            let mut completion_ids = Vec::with_capacity(snapshot.descendant_ids.len());
            let mut indexed_descendant_ids = HashSet::new();
            for descendant_id in &snapshot.descendant_ids {
                #[cfg(test)]
                if issue1519_snapshot_index_build_started.is_some() {
                    issue1519_snapshot_index_descendant_id_visits += 1;
                }
                let completion_id = effective_module_snapshot_completion_id(&state, descendant_id);
                completion_ids.push(completion_id.clone());
                if indexed_completion_ids.insert(completion_id.clone()) {
                    snapshot_completion_candidates_by_id
                        .entry(completion_id.clone())
                        .or_default()
                        .push(snapshot_index);
                }
                if indexed_descendant_ids.insert(descendant_id.clone()) {
                    snapshot_exclusion_candidates_by_id
                        .entry(descendant_id.clone())
                        .or_default()
                        .push(snapshot_index);
                }
            }
            completion_ids_by_snapshot.push(completion_ids);
        }
        Some(completion_ids_by_snapshot)
    } else {
        None
    };
    #[cfg(test)]
    if snapshot_completion_ids_by_index.is_some() {
        if let Some(started) = issue1519_snapshot_index_build_started {
            issue1519_record_snapshot_index_build(
                started.elapsed(),
                issue1519_snapshot_index_snapshot_visits,
                issue1519_snapshot_index_descendant_id_visits,
            );
        }
    }
    #[cfg(test)]
    let issue1519_effective_completion_ids_by_snapshot = if issue1519_stage_probe_is_active() {
        snapshot_completion_ids_by_index
            .as_ref()
            .map(|snapshots| {
                snapshots
                    .iter()
                    .map(|ids| ids.iter().cloned().collect::<HashSet<_>>())
                    .collect::<Vec<_>>()
            })
            .unwrap_or_default()
    } else {
        Vec::new()
    };
    let capture_completed_instances =
        |state: &mut EvaluationState,
         completed_element_ids: &HashSet<ElementId>,
         captured_instance_ids: &mut HashSet<ElementId>,
         completed_instance_ids: &mut HashSet<ElementId>,
         failed_instance_ids: &mut HashSet<ElementId>,
         failed_element_ids: &HashSet<ElementId>,
         evaluation_limit_excluded_element_ids: &HashSet<ElementId>,
         evaluated_geometry_value_entries: &[bool],
         module_demand: Option<&module_demand::ModuleDemandExecution>,
         scalar_receipts: (Option<&dyn ScalarDocumentBindingResolver>, bool),
         completion_event_id: Option<&ElementId>| {
            #[cfg(test)]
            let issue1519_capture_probe_started =
                issue1519_stage_probe_is_active().then(std::time::Instant::now);
            #[cfg(test)]
            let mut issue1519_snapshot_inspections = 0_u64;
            #[cfg(test)]
            let mut issue1519_uncaptured_snapshot_inspections = 0_u64;
            #[cfg(test)]
            let mut issue1519_irrelevant_snapshot_inspections = 0_u64;
            #[cfg(test)]
            let mut issue1519_irrelevant_uncaptured_snapshot_inspections = 0_u64;
            #[cfg(test)]
            let mut issue1519_descendant_completion_id_visits = 0_u64;
            #[cfg(test)]
            let mut issue1519_descendant_completion_checks = 0_u64;
            let candidate_snapshot_indices = match (
                snapshot_completion_ids_by_index.as_ref(),
                completion_event_id,
            ) {
                (Some(_), Some(event_id)) => {
                    let mut candidates = snapshot_completion_candidates_by_id
                        .get(event_id)
                        .into_iter()
                        .flatten()
                        .chain(
                            snapshot_exclusion_candidates_by_id
                                .get(event_id)
                                .into_iter()
                                .flatten(),
                        )
                        .copied()
                        .collect::<Vec<_>>();
                    candidates.sort_unstable();
                    candidates.dedup();
                    candidates
                }
                _ => (0..instance_snapshots.len()).collect(),
            };
            for snapshot_index in candidate_snapshot_indices {
                let snapshot = &instance_snapshots[snapshot_index];
                #[cfg(test)]
                if issue1519_capture_probe_started.is_some() {
                    issue1519_snapshot_inspections += 1;
                }
                #[cfg(test)]
                if let Some(event_id) = completion_event_id.filter(|_| {
                    issue1519_capture_probe_started.is_some() && geometry_value_program.is_empty()
                }) {
                    let completion_related = issue1519_effective_completion_ids_by_snapshot
                        .get(snapshot_index)
                        .is_some_and(|ids| ids.contains(event_id));
                    let exclusion_related = snapshot.descendant_ids.iter().any(|id| id == event_id);
                    if !completion_related && !exclusion_related {
                        issue1519_irrelevant_snapshot_inspections += 1;
                        if !captured_instance_ids.contains(&snapshot.instance_id) {
                            issue1519_irrelevant_uncaptured_snapshot_inspections += 1;
                        }
                    }
                }
                if captured_instance_ids.contains(&snapshot.instance_id)
                    || module_demand.is_some_and(|demand| {
                        !demand.requests_instance(&snapshot.instance_id)
                            || (template_descendant_ids.contains(&snapshot.instance_id)
                                && demand.is_sparse_instance(&snapshot.instance_id))
                    })
                {
                    continue;
                }
                #[cfg(test)]
                if issue1519_capture_probe_started.is_some() {
                    issue1519_uncaptured_snapshot_inspections += 1;
                }
                if !evaluated_ids.contains(&snapshot.instance_id)
                    || !snapshot
                        .descendant_ids
                        .iter()
                        .all(|id| evaluated_ids.contains(id))
                    || snapshot
                        .descendant_ids
                        .iter()
                        .any(|id| evaluation_limit_excluded_element_ids.contains(id))
                {
                    captured_instance_ids.insert(snapshot.instance_id.clone());
                    continue;
                }
                let computed_completion_ids =
                    snapshot_completion_ids_by_index.is_none().then(|| {
                        snapshot
                            .descendant_ids
                            .iter()
                            .map(|id| {
                                #[cfg(test)]
                                if issue1519_capture_probe_started.is_some() {
                                    issue1519_descendant_completion_id_visits += 1;
                                }
                                effective_module_snapshot_completion_id(state, id)
                            })
                            .collect::<Vec<_>>()
                    });
                let completion_ids = snapshot_completion_ids_by_index
                    .as_ref()
                    .map(|ids| ids[snapshot_index].as_slice())
                    .or(computed_completion_ids.as_deref())
                    .expect("snapshot completion IDs are indexed or computed by the fallback");
                #[cfg(test)]
                {
                    let completion_ids_ready = completion_ids.iter().all(|id| {
                        if issue1519_capture_probe_started.is_some() {
                            issue1519_descendant_completion_checks += 1;
                        }
                        module_demand.is_some_and(|demand| !demand.allows_element(id))
                            || completed_element_ids.contains(id)
                    });
                    if !completion_ids_ready {
                        continue;
                    }
                }
                #[cfg(not(test))]
                if !completion_ids.iter().all(|id| {
                    module_demand.is_some_and(|demand| !demand.allows_element(id))
                        || completed_element_ids.contains(id)
                }) {
                    continue;
                }
                let runtime_descendant_ids = snapshot
                    .descendant_ids
                    .iter()
                    .filter(|id| module_demand.map_or(true, |demand| demand.allows_element(id)))
                    .flat_map(|id| {
                        if template_descendant_ids.contains(id) {
                            state
                                .for_group_generated_rows
                                .iter()
                                .filter(|row| &row.template_element_id == id)
                                .map(|row| row.generated_element_id.clone())
                                .collect::<Vec<_>>()
                        } else {
                            vec![id.clone()]
                        }
                    })
                    .collect::<Vec<_>>();
                let instance_path = &snapshot.instance_path;
                let mut failed_body_move = false;
                let pending_body_move = !instance_path.is_empty()
                    && transformation_recipes.iter().enumerate().any(|(index, recipe)| {
                        if module_demand.is_some_and(|demand|!demand.allows_recipe(recipe)){return false;}
                        if recipe.get("construction").and_then(Value::as_str) != Some("move")
                            || recipe.get("enabled").and_then(Value::as_bool) == Some(false)
                            || !recipe.get("runtimeInstancePath").and_then(Value::as_array).is_some_and(|path| {
                                path.len() >= instance_path.len() && instance_path.iter().zip(path).all(|(part, value)| value.as_str() == Some(part))
                            })
                        {
                            return false;
                        }
                        if recipe.get("id").and_then(Value::as_str).is_some_and(|id| state.errors.iter().any(|error| error.element_id == id)) {
                            failed_body_move = true;
                        }
                        !state.completed_transformation_recipe_indices.contains(&index)
                            && recipe.get("targets").and_then(Value::as_array).is_some_and(|targets| targets.iter().any(|target| {
                                target.get("ownerId").and_then(Value::as_str).is_some_and(|owner| {
                                    state.computed_geometry.contains_key(owner) ||
                                    state.for_group_generated_rows.iter().any(|row| row.template_element_id == owner &&
                                        state.computed_geometry.contains_key(&row.generated_element_id) &&
                                        !state.completed_transformation_targets.get(&index).is_some_and(|done| done.contains(&row.generated_element_id))
                                    )
                                })
                            }))
                    });
                if pending_body_move {
                    continue;
                }

                let has_unevaluated_geometry_value =
                    geometry_value_program
                        .iter()
                        .enumerate()
                        .any(|(index, entry)| {
                            entry.occurrence.instance_path.len() >= instance_path.len()
                                && instance_path
                                    .iter()
                                    .zip(&entry.occurrence.instance_path)
                                    .all(|(left, right)| left == right)
                                && module_demand
                                    .map_or(true, |demand| demand.allows_geometry_value(entry))
                                && !evaluated_geometry_value_entries
                                    .get(index)
                                    .copied()
                                    .unwrap_or(false)
                        });
                let has_geometry_value_failure = !instance_path.is_empty()
                    && state
                        .geometry_value_errors
                        .iter()
                        .chain(state.retired_geometry_value_errors.iter())
                        .any(|error| {
                            error.occurrence.instance_path.len() >= instance_path.len()
                                && instance_path
                                    .iter()
                                    .zip(&error.occurrence.instance_path)
                                    .all(|(left, right)| left == right)
                        });
                let mut pending_scalar = false;
                let mut scalar_failure = None;
                if let Some(demand) = module_demand {
                    for binding in demand.atomic_scalar_bindings(&snapshot.instance_id) {
                        let Some(resolver) = scalar_receipts.0 else {
                            pending_scalar = true;
                            continue;
                        };
                        let mut evaluation = resolver.peek_binding(binding);
                        if evaluation.is_none()
                            && scalar_receipts.1
                            && !has_unevaluated_geometry_value
                        {
                            let _ = resolver.resolve_binding(binding, state);
                            evaluation = resolver.peek_binding(binding);
                        }
                        match evaluation {
                            Some(ScalarEvaluation::Error { issue_code, .. }) => {
                                scalar_failure = Some((binding.to_owned(), issue_code));
                                break;
                            }
                            Some(ScalarEvaluation::Ok { .. }) => {}
                            None => pending_scalar = true,
                        }
                    }
                }
                if let Some((binding, issue)) = &scalar_failure {
                    if !failed_instance_ids.contains(&snapshot.instance_id) {
                        state.errors.push(DependencyError {
                            code: Some("module-demand-export-failed".into()),
                            element_id: snapshot.instance_id.clone(),
                            generated_template_element_id: None,
                            element_name: state
                                .elements_by_id
                                .get(&snapshot.instance_id)
                                .and_then(|index| state.elements.get(*index))
                                .map(element_name)
                                .unwrap_or_else(|| "const instance".to_owned()),
                            missing_dependency_id: binding.clone(),
                            missing_dependency_name: None,
                            message: format!("計算専用Moduleの必要な値を評価できません。({issue})"),
                        });
                    }
                }
                let failed = completion_ids
                    .iter()
                    .chain(runtime_descendant_ids.iter())
                    .any(|id| failed_element_ids.contains(id) || failed_instance_ids.contains(id))
                    || scalar_failure.is_some()
                    || runtime_descendant_ids
                        .iter()
                        .any(|id| state.errors.iter().any(|error| &error.element_id == id))
                    || has_geometry_value_failure
                    || failed_body_move;
                // A failed body is unavailable to consumers immediately;
                // private alias completion must not postpone that fact.
                if failed {
                    failed_instance_ids.insert(snapshot.instance_id.clone());
                    state
                        .generated_read_availability
                        .exclude_instance(&snapshot.instance_id);
                }
                if (has_unevaluated_geometry_value || pending_scalar)
                    && (!failed
                        || !module_demand
                            .is_some_and(|demand| demand.is_sparse_template(&snapshot.instance_id)))
                {
                    continue;
                }
                completed_instance_ids.insert(snapshot.instance_id.clone());
                if failed {
                    discard_module_instance_geometry(state, snapshot, extract_failure_isolation);
                } else {
                    let geometry = runtime_descendant_ids
                        .iter()
                        .filter_map(|id| state.computed_geometry.get(id).cloned())
                        .collect::<Vec<_>>();
                    state
                        .instance_base_geometry
                        .insert(snapshot.instance_id.clone(), geometry);
                }
                captured_instance_ids.insert(snapshot.instance_id.clone());
            }
            #[cfg(test)]
            if let Some(started) = issue1519_capture_probe_started {
                issue1519_record_capture(
                    started.elapsed(),
                    issue1519_snapshot_inspections,
                    issue1519_uncaptured_snapshot_inspections,
                    issue1519_irrelevant_snapshot_inspections,
                    issue1519_irrelevant_uncaptured_snapshot_inspections,
                    issue1519_descendant_completion_id_visits,
                    issue1519_descendant_completion_checks,
                );
            }
        };

    // Built whenever a scalar_program is present, independent of whether any
    // property bindings exist - computed_scalar_bindings is Task 21's own
    // contract and must not depend on Task 23's property wiring. One
    // resolver instance is reused for both materialization below and the
    // final computed_scalar_bindings output, so no binding is ever
    // evaluated more than once.
    // An ordered resolver can exist for declarative geometry values alone;
    // only control/carry state makes geometry-value release source-ordered.
    let linear_mutation_ordering_active = binding_versions.as_ref().is_some_and(|versions| {
        !versions.immutable_for_groups.is_empty()
            || !versions.conditional_owners_by_element_id.is_empty()
            || !versions.for_group_owners_by_element_id.is_empty()
            || versions.versions.iter().any(|version| {
                version
                    .control
                    .get("ownerChain")
                    .and_then(Value::as_array)
                    .is_some_and(|owners| !owners.is_empty())
            })
    });
    let mut conditional_branch_selections = HashMap::<String, String>::new();
    if let Some(graph) = conditional_dependency_graph.as_ref() {
        state
            .generated_read_availability
            .refresh(graph, &conditional_branch_selections);
    }
    let mut controller_evaluations = HashMap::<String, ScalarEvaluation>::new();
    let mut module_demand_execution = conditional_dependency_graph
        .as_ref()
        .and_then(|graph| graph.module_demand().map(|scope| (graph, scope)))
        .map(|(graph, scope)| {
            module_demand::ModuleDemandExecution::new(
                graph,
                scope,
                &instance_snapshots,
                &state.elements,
                &geometry_value_program,
                binding_versions.as_ref(),
                scalar_program.as_ref(),
            )
        });
    if let Some(demand) = &module_demand_execution {
        state.actual_reads = demand.receipts();
    }
    if let (Some(demand), Some(graph)) = (
        module_demand_execution.as_mut(),
        conditional_dependency_graph.as_ref(),
    ) {
        if let Err(message) = demand.refresh(
            graph,
            &state,
            &evaluated_ids,
            &template_descendant_ids,
            &conditional_group_states,
            &conditional_branch_selections,
        ) {
            for id in &demand.sparse_instance_ids {
                failed_instance_ids.insert(id.clone());
                state.errors.push(DependencyError {
                    code: Some("module-demand-unproved".into()),
                    element_id: id.clone(),
                    generated_template_element_id: None,
                    element_name: "const instance".to_owned(),
                    missing_dependency_id: id.clone(),
                    missing_dependency_name: None,
                    message: message.clone(),
                });
            }
        }
    }
    let has_geometry_property_timeline = binding_versions.as_ref().is_some_and(|versions| {
        let geometry_dependent_binding_ids = conditional_dependency_graph
            .as_ref()
            .map(|graph| {
                graph.bindings_with_active_geometry_property_dependency(
                    &conditional_branch_selections,
                )
            })
            .unwrap_or_default();
        versions.versions.iter().any(|version| {
            ScalarMutationResolver::is_dependency_scheduled_version(version)
                && geometry_dependent_binding_ids.contains(&version.binding_id)
        })
    });
    let scalar_binding_resolver = scalar_program.as_ref().map(|program| {
        ScalarBindingResolver::new(program).with_inspection(
            inspection_selector
                .as_ref()
                .filter(|selector| selector.mode == InspectionMode::Ordinary),
        )
    });
    let mut scalar_mutation_resolver = binding_versions.as_ref().map(|versions| {
        ScalarMutationResolver::new(versions).with_inspection(
            inspection_selector
                .as_ref()
                .filter(|selector| selector.mode == InspectionMode::Ordered),
        )
    });
    if let (Some(demand), Some(resolver)) = (
        module_demand_execution.as_ref(),
        scalar_mutation_resolver.as_mut(),
    ) {
        resolver.set_module_demand(demand.sparse_binding_ids(), demand.demanded_binding_ids());
    }
    // Ordered gates must read the version current at the consumer. Only
    // ordinary drawable enabled gates move out of prepass admission here.
    let bound_enabled_ids = scalar_mutation_resolver
        .as_ref()
        .map(|_| {
            property_bindings
                .iter()
                .flatten()
                .filter(|entry| entry.parameter_key == "enabled")
                .map(|entry| entry.element_id.clone())
                .collect::<HashSet<_>>()
        })
        .unwrap_or_default();
    let mut ordered_enabled_by_element_id =
        HashMap::<ElementId, Vec<ValidatedPropertyBinding>>::new();
    let mut ordered_enabled_values = HashMap::<ElementId, bool>::new();
    let mut ordered_visible_by_element_id =
        HashMap::<ElementId, Vec<ValidatedPropertyBinding>>::new();
    let mut ordered_visibility_values = HashMap::<ElementId, bool>::new();
    let entries_by_element_id: HashMap<ElementId, Vec<ValidatedPropertyBinding>> =
        property_bindings
            .into_iter()
            .flatten()
            .chain(text_property_bindings.into_iter().flatten())
            .fold(HashMap::new(), |mut map, entry| {
                if entry.parameter_key == "enabled"
                    && bound_enabled_ids.contains(&entry.element_id)
                    && ordered_enabled_drawable(&entry.element_id, &state, &bound_enabled_ids)
                {
                    ordered_enabled_by_element_id
                        .entry(entry.element_id.clone())
                        .or_default()
                        .push(entry);
                } else if scalar_mutation_resolver.is_some()
                    && entry.parameter_key == "visible"
                    && !template_descendant_ids.contains(&entry.element_id)
                {
                    ordered_visible_by_element_id
                        .entry(entry.element_id.clone())
                        .or_default()
                        .push(entry);
                } else {
                    map.entry(entry.element_id.clone()).or_default().push(entry);
                }
                map
            });
    let mut generated_visibility_admissions = (!ordered_visible_by_element_id.is_empty()
        || !ordered_enabled_by_element_id.is_empty())
    .then(Vec::new);
    let numeric_entries_by_element_id: HashMap<ElementId, Vec<ValidatedNumericBinding>> =
        numeric_bindings
            .into_iter()
            .flatten()
            .fold(HashMap::new(), |mut map, entry| {
                map.entry(entry.element_id.clone()).or_default().push(entry);
                map
            });
    let condition_by_element_id: HashMap<ElementId, TypedScalarExpression> = condition_expressions
        .into_iter()
        .flatten()
        .map(|entry| (entry.element_id, entry.expression))
        .collect();
    let text_templates_by_element_id: HashMap<ElementId, ValidatedTextTemplate> = text_templates
        .into_iter()
        .flatten()
        .map(|template| (template.element_id.clone(), template))
        .collect();

    // Direct enabled/visible bindings are a separate first pass. Only these
    // two gate inputs may be resolved here; construction properties and
    // control inputs remain deferred until the normal document-order loop.
    if let Some(gate_resolver) = scalar_mutation_resolver
        .as_ref()
        .map(|resolver| resolver as &dyn ScalarDocumentBindingResolver)
        .or_else(|| {
            scalar_binding_resolver
                .as_ref()
                .map(|resolver| resolver as &dyn ScalarDocumentBindingResolver)
        })
    {
        for index in 0..evaluation_limit_index {
            let Some(id) = element_id(&state.elements[index]) else {
                continue;
            };
            let source_order = source_statement_indices.get(&id).copied();
            match apply_gate_bindings(
                &state.elements[index],
                entries_by_element_id.get(&id),
                gate_resolver,
                &state,
                source_order,
            ) {
                Ok(gated) => state.elements[index] = gated,
                Err(_) => {
                    if let Some(object) = state.elements[index].as_object_mut() {
                        object.insert("enabled".to_owned(), Value::Bool(false));
                    }
                }
            }
        }
    }

    // Rebuild direct/ancestor activity after the gate pass. This keeps the
    // production Rust path aligned with the TypeScript reference evaluator.
    state.effective_style = effective_drawing_modifier_runtime_by_element_id(
        &state.elements,
        Some(&state.drawing_modifiers),
    );
    let gated_activities = effective_activity_by_runtime(&state.effective_style);
    state.group_states = group_state_by_element_id(&state.elements, &gated_activities);
    let mut effective_visible_element_ids =
        effective_element_ids(&state.elements, &gated_activities, true)
            .into_iter()
            .filter(|id| evaluated_ids.contains(id))
            .collect();
    let base_effective_enabled_ids: HashSet<ElementId> =
        effective_element_ids(&state.elements, &gated_activities, false)
            .into_iter()
            .filter(|id| evaluated_ids.contains(id))
            .collect();
    let original_elements = state.elements.clone();
    let mut source_effective_drawing_modifier_strokes =
        effective_drawing_modifier_stroke_by_runtime(&state.effective_style);
    let mut source_effective_drawing_modifier_resolutions =
        effective_drawing_modifier_resolution_by_runtime(&state.effective_style);

    let mut evaluated_geometry_value_entries = vec![false; geometry_value_program.len()];
    let empty_geometry_value_resolver = geometry_value_runtime::EmptyBindingResolver::default();
    let geometry_value_index_by_endpoint_id = geometry_value_program
        .iter()
        .enumerate()
        .map(|(index, entry)| (geometry_value_endpoint_id(&entry.occurrence), index))
        .collect::<HashMap<_, _>>();
    // Root values need the same scalar prerequisite projection as Module
    // occurrences. Restricting roots to if/match selectors drops constructor
    // inputs from the binding schedule and releases values before those inputs.
    // The canonical graph (including active branch guards) owns binding IDs.
    let geometry_value_selector_spans_by_endpoint_id = geometry_value_program
        .iter()
        .map(|entry| {
            (
                geometry_value_endpoint_id(&entry.occurrence),
                vec![(0, usize::MAX)],
            )
        })
        .collect::<HashMap<_, _>>();
    let selector_binding_ids_by_index_for_selections =
        |branch_selections: &HashMap<String, String>| {
            let binding_ids_by_endpoint_id = conditional_dependency_graph
                .as_ref()
                .map(|graph| {
                    graph.geometry_value_selector_binding_ids_by_endpoint_id(
                        branch_selections,
                        &geometry_value_selector_spans_by_endpoint_id,
                    )
                })
                .unwrap_or_default();
            geometry_value_program
                .iter()
                .map(|entry| {
                    binding_ids_by_endpoint_id
                        .get(&geometry_value_endpoint_id(&entry.occurrence))
                        .cloned()
                        .unwrap_or_default()
                })
                .collect::<Vec<_>>()
        };
    let mut geometry_value_selector_binding_ids_by_index =
        selector_binding_ids_by_index_for_selections(&conditional_branch_selections);
    let graph_element_ids = state
        .elements
        .iter()
        .filter_map(element_id)
        .collect::<Vec<_>>();
    let mut selected_geometry_preparations = module_demand_execution
        .as_ref()
        .zip(conditional_dependency_graph.as_ref())
        .map(|(demand, graph)| demand.selected_geometry_preparations(graph))
        .unwrap_or_default();
    let mut dependency_rank_by_endpoint_id = conditional_dependency_graph
        .as_ref()
        .map(|graph| {
            graph
                .project_with_selected_preparations(
                    &graph_element_ids,
                    evaluation_limit_index,
                    &conditional_branch_selections,
                    &selected_geometry_preparations,
                )
                .dependency_order
                .into_iter()
                .enumerate()
                .map(|(rank, endpoint_id)| (endpoint_id, rank))
                .collect::<HashMap<_, _>>()
        })
        .unwrap_or_default();
    let mut geometry_value_execution_positions = geometry_value_program
        .iter()
        .map(|entry| {
            dependency_rank_by_endpoint_id
                .get(&geometry_value_endpoint_id(&entry.occurrence))
                .copied()
                .map(|rank| rank as f64)
                .unwrap_or(entry.execution_position)
        })
        .collect::<Vec<_>>();
    let binding_source_order_by_id = binding_versions
        .as_ref()
        .map(|versions| {
            versions.versions.iter().fold(
                HashMap::<String, usize>::new(),
                |mut source_orders, version| {
                    source_orders
                        .entry(version.binding_id.clone())
                        .or_insert(version.source_order);
                    source_orders
                },
            )
        })
        .unwrap_or_default();
    // Controller activation uses the latest compiler-owned version, rather
    // than the first declaration clock used by early binding projection.
    // Compute this roster once instead of searching versions per controller.
    let mut linear_controller_source_order_by_binding_id = HashMap::<String, usize>::new();
    for version in binding_versions
        .iter()
        .flat_map(|versions| &versions.versions)
    {
        if version.control.get("kind").and_then(Value::as_str) == Some("linear") {
            linear_controller_source_order_by_binding_id
                .insert(version.binding_id.clone(), version.source_order);
        } else {
            linear_controller_source_order_by_binding_id.remove(&version.binding_id);
        }
    }
    let ordinary_geometry_value_orders = geometry_value_program
        .iter()
        .filter_map(|entry| {
            geometry_value_runtime::ordinary_geometry_value_source_order(entry)
                .map(|order| (geometry_value_endpoint_id(&entry.occurrence), order))
        })
        .collect::<HashMap<_, _>>();
    let ordinary_geometry_value_selector_bindings = geometry_value_program
        .iter()
        .filter_map(|entry| {
            let bindings =
                geometry_value_runtime::ordinary_geometry_value_collection_selector_bindings(
                    entry,
                    &state.geometry_collection_nodes,
                );
            (!bindings.is_empty())
                .then(|| (geometry_value_endpoint_id(&entry.occurrence), bindings))
        })
        .collect::<HashMap<_, _>>();
    let project_early_binding_ids = |selections: &HashMap<String, String>| {
        let Some(versions) = binding_versions.as_ref() else {
            return HashSet::new();
        };
        let linear_bindings = versions
            .versions
            .iter()
            .filter(|version| ScalarMutationResolver::is_dependency_scheduled_version(version))
            .map(|version| version.binding_id.clone())
            .collect();
        conditional_dependency_graph
            .as_ref()
            .map(|graph| {
                graph.early_geometry_input_bindings(
                    selections,
                    &binding_source_order_by_id,
                    &versions.element_source_orders,
                    &linear_bindings,
                    &ordinary_geometry_value_orders,
                    &ordinary_geometry_value_selector_bindings,
                )
            })
            .unwrap_or_default()
    };
    let project_binding_execution_positions =
        |dependency_ranks: &HashMap<String, usize>, branch_selections: &HashMap<String, String>| {
            binding_versions
                .as_ref()
                .map(|versions| {
                    let mut scheduled_binding_ids = conditional_dependency_graph
                        .as_ref()
                        .map(|graph| {
                            graph.bindings_with_active_geometry_property_dependency(
                                branch_selections,
                            )
                        })
                        .unwrap_or_default();
                    if let Some(graph) = conditional_dependency_graph.as_ref() {
                        scheduled_binding_ids.extend(
                            graph.bindings_with_geometry_controller(branch_selections, false),
                        );
                        scheduled_binding_ids.extend(
                            graph.bindings_with_active_geometry_value_selector_dependency(
                                branch_selections,
                                &geometry_value_selector_spans_by_endpoint_id,
                            ),
                        );
                        scheduled_binding_ids.extend(
                            graph.bindings_with_active_forward_binding_dependency(
                                branch_selections,
                                &binding_source_order_by_id,
                            ),
                        );
                    }
                    // Sparse slots may have crossed their authored declaration
                    // before an index chooses them. Keep them in the existing
                    // dependency schedule so newly demanded inputs can release
                    // before evaluating their selected member.
                    if let Some(scope) = conditional_dependency_graph
                        .as_ref()
                        .and_then(|graph| graph.module_demand())
                    {
                        scheduled_binding_ids.extend(scope.binding_owners.keys().cloned());
                    }
                    scheduled_binding_ids.extend(project_early_binding_ids(branch_selections));
                    versions
                        .versions
                        .iter()
                        .filter_map(|version| {
                            // A graph-ordered geometry read can cross a branch's
                            // authored position before selection is known. Queue
                            // its locals even if they have no other prerequisites.
                            let is_conditional =
                                version.control.get("kind").and_then(Value::as_str)
                                    == Some("conditionalBranch");
                            if !ScalarMutationResolver::is_dependency_scheduled_version(version)
                                || (!is_conditional
                                    && !scheduled_binding_ids.contains(&version.binding_id))
                            {
                                return None;
                            }
                            dependency_ranks
                                .get(&format!("binding:{}", version.binding_id))
                                .map(|rank| (version.binding_id.clone(), *rank as f64))
                        })
                        .collect::<HashMap<_, _>>()
                })
                .unwrap_or_default()
        };
    let project_binding_prerequisites =
        |branch_selections: &HashMap<String, String>,
         execution_positions: &HashMap<String, f64>| {
            let Some(graph) = conditional_dependency_graph.as_ref() else {
                return HashMap::new();
            };
            let scheduled_binding_ids = execution_positions.keys().cloned().collect::<HashSet<_>>();
            graph.active_scheduled_binding_prerequisites(branch_selections, &scheduled_binding_ids)
        };
    let mut early_binding_ids = project_early_binding_ids(&conditional_branch_selections);
    let mut binding_execution_positions = project_binding_execution_positions(
        &dependency_rank_by_endpoint_id,
        &conditional_branch_selections,
    );
    let mut binding_prerequisites_by_id =
        project_binding_prerequisites(&conditional_branch_selections, &binding_execution_positions);
    // Lazily borrow topology once per evaluation; never retain it across documents.
    let scheduled_binding_topology = std::cell::OnceCell::new();
    type ScheduledBindingCandidateCacheEntry = (
        usize,
        HashSet<String>,
        HashSet<String>,
        std::rc::Rc<Vec<String>>,
    );
    let scheduled_binding_candidate_cache =
        std::cell::RefCell::new(None::<ScheduledBindingCandidateCacheEntry>);
    let ready_binding_ids_for_source_order =
        |source_order: usize,
         branch_selections: &HashMap<String, String>,
         state: &EvaluationState,
         execution_positions: &HashMap<String, f64>,
         early: &HashSet<String>,
         evaluated_geometry_values: &[bool],
         resolver: Option<&dyn ScalarDocumentBindingResolver>,
         completed: &HashSet<ElementId>| {
            #[cfg(test)]
            let issue1519_readiness_probe_started =
                issue1519_stage_probe_is_active().then(std::time::Instant::now);
            let Some(resolver) = resolver else {
                #[cfg(test)]
                if let Some(started) = issue1519_readiness_probe_started {
                    let ready_binding_ids = HashSet::new();
                    issue1519_record_readiness(Issue1519ReadinessProbeCall {
                        elapsed: started.elapsed(),
                        candidate_construction_elapsed: std::time::Duration::ZERO,
                        readiness_query_elapsed: std::time::Duration::ZERO,
                        version_entries_scanned: 0,
                        candidate_selection_built: false,
                        candidate_selection_cache_hit: false,
                        candidate_empty_projection_shortcut: false,
                        candidate_binding_ids: &[],
                        ready_binding_ids: &ready_binding_ids,
                        source_order,
                        early_binding_ids: early,
                        execution_positions,
                    });
                }
                return HashSet::new();
            };
            #[cfg(test)]
            let candidate_construction_started =
                issue1519_readiness_probe_started.map(|_| std::time::Instant::now());
            #[cfg(test)]
            let mut candidate_version_entries_scanned = 0;
            #[cfg(test)]
            let mut candidate_selection_built = false;
            #[cfg(test)]
            let mut candidate_selection_cache_hit = false;
            #[cfg(test)]
            let mut candidate_empty_projection_shortcut = false;
            let candidate_binding_ids = if execution_positions.is_empty() {
                #[cfg(test)]
                {
                    candidate_empty_projection_shortcut = true;
                }
                std::rc::Rc::new(Vec::new())
            } else {
                let cached_candidate_binding_ids = {
                    let cache = scheduled_binding_candidate_cache.borrow();
                    cache.as_ref().and_then(
                        |(
                            cached_source_order,
                            cached_early_binding_ids,
                            cached_execution_positions,
                            cached_candidate_binding_ids,
                        )| {
                            (*cached_source_order == source_order
                                && cached_early_binding_ids == early
                                && cached_execution_positions.len() == execution_positions.len()
                                && execution_positions.keys().all(|binding_id| {
                                    cached_execution_positions.contains(binding_id)
                                }))
                            .then(|| std::rc::Rc::clone(cached_candidate_binding_ids))
                        },
                    )
                };
                if let Some(cached_candidate_binding_ids) = cached_candidate_binding_ids {
                    #[cfg(test)]
                    {
                        candidate_selection_cache_hit = true;
                    }
                    cached_candidate_binding_ids
                } else {
                    #[cfg(test)]
                    {
                        candidate_selection_built = binding_versions.is_some();
                    }
                    let candidate_binding_ids = binding_versions
                        .as_ref()
                        .into_iter()
                        .flat_map(|versions| &versions.versions)
                        .filter(|version| {
                            #[cfg(test)]
                            if candidate_construction_started.is_some() {
                                candidate_version_entries_scanned += 1;
                            }
                            (version.source_order < source_order
                                || early.contains(&version.binding_id))
                                && execution_positions.contains_key(&version.binding_id)
                        })
                        .map(|version| version.binding_id.clone())
                        .collect::<Vec<_>>();
                    let candidate_binding_ids = std::rc::Rc::new(candidate_binding_ids);
                    if binding_versions.is_some() {
                        *scheduled_binding_candidate_cache.borrow_mut() = Some((
                            source_order,
                            early.clone(),
                            execution_positions.keys().cloned().collect(),
                            std::rc::Rc::clone(&candidate_binding_ids),
                        ));
                    }
                    candidate_binding_ids
                }
            };
            #[cfg(test)]
            let candidate_construction_elapsed = candidate_construction_started
                .map(|started| started.elapsed())
                .unwrap_or_default();
            #[cfg(test)]
            {
                let readiness_query_started =
                    issue1519_readiness_probe_started.map(|_| std::time::Instant::now());
                let ready_binding_ids = conditional_dependency_graph
                    .as_ref()
                    .map(|graph| {
                        graph.ready_dependency_scheduled_binding_ids(
                            DependencyScheduledBindingReadiness {
                                candidate_binding_ids: candidate_binding_ids.as_slice(),
                                source_order_by_binding_id: &binding_source_order_by_id,
                                branch_selections,
                                resolver,
                                state,
                                completed_element_ids: Some(completed),
                                evaluated_geometry_values,
                                geometry_value_index_by_endpoint_id:
                                    &geometry_value_index_by_endpoint_id,
                            },
                            &scheduled_binding_topology,
                        )
                    })
                    .unwrap_or_default();
                if let Some(started) = issue1519_readiness_probe_started {
                    let total_elapsed = started.elapsed();
                    let readiness_query_elapsed = readiness_query_started
                        .map(|query_started| query_started.elapsed())
                        .unwrap_or_default();
                    issue1519_record_readiness(Issue1519ReadinessProbeCall {
                        elapsed: total_elapsed,
                        candidate_construction_elapsed,
                        readiness_query_elapsed,
                        version_entries_scanned: candidate_version_entries_scanned,
                        candidate_selection_built,
                        candidate_selection_cache_hit,
                        candidate_empty_projection_shortcut,
                        candidate_binding_ids: candidate_binding_ids.as_slice(),
                        ready_binding_ids: &ready_binding_ids,
                        source_order,
                        early_binding_ids: early,
                        execution_positions,
                    });
                }
                ready_binding_ids
            }
            #[cfg(not(test))]
            conditional_dependency_graph
                .as_ref()
                .map(|graph| {
                    graph.ready_dependency_scheduled_binding_ids(
                        DependencyScheduledBindingReadiness {
                            candidate_binding_ids: candidate_binding_ids.as_slice(),
                            source_order_by_binding_id: &binding_source_order_by_id,
                            branch_selections,
                            resolver,
                            state,
                            completed_element_ids: Some(completed),
                            evaluated_geometry_values,
                            geometry_value_index_by_endpoint_id:
                                &geometry_value_index_by_endpoint_id,
                        },
                        &scheduled_binding_topology,
                    )
                })
                .unwrap_or_default()
        };
    let execution_position_for_source_order =
        |source_order: usize,
         current_position: Option<f64>,
         execution_positions: &HashMap<String, f64>| {
            binding_versions
                .as_ref()
                .into_iter()
                .flat_map(|versions| &versions.versions)
                .filter(|version| version.source_order < source_order)
                .filter_map(|version| execution_positions.get(&version.binding_id).copied())
                .fold(current_position, |maximum, position| {
                    Some(maximum.map_or(position, |current| current.max(position)))
                })
        };
    let mut pending_indices = evaluation_indices.clone();
    let original_pending_order = pending_indices
        .iter()
        .enumerate()
        .map(|(order, index)| (*index, order))
        .collect::<HashMap<usize, usize>>();
    if !linear_mutation_ordering_active
        && !has_geometry_property_timeline
        && !geometry_value_program.is_empty()
    {
        if let Some(graph) = conditional_dependency_graph.as_ref() {
            let rank = graph
                .project_with_selected_preparations(
                    &graph_element_ids,
                    evaluation_limit_index,
                    &conditional_branch_selections,
                    &selected_geometry_preparations,
                )
                .evaluation_order
                .iter()
                .enumerate()
                .filter_map(|(rank, id)| element_index_by_id.get(id).map(|index| (*index, rank)))
                .collect::<HashMap<usize, usize>>();
            pending_indices.sort_by_key(|index| {
                (
                    rank.get(index).copied().unwrap_or(usize::MAX),
                    original_pending_order
                        .get(index)
                        .copied()
                        .unwrap_or(usize::MAX),
                )
            });
        }
    }
    let mut scheduled_indices = Vec::with_capacity(pending_indices.len());

    macro_rules! run_ready_transformation_recipes {
        () => {{
            loop {
                let recipe_rank = state
                    .transformation_dependency_plans
                    .as_ref()
                    .and_then(Value::as_array)
                    .into_iter()
                    .flatten()
                    .filter_map(|plan| {
                        let index = plan.get("recipeIndex")?.as_u64()? as usize;
                        if module_demand_execution.as_ref().is_some_and(|demand| {
                            transformation_recipes
                                .get(index)
                                .is_some_and(|recipe| !demand.allows_recipe(recipe))
                        }) {
                            return None;
                        }
                        if state
                            .completed_transformation_recipe_indices
                            .contains(&index)
                            || plan.get("scalarPrerequisites")?.as_array()?.is_empty()
                        {
                            return None;
                        }
                        if transformation_guard(
                            transformation_recipes.get(index)?,
                            Some(&conditional_group_states),
                            None,
                            None,
                        ) != TransformationGuard::Active
                        {
                            return None;
                        }
                        let id = plan.get("recipeId")?.as_str()?;
                        dependency_rank_by_endpoint_id
                            .get(&format!("transformation-recipe:recipe:{id}"))
                            .copied()
                    })
                    .max();
                if let (Some(rank), Some(resolver)) =
                    (recipe_rank, scalar_mutation_resolver.as_mut())
                {
                    // Release graph-ready immutable inputs without crossing
                    // authored scalar events or retiring active control scopes.
                    let ready = ready_binding_ids_for_source_order(
                        0,
                        &conditional_branch_selections,
                        &state,
                        &binding_execution_positions,
                        &early_binding_ids,
                        &evaluated_geometry_value_entries,
                        Some(resolver),
                        &completed_element_ids,
                    );
                    resolver.advance_before_with_execution_position(
                        0,
                        Some(rank as f64),
                        &DependencyBindingSchedule {
                            early_binding_ids: &early_binding_ids,
                            execution_positions: &binding_execution_positions,
                            prerequisites: &binding_prerequisites_by_id,
                        },
                        &ready,
                        conditional_dependency_graph.is_some(),
                        &mut state,
                    );
                }
                let completed_before = state.completed_transformation_recipe_indices.len();
                let completed_body_move = execute_transformation_recipes_selected(
                    &transformation_recipes,
                    &numeric_entries_by_element_id,
                    scalar_mutation_resolver
                        .as_ref()
                        .map(|resolver| resolver as &dyn ScalarDocumentBindingResolver)
                        .or_else(|| {
                            scalar_binding_resolver
                                .as_ref()
                                .map(|resolver| resolver as &dyn ScalarDocumentBindingResolver)
                        }),
                    &ElementCompletionFacts {
                        completed: &completed_element_ids,
                        failed: &failed_element_ids,
                    },
                    &mut state,
                    TransformationDispatch {
                        inspection: transformation_inspection.as_mut(),
                        conditional_group_states: Some(&conditional_group_states),
                        module_demand: module_demand_execution.as_ref(),
                        ..TransformationDispatch::default()
                    },
                );
                if completed_body_move {
                    capture_completed_instances(
                        &mut state,
                        &completed_element_ids,
                        &mut captured_instance_ids,
                        &mut completed_instance_ids,
                        &mut failed_instance_ids,
                        &failed_element_ids,
                        &evaluation_limit_excluded_element_ids,
                        &evaluated_geometry_value_entries,
                        module_demand_execution.as_ref(),
                        (
                            scalar_mutation_resolver
                                .as_ref()
                                .map(|r| r as &dyn ScalarDocumentBindingResolver)
                                .or_else(|| {
                                    scalar_binding_resolver
                                        .as_ref()
                                        .map(|r| r as &dyn ScalarDocumentBindingResolver)
                                }),
                            scalar_mutation_resolver.is_none(),
                        ),
                        None,
                    );
                }
                if !completed_body_move
                    && (recipe_rank.is_none()
                        || completed_before == state.completed_transformation_recipe_indices.len())
                {
                    break;
                }
            }
        }};
    }

    macro_rules! refresh_module_demand {
        () => {{
            if let (Some(demand), Some(graph)) = (
                module_demand_execution.as_mut(),
                conditional_dependency_graph.as_ref(),
            ) {
                demand.drain_frame_receipts();
                match demand.refresh(
                    graph,
                    &state,
                    &evaluated_ids,
                    &template_descendant_ids,
                    &conditional_group_states,
                    &conditional_branch_selections,
                ) {
                    Ok(true) => {
                        let preparations = demand.selected_geometry_preparations(graph);
                        if preparations != selected_geometry_preparations {
                            // A frame can resolve a carry/index after the initial
                            // graph schedule. Re-rank only its selected eager
                            // preparation closure, before replaying that owner.
                            selected_geometry_preparations = preparations;
                            let projected = graph.project_with_selected_preparations(
                                &graph_element_ids,
                                evaluation_limit_index,
                                &conditional_branch_selections,
                                &selected_geometry_preparations,
                            );
                            state.errors.extend(projected.cycles);
                            dependency_rank_by_endpoint_id = projected
                                .dependency_order
                                .into_iter()
                                .enumerate()
                                .map(|(rank, id)| (id, rank))
                                .collect();
                            binding_execution_positions = project_binding_execution_positions(
                                &dependency_rank_by_endpoint_id,
                                &conditional_branch_selections,
                            );
                            binding_prerequisites_by_id = project_binding_prerequisites(
                                &conditional_branch_selections,
                                &binding_execution_positions,
                            );
                            geometry_value_execution_positions = geometry_value_program
                                .iter()
                                .map(|entry| {
                                    dependency_rank_by_endpoint_id
                                        .get(&geometry_value_endpoint_id(&entry.occurrence))
                                        .copied()
                                        .map(|rank| rank as f64)
                                        .unwrap_or(entry.execution_position)
                                })
                                .collect();
                            if !linear_mutation_ordering_active && !has_geometry_property_timeline {
                                let rank = projected
                                    .evaluation_order
                                    .iter()
                                    .enumerate()
                                    .filter_map(|(rank, id)| {
                                        element_index_by_id.get(id).map(|index| (*index, rank))
                                    })
                                    .collect::<HashMap<usize, usize>>();
                                pending_indices.sort_by_key(|index| {
                                    (
                                        rank.get(index).copied().unwrap_or(usize::MAX),
                                        original_pending_order
                                            .get(index)
                                            .copied()
                                            .unwrap_or(usize::MAX),
                                    )
                                });
                            }
                        }
                        if let Some(resolver) = scalar_mutation_resolver.as_mut() {
                            resolver.set_module_demand(
                                demand.sparse_binding_ids(),
                                demand.demanded_binding_ids(),
                            );
                        }
                        for owner in demand.expanded_frame_demand_owners() {
                            if completed_element_ids.remove(owner) {
                                state.generated_read_availability.retire_group(owner);
                                if let Some(request) =
                                    state.generated_occurrence_input_inspection.as_ref()
                                {
                                    request.retire_loop_attempt(owner, &state.computed_geometry);
                                }
                                if let Some(journal) = state.schedule_journal.as_mut() {
                                    journal.retire_demand_attempt(owner);
                                }
                                if let Some(index) = element_index_by_id.get(owner) {
                                    if !pending_indices.contains(index) {
                                        pending_indices.insert(0, *index);
                                    }
                                }
                            }
                        }
                        // A newly selected branch may add work to a previously
                        // completed sparse call. Re-use the existing snapshot
                        // completion gate rather than granting stale completion.
                        for snapshot in &instance_snapshots {
                            if demand.sparse_instance_ids.contains(&snapshot.instance_id) {
                                captured_instance_ids.remove(&snapshot.instance_id);
                                completed_instance_ids.remove(&snapshot.instance_id);
                                state.instance_base_geometry.remove(&snapshot.instance_id);
                            }
                        }
                    }
                    Ok(false) => {}
                    Err(message) => {
                        for id in &demand.sparse_instance_ids {
                            if failed_instance_ids.insert(id.clone()) {
                                state.errors.push(DependencyError {
                                    code: Some("module-demand-unproved".into()),
                                    element_id: id.clone(),
                                    generated_template_element_id: None,
                                    element_name: "const instance".to_owned(),
                                    missing_dependency_id: id.clone(),
                                    missing_dependency_name: None,
                                    message: message.clone(),
                                });
                            }
                        }
                    }
                }
            }
        }};
    }
    'elements: loop {
        refresh_module_demand!();
        if pending_indices.is_empty() {
            break;
        }
        if let Some(demand) = module_demand_execution.as_ref() {
            let Some(next) = pending_indices.iter().position(|index| {
                element_id(&state.elements[*index]).is_some_and(|id| demand.allows_element(&id))
            }) else {
                break;
            };
            if next != 0 {
                let index = pending_indices.remove(next);
                pending_indices.insert(0, index);
            }
        }
        let pending_element_index = pending_indices[0];
        let pending_element = &state.elements[pending_element_index];
        let pending_element_id = element_id(pending_element);
        let pending_source_order = pending_element_id.as_deref().and_then(|id| {
            scalar_mutation_resolver
                .as_ref()
                .and_then(|resolver| resolver.source_order_for_element(id))
                .or_else(|| source_statement_indices.get(id).copied())
        });
        let pending_geometry_position = pending_element_id
            .as_ref()
            .and_then(|id| dependency_rank_by_endpoint_id.get(&format!("element:{id}")))
            .copied()
            .unwrap_or(scheduled_indices.len()) as f64;
        let mut release_allowed = geometry_value_program
            .iter()
            .map(|entry| {
                module_demand_execution
                    .as_ref()
                    .map_or(true, |demand| demand.allows_geometry_value(entry))
            })
            .collect::<Vec<_>>();
        if let Some(graph) = conditional_dependency_graph.as_ref() {
            for candidate in graph.controller_candidates(&conditional_branch_selections) {
                if !conditional_branch_selections.contains_key(&candidate.controller_id) {
                    if let Some(index) =
                        geometry_value_index_by_endpoint_id.get(&candidate.source_endpoint_id)
                    {
                        release_allowed[*index] = false;
                    }
                }
            }
        }
        if !linear_mutation_ordering_active {
            if let Some(graph) = conditional_dependency_graph.as_ref() {
                for (index, entry) in geometry_value_program.iter().enumerate() {
                    if !graph.geometry_prerequisites_are_ready(
                        &geometry_value_endpoint_id(&entry.occurrence),
                        &conditional_branch_selections,
                        &state,
                        Some(&completed_element_ids),
                    ) {
                        release_allowed[index] = false;
                    }
                }
            }
        }
        if let Some(source_order) = pending_source_order {
            let readiness_resolver = scalar_mutation_resolver
                .as_ref()
                .map(|resolver| resolver as &dyn ScalarDocumentBindingResolver)
                .or_else(|| {
                    scalar_binding_resolver
                        .as_ref()
                        .map(|resolver| resolver as &dyn ScalarDocumentBindingResolver)
                });
            let dependency_ready_binding_ids = ready_binding_ids_for_source_order(
                source_order,
                &conditional_branch_selections,
                &state,
                &binding_execution_positions,
                &early_binding_ids,
                &evaluated_geometry_value_entries,
                readiness_resolver,
                &completed_element_ids,
            );
            let dependency_execution_position = execution_position_for_source_order(
                source_order,
                pending_element_id
                    .as_ref()
                    .and_then(|id| dependency_rank_by_endpoint_id.get(&format!("element:{id}")))
                    .copied()
                    .map(|rank| rank as f64),
                &binding_execution_positions,
            );
            if let Some(resolver) = scalar_mutation_resolver.as_mut() {
                resolver.advance_before_with_geometry_values(
                    source_order,
                    pending_geometry_position,
                    &mut state,
                    GeometryValueReleaseContext {
                        program: &geometry_value_program,
                        execution_positions: &geometry_value_execution_positions,
                        selector_binding_ids_by_index:
                            &geometry_value_selector_binding_ids_by_index,
                        binding_schedule: &DependencyBindingSchedule {
                            early_binding_ids: &early_binding_ids,
                            execution_positions: &binding_execution_positions,
                            prerequisites: &binding_prerequisites_by_id,
                        },
                        dependency_ready_binding_ids: &dependency_ready_binding_ids,
                        dependency_order_available: conditional_dependency_graph.is_some(),
                        dependency_execution_position,
                        release_allowed: &release_allowed,
                        source_position_fence: linear_mutation_ordering_active,
                        carry_release_occurrences: &carry_release_occurrences,
                        prerequisites_ready: &|entry, _state, evaluated| {
                            conditional_dependency_graph.as_ref().map_or(true, |graph| {
                                graph.geometry_value_prerequisites_are_ready(
                                    &geometry_value_endpoint_id(&entry.occurrence),
                                    &conditional_branch_selections,
                                    evaluated,
                                    &geometry_value_index_by_endpoint_id,
                                )
                            })
                        },
                        evaluated: &mut evaluated_geometry_value_entries,
                    },
                );
            }
        }
        if !linear_mutation_ordering_active && scalar_mutation_resolver.is_none() {
            let resolver = scalar_binding_resolver
                .as_ref()
                .map(|resolver| resolver as &dyn ScalarDocumentBindingResolver)
                .unwrap_or(&empty_geometry_value_resolver);
            let mut geometry_value_indices = (0..geometry_value_program.len()).collect::<Vec<_>>();
            geometry_value_indices.sort_by(|left, right| {
                geometry_value_execution_positions[*left]
                    .total_cmp(&geometry_value_execution_positions[*right])
                    .then_with(|| left.cmp(right))
            });
            for geometry_value_index in geometry_value_indices {
                let entry = &geometry_value_program[geometry_value_index];
                if evaluated_geometry_value_entries[geometry_value_index]
                    || !release_allowed[geometry_value_index]
                    || geometry_value_execution_positions[geometry_value_index]
                        > pending_geometry_position
                {
                    continue;
                }
                if conditional_dependency_graph.as_ref().is_some_and(|graph| {
                    !graph.geometry_value_prerequisites_are_ready(
                        &geometry_value_endpoint_id(&entry.occurrence),
                        &conditional_branch_selections,
                        &evaluated_geometry_value_entries,
                        &geometry_value_index_by_endpoint_id,
                    )
                }) {
                    continue;
                }
                if !entry.lazy {
                    geometry_value_runtime::evaluate_geometry_value_entry(
                        entry, resolver, &mut state,
                    );
                }
                evaluated_geometry_value_entries[geometry_value_index] = true;
            }
        }
        // Controllers may depend only on geometry. In that case there is
        // no scalar declaration resolver, but the same controller scheduler
        // must still release the selected geometry prerequisites.
        if let Some(graph) = conditional_dependency_graph
            .as_ref()
            .filter(|graph| graph.has_activation() || module_demand_execution.is_some())
        {
            let mut changed = false;
            let mut non_style_activated = false;
            let mut progressed = true;
            while progressed {
                progressed = false;
                let controller_source_position_limit = pending_indices
                    .first()
                    .and_then(|index| element_id(&state.elements[*index]))
                    .and_then(|id| {
                        scalar_mutation_resolver
                            .as_ref()
                            .and_then(|resolver| resolver.source_order_for_element(&id))
                            .or_else(|| source_statement_indices.get(&id).copied())
                    })
                    .unwrap_or(usize::MAX)
                    as f64;
                if let Some(demand) = module_demand_execution.as_ref() {
                    let pending = demand.pending_indices();
                    for selector in pending {
                        let resolver = scalar_mutation_resolver
                            .as_ref()
                            .map(|resolver| resolver as &dyn ScalarDocumentBindingResolver)
                            .or_else(|| {
                                scalar_binding_resolver
                                    .as_ref()
                                    .map(|resolver| resolver as &dyn ScalarDocumentBindingResolver)
                            });
                        let resolver = resolver.unwrap_or(&empty_geometry_value_resolver);
                        let evaluation = evaluate_scalar_expression_with_document_resolver(
                            &selector.expression,
                            resolver,
                            &state,
                        );
                        let ScalarEvaluation::Ok {
                            value: ScalarValue::Number(value),
                            ..
                        } = evaluation
                        else {
                            continue;
                        };
                        if !selector.accepts(value) {
                            continue;
                        }
                        if conditional_branch_selections
                            .insert(selector.fact_key(), value.to_string())
                            .is_none()
                        {
                            state
                                .generated_read_availability
                                .refresh(graph, &conditional_branch_selections);
                            refresh_module_demand!();
                            changed = true;
                            non_style_activated = true;
                            progressed = true;
                        }
                    }
                }
                for candidate in graph.controller_candidates(&conditional_branch_selections) {
                    if module_demand_execution.as_ref().is_some_and(|demand| {
                        !demand.allows_controller(
                            &candidate.controller_id,
                            &candidate.source_endpoint_id,
                        )
                    }) {
                        continue;
                    }
                    if conditional_branch_selections.contains_key(&candidate.controller_id) {
                        continue;
                    }
                    let controller_entry = geometry_value_index_by_endpoint_id
                        .get(&candidate.source_endpoint_id)
                        .copied()
                        .map(|index| (index, &geometry_value_program[index]));
                    if linear_mutation_ordering_active
                        && controller_entry.is_some_and(|(_, entry)| {
                            entry.source_execution_position > controller_source_position_limit
                        })
                    {
                        continue;
                    }
                    // Controllers belong to immutable geometry values OR to
                    // compiler-owned scalar bindings (including collection
                    // fields). Advance the latter at their linear version's
                    // source clock, just as the reference scheduler does.
                    // Otherwise a ready optional/choice branch can be missed
                    // simply because no geometry-value entry owns it.
                    let controller_source_position = controller_entry
                        .map(|(_, entry)| entry.source_execution_position)
                        .or_else(|| {
                            let binding_id =
                                candidate.source_endpoint_id.strip_prefix("binding:")?;
                            linear_controller_source_order_by_binding_id
                                .get(binding_id)
                                .map(|order| *order as f64)
                        });
                    if let Some(position) = controller_source_position.filter(|position| {
                        !linear_mutation_ordering_active
                            || *position <= controller_source_position_limit
                    }) {
                        let source_order = position.ceil().max(0.0) as usize;
                        let readiness_resolver = scalar_mutation_resolver
                            .as_ref()
                            .map(|resolver| resolver as &dyn ScalarDocumentBindingResolver)
                            .or_else(|| {
                                scalar_binding_resolver
                                    .as_ref()
                                    .map(|resolver| resolver as &dyn ScalarDocumentBindingResolver)
                            });
                        let dependency_ready_binding_ids = ready_binding_ids_for_source_order(
                            source_order,
                            &conditional_branch_selections,
                            &state,
                            &binding_execution_positions,
                            &early_binding_ids,
                            &evaluated_geometry_value_entries,
                            readiness_resolver,
                            &completed_element_ids,
                        );
                        let dependency_execution_position = dependency_rank_by_endpoint_id
                            .get(&candidate.source_endpoint_id)
                            .copied()
                            .map(|rank| rank as f64);
                        let dependency_execution_position = execution_position_for_source_order(
                            source_order,
                            dependency_execution_position,
                            &binding_execution_positions,
                        );
                        if let Some(mutation_resolver) = scalar_mutation_resolver.as_mut() {
                            mutation_resolver.advance_before_with_execution_position(
                                source_order,
                                dependency_execution_position,
                                &DependencyBindingSchedule {
                                    early_binding_ids: &early_binding_ids,
                                    execution_positions: &binding_execution_positions,
                                    prerequisites: &binding_prerequisites_by_id,
                                },
                                &dependency_ready_binding_ids,
                                conditional_dependency_graph.is_some(),
                                &mut state,
                            );
                        }
                    }
                    let resolver = scalar_mutation_resolver
                        .as_ref()
                        .map(|resolver| resolver as &dyn ScalarDocumentBindingResolver)
                        .or_else(|| {
                            scalar_binding_resolver
                                .as_ref()
                                .map(|resolver| resolver as &dyn ScalarDocumentBindingResolver)
                        })
                        .unwrap_or(&empty_geometry_value_resolver);
                    if candidate
                        .prerequisite_endpoint_ids
                        .iter()
                        .any(|endpoint_id| {
                            !graph.endpoint_is_ready(
                                endpoint_id,
                                &conditional_branch_selections,
                                resolver,
                                &state,
                                &evaluated_geometry_value_entries,
                                &geometry_value_index_by_endpoint_id,
                                Some(&completed_element_ids),
                            )
                        })
                    {
                        continue;
                    }
                    let Some(lexical_bindings) = graph.controller_lexical_bindings(
                        &candidate,
                        &conditional_branch_selections,
                        &controller_evaluations,
                        controller_entry
                            .and_then(|(_, entry)| entry.inline_capture_binding_ids.as_deref()),
                    ) else {
                        continue;
                    };
                    let branch = if candidate.controller_kind.as_deref()
                        == Some("geometry-value-coalesce")
                    {
                        let Some((entry_index, entry)) = controller_entry else {
                            continue;
                        };
                        let Some(path_start) = candidate.controller_id.rfind(":controller:") else {
                            continue;
                        };
                        let Ok(path) = serde_json::from_str::<Vec<String>>(
                            &candidate.controller_id[path_start + ":controller:".len()..],
                        ) else {
                            continue;
                        };
                        let Some(left_selected) =
                            scalar_expression_runtime::with_lexical_geometry_bindings(
                                &mut state,
                                lexical_bindings,
                                |state| {
                                    geometry_value_runtime::evaluate_geometry_value_coalesce_left_at_path(entry,&path,resolver,state)
                                },
                            )
                        else {
                            continue;
                        };
                        if left_selected {
                            evaluated_geometry_value_entries[entry_index] = true;
                            "left".to_owned()
                        } else {
                            "right".to_owned()
                        }
                    } else {
                        let evaluation = if let Some((_, entry)) = controller_entry
                            .filter(|_| candidate.controller_id.contains(":controller:"))
                        {
                            let Some(path_start) = candidate.controller_id.rfind(":controller:")
                            else {
                                continue;
                            };
                            let Ok(path) = serde_json::from_str::<Vec<String>>(
                                &candidate.controller_id[path_start + ":controller:".len()..],
                            ) else {
                                continue;
                            };
                            let Some(value) =
                                scalar_expression_runtime::with_lexical_geometry_bindings(
                                    &mut state,
                                    lexical_bindings,
                                    |state| {
                                        geometry_value_runtime::evaluate_geometry_value_scalar_controller_at_path(entry,&path,resolver,state)
                                    },
                                )
                            else {
                                continue;
                            };
                            value
                        } else {
                            let Some(expression) = candidate.expression else {
                                continue;
                            };
                            scalar_expression_runtime::with_lexical_geometry_bindings(
                                &mut state,
                                lexical_bindings,
                                |state| {
                                    scalar_expression_runtime::evaluate_document_typed_expression_with_geometry_demands(
                                    expression, resolver, state, Some(f64::INFINITY), None,
                                )
                                },
                            )
                        };
                        let ScalarEvaluation::Ok { value, r#type } = &evaluation else {
                            continue;
                        };
                        let branches = candidate.branches.iter().cloned().collect::<HashSet<_>>();
                        let Some(branch) = branch_for_controller_value(value, r#type, &branches)
                        else {
                            continue;
                        };
                        controller_evaluations.insert(candidate.controller_id.clone(), evaluation);
                        branch
                    };
                    conditional_branch_selections.insert(candidate.controller_id, branch);
                    state
                        .generated_read_availability
                        .refresh(graph, &conditional_branch_selections);
                    refresh_module_demand!();
                    changed = true;
                    non_style_activated |=
                        !candidate.source_endpoint_id.starts_with("style-property:");
                    progressed = true;
                }
            }
            if changed {
                let projected = graph.project_with_selected_preparations(
                    &graph_element_ids,
                    evaluation_limit_index,
                    &conditional_branch_selections,
                    &selected_geometry_preparations,
                );
                state.errors.extend(projected.cycles);
                dependency_rank_by_endpoint_id = projected
                    .dependency_order
                    .into_iter()
                    .enumerate()
                    .map(|(rank, endpoint_id)| (endpoint_id, rank))
                    .collect();
                early_binding_ids = project_early_binding_ids(&conditional_branch_selections);
                binding_execution_positions = project_binding_execution_positions(
                    &dependency_rank_by_endpoint_id,
                    &conditional_branch_selections,
                );
                binding_prerequisites_by_id = project_binding_prerequisites(
                    &conditional_branch_selections,
                    &binding_execution_positions,
                );
                geometry_value_selector_binding_ids_by_index =
                    selector_binding_ids_by_index_for_selections(&conditional_branch_selections);
                geometry_value_execution_positions = geometry_value_program
                    .iter()
                    .map(|entry| {
                        dependency_rank_by_endpoint_id
                            .get(&geometry_value_endpoint_id(&entry.occurrence))
                            .copied()
                            .map(|rank| rank as f64)
                            .unwrap_or(entry.execution_position)
                    })
                    .collect();
                // Style selection updates active prerequisites and ranks, but
                // does not authorize advancing a scoped source timeline.
                if non_style_activated || !linear_mutation_ordering_active {
                    let rank = projected
                        .evaluation_order
                        .iter()
                        .enumerate()
                        .filter_map(|(rank, id)| {
                            element_index_by_id.get(id).map(|index| (*index, rank))
                        })
                        .collect::<HashMap<usize, usize>>();
                    pending_indices.sort_by_key(|index| {
                        (
                            rank.get(index).copied().unwrap_or(usize::MAX),
                            original_pending_order
                                .get(index)
                                .copied()
                                .unwrap_or(usize::MAX),
                        )
                    });
                }
                // A selected branch can make earlier immutable geometry or
                // scalar bindings ready. Re-enter the same release/activation
                // loop before observing the dependent drawable under the new
                // order. The ordered resolver retains its advanced versions.
                continue 'elements;
            }
        }
        if let Some(demand) = module_demand_execution.as_ref() {
            let Some(next) = pending_indices.iter().position(|index| {
                element_id(&state.elements[*index]).is_some_and(|id| demand.allows_element(&id))
            }) else {
                break;
            };
            if next != 0 {
                let index = pending_indices.remove(next);
                pending_indices.insert(0, index);
            }
        }
        let index = pending_indices.remove(0);
        let evaluation_position = scheduled_indices.len();
        scheduled_indices.push(index);
        let mut element = state.elements[index].clone();
        let id = match element_id(&element) {
            Some(id) => id,
            None => continue,
        };
        let _consumer = state.actual_reads.enter("element", &id);
        let _generated_read_consumer = state.generated_read_availability.enter_element(&id);
        let current_source_order = scalar_mutation_resolver
            .as_ref()
            .map(|resolver| {
                resolver
                    .source_order_for_element(&id)
                    .expect("validated mutation payload must contain every element source order")
            })
            .or_else(|| source_statement_indices.get(&id).copied());
        let current_geometry_execution_position = dependency_rank_by_endpoint_id
            .get(&format!("element:{id}"))
            .copied()
            .unwrap_or(evaluation_position)
            as f64;
        let mut geometry_value_release_allowed = geometry_value_program
            .iter()
            .map(|entry| {
                module_demand_execution
                    .as_ref()
                    .map_or(true, |demand| demand.allows_geometry_value(entry))
            })
            .collect::<Vec<_>>();
        if let Some(graph) = conditional_dependency_graph.as_ref() {
            for candidate in graph.controller_candidates(&conditional_branch_selections) {
                if conditional_branch_selections.contains_key(&candidate.controller_id) {
                    continue;
                }
                if let Some(index) =
                    geometry_value_index_by_endpoint_id.get(&candidate.source_endpoint_id)
                {
                    geometry_value_release_allowed[*index] = false;
                }
            }
        }
        if !linear_mutation_ordering_active {
            if let Some(graph) = conditional_dependency_graph.as_ref() {
                for (index, entry) in geometry_value_program.iter().enumerate() {
                    if !graph.geometry_prerequisites_are_ready(
                        &geometry_value_endpoint_id(&entry.occurrence),
                        &conditional_branch_selections,
                        &state,
                        Some(&completed_element_ids),
                    ) {
                        geometry_value_release_allowed[index] = false;
                    }
                }
            }
        }
        if let Some(source_order) = current_source_order {
            // Releasing selected geometry can make a pending scalar ready.
            // Refresh readiness through the same graph and advance owner until
            // neither bindings nor geometry progress before evaluating consumers.
            loop {
                let readiness_resolver = scalar_mutation_resolver
                    .as_ref()
                    .map(|resolver| resolver as &dyn ScalarDocumentBindingResolver)
                    .or_else(|| {
                        scalar_binding_resolver
                            .as_ref()
                            .map(|resolver| resolver as &dyn ScalarDocumentBindingResolver)
                    });
                let dependency_ready_binding_ids = ready_binding_ids_for_source_order(
                    source_order,
                    &conditional_branch_selections,
                    &state,
                    &binding_execution_positions,
                    &early_binding_ids,
                    &evaluated_geometry_value_entries,
                    readiness_resolver,
                    &completed_element_ids,
                );
                let dependency_execution_position = execution_position_for_source_order(
                    source_order,
                    dependency_rank_by_endpoint_id
                        .get(&format!("element:{id}"))
                        .copied()
                        .map(|rank| rank as f64),
                    &binding_execution_positions,
                );
                let progressed = if let Some(resolver) = scalar_mutation_resolver.as_mut() {
                    resolver.advance_before_with_geometry_values(
                        source_order,
                        current_geometry_execution_position,
                        &mut state,
                        GeometryValueReleaseContext {
                            program: &geometry_value_program,
                            execution_positions: &geometry_value_execution_positions,
                            selector_binding_ids_by_index:
                                &geometry_value_selector_binding_ids_by_index,
                            binding_schedule: &DependencyBindingSchedule {
                                early_binding_ids: &early_binding_ids,
                                execution_positions: &binding_execution_positions,
                                prerequisites: &binding_prerequisites_by_id,
                            },
                            dependency_ready_binding_ids: &dependency_ready_binding_ids,
                            dependency_order_available: conditional_dependency_graph.is_some(),
                            dependency_execution_position,
                            release_allowed: &geometry_value_release_allowed,
                            source_position_fence: linear_mutation_ordering_active,
                            carry_release_occurrences: &carry_release_occurrences,
                            prerequisites_ready: &|entry, _state, evaluated| {
                                conditional_dependency_graph.as_ref().map_or(true, |graph| {
                                    graph.geometry_value_prerequisites_are_ready(
                                        &geometry_value_endpoint_id(&entry.occurrence),
                                        &conditional_branch_selections,
                                        evaluated,
                                        &geometry_value_index_by_endpoint_id,
                                    )
                                })
                            },
                            evaluated: &mut evaluated_geometry_value_entries,
                        },
                    )
                } else {
                    false
                };
                if !progressed {
                    break;
                }
            }
        }
        let current_execution_position = current_source_order
            .map(|source_order| source_order as f64)
            .unwrap_or(
                source_statement_indices
                    .get(&id)
                    .copied()
                    .unwrap_or(evaluation_position) as f64,
            );
        run_ready_transformation_recipes!();
        let active_scalar_binding_resolver: Option<&dyn ScalarDocumentBindingResolver> =
            scalar_mutation_resolver
                .as_ref()
                .map(|resolver| resolver as &dyn ScalarDocumentBindingResolver)
                .or_else(|| {
                    scalar_binding_resolver
                        .as_ref()
                        .map(|resolver| resolver as &dyn ScalarDocumentBindingResolver)
                });
        let geometry_input_scalar_binding_resolver: &dyn ScalarDocumentBindingResolver =
            active_scalar_binding_resolver.unwrap_or(&empty_geometry_value_resolver);
        if module_demand_execution.is_some() {
            capture_completed_instances(
                &mut state,
                &completed_element_ids,
                &mut captured_instance_ids,
                &mut completed_instance_ids,
                &mut failed_instance_ids,
                &failed_element_ids,
                &evaluation_limit_excluded_element_ids,
                &evaluated_geometry_value_entries,
                module_demand_execution.as_ref(),
                (
                    active_scalar_binding_resolver,
                    scalar_mutation_resolver.is_none(),
                ),
                None,
            );
        }
        macro_rules! complete_attempt_and_continue {
            () => {{
                completed_element_ids.insert(id.clone());
                capture_completed_instances(
                    &mut state,
                    &completed_element_ids,
                    &mut captured_instance_ids,
                    &mut completed_instance_ids,
                    &mut failed_instance_ids,
                    &failed_element_ids,
                    &evaluation_limit_excluded_element_ids,
                    &evaluated_geometry_value_entries,
                    module_demand_execution.as_ref(),
                    (
                        scalar_mutation_resolver
                            .as_ref()
                            .map(|r| r as &dyn ScalarDocumentBindingResolver)
                            .or_else(|| {
                                scalar_binding_resolver
                                    .as_ref()
                                    .map(|r| r as &dyn ScalarDocumentBindingResolver)
                            }),
                        scalar_mutation_resolver.is_none(),
                    ),
                    Some(&id),
                );
                run_ready_transformation_recipes!();
                continue 'elements;
            }};
        }
        if template_descendant_ids.contains(&id) {
            run_ready_transformation_recipes!();
            continue;
        }
        if let Some(condition_group_id) =
            inactive_conditional_group_id(&element, &state, &conditional_group_states)
        {
            condition_inactive_ids.insert(id.clone());
            if element_type(&element) == Some("moduleInstance") {
                state.generated_read_availability.exclude_instance(&id);
                if let Some(snapshot) = instance_snapshots
                    .iter()
                    .find(|snapshot| snapshot.instance_id == id)
                {
                    geometry_value_runtime::mark_geometry_value_instance_inactive(
                        &mut state,
                        &snapshot.instance_path,
                    );
                }
            }
            state
                .group_states
                .entry(id.clone())
                .or_default()
                .disabled_by_group_id = Some(condition_group_id);
            run_ready_transformation_recipes!();
            complete_attempt_and_continue!();
        }
        let ordered_enabled_entries = ordered_enabled_by_element_id.get(&id);
        // The unevaluated authored gate may have disabled this leaf in the
        // initial projection. Only discount its own placeholder, never a
        // disabled ancestor or an element outside the evaluated prefix.
        let deferred_own_disabled = ordered_enabled_entries.is_some()
            && evaluated_ids.contains(&id)
            && gated_activities
                .get(&id)
                .and_then(|activity| activity.disabled_by_element_id.as_ref())
                == Some(&id);
        if !base_effective_enabled_ids.contains(&id) && !deferred_own_disabled {
            run_ready_transformation_recipes!();
            complete_attempt_and_continue!();
        }
        let unavailable_module_prerequisite =
            conditional_dependency_graph.as_ref().and_then(|graph| {
                graph.unavailable_module_instance_prerequisite(
                    &format!("element:{id}"),
                    &conditional_branch_selections,
                    &failed_instance_ids,
                    &module_instance_ids_within_evaluation_limit,
                )
            });
        if let Some(entries) = ordered_enabled_entries {
            if let Some((_, failed)) = unavailable_module_prerequisite.as_ref() {
                if *failed {
                    failed_element_ids.insert(id.clone());
                } else {
                    evaluation_limit_excluded_element_ids.insert(id.clone());
                }
                complete_attempt_and_continue!();
            }
            match apply_gate_bindings(
                &element,
                Some(entries),
                geometry_input_scalar_binding_resolver,
                &state,
                current_source_order,
            ) {
                Ok(materialized) => {
                    let enabled =
                        materialized.get("enabled").and_then(Value::as_bool) == Some(true);
                    ordered_enabled_values.insert(id.clone(), enabled);
                    state.elements[index] = materialized.clone();
                    if !enabled {
                        complete_attempt_and_continue!();
                    }
                    element = materialized;
                }
                Err(error) => {
                    ordered_enabled_values.insert(id.clone(), false);
                    if let Some(object) = state.elements[index].as_object_mut() {
                        object.insert("enabled".to_owned(), Value::Bool(false));
                    }
                    state.errors.push(error);
                    failed_element_ids.insert(id.clone());
                    complete_attempt_and_continue!();
                }
            }
        }
        if effective_enabled_ids.insert(id.clone()) {
            effective_enabled_order.push(id.clone());
        }

        let selected_text_raw = text_raw_selector.as_ref().filter(|selector| {
            unique_raw_text
                && selector.element_id == id
                && element_type(&element) == Some("text")
                && !element
                    .get("parentGroupId")
                    .is_some_and(|parent| !parent.is_null())
                && drawable_provenance(&state)(&selector.element_id)
                && selector.mode
                    == if scalar_mutation_resolver.is_some() {
                        InspectionMode::Ordered
                    } else {
                        InspectionMode::Ordinary
                    }
        });
        if selected_text_raw.is_some() {
            text_raw_attempts = text_raw_attempts.saturating_add(1).min(2);
        }
        let mut text_raw_observation = None;
        let raw_text_was_published =
            selected_text_raw.is_some() && state.computed_geometry.contains_key(&id);
        let selected_property = drawable_property_selector.as_ref().filter(|selector| {
            !duplicate_property_owner
                && selector.element_id == id
                && selector.terminal_kind(&element).is_some()
                && drawable_provenance(&state)(&selector.element_id)
                && selector.mode
                    == if scalar_mutation_resolver.is_some() {
                        InspectionMode::Ordered
                    } else {
                        InspectionMode::Ordinary
                    }
        });
        let expected_property_kind =
            selected_property.and_then(|selector| selector.terminal_kind(&element));
        if selected_property.is_some() {
            property_attempts = property_attempts.saturating_add(1).min(2);
        }
        let mut property_observation = selected_property
            .filter(|_| property_attempts == 1)
            .map(PropertyInspectionObservation::new);
        let property_error_count = selected_property.map(|_| state.errors.len());
        let property_was_published =
            selected_property.is_some() && state.computed_geometry.contains_key(&id);
        let mut consumed_property = None;
        let selected_coordinate = drawable_inspection_selector.as_ref().filter(|selector| {
            selector.element_id == id
                && selector.terminal_kind(&element).is_some()
                && (!selector.is_legacy() || legacy_root_scope && !duplicate_legacy_owner)
                && selector.owner_is_ordinary(&state)
                && selector.mode
                    == if scalar_mutation_resolver.is_some() {
                        InspectionMode::Ordered
                    } else {
                        InspectionMode::Ordinary
                    }
        });
        let expected_inspected_geometry_kind =
            selected_coordinate.and_then(|selector| selector.terminal_kind(&element));
        if selected_coordinate.is_some() {
            coordinate_attempts = coordinate_attempts.saturating_add(1).min(2);
        }
        let literal_key = selected_coordinate
            .filter(|selector| {
                coordinate_attempts == 1 && selector.matches_finite_literal_slot(&element)
            })
            .map(DrawableNumericInspectionSelector::parameter_key);
        let mut literal_observation = None;
        if let Some((_, failed)) = unavailable_module_prerequisite {
            if failed {
                failed_element_ids.insert(id.clone());
            } else {
                evaluation_limit_excluded_element_ids.insert(id.clone());
            }
            complete_attempt_and_continue!();
        }

        if let Some(entries) = ordered_visible_by_element_id.get(&id) {
            let visible = apply_gate_bindings(
                &element,
                Some(entries),
                geometry_input_scalar_binding_resolver,
                &state,
                current_source_order,
            )
            .ok()
            .and_then(|element| element.get("visible").and_then(Value::as_bool))
            .unwrap_or(false);
            ordered_visibility_values.insert(id.clone(), visible);
        }

        for (binding_key, target) in module_parameter_occurrence_targets
            .get(&id)
            .into_iter()
            .flatten()
        {
            if let Ok(types::GeometryInputTarget::Drawable { element_id, .. }) =
                line_geometry_input::materialize_geometry_input_target_for_geometry_value(
                    target,
                    geometry_input_scalar_binding_resolver,
                    &mut state,
                    current_execution_position,
                )
            {
                module_parameter_occurrences.push(types::ModuleParameterOccurrence {
                    binding_key: binding_key.clone(),
                    element_id,
                });
            }
        }

        let legacy_selector = selected_coordinate.filter(|selector| {
            coordinate_attempts == 1
                && selector.is_legacy()
                && !entries_by_element_id.contains_key(&id)
                // Match the Source/TypeScript root carrier: a scoped splice
                // witness is not permission to admit synthesized same-slot root entries.
                && !numeric_entries_by_element_id.get(&id).is_some_and(|entries| {
                    entries.iter().any(|entry| entry.matches_parameter_key(selector.parameter_key()))
                })
                && !state.geometry_input_targets.contains_key(&id)
        });
        let legacy_source = legacy_selector
            .and_then(|selector| selector.legacy_expression(&element))
            .map(ToOwned::to_owned);
        let legacy_selection = legacy_selector.zip(legacy_source.as_deref()).map(
            |(selector, normalized_expression)| LegacyNumericBindingSelection {
                element_id: &id,
                binding_owner_id: &id,
                parameter_key: selector.parameter_key(),
                normalized_expression,
                normalized_range_utf16: selector.legacy_operator_range(),
                kind: if selector.consumes_legacy_operand() {
                    LegacyNumericBindingSelectionKind::Consumed
                } else {
                    LegacyNumericBindingSelectionKind::Operator
                },
            },
        );
        let mut legacy_projection = None;
        let mut legacy_observation = None;
        let mut coordinate_observation = None;
        let coordinate_error_count = selected_coordinate.map(|_| state.errors.len());
        let coordinate_was_published =
            selected_coordinate.is_some() && state.computed_geometry.contains_key(&id);
        let numeric_geometry_prerequisites_have_failed = match conditional_dependency_graph.as_ref()
        {
            Some(graph) => !graph.geometry_prerequisites_have_failed(
                &format!("element:{id}"),
                &conditional_branch_selections,
                &state,
            ),
            None => true,
        };
        let mut range_read = None;
        if numeric_geometry_prerequisites_have_failed {
            if let Some(entries) = numeric_entries_by_element_id.get(&id) {
                let resolver = active_scalar_binding_resolver
                    .expect("scalar_binding_resolver must exist when numeric bindings exist");
                let _controls = for_group::range_control_scope(&element, &state, &mut range_read);
                let outcome = if let Some(selection) = legacy_selection.clone() {
                    apply_numeric_bindings_for_legacy_observation(
                        &element,
                        Some(entries),
                        resolver,
                        current_source_order,
                        &mut state,
                        None,
                        selection,
                    )
                    .map(|(element, projection)| {
                        legacy_projection = projection;
                        element
                    })
                } else if let Some(selector) = selected_coordinate.filter(|selector| {
                    coordinate_attempts == 1 && !selector.is_literal() && !selector.is_legacy()
                }) {
                    apply_numeric_bindings_for_drawable_inspection(
                        &element,
                        Some(entries),
                        resolver,
                        current_source_order,
                        &mut state,
                        selector,
                        &mut coordinate_observation,
                    )
                } else {
                    apply_numeric_bindings(
                        &element,
                        Some(entries),
                        resolver,
                        current_source_order,
                        &mut state,
                    )
                };
                match outcome {
                    Ok(materialized) => {
                        element = materialized;
                        state.elements[index] = element.clone();
                    }
                    Err(errors) => {
                        state.errors.extend(errors);
                        run_ready_transformation_recipes!();
                        complete_attempt_and_continue!();
                    }
                }
            }
        }

        if let Some(selection) = legacy_selection {
            if !numeric_entries_by_element_id.contains_key(&id) {
                legacy_projection = numeric_binding_runtime::legacy_projection_without_bindings(
                    &element, selection,
                );
            }
        }

        let local_variables = iteration_local_variables(&[]);

        // Task 33 records Task 25's single Rust-side decision immediately
        // after evaluating this opener. The mutation cursor never receives a
        // TS selection and never re-evaluates the condition itself.
        if element_type(&element) == Some("conditionalGroup") {
            let active_branch = match condition_by_element_id.get(&id) {
                Some(expression) => {
                    let resolver = active_scalar_binding_resolver.expect(
                        "scalar_binding_resolver must exist when condition_expressions exist",
                    );
                    {
                        let (active_branch, trace) = resolve_conditional_group_condition(
                            expression,
                            resolver,
                            &mut state,
                            current_source_order,
                            None,
                        );
                        state
                            .condition_evaluation_traces
                            .record(&id, active_branch, trace);
                        active_branch
                    }
                }
                None => evaluate_numeric_or_push(
                    element.get("condition").unwrap_or(&Value::Null),
                    &mut state,
                    &element,
                    &local_variables.0,
                    &local_variables.1,
                )
                .map(|value| if value == 0.0 { "else" } else { "then" }),
            };
            conditional_group_states.insert(id.clone(), active_branch);
            if let Some(resolver) = scalar_mutation_resolver.as_mut() {
                resolver.register_conditional_result(&id, active_branch);
            }
            run_ready_transformation_recipes!();
            complete_attempt_and_continue!();
        }

        if element_type(&element) == Some("forGroup") {
            state.generated_read_availability.retire_group(&id);
            let _unproved_frame = state.generated_read_availability.suspend();
            let Ok(prepared_iterations) = prepare_for_group_iterations(
                &element,
                &local_variables,
                active_scalar_binding_resolver,
                Some(current_execution_position),
                range_read,
                &mut state,
            ) else {
                run_ready_transformation_recipes!();
                complete_attempt_and_continue!();
            };

            // Frame-local compiler controllers use the prepared iteration
            // binder from the existing loop runtime. Compose only their
            // selected external prerequisites before entering that scheduler.
            if let Some(graph) = conditional_dependency_graph.as_ref() {
                let mut registered = module_demand_execution.as_mut().is_some_and(|demand| {
                    demand.register_carry_frames(&id, prepared_iterations.iteration_values.len())
                });
                if registered {
                    refresh_module_demand!();
                }
                let iteration_binding = scalar_mutation_resolver
                    .as_ref()
                    .and_then(|resolver| resolver.for_group_iteration_binding_id(&id))
                    .map(str::to_owned)
                    .unwrap_or_else(|| format!("binding:iteration:{id}"));
                while let Some(demand) = module_demand_execution.as_ref() {
                    // These probes schedule prerequisites for multiple frames.
                    // The executing seed, next or reader owns the actual read.
                    let _probes = state.actual_reads.suspend();
                    let pending = demand.pending_frame_controllers(&id);
                    let pending_indices_for_frame = demand.pending_frame_indices(&id);
                    let seed_controllers = demand.pending_seed_controllers(&id);
                    let seed_indices = demand.pending_seed_indices(&id);
                    let mut changed = registered;
                    registered = false;
                    if let Some(base) = scalar_mutation_resolver
                        .as_ref()
                        .map(|r| r as &dyn ScalarDocumentBindingResolver)
                        .or_else(|| {
                            scalar_binding_resolver
                                .as_ref()
                                .map(|r| r as &dyn ScalarDocumentBindingResolver)
                        })
                    {
                        for selector in seed_indices {
                            let value = evaluate_scalar_expression_with_document_resolver(
                                &selector.expression,
                                base,
                                &state,
                            );
                            if let ScalarEvaluation::Ok {
                                value: ScalarValue::Number(value),
                                ..
                            } = value
                            {
                                if selector.accepts(value) {
                                    if let Some(demand) = module_demand_execution.as_mut() {
                                        changed |= demand.record_frame_selection(
                                            &id,
                                            usize::MAX,
                                            selector.fact_key(),
                                            format!("{value}"),
                                        );
                                    }
                                }
                            }
                        }
                        let seed_facts = module_demand_execution
                            .as_ref()
                            .map(|demand| {
                                demand.frame_branch_selections(
                                    &id,
                                    usize::MAX,
                                    &conditional_branch_selections,
                                )
                            })
                            .unwrap_or_default();
                        for candidate in graph.controller_candidates(&seed_facts) {
                            if !seed_controllers.contains(&candidate.controller_id)
                                || seed_facts.contains_key(&candidate.controller_id)
                            {
                                continue;
                            }
                            let Some(expression) = candidate.expression else {
                                continue;
                            };
                            let value = evaluate_scalar_expression_with_document_resolver(
                                expression, base, &state,
                            );
                            if let ScalarEvaluation::Ok { r#type, value } = value {
                                let branches =
                                    candidate.branches.iter().cloned().collect::<HashSet<_>>();
                                if let Some(branch) =
                                    branch_for_controller_value(&value, &r#type, &branches)
                                {
                                    if let Some(demand) = module_demand_execution.as_mut() {
                                        changed |= demand.record_frame_selection(
                                            &id,
                                            usize::MAX,
                                            candidate.controller_id,
                                            branch,
                                        );
                                    }
                                }
                            }
                        }
                    }
                    for (ordinal, selector) in pending_indices_for_frame {
                        if module_demand_execution
                            .as_ref()
                            .is_some_and(|demand| demand.requires_actual_carry_frame(&id))
                        {
                            continue;
                        }
                        let Some(value) =
                            prepared_iterations.iteration_values.get(ordinal).copied()
                        else {
                            continue;
                        };
                        let base = scalar_mutation_resolver
                            .as_ref()
                            .map(|r| r as &dyn ScalarDocumentBindingResolver)
                            .or_else(|| {
                                scalar_binding_resolver
                                    .as_ref()
                                    .map(|r| r as &dyn ScalarDocumentBindingResolver)
                            });
                        let Some(base) = base else {
                            continue;
                        };
                        let variables = [serde_json::json!({"value":value})];
                        let binding_ids = [iteration_binding.clone()];
                        let overrides = [prepared_iterations
                            .iteration_value_overrides
                            .get(ordinal)
                            .cloned()
                            .unwrap_or(None)];
                        let frame=for_group::IterationScalarBindingResolver::from_exact_iteration_bindings(base,&variables,&binding_ids,&overrides);
                        if let ScalarEvaluation::Ok {
                            value: ScalarValue::Number(value),
                            ..
                        } = evaluate_scalar_expression_with_document_resolver(
                            &selector.expression,
                            &frame,
                            &state,
                        ) {
                            if selector.accepts(value) {
                                if let Some(demand) = module_demand_execution.as_mut() {
                                    changed |= demand.record_frame_selection(
                                        &id,
                                        ordinal,
                                        selector.fact_key(),
                                        format!("{value}"),
                                    );
                                }
                            }
                        }
                    }
                    for (ordinal, controller_id) in pending {
                        let Some(value) =
                            prepared_iterations.iteration_values.get(ordinal).copied()
                        else {
                            continue;
                        };
                        let Some(demand) = module_demand_execution.as_ref() else {
                            break;
                        };
                        let facts = demand.frame_branch_selections(
                            &id,
                            ordinal,
                            &conditional_branch_selections,
                        );
                        let Some(candidate) = graph
                            .controller_candidates(&facts)
                            .into_iter()
                            .find(|candidate| candidate.controller_id == controller_id)
                        else {
                            continue;
                        };
                        if demand.requires_actual_carry_frame(&id) {
                            continue;
                        }
                        let Some(expression) = candidate.expression else {
                            continue;
                        };
                        let result = {
                            let base = scalar_mutation_resolver
                                .as_ref()
                                .map(|r| r as &dyn ScalarDocumentBindingResolver)
                                .or_else(|| {
                                    scalar_binding_resolver
                                        .as_ref()
                                        .map(|r| r as &dyn ScalarDocumentBindingResolver)
                                });
                            let Some(base) = base else {
                                continue;
                            };
                            let variables = [serde_json::json!({"value":value})];
                            let binding_ids = [iteration_binding.clone()];
                            let overrides = [prepared_iterations
                                .iteration_value_overrides
                                .get(ordinal)
                                .cloned()
                                .unwrap_or(None)];
                            let frame=for_group::IterationScalarBindingResolver::from_exact_iteration_bindings(base,&variables,&binding_ids,&overrides);
                            evaluate_scalar_expression_with_document_resolver(
                                expression, &frame, &state,
                            )
                        };
                        let ScalarEvaluation::Ok { value, r#type } = result else {
                            continue;
                        };
                        let branches = candidate.branches.iter().cloned().collect::<HashSet<_>>();
                        if let Some(branch) =
                            branch_for_controller_value(&value, &r#type, &branches)
                        {
                            if let Some(demand) = module_demand_execution.as_mut() {
                                changed |= demand.record_frame_selection(
                                    &id,
                                    ordinal,
                                    controller_id,
                                    branch,
                                );
                            }
                        }
                    }
                    if !changed {
                        break;
                    }
                    refresh_module_demand!();
                    if let Some(resolver) = scalar_mutation_resolver.as_mut() {
                        let source_order =
                            resolver.source_order_for_element(&id).unwrap_or_default();
                        let ready = ready_binding_ids_for_source_order(
                            source_order,
                            &conditional_branch_selections,
                            &state,
                            &binding_execution_positions,
                            &early_binding_ids,
                            &evaluated_geometry_value_entries,
                            Some(resolver),
                            &completed_element_ids,
                        );
                        let rank = execution_position_for_source_order(
                            source_order,
                            dependency_rank_by_endpoint_id
                                .get(&format!("element:{id}"))
                                .map(|r| *r as f64),
                            &binding_execution_positions,
                        );
                        resolver.advance_before_with_execution_position(
                            source_order,
                            rank,
                            &DependencyBindingSchedule {
                                early_binding_ids: &early_binding_ids,
                                execution_positions: &binding_execution_positions,
                                prerequisites: &binding_prerequisites_by_id,
                            },
                            &ready,
                            true,
                            &mut state,
                        );
                    }
                }
            }

            if let Some(prerequisites) = module_demand_execution
                .as_ref()
                .and_then(|demand| demand.carry_seed_prerequisites(&id))
            {
                let ready = pending_indices
                    .iter()
                    .copied()
                    .filter(|index| {
                        element_id(&state.elements[*index]).is_some_and(|id| {
                            prerequisites.contains(&id)
                                && module_demand_execution
                                    .as_ref()
                                    .is_some_and(|d| d.allows_element(&id))
                        })
                    })
                    .collect::<Vec<_>>();
                if !ready.is_empty() {
                    pending_indices.retain(|index| !ready.contains(index));
                    pending_indices.insert(0, index);
                    pending_indices.splice(0..0, ready);
                    continue 'elements;
                }
            }
            if scalar_mutation_resolver
                .as_ref()
                .is_some_and(|resolver| resolver.has_for_group_owner(&id))
            {
                let resolver = scalar_mutation_resolver
                    .as_mut()
                    .expect("forGroup owner requires a mutation resolver");
                let exit_source_order = resolver
                    .for_group_exit_source_order(&id)
                    .expect("validated forGroup owner must have an exit source order");
                // Skip the loop's static range before running generated
                // statements. This advances only the ordinary cursor; all
                // evaluation and history remain scheduler-owned.
                let owner_statement_id = resolver
                    .for_group_owner_statement_id(&id)
                    .expect("validated forGroup owner must have an owner statement id")
                    .to_owned();
                resolver.consume_for_group_source_range(&owner_statement_id, exit_source_order);
                let mut environment = resolver.begin_for_group_environment();
                let mut runtime = ForGroupExecutionRuntime::new(
                    conditional_dependency_graph.as_ref(),
                    &conditional_branch_selections,
                    &original_elements,
                    &transformation_recipes,
                    &base_effective_enabled_ids,
                    &entries_by_element_id,
                    &numeric_entries_by_element_id,
                    &condition_by_element_id,
                    &text_templates_by_element_id,
                    &mut effective_visible_element_ids,
                    &mut effective_enabled_ids,
                    &mut effective_enabled_order,
                    &mut conditional_group_states,
                    &mut condition_inactive_ids,
                    generated_visibility_admissions.as_mut(),
                )
                .with_module_demand(module_demand_execution.as_ref());
                if let Some(batch) = module_loop_inspection_batch.as_mut() {
                    runtime.sibling_inspection = batch.begin_siblings(&id);
                    if runtime.sibling_inspection.is_none() {
                        state.local_loop_inspection = batch.begin(&id);
                    }
                }
                let outcome = runtime
                    .run::<GRAPH_REQUEST>(
                        resolver,
                        &mut environment,
                        &element,
                        &element,
                        prepared_iterations,
                        &[],
                        &HashMap::new(),
                        &[],
                        &mut state,
                    )
                    .expect("validated forGroup scheduler must not mutate an iteration binding");
                // A real frame discovered a recurrence controller. Do not
                // publish partial carry state. Re-enter the existing scheduler
                // once the selected prerequisites have joined demand.
                if outcome == ForGroupExecutionRunOutcome::Stopped
                    && module_demand_execution
                        .as_ref()
                        .is_some_and(|demand| demand.has_frame_receipts())
                {
                    if let Some(request) = state.generated_occurrence_input_inspection.as_ref() {
                        request.retire_loop_attempt(&id, &state.computed_geometry);
                    }
                    if let Some(journal) = state.schedule_journal.as_mut() {
                        journal.retire_demand_attempt(&id);
                    }
                    pending_indices.insert(0, index);
                    continue 'elements;
                }
                resolver.commit_for_group_environment(&environment);
                if let Some(batch) = module_loop_inspection_batch.as_mut() {
                    if let Some(group) = runtime.sibling_inspection.take() {
                        batch.retire_siblings(group);
                    } else if let Some(capture) = state.local_loop_inspection.take() {
                        batch.retire(capture);
                    }
                }
                if outcome == ForGroupExecutionRunOutcome::Stopped {
                    completed_element_ids.insert(id.clone());
                    capture_completed_instances(
                        &mut state,
                        &completed_element_ids,
                        &mut captured_instance_ids,
                        &mut completed_instance_ids,
                        &mut failed_instance_ids,
                        &failed_element_ids,
                        &evaluation_limit_excluded_element_ids,
                        &evaluated_geometry_value_entries,
                        module_demand_execution.as_ref(),
                        (
                            scalar_mutation_resolver
                                .as_ref()
                                .map(|r| r as &dyn ScalarDocumentBindingResolver)
                                .or_else(|| {
                                    scalar_binding_resolver
                                        .as_ref()
                                        .map(|r| r as &dyn ScalarDocumentBindingResolver)
                                }),
                            scalar_mutation_resolver.is_none(),
                        ),
                        Some(&id),
                    );
                    break 'elements;
                }
                state.generated_read_availability.complete_group(&id);
                run_ready_transformation_recipes!();
                complete_attempt_and_continue!();
            }

            let mut generic_runtime = GenericForGroupRuntime::new(
                conditional_dependency_graph.as_ref(),
                &conditional_branch_selections,
                &original_elements,
                &transformation_recipes,
                &base_effective_enabled_ids,
                &entries_by_element_id,
                &numeric_entries_by_element_id,
                &condition_by_element_id,
                &text_templates_by_element_id,
                &source_statement_indices,
                scalar_binding_resolver
                    .as_ref()
                    .map(|resolver| resolver as &dyn ScalarDocumentBindingResolver),
                &mut effective_visible_element_ids,
                &mut effective_enabled_ids,
                &mut effective_enabled_order,
                &mut conditional_group_states,
                &mut condition_inactive_ids,
                generated_visibility_admissions.as_mut(),
            )
            .with_module_demand(module_demand_execution.as_ref());
            generic_runtime.run::<GRAPH_REQUEST>(
                &mut scalar_mutation_resolver,
                &element,
                &element,
                prepared_iterations,
                &[],
                &[],
                &[],
                &HashMap::new(),
                &[],
                &mut state,
            );
            if generic_runtime.replay_requested
                && module_demand_execution
                    .as_ref()
                    .is_some_and(|demand| demand.has_frame_receipts())
            {
                if let Some(request) = state.generated_occurrence_input_inspection.as_ref() {
                    request.retire_loop_attempt(&id, &state.computed_geometry);
                }
                if let Some(journal) = state.schedule_journal.as_mut() {
                    journal.retire_demand_attempt(&id);
                }
                state.generated_read_availability.retire_group(&id);
                pending_indices.insert(0, index);
                continue 'elements;
            }
            state.generated_read_availability.complete_group(&id);
            run_ready_transformation_recipes!();
            complete_attempt_and_continue!();
        }

        let error_count_before_element_evaluation = state.errors.len();
        match entries_by_element_id.get(&id) {
            Some(entries) if !entries.is_empty() => {
                let resolver = active_scalar_binding_resolver
                    .expect("scalar_binding_resolver must exist when property bindings exist");
                let outcome = if let Some(observation) = property_observation.as_mut() {
                    apply_property_bindings_for_inspection(
                        &element,
                        Some(entries),
                        resolver,
                        &state,
                        current_source_order,
                        observation,
                    )
                } else {
                    apply_property_bindings(
                        &element,
                        Some(entries),
                        resolver,
                        &state,
                        current_source_order,
                    )
                };
                match outcome {
                    Ok(materialized_element) => {
                        let mut materialized_element = materialized_element;
                        if let Err(issue_code) = materialize_geometry_input_targets(
                            &mut state,
                            &mut materialized_element,
                            &id,
                            Some(geometry_input_scalar_binding_resolver),
                            Some(current_execution_position),
                        ) {
                            let element_name = materialized_element
                                .get("name")
                                .and_then(Value::as_str)
                                .unwrap_or(&id);
                            state.errors.push(geometry_error(
                                &materialized_element,
                                format!(
                                    "{element_name} の geometry collection index を評価できません。({issue_code})"
                                ),
                            ));
                            run_ready_transformation_recipes!();
                            complete_attempt_and_continue!();
                        }
                        consumed_property = property_observation
                            .take()
                            .and_then(|observation| observation.consumed(&materialized_element));
                        state.elements[index] = materialized_element.clone();
                        evaluate_element_by_type(
                            id.clone(),
                            materialized_element,
                            local_variables,
                            &mut conditional_group_states,
                            ConditionalGroupContext {
                                lookup_id: &id,
                                by_element_id: &condition_by_element_id,
                                scalar_binding_resolver: active_scalar_binding_resolver,
                                source_order: current_source_order,
                                geometry_element_ids: None,
                            },
                            TextTemplateContext {
                                lookup_id: &id,
                                by_element_id: &text_templates_by_element_id,
                                scalar_binding_resolver: active_scalar_binding_resolver,
                                iteration_number: None,
                                raw_observer: None,
                            },
                            &mut state,
                        )
                    }
                    Err(error) => state.errors.push(error),
                }
            }
            _ => {
                if let Err(issue_code) = materialize_geometry_input_targets(
                    &mut state,
                    &mut element,
                    &id,
                    Some(geometry_input_scalar_binding_resolver),
                    Some(current_execution_position),
                ) {
                    let element_name = element.get("name").and_then(Value::as_str).unwrap_or(&id);
                    state.errors.push(geometry_error(
                        &element,
                        format!(
                            "{element_name} の geometry collection index を評価できません。({issue_code})"
                        ),
                    ));
                    run_ready_transformation_recipes!();
                    complete_attempt_and_continue!();
                }
                consumed_property = property_observation
                    .take()
                    .and_then(|observation| observation.consumed(&element));
                state.elements[index] = element.clone();
                evaluate_element_by_type_with_numeric_observer(
                    id.clone(),
                    element,
                    local_variables,
                    &mut conditional_group_states,
                    ConditionalGroupContext {
                        lookup_id: &id,
                        by_element_id: &condition_by_element_id,
                        scalar_binding_resolver: active_scalar_binding_resolver,
                        source_order: current_source_order,
                        geometry_element_ids: None,
                    },
                    TextTemplateContext {
                        lookup_id: &id,
                        by_element_id: &text_templates_by_element_id,
                        scalar_binding_resolver: active_scalar_binding_resolver,
                        iteration_number: None,
                        raw_observer: selected_text_raw
                            .filter(|_| text_raw_attempts == 1)
                            .map(|selector| (selector, &mut text_raw_observation)),
                    },
                    (
                        &mut state,
                        literal_key.map(|key| (key, &mut literal_observation)),
                        legacy_selector.zip(legacy_projection.as_ref()).map(
                            |(selector, projection)| {
                                (
                                    selector.parameter_key(),
                                    projection.parser_selection(),
                                    &mut legacy_observation,
                                )
                            },
                        ),
                    ),
                )
            }
        }
        if state.errors.len() > error_count_before_element_evaluation {
            // A terminal evaluation error completes the attempt but must not
            // leave partially constructed geometry available to Module
            // snapshots or later consumers. Disabled and inactive descendants
            // use the existing terminal macro above.
            state.computed_geometry.remove(&id);
            state.mirror_copy_previews.remove(&id);
        }
        if selected_text_raw.is_some()
            && !raw_text_was_published
            && state.errors.len() == error_count_before_element_evaluation
        {
            if let Some((root, observation)) = text_raw_observation {
                if let Some(geometry) = state
                    .computed_geometry
                    .get(&id)
                    .filter(|geometry| geometry.get("kind").and_then(Value::as_str) == Some("text"))
                {
                    inspected_raw_text = Some((geometry.clone(), root, observation));
                }
            }
        }
        if property_error_count == Some(state.errors.len())
            && !property_was_published
            && state
                .computed_geometry
                .get(&id)
                .and_then(|geometry| geometry.get("kind"))
                .and_then(Value::as_str)
                == expected_property_kind
        {
            if let Some(observation) = consumed_property {
                inspected_property = Some(observation);
            }
        }
        if coordinate_error_count == Some(state.errors.len())
            && !coordinate_was_published
            && state
                .computed_geometry
                .get(&id)
                .and_then(|value| value.get("kind"))
                .and_then(Value::as_str)
                == expected_inspected_geometry_kind
        {
            if let Some(observation) = coordinate_observation {
                inspected_coordinate = Some(observation);
            }
            if let (Some(selector), Some(projection), Some(observation)) =
                (legacy_selector, legacy_projection, legacy_observation)
            {
                inspected_legacy_coordinate = state
                    .computed_geometry
                    .get(&id)
                    .and_then(|geometry| selector.legacy_terminal_value(geometry))
                    .zip(projection.project_consumed_to_normalized(observation.consumed))
                    .map(|(root, span)| (root, span, observation.value));
            }
            if let Some(observation) = literal_observation {
                inspected_literal_coordinate = Some(observation);
            }
        }
        completed_element_ids.insert(id.clone());
        capture_completed_instances(
            &mut state,
            &completed_element_ids,
            &mut captured_instance_ids,
            &mut completed_instance_ids,
            &mut failed_instance_ids,
            &failed_element_ids,
            &evaluation_limit_excluded_element_ids,
            &evaluated_geometry_value_entries,
            module_demand_execution.as_ref(),
            (
                scalar_mutation_resolver
                    .as_ref()
                    .map(|r| r as &dyn ScalarDocumentBindingResolver)
                    .or_else(|| {
                        scalar_binding_resolver
                            .as_ref()
                            .map(|r| r as &dyn ScalarDocumentBindingResolver)
                    }),
                scalar_mutation_resolver.is_none(),
            ),
            Some(&id),
        );
        run_ready_transformation_recipes!();
    }
    generated_ordinal_rows::fail_remaining_retained_sources(&mut state);
    if let Some(resolver) = scalar_mutation_resolver.as_mut() {
        resolver.fail_remaining_retained_ordered_events(&mut state);
    }
    run_ready_transformation_recipes!();
    let computed_geometry_values_before_terminal_release = state
        .computed_geometry_values
        .keys()
        .cloned()
        .collect::<HashSet<_>>();
    while geometry_value_program
        .iter()
        .zip(&evaluated_geometry_value_entries)
        .any(|(entry, evaluated)| {
            !evaluated
                && module_demand_execution
                    .as_ref()
                    .map_or(true, |demand| demand.allows_geometry_value(entry))
        })
    {
        let source_order = geometry_value_program
            .iter()
            .zip(&evaluated_geometry_value_entries)
            .filter_map(|(entry, evaluated)| {
                (!evaluated
                    && module_demand_execution
                        .as_ref()
                        .map_or(true, |demand| demand.allows_geometry_value(entry)))
                .then_some(entry.source_execution_position)
            })
            .fold(0.0_f64, f64::max)
            .ceil() as usize;
        let readiness_resolver = scalar_mutation_resolver
            .as_ref()
            .map(|resolver| resolver as &dyn ScalarDocumentBindingResolver)
            .or_else(|| {
                scalar_binding_resolver
                    .as_ref()
                    .map(|resolver| resolver as &dyn ScalarDocumentBindingResolver)
            });
        let dependency_ready_binding_ids = ready_binding_ids_for_source_order(
            source_order,
            &conditional_branch_selections,
            &state,
            &binding_execution_positions,
            &early_binding_ids,
            &evaluated_geometry_value_entries,
            readiness_resolver,
            &completed_element_ids,
        );
        let made_progress = if let Some(resolver) = scalar_mutation_resolver.as_mut() {
            resolver.advance_before_with_geometry_values(
                source_order,
                f64::INFINITY,
                &mut state,
                GeometryValueReleaseContext {
                    program: &geometry_value_program,
                    execution_positions: &geometry_value_execution_positions,
                    selector_binding_ids_by_index: &geometry_value_selector_binding_ids_by_index,
                    binding_schedule: &DependencyBindingSchedule {
                        early_binding_ids: &early_binding_ids,
                        execution_positions: &binding_execution_positions,
                        prerequisites: &binding_prerequisites_by_id,
                    },
                    dependency_ready_binding_ids: &dependency_ready_binding_ids,
                    dependency_order_available: conditional_dependency_graph.is_some(),
                    dependency_execution_position: conditional_dependency_graph
                        .as_ref()
                        .map(|_| f64::INFINITY),
                    release_allowed: &geometry_value_program
                        .iter()
                        .map(|entry| {
                            module_demand_execution
                                .as_ref()
                                .map_or(true, |demand| demand.allows_geometry_value(entry))
                        })
                        .collect::<Vec<_>>(),
                    source_position_fence: linear_mutation_ordering_active,
                    carry_release_occurrences: &carry_release_occurrences,
                    prerequisites_ready: &|entry, _state, evaluated| {
                        conditional_dependency_graph.as_ref().map_or(true, |graph| {
                            graph.geometry_value_prerequisites_are_ready(
                                &geometry_value_endpoint_id(&entry.occurrence),
                                &conditional_branch_selections,
                                evaluated,
                                &geometry_value_index_by_endpoint_id,
                            )
                        })
                    },
                    evaluated: &mut evaluated_geometry_value_entries,
                },
            )
        } else {
            let mut geometry_value_indices = (0..geometry_value_program.len()).collect::<Vec<_>>();
            geometry_value_indices.sort_by(|left, right| {
                geometry_value_execution_positions[*left]
                    .total_cmp(&geometry_value_execution_positions[*right])
                    .then_with(|| left.cmp(right))
            });
            for geometry_value_index in geometry_value_indices {
                let entry = &geometry_value_program[geometry_value_index];
                if evaluated_geometry_value_entries[geometry_value_index]
                    || module_demand_execution
                        .as_ref()
                        .is_some_and(|demand| !demand.allows_geometry_value(entry))
                {
                    continue;
                }
                if !entry.lazy {
                    let remaining_geometry_value_resolver = scalar_binding_resolver
                        .as_ref()
                        .map(|resolver| resolver as &dyn ScalarDocumentBindingResolver)
                        .unwrap_or(&empty_geometry_value_resolver);
                    geometry_value_runtime::evaluate_geometry_value_entry(
                        entry,
                        remaining_geometry_value_resolver,
                        &mut state,
                    );
                }
                evaluated_geometry_value_entries[geometry_value_index] = true;
            }
            true
        };
        if !made_progress {
            let eligible_element_ids = completed_element_ids
                .intersection(&effective_enabled_ids)
                .cloned()
                .collect::<HashSet<_>>();
            let terminal_release_allowed = geometry_value_program
                .iter()
                .map(|entry| {
                    module_demand_execution
                        .as_ref()
                        .map_or(true, |demand| demand.allows_geometry_value(entry))
                        && conditional_dependency_graph.as_ref().is_some_and(|graph| {
                            graph.geometry_value_has_evaluated_element_consumer(
                                &geometry_value_endpoint_id(&entry.occurrence),
                                &conditional_branch_selections,
                                &eligible_element_ids,
                            )
                        })
                })
                .collect::<Vec<_>>();
            if let Some(resolver) = scalar_mutation_resolver.as_ref() {
                resolver.release_terminal_geometry_values(
                    f64::INFINITY,
                    source_order,
                    &mut state,
                    GeometryValueReleaseContext {
                        program: &geometry_value_program,
                        execution_positions: &geometry_value_execution_positions,
                        selector_binding_ids_by_index:
                            &geometry_value_selector_binding_ids_by_index,
                        binding_schedule: &DependencyBindingSchedule {
                            early_binding_ids: &early_binding_ids,
                            execution_positions: &binding_execution_positions,
                            prerequisites: &binding_prerequisites_by_id,
                        },
                        dependency_ready_binding_ids: &dependency_ready_binding_ids,
                        dependency_order_available: conditional_dependency_graph.is_some(),
                        dependency_execution_position: conditional_dependency_graph
                            .as_ref()
                            .map(|_| f64::INFINITY),
                        release_allowed: &terminal_release_allowed,
                        source_position_fence: linear_mutation_ordering_active,
                        carry_release_occurrences: &carry_release_occurrences,
                        prerequisites_ready: &|entry, _state, evaluated| {
                            conditional_dependency_graph.as_ref().map_or(true, |graph| {
                                graph.geometry_value_prerequisites_are_ready(
                                    &geometry_value_endpoint_id(&entry.occurrence),
                                    &conditional_branch_selections,
                                    evaluated,
                                    &geometry_value_index_by_endpoint_id,
                                )
                            })
                        },
                        evaluated: &mut evaluated_geometry_value_entries,
                    },
                );
            }
            for ((evaluated, release_allowed), entry) in evaluated_geometry_value_entries
                .iter_mut()
                .zip(&terminal_release_allowed)
                .zip(&geometry_value_program)
            {
                if !release_allowed
                    && module_demand_execution
                        .as_ref()
                        .map_or(true, |demand| demand.allows_geometry_value(entry))
                {
                    *evaluated = true;
                }
            }
            break;
        }
    }
    let terminally_released_occurrences = state
        .computed_geometry_values
        .keys()
        .filter(|occurrence| {
            !computed_geometry_values_before_terminal_release.contains(*occurrence)
        })
        .cloned()
        .collect::<HashSet<_>>();
    let terminally_unblocked_recipe_indices = state
        .transformation_dependency_plans
        .as_ref()
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|plan| {
            let recipe_index = plan
                .get("recipeIndex")
                .and_then(Value::as_u64)
                .map(|index| index as usize)?;
            if recipe_index >= transformation_recipes.len()
                || state
                    .completed_transformation_recipe_indices
                    .contains(&recipe_index)
            {
                return None;
            }
            let depends_on_terminal_value = plan
                .get("geometryValuePrerequisites")
                .and_then(Value::as_array)
                .is_some_and(|occurrences| {
                    occurrences.iter().any(|payload| {
                        geometry_value_runtime::decode_geometry_value_occurrence_payload(payload)
                            .ok()
                            .is_some_and(|occurrence| {
                                terminally_released_occurrences.contains(&occurrence)
                            })
                    })
                });
            depends_on_terminal_value.then_some(recipe_index)
        })
        .collect::<HashSet<_>>();
    if !terminally_unblocked_recipe_indices.is_empty() {
        execute_transformation_recipes_selected(
            &transformation_recipes,
            &numeric_entries_by_element_id,
            scalar_mutation_resolver
                .as_ref()
                .map(|resolver| resolver as &dyn ScalarDocumentBindingResolver)
                .or_else(|| {
                    scalar_binding_resolver
                        .as_ref()
                        .map(|resolver| resolver as &dyn ScalarDocumentBindingResolver)
                }),
            &ElementCompletionFacts {
                completed: &completed_element_ids,
                failed: &failed_element_ids,
            },
            &mut state,
            TransformationDispatch {
                candidate_recipe_indices: Some(&terminally_unblocked_recipe_indices),
                conditional_group_states: Some(&conditional_group_states),
                module_demand: module_demand_execution.as_ref(),
                inspection: transformation_inspection.as_mut(),
                ..TransformationDispatch::default()
            },
        );
    }
    if evaluation_limit_index > 0 {
        capture_completed_instances(
            &mut state,
            &completed_element_ids,
            &mut captured_instance_ids,
            &mut completed_instance_ids,
            &mut failed_instance_ids,
            &failed_element_ids,
            &evaluation_limit_excluded_element_ids,
            &evaluated_geometry_value_entries,
            module_demand_execution.as_ref(),
            (
                scalar_mutation_resolver
                    .as_ref()
                    .map(|r| r as &dyn ScalarDocumentBindingResolver)
                    .or_else(|| {
                        scalar_binding_resolver
                            .as_ref()
                            .map(|r| r as &dyn ScalarDocumentBindingResolver)
                    }),
                scalar_mutation_resolver.is_none(),
            ),
            None,
        );
    }

    let final_readiness_resolver = scalar_mutation_resolver
        .as_ref()
        .map(|resolver| resolver as &dyn ScalarDocumentBindingResolver)
        .or_else(|| {
            scalar_binding_resolver
                .as_ref()
                .map(|resolver| resolver as &dyn ScalarDocumentBindingResolver)
        });
    let final_dependency_ready_binding_ids = ready_binding_ids_for_source_order(
        usize::MAX,
        &conditional_branch_selections,
        &state,
        &binding_execution_positions,
        &early_binding_ids,
        &evaluated_geometry_value_entries,
        final_readiness_resolver,
        &completed_element_ids,
    );
    let (mut computed_scalar_bindings, mut computed_scalar_binding_versions) =
        if let Some(resolver) = scalar_mutation_resolver.as_mut() {
            resolver.finalize(
                &mut state,
                &DependencyBindingSchedule {
                    early_binding_ids: &early_binding_ids,
                    execution_positions: &binding_execution_positions,
                    prerequisites: &binding_prerequisites_by_id,
                },
                &final_dependency_ready_binding_ids,
                conditional_dependency_graph.is_some(),
            );
            (Some(resolver.computed_bindings()), Some(resolver.history()))
        } else {
            (
                scalar_binding_resolver.as_ref().map(|resolver| {
                    if let Some(demand) = module_demand_execution.as_ref() {
                        let sparse = demand.sparse_binding_ids();
                        let required = demand.demanded_binding_ids();
                        resolver.finalize_with_demand(&mut state, |id| {
                            !sparse.contains(id) || required.contains(id)
                        })
                    } else {
                        resolver.finalize(&mut state)
                    }
                }),
                None,
            )
        };
    if module_demand_execution.is_some() && evaluation_limit_index > 0 {
        capture_completed_instances(
            &mut state,
            &completed_element_ids,
            &mut captured_instance_ids,
            &mut completed_instance_ids,
            &mut failed_instance_ids,
            &failed_element_ids,
            &evaluation_limit_excluded_element_ids,
            &evaluated_geometry_value_entries,
            module_demand_execution.as_ref(),
            (
                scalar_mutation_resolver
                    .as_ref()
                    .map(|resolver| resolver as &dyn ScalarDocumentBindingResolver)
                    .or_else(|| {
                        scalar_binding_resolver
                            .as_ref()
                            .map(|resolver| resolver as &dyn ScalarDocumentBindingResolver)
                    }),
                scalar_mutation_resolver.is_none(),
            ),
            None,
        );
    }
    let withdrawn_endpoints = match (
        module_demand_execution.as_ref(),
        conditional_dependency_graph.as_ref(),
    ) {
        (Some(demand), Some(graph)) => graph.withdrawn_module_consumers(
            failed_instance_ids
                .iter()
                .filter(|id| demand.is_sparse_instance(id))
                .map(|id| format!("module-occurrence:module-occurrence:{id}"))
                .chain(
                    demand
                        .withdrawn_generated(&state)
                        .into_iter()
                        .map(|id| format!("element:{id}")),
                ),
            &conditional_branch_selections,
            || demand.actual_readers(),
            |kind, id, owner| demand.allows_withdrawal_endpoint(kind, id, owner),
        ),
        _ => HashSet::new(),
    };
    for key in &withdrawn_endpoints {
        if let Some(id) = key.strip_prefix("module-occurrence:module-occurrence:") {
            failed_instance_ids.insert(id.to_owned());
        }
    }
    if !withdrawn_endpoints.is_empty() {
        let mut ids = withdrawn_endpoints
            .iter()
            .filter_map(|key| key.strip_prefix("element:").map(str::to_owned))
            .collect::<HashSet<_>>();

        // Current geometry is a publication sink, not a construction input.
        ids.extend(
            state
                .computed_geometry
                .keys()
                .filter(|id| {
                    withdrawn_endpoints.contains(&format!("geometry-stage:{id}\0*\0final"))
                })
                .cloned(),
        );
        let sorted_ids = {
            let mut rows = ids.iter().collect::<Vec<_>>();
            rows.sort_unstable();
            rows
        };
        for id in sorted_ids {
            if state.computed_geometry.remove(id).is_some() {
                state.errors.push(DependencyError {
                    code: None,
                    element_id: id.clone(),
                    generated_template_element_id: None,
                    element_name: state
                        .elements_by_id
                        .get(id)
                        .and_then(|index| state.elements.get(*index))
                        .map(element_name)
                        .unwrap_or_else(|| id.clone()),
                    missing_dependency_id: id.clone(),
                    missing_dependency_name: None,
                    message: "参照先の計算専用Moduleが評価できません。".to_owned(),
                });
            }
            state.pre_mutation_geometry.remove(id);
            state.base_transformation_geometry.remove(id);
            state.mirror_copy_previews.remove(id);
        }
        state.computed_geometry_order.retain(|id| !ids.contains(id));
        state
            .mirror_copy_preview_order
            .retain(|id| !ids.contains(id));
        state.transformation_stage_geometry.retain(|key, _| {
            !withdrawn_endpoints.contains(&format!("geometry-stage:{key}"))
                && !key
                    .split_once('\0')
                    .is_some_and(|(id, _)| withdrawn_endpoints.contains(&format!("element:{id}")))
        });
        state.computed_geometry_values.retain(|occurrence, _| {
            !withdrawn_endpoints.contains(
                &conditional_dependency_runtime::geometry_value_endpoint_id(occurrence),
            )
        });
        state.explicit_none_geometry_values.retain(|occurrence| {
            !withdrawn_endpoints.contains(
                &conditional_dependency_runtime::geometry_value_endpoint_id(occurrence),
            )
        });
        state.geometry_mutation_executions.retain(|execution| {
            !ids.contains(&execution.mutation_element_id)
                && !execution
                    .target_element_ids
                    .iter()
                    .any(|id| ids.contains(id))
        });
        failed_element_ids.extend(ids);
    }
    let unavailable_module_instance_ids = instance_snapshots
        .iter()
        .filter(|snapshot| {
            failed_instance_ids.contains(&snapshot.instance_id)
                || condition_inactive_ids.contains(&snapshot.instance_id)
                || !module_instance_ids_within_evaluation_limit.contains(&snapshot.instance_id)
        })
        .map(|snapshot| snapshot.instance_id.clone())
        .collect::<HashSet<_>>();
    for snapshot in &instance_snapshots {
        if unavailable_module_instance_ids.contains(&snapshot.instance_id) {
            discard_module_instance_geometry(
                &mut state,
                snapshot,
                if module_instance_ids_within_evaluation_limit.contains(&snapshot.instance_id) {
                    extract_failure_isolation
                } else {
                    None
                },
            );
        }
    }
    let unavailable_local_module_binding_prefixes = instance_snapshots
        .iter()
        .filter(|snapshot| unavailable_module_instance_ids.contains(&snapshot.instance_id))
        .map(|snapshot| local_module_binding_prefix(&snapshot.instance_path))
        .collect::<Vec<_>>();
    let mut unavailable_module_binding_ids = conditional_dependency_graph
        .as_ref()
        .map(|graph| {
            graph.binding_ids_depending_on_module_bindings(
                &unavailable_local_module_binding_prefixes,
                &conditional_branch_selections,
            )
        })
        .unwrap_or_default();
    unavailable_module_binding_ids.extend(
        withdrawn_endpoints
            .iter()
            .filter_map(|key| key.strip_prefix("binding:").map(str::to_owned)),
    );
    if let Some(program) = scalar_program.as_ref() {
        for local_binding_prefix in &unavailable_local_module_binding_prefixes {
            unavailable_module_binding_ids.extend(
                program
                    .statements
                    .iter()
                    .map(|statement| &statement.binding_id)
                    .filter(|binding_id| binding_id.starts_with(local_binding_prefix))
                    .cloned(),
            );
        }
    }
    let mut found_binding = 0usize;
    let mut found_version = 0usize;
    let mut inspection_result = None;
    let mut corroborating_value = None;
    if let Some(bindings) = computed_scalar_bindings.as_mut() {
        bindings.retain(|entry| {
            let Some(binding_id) = entry.get("bindingId").and_then(Value::as_str) else {
                return true;
            };
            let unavailable = unavailable_module_binding_ids.contains(binding_id)
                || entry
                    .get("versionId")
                    .and_then(Value::as_str)
                    .is_some_and(|id| withdrawn_endpoints.contains(&format!("version:{id}")))
                || unavailable_local_module_binding_prefixes
                    .iter()
                    .any(|prefix| binding_id.starts_with(prefix));
            let retain = !unavailable
                || entry.pointer("/evaluation/status").and_then(Value::as_str) != Some("ok");
            if let Some(selector) = inspection_selector
                .as_ref()
                .filter(|selector| selector.binding_id == binding_id)
            {
                found_binding += 1;
                if retain && !unavailable && found_binding == 1 {
                    match selector.mode {
                        InspectionMode::Ordinary => {
                            inspection_result =
                                scalar_binding_resolver.as_ref().and_then(|resolver| {
                                    resolver.inspected_owner(entry.get("evaluation")?)
                                });
                        }
                        InspectionMode::Ordered => {
                            // Store only the bounded primitive from the already published slot.
                            if entry.pointer("/evaluation/status").and_then(Value::as_str)
                                == Some("ok")
                            {
                                corroborating_value = entry
                                    .pointer("/evaluation/value")
                                    .and_then(bounded_published_value);
                            }
                        }
                    }
                }
            }
            retain
        });
    }
    if let Some(versions) = computed_scalar_binding_versions.as_mut() {
        versions.retain(|entry| {
            let Some(binding_id) = entry.get("bindingId").and_then(Value::as_str) else {
                return true;
            };
            let unavailable = unavailable_module_binding_ids.contains(binding_id)
                || state
                    .actual_reads
                    .withdrawn_local(binding_id, &withdrawn_endpoints)
                || entry
                    .get("versionId")
                    .and_then(Value::as_str)
                    .is_some_and(|id| withdrawn_endpoints.contains(&format!("version:{id}")))
                || unavailable_local_module_binding_prefixes
                    .iter()
                    .any(|prefix| binding_id.starts_with(prefix));
            let retain = !unavailable
                || entry.pointer("/evaluation/status").and_then(Value::as_str) != Some("ok");
            if let Some(selector) = inspection_selector.as_ref().filter(|selector| {
                selector.mode == InspectionMode::Ordered
                    && selector.version_id.as_deref()
                        == entry.get("versionId").and_then(Value::as_str)
            }) {
                found_version += 1;
                if retain
                    && !unavailable
                    && found_version == 1
                    && binding_id == selector.binding_id
                    && selector.statement_id.as_deref()
                        == entry.get("statementId").and_then(Value::as_str)
                    && entry.get("status").and_then(Value::as_str) == Some("executed")
                    && (found_binding == 0
                        || corroborating_value
                            .as_ref()
                            .is_some_and(|value| Some(value) == entry.pointer("/evaluation/value")))
                {
                    inspection_result = scalar_mutation_resolver
                        .as_ref()
                        .and_then(|resolver| resolver.inspected_owner(entry.get("evaluation")?));
                }
            }
            retain
        });
    }

    let mut inspection_result = if let Some(selector) = text_raw_selector.as_ref() {
        inspected_raw_text
            .filter(|(geometry, _, _)| {
                text_raw_attempts == 1
                    && state.computed_geometry.get(&selector.element_id) == Some(geometry)
            })
            .and_then(|(_, root, observation)| selector.result(root, &observation))
            .or_else(|| selector.unavailable())
    } else if let Some(selector) = drawable_property_selector.as_ref() {
        inspected_property
            .filter(|_| property_attempts == 1)
            .and_then(|(value, frame)| selector.result(&value, frame.as_ref()))
            .or_else(|| selector.unavailable())
    } else if let Some(selector) = drawable_inspection_selector.as_ref() {
        if selector.is_legacy() {
            inspected_legacy_coordinate
                .filter(|_| {
                    coordinate_attempts == 1
                        && state
                            .computed_geometry
                            .get(&selector.element_id)
                            .is_some_and(|point| {
                                state.base_transformation_geometry.get(&selector.element_id)
                                    == Some(point)
                            })
                })
                .and_then(|(root, span, value)| selector.legacy_result(root, span, value))
                .or_else(|| selector.unavailable())
        } else if coordinate_attempts == 1 && selector.is_literal() {
            inspected_literal_coordinate
                .and_then(|value| selector.literal_result(value))
                .or_else(|| selector.unavailable())
        } else if coordinate_attempts == 1 {
            inspected_coordinate
                .and_then(|(frame, value)| frame.drawable_numeric_result(selector, value))
                .or_else(|| selector.unavailable())
        } else {
            selector.unavailable()
        }
    } else {
        inspection_selector.as_ref().and_then(|selector| {
            if found_binding > 1
                || found_version > 1
                || !selector.graph_line_terminals_are_proven(|id| {
                    completed_instance_ids.contains(id)
                        && !unavailable_module_instance_ids.contains(id)
                        && state.instance_base_geometry.contains_key(id)
                        && effective_enabled_ids.contains(id)
                        && !condition_inactive_ids.contains(id)
                })
            {
                selector.unavailable()
            } else {
                inspection_result.or_else(|| selector.unavailable())
            }
        })
    };

    if !ordered_visibility_values.is_empty() || !ordered_enabled_by_element_id.is_empty() {
        let mut visible_elements = original_elements.clone();
        for element in &mut visible_elements {
            let Some(id) = element_id(element) else {
                continue;
            };
            let Some(object) = element.as_object_mut() else {
                continue;
            };
            if ordered_enabled_by_element_id.contains_key(&id) {
                object.insert(
                    "enabled".to_owned(),
                    Value::Bool(ordered_enabled_values.get(&id).copied().unwrap_or(false)),
                );
            }
            if let Some(visible) = ordered_visibility_values.get(&id) {
                object.insert("visible".to_owned(), Value::Bool(*visible));
            }
        }
        let drawing_runtime = effective_drawing_modifier_runtime_by_element_id(
            &visible_elements,
            Some(&state.drawing_modifiers),
        );
        let activities = effective_activity_by_runtime(&drawing_runtime);
        source_effective_drawing_modifier_resolutions =
            effective_drawing_modifier_resolution_by_runtime(&drawing_runtime);
        let mut final_visible = effective_element_ids(&visible_elements, &activities, true)
            .into_iter()
            .filter(|id| evaluated_ids.contains(id))
            .collect::<Vec<_>>();
        // The loop executors recorded actual reached identities. A nested
        // loop precedes its generated children.
        let mut visible_ids = final_visible.iter().cloned().collect::<HashSet<_>>();
        for admission in generated_visibility_admissions.into_iter().flatten() {
            if visible_ids.contains(&admission.loop_id)
                && visible_ids.contains(&admission.template_id)
                && effective_enabled_ids.contains(&admission.id)
                && !condition_inactive_ids.contains(&admission.id)
                && visible_ids.insert(admission.id.clone())
            {
                final_visible.push(admission.id);
            }
        }
        effective_visible_element_ids = final_visible;
    }

    // Publish the same compiler-owned paint cells read by the scalar runtime.
    if state
        .effective_style
        .values()
        .any(|style| !style.paint_reads.is_empty())
    {
        let resolver = scalar_mutation_resolver
            .as_ref()
            .map(|resolver| resolver as &dyn ScalarDocumentBindingResolver)
            .or_else(|| {
                scalar_binding_resolver
                    .as_ref()
                    .map(|resolver| resolver as &dyn ScalarDocumentBindingResolver)
            })
            .unwrap_or(&empty_geometry_value_resolver);
        let generated = state.for_group_generated_rows.iter().filter_map(|row| {
            let template_index = state.elements_by_id.get(&row.template_element_id)?;
            let template = state.elements.get(*template_index)?;
            Some((
                row.generated_element_id.clone(),
                Some(row.template_element_id.clone()),
                template.clone(),
            ))
        });
        let originals = original_elements
            .iter()
            .filter_map(|element| Some((element_id(element)?, None, element.clone())));
        let targets = originals.chain(generated).collect::<Vec<_>>();
        for (id, template_id, mut element) in targets {
            let owner = template_id.as_deref().unwrap_or(&id);
            let Some(style) = state.effective_style.get(owner) else {
                continue;
            };
            if (!state.computed_geometry.contains_key(&id)
                && !state.mirror_copy_previews.contains_key(&id))
                || style.paint_reads.is_empty()
            {
                continue;
            }
            if let Some(template_id) = &template_id {
                if let Some(resolution) = source_effective_drawing_modifier_resolutions
                    .get(template_id)
                    .cloned()
                {
                    source_effective_drawing_modifier_resolutions.insert(id.clone(), resolution);
                }
                if let Some(stroke) = source_effective_drawing_modifier_strokes
                    .get(template_id)
                    .cloned()
                {
                    source_effective_drawing_modifier_strokes.insert(id.clone(), stroke);
                }
                element["id"] = Value::String(id.clone());
            }
            for slot in ["color", "fill"] {
                if !style.paint_reads.contains_key(slot) {
                    continue;
                }
                let result =
                    scalar_expression_runtime::resolve_effective_style_paint_for_presentation(
                        &state,
                        resolver,
                        &id,
                        slot,
                        &mut HashSet::new(),
                    );
                if let Some((paint, _, winner)) = result {
                    if let Some(resolution) =
                        source_effective_drawing_modifier_resolutions.get_mut(&id)
                    {
                        resolution[slot]["value"] = paint.clone();
                        resolution[slot]["winner"] = winner;
                    }
                    if slot == "color" {
                        if let Some(stroke) = source_effective_drawing_modifier_strokes.get_mut(&id)
                        {
                            stroke["color"] = paint;
                        }
                    }
                } else {
                    let name = element_display_name(&element);
                    let message = match style.paint_reads.get(slot).map(|cell| cell.read.as_ref()) {
                        Some(scalars::TypedScalarExpression::Reference { name: binding, .. }) => format!(
                            "{name} の Style {slot}「{binding}」を評価できません。#RRGGBB または none が必要です。"
                        ),
                        _ => format!("{name} の実効Style {slot} を評価できません。"),
                    };
                    state.errors.push(geometry_error(&element, message));
                }
            }
        }
    }

    let mut effective_drawing_modifier_strokes = original_elements
        .iter()
        .filter_map(|element| {
            let id = element_id(element)?;
            let stroke = source_effective_drawing_modifier_strokes.get(&id)?.clone();
            Some(EffectiveDrawingModifierStroke {
                element_id: id,
                stroke,
            })
        })
        .collect::<Vec<_>>();
    let mut effective_drawing_modifier_resolutions = original_elements
        .iter()
        .filter_map(|element| {
            let id = element_id(element)?;
            let resolution = source_effective_drawing_modifier_resolutions
                .get(&id)?
                .clone();
            Some(serde_json::json!({
                "elementId": id,
                "resolution": resolution,
            }))
        })
        .collect::<Vec<_>>();
    // Generated ids are runtime identities. Their modifier semantics belong
    // to the source template, so use the structured evaluator relationship
    // instead of inferring a template from the generated id string.
    for row in &state.for_group_generated_rows {
        if let Some(stroke) = source_effective_drawing_modifier_strokes
            .get(&row.generated_element_id)
            .or_else(|| source_effective_drawing_modifier_strokes.get(&row.template_element_id))
            .cloned()
        {
            effective_drawing_modifier_strokes.push(EffectiveDrawingModifierStroke {
                element_id: row.generated_element_id.clone(),
                stroke,
            });
        }
        if let Some(resolution) = source_effective_drawing_modifier_resolutions
            .get(&row.generated_element_id)
            .or_else(|| source_effective_drawing_modifier_resolutions.get(&row.template_element_id))
            .cloned()
        {
            effective_drawing_modifier_resolutions.push(serde_json::json!({
                "elementId": row.generated_element_id,
                "resolution": resolution,
            }));
        }
    }

    // Self-intersection suppresses only fill presentation. Keep the geometry
    // and stroke intact, while using the evaluator's existing warning channel
    // so host adapters can surface the contract-required warning later.
    let generated_source_by_id = state
        .for_group_generated_rows
        .iter()
        .map(|row| {
            (
                row.generated_element_id.clone(),
                row.template_element_id.clone(),
            )
        })
        .collect::<HashMap<_, _>>();
    let fill_warnings = state
        .computed_geometry_order
        .iter()
        .filter_map(|id| {
            let geometry = state.computed_geometry.get(id)?;
            let source_id = generated_source_by_id.get(id).unwrap_or(id);
            let resolution = source_effective_drawing_modifier_resolutions.get(source_id)?;
            let active_fill = resolution
                .get("fill")
                .and_then(|property| property.get("value"))
                .and_then(Value::as_object)
                .and_then(|fill| fill.get("kind"))
                .and_then(Value::as_str)
                .is_some_and(|kind| kind != "none");
            if !active_fill || !is_self_intersecting_closed_path(geometry) {
                return None;
            }
            Some(EvaluationWarning {
                element_id: id.clone(),
                element_name: geometry
                    .get("name")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_owned(),
                message: format!(
                    "{} の塗りつぶしは自己交差する閉じたパスでは表示されません。",
                    geometry
                        .get("name")
                        .and_then(Value::as_str)
                        .unwrap_or_default()
                ),
            })
        })
        .collect::<Vec<_>>();
    state.warnings.extend(fill_warnings);

    for id in &state.mirror_copy_preview_order {
        let declaration_id = generated_source_by_id.get(id).unwrap_or(id);
        let (Some(declaration), Some(owner), Some(groups)) = (
            state
                .elements_by_id
                .get(declaration_id)
                .and_then(|&index| state.elements.get(index)),
            source_effective_drawing_modifier_resolutions
                .get(id)
                .or_else(|| source_effective_drawing_modifier_resolutions.get(declaration_id)),
            state
                .mirror_copy_previews
                .get_mut(id)
                .and_then(|preview| preview.get_mut("groups").and_then(Value::as_array_mut)),
        ) else {
            state.mirror_copy_previews.remove(id);
            continue;
        };
        let mut suppresses_fill = false;
        let all_resolved = groups.iter_mut().all(|group| {
            let source = match group.get("sourceElementId").and_then(Value::as_str) {
                Some(source_id) => source_effective_drawing_modifier_resolutions
                    .get(source_id)
                    .or_else(|| {
                        let template_id = generated_source_by_id.get(source_id)?;
                        source_effective_drawing_modifier_resolutions.get(template_id)
                    }),
                None => Some(owner),
            };
            let resolved = source.and_then(|source| {
                line_copy_move_evaluator::resolve_mirror_copy_group_paint(
                    group,
                    source,
                    owner,
                    declaration_id,
                )
            });
            suppresses_fill |= resolved == Some(true);
            resolved.is_some()
        });
        let name = element_display_name(declaration);
        if !all_resolved {
            state.mirror_copy_previews.remove(id);
            state.errors.push(geometry_error(
                declaration,
                format!("{name} の鏡映元のスタイルを解決できません。"),
            ));
        } else if suppresses_fill {
            state.warnings.push(EvaluationWarning {
                element_id: id.clone(),
                element_name: name.clone(),
                message: format!("{name} の塗りつぶしは自己交差する閉じたパスでは表示されません。"),
            });
        }
    }

    let computed_geometry = if let Some(request) = transformation_inspection {
        // Receipt the exact existing output stream, rather than treating a
        // kernel map entry that's absent from publication order as a result.
        let mut unconfirmed: HashSet<&str> = request
            .selector
            .targets
            .iter()
            .map(|target| target.owner_id.as_str())
            .collect();
        let geometry = state
            .computed_geometry_order
            .iter()
            .filter_map(|id| {
                let geometry = state.computed_geometry.get(id)?;
                if offset_paths::is_line_like_geometry(Some(geometry)) {
                    unconfirmed.remove(id.as_str());
                }
                Some(geometry.clone())
            })
            .collect();
        let all_targets_published = unconfirmed.is_empty();
        inspection_result = request.result(&state, all_targets_published);
        geometry
    } else {
        state
            .computed_geometry_order
            .iter()
            .filter_map(|id| state.computed_geometry.get(id).cloned())
            .collect()
    };

    let mut transformation_stage_geometry = state
        .transformation_stage_geometry
        .iter()
        .map(|(key, geometry)| json!({ "key": key, "geometry": geometry }))
        .collect::<Vec<_>>();
    transformation_stage_geometry.sort_by(|left, right| {
        left.get("key")
            .and_then(Value::as_str)
            .cmp(&right.get("key").and_then(Value::as_str))
    });
    let geometry_value_program_order = geometry_value_program
        .iter()
        .enumerate()
        .map(|(index, entry)| (entry.occurrence.clone(), index))
        .collect::<HashMap<GeometryValueOccurrence, usize>>();
    state
        .retired_geometry_value_errors
        .append(&mut state.geometry_value_errors);
    state.geometry_value_errors = std::mem::take(&mut state.retired_geometry_value_errors);
    state.geometry_value_errors.sort_by_key(|error| {
        geometry_value_program_order
            .get(&error.occurrence)
            .copied()
            .unwrap_or(usize::MAX)
    });

    let computed_geometry_values = serialize_computed_geometry_values(
        geometry_value_program.iter().map(|entry| &entry.occurrence),
        &state.computed_geometry_values,
    );

    let generated_occurrence_input_inspection_result = state
        .generated_occurrence_input_inspection
        .as_ref()
        .filter(|request| !paired_generated_input || request.complete_root_producer(&state))
        .map(|request| {
            let resolver = scalar_mutation_resolver
                .as_ref()
                .map(|resolver| resolver as &dyn ScalarDocumentBindingResolver)
                .or_else(|| {
                    scalar_binding_resolver
                        .as_ref()
                        .map(|resolver| resolver as &dyn ScalarDocumentBindingResolver)
                })
                .unwrap_or(&empty_geometry_value_resolver);
            request.result(
                &state,
                computed_scalar_binding_versions.as_deref(),
                resolver,
            )
        });
    let generated_legacy_range_inspection_result = state
        .local_loop_inspection
        .as_ref()
        .and_then(|request| request.generated_legacy_result(&state));

    // Preserve the capture budget even if final instance completion
    // invalidates rows collected earlier in the same request.
    let publish_loop = |result: &mut Value| {
        let Some(id) = result["selector"]["moduleInstanceId"].as_str() else {
            return false;
        };
        if !module_demand_execution
            .as_ref()
            .is_some_and(|demand| demand.is_sparse_instance(id))
        {
            return false;
        }
        let unavailable = unavailable_module_instance_ids.contains(id);
        let failed = state
            .for_group_generated_rows
            .iter()
            .filter(|row| {
                row.template_element_id == id
                    && withdrawn_endpoints
                        .contains(&format!("element:{}", row.generated_element_id))
            })
            .collect::<Vec<_>>();
        if !unavailable && failed.is_empty() {
            return false;
        }
        result["failed"] = json!(true);
        if let Some(rows) = result["rows"].as_array_mut() {
            rows.retain(|row| {
                !unavailable
                    && !failed.iter().any(|call| {
                        call.occurrence_path
                            .iter()
                            .enumerate()
                            .all(|(index, step)| {
                                row["path"][index]["ordinal"] == step.iteration_index
                            })
                    })
            });
        }
        true
    };
    let mut local_loop_inspection_result = state
        .local_loop_inspection
        .take()
        .and_then(local_loop_inspection::LocalLoopInspection::result);
    if let Some(result) = &mut local_loop_inspection_result {
        publish_loop(result);
    }
    let mut generated_occurrence_input_inspection_result =
        generated_occurrence_input_inspection_result;
    if paired_generated_input {
        let bounded = local_loop_inspection_result
            .as_ref()
            .and_then(|terminal| {
                let used = local_loop_inspection::bounded_json_bytes(terminal, 1_048_576)?;
                local_loop_inspection::bounded_json_bytes(
                    generated_occurrence_input_inspection_result.as_ref()?,
                    1_048_576usize.checked_sub(used)?,
                )
            })
            .is_some();
        if !bounded {
            local_loop_inspection_result = None;
            generated_occurrence_input_inspection_result = None;
        }
    }
    let mut module_loop_inspection_batch_result = module_loop_inspection_batch
        .and_then(local_loop_inspection::ModuleLoopInspectionBatch::result);
    if let Some(batch) = &mut module_loop_inspection_batch_result {
        let mut generated_site = 0;
        let mut group = batch.get_mut("siblingGroup").map(Value::take);
        if let Some(results) = batch["results"].as_array_mut() {
            for child in results.iter_mut() {
                let site = if child["selector"].get("ancestor").is_some() {
                    generated_site += 1;
                    generated_site
                } else {
                    0
                };
                if !publish_loop(child) {
                    continue;
                }
                let (Some(proof), Some(rows)) = (group.as_mut(), child["rows"].as_array()) else {
                    continue;
                };
                proof["terminals"][site]["retained"] = json!(rows.len());
                if site == 0 {
                    continue;
                }
                // Only retained counts change. Attempts and node charges
                // include the rows that were withdrawn at publication.
                if let Some(counts) = proof["perOuter"].as_array_mut() {
                    let mut retained = vec![0usize; counts.len()];
                    for row in rows {
                        if let Some(count) = row["path"][0]["ordinal"]
                            .as_u64()
                            .and_then(|i| retained.get_mut(i as usize))
                        {
                            *count += 1;
                        }
                    }
                    for (outer, count) in counts.iter_mut().zip(retained) {
                        outer[site * 2 - 1] = json!(count);
                    }
                }
            }
            batch["failed"] = json!(results.iter().any(|child| child["failed"] == true));
        }
        if let Some(group) = group {
            batch["siblingGroup"] = group;
        }
    }

    if let (Some(journal), Some(demand)) = (
        state.schedule_journal.as_mut(),
        module_demand_execution.as_ref(),
    ) {
        journal.demand_facts(None, None, &conditional_branch_selections);
        demand.journal_frame_selections(journal);
    }

    let mut dependency_activation_selections = conditional_branch_selections
        .into_iter()
        .filter(|(id, _)| !id.starts_with("module-index:"))
        .collect::<Vec<_>>();
    dependency_activation_selections.sort_by(|left, right| left.0.cmp(&right.0));

    let calculation_only_element_ids = module_demand_execution
        .as_ref()
        .map(|demand| demand.calculation_only_element_ids(&state.for_group_generated_rows));
    if let Some(ids) = &calculation_only_element_ids {
        effective_visible_element_ids.retain(|id| !ids.contains(id));
    }
    let mut consumed_geometry_inputs = state
        .consumed_geometry_inputs
        .into_iter()
        .filter(|(id, _)| state.computed_geometry.contains_key(id))
        .map(|(_, receipt)| receipt)
        .collect::<Vec<_>>();
    consumed_geometry_inputs.sort_by(|left, right| left.element_id.cmp(&right.element_id));
    EvaluationPayload {
        consumed_geometry_inputs,
        schedule_receipt:state.schedule_journal.take().map(schedule_journal::ScheduleJournal::finish),
        computed_geometry,
        mirror_copy_previews: state
            .mirror_copy_preview_order
            .iter()
            .filter_map(|id| {
                state
                    .mirror_copy_previews
                    .get(id)
                    .map(|preview| serde_json::json!({ "elementId": id, "preview": preview }))
            })
            .collect(),
        transformation_stage_geometry,
        computed_geometry_values,
        pre_mutation_geometry: state
            .computed_geometry_order
            .iter()
            .filter_map(|id| state.pre_mutation_geometry.get(id).cloned())
            .collect(),
        geometry_mutation_executions: state.geometry_mutation_executions,
        instance_base_geometry: instance_snapshots
            .iter()
            .filter_map(|snapshot| {
                state.instance_base_geometry.get(&snapshot.instance_id).map(|geometry| {
                    serde_json::json!({ "instanceId": snapshot.instance_id, "geometry": geometry })
                })
            })
            .collect(),
        errors: state.errors,
        geometry_value_errors: state.geometry_value_errors,
        warnings: state.warnings,
        evaluated_element_ids: evaluated_elements.iter().filter_map(element_id).collect(),
        evaluation_limit_index,
        effective_visible_element_ids: effective_visible_element_ids.into_iter().collect(),
        calculation_only_element_ids:calculation_only_element_ids.map(|ids|{let mut rows=ids.into_iter().collect::<Vec<_>>();rows.sort();rows}),
        effective_enabled_element_ids: effective_enabled_order,
        effective_drawing_modifier_strokes,
        effective_drawing_modifier_resolutions,
        condition_inactive_element_ids: state
            .elements
            .iter()
            .filter_map(element_id)
            .filter(|id| condition_inactive_ids.contains(id))
            .collect(),
        condition_evaluation_traces: state.condition_evaluation_traces.into_publication(),
        dependency_activation_selections: dependency_activation_selections.into_iter().map(|(controller_id, branch)|
            serde_json::json!({"controllerId":controller_id,"branch":branch})).collect(),
        for_group_generated_rows: state.for_group_generated_rows,
        module_parameter_occurrences,
        computed_scalar_bindings,
        computed_scalar_binding_versions,
        inspection_result,
        generated_legacy_range_inspection_result,
        generated_occurrence_input_inspection_result,
        module_loop_inspection_batch_result,
        local_loop_inspection_result,
    }
}

fn serialize_computed_geometry_values<'a>(
    static_occurrences: impl IntoIterator<Item = &'a GeometryValueOccurrence>,
    computed_values: &HashMap<GeometryValueOccurrence, Value>,
) -> Vec<Value> {
    let mut seen = HashSet::with_capacity(computed_values.len());
    let mut serialized = Vec::with_capacity(computed_values.len());

    for occurrence in static_occurrences {
        if !seen.insert(occurrence.clone()) {
            continue;
        }
        if let Some(value) = computed_values.get(occurrence) {
            serialized.push(json!({ "occurrence": occurrence, "value": value }));
        }
    }

    // The state map also backs identity-bearing geometry carry inputs. Those
    // remain runtime dependencies; only runtime-generated mapped occurrences
    // belong in the immutable geometry-value payload channel.
    let mut runtime_only = computed_values
        .iter()
        .filter(|(occurrence, _)| {
            !seen.contains(*occurrence)
                && (occurrence.mapped_member_index.is_some()
                    || occurrence.runtime_generation.is_some())
        })
        .collect::<Vec<_>>();
    runtime_only.sort_by(|(left, _), (right, _)| {
        left.source_statement_id
            .cmp(&right.source_statement_id)
            .then_with(|| left.instance_path.cmp(&right.instance_path))
            .then_with(|| left.mapped_member_index.cmp(&right.mapped_member_index))
            .then_with(|| left.runtime_generation.cmp(&right.runtime_generation))
    });
    serialized.extend(
        runtime_only
            .into_iter()
            .map(|(occurrence, value)| json!({ "occurrence": occurrence, "value": value })),
    );
    serialized
}

#[cfg(test)]
mod scoped_string_iteration_property_tests {
    use super::*;

    fn fixture() -> EvaluationInput {
        serde_json::from_value(json!({
            "elements": [
                {"id":"loop", "type":"forGroup", "iterationSourceValueId":"words",
                    "iterationElementValueType":{"kind":"string"}, "iterationElementType":{"kind":"string"}},
                {"id":"peer", "type":"forGroup", "iterationSourceValueId":"words",
                    "iterationElementValueType":{"kind":"string"}, "iterationElementType":{"kind":"string"}},
                {"id":"range", "type":"forGroup", "min":0, "max":1, "step":1},
                {"id":"group", "type":"group", "parentGroupId":"loop"},
                {"id":"label", "type":"text", "parentGroupId":"group"},
                {"id":"valid", "type":"text", "parentGroupId":"group"},
                {"id":"sibling", "type":"text", "parentGroupId":"peer"},
                {"id":"number", "type":"text", "parentGroupId":"range"},
                {"id":"outside", "type":"text"}
            ],
            "scalarProgram":{"statements":[], "collectionValues":[
                {"valueId":"words", "kind":"literal", "members":[
                    {"kind":"literal","type":{"kind":"string"},"value":{"kind":"string","value":"alpha"}}
                ]}
            ]}
        })).expect("production input shape")
    }

    fn binding(element: &str, owner: &str, expected: &str) -> Value {
        json!({"elementId": element, "parameterKey":"text",
            "bindingId": format!("binding:iteration:{owner}"), "expectedType":{"kind":expected}})
    }

    #[test]
    fn decoded_string_branch_and_numeric_to_string_map_retain_admission() {
        let mut input = fixture();
        let payload = json!([binding("label", "loop", "string")]);
        input.property_bindings = Some(payload.clone());
        input.text_property_bindings = Some(payload);
        let program = validate_scalar_program_payload(&json!({
            "statements":[], "collectionValues":[
                {"valueId":"numbers","kind":"literal","members":[
                    {"kind":"literal","type":{"kind":"number"},"value":{"kind":"number","value":9}}
                ]},
                {"valueId":"mapped","kind":"map","sourceValueId":"numbers","sourceElementType":{"kind":"number"},
                 "resultElementType":{"kind":"string"},"binderId":"local","sourceOrder":0,
                 "body":{"kind":"stringLiteral","type":{"kind":"string"},"value":"mapped","span":{"start":0,"end":1}}},
                {"valueId":"empty","kind":"literal","members":[]},
                {"valueId":"words","kind":"if","sourceOrder":0,
                 "condition":{"kind":"booleanLiteral","type":{"kind":"boolean"},"value":false,"span":{"start":0,"end":1}},
                 "thenValueId":"empty","elseValueId":"mapped"}
            ]
        })).expect("typed string result branches");
        assert!(decode_property_bindings(&input, Some(&program), None).is_ok());
        assert!(decode_text_property_bindings(&input, Some(&program), None).is_ok());
    }

    #[test]
    fn decoded_map_source_dependencies_are_proven_by_both_property_decoders() {
        let mut input = fixture();
        let payload = json!([binding("label", "loop", "string")]);
        input.property_bindings = Some(payload.clone());
        input.text_property_bindings = Some(payload);
        let body = json!({"kind":"stringLiteral","type":{"kind":"string"},"value":"mapped",
            "span":{"start":0,"end":1}});
        let field = json!({"recordStatementId":"Result","fieldIndex":0,"type":{"kind":"string"}});
        let mut false_admissions = Vec::new();
        for record in [false, true] {
            for case in [
                "missing",
                "cycle",
                "mismatch",
                "wrong field",
                "valid",
                "empty",
            ] {
                if !record && case == "wrong field" {
                    continue;
                }
                let mut collections = if record {
                    vec![
                        json!({"valueId":"words","kind":"recordField","sourceValueId":"mapped",
                               "field":field,"sourceOrder":0}),
                        json!({"valueId":"mapped","kind":"recordMap","sourceValueId":"source",
                               "sourceTypeIdentity":"Input","resultTypeIdentity":"Result",
                               "binderId":"local","binderFields":[{"recordStatementId":"Input","fieldIndex":0,
                                  "type":{"kind":"number"},"bindingId":"input-field"}],
                               "fields":[{"recordStatementId":"Result","fieldIndex":0,
                                   "type":{"kind":"string"},"body":body}],"sourceOrder":0}),
                    ]
                } else {
                    vec![
                        json!({"valueId":"words","kind":"alias","targetValueId":"mapped"}),
                        json!({"valueId":"mapped","kind":"map","sourceValueId":"source",
                               "sourceElementType":{"kind":"number"},"resultElementType":{"kind":"string"},
                               "binderId":"local","body":body,"sourceOrder":0}),
                    ]
                };
                match case {
                    "missing" => {}
                    "cycle" => collections.push(json!({"valueId":"source","kind":"alias",
                        "targetValueId":"mapped"})),
                    "mismatch" if record => collections
                        .push(json!({"valueId":"source","kind":"literal",
                        "members":[{"kind":"record","typeIdentity":"Other","fields":[]}]})),
                    "mismatch" => collections.push(json!({"valueId":"source","kind":"literal",
                        "members":[{"kind":"literal","type":{"kind":"string"},
                            "value":{"kind":"string","value":"other"}}]})),
                    "wrong field" | "valid" if record => {
                        collections.push(json!({"valueId":"source","kind":"literal",
                        "members":[{"kind":"record","typeIdentity":"Input","fields":[
                            {"recordStatementId":"Input","fieldIndex":0,"bindingId":"input-value",
                             "type":{"kind":if case == "valid" {"number"} else {"string"}}}]}]}))
                    }
                    "valid" => collections.push(json!({"valueId":"source","kind":"literal",
                        "members":[{"kind":"literal","type":{"kind":"number"},
                            "value":{"kind":"number","value":7}}]})),
                    "empty" => {
                        collections.push(json!({"valueId":"source","kind":"literal","members":[]}))
                    }
                    _ => unreachable!(),
                }
                let program = validate_scalar_program_payload(&json!({
                    "statements":[], "collectionValues":collections
                }))
                .expect("each producer fixture must decode");
                for (decoder, result) in [
                    (
                        "generic",
                        decode_property_bindings(&input, Some(&program), None),
                    ),
                    (
                        "text",
                        decode_text_property_bindings(&input, Some(&program), None),
                    ),
                ] {
                    let route = if record {
                        "record projection"
                    } else {
                        "scalar map"
                    };
                    if matches!(case, "valid" | "empty") {
                        let entries = result.expect(route).unwrap();
                        assert_eq!(
                            entries[0].binding_id.as_deref(),
                            Some("binding:iteration:loop")
                        );
                    } else if let Err(error) = result {
                        assert!(
                            error.code.ends_with("invalid-binding-id"),
                            "{route} {case} {decoder}"
                        );
                    } else {
                        false_admissions.push((route, case, decoder));
                    }
                }
            }
        }
        assert!(
            false_admissions.is_empty(),
            "unexpected decoder admissions: {false_admissions:?}"
        );
    }

    #[test]
    fn ordered_string_admission_uses_decoded_collection_producer_types() {
        let mut input = fixture();
        let payload = json!([binding("label", "loop", "string")]);
        input.property_bindings = Some(payload.clone());
        input.text_property_bindings = Some(payload);
        let source_orders: Vec<_> = input
            .elements
            .iter()
            .enumerate()
            .map(|(source_order, element)| {
                json!({
                    "elementId": element["id"],
                    "sourceOrder": source_order
                })
            })
            .collect();
        let empty = json!({"valueId":"words","kind":"literal","members":[]});
        let literal = json!({"valueId":"source","kind":"literal","members":[
            {"kind":"literal","type":{"kind":"string"},"value":{"kind":"string","value":"word"}}
        ]});
        let numeric = json!({"valueId":"source","kind":"literal","members":[
            {"kind":"literal","type":{"kind":"number"},"value":{"kind":"number","value":7}}
        ]});
        let alias = json!({"valueId":"words","kind":"alias","targetValueId":"source"});
        let cycle = json!({"valueId":"source","kind":"alias","targetValueId":"words"});
        let mapped = json!({"valueId":"words","kind":"map","sourceValueId":"source",
            "sourceElementType":{"kind":"number"},"resultElementType":{"kind":"string"},
            "binderId":"local","sourceOrder":0,"body":{"kind":"stringLiteral","type":{"kind":"string"},
                "value":"mapped","span":{"start":0,"end":1}}});
        for (label, collections, expected) in [
            ("empty", vec![empty], true),
            (
                "alias with String source",
                vec![alias.clone(), literal.clone()],
                true,
            ),
            (
                "alias with Number source",
                vec![alias.clone(), numeric.clone()],
                false,
            ),
            ("absent source", vec![alias.clone()], false),
            ("cyclic source", vec![alias, cycle], false),
            (
                "typed numeric-to-string producer",
                vec![mapped.clone(), numeric],
                true,
            ),
            ("map source type disagreement", vec![mapped, literal], false),
        ] {
            let versions = scalars::validate_binding_versions_payload(
                &json!({"versions":[],"elementSourceOrders":source_orders,"collectionValues":collections}),
                &input.elements,
            ).expect("collection fixture has a valid decoded ordered envelope");
            for result in [
                decode_property_bindings(&input, None, Some(&versions)),
                decode_text_property_bindings(&input, None, Some(&versions)),
            ] {
                if expected {
                    let entries = result.expect(label).unwrap();
                    assert_eq!(
                        entries[0].binding_id.as_deref(),
                        Some("binding:iteration:loop")
                    );
                } else {
                    let error = result.expect_err(label);
                    assert!(
                        error.code.ends_with("invalid-binding-id"),
                        "{label}: {error:?}"
                    );
                }
            }
        }
    }

    #[test]
    fn genuine_lexical_string_iteration_is_admitted_by_either_property_decoder() {
        let mut input = fixture();
        let payload = json!([
            binding("label", "loop", "string"),
            binding("sibling", "peer", "string")
        ]);
        input.property_bindings = Some(payload.clone());
        input.text_property_bindings = Some(payload);
        let program =
            validate_scalar_program_payload(input.scalar_program.as_ref().unwrap()).unwrap();
        for result in [
            decode_property_bindings(&input, Some(&program), None),
            decode_text_property_bindings(&input, Some(&program), None),
        ] {
            let entries = result.unwrap().unwrap();
            assert_eq!(
                entries[0].binding_id.as_deref(),
                Some("binding:iteration:loop")
            );
            assert_eq!(
                entries[1].binding_id.as_deref(),
                Some("binding:iteration:peer")
            );
        }
    }

    #[test]
    fn contradictory_decoded_collection_types_are_refused_by_both_property_decoders() {
        let numeric = json!({"valueId":"numeric", "kind":"literal", "members":[
            {"kind":"literal", "type":{"kind":"number"}, "value":{"kind":"number","value":7}}
        ]});
        for collections in [
            json!([{"valueId":"words", "kind":"literal", "members":numeric["members"]}]),
            json!([{"valueId":"words", "kind":"alias", "targetValueId":"numeric"}, numeric.clone()]),
            json!([
                {"valueId":"words", "kind":"if","sourceOrder":0,
                 "condition":{"kind":"booleanLiteral","type":{"kind":"boolean"},"value":false,"span":{"start":0,"end":1}},
                 "thenValueId":"numeric","elseValueId":"strings"},
                numeric.clone(), {"valueId":"strings","kind":"literal","members":[]}
            ]),
            json!([{"valueId":"words","kind":"alias","targetValueId":"cycle"},
                   {"valueId":"cycle","kind":"alias","targetValueId":"words"}]),
        ] {
            let mut input = fixture();
            let payload = json!([binding("label", "loop", "string")]);
            input.property_bindings = Some(payload.clone());
            input.text_property_bindings = Some(payload);
            let program = validate_scalar_program_payload(&json!({
                "statements":[], "collectionValues":collections
            }))
            .expect("well-formed decoded number collection");
            for (decoder, result) in [
                (
                    "generic",
                    decode_property_bindings(&input, Some(&program), None),
                ),
                (
                    "text",
                    decode_text_property_bindings(&input, Some(&program), None),
                ),
            ] {
                assert!(
                    result.is_err(),
                    "{decoder} must not accept a number collection as a string owner"
                );
            }
        }
    }

    #[test]
    fn foreign_wrong_type_and_non_collection_ids_do_not_gain_access_in_either_decoder() {
        let mut input = fixture();
        let program =
            validate_scalar_program_payload(input.scalar_program.as_ref().unwrap()).unwrap();
        for entry in [
            binding("label", "absent", "string"),
            binding("label", "peer", "string"),
            binding("outside", "loop", "string"),
            binding("label", "loop", "number"),
            binding("number", "range", "string"),
        ] {
            // A valid occurrence of the same ID cannot lend it to a second
            // context. The duplicate decoder sees its own input independently.
            let payload = json!([binding("valid", "loop", "string"), entry]);
            input.property_bindings = Some(payload.clone());
            input.text_property_bindings = Some(payload);
            for result in [
                decode_property_bindings(&input, Some(&program), None),
                decode_text_property_bindings(&input, Some(&program), None),
            ] {
                assert!(result.err().unwrap().code.ends_with("invalid-binding-id"));
            }
        }
    }
}
