import { qualifiedRenameReceiptMatches, type QualifiedRenameReceipt } from "./qualifiedRenameReceipt";
import { canonicalModuleSemanticTarget, moduleExportShorthandSlotAt, moduleSemanticTargetKey, moduleShorthandParameterTargetAt } from "../dsl/moduleSemanticEditor";
import { preferredDslCaretHits } from "../dsl/dslCaretTarget";
import { parseDslReferenceToken } from "../dsl/dslReferenceTokens";
import {
  createDslSemanticOccurrenceIndex,
  dslSemanticIdentityKey,
  type DslSemanticIdentity,
  type DslSemanticOccurrenceIndex
} from "../dsl/dslSemanticOccurrenceIndex";
import { resolveSourceLexicalPath } from "../dsl/sourceLexicalNamespaceIndex";
import type { CompiledDslDocument } from "../dsl/dslDocument";
import {
  createGraphExternalNamespaceResolver,
  type MultiDocumentGraphNode,
  type MultiDocumentImportGraph,
  type MultiDocumentImportDirective
} from "./multiDocumentImportGraph";
import {
  qualifySemanticIdentity,
  qualifySourceLocation,
  sourceIdentityOf,
  sameDocumentSourceSnapshot as sameSourceOwner,
  type DocumentId,
  type DocumentQualifiedSemanticIdentity,
  type DocumentQualifiedSourceLocation,
  type DocumentSourceIdentity,
  type DocumentTextRange,
  type MultiDocumentSourceSnapshot
} from "./multiDocumentPrimitives";
import { directConstEditsExactlyCover, exactRenameEditsCoverOccurrences, type DirectConstRelocation } from "./typedRenameSplice";
import type { MultiDocumentPublicApiEntry } from "./multiDocumentPublicApi";

export type MultiDocumentSemanticOccurrence = {
  kind: "declaration" | "reference";
  identity: DocumentQualifiedSemanticIdentity<string>;
  location: DocumentQualifiedSourceLocation;
  backingOfExportShorthand?: DocumentQualifiedSemanticIdentity<string>;
  backingOfParameterShorthand?: DocumentQualifiedSemanticIdentity<string>;
};

export type MultiDocumentSemanticDocumentView = {
  /** Exact source snapshot that owns every local range in `occurrences`. */
  source: MultiDocumentSourceSnapshot;
  /** False means the host/semantic owner cannot prove this view current. */
  valid: boolean;
  /** Family-proved public member declarations; ranges still follow the preferred source. */
  publicMemberDeclarations?: readonly {
    source: MultiDocumentSourceSnapshot;
    identity: DocumentQualifiedSemanticIdentity<string>;
    /** Slot identity survives rename; saved caller authority must still match the current name and target. */
    sourceSlot?: { name: string; targetStatementId: string };
    range: DocumentTextRange;
  }[];
  occurrences: readonly {
    kind: MultiDocumentSemanticOccurrence["kind"];
    identity: DocumentQualifiedSemanticIdentity<string>;
    range: DocumentTextRange;
    backingOfExportShorthand?: DocumentQualifiedSemanticIdentity<string>;
    backingOfParameterShorthand?: DocumentQualifiedSemanticIdentity<string>;
  }[];
};

export type DslSemanticIdentityResolver = (
  identity: DslSemanticIdentity
) => DocumentQualifiedSemanticIdentity<string> | null;

const sourceRangeIsExact = (source: string, range: DocumentTextRange) =>
  Number.isInteger(range.from) &&
  Number.isInteger(range.to) &&
  range.from >= 0 &&
  range.to > range.from &&
  range.to <= source.length;

/**
 * Adapt the existing single-document semantic occurrence owner into one exact
 * document view. Cross-file family owners may override identity projection so
 * an imported occurrence uses the original public declaration identity.
 */
