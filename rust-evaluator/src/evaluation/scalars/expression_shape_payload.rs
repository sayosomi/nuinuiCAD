//! Shape validation (own fields only, not children) for the six
//! recursive `TypedScalarExpression` node kinds - `unary`/`binary`/
//! `group`/`valueIf`/`valueMatch`/`call`. Split out of `expression_leaf_payload.rs` to keep both files
//! under this project's file-size guidance; conceptually still the same
//! "non-recursive per-node-kind field validation" role described there.
//! None of these functions recurse or touch child JSON values beyond
//! returning a borrowed reference to them for the caller (the iterative
//! traversal in `expression_payload.rs`) to visit next.

use serde_json::{Map, Value};

use super::expression_leaf_payload::{
    decode_binary_operator, decode_nullable_scalar_type, decode_span, decode_stage_path,
    decode_unary_operator,
};
use super::issue::ScalarPayloadIssue;
use super::issue::ScalarPayloadIssueCode as Code;
use super::json_helpers::{as_object, issue, reject_unexpected_fields, require_field};
use super::scalar_payload::decode_scalar_type;
use super::types::{
    BuiltinArgumentType, BuiltinFunctionName, GeometryInterfaceType, ScalarBinaryOperator,
    ScalarExpressionOptionalMemberReceiver, ScalarExpressionRecordFieldTarget,
    ScalarExpressionResolvedGeometryProperty, ScalarExpressionResolvedGeometryTarget,
    ScalarExpressionResolvedOptionalMemberTarget, ScalarSpan, ScalarType, ScalarUnaryOperator,
    TypedScalarCallTarget, TypedScalarExpression,
};
use crate::evaluation::types::GeometryValueOccurrence;

fn optional_field<'a>(object: &'a Map<String, Value>, name: &str) -> Option<&'a Value> {
    object.get(name)
}

fn optional_string_field(
    object: &Map<String, Value>,
    name: &str,
    context: &str,
) -> Result<Option<String>, ScalarPayloadIssue> {
    match object.get(name) {
        None => Ok(None),
        Some(value) => value
            .as_str()
            .map(|text| Some(text.to_owned()))
            .ok_or_else(|| {
                issue(
                    Code::InvalidFieldType,
                    format!("{context} must be a string"),
                )
            }),
    }
}

/// A `unary` node's own fields, validated - `operand` is a borrowed
/// reference to its still-undecoded child JSON.
pub(crate) struct UnaryShape<'a> {
    pub(crate) span: ScalarSpan,
    pub(crate) operator: ScalarUnaryOperator,
    pub(crate) r#type: Option<ScalarType>,
    pub(crate) operand: &'a Value,
}

pub(crate) fn validate_unary_shape(
    object: &Map<String, Value>,
) -> Result<UnaryShape<'_>, ScalarPayloadIssue> {
    reject_unexpected_fields(
        object,
        &["kind", "span", "operator", "operand", "type"],
        "unary node",
    )?;
    let span = decode_span(
        require_field(object, "span", "unary node")?,
        "unary node span",
    )?;
    let operator = decode_unary_operator(
        require_field(object, "operator", "unary node")?,
        "unary node operator",
    )?;
    let r#type = decode_nullable_scalar_type(require_field(object, "type", "unary node")?)?;
    let operand = require_field(object, "operand", "unary node")?;
    Ok(UnaryShape {
        span,
        operator,
        r#type,
        operand,
    })
}

/// A `binary` node's own fields, validated - `left`/`right` are borrowed
/// references to their still-undecoded child JSON.
pub(crate) struct BinaryShape<'a> {
    pub(crate) span: ScalarSpan,
    pub(crate) operator: ScalarBinaryOperator,
    pub(crate) r#type: Option<ScalarType>,
    pub(crate) left: &'a Value,
    pub(crate) right: &'a Value,
}

pub(crate) fn validate_binary_shape(
    object: &Map<String, Value>,
) -> Result<BinaryShape<'_>, ScalarPayloadIssue> {
    reject_unexpected_fields(
        object,
        &["kind", "span", "operator", "left", "right", "type"],
        "binary node",
    )?;
    let span = decode_span(
        require_field(object, "span", "binary node")?,
        "binary node span",
    )?;
    let operator = decode_binary_operator(
        require_field(object, "operator", "binary node")?,
        "binary node operator",
    )?;
    let r#type = decode_nullable_scalar_type(require_field(object, "type", "binary node")?)?;
    let left = require_field(object, "left", "binary node")?;
    let right = require_field(object, "right", "binary node")?;
    Ok(BinaryShape {
        span,
        operator,
        r#type,
        left,
        right,
    })
}

/// A `group` node's own fields, validated - `expression` is a borrowed
/// reference to its still-undecoded child JSON.
pub(crate) struct GroupShape<'a> {
    pub(crate) span: ScalarSpan,
    pub(crate) r#type: Option<ScalarType>,
    pub(crate) expression: &'a Value,
}

pub(crate) fn validate_group_shape(
    object: &Map<String, Value>,
) -> Result<GroupShape<'_>, ScalarPayloadIssue> {
    reject_unexpected_fields(
        object,
        &["kind", "span", "expression", "type"],
        "group node",
    )?;
    let span = decode_span(
        require_field(object, "span", "group node")?,
        "group node span",
    )?;
    let r#type = decode_nullable_scalar_type(require_field(object, "type", "group node")?)?;
    let expression = require_field(object, "expression", "group node")?;
    Ok(GroupShape {
        span,
        r#type,
        expression,
    })
}

/// A `valueIf` node's own fields, validated - all three branches are borrowed
/// references to their still-undecoded child JSON.
pub(crate) struct ValueIfShape<'a> {
    pub(crate) span: ScalarSpan,
    pub(crate) r#type: Option<ScalarType>,
    pub(crate) condition: &'a Value,
    pub(crate) then_branch: &'a Value,
    pub(crate) else_branch: &'a Value,
}

pub(crate) fn validate_value_if_shape(
    object: &Map<String, Value>,
) -> Result<ValueIfShape<'_>, ScalarPayloadIssue> {
    reject_unexpected_fields(
        object,
        &[
            "kind",
            "span",
            "condition",
            "thenBranch",
            "elseBranch",
            "type",
        ],
        "value-if node",
    )?;
    let span = decode_span(
        require_field(object, "span", "value-if node")?,
        "value-if node span",
    )?;
    let r#type = decode_nullable_scalar_type(require_field(object, "type", "value-if node")?)?;
    let condition = require_field(object, "condition", "value-if node")?;
    let then_branch = require_field(object, "thenBranch", "value-if node")?;
    let else_branch = require_field(object, "elseBranch", "value-if node")?;
    Ok(ValueIfShape {
        span,
        r#type,
        condition,
        then_branch,
        else_branch,
    })
}

