//! Request-local, opt-in observation of one already compiled scalar owner.
//! Node addresses are used only as identities within that immutable AST.
use super::mutation::ForGroupExecutionStatement;
use super::mutation_payload::{ValidatedBindingVersion, ValidatedForGroupOwner};
use super::program_payload::ValidatedScalarProgramStatement;
use super::types::{
    BuiltinArgumentType, BuiltinFunctionName, GeometryInterfaceType, ScalarBinaryOperator,
    ScalarEvaluation, ScalarExpressionResolvedGeometryTarget,
    ScalarExpressionResolvedOptionalMemberTarget, ScalarSpan, ScalarType, ScalarValue,
    TypedBuiltinArgument, TypedScalarCallTarget, TypedScalarExpression,
};
use crate::evaluation::for_group::generated_for_element_id;
use crate::evaluation::types::{
    element_type, EvaluationState, ForGroupGeneratedOccurrenceStep, GeometryValueOccurrence,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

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
            (kind @ ("argument" | "arm"), 2) => {
                let index = usize::try_from(fields.get("index")?.as_u64()?).ok()?;
                (index < MAX_NODES).then_some(if kind == "arm" {
                    Self::Arm { index }
                } else {
                    Self::Argument { index }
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
    root_span: Span,
    target_path: Vec<Role>,
    target_span: Span,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
enum DrawableNumericOwnerKind {
    DrawableNumeric,
    DrawableNumericLiteral,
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
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct DrawableNumericInspectionSelector {
    owner_kind: DrawableNumericOwnerKind,
    pub(crate) mode: InspectionMode,
    pub(crate) element_id: String,
    parameter_key: DrawableNumericKey,
    root_span: Span,
    target_path: Vec<Role>,
    target_span: Span,
}

impl DrawableNumericInspectionSelector {
    pub(crate) fn parameter_key(&self) -> &'static str {
        match self.parameter_key {
            DrawableNumericKey::X => "x",
            DrawableNumericKey::Y => "y",
            DrawableNumericKey::AngleDeg => "angleDeg",
            DrawableNumericKey::Distance => "distance",
            DrawableNumericKey::Ratio => "ratio",
            DrawableNumericKey::FontSize => "fontSize",
        }
    }

    pub(crate) fn is_literal(&self) -> bool {
        matches!(
            self.owner_kind,
            DrawableNumericOwnerKind::DrawableNumericLiteral
        )
    }

    pub(crate) fn owner_is_ordinary(&self, state: &EvaluationState) -> bool {
        drawable_provenance(state)(&self.element_id)
    }

    pub(crate) fn terminal_kind(&self, element: &Value) -> Option<&'static str> {
        let key = self.parameter_key();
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
        if fields.len() != 7
            || !matches!(
                fields.get("ownerKind")?.as_str()?,
                "drawableNumeric" | "drawableNumericLiteral"
            )
        {
            return None;
        }
        let id = fields.get("elementId")?.as_str()?;
        if id.is_empty() || id.len() > MAX_BYTES {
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
            || selector.is_literal()
                && (selector.root_span.start != 0
                    || selector.root_span != selector.target_span
                    || !selector.target_path.is_empty())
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
        Role::Arm { .. } => "arm",
    };
    let role_field = ("role", string_bound(name)?);
    if matches!(role, Role::Argument { .. } | Role::Arm { .. }) {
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

// Direct-body loop inspection uses a separately validated wire shape. The
// declaration and drawable routes must never interpret a loop as their owner.
#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
enum LoopSelectorKind {
    #[serde(rename = "loop-binder")]
    Binder,
    #[serde(rename = "loop-const-name")]
    ConstName,
    #[serde(rename = "loop-const-expression")]
    ConstExpression,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
enum LoopSelectorRoute {
    Generic,
    Ordered,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct LoopTemplateStep {
    element_id: String,
    source_order: usize,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct LoopCollectionIdentity {
    value_id: String,
    source_order: u64,
    element_type: String,
}

impl LoopCollectionIdentity {
    fn bound(&self) -> Option<usize> {
        if self.value_id.is_empty()
            || self.source_order > MAX_SAFE_INTEGER
            || !matches!(self.element_type.as_str(), "number" | "boolean" | "string")
        {
            return None;
        }
        object_bound(&[
            ("valueId", string_bound(&self.value_id)?),
            ("sourceOrder", NUMBER_BOUND),
            ("elementType", string_bound(&self.element_type)?),
        ])
    }
}

fn loop_iteration_value(
    collection: Option<&LoopCollectionIdentity>,
    range_value: f64,
    actual: Option<&ScalarEvaluation>,
) -> Option<ScalarValue> {
    let Some(collection) = collection else {
        return (actual.is_none() && range_value.is_finite())
            .then_some(ScalarValue::Number(range_value));
    };
    let Some(ScalarEvaluation::Ok { r#type, value }) = actual else {
        return None;
    };
    match (collection.element_type.as_str(), r#type, value) {
        ("number", ScalarType::Number, ScalarValue::Number(value)) if value.is_finite() => {
            Some(ScalarValue::Number(*value))
        }
        ("boolean", ScalarType::Boolean, ScalarValue::Boolean(value)) => {
            Some(ScalarValue::Boolean(*value))
        }
        ("string", ScalarType::String, ScalarValue::String(value))
            if string_bound(value)? <= MAX_BYTES =>
        {
            Some(ScalarValue::String(value.clone()))
        }
        _ => None,
    }
}

fn ancestor_witness_extra(selector: &LoopInspectionSelector) -> Option<usize> {
    let Some(ancestor) = &selector.ancestor else {
        return Some(0);
    };
    let ancestor_size = object_bound(&[
        (
            "ownerStatementId",
            string_bound(&ancestor.owner_statement_id)?,
        ),
        ("ownerElementId", string_bound(&ancestor.owner_element_id)?),
        ("scopeId", string_bound(&ancestor.scope_id)?),
        (
            "iterationBindingId",
            string_bound(&ancestor.iteration_binding_id)?,
        ),
        (
            "instanceElementId",
            string_bound(&ancestor.owner_element_id)?,
        ),
        ("iterationIndex", NUMBER_BOUND),
        ("invocations", NUMBER_BOUND),
        ("iterationStarts", NUMBER_BOUND),
        ("terminal", string_bound("completed")?),
    ])?;
    object_bound(&[("ancestor", ancestor_size)])?.checked_sub(1)
}

fn attach_loop_identity_witness(
    selector: &LoopInspectionSelector,
    witness: &mut Value,
    bytes: usize,
) -> Option<usize> {
    if let Some(collection) = &selector.collection {
        witness
            .as_object_mut()?
            .insert("collection".to_owned(), json!(collection));
        return bytes
            .checked_add(object_bound(&[("collection", collection.bound()?)])?.checked_sub(1)?);
    }
    let bytes = bytes.checked_add(ancestor_witness_extra(selector)?)?;
    if bytes > MAX_BYTES {
        return None;
    }
    if let Some(ancestor) = &selector.ancestor {
        witness.as_object_mut()?.insert("ancestor".to_owned(), json!({
            "ownerStatementId": ancestor.owner_statement_id, "ownerElementId": ancestor.owner_element_id,
            "scopeId": ancestor.scope_id, "iterationBindingId": ancestor.iteration_binding_id,
            "instanceElementId": ancestor.owner_element_id, "iterationIndex": 0, "invocations": 1,
            "iterationStarts": 1, "terminal": "completed"
        }));
    }
    Some(bytes)
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct LoopRangeAncestorIdentity {
    owner_statement_id: String,
    owner_element_id: String,
    scope_id: String,
    iteration_binding_id: String,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct LoopInspectionSelector {
    kind: LoopSelectorKind,
    mode: InspectionMode,
    route: LoopSelectorRoute,
    #[serde(skip_serializing_if = "Option::is_none")]
    collection: Option<LoopCollectionIdentity>,
    #[serde(skip_serializing_if = "Option::is_none")]
    ancestor: Option<LoopRangeAncestorIdentity>,
    owner_statement_id: String,
    owner_element_id: String,
    scope_id: String,
    iteration_binding_id: String,
    binding_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    statement_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    source_order: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    root_span: Option<Span>,
    #[serde(skip_serializing_if = "Option::is_none")]
    target_span: Option<Span>,
    #[serde(skip_serializing_if = "Option::is_none")]
    target_path: Option<Vec<Role>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    template_sequence: Option<Vec<LoopTemplateStep>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    exit_source_order: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    version_id: Option<String>,
    #[serde(skip)]
    wire_bound: usize,
}

impl LoopInspectionSelector {
    pub(crate) fn parse(input: &Value) -> Option<Self> {
        let fields = input.as_object()?;
        let id = |key| {
            fields.get(key)?.as_str().filter(|id| {
                !id.is_empty() && string_bound(id).is_some_and(|size| size <= MAX_BYTES)
            })
        };
        let order = |key| {
            let raw = fields.get(key)?.as_u64()?;
            (raw <= MAX_SAFE_INTEGER).then_some(raw)
        };
        let kind = fields.get("kind")?.as_str()?;
        let binder = match kind {
            "loop-binder" => true,
            "loop-const-name" | "loop-const-expression" => false,
            _ => return None,
        };
        let route = fields.get("route")?.as_str()?;
        let mode = fields.get("mode")?.as_str()?;
        let ordered = match (mode, route) {
            ("ordinary" | "ordered", "generic") => false,
            ("ordered", "ordered") => true,
            _ => return None,
        };
        let binding = id("bindingId")?;
        let iteration_binding = id("iterationBindingId")?;
        if binder != (binding == iteration_binding) {
            return None;
        }

        let mut bounds = vec![
            ("kind", string_bound(kind)?),
            ("mode", string_bound(mode)?),
            ("route", string_bound(route)?),
            ("ownerStatementId", string_bound(id("ownerStatementId")?)?),
            ("ownerElementId", string_bound(id("ownerElementId")?)?),
            ("scopeId", string_bound(id("scopeId")?)?),
            ("iterationBindingId", string_bound(iteration_binding)?),
            ("bindingId", string_bound(binding)?),
        ];

        if let Some(raw) = fields.get("collection") {
            let collection = LoopCollectionIdentity::deserialize(raw).ok()?;
            bounds.push(("collection", collection.bound()?));
        }
        if let Some(raw) = fields.get("ancestor") {
            let parent = raw.as_object()?;
            let keys = [
                "ownerStatementId",
                "ownerElementId",
                "scopeId",
                "iterationBindingId",
            ];
            if fields.contains_key("collection") || parent.len() != keys.len() {
                return None;
            }
            let mut ancestor_bounds = Vec::with_capacity(keys.len());
            for key in keys {
                let value = parent.get(key)?.as_str()?;
                if value.is_empty() || value == id(key)? {
                    return None;
                }
                ancestor_bounds.push((key, string_bound(value)?));
            }
            bounds.push(("ancestor", object_bound(&ancestor_bounds)?));
        }
        let mut exit = None;
        if ordered {
            let end = order("exitSourceOrder")?;
            exit = Some(end);
            let sequence = fields.get("templateSequence")?.as_array()?;
            if sequence.len() > MAX_NODES {
                return None;
            }
            let mut bytes = 2usize;
            let mut previous = None;
            let mut ids = std::collections::HashSet::new();
            for (index, raw) in sequence.iter().enumerate() {
                let fields = raw.as_object()?;
                let element_id = fields.get("elementId")?.as_str()?;
                let source_order = fields.get("sourceOrder")?.as_u64()?;
                if fields.len() != 2
                    || element_id.is_empty()
                    || source_order >= end
                    || previous.is_some_and(|value| source_order <= value)
                {
                    return None;
                }
                bytes = bytes
                    .checked_add(usize::from(index > 0))?
                    .checked_add(object_bound(&[
                        ("elementId", string_bound(element_id)?),
                        ("sourceOrder", NUMBER_BOUND),
                    ])?)?;
                if bytes > MAX_BYTES || !ids.insert(element_id) {
                    return None;
                }
                previous = Some(source_order);
            }
            bounds.push(("templateSequence", bytes));
            bounds.push(("exitSourceOrder", NUMBER_BOUND));
        }
        if !binder {
            let source_order = order("sourceOrder")?;
            if exit.is_some_and(|exit| source_order >= exit) {
                return None;
            }
            let root = Span::deserialize(fields.get("rootSpan")?).ok()?;
            let selected = Span::deserialize(fields.get("targetSpan")?).ok()?;
            let path = fields.get("targetPath")?.as_array()?;
            if root.end as u64 > MAX_SAFE_INTEGER
                || !root.contains(selected)
                || path.len() >= MAX_NODES
                || (kind == "loop-const-name" && (root != selected || !path.is_empty()))
            {
                return None;
            }
            let mut bytes = 2;
            for (index, raw) in path.iter().enumerate() {
                let role = Role::from_closed_json(raw)?;
                if role == Role::Index && !ordered {
                    return None;
                }
                bytes = append_role_bound(bytes, role, index > 0)?;
                if bytes > MAX_BYTES {
                    return None;
                }
            }
            bounds.extend([
                ("statementId", string_bound(id("statementId")?)?),
                ("sourceOrder", NUMBER_BOUND),
                ("rootSpan", span_bound()?),
                ("targetSpan", span_bound()?),
                ("targetPath", bytes),
            ]);
            if ordered {
                bounds.push(("versionId", string_bound(id("versionId")?)?));
            }
        }
        let wire_bound = object_bound(&bounds)?;
        if fields.len() != bounds.len() || wire_bound > MAX_BYTES {
            return None;
        }
        let mut selected = Self::deserialize(input).ok()?;
        selected.wire_bound = wire_bound;
        (serde_json::to_vec(&selected).ok()?.len() <= MAX_BYTES).then_some(selected)
    }

    fn matches_iteration_source(&self, element: &Value, prepared_typed_slot: bool) -> bool {
        let Some(collection) = &self.collection else {
            return !prepared_typed_slot
                && !crate::evaluation::for_group::has_for_group_collection_metadata(element);
        };
        prepared_typed_slot
            && element
                .get("iterationSource")
                .and_then(Value::as_str)
                .is_some_and(|source| !source.is_empty())
            && element
                .get("iterationSourceValueId")
                .and_then(Value::as_str)
                == Some(collection.value_id.as_str())
            && element.get("iterationSourceOrder").and_then(Value::as_u64)
                == Some(collection.source_order)
            && ["iterationElementType", "iterationElementValueType"]
                .iter()
                .all(|key| {
                    element
                        .get(key)
                        .and_then(|value| value.get("kind"))
                        .and_then(Value::as_str)
                        == Some(collection.element_type.as_str())
                })
    }

    pub(crate) fn unavailable(&self) -> Option<Value> {
        if object_bound(&[
            ("selector", self.wire_bound),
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

#[derive(Default)]
struct LoopAncestorLifecycle {
    invocations: u8,
    starts: u8,
    completed: bool,
}

impl LoopAncestorLifecycle {
    fn begin(
        &mut self,
        expected: &LoopRangeAncestorIdentity,
        template: &str,
        instance: &str,
        binder: &str,
    ) -> bool {
        if template != expected.owner_statement_id
            || template != expected.owner_element_id
            || instance != template
            || binder != expected.iteration_binding_id
            || format!("for:{template}") != expected.scope_id
        {
            return false;
        }
        self.invocations = (self.invocations + 1).min(2);
        true
    }

    fn start(&mut self, ordinal: usize) {
        self.starts = if ordinal == 0 && self.starts == 0 {
            1
        } else {
            2
        };
    }

    fn matches_child(
        &self,
        expected: &LoopRangeAncestorIdentity,
        inner_template: &str,
        inner_instance: &str,
        path: &[ForGroupGeneratedOccurrenceStep],
    ) -> bool {
        !self.completed
            && self.invocations == 1
            && self.starts == 1
            && matches!(path, [parent] if parent.template_for_group_id == expected.owner_element_id && parent.iteration_index == 0)
            && inner_instance
                == generated_for_element_id(&expected.owner_element_id, inner_template, 0)
    }

    fn is_complete(&self) -> bool {
        self.completed && self.invocations == 1 && self.starts == 1
    }
}

/// Request-owned observer for the existing native generic loop.
/// No selector or a different route leaves the runtime without an observer.
pub(crate) struct GenericLoopCapture {
    selector: LoopInspectionSelector,
    ancestor: LoopAncestorLifecycle,
    root_invocations: u8,
    iteration_starts: u8,
    observed: Option<GenericBinderFrame>,
    producer: Option<Rc<GenericLoopConstProbe>>,
    completed: bool,
}

struct GenericBinderFrame {
    owner_element_id: String,
    instance_element_id: String,
    scope_id: String,
    iteration_binding_id: String,
    value: Option<ScalarValue>,
}

impl LoopInspectionSelector {
    pub(crate) fn generic_loop_capture(
        &self,
        document_mode: InspectionMode,
    ) -> Option<GenericLoopCapture> {
        (self.route == LoopSelectorRoute::Generic && self.mode == document_mode).then(|| {
            GenericLoopCapture {
                selector: self.clone(),
                ancestor: LoopAncestorLifecycle::default(),
                root_invocations: 0,
                iteration_starts: 0,
                observed: None,
                producer: None,
                completed: false,
            }
        })
    }
}

impl GenericLoopCapture {
    pub(crate) fn matches_iteration_source(
        &self,
        element: &Value,
        prepared_typed_slot: bool,
    ) -> bool {
        self.selector
            .matches_iteration_source(element, prepared_typed_slot)
    }

    pub(crate) fn is_selected_template(&self, id: &str) -> bool {
        id == self.selector.owner_element_id
    }

    pub(crate) fn selected_ancestor(&self) -> Option<(&str, &str, &str)> {
        self.selector.ancestor.as_ref().map(|ancestor| {
            (
                ancestor.owner_element_id.as_str(),
                ancestor.iteration_binding_id.as_str(),
                self.selector.owner_element_id.as_str(),
            )
        })
    }

    pub(crate) fn begin_ancestor(&mut self, template: &str, instance: &str, binder: &str) -> bool {
        self.selector
            .ancestor
            .as_ref()
            .is_some_and(|expected| self.ancestor.begin(expected, template, instance, binder))
    }

    pub(crate) fn ancestor_iteration(&mut self, ordinal: usize) {
        self.ancestor.start(ordinal);
    }

    pub(crate) fn complete_ancestor(&mut self) {
        self.ancestor.completed = true;
    }

    #[cfg(test)]
    pub(crate) fn begin_root(&mut self, owner: &str, instance: &str, binder: &str) -> bool {
        self.begin_loop(owner, instance, binder, &[])
    }

    pub(crate) fn begin_loop(
        &mut self,
        owner_element_id: &str,
        instance_element_id: &str,
        iteration_binding_id: &str,
        path: &[ForGroupGeneratedOccurrenceStep],
    ) -> bool {
        // The native generic frame is keyed by the original template id;
        // S1a proved the compiler join for this admitted local root shape.
        let correct_occurrence = if let Some(expected) = &self.selector.ancestor {
            self.ancestor
                .matches_child(expected, owner_element_id, instance_element_id, path)
        } else {
            path.is_empty() && instance_element_id == owner_element_id
        };
        if !self.is_selected_template(owner_element_id)
            || owner_element_id != self.selector.owner_statement_id
            || !correct_occurrence
            || iteration_binding_id != self.selector.iteration_binding_id
        {
            return false;
        }
        let scope_id = format!("for:{owner_element_id}");
        if scope_id != self.selector.scope_id {
            return false;
        }
        self.root_invocations = (self.root_invocations + 1).min(2);
        if self.root_invocations != 1 {
            self.observed = None;
            return false;
        }
        self.observed = Some(GenericBinderFrame {
            owner_element_id: owner_element_id.to_owned(),
            instance_element_id: instance_element_id.to_owned(),
            scope_id,
            iteration_binding_id: iteration_binding_id.to_owned(),
            value: None,
        });
        true
    }

    pub(crate) fn begin_iteration(
        &mut self,
        iteration_index: usize,
        value: f64,
        actual: Option<&ScalarEvaluation>,
    ) -> Option<Rc<GenericLoopConstProbe>> {
        self.iteration_starts = (self.iteration_starts + 1).min(2);
        let frame = self.observed.as_mut()?;
        frame.value = (self.iteration_starts == 1 && iteration_index == 0)
            .then(|| loop_iteration_value(self.selector.collection.as_ref(), value, actual))
            .flatten();
        if frame.value.is_none() || self.selector.kind == LoopSelectorKind::Binder {
            self.producer = None;
            return None;
        }
        let probe = Rc::new(GenericLoopConstProbe {
            loop_selector: self.selector.clone(),
            starts: Cell::new(0),
            pending: RefCell::new(None),
            settled: RefCell::new(None),
        });
        self.producer = Some(Rc::clone(&probe));
        Some(probe)
    }

    pub(crate) fn complete_root(&mut self) {
        self.completed = true;
    }

    pub(crate) fn result(&self) -> Option<Value> {
        if self.root_invocations != 1
            || self.iteration_starts != 1
            || !self.completed
            || (self.selector.ancestor.is_some() && !self.ancestor.is_complete())
        {
            return None;
        }
        let frame = self.observed.as_ref()?;
        let value = frame.value.as_ref()?;
        if self.selector.kind != LoopSelectorKind::Binder {
            return self.producer.as_ref()?.result(frame);
        }
        let witness_bound = object_bound(&[
            ("route", string_bound("generic")?),
            ("ownerElementId", string_bound(&frame.owner_element_id)?),
            (
                "instanceElementId",
                string_bound(&frame.instance_element_id)?,
            ),
            ("scopeId", string_bound(&frame.scope_id)?),
            (
                "iterationBindingId",
                string_bound(&frame.iteration_binding_id)?,
            ),
            ("iterationIndex", NUMBER_BOUND),
            ("rootInvocations", NUMBER_BOUND),
            ("iterationStarts", NUMBER_BOUND),
            ("terminal", string_bound("completed")?),
        ])?;
        let mut witness = json!({
            "route": "generic", "ownerElementId": frame.owner_element_id,
            "instanceElementId": frame.instance_element_id, "scopeId": frame.scope_id,
            "iterationBindingId": frame.iteration_binding_id, "iterationIndex": 0,
            "rootInvocations": self.root_invocations, "iterationStarts": self.iteration_starts,
            "terminal": "completed",
        });
        let witness_bound =
            attach_loop_identity_witness(&self.selector, &mut witness, witness_bound)?;
        if object_bound(&[
            ("selector", self.selector.wire_bound),
            ("status", string_bound("ok")?),
            ("witness", witness_bound),
            ("value", value_bound(value)?),
        ])? > MAX_BYTES
        {
            return None;
        }
        let result = json!({
            "selector": self.selector, "status": "ok", "witness": witness, "value": value_json(value),
        });
        (serde_json::to_vec(&result).ok()?.len() <= MAX_BYTES).then_some(result)
    }
}

/// Retained by only the selected native iteration resolver. A resumed
/// ExpressionEvaluation reuses its original proof frame and never starts again.
pub(crate) struct GenericLoopConstProbe {
    loop_selector: LoopInspectionSelector,
    starts: Cell<u8>,
    pending: RefCell<Option<InspectionFrame>>,
    settled: RefCell<Option<(InspectionFrame, ScalarValue)>>,
}

impl GenericLoopConstProbe {
    pub(crate) fn begin(
        &self,
        statement: &ValidatedScalarProgramStatement,
        state: &EvaluationState,
    ) -> Option<InspectionFrame> {
        let selector = &self.loop_selector;
        if statement.binding_id != selector.binding_id
            || statement.scope_id != selector.scope_id
            || Some(statement.source_order) != selector.source_order
            || statement.binding_id.strip_prefix("binding:") != selector.statement_id.as_deref()
        {
            return None;
        }
        self.starts.set((self.starts.get() + 1).min(2));
        self.pending.borrow_mut().take();
        self.settled.borrow_mut().take();
        let primitive = Primitive::from(&statement.declared_type);
        if self.starts.get() != 1
            || primitive.is_none()
            || (selector.ancestor.is_some() && !matches!(primitive, Some(Primitive::Number)))
        {
            return None;
        }
        InspectionFrame::with_loop_address(
            selector,
            statement.initializer.as_ref().ok()?,
            state,
            InspectionLane::Ordinary,
        )
    }

    pub(crate) fn stage(&self, frame: InspectionFrame) {
        if self.starts.get() == 1 && !frame.rejected {
            *self.pending.borrow_mut() = Some(frame);
        }
    }

    pub(crate) fn binding_id(&self) -> &str {
        &self.loop_selector.binding_id
    }

    /// Called at retirement of the exact resolver used by the generated
    /// body. The caller peeks its stable cache; it never invokes resolve.
    pub(crate) fn retire(&self, evaluation: Option<&ScalarEvaluation>) {
        self.settled.borrow_mut().take();
        let Some(frame) = self.pending.borrow_mut().take() else {
            return;
        };
        let Some(evaluation @ ScalarEvaluation::Ok { r#type, value }) = evaluation else {
            return;
        };
        if self.starts.get() != 1
            || Primitive::from(r#type)
                .and_then(|primitive| primitive.value(evaluation))
                .is_none()
            || !frame.matches_retired_root(value)
        {
            return;
        }
        *self.settled.borrow_mut() = Some((frame, value.clone()));
    }

    fn result(&self, actual: &GenericBinderFrame) -> Option<Value> {
        let settled = self.settled.borrow();
        let (frame, owner) = settled.as_ref()?;
        if self.starts.get() != 1 {
            return None;
        }
        let selector = &self.loop_selector;
        let producer_bound = object_bound(&[
            ("bindingId", string_bound(&selector.binding_id)?),
            ("scopeId", string_bound(&actual.scope_id)?),
            ("sourceOrder", NUMBER_BOUND),
            ("starts", NUMBER_BOUND),
            ("outcome", string_bound("stable")?),
        ])?;
        let witness_bound = object_bound(&[
            ("route", string_bound("generic")?),
            ("ownerElementId", string_bound(&actual.owner_element_id)?),
            (
                "instanceElementId",
                string_bound(&actual.instance_element_id)?,
            ),
            ("scopeId", string_bound(&actual.scope_id)?),
            (
                "iterationBindingId",
                string_bound(&actual.iteration_binding_id)?,
            ),
            ("iterationIndex", NUMBER_BOUND),
            ("rootInvocations", NUMBER_BOUND),
            ("iterationStarts", NUMBER_BOUND),
            ("terminal", string_bound("completed")?),
            ("producer", producer_bound),
        ])?;
        let mut witness = json!({
            "route": "generic", "ownerElementId": actual.owner_element_id, "instanceElementId": actual.instance_element_id,
            "scopeId": actual.scope_id, "iterationBindingId": actual.iteration_binding_id, "iterationIndex": 0,
            "rootInvocations": 1, "iterationStarts": 1, "terminal": "completed",
            "producer": {"bindingId": selector.binding_id, "scopeId": actual.scope_id,
                "sourceOrder": selector.source_order?, "starts": 1, "outcome": "stable"}
        });
        let witness_bound = attach_loop_identity_witness(selector, &mut witness, witness_bound)?;
        frame.result_for(
            selector,
            selector.wire_bound,
            PublishedInspectionOwner::Primitive(owner),
            Some((witness, witness_bound)),
        )
    }
}

/// Ordered observation requires the actual plan, production version history,
/// and the completed root after frame retirement and outer commit.
pub(crate) struct OrderedLoopCapture {
    selector: LoopInspectionSelector,
    ancestor: LoopAncestorLifecycle,
    ancestor_exits: u8,
    nested_completed: bool,
    staged_instance: Option<String>,
    instance: Option<String>,
    roots: u8,
    starts: u8,
    exits: u8,
    producer_starts: u8,
    value: Option<ScalarValue>,
    completed: bool,
    captured: Option<(InspectionFrame, Value)>,
}

impl LoopInspectionSelector {
    pub(crate) fn ordered_capture(&self) -> Option<OrderedLoopCapture> {
        (self.route == LoopSelectorRoute::Ordered).then(|| OrderedLoopCapture {
            selector: self.clone(),
            ancestor: LoopAncestorLifecycle::default(),
            ancestor_exits: 0,
            nested_completed: false,
            staged_instance: None,
            instance: None,
            roots: 0,
            starts: 0,
            exits: 0,
            producer_starts: 0,
            value: None,
            completed: false,
            captured: None,
        })
    }
}

impl OrderedLoopCapture {
    pub(crate) fn matches_iteration_source(
        &self,
        element: &Value,
        prepared_typed_slot: bool,
    ) -> bool {
        self.selector
            .matches_iteration_source(element, prepared_typed_slot)
    }

    pub(crate) fn is_selected_template(&self, id: &str) -> bool {
        id == self.selector.owner_element_id
    }

    pub(crate) fn selected_ancestor(&self) -> Option<(&str, &str)> {
        self.selector.ancestor.as_ref().map(|parent| {
            (
                parent.owner_element_id.as_str(),
                self.selector.owner_element_id.as_str(),
            )
        })
    }

    pub(crate) fn is_publication_root(&self, id: &str) -> bool {
        self.selector.ancestor.as_ref().map_or_else(
            || self.is_selected_template(id),
            |parent| parent.owner_element_id == id,
        )
    }

    pub(crate) fn begin_ancestor(&mut self, template: &str, instance: &str, binder: &str) -> bool {
        self.selector
            .ancestor
            .as_ref()
            .is_some_and(|expected| self.ancestor.begin(expected, template, instance, binder))
    }

    pub(crate) fn ancestor_iteration(&mut self, ordinal: usize) {
        self.ancestor.start(ordinal);
    }
    pub(crate) fn ancestor_exit(&mut self) {
        self.ancestor_exits = (self.ancestor_exits + 1).min(2);
    }

    pub(crate) fn stage_nested(
        &mut self,
        template: &str,
        instance: &str,
        path: &[ForGroupGeneratedOccurrenceStep],
    ) -> bool {
        self.staged_instance = None;
        if !self.is_selected_template(template)
            || !self.selector.ancestor.as_ref().is_some_and(|expected| {
                self.ancestor
                    .matches_child(expected, template, instance, path)
            })
        {
            return false;
        }
        self.staged_instance = Some(instance.to_owned());
        true
    }

    pub(crate) fn complete_nested(&mut self) {
        self.nested_completed = self.roots == 1;
    }

    pub(crate) fn begin_root(
        &mut self,
        owner: &ValidatedForGroupOwner,
        element_id: &str,
        statements: &[ForGroupExecutionStatement],
    ) -> bool {
        let selector = &self.selector;
        let Some(sequence) = selector.template_sequence.as_ref() else {
            return false;
        };
        let actual_instance = if selector.ancestor.is_some() {
            self.staged_instance.take()
        } else {
            Some(element_id.to_owned())
        };
        if actual_instance.is_none() || !self.is_selected_template(element_id) || owner.owner_statement_id != selector.owner_statement_id
            || owner.scope_id != selector.scope_id || owner.iteration_binding_id != selector.iteration_binding_id
            || Some(owner.exit_source_order) != selector.exit_source_order || owner.record_projection.is_some()
            || statements.len() != sequence.len() + 1
            || !matches!(statements.last(), Some(ForGroupExecutionStatement::Exit { source_order })
                if *source_order == owner.exit_source_order)
            || !sequence.iter().zip(statements).all(|(expected, actual)|
                matches!(actual, ForGroupExecutionStatement::Element { source_order, template_element_id }
                    if *source_order == expected.source_order && *template_element_id == expected.element_id))
        {
            return false;
        }
        self.roots = (self.roots + 1).min(2);
        if self.roots == 1 {
            self.instance = actual_instance;
        }
        self.roots == 1
    }

    pub(crate) fn begin_iteration(
        &mut self,
        index: usize,
        value: f64,
        actual: Option<&ScalarEvaluation>,
    ) {
        self.starts = (self.starts + 1).min(2);
        self.value = (self.starts == 1 && index == 0)
            .then(|| loop_iteration_value(self.selector.collection.as_ref(), value, actual))
            .flatten();
    }

    pub(crate) fn begin_version(
        &mut self,
        version: &ValidatedBindingVersion,
        initializer: &Node,
        state: &EvaluationState,
    ) -> Option<InspectionFrame> {
        let selector = &self.selector;
        if selector.kind == LoopSelectorKind::Binder
            || self.value.is_none()
            || Some(version.version_id.as_str()) != selector.version_id.as_deref()
            || Some(version.statement_id.as_str()) != selector.statement_id.as_deref()
            || version.binding_id != selector.binding_id
            || Some(version.source_order) != selector.source_order
            || version.control.get("scopeId")?.as_str()? != selector.scope_id
        {
            return None;
        }
        let chain = version.control.get("ownerChain")?.as_array()?;
        let own = chain.last()?;
        if chain.len() != if selector.ancestor.is_some() { 2 } else { 1 }
            || own.get("kind")?.as_str()? != "forGroup"
            || own.get("ownerStatementId")?.as_str()? != selector.owner_statement_id
            || selector.ancestor.as_ref().is_some_and(|expected| {
                chain[0].get("kind").and_then(Value::as_str) != Some("forGroup")
                    || chain[0].get("ownerStatementId").and_then(Value::as_str)
                        != Some(expected.owner_statement_id.as_str())
                    || chain[0].get("scopeId").and_then(Value::as_str)
                        != Some(expected.scope_id.as_str())
            })
        {
            return None;
        }
        self.producer_starts = (self.producer_starts + 1).min(2);
        self.captured = None;
        let primitive = Primitive::from(&version.declared_type);
        if self.producer_starts != 1
            || primitive.is_none()
            || (selector.ancestor.is_some() && !matches!(primitive, Some(Primitive::Number)))
        {
            return None;
        }
        InspectionFrame::with_loop_address(
            selector,
            initializer,
            state,
            InspectionLane::OrderedLocal,
        )
    }

    pub(crate) fn commit_version(&mut self, frame: InspectionFrame, value: Value) {
        if self.producer_starts == 1 && !frame.rejected {
            self.captured = Some((frame, value));
        }
    }

    pub(crate) fn observe_exit(&mut self) {
        self.exits = (self.exits + 1).min(2);
    }
    pub(crate) fn complete_root(&mut self) {
        self.completed = true;
        if self.selector.ancestor.is_some() {
            self.ancestor.completed = true;
        }
    }

    pub(crate) fn result(&self, history: Option<&[Value]>) -> Option<Value> {
        if self.roots != 1
            || self.starts != 1
            || self.exits != 1
            || !self.completed
            || (self.selector.ancestor.is_some()
                && (!self.ancestor.is_complete()
                    || self.ancestor_exits != 1
                    || !self.nested_completed))
        {
            return None;
        }
        let value = self.value.as_ref()?;
        let instance = self.instance.as_deref()?;
        let selector = &self.selector;
        let mut witness = json!({
            "route": "ordered", "ownerElementId": selector.owner_element_id, "instanceElementId": instance,
            "scopeId": selector.scope_id, "iterationBindingId": selector.iteration_binding_id,
            "iterationIndex": 0, "rootInvocations": self.roots, "iterationStarts": self.starts, "terminal": "completed"
        });
        let mut witness_bound = object_bound(&[
            ("route", string_bound("ordered")?),
            ("ownerElementId", string_bound(&selector.owner_element_id)?),
            ("instanceElementId", string_bound(instance)?),
            ("scopeId", string_bound(&selector.scope_id)?),
            (
                "iterationBindingId",
                string_bound(&selector.iteration_binding_id)?,
            ),
            ("iterationIndex", NUMBER_BOUND),
            ("rootInvocations", NUMBER_BOUND),
            ("iterationStarts", NUMBER_BOUND),
            ("terminal", string_bound("completed")?),
        ])?;
        witness_bound = attach_loop_identity_witness(selector, &mut witness, witness_bound)?;
        if selector.kind == LoopSelectorKind::Binder {
            if object_bound(&[
                ("selector", selector.wire_bound),
                ("status", string_bound("ok")?),
                ("witness", witness_bound),
                ("value", value_bound(value)?),
            ])? > MAX_BYTES
            {
                return None;
            }
            let result = json!({"selector": selector, "status": "ok", "witness": witness,
                "value": value_json(value)});
            return (serde_json::to_vec(&result).ok()?.len() <= MAX_BYTES).then_some(result);
        }
        let (frame, captured_value) = self.captured.as_ref()?;
        if self.producer_starts != 1 {
            return None;
        }
        let version_id = selector.version_id.as_deref()?;
        let statement_id = selector.statement_id.as_deref()?;
        let mut matching = history?
            .iter()
            .filter(|row| row.get("versionId").and_then(Value::as_str) == Some(version_id));
        let actual = matching.next()?;
        if matching.next().is_some()
            || actual.get("bindingId")?.as_str()? != selector.binding_id
            || actual.get("statementId")?.as_str()? != statement_id
            || actual.get("status")?.as_str()? != "executed"
            || actual.pointer("/evaluation/value")? != captured_value
        {
            return None;
        }
        let producer_bound = object_bound(&[
            ("bindingId", string_bound(&selector.binding_id)?),
            ("scopeId", string_bound(&selector.scope_id)?),
            ("sourceOrder", NUMBER_BOUND),
            ("starts", NUMBER_BOUND),
            ("outcome", string_bound("committed")?),
            ("statementId", string_bound(statement_id)?),
            ("versionId", string_bound(version_id)?),
        ])?;
        witness_bound = witness_bound
            .checked_add(string_bound("producer")?)?
            .checked_add(2)?
            .checked_add(producer_bound)?;
        witness.as_object_mut()?.insert("producer".to_owned(), json!({
            "bindingId": selector.binding_id, "scopeId": selector.scope_id, "sourceOrder": selector.source_order?,
            "starts": self.producer_starts, "outcome": "committed", "statementId": statement_id, "versionId": version_id
        }));
        frame.result_for(
            selector,
            selector.wire_bound,
            PublishedInspectionOwner::Encoded(actual.get("evaluation")?),
            Some((witness, witness_bound)),
        )
    }
}

impl InspectionSelector {
    pub(crate) fn parse(input: &Value) -> Option<Self> {
        let fields = input.as_object()?;
        let mode = fields.get("mode")?.as_str()?;
        let id = |key| {
            fields
                .get(key)?
                .as_str()
                .filter(|id| !id.is_empty() && id.len() <= MAX_BYTES)
        };
        let version = match mode {
            "ordinary" if fields.len() == 6 => None,
            "ordered" if fields.len() == 8 => Some((id("versionId")?, id("statementId")?)),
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
        {
            return None;
        }
        (serde_json::to_vec(&selector).ok()?.len() <= MAX_BYTES).then_some(selector)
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
        selector_bound(mode, &self.binding_id, version, path)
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

// Geometry operands remain opaque; successful evaluation of the call is the
// only source of the result. The compiler's argument order remains unchanged.
fn ordinary_geometry_call(name: BuiltinFunctionName, args: &[TypedBuiltinArgument]) -> bool {
    name.is_geometry()
        && name.argument_signatures().iter().any(|signature| {
            signature.len() == args.len()
                && signature.iter().zip(args).all(|(parameter, argument)| {
                    match (parameter, argument) {
                        (BuiltinArgumentType::Scalar, TypedBuiltinArgument::Scalar { .. }) => true,
                        (
                            BuiltinArgumentType::Geometry(expected),
                            TypedBuiltinArgument::GeometryReference {
                                expected_geometry_type,
                                target: Some(target),
                            },
                        ) => {
                            expected_geometry_type == expected
                                && ordinary_geometry_target(target)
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
                            ordinary_geometry_target(target)
                                && target.geometry_type == GeometryInterfaceType::Path
                                && target.point_key.is_none()
                        }
                        _ => false,
                    }
                })
        })
}

fn drawable_provenance<'state>(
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
            geometry_value_occurrence: None, geometry_value_binder_id: None,
            geometry_value_point_key: None, for_group_template_element_id: None,
            for_group_target_source_order: None, for_group_index: None,
            geometry_collection_property_argument: None, geometry_collection_declared_member_type: None,
            geometry_collection_point_key: None, stage_path: None, ..
        } if element_id.is_empty() && property == "length" && !id.is_empty()
            && ordinary_order(*target_source_order) && valid_collection_length(*collection_length)
    )
}

fn geometry_provenance(node: &Node, prove_drawable: &mut impl FnMut(&str) -> bool) -> bool {
    match node {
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
            } if target.geometry_value_occurrence.is_none() => prove_drawable(&target.statement_id),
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

fn shape(
    node: &Node,
    ordinary_numeric: bool,
    allow_collection: bool,
    allow_optional: bool,
) -> Option<NodeShape<'_>> {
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
            && ordinary_order(*order)
            && valid_collection_length(*collection_length)
            && super::expression_evaluator::static_expression_type(index)
                == Some(ScalarType::Number) =>
        {
            (span, ty, vec![(Role::Index, index.as_ref())])
        }
        GeometryProperty {
            span, r#type: ty, ..
        } if allow_collection && collection_length_node(node) => (span, ty, vec![]),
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
            if args
                .iter()
                .any(|arg| !matches!(arg, TypedBuiltinArgument::Scalar { .. }))
                && (!ordinary_numeric
                    || *ty != ScalarType::Number
                    || !ordinary_geometry_call(*name, args))
            {
                return None;
            }
            let mut children = Vec::new();
            for (index, argument) in args.iter().enumerate() {
                if let TypedBuiltinArgument::Scalar { expression } = argument {
                    children.push((Role::Argument { index }, expression.as_ref()));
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

pub(crate) fn bounded_published_value(value: &Value) -> Option<Value> {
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
    (object_bound(&[("kind", string_bound(kind)?), ("value", bytes)])? <= MAX_BYTES)
        .then(|| value.clone())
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

pub(crate) struct InspectionFrame {
    root: usize,
    target: usize,
    nodes: HashMap<usize, NodeProof>,
    control_witnesses: HashMap<usize, Option<ControlWitness>>,
    enclosing_optional: Vec<(usize, usize, usize)>,
    retained: usize,
    loop_budget: bool,
    rejected: bool,
}

enum InspectionLane {
    Ordinary,
    Ordered,
    OrderedLocal,
    Drawable,
}

enum PublishedInspectionOwner<'a> {
    Primitive(&'a ScalarValue),
    Encoded(&'a Value),
}

impl InspectionFrame {
    pub(crate) fn new(
        selector: &InspectionSelector,
        root: &Node,
        state: &EvaluationState,
    ) -> Option<Self> {
        Self::with_drawable_proof(selector, root, drawable_provenance(state))
    }

    pub(super) fn with_drawable_proof(
        selector: &InspectionSelector,
        root: &Node,
        prove_drawable: impl FnMut(&str) -> bool,
    ) -> Option<Self> {
        let lane = if selector.mode == InspectionMode::Ordinary {
            InspectionLane::Ordinary
        } else if selector.version_id.as_deref() == selector.statement_id.as_deref()
            && selector
                .statement_id
                .as_deref()
                .is_some_and(|id| selector.binding_id.strip_prefix("binding:") == Some(id))
        {
            InspectionLane::OrderedLocal
        } else {
            InspectionLane::Ordered
        };
        Self::with_address(
            selector.root_span,
            &selector.target_path,
            selector.target_span,
            root,
            prove_drawable,
            lane,
            None,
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
            InspectionLane::Drawable,
            None,
        )
    }

    fn with_loop_address(
        selector: &LoopInspectionSelector,
        root: &Node,
        state: &EvaluationState,
        lane: InspectionLane,
    ) -> Option<Self> {
        let route = match selector.route {
            LoopSelectorRoute::Generic => "generic",
            LoopSelectorRoute::Ordered => "ordered",
        };
        let mut producer_fields = vec![
            ("bindingId", string_bound(&selector.binding_id)?),
            ("scopeId", string_bound(&selector.scope_id)?),
            ("sourceOrder", NUMBER_BOUND),
            ("starts", NUMBER_BOUND),
            (
                "outcome",
                string_bound(if selector.route == LoopSelectorRoute::Ordered {
                    "committed"
                } else {
                    "stable"
                })?,
            ),
        ];
        if selector.route == LoopSelectorRoute::Ordered {
            producer_fields.push((
                "statementId",
                string_bound(selector.statement_id.as_deref()?)?,
            ));
            producer_fields.push(("versionId", string_bound(selector.version_id.as_deref()?)?));
        }
        let instance_id = selector.ancestor.as_ref().map(|ancestor| {
            generated_for_element_id(&ancestor.owner_element_id, &selector.owner_element_id, 0)
        });
        let witness = object_bound(&[
            ("route", string_bound(route)?),
            ("ownerElementId", string_bound(&selector.owner_element_id)?),
            (
                "instanceElementId",
                string_bound(instance_id.as_deref().unwrap_or(&selector.owner_element_id))?,
            ),
            ("scopeId", string_bound(&selector.scope_id)?),
            (
                "iterationBindingId",
                string_bound(&selector.iteration_binding_id)?,
            ),
            ("iterationIndex", NUMBER_BOUND),
            ("rootInvocations", NUMBER_BOUND),
            ("iterationStarts", NUMBER_BOUND),
            ("terminal", string_bound("completed")?),
            ("producer", object_bound(&producer_fields)?),
        ])?
        .checked_add(ancestor_witness_extra(selector)?)?;
        let shell = object_bound(&[
            ("selector", selector.wire_bound),
            ("status", string_bound("ok")?),
            ("ownerRoot", 0),
            ("nodes", 2),
            ("witness", witness),
        ])?;
        if shell > MAX_BYTES {
            return None;
        }
        Self::with_address(
            selector.root_span?,
            selector.target_path.as_ref()?,
            selector.target_span?,
            root,
            drawable_provenance(state),
            lane,
            Some(shell),
        )
    }

    pub(crate) fn bounded_committed_value(&self, entry: &Value) -> Option<Value> {
        if self.rejected {
            return None;
        }
        bounded_published_value(entry.pointer("/evaluation/value")?)
    }

    fn matches_retired_root(&self, value: &ScalarValue) -> bool {
        if self.rejected {
            return false;
        }
        match (
            self.nodes
                .get(&self.root)
                .and_then(|node| node.value.as_ref()),
            value,
        ) {
            (Some(ScalarValue::Number(observed)), ScalarValue::Number(actual)) => {
                observed.to_bits() == actual.to_bits()
            }
            (Some(observed), actual) => observed == actual,
            (None, _) => false,
        }
    }

    fn with_address(
        root_span: Span,
        target_path: &[Role],
        target_span: Span,
        root: &Node,
        mut prove_drawable: impl FnMut(&str) -> bool,
        lane: InspectionLane,
        loop_shell: Option<usize>,
    ) -> Option<Self> {
        let static_drawable_only = matches!(lane, InspectionLane::Drawable);
        let allow_collection =
            matches!(lane, InspectionLane::Ordered | InspectionLane::OrderedLocal);
        let allow_optional = matches!(lane, InspectionLane::OrderedLocal);
        let ordinary_numeric =
            super::expression_evaluator::static_expression_type(root) == Some(ScalarType::Number);
        let (span, _, _) = shape(root, ordinary_numeric, allow_collection, allow_optional)?;
        if span != root_span {
            return None;
        }
        let root_key = identity(root);
        let mut pending = vec![(root, span)];
        let mut nodes = HashMap::new();
        let mut control_witnesses = HashMap::new();
        let mut optional_nodes = HashMap::new();
        let mut static_bytes = loop_shell.unwrap_or_default();
        while let Some((node, parent)) = pending.pop() {
            let (span, ty, children) =
                shape(node, ordinary_numeric, allow_collection, allow_optional)?;
            if static_drawable_only && !is_static_drawable_numeric_node(node)
                || !parent.contains(span)
                || ordinary_numeric
                    && !(allow_collection && collection_length_node(node))
                    && !geometry_provenance(node, &mut prove_drawable)
                || control_witnesses.contains_key(&identity(node))
                || nodes.len() + control_witnesses.len() + pending.len() + children.len()
                    >= MAX_NODES
            {
                return None;
            }
            let refs = children
                .iter()
                .map(|(role, child)| (*role, identity(child)))
                .collect();
            pending.extend(children.into_iter().map(|(_, child)| (child, span)));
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
                        if static_bytes > MAX_BYTES {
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
            loop_budget: loop_shell.is_some(),
            rejected: false,
        })
    }

    pub(crate) fn observe(&mut self, node: &Node, evaluation: &ScalarEvaluation) {
        #[cfg(test)]
        record_test_count(1);
        if self.rejected {
            return;
        }
        if let Some(witness) = self.control_witnesses.get_mut(&identity(node)) {
            if let ScalarEvaluation::Ok { r#type: ty, value } = evaluation {
                let exact_type = match node {
                    Node::OptionalMember { r#type, .. } => r#type.as_ref() == Some(ty),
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
                                if bytes <= MAX_BYTES {
                                    self.retained = bytes;
                                    *witness = Some(ControlWitness::Choice(value.clone()));
                                    return;
                                }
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
            let bound = value_bound(value)?;
            let mut bytes = self
                .retained
                .checked_add(if self.retained == 0 { 2 } else { 1 })?;
            if self.loop_budget {
                // Reserve the full loop envelope before retaining values, and
                // count the root once as a row and again as the owner value.
                // Full target-relative paths are charged before materialization.
                bytes = bytes.checked_add(object_bound(&[
                    ("path", 2),
                    ("span", span_bound()?),
                    ("value", bound),
                ])?)?;
                if identity(node) == self.root {
                    bytes = bytes.checked_add(bound)?;
                }
            } else {
                bytes = bytes.checked_add(bound)?;
            }
            if bytes > MAX_BYTES {
                return None;
            }
            self.retained = bytes;
            proof.value = Some(value.clone());
            Some(())
        };
        self.rejected = store().is_none();
    }

    pub(crate) fn result(
        &self,
        selector: &InspectionSelector,
        published_owner: &Value,
    ) -> Option<Value> {
        self.result_for(
            selector,
            selector.bound()?,
            PublishedInspectionOwner::Encoded(published_owner),
            None,
        )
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
        self.result_for(
            selector,
            selector.bound()?,
            PublishedInspectionOwner::Encoded(&published),
            None,
        )
    }

    fn result_for(
        &self,
        selector: &impl Serialize,
        selector_bytes: usize,
        published_owner: PublishedInspectionOwner<'_>,
        witness: Option<(Value, usize)>,
    ) -> Option<Value> {
        let owner = self.nodes.get(&self.root)?.value.as_ref()?;
        let mut bytes = object_bound(&[
            ("selector", selector_bytes),
            ("status", string_bound("ok")?),
            ("ownerRoot", value_bound(owner)?),
            ("nodes", 2),
        ])?;
        if let Some((_, witness_bound)) = &witness {
            bytes = bytes
                .checked_add(string_bound("witness")?)?
                .checked_add(2)?
                .checked_add(*witness_bound)?;
        }
        if bytes > MAX_BYTES {
            return None;
        }
        let owner_json = value_json(owner);
        if self.rejected
            || !match published_owner {
                PublishedInspectionOwner::Primitive(value) => self.matches_retired_root(value),
                PublishedInspectionOwner::Encoded(value) => {
                    value.pointer("/status")?.as_str()? == "ok"
                        && value.pointer("/type/kind")? == owner_json.get("kind")?
                        && *value.get("value")? == owner_json
                }
            }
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
        let mut result =
            json!({ "selector": selector, "status": "ok", "ownerRoot": owner_json, "nodes": rows });
        if let Some((witness, _)) = witness {
            result
                .as_object_mut()?
                .insert("witness".to_owned(), witness);
        }
        (serde_json::to_vec(&result).ok()?.len() <= MAX_BYTES).then_some(result)
    }
}

#[cfg(test)]
#[test]
fn loop_capture_rejects_combined_shell_and_repeated_root_before_retention() {
    let selector = LoopInspectionSelector::parse(&json!({
        "kind":"loop-const-name", "mode":"ordinary", "route":"generic",
        "ownerStatementId":"loop", "ownerElementId":"loop", "scopeId":"for:loop",
        "iterationBindingId":"binding:iteration:loop", "bindingId":"binding:local",
        "statementId":"local", "sourceOrder":1, "rootSpan":{"start":0,"end":1},
        "targetSpan":{"start":0,"end":1}, "targetPath":[]
    }))
    .unwrap();
    for (chars, rejected) in [(100, false), (90_000, true)] {
        let root = Node::StringLiteral {
            span: ScalarSpan { start: 0, end: 1 },
            value: "a".repeat(chars),
            r#type: ScalarType::String,
        };
        let result = ScalarEvaluation::Ok {
            r#type: ScalarType::String,
            value: ScalarValue::String("a".repeat(chars)),
        };
        let ScalarEvaluation::Ok { value, .. } = &result else {
            unreachable!()
        };
        assert!(
            value_bound(value).unwrap() < MAX_BYTES,
            "one retained primitive fits alone"
        );
        let mut frame = InspectionFrame::with_loop_address(
            &selector,
            &root,
            &super::bindings_tests::empty_state(),
            InspectionLane::Ordinary,
        )
        .unwrap();
        frame.observe(&root, &result);
        assert_eq!(frame.rejected, rejected);
        assert_eq!(
            frame.nodes[&frame.root].value.is_none(),
            rejected,
            "refuse the cloned root before retention"
        );
    }
}

#[cfg(test)]
#[test]
fn loop_shell_is_present_when_static_match_metadata_is_accounted() {
    use super::types::TypedScalarValueMatchArm;
    let span = ScalarSpan { start: 1, end: 10 };
    let arm_span = ScalarSpan { start: 7, end: 8 };
    let label = "long-label";
    let root = Node::ValueMatch {
        span,
        scrutinee: Box::new(Node::ChoiceLiteral {
            span: ScalarSpan { start: 2, end: 3 },
            value: label.to_owned(),
            r#type: Some(ScalarType::Choice {
                options: vec![label.to_owned()],
            }),
        }),
        arms: vec![TypedScalarValueMatchArm {
            label: label.to_owned(),
            label_span: arm_span,
            binder: None,
            binder_span: None,
            binder_id: None,
            binder_type: None,
            expression: Node::NumberLiteral {
                span: arm_span,
                value: 17.0,
                r#type: ScalarType::Number,
            },
        }],
        r#type: Some(ScalarType::Number),
    };
    let metadata = string_bound(label).unwrap();
    assert!(InspectionFrame::with_address(
        span.into(),
        &[],
        span.into(),
        &root,
        |_| true,
        InspectionLane::Ordinary,
        Some(MAX_BYTES - metadata)
    )
    .is_some());
    assert!(InspectionFrame::with_address(
        span.into(),
        &[],
        span.into(),
        &root,
        |_| true,
        InspectionLane::Ordinary,
        Some(MAX_BYTES - metadata + 1)
    )
    .is_none());
}
