use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use serde::Serialize;
use serde_json::Value;

use super::types::{element_id, element_type, parent_group_id, ElementId};

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(crate) enum ElementActivity {
    Visible,
    Hidden,
    Disabled,
}

#[derive(Clone, Debug)]
pub(crate) struct EffectiveElementActivity {
    pub(crate) activity: ElementActivity,
    pub(crate) hidden_by_element_id: Option<ElementId>,
    pub(crate) disabled_by_element_id: Option<ElementId>,
}

impl Default for EffectiveElementActivity {
    fn default() -> Self {
        Self {
            activity: ElementActivity::Visible,
            hidden_by_element_id: None,
            disabled_by_element_id: None,
        }
    }
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DrawingModifierPropertyWinner {
    #[serde(skip_serializing_if = "Option::is_none")]
    owner_element_id: Option<ElementId>,
    #[serde(skip_serializing_if = "Option::is_none")]
    owner_example_source_identity: Option<String>,
    modifier_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    modifier_source_identity: Option<String>,
}

#[derive(Clone, Debug)]
struct ModifierPropertyContribution {
    value: Value,
    scalar_source_name: Option<String>,
}

#[derive(Clone, Debug)]
pub(crate) struct StylePaintRead {
    pub(crate) read: Arc<super::scalars::TypedScalarExpression>,
    pub(crate) fallback: Option<Value>,
    pub(crate) scalar_source_name: Option<String>,
}

fn style_paint_read(modifier: &Value, key: &str) -> Option<StylePaintRead> {
    let input = modifier.get("paintReads")?.get(key)?;
    let read = super::scalars::validate_typed_expression_payload(input.get("read")?).ok()?;
    use super::scalars::{ScalarBinaryOperator, ScalarType, TypedScalarExpression};
    let optional_string_binding = |node: &TypedScalarExpression| {
        matches!(node,
            TypedScalarExpression::Reference {
                binding_id: Some(_), r#type: Some(ScalarType::Optional { value_type }), ..
            } if matches!(value_type.as_ref(), ScalarType::String)
        )
    };
    let supported = match &read {
        TypedScalarExpression::GeometryProperty { property, .. } => {
            matches!(property.as_str(), "style.color" | "style.fill")
        }
        TypedScalarExpression::Reference { .. } => {
            input.get("fallback").is_none() && optional_string_binding(&read)
        }
        TypedScalarExpression::Binary {
            operator: ScalarBinaryOperator::Coalesce,
            left,
            right,
            r#type: Some(ScalarType::Optional { value_type }),
            ..
        } => {
            input.get("fallback").is_none()
                && matches!(value_type.as_ref(), ScalarType::String)
                && optional_string_binding(left)
                && optional_string_binding(right)
        }
        _ => false,
    };
    if !supported {
        return None;
    }
    let fallback = input
        .get("fallback")
        .filter(|v| {
            v.get("kind").and_then(Value::as_str) == Some("fixed")
                && v.get("hex")
                    .and_then(Value::as_str)
                    .is_some_and(is_normalized_style_hex)
        })
        .cloned();
    let scalar_source_name = matches!(&read, TypedScalarExpression::Reference { .. })
        .then(|| {
            input
                .get("scalarSourceName")
                .and_then(Value::as_str)
                .map(str::to_owned)
        })
        .flatten();
    Some(StylePaintRead {
        read: Arc::new(read),
        fallback,
        scalar_source_name,
    })
}

pub(crate) fn is_normalized_style_hex(value: &str) -> bool {
    value.len() == 7
        && value.starts_with('#')
        && value.as_bytes()[1..]
            .iter()
            .all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'))
}

#[derive(Clone, Debug)]
struct DrawingModifierContribution<'a> {
    name: &'a str,
    source_identity: Option<&'a str>,
    visible: Option<ModifierPropertyContribution>,
    width_px: Option<ModifierPropertyContribution>,
    line_type: Option<ModifierPropertyContribution>,
    color: Option<ModifierPropertyContribution>,
    fill: Option<ModifierPropertyContribution>,
    fill_opacity: Option<ModifierPropertyContribution>,
    background: Option<ModifierPropertyContribution>,
    color_read: Option<StylePaintRead>,
    fill_read: Option<StylePaintRead>,
}

