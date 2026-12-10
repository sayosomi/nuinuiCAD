import { CANVAS_REFERENCE_COPY_ARRAY_KEY, validCanvasReferenceCopyGeneratedIdentity } from "../../src/vscode/canvasReferenceCopyProtocol";
import type { CanvasReferenceCopyLeaf } from "../../src/vscode/canvasReferenceCopy";
import type {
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
import { writeCanonicalReferenceArrayToClipboard, writeCanonicalReferenceToClipboard } from "./referenceClipboard";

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
};

/** One proof and one invocation, owned by a single existing Canvas session. */
export const createCanvasReferenceCopyFeature = ({
  current,
  currentBatch = () => false,
  rejectBatch = () => undefined,
  active = () => true,
  checkGraph,
  post,
  availabilityChanged
}: {
  current: (identity: CanvasReferenceCopyIdentity) => boolean;
  currentBatch?: (identities: readonly CanvasReferenceCopyIdentity[]) => boolean;
  rejectBatch?: (rejections: readonly BatchRejection[]) => void;
  active?: () => boolean;
  checkGraph: (identity: CanvasReferenceCopyIdentity) => Promise<boolean>;
  post: (message: CanvasReferenceCopyToWebview) => Thenable<boolean>;
  availabilityChanged: () => void;
}) => {
  let proof: Proof | null = null;
  let privateRefusal: CanvasReferenceCopyIdentity | null = null;
  let invocation: Invocation | null = null;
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
  };

  const finish = (invocationToFinish = invocation): void => {
    if (retired || !invocationToFinish || invocationToFinish !== invocation) return;
    invocation = null;
    const { id: requestId, proof: { identity } } = invocationToFinish;
    void Promise.resolve(post({ type: "canvasReferenceCopyFinish", requestId, generation: identity.generation }))
      .catch(() => undefined);
  };
  const invalidate = (): void => {
    if (retired) return;
    proof = null;
    privateRefusal = null;
    finish();
    availabilityChanged();
  };
  const canPublish = (next: number): boolean => !retired && Number.isSafeInteger(next) && next > generation;
  const publish = (next: number, identity: CanvasReferenceCopyIdentity | null, leaves: readonly CanvasReferenceCopyLeaf[], privateModule = false): readonly CanvasReferenceCopyLeaf[] | null => {
    if (!canPublish(next)) return null;
    generation = next;
    finish();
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
  const publishBatch = (next: number, members: readonly BatchMember[]): boolean => {
    if (!canPublish(next)) return false;
    generation = next;
    finish();
    proof = null;
    privateRefusal = null;
    const identities = members.map(({ identity }) => identity);
    const first = identities[0];
    if (!first || identities.length < 2 ||
        new Set(identities.map(identity => identity.runtimeElementId)).size !== identities.length ||
        !identities.every(identity => identity.generation === next && !identity.staleGraph &&
          identity.incarnationId === first.incarnationId && identity.hostDocumentUri === first.hostDocumentUri &&
          identity.documentVersion === first.documentVersion && identity.normalizedSource === first.normalizedSource &&
          validCanvasReferenceCopyGeneratedIdentity(identity)) || !currentBatch(identities)) {
      availabilityChanged();
      return false;
    }
    const references: CanvasReferenceCopyLeaf["reference"][] = [];
    const rejections: BatchRejection[] = [];
    for (const { identity, displayName, leaves, refusal } of members) {
      const bodies = new Map(leaves.flatMap(leaf =>
        (leaf?.kind === "geometry" || leaf?.kind === "point") && isCanonicalReferencePickReference(leaf.reference) &&
        leaf.reference.pointKey === undefined && leaf.reference.occurrenceIndex === identity.generated?.ordinal &&
        leaf.key === JSON.stringify([referencePickReferenceKey(leaf.reference), null])
          ? [[leaf.key, leaf.reference] as const] : []));
      if (!refusal && bodies.size === 1) references.push(bodies.values().next().value!);
      else rejections.push({ identity, ...(displayName ? { displayName } : {}), reason: refusal ?? "unproven" });
    }
    proof = { identity: first, leaves: new Map(), batch: { identities, references, rejections } };
    availabilityChanged();
    return true;
  };
  const proofIsCurrent = (candidate: Proof): boolean =>
    candidate.batch ? currentBatch(candidate.batch.identities) : current(candidate.identity);
  const availableGeneration = (): number | undefined =>
    proof && proofIsCurrent(proof) ? proof.identity.generation : undefined;
  const batchAvailableGeneration = (): number | undefined => proof?.batch ? availableGeneration() : undefined;
  const privateRefusalGeneration = (): number | undefined =>
    privateRefusal && current(privateRefusal) ? privateRefusal.generation : undefined;
  const isCurrent = (request: Invocation): boolean =>
    !retired && invocation === request && proof === request.proof && active() && proofIsCurrent(request.proof);
  const awaitGraph = async (request: Invocation): Promise<boolean> => {
    try {
      const identities = request.proof.batch?.identities ?? [request.proof.identity];
      const validated = new Set<string>();
      for (const identity of identities) {
        const graphBound = identity.graph || identity.staleGraph || (identity.generated && identity.localGraph);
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
  const open = async (menuGeneration?: number): Promise<void> => {
    if (retired) return;
    const available = availableGeneration();
    if (!active() || available === undefined || !proof || invocation || writing ||
      (menuGeneration !== undefined && menuGeneration !== available)) return;
    const request: Invocation = { proof, id: nextId++, phase: "opening" };
    invocation = request;
    if (!await awaitGraph(request) || !isCurrent(request)) { finish(request); return; }
    request.phase = "choosing";
    try {
      if (!await post({ type: "canvasReferenceCopyOpen", requestId: request.id, generation: available, ...(request.proof.batch ? { batch: true as const } : {}) })) finish(request);
    } catch {
      finish(request);
    }
  };
  const receive = async (message: Exclude<CanvasReferenceCopyFromWebview, { type: "canvasReferenceCopyProof" | "canvasReferenceCopyBatchProof" }>): Promise<void> => {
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
    if (batch || request.proof.identity.staleGraph) {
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
      if (batch) {
        if (batch.rejections.length) rejectBatch(batch.rejections);
        else await writeCanonicalReferenceArrayToClipboard(batch.references);
      } else if (leaf) {
        await writeCanonicalReferenceToClipboard(leaf.reference, leaf.kind === "numericProperty" ? leaf.property : undefined);
      }
    } catch (error) {
      // The operation was already issued. Its failure belongs to the live
      // caller only; a retired Webview has no consumer and must not retry.
      if (!retired) throw error;
    } finally {
      writing = false;
      if (!retired) {
        void Promise.resolve(post({
          type: "canvasReferenceCopyFinish", requestId: request.id, generation: message.generation
        })).catch(() => undefined);
      }
    }
  };
  return { canPublish, publish, publishBatch, invalidate, retire, reset: () => { generation = -1; invalidate(); }, cancel: () => finish(), availableGeneration, batchAvailableGeneration, privateRefusalGeneration, open, receive };
};
