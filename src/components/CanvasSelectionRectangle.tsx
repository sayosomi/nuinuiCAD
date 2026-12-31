import type { CanvasRectangleMembershipMode, ScreenSelectionRectangle } from "./canvasRectangleSelection";

export const CanvasSelectionRectangle = (rectangleSelection: {
  rectangle: ScreenSelectionRectangle;
  mode: CanvasRectangleMembershipMode;
}) => (
  <rect
    className="canvas-rectangle-selection"
    data-canvas-rectangle-selection={rectangleSelection.mode}
    x={rectangleSelection.rectangle.left}
    y={rectangleSelection.rectangle.top}
    width={rectangleSelection.rectangle.right - rectangleSelection.rectangle.left}
    height={rectangleSelection.rectangle.bottom - rectangleSelection.rectangle.top}
    fill="var(--canvas-selection)"
    fillOpacity={0.12}
    stroke="var(--canvas-selection)"
    strokeWidth={1.5}
    strokeDasharray={rectangleSelection.mode === "crossing" ? "6 4" : undefined}
    vectorEffect="non-scaling-stroke"
    style={{ pointerEvents: "none" }}
  />
);
