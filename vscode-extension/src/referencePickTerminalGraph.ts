import { compileDslDocument, emptyExtractRightDiagnosticSourceFor, queryDslReferencePickTarget } from "@nuinuicad/nui-language";
import { buildMultiDocumentImportGraph, type MultiDocumentDeclarationContributor, type MultiDocumentImportGraph } from "@nuinuicad/nui-language/workspace";
import { isEmptyExtractRightBoundary } from "../../src/vscode/referencePickExtractProjectionProof";
import { proveTerminalTangentLineHole } from "../../src/vscode/referencePickTerminalGeometryHole";

/** Build a private, fresh graph with just the positively identified draft omitted.
 * Never install this graph as the root Source's analysis or Canvas authority. */
export const buildTerminalReferencePickGraph = async ({
  originalGraph, normalizedSourceOffset, declarationContributors, stagedRootScalarReferenceRoles
}: {
  originalGraph: MultiDocumentImportGraph<unknown>;
  normalizedSourceOffset: number;
  declarationContributors?: readonly MultiDocumentDeclarationContributor<unknown>[];
  stagedRootScalarReferenceRoles?: true;
}) => {
  const source = originalGraph.rootSource;
  const artifact = originalGraph.nodes.get(originalGraph.rootDocumentId)?.artifact;
  if (!artifact || artifact.source !== source || originalGraph.valid || originalGraph.diagnostics.length !== 0 ||
      originalGraph.edges.some(edge => edge.status !== "resolved" || !edge.targetDocumentId) ||
      originalGraph.dependencyFingerprints.size + 1 !== originalGraph.nodes.size) return null;
  const compiled = compileDslDocument(source.normalizedSource, {
    preparsed: artifact.parsed,
    namespaceTransition: artifact.parsed.namespaceTransition,
    sourceRevision: source.sourceRevision,
    stagedRootScalarReferenceRoles,
    assignedStatementIds: artifact.statementIdByStatementIndex
  });
  const target = queryDslReferencePickTarget({ source, position: normalizedSourceOffset, semantic: {
    compiled, sourceRevision: source.sourceRevision
  } });
  // The standalone draft compile can report unresolved imported Module names.
  // Only parser evidence locates the hole; the whole surviving prefix must
  // independently pass semantic compilation and evaluation with saved imports.
  const evidence = { diagnostics: artifact.parsed.diagnostics, statementIds: artifact.statementIdByStatementIndex };
  const proof = target && proveTerminalTangentLineHole(source, compiled, target, evidence);
  if (!proof || !target) return null;

  const rebuildExact = savedReferencePickGraphRebuilder(originalGraph, declarationContributors, stagedRootScalarReferenceRoles);
  if (!rebuildExact) return null;
  const rebuild = (normalizedSource: string, includeTerminal: boolean) => rebuildExact(normalizedSource,
    new Map([...artifact.statementIdByStatementIndex]
      .filter(([index]) => index < proof.statementIndex || includeTerminal && index === proof.statementIndex)));
  const candidateGraph = await rebuild(proof.prefix, false);
  if (!candidateGraph) return null;
  const complete = (replacement: string) => rebuild(
    source.normalizedSource.slice(0, target.range.from) + replacement + source.normalizedSource.slice(target.range.to), true
  );
  return { kind: "terminal-prefix" as const, compiled, target, candidateGraph, evidence, complete };
};

/** A second private recovery shape: insert a temporary end in the exact
 * zero-width Extract boundary. Keep all statement identities, not a prefix. */
