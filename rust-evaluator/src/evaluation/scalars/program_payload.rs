//! Task 19 scalar-program boundary decoding. The compiler has already
//! resolved names; this module only turns its JSON IR into validated Rust
//! values for Task 21's document-context evaluator.

use std::collections::HashSet;

use serde_json::Value;

use super::expression_evaluator::static_expression_type;
use super::expression_payload::validate_typed_expression_payload;
use super::issue::{ScalarPayloadIssue, ScalarPayloadIssueCode as Code};
use super::json_helpers::{as_object, issue, reject_unexpected_fields, require_field};
use super::scalar_payload::{decode_scalar_type, decode_scalar_value, scalar_value_matches_type};
use super::types::{
    BindingId, ScalarExpressionResolvedOptionalMemberTarget, ScalarType, TypedScalarExpression,
};

#[derive(Debug)]
pub(crate) struct ValidatedScalarProgram {
    pub(crate) statements: Vec<ValidatedScalarProgramStatement>,
    pub(crate) collection_values: Vec<ValidatedScalarProgramCollection>,
}

#[derive(Debug)]
pub(crate) struct ValidatedScalarProgramCollection {
    pub(crate) value_id: String,
    pub(crate) value: ValidatedScalarProgramCollectionValue,
    pub(crate) geometry_field_views:
        Vec<(String, super::super::types::GeometryInputCollectionNode)>,
    pub(crate) geometry_leaf_targets: Option<Vec<super::super::types::GeometryInputTarget>>,
}

#[derive(Debug)]
pub(crate) enum ValidatedScalarProgramCollectionValue {
    LoopMemberRecord {
        runtime: super::super::loop_member_runtime::LoopMemberRuntimeTarget,
        index: Option<Box<TypedScalarExpression>>,
        type_identity: String,
        source_order: f64,
    },
    None,
    Literal(Vec<ValidatedScalarProgramCollectionMember>),
    Alias(String),
    GeometryMapCardinality(String),
    Range {
        bounds: [Box<TypedScalarExpression>; 3],
        source_order: f64,
    },
    Coalesce {
        left_value_id: String,
        right_value_id: String,
    },
    Map {
        source_value_id: String,
        source_element_type: ScalarType,
        result_element_type: ScalarType,
        binder_id: BindingId,
        body: Box<TypedScalarExpression>,
        source_order: usize,
    },
    RecordMap {
        source_value_id: String,
        source_type_identity: String,
        result_type_identity: String,
        binder_fields: Vec<ValidatedScalarProgramRecordField>,
        fields: Vec<ValidatedScalarProgramRecordFieldBody>,
        source_order: usize,
    },
    RecordField {
        source_value_id: String,
        field: ValidatedScalarProgramRecordFieldIdentity,
    },
    If {
        condition: Box<TypedScalarExpression>,
        then_value_id: String,
        else_value_id: String,
        source_order: f64,
    },
    Match {
        scrutinee: Box<TypedScalarExpression>,
        arms: Vec<ValidatedScalarProgramMatchArm>,
        source_order: f64,
    },
}

#[derive(Debug)]
pub(crate) struct ValidatedScalarProgramMatchArm {
    pub(crate) label: String,
    pub(crate) value_id: String,
    pub(crate) binder_id: Option<BindingId>,
    pub(crate) binder_type: Option<ScalarType>,
    pub(crate) collection_binder_id: Option<BindingId>,
}

