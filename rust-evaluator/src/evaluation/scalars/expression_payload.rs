//! Fail-closed decoder for a `TypedScalarExpression` JSON AST (the shape
//! produced by TypeScript's typechecker, `src/scalars/typedExpressionAst.ts`)
//! into the validated `TypedScalarExpression` enum in `types.rs`. This is
//! the expression evaluator consumes it - by the time a
//! value of `TypedScalarExpression` exists, every node/tag/field, declared
//! type, choice option/member, and reference binding ID shape has already
//! been checked; the evaluator should never need to branch on a raw
//! `serde_json::Value` again.
//!
//! Out of scope here: operator evaluation, binding environments, document
//! integration, and re-deriving operator/operand type-inference results - a node's
//! own declared `type` is validated for being *well-formed*, not for being
//! the *semantically correct* result of its operator/operands (that would
//! duplicate the TS typechecker, which is explicitly out of scope). Rust
//! also never resolves `bindingId` against anything - it only checks it is
//! a non-empty, opaque string.
//!
//! **Traversal is iterative, not recursive**, using an explicit `Vec`-backed
//! work stack (`WorkItem`) instead of Rust call-stack recursion. An earlier
//! version of this module used a recursive `decode_node`, guarded by a
//! structural-depth cap chosen by empirically bisecting the recursive
//! implementation's own stack-overflow boundary. That was the wrong fix:
//! The parser bounds *its own* recursion for `unary`/`group`/`call`
//! nesting (see `MAX_SCALAR_EXPRESSION_DEPTH` below) - it places no limit at
//! all on a flat `binary` chain's length, since same-tier operator chains are
//! parsed with a loop, not recursion. A sufficiently long flat binary chain
//! is therefore a legitimate payload TS's parser can produce, and a Rust
//! guard whose real purpose was protecting Rust's own recursive call stack
//! would reject it - an artifact of the recursive implementation, not a real
//! payload-policy decision. Making traversal iterative removes that
//! constraint instead of papering over it with a "high enough" guess.
//!
//! Leaf decoding lives in `expression_leaf_payload.rs`; shape validation
//! for `unary`/`binary`/`group`/`call` (their own fields, not their children)
//! lives in `expression_shape_payload.rs`; this file owns the explicit
//! work stack, the two guards, and the entry point.

use serde_json::Value;

use super::expression_leaf_payload::{
    decode_boolean_literal, decode_choice_literal, decode_geometry_property, decode_none_literal,
    decode_nullable_scalar_type, decode_number_literal, decode_reference, decode_span,
    decode_string_literal,
};
use super::expression_shape_payload::{
    decode_call_argument_shape, decode_optional_member, validate_binary_shape,
    validate_call_argument_shapes, validate_call_shape, validate_group_shape, validate_unary_shape,
    validate_value_if_shape, validate_value_match_arm_shape, validate_value_match_shape,
    CallArgumentShape,
};
use super::issue::{ScalarPayloadIssue, ScalarPayloadIssueCode as Code};
use super::json_helpers::{as_object, issue, require_field};
use super::types::{
    GeometryInterfaceType, ScalarBinaryOperator, ScalarSpan, ScalarType, ScalarUnaryOperator,
    TypedBuiltinArgument, TypedScalarCallTarget, TypedScalarExpression,
};

/// Bounds `unary`/`group`/`call` nesting specifically - **not** overall tree
/// depth, and **not** a stack-safety margin (traversal is iterative, so
/// Rust's own call stack is never at risk regardless of how this is set).
/// This is a payload-policy mirror of a real TypeScript-side wire contract:
/// the parser increments its own recursion-depth counter (`enterNesting`)
/// only when descending into a unary-prefix operand, a parenthesized group,
/// or a call argument, and hard-caps that counter at
/// `MAX_SCALAR_EXPRESSION_DEPTH = 128` (`src/scalars/expressionParser.ts`).
/// A source-text expression needing a 129th level of nested
/// `!`/`-`/`+`/`(...)`/call argument fails to parse on the TS side entirely
/// (`ast: null`, `expression-depth-exceeded`), so no wire payload TS ever
/// sends can have more than 128 levels of that nesting. 128 is therefore not
/// a guess or a margin - it is exactly the bound TS itself enforces.
/// `binary` nodes do not increment this counter at all (see the module doc)
/// and are
/// bounded only by [`MAX_TYPED_EXPRESSION_NODE_COUNT`] below.
pub(crate) const MAX_SCALAR_EXPRESSION_DEPTH: usize = 128;

