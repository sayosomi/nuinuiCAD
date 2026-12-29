//! Validates and materializes general numeric-expression BindingId slots.
//! Numeric expression tokens remain owned by the existing
//! numeric-expression runtime after this pass.
use std::collections::{HashMap, HashSet};
use std::ops::Range;

use serde::Deserialize;
use serde_json::{Map, Value};

use super::errors::geometry_error;
use super::numeric_expression::{
    split_intermediate_parameter, LegacyNumericObservation, LegacyNumericSelection,
};
use super::scalar_expression_runtime::evaluate_document_typed_expression_with_optional_observer;
use super::scalars::inspection::{
    DrawableNumericInspectionSelector, InspectionFrame, TransformationNumericInspectionSelector,
};
use super::scalars::{
    declared_scalar_expression_type, validate_typed_expression_payload, BuiltinFunctionName,
    GeometryInterfaceType, ScalarBinaryOperator, ScalarDocumentBindingResolver, ScalarEvaluation,
    ScalarEvaluationErrorContext, ScalarType, ScalarValue, TypedBuiltinArgument,
    TypedScalarCallTarget, TypedScalarExpression, ValidatedBindingVersions,
};
use super::types::{
    element_display_name, element_id, element_name, element_type, DependencyError, EvaluationState,
};

#[derive(Debug)]
pub(crate) struct ValidatedNumericBindingReference {
    binding_id: String,
    name: String,
    expression_start: usize,
    expression_end: usize,
}

impl ValidatedNumericBindingReference {
    fn matches(&self, binding: &str, span: &Range<usize>) -> bool {
        self.binding_id == binding
            && self.expression_start == span.start
            && self.expression_end == span.end
    }
}

#[derive(Debug)]
pub(crate) struct ValidatedNumericBinding {
    pub(crate) element_id: String,
    parameter_key: String,
    expression: String,
    references: Vec<ValidatedNumericBindingReference>,
    typed_expression: Option<TypedScalarExpression>,
}

impl ValidatedNumericBinding {
    pub(crate) fn parameter_key(&self) -> &str {
        &self.parameter_key
    }
    pub(crate) fn typed_expression(&self) -> Option<&TypedScalarExpression> {
        self.typed_expression.as_ref()
    }
    pub(crate) fn matches_parameter_key(&self, key: &str) -> bool {
        self.parameter_key == key
    }

    pub(super) fn matches_legacy_binder(
        &self,
        owner: &str,
        expression: &str,
        binder: &str,
    ) -> bool {
        self.element_id == owner
            && self.expression == expression
            && self.typed_expression.is_none()
            && self
                .references
                .iter()
                .any(|reference| reference.binding_id == binder)
    }

    pub(super) fn matches_canonical_legacy_reference(
        &self,
        binding: &str,
        span: &Range<usize>,
    ) -> bool {
        self.typed_expression.is_none()
            && self.references.len() <= 20_000
            && self
                .references
                .iter()
                .filter(|reference| reference.matches(binding, span))
                .take(2)
                .count()
                == 1
    }

    /// This decoded builtin can consult drawable stages but cannot read a
    /// scalar binding, directly or through a computed collection operand.
    pub(crate) fn is_binding_free_direct_path_distance(&self) -> bool {
        self.references.is_empty()
            && matches!(
                self.typed_expression.as_ref(),
                Some(TypedScalarExpression::Call {
                    target: TypedScalarCallTarget::Builtin(BuiltinFunctionName::PathDistance),
                    args, r#type: Some(ScalarType::Number), ..
                }) if args.len() == 3 && args.iter().all(|argument| {
                        let target = match argument {
                            TypedBuiltinArgument::GeometryReference { target, .. } |
                            TypedBuiltinArgument::GeometryEndpoint { target, .. } => target.as_ref(),
                            _ => None,
                        };
                        target.is_some_and(|target| {
                            target.stage_path.as_ref().is_some_and(|stage| !stage.is_empty()) &&
                            target.geometry_value_occurrence.is_none() &&
                            target.geometry_value_binder_id.is_none() &&
                            target.for_group_template_element_id.is_none() &&
                            target.for_group_index.is_none()
                        })
                    })
            )
    }
}

fn payload_error(message: impl Into<String>) -> String {
    message.into()
}

pub(crate) fn utf16_byte_offset(value: &str, offset: usize) -> Option<usize> {
    let mut units = 0usize;
    for (byte, ch) in value.char_indices() {
        if units == offset {
            return Some(byte);
        }
        units += ch.len_utf16();
        if units > offset {
            return None;
        }
    }
    (units == offset).then_some(value.len())
}

enum IntermediateNumericField<'a> {
    Flat(&'a str),
    CoordinateAxis(&'a str),
}

fn intermediate_numeric_slot<'a>(
    knots: &[Value],
    key: &'a str,
) -> Option<(usize, IntermediateNumericField<'a>)> {
    let (id, field) = split_intermediate_parameter(key)?;
    if field == "point" {
        return None;
    }
    let mut matches = knots
        .iter()
        .enumerate()
        .filter(|(_, knot)| knot.get("id").and_then(Value::as_str) == Some(id));
    let (index, knot) = matches.next()?;
    if matches.next().is_some() {
        return None;
    }
    if let Some(axis) = field.strip_prefix("point:") {
        let point = knot.get("point")?;
        if point.get("mode").and_then(Value::as_str) != Some("coordinate") {
            return None;
        }
        Some((index, IntermediateNumericField::CoordinateAxis(axis)))
    } else {
        Some((index, IntermediateNumericField::Flat(field)))
    }
}

fn numeric_expression<'a>(element: &'a Value, parameter_key: &str) -> Option<&'a str> {
    let object = element.as_object()?;
    let value = if let Some(rest) = parameter_key.strip_prefix("points:") {
        let (index, axis) = rest.split_once(':')?;
        if !matches!(axis, "x" | "y") {
            return None;
        }
        object
            .get("points")?
            .as_array()?
            .get(index.parse::<usize>().ok()?)?
            .get(axis)?
    } else if let Some(rest) = parameter_key.strip_prefix("intermediate:") {
        let knots = object.get("intermediatePoints")?.as_array()?;
        let (index, field) = intermediate_numeric_slot(knots, rest)?;
        let knot = knots.get(index)?;
        match field {
            IntermediateNumericField::Flat(key) => knot.get(key)?,
            IntermediateNumericField::CoordinateAxis(axis) => knot.get("point")?.get(axis)?,
        }
    } else if matches!(parameter_key, "distance" | "ratio") && object.get("placement").is_some() {
        object.get("placement")?.get("value")?
    } else if let Some((anchor, axis)) = parameter_key.rsplit_once(':') {
        if matches!(axis, "x" | "y") {
            object.get(anchor)?.get(axis)?
        } else {
            object.get(parameter_key)?
        }
    } else {
        object.get(parameter_key)?
    };
    value
        .get("kind")
        .and_then(Value::as_str)
        .filter(|kind| *kind == "expression")?;
    value.get("expression")?.as_str()
}

fn numeric_expression_mut<'a>(
    element: &'a mut Value,
    parameter_key: &str,
) -> Option<&'a mut Value> {
    let object = element.as_object_mut()?;
    if let Some(rest) = parameter_key.strip_prefix("points:") {
        let (index, axis) = rest.split_once(':')?;
        if !matches!(axis, "x" | "y") {
            return None;
        }
        return object
            .get_mut("points")?
            .as_array_mut()?
            .get_mut(index.parse::<usize>().ok()?)?
            .get_mut(axis);
    }
    if let Some(rest) = parameter_key.strip_prefix("intermediate:") {
        let knots = object.get_mut("intermediatePoints")?.as_array_mut()?;
        let (index, field) = intermediate_numeric_slot(knots, rest)?;
        let knot = knots.get_mut(index)?;
        return match field {
            IntermediateNumericField::Flat(key) => knot.get_mut(key),
            IntermediateNumericField::CoordinateAxis(axis) => knot.get_mut("point")?.get_mut(axis),
        };
    }
    if matches!(parameter_key, "distance" | "ratio") && object.get("placement").is_some() {
        return object.get_mut("placement")?.get_mut("value");
    }
    if let Some((anchor, axis)) = parameter_key.rsplit_once(':') {
        if matches!(axis, "x" | "y") {
            return object.get_mut(anchor)?.get_mut(axis);
        }
    }
    object.get_mut(parameter_key)
}

fn owns_geometry_iteration_property(
    consumer_id: &str,
    binder_id: &str,
    property: &str,
    elements_by_id: &HashMap<&str, &Value>,
    geometry_iteration_by_owner: &HashMap<&str, (String, &str)>,
) -> bool {
    let Some(mut element) = elements_by_id.get(consumer_id).copied() else {
        return false;
    };
    let mut visited = HashSet::from([consumer_id]);
    let mut owns_id = false;
    while let Some(owner_id) = element.get("parentGroupId").and_then(Value::as_str) {
        if !visited.insert(owner_id) {
            return false;
        }
        let Some(owner) = elements_by_id.get(owner_id).copied() else {
            return false;
        };
        match element_type(owner) {
            Some("forGroup" | "group" | "conditionalGroup") => {}
            // A Module instance is a lexical boundary. The exact owning
            // runtime loops above the consumer must be inside it.
            Some("moduleInstance") => break,
            _ => return false,
        }
        if geometry_iteration_by_owner
            .get(owner_id)
            .is_some_and(|(id, kind)| {
                id == binder_id
                    && match *kind {
                        "point" => matches!(property, "x" | "y"),
                        "line" | "path" => property == "length",
                        _ => false,
                    }
            })
        {
            owns_id = true;
        }
        element = owner;
    }
    owns_id
}

// Record fields are frame-local, unlike ordinary scalar bindings. Keep the
// validated owner and field type with each ID rather than registering it as a
// document-wide numeric value.
struct RecordIterationField<'a> {
    owner_id: &'a str,
    declared_type: &'a ScalarType,
    start: usize,
    exit: Option<usize>,
}

fn owns_record_iteration_field(
    consumer_id: &str,
    field: &RecordIterationField<'_>,
    elements_by_id: &HashMap<&str, &Value>,
    versions: &ValidatedBindingVersions,
) -> bool {
    let Some(order) = versions.element_source_orders.get(consumer_id) else {
        // Synthetic transformation entries are not authored drawable templates.
        return false;
    };
    if *order <= field.start || field.exit.is_some_and(|exit| *order > exit) {
        return false;
    }
    let Some(mut consumer) = elements_by_id.get(consumer_id).copied() else {
        return false;
    };
    // Module Record authority is limited to the direct drawable consumer;
    // the validated owner must not leak a field to ancestors or siblings.
    if versions
        .for_group_owners_by_element_id
        .get(field.owner_id)
        .is_some_and(|owner| owner.module_execution_owner)
    {
        return consumer.get("parentGroupId").and_then(Value::as_str) == Some(field.owner_id);
    }
    let mut visited = HashSet::from([consumer_id]);
    let mut owns_field = false;
    while let Some(parent) = consumer.get("parentGroupId") {
        let Some(parent_id) = parent.as_str() else {
            return false;
        };
        if !visited.insert(parent_id) {
            return false;
        }
        let Some(owner) = elements_by_id.get(parent_id).copied() else {
            return false;
        };
        if field.exit.is_none() && element_type(owner) == Some("forGroup") {
            if versions
                .for_group_owners_by_element_id
                .contains_key(parent_id)
            {
                // A required nested generic projection was admitted only as
                // a direct leaf of this root ordered owner. Its field is
                // available to descendants of the leaf, not its parent.
                if !owns_field
                    || !versions
                        .generic_record_projections
                        .contains_key(field.owner_id)
                    || elements_by_id
                        .get(field.owner_id)
                        .and_then(|child| child.get("parentGroupId"))
                        .and_then(Value::as_str)
                        != Some(parent_id)
                {
                    return false;
                }
            }
            owns_field |= parent_id == field.owner_id;
            consumer = owner;
            continue;
        }
        match element_type(owner) {
            // The ordered scheduler can only enter an authored forGroup with
            // a validated execution owner. Do not admit a leaf into an
            // ownerless nested frame it cannot supply.
            Some("forGroup")
                if versions
                    .for_group_owners_by_element_id
                    .contains_key(parent_id)
                    || versions.generic_record_projections.contains_key(parent_id)
                        && owner.get("parentGroupId").and_then(Value::as_str)
                            == Some(field.owner_id) => {}
            Some("group" | "conditionalGroup") => {}
            // This descriptor was validated for a root loop, not a Module.
            _ => return false,
        }
        owns_field |= parent_id == field.owner_id;
        consumer = owner;
    }
    owns_field
}

struct GeometryCarryOwner<'a> {
    element_id: &'a str,
    declared_type: GeometryInterfaceType,
    start: usize,
    exit: usize,
}

