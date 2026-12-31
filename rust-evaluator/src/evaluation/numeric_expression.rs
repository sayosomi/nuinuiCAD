use serde_json::Value;
use std::collections::HashMap;
use std::ops::Range;

use super::errors::numeric_error;
use super::geometry_value_kernels::{line_distance_geometry_kernel, StructuralPoint};
use super::point_anchor::{point_from_geometry, point_from_value, resolve_derived_point};
use super::types::{
    element_id, element_name, find_element_name, EvaluationState, NumericEvalError, Point, Token,
};

pub(crate) fn numeric_value(
    value: &Value,
    state: &EvaluationState,
    element: &Value,
    local_variables: &HashMap<String, f64>,
    local_variable_names: &HashMap<String, String>,
) -> Result<f64, NumericEvalError> {
    numeric_value_internal::<false>(
        value,
        state,
        element,
        local_variables,
        local_variable_names,
        None,
    )
    .map(|(value, _)| value)
}

/// Exact UTF-8 byte ranges in the expression actually passed to this parser.
/// An operator range selects the reduction performed by that token, not its
/// right operand. Consumed ranges cover complete nodes, excluding outer space.
pub(crate) enum LegacyNumericSelection {
    Consumed(Range<usize>),
    Operator(Range<usize>),
}

/// One concrete reduction from this invocation's actual parser input.
#[derive(Debug, PartialEq)]
pub(crate) struct LegacyNumericObservation {
    pub(crate) value: f64,
    pub(crate) consumed: Range<usize>,
}

pub(crate) fn numeric_value_with_observation(
    value: &Value,
    state: &EvaluationState,
    element: &Value,
    local_variables: &HashMap<String, f64>,
    local_variable_names: &HashMap<String, String>,
    selection: LegacyNumericSelection,
) -> Result<(f64, Option<LegacyNumericObservation>), NumericEvalError> {
    numeric_value_internal::<true>(
        value,
        state,
        element,
        local_variables,
        local_variable_names,
        Some(selection),
    )
}

#[allow(clippy::too_many_arguments)]
fn numeric_value_internal<const OBSERVE: bool>(
    value: &Value,
    state: &EvaluationState,
    element: &Value,
    local_variables: &HashMap<String, f64>,
    local_variable_names: &HashMap<String, String>,
    selection: Option<LegacyNumericSelection>,
) -> Result<(f64, Option<LegacyNumericObservation>), NumericEvalError> {
    if let Some(number) = value.as_f64() {
        return Ok((number, None));
    }
    let expression = value
        .get("expression")
        .and_then(Value::as_str)
        .ok_or_else(|| NumericEvalError {
            dependency_id: element_id(element).unwrap_or_default(),
            dependency_name: Some(element_name(element)),
            message: "数値が必要です。".to_owned(),
        })?;
    let mut observation = if OBSERVE {
        selection.and_then(|selection| Observation::new(expression, selection))
    } else {
        None
    };
    let tokens =
        tokenize_internal::<OBSERVE>(expression, observation.as_mut()).map_err(|message| {
            NumericEvalError {
                dependency_id: expression.to_owned(),
                dependency_name: None,
                message,
            }
        })?;
    let resolved_references = value
        .get("resolvedReferences")
        .and_then(Value::as_array)
        .map(|references| {
            references
                .iter()
                .filter_map(|reference| {
                    Some(ResolvedNumericReference {
                        element_id: reference.get("elementId")?.as_str()?.to_owned(),
                        property: reference
                            .get("property")
                            .and_then(Value::as_str)
                            .map(ToOwned::to_owned),
                        stage_path: reference.get("stagePath").and_then(|path| {
                            path.as_array().map(|parts| {
                                parts
                                    .iter()
                                    .filter_map(Value::as_str)
                                    .map(ToOwned::to_owned)
                                    .collect()
                            })
                        }),
                    })
                })
                .collect::<Vec<_>>()
        });
    let mut parser = Parser::<OBSERVE>::new(
        expression,
        tokens,
        state,
        element,
        local_variables,
        local_variable_names,
        resolved_references,
        observation,
    );
    let value = parser.parse()?;
    let observed = if OBSERVE && value.is_finite() {
        parser.observation.and_then(Observation::result)
    } else {
        None
    };
    Ok((value, observed))
}

pub(crate) fn evaluate_numeric_or_push(
    value: &Value,
    state: &mut EvaluationState,
    element: &Value,
    local_variables: &HashMap<String, f64>,
    local_variable_names: &HashMap<String, String>,
) -> Option<f64> {
    match numeric_value(value, state, element, local_variables, local_variable_names) {
        Ok(value) => Some(value),
        Err(error) => {
            numeric_error(state, element, error);
            None
        }
    }
}

pub(crate) fn tokenize(expression: &str) -> Result<Vec<Token>, String> {
    tokenize_internal::<false>(expression, None)
}

const MAX_OBSERVATION_BYTES: usize = 1_048_576;
const MAX_OBSERVATION_TOKENS: usize = 20_000;

struct Observation {
    selection: LegacyNumericSelection,
    token_count: usize,
    matched_start: Option<usize>,
    matched_end: Option<usize>,
    char_end: usize,
    byte_end: usize,
    operator_token_spans: Option<Vec<Range<usize>>>,
    captured: Option<LegacyNumericObservation>,
    invalid: bool,
}

impl Observation {
    fn new(expression: &str, selection: LegacyNumericSelection) -> Option<Self> {
        let range = match &selection {
            LegacyNumericSelection::Consumed(range) | LegacyNumericSelection::Operator(range) => {
                range
            }
        };
        if expression.len() > MAX_OBSERVATION_BYTES
            || range.start >= range.end
            || !expression.is_char_boundary(range.start)
            || !expression.is_char_boundary(range.end)
        {
            return None;
        }
        Some(Self {
            operator_token_spans: matches!(selection, LegacyNumericSelection::Operator(_))
                .then(Vec::new),
            selection,
            token_count: 0,
            matched_start: None,
            matched_end: None,
            char_end: 0,
            byte_end: 0,
            captured: None,
            invalid: false,
        })
    }

    fn token(&mut self, chars: &[char], start: usize, end: usize) {
        if self.invalid {
            return;
        }
        if self.token_count == MAX_OBSERVATION_TOKENS {
            self.invalid = true;
            return;
        }
        let byte_start = self.byte_end
            + chars[self.char_end..start]
                .iter()
                .map(|ch| ch.len_utf8())
                .sum::<usize>();
        self.byte_end = byte_start
            + chars[start..end]
                .iter()
                .map(|ch| ch.len_utf8())
                .sum::<usize>();
        self.char_end = end;
        // An operator's reduction can start and end at other tokens. Only
        // that opt-in selection needs their offsets from this tokenize pass.
        if let Some(spans) = &mut self.operator_token_spans {
            spans.push(byte_start..self.byte_end);
        }
        let range = match &self.selection {
            LegacyNumericSelection::Consumed(range) | LegacyNumericSelection::Operator(range) => {
                range
            }
        };
        if byte_start == range.start {
            self.matched_start = Some(self.token_count);
        }
        self.token_count += 1;
        if self.byte_end == range.end {
            self.matched_end = Some(self.token_count);
        }
    }

    fn reduction(&mut self, start: usize, end: usize, operator: Option<usize>, value: f64) {
        if self.invalid {
            return;
        }
        let matches = match &self.selection {
            LegacyNumericSelection::Consumed(_) => {
                self.matched_start == Some(start) && self.matched_end == Some(end)
            }
            LegacyNumericSelection::Operator(_) => operator.is_some_and(|index| {
                self.matched_start == Some(index) && self.matched_end == Some(index + 1)
            }),
        };
        if matches {
            if self.captured.is_some() || !value.is_finite() {
                self.invalid = true;
            } else {
                let consumed = match &self.selection {
                    LegacyNumericSelection::Consumed(range) => Some(range.clone()),
                    LegacyNumericSelection::Operator(_) => self
                        .operator_token_spans
                        .as_ref()
                        .and_then(|spans| spans.get(start).zip(spans.get(end.checked_sub(1)?)))
                        .map(|(first, last)| first.start..last.end),
                };
                self.captured =
                    consumed.map(|consumed| LegacyNumericObservation { value, consumed });
                self.invalid = self.captured.is_none();
            }
        }
    }

