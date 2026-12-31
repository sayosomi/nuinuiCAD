use serde_json::{json, Value};

use super::bezier_feature_point_evaluator::{bezier_bulge_point_at, bezier_extreme_point_at};
use super::bezier_math::{approximate_cubic_length, Point};
use super::division_placement::DivisionPlacementKind;
use super::extract_path_interval::{extract_path_interval, ExtractBoundary};
use super::geometry_value_kernels::{
    common_tangent_geometry_kernel, coordinate_geometry_kernel, direct_arc_geometry_kernel,
    division_point_geometry_kernel, offset_point_geometry_kernel, polar_line_geometry_kernel,
    polar_point_geometry_kernel, polyline_geometry_kernel, segment_geometry_kernel,
    through_arc_geometry_kernel, StructuralPoint,
};
use super::line_copy_geometry::copied_offset_line_geometry_value;
use super::line_intersections::find_line_intersections;
use super::line_path::{geometry_length, point_at_distance_from_endpoint};
use super::line_tangent_offset_point_evaluator::tangent_offset_point_geometry_kernel;
use super::line_transform::LineTransform;
use super::offset_paths::{build_offset_line_geometry, is_line_like_geometry};
use super::offset_source_segments::{
    connect_source_segment_groups, source_end, source_segments_for_geometry, source_start,
};
use super::offset_types::{
    line_length, offset_line_endpoint_measurements_from_values, SourceSegment, EPSILON,
};
use super::scalar_expression_runtime::{
    evaluate_document_typed_expression, evaluate_document_typed_expression_with_geometry_demands,
};
use super::scalars::{
    degrees_to_radians, normalize_degrees_360, validate_typed_expression_payload,
    ScalarDocumentBindingResolver, ScalarEvaluation, ScalarType, ScalarValue,
    TypedScalarExpression,
};
use super::types::{
    EvaluationCommandError, EvaluationState, GeometryInputCollectionNode, GeometryInputTarget,
    GeometryValueEvaluationError, GeometryValueOccurrence,
};

#[derive(Default)]
pub(crate) struct EmptyBindingResolver {
    geometry_requests: super::scalars::geometry_builtin_runtime::GeometryMaterializationRequests,
}

impl ScalarDocumentBindingResolver for EmptyBindingResolver {
    fn defer_geometry_materialization(
        &self,
        demand: super::scalars::geometry_builtin_runtime::GeometryMaterializationDemand,
    ) {
        self.geometry_requests.request(demand);
    }
    fn has_geometry_materialization_demand(&self) -> bool {
        self.geometry_requests.is_pending()
    }
    fn take_geometry_materialization_demand(
        &self,
    ) -> Option<super::scalars::geometry_builtin_runtime::GeometryMaterializationDemand> {
        self.geometry_requests.take()
    }
    fn refresh_geometry_materialization_occurrence(&self, occurrence: &GeometryValueOccurrence) {
        self.geometry_requests.refresh_frame_occurrence(occurrence);
    }
    fn resolve_binding(&self, binding_id: &str, _state: &EvaluationState) -> ScalarEvaluation {
        ScalarEvaluation::Error {
            r#type: ScalarType::Number,
            issue_code: "evaluation-binding-unavailable".to_owned(),
            binding_id: Some(binding_id.to_owned()),
            context: None,
        }
    }
}

#[derive(Debug, PartialEq)]
#[allow(clippy::large_enum_variant)]
pub(crate) enum GeometryValuePoint {
    Coordinate {
        x: Box<TypedScalarExpression>,
        y: Box<TypedScalarExpression>,
    },
    Target(GeometryValueProgramTarget),
}

#[derive(Debug, PartialEq)]
pub(crate) enum GeometryValueProgramTarget {
    Resolved(Box<super::scalars::ScalarExpressionResolvedGeometryTarget>),
    CollectionIndex {
        target: Box<GeometryInputTarget>,
        geometry_type: String,
    },
}

impl GeometryValueProgramTarget {
    fn is_point(&self) -> bool {
        match self {
            Self::Resolved(target) => {
                matches!(
                    target.geometry_type,
                    super::scalars::GeometryInterfaceType::Point
                )
            }
            Self::CollectionIndex { geometry_type, .. } => geometry_type == "point",
        }
    }
}

#[derive(Debug, PartialEq)]
pub(crate) enum GeometryValuePlacement {
    Distance(Box<TypedScalarExpression>),
    Ratio(Box<TypedScalarExpression>),
}

#[derive(Debug, PartialEq)]
pub(crate) struct GeometryValueBezierIntermediate {
    pub(crate) point: Box<GeometryValuePoint>,
    pub(crate) angle_deg: Box<TypedScalarExpression>,
    pub(crate) incoming_length: Box<TypedScalarExpression>,
    pub(crate) outgoing_length: Box<TypedScalarExpression>,
}

#[derive(Debug, PartialEq)]
pub(crate) struct GeometryValueMatchArm {
    pub(crate) label: String,
    pub(crate) binder_id: Option<String>,
    pub(crate) geometry_binder_id: Option<String>,
    pub(crate) expression: Box<GeometryValueConstruction>,
}

#[derive(Debug, PartialEq)]
pub(crate) enum GeometryValueExtractBound {
    Start,
    End,
    Point(GeometryValuePoint),
}

#[derive(Debug, PartialEq)]
pub(crate) enum GeometryValueConstruction {
    None,
    Reference {
        target: GeometryValueProgramTarget,
    },
    Coalesce {
        left: Box<GeometryValueConstruction>,
        right: Box<GeometryValueConstruction>,
    },
    If {
        condition: Box<TypedScalarExpression>,
        then_branch: Box<GeometryValueConstruction>,
        else_branch: Box<GeometryValueConstruction>,
    },
    Match {
        scrutinee: Box<TypedScalarExpression>,
        arms: Vec<GeometryValueMatchArm>,
    },
    Coordinate {
        x: Box<TypedScalarExpression>,
        y: Box<TypedScalarExpression>,
    },
    OffsetPoint {
        from: Box<GeometryValuePoint>,
        dx: Box<TypedScalarExpression>,
        dy: Box<TypedScalarExpression>,
    },
    PolarPoint {
        from: Box<GeometryValuePoint>,
        angle_deg: Box<TypedScalarExpression>,
        distance: Box<TypedScalarExpression>,
    },
    Between {
        start: Box<GeometryValuePoint>,
        end: Box<GeometryValuePoint>,
        placement: GeometryValuePlacement,
    },
    OnLine {
        line: GeometryValueProgramTarget,
        endpoint_key: String,
        placement: GeometryValuePlacement,
    },
    Intersection {
        line1: GeometryValueProgramTarget,
        line2: GeometryValueProgramTarget,
        index: Box<TypedScalarExpression>,
        extensions: Box<TypedScalarExpression>,
    },
    CommonTangent {
        first: GeometryValueProgramTarget,
        second: GeometryValueProgramTarget,
        tangent_kind: Box<TypedScalarExpression>,
        side: Box<TypedScalarExpression>,
    },
    TangentOffset {
        line: GeometryValueProgramTarget,
        base: Box<GeometryValuePoint>,
        angle_deg: Option<Box<TypedScalarExpression>>,
        curve_side: Option<Box<TypedScalarExpression>>,
        distance: Box<TypedScalarExpression>,
    },
    BezierExtremePoint {
        source: GeometryValueProgramTarget,
        segment_index: Box<TypedScalarExpression>,
        direction: Box<TypedScalarExpression>,
    },
    BezierBulgePoint {
        source: GeometryValueProgramTarget,
        segment_index: Box<TypedScalarExpression>,
    },
    Segment {
        start: Box<GeometryValuePoint>,
        end: Box<GeometryValuePoint>,
    },
    PolarLine {
        start: Box<GeometryValuePoint>,
        angle_deg: Box<TypedScalarExpression>,
        length: Box<TypedScalarExpression>,
    },
    Arc {
        center: Box<GeometryValuePoint>,
        radius: Box<TypedScalarExpression>,
        start_angle_deg: Box<TypedScalarExpression>,
        end_angle_deg: Box<TypedScalarExpression>,
        direction: Box<TypedScalarExpression>,
    },
    Through {
        point1: Box<GeometryValuePoint>,
        point2: Box<GeometryValuePoint>,
        point3: Box<GeometryValuePoint>,
        start_angle_deg: Box<TypedScalarExpression>,
        end_angle_deg: Box<TypedScalarExpression>,
    },
    Bezier {
        start: Box<GeometryValuePoint>,
        end: Box<GeometryValuePoint>,
        start_angle_deg: Box<TypedScalarExpression>,
        start_length: Box<TypedScalarExpression>,
        end_angle_deg: Box<TypedScalarExpression>,
        end_length: Box<TypedScalarExpression>,
        intermediates: Vec<GeometryValueBezierIntermediate>,
    },
    Polyline {
        points: Vec<GeometryValuePoint>,
        collection: Option<Box<GeometryInputCollectionNode>>,
        closed: Box<TypedScalarExpression>,
    },
    OffsetPath {
        sources: Vec<GeometryValueProgramTarget>,
        collection: Option<Box<GeometryInputCollectionNode>>,
        distance: Box<TypedScalarExpression>,
        side: Box<TypedScalarExpression>,
        closed: Box<TypedScalarExpression>,
        suppress_trim_warnings: Box<TypedScalarExpression>,
    },
    ExtractInterval {
        source: GeometryValueProgramTarget,
        left: GeometryValueExtractBound,
        right: GeometryValueExtractBound,
    },
    JoinedPath {
        paths: Vec<GeometryValueProgramTarget>,
        collection: Option<Box<GeometryInputCollectionNode>>,
        closed: Box<TypedScalarExpression>,
    },
    TransformCopy {
        start_point: Box<GeometryValuePoint>,
        end_point: Option<Box<GeometryValuePoint>>,
        scale: Box<TypedScalarExpression>,
        angle_deg: Box<TypedScalarExpression>,
        mirror_x: Box<TypedScalarExpression>,
        source: GeometryValueProgramTarget,
    },
    MirrorCopy {
        axis1: Box<GeometryValuePoint>,
        axis2: Box<GeometryValuePoint>,
        base_lines: Vec<GeometryValueProgramTarget>,
    },
}

#[derive(Debug)]
pub(crate) struct GeometryValueProgramEntry {
    pub(crate) source_statement_id: String,
    #[allow(dead_code)] // Source identity/debug data; never a runtime position.
    pub(crate) source_statement_index: usize,
    pub(crate) declared_interface_type: String,
    pub(crate) occurrence: GeometryValueOccurrence,
    pub(crate) source_execution_position: f64,
    has_source_execution_position: bool,
    pub(crate) execution_position: f64,
    pub(crate) lazy: bool,
    pub(crate) inline_capture_binding_ids: Option<Vec<String>>,
    pub(crate) frame_owner_ids: Vec<String>,
    pub(crate) construction: GeometryValueConstruction,
}

/// A direct eager immutable occurrence participates in the document's source
/// clock, not a generated/map/carry frame's temporal clock.
pub(crate) fn ordinary_geometry_value_source_order(
    entry: &GeometryValueProgramEntry,
) -> Option<usize> {
    (!entry.lazy
        && entry.has_source_execution_position
        && entry.frame_owner_ids.is_empty()
        && entry.occurrence.mapped_member_index.is_none()
        && entry.occurrence.runtime_generation.is_none()
        && entry.source_execution_position >= 0.0)
        .then_some(entry.source_execution_position as usize)
}

/// Collect only scalar selection prerequisites of ordinary collection operands.
/// This is typed metadata, not member materialization. The canonical graph
/// intersects these IDs with the currently active branch-edge roster.
pub(crate) fn ordinary_geometry_value_collection_selector_bindings(
    entry: &GeometryValueProgramEntry,
    collections: &std::collections::HashMap<String, std::sync::Arc<GeometryInputCollectionNode>>,
) -> std::collections::HashSet<String> {
    use super::scalars::document_reference_binding_ids;
    use std::collections::HashSet;

    fn collection_controls(
        node: &GeometryInputCollectionNode,
        bindings: &mut HashSet<String>,
    ) -> bool {
        match node {
            GeometryInputCollectionNode::None | GeometryInputCollectionNode::Leaf { .. } => true,
            GeometryInputCollectionNode::If {
                condition,
                then_branch,
                else_branch,
                ..
            } => {
                bindings.extend(document_reference_binding_ids(condition));
                collection_controls(then_branch, bindings)
                    && collection_controls(else_branch, bindings)
            }
            GeometryInputCollectionNode::Match {
                scrutinee, arms, ..
            } => {
                bindings.extend(document_reference_binding_ids(scrutinee));
                arms.iter()
                    .all(|(_, branch)| collection_controls(branch, bindings))
            }
            GeometryInputCollectionNode::Coalesce {
                left_branch,
                right_branch,
            } => {
                collection_controls(left_branch, bindings)
                    && collection_controls(right_branch, bindings)
            }
            // These shapes own distinct ordered/lexical materialization paths.
            GeometryInputCollectionNode::CarryReference { .. }
            | GeometryInputCollectionNode::GeometryValueMap { .. }
            | GeometryInputCollectionNode::CapturedMatch { .. } => false,
        }
    }

    fn target_bindings(
        target: &GeometryValueProgramTarget,
        collections: &std::collections::HashMap<
            String,
            std::sync::Arc<GeometryInputCollectionNode>,
        >,
        bindings: &mut HashSet<String>,
    ) {
        let GeometryValueProgramTarget::CollectionIndex { target, .. } = target else {
            return;
        };
        let GeometryInputTarget::CollectionIndex {
            collection_value_id,
            index,
            members,
            value,
            ..
        } = target.as_ref()
        else {
            return;
        };
        let mut selected = HashSet::new();
        let node = value.as_ref().or_else(|| {
            members
                .is_empty()
                .then(|| {
                    collections
                        .get(collection_value_id)
                        .map(|node| node.as_ref())
                })
                .flatten()
        });
        if let Some(node) = node {
            if !collection_controls(node, &mut selected) {
                return;
            }
        } else if members.is_empty() {
            return;
        }
        selected.extend(document_reference_binding_ids(index));
        bindings.extend(selected);
    }

    fn point_bindings(
        point: &GeometryValuePoint,
        collections: &std::collections::HashMap<
            String,
            std::sync::Arc<GeometryInputCollectionNode>,
        >,
        bindings: &mut HashSet<String>,
    ) {
        if let GeometryValuePoint::Target(target) = point {
            target_bindings(target, collections, bindings);
        }
    }

    fn construction_bindings(
        node: &GeometryValueConstruction,
        collections: &std::collections::HashMap<
            String,
            std::sync::Arc<GeometryInputCollectionNode>,
        >,
        bindings: &mut HashSet<String>,
    ) {
        use GeometryValueConstruction::*;
        // Visit operands only, never evaluate or expand candidate collection
        // members. Controller edges are filtered by the actual graph selection.
        match node {
            Reference { target } => target_bindings(target, collections, bindings),
            Coalesce { left, right } => {
                construction_bindings(left, collections, bindings);
                construction_bindings(right, collections, bindings);
            }
            If {
                condition,
                then_branch,
                else_branch,
            } => {
                let mut selected = HashSet::new();
                construction_bindings(then_branch, collections, &mut selected);
                construction_bindings(else_branch, collections, &mut selected);
                if !selected.is_empty() {
                    selected.extend(document_reference_binding_ids(condition));
                }
                bindings.extend(selected);
            }
            Match { scrutinee, arms } => {
                let mut selected = HashSet::new();
                for arm in arms {
                    construction_bindings(&arm.expression, collections, &mut selected);
                }
                if !selected.is_empty() {
                    selected.extend(document_reference_binding_ids(scrutinee));
                }
                bindings.extend(selected);
            }
            OffsetPoint { from, .. } | PolarPoint { from, .. } => {
                point_bindings(from, collections, bindings)
            }
            Between { start, end, .. } | Segment { start, end } => {
                point_bindings(start, collections, bindings);
                point_bindings(end, collections, bindings);
            }
            OnLine { line, .. } => target_bindings(line, collections, bindings),
            Intersection { line1, line2, .. } => {
                target_bindings(line1, collections, bindings);
                target_bindings(line2, collections, bindings);
            }
            CommonTangent { first, second, .. } => {
                target_bindings(first, collections, bindings);
                target_bindings(second, collections, bindings);
            }
            TangentOffset { line, base, .. } => {
                target_bindings(line, collections, bindings);
                point_bindings(base, collections, bindings);
            }
            BezierExtremePoint { source, .. } | BezierBulgePoint { source, .. } => {
                target_bindings(source, collections, bindings)
            }
            PolarLine { start, .. } => point_bindings(start, collections, bindings),
            Arc { center, .. } => point_bindings(center, collections, bindings),
            Through {
                point1,
                point2,
                point3,
                ..
            } => {
                for point in [point1, point2, point3] {
                    point_bindings(point, collections, bindings);
                }
            }
            Bezier {
                start,
                end,
                intermediates,
                ..
            } => {
                point_bindings(start, collections, bindings);
                point_bindings(end, collections, bindings);
                for intermediate in intermediates {
                    point_bindings(&intermediate.point, collections, bindings);
                }
            }
            Polyline { points, .. } => {
                for point in points {
                    point_bindings(point, collections, bindings);
                }
            }
            OffsetPath { sources, .. } | JoinedPath { paths: sources, .. } => {
                for target in sources {
                    target_bindings(target, collections, bindings);
                }
            }
            ExtractInterval {
                source,
                left,
                right,
            } => {
                target_bindings(source, collections, bindings);
                for bound in [left, right] {
                    if let GeometryValueExtractBound::Point(point) = bound {
                        point_bindings(point, collections, bindings);
                    }
                }
            }
            TransformCopy {
                start_point,
                end_point,
                source,
                ..
            } => {
                point_bindings(start_point, collections, bindings);
                if let Some(point) = end_point {
                    point_bindings(point, collections, bindings);
                }
                target_bindings(source, collections, bindings);
            }
            MirrorCopy {
                axis1,
                axis2,
                base_lines,
            } => {
                point_bindings(axis1, collections, bindings);
                point_bindings(axis2, collections, bindings);
                for target in base_lines {
                    target_bindings(target, collections, bindings);
                }
            }
            None | Coordinate { .. } => {}
        }
    }

    let mut bindings = HashSet::new();
    if ordinary_geometry_value_source_order(entry).is_some() {
        construction_bindings(&entry.construction, collections, &mut bindings);
    }
    bindings
}

struct GeometryValueProgramEntryView<'a> {
    declared_interface_type: &'a str,
    occurrence: &'a GeometryValueOccurrence,
}