fn is_optional_collection_presence_projection(expression: &TypedScalarExpression) -> bool {
    matches!(
        expression,
        TypedScalarExpression::OptionalMember {
            member,
            target: Some(ScalarExpressionResolvedOptionalMemberTarget::CollectionLength { .. }),
            r#type: Some(ScalarType::Optional { value_type }),
            ..
        } if member == "length" && matches!(value_type.as_ref(), ScalarType::Number)
    )
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct ValidatedScalarProgramRecordFieldPathEntry {
    pub(crate) record_statement_id: String,
    pub(crate) field_index: usize,
}

#[derive(Debug, Clone)]
pub(crate) struct ValidatedScalarProgramRecordFieldIdentity {
    pub(crate) record_statement_id: String,
    pub(crate) field_index: usize,
    pub(crate) r#type: ScalarType,
    pub(crate) field_path: Option<Vec<ValidatedScalarProgramRecordFieldPathEntry>>,
}

#[derive(Debug, Clone)]
pub(crate) struct ValidatedScalarProgramRecordField {
    pub(crate) record_statement_id: String,
    pub(crate) field_index: usize,
    pub(crate) r#type: ScalarType,
    pub(crate) binding_id: BindingId,
    pub(crate) field_path: Option<Vec<ValidatedScalarProgramRecordFieldPathEntry>>,
}

#[derive(Debug)]
pub(crate) struct ValidatedScalarProgramRecordFieldBody {
    pub(crate) record_statement_id: String,
    pub(crate) field_index: usize,
    pub(crate) r#type: ScalarType,
    pub(crate) body: Box<TypedScalarExpression>,
    pub(crate) field_path: Option<Vec<ValidatedScalarProgramRecordFieldPathEntry>>,
}

#[derive(Debug)]
pub(crate) enum ValidatedScalarProgramCollectionMember {
    Literal {
        r#type: ScalarType,
        value: super::types::ScalarValue,
    },
    Binding {
        r#type: ScalarType,
        binding_id: BindingId,
    },
    Record {
        type_identity: String,
        fields: Vec<ValidatedScalarProgramRecordField>,
    },
    RecordReference {
        type_identity: String,
        target_value_id: String,
        origin: Option<String>,
    },
}

#[derive(Debug)]
pub(crate) struct ValidatedScalarProgramStatement {
    pub(crate) binding_id: BindingId,
    pub(crate) inspection_scope_id: Option<String>,
    pub(crate) iteration_owner_binding_id: Option<BindingId>,
    pub(crate) source_order: usize,
    pub(crate) declared_type: ScalarType,
    /// An initializer error becomes a typed poison only after the statement's
    /// identity, declared type, and source position have been decoded.
    pub(crate) initializer: Result<TypedScalarExpression, String>,
}

pub(crate) fn decode_collection_values(
    value: &Value,
) -> Result<Vec<ValidatedScalarProgramCollection>, ScalarPayloadIssue> {
    let values = value.as_array().ok_or_else(|| {
        issue(
            Code::InvalidFieldType,
            "scalar program collectionValues must be an array",
        )
    })?;
    let mut ids = HashSet::new();
    let mut decoded = Vec::with_capacity(values.len());
    for entry in values {
        let entry = as_object(entry, "scalar program collection value")?;
        let mut plain_entry;
        let raw_field_views = entry.get("geometryFieldViews");
        let entry = if raw_field_views.is_some() {
            plain_entry = entry.clone();
            plain_entry.remove("geometryFieldViews");
            &plain_entry
        } else {
            entry
        };
        reject_unexpected_fields(
            entry,
            &[
                "valueId",
                "kind",
                "runtime",
                "index",
                "typeIdentity",
                "min",
                "max",
                "step",
                "members",
                "targetValueId",
                "geometryMapCardinality",
                "geometryLeafTargets",
                "sourceValueId",
                "sourceElementType",
                "resultElementType",
                "binderId",
                "body",
                "sourceOrder",
                "sourceTypeIdentity",
                "resultTypeIdentity",
                "binderFields",
                "fields",
                "field",
                "condition",
                "thenValueId",
                "elseValueId",
                "scrutinee",
                "arms",
                "leftValueId",
                "rightValueId",
            ],
            "scalar program collection value",
        )?;
        let value_id = non_empty_string(
            require_field(entry, "valueId", "scalar program collection value")?,
            "scalar program collection value valueId",
        )?
        .to_owned();
        if !ids.insert(value_id.clone()) {
            return Err(issue(
                Code::InvalidBindingId,
                "scalar program collection valueId must be unique",
            ));
        }
        let kind = non_empty_string(
            require_field(entry, "kind", "scalar program collection value")?,
            "scalar program collection value kind",
        )?;
        let decoded_value = match kind {
            "loopMemberRecord" => {
                reject_unexpected_fields(
                    entry,
                    &[
                        "valueId",
                        "kind",
                        "runtime",
                        "index",
                        "typeIdentity",
                        "sourceOrder",
                    ],
                    "loop member record",
                )?;
                let runtime = super::super::loop_member_runtime::LoopMemberRuntimeTarget::decode(
                    require_field(entry, "runtime", "loop member record")?,
                )
                .map_err(|message| issue(Code::InvalidFieldType, message))?;
                let raw = require_field(entry, "index", "loop member record")?;
                let index = if raw.is_null() {
                    None
                } else {
                    let node = validate_typed_expression_payload(raw)?;
                    if super::expression_evaluator::static_expression_type(&node)
                        != Some(ScalarType::Number)
                    {
                        return Err(issue(
                            Code::LiteralTypeMismatch,
                            "loop member record index must be numeric",
                        ));
                    }
                    Some(Box::new(node))
                };
                let type_identity = non_empty_string(
                    require_field(entry, "typeIdentity", "loop member record")?,
                    "loop member record type identity",
                )?
                .to_owned();
                let source_order = require_field(entry, "sourceOrder", "loop member record")?
                    .as_f64()
                    .filter(|value| value.is_finite() && *value >= 0.0)
                    .ok_or_else(|| {
                        issue(
                            Code::InvalidFieldType,
                            "invalid loop member record source order",
                        )
                    })?;
                ValidatedScalarProgramCollectionValue::LoopMemberRecord {
                    runtime,
                    index,
                    type_identity,
                    source_order,
                }
            }
            "none" => {
                reject_unexpected_fields(
                    entry,
                    &["valueId", "kind"],
                    "scalar program collection none",
                )?;
                ValidatedScalarProgramCollectionValue::None
            }
            "alias" => {
                reject_unexpected_fields(
                    entry,
                    &[
                        "valueId",
                        "kind",
                        "targetValueId",
                        "geometryMapCardinality",
                        "geometryLeafTargets",
                    ],
                    "scalar program collection alias",
                )?;
                let target = non_empty_string(
                    require_field(entry, "targetValueId", "scalar program collection alias")?,
                    "scalar program collection alias targetValueId",
                )?
                .to_owned();
                match entry.get("geometryMapCardinality") {
                    None => ValidatedScalarProgramCollectionValue::Alias(target),
                    Some(Value::Bool(true)) => {
                        ValidatedScalarProgramCollectionValue::GeometryMapCardinality(target)
                    }
                    _ => {
                        return Err(issue(
                            Code::InvalidFieldType,
                            "geometryMapCardinality must be true when present",
                        ))
                    }
                }
            }
            "coalesce" => {
                reject_unexpected_fields(
                    entry,
                    &[
                        "valueId",
                        "kind",
                        "leftValueId",
                        "rightValueId",
                        "sourceOrder",
                    ],
                    "scalar program collection coalesce",
                )?;
                let left_value_id = non_empty_string(
                    require_field(entry, "leftValueId", "scalar program collection coalesce")?,
                    "scalar program collection coalesce leftValueId",
                )?
                .to_owned();
                let right_value_id = non_empty_string(
                    require_field(entry, "rightValueId", "scalar program collection coalesce")?,
                    "scalar program collection coalesce rightValueId",
                )?
                .to_owned();
                let _source_order = require_field(entry, "sourceOrder", "scalar program collection coalesce")?
                    .as_f64()
                    .filter(|value| value.is_finite() && *value >= 0.0)
                    .ok_or_else(|| issue(Code::InvalidFieldType, "scalar program collection coalesce sourceOrder must be a non-negative number"))?;
                ValidatedScalarProgramCollectionValue::Coalesce {
                    left_value_id,
                    right_value_id,
                }
            }
            "range" => {
                let context = "scalar program numeric range";
                reject_unexpected_fields(
                    entry,
                    &["valueId", "kind", "min", "max", "step", "sourceOrder"],
                    context,
                )?;
                let bound = |key| {
                    let expression =
                        validate_typed_expression_payload(require_field(entry, key, context)?)?;
                    if static_expression_type(&expression) != Some(ScalarType::Number) {
                        return Err(issue(
                            Code::InvalidFieldType,
                            format!("{context} {key} must be a numeric expression"),
                        ));
                    }
                    Ok(Box::new(expression))
                };
                let source_order = require_field(entry, "sourceOrder", context)?
                    .as_f64()
                    .filter(|order| order.is_finite() && *order >= 0.0)
                    .ok_or_else(|| issue(Code::InvalidFieldType, "scalar program numeric range sourceOrder must be a non-negative number"))?;
                ValidatedScalarProgramCollectionValue::Range {
                    bounds: [bound("min")?, bound("max")?, bound("step")?],
                    source_order,
                }
            }
            "literal" => {
                reject_unexpected_fields(
                    entry,
                    &["valueId", "kind", "members", "geometryLeafTargets"],
                    "scalar program collection literal",
                )?;
                let members = require_field(entry, "members", "scalar program collection literal")?
                    .as_array()
                    .ok_or_else(|| {
                        issue(
                            Code::InvalidFieldType,
                            "scalar program collection members must be an array",
                        )
                    })?;
                let mut decoded_members = Vec::with_capacity(members.len());
                for member in members {
                    let member = as_object(member, "scalar program collection member")?;
                    reject_unexpected_fields(
                        member,
                        &[
                            "kind",
                            "type",
                            "value",
                            "bindingId",
                            "typeIdentity",
                            "fields",
                            "targetValueId",
                            "origin",
                        ],
                        "scalar program collection member",
                    )?;
                    let member_kind = non_empty_string(
                        require_field(member, "kind", "scalar program collection member")?,
                        "scalar program collection member kind",
                    )?;
                    match member_kind {
                        "literal" => {
                            let member_type = decode_scalar_type(require_field(
                                member,
                                "type",
                                "scalar program collection literal member",
                            )?)?;
                            reject_unexpected_fields(
                                member,
                                &["kind", "type", "value"],
                                "scalar program literal member",
                            )?;
                            let scalar_value = decode_scalar_value(require_field(
                                member,
                                "value",
                                "scalar program literal member",
                            )?)?;
                            if !scalar_value_matches_type(&member_type, &scalar_value) {
                                return Err(issue(Code::InvalidEvaluationValue, "scalar program literal member value does not match its declared type"));
                            }
                            decoded_members.push(ValidatedScalarProgramCollectionMember::Literal {
                                r#type: member_type,
                                value: scalar_value,
                            });
                        }
                        "binding" => {
                            let member_type = decode_scalar_type(require_field(
                                member,
                                "type",
                                "scalar program binding member",
                            )?)?;
                            reject_unexpected_fields(
                                member,
                                &["kind", "type", "bindingId"],
                                "scalar program binding member",
                            )?;
                            let binding_id = non_empty_string(
                                require_field(
                                    member,
                                    "bindingId",
                                    "scalar program binding member",
                                )?,
                                "scalar program binding member bindingId",
                            )?
                            .to_owned();
                            decoded_members.push(ValidatedScalarProgramCollectionMember::Binding {
                                r#type: member_type,
                                binding_id,
                            });
                        }
                        "record" => {
                            reject_unexpected_fields(
                                member,
                                &["kind", "typeIdentity", "fields"],
                                "scalar program record member",
                            )?;
                            let type_identity = non_empty_string(
                                require_field(
                                    member,
                                    "typeIdentity",
                                    "scalar program record member",
                                )?,
                                "scalar program record member typeIdentity",
                            )?
                            .to_owned();
                            let fields = decode_record_fields(
                                require_field(member, "fields", "scalar program record member")?,
                                true,
                            )?;
                            decoded_members.push(ValidatedScalarProgramCollectionMember::Record {
                                type_identity,
                                fields,
                            });
                        }
                        "recordReference" => {
                            let label = "scalar program record reference member";
                            reject_unexpected_fields(
                                member,
                                &["kind", "typeIdentity", "targetValueId", "origin"],
                                label,
                            )?;
                            decoded_members.push(
                                ValidatedScalarProgramCollectionMember::RecordReference {
                                    type_identity: non_empty_string(
                                        require_field(member, "typeIdentity", label)?,
                                        label,
                                    )?
                                    .to_owned(),
                                    target_value_id: non_empty_string(
                                        require_field(member, "targetValueId", label)?,
                                        label,
                                    )?
                                    .to_owned(),
                                    origin: member
                                        .get("origin")
                                        .map(|origin| {
                                            origin
                                                .as_str()
                                                .filter(|origin| {
                                                    matches!(*origin, "named" | "inline" | "none")
                                                })
                                                .map(ToOwned::to_owned)
                                                .ok_or_else(|| {
                                                    issue(
                                                        Code::InvalidFieldType,
                                                        "invalid Record member origin",
                                                    )
                                                })
                                        })
                                        .transpose()?,
                                },
                            );
                        }
                        _ => {
                            return Err(issue(
                                Code::UnknownKind,
                                "unknown scalar program collection member kind",
                            ))
                        }
                    }
                }
                ValidatedScalarProgramCollectionValue::Literal(decoded_members)
            }
            "map" => {
                reject_unexpected_fields(
                    entry,
                    &[
                        "valueId",
                        "kind",
                        "sourceValueId",
                        "sourceElementType",
                        "resultElementType",
                        "binderId",
                        "body",
                        "sourceOrder",
                    ],
                    "scalar program collection map",
                )?;
                let source_value_id = non_empty_string(
                    require_field(entry, "sourceValueId", "scalar program collection map")?,
                    "scalar program collection map sourceValueId",
                )?
                .to_owned();
                let source_element_type = decode_scalar_type(require_field(
                    entry,
                    "sourceElementType",
                    "scalar program collection map",
                )?)?;
                let result_element_type = decode_scalar_type(require_field(
                    entry,
                    "resultElementType",
                    "scalar program collection map",
                )?)?;
                let binder_id = non_empty_string(
                    require_field(entry, "binderId", "scalar program collection map")?,
                    "scalar program collection map binderId",
                )?
                .to_owned();
                let body = validate_typed_expression_payload(require_field(
                    entry,
                    "body",
                    "scalar program collection map",
                )?)?;
                let source_order_value =
                    require_field(entry, "sourceOrder", "scalar program collection map")?;
                let source_order = source_order_value.as_u64().ok_or_else(|| {
                    issue(
                        Code::InvalidFieldType,
                        "scalar program collection map sourceOrder must be a non-negative integer",
                    )
                })? as usize;
                ValidatedScalarProgramCollectionValue::Map {
                    source_value_id,
                    source_element_type,
                    result_element_type,
                    binder_id,
                    body: Box::new(body),
                    source_order,
                }
            }
            "recordMap" => {
                reject_unexpected_fields(
                    entry,
                    &[
                        "valueId",
                        "kind",
                        "sourceValueId",
                        "sourceTypeIdentity",
                        "resultTypeIdentity",
                        "binderId",
                        "binderFields",
                        "fields",
                        "sourceOrder",
                    ],
                    "scalar program record map",
                )?;
                let source_value_id = non_empty_string(
                    require_field(entry, "sourceValueId", "scalar program record map")?,
                    "scalar program record map sourceValueId",
                )?
                .to_owned();
                let source_type_identity = non_empty_string(
                    require_field(entry, "sourceTypeIdentity", "scalar program record map")?,
                    "scalar program record map sourceTypeIdentity",
                )?
                .to_owned();
                let result_type_identity = non_empty_string(
                    require_field(entry, "resultTypeIdentity", "scalar program record map")?,
                    "scalar program record map resultTypeIdentity",
                )?
                .to_owned();
                let _binder_id = non_empty_string(
                    require_field(entry, "binderId", "scalar program record map")?,
                    "scalar program record map binderId",
                )?
                .to_owned();
                let binder_fields = decode_record_fields(
                    require_field(entry, "binderFields", "scalar program record map")?,
                    true,
                )?;
                let fields = decode_record_field_bodies(require_field(
                    entry,
                    "fields",
                    "scalar program record map",
                )?)?;
                let source_order = require_non_negative_usize(
                    require_field(entry, "sourceOrder", "scalar program record map")?,
                    "scalar program record map sourceOrder",
                )?;
                ValidatedScalarProgramCollectionValue::RecordMap {
                    source_value_id,
                    source_type_identity,
                    result_type_identity,
                    binder_fields,
                    fields,
                    source_order,
                }
            }
            "recordField" => {
                reject_unexpected_fields(
                    entry,
                    &["valueId", "kind", "sourceValueId", "field", "sourceOrder"],
                    "scalar program record field",
                )?;
                let source_value_id = non_empty_string(
                    require_field(entry, "sourceValueId", "scalar program record field")?,
                    "scalar program record field sourceValueId",
                )?
                .to_owned();
                let field = decode_record_field_identity(require_field(
                    entry,
                    "field",
                    "scalar program record field",
                )?)?;
                let _source_order = require_non_negative_usize(
                    require_field(entry, "sourceOrder", "scalar program record field")?,
                    "scalar program record field sourceOrder",
                )?;
                ValidatedScalarProgramCollectionValue::RecordField {
                    source_value_id,
                    field,
                }
            }
            "if" => {
                reject_unexpected_fields(
                    entry,
                    &[
                        "valueId",
                        "kind",
                        "condition",
                        "thenValueId",
                        "elseValueId",
                        "sourceOrder",
                    ],
                    "scalar program collection if",
                )?;
                let condition = validate_typed_expression_payload(require_field(
                    entry,
                    "condition",
                    "scalar program collection if",
                )?)?;
                let then_value_id = non_empty_string(
                    require_field(entry, "thenValueId", "scalar program collection if")?,
                    "scalar program collection if thenValueId",
                )?
                .to_owned();
                let else_value_id = non_empty_string(
                    require_field(entry, "elseValueId", "scalar program collection if")?,
                    "scalar program collection if elseValueId",
                )?
                .to_owned();
                let source_order =
                    require_field(entry, "sourceOrder", "scalar program collection if")?
                        .as_f64()
                        .filter(|value| value.is_finite() && *value >= 0.0)
                        .ok_or_else(|| {
                            issue(
                        Code::InvalidFieldType,
                        "scalar program collection if sourceOrder must be a non-negative number",
                    )
                        })?;
                ValidatedScalarProgramCollectionValue::If {
                    condition: Box::new(condition),
                    then_value_id,
                    else_value_id,
                    source_order,
                }
            }
            "match" => {
                reject_unexpected_fields(
                    entry,
                    &["valueId", "kind", "scrutinee", "arms", "sourceOrder"],
                    "scalar program collection match",
                )?;
                let scrutinee = validate_typed_expression_payload(require_field(
                    entry,
                    "scrutinee",
                    "scalar program collection match",
                )?)?;
                let scrutinee_type = static_expression_type(&scrutinee);
                let arms = require_field(entry, "arms", "scalar program collection match")?
                    .as_array()
                    .ok_or_else(|| {
                        issue(
                            Code::InvalidFieldType,
                            "scalar program collection match arms must be an array",
                        )
                    })?;
                let mut decoded_arms = Vec::with_capacity(arms.len());
                for arm in arms {
                    let arm = as_object(arm, "scalar program collection match arm")?;
                    reject_unexpected_fields(
                        arm,
                        &[
                            "label",
                            "valueId",
                            "binderId",
                            "binderType",
                            "collectionBinderId",
                        ],
                        "scalar program collection match arm",
                    )?;
                    let label = non_empty_string(
                        require_field(arm, "label", "scalar program collection match arm")?,
                        "scalar program collection match arm label",
                    )?
                    .to_owned();
                    let value_id = non_empty_string(
                        require_field(arm, "valueId", "scalar program collection match arm")?,
                        "scalar program collection match arm valueId",
                    )?
                    .to_owned();
                    let binder_id = arm
                        .get("binderId")
                        .map(|value| {
                            non_empty_string(value, "scalar program collection match arm binderId")
                                .map(str::to_owned)
                        })
                        .transpose()?;
                    let binder_type = arm.get("binderType").map(decode_scalar_type).transpose()?;
                    let collection_binder_id = arm
                        .get("collectionBinderId")
                        .map(|value| {
                            non_empty_string(
                                value,
                                "scalar program collection match arm collectionBinderId",
                            )
                            .map(str::to_owned)
                        })
                        .transpose()?;
                    if binder_id.is_some() != binder_type.is_some() {
                        return Err(issue(
                            Code::InvalidFieldType,
                            "scalar program collection match arm binderId and binderType must be provided together",
                        ));
                    }
                    if collection_binder_id.is_some()
                        && (label != "some"
                            || binder_id.is_some()
                            || binder_type.is_some()
                            || !is_optional_collection_presence_projection(&scrutinee))
                    {
                        return Err(issue(
                            Code::InvalidFieldType,
                            "scalar program collection match collectionBinderId requires a whole optional collection presence projection on a some arm without scalar binder metadata",
                        ));
                    }
                    if let Some(binder_type) = &binder_type {
                        if label != "some"
                            || !matches!(scrutinee_type.as_ref(), Some(ScalarType::Optional { value_type }) if value_type.as_ref() == binder_type)
                        {
                            return Err(issue(
                                Code::InvalidFieldType,
                                "scalar program collection match binder metadata must match the optional some arm type",
                            ));
                        }
                    } else if label == "some"
                        && collection_binder_id.is_none()
                        && matches!(scrutinee_type.as_ref(), Some(ScalarType::Optional { .. }))
                    {
                        return Err(issue(
                            Code::InvalidFieldType,
                            "scalar program optional collection match some arm is missing binder metadata",
                        ));
                    }
                    decoded_arms.push(ValidatedScalarProgramMatchArm {
                        label,
                        value_id,
                        binder_id,
                        binder_type,
                        collection_binder_id,
                    });
                }
                let source_order =
                    require_field(entry, "sourceOrder", "scalar program collection match")?
                        .as_f64()
                        .filter(|value| value.is_finite() && *value >= 0.0)
                        .ok_or_else(|| {
                            issue(
                        Code::InvalidFieldType,
                        "scalar program collection match sourceOrder must be a non-negative number",
                    )
                        })?;
                ValidatedScalarProgramCollectionValue::Match {
                    scrutinee: Box::new(scrutinee),
                    arms: decoded_arms,
                    source_order,
                }
            }
            _ => {
                return Err(issue(
                    Code::UnknownKind,
                    "unknown scalar program collection value kind",
                ))
            }
        };
        let geometry_leaf_targets = entry
            .get("geometryLeafTargets")
            .map(|raw| {
                let invalid = || {
                    issue(
                        Code::InvalidFieldType,
                        "geometry leaf cardinality authority must match its authored literal",
                    )
                };
                let count=match &decoded_value{
                    ValidatedScalarProgramCollectionValue::Literal(members)=>{
                        if !members.iter().enumerate().all(|(ordinal,member)|matches!(member,ValidatedScalarProgramCollectionMember::Literal{r#type:ScalarType::Number,value:super::types::ScalarValue::Number(value)} if *value==ordinal as f64)){return Err(invalid());}
                        Some(members.len())
                    }
                    ValidatedScalarProgramCollectionValue::GeometryMapCardinality(_)=>None,
                    _=>return Err(invalid()),
                };
                let targets=raw.as_array().filter(|targets|count.map_or(true,|count|targets.len()==count)).ok_or_else(invalid)?;
                targets
                    .iter()
                    .map(|target| {
                        super::super::line_geometry_input::decode_target(
                            target,
                            "geometry leaf authority",
                        )
                        .map_err(|_| invalid())
                    })
                    .collect::<Result<Vec<_>, _>>()
            })
            .transpose()?;
        let mut geometry_field_views = Vec::new();
        if let Some(raw) = raw_field_views {
            let invalid = || {
                issue(
                    Code::InvalidFieldType,
                    "geometry record field view must identify its authored record owner",
                )
            };
            let mut view_ids = HashSet::new();
            for view in raw.as_array().ok_or_else(invalid)? {
                let view = view.as_object().ok_or_else(invalid)?;
                if view.len() != 2 {
                    return Err(invalid());
                }
                let id = view
                    .get("valueId")
                    .and_then(Value::as_str)
                    .ok_or_else(invalid)?;
                let encoded = id
                    .strip_prefix("record-field-collection:")
                    .ok_or_else(invalid)?;
                let decoded_id: Value = serde_json::from_str(encoded).map_err(|_| invalid())?;
                let parts = decoded_id
                    .as_array()
                    .filter(|parts| {
                        parts.len() == 3
                            || (parts.len() == 4
                                && matches!(parts[3].as_str(), Some("start" | "end" | "center")))
                    })
                    .ok_or_else(invalid)?;
                let valid_field = |parts: &[Value]| {
                    parts.len() == 2 && parts[0].as_str().is_some() && parts[1].as_u64().is_some()
                };
                if parts[0].as_str() != Some(value_id.as_str())
                    || !view_ids.insert(id)
                    || !(valid_field(&parts[1..3])
                        || (parts[1].as_str() == Some("path")
                            && parts[2].as_array().is_some_and(|path| {
                                !path.is_empty()
                                    && path.iter().all(|field| {
                                        field.as_array().is_some_and(|field| valid_field(field))
                                    })
                            })))
                {
                    return Err(invalid());
                }
                let node = super::super::line_geometry_input::decode_collection_node(
                    view.get("node").ok_or_else(invalid)?,
                    "geometry record field view",
                )
                .map_err(|_| invalid())?;
                geometry_field_views.push((id.to_owned(), node));
            }
        }
        decoded.push(ValidatedScalarProgramCollection {
            value_id,
            value: decoded_value,
            geometry_leaf_targets,
            geometry_field_views,
        });
    }
    // A reference member is a nominal singleton, not an arbitrary array.
    // Validate the complete reachable value graph before using its ordinal.
    let nodes: std::collections::HashMap<_, _> = decoded
        .iter()
        .map(|row| (row.value_id.as_str(), &row.value))
        .collect();
    let mut memo = std::collections::HashMap::new();
    for row in &decoded {
        if let ValidatedScalarProgramCollectionValue::Literal(members) = &row.value {
            for member in members {
                if let ValidatedScalarProgramCollectionMember::RecordReference {
                    type_identity,
                    target_value_id,
                    ..
                } = member
                {
                    if !proves_singleton(
                        &nodes,
                        target_value_id,
                        type_identity,
                        &mut HashSet::new(),
                        true,
                        &mut memo,
                    ) {
                        return Err(issue(Code::InvalidFieldType, "scalar program record reference member must identify a nominal singleton or none"));
                    }
                }
            }
        }
    }
    Ok(decoded)
}

pub(super) fn proves_singleton(
    nodes: &std::collections::HashMap<&str, &ValidatedScalarProgramCollectionValue>,
    id: &str,
    nominal: &str,
    active: &mut HashSet<String>,
    allow_none: bool,
    memo: &mut std::collections::HashMap<(String, String, bool), bool>,
) -> bool {
    let key = (id.to_owned(), nominal.to_owned(), allow_none);
    if let Some(proved) = memo.get(&key) {
        return *proved;
    }
    if !active.insert(id.to_owned()) {
        return false;
    }
    let valid = match nodes.get(id).copied() {
        Some(ValidatedScalarProgramCollectionValue::None) => allow_none,
        Some(ValidatedScalarProgramCollectionValue::Literal(members)) => match members.as_slice() {
            [ValidatedScalarProgramCollectionMember::Record { type_identity, .. }] => {
                type_identity == nominal
            }
            [ValidatedScalarProgramCollectionMember::RecordReference {
                type_identity,
                target_value_id,
                ..
            }] => {
                type_identity == nominal
                    && proves_singleton(nodes, target_value_id, nominal, active, allow_none, memo)
            }
            _ => false,
        },
        Some(ValidatedScalarProgramCollectionValue::Alias(target)) => {
            proves_singleton(nodes, target, nominal, active, allow_none, memo)
        }
        Some(ValidatedScalarProgramCollectionValue::If {
            then_value_id,
            else_value_id,
            ..
        }) => {
            proves_singleton(nodes, then_value_id, nominal, active, allow_none, memo)
                && proves_singleton(nodes, else_value_id, nominal, active, allow_none, memo)
        }
        Some(ValidatedScalarProgramCollectionValue::Match { arms, .. }) => {
            !arms.is_empty()
                && arms.iter().all(|arm| {
                    proves_singleton(nodes, &arm.value_id, nominal, active, allow_none, memo)
                })
        }
        Some(ValidatedScalarProgramCollectionValue::Coalesce {
            left_value_id,
            right_value_id,
            ..
        }) => {
            proves_singleton(nodes, left_value_id, nominal, active, true, memo)
                && proves_singleton(nodes, right_value_id, nominal, active, allow_none, memo)
        }
        Some(ValidatedScalarProgramCollectionValue::RecordMap {
            source_value_id,
            source_type_identity,
            result_type_identity,
            ..
        }) => {
            result_type_identity == nominal
                && proves_singleton(
                    nodes,
                    source_value_id,
                    source_type_identity,
                    active,
                    allow_none,
                    memo,
                )
        }
        _ => false,
    };
    active.remove(id);
    memo.insert(key, valid);
    valid
}

fn non_empty_string<'a>(json: &'a Value, context: &str) -> Result<&'a str, ScalarPayloadIssue> {
    json.as_str()
        .filter(|value| !value.is_empty())
        .ok_or_else(|| {
            issue(
                Code::InvalidFieldType,
                format!("{context} must be a non-empty string"),
            )
        })
}

fn require_non_negative_usize(json: &Value, context: &str) -> Result<usize, ScalarPayloadIssue> {
    json.as_u64().map(|value| value as usize).ok_or_else(|| {
        issue(
            Code::InvalidFieldType,
            format!("{context} must be a non-negative integer"),
        )
    })
}

fn decode_record_field_path(
    json: Option<&Value>,
    context: &str,
) -> Result<Option<Vec<ValidatedScalarProgramRecordFieldPathEntry>>, ScalarPayloadIssue> {
    let Some(json) = json else {
        return Ok(None);
    };
    let entries = json.as_array().ok_or_else(|| {
        issue(
            Code::InvalidFieldType,
            format!("{context} fieldPath must be an array"),
        )
    })?;
    let mut decoded = Vec::with_capacity(entries.len());
    for entry in entries {
        let object = as_object(entry, &format!("{context} fieldPath entry"))?;
        reject_unexpected_fields(
            object,
            &["recordStatementId", "fieldIndex"],
            &format!("{context} fieldPath entry"),
        )?;
        decoded.push(ValidatedScalarProgramRecordFieldPathEntry {
            record_statement_id: non_empty_string(
                require_field(
                    object,
                    "recordStatementId",
                    &format!("{context} fieldPath entry"),
                )?,
                &format!("{context} fieldPath entry recordStatementId"),
            )?
            .to_owned(),
            field_index: require_non_negative_usize(
                require_field(object, "fieldIndex", &format!("{context} fieldPath entry"))?,
                &format!("{context} fieldPath entry fieldIndex"),
            )?,
        });
    }
    if decoded.is_empty() {
        return Err(issue(
            Code::InvalidFieldType,
            format!("{context} fieldPath must not be empty"),
        ));
    }
    Ok(Some(decoded))
}

fn decode_record_field_identity(
    json: &Value,
) -> Result<ValidatedScalarProgramRecordFieldIdentity, ScalarPayloadIssue> {
    let object = as_object(json, "scalar program record field identity")?;
    reject_unexpected_fields(
        object,
        &["recordStatementId", "fieldIndex", "type", "fieldPath"],
        "scalar program record field identity",
    )?;
    Ok(ValidatedScalarProgramRecordFieldIdentity {
        record_statement_id: non_empty_string(
            require_field(
                object,
                "recordStatementId",
                "scalar program record field identity",
            )?,
            "scalar program record field identity recordStatementId",
        )?
        .to_owned(),
        field_index: require_non_negative_usize(
            require_field(object, "fieldIndex", "scalar program record field identity")?,
            "scalar program record field identity fieldIndex",
        )?,
        r#type: decode_scalar_type(require_field(
            object,
            "type",
            "scalar program record field identity",
        )?)?,
        field_path: decode_record_field_path(
            object.get("fieldPath"),
            "scalar program record field identity",
        )?,
    })
}

