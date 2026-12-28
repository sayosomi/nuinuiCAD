//! Evaluation-lifetime snapshots of a reached statement-for binder. The
//! published generated row supplies ordinal identity, not the binder value.
use super::generated_ordinal_rows::{
    generated_ordinal_rows, loop_member_ordinal_count, ScopedCountReceipt,
};
use super::scalars::{ScalarDocumentBindingResolver, ScalarEvaluation, ScalarType, ScalarValue};
use super::types::{
    element_type, parent_group_id, EvaluationState, ForGroupGeneratedOccurrenceStep,
};
use serde::Deserialize;
use serde_json::Value;
use std::collections::{HashMap, HashSet};

#[derive(Debug, Clone, PartialEq, Eq, Hash, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct LoopMemberRuntimeTarget {
    pub(crate) template_element_id: String,
    pub(crate) binder_owner_element_id: String,
    pub(crate) template_owner_element_id: String,
    pub(crate) binder_id: String,
    pub(crate) execution_owner_element_id: String,
}

impl LoopMemberRuntimeTarget {
    pub(crate) fn decode(value: &Value) -> Result<Self, String> {
        let target: Self = serde_json::from_value(value.clone()).map_err(|e| e.to_string())?;
        if [
            &target.template_element_id,
            &target.binder_owner_element_id,
            &target.template_owner_element_id,
            &target.binder_id,
            &target.execution_owner_element_id,
        ]
        .iter()
        .any(|id| id.is_empty())
        {
            return Err("incomplete loop-member runtime target".into());
        }
        Ok(target)
    }
}

/// The source AST is not used as a second runtime resolver. Only the actual
/// compiler-proved projection and nominal identity survive the wire.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct LoopMemberProjection {
    pub(crate) geometry_property: Option<String>,
    pub(crate) geometry_point_key: Option<String>,
    pub(crate) projected_optional: bool,
    pub(crate) record_type_identity: Option<String>,
    pub(crate) record_field_path: Vec<(String, usize)>,
}

impl LoopMemberProjection {
    pub(crate) fn decode(value: &Value) -> Result<Self, String> {
        if value.get("kind").and_then(Value::as_str) != Some("loopMember") {
            return Err("invalid authored loop-member projection".into());
        }
        let value_type = value
            .get("valueType")
            .ok_or("missing loop-member value type")?;
        let required = if value_type.get("kind").and_then(Value::as_str) == Some("optional") {
            value_type
                .get("valueType")
                .ok_or("missing optional binder type")?
        } else {
            value_type
        };
        let nominal = if required.get("kind").and_then(Value::as_str) == Some("record") {
            Some(
                required
                    .get("identity")
                    .and_then(Value::as_str)
                    .filter(|id| !id.is_empty())
                    .ok_or("missing nominal loop-member identity")?
                    .to_owned(),
            )
        } else {
            None
        };
        let optional_string = |key: &str| -> Result<Option<String>, String> {
            value
                .get(key)
                .map(|entry| {
                    entry
                        .as_str()
                        .filter(|text| !text.is_empty())
                        .map(str::to_owned)
                        .ok_or_else(|| format!("invalid loop-member {key}"))
                })
                .transpose()
        };
        let field_path = if let Some(projected) = value.get("projectedRecordFieldPath") {
            projected
                .as_array()
                .ok_or("invalid projected record field path")?
                .iter()
                .collect::<Vec<_>>()
        } else {
            value
                .get("fieldOccurrences")
                .and_then(Value::as_array)
                .ok_or("missing loop-member field occurrences")?
                .iter()
                .map(|row| {
                    row.get("field")
                        .ok_or("invalid loop-member field occurrence")
                })
                .collect::<Result<Vec<_>, _>>()?
        };
        let record_field_path = field_path
            .into_iter()
            .map(|field| {
                let id = field
                    .get("recordStatementId")
                    .and_then(Value::as_str)
                    .filter(|id| !id.is_empty())
                    .ok_or("invalid loop-member record field identity")?;
                let ordinal = field
                    .get("fieldIndex")
                    .and_then(Value::as_u64)
                    .and_then(|index| usize::try_from(index).ok())
                    .ok_or("invalid loop-member record field index")?;
                Ok::<_, String>((id.to_owned(), ordinal))
            })
            .collect::<Result<Vec<_>, _>>()?;
        if !record_field_path.is_empty() && nominal.is_none() {
            return Err("loop-member record projection has no nominal owner".into());
        }
        let geometry_property = optional_string("geometryProperty")?;
        let geometry_point_key = optional_string("geometryPointKey")?;
        if geometry_point_key
            .as_deref()
            .is_some_and(|key| !matches!(key, "start" | "end"))
        {
            return Err("invalid loop-member geometry endpoint".into());
        }
        Ok(Self {
            geometry_property,
            geometry_point_key,
            projected_optional: value
                .get("projectedType")
                .and_then(|value| value.get("kind"))
                .and_then(Value::as_str)
                == Some("optional"),
            record_type_identity: nominal,
            record_field_path,
        })
    }
}

