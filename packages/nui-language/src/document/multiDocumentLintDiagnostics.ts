import { authoredRecordImportsForAnalysis, documentRecordTypeIdentity } from "../dsl/recordSemanticAnalysis";
import { dslRequiredValueTypeOf, isDslArrayValueType } from "../dsl/dslValueTypes";
import type { GenericArraySourceTarget } from "../dsl/geometryArraySemanticAnalysis";
import type { DslArraySemanticValue } from "../dsl/geometryArraySemantics";
import { moduleOwnerIndexOf } from "../dsl/moduleSemanticAnalysis";
import type { DslDiagnosticPresentation } from "../dsl/dslTypes";
import {
  analyzeMultiDocumentModuleSemantics,
  analyzeAuthoredModuleSemanticsForLint,
  type MultiDocumentModuleSemanticAnalysis
} from "./multiDocumentModuleSemantics";
import {
  reExportReferenceOccurrencesForNode,
  type MultiDocumentSemanticOccurrence,
  type MultiDocumentSemanticOccurrenceIndex
} from "./multiDocumentLanguageQueries";
import {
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

type AuthoredView = Extract<ReturnType<typeof analyzeAuthoredModuleSemanticsForLint>, { status: "available" }>;

const exactMappedRecordCoverage = (view: AuthoredView): boolean => {
  const checked = new Map<string, number>();
  const key = (
    statementId: string, statementIndex: number, ownerIndex: number | null, span: { start: number; end: number },
    source: string, result: string, binder: string
  ) => JSON.stringify([statementId, statementIndex, ownerIndex, span.start, span.end, source, result, binder]);
  const register = (bodies: AuthoredView["analysis"]["mappedRecordCollectionBodies"], ownerIndex: number | null) => {
    for (const body of bodies) {
      const k = key(body.statementId, body.statementIndex, ownerIndex, body.expression.span,
        body.sourceTypeIdentity, body.resultTypeIdentity, body.binderId);
      checked.set(k, (checked.get(k) ?? 0) + 1);
    }
  };
  register(view.analysis.mappedRecordCollectionBodies, null);
  for (const definition of view.analysis.definitions) {
    register(definition.mappedRecordCollectionBodies ?? [], definition.statementIndex);
  }
  for (const collection of view.sourceLexicalNamespace.geometryArraySemanticAnalysis?.genericValues ?? []) {
    const visit = (value: DslArraySemanticValue<GenericArraySourceTarget>): boolean => {
      if (value.kind === "if") return visit(value.thenValue) && visit(value.elseValue);
      if (value.kind === "match") return value.arms.every(arm => visit(arm.value));
      if (value.kind === "coalesce") return visit(value.left) && visit(value.right);
      if (value.kind !== "map" || (value.sourceElementType.kind !== "record" && value.resultElementType.kind !== "record")) return true;
      if (value.sourceElementType.kind !== "record" || !value.sourceElementType.identity ||
          value.resultElementType.kind !== "record" || !value.resultElementType.identity ||
          view.statementIdByStatementIndex.get(collection.statementIndex) !== collection.statementId ||
          moduleOwnerIndexOf(view.parsed.statements, collection.statementIndex) !== collection.ownerModuleDefinitionStatementIndex) return false;
      const k = key(collection.statementId, collection.statementIndex, collection.ownerModuleDefinitionStatementIndex,
        value.bodySpan, value.sourceElementType.identity, value.resultElementType.identity, value.binderId);
      if (checked.get(k) !== 1) return false;
      checked.delete(k);
      return true;
    };
    if (collection.value && !visit(collection.value)) return false;
  }
  return checked.size === 0;
};

const collectAuthoredUses = (
  graph: MultiDocumentImportGraph, node: MultiDocumentGraphNode, view: AuthoredView
): ReadonlySet<string> | null => {
  const documentId = node.documentId;
  if (!exactMappedRecordCoverage(view)) return null;
  // Record carry typing/next currently has no comprehensive authored role
  // proof. Do not silently infer an unused alias in its owning document.
  for (const statement of view.parsed.statements) {
    if (statement.kind !== "element") continue;
    if (statement.forCarries?.some(carry => {
      const type = dslRequiredValueTypeOf(carry.valueType);
      return type?.kind === "record" || (isDslArrayValueType(type) && dslRequiredValueTypeOf(type.elementType)?.kind === "record");
    })) return null;
  }
  const imports = new Map(node.artifact.imports.map(entry => [entry.identity.localIdentity, entry]));
  const edgeByImport = new Map(node.imports.map(edge => [edge.importIdentity.localIdentity, edge]));
  const used = new Set<string>();
  const sites = new Map<string, string>();
  const prove = (
    role: "type" | "constructor" | "callee", index: number, id: string, owner: number | null,
    span: { start: number; end: number }, name: string, memberName: string, importIndex: number, importId: string, target: string
  ) => {
    const statement = view.parsed.statements[index];
    const importStatement = view.parsed.statements[importIndex];
    const directive = imports.get(importId);
    const edge = edgeByImport.get(importId);
    const text = statement && view.parsed.logicalStatementByRangeFrom.get(statement.documentRange.from)?.logicalText;
    if (!statement || !directive || !edge?.targetDocumentId || edge.status !== "resolved" ||
        edge.importIdentity.documentId !== documentId || directive.identity.documentId !== documentId ||
        importStatement?.kind !== "import" || importStatement.alias !== directive.alias ||
        importStatement.importPath !== directive.importPath || view.statementIdByStatementIndex.get(importIndex) !== importId ||
        view.statementIdByStatementIndex.get(index) !== id || owner !== moduleOwnerIndexOf(view.parsed.statements, index) ||
        span.start < 0 || span.end <= span.start || text === undefined || span.end > text.length ||
        text.slice(span.start, span.end) !== name) return false;
    const authoredName = `${directive.alias}::${memberName}`;
    if (name !== authoredName && name !== `::${authoredName}`) return false;
    const exported = graph.nodes.get(edge.targetDocumentId)?.publicApi.publicEntriesByName.get(memberName);
    if (!exported || (role === "callee"
      ? exported.family !== "module" || identityKey(exported.identity) !== target
      : exported.family !== "record" || documentRecordTypeIdentity(exported.identity.documentId, exported.identity.localIdentity) !== target)) return false;
    const site = JSON.stringify([role, id, index, owner, span.start, span.end]);
    const value = JSON.stringify([importId, target]);
    const prior = sites.get(site);
    if (prior !== undefined && prior !== value) return false;
    sites.set(site, value);
    used.add(identityKey(directive.identity));
    return true;
  };
  for (const instance of view.analysis.instances) {
    const receipt = instance.authoredCalleeImport;
    if (!receipt) continue;
    const statement = view.parsed.statements[instance.statementIndex];
    const defining = instance.callee?.definitionIdentity;
    if (statement?.kind !== "moduleInstance" || instance.calleeResolution !== "resolved" ||
        instance.documentId !== documentId || !defining ||
        receipt.span.start !== statement.moduleNameSpan?.start || receipt.span.end !== statement.moduleNameSpan.end) return null;
    const owner = moduleOwnerIndexOf(view.parsed.statements, instance.statementIndex);
    if ((owner === null ? null : view.statementIdByStatementIndex.get(owner)) !== instance.callerModuleDefinitionStatementId ||
        !prove("callee", instance.statementIndex, instance.statementId, owner, receipt.span, statement.moduleName,
          receipt.memberName, receipt.statementIndex, receipt.statementId, identityKey(defining))) return null;
  }
  const records = view.sourceLexicalNamespace.recordSemanticAnalysis;
  for (const rows of [records ? authoredRecordImportsForAnalysis(records) : [], view.analysis.authoredRecordImports ?? []]) {
    for (const row of rows) {
      const statement = view.parsed.statements[row.statementIndex];
      if (row.role === "type" && statement?.kind === "moduleDefinition") {
        const parameterIndex = statement.parameters.findIndex(parameter => parameter.typeSpan?.start === row.span.start);
        const parameter = statement.parameters[parameterIndex];
        const type = dslRequiredValueTypeOf(parameter?.valueType);
        if (isDslArrayValueType(type)) {
          const checked = view.sourceLexicalNamespace.geometryArraySemanticAnalysis?.genericModuleParametersBySlot
            .get(`${row.statementId}:${parameterIndex}`);
          const element = checked && dslRequiredValueTypeOf(checked.valueType.elementType);
          if (!element || element.kind !== "record" || element.identity !== row.nominalIdentity ||
              checked.definitionStatementIndex !== row.statementIndex || checked.parameterIndex !== parameterIndex) return null;
        }
      }
      if (!prove(row.role, row.statementIndex, row.statementId, row.ownerIndex, row.span, row.name,
        row.memberName, row.importStatementIndex, row.importStatementId, row.nominalIdentity)) return null;
    }
  }
  return used;
};

// The available view is owned by the exact graph/analysis pair and node.
const memoizedAuthoredUses = new WeakMap<AuthoredView, ReadonlySet<string> | null>();
const authoredUsesForNode = (
  graph: MultiDocumentImportGraph, analysis: MultiDocumentModuleSemanticAnalysis, node: MultiDocumentGraphNode
): ReadonlySet<string> | null => {
  const view = analyzeAuthoredModuleSemanticsForLint(graph, analysis, node.documentId);
  if (view.status !== "available") return null;
  const cached = memoizedAuthoredUses.get(view);
  if (cached !== undefined) return cached;
  const result = collectAuthoredUses(graph, node, view);
  memoizedAuthoredUses.set(view, result);
  return result;
};

/** Return only import directives proven unused by the exact authored graph.
 * Missing coverage is not a proof. Consumers may share the result without
 * relying on a presentation diagnostic or navigation occurrence identity. */
export const provenUnusedMultiDocumentImports = (
  input: MultiDocumentLintAnalysisInput
): readonly MultiDocumentImportDirective[] => {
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
    return [...input.graph.nodes.values()].flatMap((node) => {
      if (!node.artifact.imports.length) return [];
      const localUses = authoredUsesForNode(input.graph, moduleAnalysis, node);
      if (localUses === null) return [];
      return node.artifact.imports.filter(directive => {
        const key = identityKey(directive.identity);
        return !localUses.has(key) && !used.has(key);
      });
    });
  } catch {
    return [];
  }
};

/** Project the same semantic proof into source diagnostics. */
export const analyzeMultiDocumentLintDiagnostics = (
  input: MultiDocumentLintAnalysisInput
): readonly MultiDocumentLintDiagnostic[] => provenUnusedMultiDocumentImports(input).map(directive => ({
  severity: "warning",
  code: MULTI_DOCUMENT_LINT_DIAGNOSTIC_CODES.unusedImport,
  message: `Import alias '${directive.alias}' is not used anywhere.`,
  presentation: {
    key: "diagnostic.unused-import",
    parameters: { name: directive.alias }
  },
  location: directive.aliasLocation
}));