pub(super) fn decode_record_fields(
    json: &Value,
    with_binding_id: bool,
) -> Result<Vec<ValidatedScalarProgramRecordField>, ScalarPayloadIssue> {
    let fields = json.as_array().ok_or_else(|| {
        issue(
            Code::InvalidFieldType,
            "scalar program record fields must be an array",
        )
    })?;
    let mut decoded = Vec::with_capacity(fields.len());
    for field in fields {
        let object = as_object(field, "scalar program record field")?;
        let allowed = if with_binding_id {
            &[
                "recordStatementId",
                "fieldIndex",
                "type",
                "bindingId",
                "fieldPath",
            ][..]
        } else {
            &["recordStatementId", "fieldIndex", "type", "fieldPath"][..]
        };
        reject_unexpected_fields(object, allowed, "scalar program record field")?;
        let binding_id = if with_binding_id {
            Some(
                non_empty_string(
                    require_field(object, "bindingId", "scalar program record field")?,
                    "scalar program record field bindingId",
                )?
                .to_owned(),
            )
        } else {
            None
        };
        decoded.push(ValidatedScalarProgramRecordField {
            record_statement_id: non_empty_string(
                require_field(object, "recordStatementId", "scalar program record field")?,
                "scalar program record field recordStatementId",
            )?
            .to_owned(),
            field_index: require_non_negative_usize(
                require_field(object, "fieldIndex", "scalar program record field")?,
                "scalar program record field fieldIndex",
            )?,
            r#type: decode_scalar_type(require_field(
                object,
                "type",
                "scalar program record field",
            )?)?,
            binding_id: binding_id.unwrap_or_default(),
            field_path: decode_record_field_path(
                object.get("fieldPath"),
                "scalar program record field",
            )?,
        });
    }
    Ok(decoded)
}

