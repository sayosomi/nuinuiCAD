//! Both operands must be live retained native paths. Ordinary certificates
//! and raw path descriptions cannot stand in for these source identities.
use super::native_path_reference::{self as store, NativePathProof};
use super::*;
use crate::evaluation::edge_extend_evaluator::select_edge_intersection;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Operation {
    sources: [Object<WirePath>; 2],
    endpoints: [PathEndpoint; 2],
    intersection_index: WireNumber,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Output {
    reference: Object<WirePath>,
    path: Object<WirePath>,
    measurement: Object<WireNativeMeasurement>,
}

fn token(path: &WirePath) -> Result<(&str, &str, &str), String> {
    match path {
        WirePath::NativeRef {
            instance,
            slot,
            generation,
        } => Ok((instance, slot, generation)),
        _ => Err("Expected retained edge reference".into()),
    }
}

impl Operation {
    fn origins(&self) -> Result<[bool; 2], String> {
        let [a, b] = &self.sources;
        let first = token(&a.0)?;
        let second = token(&b.0)?;
        if first == second {
            return Err("Edge requires distinct native sources".into());
        }
        Ok([offset_joined_origin(&a.0)?, offset_joined_origin(&b.0)?])
    }
    fn proof(&self, target: Point, side: usize) -> NativePathProof {
        NativePathProof::Edge(
            json!({"sources":[self.sources[0].0,self.sources[1].0],"endpoints":self.endpoints,
 "intersectionIndex":self.intersection_index,"target":[target.x,target.y],"side":side}),
        )
    }
    pub(super) fn execute(self) -> Result<Value, String> {
        let joined = self.origins()?;
        let read = |i: usize| {
            let (instance, slot, generation) = token(&self.sources[i].0)?;
            let path = store::read(instance, slot, generation)?;
            if path["kind"]
                != if joined[i] {
                    "joinedPath"
                } else {
                    "offsetLine"
                }
            {
                return Err("Invalid retained edge origin".to_string());
            }
            Ok(path)
        };
        let paths = [read(0)?, read(1)?];
        let hit = select_edge_intersection(&paths[0], &paths[1], self.intersection_index.0, "edge")
            .map_err(|error| error.unwrap_or_else(|| "Invalid edge source".into()))?;
        let target = Point { x: hit.0, y: hit.1 };
        let prepare = |i: usize| -> Result<_, String> {
            let endpoint = match self.endpoints[i] {
                PathEndpoint::Start => "start",
                PathEndpoint::End => "end",
            };
            let path = moved_receipt(&paths[i], endpoint, target)?;
            let measurement = moved_measurement(&path, self.proof(target, i))?;
            Ok((path, measurement, joined[i]))
        };
        let pair = [prepare(0)?, prepare(1)?];
        let references = store::retain_edge(pair.each_ref().map(|(path, m, j)| (path, m, *j)))?;
        let outputs =
            [0, 1].map(|i| moved_output(&pair[i].0, &pair[i].1, &references[i], joined[i]));
        Ok(json!({"target":[target.x,target.y],"outputs":outputs}))
    }

    pub(super) fn verify(
        self,
        target: Point,
        outputs: [Object<Output>; 2],
    ) -> Result<Value, String> {
        let joined = self.origins()?;
        // Packet allocation assigns consecutive generations. Side-specific proofs
        // prevent splicing the boundary between two identical operations.
        let mut previous = None;
        for (i, Object(output)) in outputs.into_iter().enumerate() {
            let (instance, slot, generation) = token(&output.reference.0)?;
            let mut measurement = output.measurement.0.native();
            measurement.proof = Some(self.proof(target, i));
            let path = serde_json::to_value(output.path.0).map_err(|e| e.to_string())?;
            store::verify_endpoint(instance, slot, generation, &path, &measurement, joined[i])?;
            let current = generation.parse::<u64>().map_err(|e| e.to_string())?;
            if previous.is_some_and(|g: u64| g.checked_add(1) != Some(current)) {
                return Err("Inconsistent edge pair".into());
            }
            previous = Some(current);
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
