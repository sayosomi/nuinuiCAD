import { formatPolarConversionNumber as numericLiteral, geometryValueOccurrenceKey, type CoordinateOffsetConversionPlan } from "@nuinuicad/nui-language";
import { compileFreshCanonicalText, type LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "./productionEvaluationContext";
import { evaluatePreparedRust, prepareRustEvaluation, type RustEvaluationTransport } from "./rustEvaluationRunner";
import { evaluateElements } from "./evaluate";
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
const finitePoint = (value: unknown): value is { x: number; y: number } => {
  const point = value as { x?: unknown; y?: unknown } | undefined;
  return !!point && typeof point.x === "number" && typeof point.y === "number" &&
    Number.isFinite(point.x) && Number.isFinite(point.y);
};
const numericGeometryFields = new Set([
  ...measures, ...headings, "fontSize", "naturalWidthPx", "naturalHeightPx", "sourceDpi", "targetPixelsPerMm", "scale",
  "segmentIndex", "t", "opacity"
]);
const pointGeometryFields = new Set(["start", "end", "center", "anchor", "control1", "control2", "origin"]);
const nullableTangentOwners = new Set(["line", "bezierCurve", "polyline", "offsetLine", "joinedPath"]);

// Rust's JSON transport represents non-finite numbers as null, not Infinity.
// Check the geometry shape, not just equality between the two payloads. Keep
// deliberately absent line/path directions and nullable endpoints distinct
// from numeric components of present vertices and measurements.
const finiteGeometry = (value: unknown): boolean => {
  if (typeof value === "number") return Number.isFinite(value);
  if (!value || typeof value !== "object") return true;
  if (Array.isArray(value)) return value.every(finiteGeometry);
  const row = value as Record<string, unknown>;
  if ((row.kind === "point" || "x" in row || "y" in row) && !finitePoint(row)) return false;
  return Object.entries(row).every(([key, member]) => {
    if (numericGeometryFields.has(key)) {
      const nullableTangent = (key === "startTangentAngleDeg" || key === "endTangentAngleDeg") &&
        typeof row.kind === "string" && nullableTangentOwners.has(row.kind);
      const nullableLineAngle = (key === "startAngleDeg" || key === "endAngleDeg") && row.kind === "line";
      return Number.isFinite(member) || ((nullableTangent || nullableLineAngle) && member === null);
    }
    if (pointGeometryFields.has(key)) {
      const nullableEndpoint = (key === "start" || key === "end") && (row.kind === "offsetLine" || row.kind === "joinedPath");
      return (key === "anchor" && row.kind === "text" || nullableEndpoint) && member === null || finitePoint(member);
    }
    return finiteGeometry(member);
  });
};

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

type PointDelta = { x: number; y: number };

export type ApproximatePolarProof = {
  status: "approximate";
  original: PointDelta;
  rust: PointDelta;
  reference: PointDelta;
};

export type CoordinateOffsetRuntimeProof = "proven" | "stale" | "rust-unavailable" | "runtime-mismatch" | ApproximatePolarProof;

const provePolarDisplacement = async (
  values: NonNullable<CoordinateOffsetConversionPlan["pointPolar"]>, transport: RustEvaluationTransport, isCurrent: () => boolean
): Promise<CoordinateOffsetRuntimeProof> => {
  const { x, y, angle, distance } = values;
  if (![x, y, angle, distance].every(Number.isFinite)) return "runtime-mismatch";
  // A read-only, independent evaluator input, never a drawing or Source edit
  // in the user's document. Using a runtime negative zero (not a JSON -0
  // literal) makes addition reveal both signs of zero as well as all other
  // components. Reparse the same angle and distance text that will be written.
  const witness = compileFreshCanonicalText([
    "nui 1", "const zero: number = 0", "point Origin = coordinate(x: -zero, y: -zero)",
    `point Original = offset(from: Origin, dx: ${numericLiteral(x)}, dy: ${numericLiteral(y)})`,
    `point Candidate = polar(from: Origin, angle: ${numericLiteral(angle)}, distance: ${numericLiteral(distance)})`
  ].join("\n"), true);
  if (witness.status === "fatal" || witness.doc.diagnostics.length || witness.doc.bindingIssueDiagnostics?.length) return "runtime-mismatch";
  const options = buildEvaluationOptions({ compiledDocument: witness.doc, evaluationLimitIndex: undefined });
  const elements = witness.doc.document.elements;
  const prepared = prepareRustEvaluation(elements, options);
  if (!prepared.rustEligible) return "rust-unavailable";
  const extract = (result: EvaluationResult, name: string): PointDelta | null => {
    const id = elements.find(element => element.name === name)?.id;
    const point = id ? result.computedGeometry.get(id) : null;
    return !result.errors.length && !result.warnings.length && point?.kind === "point" &&
      finitePoint(point) ? { x: point.x, y: point.y } : null;
  };
  const rustEvaluation = await evaluatePreparedRust(prepared, transport);
  if (!isCurrent()) return "stale";
  const referenceEvaluation = evaluateElements(elements, options);
  const negativeZero = { x: -0, y: -0 };
  const original = { x, y };
  const rust = extract(rustEvaluation, "Candidate");
  const reference = extract(referenceEvaluation, "Candidate");
  if (!rust || !reference || ![rustEvaluation, referenceEvaluation].every(result =>
    matches(extract(result, "Origin"), negativeZero) && matches(extract(result, "Original"), original))) return "runtime-mismatch";
  if (matches(rust, original) && matches(reference, original)) return "proven";
  // Refuse a candidate that zeroes or crosses an originally nonzero component.
  const acceptable = (candidate: PointDelta) => (["x", "y"] as const).every(key =>
    sameMeasure(original[key], candidate[key], key) &&
    (original[key] === 0 || Math.sign(original[key]) === Math.sign(candidate[key])));
  return acceptable(rust) && acceptable(reference)
    ? { status: "approximate", original, rust, reference } : "runtime-mismatch";
};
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
  try {
    const displacement = plan.pointPolar ? await provePolarDisplacement(plan.pointPolar, transport, isCurrent) : "proven";
    if (typeof displacement === "string" && displacement !== "proven") return displacement;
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
        mirrorCopyPreviews, instanceBaseGeometry, forGroupGeneratedRows, ...rest } = result;
      return { rest, computedGeometry, computedGeometryValues, transformationStageGeometry, preMutationGeometry,
        mirrorCopyPreviews, instanceBaseGeometry, generated: forGroupGeneratedRows?.map(row => ({
          ...row, elementType: rewritten.has(row.generatedElementId) ? undefined : row.elementType
        })) };
    };
    const a = partition(before, beforeTargets), b = partition(after, afterTargets);
    if (!matches(beforeTargets, afterTargets) || !matches(a.rest, b.rest) || !matches(a.generated, b.generated)) return "runtime-mismatch";

    const approximate = typeof displacement !== "string";
    const dependencies = plan.before.typedDependencyGraph?.edges ?? [];
    const affectedFor = (result: EvaluationResult, ids: ReadonlySet<string>) => {
      const affected = new Set(ids);
      for (;;) {
        const size = affected.size;
        for (const edge of dependencies) if (affected.has(edge.to.id) ||
          (edge.to.kind === "geometry-stage" && affected.has(edge.to.ownerId))) affected.add(edge.from.id);
        for (const row of result.forGroupGeneratedRows ?? []) {
          if (affected.has(row.templateElementId)) affected.add(row.generatedElementId);
        }
        if (affected.size === size) return affected;
      }
    };
    const affected = affectedFor(before, beforeTargets);
    const finiteAffected = (result: EvaluationResult, selected: ReadonlySet<string>, owners: ReadonlySet<string>) => {
      const resolved = [...selected].filter(id => result.evaluatedElementIds?.has(id) || result.computedGeometry.has(id));
      return (!approximate || resolved.length > 0) &&
        resolved.every(id => {
          const point = result.computedGeometry.get(id);
          return point?.kind === "point" && finitePoint(point);
        }) &&
        !result.errors.some(problem => owners.has(problem.elementId)) &&
        !result.geometryValueErrors?.some(problem => owners.has(geometryValueOccurrenceKey(problem.occurrence))) &&
        // Even on an unrelated published row, null in a required numeric
        // field cannot prove that the underlying value was exactly preserved.
        // Unrelated *diagnostics* are still allowed when unchanged.
        [...result.computedGeometry.values()].every(finiteGeometry) &&
        [...result.preMutationGeometry?.values() ?? []].every(finiteGeometry) &&
        [...result.transformationStageGeometry?.values() ?? []].every(finiteGeometry) &&
        [...result.computedGeometryValues?.values() ?? []].every(entry => finiteGeometry(entry.value)) &&
        [...result.mirrorCopyPreviews?.values() ?? []].every(finiteGeometry) &&
        [...result.instanceBaseGeometry?.values() ?? []].every(entries => entries.every(finiteGeometry));
    };
    if (!finiteAffected(before, beforeTargets, affected) || !finiteAffected(after, afterTargets, affected)) return "runtime-mismatch";
    // A selected or affected value must also be finite in the companion
    // evaluator. Check each engine's own runtime rows and identities.
    for (const compiledDocument of [plan.before, plan.candidate]) {
      const reference = evaluateElements(compiledDocument.document.elements, buildEvaluationOptions({
        compiledDocument, evaluationLimitIndex: compiledDocument.document.evaluationLimitIndex
      }));
      const selected = targets(compiledDocument, reference);
      if (!finiteAffected(reference, selected, affectedFor(reference, selected))) return "runtime-mismatch";
    }
    // Roundoff is allowed only on known dependents. Unknown ownership in a
    // staging/value/presentation map means exact comparison, not a blanket
    // tolerance for every field of the whole evaluation.
    const rowMatch = <K, V>(left: ReadonlyMap<K, V> | undefined, right: ReadonlyMap<K, V> | undefined,
      compare: (key: K, value: V, other: V) => boolean) =>
      left === undefined || right === undefined ? left === right :
        left.size === right.size && [...left].every(([key, value]) => right.has(key) && compare(key, value, right.get(key)!));
    const measure = (left: unknown, right: unknown, id: string) => matches(left, right, approximate && affected.has(id));
    return rowMatch(a.computedGeometry, b.computedGeometry, (id, x, y) => measure(x, y, id)) &&
      rowMatch(a.preMutationGeometry, b.preMutationGeometry, (id, x, y) => measure(x, y, id)) &&
      rowMatch(a.transformationStageGeometry, b.transformationStageGeometry, (_key, x, y) => measure(x, y, x.elementId)) &&
      rowMatch(a.computedGeometryValues, b.computedGeometryValues, (id, x, y) => measure(x, y, id)) &&
      rowMatch(a.mirrorCopyPreviews, b.mirrorCopyPreviews, (id, x, y) => measure(x, y, id)) &&
      rowMatch(a.instanceBaseGeometry, b.instanceBaseGeometry, (_id, x, y) => x.length === y.length &&
        x.every((geometry, i) => measure(geometry, y[i], geometry.elementId)))
      ? displacement : "runtime-mismatch";
  } catch {
    return isCurrent() ? "rust-unavailable" : "stale";
  }
};
