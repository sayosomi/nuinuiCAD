import { isPointElement } from "@nuinuicad/nui-language";
import { runtimeOccurrenceIdsFor } from "./runtimeOccurrence";
import type { CadElement, ComputedGeometry, ElementId, EvaluationResult, ForGroupGeneratedRow } from "../types/geometry";

/** A render-owned token: even identical IDs in a replacement frame are not selection history. */
export type GeneratedCanvasSelection = Readonly<{
  generatedElementId: ElementId;
  templateElementId: ElementId;
  elementType: ForGroupGeneratedRow["elementType"];
  occurrencePath: readonly Readonly<ForGroupGeneratedRow["occurrencePath"][number]>[];
  ordinal: number;
  frame: object;
  /** Assigned by the UI when an occurrence becomes visible; never reused after retirement. */
  visibilityToken?: object;
}>;

export type GeneratedCanvasSelectionIndex = ReadonlyMap<ElementId, GeneratedCanvasSelection>;

const geometryMatchesTemplate = (template: CadElement, geometry: ComputedGeometry): boolean => {
  if (isPointElement(template)) return geometry.kind === "point";
  switch (template.type) {
    case "line": case "angleLengthLine": case "commonTangentLine": case "materializedLine":
      return geometry.kind === "line";
    case "arcLine": case "threePointArcLine": case "cornerRadiusArcLine":
      return geometry.kind === "arcLine";
    case "materializedPath": case "splitLine": case "copyLine": case "symmetricCopyLine":
      return geometry.kind === "line" || geometry.kind === "arcLine" || geometry.kind === "bezierCurve" ||
        geometry.kind === "polyline" || geometry.kind === "offsetLine" || geometry.kind === "joinedPath";
    case "bezierCurve": case "polyline": case "offsetLine": case "joinedPath": case "image": case "text":
      return geometry.kind === template.type;
    default:
      return false;
  }
};

/**
 * Build once per authoritative evaluation. Domain visibility is projected
 * separately, so hidden rows never renumber the canonical ordinal. A
 * malformed duplicate is ambiguous even when it is not currently visible.
 */
export const indexGeneratedCanvasSelection = ({
  elements, evaluation, frame
}: {
  elements: readonly CadElement[];
  evaluation: EvaluationResult;
  frame: object;
}): GeneratedCanvasSelectionIndex => {
  const elementsById = new Map<ElementId, CadElement>();
  const ambiguousElements = new Set<ElementId>();
  for (const element of elements) {
    if (elementsById.has(element.id)) ambiguousElements.add(element.id);
    elementsById.set(element.id, element);
  }
  for (const id of ambiguousElements) elementsById.delete(id);

  const seenIds = new Set<ElementId>();
  const seenPaths = new Set<string>();
  const ambiguousIds = new Set<ElementId>();
  const ambiguousPaths = new Set<string>();
  const pathsById = new Map<ElementId, string>();
  const ordinalByTemplate = new Map<ElementId, number>();
  const candidates = new Map<ElementId, GeneratedCanvasSelection>();
  const failed = new Set(evaluation.errors.map(error => error.elementId));

  for (const row of evaluation.forGroupGeneratedRows ?? []) {
    if (!row || typeof row.generatedElementId !== "string" || typeof row.templateElementId !== "string") continue;
    const id = row.generatedElementId;
    const ordinal = ordinalByTemplate.get(row.templateElementId) ?? 0;
    ordinalByTemplate.set(row.templateElementId, ordinal + 1);
    if (seenIds.has(id)) ambiguousIds.add(id);
    seenIds.add(id);
    if (!Array.isArray(row.occurrencePath) || row.occurrencePath.length === 0 || row.occurrencePath.some(step =>
      !step || typeof step.templateForGroupId !== "string" || !step.templateForGroupId || !Number.isSafeInteger(step.iterationIndex) || step.iterationIndex < 0)) continue;
    const pathKey = JSON.stringify([row.templateElementId, row.occurrencePath.map(({ templateForGroupId, iterationIndex }) =>
      [templateForGroupId, iterationIndex])]);
    if (seenPaths.has(pathKey)) ambiguousPaths.add(pathKey);
    seenPaths.add(pathKey);
    pathsById.set(id, pathKey);
    if (!id || elementsById.has(id) || ambiguousElements.has(id) || failed.has(id) || evaluation.calculationOnlyElementIds?.has(id)||
      evaluation.effectiveEnabledElementIds?.has(id) === false || evaluation.conditionInactiveElementIds?.has(id)) continue;
    const template = elementsById.get(row.templateElementId);
    const geometry = evaluation.computedGeometry.get(id);
    if (!template || template.type !== row.elementType || !geometry || geometry.elementId !== id ||
      !geometryMatchesTemplate(template, geometry)) continue;
    if (!runtimeOccurrenceIdsFor(template, elementsById, row)) continue;
    candidates.set(id, {
      generatedElementId: id,
      templateElementId: template.id,
      elementType: template.type,
      occurrencePath: row.occurrencePath.map(step => ({ ...step })),
      ordinal,
      frame
    });
  }
  for (const id of candidates.keys()) {
    if (ambiguousIds.has(id) || ambiguousPaths.has(pathsById.get(id)!)) candidates.delete(id);
  }
  return candidates;
};
