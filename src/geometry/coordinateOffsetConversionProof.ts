import type { CoordinateOffsetConversionPlan } from "@nuinuicad/nui-language";
import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "./productionEvaluationContext";
import { evaluatePreparedRust, prepareRustEvaluation, type RustEvaluationTransport } from "./rustEvaluationRunner";
import type { EvaluationResult } from "./evaluationTypes";

const matches = (left: unknown, right: unknown): boolean => {
  if (typeof left === "number" || typeof right === "number") {
    return typeof left === "number" && typeof right === "number" &&
      Number.isFinite(left) && Number.isFinite(right) && Object.is(left, right);
  }
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left) && Array.isArray(right) &&
      left.length === right.length && left.every((value, index) => matches(value, right[index]));
  }
  if (left instanceof Map || right instanceof Map) {
    return left instanceof Map && right instanceof Map && left.size === right.size &&
      [...left].every(([key, value]) => right.has(key) && matches(value, right.get(key)));
  }
  if (left instanceof Set || right instanceof Set) {
    return left instanceof Set && right instanceof Set && left.size === right.size && [...left].every(key => right.has(key));
  }
  if (left && right && typeof left === "object" && typeof right === "object") {
    const entries = (value: object) => Object.entries(value).filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => a.localeCompare(b));
    return matches(entries(left), entries(right));
  }
  return Object.is(left, right);
};

export type CoordinateOffsetRuntimeProof = "proven" | "stale" | "rust-unavailable" | "runtime-mismatch";
export const proveCoordinateOffsetConversion = async (
  plan: Pick<CoordinateOffsetConversionPlan, "before" | "candidate" | "statementIndex" | "statementId">, transport: RustEvaluationTransport, isCurrent: () => boolean
): Promise<CoordinateOffsetRuntimeProof> => {
  const run = async (compiledDocument: LastGoodDslDocument): Promise<EvaluationResult | null> => {
    const prepared = prepareRustEvaluation(compiledDocument.document.elements, buildEvaluationOptions({
      compiledDocument, evaluationLimitIndex: compiledDocument.document.evaluationLimitIndex
    }));
    return prepared.rustEligible ? evaluatePreparedRust(prepared, transport) : null;
  };
  if (!isCurrent()) return "stale";
  try {
    const before = await run(plan.before);
    if (!isCurrent()) return "stale";
    if (!before) return "rust-unavailable";
    const after = await run(plan.candidate);
    if (!isCurrent()) return "stale";
    if (!after) return "rust-unavailable";

    const targets = (document: LastGoodDslDocument, result: EvaluationResult) => {
      const ids = new Set(document.moduleMaterialization?.executionStatements
        .filter(row => row.sourceStatementId === plan.statementId).map(row => row.runtimeElementId) ?? []);
      const direct = document.statementMap.elementIdByStatementIndex.get(plan.statementIndex);
      if (direct) ids.add(direct);
      for (const row of result.forGroupGeneratedRows ?? []) {
        if (ids.has(row.templateElementId)) ids.add(row.generatedElementId);
      }
      return ids;
    };
    // Equal failure on both sides is not evidence for rewriting an invalid
    // selected occurrence. Uninstantiated definitions still have no runtime
    // target, so their independent Source proof remains possible.
    const beforeTargets = targets(plan.before, before);
    const afterTargets = targets(plan.candidate, after);
    if (before.errors.some(error => beforeTargets.has(error.elementId)) ||
        after.errors.some(error => afterTargets.has(error.elementId))) return "runtime-mismatch";

    const views = (result: EvaluationResult, rewritten: ReadonlySet<string>) => [
      result.computedGeometry, result.computedGeometryValues, result.computedScalarBindings ?? new Map(),
      result.transformationStageGeometry, result.preMutationGeometry, result.geometryMutationExecutions,
      result.evaluatedElementIds, result.effectiveEnabledElementIds, result.effectiveVisibleElementIds,
      result.forGroupGeneratedRows?.map(row => ({
        ...row, elementType: rewritten.has(row.generatedElementId) ? undefined : row.elementType
      })),
      result.errors, result.warnings, result.geometryValueErrors
    ];
    // Type/scope/typed-dependency changes must already have been proved in
    // the planner. Real evaluator equality here is bitwise for finite
    // numbers; even a signed-zero change must not pass as an epsilon match.
    return matches(views(before, beforeTargets), views(after, afterTargets)) ? "proven" : "runtime-mismatch";
  } catch {
    return isCurrent() ? "rust-unavailable" : "stale";
  }
};
