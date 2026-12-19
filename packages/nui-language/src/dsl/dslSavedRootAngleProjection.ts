import { bindingIdForStableStatementId } from "../scalars/bindingCatalog";
import { analyzeMultiDocumentModuleSemantics, moduleDeclarationContributor } from "../document/multiDocumentModuleSemantics";
import { projectAuthoringRootOnSavedGraph } from "../document/multiDocumentImportGraph";
import type { CompileDslDocumentOptions, CompiledDslDocument } from "./dslDocument";
import { projectStatementIndexMap } from "./exampleSourceProjection";
import type { GraphUnassignedReferenceTarget } from "./moduleUnassignedReference";
import { createModuleRuntimeContext, type ModuleRuntimeContext, type ModuleRuntimeDocument } from "./moduleRuntimeContext";
import { unwrapModuleGeometrySourceTarget, type ModuleGeometryReferenceSemantic, type ModuleScalarExpressionSemantic,
  type ModuleSourceTarget } from "./moduleSemanticTypes";
import { projectUnassignedAuthoredStatements } from "./dslUnassignedReferenceProjection";
import { isUnassignedScalarGeometryName } from "./dslScalarGeometryUnassignedCall";
import { resolveSourceLexicalPath } from "./sourceLexicalNamespaceIndex";
import type { DslSpan, ParseDslResult } from "./dslTypes";

type Edge = { consumer: string; producer: string; key: string };

const authoredEdges = (root: ModuleRuntimeDocument, seed: string) => {
  const { moduleSemanticAnalysis: analysis, statementIdByStatementIndex: ids } = root;
  const edges: Edge[] = [];
  const identity = (statementIndex: number, statementId: string, targetIdentity: {
    documentId: string; localIdentity: string;
  } | undefined) => targetIdentity?.documentId === root.documentId &&
    targetIdentity.localIdentity === statementId && ids.get(statementIndex) === statementId;
  const addTarget = (consumer: string, target: ModuleSourceTarget | null, site: string | number | null, span: DslSpan,
    pointKey?: string) => {
    if (!target) return false;
    const details = [
      "category" in target ? target.category : null, pointKey ?? ("pointKey" in target ? target.pointKey : null),
      "stagePath" in target ? target.stagePath : null, "property" in target ? target.property : null
    ];
    let producer: string;
    let member: unknown;
    switch (target.kind) {
      case "documentBinding":
      case "sourceGeometry":
      case "sourceGeometryProperty":
        if (!identity(target.statementIndex, target.statementId, target.identity)) return false;
        producer = target.statementId;
        break;
      case "deferredModuleExport":
      case "deferredModuleExportProperty":
      case "deferredModuleScalarExport": {
        if (!identity(target.instanceStatementIndex, target.instanceStatementId, target.instanceIdentity)) return false;
        const instance = analysis.instancesByStatementId.get(target.instanceStatementId);
        if (!instance?.callee?.definitionIdentity || instance.calleeResolution !== "resolved") return false;
        producer = target.instanceStatementId;
        member = [instance.callee.definitionIdentity, target.exportName,
          "exportedIdentity" in target ? target.exportedIdentity : null];
        break;
      }
      default: return false;
    }
    edges.push({ consumer, producer, key: JSON.stringify([consumer, producer, site, span, target.kind, details, member]) });
    return true;
  };
  const geometry = (consumer: string, ref: ModuleGeometryReferenceSemantic, site: string | number | null): boolean => {
    if (ref.resolution !== "resolved" && ref.resolution !== "deferred") return false;
    if (ref.coordinate) return !!ref.coordinate.x && !!ref.coordinate.y &&
      scalar(consumer, ref.coordinate.x, `${site}:x`) && scalar(consumer, ref.coordinate.y, `${site}:y`);
    if (!ref.target) return false;
    const { target, pointKey } = unwrapModuleGeometrySourceTarget(ref.target);
    return addTarget(consumer, target, site, ref.span, pointKey);
  };
  const scalar = (consumer: string, expr: ModuleScalarExpressionSemantic, site: string | number | null): boolean =>
    !!expr.type && !expr.optionalMembers?.length && !expr.localArgumentOccurrences?.size && !expr.staticNames?.length &&
    expr.references.every(ref => ref.resolution === "resolved" && addTarget(consumer, ref.target, site, ref.span)) &&
    expr.geometryProperties.every(ref => (ref.resolution === "resolved" || ref.resolution === "deferred") &&
      addTarget(consumer, ref.target, site, ref.span)) &&
    expr.geometryBuiltinArguments.every(arg => geometry(consumer, arg.reference, `${site}:${arg.argumentIndex}`));

  // The same compiler source sites supply all three kinds of dependency:
  // scalar→scalar, geometry→scalar, and scalar→geometry/instance.
  for (const [consumer, entry] of analysis.rootScalarExpressionsByStatementId) {
    if (consumer !== seed && !scalar(consumer, entry.expression, entry.parameterKey)) return;
  }
  for (const [consumer, entries] of analysis.rootElementScalarExpressionsByStatementId) {
    if (!entries.every(entry => scalar(consumer, entry.expression, entry.parameterKey))) return;
  }
  for (const [consumer, entries] of analysis.rootGeometryReferencesByStatementId) {
    if (!entries.every(entry => entry.runtimeOnly || geometry(consumer, entry.reference, entry.parameterKey))) return;
  }
  for (const instance of analysis.instances) {
    for (const binding of instance.parameterBindings) {
      if (binding.state !== "supplied") continue;
      const value = binding.value;
      if (!value || !(value.kind === "scalar" ? scalar(instance.statementId, value.expression, binding.parameterIndex)
        : value.kind === "geometry" && geometry(instance.statementId, value.reference, binding.parameterIndex))) return;
    }
  }
  return edges;
};