export const buildTemporaryExtractReferencePickGraph = async ({
  originalGraph, normalizedSourceOffset, declarationContributors, stagedRootScalarReferenceRoles
}: Parameters<typeof buildTerminalReferencePickGraph>[0]) => {
  const source = originalGraph.rootSource;
  const artifact = originalGraph.nodes.get(originalGraph.rootDocumentId)?.artifact;
  if (!artifact || artifact.source !== source || originalGraph.diagnostics.length !== 0 ||
      originalGraph.edges.some(edge => edge.status !== "resolved" || !edge.targetDocumentId) ||
      originalGraph.dependencyFingerprints.size + 1 !== originalGraph.nodes.size) return null;
  const compiled = compileDslDocument(source.normalizedSource, {
    preparsed: artifact.parsed, namespaceTransition: artifact.parsed.namespaceTransition,
    sourceRevision: source.sourceRevision, stagedRootScalarReferenceRoles,
    assignedStatementIds: artifact.statementIdByStatementIndex
  });
  const target = queryDslReferencePickTarget({ source, position: normalizedSourceOffset,
    semantic: { compiled, sourceRevision: source.sourceRevision } });
  if (!target || !isEmptyExtractRightBoundary(compiled, target) ||
      !artifact.parsed.diagnostics.some(diagnostic=>{
        const blank=emptyExtractRightDiagnosticSourceFor(artifact.parsed,diagnostic);
        return blank?.headIndex===target.sourceAnchor.statementIndex&&blank.slot.range.from===target.range.from;
      })) return null;
  const rebuild = savedReferencePickGraphRebuilder(originalGraph, declarationContributors, stagedRootScalarReferenceRoles);
  if (!rebuild) return null;
  const complete = (replacement: string) => rebuild(source.normalizedSource.slice(0, target.range.from) +
    replacement + source.normalizedSource.slice(target.range.to), artifact.statementIdByStatementIndex);
  const candidateGraph = await complete("end");
  if (!candidateGraph) return null;
  return { kind: "temporary-extract" as const, compiled, target, candidateGraph, complete };
};

/** Rebuild against only the same resolved, fingerprinted saved imports. */
export const savedReferencePickGraphRebuilder = (
  originalGraph: MultiDocumentImportGraph<unknown>,
  declarationContributors?: readonly MultiDocumentDeclarationContributor<unknown>[],
  stagedRootScalarReferenceRoles?: true,
  rootPurpose?: "formal-output"
) => {
  const source = originalGraph.rootSource;
  const namespaceTransition = originalGraph.nodes.get(originalGraph.rootDocumentId)?.artifact.parsed.namespaceTransition;
  const edgeKey = (edge: MultiDocumentImportGraph<unknown>["edges"][number]) =>
    JSON.stringify([edge.importerDocumentId, edge.importPath]);
  const edgeAuthority = new Map(originalGraph.edges.map(edge => [edgeKey(edge), edge.targetDocumentId]));
  const directiveKey = (edge: MultiDocumentImportGraph<unknown>["edges"][number]) =>
    JSON.stringify([edge.importerDocumentId, edge.importIdentity.localIdentity, edge.importPath, edge.alias, edge.targetDocumentId]);
  const directives = new Set(originalGraph.edges.map(directiveKey));
  if (directives.size !== originalGraph.edges.length) return null;

  return async (normalizedSource: string, statementIds: ReadonlyMap<number, string>) => {
    const root = { ...source, normalizedSource, sourceRevision: source.sourceRevision + 1 };
    const candidateGraph = await buildMultiDocumentImportGraph({
      root, rootPurpose, declarationContributors, stagedAuthoredEndpoint: stagedRootScalarReferenceRoles, namespaceTransition,
      rootStatementIdByStatementIndex: statementIds,
      savedDependencyStatementIdsForDocument: saved => originalGraph.nodes.get(saved.documentId)?.artifact.statementIdByStatementIndex,
      loader: {
        loadSavedDependency: async (importer, relativePath) => {
          const id = edgeAuthority.get(JSON.stringify([importer, relativePath]));
          const saved = id && originalGraph.nodes.get(id)?.artifact.source;
          return saved && saved.kind === "dependency-saved" &&
            originalGraph.dependencyFingerprints.get(saved.documentId) === saved.savedSourceFingerprint
            ? { status: "loaded", snapshot: saved }
            : { status: "failed", reason: "stale" };
        }
      }
    });
    if (!candidateGraph.valid || candidateGraph.rootSource !== root ||
        candidateGraph.dependencyFingerprints.size !== originalGraph.dependencyFingerprints.size ||
        [...candidateGraph.dependencyFingerprints].some(([id, fingerprint]) => originalGraph.dependencyFingerprints.get(id) !== fingerprint) ||
        candidateGraph.edges.length !== originalGraph.edges.length ||
        new Set(candidateGraph.edges.map(directiveKey)).size !== directives.size ||
        candidateGraph.edges.some(edge => !directives.has(directiveKey(edge)))) return null;
    return candidateGraph;
  };
};
