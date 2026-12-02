import { useLayoutEffect, useMemo, useState } from "react";
import type { CanvasModuleMaterialization, CompiledDslDocument } from "@nuinuicad/nui-language";
import {
  evaluationStateIsCurrentFor,
  type EvaluationEngineState
} from "../geometry/useEvaluationEngine";
import {
  canvasShapeSourceFor, pruneCanvasShapeHistory, reconcileCanvasErrorShapes,
  type CanvasErrorShape, type CanvasShapeHistory
} from "../model/canvasOccurrencePresentation";
import type { ModuleSemanticCandidateContext } from "../model/moduleSemanticCandidateBoundary";
import type {
  CanvasLayerMaterialization,
  CanvasLayerSourceDocument
} from "../model/canvasLayerPresentation";
import type {
  CadElement,
  ElementId,
  EvaluationResult,
  VisibilityProfile
} from "../types/geometry";

/** Document-owned Canvas inputs that must travel with one evaluation request. */
export type CanvasRevisionPresentationInputs = {
  graphRootDocumentId?: string;
  canvasModuleMaterialization?: CanvasModuleMaterialization;
  /** Host asset authority pinned with the same geometry revision. */
  resolveImageSourceUrl?: (sourcePath: string, elementId?: ElementId) => string;
  elements: CadElement[];
  canonicalElements: CadElement[];
  /** Compiler metadata paired with the document elements and evaluation. */
  compiledDocument?: CompiledDslDocument;
  evaluationLimitIndex: number | undefined;
  visibilityProfiles: VisibilityProfile[];
  activeVisibilityProfileId: string | null;
  moduleSemanticContext: ModuleSemanticCandidateContext;
  /** Imported lexical layer sources and provenance paired with this evaluation revision. */
  canvasLayerSourceDocuments: readonly CanvasLayerSourceDocument[];
  canvasLayerMaterialization?: CanvasLayerMaterialization;
};

export type CanvasRevisionPresentationSnapshot = {
  scopeKey?: string | null;
  evaluationRevision: number;
  evaluationRequestRevision: number;
  inputs: CanvasRevisionPresentationInputs;
  evaluation: EvaluationResult;
};

export type CanvasRevisionPresentation = CanvasRevisionPresentationInputs & {
  renderEvaluation: EvaluationResult;
  renderEvaluationState: EvaluationEngineState | undefined;
  isPinned: boolean;
  /** True only when the rendered evaluation has a coherent document snapshot. */
  hasCoherentSnapshot: boolean;
};

const EMPTY_CANVAS_PRESENTATION: CanvasRevisionPresentationInputs = {
  elements: [],
  canonicalElements: [],
  evaluationLimitIndex: 0,
  visibilityProfiles: [],
  activeVisibilityProfileId: null,
  moduleSemanticContext: {},
  canvasLayerSourceDocuments: []
};

const canvasPresentationByInstance = new WeakMap<object, {
  stable: CanvasRevisionPresentationSnapshot | null;
  scopeKey: string | null | undefined;
  shapes?: CanvasShapeHistory;
  occurrenceSource?: ReturnType<typeof canvasShapeSourceFor>;
  occurrenceFrame?: { evaluation: EvaluationResult; retained: readonly CanvasErrorShape[] };
}>();
const NO_ERROR_SHAPES: readonly CanvasErrorShape[] = [];

const pinnedEvaluationState = (
  evaluationState: EvaluationEngineState | undefined,
  snapshot: CanvasRevisionPresentationSnapshot
): EvaluationEngineState | undefined => evaluationState
  ? {
      ...evaluationState,
      evaluation: snapshot.evaluation,
      evaluationRevision: snapshot.evaluationRevision,
      evaluationRequestRevision: snapshot.evaluationRequestRevision,
      isStale: true
    }
  : undefined;

const pinnedStablePresentation = (
  evaluationState: EvaluationEngineState | undefined,
  snapshot: CanvasRevisionPresentationSnapshot
): CanvasRevisionPresentation => ({
  ...snapshot.inputs,
  renderEvaluation: snapshot.evaluation,
  renderEvaluationState: pinnedEvaluationState(evaluationState, snapshot),
  isPinned: true,
  hasCoherentSnapshot: true
});

