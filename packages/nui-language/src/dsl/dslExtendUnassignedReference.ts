import { projectAuthoringRootOnSavedGraph } from "../document/multiDocumentImportGraph";
import { analyzeMultiDocumentModuleSemantics, moduleDeclarationContributor } from "../document/multiDocumentModuleSemantics";
import type { CompileDslDocumentOptions, CompiledDslDocument } from "./dslDocument";
import { parseDslAuthoredTransformationTarget, parseDslSourceReference } from "./dslReferenceTokens";
import type { DslDiagnostic, DslStatement, ParseDslResult } from "./dslTypes";
import { projectUnassignedAuthoredStatements, sameRetainedEdges, type UnassignedReferenceDraft } from "./dslUnassignedReferenceProjection";
import { UNASSIGNED_GEOMETRY_REFERENCE_CODE, UNASSIGNED_GEOMETRY_REFERENCE_TOKEN } from "./dslUnassignedReference";
import { projectStatementIndexMap } from "./exampleSourceProjection";
import { createModuleRuntimeContext } from "./moduleRuntimeContext";
import type { GraphUnassignedReferenceTarget } from "./moduleUnassignedReference";
import { propertyBindingOccurrenceKey } from "../scalars/propertyBindingCompiler";
import { resolveTransformationStageSelection, transformationPrefixName } from "./transformationRecipes";
import { buildSourceLexicalNamespaceIndex, resolveSourceLexicalPath } from "./sourceLexicalNamespaceIndex";

export type ExtendUnassignedPhase = {
  ownerStatementId: string;
  /** Private selection geometry only; never the current Canvas or Output. */
  headerCandidate: CompiledDslDocument;
  endpointOwnerIds: ReadonlySet<string>;
  pointOwnerIds: ReadonlySet<string>;
  slots: readonly GraphUnassignedReferenceTarget[];
};

export const extendPhaseSlotForPick = (compiled: CompiledDslDocument, target: {
  range: { from: number; to: number }; role: string; syntax?: string;
}) => compiled.unassignedReferenceDraft?.extendPhase?.slots.find(slot =>
  slot.range.from === target.range.from && slot.range.to === target.range.to &&
  slot.role === target.role && (slot.phase === "extendHeader") === (target.syntax === "transformationTarget"));

type ExtendStatement = Extract<DslStatement, { kind: "transformation" }>;

export const exactExtendUnassignedSlots = (statement: ExtendStatement, authored: ParseDslResult): GraphUnassignedReferenceTarget[] => {
  if (statement.construction !== "extend" || statement.enclosing || statement.targets.length !== 1 ||
      statement.targets[0]?.span.start !== statement.targetSpan.start || statement.targets[0]?.span.end !== statement.targetSpan.end) return [];
  const operand = statement.attrs.filter(attr => attr.key === "to");
  if (operand.length !== 1 || statement.attrs.length !== 1) return [];
  const to = operand[0]!;
  const slots: GraphUnassignedReferenceTarget[] = [];
  for (const [value, logicalSpan, physicalSpan, phase, label] of [
    [statement.targets[0]?.source, statement.targetSpan, statement.targetPhysicalSpans?.[0], "extendHeader", "target"],
    [to.value, { start: to.valueStart, end: to.valueEnd }, to.physicalSpan, "extendPoint", "to"]
  ] as const) {
    if (value !== UNASSIGNED_GEOMETRY_REFERENCE_TOKEN) continue;
    const range = physicalSpan?.segments[0];
    if (!range || physicalSpan?.sourceRevision !== authored.sourceRevision || physicalSpan.segments.length !== 1 ||
        authored.sourceMap.source.slice(range.from, range.to) !== UNASSIGNED_GEOMETRY_REFERENCE_TOKEN) return [];
    slots.push({ label, logicalSpan, physicalSpan, range, phase, geometryInterface: "point",
      role: phase === "extendHeader" ? "endpoint" as const : "geometry" as const });
  }
  return slots;
};

