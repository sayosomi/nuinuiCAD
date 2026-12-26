import { referencePickOccurrenceSelections } from "../model/referencePickOrderedOccurrences";
import { occupiedImmutableGeometryValueReceipt, draftImmutableGeometryValuePublicationMatches, occupiedPureConstructionPublicationMatches, type StructuredRuntimePublicationProof } from "./referencePickStructuredReceipt";
import { completedStagePointReceiptFor, completedStagePointProposals } from "./referencePickStageReceipt";
import { measurementCompletedAuthoringCandidates, measurementDraftAuthoringCandidates, measurementExecutionReceiptFor, measurementReplacementProposals, measurementDraftTupleReceiptFor, parameterMeasurementDraftTupleReceiptFor, measurementDraftReplacementProposals, measurementDraftCandidateCompiled,measurementParameterExecutionReceiptFor,measurementParameterReplacementProposals } from "./referencePickMeasurementReceipt";
import { prepareRustEvaluation } from "../geometry/rustEvaluationRunner";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { candidateReferenceForSeed, retainedReferenceForSeed } from "./referencePickSeedIdentity";
import { hasInvalidClosedExamplePickArgument, ordinaryScopedPickOwnerForReference, rootStageSlotForPick, referencePickDraftExecutionFor, referencePickDraftExampleOccurrenceMatches } from "./referencePickDraftExecution";
import { localTerminalGeometryCompletionIsValid, proveTerminalTangentLineHole, type TerminalGeometryHoleParserEvidence } from "./referencePickTerminalGeometryHole";
import type { ReferencePickPointRankingContext } from "./referencePickPointRanking";
import { proveTemporarilyCompletedExtract, temporaryExtractExcludedElements, sameSavedCandidateSources } from "./referencePickExtractProjectionProof";
import type { CompiledDslDocument } from "@nuinuicad/nui-language";
import {
  isUnassignedScalarGeometryName,
  orderedConstructionReferenceSelectionCount,
  moduleSemanticIdentityKey,
  queryDslReferencePickTarget,
  completedStagePointSlotForTarget, pureConstructionDraftSourceAt, completedModuleArgumentSourceAt, moduleArgumentDraftSourceAt, generatedDraftReferenceSourceAt, ordinaryConstructionDraftSource, occupiedConstructionPickSource, structuredAuthoredPickScope, numericVacancyDraftSourceAt, staticModuleOccurrencesFor, completedModuleScalarArgumentPickSource,
  wholeMeasurementCheckedSourceAtTarget,
  wholeMeasurementDraftSourceAtTarget,parameterMeasurementTupleDraftAtTarget,parameterMeasurementDraftSourceAtTarget,parameterMeasurementCheckedSourceAtTarget,
  referencePickStatementIdentityAt,
  type DslReferencePickTarget,
  type SourceSnapshot
} from "@nuinuicad/nui-language";
import {
  referencePickCandidates,
  referencePickSourceIdentityAtTarget,
  referencePickNumericSubgeometryKey,
  referencePickCandidateOptionKey,
  type ReferencePickCandidate,
  type ReferencePickCandidateOption
} from "../model/referencePickCandidates";
import {
  cancelReferencePickSession,
  confirmReferencePickSession,
  confirmedReferencePickNumericResult,
  confirmedReferencePickResult,
  referencePickDraftProjectionIsCurrent,
  moveReferencePickDraft,
  removeReferencePickDraft,
  selectReferencePickDraft,
  selectReferencePickNumericGeometry,
  selectReferencePickNumericProperty,
  seedReferencePickNumericPropertyDraft,
  setReferencePickHover,
  startReferencePickSession,
  type ReferencePickHover,
  type ReferencePickSession
} from "../model/referencePickSession";
import { proveGraphPublishedDrawableForPick, type CanonicalGeometrySourceReference } from "../model/moduleSemanticCandidateBoundary";
import type { EvaluationResult } from "../types/geometry";
import {
  referencePickReferenceKey,
  referencePickAuthoredReferenceKey,
  referencePickAuthoredText,
  referencePickSeedReferences,
  orderedReferencePickList,
  referencePickNumericPropertyDraftFor,
  referencePickTargetMatchesProof,
  isCanonicalReferencePickReference,
  isValidNumericReferencePickCandidate,
  sameReferencePickTargetProof,
  type VscodeReferencePickConfirmedResult,
  type VscodeReferencePickNumericCandidate,
  type VscodeReferencePickNumericPropertyDraft,
  type VscodeReferencePickResult,
  type VscodeReferencePickStartRequest,
  type VscodeReferencePickSnapshotProvenance,
  type VscodeReferencePickStartedResult
} from "./referencePickProtocol";

/**
 * A pending local Module body's compiled drawing still has the exact direct
 * Example placements used by its marker proof. A nested saved body need
 * not live in the same file, but only its public export through the direct
 * authored receiver in that very outer placement can cross the boundary.
 */
const nestedSavedDraftExportAllowed = (
  authored: CompiledDslDocument,
  execution: CompiledDslDocument,
  target: DslReferencePickTarget,
  examples: ReadonlySet<string>,
  candidate: ReferencePickCandidate,
  option: ReferencePickCandidateOption,
  evaluation: EvaluationResult
): boolean => {
  const member=option.reference.authoredMember;
  const original=authored.moduleRuntimeContext,projected=execution.moduleRuntimeContext;
  const origin=execution.moduleMaterialization?.originByRuntimeElementId.get(candidate.elementId);
  const rootId=original?.rootDocumentId;
  if(!member||option.reference.occurrenceIndex!==undefined||target.syntax==="transformationTarget"||
    !original?.graph.valid||!projected?.graph.valid||!sameSavedCandidateSources(authored,execution)||!rootId||
    original.graph.rootSource.normalizedSource!==projected.graph.rootSource.normalizedSource||
    projected.graph.rootSource.sourceRevision!==target.sourceAnchor.sourceRevision||
    origin?.kind!=="moduleBody"||origin.instancePath.length<2||
    origin.source?.kind!=="dependency-saved"||origin.sourceDocumentId===rootId)return false;
  const [outerId,nestedId]=origin.instancePath;
  if(!outerId||!nestedId||!examples.has(outerId))return false;
  const outer=authored.moduleSemanticAnalysis?.instancesByStatementId.get(outerId);
  const nested=authored.moduleSemanticAnalysis?.instancesByStatementId.get(nestedId);
  if(!outer?.identity||!nested?.identity||outer.identity.documentId!==rootId||nested.identity.documentId!==rootId||
    !outer.callee?.definitionIdentity||nested.callerModuleDefinitionIdentity?.documentId!==rootId||
    nested.callerModuleDefinitionStatementId!==outer.callee.definitionStatementId||!nested.authoredCalleeImport)return false;
  const owner=original.definitionFor(outer.callee.definitionIdentity);
  if(!owner?.bodyStatementIds.includes(target.sourceAnchor.statementId)||!owner.bodyStatementIds.includes(nestedId))return false;
  const outerExecution=projected.instanceFor(outer.identity);
  const nestedExecution=projected.instanceFor(nested.identity);
  if(!outerExecution||!nestedExecution?.callee?.definitionIdentity)return false;
  const exported=projected.definitionFor(nestedExecution.callee.definitionIdentity)?.exports.filter(entry=>entry.kind==="geometry"&&entry.name===member.name);
  const entry=exported?.length===1?exported[0]:undefined;
  if(entry?.kind!=="geometry"||!entry.exportedIdentity||
    (entry.interfaceType!=="point"&&entry.interfaceType!=="line"&&entry.interfaceType!=="path"))return false;
  const proved=proveGraphPublishedDrawableForPick(execution,outerExecution,candidate.elementId,entry.interfaceType,evaluation,1);
  if(!proved.some(row=>row.name===entry.name&&row.exportedStatementId===entry.exportedStatementId&&row.exportedIdentity?.documentId===entry.exportedIdentity?.documentId))return false;
  const exact=referencePickSourceIdentityAtTarget(authored,target,option.reference);
  return Boolean(exact?.declarationDocumentId===entry.exportedIdentity.documentId&&
    exact.declarationStatementId===entry.exportedIdentity.localIdentity&&exact.moduleInstanceStatementIds.length===1&&
    exact.moduleInstanceStatementIds[0]===nestedId&&exact.moduleInstanceIdentityKeys?.length===1&&
    exact.moduleInstanceIdentityKeys[0]===moduleSemanticIdentityKey(nested.identity));
};

export type VscodeReferencePickCanvasSession = {
  request: VscodeReferencePickStartRequest;
  target: DslReferencePickTarget | null;
  candidates: readonly ReferencePickCandidate[];
  browseCandidates?: readonly ReferencePickCandidate[];
  retainedImmutableReferences?: readonly CanonicalGeometrySourceReference[];
  /** Full-current closed ordinary list with a row-by-row seed proof. */
  orderedOccurrences?: { min:number; max?:number };
  draft: ReferencePickSession;
  mode?: "target-bound" | "browse";
  stagedAuthoredMembers?: true;
  snapshot?: VscodeReferencePickSnapshotProvenance;
};

/** Route-neutral Canvas state. Protocol adapters provide the route-specific
 * request/result proof while this state owns the draft and candidate UX. */
export type VscodeReferencePickCanvasSessionLike = {
  request: {
    requestId: number;
    documentUri: string;
    documentVersion: number;
    preserveSourceFocus?: boolean;
  };
  target: DslReferencePickTarget | null;
  candidates: readonly ReferencePickCandidate[];
  browseCandidates?: readonly ReferencePickCandidate[];
  retainedImmutableReferences?: readonly CanonicalGeometrySourceReference[];
  orderedOccurrences?: { min:number; max?:number };
  draft: ReferencePickSession;
  mode?: "target-bound" | "browse" | "retarget";
  stagedAuthoredMembers?: true;
  snapshot?: VscodeReferencePickSnapshotProvenance;
};

