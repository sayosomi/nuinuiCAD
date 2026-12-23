import type { ElementId } from "../types/geometry";
import type { ForGroupGeneratedRow } from "../geometry/evaluationTypes";

/** Project the evaluator's actual generated-to-template rows. This is not a
 * resolver for an authored name or a proof of evaluation freshness: callers
 * supply their current EvaluationResult, and retain the full row for the
 * occurrence path when it matters. No generated ID is parsed as text. */
export const runtimeTemplateIdsByGeneratedId = (
  rows: readonly Pick<ForGroupGeneratedRow, "generatedElementId" | "templateElementId">[] = []
): ReadonlyMap<ElementId, ElementId> =>
  new Map(rows.map(row => [row.generatedElementId, row.templateElementId] as const));
