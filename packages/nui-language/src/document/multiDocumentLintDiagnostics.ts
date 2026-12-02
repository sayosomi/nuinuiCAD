import type { DslValueType } from "../dsl/dslValueTypes";
import type { ModuleRecordValueExpressionSemantic } from "../dsl/moduleSemanticTypes";
import { parseDslReferenceToken } from "../dsl/dslReferenceTokens";
import { resolveSourceLexicalPath } from "../dsl/sourceLexicalNamespaceIndex";
import type { DslDiagnosticPresentation } from "../dsl/dslTypes";
import {
  analyzeMultiDocumentModuleSemantics,
  type MultiDocumentModuleSemanticAnalysis
} from "./multiDocumentModuleSemantics";
import {
  reExportReferenceOccurrencesForNode,
  type MultiDocumentSemanticOccurrence,
  type MultiDocumentSemanticOccurrenceIndex
} from "./multiDocumentLanguageQueries";
import {
  createGraphExternalNamespaceResolver,
  type MultiDocumentGraphNode,
  type MultiDocumentImportDirective,
  type MultiDocumentImportGraph
} from "./multiDocumentImportGraph";
import {
  sourceIdentityOf,
  type DocumentQualifiedSemanticIdentity,
  type DocumentQualifiedSourceLocation
} from "./multiDocumentPrimitives";

export const MULTI_DOCUMENT_LINT_DIAGNOSTIC_CODES = {
  unusedImport: "unused-import"
} as const;

export type MultiDocumentLintDiagnostic = {
  severity: "warning";
  code: typeof MULTI_DOCUMENT_LINT_DIAGNOSTIC_CODES.unusedImport;
  message: string;
  presentation: DslDiagnosticPresentation;
  location: DocumentQualifiedSourceLocation;
};

export type MultiDocumentLintAnalysisInput = {
  graph: MultiDocumentImportGraph<unknown>;
  moduleAnalysis?: MultiDocumentModuleSemanticAnalysis;
  occurrenceIndex?: MultiDocumentSemanticOccurrenceIndex;
};

const identityKey = (identity: DocumentQualifiedSemanticIdentity<string>): string =>
  `${String(identity.documentId)}\u0000${identity.localIdentity}`;

const sourceIdentityKey = (source: ReturnType<typeof sourceIdentityOf>): string =>
  source.kind === "root-current"
    ? `${source.kind}\u0000${String(source.documentId)}\u0000${source.sourceRevision}`
    : `${source.kind}\u0000${String(source.documentId)}\u0000${String(source.savedSourceFingerprint)}`;

const exactSourceIdentity = (
  left: ReturnType<typeof sourceIdentityOf>,
  right: ReturnType<typeof sourceIdentityOf>
): boolean => sourceIdentityKey(left) === sourceIdentityKey(right);

const exactGraphProof = (graph: MultiDocumentImportGraph<unknown>): boolean => {
  if (!graph.valid || graph.diagnostics.length > 0 || graph.rootDocumentId !== graph.rootSource.documentId) return false;
  const root = graph.nodes.get(graph.rootDocumentId);
  if (!root || !root.valid || !root.publicApi.valid || root.artifact.source !== graph.rootSource) return false;
  if (
    root.artifact.source.kind !== "root-current" ||
    root.artifact.source.normalizedSource.includes("\r") ||
    root.artifact.source.sourceRevision !== graph.rootSource.sourceRevision
  ) return false;

  for (const [documentId, node] of graph.nodes) {
    if (
      !node.valid ||
      !node.publicApi.valid ||
      node.artifact.source.normalizedSource.includes("\r") ||
      node.artifact.source.documentId !== documentId
    ) return false;
    if (documentId === graph.rootDocumentId) {
      if (node.artifact.source !== graph.rootSource) return false;
    } else if (
      node.artifact.source.kind !== "dependency-saved" ||
      graph.dependencyFingerprints.get(documentId) !== node.artifact.source.savedSourceFingerprint
    ) return false;
  }

  return graph.edges.every((edge) => edge.status === "resolved" && edge.targetDocumentId !== undefined);
};