pub(crate) fn decode_geometry_value_program(
    payload: Option<&Value>,
) -> Result<Vec<GeometryValueProgramEntry>, EvaluationCommandError> {
    let Some(payload) = payload else {
        return Ok(Vec::new());
    };
    let Some(entries) = payload.as_array() else {
        return Err(invalid_payload("geometryValueProgram must be an array"));
    };
    entries
        .iter()
        .enumerate()
        .map(|(index, entry)| {
            decode_entry(entry).map_err(|error| {
                invalid_payload(&format!("geometryValueProgram entry {index}: {error}"))
            })
        })
        .collect()
}

fn invalid_payload(message: &str) -> EvaluationCommandError {
    EvaluationCommandError {
        code: "geometry-value-program-invalid".to_owned(),
        message: message.to_owned(),
    }
}

fn object<'a>(
    value: &'a Value,
    context: &str,
) -> Result<&'a serde_json::Map<String, Value>, String> {
    value
        .as_object()
        .ok_or_else(|| format!("{context} must be an object"))
}

fn string_field(
    object: &serde_json::Map<String, Value>,
    name: &str,
    context: &str,
) -> Result<String, String> {
    object
        .get(name)
        .and_then(Value::as_str)
        .filter(|value| !value.is_empty())
        .map(ToOwned::to_owned)
        .ok_or_else(|| format!("{context}.{name} must be a non-empty string"))
}

fn occurrence(value: &Value, context: &str) -> Result<GeometryValueOccurrence, String> {
    let object = object(value, context)?;
    let mapped_member_index = object
        .get("mappedMemberIndex")
        .and_then(Value::as_u64)
        .map(|value| {
            usize::try_from(value).map_err(|_| format!("{context}.mappedMemberIndex is too large"))
        })
        .transpose()?;
    let runtime_generation = object
        .get("runtimeGeneration")
        .and_then(Value::as_u64)
        .map(|value| {
            usize::try_from(value).map_err(|_| format!("{context}.runtimeGeneration is too large"))
        })
        .transpose()?;
    let instance_path = object
        .get("instancePath")
        .and_then(Value::as_array)
        .ok_or_else(|| format!("{context}.instancePath must be an array"))?
        .iter()
        .map(|item| {
            item.as_str()
                .filter(|value| !value.is_empty())
                .map(ToOwned::to_owned)
                .ok_or_else(|| format!("{context}.instancePath must contain non-empty strings"))
        })
        .collect::<Result<Vec<_>, _>>()?;
    Ok(GeometryValueOccurrence {
        source_statement_id: string_field(object, "sourceStatementId", context)?,
        instance_path,
        mapped_member_index,
        runtime_generation,
    })
}

fn decode_program_target(value: &Value) -> Result<Option<GeometryValueProgramTarget>, String> {
    if value.is_null() {
        return Ok(None);
    }
    let target_object = object(value, "geometry value program target")?;
    if target_object.get("kind").and_then(Value::as_str) == Some("geometryInputTarget") {
        if let Some(field) = target_object
            .keys()
            .find(|field| !["kind", "target", "geometryType"].contains(&field.as_str()))
        {
            return Err(format!(
                "geometry value program target.{field} is not supported"
            ));
        }
        let geometry_type = string_field(
            target_object,
            "geometryType",
            "geometry value program target",
        )?;
        if geometry_type != "point" && geometry_type != "line" && geometry_type != "path" {
            return Err("geometry value program target geometryType is unsupported".to_owned());
        }
        let target = super::line_geometry_input::decode_target(
            target_object
                .get("target")
                .ok_or_else(|| "geometry value program target is missing target".to_owned())?,
            "geometry value program indexed target",
        )
        .map_err(|error| error.message)?;
        if !matches!(target, GeometryInputTarget::CollectionIndex { .. }) {
            return Err("geometry value program target must be a collectionIndex".to_owned());
        }
        return Ok(Some(GeometryValueProgramTarget::CollectionIndex {
            target: Box::new(target),
            geometry_type,
        }));
    }
    super::scalars::decode_geometry_target_payload(value)
        .map(|target| target.map(|target| GeometryValueProgramTarget::Resolved(Box::new(target))))
        .map_err(|error| format!("{error:?}"))
}

fn decode_point(value: &Value) -> Result<GeometryValuePoint, String> {
    let object = object(value, "geometry value point")?;
    match string_field(object, "kind", "geometry value point")?.as_str() {
        "coordinate" => Ok(GeometryValuePoint::Coordinate {
            x: Box::new(
                validate_typed_expression_payload(
                    object
                        .get("x")
                        .ok_or_else(|| "geometry value coordinate is missing x".to_owned())?,
                )
                .map_err(|error| format!("{error:?}"))?,
            ),
            y: Box::new(
                validate_typed_expression_payload(
                    object
                        .get("y")
                        .ok_or_else(|| "geometry value coordinate is missing y".to_owned())?,
                )
                .map_err(|error| format!("{error:?}"))?,
            ),
        }),
        "target" => Ok(GeometryValuePoint::Target(
            decode_program_target(
                object
                    .get("target")
                    .ok_or_else(|| "geometry value target is missing target".to_owned())?,
            )
            .map_err(|error| format!("{error:?}"))?
            .ok_or_else(|| "geometry value target cannot be null".to_owned())?,
        )),
        kind => Err(format!("unsupported geometry value point kind {kind}")),
    }
}

fn decode_extract_bound(value: &Value) -> Result<GeometryValueExtractBound, String> {
    match value.as_str() {
        Some("start") => Ok(GeometryValueExtractBound::Start),
        Some("end") => Ok(GeometryValueExtractBound::End),
        Some(_) => Err("extract interval bound must be start, end or a point target".to_owned()),
        None => decode_point(value).map(GeometryValueExtractBound::Point),
    }
}

fn decode_nested_construction(value: &Value) -> Result<GeometryValueConstruction, String> {
    let wrapped = json!({
        "sourceStatementId": "nested-geometry-value",
        "sourceStatementIndex": 0,
        "declaredInterfaceType": "point",
        "occurrence": { "sourceStatementId": "nested-geometry-value", "instancePath": [] },
        "executionPosition": 0.0,
        "construction": value
    });
    decode_entry(&wrapped).map(|entry| entry.construction)
}

pub(crate) fn decode_geometry_value_construction_payload(
    value: &Value,
) -> Result<GeometryValueConstruction, String> {
    decode_nested_construction(value)
}

pub(crate) fn decode_geometry_value_occurrence_payload(
    value: &Value,
) -> Result<GeometryValueOccurrence, String> {
    occurrence(value, "geometry carry construction occurrence")
}

fn decode_typed_field(
    object: &serde_json::Map<String, Value>,
    name: &str,
    context: &str,
) -> Result<TypedScalarExpression, String> {
    validate_typed_expression_payload(
        object
            .get(name)
            .ok_or_else(|| format!("{context} is missing {name}"))?,
    )
    .map_err(|error| format!("{error:?}"))
}

fn decode_optional_typed_field(
    object: &serde_json::Map<String, Value>,
    name: &str,
    _context: &str,
) -> Result<Option<TypedScalarExpression>, String> {
    let Some(value) = object.get(name) else {
        return Ok(None);
    };
    if value.is_null() {
        return Ok(None);
    }
    validate_typed_expression_payload(value)
        .map(Some)
        .map_err(|error| format!("{error:?}"))
}

fn decode_program_collection(
    value: Option<&Value>,
) -> Result<Option<Box<GeometryInputCollectionNode>>, String> {
    value
        .map(|value| {
            match super::line_geometry_input::decode_target(value, "geometry value collection") {
                Ok(GeometryInputTarget::CollectionValue { value, .. }) => Ok(Box::new(value)),
                Ok(_) => {
                    Err("geometry value collection must be a collectionValue target".to_owned())
                }
                Err(error) => Err(format!("{error:?}")),
            }
        })
        .transpose()
}

fn decode_target_list(
    construction_object: &serde_json::Map<String, Value>,
    name: &str,
    context: &str,
) -> Result<Vec<GeometryValueProgramTarget>, String> {
    construction_object
        .get(name)
        .and_then(Value::as_array)
        .ok_or_else(|| format!("{context} is missing {name}"))?
        .iter()
        .enumerate()
        .map(|(index, source)| {
            let target_payload = source
                .as_object()
                .and_then(|object| object.get("target"))
                .unwrap_or(source);
            decode_program_target(target_payload)
                .map_err(|error| format!("{context} {name} source {index}: {error:?}"))?
                .ok_or_else(|| format!("{context} {name} source {index} cannot be null"))
        })
        .collect()
}

fn decode_placement(
    construction_object: &serde_json::Map<String, Value>,
    context: &str,
) -> Result<GeometryValuePlacement, String> {
    let placement = object(
        construction_object
            .get("placement")
            .ok_or_else(|| format!("{context} is missing placement"))?,
        context,
    )?;
    let kind = string_field(placement, "kind", &format!("{context} placement"))?;
    let value = Box::new(decode_typed_field(
        placement,
        "value",
        &format!("{context} placement"),
    )?);
    match kind.as_str() {
        "distance" => Ok(GeometryValuePlacement::Distance(value)),
        "ratio" => Ok(GeometryValuePlacement::Ratio(value)),
        _ => Err(format!("{context} placement kind {kind} is unsupported")),
    }
}

