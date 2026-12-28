import { emptyExtractRightDiagnosticSourceFor } from "../dsl/dslGeneratedReferenceSource";
import { isNumericAuthoringVacancyDiagnostic } from "../dsl/dslNumericVacancySource";
import { isOrdinaryAuthoringBlankDiagnostic } from "../dsl/dslConstructionArgumentSource";
import { collectTransformationPrefixDeclarationsForSource } from "../dsl/dslCompiler";
import { resolveTransformationStageSelection } from "../dsl/transformationRecipes";
import { recordDeclarationContributor, bindDocumentRecordSemantics } from "./multiDocumentRecordSemantics";
import { documentRecordTypeIdentity } from "../dsl/recordSemanticAnalysis";
import { directRootExampleImportOwner } from "../dsl/dslMultiDocumentSyntax";
import { parseDslSnapshot } from "../dsl/dslParser";
import {
  buildSourceLexicalNamespaceIndex,
  isSourceStyleSelectorDiagnostic,
  resolveSourceLexicalDeclaration,
  type SourceLexicalDeclaration,
  type SourceLexicalExternalNamespaceResolver,
  type SourceLexicalNamespaceIndex
} from "../dsl/sourceLexicalNamespaceIndex";
import type { DslDiagnostic, DslDiagnosticPresentation, DslStatement, ParseDslResult } from "../dsl/dslTypes";
import type { DslPhysicalSpan } from "../dsl/logicalStatementSourceMap";
import {
  qualifySemanticIdentity,
  qualifySourceLocation,
  sourceIdentityOf,
  type DependencySavedSourceSnapshot,
  type DocumentId,
  type DocumentQualifiedSourceLocation,
  type DocumentTextRange,
  type MultiDocumentSourceSnapshot,
  type RootCurrentSourceSnapshot,
  type SavedSourceFingerprint
} from "./multiDocumentPrimitives";
import {
  buildMultiDocumentPublicApiCatalog,
  createPublicApiExternalNamespaceResolver,
  type FileExportableDeclarationDescriptor,
  type FileReExportDescriptor,
  type MultiDocumentPublicApiCatalog,
  type MultiDocumentPublicApiDiagnostic
} from "./multiDocumentPublicApi";
import { reconcileStatements } from "./statementReconciler";
import { isSupportedDslMajorVersion, NEW_DOCUMENT_DSL_MAJOR_VERSION } from "../dsl/dslVersion";

export type SavedDependencyLoadFailureReason =
  | "root-unaddressable"
  | "missing"
  | "unreadable"
  | "stale"
  | "canceled";

export type SavedDependencyLoadResult =
  | { status: "loaded"; snapshot: DependencySavedSourceSnapshot }
  | { status: "failed"; reason: SavedDependencyLoadFailureReason; message?: string };

/**
 * Host boundary. Path canonicalization, filesystem access and fingerprinting
 * stay outside the graph owner; the graph receives one exact saved snapshot.
 */
export type MultiDocumentSavedSourceLoader = {
  loadSavedDependency(
    importerDocumentId: DocumentId,
    validatedRelativePath: string
  ): Promise<SavedDependencyLoadResult>;
};

export type MultiDocumentDeclarationContributor<Metadata = unknown> = (context: {
  source: MultiDocumentSourceSnapshot;
  parsed: ParseDslResult;
  statementIdByStatementIndex: ReadonlyMap<number, string>;
}) => readonly FileExportableDeclarationDescriptor<Metadata>[];

export type MultiDocumentImportDirective = {
  statementIndex: number;
  identity: ReturnType<typeof qualifySemanticIdentity<string>>;
  location: DocumentQualifiedSourceLocation;
  importPath: string;
  alias: string;
  aliasLocation: DocumentQualifiedSourceLocation;
};

/** Retained compiler inputs for the lint-only authored view of a projection. */
export type MultiDocumentAuthoredLintSource = Readonly<{
  source: MultiDocumentSourceSnapshot;
  parsed: ParseDslResult;
  statementIdByStatementIndex: ReadonlyMap<number, string>;
  projectedIndexByAuthoredIndex: ReadonlyMap<number, number>;
}>;

export type MultiDocumentSourceArtifact<Metadata = unknown> = {
  source: MultiDocumentSourceSnapshot;
  parsed: ParseDslResult;
  statementIdByStatementIndex: ReadonlyMap<number, string>;
  /** Exact authored identities when this artifact uses projected indexes. */
  authoredStatementIds?: ReadonlyMap<number, string>;
  authoredLintSource?: MultiDocumentAuthoredLintSource;
  sourceLexicalNamespace: SourceLexicalNamespaceIndex;
  imports: readonly MultiDocumentImportDirective[];
  reExports: readonly FileReExportDescriptor[];
  declarations: readonly FileExportableDeclarationDescriptor<Metadata>[];
  syntaxValid: boolean;
};

export type MultiDocumentImportEdgeFailureReason =
  | SavedDependencyLoadFailureReason
  | "invalid-source"
  | "invalid-dependency"
  | "cycle";

export type MultiDocumentImportEdge = {
  importerDocumentId: DocumentId;
  importIdentity: MultiDocumentImportDirective["identity"];
  importLocation: DocumentQualifiedSourceLocation;
  importPath: string;
  alias: string;
  aliasLocation: DocumentQualifiedSourceLocation;
  targetDocumentId?: DocumentId;
  status: "resolved" | "failed" | "cycle";
  failureReason?: MultiDocumentImportEdgeFailureReason;
};

