import type { DslStatement } from "./dslTypes";
import type { ElementId } from "../types/geometry";
import type { StatementIdentity } from "../document/statementIdentity";
import type { CompiledDslDocument, StatementInfo, StatementMap } from "./dslDocument";
import type { DslReferencePickSourceAnchor } from "./dslReferencePickQuery";
import type { ModuleMaterialization, ModuleOrigin } from "./moduleMaterialization";
import type {
  DocumentId,
  DocumentQualifiedSemanticIdentity,
  DocumentSourceIdentity
} from "../document/multiDocumentPrimitives";

/** The lexical publishing scope shared by ordinary and generated authored slots. */
export const authoredReferenceSlotOwnerFor = (statements: readonly DslStatement[], statement: DslStatement,allowStableControl=false) => {
  let enclosing = statement.enclosing;
  while (enclosing) {
    const owner = statements[enclosing.statementIndex];
    if (owner?.kind === "moduleDefinition" && !owner.enclosing) {
      return { kind: "module" as const, definitionIndex: enclosing.statementIndex };
    }
    if (owner?.kind === "example" && !owner.enclosing) return { kind: "example" as const, exampleIndex: enclosing.statementIndex };
    if (owner?.kind !== "group" && !(allowStableControl&&owner?.kind==="element"&&(owner.type==="conditionalGroup"||owner.type==="forGroup"))) return null;
    enclosing = owner.enclosing;
  }
  return { kind: "file" as const };
};

/** Exact current authored identity, including editor drafts without a
 * runtime element. Conflicting compiler projections have no authority. */
export const referencePickStatementIdentityAt = (compiled: CompiledDslDocument, statementIndex: number) => {
  const declaration = compiled.sourceLexicalNamespace?.allDeclarations.find(candidate => candidate.statementIndex === statementIndex);
  const unique = [...new Set([
    compiled.statementMap?.statementIdByStatementIndex?.get(statementIndex),
    declaration?.statementId,
    compiled.transformationRecipes?.find(recipe => recipe.sourceStatementIndex === statementIndex)?.id
  ].filter((value): value is string => value !== undefined))];
  return unique.length === 1 ? unique[0]! : null;
};

/** Protocol anchors carry physical/index facts; local IDs/revisions/scopes
 * are checked only when supplied by this compiler session. */
export type ReferencePickCurrentSourceAnchor = Pick<DslReferencePickSourceAnchor, "statementIndex" | "statementRange"> &
  Partial<Pick<DslReferencePickSourceAnchor, "statementId" | "sourceRevision" | "scopeId">>;
export const referencePickSourceOwnerForAnchor = (compiled: CompiledDslDocument, anchor: ReferencePickCurrentSourceAnchor) => {
  if (!anchor?.statementRange) return null;
  const statement = compiled.statements[anchor.statementIndex];
  const id = referencePickStatementIdentityAt(compiled, anchor.statementIndex);
  const range = statement?.documentRange;
  const map = compiled.spans.sourceMap;
  const scope = compiled.sourceLexicalNamespace?.scopeIndex.scopeOfStatement.get(anchor.statementIndex) ??
    compiled.sourceLexicalNamespace?.scopeIndex.rootScopeId;
  if (!statement || !range || !id || range.sourceRevision !== map.sourceRevision ||
      range.from !== anchor.statementRange.from || range.to !== anchor.statementRange.to ||
      range.startLine !== anchor.statementRange.startLine || range.endLine !== anchor.statementRange.endLine ||
      (anchor.statementId !== undefined && anchor.statementId !== id) ||
      (anchor.sourceRevision !== undefined && anchor.sourceRevision !== map.sourceRevision) ||
      (anchor.scopeId !== undefined && anchor.scopeId !== scope)) return null;
  return { statement, statementId: id };
};

export type SourceOwnerKind = "ordinary" | "moduleInstance" | "moduleBody";

/**
 * The authored statement that owns a runtime element.
 *
 * This is deliberately a lookup result, not another identity registry. Runtime
 * IDs && module origins remain owned by moduleMaterialization; current source
 * ranges remain owned by StatementMap.
 */
export type SourceOwner = {
  runtimeElementId: ElementId;
  kind: SourceOwnerKind;
  sourceStatementId: StatementIdentity;
  sourceStatementIndex: number;
  statement: StatementInfo;
  origin?: ModuleOrigin;
  sourceDocumentId?: DocumentId;
  sourceIdentity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
  source?: DocumentSourceIdentity;
  sourceLocation?: ModuleOrigin["sourceLocation"];
};

export type SourceOwnershipDocument = Pick<
  CompiledDslDocument,
  "statementMap" | "moduleMaterialization" | "moduleRuntimeContext"
> & {
  statementMap: StatementMap;
  statements?: CompiledDslDocument["statements"];
};

