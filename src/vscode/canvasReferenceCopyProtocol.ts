import type { VscodeCanvasStaleRustIdentity } from "./protocol";
import type { GeneratedCanvasSelection } from "../model/generatedCanvasSelection";
import type { CanvasReferenceCopyLeaf } from "./canvasReferenceCopy";

export type CanvasReferenceCopyGeneratedIdentity = Pick<
  GeneratedCanvasSelection, "templateElementId" | "ordinal" | "occurrencePath"
> & {
  sourceStatementId: string;
  sourceDocumentId: string;
  evaluationRequestRevision: number;
  sourceRevision: number;
};

export const validCanvasReferenceCopyGeneratedIdentity = (identity: CanvasReferenceCopyIdentity): boolean => {
  const proof = identity.generated;
  if (proof === undefined) return true;
  return Boolean(proof && !identity.staleGraph && typeof proof.templateElementId === "string" &&
    proof.templateElementId && proof.templateElementId !== identity.runtimeElementId &&
    typeof proof.sourceStatementId === "string" && proof.sourceStatementId &&
    typeof proof.sourceDocumentId === "string" && proof.sourceDocumentId === identity.hostDocumentUri &&
    Number.isSafeInteger(proof.ordinal) && proof.ordinal >= 0 &&
    Number.isSafeInteger(proof.evaluationRequestRevision) && proof.evaluationRequestRevision >= 0 &&
    Number.isSafeInteger(proof.sourceRevision) && proof.sourceRevision >= 0 &&
    Array.isArray(proof.occurrencePath) && proof.occurrencePath.length &&
    proof.occurrencePath.every(step => step && typeof step.templateForGroupId === "string" &&
      step.templateForGroupId && Number.isSafeInteger(step.iterationIndex) && step.iterationIndex >= 0) &&
    (!identity.graph || (identity.graph.sourceDocumentId === proof.sourceDocumentId &&
      identity.graph.sourceStatementId === proof.sourceStatementId && Array.isArray(identity.graph.instancePath) &&
      identity.graph.instancePath.length === 0 && identity.graph.sourceRevision === proof.sourceRevision)));
};

/** Generated selection receipts must still refer to the actual renderer frame.
 * Host graph authority is checked separately; local Source uses its live revision. */
export const currentCanvasReferenceCopyGeneratedFrame = (
  identity: Pick<CanvasReferenceCopyIdentity, "generated" | "graph">,
  evaluationRequestRevision: number | null | undefined,
  sourceRevision: number
): boolean => !identity.generated || (
  identity.generated.evaluationRequestRevision === evaluationRequestRevision &&
  (identity.graph !== undefined || identity.generated.sourceRevision === sourceRevision)
);

/** The Webview retires the generation before publishing a replacement proof. */
export type CanvasReferenceCopyIdentity = {
  generation: number;
  incarnationId: string;
  documentVersion: number;
  hostDocumentUri: string;
  normalizedSource: string;
  runtimeElementId: string;
  batchSelectionGeneration?: number;
  generated?: CanvasReferenceCopyGeneratedIdentity;
  staleGraph?: VscodeCanvasStaleRustIdentity & {
    evaluationRequestId: number;
    sourceDocumentId: string;
    sourceStatementId: string;
    instancePath: readonly string[];
  };
  localGraph?: { graphRevision: number; sourceRevision: number };
  /** runtimeElementId is the exact Host-published Example occurrence, not a renderer ID. */
  localExample?: true;
  graph?: {
    rootDocumentId: string;
    graphRevision: number;
    sourceRevision: number;
    evaluationRequestId: number;
    instancePath: readonly string[];
    sourceDocumentId: string;
    sourceStatementId?: string;
  };
};

/** One command leaf for the ordered body-only clipboard write, never a source reference. */
export const CANVAS_REFERENCE_COPY_ARRAY_KEY = "canvas-reference-copy:body-array";

export type CanvasReferenceCopyBatchPresentation =
  | { kind: "preview"; incarnationId: string; count: number; text: string }
  | { kind: "refusal"; incarnationId: string; count: number };

export type CanvasReferenceCopyBatchRefusal = "private-module" | "unsupported" | "unproven";
export type CanvasReferenceCopyBatchMember = {
  displayName?: string;
  localUnsupported?: true;
  identity: CanvasReferenceCopyIdentity;
  localLeaves?: readonly CanvasReferenceCopyLeaf[];
  localPrivateModule?: true;
  graphPrivateTemplateId?: string;
};

/** A bounded click-local eligibility probe, never a copy invocation. */
export const MAX_STALE_REFERENCE_COPY_CANDIDATES = 24;
export type CanvasReferenceCopyFromWebview =
  | { type: "canvasReferenceCopyStaleCandidates"; generation: number; incarnationId: string; normalizedSource: string;
      identities: readonly Omit<CanvasReferenceCopyIdentity, "normalizedSource">[] }
  | { type: "canvasReferenceCopyBatchProof"; requestId: number; generation: number; incarnationId: string; members: readonly CanvasReferenceCopyBatchMember[] }
  | { type: "canvasReferenceCopyProof"; generation: number; incarnationId: string; identity: null }
  | {
      type: "canvasReferenceCopyProof";
      generation: number;
      incarnationId: string;
      identity: CanvasReferenceCopyIdentity;
      /** Local proof only. Imported graph leaves must be computed by the Host. */
      localLeaves?: readonly CanvasReferenceCopyLeaf[];
      /** Refusal evidence is never a copy leaf. Local ownership is proved by
       * the exact Webview frame; graph ownership is verified by the Host. */
      localPrivateModule?: true;
      graphPrivateTemplateId?: string;
    }
  | { type: "canvasReferenceCopyLeaf"; requestId: number; generation: number; leafKey: string }
  | { type: "canvasReferenceCopyConfirmed"; requestId: number; generation: number; leafKey: string }
  | { type: "canvasReferenceCopyCancel"; requestId: number; generation: number };

export type CanvasReferenceCopyToWebview =
  | { type: "canvasReferenceCopyStaleCandidatesResult"; generation: number; incarnationId: string; eligibleIds: readonly string[] }
  | { type: "canvasReferenceCopyCollectBatch"; requestId: number; generation: number; count: number; incarnationId: string }
  | { type: "canvasReferenceCopyProofResult"; generation: number; leaves: readonly CanvasReferenceCopyLeaf[]; unverified?: true; privateModule?: true }
  | ({ type: "canvasReferenceCopyOpen"; requestId: number; generation: number } & (
      { batch?: undefined; batchPresentation?: undefined } |
      { batch: true; batchPresentation: CanvasReferenceCopyBatchPresentation }
    ))
  | { type: "canvasReferenceCopyConfirm"; requestId: number; generation: number; leafKey: string }
  | { type: "canvasReferenceCopyFinish"; requestId: number; generation: number; batchIncarnationId?: string };
