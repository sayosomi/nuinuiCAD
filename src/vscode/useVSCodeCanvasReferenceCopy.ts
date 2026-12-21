import { shallow } from "zustand/shallow";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { CANVAS_POPUP_MARGIN_PX } from "../components/canvasPopupPlacement";
import type { ViewportSize } from "../components/canvasViewport";
import { isEditableFocusTarget } from "./webviewEditableFocus";
import type { CanvasReferenceCopyLeaf } from "./canvasReferenceCopy";
import { isCanonicalReferencePickReference, referencePickReferenceKey } from "./referencePickProtocol";
import { CANVAS_REFERENCE_COPY_ARRAY_KEY, MAX_STALE_REFERENCE_COPY_CANDIDATES, type CanvasReferenceCopyBatchPresentation, type CanvasReferenceCopyFromWebview, type CanvasReferenceCopyIdentity, type CanvasReferenceCopyToWebview } from "./canvasReferenceCopyProtocol";

export type CanvasReferenceCopyPreparation = {
  identity: Omit<CanvasReferenceCopyIdentity, "generation">;
  /** renderer-only selection ID; never serialized into the Host proof */
  presentationElementId?: string;
  localLeaves?: readonly CanvasReferenceCopyLeaf[];
  hiddenLayerIds: ReadonlySet<string>;
  /** Renderer-only identity for the displayed Layer state. */
  layerView?: object;
  batch?: readonly CanvasReferenceCopyPreparation[];
  displayName?: string;
  localUnsupported?: true;
  generatedVisibilityToken?: object;
  /** Local selection lifetime for a verified ordinary graph proof. */
  ordinarySelectionEpoch?: number;
  localPrivateModule?: true;
  graphPrivateTemplateId?: string;
};

// Object churn during a render is not a new verified generated occurrence.
// Keep this comparison narrow: only current graph-generated single selections,
// including a private template's exact refusal proof. Never retain batch,
// local, stale, or unverified proofs.
export const sameLiveGeneratedCopyAuthority = (
  left: CanvasReferenceCopyPreparation, right: CanvasReferenceCopyPreparation
): boolean => {
  const { graph: leftGraph, generated: leftGenerated, ...leftIdentity } = left.identity;
  const { graph: rightGraph, generated: rightGenerated, ...rightIdentity } = right.identity;
  if (!leftGraph || !rightGraph ||
    left.batch || right.batch || left.identity.staleGraph || right.identity.staleGraph ||
    left.identity.localGraph || right.identity.localGraph || left.localLeaves || right.localLeaves ||
    !left.generatedVisibilityToken || left.generatedVisibilityToken !== right.generatedVisibilityToken ||
    left.localPrivateModule !== right.localPrivateModule || left.localUnsupported !== right.localUnsupported ||
    left.graphPrivateTemplateId !== right.graphPrivateTemplateId || left.displayName !== right.displayName ||
    left.layerView !== right.layerView || !shallow(left.hiddenLayerIds, right.hiddenLayerIds) || !shallow(leftIdentity, rightIdentity)) return false;
  const { instancePath: leftInstancePath, ...leftGraphKey } = leftGraph;
  const { instancePath: rightInstancePath, ...rightGraphKey } = rightGraph;
  if (!shallow(leftGraphKey, rightGraphKey) || !shallow(leftInstancePath, rightInstancePath)) return false;
  if (!leftGenerated || !rightGenerated) {
    return !leftGenerated && !rightGenerated && Boolean(left.graphPrivateTemplateId) &&
      left.presentationElementId === right.presentationElementId;
  }
  const { occurrencePath: leftOccurrencePath, ...leftGeneratedKey } = leftGenerated;
  const { occurrencePath: rightOccurrencePath, ...rightGeneratedKey } = rightGenerated;
  return shallow(leftGeneratedKey, rightGeneratedKey) && leftOccurrencePath.length === rightOccurrencePath.length &&
    leftOccurrencePath.every((step, i) => shallow(step, rightOccurrencePath[i]));
};