const sameSourceIdentity = (left: DocumentSourceIdentity, right: DocumentSourceIdentity) =>
  left.kind === right.kind && left.documentId === right.documentId &&
  (left.kind === "root-current"
    ? right.kind === "root-current" && left.sourceRevision === right.sourceRevision
    : right.kind === "dependency-saved" && left.savedSourceFingerprint === right.savedSourceFingerprint);

const ordinarySourceStatementId = (
  statementMap: StatementMap,
  statement: StatementInfo,
  elementId: ElementId
): StatementIdentity =>
  statementMap.statementIdByStatementIndex?.get(statement.statementIndex) ?? elementId;

const ownerFromOrigin = (
  document: SourceOwnershipDocument,
  runtimeElementId: ElementId,
  origin: ModuleOrigin
): SourceOwner | null => {
  const { statementMap, moduleRuntimeContext } = document;
  const exactDocument = origin.sourceDocumentId && moduleRuntimeContext?.documentFor(origin.sourceDocumentId);
  if (origin.sourceDocumentId || origin.sourceIdentity || origin.source) {
    // The graph-backed Webview has the reconciled root Source and materialized
    // origins. A non-root owner requires the Host's document catalog.
    const rootId = document.moduleMaterialization?.rootDocumentId;
    const rootSource = !moduleRuntimeContext && origin.kind === "moduleBody" && rootId && origin.sourceDocumentId === rootId
      ? { kind: "root-current" as const, documentId: rootId, sourceRevision: statementMap.sourceRevision }
      : undefined;
    const source = exactDocument?.sourceIdentity ?? rootSource;
    const statements = exactDocument?.statements ?? (rootSource ? document.statements : undefined);
    const sourceStatementMap = exactDocument?.statementMap ?? (rootSource ? statementMap : undefined);
    if (!source || !origin.sourceIdentity || !origin.source ||
        origin.sourceIdentity.documentId !== source.documentId ||
        origin.sourceIdentity.localIdentity !== origin.sourceStatementId ||
        !sameSourceIdentity(source, origin.source) ||
        !origin.sourceLocation ||
        !sameSourceIdentity(source, origin.sourceLocation.source) ||
        origin.sourceLocation.range.from !== statements?.[origin.sourceStatementIndex]?.documentRange.from ||
        origin.sourceLocation.range.to !== statements?.[origin.sourceStatementIndex]?.documentRange.to) return null;
    const statement = sourceStatementMap?.statementRangeById.get(origin.sourceIdentity.localIdentity);
    if (!statement || statement.statementIndex !== origin.sourceStatementIndex) return null;
    return {
      runtimeElementId,
      kind: origin.kind,
      sourceStatementId: origin.sourceStatementId,
      sourceStatementIndex: origin.sourceStatementIndex,
      statement,
      origin,
      sourceDocumentId: source.documentId,
      sourceIdentity: origin.sourceIdentity,
      source: origin.source,
      sourceLocation: origin.sourceLocation
    };
  }
  const statement = statementMap.statementRangeById.get(origin.sourceStatementId);
  if (!statement) return null;
  return {
    runtimeElementId,
    kind: origin.kind,
    sourceStatementId: origin.sourceStatementId,
    sourceStatementIndex: origin.sourceStatementIndex,
    statement,
    origin
  };
};

/** Resolve a runtime ElementId to its authored source statement. */
export const sourceOwnerForRuntimeElementId = (
  document: SourceOwnershipDocument,
  runtimeElementId: ElementId
): SourceOwner | null => {
  const materialization: ModuleMaterialization | undefined = document.moduleMaterialization;
  const origin = materialization?.originByRuntimeElementId.get(runtimeElementId);
  if (origin) {
    // A stale origin must fail closed. Falling through to byElementId here
    // would make a materialized child appear to own a runtime statement.
    return ownerFromOrigin(document, runtimeElementId, origin);
  }

  const statement = document.statementMap.byElementId.get(runtimeElementId);
  if (!statement) return null;
  return {
    runtimeElementId,
    kind: "ordinary",
    sourceStatementId: ordinarySourceStatementId(document.statementMap, statement, runtimeElementId),
    sourceStatementIndex: statement.statementIndex,
    statement
  };
};

/** Build the source-owner view used by editor/navigation consumers. */
export const sourceOwnerByRuntimeElementId = (
  document: SourceOwnershipDocument
): ReadonlyMap<ElementId, SourceOwner> => {
  const owners = new Map<ElementId, SourceOwner>();
  for (const elementId of document.statementMap.byElementId.keys()) {
    const owner = sourceOwnerForRuntimeElementId(document, elementId);
    if (owner) owners.set(elementId, owner);
  }
  for (const elementId of document.moduleMaterialization?.originByRuntimeElementId.keys() ?? []) {
    const owner = sourceOwnerForRuntimeElementId(document, elementId);
    if (owner) owners.set(elementId, owner);
  }
  return owners;
};
