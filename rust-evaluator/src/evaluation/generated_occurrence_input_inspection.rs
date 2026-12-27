//! Explicit selected-consumer inspection. The evaluator's normal occurrence
//! materializer owns ordinary consumer index results. A standalone authored
//! public export has no consumer and reads its exact selected index once
//! against the completed provider, without changing ordinary evaluation.
use std::{
    cell::{Cell, RefCell},
    collections::{HashMap, HashSet},
    rc::Rc,
};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::local_loop_inspection::bounded_json_bytes;
use super::numeric_binding_runtime::ValidatedNumericBinding;
use super::scalars::{
    ScalarDocumentBindingResolver, ScalarEvaluation, TypedBuiltinArgument,
    TypedScalarExpression as Node, ValidatedBindingVersion, ValidatedBindingVersionKind,
    ValidatedBindingVersions,
};
use super::types::{
    element_id, element_type, parent_group_id, EvaluationState, ForGroupGeneratedOccurrenceStep,
    GeometryInputTarget, GeometryValueOccurrence, ModuleMaterializationInput,
};

const MAX_BYTES: usize = 1_048_576;
const MAX_WORK: usize = 20_000;
const MAX_ADDRESSES: usize = 1_000;

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Address {
    consumer_template_id: String,
    parameter_key: String,
    target_member_index: usize,
    target_template_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    scalar_version: Option<ScalarVersionAddress>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    numeric_parameter: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    carry_version: Option<CarryVersionAddress>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    public_export: Option<PublicExportAddress>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    geometry_value: Option<GeometryValueAddress>,
}
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct GeometryValueAddress {
    occurrence: Value,
    frame_owners: Vec<String>,
}
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PublicExportAddress {
    source_order: f64,
    target: Value,
}
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ScalarVersionAddress {
    binding_id: String,
    source_order: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    local_control: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    loop_owners: Option<Vec<LocalScalarLoopOwner>>,
}
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct LocalScalarLoopOwner {
    owner_statement_id: String,
    template_for_group_id: String,
    scope_id: String,
    iteration_binding_id: String,
    #[serde(default, skip_serializing_if = "is_false")]
    generic: bool,
}
fn is_false(value: &bool) -> bool {
    !*value
}
#[derive(Debug, Clone, Copy, Deserialize, Serialize, Eq, PartialEq, Hash)]
#[serde(rename_all = "camelCase")]
pub(crate) enum CarryPhase {
    Seed,
    Next,
}
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CarryFrameOwner {
    owner_statement_id: String,
    template_for_group_id: String,
}
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CarryVersionAddress {
    owner_statement_id: String,
    owner_template_id: String,
    binding_id: String,
    next_binding_id: String,
    next_source_order: usize,
    phase: CarryPhase,
    owner_chain: Vec<CarryFrameOwner>,
    loop_owners: Vec<LocalScalarLoopOwner>,
}
#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Selector {
    addresses: Vec<Address>,
}

pub(crate) struct GeneratedOccurrenceInputInspection {
    selector: Selector,
    addresses_by_slot: HashMap<(String, String, usize), usize>,
    selected: HashMap<(usize, String), Option<String>>,
    work: usize,
    overflow: bool,
    scalar_by_version: HashMap<String, usize>,
    numeric_by_parameter: HashMap<(String, String), usize>,
    local_by_scope: HashMap<String, Vec<usize>>,
    carry_by_phase: HashMap<(String, String, CarryPhase), usize>,
    public_export_targets: HashMap<usize, GeometryInputTarget>,
    public_exports_by_frame_owner: HashMap<String, Vec<usize>>,
    public_export_bindings: HashMap<usize, HashSet<String>>,
    selected_static_bindings: HashSet<String>,
    static_binding_receipts: RefCell<HashMap<String, Option<ScalarEvaluation>>>,
    static_binding_bytes: Cell<usize>,
    static_binding_overflow: Cell<bool>,
    public_frame_receipts: RefCell<HashMap<(usize, String), PublicFrameReceipt>>,
    public_frame_work: Cell<usize>,
    public_frame_overflow: Cell<bool>,
    scalar_capture: Rc<RefCell<ScalarCapture>>,
    geometry_value_indices: HashMap<GeometryValueOccurrence, (usize, Rc<Node>)>,
    geometry_frame_addresses: HashMap<String, Vec<usize>>,
    geometry_capture: Rc<RefCell<GeometryCapture>>,
}
#[derive(Default)]
struct GeometryCapture {
    active: Option<GeometryAttempt>,
    selected: HashMap<(usize, String), Option<String>>,
    frame_path: Vec<ForGroupGeneratedOccurrenceStep>,
    roster: HashMap<usize, Vec<(String, Vec<ForGroupGeneratedOccurrenceStep>)>>,
    frame_keys: HashSet<(usize, String)>,
    roster_bytes: usize,
    overflow: bool,
    work: usize,
}
pub(crate) struct GeometryFrameScope {
    capture: Rc<RefCell<GeometryCapture>>,
    previous: Vec<ForGroupGeneratedOccurrenceStep>,
}
impl Drop for GeometryFrameScope {
    fn drop(&mut self) {
        self.capture.borrow_mut().frame_path = std::mem::take(&mut self.previous);
    }
}
struct GeometryAttempt {
    ordinal: usize,
    consumer: String,
    selected_node: usize,
    observed: Option<Option<String>>,
}
pub(crate) struct GeometryOccurrenceScope {
    capture: Rc<RefCell<GeometryCapture>>,
    previous: Option<GeometryAttempt>,
    committed: bool,
}
impl GeometryOccurrenceScope {
    pub(crate) fn commit(&mut self) {
        self.committed = true;
    }
}
impl Drop for GeometryOccurrenceScope {
    fn drop(&mut self) {
        let mut capture = self.capture.borrow_mut();
        let active = capture.active.take();
        if let Some(attempt) = active {
            let chosen = if self.committed {
                attempt.observed.flatten()
            } else {
                None
            };
            capture
                .selected
                .entry((attempt.ordinal, attempt.consumer))
                .and_modify(|old| {
                    if *old != chosen {
                        *old = None;
                    }
                })
                .or_insert(chosen);
        }
        capture.active = self.previous.take();
    }
}

struct PublicFrameReceipt {
    path: Vec<ForGroupGeneratedOccurrenceStep>,
    generated_id: Option<String>,
}
#[derive(Default)]
struct ScalarCapture {
    active: Option<(usize, usize, Option<String>)>,
    selected: HashMap<usize, Option<String>>,
    scoped_selected: HashMap<(usize, String), Option<String>>,
    scoped_seen: HashSet<(usize, String)>,
    local_roster: HashMap<usize, Vec<(String, Vec<ForGroupGeneratedOccurrenceStep>)>>,
    local_keys: HashSet<(usize, String)>,
    local_bytes: usize,
    work: usize,
    overflow: bool,
}
pub(crate) struct ScalarOccurrenceScope(
    Rc<RefCell<ScalarCapture>>,
    Option<(usize, usize, Option<String>)>,
);
pub(crate) struct ScopedOccurrenceCapture {
    scope: Option<ScalarOccurrenceScope>,
    capture: Rc<RefCell<ScalarCapture>>,
    key: Option<(usize, String)>,
    committed: bool,
}
impl ScopedOccurrenceCapture {
    pub(crate) fn commit(&mut self) {
        self.committed = true;
    }
    pub(crate) fn detach_scope(&mut self) {
        self.scope.take();
    }
}
impl Drop for ScopedOccurrenceCapture {
    fn drop(&mut self) {
        if !self.committed {
            if let Some(key) = self.key.as_ref() {
                self.capture.borrow_mut().scoped_selected.remove(key);
            }
        }
    }
}
impl Drop for ScalarOccurrenceScope {
    fn drop(&mut self) {
        self.0.borrow_mut().active = self.1.take();
    }
}

