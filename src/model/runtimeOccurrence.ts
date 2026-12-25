import { forGroupGeneratedElementId } from "../geometry/forGroupExpansion";
import type { CadElement, ElementId } from "../types/geometry";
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


/** Reconstruct each real ancestor occurrence from authored containment and
 * the evaluator's ordinal path. Controls may have no generated drawable row;
 * the same forward identity constructor is authoritative for both. */
export const runtimeOccurrenceIdsFor = (
  template: CadElement,
  elementsById: ReadonlyMap<ElementId, CadElement>,
  row: ForGroupGeneratedRow
): ReadonlyMap<ElementId, ElementId> | null => {
  if (row.templateElementId !== template.id || row.elementType !== template.type ||
      !Array.isArray(row.occurrencePath) || !row.occurrencePath.length) return null;
  const chain: CadElement[] = [template];
  const visited = new Set([template.id]);
  let parentId = template.parentGroupId;
  while (parentId) {
    const parent = elementsById.get(parentId);
    if (!parent || visited.has(parent.id)) return null;
    visited.add(parent.id);
    chain.push(parent);
    parentId = parent.parentGroupId;
  }
  const ids = new Map<ElementId, ElementId>();
  let runtimeLoopId: ElementId | undefined;
  let iterationIndex: number | undefined;
  let depth = 0;
  for (const element of chain.reverse()) {
    const runtimeId = runtimeLoopId !== undefined && iterationIndex !== undefined
      ? forGroupGeneratedElementId({forGroupId:runtimeLoopId, templateElementId:element.id, iterationIndex})
      : element.id;
    ids.set(element.id, runtimeId);
    if (element.type !== "forGroup") continue;
    const step = row.occurrencePath[depth++];
    if (!step || step.templateForGroupId !== element.id ||
        !Number.isSafeInteger(step.iterationIndex) || step.iterationIndex < 0) return null;
    runtimeLoopId = runtimeId;
    iterationIndex = step.iterationIndex;
  }
  return depth === row.occurrencePath.length && runtimeLoopId === row.forGroupId &&
    iterationIndex === row.iterationIndex && ids.get(template.id) === row.generatedElementId ? ids : null;
};

/** Canonical per-template ordinal inventory. Count before visibility or shape
 * filtering, so a hidden/invalid row cannot renumber a different occurrence. */
export function* generatedOccurrenceRowsWithOrdinals(rows: readonly ForGroupGeneratedRow[] = []) {
  const byTemplate = new Map<ElementId, number>();
  for (const row of rows) {
    if (!row || typeof row.generatedElementId !== "string" || typeof row.templateElementId !== "string") continue;
    const ordinal = byTemplate.get(row.templateElementId) ?? 0;
    byTemplate.set(row.templateElementId, ordinal + 1);
    yield {row,ordinal};
  }
}
