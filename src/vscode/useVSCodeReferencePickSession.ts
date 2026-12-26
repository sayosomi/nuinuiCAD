import { indexLocalPickIdentities } from "./referencePickLocalIdentity";
import { hasUnassignedReferenceDiagnostics, terminalGeometryHoleForPickRequest } from "./referencePickCandidateProjection";
import { evaluationPayloadToResult } from "../geometry/evaluationPayload";
import { canvasRuntimePresentationFor, deserializeSourceEditingDocument, type VscodeMultiDocumentCanvasRuntimePresentation } from "./multiDocumentRuntimeTransport";
import { rankReferencePickPointHits, type ReferencePickPointRankingContext } from "./referencePickPointRanking";
import type { ReferencePickPointHit } from "../model/referencePickHitTest";
import { referencePickGraphFreshness, type VscodeReferencePickGraphContext } from "./referencePickGraphSnapshot";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CompiledDslDocument } from "@nuinuicad/nui-language";
import type { SourceSnapshot } from "@nuinuicad/nui-language";
import { filterReferencePickDraftRows, referencePickDraftKey, referencePickDraftProjectionIsCurrent, referencePickDraftRows, startReferencePickSession } from "../model/referencePickSession";
import type { ReferencePickHover, ReferencePickSession } from "../model/referencePickSession";
import { referencePickNumericSubgeometryKey, type ReferencePickCandidate } from "../model/referencePickCandidates";
import type { NumericComputedGeometryProperty } from "../geometry/numericExpressions";
import type { EvaluationResult } from "../types/geometry";
import { canvasLayerVisibleElementIds, projectCanvasLayerPresentation, type CanvasLayerPresentation } from "../model/canvasLayerPresentation";
import {
  cancelVscodeReferencePickCanvasSession,
  referencePickSelectedText,
  referencePickDraftIsConfirmed,
  confirmVscodeReferencePickCanvasSession,
  moveVscodeReferencePickCanvasDraft,
  removeVscodeReferencePickCanvasDraft,
  selectVscodeReferencePickCanvasDraft,
  selectVscodeReferencePickCanvasNumericProperty,
  setVscodeReferencePickCanvasHover,
  startVscodeReferencePickCanvasSession,
  type VscodeReferencePickCanvasSnapshot,
  type VscodeReferencePickCanvasSession
} from "./referencePickCanvasSession";
import type { VscodeReferencePickResult } from "./referencePickProtocol";
import type {
  ExtensionToVscodeMessage,
  VscodeWebviewApi
} from "./protocol";

export type VscodeReferencePickCurrentContext = {
  source: SourceSnapshot;
  compiled: CompiledDslDocument;
  evaluation: EvaluationResult;
  evaluationIsCurrent: boolean;
  graph?: VscodeReferencePickGraphContext;
  terminalGraph?: VscodeReferencePickGraphContext;
  /** Candidate authority used only when Canvas is rendering a coherent pinned snapshot. */
  canvasSnapshot?: VscodeReferencePickCanvasSnapshot;
};

const graphForPickRequest = (request: ReferencePickStartRequest, current: VscodeReferencePickCurrentContext) =>
  request.graphSnapshot?.terminalFrame ? current.terminalGraph : current.graph;

type PickRenderSnapshot = VscodeReferencePickCanvasSnapshot & {
  terminalRuntime?: VscodeMultiDocumentCanvasRuntimePresentation;
  /** Host candidate ID to exact current local drawable ID for live visibility. */
  localCandidateElementIds?:ReadonlyMap<string,string>;
};

export type VscodeReferencePickAuthority = {
  documentVersion: number;
  hostDocumentUri?: string;
  normalizedSource: string;
};

export type VscodeReferencePickAuthorityFor = (
  expectedDocumentVersion: number
) => VscodeReferencePickAuthority | null;

type ReferencePickStartRequest = Extract<
  ExtensionToVscodeMessage,
  { type: "referencePickStartRequest" }
>;

const candidatesVisibleInCanvasLayers = (
  candidates: readonly ReferencePickCandidate[],
  presentation: CanvasLayerPresentation | undefined
): readonly ReferencePickCandidate[] => {
  if (!presentation) return candidates;
  const visibleIds = canvasLayerVisibleElementIds(new Set(candidates.map(candidate => candidate.elementId)), presentation);
  return candidates.filter(candidate => visibleIds.has(candidate.elementId));
};