/** Drawing-only receipt from the current Canvas hit or exact menu preview.
 * It cannot admit a draft, and loses authority when the option is replaced. */
export type ReferencePickCandidatePreview = {
  request: VscodeReferencePickCanvasSessionLike["request"];
  candidate: ReferencePickCandidate;
  option: ReferencePickCandidateOption;
};
export const visibleReferencePickCandidatePreviewLabel = (
  session: VscodeReferencePickCanvasSessionLike, preview: ReferencePickCandidatePreview | null | undefined
): string | null => {
  if (!preview || session.request !== preview.request || session.draft.status !== "active" ||
      !session.target || session.draft.multiplicity !== "single" || session.target.role === "numericPropertyBase" ||
      preview.option.kind === "numericProperty" || !session.candidates.includes(preview.candidate) ||
      !preview.candidate.options.includes(preview.option)) return null;
  // The menu's primary name is the authored reference, including its
  // qualifier or selector. If that name identifies several drawn owners,
  // leave the header neutral rather than hide the menu's disambiguation.
  const label = referencePickAuthoredText(preview.option.reference, undefined, session.stagedAuthoredMembers);
  if (session.candidates.some(candidate => candidate !== preview.candidate && candidate.options.some(option =>
      option.kind !== "numericProperty" && referencePickAuthoredText(option.reference, undefined, session.stagedAuthoredMembers) === label))) return null;
  return label;
};

/** Rendering, hit testing and Fit share the compiler-selected value geometry.
 * Header Pick instead retains drawable geometry and exposes its occurrences. */
export const referencePickCanvasEvaluationFor = (
  session: Pick<VscodeReferencePickCanvasSessionLike, "target" | "candidates">,
  evaluation: EvaluationResult
): EvaluationResult => {
  if (session.target?.syntax === "transformationTarget") return {
    ...evaluation, effectiveVisibleElementIds: new Set(session.candidates.map(candidate => candidate.elementId))
  };
  const computedGeometry = new Map(evaluation.computedGeometry);
  for (const candidate of session.candidates) {
    if (candidate.geometry) computedGeometry.set(candidate.elementId, candidate.geometry);
  }
  return { ...evaluation, computedGeometry };
};

export const createVscodeReferencePickCanvasSession = <
  TRequest extends VscodeReferencePickCanvasSessionLike["request"]
>({
  request,
  target,
  candidates,
  draft
}: {
  request: TRequest;
  target: DslReferencePickTarget;
  candidates: readonly ReferencePickCandidate[];
  draft: ReferencePickSession;
}): VscodeReferencePickCanvasSessionLike & { request: TRequest } => ({
  request,
  target,
  candidates,
  draft
});

/**
 * The coherent Canvas snapshot that supplied the geometry currently being
 * rendered. Its source is candidate authority only; the current Source
 * context remains the mutation and target authority.
 */
export type VscodeReferencePickCanvasSnapshot = {
  source: SourceSnapshot;
  compiled: CompiledDslDocument;
  evaluation: EvaluationResult;
  browseOnly?: true;
  temporaryExtract?: true;
  terminalGraphRoot?: TerminalGeometryHoleParserEvidence;
};

const coherentCanvasSnapshot = (
  snapshot: Pick<VscodeReferencePickCanvasSnapshot, "source" | "compiled">
): boolean => {
  const { source, compiled } = snapshot;
  return !source.normalizedSource.includes("\r") &&
    compiled.document !== null &&
    compiled.statementMap !== null &&
    compiled.sourceLexicalNamespace !== undefined &&
    compiled.spans.sourceMap.source === source.normalizedSource &&
    compiled.spans.sourceMap.sourceRevision === source.sourceRevision &&
    compiled.statementMap.sourceRevision === source.sourceRevision;
};

const sameReconciledStatementShape = (
  left: CompiledDslDocument["statements"][number],
  right: CompiledDslDocument["statements"][number]
): boolean => {
  if (left.kind !== right.kind) return false;
  if (left.kind !== "element" || right.kind !== "element") return true;
  return left.type === right.type && left.category === right.category;
};

const exactNormalizedStatementSourceFor = (
  compiled: CompiledDslDocument,
  statement: CompiledDslDocument["statements"][number]
): string | null => {
  const sourceMap = compiled.spans.sourceMap;
  const { from, to, sourceRevision } = statement.documentRange;
  if (
    statement.sourceRevision !== sourceRevision ||
    sourceRevision !== sourceMap.sourceRevision ||
    !Number.isInteger(from) ||
    !Number.isInteger(to) ||
    from < 0 ||
    to < from ||
    to > sourceMap.source.length
  ) return null;
  return sourceMap.source.slice(from, to);
};


/**
 * Re-anchor an exact-current target to the only statement with the same
 * reconciler-owned identity in the coherent Canvas snapshot. Statement IDs
 * are the existing source-of-truth for this proof; missing or duplicate IDs
 * fail closed rather than falling back to source positions or names.
 */
export const reanchorReferencePickTargetToCanvasSnapshot = ({
  target,
  currentCompiled,
  canvasSnapshot
}: {
  target: DslReferencePickTarget;
  currentCompiled: CompiledDslDocument;
  canvasSnapshot: VscodeReferencePickCanvasSnapshot;
}): DslReferencePickTarget | null => {
  if (!coherentCanvasSnapshot(canvasSnapshot)) return null;
  const currentStatement = currentCompiled.statements[target.sourceAnchor.statementIndex];
  if (!currentStatement) return null;

  const statementMap = canvasSnapshot.compiled.statementMap!;
  const statementId = target.sourceAnchor.statementId;
  const candidateStatementIndex = statementMap.statementIndexByStatementId?.get(statementId);
  if (candidateStatementIndex === undefined) return null;
  const matchingIndexes = [...(statementMap.statementIdByStatementIndex ?? [])]
    .filter(([, candidateId]) => candidateId === statementId)
    .map(([statementIndex]) => statementIndex);
  if (matchingIndexes.length !== 1 || matchingIndexes[0] !== candidateStatementIndex) return null;

  const candidateStatement = canvasSnapshot.compiled.statements[candidateStatementIndex];
  const candidateStatementInfo = statementMap.statements[candidateStatementIndex];
  const candidateScopeId = canvasSnapshot.compiled.sourceLexicalNamespace?.scopeIndex.scopeOfStatement.get(candidateStatementIndex);
  if (
    !candidateStatement ||
    !candidateStatementInfo ||
    !candidateScopeId ||
    !sameReconciledStatementShape(currentStatement, candidateStatement) ||
    statementMap.statementIdByStatementIndex?.get(candidateStatementIndex) !== statementId
  ) return null;

  if (target.syntax !== "transformationTarget") {
    // A stable target identity alone cannot prove a value's prefix. A moved
    // target or an edited upstream recipe would make the same inserted token
    // read different geometry from the pinned Canvas candidate. Only the
    // target being edited may differ; other source/scope identities stay exact.
    if (!sameSavedCandidateSources(currentCompiled, canvasSnapshot.compiled) ||
        candidateStatementIndex !== target.sourceAnchor.statementIndex ||
        currentCompiled.statements.length < canvasSnapshot.compiled.statements.length) return null;
    for (const [index, pinned] of canvasSnapshot.compiled.statements.entries()) {
      const current = currentCompiled.statements[index];
      if (index === target.sourceAnchor.statementIndex) continue;
      const currentSource = current && exactNormalizedStatementSourceFor(currentCompiled, current);
      const pinnedSource = exactNormalizedStatementSourceFor(canvasSnapshot.compiled, pinned);
      if (!current ||
          referencePickStatementIdentityAt(currentCompiled, index) !== referencePickStatementIdentityAt(canvasSnapshot.compiled, index) ||
          currentCompiled.sourceLexicalNamespace?.scopeIndex.scopeOfStatement.get(index) !==
            canvasSnapshot.compiled.sourceLexicalNamespace?.scopeIndex.scopeOfStatement.get(index) ||
          currentSource == null || pinnedSource === null || currentSource !== pinnedSource) return null;
    }
  }

  return {
    ...target,
    sourceAnchor: {
      ...target.sourceAnchor,
      sourceRevision: canvasSnapshot.source.sourceRevision,
      statementIndex: candidateStatementIndex,
      sourceOrderIndex: candidateStatementIndex,
      scopeId: candidateScopeId,
      statementRange: {
        from: candidateStatement.documentRange.from,
        to: candidateStatement.documentRange.to,
        startLine: candidateStatementInfo.range.startLine,
        endLine: candidateStatementInfo.range.endLine
      }
    }
  };
};

/**
 * Project a newly inserted, semantically queryable Source target onto the
 * coherent Canvas namespace without claiming that the old Canvas document
 * contains the new statement. Every existing Canvas statement must retain its
 * reconciler-owned identity, exact source and lexical scope. A middle insertion
 * must be a single transformation; appended authoring holes retain their
 * existing support. The insertion index is the candidate source-order boundary,
 * so later Canvas statements cannot become earlier transformation targets.
 */
