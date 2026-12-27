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


/** An immutable authored anchor and its optional compiler-selected input slot
 * must identify the same final occurrence, including its derived point. */
export const immutablePointAnchorMatchesTarget = (
  anchor: Extract<PointAnchor, { mode: "geometryValue" }>,
  target: GeometryInputTarget | readonly GeometryInputTarget[] | undefined
) => !anchor.stagePath?.some(part => part !== "final") &&
  (!target || ("kind" in target && target.kind === "geometryValue" &&
    geometryValueOccurrenceKey(target.occurrence) === geometryValueOccurrenceKey(anchor.occurrence) &&
    target.pointKey === anchor.pointKey && !target.stagePath?.some(part => part !== "final")));
