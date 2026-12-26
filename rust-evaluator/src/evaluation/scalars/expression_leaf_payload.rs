//! Decoders for the leaf/non-recursive parts of a `TypedScalarExpression`
//! node: spans, operators, and the four leaf node kinds (`numberLiteral`/
//! `stringLiteral`/`booleanLiteral`/`choiceLiteral`) plus `reference`
//! (which carries no child nodes either). Shape validation for the three
//! recursive node kinds (`unary`/`binary`/`group` - their own fields, not
//! their children) lives in `expression_shape_payload.rs`, which reuses
//! the span/operator/nullable-type decoders defined here. Split out of
//! `expression_payload.rs` to keep that file focused on the iterative
//! traversal itself (the depth/node-count guards and the explicit work
//! stack) - see that module's doc comment for the overall scope.

use serde_json::{Map, Value};

use super::issue::{ScalarPayloadIssue, ScalarPayloadIssueCode as Code};
use super::json_helpers::{as_object, issue, reject_unexpected_fields, require_field};
use super::scalar_payload::decode_scalar_type;
use super::types::{
    GeometryInterfaceType, ScalarBinaryOperator, ScalarSpan, ScalarType, ScalarUnaryOperator,
    TypedScalarExpression,
};
use crate::evaluation::types::GeometryValueOccurrence;

pub(crate) fn decode_stage_path(
    json: Option<&Value>,
    context: &str,
) -> Result<Option<Vec<String>>, ScalarPayloadIssue> {
    let Some(json) = json else { return Ok(None) };
    if json.is_null() {
        return Ok(None);
    }
    let path = json.as_array().ok_or_else(|| {
        issue(
            Code::InvalidFieldType,
            format!("{context} must be an array"),
        )
    })?;
    let mut result = Vec::with_capacity(path.len());
    for part in path {
        result.push(
            part.as_str()
                .filter(|value| !value.is_empty())
                .ok_or_else(|| {
                    issue(
                        Code::InvalidFieldType,
                        format!("{context} must contain non-empty strings"),
                    )
                })?
                .to_owned(),
        );
    }
    Ok(Some(result))
}

pub(crate) fn decode_span(json: &Value, context: &str) -> Result<ScalarSpan, ScalarPayloadIssue> {
    let object = as_object(json, context)?;
    reject_unexpected_fields(object, &["start", "end"], context)?;
    let start = require_field(object, "start", context)?
        .as_u64()
        .ok_or_else(|| {
            issue(
                Code::InvalidSpan,
                format!("{context} \"start\" must be a non-negative integer"),
            )
        })? as usize;
    let end = require_field(object, "end", context)?
        .as_u64()
        .ok_or_else(|| {
            issue(
                Code::InvalidSpan,
                format!("{context} \"end\" must be a non-negative integer"),
            )
        })? as usize;
    if start > end {
        return Err(issue(
            Code::InvalidSpan,
            format!("{context} start ({start}) must not exceed end ({end})"),
        ));
    }
    Ok(ScalarSpan { start, end })
}

/// A node's `type` field is `ScalarType | null` in TS - unlike
/// `ScalarEvaluation.bindingId` (see `scalar_payload.rs`), an explicit JSON
/// `null` here is a meaningful, valid value (not a shorthand for "absent"),
/// so this always requires the key to be present and only branches on
/// whether its *value* is `null`.
pub(crate) fn decode_nullable_scalar_type(
    json: &Value,
) -> Result<Option<ScalarType>, ScalarPayloadIssue> {
    if json.is_null() {
        Ok(None)
    } else {
        decode_scalar_type(json).map(Some)
    }
}

pub(crate) fn decode_unary_operator(
    json: &Value,
    context: &str,
) -> Result<ScalarUnaryOperator, ScalarPayloadIssue> {
    match json.as_str() {
        Some("!") => Ok(ScalarUnaryOperator::Not),
        Some("-") => Ok(ScalarUnaryOperator::Negate),
        Some("+") => Ok(ScalarUnaryOperator::Plus),
        _ => Err(issue(
            Code::InvalidOperator,
            format!("{context} has an invalid unary operator"),
        )),
    }
}

