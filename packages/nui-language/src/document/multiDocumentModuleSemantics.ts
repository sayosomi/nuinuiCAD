import { collectTransformationPrefixDeclarationsForSource } from "../dsl/dslCompiler";
import { resolveTransformationStageSelection } from "../dsl/transformationRecipes";
import { analyzeModuleSemantics, moduleOwnerIndexOf } from "../dsl/moduleSemanticAnalysis";
import {
  moduleSemanticIdentityKey,
  type ExternalModuleSemanticTarget,
  type ModuleCallEdge,
  type ModuleSemanticAnalysis,
  type ModuleDefinitionSemantic,
  type ModuleInstanceSemantic
} from "../dsl/moduleSemanticTypes";
import {
  recursiveDocumentQualifiedModuleInstanceIds,
  type DocumentQualifiedModuleCallEdge
} from "../dsl/moduleCallGraph";
import {
  createGraphExternalNamespaceResolver,
  type MultiDocumentDeclarationContributor,
  type MultiDocumentGraphNode,
  type MultiDocumentImportGraph
} from "./multiDocumentImportGraph";
import {
  qualifySemanticIdentity,
  qualifySourceLocation,
  sourceIdentityOf,
  type DocumentId,
  type DocumentQualifiedSemanticIdentity,
  type DocumentQualifiedSourceLocation
} from "./multiDocumentPrimitives";
import type { MultiDocumentPublicApiEntry } from "./multiDocumentPublicApi";
import { parseDslAuthoredGeometryOperandReference, parseDslSourceReference } from "../dsl/dslReferenceTokens";
import { resolveSourceGeneratedPart, resolveSourceLexicalPath } from "../dsl/sourceLexicalNamespaceIndex";
import type { DslDiagnostic, DslDiagnosticPresentation } from "../dsl/dslTypes";
import { scalarExpressionTypeOfDslValueType } from "../dsl/dslValueTypes";
import { bindingIdForStableStatementId } from "../scalars/bindingCatalog";
import {
  buildModuleDocumentationMetadata,
  moduleDocumentationLineStarts,
  type ModuleDocumentationMetadata
} from "../dsl/moduleDocumentation";

/** Production family contributor for direct top-level Module declarations.
 * The graph remains family-neutral; it invokes this contributor through its
 * existing declaration-contributor seam. */
export const moduleDeclarationContributor: MultiDocumentDeclarationContributor<ModuleDocumentationMetadata> = ({
  source,
  parsed,
  statementIdByStatementIndex
}) => {
  const lineStarts = moduleDocumentationLineStarts(parsed.sourceMap.source);
  return parsed.statements.flatMap((statement, statementIndex) => {
    if (statement.kind !== "moduleDefinition" || statement.enclosing || !statement.name) return [];
    const statementId = statementIdByStatementIndex.get(statementIndex);
    if (!statementId) return [];
    const nameSegments = statement.namePhysicalSpan?.segments;
    const range = nameSegments && nameSegments.length > 0
      ? { from: nameSegments[0]!.from, to: nameSegments.at(-1)!.to }
      : { from: statement.documentRange.from, to: statement.documentRange.to };
    const documentation = buildModuleDocumentationMetadata({
      statements: parsed.statements,
      spans: {
        sourceMap: parsed.sourceMap,
        logicalStatementByRangeFrom: parsed.logicalStatementByRangeFrom
      },
      definitionStatementIndex: statementIndex,
      parameterIndexes: statement.parameters.map((_, parameterIndex) => parameterIndex),
      exports: parsed.statements.flatMap((candidate, candidateIndex) => {
        const exported = (candidate.kind === "typedDeclaration" || candidate.kind === "element") && candidate.exported;
        const candidateId = statementIdByStatementIndex.get(candidateIndex);
        return exported && candidate.enclosing?.statementIndex === statementIndex && candidateId
          ? [{ statementIndex: candidateIndex, statementId: candidateId }]
          : [];
      }),
      lineStarts
    });
    return [{
      identity: qualifySemanticIdentity(source.documentId, statementId),
      family: "module" as const,
      name: statement.name,
      declaration: qualifySourceLocation(sourceIdentityOf(source), range),
      exported: statement.exported,
      ...(documentation ? { metadata: documentation } : {})
    }];
  });
};

