import type { ElementId } from "../types/geometry";
import type { DependencyError, ForGroupGeneratedRow } from "../geometry/evaluationTypes";

/** Project the evaluator's actual generated-to-template rows. This is not a
 * resolver for an authored name or a proof of evaluation freshness: callers
 * supply their current EvaluationResult, and retain the full row for the
 * occurrence path when it matters. No generated ID is parsed as text. */
export const runtimeTemplateIdsByGeneratedId = (
  rows: readonly Pick<ForGroupGeneratedRow, "generatedElementId" | "templateElementId">[] = []
): ReadonlyMap<ElementId, ElementId> =>
  new Map(rows.map(row => [row.generatedElementId, row.templateElementId] as const));


/** Runtime errors can belong to a generated control which intentionally has
 * no drawable row. The evaluator records the actual template at execution;
 * if both forms exist they must agree. Never decode a generated ID string. */
export const runtimeErrorTemplateOwner = (
  error: Pick<DependencyError, "elementId" | "generatedTemplateElementId">,
  templates: ReadonlyMap<ElementId, ElementId>
): ElementId | null => {
  const rowOwner = templates.get(error.elementId);
  if (rowOwner && error.generatedTemplateElementId && rowOwner !== error.generatedTemplateElementId) return null;
  return error.generatedTemplateElementId ?? rowOwner ?? error.elementId;
};
