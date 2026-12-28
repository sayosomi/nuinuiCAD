import type { ModuleMaterialization } from "@nuinuicad/nui-language";
import type {
  CadElement,
  ElementId,
  EvaluationResult,
} from "../types/geometry";
import type { CanvasDrawingBounds } from "./canvasDrawingBounds";
import { canvasDrawablePresentationElementIds,evaluationWithCanvasPresentationVisibility } from "./canvasDrawingBounds";
import { containerCanvasGeometry } from "./containerCanvasGeometry";
import type { CanvasLayerPresentation } from "../model/canvasLayerPresentation";

export type ModuleInstanceCanvasGeometry = {
  instanceId: ElementId;
  descendantIds: readonly ElementId[];
  renderableDescendantIds: readonly ElementId[];
  bounds: CanvasDrawingBounds | null;
};

type ModuleInstanceCanvasGeometryInput = {
  instanceId: ElementId;
  elements: readonly CadElement[];
  evaluation: EvaluationResult;
  moduleMaterialization?: Pick<ModuleMaterialization, "instanceBaseGeometrySnapshots">;
  canvasLayerPresentation?: CanvasLayerPresentation;
  /** Frame/Fit only: use the actual current drawable presentation, including Points. */
  showCanvasPoints?:boolean;
};

/**
 * Resolve the exact-current Canvas geometry owned by one concrete Module instance.
 * Recursive membership comes from the evaluator-owned materialization snapshot;
 * shared visibility/generated-row/bounds semantics live in containerCanvasGeometry.
 */
export const moduleInstanceCanvasGeometry = ({
  instanceId,
  elements,
  evaluation,
  moduleMaterialization,
  canvasLayerPresentation,showCanvasPoints
}: ModuleInstanceCanvasGeometryInput): ModuleInstanceCanvasGeometry | null => {
  const snapshot = moduleMaterialization?.instanceBaseGeometrySnapshots.find(
    (candidate) => candidate.instanceId === instanceId
  );
  if (!snapshot) return null;
  const presentationEvaluation = showCanvasPoints!==undefined?{
    ...evaluation,effectiveVisibleElementIds:canvasDrawablePresentationElementIds({elements,evaluation,canvasLayerPresentation,showCanvasPoints})
  }:evaluationWithCanvasPresentationVisibility({
    elements,
    evaluation,
    canvasLayerPresentation
  });

  return {
    instanceId,
    ...containerCanvasGeometry({
      descendantIds: snapshot.descendantIds,
      elements,
      evaluation: presentationEvaluation,
    })
  };
};
