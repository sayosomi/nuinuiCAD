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

use super::local_loop_inspection::{bounded_json_bytes, LocalLoopInspection};
use super::numeric_binding_runtime::ValidatedNumericBinding;
use super::scalars::{
    BuiltinFunctionName, GeometryInterfaceType, ScalarDocumentBindingResolver, ScalarEvaluation,
    ScalarType, TypedBuiltinArgument, TypedScalarCallTarget, TypedScalarExpression as Node,
    ValidatedBindingVersion, ValidatedBindingVersionKind, ValidatedBindingVersions,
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
    geometry_value_indices: HashMap<GeometryValueOccurrence, (usize, Rc<Node>, usize)>,
    geometry_frame_addresses: HashMap<String, Vec<usize>>,
    geometry_retirement_addresses: HashMap<String, Vec<usize>>,
    geometry_capture: Rc<RefCell<GeometryCapture>>,
}
#[derive(Default)]
struct GeometryCapture {
    active: Option<GeometryAttempt>,
    selected: HashMap<(usize, String), Option<String>>,
    frame_path: Vec<ForGroupGeneratedOccurrenceStep>,
    roster: HashMap<usize, Vec<String>>,
    frame_paths: HashMap<(usize, String), Vec<ForGroupGeneratedOccurrenceStep>>,
    retained_by: HashMap<(usize, String), HashSet<String>>,
    by_consumer: HashMap<String, HashSet<(usize, String)>>,
    pending_retained: HashSet<(usize, String)>,
    current_consumer: Option<String>,
    roster_bytes: usize,
    overflow: bool,
    work: usize,
}
impl GeometryCapture {
    fn retire_address(&mut self, ordinal: usize, computed: &HashMap<String, Value>) {
        self.work = self.work.saturating_add(1);
        if self.work > MAX_WORK {
            self.overflow = true;
            return;
        }
        if let Some(roster) = self.roster.remove(&ordinal) {
            let mut kept = Vec::new();
            for consumer in roster {
                let key = (ordinal, consumer.clone());
                self.work = self
                    .work
                    .saturating_add(1 + self.retained_by.get(&key).map_or(0, HashSet::len));
                if self.work > MAX_WORK {
                    self.overflow = true;
                    return;
                }
                // Sparse-demand expansion keeps already successful drawables.
                // Only an actual consumer publication can retain its selected
                // immutable read across retirement; frame membership alone is
                // not enough. A retired binding-only/failed attempt is removed.
                if self.selected.get(&key).is_some_and(Option::is_some)
                    && self
                        .retained_by
                        .get(&key)
                        .is_some_and(|ids| ids.iter().any(|id| computed.contains_key(id)))
                {
                    self.pending_retained.insert(key);
                    kept.push(consumer);
                    continue;
                }
                self.frame_paths.remove(&key);
                self.selected.remove(&key);
                self.retained_by.remove(&key);
                self.pending_retained.remove(&key);
            }
            if !kept.is_empty() {
                self.roster.insert(ordinal, kept);
            }
        }
        if self
            .active
            .as_ref()
            .is_some_and(|attempt| attempt.ordinal == ordinal)
        {
            self.active = None;
        }
    }
}
pub(crate) struct GeometryConsumerScope {
    capture: Rc<RefCell<GeometryCapture>>,
    previous: Option<String>,
}
impl Drop for GeometryConsumerScope {
    fn drop(&mut self) {
        self.capture.borrow_mut().current_consumer = self.previous.take();
    }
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
    retained_by: Option<String>,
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
            let key = (attempt.ordinal, attempt.consumer);
            if chosen.is_some() {
                capture.pending_retained.remove(&key);
                if let Some(id) = attempt.retained_by {
                    let bytes = id.len().saturating_add(key.1.len());
                    capture.roster_bytes = capture.roster_bytes.saturating_add(bytes);
                    if capture.roster_bytes > MAX_BYTES {
                        capture.overflow = true;
                    } else {
                        capture
                            .by_consumer
                            .entry(id.clone())
                            .or_default()
                            .insert(key.clone());
                        capture
                            .retained_by
                            .entry(key.clone())
                            .or_default()
                            .insert(id);
                    }
                }
            }
            capture
                .selected
                .entry(key)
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
// Walk the exact compiler wire child path on the decoded constructor. Equal
// provider-authored ASTs in distinct call arguments remain distinct addresses.
fn find_geometry_index_pointer(
    construction: &super::geometry_value_runtime::GeometryValueConstruction,
    expected: &Node,
    template: &str,
    encoded_path: &str,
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
        Path(&'a T),
        Resolved(&'a super::scalars::ScalarExpressionResolvedGeometryTarget),
        Placement(&'a V),
        Bound(&'a B),
        Input(&'a GeometryInputTarget),
        Collection(&'a L),
        Arg(&'a TypedBuiltinArgument),
        Index(&'a Node, &'a str),
    }
    let path: Vec<String> = serde_json::from_str(encoded_path).ok()?;
    if path.is_empty() || path.len() > 256 || serde_json::to_string(&path).ok()? != encoded_path {
        return None;
    }
    *work = work.checked_add(path.len() + 1)?;
    if *work > MAX_WORK {
        return None;
    }
    let mut steps = path.iter().map(String::as_str).peekable();
    let mut item = Item::Construction(construction);
    macro_rules! require {
        ($key:expr) => {
            if steps.next() != Some($key) {
                return None;
            }
        };
    }
    macro_rules! ordinal {
        () => {
            canonical_ordinal(steps.next()?)?
        };
    }
    loop {
        // These Rust wrappers have no separate wire node.
        item = match item {
            Item::Target(T::Resolved(target)) => Item::Resolved(target),
            Item::Bound(B::Point(point)) => Item::Point(point),
            Item::Index(index, receiver) => {
                if steps.peek().is_none() {
                    return (receiver == template && index == expected)
                        .then_some(index as *const Node as usize);
                }
                Item::Scalar(index)
            }
            other => other,
        };
        let field = steps.next()?;
        item = match (item, field) {
            (Item::Construction(c), field) => match (c, field) {
                (C::Reference { target }, "target") => Item::Target(target),
                (C::Coalesce { left, .. }, "left") => Item::Construction(left),
                (C::Coalesce { right, .. }, "right") => Item::Construction(right),
                (C::If { condition, .. }, "condition") => Item::Scalar(condition),
                (C::If { then_branch, .. }, "thenBranch") => Item::Construction(then_branch),
                (C::If { else_branch, .. }, "elseBranch") => Item::Construction(else_branch),
                (C::Match { scrutinee, .. }, "scrutinee") => Item::Scalar(scrutinee),
                (C::Match { arms, .. }, "arms") => {
                    let arm = arms.get(ordinal!())?;
                    require!("expression");
                    Item::Construction(&arm.expression)
                }
                (C::Coordinate { x, .. }, "x") => Item::Scalar(x),
                (C::Coordinate { y, .. }, "y") => Item::Scalar(y),
                (C::OffsetPoint { from, .. } | C::PolarPoint { from, .. }, "from") => {
                    Item::Point(from)
                }
                (C::OffsetPoint { dx, .. }, "dx") => Item::Scalar(dx),
                (C::OffsetPoint { dy, .. }, "dy") => Item::Scalar(dy),
                (
                    C::PolarPoint { angle_deg, .. }
                    | C::PolarLine { angle_deg, .. }
                    | C::TransformCopy { angle_deg, .. },
                    "angleDeg",
                ) => Item::Scalar(angle_deg),
                (
                    C::PolarPoint { distance, .. }
                    | C::TangentOffset { distance, .. }
                    | C::OffsetPath { distance, .. },
                    "distance",
                ) => Item::Scalar(distance),
                (
                    C::Between { start, .. }
                    | C::Segment { start, .. }
                    | C::Bezier { start, .. }
                    | C::PolarLine { start, .. },
                    "start",
                ) => Item::Point(start),
                (
                    C::Between { end, .. } | C::Segment { end, .. } | C::Bezier { end, .. },
                    "end",
                ) => Item::Point(end),
                (C::Between { placement, .. } | C::OnLine { placement, .. }, "placement") => {
                    Item::Placement(placement)
                }
                (C::OnLine { line, .. } | C::TangentOffset { line, .. }, "line") => {
                    Item::Path(line)
                }
                (C::Intersection { line1, .. }, "line1") => Item::Path(line1),
                (C::Intersection { line2, .. }, "line2") => Item::Path(line2),
                (C::Intersection { index, .. }, "index") => Item::Scalar(index),
                (C::Intersection { extensions, .. }, "extensions") => Item::Scalar(extensions),
                (C::CommonTangent { first, .. }, "first") => Item::Path(first),
                (C::CommonTangent { second, .. }, "second") => Item::Path(second),
                (C::CommonTangent { tangent_kind, .. }, "tangentKind") => {
                    Item::Scalar(tangent_kind)
                }
                (C::CommonTangent { side, .. } | C::OffsetPath { side, .. }, "side") => {
                    Item::Scalar(side)
                }
                (C::TangentOffset { base, .. }, "base") => Item::Point(base),
                (C::TangentOffset { angle_deg, .. }, "angleDeg") => {
                    Item::Scalar(angle_deg.as_deref()?)
                }
                (C::TangentOffset { curve_side, .. }, "curveSide") => {
                    Item::Scalar(curve_side.as_deref()?)
                }
                (
                    C::BezierExtremePoint { source, .. }
                    | C::BezierBulgePoint { source, .. }
                    | C::ExtractInterval { source, .. }
                    | C::TransformCopy { source, .. },
                    "source",
                ) => Item::Path(source),
                (
                    C::BezierExtremePoint { segment_index, .. }
                    | C::BezierBulgePoint { segment_index, .. },
                    "segmentIndex",
                ) => Item::Scalar(segment_index),
                (
                    C::BezierExtremePoint { direction, .. } | C::Arc { direction, .. },
                    "direction",
                ) => Item::Scalar(direction),
                (C::PolarLine { length, .. }, "length") => Item::Scalar(length),
                (C::Arc { center, .. }, "center") => Item::Point(center),
                (C::Arc { radius, .. }, "radius") => Item::Scalar(radius),
                (
                    C::Arc {
                        start_angle_deg, ..
                    }
                    | C::Through {
                        start_angle_deg, ..
                    }
                    | C::Bezier {
                        start_angle_deg, ..
                    },
                    "startAngleDeg",
                ) => Item::Scalar(start_angle_deg),
                (
                    C::Arc { end_angle_deg, .. }
                    | C::Through { end_angle_deg, .. }
                    | C::Bezier { end_angle_deg, .. },
                    "endAngleDeg",
                ) => Item::Scalar(end_angle_deg),
                (C::Through { point1, .. }, "point1") => Item::Point(point1),
                (C::Through { point2, .. }, "point2") => Item::Point(point2),
                (C::Through { point3, .. }, "point3") => Item::Point(point3),
                (C::Bezier { start_length, .. }, "startLength") => Item::Scalar(start_length),
                (C::Bezier { end_length, .. }, "endLength") => Item::Scalar(end_length),
                (C::Bezier { intermediates, .. }, "intermediates") => {
                    let i = intermediates.get(ordinal!())?;
                    match steps.next()? {
                        "point" => Item::Point(&i.point),
                        "angleDeg" => Item::Scalar(&i.angle_deg),
                        "incomingLength" => Item::Scalar(&i.incoming_length),
                        "outgoingLength" => Item::Scalar(&i.outgoing_length),
                        _ => return None,
                    }
                }
                (C::Polyline { points, .. }, "points") => Item::Point(points.get(ordinal!())?),
                (
                    C::Polyline { collection, .. }
                    | C::OffsetPath { collection, .. }
                    | C::JoinedPath { collection, .. },
                    "collection",
                ) => {
                    require!("value");
                    Item::Collection(collection.as_deref()?)
                }
                (
                    C::Polyline { closed, .. }
                    | C::OffsetPath { closed, .. }
                    | C::JoinedPath { closed, .. },
                    "closed",
                ) => Item::Scalar(closed),
                (C::OffsetPath { sources, .. }, "sources") => Item::Path(sources.get(ordinal!())?),
                (
                    C::OffsetPath {
                        suppress_trim_warnings,
                        ..
                    },
                    "suppressTrimWarnings",
                ) => Item::Scalar(suppress_trim_warnings),
                (C::ExtractInterval { left, .. }, "left") => Item::Bound(left),
                (C::ExtractInterval { right, .. }, "right") => Item::Bound(right),
                (C::JoinedPath { paths, .. }, "paths") => Item::Path(paths.get(ordinal!())?),
                (C::TransformCopy { start_point, .. }, "startPoint") => Item::Point(start_point),
                (C::TransformCopy { end_point, .. }, "endPoint") => {
                    Item::Point(end_point.as_deref()?)
                }
                (C::TransformCopy { scale, .. }, "scale") => Item::Scalar(scale),
                (C::TransformCopy { mirror_x, .. }, "mirrorX") => Item::Scalar(mirror_x),
                (C::MirrorCopy { axis1, .. }, "axis1") => Item::Point(axis1),
                (C::MirrorCopy { axis2, .. }, "axis2") => Item::Point(axis2),
                (C::MirrorCopy { base_lines, .. }, "baseLines") => {
                    Item::Path(base_lines.get(ordinal!())?)
                }
                _ => return None,
            },
            (Item::Point(P::Coordinate { x, .. }), "x") => Item::Scalar(x),
            (Item::Point(P::Coordinate { y, .. }), "y") => Item::Scalar(y),
            (Item::Point(P::Target(target)), "target") | (Item::Path(target), "target") => {
                Item::Target(target)
            }
            (Item::Target(T::CollectionIndex { target, .. }), "target") => Item::Input(target),
            (Item::Resolved(target), "index") => Item::Index(
                target.for_group_index.as_deref()?,
                target.for_group_template_element_id.as_deref()?,
            ),
            (Item::Placement(V::Distance(n) | V::Ratio(n)), "value") => Item::Scalar(n),
            (Item::Scalar(node), field) => match (node, field) {
                (
                    Node::GeometryProperty {
                        for_group_index,
                        for_group_template_element_id,
                        ..
                    },
                    "forGroupOccurrenceIndex",
                ) => Item::Index(
                    for_group_index.as_deref()?,
                    for_group_template_element_id.as_deref()?,
                ),
                (
                    Node::GeometryProperty {
                        geometry_collection_property_argument,
                        ..
                    },
                    "geometryCollectionPropertyArgument",
                ) => Item::Arg(geometry_collection_property_argument.as_deref()?),
                (Node::CollectionIndex { index, .. }, "index") => Item::Scalar(index),
                (
                    Node::CollectionIndex {
                        collection_selection,
                        ..
                    },
                    "collectionSelection",
                ) => {
                    require!("index");
                    Item::Scalar(&collection_selection.as_ref()?.0)
                }
                (Node::Unary { operand, .. }, "operand") => Item::Scalar(operand),
                (Node::Group { expression, .. }, "expression") => Item::Scalar(expression),
                (Node::Binary { left, .. }, "left") => Item::Scalar(left),
                (Node::Binary { right, .. }, "right") => Item::Scalar(right),
                (Node::ValueIf { condition, .. }, "condition") => Item::Scalar(condition),
                (Node::ValueIf { then_branch, .. }, "thenBranch") => Item::Scalar(then_branch),
                (Node::ValueIf { else_branch, .. }, "elseBranch") => Item::Scalar(else_branch),
                (Node::ValueMatch { scrutinee, .. }, "scrutinee") => Item::Scalar(scrutinee),
                (Node::ValueMatch { arms, .. }, "arms") => {
                    let arm = arms.get(ordinal!())?;
                    require!("expression");
                    Item::Scalar(&arm.expression)
                }
                (Node::Call { args, .. }, "args") => Item::Arg(args.get(ordinal!())?),
                _ => return None,
            },
            (Item::Arg(TypedBuiltinArgument::Scalar { expression }), "expression") => {
                Item::Scalar(expression)
            }
            (
                Item::Arg(
                    TypedBuiltinArgument::GeometryReference { target, .. }
                    | TypedBuiltinArgument::GeometryEndpoint { target, .. },
                ),
                "target",
            ) => Item::Resolved(target.as_ref()?),
            (
                Item::Arg(TypedBuiltinArgument::GeometryCollectionArgument { index, .. }),
                "index",
            ) => Item::Scalar(index),
            (
                Item::Input(GeometryInputTarget::ForGroupOccurrence {
                    template_element_id,
                    index,
                    ..
                }),
                "index",
            ) => Item::Index(index.as_deref()?, template_element_id),
            (Item::Input(GeometryInputTarget::CollectionIndex { index, .. }), "index") => {
                Item::Scalar(index)
            }
            (Item::Input(GeometryInputTarget::CollectionIndex { members, .. }), "members") => {
                Item::Input(members.get(ordinal!())?)
            }
            (Item::Input(GeometryInputTarget::CollectionIndex { value, .. }), "value") => {
                Item::Collection(value.as_ref()?)
            }
            (Item::Input(GeometryInputTarget::CollectionValue { value, .. }), "value") => {
                Item::Collection(value)
            }
            (Item::Input(GeometryInputTarget::GeometryValueMap { source, .. }), "source") => {
                Item::Input(source)
            }
            (Item::Input(GeometryInputTarget::GeometryValueMap { program, .. }), "program") => {
                Item::Construction(program)
            }
            (Item::Collection(L::Leaf { targets }), "targets") => {
                Item::Input(targets.get(ordinal!())?)
            }
            (
                Item::Collection(L::GeometryValueMap {
                    source: S::Node(n), ..
                }),
                "source",
            ) => {
                require!("node");
                Item::Collection(n)
            }
            (Item::Collection(L::GeometryValueMap { program, .. }), "program") => {
                Item::Construction(program)
            }
            (Item::Collection(L::If { condition, .. }), "condition") => Item::Scalar(condition),
            (Item::Collection(L::If { then_branch, .. }), "thenBranch") => {
                Item::Collection(then_branch)
            }
            (Item::Collection(L::If { else_branch, .. }), "elseBranch") => {
                Item::Collection(else_branch)
            }
            (Item::Collection(L::Match { scrutinee, .. }), "scrutinee") => Item::Scalar(scrutinee),
            (Item::Collection(L::Match { arms, .. }), "arms") => {
                let (_, arm) = arms.get(ordinal!())?;
                require!("value");
                Item::Collection(arm)
            }
            (Item::Collection(L::Coalesce { left_branch, .. }), "leftBranch") => {
                Item::Collection(left_branch)
            }
            (Item::Collection(L::Coalesce { right_branch, .. }), "rightBranch") => {
                Item::Collection(right_branch)
            }
            _ => return None,
        };
    }
}

/// The closed request composes two existing observers. The intersection
/// is proved from the already-validated execution identities; neither decoder
/// is given authority to admit an unrelated selector or to change evaluation.
pub(super) fn parse_local_range_generated_pair(
    packet: &Value,
    elements: &[Value],
    versions: &ValidatedBindingVersions,
    inputs: &HashMap<String, HashMap<String, Vec<GeometryInputTarget>>>,
) -> Option<(GeneratedOccurrenceInputInspection, LocalLoopInspection)> {
    let fields = packet.as_object()?;
    if fields.len() != 2 || packet["mode"] != "localRangeGeneratedInput" {
        return None;
    }
    bounded_json_bytes(packet, MAX_BYTES - 256)?;
    if elements.len() > MAX_WORK || versions.versions.len() > MAX_WORK {
        return None;
    }
    let pair = packet["selector"].as_object()?;
    if pair.len() != 2 {
        return None;
    }
    let local = pair.get("localRange")?;
    let generated = pair.get("generatedInput")?;
    let selected = local.get("selected")?;
    if local.as_object()?.len() != 6
        || local["requiresExecutionOrdering"] != true
        || selected["kind"] != "const-name"
        || selected["valueType"] != "number"
        || !selected["targetPath"].as_array()?.is_empty()
        || selected["rootSpan"] != selected["targetSpan"]
    {
        return None;
    }
    let [address] = generated["addresses"].as_array()?.as_slice() else {
        return None;
    };
    let consumer = local["ownerElementId"].as_str()?;
    let consumer_version = selected["statementId"].as_str()?;
    let binder = local["iterationBindingId"].as_str()?;
    let template = address["targetTemplateId"].as_str()?;
    let lexical = selected.get("lexical");
    let parameter_key = if lexical.is_some() {
        "[\"property\"]"
    } else {
        "[\"geometryArg\",\"0\"]"
    };
    if address["parameterKey"] != parameter_key
        || address["targetMemberIndex"] != 0
        || address["consumerTemplateId"] != consumer_version
        || address["scalarVersion"]["bindingId"] != selected["bindingId"]
        || address["scalarVersion"]["sourceOrder"] != selected["sourceOrder"]
    {
        return None;
    }
    let [frame] = address["scalarVersion"]["loopOwners"]
        .as_array()?
        .as_slice()
    else {
        return None;
    };
    if frame["templateForGroupId"] != consumer
        || frame["ownerStatementId"] != local["ownerStatementId"]
        || frame["scopeId"] != local["scopeId"]
        || frame["iterationBindingId"] != binder
        || frame.get("generic").is_some()
    {
        return None;
    }
    let version = versions
        .versions
        .iter()
        .find(|v| v.version_id == consumer_version)?;
    if version.statement_id != consumer_version
        || version.binding_id != selected["bindingId"].as_str()?
        || version.source_order as u64 != selected["sourceOrder"].as_u64()?
        || version.declared_type != ScalarType::Number
    {
        return None;
    }
    let element = |id: &str| elements.iter().find(|e| e["id"].as_str() == Some(id));
    let producer = parent_group_id(element(template)?)?;
    if producer == consumer {
        return None;
    }
    if let Some(lexical) = lexical {
        // Lexical namespace identity is independent of the single actual
        // iteration frame. Source owns the authored namespace ancestry.
        let lex = lexical.as_object()?;
        let ns = lex.get("ownerId")?.as_str()?;
        if lex.len() != 3
            || lex["kind"] != "namespace"
            || lex["scopeId"] != format!("namespace:{ns}")
            || version.control["scopeId"] != lex["scopeId"]
            || version.control["kind"] != "forGroup"
            || version.control["ownerChain"].as_array()?.len() != 1
            || version.control["ownerChain"][0]["kind"] != "forGroup"
            || version.control["ownerChain"][0]["ownerStatementId"] != local["ownerStatementId"]
            || version.control["ownerChain"][0]["scopeId"] != local["scopeId"]
            || element_type(element(template)?) != Some("line")
        {
            return None;
        }
        let ValidatedBindingVersionKind::Declare {
            initializer:
                Some(Node::GeometryProperty {
                    element_id,
                    collection_value_id: None,
                    geometry_value_occurrence: None,
                    geometry_value_binder_id: None,
                    geometry_carry: false,
                    geometry_value_point_key: None,
                    for_group_template_element_id: Some(actual_template),
                    for_group_index: Some(index),
                    geometry_collection_property_argument: None,
                    property,
                    stage_path: None,
                    r#type: ScalarType::Number,
                    ..
                }),
        } = &version.kind
        else {
            return None;
        };
        if !element_id.is_empty() || actual_template != template || property != "length" {
            return None;
        }
        let Node::Reference {
            binding_id: Some(id),
            r#type: Some(ScalarType::Number),
            ..
        } = index.as_ref()
        else {
            return None;
        };
        if id != binder {
            return None;
        }
    } else {
        let ValidatedBindingVersionKind::Declare {
            initializer:
                Some(Node::Call {
                    name,
                    target: TypedScalarCallTarget::Builtin(BuiltinFunctionName::Distance),
                    args,
                    r#type: Some(ScalarType::Number),
                    ..
                }),
        } = &version.kind
        else {
            return None;
        };
        let [TypedBuiltinArgument::GeometryReference {
            expected_geometry_type: GeometryInterfaceType::Point,
            target: Some(g),
        }, TypedBuiltinArgument::GeometryReference {
            expected_geometry_type: GeometryInterfaceType::Point,
            target: Some(a),
        }] = args.as_slice()
        else {
            return None;
        };
        if name != "distance"
            || g.for_group_template_element_id.as_deref() != Some(template)
            || g.geometry_type != GeometryInterfaceType::Point
            || g.point_key.is_some()
            || g.stage_path.is_some()
            || a.geometry_type != GeometryInterfaceType::Point
            || a.point_key.is_some()
            || a.for_group_template_element_id.is_some()
            || a.geometry_value_occurrence.is_some()
            || a.geometry_value_binder_id.is_some()
            || a.loop_member.is_some()
            || a.stage_path
                .as_ref()
                .is_some_and(|p| p.as_slice() != ["final"])
        {
            return None;
        }
        let Some(Node::Reference {
            binding_id: Some(id),
            r#type: Some(ScalarType::Number),
            ..
        }) = g.for_group_index.as_deref()
        else {
            return None;
        };
        if id != binder {
            return None;
        }
        if parent_group_id(element(&a.statement_id)?).is_some() {
            return None;
        }
    }
    for owner_id in [consumer, producer.as_str()] {
        let owner = versions.for_group_owners_by_element_id.get(owner_id);
        let header = element(owner_id)?;
        // A geometry-only producer in an ordered document has no scalar
        // execution owner. Do not invent one; the committed generated roster
        // below proves the actual direct root expansion.
        if (owner_id == consumer && owner.is_none())
            || owner.is_some_and(|o| o.owner_statement_id != owner_id || o.module_execution_owner)
            || element_type(header) != Some("forGroup")
            || parent_group_id(header).is_some()
            || header.get("iterationSource").is_some_and(|v| !v.is_null())
            || header
                .get("carries")
                .and_then(Value::as_array)
                .is_some_and(|v| !v.is_empty())
            || versions
                .immutable_for_groups
                .get(owner_id)
                .is_some_and(|p| {
                    !p.carries.is_empty()
                        || !p.geometry_carries.is_empty()
                        || !p.collection_carries.is_empty()
                        || !p.geometry_collection_carries.is_empty()
                })
        {
            return None;
        }
    }
    let terminal =
        LocalLoopInspection::parse(&json!({"mode":"localRange","selector":local}), true)?;
    let input = GeneratedOccurrenceInputInspection::parse(
        &json!({"mode":"generatedOccurrenceInputs","selector":generated}),
        inputs,
        elements,
        Some(versions),
        None,
        None,
        None,
    )?;
    Some((input, terminal))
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
        let mut geometry_retirement_addresses = HashMap::<String, Vec<usize>>::new();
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
                    geometry_retirement_addresses
                        .entry(raw.frame_owners.first()?.clone())
                        .or_default()
                        .push(ordinal);
                }
                let path: Vec<String> = serde_json::from_str(&address.parameter_key).ok()?;
                let (_, index) = geometry_index_parent(entry, &path, &address.target_template_id)?;
                geometry_work = geometry_work.checked_add(path.len() + 1)?;
                if geometry_work > MAX_WORK
                    || serde_json::to_string(&path).ok()? != address.parameter_key
                {
                    return None;
                }
                let decoded = super::scalars::validate_typed_expression_payload(index).ok()?;
                // Charge the exact selected typed tree's size for each actual
                // structural pointer-validation attempt, including replays.
                let mut pending = vec![index];
                let mut index_work = 0usize;
                while let Some(node) = pending.pop() {
                    index_work = index_work.checked_add(1)?;
                    if index_work > MAX_WORK {
                        return None;
                    }
                    if let Some(object) = node.as_object() {
                        pending.extend(object.values());
                    } else if let Some(items) = node.as_array() {
                        pending.extend(items);
                    }
                }
                geometry_work = geometry_work.checked_add(index_work)?;
                if geometry_work > MAX_WORK {
                    return None;
                }
                if geometry_value_indices
                    .insert(occurrence, (ordinal, Rc::new(decoded), index_work))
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
            geometry_retirement_addresses,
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
    pub(crate) fn retire_loop_attempt(&self, owner: &str, computed: &HashMap<String, Value>) {
        {
            let mut geometry = self.geometry_capture.borrow_mut();
            if !geometry.overflow {
                for &ordinal in self
                    .geometry_retirement_addresses
                    .get(owner)
                    .into_iter()
                    .flatten()
                {
                    geometry.retire_address(ordinal, computed);
                    if geometry.overflow {
                        break;
                    }
                }
            }
        }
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
    // Called only at the canonical scheduler's retained successful
    // drawable skip, after actual frame admission and computed ID read.
    pub(crate) fn confirm_retained_geometry_consumer(
        &self,
        id: &str,
        path: &[ForGroupGeneratedOccurrenceStep],
    ) {
        if self.geometry_frame_addresses.is_empty() {
            return;
        }
        let mut capture = self.geometry_capture.borrow_mut();
        if capture.overflow {
            return;
        }
        capture.work = capture
            .work
            .saturating_add(capture.by_consumer.get(id).map_or(0, HashSet::len) + 1);
        if capture.work > MAX_WORK {
            capture.overflow = true;
            return;
        }
        let keys = capture.by_consumer.get(id).cloned().unwrap_or_default();
        for key in keys {
            capture.work = capture.work.saturating_add(path.len() + 1);
            if capture.work > MAX_WORK {
                capture.overflow = true;
                break;
            }
            if capture.pending_retained.contains(&key)
                && capture
                    .retained_by
                    .get(&key)
                    .is_some_and(|ids| ids.contains(id))
                && capture.frame_paths.get(&key).is_some_and(|owner_path| {
                    owner_path.len() <= path.len()
                        && Self::same_occurrence_path(owner_path, &path[..owner_path.len()])
                })
            {
                capture.pending_retained.remove(&key);
            }
        }
    }
    pub(crate) fn geometry_consumer_scope(&self, id: &str) -> Option<GeometryConsumerScope> {
        if self.geometry_frame_addresses.is_empty() {
            return None;
        }
        let mut capture = self.geometry_capture.borrow_mut();
        if capture.overflow {
            return None;
        }
        let previous = capture.current_consumer.replace(id.to_owned());
        Some(GeometryConsumerScope {
            capture: Rc::clone(&self.geometry_capture),
            previous,
        })
    }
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
                .frame_paths
                .contains_key(&(address_index, consumer.clone()))
            {
                let receipt = json!({"runtimeConsumerId":consumer,"path":path});
                let Some(bytes) =
                    bounded_json_bytes(&receipt, MAX_BYTES.saturating_sub(capture.roster_bytes))
                else {
                    capture.overflow = true;
                    break;
                };
                capture.roster_bytes = capture.roster_bytes.saturating_add(bytes);
                capture
                    .frame_paths
                    .insert((address_index, consumer.clone()), path.clone());
                capture
                    .roster
                    .entry(address_index)
                    .or_default()
                    .push(consumer);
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
        let next =
            self.geometry_value_indices
                .get(occurrence)
                .and_then(|(ordinal, index, index_work)| {
                    capture.work = capture.work.saturating_add(*index_work);
                    if capture.work > MAX_WORK {
                        capture.overflow = true;
                        return None;
                    }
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
                        if !capture
                            .frame_paths
                            .contains_key(&(*ordinal, consumer.clone()))
                        {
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
                        &self.selector.addresses[*ordinal].parameter_key,
                        &mut capture.work,
                    )?;
                    Some(GeometryAttempt {
                        ordinal: *ordinal,
                        consumer,
                        selected_node,
                        retained_by: capture.current_consumer.clone(),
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

    pub(super) fn complete_root_producer(&self, state: &EvaluationState) -> bool {
        let [address] = self.selector.addresses.as_slice() else {
            return false;
        };
        let Some(count) = state
            .for_group_expected_occurrence_count_by_template_id
            .get(&address.target_template_id)
            .copied()
        else {
            return false;
        };
        if count == 0 || count > MAX_WORK || state.for_group_generated_rows.len() > MAX_WORK {
            return false;
        }
        let mut ordinals = HashSet::new();
        for row in state
            .for_group_generated_rows
            .iter()
            .filter(|r| r.template_element_id == address.target_template_id)
        {
            if row.occurrence_path.len() != 1
                || row.iteration_index >= count
                || !ordinals.insert(row.iteration_index)
                || !state
                    .computed_geometry
                    .contains_key(&row.generated_element_id)
            {
                return false;
            }
        }
        ordinals.len() == count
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
                if address.geometry_value.is_some() {
                    output_work = output_work.saturating_add(
                        geometry_capture
                            .retained_by
                            .get(&(ordinal, consumer.to_owned()))
                            .map_or(0, HashSet::len),
                    );
                    if output_work > MAX_WORK {
                        return false;
                    }
                }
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
                            let key = (ordinal, consumer.to_owned());
                            geometry_capture.frame_paths.contains_key(&key)
                                && !geometry_capture.pending_retained.contains(&key)
                                && geometry_capture.retained_by.get(&key).map_or(true, |ids| {
                                    ids.iter()
                                        .any(|id| state.computed_geometry.contains_key(id))
                                })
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
                    for consumer in frames {
                        let Some(path) = geometry_capture
                            .frame_paths
                            .get(&(ordinal, consumer.clone()))
                        else {
                            return unavailable();
                        };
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

#[cfg(test)]
mod geometry_capture_tests {
    use super::*;
    #[test]
    fn retired_frame_does_not_publish_old_immutable_read_and_keeps_budget() {
        let mut capture = GeometryCapture {
            work: 12,
            roster_bytes: 94,
            ..Default::default()
        };
        let path = vec![ForGroupGeneratedOccurrenceStep {
            template_for_group_id: "owner".into(),
            iteration_index: 0,
        }];
        for (address, consumer) in [(0, "old"), (1, "other")] {
            capture
                .frame_paths
                .insert((address, consumer.to_owned()), path.clone());
            capture.roster.insert(address, vec![consumer.to_owned()]);
            capture
                .selected
                .insert((address, consumer.to_owned()), Some("old-selected".into()));
        }
        capture.retire_address(0, &HashMap::new());
        assert!(!capture.roster.contains_key(&0));
        assert!(!capture.frame_paths.contains_key(&(0, "old".into())));
        assert!(!capture.selected.contains_key(&(0, "old".into())));
        assert!(capture.selected.contains_key(&(1, "other".into())));
        assert_eq!(capture.roster_bytes, 94);
        assert!(capture.work >= 12);
        capture
            .retained_by
            .insert((1, "other".into()), HashSet::from(["actual".into()]));
        capture.retire_address(
            1,
            &HashMap::from([("actual".into(), json!({"kind":"point"}))]),
        );
        assert!(capture.selected.contains_key(&(1, "other".into())));
        assert!(capture.pending_retained.contains(&(1, "other".into())));
        capture.retire_address(1, &HashMap::new());
        assert!(!capture.selected.contains_key(&(1, "other".into())));
        assert_eq!(capture.roster_bytes, 94);
        assert!(capture.work >= 12);
    }
}
