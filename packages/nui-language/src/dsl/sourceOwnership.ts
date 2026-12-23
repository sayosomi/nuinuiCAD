import type { DslPhysicalSpan, SourceSnapshot } from "./logicalStatementSourceMap";
import type { DslStatement } from "./dslTypes";
import type { CadElement, ElementId } from "../types/geometry";
import type { StatementIdentity } from "../document/statementIdentity";
import type { CompiledDslDocument, StatementInfo, StatementMap } from "./dslDocument";
import type { DslReferencePickSourceAnchor } from "./dslReferencePickQuery";
import type { ModuleMaterialization, ModuleOrigin } from "./moduleMaterialization";
import {
  sameDocumentSourceIdentity,
  type DocumentId,
  type DocumentQualifiedSemanticIdentity,
  type DocumentSourceIdentity
} from "../document/multiDocumentPrimitives";

/** A namespace is a named source owner, not a runtime Group. The parser
 * only publishes namespace statements under the transition interpretation. */
export const isStaticNamedAuthoredScope = (statement: DslStatement | undefined):
  statement is Extract<DslStatement, {kind: "group" | "namespace"}> =>
  statement?.kind === "group" || statement?.kind === "namespace";

/** The lexical publishing scope shared by ordinary and generated authored slots. */
export const authoredReferenceSlotOwnerFor = (statements: readonly DslStatement[], statement: DslStatement,allowStableControl=false) => {
  let enclosing = statement.enclosing;
  while (enclosing) {
    const owner = statements[enclosing.statementIndex];
    if (owner?.kind === "moduleDefinition" && !owner.enclosing) {
      return { kind: "module" as const, definitionIndex: enclosing.statementIndex };
    }
    if (owner?.kind === "example" && !owner.enclosing) return { kind: "example" as const, exampleIndex: enclosing.statementIndex };
    if (!isStaticNamedAuthoredScope(owner) && !(allowStableControl&&owner?.kind==="element"&&(owner.type==="conditionalGroup"||owner.type==="forGroup"))) return null;
    enclosing = owner.enclosing;
  }
  return { kind: "file" as const };
};

/** The same compiler-owned identity consensus is used by Pick and Source
 * operations. Multiple disagreeing projections cannot authorize a write. */
export type AuthoredStatementIdentityResult =
  | { status: "ready"; statementId: StatementIdentity }
  | { status: "missing" | "ambiguous" };

export const authoredStatementIdentityAt = (
  compiled: Pick<CompiledDslDocument, "statementMap" | "sourceLexicalNamespace" | "transformationRecipes">,
  statementIndex: number
): AuthoredStatementIdentityResult => {
  const unique = [...new Set([
    compiled.statementMap?.statementIdByStatementIndex?.get(statementIndex),
    ...compiled.sourceLexicalNamespace?.allDeclarations.filter(candidate => candidate.statementIndex === statementIndex && candidate.kind !== "carry")
      .map(candidate => candidate.statementId) ?? [],
    ...compiled.transformationRecipes?.filter(recipe => recipe.sourceStatementIndex === statementIndex)
      .map(recipe => recipe.id) ?? []
  ].filter((value): value is string => value !== undefined))];
  return unique.length === 1 ? { status: "ready", statementId: unique[0]! }
    : { status: unique.length ? "ambiguous" : "missing" };
};

export const referencePickStatementIdentityAt = (compiled: CompiledDslDocument, statementIndex: number) => {
  const result = authoredStatementIdentityAt(compiled, statementIndex);
  return result.status === "ready" ? result.statementId : null;
};

/** Exact source and physical ranges are independent from semantic resolution. */
export const sourceAndCompiledMatch = (
  source: SourceSnapshot,
  compiled: Pick<CompiledDslDocument, "spans" | "statementMap">
): boolean =>
  !source.normalizedSource.includes("\r") &&
  compiled.spans.sourceMap.source === source.normalizedSource &&
  compiled.spans.sourceMap.sourceRevision === source.sourceRevision &&
  compiled.statementMap?.sourceRevision === source.sourceRevision;

export const safePhysicalSegments = (
  source: SourceSnapshot,
  span: DslPhysicalSpan | null | undefined
): readonly DslPhysicalSpan["segments"][number][] | null => {
  if (!span || span.sourceRevision !== source.sourceRevision || !Array.isArray(span.segments)) return null;
  if (span.segments.some(segment => !segment ||
      !Number.isInteger(segment.from) || !Number.isInteger(segment.to) ||
      segment.from < 0 || segment.to <= segment.from || segment.to > source.normalizedSource.length)) return null;
  return span.segments;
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
        !sameDocumentSourceIdentity(source, origin.source) ||
        !origin.sourceLocation ||
        !sameDocumentSourceIdentity(source, origin.sourceLocation.source) ||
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


/** Resolve a pure authored namespace to its actual drawable descendants.
 * The namespace itself never acquires a runtime geometry identity. Follow
 * exact authored owner identities and instance ancestry, not displayed names. */
export const authoredNamespaceRuntimeDescendants = (
  document: SourceOwnershipDocument,
  namespaceIndex: number,
  elements: readonly CadElement[],
  generatedTemplates: ReadonlyMap<ElementId, ElementId> = new Map()
): readonly ElementId[] => {
  const statements = document.statements;
  if (!statements || statements[namespaceIndex]?.kind !== "namespace") return [];
  const rootDocumentId = document.moduleRuntimeContext?.rootDocumentId ?? document.moduleMaterialization?.rootDocumentId;
  const owners = sourceOwnerByRuntimeElementId(document);
  const byId = new Map(elements.map(element=>[element.id,element]));
  const lexicalDescendant = (id: ElementId) => {
    const owner = owners.get(id);
    if (!owner || (owner.sourceDocumentId !== undefined && owner.sourceDocumentId !== rootDocumentId) ||
        document.statementMap.statementIdByStatementIndex?.get(owner.sourceStatementIndex) !== owner.sourceStatementId) return false;
    let enclosing = statements[owner.sourceStatementIndex]?.enclosing;
    while (enclosing) {
      if (enclosing.statementIndex === namespaceIndex) return true;
      enclosing = statements[enclosing.statementIndex]?.enclosing;
    }
    return false;
  };
  const belongs = (id: ElementId) => {
    let element = byId.get(id);
    const seen = new Set<ElementId>();
    while (element && !seen.has(element.id)) {
      seen.add(element.id);
      if (lexicalDescendant(element.id)) return true;
      element = element.parentGroupId ? byId.get(element.parentGroupId) : undefined;
    }
    return false;
  };
  const isDrawable = (element: CadElement) => !["group","conditionalGroup","forGroup","moduleInstance"].includes(element.type);
  const candidates = elements.filter(element=>isDrawable(element)&&belongs(element.id)).map(element=>element.id);
  for (const [id,template] of generatedTemplates) {
    const element = byId.get(template);
    if (element && isDrawable(element) && belongs(template)) candidates.push(id);
  }
  return candidates;
};
