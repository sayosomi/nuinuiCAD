/** Canvas publishes only finished presentation rows, never an evaluator result
 * or an executable link. A Host-issued Source generation scopes each message. */
export type CanvasHoverSourceAuthority = {
  sourceGeneration: number;
  documentVersion: number;
  incarnationId: string;
};

export type CanvasHoverGraphIdentity = {
  graphRevision: number;
  sourceRevision: number;
  hostDocumentUri: string;
};

export type CanvasHoverEvaluationAuthority =
  | { kind: "local"; association?: CanvasHoverGraphIdentity }
  | { kind: "graph"; graph: CanvasHoverGraphIdentity; rustRequestId: number };

export type CanvasHoverStatus = "Inactive" | "Disabled" | "Hidden" | "Error" | "Warning";

export type CanvasHoverRow =
  | { kind: "value"; label: string; value: string }
  | { kind: "references"; label: string; references: { label: string; ownerKey?: string }[] };

export type CanvasHoverTarget = {
  ownerKey: string;
  statuses: CanvasHoverStatus[];
  availability:
    | { kind: "geometry"; rows: CanvasHoverRow[]; table?: { headers: string[]; rows: string[][] } }
    | { kind: "not-evaluated" }
    | { kind: "unavailable" };
};

export type VscodeCanvasHoverPublication = CanvasHoverSourceAuthority & {
  type: "canvasHoverPublication";
  /** Monotonic within the confirmed incarnation, including revocations. */
  sequence: number;
} & (
  | { status: "revoked" }
  | { status: "requalified"; builtAt: number }
  | { status: "current"; evaluation: CanvasHoverEvaluationAuthority; targets: CanvasHoverTarget[] }
);

/** A delivery receipt for admitted rows, not an evaluation or resend request. */
export type VscodeCanvasHoverReceipt = CanvasHoverSourceAuthority & {
  type: "canvasHoverReceipt";
  builtAt: number;
};
