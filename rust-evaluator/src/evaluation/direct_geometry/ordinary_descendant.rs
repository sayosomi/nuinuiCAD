//! Explicit ordinary lineage. Raw traversal never issues a certificate.
use super::super::split_line_evaluator::split_identity_free_geometry;
use super::*;
use native_path_reference::{certify_batch, digest, OrdinaryOrigin};

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Operand {
    path: Object<WirePath>,
    #[serde(
        default,
        deserialize_with = "read_certificate",
        skip_serializing_if = "Option::is_none"
    )]
    certificate: Option<Object<OrdinaryToken>>,
}

#[derive(Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub(super) enum Operation {
    Join {
        paths: Vec<Object<Operand>>,
        closed: bool,
    },
    ExtendTrim {
        source: Object<Operand>,
        endpoint: PathEndpoint,
        target: [WireNumber; 2],
    },
    Transform {
        source: Object<Operand>,
        transform: Object<transform::Spec>,
    },
    Reverse {
        source: Object<Operand>,
    },
    Split {
        source: Object<Operand>,
        at: [WireNumber; 2],
    },
    Extract {
        source: Object<Operand>,
        left: Object<WireExtractBoundary>,
        right: Object<WireExtractBoundary>,
    },
}
#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) enum Side {
    Near,
    Far,
}

impl Operand {
    fn resolve(&self, allow_raw_primitive: bool) -> Result<Value, String> {
        if let Some(token) = &self.certificate {
            if !allow_raw_primitive && matches!(self.path.0, WirePath::BezierCurve { .. }) {
                return Err("Bezier edits require bezierProcess".into());
            }
            return certified_path(&self.path.0, &token.0);
        }
        if !allow_raw_primitive
            || !matches!(
                self.path.0,
                WirePath::Line { .. }
                    | WirePath::ArcLine { .. }
                    | WirePath::BezierCurve { .. }
                    | WirePath::Polyline { .. }
            )
        {
            return Err("Expected certified ordinary path".into());
        }
        let path = json!(self.path);
        validate_path(&path)?;
        Ok(path)
    }
}