#[derive(Clone, Debug)]
pub(crate) struct EffectiveDrawingModifierRuntime {
    pub(crate) resolution: Value,
    pub(crate) scalar_source_names: HashMap<&'static str, String>,
    pub(crate) paint_reads: HashMap<&'static str, StylePaintRead>,
    // Furthest first (append in cascade order, consume in reverse).
    pub(crate) previous_color_paints: Vec<(StylePaintRead, Option<DrawingModifierPropertyWinner>)>,
    pub(crate) color_base_winner: Option<DrawingModifierPropertyWinner>,
    pub(crate) activity: EffectiveElementActivity,
    pub(crate) has_modifier: bool,
    pub(crate) stroke: Value,
}

pub(crate) fn activity_from_element(element: &Value) -> ElementActivity {
    if element.get("enabled").and_then(Value::as_bool) == Some(false) {
        return ElementActivity::Disabled;
    }
    if element.get("visible").and_then(Value::as_bool) == Some(false) {
        return ElementActivity::Hidden;
    }
    // Explicit runtime gate values replace the draft model's persisted
    // activity projection. This mirrors the TypeScript owner: a bound
    // `enabled: true` can re-enable an element whose source snapshot still
    // carries `activity: "disabled"`, while an absent gate preserves the
    // authored activity fallback.
    if element.get("enabled").and_then(Value::as_bool) == Some(true)
        || element.get("visible").and_then(Value::as_bool) == Some(true)
    {
        return ElementActivity::Visible;
    }
    match element.get("activity").and_then(Value::as_str) {
        Some("hidden") => ElementActivity::Hidden,
        Some("disabled") => ElementActivity::Disabled,
        _ => ElementActivity::Visible,
    }
}

pub(crate) fn activity_allows_evaluation(activity: ElementActivity) -> bool {
    activity != ElementActivity::Disabled
}

pub(crate) fn activity_allows_drawing(activity: ElementActivity) -> bool {
    activity == ElementActivity::Visible
}

fn is_activity_container(element: &Value) -> bool {
    matches!(
        element_type(element),
        Some("group" | "conditionalGroup" | "forGroup" | "moduleInstance")
    )
}

fn property_contribution(modifier: &Value, key: &str) -> Option<ModifierPropertyContribution> {
    modifier
        .get(key)
        .cloned()
        .map(|value| ModifierPropertyContribution {
            value,
            scalar_source_name: modifier
                .get("scalarSources")
                .and_then(|sources| sources.get(key))
                .filter(|source| {
                    source
                        .get("identity")
                        .and_then(Value::as_str)
                        .is_some_and(|id| !id.is_empty())
                })
                .and_then(|source| source.get("name"))
                .and_then(Value::as_str)
                .filter(|name| !name.is_empty())
                .map(str::to_owned),
        })
}

fn drawing_modifier_contributions(
    drawing_modifiers: Option<&Value>,
) -> HashMap<(bool, &str), DrawingModifierContribution<'_>> {
    let Some(modifiers) = drawing_modifiers.and_then(Value::as_array) else {
        return HashMap::new();
    };
    modifiers
        .iter()
        .filter_map(|modifier| {
            let name = modifier.get("name")?.as_str()?;
            let source_identity = modifier.get("sourceIdentity").and_then(Value::as_str);
            Some((
                (source_identity.is_some(), source_identity.unwrap_or(name)),
                DrawingModifierContribution {
                    name,
                    source_identity,
                    visible: property_contribution(modifier, "visible"),
                    width_px: property_contribution(modifier, "widthPx"),
                    line_type: property_contribution(modifier, "lineType"),
                    color: property_contribution(modifier, "color"),
                    fill: property_contribution(modifier, "fill"),
                    fill_opacity: property_contribution(modifier, "fillOpacity"),
                    background: property_contribution(modifier, "background"),
                    color_read: style_paint_read(modifier, "color"),
                    fill_read: style_paint_read(modifier, "fill"),
                },
            ))
        })
        .collect()
}

