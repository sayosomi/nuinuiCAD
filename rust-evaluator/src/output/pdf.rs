use super::payload::{
    text_bounds_relative, validate_print_payload, OutputDrawable, OutputFill, OutputGuide,
    OutputPathSegment, OutputPoint, OutputStroke, ResolvedPrintOutputPayload,
    OUTPUT_TEXT_LINE_HEIGHT,
};
use super::{
    label_font::{self, LocalFace},
    label_font_pdf::{unicode_hex, PdfEmbeddedFont},
    PdfCalibrationFactors,
};
use std::f64::consts::PI;
use unicode_normalization::{char::is_combining_mark, UnicodeNormalization};

const PT_PER_MM: f64 = 72.0 / 25.4;
const PRINT_LINE_WIDTH_MM: f64 = 0.18;

fn pt(value_mm: f64) -> f64 {
    value_mm * PT_PER_MM
}

fn pdf_number(value: f64) -> String {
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

fn page_point(point: OutputPoint, origin: OutputPoint) -> (String, String) {
    (
        pdf_number(pt(point.x - origin.x)),
        pdf_number(pt(point.y - origin.y)),
    )
}

// Generated from the pinned Adobe UniJIS-UCS2-H CMap. This bitmap contains
// only ordinary BMP mappings whose CID is present in the declared Japan1
// Supplement 2 font. See the adjacent source and generator for provenance.
const PDF_UCS2_SUPPORTED_BITMAP: &[u8; 8_192] = include_bytes!("pdf_cmap/ucs2_supplement2.bin");

fn pdf_ucs2_cmap_supports(code: u32) -> bool {
    if code > u16::MAX as u32 {
        return false;
    }
    let byte = (code >> 3) as usize;
    let bit = 1 << (code & 7);
    PDF_UCS2_SUPPORTED_BITMAP[byte] & bit != 0
}

fn pdf_ucs2_hex(character: char) -> Result<String, String> {
    let code = character as u32;
    if code > u16::MAX as u32 {
        return Err(format!(
            "PDF text character U+{code:04X} is not representable by /UniJIS-UCS2-H"
        ));
    }
    if !pdf_ucs2_cmap_supports(code) {
        return Err(format!(
            "PDF text character U+{code:04X} is not mapped by /UniJIS-UCS2-H"
        ));
    }
    Ok(format!("<{code:04X}>"))
}

fn color_components(hex: &str) -> (f64, f64, f64) {
    let red = u8::from_str_radix(&hex[1..3], 16).unwrap_or(0) as f64 / 255.0;
    let green = u8::from_str_radix(&hex[3..5], 16).unwrap_or(0) as f64 / 255.0;
    let blue = u8::from_str_radix(&hex[5..7], 16).unwrap_or(0) as f64 / 255.0;
    (red, green, blue)
}

fn color_operator(hex: &str) -> String {
    let (red, green, blue) = color_components(hex);
    format!(
        "{} {} {} RG",
        pdf_number(red),
        pdf_number(green),
        pdf_number(blue)
    )
}

fn non_stroking_color_operator(hex: &str) -> String {
    let (red, green, blue) = color_components(hex);
    format!(
        "{} {} {} rg",
        pdf_number(red),
        pdf_number(green),
        pdf_number(blue)
    )
}

fn dash_operator_for_style(style: &str) -> String {
    match style {
        "dashed" => format!("[{} {}] 0 d", pdf_number(pt(4.0)), pdf_number(pt(3.0))),
        "dotted" => format!("[{} {}] 0 d", pdf_number(pt(1.0)), pdf_number(pt(2.0))),
        _ => "[] 0 d".to_owned(),
    }
}

fn dash_operator(stroke: &OutputStroke) -> String {
    dash_operator_for_style(&stroke.style)
}

fn arc_cubic_segments(
    center: OutputPoint,
    radius: f64,
    start_angle_deg: f64,
    sweep_angle_deg: f64,
) -> Vec<(OutputPoint, OutputPoint, OutputPoint, OutputPoint)> {
    let count = (sweep_angle_deg.abs() / 90.0).ceil().max(1.0) as usize;
    let delta = sweep_angle_deg / count as f64;
    (0..count)
        .map(|index| {
            let start = (start_angle_deg + index as f64 * delta).to_radians();
            let end = (start_angle_deg + (index + 1) as f64 * delta).to_radians();
            let k = 4.0 / 3.0 * ((end - start) / 4.0).tan();
            let start_point = OutputPoint {
                x: center.x + radius * start.cos(),
                y: center.y + radius * start.sin(),
            };
            let end_point = OutputPoint {
                x: center.x + radius * end.cos(),
                y: center.y + radius * end.sin(),
            };
            let control1 = OutputPoint {
                x: start_point.x - radius * k * start.sin(),
                y: start_point.y + radius * k * start.cos(),
            };
            let control2 = OutputPoint {
                x: end_point.x + radius * k * end.sin(),
                y: end_point.y - radius * k * end.cos(),
            };
            (start_point, control1, control2, end_point)
        })
        .collect()
}

fn push_segment(content: &mut String, segment: &OutputPathSegment, origin: OutputPoint) {
    match segment {
        OutputPathSegment::Line { start, end } => {
            let (x1, y1) = page_point(*start, origin);
            let (x2, y2) = page_point(*end, origin);
            content.push_str(&format!("{x1} {y1} m {x2} {y2} l\n"));
        }
        OutputPathSegment::Bezier {
            start,
            control1,
            control2,
            end,
        } => {
            let (x1, y1) = page_point(*start, origin);
            let (c1x, c1y) = page_point(*control1, origin);
            let (c2x, c2y) = page_point(*control2, origin);
            let (x2, y2) = page_point(*end, origin);
            content.push_str(&format!(
                "{x1} {y1} m {c1x} {c1y} {c2x} {c2y} {x2} {y2} c\n"
            ));
        }
        OutputPathSegment::Arc {
            center,
            radius,
            start_angle_deg,
            sweep_angle_deg,
        } => {
            for (index, (start, control1, control2, end)) in
                arc_cubic_segments(*center, *radius, *start_angle_deg, *sweep_angle_deg)
                    .into_iter()
                    .enumerate()
            {
                let (x1, y1) = page_point(start, origin);
                let (c1x, c1y) = page_point(control1, origin);
                let (c2x, c2y) = page_point(control2, origin);
                let (x2, y2) = page_point(end, origin);
                if index == 0 {
                    content.push_str(&format!("{x1} {y1} m "));
                }
                content.push_str(&format!("{c1x} {c1y} {c2x} {c2y} {x2} {y2} c\n"));
            }
        }
    }
}

fn push_segment_continuation(
    content: &mut String,
    segment: &OutputPathSegment,
    origin: OutputPoint,
) {
    match segment {
        OutputPathSegment::Line { end, .. } => {
            let (x, y) = page_point(*end, origin);
            content.push_str(&format!("{x} {y} l\n"));
        }
        OutputPathSegment::Bezier {
            control1,
            control2,
            end,
            ..
        } => {
            let (c1x, c1y) = page_point(*control1, origin);
            let (c2x, c2y) = page_point(*control2, origin);
            let (x, y) = page_point(*end, origin);
            content.push_str(&format!("{c1x} {c1y} {c2x} {c2y} {x} {y} c\n"));
        }
        OutputPathSegment::Arc {
            center,
            radius,
            start_angle_deg,
            sweep_angle_deg,
        } => {
            for (_, control1, control2, end) in
                arc_cubic_segments(*center, *radius, *start_angle_deg, *sweep_angle_deg)
            {
                let (c1x, c1y) = page_point(control1, origin);
                let (c2x, c2y) = page_point(control2, origin);
                let (x, y) = page_point(end, origin);
                content.push_str(&format!("{c1x} {c1y} {c2x} {c2y} {x} {y} c\n"));
            }
        }
    }
}

fn fill_state_name(opacity: f64) -> String {
    format!(
        "GSFill{}",
        pdf_number(opacity).replace('.', "_").replace('-', "m")
    )
}

fn push_filled_segmented_path(
    content: &mut String,
    segments: &[OutputPathSegment],
    fill: &OutputFill,
    origin: OutputPoint,
) {
    content.push_str("q\n");
    content.push_str(&format!(
        "{}\n",
        non_stroking_color_operator(&fill.color_hex)
    ));
    if fill.opacity != 1.0 {
        content.push_str(&format!("/{} gs\n", fill_state_name(fill.opacity)));
    }
    if let Some((first, rest)) = segments.split_first() {
        push_segment(content, first, origin);
        for segment in rest {
            push_segment_continuation(content, segment, origin);
        }
    }
    content.push_str("h\nf\nQ\n");
}

fn push_segmented_stroked_paths(
    content: &mut String,
    segments: &[OutputPathSegment],
    stroke: &OutputStroke,
    origin: OutputPoint,
) {
    for segment in segments {
        push_presented_stroked_path(content, segment, stroke, None, origin);
    }
}

fn push_presented_stroked_path(
    content: &mut String,
    segment: &OutputPathSegment,
    stroke: &OutputStroke,
    fill: Option<&OutputFill>,
    origin: OutputPoint,
) {
    if stroke.width_mm == 0.0 {
        if let Some(fill) = fill {
            content.push_str("q\n");
            content.push_str(&format!(
                "{}\n",
                non_stroking_color_operator(&fill.color_hex)
            ));
            if fill.opacity != 1.0 {
                content.push_str(&format!("/{} gs\n", fill_state_name(fill.opacity)));
            }
            push_segment(content, segment, origin);
            content.push_str("f\nQ\n");
        }
        return;
    }
    if fill.is_some() {
        content.push_str("q\n");
    }
    if let Some(fill) = fill {
        content.push_str(&format!(
            "{}\n",
            non_stroking_color_operator(&fill.color_hex)
        ));
        if fill.opacity != 1.0 {
            content.push_str(&format!("/{} gs\n", fill_state_name(fill.opacity)));
        }
    }
    content.push_str(&format!(
        "{} 1 J 1 j {} w {}\n",
        color_operator(&stroke.color_hex),
        pdf_number(pt(stroke.width_mm)),
        dash_operator(stroke)
    ));
    push_segment(content, segment, origin);
    content.push_str(if fill.is_some() { "B\n" } else { "S\n" });
    if fill.is_some() {
        content.push_str("Q\n");
    }
}

fn push_presented_polyline(
    content: &mut String,
    segments: &[OutputPathSegment],
    closed: bool,
    stroke: &OutputStroke,
    fill: Option<&OutputFill>,
    origin: OutputPoint,
) -> Result<(), String> {
    if stroke.width_mm == 0.0 {
        let Some(fill) = fill else {
            return Ok(());
        };
        content.push_str("q\n");
        content.push_str(&format!(
            "{}\n",
            non_stroking_color_operator(&fill.color_hex)
        ));
        if fill.opacity != 1.0 {
            content.push_str(&format!("/{} gs\n", fill_state_name(fill.opacity)));
        }
        for (index, segment) in segments.iter().enumerate() {
            let OutputPathSegment::Line { start, end } = segment else {
                return Err("polyline segments must be lines".to_owned());
            };
            if index == 0 {
                let (x, y) = page_point(*start, origin);
                content.push_str(&format!("{x} {y} m "));
            }
            let (x, y) = page_point(*end, origin);
            content.push_str(&format!("{x} {y} l\n"));
        }
        if closed {
            content.push_str("h\n");
        }
        content.push_str("f\nQ\n");
        return Ok(());
    }
    if fill.is_some() {
        content.push_str("q\n");
    }
    if let Some(fill) = fill {
        content.push_str(&format!(
            "{}\n",
            non_stroking_color_operator(&fill.color_hex)
        ));
        if fill.opacity != 1.0 {
            content.push_str(&format!("/{} gs\n", fill_state_name(fill.opacity)));
        }
    }
    content.push_str(&format!(
        "{} 1 J 1 j {} w {}\n",
        color_operator(&stroke.color_hex),
        pdf_number(pt(stroke.width_mm)),
        dash_operator(stroke)
    ));
    for (index, segment) in segments.iter().enumerate() {
        let OutputPathSegment::Line { start, end } = segment else {
            return Err("polyline segments must be lines".to_owned());
        };
        if index == 0 {
            let (x, y) = page_point(*start, origin);
            content.push_str(&format!("{x} {y} m "));
        }
        let (x, y) = page_point(*end, origin);
        content.push_str(&format!("{x} {y} l\n"));
    }
    if closed {
        content.push_str("h\n");
    }
    content.push_str(if fill.is_some() { "B\n" } else { "S\n" });
    if fill.is_some() {
        content.push_str("Q\n");
    }
    Ok(())
}

struct PdfTextPlacement {
    anchor: OutputPoint,
    font_size_mm: f64,
    line_widths_mm: Vec<f64>,
    line_advances_mm: Vec<Vec<f64>>,
    line_height_mm: f64,
    rotation_deg: f64,
    mirror_x: bool,
}

fn text_local_point(
    placement: &PdfTextPlacement,
    local_x: f64,
    local_y: f64,
    origin: OutputPoint,
) -> (f64, f64) {
    let angle = placement.rotation_deg * PI / 180.0;
    let sign = if placement.mirror_x { -1.0 } else { 1.0 };
    let mirrored_x = local_x * sign;
    (
        placement.anchor.x - origin.x + mirrored_x * angle.cos() - local_y * angle.sin(),
        placement.anchor.y - origin.y + mirrored_x * angle.sin() + local_y * angle.cos(),
    )
}

fn centered_text_anchor(
    center: OutputPoint,
    font_size_mm: f64,
    line_widths_mm: &[f64],
    line_height_mm: f64,
    rotation_deg: f64,
    mirror_x: bool,
) -> OutputPoint {
    let bounds = text_bounds_relative(
        font_size_mm,
        line_widths_mm,
        line_height_mm,
        rotation_deg,
        mirror_x,
    );
    OutputPoint {
        x: center.x - (bounds.min_x + bounds.max_x) / 2.0,
        y: center.y - (bounds.min_y + bounds.max_y) / 2.0,
    }
}

/// Compose only a complete base-plus-Marks run that maps to one supported
/// glyph. The payload's original advances still own glyph placement.
fn pdf_glyphs(line: &str, advances_mm: &[f64]) -> Vec<(char, f64)> {
    let mut glyphs = Vec::new();
    let mut source = line
        .char_indices()
        .zip(advances_mm.iter().copied())
        .peekable();
    while let Some(((start, base), advance)) = source.next() {
        let run_start = glyphs.len();
        glyphs.push((base, advance));
        if is_combining_mark(base)
            || !source
                .peek()
                .is_some_and(|&((_, next), _)| is_combining_mark(next))
        {
            continue;
        }

        let mut zero_mark_advances = true;
        while let Some(&((_, mark), mark_advance)) = source.peek() {
            if !is_combining_mark(mark) {
                break;
            }
            glyphs.push((mark, mark_advance));
            zero_mark_advances &= mark_advance == 0.0;
            source.next();
        }
        if !zero_mark_advances {
            continue;
        }
        let end = source.peek().map_or(line.len(), |&((offset, _), _)| offset);
        let mut composed = line[start..end].nfc();
        if let (Some(glyph), None) = (composed.next(), composed.next()) {
            if pdf_ucs2_cmap_supports(glyph as u32) {
                // Every absorbed advance is zero, so the original base advance
                // is also the sum of the run's advances.
                glyphs.truncate(run_start);
                glyphs.push((glyph, advance));
            }
        }
    }
    glyphs
}

fn pdf_text_array(
    line: &str,
    advances_mm: &[f64],
    width_mm: f64,
    font_size_mm: f64,
) -> Result<String, String> {
    let mut values = Vec::new();
    let mut measured_width_mm = 0.0;
    for (character, advance_mm) in pdf_glyphs(line, advances_mm) {
        values.push(pdf_ucs2_hex(character)?);
        let adjustment = 1000.0 - (advance_mm / font_size_mm * 1000.0);
        values.push(pdf_number(adjustment));
        measured_width_mm += advance_mm;
    }
    let correction_mm = width_mm - measured_width_mm;
    if correction_mm.abs() > 1e-9 {
        values.push(pdf_number(-correction_mm / font_size_mm * 1000.0));
    }
    Ok(format!("[{}] TJ", values.join(" ")))
}

fn push_text(
    content: &mut String,
    text: &str,
    placement: PdfTextPlacement,
    color_hex: &str,
    origin: OutputPoint,
    embedded: Option<&PdfEmbeddedFont>,
) -> Result<(), String> {
    let angle = placement.rotation_deg * PI / 180.0;
    let sign = if placement.mirror_x { -1.0 } else { 1.0 };
    let a = angle.cos() * sign;
    let b = angle.sin() * sign;
    let c = -angle.sin();
    let d = angle.cos();
    let size = pdf_number(pt(placement.font_size_mm));
    let normalized = text.replace("\r\n", "\n").replace('\r', "\n");
    for (index, ((line, width_mm), advances_mm)) in normalized
        .split('\n')
        .zip(&placement.line_widths_mm)
        .zip(&placement.line_advances_mm)
        .enumerate()
    {
        let (line_x, line_y) = text_local_point(
            &placement,
            0.0,
            -(index as f64) * placement.line_height_mm,
            origin,
        );
        let text_array = if let Some(font) = embedded {
            let mut commands = String::new();
            let mut simple = String::new();
            for cluster in &font.lines[text][index] {
                let codes: String = cluster
                    .glyphs
                    .iter()
                    .map(|g| format!("{:04X}", font.cid(g.id, &g.unicode)))
                    .collect();
                if cluster.glyphs.len() > 1 {
                    if !simple.is_empty() {
                        commands.push_str(&format!("<{simple}> Tj\n"));
                        simple.clear();
                    }
                    commands.push_str(&format!(
                        "/Span << /ActualText <FEFF{}> >> BDC\n<{codes}> Tj\nEMC\n",
                        unicode_hex(&cluster.text)
                    ));
                } else {
                    simple.push_str(&codes);
                }
            }
            if !simple.is_empty() {
                commands.push_str(&format!("<{simple}> Tj\n"));
            }
            commands
        } else {
            pdf_text_array(line, advances_mm, *width_mm, placement.font_size_mm)?
        };
        content.push_str(&format!(
            "BT {} /F1 {size} Tf {} {} {} {} {} {} Tm {} ET\n",
            non_stroking_color_operator(color_hex),
            pdf_number(a),
            pdf_number(b),
            pdf_number(c),
            pdf_number(d),
            pdf_number(pt(line_x)),
            pdf_number(pt(line_y)),
            text_array
        ));
    }
    Ok(())
}

fn push_drawable(
    content: &mut String,
    drawable: &OutputDrawable,
    origin: OutputPoint,
    embedded: Option<&PdfEmbeddedFont>,
) -> Result<(), String> {
    match drawable {
        OutputDrawable::Line {
            start,
            end,
            stroke,
            fill,
            ..
        } => {
            push_presented_stroked_path(
                content,
                &OutputPathSegment::Line {
                    start: *start,
                    end: *end,
                },
                stroke,
                fill.as_ref(),
                origin,
            );
            Ok(())
        }
        OutputDrawable::Bezier {
            start,
            control1,
            control2,
            end,
            stroke,
            fill,
            ..
        } => {
            push_presented_stroked_path(
                content,
                &OutputPathSegment::Bezier {
                    start: *start,
                    control1: *control1,
                    control2: *control2,
                    end: *end,
                },
                stroke,
                fill.as_ref(),
                origin,
            );
            Ok(())
        }
        OutputDrawable::Arc {
            center,
            radius,
            start_angle_deg,
            sweep_angle_deg,
            stroke,
            fill,
            ..
        } => {
            push_presented_stroked_path(
                content,
                &OutputPathSegment::Arc {
                    center: *center,
                    radius: *radius,
                    start_angle_deg: *start_angle_deg,
                    sweep_angle_deg: *sweep_angle_deg,
                },
                stroke,
                fill.as_ref(),
                origin,
            );
            Ok(())
        }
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
                push_filled_segmented_path(content, segments, fill, origin);
            }
            push_segmented_stroked_paths(content, segments, stroke, origin);
            Ok(())
        }
        OutputDrawable::Polyline {
            segments,
            closed,
            stroke,
            fill,
            ..
        } => push_presented_polyline(content, segments, *closed, stroke, fill.as_ref(), origin),
        OutputDrawable::Text {
            text,
            anchor,
            font_size_mm,
            line_widths_mm,
            line_advances_mm,
            line_height_mm,
            rotation_deg,
            mirror_x,
            color_hex,
            background,
            ..
        } => {
            let placement = PdfTextPlacement {
                anchor: *anchor,
                font_size_mm: *font_size_mm,
                line_widths_mm: line_widths_mm.clone(),
                line_advances_mm: line_advances_mm.clone(),
                line_height_mm: *line_height_mm,
                rotation_deg: *rotation_deg,
                mirror_x: *mirror_x,
            };
            if let Some(background) = background {
                let bounds = background.bounds;
                content.push_str("q\n");
                content.push_str(&non_stroking_color_operator(&background.color_hex));
                content.push('\n');
                for (index, (x, y)) in [
                    (bounds.min_x, bounds.min_y),
                    (bounds.max_x, bounds.min_y),
                    (bounds.max_x, bounds.max_y),
                    (bounds.min_x, bounds.max_y),
                ]
                .into_iter()
                .enumerate()
                {
                    let (x, y) = text_local_point(&placement, x, y, origin);
                    let op = if index == 0 { "m" } else { "l" };
                    content.push_str(&format!(
                        "{} {} {op}\n",
                        pdf_number(pt(x)),
                        pdf_number(pt(y))
                    ));
                }
                content.push_str("h f\nQ\n");
            }
            push_text(content, text, placement, color_hex, origin, embedded)
        }
    }
}

