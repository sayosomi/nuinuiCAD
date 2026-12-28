import { classifyDslAuthoredStatementCaret, dslAuthoredStatementOwnsCaret } from "./dslCaretTarget";
import { authoredReadOnlyRangeMatches, safePhysicalSegments, sourceAndCompiledMatch, sourceOwnerByRuntimeElementId, sourceOwnerForRuntimeElementId, type SourceOwner } from "./sourceOwnership";
import { nestedPublicCanvasMemberFor } from "./nestedPublicCanvasMember";
import { readDslReferencePathSegments } from "./dslReferenceTokens";
import { queryRuntimeDeclarationFacts } from "../document/sourceDeclarationFacts";
import type { CompiledDslDocument } from "./dslDocument";
import type { DslPhysicalSpan, SourceSnapshot } from "./logicalStatementSourceMap";
import type { ElementId } from "../types/geometry";
import { authoredGraphReadOnlyRangeMatches } from "../document/sourceOperationAuthority";
import {
  sameDocumentSourceIdentity,sourceIdentityOf,
  type DocumentSourceIdentity,
  type MultiDocumentSourceSnapshot
} from "../document/multiDocumentPrimitives";

export type NormalizedSourceRange = { from: number; to: number };

export type DslCanvasSourceDefinitionInput = {
  source: SourceSnapshot;
  compiled: CompiledDslDocument;
  runtimeElementId: ElementId;
};

export type DslCanvasSourceTargetInput = {
  source: SourceSnapshot;
  compiled: CompiledDslDocument;
  position: number;
};

/** Internal source target. Statement identity never crosses a host boundary. */
export type DslCanvasSourceTarget = {
  sourceStatementIndex: number;
};

export type DslCanvasSourceDefinitionTarget = {
  source: DocumentSourceIdentity;
  sourceStatementIndex: number;
  range: NormalizedSourceRange;
};

const singleSafePhysicalSegment = (
  source: SourceSnapshot,
  span: DslPhysicalSpan | null | undefined
): NormalizedSourceRange | null => {
  const segments = safePhysicalSegments(source, span);
  if (!segments || segments.length !== 1) return null;
  const [segment] = segments;
  return { from: segment.from, to: segment.to };
};

const singleSafePhysicalSegmentForDocument = (
  source: MultiDocumentSourceSnapshot,
  span: DslPhysicalSpan | null | undefined
): NormalizedSourceRange | null => {
  if (!span || !Array.isArray(span.segments)) return null;
  const expectedRevision = source.kind === "root-current" ? source.sourceRevision : 0;
  if (span.sourceRevision !== expectedRevision || span.segments.length !== 1) return null;
  const [segment] = span.segments;
  if (
    !segment ||
    !Number.isInteger(segment.from) ||
    !Number.isInteger(segment.to) ||
    segment.from < 0 ||
    segment.to <= segment.from ||
    segment.to > source.normalizedSource.length
  ) return null;
  return { from: segment.from, to: segment.to };
};

const physicalSpanContains = (
  source: SourceSnapshot,
  span: DslPhysicalSpan | undefined,
  position: number
): boolean =>
  dslAuthoredStatementOwnsCaret(safePhysicalSegments(source, span) ?? [], position, source.normalizedSource.length);

/**
 * Resolve a selected runtime element to the exact authored identifier (or
 * keyword for an unnamed element). Runtime and statement identities remain
 * entirely inside this query and are never part of the returned range.
 */
export const queryDslCanvasSourceDefinition = ({
  source,
  compiled,
  runtimeElementId
}: DslCanvasSourceDefinitionInput): NormalizedSourceRange | null => {
  if (!sourceAndCompiledMatch(source, compiled) || !compiled.statementMap) return null;
  const owner = sourceOwnerForRuntimeElementId({
    statementMap: compiled.statementMap,
    moduleMaterialization: compiled.moduleMaterialization,
    moduleRuntimeContext: compiled.moduleRuntimeContext
  }, runtimeElementId);
  if (!owner) return null;
  if (owner.source && owner.source.kind !== "root-current") return null;
  const statement = compiled.statements[owner.sourceStatementIndex];
  if (!statement || statement.sourceRevision !== source.sourceRevision) return null;
  const range=singleSafePhysicalSegment(source,statement.name?statement.namePhysicalSpan:statement.keywordPhysicalSpan);
  return range&&authoredReadOnlyRangeMatches(source,compiled,range)?range:null;
};

