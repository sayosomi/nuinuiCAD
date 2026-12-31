//! Legacy corner mutation runs in isolation. Only the complete packet escapes.
use super::native_path_reference::{self as store, NativePathProof, OrdinaryOrigin};
use super::retained_edge::{token, Resolved};
use super::*;
use crate::evaluation::{
    corner_radius_evaluator::evaluate_corner_radius_arc_line,
    types::{insert_geometry, EvaluationState},
};

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Operation {
    sources: [Object<PathInput>; 2],
    endpoints: [PathEndpoint; 2],
    radius: WireNumber,
    intersection_index: WireNumber,
}

#[derive(Deserialize)]
#[serde(untagged)]
pub(super) enum Output {
    Ordinary(Object<Receipt>),
    Retained(Object<Trim>),
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Trim {
    reference: Object<WirePath>,
    path: Object<WirePath>,
    measurement: Object<WireNativeMeasurement>,
    #[serde(rename = "warnings")]
    _warnings: [(); 0],
}

const ROLES: [&str; 3] = ["first", "second", "arc"];

impl Operation {
    fn resolve(&self) -> Result<[Resolved<'_>; 2], String> {
        let pair = [
            self.sources[0].0.resolve_native()?,
            self.sources[1].0.resolve_native()?,
        ];
        if pair[0].generation == pair[1].generation {
            return Err("Corner requires distinct native sources".into());
        }
        Ok(pair)
    }

    fn proofs(&self) -> Result<[[u8; 32]; 3], String> {
        let operation = store::digest(&json!(self))?;
        let proof = |role| store::digest(&json!([operation, role]));
        Ok([proof(ROLES[0])?, proof(ROLES[1])?, proof(ROLES[2])?])
    }

    fn calculate(&self) -> Result<[Value; 3], String> {
        let pair = self.resolve()?;
        let trim_kind = |source: &Resolved<'_>| {
            if source.path["kind"] == "line" {
                "line"
            } else {
                "offsetLine"
            }
        };
        let kinds = [trim_kind(&pair[0]), trim_kind(&pair[1]), "arcLine"];
        let mut state = EvaluationState::default();
        for (mut source, id) in pair.into_iter().zip(ROLES) {
            source.path["elementId"] = json!(id);
            source.path["name"] = json!(id);
            insert_geometry(&mut state, id.into(), source.path);
        }
        let element = json!({"type":"cornerRadiusArcLine","id":"arc","name":"corner",
            "endpoint1":{"lineId":"first","endpointKey":self.endpoints[0]},
            "endpoint2":{"lineId":"second","endpointKey":self.endpoints[1]},
            "radius":self.radius,"intersectionIndex":self.intersection_index});
        evaluate_corner_radius_arc_line(&element, &Default::default(), &mut state);
        if let Some(error) = state.errors.into_iter().next() {
            return Err(error.message);
        }
        let projected = |role: usize| {
            state
                .computed_geometry
                .get(ROLES[role])
                .filter(|path| path["kind"] == kinds[role])
                .and_then(identity_free_geometry_value)
                .ok_or("Missing native corner result")
        };
        Ok([projected(0)?, projected(1)?, projected(2)?])
    }

    pub(super) fn execute(self) -> Result<Value, String> {
        let paths = self.calculate()?;
        let proofs = self.proofs()?;
        let mut outputs = [Value::Null, Value::Null, Value::Null];
        let mut ordinary = Vec::new();
        let mut retained = Vec::new();
        for (i, (path, out)) in paths.iter().zip(&mut outputs).enumerate() {
            if path["kind"] == "offsetLine" {
                let measurement = moved_measurement(path, NativePathProof::Corner(proofs[i]))?;
                retained.push((i, path, measurement));
            } else {
                *out = json!({"path":path});
                ordinary.push((out, OrdinaryOrigin::Corner(proofs[i])));
            }
        }
        let packet: Vec<_> = retained
            .iter()
            .map(|(_, path, m)| (*path, m, false))
            .collect();
        let refs = store::publish(ordinary, true, &packet)?;
        for ((i, path, m), reference) in retained.into_iter().zip(refs) {
            outputs[i] = moved_output(path, &m, &reference, false);
        }
        Ok(json!({"outputs":outputs}))
    }

    pub(super) fn verify(self, outputs: [Object<Output>; 3]) -> Result<Value, String> {
        let pair = self.resolve()?;
        let proofs = self.proofs()?;
        let mut generations = [0u64; 3];
        let retained = [
            pair[0].path["kind"] != "line",
            pair[1].path["kind"] != "line",
            false,
        ];
        for (i, Object(output)) in outputs.into_iter().enumerate() {
            let generation = match (retained[i], output) {
                (true, Output::Retained(Object(trim))) => {
                    let (instance, slot, generation) = token(&trim.reference.0)?;
                    let mut m = trim.measurement.0.native();
                    m.proof = Some(NativePathProof::Corner(proofs[i]));
                    store::verify_endpoint(
                        instance,
                        slot,
                        generation,
                        &json!(trim.path),
                        &m,
                        false,
                    )?;
                    generation.to_owned()
                }
                (false, Output::Ordinary(Object(receipt))) => {
                    let cert = receipt.certificate.0;
                    cert.verify(
                        &json!(receipt.path),
                        Some(OrdinaryOrigin::Corner(proofs[i])),
                    )?;
                    cert.generation
                }
                _ => return Err("Wrong corner output custody".into()),
            };
            generations[i] = generation
                .parse()
                .map_err(|_| "Invalid corner generation")?;
        }
        // Retained trims publish first, then ordinary trims and finally the arc.
        if !retained[0] && retained[1] {
            generations.swap(0, 1);
        }
        if generations
            .windows(2)
            .any(|g| g[0].checked_add(1) != Some(g[1]))
        {
            return Err("Inconsistent corner packet".into());
        }
        Ok(json!({}))
    }
}

