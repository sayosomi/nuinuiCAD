//! Rust counterpart to TypeScript's pure reference evaluator
//! (`src/scalars/expressionEvaluator.ts`). Consumes only validated
//! `TypedScalarExpression` enum and a caller-injected
//! [`ScalarEvaluationEnvironment`] - it never touches `serde_json::Value`,
//! never parses, tokenizes, resolves names, or typechecks. References
//! resolve solely by the stable `bindingId` already attached to each
//! reference node; scope, shadowing, declaration order, and binding
//! eligibility are established before evaluation and are never reinterpreted
//! here. Document declaration order, control flow, property
//! wiring, and production wiring are owned by the surrounding runtime layers.
//!
//! **Traversal is iterative, not recursive**, for the same reason
//! `expression_payload.rs`'s decoder is: the parser places no depth
//! limit on a flat `binary` chain (same-precedence-tier operators, including
//! `&&`/`||`, parse via a loop into a left-nested tree; only unary/group
//! nesting is depth-capped at 128), so a chain within the
//! `MAX_TYPED_EXPRESSION_NODE_COUNT` (20,000) node budget is a legitimate
//! payload a naive recursive `fn eval(node) { ... eval(node.left) ... }`
//! would stack-overflow on. Unlike decoding - a uniform post-order walk that
//! always visits every child - evaluation must short-circuit `&&`/`||` based
//! on a *runtime* value only known after the left operand is evaluated, so
//! the explicit work stack below has a continuation variant
//! (`ContinueLogical`) that decode's `WorkItem` doesn't need.
//!
//! Per-operator combination logic (once child values are already resolved)
//! lives in `expression_evaluator_ops.rs`, mirroring how
//! `expression_shape_payload.rs` is split out of `expression_payload.rs` on
//! the decode side.

use super::expression_evaluator_ops::{
    continue_builtin_call, continue_coalesce, continue_logical, continue_value_if,
    continue_value_match, evaluate_geometry_builtin_call, evaluate_reference, finish_coalesce,
    finish_eager_binary, finish_logical_right, finish_unary, finish_value_if, finish_value_match,
    static_type_null_error,
};
use super::geometry_builtin_runtime::{GeometryBuiltinRuntimeError, GeometryBuiltinRuntimeTarget};
use super::scalar_payload::scalar_value_matches_type;
use super::types::{
    BuiltinFunctionName, ScalarBinaryOperator, ScalarEvaluation,
    ScalarExpressionResolvedGeometryTarget, ScalarExpressionResolvedOptionalMemberTarget,
    ScalarType, ScalarUnaryOperator, ScalarValue, TypedBuiltinArgument, TypedScalarCallTarget,
    TypedScalarExpression,
};
use crate::evaluation::types::GeometryValueOccurrence;

/// Resolves a runtime value for an already-resolved binding ID. Mirrors TS's
/// `ScalarEvaluationEnvironment.lookupBinding` - called at most once per
/// reference node actually reached during evaluation, never for a
/// bindingId inside a short-circuited &&/|| branch. Geometry-property reads
/// use the same environment so callers can provide already-resolved,
/// already-computed geometry without re-parsing or re-resolving source.
pub(crate) trait ScalarEvaluationEnvironment {
    fn lookup_loop_member(
        &self,
        _target: &crate::evaluation::loop_member_runtime::LoopMemberRuntimeTarget,
        _projection: &crate::evaluation::loop_member_runtime::LoopMemberProjection,
        _ordinal: Option<usize>,
        r#type: &ScalarType,
    ) -> ScalarEvaluation {
        crate::evaluation::loop_member_runtime::unavailable(r#type)
    }
    fn lookup_binding(&self, binding_id: &str) -> ScalarEvaluation;
    fn defer_geometry_materialization(
        &self,
        _demand: super::geometry_builtin_runtime::GeometryMaterializationDemand,
    ) {
    }
    /// A document resolver can defer a reached, uncached binding to its own
    /// heap stack. Ordinary expression callers never suspend.
    fn has_deferred_binding(&self) -> bool {
        false
    }
    fn lookup_geometry_property(
        &self,
        _element_id: &str,
        _property: &str,
        _target_source_order: f64,
        property_type: &ScalarType,
    ) -> ScalarEvaluation {
        ScalarEvaluation::Error {
            r#type: property_type.clone(),
            issue_code: "evaluation-geometry-property-unavailable".to_owned(),
            binding_id: None,
            context: None,
        }
    }

    fn lookup_geometry_property_at_stage(
        &self,
        element_id: &str,
        _stage_path: Option<&[String]>,
        property: &str,
        target_source_order: f64,
        property_type: &ScalarType,
    ) -> ScalarEvaluation {
        self.lookup_geometry_property(element_id, property, target_source_order, property_type)
    }

    fn lookup_geometry_value_property(
        &self,
        _occurrence: &GeometryValueOccurrence,
        _point_key: Option<&str>,
        _property: &str,
        _target_source_order: f64,
        property_type: &ScalarType,
    ) -> ScalarEvaluation {
        ScalarEvaluation::Error {
            r#type: property_type.clone(),
            issue_code: "evaluation-geometry-property-unavailable".to_owned(),
            binding_id: None,
            context: None,
        }
    }

    fn lookup_geometry_value_binder_property(
        &self,
        _binder_id: &str,
        _point_key: Option<&str>,
        _property: &str,
        _target_source_order: f64,
        property_type: &ScalarType,
    ) -> ScalarEvaluation {
        ScalarEvaluation::Error {
            r#type: property_type.clone(),
            issue_code: "evaluation-geometry-property-unavailable".to_owned(),
            binding_id: None,
            context: None,
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn lookup_for_group_geometry_property(
        &self,
        _template_element_id: &str,
        _index: Option<&TypedScalarExpression>,
        _point_key: Option<&str>,
        _stage_path: Option<&[String]>,
        _property: &str,
        _target_source_order: f64,
        property_type: &ScalarType,
    ) -> ScalarEvaluation {
        ScalarEvaluation::Error {
            r#type: property_type.clone(),
            issue_code: "evaluation-geometry-property-unavailable".to_owned(),
            binding_id: None,
            context: None,
        }
    }

    /// Selected ordered lookups may report the borrowed index they already
    /// evaluated. Other environments retain their ordinary property reader.
    #[allow(clippy::too_many_arguments)]
    fn lookup_for_group_geometry_property_observed<'node>(
        &self,
        template_element_id: &str,
        index: &'node TypedScalarExpression,
        point_key: Option<&str>,
        stage_path: Option<&[String]>,
        property: &str,
        target_source_order: f64,
        property_type: &ScalarType,
        _observer: &mut ExpressionObserver<'node, '_>,
    ) -> ScalarEvaluation {
        self.lookup_for_group_geometry_property(
            template_element_id,
            Some(index),
            point_key,
            stage_path,
            property,
            target_source_order,
            property_type,
        )
    }

    fn lookup_geometry_builtin_target(
        &self,
        _target: &ScalarExpressionResolvedGeometryTarget,
    ) -> Result<GeometryBuiltinRuntimeTarget, GeometryBuiltinRuntimeError> {
        Err(GeometryBuiltinRuntimeError::Unavailable)
    }

    /// Retain the compiler's borrowed scalar even when a geometry signature
    /// normalizes the surrounding target by cloning it.
    fn lookup_geometry_builtin_target_observed<'node>(
        &self,
        target: &ScalarExpressionResolvedGeometryTarget,
        _index: &'node TypedScalarExpression,
        _observer: &mut ExpressionObserver<'node, '_>,
    ) -> Result<GeometryBuiltinRuntimeTarget, GeometryBuiltinRuntimeError> {
        self.lookup_geometry_builtin_target(target)
    }

    fn lookup_geometry_collection_endpoint_target(
        &self,
        _endpoint: &TypedBuiltinArgument,
        _index: f64,
    ) -> Result<GeometryBuiltinRuntimeTarget, GeometryBuiltinRuntimeError> {
        Err(GeometryBuiltinRuntimeError::CollectionIndexUnavailable)
    }

    fn lookup_collection_index(
        &self,
        _collection_value_id: &str,
        _index: f64,
        element_type: &ScalarType,
        _collection_length: Option<f64>,
        _target_source_order: f64,
    ) -> ScalarEvaluation {
        ScalarEvaluation::Error {
            r#type: element_type.clone(),
            issue_code: "evaluation-collection-index-unavailable".to_owned(),
            binding_id: None,
            context: None,
        }
    }

    fn lookup_geometry_endpoint_collection_index(
        &self,
        collection_value_id: &str,
        index: f64,
        element_type: &ScalarType,
        collection_length: Option<f64>,
        target_source_order: f64,
    ) -> ScalarEvaluation {
        self.lookup_collection_index(
            collection_value_id,
            index,
            element_type,
            collection_length,
            target_source_order,
        )
    }

    fn lookup_collection_length(&self, _collection_value_id: &str) -> Option<f64> {
        None
    }

    fn lookup_collection_length_evaluation(
        &self,
        collection_value_id: &str,
    ) -> Result<Option<f64>, ScalarEvaluation> {
        Ok(self.lookup_collection_length(collection_value_id))
    }

    fn lookup_optional_member_in_frame(
        &self,
        target: &ScalarExpressionResolvedOptionalMemberTarget,
        r#type: &ScalarType,
        _captures: &[(String, ScalarEvaluation)],
    ) -> ScalarEvaluation {
        self.lookup_optional_member(target, r#type)
    }
    fn lookup_optional_member(
        &self,
        _target: &ScalarExpressionResolvedOptionalMemberTarget,
        r#type: &ScalarType,
    ) -> ScalarEvaluation {
        ScalarEvaluation::Error {
            r#type: r#type.clone(),
            issue_code: "evaluation-optional-member-unavailable".to_owned(),
            binding_id: None,
            context: None,
        }
    }
}

struct LocalBindingEnvironment<'a, E: ScalarEvaluationEnvironment + ?Sized> {
    base: &'a E,
    binding_id: &'a str,
    binding: ScalarEvaluation,
}

impl<E: ScalarEvaluationEnvironment + ?Sized> LocalBindingEnvironment<'_, E> {
    fn select_local_ordinal<'node>(
        &self,
        index: &'node TypedScalarExpression,
        observer: Option<&mut ExpressionObserver<'node, '_>>,
    ) -> Result<TypedScalarExpression, ScalarEvaluation> {
        match evaluate_typed_expression_internal(index, self, observer) {
            ScalarEvaluation::Ok {
                value: ScalarValue::Number(value),
                ..
            } if value.is_finite() && value.fract() == 0.0 && value >= 0.0 => {
                let (start, end) = super::condition_evaluation_trace::node_span(index);
                Ok(TypedScalarExpression::NumberLiteral {
                    span: super::types::ScalarSpan { start, end },
                    value,
                    r#type: ScalarType::Number,
                })
            }
            error @ ScalarEvaluation::Error { .. } => Err(error),
            _ => Err(ScalarEvaluation::Error {
                r#type: ScalarType::Number,
                issue_code: "evaluation-collection-index-invalid".to_owned(),
                binding_id: None,
                context: None,
            }),
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn lookup_selected_generated_property<'node>(
        &self,
        template_element_id: &str,
        index: &'node TypedScalarExpression,
        point_key: Option<&str>,
        stage_path: Option<&[String]>,
        property: &str,
        target_source_order: f64,
        property_type: &ScalarType,
        observer: Option<&mut ExpressionObserver<'node, '_>>,
    ) -> ScalarEvaluation {
        match self.select_local_ordinal(index, observer) {
            Ok(selected) => self.base.lookup_for_group_geometry_property(
                template_element_id,
                Some(&selected),
                point_key,
                stage_path,
                property,
                target_source_order,
                property_type,
            ),
            Err(ScalarEvaluation::Error {
                issue_code,
                binding_id,
                context,
                ..
            }) => ScalarEvaluation::Error {
                r#type: property_type.clone(),
                issue_code,
                binding_id,
                context,
            },
            Err(_) => unreachable!("local ordinal failure must carry an error"),
        }
    }

    fn lookup_selected_generated_target<'node>(
        &self,
        target: &ScalarExpressionResolvedGeometryTarget,
        index: &'node TypedScalarExpression,
        observer: Option<&mut ExpressionObserver<'node, '_>>,
    ) -> Result<GeometryBuiltinRuntimeTarget, GeometryBuiltinRuntimeError> {
        match self.select_local_ordinal(index, observer) {
            Ok(selected) => {
                let mut target = target.clone();
                target.for_group_index = Some(std::sync::Arc::new(selected));
                self.base.lookup_geometry_builtin_target(&target)
            }
            Err(ScalarEvaluation::Error { issue_code, .. }) => {
                Err(GeometryBuiltinRuntimeError::EvaluationIssue(issue_code))
            }
            Err(_) => Err(GeometryBuiltinRuntimeError::CollectionIndexInvalid),
        }
    }
}

