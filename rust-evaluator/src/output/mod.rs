mod label_font;
mod label_font_pdf;
mod payload;
mod pdf;
mod svg;

use serde::Deserialize;
use std::fs;

pub use label_font::label_presentation_for_texts;

/// Private native preview-session transport. The owner must enforce the
/// first/continuation envelope and retire its process on failure. This is
/// process-pinned qualification, NOT the authoritative current-face check
/// performed by export_output_with_label_font.
pub fn label_presentation_for_preview_session(
    texts: Vec<String>,
    expected_face: Option<&serde_json::Value>,
) -> Result<label_font::LabelPresentation, String> {
    let expected = expected_face
        .map(|value| serde_json::from_value::<label_font::LabelFontIdentity>(value.clone()))
        .transpose()
        .map_err(|_| "Invalid qualified label face.".to_owned())?;
    if let Some(identity) = &expected {
        if &label_font::local_face()?.identity != identity {
            return Err("The qualified preview label face changed.".into());
        }
    }
    // Same existing native shaping and deduplication owner as ordinary
    // document presentation. No alternative renderer or font payload.
    let presentation = label_presentation_for_texts(texts);
    if let Some(error) = &presentation.error {
        return Err(error.clone());
    }
    let Some(face) = &presentation.face else {
        return Err("No qualified preview label face.".into());
    };
    // Repeat the existing process metadata check before publishing. This
    // deliberately does not reselect installed faces or replace export's
    // stronger current_face_for check.
    if &label_font::local_face()?.identity != face
        || expected.as_ref().is_some_and(|identity| identity != face)
    {
        return Err("The qualified preview label face changed.".into());
    }
    Ok(presentation)
}

pub use payload::{ResolvedPrintOutputPayload, ResolvedSvgOutputPayload};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExportOutputInput {
    pub path: String,
    pub payload: serde_json::Value,
    /// A one-export physical compensation, never part of the canonical plan.
    #[serde(default)]
    pub pdf_calibration: Option<PdfCalibrationFactors>,
}

#[derive(Debug, Deserialize, Clone, Copy)]
#[serde(deny_unknown_fields)]
pub struct PdfCalibrationFactors {
    pub x: f64,
    pub y: f64,
}

impl PdfCalibrationFactors {
    fn validate(self) -> Result<(), String> {
        let admissible = |factor: f64| factor.is_finite() && (0.5..=2.0).contains(&factor);
        if !admissible(self.x) || !admissible(self.y) {
            return Err("PDF calibration factors must be finite and between 50% and 200%.".into());
        }
        Ok(())
    }
}

pub fn export_output(input: ExportOutputInput) -> Result<(), String> {
    export_output_with_label_font(input, false)
}

/// Native host exports must carry the font identity that actually owned
/// their preview. Legacy low-level geometry fixture exports remain explicit.
pub fn export_output_with_label_font(
    mut input: ExportOutputInput,
    require_local: bool,
) -> Result<(), String> {
    let identity = input
        .payload
        .as_object_mut()
        .and_then(|p| p.remove("labelFont"))
        .map(serde_json::from_value::<label_font::LabelFontIdentity>)
        .transpose()
        .map_err(|e| format!("Invalid label font receipt: {e}"))?;
    let face = identity
        .as_ref()
        .map(label_font::current_face_for)
        .transpose()?;
    let bytes = match input
        .payload
        .get("kind")
        .and_then(serde_json::Value::as_str)
    {
        Some("svg") => {
            if input.pdf_calibration.is_some() {
                return Err("Printer calibration applies to PDF only.".into());
            }
            let payload: ResolvedSvgOutputPayload = serde_json::from_value(input.payload)
                .map_err(|error| format!("Invalid SVG output payload: {error}"))?;
            if require_local
                && face.is_none()
                && payload
                    .drawables
                    .iter()
                    .any(|d| matches!(d, payload::OutputDrawable::Text { .. }))
            {
                return Err(
                    "No current licensed local label font is available for SVG output.".into(),
                );
            }
            svg::encode_svg_with_font(&payload, face)?.into_bytes()
        }
        Some("print") => {
            let payload: ResolvedPrintOutputPayload = serde_json::from_value(input.payload)
                .map_err(|error| format!("Invalid PDF output payload: {error}"))?;
            if require_local
                && face.is_none()
                && (payload
                    .drawables
                    .iter()
                    .any(|d| matches!(d, payload::OutputDrawable::Text { .. }))
                    || payload
                        .pages
                        .iter()
                        .any(|p| p.guides.iter().any(|g| g.label.is_some())))
            {
                return Err(
                    "No current licensed local label font is available for PDF output.".into(),
                );
            }
            pdf::encode_pdf_with_font(&payload, face, input.pdf_calibration)?
        }
        Some(kind) => return Err(format!("Unsupported output payload kind: {kind}")),
        None => return Err("Output payload kind is required".to_owned()),
    };
    fs::write(&input.path, bytes).map_err(|error| format!("Could not write output file: {error}"))
}
