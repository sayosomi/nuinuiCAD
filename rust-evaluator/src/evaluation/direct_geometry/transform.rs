//! Shared strict request for point application and certified path derivation.
use super::super::line_transform::{transform_line_like_geometry, LineTransform};
use super::super::offset_types::EPSILON;
use super::*;

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub(super) enum Spec {
    #[serde(rename_all = "camelCase")]
    Move {
        from: [WireNumber; 2],
        to: [WireNumber; 2],
        angle: WireNumber,
        scale: WireNumber,
        mirror_x: bool,
    },
    #[serde(rename_all = "camelCase")]
    Reflect {
        axis_point1: [WireNumber; 2],
        axis_point2: [WireNumber; 2],
    },
}

fn position([x, y]: [WireNumber; 2]) -> OffsetPoint {
    OffsetPoint { x: x.0, y: y.0 }
}

// Numerical admission checks, not an alternative transformation. The
// underlying legacy owner is still the only producer of transformed geometry.
// Use its CAD epsilon with a small relative binary64 rounding allowance.
fn consistent(a: f64, b: f64) -> bool {
    a.is_finite()
        && b.is_finite()
        && (a - b).abs() <= EPSILON.max(a.abs().max(b.abs()) * f64::EPSILON * 16.0)
}
fn local_coordinate(point: OffsetPoint, origin: OffsetPoint) -> Result<OffsetPoint, String> {
    let local = OffsetPoint {
        x: point.x - origin.x,
        y: point.y - origin.y,
    };
    if !consistent(point.x, origin.x + local.x) || !consistent(point.y, origin.y + local.y) {
        return Err("Transform local coordinate loses precision".into());
    }
    Ok(local)
}
fn endpoint(value: &Value, key: &str) -> Result<OffsetPoint, String> {
    let point = native_point(value, key)?;
    Ok(OffsetPoint {
        x: point.x,
        y: point.y,
    })
}

impl Spec {
    fn validate_result(self, input: OffsetPoint, output: OffsetPoint) -> Result<(), String> {
        let (origin, destination, scale) = match self {
            Self::Move {
                from, to, scale, ..
            } => (position(from), position(to), scale.0),
            Self::Reflect { axis_point1, .. } => {
                (position(axis_point1), position(axis_point1), 1.0)
            }
        };
        let local = local_coordinate(input, origin)?;
        let actual = local_coordinate(output, destination)?;
        if let Self::Move {
            angle, mirror_x, ..
        } = self
        {
            // Legacy translation precedes a center-relative transform. Check
            // that translation has not already erased the local displacement.
            let moved = OffsetPoint {
                x: input.x + (destination.x - origin.x),
                y: input.y + (destination.y - origin.y),
            };
            let moved_local = local_coordinate(moved, destination)?;
            if !consistent(local.x, moved_local.x) || !consistent(local.y, moved_local.y) {
                return Err("Transform translation loses local precision".into());
            }
            if angle.0 == 0.0
                && !mirror_x
                && scale == 1.0
                && (!consistent(moved.x, output.x) || !consistent(moved.y, output.y))
            {
                return Err("Transform translation result loses precision".into());
            }
        }
        // Rotation and reflection preserve radius around their center, while
        // positive scaling changes it by exactly scale. Reject incoherent
        // finite outputs caused by cancellation in the shared legacy math.
        if !consistent(local.x.hypot(local.y) * scale, actual.x.hypot(actual.y)) {
            return Err("Transform radius loses precision".into());
        }
        Ok(())
    }

    fn native(self) -> Result<LineTransform, String> {
        match self {
            Self::Move {
                from,
                to,
                angle,
                scale,
                mirror_x,
            } => {
                if scale.0 <= 0. {
                    return Err("Transform scale must be positive".into());
                }
                Ok(LineTransform::move_between(
                    position(from),
                    position(to),
                    angle.0,
                    mirror_x,
                    scale.0,
                ))
            }
            Self::Reflect {
                axis_point1,
                axis_point2,
            } => {
                let a = position(axis_point1);
                let b = position(axis_point2);
                // The shared legacy reflection divides by this squared metric.
                // Overflow can produce an apparently finite but incorrect point.
                // Reject an unrepresentable metric at the SDK boundary rather
                // than changing the legacy algorithm or accepting its result.
                let dx = b.x - a.x;
                let dy = b.y - a.y;
                if !(dx * dx + dy * dy).is_finite() {
                    return Err("Reflection axis metric is non-finite".into());
                }
                LineTransform::reflect(a, b).ok_or_else(|| "Reflection axis is too short".into())
            }
        }
    }

