import type { ElementId } from "../types/geometry";
import type { CanvasIdentityKind } from "./canvasDrawOrder";
import type { BezierHandleOverlay, CanvasIdentityCandidate } from "./DrawingCanvasTypes";

/** An ordinary overlap option is a specific runtime owner and, when present,
 * a separately addressable handle. Display names, qualified paths and screen
 * position describe the option but cannot authorize it. */
export type CanvasOverlapRowIdentity = Readonly<{
  elementId: ElementId;
  kind: CanvasIdentityKind;
  handle: Readonly<{ id: string; curveId: ElementId; role: BezierHandleOverlay["role"]; intermediatePointId: string | null }> | null;
}>;

export const canvasOverlapRowIdentity = (candidate: CanvasIdentityCandidate): CanvasOverlapRowIdentity => ({
  elementId: candidate.elementId,
  kind: candidate.kind,
  handle: candidate.bezierHandle ? {
    id: candidate.bezierHandle.id,
    curveId: candidate.bezierHandle.curveId,
    role: candidate.bezierHandle.role,
    intermediatePointId: candidate.bezierHandle.intermediatePointId ?? null
  } : null
});

export const canvasOverlapRowId = (identity: CanvasOverlapRowIdentity): string =>
  identity.handle?.id ?? identity.elementId;

export const CANVAS_ORDINARY_OVERLAP_ROW_PREFIX = "canvas-overlap-candidate";
export const canvasOverlapOptionDomId = (identity: CanvasOverlapRowIdentity): string =>
  `${CANVAS_ORDINARY_OVERLAP_ROW_PREFIX}-${canvasOverlapRowId(identity)}`;

export const sameCanvasOverlapRowIdentity = (left: CanvasOverlapRowIdentity, right: CanvasOverlapRowIdentity): boolean =>
  left.elementId === right.elementId && left.kind === right.kind &&
  (left.handle === null ? right.handle === null : right.handle !== null &&
    left.handle.id === right.handle.id && left.handle.curveId === right.handle.curveId &&
    left.handle.role === right.handle.role && left.handle.intermediatePointId === right.handle.intermediatePointId);

export const sameOrderedCanvasOverlapCandidates = (
  left: readonly CanvasIdentityCandidate[], right: readonly CanvasIdentityCandidate[]
): boolean => left.length === right.length && left.every((candidate, index) =>
  sameCanvasOverlapRowIdentity(canvasOverlapRowIdentity(candidate), canvasOverlapRowIdentity(right[index]!)));

/** The hit engine has already deduplicated identical body hits. If a new
 * candidate producer violates row identity uniqueness, do not present an
 * ambiguous option or preview an arbitrary owner. */
export const canvasOverlapRowsAreUnambiguous = (candidates: readonly CanvasIdentityCandidate[]): boolean => {
  const seen = new Set<string>();
  for (const candidate of candidates) {
    const identity = canvasOverlapRowIdentity(candidate);
    const rowId = canvasOverlapRowId(identity);
    if (!identity.elementId || !rowId || seen.has(rowId)) return false;
    const handle = identity.handle;
    if (handle) {
      const intermediate = handle.role === "intermediateIncoming" || handle.role === "intermediateOutgoing";
      if (handle.curveId !== identity.elementId || identity.kind !== "bezierCurve" ||
          (intermediate ? !handle.intermediatePointId : handle.intermediatePointId !== null)) return false;
    }
    seen.add(rowId);
  }
  return true;
};

export const canvasOverlapCandidateAt = (
  candidates: readonly CanvasIdentityCandidate[],
  index: number,
  expected: CanvasOverlapRowIdentity
): CanvasIdentityCandidate | null => {
  if (!Number.isInteger(index) || index < 0 || index >= candidates.length) return null;
  const candidate = candidates[index]!;
  return sameCanvasOverlapRowIdentity(canvasOverlapRowIdentity(candidate), expected) ? candidate : null;
};