fn push_guide(
    content: &mut String,
    guide: &OutputGuide,
    paper_width_mm: f64,
    paper_height_mm: f64,
    embedded: Option<&PdfEmbeddedFont>,
) -> Result<(), String> {
    let guide_x = if guide.axis == "vertical" {
        guide.position_mm
    } else {
        0.0
    };
    let guide_y = if guide.axis == "horizontal" {
        guide.position_mm
    } else {
        0.0
    };
    let line_width = pdf_number(pt(PRINT_LINE_WIDTH_MM));
    content.push_str(&format!(
        "q 0 G 1 J 1 j {line_width} w {}\n",
        dash_operator_for_style("dashed")
    ));
    if guide.axis == "vertical" {
        let x = pdf_number(pt(guide_x));
        content.push_str(&format!(
            "{x} 0 m {x} {} l S\n",
            pdf_number(pt(paper_height_mm))
        ));
    } else {
        let y = pdf_number(pt(guide_y));
        content.push_str(&format!(
            "0 {y} m {} {y} l S\n",
            pdf_number(pt(paper_width_mm))
        ));
    }
    if let Some(label) = &guide.label {
        push_text(
            content,
            &label.text,
            PdfTextPlacement {
                anchor: centered_text_anchor(
                    label.center,
                    label.font_size_mm,
                    &[label.width_mm],
                    label.font_size_mm * OUTPUT_TEXT_LINE_HEIGHT,
                    label.rotation_deg,
                    false,
                ),
                font_size_mm: label.font_size_mm,
                line_widths_mm: vec![label.width_mm],
                line_advances_mm: vec![label.advances_mm.clone()],
                line_height_mm: label.font_size_mm * OUTPUT_TEXT_LINE_HEIGHT,
                rotation_deg: label.rotation_deg,
                mirror_x: false,
            },
            "#31322f",
            OutputPoint { x: 0.0, y: 0.0 },
            embedded,
        )?;
    }
    content.push_str("Q\n");
    Ok(())
}