/** Only an imported body occurrence can redirect to its proven root call. */
const importedBodyRootCaller = (
  source: SourceSnapshot,
  compiled: CompiledDslDocument,
  owner: SourceOwner,
  rootIdentity: Extract<DocumentSourceIdentity, { kind: "root-current" }>
): DslCanvasSourceDefinitionTarget | null => {
  const runtime = compiled.moduleMaterialization;
  const origin = owner.origin;
  const sourceStatementIndex = runtime?.sourceExecutionPositionByRuntimeElementId.get(owner.runtimeElementId);
  if (!runtime || runtime.rootDocumentId !== rootIdentity.documentId || !origin ||
      origin.kind !== "moduleBody" || sourceStatementIndex === undefined) return null;

  const unit = runtime.sourceExecutionUnits.find(item => item.sourceStatementIndex === sourceStatementIndex);
  if (!unit) return null;
  const caller = runtime.executionStatements[unit.runtimeStart];
  const body = runtime.executionStatements.slice(unit.runtimeStart + 1, unit.runtimeEnd)
    .find(entry => entry.runtimeElementId === owner.runtimeElementId);
  const statement = compiled.statements[sourceStatementIndex];
  const callerId = compiled.statementMap?.statementIdByStatementIndex?.get(sourceStatementIndex);
  const parentPath = caller?.runtimeInstancePath;
  const bodyPath = origin.runtimeInstancePath;
  if (!caller || !parentPath || parentPath.length !== 1 || !bodyPath || bodyPath.length < 1 ||
      parentPath[0] !== bodyPath[0] || !body || body.origin !== origin ||
      body.instancePath.length !== origin.instancePath.length ||
      !body.instancePath.every((step, i) => step === origin.instancePath[i]) ||
      !body.runtimeInstancePath || body.runtimeInstancePath.length !== bodyPath.length ||
      !body.runtimeInstancePath.every((step, i) => step === bodyPath[i]) ||
      body.executionUnitStatementIndex !== sourceStatementIndex ||
      caller.origin?.kind !== "moduleInstance" ||
      caller.origin.source?.kind !== "root-current" ||
      caller.origin.source.documentId !== rootIdentity.documentId ||
      caller.origin.source.sourceRevision !== rootIdentity.sourceRevision ||
      caller.origin.sourceStatementIndex !== sourceStatementIndex ||
      caller.sourceStatementIndex !== sourceStatementIndex ||
      !callerId || caller.sourceStatementId !== callerId ||
      caller.instancePath.length !== 1 || caller.instancePath[0] !== callerId ||
      origin.instancePath[0] !== callerId ||
      !statement || statement.kind !== "moduleInstance" ||
      statement.sourceRevision !== source.sourceRevision) return null;

  const name = singleSafePhysicalSegment(source, statement.moduleNamePhysicalSpan);
  if (!name || source.normalizedSource.slice(name.from, name.to) !== statement.moduleName) return null;
  const parsed = readDslReferencePathSegments(source.normalizedSource, name.from, name.to);
  const leaf = parsed.kind === "valid" ? parsed.segments.at(-1) : undefined;
  if (!leaf || leaf.end !== name.to) return null;
  return { source: rootIdentity, sourceStatementIndex, range: { from: leaf.start, to: leaf.end } };
};

/**
 * Resolve Canvas source ownership across the exact Module runtime context.
 * The returned source identity is document-qualified and is safe to hand to a
 * host adapter only after that adapter revalidates the source itself.
 */