pub(crate) struct ValueMatchArmShape<'a> {
    pub(crate) label: String,
    pub(crate) label_span: ScalarSpan,
    pub(crate) binder: Option<String>,
    pub(crate) binder_span: Option<ScalarSpan>,
    pub(crate) binder_id: Option<String>,
    pub(crate) binder_type: Option<ScalarType>,
    pub(crate) expression: &'a Value,
}

pub(crate) struct ValueMatchShape<'a> {
    pub(crate) span: ScalarSpan,
    pub(crate) r#type: Option<ScalarType>,
    pub(crate) scrutinee: &'a Value,
    pub(crate) arms: &'a [Value],
}

pub(crate) fn validate_value_match_shape(
    object: &Map<String, Value>,
) -> Result<ValueMatchShape<'_>, ScalarPayloadIssue> {
    reject_unexpected_fields(
        object,
        &["kind", "span", "scrutinee", "arms", "type"],
        "value-match node",
    )?;
    let span = decode_span(
        require_field(object, "span", "value-match node")?,
        "value-match node span",
    )?;
    let r#type = decode_nullable_scalar_type(require_field(object, "type", "value-match node")?)?;
    let scrutinee = require_field(object, "scrutinee", "value-match node")?;
    let arms = require_field(object, "arms", "value-match node")?
        .as_array()
        .ok_or_else(|| {
            issue(
                Code::InvalidFieldType,
                "value-match node \"arms\" must be an array",
            )
        })?;
    Ok(ValueMatchShape {
        span,
        r#type,
        scrutinee,
        arms,
    })
}

pub(crate) fn validate_value_match_arm_shape(
    json: &Value,
) -> Result<ValueMatchArmShape<'_>, ScalarPayloadIssue> {
    let object = as_object(json, "value-match arm")?;
    reject_unexpected_fields(
        object,
        &[
            "label",
            "labelSpan",
            "binder",
            "binderSpan",
            "binderId",
            "binderType",
            "expression",
        ],
        "value-match arm",
    )?;
    let label = require_field(object, "label", "value-match arm")?
        .as_str()
        .filter(|value| !value.is_empty())
        .ok_or_else(|| {
            issue(
                Code::InvalidFieldType,
                "value-match arm \"label\" must be a non-empty string",
            )
        })?
        .to_owned();
    let label_span = decode_span(
        require_field(object, "labelSpan", "value-match arm")?,
        "value-match arm labelSpan",
    )?;
    let binder = optional_string_field(object, "binder", "value-match arm binder")?;
    let binder_span = optional_field(object, "binderSpan")
        .map(|value| decode_span(value, "value-match arm binderSpan"))
        .transpose()?;
    let binder_id = optional_string_field(object, "binderId", "value-match arm binderId")?;
    let binder_type = optional_field(object, "binderType")
        .map(decode_scalar_type)
        .transpose()?;
    let expression = require_field(object, "expression", "value-match arm")?;
    Ok(ValueMatchArmShape {
        label,
        label_span,
        binder,
        binder_span,
        binder_id,
        binder_type,
        expression,
    })
}

/// A `call` target is already resolved by TypeScript. Rust validates its
/// closed wire shape and stores the resolved builtin identity without using
/// the call node's source `name` to dispatch anything.
fn decode_call_target(json: &Value) -> Result<TypedScalarCallTarget, ScalarPayloadIssue> {
    let object = as_object(json, "call target")?;
    reject_unexpected_fields(object, &["kind", "name"], "call target")?;
    let kind = require_field(object, "kind", "call target")?
        .as_str()
        .ok_or_else(|| {
            issue(
                Code::InvalidFieldType,
                "call target \"kind\" must be a string",
            )
        })?;
    if kind != "builtin" {
        return Err(issue(
            Code::UnknownKind,
            format!("unknown call target kind \"{kind}\""),
        ));
    }
    let name = require_field(object, "name", "call target")?
        .as_str()
        .ok_or_else(|| {
            issue(
                Code::InvalidFieldType,
                "call target \"name\" must be a string",
            )
        })?;
    let builtin = BuiltinFunctionName::from_wire_name(name).ok_or_else(|| {
        issue(
            Code::UnknownKind,
            format!("unknown builtin function name \"{name}\""),
        )
    })?;
    Ok(TypedScalarCallTarget::Builtin(builtin))
}

#[allow(clippy::large_enum_variant)]
pub(crate) enum CallArgumentShape<'a> {
    Scalar {
        expression: &'a Value,
    },
    GeometryReference {
        expected_geometry_type: GeometryInterfaceType,
        target: Option<ScalarExpressionResolvedGeometryTarget>,
    },
    GeometryEndpoint {
        endpoint_key: super::types::GeometryEndpointKey,
        target: Option<ScalarExpressionResolvedGeometryTarget>,
    },
    GeometryCollectionArgument {
        endpoint_key: Option<super::types::GeometryEndpointKey>,
        expected_geometry_type: GeometryInterfaceType,
        collection_value_id: String,
        collection_length: Option<f64>,
        target_source_order: f64,
        stage_path: Option<Vec<String>>,
        index: &'a Value,
    },
}

struct GeometryCollectionArgumentShape<'a> {
    collection_value_id: String,
    collection_length: Option<f64>,
    target_source_order: f64,
    stage_path: Option<Vec<String>>,
    index: &'a Value,
}

fn decode_geometry_interface_type(
    json: &Value,
    context: &str,
) -> Result<GeometryInterfaceType, ScalarPayloadIssue> {
    let name = json.as_str().ok_or_else(|| {
        issue(
            Code::InvalidFieldType,
            format!("{context} must be a string"),
        )
    })?;
    GeometryInterfaceType::from_wire_name(name).ok_or_else(|| {
        issue(
            Code::UnknownKind,
            format!("unknown geometry interface type \"{name}\""),
        )
    })
}

