//! Private, versioned construction adapter. No document or host evaluation.
use super::bezier_evaluator::{resolved_bezier_geometry, ResolvedKnot, BEZIER_LENGTH_STEPS};
use super::bezier_feature_point_evaluator::{
    checked_bezier_bulge_point_at, checked_bezier_extreme_point_at,
};
use super::bezier_math::{distance, Point};
use super::bezier_path::approximate_segment_length;
use super::division_placement::DivisionPlacementKind;
use super::extract_path_interval::{
    extract_identity_free_interval, extract_retained_interval, path_distance, tangent_angle,
    ExtractBoundary,
};
use super::geometry_value_kernels::{
    common_tangent_geometry_kernel, coordinate_geometry_kernel, direct_arc_geometry_kernel,
    division_point_geometry_kernel, line_distance_geometry_kernel, offset_point_geometry_kernel,
    polar_line_geometry_kernel, polar_point_geometry_kernel, segment_geometry_kernel,
    through_arc_geometry_kernel, StructuralArcLine, StructuralPoint, StructuralSegment,
};
use super::geometry_value_runtime::identity_free_geometry_value;
use super::geometry_value_runtime::{
    identity_free_arc_value, identity_free_polyline_value, polyline_json,
};
use super::joined_path_evaluator::join_identity_free_paths;
use super::line_intersections::find_line_intersections;
use super::line_path::{geometry_length, point_at_distance_from_endpoint};
use super::line_tangent_offset_point_evaluator::{
    angle_offset, tangent_offset_point_geometry_kernel,
};
use super::numeric_expression::{
    arc_public_angles, bezier_public_angles, computed_reference_value, line_angle_between_endpoints,
};
use super::offset_bezier::approximate_bezier_length as offset_bezier_length;
use super::offset_joins::arc_join_max_inward_error;
use super::offset_paths::build_offset_line_geometry;
use super::offset_types::{
    offset_line_endpoint_measurements_from_values, OffsetPoint, OffsetSegment,
};
use super::path_reverse_geometry::{reverse_bezier_segment_shape, reverse_identity_free_path};
use super::scalars::{atan2_degrees_360, degrees_to_radians, normalize_degrees_360, spread_angle};
use super::split_line_evaluator::{split_identity_free_measured, SplitOrigin};
use serde::de::{value::MapAccessDeserializer, MapAccess, Visitor};
use serde::{Deserialize, Deserializer, Serialize, Serializer};
use serde_json::{json, Value};
use std::fmt;
use std::marker::PhantomData;

mod bezier_operation;
#[cfg(test)]
mod bezier_tests;
mod exact_receipt;
mod native_path_reference;
mod ordinary_descendant;
mod retained_corner;
mod retained_edge;
mod transform;
use native_path_reference::OrdinaryToken;

// Derived struct deserialization also accepts positional sequences. At this
// JSON boundary named records must be objects, preserving the normal serde
// field/duplicate validation rather than round-tripping through a Value.
#[derive(Serialize)]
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