const exactSemanticProof = (
  graph: MultiDocumentImportGraph<unknown>,
  analysis: MultiDocumentModuleSemanticAnalysis,
  occurrenceIndex?: MultiDocumentSemanticOccurrenceIndex
): boolean => {
  if (
    analysis.graph !== graph ||
    !analysis.valid ||
    analysis.diagnostics.length > 0 ||
    analysis.analysesByDocument.size !== graph.nodes.size ||
    (occurrenceIndex && (
      occurrenceIndex.graph !== graph ||
      !occurrenceIndex.valid ||
      occurrenceIndex.sourceByDocument.size !== graph.nodes.size
    ))
  ) return false;

  for (const [documentId, node] of graph.nodes) {
    const documentAnalysis = analysis.analysesByDocument.get(documentId);
    const activeSource = occurrenceIndex?.sourceByDocument.get(documentId);
    if (
      !documentAnalysis ||
      documentAnalysis.documentId !== documentId ||
      (occurrenceIndex && (!activeSource ||
        !exactSourceIdentity(sourceIdentityOf(node.artifact.source), sourceIdentityOf(activeSource)))) ||
      (documentAnalysis.source !== undefined &&
        !exactSourceIdentity(documentAnalysis.source, sourceIdentityOf(node.artifact.source)))
    ) return false;

    for (const instance of documentAnalysis.instances) {
      const statement = node.artifact.parsed.statements[instance.statementIndex];
      const statementId = node.artifact.statementIdByStatementIndex.get(instance.statementIndex);
      if (
        !statement ||
        statement.kind !== "moduleInstance" ||
        !statementId ||
        statementId !== instance.statementId ||
        (instance.documentId !== undefined && instance.documentId !== documentId) ||
        (instance.identity !== undefined &&
          (instance.identity.documentId !== documentId || instance.identity.localIdentity !== instance.statementId))
      ) return false;
    }
  }

  return true;
};

const importDirectiveForIdentity = (
  node: MultiDocumentGraphNode<unknown>,
  identity: DocumentQualifiedSemanticIdentity<string>
): MultiDocumentImportDirective | null => {
  if (identity.documentId !== node.documentId) return null;
  const directive = node.artifact.imports.find((candidate) =>
    candidate.identity.localIdentity === identity.localIdentity
  );
  return directive ?? null;
};

const addReExportUses = (
  graph: MultiDocumentImportGraph<unknown>,
  occurrences: Iterable<MultiDocumentSemanticOccurrence>,
  used: Set<string>
): void => {
  for (const occurrence of occurrences) {
    if (occurrence.kind !== "reference") continue;
    const node = graph.nodes.get(occurrence.identity.documentId);
    const directive = node ? importDirectiveForIdentity(node, occurrence.identity) : null;
    if (directive) used.add(identityKey(directive.identity));
  }
};

const addDirectModuleUses = (
  graph: MultiDocumentImportGraph<unknown>,
  analysis: MultiDocumentModuleSemanticAnalysis,
  used: Set<string>
): void => {
  for (const [documentId, node] of graph.nodes) {
    const documentAnalysis = analysis.analysesByDocument.get(documentId);
    if (!documentAnalysis) return;
    const externalNamespaceResolver = createGraphExternalNamespaceResolver(graph, documentId);
    for (const instance of documentAnalysis.instances) {
      if (instance.calleeResolution !== "resolved" || !instance.callee) continue;
      const statement = node.artifact.parsed.statements[instance.statementIndex];
      if (!statement || statement.kind !== "moduleInstance" || statement.moduleName.length === 0) continue;
      const path = parseDslReferenceToken(statement.moduleName);
      if (path.segments.length < 2) continue;
      const lookup = resolveSourceLexicalPath(
        node.artifact.sourceLexicalNamespace,
        instance.statementIndex,
        path,
        { externalNamespaceResolver }
      );
      if (lookup.kind !== "external") continue;
      const directive = node.artifact.imports.find((candidate) =>
        candidate.identity.localIdentity === lookup.namespace.statementId
      );
      if (directive) used.add(identityKey(directive.identity));
    }
  }
};

/** Type/constructor names have no @ value-reference occurrence. Account for
 * them from the canonical parsed types and checked record expressions. */
