//! Edge operands are live native references or exact certified receipts.
use super::native_path_reference::{self as store, NativePathProof, OrdinaryOrigin};
use super::*;
use crate::evaluation::edge_extend_evaluator::select_edge_intersection;
use crate::evaluation::endpoint_move::move_bezier_shape;

// Restrict the issuing boundary to actual native constructors. In particular,
// a raw reverse, split or endpoint request cannot recertify supplied geometry.
#[derive(Deserialize, Serialize)]
#[serde(
    tag = "op",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub(super) enum Construction {
    Segment {
        start: [WireNumber; 2],
        end: [WireNumber; 2],
    },
    CommonTangent {
        first: Box<Object<PathInput>>,
        second: Box<Object<PathInput>>,
        kind: TangentKind,
        side: TangentSide,
    },
    Polyline {
        points: Vec<[WireNumber; 2]>,
        closed: bool,
    },
    PolarLine {
        start: [WireNumber; 2],
        angle: WireNumber,
        length: WireNumber,
    },
    Arc {
        center: [WireNumber; 2],
        radius: WireNumber,
        start_angle: WireNumber,
        end_angle: WireNumber,
        direction: ArcDirection,
    },
    Through {
        point1: [WireNumber; 2],
        point2: [WireNumber; 2],
        point3: [WireNumber; 2],
        start_angle: WireNumber,
        end_angle: WireNumber,
    },
}
impl Construction {
    pub(super) fn origin(&self) -> Result<OrdinaryOrigin, String> {
        Ok(OrdinaryOrigin::Primitive(store::digest(&json!(self))?))
    }
    pub(super) fn issue(self) -> Result<Value, String> {
        let origin = self.origin()?;
        let path = match self {
            Self::Segment { start, end } => line_path(construct(Geometry::Segment { start, end })?),
            Self::CommonTangent {
                first,
                second,
                kind,
                side,
            } => line_path(common_tangent_result(first.0, second.0, kind, side)?),
            Self::Polyline { points, closed } => {
                construct(Geometry::Polyline { points, closed })?["path"].take()
            }
            Self::PolarLine {
                start,
                angle,
                length,
            } => line_path(construct(Geometry::PolarLine {
                start,
                angle,
                length,
            })?),
            Self::Arc {
                center,
                radius,
                start_angle,
                end_angle,
                direction,
            } => construct(Geometry::Arc {
                center,
                radius,
                start_angle,
                end_angle,
                direction,
            })?["path"]
                .take(),
            Self::Through {
                point1,
                point2,
                point3,
                start_angle,
                end_angle,
            } => construct(Geometry::Through {
                point1,
                point2,
                point3,
                start_angle,
                end_angle,
            })?["path"]
                .take(),
        };
        validate_path(&path)?;
        let mut result = json!({"path":path});
        store::certify_batch([(&mut result, origin)], true)?;
        Ok(result)
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Operation {
    sources: [Object<PathInput>; 2],
    endpoints: [PathEndpoint; 2],
    intersection_index: WireNumber,
}

#[derive(Deserialize)]
#[serde(untagged)]
pub(super) enum Output {
    Ordinary(Object<Receipt>),
    Retained(Object<Retained>),
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Retained {
    reference: Object<WirePath>,
    path: Object<WirePath>,
    measurement: Object<WireNativeMeasurement>,
}

pub(super) fn token(path: &WirePath) -> Result<(&str, &str, &str), String> {
    match path {
        WirePath::NativeRef {
            instance,
            slot,
            generation,
        } => Ok((instance, slot, generation)),
        _ => Err("Expected retained edge reference".into()),
    }
}

pub(super) struct Resolved<'a> {
    pub(super) path: Value,
    joined: Option<bool>,
    pub(super) generation: &'a str,
}

impl PathInput {
    pub(super) fn resolve_native(&self) -> Result<Resolved<'_>, String> {
        match self {
            Self::Path(reference) => {
                let (instance, slot, generation) = token(reference)?;
                let joined = offset_joined_origin(reference)?;
                let path = store::read(instance, slot, generation)?;
                if path["kind"] != if joined { "joinedPath" } else { "offsetLine" } {
                    return Err("Invalid retained edge origin".into());
                }
                Ok(Resolved {
                    path,
                    joined: Some(joined),
                    generation,
                })
            }
            Self::Certified(Object(receipt)) => {
                let cert = &receipt.certificate.0;
                let path = receipt.resolve()?;
                Ok(Resolved {
                    path,
                    joined: None,
                    generation: &cert.generation,
                })
            }
        }
    }
}

fn ordinary_move(
    path: &Value,
    end: &str,
    target: Point,
    proof: [u8; 32],
) -> Result<(Value, OrdinaryOrigin), String> {
    let p = [target.x, target.y];
    let moved = match path["kind"].as_str() {
        Some("bezierCurve") => {
            return bezier_operation::output(
                move_bezier_shape(path, end, p, "", |_| Ok(()))?.0,
                proof,
            )
        }
        Some("joinedPath") => moved_receipt(path, end, target)?,
        Some("line" | "arcLine" | "polyline") => simple_endpoint_path(path, end, point(p)?)?,
        _ => return Err("Unsupported edge source".into()),
    };
    Ok((json!({"path":moved}), OrdinaryOrigin::Edge(proof)))
}

impl Operation {
    fn resolve_edge(&self) -> Result<[Resolved<'_>; 2], String> {
        let pair = [
            self.sources[0].0.resolve_native()?,
            self.sources[1].0.resolve_native()?,
        ];
        if pair[0].generation == pair[1].generation {
            return Err("Edge requires distinct native sources".into());
        }
        Ok(pair)
    }
    fn proof(&self, target: Point, side: usize) -> Result<[u8; 32], String> {
        store::digest(&json!({"sources":self.sources,"endpoints":self.endpoints,
        "intersectionIndex":self.intersection_index,"target":[target.x,target.y],"side":side}))
    }
    pub(super) fn execute(self) -> Result<Value, String> {
        let pair = self.resolve_edge()?;
        let hit = select_edge_intersection(
            &pair[0].path,
            &pair[1].path,
            self.intersection_index.0,
            "edge",
        )
        .map_err(|error| error.unwrap_or_else(|| "Invalid edge source".into()))?;
        let target = Point { x: hit.0, y: hit.1 };
        let mut outputs = [Value::Null, Value::Null];
        let mut ordinary = Vec::new();
        let mut retained = Vec::new();
        for (i, (source, out)) in pair.iter().zip(&mut outputs).enumerate() {
            let end = match self.endpoints[i] {
                PathEndpoint::Start => "start",
                PathEndpoint::End => "end",
            };
            let proof = self.proof(target, i)?;
            if let Some(joined) = source.joined {
                let path = moved_receipt(&source.path, end, target)?;
                let m = moved_measurement(&path, NativePathProof::Edge(json!(proof)))?;
                retained.push((i, path, m, joined));
            } else {
                let (result, origin) = ordinary_move(&source.path, end, target, proof)?;
                *out = result;
                ordinary.push((out, origin));
            }
        }
        let packet: Vec<_> = retained.iter().map(|(_, p, m, j)| (p, m, *j)).collect();
        let references = store::publish(ordinary, true, &packet)?;
        for ((i, path, m, joined), reference) in retained.into_iter().zip(references) {
            outputs[i] = moved_output(&path, &m, &reference, joined);
        }
        Ok(json!({"target":[target.x,target.y],"outputs":outputs}))
    }

