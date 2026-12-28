use serde_json::{json, Value};
use std::collections::HashMap;

use super::errors::geometry_error;
use super::numeric_expression::evaluate_numeric_or_push;
use super::point_anchor::point_anchor_or_error;
use super::scalars::{ScalarDocumentBindingResolver, ValidatedTextTemplate};
use super::text_template_runtime::{resolve_text_template, RawTextNumericObserver};
use super::types::{element_id, element_name, insert_geometry, ElementId, EvaluationState};
use super::{observe_literal_numeric, LiteralNumericObserver};

pub(crate) fn text_number(value: f64) -> String {
    if (value - value.round()).abs() < 0.000_000_001 {
        format!("{value:.0}")
    } else {
        format!("{value:.3}")
            .trim_end_matches('0')
            .trim_end_matches('.')
            .to_owned()
    }
}

fn property_key(value: &str) -> &str {
    // Keep this input-alias boundary deliberately smaller than presentation:
    // only unaffected non-angle Japanese spellings remain accepted in text
    // templates. Changed angle concepts are English-only in nui1 source.
    match value {
        "長さ" => "length",
        "始点ハンドル長" => "startHandleLength",
        "終点ハンドル長" => "endHandleLength",
        _ => value,
    }
}

/// Maps each `.`-separated segment of a property path through `property_key`
/// individually (Task 51: the `@` branch's delimiter scan does not stop at
/// `.`, so an `@AB.startPoint.x` occurrence carries its full path here,
/// unlike the bare-form scanner below which only ever sees one segment at a
/// time).
fn property_path_key(path: &str) -> String {
    path.split('.')
        .map(property_key)
        .collect::<Vec<_>>()
        .join(".")
}

fn element_id_or_name(value: &str, state: &EvaluationState) -> String {
    if state.computed_geometry.contains_key(value) || state.elements_by_id.contains_key(value) {
        return value.to_owned();
    }
    state
        .elements
        .iter()
        .find(|element| element_name(element) == value)
        .and_then(element_id)
        .unwrap_or_else(|| value.to_owned())
}

fn is_expression_delimiter(ch: char) -> bool {
    ch.is_whitespace()
        || matches!(
            ch,
            '(' | ')' | ',' | '+' | '*' | '/' | '>' | '<' | '=' | '!' | '&' | '|'
        )
}

pub(crate) fn normalize_text_expression(expression: &str, state: &EvaluationState) -> String {
    let chars = expression.chars().collect::<Vec<_>>();
    let mut index = 0;
    let mut output = String::new();

    while index < chars.len() {
        let ch = chars[index];
        if ch == '@' {
            index += 1;
            let start = index;
            while index < chars.len() && !is_expression_delimiter(chars[index]) {
                index += 1;
            }
            let name = chars[start..index].iter().collect::<String>();
            if let Some((head, tail)) = name.split_once('.') {
                output.push_str(&element_id_or_name(head, state));
                output.push('.');
                output.push_str(&property_path_key(tail));
            } else {
                output.push('@');
                output.push_str(&name);
            }
            continue;
        }

        if !is_expression_delimiter(ch) {
            let start = index;
            while index < chars.len()
                && !is_expression_delimiter(chars[index])
                && chars[index] != '.'
            {
                index += 1;
            }
            if index < chars.len() && chars[index] == '.' {
                let name = chars[start..index].iter().collect::<String>();
                index += 1;
                let property_start = index;
                while index < chars.len()
                    && !is_expression_delimiter(chars[index])
                    && chars[index] != '.'
                {
                    index += 1;
                }
                let property = chars[property_start..index].iter().collect::<String>();
                output.push_str(&format!(
                    "{}.{}",
                    element_id_or_name(&name, state),
                    property_key(&property)
                ));
                continue;
            }
            output.push_str(&chars[start..index].iter().collect::<String>());
            continue;
        }

        output.push(ch);
        index += 1;
    }

    output
}

#[derive(Clone, Copy)]
pub(super) struct TextIterationNumber<'a> {
    variable_id: &'a str,
    variable_name: &'a str,
    value: f64,
}

impl<'a> TextIterationNumber<'a> {
    pub(super) fn from_frame(
        variable: &'a Value,
        value: &super::scalars::ScalarEvaluation,
    ) -> Option<Self> {
        use super::scalars::{ScalarEvaluation, ScalarType, ScalarValue};
        let ScalarEvaluation::Ok {
            r#type: ScalarType::Number,
            value: ScalarValue::Number(value),
        } = value
        else {
            return None;
        };
        if !value.is_finite() {
            return None;
        }
        Some(Self {
            variable_id: variable["id"].as_str()?,
            variable_name: variable["name"].as_str()?,
            value: *value,
        })
    }
}

