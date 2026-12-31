use super::*;
use crate::evaluation::{evaluate_document_input, EvaluationInput};

fn curve(angle: f64, length: f64) -> Value {
    json!({"id":"curve","name":"curve","type":"bezierCurve","activity":"visible",
 "startPoint":{"mode":"coordinate","x":0,"y":0},"endPoint":{"mode":"coordinate","x":10,"y":0},
 "startHandleAngleDeg":angle,"startHandleLength":length,"endHandleAngleDeg":0,"endHandleLength":3,"intermediatePoints":[]})
}
fn legacy(elements: &[Value], id: &str) -> Value {
    let result = evaluate_document_input(
        serde_json::from_value::<EvaluationInput>(json!({"elements":elements})).unwrap(),
    );
    assert!(result.errors.is_empty(), "{:?}", result.errors);
    result
        .computed_geometry
        .into_iter()
        .find(|g| g["elementId"] == id)
        .unwrap()
}
fn movement(id: &str, line: &str, key: &str, x: f64, y: f64) -> Value {
    json!({"id":id,"name":id,"type":"extendTrim","activity":"visible","endpoint":{"lineId":line,"endpointKey":key},"point":{"mode":"coordinate","x":x,"y":y}})
}
fn reverse() -> Value {
    json!({"id":"reverse","name":"","type":"pathReverse","activity":"visible","targetLineId":"curve"})
}
fn split() -> Value {
    json!({"id":"far","name":"far","type":"splitLine","activity":"visible","baseLineId":"curve","splitPoint":{"mode":"coordinate","x":5,"y":0}})
}
#[test]
fn materialized_handle_witnesses() {
    let mut doc = vec![curve(0., 3.), reverse()];
    let reversed = legacy(&doc, "curve");
    assert_eq!(reversed["segments"][0]["start"]["x"], 10.);
    assert_eq!(reversed["segments"][0]["control1"]["x"], 7.);
    assert_eq!(reversed["startHandleAngleDeg"], 0.);
    assert_eq!(reversed["startHandleLength"], 3.);
    doc.push(movement("move", "curve", "start", 12., 0.));
    let moved = legacy(&doc, "curve");
    assert_eq!(moved["segments"][0]["control1"]["x"], 15.);
    assert_eq!(moved["length"], 12.9375);
    for (angle, length, x, y, control) in [(90., 0., 0., 2., 0.), (0., -3., -5., 0., -8.)] {
        let moved = legacy(
            &[
                curve(angle, length),
                movement("move", "curve", "start", x, y),
            ],
            "curve",
        );
        assert_eq!(moved["segments"][0]["control1"]["x"], control);
        assert_eq!(moved["startHandleLength"], length);
    }
    for op in [split(), movement("trim", "curve", "end", 5., 0.)] {
        let moved = legacy(
            &[
                curve(0., 3.),
                op,
                movement("move", "curve", "start", -2., 0.),
            ],
            "curve",
        );
        assert!((moved["segments"][0]["control1"]["x"].as_f64().unwrap() + 0.5).abs() < 1e-6);
    }
}