    pub(super) fn verify(
        self,
        target: Point,
        outputs: [Object<Output>; 2],
    ) -> Result<Value, String> {
        let pair = self.resolve_edge()?;
        let mut generations = [0u64; 2];
        for (i, Object(output)) in outputs.into_iter().enumerate() {
            let proof = self.proof(target, i)?;
            let generation = match (pair[i].joined, output) {
                (Some(joined), Output::Retained(Object(output))) => {
                    let (instance, slot, generation) = token(&output.reference.0)?;
                    let mut m = output.measurement.0.native();
                    m.proof = Some(NativePathProof::Edge(json!(proof)));
                    store::verify_endpoint(
                        instance,
                        slot,
                        generation,
                        &json!(output.path),
                        &m,
                        joined,
                    )?;
                    generation.to_owned()
                }
                (None, Output::Ordinary(Object(output))) => {
                    let cert = output.certificate.0;
                    let path = json!(output.path);
                    if matches!(output.path.0, WirePath::BezierCurve { .. }) {
                        cert.bezier(&path, Some(proof))?;
                    } else {
                        cert.verify(&path, Some(OrdinaryOrigin::Edge(proof)))?;
                    }
                    cert.generation
                }
                _ => return Err("Wrong edge output custody".into()),
            };
            generations[i] = generation.parse().map_err(|_| "Invalid edge generation")?;
        }
        // Publication orders retained records before certificates, preserving
        // side order within each pool. Proofs bind the original operand order.
        if pair[0].joined.is_none() && pair[1].joined.is_some() {
            generations.reverse()
        }
        if generations[0].checked_add(1) != Some(generations[1]) {
            return Err("Inconsistent edge pair".into());
        }
        Ok(json!({}))
    }
}
#[cfg(test)]
#[test]
fn retained_edge_matches_materialized_offset_and_join_extension() {
    use crate::evaluation::{evaluate_document_input, EvaluationInput};
    let line = |id: &str, x, y, u, v| json!({"type":"line","name":id,"id":id,"activity":"visible","startPoint":{"mode":"coordinate","x":x,"y":y},"endPoint":{"mode":"coordinate","x":u,"y":v}});
    let offset = |id: &str, base: &str| json!({"type":"offsetLine","id":id,"name":id,"activity":"visible","baseLineIds":[base],"offset":2,"side":"right","closed":false});
    let input:EvaluationInput=serde_json::from_value(json!({"elements":[line("a",0,0,10,0),line("b",0,1,0,8),offset("off","a"),offset("guide","b"),
 {"type":"joinedPath","id":"join","name":"join","activity":"visible","pathIds":["guide"],"closed":false},
 {"type":"edge","id":"edge","name":"edge","activity":"visible","endpoint1":{"lineId":"off","endpointKey":"start"},"endpoint2":{"lineId":"join","endpointKey":"start"},"intersectionIndex":0}]})).unwrap();
    let legacy = evaluate_document_input(input);
    assert!(legacy.errors.is_empty(), "{:?}", legacy.errors);
    let shape = |id: &str| {
        identity_free_geometry_value(
            legacy
                .computed_geometry
                .iter()
                .find(|v| v["elementId"] == id)
                .unwrap(),
        )
        .unwrap()
    };
    let run = |g| {
        let r = test_request(g);
        assert_eq!(r["ok"], true, "{r}");
        r["geometry"].clone()
    };
    let instance = "3692eeeeeeeeeeeeeeeeeeeeeeeeeeee";
    run(json!({"op":"nativePathInit","instance":instance}));
    let make = |id: &str| {
        run(
            json!({"op":"offsetLine","sources":[shape(id)],"distance":2,"side":"right","closed":false,"suppressTrimWarnings":false,"retention":"required"}),
        )
    };
    let a = make("a");
    let b = make("b");
    let join =
        run(json!({"op":"join","paths":[b["reference"]],"closed":false,"retention":"required"}));
    let edge = run(
        json!({"op":"retainedEdge","operation":{"sources":[a["reference"],join["reference"]],"endpoints":["start","start"],"intersectionIndex":0}}),
    );
    assert_eq!(edge["target"], json!([2.0, -2.0]));
    for (i, id) in ["off", "join"].into_iter().enumerate() {
        assert_eq!(edge["outputs"][i]["path"], shape(id));
    }
    run(json!({"op":"nativePathDispose","instance":instance}));
}

#[cfg(test)]
#[test]
fn ordinary_edges_match_materialized_pairs() {
    use crate::evaluation::{evaluate_document_input, EvaluationInput};
    let run = |request| {
        let r = test_request(request);
        assert_eq!(r["ok"], true, "{r}");
        r["geometry"].clone()
    };
    let instance = "3692aaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    run(json!({"op":"nativePathInit","instance":instance}));
    let line = |id: &str, x, y, u, v| {
        json!({"type":"line","name":id,"id":id,"activity":"visible",
        "startPoint":{"mode":"coordinate","x":x,"y":y},"endPoint":{"mode":"coordinate","x":u,"y":v}})
    };
    let segment = |start, end| {
        run(
            json!({"op":"certifiedPrimitive","construction":{"op":"segment","start":start,"end":end}}),
        )
    };
    let base = segment([0, 0], [10, 0]);
    let joined =
        run(json!({"op":"join","paths":[base["path"]],"closed":false,"certificate":"ordinary"}));
    let off = run(
        json!({"op":"offsetLine","sources":[base["path"]],"distance":2,"side":"right",
        "closed":false,"suppressTrimWarnings":false,"retention":"required"}),
    );
    let arc = run(
        json!({"op":"certifiedPrimitive","construction":{"op":"arc","center":[0,0],"radius":10,
        "startAngle":0,"endAngle":90,"direction":"counterclockwise"}}),
    );
    let curve = run(
        json!({"op":"bezierProcess","operation":{"kind":"construct","start":[0,0],"startAngle":0,
        "startLength":-3,"intermediates":[],"end":[10,0],"endAngle":0,"endLength":3}}),
    );
    for (source, shape, x) in [
        (
            arc,
            json!({"type":"arcLine","centerPoint":{"mode":"coordinate","x":0,"y":0},"radius":10,
            "startAngleDeg":0,"endAngleDeg":90,"direction":"counterclockwise"}),
            6,
        ),
        (
            curve,
            json!({"type":"bezierCurve","startPoint":{"mode":"coordinate","x":0,"y":0},
            "endPoint":{"mode":"coordinate","x":10,"y":0},"startHandleAngleDeg":0,"startHandleLength":-3,
            "endHandleAngleDeg":0,"endHandleLength":3,"intermediatePoints":[]}),
            12,
        ),
        (
            json!({"path":joined["path"],"certificate":joined["certificate"]}),
            json!({"type":"joinedPath","pathIds":["base"],"closed":false}),
            6,
        ),
        (
            off["reference"].clone(),
            json!({"type":"offsetLine","baseLineIds":["base"],"offset":2,"side":"right","closed":false}),
            6,
        ),
    ] {
        let mut shape = shape;
        shape["id"] = json!("shape");
        shape["name"] = json!("shape");
        shape["activity"] = json!("visible");
        let input:EvaluationInput=serde_json::from_value(json!({"elements":[line("base",0,0,10,0),shape,
            line("guide",x,-4,x,12),{"type":"edge","id":"edge","name":"edge","activity":"visible",
            "endpoint1":{"lineId":"shape","endpointKey":"end"},"endpoint2":{"lineId":"guide","endpointKey":"start"},"intersectionIndex":0}]})).unwrap();
        let legacy = evaluate_document_input(input);
        assert!(legacy.errors.is_empty(), "{:?}", legacy.errors);
        let pair = run(
            json!({"op":"retainedEdge","operation":{"sources":[source,segment([x,-4],[x,12])],
            "endpoints":["end","start"],"intersectionIndex":0}}),
        );
        for (i, id) in ["shape", "guide"].into_iter().enumerate() {
            let expected = legacy
                .computed_geometry
                .iter()
                .find(|g| g["elementId"] == id)
                .unwrap();
            assert_eq!(
                pair["outputs"][i]["path"],
                identity_free_geometry_value(expected).unwrap()
            );
        }
    }
    run(json!({"op":"nativePathDispose","instance":instance}));
}

#[cfg(test)]
#[test]
fn polyline_endpoint_receipts_keep_exact_contours_and_atomic_pairs() {
    let run = |request: Value| {
        let r = test_request(request);
        assert_eq!(r["ok"], true, "{r}");
        r["geometry"].clone()
    };
    let refuse = |request: Value| {
        let r = test_request(request);
        assert_eq!(r["ok"], false, "{r}");
    };
    let instance = "3849eeeeeeeeeeeeeeeeeeeeeeeeeeee";
    run(json!({"op":"nativePathInit","instance":instance}));
    let poly = |points: Value, closed: bool| {
        run(json!({"op":"certifiedPrimitive",
        "construction":{"op":"polyline","points":points,"closed":closed}}))
    };
    let segment = |start: Value, end: Value| {
        run(json!({"op":"certifiedPrimitive",
        "construction":{"op":"segment","start":start,"end":end}}))
    };
    let source = poly(json!([[0, 0], [10, 0], [10, 10]]), false);
    let trim = |source: &Value, end: &str, at: Value| json!({"kind":"extendTrim","source":source,"endpoint":end,"target":at});
    let derive = |operation: Value| json!({"op":"ordinaryDerive","operation":operation});
    let contour = |path: &Value| {
        let segments = path["segments"].as_array().unwrap();
        let mut points = vec![path["start"].clone()];
        points.extend(segments.iter().map(|s| s["end"].clone()));
        points
    };
    let p = |x: f64, y: f64| json!({"x":x,"y":y});
    for (end, target, vertices, length) in [
        (
            "end",
            json!([10, 6]),
            vec![p(0., 0.), p(10., 0.), p(10., 6.)],
            16.,
        ),
        (
            "end",
            json!([10, 14]),
            vec![p(0., 0.), p(10., 0.), p(10., 14.)],
            24.,
        ),
        (
            "start",
            json!([-4, 0]),
            vec![p(-4., 0.), p(10., 0.), p(10., 10.)],
            24.,
        ),
        ("start", json!([10, 6]), vec![p(10., 6.), p(10., 10.)], 4.),
    ] {
        let operation = trim(&source, end, target);
        let result = run(derive(operation.clone()));
        let path = &result["path"];
        assert_eq!(path["kind"], "polyline");
        assert_eq!(path["closed"], false);
        assert_eq!(path["length"], length);
        assert_eq!(contour(path), vertices);
        let verify = json!({"op":"ordinaryVerifyDerived","operation":operation,"path":path,"certificate":result["certificate"]});
        run(verify.clone());
        let mut forged = verify;
        forged["operation"]["endpoint"] = json!(if end == "end" { "start" } else { "end" });
        refuse(forged);
    }
    let repeated = poly(
        json!([[0, 0], [0, 0], [10, 0], [10, 0], [10, 10], [10, 10]]),
        false,
    );
    let result = run(derive(trim(&repeated, "end", json!([10, 0]))));
    assert_eq!(
        contour(&result["path"]),
        vec![p(0., 0.), p(0., 0.), p(10., 0.), p(10., 0.)]
    );
    let result = run(derive(trim(&repeated, "end", json!([10, 14]))));
    assert_eq!(
        contour(&result["path"]),
        vec![
            p(0., 0.),
            p(0., 0.),
            p(10., 0.),
            p(10., 0.),
            p(10., 14.),
            p(10., 14.)
        ]
    );
    let crossing = poly(json!([[0, 0], [10, 10], [0, 10], [10, 0]]), false);
    let closed = poly(json!([[0, 0], [10, 0], [10, 10]]), true);
    let zero = poly(json!([[0, 0], [0, 0]]), false);
    for (path, end, target) in [
        (&source, "end", json!([0, 0])),
        (&source, "start", json!([15, 0])),
        (&source, "end", json!([11, 15])),
        (&crossing, "end", json!([5, 5])),
        (&closed, "end", json!([5, 0])),
        (&zero, "end", json!([1, 0])),
    ] {
        refuse(derive(trim(path, end, target)));
    }
    let guide = segment(json!([4, 6]), json!([14, 6]));
    let operation =
        json!({"sources":[source,guide],"endpoints":["end","start"],"intersectionIndex":0});
    let result = run(json!({"op":"retainedEdge","operation":operation}));
    assert_eq!(result["target"], json!([10., 6.]));
    assert_eq!(
        contour(&result["outputs"][0]["path"]),
        vec![p(0., 0.), p(10., 0.), p(10., 6.)]
    );
    assert_eq!(result["outputs"][0]["path"]["length"], 16.);
    assert_eq!(result["outputs"][1]["path"]["length"], 4.);
    let verify = json!({"op":"verifyRetainedEdge","operation":operation,"target":result["target"],"outputs":result["outputs"]});
    run(verify.clone());
    let mut forged = verify;
    forged["outputs"][0]["path"]["segments"][0]["length"] = json!(11);
    refuse(forged);
    // The original remains live and unchanged; wrong index and overlap cannot
    // produce either output of a pair.
    let mut wrong = operation.clone();
    wrong["intersectionIndex"] = json!(99);
    refuse(json!({"op":"retainedEdge","operation":wrong}));
    let mut overlap = operation.clone();
    overlap["sources"][1] = segment(json!([10, 2]), json!([10, 8]));
    refuse(json!({"op":"retainedEdge","operation":overlap}));
    assert_eq!(source["path"]["length"], 20.);
    assert_eq!(
        run(derive(trim(&source, "end", json!([10, 14]))))["path"]["length"],
        24.
    );
    run(json!({"op":"nativePathDispose","instance":instance}));
}
