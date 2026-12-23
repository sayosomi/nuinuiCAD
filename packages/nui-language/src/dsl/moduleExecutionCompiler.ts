import { createExampleDrawingStyleResolver } from "./exampleSourceProjection";
import { isContainerElementType } from "../model/containers";
import { elementTypesWithoutOwnDrawableGeometry } from "../model/elementActivity";
import { createCadElement } from "../model/elementFactory";
import { createNameIndex, resolveId } from "./dslReferences";
import { sourceStyleIdsForStatement } from "./sourceLexicalNamespaceIndex";
import { isCompilableDslStatement } from "./dslCompilationGuard";
import type {
  ElementNameContext } from "../model/elementNames";
import type { NameIndex } from "./dslReferences";
import type {
  CompileDslContext,
  CompileDslResult,
  DslAttribute,
  DslDiagnostic,
  DslStatement
} from "./dslTypes";
import type {
  CadElement,
  Layout,
  PrintOutput,
  SvgOutput
} from "../types/geometry";
import type { DslMajorVersion } from "./dslVersion";
import { materializedRuntimeElementId, type MaterializedExecutionStatement, type ModuleMaterialization } from "./moduleMaterialization";
import { encodeIdentityTuple } from "../document/identityTuple";
import type { ModuleRuntimeContext } from "./moduleRuntimeContext";
import type { ModuleGeometryRuntimeCompilation } from "./moduleGeometryRuntime";
import type { DslGeometryResolverOverrides } from "./dslApplyArgs";

/** Root knot identities are authored identities, shared by materializations
 * of that declaration; each runtime element still has its own owner ID.
 * This fallback is available only to the exact graph statement, never to
 * a guessed index/name or a different document's declaration. */
export const graphRootBezierKnotOwner = (
  runtime: ModuleRuntimeContext | undefined, statement: DslStatement, statementIndex: number, statementId: string | undefined
): string | undefined => {
  const graph = runtime?.graph;
  const source = graph?.rootSource;
  const root = graph?.nodes.get(graph.rootDocumentId);
  if (statement.kind !== "element" || statement.type !== "bezierCurve" ||
      !runtime?.valid || !graph?.valid || !source || root?.artifact.source !== source ||
      !statementId || root.artifact.statementIdByStatementIndex.get(statementIndex) !== statementId ||
      root.artifact.parsed.statements[statementIndex] !== statement) return;
  return encodeIdentityTuple([graph.rootDocumentId, statementId]);
};

/** A graph-backed materialization must prove the authored owner and its
 * concrete call chain. Saved-source knots retain the occurrence namespace
 * and fingerprint; root-source knots use the authored owner, just like the
 * interactive source reconciler. No arbitrary declaration name is identity. */