/// Total node count guard, independent of the nesting-depth guard above:
/// bounds a wide-but-shallow adversarial payload the depth counter alone
/// wouldn't catch, and - since traversal is iterative and `unary`/`group`
/// nesting is the only thing depth-limited - is now also the sole bound on
/// how long a flat `binary` chain may be. Realistic expressions are dozens
/// to low hundreds of nodes; this only bounds adversarial input. Checked
/// and decremented once per node visited, before any further work on that
/// node.
pub(crate) const MAX_TYPED_EXPRESSION_NODE_COUNT: usize = 20_000;

/// One entry in the explicit work stack. `Visit` still needs decoding;
/// `Build*` means its child/children have already been decoded and pushed
/// onto the output stack, and are ready to be assembled into the parent
/// node.
type ValueMatchArmPayload = (
    String,
    ScalarSpan,
    Option<String>,
    Option<ScalarSpan>,
    Option<String>,
    Option<ScalarType>,
);

enum WorkItem<'a> {
    Visit {
        json: &'a Value,
        expression_depth: usize,
    },
    BuildUnary {
        span: ScalarSpan,
        operator: ScalarUnaryOperator,
        r#type: Option<ScalarType>,
    },
    BuildLoopMember {
        span: ScalarSpan,
        runtime: crate::evaluation::loop_member_runtime::LoopMemberRuntimeTarget,
        projection: crate::evaluation::loop_member_runtime::LoopMemberProjection,
        r#type: Option<ScalarType>,
    },
    BuildCollectionIndex {
        span: ScalarSpan,
        name_span: ScalarSpan,
        name: String,
        collection_value_id: Option<String>,
        collection_length: Option<f64>,
        target_source_order: Option<f64>,
        selection_ids: Option<Vec<String>>,
        r#type: Option<ScalarType>,
    },
    BuildGeometryPropertyArgument {
        expression: Box<TypedScalarExpression>,
        argument: CallArgumentShape<'a>,
    },
    BuildBinary {
        span: ScalarSpan,
        operator: ScalarBinaryOperator,
        r#type: Option<ScalarType>,
    },
    BuildGroup {
        span: ScalarSpan,
        r#type: Option<ScalarType>,
    },
    BuildValueIf {
        span: ScalarSpan,
        r#type: Option<ScalarType>,
    },
    BuildValueMatch {
        span: ScalarSpan,
        arms: Vec<ValueMatchArmPayload>,
        r#type: Option<ScalarType>,
    },
    BuildCall {
        span: ScalarSpan,
        name_span: ScalarSpan,
        name: String,
        target: TypedScalarCallTarget,
        arguments: Vec<CallArgumentShape<'a>>,
        r#type: Option<ScalarType>,
    },
}

type CollectionIndexShape<'a> = (
    ScalarSpan,
    ScalarSpan,
    String,
    Option<String>,
    Option<f64>,
    Option<f64>,
    Option<ScalarType>,
    &'a Value,
    Option<(&'a Value, Vec<String>)>,
);

