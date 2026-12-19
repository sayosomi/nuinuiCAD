import { projectAuthoringRootOnSavedGraph } from "../document/multiDocumentImportGraph";
import { analyzeMultiDocumentModuleSemantics, moduleDeclarationContributor } from "../document/multiDocumentModuleSemantics";
import type { CompileDslDocumentOptions, CompiledDslDocument } from "./dslDocument";
import { parseDslAuthoredTransformationTarget, parseDslSourceReference } from "./dslReferenceTokens";
import type { DslDiagnostic, DslStatement, ParseDslResult } from "./dslTypes";
import { projectUnassignedAuthoredStatements, sameRetainedEdges, type UnassignedReferenceDraft } from "./dslUnassignedReferenceProjection";
import { UNASSIGNED_GEOMETRY_REFERENCE_CODE, UNASSIGNED_GEOMETRY_REFERENCE_TOKEN } from "./dslUnassignedReference";
import { projectStatementIndexMap } from "./exampleSourceProjection";
import { createModuleRuntimeContext } from "./moduleRuntimeContext";
import { rootOrdinarySegmentDraftSlot, type GraphUnassignedReferenceTarget } from "./moduleUnassignedReference";
import { propertyBindingOccurrenceKey } from "../scalars/propertyBindingCompiler";
import { rootStageReferenceLayoutFor } from "./dslRootStageReferenceLayout";
import { resolveTransformationStageSelection, transformationPrefixName } from "./transformationRecipes";
import { buildSourceLexicalNamespaceIndex, resolveSourceLexicalPath } from "./sourceLexicalNamespaceIndex";

export type RootStageUnassignedPhase = {
  ownerStatementId: string;
  construction: "edge" | "extend" | "move" | "mirrorMove";
  directGroupStatementId?: string;
  exampleStatementId?: string;
  /** Private selection geometry only; never the current Canvas or Output. */
  headerCandidate: CompiledDslDocument;
  targetOwnerIds: ReadonlySet<string>;
  /** Exact known Edge operand owners; a marker cannot pick either of a sibling's endpoints. */
  edgeKnownOwnersByOrdinal?: ReadonlyMap<number, string>;
  pointOwnerIds: ReadonlySet<string>;
  slots: readonly GraphUnassignedReferenceTarget[];
};

export const rootStageSlotForPick = (compiled: CompiledDslDocument, target: {
  range: { from: number; to: number }; role: string; syntax?: string;
}) => compiled.unassignedReferenceDraft?.rootStagePhase?.slots.find(slot =>
  slot.range.from === target.range.from && slot.range.to === target.range.to &&
  slot.role === target.role && (slot.phase === "stageHeader") === (target.syntax === "transformationTarget"));

type StageStatement = Extract<DslStatement, { kind: "transformation" }>;