impl<E: ScalarEvaluationEnvironment + ?Sized> ScalarEvaluationEnvironment
    for LocalBindingEnvironment<'_, E>
{
    fn has_deferred_binding(&self) -> bool {
        self.base.has_deferred_binding()
    }
    fn defer_geometry_materialization(
        &self,
        demand: super::geometry_builtin_runtime::GeometryMaterializationDemand,
    ) {
        self.base.defer_geometry_materialization(demand);
    }
    fn lookup_loop_member(
        &self,
        target: &crate::evaluation::loop_member_runtime::LoopMemberRuntimeTarget,
        projection: &crate::evaluation::loop_member_runtime::LoopMemberProjection,
        ordinal: Option<usize>,
        r#type: &ScalarType,
    ) -> ScalarEvaluation {
        self.base
            .lookup_loop_member(target, projection, ordinal, r#type)
    }
    fn lookup_binding(&self, binding_id: &str) -> ScalarEvaluation {
        if binding_id == self.binding_id {
            self.binding.clone()
        } else {
            self.base.lookup_binding(binding_id)
        }
    }
    fn lookup_geometry_property(
        &self,
        element_id: &str,
        property: &str,
        target_source_order: f64,
        property_type: &ScalarType,
    ) -> ScalarEvaluation {
        self.base
            .lookup_geometry_property(element_id, property, target_source_order, property_type)
    }
    fn lookup_geometry_value_property(
        &self,
        occurrence: &GeometryValueOccurrence,
        point_key: Option<&str>,
        property: &str,
        target_source_order: f64,
        property_type: &ScalarType,
    ) -> ScalarEvaluation {
        self.base.lookup_geometry_value_property(
            occurrence,
            point_key,
            property,
            target_source_order,
            property_type,
        )
    }
    fn lookup_geometry_value_binder_property(
        &self,
        binder_id: &str,
        point_key: Option<&str>,
        property: &str,
        target_source_order: f64,
        property_type: &ScalarType,
    ) -> ScalarEvaluation {
        self.base.lookup_geometry_value_binder_property(
            binder_id,
            point_key,
            property,
            target_source_order,
            property_type,
        )
    }
    fn lookup_for_group_geometry_property(
        &self,
        template_element_id: &str,
        index: Option<&TypedScalarExpression>,
        point_key: Option<&str>,
        stage_path: Option<&[String]>,
        property: &str,
        target_source_order: f64,
        property_type: &ScalarType,
    ) -> ScalarEvaluation {
        match index {
            Some(index) if !matches!(index, TypedScalarExpression::NumberLiteral { .. }) => self
                .lookup_selected_generated_property(
                    template_element_id,
                    index,
                    point_key,
                    stage_path,
                    property,
                    target_source_order,
                    property_type,
                    None,
                ),
            _ => self.base.lookup_for_group_geometry_property(
                template_element_id,
                index,
                point_key,
                stage_path,
                property,
                target_source_order,
                property_type,
            ),
        }
    }
    fn lookup_for_group_geometry_property_observed<'node>(
        &self,
        template_element_id: &str,
        index: &'node TypedScalarExpression,
        point_key: Option<&str>,
        stage_path: Option<&[String]>,
        property: &str,
        target_source_order: f64,
        property_type: &ScalarType,
        observer: &mut ExpressionObserver<'node, '_>,
    ) -> ScalarEvaluation {
        self.lookup_selected_generated_property(
            template_element_id,
            index,
            point_key,
            stage_path,
            property,
            target_source_order,
            property_type,
            Some(observer),
        )
    }
    fn lookup_geometry_builtin_target(
        &self,
        target: &ScalarExpressionResolvedGeometryTarget,
    ) -> Result<GeometryBuiltinRuntimeTarget, GeometryBuiltinRuntimeError> {
        match target.for_group_index.as_deref() {
            Some(index) if !matches!(index, TypedScalarExpression::NumberLiteral { .. }) => {
                self.lookup_selected_generated_target(target, index, None)
            }
            _ => self.base.lookup_geometry_builtin_target(target),
        }
    }
    fn lookup_geometry_builtin_target_observed<'node>(
        &self,
        target: &ScalarExpressionResolvedGeometryTarget,
        index: &'node TypedScalarExpression,
        observer: &mut ExpressionObserver<'node, '_>,
    ) -> Result<GeometryBuiltinRuntimeTarget, GeometryBuiltinRuntimeError> {
        self.lookup_selected_generated_target(target, index, Some(observer))
    }
    fn lookup_geometry_collection_endpoint_target(
        &self,
        endpoint: &TypedBuiltinArgument,
        index: f64,
    ) -> Result<GeometryBuiltinRuntimeTarget, GeometryBuiltinRuntimeError> {
        self.base
            .lookup_geometry_collection_endpoint_target(endpoint, index)
    }
    fn lookup_collection_index(
        &self,
        collection_value_id: &str,
        index: f64,
        element_type: &ScalarType,
        collection_length: Option<f64>,
        target_source_order: f64,
    ) -> ScalarEvaluation {
        self.base.lookup_collection_index(
            collection_value_id,
            index,
            element_type,
            collection_length,
            target_source_order,
        )
    }
    fn lookup_geometry_endpoint_collection_index(
        &self,
        collection_value_id: &str,
        index: f64,
        element_type: &ScalarType,
        collection_length: Option<f64>,
        target_source_order: f64,
    ) -> ScalarEvaluation {
        self.base.lookup_geometry_endpoint_collection_index(
            collection_value_id,
            index,
            element_type,
            collection_length,
            target_source_order,
        )
    }
    fn lookup_collection_length(&self, collection_value_id: &str) -> Option<f64> {
        self.base.lookup_collection_length(collection_value_id)
    }
    fn lookup_collection_length_evaluation(
        &self,
        collection_value_id: &str,
    ) -> Result<Option<f64>, ScalarEvaluation> {
        self.base
            .lookup_collection_length_evaluation(collection_value_id)
    }

    fn lookup_optional_member(
        &self,
        target: &ScalarExpressionResolvedOptionalMemberTarget,
        r#type: &ScalarType,
    ) -> ScalarEvaluation {
        self.lookup_optional_member_in_frame(target, r#type, &[])
    }
    fn lookup_optional_member_in_frame(
        &self,
        target: &ScalarExpressionResolvedOptionalMemberTarget,
        r#type: &ScalarType,
        captures: &[(String, ScalarEvaluation)],
    ) -> ScalarEvaluation {
        let mut captures = captures.to_vec();
        captures.push((self.binding_id.to_owned(), self.binding.clone()));
        self.base
            .lookup_optional_member_in_frame(target, r#type, &captures)
    }
}

/// One entry in the explicit work stack. `Eval` still needs evaluating;
/// `Finish*`/`ContinueLogical` mean the node's own fields have already been
/// captured and it's ready to combine already-resolved child result(s) that
/// are sitting on top of `output`. `pub(super)` (visible throughout
/// `scalars/`) because `expression_evaluator_ops.rs`'s `continue_logical`
/// needs to push further work items (`FinishLogicalRight`/`Eval(right)`)
/// once it decides the short-circuit doesn't apply.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum CollectionIndexLookupContext {
    SourceOrdered,
    GeometryEndpoint,
}