export const resolveRevisionCoherentCanvasPresentation = ({
  current,
  evaluation,
  compiledDocumentRevision,
  evaluationState,
  lastStable,
  holdLastStable = false,
  allowCoherentPinnedCurrent = false,
  retainLastStable = true
}: {
  current: CanvasRevisionPresentationInputs;
  evaluation: EvaluationResult;
  compiledDocumentRevision: number;
  evaluationState?: EvaluationEngineState;
  lastStable: CanvasRevisionPresentationSnapshot | null;
  holdLastStable?: boolean;
  /** The caller has independently verified `current` and `evaluation` as one coherent last-good frame. */
  allowCoherentPinnedCurrent?: boolean;
  retainLastStable?: boolean;
}): CanvasRevisionPresentation => {
  if (holdLastStable) {
    if (allowCoherentPinnedCurrent) {
      return {
        ...current,
        renderEvaluation: evaluation,
        renderEvaluationState: evaluationState
          ? { ...evaluationState, isStale: true }
          : undefined,
        isPinned: true,
        hasCoherentSnapshot: true
      };
    }
    if (lastStable) return pinnedStablePresentation(evaluationState, lastStable);
    return {
      ...current,
      renderEvaluation: evaluation,
      renderEvaluationState: evaluationState
        ? { ...evaluationState, isStale: true }
        : undefined,
      isPinned: true,
      hasCoherentSnapshot: false
    };
  }

  if (!evaluationState) {
    return {
      ...current,
      renderEvaluation: evaluation,
      renderEvaluationState: undefined,
      isPinned: false,
      hasCoherentSnapshot: true
    };
  }
  if (evaluationStateIsCurrentFor(evaluationState, compiledDocumentRevision)) {
    return {
      ...current,
      renderEvaluation: evaluation,
      renderEvaluationState: evaluationState,
      isPinned: false,
      hasCoherentSnapshot: true
    };
  }
  if (!retainLastStable) {
    return {
      ...current,
      renderEvaluation: evaluation,
      renderEvaluationState: evaluationState,
      isPinned: true,
      hasCoherentSnapshot: false
    };
  }
  // Once a complete presentation has been accepted, it is safe to keep that
  // entire snapshot while any newer evaluation is pending. The snapshot owns
  // both its document metadata and its evaluation, so unlike the pre-SAY-102
  // path this never pairs geometry from one revision with metadata from another.
  // This also covers recovery from an errorful editor revision whose evaluation
  // completed but was deliberately never promoted to Canvas authority.
  if (lastStable) return pinnedStablePresentation(evaluationState, lastStable);

  // A remount or first-load stale request has no coherent previous presentation.
  // Fail closed until a coherent current evaluation arrives.
  return {
    ...EMPTY_CANVAS_PRESENTATION,
    renderEvaluation: evaluation,
    renderEvaluationState: evaluationState,
    isPinned: true,
    hasCoherentSnapshot: false
  };
};

/**
 * Keeps render-owned document metadata paired with the evaluation request that
 * produced the geometry. Current host revision/callbacks remain outside this
 * snapshot, so DrawingCanvas interaction guards continue to fail closed while
 * the rendered evaluation is stale.
 *
 * Recoverable editor errors are also non-authoritative for Canvas presentation:
 * while one is present, keep the previous complete render/evaluation snapshot
 * even if the partial document itself finishes evaluation successfully.
 */