export const projectDslSemanticDocumentView = (input: {
  source: MultiDocumentSourceSnapshot;
  compiled: CompiledDslDocument;
  occurrenceIndex?: DslSemanticOccurrenceIndex;
  identityFor?: DslSemanticIdentityResolver;
  valid?: boolean;
}): MultiDocumentSemanticDocumentView => {
  const index = input.occurrenceIndex ?? createDslSemanticOccurrenceIndex(input.compiled);
  const identityFor = input.identityFor ?? ((identity: DslSemanticIdentity) =>
    qualifySemanticIdentity(input.source.documentId, dslSemanticIdentityKey(identity)));
  const compiledSource = input.compiled.spans.sourceMap;
  const compiledIsExact =
    compiledSource.source === input.source.normalizedSource &&
    (input.source.kind !== "root-current" || compiledSource.sourceRevision === input.source.sourceRevision);
  const shorthandSlots = new Map<string, {
    identity: DocumentQualifiedSemanticIdentity<string>;
    directBackingStatementId?: string;
  }>();
  for (const occurrence of index.occurrences) {
    if (occurrence.kind !== "declaration" || occurrence.identity.kind !== "module" ||
        occurrence.identity.target.kind !== "moduleExportSlot") continue;
    const slot = moduleExportShorthandSlotAt(input.compiled, occurrence.from, occurrence.to);
    if (!slot || moduleSemanticTargetKey(slot) !== moduleSemanticTargetKey(occurrence.identity.target)) continue;
    const identity = identityFor(occurrence.identity);
    if (!identity) continue;
    const ids = input.compiled.statementMap?.statementIdByStatementIndex;
    const table = input.compiled.statements.find((statement, index) =>
      statement.kind === "moduleExportBlock" && ids?.get(index) === slot.statementId);
    const entry = table?.kind === "moduleExportBlock" ? table.entries[slot.entryIndex] : undefined;
    const definition = (input.compiled.moduleSemanticAnalysis ?? input.compiled.sourceSemanticAnalysis)
      ?.definitions.find(item => item.statementId === slot.moduleStatementId);
    const sourceSlot = definition?.sourceExportEntries?.find(item =>
      item.blockStatementId === slot.statementId && item.entryIndex === slot.entryIndex);
    const direct = entry?.directConstSpan && sourceSlot && input.compiled.statements.some((statement, index) => {
      const range = statement.namePhysicalSpan?.segments[0];
      return statement.kind === "typedDeclaration" && statement.directModuleExportConst &&
        ids?.get(index) === sourceSlot.targetStatementId && range?.from === occurrence.from && range.to === occurrence.to;
    }) ? sourceSlot.targetStatementId : undefined;
    shorthandSlots.set(`${occurrence.from}:${occurrence.to}`, { identity, directBackingStatementId: direct });
  }
  // The Core caret policy selects the caller's value on a bare argument.
  // Preserve that exact independently resolved label/backing relationship
  // when projecting the same source into a saved document graph.
  const shorthandParameters=new Map<string,DocumentQualifiedSemanticIdentity<string>>();
  const referenceRangeCounts=new Map<string,number>();
  for(const occurrence of index.occurrences){
    if(occurrence.kind!=="reference")continue;
    const range=`${occurrence.from}:${occurrence.to}`;
    referenceRangeCounts.set(range,(referenceRangeCounts.get(range)??0)+1);
  }
  for(const occurrence of index.occurrences){
    const range=`${occurrence.from}:${occurrence.to}`;
    if(referenceRangeCounts.get(range)!==2||occurrence.kind!=="reference"||occurrence.identity.kind!=="module"||occurrence.identity.target.kind!=="moduleParameter")continue;
    const label=moduleShorthandParameterTargetAt(input.compiled,occurrence.from,occurrence.to);
    if(!label||moduleSemanticTargetKey(canonicalModuleSemanticTarget(input.compiled,label))!==moduleSemanticTargetKey(occurrence.identity.target))continue;
    const identity=identityFor(occurrence.identity);
    if(identity)shorthandParameters.set(range,identity);
  }
  const occurrences = index.occurrences.flatMap((occurrence) => {
    const identity = identityFor(occurrence.identity);
    const range = { from: occurrence.from, to: occurrence.to };
    const pairing = shorthandSlots.get(`${range.from}:${range.to}`);
    const parameter = shorthandParameters.get(`${range.from}:${range.to}`);
    const selected = occurrence.identity;
    const backingId = selected.kind === "module" && selected.target.kind === "moduleSource"
      ? selected.target.statementId : selected.kind === "recordValue" ? selected.statementId : undefined;
    const publicSlot = pairing &&
      (occurrence.kind === "reference" || (backingId && backingId === pairing.directBackingStatementId))
      ? pairing.identity : undefined;
    return identity && sourceRangeIsExact(input.source.normalizedSource, range)
      ? [{ kind: occurrence.kind, identity, range,
          ...(publicSlot && !sameIdentity(identity, publicSlot) ? { backingOfExportShorthand: publicSlot } : {}),
          ...(parameter && occurrence.kind==="reference" && !sameIdentity(identity,parameter) ? { backingOfParameterShorthand: parameter } : {}) }]
      : [];
  });
  return {
    source: input.source,
    valid: (input.valid ?? !input.compiled.diagnostics.some((diagnostic) => diagnostic.severity === "error")) &&
      compiledIsExact &&
      !input.source.normalizedSource.includes("\r"),
    occurrences
  };
};

export type MultiDocumentSemanticOccurrenceIndex = {
  graph: MultiDocumentImportGraph<unknown>;
  valid: boolean;
  sourceByDocument: ReadonlyMap<DocumentId, MultiDocumentSourceSnapshot>;
  publicMemberIdentityKeys?: ReadonlySet<string>;
  currentPublicMemberIdentityKeys?: ReadonlySet<string>;
  occurrences: readonly MultiDocumentSemanticOccurrence[];
};

const identityKey = (identity: DocumentQualifiedSemanticIdentity<string>) =>
  JSON.stringify([identity.documentId, identity.localIdentity]);

const sameIdentity = (
  left: DocumentQualifiedSemanticIdentity<string>,
  right: DocumentQualifiedSemanticIdentity<string>
) => left.documentId === right.documentId && left.localIdentity === right.localIdentity;

const sourceIdentityKey = (source: DocumentSourceIdentity) => source.kind === "root-current"
  ? JSON.stringify([source.kind, source.documentId, source.sourceRevision])
  : JSON.stringify([source.kind, source.documentId, source.savedSourceFingerprint]);

const occurrenceKey = (occurrence: MultiDocumentSemanticOccurrence) => JSON.stringify([
  occurrence.kind,
  identityKey(occurrence.identity),
  sourceIdentityKey(occurrence.location.source),
  occurrence.location.range.from,
  occurrence.location.range.to
]);

const exactPayloadLocation = (
  node: MultiDocumentGraphNode<unknown>,
  statementIndex: number,
  key: string
): DocumentQualifiedSourceLocation | null => {
  const statement = node.artifact.parsed.statements[statementIndex];
  const physical = statement?.payloadPhysicalSpans?.[key];
  if (!physical || physical.segments.length !== 1) return null;
  const segment = physical.segments[0]!;
  return qualifySourceLocation(sourceIdentityOf(node.artifact.source), {
    from: segment.from,
    to: segment.to
  });
};