fn geometry_carry_owners<'a>(
    versions: &'a ValidatedBindingVersions,
    elements: &HashMap<&str, &Value>,
) -> HashMap<&'a str, GeometryCarryOwner<'a>> {
    let owners: HashMap<_, _> = versions
        .for_group_owners_by_element_id
        .iter()
        .map(|(id, owner)| (owner.owner_statement_id.as_str(), (id.as_str(), owner)))
        .collect();
    let iteration_ids: HashSet<_> = versions
        .for_group_owners_by_element_id
        .values()
        .map(|owner| owner.iteration_binding_id.as_str())
        .collect();
    let mut result = HashMap::new();
    let mut duplicates = HashSet::new();
    for (plan_id, plan) in &versions.immutable_for_groups {
        let Some(&(element_id, _)) = owners.get(plan_id.as_str()) else {
            continue;
        };
        let Some(&start) = versions.element_source_orders.get(element_id) else {
            continue;
        };
        for carry in &plan.geometry_carries {
            let binding_id = carry.binding_id.as_str();
            if iteration_ids.contains(binding_id)
                || versions.declared_types.contains_key(binding_id)
            {
                duplicates.insert(binding_id);
                continue;
            }
            if result
                .insert(
                    binding_id,
                    GeometryCarryOwner {
                        element_id,
                        declared_type: carry.declared_type,
                        start,
                        exit: start,
                    },
                )
                .is_some()
            {
                duplicates.insert(binding_id);
            }
        }
    }
    result.retain(|id, _| !duplicates.contains(id));
    if result.is_empty() {
        return result;
    }
    // Source orders for materialized drawables and the ordered scalar
    // owner-chain exit positions are different timelines (notably in a
    // nested Module loop). Determine the drawable boundary from the
    // concrete owner subtree in the same timeline as the consumer.
    let mut exits: HashMap<&str, usize> = result
        .values()
        .map(|owner| (owner.element_id, owner.start))
        .collect();
    for (id, &order) in &versions.element_source_orders {
        let Some(mut element) = elements.get(id.as_str()).copied() else {
            return HashMap::new();
        };
        let mut seen = HashSet::from([id.as_str()]);
        while let Some(parent_id) = element.get("parentGroupId").and_then(Value::as_str) {
            if !seen.insert(parent_id) {
                return HashMap::new();
            }
            let Some(parent) = elements.get(parent_id).copied() else {
                return HashMap::new();
            };
            if let Some(exit) = exits.get_mut(parent_id) {
                *exit = (*exit).max(order);
            }
            element = parent;
        }
    }
    for owner in result.values_mut() {
        owner.exit = exits[owner.element_id];
    }
    result
}

/// A carry is valid either in its own active loop or after that loop in
/// the scope that owns it. This is not an iteration-binder ancestry proof:
/// the final state remains available after the loop has retired.
fn owns_geometry_carry_property(
    consumer_id: &str,
    binding_id: &str,
    property: &str,
    point_key: Option<&str>,
    elements: &HashMap<&str, &Value>,
    versions: Option<&ValidatedBindingVersions>,
    carry_owners: &HashMap<&str, GeometryCarryOwner<'_>>,
) -> bool {
    let Some(versions) = versions else {
        return false;
    };
    let Some(owner) = carry_owners.get(binding_id) else {
        return false;
    };
    let supported = match (owner.declared_type, point_key) {
        (GeometryInterfaceType::Point, None) => matches!(property, "x" | "y"),
        (GeometryInterfaceType::Line | GeometryInterfaceType::Path, None) => matches!(
            property,
            "length"
                | "startAngleDeg"
                | "endAngleDeg"
                | "startPoint.x"
                | "startPoint.y"
                | "endPoint.x"
                | "endPoint.y"
        ),
        (GeometryInterfaceType::Line | GeometryInterfaceType::Path, Some("start" | "end")) => {
            matches!(property, "x" | "y")
        }
        _ => false,
    };
    if !supported {
        return false;
    }
    let owner_id = owner.element_id;
    let Some(owner_element) = elements.get(owner_id).copied() else {
        return false;
    };
    let Some(&consumer_order) = versions.element_source_orders.get(consumer_id) else {
        return false;
    };
    if consumer_order <= owner.start {
        return false;
    }
    let owner_parent = owner_element.get("parentGroupId").and_then(Value::as_str);
    let mut visited = HashSet::from([consumer_id]);
    let Some(mut element) = elements.get(consumer_id).copied() else {
        return false;
    };
    let mut owns_scope = false;
    let mut inside_loop = false;
    while let Some(parent_id) = element.get("parentGroupId").and_then(Value::as_str) {
        if !visited.insert(parent_id) {
            return false;
        }
        let Some(parent) = elements.get(parent_id).copied() else {
            return false;
        };
        inside_loop |= parent_id == owner_id;
        if Some(parent_id) == owner_parent {
            if element_type(parent) == Some("conditionalGroup")
                && owner_element.get("conditionalBranch") != element.get("conditionalBranch")
            {
                return false;
            }
            owns_scope = true;
        }
        match element_type(parent) {
            Some("forGroup" | "group" | "conditionalGroup") => element = parent,
            Some("moduleInstance") => {
                return inside_loop || (owns_scope && consumer_order > owner.exit)
            }
            _ => return false,
        }
    }
    inside_loop || ((owner_parent.is_none() || owns_scope) && consumer_order > owner.exit)
}

#[derive(Debug, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct GeometryCarryPropertyRead {
    element_id: String,
    parameter_key: String,
    start: usize,
    end: usize,
    binding_id: String,
    element_name: String,
    property: String,
    point_key: Option<String>,
}

fn geometry_carry_reads(
    payload: Option<&Value>,
) -> Result<HashSet<GeometryCarryPropertyRead>, String> {
    let Some(payload) = payload else {
        return Ok(HashSet::new());
    };
    let rows: Vec<GeometryCarryPropertyRead> = serde_json::from_value(payload.clone())
        .map_err(|_| payload_error("invalid compiled geometry carry property receipts"))?;
    let mut reads = HashSet::new();
    let mut sites = HashSet::new();
    for row in rows {
        if row.element_id.is_empty()
            || row.parameter_key.is_empty()
            || row.binding_id.is_empty()
            || row.element_name.is_empty()
            || row.property.is_empty()
            || row.end <= row.start
            || !sites.insert((
                row.element_id.clone(),
                row.parameter_key.clone(),
                row.start,
                row.end,
            ))
            || !reads.insert(row)
        {
            return Err(payload_error(
                "invalid or duplicate compiled geometry carry property receipt",
            ));
        }
    }
    Ok(reads)
}

struct RecordIterationAdmission<'a> {
    fields: HashMap<&'a str, RecordIterationField<'a>>,
    collection_owners: HashMap<&'a str, Vec<&'a str>>,
    versions: Option<&'a ValidatedBindingVersions>,
    has_unowned_nested_loop: bool,
}

// A previously rejected request becomes runnable as a whole when its first
// projected reference is admitted. The ordered scheduler also enters its
// nested loop templates, even if they do not consume that record field.
fn has_unowned_nested_ordered_loop(
    elements_by_id: &HashMap<&str, &Value>,
    versions: &ValidatedBindingVersions,
) -> bool {
    let owners = &versions.for_group_owners_by_element_id;
    elements_by_id.iter().any(|(&id, element)| {
        if element_type(element) != Some("forGroup")
            || owners.contains_key(id)
            || versions.generic_record_projections.contains_key(id)
        {
            return false;
        }
        let mut visited = HashSet::from([id]);
        let mut element = *element;
        while let Some(parent_id) = element.get("parentGroupId").and_then(Value::as_str) {
            if !visited.insert(parent_id) {
                break;
            }
            if owners.contains_key(parent_id) {
                return true;
            }
            let Some(parent) = elements_by_id.get(parent_id) else {
                break;
            };
            element = parent;
        }
        false
    })
}

