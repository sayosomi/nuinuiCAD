//! Request-local proof for a single authored numeric root range.
//! Only the actual expansion/ordered Exit can supply a row.
use super::scalars::{
    inspection::{InspectionFrame, InspectionSelector, OccurrenceBudget, OccurrenceValue},
    ForGroupIterationContext, ScalarEvaluation, ScalarType, ScalarValue, TypedScalarExpression,
};
use serde_json::{json, Value};
use std::io::{self, Write};

const MAX_BYTES: usize = 1_048_576;
const MAX_ROWS: usize = 1_000;
const MAX_NODES: usize = 20_000;

fn bounded_json_bytes(value: &Value, max: usize) -> Option<usize> {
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

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Route {
    Generic,
    Ordered,
}

pub(crate) struct LocalConstAddress {
    pub(crate) selector: InspectionSelector,
    pub(crate) statement_id: String,
    expected: ScalarType,
    pub(crate) expression: bool,
}

impl LocalConstAddress {
    fn parse(selection: &Value, ordered: bool) -> Option<Self> {
        let m = selection.as_object()?;
        let statement = m.get("statementId")?.as_str()?;
        let binding = m.get("bindingId")?.as_str()?;
        let expression = m.get("kind")?.as_str()? == "const-expression";
        let path = m.get("targetPath")?.as_array()?;
        if m.len() != 8
            || path.len() >= MAX_NODES
            || statement.is_empty()
            || statement.len() > MAX_BYTES
            || binding.strip_prefix("binding:") != Some(statement)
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
        Some(Self {
            selector: InspectionSelector::parse(&projected)?,
            statement_id: statement.into(),
            expected,
            expression,
        })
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

pub(crate) struct LocalLoopInspection {
    selector: Value,
    owner: String,
    ordered_document: bool,
    collection: Option<(String, ScalarType)>,
    address: Option<LocalConstAddress>,
    ordered_const_proven: bool,
    ordered_probe: Option<LocalProbe>,
    remaining_nodes: usize,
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
        let fields = selector.as_object()?;
        let owner = fields.get("ownerStatementId")?.as_str()?;
        if owner.is_empty()
            || owner.len() > MAX_BYTES
            || fields.len() != 6 + usize::from(fields.contains_key("collection"))
            || fields.get("ownerElementId")?.as_str()? != owner
            || fields.get("scopeId")?.as_str()? != format!("for:{owner}")
            || fields.get("iterationBindingId")?.as_str()? != format!("binding:iteration:{owner}")
            || fields.get("requiresExecutionOrdering")?.as_bool()? != ordered_document
        {
            return None;
        }
        let collection = if let Some(value) = fields.get("collection") {
            let value = value.as_object()?;
            let id = value.get("valueId")?.as_str()?;
            if value.len() != 2 || id.is_empty() || id.len() > MAX_BYTES {
                return None;
            }
            let ty = match value.get("valueType")?.as_str()? {
                "number" => ScalarType::Number,
                "boolean" => ScalarType::Boolean,
                "string" => ScalarType::String,
                _ => return None,
            };
            Some((id.into(), ty))
        } else {
            None
        };
        let selection = fields.get("selected")?;
        let address = match selection.get("kind")?.as_str()? {
            "binder" if selection.as_object()?.len() == 1 => None,
            "const-name" | "const-expression" => {
                Some(LocalConstAddress::parse(selection, ordered_document)?)
            }
            _ => return None,
        };
        let bytes = serde_json::to_vec(&json!({
            "selector": selector, "status": "truncated", "unreached": false, "failed": false, "rows": []
        })).ok()?.len();
        (bytes <= MAX_BYTES).then(|| Self {
            selector: selector.clone(),
            owner: owner.to_owned(),
            ordered_document,
            collection,
            address,
            ordered_const_proven: false,
            ordered_probe: None,
            remaining_nodes: MAX_NODES,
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

    pub(super) fn begin(
        &mut self,
        template: &Value,
        instance: &Value,
        ancestor_count: usize,
        route: Route,
        count: usize,
        scalar_overrides: bool,
    ) -> bool {
        if template.get("id").and_then(Value::as_str) != Some(self.owner.as_str()) {
            return false;
        }
        if ancestor_count != 0
            || instance.get("id").and_then(Value::as_str) != Some(self.owner.as_str())
            || template
                .get("parentGroupId")
                .is_some_and(|value| !value.is_null())
            || !self.source_matches(template, count, scalar_overrides)
            || route == Route::Ordered && !self.ordered_document
            || self.invocation.is_some()
        {
            self.valid = false;
            return false;
        }
        self.invocation = Some((route, count));
        self.valid
    }

    fn source_matches(&self, element: &Value, count: usize, scalar_overrides: bool) -> bool {
        if let Some((value_id, kind)) = &self.collection {
            let kind = match kind {
                ScalarType::Number => "number",
                ScalarType::Boolean => "boolean",
                ScalarType::String => "string",
                _ => return false,
            };
            element
                .get("iterationSource")
                .and_then(Value::as_str)
                .is_some()
                && element["iterationSourceValueId"].as_str() == Some(value_id)
                && element
                    .pointer("/iterationElementType/kind")
                    .and_then(Value::as_str)
                    == Some(kind)
                && element
                    .pointer("/iterationElementValueType/kind")
                    .and_then(Value::as_str)
                    == Some(kind)
                && (scalar_overrides || count == 0)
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
        let remaining = MAX_BYTES.saturating_sub(self.bytes);
        let Some((_, ty)) = &self.collection else {
            return Ok((None, remaining));
        };
        let member_budget = if self.address.is_none() {
            remaining / 2
        } else {
            remaining
        };
        match observed_primitive(ty, actual, member_budget) {
            Observed::Value(value) => {
                let size = bounded_json_bytes(&value, member_budget).ok_or(Observed::Budget)?;
                Ok((Some(value), remaining - size))
            }
            Observed::Unreached => Err(Observed::Unproven),
            other => Err(other),
        }
    }

    pub(crate) fn generic_probe(
        &self,
        binding: &str,
        owner_binding: &str,
        order: usize,
        declared: &ScalarType,
        root: &TypedScalarExpression,
        state: &super::EvaluationState,
    ) -> Option<LocalProbe> {
        let address = self.address.as_ref().filter(|address| address.expression)?;
        if !self
            .invocation
            .is_some_and(|(route, _)| route == Route::Generic)
            || self.selector["iterationBindingId"].as_str() != Some(owner_binding)
            || address.selector.binding_id != binding
            || !address.matches(order, declared, root)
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
        let bytes = MAX_BYTES.saturating_sub(self.bytes);
        if self.remaining_nodes == 0 || bytes == 0 || self.rows.len() == MAX_ROWS || self.truncated
        {
            return LocalProbe::Budget;
        }
        let budget = OccurrenceBudget {
            nodes: self.remaining_nodes,
            bytes,
            exhausted: std::cell::Cell::new(false),
        };
        match InspectionFrame::for_loop_occurrence(&address.selector, root, state, &budget) {
            Some(frame) => LocalProbe::Frame(frame),
            None if budget.exhausted.get() => LocalProbe::Budget,
            None => LocalProbe::Unproven,
        }
    }

    pub(crate) fn ordered_const_address(&self, owner: &str) -> Option<&LocalConstAddress> {
        (owner == self.owner
            && self
                .invocation
                .is_some_and(|(route, _)| route == Route::Ordered))
        .then_some(self.address.as_ref())
        .flatten()
    }

    pub(crate) fn set_ordered_const_proof(&mut self, proven: bool) {
        self.ordered_const_proven = proven;
    }

    pub(super) fn generic_retire(
        &mut self,
        ordinal: usize,
        binder: f64,
        actual_member: Option<&ScalarEvaluation>,
        read: impl FnOnce(&LocalConstAddress, usize) -> Observed,
    ) {
        let (member, remaining) = match self.member_for(actual_member) {
            Ok(value) => value,
            Err(failure) => return self.retire(ordinal, binder, Route::Generic, failure, None),
        };
        let outcome = if let Some(address) = &self.address {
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
        read_local: impl FnOnce(&str) -> Option<&'a ScalarEvaluation>,
    ) {
        if owner != self.owner
            || !self
                .invocation
                .is_some_and(|(route, _)| route == Route::Ordered)
        {
            return;
        }
        let binder = context.iteration_value;
        if self.selector["scopeId"].as_str() != Some(context.loop_scope_id)
            || self.selector["iterationBindingId"].as_str() != Some(context.iteration_binding_id)
        {
            return self.invalidate();
        }
        let actual_member = match actual {
            Some(super::scalars::LoopRead::Iteration(number))
                if self.collection.is_none() && number == binder =>
            {
                None
            }
            Some(super::scalars::LoopRead::TypedIteration(value)) if self.collection.is_some() => {
                Some(value)
            }
            _ => return self.invalidate(),
        };
        let (member, remaining) = match self.member_for(actual_member) {
            Ok(value) => value,
            Err(failure) => {
                let _ = self.ordered_probe.take();
                return self.retire(
                    context.iteration_index,
                    binder,
                    Route::Ordered,
                    failure,
                    None,
                );
            }
        };
        let outcome = if let Some(address) = &self.address {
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
                route == expected && ordinal == self.seen && ordinal < count
            })
        {
            self.valid = false;
            return;
        }
        self.seen += 1;
        let outcome = match outcome {
            Observed::Probe(outcome, nodes) if nodes <= self.remaining_nodes => {
                self.remaining_nodes -= nodes;
                *outcome
            }
            Observed::Probe(_, _) => return self.invalidate(),
            Observed::FailedAtBudget(outcome) => {
                self.remaining_nodes = 0;
                *outcome
            }
            value => value,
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
        if self.truncated || self.rows.len() == MAX_ROWS {
            self.truncated = true;
            return;
        }
        let (route, terminal) = match route {
            Route::Generic => ("generic", "retired"),
            Route::Ordered => ("ordered", "committed"),
        };
        let mut row = json!({
            "ordinal": ordinal, "binder": binder, "route": route, "terminal": terminal,
            "value": null
        });
        row["value"] = value;
        if let Some(member) = member {
            if binder != ordinal as f64 {
                return self.invalidate();
            }
            row["member"] = member;
        }
        let separator = usize::from(!self.rows.is_empty());
        let Some(row_bytes) =
            bounded_json_bytes(&row, MAX_BYTES.saturating_sub(self.bytes + separator))
        else {
            self.truncated = true;
            return;
        };
        self.bytes += row_bytes + separator;
        self.rows.push(row);
    }

    pub(super) fn finish(&mut self, completed: bool) {
        self.finished =
            self.valid && completed && self.invocation.is_some_and(|(_, count)| count == self.seen);
        self.valid &= self.finished;
    }

    pub(super) fn result(self) -> Option<Value> {
        (self.valid && self.finished).then(|| json!({
            "selector": self.selector, "status": if self.truncated { "truncated" } else { "complete" },
            "unreached": self.unreached, "failed": self.failed, "rows": self.rows
        }))
    }
}
