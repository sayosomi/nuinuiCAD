import type { DslModuleArgument, DslStatement, ParseDslResult } from "./dslTypes";
import type { ModuleRuntimeContext, ModuleRuntimeDocument } from "./moduleRuntimeContext";
import { unassignedReferenceForOrdinaryArgument, UNASSIGNED_GEOMETRY_REFERENCE_TOKEN } from "./dslUnassignedReference";

export type GraphUnassignedReferenceTarget = {
  label: string;
  logicalSpan: DslModuleArgument["valueSpan"];
  physicalSpan: NonNullable<DslModuleArgument["valuePhysicalSpan"]>;
  geometryInterface: "point" | "line" | "path";
  role: "geometry" | "endpoint";
  range: { from: number; to: number };
  exampleInstanceIds?: readonly string[];
};

/**
 * The original graph may have incomplete-value diagnostics. Its current,
 * document-qualified callee and saved signature still own the authored slot;
 * this proof alone does not authorize materialization or candidate geometry.
 */
export const resolveImportedUnassignedModuleArguments = (
  authored: ParseDslResult,
  context: ModuleRuntimeContext,
  statementIndex: number
) => {
  const { graph, analysis, rootDocumentId } = context;
  const root = context.documentFor(rootDocumentId);
  const source = graph.rootSource;
  if (!graph.valid || analysis.graph !== graph || graph.rootDocumentId !== rootDocumentId ||
      !root || root.source !== source || source.normalizedSource !== authored.sourceMap.source ||
      source.sourceRevision !== authored.sourceRevision) return [];
  const statement = authored.statements[statementIndex];
  if (!statement || statement.kind !== "moduleInstance" || root.statements[statementIndex] !== statement) return [];
  const statementId = root.statementIdByStatementIndex.get(statementIndex);
  if (!statementId) return [];
  const instance = root.moduleSemanticAnalysis.instancesByStatementId.get(statementId);
  if (!instance || instance.statementIndex !== statementIndex ||
      instance.identity?.documentId !== rootDocumentId || instance.identity.localIdentity !== statementId ||
      instance.calleeResolution !== "resolved") return [];
  const callerId = instance.callerModuleDefinitionStatementId;
  const exampleInstanceIds = callerId
    ? exampleInstancesForBodyStatement(authored, root, statement, statementId, callerId)
    : undefined;
  if (callerId && !exampleInstanceIds?.length) return [];
  const imported = instance.authoredCalleeImport;
  const callee = instance.callee;
  const definitionId = callee?.definitionIdentity;
  if (!imported || !definitionId || definitionId.documentId === rootDocumentId) return [];
  const defining = context.documentFor(definitionId.documentId);
  const location = callee.definitionLocation;
  if (defining?.source.kind !== "dependency-saved" || location?.source.kind !== "dependency-saved" ||
      location.source.documentId !== defining.source.documentId ||
      location.source.savedSourceFingerprint !== defining.source.savedSourceFingerprint ||
      graph.dependencyFingerprints.get(definitionId.documentId) !== defining.source.savedSourceFingerprint ||
      !graph.edges.some(edge => edge.status === "resolved" && edge.importerDocumentId === rootDocumentId &&
        edge.importIdentity.localIdentity === imported.statementId && edge.targetDocumentId === definitionId.documentId)) return [];
  const definition = context.definitionFor(definitionId);
  if (!definition || definition.statementId !== definitionId.localIdentity) return [];

  const counts = namedArgumentCounts(statement);
  return statement.arguments.flatMap((argument) => {
    if (!argument.label || counts.get(argument.label) !== 1 || argument.value !== UNASSIGNED_GEOMETRY_REFERENCE_TOKEN) return [];
    const matches = definition.parameters.filter(parameter => parameter.name === argument.label);
    const parameter = matches[0];
    const kind = parameter?.type?.kind;
    if (matches.length !== 1 || !parameter?.required || (kind !== "point" && kind !== "line" && kind !== "path")) return [];
    const physical = argument.valuePhysicalSpan;
    const range = physical?.segments[0];
    if (!range || physical.sourceRevision !== authored.sourceRevision || physical.segments.length !== 1 ||
        source.normalizedSource.slice(range.from, range.to) !== UNASSIGNED_GEOMETRY_REFERENCE_TOKEN) return [];
    return [{ argument, definitionId, parameterIndex: parameter.parameterIndex, label: argument.label,
      logicalSpan: argument.valueSpan, physicalSpan: physical, geometryInterface: kind, role: "geometry" as const, range, ...(exampleInstanceIds ? { exampleInstanceIds } : {}) }];
  });
};

/** Resolve only a private authored drawable slot inside the definition
 * of at least one exact direct same-file Example instance. */