const graphOccurrencesForNode = (
  graph: MultiDocumentImportGraph<unknown>,
  node: MultiDocumentGraphNode<unknown>
): readonly MultiDocumentSemanticOccurrence[] => {
  const occurrences: MultiDocumentSemanticOccurrence[] = [];
  for (const declaration of node.artifact.declarations) {
    occurrences.push({
      kind: "declaration",
      identity: declaration.identity,
      location: declaration.declaration
    });
  }
  for (const directive of node.artifact.imports) {
    occurrences.push({
      kind: "declaration",
      identity: directive.identity,
      location: directive.aliasLocation
    });
  }

  for (const reference of reExportReferenceOccurrencesForNode(graph, node)) occurrences.push(reference);
  return occurrences;
};

/** Internal projection shared with graph-backed unused-import lint. */
export function* reExportReferenceOccurrencesForNode(
  graph: MultiDocumentImportGraph<unknown>,
  node: MultiDocumentGraphNode<unknown>
): Iterable<MultiDocumentSemanticOccurrence> {
  const externalNamespaceResolver = createGraphExternalNamespaceResolver(graph, node.documentId);
  for (const [statementIndex, statement] of node.artifact.parsed.statements.entries()) {
    if (statement.kind !== "fileReExport") continue;
    const lookup = resolveSourceLexicalPath(
      node.artifact.sourceLexicalNamespace,
      statementIndex,
      parseDslReferenceToken(`${statement.importAlias}::${statement.exportedName}`),
      { externalNamespaceResolver }
    );
    if (lookup.kind !== "external") continue;
    const importDirective = node.artifact.imports.find(
      (candidate) => candidate.statementIndex === lookup.namespace.statementIndex
    );
    const member = lookup.member.value as MultiDocumentPublicApiEntry<unknown>;
    const aliasLocation = exactPayloadLocation(node, statementIndex, "importAlias");
    const memberLocation = exactPayloadLocation(node, statementIndex, "exportedName");
    if (importDirective && aliasLocation) {
      yield {
        kind: "reference",
        identity: importDirective.identity,
        location: aliasLocation
      };
    }
    if (member?.identity && memberLocation) {
      yield {
        kind: "reference",
        identity: member.identity,
        location: memberLocation
      };
    }
  }
}

/**
 * Build the exact occurrence universe for one root graph. A supplied view may
 * replace a dependency's saved ranges with an open dirty root view. Saved graph
 * ranges for that document are then deliberately discarded; callers only get
 * the dirty locations that the current semantic owner can re-prove.
 */
export const buildMultiDocumentSemanticOccurrenceIndex = (input: {
  graph: MultiDocumentImportGraph<unknown>;
  documentViews?: readonly MultiDocumentSemanticDocumentView[];
}): MultiDocumentSemanticOccurrenceIndex => {
  const suppliedViews = new Map<DocumentId, MultiDocumentSemanticDocumentView>();
  let valid = input.graph.valid;
  for (const view of input.documentViews ?? []) {
    if (suppliedViews.has(view.source.documentId)) valid = false;
    suppliedViews.set(view.source.documentId, view);
    if (!view.valid || view.source.normalizedSource.includes("\r")) valid = false;
  }

  const sourceByDocument = new Map<DocumentId, MultiDocumentSourceSnapshot>();
  const occurrences = new Map<string, MultiDocumentSemanticOccurrence>();
  for (const [documentId, node] of input.graph.nodes) {
    const supplied = suppliedViews.get(documentId);
    if (documentId === input.graph.rootDocumentId && supplied && !sameSourceOwner(supplied.source, node.artifact.source)) {
      valid = false;
    }
    const activeSource = supplied?.source ?? node.artifact.source;
    sourceByDocument.set(documentId, activeSource);

    if (!supplied || sameSourceOwner(supplied.source, node.artifact.source)) {
      for (const occurrence of graphOccurrencesForNode(input.graph, node)) {
        occurrences.set(occurrenceKey(occurrence), occurrence);
      }
    }
    if (supplied) {
      for (const occurrence of supplied.occurrences) {
        if (!sourceRangeIsExact(supplied.source.normalizedSource, occurrence.range)) {
          valid = false;
          continue;
        }
        const projected: MultiDocumentSemanticOccurrence = {
          kind: occurrence.kind,
          identity: occurrence.identity,
          location: qualifySourceLocation(sourceIdentityOf(supplied.source), occurrence.range),
          ...(occurrence.backingOfExportShorthand ? { backingOfExportShorthand: occurrence.backingOfExportShorthand } : {}),
          ...(occurrence.backingOfParameterShorthand ? { backingOfParameterShorthand: occurrence.backingOfParameterShorthand } : {})
        };
        occurrences.set(occurrenceKey(projected), projected);
      }
    }
  }

  for (const [documentId, supplied] of suppliedViews) {
    if (sourceByDocument.has(documentId)) continue;
    valid = false;
    sourceByDocument.set(documentId, supplied.source);
  }

  const publicMemberIdentityKeys = new Set<string>();
  const currentPublicMemberIdentityKeys = new Set<string>();
  const graphSlots = new Map<string, { name: string; targetStatementId: string }>();
  for (const member of suppliedViews.get(input.graph.rootDocumentId)?.publicMemberDeclarations ?? []) {
    const graphSource = input.graph.nodes.get(member.identity.documentId)?.artifact.source;
    if (member.sourceSlot && graphSource && sameSourceOwner(graphSource, member.source)) {
      graphSlots.set(identityKey(member.identity), member.sourceSlot);
    }
  }
  for (const view of suppliedViews.values()) {
    if (!view.valid) continue;
    for (const member of view.publicMemberDeclarations ?? []) {
      const source = sourceByDocument.get(member.identity.documentId);
      if (!source || !sourceRangeIsExact(member.source.normalizedSource, member.range)) continue;
      const graphSource = input.graph.nodes.get(member.identity.documentId)?.artifact.source;
      const activeMember = sameSourceOwner(source, member.source);
      // A dirty view can replace or withdraw the declaration range, not
      // downgrade an existing public reference to the local rename path.
      if (activeMember || (graphSource && sameSourceOwner(graphSource, member.source))) {
        publicMemberIdentityKeys.add(identityKey(member.identity));
      }
      if (!activeMember) continue;
      if (member.sourceSlot && graphSource && !sameSourceOwner(graphSource, member.source)) {
        const saved = graphSlots.get(identityKey(member.identity));
        if (!saved || saved.name !== member.sourceSlot.name ||
            saved.targetStatementId !== member.sourceSlot.targetStatementId) continue;
      }
      currentPublicMemberIdentityKeys.add(identityKey(member.identity));
      const occurrence: MultiDocumentSemanticOccurrence = {
        kind: "declaration",
        identity: member.identity,
        location: qualifySourceLocation(sourceIdentityOf(source), member.range)
      };
      occurrences.set(occurrenceKey(occurrence), occurrence);
    }
  }
  return {
    graph: input.graph,
    valid,
    sourceByDocument,
    ...(publicMemberIdentityKeys.size ? { publicMemberIdentityKeys, currentPublicMemberIdentityKeys } : {}),
    occurrences: [...occurrences.values()].sort((left, right) =>
      String(left.location.source.documentId).localeCompare(String(right.location.source.documentId)) ||
      left.location.range.from - right.location.range.from ||
      left.location.range.to - right.location.range.to ||
      (left.kind === "declaration" ? -1 : 1)
    )
  };
};