pub(crate) fn decode_binary_operator(
    json: &Value,
    context: &str,
) -> Result<ScalarBinaryOperator, ScalarPayloadIssue> {
    match json.as_str() {
        Some("??") => Ok(ScalarBinaryOperator::Coalesce),
        Some("||") => Ok(ScalarBinaryOperator::Or),
        Some("&&") => Ok(ScalarBinaryOperator::And),
        Some("==") => Ok(ScalarBinaryOperator::Eq),
        Some("!=") => Ok(ScalarBinaryOperator::NotEq),
        Some("<") => Ok(ScalarBinaryOperator::Lt),
        Some("<=") => Ok(ScalarBinaryOperator::LtEq),
        Some(">") => Ok(ScalarBinaryOperator::Gt),
        Some(">=") => Ok(ScalarBinaryOperator::GtEq),
        Some("+") => Ok(ScalarBinaryOperator::Add),
        Some("-") => Ok(ScalarBinaryOperator::Sub),
        Some("*") => Ok(ScalarBinaryOperator::Mul),
        Some("/") => Ok(ScalarBinaryOperator::Div),
        Some("%") => Ok(ScalarBinaryOperator::Remainder),
        Some("^") => Ok(ScalarBinaryOperator::Pow),
        _ => Err(issue(
            Code::InvalidOperator,
            format!("{context} has an invalid binary operator"),
        )),
    }
}

pub(crate) fn decode_none_literal(
    object: &Map<String, Value>,
) -> Result<TypedScalarExpression, ScalarPayloadIssue> {
    reject_unexpected_fields(object, &["kind", "span", "type"], "noneLiteral node")?;
    let span = decode_span(
        require_field(object, "span", "noneLiteral node")?,
        "noneLiteral node span",
    )?;
    let scalar_type = decode_scalar_type(require_field(object, "type", "noneLiteral node")?)?;
    if !matches!(scalar_type, ScalarType::Optional { .. }) {
        return Err(issue(
            Code::LiteralTypeMismatch,
            "noneLiteral node \"type\" must be an optional scalar type",
        ));
    }
    Ok(TypedScalarExpression::NoneLiteral {
        span,
        r#type: scalar_type,
    })
}

pub(crate) fn decode_number_literal(
    object: &Map<String, Value>,
) -> Result<TypedScalarExpression, ScalarPayloadIssue> {
    reject_unexpected_fields(
        object,
        &["kind", "span", "value", "type"],
        "numberLiteral node",
    )?;
    let span = decode_span(
        require_field(object, "span", "numberLiteral node")?,
        "numberLiteral node span",
    )?;
    let value = require_field(object, "value", "numberLiteral node")?
        .as_f64()
        .filter(|value| value.is_finite())
        .ok_or_else(|| {
            issue(
                Code::InvalidFieldType,
                "numberLiteral node \"value\" must be a finite number",
            )
        })?;
    let scalar_type = decode_scalar_type(require_field(object, "type", "numberLiteral node")?)?;
    if scalar_type != ScalarType::Number {
        return Err(issue(
            Code::LiteralTypeMismatch,
            "numberLiteral node \"type\" must be {\"kind\":\"number\"}",
        ));
    }
    Ok(TypedScalarExpression::NumberLiteral {
        span,
        value,
        r#type: scalar_type,
    })
}

pub(crate) fn decode_string_literal(
    object: &Map<String, Value>,
) -> Result<TypedScalarExpression, ScalarPayloadIssue> {
    reject_unexpected_fields(
        object,
        &["kind", "span", "value", "type"],
        "stringLiteral node",
    )?;
    let span = decode_span(
        require_field(object, "span", "stringLiteral node")?,
        "stringLiteral node span",
    )?;
    let value = require_field(object, "value", "stringLiteral node")?
        .as_str()
        .ok_or_else(|| {
            issue(
                Code::InvalidFieldType,
                "stringLiteral node \"value\" must be a string",
            )
        })?
        .to_owned();
    let scalar_type = decode_scalar_type(require_field(object, "type", "stringLiteral node")?)?;
    if scalar_type != ScalarType::String {
        return Err(issue(
            Code::LiteralTypeMismatch,
            "stringLiteral node \"type\" must be {\"kind\":\"string\"}",
        ));
    }
    Ok(TypedScalarExpression::StringLiteral {
        span,
        value,
        r#type: scalar_type,
    })
}