fn modifier_owner_indices(
    index: usize,
    elements: &[Value],
    by_id: &HashMap<ElementId, usize>,
) -> Vec<usize> {
    let Some(element_id) = element_id(&elements[index]) else {
        return vec![index];
    };
    let mut owners = vec![index];
    let mut visited = HashSet::from([element_id]);
    let mut parent_id = parent_group_id(&elements[index]);

    while let Some(current_parent_id) = parent_id {
        if !visited.insert(current_parent_id.clone()) {
            break;
        }
        let Some(parent_index) = by_id.get(&current_parent_id).copied() else {
            break;
        };
        if !is_activity_container(&elements[parent_index]) {
            break;
        }
        owners.push(parent_index);
        parent_id = parent_group_id(&elements[parent_index]);
    }
    owners.reverse();
    owners
}

fn winner_for(
    owner_element_id: &str,
    contribution: &DrawingModifierContribution<'_>,
) -> DrawingModifierPropertyWinner {
    DrawingModifierPropertyWinner {
        owner_element_id: Some(owner_element_id.to_owned()),
        owner_example_source_identity: None,
        modifier_name: contribution.name.to_owned(),
        modifier_source_identity: contribution.source_identity.map(str::to_owned),
    }
}

pub(crate) fn effective_drawing_modifier_runtime_by_element_id(
    elements: &[Value],
    drawing_modifiers: Option<&Value>,
) -> HashMap<ElementId, EffectiveDrawingModifierRuntime> {
    let by_id = elements
        .iter()
        .enumerate()
        .filter_map(|(index, element)| element_id(element).map(|id| (id, index)))
        .collect::<HashMap<_, _>>();
    let modifier_contributions = drawing_modifier_contributions(drawing_modifiers);
    let mut direct_cache = HashMap::new();
    let mut runtime = HashMap::new();

    for (index, element) in elements.iter().enumerate() {
        let Some(id) = element_id(element) else {
            continue;
        };
        let example_style = element.get("exampleDrawingStyle").and_then(|example| {
            let source_identity = example.get("sourceIdentity")?.as_str()?;
            let bindings = example.get("modifierSourceIdentities")?.as_array()?;
            (!source_identity.is_empty()).then_some((source_identity, bindings))
        });
        let mut has_modifier = example_style.is_some();
        let mut style_visible = true;
        let mut visible_winner: Option<DrawingModifierPropertyWinner> = None;
        let mut width = Value::from(1.0);
        let mut width_winner: Option<DrawingModifierPropertyWinner> = None;
        let mut style = Value::from("solid");
        let mut style_winner: Option<DrawingModifierPropertyWinner> = None;
        let mut color = serde_json::json!({
            "kind": "themeRole",
            "role": if example_style.is_some() { "muted" } else { "foreground" }
        });
        let mut color_winner: Option<DrawingModifierPropertyWinner> = None;
        let mut color_base_winner = None;
        let mut previous_color_paints = Vec::new();
        let mut fill = Value::Null;
        let mut fill_winner: Option<DrawingModifierPropertyWinner> = None;
        let mut fill_opacity = Value::from(1.0);
        let mut fill_opacity_winner: Option<DrawingModifierPropertyWinner> = None;
        let mut background = serde_json::json!({"kind": "none"});
        let mut background_winner: Option<DrawingModifierPropertyWinner> = None;
        let mut scalar_source_names = HashMap::new();
        let mut paint_reads = HashMap::new();
        let mut apply_origin = |key, property: Option<&ModifierPropertyContribution>| {
            if let Some(name) = property.and_then(|value| value.scalar_source_name.as_ref()) {
                scalar_source_names.insert(key, name.clone());
            } else {
                scalar_source_names.remove(key);
            }
        };

        let mut apply = |contribution: &DrawingModifierContribution<'_>,
                         winner: DrawingModifierPropertyWinner| {
            has_modifier = true;
            if let Some(property) = contribution.visible.as_ref() {
                if let Some(value) = property.value.as_bool() {
                    style_visible = value;
                    visible_winner = Some(winner.clone());
                }
            }
            if let Some(property) = contribution.width_px.as_ref() {
                width = property.value.clone();
                width_winner = Some(winner.clone());
                apply_origin("widthPx", Some(property));
            }
            if let Some(property) = contribution.line_type.as_ref() {
                style = property.value.clone();
                style_winner = Some(winner.clone());
            }
            if let Some(read) = &contribution.color_read {
                let previous = paint_reads.insert("color", read.clone());
                if matches!(
                    read.read.as_ref(),
                    super::scalars::TypedScalarExpression::GeometryProperty { .. }
                ) {
                    previous_color_paints.clear();
                } else if let Some(previous) = previous {
                    previous_color_paints.push((previous, color_winner.clone()));
                }
                color_winner = Some(winner.clone());
            } else if let Some(property) = contribution.color.as_ref() {
                paint_reads.remove("color");
                previous_color_paints.clear();
                color = property.value.clone();
                color_winner = Some(winner.clone());
                color_base_winner = color_winner.clone();
                apply_origin("color", Some(property));
            }
            if let Some(read) = &contribution.fill_read {
                paint_reads.insert("fill", read.clone());
                // An invalid selected scalar paint cannot fall back to inherited paint.
                if !matches!(
                    read.read.as_ref(),
                    super::scalars::TypedScalarExpression::GeometryProperty { .. }
                ) {
                    fill = Value::Null;
                }
                fill_winner = Some(winner.clone());
                apply_origin("fill", None);
            } else if let Some(property) = contribution.fill.as_ref() {
                paint_reads.remove("fill");
                fill = property.value.clone();
                fill_winner = Some(winner.clone());
                apply_origin("fill", Some(property));
            }
            if let Some(property) = contribution.background.as_ref() {
                background = property.value.clone();
                background_winner = Some(winner.clone());
                apply_origin("background", Some(property));
            }
            if let Some(property) = contribution.fill_opacity.as_ref() {
                fill_opacity = property.value.clone();
                fill_opacity_winner = Some(winner.clone());
                apply_origin("fillOpacity", Some(property));
            }
        };
        if let Some((source_identity, bindings)) = example_style {
            for identity in bindings.iter().filter_map(Value::as_str) {
                if let Some(contribution) = modifier_contributions.get(&(true, identity)) {
                    apply(
                        contribution,
                        DrawingModifierPropertyWinner {
                            owner_element_id: None,
                            owner_example_source_identity: Some(source_identity.to_owned()),
                            modifier_name: contribution.name.to_owned(),
                            modifier_source_identity: Some(identity.to_owned()),
                        },
                    );
                }
            }
        }
        if let Some(ordered) = element
            .get("orderedStyleContributions")
            .and_then(Value::as_array)
        {
            for entry in ordered {
                let (Some(identity), Some(owner_id)) = (
                    entry.get("modifierSourceIdentity").and_then(Value::as_str),
                    entry.get("ownerElementId").and_then(Value::as_str),
                ) else {
                    continue;
                };
                if let Some(contribution) = modifier_contributions.get(&(true, identity)) {
                    apply(contribution, winner_for(owner_id, contribution));
                }
            }
        } else {
            for owner_index in modifier_owner_indices(index, elements, &by_id) {
                let owner = &elements[owner_index];
                let Some(owner_id) = element_id(owner) else {
                    continue;
                };
                let uses_identity = owner.get("modifierSourceIdentities").is_some();
                let field = if uses_identity {
                    "modifierSourceIdentities"
                } else {
                    "modifierNames"
                };
                let Some(bindings) = owner.get(field).and_then(Value::as_array) else {
                    continue;
                };
                for key in bindings.iter().filter_map(Value::as_str) {
                    let Some(contribution) = modifier_contributions.get(&(uses_identity, key))
                    else {
                        continue;
                    };
                    apply(contribution, winner_for(&owner_id, contribution));
                }
            }
        }

        let direct_activity = resolve_direct_activity(
            index,
            elements,
            &by_id,
            &mut direct_cache,
            &mut HashSet::new(),
        );
        let style_can_win_visibility = direct_activity.activity == ElementActivity::Visible;
        let effective_visible = style_can_win_visibility && style_visible;
        let activity = if !style_can_win_visibility {
            direct_activity
        } else if effective_visible {
            EffectiveElementActivity::default()
        } else {
            EffectiveElementActivity {
                activity: ElementActivity::Hidden,
                hidden_by_element_id: visible_winner
                    .as_ref()
                    .and_then(|winner| winner.owner_element_id.clone()),
                disabled_by_element_id: None,
            }
        };
        let final_visible_winner = if style_can_win_visibility {
            visible_winner
        } else {
            None
        };
        let stroke = serde_json::json!({
            "widthPx": width.clone(),
            "style": style.clone(),
            "color": color.clone(),
        });
        let resolution = serde_json::json!({
            "visible": {
                "value": effective_visible,
                "winner": final_visible_winner,
            },
            "widthPx": {
                "value": width,
                "winner": width_winner,
            },
            "lineType": {
                "value": style,
                "winner": style_winner,
            },
            "color": {
                "value": color,
                "winner": color_winner,
            },
            "fill": {
                "value": fill,
                "winner": fill_winner,
            },
            "fillOpacity": {
                "value": fill_opacity,
                "winner": fill_opacity_winner,
            },
            "background": {
                "value": background,
                "winner": background_winner,
            },
        });
        runtime.insert(
            id,
            EffectiveDrawingModifierRuntime {
                resolution,
                scalar_source_names,
                paint_reads,
                previous_color_paints,
                color_base_winner,
                activity,
                has_modifier,
                stroke,
            },
        );
    }
    runtime
}