export const extendUnassignedDiagnostic = (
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

export const projectExtendUnassignedReference = (
  authored: ParseDslResult, options: CompileDslDocumentOptions, compile: Compile
): {
  draft: UnassignedReferenceDraft;
  statementIndex: number;
  stableIds: ReadonlyMap<number, string>;
  namespace: ReturnType<typeof buildSourceLexicalNamespaceIndex>;
  sourceElements: CompiledDslDocument["sourceElementsByStatementIndex"];
} | undefined => {
  if (options.sourcePurpose === "formal-output" || authored.unassignedReferenceStatementIndexes?.length ||
      authored.diagnostics.some(diagnostic => diagnostic.severity === "error")) return;
  const operations = authored.statements.flatMap((statement, index) => statement.kind === "transformation" ? [{ index, statement }] : []);
  const operation = operations[0];
  if (operations.length !== 1 || !operation) return;
  const { index: statementIndex, statement } = operation;
  const slots = exactExtendUnassignedSlots(statement, authored);
  if (!slots.length || !options.stagedRootScalarReferenceRoles ||
      authored.statements.some(item => item.enclosing ||
        !(item.kind === "version" || item === statement ||
          (item.kind === "element" && !item.exported && !item.extractPart &&
            (item.category === "point" || (item.category === "line" && item.construction === "segment")))))) return;
  const context = options.moduleRuntimeContext;
  const root = context?.documentFor(context.rootDocumentId);
  if (context && (!root || !context.graph.valid || root.statements !== authored.statements ||
      context.graph.rootSource.kind !== "root-current" || context.graph.nodes.size !== 1 ||
      context.graph.dependencyFingerprints.size || context.graph.rootSource.normalizedSource !== authored.sourceMap.source ||
      context.graph.rootSource.sourceRevision !== authored.sourceRevision)) return;
  const stableIds = root?.statementIdByStatementIndex ?? options.assignedStatementIds;
  const ownerStatementId = stableIds?.get(statementIndex);
  if (!stableIds || !ownerStatementId || authored.statements.some((item, index) => item.kind !== "version" && !stableIds.has(index))) return;
  const namespace = root?.sourceLexicalNamespace ?? buildSourceLexicalNamespaceIndex(authored.statements, stableIds, {
    stagedAuthoredEndpoint: options.stagedRootScalarReferenceRoles
  });
  if (namespace.diagnostics.some(diagnostic => diagnostic.severity === "error")) return;
  const project = (excluded: ReadonlySet<string>) => {
    const retained = projectUnassignedAuthoredStatements(authored, stableIds, excluded);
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
  const endpointOwnerIds = new Set<string>();
  for (const [original, index] of header.indexes) {
    const item = authored.statements[original];
    const id = stableIds.get(original);
    const source = header.compiled.sourceElementsByStatementIndex.get(index);
    if (id && original < statementIndex && item?.kind === "element" && item.construction === "segment" &&
        item.category === "line" && source?.type === "line") endpointOwnerIds.add(id);
  }
  if (!endpointOwnerIds.size) return;
  const affected = new Set<string>([ownerStatementId]);
  if (slots.some(slot => slot.phase === "extendHeader")) {
    for (const owner of endpointOwnerIds) affected.add(owner);
  } else {
    const target = parseDslAuthoredTransformationTarget(statement.targets[0]!.source);
    if (!target || target.path.absolute || target.path.segments.length !== 1 || target.occurrenceIndex !== null ||
        (target.property !== "start" && target.property !== "end")) return;
    const lookup = resolveSourceLexicalPath(namespace, statementIndex, target.path);
    if (lookup.kind !== "resolved" || lookup.declaration.kind !== "geometry" ||
        !endpointOwnerIds.has(lookup.declaration.statementId)) return;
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
    if (id && !affected.has(id) && item?.kind === "element" && item.category === "point") pointOwnerIds.add(id);
  }
  if (!pointOwnerIds.size) return;
  if (!slots.some(slot => slot.phase === "extendPoint")) {
    const accepted = parseDslSourceReference(statement.attrs.find(attribute => attribute.key === "to")!.value);
    if (accepted.kind !== "valid" || accepted.reference.path.absolute || accepted.reference.path.segments.length !== 1 ||
        accepted.reference.occurrenceIndex !== null || accepted.reference.property) return;
    const lookup = resolveSourceLexicalPath(namespace, statementIndex, accepted.reference.path);
    if (lookup.kind !== "resolved" || lookup.declaration.kind !== "geometry" || !pointOwnerIds.has(lookup.declaration.statementId)) return;
  }
  return {
    statementIndex, stableIds, namespace, sourceElements,
    draft: { compiled: independentCandidate, excludedStatementIds: affected,
      extendPhase: { ownerStatementId, headerCandidate: headerCandidate.compiled, endpointOwnerIds, pointOwnerIds, slots } }
  };
};