fn page_content(
    payload: &ResolvedPrintOutputPayload,
    page_index: usize,
    embedded: Option<&PdfEmbeddedFont>,
    calibration: Option<PdfCalibrationFactors>,
) -> Result<String, String> {
    let page = &payload.pages[page_index];
    let width = pdf_number(pt(payload.paper.width_mm));
    let height = pdf_number(pt(payload.paper.height_mm));
    let mut content = String::new();
    content.push_str("q\n");
    content.push_str(&format!("0 0 {width} {height} re W n\n"));
    // Establish the physical sheet clip in original PDF coordinates. A
    // single local CTM then applies independently to every drawing primitive.
    // Use the round-trip factor, not the coordinate formatter's 3 decimals.
    let matrix = calibration.map(|factor| format!("{} 0 0 {} 0 0 cm\n", factor.x, factor.y));
    if let Some(matrix) = &matrix {
        content.push_str(matrix);
    }
    for drawable in &payload.drawables {
        push_drawable(&mut content, drawable, page.origin, embedded)?;
    }
    content.push_str("Q\n");
    // Guides retain their original drawing order and their original clipping
    // boundary. The drawables' graphics state has already been restored.
    let guide_matrix = matrix.as_ref().filter(|_| !page.guides.is_empty());
    if let Some(matrix) = guide_matrix {
        content.push_str("q\n");
        content.push_str(matrix);
    }
    for guide in &page.guides {
        push_guide(
            &mut content,
            guide,
            payload.paper.width_mm,
            payload.paper.height_mm,
            embedded,
        )?;
    }
    if guide_matrix.is_some() {
        content.push_str("Q\n");
    }
    Ok(content)
}

fn fill_opacities(payload: &ResolvedPrintOutputPayload) -> Vec<f64> {
    let mut opacities = payload
        .drawables
        .iter()
        .filter_map(|drawable| match drawable {
            OutputDrawable::Line { fill, .. }
            | OutputDrawable::Bezier { fill, .. }
            | OutputDrawable::Arc { fill, .. }
            | OutputDrawable::OffsetLine { fill, .. }
            | OutputDrawable::JoinedPath { fill, .. }
            | OutputDrawable::Polyline { fill, .. } => fill
                .as_ref()
                .filter(|fill| fill.opacity != 1.0)
                .map(|fill| fill.opacity),
            OutputDrawable::Text { .. } => None,
        })
        .collect::<Vec<_>>();
    opacities.sort_by(|left, right| left.partial_cmp(right).expect("validated fill opacity"));
    opacities.dedup_by(|left, right| left == right);
    opacities
}

fn pdf_object(body: &str) -> Vec<u8> {
    body.as_bytes().to_vec()
}

fn stream_object(content: &str) -> Vec<u8> {
    format!(
        "<< /Length {} >>\nstream\n{}endstream",
        content.len(),
        content
    )
    .into_bytes()
}