pub(crate) fn decode_geometry_target_payload(
    json: &Value,
) -> Result<Option<ScalarExpressionResolvedGeometryTarget>, ScalarPayloadIssue> {
    if json.is_null() {
        return Ok(None);
    }
    let object = as_object(json, "geometry reference target")?;
    // This is the single wire authority for all resolved geometry targets.
    // A target's declared variant must agree with the identities consumed by
    // the runtime (binder, immutable occurrence, generated template, drawable).
    // The omitted discriminator is the original ordinary drawable format.
    let kind = match object.get("kind") {
        None => "drawable",
        Some(value) => value.as_str().ok_or_else(|| {
            issue(
                Code::InvalidFieldType,
                "geometry reference target kind must be a string",
            )
        })?,
    };
    let extra_fields: &[&str] = match kind {
        "drawable" => &[],
        "geometryValue" => &["occurrence"],
        "geometryValueForBinder" => &["binderId"],
        "geometryCarry" => &["bindingId"],
        "forGroupOccurrence" => &["templateElementId", "targetSourceOrder", "index"],
        "loopMemberGeometry" => &["source", "runtime", "index"],
        _ => {
            return Err(issue(
                Code::UnknownKind,
                format!("unknown geometry reference target kind {kind:?}"),
            ))
        }
    };
    let mut fields = vec![
        "kind",
        "statementId",
        "statementIndex",
        "geometryType",
        "pointKey",
        "stagePath",
    ];
    fields.extend_from_slice(extra_fields);
    reject_unexpected_fields(object, &fields, "geometry reference target")?;
    let geometry_value_occurrence = match object.get("occurrence") {
        None | Some(Value::Null) => None,
        Some(value) => {
            let occurrence = as_object(value, "geometry reference target occurrence")?;
            reject_unexpected_fields(
                occurrence,
                &[
                    "sourceStatementId",
                    "instancePath",
                    "mappedMemberIndex",
                    "runtimeGeneration",
                ],
                "geometry reference target occurrence",
            )?;
            let source_statement_id = require_field(
                occurrence,
                "sourceStatementId",
                "geometry reference target occurrence",
            )?
            .as_str()
            .filter(|value| !value.is_empty())
            .ok_or_else(|| issue(Code::InvalidFieldType, "geometry reference target occurrence sourceStatementId must be a non-empty string"))?
            .to_owned();
            let instance_path = require_field(
                occurrence,
                "instancePath",
                "geometry reference target occurrence",
            )?
            .as_array()
            .ok_or_else(|| issue(Code::InvalidFieldType, "geometry reference target occurrence instancePath must be an array"))?
            .iter()
            .map(|item| {
                item.as_str()
                    .filter(|value| !value.is_empty())
                    .map(ToOwned::to_owned)
                    .ok_or_else(|| issue(Code::InvalidFieldType, "geometry reference target occurrence instancePath must contain non-empty strings"))
            })
            .collect::<Result<Vec<_>, _>>()?;
            let mapped_member_index = occurrence
                .get("mappedMemberIndex")
                .and_then(Value::as_u64)
                .map(|value| {
                    usize::try_from(value).map_err(|_| {
                        issue(
                            Code::InvalidFieldType,
                            "geometry reference target occurrence mappedMemberIndex is too large",
                        )
                    })
                })
                .transpose()?;
            let runtime_generation = occurrence
                .get("runtimeGeneration")
                .and_then(Value::as_u64)
                .map(|value| {
                    usize::try_from(value).map_err(|_| {
                        issue(
                            Code::InvalidFieldType,
                            "geometry reference target occurrence runtimeGeneration is too large",
                        )
                    })
                })
                .transpose()?;
            Some(GeometryValueOccurrence {
                source_statement_id,
                instance_path,
                mapped_member_index,
                runtime_generation,
            })
        }
    };
    if kind == "geometryValue" && geometry_value_occurrence.is_none() {
        return Err(issue(
            Code::InvalidFieldType,
            "geometryValue target requires an occurrence",
        ));
    }
    let geometry_value_binder_id = match kind {
        "drawable" => None,
        "geometryValue" => None,
        "forGroupOccurrence" | "loopMemberGeometry" => None,
        "geometryValueForBinder" => Some(
            require_field(object, "binderId", "geometry reference target")?
                .as_str()
                .filter(|value| !value.is_empty())
                .ok_or_else(|| {
                    issue(
                        Code::InvalidFieldType,
                        "geometry reference target binderId must be a non-empty string",
                    )
                })?
                .to_owned(),
        ),
        "geometryCarry" => Some(
            require_field(object, "bindingId", "geometry reference target")?
                .as_str()
                .filter(|value| !value.is_empty())
                .ok_or_else(|| {
                    issue(
                        Code::InvalidFieldType,
                        "geometry reference target bindingId must be a non-empty string",
                    )
                })?
                .to_owned(),
        ),
        _ => {
            return Err(issue(
                Code::UnknownKind,
                format!("unknown geometry reference target kind \"{kind}\""),
            ))
        }
    };
    let for_group_template_element_id = match object.get("templateElementId") {
        None | Some(Value::Null) => None,
        Some(value) => Some(
            value
                .as_str()
                .filter(|value| !value.is_empty())
                .ok_or_else(|| {
                    issue(
                        Code::InvalidFieldType,
                        "geometry reference target templateElementId must be a non-empty string",
                    )
                })?
                .to_owned(),
        ),
    };
    let for_group_target_source_order = match object.get("targetSourceOrder") {
        None | Some(Value::Null) => None,
        Some(value) => Some(
            value
                .as_f64()
                .filter(|value| value.is_finite())
                .ok_or_else(|| {
                    issue(
                        Code::InvalidFieldType,
                        "geometry reference target targetSourceOrder must be a finite number",
                    )
                })?,
        ),
    };
    let for_group_index = match object.get("index") {
        None | Some(Value::Null) => None,
        Some(value) => Some(std::sync::Arc::new(
            super::expression_payload::validate_typed_expression_payload(value).map_err(
                |payload_issue| {
                    issue(
                        Code::InvalidFieldType,
                        format!("geometry reference target index is invalid: {payload_issue:?}"),
                    )
                },
            )?,
        )),
    };
    if kind != "forGroupOccurrence" {
        if for_group_template_element_id.is_some()
            || for_group_target_source_order.is_some()
            || (for_group_index.is_some() && kind != "loopMemberGeometry")
        {
            return Err(issue(
                Code::LiteralTypeMismatch,
                "forGroup occurrence fields require a forGroupOccurrence target",
            ));
        }
    } else if for_group_template_element_id.is_none() || for_group_target_source_order.is_none() {
        return Err(issue(
            Code::InvalidFieldType,
            "forGroupOccurrence target requires templateElementId and targetSourceOrder",
        ));
    }
    let statement_id = require_field(object, "statementId", "geometry reference target")?
        .as_str()
        .filter(|value| !value.is_empty())
        .ok_or_else(|| {
            issue(
                Code::InvalidFieldType,
                "geometry reference target \"statementId\" must be a non-empty string",
            )
        })?
        .to_owned();
    let statement_index = require_field(object, "statementIndex", "geometry reference target")?
        .as_f64()
        .filter(|value| value.is_finite() && *value >= 0.0)
        .ok_or_else(|| {
            issue(
                Code::InvalidFieldType,
                "geometry reference target \"statementIndex\" must be a non-negative finite number",
            )
        })?;
    let geometry_type = decode_geometry_interface_type(
        require_field(object, "geometryType", "geometry reference target")?,
        "geometry reference target \"geometryType\"",
    )?;
    let point_key = match object.get("pointKey") {
        None => None,
        Some(value) => {
            let point_key = value.as_str().ok_or_else(|| {
                issue(
                    Code::InvalidFieldType,
                    "geometry reference target \"pointKey\" must be a non-empty string",
                )
            })?;
            if point_key.is_empty()
                || point_key == "intermediate:"
                || point_key.chars().any(char::is_whitespace)
            {
                return Err(issue(
                    Code::InvalidFieldType,
                    "geometry reference target \"pointKey\" is malformed",
                ));
            }
            Some(point_key.to_owned())
        }
    };
    let stage_path = decode_stage_path(
        object.get("stagePath"),
        "geometry reference target stagePath",
    )?;
    let loop_member = if kind == "loopMemberGeometry" {
        use super::super::loop_member_runtime::{LoopMemberProjection, LoopMemberRuntimeTarget};
        let source = require_field(object, "source", "loop member geometry target")?;
        let runtime = require_field(object, "runtime", "loop member geometry target")?;
        let invalid = |message| issue(Code::InvalidFieldType, message);
        let projection = LoopMemberProjection::decode(source).map_err(invalid)?;
        let runtime = LoopMemberRuntimeTarget::decode(runtime).map_err(invalid)?;
        if stage_path.is_some()
            || projection.geometry_property.is_some()
            || point_key.is_some()
            || for_group_index.as_deref().is_some_and(|index| {
                super::expression_evaluator::static_expression_type(index)
                    != Some(ScalarType::Number)
            })
        {
            return Err(issue(
                Code::LiteralTypeMismatch,
                "invalid loop-member geometry read",
            ));
        }
        Some(Box::new((runtime, projection)))
    } else {
        None
    };
    Ok(Some(ScalarExpressionResolvedGeometryTarget {
        statement_id,
        statement_index,
        geometry_type,
        point_key,
        stage_path,
        geometry_value_occurrence,
        geometry_value_binder_id,
        for_group_template_element_id,
        for_group_target_source_order,
        for_group_index,
        loop_member,
    }))
}

