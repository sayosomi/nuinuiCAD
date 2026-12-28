import type { ModuleMaterialization } from "@nuinuicad/nui-language";
import { groupCanvasGeometry } from "../geometry/groupCanvasGeometry";
import { moduleInstanceCanvasGeometry } from "../geometry/moduleInstanceCanvasGeometry";
import { isGroupElement } from "@nuinuicad/nui-language";
import type { CanvasLayerPresentation } from "../model/canvasLayerPresentation";
import type { CanvasViewport } from "../state/cadUiStore";
import type { CadElement, ElementId, EvaluationResult } from "../types/geometry";
import { worldToScreen, type ViewportSize } from "./canvasViewport";

export type ModuleInstanceSelectionFrameOverlay = {
  /** Container identity. The legacy field name is retained for the existing CanvasOverlay boundary. */
  instanceId: ElementId;
  name: string;
  left: number;
  top: number;
  width: number;
  height: number;
};

const FRAME_PADDING_PX = 8;

/** Exact same fixed-pixel padding for selected and read-only Reveal frames. */
export const containerScreenFrame = (
  bounds:import("../geometry/canvasDrawingBounds").CanvasDrawingBounds,
  viewportSize:ViewportSize,canvasViewport:CanvasViewport
) => {
  const {minX,minY,maxX,maxY}=bounds;
  const corners=[
    worldToScreen({x:minX,y:minY},viewportSize,canvasViewport),
    worldToScreen({x:maxX,y:maxY},viewportSize,canvasViewport)
  ];
  const left=Math.min(...corners.map(p=>p.x))-FRAME_PADDING_PX;
  const right=Math.max(...corners.map(p=>p.x))+FRAME_PADDING_PX;
  const top=Math.min(...corners.map(p=>p.y))-FRAME_PADDING_PX;
  const bottom=Math.max(...corners.map(p=>p.y))+FRAME_PADDING_PX;
  return{left,top,width:right-left,height:bottom-top};
};


/**
 * Shared selection-frame presentation for Module instances and authored group-like
 * containers. Structural ownership stays in each container geometry resolver; this
 * helper only turns trustworthy world bounds into the established screen-space frame.
 */
export const moduleInstanceSelectionFrameOverlays = ({
  selectedElementIds,
  elements,
  evaluation,
  moduleMaterialization,
  canvasLayerPresentation,showCanvasPoints,
  viewportSize,
  canvasViewport
}: {
  selectedElementIds: readonly ElementId[];
  elements: readonly CadElement[];
  evaluation: EvaluationResult;
  moduleMaterialization?: Pick<ModuleMaterialization, "instanceBaseGeometrySnapshots">;
  canvasLayerPresentation?: CanvasLayerPresentation;
  showCanvasPoints?:boolean;
  viewportSize: ViewportSize;
  canvasViewport: CanvasViewport;
}): ModuleInstanceSelectionFrameOverlay[] => {
  const elementById = new Map(elements.map((element) => [element.id, element]));

  return selectedElementIds.flatMap((containerId) => {
    const element = elementById.get(containerId);
    if (!element) return [];
    const geometry = element.type === "moduleInstance"
      ? moduleInstanceCanvasGeometry({
          instanceId: containerId,
          elements,
          evaluation,
          moduleMaterialization,
          canvasLayerPresentation,showCanvasPoints,
        })
      : isGroupElement(element)
        ? groupCanvasGeometry({
            groupId: containerId,
            elements,
            evaluation,
            canvasLayerPresentation,
          })
        : null;
    if (!geometry?.bounds || geometry.renderableDescendantIds.length === 0) return [];

    return [{instanceId:containerId,name:element.name,...containerScreenFrame(geometry.bounds,viewportSize,canvasViewport)}];
  });
};
