import { hitTestCanvasGeometryAll } from "../components/DrawingCanvasHitTest";
import { canvasAuthoredPaintOrder, canvasOverlayGeometries } from "../components/canvasDrawOrder";
import { projectCanvasFills } from "../components/canvasFillPresentation";
import { equalFinite, isolatedOrderReversals, type OrderReversal } from "../geometry/staticSegmentMoveEvidence";
import type { CanvasLayerPresentation } from "../model/canvasLayerPresentation";
import type { CadElement, ElementId, EvaluationResult } from "../types/geometry";

type CanvasSnapshot = {
  elements: readonly CadElement[];
  evaluation: EvaluationResult;
  layers: CanvasLayerPresentation;
};

type CanvasOrderingPair = OrderReversal<ElementId> & {
  /** Required display rows for the two independent occurrences; source
   * or temporary Layer hiding is not a proof of no potential impact. */
  layers: readonly [string, string];
  fillEligible: readonly [boolean, boolean];
};

type CanvasOrderEvidence = {
  /** Authored paint rank reversals, not guaranteed pixel overlap, hit
   * coverage, nor the current displayed viewport. */
  reversals: CanvasOrderingPair[];
};

/**
 * Called only with the output of the exact runtime equivalence check. The
 * production Canvas owner supplies painter order and fill availability.
 * A reversal certifies order only if both strokes are visible and overlap.
 * It also certifies normal selection priority if both are eligible in the
 * same hit category. It does not assert either condition at a viewport.
 */
export const proveStaticSegmentMoveCanvasRank = (
  before: CanvasSnapshot,
  after: CanvasSnapshot,
  moved: ReadonlySet<ElementId>
): CanvasOrderEvidence | null => {
  if (!moved.size) return null;
  const old = canvasAuthoredPaintOrder(before.elements, before.evaluation);
  const next = canvasAuthoredPaintOrder(after.elements, after.evaluation);
  // The normal hit kernel does not assign an auxiliary rank to an ordinary
  // drawable that lacks authored provenance. Reject such input instead of
  // silently treating omitted geometry as having unchanged order.
  const allRanked = (snapshot: CanvasSnapshot, order: typeof old) =>
    [...snapshot.evaluation.computedGeometry.values()].every(item =>
      item.kind === "point" || item.kind === "image" || order.rankById.has(item.elementId)) &&
    [...snapshot.evaluation.mirrorCopyPreviews?.keys() ?? []].every(id => order.rankById.has(id));
  if (!allRanked(before, old) || !allRanked(after, next)) return null;
  const pointOrder=(snapshot:CanvasSnapshot)=>canvasOverlayGeometries(snapshot.elements,snapshot.evaluation.computedGeometry)
    .filter(row=>row.kind==="point"&&!snapshot.evaluation.calculationOnlyElementIds?.has(row.elementId)).map(row=>row.elementId);
  const oldPoints=pointOrder(before),nextPoints=pointOrder(after);
  const strokeChanges=isolatedOrderReversals(old.ids,next.ids,moved);
  const pointChanges=isolatedOrderReversals(oldPoints,nextPoints,moved);
  if(!strokeChanges||!pointChanges||[...moved].some(id=>
    !(old.rankById.has(id)&&next.rankById.has(id)||oldPoints.includes(id)&&nextPoints.includes(id))))return null;
  const rankChanges=[...strokeChanges,...pointChanges];
  const a = projectCanvasFills(before.evaluation), b = projectCanvasFills(after.evaluation);
  const reversals: CanvasOrderingPair[] = [];
  for (const pair of rankChanges) {
    const ids = [pair.behindBefore, pair.inFrontBefore] as const;
    const [first, second] = ids.map(id => before.layers.layerIdByElementId.get(id));
    if (!first || !second || ids.some(id =>
      before.layers.layerIdByElementId.get(id) !== after.layers.layerIdByElementId.get(id) ||
      before.layers.unmappedModuleDrawableIds.has(id) || after.layers.unmappedModuleDrawableIds.has(id) ||
      !equalFinite(a.get(id), b.get(id))
    )) return null;
    reversals.push({ ...pair, layers: [first, second],
      fillEligible: [a.has(ids[0]), a.has(ids[1])] });
  }
  return { reversals };
};


type NativeCanvasHitInput = Parameters<typeof hitTestCanvasGeometryAll>[0];

/** Confirm which eligible rank flips actually alter selection priority at
 * this renderer-owned CSS point. No hit or no reversal here says nothing
 * about another viewport, cursor, Layer configuration, or ordinary pixels. */
export const proveStaticSegmentMoveSelectionAtPoint = (
  order: CanvasOrderEvidence,
  moved: ReadonlySet<ElementId>,
  before: NativeCanvasHitInput,
  after: NativeCanvasHitInput
): readonly CanvasOrderingPair[] | null => {
  if (!equalFinite(before.screen, after.screen)) return null;
  const ids = (options: NativeCanvasHitInput) =>
    hitTestCanvasGeometryAll(options).map(candidate => candidate.elementId).reverse();
  const observed = isolatedOrderReversals(ids(before), ids(after), moved);
  if (!observed) return null;
  const selection: CanvasOrderingPair[] = [];
  for (const record of observed) {
    const known = order.reversals.find(pair =>
      pair.behindBefore === record.behindBefore && pair.inFrontBefore === record.inFrontBefore);
    if (!known) return null;
    selection.push(known);
  }
  return selection;
};
