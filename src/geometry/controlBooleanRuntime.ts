// Evaluates compiled conditional-group expressions through the existing
// binding resolver. This does not parse Source or own a scalar program.

import type { ElementId } from "../types/geometry";
import { propertyBindingOccurrenceKey, type BindingId, type ScalarEvaluation, type TypedScalarExpression } from "@nuinuicad/nui-language";
import { evaluateTypedExpression, type ScalarEvaluationEnvironment, type GeometryMaterializationService } from "../scalars/expressionEvaluator";
import { evaluateConditionExpressionWithTrace, type ConditionEvaluationTrace } from "../scalars/conditionEvaluationTrace";

/** Re-keys compiled `conditionalGroupConditions` (statementIndex-
 * keyed occurrence map) into an elementId-keyed map, exactly once per
 * compiled document; never rebuilt per element
 * || per evaluation call. */
export const buildConditionalGroupConditionsByElementId = (
  conditionalGroupConditions: ReadonlyMap<string, TypedScalarExpression>,
  elementIdByStatementIndex: ReadonlyMap<number, ElementId>
): ReadonlyMap<ElementId, TypedScalarExpression> => {
  const byElementId = new Map<ElementId, TypedScalarExpression>();
  for (const [statementIndex, elementId] of elementIdByStatementIndex) {
    const expression = conditionalGroupConditions.get(propertyBindingOccurrenceKey(statementIndex, "condition"));
    if (expression) byElementId.set(elementId, expression);
  }
  return byElementId;
};

export type ControlBooleanResolveFn = (bindingId: BindingId) => ScalarEvaluation;
export type ControlBooleanGeometryResolveFn = (
  reference: Extract<TypedScalarExpression, { kind: "geometryProperty" }>
) => ScalarEvaluation;

export type ResolvedConditionalGroupCondition = {
  activeBranch: "then" | "else" | null;
  trace: ConditionEvaluationTrace;
};

const activeBranchForConditionEvaluation = (evaluation: ScalarEvaluation): "then" | "else" | null => {
  if (evaluation.status !== "ok" || evaluation.type.kind !== "boolean" || evaluation.value.kind !== "boolean") return null;
  return evaluation.value.value ? "then" : "else";
};

/** Evaluates a typed condition exactly once and returns both branch state and exact reached-node trace. */
export const resolveConditionalGroupCondition = (
  expression: TypedScalarExpression,
  resolveBinding: ControlBooleanResolveFn,
  resolveGeometryProperty?: ControlBooleanGeometryResolveFn,
  collectionLookup?: Pick<ScalarEvaluationEnvironment, "lookupCollectionLength" | "lookupCollectionLengthEvaluation">,
  serviceGeometryDemand?: GeometryMaterializationService
): ResolvedConditionalGroupCondition => {
  const { evaluation, trace } = evaluateConditionExpressionWithTrace(expression, {
    ...collectionLookup,
    lookupBinding: resolveBinding,
    ...(resolveGeometryProperty ? { lookupGeometryProperty: resolveGeometryProperty } : {})
  }, serviceGeometryDemand);
  return { activeBranch: activeBranchForConditionEvaluation(evaluation), trace };
};

/**
 * A `conditionalGroup`'s active branch from its typed boolean condition:
 * `undefined` means no compiled typed expression exists for this occurrence
 * (the literal `NumericValue` path applies instead - the caller is
 * responsible for that fallback, this function is never called in that
 * case). When an expression exists, it is evaluated exactly once via the
 * caller's existing binding resolver; any result other than a clean
 * `{status:"ok", type.kind:"boolean"}` becomes `null` (poisoned - both
 * branches inactive), identical to the established poison semantics so
 * `inactiveConditionalGroupId`'s `activeBranch !== branch` comparison keeps
 * working unmodified for the typed path too.
 */
export const resolveConditionalGroupBranch = (
  expression: TypedScalarExpression,
  resolveBinding: ControlBooleanResolveFn,
  resolveGeometryProperty?: ControlBooleanGeometryResolveFn
): "then" | "else" | null => {
  const evaluation = evaluateTypedExpression(expression, {
    lookupBinding: resolveBinding,
    ...(resolveGeometryProperty ? { lookupGeometryProperty: resolveGeometryProperty } : {})
  });
  return activeBranchForConditionEvaluation(evaluation);
};
