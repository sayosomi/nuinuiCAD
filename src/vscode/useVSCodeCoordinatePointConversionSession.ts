import { useCallback, useEffect, useRef, useState } from "react";
import type { CanonicalDocumentValue } from "@nuinuicad/nui-language/document";
import type { CanvasPresentation } from "../components/canvasPresentation";
import type { SourceSnapshot } from "@nuinuicad/nui-language";
import {
  applyCoordinatePointConversionPlan,
  coordinatePointConversionTargetEligibility,
  planCoordinatePointConversion,
  type CoordinatePointConversionPlan,
  type CoordinatePointConversionSkip
} from "../commands/coordinatePointConversion";
import {
  coordinatePointConversionBaseForInput,
  coordinatePointConversionSelectedBase,
  selectCoordinatePointConversionBase,
  setCoordinatePointConversionQuery,
  startCoordinatePointConversionSession,
  type CoordinatePointConversionSession,
  type CoordinatePointConversionSessionOrigin
} from "../commands/coordinatePointConversionSession";
import type { EvaluationResult } from "../types/geometry";
import type { ExtensionToVscodeMessage, VscodeWebviewApi } from "./protocol";
import { useCadDocumentStore } from "../state/cadDocumentStore";
import { canvasSelectionContainsReadOnly, useCadUiStore } from "../state/cadUiStore";
import {
  coordinatePointConversionPickTarget,
  isCoordinatePointConversionPickTarget
} from "./coordinatePointConversionPick";
import { pickModeSessionForTarget } from "../model/pickModeSession";

export type VscodeCoordinatePointConversionCurrentContext = {
  document: CanonicalDocumentValue;
  source: SourceSnapshot;
  evaluation: EvaluationResult;
  evaluationIsCurrent: boolean;
};

export type VscodeCoordinatePointConversionAuthority = {
  documentVersion: number;
  normalizedSource: string;
  hostDocumentUri?: string;
};

type CoordinatePointConversionStartRequest = Extract<
  ExtensionToVscodeMessage,
  { type: "coordinatePointConversionStart" }
>;

type SourceCanvasAdmission = {
  request: CoordinatePointConversionStartRequest;
  compiled: CanonicalDocumentValue["doc"];
  sourceRevision: number;
  started?: true;
};

type PendingOperation = {
  operationId: number;
  session: CoordinatePointConversionSession;
  plan: CoordinatePointConversionPlan;
};

const contextMatchesAuthority = (
  request: CoordinatePointConversionStartRequest,
  authority: VscodeCoordinatePointConversionAuthority | null,
  current: VscodeCoordinatePointConversionCurrentContext | null
) => Boolean(
  authority &&
  authority.documentVersion === request.documentVersion &&
  current &&
  current.source.normalizedSource === authority.normalizedSource &&
  current.document.sourceText === authority.normalizedSource &&
  current.document.doc.spans.sourceMap.source === authority.normalizedSource
);

const sourceTargetMatchesAuthority = (
  request: CoordinatePointConversionStartRequest,
  authority: VscodeCoordinatePointConversionAuthority | null
): boolean => {
  const target = request.sourceTarget;
  return Boolean(target && Number.isSafeInteger(target.sourceStatementIndex) && target.sourceStatementIndex >= 0 &&
    authority?.hostDocumentUri && target.hostDocumentUri === authority.hostDocumentUri &&
    target.normalizedSource === authority.normalizedSource);
};

const sourceStartIdentity = (request: CoordinatePointConversionStartRequest) => {
  const sourceStatementIndex = request.sourceTarget?.sourceStatementIndex;
  return sourceStatementIndex === undefined ? null : {
    requestId: request.requestId, documentUri: request.documentUri, documentVersion: request.documentVersion, sourceStatementIndex
  };
};

