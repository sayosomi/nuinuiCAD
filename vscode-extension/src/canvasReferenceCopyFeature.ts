import { CANVAS_REFERENCE_COPY_ARRAY_KEY, validCanvasReferenceCopyGeneratedIdentity } from "../../src/vscode/canvasReferenceCopyProtocol";
import type { CanvasReferenceCopyLeaf } from "../../src/vscode/canvasReferenceCopy";
import type {
  CanvasReferenceCopyBatchPresentation,
  CanvasReferenceCopyBatchRefusal,
  CanvasReferenceCopyFromWebview,
  CanvasReferenceCopyIdentity,
  CanvasReferenceCopyToWebview
} from "../../src/vscode/canvasReferenceCopyProtocol";
import {
  isCanonicalReferencePickReference,
  referencePickReferenceKey
} from "../../src/vscode/referencePickProtocol";
import { isNumericComputedGeometryProperty } from "../../src/geometry/numericExpressions";
import { formatCanonicalReferenceArray, writeCanonicalReferenceArrayToClipboard, writeCanonicalReferenceToClipboard } from "./referenceClipboard";

type BatchMember = {
  identity: CanvasReferenceCopyIdentity;
  displayName?: string;
  leaves: readonly CanvasReferenceCopyLeaf[];
  refusal?: CanvasReferenceCopyBatchRefusal;
};
type BatchRejection = { identity: CanvasReferenceCopyIdentity; displayName?: string; reason: CanvasReferenceCopyBatchRefusal };

type Proof = {
  identity: CanvasReferenceCopyIdentity;
  leaves: ReadonlyMap<string, CanvasReferenceCopyLeaf>;
  batch?: {
    identities: readonly CanvasReferenceCopyIdentity[];
    references: readonly CanvasReferenceCopyLeaf["reference"][];
    rejections: readonly BatchRejection[];
  };
};
type Invocation = {
  proof: Proof;
  id: number;
  phase: "opening" | "choosing" | "checking" | "confirming" | "finalizing";
  leafKey?: string;
  previewText?: string;
};