struct GeometryBindingAdmission<'a, 'source> {
    iterations: &'a HashMap<&'source str, (String, &'source str)>,
    carries: &'a HashMap<&'source str, GeometryCarryOwner<'source>>,
    reads: &'a HashSet<GeometryCarryPropertyRead>,
}

fn collection_frame_active(
    value_id: &str,
    consumer_id: &str,
    elements_by_id: &HashMap<&str, &Value>,
    admission: &RecordIterationAdmission<'_>,
) -> bool {
    let Some(owners) = admission.collection_owners.get(value_id) else {
        return true;
    };
    let mut ancestors = HashSet::new();
    let mut current = consumer_id;
    while let Some(parent) = elements_by_id
        .get(current)
        .and_then(|element| element.get("parentGroupId"))
        .and_then(Value::as_str)
    {
        if !ancestors.insert(parent) {
            return false;
        }
        current = parent;
    }
    owners.iter().all(|owner| ancestors.contains(owner))
}

fn validate_typed_expression_runtime_targets(
    expression: &TypedScalarExpression,
    elements_by_id: &HashMap<&str, &Value>,
    valid_binding_ids: &HashSet<&str>,
    consumer: (&str, &str),
    record_iteration: &RecordIterationAdmission<'_>,
    geometry: &GeometryBindingAdmission<'_, '_>,
) -> Result<(), String> {
    let (consumer_id, parameter_key) = consumer;
    let mut pending = vec![(expression, Vec::<&str>::new())];
    let mut declared_local_binding_ids = HashSet::new();
    while let Some((node, local_binding_ids)) = pending.pop() {
        match node {
            TypedScalarExpression::Reference {
                binding_id, r#type, ..
            } => {
                if let Some(binding_id) = binding_id {
                    if let Some(field) = record_iteration.fields.get(binding_id.as_str()) {
                        if record_iteration.has_unowned_nested_loop {
                            return Err(payload_error(
                                "numeric binding typedExpression record iteration field cannot be admitted with an ownerless nested ordered loop",
                            ));
                        }
                        let optional_direct = matches!(field.declared_type,
                            ScalarType::Optional { value_type } if value_type.as_ref() == &ScalarType::Number)
                            && matches!(expression, TypedScalarExpression::Binary {
                                operator: ScalarBinaryOperator::Coalesce, left, ..
                            } if std::ptr::eq(left.as_ref(), node))
                            && elements_by_id
                                .get(consumer_id)
                                .and_then(|element| element.get("parentGroupId"))
                                .and_then(Value::as_str)
                                == Some(field.owner_id);
                        let module_indirect = record_iteration.versions.is_some_and(|versions| {
                            versions
                                .for_group_owners_by_element_id
                                .get(field.owner_id)
                                .is_some_and(|owner| owner.module_execution_owner)
                                && !std::ptr::eq(expression, node)
                                && !optional_direct
                        });
                        // An ordered root Record projection already proves
                        // the exact scalar field and owning frame. An authored
                        // numeric expression may consume a boolean, string or
                        // choice field inside a condition or comparison.
                        // Keep the narrower legacy Module/generic and optional
                        // admission rules; do not admit an untyped field.
                        let ordered_required_scalar =
                            record_iteration.versions.is_some_and(|versions| {
                                versions
                                    .for_group_owners_by_element_id
                                    .get(field.owner_id)
                                    .is_some_and(|owner| {
                                        !owner.module_execution_owner
                                            && owner.record_projection.is_some()
                                    })
                            }) && matches!(
                                field.declared_type,
                                ScalarType::Boolean
                                    | ScalarType::String
                                    | ScalarType::Choice { .. }
                            );
                        if (field.declared_type != &ScalarType::Number
                            && !optional_direct
                            && !ordered_required_scalar)
                            || module_indirect
                            || r#type.as_ref() != Some(field.declared_type)
                            || local_binding_ids.contains(&binding_id.as_str())
                            || !record_iteration.versions.is_some_and(|versions| {
                                owns_record_iteration_field(
                                    consumer_id,
                                    field,
                                    elements_by_id,
                                    versions,
                                )
                            })
                        {
                            return Err(payload_error(
                                "numeric binding typedExpression record iteration field has invalid type or inactive owner",
                            ));
                        }
                    } else if !valid_binding_ids.contains(binding_id.as_str())
                        && !local_binding_ids.contains(&binding_id.as_str())
                    {
                        return Err(payload_error(
                            "numeric binding typedExpression reference bindingId does not exist in the scalar program",
                        ));
                    }
                }
            }
            TypedScalarExpression::GeometryProperty {
                span,
                element_name,
                element_id,
                geometry_value_binder_id,
                geometry_carry,
                geometry_value_point_key,
                property,
                r#type,
                collection_value_id,
                collection_length,
                stage_path,
                geometry_value_occurrence,
                for_group_template_element_id,
                for_group_index,
                geometry_collection_property_argument,
                ..
            } => {
                if let Some(binder_id) = geometry_value_binder_id.as_deref() {
                    if *r#type != ScalarType::Number
                        || !element_id.is_empty()
                        || (!geometry_carry && geometry_value_point_key.is_some())
                        || geometry_value_occurrence.is_some()
                        || collection_value_id.is_some()
                        || collection_length.is_some()
                        || (*geometry_carry && stage_path.is_some())
                        || for_group_template_element_id.is_some()
                        || for_group_index.is_some()
                        || geometry_collection_property_argument.is_some()
                        || !(if *geometry_carry {
                            geometry.reads.contains(&GeometryCarryPropertyRead {
                                element_id: consumer_id.to_owned(),
                                parameter_key: parameter_key.to_owned(),
                                start: span.start,
                                end: span.end,
                                binding_id: binder_id.to_owned(),
                                element_name: element_name.clone(),
                                property: property.clone(),
                                point_key: geometry_value_point_key.clone(),
                            }) && owns_geometry_carry_property(
                                consumer_id,
                                binder_id,
                                property,
                                geometry_value_point_key.as_deref(),
                                elements_by_id,
                                record_iteration.versions,
                                geometry.carries,
                            )
                        } else {
                            owns_geometry_iteration_property(
                                consumer_id,
                                binder_id,
                                property,
                                elements_by_id,
                                geometry.iterations,
                            )
                        })
                    {
                        // Preserve the existing Point rejection reason for x/y payloads.
                        return Err(payload_error(match property.as_str() {
                            "x" | "y" => "numeric binding typedExpression point binder is not owned by the consumer's lexical forGroup",
                            _ => "numeric binding typedExpression geometry property is not owned by the consumer's lexical forGroup",
                        }));
                    }
                    continue;
                }
                if let Some(argument) = geometry_collection_property_argument.as_deref() {
                    let TypedBuiltinArgument::GeometryCollectionArgument { index, .. } = argument
                    else {
                        return Err(payload_error(
                            "numeric binding typedExpression geometry collection property requires an indexed member",
                        ));
                    };
                    pending.push((index, local_binding_ids));
                    continue;
                }
                let target_element_id = for_group_template_element_id
                    .as_deref()
                    .unwrap_or(element_id.as_str());
                if geometry_value_occurrence.is_none()
                    && collection_value_id.is_none()
                    && !elements_by_id.contains_key(target_element_id)
                {
                    return Err(payload_error(
                        "numeric binding typedExpression geometry target does not match an element",
                    ));
                }
                if let Some(index) = for_group_index {
                    pending.push((index, local_binding_ids));
                }
            }
            TypedScalarExpression::LoopMember { index, .. } => {
                if let Some(index) = index {
                    pending.push((index, local_binding_ids));
                }
            }
            TypedScalarExpression::CollectionIndex {
                index,
                collection_value_id,
                collection_selection,
                ..
            } => {
                let ids = collection_value_id
                    .iter()
                    .chain(collection_selection.iter().flat_map(|(_, ids)| ids));
                if ids.into_iter().any(|id| {
                    !collection_frame_active(id, consumer_id, elements_by_id, record_iteration)
                }) {
                    return Err(payload_error(
                        "numeric binding typedExpression Record collection read has inactive owner",
                    ));
                }
                if let Some((selector, _)) = collection_selection {
                    pending.push((selector, local_binding_ids.clone()));
                }
                pending.push((index, local_binding_ids));
            }
            TypedScalarExpression::Unary { operand, .. }
            | TypedScalarExpression::Group {
                expression: operand,
                ..
            } => pending.push((operand, local_binding_ids)),
            TypedScalarExpression::Binary { left, right, .. } => {
                pending.push((left, local_binding_ids.clone()));
                pending.push((right, local_binding_ids));
            }
            TypedScalarExpression::ValueIf {
                condition,
                then_branch,
                else_branch,
                ..
            } => {
                pending.push((condition, local_binding_ids.clone()));
                pending.push((then_branch, local_binding_ids.clone()));
                pending.push((else_branch, local_binding_ids));
            }
            TypedScalarExpression::ValueMatch {
                scrutinee, arms, ..
            } => {
                let scrutinee_type = declared_scalar_expression_type(scrutinee);
                pending.push((scrutinee, local_binding_ids.clone()));
                for arm in arms {
                    let geometry_binder = arm.binder_id.is_some() && arm.binder_type.is_none()
                        && matches!(scrutinee_type.as_ref(),
                            Some(ScalarType::Optional{value_type}) if matches!(value_type.as_ref(),ScalarType::Boolean))
                        && matches!(scrutinee.as_ref(),
                            TypedScalarExpression::OptionalMember {target:Some(super::scalars::ScalarExpressionResolvedOptionalMemberTarget::GeometryPresence {..}),..}
                            | TypedScalarExpression::NoneLiteral {..});
                    let has_binder_metadata =
                        arm.binder_id.is_some() && (arm.binder_type.is_some() || geometry_binder);
                    if arm.binder.is_some() != has_binder_metadata
                        || (arm.binder_type.is_some() && arm.binder_id.is_none())
                        || (arm.binder_id.is_some() && !has_binder_metadata)
                    {
                        return Err(payload_error(
                            "numeric binding typedExpression value-match binder metadata is incomplete",
                        ));
                    }

                    let mut arm_binding_ids = local_binding_ids.clone();
                    if let Some(binder_id) = arm.binder_id.as_deref() {
                        if binder_id.is_empty()
                            || arm.label != "some"
                            || matches!(arm.binder.as_deref(), None | Some(""))
                            || (!geometry_binder
                                && !matches!(
                                    (scrutinee_type.as_ref(),arm.binder_type.as_ref()),
                                    (Some(ScalarType::Optional { value_type }),Some(binder_type)) if value_type.as_ref() == binder_type
                                ))
                        {
                            return Err(payload_error(
                                "numeric binding typedExpression value-match binder metadata does not match its optional some arm",
                            ));
                        }
                        if valid_binding_ids.contains(binder_id)
                            || !declared_local_binding_ids.insert(binder_id)
                        {
                            return Err(payload_error(
                                "numeric binding typedExpression value-match binderId must be unique and local",
                            ));
                        }
                        if !geometry_binder {
                            arm_binding_ids.push(binder_id);
                        }
                    }
                    pending.push((&arm.expression, arm_binding_ids));
                }
            }
            TypedScalarExpression::Call { args, .. } => {
                for argument in args {
                    if let TypedBuiltinArgument::Scalar { expression } = argument {
                        pending.push((expression, local_binding_ids.clone()));
                    } else if let TypedBuiltinArgument::GeometryReference {
                        target: Some(target),
                        ..
                    }
                    | TypedBuiltinArgument::GeometryEndpoint {
                        target: Some(target),
                        ..
                    } = argument
                    {
                        let target_element_id = target
                            .for_group_template_element_id
                            .as_deref()
                            .unwrap_or(target.statement_id.as_str());
                        // Geometry values and binders have canonical non-element identities,
                        // just as geometry-property operands above do. Their shape is validated
                        // by the typed payload boundary; availability is evaluated at runtime.
                        if target.geometry_value_occurrence.is_none()
                            && target.geometry_value_binder_id.is_none()
                            && !elements_by_id.contains_key(target_element_id)
                        {
                            return Err(payload_error(
                                "numeric binding typedExpression geometry target does not match an element",
                            ));
                        }
                        if let Some(index) = &target.for_group_index {
                            pending.push((index, local_binding_ids.clone()));
                        }
                    } else if let TypedBuiltinArgument::GeometryCollectionArgument {
                        index, ..
                    } = argument
                    {
                        pending.push((index, local_binding_ids.clone()));
                    }
                }
            }
            TypedScalarExpression::NumberLiteral { .. }
            | TypedScalarExpression::StringLiteral { .. }
            | TypedScalarExpression::BooleanLiteral { .. }
            | TypedScalarExpression::NoneLiteral { .. }
            | TypedScalarExpression::ChoiceLiteral { .. } => {}
            TypedScalarExpression::OptionalMember {
                target:
                    Some(super::scalars::ScalarExpressionResolvedOptionalMemberTarget::RecordField {
                        collection_value_id,
                        ..
                    }),
                ..
            } => {
                if !collection_frame_active(
                    collection_value_id,
                    consumer_id,
                    elements_by_id,
                    record_iteration,
                ) {
                    return Err(payload_error(
                        "numeric binding typedExpression Record collection read has inactive owner",
                    ));
                }
            }
            TypedScalarExpression::OptionalMember { .. } => {}
        }
    }
    Ok(())
}

#[cfg(test)]
fn validate_numeric_bindings_payload(
    payload: &Value,
    elements_by_id: &HashMap<&str, &Value>,
    valid_binding_ids: &HashSet<&str>,
) -> Result<Vec<ValidatedNumericBinding>, String> {
    validate_scoped_numeric_bindings_payload(
        payload,
        elements_by_id,
        valid_binding_ids,
        &HashMap::new(),
        None,
        None,
    )
}

pub(crate) fn validate_scoped_numeric_bindings_payload(
    payload: &Value,
    elements_by_id: &HashMap<&str, &Value>,
    valid_binding_ids: &HashSet<&str>,
    geometry_iteration_by_owner: &HashMap<&str, (String, &str)>,
    binding_versions: Option<&ValidatedBindingVersions>,
    carry_read_payload: Option<&Value>,
) -> Result<Vec<ValidatedNumericBinding>, String> {
    let mut record_iteration_fields = HashMap::new();
    if let Some(versions) = binding_versions {
        for (owner_id, owner) in &versions.for_group_owners_by_element_id {
            let Some(projection) = &owner.record_projection else {
                continue;
            };
            let start = versions.element_source_orders[owner_id];
            for (id, field) in &projection.fields {
                record_iteration_fields.insert(
                    id.as_str(),
                    RecordIterationField {
                        owner_id,
                        declared_type: &field.r#type,
                        start,
                        exit: Some(owner.exit_source_order),
                    },
                );
            }
        }
    }
    if let Some(versions) = binding_versions {
        for (owner_id, projection) in &versions.generic_record_projections {
            let Some(&start) = versions.element_source_orders.get(owner_id) else {
                continue;
            };
            for (id, field) in &projection.fields {
                record_iteration_fields.insert(
                    id.as_str(),
                    RecordIterationField {
                        owner_id,
                        declared_type: &field.r#type,
                        start,
                        exit: None,
                    },
                );
            }
        }
    }
    let mut collection_owners: HashMap<&str, Vec<&str>> = HashMap::new();
    if let Some(versions) = binding_versions {
        let owners = versions
            .for_group_owners_by_element_id
            .iter()
            .filter_map(|(id, owner)| owner.whole_record_alias.as_ref().map(|proof| (id, proof)))
            .chain(versions.generic_whole_record_aliases.iter());
        for (owner, proof) in owners {
            if proof.consumer_value_ids.is_empty() {
                continue;
            }
            for value in
                std::iter::once(&proof.alias_value_id).chain(proof.consumer_value_ids.iter())
            {
                collection_owners
                    .entry(value.as_str())
                    .or_default()
                    .push(owner.as_str());
            }
        }
    }
    let record_iteration = RecordIterationAdmission {
        has_unowned_nested_loop: !record_iteration_fields.is_empty()
            && binding_versions
                .is_some_and(|versions| has_unowned_nested_ordered_loop(elements_by_id, versions)),
        fields: record_iteration_fields,
        collection_owners,
        versions: binding_versions,
    };
    let carry_reads = geometry_carry_reads(carry_read_payload)?;
    let geometry_carries = binding_versions
        .map(|versions| geometry_carry_owners(versions, elements_by_id))
        .unwrap_or_default();
    let geometry = GeometryBindingAdmission {
        iterations: geometry_iteration_by_owner,
        carries: &geometry_carries,
        reads: &carry_reads,
    };
    let array = payload
        .as_array()
        .ok_or_else(|| payload_error("numericBindings must be an array"))?;
    let mut seen = HashSet::new();
    let mut result = Vec::with_capacity(array.len());
    for item in array {
        let object = item
            .as_object()
            .ok_or_else(|| payload_error("numeric binding must be an object"))?;
        if object.keys().any(|key| {
            !matches!(
                key.as_str(),
                "elementId" | "parameterKey" | "expression" | "references" | "typedExpression"
            )
        }) {
            return Err(payload_error("numeric binding has an unexpected field"));
        }
        let element_id = object
            .get("elementId")
            .and_then(Value::as_str)
            .filter(|value| !value.is_empty())
            .ok_or_else(|| payload_error("numeric binding elementId must be a non-empty string"))?
            .to_owned();
        let parameter_key = object
            .get("parameterKey")
            .and_then(Value::as_str)
            .filter(|value| !value.is_empty())
            .ok_or_else(|| {
                payload_error("numeric binding parameterKey must be a non-empty string")
            })?
            .to_owned();
        let expression = object
            .get("expression")
            .and_then(Value::as_str)
            .ok_or_else(|| payload_error("numeric binding expression must be a string"))?
            .to_owned();
        if !seen.insert((element_id.clone(), parameter_key.clone())) {
            return Err(payload_error("duplicate numeric binding entry"));
        }
        let typed_expression = object
            .get("typedExpression")
            .map(validate_typed_expression_payload)
            .transpose()
            .map_err(|error| {
                payload_error(format!(
                    "numeric binding typedExpression is invalid: {}: {}",
                    error.code.as_str(),
                    error.message
                ))
            })?;
        if let Some(typed_expression) = typed_expression.as_ref() {
            if declared_scalar_expression_type(typed_expression) != Some(ScalarType::Number) {
                return Err(payload_error(
                    "numeric binding typedExpression must have number type",
                ));
            }
            validate_typed_expression_runtime_targets(
                typed_expression,
                elements_by_id,
                valid_binding_ids,
                (element_id.as_str(), parameter_key.as_str()),
                &record_iteration,
                &geometry,
            )?;
        }
        let element = elements_by_id
            .get(element_id.as_str())
            .ok_or_else(|| payload_error("numeric binding elementId does not match an element"))?;
        if numeric_expression(element, &parameter_key) != Some(expression.as_str()) {
            return Err(payload_error(
                "numeric binding canonical parameter path does not match expression",
            ));
        }
        let refs = object
            .get("references")
            .and_then(Value::as_array)
            .ok_or_else(|| payload_error("numeric binding references must be an array"))?;
        if typed_expression.is_none() && refs.is_empty() {
            return Err(payload_error(
                "numeric binding references must be a non-empty array",
            ));
        }
        let mut references = Vec::with_capacity(refs.len());
        let mut last_end = 0usize;
        for reference in refs {
            let reference = reference
                .as_object()
                .ok_or_else(|| payload_error("numeric binding reference must be an object"))?;
            if reference.keys().any(|key| {
                !matches!(
                    key.as_str(),
                    "bindingId" | "name" | "expressionStart" | "expressionEnd"
                )
            }) {
                return Err(payload_error(
                    "numeric binding reference has an unexpected field",
                ));
            }
            let binding_id = reference
                .get("bindingId")
                .and_then(Value::as_str)
                .filter(|value| !value.is_empty())
                .ok_or_else(|| {
                    payload_error("numeric binding reference bindingId must be a non-empty string")
                })?
                .to_owned();
            let name = reference
                .get("name")
                .and_then(Value::as_str)
                .filter(|value| !value.is_empty())
                .ok_or_else(|| {
                    payload_error("numeric binding reference name must be a non-empty string")
                })?
                .to_owned();
            let start = reference
                .get("expressionStart")
                .and_then(Value::as_u64)
                .map(|value| value as usize)
                .ok_or_else(|| {
                    payload_error("numeric binding reference expressionStart must be an integer")
                })?;
            let end = reference
                .get("expressionEnd")
                .and_then(Value::as_u64)
                .map(|value| value as usize)
                .ok_or_else(|| {
                    payload_error("numeric binding reference expressionEnd must be an integer")
                })?;
            let start_byte = utf16_byte_offset(&expression, start).ok_or_else(|| {
                payload_error("numeric binding reference start is not a UTF-16 boundary")
            })?;
            let end_byte = utf16_byte_offset(&expression, end).ok_or_else(|| {
                payload_error("numeric binding reference end is not a UTF-16 boundary")
            })?;
            if start >= end
                || start < last_end
                || expression.get(start_byte..end_byte) != Some(name.as_str())
            {
                return Err(payload_error(
                    "numeric binding reference does not match its canonical occurrence",
                ));
            }
            if !valid_binding_ids.contains(binding_id.as_str()) {
                return Err(payload_error(
                    "numeric binding reference bindingId does not exist in the scalar program",
                ));
            }
            last_end = end;
            references.push(ValidatedNumericBindingReference {
                binding_id,
                name,
                expression_start: start,
                expression_end: end,
            });
        }
        result.push(ValidatedNumericBinding {
            element_id,
            parameter_key,
            expression,
            references,
            typed_expression,
        });
    }
    Ok(result)
}

fn mapping_error(element: &Value, parameter_key: &str) -> DependencyError {
    let name = element_name(element);
    geometry_error(
        element,
        format!(
            "\"{name}\" の \"{parameter_key}\" の数値式を正準の型付き参照へ対応付けられません。"
        ),
    )
}

fn scalar_issue_message(
    issue_code: &str,
    context: Option<&ScalarEvaluationErrorContext>,
    state: &EvaluationState,
) -> String {
    if issue_code == "evaluation-geometry-builtin-disabled" {
        if let Some(ScalarEvaluationErrorContext::GeometryBuiltinTarget {
            target_element_id,
            point_key,
        }) = context
        {
            let target = state
                .elements_by_id
                .get(target_element_id)
                .and_then(|index| state.elements.get(*index));
            let base = target
                .map(element_display_name)
                .filter(|name| !name.trim().is_empty())
                .unwrap_or_else(|| target_element_id.clone());
            let display_target = point_key
                .as_deref()
                .map_or_else(|| base.clone(), |key| format!("{base}.{key}"));
            let repair_action = if point_key.is_some() {
                format!("「{base}」を評価ONに")
            } else {
                "評価ONに".to_owned()
            };
            return format!(
                "「{display_target}」は評価OFFのためgeometry引数として利用できません。{repair_action}するか、参照先を変更してください。"
            );
        }
    }
    match issue_code {
        "poisoned-binding" => "評価に失敗し無効化されています。",
        "evaluation-binding-unavailable" => "参照先のbindingを解決できません。",
        "evaluation-runtime-value-type-mismatch" => "値の型が宣言と一致しません。",
        "evaluation-binding-cycle-guard" => "循環参照が検出されました。",
        "evaluation-divide-by-zero" => "0での除算が発生しました。",
        "evaluation-remainder-by-zero" => "0での剰余が発生しました。",
        "evaluation-invalid-builtin-argument" => "組み込み関数の引数が不正です。",
        "evaluation-geometry-builtin-unavailable" => "組み込み関数のgeometry引数を評価できません。参照先のgeometryが有効で、正常に評価済みか確認してください。",
        "evaluation-geometry-builtin-disabled" => "組み込み関数のgeometry引数がdisabledのため利用できません。",
        "evaluation-path-distance-invalid-source" => "pathDistanceのpathまたはpointが非有限、退化、または連続した有効なパスではありません。入力geometryを確認してください。",
        "evaluation-path-distance-off-source-point1" => "pathDistanceのpoint1はpath上にありません。参照する評価済み形状と点の座標を確認してください。",
        "evaluation-path-distance-off-source-point2" => "pathDistanceのpoint2はpath上にありません。参照する評価済み形状と点の座標を確認してください。",
        "evaluation-path-distance-ambiguous-station-point1" => "pathDistanceのpoint1はpath上の複数の通過位置に一致します。交差・折り返し以外の一意な点を指定してください。",
        "evaluation-path-distance-ambiguous-station-point2" => "pathDistanceのpoint2はpath上の複数の通過位置に一致します。交差・折り返し以外の一意な点を指定してください。",
        "evaluation-tangent-angle-invalid-source" => "tangentAngleのpathまたはpointが非有限、退化、または有効な図形ではありません。入力図形を確認してください。",
        "evaluation-tangent-angle-off-source" => "tangentAngleのpointは評価済みのpath上にありません。延長上の点ではなく、path上の点を指定してください。",
        "evaluation-tangent-angle-ambiguous-station" => "tangentAngleのpointは複数の通過位置に一致します。path上で一度だけ通る点を指定してください。",
        "evaluation-tangent-angle-unsupported-segments" => "tangentAngleはこの区間構成または照会位置に対応していません。",
        "evaluation-tangent-angle-unsupported-membership" => "点の通過位置または進行方向の一致を正確に確認できませんでした。",
        "evaluation-tangent-angle-ambiguous-direction" => "この位置に入る方向と出る方向が異なるため、接線角度は一つに定まりません。",
        "evaluation-tangent-angle-unsupported-stationary" => "指定位置では第一微分がゼロ、または丸め誤差と区別できません。tangentAngleが対応する、方向が明確な位置を指定してください。",
        "evaluation-zero-length-line" => "lineDistanceでは長さ0のlineを利用できません。",
        "evaluation-geometry-endpoint-tangent-unavailable" => "lineAngleのendpoint tangentを有限な角度として評価できません。",
        "evaluation-sqrt-negative-input" => "sqrtの引数は0以上である必要があります。",
        "evaluation-round-to-non-positive-step" => "roundToのstepは0より大きい必要があります。",
        "evaluation-is-close-negative-tolerance" => "isCloseのtoleranceは0以上である必要があります。",
        "evaluation-tan-odd-multiple-of-90" => "tanは90°+180°×nでは定義できません。別の角度を指定してください。",
        "evaluation-asin-out-of-range" => "asinの引数は-1以上1以下である必要があります。",
        "evaluation-acos-out-of-range" => "acosの引数は-1以上1以下である必要があります。",
        "evaluation-non-finite-result" => "計算結果が数値として不正です。",
        "evaluation-static-type-null" => "型を確定できませんでした。",
        "evaluation-numeric-adapter-failure" => "数値の評価に失敗しました。",
        "evaluation-geometry-property-unavailable" => "要素プロパティはこの位置では評価できません。参照先が前方にあり、有効で、正常に評価済みか確認してください。",
        _ => "実行時エラーが発生しました。",
    }
    .to_owned()
}

fn evaluation_error(
    element: &Value,
    entry: &ValidatedNumericBinding,
    evaluation: ScalarEvaluation,
    state: &EvaluationState,
) -> DependencyError {
    let (issue_code, binding_id, context) = match evaluation {
        ScalarEvaluation::Error {
            issue_code,
            binding_id,
            context,
            ..
        } => (issue_code, binding_id, context),
        ScalarEvaluation::Ok {
            value: ScalarValue::Number(value),
            ..
        } if !value.is_finite() => ("evaluation-non-finite-result".to_owned(), None, None),
        ScalarEvaluation::Ok { .. } => (
            "evaluation-runtime-value-type-mismatch".to_owned(),
            None,
            None,
        ),
    };
    let context_target = match (binding_id.is_none(), context.as_ref()) {
        (
            true,
            Some(ScalarEvaluationErrorContext::GeometryBuiltinTarget {
                target_element_id, ..
            }),
        ) => Some(target_element_id.as_str()),
        _ => None,
    };
    let missing_dependency_id = binding_id
        .as_deref()
        .or(context_target)
        .unwrap_or(&entry.expression)
        .to_owned();
    let missing_dependency_name = context_target.and_then(|target_id| {
        state
            .elements_by_id
            .get(target_id)
            .and_then(|index| state.elements.get(*index))
            .map(element_display_name)
            .map(Into::into)
    });
    let name = element_display_name(element);
    DependencyError {
        generated_template_element_id: None,
        code: None,
        element_id: element_id(element).unwrap_or_default(),
        element_name: name.clone(),
        missing_dependency_id,
        missing_dependency_name,
        message: format!(
            "{name} の数値式を評価できません。{}",
            scalar_issue_message(&issue_code, context.as_ref(), state)
        ),
    }
}

fn numeric_literal_for_expression(value: f64) -> Option<String> {
    if !value.is_finite() {
        return None;
    }
    if value == 0.0 && value.is_sign_negative() {
        return Some("-0".to_owned());
    }
    let source = value.to_string();
    let Some(exponent_at) = source.find(['e', 'E']) else {
        return Some(source);
    };
    let (mantissa, exponent) = source.split_at(exponent_at);
    let exponent = exponent[1..].parse::<isize>().ok()?;
    let (sign, mantissa) = mantissa
        .strip_prefix('-')
        .map_or(("", mantissa), |rest| ("-", rest));
    let (whole, fraction) = mantissa.split_once('.').unwrap_or((mantissa, ""));
    let digits = format!("{whole}{fraction}");
    let decimal = whole.len() as isize + exponent;
    if decimal <= 0 {
        return Some(format!(
            "{sign}0.{}{}",
            "0".repeat((-decimal) as usize),
            digits
        ));
    }
    if decimal as usize >= digits.len() {
        return Some(format!(
            "{sign}{digits}{}",
            "0".repeat(decimal as usize - digits.len())
        ));
    }
    let decimal = decimal as usize;
    Some(format!(
        "{sign}{}.{}",
        &digits[..decimal],
        &digits[decimal..]
    ))
}

#[allow(clippy::result_large_err)]
pub(crate) fn apply_numeric_bindings(
    element: &Value,
    entries: Option<&Vec<ValidatedNumericBinding>>,
    resolver: &dyn ScalarDocumentBindingResolver,
    current_source_order: Option<usize>,
    state: &mut EvaluationState,
) -> Result<Value, Vec<DependencyError>> {
    apply_numeric_bindings_in_frame(
        element,
        entries,
        resolver,
        current_source_order,
        state,
        None,
    )
}

pub(crate) fn apply_numeric_bindings_in_frame(
    element: &Value,
    entries: Option<&Vec<ValidatedNumericBinding>>,
    resolver: &dyn ScalarDocumentBindingResolver,
    current_source_order: Option<usize>,
    state: &mut EvaluationState,
    geometry_element_ids: Option<&HashMap<String, String>>,
) -> Result<Value, Vec<DependencyError>> {
    apply_numeric_bindings_with_inspection::<false>(
        element,
        entries,
        resolver,
        NumericBindingPosition::ordinary(current_source_order),
        state,
        geometry_element_ids,
        None,
        None,
    )
}

pub(crate) fn apply_numeric_bindings_for_drawable_inspection(
    element: &Value,
    entries: Option<&Vec<ValidatedNumericBinding>>,
    resolver: &dyn ScalarDocumentBindingResolver,
    current_source_order: Option<usize>,
    state: &mut EvaluationState,
    selector: &DrawableNumericInspectionSelector,
    observed: &mut Option<(InspectionFrame, f64)>,
) -> Result<Value, Vec<DependencyError>> {
    apply_numeric_bindings_with_inspection::<false>(
        element,
        entries,
        resolver,
        NumericBindingPosition::ordinary(current_source_order),
        state,
        None,
        Some((NumericInspectionOwner::Drawable(selector), observed)),
        None,
    )
}

pub(crate) fn apply_numeric_bindings_for_transformation_inspection(
    element: &Value,
    entries: &Vec<ValidatedNumericBinding>,
    resolver: &dyn ScalarDocumentBindingResolver,
    current_source_order: Option<usize>,
    state: &mut EvaluationState,
    selector: &TransformationNumericInspectionSelector,
    observed: &mut Option<(InspectionFrame, f64)>,
) -> Result<Value, Vec<DependencyError>> {
    let mut matching = entries.iter().filter(|entry| {
        entry.element_id == selector.recipe_id && entry.parameter_key == selector.parameter_key
    });
    let inspect = entries.len() <= 6
        && matching
            .next()
            .is_some_and(|entry| entry.typed_expression.is_some())
        && matching.next().is_none();
    apply_numeric_bindings_with_inspection::<false>(
        element,
        Some(entries),
        resolver,
        NumericBindingPosition::ordinary(current_source_order),
        state,
        None,
        inspect.then_some((NumericInspectionOwner::Transformation(selector), observed)),
        None,
    )
}

/// Module recipes carry a fractional canonical execution position. Keep it
/// intact when evaluating their binding-free typed measurement.
pub(crate) fn apply_numeric_bindings_at_recipe_position(
    element: &Value,
    entries: &Vec<ValidatedNumericBinding>,
    resolver: &dyn ScalarDocumentBindingResolver,
    current_source_order: Option<usize>,
    direct_measurement_position: Option<f64>,
    state: &mut EvaluationState,
) -> Result<Value, Vec<DependencyError>> {
    apply_numeric_bindings_with_inspection::<false>(
        element,
        Some(entries),
        resolver,
        NumericBindingPosition {
            direct_measurement: direct_measurement_position,
            ..NumericBindingPosition::ordinary(current_source_order)
        },
        state,
        None,
        None,
        None,
    )
}

/// Identity is supplied by the caller for one already selected frame/slot.
/// The authored sidecar owner and actual runtime element can differ in a loop.
#[derive(Clone)]
pub(crate) struct LegacyNumericBindingSelection<'a> {
    pub(crate) element_id: &'a str,
    pub(crate) binding_owner_id: &'a str,
    pub(crate) parameter_key: &'a str,
    pub(crate) normalized_expression: &'a str,
    pub(crate) normalized_range_utf16: Range<usize>,
    pub(crate) kind: LegacyNumericBindingSelectionKind<'a>,
}

