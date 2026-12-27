import { affectedRuntimeFromSeeds } from "./referencePickRuntimeRetention";
import { compileFreshCanonicalText, type LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { sourceOwnerForRuntimeElementId } from "@nuinuicad/nui-language";
import { evaluateElements } from "../geometry/evaluate";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import {
  prepareRustEvaluation,
  type PreparedRustEvaluation,
  type RustEvaluationTransport
} from "../geometry/rustEvaluationRunner";
import { evaluationPayloadToResult } from "../geometry/evaluationPayload";
import { finiteArithmeticPublicationMatches } from "../geometry/runtimeArithmeticPublication";
import { equalFinite } from "../geometry/runtimePublicationEquality";
import type { ComputedGeometry, ComputedLine, EvaluationResult } from "../types/geometry";

type WitnessEvaluator = (prepared: PreparedRustEvaluation) => Promise<EvaluationResult>;

const derivedFields = [
  "length",
  "startAngleDeg",
  "endAngleDeg",
  "startTangentAngleDeg",
  "endTangentAngleDeg"
] as const;
type DerivedField = (typeof derivedFields)[number];
type DerivedNumbers = Pick<ComputedLine, DerivedField>;
const metrics = (line: ComputedLine): DerivedNumbers => ({
  length: line.length,
  startAngleDeg: line.startAngleDeg,
  endAngleDeg: line.endAngleDeg,
  startTangentAngleDeg: line.startTangentAngleDeg,
  endTangentAngleDeg: line.endTangentAngleDeg
});
const structural = (line: ComputedLine) => {
  const row: Partial<ComputedLine> = { ...line };
  for (const key of derivedFields) delete row[key];
  return row;
};
const referenceFor = (compiled: LastGoodDslDocument) =>
  evaluateElements(
    compiled.document.elements,
    buildEvaluationOptions({
      compiledDocument: compiled,
      evaluationLimitIndex: undefined
    })
  );

/** All non-redundant publications stay bitwise exact. The first arithmetic
 * witness family may change only already-proved terminal line measurements. */
const otherPublicationsMatch = (reference: EvaluationResult, native: EvaluationResult) =>
  !reference.errors.length &&
  !native.errors.length &&
  !reference.geometryValueErrors?.length &&
  !native.geometryValueErrors?.length &&
  equalFinite(reference.transformationStageGeometry, native.transformationStageGeometry) &&
  equalFinite(reference.consumedGeometryInputs, native.consumedGeometryInputs) &&
  equalFinite(reference.computedGeometryValues, native.computedGeometryValues) &&
  equalFinite(reference.computedScalarBindings, native.computedScalarBindings) &&
  equalFinite(reference.evaluatedElementIds, native.evaluatedElementIds) &&
  equalFinite(reference.effectiveEnabledElementIds, native.effectiveEnabledElementIds) &&
  equalFinite(reference.effectiveVisibleElementIds, native.effectiveVisibleElementIds) &&
  equalFinite(reference.conditionInactiveElementIds, native.conditionInactiveElementIds) &&
  equalFinite(reference.mirrorCopyPreviews, native.mirrorCopyPreviews) &&
  equalFinite(reference.moduleParameterOccurrences, native.moduleParameterOccurrences) &&
  equalFinite(reference.conditionEvaluationTraces, native.conditionEvaluationTraces) &&
  equalFinite(reference.dependencyActivationSelections,native.dependencyActivationSelections)&&
  equalFinite(reference.geometryMutationExecutions, native.geometryMutationExecutions) &&
  equalFinite(reference.forGroupGeneratedRows, native.forGroupGeneratedRows) &&
  equalFinite(reference.effectiveDrawingModifierStrokes, native.effectiveDrawingModifierStrokes) &&
  equalFinite(reference.warnings, native.warnings);

export const exactRuntimePublicationsMatch = (reference: EvaluationResult, native: EvaluationResult) =>
  otherPublicationsMatch(reference, native) &&
  equalFinite(reference.computedGeometry, native.computedGeometry) &&
  equalFinite(reference.preMutationGeometry, native.preMutationGeometry) &&
  equalFinite(reference.instanceBaseGeometry, native.instanceBaseGeometry);

/** Refuse even a currently equal downstream observer. The dependency graph
 * is a stronger authority than current value equivalence. Only the line's own
 * base/final aliases and its unobserved Module snapshot aggregate are allowed. */
const unobservedTerminalLine = (compiled: LastGoodDslDocument, id: string): boolean => {
  const graph = compiled.typedDependencyGraph;
  if (
    !graph ||
    compiled.document.elements.find((element) => element.id === id)?.type !== "line" ||
    graph.transformationPlans.some((plan) => plan.ownerIds.includes(id))
  )
    return false;
  const owner = sourceOwnerForRuntimeElementId(compiled, id);
  if (!owner || (owner.kind !== "ordinary" && owner.source?.kind !== "root-current")) return false;
  const aggregates = new Set<string>();
  for (const edge of graph.edges) {
    if (edge.to.id !== id && !(edge.to.kind === "geometry-stage" && edge.to.ownerId === id)) continue;
    if (edge.reason || edge.requiredness === "conditional" || edge.activation || edge.kind !== "geometry")
      return false;
    if (
      edge.from.kind === "geometry-stage" &&
      edge.from.ownerId === id &&
      edge.from.occurrenceIndex === undefined &&
      edge.from.stagePath.length === 1 &&
      ["base", "final"].includes(edge.from.stagePath[0]!)
    )
      continue;
    const occurrence = edge.from;
    if (
      occurrence.kind === "module-occurrence" &&
      compiled.moduleMaterialization?.instanceBaseGeometrySnapshots.some(
        (snapshot) => snapshot.instanceId === occurrence.name && snapshot.descendantIds.includes(id)
      )
    ) {
      aggregates.add(occurrence.id);
      continue;
    }
    return false;
  }
  return !graph.edges.some((edge) => aggregates.has(edge.to.id));
};

/** Select the independent literal-line witness by publication shape,
 * before applying its stronger observer/ownership checks. A failed literal
 * witness must never fall through to replaying the original graph. */
export const lineMetricWitnessFamily = (reference: EvaluationResult, native: EvaluationResult): boolean => {
  let changed = false;
  const compare = (left: ComputedGeometry, right: ComputedGeometry) => {
    if (equalFinite(left, right)) return true;
    if (left.kind !== "line" || right.kind !== "line" || !equalFinite(structural(left), structural(right))) return false;
    changed = true;
    return true;
  };
  const maps = (a: EvaluationResult["computedGeometry"] | undefined, b: EvaluationResult["computedGeometry"] | undefined) =>
    a && b ? a.size === b.size && [...a].every(([id, row]) => b.has(id) && compare(row, b.get(id)!)) : a === b;
  const a = reference.instanceBaseGeometry, b = native.instanceBaseGeometry;
  return maps(reference.computedGeometry, native.computedGeometry) &&
    maps(reference.preMutationGeometry, native.preMutationGeometry) &&
    (a && b ? a.size === b.size && [...a].every(([id, rows]) => {
      const other = b.get(id);
      return !!other && rows.length === other.length && rows.every((row, index) => compare(row, other[index]!));
    }) : a === b) && changed;
};

type Discrepancy = { reference: ComputedLine; native: ComputedLine };
const scanDiscrepancies = (
  compiled: LastGoodDslDocument,
  reference: EvaluationResult,
  native: EvaluationResult,
  affected: ReadonlySet<string>
) => {
  if (!otherPublicationsMatch(reference, native)) return null;
  const rows = new Map<string, Discrepancy>();
  const terminal = new Map<string, boolean>();
  const compare = (left: ComputedGeometry, right: ComputedGeometry) => {
    if (equalFinite(left, right)) return true;
    if (
      left.kind !== "line" ||
      right.kind !== "line" ||
      !affected.has(left.elementId) ||
      !equalFinite(structural(left), structural(right)) ||
      !derivedFields.every(
        (key) =>
          typeof left[key] === "number" &&
          typeof right[key] === "number" &&
          Number.isFinite(left[key]) &&
          Number.isFinite(right[key])
      )
    )
      return false;
    const unobserved = terminal.get(left.elementId) ?? unobservedTerminalLine(compiled, left.elementId);
    terminal.set(left.elementId, unobserved);
    if (!unobserved) return false;
    const prior = rows.get(left.elementId);
    if (prior) return equalFinite(prior.reference, left) && equalFinite(prior.native, right);
    rows.set(left.elementId, { reference: left, native: right });
    return true;
  };
  const maps = (
    a: ReadonlyMap<string, ComputedGeometry> | undefined,
    b: ReadonlyMap<string, ComputedGeometry> | undefined
  ) =>
    a && b ? a.size === b.size && [...a].every(([id, value]) => b.has(id) && compare(value, b.get(id)!)) : a === b;
  const instances = (a: EvaluationResult["instanceBaseGeometry"], b: EvaluationResult["instanceBaseGeometry"]) =>
    a && b
      ? a.size === b.size &&
        [...a].every(([id, value]) => {
          const other = b.get(id);
          return (
            !!other && value.length === other.length && value.every((row, index) => compare(row, other[index]!))
          );
        })
      : a === b;
  return maps(reference.computedGeometry, native.computedGeometry) &&
    maps(reference.preMutationGeometry, native.preMutationGeometry) &&
    instances(reference.instanceBaseGeometry, native.instanceBaseGeometry)
    ? rows
    : null;
};

/** The witness is a separate exact native request with a tiny independent
 * canonical Source. Verify raw uniqueness before Maps can conceal duplicates. */
export const evaluateNumericPublicationWitness = async (
  prepared: PreparedRustEvaluation,
  transport: RustEvaluationTransport
): Promise<EvaluationResult> => {
  const payload = await transport(prepared.input);
  const expected = new Set(prepared.input.elements.map((element) => element.id));
  const census = (ids: readonly string[] | undefined) =>
    !!ids &&
    ids.length === expected.size &&
    new Set(ids).size === ids.length &&
    ids.every((id) => expected.has(id));
  if (
    !census(payload.computedGeometry.map((row) => row.elementId)) ||
    !census(payload.preMutationGeometry?.map((row) => row.elementId)) ||
    !census(payload.evaluatedElementIds) ||
    !census(payload.effectiveEnabledElementIds) ||
    !census(payload.effectiveVisibleElementIds)
  )
    throw new Error("Incomplete or duplicate numeric publication witness");
  return evaluationPayloadToResult(payload);
};

const literal = (value: number) => (Object.is(value, -0) ? "-0" : String(value));
const lineLiteral = (name: string, line: ComputedLine) =>
  `line ${name} = segment(start:(${literal(line.start.x)},${literal(line.start.y)}),end:(${literal(line.end.x)},${literal(line.end.y)}))`;
const exactPoint = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  equalFinite([a.x, a.y], [b.x, b.y]);

const independentlyMeasuredLines = async (
  rows: ReadonlyMap<string, Discrepancy>,
  evaluate: WitnessEvaluator,
  isCurrent: () => boolean
) => {
  // The input comes exclusively from independently computed, exactly matched
  // geometry endpoints. Never feed the candidate's claimed numeric fields
  // back into an evaluation. Batch all unique rows in one isolated request.
  const entries = [...rows.entries()];
  const names = entries.map((_, index) => `NumericPublicationWitness${index}`);
  const source = ["nui 1", ...entries.map(([, row], index) => lineLiteral(names[index]!, row.reference))].join(
    "\n"
  );
  const witness = compileFreshCanonicalText(source, true);
  if (witness.status === "fatal" || witness.doc.diagnostics.length || witness.doc.bindingIssueDiagnostics?.length)
    return null;
  const compiled = witness.doc;
  const prepared = prepareRustEvaluation(
    compiled.document.elements,
    buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined })
  );
  if (!prepared.rustEligible || !isCurrent()) return null;
  const reference = referenceFor(compiled),
    native = await evaluate(prepared);
  if (
    !isCurrent() ||
    !otherPublicationsMatch(reference, native) ||
    native.computedGeometry.size !== entries.length ||
    native.preMutationGeometry?.size !== entries.length ||
    !equalFinite(reference.instanceBaseGeometry, native.instanceBaseGeometry)
  )
    return null;
  const verified = new Map<string, DerivedNumbers>();
  for (const [index, [id, row]] of entries.entries()) {
    const element = compiled.document.elements.find((item) => item.name === names[index]);
    const expected = element && reference.computedGeometry.get(element.id);
    const actual = element && native.computedGeometry.get(element.id);
    if (
      !element ||
      expected?.kind !== "line" ||
      actual?.kind !== "line" ||
      !equalFinite(structural(expected), structural(actual)) ||
      !equalFinite(native.preMutationGeometry?.get(element.id), actual) ||
      !exactPoint(expected.start, row.reference.start) ||
      !exactPoint(expected.end, row.reference.end) ||
      !equalFinite(metrics(expected), metrics(row.reference)) ||
      // Existing arithmetic sanity only; the candidate must later match
      // this independent native kernel publication bit-for-bit.
      !derivedFields.every((key) => {
        const a = expected[key],
          b = actual[key];
        return (
          typeof a === "number" &&
          typeof b === "number" &&
          finiteArithmeticPublicationMatches(a, b) &&
          ((a !== 0 && b !== 0) || Object.is(a, b))
        );
      }) ||
      !equalFinite(metrics(row.native), metrics(actual))
    )
      return null;
    verified.set(id, metrics(actual));
  }
  return verified;
};

