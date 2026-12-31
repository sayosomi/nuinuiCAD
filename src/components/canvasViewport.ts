import { snapWorldPointToGrid, type CanvasGridPoint } from "./canvasGrid";
import {
  screenToWorld,
  worldToScreen,
  type Viewport,
  type ViewportSize
} from "../geometry/viewport";

export type { ViewportSize } from "../geometry/viewport";

export type PointDragAxis = "horizontal" | "vertical";

export { screenToWorld, worldToScreen };

export const visibleWorldBounds = (size: ViewportSize, viewport: Viewport) => ({
  minX: (0 - size.width / 2 - viewport.panX) / viewport.zoom,
  maxX: (size.width - size.width / 2 - viewport.panX) / viewport.zoom,
  minY: (size.height / 2 + viewport.panY - size.height) / viewport.zoom,
  maxY: (size.height / 2 + viewport.panY) / viewport.zoom
});

export const visibleGridStep = (
  zoom: number,
  {
    gridStep,
    majorGridMultiplier,
    minGridSpacingPx
  }: {
    gridStep: number;
    majorGridMultiplier: number;
    minGridSpacingPx: number;
  }
) => {
  let step = gridStep;
  const growthFactor = Number.isFinite(majorGridMultiplier)
    ? Math.max(majorGridMultiplier, 2)
    : 2;
  while (step * zoom < minGridSpacingPx) {
    const nextStep = step * growthFactor;
    if (!Number.isFinite(nextStep) || nextStep <= step) break;
    step = nextStep;
  }
  return step;
};

export const pointDragAxisForScreenDelta = ({
  screenDx,
  screenDy,
  shiftKey
}: {
  screenDx: number;
  screenDy: number;
  shiftKey: boolean;
}): PointDragAxis | null => {
  if (!shiftKey) return null;
  return Math.abs(screenDx) >= Math.abs(screenDy) ? "horizontal" : "vertical";
};

export const constrainedWorldDelta = ({
  screenDx,
  screenDy,
  zoom,
  shiftKey
}: {
  screenDx: number;
  screenDy: number;
  zoom: number;
  shiftKey: boolean;
}) => {
  const axis = pointDragAxisForScreenDelta({ screenDx, screenDy, shiftKey });
  return {
    dx: axis === "vertical" ? 0 : screenDx / zoom,
    dy: axis === "horizontal" ? 0 : -screenDy / zoom
  };
};

export const pointDragDeltaForScreenDisplacement = ({
  originWorldPoint,
  screenDx,
  screenDy,
  zoom,
  shiftKey,
  snapEnabled,
  spacingMm
}: {
  originWorldPoint: CanvasGridPoint | null;
  screenDx: number;
  screenDy: number;
  zoom: number;
  shiftKey: boolean;
  snapEnabled: boolean;
  spacingMm: number;
}) => {
  const rawDelta = constrainedWorldDelta({ screenDx, screenDy, zoom, shiftKey });
  if (!snapEnabled || !originWorldPoint) return rawDelta;

  const axis = pointDragAxisForScreenDelta({ screenDx, screenDy, shiftKey });
  const snappedTarget = snapWorldPointToGrid({
    x: originWorldPoint.x + rawDelta.dx,
    y: originWorldPoint.y + rawDelta.dy
  }, spacingMm);
  if (axis === "horizontal") snappedTarget.y = originWorldPoint.y;
  if (axis === "vertical") snappedTarget.x = originWorldPoint.x;
  return {
    dx: snappedTarget.x - originWorldPoint.x,
    dy: snappedTarget.y - originWorldPoint.y
  };
};