fn decode_geometry_collection_endpoint_target(
    json: &Value,
    expected_geometry_type: GeometryInterfaceType,
) -> Result<GeometryCollectionArgumentShape<'_>, ScalarPayloadIssue> {
    decode_geometry_collection_member_shape(json, expected_geometry_type, false)
}

fn decode_geometry_collection_member_shape(
    json: &Value,
    expected_geometry_type: GeometryInterfaceType,
    carry_point_member: bool,
) -> Result<GeometryCollectionArgumentShape<'_>, ScalarPayloadIssue> {
    let object = as_object(json, "geometry collection endpoint target")?;
    reject_unexpected_fields(
        object,
        &[
            "kind",
            "statementId",
            "statementIndex",
            "geometryType",
            "pointKey",
            "stagePath",
            "collectionValueId",
            "collectionLength",
            "targetSourceOrder",
            "index",
        ],
        "geometry collection endpoint target",
    )?;
    let kind = require_field(object, "kind", "geometry collection endpoint target")?.as_str();
    if kind != Some("geometryCollectionIndex") {
        return Err(issue(
            Code::LiteralTypeMismatch,
            "geometry collection endpoint target kind must be geometryCollectionIndex",
        ));
    }
    require_field(object, "statementId", "geometry collection endpoint target")?
        .as_str()
        .filter(|value| !value.is_empty())
        .ok_or_else(|| {
            issue(
                Code::InvalidFieldType,
                "geometry collection endpoint statementId must be a non-empty string",
            )
        })?;
    require_field(
        object,
        "statementIndex",
        "geometry collection endpoint target",
    )?
    .as_f64()
    .filter(|value| value.is_finite())
    .ok_or_else(|| {
        issue(
            Code::InvalidFieldType,
            "geometry collection endpoint statementIndex must be finite",
        )
    })?;
    if decode_geometry_interface_type(
        require_field(
            object,
            "geometryType",
            "geometry collection endpoint target",
        )?,
        "geometry collection endpoint geometryType",
    )? != expected_geometry_type
    {
        return Err(issue(
            Code::InvalidFieldType,
            "geometry collection endpoint geometryType must be path",
        ));
    }
    if !carry_point_member && object.get("pointKey").is_some_and(|value| !value.is_null()) {
        return Err(issue(
            Code::InvalidFieldType,
            "geometry collection endpoint target cannot select a pointKey",
        ));
    }
    let collection_value_id = require_field(
        object,
        "collectionValueId",
        "geometry collection endpoint target",
    )?
    .as_str()
    .filter(|value| !value.is_empty())
    .ok_or_else(|| {
        issue(
            Code::InvalidFieldType,
            "geometry collection endpoint collectionValueId must be a non-empty string",
        )
    })?
    .to_owned();
    let collection_length = decode_optional_length(
        object,
        "collectionLength",
        "geometry collection endpoint collectionLength",
    )?;
    let target_source_order = require_field(
        object,
        "targetSourceOrder",
        "geometry collection endpoint target",
    )?
    .as_f64()
    .filter(|value| value.is_finite())
    .ok_or_else(|| {
        issue(
            Code::InvalidFieldType,
            "geometry collection endpoint targetSourceOrder must be finite",
        )
    })?;
    let index = require_field(object, "index", "geometry collection endpoint target")?;
    let index_object = as_object(index, "geometry collection endpoint index")?;
    if decode_nullable_scalar_type(require_field(
        index_object,
        "type",
        "geometry collection endpoint index",
    )?)? != Some(ScalarType::Number)
    {
        return Err(issue(
            Code::LiteralTypeMismatch,
            "geometry collection endpoint index must have static number type",
        ));
    }
    let stage_path = decode_stage_path(
        object.get("stagePath"),
        "geometry collection endpoint stagePath",
    )?;
    Ok(GeometryCollectionArgumentShape {
        collection_value_id,
        collection_length,
        target_source_order,
        stage_path,
        index,
    })
}

/// A scalar point carry may select a point member or an explicit path
/// endpoint. This does not authorize pointKey on the builtin wrapper.
pub(crate) fn decode_geometry_carry_collection_target(
    json: &Value,
) -> Result<crate::evaluation::types::GeometryInputTarget, ScalarPayloadIssue> {
    use crate::evaluation::types::{CollectionPointKey, GeometryInputTarget};
    let object = as_object(json, "geometry carry collection target")?;
    let geometry_type = decode_geometry_interface_type(
        require_field(object, "geometryType", "geometry carry collection target")?,
        "geometry carry collection target geometryType",
    )?;
    let point_key = match (geometry_type, object.get("pointKey")) {
        (GeometryInterfaceType::Point, None) => None,
        (GeometryInterfaceType::Line | GeometryInterfaceType::Path, Some(key))
            if key.as_str() == Some("start") =>
        {
            Some(CollectionPointKey::Start)
        }
        (GeometryInterfaceType::Line | GeometryInterfaceType::Path, Some(key))
            if key.as_str() == Some("end") =>
        {
            Some(CollectionPointKey::End)
        }
        _ => {
            return Err(issue(
                Code::InvalidFieldType,
                "invalid point carry collection selector",
            ))
        }
    };
    let shape = decode_geometry_collection_member_shape(json, geometry_type, true)?;
    if object.contains_key("stagePath")
        || object.get("statementId").and_then(Value::as_str)
            != Some(shape.collection_value_id.as_str())
        || object.get("statementIndex").and_then(Value::as_f64) != Some(shape.target_source_order)
    {
        return Err(issue(
            Code::InvalidFieldType,
            "invalid point carry collection owner/order",
        ));
    }
    let index = super::expression_payload::validate_typed_expression_payload(shape.index)?;
    Ok(GeometryInputTarget::CollectionIndex {
        point_key,
        collection_value_id: shape.collection_value_id,
        collection_length: shape.collection_length,
        target_source_order: shape.target_source_order,
        index: Box::new(index),
        members: Vec::new(),
        value: None,
    })
}

