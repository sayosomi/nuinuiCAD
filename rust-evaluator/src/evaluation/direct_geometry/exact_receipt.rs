//! Evidence for exact retained operations. Inputs include live generations
//! and ordered raw operands. Verification never traverses or rebuilds paths.
use super::*;
use sha2::{Digest, Sha256};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Output {
    pub reference: Object<WirePath>,
    pub path: Object<WirePath>,
    #[serde(default, deserialize_with = "present_measurement")]
    pub measurement: Option<Object<WireNativeMeasurement>>,
}

fn present_measurement<'de, D: Deserializer<'de>>(
    d: D,
) -> Result<Option<Object<WireNativeMeasurement>>, D::Error> {
    Object::deserialize(d).map(Some)
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub(super) enum Operation {
    #[serde(rename_all = "camelCase")]
    OffsetLine {
        sources: Vec<Object<PathInput>>,
        distance: WireNumber,
        side: TangentSide,
        closed: bool,
        suppress_trim_warnings: bool,
    },
    Join {
        paths: Vec<Object<PathInput>>,
        closed: bool,
    },
    Transform {
        path: Object<WirePath>,
        transform: Object<transform::Spec>,
    },
    Reverse {
        path: Object<WirePath>,
    },
    Split {
        source: Object<WirePath>,
        at: [WireNumber; 2],
        station: Object<WireStation>,
    },
}

fn digest(value: impl Serialize) -> Result<[u8; 32], String> {
    let mut hash = Sha256::new();
    serde_json::to_writer(&mut hash, &value).map_err(|e| e.to_string())?;
    Ok(hash.finalize().into())
}
pub(super) fn offset(
    sources: &[Object<PathInput>],
    distance: WireNumber,
    side: &TangentSide,
    closed: bool,
    suppress: bool,
) -> Result<[u8; 32], String> {
    digest(("offsetLine", sources, distance, side, closed, suppress))
}
pub(super) fn join(paths: &[Object<PathInput>], closed: bool) -> Result<[u8; 32], String> {
    digest(("join", paths, closed))
}
fn transform_origin(path: &WirePath, spec: transform::Spec) -> Result<[u8; 32], String> {
    if !matches!(
        path,
        WirePath::NativeRef { .. } | WirePath::OffsetLine { .. }
    ) {
        return Err("Expected a native reference or raw offset".into());
    }
    digest(("transform", path, spec))
}

pub(super) fn transform_path(path: WirePath, spec: transform::Spec) -> Result<Value, String> {
    let origin = transform_origin(&path, spec)?;
    let joined = offset_joined_origin(&path)?;
    let source = resolved_path(path)?;
    if source["kind"] != if joined { "joinedPath" } else { "offsetLine" } {
        return Err("Invalid retained transform source".into());
    }
    let result = segmented_result(&spec.joined(&source, true)?, true)?;
    let measurement = forward_measurement(&result, None)?;
    let references = native_path_reference::retain_packet(
        &[(&result, Some(&measurement))],
        joined,
        Some(origin),
    )?;
    Ok(moved_output(&result, &measurement, &references[0], joined))
}

pub(super) fn reverse(path: &WirePath) -> Result<[u8; 32], String> {
    digest(("reverse", path))
}
pub(super) fn split(
    source: &Value,
    at: [WireNumber; 2],
    index: f64,
    t: f64,
) -> Result<[u8; 32], String> {
    digest(("split", source, at, index, t))
}

fn live(paths: &[Object<PathInput>]) -> Result<(), String> {
    for Object(path) in paths {
        match path {
            PathInput::Certified(Object(receipt)) => receipt.certificate.0.require_live()?,
            PathInput::Path(path) => {
                offset_joined_origin(path)?;
            }
        }
    }
    Ok(())
}

impl Operation {
    pub(super) fn verify(self, outputs: Vec<Object<Output>>) -> Result<Value, String> {
        let count = if matches!(self, Self::Split { .. }) {
            2
        } else {
            1
        };
        if outputs.len() != count {
            return Err("Incorrect exact receipt count".into());
        }
        let origin = match self {
            Self::OffsetLine {
                sources,
                distance,
                side,
                closed,
                suppress_trim_warnings,
            } => {
                live(&sources)?;
                offset(&sources, distance, &side, closed, suppress_trim_warnings)?
            }
            Self::Join { paths, closed } => {
                live(&paths)?;
                join(&paths, closed)?
            }
            Self::Transform { path, transform } => {
                offset_joined_origin(&path.0)?;
                transform_origin(&path.0, transform.0)?
            }
            Self::Reverse { path } => {
                offset_joined_origin(&path.0)?;
                reverse(&path.0)?
            }
            Self::Split {
                source,
                at,
                station,
            } => {
                offset_joined_origin(&source.0)?;
                split(
                    &json!(source.0),
                    at,
                    station.0.segment_index.0,
                    station.0.t.0,
                )?
            }
        };
        native_path_reference::verify_exact(origin, outputs)
    }
}