#[derive(Clone)]
pub(super) enum EvalWork<'a> {
    Eval(&'a TypedScalarExpression),
    Record(&'a TypedScalarExpression),
    FinishUnary {
        operator: ScalarUnaryOperator,
        r#type: ScalarType,
    },
    FinishCollectionSelection {
        candidate_ids: &'a [String],
        index: &'a TypedScalarExpression,
        collection_length: Option<f64>,
        target_source_order: f64,
        r#type: ScalarType,
    },
    FinishLoopMember {
        target: &'a crate::evaluation::loop_member_runtime::LoopMemberRuntimeTarget,
        projection: &'a crate::evaluation::loop_member_runtime::LoopMemberProjection,
        r#type: ScalarType,
    },
    FinishCollectionIndex {
        collection_value_id: String,
        collection_length: Option<f64>,
        target_source_order: f64,
        r#type: ScalarType,
    },
    FinishGeometryPropertyCollection {
        argument: &'a TypedBuiltinArgument,
        property: &'a str,
        point_key: Option<&'a str>,
        r#type: ScalarType,
    },
    SetCollectionIndexLookupContext(CollectionIndexLookupContext),
    /// Left has not been evaluated yet when this is pushed; it is evaluated
    /// first (pushed after this marker, so it pops first), and *this* item
    /// is what decides - once popped, with the left result on `output` -
    /// whether `right` needs evaluating at all. This is the actual
    /// short-circuit gate: `Eval(right)` is only ever pushed from inside the
    /// handler for this variant, never unconditionally up front.
    ContinueLogical {
        operator: ScalarBinaryOperator,
        r#type: ScalarType,
        right: &'a TypedScalarExpression,
    },
    ContinueValueIf {
        r#type: ScalarType,
        then_branch: &'a TypedScalarExpression,
        else_branch: &'a TypedScalarExpression,
    },
    FinishValueIf {
        r#type: ScalarType,
    },
    ContinueValueMatch {
        r#type: ScalarType,
        scrutinee_type: ScalarType,
        arms: &'a [super::types::TypedScalarValueMatchArm],
    },
    FinishValueMatch {
        r#type: ScalarType,
    },
    FinishLogicalRight {
        r#type: ScalarType,
    },
    ContinueCoalesce {
        r#type: ScalarType,
        right: &'a TypedScalarExpression,
    },
    FinishCoalesce {
        r#type: ScalarType,
    },
    FinishEagerBinary {
        operator: ScalarBinaryOperator,
        r#type: ScalarType,
    },
    ContinueBuiltinCall {
        target: TypedScalarCallTarget,
        r#type: ScalarType,
        args: &'a [TypedBuiltinArgument],
        next_index: usize,
        values: Vec<f64>,
    },
    ContinueGeometryBuiltin {
        name: BuiltinFunctionName,
        r#type: ScalarType,
        args: &'a [TypedBuiltinArgument],
        pending_argument_index: usize,
        dynamic_endpoint_targets: Vec<Option<GeometryBuiltinRuntimeTarget>>,
        restore_collection_index_context: CollectionIndexLookupContext,
    },
}

/// Entry point: evaluates a validated `TypedScalarExpression` against
/// `environment`, matching the TypeScript reference evaluator's result and
/// binding-lookup behavior exactly. No recursive call into this function (or
/// any dispatcher) anywhere - the only "recursion" is pushing more work
/// items onto a heap `Vec`, so arbitrarily deep flat binary chains (up to the
/// node-count budget) evaluate at O(1) native stack depth.
pub(crate) fn evaluate_typed_expression(
    node: &TypedScalarExpression,
    environment: &impl ScalarEvaluationEnvironment,
) -> ScalarEvaluation {
    evaluate_typed_expression_internal(node, environment, None)
}

pub(crate) fn evaluate_typed_expression_with_observer<F>(
    node: &TypedScalarExpression,
    environment: &impl ScalarEvaluationEnvironment,
    observer: &mut F,
) -> ScalarEvaluation
where
    F: FnMut(&TypedScalarExpression, &ScalarEvaluation),
{
    evaluate_typed_expression_internal(node, environment, Some(observer))
}

pub(crate) type ExpressionObserver<'node, 'callback> =
    dyn FnMut(&'node TypedScalarExpression, &ScalarEvaluation) + 'callback;

struct BorrowedIndexReach<'callback> {
    target: usize,
    on_commit: &'callback mut dyn FnMut(bool, bool),
}

pub(super) fn evaluate_typed_expression_with_local_binding<'node>(
    node: &'node TypedScalarExpression,
    environment: &(impl ScalarEvaluationEnvironment + ?Sized),
    binding_id: &str,
    binding_type: ScalarType,
    value: ScalarValue,
    observer: Option<&mut ExpressionObserver<'node, '_>>,
) -> ScalarEvaluation {
    let local = LocalBindingEnvironment {
        base: environment,
        binding_id,
        binding: ScalarEvaluation::Ok {
            r#type: binding_type,
            value,
        },
    };
    evaluate_typed_expression_internal(node, &local, observer)
}