/// A fixed, uncalibrated A4 measurement sheet. It is not derived from a
/// Source/layout, and is sent through the same PDF encoder as print output.
pub(super) fn encode_calibration_sheet(local: Option<&LocalFace>) -> Result<Vec<u8>, String> {
    use super::payload::{OutputBounds, OutputPrintPage, PaperSize};

    let point = |x, y| OutputPoint { x, y };
    let stroke = OutputStroke {
        width_mm: PRINT_LINE_WIDTH_MM,
        style: "solid".into(),
        color_hex: "#000000".into(),
    };
    let corners = [
        point(15.0, 55.0),
        point(195.0, 55.0),
        point(195.0, 235.0),
        point(15.0, 235.0),
    ];
    let mut drawables: Vec<_> = (0..4)
        .map(|index| OutputDrawable::Line {
            element_id: format!("measurement-{index}"),
            name: format!("measurement-{index}"),
            start: corners[index],
            end: corners[(index + 1) % 4],
            stroke: stroke.clone(),
            fill: None,
        })
        .collect();
    let labels = [
        ("Printer calibration - 180 mm x 180 mm", 260.0),
        ("Print at 100% / Actual size. Disable Fit to page.", 251.0),
        (
            "Measure horizontally and vertically, line center to line center.",
            45.0,
        ),
        ("Enter the measured lengths (mm) in nuinuiCAD.", 36.0),
    ];
    let font_size = 3.5;
    let shaped = local
        .map(|face| label_font::shape_texts(face, labels.iter().map(|(text, _)| text.to_string())))
        .transpose()?;
    for (index, (text, y)) in labels.into_iter().enumerate() {
        let (advances, lengths): (Vec<f64>, Vec<usize>) = if let Some(shaped) = &shaped {
            let line = &shaped[text][0];
            (
                line.iter()
                    .flat_map(|cluster| {
                        cluster
                            .advances_em
                            .iter()
                            .map(|advance| advance * font_size)
                    })
                    .collect(),
                line.iter()
                    .map(|cluster| cluster.text.chars().count())
                    .collect(),
            )
        } else {
            // The low-level fixture path has the same existing PDF fallback.
            (
                vec![font_size / 2.0; text.chars().count()],
                vec![1; text.chars().count()],
            )
        };
        let width: f64 = advances.iter().sum();
        drawables.push(OutputDrawable::Text {
            element_id: format!("measurement-label-{index}"),
            name: format!("measurement-label-{index}"),
            text: text.into(),
            anchor: point(15.0, y),
            font_size_mm: font_size,
            width_mm: width,
            line_widths_mm: vec![width],
            line_advances_mm: vec![advances],
            line_cluster_lengths: vec![lengths],
            line_height_mm: font_size * OUTPUT_TEXT_LINE_HEIGHT,
            rotation_deg: 0.0,
            mirror_x: false,
            color_hex: "#000000".into(),
            background: None,
        });
    }
    let payload = ResolvedPrintOutputPayload {
        version: 1,
        kind: "print".into(),
        bounds: OutputBounds {
            min_x: 0.0,
            min_y: 0.0,
            max_x: 210.0,
            max_y: 297.0,
            width: 210.0,
            height: 297.0,
        },
        drawables,
        paper: PaperSize {
            width_mm: 210.0,
            height_mm: 297.0,
        },
        overlap_mm: 0.0,
        stride: point(210.0, 297.0),
        pages: vec![OutputPrintPage {
            index: 0,
            column: 0,
            row: 0,
            origin: point(0.0, 0.0),
            guides: vec![],
        }],
    };
    encode_pdf_with_font(&payload, local, None)
}

#[cfg(test)]
pub fn encode_pdf(payload: &ResolvedPrintOutputPayload) -> Result<Vec<u8>, String> {
    encode_pdf_with_font(payload, None, None)
}