/** File re-exports select the root lexical import, never an example alias. */
export const resolvedFileRootImportEdge = (
  namespace: SourceLexicalNamespaceIndex, edges: readonly MutableEdge[], alias: string
): MutableEdge | undefined => {
  // The version statement is the root lexical site for every valid file.
  if (namespace.scopeIndex.scopeOfStatement.get(0) !== namespace.scopeIndex.rootScopeId) return undefined;
  const lookup = resolveSourceLexicalDeclaration(namespace, 0, alias);
  if (lookup.kind !== "resolved" || lookup.declaration.kind !== "import") return undefined;
  return edges.find(edge => edge.importIdentity.localIdentity === lookup.declaration.statementId &&
    edge.status === "resolved");
};

export type MultiDocumentGraphDiagnosticCode =
  | "import-root-unaddressable"
  | "import-missing"
  | "import-unreadable"
  | "import-load-stale"
  | "import-load-canceled"
  | "import-invalid-source"
  | "import-invalid-dependency"
  | "import-cycle";

export type MultiDocumentGraphDiagnostic = {
  code: MultiDocumentGraphDiagnosticCode;
  message: string;
  presentation?: DslDiagnosticPresentation;
  location: DocumentQualifiedSourceLocation;
  relatedLocations?: readonly DocumentQualifiedSourceLocation[];
};

export type MultiDocumentGraphNode<Metadata = unknown> = {
  documentId: DocumentId;
  artifact: MultiDocumentSourceArtifact<Metadata>;
  imports: readonly MultiDocumentImportEdge[];
  publicApi: MultiDocumentPublicApiCatalog<Metadata>;
  publicApiDiagnostics: readonly MultiDocumentPublicApiDiagnostic[];
  sourceDiagnostics: readonly DslDiagnostic[];
  valid: boolean;
};

export type MultiDocumentImportGraph<Metadata = unknown> = {
  rootDocumentId: DocumentId;
  rootSource: RootCurrentSourceSnapshot;
  /** Formal projection has a distinct authority even when declarations
   * surviving Example removal still contain editor-only markers. */
  rootPurpose?: "formal-output";
  nodes: ReadonlyMap<DocumentId, MultiDocumentGraphNode<Metadata>>;
  edges: readonly MultiDocumentImportEdge[];
  diagnostics: readonly MultiDocumentGraphDiagnostic[];
  dependencyFingerprints: ReadonlyMap<DocumentId, SavedSourceFingerprint>;
  valid: boolean;
};

export type BuildMultiDocumentImportGraphInput<Metadata = unknown> = {
  root: RootCurrentSourceSnapshot;
  rootPurpose?: "authoring" | "formal-output";
  stagedAuthoredEndpoint?: true;
  namespaceTransition?: true;
  loader: MultiDocumentSavedSourceLoader;
  cache?: SavedDocumentArtifactCache<Metadata>;
  declarationContributors?: readonly MultiDocumentDeclarationContributor<Metadata>[];
  /** Canonical root callers may supply reconciler-owned identities. */
  rootStatementIdByStatementIndex?: ReadonlyMap<number, string>;
  /** Existing graph owners may supply exact statement identities for a saved dependency. */
  savedDependencyStatementIdsForDocument?: (
    source: DependencySavedSourceSnapshot
  ) => ReadonlyMap<number, string> | undefined;
  /** Called synchronously after the complete root authored ID map is selected. */
  onRootIdentityAuthority?: (
    source: RootCurrentSourceSnapshot,
    statementIds: ReadonlyMap<number, string>
  ) => void;
};

// One public grammar, one cache identity per exact Source.
const cacheKey = (documentId: DocumentId, fingerprint: SavedSourceFingerprint, _namespaceTransition?: true) =>
  (void _namespaceTransition, `${documentId}\u0000${fingerprint}`);
const authoredIdentityKey = (documentId: DocumentId, normalizedSource: string, _namespaceTransition?: true) =>
  (void _namespaceTransition, `${documentId}\u0000${normalizedSource}`);

type RetainedRootIdentityAuthority = {
  statementIds: ReadonlyMap<number, string>;
  retainCount: number;
};

/** Exact-saved-snapshot artifact cache. No DocumentId-only fallback exists. */
export class SavedDocumentArtifactCache<Metadata = unknown> {
  private readonly entries = new Map<string, MultiDocumentSourceArtifact<Metadata>>();
  private readonly authoredIdsByExactSavedSource = new Map<string, ReadonlyMap<number, string>>();
  private readonly rootIdentityAuthorities = new Map<string, RetainedRootIdentityAuthority>();

  get(
    documentId: DocumentId,
    fingerprint: SavedSourceFingerprint,
    stagedAuthoredEndpoint?: true,
    namespaceTransition?: true
  ): MultiDocumentSourceArtifact<Metadata> | undefined {
    void stagedAuthoredEndpoint;
    return this.entries.get(cacheKey(documentId, fingerprint, namespaceTransition));
  }

  set(artifact: MultiDocumentSourceArtifact<Metadata>, stagedAuthoredEndpoint?: true): void {
    void stagedAuthoredEndpoint;
    if (artifact.source.kind !== "dependency-saved") {
      throw new Error("SavedDocumentArtifactCache accepts dependency-saved artifacts only.");
    }
    const key = cacheKey(artifact.source.documentId, artifact.source.savedSourceFingerprint, artifact.parsed.namespaceTransition);
    if (!this.entries.has(key)) this.entries.set(key, artifact);
    const sourceKey = authoredIdentityKey(artifact.source.documentId, artifact.source.normalizedSource, artifact.parsed.namespaceTransition);
    if (!this.authoredIdsByExactSavedSource.has(sourceKey)) {
      this.authoredIdsByExactSavedSource.set(
        sourceKey,
        artifact.authoredStatementIds ?? artifact.statementIdByStatementIndex
      );
    }
  }