pub(crate) fn evaluate_typed_expression_internal<'node>(
    node: &'node TypedScalarExpression,
    environment: &dyn ScalarEvaluationEnvironment,
    observer: Option<&mut ExpressionObserver<'node, '_>>,
) -> ScalarEvaluation {
    ExpressionEvaluation::new(node)
        .run(environment, observer, None, None, false)
        .expect("ordinary expression evaluation does not suspend")
}

/// The existing AST work stack, retained while the document resolver supplies
/// a demanded binding. This is execution state, not a dependency resolver.
pub(crate) struct ExpressionEvaluation<'a> {
    work: Vec<EvalWork<'a>>,
    output: Vec<ScalarEvaluation>,
    collection_index_lookup_context: CollectionIndexLookupContext,
}

impl<'a> ExpressionEvaluation<'a> {
    pub(crate) fn new(node: &'a TypedScalarExpression) -> Self {
        Self {
            work: vec![EvalWork::Eval(node)],
            output: Vec::new(),
            collection_index_lookup_context: CollectionIndexLookupContext::SourceOrdered,
        }
    }

    pub(crate) fn resume(
        &mut self,
        environment: &impl ScalarEvaluationEnvironment,
    ) -> Option<ScalarEvaluation> {
        self.run(environment, None, None, None, true)
    }

    pub(crate) fn resume_with_observer<F>(
        &mut self,
        environment: &impl ScalarEvaluationEnvironment,
        observer: &mut F,
    ) -> Option<ScalarEvaluation>
    where
        F: FnMut(&TypedScalarExpression, &ScalarEvaluation),
    {
        self.run(environment, Some(observer), None, None, true)
    }

    pub(super) fn resume_with_bounded_nested_observer<F>(
        &mut self,
        environment: &impl ScalarEvaluationEnvironment,
        observer: &mut F,
        remaining: &dyn Fn() -> (usize, usize),
    ) -> Option<ScalarEvaluation>
    where
        F: FnMut(&TypedScalarExpression, &ScalarEvaluation),
    {
        self.run(environment, Some(observer), Some(remaining), None, true)
    }

    pub(super) fn resume_with_bounded_loop_index_observer<F>(
        &mut self,
        environment: &impl ScalarEvaluationEnvironment,
        observer: &mut F,
        remaining: &dyn Fn() -> (usize, usize),
        target: usize,
        reached: &mut dyn FnMut(bool, bool),
    ) -> Option<ScalarEvaluation>
    where
        F: FnMut(&TypedScalarExpression, &ScalarEvaluation),
    {
        self.run(
            environment,
            Some(observer),
            Some(remaining),
            Some(BorrowedIndexReach {
                target,
                on_commit: reached,
            }),
            true,
        )
    }