fn decode_record_field_bodies(
    json: &Value,
) -> Result<Vec<ValidatedScalarProgramRecordFieldBody>, ScalarPayloadIssue> {
    let fields = json.as_array().ok_or_else(|| {
        issue(
            Code::InvalidFieldType,
            "scalar program record map fields must be an array",
        )
    })?;
    let mut decoded = Vec::with_capacity(fields.len());
    for field in fields {
        let object = as_object(field, "scalar program record map field")?;
        reject_unexpected_fields(
            object,
            &[
                "recordStatementId",
                "fieldIndex",
                "type",
                "body",
                "fieldPath",
            ],
            "scalar program record map field",
        )?;
        decoded.push(ValidatedScalarProgramRecordFieldBody {
            record_statement_id: non_empty_string(
                require_field(
                    object,
                    "recordStatementId",
                    "scalar program record map field",
                )?,
                "scalar program record map field recordStatementId",
            )?
            .to_owned(),
            field_index: require_non_negative_usize(
                require_field(object, "fieldIndex", "scalar program record map field")?,
                "scalar program record map field fieldIndex",
            )?,
            r#type: decode_scalar_type(require_field(
                object,
                "type",
                "scalar program record map field",
            )?)?,
            body: Box::new(validate_typed_expression_payload(require_field(
                object,
                "body",
                "scalar program record map field",
            )?)?),
            field_path: decode_record_field_path(
                object.get("fieldPath"),
                "scalar program record map field",
            )?,
        });
    }
    Ok(decoded)
}