export type MultiDocumentModuleSemanticDiagnostic = {
  code: "module-recursion" | "module-semantic-invalid" | "module-undefined-geometry-reference";
  isolatedExtractPart?: DslDiagnostic["isolatedExtractPart"];
  message: string;
  presentation?: DslDiagnosticPresentation;
  location: DocumentQualifiedSourceLocation;
  relatedLocations?: readonly DocumentQualifiedSourceLocation[];
};

export type MultiDocumentModuleSemanticAnalysis = {
  graph: MultiDocumentImportGraph;
  valid: boolean;
  /** The only semantic error admitted to graph-backed Canvas evaluation. */
  isolatedRootTransformCopyDiagnostic?: DslDiagnostic;
  root: ModuleSemanticAnalysis | null;
  analysesByDocument: ReadonlyMap<DocumentId, ModuleSemanticAnalysis>;
  definitions: readonly ModuleDefinitionSemantic[];
  instances: readonly ModuleInstanceSemantic[];
  callEdges: readonly DocumentQualifiedModuleCallEdge[];
  diagnostics: readonly MultiDocumentModuleSemanticDiagnostic[];
};

const localIdentity = (identity: DocumentQualifiedSemanticIdentity<string>) => identity.localIdentity;

const sourceLocationForStatement = (
  node: MultiDocumentGraphNode,
  statementIndex: number,
  preferName = false
): DocumentQualifiedSourceLocation | null => {
  const statement = node.artifact.parsed.statements[statementIndex];
  if (!statement) return null;
  const physical = preferName ? statement.namePhysicalSpan : statement.physicalSpan;
  const segments = physical?.segments;
  const range = segments && segments.length > 0
    ? { from: segments[0]!.from, to: segments.at(-1)!.to }
    : statement.documentRange
      ? { from: statement.documentRange.from, to: statement.documentRange.to }
      : null;
  return range ? qualifySourceLocation(sourceIdentityOf(node.artifact.source), range) : null;
};

const postOrderNodes = (graph: MultiDocumentImportGraph): MultiDocumentGraphNode[] => {
  const visited = new Set<DocumentId>();
  const ordered: MultiDocumentGraphNode[] = [];
  const visit = (node: MultiDocumentGraphNode) => {
    if (visited.has(node.documentId)) return;
    visited.add(node.documentId);
    for (const edge of node.imports) {
      if (edge.status !== "resolved" || !edge.targetDocumentId) continue;
      const target = graph.nodes.get(edge.targetDocumentId);
      if (target) visit(target);
    }
    ordered.push(node);
  };
  const root = graph.nodes.get(graph.rootDocumentId);
  if (root) visit(root);
  for (const node of graph.nodes.values()) visit(node);
  return ordered;
};

const logicalTextByStatementIndex = (node: MultiDocumentGraphNode) => {
  const result = new Map<number, string>();
  for (const [statementIndex, statement] of node.artifact.parsed.statements.entries()) {
    const logical = node.artifact.parsed.logicalStatementByRangeFrom.get(statement.documentRange.from);
    if (logical) result.set(statementIndex, logical.logicalText);
  }
  return result;
};

const documentScalarBindingsFor = (node: MultiDocumentGraphNode) => new Map(
  node.artifact.parsed.statements.flatMap((statement, statementIndex) => {
    if (
      statement.kind !== "typedDeclaration" ||
      moduleOwnerIndexOf(node.artifact.parsed.statements, statementIndex) !== null ||
      !scalarExpressionTypeOfDslValueType(statement.valueType)
    ) return [];
    const statementId = node.artifact.statementIdByStatementIndex.get(statementIndex);
    return statementId
      ? [[statementIndex, { bindingId: bindingIdForStableStatementId(statementId), statementId }] as const]
      : [];
  })
);

