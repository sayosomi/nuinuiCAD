import { descendantIdsForGroup, isGroupElement } from "@nuinuicad/nui-language";
import type {
  CadElement,
  ElementId,
  EvaluationResult,
} from "../types/geometry";
import { evaluationWithCanvasPresentationVisibility } from "./canvasDrawingBounds";
import type { CanvasDrawingBounds } from "./canvasDrawingBounds";
import { containerCanvasGeometry } from "./containerCanvasGeometry";
import type { CanvasLayerPresentation } from "../model/canvasLayerPresentation";

export type GroupCanvasGeometry = {
  groupId: ElementId;
  descendantIds: readonly ElementId[];
  renderableDescendantIds: readonly ElementId[];
  bounds: CanvasDrawingBounds | null;
};

type GroupCanvasGeometryInput = {
  groupId: ElementId;
  elements: readonly CadElement[];
  evaluation: EvaluationResult;
  canvasLayerPresentation?: CanvasLayerPresentation;
};

/** Resolve exact-current Canvas geometry for one authored group-like container. */
export const groupCanvasGeometry = ({
  groupId,
  elements,
  evaluation,
  canvasLayerPresentation
}: GroupCanvasGeometryInput): GroupCanvasGeometry | null => {
  const group = elements.find((element) => element.id === groupId);
  if (!group || !isGroupElement(group)) return null;
  const presentationEvaluation = evaluationWithCanvasPresentationVisibility({
    elements,
    evaluation,
    canvasLayerPresentation
  });

  return {
    groupId,
    ...containerCanvasGeometry({
      descendantIds: descendantIdsForGroup([...elements], groupId),
      elements,
      evaluation: presentationEvaluation,
    })
  };
};