export const reanchorInsertedReferencePickTargetToCanvasSnapshot = ({
  target,
  currentCompiled,
  canvasSnapshot
}: {
  target: DslReferencePickTarget;
  currentCompiled: CompiledDslDocument;
  canvasSnapshot: Pick<VscodeReferencePickCanvasSnapshot, "source" | "compiled" | "terminalGraphRoot">;
}): DslReferencePickTarget | null => {
  if (!coherentCanvasSnapshot(canvasSnapshot)) return null;
  const terminalGraphRoot = canvasSnapshot.terminalGraphRoot;
  if (terminalGraphRoot) {
    const map = currentCompiled.spans.sourceMap;
    const terminal = proveTerminalTangentLineHole({ normalizedSource: map.source, sourceRevision: map.sourceRevision },
      currentCompiled, target, terminalGraphRoot);
    if (!terminal || terminal.prefix !== canvasSnapshot.source.normalizedSource ||
        canvasSnapshot.source.sourceRevision !== map.sourceRevision + 1 ||
        !canvasSnapshot.compiled.moduleRuntimeContext?.valid ||
        canvasSnapshot.compiled.statements.length !== terminal.statementIndex) return null;
  } else if (target.syntax !== "transformationTarget" && !sameSavedCandidateSources(currentCompiled, canvasSnapshot.compiled)) return null;
  const currentIds = terminalGraphRoot?.statementIds ?? currentCompiled.statementMap?.statementIdByStatementIndex;
  const canvasIds = canvasSnapshot.compiled.statementMap?.statementIdByStatementIndex;
  const canvasScopeIndex = canvasSnapshot.compiled.sourceLexicalNamespace?.scopeIndex;
  const currentScopeIndex = currentCompiled.sourceLexicalNamespace?.scopeIndex;
  if (!currentIds || !canvasIds || !canvasScopeIndex || !currentScopeIndex) return null;

  const canvasLength = canvasSnapshot.compiled.statements.length;
  const insertedIndex = target.sourceAnchor.statementIndex;
  const middleInsertion = insertedIndex < canvasLength;
  const insertedStatement = currentCompiled.statements[insertedIndex];
  const insertedCount = insertedStatement?.kind === "extract"
    ? 1 + insertedStatement.parts.length : 1;
  const removableExtract = insertedStatement?.kind === "extract" &&
    currentCompiled.statements.slice(insertedIndex + 1, insertedIndex + insertedCount).every(statement =>
      statement.kind === "element" && statement.extractPart?.declarationIndex === insertedIndex);
  if (
    insertedIndex < 0 || insertedIndex > canvasLength ||
    currentCompiled.statements.length <= canvasLength ||
    (middleInsertion && (
      !removableExtract && (target.syntax !== "transformationTarget" || insertedStatement?.kind !== "transformation") ||
      currentCompiled.statements.length !== canvasLength + insertedCount
    )) ||
    currentIds.get(insertedIndex) !== target.sourceAnchor.statementId ||
    (terminalGraphRoot !== undefined && new Set(currentIds.values()).size !== currentIds.size) ||
    [...currentIds.values()].filter((statementId) => statementId === target.sourceAnchor.statementId).length !== 1 ||
    [...canvasIds.values()].filter((statementId) => statementId === target.sourceAnchor.statementId).length > 0 ||
    !canvasScopeIndex.scopes.has(target.sourceAnchor.scopeId) ||
    currentScopeIndex.scopeOfStatement.get(insertedIndex) !== target.sourceAnchor.scopeId
  ) return null;

  for (let index = 0; index < canvasLength; index += 1) {
    const currentIndex = middleInsertion && index >= insertedIndex ? index + insertedCount : index;
    const currentId = currentIds.get(currentIndex);
    const canvasId = canvasIds.get(index);
    const currentStatement = currentCompiled.statements[currentIndex];
    const canvasStatement = canvasSnapshot.compiled.statements[index];
    if (!currentStatement || !canvasStatement || !sameReconciledStatementShape(currentStatement, canvasStatement)) return null;

    if (currentId !== canvasId) return null;
    if (currentId !== undefined && (
      (!terminalGraphRoot && currentCompiled.statementMap?.statementIndexByStatementId?.get(currentId) !== currentIndex) ||
      canvasSnapshot.compiled.statementMap?.statementIndexByStatementId?.get(currentId) !== index
    )) return null;

    const currentScopeId = currentScopeIndex.scopeOfStatement.get(currentIndex);
    const canvasScopeId = canvasScopeIndex.scopeOfStatement.get(index);
    if (currentScopeId !== canvasScopeId) return null;
    if (currentScopeId !== undefined) {
      const currentScope = currentScopeIndex.scopes.get(currentScopeId);
      const canvasScope = canvasScopeIndex.scopes.get(currentScopeId);
      if (!currentScope || !canvasScope || currentScope.kind !== canvasScope.kind || currentScope.parentId !== canvasScope.parentId) return null;
    }

    const currentSource = exactNormalizedStatementSourceFor(currentCompiled, currentStatement);
    const canvasSource = exactNormalizedStatementSourceFor(canvasSnapshot.compiled, canvasStatement);
    if (currentSource === null || canvasSource === null || currentSource !== canvasSource) return null;
  }

  return {
    ...target,
    sourceAnchor: {
      ...target.sourceAnchor,
      sourceRevision: canvasSnapshot.source.sourceRevision,
      statementIndex: insertedIndex,
      sourceOrderIndex: insertedIndex,
      scopeId: target.sourceAnchor.scopeId
    }
  };
};

const candidateCompiledForReferencePickTarget = (
  compiled: CompiledDslDocument,
  target: DslReferencePickTarget
): CompiledDslDocument => {
  const namespace = compiled.sourceLexicalNamespace;
  if (!namespace || namespace.scopeIndex.scopeOfStatement.get(target.sourceAnchor.statementIndex) === target.sourceAnchor.scopeId) return compiled;
  const scopeOfStatement = new Map(namespace.scopeIndex.scopeOfStatement);
  scopeOfStatement.set(target.sourceAnchor.statementIndex, target.sourceAnchor.scopeId);
  return {
    ...compiled,
    sourceLexicalNamespace: {
      ...namespace,
      scopeIndex: {
        ...namespace.scopeIndex,
        scopeOfStatement
      }
    }
  };
};

export const referencePickCandidateReferences = (
  candidates: readonly ReferencePickCandidate[]
): CanonicalGeometrySourceReference[] => {
  const seen = new Set<string>();
  const result: CanonicalGeometrySourceReference[] = [];
  for (const candidate of candidates) {
    for (const option of candidate.options) {
      if (!isCanonicalReferencePickReference(option.reference)) continue;
      const key = referencePickReferenceKey(option.reference);
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(option.reference);
    }
  }
  return result;
};

const uniqueNumericCandidates = (
  candidates: readonly ReferencePickCandidate[]
): VscodeReferencePickNumericCandidate[] => {
  const byReference = new Map<string, VscodeReferencePickNumericCandidate>();
  for (const candidate of candidates) {
    for (const option of candidate.options) {
      if (option.kind !== "numericProperty") continue;
      const key = referencePickReferenceKey(option.reference);
      const previous = byReference.get(key);
      if (!previous) {
        byReference.set(key, { reference: option.reference, properties: [...option.properties] });
        continue;
      }
      byReference.set(key, {
        reference: previous.reference,
        properties: [...new Set([...previous.properties, ...option.properties])]
      });
    }
  }
  return [...byReference.values()];
};

const resultBase = (session: VscodeReferencePickCanvasSession) => ({
  type: "referencePickResult" as const,
  requestId: session.request.requestId,
  documentUri: session.request.documentUri,
  documentVersion: session.request.documentVersion,
  targetProof: session.request.targetProof,
  ...(session.snapshot ? { snapshot: session.snapshot } : {})
});

const temporaryExtractCandidateFilter = (compiled: CompiledDslDocument, target: DslReferencePickTarget) => {
  const excluded = temporaryExtractExcludedElements(compiled, target);
  return (candidate: ReferencePickCandidate): boolean => Boolean(compiled.typedDependencyGraph &&
    !excluded.has(candidate.elementId) && compiled.statementMap?.byElementId.has(candidate.elementId) &&
    !compiled.moduleMaterialization?.originByRuntimeElementId.has(candidate.elementId));
};

const mergeBrowseCandidates = (trusted: readonly ReferencePickCandidate[], browse: readonly ReferencePickCandidate[], current: boolean): ReferencePickCandidate[] => {
  const keys = new Set(trusted.flatMap(c => c.options.map(referencePickCandidateOptionKey)));
  const result: ReferencePickCandidate[] = trusted.map(c => ({ ...c, options: c.options.map(o => ({ ...o, authority: { status: "confirmed" as const, reason: "Current Source operand compatibility proven" } })) }));
  for (const c of browse) {
    const options = c.options.filter(o => !keys.has(referencePickCandidateOptionKey(o))).map(o => ({ ...o, authority: {
      status: current ? "incompatible" as const : "unverified" as const,
      reason: current ? "Not compatible with the current Source operand; explicit insertion is available" : "Pinned Canvas reference; compatibility with current Source is unverified"
    } }));
    if (!options.length) continue;
    const existing = result.findIndex(item => item.elementId === c.elementId);
    if (existing < 0) result.push({ ...c, options });
    else result[existing] = { ...result[existing]!, options: [...result[existing]!.options, ...options] };
  }
  return result;
};

const startBrowseSession = (request: VscodeReferencePickStartRequest, canvas: VscodeReferencePickCanvasSnapshot, source: SourceSnapshot, currentCompiled: CompiledDslDocument, allow: (candidate: ReferencePickCandidate) => boolean = () => true): { session: VscodeReferencePickCanvasSession | null; result: VscodeReferencePickResult } => {
  if (!coherentCanvasSnapshot(canvas)) return { session: null, result: { type: "referencePickResult", requestId: request.requestId, documentUri: request.documentUri, documentVersion: request.documentVersion, targetProof: request.targetProof, status: "rejected" } };
  const matchesCurrentSource = canvas.source.normalizedSource === source.normalizedSource && sameSavedCandidateSources(currentCompiled, canvas.compiled);
  const stagedAuthoredMembers = canvas.compiled.stagedRootScalarReferenceRoles;
  const candidates = referencePickCandidates({ compiled: canvas.compiled, evaluation: canvas.evaluation, target: null, stagedAuthoredMembers }).filter(allow).map(c => ({ ...c, options: c.options.map(o => ({ ...o, authority: { status: "unverified" as const, reason: matchesCurrentSource ? "Browse has no proven destination operand" : canvas.browseOnly ? "Independently compiled unchanged Source prefix; current destination compatibility is unverified" : "Pinned Canvas differs from current Source" } })) }));
  const snapshot = { sourceRevision: canvas.source.sourceRevision, matchesCurrentSource, origin: canvas.temporaryExtract ? "temporary-extract" as const : canvas.browseOnly ? "independent-prefix" as const : canvas.compiled === currentCompiled ? "current" as const : "pinned" as const };
  const session: VscodeReferencePickCanvasSession = { request, target: null, mode: "browse", snapshot, stagedAuthoredMembers, candidates, draft: startReferencePickSession({ expectedGeometryInterface: "path", role: "geometry", multiplicity: "single" }) };
  return { session, result: { ...resultBase(session), status: "started", sessionMode: "browse", candidateReferences: [], browseReferences: referencePickCandidateReferences(candidates), browseNumericCandidates: uniqueNumericCandidates(candidates), snapshot } };
};