/** Multi-identity hits can select only a proved shorthand label/backing pair. */
const selectProvenShorthandBacking = (
  shortestMatches: readonly MultiDocumentSemanticOccurrence[],
  relation: "backingOfExportShorthand" | "backingOfParameterShorthand", labelKind: "declaration" | "reference"
): MultiDocumentSemanticOccurrence | null => {
  const identities = new Set(shortestMatches.map(occurrence => identityKey(occurrence.identity)));
  if (identities.size !== 2) return null;
  const backings = shortestMatches.filter(occurrence => occurrence[relation] && shortestMatches.some(slot =>
      slot.kind === labelKind &&
      sameIdentity(slot.identity, occurrence[relation]!) &&
      slot.location.range.from === occurrence.location.range.from &&
      slot.location.range.to === occurrence.location.range.to));
  return backings.length === 1 ? backings[0]! : null;
};
export const selectProvenExportShorthandBacking = (shortestMatches: readonly MultiDocumentSemanticOccurrence[]) =>
  selectProvenShorthandBacking(shortestMatches,"backingOfExportShorthand","declaration");

export type MultiDocumentOccurrenceSelection =
  | { status: "ready"; occurrence: MultiDocumentSemanticOccurrence }
  | { status: "missing" | "ambiguous" };

export const selectMultiDocumentSemanticOccurrenceAt = (
  index: MultiDocumentSemanticOccurrenceIndex,
  documentId: DocumentId,
  position: number
): MultiDocumentOccurrenceSelection => {
  const source = index.sourceByDocument.get(documentId);
  if (!source || position < 0 || position > source.normalizedSource.length) return { status: "missing" };
  const ownerKey = sourceIdentityKey(sourceIdentityOf(source));
  const owned = index.occurrences.filter((occurrence) =>
    occurrence.location.source.documentId === documentId &&
    sourceIdentityKey(occurrence.location.source) === ownerKey);
  const matches = preferredDslCaretHits(owned, occurrence => occurrence.location.range, position, source.normalizedSource.length)
    .sort((left, right) =>
      (left.location.range.to - left.location.range.from) -
      (right.location.range.to - right.location.range.from)
    );
  if (matches.length === 0) return { status: "missing" };
  const shortest = matches[0]!.location.range.to - matches[0]!.location.range.from;
  const shortestMatches = matches.filter((occurrence) =>
    occurrence.location.range.to - occurrence.location.range.from === shortest
  );
  const identities = new Set(shortestMatches.map((occurrence) => identityKey(occurrence.identity)));
  if (identities.size === 1) return { status: "ready", occurrence: shortestMatches[0]! };
  const exportBacking = selectProvenExportShorthandBacking(shortestMatches);
  const parameterBacking = selectProvenShorthandBacking(shortestMatches,"backingOfParameterShorthand","reference");
  const backing=exportBacking&&parameterBacking?null:exportBacking??parameterBacking;
  return backing ? { status: "ready", occurrence: backing } : { status: "ambiguous" };
};

const occurrenceAt = (index: MultiDocumentSemanticOccurrenceIndex, documentId: DocumentId, position: number) => {
  const result = selectMultiDocumentSemanticOccurrenceAt(index, documentId, position);
  return result.status === "ready" ? result.occurrence : null;
};