fn decode_collection_index_shape<'a>(
    object: &'a serde_json::Map<String, Value>,
    remaining_nodes: &mut usize,
) -> Result<CollectionIndexShape<'a>, ScalarPayloadIssue> {
    super::json_helpers::reject_unexpected_fields(
        object,
        &[
            "kind",
            "span",
            "nameSpan",
            "name",
            "collectionValueId",
            "collectionLength",
            "targetSourceOrder",
            "collectionSelection",
            "index",
            "type",
        ],
        "collection index node",
    )?;
    let span = decode_span(
        require_field(object, "span", "collection index node")?,
        "collection index node span",
    )?;
    let name_span = decode_span(
        require_field(object, "nameSpan", "collection index node")?,
        "collection index node nameSpan",
    )?;
    let name = require_field(object, "name", "collection index node")?
        .as_str()
        .filter(|value| !value.is_empty())
        .ok_or_else(|| {
            issue(
                Code::InvalidFieldType,
                "collection index node name must be a non-empty string",
            )
        })?
        .to_owned();
    let collection_value_id = match object.get("collectionValueId") {
        Some(Value::Null) | None => None,
        Some(value) => Some(
            value
                .as_str()
                .filter(|value| !value.is_empty())
                .ok_or_else(|| {
                    issue(
                        Code::InvalidFieldType,
                        "collection index node collectionValueId must be a non-empty string",
                    )
                })?
                .to_owned(),
        ),
    };
    let collection_length = match object.get("collectionLength") {
        Some(Value::Null) | None => None,
        Some(value) => {
            let length = value.as_f64().filter(|value| value.is_finite() && value.fract() == 0.0 && *value >= 0.0).ok_or_else(|| issue(Code::InvalidFieldType, "collection index node collectionLength must be a finite non-negative integer"))?;
            Some(length)
        }
    };
    let target_source_order = match object.get("targetSourceOrder") {
        Some(Value::Null) | None => None,
        Some(value) => Some(
            value
                .as_f64()
                .filter(|value| value.is_finite())
                .ok_or_else(|| {
                    issue(
                        Code::InvalidFieldType,
                        "collection index node targetSourceOrder must be a finite number",
                    )
                })?,
        ),
    };
    let r#type =
        decode_nullable_scalar_type(require_field(object, "type", "collection index node")?)?;
    let index = require_field(object, "index", "collection index node")?;
    let collection_selection = if let Some(value) = object.get("collectionSelection") {
        let selection = value.as_object().ok_or_else(|| {
            issue(
                Code::InvalidFieldType,
                "collection selection must be an object",
            )
        })?;
        super::json_helpers::reject_unexpected_fields(
            selection,
            &["index", "candidateValueIds"],
            "collection selection",
        )?;
        if collection_value_id.is_some() {
            return Err(issue(
                Code::InvalidFieldType,
                "collection selection cannot also name a direct collection",
            ));
        }
        let ids = require_field(selection, "candidateValueIds", "collection selection")?
            .as_array()
            .filter(|ids| ids.len() <= MAX_TYPED_EXPRESSION_NODE_COUNT)
            .ok_or_else(|| {
                issue(
                    Code::InvalidFieldType,
                    "collection selection candidateValueIds must be a bounded array",
                )
            })?;
        if ids.len() > *remaining_nodes {
            return Err(issue(Code::NodeCountExceeded, format!("typed expression exceeds the {MAX_TYPED_EXPRESSION_NODE_COUNT}-node and collection selector work limit")));
        }
        *remaining_nodes -= ids.len();
        let mut candidates = Vec::with_capacity(ids.len());
        for id in ids {
            candidates.push(
                id.as_str()
                    .filter(|id| !id.is_empty())
                    .ok_or_else(|| {
                        issue(
                            Code::InvalidFieldType,
                            "collection selection candidate id must be nonempty",
                        )
                    })?
                    .to_owned(),
            );
        }
        Some((
            require_field(selection, "index", "collection selection")?,
            candidates,
        ))
    } else {
        None
    };
    Ok((
        span,
        name_span,
        name,
        collection_value_id,
        collection_length,
        target_source_order,
        r#type,
        index,
        collection_selection,
    ))
}