const callEdgeFor = (
  node: MultiDocumentGraphNode,
  edge: ModuleCallEdge
): DocumentQualifiedModuleCallEdge => ({
  caller: qualifySemanticIdentity(node.documentId, edge.callerModuleDefinitionStatementId),
  callee: edge.calleeIdentity ?? qualifySemanticIdentity(
    node.documentId,
    edge.calleeModuleDefinitionStatementId
  ),
  instance: qualifySemanticIdentity(node.documentId, edge.instanceStatementId),
  callerModuleDefinitionStatementId: edge.callerModuleDefinitionStatementId,
  calleeModuleDefinitionStatementId: edge.calleeModuleDefinitionStatementId,
  instanceStatementId: edge.instanceStatementId
});

const isolatedRootTransformCopySourceLocation = (
  graph: MultiDocumentImportGraph,
  node: MultiDocumentGraphNode,
  analysis: ModuleSemanticAnalysis,
  diagnostic: DslDiagnostic
): DocumentQualifiedSourceLocation | null => {
  const ownership = diagnostic.isolatedExtractPart;
  const source = node.artifact.source;
  if (node.documentId !== graph.rootDocumentId || source !== graph.rootSource || source.kind !== "root-current" ||
    diagnostic.severity !== "error" || diagnostic.code !== "module-undefined-geometry-reference" ||
    ownership?.boundary !== "source" || ownership.sourceDocumentId !== source.documentId ||
    node.artifact.statementIdByStatementIndex.get(ownership.statementIndex) !== ownership.sourceStatementId) return null;

  const statements = node.artifact.parsed.statements;
  const member = statements[ownership.statementIndex];
  if (member?.kind !== "element" || member.extractPart?.declaration !== "transformCopy" ||
    member.sourceRevision !== source.sourceRevision || member.exported) return null;
  const declaration = statements[member.extractPart.declarationIndex];
  if (declaration?.kind !== "extract" || declaration.declaration !== "transformCopy" || declaration.enclosing) return null;
  const part = declaration.parts[member.extractPart.partIndex];
  const span = diagnostic.physicalSpan;
  if (part?.kind !== "source" || part.name !== member.name || !span ||
    span.sourceRevision !== source.sourceRevision || span.segments.length !== 1) return null;
  const [range] = span.segments;
  const partSpan = part.sourcePhysicalSpan;
  if (partSpan?.sourceRevision !== span.sourceRevision || partSpan.segments.length !== 1 ||
    partSpan.segments[0]?.from !== range.from || partSpan.segments[0]?.to !== range.to) return null;

  const sites = analysis.rootGeometryReferencesByStatementId.get(ownership.sourceStatementId) ?? [];
  const matching = sites.filter(site => !site.runtimeOnly &&
    site.span.start === part.sourceSpan.start && site.span.end === part.sourceSpan.end);
  if (matching.length !== 1 || matching[0].reference.resolution !== "undefined" ||
    matching[0].reference.target !== null || matching[0].reference.source !== part.source) return null;
  const authored = analysis.stagedRootScalarReferenceRoles
    ? parseDslAuthoredGeometryOperandReference(part.source) : null;
  const parsed = authored ? { kind: "valid" as const, reference: authored } : parseDslSourceReference(part.source);
  if (parsed.kind !== "valid") return null;
  const { path, occurrenceIndex, property, postfix } = parsed.reference;
  if (path.absolute || occurrenceIndex !== null || property !== null) return null;
  const namedPart = postfix?.[0];
  if (analysis.stagedRootScalarReferenceRoles &&
      (!authored || path.segments.length !== 1 || postfix?.length !== 1 || namedPart?.kind !== "member")) return null;
  if (!analysis.stagedRootScalarReferenceRoles && path.segments.length !== 2) return null;
  const index = node.artifact.sourceLexicalNamespace;
  const namespace = resolveSourceLexicalPath(index, ownership.statementIndex, {
    absolute: false, segments: path.segments.slice(0, 1)
  });
  if (namespace.kind !== "resolved" || namespace.declaration.statement.kind !== "extract" ||
    namespace.declaration.statement.declaration !== "extract" || namespace.declaration.statement.enclosing) return null;
  if (authored && namedPart?.kind === "member" &&
      resolveSourceGeneratedPart(index, namespace.declaration, namedPart.name).kind !== "undefined") return null;

  return qualifySourceLocation(sourceIdentityOf(source), range);
};

