import { mixedPolarDragLocus, type MixedPolarDragConstraint } from "../model/mixedPolarDrag";
import { canvasThemeCssVariables, type CanvasTheme } from "./canvasTheme";
import { worldToScreen, type ViewportSize } from "./canvasViewport";
import type { CanvasViewport } from "../state/cadUiStore";

type MixedPolarDragGuideProps = {
  constraint: MixedPolarDragConstraint;
  viewportSize: ViewportSize;
  viewport: CanvasViewport;
  canvasTheme: CanvasTheme;
};

/** Display the allowed trajectory, without changing hit tests or selection. */
export const MixedPolarDragGuide = ({ constraint, viewportSize, viewport, canvasTheme }: MixedPolarDragGuideProps) => {
  const locus = mixedPolarDragLocus(constraint);
  const { width, height } = viewportSize;
  const origin = worldToScreen(locus.origin, viewportSize, viewport);
  if (![origin.x, origin.y, width, height, viewport.zoom].every(Number.isFinite) || viewport.zoom <= 0) return null;
  const reach = Math.hypot(Math.max(Math.abs(origin.x), Math.abs(width - origin.x)),
    Math.max(Math.abs(origin.y), Math.abs(height - origin.y)));
  return (
    <div className="point-drag-axis-lock-feedback" aria-hidden="true"
      style={{ ...canvasThemeCssVariables(canvasTheme), pointerEvents: "none" }}>
      <svg className="point-drag-axis-lock-guides" width={width} height={height}
        viewBox={`0 0 ${width} ${height}`} data-mixed-polar-drag-guide={locus.kind}>
        {locus.kind === "ray" ? (
          <line x1={origin.x} y1={origin.y} x2={origin.x + reach * locus.direction.x}
            y2={origin.y - reach * locus.direction.y} />
        ) : (
          <circle cx={origin.x} cy={origin.y} r={locus.radius * viewport.zoom} fill="none" />
        )}
      </svg>
    </div>
  );
};
