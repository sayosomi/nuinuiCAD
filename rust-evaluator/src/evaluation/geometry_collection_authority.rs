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

/// The collection owner is the ordered geometry producer, not the
/// point-valued view of its start/end. A typed endpoint projection may
/// change only the interface and endpoint key, never producer, stage, index,
/// map program, or occurrence. Existing point members compare exactly.
fn same_leaf_owner(expected: &GeometryInputTarget, actual: &GeometryInputTarget) -> bool {
    use GeometryInputTarget::*;
    if expected == actual {
        return true;
    }
    let endpoint = |source_type: &str,
                    source_key: &Option<String>,
                    view_type: &str,
                    view_key: &Option<String>| {
        matches!(source_type, "line" | "path")
            && source_key.is_none()
            && view_type == "point"
            && matches!(view_key.as_deref(), Some("start" | "end"))
    };
    match (expected, actual) {
        (
            Drawable {
                element_id: a,
                geometry_type: at,
                point_key: ak,
                stage_path: as_,
            },
            Drawable {
                element_id: b,
                geometry_type: bt,
                point_key: bk,
                stage_path: bs,
            },
        ) => a == b && as_ == bs && endpoint(at, ak, bt, bk),
        (
            GeometryValue {
                occurrence: a,
                geometry_type: at,
                point_key: ak,
                stage_path: as_,
            },
            GeometryValue {
                occurrence: b,
                geometry_type: bt,
                point_key: bk,
                stage_path: bs,
            },
        ) => a == b && as_ == bs && endpoint(at, ak, bt, bk),
        (
            ForGroupOccurrence {
                template_element_id: a,
                geometry_type: at,
                point_key: ak,
                stage_path: as_,
                target_source_order: ao,
                index: ai,
            },
            ForGroupOccurrence {
                template_element_id: b,
                geometry_type: bt,
                point_key: bk,
                stage_path: bs,
                target_source_order: bo,
                index: bi,
            },
        ) => a == b && as_ == bs && ao == bo && ai == bi && endpoint(at, ak, bt, bk),
        (
            GeometryValueMap {
                occurrence: a,
                binder_id: ab,
                geometry_type: at,
                point_key: ak,
                source: as_,
                program: ap,
                execution_position: ae,
                declared_interface_type: ad,
            },
            GeometryValueMap {
                occurrence: b,
                binder_id: bb,
                geometry_type: bt,
                point_key: bk,
                source: bs,
                program: bp,
                execution_position: be,
                declared_interface_type: bd,
            },
        ) => {
            a == b
                && ab == bb
                && as_ == bs
                && ap == bp
                && ae == be
                && ad == bd
                && endpoint(at, ak, bt, bk)
        }
        _ => false,
    }
}
fn same_leaf_roster(expected: &[GeometryInputTarget], actual: &[GeometryInputTarget]) -> bool {
    expected.len() == actual.len()
        && expected
            .iter()
            .zip(actual)
            .all(|(owner, view)| same_leaf_owner(owner, view))
}