    fn result(self) -> Option<LegacyNumericObservation> {
        if self.invalid {
            None
        } else {
            self.captured
        }
    }
}

fn tokenize_internal<const OBSERVE: bool>(
    expression: &str,
    mut observation: Option<&mut Observation>,
) -> Result<Vec<Token>, String> {
    let chars = expression.chars().collect::<Vec<_>>();
    let mut tokens = Vec::new();
    let mut index = 0;

    while index < chars.len() {
        let ch = chars[index];
        if ch.is_whitespace() {
            index += 1;
            continue;
        }
        let token_start = index;
        macro_rules! emit {
            ($token:expr) => {{
                tokens.push($token);
                if OBSERVE {
                    if let Some(obs) = observation.as_deref_mut() {
                        obs.token(&chars, token_start, index);
                    }
                }
            }};
        }
        match ch {
            '(' => {
                index += 1;
                emit!(Token::LeftParen);
                continue;
            }
            ')' => {
                index += 1;
                emit!(Token::RightParen);
                continue;
            }
            ',' => {
                index += 1;
                emit!(Token::Comma);
                continue;
            }
            '+' | '-' | '*' | '/' => {
                index += 1;
                emit!(Token::Operator(ch));
                continue;
            }
            _ => {}
        }
        if matches!(ch, '&' | '|') {
            let next = chars.get(index + 1).copied();
            let operator = match (ch, next) {
                ('&', Some('&')) | ('|', Some('|')) => {
                    index += 2;
                    [ch, ch].iter().collect::<String>()
                }
                _ => {
                    return Err(format!(
                        "式を解釈できません: {}",
                        chars[index..].iter().collect::<String>()
                    ))
                }
            };
            emit!(Token::LogicalOperator(operator));
            continue;
        }
        if matches!(ch, '>' | '<' | '=' | '!') {
            let next = chars.get(index + 1).copied();
            let operator = match (ch, next) {
                ('>', Some('=')) | ('<', Some('=')) | ('=', Some('=')) | ('!', Some('=')) => {
                    index += 2;
                    [ch, '='].iter().collect::<String>()
                }
                ('>', _) | ('<', _) => {
                    index += 1;
                    ch.to_string()
                }
                _ => {
                    return Err(format!(
                        "式を解釈できません: {}",
                        chars[index..].iter().collect::<String>()
                    ))
                }
            };
            emit!(Token::ComparisonOperator(operator));
            continue;
        }

        if ch.is_ascii_digit() || ch == '.' {
            let start = index;
            let mut saw_dot = ch == '.';
            index += 1;
            while index < chars.len() {
                let next = chars[index];
                if next.is_ascii_digit() {
                    index += 1;
                } else if next == '.' && !saw_dot {
                    saw_dot = true;
                    index += 1;
                } else {
                    break;
                }
            }
            let text = chars[start..index].iter().collect::<String>();
            let value = text
                .parse::<f64>()
                .map_err(|_| format!("数値を解釈できません: {text}"))?;
            emit!(Token::Number(value));
            continue;
        }

        if ch == '@' {
            // Task 51: stops at `.` exactly like the TS tokenizer's own
            // localVariable pattern (numericExpressionParser.ts) - under the
            // IR design an `@token` in this normalized, sigil-resolved
            // expression string is never legitimately followed by a dot (an
            // `@Element.property` occurrence has its sigil stripped before
            // reaching either engine). Without this, `@id.length` would
            // silently tokenize as `LocalVariable("id.length")` here while
            // TS stops at the dot, diverging on any malformed input that
            // reaches this far.
            let start = index + 1;
            index = start;
            while index < chars.len()
                && !is_expression_delimiter(chars[index])
                && chars[index] != '.'
            {
                index += 1;
            }
            emit!(Token::LocalVariable(chars[start..index].iter().collect()));
            continue;
        }

        let start = index;
        while index < chars.len() && !is_expression_delimiter(chars[index]) && chars[index] != '.' {
            index += 1;
        }
        let first = chars[start..index].iter().collect::<String>();
        if index < chars.len() && chars[index] == '.' {
            index += 1;
            let property_start = index;
            while index < chars.len() && !is_expression_delimiter(chars[index]) {
                index += 1;
            }
            emit!(Token::Reference {
                element_id: first,
                property: chars[property_start..index].iter().collect(),
            });
            continue;
        }
        if first == "pi" {
            emit!(Token::Number(std::f64::consts::PI));
            continue;
        }
        if index < chars.len()
            && chars[index] == '('
            && matches!(
                first.as_str(),
                "distance" | "距離" | "angle" | "角度" | "lineDistance" | "点線距離" | "sqrt"
            )
        {
            let name = match first.as_str() {
                "距離" => "distance",
                "角度" => "angle",
                "点線距離" => "lineDistance",
                _ => first.as_str(),
            };
            emit!(Token::Function(name.to_owned()));
            continue;
        }
        if first.is_empty() {
            return Err(format!(
                "式を解釈できません: {}",
                chars[index..].iter().collect::<String>()
            ));
        }
        emit!(Token::Element(first));
    }

    Ok(tokens)
}

fn normalize_degrees(degrees: f64) -> f64 {
    degrees.rem_euclid(360.0)
}

fn is_expression_delimiter(ch: char) -> bool {
    ch.is_whitespace()
        || matches!(
            ch,
            '(' | ')' | ',' | '+' | '*' | '/' | '>' | '<' | '=' | '!' | '&' | '|'
        )
}

fn point_axis_value(value: Option<&Value>, axis: &str) -> Option<f64> {
    value?.get(axis)?.as_f64()
}

const GEOMETRY_EPSILON: f64 = 1e-9;

fn point_coordinates(value: Option<&Value>) -> Option<(f64, f64)> {
    let value = value?;
    Some((value.get("x")?.as_f64()?, value.get("y")?.as_f64()?))
}

fn direction_angle(from: Option<&Value>, to: Option<&Value>) -> Option<f64> {
    let (from_x, from_y) = point_coordinates(from)?;
    let (to_x, to_y) = point_coordinates(to)?;
    let dx = to_x - from_x;
    let dy = to_y - from_y;
    if dx.hypot(dy) <= GEOMETRY_EPSILON {
        return None;
    }
    Some(normalize_degrees(dy.atan2(dx).to_degrees()))
}

fn finite_direction_angle(from: Option<&Value>, to: Option<&Value>) -> Option<f64> {
    direction_angle(from, to).filter(|angle| angle.is_finite())
}

fn finite_point_distance(from: Option<&Value>, to: Option<&Value>) -> Option<f64> {
    let (from_x, from_y) = point_coordinates(from)?;
    let (to_x, to_y) = point_coordinates(to)?;
    let distance = (to_x - from_x).hypot(to_y - from_y);
    distance.is_finite().then_some(distance)
}

fn reverse_direction(angle: Option<f64>) -> Option<f64> {
    angle.map(|value| normalize_degrees(value + 180.0))
}

fn bezier_start_forward_direction(segment: &Value) -> Option<f64> {
    direction_angle(segment.get("start"), segment.get("control1"))
        .or_else(|| direction_angle(segment.get("start"), segment.get("control2")))
        .or_else(|| direction_angle(segment.get("start"), segment.get("end")))
}

fn bezier_end_forward_direction(segment: &Value) -> Option<f64> {
    direction_angle(segment.get("control2"), segment.get("end"))
        .or_else(|| direction_angle(segment.get("control1"), segment.get("end")))
        .or_else(|| direction_angle(segment.get("start"), segment.get("end")))
}

fn first_segment_direction<F>(segments: &[Value], direction: F) -> Option<f64>
where
    F: Fn(&Value) -> Option<f64>,
{
    segments.iter().find_map(direction)
}

