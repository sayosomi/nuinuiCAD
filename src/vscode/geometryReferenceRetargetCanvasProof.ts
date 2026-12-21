import {
  moduleGeometryInterfaceTypeOfElement,
  type CompiledDslDocument,
  type DslGeometryReferenceRetargetTarget,
  type ModuleGeometryInterfaceType
} from "@nuinuicad/nui-language";
import { effectiveCanvasVisibleElementIds } from "../geometry/canvasDrawingBounds";
import type { CanvasLayerPresentation } from "../model/canvasLayerPresentation";
import type { ComputedGeometry, EvaluationResult } from "../types/geometry";

/** Session-local catalogue entry and physical Source owner. Compiler IDs
 * never cross from the Source editor to the independently compiled Canvas. */
export type GeometryRetargetCanvasCandidateProof = {
  candidateIndex: number;
  statementIndex: number;
  from: number;
  to: number;
  interfaceType: ModuleGeometryInterfaceType;
  /** Display only; the receiving compiler proves identity via Source span. */
  referencePath: string;
};

const ordinaryDrawableAt = (compiled: CompiledDslDocument, statementIndex: number) => {
  const mapping = compiled.statementMap;
  const statement = compiled.statements[statementIndex];
  const info = mapping?.statements[statementIndex];
  const id = mapping?.elementIdByStatementIndex.get(statementIndex);
  const statementId = mapping?.statementIdByStatementIndex?.get(statementIndex);
  const element = compiled.sourceElementsByStatementIndex.get(statementIndex);
  if (!mapping || statement?.kind !== "element" || statement.exported || statement.extractPart ||
      statement.opensBlock || !statementId || !info || !id || element?.id !== id ||
      mapping.sourceRevision !== compiled.spans.sourceMap.sourceRevision ||
      statement.sourceRevision !== mapping.sourceRevision || info.sourceRevision !== mapping.sourceRevision ||
      element.type !== statement.type || mapping.byElementId.get(id) !== info ||
      mapping.statementIndexByStatementId?.get(statementId) !== statementIndex ||
      mapping.statementRangeById.get(statementId) !== info) return null;
  const interfaceType = moduleGeometryInterfaceTypeOfElement(statement);
  if (interfaceType === null) return null;
  let enclosing = statement.enclosing;
  let child = statementIndex;
  while (enclosing) {
    if (enclosing.statementIndex >= child || enclosing.branch !== "then") return null;
    const parent = compiled.statements[enclosing.statementIndex];
    if (parent?.kind !== "group" || !parent.opensBlock ||
        parent.sourceRevision !== mapping.sourceRevision) return null;
    child = enclosing.statementIndex;
    enclosing = parent.enclosing;
  }
  return { id, interfaceType, from: statement.documentRange.from, to: statement.documentRange.to };
};

/** The Source planner already established eligibility in every occurrence.
 * Only expose the intersection of that catalogue with ordinary drawables. */
export const geometryRetargetCanvasCandidateProofs = (
  compiled: CompiledDslDocument, target: DslGeometryReferenceRetargetTarget
): GeometryRetargetCanvasCandidateProof[] => {
  if (target.sourceRevision !== compiled.spans.sourceMap.sourceRevision) return [];
  return target.candidates.flatMap((candidate, candidateIndex) => {
    if (candidate.identity.kind !== "element") return [];
    const statementIndex = compiled.statementMap?.byElementId.get(candidate.identity.elementId)?.statementIndex;
    if (statementIndex === undefined) return [];
    const drawable = ordinaryDrawableAt(compiled, statementIndex);
    const referencePath = candidate.referencePaths[0];
    if (!drawable || drawable.id !== candidate.identity.elementId || drawable.interfaceType !== candidate.interfaceType || !referencePath) return [];
    return [{ candidateIndex, statementIndex, from: drawable.from, to: drawable.to, interfaceType: drawable.interfaceType, referencePath }];
  });
};

const matchesPublication = (geometry: ComputedGeometry, type: ModuleGeometryInterfaceType): boolean => {
  if (type === "point" || type === "line") return geometry.kind === type;
  switch (geometry.kind) {
    case "line": case "arcLine": case "bezierCurve": case "polyline": case "offsetLine": case "joinedPath":
      return true;
    default:
      return false;
  }
};

/** Project the already-admitted catalogue into the exact current frame. The
 * caller owns document/version/graph freshness; a pinned frame is ineligible. */
export const resolveGeometryRetargetCanvasCandidates = ({
  proofs, compiled, evaluation, evaluationIsCurrent, canvasLayerPresentation
}: {
  proofs: readonly GeometryRetargetCanvasCandidateProof[];
  compiled: CompiledDslDocument;
  evaluation: EvaluationResult;
  evaluationIsCurrent: boolean;
  canvasLayerPresentation?: CanvasLayerPresentation;
}): readonly { proof: GeometryRetargetCanvasCandidateProof; geometry: ComputedGeometry }[] => {
  if (!evaluationIsCurrent || !compiled.document || !evaluation.effectiveVisibleElementIds ||
      !evaluation.effectiveEnabledElementIds || !evaluation.evaluatedElementIds) return [];
  const visible = effectiveCanvasVisibleElementIds({ elements: compiled.document.elements, evaluation, canvasLayerPresentation });
  const errors = new Set(evaluation.errors.map(error => error.elementId));
  const seen = new Set<number>();
  const ids = new Set<string>();
  const resolved: { proof: GeometryRetargetCanvasCandidateProof; geometry: ComputedGeometry }[] = [];
  for (const proof of proofs) {
    if (!Number.isSafeInteger(proof.candidateIndex) || proof.candidateIndex < 0 || seen.has(proof.candidateIndex)) return [];
    seen.add(proof.candidateIndex);
    const current = ordinaryDrawableAt(compiled, proof.statementIndex);
    if (!current || current.from !== proof.from || current.to !== proof.to ||
        current.interfaceType !== proof.interfaceType || ids.has(current.id)) return [];
    ids.add(current.id);
    const geometry = evaluation.computedGeometry.get(current.id);
    if (!geometry || geometry.elementId !== current.id || !matchesPublication(geometry, current.interfaceType) ||
        !visible.has(current.id) || !evaluation.effectiveEnabledElementIds.has(current.id) ||
        !evaluation.evaluatedElementIds.has(current.id) || errors.has(current.id)) continue;
    resolved.push({ proof, geometry });
  }
  return resolved;
};