export const referencePickSelectedText = (session: VscodeReferencePickCanvasSessionLike): string | null => {
  if (!referencePickDraftProjectionIsCurrent(session.draft)) return null;
  const numeric = session.draft.numericProperty?.draft;
  const reference = numeric?.reference ?? (session.draft.draftReferences.length === 1 ? session.draft.draftReferences[0] : undefined);
  if (!reference || !isCanonicalReferencePickReference(reference)) return null;
  if (!session.candidates.some(c => c.options.some(o => referencePickReferenceKey(o.reference) === referencePickReferenceKey(reference) &&
    (numeric ? o.kind === "numericProperty" && o.properties.includes(numeric.property) : o.kind !== "numericProperty")))) return null;
  return referencePickAuthoredText(reference, numeric?.property, session.stagedAuthoredMembers);
};

export const referencePickDraftIsConfirmed = (session: VscodeReferencePickCanvasSessionLike): boolean => {
  if (!referencePickDraftProjectionIsCurrent(session.draft)) return false;
  const numeric = session.draft.numericProperty?.draft;
  const references = numeric ? [numeric.reference] : session.draft.draftReferences;
  const count=session.orderedOccurrences;
  return references.length > 0 && (!count||(references.length>=count.min&&(count.max===undefined||references.length<=count.max))) && references.every(ref => session.candidates.some(c => c.options.some(o =>
    referencePickReferenceKey(o.reference) === referencePickReferenceKey(ref) &&
    (!o.authority || o.authority.status === "confirmed") &&
    (numeric ? o.kind === "numericProperty" && o.properties.includes(numeric.property) : o.kind !== "numericProperty")
  ))||(!numeric&&session.draft.multiplicity==="multiple"&&session.retainedImmutableReferences?.some(old=>
    referencePickAuthoredReferenceKey(old)===referencePickAuthoredReferenceKey(ref))));
};

/**
 * Starts a Canvas-side draft from the exact current target. For an intentionally
 * pinned Canvas, candidate geometry may come from the coherent rendered
 * snapshot after a reconciler-identity re-anchor. No Source mutation occurs
 * here.
 */