const queryDslCanvasSourceDefinitionQualifiedTarget = ({
  source,
  compiled,
  runtimeElementId
}: DslCanvasSourceDefinitionInput): DslCanvasSourceDefinitionTarget | null => {
  if (!sourceAndCompiledMatch(source, compiled) || !compiled.statementMap) return null;
  const rootDocumentId = compiled.moduleRuntimeContext?.rootDocumentId;
  if (!rootDocumentId) return null;
  const owner = sourceOwnerForRuntimeElementId({
    statementMap: compiled.statementMap,
    moduleMaterialization: compiled.moduleMaterialization,
    moduleRuntimeContext: compiled.moduleRuntimeContext
  }, runtimeElementId);
  if (!owner || (owner.kind === "ordinary" &&
      compiled.moduleMaterialization?.runtimeIdentityByElementId.get(runtimeElementId)?.kind === "moduleBody")) return null;

  const rootSourceIdentity = {
    kind: "root-current" as const,
    documentId: rootDocumentId,
    sourceRevision: source.sourceRevision
  };
  if (owner.kind === "moduleBody" && owner.source?.kind === "dependency-saved") {
    const context = compiled.moduleRuntimeContext;
    const rootSource = context?.graph.rootSource;
    if (!context?.valid || !context.graph.valid || rootSource?.kind !== "root-current" ||
        rootSource.documentId !== rootDocumentId || rootSource.sourceRevision !== source.sourceRevision ||
        rootSource.normalizedSource !== source.normalizedSource) return null;
    const direct = nestedPublicCanvasMemberFor(compiled,runtimeElementId);
    if (direct) {
      const statement = compiled.statements[direct.callerSourceStatementIndex];
      if (statement?.kind !== "moduleInstance") return null;
      const span = singleSafePhysicalSegment(source,statement.moduleNamePhysicalSpan);
      if (!span || source.normalizedSource.slice(span.from,span.to) !== statement.moduleName) return null;
      const parsed = readDslReferencePathSegments(source.normalizedSource,span.from,span.to);
      const leaf = parsed.kind === "valid" ? parsed.segments.at(-1) : undefined;
      return leaf?.end === span.to ? {source:rootSourceIdentity,sourceStatementIndex:direct.callerSourceStatementIndex,
        range:{from:leaf.start,to:leaf.end}} : null;
    }
    return importedBodyRootCaller(source, compiled, owner, rootSourceIdentity);
  }
  const targetDocument = owner.sourceDocumentId
    ? compiled.moduleRuntimeContext?.documentFor(owner.sourceDocumentId)
    : undefined;
  const targetSource = owner.source ?? rootSourceIdentity;
  const targetStatements = targetDocument?.statements ?? compiled.statements;
  const targetStatement = targetStatements[owner.sourceStatementIndex];
  if (!targetStatement || targetStatement.sourceRevision !== (
    targetSource.kind === "root-current" ? targetSource.sourceRevision : 0
  )) return null;
  if (targetDocument && (
    targetDocument.documentId !== owner.sourceDocumentId ||
    targetDocument.sourceIdentity.kind !== targetSource.kind ||
    targetDocument.sourceIdentity.documentId !== targetSource.documentId ||
    (targetSource.kind === "root-current"
      ? targetDocument.sourceIdentity.kind !== "root-current" ||
        targetDocument.sourceIdentity.sourceRevision !== targetSource.sourceRevision
      : targetDocument.sourceIdentity.kind !== "dependency-saved" ||
        targetDocument.sourceIdentity.savedSourceFingerprint !== targetSource.savedSourceFingerprint)
  )) return null;
  // Named lexical declarations with a graph owner use the shared exact
  // declaration facts. Anonymous/structural statements still navigate to
  // their keyword or projected range; imported body redirection was handled
  // above and retains its distinct caller contract.
  const lexical = targetDocument?.sourceLexicalNamespace ?? compiled.sourceLexicalNamespace;
  if (targetStatement.name && lexical?.allDeclarations.some(declaration =>
    declaration.statementIndex === owner.sourceStatementIndex &&
    declaration.statementId === owner.sourceStatementId && declaration.kind !== "carry")) {
    const declaration = queryRuntimeDeclarationFacts(compiled, runtimeElementId);
    if (declaration.status !== "ready") return null;
    const { owner: authored } = declaration.facts;
    return { source: authored.source, sourceStatementIndex: authored.statementIndex, range: authored.range };
  }
  const targetSourceSnapshot: MultiDocumentSourceSnapshot = targetDocument?.source ?? {
    kind: "root-current",
    documentId: rootDocumentId,
    normalizedSource: source.normalizedSource,
    sourceRevision: source.sourceRevision
  };
  const range = singleSafePhysicalSegmentForDocument(
    targetSourceSnapshot,
    targetStatement.name ? targetStatement.namePhysicalSpan : targetStatement.keywordPhysicalSpan
  );
  return range
    ? { source: targetSource, sourceStatementIndex: owner.sourceStatementIndex, range }
    : null;
};