/** One proof and one invocation, owned by a single existing Canvas session. */
export const createCanvasReferenceCopyFeature = ({
  current,
  currentBatch = () => false,
  currentBatchStamp = () => false,
  rejectBatch = () => undefined,
  active = () => true,
  checkGraph,
  post,
  availabilityChanged,
  stagedAuthoredGeometry
}: {
  current: (identity: CanvasReferenceCopyIdentity) => boolean;
  currentBatch?: (identities: readonly CanvasReferenceCopyIdentity[]) => boolean;
  currentBatchStamp?: (generation: number, count: number, incarnationId: string) => boolean;
  rejectBatch?: (rejections: readonly BatchRejection[]) => void;
  active?: () => boolean;
  checkGraph: (identity: CanvasReferenceCopyIdentity) => Promise<boolean>;
  post: (message: CanvasReferenceCopyToWebview) => Thenable<boolean>;
  availabilityChanged: () => void;
  /** Draft cutover: spell Source from the producer's current semantic proof. */
  stagedAuthoredGeometry?: true | ((identity: CanvasReferenceCopyIdentity) => true | undefined);
}) => {
  let proof: Proof | null = null;
  let privateRefusal: CanvasReferenceCopyIdentity | null = null;
  let invocation: Invocation | null = null;
  let pendingBatch: { id: number; generation: number; count: number; incarnationId: string } | null = null;
  let generation = -1;
  let nextId = 1;
  let writing = false;
  let retired = false;

  // Terminal disposal is not a live menu cancellation. In particular, an
  // already issued clipboard write can complete without addressing the panel.
  const retire = (): void => {
    retired = true;
    proof = null;
    privateRefusal = null;
    invocation = null;
    pendingBatch = null;
  };

  const notifyFinish = (requestId: number, generation: number, batchIncarnationId?: string): void => {
    void Promise.resolve(post({
      type: "canvasReferenceCopyFinish", requestId, generation,
      ...(batchIncarnationId ? { batchIncarnationId } : {})
    })).catch(() => undefined);
  };
  const finish = (invocationToFinish = invocation): void => {
    if (retired || !invocationToFinish || invocationToFinish !== invocation) return;
    invocation = null;
    const { id, proof: { identity, batch } } = invocationToFinish;
    notifyFinish(id, identity.generation, batch ? identity.incarnationId : undefined);
  };
  const cancel = (): void => {
    const pending = pendingBatch;
    pendingBatch = null;
    if (pending && !retired) {
      notifyFinish(pending.id, pending.generation, pending.incarnationId);
    }
    finish();
  };
  const invalidate = (): void => {
    if (retired) return;
    proof = null;
    privateRefusal = null;
    cancel();
    availabilityChanged();
  };
  const canPublish = (next: number): boolean => !retired && Number.isSafeInteger(next) && next > generation;
  const publish = (next: number, identity: CanvasReferenceCopyIdentity | null, leaves: readonly CanvasReferenceCopyLeaf[], privateModule = false): readonly CanvasReferenceCopyLeaf[] | null => {
    if (!canPublish(next)) return null;
    generation = next;
    cancel();
    proof = null;
    privateRefusal = null;
    if (identity?.generation === next && validCanvasReferenceCopyGeneratedIdentity(identity) && current(identity)) {
      const byKey = new Map<string, CanvasReferenceCopyLeaf>();
      for (const leaf of leaves) {
        if (!isCanonicalReferencePickReference(leaf.reference) ||
            leaf.reference.occurrenceIndex !== identity.generated?.ordinal) continue;
        if (leaf.kind !== "geometry" && leaf.kind !== "point" && leaf.kind !== "numericProperty") continue;
        const property = leaf.kind === "numericProperty" ? leaf.property : null;
        if (leaf.kind === "numericProperty" && (!isNumericComputedGeometryProperty(property) || leaf.reference.pointKey !== undefined)) continue;
        const key = JSON.stringify([referencePickReferenceKey(leaf.reference), property]);
        if (leaf.key === key) byKey.set(key, leaf);
      }
      if (byKey.size) proof = { identity, leaves: byKey };
      else if (privateModule && !identity.staleGraph) privateRefusal = identity;
    }
    availabilityChanged();
    return proof ? [...proof.leaves.values()] : [];
  };
  const requestBatch = async (stamp: { generation: number; count: number; incarnationId: string }): Promise<void> => {
    if (retired || !active() || pendingBatch || invocation || writing || stamp.count < 2 ||
        !currentBatchStamp(stamp.generation, stamp.count, stamp.incarnationId)) return;
    const pending = { ...stamp, id: nextId++ };
    pendingBatch = pending;
    try {
      if (await post({ type: "canvasReferenceCopyCollectBatch", ...stamp, requestId: pending.id })) return;
    } catch {
      // A transport failure must never initiate an automatic retry.
    }
    if (pendingBatch === pending) cancel();
  };
  const canReceiveBatch = (requestId: number, generation: number, incarnationId: string, count: number): boolean => {
    const pending = pendingBatch;
    return Boolean(!retired && active() && pending && pending.id === requestId && pending.generation === generation &&
      pending.incarnationId === incarnationId && pending.count === count &&
      currentBatchStamp(generation, count, incarnationId));
  };
  const publishBatch = async (requestId: number, next: number, members: readonly BatchMember[]): Promise<void> => {
    const pending = pendingBatch;
    if (!pending || !canReceiveBatch(requestId, next, pending.incarnationId, members.length)) return;
    const identities = members.map(({ identity }) => identity);
    const first = identities[0];
    if (!first || new Set(identities.map(identity => identity.runtimeElementId)).size !== identities.length ||
        !identities.every(identity => identity.generation === next && identity.batchSelectionGeneration === next && !identity.staleGraph &&
          identity.incarnationId === pending.incarnationId && identity.hostDocumentUri === first.hostDocumentUri &&
          identity.documentVersion === first.documentVersion && identity.normalizedSource === first.normalizedSource &&
          validCanvasReferenceCopyGeneratedIdentity(identity)) || !currentBatch(identities)) {
      cancel();
      return;
    }
    pendingBatch = null;
    const references: CanvasReferenceCopyLeaf["reference"][] = [];
    const rejections: BatchRejection[] = [];
    for (const { identity, displayName, leaves, refusal } of members) {
      const bodies = new Map(leaves.flatMap(leaf =>
        (leaf?.kind === "geometry" || leaf?.kind === "point") && !leaf.exampleTailScope && isCanonicalReferencePickReference(leaf.reference) &&
        leaf.reference.pointKey === undefined && leaf.reference.occurrenceIndex === identity.generated?.ordinal &&
        leaf.key === JSON.stringify([referencePickReferenceKey(leaf.reference), null])
          ? [[leaf.key, leaf.reference] as const] : []));
      if (!refusal && bodies.size === 1) references.push(bodies.values().next().value!);
      else rejections.push({ identity, ...(displayName ? { displayName } : {}), reason: refusal ?? "unproven" });
    }
    await start({ id: requestId, phase: "opening", proof: {
      identity: first, leaves: new Map(), batch: { identities, references, rejections }
    } });
  };
  const proofIsCurrent = (candidate: Proof): boolean =>
    candidate.batch ? currentBatch(candidate.batch.identities) : current(candidate.identity);
  const availableGeneration = (): number | undefined =>
    proof && proofIsCurrent(proof) ? proof.identity.generation : undefined;
  const privateRefusalGeneration = (): number | undefined =>
    privateRefusal && current(privateRefusal) ? privateRefusal.generation : undefined;
  const isCurrent = (request: Invocation): boolean =>
    !retired && invocation === request && (request.proof.batch || proof === request.proof) && active() && proofIsCurrent(request.proof);
  const awaitGraph = async (request: Invocation): Promise<boolean> => {
    try {
      const identities = request.proof.batch?.identities ?? [request.proof.identity];
      const validated = new Set<string>();
      const sourceScoped = !request.proof.batch &&
        [...request.proof.leaves.values()].some(leaf => leaf.moduleDefinitionScope || leaf.ownExampleCoordinate || leaf.exampleTailScope);
      for (const identity of identities) {
        const graphBound = identity.graph || identity.staleGraph || ((identity.generated || sourceScoped) && identity.localGraph);
        if (graphBound) {
          const key = JSON.stringify([identity.hostDocumentUri, identity.documentVersion,
            "rootDocumentId" in graphBound ? graphBound.rootDocumentId : null,
            "graphRevision" in graphBound ? graphBound.graphRevision : null,
            "sourceRevision" in graphBound ? graphBound.sourceRevision : null,
            "evaluationRequestId" in graphBound ? graphBound.evaluationRequestId : null]);
          if (!validated.has(key)) {
            if (!await checkGraph(identity) || !isCurrent(request)) return false;
            validated.add(key);
          }
        }
      }
      return isCurrent(request);
    } catch {
      return false;
    }
  };
  const authoredRolesFor = (identity: CanvasReferenceCopyIdentity): true | undefined =>
    typeof stagedAuthoredGeometry === "function" ? stagedAuthoredGeometry(identity) : stagedAuthoredGeometry;
  const start = async (request: Invocation): Promise<void> => {
    invocation = request;
    if (!await awaitGraph(request) || !isCurrent(request)) { finish(request); return; }
    request.phase = "choosing";
    try {
      const { batch, identity } = request.proof;
      const common = { type: "canvasReferenceCopyOpen" as const, requestId: request.id, generation: identity.generation };
      if (!batch) {
        if (!await post(common)) finish(request);
        return;
      }
      const stamp = { incarnationId: identity.incarnationId, count: batch.identities.length };
      const batchPresentation: CanvasReferenceCopyBatchPresentation = batch.rejections.length
        ? { ...stamp, kind: "refusal" }
        : { ...stamp, kind: "preview", text: formatCanonicalReferenceArray(batch.references, authoredRolesFor(identity)) };
      if (batchPresentation.kind === "preview") request.previewText = batchPresentation.text;
      if (!isCurrent(request) || !await post({ ...common, batch: true, batchPresentation })) finish(request);
    } catch {
      finish(request);
    }
  };
  const open = async (menuGeneration?: number): Promise<void> => {
    if (retired) return;
    const available = availableGeneration();
    if (!active() || available === undefined || !proof || pendingBatch || invocation || writing ||
      (menuGeneration !== undefined && menuGeneration !== available)) return;
    await start({ proof, id: nextId++, phase: "opening" });
  };
  const receive = async (message: Exclude<CanvasReferenceCopyFromWebview, { type: "canvasReferenceCopyProof" | "canvasReferenceCopyBatchProof" | "canvasReferenceCopyStaleCandidates" }>): Promise<void> => {
    if (message.type === "canvasReferenceCopyCancel" && pendingBatch?.id === message.requestId &&
        pendingBatch.generation === message.generation) {
      cancel();
      return;
    }
    const request = invocation;
    if (!request || message.requestId !== request.id || message.generation !== request.proof.identity.generation) return;
    if (message.type === "canvasReferenceCopyCancel" || !isCurrent(request)) { finish(request); return; }
    if (message.type === "canvasReferenceCopyLeaf") {
      if (request.phase !== "choosing" || (request.proof.batch
        ? message.leafKey !== CANVAS_REFERENCE_COPY_ARRAY_KEY : !request.proof.leaves.has(message.leafKey))) return;
      request.phase = "checking";
      request.leafKey = message.leafKey;
      if (!await awaitGraph(request) || !isCurrent(request)) { finish(request); return; }
      request.phase = "confirming";
      try {
        if (!await post({
          type: "canvasReferenceCopyConfirm", requestId: request.id, generation: message.generation, leafKey: message.leafKey
        })) finish(request);
      } catch {
        finish(request);
      }
      return;
    }
    if (request.phase !== "confirming" || request.leafKey !== message.leafKey) return;
    const leaf = request.proof.leaves.get(message.leafKey);
    const batch = request.proof.batch;
    if (!leaf && !batch) return;
    const { graph, localGraph, staleGraph } = request.proof.identity;
    // A same-file Module or Example can still depend on saved imports. Check
    // them again after the Webview confirms the selection generation.
    const localModule = graph && graph.sourceDocumentId === graph.rootDocumentId && graph.instancePath.length === 1;
    const sourceScoped = leaf?.ownExampleCoordinate || leaf?.moduleDefinitionScope || leaf?.exampleTailScope;
    if (batch || localModule || staleGraph || (sourceScoped && (graph || localGraph))) {
      // A replay of Confirmed cannot bypass the final asynchronous saved-source
      // fence, and a rejected stale proof may not reach the OS clipboard.
      request.phase = "finalizing";
      if (!await awaitGraph(request) || !isCurrent(request)) { finish(request); return; }
    }
    // Consume before starting the OS write. The final Webview confirmation
    // follows (never precedes) the asynchronous saved dependency check.
    invocation = null;
    writing = true;
    try {
      const authoredRoles = authoredRolesFor(request.proof.identity);
      if (batch) {
        if (batch.rejections.length) rejectBatch(batch.rejections);
        else if (request.previewText !== undefined &&
            formatCanonicalReferenceArray(batch.references, authoredRoles) === request.previewText) {
          await writeCanonicalReferenceArrayToClipboard(batch.references, authoredRoles);
        }
      } else if (leaf) {
        await writeCanonicalReferenceToClipboard(leaf.reference, leaf.kind === "numericProperty" ? leaf.property : undefined, authoredRoles);
      }
    } catch (error) {
      // The operation was already issued. Its failure belongs to the live
      // caller only; a retired Webview has no consumer and must not retry.
      if (!retired) throw error;
    } finally {
      writing = false;
      if (!retired) {
        notifyFinish(request.id, message.generation, batch ? request.proof.identity.incarnationId : undefined);
      }
    }
  };
  return { canPublish, publish, requestBatch, canReceiveBatch, publishBatch, invalidate, retire, reset: () => { generation = -1; invalidate(); }, cancel, availableGeneration, privateRefusalGeneration, open, receive };
};