#[derive(Clone, Copy)]
pub(crate) enum LegacyNumericBindingSelectionKind<'a> {
    // The current wire selector admits only operators. Whole-node selection
    // is exercised by the materialization tests but is not exposed yet.
    #[allow(dead_code)]
    Consumed,
    Operator,
    RawReference {
        binding_id: &'a str,
    },
}

pub(crate) fn legacy_projection_without_bindings<'a>(
    element: &Value,
    selection: LegacyNumericBindingSelection<'a>,
) -> Option<LegacyNumericBindingProjection<'a>> {
    LegacySpliceProjection::new(element, selection)?.finish(element)
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn apply_numeric_bindings_for_legacy_observation<'a>(
    element: &Value,
    entries: Option<&Vec<ValidatedNumericBinding>>,
    resolver: &dyn ScalarDocumentBindingResolver,
    current_source_order: Option<usize>,
    state: &mut EvaluationState,
    geometry_element_ids: Option<&HashMap<String, String>>,
    selection: LegacyNumericBindingSelection<'a>,
) -> Result<(Value, Option<LegacyNumericBindingProjection<'a>>), Vec<DependencyError>> {
    let mut projection = LegacySpliceProjection::new(element, selection);
    let materialized = apply_numeric_bindings_with_inspection::<true>(
        element,
        entries,
        resolver,
        NumericBindingPosition::ordinary(current_source_order),
        state,
        geometry_element_ids,
        None,
        projection.as_mut(),
    )?;
    let selected = projection.and_then(|projection| projection.finish(&materialized));
    Ok((materialized, selected))
}