  authoredStatementIdsForExactSource(
    documentId: DocumentId,
    normalizedSource: string,
    stagedAuthoredEndpoint?: true,
    namespaceTransition?: true
  ): ReadonlyMap<number, string> | undefined {
    void stagedAuthoredEndpoint;
    const key = authoredIdentityKey(documentId, normalizedSource, namespaceTransition);
    return this.authoredIdsByExactSavedSource.get(key) ?? this.rootIdentityAuthorities.get(key)?.statementIds;
  }

  retainRootIdentityAuthority(
    source: Pick<RootCurrentSourceSnapshot, "documentId" | "normalizedSource">,
    proposedStatementIds: ReadonlyMap<number, string>,
    stagedAuthoredEndpoint?: true,
    namespaceTransition?: true
  ): { statementIds: ReadonlyMap<number, string>; release: () => void } {
    void stagedAuthoredEndpoint;
    const key = authoredIdentityKey(source.documentId, source.normalizedSource, namespaceTransition);
    const saved = this.authoredIdsByExactSavedSource.get(key);
    if (saved) return { statementIds: saved, release: () => undefined };
    let authority = this.rootIdentityAuthorities.get(key);
    if (!authority) {
      authority = { statementIds: proposedStatementIds, retainCount: 0 };
      this.rootIdentityAuthorities.set(key, authority);
    }
    authority.retainCount += 1;
    let retained = true;
    return {
      statementIds: authority.statementIds,
      release: () => {
        if (!retained) return;
        retained = false;
        authority!.retainCount -= 1;
        if (authority!.retainCount === 0 && this.rootIdentityAuthorities.get(key) === authority) {
          this.rootIdentityAuthorities.delete(key);
        }
      }
    };
  }

  get size(): number {
    return this.entries.size;
  }
}

const physicalRange = (span: DslPhysicalSpan | null | undefined): DocumentTextRange | null => {
  if (!span || span.segments.length === 0) return null;
  return {
    from: span.segments[0]!.from,
    to: span.segments.at(-1)!.to
  };
};

const statementLocation = (
  source: MultiDocumentSourceSnapshot,
  statement: DslStatement
): DocumentQualifiedSourceLocation => qualifySourceLocation(sourceIdentityOf(source), {
  from: statement.documentRange.from,
  to: statement.documentRange.to
});

const payloadLocation = (
  source: MultiDocumentSourceSnapshot,
  statement: DslStatement,
  key: string
): DocumentQualifiedSourceLocation => qualifySourceLocation(
  sourceIdentityOf(source),
  physicalRange(statement.payloadPhysicalSpans?.[key]) ?? {
    from: statement.documentRange.from,
    to: statement.documentRange.to
  }
);

const fabricDeclarationContributor: MultiDocumentDeclarationContributor<never> = ({ source, parsed, statementIdByStatementIndex }) =>
  parsed.statements.flatMap((statement, index) => {
    if (statement.kind !== "sewing" || statement.operation !== "fabric" || statement.enclosing || !statement.name) return [];
    return [{
      family: "fabric" as const, name: statement.name, exported: statement.exported,
      identity: qualifySemanticIdentity(source.documentId, statementIdByStatementIndex.get(index)!),
      declaration: qualifySourceLocation(sourceIdentityOf(source), physicalRange(statement.namePhysicalSpan) ?? statement.documentRange),
    }];
  });

export const hasCurrentSupportedVersion = (parsed: ParseDslResult) => {
  const versions = parsed.statements.filter(
    (statement): statement is Extract<DslStatement, { kind: "version" }> => statement.kind === "version"
  );
  const major = versions.length === 1 ? Number(versions[0]!.value.trim()) : NaN;
  return Number.isInteger(major) && isSupportedDslMajorVersion(major);
};

const statementIdsFor = (
  parsed: ParseDslResult,
  normalizedSource: string,
  supplied?: ReadonlyMap<number, string>
): ReadonlyMap<number, string> => {
  const reconciled = reconcileStatements({
    namespaceTransition: parsed.namespaceTransition,
    oldStatements: [],
    oldLines: [],
    oldElementIds: new Map(),
    oldStatementIds: new Map(),
    newStatements: parsed.statements,
    newLines: normalizedSource.split("\n")
  }).assignedIds;
  const ids = new Map<number, string>(reconciled);
  for (const [statementIndex, statementId] of supplied ?? []) {
    ids.set(statementIndex, statementId);
  }
  return ids;
};

type MultiDocumentSourceAnalysisOptions<Metadata> = {
  declarationContributors?: readonly MultiDocumentDeclarationContributor<Metadata>[];
  statementIdByStatementIndex?: ReadonlyMap<number, string>;
  rootPurpose?: "authoring" | "formal-output";
  stagedAuthoredEndpoint?: true;
  namespaceTransition?: true;
};

export const analyzeMultiDocumentSource = <Metadata = unknown>(
  source: MultiDocumentSourceSnapshot,
  options: MultiDocumentSourceAnalysisOptions<Metadata> = {}
): MultiDocumentSourceArtifact<Metadata> => {
  const authored = parseDslSnapshot({
    normalizedSource: source.normalizedSource,
    sourceRevision: source.kind === "root-current" ? source.sourceRevision : 0
  }, true, options.namespaceTransition);
  return analyzeParsedMultiDocumentSource(source, authored, options);
};