fn canonical_ordinal(token: &str) -> Option<usize> {
    if token.is_empty()
        || (token.len() > 1 && token.starts_with('0'))
        || !token.bytes().all(|b| b.is_ascii_digit())
    {
        return None;
    }
    token
        .parse::<usize>()
        .ok()
        .filter(|ordinal| *ordinal < MAX_WORK)
}
/// Resolve an authored AST child path against the actual decoded initializer.
/// The returned borrowed index is used only during this exact execution.
fn selected_scalar_index<'a>(
    version: &'a ValidatedBindingVersion,
    address: &Address,
) -> Option<&'a Node> {
    let scalar = address.scalar_version.as_ref()?;
    if version.version_id != address.consumer_template_id
        || version.binding_id != scalar.binding_id
        || version.source_order != scalar.source_order
        || address.target_member_index != 0
    {
        return None;
    }
    let chain = version.control.get("ownerChain")?.as_array()?;
    match scalar.local_control.as_ref() {
        Some(control)
            if control == &version.control && !chain.is_empty() && scalar.loop_owners.is_some() => {
        }
        None if chain.is_empty() && scalar.loop_owners.is_none() => {}
        _ => return None,
    }
    let ValidatedBindingVersionKind::Declare {
        initializer: Some(mut_node),
    } = &version.kind
    else {
        return None;
    };
    selected_index(mut_node, address)
}
fn selected_index<'a>(mut node: &'a Node, address: &Address) -> Option<&'a Node> {
    let path: Vec<String> = serde_json::from_str(&address.parameter_key).ok()?;
    if path.is_empty()
        || path.len() > 256
        || serde_json::to_string(&path).ok()? != address.parameter_key
    {
        return None;
    }
    let mut steps = path.iter().map(String::as_str);
    while let Some(step) = steps.next() {
        node = match (step, node) {
            (
                "occurrenceIndex",
                Node::GeometryProperty {
                    for_group_index: Some(index),
                    ..
                },
            ) => index,
            ("geometryArgIndex", Node::Call { args, .. }) => {
                let arg = args.get(canonical_ordinal(steps.next()?)?)?;
                match arg {
                    TypedBuiltinArgument::GeometryReference {
                        target: Some(target),
                        ..
                    }
                    | TypedBuiltinArgument::GeometryEndpoint {
                        target: Some(target),
                        ..
                    } => target.for_group_index.as_deref()?,
                    _ => return None,
                }
            }
            ("left", Node::Binary { left, .. }) => left,
            ("right", Node::Binary { right, .. }) => right,
            ("operand", Node::Unary { operand, .. }) => operand,
            ("group", Node::Group { expression, .. }) => expression,
            ("condition", Node::ValueIf { condition, .. }) => condition,
            ("then", Node::ValueIf { then_branch, .. }) => then_branch,
            ("else", Node::ValueIf { else_branch, .. }) => else_branch,
            ("scrutinee", Node::ValueMatch { scrutinee, .. }) => scrutinee,
            ("arm", Node::ValueMatch { arms, .. }) => {
                &arms.get(canonical_ordinal(steps.next()?)?)?.expression
            }
            ("arg", Node::Call { args, .. }) => {
                match args.get(canonical_ordinal(steps.next()?)?)? {
                    TypedBuiltinArgument::Scalar { expression } => expression,
                    _ => return None,
                }
            }
            (
                "property",
                Node::GeometryProperty {
                    for_group_template_element_id: Some(template),
                    for_group_index: Some(index),
                    ..
                },
            ) => {
                return (template == &address.target_template_id && steps.next().is_none())
                    .then_some(index.as_ref())
            }
            ("geometryArg", Node::Call { args, .. }) => {
                let argument = args.get(canonical_ordinal(steps.next()?)?)?;
                let target = match argument {
                    TypedBuiltinArgument::GeometryReference {
                        target: Some(target),
                        ..
                    }
                    | TypedBuiltinArgument::GeometryEndpoint {
                        target: Some(target),
                        ..
                    } => target,
                    _ => return None,
                };
                return (target.for_group_template_element_id.as_deref()
                    == Some(address.target_template_id.as_str())
                    && steps.next().is_none())
                .then_some(target.for_group_index.as_deref())
                .flatten();
            }
            _ => return None,
        };
    }
    None
}

// Select an actual typed index in the validated immutable geometry wire.
// Match the immediate semantic receiver, not any same-shaped scalar.
fn geometry_index_parent<'a>(
    entry: &'a Value,
    path: &[String],
    template: &str,
) -> Option<(&'a Value, &'a Value)> {
    let (last, parent_path) = path.split_last()?;
    if path.len() > 256 {
        return None;
    }
    let mut parent = entry.get("construction")?;
    for step in parent_path {
        parent = if parent.is_array() {
            parent.get(canonical_ordinal(step)?)?
        } else {
            parent.get(step)?
        };
    }
    let kind = parent.get("kind")?.as_str()?;
    let correct = (kind == "forGroupOccurrence"
        && last == "index"
        && parent.get("templateElementId")?.as_str()? == template)
        || (kind == "geometryProperty"
            && last == "forGroupOccurrenceIndex"
            && parent
                .get("forGroupOccurrenceTemplateElementId")?
                .as_str()?
                == template);
    if !correct {
        return None;
    }
    Some((parent, parent.get(last)?))
}
fn unique_geometry_index(
    construction: &Value,
    template: &str,
    index: &Value,
    work: &mut usize,
) -> Option<()> {
    let mut stack = vec![construction];
    let mut matches = 0;
    while let Some(node) = stack.pop() {
        *work = work.checked_add(1)?;
        if *work > MAX_WORK {
            return None;
        }
        if let Some(object) = node.as_object() {
            let kind = node.get("kind").and_then(Value::as_str);
            if (kind == Some("forGroupOccurrence")
                && node.get("templateElementId").and_then(Value::as_str) == Some(template)
                && node.get("index") == Some(index))
                || (kind == Some("geometryProperty")
                    && node
                        .get("forGroupOccurrenceTemplateElementId")
                        .and_then(Value::as_str)
                        == Some(template)
                    && node.get("forGroupOccurrenceIndex") == Some(index))
            {
                matches += 1;
            }
            stack.extend(object.values());
        } else if let Some(items) = node.as_array() {
            stack.extend(items);
        }
    }
    (matches == 1).then_some(())
}