const visibleDraftForCandidates = (
  draft: ReferencePickSession,
  candidates: readonly ReferencePickCandidate[],
  retained: VscodeReferencePickCanvasSession["retainedImmutableReferences"],
  preserveAuthoredOccurrences:boolean
): ReferencePickSession => {
  const referenceIsVisible = (reference: ReferencePickSession["draftReferences"][number], numeric = false) =>
    candidates.some(candidate => candidate.options.some(option =>
      referencePickDraftKey(option.reference) === referencePickDraftKey(reference) &&
      (numeric ? option.kind === "numericProperty" : option.kind !== "numericProperty")
    ));
  const hoverIsVisible = (hover: NonNullable<ReferencePickSession["hover"]>) =>
    candidates.some(candidate => candidate.elementId === hover.candidateElementId && candidate.options.some(option =>
      referencePickDraftKey(option.reference) === referencePickDraftKey(hover.reference) &&
      (option.kind === "numericProperty"
        ? hover.numericSubgeometry === undefined ||
          referencePickNumericSubgeometryKey(option.subgeometry) === referencePickNumericSubgeometryKey(hover.numericSubgeometry)
        : hover.numericSubgeometry === undefined)
    ));

  const retainedKeys = new Set(draft.multiplicity === "multiple" ? retained?.map(referencePickDraftKey) : []);
  const filteredDraft = filterReferencePickDraftRows(draft,(reference,row) =>
    (preserveAuthoredOccurrences&&row.sourceOrdinal!==null)||retainedKeys.has(referencePickDraftKey(reference)) || referenceIsVisible(reference));
  const hover = draft.hover && hoverIsVisible(draft.hover) ? draft.hover : null;
  let numericProperty = draft.numericProperty;
  if (numericProperty) {
    const selected = numericProperty.selectedGeometry;
    const selectedOption = selected && candidates
      .find(candidate => candidate.elementId === selected.candidateElementId)
      ?.options.find(option => option.kind === "numericProperty" &&
        referencePickDraftKey(option.reference) === referencePickDraftKey(selected.reference) &&
        (selected.numericSubgeometry === undefined ||
          referencePickNumericSubgeometryKey(option.subgeometry) === referencePickNumericSubgeometryKey(selected.numericSubgeometry)));
    const numericDraft = numericProperty.draft;
    const numericDraftVisible = numericDraft && candidates
      .find(candidate => candidate.elementId === numericDraft.candidateElementId)
      ?.options.some(option => option.kind === "numericProperty" &&
        referencePickDraftKey(option.reference) === referencePickDraftKey(numericDraft.reference) &&
        option.properties.includes(numericDraft.property));
    if ((selected && !selectedOption) || (numericDraft && !numericDraftVisible) ||
        (numericDraft && !referenceIsVisible(numericDraft.reference, true))) {
      numericProperty = {
        ...numericProperty,
        stage: "geometrySelection",
        selectedGeometry: null,
        properties: [],
        draft: null
      };
    }
  }

  const draftChanged = filteredDraft !== draft || hover !== draft.hover || numericProperty !== draft.numericProperty;
  return draftChanged ? { ...filteredDraft, hover, numericProperty } : draft;
};

const visibleSessionForCanvasLayers = <TSession extends VscodeReferencePickCanvasSession>(
  session: TSession,
  presentation: CanvasLayerPresentation | undefined
): TSession => {
  if (!presentation) return session;
  const candidates = candidatesVisibleInCanvasLayers(session.candidates, presentation);
  const browseCandidates = session.browseCandidates
    ? candidatesVisibleInCanvasLayers(session.browseCandidates, presentation)
    : undefined;
  const draft = visibleDraftForCandidates(session.draft, candidates, session.retainedImmutableReferences, !!session.orderedOccurrences);
  const sameCandidates = candidates.length === session.candidates.length &&
    candidates.every((candidate, index) => candidate === session.candidates[index]);
  const sameBrowseCandidates = browseCandidates === undefined
    ? session.browseCandidates === undefined
    : browseCandidates.length === session.browseCandidates?.length &&
      browseCandidates.every((candidate, index) => candidate === session.browseCandidates?.[index]);
  if (draft === session.draft && sameCandidates && sameBrowseCandidates) return session;
  return { ...session, candidates, ...(browseCandidates ? { browseCandidates } : {}), draft };
};

