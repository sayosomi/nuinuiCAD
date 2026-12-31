//! Private, versioned construction adapter. No document or host evaluation.
use super::bezier_evaluator::{resolved_bezier_geometry, ResolvedKnot};
use super::geometry_value_kernels::{
    coordinate_geometry_kernel, direct_arc_geometry_kernel, offset_point_geometry_kernel,
    polar_point_geometry_kernel, segment_geometry_kernel, through_arc_geometry_kernel,
    StructuralArcLine, StructuralPoint,
};
#[cfg(test)]
use super::geometry_value_runtime::identity_free_geometry_value;
use super::geometry_value_runtime::{
    identity_free_arc_value, identity_free_polyline_value, polyline_json,
};
use super::numeric_expression::arc_public_angles;
use serde::de::{value::MapAccessDeserializer, MapAccess, Visitor};
use serde::{Deserialize, Deserializer};
use serde_json::{json, Value};
use std::fmt;
use std::marker::PhantomData;

// Derived struct deserialization also accepts positional sequences. At this
// JSON boundary named records must be objects, preserving the normal serde
// field/duplicate validation rather than round-tripping through a Value.
struct Object<T>(T);
impl<'de, T: Deserialize<'de>> Deserialize<'de> for Object<T> {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct ObjectVisitor<T>(PhantomData<T>);
        impl<'de, T: Deserialize<'de>> Visitor<'de> for ObjectVisitor<T> {
            type Value = Object<T>;
            fn expecting(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
                formatter.write_str("a named geometry object")
            }
            fn visit_map<M: MapAccess<'de>>(self, map: M) -> Result<Self::Value, M::Error> {
                T::deserialize(MapAccessDeserializer::new(map)).map(Object)
            }
        }
        deserializer.deserialize_map(ObjectVisitor(PhantomData))
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    version: u32,
    geometry: Object<Geometry>,
}

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "camelCase", deny_unknown_fields)]
enum Geometry {
    Point {
        x: f64,
        y: f64,
    },
    Offset {
        from: [f64; 2],
        dx: f64,
        dy: f64,
    },
    Polar {
        from: [f64; 2],
        angle: f64,
        distance: f64,
    },
    Segment {
        start: [f64; 2],
        end: [f64; 2],
    },
    Polyline {
        points: Vec<[f64; 2]>,
        closed: bool,
    },
    #[serde(rename_all = "camelCase")]
    Arc {
        center: [f64; 2],
        radius: f64,
        start_angle: f64,
        end_angle: f64,
        direction: ArcDirection,
    },
    #[serde(rename_all = "camelCase")]
    Through {
        point1: [f64; 2],
        point2: [f64; 2],
        point3: [f64; 2],
        start_angle: f64,
        end_angle: f64,
    },
    #[serde(rename_all = "camelCase")]
    Bezier {
        start: [f64; 2],
        start_angle: f64,
        start_length: f64,
        intermediates: Vec<Object<Knot>>,
        end: [f64; 2],
        end_angle: f64,
        end_length: f64,
    },
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum ArcDirection {
    Counterclockwise,
    Clockwise,
}

impl ArcDirection {
    fn as_str(&self) -> &'static str {
        match self {
            Self::Counterclockwise => "counterclockwise",
            Self::Clockwise => "clockwise",
        }
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Knot {
    point: [f64; 2],
    angle: f64,
    incoming: f64,
    outgoing: f64,
}

fn finite(values: &[f64]) -> Result<(), String> {
    if values.iter().all(|v| v.is_finite()) {
        Ok(())
    } else {
        Err("Geometry requires finite numeric values".into())
    }
}

fn point([x, y]: [f64; 2]) -> Result<StructuralPoint, String> {
    finite(&[x, y])?;
    Ok(coordinate_geometry_kernel(x, y))
}
fn pair(p: StructuralPoint) -> Result<Value, String> {
    finite(&[p.x, p.y])?;
    Ok(json!([p.x, p.y]))
}

fn arc_result(arc: StructuralArcLine, direction: &str) -> Result<Value, String> {
    finite(&[
        arc.center.x,
        arc.center.y,
        arc.start.x,
        arc.start.y,
        arc.end.x,
        arc.end.y,
        arc.radius,
        arc.start_angle_deg,
        arc.end_angle_deg,
        arc.start_tangent_angle_deg,
        arc.end_tangent_angle_deg,
        arc.sweep_angle_deg,
        arc.length,
    ])?;
    let p = |value: StructuralPoint| json!({"x":value.x,"y":value.y});
    let geometry = json!({
        "kind":"arcLine", "center":p(arc.center), "start":p(arc.start), "end":p(arc.end),
        "radius":arc.radius, "startAngleDeg":arc.start_angle_deg, "endAngleDeg":arc.end_angle_deg,
        "startTangentAngleDeg":arc.start_tangent_angle_deg, "endTangentAngleDeg":arc.end_tangent_angle_deg,
        "sweepAngleDeg":arc.sweep_angle_deg, "length":arc.length
    });
    let canonical = identity_free_arc_value(&geometry)
        .ok_or_else(|| "Arc produced invalid canonical geometry".to_owned())?;
    let (start, end, start_radius, end_radius) = arc_public_angles(&canonical);
    // Canvas consumes a bounded presentation direction from the actual
    // Rust endpoint rather than applying JS trig to huge authored angles.
    // For a sub-epsilon or coincident radius vector the public direction
    // is intentionally undefined; the normalized authored angle is only
    // a display fallback, never a public measurement or geometry input.
    let presentation_start =
        start_radius.unwrap_or_else(|| super::math::normalize_degrees(arc.start_angle_deg));
    finite(&[presentation_start])?;
    // At extreme finite angles the legacy structural kernel may produce
    // independently rounded endpoint vectors inconsistent with its sweep.
    // Do not expose a Path whose canonical endpoint and traversal disagree.
    // Reuse the same native kernel for this bounded admission proof; this
    // does not replace any authored geometry or change legacy evaluation.
    if arc.radius > super::math::CIRCLE_EPSILON {
        if start_radius.is_none() || end_radius.is_none() {
            return Err("Arc endpoints cannot be represented at this coordinate precision".into());
        }
        let reconstructed = direct_arc_geometry_kernel(
            arc.center,
            arc.radius,
            presentation_start,
            presentation_start + arc.sweep_angle_deg,
            direction,
        );
        let tolerance = super::math::CIRCLE_EPSILON.max(arc.radius * f64::EPSILON * 16.0);
        for (actual, expected) in [
            (arc.start, reconstructed.start),
            (arc.end, reconstructed.end),
        ] {
            let deviation = (actual.x - expected.x).hypot(actual.y - expected.y);
            if !deviation.is_finite() || deviation > tolerance {
                return Err("Arc endpoints and signed sweep are numerically inconsistent".into());
            }
        }
    }

    for angle in [start, end, start_radius, end_radius].into_iter().flatten() {
        finite(&[angle])?;
    }
    Ok(
        json!({"path":canonical,"direction":direction,"startAngleDeg":start,
        "endAngleDeg":end,"startRadiusAngleDeg":start_radius,"endRadiusAngleDeg":end_radius,"presentationStartAngleDeg":presentation_start}),
    )
}

fn construct(geometry: Geometry) -> Result<Value, String> {
    match geometry {
        Geometry::Point { x, y } => Ok(json!({"point":pair(point([x,y])?)?})),
        Geometry::Offset { from, dx, dy } => {
            finite(&[dx, dy])?;
            Ok(json!({"point":pair(offset_point_geometry_kernel(point(from)?, dx, dy))?}))
        }
        Geometry::Polar {
            from,
            angle,
            distance,
        } => {
            finite(&[angle, distance])?;
            Ok(json!({"point":pair(polar_point_geometry_kernel(point(from)?, angle,distance))?}))
        }
        Geometry::Segment { start, end } => {
            let segment = segment_geometry_kernel(point(start)?, point(end)?);
            finite(&[segment.length])?;
            for angle in [
                segment.start_angle_deg,
                segment.end_angle_deg,
                segment.start_tangent_angle_deg,
                segment.end_tangent_angle_deg,
            ]
            .into_iter()
            .flatten()
            {
                finite(&[angle])?;
            }
            Ok(
                json!({"start":pair(segment.start)?,"end":pair(segment.end)?,"length":segment.length,
                "startAngle":segment.start_angle_deg,"endAngle":segment.end_angle_deg,
                "startTangentAngle":segment.start_tangent_angle_deg,"endTangentAngle":segment.end_tangent_angle_deg}),
            )
        }
        Geometry::Polyline { points, closed } => {
            let points = points
                .into_iter()
                .map(point)
                .collect::<Result<Vec<_>, _>>()?;
            let value = polyline_json(&points, closed)
                .and_then(|value| identity_free_polyline_value(&value))
                .ok_or_else(|| "Polyline requires valid finite geometry and at least two open or three closed points".to_owned())?;
            Ok(json!({"path":value}))
        }
        Geometry::Arc {
            center,
            radius,
            start_angle,
            end_angle,
            direction,
        } => {
            finite(&[radius, start_angle, end_angle])?;
            if radius <= 0.0 {
                return Err("Arc radius must be positive".into());
            }
            let direction = direction.as_str();
            arc_result(
                direct_arc_geometry_kernel(
                    point(center)?,
                    radius,
                    start_angle,
                    end_angle,
                    direction,
                ),
                direction,
            )
        }
        Geometry::Through {
            point1,
            point2,
            point3,
            start_angle,
            end_angle,
        } => {
            finite(&[start_angle, end_angle])?;
            let arc = through_arc_geometry_kernel(
                point(point1)?,
                point(point2)?,
                point(point3)?,
                start_angle,
                end_angle,
            )
            .ok_or_else(|| "Three points must define a nondegenerate circle".to_owned())?;
            arc_result(arc, "counterclockwise")
        }
        Geometry::Bezier {
            start,
            start_angle,
            start_length,
            intermediates,
            end,
            end_angle,
            end_length,
        } => {
            finite(&[start_angle, start_length, end_angle, end_length])?;
            let knots = intermediates
                .into_iter()
                .map(|Object(k)| {
                    finite(&[k.angle, k.incoming, k.outgoing])?;
                    Ok(ResolvedKnot {
                        point: point(k.point)?,
                        angle_deg: k.angle,
                        incoming_length: k.incoming,
                        outgoing_length: k.outgoing,
                    })
                })
                .collect::<Result<Vec<_>, String>>()?;
            let resolved = resolved_bezier_geometry(
                point(start)?,
                start_angle,
                start_length,
                &knots,
                point(end)?,
                end_angle,
                end_length,
            );
            finite(&[
                resolved.length,
                resolved.start_tangent_angle_deg,
                resolved.end_tangent_angle_deg,
            ])?;
            // serde_json represents nonfinite numbers as null. Reject every
            // invalid coordinate, rather than accepting a partial length.
            if resolved.segments.iter().any(|segment| {
                ["start", "control1", "control2", "end"].iter().any(|key| {
                    ["x", "y"]
                        .iter()
                        .any(|axis| !segment[*key][*axis].as_f64().is_some_and(f64::is_finite))
                })
            }) {
                return Err("Bezier produced non-finite coordinates".into());
            }
            Ok(
                json!({"start":start,"end":end,"joins":knots.iter().map(|k|[k.point.x,k.point.y]).collect::<Vec<_>>(),"segments":resolved.segments,"length":resolved.length,
                "startAngle":start_angle,"endAngle":end_angle,"startTangentAngle":resolved.start_tangent_angle_deg,
                "endTangentAngle":resolved.end_tangent_angle_deg}),
            )
        }
    }
}

fn execute(bytes: &[u8]) -> Value {
    let result = serde_json::from_slice::<Object<Request>>(bytes)
        .map_err(|error| format!("Invalid geometry request: {error}"))
        .and_then(|Object(request)| {
            if request.version == 1 {
                construct(request.geometry.0)
            } else {
                Err("Unsupported geometry request version".into())
            }
        });
    match result {
        Ok(geometry) => json!({"ok":true,"geometry":geometry}),
        Err(error) => json!({"ok":false,"error":error}),
    }
}

#[cfg(target_arch = "wasm32")]
mod wasm {
    use super::execute;
    use std::cell::RefCell;
    const MAX_REQUEST: usize = 1024 * 1024;
    #[derive(Default)]
    struct Buffers {
        request: Option<Vec<u8>>,
        response: Vec<u8>,
    }
    thread_local! { static BUFFERS: RefCell<Buffers> = RefCell::new(Buffers::default()); }