export const useRevisionCoherentCanvasPresentation = ({
  current,
  evaluation,
  compiledDocumentRevision,
  evaluationState,
  holdLastStable = false,
  allowCoherentPinnedCurrent = false,
  retainLastStable = true,
  scopeKey,
  awaitingGraph = false,
  localOccurrenceScope
}: {
  current: CanvasRevisionPresentationInputs;
  evaluation: EvaluationResult;
  compiledDocumentRevision: number;
  evaluationState?: EvaluationEngineState;
  holdLastStable?: boolean;
  allowCoherentPinnedCurrent?: boolean;
  retainLastStable?: boolean;
  scopeKey?: string | null;
  awaitingGraph?: boolean;
  localOccurrenceScope?: { rootDocumentId: string; sourceRevision: number; canRetain: boolean };
}) => {
  const [instanceKey] = useState<object>(() => ({}));
  const stored = canvasPresentationByInstance.get(instanceKey);
  const previous = stored?.scopeKey === scopeKey && scopeKey !== null ? stored : undefined;
  const lastStable = previous?.stable ?? null;
  // A matching Host root is the only authority for keeping a graph frame
  // across publication gaps where the local evaluator may already be ready.
  const holdGraphFrame = Boolean(lastStable?.inputs.graphRootDocumentId && (
    awaitingGraph ||
    (current.graphRootDocumentId === lastStable.inputs.graphRootDocumentId &&
      (compiledDocumentRevision < lastStable.evaluationRevision ||
        (compiledDocumentRevision === lastStable.evaluationRevision && evaluationState &&
          evaluationState.evaluationRequestRevision < lastStable.evaluationRequestRevision)))
  ));
  const hold = holdLastStable || holdGraphFrame;
  const resolved = resolveRevisionCoherentCanvasPresentation({
    current,
    evaluation,
    compiledDocumentRevision,
    evaluationState,
    lastStable,
    holdLastStable: hold,
    allowCoherentPinnedCurrent,
    retainLastStable
  });
  const evaluationIsCurrent = evaluationStateIsCurrentFor(evaluationState, compiledDocumentRevision);
  const evaluationRevision = evaluationState?.evaluationRevision;
  const evaluationRequestRevision = evaluationState?.evaluationRequestRevision;

  const { rootDocumentId, sourceRevision, canRetain } = localOccurrenceScope ?? {};
  const compiled = current.compiledDocument;
  const localSource = useMemo(() => rootDocumentId && compiled &&
    compiled.spans.sourceMap.sourceRevision === sourceRevision
    ? canvasShapeSourceFor(compiled, rootDocumentId)
    : null, [compiled, rootDocumentId, sourceRevision]);
  const exactLocalFrame = canRetain && !hold && !awaitingGraph && evaluationIsCurrent;
  const sameSource = localSource !== null && previous?.occurrenceSource === localSource;
  const previousFrame = sameSource ? previous?.occurrenceFrame : undefined;
  const previousHistory = previous?.shapes;
  const { shapeHistory, occurrenceFrame } = useMemo(() => {
    if (!localSource) return {};
    if (exactLocalFrame) {
      if (previousFrame?.evaluation === evaluation) {
        return { shapeHistory: previousHistory, occurrenceFrame: previousFrame };
      }
      const { history, retained } = reconcileCanvasErrorShapes(previousHistory, localSource, evaluation);
      return { shapeHistory: history, occurrenceFrame: { evaluation, retained } };
    }
    return { shapeHistory: sameSource ? previousHistory : pruneCanvasShapeHistory(previousHistory, localSource) };
  }, [exactLocalFrame, evaluation, localSource, previousFrame, previousHistory, sameSource]);
  useLayoutEffect(() => {
    const stable = !hold && retainLastStable && scopeKey !== null && evaluationIsCurrent &&
      evaluationRevision === compiledDocumentRevision && evaluationRequestRevision !== undefined
      ? { scopeKey, evaluationRevision, evaluationRequestRevision, inputs: current, evaluation }
      : lastStable;
    canvasPresentationByInstance.set(instanceKey, {
      stable,
      scopeKey,
      ...(shapeHistory ? { shapes: shapeHistory, occurrenceSource: localSource, occurrenceFrame } : {})
    });
  }, [
    compiledDocumentRevision, current, evaluation, evaluationRevision, evaluationRequestRevision,
    hold, instanceKey, evaluationIsCurrent, lastStable, localSource, occurrenceFrame, retainLastStable, scopeKey, shapeHistory
  ]);

  return { ...resolved, retainedErrorGeometry: occurrenceFrame?.retained ?? NO_ERROR_SHAPES };
};
