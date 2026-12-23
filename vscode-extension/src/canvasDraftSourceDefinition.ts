import {
  queryDslCanvasSourceDefinitionQualified,
  staticSourceOwnerForStatement,
  type CompiledDslDocument
} from "@nuinuicad/nui-language";
import type { EvaluationResult } from "../../src/types/geometry";
import type { VscodeMultiDocumentDiagnosticSnapshot } from "./multiDocumentHost";

/**
 * A valid authoring projection can display independent public geometry while
 * its Source is not a valid editable document. Use canonical ownership from
 * that projection only for the proven single-copy-hole F12 case.
 */
export const canvasDraftSourceDefinitionTarget = (
  authored: CompiledDslDocument,
  graph: VscodeMultiDocumentDiagnosticSnapshot["graph"],
  evaluation: EvaluationResult,
  runtimeElementId: string
) => {
  const { rootSource, rootDocumentId } = graph;
  const draft = authored.unassignedReferenceDraft?.compiled;
  const context = draft?.moduleRuntimeContext;
  const original = authored.moduleRuntimeContext;
  if (authored.document !== null || original?.graph !== graph ||
      !draft?.document || context?.graph.rootSource !== rootSource ||
      context.graph.dependencyFingerprints !== graph.dependencyFingerprints ||
      draft.spans.sourceMap.source !== rootSource.normalizedSource ||
      draft.spans.sourceMap.sourceRevision !== rootSource.sourceRevision ||
      draft.statementMap?.sourceRevision !== rootSource.sourceRevision ||
      evaluation.errors.length || evaluation.geometryValueErrors?.length ||
      !evaluation.effectiveEnabledElementIds?.has(runtimeElementId) ||
      !evaluation.effectiveVisibleElementIds?.has(runtimeElementId) ||
      !evaluation.evaluatedElementIds?.has(runtimeElementId)) return null;
  const geometry = evaluation.computedGeometry.get(runtimeElementId);
  const origin = draft.moduleMaterialization?.originByRuntimeElementId.get(runtimeElementId);
  if (geometry?.kind !== "line" || geometry.elementId !== runtimeElementId ||
      origin?.kind !== "moduleBody" || origin.source?.kind !== "root-current" ||
      origin.source.documentId !== rootDocumentId || origin.source.sourceRevision !== rootSource.sourceRevision ||
      origin.sourceDocumentId !== rootDocumentId || origin.instancePath.length !== 1) return null;

  // Match the authored call and its document-qualified definition, never its
  // display label (different Example Groups can name each call "Demo").
  const analysis = draft.moduleSemanticAnalysis;
  const instance = analysis?.instancesByStatementId.get(origin.instancePath[0]!);
  const callee = instance?.callee?.definitionIdentity;
  const definition = callee && analysis?.definitionsByStatementId.get(callee.localIdentity);
  const root = original.documentFor(rootDocumentId);
  if (!root || root.source !== rootSource || !instance ||
      instance.identity?.documentId !== rootDocumentId || instance.calleeResolution !== "resolved" ||
      root.statementIdByStatementIndex.get(instance.statementIndex) !== instance.statementId ||
      callee?.documentId !== rootDocumentId || definition?.statementId !== origin.moduleDefinitionStatementId ||
      !definition?.exports.some(slot => slot.kind === "geometry" &&
        slot.interfaceType === "line" && slot.exportedStatementId === origin.sourceStatementId)) return null;
  const call = root.statements[instance.statementIndex];
  const namespace = root.sourceLexicalNamespace;
  const callOwner = staticSourceOwnerForStatement(namespace, instance.statementIndex);
  const exampleScope = callOwner?.boundary;
  const exampleIndex = exampleScope?.openingStatementIndex;
  const example = exampleIndex != null ? root.statements[exampleIndex] : undefined;
  const exampleId = exampleIndex != null ? root.statementIdByStatementIndex.get(exampleIndex) : undefined;
  const statement = root.statements[origin.sourceStatementIndex];
  if (call?.kind !== "moduleInstance" || exampleScope?.kind !== "example" ||
      exampleScope.parentId !== namespace.scopeIndex.rootScopeId || example?.kind !== "example" ||
      example.enclosing || !exampleId || statement?.kind !== "element" || statement.extractPart ||
      statement.type !== "line" || statement.construction !== "segment" ||
      staticSourceOwnerForStatement(namespace, origin.sourceStatementIndex)?.boundary.id !==
        `module:${definition.statementId}` ||
      root.statementIdByStatementIndex.get(origin.sourceStatementIndex) !== origin.sourceStatementId) return null;

  const markers = authored.graphUnassignedReferenceTargets;
  const entry = markers?.size === 1 ? markers.entries().next().value : undefined;
  const marker = entry?.[1].length === 1 ? entry[1][0] : undefined;
  const headIndex = entry?.[0];
  const head = headIndex !== undefined ? root.statements[headIndex] : undefined;
  const headId = headIndex !== undefined ? root.statementIdByStatementIndex.get(headIndex) : undefined;
  if (head?.kind !== "extract" || head.declaration !== "transformCopy" || !marker ||
      marker.label !== "parts" || marker.geometryInterface !== "path" ||
      marker.structuredSlot?.field !== "source" || !marker.structuredSlot.name ||
      marker.authoredExampleStatementId !== exampleId ||
      !headId || !authored.unassignedReferenceDraft?.excludedStatementIds.has(headId) ||
      authored.unassignedReferenceDraft.excludedStatementIds.has(origin.sourceStatementId)) return null;

  const target = queryDslCanvasSourceDefinitionQualified({ source: rootSource, compiled: draft, runtimeElementId });
  return target?.source.kind === "root-current" && target.source.documentId === rootDocumentId ? target : null;
};
