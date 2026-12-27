import type { TemporaryExtractGraphEvidence } from "./referencePickExtractProjectionProof";
import { indexLocalPickIdentities } from "./referencePickLocalIdentity";
import type { StructuredRuntimePublicationProof } from "./referencePickStructuredReceipt";
import { rootStageSlotForPick, referencePickDraftExecutionFor } from "./referencePickDraftExecution";
import { evaluationResultToPayload, type EvaluationPayload } from "../geometry/evaluationPayload";
import { serializeSourceEditingDocument, type SerializedSourceEditingDocument, type VscodeMultiDocumentCanvasRuntimeSnapshot } from "./multiDocumentRuntimeTransport";
import type { TerminalGeometryHoleParserEvidence } from "./referencePickTerminalGeometryHole";
import type { EvaluationResult } from "../types/geometry";
import { startVscodeReferencePickCanvasSession } from "./referencePickCanvasSession";
import type { CompiledDslDocument, SourceSnapshot } from "@nuinuicad/nui-language";
import type { VscodeReferencePickCanvasSession } from "./referencePickCanvasSession";
import { referencePickTargetMatchesProof, sameReferencePickTargetProof, type VscodeReferencePickStartRequest, type VscodeReferencePickStartedResult } from "./referencePickProtocol";

type ReferencePickFrame = {
  candidate: SerializedSourceEditingDocument;
  runtime: VscodeMultiDocumentCanvasRuntimeSnapshot;
  evaluation: EvaluationPayload;
};

/** A host-produced Pick projection, never a serialized compiler or resolver.
 * All candidate semantics are resolved against the same graph root as Canvas. */
export type VscodeReferencePickGraphSnapshot = {
  documentUri: string;
  rootDocumentId: string;
  documentVersion: number;
  graphRevision: number;
  source: SourceSnapshot;
  session: Omit<VscodeReferencePickCanvasSession, "request">;
  result: VscodeReferencePickStartedResult;
  /** Host-proved candidate frame may contain unrelated evaluation errors. */
  authoringSourceOnly?: true;
  /** Recovery frame scoped to this exact Pick request, never an ordinary Canvas frame. */
  terminalFrame?: ReferencePickFrame & { recoveryKind?: "temporary-extract" };
  /** Exact Host candidate frame for a current local Canvas with independent compiler IDs. */
  localCompletedFrame?: Omit<ReferencePickFrame,"runtime">&{candidateIdentities:readonly (readonly [string,string])[]};
  /** Exact pre-effect geometry while picking an unfinished root stage header. */
  stageHeaderFrame?: ReferencePickFrame & { savedStage?: { ownerStatementId: string; scopeId: string; exampleInstanceId?: string } };
};

export type VscodeReferencePickGraphContext = {
  rootDocumentId: string;
  graphRevision: number;
  sourceRevision: number;
  ready: boolean;
  failed?: boolean;
  /** Current source has a verified local frame association, not a materialized runtime. */
  localFrame?: true;
};

