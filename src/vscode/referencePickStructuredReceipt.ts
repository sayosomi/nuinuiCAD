import {
  sourceOwnerForRuntimeElementId, structuredReplacementMatches, type CompiledDslDocument, type DslReferencePickTarget
} from "@nuinuicad/nui-language";
import { isLastGoodDslDocument, type LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { evaluateElements } from "../geometry/evaluate";
import { evaluationPayloadToResult } from "../geometry/evaluationPayload";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { sameConstructionPublication } from "../geometry/runtimeArithmeticPublication";
import { prepareRustEvaluation, type PreparedRustEvaluation, type RustEvaluationTransport } from "../geometry/rustEvaluationRunner";
import { equalFinite } from "../geometry/staticSegmentMoveEvidence";
import type { EvaluationResult } from "../types/geometry";
import { measurementReleasedDraftPublicationsMatch } from "./referencePickMeasurementReceipt";
import { exactRuntimePublicationsMatch } from "./referencePickNumericPublication";

export const isStructuredFilePick = (compiled: CompiledDslDocument, target: DslReferencePickTarget) => {
  const statement = compiled.statements[target.sourceAnchor.statementIndex];
  const slot = compiled.graphUnassignedReferenceTargets?.get(target.sourceAnchor.statementIndex)?.find(item =>
    item.range.from === target.range.from && item.range.to === target.range.to);
  return !!slot?.structuredSlot && !slot.exampleInstanceIds && !slot.parameterMeasurement &&
    (slot.structuredSlot.field === "point" || slot.structuredSlot.field === undefined) &&
    statement?.kind === "element" && statement.attrs.some(attr => attr.key === slot.label && attr.value.startsWith("["));
};

/** Reject repeated native keys before the Map/Set conversion loses them. */
export const evaluateStructuredPick = async (prepared: PreparedRustEvaluation, transport: RustEvaluationTransport) => {
  const raw = await transport(prepared.input);
  const result = evaluationPayloadToResult(raw);
  if (raw.computedGeometry.length !== result.computedGeometry.size ||
      (raw.preMutationGeometry?.length ?? 0) !== result.preMutationGeometry?.size ||
      (raw.mirrorCopyPreviews?.length ?? 0) !== result.mirrorCopyPreviews?.size ||
      (raw.transformationStageGeometry?.length ?? 0) !== result.transformationStageGeometry?.size ||
      (raw.instanceBaseGeometry?.length ?? 0) !== result.instanceBaseGeometry?.size ||
      (raw.computedGeometryValues?.length ?? 0) !== result.computedGeometryValues?.size ||
      (raw.effectiveDrawingModifierStrokes?.length ?? 0) !== result.effectiveDrawingModifierStrokes?.size ||
      raw.evaluatedElementIds.length !== result.evaluatedElementIds?.size ||
      raw.effectiveEnabledElementIds.length !== result.effectiveEnabledElementIds?.size ||
      raw.effectiveVisibleElementIds.length !== result.effectiveVisibleElementIds?.size ||
      (raw.conditionInactiveElementIds?.length ?? 0) !== result.conditionInactiveElementIds?.size)
    throw Error("Duplicate structured Pick publication");
  return result;
};

const optionsFor = (compiled: LastGoodDslDocument) => buildEvaluationOptions({
  compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex
});

// Check construction arithmetic against the independent reference kernel.
// Exact key sets, runtime status and native-to-native retention are separate.
const frameMatches = (compiled: LastGoodDslDocument, native: EvaluationResult) => {
  const expected = evaluateElements(compiled.document.elements, optionsFor(compiled));
  const matches = <T>(reference: ReadonlyMap<string, T> | undefined, actual: ReadonlyMap<string, T> | undefined) =>
    reference && actual ? reference.size === actual.size && [...reference].every(([id, row]) =>
      actual.has(id) && sameConstructionPublication(row, actual.get(id))) : reference === actual;
  return matches(expected.computedGeometry, native.computedGeometry) &&
    matches(expected.preMutationGeometry, native.preMutationGeometry) &&
    matches(expected.mirrorCopyPreviews, native.mirrorCopyPreviews) &&
    exactRuntimePublicationsMatch({ ...expected, computedGeometry: native.computedGeometry,
      preMutationGeometry: native.preMutationGeometry, mirrorCopyPreviews: native.mirrorCopyPreviews }, native);
};

export const verifyStructuredPickCompletion = async (
  source: CompiledDslDocument, completed: CompiledDslDocument, target: DslReferencePickTarget, replacement: string,
  evaluate: (prepared: PreparedRustEvaluation) => Promise<EvaluationResult>, current: () => boolean
): Promise<boolean> => {
  const draft = source.unassignedReferenceDraft;
  const before = draft?.compiled;
  const after = completed.unassignedReferenceDraft?.compiled ?? completed;
  const owner = target.sourceAnchor.statementId;
  if (!draft || !before || !isLastGoodDslDocument(before) || !isLastGoodDslDocument(after) ||
      !draft.excludedStatementIds.has(owner) || !structuredReplacementMatches(source, completed, target, replacement) ||
      before.document.elements.some(item => sourceOwnerForRuntimeElementId(before, item.id)?.sourceStatementId === owner)) return false;
  const initial = prepareRustEvaluation(before.document.elements, optionsFor(before));
  const final = prepareRustEvaluation(after.document.elements, optionsFor(after));
  if (!initial.rustEligible || !final.rustEligible || !current()) return false;
  const kept = await evaluate(initial);
  if (!current() || !frameMatches(before, kept)) return false;
  const result = await evaluate(final);
  if (!current() || !frameMatches(after, result)) return false;

  const excluded = completed.unassignedReferenceDraft?.excludedStatementIds ?? new Set<string>();
  const receivers = after.document.elements.filter(item => sourceOwnerForRuntimeElementId(after, item.id)?.sourceStatementId === owner);
  if (excluded.has(owner)) {
    return !receivers.length && equalFinite(draft.excludedStatementIds, excluded) &&
      exactRuntimePublicationsMatch(kept, result);
  }
  const receiver = receivers[0];
  if (receivers.length !== 1 || !receiver) return false;
  const previewId = receiver.type === "symmetricCopyLine" ? receiver.id : undefined;
  const previews = new Map(result.mirrorCopyPreviews);
  if (previewId) previews.delete(previewId);
  return equalFinite(kept.mirrorCopyPreviews, previews) &&
    measurementReleasedDraftPublicationsMatch(before, draft.excludedStatementIds, kept, after, excluded, final,
      result, equalFinite, previewId);
};