export const startVscodeReferencePickCanvasSession = ({
  request,
  authoritativeDocumentUri,
  authoritativeDocumentVersion,
  source,
  compiled,
  evaluation,
  evaluationIsCurrent,
  candidateSnapshot,
  stagePublicationProof,
  immutableValuePublicationProof,
  requireCandidates = false,
  browseOnly = false,
  authoringSourceOnly=false
}: {
  request: VscodeReferencePickStartRequest;
  authoritativeDocumentUri: string;
  authoritativeDocumentVersion: number;
  source: SourceSnapshot;
  compiled: CompiledDslDocument;
  evaluation: EvaluationResult;
  evaluationIsCurrent: boolean;
  candidateSnapshot?: VscodeReferencePickCanvasSnapshot;
  stagePublicationProof?: StructuredRuntimePublicationProof;
  immutableValuePublicationProof?: StructuredRuntimePublicationProof|null;
  /** Probe a pinned authority before falling back to incomplete-source projection. */
  requireCandidates?: boolean;
  browseOnly?: boolean;
  /** Host-verified current native candidate. Validate source reference roles,
   * not the numeric outcome of a future Source edit. */
  authoringSourceOnly?:boolean;
}): {
  session: VscodeReferencePickCanvasSession | null;
  result: VscodeReferencePickResult;
  pointRanking?: ReferencePickPointRankingContext;
} => {
  const rejected = (status: "stale" | "rejected"): VscodeReferencePickResult => ({
    type: "referencePickResult",
    requestId: request.requestId,
    documentUri: request.documentUri,
    documentVersion: request.documentVersion,
    targetProof: request.targetProof,
    status
  });
  if (
    request.documentUri !== authoritativeDocumentUri ||
    request.documentVersion !== authoritativeDocumentVersion ||
    (!evaluationIsCurrent && !candidateSnapshot)
  ) return { session: null, result: rejected("stale") };
  const target = queryDslReferencePickTarget({
    source,
    position: request.normalizedSourceOffset,
    semantic: {
      sourceRevision: source.sourceRevision,
      sourceText: source.normalizedSource,
      compiled
    }
  });
  if (request.mode !== "browse" && (!target || !request.targetProof || !referencePickTargetMatchesProof(source.normalizedSource, target, request.targetProof))) {
    return { session: null, result: rejected("stale") };
  }

  if (request.mode !== "browse" && target && hasInvalidClosedExamplePickArgument(compiled, target)) {
    return { session: null, result: rejected("rejected") };
  }
  if (request.mode === "browse" || browseOnly) {
    const canvas = candidateSnapshot ?? { source, compiled, evaluation };
    if (canvas.temporaryExtract) {
      if (!target || !request.targetProof || !referencePickTargetMatchesProof(source.normalizedSource, target, request.targetProof)) return { session: null, result: rejected("stale") };
      const proof = proveTemporarilyCompletedExtract({ target, currentCompiled: compiled, canvasSnapshot: canvas });
      if (!proof || !canvas.compiled.typedDependencyGraph) return { session: null, result: rejected("rejected") };
      return startBrowseSession(request, canvas, source, compiled, temporaryExtractCandidateFilter(canvas.compiled, proof));
    }
    return startBrowseSession(request, canvas, source, compiled);
  }
  if (!target || !request.targetProof) return { session: null, result: rejected("stale") };

  const authoringDraft = candidateSnapshot &&
    candidateSnapshot.compiled === referencePickDraftExecutionFor(compiled, target) &&
    candidateSnapshot.source.normalizedSource === source.normalizedSource &&
    candidateSnapshot.source.sourceRevision === source.sourceRevision;
  const temporaryTarget = candidateSnapshot && sameSavedCandidateSources(compiled, candidateSnapshot.compiled)
    ? proveTemporarilyCompletedExtract({ target, currentCompiled: compiled, canvasSnapshot: candidateSnapshot }) : null;
  const candidateTarget = candidateSnapshot && !authoringDraft
    ? temporaryTarget ?? reanchorReferencePickTargetToCanvasSnapshot({ target, currentCompiled: compiled, canvasSnapshot: candidateSnapshot }) ??
      reanchorInsertedReferencePickTargetToCanvasSnapshot({ target, currentCompiled: compiled, canvasSnapshot: candidateSnapshot })
    : target;
  if (!candidateTarget) return { session: null, result: rejected("stale") };
  const graphDraft = authoringDraft && candidateSnapshot && compiled.graphUnassignedReferenceTargets
    ? candidateSnapshot.compiled : undefined;
  const scopedMarkers = graphDraft ? compiled.graphUnassignedReferenceTargets?.get(target.sourceAnchor.statementIndex) : undefined;
  const exactMarkedSlot = scopedMarkers?.find(marker =>
    marker.range.from === target.range.from && marker.range.to === target.range.to);
  const markedSlot = exactMarkedSlot ?? scopedMarkers?.[0];
  const moduleArgumentDraft=authoringDraft?moduleArgumentDraftSourceAt(compiled,target):null;
  const exampleInstances = markedSlot?.exampleInstanceIds && new Set(markedSlot.exampleInstanceIds);
  const authoredDraftPaths=moduleArgumentDraft?.slot.exampleRuntimePaths??markedSlot?.exampleRuntimePaths;
  const occurrencePathFor=(id:string,paths:readonly (readonly string[])[])=>{
    const origin=candidateCompiled.moduleMaterialization?.originByRuntimeElementId.get(id);
    const runtime=origin?.runtimeInstancePath??origin?.instancePath;
    if(!origin||!runtime)return null;
    const found=paths.filter(path=>runtime.length>=path.length&&path.every((step,i)=>runtime[i]===step));
    return found.length===1?found[0]!:null;
  };
  const candidateCompiled = authoringDraft && candidateSnapshot
    ? measurementDraftCandidateCompiled(compiled) ?? { ...compiled, document: candidateSnapshot.compiled.document,
        ...(graphDraft ? {
          moduleMaterialization: graphDraft.moduleMaterialization,
          moduleGeometryRuntime: graphDraft.moduleGeometryRuntime
        } : {}) }
    : candidateSnapshot
    ? candidateCompiledForReferencePickTarget(candidateSnapshot.compiled, candidateTarget)
    : compiled;
  const candidateEvaluation = candidateSnapshot?.evaluation ?? evaluation;
  const authoredRoles = compiled.stagedRootScalarReferenceRoles;
  const rootStagePhase = authoringDraft ? compiled.unassignedReferenceDraft?.rootStagePhase : undefined;
  const stageSlot = rootStagePhase ? rootStageSlotForPick(compiled, target) : undefined;
  const edgeOwners = rootStagePhase?.edgeKnownOwnersByOrdinal;
  const siblingOwner = stageSlot?.stageOrdinal !== undefined
    ? edgeOwners?.get(1 - stageSlot.stageOrdinal) : undefined;
  const phaseOwners = stageSlot && (stageSlot.phase === "stageHeader" ? rootStagePhase?.targetOwnerIds : rootStagePhase?.pointOwnerIds);
  const moduleStage = authoringDraft ? compiled.unassignedReferenceDraft?.moduleStagePoint : undefined;
  const savedRootAnglePoints = authoringDraft ? compiled.unassignedReferenceDraft?.savedRootAnglePoints : undefined;
  const moduleAnglePointOwners = authoringDraft && candidateTarget.sourceAnchor.statementId ===
    compiled.unassignedReferenceDraft?.missingScalarGeometryOwnerStatementId
    ? compiled.unassignedReferenceDraft?.moduleAnglePointOwners : undefined;
  const bezierAngleDraft = authoringDraft ? compiled.unassignedReferenceDraft?.moduleBezierAngle : undefined;
  const moduleMeasurementPointOwners = moduleAnglePointOwners ??
    (bezierAngleDraft?.proof.ownerStatementId === candidateTarget.sourceAnchor.statementId
      ? bezierAngleDraft.pointOwnerIds : undefined);
  const candidateForAuthoredPath=(candidate:ReferencePickCandidate,paths:readonly (readonly string[])[])=>{
    const path=occurrencePathFor(candidate.elementId,paths);
    if(!path)return [];
    const origin=candidateCompiled.moduleMaterialization?.originByRuntimeElementId.get(candidate.elementId);
    const runtime=origin?.runtimeInstancePath??origin?.instancePath;
    if(!origin||!runtime)return [];
    const options=candidate.options.filter(option=>{
      const exact=referencePickSourceIdentityAtTarget(compiled,target,option.reference);
      if(!exact)return false;
      if(runtime.length===path.length)return exact.declarationStatementId===origin.sourceStatementId&&
        (!exact.declarationDocumentId||exact.declarationDocumentId===origin.sourceDocumentId)&&
        origin.sourceDocumentId===compiled.moduleRuntimeContext?.rootDocumentId;
      const execution=graphDraft??candidateSnapshot?.compiled??candidateCompiled;
      if(!option.reference.authoredMember||exact.moduleInstanceStatementIds.length!==1||
         origin.instancePath[path.length]!==exact.moduleInstanceStatementIds[0])return false;
      const graph=execution.moduleRuntimeContext;
      const outerId=origin.instancePath[0],rootId=graph?.rootDocumentId;
      const outer=outerId&&rootId?graph?.instanceFor({documentId:rootId,localIdentity:outerId}):undefined;
      const type=candidate.actualGeometryInterface;
      if(!outer||(type!=="point"&&type!=="line"&&type!=="path"))return false;
      return proveGraphPublishedDrawableForPick(execution,outer,candidate.elementId,type,candidateEvaluation,path.length).some(entry=>
        entry.name===option.reference.authoredMember?.name&&entry.exportedStatementId===exact.declarationStatementId&&
        entry.exportedIdentity?.documentId===exact.declarationDocumentId);
    });
    return options.length?[{...candidate,options}]:[];
  };
  let candidates = referencePickCandidates({ compiled: candidateCompiled, evaluation: candidateEvaluation,
    target: candidateTarget, excludeCyclicSourceReferences: true, stagedAuthoredMembers: authoredRoles })
    .filter(temporaryTarget ? temporaryExtractCandidateFilter(candidateCompiled, candidateTarget) : () => true)
    .flatMap(candidate => {
      if (phaseOwners) {
        const index = compiled.statementMap?.byElementId.get(candidate.elementId)?.statementIndex;
        const origin = graphDraft?.moduleMaterialization?.originByRuntimeElementId.get(candidate.elementId);
        const statementId = origin?.kind === "moduleBody"
          ? (origin.sourceDocumentId === compiled.moduleRuntimeContext?.rootDocumentId && exampleInstances &&
            referencePickDraftExampleOccurrenceMatches(graphDraft, candidate.elementId, exampleInstances)
            ? origin.sourceStatementId : undefined)
          : index === undefined ? undefined : compiled.statementMap?.statementIdByStatementIndex?.get(index);
        if (!statementId || !phaseOwners.has(statementId) || statementId === siblingOwner) return [];
      }
      if (savedRootAnglePoints) {
        const options = candidate.options.filter(({ reference }) => reference.pointKey === undefined &&
          reference.occurrenceIndex === undefined && !reference.authoredMember &&
          savedRootAnglePoints.get(reference.base) === candidate.elementId);
        return options.length ? [{ ...candidate, options }] : [];
      }
      if (exactMarkedSlot?.ordinaryExampleCandidatesOnly || exactMarkedSlot?.coordinateDistanceFixedPointId) {
        const statementMap = graphDraft?.statementMap;
        const index = statementMap?.byElementId.get(candidate.elementId)?.statementIndex;
        const id = index === undefined ? undefined : statementMap?.statementIdByStatementIndex?.get(index);
        if (!id || graphDraft?.moduleMaterialization?.originByRuntimeElementId.has(candidate.elementId)) return [];
        const options = candidate.options.filter(({ reference }) =>
          !reference.authoredMember && reference.occurrenceIndex === undefined &&
          ordinaryScopedPickOwnerForReference(compiled, target,referencePickAuthoredText(reference,undefined,authoredRoles)) === id);
        return options.length ? [{ ...candidate, options }] : [];
      }
      if(authoredDraftPaths)return candidateForAuthoredPath(candidate,authoredDraftPaths);
      if (!exampleInstances) return [candidate];
      const localOccurrence = referencePickDraftExampleOccurrenceMatches(graphDraft, candidate.elementId, exampleInstances);
      if (moduleMeasurementPointOwners) {
        const origin = graphDraft?.moduleMaterialization?.originByRuntimeElementId.get(candidate.elementId);
        if (!localOccurrence || !origin || !moduleMeasurementPointOwners.has(origin.sourceStatementId)) return [];
        const options = candidate.options.filter(({ reference }) => reference.pointKey === undefined &&
          reference.occurrenceIndex === undefined && !reference.authoredMember && isUnassignedScalarGeometryName(reference.base));
        return options.length ? [{ ...candidate, options }] : [];
      }
      if (moduleStage) {
        // This stage has a closed set of proved point owners. A saved public
        // geometry candidate does not acquire stage authority by lexical eligibility.
        const origin = graphDraft?.moduleMaterialization?.originByRuntimeElementId.get(candidate.elementId);
        return localOccurrence && origin && moduleStage.pointOwnerIds.has(origin.sourceStatementId) ? [candidate] : [];
      }
      if (localOccurrence) return [candidate];
      if (!graphDraft || (exactMarkedSlot?.role !== target.role && moduleArgumentDraft?.slot.role!==target.role)) return [];
      const options = candidate.options.filter(option =>
        nestedSavedDraftExportAllowed(compiled, graphDraft, target, exampleInstances, candidate, option, candidateEvaluation));
      return options.length ? [{ ...candidate, options }] : [];
    });
  // A shared authored construction may be evaluated by several Example
  // calls. A source reference must have an authentic visible candidate in
  // each call, not merely the one currently under the pointer.
  const parameterTuple=parameterMeasurementTupleDraftAtTarget(compiled,target);
  const measurementDraft = wholeMeasurementDraftSourceAtTarget(compiled,target)??parameterTuple;
  const pureDraft=authoringDraft&&pureConstructionDraftSourceAt(compiled,target);
  const numericDraft=authoringDraft&&numericVacancyDraftSourceAt(compiled,target);
  const construction=authoringDraft?!measurementDraft&&(pureDraft||numericDraft||moduleArgumentDraft||generatedDraftReferenceSourceAt(compiled,target)||ordinaryConstructionDraftSource(compiled,target)||
    (exactMarkedSlot?.structuredSlot&&
      (exactMarkedSlot.structuredSlot.field===undefined||exactMarkedSlot.structuredSlot.field==="point"))):
    completedModuleArgumentSourceAt(compiled,target)||occupiedConstructionPickSource(compiled,target)||
    (authoringSourceOnly&&completedModuleScalarArgumentPickSource(compiled,target));
  if(!authoringSourceOnly&&!authoringDraft&&occupiedConstructionPickSource(compiled,target)?.slotKind==="pure"&&
    (candidateCompiled!==compiled||!isLastGoodDslDocument(compiled)||
      !occupiedPureConstructionPublicationMatches(compiled,target,candidateEvaluation,immutableValuePublicationProof)))return {session:null,result:rejected("rejected")};
  const context=graphDraft?.moduleRuntimeContext??candidateCompiled.moduleRuntimeContext;
  const authoredScope=construction&&compiled.moduleRuntimeContext?structuredAuthoredPickScope(
    compiled.moduleRuntimeContext,target.sourceAnchor.statementIndex,target.sourceAnchor.statementId,!authoringDraft,!authoringDraft||!!pureDraft||!!numericDraft):null;
  if(authoredScope?.kind==="module"&&("runtimePaths" in authoredScope||authoredScope.calls.length>1)){
    const paths="runtimePaths" in authoredScope?authoredScope.runtimePaths:undefined;
    // Formal callers execute the edited declaration but are not selectable
    // Canvas Examples. Prove each from the same current native evaluation,
    // without publishing hidden rows as candidate options.
    const formalPaths=authoringSourceOnly&&paths&&compiled.moduleRuntimeContext
      ?staticModuleOccurrencesFor(compiled.moduleRuntimeContext,{documentId:compiled.moduleRuntimeContext.rootDocumentId,localIdentity:authoredScope.definitionId})
        .filter(row=>row.rootScope==="file").map(row=>row.runtimeInstancePath):[];
    const allPaths=paths?[...paths,...formalPaths]:undefined;
    const expectedCalls=new Set(allPaths?allPaths.map(path=>JSON.stringify(path)):authoredScope.calls);
    const callsByReference=new Map<string,Map<string,Set<string>>>();
    const callFor=(id:string,formal=false)=>{
      const origin=candidateCompiled.moduleMaterialization?.originByRuntimeElementId.get(id);
      if(paths){
        const path=occurrencePathFor(id,formal?formalPaths:paths);
        return path&&(formal||candidateEvaluation.effectiveVisibleElementIds?.has(id))&&candidateEvaluation.effectiveEnabledElementIds?.has(id)&&candidateEvaluation.evaluatedElementIds?.has(id)?JSON.stringify(path):null;
      }
      const call=origin?.instancePath[0];
      if(!context?.valid||!call||!expectedCalls.has(call)||!origin||
         (origin.runtimeInstancePath?origin.runtimeInstancePath[0]!==context.runtimePathComponent(context.rootDocumentId,call):
          context.qualifiesRuntimePaths)||
         !candidateEvaluation.effectiveVisibleElementIds?.has(id)||!candidateEvaluation.effectiveEnabledElementIds?.has(id)||
         !candidateEvaluation.evaluatedElementIds?.has(id))return null;
      return call;
    };
    const optionKey=(option:ReferencePickCandidate["options"][number],property?:string)=>
      JSON.stringify([referencePickReferenceKey(option.reference),property??null]);
    const formalCandidates=formalPaths.length?referencePickCandidates({compiled:candidateCompiled,evaluation:candidateEvaluation,target:candidateTarget,
      excludeCyclicSourceReferences:true,stagedAuthoredMembers:authoredRoles,includeHidden:true})
      .flatMap(candidate=>candidateForAuthoredPath(candidate,formalPaths)):[];
    for(const {candidate,formal} of [...candidates.map(candidate=>({candidate,formal:false})),...formalCandidates.map(candidate=>({candidate,formal:true}))]){
      const call=callFor(candidate.elementId,formal);
      if(!call)continue;
      for(const option of candidate.options){
        const keys=option.kind==="numericProperty"?option.properties.map(property=>optionKey(option,property)):[optionKey(option)];
        for(const key of keys){
          const byCall=callsByReference.get(key)??new Map<string,Set<string>>();
          const ids=byCall.get(call)??new Set<string>();
          ids.add(candidate.elementId);byCall.set(call,ids);callsByReference.set(key,byCall);
        }
      }
    }
    candidates=candidates.flatMap(candidate=>{
      const call=callFor(candidate.elementId);
      if(!call)return [];
      const matches=(key:string)=>{
        const calls=callsByReference.get(key);
        return !!calls&&calls.size===expectedCalls.size&&[...expectedCalls].every(id=>calls.get(id)?.size===1)&&calls.get(call)?.has(candidate.elementId);
      };
      const options=candidate.options.flatMap<ReferencePickCandidateOption>(option=>{
        if(option.kind!=="numericProperty")return matches(optionKey(option))?[option]:[];
        const properties=option.properties.filter(property=>matches(optionKey(option,property)));
        return properties.length?[{...option,properties}]:[];
      });
      return options.length?[{...candidate,options}]:[];
    });
  }
  if(measurementDraft&&authoringSourceOnly){
    const execution=compiled.unassignedReferenceDraft?.compiled;
    if(!authoringDraft||!execution||!isLastGoodDslDocument(execution))return {session:null,result:rejected("stale")};
    const prepared=prepareRustEvaluation(execution.document.elements,buildEvaluationOptions({compiledDocument:execution,evaluationLimitIndex:undefined,purpose:"canvas-authoring"}));
    candidates=measurementDraftAuthoringCandidates(compiled,candidateCompiled,target,prepared,candidateEvaluation,candidates);
    if(!candidates.length)return {session:null,result:rejected("rejected")};
  }
  if (measurementDraft&&!authoringSourceOnly) {
    const execution=compiled.unassignedReferenceDraft?.compiled;
    if(!authoringDraft||!execution||!isLastGoodDslDocument(execution))return {session:null,result:rejected("stale")};
    const prepared=prepareRustEvaluation(execution.document.elements,buildEvaluationOptions({compiledDocument:execution,evaluationLimitIndex:undefined}));
    const receipt=parameterTuple?parameterMeasurementDraftTupleReceiptFor(compiled,prepared,candidateEvaluation):
      measurementDraftTupleReceiptFor(compiled,prepared,candidateEvaluation);
    if(!receipt)return {session:null,result:rejected("rejected")};
    const catalogs=new Map(receipt.source.slots.map(slot=>[slot.ordinal,
      slot.target.range.from===target.range.from&&slot.target.range.to===target.range.to?candidates:referencePickCandidates({
        compiled:candidateCompiled,evaluation:candidateEvaluation,target:slot.target,excludeCyclicSourceReferences:true,stagedAuthoredMembers:authoredRoles
      })]));
    const proposals=measurementDraftReplacementProposals(candidateCompiled,receipt,target,prepared,candidateEvaluation,catalogs);
    candidates=candidates.flatMap(candidate=>{
      const options=candidate.options.filter(option=>proposals.get(referencePickReferenceKey(option.reference))?.candidateIds.has(candidate.elementId));
      return options.length?[{...candidate,options}]:[];
    });
    if(!candidates.length)return {session:null,result:rejected("rejected")};
  }
  const parameterMeasurement=parameterMeasurementCheckedSourceAtTarget(compiled,target);
  if(authoringSourceOnly&&(parameterMeasurement||wholeMeasurementCheckedSourceAtTarget(compiled,target))){
    if(candidateCompiled!==compiled||!isLastGoodDslDocument(compiled))return {session:null,result:rejected("stale")};
    const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined,purpose:"canvas-authoring"}));
    candidates=measurementCompletedAuthoringCandidates(compiled,target,prepared,candidateEvaluation,candidates);
    if(!candidates.length)return {session:null,result:rejected("rejected")};
  }
  if (!authoringSourceOnly&&(parameterMeasurement||wholeMeasurementCheckedSourceAtTarget(compiled, target))) {
    // Graph-backed exact measurements use the same actual stage/occurrence
    // tuple proof at presentation and at native prewrite. No seed-only bypass.
    if (candidateCompiled !== compiled || !isLastGoodDslDocument(compiled))
      return { session: null, result: rejected("stale") };
    const prepared = prepareRustEvaluation(compiled.document.elements, buildEvaluationOptions({
      compiledDocument: compiled, evaluationLimitIndex: undefined
    }));
    const parameter=parameterMeasurement&&measurementParameterExecutionReceiptFor(compiled,parameterMeasurement.source,prepared,candidateEvaluation);
    const scalar=!parameterMeasurement&&measurementExecutionReceiptFor(compiled,target.sourceAnchor.statementIndex,prepared,candidateEvaluation);
    if(!parameter&&!scalar)return {session:null,result:rejected("rejected")};
    const proposals=parameter?measurementParameterReplacementProposals(compiled,parameter,target,prepared,candidateEvaluation,candidates):
      scalar?measurementReplacementProposals(compiled,scalar,target,prepared,candidateEvaluation,candidates):new Map();
    candidates = candidates.flatMap(candidate => {
      const options = candidate.options.filter(option => proposals.get(referencePickReferenceKey(option.reference))?.candidateIds.has(candidate.elementId));
      return options.length ? [{ ...candidate, options }] : [];
    });
    if (!candidates.length) return { session: null, result: rejected("rejected") };
  }
  if (completedStagePointSlotForTarget(compiled,target)) {
    if(candidateCompiled!==compiled||!isLastGoodDslDocument(compiled))return {session:null,result:rejected("stale")};
    const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
    const receipt=authoringSourceOnly?completedStagePointSlotForTarget(compiled,target):completedStagePointReceiptFor(compiled,target,prepared,candidateEvaluation,stagePublicationProof);
    if(!receipt)return {session:null,result:rejected("rejected")};
    const proposals=completedStagePointProposals(compiled,receipt,candidates,candidateEvaluation,authoringSourceOnly);
    candidates=candidates.flatMap(candidate=>{
      const options=candidate.options.filter(option=>proposals.get(referencePickReferenceKey(option.reference))?.candidateIds.has(candidate.elementId));
      return options.length?[{...candidate,options}]:[];
    });
    if(!candidates.length || !authoringSourceOnly&&![...proposals.values()].some(proposal=>receipt.source.occurrences.every((row,i)=>proposal.selectedIds[i]===row.pointIds[receipt.slot.ordinal])))
      return {session:null,result:rejected("rejected")};
  }
  const authorizedCandidateReferences = referencePickCandidateReferences(candidates);
  if (candidateSnapshot && !candidateSnapshot.terminalGraphRoot && proveTerminalTangentLineHole(source, compiled, target)) {
    const first = authorizedCandidateReferences[0];
    if (!first || !localTerminalGeometryCompletionIsValid(source, compiled, target, referencePickAuthoredText(first))) {
      return { session: null, result: rejected("rejected") };
    }
  }
  const candidateReferenceKeys = new Set(authorizedCandidateReferences.map(referencePickReferenceKey));
  // Decline an empty pinned authority before seed validation: valid authored
  // prefixes can still be available in the projected current Source. The
  // eventual projected/current start retains normal empty and seed policies.
  if (requireCandidates && candidateReferenceKeys.size === 0) return { session: null, result: rejected("stale") };
  const numericCandidates = uniqueNumericCandidates(candidates);
  if (candidateTarget.role === "numericPropertyBase" && !candidateTarget.numericProperty) {
    return { session: null, result: rejected("rejected") };
  }
  const authoredSeeds = stageSlot?.phase === "stageHeader" ? [] : referencePickSeedReferences(request.targetProof, authoredRoles);
  const canonicalizeSeeds = (seeds: readonly CanonicalGeometrySourceReference[]) =>
    seeds.map((seed) => candidateReferenceForSeed(seed, authorizedCandidateReferences, candidateCompiled, candidateTarget));
  const canonicalAuthoredSeeds = authoredSeeds ? canonicalizeSeeds(authoredSeeds) : null;
  const orderedList=request.targetProof?orderedReferencePickList(request.targetProof,authoredRoles):null;
  const orderedOccurrenceEligible=!!(orderedList&&orderedList.entries.length>0&&
    authoredSeeds?.length===orderedList.entries.length&&!authoringDraft&&!candidateSnapshot&&
    evaluationIsCurrent&&candidateCompiled===compiled&&isLastGoodDslDocument(compiled));
  const transformationTarget = candidateTarget.syntax === "transformationTarget";
  // Validate authored prefixes even when the host supplies an explicit draft.
  // An invalid or unavailable prefix must never turn into an empty selection.
  const authoredUnavailableSingle=!!(authoringSourceOnly&&candidateTarget.multiplicity==="single"&&authoredSeeds?.length===1&&
    request.initialDraftReferences?.length===1&&
    referencePickAuthoredReferenceKey(authoredSeeds[0]!)===referencePickAuthoredReferenceKey(request.initialDraftReferences[0]!)&&
    canonicalAuthoredSeeds?.[0]===null&&referencePickSourceIdentityAtTarget(compiled,target,authoredSeeds[0]!));
  const canonicalExplicitSeeds = request.initialDraftReferences !== undefined
    ? canonicalizeSeeds(request.initialDraftReferences)
    : null;
  // A proven authored immutable value has no drawable seed. Never discard
  // an arbitrary explicit seed, an unproved old operand, or a stale frame.
  const authoredImmutableSeed=!!(!transformationTarget&&candidateTarget.multiplicity==="single"&&
    request.initialDraftReferences?.length===1&&authoredSeeds?.length===1&&request.initialDraftReferences.every(isCanonicalReferencePickReference)&&
    referencePickAuthoredReferenceKey(request.initialDraftReferences[0]!)===referencePickAuthoredReferenceKey(authoredSeeds[0]!)&&
    canonicalExplicitSeeds?.[0]===null);
  const oldValueWithoutDrawable=authoredUnavailableSingle||authoredImmutableSeed&&(
    authoringDraft&&!!pureDraft?draftImmutableGeometryValuePublicationMatches(compiled,target,candidateEvaluation,immutableValuePublicationProof):
    !authoringDraft&&!candidateSnapshot&&evaluationIsCurrent&&candidateCompiled===compiled&&isLastGoodDslDocument(compiled)&&
      !!occupiedImmutableGeometryValueReceipt(compiled,target,candidateEvaluation,immutableValuePublicationProof));
  // Whole-list Pick retains exact authored immutable members as named
  // draft entries, not hit-test candidates. The user can move or remove
  // them without silently dropping a non-drawable member on confirmation.
  const explicit=request.initialDraftReferences;
  const retainedImmutableReferences:CanonicalGeometrySourceReference[]=[];
  const exactListSeeds=!!(!authoringDraft&&!candidateSnapshot&&evaluationIsCurrent&&candidateCompiled===compiled&&
    isLastGoodDslDocument(compiled)&&candidateTarget.multiplicity==="multiple"&&explicit?.length&&
    explicit.length===authoredSeeds?.length&&(orderedOccurrenceEligible||new Set(explicit.map(referencePickReferenceKey)).size===explicit.length)&&
    explicit.every((ref,i)=>isCanonicalReferencePickReference(ref)&&referencePickAuthoredReferenceKey(ref)===referencePickAuthoredReferenceKey(authoredSeeds[i]!))&&
    canonicalExplicitSeeds?.some(seed=>seed===null));
  let listValueReceipts=false;
  if(exactListSeeds&&isLastGoodDslDocument(compiled)){
    listValueReceipts=canonicalExplicitSeeds!.every((seed,i)=>{
      if(seed)return candidateReferenceKeys.has(referencePickReferenceKey(seed));
      if(!(authoringSourceOnly&&referencePickSourceIdentityAtTarget(compiled,target,explicit![i]!))&&
         !occupiedImmutableGeometryValueReceipt(compiled,target,candidateEvaluation,immutableValuePublicationProof,i))return false;
      retainedImmutableReferences.push(explicit![i]!);return true;
    });
    if(!listValueReceipts)retainedImmutableReferences.length=0;
  }
  if (transformationTarget && !authoredUnavailableSingle && !(authoringSourceOnly&&listValueReceipts) && (
    !authoredSeeds ||
    !canonicalAuthoredSeeds ||
    canonicalAuthoredSeeds.some((reference) =>
      !reference || !candidateReferenceKeys.has(referencePickReferenceKey(reference))
    )
  )) return { session: null, result: rejected("rejected") };
  if (
    !oldValueWithoutDrawable && !listValueReceipts && request.initialDraftReferences !== undefined &&
    (
      !request.initialDraftReferences.every(isCanonicalReferencePickReference) ||
      (candidateTarget.multiplicity === "single" && request.initialDraftReferences.length !== 1) ||
      !canonicalExplicitSeeds ||
      canonicalExplicitSeeds.some((reference) =>
        !reference || !candidateReferenceKeys.has(referencePickReferenceKey(reference))
      )
    )
  ) {
    return { session: null, result: rejected("rejected") };
  }
  const seedReferences = oldValueWithoutDrawable ? [] : listValueReceipts?canonicalExplicitSeeds!.map((seed,i)=>seed??retainedReferenceForSeed(explicit![i]!,retainedImmutableReferences,candidateCompiled,candidateTarget)??explicit![i]!) : request.initialDraftReferences !== undefined
    ? canonicalExplicitSeeds as CanonicalGeometrySourceReference[]
    : transformationTarget || candidateTarget.multiplicity === "multiple"
      ? canonicalAuthoredSeeds?.filter((reference): reference is CanonicalGeometrySourceReference => reference !== null) ?? []
      : [];
  const orderedOccurrences=!!(orderedOccurrenceEligible&&canonicalAuthoredSeeds&&
    new Set(seedReferences.map(referencePickReferenceKey)).size!==seedReferences.length&&
    seedReferences.length===orderedList!.entries.length&&canonicalAuthoredSeeds.every((canonical,index)=>
      canonical?referencePickReferenceKey(canonical)===referencePickReferenceKey(seedReferences[index]!):
      listValueReceipts&&referencePickReferenceKey(retainedReferenceForSeed(authoredSeeds![index]!,retainedImmutableReferences,candidateCompiled,candidateTarget)??authoredSeeds![index]!)===referencePickReferenceKey(seedReferences[index]!)));
  // Duplicates must have exact original ordinal authority, never collapse a
  // pinned/partial/malformed list into a unique semantic set.
  if(candidateTarget.multiplicity==="multiple"&&!orderedOccurrences&&(
    new Set(seedReferences.map(referencePickReferenceKey)).size!==seedReferences.length||
    authoredSeeds&&new Set(authoredSeeds.map(referencePickReferenceKey)).size!==authoredSeeds.length))
    return {session:null,result:rejected("rejected")};
  const initialNumericDraft = request.initialNumericPropertyDraft;
  const matchingNumericCandidate = initialNumericDraft
    ? numericCandidates.find((candidate) =>
        referencePickReferenceKey(candidate.reference) === referencePickReferenceKey(initialNumericDraft.reference) &&
        candidate.properties.includes(initialNumericDraft.property)
      )
    : undefined;
  const matchingNumericCandidateElement = initialNumericDraft
    ? candidates.find((candidate) => candidate.options.some((option) =>
        option.kind === "numericProperty" &&
        referencePickReferenceKey(option.reference) === referencePickReferenceKey(initialNumericDraft.reference)
      ))
    : undefined;
  const authoredNumeric=referencePickNumericPropertyDraftFor(request.targetProof,authoredRoles);
  const unavailableNumeric=!!(authoringSourceOnly&&initialNumericDraft&&authoredNumeric&&
    candidateTarget.role==="numericPropertyBase"&&
    referencePickAuthoredReferenceKey(initialNumericDraft.reference)===referencePickAuthoredReferenceKey(authoredNumeric.reference)&&
    initialNumericDraft.property===authoredNumeric.property&&referencePickSourceIdentityAtTarget(compiled,target,initialNumericDraft.reference)&&
    !matchingNumericCandidate);
  if (initialNumericDraft&&!unavailableNumeric) {
    if (
      candidateTarget.role !== "numericPropertyBase" ||
      !candidateTarget.numericProperty ||
      !matchingNumericCandidate ||
      !matchingNumericCandidateElement ||
      !isCanonicalReferencePickReference(initialNumericDraft.reference)
    ) return { session: null, result: rejected("rejected") };
  }
  const draft = startReferencePickSession({
    expectedGeometryInterface: candidateTarget.expectedGeometryInterface,
    role: candidateTarget.role,
    multiplicity: candidateTarget.multiplicity,
    selectionCount: candidateTarget.selectionCount,
    seedReferences,
    ...(orderedOccurrences?{preserveSeedOccurrences:true,seedSpellings:orderedList!.entries.map(entry=>orderedList!.text.slice(entry.from,entry.to))}:{}),
    ...(candidateTarget.numericProperty ? { numericProperty: candidateTarget.numericProperty } : {})
  });
  const seededDraft = initialNumericDraft && matchingNumericCandidate
    ? seedReferencePickNumericPropertyDraft(
        draft,
        {
          candidateElementId: matchingNumericCandidateElement?.elementId ?? "",
          reference: matchingNumericCandidate.reference,
          property: initialNumericDraft.property
        },
        matchingNumericCandidate?.properties ?? []
      )
    : draft;
  const snapshot = { sourceRevision: candidateCompiled.spans.sourceMap.sourceRevision, matchesCurrentSource: candidateCompiled.spans.sourceMap.source === source.normalizedSource, origin: temporaryTarget ? "temporary-extract" as const : candidateSnapshot ? "pinned" as const : "current" as const };
  const browsable = stageSlot || moduleStage || parameterTuple || parameterMeasurementDraftSourceAtTarget(compiled,target) || exactMarkedSlot?.ordinaryExampleCandidatesOnly || exactMarkedSlot?.coordinateDistanceFixedPointId ||
    temporaryTarget || candidateSnapshot?.terminalGraphRoot ? candidates :
    referencePickCandidates({ compiled: candidateCompiled, evaluation: candidateEvaluation, target: null, stagedAuthoredMembers: authoredRoles });
  const presentedCandidates = mergeBrowseCandidates(candidates, browsable, snapshot.matchesCurrentSource);
  const session: VscodeReferencePickCanvasSession = {
    request,
    target,
    mode: "target-bound",
    stagedAuthoredMembers: authoredRoles,
    snapshot,
    candidates,
    browseCandidates: presentedCandidates,
    ...(retainedImmutableReferences.length?{retainedImmutableReferences}:{}),
    ...(orderedOccurrences?{orderedOccurrences:orderedConstructionReferenceSelectionCount(candidateCompiled,candidateTarget)}:{}),
    draft: seededDraft
  };
  const result: VscodeReferencePickStartedResult = {
    ...resultBase(session),
    status: "started",
    sessionMode: "target-bound",
    candidateReferences: referencePickCandidateReferences(candidates),
    ...(session.orderedOccurrences?{orderedOccurrences:session.orderedOccurrences}:{}),
    ...(retainedImmutableReferences.length?{retainedImmutableReferences}:{}),
    browseReferences: referencePickCandidateReferences(presentedCandidates),
    browseNumericCandidates: uniqueNumericCandidates(presentedCandidates),
    snapshot,
    ...(candidateTarget.role === "numericPropertyBase" ? { numericCandidates } : {})
  };
  const namespace = candidateCompiled.sourceLexicalNamespace;
  const pointRanking = namespace && candidateTarget.expectedGeometryInterface === "point" &&
    candidateTarget.role !== "numericPropertyBase" && candidateTarget.syntax !== "transformationTarget"
    ? { namespace, statementIndex: candidateTarget.sourceAnchor.statementIndex } : undefined;
  return { session, result, ...(pointRanking ? { pointRanking } : {}) };
};