    pub(super) fn point(self, source: [WireNumber; 2]) -> Result<Value, String> {
        let result = self
            .native()?
            .apply(position(source))
            .ok_or("Cannot transform point")?;
        finite(&[result.x, result.y])?;
        self.validate_result(position(source), result)?;
        Ok(json!({"point":[result.x,result.y]}))
    }

    // Use the exact same LineTransform point primitive as the actual
    // polyline result. This witness allocates no native path/certificate,
    // computes no tangents/lengths, and expands no unrelated geometry.
    pub(super) fn polyline_contour(self, points: &[[WireNumber; 2]]) -> Result<Value, String> {
        if !(2..=32768).contains(&points.len()) {
            return Err("Invalid polyline contour witness size".into());
        }
        let transform = self.native()?;
        let mut result = Vec::with_capacity(points.len());
        for &input in points {
            let input = position(input);
            let output = transform
                .apply(input)
                .ok_or("Cannot transform contour point")?;
            finite(&[output.x, output.y])?;
            self.validate_result(input, output)?;
            result.push([output.x, output.y]);
        }
        Ok(json!({"points":result}))
    }

    fn validate_length(self, source: &Value, result: &Value) -> Result<f64, String> {
        let scale = match self {
            Self::Move { scale, .. } => scale.0,
            Self::Reflect { .. } => 1.0,
        };
        if !consistent(
            native_number(source, "length")? * scale,
            native_number(result, "length")?,
        ) {
            return Err("Transform path length loses precision".into());
        }
        Ok(scale)
    }

    pub(super) fn bezier(self, source: &Value) -> Result<Value, String> {
        let result = transform_line_like_geometry(source, &self.native()?)
            .ok_or("Cannot transform Bezier")?;
        let scale = self.validate_length(source, &result)?;
        if native_number(source, "length")? <= 0. || native_number(&result, "length")? <= EPSILON {
            return Err("Degenerate Bezier transform".into());
        }
        for key in ["startTangentAngleDeg", "endTangentAngleDeg"] {
            native_number(&result, key)?;
        }
        let before = source["segments"]
            .as_array()
            .ok_or("Missing source cubics")?;
        let after = result["segments"]
            .as_array()
            .ok_or("Missing transformed cubics")?;
        if before.is_empty()
            || before.len() != after.len()
            || after
                .windows(2)
                .any(|pair| pair[0]["end"] != pair[1]["start"])
        {
            return Err("Invalid transformed Bezier topology".into());
        }
        // Authored intermediate parameters can survive scaling unchanged.
        // Check the actual control polygon, including both endpoint handles.
        for (input, output) in before.iter().zip(after) {
            let mut previous: Option<(OffsetPoint, OffsetPoint)> = None;
            for key in ["start", "control1", "control2", "end"] {
                let a = endpoint(input, key)?;
                let b = endpoint(output, key)?;
                self.validate_result(a, b)?;
                if let Some((p, q)) = previous {
                    let expected = (a.x - p.x).hypot(a.y - p.y) * scale;
                    let actual = (b.x - q.x).hypot(b.y - q.y);
                    if !consistent(expected, actual) || (expected > 0. && actual == 0.) {
                        return Err("Transform Bezier control distance loses precision".into());
                    }
                }
                previous = Some((a, b));
            }
        }
        Ok(result)
    }