fn decode_optional_length(
    object: &Map<String, Value>,
    name: &str,
    context: &str,
) -> Result<Option<f64>, ScalarPayloadIssue> {
    match object.get(name) {
        None | Some(Value::Null) => Ok(None),
        Some(value) => value
            .as_f64()
            .filter(|value| value.is_finite() && value.fract() == 0.0 && *value >= 0.0)
            .map(Some)
            .ok_or_else(|| {
                issue(
                    Code::InvalidFieldType,
                    format!("{context} must be a finite non-negative integer or null"),
                )
            }),
    }
}

fn decode_optional_order(
    object: &Map<String, Value>,
    name: &str,
    context: &str,
) -> Result<f64, ScalarPayloadIssue> {
    require_field(object, name, context)?
        .as_f64()
        .filter(|value| value.is_finite())
        .ok_or_else(|| {
            issue(
                Code::InvalidFieldType,
                format!("{context} must be a finite number"),
            )
        })
}

fn decode_occurrence(
    value: &Value,
    context: &str,
) -> Result<GeometryValueOccurrence, ScalarPayloadIssue> {
    let object = as_object(value, context)?;
    reject_unexpected_fields(
        object,
        &[
            "sourceStatementId",
            "instancePath",
            "mappedMemberIndex",
            "runtimeGeneration",
        ],
        context,
    )?;
    let source_statement_id = require_field(object, "sourceStatementId", context)?
        .as_str()
        .filter(|value| !value.is_empty())
        .ok_or_else(|| {
            issue(
                Code::InvalidFieldType,
                format!("{context} sourceStatementId must be a non-empty string"),
            )
        })?
        .to_owned();
    let instance_path = require_field(object, "instancePath", context)?
        .as_array()
        .ok_or_else(|| {
            issue(
                Code::InvalidFieldType,
                format!("{context} instancePath must be an array"),
            )
        })?
        .iter()
        .map(|item| {
            item.as_str()
                .filter(|value| !value.is_empty())
                .map(ToOwned::to_owned)
                .ok_or_else(|| {
                    issue(
                        Code::InvalidFieldType,
                        format!("{context} instancePath must contain non-empty strings"),
                    )
                })
        })
        .collect::<Result<Vec<_>, _>>()?;
    let mapped_member_index = object
        .get("mappedMemberIndex")
        .and_then(Value::as_u64)
        .map(|value| {
            usize::try_from(value).map_err(|_| {
                issue(
                    Code::InvalidFieldType,
                    format!("{context} mappedMemberIndex is too large"),
                )
            })
        })
        .transpose()?;
    let runtime_generation = object
        .get("runtimeGeneration")
        .and_then(Value::as_u64)
        .map(|value| {
            usize::try_from(value).map_err(|_| {
                issue(
                    Code::InvalidFieldType,
                    format!("{context} runtimeGeneration is too large"),
                )
            })
        })
        .transpose()?;
    Ok(GeometryValueOccurrence {
        source_statement_id,
        instance_path,
        mapped_member_index,
        runtime_generation,
    })
}

fn decode_optional_geometry_property_reference(
    value: &Value,
) -> Result<ScalarExpressionResolvedGeometryProperty, ScalarPayloadIssue> {
    let object = as_object(value, "optional member geometry-property reference")?;
    reject_unexpected_fields(
        object,
        &[
            "kind",
            "elementId",
            "property",
            "stagePath",
            "targetSourceOrder",
            "templateElementId",
            "index",
            "pointKey",
            "occurrence",
            "binderId",
            "collectionValueId",
            "collectionLength",
            "type",
        ],
        "optional member geometry-property reference",
    )?;
    let kind = object
        .get("kind")
        .and_then(Value::as_str)
        .unwrap_or("drawable");
    let property = require_field(
        object,
        "property",
        "optional member geometry-property reference",
    )?
    .as_str()
    .filter(|value| !value.is_empty())
    .ok_or_else(|| {
        issue(
            Code::InvalidFieldType,
            "optional member geometry-property reference property must be a non-empty string",
        )
    })?
    .to_owned();
    let stage_path = decode_stage_path(
        object.get("stagePath"),
        "optional member geometry-property reference stagePath",
    )?;
    let r#type = decode_scalar_type(require_field(
        object,
        "type",
        "optional member geometry-property reference",
    )?)?;
    let point_key = match object.get("pointKey") {
        None | Some(Value::Null) => None,
        Some(value) => Some(
            value
                .as_str()
                .filter(|value| !value.is_empty())
                .ok_or_else(|| issue(Code::InvalidFieldType, "optional member geometry-property reference pointKey must be a non-empty string"))?
                .to_owned(),
        ),
    };
    match kind {
        "drawable" => Ok(ScalarExpressionResolvedGeometryProperty::Drawable {
            element_id: require_field(object, "elementId", "optional member drawable reference")?
                .as_str()
                .filter(|value| !value.is_empty())
                .ok_or_else(|| issue(Code::InvalidFieldType, "optional member drawable reference elementId must be a non-empty string"))?
                .to_owned(),
            property,
            stage_path,
            target_source_order: decode_optional_order(object, "targetSourceOrder", "optional member drawable reference targetSourceOrder")?,
            r#type,
        }),
        "forGroupOccurrence" => Ok(ScalarExpressionResolvedGeometryProperty::ForGroupOccurrence {
            template_element_id: require_field(object, "templateElementId", "optional member forGroup reference")?
                .as_str()
                .filter(|value| !value.is_empty())
                .ok_or_else(|| issue(Code::InvalidFieldType, "optional member forGroup reference templateElementId must be a non-empty string"))?
                .to_owned(),
            property,
            stage_path,
            target_source_order: decode_optional_order(object, "targetSourceOrder", "optional member forGroup reference targetSourceOrder")?,
            point_key,
            r#type,
        }),
        "geometryValue" => Ok(ScalarExpressionResolvedGeometryProperty::GeometryValue {
            occurrence: decode_occurrence(
                require_field(object, "occurrence", "optional member geometry-value reference")?,
                "optional member geometry-value occurrence",
            )?,
            property,
            stage_path,
            point_key,
            target_source_order: decode_optional_order(object, "targetSourceOrder", "optional member geometry-value reference targetSourceOrder")?,
            r#type,
        }),
        "geometryValueForBinder" => Ok(ScalarExpressionResolvedGeometryProperty::GeometryValueForBinder {
            binder_id: require_field(object, "binderId", "optional member binder reference")?
                .as_str()
                .filter(|value| !value.is_empty())
                .ok_or_else(|| issue(Code::InvalidFieldType, "optional member binder reference binderId must be a non-empty string"))?
                .to_owned(),
            property,
            stage_path,
            point_key,
            target_source_order: decode_optional_order(object, "targetSourceOrder", "optional member binder reference targetSourceOrder")?,
            r#type,
        }),
        "collection" => Ok(ScalarExpressionResolvedGeometryProperty::Collection {
            collection_value_id: require_field(object, "collectionValueId", "optional member collection reference")?
                .as_str()
                .filter(|value| !value.is_empty())
                .ok_or_else(|| issue(Code::InvalidFieldType, "optional member collection reference collectionValueId must be a non-empty string"))?
                .to_owned(),
            collection_length: decode_optional_length(object, "collectionLength", "optional member collection reference collectionLength")?,
            target_source_order: decode_optional_order(object, "targetSourceOrder", "optional member collection reference targetSourceOrder")?,
            r#type,
        }),
        other => Err(issue(Code::UnknownKind, format!("unknown optional member geometry-property reference kind \"{other}\""))),
    }
}

