//! IPC payload decode/validation for schema-driven property values. Type and
//! name resolution already happened in the TypeScript frontend; Rust only
//! validates the JSON shape, stable IDs, and the typed AST contract before
//! evaluating an already-compiled source.

use std::collections::{HashMap, HashSet, VecDeque};

use serde_json::Value;

use super::expression_payload::validate_typed_expression_payload;
use super::issue::{ScalarPayloadIssue, ScalarPayloadIssueCode as Code};
use super::json_helpers::{as_object, issue, reject_unexpected_fields, require_field};
use super::mutation_payload::ValidatedBindingVersions;
use super::program_payload::{
    ValidatedScalarProgram, ValidatedScalarProgramCollection,
    ValidatedScalarProgramCollectionMember as Member,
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

type FieldIdentity = ValidatedScalarProgramRecordFieldIdentity;

fn field_owner(field: &FieldIdentity) -> &str {
    field
        .field_path
        .as_deref()
        .and_then(|path| path.first())
        .map(|entry| entry.record_statement_id.as_str())
        .unwrap_or(&field.record_statement_id)
}

fn same_field(left: &FieldIdentity, right: &FieldIdentity) -> bool {
    left.r#type == right.r#type
        && super::bindings::record_field_path_matches(
            &left.record_statement_id,
            left.field_index,
            left.field_path.as_deref(),
            right,
        )
}

#[derive(Clone)]
enum CollectionProof {
    // Neither an absent branch nor an authored empty literal has a member
    // that can contradict an expected type.
    Empty,
    Scalar(ScalarType, Option<FieldIdentity>),
    Record(String, Vec<FieldIdentity>),
}

impl CollectionProof {
    fn scalar_matches(&self, expected: &ScalarType) -> bool {
        matches!(self, Self::Empty) || matches!(self, Self::Scalar(actual, _) if actual == expected)
    }

    fn record_matches(&self, owner: &str, fields: &[FieldIdentity]) -> bool {
        matches!(self, Self::Empty)
            || matches!(self, Self::Record(actual, available) if actual == owner
                && fields.iter().all(|field| field_owner(field) == owner
                    && available.iter().any(|candidate| same_field(candidate, field))))
    }

    // All possible producing branches must agree; for records, only retain
    // fields proven on every nonempty branch.
    fn combine(self, next: &Self) -> Option<Self> {
        Some(match (self, next) {
            (Self::Empty, other) => other.clone(),
            (other, Self::Empty) => other,
            (Self::Scalar(ty, a), Self::Scalar(other, b)) if &ty == other => Self::Scalar(
                ty,
                a.filter(|field| b.as_ref().is_some_and(|b| same_field(field, b))),
            ),
            (Self::Record(owner, mut fields), Self::Record(other, available))
                if &owner == other =>
            {
                fields.retain(|field| {
                    available
                        .iter()
                        .any(|candidate| same_field(candidate, field))
                });
                Self::Record(owner, fields)
            }
            _ => return None,
        })
    }
}

fn binding_field(
    field: &super::program_payload::ValidatedScalarProgramRecordField,
) -> FieldIdentity {
    FieldIdentity {
        record_statement_id: field.record_statement_id.clone(),
        field_index: field.field_index,
        r#type: field.r#type.clone(),
        field_path: field.field_path.clone(),
    }
}

fn compatible_fields(
    owner: &str,
    candidates: impl IntoIterator<Item = (FieldIdentity, bool)>,
) -> Vec<FieldIdentity> {
    let fields: Vec<_> = candidates.into_iter().collect();
    fields
        .iter()
        .filter(|(field, valid)| {
            *valid
                && field_owner(field) == owner
                && fields
                    .iter()
                    .filter(|(other, _)| {
                        super::bindings::record_field_path_matches(
                            &other.record_statement_id,
                            other.field_index,
                            other.field_path.as_deref(),
                            field,
                        )
                    })
                    .count()
                    == 1
        })
        .map(|(field, _)| field.clone())
        .collect()
}

fn collection_proof(
    value: &Collection,
    proofs: &HashMap<&str, CollectionProof>,
    declared_types: &HashMap<&str, &ScalarType>,
) -> Option<CollectionProof> {
    let source = |id: &str| proofs.get(id);
    let compatible_binding = |id: &str, expected: &ScalarType| {
        declared_types
            .get(id)
            .map_or(true, |actual| *actual == expected)
    };
    Some(match value {
        Collection::None => CollectionProof::Empty,
        Collection::Literal(members) => {
            let mut result = CollectionProof::Empty;
            for member in members {
                let proof = match member {
                    Member::Literal { r#type, .. } => CollectionProof::Scalar(r#type.clone(), None),
                    Member::Binding { r#type, binding_id }
                        if compatible_binding(binding_id, r#type) =>
                    {
                        CollectionProof::Scalar(r#type.clone(), None)
                    }
                    Member::Record {
                        type_identity,
                        fields,
                    } => CollectionProof::Record(
                        type_identity.clone(),
                        compatible_fields(
                            type_identity,
                            fields.iter().map(|field| {
                                (
                                    binding_field(field),
                                    compatible_binding(&field.binding_id, &field.r#type),
                                )
                            }),
                        ),
                    ),
                    _ => return None,
                };
                result = result.combine(&proof)?;
            }
            result
        }
        Collection::Map {
            source_value_id,
            source_element_type,
            result_element_type,
            body,
            ..
        } if source(source_value_id)?.scalar_matches(source_element_type)
            && declared_type(body).as_ref() == Some(result_element_type) =>
        {
            CollectionProof::Scalar(result_element_type.clone(), None)
        }
        Collection::RecordMap {
            source_value_id,
            source_type_identity,
            result_type_identity,
            binder_fields,
            fields,
            ..
        } => {
            let input_fields: Vec<_> = binder_fields.iter().map(binding_field).collect();
            if input_fields
                .iter()
                .any(|field| field_owner(field) != source_type_identity)
                || !source(source_value_id)?.record_matches(source_type_identity, &input_fields)
            {
                return None;
            }
            CollectionProof::Record(
                result_type_identity.clone(),
                compatible_fields(
                    result_type_identity,
                    fields.iter().map(|field| {
                        (
                            FieldIdentity {
                                record_statement_id: field.record_statement_id.clone(),
                                field_index: field.field_index,
                                r#type: field.r#type.clone(),
                                field_path: field.field_path.clone(),
                            },
                            declared_type(&field.body).as_ref() == Some(&field.r#type),
                        )
                    }),
                ),
            )
        }
        Collection::RecordField {
            source_value_id,
            field,
        } => {
            let producer = source(source_value_id)?;
            if !producer.record_matches(field_owner(field), std::slice::from_ref(field))
                && !matches!(producer, CollectionProof::Scalar(_, Some(previous)) if same_field(previous, field))
            {
                return None;
            }
            CollectionProof::Scalar(field.r#type.clone(), Some(field.clone()))
        }
        other => collection_branches(other)?
            .into_iter()
            .try_fold(CollectionProof::Empty, |acc, id| acc.combine(source(id)?))?,
    })
}

/// Prove types from decoded producers, not raw loop metadata. Unresolved
/// sources, cycles, and incompatible dependencies cannot seed proofs.
fn collection_proofs<'a>(
    collections: &'a [ValidatedScalarProgramCollection],
    declared_types: &HashMap<&str, &ScalarType>,
    initial_aliases: &HashMap<&'a str, &'a str>,
    mut proofs: HashMap<&'a str, CollectionProof>,
) -> HashMap<&'a str, CollectionProof> {
    let values: HashMap<_, _> = collections
        .iter()
        .map(|collection| (collection.value_id.as_str(), &collection.value))
        .collect();
    let mut ready = VecDeque::new();
    let mut dependents = HashMap::<&str, Vec<&str>>::new();
    let mut remaining = HashMap::<&str, usize>::new();
    for (&id, &value) in &values {
        let sources = match value {
            Collection::Map {
                source_value_id, ..
            }
            | Collection::RecordMap {
                source_value_id, ..
            }
            | Collection::RecordField {
                source_value_id, ..
            } => vec![source_value_id.as_str()],
            other => collection_branches(other).unwrap_or_default(),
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
    for (&id, &source) in initial_aliases {
        if !values.contains_key(id) && !proofs.contains_key(id) {
            remaining.insert(id, 1);
            dependents.entry(source).or_default().push(id);
        }
    }
    ready.extend(proofs.keys().copied());
    while let Some(id) = ready.pop_front() {
        let proven = if let Some(proof) = proofs.get(id) {
            Some(proof.clone())
        } else if let Some(&source) = initial_aliases.get(id) {
            proofs.get(source).cloned()
        } else {
            values
                .get(id)
                .and_then(|value| collection_proof(value, &proofs, declared_types))
        };
        let Some(proof) = proven else {
            continue;
        };
        proofs.insert(id, proof);
        for dependent in dependents.remove(id).into_iter().flatten() {
            let count = remaining.get_mut(dependent).expect("registered dependent");
            *count -= 1;
            if *count == 0 {
                ready.push_back(dependent);
            }
        }
    }
    proofs
}

fn string_ids(proofs: HashMap<&str, CollectionProof>) -> HashSet<&str> {
    proofs
        .into_iter()
        .filter_map(|(id, proof)| proof.scalar_matches(&ScalarType::String).then_some(id))
        .collect()
}

impl ValidatedScalarProgram {
    pub(crate) fn string_collection_value_ids(&self) -> HashSet<&str> {
        let declared_types = self
            .statements
            .iter()
            .map(|statement| (statement.binding_id.as_str(), &statement.declared_type))
            .collect();
        string_ids(collection_proofs(
            &self.collection_values,
            &declared_types,
            &HashMap::new(),
            HashMap::new(),
        ))
    }
}

impl ValidatedBindingVersions {
    pub(crate) fn string_collection_value_ids(&self) -> HashSet<&str> {
        let declared_types = self
            .declared_types
            .iter()
            .map(|(binding_id, declared_type)| (binding_id.as_str(), declared_type))
            .collect();
        // A carry's first value must have a grounded initializer. Only then
        // can its previous value participate in a simultaneous next expression.
        // Remove any assumption whose next branch cannot prove the same type;
        // repeat because one invalid carry may invalidate another.
        let mut carries = HashMap::new();
        let mut collisions = HashSet::new();
        for carry in self
            .immutable_for_groups
            .values()
            .flat_map(|plan| &plan.collection_carries)
        {
            let id = carry.collection_value_id.as_str();
            if carries.insert(id, carry).is_some() {
                collisions.insert(id);
            }
        }
        carries.retain(|id, carry| {
            carry.string_element_type
                && !collisions.contains(id)
                && *id == format!("carry-collection:{}", carry.binding_id)
                && !self
                    .collection_values
                    .iter()
                    .any(|value| value.value_id == *id)
        });
        if carries.is_empty() {
            return string_ids(collection_proofs(
                &self.collection_values,
                &declared_types,
                &HashMap::new(),
                HashMap::new(),
            ));
        }
        let initial_aliases = carries
            .iter()
            .map(|(&id, carry)| (id, carry.initializer_value_id.as_str()))
            .collect();
        let initial = collection_proofs(
            &self.collection_values,
            &declared_types,
            &initial_aliases,
            HashMap::new(),
        );
        carries.retain(|id, _| {
            initial
                .get(id)
                .is_some_and(|proof| proof.scalar_matches(&ScalarType::String))
        });
        loop {
            let seeds = carries
                .keys()
                .map(|&id| (id, CollectionProof::Scalar(ScalarType::String, None)))
                .collect();
            let proofs = collection_proofs(
                &self.collection_values,
                &declared_types,
                &HashMap::new(),
                seeds,
            );
            let before = carries.len();
            carries.retain(|_, carry| {
                [
                    carry.initializer_value_id.as_str(),
                    carry.next_value_id.as_str(),
                ]
                .iter()
                .all(|id| {
                    proofs
                        .get(id)
                        .is_some_and(|proof| proof.scalar_matches(&ScalarType::String))
                })
            });
            if carries.len() == before {
                return string_ids(proofs);
            }
        }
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
        | TypedScalarExpression::LoopMember { r#type, .. }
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
