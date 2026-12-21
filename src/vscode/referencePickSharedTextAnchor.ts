import { isUnassignedScalarGeometryName, resolveSourceLexicalPath, type CompiledDslDocument, type DslReferencePickTarget } from "@nuinuicad/nui-language";
import type { EvaluationResult } from "../types/geometry";
import { referencePickDraftExampleOccurrenceMatches } from "./referencePickDraftExecution";

export const sharedTextAnchorSlotFor = (compiled: CompiledDslDocument, target: DslReferencePickTarget) =>
  compiled.graphUnassignedReferenceTargets?.get(target.sourceAnchor.statementIndex)?.find(slot =>
    slot.sharedModuleTextAnchor && slot.range.from === target.range.from && slot.range.to === target.range.to);

export const sharedTextAnchorPointOwner = (
  compiled: CompiledDslDocument, target: DslReferencePickTarget, spelling: string
) => {
  const namespace = compiled.sourceLexicalNamespace;
  const sourceIndex = target.sourceAnchor.statementIndex;
  if (!namespace || !isUnassignedScalarGeometryName(spelling)) return null;
  const point = resolveSourceLexicalPath(namespace, sourceIndex, { absolute: false, segments: [spelling] });
  if (point.kind !== "resolved") return null;
  const declaration = point.declaration;
  const statement = declaration.statement;
  return declaration.kind === "geometry" && declaration.scopeId === namespace.scopeIndex.scopeOfStatement.get(sourceIndex) &&
    statement.kind === "element" && statement.category === "point" && !statement.extractPart &&
    declaration.statementId === compiled.statementMap?.statementIdByStatementIndex?.get(declaration.statementIndex)
    ? declaration.statementId : null;
};

/** The runtime may contain unrelated (including evaluated but hidden) copies.
 * Require an exact bijection to the two admitted occurrences. */
export const indexSharedTextAnchorOccurrences = (
  execution: CompiledDslDocument, calls: readonly string[]
) => {
  if (calls.length !== 2 || new Set(calls).size !== 2) return null;
  const context = execution.moduleRuntimeContext;
  if (!context?.valid) return null;
  const callIds = new Map(calls.map(call => [call, new Set([call])]));
  const byOwner = new Map<string, Map<string, string>>();
  const ambiguous = new Set<string>();
  for (const [id, origin] of execution.moduleMaterialization?.originByRuntimeElementId ?? []) {
    if (origin.kind !== "moduleBody" || origin.sourceDocumentId !== context.rootDocumentId) continue;
    const sourceId = origin.sourceStatementId;
    const call = origin.instancePath[0];
    const matchingCall = call && callIds.get(call);
    const ids = byOwner.get(sourceId) ?? new Map<string, string>();
    if (!call || !matchingCall || ids.has(call) || !referencePickDraftExampleOccurrenceMatches(execution, id, matchingCall)) {
      ambiguous.add(sourceId);
      continue;
    }
    ids.set(call, id);
    byOwner.set(sourceId, ids);
  }
  return (statementId: string) => {
    const ids = byOwner.get(statementId);
    return ids?.size === calls.length && !ambiguous.has(statementId) ? ids : null;
  };
};

export const sharedTextAnchorPointsAreDrawable = (
  ids: ReadonlyMap<string, string>, evaluation: EvaluationResult
): boolean => [...ids.values()].every(id => {
  const point = evaluation.computedGeometry.get(id);
  return point?.kind === "point" && point.elementId === id &&
    Number.isFinite(point.x) && Number.isFinite(point.y) &&
    evaluation.effectiveEnabledElementIds?.has(id) === true &&
    evaluation.effectiveVisibleElementIds?.has(id) === true &&
    evaluation.evaluatedElementIds?.has(id) === true;
});
