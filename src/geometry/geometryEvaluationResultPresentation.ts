import { geometryValueOccurrenceKey, type GeometryValueOccurrence } from "@nuinuicad/nui-language";
import type { EvaluationResult } from "./evaluationTypes";

type PointResultRow =
  | { field: "coordinates"; value: readonly [number, number] }
  | { field: "x" | "y"; value: number };

const maximumErrors = 20_000;

const pointRows = (x: number, y: number): readonly PointResultRow[] => [
  { field: "coordinates", value: [x, y] }, { field: "x", value: x }, { field: "y", value: y }
];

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
  return pointRows(point.x, point.y);
};

const isExactRootOccurrence = (occurrence: GeometryValueOccurrence, sourceStatementId: string): boolean =>
  occurrence.sourceStatementId === sourceStatementId && occurrence.instancePath.length === 0 &&
  occurrence.mappedMemberIndex === undefined && occurrence.runtimeGeneration === undefined;

export const immutablePointEvaluationResultRows = (
  evaluation: EvaluationResult, occurrence: GeometryValueOccurrence
): readonly PointResultRow[] | null => {
  const id = occurrence.sourceStatementId;
  if (!id || !isExactRootOccurrence(occurrence, id)) return null;
  const entry = evaluation.computedGeometryValues?.get(geometryValueOccurrenceKey(occurrence));
  if (!entry || !isExactRootOccurrence(entry.occurrence, id) || entry.value.kind !== "point" ||
      !Number.isFinite(entry.value.x) || !Number.isFinite(entry.value.y)) return null;
  const errors = evaluation.geometryValueErrors;
  if (errors && (errors.length > maximumErrors || errors.some(error => isExactRootOccurrence(error.occurrence, id)))) return null;
  return pointRows(entry.value.x, entry.value.y);
};