fn process(op: Value) -> Value {
    construct(serde_json::from_value(json!({"op":"bezierProcess","operation":op})).unwrap())
        .unwrap()
}
fn compare(result: &Value, doc: &[Value], id: &str) {
    let expected = legacy(doc, id);
    assert_eq!(
        result["path"],
        identity_free_geometry_value(&expected).unwrap()
    );
    let token: OrdinaryToken = serde_json::from_value(result["certificate"].clone()).unwrap();
    let handles = token.bezier(&result["path"], None).unwrap();
    let mut shape = result["path"].clone();
    handles.apply(&mut shape);
    for key in [
        "startHandleAngleDeg",
        "startHandleLength",
        "endHandleAngleDeg",
        "endHandleLength",
    ] {
        assert_eq!(shape[key], expected[key], "{key}");
    }
}
#[test]
fn certified_moves_match_complete_materialized_paths_and_handles() {
    native_path_reference::initialize("c".repeat(32)).unwrap();
    let root = |angle: f64, length: f64| json!({"kind":"construct","start":[0,0],"startAngle":angle,"startLength":length,"intermediates":[],"end":[10,0],"endAngle":0,"endLength":3});
    let edit = |source: &Value, key: &str, x: f64, y: f64| {
        process(json!({"kind":"extendTrim","source":source,"endpoint":key,"target":[x,y]}))
    };
    let original = process(root(0., 3.));
    let rev = process(json!({"kind":"reverse","source":original}));
    compare(&rev, &[curve(0., 3.), reverse()], "curve");
    compare(
        &edit(&rev, "start", 12., 0.),
        &[
            curve(0., 3.),
            reverse(),
            movement("move", "curve", "start", 12., 0.),
        ],
        "curve",
    );
    for (a, l, x, y) in [(90., 0., 0., 2.), (0., -3., -5., 0.)] {
        compare(
            &edit(&process(root(a, l)), "start", x, y),
            &[curve(a, l), movement("move", "curve", "start", x, y)],
            "curve",
        );
    }
    // A body hit away from the endpoint angle line must still truncate.
    let mut arch = root(90., 4.);
    arch["endAngle"] = json!(270);
    arch["endLength"] = json!(4);
    let mut authored_arch = curve(90., 4.);
    authored_arch["endHandleAngleDeg"] = json!(270);
    authored_arch["endHandleLength"] = json!(4);
    compare(
        &edit(&process(arch), "start", 5., 3.),
        &[authored_arch, movement("trim", "curve", "start", 5., 3.)],
        "curve",
    );
    let zero = process(root(90., 0.));
    let degenerate = process(json!({"kind":"split","source":zero,"at":[5,0]}));
    compare(
        &edit(&degenerate["near"], "start", 0., 2.),
        &[
            curve(90., 0.),
            split(),
            movement("move", "curve", "start", 0., 2.),
        ],
        "curve",
    );
    let pair = process(json!({"kind":"split","source":original,"at":[5,0]}));
    for (side, id, key, x) in [("near", "curve", "start", -2.), ("far", "far", "end", 12.)] {
        compare(&pair[side], &[curve(0., 3.), split()], id);
        compare(
            &edit(&pair[side], key, x, 0.),
            &[curve(0., 3.), split(), movement("move", id, key, x, 0.)],
            id,
        );
    }
    let mut doc = vec![curve(0., 3.)];
    let mut current = original.clone();
    for (id, key, x) in [
        ("trim", "end", 5.),
        ("again", "start", 2.),
        ("extend", "end", 12.),
        ("back", "start", -1.),
    ] {
        doc.push(movement(id, "curve", key, x, 0.));
        current = edit(&current, key, x, 0.);
        compare(&current, &doc, "curve");
    }
    compare(&original, &[curve(0., 3.)], "curve");
    let mut multi = root(0., 3.);
    multi["intermediates"] = json!([{"point":[5,0],"angle":0,"incoming":1,"outgoing":1}]);
    let mut authored = curve(0., 3.);
    authored["intermediatePoints"] = json!([{"id":"k","point":{"mode":"coordinate","x":5,"y":0},"handleAngleDeg":0,"incomingHandleLength":1,"outgoingHandleLength":1}]);
    for key in ["start", "end"] {
        compare(
            &edit(&process(multi.clone()), key, 5., 0.),
            &[authored.clone(), movement("trim", "curve", key, 5., 0.)],
            "curve",
        );
    }
}

#[test]
fn certified_signed_bezier_reads_match_materialized_features_and_join() {
    native_path_reference::initialize("e".repeat(32)).unwrap();
    let mut arch = curve(-90., -10.);
    arch["endHandleAngleDeg"] = json!(270);
    arch["endHandleLength"] = json!(10);
    let doc = [
        arch,
        reverse(),
        json!({"id":"extreme","name":"extreme","activity":"visible","type":"bezierExtremePoint","baseLineId":"curve","segmentIndex":0,"directionDeg":90}),
        json!({"id":"bulge","name":"bulge","activity":"visible","type":"bezierBulgePoint","baseLineId":"curve","segmentIndex":0}),
        json!({"id":"join","name":"join","activity":"visible","type":"joinedPath","pathIds":["curve"],"closed":false}),
    ];
    let root = process(
        json!({"kind":"construct","start":[0,0],"startAngle":-90,"startLength":-10,"intermediates":[],"end":[10,0],"endAngle":270,"endLength":10}),
    );
    let source = process(json!({"kind":"reverse","source":root}));
    let run = |request| {
        let r = test_request(request);
        assert_eq!(r["ok"], true, "{r}");
        r["geometry"].clone()
    };
    compare(&source, &doc, "curve");
    for (id, request) in [
        (
            "extreme",
            json!({"op":"bezierExtremePoint","source":source,"segmentIndex":0,"direction":90}),
        ),
        (
            "bulge",
            json!({"op":"bezierBulgePoint","source":source,"segmentIndex":0}),
        ),
    ] {
        let p = legacy(&doc, id);
        assert_eq!(run(request)["point"], json!([p["x"], p["y"]]));
    }
    let joined = run(
        json!({"op":"ordinaryDerive","operation":{"kind":"join","paths":[source],"closed":false}}),
    );
    assert_eq!(
        joined["path"].to_string(),
        identity_free_geometry_value(&legacy(&doc, "join"))
            .unwrap()
            .to_string()
    );
}

