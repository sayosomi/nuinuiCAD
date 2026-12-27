import { authoredDrawingOrderById, compareAuthoredDrawingOrder } from "../geometry/authoredDrawingOrder";
import { runtimeOnlyElementTypes, type CadElement, type ElementId, type EvaluationResult } from "../types/geometry";

export type CanvasPaintOrder = {
  ids: readonly ElementId[];
  rankById: ReadonlyMap<ElementId, number>;
};

/** Resolve a frame's paint order once. A drawable with unproved authored
 * provenance is not assigned a made-up kind/evaluation-order position. */
export const canvasAuthoredPaintOrder = (
  elements: readonly CadElement[], evaluation: EvaluationResult
): CanvasPaintOrder => {
  const keys = authoredDrawingOrderById(elements, evaluation.forGroupGeneratedRows ?? []);
  const drawableIds = new Set<ElementId>();
  for (const geometry of evaluation.computedGeometry.values()) {
    if (!evaluation.calculationOnlyElementIds?.has(geometry.elementId) && geometry.kind !== "point" && geometry.kind !== "image") drawableIds.add(geometry.elementId);
  }
  for (const id of evaluation.mirrorCopyPreviews?.keys() ?? []) if(!evaluation.calculationOnlyElementIds?.has(id)) drawableIds.add(id);
  const authored = [...drawableIds].flatMap(id => {
    const key = keys.get(id);
    return key?.every(Number.isFinite) ? [{ id, key }] : [];
  }).sort((a, b) => compareAuthoredDrawingOrder(a.key, b.key));
  const ids = authored.map(item => item.id);
  return { ids, rankById: new Map(ids.map((id, rank) => [id, rank])) };
};

/** Actual overlay input order; point marker and auxiliary hit priority use
 * evaluator array order, unlike the authored stroke/fill paint order. */
export const canvasOverlayGeometries=(elements:readonly CadElement[],geometry:EvaluationResult["computedGeometry"])=>{
  const elementById=new Map(elements.map(element=>[element.id,element]));
  return [...geometry.values()].filter(geometry=>{
    const element=elementById.get(geometry.elementId);
    return !element||!runtimeOnlyElementTypes.has(element.type);
  });
};

export const CANVAS_AUXILIARY_HIT_ORDER = [
  "image",
  "line",
  "polyline",
  "arcLine",
  "bezierCurve",
  "offsetLine",
  "joinedPath",
  "text",
  "point"
] as const;

export type CanvasIdentityKind = (typeof CANVAS_AUXILIARY_HIT_ORDER)[number];

export const canvasAuxiliaryHitRank = (kind: CanvasIdentityKind): number =>
  CANVAS_AUXILIARY_HIT_ORDER.indexOf(kind);

/** Legacy hit priority for auxiliary tools, never a normal paint order. */
export const compareCanvasAuxiliaryHitOrder = (
  a: { kind: CanvasIdentityKind; arrayIndex: number },
  b: { kind: CanvasIdentityKind; arrayIndex: number }
): number =>
  canvasAuxiliaryHitRank(b.kind) - canvasAuxiliaryHitRank(a.kind) || b.arrayIndex - a.arrayIndex;
