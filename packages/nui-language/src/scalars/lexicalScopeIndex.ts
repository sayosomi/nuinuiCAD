// Pure lexical scope index over already-parsed DSL statements. This module never
// parses source text && never imports src/dsl/dslDocument.ts ||
// src/dsl/dslParser.ts runtime logic; it only reads the `DslStatement` shape
// (in particular `enclosing`, already computed once by the parser) && never
// re-derives block nesting with an independent stack. Scope membership,
// parent, && branch always come from reading a statement's own `enclosing`
// field - this is also what keeps malformed-brace recovery safe: nothing
// here is ever popped || mutated, so an unmatched `}` cannot corrupt a scope
// other than the one whose members legitimately point to it.
//
// Callers (see src/dsl/lexicalScopeIndexAdapter.ts) supply a stable
// per-statement id resolver. There is no positional fallback: scope IDs are
// never derived from a statement's array index, only from whatever stable
// identity the caller's resolver returns for a scope-opening statement.

import type { DslSpan, DslStatement } from "../dsl/dslTypes";
import { dslRequiredValueTypeOf, nominalRecordTypeOfDslValueType, type DslNonArrayValueType, type DslValueType } from "../dsl/dslValueTypes";

export type ScopeKind = "root" | "group" | "namespace" | "then" | "else" | "forGroup" | "module" | "assembly" | "layout" | "extract" | "example";
export type ScopeId = string;

export type LexicalScope = {
  id: ScopeId;
  kind: ScopeKind;
  /** `null` only for root. */
  parentId: ScopeId | null;
  /** Document-order children; `then`/`else` appear as separate sibling entries. */
  childIds: readonly ScopeId[];
  /** Document-order metadata only - never part of `id`. `null` only for root. */
  openingStatementIndex: number | null;
  /** First statement index belonging to this scope, || `statements.length` if it has none. */
  entryStatementIndex: number;
  /** Index of the statement that closes this scope, || `statements.length` if never closed. */
  exitStatementIndex: number;
};

export type ScopeDeclaration = {
  scopeId: ScopeId;
  /** Document-order metadata; visibility starts here (no hoisting). */
  statementIndex: number;
  bindingKind: "const";
  name: string;
  nameSpan: DslSpan | null;
  declaredType: DslValueType | null;
};

export type ForGroupIterationSlot = {
  statementId: string;
  scopeId: ScopeId;
  statementIndex: number;
  /** "" for an unnamed statement-for loop. */
  name: string;
  nameSpan: DslSpan | null;
  /** Intrinsic Number for a range, or the exact element type resolved for a collection. */
  valueType?: DslNonArrayValueType;
};

export type LexicalScopeIndex = {
  rootScopeId: ScopeId;
  scopes: ReadonlyMap<ScopeId, LexicalScope>;
  scopeOfStatement: ReadonlyMap<number, ScopeId>;
  /** Each scope's declarations sorted by `statementIndex`. */
  declarationsByScope: ReadonlyMap<ScopeId, readonly ScopeDeclaration[]>;
  /** Full-document declaration order for position-based queries. */
  allDeclarations: readonly ScopeDeclaration[];
  forGroupIterationSlots: ReadonlyMap<ScopeId, ForGroupIterationSlot>;
  /** Dense indexes: never allocate from a raw statement index. */
  statementRankByIndex: ReadonlyMap<number, number>;
  scopeMetadataById: ReadonlyMap<ScopeId, ScopeMetadata>;
};

export type ScopeMetadata = {
  parentId: ScopeId | null;
  rank: number;
  depth: number;
  /** Nearest enclosing CAD group scope, || null outside every group. */
  effectiveGroupScopeId: ScopeId | null;
  /** Half-open DFS interval; ancestor checks are O(1). */
  treeEnter: number;
  treeExit: number;
};