#[test]
fn transforms_match_materialized_cubics_handles_and_children() {
    native_path_reference::initialize("d".repeat(32)).unwrap();
    let coord = |x, y| json!({"mode":"coordinate","x":x,"y":y});
    let moved = json!({"id":"op","name":"op","activity":"visible","type":"move","baseLineIds":["curve"],
        "startPoint":coord(2,3),"endPoint":coord(10,-5),"angleDeg":90,"scale":1.5,"mirrorX":true});
    let spec =
        json!({"kind":"move","from":[2,3],"to":[10,-5],"angle":90,"scale":1.5,"mirrorX":true});
    let reflected = json!({"id":"op","name":"op","activity":"visible","type":"symmetricMove","baseLineIds":["curve"],
        "axisPoint1":coord(2,3),"axisPoint2":coord(5,7)});
    let reflect = json!({"kind":"reflect","axisPoint1":[2,3],"axisPoint2":[5,7]});
    let apply = |source: &Value, transform: &Value| {
        process(json!({"kind":"transform","source":source,"transform":transform}))
    };
    for (multi, start, end, looped) in [
        (true, 4, 2, false),
        (false, -4, 2, false),
        (false, 0, 2, false),
        (false, 4, 0, true),
    ] {
        let mut authored = curve(150., start as f64);
        let (x, y) = if looped { (5, 7) } else { (7, 4) };
        authored["startPoint"] = coord(5, 7);
        authored["endPoint"] = coord(x, y);
        authored["endHandleAngleDeg"] = json!(-160);
        authored["endHandleLength"] = json!(end);
        let mut root = json!({"kind":"construct","start":[5,7],"startAngle":150,"startLength":start,"end":[x,y],"endAngle":-160,"endLength":end,"intermediates":[]});
        if multi {
            authored["intermediatePoints"] = json!([{"id":"mid","point":coord(3,-2),"handleAngleDeg":-80,"incomingHandleLength":2,"outgoingHandleLength":5}]);
            root["intermediates"] = json!([{"point":[3,-2],"angle":-80,"incoming":2,"outgoing":5}]);
        }
        let source = process(root);
        for (op, transform) in [(&moved, &spec), (&reflected, &reflect)] {
            let child = apply(&source, transform);
            compare(&child, &[authored.clone(), op.clone()], "curve");
            compare(
                &process(json!({"kind":"reverse","source":child})),
                &[authored.clone(), op.clone(), reverse()],
                "curve",
            );
            let backwards = process(json!({"kind":"reverse","source":source}));
            compare(
                &apply(&backwards, transform),
                &[authored.clone(), reverse(), op.clone()],
                "curve",
            );
        }
    }
    let source = process(
        json!({"kind":"construct","start":[0,0],"startAngle":0,"startLength":3,"end":[10,0],"endAngle":0,"endLength":3,"intermediates":[]}),
    );
    // A valid construction with no travel is rejected by both legacy operations.
    let mut flat = curve(0., 0.);
    flat["endPoint"] = coord(0, 0);
    flat["endHandleLength"] = json!(0);
    for op in [&moved, &reflected] {
        let result =
            evaluate_document_input(serde_json::from_value(json!({"elements":[flat,op]})).unwrap());
        assert_eq!(result.errors.len(), 1);
        assert_eq!(
            result
                .computed_geometry
                .iter()
                .find(|v| v["elementId"] == "curve")
                .unwrap()["length"],
            0.
        );
    }
    let mut scale = moved;
    scale["startPoint"] = coord(0, 0);
    scale["endPoint"] = coord(0, 0);
    scale["angleDeg"] = json!(0);
    scale["mirrorX"] = json!(false);
    scale["scale"] = json!(2);
    let child = apply(
        &source,
        &json!({"kind":"move","from":[0,0],"to":[0,0],"angle":0,"scale":2,"mirrorX":false}),
    );
    let call = |request| construct(serde_json::from_value(request).unwrap()).unwrap();
    let guide = call(
        json!({"op":"certifiedPrimitive","construction":{"op":"segment","start":[24,2],"end":[24,4]}}),
    );
    let edge = call(
        json!({"op":"retainedEdge","operation":{"sources":[child,guide],
        "endpoints":["end","start"],"intersectionIndex":0}}),
    );
    let doc = [
        curve(0., 3.),
        scale.clone(),
        json!({"id":"guide","name":"guide","activity":"visible","type":"line","startPoint":coord(24,2),"endPoint":coord(24,4)}),
        json!({"id":"edge","name":"edge","activity":"visible","type":"edge","intersectionIndex":0,
        "endpoint1":{"lineId":"curve","endpointKey":"end"},"endpoint2":{"lineId":"guide","endpointKey":"start"}}),
    ];
    compare(&edge["outputs"][0], &doc, "curve");
    assert_eq!(
        edge["outputs"][1]["path"],
        identity_free_geometry_value(&legacy(&doc, "guide")).unwrap()
    );
    let mut cut = split();
    cut["splitPoint"] = coord(10, 0);
    let halves = process(json!({"kind":"split","source":child,"at":[10,0]}));
    for (side, id, key, x) in [("near", "curve", "start", -2.), ("far", "far", "end", 22.)] {
        let mut doc = vec![curve(0., 3.), scale.clone(), cut.clone()];
        compare(&halves[side], &doc, id);
        doc.push(movement("extend", id, key, x, 0.));
        compare(
            &process(
                json!({"kind":"extendTrim","source":halves[side],"endpoint":key,"target":[x,0]}),
            ),
            &doc,
            id,
        );
    }
}
