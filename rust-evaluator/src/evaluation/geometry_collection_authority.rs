//! The Rust IPC boundary joins geometry collection matches to the already
//! validated scalar collection cardinality graph. Traverse typed input
//! operands and carry plans once, before execution.
use super::line_geometry_input::GeometryInputTargets;
use super::types::{EvaluationCommandError, GeometryInputCollectionNode, GeometryInputTarget};
use std::collections::{HashMap, HashSet};

fn invalid(message: impl Into<String>) -> EvaluationCommandError {
    EvaluationCommandError {
        code: "geometry-input-targets-invalid".to_owned(),
        message: message.into(),
    }
}

/// A collection match is the geometry view of the existing validated cardinality
/// projection. Its lexical binder cannot be a second independently supplied identity.
pub(crate) fn validate_geometry_collection_match_authority(
    nodes: &HashMap<String, GeometryInputCollectionNode>,
    input_targets: &GeometryInputTargets,
    geometry_program: &[super::geometry_value_runtime::GeometryValueProgramEntry],
    versions: Option<&super::scalars::ValidatedBindingVersions>,
    scalar_collections: &[super::scalars::ValidatedScalarProgramCollection],
) -> Result<(), EvaluationCommandError> {
    use super::geometry_value_runtime::{
        GeometryValueConstruction as Construction, GeometryValueExtractBound as Bound,
        GeometryValuePoint as Point, GeometryValueProgramTarget as ProgramTarget,
    };
    use super::scalars::{
        ValidatedImmutableGeometryCarryTargetPlan, ValidatedImmutableGeometryCollectionSource,
        ValidatedScalarProgramCollectionValue,
    };
    type Projection<'a> = HashMap<&'a str, &'a ValidatedScalarProgramCollectionValue>;
    fn visit_program_target(
        target: &ProgramTarget,
        projection: &Projection<'_>,
    ) -> Result<(), EvaluationCommandError> {
        if let ProgramTarget::CollectionIndex { target, .. } = target {
            visit_target(target, projection)?;
        }
        Ok(())
    }
    fn visit_point(
        point: &Point,
        projection: &Projection<'_>,
    ) -> Result<(), EvaluationCommandError> {
        if let Point::Target(target) = point {
            visit_program_target(target, projection)?;
        }
        Ok(())
    }
    fn visit_program(
        program: &Construction,
        projection: &Projection<'_>,
    ) -> Result<(), EvaluationCommandError> {
        match program {
            Construction::None | Construction::Coordinate { .. } => {}
            Construction::Reference { target } => visit_program_target(target, projection)?,
            Construction::Coalesce { left, right } => {
                visit_program(left, projection)?;
                visit_program(right, projection)?;
            }
            Construction::If {
                then_branch,
                else_branch,
                ..
            } => {
                visit_program(then_branch, projection)?;
                visit_program(else_branch, projection)?;
            }
            Construction::Match { arms, .. } => {
                for arm in arms {
                    visit_program(&arm.expression, projection)?;
                }
            }
            Construction::OffsetPoint { from, .. } | Construction::PolarPoint { from, .. } => {
                visit_point(from, projection)?
            }
            Construction::Between { start, end, .. } | Construction::Segment { start, end } => {
                visit_point(start, projection)?;
                visit_point(end, projection)?;
            }
            Construction::OnLine { line, .. } => visit_program_target(line, projection)?,
            Construction::Intersection { line1, line2, .. } => {
                visit_program_target(line1, projection)?;
                visit_program_target(line2, projection)?;
            }
            Construction::CommonTangent { first, second, .. } => {
                visit_program_target(first, projection)?;
                visit_program_target(second, projection)?;
            }
            Construction::TangentOffset { line, base, .. } => {
                visit_program_target(line, projection)?;
                visit_point(base, projection)?;
            }
            Construction::BezierExtremePoint { source, .. }
            | Construction::BezierBulgePoint { source, .. } => {
                visit_program_target(source, projection)?
            }
            Construction::PolarLine { start, .. } => visit_point(start, projection)?,
            Construction::Arc { center, .. } => visit_point(center, projection)?,
            Construction::Through {
                point1,
                point2,
                point3,
                ..
            } => {
                for point in [point1, point2, point3] {
                    visit_point(point, projection)?;
                }
            }
            Construction::Bezier {
                start,
                end,
                intermediates,
                ..
            } => {
                visit_point(start, projection)?;
                visit_point(end, projection)?;
                for intermediate in intermediates {
                    visit_point(&intermediate.point, projection)?;
                }
            }
            Construction::Polyline {
                points, collection, ..
            } => {
                for point in points {
                    visit_point(point, projection)?;
                }
                if let Some(node) = collection {
                    visit(node, projection)?;
                }
            }
            Construction::OffsetPath {
                sources,
                collection,
                ..
            }
            | Construction::JoinedPath {
                paths: sources,
                collection,
                ..
            } => {
                for target in sources {
                    visit_program_target(target, projection)?;
                }
                if let Some(node) = collection {
                    visit(node, projection)?;
                }
            }
            Construction::ExtractInterval {
                source,
                left,
                right,
            } => {
                visit_program_target(source, projection)?;
                for bound in [left, right] {
                    if let Bound::Point(point) = bound {
                        visit_point(point, projection)?;
                    }
                }
            }
            Construction::TransformCopy {
                start_point,
                end_point,
                source,
                ..
            } => {
                visit_point(start_point, projection)?;
                if let Some(point) = end_point {
                    visit_point(point, projection)?;
                }
                visit_program_target(source, projection)?;
            }
            Construction::MirrorCopy {
                axis1,
                axis2,
                base_lines,
            } => {
                visit_point(axis1, projection)?;
                visit_point(axis2, projection)?;
                for target in base_lines {
                    visit_program_target(target, projection)?;
                }
            }
        }
        Ok(())
    }
    fn visit_carry(
        plan: &ValidatedImmutableGeometryCarryTargetPlan,
        projection: &Projection<'_>,
    ) -> Result<(), EvaluationCommandError> {
        match plan {
            ValidatedImmutableGeometryCarryTargetPlan::Target(_) => {}
            ValidatedImmutableGeometryCarryTargetPlan::Construction { construction, .. } => {
                visit_program(construction, projection)?
            }
            ValidatedImmutableGeometryCarryTargetPlan::If {
                then_target,
                else_target,
                ..
            } => {
                visit_carry(then_target, projection)?;
                visit_carry(else_target, projection)?;
            }
            ValidatedImmutableGeometryCarryTargetPlan::Match { arms, .. } => {
                for (_, arm) in arms {
                    visit_carry(arm, projection)?;
                }
            }
        }
        Ok(())
    }
    // Geometry maps have a cardinality alias in the scalar graph. Keep
    // that alias edge distinct from ordinary declaration aliases: a map is
    // not the same geometry as its source even though their lengths agree.
    fn map_projection_id(source_statement_id: &str, instance_path: &[String]) -> String {
        let (statement, suffix) = source_statement_id
            .split_once(":map:")
            .map_or((source_statement_id, String::new()), |(owner, branch)| {
                (owner, format!(":{branch}"))
            });
        let owner = if instance_path.is_empty() {
            statement.to_owned()
        } else {
            let mut parts = instance_path.to_vec();
            parts.push(statement.to_owned());
            format!(
                "module-collection:{}",
                super::conditional_dependency_runtime::encode_identity_tuple(&parts)
            )
        };
        format!("{owner}{suffix}")
    }
    fn projection_edge<'a>(value: &'a ValidatedScalarProgramCollectionValue) -> Option<&'a str> {
        match value {
            ValidatedScalarProgramCollectionValue::Alias(next) => Some(next),
            ValidatedScalarProgramCollectionValue::RecordField {
                source_value_id, ..
            } => Some(source_value_id),
            _ => None,
        }
    }
    fn verify_map_source(
        source: &super::types::GeometryInputCollectionSource,
        map_id: &str,
        projection: &Projection<'_>,
    ) -> Result<(), EvaluationCommandError> {
        use super::types::GeometryInputCollectionSource as Source;
        let Some(ValidatedScalarProgramCollectionValue::GeometryMapCardinality(expected_source)) =
            projection.get(map_id).copied()
        else {
            return Err(invalid(format!(
                "geometry collection map disagrees with collection owner {map_id}"
            )));
        };
        match source {
            Source::Node(node) => verify_owner(node, expected_source, projection),
            Source::Value(id) | Source::Scalar { value_id: id, .. } => {
                if id != expected_source {
                    return Err(invalid(
                        "geometry collection map source disagrees with collection owner",
                    ));
                }
                Ok(())
            }
        }
    }
    // Follow the canonical owner route in both directions. A geometry control
    // cannot replace another owner's node, and a required canonical control
    // cannot disappear merely because the received child is a Leaf or None.
    fn verify_owner(
        node: &GeometryInputCollectionNode,
        value_id: &str,
        projection: &Projection<'_>,
    ) -> Result<(), EvaluationCommandError> {
        let map_id = match node {
            GeometryInputCollectionNode::GeometryValueMap {
                source_statement_id,
                instance_path,
                ..
            } => Some(map_projection_id(source_statement_id, instance_path)),
            _ => None,
        };
        let mut id = value_id;
        let mut seen = HashSet::new();
        loop {
            if let GeometryInputCollectionNode::GeometryValueMap { source, .. } = node {
                if map_id.as_deref() == Some(id) {
                    return verify_map_source(source, id, projection);
                }
            }
            let Some(next) = projection.get(id).copied().and_then(projection_edge) else {
                break;
            };
            if !seen.insert(id) {
                return Err(invalid("geometry collection match authority alias cycle"));
            }
            id = next;
        }
        if let Some(map_id) = map_id {
            return Err(invalid(format!(
                "geometry collection map disagrees with collection owner {value_id} ({map_id})"
            )));
        }
        match (node, projection.get(id).copied()) {
            (
                GeometryInputCollectionNode::Match {
                    match_value_id,
                    arms,
                    ..
                },
                Some(ValidatedScalarProgramCollectionValue::Match {
                    arms: scalar_arms, ..
                }),
            ) => {
                if match_value_id != id {
                    return Err(invalid(
                        "geometry collection matchValueId disagrees with collection owner",
                    ));
                }
                for (label, child) in arms {
                    let arm = scalar_arms
                        .iter()
                        .find(|arm| &arm.label == label)
                        .ok_or_else(|| {
                            invalid("geometry collection match arm is not in scalar authority")
                        })?;
                    verify_owner(child, &arm.value_id, projection)?;
                }
            }
            (
                GeometryInputCollectionNode::If {
                    condition,
                    then_branch,
                    else_branch,
                    ..
                },
                Some(ValidatedScalarProgramCollectionValue::If {
                    condition: scalar_condition,
                    then_value_id,
                    else_value_id,
                    ..
                }),
            ) => {
                if condition.as_ref() != scalar_condition.as_ref() {
                    return Err(invalid(
                        "geometry collection if condition disagrees with collection owner",
                    ));
                }
                verify_owner(then_branch, then_value_id, projection)?;
                verify_owner(else_branch, else_value_id, projection)?;
            }
            (
                GeometryInputCollectionNode::Coalesce {
                    left_branch,
                    right_branch,
                },
                Some(ValidatedScalarProgramCollectionValue::Coalesce {
                    left_value_id,
                    right_value_id,
                }),
            ) => {
                verify_owner(left_branch, left_value_id, projection)?;
                verify_owner(right_branch, right_value_id, projection)?;
            }
            (
                GeometryInputCollectionNode::Match { .. }
                | GeometryInputCollectionNode::If { .. }
                | GeometryInputCollectionNode::Coalesce { .. },
                _,
            )
            | (
                _,
                Some(
                    ValidatedScalarProgramCollectionValue::Match { .. }
                    | ValidatedScalarProgramCollectionValue::If { .. }
                    | ValidatedScalarProgramCollectionValue::Coalesce { .. }
                    | ValidatedScalarProgramCollectionValue::GeometryMapCardinality(_),
                ),
            ) => {
                return Err(invalid(
                    "geometry collection matchValueId disagrees with collection owner kind",
                ))
            }
            _ => {}
        }
        Ok(())
    }
    fn visit_owned(
        node: &GeometryInputCollectionNode,
        value_id: &str,
        projection: &Projection<'_>,
    ) -> Result<(), EvaluationCommandError> {
        verify_owner(node, value_id, projection)?;
        visit(node, projection)
    }
    fn visit(
        node: &GeometryInputCollectionNode,
        projection: &HashMap<&str, &ValidatedScalarProgramCollectionValue>,
    ) -> Result<(), EvaluationCommandError> {
        match node {
            GeometryInputCollectionNode::Match {
                arms,
                scalar_binder_id,
                match_value_id,
                scrutinee,
                ..
            } => {
                let Some(ValidatedScalarProgramCollectionValue::Match {
                    arms: projected,
                    scrutinee: scalar_scrutinee,
                    ..
                }) = projection.get(match_value_id.as_str()).copied()
                else {
                    return Err(invalid("geometry collection matchValueId does not identify a validated scalar match"));
                };
                let expected = projected
                    .iter()
                    .find(|arm| arm.label == "some")
                    .and_then(|arm| arm.binder_id.as_ref());
                if scalar_binder_id.as_ref() != expected
                    || arms.len() != projected.len()
                    || arms
                        .iter()
                        .zip(projected)
                        .any(|((label, _), arm)| label != &arm.label)
                    || scrutinee.as_ref() != scalar_scrutinee.as_ref()
                {
                    return Err(invalid("geometry collection match binderId disagrees with scalar projection authority"));
                }
                for (_, branch) in arms {
                    visit(branch, projection)?;
                }
            }
            GeometryInputCollectionNode::If {
                then_branch,
                else_branch,
                ..
            } => {
                visit(then_branch, projection)?;
                visit(else_branch, projection)?;
            }
            GeometryInputCollectionNode::Coalesce {
                left_branch,
                right_branch,
            } => {
                visit(left_branch, projection)?;
                visit(right_branch, projection)?;
            }
            GeometryInputCollectionNode::GeometryValueMap {
                source,
                program,
                source_statement_id,
                instance_path,
                ..
            } => {
                // An inline source may appear below a map in a payload that
                // has no outer collection target. Recover the same authored
                // map cardinality edge rather than trusting its inner owner.
                let map_id = map_projection_id(source_statement_id, instance_path);
                verify_map_source(source, &map_id, projection)?;
                if let super::types::GeometryInputCollectionSource::Node(source) = source {
                    visit(source, projection)?;
                }
                visit_program(program, projection)?;
            }
            GeometryInputCollectionNode::Leaf { targets } => {
                for target in targets {
                    visit_target(target, projection)?;
                }
            }
            _ => {}
        }
        Ok(())
    }
    fn visit_target(
        target: &GeometryInputTarget,
        projection: &HashMap<&str, &ValidatedScalarProgramCollectionValue>,
    ) -> Result<(), EvaluationCommandError> {
        match target {
            GeometryInputTarget::CollectionValue {
                value,
                collection_value_id,
                ..
            } => visit_owned(value, collection_value_id, projection)?,
            GeometryInputTarget::CollectionIndex {
                value,
                members,
                collection_value_id,
                ..
            } => {
                if let Some(value) = value {
                    visit_owned(value, collection_value_id, projection)?;
                }
                for member in members {
                    visit_target(member, projection)?;
                }
            }
            GeometryInputTarget::GeometryValueMap {
                source, program, ..
            } => {
                visit_target(source, projection)?;
                visit_program(program, projection)?;
            }
            _ => {}
        }
        Ok(())
    }
    let projection = scalar_collections
        .iter()
        .map(|collection| (collection.value_id.as_str(), &collection.value))
        .collect::<HashMap<_, _>>();
    for (value_id, node) in nodes {
        visit_owned(node, value_id, &projection)?;
    }
    for target in input_targets
        .values()
        .flat_map(|params| params.values())
        .flatten()
    {
        visit_target(target, &projection)?;
    }
    for entry in geometry_program {
        visit_program(&entry.construction, &projection)?;
    }
    if let Some(versions) = versions {
        for plan in versions.immutable_for_groups.values() {
            for carry in &plan.geometry_collection_carries {
                for (phase, source) in [("initializer", &carry.initializer), ("next", &carry.next)]
                {
                    let authority_id = format!(
                        "geometry-carry-source:{}",
                        super::conditional_dependency_runtime::encode_identity_tuple(&[
                            carry.collection_value_id.clone(),
                            phase.to_owned()
                        ])
                    );
                    let authority =
                        projection
                            .get(authority_id.as_str())
                            .copied()
                            .ok_or_else(|| {
                                invalid("geometry collection carry source has no canonical owner")
                            })?;
                    match (source, authority) {
                        (
                            ValidatedImmutableGeometryCollectionSource::Value(value_id),
                            ValidatedScalarProgramCollectionValue::Alias(expected),
                        ) if value_id == expected => {}
                        (
                            ValidatedImmutableGeometryCollectionSource::Node(node),
                            ValidatedScalarProgramCollectionValue::Alias(expected),
                        ) => {
                            if expected.starts_with("carry-collection:") {
                                if !matches!(node.as_ref(), GeometryInputCollectionNode::CarryReference { collection_value_id, .. } if collection_value_id == expected)
                                {
                                    return Err(invalid("geometry collection carry source disagrees with collection owner"));
                                }
                            } else {
                                visit_owned(node, expected, &projection)?;
                            }
                        }
                        (
                            ValidatedImmutableGeometryCollectionSource::Node(node),
                            ValidatedScalarProgramCollectionValue::Literal(members),
                        ) if matches!(node.as_ref(), GeometryInputCollectionNode::Leaf { targets } if targets.len() == members.len()) =>
                        {
                            visit(node, &projection)?;
                        }
                        (
                            ValidatedImmutableGeometryCollectionSource::Node(node),
                            ValidatedScalarProgramCollectionValue::None,
                        ) if matches!(node.as_ref(), GeometryInputCollectionNode::None) => {}
                        _ => {
                            return Err(invalid(
                                "geometry collection carry source disagrees with collection owner",
                            ))
                        }
                    }
                }
            }
            for carry in &plan.geometry_carries {
                visit_carry(&carry.next, &projection)?;
            }
        }
    }
    Ok(())
}
