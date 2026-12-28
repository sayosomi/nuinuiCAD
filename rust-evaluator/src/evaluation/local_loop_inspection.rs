//! Request-local proof for a single authored numeric root range.
//! Only the actual expansion/ordered Exit can supply a row.
use super::scalars::{
    decode_scalar_type,
    inspection::{InspectionFrame, InspectionSelector, OccurrenceBudget, OccurrenceValue},
    scalar_value_matches_type, ForGroupIterationContext, ScalarEvaluation, ScalarType, ScalarValue,
    TypedScalarExpression,
};
use serde_json::{json, Value};
use std::io::{self, Write};

const MAX_BYTES: usize = 1_048_576;
const MAX_ROWS: usize = 1_000;
const MAX_NODES: usize = 20_000;

pub(super) fn requested_const_binding(request: &Value) -> Option<&str> {
    if request["mode"] != "localRange"
        || matches!(
            request
                .pointer("/selector/carryPhase/kind")
                .and_then(Value::as_str),
            Some("seed" | "next")
        )
    {
        return None;
    }
    let selected = request.pointer("/selector/selected")?;
    if !matches!(
        selected["kind"].as_str()?,
        "const-name" | "const-expression"
    ) {
        return None;
    }
    selected["bindingId"].as_str()
}

pub(super) fn bounded_json_bytes(value: &Value, max: usize) -> Option<usize> {
    struct Counter {
        bytes: usize,
        max: usize,
    }
    impl Write for Counter {
        fn write(&mut self, chunk: &[u8]) -> io::Result<usize> {
            self.bytes = self
                .bytes
                .checked_add(chunk.len())
                .filter(|&written| written <= self.max)
                .ok_or_else(|| io::Error::other("inspection exceeds byte budget"))?;
            Ok(chunk.len())
        }
        fn flush(&mut self) -> io::Result<()> {
            Ok(())
        }
    }
    let mut counter = Counter { bytes: 0, max };
    serde_json::to_writer(&mut counter, value).ok()?;
    Some(counter.bytes)
}