/** Consume the existing graph compile and shared candidate/session owner. */
export const projectReferencePickGraphSnapshot = ({ request, semantic, evaluation, terminal, phaseRuntime, stagePublicationProof, immutableValuePublicationProof, localCompletedFrame, authoringSourceOnly }: {
  request: VscodeReferencePickStartRequest;
  semantic: { sourceDocumentUri: string; rootDocumentId: string; documentVersion: number; graphRevision: number; sourceRevision: number; sourceText: string; compiled: CompiledDslDocument };
  evaluation: EvaluationResult;
  phaseRuntime?: VscodeMultiDocumentCanvasRuntimeSnapshot;
  stagePublicationProof?: StructuredRuntimePublicationProof;
  immutableValuePublicationProof?: StructuredRuntimePublicationProof|null;
  localCompletedFrame?: true;
  authoringSourceOnly?: true;
  terminal?: {
    candidate: CompiledDslDocument;
    runtime: VscodeMultiDocumentCanvasRuntimeSnapshot;
    evidence?: TerminalGeometryHoleParserEvidence;
    kind?: "terminal-prefix" | "temporary-extract";
    temporaryExtractGraphEvidence?: TemporaryExtractGraphEvidence;
  };
}): VscodeReferencePickGraphSnapshot | null => {
  if (request.mode === "browse" || !request.targetProof) return null;
  if (terminal && (terminal.kind === "temporary-extract" ? !terminal.temporaryExtractGraphEvidence : !terminal.evidence)) return null;
  const draft = !terminal &&
    semantic.compiled.graphUnassignedReferenceTargets ? referencePickDraftExecutionFor(semantic.compiled, request.targetProof) : undefined;
  const stageHeader = Boolean(draft && request.targetProof &&
    rootStageSlotForPick(semantic.compiled, request.targetProof)?.phase === "stageHeader");
  if (stageHeader && (!phaseRuntime?.unassignedReferenceDraft || (!phaseRuntime.rootOnly && !semantic.compiled.unassignedReferenceDraft?.rootStagePhase?.savedStage) || !phaseRuntime.evaluationOnly ||
      phaseRuntime.rootDocumentId !== semantic.rootDocumentId || phaseRuntime.graphRevision !== semantic.graphRevision ||
      phaseRuntime.rootSourceRevision !== semantic.sourceRevision)) return null;
  if (!authoringSourceOnly && draft && evaluation.errors.length) return null;
  if (request.documentUri !== semantic.sourceDocumentUri || request.documentVersion !== semantic.documentVersion ||
    semantic.compiled.spans.sourceMap.source !== semantic.sourceText ||
    semantic.compiled.spans.sourceMap.sourceRevision !== semantic.sourceRevision ||
    (!terminal && !draft && (semantic.compiled.statementMap?.sourceRevision !== semantic.sourceRevision ||
      !semantic.compiled.document || semantic.compiled.diagnostics.some(d => d.severity === "error") ||
      (semantic.compiled.bindingIssueDiagnostics ?? []).some(d => d.severity === "error")))) return null;
  if (terminal && (!authoringSourceOnly && evaluation.errors.length ||
      terminal.runtime.rootDocumentId !== semantic.rootDocumentId ||
      terminal.runtime.graphRevision !== semantic.graphRevision ||
      terminal.runtime.rootSourceRevision !== semantic.sourceRevision + 1)) return null;
  const source = { normalizedSource: semantic.sourceText, sourceRevision: semantic.sourceRevision };
  const started = startVscodeReferencePickCanvasSession({ request, source, compiled: semantic.compiled, evaluation,
    authoritativeDocumentUri: semantic.sourceDocumentUri, authoritativeDocumentVersion: semantic.documentVersion,
    evaluationIsCurrent: !terminal && !draft, stagePublicationProof, immutableValuePublicationProof,authoringSourceOnly,
    ...(draft ? { requireCandidates: true, candidateSnapshot: { source, compiled: draft, evaluation } } : {}),
    ...(terminal ? { requireCandidates: true, candidateSnapshot: {
      source: { normalizedSource: terminal.candidate.spans.sourceMap.source, sourceRevision: terminal.runtime.rootSourceRevision },
      compiled: terminal.candidate, evaluation,
      ...(terminal.kind === "temporary-extract" ? { temporaryExtract: true as const, temporaryExtractGraphEvidence: terminal.temporaryExtractGraphEvidence } : { terminalGraphRoot: terminal.evidence })
    } } : {})
  });
  if (!started.session || started.result.status !== "started") return null;
  const { request: _request, ...session } = started.session;
  void _request;
  const snapshot = { ...started.result.snapshot!, graphRevision: semantic.graphRevision,
    ...(terminal ? { sourceRevision: semantic.sourceRevision } : {}) };
  const localCandidate=localCompletedFrame&&!terminal&&!draft&&(authoringSourceOnly||!evaluation.errors.length)&&serializeSourceEditingDocument(semantic.compiled);
  const localIdentities=localCandidate&&indexLocalPickIdentities(semantic.compiled,evaluation);
  const localCandidateIdentities=localIdentities&&[...new Set(session.candidates.map(item=>item.elementId))].map(id=>{
    const key=localIdentities.keyFor(id);
    return key&&localIdentities.uniqueIdFor(key)===id?[id,key] as const:null;
  });
  if(localCompletedFrame&&(!localCandidate||!localCandidateIdentities||localCandidateIdentities.some(item=>!item)))return null;
  const candidate = terminal && serializeSourceEditingDocument(terminal.candidate);
  const headerCandidate = stageHeader && draft && serializeSourceEditingDocument(draft);
  if ((terminal && !candidate) || (stageHeader && !headerCandidate)) return null;
  return { documentUri: semantic.sourceDocumentUri, rootDocumentId: semantic.rootDocumentId,
    documentVersion: semantic.documentVersion, graphRevision: semantic.graphRevision,
    source, session: { ...session, snapshot }, result: { ...started.result, snapshot },
    ...(authoringSourceOnly?{authoringSourceOnly}:{}),
    ...(localCandidate&&localCandidateIdentities?{localCompletedFrame:{candidate:localCandidate,
      evaluation:evaluationResultToPayload(evaluation),candidateIdentities:localCandidateIdentities.filter(item=>item!==null)}}:{}),
    ...(terminal && candidate ? { terminalFrame: { candidate, runtime: terminal.runtime, evaluation: evaluationResultToPayload(evaluation),
      ...(terminal.kind === "temporary-extract" ? { recoveryKind: "temporary-extract" as const } : {}) } } : {}),
    ...(phaseRuntime && headerCandidate ? {
      stageHeaderFrame: { candidate: headerCandidate, runtime: phaseRuntime, evaluation: evaluationResultToPayload(evaluation),
      ...(semantic.compiled.unassignedReferenceDraft?.rootStagePhase?.savedStage ? {
        savedStage: {
          ownerStatementId: semantic.compiled.unassignedReferenceDraft.rootStagePhase.ownerStatementId,
          scopeId: semantic.compiled.unassignedReferenceDraft.rootStagePhase.savedStage.scopeId,
          exampleInstanceId: semantic.compiled.unassignedReferenceDraft.rootStagePhase.savedStage.exampleInstanceId
        }
      } : {}) }
    } : {})
  };
};