#[derive(Clone, Debug, PartialEq)]
enum GeometrySnapshot {
    Present(Value),
    Absent,
}
#[derive(Default)]
pub(crate) struct LoopMemberFrames {
    targets: HashMap<String, HashMap<String, LoopMemberRuntimeTarget>>,
    scalar_snapshots: HashMap<(String, String), Option<ScalarEvaluation>>,
    geometry_snapshots: HashMap<(String, String), Option<GeometrySnapshot>>,
    record_snapshots:
        HashMap<(String, String), Option<(String, super::scalars::CollectionCarrySnapshot)>>,
}

impl LoopMemberFrames {
    pub(crate) fn from_targets(targets: &[LoopMemberRuntimeTarget]) -> Self {
        let mut store = Self::default();
        for target in targets {
            store
                .targets
                .entry(target.template_element_id.clone())
                .or_default()
                .insert(target.binder_id.clone(), target.clone());
        }
        store
    }

    fn target_proven(state: &EvaluationState, target: &LoopMemberRuntimeTarget) -> bool {
        let mut current = state
            .elements_by_id
            .get(&target.template_element_id)
            .and_then(|index| state.elements.get(*index));
        let mut visited = HashSet::new();
        let mut inner = None;
        let mut outer = None;
        let mut binder = false;
        while let Some(parent) = current.and_then(parent_group_id) {
            if !visited.insert(parent.clone()) {
                return false;
            }
            current = state
                .elements_by_id
                .get(&parent)
                .and_then(|index| state.elements.get(*index));
            match current.and_then(element_type) {
                Some("moduleInstance") => break,
                Some("forGroup") => {
                    inner.get_or_insert_with(|| parent.clone());
                    outer = Some(parent.clone());
                    binder |= parent == target.binder_owner_element_id;
                }
                Some(_) => {}
                None => return false,
            }
        }
        binder
            && inner.as_deref() == Some(target.template_owner_element_id.as_str())
            && outer.as_deref() == Some(target.execution_owner_element_id.as_str())
    }