export const exactStageUnassignedSlots = (statement: StageStatement, authored: ParseDslResult): GraphUnassignedReferenceTarget[] => {
  const layout = rootStageReferenceLayoutFor(statement.construction);
  if (!layout || !statement.targets.length || (!layout.headerList && (
      statement.targets.length !== 1 || statement.targets[0]?.span.start !== statement.targetSpan.start ||
      statement.targets[0]?.span.end !== statement.targetSpan.end))) return [];
  const params = layout.pointParameters;
  const named = params.map(key => statement.attrs.filter(attr => attr.key === key));
  if (statement.construction === "edge") {
    const index = statement.attrs[0];
    if (statement.targets.length !== 2 || statement.attrs.length !== 1 ||
        index?.key !== "index" || index.value !== "0") return [];
  } else if (statement.attrs.length !== params.length || named.some(matches => matches.length !== 1)) return [];
  const slots: GraphUnassignedReferenceTarget[] = [];
  const collect = (value: string, logicalSpan: { start: number; end: number },
    physicalSpan: GraphUnassignedReferenceTarget["physicalSpan"] | null | undefined,
    role: GraphUnassignedReferenceTarget["role"], geometryInterface: GraphUnassignedReferenceTarget["geometryInterface"],
    phase: NonNullable<GraphUnassignedReferenceTarget["phase"]>, label: string, stageOrdinal?: number) => {
    if (value !== UNASSIGNED_GEOMETRY_REFERENCE_TOKEN) return true;
    const range = physicalSpan?.segments[0];
    if (!range || physicalSpan?.sourceRevision !== authored.sourceRevision || physicalSpan.segments.length !== 1 ||
        authored.sourceMap.source.slice(range.from, range.to) !== UNASSIGNED_GEOMETRY_REFERENCE_TOKEN) return false;
    slots.push({ label, logicalSpan, physicalSpan, range, phase, geometryInterface, role,
      ...(stageOrdinal !== undefined ? { stageOrdinal } : {}) });
    return true;
  };
  for (const [ordinal, target] of statement.targets.entries()) {
    if (!collect(target.source, target.span, statement.targetPhysicalSpans?.[ordinal], layout.headerRole,
      layout.headerGeometryInterface, "stageHeader", "target", ordinal)) return [];
  }
  for (const [parameter] of named) {
    const attr = parameter!;
    if (!collect(attr.value, { start: attr.valueStart, end: attr.valueEnd }, attr.physicalSpan,
      "geometry", "point", "stagePoint", attr.key)) return [];
  }
  return slots;
};

const exactRootStageUnassignedSlots = (statement: StageStatement, authored: ParseDslResult) =>
  statement.enclosing && statement.construction !== "extend" ? [] : exactStageUnassignedSlots(statement, authored);

export const rootStageUnassignedDiagnostic = (
  slot: GraphUnassignedReferenceTarget, statementIndex: number, line: number
): DslDiagnostic => ({
  severity: "error", code: UNASSIGNED_GEOMETRY_REFERENCE_CODE,
  message: `引数「${slot.label}」の参照が未指定です。`, line, column: 1, statementIndex,
  logicalSpan: slot.logicalSpan, physicalSpan: slot.physicalSpan, exactSpanOnly: true,
  presentation: { key: `diagnostic.${UNASSIGNED_GEOMETRY_REFERENCE_CODE}`, parameters: { parameter: slot.label } }
});

type Compile = (parsed: ParseDslResult, options: CompileDslDocumentOptions) => CompiledDslDocument;

const hasProjectionIssues = (compiled: CompiledDslDocument) =>
  [...compiled.diagnostics, ...(compiled.bindingIssueDiagnostics ?? [])].some(diagnostic => diagnostic.severity === "error" || diagnostic.severity === "warning");