pub(crate) fn decode_boolean_literal(
    object: &Map<String, Value>,
) -> Result<TypedScalarExpression, ScalarPayloadIssue> {
    reject_unexpected_fields(
        object,
        &["kind", "span", "value", "type"],
        "booleanLiteral node",
    )?;
    let span = decode_span(
        require_field(object, "span", "booleanLiteral node")?,
        "booleanLiteral node span",
    )?;
    let value = require_field(object, "value", "booleanLiteral node")?
        .as_bool()
        .ok_or_else(|| {
            issue(
                Code::InvalidFieldType,
                "booleanLiteral node \"value\" must be a boolean",
            )
        })?;
    let scalar_type = decode_scalar_type(require_field(object, "type", "booleanLiteral node")?)?;
    if scalar_type != ScalarType::Boolean {
        return Err(issue(
            Code::LiteralTypeMismatch,
            "booleanLiteral node \"type\" must be {\"kind\":\"boolean\"}",
        ));
    }
    Ok(TypedScalarExpression::BooleanLiteral {
        span,
        value,
        r#type: scalar_type,
    })
}

pub(crate) fn decode_choice_literal(
    object: &Map<String, Value>,
) -> Result<TypedScalarExpression, ScalarPayloadIssue> {
    reject_unexpected_fields(
        object,
        &["kind", "span", "value", "type"],
        "choiceLiteral node",
    )?;
    let span = decode_span(
        require_field(object, "span", "choiceLiteral node")?,
        "choiceLiteral node span",
    )?;
    let value = require_field(object, "value", "choiceLiteral node")?
        .as_str()
        .ok_or_else(|| {
            issue(
                Code::InvalidFieldType,
                "choiceLiteral node \"value\" must be a string",
            )
        })?
        .to_owned();
    let type_json = require_field(object, "type", "choiceLiteral node")?;
    let scalar_type = if type_json.is_null() {
        None
    } else {
        let decoded = decode_scalar_type(type_json)?;
        match &decoded {
            ScalarType::Choice { options } => {
                if !options.contains(&value) {
                    return Err(issue(
                        Code::InvalidChoiceMember,
                        format!("choiceLiteral value \"{value}\" is not a member of its declared type's options"),
                    ));
                }
            }
            _ => {
                return Err(issue(
                    Code::LiteralTypeMismatch,
                    "choiceLiteral node \"type\" must be a choice scalar type or null",
                ))
            }
        }
        Some(decoded)
    };
    Ok(TypedScalarExpression::ChoiceLiteral {
        span,
        value,
        r#type: scalar_type,
    })
}

pub(crate) fn decode_reference(
    object: &Map<String, Value>,
) -> Result<TypedScalarExpression, ScalarPayloadIssue> {
    reject_unexpected_fields(
        object,
        &["kind", "span", "nameSpan", "name", "bindingId", "type"],
        "reference node",
    )?;
    let span = decode_span(
        require_field(object, "span", "reference node")?,
        "reference node span",
    )?;
    let name_span = decode_span(
        require_field(object, "nameSpan", "reference node")?,
        "reference node nameSpan",
    )?;
    let name = require_field(object, "name", "reference node")?
        .as_str()
        .filter(|value| !value.is_empty())
        .ok_or_else(|| {
            issue(
                Code::InvalidFieldType,
                "reference node \"name\" must be a non-empty string",
            )
        })?
        .to_owned();
    let binding_id_json = require_field(object, "bindingId", "reference node")?;
    let binding_id = if binding_id_json.is_null() {
        None
    } else {
        Some(
            binding_id_json
                .as_str()
                .filter(|value| !value.is_empty())
                .ok_or_else(|| {
                    issue(
                        Code::InvalidBindingId,
                        "reference node \"bindingId\", when present, must be a non-empty string",
                    )
                })?
                .to_owned(),
        )
    };
    let scalar_type =
        decode_nullable_scalar_type(require_field(object, "type", "reference node")?)?;
    // TS never produces a non-null `type` from a `null` bindingId: `type` is
    // only set after a *successful* resolution, which always sets
    // `bindingId` too (see typedExpressionAst.ts's own documented
    // invariant). The reverse (bindingId set, type null - a resolved
    // binding with a malformed declared type) is legal and not rejected.
    if scalar_type.is_some() && binding_id.is_none() {
        return Err(issue(
            Code::InconsistentReferenceBinding,
            "reference node has a non-null \"type\" but a null \"bindingId\", which a valid typecheck can never produce",
        ));
    }
    Ok(TypedScalarExpression::Reference {
        span,
        name_span,
        name,
        binding_id,
        r#type: scalar_type,
    })
}

