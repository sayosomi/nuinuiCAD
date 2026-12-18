import type { CoordinateOffsetConversionPlan } from "@nuinuicad/nui-language";
import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "./productionEvaluationContext";
import { evaluatePreparedRust, prepareRustEvaluation, type RustEvaluationTransport } from "./rustEvaluationRunner";
import { degreesToRadians } from "./evaluateGeometryPrimitives";
import { EPSILON } from "./bezierMath";
import type { EvaluationResult } from "./evaluationTypes";

// Only the polar representation admits geometric roundoff. Integer/flag/ID
// fields remain structural (including numeric indices and multiplicities).
const measures = new Set([
  "x", "y", "length", "radius", "totalLength", "distance", "startHandleLength", "endHandleLength",
  "widthMm", "heightMm", "minX", "minY", "maxX", "maxY", "sweepAngleDeg"
]);
const headings = new Set([
  "angleDeg", "startAngleDeg", "endAngleDeg", "startTangentAngleDeg", "endTangentAngleDeg", "startHandleAngleDeg", "endHandleAngleDeg"
]);
const sameMeasure = (a: number, b: number, field: string) => measures.has(field) ? Math.abs(a - b) <= EPSILON :
  headings.has(field) && Math.min(Math.abs(a - b), Math.abs(Math.abs(a - b) - 360)) <= EPSILON;
const matches = (left: unknown, right: unknown, geometry = false, field = ""): boolean => {
  if (typeof left === "number" || typeof right === "number") {
    return typeof left === "number" && typeof right === "number" &&
      Number.isFinite(left) && Number.isFinite(right) && (Object.is(left, right) ||
        (geometry && sameMeasure(left, right, field)));
  }
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left) && Array.isArray(right) &&
      left.length === right.length && left.every((value, index) => matches(value, right[index], geometry, field));
  }
  if (left instanceof Map || right instanceof Map) {
    return left instanceof Map && right instanceof Map && left.size === right.size &&
      [...left].every(([key, value]) => right.has(key) && matches(value, right.get(key), geometry));
  }
  if (left instanceof Set || right instanceof Set) {
    return left instanceof Set && right instanceof Set && left.size === right.size && [...left].every(key => right.has(key));
  }
  if (left && right && typeof left === "object" && typeof right === "object") {
    const entries = (value: object) => Object.entries(value).filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => a.localeCompare(b));
    const a = entries(left), b = entries(right);
    return a.length === b.length && a.every(([key, value], i) =>
      key === b[i]?.[0] && matches(value, b[i]?.[1], geometry, key));
  }
  return Object.is(left, right);
};

export type CoordinateOffsetRuntimeProof = "proven" | "stale" | "rust-unavailable" | "runtime-mismatch";
export const proveCoordinateOffsetConversion = async (
  plan: Pick<CoordinateOffsetConversionPlan, "before" | "candidate" | "statementIndex" | "statementId" | "pointPolar">, transport: RustEvaluationTransport, isCurrent: () => boolean
): Promise<CoordinateOffsetRuntimeProof> => {
  const run = async (compiledDocument: LastGoodDslDocument): Promise<EvaluationResult | null> => {
    const prepared = prepareRustEvaluation(compiledDocument.document.elements, buildEvaluationOptions({
      compiledDocument, evaluationLimitIndex: compiledDocument.document.evaluationLimitIndex
    }));
    return prepared.rustEligible ? evaluatePreparedRust(prepared, transport) : null;
  };
  if (!isCurrent()) return "stale";
  if (plan.pointPolar) {
    // A dormant Module may have no runtime occurrences to compare. Do not
    // accept a lossy displacement just because its Example did not run.
    const { x, y, angle, distance } = plan.pointPolar;
    const radians = degreesToRadians(angle);
    if (!sameMeasure(x, Math.cos(radians) * distance, "x") ||
        !sameMeasure(y, Math.sin(radians) * distance, "y")) return "runtime-mismatch";
  }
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
    if (!plan.pointPolar) return matches(views(before, beforeTargets), views(after, afterTargets)) ? "proven" : "runtime-mismatch";
    const partition = (result: EvaluationResult, rewritten: ReadonlySet<string>) => {
      const { computedGeometry, computedGeometryValues, transformationStageGeometry, preMutationGeometry,
        geometryMutationExecutions, mirrorCopyPreviews, instanceBaseGeometry, forGroupGeneratedRows, ...rest } = result;
      return { rest, geometry: [computedGeometry, computedGeometryValues, transformationStageGeometry,
        preMutationGeometry, geometryMutationExecutions, mirrorCopyPreviews, instanceBaseGeometry], generated: forGroupGeneratedRows?.map(row => ({
          ...row, elementType: rewritten.has(row.generatedElementId) ? undefined : row.elementType
        })) };
    };
    const a = partition(before, beforeTargets), b = partition(after, afterTargets);
    // Require the same runtime owners and keep ordinary geometry that does
    // not depend on this Source point bitwise equal.
    if (!matches(beforeTargets, afterTargets)) return "runtime-mismatch";
    const affected = new Set(beforeTargets);
    const dependencies = plan.before.typedDependencyGraph?.edges ?? [];
    for (;;) {
      const size = affected.size;
      for (const edge of dependencies) if (affected.has(edge.to.id) ||
        (edge.to.kind === "geometry-stage" && affected.has(edge.to.ownerId))) affected.add(edge.from.id);
      for (const row of before.forGroupGeneratedRows ?? [])
        if (affected.has(row.templateElementId)) affected.add(row.generatedElementId);
      if (affected.size === size) break;
    }
    for (const [id, geometry] of before.computedGeometry) {
      if (!affected.has(id) && !matches(geometry, after.computedGeometry.get(id))) return "runtime-mismatch";
    }
    return matches(a.rest, b.rest) && matches(a.geometry, b.geometry, true) &&
      matches(a.generated, b.generated) ? "proven" : "runtime-mismatch";
  } catch {
    return isCurrent() ? "rust-unavailable" : "stale";
  }
};
