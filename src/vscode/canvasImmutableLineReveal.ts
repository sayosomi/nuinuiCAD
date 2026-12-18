import { geometryValueOccurrenceKey, type GeometryValueOccurrence } from "@nuinuicad/nui-language";
import type { ComputedGeometryValueLine, EvaluationResult } from "../geometry/evaluationTypes";

export const currentImmutableRevealLine = (
  evaluation: EvaluationResult, occurrence: GeometryValueOccurrence
): ComputedGeometryValueLine | null => {
  const key = geometryValueOccurrenceKey(occurrence);
  if (evaluation.geometryValueErrors?.some(error => geometryValueOccurrenceKey(error.occurrence) === key)) return null;
  const entry = evaluation.computedGeometryValues?.get(key);
  if (!entry || geometryValueOccurrenceKey(entry.occurrence) !== key || entry.value.kind !== "line") return null;
  const line = entry.value;
  return [line.start.x, line.start.y, line.end.x, line.end.y, line.length].every(Number.isFinite) ? line : null;
};

export const immutableRevealLineBounds = ({ start, end }: ComputedGeometryValueLine) => ({
  minX: Math.min(start.x, end.x), minY: Math.min(start.y, end.y),
  maxX: Math.max(start.x, end.x), maxY: Math.max(start.y, end.y)
});
