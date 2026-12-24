import {
  generatedElementIdForTargetForGroup
} from "./forGroupGeneratedReferences";
import {
  runtimeOnlyElementTypes,
  type CadElement,
  type ComputedGeometry,
  type ElementId,
  type EvaluationResult
} from "../types/geometry";

export type PickCandidateGeometry = {
  templateElement: CadElement;
  geometry: ComputedGeometry;
  /** Present only when this geometry is a forGroup runtime instance. */
  referenceElementId?: ElementId;
  /** Zero-based ordinal within the evaluator-owned occurrence collection for
   * `templateElement`. Never inferred from the generated element id. */
  generatedOccurrenceIndex?: number;
};

/** The lookup key and the evaluated drawable must identify the same
 * occurrence. Stage keys include more than the drawable ID. */
export const pickGeometryForOwner = (
  rows: ReadonlyMap<string, ComputedGeometry> | undefined, ownerId: ElementId, key = ownerId
) => {
  const geometry = rows?.get(key);
  return geometry?.elementId === ownerId ? geometry : undefined;
};

/**
 * Resolves each eligible document template to its drawable geometry. Runtime
 * forGroup instances come from evaluator-owned rows, ordered explicitly by
 * iteration rather than by generated-id text || Map insertion order.
 */
export const pickCandidateGeometries = ({
  elements,
  evaluation,
  referenceElements,
  normalizationTargetElementId,
  allowGeneratedOccurrenceSelectors = false,
  excludeFailedCurrentGeometry = false
}: {
  elements: CadElement[];
  evaluation: EvaluationResult;
  referenceElements: readonly CadElement[];
  normalizationTargetElementId: ElementId;
  /** Source selector positions may explicitly address an occurrence outside its loop. */
  allowGeneratedOccurrenceSelectors?: boolean;
  /** Source reference selection must not reuse retained failed authoring rows. */
  excludeFailedCurrentGeometry?: boolean;
}): PickCandidateGeometry[] => {
  const failed = new Set(excludeFailedCurrentGeometry ? evaluation.errors.map(issue => issue.elementId) : []);
  return referenceElements
    .filter((templateElement) => !runtimeOnlyElementTypes.has(templateElement.type))
    .flatMap((templateElement) => {
      const direct = failed.has(templateElement.id) ? undefined : pickGeometryForOwner(evaluation.computedGeometry, templateElement.id);
      const generatedRows = (evaluation.forGroupGeneratedRows ?? [])
        // `forGroupGeneratedRows` is evaluator-owned metadata, not a traversal
        // of `computedGeometry`. Its array order is the deterministic
        // materialization order, including nested occurrence paths.
        .filter((row) => row.templateElementId === templateElement.id)
        .filter((row) => allowGeneratedOccurrenceSelectors || generatedElementIdForTargetForGroup({
          elements,
          targetElementId: normalizationTargetElementId,
          pickedElementId: row.generatedElementId
        }) === templateElement.id);
      const generated = generatedRows.flatMap((row, generatedOccurrenceIndex) => {
          const geometry = failed.has(row.generatedElementId) ? undefined : pickGeometryForOwner(evaluation.computedGeometry, row.generatedElementId);
          return geometry
            ? [{
                templateElement,
                geometry,
                referenceElementId: templateElement.id,
                generatedOccurrenceIndex
              }]
            : [];
        });

      return [
        ...(direct ? [{ templateElement, geometry: direct }] : []),
        ...generated
      ];
      });
};

/** `selectablePointsForGeometry` needs element metadata for Bezier intermediates.
 * Runtime geometry deliberately retains its instance id, while this alias map
 * supplies the immutable template shape for that lookup. */
export const elementsByIdForPickCandidateGeometries = (
  elements: CadElement[],
  candidates: readonly PickCandidateGeometry[]
) => {
  const result = new Map(elements.map((element) => [element.id, element]));
  for (const candidate of candidates) {
    if (candidate.referenceElementId) result.set(candidate.geometry.elementId, candidate.templateElement);
  }
  return result;
};