/// Bounded witness returned only with successful materialization of this slot.
/// Byte coordinates accepted here must be from the corresponding parser call.
pub(crate) struct LegacyNumericBindingProjection<'a> {
    normalized_expression: &'a str,
    actual_range: Range<usize>,
    actual_len: usize,
    kind: LegacyNumericBindingSelectionKind<'a>,
    raw_reference: Option<(Range<usize>, f64)>,
    splices: Vec<LegacySpliceBoundary>,
}

struct LegacySpliceBoundary {
    original: Range<usize>,
    replacement_len: usize,
}

impl LegacyNumericBindingProjection<'_> {
    pub(crate) fn parser_selection(&self) -> LegacyNumericSelection {
        match self.kind {
            LegacyNumericBindingSelectionKind::Consumed
            | LegacyNumericBindingSelectionKind::RawReference { .. } => {
                LegacyNumericSelection::Consumed(self.actual_range.clone())
            }
            LegacyNumericBindingSelectionKind::Operator => {
                LegacyNumericSelection::Operator(self.actual_range.clone())
            }
        }
    }

    pub(super) fn project_observation(
        &self,
        observation: LegacyNumericObservation,
    ) -> Option<(Range<usize>, f64)> {
        let projected = self.project_consumed_to_normalized(observation.consumed)?;
        if let Some((raw_span, raw)) = &self.raw_reference {
            // Parsed full replacement must attest the existing BindingId
            // lookup, not an outer unary operator or an inner magnitude.
            return (projected == *raw_span && raw.to_bits() == observation.value.to_bits())
                .then_some((projected, *raw));
        }
        Some((projected, observation.value))
    }

    pub(crate) fn project_consumed_to_normalized(
        &self,
        mut consumed: Range<usize>,
    ) -> Option<Range<usize>> {
        if consumed.start >= consumed.end || consumed.end > self.actual_len {
            return None;
        }
        match self.kind {
            LegacyNumericBindingSelectionKind::Consumed
            | LegacyNumericBindingSelectionKind::RawReference { .. }
                if consumed != self.actual_range =>
            {
                return None;
            }
            LegacyNumericBindingSelectionKind::Operator
                if consumed.start > self.actual_range.start
                    || consumed.end < self.actual_range.end =>
            {
                return None;
            }
            _ => {}
        }
        // Invert the actual splice order. Each inverse restores the coordinate
        // system in which the previous splice's recorded boundaries were used.
        for splice in self.splices.iter().rev() {
            let inserted_end = splice.original.start.checked_add(splice.replacement_len)?;
            let reverse = |boundary: usize| {
                if boundary <= splice.original.start {
                    Some(boundary)
                } else if boundary < inserted_end {
                    // A cut inside a rewritten number has no authored boundary.
                    None
                } else {
                    splice.original.end.checked_add(boundary - inserted_end)
                }
            };
            consumed = reverse(consumed.start)?..reverse(consumed.end)?;
        }
        // Both endpoints must be UTF-8 boundaries in the verified normalized
        // expression, not just character indices or JS UTF-16 offsets.
        let left = self
            .normalized_expression
            .get(..consumed.start)?
            .encode_utf16()
            .count();
        let count = self
            .normalized_expression
            .get(consumed)?
            .encode_utf16()
            .count();
        Some(left..left + count)
    }
}

struct LegacySpliceProjection<'a> {
    selection: LegacyNumericBindingSelection<'a>,
    range: Range<usize>,
    previous_start: usize,
    current_len: usize,
    matched_entry: bool,
    invalid: bool,
    raw_value: Option<f64>,
    splices: Vec<LegacySpliceBoundary>,
}

impl<'a> LegacySpliceProjection<'a> {
    fn new(element: &Value, selection: LegacyNumericBindingSelection<'a>) -> Option<Self> {
        let source = numeric_expression(element, selection.parameter_key)?;
        if element.get("id").and_then(Value::as_str) != Some(selection.element_id)
            || source != selection.normalized_expression
            || source.len() > 1_048_576
        {
            return None;
        }
        let start = utf16_byte_offset(source, selection.normalized_range_utf16.start)?;
        let end = utf16_byte_offset(source, selection.normalized_range_utf16.end)?;
        (start < end).then_some(Self {
            selection,
            range: start..end,
            previous_start: source.len(),
            current_len: source.len(),
            matched_entry: false,
            invalid: false,
            raw_value: None,
            splices: Vec::new(),
        })
    }

    fn enter(&mut self, entry: &ValidatedNumericBinding) -> bool {
        if self.invalid || entry.parameter_key != self.selection.parameter_key {
            return false;
        }
        if self.matched_entry
            || entry.element_id != self.selection.binding_owner_id
            || entry.expression != self.selection.normalized_expression
            || entry.typed_expression.is_some()
            || entry.references.len() > 20_000
            || matches!(self.selection.kind, LegacyNumericBindingSelectionKind::RawReference { binding_id }
                if !entry.matches_canonical_legacy_reference(binding_id, &self.selection.normalized_range_utf16))
        {
            self.invalid = true;
            return false;
        }
        self.matched_entry = true;
        true
    }

    fn splice(
        &mut self,
        start: usize,
        end: usize,
        literal_len: usize,
        applied_reference: Option<(&ValidatedNumericBindingReference, f64)>,
    ) {
        if self.invalid {
            return;
        }
        if start >= end || end > self.previous_start || end > self.current_len {
            self.invalid = true;
            return;
        }
        self.previous_start = start;

        let rebase = |value: usize| (value - (end - start)).checked_add(literal_len);
        let Some(len) = rebase(self.current_len) else {
            self.invalid = true;
            return;
        };
        self.current_len = len;

        let replace = if self.range.end <= start {
            // Splice is after the selection.
            Some(self.range.clone())
        } else if end <= self.range.start {
            // Earlier descending splice shifts the selected full operand.
            rebase(self.range.start)
                .zip(rebase(self.range.end))
                .map(|(start, end)| start..end)
        } else if let LegacyNumericBindingSelectionKind::RawReference { binding_id } =
            self.selection.kind
        {
            // Full raw-reference substitution alone may replace the exact
            // selected range. Capture the existing resolved value here.
            match applied_reference {
                Some((reference, value))
                    if self.range == (start..end)
                        && reference
                            .matches(binding_id, &self.selection.normalized_range_utf16)
                        && self.raw_value.is_none()
                        && value.is_finite() =>
                {
                    self.raw_value = Some(value);
                    start.checked_add(literal_len).map(|end| start..end)
                }
                _ => None,
            }
        } else if matches!(
            self.selection.kind,
            LegacyNumericBindingSelectionKind::Consumed
        ) && self.range.start <= start
            && end <= self.range.end
            && (self.range.start != start || self.range.end != end)
        {
            // A full reference strictly inside the reduction may change its length.
            // An exact reference selection is not a parser operand: in particular,
            // a substituted negative literal has no authored unary operator.
            rebase(self.range.end).map(|end| self.range.start..end)
        } else {
            None
        };
        if let Some(range) = replace {
            self.range = range;
            self.splices.push(LegacySpliceBoundary {
                original: start..end,
                replacement_len: literal_len,
            });
        } else {
            self.invalid = true;
        }
    }

    fn finish(self, element: &Value) -> Option<LegacyNumericBindingProjection<'a>> {
        let materialized = numeric_expression(element, self.selection.parameter_key)?;
        if self.invalid
            || materialized.len() != self.current_len
            || materialized.len() > 1_048_576
            || (!self.matched_entry && materialized != self.selection.normalized_expression)
            || materialized.get(self.range.clone()).is_none()
        {
            return None;
        }
        let raw_reference = if matches!(
            self.selection.kind,
            LegacyNumericBindingSelectionKind::RawReference { .. }
        ) {
            Some((self.selection.normalized_range_utf16, self.raw_value?))
        } else {
            None
        };
        Some(LegacyNumericBindingProjection {
            normalized_expression: self.selection.normalized_expression,
            actual_range: self.range,
            actual_len: self.current_len,
            kind: self.selection.kind,
            raw_reference,
            splices: self.splices,
        })
    }
}