const analyzeParsedMultiDocumentSource = <Metadata>(
  source: MultiDocumentSourceSnapshot,
  authored: ParseDslResult,
  options: MultiDocumentSourceAnalysisOptions<Metadata>
): MultiDocumentSourceArtifact<Metadata> => {
  options = { ...options, stagedAuthoredEndpoint: true };
  const authoredIds = statementIdsFor(
    authored,
    source.normalizedSource,
    options.statementIdByStatementIndex
  );
  const projectExample = source.kind === "dependency-saved" || options.rootPurpose === "formal-output";
  const projection = projectExample ? projectSourceWithoutExample(authored) : null;
  const parsed = projection?.parsed ?? authored;
  const statementIdByStatementIndex = projection
    ? projectStatementIndexMap(authoredIds, projection.indexes)!
    : authoredIds;
  const imports: MultiDocumentImportDirective[] = [];
  const reExports: FileReExportDescriptor[] = [];
  let provenExampleIndex: number | null | undefined;

  parsed.statements.forEach((statement, statementIndex) => {
    const localIdentity = statementIdByStatementIndex.get(statementIndex)!;
    if (statement.kind === "import") {
      if (statement.enclosing) {
        if (projectExample) return;
        const owner = directRootExampleImportOwner(parsed.statements, statement);
        if (owner === undefined) return;
        if (provenExampleIndex === undefined) {
          provenExampleIndex = provenRootExampleBoundary(authored)?.openerIndex ?? null;
        }
        if (owner !== provenExampleIndex) return;
      }
      imports.push({
        statementIndex,
        identity: qualifySemanticIdentity(source.documentId, localIdentity),
        location: statementLocation(source, statement),
        importPath: statement.importPath,
        alias: statement.alias,
        aliasLocation: payloadLocation(source, statement, "alias")
      });
    } else if (statement.kind === "fileReExport" && !statement.enclosing) {
      reExports.push({
        identity: qualifySemanticIdentity(source.documentId, localIdentity),
        location: payloadLocation(source, statement, "target"),
        importAlias: statement.importAlias,
        exportedName: statement.exportedName
      });
    }
  });

  // Only documents with imports receive the dependency-first strict pass.
  // Leaf artifacts must diagnose unresolved qualified names immediately.
  const preliminaryNamespace = buildSourceLexicalNamespaceIndex(parsed.statements, statementIdByStatementIndex, { namespaceTransition: parsed.namespaceTransition, stagedAuthoredEndpoint: options.stagedAuthoredEndpoint, recordTypes: {
    deferImportedTypes: imports.length > 0,
    identityForDefinition: id => documentRecordTypeIdentity(source.documentId, id)
  } });
  const prefixes = collectTransformationPrefixDeclarationsForSource({ statements: parsed.statements, stableStatementIdByIndex: statementIdByStatementIndex, sourceNamespace: preliminaryNamespace, stagedAuthoredEndpoint: options.stagedAuthoredEndpoint });
  const sourceLexicalNamespace = prefixes.size === 0 ? preliminaryNamespace : buildSourceLexicalNamespaceIndex(parsed.statements, statementIdByStatementIndex, {
    namespaceTransition: parsed.namespaceTransition,
    stagedAuthoredEndpoint: options.stagedAuthoredEndpoint,
    recordTypes: { deferImportedTypes: imports.length > 0, identityForDefinition: id => documentRecordTypeIdentity(source.documentId, id) },
    resolveGeometryStageSelection: ({ statementId, members, useStatementIndex }) => resolveTransformationStageSelection({
      ownerId: statementId, members, useStatementIndex, recipes: [], stageDeclarations: prefixes.get(statementId)
    })
  });
  const declarations = [recordDeclarationContributor, fabricDeclarationContributor, ...(options.declarationContributors ?? [])].flatMap((contributor) =>
    contributor({ source, parsed, statementIdByStatementIndex })
  );
  const syntaxValid =
    hasCurrentSupportedVersion(parsed) &&
    (!(source.kind === "dependency-saved" || options.rootPurpose === "formal-output") ||
      projection !== null || !authored.statements.some((statement) => statement.kind === "example")) &&
    !parsed.diagnostics.some((diagnostic) => diagnostic.severity === "error" &&
      !(source.kind==="root-current"&&options.rootPurpose!=="formal-output"&&(isOrdinaryAuthoringBlankDiagnostic(parsed,diagnostic)||isNumericAuthoringVacancyDiagnostic(parsed,diagnostic)||!!emptyExtractRightDiagnosticSourceFor(parsed,diagnostic)))) &&
    // Import-dependent value/type diagnostics are authoritative only after
    // the saved dependency catalogs have been resolved below. Lexical
    // collisions remain decidable in the file-local artifact.
    !sourceLexicalNamespace.diagnostics.some((diagnostic) => diagnostic.severity === "error" &&
      (source.kind !== "root-current" || !isSourceStyleSelectorDiagnostic(diagnostic)) &&
      (imports.length === 0 || diagnostic.code === "source-namespace-collision"));

  return {
    source,
    parsed,
    statementIdByStatementIndex,
    ...(projection ? { authoredStatementIds: authoredIds } : {}),
    ...(projection && imports.length ? { authoredLintSource: {
      source, parsed: authored, statementIdByStatementIndex: authoredIds,
      projectedIndexByAuthoredIndex: projection.indexes
    } } : {}),
    sourceLexicalNamespace,
    imports,
    reExports,
    declarations,
    syntaxValid
  };
};

/**
 * Rebuild only an editing projection's root artifact. The saved graph,
 * dependency fingerprints and import authority are retained exactly. Callers
 * must keep this graph out of the formal output and source edit authority.
 */
