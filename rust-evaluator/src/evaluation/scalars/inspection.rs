//! Request-local, opt-in observation of one already compiled scalar owner.
//! Node addresses are used only as identities within that immutable AST.
use super::types::{
    ScalarBinaryOperator, ScalarEvaluation, ScalarSpan, ScalarType, ScalarValue,
    TypedBuiltinArgument, TypedScalarExpression,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;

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
    Argument { index: usize },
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

fn string_bound(value: &str) -> Option<usize> {
    2usize.checked_add(value.encode_utf16().count().checked_mul(6)?)
}

impl InspectionSelector {
    pub(crate) fn parse(input: &Value) -> Option<Self> {
        let fields = input.as_object()?;
        let mode = fields.get("mode")?.as_str()?;
        let names: &[&str] = match mode {
            "ordinary" if fields.len() == 6 => &["bindingId"],
            "ordered" if fields.len() == 8 => &["bindingId", "versionId", "statementId"],
            _ => return None,
        };
        let mut bytes = 256usize;
        for name in names {
            let text = fields.get(*name)?.as_str()?;
            if text.is_empty() || text.len() > MAX_BYTES {
                return None;
            }
            bytes = bytes.checked_add(string_bound(text)?)?;
        }
        let route = fields.get("targetPath")?.as_array()?;
        bytes = bytes.checked_add(route.len().checked_mul(64)?)?;
        if route.len() >= MAX_NODES || bytes > MAX_BYTES {
            return None;
        }
        let selector = Self::deserialize(input).ok()?;
        if selector.source_order as u64 > MAX_SAFE_INTEGER
            || selector.root_span.end as u64 > MAX_SAFE_INTEGER
            || !selector.root_span.contains(selector.target_span)
            || selector
                .target_path
                .iter()
                .any(|role| matches!(role, Role::Argument { index } if *index >= MAX_NODES))
        {
            return None;
        }
        (serde_json::to_vec(&selector).ok()?.len() <= MAX_BYTES).then_some(selector)
    }

    pub(crate) fn unavailable(&self) -> Value {
        json!({ "selector": self, "status": "unavailable", "reason": "not-provable" })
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

fn shape(node: &Node) -> Option<NodeShape<'_>> {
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
        Call {
            span,
            args,
            r#type: Some(ty),
            ..
        } if args.len() < MAX_NODES => {
            let mut children = Vec::with_capacity(args.len());
            for (index, argument) in args.iter().enumerate() {
                let TypedBuiltinArgument::Scalar { expression } = argument else {
                    return None;
                };
                children.push((Role::Argument { index }, expression.as_ref()));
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
    match value {
        ScalarValue::String(value) => string_bound(value),
        ScalarValue::Number(_) | ScalarValue::Boolean(_) => Some(32),
        _ => None,
    }
}

fn value_json(value: &ScalarValue) -> Value {
    match value {
        ScalarValue::Number(value) => json!({ "kind": "number", "value": value }),
        ScalarValue::Boolean(value) => json!({ "kind": "boolean", "value": value }),
        ScalarValue::String(value) => json!({ "kind": "string", "value": value }),
        _ => unreachable!("only proved primitive values are retained"),
    }
}

struct NodeProof {
    ty: Primitive,
    span: Span,
    children: Vec<(Role, usize)>,
    skip_right_on: Option<bool>,
    value: Option<ScalarValue>,
}

pub(crate) struct InspectionFrame {
    root: usize,
    target: usize,
    nodes: HashMap<usize, NodeProof>,
    retained: usize,
    rejected: bool,
}

impl InspectionFrame {
    pub(crate) fn new(selector: &InspectionSelector, root: &Node) -> Option<Self> {
        let (span, _, _) = shape(root)?;
        if span != selector.root_span {
            return None;
        }
        let root_key = identity(root);
        let mut pending = vec![(root, span)];
        let mut nodes = HashMap::new();
        while let Some((node, parent)) = pending.pop() {
            let (span, ty, children) = shape(node)?;
            if !parent.contains(span) || nodes.len() + pending.len() + children.len() >= MAX_NODES {
                return None;
            }
            let refs = children
                .iter()
                .map(|(role, child)| (*role, identity(child)))
                .collect();
            pending.extend(children.into_iter().map(|(_, child)| (child, span)));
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
                        value: None,
                    },
                )
                .is_some()
            {
                return None;
            }
        }
        let mut target = root_key;
        for role in &selector.target_path {
            target = nodes
                .get(&target)?
                .children
                .iter()
                .find(|(step, _)| step == role)?
                .1;
        }
        if nodes.get(&target)?.span != selector.target_span {
            return None;
        }
        #[cfg(test)]
        record_test_count(0);
        Some(Self {
            root: root_key,
            target,
            nodes,
            retained: 0,
            rejected: false,
        })
    }

    pub(crate) fn observe(&mut self, node: &Node, evaluation: &ScalarEvaluation) {
        #[cfg(test)]
        record_test_count(1);
        if self.rejected {
            return;
        }
        let mut store = || -> Option<()> {
            let proof = self.nodes.get_mut(&identity(node))?;
            if proof.value.is_some() {
                return None;
            }
            let value = proof.ty.value(evaluation)?;
            self.retained = self.retained.checked_add(64 + value_bound(value)?)?;
            if self.retained > MAX_BYTES {
                return None;
            }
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
        let owner = self.nodes.get(&self.root)?.value.as_ref()?;
        let owner_json = value_json(owner);
        if self.rejected
            || published_owner.pointer("/status")?.as_str()? != "ok"
            || published_owner.pointer("/type/kind")? != owner_json.get("kind")?
            || *published_owner.get("value")? != owner_json
        {
            return None;
        }

        // Materialize only reached target-relative paths, after testing the
        // accumulated UTF-8 bound; sorting or duplicating all paths is unnecessary.
        let mut bytes = 192 + serde_json::to_vec(selector).ok()?.len() + value_bound(owner)?;
        let mut rows = Vec::new();
        let mut paths: Vec<(Option<usize>, Option<Role>, usize)> = vec![(None, None, 0)];
        let mut pending = vec![(self.target, 0)];
        while let Some((key, path_key)) = pending.pop() {
            let node = self.nodes.get(&key)?;
            let value = node.value.as_ref()?;
            bytes = bytes.checked_add(160 + paths[path_key].2 * 64 + value_bound(value)?)?;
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
            for &(role, child) in node.children[..reached].iter().rev() {
                let child_path = paths.len();
                paths.push((Some(path_key), Some(role), paths[path_key].2 + 1));
                pending.push((child, child_path));
            }
        }
        let result =
            json!({ "selector": selector, "status": "ok", "ownerRoot": owner_json, "nodes": rows });
        (serde_json::to_vec(&result).ok()?.len() <= MAX_BYTES).then_some(result)
    }
}