const publicationBrand = Symbol("numeric-runtime-publication");
const issuedPublications = new WeakSet<NumericRuntimePublicationProof>();
export type NumericRuntimePublicationProof = {
  readonly [publicationBrand]: true;
  readonly compiled: LastGoodDslDocument;
  readonly native: EvaluationResult;
  readonly ownerIds: readonly string[];
  readonly usedWitness: boolean;
};

/** A private receipt is tied to the actual compiler/evaluation objects and
 * stage owner, never serialized or reconstructed from Webview text. */
export const numericRuntimePublicationProofMatches = (
  proof: NumericRuntimePublicationProof | undefined,
  compiled: LastGoodDslDocument,
  native: EvaluationResult,
  ownerIds: readonly string[]
) =>
  !!proof &&
  issuedPublications.has(proof) &&
  proof[publicationBrand] === true &&
  proof.compiled === compiled &&
  proof.native === native &&
  equalFinite(proof.ownerIds, ownerIds);

export const prepareNumericRuntimePublicationProof = async (
  compiled: LastGoodDslDocument,
  native: EvaluationResult,
  ownerIds: readonly string[],
  evaluate: WitnessEvaluator,
  isCurrent: () => boolean
): Promise<NumericRuntimePublicationProof | null> => {
  if (!isCurrent()) return null;
  const reference = referenceFor(compiled);
  let usedWitness = false;
  if (!exactRuntimePublicationsMatch(reference, native)) {
    const affected = affectedRuntimeFromSeeds(compiled, { elements: ownerIds });
    if (!affected) return null;
    const discrepancies = scanDiscrepancies(compiled, reference, native, affected.elements);
    if (!discrepancies?.size) return null;
    const witnessed = await independentlyMeasuredLines(discrepancies, evaluate, isCurrent);
    if (!witnessed) return null;
    const project = (row: ComputedGeometry): ComputedGeometry =>
      row.kind === "line" && witnessed.has(row.elementId) ? { ...row, ...witnessed.get(row.elementId)! } : row;
    const map = (rows: ReadonlyMap<string, ComputedGeometry> | undefined) =>
      rows && new Map([...rows].map(([id, row]) => [id, project(row)]));
    const instanceBaseGeometry =
      reference.instanceBaseGeometry &&
      new Map([...reference.instanceBaseGeometry].map(([id, geometry]) => [id, geometry.map(project)]));
    // Re-compare every row and every publication using independently witnessed
    // numeric fields: all captures/final/instance copies must agree exactly,
    // including a row which initially matched only the TS arithmetic.
    if (
      !exactRuntimePublicationsMatch(
        {
          ...reference,
          computedGeometry: map(reference.computedGeometry)!,
          preMutationGeometry: map(reference.preMutationGeometry),
          instanceBaseGeometry
        },
        native
      )
    )
      return null;
    usedWitness = true;
  }
  if (!isCurrent()) return null;
  const proof: NumericRuntimePublicationProof = Object.freeze({
    [publicationBrand]: true as const,
    compiled,
    native,
    ownerIds: Object.freeze([...ownerIds]),
    usedWitness
  });
  issuedPublications.add(proof);
  return proof;
};

export const exactNumericRuntimePublicationsMatch = (compiled: LastGoodDslDocument, native: EvaluationResult) =>
  exactRuntimePublicationsMatch(referenceFor(compiled), native);