export const projectAuthoringRootOnSavedGraph = <Metadata>(
  graph: MultiDocumentImportGraph<Metadata>,
  parsed: ParseDslResult,
  statementIds: ReadonlyMap<number, string>,
  declarationContributors: readonly MultiDocumentDeclarationContributor<Metadata>[]
): MultiDocumentImportGraph<Metadata> | null => {
  const root = graph.nodes.get(graph.rootDocumentId);
  if (graph.rootPurpose==="formal-output" || !graph.valid || !root?.valid || root.artifact.source !== graph.rootSource ||
      parsed.sourceMap !== root.artifact.parsed.sourceMap || parsed.sourceRevision !== graph.rootSource.sourceRevision) return null;
  const artifact = analyzeParsedMultiDocumentSource(graph.rootSource, parsed, {
    declarationContributors, statementIdByStatementIndex: statementIds
  });
  if (!artifact.syntaxValid) return null;
  const importKeys = (items: readonly MultiDocumentImportDirective[]) =>
    items.map(({ identity, importPath, alias, location }) => JSON.stringify([identity, importPath, alias, location]));
  const publicKeys = (items: readonly FileExportableDeclarationDescriptor<Metadata>[]) =>
    items.filter(item => item.exported).map(({ identity, family, name, declaration }) => JSON.stringify([identity, family, name, declaration]));
  if (JSON.stringify(importKeys(root.artifact.imports)) !== JSON.stringify(importKeys(artifact.imports)) ||
      JSON.stringify(publicKeys(root.artifact.declarations)) !== JSON.stringify(publicKeys(artifact.declarations)) ||
      JSON.stringify(root.artifact.reExports) !== JSON.stringify(artifact.reExports)) return null;
  const catalogForImportDeclaration = (declaration: SourceLexicalDeclaration) => {
    const edge = root.imports.find(candidate => candidate.importIdentity.localIdentity === declaration.statementId &&
      candidate.status === "resolved");
    return edge?.targetDocumentId ? graph.nodes.get(edge.targetDocumentId)?.publicApi ?? null : null;
  };
  const dependencyArtifacts = root.imports.flatMap(edge => {
    const target = edge.status === "resolved" && edge.targetDocumentId ? graph.nodes.get(edge.targetDocumentId) : null;
    return target ? [target.artifact] : [];
  });
  const namespace = artifact.imports.length === 0 ? artifact.sourceLexicalNamespace : bindDocumentRecordSemantics(
    artifact, dependencyArtifacts, createPublicApiExternalNamespaceResolver(catalogForImportDeclaration)
  );
  if (namespace.diagnostics.some(item => item.severity === "error" && !isSourceStyleSelectorDiagnostic(item))) return null;
  const nodes = new Map(graph.nodes);
  nodes.set(graph.rootDocumentId, {
    ...root,
    artifact: { ...artifact, sourceLexicalNamespace: namespace },
    sourceDiagnostics: [...artifact.parsed.diagnostics, ...namespace.diagnostics]
  });
  return { ...graph, nodes };
};

const loadDiagnostic = (
  reason: SavedDependencyLoadFailureReason,
  location: DocumentQualifiedSourceLocation,
  path: string,
  message?: string
): MultiDocumentGraphDiagnostic => {
  const suffix = message ? `: ${message}` : "";
  const presentationFor = (
    code: string,
    parameters: Readonly<Record<string, string | number | boolean>>
  ): DslDiagnosticPresentation => ({ key: `diagnostic.${code}`, parameters });
  switch (reason) {
    case "root-unaddressable":
      return { code: "import-root-unaddressable", message: `import元から相対path「${path}」を解決できません${suffix}`, presentation: presentationFor("import-root-unaddressable", { path }), location };
    case "missing":
      return { code: "import-missing", message: `import先「${path}」が見つかりません${suffix}`, presentation: presentationFor("import-missing", { path }), location };
    case "unreadable":
      return { code: "import-unreadable", message: `import先「${path}」を読み込めません${suffix}`, presentation: presentationFor("import-unreadable", { path }), location };
    case "stale":
      return { code: "import-load-stale", message: `import先「${path}」の読み込み結果がstaleです${suffix}`, presentation: presentationFor("import-load-stale", { path }), location };
    case "canceled":
      return { code: "import-load-canceled", message: `import先「${path}」の読み込みがcancelされました${suffix}`, presentation: presentationFor("import-load-canceled", { path }), location };
  }
};

type MutableEdge = Omit<MultiDocumentImportEdge, "status"> & {
  status: "pending" | MultiDocumentImportEdge["status"];
};

type MutableNode<Metadata> = {
  documentId: DocumentId;
  artifact: MultiDocumentSourceArtifact<Metadata>;
  imports: MutableEdge[];
  publicApi: MultiDocumentPublicApiCatalog<Metadata> | null;
  valid: boolean;
};

