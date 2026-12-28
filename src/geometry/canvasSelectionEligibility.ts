import { isGroupElement } from "@nuinuicad/nui-language";
import type { ModuleMaterialization } from "@nuinuicad/nui-language";
import type {
  CadElement,
  ElementId,
  EvaluationResult,
} from "../types/geometry";
import { canvasDrawablePresentationElementIds, canvasPresentationEligibleElementIds } from "./canvasDrawingBounds";
import { groupCanvasGeometry } from "./groupCanvasGeometry";
import { moduleInstanceCanvasGeometry } from "./moduleInstanceCanvasGeometry";
import type { CanvasLayerPresentation } from "../model/canvasLayerPresentation";

/**
 * Resolves the current Canvas identities that may be selected explicitly.
 * Ordinary drawable elements use the normal presentation boundary. Concrete
 * authored group-like containers additionally qualify when their shared group
 * presentation geometry has a renderable descendant and safe aggregate bounds.
 * Concrete Module instances qualify when their materialized descendant set
 * contains at least one current drawable presentation (authored or generated).
 *
 * Module instances are identities only: this set does not create overlay or
 * hit-test geometry for them.
 */
export const canvasSelectionEligibleElementIds = ({
  elements,
  evaluation,
  moduleMaterialization,
  showCanvasPoints,
  canvasLayerPresentation
}: {
  elements: readonly CadElement[];
  evaluation: EvaluationResult;
  moduleMaterialization?: Pick<ModuleMaterialization, "instanceBaseGeometrySnapshots">;
  showCanvasPoints: boolean;
  canvasLayerPresentation?: CanvasLayerPresentation;
}): Set<ElementId> => {
  const ordinaryIds = canvasPresentationEligibleElementIds({
    elements,
    evaluation,
    showCanvasPoints,
    canvasLayerPresentation
  });
  const eligibleIds = new Set(ordinaryIds);
  for (const element of elements) {
    if (!isGroupElement(element)) continue;
    const geometry = groupCanvasGeometry({
      groupId: element.id,
      elements,
      evaluation,
      canvasLayerPresentation
    });
    if (geometry?.renderableDescendantIds.length && geometry.bounds) {
      eligibleIds.add(element.id);
    }
  }

  if (!moduleMaterialization) return eligibleIds;
  // Generated occurrences can qualify a container without entering the
  // authored selection set. The shared drawable projection also respects
  // Points, layer, activity, and current evaluated geometry.
  const presentedIds = evaluation.forGroupGeneratedRows?.length
    ? canvasDrawablePresentationElementIds({ elements, evaluation, showCanvasPoints, canvasLayerPresentation })
    : ordinaryIds;
  if (presentedIds.size === 0) return eligibleIds;

  const moduleInstanceIds = elements
    .filter((element) => element.type === "moduleInstance")
    .map((element) => element.id);
  for (const instanceId of moduleInstanceIds) {
    const geometry = moduleInstanceCanvasGeometry({
      instanceId,
      elements,
      evaluation,
      moduleMaterialization,
      canvasLayerPresentation
    });
    if (geometry?.descendantIds.some((descendantId) => presentedIds.has(descendantId))) {
      eligibleIds.add(instanceId);
    }
  }

  return eligibleIds;
};