pub(crate) struct GeometryPropertyPayload<'a> {
    pub(crate) expression: TypedScalarExpression,
    pub(crate) collection_argument: Option<&'a Value>,
}

pub(crate) fn decode_geometry_property<'a>(
    object: &'a Map<String, Value>,
) -> Result<GeometryPropertyPayload<'a>, ScalarPayloadIssue> {
    reject_unexpected_fields(
        object,
        &[
            "kind",
            "span",
            "elementNameSpan",
            "propertySpan",
            "elementName",
            "elementId",
            "collectionValueId",
            "collectionLength",
            "geometryValueOccurrence",
            "geometryValuePointKey",
            "geometryValueBinderId",
            "geometryCarryBindingId",
            "geometryCarryPointKey",
            "forGroupOccurrenceTemplateElementId",
            "forGroupOccurrenceIndex",
            "forGroupInputBindingId",
            "forGroupOccurrencePointKey",
            "geometryCollectionPropertyArgument",
            "geometryCollectionDeclaredMemberType",
            "geometryCollectionPointKey",
            "property",
            "stagePath",
            "targetSourceOrder",
            "type",
        ],
        "geometryProperty node",
    )?;
    let span = decode_span(
        require_field(object, "span", "geometryProperty node")?,
        "geometryProperty node span",
    )?;
    let element_name_span = decode_span(
        require_field(object, "elementNameSpan", "geometryProperty node")?,
        "geometryProperty node elementNameSpan",
    )?;
    let property_span = decode_span(
        require_field(object, "propertySpan", "geometryProperty node")?,
        "geometryProperty node propertySpan",
    )?;
    let element_name = require_field(object, "elementName", "geometryProperty node")?
        .as_str()
        .filter(|value| !value.is_empty())
        .ok_or_else(|| {
            issue(
                Code::InvalidFieldType,
                "geometryProperty node \"elementName\" must be a non-empty string",
            )
        })?
        .to_owned();
    let element_id = match require_field(object, "elementId", "geometryProperty node")? {
        Value::Null => String::new(),
        value => value
            .as_str()
            .filter(|value| !value.is_empty())
            .ok_or_else(|| {
                issue(
                    Code::InvalidFieldType,
                    "geometryProperty node \"elementId\" must be a non-empty string",
                )
            })?
            .to_owned(),
    };
    let collection_value_id = match object.get("collectionValueId") {
        None | Some(Value::Null) => None,
        Some(value) => Some(
            value
                .as_str()
                .filter(|value| !value.is_empty())
                .ok_or_else(|| {
                    issue(
                        Code::InvalidFieldType,
                        "geometryProperty node \"collectionValueId\" must be a non-empty string",
                    )
                })?
                .to_owned(),
        ),
    };
    let collection_length = match object.get("collectionLength") {
        None | Some(Value::Null) => None,
        Some(value) => {
            let length = value
                .as_f64()
                .filter(|value| value.is_finite() && *value >= 0.0 && value.fract() == 0.0)
                .ok_or_else(|| {
                    issue(
                Code::InvalidFieldType,
                "geometryProperty node \"collectionLength\" must be a finite non-negative integer",
            )
                })?;
            Some(length)
        }
    };
    let geometry_value_occurrence = match object.get("geometryValueOccurrence") {
        None | Some(Value::Null) => None,
        Some(value) => {
            let occurrence = as_object(value, "geometryProperty node geometryValueOccurrence")?;
            reject_unexpected_fields(
                occurrence,
                &[
                    "sourceStatementId",
                    "instancePath",
                    "mappedMemberIndex",
                    "runtimeGeneration",
                ],
                "geometryProperty node geometryValueOccurrence",
            )?;
            let source_statement_id = require_field(occurrence, "sourceStatementId", "geometryProperty node geometryValueOccurrence")?
                .as_str()
                .filter(|value| !value.is_empty())
                .ok_or_else(|| issue(Code::InvalidFieldType, "geometryProperty node geometryValueOccurrence sourceStatementId must be a non-empty string"))?
                .to_owned();
            let instance_path = require_field(occurrence, "instancePath", "geometryProperty node geometryValueOccurrence")?
                .as_array()
                .ok_or_else(|| issue(Code::InvalidFieldType, "geometryProperty node geometryValueOccurrence instancePath must be an array"))?
                .iter()
                .map(|item| item.as_str().filter(|value| !value.is_empty()).map(ToOwned::to_owned)
                    .ok_or_else(|| issue(Code::InvalidFieldType, "geometryProperty node geometryValueOccurrence instancePath must contain non-empty strings")))
                .collect::<Result<Vec<_>, _>>()?;
            let mapped_member_index = occurrence
                .get("mappedMemberIndex")
                .and_then(Value::as_u64)
                .map(|value| {
                    usize::try_from(value).map_err(|_| {
                        issue(
                            Code::InvalidFieldType,
                            "geometryProperty node geometryValueOccurrence mappedMemberIndex is too large",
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
                            "geometryProperty node geometryValueOccurrence runtimeGeneration is too large",
                        )
                    })
                })
                .transpose()?;
            Some(Box::new(GeometryValueOccurrence {
                source_statement_id,
                instance_path,
                mapped_member_index,
                runtime_generation,
            }))
        }
    };
    let carry_binding = object
        .get("geometryCarryBindingId")
        .filter(|value| !value.is_null());
    let iteration_binding = object
        .get("geometryValueBinderId")
        .filter(|value| !value.is_null());
    if carry_binding.is_some() && iteration_binding.is_some() {
        return Err(issue(
            Code::InvalidFieldType,
            "geometryProperty cannot name both an iteration and a carry binding",
        ));
    }
    let geometry_carry = carry_binding.is_some();
    let geometry_value_binder_id = match iteration_binding.or(carry_binding) {
        None | Some(Value::Null) => None,
        Some(value) => Some(
            value
                .as_str()
                .filter(|value| !value.is_empty())
                .ok_or_else(|| {
                    issue(
                        Code::InvalidFieldType,
                        "geometryProperty node geometryValueBinderId must be a non-empty string",
                    )
                })?
                .to_owned(),
        ),
    };
    let property = require_field(object, "property", "geometryProperty node")?
        .as_str()
        .filter(|value| !value.is_empty())
        .ok_or_else(|| {
            issue(
                Code::InvalidFieldType,
                "geometryProperty node \"property\" must be a non-empty string",
            )
        })?
        .to_owned();
    let stage_path = decode_stage_path(object.get("stagePath"), "geometryProperty node stagePath")?;
    let value_point_key = object
        .get("geometryValuePointKey")
        .filter(|value| !value.is_null());
    let carry_point_key = object
        .get("geometryCarryPointKey")
        .filter(|value| !value.is_null());
    if (geometry_carry && value_point_key.is_some())
        || (!geometry_carry && carry_point_key.is_some())
    {
        return Err(issue(
            Code::InvalidFieldType,
            "geometryProperty point selector does not match its binding kind",
        ));
    }
    let geometry_value_point_key = match value_point_key.or(carry_point_key) {
        None | Some(Value::Null) => None,
        Some(value) => Some(
            value
                .as_str()
                .filter(|value| !value.is_empty())
                .ok_or_else(|| {
                    issue(
                        Code::InvalidFieldType,
                        "geometryProperty node geometryValuePointKey must be a non-empty string",
                    )
                })?
                .to_owned(),
        ),
    };
    let for_group_template_element_id = match object.get("forGroupOccurrenceTemplateElementId") {
        None | Some(Value::Null) => None,
        Some(value) => Some(
            value
                .as_str()
                .filter(|value| !value.is_empty())
                .ok_or_else(|| {
                    issue(
                        Code::InvalidFieldType,
                        "geometryProperty node forGroupOccurrenceTemplateElementId must be a non-empty string",
                    )
                })?
                .to_owned(),
        ),
    };
    let for_group_index = match object.get("forGroupOccurrenceIndex") {
        None | Some(Value::Null) => None,
        Some(value) => Some(Box::new(
            super::expression_payload::validate_typed_expression_payload(value)
                .map_err(|payload_issue| issue(Code::InvalidFieldType, format!("geometryProperty node forGroupOccurrenceIndex is invalid: {payload_issue:?}")))?,
        )),
    };
    const GENERATED_INPUT_PREFIX: &str = "binding:numeric-construction-input:";
    let for_group_input_binding_id = match object.get("forGroupInputBindingId") {
        None => None,
        Some(value) => Some(value.as_str()
            .filter(|id| id.starts_with(GENERATED_INPUT_PREFIX) && id.len() > GENERATED_INPUT_PREFIX.len())
            .ok_or_else(|| issue(Code::InvalidFieldType, "geometryProperty node forGroupInputBindingId must be a numeric construction input binding id"))?),
    };
    let for_group_point_key = match object.get("forGroupOccurrencePointKey") {
        None | Some(Value::Null) => None,
        Some(value) => Some(
            value
                .as_str()
                .filter(|value| !value.is_empty())
                .ok_or_else(|| issue(Code::InvalidFieldType, "geometryProperty node forGroupOccurrencePointKey must be a non-empty string"))?
                .to_owned(),
        ),
    };
    if for_group_template_element_id.is_none()
        && (for_group_index.is_some() || for_group_point_key.is_some())
    {
        return Err(issue(
            Code::LiteralTypeMismatch,
            "forGroup occurrence geometryProperty fields require a template element id",
        ));
    }
    if for_group_template_element_id.is_some() && geometry_value_point_key.is_some() {
        return Err(issue(
            Code::LiteralTypeMismatch,
            "forGroup occurrence geometryProperty nodes must not carry geometryValuePointKey",
        ));
    }
    let geometry_value_point_key = geometry_value_point_key.or(for_group_point_key);
    let for_group_target_source_order = match object.get("targetSourceOrder") {
        Some(value) => value
            .as_f64()
            .filter(|value| value.is_finite())
            .ok_or_else(|| {
                issue(
                    Code::InvalidFieldType,
                    "geometryProperty node targetSourceOrder must be a finite number",
                )
            })?,
        None => unreachable!("targetSourceOrder is required above"),
    };
    let target_source_order = for_group_target_source_order;
    let collection_argument = match object.get("geometryCollectionPropertyArgument") {
        None | Some(Value::Null) => None,
        Some(value) => Some(value),
    };
    let collection_declared_member_type = match object.get("geometryCollectionDeclaredMemberType") {
        None | Some(Value::Null) => None,
        Some(value) => {
            let name = value.as_str().ok_or_else(|| {
                issue(
                    Code::InvalidFieldType,
                    "geometryProperty node geometryCollectionDeclaredMemberType must be a string",
                )
            })?;
            Some(GeometryInterfaceType::from_wire_name(name).ok_or_else(|| {
                issue(
                    Code::UnknownKind,
                    format!("unknown geometry interface type \"{name}\""),
                )
            })?)
        }
    };
    let collection_point_key = match object.get("geometryCollectionPointKey") {
        None | Some(Value::Null) => None,
        Some(value) => Some(
            value
                .as_str()
                .filter(|value| !value.is_empty())
                .ok_or_else(|| {
                    issue(
            Code::InvalidFieldType,
            "geometryProperty node geometryCollectionPointKey must be a non-empty string",
        )
                })?
                .to_owned(),
        ),
    };
    let scalar_type = decode_scalar_type(require_field(object, "type", "geometryProperty node")?)?;
    if let Some(style_type) = super::super::activity::effective_style_wire_type(&property) {
        if scalar_type != style_type
            || element_id.is_empty() == for_group_template_element_id.is_none()
            || collection_value_id.is_some()
            || geometry_value_occurrence.is_some()
            || geometry_value_binder_id.is_some()
            || geometry_value_point_key.is_some()
            || for_group_input_binding_id.is_some()
            || collection_argument.is_some()
        {
            return Err(issue(
                Code::LiteralTypeMismatch,
                "Style read requires its exact declared type and drawable target",
            ));
        }
    } else if (property.starts_with("style.") || property.starts_with("style-origin:"))
        || !matches!(scalar_type, ScalarType::Number | ScalarType::Choice { .. })
    {
        return Err(issue(
            Code::LiteralTypeMismatch,
            "geometryProperty node \"type\" must be a number or choice type",
        ));
    }
    if collection_value_id.is_some() {
        if !element_id.is_empty()
            || geometry_value_occurrence.is_some()
            || geometry_value_point_key.is_some()
            || collection_argument.is_some()
            || collection_declared_member_type.is_some()
            || property != "length"
            || scalar_type != ScalarType::Number
        {
            return Err(issue(
                Code::LiteralTypeMismatch,
                "collection length geometryProperty nodes must carry only a collection identity and number type",
            ));
        }
    } else if collection_length.is_some() {
        return Err(issue(
            Code::LiteralTypeMismatch,
            "collection length geometryProperty nodes require collectionValueId",
        ));
    }
    if collection_argument.is_some() != collection_declared_member_type.is_some() {
        return Err(issue(
            Code::LiteralTypeMismatch,
            "geometry collection property target and declared member type must appear together",
        ));
    }
    if collection_argument.is_none() && collection_point_key.is_some() {
        return Err(issue(
            Code::LiteralTypeMismatch,
            "geometry collection point key requires a geometry collection property target",
        ));
    }
    if collection_argument.is_some()
        && (!element_id.is_empty()
            || collection_value_id.is_some()
            || collection_length.is_some()
            || geometry_value_occurrence.is_some()
            || geometry_value_binder_id.is_some()
            || geometry_value_point_key.is_some()
            || for_group_template_element_id.is_some()
            || scalar_type != ScalarType::Number
            || match collection_declared_member_type {
                Some(GeometryInterfaceType::Point) => {
                    !matches!(property.as_str(), "x" | "y") || collection_point_key.is_some()
                }
                Some(GeometryInterfaceType::Line | GeometryInterfaceType::Path) => false,
                _ => true,
            })
    {
        return Err(issue(
            Code::LiteralTypeMismatch,
            "geometry collection property nodes must carry only a typed geometry member target and number type",
        ));
    }
    if for_group_template_element_id.is_some() && element_id.is_empty() {
        // The authored element id is intentionally absent for generated
        // occurrences; the explicit template identity above is authoritative.
    } else if for_group_template_element_id.is_some() {
        return Err(issue(
            Code::LiteralTypeMismatch,
            "forGroup occurrence geometryProperty nodes must not carry elementId",
        ));
    }
    if property.starts_with(GENERATED_INPUT_PREFIX) {
        return Err(issue(
            Code::LiteralTypeMismatch,
            "construction input slot ids are not authored property names",
        ));
    }
    let property = if let Some(slot_id) = for_group_input_binding_id {
        let shape_issue = || {
            issue(
                Code::LiteralTypeMismatch,
                "invalid indexed construction input target shape",
            )
        };
        let template_id = for_group_template_element_id
            .as_ref()
            .ok_or_else(shape_issue)?;
        let member = property.strip_prefix("input.").ok_or_else(shape_issue)?;
        let mut chars = member.bytes();
        let valid_member = chars
            .next()
            .is_some_and(|c| c == b'_' || c.is_ascii_alphabetic())
            && chars.all(|c| c == b'_' || c.is_ascii_alphanumeric());
        let numeric_index = object
            .get("forGroupOccurrenceIndex")
            .and_then(|value| value.get("type"))
            .and_then(|value| value.get("kind"))
            .and_then(Value::as_str)
            == Some("number");
        if !valid_member
            || !numeric_index
            || for_group_index.is_none()
            || scalar_type != ScalarType::Number
            || !element_id.is_empty()
            || stage_path.is_some()
            || geometry_value_point_key.is_some()
            || geometry_value_occurrence.is_some()
            || geometry_value_binder_id.is_some()
            || collection_value_id.is_some()
            || collection_length.is_some()
            || collection_argument.is_some()
            || collection_declared_member_type.is_some()
            || collection_point_key.is_some()
            || ["geometryCarryBindingId", "geometryCarryPointKey"]
                .iter()
                .any(|key| object.get(*key).is_some_and(|value| !value.is_null()))
        {
            return Err(shape_issue());
        }
        let expected_id = format!(
            "{GENERATED_INPUT_PREFIX}{}",
            serde_json::json!([template_id, member])
        );
        if slot_id != expected_id {
            return Err(issue(
                Code::LiteralTypeMismatch,
                "indexed construction input slot identity does not match its template and member",
            ));
        }
        // The runtime takes the validated slot identity, not an authored
        // geometry-property spelling or a separately supplied alternate slot.
        expected_id
    } else {
        property
    };
    Ok(GeometryPropertyPayload {
        expression: TypedScalarExpression::GeometryProperty {
            span,
            element_name_span,
            property_span,
            element_name,
            element_id,
            collection_value_id,
            collection_length,
            geometry_value_occurrence,
            geometry_value_binder_id,
            geometry_carry,
            geometry_value_point_key,
            for_group_target_source_order: for_group_template_element_id
                .as_ref()
                .map(|_| target_source_order),
            for_group_template_element_id,
            for_group_index,
            geometry_collection_property_argument: None,
            geometry_collection_declared_member_type: collection_declared_member_type,
            geometry_collection_point_key: collection_point_key,
            property,
            stage_path,
            target_source_order,
            r#type: scalar_type,
        },
        collection_argument,
    })
}