const buildImportGraph = async <Metadata>(
  input: BuildMultiDocumentImportGraphInput<Metadata>,
  assertCurrent: () => void
): Promise<MultiDocumentImportGraph<Metadata>> => {
  input = { ...input, stagedAuthoredEndpoint: true, namespaceTransition:true };
  assertCurrent();
  const cache = input.cache ?? new SavedDocumentArtifactCache<Metadata>();
  const nodes = new Map<DocumentId, MutableNode<Metadata>>();
  const edges: MutableEdge[] = [];
  const diagnostics: MultiDocumentGraphDiagnostic[] = [];
  const dependencyFingerprints = new Map<DocumentId, SavedSourceFingerprint>();
  const cycleDiagnosticKeys = new Set<string>();

  const artifactForSaved = (snapshot: DependencySavedSourceSnapshot) => {
    assertCurrent();
    const cached = cache.get(snapshot.documentId, snapshot.savedSourceFingerprint, true, input.namespaceTransition);
    if (cached) return cached;
    const statementIds = cache.authoredStatementIdsForExactSource(snapshot.documentId, snapshot.normalizedSource, true, input.namespaceTransition) ??
      input.savedDependencyStatementIdsForDocument?.(snapshot);
    assertCurrent();
    const artifact = analyzeMultiDocumentSource(snapshot, {
      stagedAuthoredEndpoint: input.stagedAuthoredEndpoint,
      namespaceTransition: input.namespaceTransition,
      declarationContributors: input.declarationContributors,
      ...(statementIds ? { statementIdByStatementIndex: statementIds } : {})
    });
    assertCurrent();
    cache.set(artifact);
    return artifact;
  };

  const markCycle = (cycleEdges: readonly MutableEdge[]) => {
    const firstEdge = cycleEdges[0];
    if (!firstEdge) return;
    const chain = [firstEdge.importerDocumentId, ...cycleEdges.map(edge => edge.targetDocumentId ?? "?")].join(" -> ");
    for (const edge of cycleEdges) {
      edge.status = "cycle";
      edge.failureReason = "cycle";
      const key = `${edge.importerDocumentId}\u0000${edge.importIdentity.localIdentity}`;
      if (cycleDiagnosticKeys.has(key)) continue;
      cycleDiagnosticKeys.add(key);
      diagnostics.push({
        code: "import-cycle",
        message: `import cycleを検出しました: ${chain}`,
        presentation: { key: "diagnostic.import-cycle", parameters: { chain } },
        location: edge.importLocation,
        relatedLocations: cycleEdges
          .filter((candidate) => candidate !== edge)
          .map((candidate) => candidate.importLocation)
      });
    }
  };

  const visit = async (
    artifact: MultiDocumentSourceArtifact<Metadata>,
    stackDocumentIds: readonly DocumentId[],
    stackEdges: readonly MutableEdge[]
  ): Promise<MutableNode<Metadata>> => {
    assertCurrent();
    const existing = nodes.get(artifact.source.documentId);
    if (existing) return existing;

    const node: MutableNode<Metadata> = {
      documentId: artifact.source.documentId,
      artifact,
      imports: [],
      publicApi: null,
      valid: artifact.syntaxValid
    };
    nodes.set(node.documentId, node);

    const nextStackDocumentIds = [...stackDocumentIds, node.documentId];
    // Keep the root's import edges available while its current source is
    // being authored. The root remains invalid, so the graph still fails the
    // strict validity gate; a completion-only adapter may use these exact
    // dependency artifacts after proving that every dependency is current.
    // Saved dependencies never take this tolerant traversal path.
    if (artifact.syntaxValid || stackDocumentIds.length === 0) {
      for (const directive of artifact.imports) {
        const edge: MutableEdge = {
          importerDocumentId: node.documentId,
          importIdentity: directive.identity,
          importLocation: directive.location,
          importPath: directive.importPath,
          alias: directive.alias,
          aliasLocation: directive.aliasLocation,
          status: "pending"
        };
        node.imports.push(edge);
        edges.push(edge);

        assertCurrent();
        const loaded = await input.loader.loadSavedDependency(node.documentId, directive.importPath);
        assertCurrent();
        if (loaded.status === "failed") {
          edge.status = "failed";
          edge.failureReason = loaded.reason;
          diagnostics.push(loadDiagnostic(loaded.reason, directive.location, directive.importPath, loaded.message));
          node.valid = false;
          continue;
        }

        const targetSnapshot = loaded.snapshot;
        edge.targetDocumentId = targetSnapshot.documentId;
        const existingFingerprint = dependencyFingerprints.get(targetSnapshot.documentId);
        if (
          existingFingerprint !== undefined &&
          existingFingerprint !== targetSnapshot.savedSourceFingerprint
        ) {
          const previousEdge = edges.find(
            (candidate) => candidate !== edge && candidate.targetDocumentId === targetSnapshot.documentId
          );
          edge.status = "failed";
          edge.failureReason = "stale";
          diagnostics.push({
            code: "import-load-stale",
            message: `同じDocumentId「${targetSnapshot.documentId}」が異なるsaved source fingerprintで解決されたため、import graphを確定できません。`,
            presentation: { key: "diagnostic.import-load-stale", parameters: { path: directive.importPath } },
            location: directive.location,
            ...(previousEdge ? { relatedLocations: [previousEdge.importLocation] } : {})
          });
          node.valid = false;
          continue;
        }
        dependencyFingerprints.set(targetSnapshot.documentId, targetSnapshot.savedSourceFingerprint);
        const cycleStart = nextStackDocumentIds.indexOf(targetSnapshot.documentId);
        if (cycleStart >= 0) {
          markCycle([...stackEdges.slice(cycleStart), edge]);
          node.valid = false;
          continue;
        }

        const targetArtifact = artifactForSaved(targetSnapshot);
        if (!targetArtifact.syntaxValid) {
          // Under the internal transition, retain the exact invalid saved
          // source artifact for located migration diagnostics. visit() does
          // not traverse this invalid dependency; the failed edge and
          // invalid node cannot contribute imports, binding or evaluation.
          if (input.namespaceTransition) await visit(targetArtifact, nextStackDocumentIds, [...stackEdges, edge]);
          edge.status = "failed";
          edge.failureReason = "invalid-source";
          diagnostics.push({
            code: "import-invalid-source",
            message: `import先「${directive.importPath}」は有効なnui ${NEW_DOCUMENT_DSL_MAJOR_VERSION} sourceではありません。`,
            presentation: { key: "diagnostic.import-invalid-source", parameters: { path: directive.importPath } },
            location: directive.location
          });
          node.valid = false;
          continue;
        }

        const targetNode = await visit(
          targetArtifact,
          nextStackDocumentIds,
          [...stackEdges, edge]
        );
        assertCurrent();
        if (edge.status === "cycle") {
          node.valid = false;
          continue;
        }
        if (!targetNode.valid) {
          edge.status = "failed";
          edge.failureReason = "invalid-dependency";
          diagnostics.push({
            code: "import-invalid-dependency",
            message: `import先「${directive.importPath}」のdependency graphが無効です。`,
            presentation: { key: "diagnostic.import-invalid-dependency", parameters: { path: directive.importPath } },
            location: directive.location
          });
          node.valid = false;
          continue;
        }
        edge.status = "resolved";
      }
    }

    assertCurrent();
    const catalogForImportDeclaration = (declaration: SourceLexicalDeclaration) => {
      const edge = node.imports.find(candidate => candidate.importIdentity.localIdentity === declaration.statementId &&
        candidate.status === "resolved");
      return edge?.targetDocumentId ? nodes.get(edge.targetDocumentId)?.publicApi ?? null : null;
    };
    const namespace = artifact.sourceLexicalNamespace;
    const publicApi = buildMultiDocumentPublicApiCatalog({
      documentId: node.documentId,
      declarations: artifact.declarations,
      reExports: artifact.reExports,
      resolveImportCatalog: (alias) => {
        const edge = resolvedFileRootImportEdge(namespace, node.imports, alias);
        return edge?.targetDocumentId ? nodes.get(edge.targetDocumentId)?.publicApi ?? null : null;
      }
    });
    node.publicApi = publicApi;
    // Resolve record semantics in the existing dependency-first graph traversal.
    // Cached saved artifacts remain file-local; graph-bound results are new artifacts.
    const dependencyArtifacts = node.imports.flatMap(edge => {
      const target = edge.status === "resolved" && edge.targetDocumentId ? nodes.get(edge.targetDocumentId) : null;
      return target ? [target.artifact] : [];
    });
    const externalNamespaceResolver = createPublicApiExternalNamespaceResolver(catalogForImportDeclaration);
    assertCurrent();
    const sourceLexicalNamespace = artifact.imports.length === 0 ? artifact.sourceLexicalNamespace
      : bindDocumentRecordSemantics(artifact, dependencyArtifacts, externalNamespaceResolver);
    if (sourceLexicalNamespace !== artifact.sourceLexicalNamespace) node.artifact = { ...artifact, sourceLexicalNamespace };
    node.valid = node.valid && publicApi.valid && !sourceLexicalNamespace.diagnostics.some(item => item.severity === "error" &&
      (artifact.source.kind !== "root-current" || !isSourceStyleSelectorDiagnostic(item)));
    return node;
  };

  const cachedRootIds = cache.authoredStatementIdsForExactSource(input.root.documentId, input.root.normalizedSource, true, input.namespaceTransition);
  const proposedRootArtifact = analyzeMultiDocumentSource(input.root, {
    rootPurpose: input.rootPurpose,
    stagedAuthoredEndpoint: input.stagedAuthoredEndpoint,
    namespaceTransition: input.namespaceTransition,
    declarationContributors: input.declarationContributors,
    statementIdByStatementIndex: cachedRootIds ?? input.rootStatementIdByStatementIndex
  });
  assertCurrent();
  const proposedRootIds = proposedRootArtifact.authoredStatementIds ?? proposedRootArtifact.statementIdByStatementIndex;
  const rootIdentityLease = cache.retainRootIdentityAuthority(input.root, proposedRootIds, true, input.namespaceTransition);
  let rootNode: MutableNode<Metadata>;
  try {
    const rootArtifact = rootIdentityLease.statementIds === proposedRootIds
      ? proposedRootArtifact
      : analyzeMultiDocumentSource(input.root, {
          rootPurpose: input.rootPurpose,
          stagedAuthoredEndpoint: input.stagedAuthoredEndpoint,
          namespaceTransition: input.namespaceTransition,
          declarationContributors: input.declarationContributors,
          statementIdByStatementIndex: rootIdentityLease.statementIds
        });
    assertCurrent();
    const rootStatementIds = rootArtifact.authoredStatementIds ?? rootArtifact.statementIdByStatementIndex;
    if (input.rootPurpose !== "formal-output") input.onRootIdentityAuthority?.(input.root, rootStatementIds);
    rootNode = await visit(rootArtifact, [], []);
    assertCurrent();
  } finally {
    rootIdentityLease.release();
  }

  const readonlyNodes = new Map<DocumentId, MultiDocumentGraphNode<Metadata>>();
  for (const [documentId, mutable] of nodes) {
    const publicApi = mutable.publicApi ?? buildMultiDocumentPublicApiCatalog({
      documentId,
      declarations: mutable.artifact.declarations
    });
    const finalizedImports = mutable.imports.map((edge): MultiDocumentImportEdge => {
      if (edge.status === "pending") {
        return { ...edge, status: "failed", failureReason: "invalid-dependency" };
      }
      return edge as MultiDocumentImportEdge;
    });
    readonlyNodes.set(documentId, {
      documentId,
      artifact: mutable.artifact,
      imports: finalizedImports,
      publicApi,
      publicApiDiagnostics: publicApi.diagnostics,
      sourceDiagnostics: [
        ...mutable.artifact.parsed.diagnostics,
        ...mutable.artifact.sourceLexicalNamespace.diagnostics
      ],
      valid: mutable.valid && publicApi.valid
    });
  }

  const finalizedEdges = edges.map((edge): MultiDocumentImportEdge =>
    edge.status === "pending"
      ? { ...edge, status: "failed", failureReason: "invalid-dependency" }
      : edge as MultiDocumentImportEdge
  );

  return {
    rootDocumentId: input.root.documentId,
    rootSource: input.root,
    ...(input.rootPurpose==="formal-output"?{rootPurpose:"formal-output" as const}:{}),
    nodes: readonlyNodes,
    edges: finalizedEdges,
    diagnostics,
    dependencyFingerprints,
    valid: rootNode.valid && diagnostics.length === 0
  };
};

