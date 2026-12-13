import { compileDslDocument, type CompiledDslDocument } from "../dsl/dslDocument";
import { createModuleRuntimeContext } from "../dsl/moduleRuntimeContext";
import { analyzeMultiDocumentSource, createGraphExternalNamespaceResolver, resolvedFileRootImportEdge } from "./multiDocumentImportGraph";
import { analyzeMultiDocumentModuleSemantics, moduleDeclarationContributor } from "./multiDocumentModuleSemantics";
import { buildMultiDocumentPublicApiCatalog } from "./multiDocumentPublicApi";
import { bindDocumentRecordSemantics } from "./multiDocumentRecordSemantics";

/** Recompile a local source rename against its exact saved dependency owners.
 * An explicit import-alias candidate keeps the same edge ID and saved target.
 * Public cross-file renames retain their separate graph/catalog proof. */
export const compileSourceSemanticRenameCandidate = (
  source: string, before: CompiledDslDocument, aliasRename?: { statementId: string; name: string }
): CompiledDslDocument | null => {
  const ids = before.statementMap?.statementIdByStatementIndex;
  const context = before.moduleRuntimeContext;
  const stagedRootScalarReferenceRoles = (before.moduleSemanticAnalysis ?? before.sourceSemanticAnalysis)?.stagedRootScalarReferenceRoles;
  if (!context) return aliasRename ? null : compileDslDocument(source, { assignedStatementIds: ids, stagedRootScalarReferenceRoles });
  const graph = context.graph;
  const root = graph.nodes.get(graph.rootDocumentId);
  const revision = before.spans.sourceMap.sourceRevision;
  if (!context.valid || !graph.valid || !root || !ids || root.artifact.source.kind !== "root-current" ||
      root.artifact.source.normalizedSource !== before.spans.sourceMap.source ||
      root.artifact.source.sourceRevision !== revision || !Number.isSafeInteger(revision + 1)) return null;
  const snapshot = { ...graph.rootSource, normalizedSource: source, sourceRevision: revision + 1 };
  const artifact = analyzeMultiDocumentSource(snapshot, {
    statementIdByStatementIndex: ids, declarationContributors: [moduleDeclarationContributor],
    stagedAuthoredEndpoint: stagedRootScalarReferenceRoles
  });
  if (!artifact.syntaxValid || artifact.parsed.statements.length !== before.statements.length ||
      artifact.statementIdByStatementIndex.size !== ids.size ||
      [...ids].some(([index, identity]) => artifact.statementIdByStatementIndex.get(index) !== identity) ||
      artifact.imports.length !== root.artifact.imports.length || artifact.imports.some((item, index) => {
        const old = root.artifact.imports[index]!;
        return item.identity.localIdentity !== old.identity.localIdentity || item.importPath !== old.importPath ||
          item.alias !== (old.identity.localIdentity === aliasRename?.statementId ? aliasRename.name : old.alias);
      }) || artifact.reExports.length !== root.artifact.reExports.length || artifact.reExports.some((item, index) => {
        const old = root.artifact.reExports[index]!;
        if (item.exportedName !== old.exportedName) return true;
        if (item.importAlias === old.importAlias) return false;
        const edge = resolvedFileRootImportEdge(root.artifact.sourceLexicalNamespace, root.imports, old.importAlias);
        return !aliasRename || edge?.importIdentity.localIdentity !== aliasRename.statementId || item.importAlias !== aliasRename.name;
      })) return null;
  const publicApi = buildMultiDocumentPublicApiCatalog({ documentId: snapshot.documentId, declarations: artifact.declarations,
    reExports: artifact.reExports, resolveImportCatalog: alias => {
      const edge = resolvedFileRootImportEdge(artifact.sourceLexicalNamespace, root.imports, alias);
      return edge?.targetDocumentId ? graph.nodes.get(edge.targetDocumentId)?.publicApi ?? null : null;
    } });
  const namespace = bindDocumentRecordSemantics(artifact, root.imports.flatMap(edge => {
    const dependency = edge.status === "resolved" && edge.targetDocumentId ? graph.nodes.get(edge.targetDocumentId) : undefined;
    return dependency ? [dependency.artifact] : [];
  }), createGraphExternalNamespaceResolver(graph, snapshot.documentId));
  if (!publicApi.valid || namespace.diagnostics.some(d => d.severity === "error")) return null;
  const imports = root.imports.map((edge, index) => ({ ...edge,
    alias: artifact.imports[index]!.alias, importLocation: artifact.imports[index]!.location, aliasLocation: artifact.imports[index]!.aliasLocation }));
  const nextRoot = { ...root, imports, artifact: { ...artifact, sourceLexicalNamespace: namespace }, publicApi,
    publicApiDiagnostics: publicApi.diagnostics, sourceDiagnostics: [...artifact.parsed.diagnostics, ...namespace.diagnostics] };
  const nextGraph = { ...graph, rootSource: snapshot, nodes: new Map(graph.nodes).set(snapshot.documentId, nextRoot),
    edges: graph.edges.map(edge => edge.importerDocumentId === snapshot.documentId
      ? imports.find(candidate => candidate.importIdentity.localIdentity === edge.importIdentity.localIdentity)! : edge) };
  const analysis = analyzeMultiDocumentModuleSemantics(nextGraph, { stagedRootScalarReferenceRoles });
  const nextContext = createModuleRuntimeContext(nextGraph, analysis);
  if (!nextContext.valid) return null;
  return compileDslDocument(source, { preparsed: artifact.parsed, sourceRevision: snapshot.sourceRevision,
    assignedStatementIds: ids, moduleRuntimeContext: nextContext, stagedRootScalarReferenceRoles });
};