fn decode_declaration(
    json: &Value,
) -> Result<(ScalarType, Result<TypedScalarExpression, String>), ScalarPayloadIssue> {
    let object = as_object(json, "scalar program declaration")?;
    reject_unexpected_fields(
        object,
        &["bindingKind", "declaredType", "initializer"],
        "scalar program declaration",
    )?;
    match non_empty_string(
        require_field(object, "bindingKind", "scalar program declaration")?,
        "scalar program declaration bindingKind",
    )? {
        "const" => {}
        _ => {
            return Err(issue(
                Code::InvalidFieldType,
                "scalar program declaration bindingKind must be const",
            ))
        }
    }
    let declared_type = decode_scalar_type(require_field(
        object,
        "declaredType",
        "scalar program declaration",
    )?)?;
    let initializer = validate_typed_expression_payload(require_field(
        object,
        "initializer",
        "scalar program declaration",
    )?)
    .map_err(|error| error.code.as_str().to_owned());
    Ok((declared_type, initializer))
}

fn decode_statement(
    json: &Value,
    binding_ids: &mut HashSet<String>,
    inspect_binding: Option<&str>,
) -> Result<ValidatedScalarProgramStatement, ScalarPayloadIssue> {
    let object = as_object(json, "scalar program statement")?;
    reject_unexpected_fields(
        object,
        &[
            "kind",
            "bindingId",
            "scopeId",
            "sourceOrder",
            "declaration",
            "iterationOwnerBindingId",
        ],
        "scalar program statement",
    )?;
    if non_empty_string(
        require_field(object, "kind", "scalar program statement")?,
        "scalar program statement kind",
    )? != "declare"
    {
        return Err(issue(
            Code::UnknownKind,
            "unknown scalar program statement kind",
        ));
    }
    let binding_id = non_empty_string(
        require_field(object, "bindingId", "scalar program statement")?,
        "scalar program statement bindingId",
    )?;
    if !binding_ids.insert(binding_id.to_owned()) {
        return Err(issue(
            Code::InvalidBindingId,
            "scalar program bindingId must be unique",
        ));
    }
    // The authored lexical scope remains part of the closed wire contract,
    // but is not the identity of an ordinary iteration execution frame.
    let scope_id = non_empty_string(
        require_field(object, "scopeId", "scalar program statement")?,
        "scalar program statement scopeId",
    )?;
    let iteration_owner_binding_id = object
        .get("iterationOwnerBindingId")
        .map(|value| {
            non_empty_string(value, "scalar program statement iterationOwnerBindingId")
                .map(str::to_owned)
        })
        .transpose()?;
    let source_order = require_field(object, "sourceOrder", "scalar program statement")?
        .as_u64()
        .ok_or_else(|| {
            issue(
                Code::InvalidFieldType,
                "scalar program sourceOrder must be a non-negative integer",
            )
        })? as usize;
    let (declared_type, initializer) = decode_declaration(require_field(
        object,
        "declaration",
        "scalar program statement",
    )?)?;
    Ok(ValidatedScalarProgramStatement {
        binding_id: binding_id.to_owned(),
        inspection_scope_id: (inspect_binding == Some(binding_id)).then(|| scope_id.to_owned()),
        iteration_owner_binding_id,
        source_order,
        declared_type,
        initializer,
    })
}

pub(crate) fn validate_scalar_program_payload(
    json: &Value,
) -> Result<ValidatedScalarProgram, ScalarPayloadIssue> {
    validate_scalar_program_for_inspection(json, None)
}

pub(crate) fn validate_scalar_program_for_inspection(
    json: &Value,
    inspect_binding: Option<&str>,
) -> Result<ValidatedScalarProgram, ScalarPayloadIssue> {
    let object = as_object(json, "scalar program")?;
    reject_unexpected_fields(
        object,
        &["statements", "collectionValues"],
        "scalar program",
    )?;
    let statements = require_field(object, "statements", "scalar program")?
        .as_array()
        .ok_or_else(|| {
            issue(
                Code::InvalidFieldType,
                "scalar program statements must be an array",
            )
        })?;
    let mut binding_ids = HashSet::new();
    let mut decoded = Vec::with_capacity(statements.len());
    for statement in statements {
        decoded.push(decode_statement(
            statement,
            &mut binding_ids,
            inspect_binding,
        )?);
    }
    let collection_values = object
        .get("collectionValues")
        .map(decode_collection_values)
        .transpose()?
        .unwrap_or_default();
    Ok(ValidatedScalarProgram {
        statements: decoded,
        collection_values,
    })
}