fn decode_optional_member_target(
    value: &Value,
) -> Result<ScalarExpressionResolvedOptionalMemberTarget, ScalarPayloadIssue> {
    let object = as_object(value, "optional member target")?;
    let kind = require_field(object, "kind", "optional member target")?
        .as_str()
        .ok_or_else(|| {
            issue(
                Code::InvalidFieldType,
                "optional member target kind must be a string",
            )
        })?;
    match kind {
        "geometryPresence" => {
            reject_unexpected_fields(object, &["kind", "target"], "geometry presence target")?;
            let target = decode_geometry_target_payload(require_field(
                object,
                "target",
                "geometry presence target",
            )?)?
            .ok_or_else(|| {
                issue(
                    Code::InvalidFieldType,
                    "geometry presence target must not be null",
                )
            })?;
            Ok(
                ScalarExpressionResolvedOptionalMemberTarget::GeometryPresence {
                    target: Box::new(target),
                },
            )
        }
        "collectionLength" => {
            reject_unexpected_fields(
                object,
                &[
                    "kind",
                    "collectionValueId",
                    "collectionLength",
                    "targetSourceOrder",
                ],
                "optional collection-length target",
            )?;
            Ok(ScalarExpressionResolvedOptionalMemberTarget::CollectionLength {
                collection_value_id: require_field(object, "collectionValueId", "optional collection-length target")?
                    .as_str()
                    .filter(|value| !value.is_empty())
                    .ok_or_else(|| issue(Code::InvalidFieldType, "optional collection-length target collectionValueId must be a non-empty string"))?
                    .to_owned(),
                collection_length: decode_optional_length(object, "collectionLength", "optional collection-length target collectionLength")?,
                target_source_order: decode_optional_order(object, "targetSourceOrder", "optional collection-length target targetSourceOrder")?,
            })
        }
        "recordField" => {
            reject_unexpected_fields(
                object,
                &[
                    "kind",
                    "collectionValueId",
                    "collectionLength",
                    "targetSourceOrder",
                    "field",
                ],
                "optional record-field target",
            )?;
            let field_object = as_object(
                require_field(object, "field", "optional record-field target")?,
                "optional record-field identity",
            )?;
            reject_unexpected_fields(
                field_object,
                &["recordStatementId", "fieldIndex", "type", "fieldPath"],
                "optional record-field identity",
            )?;
            let field_path = field_object
                .get("fieldPath")
                .map(|value| {
                    value.as_array()
                        .ok_or_else(|| issue(Code::InvalidFieldType, "optional record-field identity fieldPath must be an array"))?
                        .iter()
                        .map(|entry| {
                            let entry = as_object(entry, "optional record-field path entry")?;
                            reject_unexpected_fields(entry, &["recordStatementId", "fieldIndex"], "optional record-field path entry")?;
                            let statement_id = require_field(entry, "recordStatementId", "optional record-field path entry")?
                                .as_str()
                                .filter(|value| !value.is_empty())
                                .ok_or_else(|| issue(Code::InvalidFieldType, "optional record-field path recordStatementId must be a non-empty string"))?
                                .to_owned();
                            let field_index = require_field(entry, "fieldIndex", "optional record-field path entry")?
                                .as_u64()
                                .ok_or_else(|| issue(Code::InvalidFieldType, "optional record-field path fieldIndex must be an unsigned integer"))?;
                            Ok((statement_id, usize::try_from(field_index).map_err(|_| issue(Code::InvalidFieldType, "optional record-field path fieldIndex is too large"))?))
                        })
                        .collect::<Result<Vec<_>, ScalarPayloadIssue>>()
                })
                .transpose()?
                .unwrap_or_default();
            Ok(ScalarExpressionResolvedOptionalMemberTarget::RecordField {
                collection_value_id: require_field(object, "collectionValueId", "optional record-field target")?
                    .as_str()
                    .filter(|value| !value.is_empty())
                    .ok_or_else(|| issue(Code::InvalidFieldType, "optional record-field target collectionValueId must be a non-empty string"))?
                    .to_owned(),
                collection_length: decode_optional_length(object, "collectionLength", "optional record-field target collectionLength")?,
                target_source_order: decode_optional_order(object, "targetSourceOrder", "optional record-field target targetSourceOrder")?,
                field: ScalarExpressionRecordFieldTarget {
                    record_statement_id: require_field(field_object, "recordStatementId", "optional record-field identity")?
                        .as_str()
                        .filter(|value| !value.is_empty())
                        .ok_or_else(|| issue(Code::InvalidFieldType, "optional record-field identity recordStatementId must be a non-empty string"))?
                        .to_owned(),
                    field_index: usize::try_from(require_field(field_object, "fieldIndex", "optional record-field identity")?
                        .as_u64()
                        .ok_or_else(|| issue(Code::InvalidFieldType, "optional record-field identity fieldIndex must be an unsigned integer"))?)
                        .map_err(|_| issue(Code::InvalidFieldType, "optional record-field identity fieldIndex is too large"))?,
                    r#type: decode_scalar_type(require_field(field_object, "type", "optional record-field identity")?)?,
                    field_path,
                },
            })
        }
        "geometryProperty" => {
            reject_unexpected_fields(
                object,
                &["kind", "reference", "receiver"],
                "optional geometry-property target",
            )?;
            let receiver_object = as_object(
                require_field(object, "receiver", "optional geometry-property target")?,
                "optional geometry-property receiver",
            )?;
            let receiver_kind = require_field(
                receiver_object,
                "kind",
                "optional geometry-property receiver",
            )?
            .as_str()
            .ok_or_else(|| {
                issue(
                    Code::InvalidFieldType,
                    "optional geometry-property receiver kind must be a string",
                )
            })?;
            let receiver = match receiver_kind {
                "collection" => {
                    reject_unexpected_fields(
                        receiver_object,
                        &[
                            "kind",
                            "collectionValueId",
                            "collectionLength",
                            "targetSourceOrder",
                        ],
                        "optional geometry-property collection receiver",
                    )?;
                    ScalarExpressionOptionalMemberReceiver::Collection {
                        collection_value_id: require_field(receiver_object, "collectionValueId", "optional geometry-property collection receiver")?
                            .as_str()
                            .filter(|value| !value.is_empty())
                            .ok_or_else(|| issue(Code::InvalidFieldType, "optional geometry-property collection receiver collectionValueId must be a non-empty string"))?
                            .to_owned(),
                        collection_length: decode_optional_length(receiver_object, "collectionLength", "optional geometry-property collection receiver collectionLength")?,
                        target_source_order: decode_optional_order(receiver_object, "targetSourceOrder", "optional geometry-property collection receiver targetSourceOrder")?,
                    }
                }
                "geometryValue" => {
                    reject_unexpected_fields(
                        receiver_object,
                        &["kind", "target"],
                        "optional geometry-value receiver",
                    )?;
                    ScalarExpressionOptionalMemberReceiver::GeometryValue(
                        decode_geometry_target_payload(require_field(
                            receiver_object,
                            "target",
                            "optional geometry-value receiver",
                        )?)?
                        .ok_or_else(|| {
                            issue(
                                Code::InvalidFieldType,
                                "optional geometry-value receiver target must not be null",
                            )
                        })?,
                    )
                }
                other => {
                    return Err(issue(
                        Code::UnknownKind,
                        format!("unknown optional geometry-property receiver kind \"{other}\""),
                    ))
                }
            };
            Ok(
                ScalarExpressionResolvedOptionalMemberTarget::GeometryProperty {
                    reference: decode_optional_geometry_property_reference(require_field(
                        object,
                        "reference",
                        "optional geometry-property target",
                    )?)?,
                    receiver: Box::new(receiver),
                },
            )
        }
        other => Err(issue(
            Code::UnknownKind,
            format!("unknown optional member target kind \"{other}\""),
        )),
    }
}