fn last_interior_direction<F>(segments: &[Value], direction: F) -> Option<f64>
where
    F: Fn(&Value) -> Option<f64>,
{
    segments
        .iter()
        .rev()
        .find_map(|segment| reverse_direction(direction(segment)))
}

pub(crate) fn bezier_public_angles(segments: &[Value]) -> (Option<f64>, Option<f64>) {
    (
        first_segment_direction(segments, bezier_start_forward_direction),
        last_interior_direction(segments, bezier_end_forward_direction),
    )
}

fn arc_endpoint_directions(geometry: &Value) -> (Option<f64>, Option<f64>) {
    let radius = geometry
        .get("radius")
        .and_then(Value::as_f64)
        .unwrap_or(0.0);
    let sweep = geometry
        .get("sweepAngleDeg")
        .and_then(Value::as_f64)
        .unwrap_or(0.0);
    if radius.abs() <= GEOMETRY_EPSILON || sweep.abs() <= GEOMETRY_EPSILON {
        return (None, None);
    }
    let offset = if sweep >= 0.0 { 90.0 } else { -90.0 };
    let start = direction_angle(geometry.get("center"), geometry.get("start"))
        .map(|angle| normalize_degrees(angle + offset));
    let end = direction_angle(geometry.get("center"), geometry.get("end"))
        .map(|angle| normalize_degrees(angle + offset + 180.0));
    (start, end)
}

/// Shared public arc measurement convention, independent of document IDs.
#[cfg(any(test, target_arch = "wasm32"))]
pub(crate) fn arc_public_angles(
    geometry: &Value,
) -> (Option<f64>, Option<f64>, Option<f64>, Option<f64>) {
    let (start, end) = arc_endpoint_directions(geometry);
    (
        start,
        end,
        direction_angle(geometry.get("center"), geometry.get("start")),
        direction_angle(geometry.get("center"), geometry.get("end")),
    )
}

fn offset_segment_start_direction(segment: &Value) -> Option<f64> {
    match segment.get("kind").and_then(Value::as_str) {
        Some("line") => direction_angle(segment.get("start"), segment.get("end")),
        Some("bezier") => bezier_start_forward_direction(segment),
        Some("arc") => {
            let radius = segment.get("radius").and_then(Value::as_f64)?;
            let sweep = segment.get("sweepAngleDeg").and_then(Value::as_f64)?;
            if radius.abs() <= GEOMETRY_EPSILON || sweep.abs() <= GEOMETRY_EPSILON {
                return None;
            }
            let offset = if sweep >= 0.0 { 90.0 } else { -90.0 };
            Some(normalize_degrees(
                direction_angle(segment.get("center"), segment.get("start"))? + offset,
            ))
        }
        _ => None,
    }
}

fn offset_segment_end_forward_direction(segment: &Value) -> Option<f64> {
    match segment.get("kind").and_then(Value::as_str) {
        Some("line") => direction_angle(segment.get("start"), segment.get("end")),
        Some("bezier") => bezier_end_forward_direction(segment),
        Some("arc") => {
            let radius = segment.get("radius").and_then(Value::as_f64)?;
            let sweep = segment.get("sweepAngleDeg").and_then(Value::as_f64)?;
            if radius.abs() <= GEOMETRY_EPSILON || sweep.abs() <= GEOMETRY_EPSILON {
                return None;
            }
            let offset = if sweep >= 0.0 { 90.0 } else { -90.0 };
            Some(normalize_degrees(
                direction_angle(segment.get("center"), segment.get("end"))? + offset,
            ))
        }
        _ => None,
    }
}

/// The sole canonical computed-geometry property accessor. Typed scalar
/// evaluation calls this too; neither evaluator owns a second property map.
pub(crate) fn computed_reference_value(geometry: &Value, property: &str) -> Option<f64> {
    let kind = geometry.get("kind")?.as_str()?;
    if kind == "point" {
        return point_axis_value(Some(geometry), property);
    }
    if kind == "image" {
        return match property {
            "originPoint.x" => point_axis_value(geometry.get("origin"), "x"),
            "originPoint.y" => point_axis_value(geometry.get("origin"), "y"),
            "widthMm" | "heightMm" | "scale" | "angleDeg" | "naturalWidthPx"
            | "naturalHeightPx" | "sourceDpi" | "targetPixelsPerMm" => {
                geometry.get(property)?.as_f64()
            }
            _ => None,
        };
    }
    if kind == "text" {
        return match property {
            "anchorPoint.x" => point_axis_value(geometry.get("anchor"), "x"),
            "anchorPoint.y" => point_axis_value(geometry.get("anchor"), "y"),
            "fontSize" => geometry.get("fontSize")?.as_f64(),
            _ => None,
        };
    }

    let (start, end) = if kind == "bezierCurve" {
        let segments = geometry.get("segments").and_then(Value::as_array);
        (
            segments
                .and_then(|segments| segments.first())
                .and_then(|segment| segment.get("start")),
            segments
                .and_then(|segments| segments.last())
                .and_then(|segment| segment.get("end")),
        )
    } else {
        (geometry.get("start"), geometry.get("end"))
    };
    match property {
        "startPoint.x" => point_axis_value(start, "x"),
        "startPoint.y" => point_axis_value(start, "y"),
        "endPoint.x" => point_axis_value(end, "x"),
        "endPoint.y" => point_axis_value(end, "y"),
        _ => match kind {
            "line" => {
                let direction = direction_angle(start, end);
                match property {
                    "length" => geometry.get("length")?.as_f64(),
                    "startAngleDeg" => direction,
                    "endAngleDeg" => reverse_direction(direction),
                    _ => None,
                }
            }
            "polyline" => {
                let segments = geometry.get("segments")?.as_array()?;
                let start_direction = first_segment_direction(segments, |segment| {
                    direction_angle(segment.get("start"), segment.get("end"))
                });
                let end_direction = last_interior_direction(segments, |segment| {
                    direction_angle(segment.get("start"), segment.get("end"))
                });
                match property {
                    "length" => geometry.get("length")?.as_f64(),
                    "startAngleDeg" => start_direction,
                    "endAngleDeg" => end_direction,
                    _ => None,
                }
            }
            "arcLine" => {
                let (start_direction, end_direction) = arc_endpoint_directions(geometry);
                match property {
                    "length" => geometry.get("length")?.as_f64(),
                    "radius" => geometry.get("radius")?.as_f64(),
                    "sweepAngleDeg" => geometry.get("sweepAngleDeg")?.as_f64(),
                    "startAngleDeg" => start_direction,
                    "endAngleDeg" => end_direction,
                    "startRadiusAngleDeg" => direction_angle(geometry.get("center"), start),
                    "endRadiusAngleDeg" => direction_angle(geometry.get("center"), end),
                    "centerPoint.x" => point_axis_value(geometry.get("center"), "x"),
                    "centerPoint.y" => point_axis_value(geometry.get("center"), "y"),
                    _ => None,
                }
            }
            "bezierCurve" => {
                let segments = geometry.get("segments")?.as_array()?;
                let first = segments.first();
                let last = segments.last();
                let (start_direction, end_direction) = bezier_public_angles(segments);
                match property {
                    "length" => geometry.get("length")?.as_f64(),
                    "startAngleDeg" => start_direction,
                    "endAngleDeg" => end_direction,
                    "startHandleLength" => {
                        let (start_x, start_y) = point_coordinates(first?.get("start"))?;
                        let (control_x, control_y) = point_coordinates(first?.get("control1"))?;
                        Some((control_x - start_x).hypot(control_y - start_y))
                    }
                    "endHandleLength" => {
                        let (control_x, control_y) = point_coordinates(last?.get("control2"))?;
                        let (end_x, end_y) = point_coordinates(last?.get("end"))?;
                        Some((end_x - control_x).hypot(end_y - control_y))
                    }
                    _ => intermediate_point_value(segments, property),
                }
            }
            "offsetLine" | "joinedPath" => {
                let segments = geometry.get("segments")?.as_array()?;
                let start_direction =
                    first_segment_direction(segments, offset_segment_start_direction);
                let end_direction =
                    last_interior_direction(segments, offset_segment_end_forward_direction);
                match property {
                    "length" => geometry.get("length")?.as_f64(),
                    "startAngleDeg" => start_direction,
                    "endAngleDeg" => end_direction,
                    _ => None,
                }
            }
            _ => None,
        },
    }
}

