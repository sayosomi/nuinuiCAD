use serde_json::{json, Value};
use std::collections::HashMap;

use super::errors::{dependency_error, geometry_error};
use super::line_geometry_input::resolve_line_geometry_inputs;
use super::numeric_expression::evaluate_numeric_or_push;
use super::offset_paths::{build_offset_line_geometry, is_line_like_geometry};
use super::types::{element_id, element_name, insert_geometry, EvaluationState, EvaluationWarning};

pub(crate) fn evaluate_offset_line(
    element: &Value,
    local_variables: &(HashMap<String, f64>, HashMap<String, String>),
    state: &mut EvaluationState,
) {
    let Some(offset) = evaluate_numeric_or_push(
        element.get("offset").unwrap_or(&Value::Null),
        state,
        element,
        &local_variables.0,
        &local_variables.1,
    ) else {
        return;
    };

    let base_line_ids = element
        .get("baseLineIds")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .map(ToOwned::to_owned)
        .collect::<Vec<_>>();
    let mut base_geometries = Vec::new();
    let mut selected_ids = Vec::new();
    let mut has_missing_base = false;
    let resolved_geometries = resolve_line_geometry_inputs(
        state,
        &element_id(element).unwrap_or_default(),
        "baseLineIds",
        &base_line_ids,
    );
    for (index, (base_line_id, geometry)) in resolved_geometries.into_iter().enumerate() {
        if !is_line_like_geometry(geometry.as_ref()) {
            let error = match base_line_id {
                Some(id) => dependency_error(state, element, &id),
                None => geometry_error(
                    element,
                    format!(
                        "{} の sources[{index}] の geometry を評価できません。",
                        element_name(element)
                    ),
                ),
            };
            state.errors.push(error);
            has_missing_base = true;
            continue;
        }
        if let Some(geometry) = geometry {
            base_geometries.push(geometry);
        }
        if let Some(id) = base_line_id {
            selected_ids.push(id);
        }
    }
    if has_missing_base {
        return;
    }

    let side = element
        .get("side")
        .and_then(Value::as_str)
        .unwrap_or("left");
    let signed_offset = if side == "right" { offset } else { -offset };
    let id = element_id(element).unwrap_or_default();
    let name = element_name(element);
    let result = build_offset_line_geometry(
        &id,
        &name,
        selected_ids,
        &base_geometries,
        signed_offset,
        element
            .get("closed")
            .and_then(Value::as_bool)
            .unwrap_or(false),
        element
            .get("suppressTrimWarnings")
            .and_then(Value::as_bool)
            .unwrap_or(false),
    );
    if let Some(error) = result.error {
        state.errors.push(geometry_error(element, error));
        return;
    }
    for message in result.warnings {
        state.warnings.push(EvaluationWarning {
            element_id: id.clone(),
            element_name: name.clone(),
            message,
        });
    }
    if let Some(mut geometry) = result.geometry {
        if let Some(object) = geometry.as_object_mut() {
            object.insert("offsetDistance".to_owned(), json!(offset));
            object.insert("offsetSide".to_owned(), json!(side));
        }
        insert_geometry(state, id, geometry);
    }
}
