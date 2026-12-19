import { extractUnassignedSlotsFor, transformCopyHeadFor } from "./dslUnassignedReference";
import { projectAuthoringRootOnSavedGraph } from "../document/multiDocumentImportGraph";
import { analyzeMultiDocumentModuleSemantics, moduleDeclarationContributor } from "../document/multiDocumentModuleSemantics";
import type { CompileDslDocumentOptions, CompiledDslDocument } from "./dslDocument";
import { projectUnassignedAuthoredStatements, type UnassignedReferenceDraft } from "./dslUnassignedReferenceProjection";
import { projectStatementIndexMap } from "./exampleSourceProjection";
import {
  authoredExampleGeometrySites, importedUnassignedModuleGeometryEdges, resolveGraphUnassignedReferences
} from "./moduleUnassignedReference";
import { createModuleRuntimeContext, type ModuleRuntimeContext } from "./moduleRuntimeContext";
import { unwrapModuleGeometrySourceTarget, type ModuleGeometryReferenceSite } from "./moduleSemanticTypes";
import { geometryValueOccurrenceKey } from "../model/geometryValueOccurrence";
import { isModuleGeometryInterfaceAssignable } from "./moduleGeometryInterfaces";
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
  if (options.sourcePurpose === "formal-output") return;
  const root = context.documentFor(context.rootDocumentId);
  const typed = bindingAnalysis.typedDependencyGraph;
  if (root?.source.kind !== "root-current" || !typed || root.source.normalizedSource !== authored.sourceMap.source ||
      root.source.sourceRevision !== authored.sourceRevision) return;
  const oldIds = root.statementIdByStatementIndex;
  const seeds = new Set<string>();
  const authoredExampleSlots = new Set<number>();
  const copySeeds = new Set<number>();
  const extractSeeds = new Map<number, ReturnType<typeof extractUnassignedSlotsFor>>();
  const copyMembers = new Set<string>();
  const markerRanges: { from: number; to: number; lengthReceiver: boolean }[] = [];
  for (const [index, statement] of authored.statements.entries()) {
    if (statement.kind !== "moduleInstance" && statement.kind !== "element" && statement.kind !== "extract") continue;
    const markers = resolveGraphUnassignedReferences(authored, context, index);
    if (markers.length) {
      if (markers.some(marker => marker.authoredExampleStatementId)) authoredExampleSlots.add(index);
      const id = oldIds.get(index);
      if (!id) return;
      if (statement.kind === "extract" && statement.declaration === "extract") {
        const exact = extractUnassignedSlotsFor(authored, index);
        if (!exact.length || exact.length !== markers.length) return;
        extractSeeds.set(index, exact);
        if (exact.some(marker => marker.label === "source")) seeds.add(id);
      } else {
        seeds.add(id);
        if (statement.kind === "extract" && statement.declaration === "transformCopy") copySeeds.add(index);
      }
      markerRanges.push(...markers.map(marker => ({ ...marker.range, lengthReceiver: marker.structuredSlot?.field === "lengthReceiver" })));
    }
  }
  const copyOwners = new Map<number, { id: string; members: readonly string[] }>();
  if (copySeeds.size) {
    const publishedMembers = new Map<number, { id: string; ordinal: number; name: string }[]>();
    for (const [index, statement] of authored.statements.entries()) {
      if (statement.kind !== "element" || statement.extractPart?.declaration !== "transformCopy") continue;
      const id = oldIds.get(index);
      if (!id) continue;
      const { declarationIndex, partIndex } = statement.extractPart;
      const entries = publishedMembers.get(declarationIndex) ?? [];
      entries.push({ id, ordinal: partIndex, name: statement.name });
      publishedMembers.set(declarationIndex, entries);
    }
    for (const [index, members] of publishedMembers) {
      const owner = transformCopyHeadFor(authored, index);
      const id = oldIds.get(index);
      if (!id || !owner || members.length !== owner.parts.length ||
          new Set(members.map(member => member.ordinal)).size !== members.length ||
          new Set(members.map(member => member.id)).size !== members.length ||
          members.some(member => owner.parts[member.ordinal]?.name !== member.name || copyMembers.has(member.id))) continue;
      const ids = members.map(member => member.id);
      ids.forEach(member => copyMembers.add(member));
      copyOwners.set(index, { id, members: ids });
    }
    if ([...copySeeds].some(index => !copyOwners.has(index))) return;
  }
  const extractMembers = new Set<string>();
  const extractOwners = new Map<number, {id: string; members: readonly string[]}>();
  if (extractSeeds.size) {
    const publishedMembersByOwner = new Map<number, Map<number, { id: string; name: string }>>();
    for (const [index, statement] of authored.statements.entries()) {
      if (statement.kind !== "element" || statement.extractPart?.declaration !== "extract") continue;
      const {declarationIndex,partIndex} = statement.extractPart;
      if (!extractSeeds.has(declarationIndex)) continue;
      const head = authored.statements[declarationIndex];
      const id = oldIds.get(index);
      if (!id || extractMembers.has(id) || head?.kind !== "extract" || head.declaration !== "extract" ||
          statement.enclosing?.statementIndex !== declarationIndex || statement.enclosing.branch !== "then" ||
          statement.sourceRevision !== head.sourceRevision || statement.documentRange.from !== head.documentRange.from ||
          statement.documentRange.to !== head.documentRange.to) return;
      const members = publishedMembersByOwner.get(declarationIndex) ?? new Map<number, { id: string; name: string }>();
      if (members.has(partIndex)) return;
      members.set(partIndex, {id,name:statement.name});
      publishedMembersByOwner.set(declarationIndex, members);
      extractMembers.add(id);
    }
    for (const [index, markers] of extractSeeds) {
      const head = authored.statements[index];
      const members = publishedMembersByOwner.get(index);
      const id = oldIds.get(index);
      if (head?.kind !== "extract" || head.declaration !== "extract" || !id ||
          !members || members.size !== head.parts.length) return;
      for (const [ordinal, part] of head.parts.entries()) if (members.get(ordinal)?.name !== part.name) return;
      for (const marker of markers) {
        if (!marker.structuredSlot) continue;
        const member = members.get(marker.structuredSlot.index);
        if (!member || member.name !== marker.structuredSlot.name) return;
        seeds.add(member.id);
      }
      extractOwners.set(index, { id, members: [...members.values()].map(member => member.id) });
    }
  }
  if (!seeds.size || authored.unassignedReferenceStatementIndexes?.some(index => {
    const id = oldIds.get(index);
    return !id || !seeds.has(id);
  }) || root.moduleSemanticAnalysis.diagnostics.some(diagnostic => diagnostic.severity === "error" &&
    !(diagnostic.physicalSpan?.sourceRevision === authored.sourceRevision &&
      diagnostic.physicalSpan.segments.length > 0 && diagnostic.physicalSpan.segments.every(segment =>
        markerRanges.some(marker =>
          (diagnostic.code === "invalid-source-reference" ||
            marker.lengthReceiver && diagnostic.code === "module-unexpected-token") &&
          segment.from >= marker.from && segment.to <= marker.to))))) return;
  const moduleEdges = importedUnassignedModuleGeometryEdges(context);
  if (!moduleEdges) return;
  const consumers = new Map<string, Set<string>>();
  const link = (producer: string, consumer: string) => {
    if (!consumers.has(producer)) consumers.set(producer, new Set());
    consumers.get(producer)!.add(consumer);
  };
  for (const { producerId, consumerId, exportStatementId, exportDocumentId } of moduleEdges) {
    link(producerId, consumerId);
    if (exportDocumentId === context.rootDocumentId) link(exportStatementId, consumerId);
  }
  const authoredEdges = authoredGeometryEdges(context);
  for (const { producer, consumer } of authoredEdges) link(producer, consumer);
  for (const edge of typed.edges) {
    const producer = oldIds.get(edge.to.statementIndex);
    const consumer = oldIds.get(edge.from.statementIndex);
    if (!producer || edge.reason) continue;
    link(producer, consumer ?? "");
  }

  // A reached copy consumes its authored inputs once and publishes all
  // parts together. If any canonical member enters the closure, omit the
  // head and all its siblings; independent same-named heads have other IDs.
  for (const { id, members } of copyOwners.values()) {
    for (const member of members) {
      link(id, member);
      link(member, id);
    }
  }

  for (const {id,members} of extractOwners.values()) for (const member of members) link(id,member);

  const excluded = seeds;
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
      !((statement.kind === "element" && !statement.exported && (!statement.extractPart || copyMembers.has(id) || extractMembers.has(id))) ||
        (statement.kind === "extract" && index !== undefined && (copyOwners.get(index)?.id === id || extractOwners.get(index)?.id === id)) ||
        (statement.kind === "typedDeclaration" && !statement.exported)))) return;
  }
  const retained = projectUnassignedAuthoredStatements(authored, oldIds, excluded);
  if (!retained) return;
  const ids = projectStatementIndexMap(oldIds, retained.indexes);
  if (!ids) return;
  const retainedStatements = retained.parsed.statements.slice();
  for (const definition of root.moduleSemanticAnalysis.definitions) {
    for (const slot of definition.exports) {
      if (!excluded.has(slot.exportedStatementId)) continue;
      const source = slot.sourceSlot;
      const index = source && retained.indexes.get(source.blockStatementIndex);
      const block = index === undefined ? undefined : retainedStatements[index];
      const authoredSlot = source && block?.kind === "moduleExportBlock" ? block.entries[source.entryIndex] : undefined;
      if (!source || index === undefined || block?.kind !== "moduleExportBlock" || !authoredSlot ||
          source.targetStatementId !== slot.exportedStatementId || oldIds.get(source.blockStatementIndex) !== source.blockStatementId ||
          authoredSlot.name !== source.name || authoredSlot.nameSpan.start !== source.nameSpan.start ||
          authoredSlot.nameSpan.end !== source.nameSpan.end) return;
      retainedStatements[index] = { ...block, entries: block.entries.map((entry, at) =>
        at === source.entryIndex ? { ...entry, unassignedDraftExcluded: true } : entry) };
    }
  }
  const parsed = { ...retained.parsed, statements: retainedStatements };
  const graph = projectAuthoringRootOnSavedGraph(context.graph, parsed, ids, [moduleDeclarationContributor]);
  if (!graph) return;
  const projectedContext = createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph));
  if (!projectedContext.valid || JSON.stringify(authoredGeometryEdges(projectedContext).map(edge => edge.key).sort()) !==
    JSON.stringify(authoredEdges.filter(edge => !excluded.has(edge.consumer)).map(edge => edge.key).sort())) return;

  const exportKeys = (value: typeof root.moduleSemanticAnalysis, omit?: ReadonlySet<string>) => value.definitions.flatMap(definition =>
    definition.exports.flatMap(slot => omit?.has(slot.exportedStatementId) ? [] : [JSON.stringify([
      definition.statementId, slot.name, slot.kind, slot.exportedStatementId, slot.sourceSlot?.blockStatementId,
      slot.sourceSlot?.entryIndex
    ])])).sort();
  const projectedRoot = projectedContext.analysisFor(projectedContext.rootDocumentId);
  if (!projectedRoot || JSON.stringify(exportKeys(root.moduleSemanticAnalysis, excluded)) !==
    JSON.stringify(exportKeys(projectedRoot))) return;
  const retainedModuleEdges = importedUnassignedModuleGeometryEdges(projectedContext);
  if (!retainedModuleEdges ||
      JSON.stringify(retainedModuleEdges) !== JSON.stringify(moduleEdges.filter(edge => !excluded.has(edge.consumerId)))) return;
  const projected = compile(parsed, {
    ...options,
    assignedStatementIds: ids,
    assignedIntermediateIds: projectStatementIndexMap(options.assignedIntermediateIds, retained.indexes),
    assignedElementIds: projectStatementIndexMap(options.assignedElementIds, retained.indexes),
    moduleRuntimeContext: projectedContext
  });
  if (!projected.document || projected.diagnostics.some(item => item.severity === "error") ||
      [...ids].some(([index, id]) => projected.statementMap?.statementIdByStatementIndex?.get(index) !== id)) return;
  // A public fixed operand may remain deferred in Source analysis. The
  // existing edge proof identifies its exact publication; require that the
  // retained graph lowers it to that same concrete occurrence and type.
  for (const index of authoredExampleSlots) {
    const sites = authoredExampleGeometrySites(authored, root, index);
    if (!sites) return;
    for (const { consumerId, site } of sites) {
      const reference = site.reference;
      if (reference.resolution !== "deferred") continue;
      const target = reference.target;
      if (target?.kind !== "deferredModuleExport") return;
      const edges = moduleEdges.filter(edge => edge.consumerId === consumerId && edge.producerId === target.instanceStatementId &&
        edge.exportName === target.exportName && edge.argument === site.parameterKey && edge.from === site.span.start && edge.to === site.span.end);
      const edge = edges.length === 1 ? edges[0] : undefined;
      const instance = projectedContext.instanceFor(target.instanceIdentity);
      const input = projected.moduleGeometryRuntime?.resolveInputTarget?.(target, []);
      if (!edge || !instance || (input?.kind !== "drawable" && input?.kind !== "geometryValue") ||
          input.pointKey !== target.pointKey ||
          (target.stagePath && JSON.stringify(input.stagePath) !== JSON.stringify(target.stagePath)) ||
          !isModuleGeometryInterfaceAssignable(input.geometryType, target.expectedInterfaceType ?? target.expectedGeometryKind)) return;
      const path = projectedContext.runtimePathForInstance([], instance);
      const samePath = (actual: readonly string[] | undefined) =>
        actual?.length === path.length && path.every((part, ordinal) => actual[ordinal] === part);
      const origin = input.kind === "drawable" ? projected.moduleMaterialization?.originByRuntimeElementId.get(input.elementId) : undefined;
      if (origin?.kind === "moduleBody" && origin.sourceStatementId === edge.exportStatementId &&
          origin.sourceDocumentId === edge.exportDocumentId && samePath(origin.runtimeInstancePath ?? origin.instancePath)) continue;

      // Immutable local geometry can be published without a drawable. Keep
      // checking the exact export slot, then follow its existing typed binding
      // proof to a runtime value program or its already-materialized source.
      // This is evidence for an occupied argument, not candidate authority.
      const definition = projectedContext.definitionFor(instance.callee?.definitionIdentity);
      const publication = definition?.exports.find(slot => slot.kind === "geometry" && slot.name === edge.exportName &&
        slot.exportedIdentity?.documentId === edge.exportDocumentId && slot.exportedIdentity.localIdentity === edge.exportStatementId);
      const publishedValue = publication?.kind === "geometry" && !publication.category &&
        publication.sourceSlot?.targetStatementId === edge.exportStatementId && !publication.sourceSlot.geometryOperand
        ? publication.backingTarget : undefined;
      if (!definition || definition.identity?.documentId !== edge.exportDocumentId ||
          definition.statementId !== edge.exportDefinitionId || publishedValue?.kind !== "geometryValue" ||
          publishedValue.statementId !== edge.exportStatementId ||
          publishedValue.ownerModuleDefinitionStatementId !== definition.statementId) return;
      const backing = unwrapModuleGeometrySourceTarget(publishedValue).target;
      if (backing.kind === "sourceGeometry" && origin?.kind === "moduleBody" &&
          origin.sourceStatementId === backing.statementId && origin.sourceStatementIndex === backing.statementIndex &&
          (!backing.identity || backing.identity.documentId === edge.exportDocumentId) &&
          definition.bodyStatements.some(body => body.statementId === backing.statementId && body.statementIndex === backing.statementIndex) &&
          origin.sourceDocumentId === edge.exportDocumentId && samePath(origin.runtimeInstancePath ?? origin.instancePath)) continue;
      if (backing.kind !== "geometryValue" || input.kind !== "geometryValue" ||
          backing.ownerModuleDefinitionStatementId !== definition.statementId ||
          input.occurrence.sourceStatementId !== backing.statementId || !samePath(input.occurrence.instancePath) ||
          input.occurrence.mappedMemberIndex !== undefined || input.occurrence.runtimeGeneration !== undefined ||
          (input.stagePath?.length && (input.stagePath.length !== 1 || input.stagePath[0] !== "final"))) return;
      const declaration = definition.localGeometryValues.find(value => value.statementId === backing.statementId &&
        value.statementIndex === backing.statementIndex && value.declaredInterfaceType === backing.declaredInterfaceType);
      const key = geometryValueOccurrenceKey(input.occurrence);
      const program = projected.geometryValueProgram?.filter(entry => geometryValueOccurrenceKey(entry.occurrence) === key);
      if (!declaration || program?.length !== 1 || program[0]?.sourceStatementId !== declaration.statementId ||
          program[0].sourceStatementIndex !== declaration.statementIndex || program[0].declaredInterfaceType !== declaration.declaredInterfaceType ||
          program[0].lazy || projected.typedDependencyGraph?.geometryValueExecutionPositionByOccurrence.get(key) !== program[0].executionPosition) return;
    }
  }
  return { compiled: projected, excludedStatementIds: excluded };
};