/** The declaration is identified by the occurrence's canonical identity,
 * not by spelling or by the document in which a caller happens to use it. */
export const selectMultiDocumentSemanticDeclaration = (
  index: MultiDocumentSemanticOccurrenceIndex, identity: DocumentQualifiedSemanticIdentity<string>
): MultiDocumentOccurrenceSelection => {
  if (!index.valid || !publicMemberAuthorityIsCurrent(index, identity)) return { status: "missing" };
  const declarations = index.occurrences.filter(
    occurrence => occurrence.kind === "declaration" && sameIdentity(occurrence.identity, identity)
  );
  return declarations.length === 1 ? { status: "ready", occurrence: declarations[0]! }
    : { status: declarations.length ? "ambiguous" : "missing" };
};

export type MultiDocumentDefinitionResult = {
  identity: DocumentQualifiedSemanticIdentity<string>;
  reference: DocumentQualifiedSourceLocation;
  target: DocumentQualifiedSourceLocation;
};

/** Definition never scans the workspace: the resolved identity points directly at its owner. */
export const queryMultiDocumentDefinition = (input: {
  index: MultiDocumentSemanticOccurrenceIndex;
  documentId: DocumentId;
  position: number;
}): MultiDocumentDefinitionResult | null => {
  if (!input.index.valid) return null;
  const selected = occurrenceAt(input.index, input.documentId, input.position);
  if (!selected || selected.kind !== "reference" || !publicMemberAuthorityIsCurrent(input.index, selected.identity)) return null;
  const declaration = selectMultiDocumentSemanticDeclaration(input.index, selected.identity);
  if (declaration.status !== "ready") return null;
  const target = declaration.occurrence.location;
  if (
    sourceIdentityKey(target.source) === sourceIdentityKey(selected.location.source) &&
    target.range.from === selected.location.range.from &&
    target.range.to === selected.location.range.to
  ) return null;
  return { identity: selected.identity, reference: selected.location, target };
};

export type MultiDocumentReverseImporterDiscovery =
  | { status: "complete"; indexes: readonly MultiDocumentSemanticOccurrenceIndex[] }
  | { status: "partial"; indexes: readonly MultiDocumentSemanticOccurrenceIndex[] }
  | { status: "incomplete"; indexes?: readonly MultiDocumentSemanticOccurrenceIndex[] };

/** A nested public member is searchable without making it a file-level export. */
export const isMultiDocumentPublicMemberIdentity = (
  index: MultiDocumentSemanticOccurrenceIndex,
  identity: DocumentQualifiedSemanticIdentity<string>
): boolean => index.publicMemberIdentityKeys?.has(identityKey(identity)) ?? false;

const publicMemberAuthorityIsCurrent = (
  index: MultiDocumentSemanticOccurrenceIndex,
  identity: DocumentQualifiedSemanticIdentity<string>
): boolean => !isMultiDocumentPublicMemberIdentity(index, identity) ||
  Boolean(index.currentPublicMemberIdentityKeys?.has(identityKey(identity)));

export const isMultiDocumentPublicIdentity = (
  index: MultiDocumentSemanticOccurrenceIndex,
  identity: DocumentQualifiedSemanticIdentity<string>
): boolean => isMultiDocumentPublicMemberIdentity(index, identity) ||
  [...index.graph.nodes.values()].some((node) =>
    [...node.publicApi.publicEntriesByName.values()].some((entry) => sameIdentity(entry.identity, identity))
  );

const authoredIdentityAuthoritiesAreCompatible = (
  indexes: readonly MultiDocumentSemanticOccurrenceIndex[]
): boolean => {
  const authoredIdentityOwners = new Map<string, string>();
  for (const index of indexes) {
    for (const node of index.graph.nodes.values()) {
      const source = node.artifact.source;
      const authoredIds = node.artifact.authoredStatementIds ?? node.artifact.statementIdByStatementIndex;
      const sourceKey = JSON.stringify([source.documentId, source.normalizedSource]);
      const identityKey = JSON.stringify([...authoredIds].sort(([left], [right]) => left - right));
      const previous = authoredIdentityOwners.get(sourceKey);
      if (previous !== undefined && previous !== identityKey) return false;
      authoredIdentityOwners.set(sourceKey, identityKey);
    }
  }
  return true;
};