pub(crate) fn decode_optional_member(
    object: &Map<String, Value>,
) -> Result<TypedScalarExpression, ScalarPayloadIssue> {
    reject_unexpected_fields(
        object,
        &[
            "kind",
            "span",
            "receiverSpan",
            "operatorSpan",
            "memberSpan",
            "member",
            "target",
            "type",
        ],
        "optional member node",
    )?;
    let target = match object.get("target") {
        None | Some(Value::Null) => None,
        Some(value) => Some(decode_optional_member_target(value)?),
    };
    Ok(TypedScalarExpression::OptionalMember {
        span: decode_span(
            require_field(object, "span", "optional member node")?,
            "optional member node span",
        )?,
        receiver_span: decode_span(
            require_field(object, "receiverSpan", "optional member node")?,
            "optional member node receiverSpan",
        )?,
        operator_span: decode_span(
            require_field(object, "operatorSpan", "optional member node")?,
            "optional member node operatorSpan",
        )?,
        member_span: decode_span(
            require_field(object, "memberSpan", "optional member node")?,
            "optional member node memberSpan",
        )?,
        member: require_field(object, "member", "optional member node")?
            .as_str()
            .filter(|value| !value.is_empty())
            .ok_or_else(|| {
                issue(
                    Code::InvalidFieldType,
                    "optional member node member must be a non-empty string",
                )
            })?
            .to_owned(),
        target,
        r#type: decode_nullable_scalar_type(require_field(
            object,
            "type",
            "optional member node",
        )?)?,
    })
}

pub(crate) fn decode_call_argument_shape(
    json: &Value,
) -> Result<CallArgumentShape<'_>, ScalarPayloadIssue> {
    let object = as_object(json, "builtin call argument")?;
    let kind = require_field(object, "kind", "builtin call argument")?
        .as_str()
        .ok_or_else(|| {
            issue(
                Code::InvalidFieldType,
                "builtin call argument \"kind\" must be a string",
            )
        })?;
    match kind {
        "scalar" => {
            reject_unexpected_fields(object, &["kind", "expression"], "scalar call argument")?;
            Ok(CallArgumentShape::Scalar {
                expression: require_field(object, "expression", "scalar call argument")?,
            })
        }
        "geometryReference" => {
            reject_unexpected_fields(
                object,
                &["kind", "expectedGeometryType", "target"],
                "geometry call argument",
            )?;
            let expected_geometry_type = decode_geometry_interface_type(
                require_field(object, "expectedGeometryType", "geometry call argument")?,
                "geometry call argument \"expectedGeometryType\"",
            )?;
            let target_value = require_field(object, "target", "geometry call argument")?;
            if target_value.get("kind").and_then(Value::as_str) == Some("geometryCollectionIndex") {
                let target = decode_geometry_collection_endpoint_target(
                    target_value,
                    expected_geometry_type,
                )?;
                return Ok(CallArgumentShape::GeometryCollectionArgument {
                    endpoint_key: None,
                    expected_geometry_type,
                    collection_value_id: target.collection_value_id,
                    collection_length: target.collection_length,
                    target_source_order: target.target_source_order,
                    stage_path: target.stage_path,
                    index: target.index,
                });
            }
            let target = decode_geometry_target_payload(target_value)?;
            Ok(CallArgumentShape::GeometryReference {
                expected_geometry_type,
                target,
            })
        }
        "geometryEndpoint" => {
            reject_unexpected_fields(
                object,
                &["kind", "endpointKey", "target"],
                "geometry endpoint call argument",
            )?;
            let endpoint_key =
                require_field(object, "endpointKey", "geometry endpoint call argument")?
                    .as_str()
                    .and_then(super::types::GeometryEndpointKey::from_wire_name)
                    .ok_or_else(|| {
                        issue(
                            Code::InvalidFieldType,
                            "geometry endpoint call argument endpointKey must be start or end",
                        )
                    })?;
            let target_value = require_field(object, "target", "geometry endpoint call argument")?;
            if target_value
                .as_object()
                .and_then(|target| target.get("kind"))
                .and_then(Value::as_str)
                == Some("geometryCollectionIndex")
            {
                let target = decode_geometry_collection_endpoint_target(
                    target_value,
                    GeometryInterfaceType::Path,
                )?;
                Ok(CallArgumentShape::GeometryCollectionArgument {
                    endpoint_key: Some(endpoint_key),
                    expected_geometry_type: GeometryInterfaceType::Path,
                    collection_value_id: target.collection_value_id,
                    collection_length: target.collection_length,
                    target_source_order: target.target_source_order,
                    stage_path: target.stage_path,
                    index: target.index,
                })
            } else {
                let target = decode_geometry_target_payload(target_value)?;
                Ok(CallArgumentShape::GeometryEndpoint {
                    endpoint_key,
                    target,
                })
            }
        }
        other => Err(issue(
            Code::UnknownKind,
            format!("unknown builtin call argument kind \"{other}\""),
        )),
    }
}

