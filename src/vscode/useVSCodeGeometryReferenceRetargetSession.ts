import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CompiledDslDocument } from "@nuinuicad/nui-language";
import type { CanvasLayerPresentation } from "../model/canvasLayerPresentation";
import type { ReferencePickCandidate } from "../model/referencePickCandidates";
import { referencePickDraftKey, startReferencePickSession, type ReferencePickHover } from "../model/referencePickSession";
import type { EvaluationResult } from "../types/geometry";
import { resolveGeometryRetargetCanvasCandidates } from "./geometryReferenceRetargetCanvasProof";
import type {
  ExtensionToVscodeMessage, GeometryReferenceRetargetCanvasResult, GeometryReferenceRetargetCanvasStart,
  GeometryReferenceRetargetCanvasTicket, VscodeWebviewApi
} from "./protocol";
import {
  selectVscodeReferencePickCanvasDraft, setVscodeReferencePickCanvasHover,
  type VscodeReferencePickCanvasSessionLike
} from "./referencePickCanvasSession";
import type { VscodeReferencePickAuthorityFor } from "./useVSCodeReferencePickSession";

type Frame = {
  compiled: CompiledDslDocument;
  evaluation: EvaluationResult;
  evaluationIsCurrent: boolean;
};

type Session = VscodeReferencePickCanvasSessionLike & {
  request: GeometryReferenceRetargetCanvasStart;
  frame: Frame;
  mode: "retarget";
  candidateIndexByReference: ReadonlyMap<string, number>;
};

const sameTicket = (a: GeometryReferenceRetargetCanvasTicket, b: GeometryReferenceRetargetCanvasTicket) =>
  a.requestId === b.requestId && a.documentUri === b.documentUri && a.documentVersion === b.documentVersion;