fn decode_entry(value: &Value) -> Result<GeometryValueProgramEntry, String> {
    let entry_object = object(value, "geometry value program entry")?;
    let source_statement_id = string_field(
        entry_object,
        "sourceStatementId",
        "geometry value program entry",
    )?;
    let source_statement_index = entry_object
        .get("sourceStatementIndex")
        .and_then(Value::as_u64)
        .and_then(|value| usize::try_from(value).ok())
        .ok_or_else(|| {
            "geometry value program entry sourceStatementIndex must be a non-negative integer"
                .to_owned()
        })?;
    let declared_interface_type = string_field(
        entry_object,
        "declaredInterfaceType",
        "geometry value program entry",
    )?;
    if !matches!(declared_interface_type.as_str(), "point" | "line" | "path") {
        return Err("geometry value program entry declaredInterfaceType is unsupported".to_owned());
    }
    let execution_position = entry_object
        .get("executionPosition")
        .and_then(Value::as_f64)
        .filter(|value| value.is_finite())
        .ok_or_else(|| {
            "geometry value program entry executionPosition must be finite".to_owned()
        })?;
    let authored_source_execution_position = entry_object
        .get("sourceExecutionPosition")
        .and_then(Value::as_f64)
        .filter(|value| value.is_finite());
    let source_execution_position =
        authored_source_execution_position.unwrap_or(execution_position);
    let lazy = entry_object
        .get("lazy")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let inline_capture_binding_ids = entry_object
        .get("inlineCaptureBindingIds")
        .map(|ids| {
            if !lazy {
                return Err("inline geometry operand must be lazy");
            }
            ids.as_array()
                .ok_or("inlineCaptureBindingIds must be an array")?
                .iter()
                .map(|id| {
                    id.as_str()
                        .filter(|id| !id.is_empty())
                        .map(str::to_owned)
                        .ok_or("inline capture id must be nonempty")
                })
                .collect::<Result<Vec<_>, _>>()
        })
        .transpose()?;
    let frame_owner_ids = entry_object
        .get("frameOwnerIds")
        .map(|owners| {
            owners
                .as_array()
                .ok_or("geometry value program frameOwnerIds must be an array")?
                .iter()
                .map(|owner| {
                    owner
                        .as_str()
                        .filter(|owner| !owner.is_empty())
                        .map(str::to_owned)
                        .ok_or(
                            "geometry value program frameOwnerIds must contain non-empty strings",
                        )
                })
                .collect::<Result<Vec<_>, _>>()
        })
        .transpose()?
        .unwrap_or_default();
    let occurrence = occurrence(
        entry_object
            .get("occurrence")
            .ok_or_else(|| "geometry value program entry is missing occurrence".to_owned())?,
        "geometry value program entry occurrence",
    )?;
    if occurrence.source_statement_id != source_statement_id {
        return Err(
            "geometry value program entry occurrence must use its sourceStatementId".to_owned(),
        );
    }
    let construction_object = object(
        entry_object
            .get("construction")
            .ok_or_else(|| "geometry value program entry is missing construction".to_owned())?,
        "geometry value construction",
    )?;
    let construction =
        match string_field(construction_object, "kind", "geometry value construction")?.as_str() {
            "none" => GeometryValueConstruction::None,
            "reference" => GeometryValueConstruction::Reference {
                target: decode_program_target(
                    construction_object
                        .get("target")
                        .ok_or_else(|| "geometry value reference is missing target".to_owned())?,
                )
                .map_err(|error| format!("{error:?}"))?
                .ok_or_else(|| "geometry value reference target cannot be null".to_owned())?,
            },
            "coalesce" => GeometryValueConstruction::Coalesce {
                left: Box::new(decode_nested_construction(
                    construction_object
                        .get("left")
                        .ok_or_else(|| "geometry value coalesce is missing left".to_owned())?,
                )?),
                right: Box::new(decode_nested_construction(
                    construction_object
                        .get("right")
                        .ok_or_else(|| "geometry value coalesce is missing right".to_owned())?,
                )?),
            },
            "if" => GeometryValueConstruction::If {
                condition: Box::new(decode_typed_field(
                    construction_object,
                    "condition",
                    "geometry value if",
                )?),
                then_branch: Box::new(decode_nested_construction(
                    construction_object
                        .get("thenBranch")
                        .ok_or_else(|| "geometry value if is missing thenBranch".to_owned())?,
                )?),
                else_branch: Box::new(decode_nested_construction(
                    construction_object
                        .get("elseBranch")
                        .ok_or_else(|| "geometry value if is missing elseBranch".to_owned())?,
                )?),
            },
            "match" => {
                let arms = construction_object
                    .get("arms")
                    .and_then(Value::as_array)
                    .ok_or_else(|| "geometry value match is missing arms".to_owned())?
                    .iter()
                    .enumerate()
                    .map(|(index, arm)| {
                        let arm_object = object(arm, "geometry value match arm")?;
                        let label = string_field(
                            arm_object,
                            "label",
                            &format!("geometry value match arm {index}"),
                        )?;
                        let expression = decode_nested_construction(
                            arm_object.get("expression").ok_or_else(|| {
                                format!("geometry value match arm {index} is missing expression")
                            })?,
                        )?;
                        let binder_id = match arm_object.get("binderId") {
                            None => None,
                            Some(Value::String(id)) if !id.is_empty() && label == "some" => {
                                Some(id.clone())
                            }
                            _ => {
                                return Err(
                                    "geometry value match arm has an invalid binder".to_owned()
                                )
                            }
                        };
                        let geometry_binder_id = match arm_object.get("geometryBinderId") {
                            None => None,
                            Some(Value::String(id))
                                if !id.is_empty() && label == "some" && binder_id.is_none() =>
                            {
                                Some(id.clone())
                            }
                            _ => {
                                return Err(
                                    "geometry value match arm has an invalid geometry binder"
                                        .to_owned(),
                                )
                            }
                        };
                        Ok(GeometryValueMatchArm {
                            label,
                            binder_id,
                            geometry_binder_id,
                            expression: Box::new(expression),
                        })
                    })
                    .collect::<Result<Vec<_>, String>>()?;
                GeometryValueConstruction::Match {
                    scrutinee: Box::new(decode_typed_field(
                        construction_object,
                        "scrutinee",
                        "geometry value match",
                    )?),
                    arms,
                }
            }
            "coordinate" => GeometryValueConstruction::Coordinate {
                x: Box::new(
                    validate_typed_expression_payload(
                        construction_object
                            .get("x")
                            .ok_or_else(|| "geometry value coordinate is missing x".to_owned())?,
                    )
                    .map_err(|error| format!("{error:?}"))?,
                ),
                y: Box::new(
                    validate_typed_expression_payload(
                        construction_object
                            .get("y")
                            .ok_or_else(|| "geometry value coordinate is missing y".to_owned())?,
                    )
                    .map_err(|error| format!("{error:?}"))?,
                ),
            },
            "offsetPoint" => GeometryValueConstruction::OffsetPoint {
                from: Box::new(decode_point(construction_object.get("from").ok_or_else(
                    || "geometry value offsetPoint is missing from".to_owned(),
                )?)?),
                dx: Box::new(decode_typed_field(
                    construction_object,
                    "dx",
                    "geometry value offsetPoint",
                )?),
                dy: Box::new(decode_typed_field(
                    construction_object,
                    "dy",
                    "geometry value offsetPoint",
                )?),
            },
            "polarPoint" => GeometryValueConstruction::PolarPoint {
                from: Box::new(decode_point(construction_object.get("from").ok_or_else(
                    || "geometry value polarPoint is missing from".to_owned(),
                )?)?),
                angle_deg: Box::new(decode_typed_field(
                    construction_object,
                    "angleDeg",
                    "geometry value polarPoint",
                )?),
                distance: Box::new(decode_typed_field(
                    construction_object,
                    "distance",
                    "geometry value polarPoint",
                )?),
            },
            "between" => GeometryValueConstruction::Between {
                start: Box::new(decode_point(
                    construction_object
                        .get("start")
                        .ok_or_else(|| "geometry value between is missing start".to_owned())?,
                )?),
                end: Box::new(decode_point(
                    construction_object
                        .get("end")
                        .ok_or_else(|| "geometry value between is missing end".to_owned())?,
                )?),
                placement: decode_placement(construction_object, "geometry value between")?,
            },
            "onLine" => {
                let endpoint_key =
                    string_field(construction_object, "endpointKey", "geometry value onLine")?;
                if endpoint_key != "start" && endpoint_key != "end" {
                    return Err("geometry value onLine endpointKey must be start or end".to_owned());
                }
                let line_object = object(
                    construction_object
                        .get("line")
                        .ok_or_else(|| "geometry value onLine is missing line".to_owned())?,
                    "geometry value onLine line",
                )?;
                if string_field(line_object, "kind", "geometry value onLine line")? != "target" {
                    return Err("geometry value onLine line must be a target".to_owned());
                }
                GeometryValueConstruction::OnLine {
                    line: decode_program_target(line_object.get("target").ok_or_else(|| {
                        "geometry value onLine line is missing target".to_owned()
                    })?)
                    .map_err(|error| format!("{error:?}"))?
                    .ok_or_else(|| "geometry value onLine line cannot be null".to_owned())?,
                    endpoint_key,
                    placement: decode_placement(construction_object, "geometry value onLine")?,
                }
            }
            "intersection" => GeometryValueConstruction::Intersection {
                line1: decode_program_target(
                    construction_object
                        .get("line1")
                        .and_then(|value| value.get("target"))
                        .ok_or_else(|| {
                            "geometry value intersection is missing line1 target".to_owned()
                        })?,
                )
                .map_err(|error| format!("{error:?}"))?
                .ok_or_else(|| "geometry value intersection line1 cannot be null".to_owned())?,
                line2: decode_program_target(
                    construction_object
                        .get("line2")
                        .and_then(|value| value.get("target"))
                        .ok_or_else(|| {
                            "geometry value intersection is missing line2 target".to_owned()
                        })?,
                )
                .map_err(|error| format!("{error:?}"))?
                .ok_or_else(|| "geometry value intersection line2 cannot be null".to_owned())?,
                index: Box::new(decode_typed_field(
                    construction_object,
                    "index",
                    "geometry value intersection",
                )?),
                extensions: Box::new(decode_typed_field(
                    construction_object,
                    "extensions",
                    "geometry value intersection",
                )?),
            },
            "commonTangent" => {
                let target = |name: &str| -> Result<GeometryValueProgramTarget, String> {
                    let target_object = object(
                        construction_object.get(name).ok_or_else(|| {
                            format!("geometry value commonTangent is missing {name}")
                        })?,
                        &format!("geometry value commonTangent {name}"),
                    )?;
                    if string_field(
                        target_object,
                        "kind",
                        &format!("geometry value commonTangent {name}"),
                    )? != "target"
                    {
                        return Err(format!(
                            "geometry value commonTangent {name} must be a target"
                        ));
                    }
                    decode_program_target(target_object.get("target").ok_or_else(|| {
                        format!("geometry value commonTangent {name} is missing target")
                    })?)
                    .map_err(|error| format!("{error:?}"))?
                    .ok_or_else(|| format!("geometry value commonTangent {name} cannot be null"))
                };
                GeometryValueConstruction::CommonTangent {
                    first: target("first")?,
                    second: target("second")?,
                    tangent_kind: Box::new(decode_typed_field(
                        construction_object,
                        "tangentKind",
                        "geometry value commonTangent",
                    )?),
                    side: Box::new(decode_typed_field(
                        construction_object,
                        "side",
                        "geometry value commonTangent",
                    )?),
                }
            }
            "tangentOffset" => {
                let line_object = object(
                    construction_object
                        .get("line")
                        .ok_or_else(|| "geometry value tangentOffset is missing line".to_owned())?,
                    "geometry value tangentOffset line",
                )?;
                if string_field(line_object, "kind", "geometry value tangentOffset line")?
                    != "target"
                {
                    return Err("geometry value tangentOffset line must be a target".to_owned());
                }
                GeometryValueConstruction::TangentOffset {
                    line: decode_program_target(line_object.get("target").ok_or_else(|| {
                        "geometry value tangentOffset line is missing target".to_owned()
                    })?)
                    .map_err(|error| format!("{error:?}"))?
                    .ok_or_else(|| "geometry value tangentOffset line cannot be null".to_owned())?,
                    base: Box::new(decode_point(construction_object.get("base").ok_or_else(
                        || "geometry value tangentOffset is missing base".to_owned(),
                    )?)?),
                    angle_deg: decode_optional_typed_field(
                        construction_object,
                        "angleDeg",
                        "geometry value tangentOffset",
                    )?
                    .map(Box::new),
                    curve_side: decode_optional_typed_field(
                        construction_object,
                        "curveSide",
                        "geometry value tangentOffset",
                    )?
                    .map(Box::new),
                    distance: Box::new(decode_typed_field(
                        construction_object,
                        "distance",
                        "geometry value tangentOffset",
                    )?),
                }
            }
            "bezierExtremePoint" => {
                let source_object = object(
                    construction_object.get("source").ok_or_else(|| {
                        "geometry value bezierExtremePoint is missing source".to_owned()
                    })?,
                    "geometry value bezierExtremePoint source",
                )?;
                if string_field(
                    source_object,
                    "kind",
                    "geometry value bezierExtremePoint source",
                )? != "target"
                {
                    return Err(
                        "geometry value bezierExtremePoint source must be a target".to_owned()
                    );
                }
                GeometryValueConstruction::BezierExtremePoint {
                    source: decode_program_target(source_object.get("target").ok_or_else(
                        || "geometry value bezierExtremePoint source is missing target".to_owned(),
                    )?)
                    .map_err(|error| format!("{error:?}"))?
                    .ok_or_else(|| {
                        "geometry value bezierExtremePoint source cannot be null".to_owned()
                    })?,
                    segment_index: Box::new(decode_typed_field(
                        construction_object,
                        "segmentIndex",
                        "geometry value bezierExtremePoint",
                    )?),
                    direction: Box::new(decode_typed_field(
                        construction_object,
                        "direction",
                        "geometry value bezierExtremePoint",
                    )?),
                }
            }
            "bezierBulgePoint" => {
                let source_object = object(
                    construction_object.get("source").ok_or_else(|| {
                        "geometry value bezierBulgePoint is missing source".to_owned()
                    })?,
                    "geometry value bezierBulgePoint source",
                )?;
                if string_field(
                    source_object,
                    "kind",
                    "geometry value bezierBulgePoint source",
                )? != "target"
                {
                    return Err(
                        "geometry value bezierBulgePoint source must be a target".to_owned()
                    );
                }
                GeometryValueConstruction::BezierBulgePoint {
                    source: decode_program_target(source_object.get("target").ok_or_else(
                        || "geometry value bezierBulgePoint source is missing target".to_owned(),
                    )?)
                    .map_err(|error| format!("{error:?}"))?
                    .ok_or_else(|| {
                        "geometry value bezierBulgePoint source cannot be null".to_owned()
                    })?,
                    segment_index: Box::new(decode_typed_field(
                        construction_object,
                        "segmentIndex",
                        "geometry value bezierBulgePoint",
                    )?),
                }
            }
            "segment" => GeometryValueConstruction::Segment {
                start: Box::new(decode_point(
                    construction_object
                        .get("start")
                        .ok_or_else(|| "geometry value segment is missing start".to_owned())?,
                )?),
                end: Box::new(decode_point(
                    construction_object
                        .get("end")
                        .ok_or_else(|| "geometry value segment is missing end".to_owned())?,
                )?),
            },
            "polarLine" => GeometryValueConstruction::PolarLine {
                start: Box::new(decode_point(construction_object.get("start").ok_or_else(
                    || "geometry value polarLine is missing start".to_owned(),
                )?)?),
                angle_deg: Box::new(decode_typed_field(
                    construction_object,
                    "angleDeg",
                    "geometry value polarLine",
                )?),
                length: Box::new(decode_typed_field(
                    construction_object,
                    "length",
                    "geometry value polarLine",
                )?),
            },
            "arc" => GeometryValueConstruction::Arc {
                center: Box::new(decode_point(
                    construction_object
                        .get("center")
                        .ok_or_else(|| "geometry value arc is missing center".to_owned())?,
                )?),
                radius: Box::new(
                    validate_typed_expression_payload(
                        construction_object
                            .get("radius")
                            .ok_or_else(|| "geometry value arc is missing radius".to_owned())?,
                    )
                    .map_err(|error| format!("{error:?}"))?,
                ),
                start_angle_deg: Box::new(
                    validate_typed_expression_payload(
                        construction_object.get("startAngleDeg").ok_or_else(|| {
                            "geometry value arc is missing startAngleDeg".to_owned()
                        })?,
                    )
                    .map_err(|error| format!("{error:?}"))?,
                ),
                end_angle_deg: Box::new(
                    validate_typed_expression_payload(
                        construction_object.get("endAngleDeg").ok_or_else(|| {
                            "geometry value arc is missing endAngleDeg".to_owned()
                        })?,
                    )
                    .map_err(|error| format!("{error:?}"))?,
                ),
                direction: Box::new(
                    validate_typed_expression_payload(
                        construction_object
                            .get("direction")
                            .ok_or_else(|| "geometry value arc is missing direction".to_owned())?,
                    )
                    .map_err(|error| format!("{error:?}"))?,
                ),
            },
            "through" => GeometryValueConstruction::Through {
                point1: Box::new(decode_point(
                    construction_object
                        .get("point1")
                        .ok_or_else(|| "geometry value through is missing point1".to_owned())?,
                )?),
                point2: Box::new(decode_point(
                    construction_object
                        .get("point2")
                        .ok_or_else(|| "geometry value through is missing point2".to_owned())?,
                )?),
                point3: Box::new(decode_point(
                    construction_object
                        .get("point3")
                        .ok_or_else(|| "geometry value through is missing point3".to_owned())?,
                )?),
                start_angle_deg: Box::new(
                    validate_typed_expression_payload(
                        construction_object.get("startAngleDeg").ok_or_else(|| {
                            "geometry value through is missing startAngleDeg".to_owned()
                        })?,
                    )
                    .map_err(|error| format!("{error:?}"))?,
                ),
                end_angle_deg: Box::new(
                    validate_typed_expression_payload(
                        construction_object.get("endAngleDeg").ok_or_else(|| {
                            "geometry value through is missing endAngleDeg".to_owned()
                        })?,
                    )
                    .map_err(|error| format!("{error:?}"))?,
                ),
            },
            "bezier" => {
                let intermediates = construction_object
                    .get("intermediates")
                    .and_then(Value::as_array)
                    .ok_or_else(|| "geometry value bezier is missing intermediates".to_owned())?
                    .iter()
                    .enumerate()
                    .map(|(index, value)| {
                        let intermediate = object(value, "geometry value bezier intermediate")?;
                        Ok(GeometryValueBezierIntermediate {
                            point: Box::new(decode_point(intermediate.get("point").ok_or_else(
                                || {
                                    format!(
                                    "geometry value bezier intermediate {index} is missing point"
                                )
                                },
                            )?)?),
                            angle_deg: Box::new(decode_typed_field(
                                intermediate,
                                "angleDeg",
                                "geometry value bezier intermediate",
                            )?),
                            incoming_length: Box::new(decode_typed_field(
                                intermediate,
                                "incomingLength",
                                "geometry value bezier intermediate",
                            )?),
                            outgoing_length: Box::new(decode_typed_field(
                                intermediate,
                                "outgoingLength",
                                "geometry value bezier intermediate",
                            )?),
                        })
                    })
                    .collect::<Result<Vec<_>, String>>()?;
                GeometryValueConstruction::Bezier {
                    start: Box::new(decode_point(
                        construction_object
                            .get("start")
                            .ok_or_else(|| "geometry value bezier is missing start".to_owned())?,
                    )?),
                    end: Box::new(decode_point(
                        construction_object
                            .get("end")
                            .ok_or_else(|| "geometry value bezier is missing end".to_owned())?,
                    )?),
                    start_angle_deg: Box::new(decode_typed_field(
                        construction_object,
                        "startAngleDeg",
                        "geometry value bezier",
                    )?),
                    start_length: Box::new(decode_typed_field(
                        construction_object,
                        "startLength",
                        "geometry value bezier",
                    )?),
                    end_angle_deg: Box::new(decode_typed_field(
                        construction_object,
                        "endAngleDeg",
                        "geometry value bezier",
                    )?),
                    end_length: Box::new(decode_typed_field(
                        construction_object,
                        "endLength",
                        "geometry value bezier",
                    )?),
                    intermediates,
                }
            }
            "polyline" => GeometryValueConstruction::Polyline {
                collection: decode_program_collection(construction_object.get("collection"))?,
                points: construction_object
                    .get("points")
                    .and_then(Value::as_array)
                    .ok_or_else(|| "geometry value polyline is missing points".to_owned())?
                    .iter()
                    .map(decode_point)
                    .collect::<Result<Vec<_>, _>>()?,
                closed: Box::new(decode_typed_field(
                    construction_object,
                    "closed",
                    "geometry value polyline",
                )?),
            },
            "transformCopy" => GeometryValueConstruction::TransformCopy {
                start_point: Box::new(decode_point(
                    construction_object.get("startPoint").ok_or_else(|| {
                        "geometry value transformCopy is missing startPoint".to_owned()
                    })?,
                )?),
                end_point: construction_object
                    .get("endPoint")
                    .filter(|point| !point.is_null())
                    .map(decode_point)
                    .transpose()?
                    .map(Box::new),
                scale: Box::new(decode_typed_field(
                    construction_object,
                    "scale",
                    "geometry value transformCopy",
                )?),
                angle_deg: Box::new(decode_typed_field(
                    construction_object,
                    "angleDeg",
                    "geometry value transformCopy",
                )?),
                mirror_x: Box::new(decode_typed_field(
                    construction_object,
                    "mirrorX",
                    "geometry value transformCopy",
                )?),
                source: decode_program_target(
                    construction_object
                        .get("source")
                        .and_then(|source| source.get("target"))
                        .ok_or("transformCopy is missing source target")?,
                )?
                .ok_or("transformCopy source target is null")?,
            },
            "mirrorCopy" => GeometryValueConstruction::MirrorCopy {
                axis1: Box::new(decode_point(construction_object.get("axis1").ok_or_else(
                    || "geometry value mirrorCopy is missing axis1".to_owned(),
                )?)?),
                axis2: Box::new(decode_point(construction_object.get("axis2").ok_or_else(
                    || "geometry value mirrorCopy is missing axis2".to_owned(),
                )?)?),
                base_lines: decode_target_list(
                    construction_object,
                    "baseLines",
                    "geometry value mirrorCopy",
                )?,
            },
            "offsetPath" => GeometryValueConstruction::OffsetPath {
                collection: decode_program_collection(construction_object.get("collection"))?,
                sources: construction_object
                    .get("sources")
                    .and_then(Value::as_array)
                    .ok_or_else(|| "geometry value offsetPath is missing sources".to_owned())?
                    .iter()
                    .enumerate()
                    .map(|(index, source)| {
                        let target_payload = source
                            .as_object()
                            .and_then(|object| object.get("target"))
                            .unwrap_or(source);
                        decode_program_target(target_payload)
                            .map_err(|error| {
                                format!("geometry value offsetPath source {index}: {error:?}")
                            })?
                            .ok_or_else(|| {
                                format!("geometry value offsetPath source {index} cannot be null")
                            })
                    })
                    .collect::<Result<Vec<_>, _>>()?,
                distance: Box::new(decode_typed_field(
                    construction_object,
                    "distance",
                    "geometry value offsetPath",
                )?),
                side: Box::new(decode_typed_field(
                    construction_object,
                    "side",
                    "geometry value offsetPath",
                )?),
                closed: Box::new(decode_typed_field(
                    construction_object,
                    "closed",
                    "geometry value offsetPath",
                )?),
                suppress_trim_warnings: Box::new(decode_typed_field(
                    construction_object,
                    "suppressTrimWarnings",
                    "geometry value offsetPath",
                )?),
            },
            "extractInterval" => GeometryValueConstruction::ExtractInterval {
                source: decode_program_target(
                    construction_object
                        .get("source")
                        .and_then(|s| s.get("target"))
                        .ok_or("extract interval is missing source target")?,
                )?
                .ok_or("extract interval source target is null")?,
                left: decode_extract_bound(
                    construction_object
                        .get("left")
                        .ok_or("extract interval is missing left bound")?,
                )?,
                right: decode_extract_bound(
                    construction_object
                        .get("right")
                        .ok_or("extract interval is missing right bound")?,
                )?,
            },
            "joinedPath" => GeometryValueConstruction::JoinedPath {
                collection: decode_program_collection(construction_object.get("collection"))?,
                paths: decode_target_list(
                    construction_object,
                    "paths",
                    "geometry value joinedPath",
                )?,
                closed: Box::new(decode_typed_field(
                    construction_object,
                    "closed",
                    "geometry value joinedPath",
                )?),
            },
            kind => {
                return Err(format!(
                    "unsupported geometry value construction kind {kind}"
                ));
            }
        };
    Ok(GeometryValueProgramEntry {
        source_statement_id,
        source_statement_index,
        declared_interface_type,
        occurrence,
        source_execution_position,
        has_source_execution_position: authored_source_execution_position.is_some(),
        execution_position,
        lazy,
        inline_capture_binding_ids,
        frame_owner_ids,
        construction,
    })
}

pub(crate) fn decode_geometry_value_node(
    value: &Value,
) -> Result<GeometryValueConstruction, String> {
    decode_nested_construction(value)
}

fn segment_json(start: (f64, f64), end: (f64, f64)) -> Value {
    let structural = segment_geometry_kernel(
        StructuralPoint {
            x: start.0,
            y: start.1,
        },
        StructuralPoint { x: end.0, y: end.1 },
    );
    json!({
        "kind": "line",
        "start": {"x": structural.start.x, "y": structural.start.y},
        "end": {"x": structural.end.x, "y": structural.end.y},
        "length": structural.length,
        "startAngleDeg": structural.start_angle_deg,
        "endAngleDeg": structural.end_angle_deg,
        "startTangentAngleDeg": structural.start_tangent_angle_deg,
        "endTangentAngleDeg": structural.end_tangent_angle_deg
    })
}

fn number_expression(
    expression: &TypedScalarExpression,
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &mut EvaluationState,
    source_order: f64,
) -> Option<f64> {
    match evaluate_document_typed_expression_with_geometry_demands(
        expression,
        resolver,
        state,
        Some(source_order),
        None,
    ) {
        ScalarEvaluation::Ok {
            r#type: ScalarType::Number,
            value: ScalarValue::Number(value),
        } => Some(value),
        _ => None,
    }
}

fn boolean_expression(
    expression: &TypedScalarExpression,
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &mut EvaluationState,
    source_order: f64,
) -> Option<bool> {
    match evaluate_document_typed_expression_with_geometry_demands(
        expression,
        resolver,
        state,
        Some(source_order),
        None,
    ) {
        ScalarEvaluation::Ok {
            r#type: ScalarType::Boolean,
            value: ScalarValue::Boolean(value),
        } => Some(value),
        _ => None,
    }
}

fn choice_expression(
    expression: &TypedScalarExpression,
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &mut EvaluationState,
    source_order: f64,
) -> Option<String> {
    match evaluate_document_typed_expression_with_geometry_demands(
        expression,
        resolver,
        state,
        Some(source_order),
        None,
    ) {
        ScalarEvaluation::Ok {
            r#type: ScalarType::Choice { .. },
            value: ScalarValue::Choice { value, .. },
        } if value == "counterclockwise" || value == "clockwise" => Some(value),
        _ => None,
    }
}

fn tangent_kind_expression(
    expression: &TypedScalarExpression,
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &mut EvaluationState,
    source_order: f64,
) -> Option<String> {
    match evaluate_document_typed_expression_with_geometry_demands(
        expression,
        resolver,
        state,
        Some(source_order),
        None,
    ) {
        ScalarEvaluation::Ok {
            r#type: ScalarType::Choice { .. },
            value: ScalarValue::Choice { value, .. },
        } if value == "external" || value == "internal" => Some(value),
        _ => None,
    }
}

fn curve_side_expression(
    expression: &TypedScalarExpression,
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &mut EvaluationState,
    source_order: f64,
) -> Option<String> {
    match evaluate_document_typed_expression_with_geometry_demands(
        expression,
        resolver,
        state,
        Some(source_order),
        None,
    ) {
        ScalarEvaluation::Ok {
            r#type: ScalarType::Choice { .. },
            value: ScalarValue::Choice { value, .. },
        } if value == "convex" || value == "concave" => Some(value),
        _ => None,
    }
}