pub(crate) fn effective_activity_by_runtime(
    runtime: &HashMap<ElementId, EffectiveDrawingModifierRuntime>,
) -> HashMap<ElementId, EffectiveElementActivity> {
    runtime
        .iter()
        .map(|(id, resolved)| (id.clone(), resolved.activity.clone()))
        .collect()
}

pub(crate) fn effective_drawing_modifier_stroke_by_runtime(
    runtime: &HashMap<ElementId, EffectiveDrawingModifierRuntime>,
) -> HashMap<ElementId, Value> {
    runtime
        .iter()
        .filter(|(_, resolved)| resolved.has_modifier)
        .map(|(id, resolved)| (id.clone(), resolved.stroke.clone()))
        .collect()
}

pub(crate) fn effective_drawing_modifier_resolution_by_runtime(
    runtime: &HashMap<ElementId, EffectiveDrawingModifierRuntime>,
) -> HashMap<ElementId, Value> {
    runtime
        .iter()
        .map(|(id, resolved)| (id.clone(), resolved.resolution.clone()))
        .collect()
}

#[cfg(test)]
pub(crate) fn effective_drawing_modifier_stroke_by_element_id(
    elements: &[Value],
    drawing_modifiers: Option<&Value>,
) -> HashMap<ElementId, Value> {
    let runtime = effective_drawing_modifier_runtime_by_element_id(elements, drawing_modifiers);
    effective_drawing_modifier_stroke_by_runtime(&runtime)
}

