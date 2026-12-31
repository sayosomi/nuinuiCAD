use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::fmt;
use std::sync::Arc;

use super::scalars::TypedScalarExpression;

#[derive(Debug, PartialEq)]
pub(crate) enum GeometryInputCollectionNode {
    None,
    Leaf {
        targets: Vec<GeometryInputTarget>,
    },
    CarryReference {
        collection_value_id: String,
        geometry_type: String,
    },
    GeometryValueMap {
        source: GeometryInputCollectionSource,
        source_statement_id: String,
        instance_path: Vec<String>,
        binder_id: String,
        geometry_type: String,
        declared_interface_type: String,
        program: Arc<super::geometry_value_runtime::GeometryValueConstruction>,
        execution_position: f64,
        runtime_generation: Option<usize>,
        frame_owner_ids: Vec<String>,
    },
    If {
        condition: Arc<TypedScalarExpression>,
        source_order: f64,
        then_branch: Box<GeometryInputCollectionNode>,
        else_branch: Box<GeometryInputCollectionNode>,
    },
    Match {
        scrutinee: Arc<TypedScalarExpression>,
        source_order: f64,
        arms: Vec<(String, GeometryInputCollectionNode)>,
        scalar_binder_id: Option<String>,
        match_value_id: String,
    },
    /// Evaluator-only committed lexical scope. The wire decoder cannot create it.
    CapturedMatch {
        bindings: Vec<(String, super::scalars::ScalarEvaluation)>,
        branch: Box<GeometryInputCollectionNode>,
    },
    Coalesce {
        left_branch: Box<GeometryInputCollectionNode>,
        right_branch: Box<GeometryInputCollectionNode>,
    },
}

#[derive(Debug, PartialEq)]
pub(crate) enum GeometryInputCollectionSource {
    Scalar {
        value_id: String,
        captured_members: Option<Arc<[f64]>>,
    },
    Value(String),
    Node(Arc<GeometryInputCollectionNode>),
}

pub type ElementId = String;

#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct GeometryValueOccurrence {
    pub(crate) source_statement_id: String,
    pub(crate) instance_path: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) mapped_member_index: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) runtime_generation: Option<usize>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum CollectionPointKey {
    Start,
    End,
}
impl CollectionPointKey {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::Start => "start",
            Self::End => "end",
        }
    }
}

#[derive(Debug, PartialEq)]
pub(crate) enum GeometryInputTarget {
    CapturedUnavailable {
        geometry_type: String,
        issue_code: String,
    },
    RangeNumber(f64),
    Drawable {
        element_id: ElementId,
        geometry_type: String,
        point_key: Option<String>,
        stage_path: Option<Vec<String>>,
    },
    ForGroupOccurrence {
        template_element_id: ElementId,
        geometry_type: String,
        point_key: Option<String>,
        stage_path: Option<Vec<String>>,
        target_source_order: f64,
        index: Option<Box<TypedScalarExpression>>,
    },
    GeometryValue {
        occurrence: GeometryValueOccurrence,
        geometry_type: String,
        point_key: Option<String>,
        stage_path: Option<Vec<String>>,
    },
    GeometryValueMap {
        occurrence: GeometryValueOccurrence,
        binder_id: String,
        geometry_type: String,
        point_key: Option<String>,
        source: Box<GeometryInputTarget>,
        program: Arc<super::geometry_value_runtime::GeometryValueConstruction>,
        execution_position: f64,
        declared_interface_type: String,
    },
    Coordinate {
        anchor: Value,
    },
    CollectionValue {
        collection_value_id: String,
        target_source_order: f64,
        value: GeometryInputCollectionNode,
    },
    CollectionIndex {
        point_key: Option<CollectionPointKey>,
        collection_value_id: String,
        collection_length: Option<f64>,
        target_source_order: f64,
        index: Box<TypedScalarExpression>,
        members: Vec<GeometryInputTarget>,
        value: Option<GeometryInputCollectionNode>,
    },
}