pub(crate) fn validate_call_argument_shapes(
    target: TypedScalarCallTarget,
    arguments: &[CallArgumentShape<'_>],
    r#type: Option<&ScalarType>,
) -> Result<(), ScalarPayloadIssue> {
    let Some(_) = r#type else {
        return Ok(());
    };
    let TypedScalarCallTarget::Builtin(name) = target;
    let signatures = name.argument_signatures();
    let signature = signatures
        .iter()
        .find(|signature| signature.len() == arguments.len())
        .copied();
    let Some(signature) = signature else {
        return Err(issue(
            Code::InvalidBuiltinArgument,
            format!("builtin {name:?} received an invalid argument count"),
        ));
    };
    for (expected, argument) in signature.iter().zip(arguments) {
        match (expected, argument) {
            (BuiltinArgumentType::Scalar, CallArgumentShape::Scalar { .. }) => {}
            (
                BuiltinArgumentType::Geometry(expected_geometry_type),
                CallArgumentShape::GeometryReference {
                    expected_geometry_type: argument_expected_geometry_type,
                    target: Some(target),
                },
            ) if expected_geometry_type == argument_expected_geometry_type
                && (target.geometry_type == *expected_geometry_type
                    || (*expected_geometry_type == GeometryInterfaceType::Path
                        && target.geometry_type == GeometryInterfaceType::Line))
                && (target.point_key.is_none()
                    || target.geometry_type == GeometryInterfaceType::Point) => {}
            (
                BuiltinArgumentType::GeometryEndpoint,
                CallArgumentShape::GeometryEndpoint {
                    target: Some(target),
                    ..
                },
            ) if target.geometry_type == GeometryInterfaceType::Path
                && target.point_key.is_none() => {}
            (
                BuiltinArgumentType::GeometryEndpoint,
                CallArgumentShape::GeometryCollectionArgument {
                    endpoint_key: Some(_),
                    ..
                },
            ) => {}
            (
                BuiltinArgumentType::Geometry(expected),
                CallArgumentShape::GeometryCollectionArgument {
                    expected_geometry_type,
                    endpoint_key: None,
                    ..
                },
            ) if expected == expected_geometry_type => {}
            _ => {
                return Err(issue(
                    Code::InvalidBuiltinArgument,
                    format!("builtin {name:?} received an invalid argument shape"),
                ))
            }
        }
    }
    Ok(())
}

/// Project ordinary stages from the same validated target identities consumed
/// by runtime geometry resolution. No raw tag excludes a target from the proof
/// census: all geometry arguments pass the canonical decoder, and only an
/// actual drawable identity (no binder, immutable occurrence or generated
/// template identities) contributes the ordinary stage.
pub(crate) fn ordinary_drawable_call_stages(
    json: &Value,
) -> Result<Vec<(String, Vec<String>)>, ScalarPayloadIssue> {
    if json
        .get("args")
        .and_then(Value::as_array)
        .is_some_and(|args| {
            args.iter()
                .all(|arg| arg.get("kind").and_then(Value::as_str) == Some("scalar"))
        })
    {
        return Ok(Vec::new());
    }
    let call = validate_call_shape(as_object(json, "call node")?)?;
    let arguments = call
        .args
        .iter()
        .map(decode_call_argument_shape)
        .collect::<Result<Vec<_>, _>>()?;
    validate_call_argument_shapes(call.target, &arguments, call.r#type.as_ref())?;
    if call.r#type.is_none() {
        return Ok(Vec::new());
    }
    Ok(arguments
        .into_iter()
        .filter_map(|argument| {
            let target = match argument {
                CallArgumentShape::GeometryReference {
                    target: Some(target),
                    ..
                }
                | CallArgumentShape::GeometryEndpoint {
                    target: Some(target),
                    ..
                } => target,
                _ => return None,
            };
            // The canonical decoder makes these identities mutually exclusive and
            // requires the identity belonging to each non-drawable variant.
            if target.geometry_value_occurrence.is_some()
                || target.geometry_value_binder_id.is_some()
                || target.for_group_template_element_id.is_some()
                || target.for_group_target_source_order.is_some()
                || target.for_group_index.is_some()
                || target.loop_member.is_some()
            {
                return None;
            }
            Some((
                target.statement_id,
                target.stage_path.unwrap_or_else(|| vec!["final".into()]),
            ))
        })
        .collect())
}

/// A `call` node's own fields, validated - `args` are borrowed references to
/// still-undecoded child JSON values for the iterative expression decoder.
pub(crate) struct CallShape<'a> {
    pub(crate) span: ScalarSpan,
    pub(crate) name_span: ScalarSpan,
    pub(crate) name: String,
    pub(crate) target: TypedScalarCallTarget,
    pub(crate) args: &'a [Value],
    pub(crate) r#type: Option<ScalarType>,
}

pub(crate) fn validate_call_shape(
    object: &Map<String, Value>,
) -> Result<CallShape<'_>, ScalarPayloadIssue> {
    reject_unexpected_fields(
        object,
        &["kind", "span", "nameSpan", "name", "target", "args", "type"],
        "call node",
    )?;
    let span = decode_span(
        require_field(object, "span", "call node")?,
        "call node span",
    )?;
    let name_span = decode_span(
        require_field(object, "nameSpan", "call node")?,
        "call node nameSpan",
    )?;
    let name = require_field(object, "name", "call node")?
        .as_str()
        .filter(|value| !value.is_empty())
        .ok_or_else(|| {
            issue(
                Code::InvalidFieldType,
                "call node \"name\" must be a non-empty string",
            )
        })?
        .to_owned();
    let target = decode_call_target(require_field(object, "target", "call node")?)?;
    let args = require_field(object, "args", "call node")?
        .as_array()
        .ok_or_else(|| {
            issue(
                Code::InvalidFieldType,
                "call node \"args\" must be an array",
            )
        })?;
    let r#type = decode_nullable_scalar_type(require_field(object, "type", "call node")?)?;
    Ok(CallShape {
        span,
        name_span,
        name,
        target,
        args,
        r#type,
    })
}