#[cfg(test)]
#[test]
fn retained_corner_matches_materialized_document() {
    use crate::evaluation::{evaluate_document_input, EvaluationInput};
    let run = |g| {
        let r = test_request(g);
        assert_eq!(r["ok"], true, "{r}");
        r["geometry"].clone()
    };
    let instance = "3693".repeat(8);
    run(json!({"op":"nativePathInit","instance":instance}));
    let point = |x, y| json!({"mode":"coordinate","x":x,"y":y});
    let line = |id, x, y, u, v| {
        json!({"type":"line","id":id,"name":id,"activity":"visible",
        "startPoint":point(x,y),"endPoint":point(u,v)})
    };
    let issue = |construction| run(json!({"op":"certifiedPrimitive","construction":construction}));
    let segment = |x, y, u, v| issue(json!({"op":"segment","start":[x,y],"end":[u,v]}));
    let base = segment(-100, 0, 0, 0);
    let joined =
        run(json!({"op":"join","paths":[base["path"]],"closed":false,"certificate":"ordinary"}));
    let offset = run(
        json!({"op":"offsetLine","sources":[base["path"]],"distance":2,
        "side":"right","closed":false,"suppressTrimWarnings":false,"retention":"required"}),
    );
    let curve = run(
        json!({"op":"bezierProcess","operation":{"kind":"construct","start":[-100,0],
        "startAngle":0,"startLength":30,"end":[0,0],"endAngle":180,"endLength":30,"intermediates":[]}}),
    );
    for (source, mut shape, y) in [
        (segment(-100, -27, 0, 0), line("shape", -100, -27, 0, 0), 0),
        (
            issue(json!({"op":"polyline","points":[[-100,5],[-40,0],[0,0]],"closed":false})),
            json!({"type":"polyline","points":[point(-100,5),point(-40,0),point(0,0)],"closed":false}),
            0,
        ),
        (
            issue(
                json!({"op":"arc","center":[0,100],"radius":100,"startAngle":180,
            "endAngle":270,"direction":"counterclockwise"}),
            ),
            json!({"type":"arcLine","centerPoint":point(0,100),"radius":100,
                "startAngleDeg":180,"endAngleDeg":270,"direction":"counterclockwise"}),
            0,
        ),
        (
            curve,
            json!({"type":"bezierCurve","startPoint":point(-100,0),"endPoint":point(0,0),
            "startHandleAngleDeg":0,"startHandleLength":30,"endHandleAngleDeg":180,
            "endHandleLength":30,"intermediatePoints":[]}),
            0,
        ),
        (
            json!({"path":joined["path"],"certificate":joined["certificate"]}),
            json!({"type":"joinedPath","pathIds":["base"],"closed":false}),
            0,
        ),
        (
            offset["reference"].clone(),
            json!({"type":"offsetLine","baseLineIds":["base"],
            "offset":2,"side":"right","closed":false}),
            -2,
        ),
    ] {
        shape["id"] = json!("shape");
        shape["name"] = json!("shape");
        shape["activity"] = json!("visible");
        let input:EvaluationInput=serde_json::from_value(json!({"elements":[line("base",-100,0,0,0),shape,
            line("guide",0,y,0,80),{"type":"cornerRadiusArcLine","id":"corner","name":"corner","activity":"visible",
            "endpoint1":{"lineId":"shape","endpointKey":"end"},"endpoint2":{"lineId":"guide","endpointKey":"start"},
            "radius":1,"intersectionIndex":0}]})).unwrap();
        let legacy = evaluate_document_input(input);
        assert!(legacy.errors.is_empty(), "{:?}", legacy.errors);
        let operation = json!({"sources":[source,segment(0,y,0,80)],"endpoints":["end","start"],"radius":1,"intersectionIndex":0});
        let packet = run(json!({"op":"retainedCorner","operation":operation}));
        run(json!({"op":"verifyRetainedCorner","operation":operation,"outputs":packet["outputs"]}));
        for (i, id) in ["shape", "guide", "corner"].into_iter().enumerate() {
            let expected = legacy
                .computed_geometry
                .iter()
                .find(|g| g["elementId"] == id)
                .unwrap();
            let contour = identity_free_geometry_value(expected).unwrap();
            let output = &packet["outputs"][i];
            assert_eq!(
                serde_json::to_vec(&output["path"]).unwrap(),
                serde_json::to_vec(&contour).unwrap(),
                "{id}: {output} vs {contour}"
            );
            if contour["kind"] == "offsetLine" {
                let lengths: Vec<_> = contour["segments"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(|s| &s["length"])
                    .collect();
                assert_eq!(
                    output["measurement"],
                    json!({"contributions":lengths,"reverseSum":false})
                );
            }
        }
    }
    run(json!({"op":"nativePathDispose","instance":instance}));
}