const authoredBezierKnotOwner = (
  entry: MaterializedExecutionStatement, context: CompileDslContext, materialization: ModuleMaterialization
): string | undefined => {
  if (entry.type !== "bezierCurve") return;
  const runtimeContext = context.moduleRuntimeContext, graph = runtimeContext?.graph;
  const origin = entry.origin, runtime = entry.runtimeIdentity;
  if (!origin) return graphRootBezierKnotOwner(context.moduleRuntimeContext,entry.statement,entry.sourceStatementIndex,entry.sourceStatementId);
  const sourceId = origin.sourceDocumentId, path = origin.runtimeInstancePath;
  if (!runtimeContext?.valid || !graph?.valid || origin.kind !== "moduleBody" || !sourceId ||
      runtime?.kind !== "moduleBody" || origin.sourceIdentity?.documentId !== sourceId ||
      origin.sourceIdentity.localIdentity !== entry.sourceStatementId || !path?.length ||
      runtime.key !== encodeIdentityTuple(["moduleBody", ...path, entry.sourceStatementId]) ||
      entry.runtimeElementId !== materializedRuntimeElementId("moduleBody", [...path, entry.sourceStatementId])) return;
  const node = graph.nodes.get(sourceId), location = origin.sourceLocation, source = node?.artifact.source;
  if (!node || !source || !location || location.source.documentId !== sourceId ||
      node.artifact.statementIdByStatementIndex.get(entry.sourceStatementIndex) !== entry.sourceStatementId ||
      node.artifact.parsed.statements[entry.sourceStatementIndex] !== entry.statement ||
      location.range.from !== entry.statement.documentRange.from || location.range.to !== entry.statement.documentRange.to) return;

  // Each call is backed by its exact semantic occurrence and resolved import
  // edge (when crossing documents), not merely by the defining source file
  // also being imported elsewhere in the graph.
  let doc = graph.rootDocumentId;
  let definition: string | null = null;
  for (let i=0;i<path.length;i++) {
    const prefix=path.slice(0,i+1);
    const callOrigin=materialization.originByRuntimeElementId.get(materializedRuntimeElementId("moduleInstance",prefix));
    const call=runtimeContext.instanceFor(callOrigin?.sourceIdentity);
    const callee=call?.callee?.definitionIdentity;
    if (callOrigin?.kind !== "moduleInstance" || callOrigin.sourceDocumentId !== doc ||
        callOrigin.sourceIdentity?.documentId !== doc || callOrigin.sourceIdentity.localIdentity !== callOrigin.sourceStatementId ||
        !call || call.calleeResolution !== "resolved" || !callee ||
        call.statementId !== callOrigin.sourceStatementId || call.statementIndex !== callOrigin.sourceStatementIndex ||
        call.callerModuleDefinitionStatementId !== definition ||
        (definition !== null && call.callerModuleDefinitionIdentity?.documentId !== doc) ||
        encodeIdentityTuple(runtimeContext.runtimePathForInstance(prefix.slice(0,-1),call)) !== encodeIdentityTuple(prefix)) return;
    if (callee.documentId !== doc) {
      const importSite=call.authoredCalleeImport;
      if (!importSite || !graph.edges.some(edge=>edge.status==="resolved"&&edge.importerDocumentId===doc&&
          edge.importIdentity.localIdentity===importSite.statementId&&edge.targetDocumentId===callee.documentId)) return;
    }
    doc=callee.documentId; definition=callee.localIdentity;
  }
  if (doc !== sourceId || definition !== origin.moduleDefinitionStatementId) return;
  if (source.kind === "root-current") {
    if (location.source.kind !== "root-current" || location.source.sourceRevision !== source.sourceRevision) return;
    return graphRootBezierKnotOwner(context.moduleRuntimeContext,entry.statement,entry.sourceStatementIndex,entry.sourceStatementId);
  }
  if (location.source.kind !== "dependency-saved" ||
      location.source.savedSourceFingerprint !== source.savedSourceFingerprint ||
      graph.dependencyFingerprints.get(sourceId) !== source.savedSourceFingerprint) return;
  return encodeIdentityTuple([sourceId, source.savedSourceFingerprint, entry.runtimeElementId]);
};

type ApplyStatement = (
  element: CadElement,
  statement: DslStatement,
  index: NameIndex,
  diagnostics: DslDiagnostic[],
  elementsForExpressions: CadElement[],
  nameContext: ElementNameContext,
  majorVersion?: DslMajorVersion,
  geometryResolvers?: DslGeometryResolverOverrides,
  statementIndex?: number
) => CadElement;

type BuildSourceOutputModel = (input: {
  moduleGeometryRuntime?: ModuleGeometryRuntimeCompilation;
  statements: DslStatement[];
  elements: CadElement[];
  nameIndex: NameIndex;
  sourceNamespace?: import("./sourceLexicalNamespaceIndex").SourceLexicalNamespaceIndex;
  moduleSemanticAnalysis?: CompileDslContext["moduleSemanticAnalysis"];
  moduleRuntimeContext?: CompileDslContext["moduleRuntimeContext"];
  elementIdByStatementIndex: ReadonlyMap<number, string>;
  stableStatementIdByIndex?: ReadonlyMap<number, string>;
  diagnostics: DslDiagnostic[];
  includeStatement: (statement: DslStatement, statementIndex: number) => boolean;
}) => {
  layouts: Layout[];
  printOutputs: PrintOutput[];
  svgOutputs: SvgOutput[];
  layoutIdsByStatementIndex: Map<number, string>;
  outputIdsByStatementIndex: Map<number, string>;
};

const attr = (attrs: DslAttribute[], key: string) => attrs.find((item) => item.key === key)?.value;

const warning = (line: number, message: string, code: string): DslDiagnostic => ({
  severity: "warning",
  line,
  column: 1,
  message,
  code,
  presentation: { key: `diagnostic.${code}` }
});

const moduleInstanceGates = (entry: MaterializedExecutionStatement) => {
  const statement = entry.statement;
  if (statement.kind !== "moduleInstance") return undefined;
  const valueFor = (name: string) => statement.options.find((option) => option.name === name)?.value.toLowerCase();
  const enabled = valueFor("enabled");
  const visible = valueFor("visible");
  return {
    ...(enabled === "true" || enabled === "false" ? { enabled: enabled === "true" } : {}),
    ...(visible === "true" || visible === "false" ? { visible: visible === "true" } : {})
  };
};