export const projectSavedRootAngle = (
  authored: ParseDslResult, options: CompileDslDocumentOptions, base: CompiledDslDocument,
  compile: (parsed: ParseDslResult, options: CompileDslDocumentOptions) => CompiledDslDocument,
  context: ModuleRuntimeContext, root: ModuleRuntimeDocument, index: number,
  targets: Map<number, readonly GraphUnassignedReferenceTarget[]>, fixed: ReadonlySet<number>
) => {
  const ids = root.statementIdByStatementIndex;
  const seed = ids.get(index);
  if (!seed || !base.sourceLexicalNamespace) return;
  const edges = authoredEdges(root, seed);
  if (!edges) return;
  const readers = new Map<string, Set<string>>();
  for (const { producer, consumer } of edges) {
    const entries = readers.get(producer) ?? new Set<string>();
    entries.add(consumer);
    readers.set(producer, entries);
  }
  const excluded = new Set([seed]);
  for (const id of excluded) for (const consumer of readers.get(id) ?? []) excluded.add(consumer);
  if ([...fixed].some(at => {
    const id = ids.get(at);
    return !id || excluded.has(id);
  })) return;
  const retained = projectUnassignedAuthoredStatements(authored, ids, excluded);
  const projectedIds = retained && projectStatementIndexMap(ids, retained.indexes);
  if (!retained || !projectedIds) return;
  const graph = projectAuthoringRootOnSavedGraph(context.graph, retained.parsed, projectedIds, [moduleDeclarationContributor]);
  if (!graph || graph.rootSource !== context.graph.rootSource || graph.dependencyFingerprints !== context.graph.dependencyFingerprints) return;
  const projected = createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true }));
  const projectedRoot = projected.documentFor(root.documentId);
  const projectedEdges = projectedRoot && authoredEdges(projectedRoot, seed);
  if (!projected.valid || !projectedEdges || edges.some(edge => excluded.has(edge.producer) && !excluded.has(edge.consumer)) ||
      JSON.stringify(projectedEdges.map(edge => edge.key).sort()) !==
      JSON.stringify(edges.filter(edge => !excluded.has(edge.consumer)).map(edge => edge.key).sort())) return;
  const originalElementIds = new Map([...base.sourceElementsByStatementIndex].map(([at, element]) => [at, element.id]));
  const compiled = compile(retained.parsed, { ...options, assignedStatementIds: projectedIds,
    assignedElementIds: projectStatementIndexMap(originalElementIds, retained.indexes), moduleRuntimeContext: projected });
  if (!compiled.document || compiled.diagnostics.some(d => d.severity === "error" || d.severity === "warning") ||
      [...projectedIds].some(([at, id]) => compiled.statementMap?.statementIdByStatementIndex?.get(at) !== id)) return;
  const namespace = base.sourceLexicalNamespace;
  const points = new Map(authored.statements.flatMap((statement, at) => {
    if (statement.enclosing || statement.kind !== "element" || statement.category !== "point" ||
        statement.extractPart || !isUnassignedScalarGeometryName(statement.name)) return [];
    const keptIndex = retained.indexes.get(at);
    const id = originalElementIds.get(at);
    const lookup = resolveSourceLexicalPath(namespace, index, { absolute: false, segments: [statement.name] });
    return keptIndex !== undefined && id && compiled.sourceElementsByStatementIndex.get(keptIndex)?.id === id &&
      lookup.kind === "resolved" && lookup.declaration.kind === "geometry" && lookup.declaration.statement === statement &&
      lookup.declaration.statementIndex === at && lookup.declaration.statementId === ids.get(at)
      ? [[statement.name, id] as const] : [];
  }));
  if (!points.size) return;
  return { targets, ids, draft: { compiled, excludedStatementIds: excluded, missingScalarGeometryOwnerStatementId: seed,
    missingScalarGeometryBindingId: bindingIdForStableStatementId(seed), savedRootAnglePoints: points } };
};