    fn run(
        &mut self,
        environment: &dyn ScalarEvaluationEnvironment,
        mut observer: Option<&mut ExpressionObserver<'a, '_>>,
        remaining_nested: Option<&dyn Fn() -> (usize, usize)>,
        mut borrowed_reach: Option<BorrowedIndexReach<'_>>,
        suspend: bool,
    ) -> Option<ScalarEvaluation> {
        let mut work = std::mem::take(&mut self.work);
        let mut output = std::mem::take(&mut self.output);
        let mut collection_index_lookup_context = self.collection_index_lookup_context;

        while let Some(item) = work.pop() {
            // Environment-calling work items consume at most one prior result.
            // Retain just that slot, not the whole expression stack. Nested local /
            // record-map helpers may also request a document binding; replay only
            // this item after that binding is available, preserving lazy selection.
            let checkpoint = (suspend
                && matches!(
                    &item,
                    EvalWork::Eval(_)
                        | EvalWork::FinishCollectionIndex { .. }
                        | EvalWork::FinishLoopMember { .. }
                        | EvalWork::FinishGeometryPropertyCollection { .. }
                        | EvalWork::ContinueValueMatch { .. }
                        | EvalWork::ContinueGeometryBuiltin { .. }
                ))
            .then(|| {
                (
                    item.clone(),
                    work.len(),
                    output.len(),
                    output.last().cloned(),
                    collection_index_lookup_context,
                )
            });
            // A binder arm evaluates synchronously inside this work item. Its
            // records (including nested binder arms) belong to this checkpoint,
            // not the outer capture, until the work item is known to commit.
            // One entry per visited node in the existing bounded expression.
            let mut arm_observations = Vec::new();
            let mut reached_target = None;
            match item {
                EvalWork::Eval(node) => {
                    if observer.is_some() {
                        work.push(EvalWork::Record(node));
                    }
                    if let Some(remaining) =
                        remaining_nested.filter(|_| may_observe_generated_index(node))
                    {
                        let (nodes_remaining, bytes_remaining) = remaining();
                        let mut scratch_bytes = 0usize;
                        let mut overflow = false;
                        let mut reached = None;
                        let target = borrowed_reach.as_ref().map(|reach| reach.target);
                        let mut collect =
                            |node: &'a TypedScalarExpression, evaluation: &ScalarEvaluation| {
                                // Reach is a single status bit, not another
                                // retained value; keep observing it after the
                                // value scratch budget has already been used.
                                if target == Some(std::ptr::from_ref(node) as usize) {
                                    reached =
                                        Some(matches!(evaluation, ScalarEvaluation::Ok { .. }));
                                }
                                if overflow {
                                    return;
                                }
                                if let ScalarEvaluation::Ok { value, .. } = evaluation {
                                    let payload = match value {
                                        ScalarValue::String(value) => value.len().saturating_mul(6),
                                        ScalarValue::Choice { value, options } => options
                                            .iter()
                                            .fold(value.len().saturating_mul(6), |size, option| {
                                                size.saturating_add(option.len().saturating_mul(12))
                                                    .saturating_add(48)
                                            }),
                                        _ => 32,
                                    };
                                    scratch_bytes =
                                        scratch_bytes.saturating_add(payload.saturating_add(64));
                                    if arm_observations.len() >= nodes_remaining
                                        || scratch_bytes > bytes_remaining
                                    {
                                        overflow = true;
                                    } else {
                                        arm_observations.push((node, evaluation.clone()));
                                    }
                                }
                            };
                        eval_node(
                            node,
                            environment,
                            collection_index_lookup_context,
                            &mut work,
                            &mut output,
                            observer.is_some().then_some(&mut collect),
                        );
                        let committed_value =
                            matches!(output.last(), Some(ScalarEvaluation::Ok { .. }));
                        if overflow || !committed_value {
                            arm_observations.clear();
                        }
                        if committed_value {
                            reached_target = reached.map(|succeeded| (succeeded, overflow));
                        }
                    } else {
                        eval_node(
                            node,
                            environment,
                            collection_index_lookup_context,
                            &mut work,
                            &mut output,
                            None,
                        );
                    }
                }
                EvalWork::Record(node) => {
                    if let Some(observer) = observer.as_deref_mut() {
                        observer(
                            node,
                            output.last().expect("recorded node result must be present"),
                        );
                    }
                }
                EvalWork::FinishUnary { operator, r#type } => {
                    finish_unary(operator, r#type, &mut output)
                }
                EvalWork::SetCollectionIndexLookupContext(context) => {
                    collection_index_lookup_context = context;
                }
                EvalWork::FinishCollectionSelection {
                    candidate_ids,
                    index,
                    collection_length,
                    target_source_order,
                    r#type,
                } => {
                    let selector = output
                        .pop()
                        .expect("collection selector result must be present");
                    match selector {
                        ScalarEvaluation::Error {
                            issue_code,
                            binding_id,
                            context,
                            ..
                        } => output.push(ScalarEvaluation::Error {
                            r#type,
                            issue_code,
                            binding_id,
                            context,
                        }),
                        ScalarEvaluation::Ok {
                            value: ScalarValue::Number(value),
                            ..
                        } if value.is_finite()
                            && value.fract() == 0.0
                            && value >= 0.0
                            && value < candidate_ids.len() as f64 =>
                        {
                            work.push(EvalWork::FinishCollectionIndex {
                                collection_value_id: candidate_ids[value as usize].clone(),
                                collection_length,
                                target_source_order,
                                r#type,
                            });
                            work.push(EvalWork::Eval(index));
                        }
                        _ => output.push(ScalarEvaluation::Error {
                            r#type,
                            issue_code: "evaluation-collection-index-invalid".to_owned(),
                            binding_id: None,
                            context: None,
                        }),
                    }
                }
                EvalWork::FinishLoopMember {
                    target,
                    projection,
                    r#type,
                } => {
                    let index = output.pop().expect("loop-member ordinal evaluation");
                    let result = match index {
                        ScalarEvaluation::Error {
                            issue_code,
                            binding_id,
                            context,
                            ..
                        } => ScalarEvaluation::Error {
                            r#type: r#type.clone(),
                            issue_code,
                            binding_id,
                            context,
                        },
                        ScalarEvaluation::Ok {
                            value: ScalarValue::Number(ordinal),
                            ..
                        } if ordinal.is_finite()
                            && ordinal.fract() == 0.0
                            && (0.0..=9_007_199_254_740_991.0).contains(&ordinal) =>
                        {
                            checked_loop_member_result(
                                environment.lookup_loop_member(
                                    target,
                                    projection,
                                    Some(ordinal as usize),
                                    &r#type,
                                ),
                                &r#type,
                            )
                        }
                        _ => ScalarEvaluation::Error {
                            r#type: r#type.clone(),
                            issue_code: "evaluation-collection-index-invalid".into(),
                            binding_id: None,
                            context: None,
                        },
                    };
                    output.push(result);
                }
                EvalWork::FinishCollectionIndex {
                    collection_value_id,
                    collection_length,
                    target_source_order,
                    r#type,
                } => {
                    let index = output
                        .pop()
                        .expect("collection index expression result must be present");
                    let result = match index {
                        ScalarEvaluation::Error {
                            issue_code,
                            binding_id,
                            context,
                            ..
                        } => ScalarEvaluation::Error {
                            r#type: r#type.clone(),
                            issue_code,
                            binding_id,
                            context,
                        },
                        ScalarEvaluation::Ok {
                            value: ScalarValue::Number(index),
                            ..
                        } if index.is_finite()
                            && index.fract() == 0.0
                            && index >= 0.0
                            && collection_length.map_or(true, |length| index < length) =>
                        {
                            match collection_index_lookup_context {
                                CollectionIndexLookupContext::SourceOrdered => environment
                                    .lookup_collection_index(
                                        &collection_value_id,
                                        index,
                                        &r#type,
                                        collection_length,
                                        target_source_order,
                                    ),
                                CollectionIndexLookupContext::GeometryEndpoint => environment
                                    .lookup_geometry_endpoint_collection_index(
                                        &collection_value_id,
                                        index,
                                        &r#type,
                                        collection_length,
                                        target_source_order,
                                    ),
                            }
                        }
                        _ => ScalarEvaluation::Error {
                            r#type: r#type.clone(),
                            issue_code: "evaluation-collection-index-invalid".to_owned(),
                            binding_id: None,
                            context: None,
                        },
                    };
                    output.push(match result {
                        ScalarEvaluation::Ok {
                            r#type: result_type,
                            value,
                        } if result_type == r#type
                            && scalar_value_matches_type(&result_type, &value) =>
                        {
                            ScalarEvaluation::Ok {
                                r#type: result_type,
                                value,
                            }
                        }
                        ScalarEvaluation::Ok { .. } => ScalarEvaluation::Error {
                            r#type,
                            issue_code: "evaluation-runtime-value-type-mismatch".to_owned(),
                            binding_id: None,
                            context: None,
                        },
                        error @ ScalarEvaluation::Error { .. } => error,
                    });
                }
                EvalWork::FinishGeometryPropertyCollection {
                    argument,
                    property,
                    point_key,
                    r#type,
                } => {
                    let index = output
                        .pop()
                        .expect("geometry property collection index result must be present");
                    let result = match index {
                        ScalarEvaluation::Error {
                            issue_code,
                            binding_id,
                            context,
                            ..
                        } => ScalarEvaluation::Error {
                            r#type: r#type.clone(),
                            issue_code,
                            binding_id,
                            context,
                        },
                        ScalarEvaluation::Ok {
                            value: ScalarValue::Number(index),
                            ..
                        } if index.is_finite() && index.fract() == 0.0 && index >= 0.0 => {
                            match environment
                                .lookup_geometry_collection_endpoint_target(argument, index)
                            {
                                Ok(target) => {
                                    let value = super::geometry_builtin_runtime::geometry_builtin_runtime_target_value(&target);
                                    // A selected structural endpoint does not carry a
                                    // drawable point's kind/id. Resolve the canonical
                                    // geometry property on the complete selected value.
                                    // Never fall back from a missing endpoint to the
                                    // receiver itself.
                                    let number = match (point_key, property) {
                                        (Some(key @ ("start" | "end" | "center")), axis @ ("x" | "y")) => {
                                            let canonical = format!("{key}Point.{axis}");
                                            crate::evaluation::numeric_expression::computed_reference_value(&value, &canonical)
                                        }
                                        (None, _) => crate::evaluation::numeric_expression::computed_reference_value(&value, property),
                                        _ => None,
                                    };
                                    number
                                        .map(|number| ScalarEvaluation::Ok {
                                            r#type: r#type.clone(),
                                            value: ScalarValue::Number(number),
                                        })
                                        .unwrap_or_else(|| ScalarEvaluation::Error {
                                            r#type: r#type.clone(),
                                            issue_code: "evaluation-geometry-property-unavailable"
                                                .to_owned(),
                                            binding_id: None,
                                            context: None,
                                        })
                                }
                                Err(error) => {
                                    let issue_code = match error {
                                        GeometryBuiltinRuntimeError::CollectionIndexInvalid => {
                                            "evaluation-collection-index-invalid".to_owned()
                                        }
                                        GeometryBuiltinRuntimeError::CollectionIndexUnavailable => {
                                            "evaluation-collection-index-unavailable".to_owned()
                                        }
                                        GeometryBuiltinRuntimeError::MaterializationDemand(
                                            demand,
                                        ) => {
                                            environment.defer_geometry_materialization(demand);
                                            "evaluation-geometry-property-unavailable".to_owned()
                                        }
                                        GeometryBuiltinRuntimeError::EvaluationIssue(
                                            issue_code,
                                        ) => issue_code,
                                        GeometryBuiltinRuntimeError::InvalidArgument => {
                                            "evaluation-invalid-builtin-argument".to_owned()
                                        }
                                        GeometryBuiltinRuntimeError::Unavailable
                                        | GeometryBuiltinRuntimeError::Disabled(_)
                                        | GeometryBuiltinRuntimeError::ZeroLengthLine => {
                                            "evaluation-geometry-property-unavailable".to_owned()
                                        }
                                    };
                                    ScalarEvaluation::Error {
                                        r#type: r#type.clone(),
                                        issue_code,
                                        binding_id: None,
                                        context: None,
                                    }
                                }
                            }
                        }
                        _ => ScalarEvaluation::Error {
                            r#type: r#type.clone(),
                            issue_code: "evaluation-collection-index-invalid".to_owned(),
                            binding_id: None,
                            context: None,
                        },
                    };
                    output.push(result);
                }
                EvalWork::ContinueLogical {
                    operator,
                    r#type,
                    right,
                } => continue_logical(operator, r#type, right, &mut work, &mut output),
                EvalWork::ContinueValueIf {
                    r#type,
                    then_branch,
                    else_branch,
                } => continue_value_if(r#type, then_branch, else_branch, &mut work, &mut output),
                EvalWork::FinishValueIf { r#type } => finish_value_if(r#type, &mut output),
                EvalWork::ContinueValueMatch {
                    r#type,
                    scrutinee_type,
                    arms,
                } => {
                    let mut record_arm =
                        |node: &'a TypedScalarExpression, result: &ScalarEvaluation| {
                            arm_observations.push((node, result.clone()));
                        };
                    let arm_observer: Option<&mut ExpressionObserver<'a, '_>> = match &mut observer
                    {
                        Some(_) if checkpoint.is_some() => Some(&mut record_arm),
                        Some(callback) => Some(&mut **callback),
                        None => None,
                    };
                    continue_value_match(
                        r#type,
                        scrutinee_type,
                        arms,
                        environment,
                        &mut work,
                        &mut output,
                        arm_observer,
                    );
                }
                EvalWork::FinishValueMatch { r#type } => finish_value_match(r#type, &mut output),
                EvalWork::FinishLogicalRight { r#type } => {
                    finish_logical_right(r#type, &mut output)
                }
                EvalWork::ContinueCoalesce { r#type, right } => {
                    continue_coalesce(r#type, right, &mut work, &mut output)
                }
                EvalWork::FinishCoalesce { r#type } => finish_coalesce(r#type, &mut output),
                EvalWork::FinishEagerBinary { operator, r#type } => {
                    finish_eager_binary(operator, r#type, &mut output)
                }
                EvalWork::ContinueBuiltinCall {
                    target,
                    r#type,
                    args,
                    next_index,
                    values,
                } => continue_builtin_call(
                    target,
                    r#type,
                    args,
                    next_index,
                    values,
                    &mut work,
                    &mut output,
                ),
                EvalWork::ContinueGeometryBuiltin {
                    name,
                    r#type,
                    args,
                    pending_argument_index,
                    dynamic_endpoint_targets,
                    restore_collection_index_context,
                } => continue_geometry_builtin(
                    name,
                    r#type,
                    args,
                    pending_argument_index,
                    dynamic_endpoint_targets,
                    restore_collection_index_context,
                    environment,
                    &mut work,
                    &mut output,
                ),
            }
            if let Some((item, work_len, output_len, last, context)) = checkpoint {
                if environment.has_deferred_binding() {
                    work.truncate(work_len);
                    work.push(item);
                    output.truncate(output_len.saturating_sub(1));
                    if let Some(last) = last {
                        output.push(last);
                    }
                    self.work = work;
                    self.output = output;
                    self.collection_index_lookup_context = context;
                    return None;
                }
            }
            if let Some(observer) = observer.as_deref_mut() {
                for (node, result) in arm_observations {
                    observer(node, &result);
                }
            }
            if let (Some((succeeded, overflow)), Some(reach)) =
                (reached_target, borrowed_reach.as_mut())
            {
                (reach.on_commit)(succeeded, overflow);
            }
        }

        Some(
            output
                .pop()
                .expect("root result must be present when the work stack empties"),
        )
    }
}

fn may_observe_generated_index(node: &TypedScalarExpression) -> bool {
    match node {
        TypedScalarExpression::GeometryProperty {
            for_group_template_element_id: Some(_),
            for_group_index: Some(_),
            ..
        } => true,
        TypedScalarExpression::Call { args, .. } => args.iter().any(|argument| match argument {
            TypedBuiltinArgument::GeometryReference {
                target: Some(target),
                ..
            }
            | TypedBuiltinArgument::GeometryEndpoint {
                target: Some(target),
                ..
            } => {
                (target.for_group_template_element_id.is_some() || target.loop_member.is_some())
                    && target.for_group_index.is_some()
            }
            _ => false,
        }),
        _ => false,
    }
}

/// Processes one `Eval` work item: literals/`reference` push a fully-resolved
/// result straight onto `output`; `unary`/`binary`/`group`/`call` either fail closed
/// immediately on a `null` static type (their child/children are never
/// touched - no `lookup_binding` call is reachable through a type-null node)
/// or push follow-up work. `group` is the one case with **no** `Finish`
/// marker at all: TS's `case "group"` is pure delegation
/// (`return evaluateTypedExpression(node.expression, environment)`, no
/// `propagateError` re-stamp), so whatever the inner `Eval` eventually
/// leaves on `output` - ok or error, in whatever `type` it already carries -
/// *is* the group's result, unmodified.
fn eval_node<'a>(
    node: &'a TypedScalarExpression,
    environment: &dyn ScalarEvaluationEnvironment,
    collection_index_lookup_context: CollectionIndexLookupContext,
    work: &mut Vec<EvalWork<'a>>,
    output: &mut Vec<ScalarEvaluation>,
    observer: Option<&mut ExpressionObserver<'a, '_>>,
) {
    match node {
        TypedScalarExpression::NumberLiteral { value, r#type, .. } => {
            output.push(ScalarEvaluation::Ok {
                r#type: r#type.clone(),
                value: ScalarValue::Number(*value),
            });
        }
        TypedScalarExpression::StringLiteral { value, r#type, .. } => {
            output.push(ScalarEvaluation::Ok {
                r#type: r#type.clone(),
                value: ScalarValue::String(value.clone()),
            });
        }
        TypedScalarExpression::BooleanLiteral { value, r#type, .. } => {
            output.push(ScalarEvaluation::Ok {
                r#type: r#type.clone(),
                value: ScalarValue::Boolean(*value),
            });
        }
        TypedScalarExpression::NoneLiteral { r#type, .. } => {
            output.push(ScalarEvaluation::Ok {
                r#type: r#type.clone(),
                value: ScalarValue::None,
            });
        }
        TypedScalarExpression::ChoiceLiteral { value, r#type, .. } => match r#type {
            None => output.push(static_type_null_error(None)),
            Some(ScalarType::Choice { options }) => output.push(ScalarEvaluation::Ok {
                r#type: ScalarType::Choice {
                    options: options.clone(),
                },
                value: ScalarValue::Choice {
                    value: value.clone(),
                    options: options.clone(),
                },
            }),
            // Payload validation already guarantees a choiceLiteral's non-null `type`
            // is a `Choice` variant (LiteralTypeMismatch is rejected at
            // decode time) - this arm exists only so the match is
            // exhaustive, not as a reachable runtime path.
            Some(_) => output.push(static_type_null_error(None)),
        },
        TypedScalarExpression::LoopMember {
            runtime,
            projection,
            index,
            r#type,
            ..
        } => match r#type {
            Some(r#type) if index.is_some() => {
                work.push(EvalWork::FinishLoopMember {
                    target: runtime,
                    projection,
                    r#type: r#type.clone(),
                });
                work.push(EvalWork::Eval(
                    index.as_deref().expect("checked loop index"),
                ));
            }
            Some(r#type) => output.push(checked_loop_member_result(
                environment.lookup_loop_member(runtime, projection, None, r#type),
                r#type,
            )),
            None => output.push(static_type_null_error(None)),
        },
        TypedScalarExpression::Reference {
            binding_id, r#type, ..
        } => {
            output.push(evaluate_reference(r#type, binding_id, environment));
        }
        TypedScalarExpression::CollectionIndex {
            collection_value_id,
            collection_length,
            target_source_order,
            collection_selection,
            index,
            r#type,
            ..
        } => match (collection_value_id, target_source_order, r#type) {
            (None, Some(target_source_order), Some(concrete_type))
                if collection_selection.is_some() =>
            {
                let (selector, candidates) =
                    collection_selection.as_ref().expect("checked selection");
                work.push(EvalWork::FinishCollectionSelection {
                    candidate_ids: candidates,
                    index,
                    collection_length: *collection_length,
                    target_source_order: *target_source_order,
                    r#type: concrete_type.clone(),
                });
                work.push(EvalWork::Eval(selector));
            }
            (Some(collection_value_id), Some(target_source_order), Some(concrete_type)) => {
                work.push(EvalWork::FinishCollectionIndex {
                    collection_value_id: collection_value_id.clone(),
                    collection_length: *collection_length,
                    target_source_order: *target_source_order,
                    r#type: concrete_type.clone(),
                });
                work.push(EvalWork::Eval(index));
            }
            _ => output.push(static_type_null_error(None)),
        },
        TypedScalarExpression::GeometryProperty {
            element_id,
            collection_value_id,
            collection_length,
            geometry_value_occurrence,
            geometry_value_binder_id,
            geometry_value_point_key,
            for_group_template_element_id,
            for_group_target_source_order,
            for_group_index,
            geometry_collection_property_argument,
            geometry_collection_point_key,
            property,
            stage_path,
            target_source_order,
            r#type,
            ..
        } => {
            if let Some(argument) = geometry_collection_property_argument.as_deref() {
                let TypedBuiltinArgument::GeometryCollectionArgument { index, .. } = argument
                else {
                    output.push(ScalarEvaluation::Error {
                        r#type: r#type.clone(),
                        issue_code: "evaluation-invalid-builtin-argument".to_owned(),
                        binding_id: None,
                        context: None,
                    });
                    return;
                };
                work.push(EvalWork::FinishGeometryPropertyCollection {
                    argument,
                    property,
                    point_key: geometry_collection_point_key.as_deref(),
                    r#type: r#type.clone(),
                });
                work.push(EvalWork::Eval(index));
                return;
            }
            let result = if let Some(length) = collection_length {
                ScalarEvaluation::Ok {
                    r#type: r#type.clone(),
                    value: ScalarValue::Number(*length),
                }
            } else if let Some(collection_value_id) = collection_value_id {
                match environment.lookup_collection_length_evaluation(collection_value_id) {
                    Ok(Some(length)) => ScalarEvaluation::Ok {
                        r#type: r#type.clone(),
                        value: ScalarValue::Number(length),
                    },
                    Ok(None) => ScalarEvaluation::Error {
                        r#type: r#type.clone(),
                        issue_code: "evaluation-geometry-property-unavailable".to_owned(),
                        binding_id: None,
                        context: None,
                    },
                    Err(ScalarEvaluation::Error {
                        issue_code,
                        binding_id,
                        context,
                        ..
                    }) => ScalarEvaluation::Error {
                        r#type: r#type.clone(),
                        issue_code,
                        binding_id,
                        context,
                    },
                    Err(_) => ScalarEvaluation::Error {
                        r#type: r#type.clone(),
                        issue_code: "evaluation-runtime-value-type-mismatch".to_owned(),
                        binding_id: None,
                        context: None,
                    },
                }
            } else if let Some(template_element_id) = for_group_template_element_id {
                if let (Some(index), Some(observer)) = (for_group_index.as_deref(), observer) {
                    environment.lookup_for_group_geometry_property_observed(
                        template_element_id,
                        index,
                        geometry_value_point_key.as_deref(),
                        stage_path.as_deref(),
                        property,
                        for_group_target_source_order.unwrap_or(*target_source_order),
                        r#type,
                        observer,
                    )
                } else {
                    environment.lookup_for_group_geometry_property(
                        template_element_id,
                        for_group_index.as_deref(),
                        geometry_value_point_key.as_deref(),
                        stage_path.as_deref(),
                        property,
                        for_group_target_source_order.unwrap_or(*target_source_order),
                        r#type,
                    )
                }
            } else if let Some(binder_id) = geometry_value_binder_id {
                environment.lookup_geometry_value_binder_property(
                    binder_id,
                    geometry_value_point_key.as_deref(),
                    property,
                    *target_source_order,
                    r#type,
                )
            } else if let Some(occurrence) = geometry_value_occurrence {
                environment.lookup_geometry_value_property(
                    occurrence,
                    geometry_value_point_key.as_deref(),
                    property,
                    *target_source_order,
                    r#type,
                )
            } else {
                environment.lookup_geometry_property_at_stage(
                    element_id,
                    stage_path.as_deref(),
                    property,
                    *target_source_order,
                    r#type,
                )
            };
            output.push(match result {
                ScalarEvaluation::Ok {
                    r#type: result_type,
                    value,
                } if result_type == *r#type && scalar_value_matches_type(&result_type, &value) => {
                    ScalarEvaluation::Ok {
                        r#type: result_type,
                        value,
                    }
                }
                ScalarEvaluation::Ok { .. } => ScalarEvaluation::Error {
                    r#type: r#type.clone(),
                    issue_code: "evaluation-runtime-value-type-mismatch".to_owned(),
                    binding_id: None,
                    context: None,
                },
                error @ ScalarEvaluation::Error { .. } => error,
            });
        }
        TypedScalarExpression::OptionalMember { target, r#type, .. } => {
            let result = match (target, r#type) {
                (Some(target), Some(concrete_type)) => {
                    environment.lookup_optional_member(target, concrete_type)
                }
                _ => static_type_null_error(None),
            };
            output.push(match result {
                ScalarEvaluation::Ok {
                    r#type: result_type,
                    value,
                } if r#type
                    .as_ref()
                    .is_some_and(|expected| *expected == result_type)
                    && r#type
                        .as_ref()
                        .is_some_and(|expected| scalar_value_matches_type(expected, &value)) =>
                {
                    ScalarEvaluation::Ok {
                        r#type: result_type,
                        value,
                    }
                }
                ScalarEvaluation::Ok { .. } => ScalarEvaluation::Error {
                    r#type: r#type.clone().unwrap_or(ScalarType::Number),
                    issue_code: "evaluation-runtime-value-type-mismatch".to_owned(),
                    binding_id: None,
                    context: None,
                },
                error @ ScalarEvaluation::Error { .. } => error,
            });
        }
        TypedScalarExpression::Unary {
            operator,
            operand,
            r#type,
            ..
        } => match r#type {
            None => output.push(static_type_null_error(None)),
            Some(concrete_type) => {
                work.push(EvalWork::FinishUnary {
                    operator: *operator,
                    r#type: concrete_type.clone(),
                });
                work.push(EvalWork::Eval(operand));
            }
        },
        TypedScalarExpression::Group {
            expression, r#type, ..
        } => match r#type {
            None => output.push(static_type_null_error(None)),
            Some(_) => work.push(EvalWork::Eval(expression)),
        },
        TypedScalarExpression::ValueIf {
            condition,
            then_branch,
            else_branch,
            r#type,
            ..
        } => match r#type {
            None => output.push(static_type_null_error(None)),
            Some(concrete_type) => {
                work.push(EvalWork::ContinueValueIf {
                    r#type: concrete_type.clone(),
                    then_branch,
                    else_branch,
                });
                work.push(EvalWork::Eval(condition));
            }
        },
        TypedScalarExpression::ValueMatch {
            scrutinee,
            arms,
            r#type,
            ..
        } => match r#type {
            None => output.push(static_type_null_error(None)),
            Some(concrete_type) => {
                let Some(scrutinee_type) = static_expression_type(scrutinee) else {
                    output.push(
                        super::expression_evaluator_ops::runtime_value_type_mismatch(
                            concrete_type.clone(),
                        ),
                    );
                    return;
                };
                if !matches!(
                    &scrutinee_type,
                    ScalarType::Choice { .. } | ScalarType::Optional { .. }
                ) {
                    output.push(
                        super::expression_evaluator_ops::runtime_value_type_mismatch(
                            concrete_type.clone(),
                        ),
                    );
                    return;
                }
                work.push(EvalWork::ContinueValueMatch {
                    r#type: concrete_type.clone(),
                    scrutinee_type,
                    arms,
                });
                work.push(EvalWork::Eval(scrutinee));
            }
        },
        TypedScalarExpression::Binary {
            operator,
            left,
            right,
            r#type,
            ..
        } => match r#type {
            None => output.push(static_type_null_error(None)),
            Some(concrete_type) => match operator {
                ScalarBinaryOperator::Coalesce => {
                    work.push(EvalWork::ContinueCoalesce {
                        r#type: concrete_type.clone(),
                        right,
                    });
                    work.push(EvalWork::Eval(left));
                }
                ScalarBinaryOperator::Or | ScalarBinaryOperator::And => {
                    work.push(EvalWork::ContinueLogical {
                        operator: *operator,
                        r#type: concrete_type.clone(),
                        right,
                    });
                    work.push(EvalWork::Eval(left));
                }
                _ => {
                    work.push(EvalWork::FinishEagerBinary {
                        operator: *operator,
                        r#type: concrete_type.clone(),
                    });
                    work.push(EvalWork::Eval(right));
                    work.push(EvalWork::Eval(left));
                }
            },
        },
        TypedScalarExpression::Call {
            target,
            args,
            r#type,
            ..
        } => match r#type {
            None => output.push(static_type_null_error(None)),
            Some(concrete_type) => {
                let TypedScalarCallTarget::Builtin(name) = *target;
                if name.is_geometry() {
                    let dynamic_argument = args.iter().position(|argument| {
                        matches!(
                            argument,
                            TypedBuiltinArgument::GeometryCollectionArgument { .. }
                        )
                    });
                    if let Some(pending_argument_index) = dynamic_argument {
                        let TypedBuiltinArgument::GeometryCollectionArgument { index, .. } =
                            &args[pending_argument_index]
                        else {
                            unreachable!("dynamic endpoint position must be a collection endpoint")
                        };
                        work.push(EvalWork::ContinueGeometryBuiltin {
                            name,
                            r#type: concrete_type.clone(),
                            args,
                            pending_argument_index,
                            dynamic_endpoint_targets: vec![None; args.len()],
                            restore_collection_index_context: collection_index_lookup_context,
                        });
                        work.push(EvalWork::SetCollectionIndexLookupContext(
                            collection_index_lookup_context,
                        ));
                        work.push(EvalWork::Eval(index));
                        work.push(EvalWork::SetCollectionIndexLookupContext(
                            CollectionIndexLookupContext::GeometryEndpoint,
                        ));
                    } else {
                        output.push(evaluate_geometry_builtin_call(
                            name,
                            concrete_type.clone(),
                            args,
                            &[],
                            environment,
                            observer,
                        ));
                    }
                } else if args.iter().any(|argument| {
                    matches!(
                        argument,
                        TypedBuiltinArgument::GeometryReference { .. }
                            | TypedBuiltinArgument::GeometryEndpoint { .. }
                    )
                }) {
                    output.push(ScalarEvaluation::Error {
                        r#type: concrete_type.clone(),
                        issue_code: "evaluation-invalid-builtin-argument".to_owned(),
                        binding_id: None,
                        context: None,
                    });
                } else {
                    work.push(EvalWork::ContinueBuiltinCall {
                        target: *target,
                        r#type: concrete_type.clone(),
                        args,
                        next_index: 0,
                        values: Vec::with_capacity(args.len()),
                    });
                    if let Some(TypedBuiltinArgument::Scalar { expression }) = args.first() {
                        work.push(EvalWork::Eval(expression));
                    }
                }
            }
        },
    }
}

