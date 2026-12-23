import type { CompiledDslDocument } from "../dsl/dslDocument";
import type { RootCurrentSourceSnapshot } from "./multiDocumentPrimitives";
import { sameDocumentSourceSnapshot } from "./multiDocumentPrimitives";
import { sourceOperationGraphContext, sourceOperationGraphDocument } from "./sourceOperationAuthority";
import { querySourceIdentifierOperation, type SourceIdentifierOperationOwner } from "./sourceOperationIdentifier";
import {
  querySourceTypedElementOperation, type SourceTypedElementOperationInput, type SourceTypedElementOperationOwner
} from "./sourceOperationTypedSite";

export type SourceOperationSelection =
  | { kind: "identifier"; position: number }
  | ({ kind: "typed-element"; slotKind: SourceTypedElementOperationInput["kind"] } &
      Pick<SourceTypedElementOperationInput, "statement" | "parameterKey" | "range" | "expectedText">);

export type ResolvedSourceOperationSelection =
  | { kind: "identifier"; identifier: SourceIdentifierOperationOwner }
  | { kind: "typed-element"; typed: SourceTypedElementOperationOwner };

type Failure =
  | Exclude<ReturnType<typeof querySourceIdentifierOperation>, { status: "ready" }>
  | Exclude<ReturnType<typeof querySourceTypedElementOperation>, { status: "ready" }>
  | { status: "stale"; reason: "saved-graph" | "selection" };

type ResolveResult = { status: "ready"; resolved: ResolvedSourceOperationSelection } | Failure;

type Current = { compiled: CompiledDslDocument; source: RootCurrentSourceSnapshot };

const resolve = (current: Current, selection: SourceOperationSelection): ResolveResult => {
  if (selection.kind === "identifier") {
    const result = querySourceIdentifierOperation({ ...current, position: selection.position });
    return result.status === "ready" ? { status: "ready", resolved: { kind: "identifier", identifier: result.identifier } } : result;
  }
  const result = querySourceTypedElementOperation({
    ...current, kind: selection.slotKind, statement: selection.statement, parameterKey: selection.parameterKey,
    range: selection.range, expectedText: selection.expectedText
  });
  return result.status === "ready" ? { status: "ready", resolved: { kind: "typed-element", typed: result.typed } } : result;
};

/** Freeze the actual graph authority by value, not reference. A caller
 * obtaining a fresh graph with precisely the same authored identities,
 * source snapshots, saved fingerprints and bindings need not reselect. */
const exactGraphStamp = ({ compiled, source }: Current): string | null => {
  const authority = sourceOperationGraphContext(compiled);
  if (authority.status !== "ready") return null;
  const { context } = authority;
  const graph = context.graph;
  if (!sameDocumentSourceSnapshot(graph.rootSource, source)) return null;
  const documents = [...graph.nodes].sort(([a], [b]) => a.localeCompare(b));
  if (context.documentsById.size !== documents.length ||
      graph.dependencyFingerprints.size !== documents.length - 1) return null;
  for (const [id, node] of documents) {
    if (sourceOperationGraphDocument(context, id).status !== "ready") return null;
    const snapshot = node.artifact.source;
    if (id === graph.rootDocumentId) {
      if (!sameDocumentSourceSnapshot(snapshot, graph.rootSource)) return null;
    } else if (snapshot.kind !== "dependency-saved" ||
        snapshot.savedSourceFingerprint !== graph.dependencyFingerprints.get(id)) return null;
  }
  // DocumentId is opaque. Arrays, rather than property names derived from
  // filenames, preserve every source and its exact authored ID roster.
  return JSON.stringify([
    graph.rootDocumentId,
    documents.map(([id, node]) => [
      id, node.artifact.source.kind,
      node.artifact.source.kind === "root-current" ? node.artifact.source.sourceRevision : node.artifact.source.savedSourceFingerprint,
      node.artifact.source.normalizedSource,
      [...node.artifact.statementIdByStatementIndex].sort(([a], [b]) => a - b)
    ]),
    [...graph.dependencyFingerprints].sort(([a], [b]) => a.localeCompare(b)),
    graph.edges.map(edge => JSON.stringify([
      edge.importerDocumentId, edge.importIdentity.documentId, edge.importIdentity.localIdentity,
      edge.importPath, edge.alias, edge.targetDocumentId, edge.status
    ])).sort()
  ]);
};

const selectionFacts = (resolved: ResolvedSourceOperationSelection): string =>
  resolved.kind === "identifier" ? JSON.stringify(resolved.identifier) : JSON.stringify({
    owner: resolved.typed.owner, moduleDefinitionId: resolved.typed.moduleDefinitionId,
    physicalSpan: resolved.typed.physicalSpan, kind: resolved.typed.typed.kind,
    parameterKey: resolved.typed.typed.site.parameterKey, logicalSpan: resolved.typed.typed.site.span
  });

/** A receipt carries the original source and selection facts; only the
 * revalidated result may be used by a candidate compiler or edit callback. */
export type SourceOperationReceipt = Readonly<{
  source: Readonly<RootCurrentSourceSnapshot>;
  selection: Readonly<SourceOperationSelection>;
  graphStamp: string;
  selectedFacts: string;
}>;

export type CaptureSourceOperationResult =
  | { status: "ready"; receipt: SourceOperationReceipt; resolved: ResolvedSourceOperationSelection }
  | Failure;

export const captureSourceOperationReceipt = (current: Current, selection: SourceOperationSelection): CaptureSourceOperationResult => {
  const graphStamp = exactGraphStamp(current);
  if (graphStamp === null) return { status: "stale", reason: "saved-graph" };
  const result = resolve(current, selection);
  if (result.status !== "ready") return result;
  const ownedSelection = selection.kind === "identifier" ? Object.freeze({ ...selection }) : Object.freeze({
    ...selection, statement: Object.freeze({ ...selection.statement }), range: Object.freeze({ ...selection.range })
  });
  return { status: "ready", resolved: result.resolved, receipt: Object.freeze({
    source: Object.freeze({ ...current.source }), selection: ownedSelection,
    graphStamp, selectedFacts: selectionFacts(result.resolved)
  }) };
};

/** Same gate at both boundaries. Re-resolve against the caller's current
 * compiler and immutable saved graph; never use the old typed site to edit. */
export const revalidateSourceOperationReceipt = (current: Current, receipt: SourceOperationReceipt): ResolveResult => {
  if (!sameDocumentSourceSnapshot(current.source, receipt.source)) return { status: "stale", reason: "document" };
  const graphStamp = exactGraphStamp(current);
  if (graphStamp === null || graphStamp !== receipt.graphStamp) return { status: "stale", reason: "saved-graph" };
  const result = resolve(current, receipt.selection);
  if (result.status !== "ready") return result;
  return selectionFacts(result.resolved) === receipt.selectedFacts ? result : { status: "stale", reason: "selection" };
};

/** Call synchronously at candidate creation and immediately before applying a
 * confirmed source edit. On any missing, ambiguous or stale proof the
 * callback is not invoked. Operation-specific equivalence/safety remains
 * the caller's responsibility. */
export const withCurrentSourceOperationReceipt = <T>(
  current: Current, receipt: SourceOperationReceipt, perform: (resolved: ResolvedSourceOperationSelection) => T
): { status: "ready"; value: T } | Failure => {
  const result = revalidateSourceOperationReceipt(current, receipt);
  return result.status === "ready" ? { status: "ready", value: perform(result.resolved) } : result;
};
