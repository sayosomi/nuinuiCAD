import { evaluationPayloadToResult } from "../geometry/evaluationPayload";
import type { EvaluationResult } from "../types/geometry";
import type { LockedBezierStartLengthCancel, LockedBezierStartLengthRequest, LockedBezierStartLengthResult } from "./lockedBezierStartLengthProtocol";

export type LockedBezierFrame = LockedBezierStartLengthRequest["frame"];
export type LockedBezierDrawing = { gestureId: number; frame: LockedBezierFrame; evaluation: EvaluationResult | null };
export const sameLockedBezierFrame = (a: LockedBezierFrame, b: LockedBezierFrame) => a.documentVersion === b.documentVersion &&
  a.graphRevision === b.graphRevision && a.sourceRevision === b.sourceRevision && a.evaluationRequestId === b.evaluationRequestId;

type Wanted = Omit<LockedBezierStartLengthRequest, "type" | "requestId">;
const sameMotion = (a:Wanted,b:Wanted):boolean => {
  if(a.relativePathSamples===undefined||b.relativePathSamples===undefined)
    return a.relativePathSamples===b.relativePathSamples&&a.dx===b.dx&&a.dy===b.dy;
  return a.relativePathSamples.length===b.relativePathSamples.length&&
    a.relativePathSamples.every((sample,index)=>sample.dx===b.relativePathSamples![index]!.dx&&sample.dy===b.relativePathSamples![index]!.dy);
};
type Active = {
  wanted: LockedBezierStartLengthRequest;
  sent?: LockedBezierStartLengthRequest;
  pendingMove?: Wanted;
  sampling?: boolean;
  commitDrawn?: boolean;
};

/** The first move after idle is speculative. If overtaken, switch to sampling
 * at Host completion boundaries. Each sampled position owns one display slot,
 * while raw moves overwrite a single buffer. Release supersedes both. */
export class LockedBezierStartLengthClient {
  private active?: Active;
  private nextRequestId = 0;
  private retiredGestureId = 0;
  constructor(private readonly post: (message: LockedBezierStartLengthRequest | LockedBezierStartLengthCancel) => void,
    private readonly draw: (drawing: LockedBezierDrawing | null) => void,
    private readonly rejected: () => void) {}

  isBusy(): boolean { return this.active !== undefined; }

  request(wanted: Wanted): boolean {
    if (wanted.gestureId <= this.retiredGestureId) return false;
    const previous = this.active;
    if (previous && previous.wanted.gestureId !== wanted.gestureId) {
      if (previous.wanted.phase === "commit") return false;
      this.cancel();
    }
    if (previous && previous.wanted.gestureId === wanted.gestureId && (!sameLockedBezierFrame(previous.wanted.frame,wanted.frame) ||
      previous.wanted.incarnationId !== wanted.incarnationId || previous.wanted.elementId !== wanted.elementId ||
      (previous.wanted.relativePathSamples===undefined)!==(wanted.relativePathSamples===undefined)||previous.wanted.phase === "commit")) return false;
    const active = this.active;
    if (active) {
      const latest = active.pendingMove ?? active.wanted;
      if (sameMotion(latest,wanted) && latest.phase === wanted.phase) return true;
      if (wanted.phase === "preview" && active.sent && active.sampling) {
        active.pendingMove = wanted;
        return true;
      }
    }
    const request = this.admit(wanted);
    if (!active) {
      this.active = { wanted: request };
      this.draw({ gestureId: request.gestureId, frame: request.frame, evaluation: null });
    } else {
      active.wanted = request;
      active.pendingMove = undefined;
      if (wanted.phase === "commit") active.sent = undefined;
    }
    this.flush();
    return true;
  }

  private admit(wanted: Wanted): LockedBezierStartLengthRequest {
    return { type: "lockedBezierStartLengthRequest", ...wanted, requestId: ++this.nextRequestId };
  }

  private flush(sampling = false) {
    const active = this.active;
    if (!active || active.sent) return;
    active.sampling = sampling;
    active.sent = active.wanted;
    this.post(active.sent);
  }

  receive(message: LockedBezierStartLengthResult) {
    const active = this.active, sent = active?.sent;
    if (!active || !sent || message.incarnationId !== sent.incarnationId || message.gestureId !== sent.gestureId || message.requestId !== sent.requestId) return;
    const latest = active.wanted === sent;
    if (message.status === "candidate") {
      if (active.commitDrawn) return;
      if (latest) {
        try {
          const evaluation = evaluationPayloadToResult(message.payload);
          if (evaluation.errors.length || evaluation.geometryValueErrors?.length) throw Error("Invalid preview");
          active.commitDrawn = sent.phase === "commit";
          this.draw({ gestureId: sent.gestureId, frame: sent.frame, evaluation });
        } catch {
          this.cancel(sent.gestureId);
          this.rejected();
          return;
        }
      }
      if (sent.phase === "commit") return; // wait for the Host edit result
      active.sent = undefined;
      if (active.pendingMove) {
        active.wanted = this.admit(active.pendingMove);
        active.pendingMove = undefined;
      }
      if (active.wanted !== sent) this.flush(true);
      return;
    }
    // A Host rejection retires the gesture, including any queued desire.
    this.retiredGestureId = Math.max(this.retiredGestureId, sent.gestureId);
    this.active = undefined;
    this.draw(null);
    if (message.status === "rejected") this.rejected();
  }

  invalidateUnless(frame: LockedBezierFrame | null, incarnationId: string) {
    if (this.active && (!frame || !sameLockedBezierFrame(this.active.wanted.frame, frame) || this.active.wanted.incarnationId !== incarnationId)) this.cancel();
  }

  cancel(gestureId?: number): boolean {
    const active = this.active;
    if (!active || (gestureId !== undefined && gestureId !== active.wanted.gestureId)) return false;
    this.retiredGestureId = Math.max(this.retiredGestureId, active.wanted.gestureId);
    this.active = undefined;
    this.post({type:"lockedBezierStartLengthCancel",incarnationId:active.wanted.incarnationId,gestureId:active.wanted.gestureId});
    this.draw(null);
    return true;
  }
}