fn side_expression(
    expression: &TypedScalarExpression,
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &mut EvaluationState,
    source_order: f64,
) -> Option<String> {
    match evaluate_document_typed_expression_with_geometry_demands(
        expression,
        resolver,
        state,
        Some(source_order),
        None,
    ) {
        ScalarEvaluation::Ok {
            r#type: ScalarType::Choice { .. },
            value: ScalarValue::Choice { value, .. },
        } if value == "left" || value == "right" => Some(value),
        _ => None,
    }
}

fn target_point(
    target: &GeometryValueProgramTarget,
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &mut EvaluationState,
    source_order: f64,
) -> Option<(f64, f64)> {
    let GeometryValueProgramTarget::Resolved(target) = target else {
        let GeometryValueProgramTarget::CollectionIndex { target, .. } = target else {
            return None;
        };
        let selected =
            super::line_geometry_input::materialize_geometry_input_target_for_geometry_value(
                target,
                resolver,
                state,
                source_order,
            )
            .ok()?;
        return point_from_input_target(&selected, state, None, None);
    };
    if target.for_group_template_element_id.is_some() || target.loop_member.is_some() {
        let geometry = super::scalar_expression_runtime::resolve_for_group_geometry_carry_target(
            state,
            resolver,
            source_order,
            target,
        )
        .ok()?;
        let value = super::scalars::geometry_builtin_runtime::geometry_builtin_runtime_target_value(
            &geometry,
        );
        return point_from_geometry_value(&value, None, state);
    }
    if let Some(binder_id) = &target.geometry_value_binder_id {
        if let Some(GeometryInputTarget::GeometryValue { occurrence, .. }) =
            state.geometry_value_binders.get(binder_id)
        {
            let occurrence = occurrence.clone();
            super::scalar_expression_runtime::materialize_reached_geometry_value(
                state,
                resolver,
                &occurrence,
                source_order,
            );
        }
        let source = state.geometry_value_binders.get(binder_id)?;
        return point_from_input_target(
            source,
            state,
            target.point_key.as_deref(),
            target.stage_path.as_deref(),
        );
    }
    if let Some(occurrence) = &target.geometry_value_occurrence {
        super::scalar_expression_runtime::materialize_reached_geometry_value(
            state,
            resolver,
            occurrence,
            source_order,
        );
        let geometry = state.read_geometry_value(occurrence)?;
        return point_from_geometry_value(geometry, target.point_key.as_deref(), state);
    }
    let geometry = super::selected_transformation_geometry(
        state,
        &target.statement_id,
        target.stage_path.as_deref(),
    )?;
    point_from_geometry_value(geometry, target.point_key.as_deref(), state)
}

pub(crate) fn point_from_input_target(
    target: &GeometryInputTarget,
    state: &EvaluationState,
    point_key_override: Option<&str>,
    stage_path_override: Option<&[String]>,
) -> Option<(f64, f64)> {
    match target {
        GeometryInputTarget::CapturedUnavailable { .. } | GeometryInputTarget::RangeNumber(_) => {
            None
        }
        GeometryInputTarget::Coordinate { anchor } => anchor
            .get("x")
            .and_then(Value::as_f64)
            .zip(anchor.get("y").and_then(Value::as_f64)),
        GeometryInputTarget::Drawable {
            element_id,
            point_key,
            stage_path,
            ..
        } => {
            let geometry = super::selected_transformation_geometry(
                state,
                element_id,
                stage_path_override.or(stage_path.as_deref()),
            )?;
            point_from_geometry_value(geometry, point_key_override.or(point_key.as_deref()), state)
        }
        GeometryInputTarget::ForGroupOccurrence { .. } => None,
        GeometryInputTarget::GeometryValue {
            occurrence,
            point_key,
            ..
        } => {
            let geometry = state.read_geometry_value(occurrence)?;
            point_from_geometry_value(geometry, point_key_override.or(point_key.as_deref()), state)
        }
        GeometryInputTarget::GeometryValueMap {
            occurrence,
            point_key,
            ..
        } => {
            let geometry = state.read_geometry_value(occurrence)?;
            point_from_geometry_value(geometry, point_key_override.or(point_key.as_deref()), state)
        }
        GeometryInputTarget::CollectionValue { .. }
        | GeometryInputTarget::CollectionIndex { .. } => None,
    }
}

fn point_coordinates(value: &Value) -> Option<(f64, f64)> {
    value
        .get("x")
        .and_then(Value::as_f64)
        .zip(value.get("y").and_then(Value::as_f64))
}

fn point_value_for_key<'a>(geometry: &'a Value, point_key: &str) -> Option<&'a Value> {
    if geometry.get("kind").and_then(Value::as_str) == Some("bezierCurve") {
        let segments = geometry.get("segments")?.as_array()?;
        match point_key {
            "start" => segments.first()?.get("start"),
            "end" => segments.last()?.get("end"),
            key if key.starts_with("intermediate:") => {
                let slot_id = key.strip_prefix("intermediate:")?;
                let index = geometry
                    .get("intermediateSlotIds")?
                    .as_array()?
                    .iter()
                    .position(|slot| slot.as_str() == Some(slot_id))?;
                segments.get(index)?.get("end")
            }
            _ => geometry.get(point_key),
        }
    } else {
        geometry.get(point_key)
    }
}

fn point_from_geometry_value(
    geometry: &Value,
    point_key: Option<&str>,
    state: &EvaluationState,
) -> Option<(f64, f64)> {
    if let Some(point_key) = point_key {
        if let Some(point) = super::point_anchor::resolve_derived_point(geometry, point_key, state)
        {
            return Some((point.x, point.y));
        }
        return point_coordinates(point_value_for_key(geometry, point_key)?);
    }
    (geometry.get("kind").and_then(Value::as_str) == Some("point"))
        .then(|| point_coordinates(geometry))
        .flatten()
}

fn geometry_value_source_list(
    paths: &[GeometryValueProgramTarget],
    collection: Option<&GeometryInputCollectionNode>,
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &mut EvaluationState,
    source_order: f64,
) -> Option<Vec<Value>> {
    if let Some(collection) = collection {
        let targets = super::line_geometry_input::materialize_collection_node(
            collection,
            Some(resolver),
            state,
            Some(source_order),
        )
        .ok()?;
        return targets
            .iter()
            .map(|target| super::line_geometry_input::resolve_geometry_input_target(state, target))
            .collect();
    }
    paths
        .iter()
        .map(|path| target_geometry(path, resolver, state, source_order))
        .collect()
}

fn target_geometry(
    target: &GeometryValueProgramTarget,
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &mut EvaluationState,
    source_order: f64,
) -> Option<Value> {
    let GeometryValueProgramTarget::Resolved(target) = target else {
        let GeometryValueProgramTarget::CollectionIndex { target, .. } = target else {
            return None;
        };
        let selected =
            super::line_geometry_input::materialize_geometry_input_target_for_geometry_value(
                target,
                resolver,
                state,
                source_order,
            )
            .ok()?;
        return super::line_geometry_input::resolve_geometry_input_target(state, &selected);
    };
    if target.for_group_template_element_id.is_some() || target.loop_member.is_some() {
        let geometry = super::scalar_expression_runtime::resolve_for_group_geometry_carry_target(
            state,
            resolver,
            source_order,
            target,
        )
        .ok()?;
        return Some(
            super::scalars::geometry_builtin_runtime::geometry_builtin_runtime_target_value(
                &geometry,
            ),
        );
    }
    if let Some(binder_id) = &target.geometry_value_binder_id {
        if let Some(GeometryInputTarget::GeometryValue { occurrence, .. }) =
            state.geometry_value_binders.get(binder_id)
        {
            let occurrence = occurrence.clone();
            super::scalar_expression_runtime::materialize_reached_geometry_value(
                state,
                resolver,
                &occurrence,
                source_order,
            );
        }
        let source = state.geometry_value_binders.get(binder_id)?;
        return match source {
            GeometryInputTarget::CapturedUnavailable { .. }
            | GeometryInputTarget::RangeNumber(_) => None,
            GeometryInputTarget::Drawable {
                element_id,
                stage_path,
                ..
            } => super::selected_transformation_geometry(
                state,
                element_id,
                target.stage_path.as_deref().or(stage_path.as_deref()),
            )
            .cloned(),
            GeometryInputTarget::GeometryValue { occurrence, .. }
            | GeometryInputTarget::GeometryValueMap { occurrence, .. } => {
                state.read_geometry_value(occurrence).cloned()
            }
            GeometryInputTarget::Coordinate { .. }
            | GeometryInputTarget::CollectionValue { .. }
            | GeometryInputTarget::CollectionIndex { .. }
            | GeometryInputTarget::ForGroupOccurrence { .. } => {
                state.computed_geometry.get(binder_id).cloned()
            }
        };
    }
    if let Some(occurrence) = &target.geometry_value_occurrence {
        super::scalar_expression_runtime::materialize_reached_geometry_value(
            state,
            resolver,
            occurrence,
            source_order,
        );
        state.read_geometry_value(occurrence).cloned()
    } else {
        let element_id = resolver.capture_drawable_element_id(&target.statement_id);
        super::selected_transformation_geometry(
            state,
            element_id.as_ref(),
            target.stage_path.as_deref(),
        )
        .cloned()
    }
}

fn copy_source_segments(
    sources: &[GeometryValueProgramTarget],
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &mut EvaluationState,
    source_order: f64,
) -> Result<Vec<SourceSegment>, &'static str> {
    if sources.is_empty() {
        return Err("inputs are unavailable, non-line-like, or contain no segments");
    }
    let mut groups = Vec::with_capacity(sources.len());
    for source in sources {
        let Some(geometry) = target_geometry(source, resolver, state, source_order) else {
            return Err("inputs are unavailable, non-line-like, or contain no segments");
        };
        if !is_line_like_geometry(Some(&geometry)) {
            return Err("inputs are unavailable, non-line-like, or contain no segments");
        }
        let segments = source_segments_for_geometry(&geometry);
        if segments.is_empty() {
            return Err("inputs are unavailable, non-line-like, or contain no segments");
        }
        groups.push(segments);
    }
    let connected = connect_source_segment_groups(&groups, false);
    (!connected.is_empty())
        .then_some(connected)
        .ok_or("baseLines are not continuous in the specified order")
}

#[derive(PartialEq)]
enum GeometryValueSourceIdentity {
    Drawable(String),
    GeometryValue(GeometryValueOccurrence),
}

fn geometry_input_target_source_identity(
    target: &GeometryInputTarget,
) -> Option<GeometryValueSourceIdentity> {
    match target {
        GeometryInputTarget::CapturedUnavailable { .. } | GeometryInputTarget::RangeNumber(_) => {
            None
        }
        GeometryInputTarget::Drawable { element_id, .. } => {
            Some(GeometryValueSourceIdentity::Drawable(element_id.clone()))
        }
        GeometryInputTarget::GeometryValue { occurrence, .. }
        | GeometryInputTarget::GeometryValueMap { occurrence, .. } => Some(
            GeometryValueSourceIdentity::GeometryValue(occurrence.clone()),
        ),
        GeometryInputTarget::Coordinate { .. }
        | GeometryInputTarget::ForGroupOccurrence { .. }
        | GeometryInputTarget::CollectionValue { .. }
        | GeometryInputTarget::CollectionIndex { .. } => None,
    }
}

fn geometry_value_program_target_source_identity(
    target: &GeometryValueProgramTarget,
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &EvaluationState,
    source_order: f64,
) -> Option<GeometryValueSourceIdentity> {
    match target {
        GeometryValueProgramTarget::Resolved(target) => {
            Some(match &target.geometry_value_occurrence {
                Some(occurrence) => GeometryValueSourceIdentity::GeometryValue(occurrence.clone()),
                None => GeometryValueSourceIdentity::Drawable(target.statement_id.clone()),
            })
        }
        GeometryValueProgramTarget::CollectionIndex { target, .. } => {
            let GeometryInputTarget::CollectionIndex { index, members, .. } = target.as_ref()
            else {
                return None;
            };
            let index = match evaluate_document_typed_expression(
                index,
                resolver,
                state,
                Some(source_order),
            ) {
                ScalarEvaluation::Ok {
                    value: ScalarValue::Number(index),
                    ..
                } if index.is_finite() && index.fract() == 0.0 && index >= 0.0 => index as usize,
                _ => return None,
            };
            members
                .get(index)
                .and_then(geometry_input_target_source_identity)
        }
    }
}

fn same_geometry_source(
    left: &GeometryValueProgramTarget,
    right: &GeometryValueProgramTarget,
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &EvaluationState,
    source_order: f64,
) -> bool {
    match (
        geometry_value_program_target_source_identity(left, resolver, state, source_order),
        geometry_value_program_target_source_identity(right, resolver, state, source_order),
    ) {
        (Some(left), Some(right)) => left == right,
        _ => false,
    }
}

fn geometry_value_number(value: &Value, field: &str) -> Option<Value> {
    value.get(field).filter(|value| value.is_number()).cloned()
}

fn geometry_value_nullable_number(value: &Value, field: &str) -> Option<Value> {
    let value = value.get(field)?;
    (value.is_null() || value.is_number()).then(|| value.clone())
}

fn geometry_value_point(value: &Value) -> Option<Value> {
    let x = value.get("x").filter(|value| value.is_number())?;
    let y = value.get("y").filter(|value| value.is_number())?;
    Some(json!({ "x": x, "y": y }))
}

fn geometry_value_optional_point(value: &Value) -> Option<Value> {
    if value.is_null() {
        Some(Value::Null)
    } else {
        geometry_value_point(value)
    }
}

fn geometry_value_segment(value: &Value) -> Option<Value> {
    let kind = value.get("kind")?.as_str()?;
    match kind {
        "line" => Some(json!({
            "kind": "line",
            "start": geometry_value_point(value.get("start")?)?,
            "end": geometry_value_point(value.get("end")?)?,
            "length": geometry_value_number(value, "length")?
        })),
        "bezier" => Some(json!({
            "kind": "bezier",
            "start": geometry_value_point(value.get("start")?)?,
            "control1": geometry_value_point(value.get("control1")?)?,
            "control2": geometry_value_point(value.get("control2")?)?,
            "end": geometry_value_point(value.get("end")?)?,
            "length": geometry_value_number(value, "length")?
        })),
        "arc" => Some(json!({
            "kind": "arc",
            "center": geometry_value_point(value.get("center")?)?,
            "start": geometry_value_point(value.get("start")?)?,
            "end": geometry_value_point(value.get("end")?)?,
            "radius": geometry_value_number(value, "radius")?,
            "startAngleDeg": geometry_value_number(value, "startAngleDeg")?,
            "sweepAngleDeg": geometry_value_number(value, "sweepAngleDeg")?,
            "length": geometry_value_number(value, "length")?
        })),
        _ => None,
    }
}

fn geometry_value_segments(value: &Value) -> Option<Vec<Value>> {
    value
        .as_array()?
        .iter()
        .map(geometry_value_segment)
        .collect()
}

// Reuse this exact identity-free arc carrier at the direct SDK boundary
// without linking or validating unrelated document geometry kinds.
pub(crate) fn identity_free_arc_value(geometry: &Value) -> Option<Value> {
    if geometry.get("kind").and_then(Value::as_str) != Some("arcLine") {
        return None;
    }
    Some(json!({
            "kind": "arcLine",
            "center": geometry_value_point(geometry.get("center")?)?,
            "start": geometry_value_point(geometry.get("start")?)?,
            "end": geometry_value_point(geometry.get("end")?)?,
            "radius": geometry_value_number(geometry, "radius")?,
            "startAngleDeg": geometry_value_number(geometry, "startAngleDeg")?,
            "endAngleDeg": geometry_value_number(geometry, "endAngleDeg")?,
            "startTangentAngleDeg": geometry_value_number(geometry, "startTangentAngleDeg")?,
            "endTangentAngleDeg": geometry_value_number(geometry, "endTangentAngleDeg")?,
            "sweepAngleDeg": geometry_value_number(geometry, "sweepAngleDeg")?,
            "length": geometry_value_number(geometry, "length")?
    }))
}

pub(crate) fn identity_free_polyline_value(geometry: &Value) -> Option<Value> {
    if geometry.get("kind").and_then(Value::as_str) != Some("polyline") {
        return None;
    }
    Some(json!({
        "kind": "polyline",
        "segments": geometry.get("segments")?.as_array()?.iter().map(|segment| {
            Some(json!({
                "start": geometry_value_point(segment.get("start")?)?,
                "end": geometry_value_point(segment.get("end")?)?,
                "length": geometry_value_number(segment, "length")?
            }))
        }).collect::<Option<Vec<_>>>()?,
        "closed": geometry.get("closed").filter(|value| value.is_boolean())?,
        "start": geometry_value_point(geometry.get("start")?)?,
        "end": geometry_value_point(geometry.get("end")?)?,
        "length": geometry_value_number(geometry, "length")?,
        "startTangentAngleDeg": geometry_value_nullable_number(geometry, "startTangentAngleDeg")?,
        "endTangentAngleDeg": geometry_value_nullable_number(geometry, "endTangentAngleDeg")?
    }))
}

pub(crate) fn identity_free_geometry_value(geometry: &Value) -> Option<Value> {
    match geometry.get("kind")?.as_str()? {
        "point" => Some(json!({
            "kind": "point",
            "x": geometry.get("x").filter(|value| value.is_number())?,
            "y": geometry.get("y").filter(|value| value.is_number())?
        })),
        "line" => Some(json!({
            "kind": "line",
            "start": geometry_value_point(geometry.get("start")?)?,
            "end": geometry_value_point(geometry.get("end")?)?,
            "length": geometry_value_number(geometry, "length")?,
            "startAngleDeg": geometry_value_nullable_number(geometry, "startAngleDeg")?,
            "endAngleDeg": geometry_value_nullable_number(geometry, "endAngleDeg")?,
            "startTangentAngleDeg": geometry_value_nullable_number(geometry, "startTangentAngleDeg")?,
            "endTangentAngleDeg": geometry_value_nullable_number(geometry, "endTangentAngleDeg")?
        })),
        "arcLine" => identity_free_arc_value(geometry),
        "bezierCurve" => Some(json!({
            "kind": "bezierCurve",
            "segments": geometry.get("segments")?.as_array()?.iter().map(|segment| {
                Some(json!({
                    "start": geometry_value_point(segment.get("start")?)?,
                    "control1": geometry_value_point(segment.get("control1")?)?,
                    "control2": geometry_value_point(segment.get("control2")?)?,
                    "end": geometry_value_point(segment.get("end")?)?
                }))
            }).collect::<Option<Vec<_>>>()?,
            "length": geometry_value_number(geometry, "length")?
        })),
        "polyline" => identity_free_polyline_value(geometry),
        "offsetLine" | "joinedPath" => Some(json!({
            "kind": geometry.get("kind")?,
            "start": geometry_value_optional_point(geometry.get("start")?)?,
            "end": geometry_value_optional_point(geometry.get("end")?)?,
            "segments": geometry_value_segments(geometry.get("segments")?)?,
            "closed": geometry.get("closed").filter(|value| value.is_boolean())?,
            "length": geometry_value_number(geometry, "length")?,
            "startTangentAngleDeg": geometry_value_nullable_number(geometry, "startTangentAngleDeg")?,
            "endTangentAngleDeg": geometry_value_nullable_number(geometry, "endTangentAngleDeg")?
        })),
        _ => None,
    }
}