/// Legacy directionless angle between two explicitly chosen inward tangents.
pub(crate) fn line_angle_between_endpoints(
    first: &Value,
    first_property: &str,
    second: &Value,
    second_property: &str,
) -> Option<f64> {
    let first_angle = computed_reference_value(first, first_property)?;
    let second_angle = computed_reference_value(second, second_property)?;
    if !first_angle.is_finite() || !second_angle.is_finite() {
        return None;
    }
    let delta = (first_angle - second_angle).abs().rem_euclid(180.0);
    Some(delta.min(180.0 - delta))
}

fn intermediate_point_value(segments: &[Value], property: &str) -> Option<f64> {
    let rest = property.strip_prefix("intermediatePoints[")?;
    let (index_text, property_name) = rest.split_once("].")?;
    let index = index_text.parse::<usize>().ok()?.checked_sub(1)?;
    let incoming_segment = segments.get(index)?;
    if property_name == "x" || property_name == "y" {
        return point_axis_value(incoming_segment.get("end"), property_name);
    }
    if !matches!(
        property_name,
        "incomingHandleAngleDeg"
            | "incomingHandleLength"
            | "outgoingHandleAngleDeg"
            | "outgoingHandleLength"
    ) {
        return None;
    }
    let outgoing_segment = segments.get(index + 1)?;
    let knot = incoming_segment.get("end");
    let incoming_length = finite_point_distance(knot, incoming_segment.get("control2"))?;
    let outgoing_length = finite_point_distance(knot, outgoing_segment.get("control1"))?;
    let incoming_angle = finite_direction_angle(knot, incoming_segment.get("control2"));
    let outgoing_angle = finite_direction_angle(knot, outgoing_segment.get("control1"));
    let resolved_incoming_angle = incoming_angle.or_else(|| {
        (incoming_length <= GEOMETRY_EPSILON)
            .then(|| reverse_direction(outgoing_angle))
            .flatten()
    });
    let resolved_outgoing_angle = outgoing_angle.or_else(|| {
        (outgoing_length <= GEOMETRY_EPSILON)
            .then(|| reverse_direction(incoming_angle))
            .flatten()
    });
    match property_name {
        "incomingHandleAngleDeg" => resolved_incoming_angle,
        "incomingHandleLength" => Some(incoming_length),
        "outgoingHandleAngleDeg" => resolved_outgoing_angle,
        "outgoingHandleLength" => Some(outgoing_length),
        _ => None,
    }
}

// The terminal field is schema owned. The preceding ID is opaque, and may
// contain colons (including sequences that look like field names).
pub(crate) fn split_intermediate_parameter(rest: &str) -> Option<(&str, &'static str)> {
    for (suffix, field) in [
        (":point:x", "point:x"),
        (":point:y", "point:y"),
        (":point", "point"),
        (":handleAngleDeg", "handleAngleDeg"),
        (":incomingHandleLength", "incomingHandleLength"),
        (":outgoingHandleLength", "outgoingHandleLength"),
    ] {
        if let Some(id) = rest.strip_suffix(suffix).filter(|id| !id.is_empty()) {
            return Some((id, field));
        }
    }
    None
}

pub(crate) fn parameter_value<'a>(element: &'a Value, key: &str) -> Option<&'a Value> {
    if let Some((prefix, rest)) = key.split_once(':') {
        if prefix == "intermediate" {
            let (point_id, field) = split_intermediate_parameter(rest)?;
            let mut matches = element
                .get("intermediatePoints")?
                .as_array()?
                .iter()
                .filter(|point| point.get("id").and_then(Value::as_str) == Some(point_id));
            let point = matches.next()?;
            if matches.next().is_some() {
                return None;
            }
            return match field {
                "point:x" => point.get("point")?.get("x"),
                "point:y" => point.get("point")?.get("y"),
                _ => point.get(field),
            };
        }
    }

    if key == "fromPoint" {
        return element
            .get("fromPoint")
            .or_else(|| element.get("fromPointId"));
    }
    if key == "printAnchor" {
        return element.get("printAnchor");
    }
    if key == "placementMode"
        && matches!(
            element.get("type").and_then(Value::as_str),
            Some("divisionPoint" | "lineDivisionPoint")
        )
    {
        return element.get("placement")?.get("kind");
    }
    if (key == "distance" || key == "ratio")
        && matches!(
            element.get("type").and_then(Value::as_str),
            Some("divisionPoint" | "lineDivisionPoint")
        )
    {
        let placement = element.get("placement")?;
        return (placement.get("kind").and_then(Value::as_str) == Some(key))
            .then(|| placement.get("value"))
            .flatten();
    }
    element.get(key)
}

struct Parser<'a, const OBSERVE: bool> {
    expression: &'a str,
    tokens: Vec<Token>,
    index: usize,
    state: &'a EvaluationState,
    element: &'a Value,
    local_variables: &'a HashMap<String, f64>,
    local_variable_names: &'a HashMap<String, String>,
    resolved_references: Option<Vec<ResolvedNumericReference>>,
    resolved_reference_index: usize,
    observation: Option<Observation>,
}

#[derive(Clone)]
struct ResolvedNumericReference {
    element_id: String,
    property: Option<String>,
    stage_path: Option<Vec<String>>,
}

impl<'a, const OBSERVE: bool> Parser<'a, OBSERVE> {
    #[allow(clippy::too_many_arguments)]
    fn new(
        expression: &'a str,
        tokens: Vec<Token>,
        state: &'a EvaluationState,
        element: &'a Value,
        local_variables: &'a HashMap<String, f64>,
        local_variable_names: &'a HashMap<String, String>,
        resolved_references: Option<Vec<ResolvedNumericReference>>,
        observation: Option<Observation>,
    ) -> Self {
        Self {
            expression,
            tokens,
            index: 0,
            state,
            element,
            local_variables,
            local_variable_names,
            resolved_references,
            resolved_reference_index: 0,
            observation,
        }
    }

    fn parse(&mut self) -> Result<f64, NumericEvalError> {
        let value = self.parse_logical_or()?;
        if self.index < self.tokens.len() {
            return Err(self.simple_error("式の末尾を解釈できません。"));
        }
        Ok(value)
    }

    fn parse_logical_or(&mut self) -> Result<f64, NumericEvalError> {
        let start = self.index;
        let mut value = self.parse_logical_and()?;
        while self.peek_logical_operator("||") {
            let operator_index = self.index;
            self.consume_logical_operator()?;
            let right = self.parse_logical_and()?;
            value = if value != 0.0 || right != 0.0 {
                1.0
            } else {
                0.0
            };
            self.observe(start, Some(operator_index), value);
        }
        Ok(value)
    }

    fn parse_logical_and(&mut self) -> Result<f64, NumericEvalError> {
        let start = self.index;
        let mut value = self.parse_comparison()?;
        while self.peek_logical_operator("&&") {
            let operator_index = self.index;
            self.consume_logical_operator()?;
            let right = self.parse_comparison()?;
            value = if value != 0.0 && right != 0.0 {
                1.0
            } else {
                0.0
            };
            self.observe(start, Some(operator_index), value);
        }
        Ok(value)
    }

    fn parse_comparison(&mut self) -> Result<f64, NumericEvalError> {
        let start = self.index;
        let left = self.parse_expression()?;
        let operator_index = self.index;
        let Some(operator) = self.consume_comparison_operator_if_present() else {
            return Ok(left);
        };
        let right = self.parse_expression()?;
        let result = match operator.as_str() {
            ">" => left > right,
            ">=" => left >= right,
            "<" => left < right,
            "<=" => left <= right,
            "!=" => left != right,
            "==" => left == right,
            _ => return Err(self.simple_error("未対応の比較演算子です。")),
        };
        let value = if result { 1.0 } else { 0.0 };
        self.observe(start, Some(operator_index), value);
        Ok(value)
    }