const optionBelongsToSession = (
  session: VscodeReferencePickCanvasSessionLike,
  selection: ReferencePickHover
): boolean => session.candidates.some((candidate) =>
  candidate.elementId === selection.candidateElementId &&
  candidate.options.some((option) =>
    referencePickReferenceKey(option.reference) === referencePickReferenceKey(selection.reference) &&
    (option.kind !== "numericProperty"
      ? selection.numericSubgeometry === undefined
      : selection.numericSubgeometry !== undefined &&
        referencePickNumericSubgeometryKey(option.subgeometry) === referencePickNumericSubgeometryKey(selection.numericSubgeometry))
  )
);

export const referencePickHoverForCanvasOption = (
  candidate: ReferencePickCandidate,
  option: ReferencePickCandidateOption
): ReferencePickHover => ({
  candidateElementId: candidate.elementId,
  reference: option.reference,
  ...(option.kind === "numericProperty" ? { numericSubgeometry: option.subgeometry } : {})
});

export const setVscodeReferencePickCanvasHover = <TSession extends VscodeReferencePickCanvasSessionLike>(
  session: TSession,
  hover: ReferencePickHover | null
): TSession => {
  if (hover && !optionBelongsToSession(session, hover)) return session;
  return { ...session, draft: setReferencePickHover(session.draft, hover) } as TSession;
};