/// Processes one `Visit` work item: applies both guards, decodes the node's
/// own shape, and either pushes a fully-decoded leaf straight onto
/// `output`, or pushes a `Build*` marker followed by that node's children
/// (as new `Visit` items) onto `work` - `unary`/`group`/`call` children get
/// `expression_depth + 1`; `binary` children keep the same depth, since
/// binary chains are not depth-limited (see the module doc).
///
/// Work-stack push order matters: pushing `Build*` first and then a node's
/// children (rightmost child first, for `binary`) means the leftmost child
/// is popped and fully resolved - including any of *its own* nested
/// children, via the same loop - before its sibling, so by the time the
/// `Build*` marker is popped, `output`'s top items are exactly that node's
/// children, in the right order to pop back off (`Binary` pops `right`
/// then `left`, since `right` was pushed to `output` second).
fn visit_node<'a>(
    json: &'a Value,
    expression_depth: usize,
    remaining_nodes: &mut usize,
    work: &mut Vec<WorkItem<'a>>,
    output: &mut Vec<TypedScalarExpression>,
) -> Result<(), ScalarPayloadIssue> {
    if expression_depth > MAX_SCALAR_EXPRESSION_DEPTH {
        return Err(issue(
            Code::DepthExceeded,
            format!(
                "typed expression exceeds the {MAX_SCALAR_EXPRESSION_DEPTH}-level unary/group/call nesting limit"
            ),
        ));
    }
    if *remaining_nodes == 0 {
        return Err(issue(
            Code::NodeCountExceeded,
            format!("typed expression exceeds the {MAX_TYPED_EXPRESSION_NODE_COUNT}-node limit"),
        ));
    }
    *remaining_nodes -= 1;

    let object = as_object(json, "typed expression node")?;
    let kind = require_field(object, "kind", "typed expression node")?
        .as_str()
        .ok_or_else(|| {
            issue(
                Code::InvalidFieldType,
                "typed expression node \"kind\" must be a string",
            )
        })?;

    match kind {
        "numberLiteral" => output.push(decode_number_literal(object)?),
        "stringLiteral" => output.push(decode_string_literal(object)?),
        "booleanLiteral" => output.push(decode_boolean_literal(object)?),
        "noneLiteral" => output.push(decode_none_literal(object)?),
        "choiceLiteral" => output.push(decode_choice_literal(object)?),
        "reference" => output.push(decode_reference(object)?),
        "loopMember" => {
            use crate::evaluation::loop_member_runtime::{
                LoopMemberProjection, LoopMemberRuntimeTarget,
            };
            let span = decode_span(
                require_field(object, "span", "loop member")?,
                "loop member span",
            )?;
            let runtime =
                LoopMemberRuntimeTarget::decode(require_field(object, "runtime", "loop member")?)
                    .map_err(|message| issue(Code::InvalidFieldType, message))?;
            let projection =
                LoopMemberProjection::decode(require_field(object, "source", "loop member")?)
                    .map_err(|message| issue(Code::InvalidFieldType, message))?;
            let r#type =
                decode_nullable_scalar_type(require_field(object, "type", "loop member")?)?;
            let index = require_field(object, "index", "loop member")?;
            if index.is_null() {
                output.push(TypedScalarExpression::LoopMember {
                    span,
                    runtime,
                    projection,
                    index: None,
                    r#type,
                });
            } else {
                if index
                    .get("type")
                    .and_then(|value| value.get("kind"))
                    .and_then(Value::as_str)
                    != Some("number")
                {
                    return Err(issue(
                        Code::InvalidFieldType,
                        "loop member ordinal must be numeric",
                    ));
                }
                work.push(WorkItem::BuildLoopMember {
                    span,
                    runtime,
                    projection,
                    r#type,
                });
                work.push(WorkItem::Visit {
                    json: index,
                    expression_depth: expression_depth + 1,
                });
            }
        }
        "collectionIndex" => {
            let (
                span,
                name_span,
                name,
                collection_value_id,
                collection_length,
                target_source_order,
                r#type,
                index,
                collection_selection,
            ) = decode_collection_index_shape(object, remaining_nodes)?;
            let (selector, selection_ids) = match collection_selection {
                Some((selector, ids)) => (Some(selector), Some(ids)),
                None => (None, None),
            };
            work.push(WorkItem::BuildCollectionIndex {
                span,
                name_span,
                name,
                collection_value_id,
                collection_length,
                target_source_order,
                selection_ids,
                r#type,
            });
            work.push(WorkItem::Visit {
                json: index,
                expression_depth: expression_depth + 1,
            });
            if let Some(selector) = selector {
                work.push(WorkItem::Visit {
                    json: selector,
                    expression_depth: expression_depth + 1,
                });
            }
        }
        "geometryProperty" => {
            let decoded = decode_geometry_property(object)?;
            if let Some(argument_json) = decoded.collection_argument {
                let argument = decode_call_argument_shape(argument_json)?;
                let index = match &argument {
                    CallArgumentShape::GeometryCollectionArgument { endpoint_key: None, index, .. } => *index,
                    _ => return Err(issue(
                        Code::LiteralTypeMismatch,
                        "geometry collection property argument must select one indexed geometry collection member",
                    )),
                };
                work.push(WorkItem::BuildGeometryPropertyArgument {
                    expression: Box::new(decoded.expression),
                    argument,
                });
                work.push(WorkItem::Visit {
                    json: index,
                    expression_depth: expression_depth + 1,
                });
            } else {
                output.push(decoded.expression);
            }
        }
        "optionalMember" => output.push(decode_optional_member(object)?),
        "unary" => {
            let shape = validate_unary_shape(object)?;
            work.push(WorkItem::BuildUnary {
                span: shape.span,
                operator: shape.operator,
                r#type: shape.r#type,
            });
            work.push(WorkItem::Visit {
                json: shape.operand,
                expression_depth: expression_depth + 1,
            });
        }
        "binary" => {
            let shape = validate_binary_shape(object)?;
            work.push(WorkItem::BuildBinary {
                span: shape.span,
                operator: shape.operator,
                r#type: shape.r#type,
            });
            work.push(WorkItem::Visit {
                json: shape.right,
                expression_depth,
            });
            work.push(WorkItem::Visit {
                json: shape.left,
                expression_depth,
            });
        }
        "group" => {
            let shape = validate_group_shape(object)?;
            work.push(WorkItem::BuildGroup {
                span: shape.span,
                r#type: shape.r#type,
            });
            work.push(WorkItem::Visit {
                json: shape.expression,
                expression_depth: expression_depth + 1,
            });
        }
        "valueIf" => {
            let shape = validate_value_if_shape(object)?;
            work.push(WorkItem::BuildValueIf {
                span: shape.span,
                r#type: shape.r#type,
            });
            work.push(WorkItem::Visit {
                json: shape.else_branch,
                expression_depth: expression_depth + 1,
            });
            work.push(WorkItem::Visit {
                json: shape.then_branch,
                expression_depth: expression_depth + 1,
            });
            work.push(WorkItem::Visit {
                json: shape.condition,
                expression_depth: expression_depth + 1,
            });
        }
        "valueMatch" => {
            let shape = validate_value_match_shape(object)?;
            let arm_shapes = shape
                .arms
                .iter()
                .map(validate_value_match_arm_shape)
                .collect::<Result<Vec<_>, _>>()?;
            let arms = arm_shapes
                .iter()
                .map(|arm| {
                    (
                        arm.label.clone(),
                        arm.label_span,
                        arm.binder.clone(),
                        arm.binder_span,
                        arm.binder_id.clone(),
                        arm.binder_type.clone(),
                    )
                })
                .collect();
            work.push(WorkItem::BuildValueMatch {
                span: shape.span,
                arms,
                r#type: shape.r#type,
            });
            for arm in arm_shapes.iter().rev() {
                work.push(WorkItem::Visit {
                    json: arm.expression,
                    expression_depth: expression_depth + 1,
                });
            }
            work.push(WorkItem::Visit {
                json: shape.scrutinee,
                expression_depth: expression_depth + 1,
            });
        }
        "call" => {
            let shape = validate_call_shape(object)?;
            let arguments = shape
                .args
                .iter()
                .map(decode_call_argument_shape)
                .collect::<Result<Vec<_>, _>>()?;
            validate_call_argument_shapes(shape.target, &arguments, shape.r#type.as_ref())?;
            let child_expressions: Vec<&Value> = arguments
                .iter()
                .rev()
                .filter_map(|argument| match argument {
                    CallArgumentShape::Scalar { expression } => Some(*expression),
                    CallArgumentShape::GeometryCollectionArgument { index, .. } => Some(*index),
                    CallArgumentShape::GeometryReference { .. }
                    | CallArgumentShape::GeometryEndpoint { .. } => None,
                })
                .collect();
            work.push(WorkItem::BuildCall {
                span: shape.span,
                name_span: shape.name_span,
                name: shape.name,
                target: shape.target,
                arguments,
                r#type: shape.r#type,
            });
            for expression in child_expressions {
                work.push(WorkItem::Visit {
                    json: expression,
                    expression_depth: expression_depth + 1,
                });
            }
        }
        other => {
            return Err(issue(
                Code::UnknownKind,
                format!("unknown typed expression node kind \"{other}\""),
            ))
        }
    }
    Ok(())
}

/// Entry point: validates and decodes a single typed-scalar-expression JSON
/// payload into a trusted `TypedScalarExpression`. Fails closed on any
/// structural or semantic inconsistency - see the module doc for what is
/// and isn't checked, and for why traversal is iterative.
pub(crate) fn validate_typed_expression_payload(
    json: &Value,
) -> Result<TypedScalarExpression, ScalarPayloadIssue> {
    let mut work = vec![WorkItem::Visit {
        json,
        expression_depth: 0,
    }];
    let mut output: Vec<TypedScalarExpression> = Vec::new();
    let mut remaining_nodes = MAX_TYPED_EXPRESSION_NODE_COUNT;

    while let Some(item) = work.pop() {
        match item {
            WorkItem::Visit {
                json,
                expression_depth,
            } => visit_node(
                json,
                expression_depth,
                &mut remaining_nodes,
                &mut work,
                &mut output,
            )?,
            WorkItem::BuildUnary {
                span,
                operator,
                r#type,
            } => {
                let operand = output
                    .pop()
                    .expect("unary operand must already be decoded (post-order build invariant)");
                output.push(TypedScalarExpression::Unary {
                    span,
                    operator,
                    operand: Box::new(operand),
                    r#type,
                });
            }
            WorkItem::BuildLoopMember {
                span,
                runtime,
                projection,
                r#type,
            } => {
                let index = output
                    .pop()
                    .expect("loop member ordinal has already been decoded");
                output.push(TypedScalarExpression::LoopMember {
                    span,
                    runtime,
                    projection,
                    index: Some(Box::new(index)),
                    r#type,
                });
            }
            WorkItem::BuildCollectionIndex {
                span,
                name_span,
                name,
                collection_value_id,
                collection_length,
                target_source_order,
                selection_ids,
                r#type,
            } => {
                let index = output.pop().expect("collection index expression must already be decoded (post-order build invariant)");
                let collection_selection = selection_ids.map(|ids| {
                    (
                        Box::new(
                            output
                                .pop()
                                .expect("collection selection index must already be decoded"),
                        ),
                        ids,
                    )
                });
                output.push(TypedScalarExpression::CollectionIndex {
                    span,
                    name_span,
                    name,
                    collection_value_id,
                    collection_length,
                    target_source_order,
                    collection_selection,
                    index: Box::new(index),
                    r#type,
                });
            }
            WorkItem::BuildGeometryPropertyArgument {
                expression,
                argument,
            } => {
                let mut expression = *expression;
                let CallArgumentShape::GeometryCollectionArgument {
                    endpoint_key,
                    expected_geometry_type,
                    collection_value_id,
                    collection_length,
                    target_source_order,
                    stage_path,
                    ..
                } = argument
                else {
                    unreachable!("geometry collection property argument was validated before visiting its index")
                };
                debug_assert!(endpoint_key.is_none());
                let index = output.pop().expect("geometry collection property index must already be decoded (post-order build invariant)");
                let TypedScalarExpression::GeometryProperty {
                    geometry_collection_property_argument,
                    geometry_collection_declared_member_type,
                    ..
                } = &mut expression
                else {
                    unreachable!(
                        "geometry collection property builder must own a geometryProperty node"
                    )
                };
                let member_matches = match geometry_collection_declared_member_type {
                    Some(GeometryInterfaceType::Point) => {
                        expected_geometry_type == GeometryInterfaceType::Point
                    }
                    Some(GeometryInterfaceType::Line | GeometryInterfaceType::Path) => {
                        expected_geometry_type == GeometryInterfaceType::Path
                    }
                    _ => false,
                };
                if !member_matches {
                    return Err(issue(
                        Code::LiteralTypeMismatch,
                        "geometry collection property member type disagrees with the indexed target",
                    ));
                }
                *geometry_collection_property_argument =
                    Some(Box::new(TypedBuiltinArgument::GeometryCollectionArgument {
                        endpoint_key,
                        expected_geometry_type,
                        collection_value_id,
                        collection_length,
                        target_source_order,
                        stage_path,
                        index: Box::new(index),
                    }));
                output.push(expression);
            }
            WorkItem::BuildBinary {
                span,
                operator,
                r#type,
            } => {
                let right = output
                    .pop()
                    .expect("binary right must already be decoded (post-order build invariant)");
                let left = output
                    .pop()
                    .expect("binary left must already be decoded (post-order build invariant)");
                output.push(TypedScalarExpression::Binary {
                    span,
                    operator,
                    left: Box::new(left),
                    right: Box::new(right),
                    r#type,
                });
            }
            WorkItem::BuildGroup { span, r#type } => {
                let expression = output.pop().expect(
                    "group expression must already be decoded (post-order build invariant)",
                );
                output.push(TypedScalarExpression::Group {
                    span,
                    expression: Box::new(expression),
                    r#type,
                });
            }
            WorkItem::BuildValueIf { span, r#type } => {
                let else_branch = output.pop().expect(
                    "value-if else branch must already be decoded (post-order build invariant)",
                );
                let then_branch = output.pop().expect(
                    "value-if then branch must already be decoded (post-order build invariant)",
                );
                let condition = output.pop().expect(
                    "value-if condition must already be decoded (post-order build invariant)",
                );
                output.push(TypedScalarExpression::ValueIf {
                    span,
                    condition: Box::new(condition),
                    then_branch: Box::new(then_branch),
                    else_branch: Box::new(else_branch),
                    r#type,
                });
            }
            WorkItem::BuildValueMatch { span, arms, r#type } => {
                let mut expressions = Vec::with_capacity(arms.len());
                for _ in 0..arms.len() {
                    expressions.push(output.pop().expect(
                        "value-match arm expression must already be decoded (post-order build invariant)",
                    ));
                }
                expressions.reverse();
                let scrutinee = output.pop().expect(
                    "value-match scrutinee must already be decoded (post-order build invariant)",
                );
                let arms = arms
                    .into_iter()
                    .zip(expressions)
                    .map(
                        |(
                            (label, label_span, binder, binder_span, binder_id, binder_type),
                            expression,
                        )| {
                            super::types::TypedScalarValueMatchArm {
                                label,
                                label_span,
                                binder,
                                binder_span,
                                binder_id,
                                binder_type,
                                expression,
                            }
                        },
                    )
                    .collect();
                output.push(TypedScalarExpression::ValueMatch {
                    span,
                    scrutinee: Box::new(scrutinee),
                    arms,
                    r#type,
                });
            }
            WorkItem::BuildCall {
                span,
                name_span,
                name,
                target,
                arguments,
                r#type,
            } => {
                let mut args = Vec::with_capacity(arguments.len());
                for argument in arguments.into_iter().rev() {
                    match argument {
                        CallArgumentShape::Scalar { .. } => {
                            args.push(TypedBuiltinArgument::Scalar {
                                expression: Box::new(output.pop().expect(
                                    "scalar call argument must already be decoded (post-order build invariant)",
                                )),
                            });
                        }
                        CallArgumentShape::GeometryReference {
                            expected_geometry_type,
                            target,
                        } => args.push(TypedBuiltinArgument::GeometryReference {
                            expected_geometry_type,
                            target,
                        }),
                        CallArgumentShape::GeometryEndpoint {
                            endpoint_key,
                            target,
                        } => args.push(TypedBuiltinArgument::GeometryEndpoint {
                            endpoint_key,
                            target,
                        }),
                        CallArgumentShape::GeometryCollectionArgument {
                            endpoint_key,
                            expected_geometry_type,
                            collection_value_id,
                            collection_length,
                            target_source_order,
                            stage_path,
                            ..
                        } => args.push(TypedBuiltinArgument::GeometryCollectionArgument {
                            endpoint_key,
                            expected_geometry_type,
                            collection_value_id,
                            collection_length,
                            target_source_order,
                            stage_path,
                            index: Box::new(output.pop().expect(
                                "geometry collection endpoint index must already be decoded (post-order build invariant)",
                            )),
                        }),
                    }
                }
                args.reverse();
                output.push(TypedScalarExpression::Call {
                    span,
                    name_span,
                    name,
                    target,
                    args,
                    r#type,
                });
            }
        }
    }

    Ok(output
        .pop()
        .expect("root node must have been decoded by the time the work stack is empty"))
}
