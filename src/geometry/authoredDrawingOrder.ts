import type { CadElement, ElementId, ForGroupGeneratedRow } from "../types/geometry";

export type AuthoredDrawingOrder = readonly number[];

/** Output/Canvas order is authored placement, not dependency/evaluation order.
 * Each generated occurrence sorts at its loop's position, then by ordinal,
 * then by authored child position; nested occurrences repeat that relation.
 */
export const authoredDrawingOrderById = (
  authoredElements: readonly Pick<CadElement, "id">[],
  generatedRows: readonly Pick<ForGroupGeneratedRow, "generatedElementId" | "occurrencePath" | "templateElementId">[]
): ReadonlyMap<ElementId, AuthoredDrawingOrder> => {
  const sourceIndex = new Map(authoredElements.map((element, index) => [element.id, index]));
  const drawingOrderById = new Map<ElementId, AuthoredDrawingOrder>(
    [...sourceIndex].map(([id, index]) => [id, [index]])
  );
  for (const row of generatedRows) {
    drawingOrderById.set(row.generatedElementId, [
      ...row.occurrencePath.flatMap(step => [sourceIndex.get(step.templateForGroupId) ?? Infinity, step.iterationIndex]),
      sourceIndex.get(row.templateElementId) ?? Infinity
    ]);
  }
  return drawingOrderById;
};

export const compareAuthoredDrawingOrder = (left: AuthoredDrawingOrder, right: AuthoredDrawingOrder): number => {
  for (let index = 0; index < Math.min(left.length, right.length); index += 1) {
    if (left[index] !== right[index]) return left[index] - right[index];
  }
  return left.length - right.length;
};