export const selectVscodeReferencePickCanvasDraft = <TSession extends VscodeReferencePickCanvasSessionLike>(
  session: TSession,
  selection: ReferencePickHover | null
): TSession => {
  if (selection && !optionBelongsToSession(session, selection)) return session;
  if (session.target?.role === "numericPropertyBase" || selection?.numericSubgeometry) {
    if (!selection) return { ...session, draft: selectReferencePickDraft(session.draft, null) } as TSession;
    const option = session.candidates
      .find((candidate) => candidate.elementId === selection.candidateElementId)
      ?.options.find((candidateOption) =>
        candidateOption.kind === "numericProperty" &&
        referencePickReferenceKey(candidateOption.reference) === referencePickReferenceKey(selection.reference) &&
        selection.numericSubgeometry !== undefined &&
        referencePickNumericSubgeometryKey(candidateOption.subgeometry) === referencePickNumericSubgeometryKey(selection.numericSubgeometry)
      );
    return option?.kind === "numericProperty"
      ? { ...session, draft: selectReferencePickNumericGeometry(session.draft.numericProperty ? session.draft : { ...session.draft, role: "numericPropertyBase", numericProperty: { target: { kind: "propertySelectionRequired" }, stage: "geometrySelection", selectedGeometry: null, properties: [], draft: null } }, selection, option.properties) } as TSession
      : session;
  }
  return { ...session, draft: selectReferencePickDraft({ ...session.draft, role: session.target?.role ?? "geometry", numericProperty: null }, selection) } as TSession;
};