#[derive(Debug)]
pub(crate) enum OptionalGeometryIterationMember {
    Some(Box<GeometryInputTarget>),
    None,
    Unavailable,
}

impl OptionalGeometryIterationMember {
    pub(crate) fn take_target(&mut self) -> Option<GeometryInputTarget> {
        match self {
            Self::Some(_) => match std::mem::replace(self, Self::Unavailable) {
                Self::Some(target) => Some(*target),
                _ => unreachable!("selected geometry member must be present"),
            },
            Self::None | Self::Unavailable => None,
        }
    }
}

#[derive(Debug)]
pub(crate) struct OptionalGeometryIterationSource {
    pub(crate) geometry_type: String,
    pub(crate) members: Vec<OptionalGeometryIterationMember>,
}

// For this field only, preserve explicit null for the inspection validator.
fn present_inspection_selector<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<Value>, D::Error> {
    Value::deserialize(deserializer).map(Some)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EvaluationInput {
    pub(crate) elements: Vec<Value>,
    #[serde(default)]
    pub(crate) evaluation_order: Option<Vec<ElementId>>,
    pub(crate) evaluation_limit_index: Option<usize>,
    /// Compiled document-level drawing modifier definitions. Rust consumes
    /// this metadata only; source names are resolved by the DSL compiler.
    #[serde(default)]
    pub(crate) drawing_modifiers: Option<Value>,
    /// Optional single typed-scalar-expression payload. At this boundary it is
    /// validated by `scalars::validate_typed_expression_payload` as an inert
    /// structural check; its result does not affect `EvaluationPayload`.
    pub(crate) scalar_expression_payload: Option<Value>,
    /// Optional validated scalar program payload. It contains resolved binding
    /// IDs and source positions rather than source text or names for Rust to
    /// resolve, and is evaluated through the scalar runtime after geometry
    /// setup.
    pub(crate) scalar_program: Option<Value>,
    #[serde(default, deserialize_with = "present_inspection_selector")]
    pub(crate) inspection_selector: Option<Value>,
    /// Optional compiled binding-version payload for documents containing
    /// linear execution statements. Rust receives stable IDs, resolved references,
    /// and source positions, never source text or names to resolve.
    pub(crate) binding_versions: Option<Value>,
    /// Schema-driven elementId-keyed property sources (re-keyed from
    /// `CompiledDslDocument.propertyBindings` by TS's
    /// `propertyBindingRuntime.ts`). Requires `scalar_program` to also be
    /// present - see `property_binding_payload.rs`'s validation, which
    /// rejects every direct binding entry when there is no scalar program to
    /// resolve binding ids against, rather than silently falling back to
    /// literal values.
    pub(crate) property_bindings: Option<Value>,
    /// `conditionalGroup.condition` typed boolean expressions, one
    /// entry per bound `conditionalGroup` (`{elementId, expression}`). A
    /// distinct shape from `property_bindings`
    /// (a full AST, not a bindingId) since `condition` accepts an arbitrary
    /// boolean expression, not just a bare `@name` reference.
    pub(crate) condition_expressions: Option<Value>,
    /// Compiled text-template segments. This carries no source
    /// text or names for Rust to parse: typed holes already contain resolved
    /// expression ASTs, while numeric holes retain their untyped numeric
    /// runtime path.
    pub(crate) text_templates: Option<Value>,
    /// Validated text-property sources. Kept separate from common property
    /// bindings only while the text runtime physical route remains in place.
    pub(crate) text_property_bindings: Option<Value>,
    /// Existing module materialization boundaries projected as JSON arrays.
    pub(crate) module_materialization: Option<ModuleMaterializationInput>,
    /// Host-neutral immutable geometry construction program. Entries contain
    /// resolved typed expressions and occurrence identities; Rust never
    /// reparses source names here.
    #[serde(default)]
    pub(crate) geometry_value_program: Option<Value>,
    /// Compiler-resolved discriminated targets for ordinary read-only
    /// line/path consumers. This never substitutes a value occurrence into
    /// an authored ElementId field.
    #[serde(default)]
    pub(crate) geometry_input_targets: Option<Value>,
    /// Compiler-resolved geometry collection graphs used by scalar `.length`
    /// reads as well as geometry-input materialization.
    #[serde(default)]
    pub(crate) geometry_collection_nodes: Option<Value>,
    /// Compiled declarative transformation clauses. Targets are resolved by
    /// the host-neutral compiler; Rust only evaluates this JSON-shaped model.
    #[serde(default)]
    pub(crate) transformation_recipes: Option<Value>,
    /// Source statement positions for drawable element ids when no scalar
    /// mutation payload supplies the same ordering metadata.
    #[serde(default)]
    pub(crate) source_statement_indices: Option<Value>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ModuleMaterializationInput {
    pub(crate) instances: Vec<ModuleMaterializationSnapshotInput>,
    pub(crate) generated_read_binding_ownership: Option<GeneratedReadBindingOwnershipInput>,
    // Deserialized only when admitting a requested Module loop batch.
    pub(crate) loop_inspection_census: Option<Value>,
    /// Only evaluated when the exact selected Graph declaration was requested.
    pub(crate) selected_graph_line_proof: Option<Value>,
    pub(crate) extract_failure_isolation: Option<ExtractFailureIsolation>,
    #[serde(default)]
    pub(crate) parameter_occurrence_requests: Vec<ModuleParameterOccurrenceRequest>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct GeneratedReadBindingOwnershipInput {
    pub(crate) binding_owners: Vec<GeneratedReadBindingOwnerInput>,
    pub(crate) root_binding_ids: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct GeneratedReadBindingOwnerInput {
    pub(crate) binding_id: String,
    pub(crate) instance_id: ElementId,
}

#[derive(Debug, Clone, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct ModuleLoopCensusDefinition {
    pub(crate) document_id: Option<String>,
    pub(crate) statement_id: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct ModuleLoopCensusInstance {
    pub(crate) instance_id: ElementId,
    pub(crate) definition: ModuleLoopCensusDefinition,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct ModuleLoopMaterializationCensus {
    pub(crate) definition: ModuleLoopCensusDefinition,
    pub(crate) loop_statement_id: String,
    pub(crate) instances: Vec<ModuleLoopCensusInstance>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ModuleParameterOccurrenceRequest {
    pub(crate) binding_key: String,
    pub(crate) instance_id: ElementId,
    pub(crate) target: Value,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ModuleParameterOccurrence {
    pub(crate) binding_key: String,
    pub(crate) element_id: ElementId,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ExtractFailureIsolation {
    pub(crate) element_ids: Vec<ElementId>,
    pub(crate) value_source_statement_ids: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ModuleMaterializationSnapshotInput {
    pub(crate) instance_id: ElementId,
    pub(crate) descendant_ids: Vec<ElementId>,
    #[serde(default)]
    pub(crate) instance_path: Vec<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EvaluationCommandError {
    pub(crate) code: String,
    pub(crate) message: String,
}

impl fmt::Display for EvaluationCommandError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(formatter, "{}: {}", self.code, self.message)
    }
}

impl std::error::Error for EvaluationCommandError {}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DependencyError {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) code: Option<Box<str>>,
    pub(crate) element_id: ElementId,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) generated_template_element_id: Option<ElementId>,
    pub(crate) element_name: String,
    pub(crate) missing_dependency_id: ElementId,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) missing_dependency_name: Option<Box<str>>,
    pub(crate) message: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EvaluationWarning {
    pub(crate) element_id: ElementId,
    pub(crate) element_name: String,
    pub(crate) message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ForGroupGeneratedOccurrenceStep {
    pub(crate) template_for_group_id: ElementId,
    pub(crate) iteration_index: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ForGroupGeneratedRow {
    pub(crate) for_group_id: ElementId,
    pub(crate) template_element_id: ElementId,
    pub(crate) generated_element_id: ElementId,
    pub(crate) iteration_index: usize,
    pub(crate) occurrence_path: Vec<ForGroupGeneratedOccurrenceStep>,
    pub(crate) variable_name: String,
    pub(crate) variable_value: f64,
    pub(crate) element_name: String,
    pub(crate) element_type: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct GeometryMutationExecution {
    pub(crate) mutation_element_id: ElementId,
    pub(crate) target_element_ids: Vec<ElementId>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct GeometryValueEvaluationError {
    pub(crate) occurrence: GeometryValueOccurrence,
    pub(crate) message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) extract: Option<Value>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct EffectiveDrawingModifierStroke {
    pub(crate) element_id: ElementId,
    pub(crate) stroke: Value,
}

/// Numeric and geometric inputs actually consumed by a successful drawable kernel.
/// The runtime occurrence, not its authored spelling, owns this evaluation evidence.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ConsumedGeometryInputReceipt {
    pub(crate) element_id: ElementId,
    #[serde(flatten)]
    pub(crate) input: ConsumedGeometryInput,
}

#[derive(Clone, Debug, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum ConsumedGeometryInput {
    Polar {
        #[serde(rename = "angleDeg")]
        angle_deg: f64,
        distance: f64,
        origin: ConsumedGeometryPoint,
        #[serde(rename = "originElementId", skip_serializing_if = "Option::is_none")]
        origin_element_id: Option<ElementId>,
    },
}

#[derive(Clone, Debug, Serialize)]
pub(crate) struct ConsumedGeometryPoint {
    pub(crate) x: f64,
    pub(crate) y: f64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EvaluationPayload {
    // Proof metadata belongs to the native response envelope, not geometry.
    #[serde(skip)]
    pub(crate) schedule_receipt: Option<super::schedule_journal::NativeScheduleReceipt>,
    pub(crate) computed_geometry: Vec<Value>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub(crate) mirror_copy_previews: Vec<Value>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub(crate) transformation_stage_geometry: Vec<Value>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub(crate) computed_geometry_values: Vec<Value>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub(crate) pre_mutation_geometry: Vec<Value>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub(crate) consumed_geometry_inputs: Vec<ConsumedGeometryInputReceipt>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub(crate) geometry_mutation_executions: Vec<GeometryMutationExecution>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub(crate) instance_base_geometry: Vec<Value>,
    pub(crate) errors: Vec<DependencyError>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub(crate) geometry_value_errors: Vec<GeometryValueEvaluationError>,
    pub(crate) warnings: Vec<EvaluationWarning>,
    pub(crate) evaluated_element_ids: Vec<ElementId>,
    pub(crate) evaluation_limit_index: usize,
    pub(crate) effective_visible_element_ids: Vec<ElementId>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) calculation_only_element_ids: Option<Vec<ElementId>>,
    pub(crate) effective_enabled_element_ids: Vec<ElementId>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub(crate) effective_drawing_modifier_strokes: Vec<EffectiveDrawingModifierStroke>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub(crate) effective_drawing_modifier_resolutions: Vec<Value>,
    pub(crate) condition_inactive_element_ids: Vec<ElementId>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub(crate) condition_evaluation_traces: Vec<Value>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub(crate) dependency_activation_selections: Vec<Value>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub(crate) for_group_generated_rows: Vec<ForGroupGeneratedRow>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub(crate) module_parameter_occurrences: Vec<ModuleParameterOccurrence>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) computed_scalar_bindings: Option<Vec<Value>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) inspection_result: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) local_loop_inspection_result: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) generated_legacy_range_inspection_result: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) generated_occurrence_input_inspection_result: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) module_loop_inspection_batch_result: Option<Value>,
    /// Source-ordered runtime history for every executed or poisoned binding
    /// version, when binding-version evaluation is present.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) computed_scalar_binding_versions: Option<Vec<Value>>,
}

#[derive(Clone, Debug, Default)]
pub(crate) struct GroupState {
    pub(crate) disabled_by_group_id: Option<ElementId>,
}

#[derive(Clone, Debug)]
pub(crate) struct Point {
    pub(crate) element_id: ElementId,
    pub(crate) name: String,
    pub(crate) x: f64,
    pub(crate) y: f64,
}

#[derive(Debug)]
pub(crate) struct NumericEvalError {
    pub(crate) dependency_id: ElementId,
    pub(crate) dependency_name: Option<String>,
    pub(crate) message: String,
}

#[derive(Debug, Clone, PartialEq)]
pub(crate) enum Token {
    Number(f64),
    Reference {
        element_id: ElementId,
        property: String,
    },
    Element(ElementId),
    LocalVariable(String),
    Function(String),
    Operator(char),
    ComparisonOperator(String),
    LogicalOperator(String),
    Comma,
    LeftParen,
    RightParen,
}

pub(crate) type GeometryFrameMapSources = HashMap<String, HashMap<String, HashSet<Vec<String>>>>;

#[derive(Default)]
pub(crate) struct EvaluationState {
    pub(crate) loop_member_frames: super::loop_member_runtime::LoopMemberFrames,
    pub(crate) generated_read_availability:
        super::generated_read_availability::GeneratedReadAvailability,
    pub(crate) actual_reads: super::module_demand::ActualReads,
    pub(crate) local_loop_inspection: Option<super::local_loop_inspection::LocalLoopInspection>,
    pub(crate) effective_style:
        HashMap<ElementId, super::activity::EffectiveDrawingModifierRuntime>,
    pub(crate) elements: Vec<Value>,
    pub(crate) elements_by_id: HashMap<ElementId, usize>,
    pub(crate) drawing_modifiers: Value,
    pub(crate) group_states: HashMap<ElementId, GroupState>,
    pub(crate) computed_geometry: HashMap<ElementId, Value>,
    pub(crate) mirror_copy_previews: HashMap<ElementId, Value>,
    pub(crate) mirror_copy_preview_order: Vec<ElementId>,
    pub(crate) base_transformation_geometry: HashMap<ElementId, Value>,
    pub(crate) transformation_stage_geometry: HashMap<String, Value>,
    pub(crate) completed_transformation_recipe_indices: HashSet<usize>,
    pub(crate) completed_transformation_targets: HashMap<usize, HashSet<ElementId>>,
    pub(crate) transformation_dependency_plans: Option<Value>,
    pub(crate) computed_geometry_order: Vec<ElementId>,
    pub(crate) computed_geometry_values: HashMap<GeometryValueOccurrence, Value>,
    /// Successful absence is distinct from an unavailable or failed occurrence.
    pub(crate) explicit_none_geometry_values: HashSet<GeometryValueOccurrence>,
    /// Canonical lazy frame entries, indexed for consuming-statement execution.
    pub(crate) lazy_geometry_value_programs: HashMap<GeometryValueOccurrence, Value>,
    pub(crate) geometry_input_targets:
        HashMap<ElementId, HashMap<String, Vec<GeometryInputTarget>>>,
    pub(crate) geometry_collection_nodes: HashMap<String, Arc<GeometryInputCollectionNode>>,
    pub(crate) geometry_frame_map_sources: Option<GeometryFrameMapSources>,
    pub(crate) optional_geometry_iteration_sources:
        HashMap<String, OptionalGeometryIterationSource>,
    pub(crate) geometry_value_binders: HashMap<String, GeometryInputTarget>,
    /// Lexical scalar values in the selected geometry-value expression arm.
    pub(crate) geometry_match_scalar_bindings:
        std::cell::RefCell<HashMap<String, super::scalars::ScalarEvaluation>>,
    /// Only explicit none in a live optional geometry iteration frame.
    pub(crate) explicit_none_geometry_binders: HashSet<String>,
    pub(crate) generated_input_values:
        HashMap<(ElementId, usize), HashMap<String, super::scalars::ScalarEvaluation>>,
    pub(crate) for_group_generated_rows: Vec<ForGroupGeneratedRow>,
    pub(crate) for_group_expected_occurrence_count_by_template_id: HashMap<ElementId, usize>,
    pub(crate) scoped_generated_expected_counts:
        super::generated_ordinal_rows::ScopedGeneratedExpectedCounts,
    pub(crate) schedule_journal: Option<super::schedule_journal::ScheduleJournal>,
    pub(crate) pre_mutation_geometry: HashMap<ElementId, Value>,
    pub(crate) consumed_geometry_inputs: HashMap<ElementId, ConsumedGeometryInputReceipt>,
    pub(crate) generated_occurrence_input_inspection:
        Option<super::generated_occurrence_input_inspection::GeneratedOccurrenceInputInspection>,
    pub(crate) geometry_mutation_executions: Vec<GeometryMutationExecution>,
    pub(crate) condition_evaluation_traces: super::control_boolean_runtime::ConditionReceipts,
    pub(crate) instance_base_geometry: HashMap<ElementId, Vec<Value>>,
    pub(crate) errors: Vec<DependencyError>,
    pub(crate) geometry_value_errors: Vec<GeometryValueEvaluationError>,
    /// Completed ordinary frame diagnostics, no longer usable as live slot failures.
    pub(crate) retired_geometry_value_errors: Vec<GeometryValueEvaluationError>,
    /// Concrete Module paths excluded by an evaluated conditional branch.
    pub(crate) inactive_geometry_value_instance_paths: Vec<Vec<String>>,
    pub(crate) warnings: Vec<EvaluationWarning>,
}

pub fn element_id(element: &Value) -> Option<ElementId> {
    element.get("id")?.as_str().map(ToOwned::to_owned)
}

pub fn element_name(element: &Value) -> String {
    element
        .get("name")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_owned()
}

/// A label safe to interpolate into a diagnostic message, even for a bare
/// mutation-statement element (edge/extendTrim/move/symmetricMove/
/// pathReverse) whose `name` is always "" - these have no DSL name slot to
/// write into. Every other element type always has a real non-empty name,
/// so this fallback is unreachable for them.
pub fn element_display_name(element: &Value) -> String {
    let name = element_name(element);
    if !name.is_empty() {
        return name;
    }
    match element_type(element) {
        Some("edge") => "エッジ",
        Some("extendTrim") => "延長短縮",
        Some("move") => "移動",
        Some("symmetricMove") => "対称移動",
        Some("pathReverse") => "反転",
        Some(other) => other,
        None => "要素",
    }
    .to_owned()
}

/// Mirrors the TypeScript `elementTypesWithoutOwnDrawableGeometry` set (see
/// src/model/elementActivity.ts): these five bare mutation-statement types
/// always have `name === ""` in the model, since the DSL "mutation" category
/// has no name slot to write into.
pub fn element_type_without_own_drawable_geometry(element_type: Option<&str>) -> bool {
    matches!(
        element_type,
        Some("edge" | "extendTrim" | "move" | "symmetricMove" | "pathReverse")
    )
}

pub fn element_type(element: &Value) -> Option<&str> {
    element.get("type")?.as_str()
}

pub fn parent_group_id(element: &Value) -> Option<ElementId> {
    element
        .get("parentGroupId")?
        .as_str()
        .map(ToOwned::to_owned)
}

pub fn find_element_name(state: &EvaluationState, id: &str) -> Option<String> {
    state
        .elements_by_id
        .get(id)
        .and_then(|index| state.elements.get(*index))
        .map(element_display_name)
}

pub fn insert_geometry(state: &mut EvaluationState, id: ElementId, geometry: Value) {
    if !state.computed_geometry.contains_key(&id) {
        state.computed_geometry_order.push(id.clone());
    }
    state.computed_geometry.insert(id, geometry);
}