// Resolve the selected node to the actual decoded allocation at execution.
// A structurally identical index in a nested scalar/binding is not evidence.
fn find_geometry_index_pointer(
    construction: &super::geometry_value_runtime::GeometryValueConstruction,
    expected: &Node,
    template: &str,
    work: &mut usize,
) -> Option<usize> {
    use super::geometry_value_runtime::{
        GeometryValueConstruction as C, GeometryValueExtractBound as B,
        GeometryValuePlacement as V, GeometryValuePoint as P, GeometryValueProgramTarget as T,
    };
    use super::types::{GeometryInputCollectionNode as L, GeometryInputCollectionSource as S};
    enum Item<'a> {
        Construction(&'a C),
        Scalar(&'a Node),
        Point(&'a P),
        Target(&'a T),
        Resolved(&'a super::scalars::ScalarExpressionResolvedGeometryTarget),
        Placement(&'a V),
        Bound(&'a B),
        Input(&'a GeometryInputTarget),
        Collection(&'a L),
        Arg(&'a TypedBuiltinArgument),
    }
    let mut stack = vec![Item::Construction(construction)];
    let mut matches = Vec::new();
    let mut add = |id: Option<&str>, node: Option<&Node>| {
        if let Some(node) = node {
            if id == Some(template) && node == expected {
                matches.push(node as *const Node as usize);
            }
        }
    };
    while let Some(item) = stack.pop() {
        *work = work.checked_add(1)?;
        if *work > MAX_WORK {
            return None;
        }
        macro_rules! push { ($($kind:ident($value:expr)),* $(,)?) => { $(stack.push(Item::$kind($value));)* } }
        match item {
            Item::Construction(c) => match c {
                C::None => {}
                C::Reference { target } => {
                    push!(Target(target));
                }
                C::Coalesce { left, right } => {
                    push!(Construction(left), Construction(right));
                }
                C::If {
                    condition,
                    then_branch,
                    else_branch,
                } => {
                    push!(
                        Scalar(condition),
                        Construction(then_branch),
                        Construction(else_branch)
                    );
                }
                C::Match { scrutinee, arms } => {
                    push!(Scalar(scrutinee));
                    for arm in arms {
                        push!(Construction(&arm.expression));
                    }
                }
                C::Coordinate { x, y } => {
                    push!(Scalar(x), Scalar(y));
                }
                C::OffsetPoint { from, dx, dy } => {
                    push!(Point(from), Scalar(dx), Scalar(dy));
                }
                C::PolarPoint {
                    from,
                    angle_deg,
                    distance,
                } => {
                    push!(Point(from), Scalar(angle_deg), Scalar(distance));
                }
                C::Between {
                    start,
                    end,
                    placement,
                } => {
                    push!(Point(start), Point(end), Placement(placement));
                }
                C::OnLine {
                    line, placement, ..
                } => {
                    push!(Target(line), Placement(placement));
                }
                C::Intersection {
                    line1,
                    line2,
                    index,
                    extensions,
                } => {
                    push!(
                        Target(line1),
                        Target(line2),
                        Scalar(index),
                        Scalar(extensions)
                    );
                }
                C::CommonTangent {
                    first,
                    second,
                    tangent_kind,
                    side,
                } => {
                    push!(
                        Target(first),
                        Target(second),
                        Scalar(tangent_kind),
                        Scalar(side)
                    );
                }
                C::TangentOffset {
                    line,
                    base,
                    angle_deg,
                    curve_side,
                    distance,
                } => {
                    push!(Target(line), Point(base), Scalar(distance));
                    if let Some(e) = angle_deg {
                        push!(Scalar(e));
                    }
                    if let Some(e) = curve_side {
                        push!(Scalar(e));
                    }
                }
                C::BezierExtremePoint {
                    source,
                    segment_index,
                    direction,
                } => {
                    push!(Target(source), Scalar(segment_index), Scalar(direction));
                }
                C::BezierBulgePoint {
                    source,
                    segment_index,
                } => {
                    push!(Target(source), Scalar(segment_index));
                }
                C::Segment { start, end } => {
                    push!(Point(start), Point(end));
                }
                C::PolarLine {
                    start,
                    angle_deg,
                    length,
                } => {
                    push!(Point(start), Scalar(angle_deg), Scalar(length));
                }
                C::Arc {
                    center,
                    radius,
                    start_angle_deg,
                    end_angle_deg,
                    direction,
                } => {
                    push!(
                        Point(center),
                        Scalar(radius),
                        Scalar(start_angle_deg),
                        Scalar(end_angle_deg),
                        Scalar(direction)
                    );
                }
                C::Through {
                    point1,
                    point2,
                    point3,
                    start_angle_deg,
                    end_angle_deg,
                } => {
                    push!(
                        Point(point1),
                        Point(point2),
                        Point(point3),
                        Scalar(start_angle_deg),
                        Scalar(end_angle_deg)
                    );
                }
                C::Bezier {
                    start,
                    end,
                    start_angle_deg,
                    start_length,
                    end_angle_deg,
                    end_length,
                    intermediates,
                } => {
                    push!(
                        Point(start),
                        Point(end),
                        Scalar(start_angle_deg),
                        Scalar(start_length),
                        Scalar(end_angle_deg),
                        Scalar(end_length)
                    );
                    for i in intermediates {
                        push!(
                            Point(&i.point),
                            Scalar(&i.angle_deg),
                            Scalar(&i.incoming_length),
                            Scalar(&i.outgoing_length)
                        );
                    }
                }
                C::Polyline {
                    points,
                    collection,
                    closed,
                } => {
                    push!(Scalar(closed));
                    for point in points {
                        push!(Point(point));
                    }
                    if let Some(c) = collection {
                        push!(Collection(c));
                    }
                }
                C::OffsetPath {
                    sources,
                    collection,
                    distance,
                    side,
                    closed,
                    suppress_trim_warnings,
                } => {
                    push!(
                        Scalar(distance),
                        Scalar(side),
                        Scalar(closed),
                        Scalar(suppress_trim_warnings)
                    );
                    for src in sources {
                        push!(Target(src));
                    }
                    if let Some(c) = collection {
                        push!(Collection(c));
                    }
                }
                C::ExtractInterval {
                    source,
                    left,
                    right,
                } => {
                    push!(Target(source), Bound(left), Bound(right));
                }
                C::JoinedPath {
                    paths,
                    collection,
                    closed,
                } => {
                    push!(Scalar(closed));
                    for path in paths {
                        push!(Target(path));
                    }
                    if let Some(c) = collection {
                        push!(Collection(c));
                    }
                }
                C::TransformCopy {
                    start_point,
                    end_point,
                    scale,
                    angle_deg,
                    mirror_x,
                    source,
                } => {
                    push!(
                        Point(start_point),
                        Scalar(scale),
                        Scalar(angle_deg),
                        Scalar(mirror_x),
                        Target(source)
                    );
                    if let Some(p) = end_point {
                        push!(Point(p));
                    }
                }
                C::MirrorCopy {
                    axis1,
                    axis2,
                    base_lines,
                } => {
                    push!(Point(axis1), Point(axis2));
                    for line in base_lines {
                        push!(Target(line));
                    }
                }
            },
            Item::Point(P::Coordinate { x, y }) => {
                push!(Scalar(x), Scalar(y));
            }
            Item::Point(P::Target(target)) => {
                push!(Target(target));
            }
            Item::Target(T::Resolved(target)) => {
                push!(Resolved(target));
            }
            Item::Target(T::CollectionIndex { target, .. }) => {
                push!(Input(target));
            }
            Item::Resolved(target) => {
                add(
                    target.for_group_template_element_id.as_deref(),
                    target.for_group_index.as_deref(),
                );
                if let Some(index) = target.for_group_index.as_deref() {
                    push!(Scalar(index));
                }
            }
            Item::Placement(V::Distance(n) | V::Ratio(n)) => {
                push!(Scalar(n));
            }
            Item::Bound(B::Point(p)) => {
                push!(Point(p));
            }
            Item::Bound(_) => {}
            Item::Scalar(node) => match node {
                Node::GeometryProperty {
                    for_group_template_element_id,
                    for_group_index,
                    geometry_collection_property_argument,
                    ..
                } => {
                    add(
                        for_group_template_element_id.as_deref(),
                        for_group_index.as_deref(),
                    );
                    if let Some(index) = for_group_index.as_deref() {
                        push!(Scalar(index));
                    }
                    if let Some(arg) = geometry_collection_property_argument {
                        push!(Arg(arg));
                    }
                }
                Node::CollectionIndex {
                    index,
                    collection_selection,
                    ..
                } => {
                    push!(Scalar(index));
                    if let Some((expr, _)) = collection_selection {
                        push!(Scalar(expr));
                    }
                }
                Node::Unary { operand, .. } => {
                    push!(Scalar(operand));
                }
                Node::Group { expression, .. } => {
                    push!(Scalar(expression));
                }
                Node::Binary { left, right, .. } => {
                    push!(Scalar(left), Scalar(right));
                }
                Node::ValueIf {
                    condition,
                    then_branch,
                    else_branch,
                    ..
                } => {
                    push!(Scalar(condition), Scalar(then_branch), Scalar(else_branch));
                }
                Node::ValueMatch {
                    scrutinee, arms, ..
                } => {
                    push!(Scalar(scrutinee));
                    for arm in arms {
                        push!(Scalar(&arm.expression));
                    }
                }
                Node::Call { args, .. } => {
                    for arg in args {
                        push!(Arg(arg));
                    }
                }
                _ => {}
            },
            Item::Arg(TypedBuiltinArgument::Scalar { expression }) => {
                push!(Scalar(expression));
            }
            Item::Arg(
                TypedBuiltinArgument::GeometryReference { target, .. }
                | TypedBuiltinArgument::GeometryEndpoint { target, .. },
            ) => {
                if let Some(target) = target {
                    push!(Resolved(target));
                }
            }
            Item::Arg(TypedBuiltinArgument::GeometryCollectionArgument { index, .. }) => {
                push!(Scalar(index));
            }
            Item::Input(GeometryInputTarget::ForGroupOccurrence {
                template_element_id,
                index,
                ..
            }) => {
                add(Some(template_element_id), index.as_deref());
                if let Some(index) = index {
                    push!(Scalar(index));
                }
            }
            Item::Input(GeometryInputTarget::CollectionIndex {
                index,
                members,
                value,
                ..
            }) => {
                push!(Scalar(index));
                for m in members {
                    push!(Input(m));
                }
                if let Some(v) = value {
                    push!(Collection(v));
                }
            }
            Item::Input(GeometryInputTarget::CollectionValue { value, .. }) => {
                push!(Collection(value));
            }
            Item::Input(GeometryInputTarget::GeometryValueMap {
                source, program, ..
            }) => {
                push!(Input(source), Construction(program));
            }
            Item::Input(_) => {}
            Item::Collection(L::Leaf { targets: members }) => {
                for m in members {
                    push!(Input(m));
                }
            }
            Item::Collection(L::GeometryValueMap {
                source, program, ..
            }) => {
                push!(Construction(program));
                if let S::Node(n) = source {
                    push!(Collection(n));
                }
            }
            Item::Collection(L::If {
                condition,
                then_branch,
                else_branch,
                ..
            }) => {
                push!(
                    Scalar(condition),
                    Collection(then_branch),
                    Collection(else_branch)
                );
            }
            Item::Collection(L::Match {
                scrutinee, arms, ..
            }) => {
                push!(Scalar(scrutinee));
                for (_, arm) in arms {
                    push!(Collection(arm));
                }
            }
            Item::Collection(L::Coalesce {
                left_branch,
                right_branch,
            }) => {
                push!(Collection(left_branch), Collection(right_branch));
            }
            Item::Collection(L::CapturedMatch { branch, .. }) => {
                push!(Collection(branch));
            }
            Item::Collection(_) => {}
        }
    }
    if matches.len() == 1 {
        matches.pop()
    } else {
        None
    }
}

impl GeneratedOccurrenceInputInspection {
    pub(super) fn parse(
        packet: &Value,
        inputs: &HashMap<String, HashMap<String, Vec<GeometryInputTarget>>>,
        elements: &[Value],
        binding_versions: Option<&ValidatedBindingVersions>,
        numeric_bindings: Option<&[ValidatedNumericBinding]>,
        materialization: Option<&ModuleMaterializationInput>,
        geometry_program: Option<&Value>,
    ) -> Option<Self> {
        let packet = packet.as_object()?;
        if packet.len() != 2 || packet.get("mode")?.as_str()? != "generatedOccurrenceInputs" {
            return None;
        }
        let raw = packet.get("selector")?;
        bounded_json_bytes(raw, MAX_BYTES - 256)?;
        let selector = Selector::deserialize(raw).ok()?;
        if selector.addresses.is_empty()
            || selector.addresses.len() > MAX_ADDRESSES
            || elements.len() > MAX_WORK
        {
            return None;
        }
        let mut element_ids = HashSet::new();
        for element in elements {
            if let Some(id) = element_id(element) {
                if !element_ids.insert(id) {
                    return None;
                }
            }
        }
        let mut addresses_by_slot = HashMap::new();
        let mut scalar_by_version = HashMap::new();
        let mut numeric_by_parameter = HashMap::new();
        let mut local_by_scope: HashMap<String, Vec<usize>> = HashMap::new();
        let mut carry_by_phase = HashMap::new();
        let mut public_export_targets = HashMap::new();
        let mut geometry_value_indices = HashMap::new();
        let mut geometry_frame_addresses = HashMap::<String, Vec<usize>>::new();
        let mut geometry_work = 0usize;
        let mut geometry_entries = HashMap::new();
        if selector
            .addresses
            .iter()
            .any(|a| a.geometry_value.is_some())
        {
            let entries = geometry_program?.as_array()?;
            if entries.len() > MAX_WORK {
                return None;
            }
            for entry in entries {
                let occurrence =
                    super::geometry_value_runtime::decode_geometry_value_occurrence_payload(
                        entry.get("occurrence")?,
                    )
                    .ok()?;
                if geometry_entries.insert(occurrence, entry).is_some() {
                    return None;
                }
            }
        }
        let mut public_exports_by_frame_owner = HashMap::<String, Vec<usize>>::new();
        let element_index = elements
            .iter()
            .filter_map(|element| Some((element_id(element)?, element)))
            .collect::<HashMap<_, _>>();
        let mut public_export_keys = HashSet::new();
        let mut public_export_bindings = HashMap::new();
        let mut selected_static_bindings = HashSet::new();
        let mut public_export_work = 0usize;
        let mut versions = HashMap::new();
        if selector
            .addresses
            .iter()
            .any(|a| a.scalar_version.is_some())
        {
            let program = binding_versions?;
            if program.versions.len() > MAX_WORK {
                return None;
            }
            for version in &program.versions {
                if versions
                    .insert(version.version_id.as_str(), version)
                    .is_some()
                {
                    return None;
                }
            }
        }
        let mut by_numeric_slot = HashMap::new();
        if selector
            .addresses
            .iter()
            .any(|a| a.numeric_parameter.is_some())
        {
            let entries = numeric_bindings?;
            if entries.len() > MAX_WORK {
                return None;
            }
            for entry in entries {
                if by_numeric_slot
                    .insert((entry.element_id.as_str(), entry.parameter_key()), entry)
                    .is_some()
                {
                    return None;
                }
            }
        }
        for (ordinal, address) in selector.addresses.iter().enumerate() {
            // The compiler and Host prove the complete ordered wire list;
            // Rust selects the actual pre-expansion member of that list.
            if address.target_member_index >= MAX_WORK
                || address.consumer_template_id == address.target_template_id
                || address.parameter_key.is_empty()
                || !element_ids.contains(&address.target_template_id)
            {
                return None;
            }
            if let Some(raw) = address.geometry_value.as_ref() {
                if address.scalar_version.is_some()
                    || address.numeric_parameter.is_some()
                    || address.carry_version.is_some()
                    || address.public_export.is_some()
                    || address.target_member_index != 0
                {
                    return None;
                }
                let occurrence =
                    super::geometry_value_runtime::decode_geometry_value_occurrence_payload(
                        &raw.occurrence,
                    )
                    .ok()?;
                if occurrence.mapped_member_index.is_some()
                    || occurrence.runtime_generation.is_some()
                {
                    return None;
                }
                let mut identity = vec![
                    "geometry-value".to_owned(),
                    occurrence.source_statement_id.clone(),
                ];
                identity.extend(occurrence.instance_path.iter().cloned());
                if super::conditional_dependency_runtime::encode_identity_tuple(&identity)
                    != address.consumer_template_id
                {
                    return None;
                }
                let entry = geometry_entries.get(&occurrence)?;
                let owners = entry
                    .get("frameOwnerIds")
                    .and_then(Value::as_array)
                    .map(Vec::as_slice)
                    .unwrap_or_default();
                if owners.len() != raw.frame_owners.len() || owners.len() > 256 {
                    return None;
                }
                let mut seen = HashSet::new();
                for (owner, template) in owners.iter().zip(&raw.frame_owners) {
                    let owner = owner.as_str()?;
                    if !seen.insert(template)
                        || element_index.get(template).and_then(|e| element_type(e))
                            != Some("forGroup")
                    {
                        return None;
                    }
                    let ordered = binding_versions
                        .and_then(|versions| versions.for_group_owners_by_element_id.get(template));
                    if ordered.map_or(owner != template, |entry| entry.owner_statement_id != owner)
                    {
                        return None;
                    }
                }
                if let Some(owner) = raw.frame_owners.last() {
                    geometry_frame_addresses
                        .entry(owner.clone())
                        .or_default()
                        .push(ordinal);
                }
                let path: Vec<String> = serde_json::from_str(&address.parameter_key).ok()?;
                let (_, index) = geometry_index_parent(entry, &path, &address.target_template_id)?;
                unique_geometry_index(
                    entry.get("construction")?,
                    &address.target_template_id,
                    index,
                    &mut geometry_work,
                )?;
                let decoded = super::scalars::validate_typed_expression_payload(index).ok()?;
                if geometry_value_indices
                    .insert(occurrence, (ordinal, Rc::new(decoded)))
                    .is_some()
                {
                    return None;
                }
                continue;
            }
            if let Some(raw) = address.public_export.as_ref() {
                if address.scalar_version.is_some()
                    || address.numeric_parameter.is_some()
                    || address.carry_version.is_some()
                    || address.target_member_index != 0
                    || !elements.iter().any(|element| {
                        element_id(element).as_deref()
                            == Some(address.consumer_template_id.as_str())
                            && element_type(element) == Some("moduleInstance")
                    })
                    || !public_export_keys
                        .insert((&address.consumer_template_id, &address.parameter_key))
                {
                    return None;
                }
                let target = super::line_geometry_input::decode_target(
                    &raw.target,
                    "selected public export",
                )
                .ok()?;
                if !matches!(&target,GeometryInputTarget::ForGroupOccurrence{template_element_id,index:Some(_),target_source_order,..}
                    if template_element_id==&address.target_template_id&&raw.source_order.is_finite()&&raw.source_order>*target_source_order)
                {
                    return None;
                }
                // The provider's nearest enclosing authored forGroup (not
                // its internal loops) owns the selected frame query.
                let mut current = *element_index.get(&address.consumer_template_id)?;
                let mut seen = HashSet::new();
                while let Some(parent) = parent_group_id(current) {
                    public_export_work = public_export_work.saturating_add(1);
                    if public_export_work > MAX_WORK || !seen.insert(parent.clone()) {
                        return None;
                    }
                    current = *element_index.get(&parent)?;
                    if element_type(current) == Some("forGroup") {
                        public_exports_by_frame_owner
                            .entry(parent)
                            .or_default()
                            .push(ordinal);
                        break;
                    }
                }
                let materialization = materialization?;
                public_export_work = public_export_work
                    .saturating_add(materialization.instances.len())
                    .saturating_add(
                        materialization
                            .generated_read_binding_ownership
                            .as_ref()
                            .map_or(0, |ownership| {
                                ownership
                                    .binding_owners
                                    .len()
                                    .saturating_add(ownership.root_binding_ids.len())
                            }),
                    );
                if public_export_work > MAX_WORK {
                    return None;
                }
                let mut snapshots = materialization
                    .instances
                    .iter()
                    .filter(|s| s.instance_id == address.consumer_template_id);
                let provider = snapshots.next()?;
                if snapshots.next().is_some()
                    || provider.instance_path.is_empty()
                    || !provider
                        .descendant_ids
                        .contains(&address.target_template_id)
                {
                    return None;
                }
                let mut allowed = HashSet::new();
                if let Some(ownership) = materialization.generated_read_binding_ownership.as_ref() {
                    let related = materialization
                        .instances
                        .iter()
                        .filter(|s| {
                            s.instance_path.starts_with(&provider.instance_path)
                                || provider.instance_path.starts_with(&s.instance_path)
                        })
                        .map(|s| s.instance_id.as_str())
                        .collect::<HashSet<_>>();
                    allowed.extend(ownership.root_binding_ids.iter().cloned());
                    let mut foreign = HashSet::new();
                    for owner in &ownership.binding_owners {
                        if related.contains(owner.instance_id.as_str()) {
                            allowed.insert(owner.binding_id.clone());
                        } else {
                            foreign.insert(owner.binding_id.as_str());
                        }
                    }
                    // The compiler proves the complete selected tree. Native
                    // additionally rejects any executable scalar binding
                    // transplanted from an unrelated provider instance.
                    let mut work = vec![raw.target.get("index")?];
                    let mut remaining = MAX_WORK;
                    while let Some(node) = work.pop() {
                        remaining = remaining.checked_sub(1)?;
                        if let Some(obj) = node.as_object() {
                            if obj
                                .get("bindingId")
                                .and_then(Value::as_str)
                                .is_some_and(|id| foreign.contains(id))
                            {
                                return None;
                            }
                            work.extend(obj.values());
                        } else if let Some(items) = node.as_array() {
                            work.extend(items);
                        }
                    }
                }
                selected_static_bindings.extend(allowed.iter().cloned());
                public_export_bindings.insert(ordinal, allowed);
                public_export_targets.insert(ordinal, target);
                continue;
            }
            if let Some(carry) = address.carry_version.as_ref() {
                if address.scalar_version.is_some()
                    || address.numeric_parameter.is_some()
                    || address.target_member_index != 0
                    || carry.loop_owners.len() > 256
                    || carry.owner_chain.len() != carry.loop_owners.len()
                {
                    return None;
                }
                let program = binding_versions?;
                let owner = program
                    .for_group_owners_by_element_id
                    .get(&carry.owner_template_id)?;
                if owner.owner_statement_id != carry.owner_statement_id
                    || !element_ids.contains(&carry.owner_template_id)
                {
                    return None;
                }
                let plan = program
                    .immutable_for_groups
                    .get(&carry.owner_statement_id)?;
                let mut matches = plan.carries.iter().filter(|entry| {
                    entry.binding_id == carry.binding_id
                        && entry.next_binding_id == carry.next_binding_id
                        && entry.next_source_order == carry.next_source_order
                });
                let entry = matches.next()?;
                if matches.next().is_some()
                    || address.consumer_template_id
                        != match carry.phase {
                            CarryPhase::Seed => carry.binding_id.as_str(),
                            CarryPhase::Next => carry.next_binding_id.as_str(),
                        }
                {
                    return None;
                }
                let mut seen = HashSet::new();
                for (source, frame) in carry.owner_chain.iter().zip(&carry.loop_owners) {
                    let actual = program
                        .for_group_owners_by_element_id
                        .get(&frame.template_for_group_id);
                    if !seen.insert(&frame.template_for_group_id)
                        || !element_ids.contains(&frame.template_for_group_id)
                        || source.owner_statement_id != frame.owner_statement_id
                        || source.template_for_group_id != frame.template_for_group_id
                    {
                        return None;
                    }
                    if frame.generic {
                        if actual.is_some()
                            || frame.owner_statement_id != frame.template_for_group_id
                            || frame.scope_id != format!("for:{}", frame.owner_statement_id)
                            || frame.iteration_binding_id
                                != format!("binding:iteration:{}", frame.owner_statement_id)
                            || !elements.iter().any(|element| {
                                element_id(element).as_deref()
                                    == Some(frame.template_for_group_id.as_str())
                                    && element_type(element) == Some("forGroup")
                            })
                        {
                            return None;
                        }
                    } else {
                        let actual = actual?;
                        if actual.owner_statement_id != frame.owner_statement_id
                            || actual.scope_id != frame.scope_id
                            || actual.iteration_binding_id != frame.iteration_binding_id
                        {
                            return None;
                        }
                    }
                }
                match carry.phase {
                    CarryPhase::Next
                        if carry.loop_owners.last()?.owner_statement_id
                            != carry.owner_statement_id =>
                    {
                        return None
                    }
                    CarryPhase::Seed
                        if carry
                            .loop_owners
                            .iter()
                            .any(|frame| frame.owner_statement_id == carry.owner_statement_id) =>
                    {
                        return None
                    }
                    _ => {}
                }
                selected_index(
                    match carry.phase {
                        CarryPhase::Seed => &entry.initializer,
                        CarryPhase::Next => &entry.next_expression,
                    },
                    address,
                )?;
                if carry_by_phase
                    .insert(
                        (
                            carry.owner_statement_id.clone(),
                            carry.binding_id.clone(),
                            carry.phase,
                        ),
                        ordinal,
                    )
                    .is_some()
                {
                    return None;
                }
                continue;
            }
            if let Some(parameter) = address.numeric_parameter.as_ref() {
                if address.scalar_version.is_some()
                    || address.target_member_index != 0
                    || !element_ids.contains(&address.consumer_template_id)
                {
                    return None;
                }
                let expression = by_numeric_slot
                    .get(&(address.consumer_template_id.as_str(), parameter.as_str()))?
                    .typed_expression()?;
                if selected_index(expression, address).is_none()
                    || numeric_by_parameter
                        .insert(
                            (address.consumer_template_id.clone(), parameter.clone()),
                            ordinal,
                        )
                        .is_some()
                {
                    return None;
                }
                continue;
            }
            if address.scalar_version.is_some() {
                let version = versions.get(address.consumer_template_id.as_str())?;
                selected_scalar_index(version, address)?;
                if let Some(owners) = address.scalar_version.as_ref()?.loop_owners.as_ref() {
                    let chain = version.control.get("ownerChain")?.as_array()?;
                    let loops: Vec<_> = chain
                        .iter()
                        .filter(|owner| {
                            owner.get("kind").and_then(Value::as_str) == Some("forGroup")
                        })
                        .collect();
                    if chain.len() > 256 || loops.len() != owners.len() {
                        return None;
                    }
                    if let Some(last) = owners.last() {
                        local_by_scope
                            .entry(last.scope_id.clone())
                            .or_default()
                            .push(ordinal);
                    }
                    for (authored, owner) in loops.into_iter().zip(owners) {
                        let actual = binding_versions?
                            .for_group_owners_by_element_id
                            .get(&owner.template_for_group_id)?;
                        if owner.generic
                            || !element_ids.contains(&owner.template_for_group_id)
                            || authored.get("ownerStatementId")?.as_str()?
                                != owner.owner_statement_id
                            || authored.get("scopeId")?.as_str()? != owner.scope_id
                            || authored
                                .get("iterationBindingId")
                                .and_then(Value::as_str)
                                .is_some_and(|id| id != owner.iteration_binding_id)
                            || actual.owner_statement_id != owner.owner_statement_id
                            || actual.scope_id != owner.scope_id
                            || actual.iteration_binding_id != owner.iteration_binding_id
                        {
                            return None;
                        }
                    }
                }
                if scalar_by_version
                    .insert(address.consumer_template_id.clone(), ordinal)
                    .is_some()
                {
                    return None;
                }
                continue;
            }
            if !element_ids.contains(&address.consumer_template_id) {
                return None;
            }
            let target = inputs
                .get(&address.consumer_template_id)?
                .get(&address.parameter_key)?
                .get(address.target_member_index)?;
            if !matches!(target,GeometryInputTarget::ForGroupOccurrence{template_element_id,index:Some(_),..}
                if template_element_id==&address.target_template_id)
            {
                return None;
            }
            if addresses_by_slot
                .insert(
                    (
                        address.consumer_template_id.clone(),
                        address.parameter_key.clone(),
                        address.target_member_index,
                    ),
                    ordinal,
                )
                .is_some()
            {
                return None;
            }
        }
        Some(Self {
            selector,
            addresses_by_slot,
            selected: HashMap::new(),
            work: 0,
            overflow: false,
            scalar_by_version,
            numeric_by_parameter,
            local_by_scope,
            carry_by_phase,
            public_export_targets,
            public_exports_by_frame_owner,
            public_export_bindings,
            selected_static_bindings,
            static_binding_receipts: RefCell::new(HashMap::new()),
            static_binding_bytes: Cell::new(0),
            static_binding_overflow: Cell::new(false),
            public_frame_receipts: RefCell::new(HashMap::new()),
            public_frame_work: Cell::new(0),
            public_frame_overflow: Cell::new(false),
            scalar_capture: Rc::new(RefCell::new(ScalarCapture::default())),
            geometry_value_indices,
            geometry_frame_addresses,
            geometry_capture: Rc::new(RefCell::new(GeometryCapture::default())),
        })
    }
    /// Keep actual successful static conditional version values only for
    /// an explicitly selected export. For-group locals require their own
    /// per-frame receipt and are deliberately not projected here.
    pub(crate) fn observe_static_export_binding(
        &self,
        version: &ValidatedBindingVersion,
        value: &ScalarEvaluation,
    ) {
        if !self.selected_static_bindings.contains(&version.binding_id)
            || !matches!(value, ScalarEvaluation::Ok { .. })
        {
            return;
        }
        let Some(chain) = version.control.get("ownerChain").and_then(Value::as_array) else {
            return;
        };
        if chain.is_empty()
            || chain
                .iter()
                .any(|owner| owner.get("kind").and_then(Value::as_str) == Some("forGroup"))
        {
            return;
        }
        let mut receipts = self.static_binding_receipts.borrow_mut();
        if self.static_binding_overflow.get() {
            return;
        }
        let remaining = MAX_BYTES.saturating_sub(self.static_binding_bytes.get());
        let bytes = bounded_json_bytes(&super::scalars::scalar_evaluation_json(value), remaining);
        if receipts.len() >= MAX_WORK || bytes.is_none() {
            self.static_binding_overflow.set(true);
            receipts.clear();
            return;
        }
        self.static_binding_bytes.set(
            self.static_binding_bytes
                .get()
                .saturating_add(bytes.unwrap_or(remaining)),
        );
        receipts
            .entry(version.binding_id.clone())
            .and_modify(|old| *old = None)
            .or_insert_with(|| Some(value.clone()));
    }
    pub(crate) fn scalar_scope(
        &self,
        version: &ValidatedBindingVersion,
    ) -> Option<ScalarOccurrenceScope> {
        if self.scalar_by_version.is_empty()
            && self.numeric_by_parameter.is_empty()
            && self.carry_by_phase.is_empty()
        {
            return None;
        }
        let selected = self
            .scalar_by_version
            .get(&version.version_id)
            .and_then(|ordinal| {
                let address = &self.selector.addresses[*ordinal];
                if address
                    .scalar_version
                    .as_ref()?
                    .loop_owners
                    .as_ref()
                    .is_some_and(|owners| !owners.is_empty())
                {
                    return None;
                }
                selected_scalar_index(version, address)
                    .map(|index| (*ordinal, index as *const Node as usize, None))
            });
        let prior = std::mem::replace(&mut self.scalar_capture.borrow_mut().active, selected);
        Some(ScalarOccurrenceScope(self.scalar_capture.clone(), prior))
    }
    fn local_path(
        address: &Address,
        frames: &[(&str, &str, usize)],
    ) -> Option<(String, Vec<ForGroupGeneratedOccurrenceStep>)> {
        let owners = if let Some(carry) = address.carry_version.as_ref() {
            &carry.loop_owners
        } else {
            address.scalar_version.as_ref()?.loop_owners.as_ref()?
        };
        if owners.is_empty() && address.carry_version.is_none() || owners.len() != frames.len() {
            return None;
        }
        let mut path = Vec::new();
        for (owner, (scope, binder, ordinal)) in owners.iter().zip(frames) {
            if owner.scope_id != *scope || owner.iteration_binding_id != *binder {
                return None;
            }
            path.push(ForGroupGeneratedOccurrenceStep {
                template_for_group_id: owner.template_for_group_id.clone(),
                iteration_index: *ordinal,
            });
        }
        let ordinals: Vec<_> = frames.iter().map(|(_, _, ordinal)| *ordinal).collect();
        let id = serde_json::to_string(&(address.consumer_template_id.as_str(), ordinals)).ok()?;
        Some((id, path))
    }
    /// The scheduler explicitly withdrew an entire top-level loop attempt
    /// to resolve newly selected demand. Its scalar/Carry frame executions
    /// were provisional, unlike already-materialized drawable rows that the
    /// replay can retain. Keep the cumulative bounds and never clear a real
    /// duplicate/overflow verdict; only reopen the exact retired roster.
    pub(crate) fn retire_loop_attempt(&self, owner: &str) {
        // Only the explicit scheduler retirement can reopen a captured
        // generated provider occurrence; a duplicate within one live
        // attempt remains ambiguous. Cumulative budgets are never reset.
        if !self.public_frame_overflow.get() {
            self.public_frame_receipts
                .borrow_mut()
                .retain(|_, receipt| {
                    receipt
                        .path
                        .first()
                        .map_or(true, |step| step.template_for_group_id != owner)
                });
        }
        let mut capture = self.scalar_capture.borrow_mut();
        if capture.overflow {
            return;
        }
        for (ordinal, address) in self.selector.addresses.iter().enumerate() {
            let top_owner = address
                .carry_version
                .as_ref()
                .map(|carry| {
                    carry
                        .loop_owners
                        .first()
                        .map(|item| item.template_for_group_id.as_str())
                        .unwrap_or(carry.owner_template_id.as_str())
                })
                .or_else(|| {
                    address
                        .scalar_version
                        .as_ref()?
                        .loop_owners
                        .as_ref()?
                        .first()
                        .map(|item| item.template_for_group_id.as_str())
                });
            if top_owner != Some(owner) {
                continue;
            }
            if let Some(roster) = capture.local_roster.remove(&ordinal) {
                for (consumer, _) in roster {
                    let key = (ordinal, consumer);
                    capture.local_keys.remove(&key);
                    capture.scoped_selected.remove(&key);
                    capture.scoped_seen.remove(&key);
                }
            }
        }
    }

    fn same_occurrence_path(
        a: &[ForGroupGeneratedOccurrenceStep],
        b: &[ForGroupGeneratedOccurrenceStep],
    ) -> bool {
        a.len() == b.len()
            && a.iter().zip(b.iter()).all(|(a, b)| {
                a.template_for_group_id == b.template_for_group_id
                    && a.iteration_index == b.iteration_index
            })
    }

    /// Observe a generated provider at the ordinary frame exit, while its
    /// exact binding/geometry resolver is still alive. Its own internal
    /// child loops have completed; only the provider's owning frame may
    /// publish this receipt.
    pub(crate) fn has_public_exports(&self) -> bool {
        !self.public_exports_by_frame_owner.is_empty()
    }
    pub(crate) fn capture_public_exports_for_frame(
        &self,
        state: &EvaluationState,
        resolver: &dyn ScalarDocumentBindingResolver,
        path: &[ForGroupGeneratedOccurrenceStep],
    ) {
        if self.public_frame_overflow.get() {
            return;
        }
        let Some(ordinals) = path.last().and_then(|step| {
            self.public_exports_by_frame_owner
                .get(&step.template_for_group_id)
        }) else {
            return;
        };
        let _read_only = state.actual_reads.suspend();
        for ordinal in ordinals {
            let Some(target) = self.public_export_targets.get(ordinal) else {
                continue;
            };
            let address = &self.selector.addresses[*ordinal];
            let work = self
                .public_frame_work
                .get()
                .saturating_add(state.for_group_generated_rows.len().saturating_mul(2))
                .saturating_add(path.len() + 1);
            self.public_frame_work.set(work);
            if work > MAX_WORK {
                self.public_frame_overflow.set(true);
                self.public_frame_receipts.borrow_mut().clear();
                return;
            }
            let Some(runtime) = resolver.current_geometry_element_id(&address.consumer_template_id)
            else {
                continue;
            };
            let mut providers = state.for_group_generated_rows.iter().filter(|row| {
                row.template_element_id == address.consumer_template_id
                    && row.generated_element_id == runtime
                    && row.element_type == "moduleInstance"
            });
            let Some(provider) = providers.next() else {
                continue;
            };
            if providers.next().is_some()
                || !Self::same_occurrence_path(&provider.occurrence_path, path)
            {
                continue;
            }
            let GeometryInputTarget::ForGroupOccurrence {
                template_element_id,
                index,
                target_source_order,
                stage_path,
                ..
            } = target
            else {
                continue;
            };
            let Some(export) = address.public_export.as_ref() else {
                continue;
            };
            let resolved = super::scalar_expression_runtime::for_group_occurrence_element_id(
                state,
                resolver,
                template_element_id,
                index.as_deref(),
                *target_source_order,
                Some(export.source_order),
                stage_path.as_deref(),
            )
            .ok();
            let mut receipts = self.public_frame_receipts.borrow_mut();
            receipts
                .entry((*ordinal, runtime))
                .and_modify(|old| old.generated_id = None)
                .or_insert_with(|| PublicFrameReceipt {
                    path: path.to_vec(),
                    generated_id: resolved,
                });
        }
    }

    pub(crate) fn register_local_frame(&self, frames: &[(&str, &str, usize)]) {
        let Some((scope, _, _)) = frames.last() else {
            return;
        };
        let Some(addresses) = self.local_by_scope.get(*scope) else {
            return;
        };
        for ordinal in addresses {
            self.register_frame(*ordinal, frames);
        }
    }
    fn register_frame(&self, ordinal: usize, frames: &[(&str, &str, usize)]) -> Option<String> {
        let (id, path) = Self::local_path(&self.selector.addresses[ordinal], frames)?;
        self.register_context(ordinal, id, path)
    }
    fn register_context(
        &self,
        ordinal: usize,
        id: String,
        path: Vec<ForGroupGeneratedOccurrenceStep>,
    ) -> Option<String> {
        let mut capture = self.scalar_capture.borrow_mut();
        if capture.overflow {
            return None;
        }
        capture.work = capture.work.saturating_add(1 + path.len());
        let Some(bytes) = bounded_json_bytes(
            &json!({"addressIndex":ordinal,"runtimeConsumerId":id,"consumerOccurrencePath":path}),
            MAX_BYTES.saturating_sub(capture.local_bytes),
        ) else {
            capture.overflow = true;
            return None;
        };
        capture.local_bytes = capture.local_bytes.saturating_add(bytes + 1);
        if !capture.local_keys.insert((ordinal, id.clone())) || capture.work > MAX_WORK {
            capture.overflow = true;
            return None;
        }
        capture
            .local_roster
            .entry(ordinal)
            .or_default()
            .push((id.clone(), path));
        Some(id)
    }
    fn scoped_capture(
        &self,
        selected: Option<(usize, &Node, String)>,
    ) -> Option<ScopedOccurrenceCapture> {
        let mut capture = self.scalar_capture.borrow_mut();
        if capture.overflow {
            return None;
        }
        let mut key = None;
        let active = selected.and_then(|(ordinal, index, consumer)| {
            let occurrence = (ordinal, consumer.clone());
            // A duplicate execution cannot masquerade as the single
            // successfully installed value of this exact consumer.
            if !capture.scoped_seen.insert(occurrence.clone()) {
                capture.scoped_selected.remove(&occurrence);
                return None;
            }
            if capture.scoped_seen.len() > MAX_WORK {
                capture.overflow = true;
                return None;
            }
            key = Some(occurrence);
            Some((ordinal, index as *const Node as usize, Some(consumer)))
        });
        let prior = std::mem::replace(&mut capture.active, active);
        Some(ScopedOccurrenceCapture {
            scope: Some(ScalarOccurrenceScope(self.scalar_capture.clone(), prior)),
            capture: self.scalar_capture.clone(),
            key,
            committed: false,
        })
    }
    pub(crate) fn local_scope(
        &self,
        version: &ValidatedBindingVersion,
        frames: &[(&str, &str, usize)],
    ) -> Option<ScopedOccurrenceCapture> {
        if self.local_by_scope.is_empty() {
            return None;
        }
        let selected = self
            .scalar_by_version
            .get(&version.version_id)
            .and_then(|ordinal| {
                let address = &self.selector.addresses[*ordinal];
                let (consumer, _) = Self::local_path(address, frames)?;
                if !self
                    .scalar_capture
                    .borrow()
                    .local_keys
                    .contains(&(*ordinal, consumer.clone()))
                {
                    return None;
                }
                Some((*ordinal, selected_scalar_index(version, address)?, consumer))
            });
        self.scoped_capture(selected)
    }
    pub(crate) fn numeric_scope(
        &self,
        entry: &ValidatedNumericBinding,
        expression: &Node,
        consumer: &str,
    ) -> Option<ScopedOccurrenceCapture> {
        if self.numeric_by_parameter.is_empty() {
            return None;
        }
        let selected = self
            .numeric_by_parameter
            .get(&(entry.element_id.clone(), entry.parameter_key().to_owned()))
            .and_then(|ordinal| {
                Some((
                    *ordinal,
                    selected_index(expression, &self.selector.addresses[*ordinal])?,
                    consumer.to_owned(),
                ))
            });
        self.scoped_capture(selected)
    }
    pub(crate) fn carry_scope(
        &self,
        owner: &str,
        binding: &str,
        phase: CarryPhase,
        expression: &Node,
        frames: &[(&str, &str, usize)],
        actual_path: &[ForGroupGeneratedOccurrenceStep],
    ) -> Option<ScopedOccurrenceCapture> {
        if self.carry_by_phase.is_empty() {
            return None;
        }
        let selected = self
            .carry_by_phase
            .get(&(owner.to_owned(), binding.to_owned(), phase))
            .and_then(|ordinal| {
                let address = &self.selector.addresses[*ordinal];
                let owners = &address.carry_version.as_ref()?.loop_owners;
                if owners.len() != actual_path.len()
                    || frames.len() > owners.len()
                    || !owners.iter().zip(actual_path).all(|(owner, step)| {
                        owner.template_for_group_id == step.template_for_group_id
                    })
                {
                    return None;
                }
                let prefix = owners.len() - frames.len();
                if !owners[prefix..]
                    .iter()
                    .zip(&actual_path[prefix..])
                    .zip(frames)
                    .all(|((owner, step), (scope, binder, index))| {
                        !owner.generic
                            && owner.scope_id == *scope
                            && owner.iteration_binding_id == *binder
                            && step.iteration_index == *index
                    })
                {
                    return None;
                }
                let indices: Vec<_> = actual_path
                    .iter()
                    .map(|step| step.iteration_index)
                    .collect();
                let id = serde_json::to_string(&(address.consumer_template_id.as_str(), indices))
                    .ok()?;
                let consumer = self.register_context(*ordinal, id, actual_path.to_vec())?;
                Some((*ordinal, selected_index(expression, address)?, consumer))
            });
        self.scoped_capture(selected)
    }
    // A selected immutable slot may be evaluated repeatedly inside the real
    // loop runtime. Register that runtime's exact frame, not binder values or
    // a guessed generated ID. This is entirely inspection-local.
    pub(crate) fn geometry_frame_scope(
        &self,
        ancestors: &[ForGroupGeneratedOccurrenceStep],
        template: &str,
        ordinal: usize,
    ) -> Option<GeometryFrameScope> {
        if self.geometry_frame_addresses.is_empty() {
            return None;
        }
        let mut capture = self.geometry_capture.borrow_mut();
        if capture.overflow {
            return None;
        }
        capture.work = capture.work.saturating_add(ancestors.len() + 1);
        if capture.work > MAX_WORK || ancestors.len() >= 256 {
            capture.overflow = true;
            return None;
        }
        let mut path = ancestors.to_vec();
        path.push(ForGroupGeneratedOccurrenceStep {
            template_for_group_id: template.to_owned(),
            iteration_index: ordinal,
        });
        for &address_index in self
            .geometry_frame_addresses
            .get(template)
            .into_iter()
            .flatten()
        {
            let address = &self.selector.addresses[address_index];
            let Some(value) = address.geometry_value.as_ref() else {
                continue;
            };
            capture.work = capture.work.saturating_add(path.len() + 1);
            if capture.work > MAX_WORK {
                capture.overflow = true;
                break;
            }
            if value.frame_owners.is_empty()
                || value.frame_owners.len() != path.len()
                || !value
                    .frame_owners
                    .iter()
                    .zip(&path)
                    .all(|(owner, step)| owner == &step.template_for_group_id)
            {
                continue;
            }
            let consumer = json!([
                address.consumer_template_id,
                path.iter()
                    .map(|step| step.iteration_index)
                    .collect::<Vec<_>>()
            ])
            .to_string();
            if !capture
                .frame_keys
                .contains(&(address_index, consumer.clone()))
            {
                let receipt = json!({"runtimeConsumerId":consumer,"path":path});
                let Some(bytes) =
                    bounded_json_bytes(&receipt, MAX_BYTES.saturating_sub(capture.roster_bytes))
                else {
                    capture.overflow = true;
                    break;
                };
                capture.roster_bytes = capture.roster_bytes.saturating_add(bytes);
                capture.frame_keys.insert((address_index, consumer.clone()));
                capture
                    .roster
                    .entry(address_index)
                    .or_default()
                    .push((consumer, path.clone()));
            }
        }
        let previous = std::mem::replace(&mut capture.frame_path, path);
        Some(GeometryFrameScope {
            capture: Rc::clone(&self.geometry_capture),
            previous,
        })
    }
    pub(crate) fn geometry_scope(
        &self,
        occurrence: &GeometryValueOccurrence,
        construction: &super::geometry_value_runtime::GeometryValueConstruction,
    ) -> Option<GeometryOccurrenceScope> {
        if self.geometry_value_indices.is_empty() {
            return None;
        }
        let mut capture = self.geometry_capture.borrow_mut();
        let next = self
            .geometry_value_indices
            .get(occurrence)
            .and_then(|(ordinal, index)| {
                let address = &self.selector.addresses[*ordinal];
                let owners = &address.geometry_value.as_ref()?.frame_owners;
                let consumer = if owners.is_empty() {
                    address.consumer_template_id.clone()
                } else {
                    if owners.len() > capture.frame_path.len()
                        || !owners
                            .iter()
                            .zip(&capture.frame_path)
                            .all(|(owner, step)| owner == &step.template_for_group_id)
                    {
                        return None;
                    }
                    let consumer = json!([
                        address.consumer_template_id,
                        capture.frame_path[..owners.len()]
                            .iter()
                            .map(|step| step.iteration_index)
                            .collect::<Vec<_>>()
                    ])
                    .to_string();
                    if !capture.frame_keys.contains(&(*ordinal, consumer.clone())) {
                        return None;
                    }
                    consumer
                };
                let selected_node = find_geometry_index_pointer(
                    construction,
                    index,
                    self.selector.addresses[*ordinal]
                        .target_template_id
                        .as_str(),
                    &mut capture.work,
                )?;
                Some(GeometryAttempt {
                    ordinal: *ordinal,
                    consumer,
                    selected_node,
                    observed: None,
                })
            });
        let previous = std::mem::replace(&mut capture.active, next);
        Some(GeometryOccurrenceScope {
            capture: Rc::clone(&self.geometry_capture),
            previous,
            committed: false,
        })
    }
    pub(crate) fn observe_scalar(&self, index: &Node, template: &str, generated_id: &str) {
        if !self.geometry_value_indices.is_empty() {
            let mut geometry = self.geometry_capture.borrow_mut();
            if geometry.active.as_ref().is_some_and(|a| {
                a.selected_node == index as *const Node as usize
                    && self.selector.addresses[a.ordinal].target_template_id == template
            }) {
                geometry.work += 1;
                if geometry.work > MAX_WORK {
                    geometry.overflow = true;
                } else if let Some(active) = geometry.active.as_mut() {
                    let chosen = Some(generated_id.to_owned());
                    match &mut active.observed {
                        None => active.observed = Some(chosen),
                        Some(old) if *old != chosen => *old = None,
                        _ => {}
                    }
                }
            }
        }
        let mut capture = self.scalar_capture.borrow_mut();
        let Some((ordinal, selected_node, runtime_consumer)) = capture.active.as_ref() else {
            return;
        };
        if capture.overflow
            || *selected_node != index as *const Node as usize
            || self.selector.addresses[*ordinal].target_template_id != template
        {
            return;
        }
        let (ordinal, runtime_consumer) = (*ordinal, runtime_consumer.clone());
        capture.work += 1;
        if capture.work > MAX_WORK {
            capture.overflow = true;
            capture.selected.clear();
            capture.scoped_selected.clear();
            return;
        }
        let chosen = if let Some(consumer) = runtime_consumer {
            capture.scoped_selected.entry((ordinal, consumer))
        } else {
            // Different HashMap key types use separate entry paths.
            capture
                .selected
                .entry(ordinal)
                .and_modify(|old| {
                    if old.as_deref() != Some(generated_id) {
                        *old = None;
                    }
                })
                .or_insert_with(|| Some(generated_id.to_owned()));
            return;
        };
        chosen
            .and_modify(|old| {
                if old.as_deref() != Some(generated_id) {
                    *old = None;
                }
            })
            .or_insert_with(|| Some(generated_id.to_owned()));
    }

    pub(super) fn observe(
        &mut self,
        consumer_template_id: &str,
        runtime_consumer_id: &str,
        key: &str,
        member: usize,
        targets: &[GeometryInputTarget],
    ) {
        let Some(&ordinal) =
            self.addresses_by_slot
                .get(&(consumer_template_id.to_owned(), key.to_owned(), member))
        else {
            return;
        };
        if self.overflow {
            return;
        }
        self.work += 1;
        if self.work > MAX_WORK {
            self.overflow = true;
            self.selected.clear();
            return;
        }
        let chosen = match targets {
            [GeometryInputTarget::Drawable { element_id, .. }] => Some(element_id.clone()),
            _ => None,
        };
        self.selected
            .entry((ordinal, runtime_consumer_id.to_owned()))
            .and_modify(|old| *old = None)
            .or_insert(chosen);
    }

    pub(super) fn result(
        &self,
        state: &EvaluationState,
        versions: Option<&[Value]>,
        resolver: &dyn ScalarDocumentBindingResolver,
    ) -> Value {
        let unavailable = || json!({"selector":self.selector,"status":"unavailable","rows":[]});
        let scalar = self.scalar_capture.borrow();
        let geometry_capture = self.geometry_capture.borrow();
        if self.overflow
            || scalar.overflow
            || geometry_capture.overflow
            || self.static_binding_overflow.get()
            || self.public_frame_overflow.get()
            || state
                .for_group_generated_rows
                .len()
                .saturating_add(self.work)
                > MAX_WORK
        {
            return unavailable();
        }
        let consumers: HashSet<_> = self
            .selector
            .addresses
            .iter()
            .map(|a| a.consumer_template_id.as_str())
            .collect();
        let mut contexts: HashMap<&str, Vec<_>> = HashMap::new();
        let mut generated = HashMap::new();
        for row in &state.for_group_generated_rows {
            if generated
                .insert(row.generated_element_id.as_str(), row)
                .is_some()
            {
                return unavailable();
            }
            if consumers.contains(row.template_element_id.as_str()) {
                contexts
                    .entry(row.template_element_id.as_str())
                    .or_default()
                    .push(row);
            }
        }
        let mut rows = Vec::new();
        let mut execution_contexts = Vec::new();
        let mut unavailable_addresses = Vec::new();
        let mut resolved = 0;
        let base = unavailable();
        let Some(mut used_bytes) = bounded_json_bytes(&base, MAX_BYTES) else {
            return base;
        };
        let mut output_work = state
            .for_group_generated_rows
            .len()
            .saturating_add(self.work)
            .saturating_add(scalar.work)
            .saturating_add(scalar.scoped_seen.len())
            .saturating_add(self.public_frame_work.get())
            .saturating_add(geometry_capture.work);
        let executed_versions: HashSet<&str> = if self.scalar_by_version.is_empty() {
            HashSet::new()
        } else {
            let versions = versions.unwrap_or_default();
            output_work = output_work.saturating_add(versions.len());
            if output_work > MAX_WORK {
                return unavailable();
            }
            versions
                .iter()
                .filter_map(|row| {
                    if row.get("status")?.as_str()? == "executed" {
                        row.get("versionId")?.as_str()
                    } else {
                        None
                    }
                })
                .collect()
        };
        // A standalone export has no ordinary consumer. Observe only the
        // already materialized provider, using the canonical native index
        // resolver against its successful immutable instance snapshot.
        let export_work = self
            .public_export_targets
            .len()
            .saturating_mul(state.for_group_generated_rows.len());
        output_work = output_work.saturating_add(export_work);
        if output_work > MAX_WORK {
            return unavailable();
        }
        let _read_only = state.actual_reads.suspend();
        drop(scalar);
        let public_targets = self
            .public_export_targets
            .iter()
            .filter_map(|(ordinal, target)| {
                let address = &self.selector.addresses[*ordinal];
                if contexts.contains_key(address.consumer_template_id.as_str()) {
                    return None;
                }
                let GeometryInputTarget::ForGroupOccurrence {
                    template_element_id,
                    index,
                    target_source_order,
                    stage_path,
                    ..
                } = target
                else {
                    return None;
                };
                let snapshot = state
                    .instance_base_geometry
                    .get(&address.consumer_template_id)?;
                let allowed = self.public_export_bindings.get(ordinal)?;
                let receipts = self.static_binding_receipts.borrow();
                let local = receipts
                    .iter()
                    .filter_map(|(binding, value)| {
                        if !allowed.contains(binding) {
                            return None;
                        }
                        Some((binding.clone(), value.as_ref()?.clone()))
                    })
                    .collect::<HashMap<_, _>>();
                let scoped = resolver.selected_static_export_resolver(&local);
                let id = super::scalar_expression_runtime::for_group_occurrence_element_id(
                    state,
                    scoped.as_deref().unwrap_or(resolver),
                    template_element_id,
                    index.as_deref(),
                    *target_source_order,
                    Some(address.public_export.as_ref()?.source_order),
                    stage_path.as_deref(),
                )
                .ok()?;
                snapshot
                    .iter()
                    .any(|row| row.get("elementId").and_then(Value::as_str) == Some(id.as_str()))
                    .then_some((*ordinal, id))
            })
            .collect::<HashMap<_, _>>();
        let scalar = self.scalar_capture.borrow();
        let public_frames = self.public_frame_receipts.borrow();
        for (ordinal, address) in self.selector.addresses.iter().enumerate() {
            let public_target = public_targets.get(&ordinal);
            let mut publish = |consumer: &str, path: Value| {
                if rows.len() >= MAX_WORK {
                    return false;
                }
                let local = address.carry_version.is_some()
                    || address
                        .scalar_version
                        .as_ref()
                        .and_then(|v| v.loop_owners.as_ref())
                        .is_some_and(|owners| !owners.is_empty());
                let target = if address.geometry_value.is_some() {
                    geometry_capture
                        .selected
                        .get(&(ordinal, consumer.to_owned()))
                        .and_then(|id| id.as_ref())
                } else if address.public_export.is_some() {
                    if consumer == address.consumer_template_id {
                        public_target
                    } else {
                        public_frames
                            .get(&(ordinal, consumer.to_owned()))
                            .and_then(|receipt| receipt.generated_id.as_ref())
                    }
                } else if address.scalar_version.is_some() && !local {
                    scalar.selected.get(&ordinal).and_then(|id| id.as_ref())
                } else if address.numeric_parameter.is_some() || local {
                    scalar
                        .scoped_selected
                        .get(&(ordinal, consumer.to_owned()))
                        .and_then(|id| id.as_ref())
                } else {
                    self.selected
                        .get(&(ordinal, consumer.to_owned()))
                        .and_then(|id| id.as_ref())
                };
                let target_row = target
                    .and_then(|id| generated.get(id.as_str()))
                    .filter(|row| {
                        row.template_element_id == address.target_template_id
                            && state
                                .computed_geometry
                                .contains_key(&row.generated_element_id)
                    });
                let row = target_row.filter(|row| {
                    if let Some(raw) = address.geometry_value.as_ref() {
                        if raw.frame_owners.is_empty() {
                            super::geometry_value_runtime::decode_geometry_value_occurrence_payload(
                                &raw.occurrence,
                            )
                            .ok()
                            .is_some_and(|occurrence| {
                                state.computed_geometry_values.contains_key(&occurrence)
                            })
                        } else {
                            geometry_capture
                                .frame_keys
                                .contains(&(ordinal, consumer.to_owned()))
                        }
                    } else if address.public_export.is_some() {
                        let in_snapshot = state
                            .instance_base_geometry
                            .get(&address.consumer_template_id)
                            .is_some_and(|snapshot| {
                                snapshot.iter().any(|shape| {
                                    shape.get("elementId").and_then(Value::as_str)
                                        == Some(row.generated_element_id.as_str())
                                })
                            });
                        let in_frame = if consumer == address.consumer_template_id {
                            true
                        } else {
                            generated.get(consumer).is_some_and(|provider| {
                                let prefix = &provider.occurrence_path;
                                public_frames
                                    .get(&(ordinal, consumer.to_owned()))
                                    .is_some_and(|receipt| {
                                        Self::same_occurrence_path(&receipt.path, prefix)
                                    })
                                    && row.occurrence_path.len() >= prefix.len()
                                    && Self::same_occurrence_path(
                                        &row.occurrence_path[..prefix.len()],
                                        prefix,
                                    )
                            })
                        };
                        in_snapshot && in_frame
                    } else if local {
                        scalar.local_keys.contains(&(ordinal, consumer.to_owned()))
                    } else if address.scalar_version.is_some() {
                        executed_versions.contains(consumer)
                    } else {
                        state.computed_geometry.contains_key(consumer)
                    }
                });
                output_work = output_work
                    .saturating_add(1 + path.as_array().map_or(0, Vec::len))
                    .saturating_add(row.map_or(0, |target| target.occurrence_path.len()));
                if output_work > MAX_WORK {
                    return false;
                }
                let value = if let Some(target) = row {
                    resolved += 1;
                    json!({"addressIndex":ordinal,"runtimeConsumerId":consumer,"consumerOccurrencePath":path,
                        "status":"resolved","generatedElementId":target.generated_element_id,"targetOccurrencePath":target.occurrence_path})
                } else {
                    json!({"addressIndex":ordinal,"runtimeConsumerId":consumer,"consumerOccurrencePath":path,"status":"unavailable"})
                };
                let Some(bytes) =
                    bounded_json_bytes(&value, MAX_BYTES.saturating_sub(used_bytes + 1))
                else {
                    return false;
                };
                used_bytes += bytes + 1;
                rows.push(value);
                true
            };
            if address
                .geometry_value
                .as_ref()
                .is_some_and(|v| !v.frame_owners.is_empty())
            {
                if let Some(frames) = geometry_capture.roster.get(&ordinal) {
                    for (consumer, path) in frames {
                        execution_contexts.push(json!({"addressIndex":ordinal,"runtimeConsumerId":consumer,"consumerOccurrencePath":path}));
                        if !publish(consumer, json!(path)) {
                            return unavailable();
                        }
                    }
                } else {
                    unavailable_addresses.push(ordinal);
                }
            } else if address.carry_version.is_some()
                || address
                    .scalar_version
                    .as_ref()
                    .and_then(|v| v.loop_owners.as_ref())
                    .is_some_and(|owners| !owners.is_empty())
            {
                if let Some(frames) = scalar.local_roster.get(&ordinal) {
                    for (consumer, path) in frames {
                        execution_contexts.push(json!({"addressIndex":ordinal,"runtimeConsumerId":consumer,"consumerOccurrencePath":path}));
                        if !publish(consumer, json!(path)) {
                            return unavailable();
                        }
                    }
                } else {
                    // An inactive or empty loop contributes no fictitious
                    // execution frame. Keep successful sibling addresses.
                    unavailable_addresses.push(ordinal);
                }
            } else if address.scalar_version.is_some() {
                if !publish(&address.consumer_template_id, json!([])) {
                    return unavailable();
                }
            } else if let Some(calls) = contexts.get(address.consumer_template_id.as_str()) {
                for row in calls {
                    if !publish(&row.generated_element_id, json!(row.occurrence_path)) {
                        return unavailable();
                    }
                }
            } else if !publish(&address.consumer_template_id, json!([])) {
                return unavailable();
            }
        }
        let status = if resolved == 0 {
            "unavailable"
        } else if resolved == rows.len() && unavailable_addresses.is_empty() {
            "complete"
        } else {
            "partial"
        };
        let mut result = json!({"selector":self.selector,"status":status,"rows":rows});
        if !execution_contexts.is_empty() {
            result["executionContexts"] = json!(execution_contexts);
        }
        if !unavailable_addresses.is_empty() {
            result["unavailableAddresses"] = json!(unavailable_addresses);
        }
        if bounded_json_bytes(&result, MAX_BYTES).is_none() {
            unavailable()
        } else {
            result
        }
    }
}