// Standalone builds have no active-root owner and retain their old contract.
export const buildMultiDocumentImportGraph = <Metadata = unknown>(
  input: BuildMultiDocumentImportGraphInput<Metadata>
): Promise<MultiDocumentImportGraph<Metadata>> => buildImportGraph(input, () => {});

/**
 * Creates the member hook used by sourceLexicalNamespaceIndex for one importer
 * node. The source resolver has already proven alias visibility/source order;
 * this function only maps that exact import statement to its resolved catalog.
 */
export const createGraphExternalNamespaceResolver = <Metadata>(
  graph: MultiDocumentImportGraph<Metadata>,
  importerDocumentId: DocumentId
): SourceLexicalExternalNamespaceResolver => {
  const importer = graph.nodes.get(importerDocumentId);
  return createPublicApiExternalNamespaceResolver((declaration: SourceLexicalDeclaration) => {
    if (!importer || declaration.kind !== "import") return null;
    const edge = importer.imports.find(
      (candidate) => candidate.importIdentity.localIdentity === declaration.statementId && candidate.status === "resolved"
    );
    if (!edge?.targetDocumentId) return null;
    return graph.nodes.get(edge.targetDocumentId)?.publicApi ?? null;
  });
};

const supersededGraphBuild = Symbol("superseded import graph build");

