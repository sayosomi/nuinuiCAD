import { sourceOwnerForRuntimeElementId } from "@nuinuicad/nui-language";
import {
  buildModuleModelPatch, compileSameGraphSourceCandidate, isLastGoodDslDocument,
  lockedBezierStartLengthSourceProof, applyLineSplices, type LastGoodDslDocument
} from "@nuinuicad/nui-language/document";
import type { EvaluationPayload } from "../../src/geometry/evaluationPayload";
import { evaluationPayloadToResult } from "../../src/geometry/evaluationPayload";
import { moveBezierHandleByDeltaInElements } from "../../src/model/elementDragTransforms";
import { normalizedSourceFor, rawOffsetFromNormalized } from "./sourceOffsetAdapter";
import { projectVscodeMultiDocumentCanvasRuntime } from "../../src/vscode/multiDocumentRuntimeTransport";

// JS's decimal reading and Rust's JSON scalar reading can differ by one
// representable step for the very same authored signed token. Preserve the
// sign (including the zero boundary); this is not a geometric tolerance.
const sameNativeSignedLiteral = (left: number, right: number) => left === right ||
  (Number.isFinite(left) && Number.isFinite(right) && Math.sign(left) === Math.sign(right) && Math.sign(left) !== 0 &&
   Math.abs(left - right) <= Number.EPSILON * Math.max(Math.abs(left), Math.abs(right)));

/** Host-only candidate against the positively identified current authored
 * length token and the current formal Rust result. It has no publication,
 * diagnostic, copy, pick or source authority. */
export function prepareLockedBezierStartLengthCandidate(input: {
  compiled: LastGoodDslDocument;
  rawSource: string;
  graphRevision: number;
  formal: EvaluationPayload;
  elementId: string;
  dx: number;
  dy: number;
}) {
  const { compiled, rawSource, graphRevision, formal, elementId, dx, dy } = input;
  const normalizedSource = normalizedSourceFor(rawSource);
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || formal.errors.length ||
      (formal.geometryValueErrors?.length ?? 0) || compiled.spans.sourceMap.source !== normalizedSource) return null;
  const graph = compiled.moduleRuntimeContext?.graph;
  if (!graph?.valid || graph.dependencyFingerprints.size === 0) return null;
  const elements = compiled.document.elements;
  const element = elements.find(item => item.id === elementId);
  if (!element) return null;
  const proof = lockedBezierStartLengthSourceProof(compiled, element);
  if (!proof) return null;
  const evaluation = evaluationPayloadToResult(formal);
  const geometry = evaluation.preMutationGeometry?.get(elementId);
  if (geometry?.kind !== "bezierCurve" || !Number.isFinite(geometry.startHandleAngleDeg) ||
      !Number.isFinite(geometry.startHandleLength) || !sameNativeSignedLiteral(geometry.startHandleLength, proof.lengthValue) ||
      !geometry.segments[0] || evaluation.geometryMutationExecutions?.some(execution => execution.targetElementIds.includes(elementId))) return null;
  const affected: { elementId: string; angle: number }[] = [];
  for (const item of elements) {
    if (item.type !== "bezierCurve") continue;
    const sourceOwner = sourceOwnerForRuntimeElementId(compiled, item.id);
    if (sourceOwner?.kind !== "moduleBody" || sourceOwner.sourceDocumentId !== graph.rootDocumentId ||
        sourceOwner.sourceStatementId !== proof.sourceStatementId) continue;
    const ownProof = lockedBezierStartLengthSourceProof(compiled, item);
    const curve = evaluation.preMutationGeometry?.get(item.id);
    // Never silently omit another materialized occurrence of the same author.
    if (!ownProof || curve?.kind !== "bezierCurve" || !Number.isFinite(curve.startHandleAngleDeg) ||
        !sameNativeSignedLiteral(curve.startHandleLength, proof.lengthValue)) return null;
    affected.push({ elementId: item.id, angle: curve.startHandleAngleDeg });
  }
  if (!affected.some(item => item.elementId === elementId)) return null;
  const nextElements = moveBezierHandleByDeltaInElements(elements, elementId, {
    role: "start", dx, dy, angleLocked: true, baseEvaluation: evaluation
  });
  if (!nextElements) return { status: "noop" as const };
  const patch = buildModuleModelPatch({ sourceText: normalizedSource, docText: normalizedSource, doc: compiled,
    diagnostics: [], bindingIssueDiagnostics: [] }, { ...compiled.document, elements: nextElements });
  if (patch.status === "noop") return { status: "noop" as const };
  if (patch.status !== "ready" || patch.splices.length !== 1) return null;
  const nextSource = applyLineSplices(rawSource, patch.splices);
  // Whole-source proof: only the exact physical numeric token can differ.
  const prefix = rawSource.slice(0, rawOffsetFromNormalized(rawSource, proof.tokenFrom));
  const suffix = rawSource.slice(rawOffsetFromNormalized(rawSource, proof.tokenTo));
  if (!nextSource.startsWith(prefix) || !nextSource.endsWith(suffix) || nextSource.length < prefix.length + suffix.length) return null;
  const replacement = nextSource.slice(prefix.length, nextSource.length - suffix.length);
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(replacement) ||
      !Number.isFinite(Number(replacement))) return null;
  if (Number(replacement) === proof.lengthValue) return { status: "noop" as const };
  const candidate = compileSameGraphSourceCandidate(normalizedSourceFor(nextSource), compiled);
  if (!candidate || !isLastGoodDslDocument(candidate) || candidate.diagnostics.some(item => item.severity === "error") ||
      candidate.moduleRuntimeContext?.graph.dependencyFingerprints !== graph.dependencyFingerprints) return null;
  const projection = projectVscodeMultiDocumentCanvasRuntime({ graph: candidate.moduleRuntimeContext.graph,
    compiled: candidate, graphRevision });
  if (!projection?.preparedRustEvaluation.rustEligible || projection.evaluationOnly || projection.identityOnly) return null;
  return { status: "ready" as const, sourceText: nextSource, splices: patch.splices, input: projection.preparedRustEvaluation.input, proof, expectedLength: Number(replacement), affected };
}

/** The changed source must still evaluate to the fixed pre-mutation angle in
 * all currently materialized occurrences of this authored owner. For example
 * a source-owned angle expression that itself depends on length cannot be
 * kept fixed by moving only the length token. */
export function lockedBezierStartLengthCandidateMatches(
  candidate: Extract<NonNullable<ReturnType<typeof prepareLockedBezierStartLengthCandidate>>, { status: "ready" }>,
  result: EvaluationPayload
): boolean {
  const geometry = new Map((result.preMutationGeometry ?? []).map(item => [item.elementId,item]));
  return candidate.affected.every(item => {
    const shape = geometry.get(item.elementId);
    return shape?.kind === "bezierCurve" && shape.startHandleAngleDeg === item.angle &&
      sameNativeSignedLiteral(shape.startHandleLength, candidate.expectedLength);
  });
}