const sessionWithLiveDraftVisibility = (
  session: VscodeReferencePickCanvasSession,
  presentation: CanvasLayerPresentation | undefined
): VscodeReferencePickCanvasSession => {
  const visible = visibleSessionForCanvasLayers(session, presentation);
  return visible.draft === session.draft ? session : { ...session, draft: visible.draft };
};

const contextMatchesAuthority = (
  message: ReferencePickStartRequest,
  authoritative: VscodeReferencePickAuthority | null,
  current: VscodeReferencePickCurrentContext | null
): boolean => Boolean(
  authoritative &&
  authoritative.documentVersion === message.documentVersion &&
  // The editor URI can differ from its canonical graph root. Apply the
  // same host authority fence to ordinary authoring drafts and private
  // terminal projections when the host identity is available.
  (!message.graphSnapshot || (authoritative.hostDocumentUri!==undefined?
    authoritative.hostDocumentUri===message.graphSnapshot.rootDocumentId:!message.graphSnapshot.terminalFrame)) &&
  current &&
  current.source.normalizedSource === authoritative.normalizedSource &&
  current.compiled.spans.sourceMap.source === authoritative.normalizedSource &&
  current.compiled.spans.sourceMap.sourceRevision === current.source.sourceRevision
);

export const useVSCodeReferencePickSession = ({
  api,
  currentContextFor,
  currentReferencePickAuthorityFor,
  prepareCandidateSnapshot,
  pointRankingIsCurrent,
  canvasLayerPresentation,
  onBeforeSessionStart,
  canStart = () => true
}: {
  api: VscodeWebviewApi | null;
  currentContextFor: () => VscodeReferencePickCurrentContext | null;
  currentReferencePickAuthorityFor: VscodeReferencePickAuthorityFor;
  prepareCandidateSnapshot?: (
    request: ReferencePickStartRequest,
    current: VscodeReferencePickCurrentContext
  ) => Promise<VscodeReferencePickCanvasSnapshot | null>;
  pointRankingIsCurrent?: (request: ReferencePickStartRequest, compiled: CompiledDslDocument) => boolean;
  /** The exact live Canvas Layer projection used by the host Canvas. */
  canvasLayerPresentation?: CanvasLayerPresentation;
  canStart?: (request: ReferencePickStartRequest) => boolean;
  onBeforeSessionStart?: () => void;
}) => {
  const [session, setSession] = useState<VscodeReferencePickCanvasSession | null>(null);
  const sessionRef = useRef<VscodeReferencePickCanvasSession | null>(null);
  const pendingStartRequestRef = useRef<ReferencePickStartRequest | null>(null);
  const preparingRef = useRef<{ request: ReferencePickStartRequest } | null>(null);
  const activeCompiledRef = useRef<CompiledDslDocument | null>(null);
  const pointRankingRef = useRef<{
    request: ReferencePickStartRequest;
    context: ReferencePickPointRankingContext;
  } | null>(null);
  const [candidateSnapshot, setCandidateSnapshot] = useState<PickRenderSnapshot | null>(null);
  // A temporary Pick compile can contain drawable IDs the last coherent
  // Canvas has never seen. Use its membership, not the prior frame's IDs,
  // while applying the same live visibility keys.
  const pickLayerPresentation = useMemo(() => {
    const document = candidateSnapshot?.compiled.document;
    if (!candidateSnapshot || !document || !canvasLayerPresentation) return canvasLayerPresentation;
    if(candidateSnapshot.localCandidateElementIds){
      const layers=new Map(canvasLayerPresentation.layerIdByElementId);
      const unmapped=new Set(canvasLayerPresentation.unmappedModuleDrawableIds);
      for(const [hostId,localId] of candidateSnapshot.localCandidateElementIds){
        const layer=canvasLayerPresentation.layerIdByElementId.get(localId);
        if(layer===undefined)layers.delete(hostId);else layers.set(hostId,layer);
        if(canvasLayerPresentation.unmappedModuleDrawableIds.has(localId))unmapped.add(hostId);else unmapped.delete(hostId);
      }
      return {...canvasLayerPresentation,layerIdByElementId:layers,unmappedModuleDrawableIds:unmapped};
    }
    return projectCanvasLayerPresentation({
      compiledDocument: candidateSnapshot.compiled,
      moduleMaterialization: candidateSnapshot.terminalRuntime?.moduleMaterialization ?? candidateSnapshot.compiled.moduleMaterialization,
      elements: candidateSnapshot.terminalRuntime?.elements ?? document.elements,
      ...(candidateSnapshot.terminalRuntime ? {
        rootDocumentId: candidateSnapshot.terminalRuntime.rootDocumentId,
        sourceDocuments: candidateSnapshot.terminalRuntime.layerSourceDocuments
      } : {}),
      sourceVisibility: canvasLayerPresentation.namedGroups !== undefined,
      evaluation: candidateSnapshot.evaluation,
      hiddenLayerIds: canvasLayerPresentation.hiddenLayerIds,
      viewOverrides: canvasLayerPresentation.viewOverrides
    });
  }, [candidateSnapshot, canvasLayerPresentation]);
  const pickLayerPresentationRef = useRef(pickLayerPresentation);
  const pointRankingIsCurrentRef = useRef(pointRankingIsCurrent);
  useLayoutEffect(() => {
    pickLayerPresentationRef.current = pickLayerPresentation;
  }, [pickLayerPresentation]);
  useLayoutEffect(() => {
    pointRankingIsCurrentRef.current = pointRankingIsCurrent;
  }, [pointRankingIsCurrent]);
  const liveRef = useRef(true);
  useEffect(() => {
    liveRef.current = true;
    return () => {
      liveRef.current = false;
      preparingRef.current = null;
      pendingStartRequestRef.current = null;
    };
  }, []);

  const fillDraftProofs = useRef(new Map<string, () => boolean>());
  const replaceSession = useCallback((next: VscodeReferencePickCanvasSession | null) => {
    if (!next || sessionRef.current?.request !== next.request) fillDraftProofs.current.clear();
    else {
      const keys = new Set(next.draft.draftReferences.map(referencePickDraftKey));
      for (const key of fillDraftProofs.current.keys()) if (!keys.has(key)) fillDraftProofs.current.delete(key);
    }
    sessionRef.current = next;
    setSession(next);
    if (!next) {
      activeCompiledRef.current = null;
      pointRankingRef.current = null;
      setCandidateSnapshot(null);
    }
  }, []);

  const postStale = useCallback((message: ReferencePickStartRequest) => {
    api?.postMessage({
      type: "referencePickResult",
      requestId: message.requestId,
      documentUri: message.documentUri,
      documentVersion: message.documentVersion,
      targetProof: message.targetProof,
      status: "stale"
    });
  }, [api]);

  const publishStart = useCallback((
    result: VscodeReferencePickResult,
    next: VscodeReferencePickCanvasSession | null,
    compiled: CompiledDslDocument,
    projected?: PickRenderSnapshot,
    ranking?: ReferencePickPointRankingContext
  ) => {
    pendingStartRequestRef.current = null;
    if (next) onBeforeSessionStart?.();
    // Keep the complete authoritative allowlist for the Pick lifetime. The
    // live Canvas layer projection gates visibility and interaction.
    api?.postMessage(result);
    replaceSession(next);
    if (next) {
      activeCompiledRef.current = compiled;
      pointRankingRef.current = ranking ? { request: next.request, context: ranking } : null;
      setCandidateSnapshot(projected ?? null);
    }
  }, [api, onBeforeSessionStart, replaceSession]);

  const start = useCallback((
    message: ReferencePickStartRequest,
    current: VscodeReferencePickCurrentContext,
    authoritative: VscodeReferencePickAuthority,
    projected?: VscodeReferencePickCanvasSnapshot,
    deferUnusableSnapshot = false,
    browseOnly = false
  ) => {
    const snapshot = projected ?? current.canvasSnapshot;
    const started = startVscodeReferencePickCanvasSession({
      request: message,
      authoritativeDocumentUri: message.documentUri,
      authoritativeDocumentVersion: authoritative.documentVersion,
      source: current.source,
      compiled: current.compiled,
      evaluation: current.evaluation,
      evaluationIsCurrent: current.evaluationIsCurrent,
      requireCandidates: deferUnusableSnapshot,
      browseOnly: browseOnly || snapshot?.browseOnly === true,
      ...(snapshot ? { candidateSnapshot: snapshot } : {})
    });
    // A pinned render is not candidate authority until the shared session
    // proves continuity and supplies candidates. An unrelated or empty pinned
    // render must not suppress incomplete-source projection. The projected
    // result and ordinary current/empty selections keep their existing policy.
    if (deferUnusableSnapshot && (started.result.status === "stale" || started.result.status === "rejected" || (started.session?.mode === "browse" && started.session.candidates.length === 0))) return false;
    publishStart(started.result, started.session, current.compiled, projected, started.pointRanking);
    return true;
  }, [publishStart]);

  const tryStart = useCallback((message: ReferencePickStartRequest) => {
    if (!api) return;
    if (!canStart(message)) {
      api.postMessage({
        type: "referencePickResult",
        requestId: message.requestId,
        documentUri: message.documentUri,
        documentVersion: message.documentVersion,
        targetProof: message.targetProof,
        status: "canceled"
      });
      pendingStartRequestRef.current = null;
      return;
    }
    const authoritative = currentReferencePickAuthorityFor(message.documentVersion);
    const current = currentContextFor();
    if (!authoritative) {
      pendingStartRequestRef.current = null;
      postStale(message);
      return;
    }
    // The host authority can become current before this render has hydrated
    // the Source/compiler context. Keep the request pending in that narrow
    // window; an absent context is not evidence that the Source request is
    // stale. Once a context exists, it must still prove the exact authority.
    if (!current) {
      pendingStartRequestRef.current = message;
      return;
    }
    if (!contextMatchesAuthority(message, authoritative, current)) {
      pendingStartRequestRef.current = null;
      postStale(message);
      return;
    }
    const graphFreshness = referencePickGraphFreshness(message, current.source.normalizedSource, graphForPickRequest(message, current));
    if (graphFreshness === "defer") {
      pendingStartRequestRef.current = message;
      return;
    }
    if (graphFreshness === "stale") {
      pendingStartRequestRef.current = null;
      postStale(message);
      return;
    }
    if (message.graphSnapshot) {
      const prepared = message.graphSnapshot;
      if(!referencePickDraftProjectionIsCurrent(prepared.session.draft)){
        pendingStartRequestRef.current=null;
        postStale(message);
        return;
      }
      if(prepared.localCompletedFrame){
        try{
          const frame=prepared.localCompletedFrame;
          const candidate=deserializeSourceEditingDocument(frame.candidate,undefined);
          const evaluation=evaluationPayloadToResult(frame.evaluation);
          if(!prepared.authoringSourceOnly&&evaluation.errors.length)throw Error("Local Pick frame could not be evaluated");
          // The Host projected the canonical source/occurrence identity
          // for each candidate. Local visibility is joined through that
          // identity, not matching unrelated runtime IDs or drawing names.
          const index=indexLocalPickIdentities(current.compiled,current.evaluation);
          const expected=new Set([...prepared.session.candidates,...prepared.session.browseCandidates??[]].map(item=>item.elementId));
          if(!index||frame.candidateIdentities.length!==expected.size)throw Error("Local Pick identity census mismatch");
          const localIds=new Map<string,string>(),used=new Set<string>();
          for(const [hostId,key] of frame.candidateIdentities){
            const localId=index.uniqueIdFor(key);
            if(!expected.delete(hostId)||!localId||used.has(localId))throw Error("Local Pick source identity mismatch");
            localIds.set(hostId,localId);used.add(localId);
          }
          if(expected.size)throw Error("Missing local Pick identity");
          publishStart(prepared.result,{...prepared.session,request:message},current.compiled,{
            source:{normalizedSource:candidate.sourceText,sourceRevision:candidate.sourceRevision},compiled:candidate.compiled,evaluation,localCandidateElementIds:localIds
          });
        }catch{pendingStartRequestRef.current=null;postStale(message);}
        return;
      }
      const candidateFrame = prepared.terminalFrame ?? prepared.stageHeaderFrame;
      if (candidateFrame) {
        try {
          const frame = candidateFrame;
          const terminalRuntime = canvasRuntimePresentationFor(frame.runtime);
          const candidate = deserializeSourceEditingDocument(frame.candidate, terminalRuntime.revealMaterialization);
          const evaluation = evaluationPayloadToResult(frame.evaluation);
          if (!prepared.authoringSourceOnly && evaluation.errors.length) throw new Error("Private Pick frame could not be evaluated");
          publishStart(prepared.result, { ...prepared.session, request: message }, current.compiled, {
            source: { normalizedSource: candidate.sourceText, sourceRevision: candidate.sourceRevision },
            compiled: candidate.compiled, evaluation, terminalRuntime
          });
        } catch {
          pendingStartRequestRef.current = null;
          postStale(message);
        }
        return;
      }
      // The already matched Source revision and physical statement position
      // identify the local index without comparing Host/Webview compiler IDs.
      const anchor = message.targetProof?.sourceAnchor;
      const statement = anchor && current.compiled.statements[anchor.statementIndex];
      const namespace = current.compiled.sourceLexicalNamespace;
      const ranking = namespace && anchor && statement &&
        !(statement.kind === "element" && statement.extractPart) &&
        statement.documentRange.from === anchor.statementRange.from &&
        statement.documentRange.to === anchor.statementRange.to &&
        prepared.session.target?.expectedGeometryInterface === "point" &&
        prepared.session.target.role !== "numericPropertyBase" &&
        prepared.session.target.syntax !== "transformationTarget"
        ? { namespace, statementIndex: anchor.statementIndex } : undefined;
      publishStart(prepared.result, { ...prepared.session, request: message }, current.compiled, undefined, ranking);
      return;
    }
    const terminalHole = terminalGeometryHoleForPickRequest({ ...current, request: message });
    const explicitDraft = hasUnassignedReferenceDiagnostics(current.compiled);
    const needsProjection = Boolean(terminalHole) || explicitDraft || !current.compiled.document || [...current.compiled.diagnostics, ...current.compiled.bindingIssueDiagnostics ?? []].some(d => d.severity === "error");
    if (!terminalHole && !explicitDraft && (current.evaluationIsCurrent || current.canvasSnapshot)) {
      const defer = needsProjection && Boolean(prepareCandidateSnapshot) || message.mode !== "browse" && Boolean(current.canvasSnapshot) && !current.evaluationIsCurrent;
      if (start(message, current, authoritative, undefined, defer)) return;
    }
    pendingStartRequestRef.current = message;
    if (needsProjection && prepareCandidateSnapshot && preparingRef.current?.request !== message) {
      const work = { request: message };
      preparingRef.current = work;
      void prepareCandidateSnapshot(message, current).catch(() => null).then((snapshot) => {
        if (!liveRef.current || preparingRef.current !== work || pendingStartRequestRef.current !== message) return;
        const latest = currentContextFor();
        const authority = currentReferencePickAuthorityFor(message.documentVersion);
        preparingRef.current = null;
        if (!authority || !latest || !contextMatchesAuthority(message, authority, latest) ||
          latest.compiled !== current.compiled || latest.source.sourceRevision !== current.source.sourceRevision) {
          pendingStartRequestRef.current = null;
          postStale(message);
          return;
        }
        if (!canStart(message)) {
          pendingStartRequestRef.current = null;
          return;
        }
        if (snapshot && start(message, latest, authority, snapshot, true)) return;
        if (terminalHole || explicitDraft) {
          pendingStartRequestRef.current = null;
          postStale(message);
          return;
        }
        start(message, latest, authority, snapshot ?? latest.canvasSnapshot, false, true);
      });
    } else if ((terminalHole || explicitDraft) && !prepareCandidateSnapshot) {
      pendingStartRequestRef.current = null;
      postStale(message);
    } else if (!terminalHole && !explicitDraft && (current.evaluationIsCurrent || current.canvasSnapshot)) {
      start(message, current, authoritative, current.canvasSnapshot, false, true);
    }
  }, [api, canStart, currentContextFor, currentReferencePickAuthorityFor, postStale, prepareCandidateSnapshot, publishStart, start]);

  useEffect(() => {
    const current = currentContextFor();
    const pending = pendingStartRequestRef.current;
    const pendingAuthority = pending
      ? currentReferencePickAuthorityFor(pending.documentVersion)
      : null;
    if (pending && (!pendingAuthority || (current && !contextMatchesAuthority(pending, pendingAuthority, current)))) {
      pendingStartRequestRef.current = null;
    }

    const active = sessionRef.current;
    const activeAuthority = active
      ? currentReferencePickAuthorityFor(active.request.documentVersion)
      : null;
    if (active && (!activeAuthority || !current || current.compiled !== activeCompiledRef.current ||
      !contextMatchesAuthority(active.request, activeAuthority, current) ||
      referencePickGraphFreshness(active.request, current.source.normalizedSource, graphForPickRequest(active.request, current)) !== "ready")) {
      postStale(active.request);
      replaceSession(null);
    } else if (active) {
      const visible = sessionWithLiveDraftVisibility(active, pickLayerPresentationRef.current);
      if (visible !== active) replaceSession(visible);
    }

    const currentPending = pendingStartRequestRef.current;
    if (currentPending) tryStart(currentPending);
  }, [pickLayerPresentation, currentContextFor, currentReferencePickAuthorityFor, postStale, replaceSession, tryStart]);

  useEffect(() => {
    const onMessage = (event: MessageEvent<ExtensionToVscodeMessage>) => {
      const message = event.data;
      if (message.type === "referencePickStartRequest") {
        if (!api) return;
        if (JSON.stringify(pendingStartRequestRef.current) === JSON.stringify(message) ||
          JSON.stringify(sessionRef.current?.request) === JSON.stringify(message)) return;
        pendingStartRequestRef.current = null;
        preparingRef.current = null;
        const previous = sessionRef.current;
        if (previous) {
          const canceled = cancelVscodeReferencePickCanvasSession(previous);
          if (canceled.result) api.postMessage(canceled.result);
          replaceSession(null);
        }
        tryStart(message);
        return;
      }
      if (message.type === "referencePickCancelRequest") {
        if (!api) return;
        const pending = pendingStartRequestRef.current;
        if (
          pending &&
          pending.requestId === message.requestId &&
          pending.documentUri === message.documentUri &&
          pending.documentVersion === message.documentVersion
        ) {
          pendingStartRequestRef.current = null;
          preparingRef.current = null;
          return;
        }
        const current = sessionRef.current;
        if (
          !current ||
          current.request.requestId !== message.requestId ||
          current.request.documentUri !== message.documentUri ||
          current.request.documentVersion !== message.documentVersion
        ) return;
        const canceled = cancelVscodeReferencePickCanvasSession(current);
        if (canceled.result) api.postMessage(canceled.result);
        replaceSession(null);
      }
    };

    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [api, replaceSession, tryStart]);

  const setHover = useCallback((hover: ReferencePickHover | null) => {
    const current = sessionRef.current;
    if (!current) return;
    const presentation = pickLayerPresentationRef.current;
    if (hover && !visibleSessionForCanvasLayers(current, presentation).candidates.some(candidate =>
      candidate.elementId === hover.candidateElementId
    )) return;
    const safe = sessionWithLiveDraftVisibility(current, presentation);
    replaceSession(setVscodeReferencePickCanvasHover(safe, hover));
  }, [replaceSession]);

  const select = useCallback((selection: ReferencePickHover | null, paintedFillIsCurrent?: () => boolean) => {
    const current = sessionRef.current;
    if (!current || paintedFillIsCurrent?.() === false) return;
    const presentation = pickLayerPresentationRef.current;
    if (selection && !visibleSessionForCanvasLayers(current, presentation).candidates.some(candidate =>
      candidate.elementId === selection.candidateElementId
    )) return;
    const safe = sessionWithLiveDraftVisibility(current, presentation);
    const next = selectVscodeReferencePickCanvasDraft(safe, selection);
    if (selection) {
      const key = referencePickDraftKey(selection.reference);
      if (paintedFillIsCurrent && referencePickDraftRows(next.draft).some(row => row.sourceOrdinal===null && referencePickDraftKey(row.reference)===key)) {
        fillDraftProofs.current.set(key, paintedFillIsCurrent);
      } else fillDraftProofs.current.delete(key);
    }
    replaceSession(next);
  }, [replaceSession]);

  const selectNumericProperty = useCallback((property: NumericComputedGeometryProperty) => {
    const current = sessionRef.current;
    if (!current) return;
    const safe = sessionWithLiveDraftVisibility(current, pickLayerPresentationRef.current);
    replaceSession(selectVscodeReferencePickCanvasNumericProperty(safe, property));
  }, [replaceSession]);

  const moveDraftEntry = useCallback((referenceKey: string, toIndex: number) => {
    const current = sessionRef.current;
    if (!current) return;
    const safe = sessionWithLiveDraftVisibility(current, pickLayerPresentationRef.current);
    replaceSession(moveVscodeReferencePickCanvasDraft(safe, referenceKey, toIndex));
  }, [replaceSession]);

  const removeDraftEntry = useCallback((referenceKey: string) => {
    const current = sessionRef.current;
    if (!current) return;
    const safe = sessionWithLiveDraftVisibility(current, pickLayerPresentationRef.current);
    replaceSession(removeVscodeReferencePickCanvasDraft(safe, referenceKey));
  }, [replaceSession]);

  const browse = useCallback(() => {
    const current = sessionRef.current;
    if (!current||current.orderedOccurrences) return;
    const safe = sessionWithLiveDraftVisibility(current, pickLayerPresentationRef.current);
    replaceSession({ ...safe, target: null, mode: "browse",
      candidates: (safe.browseCandidates ?? safe.candidates).map(c => ({ ...c, options: c.options.map(o => ({ ...o,
        authority: { status: "unverified", reason: "Browse has no proven destination operand; explicit insertion requires confirmation" }
      })) })),
      draft: startReferencePickSession({ expectedGeometryInterface: "path", role: "geometry", multiplicity: "single" }) });
  }, [replaceSession]);

  const discardExpiredFillDraft = useCallback((current: VscodeReferencePickCanvasSession) => {
    let next = current;
    for (const row of referencePickDraftRows(current.draft)) {
      const key = referencePickDraftKey(row.reference);
      if (row.sourceOrdinal===null && fillDraftProofs.current.get(key)?.() === false)
        next = removeVscodeReferencePickCanvasDraft(next, row.rowKey);
    }
    if (next === current) return false;
    replaceSession(next);
    return true;
  }, [replaceSession]);

  const explicit = useCallback((status: "copy" | "explicit-edit") => {
    const current = sessionRef.current;
    if (!current || !api || (status==="explicit-edit"&&current.orderedOccurrences) || discardExpiredFillDraft(current)) return;
    const visible = visibleSessionForCanvasLayers(current, pickLayerPresentationRef.current);
    if (!referencePickSelectedText(visible)) return;
    const numeric = visible.draft.numericProperty?.draft;
    const reference = numeric?.reference ?? visible.draft.draftReferences[0];
    if (!reference) return;
    api.postMessage({ type: "referencePickResult", requestId: current.request.requestId, documentUri: current.request.documentUri, documentVersion: current.request.documentVersion, targetProof: current.request.targetProof, snapshot: current.snapshot, status, reference, ...(numeric ? { property: numeric.property } : {}) });
  }, [api, discardExpiredFillDraft]);

  const confirm = useCallback(() => {
    const current = sessionRef.current;
    if (!current || !api) return;
    const context = currentContextFor();
    const authority = currentReferencePickAuthorityFor(current.request.documentVersion);
    if (!context || context.compiled !== activeCompiledRef.current ||
      !contextMatchesAuthority(current.request, authority, context) ||
      referencePickGraphFreshness(current.request, context.source.normalizedSource, graphForPickRequest(current.request, context)) !== "ready") {
      postStale(current.request);
      replaceSession(null);
      return;
    }
    if (discardExpiredFillDraft(current)) return;
    const visible = visibleSessionForCanvasLayers(current, pickLayerPresentationRef.current);
    if (!current.target || !referencePickDraftIsConfirmed(visible)) { if(!current.orderedOccurrences)explicit("explicit-edit"); return; }
    const confirmed = confirmVscodeReferencePickCanvasSession(visible);
    if (!confirmed.result) {
      replaceSession(confirmed.session);
      return;
    }
    api.postMessage(confirmed.result);
    replaceSession(null);
  }, [api, currentContextFor, currentReferencePickAuthorityFor, discardExpiredFillDraft, explicit, postStale, replaceSession]);

  const copy = useCallback(() => explicit("copy"), [explicit]);
  const insert = useCallback(() => explicit("explicit-edit"), [explicit]);

  const cancel = useCallback((reason?: "escape") => {
    const current = sessionRef.current;
    if (!current || !api) return;
    const canceled = cancelVscodeReferencePickCanvasSession(current);
    const result = canceled.result;
    api.postMessage(reason === "escape" && result.status === "canceled"
      ? { ...result, dismissedByEscape: true } : result);
    replaceSession(null);
  }, [api, replaceSession]);

  const renderedRequest = session?.request;
  const rankPointHits = useCallback((hits: ReferencePickPointHit[]) => {
    const ranking = pointRankingRef.current;
    const active = sessionRef.current;
    const compiled = activeCompiledRef.current;
    if (!ranking || !active?.target || active.request !== renderedRequest || active.request !== ranking.request || !compiled ||
      pointRankingIsCurrentRef.current?.(active.request, compiled) === false) return hits;
    return rankReferencePickPointHits(hits, ranking.context);
  }, [renderedRequest]);

  const visibleSession = session
    ? visibleSessionForCanvasLayers(session, pickLayerPresentation)
    : null;

  return {
    session: visibleSession,
    candidateSnapshot,
    pickLayerPresentation,
    rankPointHits,
    setHover,
    select,
    selectNumericProperty,
    moveDraftEntry,
    removeDraftEntry,
    confirm,
    browse,
    copy,
    insert,
    cancel
  };
};