/** Equal ordinary graph wrappers do not start a new selection lifetime. */
const sameLiveOrdinaryCopyAuthority = (
  left: CanvasReferenceCopyPreparation, right: CanvasReferenceCopyPreparation
): boolean => {
  const { graph: leftGraph, ...leftIdentity } = left.identity;
  const { graph: rightGraph, ...rightIdentity } = right.identity;
  const ordinary = (value: CanvasReferenceCopyPreparation) => value.ordinarySelectionEpoch !== undefined &&
    !value.batch && !value.generatedVisibilityToken && !value.localLeaves && !value.displayName &&
    !value.localUnsupported && !value.localPrivateModule && !value.graphPrivateTemplateId &&
    value.presentationElementId === undefined && !value.identity.generated && !value.identity.staleGraph &&
    !value.identity.localGraph && !value.identity.localExample && value.identity.batchSelectionGeneration === undefined;
  if (!leftGraph || !rightGraph || !ordinary(left) || !ordinary(right) ||
      left.ordinarySelectionEpoch !== right.ordinarySelectionEpoch ||
      left.layerView !== right.layerView || !shallow(left.hiddenLayerIds, right.hiddenLayerIds) ||
      !shallow(leftIdentity, rightIdentity)) return false;
  const { instancePath: leftInstancePath, ...leftGraphKey } = leftGraph;
  const { instancePath: rightInstancePath, ...rightGraphKey } = rightGraph;
  return shallow(leftGraphKey, rightGraphKey) && shallow(leftInstancePath, rightInstancePath);
};

export const sameRetainableCopyAuthority = (left: CanvasReferenceCopyPreparation, right: CanvasReferenceCopyPreparation) =>
  sameLiveGeneratedCopyAuthority(left, right) || sameLiveOrdinaryCopyAuthority(left, right);

export const canvasReferenceCopyPopupFits = (viewport: ViewportSize, top: number, batch?: true): boolean => {
  const width = viewport.width - 2 * CANVAS_POPUP_MARGIN_PX;
  const height = viewport.height - top - 2 * CANVAS_POPUP_MARGIN_PX;
  // An array needs room for its padded affordance and a readable row even
  // when the rest of the candidate requires scrolling.
  return batch ? width >= 40 && height >= 44 : width > 0 && height > 0;
};

/** Check measured, rendered content rather than treating viewport margins as
 * proof that the opening of the array is visible below a wrapping heading. */
export const canvasReferenceArrayPreviewIsReadable = (owner: HTMLElement, firstLine: boolean): boolean => {
  const popup = owner.querySelector<HTMLElement>('[data-canvas-reference-array] [data-canvas-popup-bounded="true"]');
  const label = popup?.querySelector<HTMLElement>('[role="treeitem"][aria-selected="true"] > strong');
  if (!popup || !label) return false;
  const popupStyle = window.getComputedStyle(popup);
  if (popupStyle.visibility === "hidden" || popupStyle.display === "none") return false;
  const labelStyle = window.getComputedStyle(label);
  const fontSize = Number.parseFloat(labelStyle.fontSize) || 14;
  const lineHeight = Number.parseFloat(labelStyle.lineHeight) || fontSize * 1.2;
  const clip = popup.getBoundingClientRect();
  const text = label.getBoundingClientRect();
  const top = clip.top + popup.clientTop;
  const bottom = top + popup.clientHeight;
  const left = clip.left + popup.clientLeft;
  const right = left + popup.clientWidth;
  if (Math.min(text.right, right) - Math.max(text.left, left) < fontSize * 1.5) return false;
  return firstLine
    ? text.top >= top - 1 && text.top + lineHeight <= bottom + 1 && text.height >= lineHeight - 1
    : Math.min(text.bottom, bottom) - Math.max(text.top, top) >= lineHeight - 1;
};

