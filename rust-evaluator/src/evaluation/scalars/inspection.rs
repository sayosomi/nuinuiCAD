//! Request-local, opt-in observation of one already compiled scalar owner.
//! Node addresses are used only as identities within that immutable AST.
use super::types::{
    BuiltinArgumentType, BuiltinFunctionName, GeometryInterfaceType, ScalarBinaryOperator,
    ScalarEvaluation, ScalarExpressionResolvedGeometryTarget,
    ScalarExpressionResolvedOptionalMemberTarget, ScalarSpan, ScalarType, ScalarValue,
    TypedBuiltinArgument, TypedScalarCallTarget, TypedScalarExpression,
};
use crate::evaluation::types::{
    element_type, EvaluationState, GeometryInputCollectionNode, GeometryInputTarget,
    GeometryValueOccurrence,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::cell::Cell;
use std::collections::{HashMap, HashSet};

#[cfg(test)]
thread_local! {
    static TEST_COUNTS: std::cell::Cell<[usize; 3]> = const { std::cell::Cell::new([0; 3]) };
}

#[cfg(test)]
pub(crate) fn take_test_counts() -> [usize; 3] {
    TEST_COUNTS.with(|value| value.replace([0; 3]))
}

#[cfg(test)]
pub(crate) fn record_test_count(index: usize) {
    TEST_COUNTS.with(|value| {
        let mut counts = value.get();
        counts[index] += 1;
        value.set(counts);
    });
}

const MAX_NODES: usize = 20_000;
const MAX_BYTES: usize = 1_048_576;
const MAX_SAFE_INTEGER: u64 = 9_007_199_254_740_991;

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum InspectionMode {
    Ordinary,
    Ordered,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields, tag = "role", rename_all = "camelCase")]
enum Role {
    Operand,
    Left,
    Right,
    Expression,
    Condition,
    Then,
    Else,
    Index,
    Argument { index: usize },
    GeometryArgumentIndex { index: usize },
    Arm { index: usize },
}

impl Role {
    // Validate the original map before budgeting or deserializing the
    // selector. An internally tagged Serde unit visitor may ignore extras.
    fn from_closed_json(input: &Value) -> Option<Self> {
        let fields = input.as_object()?;
        match (fields.get("role")?.as_str()?, fields.len()) {
            ("operand", 1) => Some(Self::Operand),
            ("left", 1) => Some(Self::Left),
            ("right", 1) => Some(Self::Right),
            ("expression", 1) => Some(Self::Expression),
            ("condition", 1) => Some(Self::Condition),
            ("then", 1) => Some(Self::Then),
            ("else", 1) => Some(Self::Else),
            ("index", 1) => Some(Self::Index),
            (kind @ ("argument" | "arm" | "geometryArgumentIndex"), 2) => {
                let index = usize::try_from(fields.get("index")?.as_u64()?).ok()?;
                (index < MAX_NODES).then_some(match kind {
                    "arm" => Self::Arm { index },
                    "geometryArgumentIndex" => Self::GeometryArgumentIndex { index },
                    _ => Self::Argument { index },
                })
            }
            _ => None,
        }
    }
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
struct Span {
    start: usize,
    end: usize,
}

impl Span {
    fn contains(self, other: Self) -> bool {
        self.start <= other.start && other.start < other.end && other.end <= self.end
    }
}

impl From<ScalarSpan> for Span {
    fn from(span: ScalarSpan) -> Self {
        Self {
            start: span.start,
            end: span.end,
        }
    }
}

/// The first raw text slice uses the existing selected arithmetic parser. The
/// physical content span/revision is checked by Source; the engine verifies
/// exact compiled raw segment, ordinal and trimmed parser interval.
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct TextRawNumericInspectionSelector {
    owner_kind: String,
    pub(crate) mode: InspectionMode,
    pub(crate) element_id: String,
    parameter_key: String,
    pub(crate) ordinal: usize,
    pub(crate) raw: String,
    source_revision: u64,
    content_span: Span,
    root_span: Span,
    target_span: Span,
    target_path: Vec<Role>,
}

impl TextRawNumericInspectionSelector {
    pub(crate) fn parse(input: &Value) -> Option<Self> {
        let fields = input.as_object()?;
        if fields.len() != 11
            || fields.get("ownerKind")?.as_str()? != "textRawNumeric"
            || fields.get("parameterKey")?.as_str()? != "text"
            || !fields.get("targetPath")?.as_array()?.is_empty()
        {
            return None;
        }
        let raw = fields.get("raw")?.as_str()?;
        let element = fields.get("elementId")?.as_str()?;
        if raw
            .len()
            .checked_mul(6)?
            .checked_add(element.len().checked_mul(6)?)?
            > MAX_BYTES
            || element.is_empty()
        {
            return None;
        }
        let numeric = raw.replace("sqrt", "").replace("pi", "");
        if !numeric.chars().all(|ch| {
            ch.is_ascii_digit()
                || (ch.is_whitespace() && ch != '\u{0085}')
                || matches!(ch, '.' | '(' | ')' | ',' | '+' | '-' | '*' | '/')
        }) {
            return None;
        }
        let selector = Self::deserialize(input).ok()?;
        let normalized = raw.trim();
        if selector.ordinal >= MAX_NODES
            || selector.source_revision > MAX_SAFE_INTEGER
            || selector.content_span.end as u64 > MAX_SAFE_INTEGER
            || selector
                .content_span
                .end
                .checked_sub(selector.content_span.start)?
                != raw.encode_utf16().count()
            || selector.root_span.start != 0
            || selector.root_span.end != normalized.encode_utf16().count()
            || !selector.root_span.contains(selector.target_span)
            || selector.target_span.end != selector.target_span.start + 1
            || !matches!(
                normalized.as_bytes().get(
                    super::super::numeric_binding_runtime::utf16_byte_offset(
                        normalized,
                        selector.target_span.start
                    )?
                )?,
                b'+' | b'-' | b'*' | b'/'
            )
            || serde_json::to_vec(&selector).ok()?.len() > MAX_BYTES
        {
            return None;
        }
        Some(selector)
    }
    pub(crate) fn parser_selection(
        &self,
        ordinal: usize,
        raw: &str,
        normalized: &str,
    ) -> Option<super::super::numeric_expression::LegacyNumericSelection> {
        (ordinal == self.ordinal
            && raw == self.raw
            && normalized == raw.trim()
            && normalized.encode_utf16().count() == self.root_span.end)
            .then_some(())?;
        let start = super::super::numeric_binding_runtime::utf16_byte_offset(
            normalized,
            self.target_span.start,
        )?;
        let end = super::super::numeric_binding_runtime::utf16_byte_offset(
            normalized,
            self.target_span.end,
        )?;
        Some(super::super::numeric_expression::LegacyNumericSelection::Operator(start..end))
    }
    pub(crate) fn result(
        &self,
        root: f64,
        observation: &super::super::numeric_expression::LegacyNumericObservation,
    ) -> Option<Value> {
        let span = Span {
            start: self
                .raw
                .trim()
                .get(..observation.consumed.start)?
                .encode_utf16()
                .count(),
            end: self
                .raw
                .trim()
                .get(..observation.consumed.end)?
                .encode_utf16()
                .count(),
        };
        if !root.is_finite()
            || !observation.value.is_finite()
            || !self.root_span.contains(span)
            || !span.contains(self.target_span)
        {
            return None;
        }
        let value = json!({"selector":self,"status":"ok","ownerRoot":{"kind":"number","value":root},
            "nodes":[{"path":[],"span":span,"value":{"kind":"number","value":observation.value}}]});
        (serde_json::to_vec(&value).ok()?.len() <= MAX_BYTES).then_some(value)
    }
    pub(crate) fn unavailable(&self) -> Option<Value> {
        let value = json!({"selector":self,"status":"unavailable","reason":"not-provable"});
        (serde_json::to_vec(&value).ok()?.len() <= MAX_BYTES).then_some(value)
    }
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct InspectionSelector {
    pub(crate) mode: InspectionMode,
    pub(crate) binding_id: String,
    pub(crate) source_order: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) version_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) statement_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    graph_line_caller_id: Option<String>,
    #[serde(skip)]
    graph_line_proof: Option<SelectedGraphLineProof>,
    root_span: Span,
    target_path: Vec<Role>,
    target_span: Span,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct SelectedGraphLineProof {
    binding_id: String,
    source_order: usize,
    element_id: String,
    instance_ids: Vec<String>,
    backing: GraphLineBacking,
    selection: GraphLineSelection,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq)]
