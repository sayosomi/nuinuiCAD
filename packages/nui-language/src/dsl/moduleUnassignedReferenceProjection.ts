import { projectAuthoringRootOnSavedGraph } from "../document/multiDocumentImportGraph";
import { analyzeMultiDocumentModuleSemantics, moduleDeclarationContributor } from "../document/multiDocumentModuleSemantics";
import type { CompileDslDocumentOptions, CompiledDslDocument } from "./dslDocument";
import { projectUnassignedAuthoredStatements, type UnassignedReferenceDraft } from "./dslUnassignedReferenceProjection";
import { projectStatementIndexMap } from "./exampleSourceProjection";
import {
  importedUnassignedModuleGeometryEdges, resolveGraphUnassignedReferences
} from "./moduleUnassignedReference";
import { createModuleRuntimeContext, type ModuleRuntimeContext } from "./moduleRuntimeContext";
import { unwrapModuleGeometrySourceTarget, type ModuleGeometryReferenceSite } from "./moduleSemanticTypes";
import type { ParseDslResult } from "./dslTypes";

const authoredGeometryEdges = (context: ModuleRuntimeContext) => {
  const root = context.documentFor(context.rootDocumentId);
  if (!root) return [];
  const result: { consumer: string; producer: string; key: string }[] = [];
  const add = (consumer: string, sites: readonly ModuleGeometryReferenceSite[]) => {
    for (const site of sites) {
      if (site.runtimeOnly || !site.reference.target || site.reference.resolution !== "resolved") continue;
      const resolved = unwrapModuleGeometrySourceTarget(site.reference.target);
      const target = resolved.target;
      if (target.kind !== "sourceGeometry" || target.identity?.documentId !== context.rootDocumentId ||
          root.statementIdByStatementIndex.get(target.statementIndex) !== target.identity.localIdentity) continue;
      const producer = target.identity.localIdentity;
      result.push({ consumer, producer, key: JSON.stringify([consumer, producer, site.parameterKey, site.span,
        target.category, target.stagePath, resolved.pointKey]) });
    }
  };
  for (const [consumer, sites] of root.moduleSemanticAnalysis.rootGeometryReferencesByStatementId) add(consumer, sites);
  for (const definition of root.moduleSemanticAnalysis.definitions) {
    for (const body of definition.bodyStatements) {
      if (root.statementIdByStatementIndex.get(body.statementIndex) === body.statementId) add(body.statementId, body.geometryReferences);
    }
  }
  return result;
};

export const projectGraphUnassignedReferenceDraft = (
  authored: ParseDslResult,
  bindingAnalysis: CompiledDslDocument,
  context: ModuleRuntimeContext,
  options: CompileDslDocumentOptions,
  compile: (parsed: ParseDslResult, options: CompileDslDocumentOptions) => CompiledDslDocument
): UnassignedReferenceDraft | undefined => {
  if (options.sourcePurpose === "formal-output" || authored.unassignedReferenceStatementIndexes?.length) return;
  const root = context.documentFor(context.rootDocumentId);
  const typed = bindingAnalysis.typedDependencyGraph;
  if (root?.source.kind !== "root-current" || !typed || root.source.normalizedSource !== authored.sourceMap.source ||
      root.source.sourceRevision !== authored.sourceRevision) return;
  const oldIds = root.statementIdByStatementIndex;
  const seeds: string[] = [];
  const markerRanges: { from: number; to: number }[] = [];
  for (const [index, statement] of authored.statements.entries()) {
    if (statement.kind !== "moduleInstance" && statement.kind !== "element") continue;
    const markers = resolveGraphUnassignedReferences(authored, context, index);
    if (markers.length) {
      const id = oldIds.get(index);
      if (!id) return;
      seeds.push(id);
      markerRanges.push(...markers.map(marker => marker.range));
    }
  }
  if (!seeds.length || root.moduleSemanticAnalysis.diagnostics.some(diagnostic => diagnostic.severity === "error" &&
    !(diagnostic.code === "invalid-source-reference" && diagnostic.physicalSpan?.sourceRevision === authored.sourceRevision &&
      diagnostic.physicalSpan.segments.length > 0 && diagnostic.physicalSpan.segments.every(segment =>
        markerRanges.some(marker => segment.from >= marker.from && segment.to <= marker.to))))) return;
  const moduleEdges = importedUnassignedModuleGeometryEdges(context);
  if (!moduleEdges) return;
  const consumers = new Map<string, Set<string>>();
  const link = (producer: string, consumer: string) => {
    if (!consumers.has(producer)) consumers.set(producer, new Set());
    consumers.get(producer)!.add(consumer);
  };
  for (const { producerId, consumerId } of moduleEdges) link(producerId, consumerId);
  const authoredEdges = authoredGeometryEdges(context);
  for (const { producer, consumer } of authoredEdges) link(producer, consumer);
  for (const edge of typed.edges) {
    const producer = oldIds.get(edge.to.statementIndex);
    const consumer = oldIds.get(edge.from.statementIndex);
    if (!producer || edge.reason) continue;
    link(producer, consumer ?? "");
  }

  const excluded = new Set(seeds);
  const queue = [...seeds];
  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    for (const consumer of consumers.get(queue[cursor]!) ?? []) {
      if (!consumer) return;
      if (!excluded.has(consumer)) {
        excluded.add(consumer);
        queue.push(consumer);
      }
    }
  }
  const indexById = root.statementMap.statementIndexByStatementId;
  if (!indexById) return;
  for (const id of excluded) {
    const index = indexById.get(id);
    const statement = index === undefined ? undefined : authored.statements[index];
    if (!statement || statement.opensBlock || (statement.kind !== "moduleInstance" &&
      !((statement.kind === "element" && !statement.exported && !statement.extractPart) ||
        (statement.kind === "typedDeclaration" && !statement.exported)))) return;
  }
  if (root.moduleSemanticAnalysis.definitions.some(definition =>
    definition.exports.some(slot => excluded.has(slot.exportedStatementId)))) return;
  const retained = projectUnassignedAuthoredStatements(authored, oldIds, excluded);
  if (!retained) return;
  const ids = projectStatementIndexMap(oldIds, retained.indexes);
  if (!ids) return;
  const graph = projectAuthoringRootOnSavedGraph(context.graph, retained.parsed, ids, [moduleDeclarationContributor]);
  if (!graph) return;
  const projectedContext = createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph));
  if (!projectedContext.valid || JSON.stringify(authoredGeometryEdges(projectedContext).map(edge => edge.key).sort()) !==
    JSON.stringify(authoredEdges.filter(edge => !excluded.has(edge.consumer)).map(edge => edge.key).sort())) return;

  const retainedModuleEdges = importedUnassignedModuleGeometryEdges(projectedContext);
  if (!retainedModuleEdges ||
      JSON.stringify(retainedModuleEdges) !== JSON.stringify(moduleEdges.filter(edge => !excluded.has(edge.consumerId)))) return;
  const projected = compile(retained.parsed, {
    ...options,
    assignedStatementIds: ids,
    assignedIntermediateIds: projectStatementIndexMap(options.assignedIntermediateIds, retained.indexes),
    assignedElementIds: projectStatementIndexMap(options.assignedElementIds, retained.indexes),
    moduleRuntimeContext: projectedContext
  });
  if (!projected.document || projected.diagnostics.some(item => item.severity === "error") ||
      [...ids].some(([index, id]) => projected.statementMap?.statementIdByStatementIndex?.get(index) !== id)) return;
  return { compiled: projected, excludedStatementIds: excluded };
};