pub(crate) fn effective_activity_by_element_id(
    elements: &[Value],
    drawing_modifiers: Option<&Value>,
) -> HashMap<ElementId, EffectiveElementActivity> {
    let runtime = effective_drawing_modifier_runtime_by_element_id(elements, drawing_modifiers);
    effective_activity_by_runtime(&runtime)
}

fn resolve_direct_activity(
    index: usize,
    elements: &[Value],
    by_id: &HashMap<ElementId, usize>,
    cache: &mut HashMap<ElementId, EffectiveElementActivity>,
    visiting: &mut HashSet<ElementId>,
) -> EffectiveElementActivity {
    let element = &elements[index];
    let Some(id) = element_id(element) else {
        return EffectiveElementActivity::default();
    };
    if let Some(cached) = cache.get(&id) {
        return cached.clone();
    }
    if !visiting.insert(id.clone()) {
        return EffectiveElementActivity::default();
    }

    let parent_activity = parent_group_id(element)
        .and_then(|parent_id| by_id.get(&parent_id).copied())
        .filter(|parent_index| is_activity_container(&elements[*parent_index]))
        .map(|parent_index| {
            resolve_direct_activity(parent_index, elements, by_id, cache, visiting)
        });
    let own_activity = activity_from_element(element);
    let resolved = match parent_activity {
        Some(parent) if parent.activity == ElementActivity::Disabled => EffectiveElementActivity {
            activity: ElementActivity::Disabled,
            hidden_by_element_id: None,
            disabled_by_element_id: parent.disabled_by_element_id,
        },
        _ if own_activity == ElementActivity::Disabled => EffectiveElementActivity {
            activity: ElementActivity::Disabled,
            hidden_by_element_id: None,
            disabled_by_element_id: Some(id.clone()),
        },
        Some(parent) if parent.activity == ElementActivity::Hidden => EffectiveElementActivity {
            activity: ElementActivity::Hidden,
            hidden_by_element_id: parent.hidden_by_element_id,
            disabled_by_element_id: None,
        },
        _ if own_activity == ElementActivity::Hidden => EffectiveElementActivity {
            activity: ElementActivity::Hidden,
            hidden_by_element_id: Some(id.clone()),
            disabled_by_element_id: None,
        },
        _ => EffectiveElementActivity::default(),
    };

    visiting.remove(&id);
    cache.insert(id, resolved.clone());
    resolved
}