pub(super) fn receipt(path: WirePath) -> Result<Value, String> {
    match path {
        WirePath::Line { .. }
        | WirePath::ArcLine { .. }
        | WirePath::JoinedPath { .. }
        | WirePath::Polyline { .. } => Ok(json!(path)),
        _ => Err("Unsupported ordinary receipt".into()),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Legacy {
    path: Object<WirePath>,
    extraction_stations: Option<Object<WireExtractionStations>>,
}

fn origin(
    operation: [u8; 32],
    side: Option<Side>,
    stations: Option<&Value>,
    legacy: Option<&Value>,
) -> Result<OrdinaryOrigin, String> {
    let raw_stations = legacy.and_then(|r| r.get("extractionStations"));
    Ok(OrdinaryOrigin::Derived {
        legacy: legacy.map(|r| digest(&r["path"])).transpose()?,
        operation,
        output: digest(&json!({"side":side,"stations":stations,"legacyStations":raw_stations}))?,
    })
}

// Preserve the numeric owner's stored lengths and unwrapped angles. Check
// representability in the exact wire type without raw geometric revalidation.
fn projected(shape: &Value) -> Result<Value, String> {
    let path = identity_free_geometry_value(shape).ok_or("Invalid ordinary result")?;
    let wire = serde_json::from_value::<WirePath>(path.clone()).map_err(|e| e.to_string())?;
    if digest(&receipt(wire)?)? != digest(&path)? {
        return Err("Invalid ordinary result projection".into());
    }
    Ok(json!({"path":path}))
}

impl Operation {
    fn inputs(&self) -> Result<Vec<Value>, String> {
        match self {
            Self::Join { paths, .. } => {
                if !paths.iter().any(|p| p.0.certificate.is_some()) {
                    return Err("Nested join requires a certified operand".into());
                }
                paths.iter().map(|p| p.0.resolve(true)).collect()
            }
            // A primitive extract constructs an ordinary joined result itself.
            // An uncertified raw joined source remains categorically ineligible.
            Self::Extract { source, .. } => Ok(vec![source.0.resolve(true)?]),
            Self::Transform { source, .. } => {
                if !matches!(
                    source.0.path.0,
                    WirePath::Line { .. }
                        | WirePath::ArcLine { .. }
                        | WirePath::Polyline { .. }
                        | WirePath::JoinedPath { .. }
                ) {
                    return Err(
                        "Transform requires a certified segment, arc, polyline or ordinary join"
                            .into(),
                    );
                }
                Ok(vec![source.0.resolve(false)?])
            }
            Self::ExtendTrim { source, .. }
            | Self::Reverse { source }
            | Self::Split { source, .. } => Ok(vec![source.0.resolve(false)?]),
        }
    }

    pub(super) fn verify(
        self,
        token: OrdinaryToken,
        path: WirePath,
        side: Option<Side>,
        stations: Option<Object<WireExtractionStations>>,
        legacy: Option<Object<Legacy>>,
    ) -> Result<Value, String> {
        self.inputs()?;
        let stations = stations.map(|s| s.0.receipt()).transpose()?;
        let legacy = match legacy {
            Some(Object(raw)) => {
                let path = if matches!(raw.path.0, WirePath::Polyline { .. }) {
                    receipt(raw.path.0)?
                } else {
                    ordinary_receipt(raw.path.0)?
                };
                Some(json!({"path":path,
                    "extractionStations":raw.extraction_stations.map(|s|s.0.receipt()).transpose()?}))
            }
            None => None,
        };
        token.verify(
            &receipt(path)?,
            Some(origin(
                digest(&json!(self))?,
                side,
                stations.as_ref(),
                legacy.as_ref(),
            )?),
        )?;
        Ok(json!({}))
    }

    // Re-run the original raw operation only for lazy SDK custody. The
    // certified calculation below always consumes its own exact inputs.
    fn replay(&self, paths: Vec<Object<WirePath>>) -> Result<Value, String> {
        let operands = match self {
            Self::Join { paths, .. } => paths.as_slice(),
            Self::Reverse { source }
            | Self::Split { source, .. }
            | Self::Extract { source, .. }
                if matches!(
                    source.0.path.0,
                    WirePath::JoinedPath { .. } | WirePath::Polyline { .. }
                ) =>
            {
                std::slice::from_ref(source)
            }
            _ => return Err("Unsupported legacy replay".into()),
        };
        if paths.len() != operands.len() {
            return Err("Invalid legacy operands".into());
        }
        for (raw, operand) in paths.iter().zip(operands) {
            let value = json!(raw);
            if let Some(token) = &operand.0.certificate {
                token.0.verify_legacy(&value)?;
            } else if digest(&value)? != digest(&json!(operand.0.path))? {
                return Err("Wrong legacy operand".into());
            }
        }
        let mut paths = paths.into_iter().map(|p| p.0);
        match self {
            Self::Join { closed, .. } => join_result(
                false,
                None,
                paths.map(|p| Object(PathInput::Path(p))).collect(),
                *closed,
                None,
            ),
            Self::Reverse { .. } => reverse_result(false, paths.next().unwrap(), None),
            Self::Split { at, .. } => split_result(false, paths.next().unwrap(), *at, None),
            Self::Extract { left, right, .. } => {
                extract_result(paths.next().unwrap(), left.0, right.0, None)
            }
            _ => unreachable!(),
        }
    }

    pub(super) fn derive(self, legacy: Option<Vec<Object<WirePath>>>) -> Result<Value, String> {
        let inputs = self.inputs()?;
        let legacy = legacy.map(|paths| self.replay(paths)).transpose()?;
        let operation = digest(&json!(self))?;
        let mut result = match self {
            Self::Join { closed, .. } => projected(&join_identity_free_paths(
                &inputs,
                closed,
                &vec![false; inputs.len()],
            )?)?,
            Self::ExtendTrim {
                endpoint, target, ..
            } => {
                let end = match endpoint {
                    PathEndpoint::Start => "start",
                    PathEndpoint::End => "end",
                };
                let path = simple_endpoint_path(&inputs[0], end, wire_point(target)?)?;
                json!({"path":path})
            }
            Self::Transform { transform, .. } => projected(&if inputs[0]["kind"] == "polyline" {
                transform.0.polyline(&inputs[0])?
            } else if inputs[0]["kind"] == "joinedPath" {
                transform.0.joined(&inputs[0], false)?
            } else {
                transform.0.path(&inputs[0])?
            })?,
            Self::Reverse { .. } => projected(
                &reverse_identity_free_path(&inputs[0]).ok_or("Cannot reverse ordinary path")?,
            )?,
            Self::Split { at, .. } => {
                let (near, far) = split_identity_free_geometry(
                    &inputs[0],
                    SplitOrigin::Ordinary,
                    measurement_point(at)?,
                )
                .map_err(|e| format!("Split failed: {e}"))?;
                let (mut near, mut far) = (projected(&near)?, projected(&far)?);
                certify_batch(
                    [
                        (
                            &mut near,
                            origin(
                                operation,
                                Some(Side::Near),
                                None,
                                legacy.as_ref().map(|r| &r["near"]),
                            )?,
                        ),
                        (
                            &mut far,
                            origin(
                                operation,
                                Some(Side::Far),
                                None,
                                legacy.as_ref().map(|r| &r["far"]),
                            )?,
                        ),
                    ],
                    true,
                )?;
                return Ok(json!({"near":near,"far":far}));
            }
            Self::Extract { left, right, .. } => {
                let interval = extract_identity_free_interval(
                    &inputs[0],
                    &left.0.native()?,
                    &right.0.native()?,
                )
                .map_err(extraction_error)?;
                let mut result = projected(&interval.geometry)?;
                result["extractionStations"] = extraction_stations(&interval);
                result
            }
        };
        let receipt = origin(
            operation,
            None,
            result.get("extractionStations"),
            legacy.as_ref(),
        )?;
        certify_batch([(&mut result, receipt)], true)?;
        Ok(result)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn call(request: Value) -> Result<Value, String> {
        construct(serde_json::from_value(request).unwrap())
    }
    fn root() -> Value {
        json!({"op":"join","certificate":"ordinary","closed":false,"paths":[
            {"kind":"line","start":{"x":0,"y":0},"end":{"x":10,"y":0},"length":10,"startAngleDeg":0,"endAngleDeg":0}
        ]})
    }

    #[test]
    fn certified_chain_requires_actual_live_sources_and_parameters() {
        native_path_reference::initialize("a".repeat(32)).unwrap();
        let a = call(root()).unwrap();
        let b = call(root()).unwrap();
        let derive = |op: Value| call(json!({"op":"ordinaryDerive","operation":op}));
        let nested = json!({"kind":"join","paths":[a],"closed":false});
        let joined = derive(nested.clone()).unwrap();
        assert_eq!(joined["path"], a["path"]);
        let mut verify = json!({"op":"ordinaryVerifyDerived","operation":nested,"path":joined["path"],"certificate":joined["certificate"]});
        call(verify.clone()).unwrap();
        verify["operation"]["paths"][0] = b.clone();
        assert!(call(verify).is_err());
        let reverse = derive(json!({"kind":"reverse","source":joined})).unwrap();
        let split = json!({"kind":"split","source":reverse,"at":[4,0]});
        let pair = derive(split.clone()).unwrap();
        let mut verify = json!({"op":"ordinaryVerifyDerived","operation":split,"side":"near","path":pair["near"]["path"],"certificate":pair["near"]["certificate"]});
        call(verify.clone()).unwrap();
        verify["operation"]["at"] = json!([5, 0]);
        assert!(call(verify).is_err());
        let extract = json!({"kind":"extract","source":pair["near"],"left":{"kind":"start"},"right":{"kind":"end"}});
        let interval = derive(extract).unwrap();
        let trim = |source: &Value, end: &str, x: i32| {
            call(json!({"op":"ordinaryExtendTrim","path":source["path"],"certificate":source["certificate"],"endpoint":end,"target":[x,0]})).unwrap()
        };
        let first = trim(&interval, "start", 9);
        assert_eq!(trim(&first, "end", 6)["path"]["length"], 3.);
        assert_eq!(first["path"]["length"], 5.);
        for source in [a.clone(), reverse, pair["near"].clone(), interval] {
            assert!(derive(json!({"kind":"reverse","source":{"path":source["path"]}})).is_err());
        }
        call(json!({"op":"ordinaryRelease","certificate":a["certificate"]})).unwrap();
        let fresh = call(root()).unwrap();
        assert_eq!(
            fresh["certificate"]["ordinarySlot"],
            a["certificate"]["ordinarySlot"]
        );
        assert!(derive(nested).is_err());
    }
}