type Proof = CanvasReferenceCopyPreparation & {
  generation: number;
  leaves: readonly CanvasReferenceCopyLeaf[];
  privateModule?: true;
};
type CopyRequest = {
  proof: Proof;
  id: number;
  chosen?: string;
  batchPresentation?: CanvasReferenceCopyBatchPresentation;
};

/** The local Host echoes the prepared leaves; it does not establish their
 * semantic identity. Treat that echo as acknowledgement, never authority. */
const matchesLocalGeneratedLeaves = (
  prepared: readonly CanvasReferenceCopyLeaf[],
  returned: readonly CanvasReferenceCopyLeaf[],
  ordinal: number
): boolean => {
  if (!prepared.length || !Array.isArray(returned) || prepared.length !== returned.length) return false;
  const expected = new Map(prepared.map(leaf => [leaf.key, leaf]));
  if (expected.size !== prepared.length) return false;
  for (const leaf of returned) {
    if (!leaf || !isCanonicalReferencePickReference(leaf.reference) ||
        leaf.reference.occurrenceIndex !== ordinal) return false;
    const original = expected.get(leaf.key);
    if (!original || original.kind !== leaf.kind || original.optionKey !== leaf.optionKey ||
        original.sourceText !== leaf.sourceText ||
        referencePickReferenceKey(original.reference) !== referencePickReferenceKey(leaf.reference) ||
        (original.kind === "numericProperty" && (leaf.kind !== "numericProperty" || original.property !== leaf.property))) return false;
    expected.delete(leaf.key);
  }
  return expected.size === 0;
};

