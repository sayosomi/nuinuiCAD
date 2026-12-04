import type { ViewportSize } from "./canvasViewport";
import type { ScreenPoint } from "./DrawingCanvasHitTest";

export const CANVAS_POPUP_OFFSET_PX = 12;
export const CANVAS_POPUP_MARGIN_PX = 8;
export const CANVAS_POPUP_MAX_HEIGHT_PX = 420;

export type CanvasPopupSize = {
  width: number;
  height: number;
};

export type CanvasPopupPlacement = {
  left: number;
  top: number;
};

export type CanvasPopupVisibleBounds = {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
};

const clamp = (value: number, minimum: number, maximum: number) =>
  Math.min(Math.max(value, minimum), Math.max(minimum, maximum));

/** Return the popup's visible region in full Canvas viewport coordinates. */
export const canvasPopupVisibleBounds = (
  viewport: ViewportSize,
  visibleTopInset = 0,
  margin = CANVAS_POPUP_MARGIN_PX
): CanvasPopupVisibleBounds => {
  const width = Math.max(0, Number.isFinite(viewport.width) ? viewport.width : 0);
  const height = Math.max(0, Number.isFinite(viewport.height) ? viewport.height : 0);
  const safeMargin = Math.max(0, Number.isFinite(margin) ? margin : 0);
  const topInset = Math.max(0, Number.isFinite(visibleTopInset) ? visibleTopInset : 0);
  const left = Math.min(safeMargin, width);
  const rightEdge = width - safeMargin;
  const right = rightEdge >= left ? rightEdge : left;
  const requestedTop = topInset + safeMargin;
  const bottomEdge = height - safeMargin;
  const top = bottomEdge >= requestedTop
    ? requestedTop
    : Math.min(requestedTop, height);
  const bottom = bottomEdge >= requestedTop ? bottomEdge : top;
  return {
    left,
    right,
    top,
    bottom,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top)
  };
};

/** Place a Canvas popup from a pointer, flipping before clamping to the viewport. */
export const placeCanvasPopup = (
  pointer: ScreenPoint,
  popup: CanvasPopupSize,
  viewport: ViewportSize,
  offset = CANVAS_POPUP_OFFSET_PX,
  margin = CANVAS_POPUP_MARGIN_PX,
  visibleTopInset?: number
): CanvasPopupPlacement => {
  const width = Math.max(0, Number.isFinite(popup.width) ? popup.width : 0);
  const height = Math.max(0, Number.isFinite(popup.height) ? popup.height : 0);
  const viewportWidth = Math.max(0, Number.isFinite(viewport.width) ? viewport.width : 0);
  const viewportHeight = Math.max(0, Number.isFinite(viewport.height) ? viewport.height : 0);
  const safePointer = {
    x: Number.isFinite(pointer.x) ? pointer.x : 0,
    y: Number.isFinite(pointer.y) ? pointer.y : 0
  };
  if (visibleTopInset !== undefined) {
    const bounds = canvasPopupVisibleBounds(viewport, visibleTopInset, margin);
    const constrainedWidth = Math.min(width, bounds.width);
    const constrainedHeight = Math.min(height, bounds.height);
    const right = safePointer.x + offset;
    const down = safePointer.y + offset;
    const leftFlipped = safePointer.x - offset - constrainedWidth;
    const topFlipped = safePointer.y - offset - constrainedHeight;
    const rightFits = right + constrainedWidth <= bounds.right;
    const downFits = down + constrainedHeight <= bounds.bottom;
    const preferredLeft = rightFits ? right : leftFlipped;
    const preferredTop = downFits ? down : topFlipped;
    return {
      left: clamp(preferredLeft, bounds.left, bounds.right - constrainedWidth),
      top: clamp(preferredTop, bounds.top, bounds.bottom - constrainedHeight)
    };
  }
  const right = safePointer.x + offset;
  const down = safePointer.y + offset;
  const leftFlipped = safePointer.x - offset - width;
  const topFlipped = safePointer.y - offset - height;
  const rightFits = right + width <= viewportWidth - margin;
  const downFits = down + height <= viewportHeight - margin;
  const preferredLeft = rightFits ? right : leftFlipped;
  const preferredTop = downFits ? down : topFlipped;
  const maxLeft = viewportWidth - width - margin;
  const maxTop = viewportHeight - height - margin;
  return {
    left: clamp(preferredLeft, margin, maxLeft),
    top: clamp(preferredTop, margin, maxTop)
  };
};