export const moveVscodeReferencePickCanvasDraft = <TSession extends VscodeReferencePickCanvasSessionLike>(
  session: TSession,
  referenceKey: string,
  toIndex: number
): TSession => ({
  ...session,
  draft: moveReferencePickDraft(session.draft, referenceKey, toIndex)
} as TSession);

export const removeVscodeReferencePickCanvasDraft = <TSession extends VscodeReferencePickCanvasSessionLike>(
  session: TSession,
  referenceKey: string
): TSession => ({
  ...session,
  draft: removeReferencePickDraft(session.draft, referenceKey)
} as TSession);

export const selectVscodeReferencePickCanvasNumericProperty = <TSession extends VscodeReferencePickCanvasSessionLike>(
  session: TSession,
  property: VscodeReferencePickNumericPropertyDraft["property"]
): TSession => ({
  ...session,
  draft: selectReferencePickNumericProperty(session.draft, property)
} as TSession);

export const confirmVscodeReferencePickCanvasSession = (
  session: VscodeReferencePickCanvasSession
): { session: VscodeReferencePickCanvasSession; result: VscodeReferencePickConfirmedResult | null } => {
  if (!session.target || !session.request.targetProof || !referencePickDraftIsConfirmed(session)) return { session, result: null };
  const draft = confirmReferencePickSession(session.draft);
  const updated = { ...session, draft };
  const references = confirmedReferencePickResult(draft);
  const numericProperty = confirmedReferencePickNumericResult(draft);
  return {
    session: updated,
    result: references
      ? { ...resultBase(updated), status: "confirmed", resultKind: "geometry", references,
          ...(session.orderedOccurrences?{occurrences:referencePickOccurrenceSelections(draft.occurrenceDraft)}:{}) }
      : numericProperty
        ? {
            ...resultBase(updated),
            status: "confirmed",
            resultKind: "numericProperty",
            reference: numericProperty.reference,
            property: numericProperty.property
          }
        : null
  };
};

export const cancelVscodeReferencePickCanvasSession = (
  session: VscodeReferencePickCanvasSession
): { session: VscodeReferencePickCanvasSession; result: VscodeReferencePickResult } => {
  const updated = { ...session, draft: cancelReferencePickSession(session.draft) };
  return {
    session: updated,
    result: { ...resultBase(updated), status: "canceled" }
  };
};

export const referencePickCanvasResultMatchesSession = (
  session: VscodeReferencePickCanvasSession,
  result: VscodeReferencePickResult
): boolean => {
  if (
    result.requestId !== session.request.requestId ||
    result.documentUri !== session.request.documentUri ||
    result.documentVersion !== session.request.documentVersion ||
    !sameReferencePickTargetProof(result.targetProof, session.request.targetProof)
  ) return false;
  if (result.status === "started") {
    if (!result.candidateReferences.every(isCanonicalReferencePickReference)) return false;
    return session.target?.role !== "numericPropertyBase"
      ? result.numericCandidates === undefined
      : result.numericCandidates !== undefined &&
        result.numericCandidates.every(isValidNumericReferencePickCandidate) &&
        result.numericCandidates.every((candidate) => session.candidates.some((entry) =>
          entry.options.some((option) => option.kind === "numericProperty" &&
            referencePickReferenceKey(option.reference) === referencePickReferenceKey(candidate.reference)
          ) && candidate.properties.every((property) => entry.options.some((option) =>
            option.kind === "numericProperty" &&
            referencePickReferenceKey(option.reference) === referencePickReferenceKey(candidate.reference) &&
            option.properties.includes(property)
          ))
        ));
  }
  if (result.status === "copy" || result.status === "explicit-edit") {
    return isCanonicalReferencePickReference(result.reference) && session.candidates.some(c => c.options.some(o =>
      referencePickReferenceKey(o.reference) === referencePickReferenceKey(result.reference) &&
      (result.property === undefined ? o.kind !== "numericProperty" : o.kind === "numericProperty" && o.properties.includes(result.property))));
  }
  if (result.status !== "confirmed") return true;
  if (!session.target) return false;
  if (result.resultKind === "numericProperty") {
    if (session.target?.role !== "numericPropertyBase") return false;
    const option = session.candidates
      .flatMap((candidate) => candidate.options)
      .find((candidate) => candidate.kind === "numericProperty" &&
        referencePickReferenceKey(candidate.reference) === referencePickReferenceKey(result.reference));
    return Boolean(
      option?.kind === "numericProperty" &&
      option.properties.includes(result.property) &&
      isCanonicalReferencePickReference(result.reference) &&
      result.reference.pointKey === undefined
    );
  }
  return session.target?.role !== "numericPropertyBase";
}
