import { geometryValueOccurrenceKey, type GeometryValueOccurrence } from "@nuinuicad/nui-language";
import type { PointAnchor, GeometryInputTarget } from "../types/geometry";
import type { EvaluationResult } from "./evaluationTypes";
import { geometryValuePoint } from "./geometryValueKernels";

/** Read only the exact immutable occurrence published by the current evaluator. */
export const runtimeGeometryValueAtOccurrence = (result: EvaluationResult, occurrence: GeometryValueOccurrence) => {
  const key = geometryValueOccurrenceKey(occurrence);
  const entry = result.computedGeometryValues?.get(key);
  return entry && geometryValueOccurrenceKey(entry.occurrence) === key ? entry.value : undefined;
};

export const runtimeGeometryValuePointAtOccurrence = (result: EvaluationResult, occurrence: GeometryValueOccurrence, pointKey?: string) =>
  geometryValuePoint(runtimeGeometryValueAtOccurrence(result, occurrence), pointKey);


/** A current compiler-selected Module input can carry an immutable
 * occurrence behind a template reference. A direct immutable anchor always
 * has to match its exact occurrence; a placeholder may be resolved only by
 * the concrete materialized input slot. */
export const immutablePointInputForAnchor = (
  anchor: PointAnchor,
  target: GeometryInputTarget | readonly GeometryInputTarget[] | undefined,
  allowMaterializedAnchor = false
): { occurrence: GeometryValueOccurrence; pointKey?: string } | null => {
  if (anchor.mode === "coordinate" || anchor.stagePath?.some(part => part !== "final")) return null;
  const pointKey = anchor.mode === "reference" ? undefined : anchor.pointKey;
  if (target && "kind" in target && target.kind === "geometryValue") {
    if (target.pointKey !== pointKey || target.stagePath?.some(part => part !== "final")) return null;
    if (anchor.mode === "geometryValue"
      ? geometryValueOccurrenceKey(anchor.occurrence) !== geometryValueOccurrenceKey(target.occurrence)
      : !allowMaterializedAnchor) return null;
    return { occurrence: target.occurrence, pointKey };
  }
  if (target || anchor.mode !== "geometryValue") return null;
  return { occurrence: anchor.occurrence, pointKey };
};