/** Keeps one exact-generation availability proof apart from the single-use popup request. */
export const useVSCodeCanvasReferenceCopy = ({
  preparation, collectBatch, incarnationId, post, isCurrent, popupFits
}: {
  preparation: CanvasReferenceCopyPreparation | null;
  incarnationId: string | null | undefined;
  collectBatch: (generation: number, count: number, incarnationId: string) => CanvasReferenceCopyPreparation | null;
  post?: (message: CanvasReferenceCopyFromWebview) => void;
  isCurrent: (preparation: CanvasReferenceCopyPreparation) => boolean;
  popupFits: (batch?: true, requireRenderedPreview?: true) => boolean;
}) => {
  const generation = useRef(0);
  const proofRef = useRef<Proof | null>(null);
  const requestRef = useRef<CopyRequest | null>(null);
  const staleCandidates = useRef<{
    generation: number; incarnationId: string; ids: readonly string[];
    complete: (ids: readonly string[] | null) => void;
  } | null>(null);
  // Request IDs increase within the current Canvas transport. Retirement
  // clears live state, not the replay fence. A Finish may overtake Collect.
  const lastBatchRequest = useRef<{ incarnationId: string; id: number } | null>(null);
  const advanceBatchRequest = useCallback((id: number, targetIncarnationId: string): boolean => {
    if (!incarnationId || targetIncarnationId !== incarnationId || !Number.isSafeInteger(id) || id < 1) return false;
    const previous = lastBatchRequest.current;
    if (previous?.incarnationId === incarnationId && id <= previous.id) return false;
    lastBatchRequest.current = { incarnationId, id };
    return true;
  }, [incarnationId]);
  const [available, setAvailable] = useState<Proof | null>(null);
  const [popup, setPopup] = useState<CopyRequest | null>(null);
  const [refused, setRefused] = useState<Proof | null>(null);

  const stop = useCallback((notify: boolean) => {
    const request = requestRef.current;
    if (!request) return;
    requestRef.current = null;
    if (request.proof.batch && proofRef.current === request.proof) proofRef.current = null;
    setPopup(null);
    if (notify) post?.({
      type: "canvasReferenceCopyCancel", requestId: request.id, generation: request.proof.generation
    });
  }, [post]);
  const cancel = useCallback(() => stop(true), [stop]);

  const retire = useCallback(() => {
    staleCandidates.current = null;
    const previous = proofRef.current;
    if (!previous) return;
    proofRef.current = null;
    cancel();
    setAvailable(null);
    setRefused(null);
    if (!previous.batch) post?.({ type: "canvasReferenceCopyProof", generation: ++generation.current, incarnationId: previous.identity.incarnationId, identity: null });
  }, [cancel, post]);

  const probeStaleCandidates = useCallback((
    preparations: readonly CanvasReferenceCopyPreparation[], complete: (ids: readonly string[]) => void
  ) => {
    retire();
    if (!post || !incarnationId || preparations.length === 0 ||
        !preparations.every(item => item.identity.staleGraph && item.identity.incarnationId === incarnationId)) {
      complete([]);
      return;
    }
    const normalizedSource = preparations[0]!.identity.normalizedSource;
    const ids = preparations.map(item => item.identity.runtimeElementId);
    if (new Set(ids).size !== ids.length || preparations.some(item => item.identity.normalizedSource !== normalizedSource)) {
      complete([]);
      return;
    }
    const proven: string[] = [];
    const nextChunk = (offset: number) => {
      const chunk = preparations.slice(offset, offset + MAX_STALE_REFERENCE_COPY_CANDIDATES);
      const next = ++generation.current;
      staleCandidates.current = {
        generation: next, incarnationId, ids: ids.slice(offset, offset + chunk.length),
        complete: eligible => {
          if (!eligible) { complete([]); return; }
          proven.push(...eligible);
          const nextOffset = offset + chunk.length;
          if (nextOffset === preparations.length) complete(proven);
          else nextChunk(nextOffset);
        }
      };
      post({ type: "canvasReferenceCopyStaleCandidates", generation: next, incarnationId, normalizedSource,
        identities: chunk.map(({ identity }) => ({
          generation: next, incarnationId: identity.incarnationId, hostDocumentUri: identity.hostDocumentUri,
          documentVersion: identity.documentVersion, runtimeElementId: identity.runtimeElementId, staleGraph: identity.staleGraph
        })) });
    };
    nextChunk(0);
  }, [incarnationId, post, retire]);
  // Unmount or a changed transport always retires. In-place render updates
  // retain only a still-current, equivalent verified graph proof.
  useLayoutEffect(() => retire, [retire]);
  useLayoutEffect(() => {
    const previous = proofRef.current;
    if (previous && (!preparation || !sameRetainableCopyAuthority(previous, preparation) || !isCurrent(previous))) retire();
  }, [isCurrent, preparation, retire]);
  useEffect(() => {
    if (!post || !preparation) return;
    let disposed = false;
    // The owning App publishes its render/transport authorities in its own
    // effects. Do not ask for proof until that same commit has settled.
    queueMicrotask(() => {
      if (disposed || !isCurrent(preparation)) return;
      const previous = proofRef.current;
      if (previous && sameRetainableCopyAuthority(previous, preparation) && isCurrent(previous)) return;
      const next = ++generation.current;
      proofRef.current = { ...preparation, generation: next, leaves: [] };
      post({
        type: "canvasReferenceCopyProof",
        generation: next,
        incarnationId: preparation.identity.incarnationId,
        identity: { ...preparation.identity, generation: next },
        localLeaves: preparation.localLeaves,
        ...(preparation.localPrivateModule ? { localPrivateModule: true } : {}),
        ...(preparation.graphPrivateTemplateId ? { graphPrivateTemplateId: preparation.graphPrivateTemplateId } : {})
      });
    });
    return () => { disposed = true; };
  }, [isCurrent, post, preparation]);

  const choose = useCallback((leafKey: string) => {
    const request = requestRef.current;
    if (!request || request.chosen) return;
    const proof = proofRef.current;
    if (request.proof !== proof || !isCurrent(proof) || isEditableFocusTarget(document.activeElement)) { cancel(); return; }
    if (proof.batch ? leafKey !== CANVAS_REFERENCE_COPY_ARRAY_KEY || !request.batchPresentation :
        !proof.leaves.some(leaf => leaf.key === leafKey)) return;
    if (request.batchPresentation?.kind === "preview" && !popupFits(true, true)) { cancel(); return; }
    request.chosen = leafKey;
    post?.({
      type: "canvasReferenceCopyLeaf", requestId: request.id, generation: proof.generation, leafKey
    });
  }, [cancel, isCurrent, popupFits, post]);

  const receive = useCallback((message: CanvasReferenceCopyToWebview): void => {
    if (message.type === "canvasReferenceCopyStaleCandidatesResult") {
      const pending = staleCandidates.current;
      if (!pending || pending.generation !== message.generation || pending.incarnationId !== message.incarnationId ||
          pending.incarnationId !== incarnationId || !Array.isArray(message.eligibleIds) ||
          message.eligibleIds.length > pending.ids.length) return;
      staleCandidates.current = null;
      const eligible = new Set(message.eligibleIds);
      const ordered = pending.ids.filter(id => eligible.has(id));
      if (ordered.length !== message.eligibleIds.length || ordered.some((id, index) => id !== message.eligibleIds[index])) {
        pending.complete(null);
        return;
      }
      pending.complete(ordered);
      return;
    }
    if (message.type === "canvasReferenceCopyCollectBatch") {
      if (!advanceBatchRequest(message.requestId, message.incarnationId)) return;
      if (!post || requestRef.current || isEditableFocusTarget(document.activeElement)) {
        post?.({ type: "canvasReferenceCopyCancel", requestId: message.requestId, generation: message.generation });
        return;
      }
      const prepared = collectBatch(message.generation, message.count, message.incarnationId);
      if (!prepared?.batch || !isCurrent(prepared)) {
        post({ type: "canvasReferenceCopyCancel", requestId: message.requestId, generation: message.generation });
        return;
      }
      const proof = { ...prepared, generation: message.generation, leaves: [] };
      proofRef.current = proof;
      requestRef.current = { id: message.requestId, proof };
      post({
        type: "canvasReferenceCopyBatchProof", requestId: message.requestId, generation: message.generation,
        incarnationId: message.incarnationId,
        members: prepared.batch.map(member => ({
          identity: { ...member.identity, generation: message.generation },
          localLeaves: member.localLeaves,
          ...(member.displayName ? { displayName: member.displayName } : {}),
          ...(member.localUnsupported ? { localUnsupported: true } : {}),
          ...(member.localPrivateModule ? { localPrivateModule: true } : {}),
          ...(member.graphPrivateTemplateId ? { graphPrivateTemplateId: member.graphPrivateTemplateId } : {})
        }))
      });
      return;
    }
    const proof = proofRef.current;
    if (message.type === "canvasReferenceCopyFinish") {
      if (message.batchIncarnationId !== undefined) {
        if (message.batchIncarnationId !== incarnationId) return;
        advanceBatchRequest(message.requestId, message.batchIncarnationId);
      }
      const request = requestRef.current;
      if (request?.id === message.requestId && request.proof.generation === message.generation &&
          (request.proof.batch ? message.batchIncarnationId === request.proof.identity.incarnationId :
            message.batchIncarnationId === undefined)) stop(false);
      return;
    }
    const reject = (requestId: number) => post?.({
      type: "canvasReferenceCopyCancel", requestId, generation: message.generation
    });
    if (!proof || proof.generation !== message.generation || !isCurrent(proof)) {
      if (message.type !== "canvasReferenceCopyProofResult") reject(message.requestId);
      return;
    }
    if (message.type === "canvasReferenceCopyProofResult") {
      if (proof.batch) return;
      if (proof.leaves.length || proof.privateModule) return;
      if (message.privateModule === true && !proof.identity.staleGraph && !message.leaves.length) {
        proof.privateModule = true;
        return;
      }
      const generated = proof.identity.generated;
      if (generated && !proof.identity.graph) {
        const localLeaves = proof.localLeaves;
        if (!localLeaves || message.unverified === true ||
            !matchesLocalGeneratedLeaves(localLeaves, message.leaves, generated.ordinal)) {
          // A native availability advertisement may already exist for this
          // generation. Retire it instead of leaving a command or popup live.
          retire();
          return;
        }
        proof.leaves = localLeaves;
      } else {
        if (!message.leaves.length || Boolean(proof.identity.staleGraph) !== (message.unverified === true)) {
          if (proof.identity.staleGraph) setRefused(proof);
          return;
        }
        proof.leaves = message.leaves;
      }
      setRefused(null);
      setAvailable(proof);
    } else if (message.type === "canvasReferenceCopyOpen") {
      const pending = requestRef.current;
      const requiresChoice = proof.leaves.length > 1 || Boolean(proof.leaves[0]?.moduleDefinitionScope || proof.leaves[0]?.exampleTailScope);
      if (proof.batch && pending?.id === message.requestId && pending.proof === proof && pending.batchPresentation) return;
      if (isEditableFocusTarget(document.activeElement) ||
          (proof.batch ? !pending || pending.id !== message.requestId || pending.proof !== proof || pending.chosen !== undefined : Boolean(pending)) ||
          Boolean(message.batch) !== Boolean(proof.batch) ||
          (!proof.batch && (!proof.leaves.length || (requiresChoice && !popupFits())))) {
        reject(message.requestId);
        return;
      }
      const request = pending ?? { proof, id: message.requestId };
      const presentation = message.batchPresentation;
      if (proof.batch) {
        if (!presentation || presentation.incarnationId !== proof.identity.incarnationId ||
            presentation.count !== proof.batch.length || presentation.count < 2 ||
            (presentation.kind !== "refusal" && (presentation.kind !== "preview" ||
              typeof presentation.text !== "string" || !/^\[[^\r\n]+\]$/.test(presentation.text) || !popupFits(true)))) {
          cancel();
          return;
        }
        const batchRequest = { ...request, batchPresentation: presentation };
        requestRef.current = batchRequest;
        if (presentation.kind === "refusal") choose(CANVAS_REFERENCE_COPY_ARRAY_KEY);
        else setPopup(batchRequest);
      } else {
        if (presentation !== undefined) { reject(message.requestId); return; }
        requestRef.current = request;
        if (!requiresChoice) choose(proof.leaves[0]!.key);
        else setPopup(request);
      }
    } else {
      const request = requestRef.current;
      if (isEditableFocusTarget(document.activeElement) || !request || request.proof !== proof || request.id !== message.requestId ||
        request.chosen !== message.leafKey || (proof.batch
          ? message.leafKey !== CANVAS_REFERENCE_COPY_ARRAY_KEY : !proof.leaves.some(leaf => leaf.key === message.leafKey))) {
        reject(message.requestId);
        return;
      }
      if (request.batchPresentation?.kind === "preview" && !popupFits(true, true)) { cancel(); return; }
      post?.({ ...message, type: "canvasReferenceCopyConfirmed" });
    }
  }, [advanceBatchRequest, cancel, choose, collectBatch, incarnationId, isCurrent, popupFits, post, retire, stop]);
  const hasCurrentPrivateRefusal = useCallback((generation: number): boolean => {
    const proof = proofRef.current;
    return Boolean(proof?.privateModule && proof.generation === generation && isCurrent(proof));
  }, [isCurrent]);
  const currentPreparation = useCallback(() => proofRef.current, []);
  return { available, popup, refused, currentPreparation, hasCurrentPrivateRefusal, receive, choose, cancel, retire, probeStaleCandidates };
};
