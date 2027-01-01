import type { CanvasGeometry, CanvasPosition, SourceOutput } from "@nuinuicad/sdk/development";
import { sameReferenceOccurrence } from "../../packages/pattern-runtime/src/reference-pick";
import { fitCanvasViewportToBounds } from "../geometry/canvasViewportFit";
import type { CanvasDrawingBounds } from "../geometry/canvasDrawingBounds";
import type { Viewport, ViewportSize } from "../geometry/viewport";

export type PickCandidate = { selected: SourceOutput; expressions: readonly string[] };
export type PickChoice = { index: number; option: number; id: string; name: string; expression: string };
export type PickMenu = {
  choices: PickChoice[];
  anchor: CanvasPosition;
  active: number;
  remainder: number;
};
export type PickShape = { id: string } & ({ point: CanvasPosition } | { points: string });

export function choicesByElement(items: readonly PickCandidate[]) {
  const byId = new Map<string, PickChoice[]>();
  items.forEach(({ selected, expressions }, index) => {
    const id = JSON.stringify(selected.path);
    byId.set(id, expressions.map((expression, option) => ({ index, option, id, name: selected.path.join("."), expression })));
  });
  return byId;
}

// Geometry and the accepted output ledger must identify the same occurrence.
// Multiple spellings for one occurrence remain choices in the Canvas menu.
export function referencePickOutputs(
  geometry: readonly CanvasGeometry[], outputs: readonly SourceOutput[], kind: "point" | "path"
) {
  const byPath = new Map<string, SourceOutput | null>();
  for (const output of outputs) {
    const key = JSON.stringify(output.path);
    const previous = byPath.get(key);
    if (previous === undefined) byPath.set(key, output);
    else if (previous && !sameReferenceOccurrence(previous, output)) byPath.set(key, null);
  }
  return geometry.flatMap(item => {
    if ((kind === "point") !== (item.kind === "point")) return [];
    const output = byPath.get(JSON.stringify(item.path));
    return output ? [output] : [];
  });
}

export function acceptedPickCandidates(requested: readonly SourceOutput[], candidates: readonly PickCandidate[]) {
  const byPath = new Map(requested.map(output => [JSON.stringify(output.path), output]));
  return candidates.filter(candidate => {
    const output = byPath.get(JSON.stringify(candidate?.selected?.path));
    return output && Array.isArray(candidate.selected.frames) && sameReferenceOccurrence(output, candidate.selected)
      && Array.isArray(candidate.expressions) && candidate.expressions.length > 0
      && candidate.expressions.every(value => typeof value === "string" && value.length > 0);
  });
}

// A fitted drawing may put its top point directly under the mode bar or
// floating ribbons. Leave a manually panned/zoomed drawing entirely alone.
export function fitPickViewport(
  bounds: CanvasDrawingBounds, size: ViewportSize, current: Viewport, top: number, force = false, lastFit?: Viewport
): Viewport | undefined {
  if (top <= 0 || size.height <= top) return;
  const fit = (height: number) => fitCanvasViewportToBounds({
    bounds, size: { width: size.width, height }, currentZoom: current.zoom
  });
  if (!force) {
    // Editing geometry leaves the previous fit in place. A new pan,
    // zoom or reveal creates a different viewport and owns that view.
    if (lastFit) {
      if (current !== lastFit) return;
    } else {
      const normal = fit(size.height);
      if (!normal || normal.zoom !== current.zoom || normal.panX !== current.panX || normal.panY !== current.panY) return;
    }
    if (size.height / 2 + current.panY - bounds.maxY * current.zoom > top) return;
  }
  const next = fit(size.height - top);
  if (next) return { ...next, panY: next.panY + top / 2 };
}

// A point and several path endpoints can have exactly the same label
// anchor. Paint only one caption there. All occurrences remain hit-testable.
export function pickPointLabels<T extends { id: string; name: string; screen: CanvasPosition }>(
  points: readonly T[], selected: string | null
): T[] {
  const labels = new Map<string, T>();
  for (const point of points) {
    const key = JSON.stringify([point.screen.x, point.screen.y]);
    const other = labels.get(key);
    if (!other || point.id === selected || (other.id !== selected && point.name.length < other.name.length)) {
      labels.set(key, point);
    }
  }
  return [...labels.values()];
}