pub(super) fn encode_pdf_with_font(
    payload: &ResolvedPrintOutputPayload,
    local: Option<&LocalFace>,
    calibration: Option<PdfCalibrationFactors>,
) -> Result<Vec<u8>, String> {
    validate_print_payload(payload)?;
    if let Some(factors) = calibration {
        factors.validate()?;
    }
    let texts: Vec<_> = payload
        .drawables
        .iter()
        .filter_map(|d| match d {
            OutputDrawable::Text { text, .. } => Some(text.clone()),
            _ => None,
        })
        .chain(payload.pages.iter().flat_map(|p| {
            p.guides
                .iter()
                .filter_map(|g| g.label.as_ref().map(|l| l.text.clone()))
        }))
        .collect();
    let embedded = match (local, texts.is_empty()) {
        (Some(face), false) => Some(PdfEmbeddedFont::new(face, texts)?),
        _ => None,
    };
    if let Some(font) = &embedded {
        for d in &payload.drawables {
            if let OutputDrawable::Text {
                text,
                font_size_mm,
                line_widths_mm,
                line_advances_mm,
                line_cluster_lengths,
                ..
            } = d
            {
                label_font::verify_layout(
                    &font.lines[text],
                    *font_size_mm,
                    line_widths_mm,
                    line_advances_mm,
                    Some(line_cluster_lengths),
                )?;
            }
        }
        for l in payload
            .pages
            .iter()
            .flat_map(|p| p.guides.iter().filter_map(|g| g.label.as_ref()))
        {
            label_font::verify_layout(
                &font.lines[&l.text],
                l.font_size_mm,
                &[l.width_mm],
                std::slice::from_ref(&l.advances_mm),
                None,
            )?;
        }
    }
    let page_count = payload.pages.len();
    let catalog_id = 1usize;
    let pages_id = 2usize;
    let first_page_id = 3usize;
    let font_id = first_page_id + page_count;
    let cid_font_id = font_id + 1;
    let first_content_id = font_id + if embedded.is_some() { 6 } else { 2 };
    let fill_opacities = fill_opacities(payload);
    let first_fill_state_id = first_content_id + page_count;
    let mut objects = Vec::<Vec<u8>>::new();
    objects.push(pdf_object("<< /Type /Catalog /Pages 2 0 R >>"));
    let kids = (0..page_count)
        .map(|index| format!("{} 0 R", first_page_id + index))
        .collect::<Vec<_>>()
        .join(" ");
    objects.push(pdf_object(&format!(
        "<< /Type /Pages /Count {page_count} /Kids [{kids}] >>"
    )));
    let media_width = pdf_number(pt(payload.paper.width_mm));
    let media_height = pdf_number(pt(payload.paper.height_mm));
    for index in 0..page_count {
        let content_id = first_content_id + index;
        let fill_resources = fill_opacities
            .iter()
            .enumerate()
            .map(|(index, opacity)| {
                format!(
                    "/{} {} 0 R",
                    fill_state_name(*opacity),
                    first_fill_state_id + index
                )
            })
            .collect::<Vec<_>>()
            .join(" ");
        let ext_gstate_resources = if fill_resources.is_empty() {
            String::new()
        } else {
            format!(" /ExtGState << {fill_resources} >>")
        };
        objects.push(pdf_object(&format!(
            "<< /Type /Page /Parent {pages_id} 0 R /MediaBox [0 0 {media_width} {media_height}] /Resources << /Font << /F1 {font_id} 0 R >>{ext_gstate_resources} >> /Contents {content_id} 0 R >>"
        )));
    }
    if let Some(font) = &embedded {
        objects.extend(font.objects(font_id));
    } else {
        objects.push(pdf_object(&format!(
        "<< /Type /Font /Subtype /Type0 /BaseFont /HeiseiKakuGo-W5 /Encoding /UniJIS-UCS2-H /DescendantFonts [{cid_font_id} 0 R] >>"
    )));
        objects.push(pdf_object(
        "<< /Type /Font /Subtype /CIDFontType0 /BaseFont /HeiseiKakuGo-W5 /DW 1000 /CIDSystemInfo << /Registry (Adobe) /Ordering (Japan1) /Supplement 2 >> /FontDescriptor << /Type /FontDescriptor /FontName /HeiseiKakuGo-W5 /Flags 4 /FontBBox [-92 -250 1010 922] /ItalicAngle 0 /Ascent 752 /Descent -221 /CapHeight 737 /StemV 80 >> >>",
    ));
    }
    for page_index in 0..page_count {
        objects.push(stream_object(&page_content(
            payload,
            page_index,
            embedded.as_ref(),
            calibration,
        )?));
    }
    for opacity in fill_opacities {
        objects.push(pdf_object(&format!(
            "<< /Type /ExtGState /ca {} /CA 1 >>",
            pdf_number(opacity)
        )));
    }
    let mut pdf = Vec::<u8>::new();
    pdf.extend_from_slice(b"%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
    let mut offsets = Vec::<usize>::with_capacity(objects.len() + 1);
    offsets.push(0);
    for (index, object) in objects.iter().enumerate() {
        offsets.push(pdf.len());
        pdf.extend_from_slice(format!("{} 0 obj\n", index + 1).as_bytes());
        pdf.extend_from_slice(object);
        pdf.extend_from_slice(b"\nendobj\n");
    }
    let xref_offset = pdf.len();
    pdf.extend_from_slice(format!("xref\n0 {}\n", objects.len() + 1).as_bytes());
    pdf.extend_from_slice(b"0000000000 65535 f \n");
    for offset in offsets.iter().skip(1) {
        pdf.extend_from_slice(format!("{offset:010} 00000 n \n").as_bytes());
    }
    pdf.extend_from_slice(
        format!(
            "trailer\n<< /Size {} /Root {catalog_id} 0 R >>\nstartxref\n{xref_offset}\n%%EOF\n",
            objects.len() + 1
        )
        .as_bytes(),
    );
    Ok(pdf)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::output::payload::{
        text_bounds_relative, OutputBounds, OutputGuide, OutputJoiningLabel, OutputPrintPage,
    };

    fn cmap_mappings(source: &str) -> Vec<Option<u32>> {
        let mut mappings = vec![None; 0x1_0000];
        let mut active_block: Option<&str> = None;
        let mut declared_rows = 0usize;
        let mut actual_rows = 0usize;
        let mut blocks = [0usize; 2];
        let mut rows = [0usize; 2];
        let mut mapped_codepoints = 0usize;

        for line in source.lines() {
            let line = line.trim();
            if active_block.is_none() {
                if let Some(count) = line.strip_suffix(" begincidrange") {
                    declared_rows = count.parse().expect("cidrange row count should be numeric");
                    actual_rows = 0;
                    active_block = Some("cidrange");
                    blocks[0] += 1;
                } else if let Some(count) = line.strip_suffix(" begincidchar") {
                    declared_rows = count.parse().expect("cidchar row count should be numeric");
                    actual_rows = 0;
                    active_block = Some("cidchar");
                    blocks[1] += 1;
                }
                continue;
            }

            let block = active_block.expect("block was set above");
            if line.strip_prefix("end") == Some(block) {
                assert_eq!(actual_rows, declared_rows, "CMap block row count changed");
                active_block = None;
                continue;
            }

            if line.is_empty() {
                continue;
            }

            let fields: Vec<_> = line.split_whitespace().collect();
            let (start, end, first_cid) = match block {
                "cidrange" => {
                    assert_eq!(fields.len(), 3, "unsupported cidrange row");
                    (
                        u32::from_str_radix(fields[0].trim_matches(['<', '>']), 16)
                            .expect("cidrange start should be hexadecimal"),
                        u32::from_str_radix(fields[1].trim_matches(['<', '>']), 16)
                            .expect("cidrange end should be hexadecimal"),
                        fields[2]
                            .parse::<u32>()
                            .expect("cidrange CID should be numeric"),
                    )
                }
                "cidchar" => {
                    assert_eq!(fields.len(), 2, "unsupported cidchar row");
                    let codepoint = u32::from_str_radix(fields[0].trim_matches(['<', '>']), 16)
                        .expect("cidchar code should be hexadecimal");
                    (
                        codepoint,
                        codepoint,
                        fields[1]
                            .parse::<u32>()
                            .expect("cidchar CID should be numeric"),
                    )
                }
                _ => unreachable!("only ordinary cidrange/cidchar blocks are parsed"),
            };
            assert!(start <= end, "CMap range should be ordered");
            for codepoint in start..=end {
                let slot = &mut mappings[codepoint as usize];
                assert!(slot.is_none(), "duplicate ordinary CMap mapping");
                *slot = Some(first_cid + codepoint - start);
                mapped_codepoints += 1;
            }
            actual_rows += 1;
            rows[if block == "cidrange" { 0 } else { 1 }] += 1;
        }

        assert!(active_block.is_none(), "CMap block should be terminated");
        assert_eq!(blocks, [86, 0]);
        assert_eq!(rows, [8_533, 0]);
        assert_eq!(mapped_codepoints, 9_772);
        mappings
    }

    fn independent_cmap_supports(codepoint: u32, mappings: &[Option<u32>]) -> bool {
        let Some(cid) = mappings[codepoint as usize] else {
            return false;
        };
        codepoint >= 0x0020
            && !(0x007f..=0x009f).contains(&codepoint)
            && !(0xd800..=0xdfff).contains(&codepoint)
            && (1..=8_719).contains(&cid)
    }

    #[test]
    fn generated_bitmap_matches_the_independently_parsed_adobe_cmap_for_every_bmp_codepoint() {
        let source = include_str!("pdf_cmap/UniJIS-UCS2-H");
        assert!(source.contains("%%Version: 12.006"));
        assert!(source.contains("/Registry (Adobe) def"));
        assert!(source.contains("/Ordering (Japan1) def"));
        assert!(source.contains("/Supplement 4 def"));
        let mappings = cmap_mappings(source);
        assert_eq!(mappings[0x5996], Some(3_887));
        assert_eq!(mappings[0x7cbe], Some(2_654));
        assert_eq!(mappings[0x20ac], Some(9_354));

        let mut supported_count = 0;
        for codepoint in 0..=u16::MAX as u32 {
            let expected = independent_cmap_supports(codepoint, &mappings);
            assert_eq!(
                pdf_ucs2_cmap_supports(codepoint),
                expected,
                "bitmap mismatch for U+{codepoint:04X}"
            );
            supported_count += usize::from(expected);
        }
        assert_eq!(supported_count, 8_175);

        for &(start, end) in &[
            (0x0020, 0x007e),
            (0x3041, 0x3094),
            (0x309b, 0x309e),
            (0x30a1, 0x30fe),
            (0x65e5, 0x65e5),
            (0x672c, 0x672c),
        ] {
            for codepoint in start..=end {
                assert!(pdf_ucs2_cmap_supports(codepoint));
            }
        }
    }

    fn joining_label(text: &str, center: OutputPoint, rotation_deg: f64) -> OutputJoiningLabel {
        OutputJoiningLabel {
            text: text.to_owned(),
            font_size_mm: 1.0,
            rotation_deg,
            center,
            width_mm: 0.62,
            advances_mm: vec![0.62],
        }
    }

    fn page_guides(column: usize) -> Vec<OutputGuide> {
        vec![
            OutputGuide {
                axis: "vertical".to_owned(),
                position_mm: 10.0,
                label: (column > 0)
                    .then(|| joining_label("1", OutputPoint { x: 5.0, y: 148.5 }, 90.0)),
            },
            OutputGuide {
                axis: "vertical".to_owned(),
                position_mm: 200.0,
                label: (column == 0)
                    .then(|| joining_label("1", OutputPoint { x: 205.0, y: 148.5 }, 90.0)),
            },
            OutputGuide {
                axis: "horizontal".to_owned(),
                position_mm: 10.0,
                label: None,
            },
            OutputGuide {
                axis: "horizontal".to_owned(),
                position_mm: 287.0,
                label: None,
            },
        ]
    }

    fn payload() -> ResolvedPrintOutputPayload {
        ResolvedPrintOutputPayload {
            version: 1,
            kind: "print".to_owned(),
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
                end: OutputPoint { x: 10.0, y: 0.0 },
                stroke: OutputStroke {
                    width_mm: 0.18,
                    style: "solid".to_owned(),
                    color_hex: "#31322f".to_owned(),
                },
                fill: None,
            }],
            paper: crate::output::payload::PaperSize {
                width_mm: 210.0,
                height_mm: 297.0,
            },
            overlap_mm: 10.0,
            stride: OutputPoint { x: 190.0, y: 277.0 },
            pages: vec![
                OutputPrintPage {
                    index: 0,
                    column: 0,
                    row: 0,
                    origin: OutputPoint { x: -10.0, y: -10.0 },
                    guides: page_guides(0),
                },
                OutputPrintPage {
                    index: 1,
                    column: 1,
                    row: 0,
                    origin: OutputPoint { x: 180.0, y: -10.0 },
                    guides: page_guides(1),
                },
            ],
        }
    }

    #[test]
    fn printer_compensation_is_local_to_drawing_and_guide_graphics_state() {
        let source = payload();
        let calibration = PdfCalibrationFactors {
            x: 180.0 / 179.2,
            y: 180.0 / 180.2,
        };
        let ordinary = encode_pdf(&source).unwrap();
        let corrected = encode_pdf_with_font(&source, None, Some(calibration)).unwrap();
        let normal = String::from_utf8_lossy(&ordinary);
        let corrected = String::from_utf8_lossy(&corrected);
        let matrix = format!("{} 0 0 {} 0 0 cm", calibration.x, calibration.y);
        assert_eq!(corrected.matches(&matrix).count(), 4);
        assert_eq!(
            corrected.matches("/MediaBox [0 0 595.276 841.89]").count(),
            2
        );
        assert_eq!(normal.matches("/MediaBox [0 0 595.276 841.89]").count(), 2);
        assert!(corrected.contains(&format!("0 0 595.276 841.89 re W n\n{matrix}")));
        assert_eq!(encode_pdf_with_font(&source, None, None).unwrap(), ordinary);
        for bad in [
            PdfCalibrationFactors { x: 0.0, y: 1.0 },
            PdfCalibrationFactors { x: 1.0, y: 3.0 },
            PdfCalibrationFactors {
                x: f64::NAN,
                y: 1.0,
            },
        ] {
            assert!(encode_pdf_with_font(&source, None, Some(bad)).is_err());
        }
    }

    #[test]
    fn uncalibrated_measurement_sheet_is_one_a4_page() {
        let pdf = encode_calibration_sheet(None).unwrap();
        let text = String::from_utf8_lossy(&pdf);
        assert!(text.contains("/Count 1"));
        assert!(text.contains("/MediaBox [0 0 595.276 841.89]"));
        let start = page_point(
            OutputPoint { x: 15.0, y: 55.0 },
            OutputPoint { x: 0.0, y: 0.0 },
        );
        let end = page_point(
            OutputPoint { x: 195.0, y: 55.0 },
            OutputPoint { x: 0.0, y: 0.0 },
        );
        let tokens = text.split_whitespace().collect::<Vec<_>>().join(" ");
        assert!(tokens.contains(&format!(
            "{} {} m {} {} l S",
            start.0, start.1, end.0, end.1
        )));
        // No compensation is included in the measurement sheet itself.
        assert!(!text.contains("1.0044642857142858 0 0"));
    }

    #[test]
    fn builds_pages_in_payload_order_and_validates_payload() {
        let pdf = encode_pdf(&payload()).expect("pdf should build");
        let text = String::from_utf8_lossy(&pdf);
        assert!(text.starts_with("%PDF-1.4"));
        assert!(text.contains("/Count 2"));
        assert!(text.contains("/Kids [3 0 R 4 0 R]"));
        assert!(text.contains("/MediaBox [0 0 595.276 841.89]"));
        assert!(text.contains("0.192 0.196 0.184 RG"));
        assert!(text.contains("0.192 0.196 0.184 RG 1 J 1 j 0.51 w [] 0 d"));
        assert_eq!(text.matches("28.346 0 m 28.346 841.89 l S").count(), 2);
        assert_eq!(text.matches("566.929 0 m 566.929 841.89 l S").count(), 2);
        assert_eq!(text.matches("0 28.346 m 595.276 28.346 l S").count(), 2);
        assert_eq!(text.matches("0 813.543 m 595.276 813.543 l S").count(), 2);
        assert_eq!(text.matches("[<0031> 380] TJ ET").count(), 2);
        let first_page_content = text
            .find("28.346 28.346 m 56.693 28.346 l")
            .expect("first page should place the line from its page origin");
        let second_page_content = text
            .find("-510.236 28.346 m -481.89 28.346 l")
            .expect("second page should place the line from its distinct page origin");
        assert!(first_page_content < second_page_content);
    }

    #[test]
    fn clips_to_physical_sheet_and_retains_overlap_band_geometry_in_actual_pdf() {
        let mut negative_geometry = payload();
        negative_geometry.bounds = OutputBounds {
            min_x: -21.0,
            min_y: 19.0,
            max_x: 6.0,
            max_y: 31.0,
            width: 27.0,
            height: 12.0,
        };
        negative_geometry.drawables = vec![
            OutputDrawable::Line {
                element_id: "overlap-band".to_owned(),
                name: "overlap-band".to_owned(),
                start: OutputPoint { x: -5.0, y: 20.0 },
                end: OutputPoint { x: 5.0, y: 20.0 },
                stroke: OutputStroke {
                    width_mm: 0.18,
                    style: "solid".to_owned(),
                    color_hex: "#31322f".to_owned(),
                },
                fill: None,
            },
            OutputDrawable::Line {
                element_id: "off-paper".to_owned(),
                name: "off-paper".to_owned(),
                start: OutputPoint { x: -20.0, y: 30.0 },
                end: OutputPoint { x: -15.0, y: 30.0 },
                stroke: OutputStroke {
                    width_mm: 0.18,
                    style: "solid".to_owned(),
                    color_hex: "#31322f".to_owned(),
                },
                fill: None,
            },
        ];
        negative_geometry.pages.truncate(1);
        negative_geometry.pages[0].guides[1].label = None;

        let pdf = encode_pdf(&negative_geometry).expect("negative geometry remains exportable");
        let text = String::from_utf8_lossy(&pdf);
        assert!(text.contains("/Count 1"));
        assert!(text.contains("/MediaBox [0 0 595.276 841.89]"));
        let physical_clip = text
            .find("0 0 595.276 841.89 re W n")
            .expect("the drawing stream must clip to the physical page rectangle");
        let retained_overlap = text
            .find("14.173 85.039 m 42.52 85.039 l")
            .expect("negative geometry inside the physical overlap strip remains in the PDF");
        let clipped_off_paper = text
            .find("-28.346 113.386 m -14.173 113.386 l")
            .expect("off-paper geometry uses the fixed (-10,-10) physical origin");
        assert!(physical_clip < retained_overlap && retained_overlap < clipped_off_paper);
    }

    #[test]
    fn preserves_stroke_and_clips_stroke_only_overflow_without_adding_a_pdf_page() {
        let half_stroke_mm = 50.0 * 25.4 / 96.0;
        let stroke_width_mm = 2.0 * half_stroke_mm;
        let stroke_overflow = ResolvedPrintOutputPayload {
            version: 1,
            kind: "print".to_owned(),
            bounds: OutputBounds {
                min_x: -half_stroke_mm,
                min_y: 20.0 - half_stroke_mm,
                max_x: 190.0 + half_stroke_mm,
                max_y: 20.0 + half_stroke_mm,
                width: 190.0 + 2.0 * half_stroke_mm,
                height: stroke_width_mm,
            },
            drawables: vec![OutputDrawable::Line {
                element_id: "wide-stroke".to_owned(),
                name: "wide-stroke".to_owned(),
                start: OutputPoint { x: 0.0, y: 20.0 },
                end: OutputPoint { x: 190.0, y: 20.0 },
                stroke: OutputStroke {
                    width_mm: stroke_width_mm,
                    style: "solid".to_owned(),
                    color_hex: "#31322f".to_owned(),
                },
                fill: None,
            }],
            paper: crate::output::payload::PaperSize {
                width_mm: 210.0,
                height_mm: 297.0,
            },
            overlap_mm: 10.0,
            stride: OutputPoint { x: 190.0, y: 277.0 },
            pages: vec![OutputPrintPage {
                index: 0,
                column: 0,
                row: 0,
                origin: OutputPoint { x: -10.0, y: -10.0 },
                guides: vec![
                    OutputGuide {
                        axis: "vertical".to_owned(),
                        position_mm: 10.0,
                        label: None,
                    },
                    OutputGuide {
                        axis: "vertical".to_owned(),
                        position_mm: 200.0,
                        label: None,
                    },
                    OutputGuide {
                        axis: "horizontal".to_owned(),
                        position_mm: 10.0,
                        label: None,
                    },
                    OutputGuide {
                        axis: "horizontal".to_owned(),
                        position_mm: 287.0,
                        label: None,
                    },
                ],
            }],
        };

        let pdf = encode_pdf(&stroke_overflow).expect("stroke-only overflow remains exportable");
        let text = String::from_utf8_lossy(&pdf);
        assert!(text.contains("/Count 1"));
        assert!(text.contains("/MediaBox [0 0 595.276 841.89]"));
        assert!(text.contains("75 w [] 0 d"));
        let physical_clip = text
            .find("0 0 595.276 841.89 re W n")
            .expect("the drawing stream must clip to the physical page rectangle");
        let full_stroked_path = text
            .find("28.346 85.039 m 566.929 85.039 l\nS")
            .expect("the full stroke path remains present for clipping at the sheet edge");
        assert!(physical_clip < full_stroked_path);
        assert!(stroke_overflow.bounds.max_x > 200.0);
        assert!((stroke_overflow.bounds.max_x - 203.229_166_666_666_66).abs() < 1e-12);
    }

    #[test]
    fn rejects_invalid_overlap() {
        let mut invalid = payload();
        invalid.overlap_mm = 200.0;
        assert!(encode_pdf(&invalid).is_err());
    }

    #[test]
    fn emits_one_closed_pdf_path_for_a_polyline() {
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
            stroke: OutputStroke {
                width_mm: 0.18,
                style: "solid".to_owned(),
                color_hex: "#31322f".to_owned(),
            },
            fill: Some(OutputFill {
                color_hex: "#123456".to_owned(),
                opacity: 0.25,
            }),
        }];
        let pdf = encode_pdf(&polyline).expect("polyline PDF should build");
        let text = String::from_utf8_lossy(&pdf);
        assert!(text.contains("0.071 0.204 0.337 rg"));
        assert!(!text.contains("rg rg"));
        assert!(text.contains("/GSFill0_25 gs"));
        assert!(text.contains("28.346 28.346 m 56.693 28.346 l\n56.693 56.693 l\nh\nB\nQ"));
        assert!(text.contains("0.192 0.196 0.184 RG"));
        assert!(text.contains("/ExtGState << /GSFill0_25"));
    }

    #[test]
    fn emits_a_segmented_fill_as_one_closed_pdf_path() {
        let mut joined = payload();
        joined.drawables = vec![OutputDrawable::JoinedPath {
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
                width_mm: 0.18,
                style: "solid".to_owned(),
                color_hex: "#31322f".to_owned(),
            },
            fill: Some(OutputFill {
                color_hex: "#123456".to_owned(),
                opacity: 0.25,
            }),
        }];
        let pdf = encode_pdf(&joined).expect("segmented filled PDF should build");
        let text = String::from_utf8_lossy(&pdf);
        assert!(text.contains("28.346 28.346 m 56.693 28.346 l\n56.693 56.693 l\nh\nf\nQ"));
        assert!(!text.contains("28.346 28.346 m 56.693 28.346 l\n56.693 56.693 l\nh\nB\nQ"));
        assert!(text.contains("28.346 28.346 m 56.693 28.346 l\nS\n"));
        assert!(text.contains("56.693 28.346 m 56.693 56.693 l\nS\n"));
        assert!(!text.contains("56.693 56.693 l\nh\nS\n"));
        assert!(!text.contains("rg rg"));
        let fill_position = text
            .find("28.346 28.346 m 56.693 28.346 l\n56.693 56.693 l\nh\nf\nQ")
            .expect("fill contour should be emitted");
        let first_stroke_position = text
            .find("28.346 28.346 m 56.693 28.346 l\nS\n")
            .expect("first segment stroke should be emitted");
        let second_stroke_position = text
            .find("56.693 28.346 m 56.693 56.693 l\nS\n")
            .expect("second segment stroke should be emitted");
        assert!(fill_position < first_stroke_position);
        assert!(first_stroke_position < second_stroke_position);
    }

    #[test]
    fn paints_zero_width_closed_geometry_with_fill_only_and_omits_unfilled_strokes() {
        let zero_width = OutputStroke {
            width_mm: 0.0,
            style: "solid".to_owned(),
            color_hex: "#31322f".to_owned(),
        };
        let fill = OutputFill {
            color_hex: "#123456".to_owned(),
            opacity: 0.25,
        };
        let closed_segments = vec![
            OutputPathSegment::Line {
                start: OutputPoint { x: 0.0, y: 0.0 },
                end: OutputPoint { x: 10.0, y: 0.0 },
            },
            OutputPathSegment::Line {
                start: OutputPoint { x: 10.0, y: 0.0 },
                end: OutputPoint { x: 10.0, y: 10.0 },
            },
        ];
        let mut output = payload();
        output.drawables = vec![
            OutputDrawable::JoinedPath {
                element_id: "joined-fill".to_owned(),
                name: "joined-fill".to_owned(),
                segments: closed_segments.clone(),
                stroke: zero_width.clone(),
                fill: Some(fill.clone()),
            },
            OutputDrawable::OffsetLine {
                element_id: "offset-fill".to_owned(),
                name: "offset-fill".to_owned(),
                segments: closed_segments.clone(),
                stroke: zero_width.clone(),
                fill: Some(fill.clone()),
            },
            OutputDrawable::Polyline {
                element_id: "polyline-fill".to_owned(),
                name: "polyline-fill".to_owned(),
                segments: closed_segments,
                closed: true,
                stroke: zero_width.clone(),
                fill: Some(fill),
            },
            OutputDrawable::JoinedPath {
                element_id: "joined-empty".to_owned(),
                name: "joined-empty".to_owned(),
                segments: vec![OutputPathSegment::Line {
                    start: OutputPoint { x: 40.0, y: 0.0 },
                    end: OutputPoint { x: 50.0, y: 0.0 },
                }],
                stroke: zero_width.clone(),
                fill: None,
            },
            OutputDrawable::Polyline {
                element_id: "polyline-empty".to_owned(),
                name: "polyline-empty".to_owned(),
                segments: vec![OutputPathSegment::Line {
                    start: OutputPoint { x: 60.0, y: 0.0 },
                    end: OutputPoint { x: 70.0, y: 0.0 },
                }],
                closed: false,
                stroke: zero_width.clone(),
                fill: None,
            },
            OutputDrawable::Line {
                element_id: "line-empty".to_owned(),
                name: "line-empty".to_owned(),
                start: OutputPoint { x: 70.0, y: 0.0 },
                end: OutputPoint { x: 80.0, y: 0.0 },
                stroke: zero_width.clone(),
                fill: None,
            },
            OutputDrawable::Bezier {
                element_id: "bezier-empty".to_owned(),
                name: "bezier-empty".to_owned(),
                start: OutputPoint { x: 80.0, y: 0.0 },
                control1: OutputPoint { x: 82.0, y: 5.0 },
                control2: OutputPoint { x: 88.0, y: 5.0 },
                end: OutputPoint { x: 90.0, y: 0.0 },
                stroke: zero_width.clone(),
                fill: None,
            },
            OutputDrawable::Arc {
                element_id: "arc-empty".to_owned(),
                name: "arc-empty".to_owned(),
                center: OutputPoint { x: 95.0, y: 20.0 },
                radius: 5.0,
                start_angle_deg: 0.0,
                sweep_angle_deg: 90.0,
                stroke: zero_width,
                fill: None,
            },
        ];
        let pdf = encode_pdf(&output).expect("zero-width PDF paths should build");
        let text = String::from_utf8_lossy(&pdf);

        let fill_only_path = "28.346 28.346 m 56.693 28.346 l\n56.693 56.693 l\nh\nf\nQ\n";
        assert_eq!(text.matches(fill_only_path).count(), 3);
        assert!(!text.contains("h\nB\nQ\n"));
        assert!(!text.contains("28.346 28.346 m 56.693 28.346 l\nS\n"));
        assert!(!text.contains("56.693 28.346 m 56.693 56.693 l\nS\n"));
        assert!(!text.contains("141.732 28.346 m 170.079 28.346 l\nS\n"));
        assert!(!text.contains("198.425 28.346 m 226.772 28.346 l\nS\n"));
        assert!(!text.contains(" 0 w"));
        assert!(text.contains("/GSFill0_25 gs"));
        assert_eq!(text.matches("28.346 0 m 28.346 841.89 l S").count(), 2);
    }

    #[test]
    fn encodes_horizontal_and_vertical_zero_width_lines_with_exact_print_bounds() {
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
                "28.346 28.346 m 56.693 28.346 l\nS\n",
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
                "28.346 28.346 m 28.346 56.693 l\nS\n",
            ),
        ];
        let zero_width = OutputStroke {
            width_mm: 0.0,
            style: "solid".to_owned(),
            color_hex: "#31322f".to_owned(),
        };

        for (name, bounds, start, end, stroke_path) in cases {
            let mut output = payload();
            output.bounds = bounds;
            output.drawables = vec![OutputDrawable::Line {
                element_id: format!("{name}-zero"),
                name: format!("{name}-zero"),
                start,
                end,
                stroke: zero_width.clone(),
                fill: None,
            }];

            assert_eq!(output.bounds.width, bounds.width);
            assert_eq!(output.bounds.height, bounds.height);
            assert!(output.paper.width_mm > 0.0 && output.paper.height_mm > 0.0);
            assert!(validate_print_payload(&output).is_ok());
            let encoded = encode_pdf(&output).expect("zero-width print line should encode");
            let text = String::from_utf8_lossy(&encoded);
            assert!(!text.contains(stroke_path));
            assert!(!text.contains(" 0 w"));
            assert_eq!(text.matches("28.346 0 m 28.346 841.89 l S").count(), 2);

            let mut positive_control = output.clone();
            if let OutputDrawable::Line { stroke, .. } = &mut positive_control.drawables[0] {
                stroke.width_mm = 0.18;
            }
            let positive_encoded =
                encode_pdf(&positive_control).expect("positive-width print line should encode");
            let positive_text = String::from_utf8_lossy(&positive_encoded);
            assert!(positive_text.contains(stroke_path));
        }
    }

    #[test]
    fn emits_each_pdf_fill_color_operator_once_without_a_duplicate_rg_operator() {
        let mut polyline = payload();
        polyline.pages.truncate(1);
        for guide in &mut polyline.pages[0].guides {
            guide.label = None;
        }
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
            stroke: OutputStroke {
                width_mm: 0.18,
                style: "solid".to_owned(),
                color_hex: "#31322f".to_owned(),
            },
            fill: Some(OutputFill {
                color_hex: "#123456".to_owned(),
                opacity: 0.25,
            }),
        }];
        let pdf = encode_pdf(&polyline).expect("filled PDF should build");
        let text = String::from_utf8_lossy(&pdf);
        assert_eq!(text.matches("0.071 0.204 0.337 rg").count(), 1);
        assert!(!text.contains("rg rg"));
    }

    #[test]
    fn preserves_segmented_stroke_topology_and_dash_operators_with_fill() {
        for (style, dash_operator) in [
            ("dashed", "[11.339 8.504] 0 d"),
            ("dotted", "[2.835 5.669] 0 d"),
        ] {
            let mut unfilled = payload();
            unfilled.pages.truncate(1);
            for guide in &mut unfilled.pages[0].guides {
                guide.label = None;
            }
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
                    width_mm: 0.18,
                    style: style.to_owned(),
                    color_hex: "#31322f".to_owned(),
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
            let unfilled_text =
                String::from_utf8_lossy(&encode_pdf(&unfilled).expect("unfilled PDF should build"))
                    .into_owned();
            let filled_text =
                String::from_utf8_lossy(&encode_pdf(&filled).expect("filled PDF should build"))
                    .into_owned();
            let stroke_operator = format!("0.192 0.196 0.184 RG 1 J 1 j 0.51 w {dash_operator}");
            assert_eq!(unfilled_text.matches(&stroke_operator).count(), 2);
            assert_eq!(filled_text.matches(&stroke_operator).count(), 2);
            assert_eq!(unfilled_text.matches("\nS\n").count(), 2);
            assert_eq!(filled_text.matches("\nS\n").count(), 2);
            assert!(filled_text.contains("h\nf\nQ\n"));
            assert!(!filled_text.contains("h\nB\nQ\n"));
            assert!(!filled_text.contains("h\nS\n"));
        }
    }

    fn stroke_content(style: &str) -> String {
        let mut content = String::new();
        push_presented_stroked_path(
            &mut content,
            &OutputPathSegment::Line {
                start: OutputPoint { x: 0.0, y: 0.0 },
                end: OutputPoint { x: 10.0, y: 0.0 },
            },
            &OutputStroke {
                width_mm: 0.18,
                style: style.to_owned(),
                color_hex: "#31322f".to_owned(),
            },
            None,
            OutputPoint { x: 0.0, y: 0.0 },
        );
        content
    }

    #[test]
    fn emits_round_line_cap_and_join_and_keeps_physical_stroke_width() {
        let content = stroke_content("solid");
        assert!(content.contains("1 J 1 j"));
        assert!(content.contains("0.51 w"));
    }

    #[test]
    fn converts_dashed_lengths_from_mm_to_pdf_points() {
        let content = stroke_content("dashed");
        assert!(content.contains("[11.339 8.504] 0 d"));
    }

    #[test]
    fn converts_dotted_lengths_from_mm_to_pdf_points() {
        let content = stroke_content("dotted");
        assert!(content.contains("[2.835 5.669] 0 d"));
    }

    #[test]
    fn emits_supported_ucs2_codes() {
        assert_eq!(pdf_ucs2_hex('A').expect("ASCII should encode"), "<0041>");
        assert_eq!(
            pdf_ucs2_hex('日').expect("Japanese text should encode"),
            "<65E5>"
        );
    }

    #[test]
    fn emits_exact_ucs2_codes_for_latin_and_japanese_text() {
        assert_eq!(
            pdf_text_array("AB", &[2.48, 2.48], 4.96, 4.0).expect("Latin text should encode"),
            "[<0041> 380 <0042> 380] TJ"
        );
        assert_eq!(
            pdf_text_array("日本", &[4.0, 4.0], 8.0, 4.0).expect("Japanese text should encode"),
            "[<65E5> 0 <672C> 0] TJ"
        );
    }

    #[test]
    fn only_composes_complete_mark_runs_without_advance() {
        assert_eq!(
            pdf_glyphs("e\u{0301}B", &[7.0, 0.0, 6.2]),
            vec![('é', 7.0), ('B', 6.2)]
        );
        assert_eq!(
            pdf_glyphs("e\u{0301}", &[7.0, 1.0]),
            vec![('e', 7.0), ('\u{0301}', 1.0)]
        );
        assert_eq!(
            pdf_glyphs("e\u{0301}\u{0308}", &[7.0, 0.0, 0.0]),
            vec![('e', 7.0), ('\u{0301}', 0.0), ('\u{0308}', 0.0)]
        );
    }

    #[test]
    fn rejects_unsupported_bmp_text_explicitly() {
        let error =
            pdf_ucs2_hex('\u{0627}').expect_err("unmapped BMP text should not be silently encoded");
        assert!(error.contains("U+0627"));
        assert!(error.contains("not mapped"));
        assert!(error.contains("UniJIS-UCS2-H"));
    }

    #[test]
    fn rejects_supplement_four_mappings_outside_the_declared_font_supplement() {
        let error = pdf_ucs2_hex('\u{20ac}').expect_err("CID 9354 is outside Supplement 2");
        assert_eq!(
            error,
            "PDF text character U+20AC is not mapped by /UniJIS-UCS2-H"
        );
        assert!(pdf_ucs2_hex('\u{0378}').is_err());
        for codepoint in [0x0001, 0x001f, 0x007f, 0x0085, 0x009f] {
            let character = char::from_u32(codepoint).expect("test codepoint is a scalar");
            assert_eq!(
                pdf_ucs2_hex(character).expect_err("C0/C1 controls are not PDF text"),
                format!("PDF text character U+{codepoint:04X} is not mapped by /UniJIS-UCS2-H")
            );
        }
        assert!(!pdf_ucs2_cmap_supports(0x1_0000));
    }

    #[test]
    fn rejects_text_outside_the_current_ucs2_cmap() {
        let error = pdf_text_array("😀", &[4.0], 4.0, 4.0)
            .expect_err("non-BMP text should not be silently encoded");
        assert!(error.contains("U+1F600"));
        assert!(error.contains("UniJIS-UCS2-H"));
    }

    #[test]
    fn emits_exact_text_local_layout_for_multiline_rotated_mirrored_text() {
        let font_size_mm = 4.0;
        let line_height_mm = 4.8;
        let line_widths_mm = vec![4.96, 8.0];
        let line_advances_mm = vec![vec![2.48, 2.48], vec![4.0, 4.0]];
        let relative =
            text_bounds_relative(font_size_mm, &line_widths_mm, line_height_mm, 30.0, true);
        let text_payload = ResolvedPrintOutputPayload {
            version: 1,
            kind: "print".to_owned(),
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
                background: None,
                color_hex: "#336699".to_owned(),
            }],
            paper: crate::output::payload::PaperSize {
                width_mm: 210.0,
                height_mm: 297.0,
            },
            overlap_mm: 10.0,
            stride: OutputPoint { x: 190.0, y: 277.0 },
            pages: vec![OutputPrintPage {
                index: 0,
                column: 0,
                row: 0,
                origin: OutputPoint { x: -10.0, y: -10.0 },
                guides: vec![
                    OutputGuide {
                        axis: "vertical".to_owned(),
                        position_mm: 10.0,
                        label: None,
                    },
                    OutputGuide {
                        axis: "vertical".to_owned(),
                        position_mm: 200.0,
                        label: None,
                    },
                    OutputGuide {
                        axis: "horizontal".to_owned(),
                        position_mm: 10.0,
                        label: None,
                    },
                    OutputGuide {
                        axis: "horizontal".to_owned(),
                        position_mm: 287.0,
                        label: None,
                    },
                ],
            }],
        };
        let pdf = encode_pdf(&text_payload).expect("text PDF should build");
        let text = String::from_utf8_lossy(&pdf);
        assert!(text.contains("/DW 1000"));
        assert!(text.contains(
            "BT 0.2 0.4 0.6 rg /F1 11.339 Tf -0.866 -0.5 -0.5 0.866 85.039 113.386 Tm [<0041> 380 <0042> 380] TJ ET"
        ));
        assert!(text.contains(
            "BT 0.2 0.4 0.6 rg /F1 11.339 Tf -0.866 -0.5 -0.5 0.866 91.843 101.602 Tm [<65E5> 0 <672C> 0] TJ ET"
        ));
        assert!(!text.contains("BT 0.2 0.4 0.6 RG"));
        assert!(!text.contains("FEFF"));
        assert!((text_payload.bounds.width - relative.width).abs() < 1e-9);
        assert!((text_payload.bounds.height - relative.height).abs() < 1e-9);
    }

    #[test]
    fn full_pdf_build_propagates_unsupported_text_error() {
        let mut unsupported_payload = payload();
        unsupported_payload.drawables.push(OutputDrawable::Text {
            element_id: "unsupported-text".to_owned(),
            name: "unsupported-text".to_owned(),
            text: "ا".to_owned(),
            anchor: OutputPoint { x: 20.0, y: 30.0 },
            font_size_mm: 4.0,
            width_mm: 4.0,
            line_widths_mm: vec![4.0],
            line_advances_mm: vec![vec![4.0]],
            line_cluster_lengths: vec![vec![1]],
            line_height_mm: 4.8,
            rotation_deg: 0.0,
            mirror_x: false,
            background: None,
            color_hex: "#31322f".to_owned(),
        });

        let error = encode_pdf(&unsupported_payload)
            .expect_err("full PDF build should reject unmapped BMP text");
        assert!(error.contains("U+0627"));
        assert!(error.contains("not mapped"));
        assert!(error.contains("UniJIS-UCS2-H"));
    }

    #[test]
    fn consumes_resolved_guide_center_and_keeps_label_off_the_guide_line() {
        let guide = OutputGuide {
            axis: "vertical".to_owned(),
            position_mm: 200.0,
            label: Some(joining_label("1", OutputPoint { x: 205.0, y: 148.5 }, 90.0)),
        };
        let label = guide.label.as_ref().expect("guide should have a label");
        let expected_anchor = centered_text_anchor(
            label.center,
            label.font_size_mm,
            &[label.width_mm],
            label.font_size_mm * OUTPUT_TEXT_LINE_HEIGHT,
            label.rotation_deg,
            false,
        );
        let mut resolved = payload();
        resolved.pages[0]
            .guides
            .iter_mut()
            .find(|candidate| candidate.axis == "vertical" && candidate.position_mm == 200.0)
            .expect("right guide should exist")
            .label = guide.label.clone();
        resolved.pages[1]
            .guides
            .iter_mut()
            .find(|candidate| candidate.axis == "vertical" && candidate.position_mm == 10.0)
            .expect("left guide should exist")
            .label = Some(joining_label("1", OutputPoint { x: 5.0, y: 148.5 }, 90.0));
        let relative = text_bounds_relative(1.0, &[0.62], OUTPUT_TEXT_LINE_HEIGHT, 90.0, false);
        assert!((expected_anchor.x + (relative.min_x + relative.max_x) / 2.0 - 205.0).abs() < 1e-9);
        assert!((expected_anchor.y + (relative.min_y + relative.max_y) / 2.0 - 148.5).abs() < 1e-9);
        let pdf = encode_pdf(&resolved).expect("resolved guide center should build");
        let text = String::from_utf8_lossy(&pdf);
        let expected_text_marker = format!(
            "BT 0.192 0.196 0.184 rg /F1 2.835 Tf 0 1 -1 0 {} {} Tm [<0031> 380] TJ ET",
            pdf_number(pt(expected_anchor.x)),
            pdf_number(pt(expected_anchor.y))
        );
        assert!(text.contains(&expected_text_marker));
    }
}