    pub(crate) fn capture_scalar(
        state: &mut EvaluationState,
        template: &str,
        generated: &str,
        path: &[ForGroupGeneratedOccurrenceStep],
        read: impl Fn(&EvaluationState, &LoopMemberRuntimeTarget, bool) -> Option<ScalarEvaluation>,
        resolver: Option<&dyn ScalarDocumentBindingResolver>,
    ) {
        let Some(targets) = state.loop_member_frames.targets.get(template).cloned() else {
            return;
        };
        for target in targets.values() {
            if !Self::target_proven(state, target)
                || !resolver.map_or_else(
                    || {
                        target.binder_id
                            == format!("binding:iteration:{}", target.binder_owner_element_id)
                    },
                    |resolver| {
                        resolver.loop_member_binder_matches(
                            &target.binder_owner_element_id,
                            &target.binder_id,
                        )
                    },
                )
                || path
                    .iter()
                    .filter(|step| step.template_for_group_id == target.binder_owner_element_id)
                    .count()
                    != 1
            {
                continue;
            }
            let Some(owner) = state
                .elements_by_id
                .get(&target.binder_owner_element_id)
                .and_then(|index| state.elements.get(*index))
            else {
                continue;
            };
            // A collection's presentation ordinal is never an actual scalar binder.
            let range = owner.get("iterationSource").is_none();
            if !range
                && owner.get("iterationElementType").is_none()
                && owner.get("iterationElementValueType").is_none()
            {
                continue;
            }
            let key = (generated.to_owned(), target.binder_id.clone());
            let nominal = owner.get("iterationElementValueType").and_then(|value| {
                let required = if value.get("kind").and_then(Value::as_str) == Some("optional") {
                    value.get("valueType")?
                } else {
                    value
                };
                (required.get("kind").and_then(Value::as_str) == Some("record"))
                    .then(|| required.get("identity").and_then(Value::as_str))
                    .flatten()
            });
            if let Some(nominal) = nominal {
                if let Some(snapshot) = resolver.and_then(|resolver| {
                    resolver.capture_loop_member_record(&target.binder_owner_element_id)
                }) {
                    let value = (nominal.to_owned(), snapshot);
                    let entry = state
                        .loop_member_frames
                        .record_snapshots
                        .entry(key.clone())
                        .or_insert_with(|| Some(value.clone()));
                    if entry.as_ref() != Some(&value) {
                        *entry = None;
                    }
                }
                continue;
            }
            let geometry = if state
                .explicit_none_geometry_binders
                .contains(&target.binder_id)
            {
                Some(GeometrySnapshot::Absent)
            } else if let Some(source) = state.geometry_value_binders.get(&target.binder_id) {
                // Coordinate collection leaves carry an authored coordinate anchor,
                // not a computed geometry value. Snapshot the exact two numbers.
                let value = match source {
                    super::types::GeometryInputTarget::Coordinate { anchor } => anchor
                        .get("x")
                        .and_then(Value::as_f64)
                        .zip(anchor.get("y").and_then(Value::as_f64))
                        .filter(|(x, y)| x.is_finite() && y.is_finite())
                        .map(|(x, y)| serde_json::json!({"kind":"point","x":x,"y":y})),
                    _ => super::line_geometry_input::resolve_geometry_input_target(state, source)
                        .and_then(|geometry| {
                            super::geometry_value_runtime::identity_free_geometry_value(&geometry)
                        }),
                };
                value.map(GeometrySnapshot::Present)
            } else {
                None
            };
            if let Some(value) = geometry {
                let entry = state
                    .loop_member_frames
                    .geometry_snapshots
                    .entry(key.clone())
                    .or_insert_with(|| Some(value.clone()));
                if entry.as_ref() != Some(&value) {
                    *entry = None;
                }
                continue;
            }
            // An unavailable geometry binder cannot be replaced by its numeric
            // iteration ordinal, even when the consumer requests a property.
            if owner.get("iterationElementValueType").is_some_and(|value| {
                let required = if value.get("kind").and_then(Value::as_str) == Some("optional") {
                    value.get("valueType")
                } else {
                    Some(value)
                };
                required
                    .and_then(|value| value.get("kind"))
                    .and_then(Value::as_str)
                    .is_some_and(|kind| matches!(kind, "point" | "line" | "path"))
            }) {
                continue;
            }
            let Some(value) = read(state, target, range) else {
                continue;
            };
            let entry = state
                .loop_member_frames
                .scalar_snapshots
                .entry((generated.to_owned(), target.binder_id.clone()))
                .or_insert_with(|| Some(value.clone()));
            if entry.as_ref() != Some(&value) {
                *entry = None;
            }
        }
    }
}

pub(crate) fn unavailable(r#type: &ScalarType) -> ScalarEvaluation {
    ScalarEvaluation::Error {
        r#type: r#type.clone(),
        issue_code: "evaluation-collection-index-unavailable".into(),
        binding_id: None,
        context: None,
    }
}

fn snapshot_key(
    state: &EvaluationState,
    resolver: &dyn ScalarDocumentBindingResolver,
    target: &LoopMemberRuntimeTarget,
    ordinal: Option<usize>,
) -> Result<(String, String), String> {
    let unavailable = || "evaluation-collection-index-unavailable".to_owned();
    if state
        .loop_member_frames
        .targets
        .get(&target.template_element_id)
        .and_then(|binders| binders.get(&target.binder_id))
        != Some(target)
    {
        return Err(unavailable());
    }
    let rows = generated_ordinal_rows(state, resolver, &target.template_element_id)?;
    let index = if let Some(index) = ordinal {
        index
    } else {
        if loop_member_ordinal_count(state, resolver, &target.template_element_id, rows.len())?
            != ScopedCountReceipt::Complete(1)
            || rows.len() != 1
        {
            return Err(unavailable());
        }
        0
    };
    let row = rows
        .get(index)
        .ok_or_else(|| "evaluation-collection-index-invalid".to_owned())?;
    Ok((row.generated_element_id.clone(), target.binder_id.clone()))
}