/** Compile a materialized execution plan through the ordinary element path. */
export const compileMaterializedExecution = ({
  statements,
  context,
  diagnostics,
  buildSourceOutputModel,
  materialization,
  moduleGeometryRuntime,
  applyStatement,
  resolveStyleIdsForEntry
}: {
  statements: DslStatement[];
  context: CompileDslContext;
  diagnostics: DslDiagnostic[];
  materialization: ModuleMaterialization;
  moduleGeometryRuntime?: ModuleGeometryRuntimeCompilation;
  resolveStyleIdsForEntry?: (ids: string[], entry: MaterializedExecutionStatement) => string[];
  applyStatement: ApplyStatement;
  buildSourceOutputModel: BuildSourceOutputModel;
}): CompileDslResult => {
  const documentMode = context.mode === "document";
  const existing = documentMode ? [] : context.elements;
  const executionStatements = materialization.executionStatements;
  const exampleStyleFor = createExampleDrawingStyleResolver(
    statements, context.stableStatementIdByIndex,
    context.sourceLexicalResolution?.sourceNamespace, context.moduleRuntimeContext?.rootDocumentId
  );
  const createBase = (entry: MaterializedExecutionStatement) => {
    const base = createCadElement(entry.type, existing, { createId: () => entry.runtimeElementId });
    const name = entry.statement.name || (entry.type === "moduleInstance" ? base.name : "");
    const runtime = context.moduleRuntimeContext;
    const documentId = entry.origin?.sourceDocumentId ?? runtime?.rootDocumentId;
    // Materialized references were resolved in their authoring document, not the caller.
    const namespace = entry.origin?.sourceDocumentId
      ? runtime?.documentFor(documentId)?.sourceLexicalNamespace
      : context.sourceLexicalResolution?.sourceNamespace;
    const authoredStyleIds = sourceStyleIdsForStatement(namespace, entry.statement, entry.sourceStatementIndex, documentId);
    const styleIds = authoredStyleIds && (resolveStyleIdsForEntry?.(authoredStyleIds, entry) ?? authoredStyleIds);
    const exampleDrawingStyle = !entry.origin && !isContainerElementType(entry.type) &&
      !elementTypesWithoutOwnDrawableGeometry.has(entry.type) ? exampleStyleFor(entry.sourceStatementIndex) : undefined;
    return {
      ...base,
      name,
      ...(entry.statement.modifierNames?.length ? { modifierNames: [...entry.statement.modifierNames] } : {}),
      ...(styleIds !== undefined ? { modifierSourceIdentities: styleIds } : {}),
      ...(exampleDrawingStyle ? { exampleDrawingStyle } : {}),
      ...(entry.parentGroupId ? { parentGroupId: entry.parentGroupId } : {}),
      ...(entry.conditionalBranch ? { conditionalBranch: entry.conditionalBranch } : {}),
      ...(entry.type === "moduleInstance" ? moduleInstanceGates(entry) : {})
    } as CadElement;
  };

  let placeholderElements = executionStatements.map(createBase);
  const scopeKeyOf = (entry: MaterializedExecutionStatement) => {
    // Root module instances are opaque containers in the caller namespace.
    // Their body children belong only to the instance-local scope below.
    if ((entry.runtimeInstancePath ?? entry.instancePath).length === 0 || (
      entry.origin?.kind === "moduleInstance" &&
      entry.origin.callerModuleDefinitionStatementId === null
    )) return "root";
    return `instance:${JSON.stringify(entry.runtimeInstancePath ?? entry.instancePath)}`;
  };
  const entryScopeKeys = executionStatements.map(scopeKeyOf);
  // Elements retain execution-statement order through both placeholder states.
  // Partition once with the existing scope keys, preserving each scope's order
  // without scanning unrelated scopes or rebuilding entry-array prefixes.
  const elementsByScope = (elements: CadElement[]) => {
    const groups = new Map<string, CadElement[]>();
    elements.forEach((element, entryIndex) => {
      const key = entryScopeKeys[entryIndex];
      const group = groups.get(key);
      if (group) group.push(element);
      else groups.set(key, [element]);
    });
    return groups;
  };
  const placeholderElementsByScope = elementsByScope(placeholderElements);
  const scopeIndexOf = (scopeKey: string, elements: CadElement[]) => createNameIndex(
    scopeKey === "root" ? [...existing, ...elements] : elements,
    scopeKey === "root" && context.sourceLexicalResolution
      ? context.sourceLexicalResolution
      : undefined
  );
  const preliminaryIndexes = new Map<string, NameIndex>();
  for (const [scopeKey, scopedElements] of placeholderElementsByScope) {
    preliminaryIndexes.set(scopeKey, scopeIndexOf(scopeKey, scopedElements));
  }
  placeholderElements = placeholderElements.map((element, entryIndex) => {
    const entry = executionStatements[entryIndex];
    if (entry.parentGroupId || entry.sourceBlockChild || entry.type === "moduleInstance") return element;
    const parentToken = attr(entry.statement.attrs, "parent");
    const preliminaryIndex = preliminaryIndexes.get(entryScopeKeys[entryIndex]);
    if (!preliminaryIndex) throw new Error(`compileMaterializedExecution: missing scope ${entryScopeKeys[entryIndex]}`);
    return parentToken
      ? {
          ...element,
          parentGroupId: resolveId(parentToken, preliminaryIndex, entry.statement.line, diagnostics, element)
        }
      : element;
  });

  const finalElementsByScope = elementsByScope(placeholderElements);
  const indexesByScope = new Map<string, NameIndex>();
  for (const [scopeKey, scopedElements] of finalElementsByScope) {
    indexesByScope.set(scopeKey, scopeIndexOf(scopeKey, scopedElements));
  }
  if (!indexesByScope.has("root")) indexesByScope.set("root", scopeIndexOf("root", []));
  const rootIndex = indexesByScope.get("root");
  if (!rootIndex) throw new Error("compileMaterializedExecution: missing root name scope");
  const compiledElements = placeholderElements.map((base, entryIndex) => {
    const entry = executionStatements[entryIndex];
    if (entry.type === "moduleInstance") return base;
    const index = indexesByScope.get(entryScopeKeys[entryIndex]);
    if (!index) throw new Error(`compileMaterializedExecution: missing scope ${entryScopeKeys[entryIndex]}`);

    let effectiveStatement = entry.statement;
    if (entry.sourceBlockChild && attr(entry.statement.attrs, "parent")) {
      diagnostics.push(warning(
        entry.statement.line,
        "ブロック内の parent= 属性は無視されます。",
        "ignored-parent-in-block"
      ));
      effectiveStatement = { ...entry.statement, attrs: entry.statement.attrs.filter((item) => item.key !== "parent") };
    }
    const compiled = applyStatement(
      base,
      effectiveStatement,
      index,
      diagnostics,
      index.elements,
      index.nameContext,
      context.majorVersion,
      {
        ...moduleGeometryRuntime?.resolversByRuntimeElementId.get(entry.runtimeElementId),
        stagedRootScalarReferenceRoles: context.stagedRootScalarReferenceRoles,
        authoredBezierKnotOwner: authoredBezierKnotOwner(entry, context, materialization),
        assignedIntermediateIds: !entry.origin?.sourceDocumentId || entry.origin.sourceDocumentId === context.moduleRuntimeContext?.rootDocumentId
          ? context.assignedIntermediateIds?.get(entry.sourceStatementIndex) : undefined
      },
      entry.sourceStatementIndex
    );
    return {
      ...compiled,
      ...(entry.parentGroupId ? { parentGroupId: entry.parentGroupId } : {}),
      ...(entry.conditionalBranch ? { conditionalBranch: entry.conditionalBranch } : {})
    };
  });

  const insertionIndex = documentMode
    ? 0
    : Math.min(Math.max(context.insertionIndex ?? existing.length, 0), existing.length);
  const elements = documentMode
    ? compiledElements
    : [
        ...existing.slice(0, insertionIndex),
        ...compiledElements,
        ...existing.slice(insertionIndex)
      ];
  const selectedElementIds = compiledElements.map((element) => element.id);
  // Runtime-only instance containers are placement targets, not source geometry.
  const placementIds = new Map(materialization.elementIdBySourceStatementIndex);
  for (const entry of materialization.executionStatements) {
    if (entry.type === "moduleInstance" && entry.instancePath.length === 1) {
      placementIds.set(entry.sourceStatementIndex, entry.runtimeElementId);
    }
  }
  const outputModel = buildSourceOutputModel({
    moduleGeometryRuntime,
    statements,
    elements,
    nameIndex: rootIndex,
    sourceNamespace: context.sourceLexicalResolution?.sourceNamespace,
    moduleSemanticAnalysis: context.moduleSemanticAnalysis,
    moduleRuntimeContext: context.moduleRuntimeContext,
    elementIdByStatementIndex: placementIds,
    stableStatementIdByIndex: context.stableStatementIdByIndex,
    diagnostics,
    includeStatement: (_statement, statementIndex) => isCompilableDslStatement(statements, statementIndex)
  });

  return {
    elements,
    selectedElementId: selectedElementIds[0] ?? null,
    selectedElementIds,
    layouts: outputModel.layouts,
    printOutputs: outputModel.printOutputs,
    svgOutputs: outputModel.svgOutputs,
    evaluationLimitIndex: materialization.evaluationLimitIndex,
    diagnostics,
    changedCount: selectedElementIds.length,
    elementIdsByStatementIndex: new Map(materialization.elementIdBySourceStatementIndex),
    layoutIdsByStatementIndex: outputModel.layoutIdsByStatementIndex,
    outputIdsByStatementIndex: outputModel.outputIdsByStatementIndex,
    moduleMaterialization: materialization,
    moduleGeometryRuntime
  };
};