#[serde(rename_all = "camelCase")]
enum GraphLineBacking {
    Root,
    Module,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(
    tag = "kind",
    deny_unknown_fields,
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
enum GraphLineSelection {
    Property,
    GeneratedProperty {
        loop_id: String,
    },
    BuiltinArgument {
        slot: usize,
    },
    CarryProperty {
        carry_binding_id: String,
        owner_statement_id: String,
        next_element_id: String,
        generated_next_template_id: Option<String>,
    },
}

impl SelectedGraphLineProof {
    fn admits_exact_runtime_read(&self, root: &Node, state: &EvaluationState) -> bool {
        let mut prove_ordinary = drawable_provenance(state);
        let matched = match (&self.selection, root) {
            (
                GraphLineSelection::Property,
                Node::GeometryProperty {
                    element_id,
                    property,
                    ..
                },
            ) => element_id == &self.element_id && property == "length",
            (GraphLineSelection::GeneratedProperty { .. }, _) => {
                self.backing == GraphLineBacking::Module
                    && self.instance_ids.len() == 1
                    && generated_geometry_property_index(root)
                        .is_some_and(|(template, _)| template == self.element_id)
                    && matches!(root, Node::GeometryProperty { property, .. } if property == "length")
            }
            (
                GraphLineSelection::BuiltinArgument { slot },
                Node::Call {
                    args,
                    target: TypedScalarCallTarget::Builtin(BuiltinFunctionName::Distance),
                    ..
                },
            ) if args.len() == 2 && *slot < 2 => {
                matches!(&args[*slot], TypedBuiltinArgument::GeometryReference { target: Some(target), .. }
                    if target.statement_id == self.element_id && matches!(target.point_key.as_deref(), Some("start" | "end")))
                    && matches!(&args[1-slot], TypedBuiltinArgument::GeometryReference { target: Some(target), .. }
                        if prove_ordinary(&target.statement_id))
            }
            (
                GraphLineSelection::CarryProperty {
                    carry_binding_id, ..
                },
                Node::GeometryProperty {
                    element_id,
                    property,
                    geometry_value_binder_id,
                    geometry_value_point_key,
                    geometry_value_occurrence,
                    geometry_collection_property_argument,
                    for_group_template_element_id,
                    stage_path,
                    ..
                },
            ) => {
                self.backing == GraphLineBacking::Module
                    && element_id.is_empty()
                    && property == "startAngleDeg"
                    && geometry_value_binder_id.as_deref() == Some(carry_binding_id)
                    && geometry_value_point_key.is_none()
                    && geometry_value_occurrence.is_none()
                    && geometry_collection_property_argument.is_none()
                    && for_group_template_element_id.is_none()
                    && stage_path.is_none()
            }
            _ => false,
        };
        if !matched {
            return false;
        }

        let lookup = |id: &str| {
            state
                .elements_by_id
                .get(id)
                .and_then(|index| state.elements.get(*index))
        };
        let backing_type = if matches!(&self.selection, GraphLineSelection::CarryProperty { .. }) {
            "forGroup"
        } else {
            "line"
        };
        let Some(backing) =
            lookup(&self.element_id).filter(|element| element_type(element) == Some(backing_type))
        else {
            return false;
        };
        let backing = if let GraphLineSelection::GeneratedProperty { loop_id } = &self.selection {
            if backing.get("parentGroupId").and_then(Value::as_str) != Some(loop_id.as_str()) {
                return false;
            }
            let Some(owner) =
                lookup(loop_id).filter(|element| element_type(element) == Some("forGroup"))
            else {
                return false;
            };
            owner
        } else {
            backing
        };
        // Keep the compiler-proven caller chain separate from the backing.
        // Ordinary groups may intervene, but no unmatched conditional, loop,
        // instance or cycle may enter this selected-only bounded traversal.
        let mut remaining = MAX_NODES;
        let mut parent_matches = |element: &Value, expected: Option<&str>| {
            let mut current = element.get("parentGroupId").and_then(Value::as_str);
            while let Some(id) = current {
                if Some(id) == expected {
                    return true;
                }
                let Some(next) = remaining.checked_sub(1) else {
                    return false;
                };
                remaining = next;
                let Some(parent) =
                    lookup(id).filter(|parent| element_type(parent) == Some("group"))
                else {
                    return false;
                };
                current = parent.get("parentGroupId").and_then(Value::as_str);
            }
            expected.is_none()
        };
        if self.backing == GraphLineBacking::Root {
            if self.instance_ids.len() != 1
                || backing
                    .get("parentGroupId")
                    .and_then(Value::as_str)
                    .is_some()
            {
                return false;
            }
        } else if !parent_matches(backing, self.instance_ids.last().map(String::as_str)) {
            return false;
        }
        self.instance_ids.iter().enumerate().all(|(index, id)| {
            lookup(id).is_some_and(|instance| {
                element_type(instance) == Some("moduleInstance")
                    && parent_matches(
                        instance,
                        index
                            .checked_sub(1)
                            .map(|parent| self.instance_ids[parent].as_str()),
                    )
            })
        })
    }
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct TransformationInspectionTarget {
    pub(crate) owner_id: String,
    stage_path: [String; 0],
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) endpoint_key: Option<String>,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct TransformationNumericInspectionSelector {
    mode: String,
    owner_kind: String,
    pub(crate) recipe_id: String,
    pub(crate) source_statement_id: String,
    pub(crate) source_statement_index: usize,
    pub(crate) source_order: usize,
    pub(crate) construction: String,
    pub(crate) stage_name: String,
    pub(crate) targets: Vec<TransformationInspectionTarget>,
    parameter_path: String,
    pub(crate) parameter_key: String,
    root_span: Span,
    target_path: Vec<Role>,
    target_span: Span,
}

impl TransformationNumericInspectionSelector {
    pub(super) fn bounded_wire_shape(input: &Value) -> Option<()> {
        let fields = input.as_object()?;
        if fields.len() != 14 {
            return None;
        }
        let string = |name| fields.get(name)?.as_str();
        let mode = string("mode")?;
        let owner_kind = string("ownerKind")?;
        if mode != "transformation" || owner_kind != "transformationNumeric" {
            return None;
        }
        let route = fields.get("targetPath")?.as_array()?;
        let targets = fields.get("targets")?.as_array()?;
        let construction = string("construction")?;
        let endpoint = matches!(construction, "edge" | "extend");
        let allowed = match construction {
            "edge" => targets.len() == 2,
            "extend" => targets.len() == 1,
            "move" | "mirrorMove" => !targets.is_empty(),
            _ => false,
        };
        if !allowed || targets.len().checked_add(route.len())? >= MAX_NODES {
            return None;
        }
        let mut path_bytes = 2;
        for (index, step) in route.iter().enumerate() {
            let role = Role::from_closed_json(step)?;
            if role == Role::Index {
                return None;
            }
            path_bytes = append_role_bound(path_bytes, role, index > 0)?;
            if path_bytes > MAX_BYTES {
                return None;
            }
        }
        let mut target_bytes = 2usize;
        let mut conservative_target_bytes = 2usize;
        let mut owners = HashSet::new();
        for (index, target) in targets.iter().enumerate() {
            let object = target.as_object()?;
            let owner = object.get("ownerId")?.as_str()?;
            if owner.is_empty()
                || object.len() != if endpoint { 3 } else { 2 }
                || !object.get("stagePath")?.as_array()?.is_empty()
            {
                return None;
            }
            let endpoint_key = if endpoint {
                let key = object.get("endpointKey")?.as_str()?;
                if !matches!(key, "start" | "end") {
                    return None;
                }
                Some(key)
            } else {
                None
            };
            conservative_target_bytes = conservative_target_bytes
                .checked_add(96)?
                .checked_add(owner.len().checked_mul(6)?)?;
            if conservative_target_bytes > MAX_BYTES || !owners.insert(owner) {
                return None;
            }
            let mut parts = [
                ("ownerId", string_bound(owner)?),
                ("stagePath", 2),
                ("endpointKey", 0),
            ];
            if let Some(key) = endpoint_key {
                parts[2].1 = string_bound(key)?;
            }
            target_bytes = target_bytes
                .checked_add(usize::from(index > 0))?
                .checked_add(object_bound(&parts[..if endpoint { 3 } else { 2 }])?)?;
        }
        let root_span = Span::deserialize(fields.get("rootSpan")?).ok()?;
        let target_span = Span::deserialize(fields.get("targetSpan")?).ok()?;
        let index = fields.get("sourceStatementIndex")?.as_u64()?;
        let order = fields.get("sourceOrder")?.as_u64()?;
        let recipe_id = string("recipeId")?;
        let source_id = string("sourceStatementId")?;
        let stage = string("stageName")?;
        let parameter_path = string("parameterPath")?;
        let parameter_key = string("parameterKey")?;
        if recipe_id.is_empty()
            || source_id != recipe_id
            || index > MAX_SAFE_INTEGER
            || order != index
            || stage != format!("$prefix:{index}")
            || root_span.end as u64 > MAX_SAFE_INTEGER
            || !root_span.contains(target_span)
            || !Self::canonical_slot(construction, parameter_path, parameter_key)
            || transformation_selector_bound(
                [
                    ("mode", mode),
                    ("ownerKind", owner_kind),
                    ("recipeId", recipe_id),
                    ("sourceStatementId", source_id),
                    ("construction", construction),
                    ("stageName", stage),
                    ("parameterPath", parameter_path),
                    ("parameterKey", parameter_key),
                ],
                target_bytes,
                path_bytes,
            )? > MAX_BYTES
        {
            return None;
        }
        Some(())
    }

    pub(crate) fn parse(input: &Value) -> Option<Self> {
        // Reject on the borrowed wire tree before serde produces any owned
        // field or target. The result bound follows the identical field list.
        Self::bounded_wire_shape(input)?;
        let selector = Self::deserialize(input).ok()?;
        (serde_json::to_vec(&selector).ok()?.len() <= MAX_BYTES).then_some(selector)
    }

    fn canonical_slot(construction: &str, parameter_path: &str, parameter_key: &str) -> bool {
        matches!(
            (construction, parameter_path, parameter_key),
            ("move", "startPoint.x", "startPoint:x")
                | ("move", "startPoint.y", "startPoint:y")
                | ("move", "endPoint.x", "endPoint:x")
                | ("move", "endPoint.y", "endPoint:y")
                | ("move", "angleDeg", "angleDeg")
                | ("move", "scale", "scale")
                | ("extend", "point.x", "point:x")
                | ("extend", "point.y", "point:y")
                | ("mirrorMove", "axisPoint1.x", "axisPoint1:x")
                | ("mirrorMove", "axisPoint1.y", "axisPoint1:y")
                | ("mirrorMove", "axisPoint2.x", "axisPoint2:x")
                | ("mirrorMove", "axisPoint2.y", "axisPoint2:y")
                | ("edge", "intersectionIndex", "intersectionIndex")
        )
    }

    fn bound(&self) -> Option<usize> {
        let path = self
            .target_path
            .iter()
            .enumerate()
            .try_fold(2, |bytes, (index, role)| {
                append_role_bound(bytes, *role, index > 0)
            })?;
        let targets =
            self.targets
                .iter()
                .enumerate()
                .try_fold(2usize, |total, (index, target)| {
                    let mut fields = vec![
                        ("ownerId", string_bound(&target.owner_id)?),
                        ("stagePath", 2),
                    ];
                    if let Some(endpoint) = target.endpoint_key.as_deref() {
                        fields.push(("endpointKey", string_bound(endpoint)?));
                    }
                    total
                        .checked_add(usize::from(index > 0))?
                        .checked_add(object_bound(&fields)?)
                })?;
        transformation_selector_bound(
            [
                ("mode", &self.mode),
                ("ownerKind", &self.owner_kind),
                ("recipeId", &self.recipe_id),
                ("sourceStatementId", &self.source_statement_id),
                ("construction", &self.construction),
                ("stageName", &self.stage_name),
                ("parameterPath", &self.parameter_path),
                ("parameterKey", &self.parameter_key),
            ],
            targets,
            path,
        )
    }

    pub(crate) fn unavailable(&self) -> Option<Value> {
        if object_bound(&[
            ("selector", self.bound()?),
            ("status", string_bound("unavailable")?),
            ("reason", string_bound("not-provable")?),
        ])? > MAX_BYTES
        {
            return None;
        }
        let result = json!({ "selector": self, "status": "unavailable", "reason": "not-provable" });
        (serde_json::to_vec(&result).ok()?.len() <= MAX_BYTES).then_some(result)
    }
}

fn transformation_selector_bound(
    strings: [(&str, &str); 8],
    targets: usize,
    path: usize,
) -> Option<usize> {
    let mut fields = [("", 0usize); 14];
    for (index, (name, value)) in strings.into_iter().enumerate() {
        fields[index] = (name, string_bound(value)?);
    }
    fields[8..].copy_from_slice(&[
        ("sourceStatementIndex", 32),
        ("sourceOrder", 32),
        ("targets", targets),
        ("rootSpan", span_bound()?),
        ("targetSpan", span_bound()?),
        ("targetPath", path),
    ]);
    object_bound(&fields)
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
enum DrawableNumericOwnerKind {
    #[serde(rename = "drawableNumeric")]
    Typed,
    #[serde(rename = "drawableNumericLiteral")]
    Literal,
    #[serde(rename = "drawableLegacyNumeric")]
    Legacy,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
enum DrawableNumericKey {
    X,
    Y,
    AngleDeg,
    Distance,
    Ratio,
    FontSize,
    #[serde(rename = "startPoint:x")]
    StartPointX,
    #[serde(rename = "startPoint:y")]
    StartPointY,
    #[serde(rename = "endPoint:x")]
    EndPointX,
    #[serde(rename = "endPoint:y")]
    EndPointY,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(untagged)]
enum DrawableNumericParameterKey {
    Fixed(DrawableNumericKey),
    Compound(String),
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct DrawableNumericInspectionSelector {
    owner_kind: DrawableNumericOwnerKind,
    pub(crate) mode: InspectionMode,
    pub(crate) element_id: String,
    parameter_key: DrawableNumericParameterKey,
    root_span: Span,
    target_path: Vec<Role>,
    target_span: Span,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    consumed_operand: Option<bool>,
}

impl DrawableNumericInspectionSelector {
    pub(crate) fn parameter_key(&self) -> &str {
        let key = match &self.parameter_key {
            DrawableNumericParameterKey::Fixed(key) => key,
            DrawableNumericParameterKey::Compound(key) => return key,
        };
        match key {
            DrawableNumericKey::X => "x",
            DrawableNumericKey::Y => "y",
            DrawableNumericKey::AngleDeg => "angleDeg",
            DrawableNumericKey::Distance => "distance",
            DrawableNumericKey::Ratio => "ratio",
            DrawableNumericKey::FontSize => "fontSize",
            DrawableNumericKey::StartPointX => "startPoint:x",
            DrawableNumericKey::StartPointY => "startPoint:y",
            DrawableNumericKey::EndPointX => "endPoint:x",
            DrawableNumericKey::EndPointY => "endPoint:y",
        }
    }

    pub(crate) fn is_literal(&self) -> bool {
        matches!(self.owner_kind, DrawableNumericOwnerKind::Literal)
    }

    pub(crate) fn is_legacy(&self) -> bool {
        matches!(self.owner_kind, DrawableNumericOwnerKind::Legacy)
    }

    pub(crate) fn legacy_expression<'a>(&self, element: &'a Value) -> Option<&'a str> {
        if !self.is_legacy() || self.terminal_kind(element).is_none() {
            return None;
        }
        let key = self.parameter_key();
        let slot = if super::super::bezier_evaluator::is_legacy_bezier_knot_slot(key) {
            super::super::bezier_evaluator::legacy_bezier_knot_operand(element, key)?
        } else if let Some((anchor, axis)) = key.split_once(':') {
            let (anchor, axis) = if let Some((ordinal, axis)) =
                super::super::line_evaluators::legacy_polyline_slot(key)
            {
                (element.get("points")?.as_array()?.get(ordinal)?, axis)
            } else {
                (element.get(anchor)?, axis)
            };
            if anchor.get("mode").and_then(Value::as_str) != Some("coordinate") {
                return None;
            }
            anchor.get(axis)?
        } else {
            element.get(key)?
        };
        let expression = slot.get("expression")?.as_str()?;
        if slot.get("kind").and_then(Value::as_str) != Some("expression")
            || expression.len() > MAX_BYTES
            || self.root_span.end != expression.encode_utf16().count()
        {
            return None;
        }
        let operator = expression.encode_utf16().nth(self.target_span.start)?;
        (if self.consumes_legacy_operand() {
            matches!(operator, 40 | 46 | 48..=57)
        } else {
            matches!(operator, 43 | 45 | 42 | 47)
        })
        .then_some(expression)
    }

    pub(crate) fn legacy_terminal_value(&self, geometry: &Value) -> Option<f64> {
        let key = self.parameter_key();
        if super::super::bezier_evaluator::is_legacy_bezier_knot_slot(key) {
            return super::super::bezier_evaluator::committed_bezier_knot_operand(geometry, key);
        }
        if let Some((index, axis)) = super::super::line_evaluators::legacy_polyline_slot(key) {
            return super::super::line_evaluators::committed_polyline_coordinate(
                geometry, index, axis,
            );
        }
        if let Some((anchor, axis)) = key.split_once(':') {
            // A successful selected operand is provisional until both actual
            // endpoints of the committed segment have finite coordinates.
            for endpoint in ["start", "end"] {
                for coordinate in ["x", "y"] {
                    geometry
                        .get(endpoint)?
                        .get(coordinate)?
                        .as_f64()
                        .filter(|n| n.is_finite())?;
                }
            }
            let endpoint = match anchor {
                "startPoint" => "start",
                "endPoint" => "end",
                _ => return None,
            };
            geometry.get(endpoint)?.get(axis)?.as_f64()
        } else {
            geometry.get(key)?.as_f64()
        }
    }

    pub(crate) fn consumes_legacy_operand(&self) -> bool {
        self.consumed_operand == Some(true)
    }

    pub(crate) fn legacy_operator_range(&self) -> std::ops::Range<usize> {
        self.target_span.start..self.target_span.end
    }

    pub(crate) fn legacy_result(
        &self,
        owner_root: f64,
        consumed: std::ops::Range<usize>,
        child: f64,
    ) -> Option<Value> {
        let span = Span {
            start: consumed.start,
            end: consumed.end,
        };
        if !self.is_legacy()
            || !owner_root.is_finite()
            || !child.is_finite()
            || !self.root_span.contains(span)
            || if self.consumes_legacy_operand() {
                span != self.target_span
            } else {
                span.start > self.target_span.start || self.target_span.end >= span.end
            }
            || self.bound()?.checked_add(256)? > MAX_BYTES
        {
            return None;
        }
        let result = json!({
            "selector": self, "status":"ok", "ownerRoot":{"kind":"number","value":owner_root},
            "nodes":[{"path":[],"span":span,"value":{"kind":"number","value":child}}]
        });
        (serde_json::to_vec(&result).ok()?.len() <= MAX_BYTES).then_some(result)
    }

    pub(crate) fn owner_is_ordinary(&self, state: &EvaluationState) -> bool {
        drawable_provenance(state)(&self.element_id)
    }

    pub(crate) fn terminal_kind(&self, element: &Value) -> Option<&'static str> {
        let key = self.parameter_key();
        if self.is_legacy() {
            if !element.get("parentGroupId").map_or(true, Value::is_null) {
                return None;
            }
            return match (element_type(element)?, key) {
                ("freePoint", "x" | "y") => Some("point"),
                ("bezierCurve", key)
                    if self.mode == InspectionMode::Ordinary
                        && super::super::bezier_evaluator::is_legacy_bezier_knot_slot(key) =>
                {
                    Some("bezierCurve")
                }
                ("polyline", key)
                    if self.mode == InspectionMode::Ordinary
                        && super::super::line_evaluators::legacy_polyline_slot(key).is_some() =>
                {
                    Some("polyline")
                }
                ("line", "startPoint:x" | "startPoint:y" | "endPoint:x" | "endPoint:y")
                    if self.mode == InspectionMode::Ordinary =>
                {
                    Some("line")
                }
                _ => None,
            };
        }
        match (element_type(element)?, key) {
            ("freePoint", "x" | "y") | ("polarOffsetPoint", "angleDeg" | "distance") => {
                Some("point")
            }
            ("divisionPoint", "ratio" | "distance")
                if element.pointer("/placement/kind").and_then(Value::as_str) == Some(key) =>
            {
                Some("point")
            }
            ("text", "fontSize" | "angleDeg") => Some("text"),
            _ => None,
        }
    }

    pub(crate) fn parse(input: &Value) -> Option<Self> {
        let fields = input.as_object()?;
        let consumed = fields.contains_key("consumedOperand");
        if fields.len() != if consumed { 8 } else { 7 }
            || !matches!(
                fields.get("ownerKind")?.as_str()?,
                "drawableNumeric" | "drawableNumericLiteral" | "drawableLegacyNumeric"
            )
        {
            return None;
        }
        if consumed
            && (!fields.get("consumedOperand")?.as_bool()?
                || fields.get("ownerKind")?.as_str()? != "drawableLegacyNumeric")
        {
            return None;
        }
        let id = fields.get("elementId")?.as_str()?;
        if id.is_empty() || id.len() > MAX_BYTES {
            return None;
        }
        if fields.get("parameterKey")?.as_str()?.len() > 180 {
            return None;
        }
        let route = fields.get("targetPath")?.as_array()?;
        if route.len() >= MAX_NODES {
            return None;
        }
        let mut path = 2;
        for (index, raw) in route.iter().enumerate() {
            let role = Role::from_closed_json(raw)?;
            if role == Role::Index {
                return None;
            }
            path = append_role_bound(path, role, index > 0)?;
            if path > MAX_BYTES {
                return None;
            }
        }
        let selector = Self::deserialize(input).ok()?;
        if selector.root_span.end as u64 > MAX_SAFE_INTEGER
            || !selector.root_span.contains(selector.target_span)
            || match &selector.parameter_key {
                DrawableNumericParameterKey::Fixed(_) => false,
                DrawableNumericParameterKey::Compound(key) => {
                    !selector.is_legacy()
                        || (super::super::line_evaluators::legacy_polyline_slot(key).is_none()
                            && !super::super::bezier_evaluator::is_legacy_bezier_knot_slot(key))
                }
            }
            || !selector.is_legacy() && selector.parameter_key().contains(':')
            || selector.is_literal()
                && (selector.root_span.start != 0
                    || selector.root_span != selector.target_span
                    || !selector.target_path.is_empty())
            || selector.is_legacy()
                && (selector.root_span.start != 0
                    || !selector.target_path.is_empty()
                    || !matches!(
                        selector.parameter_key(),
                        "x" | "y" | "startPoint:x" | "startPoint:y" | "endPoint:x" | "endPoint:y"
                    ) && super::super::line_evaluators::legacy_polyline_slot(
                        selector.parameter_key(),
                    )
                    .is_none()
                        && !super::super::bezier_evaluator::is_legacy_bezier_knot_slot(
                            selector.parameter_key(),
                        )
                    || !consumed
                        && (selector.target_span.end - selector.target_span.start != 1
                            || selector.root_span.end == selector.target_span.end))
            || selector.bound()? > MAX_BYTES
        {
            return None;
        }
        (serde_json::to_vec(&selector).ok()?.len() <= MAX_BYTES).then_some(selector)
    }

    fn bound(&self) -> Option<usize> {
        let path = self
            .target_path
            .iter()
            .enumerate()
            .try_fold(2, |bytes, (index, role)| {
                append_role_bound(bytes, *role, index > 0)
            })?;
        object_bound(&[
            ("mode", string_bound("ordinary")?),
            (
                "ownerKind",
                string_bound(if self.is_literal() {
                    "drawableNumericLiteral"
                } else if self.is_legacy() {
                    "drawableLegacyNumeric"
                } else {
                    "drawableNumeric"
                })?,
            ),
            ("elementId", string_bound(&self.element_id)?),
            ("parameterKey", string_bound(self.parameter_key())?),
            ("rootSpan", span_bound()?),
            ("targetSpan", span_bound()?),
            ("targetPath", path),
        ])
    }

    pub(crate) fn matches_finite_literal_slot(&self, element: &Value) -> bool {
        if !self.is_literal() || self.terminal_kind(element).is_none() {
            return false;
        }
        let slot = if element_type(element) == Some("divisionPoint") {
            element.pointer("/placement/value")
        } else {
            element.get(self.parameter_key())
        };
        slot.and_then(Value::as_f64).is_some_and(f64::is_finite)
    }

    pub(crate) fn literal_result(&self, applied: f64) -> Option<Value> {
        if !self.is_literal() || !applied.is_finite() || self.bound()?.checked_add(256)? > MAX_BYTES
        {
            return None;
        }
        let value = json!({ "kind": "number", "value": applied });
        let result = json!({
            "selector": self, "status": "ok", "ownerRoot": value,
            "nodes": [{ "path": [], "span": self.root_span, "value": value }]
        });
        (serde_json::to_vec(&result).ok()?.len() <= MAX_BYTES).then_some(result)
    }

    pub(crate) fn unavailable(&self) -> Option<Value> {
        if object_bound(&[
            ("selector", self.bound()?),
            ("status", string_bound("unavailable")?),
            ("reason", string_bound("not-provable")?),
        ])? > MAX_BYTES
        {
            return None;
        }
        let result = json!({ "selector": self, "status": "unavailable", "reason": "not-provable" });
        (serde_json::to_vec(&result).ok()?.len() <= MAX_BYTES).then_some(result)
    }
}

/// Closed B2 property selector. Source establishes the authored slot; the
/// evaluator establishes which carrier actually supplied its consumed value.
#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
enum DrawablePropertySourceKind {
    Literal,
    Binding,
    Expression,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
enum DrawablePropertyOwnerKind {
    DrawableProperty,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
enum DrawablePropertyKey {
    Closed,
    SuppressTrimWarnings,
    SourcePath,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct DrawablePropertyInspectionSelector {
    owner_kind: DrawablePropertyOwnerKind,
    pub(crate) mode: InspectionMode,
    pub(crate) element_id: String,
    parameter_key: DrawablePropertyKey,
    root_span: Span,
    target_span: Span,
    target_path: Vec<Role>,
    source_kind: DrawablePropertySourceKind,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    binding_id: Option<String>,
}

impl DrawablePropertyInspectionSelector {
    pub(crate) fn parameter_key(&self) -> &'static str {
        match self.parameter_key {
            DrawablePropertyKey::Closed => "closed",
            DrawablePropertyKey::SuppressTrimWarnings => "suppressTrimWarnings",
            DrawablePropertyKey::SourcePath => "sourcePath",
        }
    }

    pub(crate) fn property_type(&self) -> ScalarType {
        match self.parameter_key {
            DrawablePropertyKey::SourcePath => ScalarType::String,
            _ => ScalarType::Boolean,
        }
    }

    pub(crate) fn terminal_kind(&self, element: &Value) -> Option<&'static str> {
        if !element.get("parentGroupId").map_or(true, Value::is_null) {
            return None;
        }
        match (element_type(element)?, self.parameter_key) {
            (
                "offsetLine",
                DrawablePropertyKey::Closed | DrawablePropertyKey::SuppressTrimWarnings,
            ) => Some("offsetLine"),
            ("image", DrawablePropertyKey::SourcePath) => Some("image"),
            _ => None,
        }
    }

    pub(crate) fn is_literal(&self) -> bool {
        self.source_kind == DrawablePropertySourceKind::Literal
    }

    pub(crate) fn matches_binding(&self, binding_id: &str) -> bool {
        self.source_kind == DrawablePropertySourceKind::Binding
            && self.binding_id.as_deref() == Some(binding_id)
    }

    pub(crate) fn is_expression(&self) -> bool {
        self.source_kind == DrawablePropertySourceKind::Expression
    }

    pub(crate) fn slot_value(&self, element: &Value) -> Option<ScalarValue> {
        let slot = element.get(self.parameter_key())?;
        match self.property_type() {
            ScalarType::Boolean => slot.as_bool().map(ScalarValue::Boolean),
            ScalarType::String => slot
                .as_str()
                .map(|value| ScalarValue::String(value.to_owned())),
            _ => None,
        }
    }

    pub(crate) fn parse(input: &Value) -> Option<Self> {
        let fields = input.as_object()?;
        let has_binding = fields.contains_key("bindingId");
        if fields.len() != if has_binding { 9 } else { 8 } {
            return None;
        }
        let id = fields.get("elementId")?.as_str()?;
        if id.is_empty() || id.len() > MAX_BYTES {
            return None;
        }
        if has_binding {
            let binding = fields.get("bindingId")?.as_str()?;
            if binding.is_empty() || binding.len() > MAX_BYTES {
                return None;
            }
        }
        let path = fields.get("targetPath")?.as_array()?;
        if path.len() >= MAX_NODES {
            return None;
        }
        let mut bytes = 2;
        for (index, raw) in path.iter().enumerate() {
            let role = Role::from_closed_json(raw)?;
            if role == Role::Index {
                return None;
            }
            bytes = append_role_bound(bytes, role, index > 0)?;
            if bytes > MAX_BYTES {
                return None;
            }
        }
        let selector = Self::deserialize(input).ok()?;
        if selector.root_span.end as u64 > MAX_SAFE_INTEGER
            || !selector.root_span.contains(selector.target_span)
            || has_binding != (selector.source_kind == DrawablePropertySourceKind::Binding)
            || !selector.is_expression()
                && (selector.root_span != selector.target_span || !selector.target_path.is_empty())
            || selector.bound()? > MAX_BYTES
        {
            return None;
        }
        (serde_json::to_vec(&selector).ok()?.len() <= MAX_BYTES).then_some(selector)
    }

    fn bound(&self) -> Option<usize> {
        let path = self
            .target_path
            .iter()
            .enumerate()
            .try_fold(2, |bytes, (index, role)| {
                append_role_bound(bytes, *role, index > 0)
            })?;
        let mut fields = vec![
            ("ownerKind", string_bound("drawableProperty")?),
            ("mode", string_bound("ordinary")?),
            ("elementId", string_bound(&self.element_id)?),
            ("parameterKey", string_bound(self.parameter_key())?),
            ("rootSpan", span_bound()?),
            ("targetSpan", span_bound()?),
            ("targetPath", path),
            ("sourceKind", string_bound("expression")?),
        ];
        if let Some(binding_id) = &self.binding_id {
            fields.push(("bindingId", string_bound(binding_id)?));
        }
        object_bound(&fields)
    }

    pub(crate) fn result(
        &self,
        value: &ScalarValue,
        frame: Option<&InspectionFrame>,
    ) -> Option<Value> {
        let ty = match (self.property_type(), value) {
            (ScalarType::Boolean, ScalarValue::Boolean(_)) => "boolean",
            (ScalarType::String, ScalarValue::String(_)) => "string",
            _ => return None,
        };
        let published = value_json(value);
        if self.is_expression() {
            return frame?.result_for(
                self,
                self.bound()?,
                &json!({"status":"ok","type":{"kind":ty},"value":published}),
            );
        }
        if frame.is_some()
            || self
                .bound()?
                .checked_add(value_bound(value)?.checked_mul(2)?)?
                .checked_add(256)?
                > MAX_BYTES
        {
            return None;
        }
        let result = json!({"selector":self,"status":"ok","ownerRoot":published,"nodes":[{"path":[],"span":self.root_span,"value":published}]});
        (serde_json::to_vec(&result).ok()?.len() <= MAX_BYTES).then_some(result)
    }

    pub(crate) fn unavailable(&self) -> Option<Value> {
        if self.bound()?.checked_add(128)? > MAX_BYTES {
            return None;
        }
        let result = json!({"selector":self,"status":"unavailable","reason":"not-provable"});
        (serde_json::to_vec(&result).ok()?.len() <= MAX_BYTES).then_some(result)
    }
}

fn string_bound(value: &str) -> Option<usize> {
    2usize.checked_add(value.encode_utf16().count().checked_mul(6)?)
}

// Conservative JSON byte accounting for the closed selector/result shapes.
const NUMBER_BOUND: usize = 32;

fn object_bound(fields: &[(&str, usize)]) -> Option<usize> {
    fields
        .iter()
        .try_fold(2 + fields.len().saturating_sub(1), |bytes, (key, value)| {
            bytes
                .checked_add(string_bound(key)?)?
                .checked_add(1)?
                .checked_add(*value)
        })
}

fn span_bound() -> Option<usize> {
    object_bound(&[("start", NUMBER_BOUND), ("end", NUMBER_BOUND)])
}

fn role_bound(role: Role) -> Option<usize> {
    let name = match role {
        Role::Operand => "operand",
        Role::Left => "left",
        Role::Right => "right",
        Role::Expression => "expression",
        Role::Condition => "condition",
        Role::Then => "then",
        Role::Else => "else",
        Role::Index => "index",
        Role::Argument { .. } => "argument",
        Role::GeometryArgumentIndex { .. } => "geometryArgumentIndex",
        Role::Arm { .. } => "arm",
    };
    let role_field = ("role", string_bound(name)?);
    if matches!(
        role,
        Role::Argument { .. } | Role::Arm { .. } | Role::GeometryArgumentIndex { .. }
    ) {
        object_bound(&[role_field, ("index", NUMBER_BOUND)])
    } else {
        object_bound(&[role_field])
    }
}

fn append_role_bound(bytes: usize, role: Role, has_parent_role: bool) -> Option<usize> {
    bytes
        .checked_add(usize::from(has_parent_role))?
        .checked_add(role_bound(role)?)
}

fn selector_bound(
    mode: &str,
    binding_id: &str,
    version: Option<(&str, &str)>,
    path: usize,
) -> Option<usize> {
    let span = span_bound()?;
    let common = [
        ("mode", string_bound(mode)?),
        ("bindingId", string_bound(binding_id)?),
        ("sourceOrder", NUMBER_BOUND),
        ("rootSpan", span),
        ("targetSpan", span),
        ("targetPath", path),
    ];
    let base = object_bound(&common)?;
    if let Some((version_id, statement_id)) = version {
        // Extra fields add two separators to the same object.
        base.checked_add(object_bound(&[
            ("versionId", string_bound(version_id)?),
            ("statementId", string_bound(statement_id)?),
        ])?)?
        .checked_sub(1)
    } else {
        Some(base)
    }
}

impl InspectionSelector {
    pub(crate) fn matches_root(&self, expression: &TypedScalarExpression) -> bool {
        super::condition_evaluation_trace::node_span(expression)
            == (self.root_span.start, self.root_span.end)
    }

    pub(crate) fn parse(input: &Value) -> Option<Self> {
        let fields = input.as_object()?;
        let mode = fields.get("mode")?.as_str()?;
        let id = |key| {
            fields
                .get(key)?
                .as_str()
                .filter(|id| !id.is_empty() && id.len() <= MAX_BYTES)
        };
        let graph_fields = usize::from(fields.contains_key("graphLineCallerId"));
        if graph_fields == 1 {
            id("graphLineCallerId")?;
        }
        let version = match mode {
            "ordinary" if fields.len() == 6 + graph_fields => None,
            "ordered" if fields.len() == 8 + graph_fields => {
                Some((id("versionId")?, id("statementId")?))
            }
            _ => return None,
        };
        let route = fields.get("targetPath")?.as_array()?;
        if route.len() >= MAX_NODES {
            return None;
        }
        let mut path = 2;
        for (index, raw) in route.iter().enumerate() {
            let role = Role::from_closed_json(raw)?;
            if role == Role::Index && mode != "ordered" {
                return None;
            }
            path = append_role_bound(path, role, index > 0)?;
            if path > MAX_BYTES {
                return None;
            }
        }
        if selector_bound(mode, id("bindingId")?, version, path)? > MAX_BYTES {
            return None;
        }
        let selector = Self::deserialize(input).ok()?;
        if selector.source_order as u64 > MAX_SAFE_INTEGER
            || selector.root_span.end as u64 > MAX_SAFE_INTEGER
            || !selector.root_span.contains(selector.target_span)
            || selector.graph_line_caller_id.is_some()
                && (!selector.target_path.is_empty() || selector.target_span != selector.root_span)
        {
            return None;
        }
        (serde_json::to_vec(&selector).ok()?.len() <= MAX_BYTES).then_some(selector)
    }

    pub(super) fn owns_record_collection_declaration(
        &self,
        version: &super::mutation_payload::ValidatedBindingVersion,
    ) -> bool {
        self.mode == InspectionMode::Ordered
            && self.graph_line_caller_id.is_none()
            && self.binding_id == version.binding_id
            && self.source_order == version.source_order
            && self.version_id.as_deref() == Some(version.version_id.as_str())
            && self.statement_id.as_deref() == Some(version.statement_id.as_str())
            && version.version_id == version.statement_id
            && self.binding_id.strip_prefix("binding:") == Some(version.statement_id.as_str())
            && version
                .control
                .get("ownerChain")
                .and_then(Value::as_array)
                .is_some_and(Vec::is_empty)
            && matches!(&version.kind,super::mutation_payload::ValidatedBindingVersionKind::Declare{initializer:Some(root)} if self.matches_root(root))
    }

    pub(crate) fn bind_graph_line_proof(&mut self, raw: Option<&Value>) {
        let Some(caller) = self.graph_line_caller_id.as_deref() else {
            return;
        };
        let Some(raw) = raw else {
            return;
        };
        // Validate sizes before cloning a projection from the supplied document.
        let Some(ids) = raw.get("instanceIds").and_then(Value::as_array) else {
            return;
        };
        if ids.first().and_then(Value::as_str) != Some(caller) || ids.len() > 256 {
            return;
        }
        let unique: HashSet<&str> = ids.iter().filter_map(Value::as_str).collect();
        if unique.len() != ids.len()
            || unique
                .iter()
                .any(|id| id.is_empty() || id.len() > MAX_BYTES)
            || unique.iter().map(|id| id.len()).sum::<usize>() > MAX_BYTES / 6
        {
            return;
        }
        if raw.get("bindingId").and_then(Value::as_str) != Some(self.binding_id.as_str())
            || raw.get("sourceOrder").and_then(Value::as_u64) != Some(self.source_order as u64)
            || !raw
                .get("elementId")
                .and_then(Value::as_str)
                .is_some_and(|id| !id.is_empty() && id.len() <= MAX_BYTES)
        {
            return;
        }
        let identity_bytes = unique.iter().map(|id| id.len()).sum::<usize>()
            + self.binding_id.len()
            + raw
                .get("elementId")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .len();
        let carry_bytes = if let Some(selection) = raw.get("selection").filter(|selection| {
            selection.get("kind").and_then(Value::as_str) == Some("carryProperty")
        }) {
            let Some(parts) = ["carryBindingId", "ownerStatementId", "nextElementId"]
                .iter()
                .try_fold(0_usize, |bytes, key| {
                    selection
                        .get(key)?
                        .as_str()
                        .filter(|id| !id.is_empty() && id.len() <= MAX_BYTES)
                        .and_then(|id| bytes.checked_add(id.len()))
                })
            else {
                return;
            };
            match selection.get("generatedNextTemplateId") {
                Some(value) => {
                    let Some(id) = value
                        .as_str()
                        .filter(|id| !id.is_empty() && id.len() <= MAX_BYTES)
                    else {
                        return;
                    };
                    parts.saturating_add(id.len())
                }
                None => parts,
            }
        } else {
            0
        };
        let generated_bytes = if let Some(selection) = raw.get("selection").filter(|selection| {
            selection.get("kind").and_then(Value::as_str) == Some("generatedProperty")
        }) {
            let Some(loop_id) = selection
                .get("loopId")
                .and_then(Value::as_str)
                .filter(|id| !id.is_empty() && id.len() <= MAX_BYTES)
            else {
                return;
            };
            loop_id.len()
        } else {
            0
        };
        if 4096
            + identity_bytes
                .saturating_add(carry_bytes)
                .saturating_add(generated_bytes)
                .saturating_mul(6)
            > MAX_BYTES
        {
            return;
        }
        self.graph_line_proof = SelectedGraphLineProof::deserialize(raw)
            .ok()
            .filter(|proof| {
                proof.binding_id == self.binding_id && proof.source_order == self.source_order
            });
    }

    pub(crate) fn graph_carry_witness(&self) -> Option<(&str, &str, &str, &str, Option<&str>)> {
        let proof = self.graph_line_proof.as_ref()?;
        if let GraphLineSelection::CarryProperty {
            carry_binding_id,
            owner_statement_id,
            next_element_id,
            generated_next_template_id,
        } = &proof.selection
        {
            Some((
                &proof.element_id,
                owner_statement_id,
                carry_binding_id,
                next_element_id,
                generated_next_template_id.as_deref(),
            ))
        } else {
            None
        }
    }

    pub(crate) fn graph_line_terminals_are_proven(
        &self,
        terminal: impl FnMut(&str) -> bool,
    ) -> bool {
        self.graph_line_caller_id.is_none()
            || self
                .graph_line_proof
                .as_ref()
                .is_some_and(|proof| proof.instance_ids.iter().map(String::as_str).all(terminal))
    }

    pub(crate) fn condition_nodes_required(&self) -> usize {
        self.target_path.len() + 1
    }

    pub(crate) fn read_condition_trace(
        &self,
        root: &Node,
        trace: &Value,
        max_bytes: usize,
    ) -> OccurrenceValue {
        let mut current = root;
        let mut target = root;
        if !self.matches_root(root)
            || !trace["nodes"]
                .as_array()
                .is_some_and(|nodes| !nodes.is_empty())
        {
            return OccurrenceValue::Unproven;
        }
        // Resolve the exact source path before allowing an absent trace edge to
        // mean unreachable. No condition expression is evaluated here.
        fn child_for(node: &Node, role: Role) -> Option<&Node> {
            shape(
                node, false, true, true, false, false, false, None, false, false,
            )?
            .2
            .into_iter()
            .find(|(step, _)| *step == role)
            .map(|(_, child)| child)
        }
        for &role in &self.target_path {
            let Some(child) = child_for(target, role) else {
                return OccurrenceValue::Unproven;
            };
            target = child;
        }
        if super::condition_evaluation_trace::node_span(target)
            != (self.target_span.start, self.target_span.end)
        {
            return OccurrenceValue::Unproven;
        }
        let Some(nodes) = trace["nodes"].as_array() else {
            return OccurrenceValue::Unproven;
        };
        let Some(mut index) = trace["rootNodeIndex"]
            .as_u64()
            .and_then(|index| usize::try_from(index).ok())
            .filter(|&index| index == nodes.len() - 1)
        else {
            return OccurrenceValue::Unproven;
        };
        if trace["finalEvaluation"]["status"] == "error" {
            return OccurrenceValue::Failed;
        }
        if trace["finalEvaluation"]["status"] != "ok"
            || trace["finalEvaluation"]["type"]["kind"] != "boolean"
            || trace["finalEvaluation"] != nodes[index]["evaluation"]
        {
            return OccurrenceValue::Unproven;
        }
        fn same_node(node: &Value, authored: &Node) -> bool {
            let (start, end) = super::condition_evaluation_trace::node_span(authored);
            node["kind"] == super::condition_evaluation_trace::node_kind(authored)
                && node["span"]["start"].as_u64() == Some(start as u64)
                && node["span"]["end"].as_u64() == Some(end as u64)
        }
        if !same_node(&nodes[index], current) {
            return OccurrenceValue::Unproven;
        }
        for &role in &self.target_path {
            let Some(child) = child_for(current, role) else {
                return OccurrenceValue::Unproven;
            };
            let Some(children) = nodes[index]["children"].as_array() else {
                return OccurrenceValue::Unproven;
            };
            let serialized = serde_json::to_value(role).expect("inspection role serializes");
            let mut edges = children.iter().filter(|edge| {
                edge["role"] == serialized["role"] && edge["argumentIndex"] == serialized["index"]
            });
            let Some(edge) = edges.next() else {
                return OccurrenceValue::Unreached;
            };
            let Some(next) = edge["nodeIndex"]
                .as_u64()
                .and_then(|next| usize::try_from(next).ok())
                .filter(|&next| next < index)
            else {
                return OccurrenceValue::Unproven;
            };
            if edges.next().is_some() || !same_node(&nodes[next], child) {
                return OccurrenceValue::Unproven;
            }
            current = child;
            index = next;
        }
        if nodes[index]["evaluation"]["status"] != "ok" {
            return OccurrenceValue::Failed;
        }
        let value = &nodes[index]["evaluation"]["value"];
        let Some(bytes) = value_json_bound(value) else {
            return OccurrenceValue::Unproven;
        };
        if bytes > max_bytes {
            return OccurrenceValue::Budget;
        }
        OccurrenceValue::Value(value.clone())
    }

    fn bound(&self) -> Option<usize> {
        let mode = match self.mode {
            InspectionMode::Ordinary => "ordinary",
            InspectionMode::Ordered => "ordered",
        };
        let path = self
            .target_path
            .iter()
            .enumerate()
            .try_fold(2, |bytes, (index, role)| {
                append_role_bound(bytes, *role, index > 0)
            })?;
        let version = self.version_id.as_deref().zip(self.statement_id.as_deref());
        let bound = selector_bound(mode, &self.binding_id, version, path)?;
        if let Some(caller) = &self.graph_line_caller_id {
            bound.checked_add(1 + string_bound("graphLineCallerId")? + 1 + string_bound(caller)?)
        } else {
            Some(bound)
        }
    }

    pub(crate) fn unavailable(&self) -> Option<Value> {
        if object_bound(&[
            ("selector", self.bound()?),
            ("status", string_bound("unavailable")?),
            ("reason", string_bound("not-provable")?),
        ])? > MAX_BYTES
        {
            return None;
        }
        let result = json!({ "selector": self, "status": "unavailable", "reason": "not-provable" });
        (serde_json::to_vec(&result).ok()?.len() <= MAX_BYTES).then_some(result)
    }
}

#[derive(Clone, Copy)]
enum Primitive {
    Number,
    Boolean,
    String,
}

impl Primitive {
    fn from(ty: &ScalarType) -> Option<Self> {
        match ty {
            ScalarType::Number => Some(Self::Number),
            ScalarType::Boolean => Some(Self::Boolean),
            ScalarType::String => Some(Self::String),
            _ => None,
        }
    }

    fn value(self, evaluation: &ScalarEvaluation) -> Option<&ScalarValue> {
        match (self, evaluation) {
            (
                Self::Number,
                ScalarEvaluation::Ok {
                    r#type: ScalarType::Number,
                    value: value @ ScalarValue::Number(n),
                },
            ) if n.is_finite() => Some(value),
            (
                Self::Boolean,
                ScalarEvaluation::Ok {
                    r#type: ScalarType::Boolean,
                    value: value @ ScalarValue::Boolean(_),
                },
            )
            | (
                Self::String,
                ScalarEvaluation::Ok {
                    r#type: ScalarType::String,
                    value: value @ ScalarValue::String(_),
                },
            ) => Some(value),
            _ => None,
        }
    }
}

type Node = TypedScalarExpression;
type NodeShape<'a> = (Span, Primitive, Vec<(Role, &'a Node)>);

fn ordinary_order(order: f64) -> bool {
    order.is_finite() && order >= 0.0
}

fn ordinary_value_occurrence(occurrence: &GeometryValueOccurrence) -> bool {
    !occurrence.source_statement_id.is_empty()
        && occurrence.instance_path.is_empty()
        && occurrence.mapped_member_index.is_none()
        && occurrence.runtime_generation.is_none()
}

fn ordinary_stage(path: Option<&[String]>) -> bool {
    matches!(path, None | Some([])) || matches!(path, Some([stage]) if stage == "final")
}

fn ordinary_geometry_target(target: &ScalarExpressionResolvedGeometryTarget) -> bool {
    !target.statement_id.is_empty()
        && ordinary_order(target.statement_index)
        && ordinary_stage(target.stage_path.as_deref())
        && target.geometry_value_binder_id.is_none()
        && target.for_group_template_element_id.is_none()
        && target.for_group_target_source_order.is_none()
        && target.for_group_index.is_none()
        && match &target.geometry_value_occurrence {
            None => true,
            Some(occurrence) => {
                ordinary_value_occurrence(occurrence)
                    && occurrence.source_statement_id == target.statement_id
            }
        }
}

fn ordinary_point_key(point_key: Option<&str>) -> bool {
    matches!(point_key, None | Some("start" | "end" | "center"))
}

fn generated_geometry_target_index(
    target: &ScalarExpressionResolvedGeometryTarget,
) -> Option<(&str, &Node)> {
    let template = target.for_group_template_element_id.as_deref()?;
    let index = target.for_group_index.as_deref()?;
    (!template.is_empty()
        && template == target.statement_id
        && ordinary_order(target.for_group_target_source_order?)
        && target.geometry_value_occurrence.is_none()
        && target.geometry_value_binder_id.is_none()
        && super::expression_evaluator::static_expression_type(index) == Some(ScalarType::Number))
    .then_some((template, index))
}

fn literal_generated_distance_index(root: &Node) -> Option<&Node> {
    let Node::Call {
        args,
        target: TypedScalarCallTarget::Builtin(BuiltinFunctionName::Distance),
        ..
    } = root
    else {
        return None;
    };
    let [TypedBuiltinArgument::GeometryReference {
        target: Some(selected),
        ..
    }, TypedBuiltinArgument::GeometryReference {
        target: Some(anchor),
        ..
    }] = args.as_slice()
    else {
        return None;
    };
    let (_, index) = generated_geometry_target_index(selected)?;
    (ordinary_geometry_target(anchor)
        && matches!(index,
        Node::NumberLiteral { value, r#type: ScalarType::Number, .. }
            if value.fract() == 0.0 && *value >= 0.0 && *value <= MAX_SAFE_INTEGER as f64))
    .then_some(index)
}

// Geometry operands remain opaque; successful evaluation of the call is the
// only source of the result. The compiler's argument order remains unchanged.
fn ordinary_geometry_call(
    name: BuiltinFunctionName,
    args: &[TypedBuiltinArgument],
    allow_indexed: bool,
    allow_carry: bool,
    allow_generated: bool,
) -> bool {
    let target_proved_shape = |target: &ScalarExpressionResolvedGeometryTarget| {
        ordinary_geometry_target(target)
            || allow_generated && generated_geometry_target_index(target).is_some()
            || allow_carry
                && target.geometry_value_binder_id.as_ref() == Some(&target.statement_id)
                && !target.statement_id.is_empty()
                && ordinary_order(target.statement_index)
                && target.geometry_value_occurrence.is_none()
                && target.for_group_template_element_id.is_none()
                && target.for_group_target_source_order.is_none()
                && target.for_group_index.is_none()
                && target.stage_path.is_none()
    };
    name.is_geometry()
        && name.argument_signatures().iter().any(|signature| {
            signature.len() == args.len()
                && signature.iter().zip(args).all(|(parameter, argument)| {
                    match (parameter, argument) {
                        (BuiltinArgumentType::Scalar, TypedBuiltinArgument::Scalar { .. }) => true,
                        (
                            parameter,
                            TypedBuiltinArgument::GeometryCollectionArgument {
                                endpoint_key,
                                expected_geometry_type,
                                collection_value_id,
                                collection_length,
                                target_source_order,
                                stage_path,
                                index,
                            },
                        ) if allow_indexed => {
                            let slot_matches = match parameter {
                                BuiltinArgumentType::Geometry(expected) => {
                                    endpoint_key.is_none() && expected_geometry_type == expected
                                }
                                BuiltinArgumentType::GeometryEndpoint => {
                                    endpoint_key.is_some()
                                        && *expected_geometry_type == GeometryInterfaceType::Path
                                }
                                _ => false,
                            };
                            slot_matches
                                && !collection_value_id.is_empty()
                                && ordinary_order(*target_source_order)
                                && valid_collection_length(*collection_length)
                                && stage_path.is_none()
                                && super::expression_evaluator::static_expression_type(index)
                                    == Some(ScalarType::Number)
                        }
                        (
                            BuiltinArgumentType::Geometry(expected),
                            TypedBuiltinArgument::GeometryReference {
                                expected_geometry_type,
                                target: Some(target),
                            },
                        ) => {
                            expected_geometry_type == expected
                                && target_proved_shape(target)
                                && (target.geometry_type == *expected
                                    || *expected == GeometryInterfaceType::Path
                                        && target.geometry_type == GeometryInterfaceType::Line)
                                && (target.point_key.is_none()
                                    || *expected == GeometryInterfaceType::Point
                                        && ordinary_point_key(target.point_key.as_deref()))
                        }
                        (
                            BuiltinArgumentType::GeometryEndpoint,
                            TypedBuiltinArgument::GeometryEndpoint {
                                target: Some(target),
                                ..
                            },
                        ) => {
                            target_proved_shape(target)
                                && target.geometry_type == GeometryInterfaceType::Path
                                && target.point_key.is_none()
                        }
                        _ => false,
                    }
                })
        })
}

pub(crate) fn drawable_provenance<'state>(
    state: &'state EvaluationState,
) -> impl FnMut(&str) -> bool + 'state {
    let mut checked = HashMap::new();
    let mut remaining = MAX_NODES;
    // Follow the actual runtime parent chain, not prefixes or Source spelling.
    // Materialized Module exports are children of a moduleInstance even when
    // their scalar operand has already been lowered to a plain drawable ID.
    move |id| {
        if let Some(&allowed) = checked.get(id) {
            return allowed;
        }
        let lookup = |key| {
            state
                .elements_by_id
                .get(key)
                .and_then(|index| state.elements.get(*index))
        };
        let mut element = lookup(id);
        let mut valid = element.is_some_and(|element| matches!(
            element_type(element),
            Some(ty) if !matches!(ty, "moduleInstance" | "forGroup" | "conditionalGroup" | "group")
        ));
        while valid {
            let Some(parent) = element.and_then(|element| element.get("parentGroupId")) else {
                break;
            };
            if parent.is_null() {
                break;
            }
            let Some(next) = remaining.checked_sub(1) else {
                valid = false;
                break;
            };
            remaining = next;
            element = parent.as_str().and_then(lookup);
            valid = element.and_then(element_type) == Some("group");
        }
        checked.insert(id.to_owned(), valid);
        valid
    }
}

fn valid_collection_length(length: Option<f64>) -> bool {
    length.map_or(true, |length| {
        ordinary_order(length) && length.fract() == 0.0 && length <= MAX_SAFE_INTEGER as f64
    })
}

fn collection_length_node(node: &Node) -> bool {
    matches!(
        node,
        Node::GeometryProperty {
            element_id, property, collection_value_id: Some(id), collection_length,
            target_source_order, r#type: ScalarType::Number,
            geometry_value_occurrence: None, geometry_value_binder_id: None, geometry_carry: false,
            geometry_value_point_key: None, for_group_template_element_id: None,
            for_group_target_source_order: None, for_group_index: None,
            geometry_collection_property_argument: None, geometry_collection_declared_member_type: None,
            geometry_collection_point_key: None, stage_path: None, ..
        } if element_id.is_empty() && property == "length" && !id.is_empty()
            && ordinary_order(*target_source_order) && valid_collection_length(*collection_length)
    )
}

fn indexed_geometry_property_index(node: &Node) -> Option<&Node> {
    let Node::GeometryProperty {
        element_id,
        property,
        geometry_collection_property_argument: Some(argument),
        geometry_collection_declared_member_type: Some(kind),
        collection_value_id: None,
        geometry_value_occurrence: None,
        geometry_value_binder_id: None,
        geometry_collection_point_key: None,
        for_group_template_element_id: None,
        for_group_index: None,
        target_source_order: order,
        r#type: ScalarType::Number,
        ..
    } = node
    else {
        return None;
    };
    let TypedBuiltinArgument::GeometryCollectionArgument {
        endpoint_key: None,
        expected_geometry_type,
        collection_value_id,
        collection_length,
        target_source_order,
        stage_path: None,
        index,
    } = argument.as_ref()
    else {
        return None;
    };
    let compatible = match property.as_str() {
        "length" => {
            matches!(
                kind,
                GeometryInterfaceType::Line | GeometryInterfaceType::Path
            ) && *expected_geometry_type == GeometryInterfaceType::Path
        }
        "x" | "y" => {
            *kind == GeometryInterfaceType::Point
                && *expected_geometry_type == GeometryInterfaceType::Point
        }
        _ => false,
    };
    (compatible
        && element_id.is_empty()
        && !collection_value_id.is_empty()
        && order == target_source_order
        && ordinary_order(*target_source_order)
        && valid_collection_length(*collection_length)
        && super::expression_evaluator::static_expression_type(index) == Some(ScalarType::Number))
    .then_some(index.as_ref())
}

fn proved_mapped_member_in_borrowed_index(
    node: &Node,
    borrowed: &Node,
    state: &EvaluationState,
) -> bool {
    let (start, end) = super::condition_evaluation_trace::node_span(node);
    let (borrowed_start, borrowed_end) = super::condition_evaluation_trace::node_span(borrowed);
    if start < borrowed_start || end > borrowed_end {
        return false;
    }
    let Some(Node::NumberLiteral { value, .. }) = indexed_geometry_property_index(node) else {
        return false;
    };
    if !ordinary_order(*value) || value.fract() != 0.0 || *value > MAX_SAFE_INTEGER as f64 {
        return false;
    }
    let Node::GeometryProperty {
        geometry_collection_property_argument: Some(argument),
        ..
    } = node
    else {
        return false;
    };
    let TypedBuiltinArgument::GeometryCollectionArgument {
        collection_value_id,
        ..
    } = argument.as_ref()
    else {
        return false;
    };
    let Some(GeometryInputCollectionNode::Leaf { targets }) = state
        .geometry_collection_nodes
        .get(collection_value_id)
        .map(|node| node.as_ref())
    else {
        return false;
    };
    matches!(
        targets.get(*value as usize),
        Some(GeometryInputTarget::GeometryValueMap { occurrence, .. })
            if occurrence.source_statement_id == *collection_value_id &&
                occurrence.instance_path.is_empty() &&
                occurrence.mapped_member_index == Some(*value as usize) &&
                occurrence.runtime_generation.is_none()
    )
}

fn generated_geometry_property_index(node: &Node) -> Option<(&str, &Node)> {
    let Node::GeometryProperty {
        element_id,
        r#type: ScalarType::Number,
        for_group_template_element_id: Some(template),
        for_group_index: Some(index),
        target_source_order,
        for_group_target_source_order,
        collection_value_id: None,
        collection_length: None,
        geometry_value_occurrence: None,
        geometry_value_binder_id: None,
        geometry_collection_property_argument: None,
        geometry_collection_point_key: None,
        geometry_collection_declared_member_type: None,
        stage_path,
        property,
        ..
    } = node
    else {
        return None;
    };
    (element_id.is_empty()
        && !template.is_empty()
        && !property.starts_with("binding:")
        && ordinary_order(for_group_target_source_order.unwrap_or(*target_source_order))
        && ordinary_stage(stage_path.as_deref())
        && super::expression_evaluator::static_expression_type(index) == Some(ScalarType::Number))
    .then_some((template.as_str(), index.as_ref()))
}

fn generated_template_provenance<'a>(
    state: &'a EvaluationState,
    charge: impl Fn() -> bool + 'a,
) -> impl FnMut(&str) -> bool + 'a {
    let mut checked = HashMap::new();
    move |id| {
        if let Some(&allowed) = checked.get(id) {
            return allowed;
        }
        let lookup = |key| {
            state
                .elements_by_id
                .get(key)
                .and_then(|index| state.elements.get(*index))
        };
        if !charge() {
            return false;
        }
        let mut element = lookup(id);
        let mut valid = element.and_then(element_type).is_some_and(|ty| {
            !matches!(
                ty,
                "moduleInstance" | "forGroup" | "conditionalGroup" | "group"
            )
        });
        let mut saw_loop = false;
        while valid {
            let Some(parent) = element.and_then(|value| value.get("parentGroupId")) else {
                break;
            };
            if parent.is_null() {
                break;
            }
            if !charge() {
                return false;
            }
            element = parent.as_str().and_then(lookup);
            let kind = element.and_then(element_type);
            saw_loop |= kind == Some("forGroup");
            valid = matches!(kind, Some("forGroup" | "group"));
        }
        checked.insert(id.to_owned(), valid && saw_loop);
        valid && saw_loop
    }
}

