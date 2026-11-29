use super::payload::{
    validate_svg_payload, OutputDrawable, OutputFill, OutputPathSegment, OutputPoint, OutputStroke,
    ResolvedSvgOutputPayload,
};
const OUTPUT_TEXT_FONT_FAMILY: &str = "HeiseiKakuGo-W5";

fn svg_number(value: f64) -> String {
    let rounded = (value * 1000.0).round() / 1000.0;
    if (rounded - rounded.round()).abs() < 0.000_5 {
        format!("{rounded:.0}")
    } else {
        format!("{rounded:.3}")
            .trim_end_matches('0')
            .trim_end_matches('.')
            .to_owned()
    }
}

fn svg_point(point: OutputPoint, payload: &ResolvedSvgOutputPayload) -> (String, String) {
    (
        svg_number(point.x - payload.content_origin.x),
        svg_number(payload.height_mm - (point.y - payload.content_origin.y)),
    )
}

fn path_data(segment: &OutputPathSegment, payload: &ResolvedSvgOutputPayload) -> Option<String> {
    match segment {
        OutputPathSegment::Line { start, end } => {
            let (x1, y1) = svg_point(*start, payload);
            let (x2, y2) = svg_point(*end, payload);
            Some(format!("M {x1} {y1} L {x2} {y2}"))
        }
        OutputPathSegment::Bezier {
            start,
            control1,
            control2,
            end,
        } => {
            let (x1, y1) = svg_point(*start, payload);
            let (c1x, c1y) = svg_point(*control1, payload);
            let (c2x, c2y) = svg_point(*control2, payload);
            let (x2, y2) = svg_point(*end, payload);
            Some(format!("M {x1} {y1} C {c1x} {c1y} {c2x} {c2y} {x2} {y2}"))
        }
        OutputPathSegment::Arc {
            center,
            radius,
            start_angle_deg,
            sweep_angle_deg,
        } => {
            let count = (sweep_angle_deg.abs() / 180.0).ceil().max(1.0) as usize;
            let delta = sweep_angle_deg / count as f64;
            let mut data = String::new();
            for index in 0..count {
                let start_angle = (start_angle_deg + index as f64 * delta).to_radians();
                let end_angle = (start_angle_deg + (index + 1) as f64 * delta).to_radians();
                let start = OutputPoint {
                    x: center.x + radius * start_angle.cos(),
                    y: center.y + radius * start_angle.sin(),
                };
                let end = OutputPoint {
                    x: center.x + radius * end_angle.cos(),
                    y: center.y + radius * end_angle.sin(),
                };
                let (x1, y1) = svg_point(start, payload);
                let (x2, y2) = svg_point(end, payload);
                let large_arc = if delta.abs() > 180.0 { 1 } else { 0 };
                let sweep = if *sweep_angle_deg < 0.0 { 1 } else { 0 };
                if index == 0 {
                    data.push_str(&format!("M {x1} {y1} "));
                }
                data.push_str(&format!(
                    "A {} {} 0 {large_arc} {sweep} {x2} {y2} ",
                    svg_number(*radius),
                    svg_number(*radius)
                ));
            }
            Some(data.trim_end().to_owned())
        }
    }
}

fn polyline_path_data(
    segments: &[OutputPathSegment],
    payload: &ResolvedSvgOutputPayload,
) -> Option<String> {
    let OutputPathSegment::Line { start, .. } = segments.first()? else {
        return None;
    };
    let (start_x, start_y) = svg_point(*start, payload);
    let mut data = format!("M {start_x} {start_y}");
    for segment in segments {
        let OutputPathSegment::Line { end, .. } = segment else {
            return None;
        };
        let (x, y) = svg_point(*end, payload);
        data.push_str(&format!(" L {x} {y}"));
    }
    Some(data)
}