    fn parse_expression(&mut self) -> Result<f64, NumericEvalError> {
        let start = self.index;
        let mut value = self.parse_term()?;
        while self.peek_operator('+') || self.peek_operator('-') {
            let operator_index = self.index;
            let operator = self.consume_operator()?;
            let right = self.parse_term()?;
            value = if operator == '+' {
                value + right
            } else {
                value - right
            };
            self.observe(start, Some(operator_index), value);
        }
        Ok(value)
    }

    fn parse_term(&mut self) -> Result<f64, NumericEvalError> {
        let start = self.index;
        let mut value = self.parse_factor()?;
        while self.peek_operator('*') || self.peek_operator('/') {
            let operator_index = self.index;
            let operator = self.consume_operator()?;
            let right = self.parse_factor()?;
            if operator == '/' && right == 0.0 {
                return Err(self.simple_error("0で割ることはできません。"));
            }
            value = if operator == '*' {
                value * right
            } else {
                value / right
            };
            self.observe(start, Some(operator_index), value);
        }
        Ok(value)
    }

    fn parse_factor(&mut self) -> Result<f64, NumericEvalError> {
        let start = self.index;
        let Some(token) = self.consume() else {
            return Err(self.simple_error("式が途中で終わっています。"));
        };
        let operator = (OBSERVE && matches!(token, Token::Operator('+' | '-'))).then_some(start);
        let value = match token {
            Token::Number(value) => Ok(value),
            Token::Reference {
                element_id,
                property,
            } => {
                let resolved = self
                    .resolved_references
                    .as_ref()
                    .and_then(|references| references.get(self.resolved_reference_index))
                    .cloned();
                self.resolved_reference_index += 1;
                self.reference_value(
                    resolved
                        .as_ref()
                        .map_or(&element_id, |reference| &reference.element_id),
                    resolved
                        .as_ref()
                        .and_then(|reference| reference.property.as_deref())
                        .unwrap_or(&property),
                    resolved
                        .as_ref()
                        .and_then(|reference| reference.stage_path.as_deref()),
                )
            }
            Token::LocalVariable(variable_id) => self.local_variable_value(&variable_id),
            Token::Element(name) if self.local_variables.contains_key(&name) => {
                self.local_variable_value(&name)
            }
            Token::Function(name) => self.parse_function_call(&name),
            Token::Operator('+') => self.parse_factor(),
            Token::Operator('-') => Ok(-self.parse_factor()?),
            Token::LeftParen => {
                let value = self.parse_logical_or()?;
                if self.consume() != Some(Token::RightParen) {
                    return Err(self.simple_error("閉じ括弧がありません。"));
                }
                Ok(value)
            }
            _ => Err(self.simple_error("数値、参照、または括弧が必要です。")),
        }?;
        self.observe(start, operator, value);
        Ok(value)
    }

    #[inline]
    fn observe(&mut self, start: usize, operator: Option<usize>, value: f64) {
        if OBSERVE {
            if let Some(observation) = &mut self.observation {
                observation.reduction(start, self.index, operator, value);
            }
        }
    }

    fn reference_value(
        &self,
        element_id: &str,
        property: &str,
        stage_path: Option<&[String]>,
    ) -> Result<f64, NumericEvalError> {
        if let Some(parameter_path) = property.strip_prefix("params.") {
            return self.parameter_reference_value(element_id, parameter_path);
        }
        let geometry = match stage_path {
            None => self.state.computed_geometry.get(element_id),
            Some(path) if path.is_empty() || (path.len() == 1 && path[0] == "final") => {
                self.state.computed_geometry.get(element_id)
            }
            Some(path) if path.len() == 1 && path[0] == "base" => {
                self.state.base_transformation_geometry.get(element_id)
            }
            Some(path) => self.state.transformation_stage_geometry.get(&format!(
                "{}\u{0}*\u{0}{}",
                element_id,
                path.join(".")
            )),
        }
        .ok_or_else(|| self.dependency_error(element_id))?;
        let measured_value = computed_reference_value(geometry, property);
        measured_value.ok_or_else(|| NumericEvalError {
            dependency_id: element_id.to_owned(),
            dependency_name: find_element_name(self.state, element_id),
            message: format!(
                "{} が見つからないため、数値式を評価できません。",
                find_element_name(self.state, element_id).unwrap_or_else(|| element_id.to_owned())
            ),
        })
    }

    fn parameter_reference_value(
        &self,
        element_id: &str,
        parameter_path: &str,
    ) -> Result<f64, NumericEvalError> {
        let element = self
            .state
            .elements_by_id
            .get(element_id)
            .and_then(|index| self.state.elements.get(*index))
            .ok_or_else(|| self.dependency_error(element_id))?;
        if let Some((anchor_key, axis)) = parameter_path.rsplit_once('.') {
            if matches!(axis, "x" | "y") {
                if let Some(anchor) = parameter_value(element, anchor_key) {
                    return self.point_anchor_axis_value(anchor, axis);
                }
            }
        }
        let value = parameter_value(element, parameter_path)
            .ok_or_else(|| self.dependency_error(element_id))?;
        numeric_value(
            value,
            self.state,
            self.element,
            self.local_variables,
            self.local_variable_names,
        )
    }

    fn point_anchor_axis_value(&self, anchor: &Value, axis: &str) -> Result<f64, NumericEvalError> {
        match anchor.get("mode").and_then(Value::as_str) {
            Some("coordinate") => {
                let value = anchor
                    .get(axis)
                    .ok_or_else(|| self.simple_error("座標が未定義です。"))?;
                numeric_value(
                    value,
                    self.state,
                    self.element,
                    self.local_variables,
                    self.local_variable_names,
                )
            }
            Some("reference") => {
                let point_id = anchor
                    .get("pointId")
                    .and_then(Value::as_str)
                    .ok_or_else(|| self.simple_error("参照点が未定義です。"))?;
                let point = self.point_value(point_id)?;
                Ok(if axis == "x" { point.x } else { point.y })
            }
            Some("derived") => {
                let element_id = anchor
                    .get("elementId")
                    .and_then(Value::as_str)
                    .ok_or_else(|| self.simple_error("参照要素が未定義です。"))?;
                let point_key = anchor
                    .get("pointKey")
                    .and_then(Value::as_str)
                    .ok_or_else(|| self.simple_error("参照点が未定義です。"))?;
                let point = self.point_value(&format!("{element_id}:{point_key}"))?;
                Ok(if axis == "x" { point.x } else { point.y })
            }
            _ => Err(self.simple_error("点設定ではありません。")),
        }
    }

    fn local_variable_value(&self, variable_id: &str) -> Result<f64, NumericEvalError> {
        self.local_variables
            .get(variable_id)
            .copied()
            .ok_or_else(|| NumericEvalError {
                dependency_id: variable_id.to_owned(),
                dependency_name: self.local_variable_names.get(variable_id).cloned(),
                message: format!(
                    "{} はこの要素内に存在しません。または参照可能な変数に存在しません。",
                    self.local_variable_names
                        .get(variable_id)
                        .cloned()
                        .unwrap_or_else(|| variable_id.to_owned())
                ),
            })
    }

