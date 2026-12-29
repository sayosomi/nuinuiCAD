//! Fail-closed Task 32 decoder for Task 30's already-resolved binding-version
//! graph. This boundary never parses source, resolves names, or creates IDs.

use std::collections::{HashMap, HashSet};

use serde_json::Value;

use super::bindings::record_field_path_matches;
use super::expression_payload::validate_typed_expression_payload;
use super::expression_shape_payload::{
    decode_geometry_carry_collection_target, decode_geometry_target_payload,
};
use super::issue::{ScalarPayloadIssue, ScalarPayloadIssueCode as Code};
use super::json_helpers::{as_object, issue, reject_unexpected_fields, require_field};
use super::program_payload::{
    decode_collection_values, decode_record_fields, ValidatedScalarProgramCollection,
    ValidatedScalarProgramCollectionMember, ValidatedScalarProgramCollectionValue,
    ValidatedScalarProgramRecordFieldIdentity,
};
use super::scalar_payload::{decode_scalar_type, scalar_type_assignable};
use super::types::{
    BindingId, ScalarType, ScalarValue, TypedBuiltinArgument, TypedScalarExpression,
};
use crate::evaluation::conditional_dependency_runtime::encode_identity_tuple;
use crate::evaluation::geometry_value_runtime::{
    decode_geometry_value_construction_payload, decode_geometry_value_occurrence_payload,
    GeometryValueConstruction,
};
use crate::evaluation::line_geometry_input::decode_collection_node;
use crate::evaluation::types::{GeometryInputCollectionNode, GeometryInputTarget};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum InitialState {
    Uncomputed,
    Poisoned,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ValidatedBindingCatalogOrder {
    Source,
    Append,
}

#[derive(Debug)]
pub(crate) enum ValidatedBindingVersionKind {
    Declare {
        initializer: Option<TypedScalarExpression>,
    },
}

#[derive(Debug)]
pub(crate) struct ValidatedBindingVersion {
    pub(crate) version_id: String,
    pub(crate) statement_id: String,
    pub(crate) binding_id: BindingId,
    pub(crate) declared_type: ScalarType,
    pub(crate) source_order: usize,
    pub(crate) catalog_order: Option<ValidatedBindingCatalogOrder>,
    pub(crate) control: Value,
    pub(crate) initial_state: InitialState,
    pub(crate) kind: ValidatedBindingVersionKind,
}

#[derive(Debug)]
pub(crate) struct ValidatedBindingVersions {
    /// Request-local proof for the exact selected ordered initializer only.
    pub(super) record_collection_inspection: Option<(HashSet<usize>, usize)>,
    pub(crate) versions: Vec<ValidatedBindingVersion>,
    pub(crate) binding_ids: HashSet<BindingId>,
    pub(crate) declared_types: HashMap<BindingId, ScalarType>,
    pub(crate) element_source_orders: HashMap<String, usize>,
    pub(crate) conditional_owners_by_element_id: HashMap<String, String>,
    pub(crate) for_group_owners_by_element_id: HashMap<String, ValidatedForGroupOwner>,
    pub(crate) collection_values: Vec<ValidatedScalarProgramCollection>,
    pub(crate) immutable_for_groups: HashMap<String, ValidatedImmutableForGroupPlan>,
    pub(crate) generic_record_projections: HashMap<String, ValidatedRecordIterationProjection>,
    pub(crate) generic_whole_record_aliases: HashMap<String, ValidatedWholeRecordIteration>,
}

#[derive(Debug)]
pub(crate) struct ValidatedImmutableForGroupPlan {
    pub(crate) owner_statement_id: String,
    pub(crate) carries: Vec<ValidatedImmutableForGroupCarry>,
    pub(crate) geometry_carries: Vec<ValidatedImmutableGeometryCarry>,
    pub(crate) collection_carries: Vec<ValidatedImmutableCollectionCarry>,
    pub(crate) geometry_collection_carries: Vec<ValidatedImmutableGeometryCollectionCarry>,
}

#[derive(Debug)]
pub(crate) struct ValidatedImmutableForGroupCarry {
    pub(crate) binding_id: BindingId,
    pub(crate) next_binding_id: BindingId,
    pub(crate) initializer: TypedScalarExpression,
    pub(crate) declared_type: ScalarType,
    pub(crate) next_expression: TypedScalarExpression,
    pub(crate) next_source_order: usize,
}

#[derive(Debug)]
pub(crate) struct ValidatedImmutableGeometryCarry {
    pub(crate) binding_id: BindingId,
    pub(crate) declared_type: super::types::GeometryInterfaceType,
    pub(crate) initializer: ValidatedImmutableGeometryCarryTargetPlan,
    pub(crate) next: ValidatedImmutableGeometryCarryTargetPlan,
    pub(crate) next_source_order: usize,
}

#[derive(Debug)]
pub(crate) enum ValidatedImmutableGeometryCarryTargetPlan {
    Target(super::types::ScalarExpressionResolvedGeometryTarget),
    CollectionIndex(GeometryInputTarget),
    Construction {
        source_statement_id: String,
        source_statement_index: usize,
        occurrence: crate::evaluation::types::GeometryValueOccurrence,
        geometry_type: super::types::GeometryInterfaceType,
        construction: GeometryValueConstruction,
    },
    If {
        condition: TypedScalarExpression,
        then_target: Box<ValidatedImmutableGeometryCarryTargetPlan>,
        else_target: Box<ValidatedImmutableGeometryCarryTargetPlan>,
    },
    Match {
        scrutinee: TypedScalarExpression,
        arms: Vec<(String, ValidatedImmutableGeometryCarryTargetPlan)>,
    },
}

#[derive(Debug)]
pub(crate) struct ValidatedImmutableCollectionCarry {
    pub(crate) binding_id: BindingId,
    pub(crate) collection_value_id: String,
    pub(crate) string_element_type: bool,
    pub(crate) initializer_value_id: String,
    pub(crate) next_value_id: String,
}

#[derive(Debug)]
pub(crate) enum ValidatedImmutableGeometryCollectionSource {
    Value(String),
    Node(Box<GeometryInputCollectionNode>),
}

#[derive(Debug)]
pub(crate) struct ValidatedImmutableGeometryCollectionCarry {
    pub(crate) binding_id: BindingId,
    pub(crate) collection_value_id: String,
    pub(crate) initializer: ValidatedImmutableGeometryCollectionSource,
    pub(crate) next: ValidatedImmutableGeometryCollectionSource,
}

fn collection_subgraph(
    values: &[ValidatedScalarProgramCollection],
    root_value_id: &str,
) -> HashSet<String> {
    let values_by_id = values
        .iter()
        .map(|value| (value.value_id.as_str(), value))
        .collect::<HashMap<_, _>>();
    let mut reachable = HashSet::new();
    let mut pending = vec![root_value_id.to_owned()];
    while let Some(value_id) = pending.pop() {
        if !reachable.insert(value_id.clone()) {
            continue;
        }
        let Some(value) = values_by_id.get(value_id.as_str()) else {
            continue;
        };
        match &value.value {
            ValidatedScalarProgramCollectionValue::Alias(target)
            | ValidatedScalarProgramCollectionValue::GeometryMapCardinality(target) => {
                pending.push(target.clone())
            }
            ValidatedScalarProgramCollectionValue::Coalesce {
                left_value_id,
                right_value_id,
            } => {
                pending.push(left_value_id.clone());
                pending.push(right_value_id.clone());
            }
            ValidatedScalarProgramCollectionValue::Map {
                source_value_id, ..
            }
            | ValidatedScalarProgramCollectionValue::RecordMap {
                source_value_id, ..
            }
            | ValidatedScalarProgramCollectionValue::RecordField {
                source_value_id, ..
            } => pending.push(source_value_id.clone()),
            ValidatedScalarProgramCollectionValue::If {
                then_value_id,
                else_value_id,
                ..
            } => {
                pending.push(then_value_id.clone());
                pending.push(else_value_id.clone());
            }
            ValidatedScalarProgramCollectionValue::Match { arms, .. } => {
                pending.extend(arms.iter().map(|arm| arm.value_id.clone()));
            }
            ValidatedScalarProgramCollectionValue::LoopMemberRecord { .. }
            | ValidatedScalarProgramCollectionValue::None
            | ValidatedScalarProgramCollectionValue::Literal(_)
            | ValidatedScalarProgramCollectionValue::Range { .. } => {}
        }
    }
    reachable
}

fn geometry_input_target_type(
    target: &GeometryInputTarget,
) -> Option<super::types::GeometryInterfaceType> {
    let (geometry_type, point_key) = match target {
        GeometryInputTarget::CapturedUnavailable { .. } | GeometryInputTarget::RangeNumber(_) => {
            return None
        }
        GeometryInputTarget::Drawable {
            geometry_type,
            point_key,
            ..
        }
        | GeometryInputTarget::ForGroupOccurrence {
            geometry_type,
            point_key,
            ..
        }
        | GeometryInputTarget::GeometryValue {
            geometry_type,
            point_key,
            ..
        }
        | GeometryInputTarget::GeometryValueMap {
            geometry_type,
            point_key,
            ..
        } => (geometry_type.as_str(), point_key.as_ref()),
        GeometryInputTarget::Coordinate { .. } => {
            return Some(super::types::GeometryInterfaceType::Point)
        }
        GeometryInputTarget::CollectionValue { .. }
        | GeometryInputTarget::CollectionIndex { .. } => return None,
    };
    if point_key.is_some() {
        Some(super::types::GeometryInterfaceType::Point)
    } else {
        super::types::GeometryInterfaceType::from_wire_name(geometry_type)
    }
}

fn resolved_geometry_target_type(
    target: &super::types::ScalarExpressionResolvedGeometryTarget,
) -> super::types::GeometryInterfaceType {
    if target.point_key.is_some() {
        super::types::GeometryInterfaceType::Point
    } else {
        target.geometry_type
    }
}

fn geometry_type_assignable(
    actual: super::types::GeometryInterfaceType,
    expected: super::types::GeometryInterfaceType,
) -> bool {
    actual == expected
        || matches!(
            (actual, expected),
            (
                super::types::GeometryInterfaceType::Line,
                super::types::GeometryInterfaceType::Path
            )
        )
}

fn geometry_collection_node_assignable(
    node: &GeometryInputCollectionNode,
    expected: super::types::GeometryInterfaceType,
) -> bool {
    match node {
        GeometryInputCollectionNode::None => true,
        GeometryInputCollectionNode::Leaf { targets } => targets.iter().all(|target| {
            geometry_input_target_type(target)
                .is_some_and(|actual| geometry_type_assignable(actual, expected))
        }),
        GeometryInputCollectionNode::CarryReference { geometry_type, .. } => {
            super::types::GeometryInterfaceType::from_wire_name(geometry_type)
                .is_some_and(|actual| geometry_type_assignable(actual, expected))
        }
        GeometryInputCollectionNode::GeometryValueMap { geometry_type, .. } => {
            super::types::GeometryInterfaceType::from_wire_name(geometry_type)
                .is_some_and(|actual| geometry_type_assignable(actual, expected))
        }
        GeometryInputCollectionNode::If {
            then_branch,
            else_branch,
            ..
        } => {
            geometry_collection_node_assignable(then_branch, expected)
                && geometry_collection_node_assignable(else_branch, expected)
        }
        GeometryInputCollectionNode::CapturedMatch { .. } => false,
        GeometryInputCollectionNode::Match { arms, .. } => arms
            .iter()
            .all(|(_, arm)| geometry_collection_node_assignable(arm, expected)),
        GeometryInputCollectionNode::Coalesce {
            left_branch,
            right_branch,
        } => {
            geometry_collection_node_assignable(left_branch, expected)
                && geometry_collection_node_assignable(right_branch, expected)
        }
    }
}

fn geometry_collection_source_assignable(
    source: &ValidatedImmutableGeometryCollectionSource,
    expected: super::types::GeometryInterfaceType,
) -> bool {
    match source {
        // A value source is already compiler-resolved to a declaration-backed
        // collection identity. Its element type is not duplicated in this
        // payload, so the Rust boundary can only validate node sources here.
        ValidatedImmutableGeometryCollectionSource::Value(_) => true,
        ValidatedImmutableGeometryCollectionSource::Node(node) => {
            geometry_collection_node_assignable(node, expected)
        }
    }
}

fn decode_geometry_collection_declared_type(
    value: &Value,
    context: &str,
) -> Result<super::types::GeometryInterfaceType, ScalarPayloadIssue> {
    let object = as_object(value, context)?;
    reject_unexpected_fields(object, &["kind", "elementType"], context)?;
    if string(
        require_field(object, "kind", context)?,
        &format!("{context} kind"),
    )? != "array"
    {
        return Err(issue(
            Code::InvalidFieldType,
            format!("{context} kind must be array"),
        ));
    }
    let element = as_object(
        require_field(object, "elementType", context)?,
        &format!("{context} elementType"),
    )?;
    reject_unexpected_fields(element, &["kind"], &format!("{context} elementType"))?;
    let element_name = string(
        require_field(element, "kind", &format!("{context} elementType"))?,
        &format!("{context} elementType kind"),
    )?;
    super::types::GeometryInterfaceType::from_wire_name(element_name).ok_or_else(|| {
        issue(
            Code::InvalidFieldType,
            format!("{context} elementType kind must be point, line, or path"),
        )
    })
}

fn decode_geometry_carry_declared_type(
    value: &Value,
    context: &str,
) -> Result<super::types::GeometryInterfaceType, ScalarPayloadIssue> {
    let object = as_object(value, context)?;
    reject_unexpected_fields(object, &["kind"], context)?;
    let kind = string(
        require_field(object, "kind", context)?,
        &format!("{context} kind"),
    )?;
    super::types::GeometryInterfaceType::from_wire_name(kind).ok_or_else(|| {
        issue(
            Code::InvalidFieldType,
            format!("{context} kind must be point, line, or path"),
        )
    })
}

#[derive(Debug, Clone)]
pub(crate) struct ValidatedForGroupOwner {
    pub(crate) owner_statement_id: String,
    pub(crate) scope_id: String,
    pub(crate) exit_source_order: usize,
    pub(crate) iteration_binding_id: String,
    pub(crate) module_execution_owner: bool,
    pub(crate) required_direct_parent_owner_statement_id: Option<String>,
    pub(crate) record_projection: Option<ValidatedRecordIterationProjection>,
    pub(crate) whole_record_alias: Option<ValidatedWholeRecordIteration>,
}

#[derive(Debug, Clone)]
pub(crate) struct ValidatedWholeRecordIteration {
    pub(crate) alias_value_id: String,
    pub(crate) member_value_ids: Vec<String>,
    pub(crate) consumer_value_ids: Vec<String>,
    pub(crate) selected_leaves: HashMap<String, Vec<String>>,
}

type RecordSourceLeaf<'a> = (
    &'a str,
    &'a str,
    usize,
    &'a [ValidatedScalarProgramCollectionMember],
);