export type MultiDocumentGraphBuildResult<Metadata = unknown> =
  | { status: "current"; graph: MultiDocumentImportGraph<Metadata> }
  | { status: "stale" };

/**
 * Active-root coordinator: each root has its own latest-request-wins token.
 * Dependency invalidation drops only roots whose installed graph transitively
 * contains that saved DocumentId; callers rebuild those roots from their
 * latest current buffers. Exact saved artifacts are shared across roots only
 * when both DocumentId and saved-source fingerprint match.
 */
export class MultiDocumentGraphCoordinator<Metadata = unknown> {
  private readonly requestRevisionByRoot = new Map<DocumentId, number>();
  private readonly graphByRoot = new Map<DocumentId, MultiDocumentImportGraph<Metadata>>();
  private readonly dependenciesByRoot = new Map<DocumentId, Set<DocumentId>>();
  private readonly rootsByDependency = new Map<DocumentId, Set<DocumentId>>();
  private readonly savedArtifactCache = new SavedDocumentArtifactCache<Metadata>();

  async rebuild(
    input: BuildMultiDocumentImportGraphInput<Metadata>,
    ownerIsCurrent?: () => boolean
  ): Promise<MultiDocumentGraphBuildResult<Metadata>> {
    const rootId = input.root.documentId;
    if (ownerIsCurrent && !ownerIsCurrent()) return { status: "stale" };
    const requestRevision = (this.requestRevisionByRoot.get(rootId) ?? 0) + 1;
    this.requestRevisionByRoot.set(rootId, requestRevision);
    const isCurrent = () => this.requestRevisionByRoot.get(rootId) === requestRevision &&
      (ownerIsCurrent === undefined || ownerIsCurrent());
    const assertCurrent = () => {
      if (!isCurrent()) throw supersededGraphBuild;
    };
    try {
      const graph = await buildImportGraph({ ...input, cache: input.cache ?? this.savedArtifactCache }, assertCurrent);
      assertCurrent();
      this.install(graph);
      return { status: "current", graph };
    } catch (error) {
      if (error === supersededGraphBuild || !isCurrent()) return { status: "stale" };
      throw error;
    }
  }

  graphForRoot(rootDocumentId: DocumentId): MultiDocumentImportGraph<Metadata> | undefined {
    return this.graphByRoot.get(rootDocumentId);
  }

  invalidateSavedDependency(
    documentId: DocumentId,
    rootDocumentIds?: readonly DocumentId[]
  ): readonly DocumentId[] {
    const affected = rootDocumentIds === undefined
      ? [...(this.rootsByDependency.get(documentId) ?? [])]
      : [...new Set(rootDocumentIds)];
    for (const rootId of affected) {
      this.requestRevisionByRoot.set(rootId, (this.requestRevisionByRoot.get(rootId) ?? 0) + 1);
      this.removeInstalledRoot(rootId);
    }
    return affected;
  }

  private install(graph: MultiDocumentImportGraph<Metadata>): void {
    this.removeInstalledRoot(graph.rootDocumentId);
    this.graphByRoot.set(graph.rootDocumentId, graph);
    const dependencies = new Set(
      [...graph.dependencyFingerprints.keys()].filter((documentId) => documentId !== graph.rootDocumentId)
    );
    this.dependenciesByRoot.set(graph.rootDocumentId, dependencies);
    for (const dependency of dependencies) {
      const roots = this.rootsByDependency.get(dependency);
      if (roots) roots.add(graph.rootDocumentId);
      else this.rootsByDependency.set(dependency, new Set([graph.rootDocumentId]));
    }
  }

  private removeInstalledRoot(rootDocumentId: DocumentId): void {
    this.graphByRoot.delete(rootDocumentId);
    const dependencies = this.dependenciesByRoot.get(rootDocumentId);
    this.dependenciesByRoot.delete(rootDocumentId);
    for (const dependency of dependencies ?? []) {
      const roots = this.rootsByDependency.get(dependency);
      if (!roots) continue;
      roots.delete(rootDocumentId);
      if (roots.size === 0) this.rootsByDependency.delete(dependency);
    }
  }
}
import { projectSourceWithoutExample, projectStatementIndexMap, provenRootExampleBoundary } from "../dsl/exampleSourceProjection";
