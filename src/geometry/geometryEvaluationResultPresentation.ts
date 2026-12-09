import type { EvaluationResult } from "./evaluationTypes";

type PointResultRow =
  | { field: "coordinates"; value: readonly [number, number] }
  | { field: "x" | "y"; value: number };

const maximumErrors = 20_000;

/** Only the current canonical publication can answer a point-declaration request. */
export const pointEvaluationResultRows = (
  evaluation: EvaluationResult, elementId: string
): readonly PointResultRow[] | null => {
  const point = evaluation.computedGeometry.get(elementId);
  if (point?.kind !== "point" || point.elementId !== elementId ||
      !Number.isFinite(point.x) || !Number.isFinite(point.y) ||
      !evaluation.evaluatedElementIds?.has(elementId) ||
      !evaluation.effectiveEnabledElementIds?.has(elementId) ||
      !evaluation.conditionInactiveElementIds || evaluation.conditionInactiveElementIds.has(elementId) ||
      evaluation.errors.length > maximumErrors || evaluation.errors.some(error => error.elementId === elementId)) {
    return null;
  }
  return [
    { field: "coordinates", value: [point.x, point.y] },
    { field: "x", value: point.x },
    { field: "y", value: point.y }
  ];
};