fn geometry_provenance(
    node: &Node,
    prove_drawable: &mut impl FnMut(&str) -> bool,
    prove_carry: Option<&dyn Fn(&str) -> bool>,
    mut prove_generated: Option<&mut dyn FnMut(&str) -> bool>,
) -> bool {
    match node {
        Node::GeometryProperty {
            geometry_value_binder_id: Some(binding),
            ..
        } => prove_carry.is_some_and(|prove| prove(binding)),
        Node::GeometryProperty {
            element_id,
            geometry_value_occurrence: None,
            ..
        } => prove_drawable(element_id),
        Node::Call { args, .. } => args.iter().all(|argument| match argument {
            TypedBuiltinArgument::GeometryReference {
                target: Some(target),
                ..
            }
            | TypedBuiltinArgument::GeometryEndpoint {
                target: Some(target),
                ..
            } if target.geometry_value_occurrence.is_none() => {
                if let Some((template, _)) = generated_geometry_target_index(target) {
                    prove_generated
                        .as_deref_mut()
                        .is_some_and(|prove| prove(template))
                } else if let Some(binding) = target.geometry_value_binder_id.as_deref() {
                    prove_carry.is_some_and(|prove| prove(binding))
                } else {
                    prove_drawable(&target.statement_id)
                }
            }
            _ => true,
        }),
        _ => true,
    }
}