/// Closed type schema for the five authored Style reads.
pub(crate) fn effective_style_read_type(property: &str) -> Option<super::scalars::ScalarType> {
    use super::scalars::ScalarType;
    Some(match property {
        "style.color" => ScalarType::String,
        "style.fill" => ScalarType::Optional {
            value_type: Box::new(ScalarType::String),
        },
        "style.width" | "style.fillOpacity" => ScalarType::Number,
        "style.lineType" => ScalarType::Choice {
            options: ["solid", "dashed", "dotted"]
                .into_iter()
                .map(str::to_owned)
                .collect(),
        },
        _ => return None,
    })
}

pub(crate) fn style_origin_value_selector(property: &str) -> Option<&str> {
    let key = property.strip_prefix("style-origin:")?;
    matches!(
        key,
        "style.color" | "style.fill" | "style.width" | "style.lineType" | "style.fillOpacity"
    )
    .then_some(key)
}

pub(crate) fn effective_style_wire_type(property: &str) -> Option<super::scalars::ScalarType> {
    use super::scalars::ScalarType;
    if style_origin_value_selector(property).is_some() {
        return Some(ScalarType::Optional {
            value_type: Box::new(ScalarType::String),
        });
    }
    effective_style_read_type(property)
}

#[cfg(test)]
mod provenance_tests {
    use super::*;