fn evaluate_point(
    point: &GeometryValuePoint,
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &mut EvaluationState,
    source_order: f64,
) -> Option<(f64, f64)> {
    match point {
        GeometryValuePoint::Coordinate { x, y } => Some((
            number_expression(x, resolver, state, source_order)?,
            number_expression(y, resolver, state, source_order)?,
        )),
        GeometryValuePoint::Target(target) => target_point(target, resolver, state, source_order),
    }
}

fn evaluate_geometry_placement(
    placement: &GeometryValuePlacement,
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &mut EvaluationState,
    source_order: f64,
) -> Option<(DivisionPlacementKind, f64)> {
    match placement {
        GeometryValuePlacement::Distance(value) => Some((
            DivisionPlacementKind::Distance,
            number_expression(value, resolver, state, source_order)?,
        )),
        GeometryValuePlacement::Ratio(value) => Some((
            DivisionPlacementKind::Ratio,
            number_expression(value, resolver, state, source_order)?,
        )),
    }
}

fn bezier_handle_point(point: (f64, f64), angle_deg: f64, length: f64) -> (f64, f64) {
    let angle_rad = angle_deg.to_radians();
    (
        point.0 + angle_rad.cos() * length,
        point.1 + angle_rad.sin() * length,
    )
}

fn bezier_json(
    start: (f64, f64),
    end: (f64, f64),
    start_angle_deg: f64,
    start_length: f64,
    end_angle_deg: f64,
    end_length: f64,
    intermediates: &[(f64, f64, f64, f64, f64)],
) -> Option<Value> {
    let anchors = std::iter::once(start)
        .chain(
            intermediates
                .iter()
                .map(|intermediate| (intermediate.0, intermediate.1)),
        )
        .chain(std::iter::once(end))
        .collect::<Vec<_>>();
    let outgoing_handles =
        std::iter::once(bezier_handle_point(start, start_angle_deg, start_length))
            .chain(intermediates.iter().map(|intermediate| {
                bezier_handle_point(
                    (intermediate.0, intermediate.1),
                    intermediate.2,
                    intermediate.4,
                )
            }))
            .collect::<Vec<_>>();
    let incoming_handles = intermediates
        .iter()
        .map(|intermediate| {
            bezier_handle_point(
                (intermediate.0, intermediate.1),
                intermediate.2 + 180.0,
                intermediate.3,
            )
        })
        .chain(std::iter::once(bezier_handle_point(
            end,
            end_angle_deg + 180.0,
            end_length,
        )))
        .collect::<Vec<_>>();
    if anchors
        .iter()
        .chain(outgoing_handles.iter())
        .chain(incoming_handles.iter())
        .any(|point| !point.0.is_finite() || !point.1.is_finite())
    {
        return None;
    }
    let segments = anchors
        .windows(2)
        .enumerate()
        .map(|(index, pair)| {
            json!({
                "start": { "x": pair[0].0, "y": pair[0].1 },
                "control1": { "x": outgoing_handles[index].0, "y": outgoing_handles[index].1 },
                "control2": { "x": incoming_handles[index].0, "y": incoming_handles[index].1 },
                "end": { "x": pair[1].0, "y": pair[1].1 }
            })
        })
        .collect::<Vec<_>>();
    let length = segments
        .iter()
        .map(|segment| approximate_cubic_length(segment, 32))
        .collect::<Option<Vec<_>>>()?
        .into_iter()
        .sum::<f64>();
    length.is_finite().then(|| {
        json!({
            "kind": "bezierCurve",
            "segments": segments,
            "length": length
        })
    })
}

pub(crate) fn polyline_json(points: &[StructuralPoint], closed: bool) -> Option<Value> {
    let structural = polyline_geometry_kernel(points, closed)?;
    let segments = structural
        .segments
        .iter()
        .map(|segment| {
            json!({
                "start": { "x": segment.start.x, "y": segment.start.y },
                "end": { "x": segment.end.x, "y": segment.end.y },
                "length": segment.length
            })
        })
        .collect::<Vec<_>>();
    Some(json!({
        "kind": "polyline",
        "segments": segments,
        "closed": structural.closed,
        "start": { "x": structural.start.x, "y": structural.start.y },
        "end": { "x": structural.end.x, "y": structural.end.y },
        "length": structural.length,
        "startTangentAngleDeg": structural.start_tangent_angle_deg,
        "endTangentAngleDeg": structural.end_tangent_angle_deg
    }))
}

fn reverse_source_segment(segment: &SourceSegment) -> SourceSegment {
    match segment {
        SourceSegment::Line { start, end } => SourceSegment::Line {
            start: *end,
            end: *start,
        },
        SourceSegment::Bezier {
            start,
            control1,
            control2,
            end,
        } => SourceSegment::Bezier {
            start: *end,
            control1: *control2,
            control2: *control1,
            end: *start,
        },
        SourceSegment::Arc {
            center,
            radius,
            start_angle_deg,
            sweep_angle_deg,
        } => SourceSegment::Arc {
            center: *center,
            radius: *radius,
            start_angle_deg: *start_angle_deg + *sweep_angle_deg,
            sweep_angle_deg: -*sweep_angle_deg,
        },
    }
}

enum JoinedPathOrientationError {
    Continuity(String),
    Closure(String),
}

impl JoinedPathOrientationError {
    fn message(self) -> String {
        match self {
            Self::Continuity(message) | Self::Closure(message) => message,
        }
    }
}

fn orient_joined_path_segments(
    source_groups: &[Vec<SourceSegment>],
    closed: bool,
    reverse_first: bool,
) -> Result<Vec<bool>, JoinedPathOrientationError> {
    let mut reversals = Vec::with_capacity(source_groups.len());
    let mut chain_start = None;
    let mut chain_end = None;
    for (index, authored_segments) in source_groups.iter().enumerate() {
        let first = authored_segments
            .first()
            .expect("validated path has segments");
        let last = authored_segments
            .last()
            .expect("validated path has segments");
        let authored_start = source_start(first);
        let authored_end = source_end(last);
        let mut reversed_start = None;
        let reversed = if index == 0 {
            reverse_first
        } else {
            let previous_end = chain_end.expect("previous path endpoint");
            if line_length(previous_end, authored_start) <= EPSILON {
                false
            } else {
                let reversed_last = reverse_source_segment(last);
                let candidate_start = source_start(&reversed_last);
                if line_length(previous_end, candidate_start) <= EPSILON {
                    reversed_start = Some(candidate_start);
                    true
                } else {
                    return Err(JoinedPathOrientationError::Continuity(
                        "join geometry value construction paths are not continuous in the specified order.".to_owned(),
                    ));
                }
            }
        };
        let (oriented_start, oriented_end) = if reversed {
            let start = reversed_start.unwrap_or_else(|| {
                let reversed_last = reverse_source_segment(last);
                source_start(&reversed_last)
            });
            let reversed_first = reverse_source_segment(first);
            (start, source_end(&reversed_first))
        } else {
            (authored_start, authored_end)
        };
        if index == 0 {
            chain_start = Some(oriented_start);
        }
        chain_end = Some(oriented_end);
        reversals.push(reversed);
    }
    if closed
        && line_length(
            chain_end.expect("non-empty input paths"),
            chain_start.expect("non-empty input paths"),
        ) > EPSILON
    {
        return Err(JoinedPathOrientationError::Closure(
            "join geometry value construction is closed but the final path does not connect to the first path.".to_owned(),
        ));
    }
    Ok(reversals)
}

fn joined_path_segment_value(segment: &SourceSegment) -> Option<Value> {
    match segment {
        SourceSegment::Line { start, end } => Some(json!({
            "kind": "line",
            "start": { "x": start.x, "y": start.y },
            "end": { "x": end.x, "y": end.y },
            "length": line_length(*start, *end)
        })),
        SourceSegment::Bezier {
            start,
            control1,
            control2,
            end,
        } => {
            let base = json!({
                "kind": "bezier",
                "start": { "x": start.x, "y": start.y },
                "control1": { "x": control1.x, "y": control1.y },
                "control2": { "x": control2.x, "y": control2.y },
                "end": { "x": end.x, "y": end.y }
            });
            Some(json!({
                "kind": "bezier",
                "start": base.get("start")?,
                "control1": base.get("control1")?,
                "control2": base.get("control2")?,
                "end": base.get("end")?,
                "length": approximate_cubic_length(&base, 32)?
            }))
        }
        SourceSegment::Arc {
            center,
            radius,
            start_angle_deg,
            sweep_angle_deg,
        } => {
            let start = source_start(segment);
            let end = source_end(segment);
            Some(json!({
                "kind": "arc",
                "center": { "x": center.x, "y": center.y },
                "start": { "x": start.x, "y": start.y },
                "end": { "x": end.x, "y": end.y },
                "radius": radius,
                "startAngleDeg": start_angle_deg,
                "sweepAngleDeg": sweep_angle_deg,
                "length": radius * sweep_angle_deg.to_radians().abs()
            }))
        }
    }
}

fn joined_path_json(geometries: &[Value], closed: bool) -> Result<Value, String> {
    if geometries.is_empty() {
        return Err("join geometry value construction requires at least one path.".to_owned());
    }
    let mut source_groups = Vec::<Vec<SourceSegment>>::new();
    for geometry in geometries {
        if !is_line_like_geometry(Some(geometry)) {
            return Err(
                "join geometry value construction inputs are unavailable or invalid.".to_owned(),
            );
        }
        let segments = source_segments_for_geometry(geometry);
        if segments.is_empty() {
            return Err(
                "join geometry value construction contains an empty or unsupported path."
                    .to_owned(),
            );
        }
        let expected_segment_count = match geometry.get("kind").and_then(Value::as_str) {
            Some("line" | "arcLine") => Some(1),
            Some("bezierCurve" | "polyline" | "offsetLine" | "joinedPath") => geometry
                .get("segments")
                .and_then(Value::as_array)
                .map(Vec::len),
            _ => None,
        };
        if expected_segment_count != Some(segments.len()) {
            return Err(
                "join geometry value construction inputs are unavailable or invalid.".to_owned(),
            );
        }
        source_groups.push(segments);
    }
    let authored_attempt = orient_joined_path_segments(&source_groups, closed, false);
    let reversals = match authored_attempt {
        Ok(reversals) => reversals,
        Err(authored_failure) if source_groups.len() >= 2 => {
            match orient_joined_path_segments(&source_groups, closed, true) {
                Ok(reversals) => reversals,
                Err(_) => return Err(authored_failure.message()),
            }
        }
        Err(failure) => return Err(failure.message()),
    };
    let oriented = source_groups
        .into_iter()
        .zip(reversals)
        .flat_map(|(group, reversed)| {
            if reversed {
                group
                    .into_iter()
                    .rev()
                    .map(|segment| reverse_source_segment(&segment))
                    .collect::<Vec<_>>()
            } else {
                group
            }
        })
        .collect::<Vec<_>>();
    let segments = oriented
        .iter()
        .map(joined_path_segment_value)
        .collect::<Option<Vec<_>>>()
        .ok_or_else(|| {
            "join geometry value construction produced invalid primitive geometry.".to_owned()
        })?;
    let (_, _, start_tangent, end_tangent) =
        offset_line_endpoint_measurements_from_values(&segments);
    let length = segments
        .iter()
        .filter_map(|segment| segment.get("length").and_then(Value::as_f64))
        .sum::<f64>();
    Ok(json!({
        "kind": "joinedPath",
        "start": segments.first().and_then(|segment| segment.get("start")).cloned().unwrap_or(Value::Null),
        "end": segments.last().and_then(|segment| segment.get("end")).cloned().unwrap_or(Value::Null),
        "segments": segments,
        "closed": closed,
        "length": length,
        "startTangentAngleDeg": start_tangent,
        "endTangentAngleDeg": end_tangent
    }))
}

fn inactive_geometry_value_occurrence(
    paths: &[Vec<String>],
    occurrence: &GeometryValueOccurrence,
) -> bool {
    paths
        .iter()
        .any(|path| !path.is_empty() && occurrence.instance_path.starts_with(path))
}

/// Exclusion is owned by the exact materialized call, not by geometry
/// result errors or the name of its declaration.
pub(crate) fn mark_geometry_value_instance_inactive(state: &mut EvaluationState, path: &[String]) {
    if path.is_empty() {
        return;
    }
    state
        .inactive_geometry_value_instance_paths
        .push(path.to_vec());
    let paths = &state.inactive_geometry_value_instance_paths;
    state
        .computed_geometry_values
        .retain(|occurrence, _| !inactive_geometry_value_occurrence(paths, occurrence));
    state
        .explicit_none_geometry_values
        .retain(|occurrence| !inactive_geometry_value_occurrence(paths, occurrence));
    state
        .geometry_value_errors
        .retain(|error| !inactive_geometry_value_occurrence(paths, &error.occurrence));
    state
        .retired_geometry_value_errors
        .retain(|error| !inactive_geometry_value_occurrence(paths, &error.occurrence));
}

/// A lazy immutable geometry value belongs to its concrete iteration frame,
/// not to the template across iterations. Refresh the exact owner in both
/// ordinary and ordered schedulers, retaining completed unrelated values.
pub(crate) fn refresh_lazy_geometry_frame(
    state: &mut EvaluationState,
    owner_id: &str,
    publish_completed_frame_errors: bool,
    mut refresh: impl FnMut(&crate::evaluation::types::GeometryValueOccurrence),
) {
    // Compiler-projected control owners identify frame templates.
    // Refresh the existing canonical slots; root values stay cached.
    let mut occurrences = state
        .lazy_geometry_value_programs
        .iter()
        .filter_map(|(occurrence, entry)| {
            entry
                .get("frameOwnerIds")
                .and_then(Value::as_array)
                .is_some_and(|owners| owners.iter().any(|id| id.as_str() == Some(owner_id)))
                .then_some(occurrence.clone())
        })
        .collect::<Vec<_>>();
    // The same owner boundary retires ordinary map members. Captured carry
    // generations are immutable snapshots and must survive this refresh.
    fn collect_sources(
        node: &super::types::GeometryInputCollectionNode,
        sources: &mut super::types::GeometryFrameMapSources,
    ) {
        use super::types::{
            GeometryInputCollectionNode as Node, GeometryInputCollectionSource as Source,
        };
        match node {
            Node::GeometryValueMap {
                source,
                source_statement_id,
                instance_path,
                frame_owner_ids,
                ..
            } => {
                for owner in frame_owner_ids {
                    sources
                        .entry(owner.clone())
                        .or_default()
                        .entry(source_statement_id.clone())
                        .or_default()
                        .insert(instance_path.clone());
                }
                if let Source::Node(inner) = source {
                    collect_sources(inner, sources);
                }
            }
            Node::If {
                then_branch,
                else_branch,
                ..
            } => {
                collect_sources(then_branch, sources);
                collect_sources(else_branch, sources);
            }
            Node::Match { arms, .. } => {
                for (_, arm) in arms {
                    collect_sources(arm, sources);
                }
            }
            Node::Coalesce {
                left_branch,
                right_branch,
            } => {
                collect_sources(left_branch, sources);
                collect_sources(right_branch, sources);
            }
            _ => {}
        }
    }
    // The compiler's authored frame ownership does not change during
    // evaluation; carry snapshots have distinct generations and never need
    // to expand this index. Build it once, not once per iteration.
    let all_sources = state.geometry_frame_map_sources.get_or_insert_with(|| {
        let mut sources = super::types::GeometryFrameMapSources::new();
        for node in state.geometry_collection_nodes.values() {
            collect_sources(node, &mut sources);
        }
        sources
    });
    if let Some(sources) = all_sources.get(owner_id) {
        let owns = |occurrence: &crate::evaluation::types::GeometryValueOccurrence| {
            occurrence.mapped_member_index.is_some()
                && occurrence.runtime_generation.is_none()
                && sources
                    .get(&occurrence.source_statement_id)
                    .is_some_and(|paths| paths.contains(&occurrence.instance_path))
        };
        occurrences.extend(
            state
                .computed_geometry_values
                .keys()
                .filter(|occurrence| owns(occurrence))
                .cloned(),
        );
        occurrences.extend(
            state
                .geometry_value_errors
                .iter()
                .map(|error| &error.occurrence)
                .filter(|occurrence| owns(occurrence))
                .cloned(),
        );
    }
    let mut unique = std::collections::HashSet::new();
    for occurrence in occurrences
        .into_iter()
        .filter(|occurrence| unique.insert(occurrence.clone()))
    {
        if let Some(journal) = state.schedule_journal.as_mut() {
            let ty = state
                .lazy_geometry_value_programs
                .get(&occurrence)
                .and_then(|entry| entry.get("declaredInterfaceType"))
                .and_then(Value::as_str)
                .unwrap_or("unknown");
            let status = if state.computed_geometry_values.contains_key(&occurrence) {
                "value"
            } else if state.explicit_none_geometry_values.contains(&occurrence) {
                "none"
            } else if state
                .geometry_value_errors
                .iter()
                .any(|error| error.occurrence == occurrence)
            {
                "error"
            } else {
                "unavailable"
            };
            journal.geometry_value(&occurrence, ty, "retired", &[], status);
        }
        state.computed_geometry_values.remove(&occurrence);
        state.explicit_none_geometry_values.remove(&occurrence);
        // The ordinary scheduler completes independently visible frames.
        // Preserve their published diagnostics without using them as cached
        // failures for the next live frame. Ordered carry revisions retain
        // their established current-frame-only publication contract.
        let retired = &mut state.retired_geometry_value_errors;
        state.geometry_value_errors.retain(|error| {
            if error.occurrence != occurrence {
                return true;
            }
            if publish_completed_frame_errors {
                retired.push(error.clone());
            }
            false
        });
        refresh(&occurrence);
    }
}

pub(crate) fn evaluate_geometry_value_entry(
    entry: &GeometryValueProgramEntry,
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &mut EvaluationState,
) {
    evaluate_geometry_value_program_parts(
        &entry.source_statement_id,
        &entry.declared_interface_type,
        &entry.occurrence,
        entry.source_execution_position,
        &entry.construction,
        resolver,
        state,
    );
}