const preferredUniverse = (
  indexes: readonly MultiDocumentSemanticOccurrenceIndex[]
): {
  sourceByDocument: ReadonlyMap<DocumentId, MultiDocumentSourceSnapshot>;
  occurrences: readonly MultiDocumentSemanticOccurrence[];
} | null => {
  if (indexes.some((index) => !index.valid)) return null;
  if (!authoredIdentityAuthoritiesAreCompatible(indexes)) return null;
  // A current view may replace saved ranges, but cannot make graphs built
  // against incompatible saved dependencies into one coherent universe.
  // Inspect the graph owners even when a view already replaced their ranges.
  if (indexes.length > 1) {
    const savedOwners = new Map<DocumentId, MultiDocumentSourceSnapshot>();
    for (const index of indexes) {
      for (const node of index.graph.nodes.values()) {
        const source = node.artifact.source;
        if (source.kind !== "dependency-saved") continue;
        const previous = savedOwners.get(source.documentId);
        if (previous !== undefined && !sameSourceOwner(previous, source)) return null;
        savedOwners.set(source.documentId, source);
      }
    }
  }
  const candidatesByDocument = new Map<DocumentId, MultiDocumentSourceSnapshot[]>();
  for (const index of indexes) {
    for (const [documentId, source] of index.sourceByDocument) {
      const candidates = candidatesByDocument.get(documentId);
      if (candidates) candidates.push(source);
      else candidatesByDocument.set(documentId, [source]);
    }
  }

  const sourceByDocument = new Map<DocumentId, MultiDocumentSourceSnapshot>();
  for (const [documentId, candidates] of candidatesByDocument) {
    const current = candidates.filter((source) => source.kind === "root-current");
    const preferred = current.length > 0 ? current : candidates;
    if (preferred.some(source => !sameSourceOwner(source, preferred[0]!))) return null;
    sourceByDocument.set(documentId, preferred[0]!);
  }

  const deduped = new Map<string, MultiDocumentSemanticOccurrence>();
  for (const index of indexes) {
    for (const occurrence of index.occurrences) {
      const preferred = sourceByDocument.get(occurrence.location.source.documentId);
      if (!preferred) continue;
      if (sourceIdentityKey(occurrence.location.source) !== sourceIdentityKey(sourceIdentityOf(preferred))) continue;
      deduped.set(occurrenceKey(occurrence), occurrence);
    }
  }
  return { sourceByDocument, occurrences: [...deduped.values()] };
};

type ImportFileToken = "path" | "alias";

export type MultiDocumentImportFileTarget =
  | { kind: "not-import-token" }
  | { kind: "unavailable" }
  | {
      kind: "resolved";
      token: ImportFileToken;
      origin: DocumentQualifiedSourceLocation;
      target: MultiDocumentSourceSnapshot;
    };

const sameLocation = (left: DocumentQualifiedSourceLocation, right: DocumentQualifiedSourceLocation) =>
  sourceIdentityKey(left.source) === sourceIdentityKey(right.source) &&
  left.range.from === right.range.from && left.range.to === right.range.to;

const importTokenLocation = (
  node: MultiDocumentGraphNode<unknown>,
  directive: MultiDocumentImportDirective,
  token: ImportFileToken
): DocumentQualifiedSourceLocation | null => {
  const source = node.artifact.source;
  const statement = node.artifact.parsed.statements[directive.statementIndex];
  if (statement?.kind !== "import" || statement.importPath !== directive.importPath || statement.alias !== directive.alias ||
      statement.payloadPhysicalSpans?.[token]?.sourceRevision !== (source.kind === "root-current" ? source.sourceRevision : 0)) return null;
  const location = exactPayloadLocation(node, directive.statementIndex, token);
  if (!location || !sourceRangeIsExact(source.normalizedSource, location.range)) return null;
  return token === "alias" && !sameLocation(location, directive.aliasLocation) ? null : location;
};

const targetOfImport = (
  graph: MultiDocumentImportGraph<unknown>,
  node: MultiDocumentGraphNode<unknown>,
  directive: MultiDocumentImportDirective
): MultiDocumentSourceSnapshot | null => {
  const { artifact, documentId } = node;
  if (!node.valid || !artifact.syntaxValid || directive.identity.documentId !== documentId ||
      artifact.statementIdByStatementIndex.get(directive.statementIndex) !== directive.identity.localIdentity) return null;
  const matches = node.imports.filter(edge => sameIdentity(edge.importIdentity, directive.identity));
  const edge = matches[0];
  if (matches.length !== 1 || !edge || edge.importerDocumentId !== documentId ||
      edge.importPath !== directive.importPath || edge.alias !== directive.alias ||
      !sameLocation(edge.importLocation, directive.location) || !sameLocation(edge.aliasLocation, directive.aliasLocation) ||
      edge.status !== "resolved" || !edge.targetDocumentId) return null;
  const targetNode = graph.nodes.get(edge.targetDocumentId);
  const target = targetNode?.artifact.source;
  return targetNode?.valid && target?.kind === "dependency-saved" && target.documentId === edge.targetDocumentId &&
    graph.dependencyFingerprints.get(target.documentId) === target.savedSourceFingerprint ? target : null;
};

/** Locate only authored import operands; alias uses keep their ordinary symbol identity. */
export const queryMultiDocumentImportFileTarget = (input: {
  index: MultiDocumentSemanticOccurrenceIndex;
  documentId: DocumentId;
  position: number;
  pathOnly?: boolean;
}): MultiDocumentImportFileTarget => {
  const { index, documentId } = input;
  const node = index.graph.nodes.get(documentId);
  const source = index.sourceByDocument.get(documentId);
  if (!node || !source || !sameSourceOwner(node.artifact.source, source)) return { kind: "unavailable" };
  const tokens: readonly ImportFileToken[] = input.pathOnly ? ["path"] : ["path", "alias"];
  const candidates = node.artifact.imports.flatMap(directive => tokens.flatMap(token => {
    const origin = importTokenLocation(node, directive, token);
    const fragments = origin ? [origin.range]
      : node.artifact.parsed.statements[directive.statementIndex]?.payloadPhysicalSpans?.[token]?.segments ?? [];
    return fragments.map(span => ({ token, origin, directive, span }));
  }));
  const hits = preferredDslCaretHits(candidates, item => item.span, input.position, source.normalizedSource.length);
  if (hits.length === 0) return { kind: "not-import-token" };
  const hit = hits[0];
  if (!index.valid || hits.length !== 1 || !hit?.origin) return { kind: "unavailable" };
  const target = targetOfImport(index.graph, node, hit.directive);
  const preferred = target && index.sourceByDocument.get(target.documentId);
  if (!target || !preferred || !sameSourceOwner(target, preferred)) return { kind: "unavailable" };
  return { kind: "resolved", token: hit.token, origin: hit.origin, target: preferred };
};

