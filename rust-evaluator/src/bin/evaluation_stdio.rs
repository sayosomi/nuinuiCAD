use nuinuicad_rust_evaluator::output::{
    export_output_with_label_font, label_presentation_for_texts,
};
use nuinuicad_rust_evaluator::{
    evaluate_document, evaluate_document_with_schedule_receipt, EvaluationInput, EvaluationPayload,
    ExportOutputInput,
};
use serde::{Deserialize, Serialize};
use std::io::{self, BufRead, Write};

#[path = "evaluation_stdio/label_session.rs"]
mod label_session;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct EvaluationRequest {
    id: u64,
    input: EvaluationInput,
    #[serde(default)]
    local_label_presentation: bool,
    #[serde(default)]
    schedule_receipt: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct OutputExportRequest {
    id: u64,
    export_output: ExportOutputInput,
    #[serde(default)]
    require_local_label_font: bool,
}

#[derive(Debug, Deserialize)]
#[serde(untagged)]
enum NativeRequest {
    Evaluation(Box<EvaluationRequest>),
    OutputExport(OutputExportRequest),
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct OutputExportPayload {
    exported: bool,
}

#[derive(Debug, Serialize)]
#[serde(untagged)]
enum EvaluationResponse {
    Success {
        id: u64,
        payload: Box<EvaluationPayload>,
    },
    OutputExportSuccess {
        id: u64,
        payload: OutputExportPayload,
    },
    Error {
        id: u64,
        error: String,
    },
}

fn process_request_line(line: &str) -> Result<String, serde_json::Error> {
    let request: NativeRequest = serde_json::from_str(line)?;
    let response = match request {
        NativeRequest::Evaluation(request) => match if request.schedule_receipt {
            evaluate_document_with_schedule_receipt(request.input)
                .map(|(payload, receipt)| (payload, Some(receipt)))
        } else {
            evaluate_document(request.input).map(|payload| (payload, None))
        } {
            Ok((payload, schedule_receipt)) => {
                if request.local_label_presentation || schedule_receipt.is_some() {
                    let mut value = serde_json::to_value(&payload)?;
                    if request.local_label_presentation {
                        let texts = value["computedGeometry"]
                            .as_array()
                            .into_iter()
                            .flatten()
                            .filter(|g| g["kind"] == "text")
                            .filter_map(|g| g["text"].as_str().map(str::to_owned));
                        let receipt = label_presentation_for_texts(texts);
                        value["labelPresentation"] = serde_json::to_value(receipt)?;
                    }
                    let mut response = serde_json::json!({"id":request.id,"payload":value});
                    if let Some(receipt) = schedule_receipt {
                        response["scheduleReceipt"] = serde_json::to_value(receipt)?;
                    }
                    return serde_json::to_string(&response);
                }
                EvaluationResponse::Success {
                    id: request.id,
                    payload: Box::new(payload),
                }
            }
            Err(error) => EvaluationResponse::Error {
                id: request.id,
                error: error.to_string(),
            },
        },
        NativeRequest::OutputExport(request) => match export_output_with_label_font(
            request.export_output,
            request.require_local_label_font,
        ) {
            Ok(()) => EvaluationResponse::OutputExportSuccess {
                id: request.id,
                payload: OutputExportPayload { exported: true },
            },
            Err(error) => EvaluationResponse::Error {
                id: request.id,
                error,
            },
        },
    };
    Ok(serde_json::to_string(&response).expect("evaluation response must serialize"))
}

fn main() {
    // Explicit private mode has its own framing and can never fall through
    // into the ordinary untagged document/export request parser.
    if std::env::args().skip(1).eq(["--label-presentation-v1"]) {
        if let Err(error) = label_session::run() {
            eprintln!("label presentation session: {error}");
            std::process::exit(1);
        }
        return;
    }
    let stdin = io::stdin();
    let mut stdout = io::BufWriter::new(io::stdout().lock());

    for line in stdin.lock().lines() {
        let line = match line {
            Ok(line) if !line.trim().is_empty() => line,
            Ok(_) => continue,
            Err(error) => {
                eprintln!("evaluation stdio read error: {error}");
                break;
            }
        };

        match process_request_line(&line) {
            Ok(response) => {
                if let Err(error) = writeln!(stdout, "{response}").and_then(|_| stdout.flush()) {
                    eprintln!("evaluation stdio write error: {error}");
                    break;
                }
            }
            Err(error) => eprintln!("evaluation stdio request error: {error}"),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::process_request_line;
    use serde_json::Value;
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn request(id: u64, input: Value) -> String {
        serde_json::json!({ "id": id, "input": input }).to_string()
    }

    fn svg_export_request(id: u64, path: &str, width_mm: f64) -> String {
        serde_json::json!({
            "id": id,
            "exportOutput": {
                "path": path,
                "payload": {
                    "version": 1,
                    "kind": "svg",
                    "bounds": { "minX": 0.0, "minY": 0.0, "maxX": 10.0, "maxY": 10.0, "width": 10.0, "height": 10.0 },
                    "drawables": [{
                        "kind": "line",
                        "elementId": "line",
                        "name": "line",
                        "start": { "x": 0.0, "y": 0.0 },
                        "end": { "x": 10.0, "y": 10.0 },
                        "stroke": { "widthMm": 0.18, "style": "solid", "colorHex": "#31322f" }
                    }],
                    "widthMm": width_mm,
                    "heightMm": 10.0,
                    "contentOrigin": { "x": 0.0, "y": 0.0 }
                }
            }
        }).to_string()
    }

    fn unsupported_pdf_text_export_request(id: u64, path: &str) -> String {
        serde_json::json!({
            "id": id,
            "exportOutput": {
                "path": path,
                "payload": {
                    "version": 1,
                    "kind": "print",
                    "bounds": { "minX": 0.0, "minY": 0.0, "maxX": 4.0, "maxY": 4.0, "width": 4.0, "height": 4.0 },
                    "drawables": [{
                        "kind": "text",
                        "elementId": "text",
                        "name": "text",
                        "text": "😀",
                        "anchor": { "x": 0.0, "y": 0.0 },
                        "fontSizeMm": 4.0,
                        "widthMm": 4.0,
                        "lineWidthsMm": [4.0],
                        "lineAdvancesMm": [[4.0]],
                        "lineClusterLengths": [[1]],
                        "lineHeightMm": 4.8,
                        "rotationDeg": 0.0,
                        "mirrorX": false,
                        "colorHex": "#31322f"
                    }],
                    "paper": { "widthMm": 210.0, "heightMm": 297.0 },
                    "overlapMm": 0.0,
                    "stride": { "x": 210.0, "y": 297.0 },
                    "pages": [{
                        "index": 0,
                        "column": 0,
                        "row": 0,
                        "origin": { "x": 0.0, "y": 0.0 },
                        "guides": []
                    }]
                }
            }
        })
        .to_string()
    }

    fn temporary_export_path(label: &str) -> String {
        let nonce = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("clock should be after epoch")
            .as_nanos();
        std::env::temp_dir()
            .join(format!("nuinuicad-{label}-{nonce}.svg"))
            .to_string_lossy()
            .into_owned()
    }

    #[test]
    fn returns_success_with_the_request_id_and_existing_payload() {
        let response = process_request_line(&request(7, serde_json::json!({ "elements": [] })))
            .expect("success response");
        let value: Value = serde_json::from_str(&response).expect("valid response JSON");
        assert_eq!(value["id"], 7);
        assert!(value["payload"].is_object());
        assert!(value["payload"]["computedGeometry"].is_array());
    }

    #[test]
    fn returns_evaluation_errors_with_the_request_id() {
        let response = process_request_line(&request(
            11,
            serde_json::json!({
                "elements": [],
                "scalarProgram": { "statements": "not-an-array" }
            }),
        ))
        .expect("error response");
        let value: Value = serde_json::from_str(&response).expect("valid response JSON");
        assert_eq!(value["id"], 11);
        assert!(value["error"].as_str().is_some());
    }

    #[test]
    fn processes_multiple_line_delimited_requests_independently() {
        let first = process_request_line(&request(1, serde_json::json!({ "elements": [] })))
            .expect("first response");
        let second = process_request_line(&request(2, serde_json::json!({ "elements": [] })))
            .expect("second response");
        assert_eq!(serde_json::from_str::<Value>(&first).unwrap()["id"], 1);
        assert_eq!(serde_json::from_str::<Value>(&second).unwrap()["id"], 2);
    }

    #[test]
    fn exports_svg_through_the_distinct_stdio_envelope() {
        let path = temporary_export_path("valid");
        let response =
            process_request_line(&svg_export_request(13, &path, 10.0)).expect("export response");
        let value: Value = serde_json::from_str(&response).expect("valid response JSON");
        assert_eq!(value["id"], 13);
        assert_eq!(value["payload"]["exported"], true, "{value}");
        let svg = fs::read_to_string(&path).expect("SVG should be written");
        assert!(svg.contains(r#"width="10mm" height="10mm""#));
        fs::remove_file(path).expect("temporary SVG should be removable");
    }

    #[test]
    fn encoding_failure_does_not_touch_an_existing_file() {
        let path = temporary_export_path("invalid");
        fs::write(&path, "existing").expect("fixture should be written");
        let response = process_request_line(&svg_export_request(17, &path, 0.0))
            .expect("export error response");
        let value: Value = serde_json::from_str(&response).expect("valid response JSON");
        assert_eq!(value["id"], 17);
        assert!(value["error"].as_str().is_some());
        assert_eq!(fs::read_to_string(&path).unwrap(), "existing");
        fs::remove_file(path).expect("temporary SVG should be removable");
    }

    #[test]
    fn unsupported_pdf_text_does_not_touch_an_existing_file() {
        let path = temporary_export_path("unsupported-pdf-text");
        fs::write(&path, "existing").expect("fixture should be written");
        let response = process_request_line(&unsupported_pdf_text_export_request(19, &path))
            .expect("export error response");
        let value: Value = serde_json::from_str(&response).expect("valid response JSON");
        assert_eq!(value["id"], 19);
        assert!(value["error"]
            .as_str()
            .is_some_and(|error| error.contains("U+1F600")));
        assert_eq!(fs::read_to_string(&path).unwrap(), "existing");
        fs::remove_file(path).expect("temporary fixture should be removable");
    }
}