// The private SDK sends decimal strings from JS Number.toString so
// Rust's correctly rounded f64 parser preserves the original binary64.
// The earlier numeric JSON form remains accepted for existing callers,
// but default serde_json float parsing is not a lossless carrier.
#[derive(Clone, Copy)]
struct WireNumber(f64);
impl<'de> Deserialize<'de> for WireNumber {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct NumberVisitor;
        impl<'de> Visitor<'de> for NumberVisitor {
            type Value = WireNumber;
            fn expecting(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
                formatter.write_str("a finite number or its exact decimal representation")
            }
            fn visit_f64<E: serde::de::Error>(self, value: f64) -> Result<Self::Value, E> {
                if value.is_finite() {
                    Ok(WireNumber(value))
                } else {
                    Err(E::custom("Non-finite geometry number"))
                }
            }
            fn visit_i64<E: serde::de::Error>(self, value: i64) -> Result<Self::Value, E> {
                self.visit_f64(value as f64)
            }
            fn visit_u64<E: serde::de::Error>(self, value: u64) -> Result<Self::Value, E> {
                self.visit_f64(value as f64)
            }
            fn visit_str<E: serde::de::Error>(self, value: &str) -> Result<Self::Value, E> {
                let number = value.parse::<f64>().map_err(E::custom)?;
                self.visit_f64(number)
            }
        }
        deserializer.deserialize_any(NumberVisitor)
    }
}
impl Serialize for WireNumber {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_f64(self.0)
    }
}
fn wire_point([x, y]: [WireNumber; 2]) -> Result<StructuralPoint, String> {
    point([x.0, y.0])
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
    BezierProcess {
        operation: Object<bezier_operation::Operation>,
    },
    BezierVerify {
        operation: Object<bezier_operation::Operation>,
        certificate: Object<OrdinaryToken>,
        path: Object<WirePath>,
        side: Option<ordinary_descendant::Side>,
    },
    CertifiedPrimitive {
        construction: Object<retained_edge::Construction>,
    },
    VerifyCertifiedPrimitive {
        construction: Object<retained_edge::Construction>,
        certificate: Object<OrdinaryToken>,
        path: Object<WirePath>,
    },
    RetainedCorner {
        operation: Box<Object<retained_corner::Operation>>,
    },
    VerifyRetainedCorner {
        operation: Box<Object<retained_corner::Operation>>,
        outputs: Box<[Object<retained_corner::Output>; 3]>,
    },
    RetainedEdge {
        operation: Box<Object<retained_edge::Operation>>,
    },
    VerifyRetainedEdge {
        operation: Box<Object<retained_edge::Operation>>,
        target: [WireNumber; 2],
        outputs: Box<[Object<retained_edge::Output>; 2]>,
    },
    NativePathInit {
        instance: String,
    },
    NativePathRelease {
        reference: Object<WirePath>,
    },
    NativePathTransform {
        path: Object<WirePath>,
        transform: Object<transform::Spec>,
    },
    NativePathVerifyExact {
        operation: Box<Object<exact_receipt::Operation>>,
        outputs: Vec<Object<exact_receipt::Output>>,
    },
    NativePathVerifyOffsetJoined {
        reference: Object<WirePath>,
        path: Object<WirePath>,
        measurement: Option<Object<WireNativeMeasurement>>,
        source: Option<Box<Object<WirePath>>>,
        #[serde(rename = "extractionStations")]
        extraction_stations: Option<Object<WireExtractionStations>>,
    },
    NativePathVerifyEndpoint {
        reference: Object<WirePath>,
        path: Object<WirePath>,
        measurement: Object<WireNativeMeasurement>,
        source: Box<Object<WirePath>>,
        endpoint: PathEndpoint,
        target: [WireNumber; 2],
    },
    OrdinaryDerive {
        legacy: Option<Vec<Object<WirePath>>>,
        operation: Object<ordinary_descendant::Operation>,
    },
    #[serde(rename_all = "camelCase")]
    OrdinaryVerifyDerived {
        legacy: Option<Object<ordinary_descendant::Legacy>>,
        operation: Box<Object<ordinary_descendant::Operation>>,
        certificate: Object<OrdinaryToken>,
        path: Object<WirePath>,
        side: Option<ordinary_descendant::Side>,
        extraction_stations: Option<Object<WireExtractionStations>>,
    },
    OrdinaryRelease {
        certificate: Object<OrdinaryToken>,
    },
    OrdinaryVerifyJoin {
        certificate: Object<OrdinaryToken>,
        path: Object<WirePath>,
        paths: Vec<Object<WirePath>>,
        closed: bool,
    },
    OrdinaryStats {
        instance: String,
    },
    OrdinaryExtendTrim {
        certificate: Object<OrdinaryToken>,
        path: Object<WirePath>,
        endpoint: PathEndpoint,
        target: [WireNumber; 2],
    },
    OrdinaryVerifyEndpoint {
        certificate: Object<OrdinaryToken>,
        path: Object<WirePath>,
        source: Object<OrdinaryToken>,
        endpoint: PathEndpoint,
        target: [WireNumber; 2],
    },
    NativePathStats {
        instance: String,
    },
    NativePathDispose {
        instance: String,
    },
    TransformPoint {
        source: [WireNumber; 2],
        transform: Object<transform::Spec>,
    },
    // Stateless trusted contour witness: one bounded call, no path tokens.
    TransformPolylineContour {
        points: Vec<[WireNumber; 2]>,
        transform: Object<transform::Spec>,
    },
    Point {
        x: WireNumber,
        y: WireNumber,
    },
    Offset {
        from: [WireNumber; 2],
        dx: WireNumber,
        dy: WireNumber,
    },
    Polar {
        from: [WireNumber; 2],
        angle: WireNumber,
        distance: WireNumber,
    },
    Between {
        start: [WireNumber; 2],
        end: [WireNumber; 2],
        placement: Object<WirePlacement>,
    },
    Segment {
        start: [WireNumber; 2],
        end: [WireNumber; 2],
    },
    PolarLine {
        start: [WireNumber; 2],
        angle: WireNumber,
        length: WireNumber,
    },
    Polyline {
        points: Vec<[WireNumber; 2]>,
        closed: bool,
    },
    OrdinaryPresentation {
        path: Object<WirePath>,
        certificate: Object<OrdinaryToken>,
    },
    OrdinaryLength {
        path: Object<WirePath>,
        certificate: Object<OrdinaryToken>,
    },
    OnLine {
        #[serde(default, deserialize_with = "read_certificate")]
        certificate: Option<Object<OrdinaryToken>>,
        path: Object<WirePath>,
        from: PathEndpoint,
        placement: Object<WirePlacement>,
    },
    Intersection {
        line1: Object<PathInput>,
        line2: Object<PathInput>,
        index: WireNumber,
        extensions: bool,
    },
    #[serde(rename_all = "camelCase")]
    BezierExtremePoint {
        source: Object<PathInput>,
        segment_index: WireNumber,
        direction: WireNumber,
    },
    #[serde(rename_all = "camelCase")]
    BezierBulgePoint {
        source: Object<PathInput>,
        segment_index: WireNumber,
    },
    TangentOffset {
        line: Object<PathInput>,
        base: [WireNumber; 2],
        distance: WireNumber,
        mode: Object<TangentOffsetMode>,
    },
    Split {
        #[serde(default)]
        exact: bool,
        source: Object<WirePath>,
        at: [WireNumber; 2],
        retention: Option<NativeRetention>,
    },
    Extract {
        source: Object<WirePath>,
        left: Object<WireExtractBoundary>,
        right: Object<WireExtractBoundary>,
        retention: Option<NativeRetention>,
    },
    ExtendTrim {
        source: Object<WirePath>,
        endpoint: PathEndpoint,
        target: [WireNumber; 2],
    },
    CommonTangent {
        first: Object<PathInput>,
        second: Object<PathInput>,
        kind: TangentKind,
        side: TangentSide,
    },
    Distance {
        point1: [WireNumber; 2],
        point2: [WireNumber; 2],
    },
    Angle {
        point1: [WireNumber; 2],
        point2: [WireNumber; 2],
    },
    SpreadAngle {
        length: WireNumber,
        spread: WireNumber,
    },
    LineDistance {
        point: [WireNumber; 2],
        line: Object<PathInput>,
    },
    #[serde(rename_all = "camelCase")]
    LineAngle {
        line1: Object<PathInput>,
        endpoint1: PathEndpoint,
        line2: Object<PathInput>,
        endpoint2: PathEndpoint,
    },
    PathDistance {
        #[serde(default, deserialize_with = "read_certificate")]
        certificate: Option<Object<OrdinaryToken>>,
        path: Object<WirePath>,
        point1: [WireNumber; 2],
        point2: [WireNumber; 2],
    },
    TangentAngle {
        #[serde(default, deserialize_with = "read_certificate")]
        certificate: Option<Object<OrdinaryToken>>,
        path: Object<WirePath>,
        point: [WireNumber; 2],
    },
    #[serde(rename_all = "camelCase")]
    OffsetLine {
        #[serde(default)]
        exact: bool,
        sources: Vec<Object<PathInput>>,
        distance: WireNumber,
        side: TangentSide,
        closed: bool,
        suppress_trim_warnings: bool,
        retention: Option<NativeRetention>,
    },
    Join {
        #[serde(default)]
        exact: bool,
        certificate: Option<JoinCertificate>,
        paths: Vec<Object<PathInput>>,
        closed: bool,
        retention: Option<NativeRetention>,
    },
    Reverse {
        #[serde(default)]
        exact: bool,
        path: Object<WirePath>,
        direction: Option<ArcDirection>,
    },
    #[serde(rename_all = "camelCase")]
    Arc {
        center: [WireNumber; 2],
        radius: WireNumber,
        start_angle: WireNumber,
        end_angle: WireNumber,
        direction: ArcDirection,
    },
    #[serde(rename_all = "camelCase")]
    Through {
        point1: [WireNumber; 2],
        point2: [WireNumber; 2],
        point3: [WireNumber; 2],
        start_angle: WireNumber,
        end_angle: WireNumber,
    },
    #[serde(rename_all = "camelCase")]
    Bezier {
        start: [WireNumber; 2],
        start_angle: WireNumber,
        start_length: WireNumber,
        intermediates: Vec<Object<Knot>>,
        end: [WireNumber; 2],
        end_angle: WireNumber,
        end_length: WireNumber,
    },
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct WireNativeMeasurement {
    contributions: Vec<WireNumber>,
    reverse_sum: bool,
}
impl WireNativeMeasurement {
    fn native(self) -> native_path_reference::NativePathMeasurement {
        native_path_reference::NativePathMeasurement {
            contributions: self
                .contributions
                .into_iter()
                .map(|value| value.0)
                .collect(),
            reverse_sum: self.reverse_sum,
            proof: None,
        }
    }
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct WirePosition {
    x: WireNumber,
    y: WireNumber,
}
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct WireLineSegment {
    start: Object<WirePosition>,
    end: Object<WirePosition>,
    length: WireNumber,
}
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct WireCubic {
    start: Object<WirePosition>,
    control1: Object<WirePosition>,
    control2: Object<WirePosition>,
    end: Object<WirePosition>,
}
#[derive(Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
enum WireJoinedPrimitive {
    Line {
        start: Object<WirePosition>,
        end: Object<WirePosition>,
        length: WireNumber,
    },
    Bezier {
        start: Object<WirePosition>,
        control1: Object<WirePosition>,
        control2: Object<WirePosition>,
        end: Object<WirePosition>,
        length: WireNumber,
    },
    #[serde(rename_all = "camelCase")]
    Arc {
        center: Object<WirePosition>,
        start: Object<WirePosition>,
        end: Object<WirePosition>,
        radius: WireNumber,
        start_angle_deg: WireNumber,
        sweep_angle_deg: WireNumber,
        length: WireNumber,
    },
}
#[derive(Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
enum WirePath {
    NativeRef {
        instance: String,
        slot: String,
        generation: String,
    },
    #[serde(rename_all = "camelCase")]
    Line {
        start: Object<WirePosition>,
        end: Object<WirePosition>,
        length: WireNumber,
        start_angle_deg: Option<WireNumber>,
        end_angle_deg: Option<WireNumber>,
        start_tangent_angle_deg: Option<WireNumber>,
        end_tangent_angle_deg: Option<WireNumber>,
    },
    #[serde(rename_all = "camelCase")]
    ArcLine {
        center: Object<WirePosition>,
        start: Object<WirePosition>,
        end: Object<WirePosition>,
        radius: WireNumber,
        length: WireNumber,
        start_angle_deg: WireNumber,
        end_angle_deg: WireNumber,
        start_tangent_angle_deg: WireNumber,
        end_tangent_angle_deg: WireNumber,
        sweep_angle_deg: WireNumber,
    },
    BezierCurve {
        segments: Vec<Object<WireCubic>>,
        length: WireNumber,
    },
    #[serde(rename_all = "camelCase")]
    JoinedPath {
        segments: Vec<Object<WireJoinedPrimitive>>,
        closed: bool,
        start: Object<WirePosition>,
        end: Object<WirePosition>,
        length: WireNumber,
        start_tangent_angle_deg: Option<WireNumber>,
        end_tangent_angle_deg: Option<WireNumber>,
    },
    #[serde(rename_all = "camelCase")]
    OffsetLine {
        segments: Vec<Object<WireJoinedPrimitive>>,
        closed: bool,
        start: Object<WirePosition>,
        end: Object<WirePosition>,
        length: WireNumber,
        start_tangent_angle_deg: Option<WireNumber>,
        end_tangent_angle_deg: Option<WireNumber>,
    },
    #[serde(rename_all = "camelCase")]
    Polyline {
        segments: Vec<Object<WireLineSegment>>,
        closed: bool,
        start: Object<WirePosition>,
        end: Object<WirePosition>,
        length: WireNumber,
        start_tangent_angle_deg: Option<WireNumber>,
        end_tangent_angle_deg: Option<WireNumber>,
    },
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct WireStation {
    segment_index: WireNumber,
    t: WireNumber,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct WireExtractionStations {
    left: Object<WireStation>,
    right: Object<WireStation>,
}
impl WireExtractionStations {
    fn receipt(self) -> Result<Value, String> {
        let station = |Object(s): Object<WireStation>| {
            let index = s.segment_index.0;
            if index.fract() != 0.0 || index < 0.0 || index > usize::MAX as f64 {
                return Err("Invalid source segment index".to_owned());
            }
            Ok(json!({"segmentIndex":index as usize,"t":s.t}))
        };
        Ok(json!({"left":station(self.left)?,"right":station(self.right)?}))
    }
}

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
enum WireExtractBoundary {
    Start {},
    End {},
    Point { value: [WireNumber; 2] },
}
impl WireExtractBoundary {
    fn native(self) -> Result<ExtractBoundary, String> {
        Ok(match self {
            Self::Start {} => ExtractBoundary::Start,
            Self::End {} => ExtractBoundary::End,
            Self::Point { value } => ExtractBoundary::Point(measurement_point(value)?),
        })
    }
}
#[derive(Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum PathEndpoint {
    Start,
    End,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
enum JoinCertificate {
    Ordinary,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
enum NativeRetention {
    Required,
    IfCapacity,
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
enum TangentOffsetMode {
    Angle {
        angle: WireNumber,
        #[serde(default, rename = "includeTangent")]
        include_tangent: bool,
    },
    CurveSide {
        side: CurveSide,
    },
}
#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum CurveSide {
    Convex,
    Concave,
}
#[derive(Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum TangentKind {
    External,
    Internal,
}
#[derive(Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum TangentSide {
    Left,
    Right,
}
#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
enum WirePlacement {
    Distance { value: WireNumber },
    Ratio { value: WireNumber },
}

#[derive(Deserialize, Serialize)]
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

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Knot {
    point: [WireNumber; 2],
    angle: WireNumber,
    incoming: WireNumber,
    outgoing: WireNumber,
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

fn arc_result(
    arc: StructuralArcLine,
    direction: &str,
    verify_construction: bool,
) -> Result<Value, String> {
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
    if verify_construction && arc.radius > super::math::CIRCLE_EPSILON {
        if start_radius.is_none() || end_radius.is_none() {
            return Err("Arc endpoints cannot be represented at this coordinate precision".into());
        }
        if !arc_endpoint_matches(
            arc.center,
            arc.radius,
            arc.start,
            arc.end,
            presentation_start,
            arc.sweep_angle_deg,
            direction,
        ) {
            return Err("Arc endpoints and signed sweep are numerically inconsistent".into());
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

fn value_position(value: &Value) -> Result<StructuralPoint, String> {
    let x = native_number(value, "x")?;
    let y = native_number(value, "y")?;
    point([x, y])
}
fn native_number(value: &Value, key: &str) -> Result<f64, String> {
    value
        .get(key)
        .and_then(Value::as_f64)
        .filter(|n| n.is_finite())
        .ok_or_else(|| format!("Missing finite path field: {key}"))
}
fn native_point(value: &Value, key: &str) -> Result<StructuralPoint, String> {
    value_position(
        value
            .get(key)
            .ok_or_else(|| format!("Missing path point: {key}"))?,
    )
}
fn equal_points(a: StructuralPoint, b: StructuralPoint) -> bool {
    a.x == b.x && a.y == b.y
}
fn arc_endpoint_matches(
    center: StructuralPoint,
    radius: f64,
    start: StructuralPoint,
    end: StructuralPoint,
    angle: f64,
    sweep: f64,
    direction: &str,
) -> bool {
    let reconstructed = direct_arc_geometry_kernel(center, radius, angle, angle + sweep, direction);
    let tolerance = super::math::CIRCLE_EPSILON.max(radius * f64::EPSILON * 16.0);
    [(start, reconstructed.start), (end, reconstructed.end)]
        .iter()
        .all(|(actual, expected)| (actual.x - expected.x).hypot(actual.y - expected.y) <= tolerance)
}

// Check the already-computed endpoints using the same bounded native
// reconstruction proof as construction, not the historical authored angles.
// Either traversal orientation may be the original admitted geometry.
fn valid_reverse_arc(
    path: &Value,
    center: StructuralPoint,
    start: StructuralPoint,
    end: StructuralPoint,
    radius: f64,
    sweep: f64,
) -> bool {
    let epsilon = super::math::CIRCLE_EPSILON;
    let tolerance = epsilon.max(radius * f64::EPSILON * 16.0);
    if radius <= epsilon {
        return [start, end]
            .iter()
            .all(|p| (p.x - center.x).hypot(p.y - center.y) <= radius + tolerance);
    }
    let (_, _, start_radius, end_radius) = arc_public_angles(path);
    let matches = |a: StructuralPoint, b: StructuralPoint, angle: Option<f64>, sweep: f64| {
        let Some(angle) = angle else {
            return false;
        };
        let direction = if sweep < 0.0 {
            "clockwise"
        } else {
            "counterclockwise"
        };
        arc_endpoint_matches(center, radius, a, b, angle, sweep, direction)
    };
    matches(start, end, start_radius, sweep) || matches(end, start, end_radius, -sweep)
}

// Native arc/Bezier offset joints may retain an exact sampled-chord
// intersection as their shared endpoint. Do not project that result onto
// the circle. Validate the small *inward* radial deviation against the
// actual chord sampling bound and adjacent actual cubic endpoint, then
// check angular consistency on the ideal circle only as a proof.
fn valid_offset_arc(
    segments: &[Value],
    index: usize,
    closed: bool,
    center: StructuralPoint,
    radius: f64,
    angle: f64,
    sweep: f64,
) -> bool {
    let path = &segments[index];
    let Ok(start) = native_point(path, "start") else {
        return false;
    };
    let Ok(end) = native_point(path, "end") else {
        return false;
    };
    if valid_reverse_arc(path, center, start, end, radius, sweep) {
        return true;
    }
    let tolerance = super::math::CIRCLE_EPSILON.max(radius * f64::EPSILON * 16.0);
    let allowed = arc_join_max_inward_error(radius) + tolerance;
    let previous = index
        .checked_sub(1)
        .or_else(|| closed.then_some(segments.len() - 1));
    let next = (index + 1 < segments.len())
        .then_some(index + 1)
        .or_else(|| closed.then_some(0));
    let check = |endpoint: StructuralPoint, adjacent: Option<usize>, key: &str| {
        let dx = endpoint.x - center.x;
        let dy = endpoint.y - center.y;
        let distance = dx.hypot(dy);
        let deviation = radius - distance;
        if !distance.is_finite() || distance <= 0.0 {
            return None;
        }
        if deviation.abs() > tolerance {
            let adjacent = segments.get(adjacent?)?;
            if deviation < 0.0
                || deviation > allowed
                || adjacent["kind"] != "bezier"
                || !equal_points(endpoint, native_point(adjacent, key).ok()?)
            {
                return None;
            }
        }
        // Normalized vector is proof-only, never returned or substituted.
        point([
            center.x + dx / distance * radius,
            center.y + dy / distance * radius,
        ])
        .ok()
    };
    let Some(a) = check(start, previous, "end") else {
        return false;
    };
    let Some(b) = check(end, next, "start") else {
        return false;
    };
    arc_endpoint_matches(
        center,
        radius,
        a,
        b,
        angle,
        sweep,
        if sweep < 0.0 {
            "clockwise"
        } else {
            "counterclockwise"
        },
    )
}

fn native_cubic_length(path: &Value) -> Option<f64> {
    let segments = path.get("segments")?.as_array()?;
    let mut length = 0.0;
    for segment in segments {
        length += approximate_segment_length(segment, BEZIER_LENGTH_STEPS)?;
    }
    length.is_finite().then_some(length)
}
fn near_points(a: StructuralPoint, b: StructuralPoint) -> bool {
    (a.x - b.x).hypot(a.y - b.y) <= super::offset_types::EPSILON
}
fn joined_segment_total(path: &Value, reverse: bool) -> Option<f64> {
    let segments = path.get("segments")?.as_array()?;
    let mut total = 0.0;
    if reverse {
        for s in segments.iter().rev() {
            total += s.get("length")?.as_f64()?;
        }
    } else {
        for s in segments {
            total += s.get("length")?.as_f64()?;
        }
    }
    total.is_finite().then_some(total)
}
fn validate_joined(path: &Value) -> Result<(), String> {
    validate_segmented_path(path, false)
}
fn validate_offset(path: &Value) -> Result<(), String> {
    validate_segmented_path(path, true)
}
fn validate_segmented_path(path: &Value, offset: bool) -> Result<(), String> {
    let bad = || {
        if offset {
            "Invalid canonical offset path geometry"
        } else {
            "Invalid canonical joined path geometry"
        }
        .to_owned()
    };
    let segments = path
        .get("segments")
        .and_then(Value::as_array)
        .ok_or_else(bad)?;
    if segments.is_empty() {
        return Err(bad());
    }
    let first = native_point(path, "start")?;
    let end = native_point(path, "end")?;
    let closed = path
        .get("closed")
        .and_then(Value::as_bool)
        .ok_or_else(bad)?;
    let mut previous = first;
    for (index, segment) in segments.iter().enumerate() {
        let a = native_point(segment, "start")?;
        let b = native_point(segment, "end")?;
        let length = native_number(segment, "length")?;
        if !offset && !near_points(previous, a) || length < 0.0 {
            return Err(bad());
        }
        let expected = match segment.get("kind").and_then(Value::as_str) {
            Some("line") => segment_geometry_kernel(a, b).length,
            Some("bezier") => {
                let c1 = native_point(segment, "control1")?;
                let c2 = native_point(segment, "control2")?;
                if offset {
                    let point = |p: StructuralPoint| OffsetPoint { x: p.x, y: p.y };
                    let measured = offset_bezier_length(&OffsetSegment::Bezier {
                        start: point(a),
                        control1: point(c1),
                        control2: point(c2),
                        end: point(b),
                        length: 0.0,
                    });
                    if measured == length {
                        measured
                    } else {
                        // Reversal is a native permutation, not a refit.
                        // Its stored 16-step primitive length can have
                        // been summed in the opposite binary64 order.
                        offset_bezier_length(&OffsetSegment::Bezier {
                            start: point(b),
                            control1: point(c2),
                            control2: point(c1),
                            end: point(a),
                            length: 0.0,
                        })
                    }
                } else {
                    let current =
                        approximate_segment_length(segment, BEZIER_LENGTH_STEPS).ok_or_else(bad)?;
                    if current == length {
                        current
                    } else {
                        approximate_segment_length(
                            &reverse_bezier_segment_shape(segment).ok_or_else(bad)?,
                            BEZIER_LENGTH_STEPS,
                        )
                        .ok_or_else(bad)?
                    }
                }
            }
            Some("arc") => {
                let center = native_point(segment, "center")?;
                let radius = native_number(segment, "radius")?;
                let sweep = native_number(segment, "sweepAngleDeg")?;
                let angle = native_number(segment, "startAngleDeg")?;
                let (_, _, actual, _) = arc_public_angles(segment);
                if !(0.0..=360.0).contains(&angle) || actual.is_some_and(|actual| actual != angle) {
                    return Err(bad());
                }
                if radius <= 0.0
                    || sweep.abs() > 360.0
                    || if offset {
                        !valid_offset_arc(segments, index, closed, center, radius, angle, sweep)
                    } else {
                        !valid_reverse_arc(segment, center, a, b, radius, sweep)
                    }
                {
                    return Err(bad());
                }
                radius * sweep.to_radians().abs()
            }
            _ => return Err(bad()),
        };
        if length != expected {
            return Err(bad());
        }
        previous = b;
    }
    if !equal_points(first, native_point(&segments[0], "start")?)
        || !equal_points(previous, end)
        || !offset && closed && !near_points(first, end)
    {
        return Err(bad());
    }
    let stored = native_number(path, "length")?;
    if joined_segment_total(path, false) != Some(stored)
        && joined_segment_total(path, true) != Some(stored)
    {
        return Err(bad());
    }
    let (_, _, start_tangent, end_tangent) =
        offset_line_endpoint_measurements_from_values(segments);
    if path.get("startTangentAngleDeg") != Some(&start_tangent)
        || path.get("endTangentAngleDeg") != Some(&end_tangent)
    {
        return Err(bad());
    }
    Ok(())
}
fn canonical_segmented_path(path: &Value) -> Result<Value, String> {
    // Joined SDK primitives use actual bounded radial angles, rather than
    // carrying historical authored/reversed angles into later operations.
    // The legacy materialized lane retains its original metadata.
    let mut canonical =
        identity_free_geometry_value(path).ok_or_else(|| "Invalid joined path".to_owned())?;
    let segments = canonical["segments"]
        .as_array_mut()
        .ok_or_else(|| "Missing joined segments".to_owned())?;
    for s in segments.iter_mut() {
        if s["kind"] == "arc" {
            let (_, _, start, _) = arc_public_angles(s);
            let angle = start.unwrap_or_else(|| {
                super::math::normalize_degrees(s["startAngleDeg"].as_f64().unwrap_or(f64::NAN))
            });
            finite(&[angle])?;
            s["startAngleDeg"] = json!(angle);
        }
    }
    Ok(canonical)
}
fn joined_result(path: &Value, fresh: bool) -> Result<Value, String> {
    let canonical = canonical_segmented_path(path)?;
    if fresh {
        validate_joined(&canonical)?;
    }
    Ok(json!({"path":canonical}))
}
// A live receipt opts in automatically. Retained-only chains can opt in
// explicitly. Neither mode allows stripped segmented paths as evidence.
fn exact_inputs(inputs: &[Object<PathInput>], requested: bool) -> Result<bool, String> {
    let certified = inputs
        .iter()
        .any(|p| matches!(p.0, PathInput::Certified(_)));
    if !requested && !certified {
        return Ok(false);
    }
    if !certified
        && !inputs
            .iter()
            .any(|p| matches!(p.0, PathInput::Path(WirePath::NativeRef { .. })))
    {
        return Err("Exact output requires a native source".into());
    }
    if inputs.iter().any(|p| {
        matches!(
            p.0,
            PathInput::Path(WirePath::OffsetLine { .. } | WirePath::JoinedPath { .. })
        )
    }) {
        return Err("Exact output requires certified or retained segmented inputs".into());
    }
    Ok(true)
}

fn segmented_result(shape: &Value, exact: bool) -> Result<Value, String> {
    if !exact {
        return canonical_segmented_path(shape);
    }
    let path = identity_free_geometry_value(shape).ok_or("Invalid native path")?;
    let wire = WirePath::deserialize(&path).map_err(|e| e.to_string())?;
    if !matches!(
        wire,
        WirePath::OffsetLine { .. } | WirePath::JoinedPath { .. }
    ) {
        return Err("Invalid segmented result".into());
    }
    Ok(path)
}

fn offset_line_result(
    exact: bool,
    sources: Vec<Object<PathInput>>,
    distance: f64,
    side: TangentSide,
    closed: bool,
    suppress_trim_warnings: bool,
) -> Result<Value, String> {
    finite(&[distance])?;
    let sources = sources
        .into_iter()
        .map(|p| p.0.traversal())
        .collect::<Result<Vec<_>, _>>()?;
    if sources.is_empty() {
        return Err("Offset requires at least one source path".into());
    }
    let signed = match side {
        TangentSide::Right => distance,
        TangentSide::Left => -distance,
    };
    let result = build_offset_line_geometry(
        "",
        "offsetLine",
        Vec::new(),
        &sources,
        signed,
        closed,
        suppress_trim_warnings,
    );
    if let Some(error) = result.error {
        return Err(error);
    }
    let geometry = result
        .geometry
        .ok_or_else(|| "Missing offset geometry".to_owned())?;
    let canonical = segmented_result(&geometry, exact)?;
    if !exact {
        validate_offset(&canonical)?;
    }
    Ok(json!({"path":canonical, "warnings":result.warnings}))
}
fn join_result(
    exact: bool,
    certificate: Option<JoinCertificate>,
    paths: Vec<Object<PathInput>>,
    closed: bool,
    retention: Option<NativeRetention>,
) -> Result<Value, String> {
    // A raw joined operand could equally be a stripped offset result.
    if certificate.is_some()
        && (retention.is_some()
            || paths.iter().any(|p| {
                matches!(
                    p.0,
                    PathInput::Certified(_)
                        | PathInput::Path(
                            WirePath::JoinedPath { .. }
                                | WirePath::NativeRef { .. }
                                | WirePath::OffsetLine { .. }
                        )
                )
            }))
    {
        return Err("Ordinary certification requires original non-joined operands".into());
    }
    let origin = if certificate.is_some() {
        Some(native_path_reference::ordinary_join_origin(
            &json!({"paths":paths,"closed":closed}),
        )?)
    } else {
        None
    };
    let mut sources = Vec::with_capacity(paths.len());
    let mut offset_origins = Vec::with_capacity(paths.len());
    let exact = exact_inputs(&paths, exact)?;
    if exact && !matches!(retention, Some(NativeRetention::Required)) {
        return Err("Use ordinaryDerive for certified ordinary joins".into());
    }
    let proof = exact
        .then(|| exact_receipt::join(&paths, closed))
        .transpose()?;
    for Object(input) in paths {
        let path = match input {
            PathInput::Certified(Object(receipt)) => {
                sources.push(receipt.resolve()?);
                offset_origins.push(false);
                continue;
            }
            PathInput::Path(path) => path,
        };
        let joined_origin = offset_joined_origin(&path)?;
        let resolved = resolved_path(path)?;
        let offset_origin = joined_origin || resolved["kind"] == "offsetLine";
        // Preserve the previous immediate non-opt-in rejection, including
        // the diagnostic precedence over any later invalid operand.
        if offset_origin && !matches!(retention, Some(NativeRetention::Required)) {
            return Err("Joining offset paths is not yet supported".into());
        }
        offset_origins.push(offset_origin);
        sources.push(resolved);
    }
    let derived = offset_origins.iter().any(|origin| *origin);
    if !derived && retention.is_some() {
        return Err("Native join retention requires an offset-origin path".into());
    }
    let joined = join_identity_free_paths(&sources, closed, &offset_origins)?;
    if derived {
        let canonical = segmented_result(&joined, exact)?;
        let reference =
            native_path_reference::retain_packet(&[(&canonical, None)], true, proof)?.remove(0);
        return Ok(json!({"path":canonical,"offsetDerived":true,"reference":reference}));
    }
    let mut result = joined_result(&joined, true)?;
    if let Some(origin) = origin {
        native_path_reference::certify(&mut result, origin)?;
    }
    Ok(result)
}
// Trusted SDK carriers are strict at the raw boundary too: reject absent,
// disconnected or non-finite geometry before applying native mutations.
fn validate_path(path: &Value) -> Result<(), String> {
    let bad = || "Invalid canonical path geometry".to_owned();
    if native_number(path, "length")? < 0.0 {
        return Err(bad());
    }
    match path.get("kind").and_then(Value::as_str) {
        Some("joinedPath") => validate_joined(path)?,
        Some("offsetLine") => validate_offset(path)?,
        Some("line") => {
            let start = native_point(path, "start")?;
            let end = native_point(path, "end")?;
            if segment_geometry_kernel(start, end).length != native_number(path, "length")? {
                return Err(bad());
            }
        }
        Some("arcLine") => {
            let center = native_point(path, "center")?;
            let start = native_point(path, "start")?;
            let end = native_point(path, "end")?;
            let radius = native_number(path, "radius")?;
            let sweep = native_number(path, "sweepAngleDeg")?;
            if radius <= 0.0
                || sweep.abs() > 360.0
                || radius * sweep.to_radians().abs() != native_number(path, "length")?
                || !valid_reverse_arc(path, center, start, end, radius, sweep)
            {
                return Err(bad());
            }
            for key in [
                "startAngleDeg",
                "endAngleDeg",
                "startTangentAngleDeg",
                "endTangentAngleDeg",
            ] {
                native_number(path, key)?;
            }
        }
        Some(kind @ ("bezierCurve" | "polyline")) => {
            let segments = path
                .get("segments")
                .and_then(Value::as_array)
                .ok_or_else(bad)?;
            if segments.is_empty() {
                return Err(bad());
            }
            let mut previous = None;
            for segment in segments {
                let start = native_point(segment, "start")?;
                let end = native_point(segment, "end")?;
                if previous.is_some_and(|p| !equal_points(start, p)) {
                    return Err(bad());
                }
                if kind == "bezierCurve" {
                    native_point(segment, "control1")?;
                    native_point(segment, "control2")?;
                } else if native_number(segment, "length")?
                    != segment_geometry_kernel(start, end).length
                {
                    return Err(bad());
                }
                previous = Some(end);
            }
            if kind == "bezierCurve" {
                let stored = native_number(path, "length")?;
                if native_cubic_length(path) != Some(stored)
                    && reverse_identity_free_path(path)
                        .as_ref()
                        .and_then(native_cubic_length)
                        != Some(stored)
                {
                    return Err(bad());
                }
            }
            if kind == "polyline" {
                let length = native_number(path, "length")?;
                let lengths = segments
                    .iter()
                    .map(|s| native_number(s, "length"))
                    .collect::<Result<Vec<_>, _>>()?;
                if lengths.iter().sum::<f64>() != length
                    && lengths.iter().rev().sum::<f64>() != length
                {
                    return Err(bad());
                }
                let start = native_point(path, "start")?;
                let end = native_point(path, "end")?;
                let closed = path
                    .get("closed")
                    .and_then(Value::as_bool)
                    .ok_or_else(bad)?;
                let first = native_point(&segments[0], "start")?;
                let last = previous.ok_or_else(bad)?;
                if !equal_points(start, first)
                    || if closed {
                        !equal_points(start, end)
                            || (last.x - start.x).hypot(last.y - start.y)
                                > super::math::CIRCLE_EPSILON
                    } else {
                        !equal_points(end, last)
                    }
                {
                    return Err(bad());
                }
            }
        }
        _ => return Err(bad()),
    }
    Ok(())
}
// Use the admission-proven actual radial direction for SDK station
// consumers. Authored angles may be huge, or carry historical reversal
// arithmetic; adding the sweep can otherwise disappear in rounding.
// The stored geometry, native endpoint coordinates and sweep stay intact.
fn offset_joined_origin(path: &WirePath) -> Result<bool, String> {
    match path {
        WirePath::NativeRef {
            instance,
            slot,
            generation,
        } => native_path_reference::offset_joined(instance, slot, generation),
        _ => Ok(false),
    }
}
fn resolved_path_record(
    path: WirePath,
) -> Result<(Value, Option<native_path_reference::NativePathMeasurement>), String> {
    match path {
        WirePath::NativeRef {
            instance,
            slot,
            generation,
        } => native_path_reference::read_record(&instance, &slot, &generation),
        raw => resolved_path(raw).map(|geometry| (geometry, None)),
    }
}
fn resolved_path(path: WirePath) -> Result<Value, String> {
    match path {
        WirePath::NativeRef {
            instance,
            slot,
            generation,
        } => native_path_reference::read(&instance, &slot, &generation),
        raw => {
            let canonical = serde_json::to_value(raw).map_err(|e| e.to_string())?;
            validate_path(&canonical)?;
            Ok(canonical)
        }
    }
}
fn traversal_path(path: WirePath) -> Result<Value, String> {
    traversal_geometry(resolved_path(path)?)
}
// Only omission selects raw validation. A present token must be an object.
fn read_certificate<'de, D: Deserializer<'de>>(
    d: D,
) -> Result<Option<Object<OrdinaryToken>>, D::Error> {
    Object::deserialize(d).map(Some)
}
// Only consumers that understand certified inputs accept the envelope.
// In particular it is never a WirePath or a candidate for raw issuance.
#[derive(Deserialize, Serialize)]
#[serde(untagged)]
enum PathInput {
    Path(WirePath),
    Certified(Object<Receipt>),
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Receipt {
    path: Object<WirePath>,
    certificate: Object<OrdinaryToken>,
}

impl PathInput {
    fn traversal(self) -> Result<Value, String> {
        match self {
            Self::Path(path) => traversal_path(path),
            Self::Certified(Object(receipt)) => receipt.resolve(),
        }
    }
}

impl Receipt {
    fn resolve(&self) -> Result<Value, String> {
        certified_path(&self.path.0, &self.certificate.0)
    }
}

// Preserve the numerical owner's stored angles, controls and totals.
// Only Bezier origins carry handle authority, including signed lengths.
fn certified_path(wire: &WirePath, token: &OrdinaryToken) -> Result<Value, String> {
    let mut path = json!(wire);
    match wire {
        WirePath::BezierCurve { .. } => token.bezier(&path, None)?.apply(&mut path),
        WirePath::Line { .. }
        | WirePath::ArcLine { .. }
        | WirePath::JoinedPath { .. }
        | WirePath::Polyline { .. } => token.verify(&path, None)?,
        _ => return Err("Unsupported certified path".into()),
    }
    Ok(path)
}

fn read_path(path: WirePath, certificate: Option<Object<OrdinaryToken>>) -> Result<Value, String> {
    match certificate {
        Some(token) => certified_path(&path, &token.0),
        None => traversal_path(path),
    }
}
fn traversal_geometry(mut canonical: Value) -> Result<Value, String> {
    if canonical["kind"] == "arcLine" {
        let (_, _, start, end) = arc_public_angles(&canonical);
        let start = start.unwrap_or_else(|| {
            super::math::normalize_degrees(canonical["startAngleDeg"].as_f64().unwrap_or(f64::NAN))
        });
        let end = end.unwrap_or_else(|| {
            super::math::normalize_degrees(canonical["endAngleDeg"].as_f64().unwrap_or(f64::NAN))
        });
        finite(&[start, end])?;
        canonical["startAngleDeg"] = json!(start);
        canonical["endAngleDeg"] = json!(end);
    }
    Ok(canonical)
}
fn on_line_result(
    canonical: Value,
    from: PathEndpoint,
    placement: WirePlacement,
) -> Result<Value, String> {
    let distance = match placement {
        WirePlacement::Distance { value } => value.0,
        WirePlacement::Ratio { value } => {
            geometry_length(&canonical).ok_or_else(|| "Missing path length".to_owned())? * value.0
        }
    };
    finite(&[distance])?;
    let from = match from {
        PathEndpoint::Start => "start",
        PathEndpoint::End => "end",
    };
    let (x, y) = point_at_distance_from_endpoint(&canonical, from, distance)
        .ok_or_else(|| "Cannot determine a point on the supplied path".to_owned())?;
    Ok(json!({"point":pair(point([x,y])?)?}))
}
fn intersection_result(
    line1: PathInput,
    line2: PathInput,
    index: f64,
    extensions: bool,
) -> Result<Value, String> {
    if !index.is_finite() || index < 0.0 || index.fract() != 0.0 {
        return Err("Intersection index must be a finite non-negative integer".into());
    }
    let first = line1.traversal()?;
    let second = line2.traversal()?;
    let result = find_line_intersections(&first, &second, extensions)
        .ok_or_else(|| "Invalid intersection path geometry".to_owned())?;
    if let Some(error) = result.error {
        return Err(error);
    }
    let candidate = result.intersections.get(index as usize).ok_or_else(|| {
        if result.intersections.is_empty() {
            "No intersection between the supplied paths".to_owned()
        } else {
            format!(
                "Intersection index {index} is unavailable; {} candidates",
                result.intersections.len()
            )
        }
    })?;
    Ok(json!({"point":pair(point([candidate.x,candidate.y])?)?}))
}

fn segment_result(segment: StructuralSegment) -> Result<Value, String> {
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

fn split_path_result(shape: &Value) -> Result<Value, String> {
    path_presentation(shape, false)
}

// A live exact receipt has already proved the native path. Present stored
// measurements and existing native public directions without raw re-admission.
fn path_presentation(shape: &Value, certified: bool) -> Result<Value, String> {
    let canonical = identity_free_geometry_value(shape)
        .ok_or_else(|| "Invalid native split shape".to_owned())?;
    let kind = canonical["kind"]
        .as_str()
        .ok_or_else(|| "Missing split result kind".to_owned())?;
    let length = native_number(&canonical, "length")?;
    if length < 0.0 || (!certified && length == 0.0) {
        return Err("Zero-length split result".into());
    }
    match kind {
        "line" if certified => Ok(json!({
            "start":pair(native_point(&canonical,"start")?)?,
            "end":pair(native_point(&canonical,"end")?)?,
            "length":length,
            "startAngle":canonical["startAngleDeg"],
            "endAngle":canonical["endAngleDeg"],
            "startTangentAngle":canonical["startTangentAngleDeg"],
            "endTangentAngle":canonical["endTangentAngleDeg"]
        })),
        "line" => segment_result(segment_geometry_kernel(
            native_point(&canonical, "start")?,
            native_point(&canonical, "end")?,
        )),
        "arcLine" => {
            if !certified {
                validate_path(&canonical)?;
            }
            let sweep = native_number(&canonical, "sweepAngleDeg")?;
            if !certified && sweep == 0.0 {
                return Err("Zero-sweep split arc".into());
            }
            arc_result(
                StructuralArcLine {
                    center: native_point(&canonical, "center")?,
                    start: native_point(&canonical, "start")?,
                    end: native_point(&canonical, "end")?,
                    radius: native_number(&canonical, "radius")?,
                    start_angle_deg: native_number(&canonical, "startAngleDeg")?,
                    end_angle_deg: native_number(&canonical, "endAngleDeg")?,
                    start_tangent_angle_deg: native_number(&canonical, "startTangentAngleDeg")?,
                    end_tangent_angle_deg: native_number(&canonical, "endTangentAngleDeg")?,
                    sweep_angle_deg: sweep,
                    length,
                },
                if sweep.is_sign_negative() {
                    "clockwise"
                } else {
                    "counterclockwise"
                },
                false,
            )
        }
        "bezierCurve" => {
            if !certified {
                validate_path(&canonical)?;
            }
            let segments = canonical["segments"]
                .as_array()
                .ok_or_else(|| "Missing split cubic segments".to_owned())?;
            let joins = segments
                .iter()
                .skip(1)
                .map(|s| pair(native_point(s, "start")?))
                .collect::<Result<Vec<_>, _>>()?;
            let (public_start, public_end) = bezier_public_angles(segments);
            for angle in [public_start, public_end].into_iter().flatten() {
                finite(&[angle])?
            }
            let start = pair(native_point(&segments[0], "start")?)?;
            let end = pair(native_point(
                segments
                    .last()
                    .ok_or_else(|| "Missing split cubic".to_owned())?,
                "end",
            )?)?;
            Ok(
                json!({"start":start,"end":end,"joins":joins,"segments":segments,"length":length,
                "startAngle":public_start,"endAngle":public_end,"startTangentAngle":public_start,"endTangentAngle":public_end,"publicStartAngle":public_start,"publicEndAngle":public_end}),
            )
        }
        "polyline" => {
            // A verified ordinary receipt preserves the native producer's
            // topology, including a scaled implicit closed seam. Raw paths
            // still require the original constructor-domain validation.
            if !certified {
                validate_path(&canonical)?;
            }
            Ok(json!({"path":canonical}))
        }
        "joinedPath" if certified => Ok(json!({"path":canonical})),
        "joinedPath" => joined_result(&canonical, true),
        _ => Err("Unsupported split result kind".into()),
    }
}
fn actual_offset_split_path(
    shape: &Value,
    kind: &str,
    exact: bool,
    contributions: Vec<f64>,
) -> Result<(Value, native_path_reference::NativePathMeasurement), String> {
    let path = segmented_result(shape, exact)?;
    if path["kind"] != kind || path["closed"] != false || native_number(&path, "length")? <= 0.0 {
        return Err("Invalid native offset split result".into());
    }
    let segments = path["segments"]
        .as_array()
        .ok_or_else(|| "Missing split offset primitives".to_owned())?;
    if segments.is_empty() {
        return Err("Empty native offset split result".into());
    }
    if !equal_points(
        native_point(&path, "start")?,
        native_point(&segments[0], "start")?,
    ) || !equal_points(
        native_point(&path, "end")?,
        native_point(segments.last().unwrap(), "end")?,
    ) {
        return Err("Invalid native offset split endpoints".into());
    }
    Ok((
        path,
        native_path_reference::NativePathMeasurement {
            contributions,
            reverse_sum: false,
            proof: None,
        },
    ))
}
fn endpoint_proof(
    source: &WirePath,
    endpoint: &str,
    target: Point,
) -> native_path_reference::NativePathProof {
    native_path_reference::NativePathProof::Endpoint(
        json!({"source":source,"endpoint":endpoint,"target":[target.x,target.y]}),
    )
}
fn line_path(g: Value) -> Value {
    let position = |key: &str| json!({"x":g[key][0],"y":g[key][1]});
    json!({"kind":"line","start":position("start"),"end":position("end"),"length":g["length"],
    "startAngleDeg":g["startAngle"],"endAngleDeg":g["endAngle"],
    "startTangentAngleDeg":g["startTangentAngle"],"endTangentAngleDeg":g["endTangentAngle"]})
}

fn simple_endpoint_path(path: &Value, end: &str, target: StructuralPoint) -> Result<Value, String> {
    if path["kind"] == "polyline" {
        return super::endpoint_move::move_polyline_endpoint(path, end, target);
    }
    let mut result = simple_endpoint_result(path, end, target)?;
    Ok(if path["kind"] == "line" {
        line_path(result)
    } else {
        result["path"].take()
    })
}

fn simple_endpoint_result(
    source: &Value,
    endpoint: &str,
    target: StructuralPoint,
) -> Result<Value, String> {
    use super::endpoint_move::SimpleEndpointShape;
    match super::endpoint_move::move_simple_endpoint(source, endpoint, target)? {
        SimpleEndpointShape::Line(line) => segment_result(line),
        SimpleEndpointShape::Arc(arc) => arc_result(
            arc,
            if arc.sweep_angle_deg < 0.0 {
                "clockwise"
            } else {
                "counterclockwise"
            },
            false,
        ),
    }
}

fn moved_receipt(source: &Value, endpoint: &str, target: Point) -> Result<Value, String> {
    let moved = super::endpoint_move::move_retained_endpoint(source, endpoint, target)?;
    // Preserve unwrapped primitive angles and the stored sum, including after split.
    let path = identity_free_geometry_value(&moved).ok_or("Invalid moved path")?;
    if native_number(&path, "length")? <= 0. {
        return Err("Zero-length moved path".into());
    }
    Ok(path)
}
fn ordinary_receipt(path: WirePath) -> Result<Value, String> {
    if !matches!(path, WirePath::JoinedPath { .. }) {
        return Err("Expected ordinary joined receipt".into());
    }
    serde_json::to_value(path).map_err(|e| e.to_string())
}
fn retained_endpoint_result(
    source: WirePath,
    endpoint: &str,
    target: Point,
) -> Result<Value, String> {
    let WirePath::NativeRef {
        instance,
        slot,
        generation,
    } = source
    else {
        return Err("Retained endpoint source required".into());
    };
    let source_ref = WirePath::NativeRef {
        instance: instance.clone(),
        slot: slot.clone(),
        generation: generation.clone(),
    };
    let proof = endpoint_proof(&source_ref, endpoint, target);
    let joined = native_path_reference::offset_joined(&instance, &slot, &generation)?;
    let source = native_path_reference::read(&instance, &slot, &generation)?;
    let kind = if joined { "joinedPath" } else { "offsetLine" };
    if source["kind"] != kind {
        return Err("Invalid retained endpoint source".into());
    }
    let path = moved_receipt(&source, endpoint, target)?;
    let measurement = moved_measurement(&path, proof)?;
    let references = native_path_reference::retain_derived([(&path, &measurement)], joined)?;
    Ok(moved_output(&path, &measurement, &references[0], joined))
}
fn moved_measurement(
    path: &Value,
    proof: native_path_reference::NativePathProof,
) -> Result<native_path_reference::NativePathMeasurement, String> {
    forward_measurement(path, Some(proof))
}
fn forward_measurement(
    path: &Value,
    proof: Option<native_path_reference::NativePathProof>,
) -> Result<native_path_reference::NativePathMeasurement, String> {
    let measurement = native_path_reference::NativePathMeasurement {
        contributions: path["segments"]
            .as_array()
            .ok_or("Missing moved primitives")?
            .iter()
            .map(|s| native_number(s, "length"))
            .collect::<Result<_, _>>()?,
        reverse_sum: false,
        proof,
    };
    Ok(measurement)
}
fn moved_output(
    path: &Value,
    measurement: &native_path_reference::NativePathMeasurement,
    reference: &Value,
    joined: bool,
) -> Value {
    let mut result = json!({"path":path,"measurement":measurement,"reference":reference});
    if joined {
        result["offsetDerived"] = json!(true)
    } else {
        result["warnings"] = json!([])
    }
    result
}

fn split_result(
    exact: bool,
    source: WirePath,
    at: [WireNumber; 2],
    retention: Option<NativeRetention>,
) -> Result<Value, String> {
    if exact && !matches!(source, WirePath::NativeRef { .. }) {
        return Err("Exact split requires a native reference".into());
    }
    let token = exact.then(|| json!(source));
    let offset_joined = offset_joined_origin(&source)?;
    let source = traversal_path(source)?;
    let origin = if offset_joined {
        SplitOrigin::OffsetJoined
    } else if source["kind"] == "offsetLine" {
        SplitOrigin::OffsetLine
    } else {
        SplitOrigin::Ordinary
    };
    let derived = origin != SplitOrigin::Ordinary;
    if derived && !matches!(retention, Some(NativeRetention::Required)) {
        return Err("Split failed: invalid-source".into());
    }
    if !derived && retention.is_some() {
        return Err("Native split retention requires an offset path".into());
    }
    let mut station = None;
    let mut contributions = [Vec::new(), Vec::new()];
    let (near, far) = split_identity_free_measured(
        &source,
        origin,
        measurement_point(at)?,
        &mut contributions,
        &mut station,
    )
    .map_err(|e| format!("Split failed: {e}"))?;
    if derived {
        let kind = if offset_joined {
            "joinedPath"
        } else {
            "offsetLine"
        };
        let [left, right] = contributions;
        let (near, nm) = actual_offset_split_path(&near, kind, exact, left)?;
        let (far, fm) = actual_offset_split_path(&far, kind, exact, right)?;
        let (index, t) = station.ok_or("Missing split station")?;
        let proof = token
            .as_ref()
            .map(|source| exact_receipt::split(source, at, index as f64, t))
            .transpose()?;
        let references = native_path_reference::retain_packet(
            &[(&near, Some(&nm)), (&far, Some(&fm))],
            offset_joined,
            proof,
        )?;
        let mut result = json!({
            "near":moved_output(&near,&nm,&references[0],offset_joined),
            "far":moved_output(&far,&fm,&references[1],offset_joined)
        });
        if exact {
            result["station"] = json!({"segmentIndex":index,"t":t});
        }
        return Ok(result);
    }
    Ok(json!({"near":split_path_result(&near)?,"far":split_path_result(&far)?}))
}

fn extraction_error(e: super::extract_path_interval::ExtractError) -> String {
    format!(
        "Extract interval failed: {}{}",
        e.code,
        e.boundary
            .map(|boundary| format!(" ({boundary})"))
            .unwrap_or_default()
    )
}

fn extraction_stations(result: &super::extract_path_interval::ExtractInterval) -> Value {
    json!({
        "left":{"segmentIndex":result.left.0,"t":result.left.1},
        "right":{"segmentIndex":result.right.0,"t":result.right.1}
    })
}

fn extract_result(
    source: WirePath,
    left: WireExtractBoundary,
    right: WireExtractBoundary,
    retention: Option<NativeRetention>,
) -> Result<Value, String> {
    let offset_joined = offset_joined_origin(&source)?;
    let token = matches!(&source, WirePath::NativeRef { .. }).then(|| json!(source));
    let source = traversal_path(source)?;
    let derived = offset_joined || source["kind"] == "offsetLine";
    let (left, right) = (left.native()?, right.native()?);
    let (result, measured) = if derived {
        if token.is_none() || !matches!(retention, Some(NativeRetention::Required)) {
            return Err("Extract interval failed: invalid-source".into());
        }
        extract_retained_interval(&source, &left, &right)
            .map(|(result, lengths, reverse_sum)| (result, Some((lengths, reverse_sum))))
    } else {
        if retention.is_some() {
            return Err("Native extract retention requires an offset path".into());
        }
        extract_identity_free_interval(&source, &left, &right).map(|result| (result, None))
    }
    .map_err(extraction_error)?;
    let stations = extraction_stations(&result);
    if let Some((contributions, reverse_sum)) = measured {
        // Only the native interval assembler decides which sampled endpoints
        // survive. Strip identities without projecting or re-angling an arc.
        let path =
            identity_free_geometry_value(&result.geometry).ok_or("Invalid native extract")?;
        let measurement = native_path_reference::NativePathMeasurement {
            contributions,
            reverse_sum,
            proof: Some(native_path_reference::NativePathProof::Extraction(
                json!({"source":token,"stations":stations}),
            )),
        };
        let references = native_path_reference::retain_derived([(&path, &measurement)], true)?;
        return Ok(
            json!({"path":path,"offsetDerived":true,"measurement":measurement,"reference":references[0],"extractionStations":stations}),
        );
    }
    let mut joined = joined_result(&result.geometry, true)?;
    joined["extractionStations"] = stations;
    Ok(joined)
}
fn bezier_feature_result(
    source: PathInput,
    index: f64,
    direction: Option<f64>,
) -> Result<Value, String> {
    let source = source.traversal()?;
    if source["kind"] != "bezierCurve" {
        return Err("Bezier feature point requires a computed Bezier curve".into());
    }
    let segments = source["segments"]
        .as_array()
        .ok_or_else(|| "Missing Bezier segments".to_owned())?;
    if index.fract() != 0.0 || index < 0.0 || index >= segments.len() as f64 {
        return Err(
            "Bezier segmentIndex must be a non-negative integer within the source segment range"
                .into(),
        );
    }
    let segment = &segments[index as usize];
    let result = if let Some(direction) = direction {
        let angle = degrees_to_radians(normalize_degrees_360(direction));
        checked_bezier_extreme_point_at(
            segment,
            Point {
                x: angle.cos(),
                y: angle.sin(),
            },
        )
    } else {
        checked_bezier_bulge_point_at(segment)
    }
    .ok_or_else(|| "Cannot determine Bezier feature point".to_owned())?;
    Ok(json!({"point":pair(point([result.x,result.y])?)?}))
}
fn tangent_offset_result(
    line: PathInput,
    base: [WireNumber; 2],
    distance: f64,
    mode: TangentOffsetMode,
) -> Result<Value, String> {
    let line = line.traversal()?;
    let base = measurement_point(base)?;
    let (result, tangent) = match mode {
        TangentOffsetMode::Angle {
            angle,
            include_tangent,
        } => {
            let (point, tangent) = angle_offset(&line, base, angle.0, distance)?;
            (point, include_tangent.then_some(tangent))
        }
        TangentOffsetMode::CurveSide { side } => {
            let side = match side {
                CurveSide::Convex => "convex",
                CurveSide::Concave => "concave",
            };
            (
                tangent_offset_point_geometry_kernel(&line, base, Some(side), None, distance)?,
                None,
            )
        }
    };
    let mut reply = json!({"point":pair(point([result.x,result.y])?)?});
    if let Some(angle) = tangent {
        finite(&[angle])?;
        reply["tangentAngleDeg"] = json!(angle);
    }
    Ok(reply)
}
fn common_tangent_result(
    first: PathInput,
    second: PathInput,
    kind: TangentKind,
    side: TangentSide,
) -> Result<Value, String> {
    let first = first.traversal()?;
    let second = second.traversal()?;
    if first["kind"] != "arcLine" || second["kind"] != "arcLine" {
        return Err("Common tangent requires two arc paths".into());
    }
    let kind = match kind {
        TangentKind::External => "external",
        TangentKind::Internal => "internal",
    };
    let side = match side {
        TangentSide::Left => "left",
        TangentSide::Right => "right",
    };
    segment_result(
        common_tangent_geometry_kernel(
            native_point(&first, "center")?,
            native_number(&first, "radius")?,
            native_point(&second, "center")?,
            native_number(&second, "radius")?,
            kind,
            side,
        )
        .map_err(|errors| errors.join("\n"))?,
    )
}

fn measurement_point(input: [WireNumber; 2]) -> Result<Point, String> {
    let p = wire_point(input)?;
    Ok(Point { x: p.x, y: p.y })
}

fn scalar_result(value: f64) -> Result<Value, String> {
    finite(&[value])?;
    Ok(json!({"value": value}))
}

fn reverse_result(
    exact: bool,
    path: WirePath,
    direction: Option<ArcDirection>,
) -> Result<Value, String> {
    if exact && !matches!(path, WirePath::NativeRef { .. }) {
        return Err("Exact reverse requires a native reference".into());
    }
    let proof = exact.then(|| exact_receipt::reverse(&path)).transpose()?;
    let offset_joined = offset_joined_origin(&path)?;
    let (canonical, measurement) = resolved_path_record(path)?;
    let kind = canonical
        .get("kind")
        .and_then(Value::as_str)
        .ok_or_else(|| "Missing path kind".to_owned())?;
    if (kind == "arcLine") != direction.is_some() {
        return Err("Arc direction is required only for an arc".into());
    }
    let next = reverse_identity_free_path(&canonical)
        .ok_or_else(|| "Cannot reverse canonical path".to_owned())?;
    match kind {
        "joinedPath" if !offset_joined => joined_result(&next, false),
        "joinedPath" | "offsetLine" => {
            let canonical = segmented_result(&next, exact)?;
            let reversed = measurement.map(|m| m.reversed());
            if !offset_joined && !exact && reversed.is_none() {
                validate_offset(&canonical)?;
                return Ok(json!({"path":canonical,"warnings":[]}));
            }
            let references = native_path_reference::retain_packet(
                &[(&canonical, reversed.as_ref())],
                offset_joined,
                proof,
            )?;
            if let Some(reversed) = reversed {
                Ok(moved_output(
                    &canonical,
                    &reversed,
                    &references[0],
                    offset_joined,
                ))
            } else if offset_joined {
                Ok(json!({"path":canonical,"offsetDerived":true,"reference":references[0]}))
            } else {
                Ok(json!({"path":canonical,"warnings":[],"reference":references[0]}))
            }
        }
        "line" => {
            let start = computed_reference_value(&next, "startAngleDeg");
            let end = computed_reference_value(&next, "endAngleDeg");
            Ok(
                json!({"start":pair(native_point(&next,"start")?)?,"end":pair(native_point(&next,"end")?)?,"length":next["length"],"startAngle":start,"endAngle":end,"startTangentAngle":start,"endTangentAngle":end}),
            )
        }
        "arcLine" => {
            let direction = direction.unwrap().as_str();
            let old_sweep = native_number(&canonical, "sweepAngleDeg")?;
            if old_sweep > 0.0 && direction != "counterclockwise"
                || old_sweep < 0.0 && direction != "clockwise"
            {
                return Err("Inconsistent arc direction".into());
            }
            let direction = if direction == "clockwise" {
                "counterclockwise"
            } else {
                "clockwise"
            };
            arc_result(
                StructuralArcLine {
                    center: native_point(&next, "center")?,
                    start: native_point(&next, "start")?,
                    end: native_point(&next, "end")?,
                    radius: native_number(&next, "radius")?,
                    start_angle_deg: native_number(&next, "startAngleDeg")?,
                    end_angle_deg: native_number(&next, "endAngleDeg")?,
                    start_tangent_angle_deg: native_number(&next, "startTangentAngleDeg")?,
                    end_tangent_angle_deg: native_number(&next, "endTangentAngleDeg")?,
                    sweep_angle_deg: native_number(&next, "sweepAngleDeg")?,
                    length: native_number(&next, "length")?,
                },
                direction,
                false,
            )
        }
        "bezierCurve" => {
            let segments = next["segments"]
                .as_array()
                .ok_or_else(|| "Missing reversed segments".to_owned())?;
            let joins = segments
                .iter()
                .skip(1)
                .map(|s| pair(native_point(s, "start")?))
                .collect::<Result<Vec<_>, _>>()?;
            let (public_start, public_end) = bezier_public_angles(segments);
            let start = pair(native_point(
                segments
                    .first()
                    .ok_or_else(|| "Missing first cubic".to_owned())?,
                "start",
            )?)?;
            let end = pair(native_point(
                segments
                    .last()
                    .ok_or_else(|| "Missing last cubic".to_owned())?,
                "end",
            )?)?;
            Ok(
                json!({"start":start,"end":end,"joins":joins,"segments":segments,"length":next["length"],
                "startAngle":next["startTangentAngleDeg"],"endAngle":next["endTangentAngleDeg"],"startTangentAngle":next["startTangentAngleDeg"],"endTangentAngle":next["endTangentAngleDeg"],"publicStartAngle":public_start,"publicEndAngle":public_end}),
            )
        }
        "polyline" => {
            let value = identity_free_polyline_value(&next)
                .ok_or_else(|| "Invalid reversed polyline".to_owned())?;
            Ok(json!({"path":value}))
        }
        _ => Err("Unsupported path kind".into()),
    }
}

fn construct(geometry: Geometry) -> Result<Value, String> {
    match geometry {
        Geometry::BezierProcess { operation } => operation.0.process(),
        Geometry::BezierVerify {
            operation,
            certificate,
            path,
            side,
        } => operation.0.verify(certificate.0, path.0, side),
        Geometry::OrdinaryDerive { operation, legacy } => operation.0.derive(legacy),
        Geometry::OrdinaryVerifyDerived {
            legacy,
            operation,
            certificate,
            path,
            side,
            extraction_stations,
        } => operation
            .0
            .verify(certificate.0, path.0, side, extraction_stations, legacy),
        Geometry::OrdinaryRelease { certificate } => certificate.0.release(),
        Geometry::OrdinaryStats { instance } => native_path_reference::ordinary_stats(&instance),
        Geometry::OrdinaryVerifyJoin {
            certificate,
            path,
            paths,
            closed,
        } => {
            let origin = native_path_reference::ordinary_join_origin(
                &json!({"paths":paths,"closed":closed}),
            )?;
            certificate
                .0
                .verify(&ordinary_receipt(path.0)?, Some(origin))?;
            Ok(json!({}))
        }
        Geometry::OrdinaryExtendTrim {
            certificate,
            path,
            endpoint,
            target,
        } => {
            let path = ordinary_receipt(path.0)?;
            certificate.0.verify(&path, None)?;
            let target = measurement_point(target)?;
            let origin = certificate.0.endpoint(&endpoint, target)?;
            let end = match endpoint {
                PathEndpoint::Start => "start",
                PathEndpoint::End => "end",
            };
            let mut result = json!({"path":moved_receipt(&path, end, target)?});
            native_path_reference::certify(&mut result, origin)?;
            if result["certificate"].is_null() {
                return Err("Ordinary endpoint certificate capacity exceeded".into());
            }
            Ok(result)
        }
        Geometry::OrdinaryVerifyEndpoint {
            certificate,
            path,
            source,
            endpoint,
            target,
        } => {
            let origin = source.0.endpoint(&endpoint, measurement_point(target)?)?;
            certificate
                .0
                .verify(&ordinary_receipt(path.0)?, Some(origin))?;
            Ok(json!({}))
        }
        Geometry::CertifiedPrimitive { construction } => construction.0.issue(),
        Geometry::VerifyCertifiedPrimitive {
            construction,
            certificate,
            path,
        } => {
            certificate
                .0
                .verify(&json!(path), Some(construction.0.origin()?))?;
            Ok(json!({}))
        }
        Geometry::RetainedCorner { operation } => operation.0.execute(),
        Geometry::VerifyRetainedCorner { operation, outputs } => operation.0.verify(*outputs),
        Geometry::RetainedEdge { operation } => operation.0.execute(),
        Geometry::VerifyRetainedEdge {
            operation,
            target,
            outputs,
        } => operation.0.verify(measurement_point(target)?, *outputs),
        Geometry::NativePathInit { instance } => native_path_reference::initialize(instance),
        Geometry::NativePathStats { instance } => native_path_reference::stats(&instance),
        Geometry::NativePathDispose { instance } => native_path_reference::dispose(&instance),
        Geometry::NativePathRelease {
            reference:
                Object(WirePath::NativeRef {
                    instance,
                    slot,
                    generation,
                }),
        } => native_path_reference::release(&instance, &slot, &generation),
        Geometry::NativePathRelease { .. } => Err("Expected a native path reference".into()),
        Geometry::NativePathTransform { path, transform } => {
            exact_receipt::transform_path(path.0, transform.0)
        }
        Geometry::NativePathVerifyExact { operation, outputs } => operation.0.verify(outputs),
        Geometry::NativePathVerifyOffsetJoined {
            reference:
                Object(WirePath::NativeRef {
                    instance,
                    slot,
                    generation,
                }),
            path: Object(path @ WirePath::JoinedPath { .. }),
            measurement,
            source,
            extraction_stations,
        } => {
            let mut measurement = measurement.map(|Object(value)| value.native());
            match (source.as_deref(), extraction_stations, &mut measurement) {
                (None, None, _) => (),
                (Some(Object(source @ WirePath::NativeRef { .. })), Some(stations), Some(m)) => {
                    // Validate the source generation without cloning its geometry.
                    offset_joined_origin(source)?;
                    m.proof = Some(native_path_reference::NativePathProof::Extraction(
                        json!({"source":source,"stations":stations.0.receipt()?}),
                    ));
                }
                _ => return Err("Incomplete native extraction receipt".into()),
            }
            // Evidence only: this does not admit raw geometry, allocate a
            // token, remeasure or perform any construction. Compare the exact
            // decoded receipt against the live native-owned record.
            let receipt = serde_json::to_value(path).map_err(|e| e.to_string())?;
            native_path_reference::verify_offset_joined(
                &instance,
                &slot,
                &generation,
                &receipt,
                measurement.as_ref(),
            )
        }
        Geometry::NativePathVerifyOffsetJoined { .. } => {
            Err("Expected an offset-joined native path receipt".into())
        }
        Geometry::NativePathVerifyEndpoint {
            reference:
                Object(WirePath::NativeRef {
                    instance,
                    slot,
                    generation,
                }),
            path: Object(path @ (WirePath::OffsetLine { .. } | WirePath::JoinedPath { .. })),
            measurement: Object(measurement),
            source,
            endpoint,
            target,
        } => {
            let Object(source) = *source;
            if !matches!(source, WirePath::NativeRef { .. }) {
                return Err("Retained endpoint source required".into());
            }
            let joined = offset_joined_origin(&source)?;
            if joined != matches!(path, WirePath::JoinedPath { .. }) {
                return Err("Endpoint origin mismatch".into());
            }
            let mut measurement = measurement.native();
            let endpoint = match endpoint {
                PathEndpoint::Start => "start",
                PathEndpoint::End => "end",
            };
            measurement.proof = Some(endpoint_proof(
                &source,
                endpoint,
                measurement_point(target)?,
            ));
            let receipt = serde_json::to_value(path).map_err(|e| e.to_string())?;
            native_path_reference::verify_endpoint(
                &instance,
                &slot,
                &generation,
                &receipt,
                &measurement,
                joined,
            )
        }
        Geometry::NativePathVerifyEndpoint { .. } => {
            Err("Expected a retained endpoint receipt".into())
        }
        Geometry::TransformPoint { source, transform } => transform.0.point(source),
        Geometry::TransformPolylineContour { points, transform } => {
            transform.0.polyline_contour(&points)
        }
        Geometry::Point { x, y } => Ok(json!({"point":pair(wire_point([x,y])?)?})),
        Geometry::Offset { from, dx, dy } => {
            let (dx, dy) = (dx.0, dy.0);
            finite(&[dx, dy])?;
            Ok(json!({"point":pair(offset_point_geometry_kernel(wire_point(from)?, dx, dy))?}))
        }
        Geometry::Polar {
            from,
            angle,
            distance,
        } => {
            let (angle, distance) = (angle.0, distance.0);
            finite(&[angle, distance])?;
            Ok(
                json!({"point":pair(polar_point_geometry_kernel(wire_point(from)?, angle,distance))?}),
            )
        }
        Geometry::Between {
            start,
            end,
            placement: Object(placement),
        } => {
            let (kind, value) = match placement {
                WirePlacement::Distance { value } => (DivisionPlacementKind::Distance, value.0),
                WirePlacement::Ratio { value } => (DivisionPlacementKind::Ratio, value.0),
            };
            finite(&[value])?;
            let result =
                division_point_geometry_kernel(wire_point(start)?, wire_point(end)?, kind, value)
                    .ok_or_else(|| "Between requires a nonzero distance direction".to_owned())?;
            Ok(json!({"point":pair(result)?}))
        }
        Geometry::Segment { start, end } => {
            let segment = segment_geometry_kernel(wire_point(start)?, wire_point(end)?);
            segment_result(segment)
        }
        Geometry::PolarLine {
            start,
            angle,
            length,
        } => {
            finite(&[angle.0, length.0])?;
            segment_result(polar_line_geometry_kernel(
                wire_point(start)?,
                angle.0,
                length.0,
            ))
        }
        Geometry::Polyline { points, closed } => {
            let points = points
                .into_iter()
                .map(wire_point)
                .collect::<Result<Vec<_>, _>>()?;
            let value = polyline_json(&points, closed)
                .and_then(|value| identity_free_polyline_value(&value))
                .ok_or_else(|| "Polyline requires valid finite geometry and at least two open or three closed points".to_owned())?;
            Ok(json!({"path":value}))
        }
        Geometry::OrdinaryPresentation { path, certificate } => {
            path_presentation(&certified_path(&path.0, &certificate.0)?, true)
        }
        Geometry::OrdinaryLength { path, certificate } => scalar_result(native_number(
            &read_path(path.0, Some(certificate))?,
            "length",
        )?),
        Geometry::OnLine {
            certificate,
            path,
            from,
            placement,
        } => on_line_result(read_path(path.0, certificate)?, from, placement.0),
        Geometry::Intersection {
            line1,
            line2,
            index,
            extensions,
        } => intersection_result(line1.0, line2.0, index.0, extensions),
        Geometry::BezierExtremePoint {
            source,
            segment_index,
            direction,
        } => bezier_feature_result(source.0, segment_index.0, Some(direction.0)),
        Geometry::BezierBulgePoint {
            source,
            segment_index,
        } => bezier_feature_result(source.0, segment_index.0, None),
        Geometry::TangentOffset {
            line,
            base,
            distance,
            mode,
        } => tangent_offset_result(line.0, base, distance.0, mode.0),
        Geometry::Split {
            exact,
            source,
            at,
            retention,
        } => split_result(exact, source.0, at, retention),
        Geometry::Extract {
            source,
            left,
            right,
            retention,
        } => extract_result(source.0, left.0, right.0, retention),
        Geometry::ExtendTrim {
            source,
            endpoint,
            target,
        } => {
            let endpoint = match endpoint {
                PathEndpoint::Start => "start",
                PathEndpoint::End => "end",
            };
            // Raw joined values cannot prove that they are ordinary joins.
            if matches!(
                &source.0,
                WirePath::NativeRef { .. }
                    | WirePath::OffsetLine { .. }
                    | WirePath::JoinedPath { .. }
            ) {
                return retained_endpoint_result(source.0, endpoint, measurement_point(target)?);
            }
            let source = resolved_path(source.0)?;
            simple_endpoint_result(&source, endpoint, wire_point(target)?)
        }
        Geometry::CommonTangent {
            first,
            second,
            kind,
            side,
        } => common_tangent_result(first.0, second.0, kind, side),
        Geometry::Distance { point1, point2 } => scalar_result(distance(
            measurement_point(point1)?,
            measurement_point(point2)?,
        )),
        Geometry::Angle { point1, point2 } => {
            let a = measurement_point(point1)?;
            let b = measurement_point(point2)?;
            scalar_result(atan2_degrees_360(b.y - a.y, b.x - a.x))
        }
        Geometry::SpreadAngle { length, spread } => {
            scalar_result(spread_angle(length.0, spread.0).ok_or_else(|| {
                "spreadAngle requires positive radius and 0 <= chord <= 2 * radius".to_owned()
            })?)
        }
        Geometry::LineDistance { point, line } => {
            let line = line.0.traversal()?;
            if line["kind"] != "line" {
                return Err("lineDistance requires a strict line".into());
            }
            let value = line_distance_geometry_kernel(
                wire_point(point)?,
                native_point(&line, "start")?,
                native_point(&line, "end")?,
            )
            .ok_or_else(|| "lineDistance requires a nonzero line".to_owned())?;
            scalar_result(value)
        }
        Geometry::LineAngle {
            line1,
            endpoint1,
            line2,
            endpoint2,
        } => {
            let first = line1.0.traversal()?;
            let second = line2.0.traversal()?;
            let property = |endpoint| match endpoint {
                PathEndpoint::Start => "startAngleDeg",
                PathEndpoint::End => "endAngleDeg",
            };
            let value = line_angle_between_endpoints(
                &first,
                property(endpoint1),
                &second,
                property(endpoint2),
            )
            .ok_or_else(|| "evaluation-geometry-endpoint-tangent-unavailable".to_owned())?;
            scalar_result(value)
        }
        Geometry::PathDistance {
            certificate,
            path,
            point1,
            point2,
        } => {
            let path = read_path(path.0, certificate)?;
            let value = path_distance(
                &path,
                measurement_point(point1)?,
                measurement_point(point2)?,
            )
            .map_err(|e| {
                format!(
                    "evaluation-path-distance-{}{}",
                    e.code,
                    e.boundary.map(|b| format!("-{b}")).unwrap_or_default()
                )
            })?;
            scalar_result(value)
        }
        Geometry::TangentAngle {
            path,
            point,
            certificate,
        } => {
            let path = read_path(path.0, certificate)?;
            let value = tangent_angle(&path, measurement_point(point)?)
                .map_err(|e| format!("evaluation-tangent-angle-{}", e.code))?;
            scalar_result(value)
        }
        Geometry::OffsetLine {
            exact,
            sources,
            distance,
            side,
            closed,
            suppress_trim_warnings,
            retention,
        } => {
            let exact = exact_inputs(&sources, exact)?;
            if exact && !matches!(retention, Some(NativeRetention::Required)) {
                return Err("Exact offset requires retention='required'".into());
            }
            let proof = exact
                .then(|| {
                    exact_receipt::offset(&sources, distance, &side, closed, suppress_trim_warnings)
                })
                .transpose()?;
            let mut result = offset_line_result(
                exact,
                sources,
                distance.0,
                side,
                closed,
                suppress_trim_warnings,
            )?;
            if proof.is_some() {
                result["reference"] =
                    native_path_reference::retain_packet(&[(&result["path"], None)], false, proof)?
                        .remove(0);
            } else if let Some(retention) = retention {
                match native_path_reference::try_insert(&result["path"])? {
                    Some(reference) => result["reference"] = reference,
                    None if matches!(retention, NativeRetention::IfCapacity) => {}
                    None => return Err("Native path retention capacity exceeded".into()),
                }
            }
            Ok(result)
        }
        Geometry::Join {
            exact,
            certificate,
            paths,
            closed,
            retention,
        } => join_result(exact, certificate, paths, closed, retention),
        Geometry::Reverse {
            exact,
            path: Object(path),
            direction,
        } => reverse_result(exact, path, direction),
        Geometry::Arc {
            center,
            radius,
            start_angle,
            end_angle,
            direction,
        } => {
            let (radius, start_angle, end_angle) = (radius.0, start_angle.0, end_angle.0);
            finite(&[radius, start_angle, end_angle])?;
            if radius <= 0.0 {
                return Err("Arc radius must be positive".into());
            }
            let direction = direction.as_str();
            arc_result(
                direct_arc_geometry_kernel(
                    wire_point(center)?,
                    radius,
                    start_angle,
                    end_angle,
                    direction,
                ),
                direction,
                true,
            )
        }
        Geometry::Through {
            point1,
            point2,
            point3,
            start_angle,
            end_angle,
        } => {
            let (start_angle, end_angle) = (start_angle.0, end_angle.0);
            finite(&[start_angle, end_angle])?;
            let arc = through_arc_geometry_kernel(
                wire_point(point1)?,
                wire_point(point2)?,
                wire_point(point3)?,
                start_angle,
                end_angle,
            )
            .ok_or_else(|| "Three points must define a nondegenerate circle".to_owned())?;
            arc_result(arc, "counterclockwise", true)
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
            let (start_angle, start_length, end_angle, end_length) =
                (start_angle.0, start_length.0, end_angle.0, end_length.0);
            let start = start.map(|v| v.0);
            let end = end.map(|v| v.0);
            finite(&[start_angle, start_length, end_angle, end_length])?;
            let knots = intermediates
                .into_iter()
                .map(|Object(k)| {
                    finite(&[k.angle.0, k.incoming.0, k.outgoing.0])?;
                    Ok(ResolvedKnot {
                        point: wire_point(k.point)?,
                        angle_deg: k.angle.0,
                        incoming_length: k.incoming.0,
                        outgoing_length: k.outgoing.0,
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
            let (public_start, public_end) = bezier_public_angles(&resolved.segments);
            Ok(
                json!({"start":start,"end":end,"joins":knots.iter().map(|k|[k.point.x,k.point.y]).collect::<Vec<_>>(),"segments":resolved.segments,"length":resolved.length,
                "startAngle":start_angle,"endAngle":end_angle,"startTangentAngle":resolved.start_tangent_angle_deg,
                "endTangentAngle":resolved.end_tangent_angle_deg,"publicStartAngle":public_start,"publicEndAngle":public_end}),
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
pub(super) fn test_request(geometry: Value) -> Value {
    execute(
        &serde_json::to_vec(
            &json!({"version":1,"geometry":native_controls::exact_wire(&geometry)}),
        )
        .unwrap(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn exact_decimal_wire_preserves_binary64_and_rejects_nonfinite() {
        for decimal in [
            "-958924274.6631385",
            "989358246623.3817",
            "-999990206550703.5",
            "5e-324",
            "1.7976931348623157e308",
            "-0",
        ] {
            let result = execute(
                &serde_json::to_vec(
                    &json!({"version":1,"geometry":{"op":"point","x":decimal,"y":"0"}}),
                )
                .unwrap(),
            );
            assert_eq!(result["ok"], true, "{result}");
            assert_eq!(
                result["geometry"]["point"][0].as_f64().unwrap().to_bits(),
                decimal.parse::<f64>().unwrap().to_bits()
            );
        }
        for decimal in ["NaN", "inf", "1e999", "", " 1"] {
            let result = execute(
                &serde_json::to_vec(
                    &json!({"version":1,"geometry":{"op":"point","x":decimal,"y":"0"}}),
                )
                .unwrap(),
            );
            assert_eq!(result["ok"], false, "{result}");
        }
    }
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
    pub(super) fn exact_wire(value: &Value) -> Value {
        match value {
            Value::Number(number) => json!(number.to_string()),
            Value::Array(items) => Value::Array(items.iter().map(exact_wire).collect()),
            Value::Object(items) => Value::Object(
                items
                    .iter()
                    .map(|(key, value)| (key.clone(), exact_wire(value)))
                    .collect(),
            ),
            other => other.clone(),
        }
    }
    fn reversed_native(value: &Value, direction: Option<&str>) -> (Value, Value) {
        let canonical = identity_free_geometry_value(value).unwrap();
        let mut geometry = json!({"op":"reverse","path":exact_wire(&canonical)});
        if let Some(direction) = direction {
            geometry["direction"] = json!(direction);
        }
        let actual =
            execute(&serde_json::to_vec(&json!({"version":1,"geometry":geometry})).unwrap());
        assert_eq!(actual["ok"], true, "{actual}");
        let expected =
            super::super::path_reverse_geometry::reverse_line_like_geometry(value).unwrap();
        (actual["geometry"].clone(), expected)
    }

    #[test]
    fn line_distance_matches_legacy_infinite_line_expression() {
        for (point, start, end, expected) in [
            (json!([10, 3]), json!([0, 0]), json!([1, 0]), Some(3.0)),
            (json!([-3, 5]), json!([2, 0]), json!([2, 10]), Some(5.0)),
            (
                json!([2, 0]),
                json!([0, 0]),
                json!([2, 2]),
                Some(2.0_f64.sqrt()),
            ),
            (json!([7, 0]), json!([0, 0]), json!([1, 0]), Some(0.0)),
            (json!([1, 2]), json!([0, 0]), json!([1e-9, 0]), None),
        ] {
            let input:EvaluationInput=serde_json::from_value(json!({"elements":[
                {"id":"p","name":"p","type":"freePoint","activity":"visible","x":point[0],"y":point[1]},
                {"id":"line","name":"line","type":"line","activity":"visible","startPoint":anchor(&start),"endPoint":anchor(&end)},
                {"id":"measured","name":"measured","type":"freePoint","activity":"visible","x":{"expression":"lineDistance(p,line)"},"y":0}
            ]})).unwrap();
            let result = evaluate_document_input(input);
            let line = result
                .computed_geometry
                .iter()
                .find(|v| v["elementId"] == "line")
                .unwrap();
            let path = identity_free_geometry_value(line).unwrap();
            let actual=execute(&serde_json::to_vec(&json!({"version":1,"geometry":{"op":"lineDistance","point":exact_wire(&point),"line":exact_wire(&path)}})).unwrap());
            if let Some(expected) = expected {
                assert!(result.errors.is_empty(), "{:?}", result.errors);
                assert_eq!(actual["ok"], true, "{actual}");
                close(&actual["geometry"]["value"], &json!(expected));
                close(
                    &actual["geometry"]["value"],
                    &result
                        .computed_geometry
                        .iter()
                        .find(|v| v["elementId"] == "measured")
                        .unwrap()["x"],
                );
            } else {
                assert!(!result.errors.is_empty());
                assert_eq!(actual["ok"], false, "{actual}");
            }
        }
    }

    #[test]
    fn polar_line_matches_drawable_native_signed_length_and_direction() {
        for (start, angle, length) in [
            (json!([2, 3]), 0.0, 12.0_f64),
            (json!([2, 3]), 90.0, -4.0),
            (json!([-5, 9]), 450.0, 5.0),
            (json!([2, 3]), 25.0, 0.0),
            (json!([0, 0]), -25.0, 1e-10),
        ] {
            let input:EvaluationInput=serde_json::from_value(json!({"elements":[{"id":"p","name":"p","type":"angleLengthLine","activity":"visible","startPoint":anchor(&start),"angleDeg":angle,"length":length}]})).unwrap();
            let result = evaluate_document_input(input);
            assert!(result.errors.is_empty(), "{:?}", result.errors);
            let line = result
                .computed_geometry
                .iter()
                .find(|v| v["elementId"] == "p")
                .unwrap();
            let raw=execute(&serde_json::to_vec(&json!({"version":1,"geometry":{"op":"polarLine","start":exact_wire(&start),"angle":angle,"length":length}})).unwrap());
            assert_eq!(raw["ok"], true, "{raw}");
            let shape = &raw["geometry"];
            close(&shape["start"], &xy(&line["start"]));
            close(&shape["end"], &xy(&line["end"]));
            close(&shape["length"], &line["length"]);
            if length.abs() > 1e-9 {
                close(&shape["startTangentAngle"], &line["startTangentAngleDeg"]);
                close(&shape["endTangentAngle"], &line["endTangentAngleDeg"]);
            } else {
                assert!(shape["startTangentAngle"].is_null());
                assert!(shape["endTangentAngle"].is_null());
            }
        }
    }

    #[test]
    fn between_matches_drawable_native_ratio_and_distance() {
        for (start, end, kind, value, expected) in [
            (
                json!([2, 3]),
                json!([8, 11]),
                "ratio",
                0.5,
                Some(json!([5, 7])),
            ),
            (
                json!([2, 3]),
                json!([8, 11]),
                "ratio",
                -0.5,
                Some(json!([-1, -1])),
            ),
            (
                json!([2, 3]),
                json!([8, 11]),
                "ratio",
                2.0,
                Some(json!([14, 19])),
            ),
            (
                json!([2, 3]),
                json!([8, 11]),
                "distance",
                -5.0,
                Some(json!([-1, -1])),
            ),
            (
                json!([2, 3]),
                json!([8, 11]),
                "distance",
                15.0,
                Some(json!([11, 15])),
            ),
            (
                json!([2, 3]),
                json!([2, 3]),
                "ratio",
                2.0,
                Some(json!([2, 3])),
            ),
            (json!([2, 3]), json!([2, 3]), "distance", 0.0, None),
            (json!([0, 0]), json!([1e-9, 0]), "distance", 1.0, None),
        ] {
            let placement = json!({"kind":kind,"value":value});
            let native:EvaluationInput=serde_json::from_value(json!({"elements":[{"id":"p","name":"p","type":"divisionPoint","activity":"visible","startPoint":anchor(&start),"endPoint":anchor(&end),"placement":placement}]})).unwrap();
            let result = evaluate_document_input(native);
            let actual=execute(&serde_json::to_vec(&json!({"version":1,"geometry":{"op":"between","start":exact_wire(&start),"end":exact_wire(&end),"placement":exact_wire(&placement)}})).unwrap());
            if let Some(expected) = expected {
                assert!(result.errors.is_empty(), "{:?}", result.errors);
                assert_eq!(actual["ok"], true, "{actual}");
                close(&actual["geometry"]["point"], &expected);
                close(
                    &actual["geometry"]["point"],
                    &xy(result
                        .computed_geometry
                        .iter()
                        .find(|v| v["elementId"] == "p")
                        .unwrap()),
                );
            } else {
                assert!(!result.errors.is_empty());
                assert_eq!(actual["ok"], false, "{actual}");
            }
        }
    }

    #[test]
    fn between_calibration_origin_tracks_ratio_without_changing_size() {
        let mut previous: Option<Vec<Value>> = None;
        for ratio in [0.55, 0.60] {
            let corners = [(-60, -60), (60, -60), (60, 60), (-60, 60)];
            let mut elements = vec![
                json!({"id":"center","name":"center","type":"divisionPoint","activity":"visible","startPoint":anchor(&json!([0,0])),"endPoint":anchor(&json!([20,100])),"placement":{"kind":"ratio","value":ratio}}),
            ];
            for (i, (dx, dy)) in corners.iter().enumerate() {
                elements.push(json!({"id":format!("corner{i}"),"name":format!("corner{i}"),"type":"offsetPoint","activity":"visible","fromPoint":{"mode":"reference","pointId":"center"},"dx":dx,"dy":dy}));
            }
            elements.push(json!({"id":"unchanged","name":"unchanged","type":"freePoint","activity":"visible","x":7,"y":9}));
            let result = evaluate_document_input(
                serde_json::from_value(json!({"elements":elements})).unwrap(),
            );
            assert!(result.errors.is_empty(), "{:?}", result.errors);
            let lookup = |id: &str| {
                result
                    .computed_geometry
                    .iter()
                    .find(|v| v["elementId"] == id)
                    .unwrap()
            };
            let center=execute(&serde_json::to_vec(&json!({"version":1,"geometry":{"op":"between","start":[0,0],"end":[20,100],"placement":{"kind":"ratio","value":ratio}}})).unwrap());
            assert_eq!(center["ok"], true);
            let mut actual = Vec::new();
            for (i, (dx, dy)) in corners.iter().enumerate() {
                let offset=execute(&serde_json::to_vec(&json!({"version":1,"geometry":{"op":"offset","from":center["geometry"]["point"],"dx":dx,"dy":dy}})).unwrap());
                assert_eq!(offset["ok"], true);
                let p = offset["geometry"]["point"].clone();
                close(&p, &xy(lookup(&format!("corner{i}"))));
                actual.push(p);
            }
            close(&xy(lookup("unchanged")), &json!([7, 9]));
            close(
                &json!(actual[1][0].as_f64().unwrap() - actual[0][0].as_f64().unwrap()),
                &json!(120),
            );
            close(
                &json!(actual[3][1].as_f64().unwrap() - actual[0][1].as_f64().unwrap()),
                &json!(120),
            );
            if let Some(ref old) = previous {
                for (a, b) in actual.iter().zip(old) {
                    close(
                        &json!([
                            a[0].as_f64().unwrap() - b[0].as_f64().unwrap(),
                            a[1].as_f64().unwrap() - b[1].as_f64().unwrap()
                        ]),
                        &json!([1, 5]),
                    );
                }
            }
            previous = Some(actual);
        }
    }

    #[test]
    fn offset_line_adapter_matches_drawable_native_geometry_and_warnings() {
        for (elements, ids, distance, side, closed) in [
            (
                vec![
                    json!({"id":"a","name":"a","type":"line","activity":"visible","startPoint":{"mode":"coordinate","x":0,"y":0},"endPoint":{"mode":"coordinate","x":50,"y":0}}),
                ],
                vec!["a"],
                3.0,
                "right",
                false,
            ),
            (
                vec![
                    json!({"id":"a","name":"a","type":"bezierCurve","activity":"visible","startPoint":{"mode":"coordinate","x":0,"y":0},"endPoint":{"mode":"coordinate","x":50,"y":0},"startHandleAngleDeg":0,"startHandleLength":10,"endHandleAngleDeg":0,"endHandleLength":20,"intermediatePoints":[]}),
                ],
                vec!["a"],
                3.0,
                "right",
                false,
            ),
            (
                vec![
                    json!({"id":"a","name":"a","type":"bezierCurve","activity":"visible","startPoint":{"mode":"coordinate","x":0,"y":0},"endPoint":{"mode":"coordinate","x":100,"y":0},"startHandleAngleDeg":0,"startHandleLength":65,"endHandleAngleDeg":45,"endHandleLength":65,"intermediatePoints":[]}),
                ],
                vec!["a"],
                30.0,
                "left",
                false,
            ),
            (
                vec![
                    json!({"id":"a","name":"a","type":"line","activity":"visible","startPoint":{"mode":"coordinate","x":0,"y":0},"endPoint":{"mode":"coordinate","x":50,"y":0}}),
                    json!({"id":"b","name":"b","type":"line","activity":"visible","startPoint":{"mode":"coordinate","x":50,"y":0},"endPoint":{"mode":"coordinate","x":50,"y":30}}),
                ],
                vec!["a", "b"],
                3.0,
                "right",
                false,
            ),
        ] {
            let mut materialized = elements;
            materialized.push(json!({"id":"offset","name":"offsetLine","type":"offsetLine","activity":"visible","baseLineIds":ids,"offset":distance,"side":side,"closed":closed}));
            let input: EvaluationInput =
                serde_json::from_value(json!({"elements":materialized})).unwrap();
            let native = evaluate_document_input(input);
            assert!(native.errors.is_empty(), "{:?}", native.errors);
            let sources = ids
                .iter()
                .map(|id| {
                    let found = native
                        .computed_geometry
                        .iter()
                        .find(|g| g["elementId"] == *id)
                        .unwrap();
                    exact_wire(&identity_free_geometry_value(found).unwrap())
                })
                .collect::<Vec<_>>();
            let run = |suppress| {
                execute(&serde_json::to_vec(&json!({"version":1,"geometry":{"op":"offsetLine","sources":sources,"distance":distance,"side":side,"closed":closed,"suppressTrimWarnings":suppress}})).unwrap())
            };
            let actual = run(false);
            assert_eq!(actual["ok"], true, "{actual}");
            let expected = native
                .computed_geometry
                .iter()
                .find(|g| g["elementId"] == "offset")
                .unwrap();
            assert_eq!(
                actual["geometry"]["path"],
                canonical_segmented_path(expected).unwrap()
            );
            assert_eq!(
                actual["geometry"]["warnings"],
                json!(native
                    .warnings
                    .iter()
                    .map(|w| &w.message)
                    .collect::<Vec<_>>())
            );
            let suppressed = run(true);
            assert_eq!(suppressed["ok"], true, "{suppressed}");
            assert_eq!(suppressed["geometry"]["warnings"], json!([]));
            assert_eq!(suppressed["geometry"]["path"], actual["geometry"]["path"]);
            let path = &actual["geometry"]["path"];
            let reverse = |source: &Value| {
                execute(
                    &serde_json::to_vec(
                        &json!({"version":1,"geometry":{"op":"reverse","path":exact_wire(source)}}),
                    )
                    .unwrap(),
                )
            };
            let reversed = reverse(path);
            assert_eq!(reversed["ok"], true, "{reversed}");
            let back = &reversed["geometry"]["path"];
            assert_eq!(back["kind"], "offsetLine");
            assert_eq!(back["start"], path["end"]);
            assert_eq!(back["end"], path["start"]);
            assert_eq!(back["length"], path["length"]);
            assert_eq!(reversed["geometry"]["warnings"], json!([]));
            for (a, b) in path["segments"]
                .as_array()
                .unwrap()
                .iter()
                .zip(back["segments"].as_array().unwrap().iter().rev())
            {
                assert_eq!(a["start"], b["end"]);
                assert_eq!(a["end"], b["start"]);
                assert_eq!(a["length"], b["length"]);
                if a["kind"] == "bezier" {
                    assert_eq!(a["control1"], b["control2"]);
                    assert_eq!(a["control2"], b["control1"]);
                }
            }
            assert_eq!(reverse(back)["geometry"]["path"], *path);
            if distance == 3.0 {
                close(&xy(&actual["geometry"]["path"]["start"]), &json!([0, -3]));
            }
            if distance == 30.0 {
                assert_eq!(native.warnings.len(), 1);
                let segments = actual["geometry"]["path"]["segments"].as_array().unwrap();
                assert!(segments.windows(2).any(|w| !near_points(
                    native_point(&w[0], "end").unwrap(),
                    native_point(&w[1], "start").unwrap()
                )));
            }
        }
    }

    #[test]
    fn offset_arc_bezier_native_sampled_join_is_not_a_circle_reconstruction() {
        let input:EvaluationInput=serde_json::from_value(json!({"elements":[
            {"id":"arc","name":"arc","type":"arcLine","activity":"visible",
              "centerPoint":{"mode":"coordinate","x":0,"y":0},"radius":10,
              "startAngleDeg":0,"endAngleDeg":90,"direction":"counterclockwise"},
            {"id":"curve","name":"curve","type":"bezierCurve","activity":"visible",
              "startPoint":{"mode":"coordinate","x":0,"y":10},"endPoint":{"mode":"coordinate","x":50,"y":60},
              "startHandleAngleDeg":30,"startHandleLength":20,"endHandleAngleDeg":60,"endHandleLength":20,"intermediatePoints":[]},
            {"id":"offset","name":"offsetLine","type":"offsetLine","activity":"visible","baseLineIds":["arc","curve"],"offset":3,"side":"right","closed":false}
        ]})).unwrap();
        let native = evaluate_document_input(input);
        assert!(native.errors.is_empty(), "{:?}", native.errors);
        let expected = native
            .computed_geometry
            .iter()
            .find(|g| g["elementId"] == "offset")
            .unwrap();
        let sources = ["arc", "curve"]
            .iter()
            .map(|id| {
                let g = native
                    .computed_geometry
                    .iter()
                    .find(|g| g["elementId"] == *id)
                    .unwrap();
                exact_wire(&identity_free_geometry_value(g).unwrap())
            })
            .collect::<Vec<_>>();
        let run=execute(&serde_json::to_vec(&json!({"version":1,"geometry":{"op":"offsetLine","sources":sources,"distance":3,"side":"right","closed":false,"suppressTrimWarnings":false}})).unwrap());
        assert_eq!(run["ok"], true, "{run}");
        let path = run["geometry"]["path"].clone();
        assert_eq!(path, canonical_segmented_path(expected).unwrap());
        assert_eq!(path["segments"][0]["kind"], "arc");
        let end = native_point(&path["segments"][0], "end").unwrap();
        assert!(13.0 - end.x.hypot(end.y) > 1e-5);
        assert!(validate_offset(&path).is_ok());
        let reverse = |source: &Value| {
            execute(
                &serde_json::to_vec(
                    &json!({"version":1,"geometry":{"op":"reverse","path":exact_wire(source)}}),
                )
                .unwrap(),
            )
        };
        let reversed = reverse(&path);
        assert_eq!(reversed["ok"], true, "{reversed}");
        let back = &reversed["geometry"]["path"];
        assert_eq!(back["start"], path["end"]);
        assert_eq!(back["end"], path["start"]);
        assert_eq!(back["length"], path["length"]);
        assert_eq!(reverse(back)["geometry"]["path"], path);
        let arc = &path["segments"][0];
        let center = native_point(arc, "center").unwrap();
        let angle = native_number(arc, "startAngleDeg").unwrap();
        let sweep = native_number(arc, "sweepAngleDeg").unwrap();
        let mut wrong = path.clone();
        wrong["segments"][1]["start"]["x"] = json!(end.x + 0.01);
        assert!(!valid_offset_arc(
            wrong["segments"].as_array().unwrap(),
            0,
            false,
            center,
            13.0,
            angle,
            sweep
        ));
        assert!(validate_offset(&wrong).is_err());
        let mut wrong = path.clone();
        let end = point([end.x * 0.9, end.y * 0.9]).unwrap();
        wrong["segments"][0]["end"] = json!({"x":end.x,"y":end.y});
        wrong["segments"][1]["start"] = wrong["segments"][0]["end"].clone();
        assert!(!valid_offset_arc(
            wrong["segments"].as_array().unwrap(),
            0,
            false,
            center,
            13.0,
            angle,
            sweep
        ));
        assert!(validate_offset(&wrong).is_err());
        check_retained_extract(expected, &sources);
    }

    fn check_retained_extract(original: &Value, sources: &[Value]) {
        use super::super::extract_path_interval::extract_path_interval;
        let call = |geometry: Value| {
            let reply =
                execute(&serde_json::to_vec(&json!({"version":1,"geometry":geometry})).unwrap());
            assert_eq!(reply["ok"], true, "{reply}");
            reply["geometry"].clone()
        };
        call(json!({"op":"nativePathInit","instance":"36910000000000000000000000000000"}));
        let root = call(
            json!({"op":"offsetLine","sources":sources,"distance":3,"side":"right","closed":false,"suppressTrimWarnings":false,"retention":"required"}),
        );
        let joined = call(
            json!({"op":"join","paths":[root["reference"]],"closed":false,"retention":"required"}),
        );
        let arc = &original["segments"][0];
        let end = super::super::bezier_math::value_point(&arc["end"]).unwrap();
        let angle = (arc["startAngleDeg"].as_f64().unwrap()
            + arc["sweepAngleDeg"].as_f64().unwrap() / 2.)
            .to_radians();
        let mid = Point {
            x: 13. * angle.cos(),
            y: 13. * angle.sin(),
        };
        let start = ExtractBoundary::Start;
        let finish = ExtractBoundary::End;
        let junction = ExtractBoundary::Point(end);
        let cut = ExtractBoundary::Point(mid);
        let wire = |b: &ExtractBoundary| match b {
            ExtractBoundary::Start => json!({"kind":"start"}),
            ExtractBoundary::End => json!({"kind":"end"}),
            ExtractBoundary::Point(p) => exact_wire(&json!({"kind":"point","value":[p.x,p.y]})),
        };
        for (left, right, reverse) in [
            (&start, &finish, false),
            (&finish, &start, true),
            (&start, &junction, false),
            (&junction, &start, true),
            (&start, &cut, false),
            (&cut, &junction, false),
        ] {
            let old = extract_path_interval(original, left, right, "id", "name").unwrap();
            let forward = if reverse {
                extract_path_interval(original, right, left, "id", "name")
                    .unwrap()
                    .geometry
            } else {
                old.geometry.clone()
            };
            let mut lengths: Vec<_> = forward["segments"]
                .as_array()
                .unwrap()
                .iter()
                .map(|s| s["length"].clone())
                .collect();
            if reverse {
                lengths.reverse();
            }
            for source in [&root["reference"], &joined["reference"]] {
                let result = call(
                    json!({"op":"extract","source":source,"left":wire(left),"right":wire(right),"retention":"required"}),
                );
                assert_eq!(
                    result["path"],
                    identity_free_geometry_value(&old.geometry).unwrap()
                );
                assert_eq!(result["path"]["length"], forward["length"]);
                assert_eq!(
                    result["measurement"],
                    json!({"contributions":lengths,"reverseSum":reverse})
                );
                assert_eq!(
                    result["extractionStations"],
                    json!({"left":{"segmentIndex":old.left.0,"t":old.left.1},"right":{"segmentIndex":old.right.0,"t":old.right.1}})
                );
                let token = &result["reference"];
                let (stored, sidecar) = native_path_reference::read_record(
                    token["instance"].as_str().unwrap(),
                    token["slot"].as_str().unwrap(),
                    token["generation"].as_str().unwrap(),
                )
                .unwrap();
                assert_eq!(stored, result["path"]);
                assert_eq!(json!(sidecar.unwrap()), result["measurement"]);
                let explicit = call(json!({"op":"reverse","path":token}));
                assert_eq!(explicit["offsetDerived"], true);
                assert_eq!(explicit["path"]["length"], stored["length"]);
                assert_eq!(explicit["path"]["start"], stored["end"]);
                assert_eq!(explicit["measurement"]["reverseSum"], !reverse);
                assert_eq!(
                    explicit["measurement"]["contributions"],
                    json!(lengths.iter().rev().collect::<Vec<_>>())
                );
                call(exact_wire(
                    &json!({"op":"nativePathVerifyOffsetJoined","source":source,"reference":result["reference"],"path":result["path"],"measurement":result["measurement"],"extractionStations":result["extractionStations"]}),
                ));
            }
        }
    }

    #[test]
    fn reverse_adapter_matches_legacy_materialized_native_geometry() {
        let input: EvaluationInput = serde_json::from_value(json!({"elements":[
            {"id":"line","name":"line","activity":"visible","type":"line",
             "startPoint":{"mode":"coordinate","x":0,"y":0},"endPoint":{"mode":"coordinate","x":3,"y":4}},
            {"id":"curve","name":"curve","activity":"visible","type":"bezierCurve",
             "startPoint":{"mode":"coordinate","x":0,"y":0},"endPoint":{"mode":"coordinate","x":10,"y":10},
             "startHandleAngleDeg":0,"startHandleLength":0,"endHandleAngleDeg":180,"endHandleLength":0,
             "intermediatePoints":[]},
            {"id":"arc","name":"arc","activity":"visible","type":"arcLine",
             "centerPoint":{"mode":"coordinate","x":0,"y":0},"radius":10,"startAngleDeg":0,"endAngleDeg":90,"direction":"clockwise"}
        ]})).unwrap();
        let native = evaluate_document_input(input);
        assert!(native.errors.is_empty(), "{:?}", native.errors);
        for value in &native.computed_geometry {
            let kind = value["kind"].as_str().unwrap();
            let (actual, expected) =
                reversed_native(value, (kind == "arcLine").then_some("clockwise"));
            if kind == "arcLine" {
                assert_eq!(
                    actual["path"],
                    identity_free_geometry_value(&expected).unwrap()
                );
                assert_eq!(actual["direction"], "counterclockwise");
            } else if kind == "line" {
                assert_eq!(actual["start"], xy(&expected["start"]));
                assert_eq!(actual["end"], xy(&expected["end"]));
                assert_eq!(actual["length"], 5.0);
            } else {
                assert_eq!(
                    actual["segments"],
                    identity_free_geometry_value(&expected).unwrap()["segments"]
                );
                assert_eq!(actual["length"], expected["length"]);
                close(&actual["publicStartAngle"], &json!(225.0));
                close(&actual["publicEndAngle"], &json!(45.0));
            }
        }
    }

    #[test]
    fn join_adapter_matches_exact_materialized_native_geometry() {
        let input: EvaluationInput = serde_json::from_value(json!({"elements":[
            {"id":"line","name":"line","activity":"visible","type":"line","startPoint":{"mode":"coordinate","x":-12,"y":0},"endPoint":{"mode":"coordinate","x":0,"y":0}},
            {"id":"arc","name":"arc","activity":"visible","type":"arcLine","centerPoint":{"mode":"coordinate","x":0,"y":10},"radius":10,"startAngleDeg":0,"endAngleDeg":270,"direction":"clockwise"},
            {"id":"joined","name":"joined","activity":"visible","type":"joinedPath","pathIds":["line","arc"],"closed":false}
        ]})).unwrap();
        let native = evaluate_document_input(input);
        assert!(native.errors.is_empty(), "{:?}", native.errors);
        assert_eq!(native.computed_geometry.len(), 3);
        let geometry = |id: &str| {
            native
                .computed_geometry
                .iter()
                .find(|v| v["elementId"] == id)
                .unwrap()
        };
        let paths = ["line", "arc"]
            .iter()
            .map(|id| exact_wire(&identity_free_geometry_value(geometry(id)).unwrap()))
            .collect::<Vec<_>>();
        let result = execute(
            &serde_json::to_vec(
                &json!({"version":1,"geometry":{"op":"join","paths":paths,"closed":false}}),
            )
            .unwrap(),
        );
        assert_eq!(result["ok"], true, "{result}");
        let actual = &result["geometry"]["path"];
        let mut expected = identity_free_geometry_value(geometry("joined")).unwrap();
        // Legacy historical -90° and SDK bounded actual radial 270°
        // represent the same native primitive; all geometry is identical.
        assert_eq!(expected["segments"][1]["startAngleDeg"], -90.0);
        expected["segments"][1]["startAngleDeg"] = json!(270.0);
        assert_eq!(actual, &expected);
        close(&actual["length"], &json!(12.0 + 5.0 * std::f64::consts::PI));
        assert_eq!(actual["segments"][1]["sweepAngleDeg"], 90.0);
    }

    #[test]
    fn intersection_adapter_native_index_and_extension_oracles() {
        let call = |geometry: Value| {
            execute(&serde_json::to_vec(&json!({"version":1,"geometry":geometry})).unwrap())
        };
        let line = |a: [f64; 2], b: [f64; 2]| json!({"kind":"line","start":{"x":a[0],"y":a[1]},"end":{"x":b[0],"y":b[1]},"length":(b[0]-a[0]).hypot(b[1]-a[1])});
        let solve = |line1: &Value, line2: &Value, index: f64, extensions: bool| {
            call(
                json!({"op":"intersection","line1":line1,"line2":line2,"index":index,"extensions":extensions}),
            )
        };
        let edge = line([0.0, 0.0], [2.0, 0.0]);
        let vertical = line([5.0, -2.0], [5.0, 2.0]);
        assert_eq!(solve(&edge, &vertical, 0.0, false)["ok"], false);
        let extended = solve(&edge, &vertical, 0.0, true);
        assert_eq!(extended["ok"], true, "{extended}");
        close(&extended["geometry"]["point"], &json!([5.0, 0.0]));
        assert_eq!(solve(&edge, &vertical, 1.0, true)["ok"], false);
        for index in [-1.0, 0.5, 1e20] {
            assert_eq!(solve(&edge, &vertical, index, true)["ok"], false);
        }
        let overlap = line([1.0, 0.0], [3.0, 0.0]);
        assert_eq!(solve(&edge, &overlap, 0.0, false)["ok"], false);
        let circle=call(json!({"op":"arc","center":[0,0],"radius":5,"startAngle":0,"endAngle":360,"direction":"counterclockwise"}))["geometry"]["path"].clone();
        let cut = line([-10.0, 3.0], [10.0, 3.0]);
        for (index, x) in [(0.0, 4.0), (1.0, -4.0)] {
            let actual = solve(&circle, &cut, index, false);
            assert_eq!(actual["ok"], true, "{actual}");
            close(&actual["geometry"]["point"], &json!([x, 3.0]));
        }
        let result = find_line_intersections(&circle, &cut, false).unwrap();
        assert_eq!(result.intersections.len(), 2);
        assert_eq!(solve(&circle, &cut, 2.0, false)["ok"], false);
    }

    #[test]
    fn concrete_split_adapter_matches_native_drawable_halves() {
        let call = |geometry: Value| {
            execute(&serde_json::to_vec(&json!({"version":1,"geometry":geometry})).unwrap())
        };
        let input:EvaluationInput=serde_json::from_value(json!({"elements":[
            {"id":"curve","name":"curve","activity":"visible","type":"bezierCurve","startPoint":{"mode":"coordinate","x":0,"y":0},"startHandleAngleDeg":90,"startHandleLength":10,"intermediatePoints":[],"endPoint":{"mode":"coordinate","x":10,"y":0},"endHandleAngleDeg":270,"endHandleLength":10},
            {"id":"cut","name":"cut","activity":"visible","type":"freePoint","x":5,"y":7.5},
            {"id":"split","name":"split","activity":"visible","type":"splitLine","baseLineId":"curve","splitPoint":{"mode":"reference","pointId":"cut"}}
        ]})).unwrap();
        let native = evaluate_document_input(input);
        assert!(native.errors.is_empty(), "{:?}", native.errors);
        let get = |id: &str| {
            native
                .computed_geometry
                .iter()
                .find(|g| g["elementId"] == id)
                .unwrap()
        };
        let curve=call(json!({"op":"bezier","start":[0,0],"startAngle":90,"startLength":10,"intermediates":[],"end":[10,0],"endAngle":270,"endLength":10}))["geometry"].clone();
        let source = exact_wire(
            &json!({"kind":"bezierCurve","segments":curve["segments"],"length":curve["length"]}),
        );
        let reply = call(json!({"op":"split","source":source,"at":[5,7.5]}));
        assert_eq!(reply["ok"], true, "{reply}");
        for (key, id) in [("near", "curve"), ("far", "split")] {
            let expected = identity_free_geometry_value(get(id)).unwrap();
            assert_eq!(reply["geometry"][key]["segments"], expected["segments"]);
            assert_eq!(reply["geometry"][key]["length"], expected["length"]);
        }
    }

    #[test]
    fn extract_sdk_native_reversal_preserves_exact_cubic_suffix_and_station() {
        let call = |geometry: Value| {
            execute(&serde_json::to_vec(&json!({"version":1,"geometry":geometry})).unwrap())
        };
        let curve=call(json!({"op":"bezier","start":[0,0],"startAngle":45,"startLength":32.0_f64.sqrt(),"intermediates":[],"end":[12,0],"endAngle":315,"endLength":32.0_f64.sqrt()}))["geometry"].clone();
        let source =
            json!({"kind":"bezierCurve","segments":curve["segments"],"length":curve["length"]});
        let source_wire = exact_wire(&source);
        let left = json!({"kind":"point","value":[6,3]});
        let right = json!({"kind":"end"});
        let found = call(json!({"op":"extract","source":source_wire,"left":left,"right":right}));
        assert_eq!(found["ok"], true, "{found}");
        let legacy = super::super::extract_path_interval::extract_path_interval(
            &source,
            &ExtractBoundary::Point(Point { x: 6.0, y: 3.0 }),
            &ExtractBoundary::End,
            "",
            "",
        )
        .unwrap();
        assert_eq!(
            found["geometry"]["path"],
            identity_free_geometry_value(&legacy.geometry).unwrap()
        );
        assert_eq!(
            found["geometry"]["extractionStations"]["left"]["segmentIndex"],
            legacy.left.0
        );
        close(
            &found["geometry"]["extractionStations"]["left"]["t"],
            &json!(legacy.left.1),
        );
        let reversed = call(json!({"op":"extract","source":source_wire,"left":right,"right":left}));
        assert_eq!(reversed["ok"], true, "{reversed}");
        assert_eq!(
            reversed["geometry"]["path"]["length"],
            found["geometry"]["path"]["length"]
        );
        assert_eq!(
            reversed["geometry"]["path"]["segments"][0]["length"],
            found["geometry"]["path"]["segments"][0]["length"]
        );
        let original = &found["geometry"]["path"]["segments"][0];
        let reverse = &reversed["geometry"]["path"]["segments"][0];
        assert_eq!(reverse["control1"], original["control2"]);
        assert_eq!(reverse["control2"], original["control1"]);
    }

    #[test]
    fn bezier_feature_adapter_matches_drawable_native_points() {
        let input:EvaluationInput=serde_json::from_value(json!({"elements":[
            {"id":"curve","name":"curve","activity":"visible","type":"bezierCurve","startPoint":{"mode":"coordinate","x":0,"y":0},"startHandleAngleDeg":90,"startHandleLength":10,"intermediatePoints":[],"endPoint":{"mode":"coordinate","x":10,"y":0},"endHandleAngleDeg":270,"endHandleLength":10},
            {"id":"extreme","name":"extreme","activity":"visible","type":"bezierExtremePoint","baseLineId":"curve","segmentIndex":0,"directionDeg":450},
            {"id":"bulge","name":"bulge","activity":"visible","type":"bezierBulgePoint","baseLineId":"curve","segmentIndex":0}
        ]})).unwrap();
        let native = evaluate_document_input(input);
        assert!(native.errors.is_empty(), "{:?}", native.errors);
        let get = |id: &str| {
            native
                .computed_geometry
                .iter()
                .find(|g| g["elementId"] == id)
                .unwrap()
        };
        let source = exact_wire(&identity_free_geometry_value(get("curve")).unwrap());
        for (id, request) in [
            (
                "extreme",
                json!({"op":"bezierExtremePoint","source":source,"segmentIndex":0,"direction":450}),
            ),
            (
                "bulge",
                json!({"op":"bezierBulgePoint","source":source,"segmentIndex":0}),
            ),
        ] {
            let reply =
                execute(&serde_json::to_vec(&json!({"version":1,"geometry":request})).unwrap());
            assert_eq!(reply["ok"], true, "{reply}");
            close(
                &reply["geometry"]["point"],
                &json!([get(id)["x"], get(id)["y"]]),
            );
        }
    }

    #[test]
    fn tangent_offset_adapter_matches_drawable_native_modes() {
        let input:EvaluationInput=serde_json::from_value(json!({"elements":[
            {"id":"curve","name":"curve","activity":"visible","type":"bezierCurve","startPoint":{"mode":"coordinate","x":0,"y":0},"startHandleAngleDeg":90,"startHandleLength":10,"intermediatePoints":[],"endPoint":{"mode":"coordinate","x":10,"y":0},"endHandleAngleDeg":270,"endHandleLength":10},
            {"id":"base","name":"base","activity":"visible","type":"freePoint","x":5,"y":7.5},
            {"id":"outer","name":"outer","activity":"visible","type":"lineTangentOffsetPoint","baseLineId":"curve","basePoint":{"mode":"reference","pointId":"base"},"curveSide":"convex","distance":1},
            {"id":"inner","name":"inner","activity":"visible","type":"lineTangentOffsetPoint","baseLineId":"curve","basePoint":{"mode":"reference","pointId":"base"},"curveSide":"concave","distance":1},
            {"id":"angle","name":"angle","activity":"visible","type":"lineTangentOffsetPoint","baseLineId":"curve","basePoint":{"mode":"reference","pointId":"base"},"tangentAngleDeg":90,"distance":1}
        ]})).unwrap();
        let native = evaluate_document_input(input);
        assert!(native.errors.is_empty(), "{:?}", native.errors);
        let get = |id: &str| {
            native
                .computed_geometry
                .iter()
                .find(|g| g["elementId"] == id)
                .unwrap()
        };
        let line = exact_wire(&identity_free_geometry_value(get("curve")).unwrap());
        for (id, mode) in [
            ("outer", json!({"kind":"curveSide","side":"convex"})),
            ("inner", json!({"kind":"curveSide","side":"concave"})),
            ("angle", json!({"kind":"angle","angle":90})),
        ] {
            let reply=execute(&serde_json::to_vec(&json!({"version":1,"geometry":{"op":"tangentOffset","line":line,"base":[5,7.5],"distance":1,"mode":mode}})).unwrap());
            assert_eq!(reply["ok"], true, "{reply}");
            assert!(reply["geometry"].get("tangentAngleDeg").is_none());
            close(
                &reply["geometry"]["point"],
                &json!([get(id)["x"], get(id)["y"]]),
            );
        }

        // Within endpoint tolerance the vertical handle wins over interior projection.
        for (base, tangent, expected) in [
            ([0., 0.0005], 90., [-2., 0.0005]),
            ([5., 7.5], 0., [5., 9.5]),
        ] {
            let request = json!({"version":1,"geometry":{
                "op":"tangentOffset","line":line,"base":base,"distance":2,
                "mode":{"kind":"angle","angle":90,"includeTangent":true}
            }});
            let reply = execute(&serde_json::to_vec(&request).unwrap());
            assert_eq!(reply["ok"], true, "{reply}");
            close(&reply["geometry"]["point"], &json!(expected));
            close(&reply["geometry"]["tangentAngleDeg"], &json!(tangent));
        }
    }

    #[test]
    fn tangent_offset_receipt_tracks_arc_traversal_independently_of_distance() {
        let call = |geometry: Value| {
            execute(&serde_json::to_vec(&json!({"version":1,"geometry":geometry})).unwrap())
        };
        let arc = call(json!({"op":"arc","center":[0,0],"radius":10,
            "startAngle":0,"endAngle":90,"direction":"counterclockwise"}));
        let path = &arc["geometry"]["path"];
        let reverse = call(json!({"op":"reverse","path":path,"direction":"counterclockwise"}));
        assert_eq!(reverse["ok"], true, "{reverse}");
        let mut request = json!({"op":"tangentOffset","line":path,"base":[10,0],"distance":-3,
            "mode":{"kind":"angle","angle":0,"includeTangent":true}});
        for (line, distance, tangent, y) in [
            (path, -3, 90, -3),
            (&reverse["geometry"]["path"], -3, 270, 3),
            (&reverse["geometry"]["path"], 0, 270, 0),
        ] {
            request["line"] = line.clone();
            request["distance"] = json!(distance);
            let reply = call(request.clone());
            assert_eq!(reply["ok"], true, "{reply}");
            close(&reply["geometry"]["point"], &json!([10, y]));
            close(&reply["geometry"]["tangentAngleDeg"], &json!(tangent));
        }
        request["base"] = json!([11, 0]);
        assert_eq!(call(request)["ok"], false);
    }

    #[test]
    fn common_tangent_adapter_matches_drawable_native_circle_geometry() {
        for kind in ["external", "internal"] {
            for side in ["left", "right"] {
                let input: EvaluationInput=serde_json::from_value(json!({"elements":[
                    {"id":"a","name":"a","activity":"visible","type":"arcLine","centerPoint":{"mode":"coordinate","x":0,"y":0},"radius":20,"startAngleDeg":20,"endAngleDeg":40},
                    {"id":"b","name":"b","activity":"visible","type":"arcLine","centerPoint":{"mode":"coordinate","x":60,"y":0},"radius":10,"startAngleDeg":20,"endAngleDeg":40},
                    {"id":"t","name":"t","activity":"visible","type":"commonTangentLine","firstLineId":"a","secondLineId":"b","kind":kind,"side":side}
                ]})).unwrap();
                let native = evaluate_document_input(input);
                assert!(native.errors.is_empty(), "{:?}", native.errors);
                let get = |id: &str| {
                    native
                        .computed_geometry
                        .iter()
                        .find(|g| g["elementId"] == id)
                        .unwrap()
                };
                let first = exact_wire(&identity_free_geometry_value(get("a")).unwrap());
                let second = exact_wire(&identity_free_geometry_value(get("b")).unwrap());
                let reply=execute(&serde_json::to_vec(&json!({"version":1,"geometry":{"op":"commonTangent","first":first,"second":second,"kind":kind,"side":side}})).unwrap());
                assert_eq!(reply["ok"], true, "{reply}");
                let actual = &reply["geometry"];
                let expected = get("t");
                for endpoint in ["start", "end"] {
                    close(
                        &actual[endpoint],
                        &json!([expected[endpoint]["x"], expected[endpoint]["y"]]),
                    );
                }
                close(&actual["length"], &expected["length"]);
            }
        }
    }

    #[test]
    fn scalar_measurements_use_native_geometry_and_station_oracles() {
        let call = |geometry: Value| {
            execute(&serde_json::to_vec(&json!({"version":1,"geometry":geometry})).unwrap())
        };
        let scalar = |geometry: Value| {
            let reply = call(geometry);
            assert_eq!(reply["ok"], true, "{reply}");
            reply["geometry"]["value"].as_f64().unwrap()
        };
        assert_eq!(
            scalar(json!({"op":"distance","point1":[0,0],"point2":[3,4]})),
            5.0
        );
        assert_eq!(
            scalar(json!({"op":"angle","point1":[0,0],"point2":[0,-4]})),
            270.0
        );
        assert_eq!(
            scalar(json!({"op":"angle","point1":[2,2],"point2":[2,2]})),
            0.0
        );
        assert_eq!(
            call(json!({"op":"distance","point1":[-1e308,0],"point2":[1e308,0]}))["ok"],
            false
        );
        let line = json!({"kind":"line","start":{"x":0,"y":0},"end":{"x":10,"y":0},"length":10});
        assert_eq!(
            scalar(json!({"op":"pathDistance","path":line,"point1":[8,0],"point2":[2,0]})),
            6.0
        );
        assert_eq!(
            scalar(json!({"op":"tangentAngle","path":line,"point":[4,0]})),
            0.0
        );
        let off = call(json!({"op":"pathDistance","path":line,"point1":[4,0],"point2":[5,1]}));
        assert_eq!(off["error"], "evaluation-path-distance-off-source-point2");
        assert_eq!(
            call(json!({"op":"tangentAngle","path":line,"point":[5,1]}))["error"],
            "evaluation-tangent-angle-off-source"
        );
        let arc = call(json!({"op":"arc","center":[0,0],"radius":10,"startAngle":270,"endAngle":0,"direction":"counterclockwise"}))["geometry"]["path"].clone();
        let mid = [5.0 * 2.0_f64.sqrt(), -5.0 * 2.0_f64.sqrt()];
        let expected = 2.5 * std::f64::consts::PI;
        assert!(
            (scalar(json!({"op":"pathDistance","path":arc,"point1":[0,-10],"point2":mid}))
                - expected)
                .abs()
                < 1e-9
        );
        assert!((scalar(json!({"op":"tangentAngle","path":arc,"point":mid})) - 45.0).abs() < 1e-9);
    }

    #[test]
    fn on_line_adapter_matches_native_traversal_and_independent_stations() {
        let line = json!({"kind":"line","start":{"x":0,"y":0},"end":{"x":10,"y":0},"length":10});
        for (distance, from, x) in [
            (-2.0, "start", -2.0),
            (5.0, "start", 5.0),
            (12.0, "start", 12.0),
            (-2.0, "end", 12.0),
            (12.0, "end", -2.0),
        ] {
            let request = json!({"version":1,"geometry":{"op":"onLine","path":exact_wire(&line),"from":from,"placement":{"kind":"distance","value":distance}}});
            let result = execute(&serde_json::to_vec(&request).unwrap());
            assert_eq!(result["ok"], true, "{result}");
            assert_eq!(result["geometry"]["point"], json!([x, 0.0]));
            assert_eq!(
                point_at_distance_from_endpoint(&line, from, distance),
                Some((x, 0.0))
            );
        }
        let input:EvaluationInput=serde_json::from_value(json!({"elements":[
            {"id":"line","name":"line","activity":"visible","type":"line","startPoint":{"mode":"coordinate","x":-12,"y":0},"endPoint":{"mode":"coordinate","x":0,"y":0}},
            {"id":"arc","name":"arc","activity":"visible","type":"arcLine","centerPoint":{"mode":"coordinate","x":0,"y":10},"radius":10,"startAngleDeg":0,"endAngleDeg":270,"direction":"clockwise"},
            {"id":"joined","name":"joined","activity":"visible","type":"joinedPath","pathIds":["line","arc"],"closed":false}
        ]})).unwrap();
        let native = evaluate_document_input(input);
        assert!(native.errors.is_empty(), "{:?}", native.errors);
        let joined = native
            .computed_geometry
            .iter()
            .find(|g| g["elementId"] == "joined")
            .unwrap();
        let canonical = joined_result(joined, true).unwrap()["path"].clone();
        for (from, distance) in [
            ("start", 12.0 + 2.5 * std::f64::consts::PI),
            ("end", 2.5 * std::f64::consts::PI),
        ] {
            let result=execute(&serde_json::to_vec(&json!({"version":1,"geometry":{"op":"onLine","path":exact_wire(&canonical),"from":from,"placement":{"kind":"distance","value":distance.to_string()}}})).unwrap());
            assert_eq!(result["ok"], true, "{result}");
            let native = point_at_distance_from_endpoint(joined, from, distance).unwrap();
            close(&result["geometry"]["point"], &json!([native.0, native.1]));
            close(
                &result["geometry"]["point"],
                &json!([
                    5.0 * std::f64::consts::SQRT_2,
                    10.0 - 5.0 * std::f64::consts::SQRT_2
                ]),
            );
        }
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
    fn simple_endpoint_adapter_matches_legacy_document_moves() {
        let line = json!({"id":"shape","name":"shape","activity":"visible","type":"line",
            "startPoint":{"mode":"coordinate","x":0,"y":0},"endPoint":{"mode":"coordinate","x":10,"y":0}});
        let arc = |direction| {
            json!({"id":"shape","name":"shape","activity":"visible","type":"arcLine",
            "centerPoint":{"mode":"coordinate","x":0,"y":0},"radius":10,
            "startAngleDeg":0,"endAngleDeg":90,"direction":direction})
        };
        for (shape, endpoint, target, ok) in [
            (line.clone(), "start", [-2., 0.], true),
            (line.clone(), "end", [5., 0.0005], true),
            (line.clone(), "end", [5., 0.002], false),
            (line.clone(), "start", [10., 0.], false),
            (arc("counterclockwise"), "end", [-10., 0.], true),
            (arc("clockwise"), "start", [0., -10.], true),
            (arc("clockwise"), "end", [0., -10.0005], true),
            (arc("clockwise"), "end", [0., -10.002], false),
            (arc("counterclockwise"), "end", [10., 0.], false),
        ] {
            let evaluate = |elements: Vec<Value>| {
                evaluate_document_input(
                    serde_json::from_value::<EvaluationInput>(json!({"elements":elements}))
                        .unwrap(),
                )
            };
            let original = evaluate(vec![shape.clone()]);
            assert!(original.errors.is_empty(), "{:?}", original.errors);
            let source = identity_free_geometry_value(&original.computed_geometry[0]).unwrap();
            let expected = evaluate(vec![
                shape,
                json!({"id":"move","name":"move","activity":"visible","type":"extendTrim",
                "endpoint":{"lineId":"shape","endpointKey":endpoint},
                "point":{"mode":"coordinate","x":target[0],"y":target[1]}}),
            ]);
            let request = json!({"version":1,"geometry":{"op":"extendTrim","source":source,"endpoint":endpoint,"target":target}});
            let actual = execute(&serde_json::to_vec(&request).unwrap());
            assert_eq!(expected.errors.is_empty(), ok, "{:?}", expected.errors);
            assert_eq!(actual["ok"], ok, "{actual}");
            if ok {
                let geometry =
                    identity_free_geometry_value(&expected.computed_geometry[0]).unwrap();
                if geometry["kind"] == "line" {
                    let result = &actual["geometry"];
                    for (name, key) in [("start", "start"), ("end", "end")] {
                        assert_eq!(
                            result[name],
                            json!([geometry[key]["x"], geometry[key]["y"]])
                        );
                    }
                    for (name, key) in [
                        ("length", "length"),
                        ("startAngle", "startAngleDeg"),
                        ("endAngle", "endAngleDeg"),
                        ("startTangentAngle", "startTangentAngleDeg"),
                        ("endTangentAngle", "endTangentAngleDeg"),
                    ] {
                        assert_eq!(result[name], geometry[key], "{name}");
                    }
                } else {
                    assert_eq!(actual["geometry"]["path"], geometry);
                }
            }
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