    pub(super) fn polyline(self, source: &Value) -> Result<Value, String> {
        let result = transform_line_like_geometry(source, &self.native()?)
            .ok_or("Cannot transform polyline")?;
        let scale = self.validate_length(source, &result)?;
        let before = source["segments"]
            .as_array()
            .ok_or("Missing source polyline segments")?;
        let after = result["segments"]
            .as_array()
            .ok_or("Missing transformed polyline segments")?;
        if before.is_empty() || before.len() != after.len() || source["closed"] != result["closed"]
        {
            return Err("Invalid transformed polyline topology".into());
        }
        for key in ["start", "end"] {
            self.validate_result(endpoint(source, key)?, endpoint(&result, key)?)?;
        }
        for (input, output) in before.iter().zip(after) {
            for key in ["start", "end"] {
                self.validate_result(endpoint(input, key)?, endpoint(output, key)?)?;
            }
            let expected = native_number(input, "length")? * scale;
            let actual = native_number(output, "length")?;
            // Preserve real duplicate vertices and all-zero polylines; never
            // certify a nonzero segment that disappeared through rounding.
            if !consistent(expected, actual)
                || (native_number(input, "length")? > 0. && actual == 0.)
            {
                return Err("Transform polyline segment loses precision".into());
            }
        }
        // Constructor admission permits an implicit closed seam within its
        // native epsilon. A genuine legacy transform retains that segment
        // roster and scales its actual seam displacement. Raw constructor
        // validation must not be widened or reapplied to this certified
        // descendant (its coherent scaled seam can exceed that epsilon).
        let canonical =
            identity_free_geometry_value(&result).ok_or("Invalid transformed polyline")?;
        let segments = canonical["segments"]
            .as_array()
            .ok_or("Missing canonical segments")?;
        if segments
            .windows(2)
            .any(|pair| pair[0]["end"] != pair[1]["start"])
            || canonical["start"] != segments[0]["start"]
            || if canonical["closed"] == true {
                canonical["end"] != canonical["start"]
            } else {
                canonical["end"] != segments.last().unwrap()["end"]
            }
        {
            return Err("Invalid transformed polyline endpoints".into());
        }
        let gap = |shape: &Value, last: &Value| -> Result<f64, String> {
            let a = endpoint(shape, "start")?;
            let b = endpoint(last, "end")?;
            Ok((b.x - a.x).hypot(b.y - a.y))
        };
        if canonical["closed"] == true
            && !consistent(
                gap(source, before.last().unwrap())? * scale,
                gap(&canonical, segments.last().unwrap())?,
            )
        {
            return Err("Transform polyline closure loses precision".into());
        }
        let lengths = segments
            .iter()
            .map(|segment| native_number(segment, "length"))
            .collect::<Result<Vec<_>, _>>()?;
        if lengths.iter().sum::<f64>() != native_number(&canonical, "length")? {
            return Err("Invalid transformed polyline length".into());
        }
        let has_direction = lengths.iter().any(|length| *length > EPSILON);
        for key in ["startTangentAngleDeg", "endTangentAngleDeg"] {
            if has_direction {
                native_number(&canonical, key)?;
            } else if !canonical[key].is_null() {
                return Err("Invalid transformed polyline direction".into());
            }
        }
        Ok(result)
    }

    pub(super) fn joined(self, source: &Value, offset_derived: bool) -> Result<Value, String> {
        let result = transform_line_like_geometry(source, &self.native()?)
            .ok_or("Cannot transform segmented path")?;
        // The legacy segmented owner remeasures cubics and sums forward.
        // Stored descendant lengths need not scale with that new measurement.
        native_number(&result, "length")?;
        let scale = match self {
            Self::Move { scale, .. } => scale.0,
            Self::Reflect { .. } => 1.0,
        };
        let before = source["segments"]
            .as_array()
            .ok_or("Missing joined segments")?;
        let after = result["segments"]
            .as_array()
            .ok_or("Missing transformed segments")?;
        if before.is_empty() || before.len() != after.len() || source["closed"] != result["closed"]
        {
            return Err("Invalid transformed join topology".into());
        }
        // Check actual local distances, including admitted gaps. Never
        // reconnect the contour or reapply construction tolerances.
        let check_span =
            |a: OffsetPoint, b: OffsetPoint, x: OffsetPoint, y: OffsetPoint, internal: bool| {
                let expected = (a.x - b.x).hypot(a.y - b.y) * scale;
                let actual = (x.x - y.x).hypot(x.y - y.y);
                if !consistent(expected, actual) || (internal && expected > 0. && actual == 0.) {
                    return Err("Transform joined span loses precision");
                }
                Ok(())
            };
        let mut previous = if source["closed"] == true {
            Some((endpoint(source, "end")?, endpoint(&result, "end")?))
        } else {
            None
        };
        for (input, output) in before.iter().zip(after) {
            if input["kind"] != output["kind"] {
                return Err("Changed joined primitive".into());
            }
            native_number(output, "length")?;
            let keys: &[&str] = match input["kind"].as_str() {
                Some("line") => &["start", "end"],
                Some("bezier") => &["start", "control1", "control2", "end"],
                Some("arc") => {
                    let radius = native_number(output, "radius")?;
                    // Offset trimming can leave a legitimate endpoint off the
                    // original circle. Legacy move measures the new radius at
                    // the actual start (which can change on reversal). Verify
                    // that radial span scales, not the stale construction radius.
                    // Ordinary joins still require the canonical radius.
                    let input_radius = if offset_derived {
                        let start = endpoint(input, "start")?;
                        let center = endpoint(input, "center")?;
                        (start.x - center.x).hypot(start.y - center.y)
                    } else {
                        native_number(input, "radius")?
                    };
                    if !consistent(input_radius * scale, radius) {
                        return Err("Transform joined radius loses precision".into());
                    }
                    &["start", "center", "end"]
                }
                _ => return Err("Invalid joined primitive".into()),
            };
            for key in keys {
                let a = endpoint(input, key)?;
                let b = endpoint(output, key)?;
                self.validate_result(a, b)?;
                if let Some((p, q)) = previous {
                    check_span(p, a, q, b, *key != "start")?;
                }
                previous = Some((a, b));
            }
        }
        Ok(result)
    }