    fn parse_function_call(&mut self, name: &str) -> Result<f64, NumericEvalError> {
        if self.consume() != Some(Token::LeftParen) {
            return Err(self.simple_error("関数の開始括弧がありません。"));
        }

        if name == "sqrt" {
            let value = self.parse_logical_or()?;
            if self.consume() != Some(Token::RightParen) {
                return Err(self.simple_error("閉じ括弧がありません。"));
            }
            if value < 0.0 {
                return Err(self.simple_error("sqrt の引数は0以上である必要があります。"));
            }
            return Ok(value.sqrt());
        }

        let mut args = Vec::new();
        loop {
            match self.consume() {
                Some(Token::Element(id)) => args.push(id),
                _ => return Err(self.simple_error("関数の引数には要素名または要素IDが必要です。")),
            }
            match self.consume() {
                Some(Token::RightParen) => break,
                Some(Token::Comma) => {}
                _ => return Err(self.simple_error("関数の引数はカンマで区切ってください。")),
            }
        }

        let require_count = |expected: usize| {
            if args.len() == expected {
                Ok(())
            } else {
                Err(self.simple_error(&format!("{name} の引数は {expected} 個必要です。")))
            }
        };

        if name == "distance" {
            require_count(2)?;
            let point1 = self.point_value(&args[0])?;
            let point2 = self.point_value(&args[1])?;
            return Ok((point2.x - point1.x).hypot(point2.y - point1.y));
        }
        if name == "angle" {
            require_count(2)?;
            let point1 = self.point_value(&args[0])?;
            let point2 = self.point_value(&args[1])?;
            return Ok(normalize_degrees(
                (point2.y - point1.y)
                    .atan2(point2.x - point1.x)
                    .to_degrees(),
            ));
        }

        require_count(2)?;
        let point = self.point_value(&args[0])?;
        let line = self
            .state
            .computed_geometry
            .get(&args[1])
            .ok_or_else(|| self.dependency_error(&args[1]))?;
        if line.get("kind").and_then(Value::as_str) != Some("line") {
            return Err(self.dependency_error(&args[1]));
        }
        let start = line
            .get("start")
            .and_then(point_from_value)
            .ok_or_else(|| self.dependency_error(&args[1]))?;
        let end = line
            .get("end")
            .and_then(point_from_value)
            .ok_or_else(|| self.dependency_error(&args[1]))?;
        line_distance_geometry_kernel(
            StructuralPoint {
                x: point.x,
                y: point.y,
            },
            StructuralPoint {
                x: start.x,
                y: start.y,
            },
            StructuralPoint { x: end.x, y: end.y },
        )
        .ok_or_else(|| {
            self.simple_error(&format!(
                "{} は長さ0のため点線距離を計算できません。",
                line.get("name").and_then(Value::as_str).unwrap_or(&args[1])
            ))
        })
    }

    /// `expression_id` is ambiguous by construction: it may be a plain
    /// (possibly forGroup-generated) element id, or a derived-point
    /// reference `"<elementId>:<pointKey>"` built by `pointAnchorExpression`
    /// (`src/geometry/numericExpressions.ts`) - and a forGroup-generated id
    /// itself contains a colon (`"<templateId>@<forGroupId>:<index>"`), so a
    /// naive first-colon split mistakes the generated id's own colon for the
    /// derived-point-key separator. Resolving this by trying a direct,
    /// whole-string `computed_geometry` lookup first - rather than guessing
    /// from the string shape - sidesteps the ambiguity entirely: a complete
    /// generated id (with no derived-point suffix) is always a hit here,
    /// since forGroup expansion stores geometry under exactly that key. Only
    /// when that direct lookup misses does this fall back to treating the
    /// text after the *last* colon as a derived-point key, which also
    /// correctly separates a derived-point key from a generated id's own
    /// colon(s) when both are present (arbitrarily nested).
    fn point_value(&self, expression_id: &str) -> Result<Point, NumericEvalError> {
        if let Some(geometry) = self.state.computed_geometry.get(expression_id) {
            return point_from_geometry(geometry)
                .ok_or_else(|| self.dependency_error(expression_id));
        }
        let Some((source_id, point_key)) = expression_id.rsplit_once(':') else {
            return Err(self.dependency_error(expression_id));
        };
        let geometry = self
            .state
            .computed_geometry
            .get(source_id)
            .ok_or_else(|| self.dependency_error(source_id))?;
        resolve_derived_point(geometry, point_key, self.state)
            .ok_or_else(|| self.dependency_error(source_id))
    }

    fn dependency_error(&self, element_id: &str) -> NumericEvalError {
        let dependency_name = find_element_name(self.state, element_id);
        NumericEvalError {
            dependency_id: element_id.to_owned(),
            dependency_name: dependency_name.clone(),
            message: format!(
                "{} が見つからないため、数値式を評価できません。",
                dependency_name.unwrap_or_else(|| element_id.to_owned())
            ),
        }
    }

    fn simple_error(&self, message: &str) -> NumericEvalError {
        NumericEvalError {
            dependency_id: self.expression.to_owned(),
            dependency_name: None,
            message: message.to_owned(),
        }
    }

    fn peek_operator(&self, operator: char) -> bool {
        self.tokens.get(self.index) == Some(&Token::Operator(operator))
    }

    fn consume_operator(&mut self) -> Result<char, NumericEvalError> {
        match self.consume() {
            Some(Token::Operator(operator)) => Ok(operator),
            _ => Err(self.simple_error("演算子が必要です。")),
        }
    }

    fn consume_comparison_operator_if_present(&mut self) -> Option<String> {
        match self.tokens.get(self.index) {
            Some(Token::ComparisonOperator(operator)) => {
                self.index += 1;
                Some(operator.clone())
            }
            _ => None,
        }
    }

    fn peek_logical_operator(&self, operator: &str) -> bool {
        matches!(
            self.tokens.get(self.index),
            Some(Token::LogicalOperator(value)) if value == operator
        )
    }

    fn consume_logical_operator(&mut self) -> Result<String, NumericEvalError> {
        match self.consume() {
            Some(Token::LogicalOperator(operator)) => Ok(operator),
            _ => Err(self.simple_error("論理演算子が必要です。")),
        }
    }

