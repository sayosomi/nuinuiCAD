import type { VscodeCanvasStaleRustIdentity } from "./protocol";
import type { CanvasReferenceCopyLeaf } from "./canvasReferenceCopy";

/** The Webview retires the generation before publishing a replacement proof. */
export type CanvasReferenceCopyIdentity = {
  generation: number;
  incarnationId: string;
  documentVersion: number;
  hostDocumentUri: string;
  normalizedSource: string;
  runtimeElementId: string;
  staleGraph?: VscodeCanvasStaleRustIdentity & {
    evaluationRequestId: number;
    sourceDocumentId: string;
    sourceStatementId: string;
    instancePath: readonly string[];
  };
  localGraph?: { graphRevision: number; sourceRevision: number };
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

export type CanvasReferenceCopyFromWebview =
  | { type: "canvasReferenceCopyProof"; generation: number; incarnationId: string; identity: null }
  | {
      type: "canvasReferenceCopyProof";
      generation: number;
      incarnationId: string;
      identity: CanvasReferenceCopyIdentity;
      /** Local proof only. Imported graph leaves must be computed by the Host. */
      localLeaves?: readonly CanvasReferenceCopyLeaf[];
    }
  | { type: "canvasReferenceCopyLeaf"; requestId: number; generation: number; leafKey: string }
  | { type: "canvasReferenceCopyConfirmed"; requestId: number; generation: number; leafKey: string }
  | { type: "canvasReferenceCopyCancel"; requestId: number; generation: number };

export type CanvasReferenceCopyToWebview =
  | { type: "canvasReferenceCopyProofResult"; generation: number; leaves: readonly CanvasReferenceCopyLeaf[]; unverified?: true }
  | { type: "canvasReferenceCopyOpen"; requestId: number; generation: number }
  | { type: "canvasReferenceCopyConfirm"; requestId: number; generation: number; leafKey: string }
  | { type: "canvasReferenceCopyFinish"; requestId: number; generation: number };