pub(crate) struct TextTemplateContext<'a> {
    pub(crate) lookup_id: &'a ElementId,
    pub(crate) by_element_id: &'a HashMap<ElementId, ValidatedTextTemplate>,
    pub(crate) scalar_binding_resolver: Option<&'a dyn ScalarDocumentBindingResolver>,
    pub(super) iteration_number: Option<TextIterationNumber<'a>>,
    pub(super) raw_observer: Option<RawTextNumericObserver<'a>>,
}

pub(crate) fn evaluate_text(
    element: &Value,
    local_variables: &(HashMap<String, f64>, HashMap<String, String>),
    template_context: TextTemplateContext,
    state: &mut EvaluationState,
    literal_observer: Option<LiteralNumericObserver<'_>>,
) {
    let anchor_position = match element.get("anchorPosition") {
        None => None,
        Some(value) => match value.as_str() {
            Some(
                position @ ("topLeft" | "bottomLeft" | "topRight" | "bottomRight" | "topCenter"
                | "bottomCenter"),
            ) => Some(position),
            _ => {
                state.errors.push(geometry_error(
                    element,
                    format!("{} の anchorPosition が不正です。", element_name(element)),
                ));
                return;
            }
        },
    };
    let Some(font_size) = evaluate_numeric_or_push(
        element.get("fontSize").unwrap_or(&Value::Null),
        state,
        element,
        &local_variables.0,
        &local_variables.1,
    ) else {
        return;
    };
    if font_size.partial_cmp(&0.0) != Some(std::cmp::Ordering::Greater) {
        state.errors.push(geometry_error(
            element,
            format!(
                "{} の文字サイズは0より大きい値で指定してください。",
                element_name(element)
            ),
        ));
        return;
    }
    let angle_deg = if let Some(angle_value) = element.get("angleDeg") {
        let Some(angle) = evaluate_numeric_or_push(
            angle_value,
            state,
            element,
            &local_variables.0,
            &local_variables.1,
        ) else {
            return;
        };
        if !angle.is_finite() {
            state.errors.push(geometry_error(
                element,
                format!(
                    "{} の文字角度は有限値で指定してください。",
                    element_name(element)
                ),
            ));
            return;
        }
        angle
    } else {
        0.0
    };
    let Some(text) = (match template_context
        .by_element_id
        .get(template_context.lookup_id)
    {
        Some(template) => {
            // Only raw numeric template holes use this local map. The text
            // anchor, angle and size retain their ordinary evaluation context.
            let hole_locals = template_context.iteration_number.map(|binding| {
                let mut locals = local_variables.clone();
                locals
                    .0
                    .insert(binding.variable_id.to_owned(), binding.value);
                locals
                    .0
                    .insert(binding.variable_name.to_owned(), binding.value);
                locals
            });
            resolve_text_template(
                template,
                element,
                hole_locals.as_ref().unwrap_or(local_variables),
                template_context.scalar_binding_resolver,
                state,
                template_context.raw_observer,
            )
        }
        None => Some(
            element
                .get("text")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_owned(),
        ),
    }) else {
        return;
    };
    let anchor = match element.get("anchor") {
        Some(Value::Null) | None => Value::Null,
        Some(anchor_value) => {
            let Some(point) = point_anchor_or_error(
                element,
                anchor_value,
                "anchor",
                state,
                &local_variables.0,
                &local_variables.1,
            ) else {
                return;
            };
            json!({
                "kind": "point",
                "elementId": point.element_id,
                "name": point.name,
                "x": point.x,
                "y": point.y
            })
        }
    };
    let id = element_id(element).unwrap_or_default();
    let mut geometry = json!({
        "kind": "text",
        "elementId": id,
        "name": element_name(element),
        "text": text,
        "anchor": anchor,
        "fontSize": font_size,
        "angleDeg": angle_deg
    });
    if let Some(position) = anchor_position {
        geometry["anchorPosition"] = json!(position);
    }
    insert_geometry(state, id, geometry);
    if let Some(observer) = literal_observer {
        observe_literal_numeric(
            observer,
            &[("fontSize", font_size), ("angleDeg", angle_deg)],
        );
    }
}

#[cfg(test)]
mod tests {
    use super::property_path_key;

    #[test]
    fn preserves_only_unaffected_japanese_numeric_property_aliases() {
        assert_eq!(property_path_key("長さ"), "length");
        assert_eq!(property_path_key("始点ハンドル長"), "startHandleLength");
        assert_eq!(property_path_key("終点ハンドル長"), "endHandleLength");
    }

    #[test]
    fn does_not_treat_presentation_or_removed_angle_labels_as_input_aliases() {
        for property in [
            "始点からパス内部への角度",
            "終点からパス内部への角度",
            "中心から始点への角度",
            "中心から終点への角度",
            "始角度",
            "終角度",
            "始接線角度",
            "終接線角度",
            "始点接線角度",
            "終点接線角度",
            "始点角度",
            "終点角度",
            "始点ハンドル角度",
            "終点ハンドル角度",
        ] {
            assert_eq!(property_path_key(property), property);
        }
    }
}