fn is_static_drawable_numeric_node(node: &Node) -> bool {
    match node {
        Node::CollectionIndex { .. } => false,
        Node::GeometryProperty {
            element_id,
            property,
            geometry_value_occurrence,
            collection_value_id,
            ..
        } => {
            !element_id.is_empty()
                && collection_value_id.is_none()
                && matches!(property.as_str(), "x" | "y" | "length")
                && geometry_value_occurrence.is_none()
        }
        Node::Call { name, args, .. }
            if args
                .iter()
                .any(|arg| !matches!(arg, TypedBuiltinArgument::Scalar { .. })) =>
        {
            matches!(name.as_str(), "distance" | "angle")
                && args.iter().all(|argument| match argument {
                    TypedBuiltinArgument::Scalar { .. } => true,
                    TypedBuiltinArgument::GeometryReference {
                        target: Some(target),
                        ..
                    }
                    | TypedBuiltinArgument::GeometryEndpoint {
                        target: Some(target),
                        ..
                    } => target.geometry_value_occurrence.is_none(),
                    _ => false,
                })
        }
        _ => true,
    }
}

fn primitive_optional_witness(node: &Node) -> bool {
    let Node::OptionalMember {
        span,
        receiver_span,
        operator_span,
        member_span,
        member,
        target: Some(target),
        r#type: Some(ScalarType::Optional { value_type }),
        ..
    } = node
    else {
        return false;
    };
    if !matches!(
        value_type.as_ref(),
        ScalarType::Number | ScalarType::Boolean | ScalarType::String
    ) || member.is_empty()
        || span.start != receiver_span.start
        || receiver_span.start >= receiver_span.end
        || receiver_span.end > operator_span.start
        || operator_span.end.checked_sub(operator_span.start) != Some(2)
        || operator_span.end > member_span.start
        || member_span.start >= member_span.end
        || member_span.end != span.end
    {
        return false;
    }
    match target {
        ScalarExpressionResolvedOptionalMemberTarget::CollectionLength {
            collection_value_id,
            collection_length,
            target_source_order,
        } => {
            member == "length"
                && **value_type == ScalarType::Number
                && !collection_value_id.is_empty()
                && ordinary_order(*target_source_order)
                && valid_collection_length(*collection_length)
        }
        ScalarExpressionResolvedOptionalMemberTarget::RecordField {
            collection_value_id,
            collection_length,
            target_source_order,
            field,
        } => {
            !collection_value_id.is_empty()
                && *collection_length == Some(1.0)
                && ordinary_order(*target_source_order)
                && match &field.r#type {
                    ScalarType::Optional {
                        value_type: field_value_type,
                    } => field_value_type == value_type,
                    ty => ty == value_type.as_ref(),
                }
                && !field.record_statement_id.is_empty()
                && field.field_index as u64 <= MAX_SAFE_INTEGER
                && field.field_path.len() < MAX_NODES
                && field
                    .field_path
                    .iter()
                    .all(|(record, index)| !record.is_empty() && *index as u64 <= MAX_SAFE_INTEGER)
                && field.field_path.last().map_or(true, |(record, index)| {
                    *record == field.record_statement_id && *index == field.field_index
                })
        }
        _ => false,
    }
}