const sourceAdmissionIsCurrent = (
  admission: SourceCanvasAdmission,
  authority: VscodeCoordinatePointConversionAuthority | null,
  current: VscodeCoordinatePointConversionCurrentContext | null
): boolean => Boolean(current && contextMatchesAuthority(admission.request, authority, current) &&
  sourceTargetMatchesAuthority(admission.request, authority) && admission.compiled === current.document.doc &&
  admission.sourceRevision === current.source.sourceRevision &&
  (!admission.started || current.evaluationIsCurrent));

const emptyReason = (message: string): CoordinatePointConversionSkip["reason"] => ({
  code: "revalidation-failed",
  message
});

export const useVSCodeCoordinatePointConversionSession = ({
  api,
  currentContextFor,
  currentAuthorityFor,
  postCanvasCommit,
  presentation,
  currentSelectionGeneration,
  canStart = () => true
}: {
  api: VscodeWebviewApi | null;
  currentContextFor: () => VscodeCoordinatePointConversionCurrentContext | null;
  currentAuthorityFor: (documentVersion: number) => VscodeCoordinatePointConversionAuthority | null;
  postCanvasCommit: (operationId?: number, coordinatePointConversionRequestId?: number, sourceBaseReference?:string) => void;
  presentation?: CanvasPresentation;
  currentSelectionGeneration?: () => number;
  canStart?: () => boolean;
}) => {
  const [session, setSession] = useState<CoordinatePointConversionSession | null>(null);
  const [canvasBasePick, setCanvasBasePick] = useState(false);
  const sessionRef = useRef<CoordinatePointConversionSession | null>(null);
  const canvasBasePickRef = useRef(false);
  const pendingStartRef = useRef<CoordinatePointConversionStartRequest | null>(null);
  const pendingSourceAdmission = useRef<SourceCanvasAdmission | null>(null);
  const activeSourceAdmission = useRef<SourceCanvasAdmission | null>(null);
  const activeCanvasGeneration = useRef<number | undefined>(undefined);
  const canvasSelectionIsCurrent = useCallback((generation?: number) =>
    generation !== undefined && Number.isSafeInteger(generation) && generation >= 0 &&
    currentSelectionGeneration?.() === generation &&
    !canvasSelectionContainsReadOnly(useCadUiStore.getState()),
  [currentSelectionGeneration]);
  const latestStartId = useRef(0);
  const latestStartedAckId = useRef(0);
  const latestCancelledSourceId = useRef(0);
  const pendingOperationRef = useRef<PendingOperation | null>(null);
  const nextOperationIdRef = useRef(1);

  const replaceSession = useCallback((next: CoordinatePointConversionSession | null) => {
    sessionRef.current = next;
    setSession(next);
    if (!next) {
      activeSourceAdmission.current = null;
      activeCanvasGeneration.current = undefined;
      canvasBasePickRef.current = false;
      setCanvasBasePick(false);
    }
  }, []);

  const invalidate = useCallback((request: CoordinatePointConversionStartRequest | undefined) => {
    const identity = request ? sourceStartIdentity(request) : null;
    replaceSession(null);
    if (identity) api?.postMessage({ type: "coordinatePointConversionInvalidated", ...identity });
  }, [api, replaceSession]);

  const postRejected = useCallback((request: CoordinatePointConversionStartRequest, reason: CoordinatePointConversionSkip["reason"]) => {
    api?.postMessage({
      type: "coordinatePointConversionResult",
      requestId: request.requestId,
      operationId: 0,
      documentUri: request.documentUri,
      documentVersion: request.documentVersion,
      origin: request.origin,
      mode: request.mode,
      status: "rejected",
      classification: "all-skipped",
      successfulTargetIds: [],
      successfulTargetCount: 0,
      skippedTargets: request.targetIds.map((targetId) => ({ targetId, reason })),
      skippedTargetCount: request.targetIds.length
    });
  }, [api]);

  const tryStart = useCallback((request: CoordinatePointConversionStartRequest) => {
    if (!api) return;
    if (!canStart() || (request.origin === "canvas" && !canvasSelectionIsCurrent(request.selectionGeneration))) {
      postRejected(request, emptyReason("Canvasの現在のモードでは変換を開始できません。"));
      pendingStartRef.current = null;
      pendingSourceAdmission.current = null;
      return;
    }
    const current = currentContextFor();
    const authority = currentAuthorityFor(request.documentVersion);
    const previousAdmission = pendingSourceAdmission.current;
    if (!current || !contextMatchesAuthority(request, authority, current) ||
        (request.origin === "source" && (!sourceTargetMatchesAuthority(request, authority) ||
          (previousAdmission && !sourceAdmissionIsCurrent(previousAdmission, authority, current))))) {
      pendingStartRef.current = null;
      pendingSourceAdmission.current = null;
      postRejected(request, emptyReason(
        presentation?.text(
          "canvas.coordinateConversion.error.sourceMismatch",
          "現在のSourceと変換要求が一致しません。"
        ) ?? "現在のSourceと変換要求が一致しません。"
      ));
      return;
    }
    if (request.origin === "source" && !previousAdmission) {
      pendingSourceAdmission.current = { request, compiled: current.document.doc, sourceRevision: current.source.sourceRevision };
    }
    if (!current.evaluationIsCurrent) {
      pendingStartRef.current = request;
      return;
    }
    const sourceAdmission = pendingSourceAdmission.current;
    pendingSourceAdmission.current = null;
    let targetIds = request.targetIds;
    if (request.origin === "source") {
      // Host runtime IDs are diagnostic only. Rebind the ordinary statement
      // to a unique Canvas ID in this exact compiled Source.
      const index = request.sourceTarget?.sourceStatementIndex;
      const id = index === undefined ? undefined : current.document.doc.statementMap.elementIdByStatementIndex.get(index);
      if (!sourceAdmission || !id || current.document.doc.statementMap.byElementId.get(id)?.statementIndex !== index) {
        pendingStartRef.current = null;
        postRejected(request, emptyReason(
          presentation?.text("canvas.coordinateConversion.error.sourceMismatch", "現在のSourceと変換要求が一致しません。")
            ?? "現在のSourceと変換要求が一致しません。"
        ));
        return;
      }
      const eligible = coordinatePointConversionTargetEligibility({ document: current.document, evaluation: current.evaluation }, id);
      if (!eligible.eligible) {
        pendingStartRef.current = null;
        postRejected(request, eligible.reason);
        return;
      }
      targetIds = [id];
    }
    const started = startCoordinatePointConversionSession({
      requestId: request.requestId,
      documentUri: request.documentUri,
      documentVersion: request.documentVersion,
      mode: request.mode,
      origin: request.origin as CoordinatePointConversionSessionOrigin,
      targetIds,
      snapshot: { document: current.document, evaluation: current.evaluation }
    });
    pendingStartRef.current = null;
    if (started.status === "rejected") {
      postRejected(request, started.reason);
      return;
    }
    if (sourceAdmission) activeSourceAdmission.current = { ...sourceAdmission, started: true };
    if (request.origin === "canvas") activeCanvasGeneration.current = request.selectionGeneration;
    canvasBasePickRef.current = request.canvasBasePick === true;
    setCanvasBasePick(canvasBasePickRef.current);
    replaceSession(started.session);
  }, [api, canStart, canvasSelectionIsCurrent, currentAuthorityFor, currentContextFor, postRejected, presentation, replaceSession]);

  useEffect(() => {
    const active = sessionRef.current;
    if (active) {
      const authority = currentAuthorityFor(active.documentVersion);
      const current = currentContextFor();
      if (!contextMatchesAuthority(active as unknown as CoordinatePointConversionStartRequest, authority, current) ||
          (active.origin === "canvas" && !canvasSelectionIsCurrent(activeCanvasGeneration.current)) ||
          (active.origin === "source" &&
            (!activeSourceAdmission.current || !sourceAdmissionIsCurrent(activeSourceAdmission.current, authority, current)))) {
        invalidate(activeSourceAdmission.current?.request);
      }
    }
    const pending = pendingStartRef.current;
    if (pending) tryStart(pending);
  }, [canvasSelectionIsCurrent, currentAuthorityFor, currentContextFor, invalidate, session, tryStart]);

  useEffect(() => {
    if (session && sessionRef.current === session && canvasBasePickRef.current) {
      const activePointPickTarget = coordinatePointConversionPickTarget();
      useCadUiStore.setState({
        activePointPickTarget,
        activeNumericReferencePickTarget: null,
        activeLinePickTarget: null,
        activePickModeSession: pickModeSessionForTarget("point", activePointPickTarget),
        activePickCursor: null
      });
      const admission = activeSourceAdmission.current;
      const identity = admission ? sourceStartIdentity(admission.request) : null;
      if (api && session.origin === "source" && identity?.requestId === session.requestId &&
          latestStartedAckId.current !== session.requestId) {
        latestStartedAckId.current = session.requestId;
        api.postMessage({
          type: "coordinatePointConversionStarted",
          ...identity
        });
      }
    } else {
      const ui = useCadUiStore.getState();
      if (isCoordinatePointConversionPickTarget(ui.activePointPickTarget)) {
        useCadUiStore.setState({
          activePointPickTarget: null,
          activePickModeSession: null,
          activePickCursor: null
        });
      }
    }
    return () => {
      const ui = useCadUiStore.getState();
      if (isCoordinatePointConversionPickTarget(ui.activePointPickTarget)) {
        useCadUiStore.setState({
          activePointPickTarget: null,
          activePickModeSession: null,
          activePickCursor: null
        });
      }
    };
  }, [api, session]);

  useEffect(() => {
    const onMessage = (event: MessageEvent<ExtensionToVscodeMessage>) => {
      const message = event.data;
      if (message.type === "coordinatePointConversionCheckStarted") {
        const admission = activeSourceAdmission.current;
        const identity = admission ? sourceStartIdentity(admission.request) : null;
        if (!identity || !admission || identity.requestId !== message.requestId ||
            identity.documentUri !== message.documentUri || identity.documentVersion !== message.documentVersion ||
            identity.sourceStatementIndex !== message.sourceStatementIndex) return;
        if (sessionRef.current?.requestId !== identity.requestId ||
            !isCoordinatePointConversionPickTarget(useCadUiStore.getState().activePointPickTarget) ||
            !sourceAdmissionIsCurrent(admission, currentAuthorityFor(identity.documentVersion), currentContextFor())) {
          invalidate(admission.request);
          return;
        }
        api?.postMessage({ type: "coordinatePointConversionStarted", ...identity, checked: true });
        return;
      }
      if (message.type === "coordinatePointConversionCancel") {
        if (!Number.isSafeInteger(message.requestId) || message.requestId < 1) return;
        latestCancelledSourceId.current = Math.max(latestCancelledSourceId.current, message.requestId);
        if (pendingStartRef.current?.origin === "source" && pendingStartRef.current.requestId === message.requestId) {
          pendingStartRef.current = null;
          pendingSourceAdmission.current = null;
        }
        if (sessionRef.current?.origin === "source" && sessionRef.current.requestId === message.requestId) {
          replaceSession(null);
        }
        return;
      }
      if (message.type === "coordinatePointConversionStart") {
        if (!Number.isSafeInteger(message.requestId) || message.requestId < 1 ||
            (message.origin === "source" && message.requestId <= Math.max(latestStartId.current, latestCancelledSourceId.current))) return;
        if (message.origin === "canvas" && !canvasSelectionIsCurrent(message.selectionGeneration)) {
          postRejected(message, emptyReason("Canvasの現在の選択を確認できないため、変換を開始できません。"));
          return;
        }
        latestStartId.current = Math.max(latestStartId.current, message.requestId);
        pendingSourceAdmission.current = null;
        pendingStartRef.current = message;
        replaceSession(null);
        tryStart(message);
        return;
      }
      if (message.type !== "canvasCommitResult") return;
      const pending = pendingOperationRef.current;
      if (!pending || pending.operationId !== message.operationId) return;
      pendingOperationRef.current = null;
      const result = pending.plan;
      api?.postMessage({
        type: "coordinatePointConversionResult",
        requestId: pending.session.requestId,
        operationId: pending.operationId,
        documentUri: pending.session.documentUri,
        documentVersion: message.documentVersion,
        origin: pending.session.origin,
        mode: pending.session.mode,
        status: message.status === "accepted" ? "applied" : "rejected",
        classification: result.classification,
        successfulTargetIds: result.successfulTargetIds,
        successfulTargetCount: result.successfulTargetCount,
        skippedTargets: result.skippedTargets,
        skippedTargetCount: result.skippedTargetCount
      });
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [api, canvasSelectionIsCurrent, currentAuthorityFor, currentContextFor, invalidate, postRejected, replaceSession, tryStart]);

  const setQuery = useCallback((query: string) => {
    const current = sessionRef.current;
    if (current) replaceSession(setCoordinatePointConversionQuery({ ...current, selectedBaseKey: null }, query));
  }, [replaceSession]);

  const confirm = useCallback((draft?: { requestId: number; baseKey: string }): boolean => {
    const currentSession = sessionRef.current;
    if (!currentSession || !api || (draft && currentSession.requestId !== draft.requestId)) return false;
    if (currentSession.origin === "canvas" && !canvasSelectionIsCurrent(activeCanvasGeneration.current)) {
      invalidate(undefined);
      return false;
    }
    const current = currentContextFor();
    const authority = currentAuthorityFor(currentSession.documentVersion);
    if (currentSession.origin === "source" &&
        (!activeSourceAdmission.current || !sourceAdmissionIsCurrent(activeSourceAdmission.current, authority, current))) {
      invalidate(activeSourceAdmission.current?.request);
      return false;
    }
    if (!current || !authority || !contextMatchesAuthority(
      {
        type: "coordinatePointConversionStart",
        requestId: currentSession.requestId,
        documentUri: currentSession.documentUri,
        documentVersion: currentSession.documentVersion,
        mode: currentSession.mode,
        targetIds: currentSession.targetIds,
        origin: currentSession.origin
      },
      authority,
      current
    ) || !current.evaluationIsCurrent) {
      replaceSession({ ...currentSession, error: emptyReason(
        presentation?.text(
          "canvas.coordinateConversion.error.staleContext",
          "現在の文書または評価結果が古くなっています。"
        ) ?? "現在の文書または評価結果が古くなっています。"
      ) });
      return false;
    }
    const base = draft
      ? currentSession.baseCandidates.find(candidate => candidate.key === draft.baseKey)
      : coordinatePointConversionSelectedBase(currentSession) ?? coordinatePointConversionBaseForInput(currentSession, currentSession.query);
    if (!base) {
      replaceSession({ ...currentSession, error: {
        code: "base-not-candidate",
        message: presentation?.text(
          "canvas.coordinateConversion.error.baseRequired",
          "基準点を選択するか、参照名を入力してください。"
        ) ?? "基準点を選択するか、参照名を入力してください。"
      } });
      return false;
    }
    const plan = planCoordinatePointConversion({
      snapshot: { document: current.document, evaluation: current.evaluation },
      targetIds: currentSession.targetIds,
      base,
      mode: currentSession.mode,
      sourceOrigin:currentSession.origin==="source"
    });
    const applied = applyCoordinatePointConversionPlan(plan, {
      document: current.document,
      evaluation: current.evaluation
    });
    const operationId = nextOperationIdRef.current++;
    if (applied.status === "rejected") {
      replaceSession({ ...currentSession, error: applied.reason });
      api.postMessage({
        type: "coordinatePointConversionResult",
        requestId: currentSession.requestId,
        operationId,
        documentUri: currentSession.documentUri,
        documentVersion: currentSession.documentVersion,
        origin: currentSession.origin,
        mode: currentSession.mode,
        status: "rejected",
        classification: applied.plan.classification,
        successfulTargetIds: applied.plan.successfulTargetIds,
        successfulTargetCount: applied.plan.successfulTargetCount,
        skippedTargets: applied.plan.skippedTargets,
        skippedTargetCount: applied.plan.skippedTargetCount
      });
      return false;
    }
    if (applied.status === "noop") {
      api.postMessage({
        type: "coordinatePointConversionResult",
        requestId: currentSession.requestId,
        operationId,
        documentUri: currentSession.documentUri,
        documentVersion: currentSession.documentVersion,
        origin: currentSession.origin,
        mode: currentSession.mode,
        status: "noop",
        classification: applied.plan.classification,
        successfulTargetIds: applied.plan.successfulTargetIds,
        successfulTargetCount: applied.plan.successfulTargetCount,
        skippedTargets: applied.plan.skippedTargets,
        skippedTargetCount: applied.plan.skippedTargetCount
      });
      replaceSession(null);
      return false;
    }
    if (currentSession.origin === "canvas" && !canvasSelectionIsCurrent(activeCanvasGeneration.current)) {
      invalidate(undefined);
      return false;
    }
    const committed = useCadDocumentStore.getState().commitLineSplices(applied.plan.splices);
    if (committed.status !== "applied") {
      replaceSession({ ...currentSession, error: emptyReason(
        presentation?.text(
          "canvas.coordinateConversion.error.applyFailed",
          "変換結果をSource Editorへ反映できませんでした。"
        ) ?? "変換結果をSource Editorへ反映できませんでした。"
      ) });
      return false;
    }
    // The speculative edit may preserve authored IDs. Selection still
    // belongs to the authoritative post-edit frame, not to the pending one.
    useCadUiStore.getState().clearElementSelection();
    pendingOperationRef.current = { operationId, session: currentSession, plan: applied.plan };
    replaceSession(null);
    if(applied.plan.sourceBaseReference)postCanvasCommit(operationId,currentSession.requestId,applied.plan.sourceBaseReference);
    else postCanvasCommit(operationId,currentSession.requestId);
    return true;
  }, [api, canvasSelectionIsCurrent, currentAuthorityFor, currentContextFor, invalidate, postCanvasCommit, presentation, replaceSession]);

  const selectBase = useCallback((key: string) => {
    const current = sessionRef.current;
    if (!current) return;
    const next = selectCoordinatePointConversionBase(current, key);
    replaceSession(next);
  }, [replaceSession]);

  const cancel = useCallback(() => {
    const current = sessionRef.current;
    pendingStartRef.current = null;
    pendingSourceAdmission.current = null;
    replaceSession(null);
    if (!current) return;
    api?.postMessage({
      type: "coordinatePointConversionResult",
      requestId: current.requestId,
      operationId: 0,
      documentUri: current.documentUri,
      documentVersion: current.documentVersion,
      origin: current.origin,
      mode: current.mode,
      status: "canceled",
      classification: "all-skipped",
      successfulTargetIds: [],
      successfulTargetCount: 0,
      skippedTargets: [],
      skippedTargetCount: 0
    });
  }, [api, replaceSession]);

  const startPick = useCallback(() => {
    if (!sessionRef.current) return;
    const activePointPickTarget = coordinatePointConversionPickTarget();
    useCadUiStore.setState({
      activePointPickTarget,
      activeNumericReferencePickTarget: null,
      activeLinePickTarget: null,
      activePickModeSession: pickModeSessionForTarget("point", activePointPickTarget),
      activePickCursor: null
    });
  }, []);

  return { session, canvasBasePick, setQuery, selectBase, startPick, confirm, cancel };
};