    pub(super) fn path(self, source: &Value) -> Result<Value, String> {
        let result = transform_line_like_geometry(source, &self.native()?)
            .ok_or("Cannot transform segment or arc")?;
        // Overflow becomes JSON null. A transformed line always needs both directions.
        for field in [
            "length",
            "startAngleDeg",
            "endAngleDeg",
            "startTangentAngleDeg",
            "endTangentAngleDeg",
        ] {
            native_number(&result, field)?;
        }
        for key in ["start", "end"] {
            self.validate_result(endpoint(source, key)?, endpoint(&result, key)?)?;
        }
        let scale = self.validate_length(source, &result)?;
        if source["kind"] == "arcLine" {
            self.validate_result(endpoint(source, "center")?, endpoint(&result, "center")?)?;
            // The legacy owner measures radius at the start only. Check both
            // radial vectors against the source before certifying the contour.
            let expected = native_number(source, "radius")? * scale;
            let center = endpoint(&result, "center")?;
            let end = endpoint(&result, "end")?;
            let end_radius = (end.x - center.x).hypot(end.y - center.y);
            if expected <= EPSILON
                || end_radius <= EPSILON
                || !consistent(expected, native_number(&result, "radius")?)
                || !consistent(expected, end_radius)
            {
                return Err("Transform arc radius loses precision".into());
            }
            // A genuine zero-sweep arc is supported by the SDK and legacy
            // transform owner, so preserve it rather than treating it as a
            // collapsed nonzero contour.
            if native_number(source, "length")? > 0.0 && native_number(&result, "length")? == 0.0 {
                return Err("Transform produced a degenerate arc".into());
            }
            validate_path(&result)?;
        }
        Ok(result)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::evaluation::{evaluate_document_input, EvaluationInput};

    fn call(request: Value) -> Result<Value, String> {
        construct(serde_json::from_value(request).unwrap())
    }

    #[test]
    fn ordinary_join_matches_materialized_moves_and_closed_seam() {
        native_path_reference::initialize("e".repeat(32)).unwrap();
        let point = |id: &str, x: f64, y: f64| json!({"id":id,"name":id,"activity":"visible","type":"freePoint","x":x,"y":y});
        let r = |id: &str| json!({"mode":"reference","pointId":id});
        let evaluate = |doc: Value, id: &str| {
            let actual =
                evaluate_document_input(serde_json::from_value::<EvaluationInput>(doc).unwrap());
            assert!(actual.errors.is_empty(), "{:?}", actual.errors);
            identity_free_geometry_value(
                actual
                    .computed_geometry
                    .iter()
                    .find(|v| v["elementId"] == id)
                    .unwrap(),
            )
            .unwrap()
        };
        let derive = |operation: Value| call(json!({"op":"ordinaryDerive","operation":operation}));
        for closed in [false, true] {
            let mut elements = vec![
                point("a", 0., 0.),
                point("b", 10., 0.),
                json!({"id":"line","name":"line","activity":"visible","type":"line","startPoint":r("a"),"endPoint":r("b")}),
            ];
            if closed {
                elements.extend([point("c",0.,8e-10),
                    json!({"id":"last","name":"last","activity":"visible","type":"line","startPoint":r("b"),"endPoint":r("c")})]);
            } else {
                elements.extend([point("c",20.,10.),point("m",13.,7.),point("center",20.,20.),point("from",2.,3.),point("to",10.,-5.),point("axis",5.,7.),
                    json!({"id":"curve","name":"curve","activity":"visible","type":"bezierCurve","startPoint":r("b"),"endPoint":r("c"),
                        "startHandleAngleDeg":90,"startHandleLength":4,"endHandleAngleDeg":-160,"endHandleLength":2,
                        "intermediatePoints":[{"id":"mid","point":r("m"),"handleAngleDeg":-80,"incomingHandleLength":2,"outgoingHandleLength":5}]}),
                    json!({"id":"arc","name":"arc","activity":"visible","type":"arcLine","centerPoint":r("center"),"radius":10,"startAngleDeg":270,"endAngleDeg":0,"direction":"counterclockwise"}),
                    json!({"id":"first","name":"first","activity":"visible","type":"joinedPath","pathIds":["line","curve"],"closed":false})]);
            }
            let ids = if closed {
                ["line", "last"]
            } else {
                ["first", "arc"]
            };
            elements.push(json!({"id":"whole","name":"whole","activity":"visible","type":"joinedPath","pathIds":ids,"closed":closed}));
            let shape = |id: &str| evaluate(json!({"elements":elements}), id);
            let second = if closed { "last" } else { "curve" };
            let first=call(json!({"op":"join","certificate":"ordinary","closed":closed,"paths":[shape("line"),shape(second)]})).unwrap();
            let source = if closed {
                first
            } else {
                derive(json!({"kind":"join","closed":false,"paths":[first,{"path":shape("arc")}]}))
                    .unwrap()
            };
            assert_eq!(source["path"], shape("whole"));
            for (mut op, spec, length) in if closed {
                vec![(
                    json!({"type":"move","startPoint":r("a"),"angleDeg":0,"scale":2}),
                    json!({"kind":"move","from":[0,0],"to":[0,0],"angle":0,"mirrorX":false,"scale":2}),
                    40.,
                )]
            } else {
                vec![
                    (
                        json!({"type":"move","startPoint":r("from"),"endPoint":r("to"),"angleDeg":90,"mirrorX":true,"scale":1.5}),
                        json!({"kind":"move","from":[2,3],"to":[10,-5],"angle":90,"mirrorX":true,"scale":1.5}),
                        67.05912095662516,
                    ),
                    (
                        json!({"type":"symmetricMove","axisPoint1":r("from"),"axisPoint2":r("axis")}),
                        json!({"kind":"reflect","axisPoint1":[2,3],"axisPoint2":[5,7]}),
                        44.70608063775011,
                    ),
                ]
            } {
                op["id"] = json!("op");
                op["name"] = json!("op");
                op["activity"] = json!("visible");
                op["baseLineIds"] = json!(["whole"]);
                elements.push(op);
                let expected = evaluate(json!({"elements":elements}), "whole");
                elements.pop();
                let operation = json!({"kind":"transform","source":source,"transform":spec});
                let result = derive(operation.clone()).unwrap();
                assert_eq!(result["path"], expected);
                call(json!({"op":"ordinaryPresentation","path":result["path"],"certificate":result["certificate"]})).unwrap();
                assert!((expected["length"].as_f64().unwrap() - length).abs() < 1e-12);
                if closed {
                    assert_eq!(expected["end"]["y"], 1.6e-9);
                }
                let mut verify = json!({"op":"ordinaryVerifyDerived","operation":operation,"path":result["path"],"certificate":result["certificate"]});
                call(verify.clone()).unwrap();
                verify["path"]["segments"][0]["length"] = json!(999.);
                assert!(call(verify).is_err());
                let mut raw = operation;
                raw["source"] = json!({"path":source["path"]});
                assert!(derive(raw).is_err());
                let rev = derive(json!({"kind":"reverse","source":result})).unwrap();
                assert_eq!(rev["path"]["start"], expected["end"]);
            }
        }
    }

    #[test]
    fn transformed_join_descendants_and_precision() {
        native_path_reference::initialize("f".repeat(32)).unwrap();
        let derive = |operation: Value| call(json!({"op":"ordinaryDerive","operation":operation}));
        let source=call(json!({"op":"join","certificate":"ordinary","closed":false,"paths":[
            {"kind":"line","start":{"x":0,"y":0},"end":{"x":10,"y":0},"length":10,"startAngleDeg":0,"endAngleDeg":0}
        ]})).unwrap();
        let scale = |operand: &Value, factor: f64, pivot: f64| {
            derive(json!({"kind":"transform",
            "source":{"path":operand["path"],"certificate":operand["certificate"]},
            "transform":{"kind":"move","from":[pivot,0],"to":[pivot,0],"angle":0,"mirrorX":false,"scale":factor}}))
        };
        assert!(scale(&source, 1e-15, 0.).is_err());
        assert!(scale(&source, 1., 1e20).is_err());
        let moved = scale(&source, 2., 0.).unwrap();
        let pair = derive(json!({"kind":"split","source":moved,"at":[6,0]})).unwrap();
        assert_eq!(scale(&pair["near"], 2., 0.).unwrap()["path"]["length"], 12.);
        assert_eq!(scale(&pair["far"], 2., 0.).unwrap()["path"]["length"], 28.);
        let part=derive(json!({"kind":"extract","source":moved,"left":{"kind":"start"},"right":{"kind":"point","value":[6,0]}})).unwrap();
        assert!(part.get("extractionStations").is_some());
        let fresh = scale(&part, 2., 0.).unwrap();
        assert!(fresh.get("extractionStations").is_none());
        assert_eq!(fresh["path"]["length"], 12.);
        assert_eq!(source["path"]["length"], 10.);
    }

    #[test]
    fn ordinary_join_keeps_auto_oriented_internal_gap() {
        native_path_reference::initialize("b".repeat(32)).unwrap();
        let source=call(json!({"op":"join","certificate":"ordinary","closed":false,"paths":[
            {"kind":"line","start":{"x":0,"y":0},"end":{"x":10,"y":0},"length":10,"startAngleDeg":0,"endAngleDeg":0},
            {"kind":"line","start":{"x":20,"y":8e-10},"end":{"x":10,"y":8e-10},"length":10,"startAngleDeg":180,"endAngleDeg":180}
        ]})).unwrap();
        let moved=call(json!({"op":"ordinaryDerive","operation":{"kind":"transform","source":source,
            "transform":{"kind":"move","from":[0,0],"to":[0,0],"angle":0,"mirrorX":false,"scale":2}}})).unwrap();
        let path = &moved["path"];
        assert_eq!(path["segments"][0]["end"]["y"], 0.);
        assert_eq!(path["segments"][1]["start"]["y"], 1.6e-9);
        assert_eq!(path["end"]["x"], 40.);
        assert_eq!(path["length"], 40.);
    }

    #[test]
    fn certified_polyline_retains_scaled_implicit_closed_seam() {
        native_path_reference::initialize("d".repeat(32)).unwrap();
        let source=call(json!({"op":"certifiedPrimitive","construction":{"op":"polyline","points":[[0,0],[10,0],[0,8e-10]],"closed":true}})).unwrap();
        let spec =
            json!({"kind":"move","from":[0,0],"to":[0,0],"angle":0,"mirrorX":false,"scale":2});
        let refpoint = |id: &str| json!({"mode":"reference","pointId":id});
        let doc = json!({"elements":[
            {"id":"a","name":"a","activity":"visible","type":"freePoint","x":0,"y":0},
            {"id":"b","name":"b","activity":"visible","type":"freePoint","x":10,"y":0},
            {"id":"c","name":"c","activity":"visible","type":"freePoint","x":0,"y":8e-10},
            {"id":"poly","name":"poly","type":"polyline","activity":"visible","points":[refpoint("a"),refpoint("b"),refpoint("c")],"closed":true},
            {"id":"op","name":"op","activity":"visible","type":"move","startPoint":refpoint("a"),"baseLineIds":["poly"],"angleDeg":0,"scale":2}
        ]});
        let old = evaluate_document_input(serde_json::from_value::<EvaluationInput>(doc).unwrap());
        assert!(old.errors.is_empty(), "{:?}", old.errors);
        let actual = old
            .computed_geometry
            .iter()
            .find(|v| v["elementId"] == "poly")
            .unwrap();
        let transformed=call(json!({"op":"ordinaryDerive","operation":{"kind":"transform","source":source,"transform":spec}})).unwrap();
        assert_eq!(
            transformed["path"],
            identity_free_geometry_value(actual).unwrap()
        );
        assert_eq!(transformed["path"]["segments"].as_array().unwrap().len(), 2);
        // Raw validation retains its existing constructor epsilon. The
        // certified result comes from the actual legacy transform instead.
        assert!(validate_path(&transformed["path"]).is_err());
        assert!(call(json!({"op":"ordinaryPresentation","path":transformed["path"],"certificate":transformed["certificate"]})).is_ok());
    }

    #[test]
    fn certified_polyline_matches_materialized_move_and_reflection() {
        native_path_reference::initialize("c".repeat(32)).unwrap();
        let point = |id: &str, x: i32, y: i32| json!({"id":id,"name":id,"type":"freePoint","activity":"visible","x":x,"y":y});
        let reference = |id: &str| json!({"mode":"reference","pointId":id});
        for (closed, zero) in [(false, false), (true, false), (false, true), (true, true)] {
            let ids = if zero {
                vec!["a", "a", "a"]
            } else {
                vec!["a", "b", "b", "c"]
            };
            let coords = if zero {
                json!([[5, 7], [5, 7], [5, 7]])
            } else {
                json!([[5, 7], [7, 4], [7, 4], [3, -2]])
            };
            let source=call(json!({"op":"certifiedPrimitive","construction":{"op":"polyline","points":coords,"closed":closed}})).unwrap();
            for (mut operation, spec) in [
                (
                    json!({"type":"move","startPoint":reference("from"),"endPoint":reference("to"),"angleDeg":90,"mirrorX":true,"scale":1.5}),
                    json!({"kind":"move","from":[2,3],"to":[10,-5],"angle":90,"mirrorX":true,"scale":1.5}),
                ),
                (
                    json!({"type":"symmetricMove","axisPoint1":reference("from"),"axisPoint2":reference("a")}),
                    json!({"kind":"reflect","axisPoint1":[2,3],"axisPoint2":[5,7]}),
                ),
            ] {
                operation["id"] = json!("op");
                operation["name"] = json!("op");
                operation["activity"] = json!("visible");
                operation["baseLineIds"] = json!(["poly"]);
                let doc = json!({"elements":[point("from",2,3),point("to",10,-5),point("a",5,7),point("b",7,4),point("c",3,-2),
                    {"id":"poly","name":"poly","activity":"visible","type":"polyline","points":ids.iter().map(|id|reference(id)).collect::<Vec<_>>(),"closed":closed},operation]});
                let actual = evaluate_document_input(
                    serde_json::from_value::<EvaluationInput>(doc).unwrap(),
                );
                assert!(actual.errors.is_empty(), "{:?}", actual.errors);
                let shape = actual
                    .computed_geometry
                    .iter()
                    .find(|v| v["elementId"] == "poly")
                    .unwrap();
                let transformed=call(json!({"op":"ordinaryDerive","operation":{"kind":"transform","source":source,"transform":spec}})).unwrap();
                assert_eq!(
                    transformed["path"],
                    identity_free_geometry_value(shape).unwrap()
                );
            }
        }
    }

    #[test]
    fn certified_arc_matches_materialized_move_and_reflection() {
        native_path_reference::initialize("b".repeat(32)).unwrap();
        let point = |id: &str, x: i32, y: i32| json!({"id":id,"name":id,"activity":"visible","type":"freePoint","x":x,"y":y});
        let reference = |id: &str| json!({"mode":"reference","pointId":id});
        for (start_angle, end_angle, expected_sweep) in [(350, 120, 230.), (0, 0, 0.)] {
            let source = call(json!({"op":"certifiedPrimitive","construction":{
                "op":"arc","center":[-4,8],"radius":7,"startAngle":start_angle,"endAngle":end_angle,"direction":"clockwise"
            }})).unwrap();
            for (mut op, spec) in [
                (
                    json!({"type":"move","startPoint":reference("from"),"endPoint":reference("to"),"angleDeg":90,"scale":1.5,"mirrorX":true}),
                    json!({"kind":"move","from":[2,3],"to":[10,-5],"angle":90,"scale":1.5,"mirrorX":true}),
                ),
                (
                    json!({"type":"symmetricMove","axisPoint1":reference("from"),"axisPoint2":reference("axis")}),
                    json!({"kind":"reflect","axisPoint1":[2,3],"axisPoint2":[5,7]}),
                ),
            ] {
                op["id"] = json!("op");
                op["name"] = json!("op");
                op["activity"] = json!("visible");
                op["baseLineIds"] = json!(["arc"]);
                let doc = json!({"elements":[point("from",2,3),point("to",10,-5),point("axis",5,7),point("center",-4,8),
                {"id":"arc","name":"arc","type":"arcLine","activity":"visible","centerPoint":reference("center"),
                 "radius":7,"startAngleDeg":start_angle,"endAngleDeg":end_angle,"direction":"clockwise"},op]});
                let result = evaluate_document_input(
                    serde_json::from_value::<EvaluationInput>(doc).unwrap(),
                );
                assert!(result.errors.is_empty(), "{:?}", result.errors);
                let arc = result
                    .computed_geometry
                    .iter()
                    .find(|v| v["elementId"] == "arc")
                    .unwrap();
                let derived = call(json!({"op":"ordinaryDerive","operation":{
                    "kind":"transform","source":source,"transform":spec
                }}))
                .unwrap();
                assert_eq!(derived["path"], identity_free_geometry_value(arc).unwrap());
                assert_eq!(derived["path"]["sweepAngleDeg"], expected_sweep);
            }
        }
    }

    #[test]
    fn materialized_move_and_symmetric_move_match_certified_lines() {
        native_path_reference::initialize("a".repeat(32)).unwrap();
        let source=call(json!({"op":"certifiedPrimitive","construction":{"op":"segment","start":[5,7],"end":[7,4]}})).unwrap();
        let reference = |id: &str| json!({"mode":"reference","pointId":id});
        let point = |id: &str, x: i32, y: i32| json!({"id":id,"name":id,"activity":"visible","type":"freePoint","x":x,"y":y});
        for case in 0..6 {
            let mut op = json!({"type":"move","startPoint":reference("from"),"endPoint":reference("to"),"angleDeg":90,"scale":1.5,"mirrorX":true});
            let mut spec = json!({"kind":"move","from":[2,3],"to":[10,-5],"angle":90,"scale":1.5,"mirrorX":true});
            match case {
                1 => {
                    op.as_object_mut().unwrap().remove("endPoint");
                    spec["to"] = json!([2, 3]);
                }
                2 | 4 => {
                    op = json!({"type":"symmetricMove","axisPoint1":reference("from"),"axisPoint2":reference(if case==2{"ax2"}else{"from"})});
                    spec = json!({"kind":"reflect","axisPoint1":[2,3],"axisPoint2":if case==2{[5,7]}else{[2,3]}});
                }
                3 | 5 => {
                    op = json!({"type":"move","startPoint":reference("from"),"endPoint":reference("to"),"angleDeg":0});
                    if case == 3 {
                        op["scale"] = json!(0);
                        spec["scale"] = json!(0);
                    }
                }
                _ => {}
            }
            op["baseLineIds"] = json!([if case == 5 { "a" } else { "line" }]);
            op["id"] = json!("op");
            op["name"] = json!("op");
            op["activity"] = json!("visible");
            let doc = json!({"elements":[point("from",2,3),point("to",10,-5),point("ax2",5,7),point("a",5,7),point("b",7,4),
                {"id":"line","name":"line","type":"line","activity":"visible","startPoint":reference("a"),"endPoint":reference("b")},op]});
            let result =
                evaluate_document_input(serde_json::from_value::<EvaluationInput>(doc).unwrap());
            assert_eq!(
                result.errors.len(),
                usize::from(case >= 3),
                "{:?}",
                result.errors
            );
            let find = |id: &str| {
                result
                    .computed_geometry
                    .iter()
                    .find(|v| v["elementId"] == id)
                    .unwrap()
            };
            assert_eq!(find("a")["x"], 5.);
            assert_eq!(find("a")["y"], 7.);
            let line = identity_free_geometry_value(find("line")).unwrap();
            if case >= 3 {
                assert_eq!(line, source["path"]);
            }
            if case == 5 {
                continue;
            }
            let derived = call(
                json!({"op":"ordinaryDerive","operation":{"kind":"transform","source":source,"transform":spec}}),
            );
            if case >= 3 {
                assert!(derived.is_err());
                continue;
            }
            assert_eq!(derived.unwrap()["path"], line);
            let expected = [
                [4., -9.5, 8.5, -12.5],
                [-4., -1.5, 0.5, -4.5],
                [5., 7., 1.56, 8.08],
            ][case];
            for (value, target) in [
                &line["start"]["x"],
                &line["start"]["y"],
                &line["end"]["x"],
                &line["end"]["y"],
            ]
            .into_iter()
            .zip(expected)
            {
                assert!((value.as_f64().unwrap() - target).abs() < 1e-12);
            }
        }
    }

    #[test]
    fn point_matches_legacy_transform_copy() {
        let number = |value: f64| json!({"kind":"numberLiteral","span":{"start":0,"end":1},"value":value,"type":{"kind":"number"}});
        let coordinate = |x, y| json!({"kind":"coordinate","x":number(x),"y":number(y)});
        let entry = |id: &str, index: i32, construction: Value| {
            json!({"sourceStatementId":id,"sourceStatementIndex":index,
            "declaredInterfaceType":"point","occurrence":{"sourceStatementId":id,"instancePath":[]},"executionPosition":index,"construction":construction})
        };
        let copy = json!({"kind":"transformCopy","startPoint":coordinate(2.,3.),"endPoint":coordinate(10.,-5.),
            "angleDeg":number(90.),"scale":number(1.5),"mirrorX":{"kind":"booleanLiteral","span":{"start":0,"end":1},"value":true,"type":{"kind":"boolean"}},
            "source":{"target":{"kind":"geometryValue","statementId":"a","statementIndex":1,"occurrence":{"sourceStatementId":"a","instancePath":[]},"geometryType":"point"}}});
        let mut input: EvaluationInput = serde_json::from_value(json!({"elements":[]})).unwrap();
        input.geometry_value_program = Some(json!([
            entry("a", 1, coordinate(7., 4.)),
            entry("copy", 2, copy)
        ]));
        let result = evaluate_document_input(input);
        assert!(result.errors.is_empty(), "{:?}", result.errors);
        let legacy = &result.computed_geometry_values[1]["value"];
        let actual=call(json!({"op":"transformPoint","source":[7,4],"transform":{"kind":"move","from":[2,3],"to":[10,-5],"angle":90,"scale":1.5,"mirrorX":true}})).unwrap();
        assert_eq!(actual["point"], json!([legacy["x"], legacy["y"]]));
        assert_eq!(actual["point"], json!([8.5, -12.5]));
    }
}