fn escape_xml(value: &str) -> String {
    value
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

fn dash_attributes(stroke: &OutputStroke) -> String {
    match stroke.style.as_str() {
        "solid" => String::new(),
        "dashed" => r#" stroke-dasharray="4 3""#.to_owned(),
        "dotted" => r#" stroke-dasharray="1 2""#.to_owned(),
        _ => String::new(),
    }
}

fn fill_attributes(fill: Option<&OutputFill>) -> String {
    fill.map_or_else(
        || r#"fill="none""#.to_owned(),
        |fill| {
            format!(
                r#"fill="{}" fill-opacity="{}""#,
                escape_xml(&fill.color_hex),
                svg_number(fill.opacity)
            )
        },
    )
}

fn push_path_data(svg: &mut String, data: &str, stroke: &OutputStroke, fill: Option<&OutputFill>) {
    if stroke.width_mm == 0.0 {
        if let Some(fill) = fill {
            push_fill_path_data(svg, data, fill);
        }
        return;
    }
    let fill_attributes = fill_attributes(fill);
    svg.push_str(&format!(
        r##"    <path d="{data}" {fill_attributes} stroke="{}" stroke-width="{}" stroke-linecap="round" stroke-linejoin="round"{} />"##,
        escape_xml(&stroke.color_hex),
        svg_number(stroke.width_mm),
        dash_attributes(stroke)
    ));
    svg.push('\n');
}

fn push_fill_path_data(svg: &mut String, data: &str, fill: &OutputFill) {
    svg.push_str(&format!(
        r##"    <path d="{data}" {} stroke="none" />"##,
        fill_attributes(Some(fill))
    ));
    svg.push('\n');
}

fn push_path(
    svg: &mut String,
    segment: &OutputPathSegment,
    stroke: &OutputStroke,
    fill: Option<&super::payload::OutputFill>,
    payload: &ResolvedSvgOutputPayload,
) {
    if let Some(data) = path_data(segment, payload) {
        push_path_data(svg, &data, stroke, fill);
    }
}

fn path_continuation(data: &str) -> &str {
    data.splitn(4, ' ').nth(3).unwrap_or(data)
}

fn closed_segmented_path_data(
    segments: &[OutputPathSegment],
    payload: &ResolvedSvgOutputPayload,
) -> Option<String> {
    let mut data = String::new();
    for segment in segments {
        let segment_data = path_data(segment, payload)?;
        if data.is_empty() {
            data.push_str(&segment_data);
        } else {
            data.push(' ');
            data.push_str(path_continuation(&segment_data));
        }
    }
    if data.is_empty() {
        return None;
    }
    data.push_str(" Z");
    Some(data)
}

fn push_drawable(svg: &mut String, drawable: &OutputDrawable, payload: &ResolvedSvgOutputPayload) {
    match drawable {
        OutputDrawable::Line {
            start,
            end,
            stroke,
            fill,
            ..
        } => push_path(
            svg,
            &OutputPathSegment::Line {
                start: *start,
                end: *end,
            },
            stroke,
            fill.as_ref(),
            payload,
        ),
        OutputDrawable::Bezier {
            start,
            control1,
            control2,
            end,
            stroke,
            fill,
            ..
        } => push_path(
            svg,
            &OutputPathSegment::Bezier {
                start: *start,
                control1: *control1,
                control2: *control2,
                end: *end,
            },
            stroke,
            fill.as_ref(),
            payload,
        ),
        OutputDrawable::Arc {
            center,
            radius,
            start_angle_deg,
            sweep_angle_deg,
            stroke,
            fill,
            ..
        } => push_path(
            svg,
            &OutputPathSegment::Arc {
                center: *center,
                radius: *radius,
                start_angle_deg: *start_angle_deg,
                sweep_angle_deg: *sweep_angle_deg,
            },
            stroke,
            fill.as_ref(),
            payload,
        ),
        OutputDrawable::OffsetLine {
            segments,
            stroke,
            fill,
            ..
        }
        | OutputDrawable::JoinedPath {
            segments,
            stroke,
            fill,
            ..
        } => {
            if let Some(fill) = fill {
                if let Some(data) = closed_segmented_path_data(segments, payload) {
                    push_fill_path_data(svg, &data, fill);
                }
            }
            for segment in segments {
                push_path(svg, segment, stroke, None, payload);
            }
        }
        OutputDrawable::Polyline {
            segments,
            closed,
            stroke,
            fill,
            ..
        } => {
            let Some(mut data) = polyline_path_data(segments, payload) else {
                return;
            };
            if *closed {
                data.push_str(" Z");
            }
            if !data.is_empty() {
                push_path_data(svg, &data, stroke, fill.as_ref());
            }
        }
        OutputDrawable::Text {
            text,
            anchor,
            font_size_mm,
            line_widths_mm,
            line_advances_mm,
            line_cluster_lengths,
            line_height_mm,
            rotation_deg,
            mirror_x,
            color_hex,
            ..
        } => {
            let (x, y) = svg_point(*anchor, payload);
            let mirror = if *mirror_x { -1 } else { 1 };
            // SVG glyphs already use Y-down local coordinates. Reflect the
            // drafting anchor and rotation, but keep glyph ascent above the
            // baseline and advance subsequent baselines downward.
            svg.push_str(&format!(
                r##"    <text x="0" y="0" font-size="{}" fill="{}" font-family="{OUTPUT_TEXT_FONT_FAMILY}" dominant-baseline="alphabetic" xml:space="preserve" transform="translate({x} {y}) rotate({} 0 0) scale({mirror} 1)">"##,
                svg_number(*font_size_mm),
                escape_xml(color_hex),
                svg_number(-*rotation_deg)
            ));
            let normalized_text = text.replace("\r\n", "\n").replace('\r', "\n");
            for (index, (((line, advances), cluster_lengths), _width)) in normalized_text
                .split('\n')
                .zip(line_advances_mm)
                .zip(line_cluster_lengths)
                .zip(line_widths_mm)
                .enumerate()
            {
                let baseline_y = index as f64 * *line_height_mm;
                if cluster_lengths.is_empty() {
                    svg.push_str(&format!(
                        r#"<tspan x="0" y="{}"></tspan>"#,
                        svg_number(baseline_y)
                    ));
                    continue;
                }
                let codepoints = line.chars().collect::<Vec<_>>();
                let mut codepoint_offset = 0;
                let mut start_x = 0.0;
                for cluster_length in cluster_lengths {
                    let cluster_end = codepoint_offset + *cluster_length;
                    let cluster = codepoints[codepoint_offset..cluster_end]
                        .iter()
                        .collect::<String>();
                    let advance = advances[codepoint_offset..cluster_end].iter().sum::<f64>();
                    let fixed_advance = if advance > 0.0 {
                        format!(
                            r#" textLength="{}" lengthAdjust="spacingAndGlyphs""#,
                            svg_number(advance)
                        )
                    } else {
                        String::new()
                    };
                    svg.push_str(&format!(
                        r#"<tspan x="{}" y="{}"{}>{}</tspan>"#,
                        svg_number(start_x),
                        svg_number(baseline_y),
                        fixed_advance,
                        escape_xml(&cluster)
                    ));
                    start_x += advance;
                    codepoint_offset = cluster_end;
                }
            }
            svg.push_str("</text>\n");
        }
    }
}

pub fn encode_svg(payload: &ResolvedSvgOutputPayload) -> Result<String, String> {
    validate_svg_payload(payload)?;
    let width = svg_number(payload.width_mm);
    let height = svg_number(payload.height_mm);
    let mut svg = String::new();
    svg.push_str(r#"<?xml version="1.0" encoding="UTF-8"?>"#);
    svg.push('\n');
    svg.push_str(&format!(
        r#"<svg xmlns="http://www.w3.org/2000/svg" width="{width}mm" height="{height}mm" viewBox="0 0 {width} {height}">"#
    ));
    svg.push('\n');
    for drawable in &payload.drawables {
        push_drawable(&mut svg, drawable, payload);
    }
    svg.push_str("</svg>\n");
    Ok(svg)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::output::payload::{text_bounds_relative, OutputBounds, OutputStroke};

    fn stroke() -> OutputStroke {
        OutputStroke {
            width_mm: 0.18,
            style: "solid".to_owned(),
            color_hex: "#31322f".to_owned(),
        }
    }

    fn payload() -> ResolvedSvgOutputPayload {
        ResolvedSvgOutputPayload {
            version: 1,
            kind: "svg".to_owned(),
            bounds: OutputBounds {
                min_x: 0.0,
                min_y: 0.0,
                max_x: 100.0,
                max_y: 80.0,
                width: 100.0,
                height: 80.0,
            },
            drawables: vec![OutputDrawable::Line {
                element_id: "line".to_owned(),
                name: "line".to_owned(),
                start: OutputPoint { x: 0.0, y: 0.0 },
                end: OutputPoint { x: 10.0, y: 20.0 },
                stroke: stroke(),
                fill: None,
            }],
            width_mm: 100.0,
            height_mm: 80.0,
            content_origin: OutputPoint { x: 0.0, y: 0.0 },
        }
    }

    #[test]
    fn validates_payload_and_converts_y_axis_at_svg_boundary() {
        let svg = encode_svg(&payload()).expect("svg should build");
        assert!(svg.contains(r#"width="100mm" height="80mm" viewBox="0 0 100 80""#));
        assert!(svg.contains(r#"d="M 0 80 L 10 60""#));
        assert!(svg.contains(r##"stroke="#31322f" stroke-width="0.18""##));
    }

    #[test]
    fn rejects_invalid_payload() {
        let mut invalid = payload();
        invalid.width_mm = 0.0;
        assert!(encode_svg(&invalid).is_err());
    }

    #[test]
    fn emits_closed_polyline_paths() {
        let mut polyline = payload();
        polyline.drawables = vec![OutputDrawable::Polyline {
            element_id: "outline".to_owned(),
            name: "outline".to_owned(),
            segments: vec![
                OutputPathSegment::Line {
                    start: OutputPoint { x: 0.0, y: 0.0 },
                    end: OutputPoint { x: 10.0, y: 0.0 },
                },
                OutputPathSegment::Line {
                    start: OutputPoint { x: 10.0, y: 0.0 },
                    end: OutputPoint { x: 10.0, y: 10.0 },
                },
            ],
            closed: true,
            stroke: stroke(),
            fill: None,
        }];
        let svg = encode_svg(&polyline).expect("polyline SVG should build");
        assert!(svg.contains(r#"d="M 0 80 L 10 80 L 10 70 Z""#));
    }

    #[test]
    fn emits_fill_before_the_existing_stroke() {
        let mut filled = payload();
        filled.drawables = vec![OutputDrawable::Line {
            element_id: "line".to_owned(),
            name: "line".to_owned(),
            start: OutputPoint { x: 0.0, y: 0.0 },
            end: OutputPoint { x: 10.0, y: 20.0 },
            stroke: stroke(),
            fill: Some(super::super::payload::OutputFill {
                color_hex: "#123456".to_owned(),
                opacity: 0.25,
            }),
        }];
        let svg = encode_svg(&filled).expect("filled SVG should build");
        assert!(svg.contains(r##"fill="#123456" fill-opacity="0.25" stroke="#31322f""##));
    }

    #[test]
    fn emits_a_segmented_fill_as_one_closed_path() {
        let mut filled = payload();
        filled.drawables = vec![OutputDrawable::JoinedPath {
            element_id: "joined".to_owned(),
            name: "joined".to_owned(),
            segments: vec![
                OutputPathSegment::Line {
                    start: OutputPoint { x: 0.0, y: 0.0 },
                    end: OutputPoint { x: 10.0, y: 0.0 },
                },
                OutputPathSegment::Line {
                    start: OutputPoint { x: 10.0, y: 0.0 },
                    end: OutputPoint { x: 10.0, y: 10.0 },
                },
            ],
            stroke: stroke(),
            fill: Some(super::super::payload::OutputFill {
                color_hex: "#123456".to_owned(),
                opacity: 0.25,
            }),
        }];
        let svg = encode_svg(&filled).expect("segmented filled SVG should build");
        assert_eq!(svg.matches("<path ").count(), 3);
        assert!(svg.contains(
            r##"d="M 0 80 L 10 80 L 10 70 Z" fill="#123456" fill-opacity="0.25" stroke="none""##
        ));
        assert!(svg.contains(
            r##"d="M 0 80 L 10 80" fill="none" stroke="#31322f" stroke-width="0.18" stroke-linecap="round" stroke-linejoin="round""##
        ));
        assert!(svg.contains(
            r##"d="M 10 80 L 10 70" fill="none" stroke="#31322f" stroke-width="0.18" stroke-linecap="round" stroke-linejoin="round""##
        ));
        let fill_position = svg
            .find(r##"fill="#123456" fill-opacity="0.25" stroke="none""##)
            .expect("fill contour should be emitted");
        let first_stroke_position = svg
            .find(r##"d="M 0 80 L 10 80" fill="none" stroke="#31322f""##)
            .expect("first segment stroke should be emitted");
        let second_stroke_position = svg
            .find(r##"d="M 10 80 L 10 70" fill="none" stroke="#31322f""##)
            .expect("second segment stroke should be emitted");
        assert!(fill_position < first_stroke_position);
        assert!(first_stroke_position < second_stroke_position);
        assert!(svg
            .lines()
            .filter(|line| line.contains(r##"stroke="#31322f""##))
            .all(|line| !line.contains(" Z")));
    }

    #[test]
    fn suppresses_zero_width_strokes_for_simple_and_segmented_svg_paths() {
        let zero_width = OutputStroke {
            width_mm: 0.0,
            ..stroke()
        };
        let fill = super::super::payload::OutputFill {
            color_hex: "#123456".to_owned(),
            opacity: 0.25,
        };
        let segments = vec![
            OutputPathSegment::Line {
                start: OutputPoint { x: 0.0, y: 0.0 },
                end: OutputPoint { x: 10.0, y: 0.0 },
            },
            OutputPathSegment::Line {
                start: OutputPoint { x: 10.0, y: 0.0 },
                end: OutputPoint { x: 10.0, y: 10.0 },
            },
        ];
        let mut filled = payload();
        filled.drawables = vec![
            OutputDrawable::Line {
                element_id: "line".to_owned(),
                name: "line".to_owned(),
                start: OutputPoint { x: 0.0, y: 0.0 },
                end: OutputPoint { x: 10.0, y: 0.0 },
                stroke: zero_width.clone(),
                fill: None,
            },
            OutputDrawable::Bezier {
                element_id: "bezier".to_owned(),
                name: "bezier".to_owned(),
                start: OutputPoint { x: 20.0, y: 0.0 },
                control1: OutputPoint { x: 22.0, y: 5.0 },
                control2: OutputPoint { x: 28.0, y: 5.0 },
                end: OutputPoint { x: 30.0, y: 0.0 },
                stroke: zero_width.clone(),
                fill: None,
            },
            OutputDrawable::Arc {
                element_id: "arc".to_owned(),
                name: "arc".to_owned(),
                center: OutputPoint { x: 40.0, y: 20.0 },
                radius: 5.0,
                start_angle_deg: 0.0,
                sweep_angle_deg: 90.0,
                stroke: zero_width.clone(),
                fill: None,
            },
            OutputDrawable::JoinedPath {
                element_id: "joined-fill".to_owned(),
                name: "joined-fill".to_owned(),
                segments: segments.clone(),
                stroke: zero_width.clone(),
                fill: Some(fill.clone()),
            },
            OutputDrawable::OffsetLine {
                element_id: "offset-fill".to_owned(),
                name: "offset-fill".to_owned(),
                segments: segments.clone(),
                stroke: zero_width.clone(),
                fill: Some(fill.clone()),
            },
            OutputDrawable::Polyline {
                element_id: "polyline-fill".to_owned(),
                name: "polyline-fill".to_owned(),
                segments: segments.clone(),
                closed: true,
                stroke: zero_width.clone(),
                fill: Some(fill),
            },
            OutputDrawable::JoinedPath {
                element_id: "joined-no-paint".to_owned(),
                name: "joined-no-paint".to_owned(),
                segments,
                stroke: zero_width,
                fill: None,
            },
        ];
        let svg = encode_svg(&filled).expect("zero-width SVG paths should build");
        assert_eq!(svg.matches("<path ").count(), 3);
        assert_eq!(
            svg.matches(r##"fill="#123456" fill-opacity="0.25" stroke="none""##)
                .count(),
            3
        );
        assert!(!svg.contains(r##"stroke="#31322f""##));
        assert!(!svg.contains("stroke-width=\"0\""));
        assert!(!svg.contains("joined-no-paint"));
    }

    #[test]
    fn encodes_single_horizontal_and_vertical_zero_width_lines_with_physical_margin() {
        let zero_width = OutputStroke {
            width_mm: 0.0,
            ..stroke()
        };
        let cases = [
            (
                "horizontal",
                OutputBounds {
                    min_x: 0.0,
                    min_y: 0.0,
                    max_x: 10.0,
                    max_y: 0.0,
                    width: 10.0,
                    height: 0.0,
                },
                OutputPoint { x: 0.0, y: 0.0 },
                OutputPoint { x: 10.0, y: 0.0 },
                20.0,
                10.0,
            ),
            (
                "vertical",
                OutputBounds {
                    min_x: 0.0,
                    min_y: 0.0,
                    max_x: 0.0,
                    max_y: 10.0,
                    width: 0.0,
                    height: 10.0,
                },
                OutputPoint { x: 0.0, y: 0.0 },
                OutputPoint { x: 0.0, y: 10.0 },
                10.0,
                20.0,
            ),
        ];

        for (name, bounds, start, end, width_mm, height_mm) in cases {
            let mut output = payload();
            output.bounds = bounds;
            output.width_mm = width_mm;
            output.height_mm = height_mm;
            output.content_origin = OutputPoint { x: -5.0, y: -5.0 };
            output.drawables = vec![OutputDrawable::Line {
                element_id: format!("{name}-zero"),
                name: format!("{name}-zero"),
                start,
                end,
                stroke: zero_width.clone(),
                fill: None,
            }];

            assert_eq!(
                output.bounds.width,
                if name == "horizontal" { 10.0 } else { 0.0 }
            );
            assert_eq!(
                output.bounds.height,
                if name == "horizontal" { 0.0 } else { 10.0 }
            );
            assert!(output.width_mm > 0.0 && output.height_mm > 0.0);
            assert!(validate_svg_payload(&output).is_ok());
            let svg = encode_svg(&output).expect("margined zero-width SVG should encode");
            assert!(svg.contains(&format!(
                r#"width="{}mm" height="{}mm" viewBox="0 0 {} {}""#,
                width_mm, height_mm, width_mm, height_mm
            )));
            assert!(!svg.contains("<path "));
            assert!(!svg.contains("stroke-width="));

            let mut positive_control = output.clone();
            if let OutputDrawable::Line { stroke, .. } = &mut positive_control.drawables[0] {
                stroke.width_mm = 0.18;
            }
            let positive_svg =
                encode_svg(&positive_control).expect("positive-width SVG should encode");
            assert!(positive_svg.contains(r##"stroke="#31322f" stroke-width="0.18""##));
        }

        let mut zero_physical_height = payload();
        zero_physical_height.bounds = OutputBounds {
            min_x: 0.0,
            min_y: 0.0,
            max_x: 10.0,
            max_y: 0.0,
            width: 10.0,
            height: 0.0,
        };
        zero_physical_height.width_mm = 10.0;
        zero_physical_height.height_mm = 0.0;
        zero_physical_height.content_origin = OutputPoint { x: 0.0, y: 0.0 };
        zero_physical_height.drawables = vec![OutputDrawable::Line {
            element_id: "horizontal-zero".to_owned(),
            name: "horizontal-zero".to_owned(),
            start: OutputPoint { x: 0.0, y: 0.0 },
            end: OutputPoint { x: 10.0, y: 0.0 },
            stroke: zero_width,
            fill: None,
        }];
        assert!(encode_svg(&zero_physical_height)
            .expect_err("zero physical SVG height must remain invalid")
            .contains("SVG height"));
    }

    #[test]
    fn preserves_segmented_stroke_topology_and_dash_attributes_with_fill() {
        for (style, dash_attribute) in [
            ("dashed", r##"stroke-dasharray="4 3""##),
            ("dotted", r##"stroke-dasharray="1 2""##),
        ] {
            let mut unfilled = payload();
            unfilled.drawables = vec![OutputDrawable::JoinedPath {
                element_id: "joined".to_owned(),
                name: "joined".to_owned(),
                segments: vec![
                    OutputPathSegment::Line {
                        start: OutputPoint { x: 0.0, y: 0.0 },
                        end: OutputPoint { x: 10.0, y: 0.0 },
                    },
                    OutputPathSegment::Line {
                        start: OutputPoint { x: 10.0, y: 0.0 },
                        end: OutputPoint { x: 10.0, y: 10.0 },
                    },
                ],
                stroke: OutputStroke {
                    style: style.to_owned(),
                    ..stroke()
                },
                fill: None,
            }];
            let mut filled = unfilled.clone();
            if let OutputDrawable::JoinedPath { fill, .. } = &mut filled.drawables[0] {
                *fill = Some(OutputFill {
                    color_hex: "#123456".to_owned(),
                    opacity: 0.25,
                });
            }
            let unfilled_svg = encode_svg(&unfilled).expect("unfilled SVG should build");
            let filled_svg = encode_svg(&filled).expect("filled SVG should build");
            let unfilled_strokes: Vec<_> = unfilled_svg
                .lines()
                .filter(|line| line.contains(r##"fill="none" stroke="#31322f""##))
                .collect();
            let filled_strokes: Vec<_> = filled_svg
                .lines()
                .filter(|line| line.contains(r##"fill="none" stroke="#31322f""##))
                .collect();
            assert_eq!(unfilled_strokes, filled_strokes);
            assert_eq!(filled_svg.matches(dash_attribute).count(), 2);
            assert!(filled_svg
                .lines()
                .filter(|line| line.contains(r##"stroke="#31322f""##))
                .all(|line| !line.contains(" Z")));
        }
    }

    #[test]
    fn emits_exact_text_local_layout_for_multiline_rotated_mirrored_text() {
        let font_size_mm = 4.0;
        let line_height_mm = 4.8;
        let line_widths_mm = vec![4.96, 8.0];
        let line_advances_mm = vec![vec![2.48, 2.48], vec![4.0, 4.0]];
        let relative =
            text_bounds_relative(font_size_mm, &line_widths_mm, line_height_mm, 30.0, true);
        let text_payload = ResolvedSvgOutputPayload {
            version: 1,
            kind: "svg".to_owned(),
            bounds: OutputBounds {
                min_x: 20.0 + relative.min_x,
                min_y: 30.0 + relative.min_y,
                max_x: 20.0 + relative.max_x,
                max_y: 30.0 + relative.max_y,
                width: relative.width,
                height: relative.height,
            },
            drawables: vec![OutputDrawable::Text {
                element_id: "text".to_owned(),
                name: "text".to_owned(),
                text: "AB\n日本".to_owned(),
                anchor: OutputPoint { x: 20.0, y: 30.0 },
                font_size_mm,
                width_mm: 8.0,
                line_widths_mm,
                line_advances_mm,
                line_cluster_lengths: vec![vec![1, 1], vec![1, 1]],
                line_height_mm,
                rotation_deg: 30.0,
                mirror_x: true,
                color_hex: "#31322f".to_owned(),
            }],
            width_mm: 100.0,
            height_mm: 80.0,
            content_origin: OutputPoint { x: 0.0, y: 0.0 },
        };
        let svg = encode_svg(&text_payload).expect("text SVG should build");
        assert!(svg.contains(
            r##"font-family="HeiseiKakuGo-W5" dominant-baseline="alphabetic" xml:space="preserve" transform="translate(20 50) rotate(-30 0 0) scale(-1 1)""##
        ));
        assert!(svg.contains(
            r#"<tspan x="0" y="0" textLength="2.48" lengthAdjust="spacingAndGlyphs">A</tspan>"#
        ));
        assert!(svg.contains(
            r#"<tspan x="2.48" y="0" textLength="2.48" lengthAdjust="spacingAndGlyphs">B</tspan>"#
        ));
        assert!(svg.contains(
            r#"<tspan x="0" y="4.8" textLength="4" lengthAdjust="spacingAndGlyphs">日</tspan>"#
        ));
        assert!(svg.contains(
            r#"<tspan x="4" y="4.8" textLength="4" lengthAdjust="spacingAndGlyphs">本</tspan>"#
        ));
        assert!((text_payload.bounds.width - relative.width).abs() < 1e-9);
        assert!((text_payload.bounds.height - relative.height).abs() < 1e-9);
    }
}