    // Host writes exactly len bytes at the returned pointer, then calls run.
    // Pointers are borrowed only until the next boundary call/reset; the
    // host must reacquire the memory view after any possible growth.
    #[no_mangle]
    pub extern "C" fn nui_geometry_prepare(len: u32) -> u32 {
        BUFFERS.with(|cell| {
            let mut buffers = cell.borrow_mut();
            *buffers = Buffers::default();
            if len == 0 || len as usize > MAX_REQUEST {
                return 0;
            }
            let mut input = vec![0; len as usize];
            let ptr = input.as_mut_ptr() as u32;
            buffers.request = Some(input);
            ptr
        })
    }
    #[no_mangle]
    pub extern "C" fn nui_geometry_run() -> u32 {
        BUFFERS.with(|cell| {
            let mut buffers = cell.borrow_mut();
            let result = match buffers.request.take() {
                Some(input) => execute(&input),
                None => serde_json::json!({"ok":false,"error":"Prepare a valid request first"}),
            };
            buffers.response = serde_json::to_vec(&result).unwrap_or_else(|_| {
                b"{\"ok\":false,\"error\":\"Response encoding failed\"}".to_vec()
            });
            buffers.response.as_ptr() as u32
        })
    }
    #[no_mangle]
    pub extern "C" fn nui_geometry_result_len() -> u32 {
        BUFFERS.with(|cell| cell.borrow().response.len() as u32)
    }
    #[no_mangle]
    pub extern "C" fn nui_geometry_reset() {
        BUFFERS.with(|cell| *cell.borrow_mut() = Buffers::default());
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_non_object_records_and_duplicate_fields() {
        for malformed in [
            br#"[1,{"op":"point","x":1,"y":2}]"#.as_slice(),
            br#"{"version":1,"geometry":["point",1,2]}"#,
            br#"{"version":1,"geometry":{"op":"bezier","start":[0,0],"startAngle":0,"startLength":1,"intermediates":[[[1,2],0,1,1]],"end":[3,4],"endAngle":0,"endLength":1}}"#,
            br#"{"version":1,"version":1,"geometry":{"op":"point","x":1,"y":2}}"#,
            br#"{"version":1,"geometry":{"op":"point","x":1,"x":2,"y":2}}"#,
        ] {
            let result = execute(malformed);
            assert_eq!(result["ok"], false, "{result}");
            assert!(result.get("geometry").is_none());
            assert_eq!(execute(br#"{"version":1,"geometry":{"op":"point","x":3,"y":4}}"#)["ok"],true);
        }
    }

    #[test]
    fn rejects_invalid_then_accepts_distinct_point() {
        assert_eq!(
            execute(br#"{"version":1,"geometry":{"op":"point","x":1}}"#)["ok"],
            false
        );
        assert_eq!(
            execute(br#"{"version":1,"geometry":{"op":"point","x":1e999,"y":1}}"#)["ok"],
            false
        );
        assert_eq!(
            execute(br#"{"version":1,"geometry":{"op":"offset","from":[-2,3],"dx":5,"dy":-4}}"#),
            json!({"ok":true,"geometry":{"point":[3.0,-1.0]}})
        );
    }
}

#[cfg(test)]
mod native_controls {
    use super::*;
    use crate::evaluation::{evaluate_document_input, EvaluationInput};
    fn close(actual: &Value, expected: &Value) {
        if let Some(e) = expected.as_f64() {
            let a = actual.as_f64().expect("finite number");
            assert!((a - e).abs() < 1e-9, "{a} != {e}");
        } else if expected.is_array() {
            let a = actual.as_array().unwrap();
            let e = expected.as_array().unwrap();
            assert_eq!(a.len(), e.len());
            for (a, e) in a.iter().zip(e) {
                close(a, e);
            }
        } else {
            assert_eq!(actual, expected);
        }
    }
    fn xy(p: &Value) -> Value {
        json!([p["x"], p["y"]])
    }
    fn anchor(p: &Value) -> Value {
        json!({"mode":"coordinate","x":p[0],"y":p[1]})
    }
    #[test]
    fn compares_independent_controls_and_actual_native_document() {
        let controls: Value =
            serde_json::from_str(include_str!("../../tests/direct-geometry-cases.json")).unwrap();
        for case in controls["cases"].as_array().unwrap() {
            let g = &case["input"];
            let op = case["op"].as_str().unwrap();
            let mut request = g.clone();
            request["op"] = json!(op);
            let direct =
                execute(&serde_json::to_vec(&json!({"version":1,"geometry":request})).unwrap());
            assert_eq!(direct["ok"], true, "{direct}");
            let d = &direct["geometry"];
            let mut native = match op {
                "point" => json!({"type":"freePoint","x":g["x"],"y":g["y"]}),
                "offset" => {
                    json!({"type":"offsetPoint","fromPoint":anchor(&g["from"]),"dx":g["dx"],"dy":g["dy"]})
                }
                "polar" => {
                    json!({"type":"polarOffsetPoint","fromPoint":anchor(&g["from"]),"angleDeg":g["angle"],"distance":g["distance"]})
                }
                "segment" => {
                    json!({"type":"line","startPoint":anchor(&g["start"]),"endPoint":anchor(&g["end"])})
                }
                "bezier" => {
                    json!({"type":"bezierCurve","startPoint":anchor(&g["start"]),"endPoint":anchor(&g["end"]),
                    "startHandleAngleDeg":g["startAngle"],"startHandleLength":g["startLength"],"endHandleAngleDeg":g["endAngle"],"endHandleLength":g["endLength"],
                    "intermediatePoints":g["intermediates"].as_array().unwrap().iter().enumerate().map(|(i,k)|json!({"id":format!("k{i}"),"point":anchor(&k["point"]),"handleAngleDeg":k["angle"],"incomingHandleLength":k["incoming"],"outgoingHandleLength":k["outgoing"]})).collect::<Vec<_>>()})
                }
                _ => panic!("unexpected case"),
            };
            native["id"] = json!("control");
            native["name"] = json!("control");
            native["activity"] = json!("visible");
            let input: EvaluationInput =
                serde_json::from_value(json!({"elements":[native]})).unwrap();
            let result = evaluate_document_input(input);
            assert!(result.errors.is_empty(), "{op} failed: {:?}", result.errors);
            let n = &result.computed_geometry[0];
            let expected = &case["expect"];
            if expected.get("point").is_some() {
                close(&d["point"], &expected["point"]);
                close(&d["point"], &xy(n));
            } else {
                close(&d["length"], &n["length"]);
                if expected.get("length").is_some() {
                    close(&d["length"], &expected["length"]);
                }
                if op == "segment" {
                    for key in ["start", "end"] {
                        close(&d[key], &xy(&n[key]));
                        if expected.get(key).is_some() {
                            close(&d[key], &expected[key]);
                        }
                    }
                    if expected.get("directionAvailable") == Some(&json!(false)) {
                        assert!(d["startAngle"].is_null());
                        assert!(d["endAngle"].is_null());
                    }
                } else {
                    let ds = d["segments"].as_array().unwrap();
                    let ns = n["segments"].as_array().unwrap();
                    assert_eq!(ds.len(), ns.len());
                    for (i, (dseg, nseg)) in ds.iter().zip(ns).enumerate() {
                        for key in ["start", "control1", "control2", "end"] {
                            close(&xy(&dseg[key]), &xy(&nseg[key]));
                        }
                        close(&xy(&dseg["control1"]), &expected["controls"][i][0]);
                        close(&xy(&dseg["control2"]), &expected["controls"][i][1]);
                        if let Some(anchors) = expected.get("anchors") {
                            close(&xy(&dseg["start"]), &anchors[i]);
                            close(&xy(&dseg["end"]), &anchors[i + 1]);
                        }
                    }
                    close(&d["startTangentAngle"], &n["startTangentAngleDeg"]);
                    close(&d["endTangentAngle"], &n["endTangentAngleDeg"]);
                }
            }
        }
    }
    #[test]
    fn polyline_adapter_matches_native_public_edges_and_lengths() {
        for (coordinates, closed, expected_length, count) in [
            (vec![[0., 0.], [3., 0.], [3., 4.]], false, 7., 2),
            (vec![[0., 0.], [3., 0.], [3., 4.]], true, 12., 3),
            (vec![[0., 0.], [0., 0.], [3., 0.]], false, 3., 2),
            (vec![[0., 0.], [0., 0.], [0., 0.]], true, 0., 2),
            (vec![[0., 0.], [3., 0.], [0., 0.]], true, 6., 2),
        ] {
            let input = json!({"version":1,"geometry":{"op":"polyline","points":coordinates,"closed":closed}});
            let result = execute(&serde_json::to_vec(&input).unwrap());
            assert_eq!(result["ok"], true, "{result}");
            let native = polyline_json(
                &coordinates
                    .into_iter()
                    .map(|p| point(p).unwrap())
                    .collect::<Vec<_>>(),
                closed,
            )
            .unwrap();
            let value = &result["geometry"]["path"];
            assert_eq!(value, &native);
            assert_eq!(value["length"], expected_length);
            assert_eq!(value["segments"].as_array().unwrap().len(), count);
            if expected_length == 0. {
                assert!(value["startTangentAngleDeg"].is_null());
                assert!(value["endTangentAngleDeg"].is_null());
            }
        }
        for invalid in [
            json!({"points":[[0,0]],"closed":false}),
            json!({"points":[[0,0],[3,4]],"closed":true}),
            json!({"points":[[-1e308,0],[1e308,0]],"closed":false}),
            json!({"points":[[0,0],null],"closed":false}),
        ] {
            let mut input = invalid;
            input["op"] = json!("polyline");
            let result =
                execute(&serde_json::to_vec(&json!({"version":1,"geometry":input})).unwrap());
            assert_eq!(result["ok"], false, "{result}");
        }
    }

    #[test]
    fn arc_adapter_matches_existing_native_geometry_and_public_directions() {
        for (start, end, radius, direction, sweep, length, start_public, end_public) in [
            (
                0.,
                90.,
                10.,
                "counterclockwise",
                90.,
                5. * std::f64::consts::PI,
                Some(90.),
                Some(0.),
            ),
            (
                0.,
                90.,
                10.,
                "clockwise",
                -270.,
                15. * std::f64::consts::PI,
                Some(270.),
                Some(180.),
            ),
            (0., 0., 10., "clockwise", 0., 0., None, None),
            (
                0.,
                360.,
                10.,
                "counterclockwise",
                360.,
                20. * std::f64::consts::PI,
                Some(90.),
                Some(270.),
            ),
            (
                0.,
                360.,
                10.,
                "clockwise",
                -360.,
                20. * std::f64::consts::PI,
                Some(270.),
                Some(90.),
            ),
            (
                0.,
                90.,
                1e-10,
                "counterclockwise",
                90.,
                1e-10 * std::f64::consts::FRAC_PI_2,
                None,
                None,
            ),
        ] {
            let request = json!({"version":1,"geometry":{"op":"arc","center":[0,0],"radius":radius,"startAngle":start,"endAngle":end,"direction":direction}});
            let response = execute(&serde_json::to_vec(&request).unwrap());
            assert_eq!(response["ok"], true, "{response}");
            let actual = &response["geometry"];
            let input:EvaluationInput=serde_json::from_value(json!({"elements":[{
                "id":"arc","name":"arc","activity":"visible","type":"arcLine",
                "centerPoint":{"mode":"coordinate","x":0,"y":0},"radius":radius,"startAngleDeg":start,"endAngleDeg":end,"direction":direction
            }]})).unwrap();
            let native = evaluate_document_input(input);
            assert!(native.errors.is_empty());
            let expected = identity_free_geometry_value(&native.computed_geometry[0]).unwrap();
            assert_eq!(actual["path"], expected);
            close(&actual["path"]["sweepAngleDeg"], &json!(sweep));
            close(&actual["path"]["length"], &json!(length));
            close(&actual["startAngleDeg"], &json!(start_public));
            close(&actual["endAngleDeg"], &json!(end_public));
            assert_eq!(actual["direction"], direction);
        }
        let request = json!({"version":1,"geometry":{"op":"through","point1":[10,0],"point2":[0,-10],"point3":[-10,0],"startAngle":0,"endAngle":90}});
        let response = execute(&serde_json::to_vec(&request).unwrap());
        assert_eq!(response["ok"], true, "{response}");
        close(
            &response["geometry"]["path"]["length"],
            &json!(5. * std::f64::consts::PI),
        );
        close(&xy(&response["geometry"]["path"]["end"]), &json!([0, 10]));
        let native=evaluate_document_input(serde_json::from_value(json!({"elements":[{
            "id":"through","name":"through","activity":"visible","type":"threePointArcLine",
            "point1":{"mode":"coordinate","x":10,"y":0},"point2":{"mode":"coordinate","x":0,"y":-10},"point3":{"mode":"coordinate","x":-10,"y":0},"startAngleDeg":0,"endAngleDeg":90
        }]})).unwrap());
        assert!(native.errors.is_empty(), "{:?}", native.errors);
        assert_eq!(
            response["geometry"]["path"],
            identity_free_geometry_value(&native.computed_geometry[0]).unwrap()
        );
    }

    #[test]
    fn arc_adapter_rejects_invalid_or_nonfinite_geometry_then_recovers() {
        for request in [
            json!({"op":"arc","center":[0,0],"radius":0,"startAngle":0,"endAngle":90,"direction":"counterclockwise"}),
            json!({"op":"arc","center":[0,0],"radius":-1,"startAngle":0,"endAngle":90,"direction":"clockwise"}),
            json!({"op":"arc","center":[0,0],"radius":10,"startAngle":0,"endAngle":90,"direction":"sideways"}),
            json!({"op":"arc","center":[1e308,0],"radius":1e308,"startAngle":0,"endAngle":90,"direction":"counterclockwise"}),
            json!({"op":"arc","center":[0,0],"radius":100,"startAngle":1e16,"endAngle":1e16+90.0,"direction":"counterclockwise"}),
            json!({"op":"arc","center":[0,0],"radius":100,"startAngle":1e20,"endAngle":1e20+16384.0,"direction":"counterclockwise"}),
            json!({"op":"arc","center":[1e16,1e16],"radius":1,"startAngle":0,"endAngle":90,"direction":"counterclockwise"}),
            json!({"op":"through","point1":[0,0],"point2":[1,0],"point3":[2,0],"startAngle":0,"endAngle":90}),
            json!({"op":"through","point1":[0,0],"point2":[0,0],"point3":[-1,1],"startAngle":0,"endAngle":90}),
        ] {
            let result =
                execute(&serde_json::to_vec(&json!({"version":1,"geometry":request})).unwrap());
            assert_eq!(result["ok"], false, "{result}");
            assert!(result.get("geometry").is_none());
            assert_eq!(execute(br#"{"version":1,"geometry":{"op":"arc","center":[0,0],"radius":10,"startAngle":0,"endAngle":90,"direction":"counterclockwise"}}"#)["ok"],true);
        }
    }
}