pub(crate) fn evaluate_geometry_value_program_parts(
    source_statement_id: &str,
    declared_interface_type: &str,
    occurrence: &GeometryValueOccurrence,
    source_execution_position: f64,
    construction: &GeometryValueConstruction,
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &mut EvaluationState,
) {
    if source_statement_id != occurrence.source_statement_id
        || inactive_geometry_value_occurrence(
            &state.inactive_geometry_value_instance_paths,
            occurrence,
        )
    {
        return;
    }
    let _unproved_generated_consumer = state.generated_read_availability.suspend();
    // A lazy declaration is evaluated in the reading occurrence's scope.
    let _consumer = if state.lazy_geometry_value_programs.contains_key(occurrence) {
        None
    } else {
        state.actual_reads.geometry_owner(occurrence)
    };
    let entry = GeometryValueProgramEntryView {
        declared_interface_type,
        occurrence,
    };
    let mut selected_occurrence = state
        .generated_occurrence_input_inspection
        .as_ref()
        .and_then(|inspection| inspection.geometry_scope(occurrence, construction));
    evaluate_geometry_value_observed(
        construction,
        &entry,
        resolver,
        state,
        source_execution_position,
        &[],
        "evaluated",
    );
    if state.computed_geometry_values.contains_key(occurrence) {
        if let Some(scope) = selected_occurrence.as_mut() {
            scope.commit();
        }
    }
}

pub(crate) fn evaluate_geometry_value_coalesce_left_at_path(
    entry: &GeometryValueProgramEntry,
    path: &[String],
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &mut EvaluationState,
) -> Option<bool> {
    if inactive_geometry_value_occurrence(
        &state.inactive_geometry_value_instance_paths,
        &entry.occurrence,
    ) {
        return None;
    }
    with_geometry_value_controller_node(
        &entry.construction,
        path,
        resolver,
        state,
        entry.source_execution_position,
        |node, state| {
            let GeometryValueConstruction::Coalesce { left, .. } = node else {
                return None;
            };
            if optional_geometry_binder_reference(left)
                .is_some_and(|id| !state.geometry_value_binders.contains_key(id))
            {
                return None;
            }
            let entry_view = GeometryValueProgramEntryView {
                declared_interface_type: &entry.declared_interface_type,
                occurrence: &entry.occurrence,
            };
            let left_path = path
                .iter()
                .cloned()
                .chain(std::iter::once("left".to_owned()))
                .collect::<Vec<_>>();
            evaluate_geometry_value_observed(
                left,
                &entry_view,
                resolver,
                state,
                entry.source_execution_position,
                &left_path,
                "probe",
            );
            Some(
                !state
                    .explicit_none_geometry_values
                    .contains(&entry.occurrence),
            )
        },
    )
}

fn optional_geometry_binder_reference(node: &GeometryValueConstruction) -> Option<&str> {
    match node {
        GeometryValueConstruction::Reference {
            target: GeometryValueProgramTarget::Resolved(target),
        } => target.geometry_value_binder_id.as_deref(),
        _ => None,
    }
}

fn geometry_value_target_is_explicit_none(
    target: &GeometryValueProgramTarget,
    state: &EvaluationState,
) -> bool {
    let GeometryValueProgramTarget::Resolved(target) = target else {
        return false;
    };
    if target.point_key.is_some() {
        return false;
    }
    if let Some(binder_id) = &target.geometry_value_binder_id {
        return state.explicit_none_geometry_binders.contains(binder_id)
            || matches!(state.geometry_value_binders.get(binder_id),
                Some(GeometryInputTarget::GeometryValue { occurrence, .. }
                    | GeometryInputTarget::GeometryValueMap { occurrence, .. })
                    if state.explicit_none_geometry_values.contains(occurrence));
    }
    target
        .geometry_value_occurrence
        .as_ref()
        .is_some_and(|occurrence| state.explicit_none_geometry_values.contains(occurrence))
}

// The reached target may only become explicitly absent when its lazy
// construction runs. Preserve that outcome for whole-value transparent
// references; never turn failed or missing geometry into optional none.
fn complete_absent_or_failed_reference(
    target: &GeometryValueProgramTarget,
    entry: &GeometryValueProgramEntryView<'_>,
    state: &mut EvaluationState,
) {
    if geometry_value_target_is_explicit_none(target, state) {
        state
            .explicit_none_geometry_values
            .insert(entry.occurrence.clone());
    } else {
        append_geometry_value_error(
            state,
            entry,
            "Geometry value reference is unavailable at runtime.",
        );
    }
}

// Observe the actual computation before a subsequent frame can replace it.
fn evaluate_geometry_value_observed(
    construction: &GeometryValueConstruction,
    entry: &GeometryValueProgramEntryView<'_>,
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &mut EvaluationState,
    source_order: f64,
    path: &[String],
    phase: &'static str,
) {
    let errors_before = state.geometry_value_errors.len();
    evaluate_geometry_value_node(construction, entry, resolver, state, source_order, path);
    if state.schedule_journal.is_some() {
        let status = if state.geometry_value_errors.len() > errors_before {
            "error"
        } else if state
            .explicit_none_geometry_values
            .contains(entry.occurrence)
        {
            "none"
        } else if state
            .computed_geometry_values
            .contains_key(entry.occurrence)
        {
            "value"
        } else {
            "unavailable"
        };
        if let Some(journal) = state.schedule_journal.as_mut() {
            journal.geometry_value(
                entry.occurrence,
                entry.declared_interface_type,
                phase,
                path,
                status,
            );
        }
    }
}

enum GeometryValueBranchSelection<'a> {
    ProbeLeft,
    Selected(&'a str),
}

fn evaluate_geometry_value_branch(
    construction: &GeometryValueConstruction,
    entry: &GeometryValueProgramEntryView<'_>,
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &mut EvaluationState,
    source_order: f64,
    path: &[String],
    branch: GeometryValueBranchSelection<'_>,
) {
    if let Some(journal) = state.schedule_journal.as_mut() {
        let child = match branch {
            GeometryValueBranchSelection::ProbeLeft => "left",
            GeometryValueBranchSelection::Selected(child) => {
                journal.geometry_control(entry.occurrence, path, child);
                child
            }
        };
        let mut child_path = path.to_vec();
        child_path.push(child.to_owned());
        evaluate_geometry_value_node(
            construction,
            entry,
            resolver,
            state,
            source_order,
            &child_path,
        );
    } else {
        evaluate_geometry_value_node(construction, entry, resolver, state, source_order, path);
    }
}

fn with_geometry_value_match_arm<T>(
    scrutinee: &TypedScalarExpression,
    arms: &[GeometryValueMatchArm],
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &mut EvaluationState,
    source_order: f64,
    run: impl FnOnce(&GeometryValueMatchArm, &mut EvaluationState) -> Option<T>,
) -> Option<T> {
    let selected =
        match super::scalar_expression_runtime::evaluate_document_typed_expression_with_geometry_demands(scrutinee,resolver,state,Some(source_order),None) {
            ScalarEvaluation::Ok { r#type, value } => match (r#type, value) {
                (ScalarType::Choice { .. }, ScalarValue::Choice { value, .. }) => {
                    Some((value, None))
                }
                (ScalarType::Optional { .. }, ScalarValue::None) => Some(("none".to_owned(), None)),
                (ScalarType::Optional { value_type }, value) => Some((
                    "some".to_owned(),
                    Some(ScalarEvaluation::Ok {
                        r#type: *value_type,
                        value,
                    }),
                )),
                _ => None,
            },
            _ => None,
        };
    let (label, binding) = selected?;
    let arm = arms.iter().find(|arm| arm.label == label)?;
    let scalar_binding = if let Some(id) = &arm.binder_id {
        Some((id.clone(), binding?))
    } else {
        None
    };
    let geometry_previous = if let Some(id) = &arm.geometry_binder_id {
        let TypedScalarExpression::OptionalMember {
            target:
                Some(super::scalars::ScalarExpressionResolvedOptionalMemberTarget::GeometryPresence {
                    target,
                }),
            ..
        } = scrutinee
        else {
            return None;
        };
        let geometry_type = match target.geometry_type {
            super::scalars::GeometryInterfaceType::Point => "point",
            super::scalars::GeometryInterfaceType::Line => "line",
            super::scalars::GeometryInterfaceType::Path => "path",
        }
        .to_owned();
        let member = if let Some(occurrence) = &target.geometry_value_occurrence {
            Some(GeometryInputTarget::GeometryValue {
                occurrence: occurrence.clone(),
                geometry_type,
                point_key: target.point_key.clone(),
                stage_path: target.stage_path.clone(),
            })
        } else if let Some(binder_id) = &target.geometry_value_binder_id {
            state
                .geometry_value_binders
                .get(binder_id)
                .and_then(|member| {
                    super::line_geometry_input::clone_selected_geometry_target(member, state).ok()
                })
        } else if target.for_group_template_element_id.is_none() {
            Some(GeometryInputTarget::Drawable {
                element_id: target.statement_id.clone(),
                geometry_type,
                point_key: target.point_key.clone(),
                stage_path: target.stage_path.clone(),
            })
        } else {
            None
        };
        let member = member?;
        Some((
            state.geometry_value_binders.insert(id.clone(), member),
            state.explicit_none_geometry_binders.remove(id),
        ))
    } else {
        None
    };
    let result = super::scalar_expression_runtime::with_lexical_geometry_bindings(
        state,
        scalar_binding,
        |state| run(arm, state),
    );
    if let (Some(id), Some((previous, was_none))) = (&arm.geometry_binder_id, geometry_previous) {
        if let Some(previous) = previous {
            state.geometry_value_binders.insert(id.clone(), previous);
        } else {
            state.geometry_value_binders.remove(id);
        }
        if was_none {
            state.explicit_none_geometry_binders.insert(id.clone());
        }
    }
    result
}

fn with_geometry_value_controller_node<T>(
    node: &GeometryValueConstruction,
    path: &[String],
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &mut EvaluationState,
    source_order: f64,
    run: impl FnOnce(&GeometryValueConstruction, &mut EvaluationState) -> Option<T>,
) -> Option<T> {
    let Some((head, tail)) = path.split_first() else {
        return run(node, state);
    };
    match (head.as_str(), node) {
        ("left", GeometryValueConstruction::Coalesce { left, .. }) => {
            with_geometry_value_controller_node(left, tail, resolver, state, source_order, run)
        }
        ("right", GeometryValueConstruction::Coalesce { right, .. }) => {
            with_geometry_value_controller_node(right, tail, resolver, state, source_order, run)
        }
        ("then", GeometryValueConstruction::If { then_branch, .. }) => {
            with_geometry_value_controller_node(
                then_branch,
                tail,
                resolver,
                state,
                source_order,
                run,
            )
        }
        ("else", GeometryValueConstruction::If { else_branch, .. }) => {
            with_geometry_value_controller_node(
                else_branch,
                tail,
                resolver,
                state,
                source_order,
                run,
            )
        }
        (label, GeometryValueConstruction::Match { scrutinee, arms }) => {
            with_geometry_value_match_arm(
                scrutinee,
                arms,
                resolver,
                state,
                source_order,
                |arm, state| {
                    if label != format!("match:{}", arm.label) {
                        return None;
                    }
                    with_geometry_value_controller_node(
                        &arm.expression,
                        tail,
                        resolver,
                        state,
                        source_order,
                        run,
                    )
                },
            )
        }
        _ => None,
    }
}

pub(crate) fn evaluate_geometry_value_scalar_controller_at_path(
    entry: &GeometryValueProgramEntry,
    path: &[String],
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &mut EvaluationState,
) -> Option<ScalarEvaluation> {
    with_geometry_value_controller_node(
        &entry.construction,
        path,
        resolver,
        state,
        entry.source_execution_position,
        |node, state| {
            let expression = match node {
                GeometryValueConstruction::If { condition, .. } => condition,
                GeometryValueConstruction::Match { scrutinee, .. } => scrutinee,
                _ => return None,
            };
            Some(evaluate_document_typed_expression_with_geometry_demands(
                expression,
                resolver,
                state,
                Some(entry.source_execution_position),
                None,
            ))
        },
    )
}

fn evaluate_geometry_value_node(
    construction: &GeometryValueConstruction,
    entry: &GeometryValueProgramEntryView<'_>,
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &mut EvaluationState,
    source_order: f64,
    path: &[String],
) {
    // A new evaluation of this occurrence replaces its prior value/absence.
    state.computed_geometry_values.remove(entry.occurrence);
    state.explicit_none_geometry_values.remove(entry.occurrence);
    match construction {
        GeometryValueConstruction::None => {
            state
                .explicit_none_geometry_values
                .insert(entry.occurrence.clone());
        }
        GeometryValueConstruction::Reference { target } => {
            if let GeometryValueProgramTarget::Resolved(resolved) = target {
                if let Some((_, projection)) = resolved.loop_member.as_deref() {
                    // The same reached ordinal lookup distinguishes explicit
                    // optional absence from a missing/failed selected binder.
                    let selected =
                        super::scalar_expression_runtime::resolve_loop_member_geometry_snapshot(
                            state,
                            resolver,
                            source_order,
                            resolved,
                            None,
                        );
                    match selected {
                        Ok(None) => {
                            state
                                .explicit_none_geometry_values
                                .insert(entry.occurrence.clone());
                        }
                        Ok(Some(geometry)) => {
                            let value = if let Some(key) = projection.geometry_point_key.as_deref()
                            {
                                super::point_anchor::resolve_derived_point(geometry, key, state)
                                    .map(|point| json!({"kind":"point","x":point.x,"y":point.y}))
                            } else {
                                identity_free_geometry_value(geometry)
                            };
                            if let Some(value) = value {
                                state
                                    .computed_geometry_values
                                    .insert(entry.occurrence.clone(), value);
                            } else {
                                append_geometry_value_error(
                                    state,
                                    entry,
                                    "Geometry value reference is unavailable at runtime.",
                                );
                            }
                        }
                        Err(_) => append_geometry_value_error(
                            state,
                            entry,
                            "Geometry value reference is unavailable at runtime.",
                        ),
                    }
                    return;
                }
            }
            if entry.declared_interface_type == "point" || target.is_point() {
                let Some((x, y)) = target_point(target, resolver, state, source_order) else {
                    complete_absent_or_failed_reference(target, entry, state);
                    return;
                };
                state.computed_geometry_values.insert(
                    entry.occurrence.clone(),
                    json!({ "kind": "point", "x": x, "y": y }),
                );
                return;
            }
            let Some(geometry) = target_geometry(target, resolver, state, source_order) else {
                complete_absent_or_failed_reference(target, entry, state);
                return;
            };
            let Some(value) = identity_free_geometry_value(&geometry) else {
                append_geometry_value_error(
                    state,
                    entry,
                    "Geometry value reference is unavailable at runtime.",
                );
                return;
            };
            state
                .computed_geometry_values
                .insert(entry.occurrence.clone(), value);
        }
        GeometryValueConstruction::Coalesce { left, right } => {
            evaluate_geometry_value_branch(
                left,
                entry,
                resolver,
                state,
                source_order,
                path,
                GeometryValueBranchSelection::ProbeLeft,
            );
            if state
                .explicit_none_geometry_values
                .contains(entry.occurrence)
            {
                evaluate_geometry_value_branch(
                    right,
                    entry,
                    resolver,
                    state,
                    source_order,
                    path,
                    GeometryValueBranchSelection::Selected("right"),
                );
            } else if let Some(journal) = state.schedule_journal.as_mut() {
                journal.geometry_control(entry.occurrence, path, "left");
            }
        }
        GeometryValueConstruction::If {
            condition,
            then_branch,
            else_branch,
        } => {
            let Some(condition) = boolean_expression(condition, resolver, state, source_order)
            else {
                append_geometry_value_error(
                    state,
                    entry,
                    "Geometry value if condition is unavailable or not boolean.",
                );
                return;
            };
            evaluate_geometry_value_branch(
                if condition { then_branch } else { else_branch },
                entry,
                resolver,
                state,
                source_order,
                path,
                GeometryValueBranchSelection::Selected(if condition { "then" } else { "else" }),
            );
        }
        GeometryValueConstruction::Match { scrutinee, arms } => {
            if with_geometry_value_match_arm(
                scrutinee,
                arms,
                resolver,
                state,
                source_order,
                |arm, state| {
                    evaluate_geometry_value_branch(
                        &arm.expression,
                        entry,
                        resolver,
                        state,
                        source_order,
                        path,
                        GeometryValueBranchSelection::Selected(&format!("match:{}", arm.label)),
                    );
                    Some(())
                },
            )
            .is_none()
            {
                append_geometry_value_error(
                    state,
                    entry,
                    "Geometry value match scrutinee or selected binder is unavailable.",
                );
            }
        }
        _ => evaluate_geometry_value_leaf(construction, entry, resolver, state, source_order),
    }
}