    #[test]
    fn tracks_property_specific_style_winners() {
        let elements = vec![serde_json::json!({
            "id": "line",
            "type": "line",
            "enabled": true,
            "visible": true,
            "modifierNames": ["seam"]
        })];
        let modifiers = serde_json::json!([{
            "name": "seam",
            "widthPx": 2.0,
            "lineType": "dashed"
        }]);
        let runtime = effective_drawing_modifier_runtime_by_element_id(&elements, Some(&modifiers));
        let resolution = &runtime["line"].resolution;

        assert_eq!(resolution["widthPx"]["value"], Value::from(2.0));
        assert_eq!(
            resolution["widthPx"]["winner"]["ownerElementId"],
            Value::from("line")
        );
        assert_eq!(resolution["lineType"]["value"], Value::from("dashed"));
    }

    #[test]
    fn resolves_style_fill_and_opacity_independently() {
        let elements = vec![
            serde_json::json!({
                "id": "group",
                "type": "group",
                "activity": "visible",
                "modifierNames": ["base"]
            }),
            serde_json::json!({
                "id": "path",
                "type": "polyline",
                "activity": "visible",
                "parentGroupId": "group",
                "modifierNames": ["clear"]
            }),
        ];
        let modifiers = serde_json::json!([
            {
                "name": "base",
                "fill": { "kind": "fixed", "hex": "#112233" },
                "fillOpacity": 0.25
            },
            { "name": "clear", "fill": { "kind": "none" } }
        ]);
        let runtime = effective_drawing_modifier_runtime_by_element_id(&elements, Some(&modifiers));
        let resolution = &runtime["path"].resolution;

        assert_eq!(
            resolution["fill"]["value"],
            serde_json::json!({ "kind": "none" })
        );
        assert_eq!(
            resolution["fill"]["winner"]["ownerElementId"],
            Value::from("path")
        );
        assert_eq!(resolution["fillOpacity"]["value"], Value::from(0.25));
        assert_eq!(
            resolution["fillOpacity"]["winner"]["ownerElementId"],
            Value::from("group")
        );
    }

    #[test]
    fn direct_activity_hard_gate_has_no_modifier_state_winner() {
        let elements = vec![
            serde_json::json!({
                "id": "group",
                "type": "group",
                "enabled": true,
                "visible": false
            }),
            serde_json::json!({
                "id": "line",
                "type": "line",
                "activity": "visible",
                "parentGroupId": "group",
                "modifierNames": ["off"]
            }),
        ];
        let modifiers = serde_json::json!([{ "name": "off", "visible": false }]);
        let runtime = effective_drawing_modifier_runtime_by_element_id(&elements, Some(&modifiers));
        let line = &runtime["line"];

        assert_eq!(line.activity.activity, ElementActivity::Hidden);
        assert_eq!(line.activity.hidden_by_element_id.as_deref(), Some("group"));
        assert_eq!(line.resolution["visible"]["value"], Value::from(false));
        assert!(line.resolution["visible"]["winner"].is_null());
    }

    #[test]
    fn group_boundary_and_default_winners_are_structured() {
        let elements = vec![
            serde_json::json!({
                "id": "group",
                "type": "group",
                "activity": "visible",
                "modifierNames": ["groupStyle"]
            }),
            serde_json::json!({
                "id": "line",
                "type": "line",
                "activity": "visible",
                "parentGroupId": "group"
            }),
            serde_json::json!({
                "id": "plain",
                "type": "line",
                "activity": "visible"
            }),
        ];
        let modifiers = serde_json::json!([{ "name": "groupStyle", "widthPx": 3.0 }]);
        let runtime = effective_drawing_modifier_runtime_by_element_id(&elements, Some(&modifiers));

        assert_eq!(
            runtime["group"].resolution["widthPx"]["winner"]["ownerElementId"],
            Value::from("group")
        );
        assert_eq!(
            runtime["line"].resolution["widthPx"]["winner"]["ownerElementId"],
            Value::from("group")
        );
        assert_eq!(
            runtime["plain"].resolution["widthPx"]["value"],
            Value::from(1.0)
        );
        assert!(runtime["plain"].resolution["widthPx"]["winner"].is_null());
    }
}