fn row_numerical_padding(row: &Value) -> usize {
    let bound = |value: &Value| -> usize {
        if value.is_number() {
            32usize.saturating_sub(bounded_json_bytes(value, 32).unwrap_or(32))
        } else {
            0
        }
    };
    bound(&row["binder"])
        + bound(&row["value"]["value"])
        + bound(&row["member"]["value"])
        + row["path"].as_array().map_or(0, |path| {
            path.iter().map(|part| bound(&part["binder"])).sum()
        })
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Route {
    Generic,
    Ordered,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Observation {
    None,
    Selected,
    Parent,
}

#[derive(Clone, Copy, PartialEq, serde::Serialize)]
struct Step {
    ordinal: usize,
    binder: f64,
}

struct ParentInvocation {
    runtime_id: String,
    path: Vec<Step>,
    route: Route,
    count: usize,
    next: usize,
    receipt: Option<Step>,
}

struct AncestorState {
    ids: Vec<String>,
    stack: Vec<ParentInvocation>,
    started: bool,
    child_route: Option<Route>,
    child_path: Option<Vec<Step>>,
    child_seen: usize,
}

struct LexicalOwner {
    scope: String,
    conditional: Option<(String, String)>,
}

impl LexicalOwner {
    fn parse(value: &Value) -> Option<Self> {
        let m = value.as_object()?;
        let owner = m.get("ownerId")?.as_str()?;
        let scope = m.get("scopeId")?.as_str()?;
        if owner.is_empty() || owner.len() > MAX_BYTES {
            return None;
        }
        let conditional = match m.get("kind")?.as_str()? {
            "namespace" if scope == format!("namespace:{owner}") && m.len() == 3 => None,
            "namespace" if scope == format!("namespace:{owner}") && m.len() == 4 => {
                let branch_owner = m.get("conditional")?.as_object()?;
                let id = branch_owner.get("ownerId")?.as_str()?;
                let branch = branch_owner.get("branch")?.as_str()?;
                if branch_owner.len() != 2
                    || id.is_empty()
                    || id.len() > MAX_BYTES
                    || id == owner
                    || !matches!(branch, "then" | "else")
                {
                    return None;
                }
                Some((id.into(), branch.into()))
            }
            "if" if m.len() == 4 => {
                let branch = m.get("branch")?.as_str()?;
                if !matches!(branch, "then" | "else") || scope != format!("if:{owner}:{branch}") {
                    return None;
                }
                Some((owner.into(), branch.into()))
            }
            _ => return None,
        };
        Some(Self {
            scope: scope.into(),
            conditional,
        })
    }
}

pub(crate) struct LocalConstAddress {
    pub(crate) selector: InspectionSelector,
    pub(crate) statement_id: String,
    expected: ScalarType,
    lexical: Option<LexicalOwner>,
    pub(crate) expression: bool,
    geometry_member: Option<GeometryMemberWitness>,
    geometry_root_proof: std::cell::Cell<Option<(usize, bool)>>,
}

impl LocalConstAddress {
    fn parse(
        selection: &Value,
        ordered: bool,
        module: bool,
        full_carry_phase: bool,
    ) -> Option<Self> {
        let m = selection.as_object()?;
        let statement = m.get("statementId")?.as_str()?;
        let binding = m.get("bindingId")?.as_str()?;
        let expression = m.get("kind")?.as_str()? == "const-expression" && !full_carry_phase;
        let path = m.get("targetPath")?.as_array()?;
        if m.len() != 8 + usize::from(m.contains_key("lexical"))
            || path.len() >= MAX_NODES
            || statement.is_empty()
            || statement.len() > MAX_BYTES
            || binding.is_empty()
            || binding.len() > MAX_BYTES
            || (!module && !full_carry_phase && binding.strip_prefix("binding:") != Some(statement))
            || (module && m.contains_key("lexical"))
            || (!expression && (!path.is_empty() || m.get("rootSpan")? != m.get("targetSpan")?))
        {
            return None;
        }
        let expected = match m.get("valueType")?.as_str()? {
            "number" => ScalarType::Number,
            "boolean" => ScalarType::Boolean,
            "string" => ScalarType::String,
            _ => return None,
        };
        let mut projected = json!({
            "mode": if ordered { "ordered" } else { "ordinary" },
            "bindingId": binding, "sourceOrder": m.get("sourceOrder")?,
            "rootSpan": m.get("rootSpan")?, "targetSpan": m.get("targetSpan")?, "targetPath": path
        });
        if ordered {
            projected["versionId"] = json!(statement);
            projected["statementId"] = json!(statement);
        }
        let lexical = if let Some(owner) = m.get("lexical") {
            Some(LexicalOwner::parse(owner)?)
        } else {
            None
        };
        Some(Self {
            selector: InspectionSelector::parse(&projected)?,
            statement_id: statement.into(),
            expected,
            lexical,
            expression,
            geometry_member: None,
            geometry_root_proof: std::cell::Cell::new(None),
        })
    }

    pub(crate) fn matches_lexical_scope(&self, actual: &str, owner_binding: &str) -> bool {
        if let Some(lexical) = &self.lexical {
            lexical.scope == actual
        } else {
            actual.strip_prefix("for:") == owner_binding.strip_prefix("binding:iteration:")
        }
    }

    pub(crate) fn matches(
        &self,
        order: usize,
        declared: &ScalarType,
        root: &TypedScalarExpression,
    ) -> bool {
        self.selector.source_order == order
            && (self.expression || &self.expected == declared)
            && self.selector.matches_root(root)
            && self.matches_geometry_root(root)
    }

    fn matches_geometry_root(&self, root: &TypedScalarExpression) -> bool {
        let Some(witness) = &self.geometry_member else {
            return true;
        };
        // Generic retirement sees the same compiled initializer in every
        // occurrence. Never walk the initializer again or substitute a new one.
        let identity = std::ptr::from_ref(root) as usize;
        if let Some((proven_root, valid)) = self.geometry_root_proof.get() {
            return valid && proven_root == identity;
        }
        let valid = witness.matches_root(root);
        self.geometry_root_proof.set(Some((identity, valid)));
        valid
    }
    pub(crate) fn observe_partial(
        &self,
        published: Option<&ScalarEvaluation>,
        frame: Option<&InspectionFrame>,
        failure: Option<bool>,
    ) -> Observed {
        let nodes = frame.map_or(0, InspectionFrame::occurrence_nodes);
        let outcome = match published {
            None => Observed::Unreached,
            Some(ScalarEvaluation::Error { .. }) => Observed::Failed,
            Some(published) => {
                if let Some(frame) = frame {
                    match frame.occurrence_value(published) {
                        OccurrenceValue::Value(value)
                            if value["kind"].as_str()
                                == Some(match self.expected {
                                    ScalarType::Number => "number",
                                    ScalarType::String => "string",
                                    ScalarType::Boolean => "boolean",
                                    _ => return Observed::Unproven,
                                }) =>
                        {
                            Observed::Value(value)
                        }
                        OccurrenceValue::Unreached => Observed::Unreached,
                        OccurrenceValue::Failed => Observed::Failed,
                        OccurrenceValue::Budget => Observed::Budget,
                        _ => Observed::Unproven,
                    }
                } else if failure == Some(true) {
                    Observed::Budget
                } else {
                    Observed::Unproven
                }
            }
        };
        if failure == Some(true) && nodes == 0 && !matches!(outcome, Observed::Budget) {
            // A failed receipt can still have consumed the entire probe budget.
            return Observed::FailedAtBudget(Box::new(outcome));
        }
        Observed::Probe(Box::new(outcome), nodes)
    }

    pub(crate) fn observe(&self, value: Option<&ScalarEvaluation>, budget: usize) -> Observed {
        observed_primitive(&self.expected, value, budget)
    }
}

fn observed_primitive(
    expected: &ScalarType,
    value: Option<&ScalarEvaluation>,
    budget: usize,
) -> Observed {
    let Some(value) = value else {
        return Observed::Unreached;
    };
    match value {
        ScalarEvaluation::Error { .. } => Observed::Failed,
        ScalarEvaluation::Ok { r#type, value } if r#type == expected => match (r#type, value) {
            (ScalarType::Number, ScalarValue::Number(n)) if n.is_finite() => {
                Observed::Value(json!({"kind":"number", "value": n}))
            }
            (ScalarType::Boolean, ScalarValue::Boolean(flag)) => {
                Observed::Value(json!({"kind":"boolean", "value": flag}))
            }
            (ScalarType::String, ScalarValue::String(text)) => {
                let Some(_size) = text.bytes().try_fold(2usize, |size, byte| {
                    let next = size
                        + match byte {
                            b'"' | b'\\' | b'\n' | b'\r' | b'\t' | 8 | 12 => 2,
                            0..=31 => 6,
                            _ => 1,
                        };
                    (next <= budget).then_some(next)
                }) else {
                    return Observed::Budget;
                };
                Observed::Value(json!({"kind":"string", "value":text}))
            }
            _ => Observed::Unproven,
        },
        _ => Observed::Unproven,
    }
}

pub(crate) enum Observed {
    Value(Value),
    Unreached,
    Failed,
    Budget,
    Unproven,
    Probe(Box<Observed>, usize),
    FailedAtBudget(Box<Observed>),
}

pub(crate) enum LocalProbe {
    Frame(InspectionFrame),
    Budget,
    Unproven,
}

impl LocalProbe {
    pub(crate) fn frame_mut(&mut self) -> Option<&mut InspectionFrame> {
        if let Self::Frame(frame) = self {
            Some(frame)
        } else {
            None
        }
    }
    pub(crate) fn parts(&self) -> (Option<&InspectionFrame>, Option<bool>) {
        match self {
            Self::Frame(frame) => (Some(frame), None),
            Self::Budget => (None, Some(true)),
            Self::Unproven => (None, Some(false)),
        }
    }
}

struct ConditionAddress {
    element: String,
    kind: String,
    selector: InspectionSelector,
}

impl ConditionAddress {
    fn parse(value: &Value, loop_id: &str) -> Option<Self> {
        let shape = value.as_object()?;
        let element = shape.get("elementId")?.as_str()?;
        let kind = shape.get("valueType")?.as_str()?;
        if shape.len() != 6
            || element.is_empty()
            || element.len() > MAX_BYTES
            || element == loop_id
            || !matches!(kind, "number" | "boolean" | "string")
        {
            return None;
        }
        let selector = InspectionSelector::parse(&json!({
            "mode":"ordered", "bindingId":element, "versionId":element, "statementId":element, "sourceOrder":0,
            "rootSpan":shape.get("rootSpan")?, "targetSpan":shape.get("targetSpan")?, "targetPath":shape.get("targetPath")?
        }))?;
        Some(Self {
            element: element.into(),
            kind: kind.into(),
            selector,
        })
    }
}

struct GeometryMemberWitness {
    binder_id: String,
    geometry_kind: &'static str,
}

impl GeometryMemberWitness {
    fn parse(value: &Value, binder: &str) -> Option<Self> {
        let fields = value.as_object()?;
        let geometry_kind = match fields.get("geometryKind")?.as_str()? {
            "point" => "point",
            "line" => "line",
            "path" => "path",
            _ => return None,
        };
        (fields.len() == 2).then(|| Self {
            binder_id: binder.into(),
            geometry_kind,
        })
    }

    fn matches_root(&self, root: &TypedScalarExpression) -> bool {
        let mut pending = vec![root];
        let mut count = 0;
        let mut found = false;
        while let Some(node) = pending.pop() {
            count += 1;
            if count + pending.len() > MAX_NODES {
                return false;
            }
            match node {
                TypedScalarExpression::NumberLiteral {
                    r#type: ScalarType::Number,
                    ..
                }
                | TypedScalarExpression::Reference {
                    binding_id: Some(_),
                    r#type: Some(ScalarType::Number),
                    ..
                } => {}
                TypedScalarExpression::Unary {
                    operand,
                    r#type: Some(ScalarType::Number),
                    ..
                } => pending.push(operand),
                TypedScalarExpression::Group {
                    expression,
                    r#type: Some(ScalarType::Number),
                    ..
                } => pending.push(expression),
                TypedScalarExpression::Binary {
                    left,
                    right,
                    r#type: Some(ScalarType::Number),
                    ..
                } => {
                    pending.push(right);
                    pending.push(left);
                }
                TypedScalarExpression::GeometryProperty { .. }
                    if super::scalars::inspection::exact_loop_geometry_property(
                        node,
                        &self.binder_id,
                        self.geometry_kind,
                    )
                    .is_some() =>
                {
                    found = true;
                }
                _ => return false,
            }
        }
        found
    }

    fn matches_active(&self, member: Option<&super::types::GeometryInputTarget>) -> bool {
        use super::types::GeometryInputTarget;
        match member {
            Some(GeometryInputTarget::Coordinate { .. }) => self.geometry_kind == "point",
            Some(GeometryInputTarget::Drawable {
                geometry_type,
                point_key: None,
                stage_path: None,
                ..
            }) => geometry_type == self.geometry_kind,
            _ => false,
        }
    }
}

struct RecordFieldWitness {
    binding_id: String,
    record_statement_id: String,
    field_index: u64,
}

impl RecordFieldWitness {
    fn parse(value: &Value) -> Option<Self> {
        let fields = value.as_object()?;
        let binding_id = fields.get("bindingId")?.as_str()?;
        let record_statement_id = fields.get("recordStatementId")?.as_str()?;
        let field_index = fields.get("fieldIndex")?.as_u64()?;
        (fields.len() == 4
            && !binding_id.is_empty()
            && binding_id.len() <= MAX_BYTES
            && !record_statement_id.is_empty()
            && record_statement_id.len() <= MAX_BYTES
            && field_index <= 9_007_199_254_740_991)
            .then(|| Self {
                binding_id: binding_id.into(),
                record_statement_id: record_statement_id.into(),
                field_index,
            })
    }

    fn matches_element(&self, element: &Value) -> bool {
        let descriptor_matches = |field: &Value| {
            field["recordStatementId"].as_str() == Some(&self.record_statement_id)
                && field["fieldIndex"].as_u64() == Some(self.field_index)
        };
        let projection = &element["iterationRecordProjection"];
        let authored = &element["iterationElementValueType"];
        authored["kind"] == "record"
            && authored["identity"].as_str() == Some(&self.record_statement_id)
            && projection["typeIdentity"].as_str() == Some(&self.record_statement_id)
            && projection["fields"]
                .as_array()
                .is_some_and(|fields| match fields.as_slice() {
                    [field] => {
                        field["bindingId"].as_str() == Some(&self.binding_id)
                            && field["type"]["kind"] == "number"
                            && descriptor_matches(field)
                            && field["fieldPath"].as_array().is_some_and(|path| {
                                match path.as_slice() {
                                    [leaf] => descriptor_matches(leaf),
                                    _ => false,
                                }
                            })
                    }
                    _ => false,
                })
    }

    fn matches_root(&self, root: &TypedScalarExpression) -> bool {
        let mut pending = vec![root];
        let mut count = 0;
        let mut found = false;
        while let Some(node) = pending.pop() {
            count += 1;
            if count + pending.len() > MAX_NODES {
                return false;
            }
            match node {
                TypedScalarExpression::NumberLiteral {
                    r#type: ScalarType::Number,
                    ..
                } => {}
                TypedScalarExpression::Reference {
                    binding_id: Some(binding),
                    r#type: Some(ScalarType::Number),
                    ..
                } => {
                    found |= binding == &self.binding_id;
                }
                TypedScalarExpression::Unary {
                    operand,
                    r#type: Some(ScalarType::Number),
                    ..
                } => pending.push(operand),
                TypedScalarExpression::Group {
                    expression,
                    r#type: Some(ScalarType::Number),
                    ..
                } => pending.push(expression),
                TypedScalarExpression::Binary {
                    left,
                    right,
                    r#type: Some(ScalarType::Number),
                    ..
                } => {
                    pending.push(right);
                    pending.push(left);
                }
                _ => return false,
            }
        }
        found
    }
}

#[derive(Clone, Copy)]
struct InspectionLimits {
    bytes: usize,
    rows: usize,
    nodes: usize,
}

impl InspectionLimits {
    const REQUEST_MAX: Self = Self {
        bytes: MAX_BYTES,
        rows: MAX_ROWS,
        nodes: MAX_NODES,
    };
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum ScalarCarryInspectionPhase {
    Seed,
    Local,
    Next,
}

struct ScalarCarryInspectionAddress {
    phase: ScalarCarryInspectionPhase,
    binding_id: String,
    next_binding_id: String,
    next_source_order: usize,
}
impl ScalarCarryInspectionAddress {
    fn parse(value: &Value, selected: &Value, owner: &str) -> Option<Self> {
        let fields = value.as_object()?;
        if fields.len() != 4
            || selected["kind"] != "const-expression"
            || selected["valueType"] != "number"
            || selected.get("lexical").is_some()
            || !selected.get("targetPath")?.as_array()?.is_empty()
            || selected["rootSpan"] != selected["targetSpan"]
        {
            return None;
        }
        let phase = match fields.get("kind")?.as_str()? {
            "seed" => ScalarCarryInspectionPhase::Seed,
            "local" => ScalarCarryInspectionPhase::Local,
            "next" => ScalarCarryInspectionPhase::Next,
            _ => return None,
        };
        let binding_id = fields.get("carryBindingId")?.as_str()?;
        let next_binding_id = fields.get("nextBindingId")?.as_str()?;
        let next_source_order = usize::try_from(fields.get("nextSourceOrder")?.as_u64()?).ok()?;
        if binding_id.is_empty()
            || binding_id.len() > MAX_BYTES
            || next_binding_id.is_empty()
            || next_binding_id.len() > MAX_BYTES
            || binding_id == next_binding_id
        {
            return None;
        }
        let selected_binding = selected.get("bindingId")?.as_str()?;
        let statement = selected.get("statementId")?.as_str()?;
        let valid = match phase {
            ScalarCarryInspectionPhase::Seed => {
                selected_binding == binding_id && statement == owner
            }
            ScalarCarryInspectionPhase::Next => {
                selected_binding == next_binding_id
                    && statement == next_binding_id
                    && selected.get("sourceOrder")?.as_u64()? == next_source_order as u64
            }
            ScalarCarryInspectionPhase::Local => {
                selected_binding.strip_prefix("binding:") == Some(statement)
            }
        };
        valid.then(|| Self {
            phase,
            binding_id: binding_id.into(),
            next_binding_id: next_binding_id.into(),
            next_source_order,
        })
    }
}

pub(crate) struct LocalLoopInspection {
    selector: Value,
    pub(super) generated_legacy:
        Option<super::generated_legacy_range_inspection::GeneratedLegacyRangeInspection>,
    limits: InspectionLimits,
    owner: String,
    module_instance: Option<String>,
    ordered_document: bool,
    collection: Option<(String, ScalarType)>,
    record_field: Option<RecordFieldWitness>,
    ancestor: Option<AncestorState>,
    address: Option<LocalConstAddress>,
    condition: Option<ConditionAddress>,
    condition_observed: Option<Observed>,
    condition_runtime_owner: Option<String>,
    ordered_const_proven: bool,
    carry_phase: Option<ScalarCarryInspectionAddress>,
    carry_phase_proven: bool,
    observed_carry: Option<ScalarEvaluation>,
    ordered_probe: Option<LocalProbe>,
    remaining_nodes: usize,
    reach_identity: std::cell::Cell<Option<(usize, usize)>>,
    failed: bool,
    unreached: bool,
    invocation: Option<(Route, usize)>,
    seen: usize,
    bytes: usize,
    rows: Vec<Value>,
    truncated: bool,
    valid: bool,
    finished: bool,
}

impl LocalLoopInspection {
    pub(super) fn parse(request: &Value, ordered_document: bool) -> Option<Self> {
        let packet = request.as_object()?;
        if packet.len() != 2 || packet.get("mode")?.as_str()? != "localRange" {
            return None;
        }
        let selector = packet.get("selector")?;
        if selector.get("moduleInstanceId").is_some() && selector["selected"]["kind"] == "binder" {
            return None;
        }
        Self::parse_selector(selector, ordered_document, InspectionLimits::REQUEST_MAX)
    }

    // Keep the exact one-owner decoder available to the batch admission.
    fn parse_selector(
        selector: &Value,
        ordered_document: bool,
        limits: InspectionLimits,
    ) -> Option<Self> {
        if limits.bytes > MAX_BYTES || limits.nodes > MAX_NODES || limits.rows > MAX_ROWS {
            return None;
        }
        let fields = selector.as_object()?;
        let owner = fields.get("ownerStatementId")?.as_str()?;
        let element = fields.get("ownerElementId")?.as_str()?;
        let scope = fields.get("scopeId")?.as_str()?;
        let binder = fields.get("iterationBindingId")?.as_str()?;
        let module_instance = if let Some(instance) = fields.get("moduleInstanceId") {
            Some(instance.as_str()?)
        } else {
            None
        };
        if [owner, element, scope, binder]
            .iter()
            .any(|id| id.is_empty() || id.len() > MAX_BYTES)
            || fields.len()
                != 6 + usize::from(fields.contains_key("collection"))
                    + usize::from(fields.contains_key("ancestor"))
                    + usize::from(module_instance.is_some())
                    + usize::from(fields.contains_key("carryPhase"))
            || fields.get("requiresExecutionOrdering")?.as_bool()? != ordered_document
        {
            return None;
        }
        if let Some(instance) = module_instance {
            if !ordered_document
                || instance.is_empty()
                || instance.len() > MAX_BYTES
                || owner == element
                || instance == element
                || instance == owner
                || fields.contains_key("collection")
                || (fields.contains_key("ancestor")
                    && fields["selected"]["kind"] != "binder"
                    && fields.get("selected")?.get("valueType")?.as_str()? != "number")
                || !matches!(
                    fields.get("selected")?.get("kind")?.as_str()?,
                    "const-name" | "const-expression" | "binder"
                )
            {
                return None;
            }
        } else if element != owner
            || scope != format!("for:{owner}")
            || binder != format!("binding:iteration:{owner}")
        {
            return None;
        }
        let mut record_field = None;
        let mut geometry_member = None;
        let collection = if let Some(value) = fields.get("collection") {
            let value = value.as_object()?;
            let id = value.get("valueId")?.as_str()?;
            if value.len() != 2 || id.is_empty() || id.len() > MAX_BYTES {
                return None;
            }
            let wire_type = value.get("valueType")?;
            let ty = match wire_type.as_str() {
                Some("number") => ScalarType::Number,
                Some("boolean") => ScalarType::Boolean,
                Some("string") => ScalarType::String,
                None if wire_type["kind"] == "geometryMember" => {
                    geometry_member = Some(GeometryMemberWitness::parse(wire_type, binder)?);
                    ScalarType::Number
                }
                None if wire_type["kind"] == "recordField" => {
                    record_field = Some(RecordFieldWitness::parse(wire_type)?);
                    ScalarType::Number
                }
                None if wire_type["kind"] == "choice"
                    || wire_type["kind"] == "optional"
                        && wire_type.pointer("/valueType/kind").and_then(Value::as_str)
                            == Some("number") =>
                {
                    bounded_json_bytes(wire_type, MAX_BYTES)?;
                    let decoded = decode_scalar_type(wire_type).ok()?;
                    if let ScalarType::Choice { options } = &decoded {
                        let unique = options.iter().collect::<std::collections::HashSet<_>>();
                        if options.is_empty() || unique.len() != options.len() {
                            return None;
                        }
                    }
                    decoded
                }
                _ => return None,
            };
            Some((id.into(), ty))
        } else {
            None
        };
        let selection = fields.get("selected")?;
        let carry_phase = if let Some(phase) = fields.get("carryPhase") {
            if !ordered_document
                || module_instance.is_some()
                || fields.contains_key("ancestor")
                || collection
                    .as_ref()
                    .is_some_and(|(_, ty)| phase["kind"] != "seed" || *ty != ScalarType::Number)
            {
                return None;
            }
            Some(ScalarCarryInspectionAddress::parse(
                phase, selection, owner,
            )?)
        } else {
            None
        };
        let mut address = match selection.get("kind")?.as_str()? {
            "binder"
                if module_instance.is_some()
                    && selection.as_object()?.len() == 2
                    && selection.get("sourceOrder")?.as_u64().is_some() =>
            {
                None
            }
            "binder" if module_instance.is_none() && selection.as_object()?.len() == 1 => None,
            "condition" => None,
            "const-name" | "const-expression" => Some(LocalConstAddress::parse(
                selection,
                ordered_document,
                module_instance.is_some(),
                carry_phase.is_some(),
            )?),
            _ => return None,
        };
        if collection.as_ref().is_some_and(|(_, ty)| {
            matches!(ty, ScalarType::Optional { .. } | ScalarType::Choice { .. })
        }) && (fields.contains_key("ancestor")
            || !address
                .as_ref()
                .is_some_and(|address| address.lexical.is_none()))
        {
            return None;
        }
        if record_field.is_some()
            && (!ordered_document
                || module_instance.is_some()
                || fields.contains_key("ancestor")
                || !address.as_ref().is_some_and(|address| {
                    address.lexical.is_none() && address.expected == ScalarType::Number
                }))
        {
            return None;
        }
        if let Some(witness) = geometry_member {
            let target = address.as_mut()?;
            if target.expected != ScalarType::Number
                || target.lexical.is_some()
                || module_instance.is_some()
                || fields.contains_key("ancestor")
            {
                return None;
            }
            target.geometry_member = Some(witness);
        }
        let condition = if selection.get("kind")?.as_str()? == "condition" {
            if collection.is_some() != fields.contains_key("ancestor") {
                return None;
            }
            Some(ConditionAddress::parse(selection, owner)?)
        } else {
            None
        };
        let ancestor = if let Some(ancestor) = fields.get("ancestor") {
            let fields = ancestor.as_object()?;
            let id = fields.get("ownerId")?.as_str()?;
            if id.is_empty()
                || id.len() > MAX_BYTES
                || id == owner
                || module_instance.is_some_and(|instance| {
                    id == instance || id == element || fields.contains_key("lineage")
                })
                || collection.as_ref().is_some_and(|(_, ty)| {
                    *ty != ScalarType::Number
                        || fields.contains_key("lineage")
                        || selection["kind"] == "binder"
                        || address
                            .as_ref()
                            .is_some_and(|address| address.lexical.is_some())
                })
            {
                return None;
            }
            let ids = if let Some(lineage) = fields.get("lineage") {
                let values = lineage.as_array()?;
                if fields.len() != 2
                    || values.len() < 2
                    || values.len() >= MAX_NODES
                    || values.last().and_then(Value::as_str) != Some(id)
                {
                    return None;
                }
                let mut length = 0usize;
                let mut unique = std::collections::HashSet::new();
                let mut ids = Vec::with_capacity(values.len());
                for item in values {
                    let item = item.as_str()?;
                    length = length.checked_add(item.len())?;
                    if item.is_empty()
                        || item == owner
                        || length > MAX_BYTES
                        || !unique.insert(item)
                    {
                        return None;
                    }
                    ids.push(item.to_owned());
                }
                ids
            } else if fields.len() == 1 {
                vec![id.into()]
            } else {
                return None;
            };
            Some(AncestorState {
                ids,
                stack: Vec::new(),
                started: false,
                child_route: None,
                child_path: None,
                child_seen: 0,
            })
        } else {
            None
        };
        let bytes = bounded_json_bytes(
            &json!({
                "selector": selector, "status": "truncated", "unreached": false, "failed": false, "nodeCount": MAX_NODES, "rows": []
            }),
            limits.bytes,
        )?;
        Some(Self {
            selector: selector.clone(),
            generated_legacy: None,
            limits,
            owner: owner.to_owned(),
            module_instance: module_instance.map(str::to_owned),
            ordered_document,
            collection,
            record_field,
            ancestor,
            address,
            condition,
            condition_observed: None,
            condition_runtime_owner: None,
            ordered_const_proven: false,
            carry_phase,
            carry_phase_proven: false,
            observed_carry: None,
            ordered_probe: None,
            remaining_nodes: limits.nodes,
            reach_identity: std::cell::Cell::new(None),
            failed: false,
            unreached: false,
            invocation: None,
            seen: 0,
            bytes,
            rows: Vec::new(),
            truncated: false,
            valid: true,
            finished: false,
        })
    }

    pub(super) fn generated_module_outer(&self) -> Option<&str> {
        self.module_instance.as_ref()?;
        let [outer] = self.ancestor.as_ref()?.ids.as_slice() else {
            return None;
        };
        Some(outer.as_str())
    }

    pub(super) fn module_target(&self) -> Option<(&str, &str)> {
        Some((
            self.selector["ownerElementId"].as_str()?,
            self.module_instance.as_deref()?,
        ))
    }

    pub(super) fn matches_module_owner(&self, owner: &str, scope: &str, iteration: &str) -> bool {
        self.owner == owner
            && self.selector["scopeId"].as_str() == Some(scope)
            && self.selector["iterationBindingId"].as_str() == Some(iteration)
    }

    fn geometry_witness(&self) -> Option<&GeometryMemberWitness> {
        self.address.as_ref()?.geometry_member.as_ref()
    }

    pub(super) fn begin(
        &mut self,
        template: &Value,
        instance: &Value,
        ancestors: (&[super::types::ForGroupGeneratedOccurrenceStep], &[Value]),
        route: Route,
        count: usize,
        source_evidence: (bool, bool),
    ) -> Observation {
        let Some(template_id) = template.get("id").and_then(Value::as_str) else {
            return Observation::None;
        };
        let instance_id = instance.get("id").and_then(Value::as_str);
        let parent_depth = self
            .ancestor
            .as_ref()
            .and_then(|a| a.ids.iter().position(|id| id == template_id));
        if parent_depth.is_none() && self.selector["ownerElementId"].as_str() != Some(template_id) {
            return Observation::None;
        }
        if !self.valid
            || self.finished
            || !self.source_matches(template, count, source_evidence, parent_depth.is_none())
            || (route == Route::Ordered && !self.ordered_document)
            || (self.record_field.is_some() && route != Route::Ordered)
            || (self.carry_phase.as_ref().is_some_and(|phase| {
                route != Route::Ordered
                    || (phase.phase != ScalarCarryInspectionPhase::Seed && count != 1)
                    || (self.collection.is_some() && count == 1)
                    || (self.collection.is_none() && count == 0)
            }))
        {
            self.invalidate();
            return Observation::None;
        }
        if let Some(outer) = &mut self.ancestor {
            let depth = parent_depth.unwrap_or(outer.ids.len());
            if depth != outer.stack.len()
                || ancestors.0.len() != depth
                || ancestors.1.len() != depth
            {
                self.invalidate();
                return Observation::None;
            }
            let Some(runtime_id) = instance_id else {
                self.invalidate();
                return Observation::None;
            };
            if depth == 0 {
                if runtime_id != template_id
                    || template.get("parentGroupId").is_some_and(|v| !v.is_null())
                    || outer.started
                {
                    self.invalidate();
                    return Observation::None;
                }
                outer.started = true;
            } else if let Some(module_instance) = self.module_instance.as_deref() {
                let outer_template = &outer.ids[0];
                let ordinal = outer.stack[0].next;
                let expected_parent = super::for_group::generated_for_element_id(
                    outer_template,
                    module_instance,
                    ordinal,
                );
                let expected_runtime = super::for_group::generated_for_element_id(
                    outer_template,
                    template_id,
                    ordinal,
                );
                if route != Route::Ordered
                    || depth != 1
                    || parent_depth.is_some()
                    || template["parentGroupId"].as_str() != Some(module_instance)
                    || instance["parentGroupId"].as_str() != Some(expected_parent.as_str())
                    || runtime_id != expected_runtime
                {
                    self.invalidate();
                    return Observation::None;
                }
            } else if runtime_id == template_id
                || template["parentGroupId"].as_str() != Some(&outer.ids[depth - 1])
            {
                self.invalidate();
                return Observation::None;
            }
            let mut path = Vec::with_capacity(depth);
            for (i, (step, variable)) in ancestors.0.iter().zip(ancestors.1).enumerate() {
                let Some(binder) = variable
                    .get("value")
                    .and_then(Value::as_f64)
                    .filter(|v| v.is_finite())
                else {
                    self.invalidate();
                    return Observation::None;
                };
                let frame = &outer.stack[i];
                if step.template_for_group_id != outer.ids[i]
                    || step.iteration_index != frame.next
                    || frame.next >= frame.count
                    || variable["id"].as_str()
                        != Some(format!("{}:iteration", frame.runtime_id).as_str())
                    || frame.receipt.is_some()
                    || frame.path != path
                {
                    self.invalidate();
                    return Observation::None;
                }
                path.push(Step {
                    ordinal: step.iteration_index,
                    binder,
                });
            }
            if parent_depth.is_some() {
                outer.stack.push(ParentInvocation {
                    runtime_id: runtime_id.into(),
                    path,
                    route,
                    count,
                    next: 0,
                    receipt: None,
                });
                return Observation::Parent;
            }
            if outer.child_path.is_some()
                || self.invocation.is_some()
                || outer.child_route.is_some_and(|prior| prior != route)
            {
                self.invalidate();
                return Observation::None;
            }
            outer.child_route = Some(route);
            outer.child_seen = 0;
            outer.child_path = Some(path);
        } else if !ancestors.0.is_empty()
            || !ancestors.1.is_empty()
            || instance_id != Some(template_id)
            || (if let Some(module_instance) = self.module_instance.as_deref() {
                route != Route::Ordered
                    || template["parentGroupId"].as_str() != Some(module_instance)
            } else {
                template
                    .get("parentGroupId")
                    .is_some_and(|value| !value.is_null())
            })
            || self.invocation.is_some()
        {
            self.invalidate();
            return Observation::None;
        }
        self.invocation = Some((route, count));
        if self.condition.is_some() {
            self.condition_runtime_owner = instance_id.map(str::to_owned);
        }
        Observation::Selected
    }

    pub(super) fn retire_outer(&mut self, owner: &str, ordinal: usize, binder: f64, route: Route) {
        if let Some(parent) = &mut self.ancestor {
            let depth = parent.stack.len().checked_sub(1);
            if depth.is_some_and(|depth| parent.ids.get(depth).is_some_and(|id| id == owner)) {
                if let Some(frame) = parent.stack.last_mut() {
                    if self.valid
                        && frame.route == route
                        && ordinal < frame.count
                        && frame.next == ordinal
                        && frame.receipt == Some(Step { ordinal, binder })
                    {
                        frame.receipt = None;
                        frame.next += 1;
                        return;
                    }
                }
            }
        }
        self.invalidate();
    }

    fn source_matches(
        &self,
        element: &Value,
        count: usize,
        source_evidence: (bool, bool),
        selected: bool,
    ) -> bool {
        let (scalar_overrides, geometry_leaf) = source_evidence;
        if let Some((value_id, kind)) = self.collection.as_ref().filter(|_| selected) {
            let exact_type = |field: &str| match kind {
                ScalarType::Number => element[field]["kind"] == "number",
                ScalarType::Boolean => element[field]["kind"] == "boolean",
                ScalarType::String => element[field]["kind"] == "string",
                ScalarType::Optional { .. } | ScalarType::Choice { .. } => {
                    element[field] == self.selector["collection"]["valueType"]
                }
            };
            element
                .get("iterationSource")
                .and_then(Value::as_str)
                .is_some()
                && element["iterationSourceValueId"].as_str() == Some(value_id)
                && if let Some(witness) = &self.record_field {
                    !scalar_overrides && witness.matches_element(element)
                } else if let Some(witness) = self.geometry_witness() {
                    !scalar_overrides
                        && geometry_leaf
                        && element["iterationElementValueType"]["kind"].as_str()
                            == Some(witness.geometry_kind)
                } else {
                    exact_type("iterationElementType")
                        && exact_type("iterationElementValueType")
                        && (scalar_overrides || count == 0)
                }
        } else {
            !scalar_overrides
                && [
                    "iterationSource",
                    "iterationSourceValueId",
                    "iterationSourceOrder",
                    "iterationElementType",
                    "iterationElementValueType",
                ]
                .iter()
                .all(|key| element.get(key).is_none())
        }
    }

    fn member_for(
        &self,
        actual: Option<&ScalarEvaluation>,
    ) -> Result<(Option<Value>, usize), Observed> {
        let remaining = self.limits.bytes.saturating_sub(self.bytes);
        if self.geometry_witness().is_some() {
            return Ok((None, remaining));
        }
        let Some((_, ty)) = &self.collection else {
            return Ok((None, remaining));
        };
        let member_budget = if self.address.is_none() {
            remaining / 2
        } else {
            remaining
        };
        let observed = match ty {
            ScalarType::Optional { .. } | ScalarType::Choice { .. } => match actual {
                None => Observed::Unreached,
                Some(ScalarEvaluation::Error { .. }) => Observed::Failed,
                Some(ScalarEvaluation::Ok { r#type, value })
                    if r#type == ty && scalar_value_matches_type(ty, value) =>
                {
                    match value {
                        ScalarValue::None => Observed::Value(json!({"kind":"none"})),
                        ScalarValue::Number(number) if number.is_finite() => {
                            Observed::Value(json!({"kind":"number","value":number}))
                        }
                        ScalarValue::Choice { value, options } => {
                            let wire_options = &self.selector["collection"]["valueType"]["options"];
                            if value.len() > member_budget
                                || bounded_json_bytes(wire_options, member_budget - value.len())
                                    .is_none()
                            {
                                Observed::Budget
                            } else {
                                Observed::Value(
                                    json!({"kind":"choice","value":value,"options":options}),
                                )
                            }
                        }
                        _ => Observed::Unproven,
                    }
                }
                _ => Observed::Unproven,
            },
            _ => observed_primitive(ty, actual, member_budget),
        };
        match observed {
            Observed::Value(value) => {
                let size = bounded_json_bytes(&value, member_budget).ok_or(Observed::Budget)?;
                Ok((Some(value), remaining - size))
            }
            Observed::Unreached => Err(Observed::Unproven),
            other => Err(other),
        }
    }

    pub(crate) fn has_exact_local_frame(&self, owners: &std::collections::HashSet<String>) -> bool {
        let Some(owner) = self.selector["iterationBindingId"].as_str() else {
            return false;
        };
        let ancestors: &[_] = self
            .ancestor
            .as_ref()
            .map_or(&[], |parent| parent.ids.as_slice());
        owners.len() == ancestors.len() + 1
            && owners.contains(owner)
            && ancestors
                .iter()
                .all(|id| owners.contains(&format!("binding:iteration:{id}")))
    }

    pub(crate) fn exact_ordered_owner_chain(&self, control: &Value, selected_owner: &str) -> bool {
        let Some(chain) = control.get("ownerChain").and_then(Value::as_array) else {
            return false;
        };
        if self.module_instance.is_some() {
            let selected = if let Some(outer) = self.generated_module_outer() {
                let [parent, selected] = chain.as_slice() else {
                    return false;
                };
                if parent["kind"] != "forGroup"
                    || parent["ownerStatementId"] != outer
                    || parent["scopeId"] != format!("for:{outer}")
                {
                    return false;
                }
                selected
            } else {
                let [selected] = chain.as_slice() else {
                    return false;
                };
                selected
            };
            return selected_owner == self.owner
                && selected["kind"] == "forGroup"
                && selected["ownerStatementId"] == self.owner
                && selected["scopeId"] == self.selector["scopeId"]
                && control["scopeId"] == self.selector["scopeId"]
                && selected["iterationBindingId"] == self.selector["iterationBindingId"];
        }
        let ancestors: &[_] = self
            .ancestor
            .as_ref()
            .map_or(&[], |parent| parent.ids.as_slice());
        let lexical = self
            .address
            .as_ref()
            .and_then(|address| address.lexical.as_ref());
        let conditional = lexical.and_then(|owner| owner.conditional.as_ref());
        let exact = |row: &Value, id: &str| {
            row["kind"] == "forGroup"
                && row["ownerStatementId"] == id
                && row["scopeId"] == format!("for:{id}")
        };
        chain.len() == ancestors.len() + 1 + usize::from(conditional.is_some())
            && chain.iter().zip(ancestors).all(|(row, id)| exact(row, id))
            && exact(&chain[ancestors.len()], selected_owner)
            && lexical.map_or(true, |owner| control["scopeId"] == owner.scope)
            && conditional.map_or(true, |(id, branch)| {
                let row = &chain[ancestors.len() + 1];
                row["kind"] == "conditionalBranch"
                    && row["ownerStatementId"] == *id
                    && row["branch"] == *branch
                    && row["scopeId"] == format!("if:{id}:{branch}")
            })
    }

    pub(crate) fn observe_condition(
        &mut self,
        template_id: &str,
        runtime_element: &Value,
        expression: &TypedScalarExpression,
        trace: &Value,
    ) {
        let Some(condition) = &self.condition else {
            return;
        };
        if template_id != condition.element
            || runtime_element["parentGroupId"].as_str() != self.condition_runtime_owner.as_deref()
            || !runtime_element["id"]
                .as_str()
                .is_some_and(|id| id != template_id)
            || !self.valid
            || self.finished
            || self.invocation.is_none()
        {
            return;
        }
        if self.condition_observed.is_some() {
            self.invalidate();
            return;
        }
        let nodes = condition.selector.condition_nodes_required();
        let remaining = self.limits.bytes.saturating_sub(self.bytes);
        let fits = nodes <= self.remaining_nodes.saturating_sub(self.identity_nodes())
            && !self.truncated
            && remaining > 0
            && self.rows.len() < self.limits.rows;
        let value = match condition.selector.read_condition_trace(
            expression,
            trace,
            if fits { remaining } else { 0 },
        ) {
            OccurrenceValue::Value(value)
                if value["kind"].as_str() == Some(condition.kind.as_str()) =>
            {
                Observed::Value(value)
            }
            OccurrenceValue::Unreached => Observed::Unreached,
            OccurrenceValue::Failed => Observed::Failed,
            OccurrenceValue::Budget => Observed::Budget,
            _ => Observed::Unproven,
        };
        self.condition_observed = Some(Observed::Probe(
            Box::new(value),
            if fits { nodes } else { 0 },
        ));
    }

    pub(crate) fn generic_probe(
        &self,
        statement: &super::scalars::ValidatedScalarProgramStatement,
        state: &super::EvaluationState,
    ) -> Option<LocalProbe> {
        let address = self.address.as_ref().filter(|address| address.expression)?;
        let owner_binding = statement.iteration_owner_binding_id.as_deref()?;
        let root = statement.initializer.as_ref().ok()?;
        if !self
            .invocation
            .is_some_and(|(route, _)| route == Route::Generic)
            || self.selector["iterationBindingId"].as_str() != Some(owner_binding)
            || address.selector.binding_id != statement.binding_id
            || !address
                .matches_lexical_scope(statement.inspection_scope_id.as_deref()?, owner_binding)
            || !address.matches(statement.source_order, &statement.declared_type, root)
        {
            return None;
        }
        Some(self.new_probe(address, root, state))
    }

    pub(crate) fn ordered_probe(
        &self,
        version: &str,
        root: &TypedScalarExpression,
        state: &super::EvaluationState,
    ) -> Option<LocalProbe> {
        let address = self.address.as_ref().filter(|address| address.expression)?;
        if !self.ordered_const_proven
            || address.statement_id != version
            || !self
                .invocation
                .is_some_and(|(route, _)| route == Route::Ordered)
        {
            return None;
        }
        Some(self.new_probe(address, root, state))
    }

    pub(crate) fn set_ordered_probe(&mut self, probe: LocalProbe) {
        if self.ordered_probe.replace(probe).is_some() {
            self.invalidate();
        }
    }

    fn new_probe(
        &self,
        address: &LocalConstAddress,
        root: &TypedScalarExpression,
        state: &super::EvaluationState,
    ) -> LocalProbe {
        let bytes = self.limits.bytes.saturating_sub(self.bytes);
        let nodes = self.remaining_nodes.saturating_sub(self.identity_nodes());
        let reach_only = || match self.reach_identity.get() {
            Some(known) => InspectionFrame::for_loop_reach_only(root, Some(known), 0)
                .map_or(LocalProbe::Unproven, LocalProbe::Frame),
            None => LocalProbe::Budget,
        };
        if nodes == 0 || bytes == 0 || self.rows.len() == self.limits.rows || self.truncated {
            return reach_only();
        }
        let budget = OccurrenceBudget {
            nodes,
            bytes,
            exhausted: std::cell::Cell::new(false),
            attempted_nodes: std::cell::Cell::new(0),
            geometry_member: self
                .geometry_witness()
                .map(|witness| (witness.binder_id.as_str(), witness.geometry_kind)),
            choice_member: self.collection.as_ref().and_then(|(_, ty)| {
                if let ScalarType::Choice { .. } = ty {
                    Some((self.selector["iterationBindingId"].as_str()?, ty))
                } else {
                    None
                }
            }),
        };
        let direct_generated_index = self.ordered_document
            && self.ancestor.is_none()
            && self.collection.is_none()
            && address.lexical.is_none();
        match InspectionFrame::for_loop_occurrence(
            &address.selector,
            root,
            state,
            &budget,
            direct_generated_index,
        ) {
            Some(frame) => {
                self.reach_identity.set(Some(frame.loop_target_identity()));
                LocalProbe::Frame(frame)
            }
            None if budget.exhausted.get() && budget.attempted_nodes.get() > 0 => {
                InspectionFrame::for_loop_reach_only(
                    root,
                    self.reach_identity.get(),
                    budget.attempted_nodes.get(),
                )
                .map_or(LocalProbe::Unproven, LocalProbe::Frame)
            }
            None if budget.exhausted.get() => reach_only(),
            None => LocalProbe::Unproven,
        }
    }

    /// The phase selector is a proof over the one canonical immutable plan;
    /// neither an equal-valued binding nor a future commit can substitute.
    fn is_seed_invocation(&self) -> bool {
        self.carry_phase
            .as_ref()
            .is_some_and(|phase| phase.phase == ScalarCarryInspectionPhase::Seed)
            && self
                .invocation
                .is_some_and(|(route, count)| route == Route::Ordered && count != 1)
    }

    pub(crate) fn seed_collection_source(&self, owner: &str) -> Option<&str> {
        if owner != self.owner || !self.valid || !self.is_seed_invocation() {
            return None;
        }
        self.collection.as_ref().map(|(id, _)| id.as_str())
    }

    pub(crate) fn prove_carry_phase(
        &mut self,
        owner: &str,
        plan: Option<&super::scalars::ValidatedImmutableForGroupPlan>,
        entry_order: usize,
        exit_order: usize,
        seed_collection_proven: bool,
    ) {
        if owner != self.owner
            || !self
                .invocation
                .is_some_and(|(route, _)| route == Route::Ordered)
        {
            return;
        }
        let Some(phase) = self.carry_phase.as_ref() else {
            if plan.is_some_and(|plan| !plan.carries.is_empty())
                && self.module_instance.is_none()
                && self.ancestor.is_none()
            {
                self.invalidate();
            }
            return;
        };
        let Some(plan) = plan else {
            return self.invalidate();
        };
        let [carry] = plan.carries.as_slice() else {
            return self.invalidate();
        };
        let Some(address) = self.address.as_ref() else {
            return self.invalidate();
        };
        let valid = (self.collection.is_none()
            || self.is_seed_invocation() && seed_collection_proven)
            && plan.owner_statement_id == owner
            && plan.geometry_carries.is_empty()
            && plan.collection_carries.is_empty()
            && plan.geometry_collection_carries.is_empty()
            && carry.declared_type == ScalarType::Number
            && carry.binding_id == phase.binding_id
            && carry.next_binding_id == phase.next_binding_id
            && carry.next_source_order == phase.next_source_order
            && entry_order < phase.next_source_order
            && phase.next_source_order < exit_order
            && match phase.phase {
                ScalarCarryInspectionPhase::Seed => {
                    address.selector.binding_id == carry.binding_id
                        && address.statement_id == owner
                        && address.matches(entry_order, &carry.declared_type, &carry.initializer)
                }
                ScalarCarryInspectionPhase::Next => {
                    address.selector.binding_id == carry.next_binding_id
                        && address.statement_id == carry.next_binding_id
                        && address.matches(
                            carry.next_source_order,
                            &carry.declared_type,
                            &carry.next_expression,
                        )
                }
                ScalarCarryInspectionPhase::Local => {
                    // next is evaluated at the owning Exit, regardless of
                    // its authored position relative to direct locals.
                    entry_order < address.selector.source_order
                        && address.selector.source_order < exit_order
                }
            };
        if !valid {
            return self.invalidate();
        }
        self.carry_phase_proven = true;
    }

    pub(crate) fn wants_carry_observation(
        &self,
        owner: &str,
        binding: &str,
        phase: ScalarCarryInspectionPhase,
    ) -> bool {
        self.valid
            && self.carry_phase_proven
            && owner == self.owner
            && self
                .carry_phase
                .as_ref()
                .is_some_and(|address| address.phase == phase && address.binding_id == binding)
    }

    pub(crate) fn observe_carry_commit(&mut self, value: Option<ScalarEvaluation>) {
        if value.is_none() || self.observed_carry.is_some() {
            self.invalidate();
        } else {
            self.observed_carry = value;
        }
    }

    pub(super) fn carry_phase_owner(&self) -> Option<&str> {
        self.carry_phase.as_ref().map(|_| self.owner.as_str())
    }

    pub(crate) fn ordered_const_address(&self, owner: &str) -> Option<&LocalConstAddress> {
        (owner == self.owner
            && self.carry_phase.as_ref().map_or(true, |phase| {
                phase.phase == ScalarCarryInspectionPhase::Local
            })
            && self
                .invocation
                .is_some_and(|(route, _)| route == Route::Ordered))
        .then_some(self.address.as_ref())
        .flatten()
    }

    pub(crate) fn matches_ordered_const_root(&self, root: &TypedScalarExpression) -> bool {
        self.record_field
            .as_ref()
            .map_or(true, |witness| witness.matches_root(root))
    }

    pub(crate) fn record_field_binding(&self) -> Option<&str> {
        self.record_field
            .as_ref()
            .map(|witness| witness.binding_id.as_str())
    }

    pub(crate) fn set_ordered_const_proof(&mut self, proven: bool) {
        self.ordered_const_proven = proven;
    }

    pub(super) fn generic_retire(
        &mut self,
        ordinal: usize,
        binder: f64,
        actual_member: Option<&ScalarEvaluation>,
        actual_geometry: Option<&super::types::GeometryInputTarget>,
        read: impl FnOnce(&LocalConstAddress, usize) -> Observed,
    ) {
        if self.geometry_witness().is_some_and(|witness| {
            binder != ordinal as f64 || !witness.matches_active(actual_geometry)
        }) {
            return self.invalidate();
        }
        let (member, remaining) = match self.member_for(actual_member) {
            Ok(value) => value,
            Err(failure) => {
                self.condition_observed = None;
                return self.retire(ordinal, binder, Route::Generic, failure, None);
            }
        };
        let outcome = if self.condition.is_some() {
            self.condition_observed
                .take()
                .unwrap_or(Observed::Unreached)
        } else if let Some(address) = &self.address {
            read(address, remaining)
        } else {
            Observed::Value(
                member
                    .clone()
                    .unwrap_or_else(|| json!({"kind":"number", "value":binder})),
            )
        };
        self.retire(ordinal, binder, Route::Generic, outcome, member);
    }

    pub(crate) fn ordered_exit<'a, Statement>(
        &mut self,
        owner: &str,
        context: &ForGroupIterationContext<'_, Statement>,
        actual: Option<super::scalars::LoopRead<&ScalarEvaluation>>,
        projected_field: Option<&ScalarEvaluation>,
        actual_geometry: Option<&super::types::GeometryInputTarget>,
        read_local: impl FnOnce(&str) -> Option<&'a ScalarEvaluation>,
    ) {
        if self
            .ancestor
            .as_ref()
            .is_some_and(|outer| outer.ids.iter().any(|id| id == owner))
        {
            let binder = context.iteration_value;
            if context.loop_scope_id != format!("for:{owner}")
                || context.iteration_binding_id != format!("binding:iteration:{owner}")
                || !matches!(actual, Some(super::scalars::LoopRead::Iteration(value)) if value == binder)
            {
                return self.invalidate();
            }
            return self.retire_outer(owner, context.iteration_index, binder, Route::Ordered);
        }
        if owner != self.owner
            || !self
                .invocation
                .is_some_and(|(route, _)| route == Route::Ordered)
        {
            return;
        }
        if self.is_seed_invocation() {
            return; // Structural invocation completion, not a body occurrence commit.
        }
        let binder = context.iteration_value;
        if self.selector["scopeId"].as_str() != Some(context.loop_scope_id)
            || self.selector["iterationBindingId"].as_str() != Some(context.iteration_binding_id)
        {
            return self.invalidate();
        }
        if self
            .geometry_witness()
            .is_some_and(|witness| !witness.matches_active(actual_geometry))
        {
            return self.invalidate();
        }
        let actual_member = match actual {
            Some(super::scalars::LoopRead::Iteration(number))
                if self.geometry_witness().is_some()
                    && number == binder
                    && binder == context.iteration_index as f64 =>
            {
                None
            }
            Some(super::scalars::LoopRead::Iteration(number))
                if self.record_field.is_some() && number == binder && projected_field.is_some() =>
            {
                projected_field
            }
            Some(super::scalars::LoopRead::Iteration(number))
                if self.collection.is_none() && number == binder =>
            {
                None
            }
            Some(super::scalars::LoopRead::TypedIteration(value))
                if self.collection.is_some()
                    && self.record_field.is_none()
                    && self.geometry_witness().is_none() =>
            {
                Some(value)
            }
            _ => return self.invalidate(),
        };
        let (member, remaining) = match self.member_for(actual_member) {
            Ok(value) => value,
            Err(failure) => {
                let _ = self.ordered_probe.take();
                self.condition_observed = None;
                return self.retire(
                    context.iteration_index,
                    binder,
                    Route::Ordered,
                    failure,
                    None,
                );
            }
        };
        let outcome = if let Some(phase) = &self.carry_phase {
            if !self.carry_phase_proven || context.iteration_index != 0 {
                return self.invalidate();
            }
            let Some(address) = self.address.as_ref() else {
                return self.invalidate();
            };
            if phase.phase == ScalarCarryInspectionPhase::Local {
                if !self.ordered_const_proven {
                    return self.invalidate();
                }
                address.observe(read_local(&address.selector.binding_id), remaining)
            } else {
                address.observe(self.observed_carry.take().as_ref(), remaining)
            }
        } else if self.condition.is_some() {
            self.condition_observed
                .take()
                .unwrap_or(Observed::Unreached)
        } else if let Some(address) = &self.address {
            if !self.ordered_const_proven {
                return self.invalidate();
            }
            let published = read_local(&address.selector.binding_id);
            if address.expression {
                let probe = self.ordered_probe.take();
                let (frame, failure) = probe.as_ref().map_or((None, None), LocalProbe::parts);
                address.observe_partial(published, frame, failure)
            } else {
                address.observe(published, remaining)
            }
        } else {
            Observed::Value(
                member
                    .clone()
                    .unwrap_or_else(|| json!({"kind":"number", "value":binder})),
            )
        };
        self.retire(
            context.iteration_index,
            binder,
            Route::Ordered,
            outcome,
            member,
        );
    }

    fn identity_nodes(&self) -> usize {
        1 + usize::from(self.collection.is_some())
            + self
                .ancestor
                .as_ref()
                .map_or(0, |ancestor| ancestor.ids.len() + 1)
    }

    fn invalidate(&mut self) {
        self.valid = false;
    }

    fn retire(
        &mut self,
        ordinal: usize,
        binder: f64,
        route: Route,
        outcome: Observed,
        member: Option<Value>,
    ) {
        if !self.valid
            || self.finished
            || !binder.is_finite()
            || !self.invocation.is_some_and(|(expected, count)| {
                route == expected
                    && ordinal
                        == self
                            .ancestor
                            .as_ref()
                            .map_or(self.seen, |parent| parent.child_seen)
                    && ordinal < count
            })
        {
            self.valid = false;
            return;
        }
        let flat_ordinal = self.seen;
        let path = if let Some(parent) = &mut self.ancestor {
            let Some(path) = &parent.child_path else {
                return self.invalidate();
            };
            parent.child_seen += 1;
            !path.is_empty()
        } else {
            false
        };
        self.seen += 1;
        let (outcome, observed_nodes) = match outcome {
            Observed::Probe(outcome, nodes) if nodes <= self.remaining_nodes => {
                self.remaining_nodes -= nodes;
                (*outcome, nodes)
            }
            Observed::Probe(_, _) => return self.invalidate(),
            Observed::FailedAtBudget(outcome) => {
                self.remaining_nodes = 0;
                (*outcome, 0)
            }
            value => (value, 0),
        };
        let value = match outcome {
            Observed::Value(value) => value,
            Observed::Unreached => {
                self.unreached = true;
                return;
            }
            Observed::Failed => {
                self.failed = true;
                return;
            }
            Observed::Budget => {
                self.truncated = true;
                return;
            }
            Observed::Unproven | Observed::Probe(_, _) | Observed::FailedAtBudget(_) => {
                return self.invalidate()
            }
        };
        let additional_nodes = self.identity_nodes() + usize::from(observed_nodes == 0);
        if self.truncated
            || self.rows.len() == self.limits.rows
            || additional_nodes > self.remaining_nodes
        {
            self.truncated = true;
            return;
        }
        let (route, terminal) = match route {
            Route::Generic => ("generic", "retired"),
            Route::Ordered => ("ordered", "committed"),
        };
        let mut row = json!({
            "ordinal": flat_ordinal, "binder": binder, "nodes": observed_nodes + additional_nodes, "route": route, "terminal": terminal,
            "value": null
        });
        row["value"] = value;
        if path {
            let path = self
                .ancestor
                .as_ref()
                .and_then(|parent| parent.child_path.as_ref())
                .expect("selected frame path");
            let complete = path
                .iter()
                .copied()
                .chain(std::iter::once(Step { ordinal, binder }))
                .collect::<Vec<_>>();
            row["path"] = json!(complete);
        }
        if let Some(member) = member {
            if binder != ordinal as f64 {
                return self.invalidate();
            }
            row["member"] = member;
        }
        let separator = usize::from(!self.rows.is_empty());
        let padding = row_numerical_padding(&row);
        let Some(row_bytes) = bounded_json_bytes(
            &row,
            self.limits
                .bytes
                .saturating_sub(self.bytes + separator + padding),
        ) else {
            self.truncated = true;
            return;
        };
        self.bytes += row_bytes + separator + padding;
        self.remaining_nodes -= additional_nodes;
        self.rows.push(row);
    }

    pub(super) fn finish(&mut self, observation: Observation, completed: bool) {
        if matches!(observation, Observation::Selected) {
            self.condition_runtime_owner = None;
            self.condition_observed = None;
        }
        if let Some(outer) = &mut self.ancestor {
            match observation {
                Observation::None => {}
                Observation::Parent => {
                    let Some(frame) = outer.stack.pop() else {
                        return self.invalidate();
                    };
                    if !self.valid
                        || !completed
                        || frame.receipt.is_some()
                        || frame.next != frame.count
                    {
                        return self.invalidate();
                    }
                    if let Some(parent) = outer.stack.last_mut() {
                        parent.receipt = frame.path.last().copied();
                        if parent.receipt.is_none() {
                            self.invalidate();
                        }
                    } else {
                        self.finished = true;
                    }
                }
                Observation::Selected => {
                    let path = outer.child_path.take();
                    if self.valid
                        && completed
                        && self
                            .invocation
                            .take()
                            .is_some_and(|(_, count)| count == outer.child_seen)
                    {
                        if let Some(parent) = outer.stack.last_mut() {
                            parent.receipt = path.and_then(|path| path.last().copied());
                            if parent.receipt.is_some() {
                                return;
                            }
                        }
                    }
                    self.invalidate();
                }
            }
        } else if observation == Observation::Selected {
            if self.is_seed_invocation() {
                self.finished = self.valid
                    && completed
                    && self.carry_phase_proven
                    && self.observed_carry.is_some();
                self.valid &= self.finished;
                return;
            }
            self.finished = self.valid
                && completed
                && self.invocation.is_some_and(|(_, count)| count == self.seen);
            self.valid &= self.finished;
        }
    }

    pub(super) fn begin_generated_frame(
        &mut self,
        owner: &str,
        route: Route,
        binding: &str,
        ordinal: usize,
        binder: f64,
        errors: usize,
    ) {
        let budget = self.valid
            && !self.truncated
            && !self.finished
            && self.remaining_nodes > 0
            && self.rows.len() < self.limits.rows
            && self
                .invocation
                .is_some_and(|(actual, count)| actual == route && ordinal < count)
            && ordinal == self.seen;
        if let Some(request) = &mut self.generated_legacy {
            request.begin_frame((owner, route), binding, ordinal, binder, errors, budget);
        }
    }

    pub(super) fn retire_generated_frame(&mut self, owner: &str, route: Route, errors: usize) {
        if let Some(request) = &mut self.generated_legacy {
            request.retire(
                owner,
                route,
                self.valid.then(|| self.rows.last()).flatten(),
                errors,
            );
        }
    }

    pub(super) fn generated_legacy_result(&self, state: &super::EvaluationState) -> Option<Value> {
        if !self.valid || !self.finished {
            return None;
        }
        self.generated_legacy
            .as_ref()?
            .result(state, self.truncated)
    }

    pub(super) fn result(self) -> Option<Value> {
        if self.is_seed_invocation() {
            if !self.valid || !self.finished || self.generated_legacy.is_some() {
                return None;
            }
            let (_, count) = self.invocation?;
            let mut result = json!({
                "selector": self.selector, "status": "complete", "unreached": false,
                "failed": false, "nodeCount": 0, "rows": []
            });
            match self.observed_carry? {
                ScalarEvaluation::Error { .. } => result["failed"] = json!(true),
                ScalarEvaluation::Ok {
                    r#type: ScalarType::Number,
                    value: ScalarValue::Number(value),
                } if value.is_finite() && self.limits.rows >= 1 && self.limits.nodes >= 1 => {
                    result["nodeCount"] = json!(1);
                    result["seedInvocation"] = json!({
                        "terminal": "completed", "iterationCount": count,
                        "value": { "kind": "number", "value": value }
                    });
                    let value_bytes = bounded_json_bytes(&json!(value), 32)?;
                    bounded_json_bytes(&result, self.limits.bytes.checked_sub(32 - value_bytes)?)?;
                }
                _ => return None,
            }
            return Some(result);
        }
        (self.valid && self.finished && self.generated_legacy.is_none()).then(|| json!({
            "selector": self.selector, "status": if self.truncated { "truncated" } else { "complete" },
            "unreached": self.unreached, "failed": self.failed, "nodeCount": self.limits.nodes-self.remaining_nodes, "rows": self.rows
        }))
    }
}

/// Owns the two checked child collectors for one actual ordered parent.
const ORDERED_ROOT_RANGE_LIMIT: usize = 1_000;

pub(super) struct SiblingModuleLoopInspection {
    outer_id: String,
    captures: [Option<LocalLoopInspection>; 2],
    remaining: InspectionLimits,
    next_outer: usize,
    next_site: usize,
    active: Option<(usize, InspectionLimits, usize)>,
    counts: [usize; 4],
    per_outer: Vec<[usize; 4]>,
    valid: bool,
    started: bool,
    truncated: bool,
    first_truncated: Option<(usize, usize)>,
}

impl SiblingModuleLoopInspection {
    pub(super) fn is_outer(&self, id: &str) -> bool {
        self.outer_id == id
    }

    pub(super) fn begin_outer(&mut self, template: &Value, instance: &Value, count: usize) {
        if !self.valid
            || self.started
            || count > ORDERED_ROOT_RANGE_LIMIT
            || !self.captures.iter_mut().all(|capture| {
                capture.as_mut().is_some_and(|capture| {
                    capture.begin(
                        template,
                        instance,
                        (&[], &[]),
                        Route::Ordered,
                        count,
                        (false, false),
                    ) == Observation::Parent
                })
            })
        {
            self.valid = false;
        }
        self.started = true;
    }

    pub(super) fn begin_child(
        &mut self,
        template_id: &str,
        path: &[super::types::ForGroupGeneratedOccurrenceStep],
    ) -> Option<LocalLoopInspection> {
        let index = self.captures.iter().position(|capture| {
            capture.as_ref().is_some_and(|capture| {
                capture.selector["ownerElementId"].as_str() == Some(template_id)
            })
        })?;
        if !self.valid
            || !self.started
            || self.active.is_some()
            || index != self.next_site
            || !matches!(path, [step] if step.template_for_group_id == self.outer_id && step.iteration_index == self.next_outer)
        {
            self.valid = false;
            return None;
        }
        let mut capture = self.captures[index].take()?;
        let before = InspectionLimits {
            rows: capture.rows.len(),
            nodes: capture.limits.nodes.checked_sub(capture.remaining_nodes)?,
            bytes: capture.bytes,
        };
        self.active = Some((index, before, capture.seen));
        capture.limits = InspectionLimits {
            rows: before.rows
                + if self.truncated {
                    0
                } else {
                    self.remaining.rows
                },
            nodes: before.nodes + self.remaining.nodes,
            bytes: before.bytes + self.remaining.bytes,
        };
        capture.remaining_nodes = self.remaining.nodes;
        Some(capture)
    }

    pub(super) fn finish_child(&mut self, capture: LocalLoopInspection) {
        let Some((index, before, before_attempted)) = self.active.take() else {
            self.valid = false;
            return;
        };
        let spent = capture
            .rows
            .len()
            .checked_sub(before.rows)
            .zip(
                capture
                    .limits
                    .nodes
                    .checked_sub(capture.remaining_nodes)
                    .and_then(|n| n.checked_sub(before.nodes)),
            )
            .zip(capture.bytes.checked_sub(before.bytes));
        let Some(((rows, nodes), bytes)) = spent else {
            self.valid = false;
            return;
        };
        if !self.valid
            || !capture.valid
            || capture.invocation.is_some()
            || !capture
                .ancestor
                .as_ref()
                .and_then(|outer| outer.stack.last())
                .and_then(|parent| parent.receipt)
                .is_some_and(|step| step.ordinal == self.next_outer)
            || rows > self.remaining.rows
            || nodes > self.remaining.nodes
            || bytes > self.remaining.bytes
        {
            self.valid = false;
            return;
        }
        let Some(attempted) = capture
            .seen
            .checked_sub(before_attempted)
            .filter(|value| (1..=ORDERED_ROOT_RANGE_LIMIT).contains(value) && rows <= *value)
        else {
            self.valid = false;
            return;
        };
        self.counts[2 * index] = attempted;
        self.counts[2 * index + 1] = rows;
        self.remaining.rows -= rows;
        self.remaining.nodes -= nodes;
        self.remaining.bytes -= bytes;
        self.truncated |= capture.truncated;
        if capture.truncated && self.first_truncated.is_none() {
            self.first_truncated = Some((self.next_outer, index));
        }
        self.captures[index] = Some(capture);
        self.next_site += 1;
    }

    pub(super) fn outer_exit<Statement>(
        &mut self,
        context: &ForGroupIterationContext<'_, Statement>,
        actual: Option<super::scalars::LoopRead<&ScalarEvaluation>>,
    ) {
        if !self.valid
            || !self.started
            || self.active.is_some()
            || self.next_site != self.captures.len()
            || self.next_outer != context.iteration_index
        {
            self.valid = false;
            return;
        }
        for capture in &mut self.captures {
            let Some(capture) = capture else {
                self.valid = false;
                return;
            };
            let actual = actual.as_ref().and_then(|read| match read {
                super::scalars::LoopRead::Iteration(value) => {
                    Some(super::scalars::LoopRead::Iteration(*value))
                }
                _ => None,
            });
            capture.ordered_exit(&self.outer_id, context, actual, None, None, |_| None);
            if !capture.valid {
                self.valid = false;
                return;
            }
        }
        self.per_outer.push(std::mem::take(&mut self.counts));
        self.next_outer += 1;
        self.next_site = 0;
    }

    pub(super) fn finish_outer(&mut self, completed: bool) {
        if !self.valid || !self.started || self.active.is_some() || self.next_site != 0 {
            self.valid = false;
            return;
        }
        for capture in &mut self.captures {
            let Some(capture) = capture else {
                self.valid = false;
                return;
            };
            capture.finish(Observation::Parent, completed);
            if !capture.finished {
                self.valid = false;
                return;
            }
        }
    }
}

/// A single observation over multiple direct Module invocations in the
/// evaluator's actual order. Child decoders and terminal checks stay shared
/// with ordinary loop inspection, but have no independent budget.
pub(super) struct ModuleLoopInspectionBatch {
    selector: Value,
    shells: Vec<usize>,
    remaining: InspectionLimits,
    results: Vec<Value>,
    sibling_completion: Option<Value>,
    direct_terminal: Option<Value>,
    grouped: bool,
    active: bool,
    valid: bool,
    truncated: bool,
    failed: bool,
    unreached: bool,
}

impl ModuleLoopInspectionBatch {
    pub(super) fn parse(request: &Value, ordered: bool) -> Option<Self> {
        use std::collections::HashSet;
        let packet = request.as_object()?;
        if !ordered || packet.len() != 2 || packet.get("mode")?.as_str()? != "moduleLoopBatch" {
            return None;
        }
        let selector = packet.get("selector")?;
        let fields = selector.as_object()?;
        let instances = fields.get("instances")?.as_array()?;
        if fields.len() != 2
            || fields.get("kind")?.as_str()? != "module-instances"
            || !(1..=256).contains(&instances.len())
        {
            return None;
        }
        bounded_json_bytes(selector, MAX_BYTES)?;
        let mut remaining = InspectionLimits::REQUEST_MAX;
        remaining.bytes = remaining.bytes.checked_sub(bounded_json_bytes(
            &json!({"selector":selector,"status":"truncated","unreached":false,"failed":false,"nodeCount":MAX_NODES,"results":[]}),
            MAX_BYTES,
        )?)?.checked_sub(instances.len() - 1)?;
        let mut shells = Vec::with_capacity(instances.len());
        let mut observed_ids = std::array::from_fn::<_, 7, _>(|_| HashSet::new());
        let mut prior = None;
        let mut generated_outer = None;
        let mut generated_count = 0;
        let first = instances.first()?.get("selected")?;
        for entry in instances {
            let parsed =
                LocalLoopInspection::parse_selector(entry, true, InspectionLimits::REQUEST_MAX)?;
            parsed.module_instance.as_ref()?;
            if parsed.ancestor.is_some() {
                let outer = entry.pointer("/ancestor/ownerId")?.as_str()?;
                if generated_outer.is_some_and(|id| id != outer)
                    || generated_count >= 2
                    || parsed.generated_module_outer().is_none()
                {
                    return None;
                }
                generated_outer = Some(outer);
                generated_count += 1;
            }
            let selected = entry.get("selected")?;
            if selected.get("kind")? != first.get("kind")? {
                return None;
            }
            let binder_only = selected["kind"] == "binder";
            if !binder_only {
                for field in ["valueType", "rootSpan", "targetSpan", "targetPath"] {
                    if selected.get(field)? != first.get(field)? {
                        return None;
                    }
                }
            }
            let source_order = selected["sourceOrder"].as_u64()?;
            if prior.is_some_and(|old| old >= source_order) {
                return None;
            }
            prior = Some(source_order);
            for (set, id) in observed_ids.iter_mut().zip([
                &entry["ownerStatementId"],
                &entry["ownerElementId"],
                &entry["scopeId"],
                &entry["moduleInstanceId"],
                &entry["iterationBindingId"],
                &selected["statementId"],
                &selected["bindingId"],
            ]) {
                if binder_only && id.is_null() {
                    continue;
                }
                if !set.insert(id.as_str()?) {
                    return None;
                }
            }
            remaining.bytes = remaining.bytes.checked_sub(parsed.bytes)?;
            shells.push(parsed.bytes);
        }
        if generated_count == 2
            && (instances.len() != 3
                || instances[1].get("ancestor").is_none()
                || (first["kind"] != "binder" && first["valueType"] != "number"))
        {
            return None;
        }
        if generated_count == 2 {
            let proof_envelope = json!({
                "siblingGroup": {"outerId":generated_outer?, "outerCount":9_007_199_254_740_991u64,
                    "firstTruncated":{"outerOrdinal":9_007_199_254_740_991u64, "site":1},
                    "terminals":(0..3).map(|_| json!({"attempted":9_007_199_254_740_991u64,"retained":MAX_ROWS})).collect::<Vec<_>>(),
                    "perOuter":[],
                }
            });
            // Replace the standalone braces with the in-envelope comma.
            let proof_debit = bounded_json_bytes(&proof_envelope, MAX_BYTES)?.checked_sub(1)?;
            let per_outer = bounded_json_bytes(&json!(([ORDERED_ROOT_RANGE_LIMIT; 4])), MAX_BYTES)?;
            let per_outer_debit = per_outer
                .checked_mul(ORDERED_ROOT_RANGE_LIMIT)?
                .checked_add(ORDERED_ROOT_RANGE_LIMIT - 1)?;
            remaining.bytes = remaining
                .bytes
                .checked_sub(proof_debit.checked_add(per_outer_debit)?)?;
        }
        Some(Self {
            selector: selector.clone(),
            shells,
            remaining,
            results: Vec::new(),
            sibling_completion: None,
            direct_terminal: None,
            grouped: generated_count == 2,
            active: false,
            valid: true,
            truncated: false,
            failed: false,
            unreached: false,
        })
    }

    pub(super) fn members(&self) -> impl Iterator<Item = &Value> {
        self.selector["instances"].as_array().into_iter().flatten()
    }

    fn entry_anchor(entry: &Value) -> Option<&str> {
        entry
            .pointer("/ancestor/ownerId")
            .and_then(Value::as_str)
            .or_else(|| entry["ownerElementId"].as_str())
    }

    pub(super) fn begin_siblings(&mut self, loop_id: &str) -> Option<SiblingModuleLoopInspection> {
        let index = self.results.len();
        let first = self.selector["instances"].get(index)?;
        let second = self.selector["instances"].get(index + 1)?;
        if !self.valid
            || self.active
            || ![first, second].iter().all(|entry| {
                entry.pointer("/ancestor/ownerId").and_then(Value::as_str) == Some(loop_id)
            })
        {
            return None;
        }
        let make = |entry, index: usize| {
            LocalLoopInspection::parse_selector(
                entry,
                true,
                InspectionLimits {
                    rows: if self.truncated {
                        0
                    } else {
                        self.remaining.rows
                    },
                    nodes: self.remaining.nodes,
                    bytes: self.remaining.bytes + self.shells[index],
                },
            )
        };
        let (Some(a), Some(b)) = (make(first, index), make(second, index + 1)) else {
            self.valid = false;
            return None;
        };
        self.active = true;
        Some(SiblingModuleLoopInspection {
            outer_id: loop_id.into(),
            captures: [Some(a), Some(b)],
            remaining: self.remaining,
            next_outer: 0,
            next_site: 0,
            active: None,
            counts: [0; 4],
            per_outer: Vec::new(),
            valid: true,
            started: false,
            truncated: self.truncated,
            first_truncated: None,
        })
    }

    pub(super) fn retire_siblings(&mut self, group: SiblingModuleLoopInspection) {
        if !self.valid || !self.active || !group.valid || group.active.is_some() {
            self.valid = false;
            return;
        }
        self.active = false;
        let mut terminals = Vec::with_capacity(2);
        for capture in group.captures {
            let Some(capture) = capture else {
                self.valid = false;
                return;
            };
            terminals.push(json!({"attempted":capture.seen,"retained":capture.rows.len()}));
            let Some(result) = capture.result() else {
                self.valid = false;
                return;
            };
            self.failed |= result["failed"] == true;
            self.unreached |= result["unreached"] == true;
            self.results.push(result);
        }
        self.truncated = group.truncated;
        self.remaining = group.remaining;
        self.sibling_completion = Some(json!({
            "outerId":group.outer_id,"outerCount":group.next_outer,
            "firstTruncated":group.first_truncated.map(|(outer, site)| json!({"outerOrdinal":outer,"site":site})),
            "terminals": terminals,
            "perOuter": group.per_outer,
        }));
    }

    pub(super) fn begin(&mut self, loop_id: &str) -> Option<LocalLoopInspection> {
        let index = self.results.len();
        if !self.valid || self.active {
            self.valid = false;
            return None;
        }
        let entry = &self.selector["instances"][index];
        if Self::entry_anchor(entry) != Some(loop_id) {
            if self
                .members()
                .any(|member| Self::entry_anchor(member) == Some(loop_id))
            {
                self.valid = false;
            }
            return None;
        }
        let capture = LocalLoopInspection::parse_selector(
            entry,
            true,
            InspectionLimits {
                rows: if self.truncated {
                    0
                } else {
                    self.remaining.rows
                },
                nodes: self.remaining.nodes,
                bytes: self.remaining.bytes + self.shells[index],
            },
        );
        self.active = capture.is_some();
        self.valid &= self.active;
        capture
    }

    pub(super) fn retire(&mut self, capture: LocalLoopInspection) {
        let index = self.results.len();
        let rows = capture.rows.len();
        let attempted = capture.seen;
        let nodes = capture.limits.nodes - capture.remaining_nodes;
        let bytes = capture.bytes.saturating_sub(self.shells[index]);
        if !self.active || capture.selector != self.selector["instances"][index] {
            self.valid = false;
            return;
        }
        self.active = false;
        let Some(result) = capture.result() else {
            self.valid = false;
            return;
        };
        if rows > self.remaining.rows
            || nodes > self.remaining.nodes
            || bytes > self.remaining.bytes
        {
            self.valid = false;
            return;
        }
        self.remaining.rows -= rows;
        self.remaining.nodes -= nodes;
        self.remaining.bytes -= bytes;
        self.truncated |= result["status"] == "truncated";
        self.failed |= result["failed"] == true;
        self.unreached |= result["unreached"] == true;
        if self.grouped {
            self.direct_terminal = Some(json!({"attempted":attempted,"retained":rows}));
        }
        self.results.push(result);
    }

    pub(super) fn result(self) -> Option<Value> {
        if !self.valid || self.active || self.results.len() != self.shells.len() {
            return None;
        }
        let mut result = json!({
            "selector": self.selector, "status": if self.truncated { "truncated" } else { "complete" },
            "unreached": self.unreached, "failed": self.failed,
            "nodeCount": MAX_NODES - self.remaining.nodes, "results": self.results
        });
        if self.grouped {
            let mut completion = self.sibling_completion?;
            completion["terminals"]
                .as_array_mut()?
                .insert(0, self.direct_terminal?);
            result["siblingGroup"] = completion;
        }
        Some(result)
    }
}