/// Identify the eager geometry producers captured by immutable collection
/// carry sources. The set is derived from the validated source graph, never
/// an independently supplied scheduler flag.
pub(crate) fn carry_release_occurrences(
    nodes: &HashMap<String, GeometryInputCollectionNode>,
    versions: Option<&super::scalars::ValidatedBindingVersions>,
) -> HashSet<super::types::GeometryValueOccurrence> {
    use super::scalars::ValidatedImmutableGeometryCollectionSource as CarrySource;
    use super::types::{GeometryInputCollectionSource as Source, GeometryValueOccurrence};
    fn value(
        id: &str,
        nodes: &HashMap<String, GeometryInputCollectionNode>,
        seen: &mut HashSet<String>,
        out: &mut HashSet<GeometryValueOccurrence>,
    ) {
        if seen.insert(id.to_owned()) {
            if let Some(node) = nodes.get(id) {
                visit(node, nodes, seen, out);
            }
        }
    }
    fn visit(
        node: &GeometryInputCollectionNode,
        nodes: &HashMap<String, GeometryInputCollectionNode>,
        seen: &mut HashSet<String>,
        out: &mut HashSet<GeometryValueOccurrence>,
    ) {
        match node {
            GeometryInputCollectionNode::Leaf { targets } => {
                for target in targets {
                    if let GeometryInputTarget::GeometryValue { occurrence, .. } = target {
                        out.insert(occurrence.clone());
                    }
                }
            }
            GeometryInputCollectionNode::CarryReference {
                collection_value_id,
                ..
            } => value(collection_value_id, nodes, seen, out),
            GeometryInputCollectionNode::If {
                then_branch,
                else_branch,
                ..
            } => {
                visit(then_branch, nodes, seen, out);
                visit(else_branch, nodes, seen, out);
            }
            GeometryInputCollectionNode::Match { arms, .. } => {
                for (_, branch) in arms {
                    visit(branch, nodes, seen, out);
                }
            }
            GeometryInputCollectionNode::Coalesce {
                left_branch,
                right_branch,
            } => {
                visit(left_branch, nodes, seen, out);
                visit(right_branch, nodes, seen, out);
            }
            GeometryInputCollectionNode::GeometryValueMap { source, .. } => match source {
                Source::Node(node) => visit(node, nodes, seen, out),
                Source::Value(id) => value(id, nodes, seen, out),
                Source::Scalar { .. } => {}
            },
            _ => {}
        }
    }
    let mut result = HashSet::new();
    let mut seen = HashSet::new();
    if let Some(versions) = versions {
        for plan in versions.immutable_for_groups.values() {
            for carry in &plan.geometry_collection_carries {
                for source in [&carry.initializer, &carry.next] {
                    match source {
                        CarrySource::Value(id) => value(id, nodes, &mut seen, &mut result),
                        CarrySource::Node(node) => visit(node, nodes, &mut seen, &mut result),
                    }
                }
            }
        }
    }
    result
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
    struct Projection<'a> {
        values: HashMap<&'a str, &'a ValidatedScalarProgramCollectionValue>,
        leaves: HashMap<&'a str, &'a [GeometryInputTarget]>,
        field_views: HashMap<&'a str, &'a GeometryInputCollectionNode>,
        geometry_collection_ids: HashSet<&'a str>,
    }
    impl<'a> std::ops::Deref for Projection<'a> {
        type Target = HashMap<&'a str, &'a ValidatedScalarProgramCollectionValue>;
        fn deref(&self) -> &Self::Target {
            &self.values
        }
    }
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
            ValidatedImmutableGeometryCarryTargetPlan::CollectionIndex(target) => {
                let GeometryInputTarget::CollectionIndex {
                    collection_value_id,
                    ..
                } = target
                else {
                    return Err(invalid("invalid geometry carry collection target"));
                };
                if !projection
                    .geometry_collection_ids
                    .contains(collection_value_id.as_str())
                {
                    return Err(invalid(
                        "geometry carry collection target has no canonical collection owner",
                    ));
                }
                visit_target(target, projection)?
            }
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
    fn projection_edge(value: &ValidatedScalarProgramCollectionValue) -> Option<&str> {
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
        require_leaf_authority: bool,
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
            Source::Node(node) => {
                verify_owner_at(node, expected_source, projection, require_leaf_authority)
            }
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
        verify_owner_at(node, value_id, projection, false)
    }
    fn verify_owner_at(
        node: &GeometryInputCollectionNode,
        value_id: &str,
        projection: &Projection<'_>,
        require_leaf_authority: bool,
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
            if let Some(expected) = projection.field_views.get(id) {
                if *expected != node {
                    return Err(invalid(
                        "geometry record field view disagrees with authored projection",
                    ));
                }
                return Ok(());
            }
            if id.starts_with("record-field-collection:") {
                return Err(invalid(
                    "geometry record field view lacks authored projection",
                ));
            }
            if let GeometryInputCollectionNode::GeometryValueMap { source, .. } = node {
                if map_id.as_deref() == Some(id) {
                    return verify_map_source(source, id, projection, require_leaf_authority);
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
                    if arm.value_id != format!("{id}:arm:{label}") {
                        return Err(invalid("geometry collection match arm identity disagrees with collection owner"));
                    }
                    verify_owner_at(child, &arm.value_id, projection, true)?;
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
                verify_owner_at(
                    then_branch,
                    then_value_id,
                    projection,
                    require_leaf_authority,
                )?;
                verify_owner_at(
                    else_branch,
                    else_value_id,
                    projection,
                    require_leaf_authority,
                )?;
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
                verify_owner_at(
                    left_branch,
                    left_value_id,
                    projection,
                    require_leaf_authority,
                )?;
                verify_owner_at(
                    right_branch,
                    right_value_id,
                    projection,
                    require_leaf_authority,
                )?;
            }
            (
                GeometryInputCollectionNode::Leaf { targets },
                Some(ValidatedScalarProgramCollectionValue::GeometryMapCardinality(source)),
            ) => {
                let expected = projection.leaves.get(id).ok_or_else(|| {
                    invalid("geometry collection mapped leaf lacks its compiled member authority")
                })?;
                if !same_leaf_roster(expected,targets)||!targets.iter().enumerate().all(|(index,target)|matches!(target,GeometryInputTarget::GeometryValueMap{occurrence,..}if occurrence.mapped_member_index==Some(index)&&map_projection_id(&occurrence.source_statement_id,&occurrence.instance_path)==id)){
                    return Err(invalid("geometry collection mapped leaf disagrees with collection owner"));
                }
                // A materialized map has a statically sized source. Resolve
                // its scalar alias chain without reinterpreting the geometry.
                let mut source = source.as_str();
                let mut seen = HashSet::new();
                while let Some(next) = projection.get(source).copied().and_then(|value| match value
                {
                    ValidatedScalarProgramCollectionValue::GeometryMapCardinality(next) => {
                        Some(next.as_str())
                    }
                    other => projection_edge(other),
                }) {
                    if !seen.insert(source) {
                        return Err(invalid(
                            "geometry collection mapped leaf authority alias cycle",
                        ));
                    }
                    source = next;
                }
                if let Some(ValidatedScalarProgramCollectionValue::Literal(members)) =
                    projection.get(source).copied()
                {
                    if members.len() != targets.len() {
                        return Err(invalid("geometry collection mapped leaf cardinality disagrees with collection owner"));
                    }
                }
            }
            (
                GeometryInputCollectionNode::Leaf { targets },
                Some(ValidatedScalarProgramCollectionValue::Literal(members)),
            ) => {
                if targets.len() != members.len()
                    || projection
                        .leaves
                        .get(id)
                        .is_some_and(|expected| !same_leaf_roster(expected, targets))
                {
                    return Err(invalid(
                        "geometry collection leaf members disagree with collection owner",
                    ));
                }
                if require_leaf_authority && !projection.leaves.contains_key(id) {
                    return Err(invalid(
                        "geometry collection match leaf lacks its compiled member authority",
                    ));
                }
            }
            (
                GeometryInputCollectionNode::None,
                Some(ValidatedScalarProgramCollectionValue::None),
            ) => {}
            (
                GeometryInputCollectionNode::Leaf { .. },
                Some(ValidatedScalarProgramCollectionValue::None),
            )
            | (
                GeometryInputCollectionNode::None,
                Some(ValidatedScalarProgramCollectionValue::Literal(_)),
            ) => {
                return Err(invalid(
                    "geometry collection leaf kind disagrees with collection owner",
                ));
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
            (GeometryInputCollectionNode::Leaf { .. } | GeometryInputCollectionNode::None, _)
                if require_leaf_authority =>
            {
                return Err(invalid(
                    "geometry collection match leaf lacks its compiled member authority",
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
        projection: &Projection<'_>,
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
                    || projected
                        .iter()
                        .any(|arm| arm.value_id != format!("{match_value_id}:arm:{}", arm.label))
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
                verify_map_source(source, &map_id, projection, false)?;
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
        projection: &Projection<'_>,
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
    let mut geometry_collection_ids: HashSet<_> = nodes.keys().map(String::as_str).collect();
    if let Some(versions) = versions {
        geometry_collection_ids.extend(versions.immutable_for_groups.values().flat_map(|plan| {
            plan.geometry_collection_carries
                .iter()
                .map(|carry| carry.collection_value_id.as_str())
        }));
    }
    let projection = Projection {
        geometry_collection_ids,
        values: scalar_collections
            .iter()
            .map(|collection| (collection.value_id.as_str(), &collection.value))
            .collect(),
        field_views: scalar_collections
            .iter()
            .flat_map(|collection| {
                collection
                    .geometry_field_views
                    .iter()
                    .map(|(id, node)| (id.as_str(), node))
            })
            .collect(),
        leaves: scalar_collections
            .iter()
            .filter_map(|collection| {
                collection
                    .geometry_leaf_targets
                    .as_deref()
                    .map(|targets| (collection.value_id.as_str(), targets))
            })
            .collect(),
    };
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
                            visit_owned(node, &authority_id, &projection)?;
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
                visit_carry(&carry.initializer, &projection)?;
                visit_carry(&carry.next, &projection)?;
            }
        }
    }
    Ok(())
}
