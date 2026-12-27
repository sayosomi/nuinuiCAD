import type { EvaluationPayload } from "../geometry/evaluationPayload";

/** Hypothetical drawing lane, separate from formal Rust evaluation and graph
 * publication. IDs are per Webview incarnation; neither is a source revision. */
export type LockedBezierStartLengthRequest = {
  type: "lockedBezierStartLengthRequest";
  incarnationId: string;
  gestureId: number;
  requestId: number;
  phase: "preview" | "commit";
  elementId: string;
  dx: number;
  dy: number;
  /** When present, the gesture is a relative path-station drag. The whole
   * ordered trace is sent at each sampling boundary, so superseded previews
   * cannot lose reverse or folded-path movements. */
  relativePathSamples?: readonly {dx:number;dy:number}[];
  frame: {
    documentVersion: number;
    graphRevision: number|null;
    sourceRevision: number;
    evaluationRequestId: number;
  };
};
export type LockedBezierStartLengthCancel = {
  type: "lockedBezierStartLengthCancel";
  incarnationId: string;
  gestureId: number;
};
export type LockedBezierStartLengthResult = {
  type: "lockedBezierStartLengthResult";
  incarnationId: string;
  gestureId: number;
  requestId: number;
} & ({ status: "candidate"; payload: EvaluationPayload } | { status: "rejected" | "committed" | "noop" });