/** The Webview consumes only a request-bound projection of its presented graph. */
export const referencePickGraphFreshness = (
  request: VscodeReferencePickStartRequest,
  normalizedSource: string,
  graph: VscodeReferencePickGraphContext | undefined
): "ready" | "defer" | "stale" => {
  if (request.mode === "browse" || !request.targetProof) return "stale";
  const snapshot = request.graphSnapshot;
  if (!snapshot) return "ready";
  if (snapshot.documentUri !== request.documentUri || snapshot.documentVersion !== request.documentVersion ||
    snapshot.source.normalizedSource !== normalizedSource || snapshot.result.requestId !== request.requestId ||
    snapshot.result.documentUri !== request.documentUri || snapshot.result.documentVersion !== request.documentVersion ||
    !sameReferencePickTargetProof(snapshot.result.targetProof, request.targetProof) ||
    snapshot.result.snapshot?.graphRevision !== snapshot.graphRevision ||
    snapshot.result.snapshot.sourceRevision !== snapshot.source.sourceRevision ||
    snapshot.result.sessionMode !== snapshot.session.mode ||
    snapshot.session.mode === "browse" || snapshot.session.browseCandidates !== undefined ||
    snapshot.result.browseReferences !== undefined || snapshot.result.browseNumericCandidates !== undefined ||
    snapshot.result.snapshot.origin === "independent-prefix" || !snapshot.session.target ||
    !referencePickTargetMatchesProof(normalizedSource, snapshot.session.target, request.targetProof)) return "stale";
  // The marker's request proof identifies an unfinished transformation
  // header independently of the transport frame. A genuine pending header
  // cannot fall back to the ordinary graph when its private frame is absent.
  const pendingHeader = request.targetProof.syntax === "transformationTarget" &&
    request.targetProof.oldText === "<?>" && request.targetProof.multiplicity === "single";
  if (pendingHeader && !snapshot.stageHeaderFrame) return "stale";
  if (!graph) return "defer";
  if (graph.rootDocumentId !== snapshot.rootDocumentId || graph.graphRevision > snapshot.graphRevision) return "stale";
  if (graph.graphRevision < snapshot.graphRevision) return "defer";
  if (graph.sourceRevision !== snapshot.source.sourceRevision) return "stale";
  if(snapshot.localCompletedFrame){
    const {candidate,evaluation}=snapshot.localCompletedFrame;
    if(!graph.localFrame||snapshot.terminalFrame||snapshot.stageHeaderFrame||
        snapshot.result.snapshot.origin!=="current"||!snapshot.result.snapshot.matchesCurrentSource||
        candidate.sourceRevision!==graph.sourceRevision||candidate.sourceText!==normalizedSource||!snapshot.authoringSourceOnly&&evaluation.errors.length)return "stale";
  }else if(graph.localFrame)return "stale";
  if (snapshot.terminalFrame) {
    if (snapshot.stageHeaderFrame) return "stale";
    const { candidate, runtime, recoveryKind } = snapshot.terminalFrame;
    if (runtime.rootDocumentId !== graph.rootDocumentId || runtime.graphRevision !== graph.graphRevision ||
      runtime.rootSourceRevision !== graph.sourceRevision + 1 || candidate.sourceRevision !== runtime.rootSourceRevision) return "stale";
    if (recoveryKind === "temporary-extract") {
      const { range, oldText } = request.targetProof;
      return oldText === "" && range.from === range.to &&
        snapshot.result.snapshot.origin === "temporary-extract" &&
        candidate.sourceText === normalizedSource.slice(0, range.from) + "end" + normalizedSource.slice(range.to)
        ? "ready" : "stale";
    }
    return recoveryKind === undefined && snapshot.result.snapshot.origin === "pinned" &&
      candidate.sourceText === normalizedSource.slice(0, request.targetProof.sourceAnchor.statementRange.from)
      ? "ready" : "stale";
  }
  if (snapshot.stageHeaderFrame) {
    const { candidate, runtime, savedStage } = snapshot.stageHeaderFrame;
    const origins = new Map(runtime.modulePresentation.origins.map(origin => [origin.runtimeElementId, origin]));
    const sameSavedStage = savedStage &&
      savedStage.ownerStatementId === snapshot.session.target?.sourceAnchor.statementId &&
      savedStage.scopeId === snapshot.session.target?.sourceAnchor.scopeId &&
      snapshot.session.candidates.length > 0 &&
      snapshot.session.candidates.every(candidate => {
        const origin = origins.get(candidate.elementId);
        return savedStage.exampleInstanceId
          ? origin?.kind === "moduleBody" && origin.sourceDocumentId === graph.rootDocumentId &&
            origin.instancePath.length === 1 && origin.instancePath[0] === savedStage.exampleInstanceId &&
            origin.runtimeInstancePath?.length === 1 && origin.runtimeInstancePath[0] === savedStage.exampleInstanceId
          : !origin;
      });
    if (request.targetProof.oldText !== "<?>" ||
        request.targetProof?.syntax !== "transformationTarget" || !(
          (request.targetProof.role === "endpoint" && request.targetProof.expectedGeometryInterface === "point") ||
          (request.targetProof.role === "geometry" && request.targetProof.expectedGeometryInterface === "path")) ||
        snapshot.result.snapshot.origin !== "pinned" || !snapshot.result.snapshot.matchesCurrentSource ||
        !runtime.unassignedReferenceDraft || (!runtime.rootOnly && !sameSavedStage) || !runtime.evaluationOnly ||
        runtime.rootDocumentId !== graph.rootDocumentId || runtime.graphRevision !== graph.graphRevision ||
        runtime.rootSourceRevision !== graph.sourceRevision || candidate.sourceRevision !== graph.sourceRevision ||
        candidate.sourceText !== normalizedSource || !snapshot.authoringSourceOnly&&snapshot.stageHeaderFrame.evaluation.errors.length) return "stale";
  }
  if (graph.failed) return "stale";
  return graph.ready ? "ready" : "defer";
};
