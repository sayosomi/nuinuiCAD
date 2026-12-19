import type { ComputedGeometryValueLine } from "../geometry/evaluationTypes";
import { worldToScreen } from "../geometry/viewport";

export const ImmutableLineRevealOverlay = ({ line, size, viewport }: {
  line: ComputedGeometryValueLine;
  size: Parameters<typeof worldToScreen>[1];
  viewport: Parameters<typeof worldToScreen>[2];
}) => {
  const a = worldToScreen(line.start, size, viewport);
  const b = worldToScreen(line.end, size, viewport);
  return <svg aria-hidden="true" data-immutable-line-reveal="true"
    style={{ position: "absolute", inset: 0, pointerEvents: "none", overflow: "hidden" }}
    width={size.width} height={size.height}>
    <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="var(--vscode-focusBorder, #d28747)"
      strokeWidth={3} strokeDasharray="7 4" strokeLinecap="round" />
  </svg>;
};