// The iterative work-stack continuation carries the complete suspended call state.
#[allow(clippy::too_many_arguments)]
fn continue_geometry_builtin<'a>(
    name: BuiltinFunctionName,
    r#type: ScalarType,
    args: &'a [TypedBuiltinArgument],
    pending_argument_index: usize,
    mut dynamic_endpoint_targets: Vec<Option<GeometryBuiltinRuntimeTarget>>,
    restore_collection_index_context: CollectionIndexLookupContext,
    environment: &dyn ScalarEvaluationEnvironment,
    work: &mut Vec<EvalWork<'a>>,
    output: &mut Vec<ScalarEvaluation>,
) {
    let Some(index_evaluation) = output.pop() else {
        output.push(ScalarEvaluation::Error {
            r#type,
            issue_code: "evaluation-invalid-builtin-argument".to_owned(),
            binding_id: None,
            context: None,
        });
        return;
    };
    let index = match index_evaluation {
        ScalarEvaluation::Ok {
            value: ScalarValue::Number(index),
            ..
        } if index.is_finite() && index.fract() == 0.0 && index >= 0.0 => index,
        ScalarEvaluation::Ok {
            value: ScalarValue::Number(_),
            ..
        } => {
            output.push(ScalarEvaluation::Error {
                r#type,
                issue_code: "evaluation-collection-index-invalid".to_owned(),
                binding_id: None,
                context: None,
            });
            return;
        }
        ScalarEvaluation::Ok { .. } => {
            output.push(ScalarEvaluation::Error {
                r#type,
                issue_code: "evaluation-runtime-value-type-mismatch".to_owned(),
                binding_id: None,
                context: None,
            });
            return;
        }
        ScalarEvaluation::Error {
            issue_code,
            binding_id,
            context,
            ..
        } => {
            output.push(ScalarEvaluation::Error {
                r#type,
                issue_code,
                binding_id,
                context,
            });
            return;
        }
    };
    let Some(endpoint) = args.get(pending_argument_index) else {
        output.push(ScalarEvaluation::Error {
            r#type,
            issue_code: "evaluation-invalid-builtin-argument".to_owned(),
            binding_id: None,
            context: None,
        });
        return;
    };
    let selected_target =
        match environment.lookup_geometry_collection_endpoint_target(endpoint, index) {
            Ok(target) => target,
            Err(error) => {
                let context = match &error {
                    GeometryBuiltinRuntimeError::Disabled(target) => Some(
                        super::types::ScalarEvaluationErrorContext::GeometryBuiltinTarget {
                            target_element_id: target.statement_id.clone(),
                            point_key: target.point_key.clone(),
                        },
                    ),
                    _ => None,
                };
                let issue_code = match error {
                    GeometryBuiltinRuntimeError::MaterializationDemand(demand) => {
                        environment.defer_geometry_materialization(demand);
                        "evaluation-geometry-builtin-unavailable".to_owned()
                    }
                    GeometryBuiltinRuntimeError::CollectionIndexInvalid => {
                        "evaluation-collection-index-invalid".to_owned()
                    }
                    GeometryBuiltinRuntimeError::CollectionIndexUnavailable => {
                        "evaluation-collection-index-unavailable".to_owned()
                    }
                    GeometryBuiltinRuntimeError::Unavailable => {
                        "evaluation-geometry-builtin-unavailable".to_owned()
                    }
                    GeometryBuiltinRuntimeError::EvaluationIssue(issue_code) => issue_code,
                    GeometryBuiltinRuntimeError::Disabled(_) => {
                        "evaluation-geometry-builtin-disabled".to_owned()
                    }
                    GeometryBuiltinRuntimeError::ZeroLengthLine => {
                        "evaluation-zero-length-line".to_owned()
                    }
                    GeometryBuiltinRuntimeError::InvalidArgument => {
                        "evaluation-invalid-builtin-argument".to_owned()
                    }
                };
                output.push(ScalarEvaluation::Error {
                    r#type,
                    issue_code,
                    binding_id: None,
                    context,
                });
                return;
            }
        };
    dynamic_endpoint_targets[pending_argument_index] = Some(selected_target);

    let next_argument_index = ((pending_argument_index + 1)..args.len()).find(|index| {
        matches!(
            args[*index],
            TypedBuiltinArgument::GeometryCollectionArgument { .. }
        )
    });
    if let Some(next_argument_index) = next_argument_index {
        let TypedBuiltinArgument::GeometryCollectionArgument { index, .. } =
            &args[next_argument_index]
        else {
            unreachable!("dynamic endpoint position must be a collection endpoint")
        };
        work.push(EvalWork::ContinueGeometryBuiltin {
            name,
            r#type,
            args,
            pending_argument_index: next_argument_index,
            dynamic_endpoint_targets,
            restore_collection_index_context,
        });
        work.push(EvalWork::SetCollectionIndexLookupContext(
            restore_collection_index_context,
        ));
        work.push(EvalWork::Eval(index));
        work.push(EvalWork::SetCollectionIndexLookupContext(
            CollectionIndexLookupContext::GeometryEndpoint,
        ));
    } else {
        output.push(evaluate_geometry_builtin_call(
            name,
            r#type,
            args,
            &dynamic_endpoint_targets,
            environment,
            None,
        ));
    }
}

