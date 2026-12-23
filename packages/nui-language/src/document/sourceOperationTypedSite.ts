import type { CompiledDslDocument } from "../dsl/dslDocument";
import { exactPhysicalSpan } from "../dsl/dslDiagnosticSpan";
import type { DslPhysicalSpan } from "../dsl/logicalStatementSourceMap";
import type { ModuleGeometryReferenceSite, ModuleScalarExpressionSite } from "../dsl/moduleSemanticTypes";
import { sourceTypedElementSites } from "../dsl/dslSourceTypedSites";
import type { DocumentQualifiedSemanticIdentity, DocumentTextRange, RootCurrentSourceSnapshot } from "./multiDocumentPrimitives";
import {
  queryAuthoredSourceOperationOwner, type AuthoredSourceOperationOwner, type SourceOperationFailure
} from "./sourceOperationAuthority";

export type SourceOperationTypedElementSite =
  | { kind: "scalar"; site: ModuleScalarExpressionSite }
  | { kind: "geometry"; site: ModuleGeometryReferenceSite };

export type SourceTypedElementOperationOwner = {
  owner: AuthoredSourceOperationOwner;
  moduleDefinitionId: string | null;
  physicalSpan: DslPhysicalSpan;
  typed: SourceOperationTypedElementSite;
};

export type SourceTypedElementOperationResult =
  | { status: "ready"; typed: SourceTypedElementOperationOwner }
  | SourceOperationFailure
  | { status: "missing" | "ambiguous" | "stale"; reason: "typed-site" };

export type SourceTypedElementOperationInput = {
  compiled: CompiledDslDocument;
  source: RootCurrentSourceSnapshot;
  statement: DocumentQualifiedSemanticIdentity;
  kind: SourceOperationTypedElementSite["kind"];
  parameterKey: string | null;
  range: DocumentTextRange;
  expectedText: string;
};

/** Bind a compiler-owned typed position to its canonical physical statement.
 * An expression is not a semantic declaration and gets no fabricated ID. */
export const querySourceTypedElementOperation = (input: SourceTypedElementOperationInput): SourceTypedElementOperationResult => {
  const owned = queryAuthoredSourceOperationOwner({
    compiled: input.compiled, source: input.source, range: input.range, expectedText: input.expectedText,
    expectedStatement: input.statement
  });
  if (owned.status !== "ready") return owned;
  const owner = owned.owner;
  const statement = input.compiled.statements[owner.statementIndex];
  if (!statement || statement.kind !== "element") return { status: "missing", reason: "typed-site" };
  const sites = sourceTypedElementSites(input.compiled, owner.statement.localIdentity);
  if (sites.status !== "ready") return { status: sites.status, reason: "typed-site" };
  const candidates: SourceOperationTypedElementSite[] = input.kind === "scalar"
    ? sites.scalar.map(site => ({ kind: "scalar", site }))
    : sites.geometry.filter(site => !site.runtimeOnly).map(site => ({ kind: "geometry", site }));
  const matchingKey = candidates.filter(candidate => candidate.site.parameterKey === input.parameterKey);
  const matches = matchingKey.flatMap(candidate => {
    const physicalSpan = exactPhysicalSpan(input.compiled.spans, statement, candidate.site.span);
    const first = physicalSpan?.segments[0];
    const last = physicalSpan?.segments.at(-1);
    return physicalSpan && first && last && physicalSpan.sourceRevision === input.source.sourceRevision &&
      first.from === input.range.from && last.to === input.range.to ? [{ candidate, physicalSpan }] : [];
  });
  if (matches.length !== 1) return { status: matches.length ? "ambiguous" : matchingKey.length ? "stale" : "missing", reason: "typed-site" };
  return { status: "ready", typed: {
    owner, moduleDefinitionId: sites.moduleDefinitionId, physicalSpan: matches[0]!.physicalSpan, typed: matches[0]!.candidate
  } };
};