/// Traverse actual collection control edges and reset literal ordinal only
/// at an alias destination (its own authored declaration). No branch ID
/// suffix is interpreted as an authored source or ordinal.
fn record_source_leaves<'a>(
    nodes: &HashMap<&'a str, &'a ValidatedScalarProgramCollectionValue>,
    source: &'a str,
) -> Option<(bool, Vec<RecordSourceLeaf<'a>>)> {
    enum Step<'a> {
        Declaration(&'a str),
        Visit(&'a str, &'a str),
        Exit(&'a str),
        Complete(&'a str),
    }
    let mut pending = vec![Step::Declaration(source)];
    let mut active = HashSet::new();
    let mut declarations = HashSet::new();
    let mut active_declarations = HashSet::new();
    let mut ordinals = HashMap::<&str, usize>::new();
    let mut selected = false;
    let mut leaves = Vec::new();
    let mut visited_leaves = HashSet::new();
    let mut visited_values = HashSet::new();
    while let Some(step) = pending.pop() {
        match step {
            Step::Declaration(id) => {
                if active_declarations.contains(id) {
                    return None;
                }
                if declarations.contains(id) {
                    continue;
                }
                active_declarations.insert(id);
                pending.push(Step::Complete(id));
                pending.push(Step::Visit(id, id));
            }
            Step::Complete(id) => {
                active_declarations.remove(id);
                declarations.insert(id);
            }
            Step::Exit(id) => {
                active.remove(id);
            }
            Step::Visit(id, declaration) => {
                if !active.insert(id) || !visited_values.insert(id) {
                    return None;
                }
                pending.push(Step::Exit(id));
                match nodes.get(id).copied()? {
                    ValidatedScalarProgramCollectionValue::Alias(target) => {
                        pending.push(Step::Declaration(target))
                    }
                    ValidatedScalarProgramCollectionValue::Literal(members) => {
                        if !visited_leaves.insert(id) {
                            return None;
                        }
                        let ordinal = ordinals.entry(declaration).or_default();
                        leaves.push((id, declaration, *ordinal, members.as_slice()));
                        *ordinal += 1;
                    }
                    ValidatedScalarProgramCollectionValue::None => {}
                    ValidatedScalarProgramCollectionValue::If {
                        then_value_id,
                        else_value_id,
                        ..
                    } => {
                        selected = true;
                        pending.push(Step::Visit(else_value_id, declaration));
                        pending.push(Step::Visit(then_value_id, declaration));
                    }
                    ValidatedScalarProgramCollectionValue::Match { arms, .. } => {
                        if arms.is_empty() {
                            return None;
                        }
                        selected = true;
                        pending.extend(
                            arms.iter()
                                .rev()
                                .map(|arm| Step::Visit(arm.value_id.as_str(), declaration)),
                        );
                    }
                    ValidatedScalarProgramCollectionValue::Coalesce {
                        left_value_id,
                        right_value_id,
                        ..
                    } => {
                        selected = true;
                        pending.push(Step::Visit(right_value_id, declaration));
                        pending.push(Step::Visit(left_value_id, declaration));
                    }
                    _ => return None,
                }
            }
        }
    }
    (!leaves.is_empty()).then_some((selected, leaves))
}

fn literal_record_source_identity(id: &str) -> Option<(Vec<String>, String)> {
    let (document, mut tail) = if let Some(value) = id.strip_prefix("module-collection:") {
        (false, value)
    } else if let Some(value) = id.strip_prefix("module-document-collection:") {
        (true, value)
    } else {
        return Some((Vec::new(), id.to_owned()));
    };
    let mut parts = Vec::new();
    while !tail.is_empty() {
        let (length, body) = tail.split_once(':')?;
        let count = length.parse::<usize>().ok()?;
        let mut units = 0;
        let mut length_bytes = 0;
        for character in body.chars() {
            if units == count {
                break;
            }
            units += character.len_utf16();
            length_bytes += character.len_utf8();
            if units > count {
                return None;
            }
        }
        if count != units {
            return None;
        }
        let part = body.get(..length_bytes)?.to_owned();
        let consumed = tail.len() - body.len() + length_bytes;
        if encode_identity_tuple(std::slice::from_ref(&part)) != tail.get(..consumed)? {
            return None;
        }
        parts.push(part);
        tail = body.get(length_bytes..)?;
    }
    let statement = parts.pop()?;
    if document && parts.len() != 1 {
        return None;
    }
    Some((if document { Vec::new() } else { parts }, statement))
}

fn decode_module_local_optional_record_iteration(
    witness: &Value,
    element: &Value,
    owner_id: &str,
    scope_id: &str,
    iteration_binding_id: &str,
    exit_source_order: usize,
    collections: &[ValidatedScalarProgramCollection],
) -> Result<ValidatedWholeRecordIteration, ScalarPayloadIssue> {
    let label = "Module-local whole optional Record iteration";
    let invalid = || {
        issue(Code::InvalidControlOwner, "Module-local whole optional Record authority does not match its compiled owner or members")
    };
    let witness = as_object(witness, label)?;
    reject_unexpected_fields(
        witness,
        &[
            "elementId",
            "ownerId",
            "iterationBindingId",
            "instancePath",
            "definitionId",
            "authoredLoopId",
            "sourceStatementId",
            "sourceValueId",
            "source",
            "sourceOrder",
            "aliasStatementId",
            "aliasValueId",
            "typeIdentity",
            "memberValueIds",
        ],
        label,
    )?;
    let get = |key| {
        witness
            .get(key)
            .and_then(Value::as_str)
            .filter(|v| !v.is_empty())
            .ok_or_else(invalid)
    };
    let path = witness
        .get("instancePath")
        .and_then(Value::as_array)
        .filter(|p| p.len() == 1)
        .and_then(|p| p[0].as_str())
        .ok_or_else(invalid)?;
    let encode = |parts: &[&str]| {
        encode_identity_tuple(&parts.iter().map(|p| (*p).to_owned()).collect::<Vec<_>>())
    };
    let authored_loop = get("authoredLoopId")?;
    let source = get("sourceStatementId")?;
    let alias = get("aliasStatementId")?;
    let source_value_id = get("sourceValueId")?;
    let alias_value_id = get("aliasValueId")?;
    let nominal = get("typeIdentity")?;
    let source_order = witness
        .get("sourceOrder")
        .and_then(Value::as_f64)
        .filter(|order| order.is_finite() && *order >= 0.0 && *order < exit_source_order as f64)
        .ok_or_else(invalid)?;
    let tuple = encode(&[path, authored_loop]);
    let record_value_id = |id: &str| format!("record-value:{}", serde_json::json!([[path], id]));
    let element_id = element
        .get("id")
        .and_then(Value::as_str)
        .ok_or_else(invalid)?;
    let source_kind = element
        .get("iterationElementValueType")
        .ok_or_else(invalid)?;
    if !path.starts_with("statement:moduleInstance:")
        || !get("definitionId")?.starts_with("statement:moduleDefinition:")
        || !source.starts_with("statement:typedDeclaration:")
        || !alias.starts_with("statement:typedDeclaration:")
        || source == alias
        || get("elementId")? != element_id
        || get("ownerId")? != owner_id
        || get("iterationBindingId")? != iteration_binding_id
        || owner_id != format!("module-owner:{tuple}")
        || iteration_binding_id != format!("module-iteration:{tuple}")
        || scope_id
            != format!(
                "module-instance-scope:{}",
                encode(&[path, &format!("for:{authored_loop}")])
            )
        || element_id
            != format!(
                "module-runtime:{}",
                encode(&["moduleBody", path, authored_loop])
            )
        || element.get("parentGroupId").and_then(Value::as_str)
            != Some(format!("module-runtime:{}", encode(&["moduleInstance", path])).as_str())
        || source_value_id != format!("module-collection:{}", encode(&[path, source]))
        || element
            .get("iterationSourceValueId")
            .and_then(Value::as_str)
            != Some(source_value_id)
        || element.get("iterationSource").and_then(Value::as_str) != Some(get("source")?)
        || element.get("iterationSourceOrder").and_then(Value::as_f64) != Some(source_order)
        || alias_value_id != record_value_id(alias)
        || source_kind.get("kind").and_then(Value::as_str) != Some("optional")
        || source_kind
            .pointer("/valueType/kind")
            .and_then(Value::as_str)
            != Some("record")
        || source_kind
            .pointer("/valueType/identity")
            .and_then(Value::as_str)
            != Some(nominal)
    {
        return Err(invalid());
    }
    decode_whole_record_iteration_members(
        witness
            .get("memberValueIds")
            .and_then(Value::as_array)
            .ok_or_else(invalid)?,
        collections,
        source,
        source_value_id,
        alias_value_id,
        nominal,
        record_value_id,
        None,
        invalid,
    )
}

fn decode_root_optional_record_iteration(
    witness: &Value,
    element: &Value,
    owner: Option<&ValidatedForGroupOwner>,
    collections: &[ValidatedScalarProgramCollection],
) -> Result<ValidatedWholeRecordIteration, ScalarPayloadIssue> {
    let label = "root whole optional Record iteration";
    let invalid = || {
        issue(
            Code::InvalidControlOwner,
            "Root whole optional Record authority does not match its compiled owner or members",
        )
    };
    let witness = as_object(witness, label)?;
    reject_unexpected_fields(
        witness,
        &[
            "elementId",
            "ownerId",
            "iterationBindingId",
            "sourceStatementId",
            "sourceValueId",
            "source",
            "sourceOrder",
            "aliasStatementId",
            "aliasValueId",
            "aliasScopeId",
            "typeIdentity",
            "memberValueIds",
            "explicitNoneOrdinals",
        ],
        label,
    )?;
    let get = |key| {
        witness
            .get(key)
            .and_then(Value::as_str)
            .filter(|v| !v.is_empty())
            .ok_or_else(invalid)
    };
    let id = get("elementId")?;
    let source = get("sourceStatementId")?;
    let alias = get("aliasStatementId")?;
    let alias_value_id = get("aliasValueId")?;
    let nominal = get("typeIdentity")?;
    let scope = get("aliasScopeId")?;
    let iteration_binding = get("iterationBindingId")?;
    let order = witness
        .get("sourceOrder")
        .and_then(Value::as_f64)
        .filter(|order| order.is_finite() && *order >= 0.0)
        .ok_or_else(invalid)?;
    let record_value_id =
        |statement: &str| format!("record-value:{}", serde_json::json!([[], statement]));
    if get("ownerId")? != id
        || scope != format!("for:{id}")
        || iteration_binding != format!("binding:iteration:{id}")
        || element.get("id").and_then(Value::as_str) != Some(id)
        || element.get("type").and_then(Value::as_str) != Some("forGroup")
        || element
            .get("parentGroupId")
            .is_some_and(|parent| !parent.is_null())
        || !source.starts_with("statement:typedDeclaration:")
        || !alias.starts_with("statement:typedDeclaration:")
        || source == alias
        || get("sourceValueId")? != source
        || element
            .get("iterationSourceValueId")
            .and_then(Value::as_str)
            != Some(source)
        || element.get("iterationSource").and_then(Value::as_str) != Some(get("source")?)
        || element.get("iterationSourceOrder").and_then(Value::as_f64) != Some(order)
        || alias_value_id
            != format!(
                "root-iteration-record-alias:{}",
                encode_identity_tuple(&[id.to_owned(), alias.to_owned()])
            )
        || element
            .pointer("/iterationElementValueType/kind")
            .and_then(Value::as_str)
            != Some("optional")
        || element
            .pointer("/iterationElementValueType/valueType/kind")
            .and_then(Value::as_str)
            != Some("record")
        || element
            .pointer("/iterationElementValueType/valueType/identity")
            .and_then(Value::as_str)
            != Some(nominal)
        || owner.is_some_and(|owner| {
            owner.module_execution_owner
                || owner.scope_id != scope
                || owner.owner_statement_id != id
                || owner.iteration_binding_id != iteration_binding
                || order >= owner.exit_source_order as f64
                || owner.whole_record_alias.is_some()
        })
    {
        return Err(invalid());
    }
    // The loop's compiler receipt is independent of the declaration runtime
    // nodes: a redirected Alias or rewritten member cannot authenticate itself.
    let usage = as_object(
        element.get("rootOptionalRecordUse").ok_or_else(invalid)?,
        label,
    )?;
    reject_unexpected_fields(
        usage,
        &["aliasStatementId", "coalesceUses", "explicitNoneOrdinals"],
        label,
    )?;
    if usage.get("aliasStatementId").and_then(Value::as_str) != Some(alias)
        || usage.get("explicitNoneOrdinals") != witness.get("explicitNoneOrdinals")
    {
        return Err(invalid());
    }
    let actual_aliases: HashSet<_> = collections.iter().filter_map(|node| {
        matches!(&node.value, ValidatedScalarProgramCollectionValue::Alias(target) if target == alias_value_id)
            .then_some(node.value_id.as_str())
    }).collect();
    let mut actual_uses = collections.iter().filter_map(|node| match &node.value {
        ValidatedScalarProgramCollectionValue::Coalesce { left_value_id, .. }
            if actual_aliases.contains(left_value_id.as_str()) =>
        {
            Some((node.value_id.as_str(), left_value_id.as_str()))
        }
        _ => None,
    });
    let expected_uses = usage
        .get("coalesceUses")
        .and_then(Value::as_array)
        .filter(|ids| !ids.is_empty() && ids.len() == actual_aliases.len())
        .ok_or_else(invalid)?;
    for expected in expected_uses {
        let expected = as_object(expected, label)?;
        reject_unexpected_fields(expected, &["valueId", "leftValueId"], label)?;
        let (value_id, left_id) = actual_uses.next().ok_or_else(invalid)?;
        if left_id != format!("{value_id}:left")
            || expected.get("valueId").and_then(Value::as_str) != Some(value_id)
            || expected.get("leftValueId").and_then(Value::as_str) != Some(left_id)
        {
            return Err(invalid());
        }
    }
    if actual_uses.next().is_some() {
        return Err(invalid());
    }
    let mut none_ordinals = HashSet::new();
    let mut previous = None;
    for position in witness
        .get("explicitNoneOrdinals")
        .and_then(Value::as_array)
        .ok_or_else(invalid)?
    {
        let position = position
            .as_u64()
            .and_then(|n| usize::try_from(n).ok())
            .ok_or_else(invalid)?;
        if previous.is_some_and(|last| position <= last) || !none_ordinals.insert(position) {
            return Err(invalid());
        }
        previous = Some(position);
    }
    decode_whole_record_iteration_members(
        witness
            .get("memberValueIds")
            .and_then(Value::as_array)
            .ok_or_else(invalid)?,
        collections,
        source,
        source,
        alias_value_id,
        nominal,
        record_value_id,
        Some(&none_ordinals),
        invalid,
    )
}

#[allow(clippy::too_many_arguments)]
fn decode_whole_record_iteration_members(
    members: &[Value],
    collections: &[ValidatedScalarProgramCollection],
    source: &str,
    source_value_id: &str,
    alias_value_id: &str,
    nominal: &str,
    record_value_id: impl Fn(&str) -> String,
    explicit_none_ordinals: Option<&HashSet<usize>>,
    invalid: impl Fn() -> ScalarPayloadIssue + Copy,
) -> Result<ValidatedWholeRecordIteration, ScalarPayloadIssue> {
    let nodes: HashMap<_, _> = collections
        .iter()
        .map(|node| (node.value_id.as_str(), &node.value))
        .collect();
    let Some(ValidatedScalarProgramCollectionValue::Literal(positions)) =
        nodes.get(source_value_id)
    else {
        return Err(invalid());
    };
    if members.len() != positions.len()
        || explicit_none_ordinals
            .is_some_and(|none| none.iter().any(|ordinal| *ordinal >= positions.len()))
    {
        return Err(invalid());
    }
    if nodes.contains_key(alias_value_id) || !nodes.values().any(|node| match node {
        ValidatedScalarProgramCollectionValue::Coalesce { left_value_id, .. } =>
            matches!(nodes.get(left_value_id.as_str()), Some(ValidatedScalarProgramCollectionValue::Alias(target)) if target == alias_value_id),
        _ => false
    }) { return Err(invalid()); }
    let mut member_value_ids = Vec::with_capacity(members.len());
    for (ordinal, member) in members.iter().enumerate() {
        let member_statement = format!(
            "record-array-member:{}",
            encode_identity_tuple(&[source.to_owned(), "0".to_owned(), ordinal.to_string()])
        );
        let id = record_value_id(&member_statement);
        if !matches!(&positions[ordinal], ValidatedScalarProgramCollectionMember::Literal {
            r#type: ScalarType::Number, value: ScalarValue::Number(value)
        } if *value == ordinal as f64)
            || member.as_str() != Some(id.as_str())
        {
            return Err(invalid());
        }
        let member_is_none = matches!(
            nodes.get(id.as_str()),
            Some(ValidatedScalarProgramCollectionValue::None)
        );
        if explicit_none_ordinals.is_some_and(|none| none.contains(&ordinal) != member_is_none) {
            return Err(invalid());
        }
        if member_is_none {
            if nodes.contains_key(format!("{id}:constructor-seed").as_str()) {
                return Err(invalid());
            }
            member_value_ids.push(id);
            continue;
        }
        let seed_id = format!("{id}:constructor-seed");
        if !matches!(nodes.get(id.as_str()), Some(ValidatedScalarProgramCollectionValue::RecordMap {
                source_value_id, source_type_identity, result_type_identity, binder_fields, ..
            }) if source_value_id == &seed_id && source_type_identity == nominal && result_type_identity == nominal && binder_fields.is_empty())
            || !matches!(nodes.get(seed_id.as_str()), Some(ValidatedScalarProgramCollectionValue::Literal(seed))
                if matches!(seed.as_slice(), [ValidatedScalarProgramCollectionMember::Record {type_identity, fields}] if type_identity == nominal && fields.is_empty()))
        {
            return Err(invalid());
        }
        member_value_ids.push(id);
    }
    Ok(ValidatedWholeRecordIteration {
        alias_value_id: alias_value_id.to_owned(),
        member_value_ids,
        consumer_value_ids: Vec::new(),
        selected_leaves: HashMap::new(),
    })
}

#[derive(Debug, Clone)]
pub(crate) struct ValidatedRecordIterationProjection {
    pub(crate) source_value_id: String,
    pub(crate) selected_binder_value_id: Option<String>,
    pub(crate) optional_member_value_ids: Option<Vec<String>>,
    pub(crate) fields: Vec<(BindingId, ValidatedScalarProgramRecordFieldIdentity)>,
}

fn string<'a>(json: &'a Value, context: &str) -> Result<&'a str, ScalarPayloadIssue> {
    json.as_str()
        .filter(|value| !value.is_empty())
        .ok_or_else(|| {
            issue(
                Code::InvalidFieldType,
                format!("{context} must be a non-empty string"),
            )
        })
}

fn integer(json: &Value, context: &str) -> Result<usize, ScalarPayloadIssue> {
    json.as_u64().map(|value| value as usize).ok_or_else(|| {
        issue(
            Code::InvalidSourceOrder,
            format!("{context} must be a non-negative integer"),
        )
    })
}

fn decode_geometry_target(
    value: &Value,
    context: &str,
) -> Result<super::types::ScalarExpressionResolvedGeometryTarget, ScalarPayloadIssue> {
    decode_geometry_target_payload(value)
        .map_err(|error| {
            issue(
                Code::InvalidFieldType,
                format!("{context} is invalid: {error:?}"),
            )
        })?
        .ok_or_else(|| {
            issue(
                Code::InvalidFieldType,
                format!("{context} must not be null"),
            )
        })
}

