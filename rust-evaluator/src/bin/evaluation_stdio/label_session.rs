//! Explicit private preview text mode. Never accepts document or export requests.
use nuinuicad_rust_evaluator::output::label_presentation_for_preview_session;
use serde::{Deserialize, Deserializer};
use serde_json::{json, Value};
use std::io::{self, BufRead, Read, Write};

const POLICY: &str = "native-label-preview-v1";
const MAX_LINE_BYTES: usize = 65_536;
const MAX_REPLY_BYTES: usize = 2 * 1024 * 1024;
const MAX_TEXTS: usize = 64;
const MAX_SAFE_ID: u64 = (1u64 << 53) - 1;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Request {
    id: u64,
    label_presentation: PresentationRequest,
}

#[derive(Deserialize)]
#[serde(tag = "kind", deny_unknown_fields)]
enum PresentationRequest {
    #[serde(rename = "preview-text-v1")]
    Batch {
        texts: Vec<String>,
        #[serde(rename = "expectedFace", default, deserialize_with = "present_face")]
        expected_face: Option<Value>,
    },
}

fn present_face<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Option<Value>, D::Error> {
    let value = Value::deserialize(deserializer)?;
    if !value.is_object() {
        return Err(serde::de::Error::custom(
            "Expected a qualified face object.",
        ));
    }
    Ok(Some(value))
}

#[derive(Default)]
struct Session {
    last_id: u64,
    face: Option<Value>,
}

impl Session {
    fn present(&mut self, request: Request) -> Result<Value, String> {
        let Request {
            id,
            label_presentation,
        } = request;
        let PresentationRequest::Batch {
            texts,
            expected_face,
        } = label_presentation;
        if id == 0 || id > MAX_SAFE_ID || id <= self.last_id {
            return Err("Label request ID is stale or not representable.".into());
        }
        self.last_id = id;
        if texts.len() > MAX_TEXTS {
            return Err("Label batch exceeds item limit.".into());
        }
        // First request explicitly qualifies the process; continuations must
        // identify that exact face. No silent requalification or replacement.
        if self.face != expected_face {
            return Err("The qualified preview label face no longer matches this session.".into());
        }
        let presentation = label_presentation_for_preview_session(texts, expected_face.as_ref())?;
        let face = serde_json::to_value(presentation.face.as_ref().expect("qualified face"))
            .map_err(|_| "Could not serialize qualified label face.".to_owned())?;
        if self.face.as_ref().is_some_and(|prior| prior != &face) {
            return Err("The qualified preview label face changed.".into());
        }
        self.face = Some(face);
        Ok(json!({
            "id": id,
            "payload": {
                "kind": "preview-text-v1",
                "policy": POLICY,
                "qualification": "session-pinned",
                "presentation": presentation
            }
        }))
    }
}

pub(super) fn run() -> Result<(), Box<dyn std::error::Error>> {
    let stdin = io::stdin();
    let mut input = stdin.lock();
    let stdout = io::stdout();
    let mut output = stdout.lock();
    let mut session = Session::default();
    loop {
        let mut line = Vec::new();
        let count = (&mut input)
            .take((MAX_LINE_BYTES + 1) as u64)
            .read_until(b'\n', &mut line)?;
        if count == 0 {
            break;
        }
        if count > MAX_LINE_BYTES || line.last() != Some(&b'\n') {
            return Err("Label frame exceeds bound or is incomplete.".into());
        }
        // Wrong-mode frames fail before any document or output work.
        let request: Request = serde_json::from_slice(&line)?;
        let id = request.id;
        let (reply, retired) = match session.present(request) {
            Ok(value) => (value, false),
            Err(error) => (json!({"id":id,"error":error}), true),
        };
        let bytes = serde_json::to_vec(&reply)?;
        if bytes.len() + 1 > MAX_REPLY_BYTES {
            return Err("Label reply exceeds bound.".into());
        }
        output.write_all(&bytes)?;
        output.write_all(b"\n")?;
        output.flush()?;
        if retired {
            break;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::Request;

    #[test]
    fn private_request_shape_is_distinct_from_document_and_export() {
        let valid = r#"{"id":1,"labelPresentation":{"kind":"preview-text-v1","texts":["A"]}}"#;
        assert!(serde_json::from_str::<Request>(valid).is_ok());
        for invalid in [
            r#"{"id":1,"input":{}}"#,
            r#"{"id":1,"exportOutput":{}}"#,
            r#"{"id":1,"labelPresentation":{"kind":"preview-text-v1","texts":["A"],"expectedFace":null}}"#,
            r#"{"id":1,"labelPresentation":{"kind":"preview-text-v1","texts":["A"],"path":"unused"}}"#,
        ] {
            assert!(serde_json::from_str::<Request>(invalid).is_err());
        }
    }
}
