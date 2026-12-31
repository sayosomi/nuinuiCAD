import type { CanvasHoverIdentityPopup, CanvasHoverIdentityState } from "./DrawingCanvasTypes";

export function hoverPopupFor(state: CanvasHoverIdentityState, primary: string | null,
  pointNames: boolean, geometryNames: boolean): CanvasHoverIdentityPopup | null {
  if (!state || state.candidates.length < 2) return null;
  const candidates = state.candidates.filter(candidate =>
    candidate.elementId !== primary && !(candidate.kind === "point" ? pointNames : geometryNames));
  return candidates.length ? { pointer: state.pointer, candidates } : null;
}