fn exact_loop_choice_comparison<'a>(
    node: &'a Node,
    binding: &str,
    expected: &ScalarType,
) -> Option<(Span, [&'a Node; 2])> {
    let ScalarType::Choice { options } = expected else {
        return None;
    };
    let Node::Binary {
        span,
        operator: ScalarBinaryOperator::Eq | ScalarBinaryOperator::NotEq,
        left,
        right,
        r#type: Some(ScalarType::Boolean),
    } = node
    else {
        return None;
    };
    let whole = Span::from(*span);
    let matches_operands = |reference: &Node, literal: &Node| match (reference, literal) {
        (
            Node::Reference {
                binding_id: Some(id),
                r#type: Some(ref_type),
                span: ref_span,
                ..
            },
            Node::ChoiceLiteral {
                value,
                r#type: Some(literal_type),
                span: literal_span,
            },
        ) => {
            id == binding
                && ref_type == expected
                && literal_type == expected
                && options.contains(value)
                && whole.contains(Span::from(*ref_span))
                && whole.contains(Span::from(*literal_span))
        }
        _ => false,
    };
    (matches_operands(left, right) || matches_operands(right, left))
        .then_some((whole, [left.as_ref(), right.as_ref()]))
}

/// Only a loop request with a proven prepared member may observe these
/// compiler-authored property leaves. The ordinary inspection lane stays closed.
pub(crate) fn exact_loop_geometry_property(
    node: &Node,
    binder: &str,
    geometry_kind: &str,
) -> Option<ScalarSpan> {
    let Node::GeometryProperty {
        span,
        element_id,
        geometry_value_binder_id: Some(actual),
        geometry_value_occurrence: None,
        geometry_collection_property_argument: None,
        collection_value_id: None,
        for_group_template_element_id: None,
        for_group_index: None,
        stage_path: None,
        geometry_value_point_key: None,
        property,
        r#type: ScalarType::Number,
        ..
    } = node
    else {
        return None;
    };
    (element_id.is_empty()
        && actual == binder
        && match geometry_kind {
            "point" => matches!(property.as_str(), "x" | "y"),
            "line" | "path" => property == "length",
            _ => false,
        })
    .then_some(*span)
}

/// Only the selected declaration may use a -1 record projection sentinel.
/// The decoder already has the collection graph indexed. Borrow that map for
/// request-local proof, never rebuild it or evaluate a producer.
pub(super) fn prove_record_collection_sentinels(
    root: &Node,
    collections: &HashMap<&str, &super::program_payload::ValidatedScalarProgramCollectionValue>,
) -> Option<(HashSet<usize>, usize)> {
    use super::program_payload::{
        ValidatedScalarProgramCollectionMember as Member,
        ValidatedScalarProgramCollectionValue as Collection,
    };
    let work = Cell::new(0usize);
    let charge = || {
        let next = work.get() + 1;
        work.set(next);
        next <= MAX_NODES
    };
    let parts = |id: &str, prefix: &str| -> Option<Vec<Value>> {
        if !charge() || id.len() > MAX_BYTES {
            return None;
        }
        serde_json::from_str(id.strip_prefix(prefix)?).ok()
    };
    let root_record = |id: &str| -> Option<&Collection> {
        let p = parts(id, "record-value:")?;
        let [path, owner] = p.as_slice() else {
            return None;
        };
        if !path.as_array()?.is_empty()
            || owner.as_str()?.is_empty()
            || format!("record-value:{}", json!([path, owner])) != id
            || !charge()
        {
            return None;
        }
        collections.get(id).copied()
    };
    let field_contents = |id: &str| -> Option<()> {
        let p = parts(id, "record-field-contents:")?;
        let [owner, path] = p.as_slice() else {
            return None;
        };
        let path = path.as_array()?;
        let mut nominal = None;
        for (i, field) in path.iter().enumerate() {
            if !charge() {
                return None;
            }
            let [record, ordinal] = field.as_array()?.as_slice() else {
                return None;
            };
            if record.as_str()?.is_empty() || ordinal.as_u64()? > 9_007_199_254_740_991 {
                return None;
            }
            if i == 0 {
                nominal = record.as_str();
            }
        }
        // An alias of a Record field must follow the same canonical edge as
        // its owning whole-Record descriptor, preserving the entire field path.
        let mut owner_id = owner.as_str()?;
        let mut field_id = id;
        let mut seen = HashSet::new();
        while charge() {
            if !seen.insert(owner_id)
                || path.iter().any(|_| !charge())
                || format!("record-field-contents:{}", json!([owner_id, path])) != field_id
            {
                return None;
            }
            match (root_record(owner_id)?, collections.get(field_id).copied()?) {
                (Collection::Literal(members), Collection::Literal(_)) => {
                    match members.as_slice() {
                        [Member::Record { type_identity, .. }]
                            if Some(type_identity.as_str()) == nominal =>
                        {
                            return Some(())
                        }
                        _ => return None,
                    }
                }
                (Collection::Alias(next_owner), Collection::Alias(next_field)) => {
                    if path.iter().any(|_| !charge())
                        || format!("record-field-contents:{}", json!([next_owner, path]))
                            != *next_field
                    {
                        return None;
                    }
                    owner_id = next_owner;
                    field_id = next_field;
                }
                _ => return None,
            }
        }
        None
    };
    let prove = |node: &Node| -> Option<()> {
        let Node::CollectionIndex {
            collection_value_id: Some(id),
            target_source_order: Some(order),
            collection_length,
            index,
            r#type: Some(ty),
            span,
            collection_selection: None,
            ..
        } = node
        else {
            return None;
        };
        if *order != -1.0
            || !charge()
            || super::expression_evaluator::static_expression_type(index)
                != Some(ScalarType::Number)
            || !matches!(
                ty,
                ScalarType::Number | ScalarType::Boolean | ScalarType::String
            )
        {
            return None;
        }
        match collections.get(id.as_str()).copied()? {
            Collection::Literal(_) | Collection::Alias(_) if collection_length.is_none() => {
                let (start, end) = super::condition_evaluation_trace::node_span(index);
                if start <= span.start || end >= span.end {
                    return None;
                }
                field_contents(id)
            }
            Collection::RecordField {
                source_value_id,
                field,
            } if &field.r#type == ty => {
                let path = field.field_path.as_ref();
                let expected = if path.map_or(true, |path| path.len() == 1) {
                    format!(
                        "record-field-collection:{}",
                        json!([
                            source_value_id,
                            field.record_statement_id,
                            field.field_index
                        ])
                    )
                } else {
                    let path = path?;
                    if path.iter().any(|_| !charge()) {
                        return None;
                    }
                    let path: Vec<_> = path
                        .iter()
                        .map(|p| json!([p.record_statement_id, p.field_index]))
                        .collect();
                    format!(
                        "record-field-collection:{}",
                        json!([source_value_id, "path", path])
                    )
                };
                if expected != *id {
                    return None;
                }
                let Node::NumberLiteral {
                    value,
                    span: index_span,
                    ..
                } = index.as_ref()
                else {
                    return None;
                };
                if !value.is_finite()
                    || *value < 0.0
                    || value.fract() != 0.0
                    || *value > 9_007_199_254_740_991.0
                    || Span::from(*span) != Span::from(*index_span)
                {
                    return None;
                }
                if let Some(owner) = root_record(source_value_id) {
                    return (collection_length == &Some(1.0)
                        && *value == 0.0
                        && matches!(
                            owner,
                            Collection::Coalesce { .. } | Collection::Match { .. }
                        ))
                    .then_some(());
                }
                if collection_length.is_some() {
                    return None;
                }
                field_contents(source_value_id)
            }
            _ => None,
        }
    };
    let mut proof = HashSet::new();
    let mut pending = vec![root];
    let mut visited = 0usize;
    while let Some(node) = pending.pop() {
        visited += 1;
        if visited + work.get() + pending.len() > MAX_NODES {
            return None;
        }
        let sentinel = matches!(node,Node::CollectionIndex{target_source_order:Some(order),..} if *order==-1.0);
        if sentinel {
            prove(node)?;
            proof.insert(identity(node));
        }
        // Reuse capture's existing bounded raw-child projection. Other
        // unsupported shapes still fail closed in the actual frame.
        let (_, _, children) = shape(
            node, true, true, true, true, true, true, None, true, sentinel,
        )?;
        if visited + work.get() + pending.len() + children.len() > MAX_NODES {
            return None;
        }
        pending.extend(children.into_iter().map(|(_, child)| child));
    }
    Some((proof, work.get()))
}