enum NumericInspectionOwner<'a> {
    Drawable(&'a DrawableNumericInspectionSelector),
    Transformation(&'a TransformationNumericInspectionSelector),
}

struct NumericBindingPosition {
    ordinary: Option<f64>,
    direct_measurement: Option<f64>,
}

impl NumericBindingPosition {
    fn ordinary(source_order: Option<usize>) -> Self {
        Self {
            ordinary: source_order.map(|order| order as f64),
            direct_measurement: None,
        }
    }

    fn for_entry(&self, entry: &ValidatedNumericBinding) -> Option<f64> {
        self.direct_measurement
            .filter(|_| entry.is_binding_free_direct_path_distance())
            .or(self.ordinary)
    }
}

#[allow(clippy::too_many_arguments)]
fn apply_numeric_bindings_with_inspection<const OBSERVE_LEGACY: bool>(
    element: &Value,
    entries: Option<&Vec<ValidatedNumericBinding>>,
    resolver: &dyn ScalarDocumentBindingResolver,
    position: NumericBindingPosition,
    state: &mut EvaluationState,
    geometry_element_ids: Option<&HashMap<String, String>>,
    mut inspection: Option<(
        NumericInspectionOwner<'_>,
        &mut Option<(InspectionFrame, f64)>,
    )>,
    mut legacy_projection: Option<&mut LegacySpliceProjection<'_>>,
) -> Result<Value, Vec<DependencyError>> {
    let Some(entries) = entries else {
        return Ok(element.clone());
    };
    let mut materialized = element.clone();
    let mut errors = Vec::new();
    for entry in entries {
        let trace_splice = OBSERVE_LEGACY
            && legacy_projection
                .as_deref_mut()
                .is_some_and(|projection| projection.enter(entry));
        // Generated numeric spelling may contain remapped geometry ids. The
        // validated source template owns the typed sidecar's integrity check.
        let canonical_source = if entry.typed_expression.is_some() && geometry_element_ids.is_some()
        {
            state
                .elements_by_id
                .get(&entry.element_id)
                .and_then(|index| state.elements.get(*index))
        } else {
            Some(&materialized)
        };
        let Some(current) =
            canonical_source.and_then(|source| numeric_expression(source, &entry.parameter_key))
        else {
            errors.push(mapping_error(&materialized, &entry.parameter_key));
            return Err(errors);
        };
        if current != entry.expression {
            errors.push(mapping_error(&materialized, &entry.parameter_key));
            return Err(errors);
        }
        if let Some(expression) = entry.typed_expression.as_ref() {
            let mut frame = inspection.as_ref().and_then(|(owner, _)| match owner {
                NumericInspectionOwner::Drawable(selector)
                    if selector.element_id == entry.element_id
                        && selector.parameter_key() == entry.parameter_key
                        && selector.terminal_kind(&materialized).is_some() =>
                {
                    InspectionFrame::for_drawable_numeric(selector, expression, state)
                }
                NumericInspectionOwner::Transformation(selector)
                    if selector.recipe_id == entry.element_id
                        && selector.parameter_key == entry.parameter_key =>
                {
                    InspectionFrame::for_transformation_numeric(selector, expression)
                }
                _ => None,
            });
            let mut generated_scope = element_id(&materialized).and_then(|runtime_id| {
                state
                    .generated_occurrence_input_inspection
                    .as_ref()
                    .and_then(|request| request.numeric_scope(entry, expression, &runtime_id))
            });
            let evaluation = evaluate_document_typed_expression_with_optional_observer(
                expression,
                resolver,
                state,
                position.for_entry(entry),
                geometry_element_ids,
                frame.as_mut(),
            );
            let value = match evaluation {
                ScalarEvaluation::Ok {
                    r#type: ScalarType::Number,
                    value: ScalarValue::Number(value),
                } if value.is_finite() => Some(value),
                evaluation => {
                    errors.push(evaluation_error(&materialized, entry, evaluation, state));
                    None
                }
            };
            let Some(value) = value else { continue };
            let Some(target) = numeric_expression_mut(&mut materialized, &entry.parameter_key)
            else {
                errors.push(mapping_error(&materialized, &entry.parameter_key));
                return Err(errors);
            };
            *target = Value::from(value);
            if let Some(scope) = generated_scope.as_mut() {
                scope.commit();
            }
            if let (Some(frame), Some((_, observed))) = (frame, inspection.as_mut()) {
                if target
                    .as_f64()
                    .is_some_and(|actual| actual.to_bits() == value.to_bits())
                {
                    **observed = Some((frame, value));
                }
            }
            continue;
        }
        let mut expression = current.to_owned();
        let mut entry_failed = false;
        for reference in entry.references.iter().rev() {
            state.actual_reads.read("binding", &reference.binding_id);
            let evaluation = resolver.resolve_binding(&reference.binding_id, state);
            let value = match evaluation {
                ScalarEvaluation::Ok {
                    r#type: ScalarType::Number,
                    value: ScalarValue::Number(value),
                } if value.is_finite() => Some(value),
                evaluation => {
                    errors.push(evaluation_error(&materialized, entry, evaluation, state));
                    entry_failed = true;
                    None
                }
            };
            let Some(value) = value else { break };
            let Some(start) = utf16_byte_offset(&expression, reference.expression_start) else {
                errors.push(mapping_error(&materialized, &entry.parameter_key));
                return Err(errors);
            };
            let Some(end) = utf16_byte_offset(&expression, reference.expression_end) else {
                errors.push(mapping_error(&materialized, &entry.parameter_key));
                return Err(errors);
            };
            if expression.get(start..end) != Some(reference.name.as_str()) {
                errors.push(mapping_error(&materialized, &entry.parameter_key));
                return Err(errors);
            }
            let Some(literal) = numeric_literal_for_expression(value) else {
                errors.push(evaluation_error(
                    &materialized,
                    entry,
                    ScalarEvaluation::Error {
                        r#type: ScalarType::Number,
                        issue_code: "evaluation-non-finite-result".to_owned(),
                        binding_id: None,
                        context: None,
                    },
                    state,
                ));
                entry_failed = true;
                break;
            };
            expression.replace_range(start..end, &literal);
            if trace_splice {
                if let Some(projection) = legacy_projection.as_deref_mut() {
                    projection.splice(start, end, literal.len(), Some((reference, value)));
                }
            }
        }
        if entry_failed {
            continue;
        }
        let Some(target) = numeric_expression_mut(&mut materialized, &entry.parameter_key) else {
            errors.push(mapping_error(&materialized, &entry.parameter_key));
            return Err(errors);
        };
        *target = Value::Object(Map::from_iter([
            ("kind".to_owned(), Value::String("expression".to_owned())),
            ("expression".to_owned(), Value::String(expression)),
        ]));
    }
    if errors.is_empty() {
        Ok(materialized)
    } else {
        Err(errors)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn point_with_expression(expression: &str) -> Value {
        json!({
            "id": "p",
            "name": "P",
            "type": "freePoint",
            "activity": "visible",
            "x": {"kind": "expression", "expression": expression},
            "y": 0
        })
    }

    fn number_literal(value: f64) -> Value {
        json!({
            "kind": "numberLiteral",
            "span": {"start": 0, "end": 1},
            "value": value,
            "type": {"kind": "number"}
        })
    }

    fn reference_expression() -> Value {
        json!({
            "kind": "reference",
            "span": {"start": 0, "end": 6},
            "nameSpan": {"start": 1, "end": 6},
            "name": "value",
            "bindingId": "binding:value",
            "type": {"kind": "number"}
        })
    }

    fn typed_reference(name: &str, binding_id: &str, scalar_type: Value) -> Value {
        json!({
            "kind": "reference",
            "span": {"start": 0, "end": 10},
            "nameSpan": {"start": 1, "end": 6},
            "name": name,
            "bindingId": binding_id,
            "type": scalar_type
        })
    }

    fn number_type() -> Value {
        json!({"kind": "number"})
    }

    fn optional_number_type() -> Value {
        json!({"kind": "optional", "valueType": number_type()})
    }

    fn typed_value_match(binder_id: &str, binder_name: &str, some_expression: Value) -> Value {
        json!({
            "kind": "valueMatch",
            "span": {"start": 0, "end": 60},
            "scrutinee": typed_reference("maybe", "binding:maybe", optional_number_type()),
            "arms": [
                {
                    "label": "none",
                    "labelSpan": {"start": 20, "end": 24},
                    "expression": number_literal(0.0)
                },
                {
                    "label": "some",
                    "labelSpan": {"start": 30, "end": 34},
                    "binder": binder_name,
                    "binderSpan": {"start": 35, "end": 35 + binder_name.len()},
                    "binderId": binder_id,
                    "binderType": number_type(),
                    "expression": some_expression
                }
            ],
            "type": number_type()
        })
    }

    fn numeric_match_entry(typed_expression: Value) -> Value {
        numeric_entry(
            "match maybe { none => 0 some value => value }",
            Some(typed_expression),
            json!([{
                "bindingId": "binding:maybe",
                "name": "maybe",
                "expressionStart": 6,
                "expressionEnd": 11
            }]),
        )
    }

    fn iteration_reference_expression() -> Value {
        json!({
            "kind": "reference",
            "span": {"start": 0, "end": 2},
            "nameSpan": {"start": 1, "end": 2},
            "name": "x",
            "bindingId": "binding:iteration:loop",
            "type": {"kind": "number"}
        })
    }

    fn numeric_entry(
        expression: &str,
        typed_expression: Option<Value>,
        references: Value,
    ) -> Value {
        let mut entry = json!({
            "elementId": "p",
            "parameterKey": "x",
            "expression": expression,
            "references": references
        });
        if let Some(typed_expression) = typed_expression {
            entry["typedExpression"] = typed_expression;
        }
        entry
    }

    fn line_distance_expression() -> Value {
        json!({
            "kind": "call",
            "span": {"start": 0, "end": 29},
            "nameSpan": {"start": 0, "end": 12},
            "name": "lineDistance",
            "target": {"kind": "builtin", "name": "lineDistance"},
            "args": [
                {
                    "kind": "geometryReference",
                    "expectedGeometryType": "point",
                    "target": {
                        "statementId": "p",
                        "statementIndex": 1,
                        "geometryType": "point"
                    }
                },
                {
                    "kind": "geometryReference",
                    "expectedGeometryType": "line",
                    "target": {
                        "statementId": "baseline",
                        "statementIndex": 0,
                        "geometryType": "line"
                    }
                }
            ],
            "type": {"kind": "number"}
        })
    }

    fn geometry_state(element: Value) -> EvaluationState {
        EvaluationState {
            generated_read_availability: Default::default(),
            actual_reads: Default::default(),
            local_loop_inspection: None,
            effective_style: Default::default(),
            completed_transformation_recipe_indices: std::collections::HashSet::new(),
            completed_transformation_targets: HashMap::new(),
            transformation_dependency_plans: None,
            geometry_input_targets: HashMap::new(),
            geometry_collection_nodes: HashMap::new(),
            geometry_frame_map_sources: None,
            optional_geometry_iteration_sources: Default::default(),
            explicit_none_geometry_binders: std::collections::HashSet::new(),
            geometry_match_scalar_bindings: Default::default(),
            geometry_value_binders: HashMap::new(),
            loop_member_frames: Default::default(),
            generated_input_values: Default::default(),
            for_group_generated_rows: Vec::new(),
            for_group_expected_occurrence_count_by_template_id: HashMap::new(),
            scoped_generated_expected_counts: Default::default(),
            schedule_journal: None,
            elements: vec![
                json!({
                    "id": "baseline",
                    "name": "Baseline",
                    "type": "line",
                    "activity": "visible"
                }),
                element,
            ],
            elements_by_id: HashMap::from([(String::from("baseline"), 0), (String::from("p"), 1)]),
            drawing_modifiers: serde_json::json!([]),
            group_states: HashMap::new(),
            computed_geometry: HashMap::from([
                (
                    String::from("baseline"),
                    json!({
                        "kind": "line",
                        "start": {"kind": "point", "elementId": "baseline", "name": "Baseline", "x": 0, "y": 0},
                        "end": {"kind": "point", "elementId": "baseline", "name": "Baseline", "x": 1, "y": 0}
                    }),
                ),
                (
                    String::from("p"),
                    json!({
                        "kind": "point",
                        "elementId": "p",
                        "name": "P",
                        "x": 3,
                        "y": 4
                    }),
                ),
            ]),
            mirror_copy_previews: HashMap::new(),
            mirror_copy_preview_order: Vec::new(),
            base_transformation_geometry: HashMap::new(),
            transformation_stage_geometry: HashMap::new(),
            computed_geometry_values: HashMap::new(),
            explicit_none_geometry_values: Default::default(),
            lazy_geometry_value_programs: HashMap::new(),
            computed_geometry_order: vec![String::from("baseline"), String::from("p")],
            pre_mutation_geometry: HashMap::new(),
            consumed_geometry_inputs: HashMap::new(),
            generated_occurrence_input_inspection: None,
            geometry_mutation_executions: Vec::new(),
            condition_evaluation_traces: Default::default(),
            instance_base_geometry: HashMap::new(),
            errors: Vec::new(),
            geometry_value_errors: Vec::new(),
            retired_geometry_value_errors: Vec::new(),
            inactive_geometry_value_instance_paths: Vec::new(),
            warnings: Vec::new(),
        }
    }

    fn state(element: Value) -> EvaluationState {
        EvaluationState {
            generated_read_availability: Default::default(),
            actual_reads: Default::default(),
            local_loop_inspection: None,
            effective_style: Default::default(),
            completed_transformation_recipe_indices: std::collections::HashSet::new(),
            completed_transformation_targets: HashMap::new(),
            transformation_dependency_plans: None,
            geometry_input_targets: HashMap::new(),
            geometry_collection_nodes: HashMap::new(),
            geometry_frame_map_sources: None,
            optional_geometry_iteration_sources: Default::default(),
            explicit_none_geometry_binders: std::collections::HashSet::new(),
            geometry_match_scalar_bindings: Default::default(),
            geometry_value_binders: HashMap::new(),
            loop_member_frames: Default::default(),
            generated_input_values: Default::default(),
            for_group_generated_rows: Vec::new(),
            for_group_expected_occurrence_count_by_template_id: HashMap::new(),
            scoped_generated_expected_counts: Default::default(),
            schedule_journal: None,
            elements: vec![element],
            elements_by_id: HashMap::from([(String::from("p"), 0)]),
            drawing_modifiers: serde_json::json!([]),
            group_states: HashMap::new(),
            computed_geometry: HashMap::new(),
            mirror_copy_previews: HashMap::new(),
            mirror_copy_preview_order: Vec::new(),
            base_transformation_geometry: HashMap::new(),
            transformation_stage_geometry: HashMap::new(),
            computed_geometry_values: HashMap::new(),
            explicit_none_geometry_values: Default::default(),
            lazy_geometry_value_programs: HashMap::new(),
            computed_geometry_order: Vec::new(),
            pre_mutation_geometry: HashMap::new(),
            consumed_geometry_inputs: HashMap::new(),
            generated_occurrence_input_inspection: None,
            geometry_mutation_executions: Vec::new(),
            condition_evaluation_traces: Default::default(),
            instance_base_geometry: HashMap::new(),
            errors: Vec::new(),
            geometry_value_errors: Vec::new(),
            retired_geometry_value_errors: Vec::new(),
            inactive_geometry_value_instance_paths: Vec::new(),
            warnings: Vec::new(),
        }
    }

    struct StubResolver(ScalarEvaluation);

    impl ScalarDocumentBindingResolver for StubResolver {
        fn resolve_binding(&self, _binding_id: &str, _state: &EvaluationState) -> ScalarEvaluation {
            self.0.clone()
        }
    }

    #[test]
    fn legacy_projection_follows_the_same_validated_generated_splices_once() {
        use LegacyNumericBindingSelectionKind::{Consumed, Operator};
        let source = "distance(点😀, B)\r\n + offset + i";
        let occurrence = |needle: &str| {
            let start = source.rfind(needle).unwrap();
            let left = source[..start].encode_utf16().count();
            left..left + needle.encode_utf16().count()
        };
        let offsets = occurrence("offset");
        let iteration = occurrence("i");
        let element = point_with_expression(source);
        let entries = validate_numeric_bindings_payload(
            &json!([numeric_entry(
                source,
                None,
                json!([
                    {"bindingId":"offset", "name":"offset",
                     "expressionStart":offsets.start, "expressionEnd":offsets.end},
                    {"bindingId":"i", "name":"i",
                     "expressionStart":iteration.start, "expressionEnd":iteration.end}
                ])
            )]),
            &HashMap::from([("p", &element)]),
            &HashSet::from(["offset", "i"]),
        )
        .unwrap();

        struct CountingResolver {
            calls: std::cell::RefCell<Vec<String>>,
            fail_offset: bool,
        }

        impl ScalarDocumentBindingResolver for CountingResolver {
            fn resolve_binding(&self, id: &str, _: &EvaluationState) -> ScalarEvaluation {
                self.calls.borrow_mut().push(id.to_owned());
                ScalarEvaluation::Ok {
                    r#type: ScalarType::Number,
                    value: ScalarValue::Number(match id {
                        "i" => 3.0,
                        "offset" if self.fail_offset => f64::NAN,
                        "offset" => -12.0,
                        _ => panic!("unexpected binding: {id}"),
                    }),
                }
            }
        }

        let mut generated = element.clone();
        generated["id"] = json!("p@loop:1");
        let resolver = CountingResolver {
            calls: Default::default(),
            fail_offset: false,
        };
        let select = |range, kind| LegacyNumericBindingSelection {
            element_id: "p@loop:1",
            binding_owner_id: "p",
            parameter_key: "x",
            normalized_expression: source,
            normalized_range_utf16: range,
            kind,
        };
        let eval = |selection, resolver: &CountingResolver| {
            apply_numeric_bindings_for_legacy_observation(
                &generated,
                Some(&entries),
                resolver,
                None,
                &mut state(element.clone()),
                None,
                selection,
            )
        };
        let output = "distance(点😀, B)\r\n + -12 + 3";
        let first = output.rfind(" + 3").unwrap();
        let (value, selection) = eval(select(0..offsets.end, Consumed), &resolver).unwrap();
        assert_eq!(numeric_expression(&value, "x"), Some(output));
        let selection = selection.unwrap();
        assert!(
            matches!(selection.parser_selection(), LegacyNumericSelection::Consumed(range) if range == (0..first))
        );
        assert_eq!(
            selection.project_consumed_to_normalized(0..first),
            Some(0..offsets.end)
        );
        assert!(selection
            .project_consumed_to_normalized(0..output.len())
            .is_none());
        assert_eq!(*resolver.calls.borrow(), ["i", "offset"]);
        let (_, selection) = eval(select(occurrence("+"), Operator), &resolver).unwrap();
        let selection = selection.unwrap();
        assert!(
            matches!(selection.parser_selection(), LegacyNumericSelection::Operator(range) if range == (first + 1..first + 2))
        );
        assert_eq!(
            selection.project_consumed_to_normalized(0..output.len()),
            Some(0..iteration.end)
        );
        let inside_replacement = output.find("-12").unwrap() + 1;
        assert!(selection
            .project_consumed_to_normalized(inside_replacement..output.len())
            .is_none());
        let middle_of_emoji = output.find('😀').unwrap() + 1;
        assert!(selection
            .project_consumed_to_normalized(middle_of_emoji..output.len())
            .is_none());

        let first_plus = source.find('+').unwrap();
        let first_plus = source[..first_plus].encode_utf16().count();
        let (_, first_op) = eval(select(first_plus..first_plus + 1, Operator), &resolver).unwrap();
        let first_op = first_op.unwrap();
        assert_eq!(
            first_op.project_consumed_to_normalized(0..first),
            Some(0..offsets.end)
        );
        assert!(first_op
            .project_consumed_to_normalized(0..inside_replacement)
            .is_none());
        for (range, kind) in [
            (offsets.clone(), Consumed),
            (offsets.start + 1..iteration.end, Consumed),
            (offsets.clone(), Operator),
            (11..12, Consumed), // Inside the emoji's UTF-16 surrogate pair.
        ] {
            assert!(eval(select(range, kind), &resolver).unwrap().1.is_none());
        }
        // Use the actual point coordinate parser to obtain both ranges,
        // rather than deriving the displayed reduction from an operator token.
        use super::super::point_anchor::computed_point;
        use super::super::point_evaluators::{
            evaluate_free_point_with_legacy_observation, FreePointAxis,
        };
        let variables = (HashMap::new(), HashMap::new());
        for (projection, expected, normalized_end) in [
            (first_op, -7.0, offsets.end),
            (selection, -4.0, iteration.end),
        ] {
            let mut eval_state = state(generated.clone());
            for (id, x, y) in [("点😀", 0.0, 0.0), ("B", 3.0, 4.0)] {
                eval_state
                    .computed_geometry
                    .insert(id.to_owned(), computed_point(id, id, x, y));
            }
            let actual = evaluate_free_point_with_legacy_observation(
                &value,
                &variables,
                &mut eval_state,
                FreePointAxis::X,
                projection.parser_selection(),
            )
            .unwrap();
            assert_eq!(actual.value, expected);
            assert_eq!(
                projection.project_consumed_to_normalized(actual.consumed),
                Some(0..normalized_end),
            );
        }

        let mut wrong_owner = select(occurrence("+"), Operator);
        wrong_owner.binding_owner_id = "not-p";
        assert!(eval(wrong_owner, &resolver).unwrap().1.is_none());
        let mut stale = select(occurrence("+"), Operator);
        stale.normalized_expression = "stale";
        assert!(eval(stale, &resolver).unwrap().1.is_none());
        let failing = CountingResolver {
            calls: Default::default(),
            fail_offset: true,
        };
        assert!(eval(select(occurrence("+"), Operator), &failing).is_err());
        assert_eq!(*failing.calls.borrow(), ["i", "offset"]);

        let ordinary = apply_numeric_bindings(
            &generated,
            Some(&entries),
            &resolver,
            None,
            &mut state(element),
        )
        .unwrap();
        assert_eq!(ordinary, value);
    }

    #[test]
    fn splice_projection_rejects_non_descending_or_ambiguous_traces() {
        let source = "a + b";
        let element = point_with_expression(source);
        let make = || {
            LegacySpliceProjection::new(
                &element,
                LegacyNumericBindingSelection {
                    element_id: "p",
                    binding_owner_id: "p",
                    parameter_key: "x",
                    normalized_expression: source,
                    normalized_range_utf16: 0..5,
                    kind: LegacyNumericBindingSelectionKind::Consumed,
                },
            )
            .unwrap()
        };
        for sequence in [[(0, 1), (4, 5)], [(4, 5), (4, 5)]] {
            let mut projection = make();
            for (start, end) in sequence {
                projection.splice(start, end, 1, None);
            }
            assert!(projection.finish(&element).is_none());
        }
    }

    #[test]
    fn only_the_direct_measurement_slot_receives_the_fractional_recipe_position() {
        let operand = |id: &str, kind: &str| {
            json!({
                "kind": "geometryReference",
                "expectedGeometryType": kind,
                "target": {
                    "statementId": id,
                    "statementIndex": 8,
                    "geometryType": kind,
                    "stagePath": ["$prefix:8"]
                }
            })
        };
        let measurement = json!({
            "kind": "call",
            "span": {"start": 0, "end": 33},
            "nameSpan": {"start": 0, "end": 8},
            "name": "authored",
            "target": {"kind": "builtin", "name": "pathDistance"},
            "args": [operand("guide", "path"), operand("p", "point"), operand("q", "point")],
            "type": number_type()
        });
        let binding =
            |parameter_key: &str, expression: &str, typed: &Value| ValidatedNumericBinding {
                element_id: "recipe".to_owned(),
                parameter_key: parameter_key.to_owned(),
                expression: expression.to_owned(),
                references: vec![],
                typed_expression: Some(validate_typed_expression_payload(typed).unwrap()),
            };
        let measurement_slot = binding(
            "endPoint.x",
            "authored(path: Guide, point1: P, point2: Q)",
            &measurement,
        );
        let scalar_slot = binding("endPoint.y", "7", &number_literal(7.0));
        let recipe_position = 11.75;
        for (ordinary, expected_sibling) in [(None, None), (Some(11), Some(11.0))] {
            let position = NumericBindingPosition {
                direct_measurement: Some(recipe_position),
                ..NumericBindingPosition::ordinary(ordinary)
            };
            assert_eq!(position.for_entry(&measurement_slot), Some(recipe_position));
            assert_eq!(position.for_entry(&scalar_slot), expected_sibling);
        }
    }

    #[test]
    fn accepts_typed_numeric_entries_with_empty_references() {
        let element = point_with_expression("7");
        let elements_by_id = HashMap::from([("p", &element)]);
        let decoded = validate_numeric_bindings_payload(
            &json!([numeric_entry("7", Some(number_literal(7.0)), json!([]))]),
            &elements_by_id,
            &HashSet::new(),
        );
        assert!(decoded.is_ok());
    }

    #[test]
    fn accepts_numeric_geometry_properties_resolved_to_geometry_value_occurrences() {
        let element = point_with_expression("@P.x");
        let elements_by_id = HashMap::from([("p", &element)]);
        let geometry_value_property = json!({
            "kind": "geometryProperty",
            "span": {"start": 0, "end": 4},
            "elementNameSpan": {"start": 1, "end": 2},
            "propertySpan": {"start": 3, "end": 4},
            "elementName": "P",
            "elementId": null,
            "geometryValueOccurrence": {
                "sourceStatementId": "statement:immutable-point",
                "instancePath": []
            },
            "property": "x",
            "targetSourceOrder": 0,
            "type": {"kind": "number"}
        });

        let decoded = validate_numeric_bindings_payload(
            &json!([numeric_entry(
                "@P.x",
                Some(geometry_value_property),
                json!([])
            )]),
            &elements_by_id,
            &HashSet::new(),
        );

        assert!(decoded.is_ok());
    }

    fn indexed_point_property(property: &str, index: Value) -> Value {
        json!({
            "kind": "geometryProperty",
            "span": {"start": 0, "end": 20},
            "elementNameSpan": {"start": 0, "end": 6},
            "propertySpan": {"start": 19, "end": 20},
            "elementName": "Points",
            "elementId": null,
            "property": property,
            "targetSourceOrder": 1,
            "type": number_type(),
            "geometryCollectionDeclaredMemberType": "point",
            "geometryCollectionPropertyArgument": {
                "kind": "geometryReference",
                "expectedGeometryType": "point",
                "target": {
                    "kind": "geometryCollectionIndex", "statementId": "points",
                    "statementIndex": 1, "geometryType": "point", "collectionValueId": "points",
                    "collectionLength": 2, "targetSourceOrder": 1, "index": index
                }
            }
        })
    }

    #[test]
    fn validates_indexed_point_properties_and_walks_nested_index_in_match_scope() {
        let literal = indexed_point_property("x", number_literal(1.0));
        let nested_index = |binding_id: &str| {
            json!({
                "kind": "binary", "span": {"start": 0, "end": 4}, "operator": "+",
                "left": typed_reference("value", binding_id, number_type()),
                "right": number_literal(1.0), "type": number_type()
            })
        };
        let element = point_with_expression("Points[i].x");
        let elements = HashMap::from([("p", &element)]);
        let ids = HashSet::from(["binding:i"]);
        let check = |expression| {
            validate_numeric_bindings_payload(
                &json!([numeric_entry("Points[i].x", Some(expression), json!([]))]),
                &elements,
                &ids,
            )
        };
        assert!(check(literal.clone()).is_ok());
        assert!(check(indexed_point_property("y", nested_index("binding:i"))).is_ok());
        assert!(matches!(
            check(indexed_point_property("x", nested_index("binding:missing"))),
            Err(error) if error.contains("does not exist in the scalar program")
        ));

        let binder = "optional-match-binder:local";
        let body = indexed_point_property("y", nested_index(binder));
        let matching = typed_value_match(binder, "value", body.clone());
        let element = point_with_expression("match maybe { none => 0 some value => value }");
        let elements = HashMap::from([("p", &element)]);
        let check = |expression| {
            validate_numeric_bindings_payload(
                &json!([numeric_match_entry(expression)]),
                &elements,
                &HashSet::from(["binding:maybe"]),
            )
        };
        assert!(check(matching.clone()).is_ok());
        let out_of_scope = json!({
            "kind": "binary", "span": {"start": 0, "end": 80}, "operator": "+",
            "left": matching, "right": body, "type": number_type()
        });
        assert!(matches!(
            check(out_of_scope),
            Err(error) if error.contains("does not exist in the scalar program")
        ));
    }

    #[test]
    fn rejects_wrong_or_mixed_indexed_point_property_shapes() {
        let element = point_with_expression("Points[1].x");
        let elements = HashMap::from([("p", &element)]);
        let canonical = indexed_point_property("x", number_literal(1.0));
        for (pointer, invalid) in [
            ("/property", json!("length")),
            ("/type/kind", json!("boolean")),
            ("/elementId", json!("p")),
            ("/geometryCollectionDeclaredMemberType", json!("path")),
            (
                "/geometryCollectionPropertyArgument/expectedGeometryType",
                json!("path"),
            ),
            (
                "/geometryCollectionPropertyArgument/target/geometryType",
                json!("path"),
            ),
        ] {
            let mut expression = canonical.clone();
            *expression.pointer_mut(pointer).unwrap() = invalid;
            assert!(
                validate_numeric_bindings_payload(
                    &json!([numeric_entry("Points[1].x", Some(expression), json!([]))]),
                    &elements,
                    &HashSet::new(),
                )
                .is_err(),
                "{pointer}"
            );
        }
        let mut with_point_key = canonical;
        with_point_key["geometryCollectionPointKey"] = json!("start");
        assert!(validate_numeric_bindings_payload(
            &json!([numeric_entry(
                "Points[1].x",
                Some(with_point_key),
                json!([])
            )]),
            &elements,
            &HashSet::new(),
        )
        .is_err());
    }

    #[test]
    fn accepts_typed_expression_references_to_their_value_match_arm_binder() {
        let element = point_with_expression("match maybe { none => 0 some value => value }");
        let elements_by_id = HashMap::from([("p", &element)]);
        let expression = typed_value_match(
            "optional-match-binder:local",
            "value",
            typed_reference("value", "optional-match-binder:local", number_type()),
        );

        let decoded = validate_numeric_bindings_payload(
            &json!([numeric_match_entry(expression)]),
            &elements_by_id,
            &HashSet::from(["binding:maybe"]),
        );

        assert!(decoded.is_ok());
    }

    #[test]
    fn rejects_typed_expression_references_to_a_value_match_binder_outside_its_arm() {
        let element = point_with_expression("match maybe { none => 0 some value => value }");
        let elements_by_id = HashMap::from([("p", &element)]);
        let local_match =
            typed_value_match("optional-match-binder:local", "value", number_literal(1.0));
        let expression = json!({
            "kind": "binary",
            "span": {"start": 0, "end": 80},
            "operator": "+",
            "left": local_match,
            "right": typed_reference(
                "value",
                "optional-match-binder:local",
                number_type()
            ),
            "type": number_type()
        });

        let result = validate_numeric_bindings_payload(
            &json!([numeric_match_entry(expression)]),
            &elements_by_id,
            &HashSet::from(["binding:maybe"]),
        );

        assert!(
            matches!(result, Err(error) if error.contains("does not exist in the scalar program"))
        );
    }

    #[test]
    fn rejects_typed_expression_references_to_undeclared_value_match_binder_ids() {
        let element = point_with_expression("match maybe { none => 0 some value => value }");
        let elements_by_id = HashMap::from([("p", &element)]);
        let expression = typed_value_match(
            "optional-match-binder:local",
            "value",
            typed_reference("value", "optional-match-binder:forged", number_type()),
        );

        let result = validate_numeric_bindings_payload(
            &json!([numeric_match_entry(expression)]),
            &elements_by_id,
            &HashSet::from(["binding:maybe"]),
        );

        assert!(
            matches!(result, Err(error) if error.contains("does not exist in the scalar program"))
        );
    }

    #[test]
    fn rejects_value_match_binder_ids_that_collide_with_scalar_program_ids() {
        let element = point_with_expression("match maybe { none => 0 some value => value }");
        let elements_by_id = HashMap::from([("p", &element)]);
        let expression = typed_value_match(
            "binding:maybe",
            "value",
            typed_reference("value", "binding:maybe", number_type()),
        );

        let result = validate_numeric_bindings_payload(
            &json!([numeric_match_entry(expression)]),
            &elements_by_id,
            &HashSet::from(["binding:maybe"]),
        );

        assert!(
            matches!(result, Err(error) if error.contains("binderId must be unique and local"))
        );
    }

    #[test]
    fn accepts_nested_value_match_binders_in_their_lexical_scopes() {
        let element = point_with_expression("match maybe { none => 0 some value => value }");
        let elements_by_id = HashMap::from([("p", &element)]);
        let inner_expression = typed_value_match(
            "optional-match-binder:inner",
            "inner",
            json!({
                "kind": "binary",
                "span": {"start": 0, "end": 20},
                "operator": "+",
                "left": typed_reference(
                    "outer",
                    "optional-match-binder:outer",
                    number_type()
                ),
                "right": typed_reference(
                    "inner",
                    "optional-match-binder:inner",
                    number_type()
                ),
                "type": number_type()
            }),
        );
        let expression =
            typed_value_match("optional-match-binder:outer", "outer", inner_expression);

        let decoded = validate_numeric_bindings_payload(
            &json!([numeric_match_entry(expression)]),
            &elements_by_id,
            &HashSet::from(["binding:maybe"]),
        );

        assert!(decoded.is_ok());
    }

    #[test]
    fn rejects_nested_value_match_binder_after_leaving_its_arm() {
        let element = point_with_expression("match maybe { none => 0 some value => value }");
        let elements_by_id = HashMap::from([("p", &element)]);
        let inner_expression = typed_value_match(
            "optional-match-binder:inner",
            "inner",
            json!({
                "kind": "binary",
                "span": {"start": 0, "end": 20},
                "operator": "+",
                "left": typed_reference(
                    "outer",
                    "optional-match-binder:outer",
                    number_type()
                ),
                "right": typed_reference(
                    "inner",
                    "optional-match-binder:inner",
                    number_type()
                ),
                "type": number_type()
            }),
        );
        let outer_arm_expression = json!({
            "kind": "binary",
            "span": {"start": 0, "end": 80},
            "operator": "+",
            "left": inner_expression,
            "right": typed_reference(
                "inner",
                "optional-match-binder:inner",
                number_type()
            ),
            "type": number_type()
        });
        let expression =
            typed_value_match("optional-match-binder:outer", "outer", outer_arm_expression);

        let result = validate_numeric_bindings_payload(
            &json!([numeric_match_entry(expression)]),
            &elements_by_id,
            &HashSet::from(["binding:maybe"]),
        );

        assert!(
            matches!(result, Err(error) if error.contains("does not exist in the scalar program"))
        );
    }

    #[test]
    fn resolves_typed_numeric_iteration_binding_ids_from_iteration_overrides() {
        let element = point_with_expression("x");
        let elements_by_id = HashMap::from([("p", &element)]);
        let valid_ids = HashSet::from(["binding:iteration:loop"]);
        let decoded = validate_numeric_bindings_payload(
            &json!([numeric_entry(
                "x",
                Some(iteration_reference_expression()),
                json!([{
                    "bindingId": "binding:iteration:loop",
                    "name": "x",
                    "expressionStart": 0,
                    "expressionEnd": 1
                }])
            )]),
            &elements_by_id,
            &valid_ids,
        )
        .unwrap();
        let result = apply_numeric_bindings(
            &element,
            Some(&decoded),
            &StubResolver(ScalarEvaluation::Ok {
                r#type: ScalarType::Number,
                value: ScalarValue::Number(2.0),
            }),
            None,
            &mut state(element.clone()),
        )
        .unwrap();
        assert_eq!(result["x"], json!(2.0));
    }

    #[test]
    fn resolves_typed_numeric_iteration_binding_ids_to_range_values() {
        use super::super::for_group::IterationScalarBindingResolver;

        let element = point_with_expression("x");
        let elements_by_id = HashMap::from([("p", &element)]);
        let valid_ids = HashSet::from(["binding:iteration:loop"]);
        let decoded = validate_numeric_bindings_payload(
            &json!([numeric_entry(
                "x",
                Some(iteration_reference_expression()),
                json!([{
                    "bindingId": "binding:iteration:loop",
                    "name": "x",
                    "expressionStart": 0,
                    "expressionEnd": 1
                }])
            )]),
            &elements_by_id,
            &valid_ids,
        )
        .unwrap();
        let fallback = ScalarEvaluation::Ok {
            r#type: ScalarType::Number,
            value: ScalarValue::Number(-1.0),
        };
        let iteration = vec![json!({
            "id": "loop:iteration",
            "name": "x",
            "value": 2.0
        })];
        let iteration_binding_ids = vec!["binding:iteration:loop".to_owned()];
        let iteration_value_overrides = vec![None];
        let base_resolver = StubResolver(fallback);
        let resolver = IterationScalarBindingResolver::new(
            &base_resolver,
            &iteration,
            &iteration_binding_ids,
            &iteration_value_overrides,
        );
        let result = apply_numeric_bindings(
            &element,
            Some(&decoded),
            &resolver,
            None,
            &mut state(element.clone()),
        )
        .unwrap();
        assert_eq!(result["x"], json!(2.0));
    }

    #[test]
    fn rejects_legacy_numeric_entries_with_empty_references() {
        let element = point_with_expression("7");
        let elements_by_id = HashMap::from([("p", &element)]);
        assert!(validate_numeric_bindings_payload(
            &json!([numeric_entry("7", None, json!([]))]),
            &elements_by_id,
            &HashSet::new(),
        )
        .is_err());
    }

    #[test]
    fn rejects_malformed_typed_numeric_expression() {
        let element = point_with_expression("7");
        let elements_by_id = HashMap::from([("p", &element)]);
        let malformed = json!({
            "kind": "numberLiteral",
            "span": {"start": 0, "end": 1},
            "value": 7,
            "type": {"kind": "number"},
            "unexpected": true
        });
        assert!(validate_numeric_bindings_payload(
            &json!([numeric_entry("7", Some(malformed), json!([]))]),
            &elements_by_id,
            &HashSet::new(),
        )
        .is_err());
    }

    #[test]
    fn validates_collection_length_numeric_targets_without_a_drawable_id() {
        let element = point_with_expression("@values.length");
        let elements_by_id = HashMap::from([("p", &element)]);
        let expression = json!({
            "kind": "geometryProperty",
            "span": {"start": 0, "end": 14},
            "elementNameSpan": {"start": 1, "end": 7},
            "propertySpan": {"start": 8, "end": 14},
            "elementName": "values",
            "elementId": null,
            "collectionValueId": "values",
            "collectionLength": null,
            "property": "length",
            "targetSourceOrder": 0,
            "type": {"kind": "number"}
        });
        assert!(validate_numeric_bindings_payload(
            &json!([numeric_entry(
                "@values.length",
                Some(expression.clone()),
                json!([])
            )]),
            &elements_by_id,
            &HashSet::new(),
        )
        .is_ok());

        let mut missing_drawable = expression;
        missing_drawable
            .as_object_mut()
            .unwrap()
            .remove("collectionValueId");
        missing_drawable
            .as_object_mut()
            .unwrap()
            .remove("collectionLength");
        missing_drawable["elementId"] = json!("missing");
        assert!(validate_numeric_bindings_payload(
            &json!([numeric_entry(
                "@values.length",
                Some(missing_drawable),
                json!([])
            )]),
            &elements_by_id,
            &HashSet::new(),
        )
        .is_err());
    }

    #[test]
    fn materializes_typed_numeric_result_as_a_literal_number() {
        let element = point_with_expression("7");
        let elements_by_id = HashMap::from([("p", &element)]);
        let decoded = validate_numeric_bindings_payload(
            &json!([numeric_entry("7", Some(number_literal(7.0)), json!([]))]),
            &elements_by_id,
            &HashSet::new(),
        )
        .unwrap();
        let result = apply_numeric_bindings(
            &element,
            Some(&decoded),
            &StubResolver(ScalarEvaluation::Error {
                r#type: ScalarType::Number,
                issue_code: "unused".to_owned(),
                binding_id: None,
                context: None,
            }),
            None,
            &mut state(element.clone()),
        )
        .unwrap();
        assert_eq!(result["x"], json!(7.0));
    }

    #[test]
    fn materializes_typed_numeric_geometry_builtin_with_current_source_order() {
        let element = point_with_expression("lineDistance(@p, @baseline)");
        let baseline = json!({
            "id": "baseline",
            "name": "Baseline",
            "type": "line",
            "activity": "visible"
        });
        let elements_by_id = HashMap::from([("p", &element), ("baseline", &baseline)]);
        let decoded = validate_numeric_bindings_payload(
            &json!([numeric_entry(
                "lineDistance(@p, @baseline)",
                Some(line_distance_expression()),
                json!([])
            )]),
            &elements_by_id,
            &HashSet::new(),
        )
        .unwrap();
        let result = apply_numeric_bindings(
            &element,
            Some(&decoded),
            &StubResolver(ScalarEvaluation::Error {
                r#type: ScalarType::Number,
                issue_code: "unused".to_owned(),
                binding_id: None,
                context: None,
            }),
            Some(2),
            &mut geometry_state(element.clone()),
        )
        .unwrap();
        assert_eq!(result["x"], json!(4.0));
    }

    #[test]
    fn typed_numeric_evaluation_errors_fail_closed_for_wrong_type_error_and_non_finite() {
        let cases = [
            ScalarEvaluation::Ok {
                r#type: ScalarType::Boolean,
                value: ScalarValue::Boolean(true),
            },
            ScalarEvaluation::Error {
                r#type: ScalarType::Number,
                issue_code: "evaluation-error".to_owned(),
                binding_id: None,
                context: None,
            },
            ScalarEvaluation::Ok {
                r#type: ScalarType::Number,
                value: ScalarValue::Number(f64::NAN),
            },
        ];
        for evaluation in cases {
            let element = point_with_expression("@value");
            let elements_by_id = HashMap::from([("p", &element)]);
            let valid_ids = HashSet::from(["binding:value"]);
            let decoded = validate_numeric_bindings_payload(
                &json!([numeric_entry(
                    "@value",
                    Some(reference_expression()),
                    json!([])
                )]),
                &elements_by_id,
                &valid_ids,
            )
            .unwrap();
            assert!(apply_numeric_bindings(
                &element,
                Some(&decoded),
                &StubResolver(evaluation),
                None,
                &mut state(element.clone()),
            )
            .is_err());
        }
    }

    #[test]
    fn expands_finite_exponents_without_losing_the_ieee_value() {
        for value in [
            0.0,
            -0.0,
            f64::from_bits(1),
            f64::MAX,
            1e-7,
            -1e-7,
            1e20,
            -42.0,
            12.3456,
        ] {
            let literal = numeric_literal_for_expression(value).expect("finite");
            assert!(!literal.contains(['e', 'E']));
            assert_eq!(literal.parse::<f64>().unwrap().to_bits(), value.to_bits());
        }
        assert_eq!(numeric_literal_for_expression(-0.0).as_deref(), Some("-0"));
        assert_eq!(numeric_literal_for_expression(f64::NAN), None);
    }

    #[test]
    fn saved_intermediate_address_keeps_opaque_id_and_exact_field() {
        let id = format!("saved-bezier-knot:{}:point:x", "owner:".repeat(50));
        let mut curve = json!({"intermediatePoints": [
            {"id":id, "point":{"mode":"coordinate","x":{"kind":"expression","expression":"x + 1"}},
             "incomingHandleLength":{"kind":"expression","expression":".startLength"}},
            {"id":"other", "incomingHandleLength":{"kind":"expression","expression":".incoming"}}
        ]});
        let incoming = format!("intermediate:{id}:incomingHandleLength");
        let x = format!("intermediate:{id}:point:x");
        assert_eq!(numeric_expression(&curve, &incoming), Some(".startLength"));
        assert_eq!(numeric_expression(&curve, &x), Some("x + 1"));
        for key in [
            format!("{incoming}:extra"),
            format!("intermediate:{id}:point:q"),
            "intermediate::incomingHandleLength".into(),
        ] {
            assert!(numeric_expression_mut(&mut curve, &key).is_none());
        }
        *numeric_expression_mut(&mut curve, &incoming).unwrap() = json!(3.1);
        assert_eq!(
            curve["intermediatePoints"][0]["incomingHandleLength"],
            json!(3.1)
        );
        assert_eq!(
            numeric_expression(&curve, "intermediate:other:incomingHandleLength"),
            Some(".incoming")
        );
    }

    #[test]
    fn intermediate_coordinate_read_and_write_share_the_exact_knot_and_axis() {
        let expr = |expression: &str| json!({"kind": "expression", "expression": expression});
        let mut curve = json!({
            "intermediatePoints": [
                {"id":"a","point":{"mode":"coordinate","x":expr("n + 3"),"y":expr("n + 5")},
                 "handleAngleDeg":expr("n")},
                {"id":"b","point":{"mode":"coordinate","x":expr("n + 7"),"y":4}},
                {"id":"ref","point":{"mode":"reference","pointId":"p","x":expr("n")}}
            ]
        });
        let x = "intermediate:a:point:x";
        let y = "intermediate:a:point:y";
        assert_eq!(numeric_expression(&curve, x), Some("n + 3"));
        assert_eq!(numeric_expression(&curve, y), Some("n + 5"));
        assert_eq!(
            numeric_expression(&curve, "intermediate:b:point:x"),
            Some("n + 7")
        );
        assert_eq!(
            numeric_expression(&curve, "intermediate:a:handleAngleDeg"),
            Some("n")
        );
        for key in [
            "intermediate:missing:point:x",
            "intermediate:a:point:z",
            "intermediate:a:point:x:extra",
            "intermediate:ref:point:x",
        ] {
            assert!(numeric_expression(&curve, key).is_none());
            assert!(numeric_expression_mut(&mut curve, key).is_none());
        }
        let same_id = curve["intermediatePoints"][0].clone();
        curve["intermediatePoints"]
            .as_array_mut()
            .unwrap()
            .push(same_id);
        assert!(numeric_expression(&curve, x).is_none());
        assert!(numeric_expression_mut(&mut curve, x).is_none());
        assert!(curve["intermediatePoints"]
            .as_array_mut()
            .unwrap()
            .pop()
            .is_some());
        *numeric_expression_mut(&mut curve, x).unwrap() = json!(5);
        assert_eq!(curve["intermediatePoints"][0]["point"]["x"], json!(5));
        assert_eq!(numeric_expression(&curve, y), Some("n + 5"));
        assert_eq!(
            numeric_expression(&curve, "intermediate:b:point:x"),
            Some("n + 7")
        );
        assert_eq!(
            numeric_expression(&curve, "intermediate:a:handleAngleDeg"),
            Some("n")
        );
    }
}
