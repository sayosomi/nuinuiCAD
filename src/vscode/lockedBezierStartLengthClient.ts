import { evaluationPayloadToResult } from "../geometry/evaluationPayload";
import type { EvaluationResult } from "../types/geometry";
import type { LockedBezierStartLengthCancel, LockedBezierStartLengthRequest, LockedBezierStartLengthResult } from "./lockedBezierStartLengthProtocol";

export type LockedBezierFrame = LockedBezierStartLengthRequest["frame"];
export type LockedBezierDrawing = { gestureId: number; frame: LockedBezierFrame; evaluation: EvaluationResult | null };
export const sameLockedBezierFrame = (a: LockedBezierFrame, b: LockedBezierFrame) => a.documentVersion === b.documentVersion &&
  a.graphRevision === b.graphRevision && a.sourceRevision === b.sourceRevision && a.evaluationRequestId === b.evaluationRequestId;

type Wanted = Omit<LockedBezierStartLengthRequest, "type" | "requestId">;
type Active = { wanted: LockedBezierStartLengthRequest; sent?: LockedBezierStartLengthRequest; drawing: LockedBezierDrawing };

/** Drawing-only client. One request in flight; subsequent pointer moves replace
 * the desired request, never the formal evaluation. An older answer cannot be
 * painted, even if its graph and source revisions match the latest desire. */
export class LockedBezierStartLengthClient {
  private active?: Active;
  private nextRequestId = 0;
  private retiredGestureId = 0;
  constructor(private readonly post: (message: LockedBezierStartLengthRequest | LockedBezierStartLengthCancel) => void,
    private readonly draw: (drawing: LockedBezierDrawing | null) => void,
    private readonly rejected: () => void) {}

  request(wanted: Wanted): boolean {
    if (wanted.gestureId <= this.retiredGestureId) return false;
    const previous = this.active;
    if (previous && previous.wanted.gestureId !== wanted.gestureId) {
      if (previous.wanted.phase === "commit") return false;
      this.cancel();
    }
    if (previous && previous.wanted.gestureId === wanted.gestureId && (!sameLockedBezierFrame(previous.wanted.frame,wanted.frame) ||
      previous.wanted.incarnationId !== wanted.incarnationId || previous.wanted.elementId !== wanted.elementId || previous.wanted.phase === "commit")) return false;
    if (previous && previous.wanted.gestureId === wanted.gestureId && previous.wanted.dx === wanted.dx &&
      previous.wanted.dy === wanted.dy && previous.wanted.phase === wanted.phase) return true;
    const request: LockedBezierStartLengthRequest = { type:"lockedBezierStartLengthRequest", ...wanted, requestId:++this.nextRequestId };
    if (this.active) this.active.wanted = request;
    else {
      this.active = { wanted: request, drawing: { gestureId: request.gestureId, frame: request.frame, evaluation: null } };
      this.draw(this.active.drawing);
    }
    this.flush();
    return true;
  }

  private flush() {
    const active = this.active;
    if (!active || active.sent) return;
    active.sent = active.wanted;
    this.post(active.sent);
  }

  receive(message: LockedBezierStartLengthResult) {
    const active = this.active, sent = active?.sent;
    if (!active || !sent || message.incarnationId !== sent.incarnationId || message.gestureId !== sent.gestureId || message.requestId !== sent.requestId) return;
    const latest = active.wanted === sent;
    if (message.status === "candidate") {
      if (latest) {
        try {
          active.drawing = { gestureId: sent.gestureId, frame: sent.frame, evaluation: evaluationPayloadToResult(message.payload) };
          this.draw(active.drawing);
        } catch {
          this.cancel(sent.gestureId);
          this.rejected();
          return;
        }
      }
      if (sent.phase === "commit") return; // wait for the Host edit result
      active.sent = undefined;
      if (!latest) this.flush();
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