#[allow(clippy::too_many_arguments)] // Closed lane flags and independently proved borrowed child.
fn shape<'node>(
    node: &'node Node,
    ordinary_numeric: bool,
    allow_collection: bool,
    allow_optional: bool,
    allow_indexed_geometry: bool,
    allow_indexed_property: bool,
    allow_carry: bool,
    generated_index: Option<&'node Node>,
    allow_generated: bool,
    allow_record_sentinel: bool,
) -> Option<NodeShape<'node>> {
    use TypedScalarExpression::*;
    let (span, ty, children): (_, _, Vec<_>) = match node {
        NumberLiteral { span, r#type, .. }
        | StringLiteral { span, r#type, .. }
        | BooleanLiteral { span, r#type, .. } => (span, r#type, vec![]),
        Reference {
            span,
            binding_id: Some(_),
            r#type: Some(ty),
            ..
        } => (span, ty, vec![]),
        Unary {
            span,
            operand,
            r#type: Some(ty),
            ..
        } => (span, ty, vec![(Role::Operand, operand.as_ref())]),
        Binary {
            span,
            operator: ScalarBinaryOperator::Coalesce,
            left,
            right,
            r#type: Some(ty),
        } => {
            if !(matches!(
                left.as_ref(),
                Reference {
                    r#type: Some(ScalarType::Optional { .. }),
                    binding_id: Some(_),
                    ..
                } | NoneLiteral {
                    r#type: ScalarType::Optional { .. },
                    ..
                }
            ) || allow_optional && primitive_optional_witness(left))
            {
                return None;
            }
            (span, ty, vec![(Role::Right, right.as_ref())])
        }
        Binary {
            span,
            left,
            right,
            r#type: Some(ty),
            ..
        } => (
            span,
            ty,
            vec![(Role::Left, left.as_ref()), (Role::Right, right.as_ref())],
        ),
        Group {
            span,
            expression,
            r#type: Some(ty),
        } => (span, ty, vec![(Role::Expression, expression.as_ref())]),
        ValueIf {
            span,
            condition,
            then_branch,
            else_branch,
            r#type: Some(ty),
        } => (
            span,
            ty,
            vec![
                (Role::Condition, condition.as_ref()),
                (Role::Then, then_branch.as_ref()),
                (Role::Else, else_branch.as_ref()),
            ],
        ),
        CollectionIndex {
            span,
            collection_value_id: Some(id),
            collection_length,
            target_source_order: Some(order),
            index,
            r#type: Some(ty),
            ..
        } if allow_collection
            && !id.is_empty()
            && (ordinary_order(*order) || allow_record_sentinel && *order == -1.0)
            && valid_collection_length(*collection_length)
            && super::expression_evaluator::static_expression_type(index)
                == Some(ScalarType::Number) =>
        {
            (span, ty, vec![(Role::Index, index.as_ref())])
        }
        GeometryProperty {
            span, r#type: ty, ..
        } if generated_index.is_some() => (span, ty, vec![(Role::Index, generated_index?)]),
        GeometryProperty {
            span,
            r#type: ty,
            geometry_collection_property_argument: Some(_),
            ..
        } if allow_indexed_property => (
            span,
            ty,
            vec![(Role::Index, indexed_geometry_property_index(node)?)],
        ),
        GeometryProperty {
            span, r#type: ty, ..
        } if allow_collection && collection_length_node(node) => (span, ty, vec![]),
        GeometryProperty {
            span,
            element_id,
            r#type: ty @ ScalarType::Number,
            geometry_value_binder_id: Some(binding),
            geometry_value_occurrence: None,
            collection_value_id: None,
            for_group_template_element_id: None,
            for_group_index: None,
            geometry_collection_property_argument: None,
            stage_path: None,
            geometry_value_point_key,
            target_source_order,
            ..
        } if allow_carry
            && element_id.is_empty()
            && !binding.is_empty()
            && ordinary_order(*target_source_order)
            && ordinary_point_key(geometry_value_point_key.as_deref()) =>
        {
            (span, ty, vec![])
        }
        GeometryProperty {
            span,
            element_id,
            collection_value_id: None,
            geometry_value_occurrence,
            geometry_value_binder_id: None,
            geometry_value_point_key,
            for_group_template_element_id: None,
            for_group_target_source_order: None,
            for_group_index: None,
            geometry_collection_property_argument: None,
            target_source_order,
            stage_path,
            property,
            r#type: ty,
            ..
        } if if ordinary_numeric {
            *ty == ScalarType::Number
                && ordinary_order(*target_source_order)
                && ordinary_stage(stage_path.as_deref())
                && match geometry_value_occurrence {
                    None => !element_id.is_empty(),
                    Some(occurrence) => {
                        element_id.is_empty()
                            && ordinary_value_occurrence(occurrence)
                            && matches!(property.as_str(), "x" | "y" | "length")
                            && (geometry_value_point_key.is_none()
                                || matches!(property.as_str(), "x" | "y")
                                    && ordinary_point_key(geometry_value_point_key.as_deref()))
                    }
                }
        } else {
            geometry_value_occurrence.is_none() && !element_id.is_empty()
        } =>
        {
            (span, ty, vec![])
        }
        ValueMatch {
            span,
            scrutinee,
            arms,
            r#type: Some(ty),
        } if !arms.is_empty() && arms.len() < MAX_NODES => {
            if !matches!(
                scrutinee.as_ref(),
                Reference {
                    r#type: Some(ScalarType::Optional { .. } | ScalarType::Choice { .. }),
                    binding_id: Some(_),
                    ..
                } | NoneLiteral {
                    r#type: ScalarType::Optional { .. },
                    ..
                } | ChoiceLiteral {
                    r#type: Some(ScalarType::Choice { .. }),
                    ..
                }
            ) {
                return None;
            }
            let children = arms
                .iter()
                .enumerate()
                .map(|(index, arm)| (Role::Arm { index }, &arm.expression))
                .collect();
            (span, ty, children)
        }
        Call {
            span,
            args,
            target: TypedScalarCallTarget::Builtin(name),
            r#type: Some(ty),
            ..
        } if args.len() < MAX_NODES => {
            let allow_generated = allow_generated
                && !args.iter().any(|argument| match argument {
                    TypedBuiltinArgument::GeometryCollectionArgument { .. } => true,
                    TypedBuiltinArgument::GeometryReference {
                        target: Some(target),
                        ..
                    }
                    | TypedBuiltinArgument::GeometryEndpoint {
                        target: Some(target),
                        ..
                    } => target.geometry_value_binder_id.is_some(),
                    _ => false,
                });
            if args
                .iter()
                .any(|arg| !matches!(arg, TypedBuiltinArgument::Scalar { .. }))
                && (!ordinary_numeric
                    || *ty != ScalarType::Number
                    || !ordinary_geometry_call(
                        *name,
                        args,
                        allow_indexed_geometry,
                        allow_carry,
                        allow_generated,
                    ))
            {
                return None;
            }
            let mut children = Vec::new();
            for (index, argument) in args.iter().enumerate() {
                match argument {
                    TypedBuiltinArgument::Scalar { expression } => {
                        children.push((Role::Argument { index }, expression.as_ref()))
                    }
                    TypedBuiltinArgument::GeometryCollectionArgument {
                        index: expression, ..
                    } if allow_indexed_geometry => {
                        children.push((Role::GeometryArgumentIndex { index }, expression.as_ref()))
                    }
                    TypedBuiltinArgument::GeometryReference {
                        target: Some(target),
                        ..
                    }
                    | TypedBuiltinArgument::GeometryEndpoint {
                        target: Some(target),
                        ..
                    } if allow_generated => {
                        if let Some((_, expression)) = generated_geometry_target_index(target) {
                            children.push((Role::GeometryArgumentIndex { index }, expression));
                        }
                    }
                    _ => {}
                }
            }
            (span, ty, children)
        }
        _ => return None,
    };
    Some(((*span).into(), Primitive::from(ty)?, children))
}

fn identity(node: &Node) -> usize {
    std::ptr::from_ref(node) as usize
}

fn value_bound(value: &ScalarValue) -> Option<usize> {
    let (kind, bytes) = match value {
        ScalarValue::String(value) => ("string", string_bound(value)?),
        ScalarValue::Number(_) => ("number", NUMBER_BOUND),
        ScalarValue::Boolean(value) => ("boolean", if *value { 4 } else { 5 }),
        _ => return None,
    };
    object_bound(&[("kind", string_bound(kind)?), ("value", bytes)])
}

fn value_json_bound(value: &Value) -> Option<usize> {
    if value.as_object()?.len() != 2 {
        return None;
    }
    let kind = value.get("kind")?.as_str()?;
    let bytes = match (kind, value.get("value")?) {
        ("string", Value::String(text)) if text.len() <= MAX_BYTES => string_bound(text)?,
        ("number", Value::Number(_)) => NUMBER_BOUND,
        ("boolean", Value::Bool(value)) => {
            if *value {
                4
            } else {
                5
            }
        }
        _ => return None,
    };
    let bytes = object_bound(&[("kind", string_bound(kind)?), ("value", bytes)])?;
    (bytes <= MAX_BYTES).then_some(bytes)
}

pub(crate) fn bounded_published_value(value: &Value) -> Option<Value> {
    value_json_bound(value).map(|_| value.clone())
}

fn value_json(value: &ScalarValue) -> Value {
    match value {
        ScalarValue::Number(value) => json!({ "kind": "number", "value": value }),
        ScalarValue::Boolean(value) => json!({ "kind": "boolean", "value": value }),
        ScalarValue::String(value) => json!({ "kind": "string", "value": value }),
        _ => unreachable!("only proved primitive values are retained"),
    }
}

enum ControlWitness {
    Optional(bool),
    Choice(String),
}

struct NodeProof {
    ty: Primitive,
    span: Span,
    children: Vec<(Role, usize)>,
    skip_right_on: Option<bool>,
    value_if: bool,
    control_witness: Option<usize>,
    match_labels: Option<Vec<String>>,
    value: Option<ScalarValue>,
}

type CarryProvenanceProof<'a> = dyn Fn(&str, &dyn Fn() -> bool) -> bool + 'a;

pub(crate) struct InspectionFrame {
    root: usize,
    target: usize,
    nodes: HashMap<usize, NodeProof>,
    control_witnesses: HashMap<usize, Option<ControlWitness>>,
    enclosing_optional: Vec<(usize, usize, usize)>,
    retained: usize,
    provenance_nodes: usize,
    rejected: bool,
    byte_limit: usize,
    exhausted: bool,
    loop_occurrence: bool,
    borrowed_loop_index: bool,
    strict_choice_member: bool,
    reach_only: bool,
    budget_before_target_proof: bool,
    loop_target_observed: Option<bool>,
}

pub(crate) struct OccurrenceBudget<'a> {
    pub(crate) nodes: usize,
    pub(crate) bytes: usize,
    pub(crate) exhausted: Cell<bool>,
    pub(crate) attempted_nodes: Cell<usize>,
    pub(crate) choice_member: Option<(&'a str, &'a ScalarType)>,
    pub(crate) geometry_member: Option<(&'a str, &'a str)>,
}

pub(crate) enum OccurrenceValue {
    Value(Value),
    Unreached,
    Failed,
    Budget,
    Unproven,
}

enum InspectionLane {
    Ordinary,
    Ordered,
    OrderedLocal,
    Drawable,
    Transformation,
}

impl InspectionFrame {
    pub(crate) fn new(
        selector: &InspectionSelector,
        root: &Node,
        state: &EvaluationState,
    ) -> Option<Self> {
        Self::with_declaration_proofs(
            selector,
            root,
            drawable_provenance(state),
            None,
            Some(state),
            None,
        )
    }

    #[cfg(test)]
    pub(super) fn with_drawable_proof(
        selector: &InspectionSelector,
        root: &Node,
        prove_drawable: impl FnMut(&str) -> bool,
    ) -> Option<Self> {
        Self::with_declaration_proofs(selector, root, prove_drawable, None, None, None)
    }

    pub(super) fn with_escaped_carry_proof(
        selector: &InspectionSelector,
        root: &Node,
        state: &EvaluationState,
        prove_carry: &CarryProvenanceProof<'_>,
        record_sentinels: Option<&(HashSet<usize>, usize)>,
    ) -> Option<Self> {
        Self::with_declaration_proofs(
            selector,
            root,
            drawable_provenance(state),
            Some(prove_carry),
            Some(state),
            record_sentinels,
        )
    }

    fn with_declaration_proofs(
        selector: &InspectionSelector,
        root: &Node,
        mut prove_drawable: impl FnMut(&str) -> bool,
        prove_carry: Option<&CarryProvenanceProof<'_>>,
        generated_state: Option<&EvaluationState>,
        record_sentinels: Option<&(HashSet<usize>, usize)>,
    ) -> Option<Self> {
        let scoped_backing = if selector.graph_line_caller_id.is_some() {
            let proof = selector.graph_line_proof.as_ref()?;
            if !proof.admits_exact_runtime_read(root, generated_state?) {
                return None;
            }
            Some(proof.element_id.as_str())
        } else {
            None
        };
        let lane = if selector.mode == InspectionMode::Ordinary {
            InspectionLane::Ordinary
        } else if selector.graph_carry_witness().is_some()
            || selector.version_id.as_deref() == selector.statement_id.as_deref()
                && selector
                    .statement_id
                    .as_deref()
                    .is_some_and(|id| selector.binding_id.strip_prefix("binding:") == Some(id))
        {
            InspectionLane::OrderedLocal
        } else {
            InspectionLane::Ordered
        };
        let scoped_generated = selector.graph_line_proof.as_ref().and_then(|proof| {
            matches!(
                proof.selection,
                GraphLineSelection::GeneratedProperty { .. }
            )
            .then_some(proof.element_id.as_str())
        });
        Self::with_address(
            selector.root_span,
            &selector.target_path,
            selector.target_span,
            root,
            |id| scoped_backing == Some(id) || prove_drawable(id),
            prove_carry,
            generated_state,
            scoped_generated,
            lane,
            MAX_NODES,
            None,
            record_sentinels,
        )
    }

    pub(crate) fn for_drawable_numeric(
        selector: &DrawableNumericInspectionSelector,
        root: &Node,
        state: &EvaluationState,
    ) -> Option<Self> {
        if super::expression_evaluator::static_expression_type(root) != Some(ScalarType::Number)
            || !drawable_provenance(state)(&selector.element_id)
        {
            return None;
        }
        Self::with_address(
            selector.root_span,
            &selector.target_path,
            selector.target_span,
            root,
            drawable_provenance(state),
            None,
            None,
            None,
            InspectionLane::Drawable,
            MAX_NODES,
            None,
            None,
        )
    }

    pub(crate) fn for_drawable_property(
        selector: &DrawablePropertyInspectionSelector,
        root: &Node,
        state: &EvaluationState,
    ) -> Option<Self> {
        if !selector.is_expression()
            || super::expression_evaluator::static_expression_type(root)
                != Some(selector.property_type())
            || !drawable_provenance(state)(&selector.element_id)
        {
            return None;
        }
        Self::with_address(
            selector.root_span,
            &selector.target_path,
            selector.target_span,
            root,
            drawable_provenance(state),
            None,
            None,
            None,
            InspectionLane::Drawable,
            MAX_NODES,
            None,
            None,
        )
    }

    pub(crate) fn for_transformation_numeric(
        selector: &TransformationNumericInspectionSelector,
        root: &Node,
    ) -> Option<Self> {
        if super::expression_evaluator::static_expression_type(root) != Some(ScalarType::Number) {
            return None;
        }
        Self::with_address(
            selector.root_span,
            &selector.target_path,
            selector.target_span,
            root,
            |_| false,
            None,
            None,
            None,
            InspectionLane::Transformation,
            MAX_NODES.checked_sub(selector.targets.len())?,
            None,
            None,
        )
    }

    pub(crate) fn for_loop_occurrence(
        selector: &InspectionSelector,
        root: &Node,
        state: &EvaluationState,
        budget: &OccurrenceBudget<'_>,
        direct_generated_index: bool,
    ) -> Option<Self> {
        let lane = if selector.mode == InspectionMode::Ordinary {
            InspectionLane::Ordinary
        } else {
            InspectionLane::OrderedLocal
        };
        let selected_property_root =
            selector.target_path.is_empty() && selector.target_span == selector.root_span;
        let authorized_generated = ((selector.target_path.first() == Some(&Role::Index)
            || selected_property_root)
            && generated_geometry_property_index(root).is_some())
            || (selector.target_path.as_slice() == [Role::GeometryArgumentIndex { index: 0 }]
                && literal_generated_distance_index(root).is_some());
        let generated_state = (direct_generated_index
            && selector.mode == InspectionMode::Ordered
            && authorized_generated)
            .then_some(state);
        Self::with_address(
            selector.root_span,
            &selector.target_path,
            selector.target_span,
            root,
            drawable_provenance(state),
            None,
            generated_state,
            None,
            lane,
            budget.nodes,
            Some(budget),
            None,
        )
    }

    #[allow(clippy::too_many_arguments)]
    fn with_address(
        root_span: Span,
        target_path: &[Role],
        target_span: Span,
        root: &Node,
        mut prove_drawable: impl FnMut(&str) -> bool,
        prove_carry: Option<&CarryProvenanceProof<'_>>,
        generated_state: Option<&EvaluationState>,
        scoped_generated: Option<&str>,
        lane: InspectionLane,
        node_budget: usize,
        budget: Option<&OccurrenceBudget<'_>>,
        record_sentinels: Option<&(HashSet<usize>, usize)>,
    ) -> Option<Self> {
        let static_drawable_only = matches!(lane, InspectionLane::Drawable);
        let allow_collection =
            matches!(lane, InspectionLane::Ordered | InspectionLane::OrderedLocal);
        let allow_optional = matches!(lane, InspectionLane::OrderedLocal);
        let provenance_nodes = Cell::new(record_sentinels.map_or(0, |(_, work)| *work));
        let occurrence_work = budget.filter(|_| generated_state.is_some());
        let charge_occurrence_work = || {
            if let Some(work) = occurrence_work {
                work.attempted_nodes.set(work.attempted_nodes.get() + 1);
            }
        };
        let proof_allowance = Cell::new(0usize);
        let limit_exceeded = || {
            if let Some(limit) = budget {
                limit.exhausted.set(true);
            }
        };
        let charge_proof = || {
            let Some(remains) = proof_allowance.get().checked_sub(1) else {
                limit_exceeded();
                return false;
            };
            proof_allowance.set(remains);
            provenance_nodes.set(provenance_nodes.get() + 1);
            charge_occurrence_work();
            true
        };
        let bound_carry = prove_carry
            .filter(|_| allow_optional && budget.is_none())
            .map(|prove| move |id: &str| prove(id, &charge_proof));
        let prove_carry = bound_carry
            .as_ref()
            .map(|prove| prove as &dyn Fn(&str) -> bool);
        let remaining_budget = || node_budget.saturating_sub(provenance_nodes.get());
        let allow_indexed_geometry = allow_optional && budget.is_none();
        // The budgeted caller only passes generated state for a directly
        // selected generated property or borrowed index; no additional carrier is admitted.
        let bounded_borrow = budget.is_some() && generated_state.is_some();
        let mut prove_generated = generated_state.filter(|_| allow_optional).map(|state| {
            let mut ordinary = generated_template_provenance(state, charge_proof);
            move |id: &str| match scoped_generated {
                Some(template) => template == id && charge_proof(),
                None => ordinary(id),
            }
        });
        let allow_indexed_property = budget.is_none()
            && matches!(
                lane,
                InspectionLane::Ordinary | InspectionLane::OrderedLocal
            );
        let ordinary_numeric =
            super::expression_evaluator::static_expression_type(root) == Some(ScalarType::Number);
        let byte_limit = budget.map_or(MAX_BYTES, |limit| limit.bytes);
        if super::condition_evaluation_trace::node_span(root) != (root_span.start, root_span.end) {
            return None;
        }
        let borrowed_mapped_index = (bounded_borrow
            && (target_path.first() == Some(&Role::Index) || target_path.is_empty()))
        .then(|| generated_geometry_property_index(root))
        .flatten()
        .map(|(_, borrowed)| borrowed);
        let mut mapped_property_count = 0;
        let root_key = identity(root);
        let mut pending = vec![(root, root_span)];
        let mut nodes = HashMap::new();
        let mut control_witnesses = HashMap::new();
        let mut optional_nodes = HashMap::new();
        let mut static_bytes = 0usize;
        while let Some((node, parent)) = pending.pop() {
            // Proof lookups share the limit with indexed AST nodes and
            // witnesses. Reserve the current node before the lookup.
            let occupied = nodes.len() + control_witnesses.len() + pending.len();
            if occupied >= remaining_budget() {
                limit_exceeded();
                return None;
            }
            proof_allowance.set(remaining_budget() - occupied - 1);
            charge_occurrence_work();
            if budget.is_some()
                && match node {
                    Node::Call { args, .. } => args.len(),
                    Node::ValueMatch { arms, .. } => arms.len(),
                    _ => 0,
                } >= remaining_budget()
                    .saturating_sub(nodes.len() + control_witnesses.len() + pending.len())
            {
                limit_exceeded();
                return None;
            }
            let generated_here = !bounded_borrow || std::ptr::eq(node, root);
            let generated_index = prove_generated
                .as_mut()
                .filter(|_| generated_here)
                .and_then(|prove| {
                    let (template, index) = generated_geometry_property_index(node)?;
                    prove(template).then_some(index)
                });
            let choice_comparison =
                budget
                    .and_then(|budget| budget.choice_member)
                    .and_then(|(binding, expected)| {
                        exact_loop_choice_comparison(node, binding, expected)
                    });
            let geometry_property = budget.and_then(|budget| budget.geometry_member).and_then(
                |(binder, geometry_kind)| exact_loop_geometry_property(node, binder, geometry_kind),
            );
            let borrowed_mapped_property =
                borrowed_mapped_index
                    .zip(generated_state)
                    .is_some_and(|(index, state)| {
                        proved_mapped_member_in_borrowed_index(node, index, state)
                    });
            if borrowed_mapped_property {
                mapped_property_count += 1;
                if mapped_property_count > 1 {
                    return None;
                }
            }
            let (span, ty, children) = if let Some((span, _)) = choice_comparison {
                (span, Primitive::Boolean, Vec::new())
            } else if let Some(span) = geometry_property {
                (Span::from(span), Primitive::Number, Vec::new())
            } else {
                shape(
                    node,
                    ordinary_numeric,
                    allow_collection,
                    allow_optional,
                    allow_indexed_geometry,
                    allow_indexed_property || borrowed_mapped_property,
                    prove_carry.is_some(),
                    generated_index,
                    generated_here && prove_generated.is_some(),
                    allow_optional
                        && budget.is_none()
                        && record_sentinels
                            .is_some_and(|(nodes, _)| nodes.contains(&identity(node))),
                )?
            };
            let prohibited_transform_node = matches!(lane, InspectionLane::Transformation)
                && match node {
                    Node::GeometryProperty { .. } | Node::CollectionIndex { .. } => true,
                    Node::Call { args, .. } => args
                        .iter()
                        .any(|arg| !matches!(arg, TypedBuiltinArgument::Scalar { .. })),
                    _ => false,
                };
            if static_drawable_only && !is_static_drawable_numeric_node(node)
                || prohibited_transform_node
                || !parent.contains(span)
                || !(!ordinary_numeric
                    || geometry_property.is_some()
                    || allow_collection && collection_length_node(node)
                    || generated_index.is_some()
                    || (allow_indexed_property || borrowed_mapped_property)
                        && indexed_geometry_property_index(node).is_some()
                    || geometry_provenance(
                        node,
                        &mut prove_drawable,
                        prove_carry,
                        prove_generated
                            .as_mut()
                            .filter(|_| generated_here)
                            .map(|prove| prove as &mut dyn FnMut(&str) -> bool),
                    ))
                || control_witnesses.contains_key(&identity(node))
            {
                return None;
            }
            if nodes.len() + control_witnesses.len() + pending.len() + children.len()
                >= remaining_budget()
            {
                limit_exceeded();
                return None;
            }
            let refs = children
                .iter()
                .map(|(role, child)| (*role, identity(child)))
                .collect();
            pending.extend(children.into_iter().map(|(_, child)| (child, span)));
            if let Some((_, witnesses)) = choice_comparison {
                for witness in witnesses {
                    if nodes.len() + control_witnesses.len() + pending.len() + 1
                        >= remaining_budget()
                    {
                        limit_exceeded();
                        return None;
                    }
                    charge_occurrence_work();
                    let key = identity(witness);
                    if nodes.contains_key(&key) || control_witnesses.insert(key, None).is_some() {
                        return None;
                    }
                }
            }
            let (carrier, match_labels) = match node {
                Node::Binary {
                    operator: ScalarBinaryOperator::Coalesce,
                    left,
                    ..
                } => (Some(left.as_ref()), None),
                Node::ValueMatch {
                    scrutinee, arms, ..
                } => {
                    for arm in arms {
                        static_bytes = static_bytes.checked_add(string_bound(&arm.label)?)?;
                        if static_bytes > byte_limit {
                            limit_exceeded();
                            return None;
                        }
                    }
                    (
                        Some(scrutinee.as_ref()),
                        Some(arms.iter().map(|arm| arm.label.clone()).collect()),
                    )
                }
                _ => (None, None),
            };
            let control_witness = if let Some(carrier) = carrier {
                let witness = identity(carrier);
                let witness_span = match carrier {
                    Node::Reference { span, .. }
                    | Node::NoneLiteral { span, .. }
                    | Node::ChoiceLiteral { span, .. } => Span::from(*span),
                    Node::OptionalMember { span, .. }
                        if allow_optional && primitive_optional_witness(carrier) =>
                    {
                        optional_nodes.insert(identity(node), witness);
                        Span::from(*span)
                    }
                    _ => return None,
                };
                if budget.is_some()
                    && nodes.len() + control_witnesses.len() + pending.len() + 1
                        >= remaining_budget()
                {
                    limit_exceeded();
                    return None;
                }
                charge_occurrence_work();
                if !span.contains(witness_span)
                    || nodes.contains_key(&witness)
                    || control_witnesses.insert(witness, None).is_some()
                {
                    return None;
                }
                Some(witness)
            } else {
                None
            };
            let skip_right_on = match node {
                Node::Binary {
                    operator: ScalarBinaryOperator::And,
                    ..
                } => Some(false),
                Node::Binary {
                    operator: ScalarBinaryOperator::Or,
                    ..
                } => Some(true),
                _ => None,
            };
            if nodes
                .insert(
                    identity(node),
                    NodeProof {
                        ty,
                        span,
                        children: refs,
                        skip_right_on,
                        value_if: matches!(node, Node::ValueIf { .. }),
                        control_witness,
                        match_labels,
                        value: None,
                    },
                )
                .is_some()
            {
                return None;
            }
        }
        let mut target = root_key;
        let mut enclosing_optional = Vec::new();
        for role in target_path {
            let next = nodes
                .get(&target)?
                .children
                .iter()
                .find(|(step, _)| step == role)?
                .1;
            if let Some(&witness) = optional_nodes.get(&target) {
                enclosing_optional.push((target, witness, next));
            }
            target = next;
        }
        if nodes.get(&target)?.span != target_span {
            return None;
        }
        #[cfg(test)]
        record_test_count(0);
        Some(Self {
            root: root_key,
            target,
            nodes,
            control_witnesses,
            enclosing_optional,
            retained: static_bytes,
            provenance_nodes: provenance_nodes.get(),
            rejected: false,
            byte_limit,
            exhausted: false,
            loop_occurrence: budget.is_some(),
            borrowed_loop_index: bounded_borrow,
            strict_choice_member: budget.is_some_and(|budget| budget.choice_member.is_some()),
            reach_only: false,
            budget_before_target_proof: false,
            loop_target_observed: None,
        })
    }

    pub(crate) fn loop_target_identity(&self) -> (usize, usize) {
        (self.root, self.target)
    }

    pub(crate) fn for_loop_reach_only(
        root: &Node,
        known: Option<(usize, usize)>,
        attempted_nodes: usize,
    ) -> Option<Self> {
        let root_key = identity(root);
        if known.is_some_and(|(known_root, _)| root_key != known_root) {
            return None;
        }
        Some(Self {
            root: root_key,
            target: known.map_or(0, |known| known.1),
            nodes: HashMap::new(),
            control_witnesses: HashMap::new(),
            enclosing_optional: Vec::new(),
            retained: 0,
            provenance_nodes: attempted_nodes,
            rejected: false,
            byte_limit: 0,
            exhausted: false,
            loop_occurrence: true,
            borrowed_loop_index: generated_geometry_property_index(root).is_some()
                || literal_generated_distance_index(root).is_some(),
            strict_choice_member: false,
            reach_only: true,
            budget_before_target_proof: known.is_none(),
            loop_target_observed: None,
        })
    }

    pub(crate) fn observe(&mut self, node: &Node, evaluation: &ScalarEvaluation) {
        #[cfg(test)]
        record_test_count(1);
        if self.loop_occurrence && identity(node) == self.target {
            self.loop_target_observed = Some(matches!(evaluation, ScalarEvaluation::Ok { .. }));
        }
        if self.reach_only || self.rejected {
            return;
        }
        if let Some(witness) = self.control_witnesses.get_mut(&identity(node)) {
            if let ScalarEvaluation::Ok { r#type: ty, value } = evaluation {
                let exact_type = match node {
                    Node::OptionalMember { r#type, .. } => r#type.as_ref() == Some(ty),
                    Node::Reference { r#type, .. } | Node::ChoiceLiteral { r#type, .. }
                        if self.strict_choice_member =>
                    {
                        r#type.as_ref() == Some(ty)
                    }
                    _ => true,
                };
                if witness.is_none()
                    && exact_type
                    && super::scalar_payload::scalar_value_matches_type(ty, value)
                {
                    match (ty, value) {
                        (ScalarType::Optional { .. }, value) => {
                            *witness = Some(ControlWitness::Optional(!matches!(
                                value,
                                ScalarValue::None
                            )));
                            return;
                        }
                        (ScalarType::Choice { .. }, ScalarValue::Choice { value, .. }) => {
                            if let Some(bytes) = string_bound(value)
                                .and_then(|bound| self.retained.checked_add(bound))
                            {
                                if bytes <= self.byte_limit {
                                    self.retained = bytes;
                                    *witness = Some(ControlWitness::Choice(value.clone()));
                                    return;
                                }
                                self.exhausted = true;
                            }
                        }
                        _ => {}
                    }
                }
            }
            self.rejected = true;
            return;
        }
        let mut store = || -> Option<()> {
            let proof = self.nodes.get_mut(&identity(node))?;
            if proof.value.is_some() {
                return None;
            }
            let value = proof.ty.value(evaluation)?;
            self.retained = self
                .retained
                .checked_add(if self.retained == 0 { 2 } else { 1 })?
                .checked_add(value_bound(value)?)?;
            if self.retained > self.byte_limit {
                self.exhausted = true;
                return None;
            }
            proof.value = Some(value.clone());
            Some(())
        };
        self.rejected = store().is_none();
    }

    /// A generated lookup may hold provisional observations until the
    /// existing resume point commits. Count those against this frame, not a
    /// second per-request budget.
    pub(super) fn remaining_observation_budget(&self) -> (usize, usize) {
        if self.rejected || self.exhausted || self.reach_only {
            return (0, 0);
        }
        let unfilled = self
            .nodes
            .values()
            .filter(|proof| proof.value.is_none())
            .count()
            + self
                .control_witnesses
                .values()
                .filter(|witness| witness.is_none())
                .count();
        (unfilled, self.byte_limit.saturating_sub(self.retained))
    }

    pub(super) fn borrowed_loop_index_target(&self) -> Option<usize> {
        self.borrowed_loop_index.then_some(self.target)
    }

    pub(super) fn observe_borrowed_loop_reach(&mut self, succeeded: bool, overflow: bool) {
        if self.borrowed_loop_index {
            self.loop_target_observed = Some(succeeded);
            self.exhausted |= overflow;
        }
    }

    pub(crate) fn is_loop_occurrence(&self) -> bool {
        self.loop_occurrence
    }

    pub(crate) fn occurrence_nodes(&self) -> usize {
        self.nodes.len() + self.control_witnesses.len() + self.provenance_nodes
    }

    pub(crate) fn occurrence_value(&self, published: &ScalarEvaluation) -> OccurrenceValue {
        if self.budget_before_target_proof {
            return OccurrenceValue::Budget;
        }
        if self.reach_only || self.exhausted {
            return match self.loop_target_observed {
                Some(true) => OccurrenceValue::Budget,
                Some(false) => OccurrenceValue::Failed,
                None => OccurrenceValue::Unreached,
            };
        }
        let ScalarEvaluation::Ok { r#type, value } = published else {
            return OccurrenceValue::Unproven;
        };
        let Some(root) = self.nodes.get(&self.root) else {
            return OccurrenceValue::Unproven;
        };
        if self.rejected
            || root.value.as_ref() != Some(value)
            || !super::scalar_payload::scalar_value_matches_type(r#type, value)
        {
            return OccurrenceValue::Unproven;
        }
        if self
            .enclosing_optional
            .iter()
            .any(|&(owner, witness, right)| {
                !matches!(
                    self.control_witnesses.get(&witness),
                    Some(Some(ControlWitness::Optional(false)))
                ) || self
                    .nodes
                    .get(&owner)
                    .and_then(|node| node.value.as_ref())
                    .is_none()
                    || self
                        .nodes
                        .get(&right)
                        .and_then(|node| node.value.as_ref())
                        .is_none()
            })
        {
            return OccurrenceValue::Unproven;
        }
        let Some(target) = self.nodes.get(&self.target) else {
            return OccurrenceValue::Unproven;
        };
        if let Some(selected) = &target.value {
            if value_bound(selected).is_some_and(|bytes| bytes <= self.byte_limit) {
                OccurrenceValue::Value(value_json(selected))
            } else {
                OccurrenceValue::Budget
            }
        } else {
            OccurrenceValue::Unreached
        }
    }

    pub(crate) fn result(
        &self,
        selector: &InspectionSelector,
        published_owner: &Value,
    ) -> Option<Value> {
        self.result_for(selector, selector.bound()?, published_owner)
    }

    pub(crate) fn drawable_numeric_result(
        &self,
        selector: &DrawableNumericInspectionSelector,
        applied: f64,
    ) -> Option<Value> {
        if !applied.is_finite() {
            return None;
        }
        let published = json!({"status":"ok", "type":{"kind":"number"}, "value":{"kind":"number", "value": applied}});
        self.result_for(selector, selector.bound()?, &published)
    }

    pub(crate) fn transformation_numeric_result(
        &self,
        selector: &TransformationNumericInspectionSelector,
        applied: f64,
    ) -> Option<Value> {
        if !applied.is_finite() {
            return None;
        }
        let published = json!({"status":"ok", "type":{"kind":"number"}, "value":{"kind":"number", "value": applied}});
        self.result_for(selector, selector.bound()?, &published)
    }

    fn result_for(
        &self,
        selector: &impl Serialize,
        selector_bytes: usize,
        published_owner: &Value,
    ) -> Option<Value> {
        let owner = self.nodes.get(&self.root)?.value.as_ref()?;
        let mut bytes = object_bound(&[
            ("selector", selector_bytes),
            ("status", string_bound("ok")?),
            ("ownerRoot", value_bound(owner)?),
            ("nodes", 2),
        ])?;
        if bytes > MAX_BYTES {
            return None;
        }
        let owner_json = value_json(owner);
        if self.rejected
            || published_owner.pointer("/status")?.as_str()? != "ok"
            || published_owner.pointer("/type/kind")? != owner_json.get("kind")?
            || *published_owner.get("value")? != owner_json
        {
            return None;
        }

        for &(ancestor, witness, right) in &self.enclosing_optional {
            if !matches!(
                self.control_witnesses.get(&witness)?.as_ref()?,
                ControlWitness::Optional(false)
            ) {
                return None;
            }
            self.nodes.get(&ancestor)?.value.as_ref()?;
            self.nodes.get(&right)?.value.as_ref()?;
        }

        // Materialize only reached target-relative paths, after testing the
        // accumulated UTF-8 bound; sorting or duplicating all paths is unnecessary.
        let mut rows = Vec::new();
        let mut paths: Vec<(Option<usize>, Option<Role>, usize)> = vec![(None, None, 2)];
        let mut pending = vec![(self.target, 0)];
        while let Some((key, path_key)) = pending.pop() {
            let node = self.nodes.get(&key)?;
            let value = node.value.as_ref()?;
            let row_bound = object_bound(&[
                ("path", paths[path_key].2),
                ("span", span_bound()?),
                ("value", value_bound(value)?),
            ])?;
            bytes = bytes
                .checked_add(usize::from(!rows.is_empty()))?
                .checked_add(row_bound)?;
            if rows.len() >= MAX_NODES || bytes > MAX_BYTES {
                return None;
            }
            let mut path = Vec::new();
            let mut index = path_key;
            while let (Some(parent), Some(role), _) = paths[index] {
                path.push(role);
                index = parent;
            }
            path.reverse();
            rows.push(json!({ "path": path, "span": node.span, "value": value_json(value) }));
            let mut reached = node.children.len();
            if let Some(skip_on) = node.skip_right_on {
                let left = self.nodes.get(&node.children[0].1)?.value.as_ref()?;
                let ScalarValue::Boolean(left) = left else {
                    return None;
                };
                if *left == skip_on {
                    if self.nodes.get(&node.children[1].1)?.value.is_some() {
                        return None;
                    }
                    reached = 1;
                }
            }
            let mut first = 0;
            if let Some(key) = node.control_witness {
                let witness = self.control_witnesses.get(&key)?.as_ref()?;
                if let Some(labels) = &node.match_labels {
                    let label = match witness {
                        ControlWitness::Choice(label) => label.as_str(),
                        ControlWitness::Optional(true) => "some",
                        ControlWitness::Optional(false) => "none",
                    };
                    let mut matches = labels
                        .iter()
                        .enumerate()
                        .filter(|(_, candidate)| candidate.as_str() == label);
                    first = matches.next()?.0;
                    if matches.next().is_some() {
                        return None;
                    }
                    for (index, (_, child)) in node.children.iter().enumerate() {
                        if index != first && self.nodes.get(child)?.value.is_some() {
                            return None;
                        }
                    }
                    reached = first + 1;
                } else {
                    let ControlWitness::Optional(present) = witness else {
                        return None;
                    };
                    if self.nodes.get(&node.children[0].1)?.value.is_some() == *present {
                        return None;
                    }
                    reached = if *present { 0 } else { 1 };
                }
            }
            let unreached = if node.value_if {
                let condition = self.nodes.get(&node.children[0].1)?.value.as_ref()?;
                let ScalarValue::Boolean(condition) = condition else {
                    return None;
                };
                let index = if *condition { 2 } else { 1 };
                if self.nodes.get(&node.children[index].1)?.value.is_some() {
                    return None;
                }
                Some(index)
            } else {
                None
            };
            for (index, &(role, child)) in node.children[..reached]
                .iter()
                .enumerate()
                .skip(first)
                .rev()
            {
                if Some(index) == unreached {
                    continue;
                }
                let child_path = paths.len();
                let bound =
                    append_role_bound(paths[path_key].2, role, paths[path_key].1.is_some())?;
                paths.push((Some(path_key), Some(role), bound));
                pending.push((child, child_path));
            }
        }
        let result =
            json!({ "selector": selector, "status": "ok", "ownerRoot": owner_json, "nodes": rows });
        (serde_json::to_vec(&result).ok()?.len() <= MAX_BYTES).then_some(result)
    }
}
