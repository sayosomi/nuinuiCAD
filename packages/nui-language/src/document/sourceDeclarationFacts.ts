import type { CompiledDslDocument } from "../dsl/dslDocument";
import type { SourceLexicalDeclaration } from "../dsl/sourceLexicalNamespaceIndex";
import { sourceOwnerForRuntimeElementId } from "../dsl/sourceOwnership";
import { scopeChain, type LexicalScope } from "../scalars/lexicalScopeIndex";
import type { ElementId } from "../types/geometry";
import {
  qualifySemanticIdentity, type DocumentQualifiedSemanticIdentity
} from "./multiDocumentPrimitives";
import {
  queryAuthoredSourceDeclarationNameOwner, sourceOperationGraphContext, sourceOperationGraphDocument,
  type AuthoredSourceOperationOwner, type SourceOperationFailure
} from "./sourceOperationAuthority";

/** Source-only declaration facts. The lexical chain is not a runtime
 * containment chain, and an inert declaration need not draw anything. */
export type SourceDeclarationFacts = {
  owner: AuthoredSourceOperationOwner;
  declaration: SourceLexicalDeclaration;
  lexicalScopes: readonly LexicalScope[];
};

export type SourceDeclarationFactsResult =
  | { status: "ready"; facts: SourceDeclarationFacts }
  | SourceOperationFailure;

/** Read the existing graph's exact physical name owner and lexical index.
 * No names, scope depths, or runtime IDs are re-resolved here. */
export const querySourceDeclarationFacts = (
  compiled: CompiledDslDocument,
  identity: DocumentQualifiedSemanticIdentity
): SourceDeclarationFactsResult => {
  const authority = sourceOperationGraphContext(compiled);
  if (authority.status !== "ready") return authority;
  const exact = sourceOperationGraphDocument(authority.context, identity.documentId);
  if (exact.status !== "ready") return exact;
  const { document } = exact;
  const declarations = document.sourceLexicalNamespace.allDeclarations.filter(
    declaration => declaration.statementId === identity.localIdentity
  );
  if (declarations.length !== 1) return {
    status: declarations.length ? "ambiguous" : "missing", reason: "statement"
  };
  const declaration = declarations[0]!;
  const statement = document.statements[declaration.statementIndex];
  const segments = statement?.namePhysicalSpan?.segments;
  if (!segments || segments.length !== 1 || !statement) return { status: "missing", reason: "range" };
  const range = segments[0]!;
  const owner = queryAuthoredSourceDeclarationNameOwner({
    compiled, source: document.source, range: { from: range.from, to: range.to },
    expectedText: declaration.name, expectedStatement: identity
  });
  if (owner.status !== "ready") return owner;
  const index = document.sourceLexicalNamespace.scopeIndex;
  if (index.scopeOfStatement.get(declaration.statementIndex) !== declaration.scopeId) {
    return { status: "stale", reason: "owner" };
  }
  const scopes = scopeChain(index, declaration.scopeId).map(id => index.scopes.get(id));
  if (scopes.some(scope => !scope) || scopes.at(-1)?.id !== index.rootScopeId) {
    return { status: "stale", reason: "owner" };
  }
  return { status: "ready", facts: { owner: owner.owner, declaration, lexicalScopes: scopes as LexicalScope[] } };
};

/** Join one concrete materialized element to its authored declaration using
 * the already-proven origin, never the displayed or repeated element name.
 * Generated rows must first be attributed to their evaluator-owned template;
 * this function deliberately does not infer a template from an ID string. */
export const queryRuntimeDeclarationFacts = (
  compiled: CompiledDslDocument, runtimeElementId: ElementId
): SourceDeclarationFactsResult => {
  const authority = sourceOperationGraphContext(compiled);
  if (authority.status !== "ready") return authority;
  if (!compiled.statementMap || !compiled.document?.elements.some(element => element.id === runtimeElementId)) {
    return { status: "missing", reason: "statement" };
  }
  const owner = sourceOwnerForRuntimeElementId({ ...compiled, statementMap: compiled.statementMap }, runtimeElementId);
  if (!owner) return { status: "missing", reason: "owner" };
  return querySourceDeclarationFacts(compiled, owner.sourceIdentity ??
    qualifySemanticIdentity(authority.context.rootDocumentId, owner.sourceStatementId));
};
