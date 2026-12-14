//! IPC payload decode/validation for schema-driven property values. Type and
//! name resolution already happened in the TypeScript frontend; Rust only
//! validates the JSON shape, stable IDs, and the typed AST contract before
//! evaluating an already-compiled source.

use std::collections::{HashMap, HashSet, VecDeque};

use serde_json::Value;

use super::expression_payload::validate_typed_expression_payload;
use super::issue::{ScalarPayloadIssue, ScalarPayloadIssueCode as Code};
use super::json_helpers::{as_object, issue, reject_unexpected_fields, require_field};
use super::program_payload::{
    ValidatedScalarProgram, ValidatedScalarProgramCollectionMember as Member,
    ValidatedScalarProgramCollectionValue as Collection, ValidatedScalarProgramRecordFieldIdentity,
};
use super::scalar_payload::decode_scalar_type;
use super::types::{BindingId, ScalarType, TypedScalarExpression};

#[derive(Debug)]
pub(crate) struct ValidatedPropertyBinding {
    pub(crate) element_id: String,
    pub(crate) parameter_key: String,
    pub(crate) binding_id: Option<BindingId>,
    pub(crate) expression: Option<TypedScalarExpression>,
    pub(crate) expected_type: ScalarType,
}

fn collection_branches(value: &Collection) -> Option<Vec<&str>> {
    Some(match value {
        Collection::Alias(source) => vec![source.as_str()],
        Collection::Coalesce {
            left_value_id,
            right_value_id,
        } => vec![left_value_id.as_str(), right_value_id.as_str()],
        Collection::If {
            then_value_id,
            else_value_id,
            ..
        } => vec![then_value_id.as_str(), else_value_id.as_str()],
        Collection::Match { arms, .. } if !arms.is_empty() => {
            arms.iter().map(|arm| arm.value_id.as_str()).collect()
        }
        _ => return None,
    })
}

fn proves_projected_string_type<'a>(
    start: &'a str,
    field: &ValidatedScalarProgramRecordFieldIdentity,
    values: &HashMap<&'a str, &'a Collection>,
    declared_types: &HashMap<&str, &ScalarType>,
) -> bool {
    if field.r#type != ScalarType::String {
        return false;
    }
    let owner_id = field
        .field_path
        .as_deref()
        .and_then(|path| path.first())
        .map(|entry| entry.record_statement_id.as_str())
        .unwrap_or(field.record_statement_id.as_str());
    let matching_path = |record: &str, index, path| {
        super::bindings::record_field_path_matches(record, index, path, field)
    };
    let mut pending = vec![(start, false)];
    let mut active = HashSet::new();
    let mut done = HashSet::new();
    while let Some((id, exit)) = pending.pop() {
        if exit {
            active.remove(id);
            done.insert(id);
            continue;
        }
        if done.contains(id) {
            continue;
        }
        if !active.insert(id) {
            return false;
        }
        let Some(&value) = values.get(id) else {
            return false;
        };
        pending.push((id, true));
        match value {
            Collection::None => {}
            Collection::Literal(members) if members.iter().all(|member| {
                matches!(member, Member::Record {type_identity, fields}
                    if type_identity == owner_id && fields.iter().any(|candidate|
                        matching_path(&candidate.record_statement_id, candidate.field_index, candidate.field_path.as_deref())
                            && candidate.r#type == ScalarType::String
                            && declared_types.get(candidate.binding_id.as_str())
                                .map_or(true, |actual| **actual == ScalarType::String)))
            }) => {}
            Collection::RecordMap { result_type_identity, fields, .. }
                if result_type_identity == owner_id && fields.iter().any(|candidate|
                    matching_path(&candidate.record_statement_id, candidate.field_index, candidate.field_path.as_deref())
                    && candidate.r#type == ScalarType::String
                    && declared_type(&candidate.body) == Some(ScalarType::String)) => {}
            Collection::RecordField {source_value_id, field: forwarded}
                if forwarded.r#type == ScalarType::String && matching_path(
                    &forwarded.record_statement_id, forwarded.field_index, forwarded.field_path.as_deref()
                ) => pending.push((source_value_id, false)),
            other => {
                let Some(branches) = collection_branches(other) else { return false };
                pending.extend(branches.into_iter().map(|branch| (branch, false)));
            }
        }
    }
    true
}