pub(crate) fn lookup_record(
    state: &EvaluationState,
    resolver: &dyn ScalarDocumentBindingResolver,
    target: &LoopMemberRuntimeTarget,
    type_identity: &str,
    ordinal: Option<usize>,
) -> Result<super::scalars::CollectionCarrySnapshot, String> {
    let key = snapshot_key(state, resolver, target, ordinal)?;
    state
        .loop_member_frames
        .record_snapshots
        .get(&key)
        .and_then(Option::as_ref)
        .filter(|(identity, _)| identity == type_identity)
        .map(|(_, snapshot)| snapshot.clone())
        .ok_or_else(|| "evaluation-collection-index-unavailable".to_owned())
}
pub(crate) fn lookup_geometry_snapshot<'a>(
    state: &'a EvaluationState,
    resolver: &dyn ScalarDocumentBindingResolver,
    target: &LoopMemberRuntimeTarget,
    projection: &LoopMemberProjection,
    ordinal: Option<usize>,
) -> Result<Option<&'a Value>, String> {
    if projection.record_type_identity.is_some() || projection.geometry_property.is_some() {
        return Err("evaluation-collection-index-unavailable".to_owned());
    }
    let key = snapshot_key(state, resolver, target, ordinal)?;
    state
        .loop_member_frames
        .geometry_snapshots
        .get(&key)
        .and_then(Option::as_ref)
        .and_then(|snapshot| match snapshot {
            GeometrySnapshot::Present(value) => Some(Some(value)),
            GeometrySnapshot::Absent if projection.projected_optional => Some(None),
            GeometrySnapshot::Absent => None,
        })
        .ok_or_else(|| "evaluation-collection-index-unavailable".to_owned())
}

pub(crate) fn lookup_scalar(
    state: &EvaluationState,
    resolver: &dyn ScalarDocumentBindingResolver,
    target: &LoopMemberRuntimeTarget,
    projection: &LoopMemberProjection,
    ordinal: Option<usize>,
    r#type: &ScalarType,
) -> ScalarEvaluation {
    let key = match snapshot_key(state, resolver, target, ordinal) {
        Ok(key) => key,
        Err(issue_code) => {
            return ScalarEvaluation::Error {
                r#type: r#type.clone(),
                issue_code,
                binding_id: None,
                context: None,
            }
        }
    };
    if let Some(nominal) = projection.record_type_identity.as_ref() {
        let Some((identity, snapshot)) = state
            .loop_member_frames
            .record_snapshots
            .get(&key)
            .and_then(Option::as_ref)
        else {
            return unavailable(r#type);
        };
        if nominal != identity || projection.geometry_property.is_some() {
            return unavailable(r#type);
        }
        return resolver.resolve_loop_member_record_field(
            snapshot,
            &projection.record_field_path,
            r#type,
            state,
        );
    }
    if let Some(property) = projection.geometry_property.as_deref() {
        let Some(geometry) = state
            .loop_member_frames
            .geometry_snapshots
            .get(&key)
            .and_then(Option::as_ref)
        else {
            return unavailable(r#type);
        };
        let geometry = match geometry {
            GeometrySnapshot::Present(geometry) => geometry,
            GeometrySnapshot::Absent => {
                return if matches!(r#type, ScalarType::Optional { .. }) {
                    ScalarEvaluation::Ok {
                        r#type: r#type.clone(),
                        value: ScalarValue::None,
                    }
                } else {
                    unavailable(r#type)
                }
            }
        };
        let value = if let Some(point_key) = projection.geometry_point_key.as_deref() {
            super::point_anchor::resolve_derived_point(geometry, point_key, state).and_then(
                |point| match property {
                    "x" => Some(point.x),
                    "y" => Some(point.y),
                    _ => None,
                },
            )
        } else if geometry.get("kind").and_then(Value::as_str) == Some("point") {
            geometry.get(property).and_then(Value::as_f64)
        } else {
            super::numeric_expression::computed_reference_value(geometry, property)
        };
        return value
            .map(|value| ScalarEvaluation::Ok {
                r#type: r#type.clone(),
                value: ScalarValue::Number(value),
            })
            .unwrap_or_else(|| unavailable(r#type));
    }
    state
        .loop_member_frames
        .scalar_snapshots
        .get(&key)
        .and_then(Option::as_ref)
        .cloned()
        .unwrap_or_else(|| unavailable(r#type))
}

pub(crate) fn range_value(value: f64) -> ScalarEvaluation {
    ScalarEvaluation::Ok {
        r#type: ScalarType::Number,
        value: ScalarValue::Number(value),
    }
}