export const useVSCodeGeometryReferenceRetargetSession = (options: {
  api: VscodeWebviewApi | null;
  currentContextFor: () => Frame | null;
  currentAuthorityFor: VscodeReferencePickAuthorityFor;
  canvasLayerPresentation?: CanvasLayerPresentation;
  canStart: () => boolean;
  onBeforeStart: () => void;
}) => {
  const [session, setSession] = useState<Session | null>(null);
  const latest = useRef(options);
  const active = useRef<Session | null>(null);
  const fillProof = useRef<(() => boolean) | undefined>(undefined);
  const requestedConfirmation = useRef<number | null>(null);
  useLayoutEffect(() => { latest.current = options; }, [options]);

  const replace = useCallback((next: Session | null) => {
    active.current = next;
    if (!next) {
      fillProof.current = undefined;
      requestedConfirmation.current = null;
    }
    setSession(next);
  }, []);
  const post = useCallback((ticket: GeometryReferenceRetargetCanvasTicket,
    result: { status: "canceled" | "stale" } | { status: "started"; visibleCandidateIndexes: readonly number[] } |
      { status: "confirmationRequested"; candidateIndex: number } |
      { status: "confirmed"; candidateIndex: number; confirmationId: string }) => {
    const { requestId, documentUri, documentVersion } = ticket;
    const message: GeometryReferenceRetargetCanvasResult = {
      type: "geometryReferenceRetargetCanvasResult", requestId, documentUri, documentVersion,
      ...result
    };
    latest.current.api?.postMessage(message);
  }, []);
  const frameFor = useCallback((request: GeometryReferenceRetargetCanvasStart): Frame | null => {
    const { currentAuthorityFor, currentContextFor } = latest.current;
    const authority = currentAuthorityFor(request.documentVersion);
    const frame = currentContextFor();
    return authority?.documentVersion === request.documentVersion &&
      authority.hostDocumentUri === request.documentUri &&
      authority.normalizedSource === request.normalizedSource &&
      frame?.evaluationIsCurrent && frame.compiled.spans.sourceMap.source === request.normalizedSource
      ? frame : null;
  }, []);
  const choicesFor = useCallback((frame: Frame, request: GeometryReferenceRetargetCanvasStart) =>
    resolveGeometryRetargetCanvasCandidates({ ...frame, proofs: request.proofs,
      canvasLayerPresentation: latest.current.canvasLayerPresentation }), []);
  const frameStillCurrent = useCallback((current: Session) => {
    const frame = frameFor(current.request);
    return frame?.compiled === current.frame.compiled && frame.evaluation === current.frame.evaluation;
  }, [frameFor]);
  const checkedChoice = useCallback((current: Session): number | undefined => {
    const [reference] = current.draft.draftReferences;
    const candidateIndex = reference && current.candidateIndexByReference.get(referencePickDraftKey(reference));
    if (candidateIndex === undefined || fillProof.current?.() === false || !frameStillCurrent(current)) return undefined;
    return choicesFor(current.frame, current.request).some(row => row.proof.candidateIndex === candidateIndex)
      ? candidateIndex : undefined;
  }, [choicesFor, frameStillCurrent]);

  const cancel = useCallback(() => {
    if (!active.current) return;
    post(active.current.request, { status: "canceled" });
    replace(null);
  }, [post, replace]);

  useEffect(() => {
    const onMessage = ({ data }: MessageEvent<ExtensionToVscodeMessage>) => {
      if (data?.type === "geometryReferenceRetargetCanvasCancel") {
        if (active.current && sameTicket(data, active.current.request)) replace(null);
        return;
      }
      if (data?.type === "geometryReferenceRetargetCanvasCheckConfirmation") {
        const current = active.current;
        if (!current || !sameTicket(data, current.request)) return;
        if (requestedConfirmation.current !== data.candidateIndex || checkedChoice(current) !== data.candidateIndex) {
          post(data, { status: "stale" });
        } else {
          post(data, { status: "confirmed", candidateIndex: data.candidateIndex, confirmationId: data.confirmationId });
        }
        replace(null);
        return;
      }
      if (data?.type !== "geometryReferenceRetargetCanvasStart") return;
      if (active.current || !latest.current.canStart()) {
        post(data, { status: "stale" });
        return;
      }
      const frame = frameFor(data);
      if (!frame) {
        post(data, { status: "stale" });
        return;
      }
      const candidateIndexByReference = new Map<string, number>();
      const candidates: ReferencePickCandidate[] = [];
      for (const { proof, geometry } of choicesFor(frame, data)) {
        const reference = { base: proof.referencePath };
        const key = referencePickDraftKey(reference);
        if (candidateIndexByReference.has(key)) {
          post(data, { status: "stale" });
          return;
        }
        candidateIndexByReference.set(key, proof.candidateIndex);
        candidates.push({ elementId: geometry.elementId, actualGeometryInterface: proof.interfaceType,
          geometry, options: [geometry.kind === "point" ? {
            kind: "point", label: proof.referencePath, reference, point: geometry,
            anchor: { mode: "reference", pointId: geometry.elementId }
          } : { kind: "geometry", label: proof.referencePath, reference }] });
      }
      if (!candidates.length) {
        post(data, { status: "stale" });
        return;
      }
      latest.current.onBeforeStart();
      replace({ request: data, frame, mode: "retarget", target: null, candidates, candidateIndexByReference,
        draft: startReferencePickSession({ expectedGeometryInterface: "path", role: "geometry", multiplicity: "single" }) });
      post(data, { status: "started", visibleCandidateIndexes: [...candidateIndexByReference.values()] });
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [checkedChoice, choicesFor, frameFor, post, replace]);

  const failIfCurrent = useCallback(() => {
    const current = active.current;
    if (!current) return null;
    if (frameStillCurrent(current)) return current;
    post(current.request, { status: "stale" });
    replace(null);
    return null;
  }, [frameStillCurrent, post, replace]);
  useLayoutEffect(() => { failIfCurrent(); });

  const setHover = useCallback((hover: ReferencePickHover | null) => {
    const current = failIfCurrent();
    if (current) replace(setVscodeReferencePickCanvasHover(current, hover));
  }, [failIfCurrent, replace]);
  const select = useCallback((selection: ReferencePickHover | null, paintedFillIsCurrent?: () => boolean) => {
    const current = failIfCurrent();
    if (!current || requestedConfirmation.current !== null) return;
    fillProof.current = paintedFillIsCurrent;
    replace(selectVscodeReferencePickCanvasDraft(current, selection));
  }, [failIfCurrent, replace]);
  const confirm = useCallback(() => {
    const current = failIfCurrent();
    if (!current || requestedConfirmation.current !== null) return;
    const candidateIndex = checkedChoice(current);
    if (candidateIndex === undefined) return;
    // Retain the actual user's confirmation until the Host checks it against
    // this renderer's still-current frame. The catalogue is not a write proof.
    requestedConfirmation.current = candidateIndex;
    post(current.request, { status: "confirmationRequested", candidateIndex });
  }, [checkedChoice, failIfCurrent, post]);

  return { session, setHover, select, confirm, cancel };
};
