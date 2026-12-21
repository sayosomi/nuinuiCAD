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
  useLayoutEffect(() => { latest.current = options; }, [options]);

  const replace = useCallback((next: Session | null) => {
    active.current = next;
    if (!next) fillProof.current = undefined;
    setSession(next);
  }, []);
  const post = useCallback((ticket: GeometryReferenceRetargetCanvasTicket,
    result: { status: "started" | "canceled" | "stale" } | { status: "confirmed"; candidateIndex: number }) => {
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
      post(data, { status: "started" });
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [choicesFor, frameFor, post, replace]);

  const failIfCurrent = useCallback(() => {
    const current = active.current;
    if (!current) return null;
    const frame = frameFor(current.request);
    if (frame?.compiled === current.frame.compiled && frame.evaluation === current.frame.evaluation) return current;
    post(current.request, { status: "stale" });
    replace(null);
    return null;
  }, [frameFor, post, replace]);
  useLayoutEffect(() => { failIfCurrent(); });

  const setHover = useCallback((hover: ReferencePickHover | null) => {
    const current = failIfCurrent();
    if (current) replace(setVscodeReferencePickCanvasHover(current, hover));
  }, [failIfCurrent, replace]);
  const select = useCallback((selection: ReferencePickHover | null, paintedFillIsCurrent?: () => boolean) => {
    const current = failIfCurrent();
    if (!current) return;
    fillProof.current = paintedFillIsCurrent;
    replace(selectVscodeReferencePickCanvasDraft(current, selection));
  }, [failIfCurrent, replace]);
  const confirm = useCallback(() => {
    const current = failIfCurrent();
    if (!current) return;
    const [reference] = current.draft.draftReferences;
    const candidateIndex = reference && current.candidateIndexByReference.get(referencePickDraftKey(reference));
    if (candidateIndex === undefined || fillProof.current?.() === false) return;
    if (choicesFor(current.frame, current.request).some(row => row.proof.candidateIndex === candidateIndex)) {
      post(current.request, { status: "confirmed", candidateIndex });
      replace(null);
    }
  }, [choicesFor, failIfCurrent, post, replace]);

  return { session, setHover, select, confirm, cancel };
};