/** File references contain only exact quoted paths on direct resolved import edges. */
export const queryMultiDocumentImportFileReferences = (input: {
  index: MultiDocumentSemanticOccurrenceIndex;
  documentId: DocumentId;
  position: number;
  reverseImporters: MultiDocumentReverseImporterDiscovery;
}): readonly DocumentQualifiedSourceLocation[] | null => {
  const selected = queryMultiDocumentImportFileTarget({ ...input, pathOnly: true });
  if (selected.kind !== "resolved" || input.reverseImporters.status !== "complete") return null;
  const indexes = [input.index, ...input.reverseImporters.indexes];
  const universe = preferredUniverse(indexes);
  if (!universe) return null;
  const exactLocationsByDocument = new Map<DocumentId, Map<string, DocumentQualifiedSourceLocation>>();
  for (const { graph } of indexes) {
    for (const [documentId, node] of graph.nodes) {
      const source = universe.sourceByDocument.get(documentId);
      if (!source || !sameSourceOwner(node.artifact.source, source)) continue;
      const current = new Map<string, DocumentQualifiedSourceLocation>();
      if (!node.valid || node.imports.length !== node.artifact.imports.length) return null;
      for (const directive of node.artifact.imports) {
        const target = targetOfImport(graph, node, directive);
        if (!target) return null;
        if (target.documentId !== selected.target.documentId) continue;
        const path = importTokenLocation(node, directive, "path");
        if (!path) return null;
        current.set(JSON.stringify(path.range), path);
      }
      const earlier = exactLocationsByDocument.get(documentId);
      if (earlier && (earlier.size !== current.size || [...current.keys()].some(key => !earlier.has(key)))) return null;
      exactLocationsByDocument.set(documentId, current);
    }
  }
  // A preferred open view cannot be replaced by an older saved artifact.
  if (exactLocationsByDocument.size !== universe.sourceByDocument.size) return null;
  const locations = [...exactLocationsByDocument.values()].flatMap(ranges => [...ranges.values()]);
  if (!locations.some(location => sameLocation(location, selected.origin))) return null;
  return locations.sort((left, right) =>
    String(left.source.documentId).localeCompare(String(right.source.documentId)) ||
    left.range.from - right.range.from || left.range.to - right.range.to
  );
};

const queryIndexesFor = (
  root: MultiDocumentSemanticOccurrenceIndex,
  identity: DocumentQualifiedSemanticIdentity<string>,
  discovery: MultiDocumentReverseImporterDiscovery | undefined
): readonly MultiDocumentSemanticOccurrenceIndex[] | null => {
  if (!root.valid || !publicMemberAuthorityIsCurrent(root, identity)) return null;
  if (!isMultiDocumentPublicIdentity(root, identity)) return [root];
  if (!discovery || discovery.status === "incomplete") return null;
  return [root, ...discovery.indexes];
};

export type MultiDocumentReferencesResult = {
  identity: DocumentQualifiedSemanticIdentity<string>;
  declaration: DocumentQualifiedSourceLocation;
  references: readonly DocumentQualifiedSourceLocation[];
};

/**
 * References consumes only a host-supplied, semantically analyzed reverse
 * discovery universe. Explicitly settled partial discovery is read-only;
 * incomplete or stale discovery fails closed. No text search exists.
 */
export const queryMultiDocumentReferences = (input: {
  index: MultiDocumentSemanticOccurrenceIndex;
  documentId: DocumentId;
  position: number;
  reverseImporters?: MultiDocumentReverseImporterDiscovery;
}): MultiDocumentReferencesResult | null => {
  const selected = occurrenceAt(input.index, input.documentId, input.position);
  if (!selected) return null;
  const indexes = queryIndexesFor(input.index, selected.identity, input.reverseImporters);
  if (!indexes) return null;
  const universe = preferredUniverse(indexes);
  if (!universe) return null;
  const matches = universe.occurrences.filter((occurrence) => sameIdentity(occurrence.identity, selected.identity));
  const declarations = matches.filter((occurrence) => occurrence.kind === "declaration");
  if (declarations.length !== 1) return null;
  const references = matches
    .filter((occurrence) => occurrence.kind === "reference")
    .map((occurrence) => occurrence.location)
    .sort((left, right) =>
      String(left.source.documentId).localeCompare(String(right.source.documentId)) ||
      left.range.from - right.range.from || left.range.to - right.range.to
    );
  return {
    identity: selected.identity,
    declaration: declarations[0]!.location,
    references
  };
};

export type MultiDocumentRenameEdit = {
  from: number;
  to: number;
  expectedText: string;
  newText: string;
};

export type MultiDocumentRenameDocumentProofResult =
  | { status: "ok"; edits: readonly MultiDocumentRenameEdit[]; directConst?: DirectConstRelocation; qualifiedReaders?: readonly MultiDocumentSemanticOccurrence[]; qualificationReceipt?: QualifiedRenameReceipt }
  | { status: "rejected"; reason?: string };

export type MultiDocumentRenameUniverse = {
  sourceByDocument: ReadonlyMap<DocumentId, MultiDocumentSourceSnapshot>;
  occurrences: readonly MultiDocumentSemanticOccurrence[];
};