fn checked_loop_member_result(value: ScalarEvaluation, r#type: &ScalarType) -> ScalarEvaluation {
    match value {
        ScalarEvaluation::Ok {
            r#type: actual,
            value,
        } if actual == *r#type && scalar_value_matches_type(r#type, &value) => {
            ScalarEvaluation::Ok {
                r#type: r#type.clone(),
                value,
            }
        }
        ScalarEvaluation::Error {
            issue_code,
            binding_id,
            context,
            ..
        } => ScalarEvaluation::Error {
            r#type: r#type.clone(),
            issue_code,
            binding_id,
            context,
        },
        _ => ScalarEvaluation::Error {
            r#type: r#type.clone(),
            issue_code: "evaluation-runtime-value-type-mismatch".into(),
            binding_id: None,
            context: None,
        },
    }
}

pub(super) fn static_expression_type(expression: &TypedScalarExpression) -> Option<ScalarType> {
    match expression {
        TypedScalarExpression::NumberLiteral { r#type, .. }
        | TypedScalarExpression::StringLiteral { r#type, .. }
        | TypedScalarExpression::BooleanLiteral { r#type, .. }
        | TypedScalarExpression::NoneLiteral { r#type, .. }
        | TypedScalarExpression::GeometryProperty { r#type, .. } => Some(r#type.clone()),
        TypedScalarExpression::ChoiceLiteral { r#type, .. }
        | TypedScalarExpression::Reference { r#type, .. }
        | TypedScalarExpression::LoopMember { r#type, .. }
        | TypedScalarExpression::CollectionIndex { r#type, .. }
        | TypedScalarExpression::OptionalMember { r#type, .. }
        | TypedScalarExpression::Unary { r#type, .. }
        | TypedScalarExpression::Binary { r#type, .. }
        | TypedScalarExpression::Group { r#type, .. }
        | TypedScalarExpression::ValueIf { r#type, .. }
        | TypedScalarExpression::ValueMatch { r#type, .. }
        | TypedScalarExpression::Call { r#type, .. } => r#type.clone(),
    }
}