impl ValidatedScalarProgram {
    /// String result evidence from the decoded collection program, not from
    /// the raw loop metadata. An empty literal contributes no contradictory
    /// element, and an absent arm cannot produce a member. Alias/branch
    /// nodes must reach compatible producers on every path. The worklist
    /// leaves missing or cyclic dependencies unproven, without recursion.
    pub(crate) fn string_collection_value_ids(&self) -> HashSet<&str> {
        let declared_types: HashMap<_, _> = self
            .statements
            .iter()
            .map(|statement| (statement.binding_id.as_str(), &statement.declared_type))
            .collect();
        let values: HashMap<_, _> = self
            .collection_values
            .iter()
            .map(|collection| (collection.value_id.as_str(), &collection.value))
            .collect();
        let mut ready = VecDeque::new();
        let mut dependents = HashMap::<&str, Vec<&str>>::new();
        let mut remaining = HashMap::<&str, usize>::new();
        for collection in &self.collection_values {
            let id = collection.value_id.as_str();
            let sources: Vec<&str> = match &collection.value {
                Collection::None => Vec::new(),
                Collection::Literal(members)
                    if members.iter().all(|member| match member {
                        Member::Literal { r#type, .. } => *r#type == ScalarType::String,
                        Member::Binding { r#type, binding_id } => {
                            *r#type == ScalarType::String
                                && declared_types
                                    .get(binding_id.as_str())
                                    .map_or(true, |actual| **actual == ScalarType::String)
                        }
                        Member::Record { .. } => false,
                    }) =>
                {
                    Vec::new()
                }
                Collection::Map {
                    result_element_type,
                    body,
                    ..
                } if *result_element_type == ScalarType::String
                    && declared_type(body) == Some(ScalarType::String) =>
                {
                    Vec::new()
                }
                Collection::RecordField {
                    source_value_id,
                    field,
                } if proves_projected_string_type(
                    source_value_id,
                    field,
                    &values,
                    &declared_types,
                ) =>
                {
                    Vec::new()
                }
                other => {
                    let Some(branches) = collection_branches(other) else {
                        continue;
                    };
                    branches
                }
            };
            if sources.is_empty() {
                ready.push_back(id);
            } else {
                remaining.insert(id, sources.len());
                for source in sources {
                    dependents.entry(source).or_default().push(id);
                }
            }
        }
        let mut verified = HashSet::new();
        while let Some(id) = ready.pop_front() {
            verified.insert(id);
            for dependent in dependents.remove(id).into_iter().flatten() {
                let count = remaining.get_mut(dependent).expect("registered dependent");
                *count -= 1;
                if *count == 0 {
                    ready.push_back(dependent);
                }
            }
        }
        verified
    }
}

pub(crate) fn declared_type(expression: &TypedScalarExpression) -> Option<ScalarType> {
    match expression {
        TypedScalarExpression::NumberLiteral { r#type, .. }
        | TypedScalarExpression::StringLiteral { r#type, .. }
        | TypedScalarExpression::BooleanLiteral { r#type, .. }
        | TypedScalarExpression::NoneLiteral { r#type, .. }
        | TypedScalarExpression::GeometryProperty { r#type, .. } => Some(r#type.clone()),
        TypedScalarExpression::OptionalMember { r#type, .. } => r#type.clone(),
        TypedScalarExpression::ChoiceLiteral { r#type, .. }
        | TypedScalarExpression::Reference { r#type, .. }
        | TypedScalarExpression::CollectionIndex { r#type, .. }
        | TypedScalarExpression::Unary { r#type, .. }
        | TypedScalarExpression::Binary { r#type, .. }
        | TypedScalarExpression::Group { r#type, .. }
        | TypedScalarExpression::ValueIf { r#type, .. }
        | TypedScalarExpression::ValueMatch { r#type, .. }
        | TypedScalarExpression::Call { r#type, .. } => r#type.clone(),
    }
}

pub(crate) fn validate_expression_expected_type(
    expression: &TypedScalarExpression,
    expected_type: &ScalarType,
    context: &str,
) -> Result<(), ScalarPayloadIssue> {
    let Some(actual_type) = declared_type(expression) else {
        return Err(issue(
            Code::InvalidFieldType,
            format!("{context} expression must have a non-null declared type"),
        ));
    };
    if &actual_type != expected_type {
        return Err(issue(
            Code::InvalidFieldType,
            format!("{context} expression type does not match expectedType"),
        ));
    }
    Ok(())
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

fn decode_property_binding(
    json: &Value,
    element_type_by_id: &HashMap<&str, &str>,
    valid_binding_ids: &HashSet<&str>,
    seen_pairs: &mut HashSet<(String, String)>,
) -> Result<ValidatedPropertyBinding, ScalarPayloadIssue> {
    let object = as_object(json, "property binding")?;
    reject_unexpected_fields(
        object,
        &[
            "elementId",
            "parameterKey",
            "bindingId",
            "expression",
            "expectedType",
        ],
        "property binding",
    )?;

    let element_id = non_empty_string(
        require_field(object, "elementId", "property binding")?,
        "property binding elementId",
    )?
    .to_owned();
    let parameter_key = non_empty_string(
        require_field(object, "parameterKey", "property binding")?,
        "property binding parameterKey",
    )?
    .to_owned();
    let binding_id = object
        .get("bindingId")
        .map(|value| non_empty_string(value, "property binding bindingId").map(ToOwned::to_owned))
        .transpose()?;
    let expression = object
        .get("expression")
        .map(validate_typed_expression_payload)
        .transpose()?;
    if binding_id.is_some() == expression.is_some() {
        return Err(issue(
            Code::InvalidFieldType,
            "property binding must contain exactly one of bindingId or expression",
        ));
    }
    let expected_type =
        decode_scalar_type(require_field(object, "expectedType", "property binding")?)?;

    let _element_type = element_type_by_id.get(element_id.as_str()).ok_or_else(|| {
        issue(
            Code::InvalidFieldType,
            format!("property binding elementId \"{element_id}\" does not match any element"),
        )
    })?;

    if !seen_pairs.insert((element_id.clone(), parameter_key.clone())) {
        return Err(issue(
            Code::UnexpectedField,
            format!("duplicate property binding for \"{element_id}:{parameter_key}\""),
        ));
    }

    if let Some(binding_id) = &binding_id {
        if !valid_binding_ids.contains(binding_id.as_str()) {
            return Err(issue(
                Code::InvalidBindingId,
                format!(
                    "property binding bindingId \"{binding_id}\" does not exist in the scalar program"
                ),
            ));
        }
    }
    if let Some(expression) = &expression {
        validate_expression_expected_type(expression, &expected_type, "property binding")?;
    }

    Ok(ValidatedPropertyBinding {
        element_id,
        parameter_key,
        binding_id,
        expression,
        expected_type,
    })
}

/// Decodes and validates the whole `propertyBindings` array. `element_type_by_id`
/// must cover every real element in the document (built by the caller from
/// `input.elements`); `valid_binding_ids` must be exactly the `scalar_program`'s
/// own decoded statement binding ids (an empty set - i.e. no `scalar_program`
/// at all - fails every entry closed, matching the fixed spec: property
/// bindings without a scalar program are a caller-contract violation, never
/// a silent fallback to literal values).
pub(crate) fn validate_property_bindings_payload(
    json: &Value,
    element_type_by_id: &HashMap<&str, &str>,
    valid_binding_ids: &HashSet<&str>,
) -> Result<Vec<ValidatedPropertyBinding>, ScalarPayloadIssue> {
    let array = json
        .as_array()
        .ok_or_else(|| issue(Code::InvalidFieldType, "property bindings must be an array"))?;
    let mut seen_pairs = HashSet::new();
    let mut decoded = Vec::with_capacity(array.len());
    for entry in array {
        decoded.push(decode_property_binding(
            entry,
            element_type_by_id,
            valid_binding_ids,
            &mut seen_pairs,
        )?);
    }
    Ok(decoded)
}