fn evaluate_geometry_value_leaf(
    construction: &GeometryValueConstruction,
    entry: &GeometryValueProgramEntryView<'_>,
    resolver: &dyn ScalarDocumentBindingResolver,
    state: &mut EvaluationState,
    source_order: f64,
) {
    let value = match construction {
        GeometryValueConstruction::Coordinate { x, y } => {
            if entry.declared_interface_type != "point" {
                append_geometry_value_error(
                    state,
                    entry,
                    "Geometry value construction is incompatible with its declared interface type.",
                );
                return;
            }
            let x = number_expression(x, resolver, state, source_order);
            let y = number_expression(y, resolver, state, source_order);
            x.zip(y).map(|(x, y)| {
                let structural = coordinate_geometry_kernel(x, y);
                json!({ "kind": "point", "x": structural.x, "y": structural.y })
            })
        }
        GeometryValueConstruction::OffsetPoint { from, dx, dy } => {
            if entry.declared_interface_type != "point" {
                append_geometry_value_error(
                    state,
                    entry,
                    "Geometry value construction is incompatible with its declared interface type.",
                );
                return;
            }
            evaluate_point(from, resolver, state, source_order)
                .zip(number_expression(dx, resolver, state, source_order))
                .zip(number_expression(dy, resolver, state, source_order))
                .map(|((from, dx), dy)| {
                    let structural = offset_point_geometry_kernel(
                        StructuralPoint {
                            x: from.0,
                            y: from.1,
                        },
                        dx,
                        dy,
                    );
                    json!({ "kind": "point", "x": structural.x, "y": structural.y })
                })
        }
        GeometryValueConstruction::PolarPoint {
            from,
            angle_deg,
            distance,
        } => {
            if entry.declared_interface_type != "point" {
                append_geometry_value_error(
                    state,
                    entry,
                    "Geometry value construction is incompatible with its declared interface type.",
                );
                return;
            }
            evaluate_point(from, resolver, state, source_order)
                .zip(number_expression(angle_deg, resolver, state, source_order))
                .zip(number_expression(distance, resolver, state, source_order))
                .map(|(((x, y), angle_deg), distance)| {
                    let structural =
                        polar_point_geometry_kernel(StructuralPoint { x, y }, angle_deg, distance);
                    json!({ "kind": "point", "x": structural.x, "y": structural.y })
                })
        }
        GeometryValueConstruction::Between {
            start,
            end,
            placement,
        } => {
            if entry.declared_interface_type != "point" {
                append_geometry_value_error(
                    state,
                    entry,
                    "Geometry value construction is incompatible with its declared interface type.",
                );
                return;
            }
            let start = evaluate_point(start, resolver, state, source_order);
            let end = evaluate_point(end, resolver, state, source_order);
            let placement = evaluate_geometry_placement(placement, resolver, state, source_order);
            match (start, end, placement) {
                (Some(start), Some(end), Some((kind, value))) => {
                    let structural = division_point_geometry_kernel(
                        StructuralPoint {
                            x: start.0,
                            y: start.1,
                        },
                        StructuralPoint { x: end.0, y: end.1 },
                        kind,
                        value,
                    );
                    let Some(structural) = structural else {
                        append_geometry_value_error(
                            state,
                            entry,
                            "between construction cannot determine a distance direction because its endpoints coincide.",
                        );
                        return;
                    };
                    Some(json!({
                        "kind": "point",
                        "x": structural.x,
                        "y": structural.y
                    }))
                }
                _ => None,
            }
        }
        GeometryValueConstruction::OnLine {
            line,
            endpoint_key,
            placement,
        } => {
            if entry.declared_interface_type != "point" {
                append_geometry_value_error(
                    state,
                    entry,
                    "Geometry value construction is incompatible with its declared interface type.",
                );
                return;
            }
            let Some(geometry) = target_geometry(line, resolver, state, source_order) else {
                append_geometry_value_error(
                    state,
                    entry,
                    "onLine construction cannot determine a point from the referenced line. Specify a usable line-like geometry.",
                );
                return;
            };
            if !is_line_like_geometry(Some(&geometry)) {
                append_geometry_value_error(
                    state,
                    entry,
                    "onLine construction cannot determine a point from the referenced line. Specify a usable line-like geometry.",
                );
                return;
            }
            let Some((kind, value)) =
                evaluate_geometry_placement(placement, resolver, state, source_order)
            else {
                return;
            };
            let path_distance = match kind {
                DivisionPlacementKind::Distance => value,
                DivisionPlacementKind::Ratio => {
                    let Some(length) = geometry_length(&geometry) else {
                        append_geometry_value_error(
                            state,
                            entry,
                            "onLine construction cannot determine a point from the referenced line. Specify a usable line-like geometry.",
                        );
                        return;
                    };
                    length * value
                }
            };
            let Some((x, y)) =
                point_at_distance_from_endpoint(&geometry, endpoint_key, path_distance)
            else {
                append_geometry_value_error(
                    state,
                    entry,
                    "onLine construction cannot determine a point from the referenced line. Specify a usable line-like geometry.",
                );
                return;
            };
            Some(json!({ "kind": "point", "x": x, "y": y }))
        }
        GeometryValueConstruction::Intersection {
            line1,
            line2,
            index,
            extensions,
        } => {
            if entry.declared_interface_type != "point" {
                append_geometry_value_error(
                    state,
                    entry,
                    "Geometry value construction is incompatible with its declared interface type.",
                );
                return;
            }
            if same_geometry_source(line1, line2, resolver, state, source_order) {
                append_geometry_value_error(
                    state,
                    entry,
                    "intersection geometry value cannot intersect the same source geometry twice.",
                );
                return;
            }
            let Some(geometry1) = target_geometry(line1, resolver, state, source_order) else {
                append_geometry_value_error(
                    state,
                    entry,
                    "intersection geometry value inputs are unavailable or invalid.",
                );
                return;
            };
            let Some(geometry2) = target_geometry(line2, resolver, state, source_order) else {
                append_geometry_value_error(
                    state,
                    entry,
                    "intersection geometry value inputs are unavailable or invalid.",
                );
                return;
            };
            if !is_line_like_geometry(Some(&geometry1)) || !is_line_like_geometry(Some(&geometry2))
            {
                append_geometry_value_error(
                    state,
                    entry,
                    "intersection geometry value inputs are unavailable or invalid.",
                );
                return;
            }
            let Some(index) = number_expression(index, resolver, state, source_order) else {
                append_geometry_value_error(
                    state,
                    entry,
                    "intersection geometry value index must be a finite non-negative integer.",
                );
                return;
            };
            if !index.is_finite() || index.fract() != 0.0 || index < 0.0 {
                append_geometry_value_error(
                    state,
                    entry,
                    "intersection geometry value index must be a finite non-negative integer.",
                );
                return;
            }
            let Some(extensions) = boolean_expression(extensions, resolver, state, source_order)
            else {
                append_geometry_value_error(
                    state,
                    entry,
                    "intersection geometry value extensions must be boolean.",
                );
                return;
            };
            let Some(result) = find_line_intersections(&geometry1, &geometry2, extensions) else {
                append_geometry_value_error(
                    state,
                    entry,
                    "intersection geometry value inputs are unavailable or invalid.",
                );
                return;
            };
            if let Some(error) = result.error {
                append_geometry_value_error(state, entry, &error);
                return;
            }
            let Some(intersection) = result.intersections.get(index as usize) else {
                let message = if result.intersections.is_empty() {
                    "intersection geometry value could not find an intersection between the referenced geometry inputs. Check line1, line2, or extensions.".to_owned()
                } else {
                    format!(
                        "intersection geometry value index {} is unavailable. There are {} intersections.",
                        index,
                        result.intersections.len()
                    )
                };
                append_geometry_value_error(state, entry, &message);
                return;
            };
            Some(json!({ "kind": "point", "x": intersection.x, "y": intersection.y }))
        }
        GeometryValueConstruction::CommonTangent {
            first,
            second,
            tangent_kind,
            side,
        } => {
            if entry.declared_interface_type != "line" && entry.declared_interface_type != "path" {
                append_geometry_value_error(
                    state,
                    entry,
                    "Geometry value construction is incompatible with its declared interface type.",
                );
                return;
            }
            let first_geometry = target_geometry(first, resolver, state, source_order);
            let second_geometry = target_geometry(second, resolver, state, source_order);
            if first_geometry
                .as_ref()
                .and_then(|geometry| geometry.get("kind"))
                .and_then(Value::as_str)
                != Some("arcLine")
            {
                append_geometry_value_error(
                    state,
                    entry,
                    "first に円弧が指定されていません。共通接線には円弧を指定してください。",
                );
            }
            if second_geometry
                .as_ref()
                .and_then(|geometry| geometry.get("kind"))
                .and_then(Value::as_str)
                != Some("arcLine")
            {
                append_geometry_value_error(
                    state,
                    entry,
                    "second に円弧が指定されていません。共通接線には円弧を指定してください。",
                );
            }
            if first_geometry
                .as_ref()
                .and_then(|geometry| geometry.get("kind"))
                .and_then(Value::as_str)
                != Some("arcLine")
                || second_geometry
                    .as_ref()
                    .and_then(|geometry| geometry.get("kind"))
                    .and_then(Value::as_str)
                    != Some("arcLine")
            {
                return;
            }
            let first_geometry = first_geometry.expect("arcLine checked above");
            let second_geometry = second_geometry.expect("arcLine checked above");
            let first_center = StructuralPoint {
                x: first_geometry["center"]["x"].as_f64().unwrap_or(f64::NAN),
                y: first_geometry["center"]["y"].as_f64().unwrap_or(f64::NAN),
            };
            let second_center = StructuralPoint {
                x: second_geometry["center"]["x"].as_f64().unwrap_or(f64::NAN),
                y: second_geometry["center"]["y"].as_f64().unwrap_or(f64::NAN),
            };
            let first_radius = first_geometry
                .get("radius")
                .and_then(Value::as_f64)
                .unwrap_or(f64::NAN);
            let second_radius = second_geometry
                .get("radius")
                .and_then(Value::as_f64)
                .unwrap_or(f64::NAN);
            let Some(tangent_kind) =
                tangent_kind_expression(tangent_kind, resolver, state, source_order)
            else {
                append_geometry_value_error(
                    state,
                    entry,
                    "commonTangent geometry value kind must be external or internal.",
                );
                return;
            };
            let Some(side) = side_expression(side, resolver, state, source_order) else {
                append_geometry_value_error(
                    state,
                    entry,
                    "commonTangent geometry value side must be left or right.",
                );
                return;
            };
            let structural = match common_tangent_geometry_kernel(
                first_center,
                first_radius,
                second_center,
                second_radius,
                &tangent_kind,
                &side,
            ) {
                Ok(value) => value,
                Err(messages) => {
                    for message in messages {
                        append_geometry_value_error(state, entry, &message);
                    }
                    return;
                }
            };
            Some(json!({
                "kind": "line",
                "start": { "x": structural.start.x, "y": structural.start.y },
                "end": { "x": structural.end.x, "y": structural.end.y },
                "length": structural.length,
                "startAngleDeg": structural.start_angle_deg,
                "endAngleDeg": structural.end_angle_deg,
                "startTangentAngleDeg": structural.start_tangent_angle_deg,
                "endTangentAngleDeg": structural.end_tangent_angle_deg
            }))
        }
        GeometryValueConstruction::TangentOffset {
            line,
            base,
            angle_deg,
            curve_side,
            distance,
        } => {
            if entry.declared_interface_type != "point" {
                append_geometry_value_error(
                    state,
                    entry,
                    "Geometry value construction is incompatible with its declared interface type.",
                );
                return;
            }
            let Some(geometry) = target_geometry(line, resolver, state, source_order) else {
                append_geometry_value_error(
                    state,
                    entry,
                    "tangentOffset geometry value inputs are unavailable or invalid.",
                );
                return;
            };
            if !is_line_like_geometry(Some(&geometry)) {
                append_geometry_value_error(
                    state,
                    entry,
                    "tangentOffset geometry value inputs are unavailable or invalid.",
                );
                return;
            }
            let Some(base) = evaluate_point(base, resolver, state, source_order) else {
                append_geometry_value_error(
                    state,
                    entry,
                    "tangentOffset geometry value inputs are unavailable or invalid.",
                );
                return;
            };
            let Some(distance) = number_expression(distance, resolver, state, source_order) else {
                append_geometry_value_error(
                    state,
                    entry,
                    "tangentOffset geometry value inputs are unavailable or invalid.",
                );
                return;
            };
            let curve_side = if let Some(expression) = curve_side {
                let Some(curve_side) =
                    curve_side_expression(expression, resolver, state, source_order)
                else {
                    append_geometry_value_error(
                        state,
                        entry,
                        "tangentOffset geometry value curveSide must be convex or concave.",
                    );
                    return;
                };
                Some(curve_side)
            } else {
                None
            };
            let angle_deg = if curve_side.is_none() {
                match angle_deg {
                    Some(expression) => {
                        let Some(angle_deg) =
                            number_expression(expression, resolver, state, source_order)
                        else {
                            append_geometry_value_error(
                                state,
                                entry,
                                "tangentOffset geometry value angle must be a finite number.",
                            );
                            return;
                        };
                        Some(angle_deg)
                    }
                    None => Some(0.0),
                }
            } else {
                None
            };
            let result = tangent_offset_point_geometry_kernel(
                &geometry,
                Point {
                    x: base.0,
                    y: base.1,
                },
                curve_side.as_deref(),
                angle_deg,
                distance,
            );
            let point = match result {
                Ok(point) => point,
                Err(error) => {
                    append_geometry_value_error(
                        state,
                        entry,
                        &format!("tangentOffset geometry value {error}"),
                    );
                    return;
                }
            };
            Some(json!({ "kind": "point", "x": point.x, "y": point.y }))
        }
        GeometryValueConstruction::BezierExtremePoint {
            source,
            segment_index,
            direction,
        } => {
            if entry.declared_interface_type != "point" {
                append_geometry_value_error(
                    state,
                    entry,
                    "Geometry value construction is incompatible with its declared interface type.",
                );
                return;
            }
            let Some(geometry) = target_geometry(source, resolver, state, source_order) else {
                append_geometry_value_error(
                    state,
                    entry,
                    "Bezier feature-point construction requires a computed Bezier curve source.",
                );
                return;
            };
            if geometry.get("kind").and_then(Value::as_str) != Some("bezierCurve") {
                append_geometry_value_error(
                    state,
                    entry,
                    "Bezier feature-point construction requires a computed Bezier curve source.",
                );
                return;
            }
            let Some(segments) = geometry.get("segments").and_then(Value::as_array) else {
                append_geometry_value_error(
                    state,
                    entry,
                    "Bezier feature-point construction requires a computed Bezier curve source.",
                );
                return;
            };
            let Some(segment_index) =
                number_expression(segment_index, resolver, state, source_order)
            else {
                append_geometry_value_error(
                    state,
                    entry,
                    "bezierExtremePoint segmentIndex must be a finite number.",
                );
                return;
            };
            if !segment_index.is_finite() {
                append_geometry_value_error(
                    state,
                    entry,
                    "bezierExtremePoint segmentIndex must be a finite number.",
                );
                return;
            }
            if segment_index.fract() != 0.0 || segment_index < 0.0 {
                append_geometry_value_error(
                    state,
                    entry,
                    "bezierExtremePoint segmentIndex must be a non-negative integer.",
                );
                return;
            }
            if segment_index >= segments.len() as f64 {
                append_geometry_value_error(
                    state,
                    entry,
                    &format!(
                        "bezierExtremePoint segmentIndex {} is outside the source Bezier segment range ({} segments).",
                        segment_index,
                        segments.len()
                    ),
                );
                return;
            }
            let Some(direction_deg) = number_expression(direction, resolver, state, source_order)
            else {
                append_geometry_value_error(
                    state,
                    entry,
                    "bezierExtremePoint direction must be a finite number.",
                );
                return;
            };
            if !direction_deg.is_finite() {
                append_geometry_value_error(
                    state,
                    entry,
                    "bezierExtremePoint direction must be a finite number.",
                );
                return;
            }
            let direction_rad = degrees_to_radians(normalize_degrees_360(direction_deg));
            let direction = Point {
                x: direction_rad.cos(),
                y: direction_rad.sin(),
            };
            let Some(point) = bezier_extreme_point_at(&segments[segment_index as usize], direction)
            else {
                append_geometry_value_error(
                    state,
                    entry,
                    "Bezier feature-point construction requires a computed Bezier curve source.",
                );
                return;
            };
            Some(json!({ "kind": "point", "x": point.x, "y": point.y }))
        }
        GeometryValueConstruction::BezierBulgePoint {
            source,
            segment_index,
        } => {
            if entry.declared_interface_type != "point" {
                append_geometry_value_error(
                    state,
                    entry,
                    "Geometry value construction is incompatible with its declared interface type.",
                );
                return;
            }
            let Some(geometry) = target_geometry(source, resolver, state, source_order) else {
                append_geometry_value_error(
                    state,
                    entry,
                    "Bezier feature-point construction requires a computed Bezier curve source.",
                );
                return;
            };
            if geometry.get("kind").and_then(Value::as_str) != Some("bezierCurve") {
                append_geometry_value_error(
                    state,
                    entry,
                    "Bezier feature-point construction requires a computed Bezier curve source.",
                );
                return;
            }
            let Some(segments) = geometry.get("segments").and_then(Value::as_array) else {
                append_geometry_value_error(
                    state,
                    entry,
                    "Bezier feature-point construction requires a computed Bezier curve source.",
                );
                return;
            };
            let Some(segment_index) =
                number_expression(segment_index, resolver, state, source_order)
            else {
                append_geometry_value_error(
                    state,
                    entry,
                    "bezierBulgePoint segmentIndex must be a finite number.",
                );
                return;
            };
            if !segment_index.is_finite() {
                append_geometry_value_error(
                    state,
                    entry,
                    "bezierBulgePoint segmentIndex must be a finite number.",
                );
                return;
            }
            if segment_index.fract() != 0.0 || segment_index < 0.0 {
                append_geometry_value_error(
                    state,
                    entry,
                    "bezierBulgePoint segmentIndex must be a non-negative integer.",
                );
                return;
            }
            if segment_index >= segments.len() as f64 {
                append_geometry_value_error(
                    state,
                    entry,
                    &format!(
                        "bezierBulgePoint segmentIndex {} is outside the source Bezier segment range ({} segments).",
                        segment_index,
                        segments.len()
                    ),
                );
                return;
            }
            let Some(point) = bezier_bulge_point_at(&segments[segment_index as usize]) else {
                append_geometry_value_error(
                    state,
                    entry,
                    "bezierBulgePoint selected segment has coincident endpoints, so its bulge chord is undefined.",
                );
                return;
            };
            Some(json!({ "kind": "point", "x": point.x, "y": point.y }))
        }
        GeometryValueConstruction::Segment { start, end } => {
            if entry.declared_interface_type != "line" && entry.declared_interface_type != "path" {
                append_geometry_value_error(
                    state,
                    entry,
                    "Geometry value construction is incompatible with its declared interface type.",
                );
                return;
            }
            evaluate_point(start, resolver, state, source_order)
                .zip(evaluate_point(end, resolver, state, source_order))
                .map(|(start, end)| segment_json(start, end))
        }
        GeometryValueConstruction::PolarLine {
            start,
            angle_deg,
            length,
        } => {
            if entry.declared_interface_type != "line" && entry.declared_interface_type != "path" {
                append_geometry_value_error(
                    state,
                    entry,
                    "Geometry value construction is incompatible with its declared interface type.",
                );
                return;
            }
            evaluate_point(start, resolver, state, source_order)
                .zip(number_expression(angle_deg, resolver, state, source_order))
                .zip(number_expression(length, resolver, state, source_order))
                .map(|(((x, y), angle_deg), length)| {
                    let structural =
                        polar_line_geometry_kernel(StructuralPoint { x, y }, angle_deg, length);
                    json!({
                        "kind": "line",
                        "start": { "x": structural.start.x, "y": structural.start.y },
                        "end": { "x": structural.end.x, "y": structural.end.y },
                        "length": structural.length,
                        "startAngleDeg": structural.start_angle_deg,
                        "endAngleDeg": structural.end_angle_deg,
                        "startTangentAngleDeg": structural.start_tangent_angle_deg,
                        "endTangentAngleDeg": structural.end_tangent_angle_deg
                    })
                })
        }
        GeometryValueConstruction::Arc {
            center,
            radius,
            start_angle_deg,
            end_angle_deg,
            direction,
        } => {
            if entry.declared_interface_type != "path" {
                append_geometry_value_error(
                    state,
                    entry,
                    "Geometry value construction is incompatible with its declared interface type.",
                );
                return;
            }
            let center = evaluate_point(center, resolver, state, source_order);
            let radius = number_expression(radius, resolver, state, source_order);
            let start_angle_deg = number_expression(start_angle_deg, resolver, state, source_order);
            let end_angle_deg = number_expression(end_angle_deg, resolver, state, source_order);
            let direction = choice_expression(direction, resolver, state, source_order);
            match (center, radius, start_angle_deg, end_angle_deg, direction) {
                (
                    Some(center),
                    Some(radius),
                    Some(start_angle_deg),
                    Some(end_angle_deg),
                    Some(direction),
                ) => {
                    if radius.partial_cmp(&0.0) != Some(std::cmp::Ordering::Greater) {
                        append_geometry_value_error(
                            state,
                            entry,
                            "円弧の半径は0より大きい値で指定してください。",
                        );
                        return;
                    }
                    let structural = direct_arc_geometry_kernel(
                        StructuralPoint {
                            x: center.0,
                            y: center.1,
                        },
                        radius,
                        start_angle_deg,
                        end_angle_deg,
                        &direction,
                    );
                    Some(json!({
                        "kind": "arcLine",
                        "center": { "x": structural.center.x, "y": structural.center.y },
                        "start": { "x": structural.start.x, "y": structural.start.y },
                        "end": { "x": structural.end.x, "y": structural.end.y },
                        "radius": structural.radius,
                        "startAngleDeg": structural.start_angle_deg,
                        "endAngleDeg": structural.end_angle_deg,
                        "startTangentAngleDeg": structural.start_tangent_angle_deg,
                        "endTangentAngleDeg": structural.end_tangent_angle_deg,
                        "sweepAngleDeg": structural.sweep_angle_deg,
                        "length": structural.length
                    }))
                }
                _ => None,
            }
        }
        GeometryValueConstruction::Through {
            point1,
            point2,
            point3,
            start_angle_deg,
            end_angle_deg,
        } => {
            if entry.declared_interface_type != "path" {
                append_geometry_value_error(
                    state,
                    entry,
                    "Geometry value construction is incompatible with its declared interface type.",
                );
                return;
            }
            let point1 = evaluate_point(point1, resolver, state, source_order);
            let point2 = evaluate_point(point2, resolver, state, source_order);
            let point3 = evaluate_point(point3, resolver, state, source_order);
            let start_angle_deg = number_expression(start_angle_deg, resolver, state, source_order);
            let end_angle_deg = number_expression(end_angle_deg, resolver, state, source_order);
            match (point1, point2, point3, start_angle_deg, end_angle_deg) {
                (
                    Some(point1),
                    Some(point2),
                    Some(point3),
                    Some(start_angle_deg),
                    Some(end_angle_deg),
                ) => {
                    let structural = through_arc_geometry_kernel(
                        StructuralPoint {
                            x: point1.0,
                            y: point1.1,
                        },
                        StructuralPoint {
                            x: point2.0,
                            y: point2.1,
                        },
                        StructuralPoint {
                            x: point3.0,
                            y: point3.1,
                        },
                        start_angle_deg,
                        end_angle_deg,
                    );
                    let Some(structural) = structural else {
                        append_geometry_value_error(
                            state,
                            entry,
                            "点1・点2・点3から円を作れません。3点が重複しているか、一直線上にあります。別の3点を指定してください。",
                        );
                        return;
                    };
                    Some(json!({
                        "kind": "arcLine",
                        "center": { "x": structural.center.x, "y": structural.center.y },
                        "start": { "x": structural.start.x, "y": structural.start.y },
                        "end": { "x": structural.end.x, "y": structural.end.y },
                        "radius": structural.radius,
                        "startAngleDeg": structural.start_angle_deg,
                        "endAngleDeg": structural.end_angle_deg,
                        "startTangentAngleDeg": structural.start_tangent_angle_deg,
                        "endTangentAngleDeg": structural.end_tangent_angle_deg,
                        "sweepAngleDeg": structural.sweep_angle_deg,
                        "length": structural.length
                    }))
                }
                _ => None,
            }
        }
        GeometryValueConstruction::Bezier {
            start,
            end,
            start_angle_deg,
            start_length,
            end_angle_deg,
            end_length,
            intermediates,
        } => {
            if entry.declared_interface_type != "path" {
                append_geometry_value_error(
                    state,
                    entry,
                    "Geometry value construction is incompatible with its declared interface type.",
                );
                return;
            }
            let start = evaluate_point(start, resolver, state, source_order);
            let end = evaluate_point(end, resolver, state, source_order);
            let start_angle_deg = number_expression(start_angle_deg, resolver, state, source_order);
            let start_length = number_expression(start_length, resolver, state, source_order);
            let end_angle_deg = number_expression(end_angle_deg, resolver, state, source_order);
            let end_length = number_expression(end_length, resolver, state, source_order);
            let intermediates = intermediates
                .iter()
                .map(|intermediate| {
                    evaluate_point(&intermediate.point, resolver, state, source_order)
                        .zip(number_expression(
                            &intermediate.angle_deg,
                            resolver,
                            state,
                            source_order,
                        ))
                        .zip(number_expression(
                            &intermediate.incoming_length,
                            resolver,
                            state,
                            source_order,
                        ))
                        .zip(number_expression(
                            &intermediate.outgoing_length,
                            resolver,
                            state,
                            source_order,
                        ))
                        .map(|(((point, angle_deg), incoming_length), outgoing_length)| {
                            (
                                point.0,
                                point.1,
                                angle_deg,
                                incoming_length,
                                outgoing_length,
                            )
                        })
                })
                .collect::<Option<Vec<_>>>();
            let Some((
                start,
                end,
                start_angle_deg,
                start_length,
                end_angle_deg,
                end_length,
                intermediates,
            )) = start
                .zip(end)
                .zip(start_angle_deg)
                .zip(start_length)
                .zip(end_angle_deg)
                .zip(end_length)
                .zip(intermediates)
                .map(
                    |(
                        (
                            ((((start, end), start_angle_deg), start_length), end_angle_deg),
                            end_length,
                        ),
                        intermediates,
                    )| {
                        (
                            start,
                            end,
                            start_angle_deg,
                            start_length,
                            end_angle_deg,
                            end_length,
                            intermediates,
                        )
                    },
                )
            else {
                append_geometry_value_error(
                    state,
                    entry,
                    "Bezier geometry value construction inputs are unavailable or invalid.",
                );
                return;
            };
            let Some(value) = bezier_json(
                start,
                end,
                start_angle_deg,
                start_length,
                end_angle_deg,
                end_length,
                &intermediates,
            ) else {
                append_geometry_value_error(
                    state,
                    entry,
                    "Bezier geometry value construction inputs are unavailable or invalid.",
                );
                return;
            };
            Some(value)
        }
        GeometryValueConstruction::Polyline {
            points,
            collection,
            closed,
        } => {
            if entry.declared_interface_type != "path" {
                append_geometry_value_error(
                    state,
                    entry,
                    "Geometry value construction is incompatible with its declared interface type.",
                );
                return;
            }
            let closed = boolean_expression(closed, resolver, state, source_order);
            let points = if let Some(collection) = collection {
                super::line_geometry_input::materialize_collection_node(
                    collection,
                    Some(resolver),
                    state,
                    Some(source_order),
                )
                .ok()
                .and_then(|targets| {
                    targets
                        .iter()
                        .map(|target| point_from_input_target(target, state, None, None))
                        .collect::<Option<Vec<_>>>()
                })
            } else {
                points
                    .iter()
                    .map(|point| evaluate_point(point, resolver, state, source_order))
                    .collect()
            };
            let Some((closed, points)) = closed.zip(points) else {
                append_geometry_value_error(
                    state,
                    entry,
                    "Polyline geometry value construction inputs are unavailable or invalid.",
                );
                return;
            };
            let structural_points = points
                .iter()
                .map(|point| StructuralPoint {
                    x: point.0,
                    y: point.1,
                })
                .collect::<Vec<_>>();
            let Some(value) = polyline_json(&structural_points, closed) else {
                append_geometry_value_error(
                    state,
                    entry,
                    &format!(
                        "Polyline geometry value construction requires at least {} finite points.",
                        if closed { 3 } else { 2 }
                    ),
                );
                return;
            };
            Some(value)
        }
        GeometryValueConstruction::ExtractInterval {
            source,
            left,
            right,
        } => {
            if entry.declared_interface_type != "path" {
                append_geometry_value_error(
                    state,
                    entry,
                    "Geometry value construction is incompatible with its declared interface type.",
                );
                return;
            }
            let Some(source) = target_geometry(source, resolver, state, source_order) else {
                append_extract_error(
                    state,
                    entry,
                    "Extract interval source is unavailable at runtime.",
                    "unavailable-source",
                    None,
                );
                return;
            };
            let boundary =
                |bound: &GeometryValueExtractBound, state: &mut EvaluationState| match bound {
                    GeometryValueExtractBound::Start => Some(ExtractBoundary::Start),
                    GeometryValueExtractBound::End => Some(ExtractBoundary::End),
                    GeometryValueExtractBound::Point(point) => {
                        evaluate_point(point, resolver, state, source_order)
                            .map(|(x, y)| ExtractBoundary::Point(Point { x, y }))
                    }
                };
            let left = boundary(left, state);
            let right = boundary(right, state);
            let (Some(left), Some(right)) = (&left, &right) else {
                append_extract_error(
                    state,
                    entry,
                    "Extract interval boundary is unavailable at runtime.",
                    "unavailable-boundary",
                    Some(if left.is_none() { "left" } else { "right" }),
                );
                return;
            };
            match extract_path_interval(&source, left, right, "", "") {
                Ok(result) => identity_free_geometry_value(&result.geometry).map(|mut value| {
                    value["extractionStations"] = json!({
                        "left": { "segmentIndex": result.left.0, "t": result.left.1 },
                        "right": { "segmentIndex": result.right.0, "t": result.right.1 }
                    });
                    value
                }),
                Err(error) => {
                    append_extract_error(
                        state,
                        entry,
                        &format!("Extract interval failed: {}.", error.code),
                        error.code,
                        error.boundary,
                    );
                    return;
                }
            }
        }
        GeometryValueConstruction::JoinedPath {
            paths,
            collection,
            closed,
        } => {
            if entry.declared_interface_type != "path" {
                append_geometry_value_error(
                    state,
                    entry,
                    "Geometry value construction is incompatible with its declared interface type.",
                );
                return;
            }
            let Some(closed) = boolean_expression(closed, resolver, state, source_order) else {
                append_geometry_value_error(
                    state,
                    entry,
                    "Join geometry value construction inputs are unavailable or invalid.",
                );
                return;
            };
            let Some(geometries) = geometry_value_source_list(
                paths,
                collection.as_deref(),
                resolver,
                state,
                source_order,
            ) else {
                append_geometry_value_error(
                    state,
                    entry,
                    "Join geometry value construction inputs are unavailable or invalid.",
                );
                return;
            };
            let value = match joined_path_json(&geometries, closed) {
                Ok(value) => value,
                Err(error) => {
                    append_geometry_value_error(state, entry, &error);
                    return;
                }
            };
            Some(value)
        }
        GeometryValueConstruction::TransformCopy {
            start_point,
            end_point,
            scale,
            angle_deg,
            mirror_x,
            source,
        } => {
            if entry.declared_interface_type != "path" && entry.declared_interface_type != "point" {
                append_geometry_value_error(
                    state,
                    entry,
                    "Geometry value construction is incompatible with its declared interface type.",
                );
                return;
            }
            let Some(start_point) = evaluate_point(start_point, resolver, state, source_order)
            else {
                append_geometry_value_error(
                    state,
                    entry,
                    "transformCopy geometry value construction inputs are unavailable or invalid.",
                );
                return;
            };
            let end_point = match end_point {
                Some(point) => evaluate_point(point, resolver, state, source_order),
                None => Some(start_point),
            };
            let Some(end_point) = end_point else {
                append_geometry_value_error(
                    state,
                    entry,
                    "transformCopy geometry value construction inputs are unavailable or invalid.",
                );
                return;
            };
            let Some(scale) = number_expression(scale, resolver, state, source_order) else {
                append_geometry_value_error(
                    state,
                    entry,
                    "transformCopy geometry value construction scale must be a finite positive number.",
                );
                return;
            };
            if !scale.is_finite() || scale <= 0.0 {
                append_geometry_value_error(
                    state,
                    entry,
                    "transformCopy geometry value construction scale must be a finite positive number.",
                );
                return;
            }
            let Some(angle_deg) = number_expression(angle_deg, resolver, state, source_order)
            else {
                append_geometry_value_error(
                    state,
                    entry,
                    "transformCopy geometry value construction angleDeg must be a finite number.",
                );
                return;
            };
            let Some(mirror_x) = boolean_expression(mirror_x, resolver, state, source_order) else {
                append_geometry_value_error(
                    state,
                    entry,
                    "transformCopy geometry value construction mirrorX must be boolean.",
                );
                return;
            };
            let transform = LineTransform::move_between(
                super::offset_types::OffsetPoint {
                    x: start_point.0,
                    y: start_point.1,
                },
                super::offset_types::OffsetPoint {
                    x: end_point.0,
                    y: end_point.1,
                },
                angle_deg,
                mirror_x,
                scale,
            );
            if entry.declared_interface_type == "point" {
                let Some((x, y)) = target_point(source, resolver, state, source_order) else {
                    append_geometry_value_error(
                        state,
                        entry,
                        "transformCopy member source is unavailable or invalid.",
                    );
                    return;
                };
                transform
                    .apply(super::offset_types::OffsetPoint { x, y })
                    .map(|p| json!({ "kind": "point", "x": p.x, "y": p.y }))
            } else {
                let Some(geometry) = target_geometry(source, resolver, state, source_order)
                    .filter(|geometry| is_line_like_geometry(Some(geometry)))
                else {
                    append_geometry_value_error(
                        state,
                        entry,
                        "transformCopy member source is unavailable or non-line-like.",
                    );
                    return;
                };
                let source_segments = source_segments_for_geometry(&geometry);
                let Some(mut value) =
                    copied_offset_line_geometry_value(&source_segments, &transform)
                else {
                    append_geometry_value_error(
                        state,
                        entry,
                        "transformCopy geometry value construction produced no transformed segments.",
                    );
                    return;
                };
                value["closed"] = json!(geometry
                    .get("closed")
                    .and_then(Value::as_bool)
                    .unwrap_or(false));
                Some(value)
            }
        }
        GeometryValueConstruction::MirrorCopy {
            axis1,
            axis2,
            base_lines,
        } => {
            if entry.declared_interface_type != "path" {
                append_geometry_value_error(
                    state,
                    entry,
                    "Geometry value construction is incompatible with its declared interface type.",
                );
                return;
            }
            let Some(axis1) = evaluate_point(axis1, resolver, state, source_order) else {
                append_geometry_value_error(
                    state,
                    entry,
                    "mirrorCopy geometry value construction axis points are unavailable or invalid.",
                );
                return;
            };
            let Some(axis2) = evaluate_point(axis2, resolver, state, source_order) else {
                append_geometry_value_error(
                    state,
                    entry,
                    "mirrorCopy geometry value construction axis points are unavailable or invalid.",
                );
                return;
            };
            let axis1 = super::offset_types::OffsetPoint {
                x: axis1.0,
                y: axis1.1,
            };
            let axis2 = super::offset_types::OffsetPoint {
                x: axis2.0,
                y: axis2.1,
            };
            if line_length(axis1, axis2) <= EPSILON {
                append_geometry_value_error(
                    state,
                    entry,
                    "mirrorCopy geometry value construction requires two distinct axis points.",
                );
                return;
            }
            let source_segments = match copy_source_segments(
                base_lines,
                resolver,
                state,
                source_order,
            ) {
                Ok(segments) => segments,
                Err(reason) => {
                    let message = if reason.contains("continuous") {
                        "mirrorCopy geometry value construction baseLines are not continuous in the specified order."
                    } else {
                        "mirrorCopy geometry value construction inputs are unavailable, non-line-like, or contain no segments."
                    };
                    append_geometry_value_error(state, entry, message);
                    return;
                }
            };
            let Some(transform) = LineTransform::reflect(axis1, axis2) else {
                append_geometry_value_error(
                    state,
                    entry,
                    "mirrorCopy geometry value construction requires two distinct axis points.",
                );
                return;
            };
            let Some(value) = copied_offset_line_geometry_value(&source_segments, &transform)
            else {
                append_geometry_value_error(
                    state,
                    entry,
                    "mirrorCopy geometry value construction produced no transformed segments.",
                );
                return;
            };
            Some(value)
        }
        GeometryValueConstruction::OffsetPath {
            sources,
            collection,
            distance,
            side,
            closed,
            suppress_trim_warnings,
        } => {
            if entry.declared_interface_type != "path" {
                append_geometry_value_error(
                    state,
                    entry,
                    "Geometry value construction is incompatible with its declared interface type.",
                );
                return;
            }
            let distance = number_expression(distance, resolver, state, source_order);
            let side = side_expression(side, resolver, state, source_order);
            let closed = boolean_expression(closed, resolver, state, source_order);
            let suppress_trim_warnings =
                boolean_expression(suppress_trim_warnings, resolver, state, source_order);
            let base_geometries = geometry_value_source_list(
                sources,
                collection.as_deref(),
                resolver,
                state,
                source_order,
            );
            let Some((distance, side, closed, suppress_trim_warnings, base_geometries)) = distance
                .zip(side)
                .zip(closed)
                .zip(suppress_trim_warnings)
                .zip(base_geometries)
                .map(
                    |((((distance, side), closed), suppress_trim_warnings), base_geometries)| {
                        (
                            distance,
                            side,
                            closed,
                            suppress_trim_warnings,
                            base_geometries,
                        )
                    },
                )
            else {
                append_geometry_value_error(
                    state,
                    entry,
                    "Offset geometry value construction inputs are unavailable or invalid.",
                );
                return;
            };
            if base_geometries
                .iter()
                .any(|geometry| !is_line_like_geometry(Some(geometry)))
            {
                append_geometry_value_error(
                    state,
                    entry,
                    "Offset geometry value construction inputs are unavailable or invalid.",
                );
                return;
            }
            let result = build_offset_line_geometry(
                "",
                "geometry value",
                Vec::new(),
                &base_geometries,
                if side == "right" { distance } else { -distance },
                closed,
                suppress_trim_warnings,
            );
            if let Some(error) = result.error {
                append_geometry_value_error(state, entry, &error);
                return;
            }
            result
                .geometry
                .and_then(|geometry| identity_free_geometry_value(&geometry))
        }
        _ => None,
    };
    if let Some(value) = value {
        state
            .computed_geometry_values
            .insert(entry.occurrence.clone(), value);
    }
}

fn append_geometry_value_error(
    state: &mut EvaluationState,
    entry: &GeometryValueProgramEntryView<'_>,
    message: &str,
) {
    state
        .geometry_value_errors
        .push(GeometryValueEvaluationError {
            occurrence: entry.occurrence.clone(),
            message: message.to_owned(),
            extract: None,
        });
}

fn append_extract_error(
    state: &mut EvaluationState,
    entry: &GeometryValueProgramEntryView<'_>,
    message: &str,
    code: &str,
    boundary: Option<&str>,
) {
    let mut detail = json!({ "code": code });
    if let Some(boundary) = boundary {
        detail["boundary"] = json!(boundary);
    }
    state
        .geometry_value_errors
        .push(GeometryValueEvaluationError {
            occurrence: entry.occurrence.clone(),
            message: message.to_owned(),
            extract: Some(detail),
        });
}
