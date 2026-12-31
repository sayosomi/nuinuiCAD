//! Only a native construction or a certified operation can supply handles.
use super::*;
use native_path_reference::{certify_batch, digest, OrdinaryOrigin};
use ordinary_descendant::Side;

#[derive(Clone, Copy, PartialEq)]
struct Handle {
    angle: f64,
    length: f64,
}
#[derive(Clone, Copy, PartialEq)]
pub(super) struct Handles {
    start: Handle,
    end: Handle,
}
impl Handles {
    fn read(shape: &Value) -> Result<Self, String> {
        Ok(Self {
            start: Handle {
                angle: native_number(shape, "startHandleAngleDeg")?,
                length: native_number(shape, "startHandleLength")?,
            },
            end: Handle {
                angle: native_number(shape, "endHandleAngleDeg")?,
                length: native_number(shape, "endHandleLength")?,
            },
        })
    }
    pub(super) fn apply(self, shape: &mut Value) {
        shape["startHandleAngleDeg"] = json!(self.start.angle);
        shape["startHandleLength"] = json!(self.start.length);
        shape["endHandleAngleDeg"] = json!(self.end.angle);
        shape["endHandleLength"] = json!(self.end.length);
    }
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Source {
    path: Object<WirePath>,
    certificate: Object<OrdinaryToken>,
}
impl Source {
    fn resolve(&self) -> Result<Value, String> {
        let mut path = json!(self.path);
        self.certificate.0.bezier(&path, None)?.apply(&mut path);
        Ok(path)
    }
}

#[derive(Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub(super) enum Operation {
    #[serde(rename_all = "camelCase")]
    Construct {
        start: [WireNumber; 2],
        start_angle: WireNumber,
        start_length: WireNumber,
        intermediates: Vec<Object<Knot>>,
        end: [WireNumber; 2],
        end_angle: WireNumber,
        end_length: WireNumber,
    },
    Reverse {
        source: Object<Source>,
    },
    Split {
        source: Object<Source>,
        at: [WireNumber; 2],
    },
    ExtendTrim {
        source: Object<Source>,
        endpoint: PathEndpoint,
        target: [WireNumber; 2],
    },
}

pub(super) fn output(shape: Value, operation: [u8; 32]) -> Result<(Value, OrdinaryOrigin), String> {
    let handles = Handles::read(&shape)?;
    let path = identity_free_geometry_value(&shape).ok_or("Invalid Bezier projection")?;
    let wire = serde_json::from_value::<WirePath>(path.clone()).map_err(|e| e.to_string())?;
    if !matches!(wire, WirePath::BezierCurve { .. }) || digest(&json!(wire))? != digest(&path)? {
        return Err("Invalid Bezier receipt".into());
    }
    Ok((
        json!({"path":path}),
        OrdinaryOrigin::Bezier { operation, handles },
    ))
}

impl Operation {
    fn receipt(&self, side: Option<Side>) -> Result<[u8; 32], String> {
        if matches!(self, Self::Split { .. }) != side.is_some() {
            return Err("Invalid Bezier side".into());
        }
        digest(&json!({"operation":self,"side":side}))
    }
    pub(super) fn verify(
        self,
        token: OrdinaryToken,
        path: WirePath,
        side: Option<Side>,
    ) -> Result<Value, String> {
        match &self {
            Self::Construct { .. } => {}
            Self::Reverse { source }
            | Self::Split { source, .. }
            | Self::ExtendTrim { source, .. } => {
                source.0.resolve()?;
            }
        }
        token.bezier(&json!(path), Some(self.receipt(side)?))?;
        Ok(json!({}))
    }
    pub(super) fn process(self) -> Result<Value, String> {
        if let Self::Split { source, at } = &self {
            let input = source.0.resolve()?;
            let inherited = Handles::read(&input)?;
            let (near, far) = split_identity_free_geometry(
                &input,
                SplitOrigin::Ordinary,
                measurement_point(*at)?,
            )
            .map_err(|e| format!("Split failed: {e}"))?;
            let half = |mut shape: Value, side| {
                inherited.apply(&mut shape);
                super::super::split_line_evaluator::refresh_split_bezier_measurements(&mut shape)
                    .ok_or("Invalid split handles")?;
                output(shape, self.receipt(Some(side))?)
            };
            let (mut near, a) = half(near, Side::Near)?;
            let (mut far, b) = half(far, Side::Far)?;
            certify_batch([(&mut near, a), (&mut far, b)], true)?;
            return Ok(json!({"near":near,"far":far}));
        }
        let receipt = self.receipt(None)?;
        let shape = match self {
            Self::Construct {
                start,
                start_angle,
                start_length,
                intermediates,
                end,
                end_angle,
                end_length,
            } => {
                let native = construct(Geometry::Bezier {
                    start,
                    start_angle,
                    start_length,
                    intermediates,
                    end,
                    end_angle,
                    end_length,
                })?;
                let mut path = json!({"kind":"bezierCurve","segments":native["segments"],"length":native["length"]});
                Handles {
                    start: Handle {
                        angle: start_angle.0,
                        length: start_length.0,
                    },
                    end: Handle {
                        angle: end_angle.0,
                        length: end_length.0,
                    },
                }
                .apply(&mut path);
                path
            }
            Self::Reverse { source } => {
                let path = source.0.resolve()?;
                let mut reversed =
                    reverse_identity_free_path(&path).ok_or("Invalid Bezier reverse")?;
                super::super::path_reverse_geometry::reverse_bezier_handles(&mut reversed)
                    .ok_or("Missing Bezier handles")?;
                reversed
            }
            Self::ExtendTrim {
                source,
                endpoint,
                target,
            } => {
                let path = source.0.resolve()?;
                let key = match endpoint {
                    PathEndpoint::Start => "start",
                    PathEndpoint::End => "end",
                };
                let p = measurement_point(target)?;
                super::super::endpoint_move::move_bezier_shape(&path, key, [p.x, p.y], "", |_| {
                    Ok(())
                })?
                .0
            }
            Self::Split { .. } => unreachable!(),
        };
        let (mut result, origin) = output(shape, receipt)?;
        certify_batch([(&mut result, origin)], true)?;
        Ok(result)
    }
}