/**
 * Resolves a stable identity for the statement at `statementIndex`. Required
 * - there is no positional default - because a "reasonable" fallback based
 * on array index would defeat the purpose of the injection (D-equivalent:
 * scope IDs must never be array-index-derived). Real callers get this from
 * src/dsl/lexicalScopeIndexAdapter.ts; unit tests may use a simple stub.
 */
export type ResolveStatementId = (statementIndex: number, statement: DslStatement) => string;
export type IncludeStatement = (statement: DslStatement, statementIndex: number) => boolean;

const ROOT_SCOPE_ID: ScopeId = "root";

const isForGroup = (statement: DslStatement) => statement.kind === "element" && statement.type === "forGroup";
const isConditionalGroup = (statement: DslStatement) => statement.kind === "element" && statement.type === "conditionalGroup";
type MutableScope = {
  kind: ScopeKind;
  parentId: ScopeId | null;
  openingStatementIndex: number | null;
  childIds: ScopeId[];
};

export const buildLexicalScopeIndex = (
  statements: readonly DslStatement[],
  resolveStatementId: ResolveStatementId,
  includeStatement: IncludeStatement = () => true
): LexicalScopeIndex => {
  const scopeIdCache = new Map<number, ScopeId>();

  // The single source of truth for "which scope is statement i in?" - always
  // derived by reading that statement's own `enclosing`, memoized, never by
  // replaying a push/pop stack of our own.
  const scopeOfStatement = (index: number): ScopeId => {
    const cached = scopeIdCache.get(index);
    if (cached !== undefined) return cached;
    const statement = statements[index];
    const enclosing = statement.enclosing;
    let scopeId: ScopeId;
    if (enclosing === null) {
      scopeId = ROOT_SCOPE_ID;
    } else {
      const parent = statements[enclosing.statementIndex];
      if (parent.kind === "group" || parent.kind === "namespace") {
        scopeId = `${parent.kind}:${resolveStatementId(enclosing.statementIndex, parent)}`;
      } else if (parent.kind === "example") {
        scopeId = `example:${resolveStatementId(enclosing.statementIndex, parent)}`;
      } else if (isForGroup(parent)) {
        scopeId = `for:${resolveStatementId(enclosing.statementIndex, parent)}`;
      } else if (isConditionalGroup(parent)) {
        scopeId = `if:${resolveStatementId(enclosing.statementIndex, parent)}:${enclosing.branch}`;
      } else if (parent.kind === "moduleDefinition") {
        scopeId = `module:${resolveStatementId(enclosing.statementIndex, parent)}`;
      } else if (parent.kind === "extract") {
        scopeId = `extract:${resolveStatementId(enclosing.statementIndex, parent)}`;
      } else if (parent.kind === "sewing" && parent.operation === "assembly") {
        scopeId = `assembly:${resolveStatementId(enclosing.statementIndex, parent)}`;
      } else if (parent.kind === "layout") {
        scopeId = `layout:${resolveStatementId(enclosing.statementIndex, parent)}`;
      } else {
        // Any other block-opening kind not tracked as a lexical scope here
        // transparently delegates to the parent's own containing scope.
        scopeId = scopeOfStatement(enclosing.statementIndex);
      }
    }
    scopeIdCache.set(index, scopeId);
    return scopeId;
  };

  // A `blockElse` only legitimately closes a `then` scope when it matched an
  // open `conditionalGroup`-then frame in the real parser pass; that is
  // exactly the case where its own `enclosing` points at the `if` statement
  // with `branch: "then"`. An invalid/stray `} else {` gets some other
  // `enclosing` value && never lands here, so `else` scopes are only ever
  // created where a real one exists.
  const conditionalGroupsWithElse = new Set<number>();
  statements.forEach((statement, statementIndex) => {
    if (!includeStatement(statement, statementIndex)) return;
    if (statement.kind !== "blockElse" || !statement.enclosing || statement.enclosing.branch !== "then") return;
    const parent = statements[statement.enclosing.statementIndex];
    if (isConditionalGroup(parent)) conditionalGroupsWithElse.add(statement.enclosing.statementIndex);
  });

  const scopes = new Map<ScopeId, MutableScope>();
  scopes.set(ROOT_SCOPE_ID, { kind: "root", parentId: null, openingStatementIndex: null, childIds: [] });

  const registerScope = (id: ScopeId, kind: ScopeKind, parentId: ScopeId, openingStatementIndex: number) => {
    if (scopes.has(id)) return;
    scopes.set(id, { kind, parentId, openingStatementIndex, childIds: [] });
    scopes.get(parentId)!.childIds.push(id);
  };

  statements.forEach((statement, index) => {
    if (!includeStatement(statement, index)) return;
    if (!statement.opensBlock && statement.kind !== "extract") return;
    const parentId = scopeOfStatement(index);
    if (statement.kind === "extract") {
      registerScope(`extract:${resolveStatementId(index, statement)}`, "extract", parentId, index);
    } else if (statement.kind === "group" || statement.kind === "namespace") {
      registerScope(`${statement.kind}:${resolveStatementId(index, statement)}`, statement.kind, parentId, index);
    } else if (statement.kind === "example") {
      registerScope(`example:${resolveStatementId(index, statement)}`, "example", parentId, index);
    } else if (isForGroup(statement)) {
      registerScope(`for:${resolveStatementId(index, statement)}`, "forGroup", parentId, index);
    } else if (isConditionalGroup(statement)) {
      const stableId = resolveStatementId(index, statement);
      registerScope(`if:${stableId}:then`, "then", parentId, index);
      if (conditionalGroupsWithElse.has(index)) registerScope(`if:${stableId}:else`, "else", parentId, index);
    } else if (statement.kind === "moduleDefinition") {
      registerScope(`module:${resolveStatementId(index, statement)}`, "module", parentId, index);
    } else if (statement.kind === "sewing" && statement.operation === "assembly") {
      registerScope(`assembly:${resolveStatementId(index, statement)}`, "assembly", parentId, index);
    } else if (statement.kind === "layout") {
      registerScope(`layout:${resolveStatementId(index, statement)}`, "layout", parentId, index);
    }
    // Any other opensBlock kind (for example a malformed statement the real
    // parser also refused to push a frame for) intentionally creates no scope.
  });

  const memberIndices = new Map<ScopeId, number[]>();
  const declarationsByScope = new Map<ScopeId, ScopeDeclaration[]>();
  const allDeclarations: ScopeDeclaration[] = [];
  const forGroupIterationSlots = new Map<ScopeId, ForGroupIterationSlot>();

  statements.forEach((statement, index) => {
    if (!includeStatement(statement, index)) return;
    const scopeId = scopeOfStatement(index);
    const members = memberIndices.get(scopeId);
    if (members) members.push(index);
    else memberIndices.set(scopeId, [index]);

    if (statement.kind === "typedDeclaration" && !nominalRecordTypeOfDslValueType(dslRequiredValueTypeOf(statement.valueType))) {
      const declaration: ScopeDeclaration = {
        scopeId,
        statementIndex: index,
        bindingKind: statement.bindingKind,
        name: statement.name,
        nameSpan: statement.nameSpan,
        declaredType: statement.valueType
      };
      const existing = declarationsByScope.get(scopeId);
      if (existing) existing.push(declaration);
      else declarationsByScope.set(scopeId, [declaration]);
      allDeclarations.push(declaration);
    } else if (isForGroup(statement) && statement.opensBlock) {
      const statementId=resolveStatementId(index,statement);
      const forScopeId = `for:${statementId}`;
      const variableAttr = statement.attrs.find((attr) => attr.key === "variable");
      forGroupIterationSlots.set(forScopeId, {
        statementId,
        scopeId: forScopeId,
        statementIndex: index,
        name: variableAttr?.value ?? "",
        nameSpan: variableAttr ? { start: variableAttr.valueStart, end: variableAttr.valueEnd } : null,
        ...(statement.kind === "element" && statement.forSource === undefined
          ? { valueType: { kind: "number" } }
          : {})
      });
    }
  });

  const finalizedScopes = new Map<ScopeId, LexicalScope>();
  for (const [id, info] of scopes) {
    const members = memberIndices.get(id) ?? [];
    const entryStatementIndex = members.length > 0 ? members[0] : statements.length;

    // Only `blockEnd` closes a group/forGroup/else scope. A `then` scope may
    // also be legitimately closed by its matching `blockElse` (see the
    // reasoning above); this is the one place `blockElse` counts as a valid
    // closer, because a rogue/duplicate `blockElse` can never be the last
    // member of a `then` scope (a valid flip only happens once, && nothing
    // afterward resolves back into the same `then` scope).
    let exitStatementIndex = info.kind === "extract" && members.length ? members[members.length - 1] + 1 : statements.length;
    if (id !== ROOT_SCOPE_ID && members.length > 0) {
      const lastMember = statements[members[members.length - 1]];
      const validCloser = lastMember.kind === "blockEnd" || (info.kind === "then" && lastMember.kind === "blockElse");
      if (validCloser) exitStatementIndex = members[members.length - 1];
    }

    finalizedScopes.set(id, {
      id,
      kind: info.kind,
      parentId: info.parentId,
      childIds: info.childIds,
      openingStatementIndex: info.openingStatementIndex,
      entryStatementIndex,
      exitStatementIndex
    });
  }

  const scopeOfStatementMap = new Map<number, ScopeId>();
  statements.forEach((statement, index) => {
    if (!includeStatement(statement, index)) return;
    scopeOfStatementMap.set(index, scopeOfStatement(index));
  });

  const statementRankByIndex = new Map<number, number>();
  statements.forEach((statement, index) => {
    if (!includeStatement(statement, index)) return;
    statementRankByIndex.set(index, statementRankByIndex.size);
  });
  const scopeMetadataById = new Map<ScopeId, ScopeMetadata>();
  let treeCursor = 0;
  const visitScope = (scopeId: ScopeId, depth: number, effectiveGroupScopeId: ScopeId | null) => {
    const scope = finalizedScopes.get(scopeId)!;
    const groupScopeId = scope.kind === "group" ? scopeId : effectiveGroupScopeId;
    const treeEnter = treeCursor++;
    // Reserve the record before recursing so every scope-id lookup is direct.
    scopeMetadataById.set(scopeId, {
      parentId: scope.parentId,
      rank: scopeMetadataById.size,
      depth,
      effectiveGroupScopeId: groupScopeId,
      treeEnter,
      treeExit: -1
    });
    for (const childId of scope.childIds) visitScope(childId, depth + 1, groupScopeId);
    const metadata = scopeMetadataById.get(scopeId)!;
    scopeMetadataById.set(scopeId, { ...metadata, treeExit: treeCursor });
  };
  visitScope(ROOT_SCOPE_ID, 0, null);

  return {
    rootScopeId: ROOT_SCOPE_ID,
    scopes: finalizedScopes,
    scopeOfStatement: scopeOfStatementMap,
    declarationsByScope,
    allDeclarations,
    forGroupIterationSlots,
    statementRankByIndex,
    scopeMetadataById
  };
};

/** Scope chain from `scopeId` up to root (root last). */
export const scopeChain = (index: LexicalScopeIndex, scopeId: ScopeId, spendWork?: (units: number) => boolean): readonly ScopeId[] => {
  const chain: ScopeId[] = [];
  let current: ScopeId | null = scopeId;
  while (current !== null) {
    if (spendWork && !spendWork(1)) return [];
    chain.push(current);
    current = index.scopes.get(current)?.parentId ?? null;
  }
  return chain;
};