export type MultiDocumentRenameDocumentProof = (input: {
  source: MultiDocumentSourceSnapshot;
  identity: DocumentQualifiedSemanticIdentity<string>;
  occurrences: readonly MultiDocumentSemanticOccurrence[];
  newName: string;
  /** Exact preferred sources and all selected occurrences, for coordinated proof. */
  universe?: MultiDocumentRenameUniverse;
}) => MultiDocumentRenameDocumentProofResult;

export type MultiDocumentRenameDocumentPlan = {
  source: DocumentSourceIdentity;
  edits: readonly MultiDocumentRenameEdit[];
};

export type MultiDocumentRenamePlan = {
  identity: DocumentQualifiedSemanticIdentity<string>;
  documents: readonly MultiDocumentRenameDocumentPlan[];
};

export type MultiDocumentRenamePlanResult =
  | { status: "ok"; plan: MultiDocumentRenamePlan }
  | {
      status: "rejected";
      reason: "unavailable" | "incomplete-discovery" | "stale-or-invalid" | "unsafe-edit-proof";
    };

/**
 * Group a rename by exact source owner and require every document-specific
 * semantic owner to prove its complete edit set. One rejection rejects the
 * whole plan; the core never falls back to blind replacement.
 */
export const planMultiDocumentRename = (input: {
  index: MultiDocumentSemanticOccurrenceIndex;
  documentId: DocumentId;
  position: number;
  newName: string;
  proveDocument: MultiDocumentRenameDocumentProof;
  reverseImporters?: MultiDocumentReverseImporterDiscovery;
}): MultiDocumentRenamePlanResult => {
  if (!input.index.valid) return { status: "rejected", reason: "stale-or-invalid" };
  const selected = occurrenceAt(input.index, input.documentId, input.position);
  if (!selected || !publicMemberAuthorityIsCurrent(input.index, selected.identity)) return { status: "rejected", reason: "unavailable" };
  const publicTarget = isMultiDocumentPublicIdentity(input.index, selected.identity);
  if (publicTarget && (!input.reverseImporters || input.reverseImporters.status !== "complete")) {
    return { status: "rejected", reason: "incomplete-discovery" };
  }
  const indexes = publicTarget
    ? [input.index, ...(input.reverseImporters as Extract<MultiDocumentReverseImporterDiscovery, { status: "complete" }>).indexes]
    : [input.index];
  if (!authoredIdentityAuthoritiesAreCompatible(indexes)) {
    return { status: "rejected", reason: "unsafe-edit-proof" };
  }
  const universe = preferredUniverse(indexes);
  if (!universe) return { status: "rejected", reason: "stale-or-invalid" };

  const matches = universe.occurrences.filter((occurrence) => sameIdentity(occurrence.identity, selected.identity));
  if (matches.length === 0 || !matches.some((occurrence) => occurrence.kind === "declaration")) {
    return { status: "rejected", reason: "unavailable" };
  }
  const byDocument = new Map<DocumentId, MultiDocumentSemanticOccurrence[]>();
  for (const occurrence of matches) {
    const documentId = occurrence.location.source.documentId;
    const occurrencesForDocument = byDocument.get(documentId);
    if (occurrencesForDocument) occurrencesForDocument.push(occurrence);
    else byDocument.set(documentId, [occurrence]);
  }

  const documents: MultiDocumentRenameDocumentPlan[] = [];
  const proofUniverse: MultiDocumentRenameUniverse = { sourceByDocument: universe.sourceByDocument, occurrences: matches };
  for (const [documentId, occurrences] of byDocument) {
    const source = universe.sourceByDocument.get(documentId);
    if (!source || source.normalizedSource.includes("\r")) {
      return { status: "rejected", reason: "stale-or-invalid" };
    }
    const proof = input.proveDocument({
      source,
      identity: selected.identity,
      occurrences,
      newName: input.newName,
      universe: proofUniverse
    });
    if(proof.status==="ok"&&proof.qualifiedReaders){
      const extras=proof.qualifiedReaders;
      // Extra edits are allowed only at independently proved current
      // reference occurrences, never another declaration or arbitrary span.
      if(proof.directConst||!qualifiedRenameReceiptMatches(proof.qualificationReceipt,{graph:input.index.graph,source,
        identity:selected.identity,name:input.newName,edits:proof.edits,readers:extras})||extras.some(item=>item.kind!=="reference"||
        item.location.source.documentId!==documentId||
        !universe.occurrences.some(candidate=>candidate.kind===item.kind&&sameIdentity(candidate.identity,item.identity)&&sameLocation(candidate.location,item.location))||
        occurrences.some(selected=>selected.location.range.from===item.location.range.from&&selected.location.range.to===item.location.range.to)))
        return {status:"rejected",reason:"unsafe-edit-proof"};
    }
    if (proof.status !== "ok" || !(proof.directConst
      ? directConstEditsExactlyCover(source.normalizedSource, proof.edits, proof.directConst,
          occurrences.map(item => ({ ...item.location.range, kind: item.kind })))
      : exactRenameEditsCoverOccurrences(source.normalizedSource, proof.edits, [...occurrences,...(proof.qualifiedReaders??[])].map(item=>item.location.range)))) {
      return { status: "rejected", reason: "unsafe-edit-proof" };
    }
    documents.push({
      source: sourceIdentityOf(source),
      edits: [...proof.edits].sort((left, right) => left.from - right.from || left.to - right.to)
    });
  }

  documents.sort((left, right) => String(left.source.documentId).localeCompare(String(right.source.documentId)));
  return {
    status: "ok",
    plan: { identity: selected.identity, documents }
  };
};