const addRecordUses = (graph: MultiDocumentImportGraph, analysis: MultiDocumentModuleSemanticAnalysis, used: Set<string>) => {
  for (const [documentId, node] of graph.nodes) {
    const resolver = createGraphExternalNamespaceResolver(graph, documentId);
    const markRecordName = (statementIndex: number, name: string) => {
      const path = parseDslReferenceToken(name);
      if (path.segments.length !== 2) return;
      const lookup = resolveSourceLexicalPath(node.artifact.sourceLexicalNamespace, statementIndex, path, { externalNamespaceResolver: resolver });
      if (lookup.kind === "external" && (lookup.member.value as { family?: string }).family === "record") {
        used.add(identityKey({ documentId, localIdentity: lookup.namespace.statementId }));
      }
    };
    const markRecordType = (index: number, type: DslValueType | null | undefined): void => {
      if (type?.kind === "record") markRecordName(index, type.name);
      else if (type?.kind === "array") markRecordType(index, type.elementType);
      else if (type?.kind === "optional") markRecordType(index, type.valueType);
    };
    for (const [index, statement] of node.artifact.parsed.statements.entries()) {
      if (statement.kind === "typedDeclaration") markRecordType(index, statement.valueType);
      else if (statement.kind === "recordDefinition") for (const field of statement.fields) markRecordType(index, field.type);
      else if (statement.kind === "moduleDefinition") for (const parameter of statement.parameters) markRecordType(index, parameter.valueType);
      else if (statement.kind === "element") for (const carry of statement.forCarries ?? []) markRecordType(index, carry.valueType);
    }
    const markRecordExpression = (index: number, expression: ModuleRecordValueExpressionSemantic | null | undefined): void => {
      if (expression?.kind === "constructor") {
        markRecordName(index, expression.constructor.name);
        for (const field of expression.constructor.fields) if (field.valueExpression?.kind === "record") markRecordExpression(index, field.valueExpression.expression);
      } else if (expression?.kind === "if") {
        markRecordExpression(index, expression.thenBranch); markRecordExpression(index, expression.elseBranch);
      } else if (expression?.kind === "match") for (const arm of expression.arms) markRecordExpression(index, arm.expression);
      else if (expression?.kind === "coalesce") { markRecordExpression(index, expression.left); markRecordExpression(index, expression.right); }
    };
    const semantic = analysis.analysesByDocument.get(documentId);
    for (const value of semantic?.rootRecordValuesByStatementId.values() ?? []) markRecordExpression(value.value.statementIndex, value.valueExpression);
    for (const definition of semantic?.definitions ?? []) for (const value of definition.recordValues) markRecordExpression(value.value.statementIndex, value.valueExpression);
    for (const instance of semantic?.instances ?? []) for (const binding of instance.parameterBindings) {
      if (binding.value?.kind === "record" && binding.value.reference.constructor) markRecordExpression(instance.statementIndex, {
        kind: "constructor", span: binding.value.reference.span, constructor: binding.value.reference.constructor
      });
    }
  }
};

/**
 * Analyze exact graph-backed import usage. The analyzer deliberately keeps
 * direct Module alias proof separate from the generic occurrence universe so
 * imported member Definition/References/Rename identity remains unchanged.
 */
export const analyzeMultiDocumentLintDiagnostics = (
  input: MultiDocumentLintAnalysisInput
): readonly MultiDocumentLintDiagnostic[] => {
  try {
    if (!exactGraphProof(input.graph)) return [];
    const { occurrenceIndex } = input;
    const moduleAnalysis = input.moduleAnalysis ?? analyzeMultiDocumentModuleSemantics(input.graph);
    if (!exactSemanticProof(input.graph, moduleAnalysis, occurrenceIndex)) return [];

    const used = new Set<string>();
    if (occurrenceIndex) {
      addReExportUses(input.graph, occurrenceIndex.occurrences, used);
    } else {
      for (const node of input.graph.nodes.values()) {
        addReExportUses(input.graph, reExportReferenceOccurrencesForNode(input.graph, node), used);
      }
    }
    addDirectModuleUses(input.graph, moduleAnalysis, used);
    addRecordUses(input.graph, moduleAnalysis, used);

    return [...input.graph.nodes.values()].flatMap((node) => node.artifact.imports.flatMap((directive) => {
      if (used.has(identityKey(directive.identity))) return [];
      return [{
        severity: "warning" as const,
        code: MULTI_DOCUMENT_LINT_DIAGNOSTIC_CODES.unusedImport,
        message: `Import alias '${directive.alias}' is not used anywhere.`,
        presentation: {
          key: "diagnostic.unused-import",
          parameters: { name: directive.alias }
        },
        location: directive.aliasLocation
      }];
    }));
  } catch {
    return [];
  }
};