export const projectRootStageUnassignedReference = (
  authored: ParseDslResult, options: CompileDslDocumentOptions, compile: Compile
): {
  draft: UnassignedReferenceDraft;
  statementIndex: number;
  stableIds: ReadonlyMap<number, string>;
  namespace: ReturnType<typeof buildSourceLexicalNamespaceIndex>;
  sourceElements: CompiledDslDocument["sourceElementsByStatementIndex"];
  ordinarySlots?: NonNullable<ReturnType<typeof rootOrdinarySegmentDraftSlot>>;
} | undefined => {
  if (options.sourcePurpose === "formal-output" || authored.diagnostics.some(diagnostic => diagnostic.severity === "error")) return;
  const operations = authored.statements.flatMap((statement, index) => statement.kind === "transformation" ? [{ index, statement }] : []);
  const operation = operations[0];
  if (operations.length !== 1 || !operation) return;
  const { index: statementIndex, statement } = operation;
  const construction = statement.construction;
  if (construction !== "edge" && construction !== "extend" && construction !== "move" && construction !== "mirrorMove") return;
  const slots = exactRootStageUnassignedSlots(statement, authored);
  const directGroup = statement.enclosing?.statementIndex;
  if (!slots.length || !options.stagedRootScalarReferenceRoles) return;
  const ordinaryGroups = new Set<number>();
  const stageContainers = new Set<number>();
  let exampleIndex: number | undefined;
  let ancestor = statement.enclosing;
  while (ancestor) {
    const index = ancestor.statementIndex;
    const declaration = authored.statements[index];
    if (declaration?.kind === "example" && !declaration.enclosing && ancestor.branch === "then") {
      exampleIndex = index;
      break;
    }
    if (declaration?.kind !== "group" || ancestor.branch !== "then" || index >= statementIndex) break;
    ancestor = declaration.enclosing;
  }
  for (const [index, item] of authored.statements.entries()) {
    const parent = item.enclosing;
    if (parent && (parent.branch !== "then" || !stageContainers.has(parent.statementIndex))) return;
    if (item.kind === "example" && index === exampleIndex && directGroup !== exampleIndex) {
      stageContainers.add(index);
      continue;
    }
    if (item.kind === "group" && directGroup !== undefined) {
      ordinaryGroups.add(index);
      stageContainers.add(index);
      continue;
    }
    if (item.kind === "blockEnd" && parent && directGroup !== undefined) continue;
    if (!(item.kind === "version" || item === statement ||
        (item.kind === "element" && !item.exported && !item.extractPart &&
          (item.category === "point" || (item.category === "line" && item.construction === "segment"))))) return;
  }
  if (directGroup !== undefined && !ordinaryGroups.has(directGroup)) return;
  const context = options.moduleRuntimeContext;
  const root = context?.documentFor(context.rootDocumentId);
  if (context && (!root || !context.graph.valid || root.statements !== authored.statements ||
      context.graph.rootSource.kind !== "root-current" || context.graph.nodes.size !== 1 ||
      context.graph.dependencyFingerprints.size || context.graph.rootSource.normalizedSource !== authored.sourceMap.source ||
      context.graph.rootSource.sourceRevision !== authored.sourceRevision)) return;
  const stableIds = root?.statementIdByStatementIndex ?? options.assignedStatementIds;
  const ordinary = context && construction === "edge" && directGroup === undefined &&
      authored.unassignedReferenceStatementIndexes?.length ? rootOrdinarySegmentDraftSlot(authored, context) : null;
  if (authored.unassignedReferenceStatementIndexes?.length && !ordinary) return;
  const ownerStatementId = stableIds?.get(statementIndex);
  const directGroupStatementId = directGroup === undefined ? undefined : stableIds?.get(directGroup);
  const exampleStatementId = exampleIndex === undefined ? undefined : stableIds?.get(exampleIndex);
  if ((exampleIndex !== undefined && !exampleStatementId) || (directGroup !== undefined && !directGroupStatementId) || !stableIds || !ownerStatementId || authored.statements.some((item, index) => item.kind !== "version" && item.kind !== "blockEnd" && !stableIds.has(index))) return;
  const namespace = root?.sourceLexicalNamespace ?? buildSourceLexicalNamespaceIndex(authored.statements, stableIds, {
    stagedAuthoredEndpoint: options.stagedRootScalarReferenceRoles
  });
  if (namespace.diagnostics.some(diagnostic => diagnostic.severity === "error")) return;
  const directScope = namespace.scopeIndex.scopeOfStatement.get(statementIndex);
  if (!directScope) return;
  const inOwnerScope = (index: number) => authored.statements[index]?.enclosing?.statementIndex === directGroup &&
    namespace.scopeIndex.scopeOfStatement.get(index) === directScope;
  // An independent ordinary hole has its own compiler proof. Withhold the
  // unfinished stage by its ID (not by substituting a legal write) to get
  // that proof; then project the union of both obligations in each frame.
  const ordinaryProof = (() => {
    if (!ordinary || !context) return;
    const withoutStage = projectUnassignedAuthoredStatements(authored, stableIds, new Set([ownerStatementId]));
    if (!withoutStage) return;
    const ids = projectStatementIndexMap(stableIds, withoutStage.indexes);
    const index = withoutStage.indexes.get(ordinary.index);
    if (!ids || index === undefined) return;
    const parsed = { ...withoutStage.parsed, unassignedReferenceStatementIndexes: [index] };
    const graph = projectAuthoringRootOnSavedGraph(context.graph, parsed, ids, [moduleDeclarationContributor]);
    if (!graph) return;
    const current = createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph, {
      stagedRootScalarReferenceRoles: options.stagedRootScalarReferenceRoles
    }));
    const result = compile(parsed, { ...options, assignedStatementIds: ids, moduleRuntimeContext: current,
      assignedElementIds: projectStatementIndexMap(options.assignedElementIds, withoutStage.indexes),
      assignedIntermediateIds: projectStatementIndexMap(options.assignedIntermediateIds, withoutStage.indexes) });
    const excluded = result.unassignedReferenceDraft?.excludedStatementIds;
    const typed = result.typedDependencyGraph;
    const projectedSlots = result.graphUnassignedReferenceTargets?.get(index);
    if (!excluded?.has(stableIds.get(ordinary.index) ?? "") || !typed ||
        projectedSlots?.length !== ordinary.slots.length ||
        JSON.stringify(projectedSlots) !== JSON.stringify(ordinary.slots)) return;
    return { excluded, typed, ids };
  })();
  if (ordinary && !ordinaryProof) return;
  const project = (excluded: ReadonlySet<string>) => {
    const combined = ordinaryProof ? new Set([...excluded, ...ordinaryProof.excluded]) : excluded;
    const retained = projectUnassignedAuthoredStatements(authored, stableIds, combined);
    if (!retained) return null;
    const ids = projectStatementIndexMap(stableIds, retained.indexes);
    if (!ids) return null;
    const graph = context && projectAuthoringRootOnSavedGraph(context.graph, retained.parsed, ids, [moduleDeclarationContributor]);
    if (context && !graph) return null;
    const projectedContext = graph && createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph, {
      stagedRootScalarReferenceRoles: options.stagedRootScalarReferenceRoles
    }));
    if (projectedContext && !projectedContext.valid) return null;
    const compiled = compile(retained.parsed, {
      ...options, assignedStatementIds: ids,
      assignedElementIds: projectStatementIndexMap(options.assignedElementIds, retained.indexes),
      assignedIntermediateIds: projectStatementIndexMap(options.assignedIntermediateIds, retained.indexes),
      moduleRuntimeContext: projectedContext || undefined
    });
    if (!compiled.document || hasProjectionIssues(compiled) || !compiled.typedDependencyGraph ||
        [...ids].some(([index, id]) => compiled.statementMap?.statementIdByStatementIndex?.get(index) !== id)) return null;
    return { compiled, indexes: retained.indexes, ids };
  };
  const header = project(new Set([ownerStatementId]));
  if (!header) return;
  const targetOwnerIds = new Set<string>();
  for (const [original, index] of header.indexes) {
    const item = authored.statements[original];
    const id = stableIds.get(original);
    const source = header.compiled.sourceElementsByStatementIndex.get(index);
    if (id && original < statementIndex && inOwnerScope(original) && item?.kind === "element" && item.construction === "segment" &&
        item.category === "line" && source?.type === "line") targetOwnerIds.add(id);
  }
  if (targetOwnerIds.size < (construction === "edge" ? 2 : 1)) return;
  const affected = new Set<string>([ownerStatementId]);
  const edgeKnownOwnersByOrdinal = construction === "edge" ? new Map<number, string>() : undefined;
  const selectsEndpoint = construction === "extend" || construction === "edge";
  for (const [ordinal, operand] of statement.targets.entries()) {
    if (slots.some(slot => slot.phase === "stageHeader" && slot.stageOrdinal === ordinal)) {
      for (const owner of targetOwnerIds) affected.add(owner);
      continue;
    }
    const ordinary = parseDslSourceReference(operand.source);
    const target = selectsEndpoint ? parseDslAuthoredTransformationTarget(operand.source)
      : ordinary.kind === "valid" ? ordinary.reference : null;
    if (!target || target.path.absolute || target.path.segments.length !== 1 || target.occurrenceIndex !== null ||
        (selectsEndpoint ? target.property !== "start" && target.property !== "end" : target.property !== null)) return;
    const lookup = resolveSourceLexicalPath(namespace, statementIndex, target.path);
    if (lookup.kind !== "resolved" || lookup.declaration.kind !== "geometry" ||
        !targetOwnerIds.has(lookup.declaration.statementId)) return;
    if (edgeKnownOwnersByOrdinal && [...edgeKnownOwnersByOrdinal.values()].includes(lookup.declaration.statementId)) return;
    edgeKnownOwnersByOrdinal?.set(ordinal, lookup.declaration.statementId);
    affected.add(lookup.declaration.statementId);
  }
  const possibleWrites = new Set(affected);
  possibleWrites.delete(ownerStatementId);
  const originalIndexes = new Map([...header.indexes].map(([original, projected]) => [projected, original]));
  const consumers = new Map<string, Set<string>>();
  const baseReaders = new Map<string, Set<string>>();
  for (const edge of header.compiled.typedDependencyGraph!.edges) {
    if (edge.reason) continue;
    const before = header.ids.get(edge.to.statementIndex);
    const after = header.ids.get(edge.from.statementIndex);
    const useStatementIndex = originalIndexes.get(edge.from.statementIndex);
    if (!before || !after || useStatementIndex === undefined) return;
    if (before === after) continue;
    // Interpret only genuine non-generated geometry-stage edges. The
    // production stage resolver distinguishes a read of the base before the
    // sole possible write from a read of its resulting prefix. Any other
    // role stays conservatively affected. Downstream of an affected reader,
    // dependencies propagate regardless of its own statement position.
    const to = edge.to;
    const stage = to.kind === "geometry-stage" && !to.occurrenceIndex && to.stagePath.length === 1
      ? to.stagePath[0] : undefined;
    const unchangedBase = possibleWrites.has(before) && to.kind === "geometry-stage" &&
      (stage === "base" || stage === "input" || (stage === "final" && resolveTransformationStageSelection({
        ownerId: to.ownerId, members: [], recipes: [], useStatementIndex,
        stageDeclarations: [{ ownerId: to.ownerId, stagePath: [transformationPrefixName(statementIndex)] }]
      }).stagePath[0] === "base"));
    const map = unchangedBase ? baseReaders : consumers;
    const children = map.get(before) ?? new Set<string>();
    children.add(after);
    map.set(before, children);
  }
  for (const id of affected) for (const consumer of consumers.get(id) ?? []) affected.add(consumer);

  if (ordinaryProof?.typed.edges.some(edge => {
    if (edge.reason) return false;
    const reader = ordinaryProof.ids.get(edge.from.statementIndex);
    const producer = ordinaryProof.ids.get(edge.to.statementIndex);
    return reader && ordinaryProof.excluded.has(reader) && (!producer || affected.has(producer));
  })) return;

  // Use the unchanged canonical A geometry as a dependency, not as an
  // available drawing. No source value or enabled flag is substituted.
  // Its existing presentation-only gate keeps it out of ordinary Canvas,
  // hit testing, bounds and Copy. The narrow header picker has its own frame.
  const internalOwners = new Set([...baseReaders].flatMap(([id, readers]) =>
    [...readers].some(reader => !affected.has(reader)) ? [id] : []));
  const independentOmitted = new Set([...affected].filter(id => !internalOwners.has(id)));
  const independent = project(independentOmitted);
  if (!independent || !sameRetainedEdges(header.compiled.typedDependencyGraph!.edges,
    independent.compiled.typedDependencyGraph!.edges, header.ids, independent.ids, independentOmitted)) return;
  const internalElementIds = new Set([...internalOwners].map(id => {
    const index = independent.compiled.statementMap?.statementIndexByStatementId?.get(id);
    return index === undefined ? undefined : independent.compiled.statementMap?.elementIdByStatementIndex.get(index);
  }));
  if (internalElementIds.has(undefined) || internalElementIds.size !== internalOwners.size) return;
  const independentDocument = independent.compiled.document!;
  const internalElements = independentDocument.elements.filter(element => internalElementIds.has(element.id));
  if (internalElements.length !== internalOwners.size || internalElements.some(element => element.visibleFromScalar ||
      independent.compiled.propertyBindings?.has(propertyBindingOccurrenceKey(
        independent.compiled.statementMap!.byElementId.get(element.id)!.statementIndex, "visible")))) return;
  const independentCandidate = internalElements.length ? {
    ...independent.compiled,
    document: { ...independentDocument, elements: independentDocument.elements.map(element => internalElementIds.has(element.id)
      ? { ...element, visible: false, activity: "hidden" as const } : element) }
  } : independent.compiled;

  // The private header chooser can show prior endpoints but no downstream
  // consumers whose authoring state depends on this unfinished stage.
  const headerOmitted = new Set([ownerStatementId]);
  for (const id of affected) if (!possibleWrites.has(id)) headerOmitted.add(id);
  const headerCandidate = headerOmitted.size === 1 ? header : project(headerOmitted);
  if (!headerCandidate || !sameRetainedEdges(header.compiled.typedDependencyGraph!.edges,
    headerCandidate.compiled.typedDependencyGraph!.edges, header.ids, headerCandidate.ids, headerOmitted)) return;
  const pointOwnerIds = new Set<string>();
  const sourceElements = new Map<number, NonNullable<ReturnType<typeof header.compiled.sourceElementsByStatementIndex.get>>>();
  for (const [original, index] of header.indexes) {
    const element = header.compiled.sourceElementsByStatementIndex.get(index);
    if (!element) continue;
    sourceElements.set(original, element);
    const id = stableIds.get(original);
    const item = authored.statements[original];
    if (id && inOwnerScope(original) && !affected.has(id) && item?.kind === "element" && item.category === "point") pointOwnerIds.add(id);
  }
  if (!pointOwnerIds.size && construction !== "edge") return;
  for (const attribute of construction === "edge" ? [] : statement.attrs) {
    if (slots.some(slot => slot.phase === "stagePoint" && slot.label === attribute.key)) continue;
    const accepted = parseDslSourceReference(attribute.value);
    if (accepted.kind !== "valid" || accepted.reference.path.absolute || accepted.reference.path.segments.length !== 1 ||
        accepted.reference.occurrenceIndex !== null || accepted.reference.property) return;
    const lookup = resolveSourceLexicalPath(namespace, statementIndex, accepted.reference.path);
    if (lookup.kind !== "resolved" || lookup.declaration.kind !== "geometry" || !pointOwnerIds.has(lookup.declaration.statementId)) return;
  }
  return {
    statementIndex, stableIds, namespace, sourceElements,
    ...(ordinary ? { ordinarySlots: ordinary } : {}),
    draft: { compiled: independentCandidate,
      excludedStatementIds: ordinaryProof ? new Set([...affected, ...ordinaryProof.excluded]) : affected,
      rootStagePhase: { ownerStatementId, construction, ...(directGroupStatementId ? { directGroupStatementId } : {}),
        ...(exampleStatementId ? { exampleStatementId } : {}), headerCandidate: headerCandidate.compiled, targetOwnerIds, pointOwnerIds, slots,
        ...(edgeKnownOwnersByOrdinal ? { edgeKnownOwnersByOrdinal } : {}) } }
  };
};