export const resolveExampleModuleUnassignedReferences = (
  authored: ParseDslResult, context: ModuleRuntimeContext, statementIndex: number
): GraphUnassignedReferenceTarget[] => {
  const root = context.documentFor(context.rootDocumentId);
  const statement = authored.statements[statementIndex];
  if (!context.graph.valid || context.analysis.graph !== context.graph || !root || root.source !== context.graph.rootSource ||
      authored.sourceRevision !== context.graph.rootSource.sourceRevision || authored.sourceMap !== context.graph.nodes.get(context.rootDocumentId)?.artifact.parsed.sourceMap ||
      statement?.kind !== "element" || statement.exported || root.statements[statementIndex] !== statement) return [];
  const statementId = root.statementIdByStatementIndex.get(statementIndex);
  const exampleInstanceIds = statementId ? exampleInstancesForBodyStatement(authored, root, statement, statementId) : [];
  if (!exampleInstanceIds?.length) return [];
  return statement.attrs.flatMap((attribute) => {
    const marker = unassignedReferenceForOrdinaryArgument(statement, attribute);
    const physicalSpan = attribute.physicalSpan;
    const range = physicalSpan?.segments[0];
    if (!marker || !physicalSpan || physicalSpan.sourceRevision !== authored.sourceRevision ||
        physicalSpan.segments.length !== 1 || !range ||
        authored.sourceMap.source.slice(range.from, range.to) !== UNASSIGNED_GEOMETRY_REFERENCE_TOKEN) return [];
    return [{ label: attribute.key, logicalSpan: { start: attribute.valueStart, end: attribute.valueEnd },
      physicalSpan, geometryInterface: marker.geometryInterface, role: marker.role, range,
      exampleInstanceIds }];
  });
};

const exampleInstancesForBodyStatement = (
  authored: ParseDslResult, root: ModuleRuntimeDocument, statement: DslStatement, statementId: string, expectedDefinitionId?: string
) => {
  let owner = statement.enclosing;
  while (owner && authored.statements[owner.statementIndex]?.kind === "group") {
    owner = authored.statements[owner.statementIndex]?.enclosing;
  }
  if (!owner || authored.statements[owner.statementIndex]?.kind !== "moduleDefinition") return [];
  const ownerId = root.statementIdByStatementIndex.get(owner.statementIndex);
  if (expectedDefinitionId && expectedDefinitionId !== ownerId) return [];
  const definition = ownerId && root.moduleSemanticAnalysis.definitionsByStatementId.get(ownerId);
  if (!definition || definition.identity?.documentId !== root.documentId ||
      !definition.bodyStatementIds.includes(statementId) || definition.exports.some(slot => slot.exportedStatementId === statementId)) return [];
  return root.moduleSemanticAnalysis.instances.flatMap(instance => {
    const source = authored.statements[instance.statementIndex];
    return instance.identity?.documentId === root.documentId && instance.calleeResolution === "resolved" &&
      instance.callee?.definitionIdentity?.documentId === root.documentId &&
      instance.callee.definitionIdentity.localIdentity === ownerId &&
      source?.kind === "moduleInstance" && source.enclosing &&
      authored.statements[source.enclosing.statementIndex]?.kind === "example" ? [instance.statementId] : [];
  });
};

export const resolveGraphUnassignedReferences = (
  authored: ParseDslResult, context: ModuleRuntimeContext, index: number
): GraphUnassignedReferenceTarget[] => {
  switch (authored.statements[index]?.kind) {
    case "moduleInstance": return resolveImportedUnassignedModuleArguments(authored, context, index);
    case "element": return resolveExampleModuleUnassignedReferences(authored, context, index);
    default: return [];
  }
};

const namedArgumentCounts = (statement: Extract<DslStatement, { kind: "moduleInstance" }>) => {
  const counts = new Map<NonNullable<DslModuleArgument["label"]>, number>();
  for (const { label } of statement.arguments) {
    if (label) counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return counts;
};

/** Recover geometry consumers from the semantic owner before runtime export
 * materialization. The edge is from the exact authored consumer to the
 * instance and its checked defining export, not to a generated element ID. */
export const importedUnassignedModuleGeometryEdges = (context: ModuleRuntimeContext) => {
  const root = context.documentFor(context.rootDocumentId);
  if (!root || context.analysis.graph !== context.graph || !context.graph.valid) return null;
  const indexById = root.statementMap.statementIndexByStatementId;
  if (!indexById) return null;
  const edges: {
    consumerId: string; producerId: string; exportDefinitionId: string; exportStatementId: string;
    exportName: string; argument: string | null; from: number; to: number;
  }[] = [];
  const { rootDocumentId } = context;
  const sitesByOwner = new Map(root.moduleSemanticAnalysis.rootGeometryReferencesByStatementId);
  for (const definition of root.moduleSemanticAnalysis.definitions) {
    for (const body of definition.bodyStatements) sitesByOwner.set(body.statementId, body.geometryReferences);
  }
  for (const [consumerId, sites] of sitesByOwner) {
    const index = indexById.get(consumerId);
    const consumer = index === undefined ? undefined : root.statements[index];
    for (const site of sites) {
      const target = site.reference.target;
      if (target?.kind !== "deferredModuleExport" || site.runtimeOnly ||
          target.instanceIdentity?.documentId !== rootDocumentId) continue;
      const instance = context.instanceFor(target.instanceIdentity);
      const definition = context.definitionFor(instance?.callee?.definitionIdentity);
      const publication = definition?.exports.filter(item => item.kind === "geometry" &&
        item.name === target.exportName && item.exportedIdentity?.documentId === target.exportedIdentity?.documentId &&
        item.exportedIdentity?.localIdentity === target.exportedIdentity?.localIdentity);
      if (!consumer || !instance || !definition?.identity || !target.exportedIdentity ||
          instance.statementId !== target.instanceStatementId || instance.statementIndex !== target.instanceStatementIndex ||
          publication?.length !== 1) return null;
      edges.push({ consumerId, producerId: instance.statementId, exportDefinitionId: definition.identity.localIdentity,
        exportStatementId: target.exportedIdentity.localIdentity, exportName: target.exportName,
        argument: site.parameterKey, from: site.span.start, to: site.span.end });
    }
  }
  return edges;
};