/** Analyze every exact graph artifact with its own lexical namespace and
 * external resolver. Dependencies are analyzed first so imported call
 * parameter slots are supplied by the defining document's semantic result. */
export const analyzeMultiDocumentModuleSemantics = (
  graph: MultiDocumentImportGraph,
  options: { stagedRootScalarReferenceRoles?: true } = {}
): MultiDocumentModuleSemanticAnalysis => {
  options = { ...options, stagedRootScalarReferenceRoles: true };
  const analysesByDocument = new Map<DocumentId, ModuleSemanticAnalysis>();
  const recordDefaults = new Map<import("../scalars/bindingCatalog").BindingId, import("../dsl/moduleSemanticTypes").ModuleRecordDefaultSemantic>();
  const diagnostics: MultiDocumentModuleSemanticDiagnostic[] = [];

  for (const node of postOrderNodes(graph)) {
    if (!node.valid) continue;
    const externalNamespaceResolver = createGraphExternalNamespaceResolver(graph, node.documentId);
    const externalModuleResolver = (member: { value: unknown }): ExternalModuleSemanticTarget | null => {
      const entry = member.value as MultiDocumentPublicApiEntry<ModuleDocumentationMetadata> | null;
      if (!entry || entry.family !== "module") return null;
      const defining = analysesByDocument.get(entry.identity.documentId);
      const definition = defining?.definitionsByStatementId.get(localIdentity(entry.identity));
      if (!defining || !definition) return null;
      return {
        identity: entry.identity as DocumentQualifiedSemanticIdentity<import("../document/statementIdentity").StatementIdentity>,
        declaration: entry.declaration,
        definitionStatementId: definition.statementId,
        definitionStatementIndex: definition.statementIndex,
        name: definition.name,
        parameters: definition.parameters,
        definition,
        ...(entry.metadata ? { documentation: entry.metadata } : {})
      };
    };
    const prefixes = collectTransformationPrefixDeclarationsForSource({
      statements: node.artifact.parsed.statements,
      stableStatementIdByIndex: node.artifact.statementIdByStatementIndex,
      sourceNamespace: node.artifact.sourceLexicalNamespace,
      stagedAuthoredEndpoint: options.stagedRootScalarReferenceRoles
    });
    const analysis = analyzeModuleSemantics({
      statements: node.artifact.parsed.statements,
      stableStatementIdByIndex: node.artifact.statementIdByStatementIndex,
      sourceNamespace: node.artifact.sourceLexicalNamespace,
      stagedRootScalarReferenceRoles: options.stagedRootScalarReferenceRoles,
      spans: {
        sourceMap: node.artifact.parsed.sourceMap,
        logicalStatementByRangeFrom: node.artifact.parsed.logicalStatementByRangeFrom
      },
      logicalTextByStatementIndex: logicalTextByStatementIndex(node),
      documentScalarBindings: documentScalarBindingsFor(node),
      documentId: node.documentId,
      source: sourceIdentityOf(node.artifact.source),
      externalNamespaceResolver,
      externalModuleResolver,
      resolveGeometryStageSelection: ({ statementId, members, useStatementIndex }) => resolveTransformationStageSelection({
        ownerId: statementId, members, useStatementIndex, recipes: [],
        stageDeclarations: prefixes.get(statementId)
      }),
      externalRecordDefaultResolver: key => recordDefaults.get(key),
      externalRecordDefinitionResolver: (documentId, identity) => graph.nodes.get(documentId)
        ?.artifact.sourceLexicalNamespace.recordSemanticAnalysis?.definitionsByStatementId.get(identity)
    });
    analysesByDocument.set(node.documentId, analysis);
    for (const [key, definition] of analysis.recordDefaults ?? []) recordDefaults.set(key, definition);
  }

  const definitions = [...analysesByDocument.values()].flatMap((analysis) => analysis.definitions);
  const instances = [...analysesByDocument.values()].flatMap((analysis) => analysis.instances);
  const callEdges = [...analysesByDocument.entries()].flatMap(([documentId, analysis]) => {
    const node = graph.nodes.get(documentId);
    return node ? analysis.callEdges.map((edge) => callEdgeFor(node, edge)) : [];
  });
  const recursiveIds = recursiveDocumentQualifiedModuleInstanceIds(definitions, callEdges);
  for (const identity of recursiveIds) {
    const instance = instances.find((candidate) => candidate.identity && moduleSemanticIdentityKey(candidate.identity) === identity);
    if (!instance) continue;
    const location = instance.location ?? (
      graph.nodes.get(instance.documentId!)
        ? sourceLocationForStatement(graph.nodes.get(instance.documentId!)!, instance.statementIndex)
        : null
    );
    if (!location) continue;
    const relatedLocations = callEdges
      .filter((edge) => recursiveIds.has(moduleSemanticIdentityKey(edge.instance)))
      .map((edge) => {
        const related = instances.find((candidate) => candidate.identity && moduleSemanticIdentityKey(candidate.identity) === moduleSemanticIdentityKey(edge.instance));
        return related?.location ?? null;
      })
      .filter((value): value is DocumentQualifiedSourceLocation => value !== null);
    diagnostics.push({
      code: "module-recursion",
      message: `module recursion は許可されていません:「${instance.name}」。`,
      presentation: { key: "diagnostic.module-recursion", parameters: { name: instance.name } },
      location,
      ...(relatedLocations.length > 0 ? { relatedLocations } : {})
    });
  }

  const isolatedRootTransformCopyDiagnostics: DslDiagnostic[] = [];
  const semanticDiagnostics = [...analysesByDocument.entries()].flatMap(([documentId, analysis]) => {
    const node = graph.nodes.get(documentId);
    if (!node) return [];
    return analysis.diagnostics
      .filter((diagnostic) => diagnostic.code !== "module-recursion")
      .flatMap((diagnostic): MultiDocumentModuleSemanticDiagnostic[] => {
      const isolatedLocation = isolatedRootTransformCopySourceLocation(graph, node, analysis, diagnostic);
      if (isolatedLocation) {
        isolatedRootTransformCopyDiagnostics.push(diagnostic);
        return [{
          code: "module-undefined-geometry-reference",
          isolatedExtractPart: diagnostic.isolatedExtractPart,
          message: diagnostic.message,
          ...(diagnostic.presentation ? { presentation: diagnostic.presentation } : {}),
          location: isolatedLocation
        }];
      }
      const statement = node.artifact.parsed.statements.find((candidate) => candidate.line === diagnostic.line);
      const location = statement
        ? sourceLocationForStatement(node, node.artifact.parsed.statements.indexOf(statement))
        : null;
      return location
        ? [{
            code: "module-semantic-invalid",
            message: diagnostic.message,
            presentation: diagnostic.presentation ?? { key: "diagnostic.module-semantic-invalid" },
            location
          }]
        : [];
    });
  });
  diagnostics.push(...semanticDiagnostics);
  const [isolatedRootTransformCopyDiagnostic] = isolatedRootTransformCopyDiagnostics;
  const evaluationOnly = graph.valid && diagnostics.length === 1 && isolatedRootTransformCopyDiagnostics.length === 1 &&
    [...analysesByDocument.values()].every(analysis =>
      analysis.diagnostics.every(diagnostic => diagnostic.severity !== "error" || diagnostic === isolatedRootTransformCopyDiagnostic)
    );

  return {
    graph,
    valid: graph.valid && diagnostics.length === 0,
    ...(evaluationOnly ? { isolatedRootTransformCopyDiagnostic } : {}),
    root: analysesByDocument.get(graph.rootDocumentId) ?? null,
    analysesByDocument,
    definitions,
    instances,
    callEdges,
    diagnostics
  };
};

/** Backward-friendly verb for callers that already call local analysis
 * through `analyze...Semantics`. */
export const analyzeMultiDocumentModuleGraph = analyzeMultiDocumentModuleSemantics;