fn typed_expression_type(expression: &TypedScalarExpression) -> Option<&ScalarType> {
    match expression {
        TypedScalarExpression::NumberLiteral { r#type, .. }
        | TypedScalarExpression::StringLiteral { r#type, .. }
        | TypedScalarExpression::BooleanLiteral { r#type, .. }
        | TypedScalarExpression::NoneLiteral { r#type, .. }
        | TypedScalarExpression::GeometryProperty { r#type, .. } => Some(r#type),
        TypedScalarExpression::ChoiceLiteral { r#type, .. }
        | TypedScalarExpression::Reference { r#type, .. }
        | TypedScalarExpression::LoopMember { r#type, .. }
        | TypedScalarExpression::CollectionIndex { r#type, .. }
        | TypedScalarExpression::OptionalMember { r#type, .. }
        | TypedScalarExpression::Unary { r#type, .. }
        | TypedScalarExpression::Binary { r#type, .. }
        | TypedScalarExpression::Group { r#type, .. }
        | TypedScalarExpression::ValueIf { r#type, .. }
        | TypedScalarExpression::ValueMatch { r#type, .. }
        | TypedScalarExpression::Call { r#type, .. } => r#type.as_ref(),
    }
}

fn geometry_carry_plan_assignable(
    plan: &ValidatedImmutableGeometryCarryTargetPlan,
    expected: super::types::GeometryInterfaceType,
) -> bool {
    match plan {
        ValidatedImmutableGeometryCarryTargetPlan::Target(target) => {
            geometry_type_assignable(resolved_geometry_target_type(target), expected)
        }
        ValidatedImmutableGeometryCarryTargetPlan::CollectionIndex(_) => {
            expected == super::types::GeometryInterfaceType::Point
        }
        ValidatedImmutableGeometryCarryTargetPlan::Construction { geometry_type, .. } => {
            geometry_type_assignable(*geometry_type, expected)
        }
        ValidatedImmutableGeometryCarryTargetPlan::If {
            then_target,
            else_target,
            ..
        } => {
            geometry_carry_plan_assignable(then_target, expected)
                && geometry_carry_plan_assignable(else_target, expected)
        }
        ValidatedImmutableGeometryCarryTargetPlan::Match { arms, .. } => {
            !arms.is_empty()
                && arms
                    .iter()
                    .all(|(_, target)| geometry_carry_plan_assignable(target, expected))
        }
    }
}

fn decode_geometry_carry_target_plan(
    value: &Value,
    context: &str,
) -> Result<ValidatedImmutableGeometryCarryTargetPlan, ScalarPayloadIssue> {
    let object = as_object(value, context)?;
    match object.get("kind").and_then(Value::as_str) {
        Some("geometryValueConstruction") => {
            reject_unexpected_fields(
                object,
                &[
                    "kind",
                    "sourceStatementId",
                    "sourceStatementIndex",
                    "occurrence",
                    "geometryType",
                    "construction",
                ],
                context,
            )?;
            let source_statement_id = string(
                require_field(object, "sourceStatementId", context)?,
                &format!("{context} sourceStatementId"),
            )?
            .to_owned();
            let source_statement_index = integer(
                require_field(object, "sourceStatementIndex", context)?,
                &format!("{context} sourceStatementIndex"),
            )?;
            let occurrence = decode_geometry_value_occurrence_payload(require_field(
                object,
                "occurrence",
                context,
            )?)
            .map_err(|error| {
                issue(
                    Code::InvalidFieldType,
                    format!("{context} occurrence is invalid: {error}"),
                )
            })?;
            if occurrence.source_statement_id != source_statement_id {
                return Err(issue(
                    Code::InvalidFieldType,
                    format!("{context} occurrence must use sourceStatementId"),
                ));
            }
            let geometry_type_name = string(
                require_field(object, "geometryType", context)?,
                &format!("{context} geometryType"),
            )?;
            let geometry_type =
                super::types::GeometryInterfaceType::from_wire_name(geometry_type_name)
                    .ok_or_else(|| {
                        issue(
                            Code::InvalidFieldType,
                            format!("{context} geometryType is unsupported"),
                        )
                    })?;
            let construction = decode_geometry_value_construction_payload(require_field(
                object,
                "construction",
                context,
            )?)
            .map_err(|error| {
                issue(
                    Code::InvalidFieldType,
                    format!("{context} construction is invalid: {error}"),
                )
            })?;
            Ok(ValidatedImmutableGeometryCarryTargetPlan::Construction {
                source_statement_id,
                source_statement_index,
                occurrence,
                geometry_type,
                construction,
            })
        }
        Some("if") => {
            reject_unexpected_fields(
                object,
                &["kind", "condition", "thenTarget", "elseTarget"],
                context,
            )?;
            let condition =
                validate_typed_expression_payload(require_field(object, "condition", context)?)?;
            if typed_expression_type(&condition) != Some(&ScalarType::Boolean) {
                return Err(issue(
                    Code::LiteralTypeMismatch,
                    format!("{context} if condition must have boolean type"),
                ));
            }
            let then_target = decode_geometry_carry_target_plan(
                require_field(object, "thenTarget", context)?,
                context,
            )?;
            let else_target = decode_geometry_carry_target_plan(
                require_field(object, "elseTarget", context)?,
                context,
            )?;
            Ok(ValidatedImmutableGeometryCarryTargetPlan::If {
                condition,
                then_target: Box::new(then_target),
                else_target: Box::new(else_target),
            })
        }
        Some("match") => {
            reject_unexpected_fields(object, &["kind", "scrutinee", "arms"], context)?;
            let scrutinee =
                validate_typed_expression_payload(require_field(object, "scrutinee", context)?)?;
            let scrutinee_type = typed_expression_type(&scrutinee).ok_or_else(|| {
                issue(
                    Code::LiteralTypeMismatch,
                    format!("{context} match scrutinee must be typed"),
                )
            })?;
            let entries = require_field(object, "arms", context)?
                .as_array()
                .ok_or_else(|| {
                    issue(
                        Code::InvalidFieldType,
                        format!("{context} match arms must be an array"),
                    )
                })?;
            let mut arms = Vec::with_capacity(entries.len());
            let mut labels = HashSet::new();
            for arm in entries {
                let arm = as_object(arm, &format!("{context} match arm"))?;
                reject_unexpected_fields(
                    arm,
                    &["label", "target"],
                    &format!("{context} match arm"),
                )?;
                let label = string(
                    require_field(arm, "label", &format!("{context} match arm"))?,
                    &format!("{context} match arm label"),
                )?
                .to_owned();
                if !labels.insert(label.clone()) {
                    return Err(issue(
                        Code::LiteralTypeMismatch,
                        format!("{context} match labels must be unique"),
                    ));
                }
                let target = decode_geometry_carry_target_plan(
                    require_field(arm, "target", &format!("{context} match arm"))?,
                    context,
                )?;
                arms.push((label, target));
            }
            let exhaustive = match scrutinee_type {
                ScalarType::Choice { options } => {
                    labels.len() == options.len()
                        && options.iter().all(|label| labels.contains(label))
                }
                ScalarType::Optional { .. } => {
                    labels.len() == 2 && labels.contains("none") && labels.contains("some")
                }
                _ => false,
            };
            if !exhaustive || arms.is_empty() {
                return Err(issue(
                    Code::LiteralTypeMismatch,
                    format!("{context} match arms must exhaustively cover the scrutinee type"),
                ));
            }
            Ok(ValidatedImmutableGeometryCarryTargetPlan::Match { scrutinee, arms })
        }
        Some("geometryCollectionIndex") => {
            Ok(ValidatedImmutableGeometryCarryTargetPlan::CollectionIndex(
                decode_geometry_carry_collection_target(value)?,
            ))
        }
        _ => Ok(ValidatedImmutableGeometryCarryTargetPlan::Target(
            decode_geometry_target(value, context)?,
        )),
    }
}

fn decode_geometry_collection_source(
    value: &Value,
    context: &str,
) -> Result<ValidatedImmutableGeometryCollectionSource, ScalarPayloadIssue> {
    let object = as_object(value, context)?;
    reject_unexpected_fields(object, &["kind", "valueId", "node"], context)?;
    match string(
        require_field(object, "kind", context)?,
        &format!("{context} kind"),
    )? {
        "value" => Ok(ValidatedImmutableGeometryCollectionSource::Value(
            string(
                require_field(object, "valueId", context)?,
                &format!("{context} valueId"),
            )?
            .to_owned(),
        )),
        "node" => {
            let node = decode_collection_node(
                require_field(object, "node", context)?,
                &format!("{context} node"),
            )
            .map_err(|error| {
                issue(
                    Code::InvalidFieldType,
                    format!("{context} is invalid: {error:?}"),
                )
            })?;
            Ok(ValidatedImmutableGeometryCollectionSource::Node(Box::new(
                node,
            )))
        }
        _ => Err(issue(
            Code::UnknownKind,
            format!("{context} kind must be value or node"),
        )),
    }
}

fn expression_type(expression: &TypedScalarExpression) -> Option<&ScalarType> {
    match expression {
        TypedScalarExpression::NumberLiteral { r#type, .. }
        | TypedScalarExpression::StringLiteral { r#type, .. }
        | TypedScalarExpression::BooleanLiteral { r#type, .. }
        | TypedScalarExpression::NoneLiteral { r#type, .. }
        | TypedScalarExpression::GeometryProperty { r#type, .. } => Some(r#type),
        TypedScalarExpression::OptionalMember { r#type, .. } => r#type.as_ref(),
        TypedScalarExpression::ChoiceLiteral { r#type, .. }
        | TypedScalarExpression::Reference { r#type, .. }
        | TypedScalarExpression::LoopMember { r#type, .. }
        | TypedScalarExpression::CollectionIndex { r#type, .. }
        | TypedScalarExpression::Unary { r#type, .. }
        | TypedScalarExpression::Binary { r#type, .. }
        | TypedScalarExpression::Group { r#type, .. }
        | TypedScalarExpression::ValueIf { r#type, .. }
        | TypedScalarExpression::ValueMatch { r#type, .. }
        | TypedScalarExpression::Call { r#type, .. } => r#type.as_ref(),
    }
}

fn validate_control(json: &Value, scope_id: &str) -> Result<(), ScalarPayloadIssue> {
    let object = as_object(json, "binding version control")?;
    reject_unexpected_fields(
        object,
        &["scopeId", "scopeExitSourceOrder", "ownerChain", "kind"],
        "binding version control",
    )?;
    if string(
        require_field(object, "scopeId", "binding version control")?,
        "binding version control scopeId",
    )? != scope_id
    {
        return Err(issue(
            Code::InvalidControlOwner,
            "binding version control scopeId must match version scopeId",
        ));
    }
    if let Some(exit) = object.get("scopeExitSourceOrder") {
        integer(exit, "binding version control scopeExitSourceOrder")?;
    }
    let owner_chain = require_field(object, "ownerChain", "binding version control")?
        .as_array()
        .ok_or_else(|| {
            issue(
                Code::InvalidControlOwner,
                "binding version control ownerChain must be an array",
            )
        })?;
    for owner in owner_chain {
        let owner = as_object(owner, "binding version control owner")?;
        let kind = string(
            require_field(owner, "kind", "binding version control owner")?,
            "binding version control owner kind",
        )?;
        match kind {
            "conditionalBranch" => {
                reject_unexpected_fields(
                    owner,
                    &[
                        "kind",
                        "ownerStatementId",
                        "branch",
                        "scopeId",
                        "exitSourceOrder",
                    ],
                    "conditional control owner",
                )?;
                string(
                    require_field(owner, "ownerStatementId", "conditional control owner")?,
                    "conditional control ownerStatementId",
                )?;
                integer(
                    require_field(owner, "exitSourceOrder", "conditional control owner")?,
                    "conditional control exitSourceOrder",
                )?;
                match string(
                    require_field(owner, "branch", "conditional control owner")?,
                    "conditional control branch",
                )? {
                    "then" | "else" => {}
                    _ => {
                        return Err(issue(
                            Code::InvalidControlOwner,
                            "conditional control branch must be then or else",
                        ))
                    }
                }
                string(
                    require_field(owner, "scopeId", "conditional control owner")?,
                    "conditional control scopeId",
                )?;
            }
            "forGroup" => {
                reject_unexpected_fields(
                    owner,
                    &[
                        "kind",
                        "ownerStatementId",
                        "scopeId",
                        "exitSourceOrder",
                        "iterationBindingId",
                    ],
                    "forGroup control owner",
                )?;
                string(
                    require_field(owner, "ownerStatementId", "forGroup control owner")?,
                    "forGroup control ownerStatementId",
                )?;
                integer(
                    require_field(owner, "exitSourceOrder", "forGroup control owner")?,
                    "forGroup control exitSourceOrder",
                )?;
                string(
                    require_field(owner, "scopeId", "forGroup control owner")?,
                    "forGroup control scopeId",
                )?;
                if let Some(iteration_binding_id) = owner.get("iterationBindingId") {
                    string(
                        iteration_binding_id,
                        "forGroup control owner iterationBindingId",
                    )?;
                }
            }
            _ => {
                return Err(issue(
                    Code::InvalidControlOwner,
                    "unknown binding version control owner",
                ))
            }
        }
    }
    let kind = string(
        require_field(object, "kind", "binding version control")?,
        "binding version control kind",
    )?;
    let expected = owner_chain
        .last()
        .and_then(Value::as_object)
        .and_then(|owner| owner.get("kind"))
        .and_then(Value::as_str)
        .unwrap_or("linear");
    if kind != expected {
        return Err(issue(
            Code::InvalidControlOwner,
            "binding version control kind disagrees with ownerChain",
        ));
    }
    Ok(())
}

fn decode_initial_state(json: &Value) -> Result<InitialState, ScalarPayloadIssue> {
    let object = as_object(json, "binding version initialState")?;
    let kind = string(
        require_field(object, "kind", "binding version initialState")?,
        "binding version initialState kind",
    )?;
    match kind {
        "uncomputed" => {
            reject_unexpected_fields(object, &["kind"], "uncomputed initialState")?;
            Ok(InitialState::Uncomputed)
        }
        "poisoned" => {
            reject_unexpected_fields(object, &["kind", "reason"], "poisoned initialState")?;
            match string(
                require_field(object, "reason", "poisoned initialState")?,
                "poisoned initialState reason",
            )? {
                "invalid-declaration" | "invalid-dependency" => Ok(InitialState::Poisoned),
                _ => Err(issue(
                    Code::InvalidFieldType,
                    "invalid poisoned initialState reason",
                )),
            }
        }
        _ => Err(issue(
            Code::UnknownKind,
            "unknown binding version initialState kind",
        )),
    }
}

fn decode_version(
    json: &Value,
) -> Result<(ValidatedBindingVersion, Option<String>), ScalarPayloadIssue> {
    let object = as_object(json, "binding version")?;
    let kind = string(
        require_field(object, "kind", "binding version")?,
        "binding version kind",
    )?;
    let allowed = match kind {
        "declare" => &[
            "versionId",
            "statementId",
            "kind",
            "bindingId",
            "bindingKind",
            "declaredType",
            "sourceOrder",
            "catalogOrder",
            "scopeId",
            "scopeExitSourceOrder",
            "control",
            "predecessorId",
            "initialState",
            "initializer",
        ][..],
        _ => return Err(issue(Code::UnknownKind, "unknown binding version kind")),
    };
    reject_unexpected_fields(object, allowed, "binding version")?;
    let version_id = string(
        require_field(object, "versionId", "binding version")?,
        "binding version versionId",
    )?
    .to_owned();
    let statement_id = string(
        require_field(object, "statementId", "binding version")?,
        "binding version statementId",
    )?
    .to_owned();
    let binding_id = string(
        require_field(object, "bindingId", "binding version")?,
        "binding version bindingId",
    )?
    .to_owned();
    let binding_kind = string(
        require_field(object, "bindingKind", "binding version")?,
        "binding version bindingKind",
    )?;
    let scope_id = string(
        require_field(object, "scopeId", "binding version")?,
        "binding version scopeId",
    )?;
    let control = require_field(object, "control", "binding version")?;
    validate_control(control, scope_id)?;
    if let Some(exit) = object.get("scopeExitSourceOrder") {
        integer(exit, "binding version scopeExitSourceOrder")?;
    }
    let source_order = integer(
        require_field(object, "sourceOrder", "binding version")?,
        "binding version sourceOrder",
    )?;
    let catalog_order = object
        .get("catalogOrder")
        .map(
            |value| match string(value, "binding version catalogOrder")? {
                "source" => Ok(ValidatedBindingCatalogOrder::Source),
                "append" => Ok(ValidatedBindingCatalogOrder::Append),
                _ => Err(issue(
                    Code::UnknownKind,
                    "binding version catalogOrder must be source or append",
                )),
            },
        )
        .transpose()?;
    let declared_type =
        decode_scalar_type(require_field(object, "declaredType", "binding version")?)?;
    let predecessor = object
        .get("predecessorId")
        .map(|value| string(value, "binding version predecessorId").map(str::to_owned))
        .transpose()?;
    let initial_state =
        decode_initial_state(require_field(object, "initialState", "binding version")?)?;
    let kind = match kind {
        "declare" => {
            if version_id != statement_id || binding_kind != "const" {
                return Err(issue(
                    Code::InvalidVersionId,
                    "declaration version identity or bindingKind is inconsistent",
                ));
            }
            let initializer = object
                .get("initializer")
                .map(validate_typed_expression_payload)
                .transpose()?;
            if initial_state == InitialState::Uncomputed && initializer.is_none() {
                return Err(issue(
                    Code::MissingField,
                    "uncomputed declaration version requires initializer",
                ));
            }
            if let Some(expression) = initializer.as_ref() {
                if expression_type(expression).map_or(true, |actual| {
                    !scalar_type_assignable(actual, &declared_type)
                }) {
                    return Err(issue(
                        Code::LiteralTypeMismatch,
                        "declaration initializer type must match declaredType",
                    ));
                }
            }
            ValidatedBindingVersionKind::Declare { initializer }
        }
        _ => unreachable!(),
    };
    Ok((
        ValidatedBindingVersion {
            version_id,
            statement_id,
            binding_id,
            declared_type,
            source_order,
            catalog_order,
            control: control.clone(),
            initial_state,
            kind,
        },
        predecessor,
    ))
}

struct OptionalRecordIterationSource<'a> {
    source: &'a str,
    source_value_id: &'a str,
    source_order: usize,
    type_identity: &'a str,
}

#[derive(Default)]
struct OptionalRecordIterationAuthority<'a> {
    owners: HashMap<&'a str, OptionalRecordIterationSource<'a>>,
    schemas: HashMap<&'a str, HashSet<usize>>,
}

fn decode_optional_record_iteration_authority(
    json: Option<&Value>,
) -> Result<OptionalRecordIterationAuthority<'_>, ScalarPayloadIssue> {
    let label = "optional Record iteration authority";
    let Some(json) = json else {
        return Ok(OptionalRecordIterationAuthority::default());
    };
    let authority = as_object(json, label)?;
    reject_unexpected_fields(authority, &["owners", "schemas"], label)?;
    let invalid = || {
        issue(
            Code::InvalidControlOwner,
            "invalid optional Record iteration authority",
        )
    };
    let nonempty_array = |key| {
        require_field(authority, key, label)?
            .as_array()
            .filter(|values| !values.is_empty())
            .ok_or_else(invalid)
    };
    let mut schemas = HashMap::new();
    for raw_schema in nonempty_array("schemas")? {
        let schema = as_object(raw_schema, label)?;
        reject_unexpected_fields(schema, &["typeIdentity", "requiredNumericFields"], label)?;
        let nominal = string(require_field(schema, "typeIdentity", label)?, label)?;
        let fields = require_field(schema, "requiredNumericFields", label)?
            .as_array()
            .filter(|fields| !fields.is_empty())
            .ok_or_else(invalid)?;
        let mut indices = HashSet::new();
        for field in fields {
            if !indices.insert(integer(field, label)?) {
                return Err(invalid());
            }
        }
        if schemas.insert(nominal, indices).is_some() {
            return Err(invalid());
        }
    }
    let mut used_schemas = HashSet::new();
    let mut owners = HashMap::new();
    for raw_owner in nonempty_array("owners")? {
        let owner = as_object(raw_owner, label)?;
        reject_unexpected_fields(
            owner,
            &[
                "ownerId",
                "source",
                "sourceValueId",
                "sourceOrder",
                "typeIdentity",
            ],
            label,
        )?;
        let owner_id = string(require_field(owner, "ownerId", label)?, label)?;
        let type_identity = string(require_field(owner, "typeIdentity", label)?, label)?;
        if !schemas.contains_key(type_identity) {
            return Err(invalid());
        }
        used_schemas.insert(type_identity);
        if owners
            .insert(
                owner_id,
                OptionalRecordIterationSource {
                    source: string(require_field(owner, "source", label)?, label)?,
                    source_value_id: string(require_field(owner, "sourceValueId", label)?, label)?,
                    source_order: integer(require_field(owner, "sourceOrder", label)?, label)?,
                    type_identity,
                },
            )
            .is_some()
        {
            return Err(invalid());
        }
    }
    if used_schemas.len() != schemas.len() {
        return Err(invalid());
    }
    Ok(OptionalRecordIterationAuthority { owners, schemas })
}

// Projected field slots must be present in the nominal singleton's
// declared schema; field evaluation itself remains lazy and can fail.
fn record_singleton_has_field(
    nodes: &HashMap<&str, &ValidatedScalarProgramCollectionValue>,
    value_id: &str,
    field: &ValidatedScalarProgramRecordFieldIdentity,
    allow_none: bool,
    seen: &mut HashSet<String>,
) -> bool {
    if !seen.insert(value_id.to_owned()) {
        return false;
    }
    let expected_type = match &field.r#type {
        ScalarType::Optional { value_type } if allow_none => value_type.as_ref(),
        other => other,
    };
    let valid = match nodes.get(value_id).copied() {
        Some(ValidatedScalarProgramCollectionValue::None) => allow_none,
        Some(ValidatedScalarProgramCollectionValue::Alias(target)) => {
            record_singleton_has_field(nodes, target, field, allow_none, seen)
        }
        Some(ValidatedScalarProgramCollectionValue::Literal(members)) => match members.as_slice() {
            [ValidatedScalarProgramCollectionMember::Record { fields, .. }] => {
                fields
                    .iter()
                    .filter(|candidate| {
                        record_field_path_matches(
                            &candidate.record_statement_id,
                            candidate.field_index,
                            candidate.field_path.as_deref(),
                            field,
                        ) && &candidate.r#type == expected_type
                    })
                    .count()
                    == 1
            }
            [ValidatedScalarProgramCollectionMember::RecordReference {
                target_value_id, ..
            }] => record_singleton_has_field(nodes, target_value_id, field, allow_none, seen),
            _ => false,
        },
        Some(ValidatedScalarProgramCollectionValue::RecordMap { fields, .. }) => {
            fields
                .iter()
                .filter(|candidate| {
                    record_field_path_matches(
                        &candidate.record_statement_id,
                        candidate.field_index,
                        candidate.field_path.as_deref(),
                        field,
                    ) && &candidate.r#type == expected_type
                })
                .count()
                == 1
        }
        Some(ValidatedScalarProgramCollectionValue::If {
            then_value_id,
            else_value_id,
            ..
        }) => {
            record_singleton_has_field(nodes, then_value_id, field, allow_none, seen)
                && record_singleton_has_field(nodes, else_value_id, field, allow_none, seen)
        }
        Some(ValidatedScalarProgramCollectionValue::Match { arms, .. }) => {
            !arms.is_empty()
                && arms.iter().all(|arm| {
                    record_singleton_has_field(nodes, &arm.value_id, field, allow_none, seen)
                })
        }
        Some(ValidatedScalarProgramCollectionValue::Coalesce {
            left_value_id,
            right_value_id,
            ..
        }) => {
            record_singleton_has_field(nodes, left_value_id, field, true, seen)
                && record_singleton_has_field(nodes, right_value_id, field, allow_none, seen)
        }
        _ => false,
    };
    seen.remove(value_id);
    valid
}

fn decode_record_iteration_projection(
    element: &Value,
    json: &Value,
    binder_id: &str,
    collections: &[ValidatedScalarProgramCollection],
    authority: &mut OptionalRecordIterationAuthority<'_>,
    module_members: Option<&[Value]>,
    record_map_binders: &HashMap<&str, &str>,
) -> Result<ValidatedRecordIterationProjection, ScalarPayloadIssue> {
    let label = "record iteration projection";
    let projection = as_object(json, label)?;
    reject_unexpected_fields(
        projection,
        &["typeIdentity", "fields", "optionalMemberValueIds"],
        label,
    )?;
    let optional_members = projection.get("optionalMemberValueIds");
    let canonical_frame = element.get("recordIterationFrame");
    let optional = optional_members.is_some()
        || canonical_frame.is_some()
            && element
                .pointer("/iterationElementValueType/kind")
                .and_then(Value::as_str)
                == Some("optional");
    let nominal_id = string(require_field(projection, "typeIdentity", label)?, label)?;
    let source_value_id = string(
        element
            .get("iterationSourceValueId")
            .unwrap_or(&Value::Null),
        label,
    )?;
    if element.get("iterationElementType").is_some()
        || !element
            .get("iterationSource")
            .and_then(Value::as_str)
            .is_some_and(|source| !source.is_empty())
        || !element
            .get("iterationElementValueType")
            .is_some_and(|kind| {
                let record = if optional {
                    if (module_members.is_none() && element.get("parentGroupId").is_some())
                        || kind.get("kind").and_then(Value::as_str) != Some("optional")
                    {
                        return false;
                    }
                    kind.get("valueType").unwrap_or(&Value::Null)
                } else {
                    kind
                };
                record.get("kind").and_then(Value::as_str) == Some("record")
                    && record.get("identity").and_then(Value::as_str) == Some(nominal_id)
            })
    {
        return Err(issue(
            Code::InvalidFieldType,
            "record iteration must match the compiled nominal element type",
        ));
    }
    let selected_frame = canonical_frame.is_some_and(|f| f.get("selectedLeaves").is_some());
    let nodes: HashMap<_, _> = collections
        .iter()
        .map(|node| (node.value_id.as_str(), &node.value))
        .collect();
    let mut selected_members = Vec::new();
    let empty_members = Vec::new();
    let members: &[ValidatedScalarProgramCollectionMember] = if selected_frame {
        let (true, leaves) = record_source_leaves(&nodes, source_value_id).ok_or_else(|| {
            issue(
                Code::InvalidFieldType,
                "invalid selected Record projection source",
            )
        })?
        else {
            return Err(issue(
                Code::InvalidFieldType,
                "invalid selected Record projection source",
            ));
        };
        selected_members = leaves
            .into_iter()
            .flat_map(|(_, _, _, members)| members.iter())
            .collect::<Vec<_>>();
        &empty_members
    } else if let Some(ValidatedScalarProgramCollectionValue::Literal(members)) =
        nodes.get(source_value_id).copied()
    {
        members
    } else if canonical_frame.is_some() && !optional {
        // A required Record array alias may project its one authenticated
        // literal leaf. Keep the original source ID for reads; the shared
        // frame decoder below independently proves the alias destination,
        // nominal member identities and detached authority.
        let (false, leaves) = record_source_leaves(&nodes, source_value_id).ok_or_else(|| {
            issue(
                Code::InvalidFieldType,
                "invalid static Record projection source",
            )
        })?
        else {
            return Err(issue(
                Code::InvalidFieldType,
                "invalid static Record projection source",
            ));
        };
        let [(_, _, _, members)] = leaves.as_slice() else {
            return Err(issue(
                Code::InvalidFieldType,
                "invalid static Record projection source",
            ));
        };
        members
    } else {
        return Err(issue(
            Code::InvalidFieldType,
            "record iteration projection requires its literal source collection",
        ));
    };
    let fields = decode_record_fields(require_field(projection, "fields", label)?, true)?;
    if fields.is_empty() {
        return Err(issue(
            Code::InvalidFieldType,
            "record iteration projection fields must not be empty",
        ));
    }
    let mut ids = HashSet::new();
    let fields = fields.into_iter().map(|field| {
        let path = field.field_path.as_deref().unwrap_or_default();
        let (Some(root), Some(leaf)) = (path.first(), path.last()) else {
            return Err(issue(Code::InvalidFieldType, "record iteration projection requires a full fieldPath"));
        };
        if root.record_statement_id != nominal_id
            || leaf.record_statement_id != field.record_statement_id || leaf.field_index != field.field_index
            || if optional {
                path.len() != 1 || !matches!(&field.r#type,
                    ScalarType::Optional { value_type } if value_type.as_ref() == &ScalarType::Number)
            } else {
                matches!(field.r#type, ScalarType::Optional { .. })
            }
        {
            return Err(issue(Code::InvalidFieldType, "record iteration projection fieldPath/type disagrees with its nominal owner or leaf"));
        }
        let mut parts = vec![binder_id.to_owned()];
        for entry in path {
            parts.push(entry.record_statement_id.clone());
            parts.push(entry.field_index.to_string());
        }
        let canonical_id = format!("module-collection-binder-field:{}", encode_identity_tuple(&parts));
        if canonical_id != field.binding_id || !ids.insert(canonical_id) {
            return Err(issue(Code::InvalidBindingId, "record iteration projection has duplicate or noncanonical bindingId"));
        }
        Ok((field.binding_id, ValidatedScalarProgramRecordFieldIdentity {
            record_statement_id: field.record_statement_id,
            field_index: field.field_index,
            r#type: field.r#type,
            field_path: field.field_path,
        }))
    }).collect::<Result<Vec<_>, _>>()?;
    if canonical_frame.is_some() {
        // The actual literal RecordReference roster is validated against the
        // shared frame receipt below. Scalar field slots are only projections
        // of that roster; never accept a separate ordinal/member witness.
        if optional_members.is_some() {
            return Err(issue(
                Code::InvalidControlOwner,
                "canonical Record frame contains a separate member roster",
            ));
        }
        if optional && module_members.is_none() {
            let owner = element
                .get("id")
                .and_then(Value::as_str)
                .and_then(|id| authority.owners.remove(id));
            if !owner.is_some_and(|owner| {
                Some(owner.source) == element.get("iterationSource").and_then(Value::as_str)
                    && owner.source_value_id == source_value_id
                    && Some(owner.source_order as u64)
                        == element.get("iterationSourceOrder").and_then(Value::as_u64)
                    && owner.type_identity == nominal_id
                    && authority.schemas.get(nominal_id).is_some_and(|schema| {
                        fields
                            .iter()
                            .all(|(_, field)| schema.contains(&field.field_index))
                    })
            }) {
                return Err(issue(Code::InvalidControlOwner,"canonical optional Record projection disagrees with its lexical source or nominal schema"));
            }
        }
        let invalid = || {
            issue(
                Code::InvalidFieldType,
                "canonical Record projection requires nominal source members",
            )
        };
        let member_ids = (if selected_frame {
            selected_members
        } else {
            members.iter().collect()
        })
        .into_iter()
        .map(|member| match member {
            ValidatedScalarProgramCollectionMember::RecordReference {
                type_identity,
                target_value_id,
                ..
            } if type_identity == nominal_id => Ok(target_value_id.clone()),
            _ => Err(invalid()),
        })
        .collect::<Result<Vec<_>, _>>()?;
        let nodes: HashMap<_, _> = collections
            .iter()
            .map(|node| (node.value_id.as_str(), &node.value))
            .collect();
        if !member_ids.iter().all(|id| {
            fields.iter().all(|(_, field)| {
                record_singleton_has_field(&nodes, id, field, optional, &mut HashSet::new())
            })
        }) {
            return Err(issue(
                Code::InvalidFieldType,
                "canonical Record projection does not match a unique typed member field",
            ));
        }
        return Ok(ValidatedRecordIterationProjection {
            source_value_id: source_value_id.to_owned(),
            selected_binder_value_id: selected_frame.then(|| {
                format!(
                    "record-iteration-binder:{}",
                    encode_identity_tuple(&[binder_id.to_owned()])
                )
            }),
            fields,
            optional_member_value_ids: optional.then_some(member_ids),
        });
    }
    if let Some(raw_ids) = optional_members {
        let owner = element
            .get("id")
            .and_then(Value::as_str)
            .filter(|_| module_members.is_none())
            .and_then(|id| authority.owners.remove(id));
        if module_members.is_none()
            && !owner.is_some_and(|owner| {
                Some(owner.source) == element.get("iterationSource").and_then(Value::as_str)
                    && owner.source_value_id == source_value_id
                    && Some(owner.source_order as u64)
                        == element.get("iterationSourceOrder").and_then(Value::as_u64)
                    && owner.type_identity == nominal_id
                    && authority.schemas.get(nominal_id).is_some_and(|schema| {
                        fields
                            .iter()
                            .all(|(_, field)| schema.contains(&field.field_index))
                    })
            })
        {
            return Err(issue(
                Code::InvalidControlOwner,
                "optional Record iteration disagrees with its lexical source or nominal schema",
            ));
        }
        let invalid = || {
            issue(
                Code::InvalidFieldType,
                "invalid optional Record iteration singleton or ordinal",
            )
        };
        let ids = raw_ids
            .as_array()
            .filter(|ids| {
                ids.len() == members.len()
                    && module_members.map_or(true, |proof| proof.len() == ids.len())
            })
            .ok_or_else(invalid)?;
        let collections_by_id: HashMap<_, _> = collections
            .iter()
            .map(|collection| (collection.value_id.as_str(), &collection.value))
            .collect();
        let mut member_value_ids = Vec::with_capacity(ids.len());
        for (index, (id, ordinal)) in ids.iter().zip(members).enumerate() {
            let id = string(id, label)?;
            let statement_id = format!(
                "record-array-member:{}",
                encode_identity_tuple(&[
                    source_value_id.to_owned(),
                    "0".to_owned(),
                    index.to_string()
                ])
            );
            let canonical = format!("record-value:{}", serde_json::json!([[], statement_id]));
            let module_kind = if let Some(entries) = module_members {
                let proof = as_object(&entries[index], "Module optional Record member")?;
                reject_unexpected_fields(
                    proof,
                    &["kind", "valueId"],
                    "Module optional Record member",
                )?;
                if proof.get("valueId").and_then(Value::as_str) != Some(id) {
                    return Err(invalid());
                }
                Some(
                    proof
                        .get("kind")
                        .and_then(Value::as_str)
                        .ok_or_else(invalid)?,
                )
            } else {
                None
            };
            if (module_kind != Some("named") && canonical != id)
                || !matches!(ordinal, ValidatedScalarProgramCollectionMember::Literal {
                r#type: ScalarType::Number, value: ScalarValue::Number(value)
            } if *value == index as f64)
            {
                return Err(invalid());
            }
            match collections_by_id.get(id) {
                Some(ValidatedScalarProgramCollectionValue::None)
                    if (module_kind.is_none() || module_kind == Some("none"))
                        && !collections_by_id
                            .contains_key(format!("{id}:constructor-seed").as_str()) => {}
                Some(ValidatedScalarProgramCollectionValue::Literal(named))
                    if module_kind == Some("named") =>
                {
                    let canonical_named = id
                        .strip_prefix("record-value:")
                        .and_then(|suffix| serde_json::from_str::<Value>(suffix).ok())
                        .filter(|identity| {
                            identity
                                .get(0)
                                .and_then(Value::as_array)
                                .is_some_and(Vec::is_empty)
                        })
                        .and_then(|identity| {
                            identity.get(1).and_then(Value::as_str).map(str::to_owned)
                        })
                        .is_some_and(|statement_id| {
                            statement_id.starts_with("statement:typedDeclaration:")
                                && id
                                    == format!(
                                        "record-value:{}",
                                        serde_json::json!([[], statement_id])
                                    )
                        });
                    let [ValidatedScalarProgramCollectionMember::Record {
                        type_identity,
                        fields: named_fields,
                    }] = named.as_slice()
                    else {
                        return Err(invalid());
                    };
                    if !canonical_named || type_identity != nominal_id {
                        return Err(invalid());
                    }
                    for (_, field) in &fields {
                        let mut found = named_fields.iter().filter(|candidate| {
                            record_field_path_matches(
                                &candidate.record_statement_id,
                                candidate.field_index,
                                candidate.field_path.as_deref(),
                                field,
                            )
                        });
                        if !found
                            .next()
                            .is_some_and(|item| item.r#type == ScalarType::Number)
                            || found.next().is_some()
                        {
                            return Err(invalid());
                        }
                    }
                }
                Some(ValidatedScalarProgramCollectionValue::RecordMap {
                    source_value_id: seed,
                    source_type_identity,
                    result_type_identity,
                    binder_fields,
                    fields: member_fields,
                    ..
                }) if (module_kind.is_none() || module_kind == Some("inline"))
                    && source_type_identity == nominal_id
                    && result_type_identity == nominal_id
                    && seed == &format!("{id}:constructor-seed")
                    && record_map_binders
                        .get(id)
                        .is_some_and(|binder| *binder == format!("{id}:constructor-binder"))
                    && binder_fields.is_empty() =>
                {
                    if !matches!(collections_by_id.get(seed.as_str()),
                        Some(ValidatedScalarProgramCollectionValue::Literal(seed_members))
                            if matches!(seed_members.as_slice(), [ValidatedScalarProgramCollectionMember::Record {
                                type_identity, fields: seed_fields
                            }] if type_identity == nominal_id && seed_fields.is_empty()))
                    {
                        return Err(invalid());
                    }
                    for (_, field) in &fields {
                        let mut matching = member_fields.iter().filter(|candidate| {
                            record_field_path_matches(
                                &candidate.record_statement_id,
                                candidate.field_index,
                                candidate.field_path.as_deref(),
                                field,
                            )
                        });
                        if !matching
                            .next()
                            .is_some_and(|candidate| candidate.r#type == ScalarType::Number)
                            || matching.next().is_some()
                        {
                            return Err(invalid());
                        }
                    }
                }
                _ => return Err(invalid()),
            }
            member_value_ids.push(id.to_owned());
        }
        return Ok(ValidatedRecordIterationProjection {
            source_value_id: source_value_id.to_owned(),
            fields,
            selected_binder_value_id: None,
            optional_member_value_ids: Some(member_value_ids),
        });
    }
    for member in members {
        let ValidatedScalarProgramCollectionMember::Record {
            type_identity,
            fields: member_fields,
        } = member
        else {
            return Err(issue(
                Code::InvalidFieldType,
                "record iteration source contains a non-record member",
            ));
        };
        if type_identity != nominal_id {
            return Err(issue(
                Code::InvalidFieldType,
                "record iteration source contains a different nominal type",
            ));
        }
        for (_, field) in &fields {
            let mut matches = member_fields.iter().filter(|member_field| {
                record_field_path_matches(
                    &member_field.record_statement_id,
                    member_field.field_index,
                    member_field.field_path.as_deref(),
                    field,
                )
            });
            if !matches
                .next()
                .is_some_and(|member_field| member_field.r#type == field.r#type)
                || matches.next().is_some()
            {
                return Err(issue(
                    Code::InvalidFieldType,
                    "record iteration projection does not match a unique typed member field",
                ));
            }
        }
    }
    Ok(ValidatedRecordIterationProjection {
        source_value_id: source_value_id.to_owned(),
        fields,
        selected_binder_value_id: None,
        optional_member_value_ids: None,
    })
}

struct CollectedReference<'a> {
    id: &'a str,
    is_match_arm_local: bool,
    r#type: Option<&'a ScalarType>,
    projection_only: bool,
}

fn collect_references<'a>(
    expression: &'a TypedScalarExpression,
    output: &mut Vec<CollectedReference<'a>>,
) {
    enum WorkItem<'a> {
        Visit(&'a TypedScalarExpression, bool),
        EnterLocal(&'a str),
        ExitLocal(&'a str),
    }

    let mut work = vec![WorkItem::Visit(expression, false)];
    let mut active_local_bindings = HashMap::<&str, usize>::new();
    while let Some(node) = work.pop() {
        match node {
            WorkItem::EnterLocal(binding_id) => {
                *active_local_bindings.entry(binding_id).or_default() += 1;
            }
            WorkItem::ExitLocal(binding_id) => {
                let remove = if let Some(count) = active_local_bindings.get_mut(binding_id) {
                    *count -= 1;
                    *count == 0
                } else {
                    false
                };
                if remove {
                    active_local_bindings.remove(binding_id);
                }
            }
            WorkItem::Visit(node, projection_only) => {
                let visit = |child| WorkItem::Visit(child, projection_only);
                match node {
                    TypedScalarExpression::Reference {
                        binding_id: Some(id),
                        r#type,
                        ..
                    } => output.push(CollectedReference {
                        id,
                        is_match_arm_local: active_local_bindings.contains_key(id.as_str()),
                        r#type: r#type.as_ref(),
                        projection_only,
                    }),
                    TypedScalarExpression::LoopMember { index, .. } => {
                        if let Some(index) = index {
                            work.push(visit(index));
                        }
                    }
                    TypedScalarExpression::CollectionIndex {
                        index,
                        collection_selection,
                        ..
                    } => {
                        work.push(visit(index));
                        if let Some((selector, _)) = collection_selection {
                            work.push(visit(selector));
                        }
                    }
                    TypedScalarExpression::GeometryProperty {
                        for_group_index,
                        geometry_collection_property_argument,
                        ..
                    } => {
                        // These index expressions were outside ordinary binding
                        // admission. Check their record projections without
                        // changing admission of unrelated references.
                        if let Some(index) = for_group_index {
                            work.push(WorkItem::Visit(index, true));
                        }
                        if let Some(TypedBuiltinArgument::GeometryCollectionArgument {
                            index,
                            ..
                        }) = geometry_collection_property_argument.as_deref()
                        {
                            work.push(WorkItem::Visit(index, true));
                        }
                    }
                    TypedScalarExpression::Unary { operand, .. }
                    | TypedScalarExpression::Group {
                        expression: operand,
                        ..
                    } => work.push(visit(operand)),
                    TypedScalarExpression::Binary { left, right, .. } => {
                        work.push(visit(left));
                        work.push(visit(right));
                    }
                    TypedScalarExpression::ValueIf {
                        condition,
                        then_branch,
                        else_branch,
                        ..
                    } => {
                        work.push(visit(condition));
                        work.push(visit(then_branch));
                        work.push(visit(else_branch));
                    }
                    TypedScalarExpression::ValueMatch {
                        scrutinee, arms, ..
                    } => {
                        for arm in arms.iter().rev() {
                            if let Some(binding_id) = arm.binder_id.as_deref() {
                                work.push(WorkItem::ExitLocal(binding_id));
                                work.push(visit(&arm.expression));
                                work.push(WorkItem::EnterLocal(binding_id));
                            } else {
                                work.push(visit(&arm.expression));
                            }
                        }
                        work.push(visit(scrutinee));
                    }
                    TypedScalarExpression::Call { args, .. } => {
                        for argument in args {
                            match argument {
                                TypedBuiltinArgument::Scalar { expression } => {
                                    work.push(visit(expression));
                                }
                                TypedBuiltinArgument::GeometryCollectionArgument {
                                    index, ..
                                } => {
                                    work.push(WorkItem::Visit(index, true));
                                }
                                TypedBuiltinArgument::GeometryReference { .. }
                                | TypedBuiltinArgument::GeometryEndpoint { .. } => {}
                            }
                        }
                    }
                    TypedScalarExpression::NumberLiteral { .. }
                    | TypedScalarExpression::StringLiteral { .. }
                    | TypedScalarExpression::BooleanLiteral { .. }
                    | TypedScalarExpression::NoneLiteral { .. }
                    | TypedScalarExpression::ChoiceLiteral { .. }
                    | TypedScalarExpression::Reference {
                        binding_id: None, ..
                    }
                    | TypedScalarExpression::OptionalMember { .. } => {}
                }
            }
        }
    }
}

/// Canonical authored scalar prerequisites; local match binders are not
/// independent document bindings. The dependency graph still decides which
/// of these references belong to the presently active branch.
pub(crate) fn document_reference_binding_ids(
    expression: &TypedScalarExpression,
) -> HashSet<String> {
    let mut references = Vec::new();
    collect_references(expression, &mut references);
    references
        .into_iter()
        .filter(|reference| !reference.is_match_arm_local)
        .map(|reference| reference.id.to_owned())
        .collect()
}

pub(crate) fn validate_binding_versions_payload(
    json: &Value,
    elements: &[Value],
) -> Result<ValidatedBindingVersions, ScalarPayloadIssue> {
    validate_binding_versions_for_inspection(json, elements, None)
}

pub(crate) fn validate_binding_versions_for_inspection(
    json: &Value,
    elements: &[Value],
    inspection: Option<&Value>,
) -> Result<ValidatedBindingVersions, ScalarPayloadIssue> {
    let selected = inspection.and_then(super::inspection::InspectionSelector::parse);
    let mut selected_version = None;
    let object = as_object(json, "binding versions payload")?;
    reject_unexpected_fields(
        object,
        &[
            "versions",
            "elementSourceOrders",
            "elementSourceExecutionUnits",
            "conditionalOwners",
            "forGroupOwners",
            "collectionValues",
            "immutableForGroups",
            "optionalRecordIterationAuthority",
            "recordIterationSourceAuthority",
            "moduleRecordIterationAuthority",
            "moduleLocalOptionalRecordIterations",
            "rootOptionalRecordIterations",
            "moduleRequiredRecordCallerAuthority",
            "moduleOptionalRecordCallerAuthority",
        ],
        "binding versions payload",
    )?;
    let version_json = require_field(object, "versions", "binding versions payload")?
        .as_array()
        .ok_or_else(|| issue(Code::InvalidFieldType, "binding versions must be an array"))?;
    let mut versions = Vec::with_capacity(version_json.len());
    let mut version_ids = HashSet::new();
    let mut current_by_binding = HashMap::<String, String>::new();
    let mut declared_types = HashMap::<BindingId, ScalarType>::new();
    let mut previous_order = None;
    for item in version_json {
        let (version, predecessor) = decode_version(item)?;
        if !version_ids.insert(version.version_id.clone()) {
            return Err(issue(
                Code::InvalidVersionId,
                "binding versionId must be unique",
            ));
        }
        if previous_order.is_some_and(|order| order >= version.source_order) {
            return Err(issue(
                Code::InvalidSourceOrder,
                "binding versions must be in strict source order",
            ));
        }
        previous_order = Some(version.source_order);
        let expected_predecessor = current_by_binding.get(&version.binding_id).cloned();
        if predecessor != expected_predecessor {
            return Err(issue(
                Code::InconsistentVersionPredecessor,
                "binding version predecessor is missing or inconsistent",
            ));
        }
        match (&version.kind, declared_types.get(&version.binding_id)) {
            (ValidatedBindingVersionKind::Declare { .. }, None) => {
                declared_types.insert(version.binding_id.clone(), version.declared_type.clone());
            }
            _ => {
                return Err(issue(
                    Code::InvalidBindingId,
                    "binding version target/declaration chain is inconsistent",
                ))
            }
        }
        current_by_binding.insert(version.binding_id.clone(), version.version_id.clone());
        if selected
            .as_ref()
            .is_some_and(|selector| selector.owns_record_collection_declaration(&version))
        {
            selected_version = Some(versions.len());
        }
        versions.push(version);
    }
    let collection_values = object
        .get("collectionValues")
        .map(decode_collection_values)
        .transpose()?
        .unwrap_or_default();
    let mut optional_record_authority =
        decode_optional_record_iteration_authority(object.get("optionalRecordIterationAuthority"))?;
    let mut module_local_record_iterations = HashMap::new();
    let mut module_local_record_aliases = HashSet::new();
    if let Some(entries) = object.get("moduleLocalOptionalRecordIterations") {
        for entry in entries.as_array().ok_or_else(|| {
            issue(
                Code::InvalidFieldType,
                "Module-local Record authority must be an array",
            )
        })? {
            let invalid = || {
                issue(
                    Code::InvalidControlOwner,
                    "duplicate or invalid Module-local Record authority",
                )
            };
            let element_id = entry
                .get("elementId")
                .and_then(Value::as_str)
                .ok_or_else(invalid)?;
            let alias_id = entry
                .get("aliasValueId")
                .and_then(Value::as_str)
                .ok_or_else(invalid)?;
            if !module_local_record_aliases.insert(alias_id)
                || module_local_record_iterations
                    .insert(element_id, entry)
                    .is_some()
            {
                return Err(invalid());
            }
        }
    }
    let mut module_record_authority = HashMap::new();
    if let Some(entries) = object.get("moduleRecordIterationAuthority") {
        let entries = entries.as_array().ok_or_else(|| {
            issue(
                Code::InvalidFieldType,
                "Module Record authority must be an array",
            )
        })?;
        if entries.is_empty() {
            return Err(issue(
                Code::InvalidControlOwner,
                "empty Module Record authority",
            ));
        }
        for witness in entries {
            let witness = as_object(witness, "Module Record authority")?;
            reject_unexpected_fields(
                witness,
                &[
                    "elementId",
                    "ownerId",
                    "iterationBindingId",
                    "parameterValueId",
                    "instancePath",
                    "definitionId",
                    "parameterIndex",
                    "authoredLoopId",
                    "callerSourceValueId",
                    "source",
                    "sourceOrder",
                    "typeIdentity",
                    "numericFields",
                ],
                "Module Record authority",
            )?;
            let id = string(
                require_field(witness, "elementId", "Module Record authority")?,
                "Module Record authority element",
            )?;
            if module_record_authority.insert(id, witness).is_some() {
                return Err(issue(
                    Code::InvalidControlOwner,
                    "duplicate Module Record authority",
                ));
            }
        }
    }
    let mut module_required_callers = HashMap::new();
    let mut used_module_required_callers = HashSet::new();
    if let Some(callers) = object.get("moduleRequiredRecordCallerAuthority") {
        let invalid = || {
            issue(
                Code::InvalidControlOwner,
                "invalid Module required Record caller authority",
            )
        };
        let callers = callers
            .as_array()
            .filter(|callers| !callers.is_empty())
            .ok_or_else(invalid)?;
        for caller in callers {
            let caller = as_object(caller, "Module required Record caller authority")?;
            reject_unexpected_fields(
                caller,
                &["sourceValueId", "typeIdentity", "memberStatementIds"],
                "Module required Record caller authority",
            )?;
            let source_id = caller
                .get("sourceValueId")
                .and_then(Value::as_str)
                .filter(|id| !id.is_empty())
                .ok_or_else(invalid)?;
            let nominal = caller
                .get("typeIdentity")
                .and_then(Value::as_str)
                .filter(|id| !id.is_empty())
                .ok_or_else(invalid)?;
            let ids = caller
                .get("memberStatementIds")
                .and_then(Value::as_array)
                .ok_or_else(invalid)?
                .iter()
                .map(|id| id.as_str().filter(|id| !id.is_empty()).ok_or_else(invalid))
                .collect::<Result<Vec<_>, _>>()?;
            if module_required_callers
                .insert(source_id, (nominal, ids))
                .is_some()
            {
                return Err(invalid());
            }
        }
    }
    let mut module_optional_callers = HashMap::new();
    let mut used_module_optional_callers = HashSet::new();
    if let Some(callers) = object.get("moduleOptionalRecordCallerAuthority") {
        let invalid = || {
            issue(
                Code::InvalidControlOwner,
                "invalid Module optional Record caller authority",
            )
        };
        let callers = callers
            .as_array()
            .filter(|callers| !callers.is_empty())
            .ok_or_else(invalid)?;
        for caller in callers {
            let caller = as_object(caller, "Module optional Record caller authority")?;
            reject_unexpected_fields(
                caller,
                &["sourceValueId", "typeIdentity", "members"],
                "Module optional Record caller authority",
            )?;
            let source_id = caller
                .get("sourceValueId")
                .and_then(Value::as_str)
                .ok_or_else(invalid)?;
            let nominal = caller
                .get("typeIdentity")
                .and_then(Value::as_str)
                .ok_or_else(invalid)?;
            let members = caller
                .get("members")
                .and_then(Value::as_array)
                .ok_or_else(invalid)?;
            if module_optional_callers
                .insert(source_id, (nominal, members))
                .is_some()
            {
                return Err(invalid());
            }
        }
    }
    // The generic RecordMap decoder does not retain the normalized binder
    // identity. Inspect it only for the optional singleton proof boundary.
    let record_map_binders: HashMap<_, _> = if optional_record_authority.owners.is_empty()
        && module_optional_callers.is_empty()
        && !elements
            .iter()
            .any(|element| element.get("recordIterationFrame").is_some())
    {
        HashMap::new()
    } else {
        object
            .get("collectionValues")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter(|value| value.get("kind").and_then(Value::as_str) == Some("recordMap"))
            .filter_map(|value| {
                Some((
                    value.get("valueId")?.as_str()?,
                    value.get("binderId")?.as_str()?,
                ))
            })
            .collect()
    };
    let mut optional_match_binder_ids = HashSet::new();
    let mut collection_local_bindings = HashMap::<String, HashSet<BindingId>>::new();
    for collection in &collection_values {
        let ValidatedScalarProgramCollectionValue::Match { arms, .. } = &collection.value else {
            continue;
        };
        for arm in arms {
            let Some(binder_id) = &arm.binder_id else {
                continue;
            };
            if declared_types.contains_key(binder_id)
                || !optional_match_binder_ids.insert(binder_id.clone())
            {
                return Err(issue(
                    Code::InvalidBindingId,
                    "scalar program optional match binderId must be unique and local",
                ));
            }
            for value_id in collection_subgraph(&collection_values, &arm.value_id) {
                collection_local_bindings
                    .entry(value_id)
                    .or_default()
                    .insert(binder_id.clone());
            }
        }
    }
    let mut immutable_for_groups = HashMap::new();
    if let Some(plans) = object.get("immutableForGroups") {
        let plans = plans.as_array().ok_or_else(|| {
            issue(
                Code::InvalidFieldType,
                "immutableForGroups must be an array",
            )
        })?;
        for plan in plans {
            let plan = as_object(plan, "immutable forGroup plan")?;
            reject_unexpected_fields(
                plan,
                &[
                    "ownerStatementId",
                    "carries",
                    "geometryCarries",
                    "collectionCarries",
                    "geometryCollectionCarries",
                ],
                "immutable forGroup plan",
            )?;
            let owner_statement_id = string(
                require_field(plan, "ownerStatementId", "immutable forGroup plan")?,
                "immutable forGroup ownerStatementId",
            )?
            .to_owned();
            if immutable_for_groups.contains_key(&owner_statement_id) {
                return Err(issue(
                    Code::InvalidBindingId,
                    "immutable forGroup ownerStatementId must be unique",
                ));
            }
            let carry_json = require_field(plan, "carries", "immutable forGroup plan")?
                .as_array()
                .ok_or_else(|| {
                    issue(
                        Code::InvalidFieldType,
                        "immutable forGroup carries must be an array",
                    )
                })?;
            let mut carries = Vec::with_capacity(carry_json.len());
            for carry in carry_json {
                let carry = as_object(carry, "immutable forGroup carry")?;
                reject_unexpected_fields(
                    carry,
                    &[
                        "bindingId",
                        "nextBindingId",
                        "initializer",
                        "declaredType",
                        "nextExpression",
                        "nextSourceOrder",
                    ],
                    "immutable forGroup carry",
                )?;
                let binding_id = string(
                    require_field(carry, "bindingId", "immutable carry")?,
                    "immutable carry bindingId",
                )?
                .to_owned();
                let next_binding_id = string(
                    require_field(carry, "nextBindingId", "immutable carry")?,
                    "immutable carry nextBindingId",
                )?
                .to_owned();
                let declared_type =
                    decode_scalar_type(require_field(carry, "declaredType", "immutable carry")?)?;
                let initializer = validate_typed_expression_payload(require_field(
                    carry,
                    "initializer",
                    "immutable carry",
                )?)?;
                let next_expression = validate_typed_expression_payload(require_field(
                    carry,
                    "nextExpression",
                    "immutable carry",
                )?)?;
                for expression in [&initializer, &next_expression] {
                    if expression_type(expression).map_or(true, |actual| {
                        !scalar_type_assignable(actual, &declared_type)
                    }) {
                        return Err(issue(
                            Code::LiteralTypeMismatch,
                            "immutable carry expression type must match declaredType",
                        ));
                    }
                }
                let next_source_order = integer(
                    require_field(carry, "nextSourceOrder", "immutable carry")?,
                    "immutable carry nextSourceOrder",
                )?;
                carries.push(ValidatedImmutableForGroupCarry {
                    binding_id,
                    next_binding_id,
                    initializer,
                    declared_type,
                    next_expression,
                    next_source_order,
                });
            }
            let mut geometry_carries = Vec::new();
            if let Some(entries) = plan.get("geometryCarries") {
                let entries = entries.as_array().ok_or_else(|| {
                    issue(
                        Code::InvalidFieldType,
                        "immutable forGroup geometryCarries must be an array",
                    )
                })?;
                for carry in entries {
                    let carry = as_object(carry, "immutable geometry carry")?;
                    reject_unexpected_fields(
                        carry,
                        &[
                            "bindingId",
                            "declaredType",
                            "initializerTarget",
                            "nextTarget",
                            "nextSourceOrder",
                        ],
                        "immutable geometry carry",
                    )?;
                    let binding_id = string(
                        require_field(carry, "bindingId", "immutable geometry carry")?,
                        "immutable geometry carry bindingId",
                    )?
                    .to_owned();
                    let declared_type = decode_geometry_carry_declared_type(
                        require_field(carry, "declaredType", "immutable geometry carry")?,
                        "immutable geometry carry declaredType",
                    )?;
                    let initializer_value =
                        require_field(carry, "initializerTarget", "immutable geometry carry")?;
                    let initializer = if initializer_value.get("kind").and_then(Value::as_str)
                        == Some("geometryCollectionIndex")
                    {
                        ValidatedImmutableGeometryCarryTargetPlan::CollectionIndex(
                            decode_geometry_carry_collection_target(initializer_value)?,
                        )
                    } else {
                        ValidatedImmutableGeometryCarryTargetPlan::Target(decode_geometry_target(
                            initializer_value,
                            "immutable geometry carry initializerTarget",
                        )?)
                    };
                    let next = decode_geometry_carry_target_plan(
                        require_field(carry, "nextTarget", "immutable geometry carry")?,
                        "immutable geometry carry nextTarget",
                    )?;
                    let next_source_order = integer(
                        require_field(carry, "nextSourceOrder", "immutable geometry carry")?,
                        "immutable geometry carry nextSourceOrder",
                    )?;
                    if !geometry_carry_plan_assignable(&initializer, declared_type)
                        || !geometry_carry_plan_assignable(&next, declared_type)
                    {
                        return Err(issue(
                            Code::LiteralTypeMismatch,
                            "immutable geometry carry target type must be assignable to declaredType",
                        ));
                    }
                    geometry_carries.push(ValidatedImmutableGeometryCarry {
                        binding_id,
                        declared_type,
                        initializer,
                        next,
                        next_source_order,
                    });
                }
            }
            let mut collection_carries = Vec::new();
            if let Some(entries) = plan.get("collectionCarries") {
                let entries = entries.as_array().ok_or_else(|| {
                    issue(
                        Code::InvalidFieldType,
                        "immutable forGroup collectionCarries must be an array",
                    )
                })?;
                for carry in entries {
                    let carry = as_object(carry, "immutable collection carry")?;
                    reject_unexpected_fields(
                        carry,
                        &[
                            "bindingId",
                            "collectionValueId",
                            "initializerValueId",
                            "nextValueId",
                            "declaredType",
                            "nextSourceOrder",
                        ],
                        "immutable collection carry",
                    )?;
                    integer(
                        require_field(carry, "nextSourceOrder", "immutable collection carry")?,
                        "immutable collection carry nextSourceOrder",
                    )?;
                    let declared_type =
                        require_field(carry, "declaredType", "immutable collection carry")?;
                    let string_element_type = declared_type.get("kind").and_then(Value::as_str)
                        == Some("array")
                        && declared_type.get("elementType").is_some_and(|value| {
                            matches!(decode_scalar_type(value), Ok(ScalarType::String))
                        });
                    collection_carries.push(ValidatedImmutableCollectionCarry {
                        string_element_type,
                        binding_id: string(
                            require_field(carry, "bindingId", "immutable collection carry")?,
                            "immutable collection carry bindingId",
                        )?
                        .to_owned(),
                        collection_value_id: string(
                            require_field(
                                carry,
                                "collectionValueId",
                                "immutable collection carry",
                            )?,
                            "immutable collection carry collectionValueId",
                        )?
                        .to_owned(),
                        initializer_value_id: string(
                            require_field(
                                carry,
                                "initializerValueId",
                                "immutable collection carry",
                            )?,
                            "immutable collection carry initializerValueId",
                        )?
                        .to_owned(),
                        next_value_id: string(
                            require_field(carry, "nextValueId", "immutable collection carry")?,
                            "immutable collection carry nextValueId",
                        )?
                        .to_owned(),
                    });
                }
            }
            let mut geometry_collection_carries = Vec::new();
            if let Some(entries) = plan.get("geometryCollectionCarries") {
                let entries = entries.as_array().ok_or_else(|| {
                    issue(
                        Code::InvalidFieldType,
                        "immutable forGroup geometryCollectionCarries must be an array",
                    )
                })?;
                for carry in entries {
                    let carry = as_object(carry, "immutable geometry collection carry")?;
                    reject_unexpected_fields(
                        carry,
                        &[
                            "bindingId",
                            "collectionValueId",
                            "initializer",
                            "next",
                            "declaredType",
                            "nextSourceOrder",
                        ],
                        "immutable geometry collection carry",
                    )?;
                    integer(
                        require_field(
                            carry,
                            "nextSourceOrder",
                            "immutable geometry collection carry",
                        )?,
                        "immutable geometry collection carry nextSourceOrder",
                    )?;
                    let declared_type = decode_geometry_collection_declared_type(
                        require_field(
                            carry,
                            "declaredType",
                            "immutable geometry collection carry",
                        )?,
                        "immutable geometry collection carry declaredType",
                    )?;
                    let initializer = decode_geometry_collection_source(
                        require_field(carry, "initializer", "immutable geometry collection carry")?,
                        "immutable geometry collection carry initializer",
                    )?;
                    let next = decode_geometry_collection_source(
                        require_field(carry, "next", "immutable geometry collection carry")?,
                        "immutable geometry collection carry next",
                    )?;
                    if !geometry_collection_source_assignable(&initializer, declared_type)
                        || !geometry_collection_source_assignable(&next, declared_type)
                    {
                        return Err(issue(
                            Code::LiteralTypeMismatch,
                            "immutable geometry collection carry source type must be assignable to declaredType",
                        ));
                    }
                    geometry_collection_carries.push(ValidatedImmutableGeometryCollectionCarry {
                        binding_id: string(
                            require_field(
                                carry,
                                "bindingId",
                                "immutable geometry collection carry",
                            )?,
                            "immutable geometry collection carry bindingId",
                        )?
                        .to_owned(),
                        collection_value_id: string(
                            require_field(
                                carry,
                                "collectionValueId",
                                "immutable geometry collection carry",
                            )?,
                            "immutable geometry collection carry collectionValueId",
                        )?
                        .to_owned(),
                        initializer,
                        next,
                    });
                }
            }
            immutable_for_groups.insert(
                owner_statement_id.clone(),
                ValidatedImmutableForGroupPlan {
                    owner_statement_id,
                    carries,
                    geometry_carries,
                    collection_carries,
                    geometry_collection_carries,
                },
            );
        }
    }
    // Carry declarations and their `next` expressions are immutable loop
    // state, not temporal versions. They still belong to the resolved binding
    // namespace so expressions can reference them at the Rust boundary.
    let mut binding_ids = declared_types.keys().cloned().collect::<HashSet<_>>();
    for plan in immutable_for_groups.values() {
        for carry in &plan.carries {
            binding_ids.insert(carry.binding_id.clone());
            declared_types.insert(carry.binding_id.clone(), carry.declared_type.clone());
            binding_ids.insert(carry.next_binding_id.clone());
            declared_types.insert(carry.next_binding_id.clone(), carry.declared_type.clone());
        }
        for carry in &plan.geometry_carries {
            binding_ids.insert(carry.binding_id.clone());
        }
        for carry in &plan.collection_carries {
            binding_ids.insert(carry.binding_id.clone());
        }
        for carry in &plan.geometry_collection_carries {
            binding_ids.insert(carry.binding_id.clone());
        }
    }
    for collection in &collection_values {
        if let super::program_payload::ValidatedScalarProgramCollectionValue::Literal(members) =
            &collection.value
        {
            for member in members {
                if let ValidatedScalarProgramCollectionMember::Binding { binding_id, .. } = member {
                    if !binding_ids.contains(binding_id)
                        && !collection_local_bindings
                            .get(&collection.value_id)
                            .is_some_and(|local_ids| local_ids.contains(binding_id))
                    {
                        return Err(issue(
                            Code::InvalidBindingId,
                            "scalar program collection member references an unknown bindingId",
                        ));
                    }
                }
            }
        }
    }
    // Iteration bindings are issued by the compiler catalog, not by a typed
    // declaration version. Their exact owner/canonical form is validated with
    // `forGroupOwners` below; accepting only listed ids here keeps reference
    // validation fail-closed without forcing a second source parse.
    let listed_iteration_binding_ids = object
        .get("forGroupOwners")
        .and_then(Value::as_array)
        .map(|owners| {
            owners
                .iter()
                .filter_map(|owner| owner.get("iterationBindingId").and_then(Value::as_str))
                .collect::<HashSet<_>>()
        })
        .unwrap_or_default();
    let source_json = require_field(object, "elementSourceOrders", "binding versions payload")?
        .as_array()
        .ok_or_else(|| {
            issue(
                Code::InvalidElementSourceOrder,
                "elementSourceOrders must be an array",
            )
        })?;
    if source_json.len() != elements.len() {
        return Err(issue(
            Code::InvalidElementSourceOrder,
            "elementSourceOrders must cover every input element",
        ));
    }
    let mut element_source_orders = HashMap::new();
    let element_source_execution_units = object
        .get("elementSourceExecutionUnits")
        .map(|value| {
            let unit_json = value.as_array().ok_or_else(|| {
                issue(
                    Code::InvalidElementSourceOrder,
                    "elementSourceExecutionUnits must be an array",
                )
            })?;
            if unit_json.len() != elements.len() {
                return Err(issue(
                    Code::InvalidElementSourceOrder,
                    "elementSourceExecutionUnits must cover every input element",
                ));
            }
            let mut units = HashMap::new();
            for (index, item) in unit_json.iter().enumerate() {
                let item = as_object(item, "element source execution unit")?;
                reject_unexpected_fields(
                    item,
                    &["elementId", "executionUnit"],
                    "element source execution unit",
                )?;
                let id = string(
                    require_field(item, "elementId", "element source execution unit")?,
                    "element source execution unit elementId",
                )?;
                let expected = elements[index]
                    .get("id")
                    .and_then(Value::as_str)
                    .ok_or_else(|| {
                        issue(
                            Code::InvalidElementSourceOrder,
                            "input element id is missing",
                        )
                    })?;
                if id != expected
                    || units
                        .insert(
                            id.to_owned(),
                            integer(
                                require_field(
                                    item,
                                    "executionUnit",
                                    "element source execution unit",
                                )?,
                                "element source execution unit executionUnit",
                            )?,
                        )
                        .is_some()
                {
                    return Err(issue(
                        Code::InvalidElementSourceOrder,
                        "elementSourceExecutionUnits contains an unknown or duplicate element id",
                    ));
                }
            }
            Ok(units)
        })
        .transpose()?;
    let mut prior_source_order = None;
    let mut prior_execution_unit = None;
    for (index, item) in source_json.iter().enumerate() {
        let item = as_object(item, "element source order")?;
        reject_unexpected_fields(item, &["elementId", "sourceOrder"], "element source order")?;
        let id = string(
            require_field(item, "elementId", "element source order")?,
            "element source order elementId",
        )?;
        let expected = elements[index]
            .get("id")
            .and_then(Value::as_str)
            .ok_or_else(|| {
                issue(
                    Code::InvalidElementSourceOrder,
                    "input element id is missing",
                )
            })?;
        if id != expected
            || element_source_orders
                .insert(
                    id.to_owned(),
                    integer(
                        require_field(item, "sourceOrder", "element source order")?,
                        "element source order sourceOrder",
                    )?,
                )
                .is_some()
        {
            return Err(issue(
                Code::InvalidElementSourceOrder,
                "elementSourceOrders contains an unknown or duplicate element id",
            ));
        }
        let order = element_source_orders[id];
        if prior_source_order.is_some_and(|previous| previous > order) {
            return Err(issue(
                Code::InvalidElementSourceOrder,
                "elementSourceOrders must not move backwards",
            ));
        }
        if prior_source_order == Some(order) {
            let Some(units) = element_source_execution_units.as_ref() else {
                return Err(issue(
                    Code::InvalidElementSourceOrder,
                    "elementSourceOrders must be strict source order unless execution units are explicit",
                ));
            };
            let execution_unit = units.get(id).copied().ok_or_else(|| {
                issue(
                    Code::InvalidElementSourceOrder,
                    "elementSourceExecutionUnits is missing an element",
                )
            })?;
            if prior_execution_unit != Some(execution_unit) {
                return Err(issue(
                    Code::InvalidElementSourceOrder,
                    "equal element source positions must belong to one execution unit",
                ));
            }
        }
        prior_execution_unit = element_source_execution_units
            .as_ref()
            .and_then(|units| units.get(id).copied());
        prior_source_order = Some(order);
    }
    let empty_conditional_owners = Value::Array(Vec::new());
    let conditional_owners_json = object
        .get("conditionalOwners")
        .unwrap_or(&empty_conditional_owners)
        .as_array()
        .ok_or_else(|| {
            issue(
                Code::InvalidControlOwner,
                "conditionalOwners must be an array",
            )
        })?;
    let conditional_elements = elements
        .iter()
        .filter(|element| element.get("type").and_then(Value::as_str) == Some("conditionalGroup"))
        .filter_map(|element| element.get("id").and_then(Value::as_str))
        .collect::<HashSet<_>>();
    let mut conditional_owners_by_element_id = HashMap::new();
    let mut conditional_owner_ids = HashSet::new();
    for owner in conditional_owners_json {
        let owner = as_object(owner, "conditional mutation owner")?;
        reject_unexpected_fields(
            owner,
            &["ownerStatementId", "elementId"],
            "conditional mutation owner",
        )?;
        let owner_id = string(
            require_field(owner, "ownerStatementId", "conditional mutation owner")?,
            "conditional mutation ownerStatementId",
        )?
        .to_owned();
        let element_id = string(
            require_field(owner, "elementId", "conditional mutation owner")?,
            "conditional mutation owner elementId",
        )?
        .to_owned();
        if !conditional_elements.contains(element_id.as_str())
            || !conditional_owner_ids.insert(owner_id.clone())
            || conditional_owners_by_element_id
                .insert(element_id, owner_id)
                .is_some()
        {
            return Err(issue(
                Code::InvalidControlOwner,
                "conditionalOwners contains an unknown or duplicate owner",
            ));
        }
    }
    for version in &versions {
        let Some(chain) = version.control.get("ownerChain").and_then(Value::as_array) else {
            continue;
        };
        for owner in chain {
            if owner.get("kind").and_then(Value::as_str) == Some("conditionalBranch") {
                let id = owner
                    .get("ownerStatementId")
                    .and_then(Value::as_str)
                    .unwrap_or_default();
                if !conditional_owner_ids.contains(id) {
                    return Err(issue(
                        Code::InvalidControlOwner,
                        "conditional owner chain has no matching conditionalOwners entry",
                    ));
                }
            }
        }
    }
    let for_group_json = object
        .get("forGroupOwners")
        .unwrap_or(&empty_conditional_owners)
        .as_array()
        .ok_or_else(|| issue(Code::InvalidControlOwner, "forGroupOwners must be an array"))?;
    let elements_by_id = elements
        .iter()
        .filter_map(|element| {
            element
                .get("id")
                .and_then(Value::as_str)
                .map(|id| (id, element))
        })
        .collect::<HashMap<_, _>>();
    let mut for_group_owners_by_element_id = HashMap::new();
    let mut for_group_owner_ids = HashSet::new();
    let mut module_execution_owner_ids = HashSet::new();
    for owner in for_group_json {
        let owner = as_object(owner, "forGroup mutation owner")?;
        reject_unexpected_fields(
            owner,
            &[
                "ownerStatementId",
                "elementId",
                "scopeId",
                "exitSourceOrder",
                "iterationBindingId",
                "moduleExecutionOwner",
                "requiredDirectParentOwnerStatementId",
            ],
            "forGroup mutation owner",
        )?;
        let module_execution_owner = match owner.get("moduleExecutionOwner") {
            Some(Value::Bool(true)) => true,
            Some(_) => {
                return Err(issue(
                    Code::InvalidControlOwner,
                    "forGroup moduleExecutionOwner must be true when present",
                ))
            }
            None => false,
        };
        let owner_statement_id = string(
            require_field(owner, "ownerStatementId", "forGroup mutation owner")?,
            "forGroup ownerStatementId",
        )?
        .to_owned();
        let element_id = string(
            require_field(owner, "elementId", "forGroup mutation owner")?,
            "forGroup elementId",
        )?
        .to_owned();
        let scope_id = string(
            require_field(owner, "scopeId", "forGroup mutation owner")?,
            "forGroup scopeId",
        )?
        .to_owned();
        let iteration_binding_id = string(
            require_field(owner, "iterationBindingId", "forGroup mutation owner")?,
            "forGroup iterationBindingId",
        )?
        .to_owned();
        let exit_source_order = integer(
            require_field(owner, "exitSourceOrder", "forGroup mutation owner")?,
            "forGroup exitSourceOrder",
        )?;
        let required_direct_parent_owner_statement_id = owner
            .get("requiredDirectParentOwnerStatementId")
            .map(|value| {
                string(value, "required direct parent execution owner").map(ToOwned::to_owned)
            })
            .transpose()?;
        if required_direct_parent_owner_statement_id.is_some() && module_execution_owner {
            return Err(issue(
                Code::InvalidControlOwner,
                "Module owner cannot claim root Record direct parent",
            ));
        }
        let Some(element) = elements_by_id
            .get(element_id.as_str())
            .filter(|element| element.get("type").and_then(Value::as_str) == Some("forGroup"))
        else {
            return Err(issue(
                Code::InvalidControlOwner,
                "forGroupOwners contains an unknown owner",
            ));
        };
        let record_projection = element
            .get("iterationRecordProjection")
            .map(|projection| {
                if module_execution_owner {
                    let invalid = || issue(Code::InvalidControlOwner, "Module Record projection disagrees with its call-site authority");
                    let id = element_id.as_str();
                    let witness = module_record_authority.remove(id).ok_or_else(invalid)?;
                    let get = |name| witness.get(name).and_then(Value::as_str).ok_or_else(invalid);
                    let path = witness.get("instancePath").and_then(Value::as_array)
                        .filter(|path| path.len() == 1).and_then(|path| path[0].as_str()).ok_or_else(invalid)?;
                    let encode = |parts: &[&str]| encode_identity_tuple(&parts.iter().map(|part| (*part).to_owned()).collect::<Vec<_>>());
                    let authored_loop = get("authoredLoopId")?;
                    let tuple = encode(&[path, authored_loop]);
                    let parameter = witness.get("parameterIndex").and_then(Value::as_u64).ok_or_else(invalid)?;
                    let parameter_tail = format!("{}:parameter:{parameter}", get("definitionId")?);
                    let parameter_id = get("parameterValueId")?;
                    let caller_id = get("callerSourceValueId")?;
                    let nominal = get("typeIdentity")?;
                    let source_order = witness.get("sourceOrder").and_then(Value::as_f64)
                        .filter(|order| order.is_finite() && *order >= 0.0 && *order < exit_source_order as f64).ok_or_else(invalid)?;
                    let expected_fields = witness.get("numericFields").and_then(Value::as_array)
                        .filter(|fields| !fields.is_empty()).ok_or_else(invalid)?;
                    let iteration_source = element.get("iterationSourceValueId").and_then(Value::as_str).ok_or_else(invalid)?;
                    let direct_view = format!("record-iteration-fields:{}", encode(&[caller_id]));
                    let uses_direct_view = iteration_source == direct_view;
                    let has_carry = element.get("carries").and_then(Value::as_array).is_some_and(|entries| !entries.is_empty())
                        || immutable_for_groups.get(&owner_statement_id).is_some_and(|plan|
                            !plan.carries.is_empty() || !plan.geometry_carries.is_empty() ||
                            !plan.collection_carries.is_empty() || !plan.geometry_collection_carries.is_empty());
                    if iteration_source != parameter_id &&
                        (!uses_direct_view || has_carry || projection.get("optionalMemberValueIds").is_some()) {
                        return Err(invalid());
                    }
                    let selected_literal_id = if uses_direct_view { iteration_source } else { caller_id };
                    if owner_statement_id != format!("module-owner:{tuple}")
                        || iteration_binding_id != format!("module-iteration:{tuple}")
                        || scope_id != format!("module-instance-scope:{}", encode(&[path, &format!("for:{authored_loop}")]))
                        || get("ownerId")? != owner_statement_id || get("iterationBindingId")? != iteration_binding_id
                        || id != format!("module-runtime:{}", encode(&["moduleBody", path, authored_loop]))
                        || element.get("parentGroupId").and_then(Value::as_str) != Some(format!("module-runtime:{}", encode(&["moduleInstance", path])).as_str())
                        || parameter_id != format!("module-collection:{}", encode(&[path, &parameter_tail]))
                        || element.get("iterationSource").and_then(Value::as_str) != Some(get("source")?)
                        || element.get("iterationSourceOrder").and_then(Value::as_f64) != Some(source_order)
                        || projection.get("typeIdentity").and_then(Value::as_str) != Some(nominal)
                        || !matches!(collection_values.iter().find(|node| node.value_id == parameter_id).map(|node| &node.value),
                            Some(ValidatedScalarProgramCollectionValue::Alias(target)) if target == caller_id)
                    {
                        return Err(invalid());
                    }
                    // The authored parameter edge still has to prove the raw
                    // caller; only this ordinary consumer can use its paired
                    // direct-number view. Ordered consumers keep the raw edge.
                    let mut caller = (*element).clone();
                    caller.as_object_mut().ok_or_else(invalid)?.insert("iterationSourceValueId".into(), Value::String(selected_literal_id.to_owned()));
                    let module_members = if projection.get("optionalMemberValueIds").is_some() {
                        let (member_nominal, members) = module_optional_callers.get(caller_id).ok_or_else(invalid)?;
                        if *member_nominal != nominal { return Err(invalid()); }
                        used_module_optional_callers.insert(caller_id);
                        Some(members.as_slice())
                    } else { None };
                    let decoded = decode_record_iteration_projection(
                        &caller, projection, &iteration_binding_id, &collection_values,
                        &mut optional_record_authority, module_members, &record_map_binders,
                    )?;
                    if module_members.is_none() {
                        let validate_caller = |value_id: &str| -> Result<_, ScalarPayloadIssue> {
                            let (member_nominal, member_ids) = module_required_callers.get(value_id).ok_or_else(invalid)?;
                            let Some(ValidatedScalarProgramCollectionValue::Literal(members)) = collection_values.iter()
                                .find(|node| node.value_id == value_id).map(|node| &node.value) else { return Err(invalid()); };
                            if *member_nominal != nominal || member_ids.len() != members.len() {
                                return Err(invalid());
                            }
                            for (member_id, member) in member_ids.iter().zip(members) {
                                let ValidatedScalarProgramCollectionMember::Record { fields, .. } = member else {
                                    return Err(invalid());
                                };
                                if decoded.fields.iter().any(|(_, field)| {
                                    let index = field.field_index.to_string();
                                    let expected = format!("record-field-binding:{}", encode(&[member_id, nominal, &index]));
                                    !fields.iter().any(|candidate| {
                                        candidate.binding_id == expected
                                            && record_field_path_matches(&candidate.record_statement_id, candidate.field_index,
                                                candidate.field_path.as_deref(), field)
                                    })
                                }) {
                                    return Err(invalid());
                                }
                            }
                            Ok(members)
                        };
                        let authored_members = validate_caller(caller_id)?;
                        used_module_required_callers.insert(caller_id);
                        if uses_direct_view {
                            let projected_members = validate_caller(selected_literal_id)?;
                            if authored_members.len() != projected_members.len() {
                                return Err(invalid());
                            }
                            for (authored, projected) in authored_members.iter().zip(projected_members) {
                                let (
                                    ValidatedScalarProgramCollectionMember::Record { type_identity: authored_type, fields: authored },
                                    ValidatedScalarProgramCollectionMember::Record { type_identity: projected_type, fields: projected },
                                ) = (authored, projected) else { return Err(invalid()); };
                                if authored_type != nominal || projected_type != nominal || authored.len() != projected.len()
                                    || authored.iter().zip(projected).any(|(a, p)| {
                                        let direct_number = a.r#type == ScalarType::Number
                                            && a.record_statement_id == nominal
                                            && a.field_path.as_ref().map_or(true, |path| path.len() == 1);
                                        a.record_statement_id != p.record_statement_id || a.field_index != p.field_index
                                            || a.r#type != p.r#type || a.field_path != p.field_path
                                            || (!direct_number && a.binding_id != p.binding_id)
                                    }) {
                                    return Err(invalid());
                                }
                            }
                            used_module_required_callers.insert(selected_literal_id);
                        }
                    }
                    let seen: HashSet<_> = decoded.fields.iter().map(|(_, field)| field.field_index).collect();
                    let requested: HashSet<_> = expected_fields.iter().filter_map(Value::as_u64).map(|index| index as usize).collect();
                    if seen != requested || requested.len() != expected_fields.len()
                        || decoded.fields.iter().any(|(_, field)| (module_members.is_none() && field.r#type != ScalarType::Number)
                            || field.field_path.as_ref().is_some_and(|path| path.len() != 1))
                    {
                        return Err(invalid());
                    }
                    return Ok(decoded);
                }
                if module_execution_owner
                    || owner_statement_id != element_id
                    || iteration_binding_id != format!("binding:iteration:{element_id}")
                {
                    return Err(issue(
                        Code::InvalidControlOwner,
                        "record iteration must have its canonical root forGroup owner",
                    ));
                }
                decode_record_iteration_projection(
                    element,
                    projection,
                    &iteration_binding_id,
                    &collection_values,
                    &mut optional_record_authority,
                    None,
                    &record_map_binders,
                )
            })
            .transpose()?;
        let whole_record_alias = module_local_record_iterations
            .remove(element_id.as_str())
            .map(|witness| {
                if !module_execution_owner || record_projection.is_some() {
                    return Err(issue(
                        Code::InvalidControlOwner,
                        "Module-local Record authority requires an independent Module loop owner",
                    ));
                }
                decode_module_local_optional_record_iteration(
                    witness,
                    element,
                    &owner_statement_id,
                    &scope_id,
                    &iteration_binding_id,
                    exit_source_order,
                    &collection_values,
                )
            })
            .transpose()?;
        if !for_group_owner_ids.insert(owner_statement_id.clone())
            || for_group_owners_by_element_id
                .insert(
                    element_id,
                    ValidatedForGroupOwner {
                        owner_statement_id: owner_statement_id.clone(),
                        scope_id,
                        exit_source_order,
                        iteration_binding_id,
                        module_execution_owner,
                        required_direct_parent_owner_statement_id,
                        record_projection,
                        whole_record_alias,
                    },
                )
                .is_some()
        {
            return Err(issue(
                Code::InvalidControlOwner,
                "forGroupOwners contains a duplicate owner",
            ));
        }
        if module_execution_owner {
            module_execution_owner_ids.insert(owner_statement_id);
        }
    }
    if for_group_owners_by_element_id.values().any(|owner| {
        owner.required_direct_parent_owner_statement_id.is_some()
            && owner.record_projection.is_none()
    }) {
        return Err(issue(
            Code::InvalidControlOwner,
            "required direct parent owner is only valid for an ordered root Record carry",
        ));
    }
    if !module_local_record_iterations.is_empty() {
        return Err(issue(
            Code::InvalidControlOwner,
            "unused Module-local Record authority",
        ));
    }
    let mut referenced_for_group_owner_ids = module_execution_owner_ids;
    let mut ordered_record_parents = HashMap::<String, Option<String>>::new();
    let mut conflicting_record_parents = HashSet::new();
    for version in &versions {
        let Some(chain) = version.control.get("ownerChain").and_then(Value::as_array) else {
            continue;
        };
        let mut parent_for_group: Option<String> = None;
        for owner in chain {
            if owner.get("kind").and_then(Value::as_str) != Some("forGroup") {
                continue;
            }
            let owner_statement_id = owner
                .get("ownerStatementId")
                .and_then(Value::as_str)
                .unwrap_or_default();
            let Some(payload_owner) = for_group_owners_by_element_id
                .values()
                .find(|candidate| candidate.owner_statement_id == owner_statement_id)
            else {
                return Err(issue(
                    Code::InvalidControlOwner,
                    "forGroup owner chain has no matching forGroupOwners entry",
                ));
            };
            let expected_iteration_binding_id = owner
                .get("iterationBindingId")
                .and_then(Value::as_str)
                .map(ToOwned::to_owned)
                .unwrap_or_else(|| format!("binding:iteration:{owner_statement_id}"));
            if owner.get("scopeId").and_then(Value::as_str) != Some(payload_owner.scope_id.as_str())
                || owner.get("exitSourceOrder").and_then(Value::as_u64)
                    != Some(payload_owner.exit_source_order as u64)
                || payload_owner.iteration_binding_id != expected_iteration_binding_id
            {
                return Err(issue(
                    Code::InvalidControlOwner,
                    "forGroup owner metadata disagrees with ownerChain",
                ));
            }
            if payload_owner.record_projection.is_some()
                && !payload_owner.module_execution_owner
                && ordered_record_parents
                    .insert(owner_statement_id.to_owned(), parent_for_group.clone())
                    .is_some_and(|previous| previous != parent_for_group)
            {
                conflicting_record_parents.insert(owner_statement_id.to_owned());
            }
            parent_for_group = Some(owner_statement_id.to_owned());
            referenced_for_group_owner_ids.insert(owner_statement_id.to_owned());
        }
    }
    for owner_statement_id in immutable_for_groups.keys() {
        if !for_group_owner_ids.contains(owner_statement_id) {
            return Err(issue(
                Code::InvalidControlOwner,
                "immutable forGroup plan has no matching forGroupOwners entry",
            ));
        }
        referenced_for_group_owner_ids.insert(owner_statement_id.clone());
    }
    if referenced_for_group_owner_ids.len() != for_group_owner_ids.len() {
        return Err(issue(
            Code::InvalidControlOwner,
            "forGroupOwners contains an unused owner",
        ));
    }
    // The ordered scheduler enters a plain range below a record owner even
    // when every numeric consumer is literal or the outer collection is empty.
    // Validate this graph invariant before consulting any expression payload.
    for (&id, element) in &elements_by_id {
        if element.get("type").and_then(Value::as_str) != Some("forGroup")
            || element.get("iterationSource").is_some()
            || for_group_owners_by_element_id.contains_key(id)
        {
            continue;
        }
        let mut cursor = *element;
        let mut visited = HashSet::from([id]);
        while let Some(parent_id) = cursor.get("parentGroupId").and_then(Value::as_str) {
            if !visited.insert(parent_id) {
                break;
            }
            if for_group_owners_by_element_id
                .get(parent_id)
                .is_some_and(|owner| owner.record_projection.is_some())
            {
                return Err(issue(
                    Code::InvalidControlOwner,
                    "record iteration contains an ownerless nested ordered loop",
                ));
            }
            let Some(parent) = elements_by_id.get(parent_id) else {
                break;
            };
            cursor = parent;
        }
    }
    let mut generic_record_projections = HashMap::new();
    let mut nested_evidence = None;
    let mut empty_root_intervals: Option<Vec<(usize, usize)>> = None;
    let build_nested_evidence = || {
        let mut non_leaf_loops = HashSet::new();
        let mut visited_ancestors = HashSet::new();
        let mut cyclic = false;
        for (&child_id, child) in &elements_by_id {
            if child.get("type").and_then(Value::as_str) != Some("forGroup") {
                continue;
            }
            let mut path = HashSet::from([child_id]);
            let mut cursor = *child;
            while let Some(ancestor_id) = cursor.get("parentGroupId").and_then(Value::as_str) {
                if path.contains(ancestor_id) {
                    cyclic = true;
                    break;
                }
                if visited_ancestors.contains(ancestor_id) {
                    break;
                }
                path.insert(ancestor_id);
                let Some(ancestor) = elements_by_id.get(ancestor_id) else {
                    break;
                };
                if ancestor.get("type").and_then(Value::as_str) == Some("forGroup") {
                    non_leaf_loops.insert(ancestor_id);
                }
                cursor = ancestor;
            }
            path.remove(child_id);
            visited_ancestors.extend(path);
        }
        (non_leaf_loops, cyclic)
    };
    let mut valid_nested_parents = HashMap::new();
    let direct_literal_frame = |element: &Value, frame: &Value| {
        let source = element
            .get("iterationSourceValueId")
            .and_then(Value::as_str);
        source.is_some()
            && frame.get("literalValueId").and_then(Value::as_str) == source
            && frame.get("sourceValueId").and_then(Value::as_str) == source
            && frame.get("selectedLeaves").is_none()
    };
    for element in elements {
        let Some(projection) = element.get("iterationRecordProjection") else {
            continue;
        };
        let Some(id) = element.get("id").and_then(Value::as_str) else {
            continue;
        };
        let ordered_owner = for_group_owners_by_element_id.get(id);
        let ordered_root_record = ordered_owner.is_some_and(|owner| {
            !owner.module_execution_owner
                && owner.owner_statement_id == id
                && owner.record_projection.is_some()
        });
        // Carry state is owned by its authored root slots, not a raw
        // drawable flag or a plan relabelled with this owner's ID.
        let mut foreign_carry = false;
        let actual_carry = ordered_root_record
            && immutable_for_groups.get(id).is_some_and(|plan| {
                let prefix = format!("binding:{id}:carry:");
                let mut ids = HashSet::new();
                let all_owned = plan
                    .carries
                    .iter()
                    .map(|carry| &carry.binding_id)
                    .chain(plan.geometry_carries.iter().map(|carry| &carry.binding_id))
                    .chain(
                        plan.collection_carries
                            .iter()
                            .map(|carry| &carry.binding_id),
                    )
                    .chain(
                        plan.geometry_collection_carries
                            .iter()
                            .map(|carry| &carry.binding_id),
                    )
                    .all(|binding_id| {
                        let Some(suffix) = binding_id.strip_prefix(&prefix) else {
                            return false;
                        };
                        let (ordinal, field) = suffix
                            .split_once(":field:")
                            .map_or((suffix, None), |(ordinal, field)| (ordinal, Some(field)));
                        ordinal
                            .parse::<usize>()
                            .is_ok_and(|value| value.to_string() == ordinal)
                            && field.map_or(true, |path| {
                                !path.is_empty()
                                    && !path.contains(':')
                                    && path.split('.').all(|part| !part.is_empty())
                            })
                            && ids.insert(binding_id)
                    });
                foreign_carry = !all_owned;
                all_owned && !ids.is_empty()
            });
        let raw_parent = element.get("parentGroupId").and_then(Value::as_str);
        let authored_parent = ordered_record_parents.get(id);
        let claimed_parent = ordered_owner
            .and_then(|owner| owner.required_direct_parent_owner_statement_id.as_deref());
        // The bounded promoted lane is recognizable from its existing actual
        // static frames and root empty ordered plan. It must not silently lose
        // the compiler's direct-parent proof; the generic dispatcher remains
        // unchanged outside this leaf lane.
        let is_static_empty_parent = |parent_id: &str| {
            elements_by_id.get(parent_id).is_some_and(|parent| {
                parent.get("type").and_then(Value::as_str) == Some("forGroup")
                    && parent.get("parentGroupId").is_none()
                    && parent.get("carries").map_or(true, |value| {
                        value.as_array().is_some_and(|carries| carries.is_empty())
                    })
                    && (parent.get("iterationSource").is_none()
                        || parent
                            .pointer("/iterationElementValueType/kind")
                            .and_then(Value::as_str)
                            == Some("record")
                            && parent
                                .get("recordIterationFrame")
                                .is_some_and(|frame| direct_literal_frame(parent, frame)))
            }) && for_group_owners_by_element_id
                .get(parent_id)
                .is_some_and(|owner| {
                    !owner.module_execution_owner && owner.owner_statement_id == parent_id
                })
                && immutable_for_groups.get(parent_id).is_some_and(|plan| {
                    plan.carries.is_empty()
                        && plan.geometry_carries.is_empty()
                        && plan.collection_carries.is_empty()
                        && plan.geometry_collection_carries.is_empty()
                })
        };
        if actual_carry
            && claimed_parent.is_none()
            && element
                .get("recordIterationFrame")
                .is_some_and(|frame| direct_literal_frame(element, frame))
        {
            let candidate_parent =
                raw_parent.or_else(|| authored_parent.and_then(|parent| parent.as_deref()));
            let is_bounded_parent = candidate_parent.is_some_and(is_static_empty_parent);
            // A removed raw edge still cannot turn an enclosing empty
            // ordered frame into a root child if its authored interval
            // identifies that surrounding frame independently.
            let enclosed_without_edge = candidate_parent.is_none()
                && element_source_orders
                    .get(id)
                    .zip(ordered_owner)
                    .is_some_and(|(start, child)| {
                        // One sorted prefix-max index for the request, not a
                        // full owner scan for each ordinary root Record loop.
                        let intervals = empty_root_intervals.get_or_insert_with(|| {
                            let mut intervals: Vec<_> = for_group_owners_by_element_id
                                .iter()
                                .filter_map(|(parent_id, parent)| {
                                    if !is_static_empty_parent(parent_id) {
                                        return None;
                                    }
                                    element_source_orders
                                        .get(parent_id)
                                        .map(|start| (*start, parent.exit_source_order))
                                })
                                .collect();
                            intervals.sort_unstable_by_key(|(start, _)| *start);
                            let mut furthest = 0;
                            for (_, end) in &mut intervals {
                                furthest = furthest.max(*end);
                                *end = furthest;
                            }
                            intervals
                        });
                        let before = intervals.partition_point(|(entry, _)| entry < start);
                        before > 0 && intervals[before - 1].1 >= child.exit_source_order
                    });
            if is_bounded_parent || enclosed_without_edge {
                let (non_leaf_loops, cyclic) =
                    nested_evidence.get_or_insert_with(build_nested_evidence);
                if !*cyclic && !non_leaf_loops.contains(id) {
                    return Err(issue(
                        Code::InvalidControlOwner,
                        "ordered Record carry is missing its required direct parent proof",
                    ));
                }
            }
        }
        if let Some(required_parent) = claimed_parent {
            let (non_leaf_loops, cyclic) =
                nested_evidence.get_or_insert_with(build_nested_evidence);
            if !actual_carry
                || raw_parent != Some(required_parent)
                || conflicting_record_parents.contains(id)
                || authored_parent.is_some_and(|parent| parent.as_deref() != Some(required_parent))
                || !is_static_empty_parent(required_parent)
                || !element
                    .get("recordIterationFrame")
                    .is_some_and(|frame| direct_literal_frame(element, frame))
                || *cyclic
                || non_leaf_loops.contains(id)
            {
                return Err(issue(
                    Code::InvalidControlOwner,
                    "ordered Record carry disagrees with its required direct parent owner",
                ));
            }
        }
        // When both frames use the canonical ordered dispatcher, an actual
        // carry cannot be reparented to a foreign ordered loop. Verify the
        // existing authored event intervals, independently of whether its
        // seed or next expression happens to consume the ancestor binder.
        if actual_carry {
            if let Some((parent_id, parent)) = raw_parent.and_then(|parent_id| {
                for_group_owners_by_element_id
                    .get(parent_id)
                    .map(|parent| (parent_id, parent))
            }) {
                let child = ordered_owner.expect("actual root Record carry has an owner");
                let valid_parent = !parent.module_execution_owner
                    && parent.owner_statement_id == parent_id
                    && element_source_orders
                        .get(parent_id)
                        .zip(element_source_orders.get(id))
                        .is_some_and(|(parent_start, child_start)| {
                            parent_start < child_start
                                && *child_start <= child.exit_source_order
                                && child.exit_source_order <= parent.exit_source_order
                        });
                if !valid_parent {
                    return Err(issue(
                        Code::InvalidControlOwner,
                        "ordered Record carry has an incompatible enclosing execution owner",
                    ));
                }
            }
        }
        let ordered_local_child = ordered_root_record
            && !actual_carry
            && (element.get("parentGroupId").is_some()
                || authored_parent.is_some_and(Option::is_some)
                || conflicting_record_parents.contains(id));
        if ordered_local_child
            && (foreign_carry
                || conflicting_record_parents.contains(id)
                || authored_parent.map_or(true, |parent| parent.as_deref() != raw_parent))
        {
            return Err(issue(
                Code::InvalidControlOwner,
                "nested Record owner disagrees with its authored parent or carry slots",
            ));
        }
        if ordered_owner.is_some() && !ordered_local_child {
            continue;
        }
        // A descriptor cannot replace an ordered owner. Admit the existing
        // root generic lane, or an exact required static leaf under one root
        // loop whose ordinary-child adapter already exists. The canonical
        // frame/source proof and nominal fields are independently decoded
        // below; a parent ID alone is never an execution owner.
        let nested_generic = element.get("parentGroupId").is_some();
        if nested_generic {
            let parent_id = element.get("parentGroupId").and_then(Value::as_str);
            let parent = parent_id.and_then(|parent_id| elements_by_id.get(parent_id).copied());
            let frame = element.get("recordIterationFrame");
            // Only prepare these indexes when a nested generic descriptor
            // is actually present. Every reachable ancestor edge is visited
            // once; the existing ID census remains the sole graph authority.
            let (non_leaf_loops, cyclic) =
                nested_evidence.get_or_insert_with(build_nested_evidence);
            let has_nested_loop = *cyclic || non_leaf_loops.contains(id);
            let valid_parent = parent_id.zip(parent).is_some_and(|(parent_id, parent)| {
                parent_id != id
                    && *valid_nested_parents.entry(parent_id).or_insert_with(|| {
                        let ordered = for_group_owners_by_element_id.get(parent_id);
                        let static_record_parent = parent
                            .pointer("/iterationElementValueType/kind")
                            .and_then(Value::as_str)
                            == Some("record")
                            && parent
                                .get("recordIterationFrame")
                                .is_some_and(|frame| direct_literal_frame(parent, frame));
                        let static_parent =
                            parent.get("iterationSource").is_none() || static_record_parent;
                        static_parent
                            && parent.get("type").and_then(Value::as_str) == Some("forGroup")
                            && parent.get("parentGroupId").is_none()
                            && if let Some(ordered) = ordered {
                                !ordered.module_execution_owner
                                    && ordered.owner_statement_id == parent_id
                            } else {
                                parent.get("carries").map_or(true, |value| {
                                    value.as_array().is_some_and(|carries| carries.is_empty())
                                }) && !immutable_for_groups.contains_key(parent_id)
                            }
                    })
            });
            // Collection sourceOrder belongs to the canonical source receipt
            // (and may be lexical when the source has no scalar event). Only
            // compare the two drawable-owner execution orders in this table.
            let owner_after_parent = parent_id
                .and_then(|parent_id| element_source_orders.get(parent_id))
                .zip(element_source_orders.get(id))
                .is_some_and(|(parent_order, order)| order > parent_order);
            if !valid_parent
                || has_nested_loop
                || !owner_after_parent
                || element
                    .pointer("/iterationElementValueType/kind")
                    .and_then(Value::as_str)
                    != Some("record")
                || projection.get("optionalMemberValueIds").is_some()
                || !frame.is_some_and(|frame| direct_literal_frame(element, frame))
            {
                if ordered_local_child {
                    return Err(issue(
                        Code::InvalidControlOwner,
                        "nested Record iteration does not have a direct static parent frame",
                    ));
                }
                continue;
            }
        }
        // The ordered child was decoded above. The check here only
        // corroborates its static ancestor, never creates a generic owner.
        if ordered_local_child {
            // The existing no-carry drawable shape is corroborating data,
            // not a discriminator that can suppress the required proof.
            if !element
                .get("carries")
                .and_then(Value::as_array)
                .is_some_and(|carries| carries.is_empty())
            {
                return Err(issue(
                    Code::InvalidControlOwner,
                    "nested Record child has no canonical carry-free drawable shape",
                ));
            }
            continue;
        }
        if element.get("type").and_then(Value::as_str) != Some("forGroup")
            || !element
                .get("carries")
                .and_then(Value::as_array)
                .is_some_and(|v| v.is_empty())
            || immutable_for_groups.contains_key(id)
        {
            continue;
        }
        let projected = decode_record_iteration_projection(
            element,
            projection,
            &format!("binding:iteration:{id}"),
            &collection_values,
            &mut optional_record_authority,
            None,
            &record_map_binders,
        )?;
        generic_record_projections.insert(id.to_owned(), projected);
    }
    for element in elements {
        if element.get("iterationRecordProjection").is_some()
            && !element
                .get("id")
                .and_then(Value::as_str)
                .is_some_and(|id| generic_record_projections.contains_key(id))
            && !element.get("id").and_then(Value::as_str).is_some_and(|id| {
                for_group_owners_by_element_id
                    .get(id)
                    .is_some_and(|owner| owner.record_projection.is_some())
            })
        {
            return Err(issue(
                Code::InvalidControlOwner,
                "record iteration projection has no validated owner",
            ));
        }
    }
    if !module_record_authority.is_empty()
        || used_module_optional_callers.len() != module_optional_callers.len()
        || used_module_required_callers.len() != module_required_callers.len()
    {
        return Err(issue(
            Code::InvalidControlOwner,
            "unused Module Record authority",
        ));
    }
    if !optional_record_authority.owners.is_empty() {
        return Err(issue(
            Code::InvalidControlOwner,
            "unused optional Record iteration authority",
        ));
    }
    let mut projected_ids = HashMap::new();
    for (element_id, owner) in &for_group_owners_by_element_id {
        if let Some(projection) = &owner.record_projection {
            for (id, field) in &projection.fields {
                if binding_ids.contains(id)
                    || listed_iteration_binding_ids.contains(id.as_str())
                    || optional_match_binder_ids.contains(id)
                    || projected_ids
                        .insert(id.as_str(), (element_id.as_str(), &field.r#type))
                        .is_some()
                {
                    return Err(issue(
                        Code::InvalidBindingId,
                        "record iteration projection collides with another binding",
                    ));
                }
            }
        }
    }
    let mut generic_projected_ids = HashSet::new();
    for projection in generic_record_projections.values() {
        for (id, field) in &projection.fields {
            if binding_ids.contains(id)
                || listed_iteration_binding_ids.contains(id.as_str())
                || optional_match_binder_ids.contains(id)
                || projected_ids.contains_key(id.as_str())
                || !generic_projected_ids.insert(id.as_str())
                || !(field.r#type == ScalarType::Number
                    && projection.optional_member_value_ids.is_none()
                    || projection.optional_member_value_ids.is_some()
                        && matches!(&field.r#type, ScalarType::Optional { value_type } if value_type.as_ref() == &ScalarType::Number))
            {
                return Err(issue(Code::InvalidBindingId, "generic numeric record iteration projection has a conflicting identity or type"));
            }
        }
    }
    let validate_references = |expression: &TypedScalarExpression,
                               has_owner: &dyn Fn(&str) -> bool|
     -> Result<(), ScalarPayloadIssue> {
        let mut references = Vec::new();
        collect_references(expression, &mut references);
        for CollectedReference {
            id: reference,
            is_match_arm_local,
            r#type: reference_type,
            projection_only,
        } in references
        {
            if let Some((owner, declared_type)) = projected_ids.get(reference) {
                // Optional frame projections are admitted only by the direct
                // drawable numeric coalesce validator, never by declarations
                // or carry expressions.
                if matches!(declared_type, ScalarType::Optional { .. })
                    || is_match_arm_local
                    || reference_type != Some(*declared_type)
                    || !has_owner(owner)
                {
                    return Err(issue(Code::InvalidBindingId, format!("record iteration reference has invalid type or inactive owner: {reference}")));
                }
            } else if !projection_only
                && !is_match_arm_local
                && !binding_ids.contains(reference)
                && !listed_iteration_binding_ids.contains(reference)
            {
                return Err(issue(
                    Code::InvalidBindingId,
                    format!("unknown binding reference {reference}"),
                ));
            }
        }
        Ok(())
    };
    for version in &versions {
        let ValidatedBindingVersionKind::Declare { initializer } = &version.kind;
        if let Some(expression) = initializer {
            validate_references(expression, &|element_id| {
                let owner = &for_group_owners_by_element_id[element_id];
                let in_range = element_source_orders.get(element_id).is_some_and(|start| {
                    *start < version.source_order && version.source_order <= owner.exit_source_order
                });
                in_range
                    && version
                        .control
                        .get("ownerChain")
                        .and_then(Value::as_array)
                        .is_some_and(|chain| {
                            chain.iter().any(|entry| {
                                entry.get("kind").and_then(Value::as_str) == Some("forGroup")
                                    && entry.get("ownerStatementId").and_then(Value::as_str)
                                        == Some(owner.owner_statement_id.as_str())
                            })
                        })
            })?;
        }
    }
    let owner_elements = for_group_owners_by_element_id
        .iter()
        .map(|(element_id, owner)| (owner.owner_statement_id.as_str(), element_id.as_str()))
        .collect::<HashMap<_, _>>();
    for plan in immutable_for_groups.values() {
        let element_id = owner_elements[plan.owner_statement_id.as_str()];
        let is_enclosing = |owner_id: &str| {
            let mut child_id = element_id;
            let mut seen = HashSet::new();
            while let Some(parent_id) = elements_by_id
                .get(child_id)
                .and_then(|element| element.get("parentGroupId"))
                .and_then(Value::as_str)
            {
                if !seen.insert(parent_id) || parent_id == element_id {
                    return false;
                }
                if parent_id == owner_id {
                    let ancestor = &for_group_owners_by_element_id[owner_id];
                    let child = &for_group_owners_by_element_id[element_id];
                    return element_source_orders
                        .get(owner_id)
                        .zip(element_source_orders.get(element_id))
                        .is_some_and(|(outer_start, inner_start)| {
                            outer_start < inner_start
                                && child.exit_source_order <= ancestor.exit_source_order
                        });
                }
                child_id = parent_id;
            }
            false
        };
        for carry in &plan.carries {
            validate_references(&carry.initializer, &is_enclosing)?;
            validate_references(&carry.next_expression, &|owner| {
                owner == element_id || is_enclosing(owner)
            })?;
        }
    }
    let mut generic_whole_record_aliases = HashMap::new();
    if let Some(entries) = object.get("rootOptionalRecordIterations") {
        let invalid = || {
            issue(
                Code::InvalidControlOwner,
                "Duplicate or unknown root whole optional Record owner or alias",
            )
        };
        let mut seen = HashSet::new();
        let mut aliases = HashSet::new();
        for entry in entries.as_array().ok_or_else(invalid)? {
            let id = entry
                .get("elementId")
                .and_then(Value::as_str)
                .ok_or_else(invalid)?;
            let alias = entry
                .get("aliasValueId")
                .and_then(Value::as_str)
                .ok_or_else(invalid)?;
            if !seen.insert(id)
                || !aliases.insert(alias)
                || module_local_record_aliases.contains(alias)
            {
                return Err(invalid());
            }
            let element = elements
                .iter()
                .find(|element| element.get("id").and_then(Value::as_str) == Some(id))
                .ok_or_else(invalid)?;
            let owner = for_group_owners_by_element_id.get_mut(id);
            let proof = decode_root_optional_record_iteration(
                entry,
                element,
                owner.as_deref(),
                &collection_values,
            )?;
            if let Some(owner) = owner {
                owner.whole_record_alias = Some(proof);
            } else {
                generic_whole_record_aliases.insert(id.to_owned(), proof);
            }
        }
    }
    // Join the compiler's actual loop receipt to the scalar collection
    // graph and the already checked execution owner. No caller-supplied
    // alternative registry can select a different record at this ordinal.
    let collection_nodes: HashMap<_, _> = collection_values
        .iter()
        .map(|row| (row.value_id.as_str(), &row.value))
        .collect();
    fn collection_dependencies(value: &ValidatedScalarProgramCollectionValue) -> Vec<&str> {
        match value {
            ValidatedScalarProgramCollectionValue::Alias(target) => vec![target],
            ValidatedScalarProgramCollectionValue::Map {
                source_value_id, ..
            }
            | ValidatedScalarProgramCollectionValue::RecordMap {
                source_value_id, ..
            }
            | ValidatedScalarProgramCollectionValue::RecordField {
                source_value_id, ..
            } => vec![source_value_id],
            ValidatedScalarProgramCollectionValue::If {
                then_value_id,
                else_value_id,
                ..
            } => vec![then_value_id, else_value_id],
            ValidatedScalarProgramCollectionValue::Match { arms, .. } => {
                arms.iter().map(|arm| arm.value_id.as_str()).collect()
            }
            ValidatedScalarProgramCollectionValue::Coalesce {
                left_value_id,
                right_value_id,
                ..
            } => vec![left_value_id, right_value_id],
            ValidatedScalarProgramCollectionValue::Literal(members) => members
                .iter()
                .filter_map(|member| match member {
                    ValidatedScalarProgramCollectionMember::RecordReference {
                        target_value_id,
                        ..
                    } => Some(target_value_id.as_str()),
                    _ => None,
                })
                .collect(),
            _ => Vec::new(),
        }
    }
    let mut reverse_edges: HashMap<String, Vec<String>> = HashMap::new();
    for row in &collection_values {
        let children = collection_dependencies(&row.value);
        for child in children {
            reverse_edges
                .entry(child.to_owned())
                .or_default()
                .push(row.value_id.clone());
        }
    }
    let invalid_frame = || {
        issue(
            Code::InvalidControlOwner,
            "Record iteration frame does not match its compiled owner or members",
        )
    };
    let raw_collection_rows: HashMap<_, _> = object
        .get("collectionValues")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|row| Some((row.get("valueId")?.as_str()?, row)))
        .collect();
    let mut source_authorities = HashMap::new();
    if let Some(raw) = object.get("recordIterationSourceAuthority") {
        for entry in raw.as_array().ok_or_else(invalid_frame)? {
            let entry = as_object(entry, "Record iteration source authority")?;
            reject_unexpected_fields(
                entry,
                &[
                    "ownerElementId",
                    "source",
                    "sourceValueId",
                    "sourceOrder",
                    "typeIdentity",
                    "memberValueIds",
                    "memberOrigins",
                    "memberSources",
                    "selectedLeaves",
                ],
                "Record iteration source authority",
            )?;
            let owner = entry
                .get("ownerElementId")
                .and_then(Value::as_str)
                .ok_or_else(invalid_frame)?;
            if source_authorities.insert(owner, entry).is_some() {
                return Err(invalid_frame());
            }
        }
    }
    let mut record_singleton_memo = HashMap::new();
    for element in elements {
        if element.get("type").and_then(Value::as_str) != Some("forGroup") {
            continue;
        }
        let receipt = element.get("recordIterationFrame");
        let candidate = (|| {
            let element_id = element.get("id")?.as_str()?;
            let element_type = element.get("iterationElementValueType")?;
            let optional = element_type.get("kind")?.as_str()? == "optional";
            let nominal_type = if optional {
                element_type.get("valueType")?
            } else {
                element_type
            };
            if nominal_type.get("kind")?.as_str()? != "record" {
                return None;
            }
            let nominal = nominal_type.get("identity")?.as_str()?;
            let source_id = element.get("iterationSourceValueId")?.as_str()?;
            let (selected, leaves) = record_source_leaves(&collection_nodes, source_id)?;
            if (selected&&optional)||(!selected&&leaves.len()!=1)||
                (!selected&&leaves[0].3.is_empty()&&receipt.is_none())||
                !leaves.iter().all(|(_,_,_,members)|members.iter().all(|member|matches!(member,ValidatedScalarProgramCollectionMember::RecordReference{type_identity,..}if type_identity==nominal))){return None;}
            if selected
                && receipt.is_none()
                && !leaves.iter().all(|(_, _, _, members)| {
                    members.iter().all(|member| {
                        matches!(
                            member,
                            ValidatedScalarProgramCollectionMember::RecordReference {
                                origin: Some(_),
                                ..
                            }
                        )
                    })
                })
            {
                return None;
            }
            Some((element_id, optional, nominal, source_id, selected, leaves))
        })();
        let Some((element_id, optional, nominal, source_id, selected, leaves)) = candidate else {
            if receipt.is_some() {
                return Err(invalid_frame());
            }
            continue;
        };
        let receipt = receipt
            .and_then(Value::as_object)
            .ok_or_else(invalid_frame)?;
        reject_unexpected_fields(
            receipt,
            &[
                "binderValueId",
                "sourceValueId",
                "literalValueId",
                "typeIdentity",
                "sourceOrder",
                "memberValueIds",
                "memberOrigins",
                "explicitNoneOrdinals",
                "absentMemberOrdinals",
                "consumerValueIds",
                "selectedLeaves",
            ],
            "Record iteration frame",
        )?;
        let owner = for_group_owners_by_element_id.get_mut(element_id);
        let iteration_id = owner
            .as_deref()
            .map(|owner| owner.iteration_binding_id.clone())
            .unwrap_or_else(|| format!("binding:iteration:{element_id}"));
        let binder_id = format!(
            "record-iteration-binder:{}",
            encode_identity_tuple(&[iteration_id])
        );
        let mut selected_leaves = Vec::new();
        let mut selected_rosters = HashMap::new();
        let mut static_roster = None;
        let mut all_member_ids = Vec::new();
        let mut member_ids = Vec::new();
        let mut member_origins = Vec::new();
        let mut none_ordinals = Vec::new();
        let mut absent_ordinals = Vec::new();
        let literal_id = (!selected).then_some(leaves[0].0);
        for (leaf_id, declaration_id, literal_ordinal, members) in leaves {
            let member_ids: Vec<_> = members
                .iter()
                .filter_map(|member| match member {
                    ValidatedScalarProgramCollectionMember::RecordReference {
                        target_value_id,
                        ..
                    } => Some(target_value_id.clone()),
                    _ => None,
                })
                .collect();
            let (source_path, source_statement) =
                literal_record_source_identity(declaration_id).ok_or_else(invalid_frame)?;
            let mut member_origins = Vec::new();
            let mut none_ordinals = Vec::new();
            let mut absent_ordinals = Vec::new();
            for (ordinal, member) in members.iter().enumerate() {
                let ValidatedScalarProgramCollectionMember::RecordReference {
                    target_value_id,
                    origin: Some(origin),
                    ..
                } = member
                else {
                    return Err(invalid_frame());
                };
                if !super::program_payload::proves_singleton(
                    &collection_nodes,
                    target_value_id,
                    nominal,
                    &mut HashSet::new(),
                    optional,
                    &mut record_singleton_memo,
                ) {
                    return Err(invalid_frame());
                }
                let target = collection_nodes
                    .get(target_value_id.as_str())
                    .copied()
                    .ok_or_else(invalid_frame)?;
                let identity: Value = serde_json::from_str(
                    target_value_id
                        .strip_prefix("record-value:")
                        .ok_or_else(invalid_frame)?,
                )
                .map_err(|_| invalid_frame())?;
                let tuple = identity
                    .as_array()
                    .filter(|parts| parts.len() == 2)
                    .ok_or_else(invalid_frame)?;
                let member_path = tuple[0]
                    .as_array()
                    .filter(|path| path.iter().all(Value::is_string))
                    .ok_or_else(invalid_frame)?;
                let member_statement = tuple[1].as_str().ok_or_else(invalid_frame)?;
                let expected = format!(
                    "record-array-member:{}",
                    encode_identity_tuple(&[
                        source_statement.clone(),
                        literal_ordinal.to_string(),
                        ordinal.to_string()
                    ])
                );
                if origin == "named" && member_statement.starts_with("record-array-member:")
                    || origin != "named"
                        && (member_statement != expected
                            || *member_path
                                != serde_json::json!(source_path).as_array().unwrap().clone())
                {
                    return Err(invalid_frame());
                }
                if origin == "inline" {
                    let valid_constructor = match target {
                        ValidatedScalarProgramCollectionValue::Literal(members) => {
                            matches!(members.as_slice(),[ValidatedScalarProgramCollectionMember::Record{type_identity,fields}]if type_identity==nominal&&fields.iter().all(|field|{
                                let path=field.field_path.as_deref().unwrap_or(&[]);
                                let field_parts=if path.is_empty(){vec![field.record_statement_id.clone(),field.field_index.to_string()]}else{path.iter().flat_map(|part|[part.record_statement_id.clone(),part.field_index.to_string()]).collect()};
                                let (prefix,mut parts)=if source_path.is_empty(){(if field_parts.len()==2{"record-field-binding:"}else{"record-field-binding-path:"},vec![member_statement.to_owned()])}else{
                                    let mut parts=vec!["value".to_owned()];parts.extend(source_path.iter().cloned());parts.push(member_statement.to_owned());("module-record-binding:",parts)
                                };
                                parts.extend(field_parts);field.binding_id==format!("{prefix}{}",encode_identity_tuple(&parts))
                            }))
                        }
                        ValidatedScalarProgramCollectionValue::RecordMap {
                            source_value_id,
                            source_type_identity,
                            result_type_identity,
                            binder_fields,
                            ..
                        } => {
                            source_value_id == &format!("{target_value_id}:constructor-seed")
                                && source_type_identity == nominal
                                && result_type_identity == nominal
                                && binder_fields.is_empty()
                                && record_map_binders
                                    .get(target_value_id.as_str())
                                    .is_some_and(|binder| {
                                        *binder == format!("{target_value_id}:constructor-binder")
                                    })
                        }
                        _ => false,
                    };
                    if !valid_constructor {
                        return Err(invalid_frame());
                    }
                }
                let is_none = matches!(target, ValidatedScalarProgramCollectionValue::None);
                let valid_presence = if is_none {
                    optional && origin != "inline"
                } else {
                    origin != "none"
                };
                if !valid_presence {
                    return Err(invalid_frame());
                }
                if origin == "none" {
                    none_ordinals.push(ordinal);
                }
                if is_none {
                    absent_ordinals.push(ordinal);
                }
                member_origins.push(origin.clone());
            }
            all_member_ids.extend(member_ids.iter().cloned());
            if selected {
                selected_rosters.insert(leaf_id.to_owned(), member_ids.clone());
                selected_leaves.push(serde_json::json!({"literalValueId":leaf_id,"declarationValueId":declaration_id,"literalOrdinal":literal_ordinal,"memberValueIds":member_ids,"memberOrigins":member_origins,"explicitNoneOrdinals":none_ordinals,"absentMemberOrdinals":absent_ordinals}));
            } else {
                // The direct literal wire shape remains unchanged.
                static_roster = Some((member_ids, member_origins, none_ordinals, absent_ordinals));
            }
        }
        if let Some((ids, origins, none, absent)) = static_roster {
            member_ids = ids;
            member_origins = origins;
            none_ordinals = none;
            absent_ordinals = absent;
        }
        let selected_json = serde_json::json!(selected_leaves);
        let mut consumers = HashSet::new();
        let mut pending = vec![binder_id.clone()];
        while let Some(id) = pending.pop() {
            if let Some(edges) = reverse_edges.get(&id) {
                for child in edges {
                    if consumers.insert(child.clone()) {
                        pending.push(child.clone());
                    }
                }
            }
        }
        let mut consumers: Vec<_> = consumers.into_iter().collect();
        consumers.sort();
        if receipt.get("binderValueId").and_then(Value::as_str) != Some(binder_id.as_str())
            || receipt.get("sourceValueId").and_then(Value::as_str)
                != element
                    .get("iterationSourceValueId")
                    .and_then(Value::as_str)
            || receipt.get("literalValueId").and_then(Value::as_str) != literal_id
            || selected && receipt.get("literalValueId").is_some()
            || receipt.get("selectedLeaves") != selected.then_some(&selected_json)
            || receipt.get("typeIdentity").and_then(Value::as_str) != Some(nominal)
            || receipt.get("sourceOrder").and_then(Value::as_f64)
                != element.get("iterationSourceOrder").and_then(Value::as_f64)
            || receipt.get("sourceOrder").and_then(Value::as_f64).is_none()
            || receipt.get("memberValueIds") != Some(&serde_json::json!(member_ids))
            || receipt.get("memberOrigins") != Some(&serde_json::json!(member_origins))
            || receipt.get("explicitNoneOrdinals") != Some(&serde_json::json!(none_ordinals))
            || receipt.get("absentMemberOrdinals") != Some(&serde_json::json!(absent_ordinals))
            || receipt.get("consumerValueIds") != Some(&serde_json::json!(consumers))
            || !optional && !none_ordinals.is_empty()
            || collection_nodes.contains_key(binder_id.as_str())
        {
            return Err(invalid_frame());
        }
        let authored = source_authorities
            .remove(element_id)
            .ok_or_else(invalid_frame)?;
        // The compiler's detached member-source proof retains the exact
        // nominal singleton owner graph, independently of the roster.
        let mut required_sources = HashSet::new();
        let mut pending_sources: Vec<_> = all_member_ids.iter().map(String::as_str).collect();
        if selected {
            pending_sources.push(source_id);
        }
        while let Some(id) = pending_sources.pop() {
            if !required_sources.insert(id) {
                continue;
            }
            let node = collection_nodes
                .get(id)
                .copied()
                .ok_or_else(invalid_frame)?;
            pending_sources.extend(collection_dependencies(node));
        }
        let mut proved_sources = HashSet::new();
        for row in authored
            .get("memberSources")
            .and_then(Value::as_array)
            .ok_or_else(invalid_frame)?
        {
            let id = row
                .get("valueId")
                .and_then(Value::as_str)
                .ok_or_else(invalid_frame)?;
            let raw = raw_collection_rows
                .get(id)
                .and_then(|raw| raw.as_object())
                .ok_or_else(invalid_frame)?;
            let mut expected = raw.clone();
            expected.remove("geometryLeafTargets");
            expected.remove("geometryFieldViews");
            if !proved_sources.insert(id) || row != &Value::Object(expected) {
                return Err(invalid_frame());
            }
        }
        if proved_sources != required_sources {
            return Err(invalid_frame());
        }
        if authored.get("source").and_then(Value::as_str)
            != element.get("iterationSource").and_then(Value::as_str)
            || authored.get("sourceValueId").and_then(Value::as_str)
                != element
                    .get("iterationSourceValueId")
                    .and_then(Value::as_str)
            || authored.get("sourceOrder").and_then(Value::as_f64)
                != receipt.get("sourceOrder").and_then(Value::as_f64)
            || !authored
                .get("sourceOrder")
                .and_then(Value::as_f64)
                .is_some_and(|order| order.is_finite() && order >= 0.0)
            || authored.get("typeIdentity").and_then(Value::as_str) != Some(nominal)
            || authored.get("memberValueIds") != Some(&serde_json::json!(member_ids))
            || authored.get("memberOrigins") != Some(&serde_json::json!(member_origins))
            || authored.get("selectedLeaves") != selected.then_some(&selected_json)
        {
            return Err(invalid_frame());
        }
        let proof = ValidatedWholeRecordIteration {
            alias_value_id: binder_id,
            member_value_ids: member_ids,
            consumer_value_ids: consumers,
            selected_leaves: selected_rosters,
        };
        if let Some(owner) = owner {
            if owner.whole_record_alias.is_some() {
                return Err(invalid_frame());
            }
            owner.whole_record_alias = Some(proof);
        } else if generic_whole_record_aliases
            .insert(element_id.to_owned(), proof)
            .is_some()
        {
            return Err(invalid_frame());
        }
    }
    if !source_authorities.is_empty() {
        return Err(invalid_frame());
    }
    let record_collection_inspection = selected_version.and_then(|index| {
        let ValidatedBindingVersionKind::Declare {
            initializer: Some(root),
        } = &versions.get(index)?.kind
        else {
            return None;
        };
        super::inspection::prove_record_collection_sentinels(root, &collection_nodes)
            .filter(|(nodes, _)| !nodes.is_empty())
    });
    Ok(ValidatedBindingVersions {
        record_collection_inspection,
        versions,
        binding_ids,
        declared_types,
        element_source_orders,
        conditional_owners_by_element_id,
        for_group_owners_by_element_id,
        collection_values,
        immutable_for_groups,
        generic_record_projections,
        generic_whole_record_aliases,
    })
}