    fn consume(&mut self) -> Option<Token> {
        let token = self.tokens.get(self.index).cloned();
        self.index += 1;
        token
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::collections::HashSet;

    fn empty_evaluation_state() -> EvaluationState {
        EvaluationState {
            generated_read_availability: Default::default(),
            actual_reads: Default::default(),
            local_loop_inspection: None,
            effective_style: Default::default(),
            elements: Vec::new(),
            elements_by_id: HashMap::new(),
            drawing_modifiers: Value::Null,
            group_states: HashMap::new(),
            computed_geometry: HashMap::new(),
            mirror_copy_previews: HashMap::new(),
            mirror_copy_preview_order: Vec::new(),
            base_transformation_geometry: HashMap::new(),
            transformation_stage_geometry: HashMap::new(),
            completed_transformation_recipe_indices: HashSet::new(),
            completed_transformation_targets: HashMap::new(),
            transformation_dependency_plans: None,
            computed_geometry_order: Vec::new(),
            computed_geometry_values: HashMap::new(),
            explicit_none_geometry_values: Default::default(),
            lazy_geometry_value_programs: HashMap::new(),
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

    fn evaluate(
        expression: &str,
        selection: LegacyNumericSelection,
    ) -> Result<(f64, Option<LegacyNumericObservation>), NumericEvalError> {
        numeric_value_with_observation(
            &json!({ "expression": expression }),
            &empty_evaluation_state(),
            &Value::Null,
            &HashMap::from([("縫い".to_owned(), 2.0)]),
            &HashMap::new(),
            selection,
        )
    }

    fn observation(value: f64, consumed: Range<usize>) -> Option<LegacyNumericObservation> {
        Some(LegacyNumericObservation { value, consumed })
    }

    #[test]
    fn observes_exact_left_associative_reductions_in_utf8_bytes() {
        use LegacyNumericSelection::{Consumed, Operator};
        let expression = "@縫い + 3\r\n + 4";
        assert_eq!(
            evaluate(expression, Operator(8..9)).unwrap(),
            (9.0, observation(5.0, 0..11))
        );
        assert_eq!(
            evaluate(expression, Operator(14..15)).unwrap(),
            (9.0, observation(9.0, 0..17))
        );
        assert_eq!(
            evaluate(expression, Consumed(0..11)).unwrap(),
            (9.0, observation(5.0, 0..11))
        );
        assert_eq!(
            evaluate(expression, Consumed(0..17)).unwrap(),
            (9.0, observation(9.0, 0..17))
        );
        for wrong in [
            Operator(4..5),
            Operator(9..10),
            Consumed(0..12),
            Consumed(2..11),
        ] {
            assert_eq!(evaluate(expression, wrong).unwrap(), (9.0, None));
        }
    }

    #[test]
    fn keeps_parentheses_function_and_unary_reductions_distinct() {
        use LegacyNumericSelection::{Consumed, Operator};
        let expression = "-sqrt((2 + 7)) * 4";
        for (selection, expected, range) in [
            (Consumed(0..18), -12.0, 0..18),
            (Consumed(6..13), 9.0, 6..13),
            (Consumed(7..12), 9.0, 7..12),
            (Consumed(1..14), 3.0, 1..14),
            (Operator(0..1), -3.0, 0..14),
            (Operator(9..10), 9.0, 7..12),
        ] {
            assert_eq!(
                evaluate(expression, selection).unwrap(),
                (-12.0, observation(expected, range))
            );
        }
    }

    #[test]
    fn later_legacy_failure_never_returns_an_earlier_observation() {
        use LegacyNumericSelection::Operator;
        for source in ["2 + 3 + 1 / 0", "2 + 3 4", "2 + 3 || @missing", "@縫い + &"] {
            assert!(evaluate(source, Operator(2..3)).is_err(), "{source}");
        }
    }

    #[test]
    fn disabled_tokenizer_and_parser_do_not_collect_spans_or_values() {
        use LegacyNumericSelection::Operator;
        let expression = "2 + 3 + 4";
        let mut obs = Observation::new(expression, Operator(2..3)).unwrap();
        let tokens = tokenize_internal::<false>(expression, Some(&mut obs)).unwrap();
        assert_eq!(obs.token_count, 0);
        assert_eq!(obs.operator_token_spans.as_ref().unwrap().capacity(), 0);
        assert!(obs.matched_start.is_none());
        assert!(obs.matched_end.is_none());
        let state = empty_evaluation_state();
        let names = HashMap::new();
        let variables = HashMap::new();
        let mut parser = Parser::<false>::new(
            expression,
            tokens,
            &state,
            &Value::Null,
            &variables,
            &names,
            None,
            Some(obs),
        );
        assert_eq!(parser.parse().unwrap(), 9.0);
        assert!(parser.observation.unwrap().captured.is_none());
    }

    #[test]
    fn observation_budget_does_not_change_evaluation() {
        use LegacyNumericSelection::Operator;
        let source = "1+".repeat(MAX_OBSERVATION_TOKENS / 2) + "1";
        assert_eq!(evaluate(&source, Operator(1..2)).unwrap(), (10_001.0, None));
        let source = "1+2".to_owned() + &" ".repeat(MAX_OBSERVATION_BYTES);
        assert_eq!(evaluate(&source, Operator(1..2)).unwrap(), (3.0, None));
    }

    #[test]
    fn free_point_observes_only_the_chosen_axis_even_when_roots_are_equal() {
        use super::super::point_evaluators::{
            evaluate_free_point, evaluate_free_point_with_legacy_observation, FreePointAxis,
        };
        let element = json!({
            "id": "p",
            "name": "P",
            "x": { "expression": "2+3+4" },
            "y": { "expression": "1+6+2" },
        });
        let variables = (HashMap::new(), HashMap::new());
        let mut ordinary = empty_evaluation_state();
        evaluate_free_point(&element, &variables, &mut ordinary, None);
        for (axis, expected) in [(FreePointAxis::X, 5.0), (FreePointAxis::Y, 7.0)] {
            let mut observed = empty_evaluation_state();
            assert_eq!(
                evaluate_free_point_with_legacy_observation(
                    &element,
                    &variables,
                    &mut observed,
                    axis,
                    LegacyNumericSelection::Operator(1..2),
                ),
                observation(expected, 0..3),
            );
            let mut root_state = empty_evaluation_state();
            assert_eq!(
                evaluate_free_point_with_legacy_observation(
                    &element,
                    &variables,
                    &mut root_state,
                    axis,
                    LegacyNumericSelection::Operator(3..4),
                ),
                observation(9.0, 0..5),
            );
            assert_eq!(observed.computed_geometry, ordinary.computed_geometry);
            assert_eq!(observed.computed_geometry["p"]["x"].as_f64(), Some(9.0));
            assert_eq!(observed.computed_geometry["p"]["y"].as_f64(), Some(9.0));
            assert!(observed.errors.is_empty());
        }
        // A selector that matches only the other slot must not redirect.
        let element = json!({
            "id": "p", "x": { "expression": "2+3" }, "y": { "expression": " 2+3" },
        });
        let mut observed = empty_evaluation_state();
        assert_eq!(
            evaluate_free_point_with_legacy_observation(
                &element,
                &variables,
                &mut observed,
                FreePointAxis::Y,
                LegacyNumericSelection::Consumed(0..3),
            ),
            None,
        );
        assert_eq!(observed.computed_geometry["p"]["y"].as_f64(), Some(5.0));
    }

    #[test]
    fn free_point_discards_observation_if_this_invocation_does_not_commit() {
        use super::super::point_evaluators::{
            evaluate_free_point_with_legacy_observation, FreePointAxis,
        };
        let variables = (HashMap::new(), HashMap::new());
        for (axis, x, y) in [
            (FreePointAxis::X, "2+3", "1/0"),
            (FreePointAxis::Y, "1/0", "2+3"),
        ] {
            let point = json!({
                "id": "p", "x": { "expression": x }, "y": { "expression": y },
            });
            let mut state = empty_evaluation_state();
            let previous = json!({ "kind": "point", "x": -1, "y": -2 });
            state.computed_geometry.insert("p".into(), previous.clone());
            assert_eq!(
                evaluate_free_point_with_legacy_observation(
                    &point,
                    &variables,
                    &mut state,
                    axis,
                    LegacyNumericSelection::Consumed(0..3),
                ),
                None,
            );
            assert_eq!(state.computed_geometry.get("p"), Some(&previous));
            assert_eq!(state.errors.len(), 1);
        }
    }

    #[test]
    fn exposes_canonical_endpoint_and_radial_angles() {
        let line = json!({
            "kind": "line",
            "start": {"x": 0.0, "y": 0.0},
            "end": {"x": 10.0, "y": 0.0},
            "length": 10.0
        });
        assert_eq!(computed_reference_value(&line, "startAngleDeg"), Some(0.0));
        assert_eq!(computed_reference_value(&line, "endAngleDeg"), Some(180.0));
        assert_eq!(
            computed_reference_value(&line, "startTangentAngleDeg"),
            None
        );

        let arc = json!({
            "kind": "arcLine",
            "center": {"x": 0.0, "y": 0.0},
            "start": {"x": 10.0, "y": 0.0},
            "end": {"x": 0.0, "y": 10.0},
            "radius": 10.0,
            "startAngleDeg": 0.0,
            "endAngleDeg": 90.0,
            "sweepAngleDeg": 90.0,
            "length": 15.0
        });
        assert_eq!(computed_reference_value(&arc, "startAngleDeg"), Some(90.0));
        assert_eq!(computed_reference_value(&arc, "endAngleDeg"), Some(0.0));
        assert_eq!(
            computed_reference_value(&arc, "startRadiusAngleDeg"),
            Some(0.0)
        );
        assert_eq!(
            computed_reference_value(&arc, "endRadiusAngleDeg"),
            Some(90.0)
        );
        assert_eq!(computed_reference_value(&arc, "sweepAngleDeg"), Some(90.0));
    }

    #[test]
    fn skips_degenerate_polyline_and_bezier_material() {
        let polyline = json!({
            "kind": "polyline",
            "segments": [
                {"kind": "line", "start": {"x": 0.0, "y": 0.0}, "end": {"x": 0.0, "y": 0.0}},
                {"kind": "line", "start": {"x": 0.0, "y": 0.0}, "end": {"x": 0.0, "y": 1.0}},
                {"kind": "line", "start": {"x": 0.0, "y": 1.0}, "end": {"x": 0.0, "y": 0.0}}
            ],
            "length": 2.0
        });
        assert_eq!(
            computed_reference_value(&polyline, "startAngleDeg"),
            Some(90.0)
        );
        assert_eq!(
            computed_reference_value(&polyline, "endAngleDeg"),
            Some(90.0)
        );

        let bezier = json!({
            "kind": "bezierCurve",
            "segments": [
                {
                    "start": {"x": 0.0, "y": 0.0},
                    "control1": {"x": 0.0, "y": 0.0},
                    "control2": {"x": 0.0, "y": 0.0},
                    "end": {"x": 0.0, "y": 0.0}
                },
                {
                    "start": {"x": 0.0, "y": 0.0},
                    "control1": {"x": 0.0, "y": 0.0},
                    "control2": {"x": 1.0, "y": 1.0},
                    "end": {"x": 2.0, "y": 2.0}
                },
                {
                    "start": {"x": 2.0, "y": 2.0},
                    "control1": {"x": 2.0, "y": 2.0},
                    "control2": {"x": 2.0, "y": 2.0},
                    "end": {"x": 2.0, "y": 2.0}
                }
            ],
            "length": 2.82842712474619
        });
        assert_eq!(
            computed_reference_value(&bezier, "startAngleDeg"),
            Some(45.0)
        );
        assert_eq!(
            computed_reference_value(&bezier, "endAngleDeg"),
            Some(225.0)
        );
        assert_eq!(
            computed_reference_value(&bezier, "startHandleLength"),
            Some(0.0)
        );
        assert_eq!(
            computed_reference_value(&bezier, "startHandleAngleDeg"),
            None
        );
        assert_eq!(
            computed_reference_value(&bezier, "endHandleLength"),
            Some(0.0)
        );
        assert_eq!(computed_reference_value(&bezier, "endHandleAngleDeg"), None);
    }

    #[test]
    fn bezier_endpoint_handle_angle_payload_keys_are_not_public_aliases() {
        let bezier = json!({
            "kind": "bezierCurve",
            "length": 10,
            "segments": [{
                "start": {"x": 0.0, "y": 0.0},
                "control1": {"x": 3.0, "y": 0.0},
                "control2": {"x": 7.0, "y": 0.0},
                "end": {"x": 10.0, "y": 0.0}
            }]
        });
        for property in ["startHandleAngleDeg", "endHandleAngleDeg"] {
            assert_eq!(computed_reference_value(&bezier, property), None);
        }
        for (property, expected) in [
            ("startAngleDeg", 0.0),
            ("endAngleDeg", 180.0),
            ("startHandleLength", 3.0),
            ("endHandleLength", 3.0),
            ("length", 10.0),
        ] {
            assert_eq!(computed_reference_value(&bezier, property), Some(expected));
        }
        let collapsed = json!({
            "kind": "bezierCurve", "length": 0,
            "segments": [{
                "start": {"x": 0.0, "y": 0.0}, "control1": {"x": 0.0, "y": 0.0},
                "control2": {"x": 0.0, "y": 0.0}, "end": {"x": 0.0, "y": 0.0}
            }]
        });
        assert_eq!(computed_reference_value(&collapsed, "startAngleDeg"), None);
        assert_eq!(computed_reference_value(&collapsed, "endAngleDeg"), None);
    }

    #[test]
    fn exposes_current_bezier_intermediate_handle_geometry_and_degeneracy() {
        let bezier = json!({
            "kind": "bezierCurve",
            "segments": [
                {
                    "start": {"x": 0.0, "y": 0.0},
                    "control1": {"x": 2.0, "y": 0.0},
                    "control2": {"x": 8.0, "y": 0.0},
                    "end": {"x": 10.0, "y": 0.0}
                },
                {
                    "start": {"x": 10.0, "y": 0.0},
                    "control1": {"x": 12.0, "y": 0.0},
                    "control2": {"x": 18.0, "y": 0.0},
                    "end": {"x": 20.0, "y": 0.0}
                }
            ],
            "length": 20.0
        });
        assert_eq!(
            computed_reference_value(&bezier, "intermediatePoints[1].x"),
            Some(10.0)
        );
        assert_eq!(
            computed_reference_value(&bezier, "intermediatePoints[1].y"),
            Some(0.0)
        );
        assert_eq!(
            computed_reference_value(&bezier, "intermediatePoints[1].incomingHandleAngleDeg"),
            Some(180.0)
        );
        assert_eq!(
            computed_reference_value(&bezier, "intermediatePoints[1].incomingHandleLength"),
            Some(2.0)
        );
        assert_eq!(
            computed_reference_value(&bezier, "intermediatePoints[1].outgoingHandleAngleDeg"),
            Some(0.0)
        );
        assert_eq!(
            computed_reference_value(&bezier, "intermediatePoints[1].outgoingHandleLength"),
            Some(2.0)
        );

        let incoming_zero = json!({
            "kind": "bezierCurve",
            "segments": [
                {
                    "start": {"x": 0.0, "y": 0.0},
                    "control1": {"x": 2.0, "y": 0.0},
                    "control2": {"x": 10.0, "y": 0.0},
                    "end": {"x": 10.0, "y": 0.0}
                },
                {
                    "start": {"x": 10.0, "y": 0.0},
                    "control1": {"x": 10.0, "y": 3.0},
                    "control2": {"x": 18.0, "y": 0.0},
                    "end": {"x": 20.0, "y": 0.0}
                }
            ]
        });
        assert_eq!(
            computed_reference_value(
                &incoming_zero,
                "intermediatePoints[1].incomingHandleAngleDeg"
            ),
            Some(270.0)
        );
        assert_eq!(
            computed_reference_value(
                &incoming_zero,
                "intermediatePoints[1].outgoingHandleAngleDeg"
            ),
            Some(90.0)
        );
        assert_eq!(
            computed_reference_value(&incoming_zero, "intermediatePoints[1].incomingHandleLength"),
            Some(0.0)
        );

        let outgoing_zero = json!({
            "kind": "bezierCurve",
            "segments": [
                {
                    "start": {"x": 0.0, "y": 0.0},
                    "control1": {"x": 2.0, "y": 0.0},
                    "control2": {"x": 8.0, "y": 0.0},
                    "end": {"x": 10.0, "y": 0.0}
                },
                {
                    "start": {"x": 10.0, "y": 0.0},
                    "control1": {"x": 10.0, "y": 0.0},
                    "control2": {"x": 18.0, "y": 0.0},
                    "end": {"x": 20.0, "y": 0.0}
                }
            ]
        });
        assert_eq!(
            computed_reference_value(
                &outgoing_zero,
                "intermediatePoints[1].incomingHandleAngleDeg"
            ),
            Some(180.0)
        );
        assert_eq!(
            computed_reference_value(
                &outgoing_zero,
                "intermediatePoints[1].outgoingHandleAngleDeg"
            ),
            Some(0.0)
        );
        assert_eq!(
            computed_reference_value(&outgoing_zero, "intermediatePoints[1].outgoingHandleLength"),
            Some(0.0)
        );

        let both_zero = json!({
            "kind": "bezierCurve",
            "segments": [
                {
                    "start": {"x": 0.0, "y": 0.0},
                    "control1": {"x": 1.0, "y": 0.0},
                    "control2": {"x": 10.0, "y": 0.0},
                    "end": {"x": 10.0, "y": 0.0}
                },
                {
                    "start": {"x": 10.0, "y": 0.0},
                    "control1": {"x": 10.0, "y": 0.0},
                    "control2": {"x": 19.0, "y": 0.0},
                    "end": {"x": 20.0, "y": 0.0}
                }
            ]
        });
        assert_eq!(
            computed_reference_value(&both_zero, "intermediatePoints[1].incomingHandleLength"),
            Some(0.0)
        );
        assert_eq!(
            computed_reference_value(&both_zero, "intermediatePoints[1].outgoingHandleLength"),
            Some(0.0)
        );
        assert_eq!(
            computed_reference_value(&both_zero, "intermediatePoints[1].incomingHandleAngleDeg"),
            None
        );
        assert_eq!(
            computed_reference_value(&both_zero, "intermediatePoints[1].outgoingHandleAngleDeg"),
            None
        );
        assert_eq!(
            computed_reference_value(&bezier, "intermediatePoints[0].x"),
            None
        );
        assert_eq!(
            computed_reference_value(&bezier, "intermediatePoints[1].tangentAngleDeg"),
            None
        );
    }
}