/** Runtime ownership chooses the declaration; the same authored physical
 * range fence used by Source definitions then proves its destination. */
export const queryDslCanvasSourceDefinitionQualified=(input:DslCanvasSourceDefinitionInput):DslCanvasSourceDefinitionTarget|null=>{
  const target=queryDslCanvasSourceDefinitionQualifiedTarget(input);
  if(!target)return null;
  const snapshot=input.compiled.moduleRuntimeContext?.documentFor(target.source.documentId)?.source;
  return snapshot&&sameDocumentSourceIdentity(sourceIdentityOf(snapshot),target.source)&&
    authoredGraphReadOnlyRangeMatches({compiled:input.compiled,source:snapshot,range:target.range})?target:null;
};

/** Shared collapsed-caret classification. Source operations can distinguish
 * a proven non-owner from conflicting claims and a stale snapshot. */
export const queryDslAuthoredStatementCaretOwnership = (
  source: SourceSnapshot,
  compiled: CompiledDslDocument,
  position: number,
  eligible: (statement: CompiledDslDocument["statements"][number], index: number) => boolean,
  preferInside = false
): {status:"ready";statementIndex:number}|{status:"missing"|"ambiguous"|"stale"} => {
  if (!sourceAndCompiledMatch(source, compiled) || !Number.isSafeInteger(position) ||
      position < 0 || position > source.normalizedSource.length) return {status:"stale"};
  let match: number | null = null;
  let inside = false;
  let ambiguous = false;
  for (const [index, statement] of compiled.statements.entries()) {
    if(!statement)return {status:"stale"};
    if (statement.sourceRevision !== source.sourceRevision || !eligible(statement, index)) continue;
    const hit = classifyDslAuthoredStatementCaret(
      safePhysicalSegments(source, statement.physicalSpan) ?? [], position, source.normalizedSource.length);
    if (hit === "none" || (inside && hit === "terminal")) continue;
    if (preferInside && hit === "inside" && !inside) {
      inside = true;
      match = index;
      ambiguous = false;
    } else if (match !== null) ambiguous = true;
    else match = index;
  }
  return ambiguous?{status:"ambiguous"}:match===null?{status:"missing"}:{status:"ready",statementIndex:match};
};

/** Find a unique, operation-eligible authored statement independently of
 * its edit range or runtime materialization. */
export const queryDslAuthoredStatementAtCaret = (
  source: SourceSnapshot,
  compiled: CompiledDslDocument,
  position: number,
  eligible: (statement: CompiledDslDocument["statements"][number], index: number) => boolean,
  preferInside = false
): number | null => {
  const result=queryDslAuthoredStatementCaretOwnership(source,compiled,position,eligible,preferInside);
  return result.status==="ready"?result.statementIndex:null;
};

/** Resolve an exact authored runtime-bearing statement at a normalized cursor. */
export const queryDslCanvasSourceTarget = ({
  source,
  compiled,
  position
}: DslCanvasSourceTargetInput): DslCanvasSourceTarget | null => {
  if (
    !sourceAndCompiledMatch(source, compiled) ||
    !compiled.statementMap ||
    !Number.isInteger(position) ||
    position < 0 ||
    position > source.normalizedSource.length
  ) return null;

  const owners = sourceOwnerByRuntimeElementId({
    statementMap: compiled.statementMap,
    moduleMaterialization: compiled.moduleMaterialization
  });
  const runtimeStatementIndexes = new Set(
    [...owners.values()].map((owner) => owner.sourceStatementIndex)
  );
  const statement = compiled.statements.find((candidate, statementIndex) =>
    runtimeStatementIndexes.has(statementIndex) &&
    candidate.sourceRevision === source.sourceRevision &&
    physicalSpanContains(source, candidate.physicalSpan, position)
  );
  return statement ? { sourceStatementIndex: compiled.statements.indexOf(statement) } : null;
};
