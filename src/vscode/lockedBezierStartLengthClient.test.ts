import { describe, expect, it, vi } from "vitest";
import { emptyEvaluationResult } from "../geometry/evaluationEngine";
import { evaluationResultToPayload } from "../geometry/evaluationPayload";
import { LockedBezierStartLengthClient } from "./lockedBezierStartLengthClient";
import type { LockedBezierStartLengthRequest } from "./lockedBezierStartLengthProtocol";

const payload = evaluationResultToPayload(emptyEvaluationResult([]));
const frame = { documentVersion: 1, graphRevision: 2, sourceRevision: 3, evaluationRequestId: 4 };
const desired = { incarnationId: "view", gestureId: 1, frame, elementId: "shape", dx: 1, dy: 2, phase:"preview" as const };
const setup=()=>{
  const post=vi.fn(),draw=vi.fn(),rejected=vi.fn();
  const client = new LockedBezierStartLengthClient(post,draw,rejected);
  const sent=()=>post.mock.calls.at(-1)?.[0] as LockedBezierStartLengthRequest;
  const candidate=(request: LockedBezierStartLengthRequest)=>client.receive({
    type:"lockedBezierStartLengthResult",incarnationId:request.incarnationId,gestureId:request.gestureId,requestId:request.requestId,status:"candidate",payload
  });
  return {client,post,draw,rejected,sent,candidate};
};
describe("locked Bézier candidate drawing client",()=>{
  it("never paints a superseded result, including an equal formal graph receipt",()=>{
    const {client,post,draw,sent,candidate}=setup();
    client.request(desired);
    const old=sent();
    client.request({...desired,dx:5});
    client.request({...desired,dx:10});
    expect(post).toHaveBeenCalledTimes(1);
    candidate(old);
    expect(draw).toHaveBeenCalledTimes(1); // only pending marker
    const latest=sent();
    expect(latest.dx).toBe(10);
    expect(latest.frame).toEqual(old.frame);
    candidate(old);
    expect(draw).toHaveBeenCalledTimes(1);
    candidate(latest);
    expect(draw).toHaveBeenCalledTimes(2);
    expect(draw.mock.calls[1]?.[0].evaluation).not.toBeNull();
  });
  it("retires cancellation and mismatched Source/graph/incarnation before painting",()=>{
    const {client,post,draw,sent,candidate}=setup();
    client.request(desired);
    const old=sent();
    client.invalidateUnless({...frame,sourceRevision:9},"view");
    expect(post).toHaveBeenLastCalledWith({type:"lockedBezierStartLengthCancel",incarnationId:"view",gestureId:1});
    candidate(old);
    expect(draw).toHaveBeenLastCalledWith(null);
    expect(client.request(desired)).toBe(false);
    client.request({...desired,gestureId:2,incarnationId:"second"});
    const current=sent();
    candidate({...current,incarnationId:"view"});
    expect(draw.mock.calls.at(-1)?.[0].evaluation).toBeNull();
    candidate(current);
    expect(draw.mock.calls.at(-1)?.[0].evaluation).not.toBeNull();
  });
  it("waits for the commit terminal acknowledgement and does not send another edit",()=>{
    const {client,post,draw,sent,candidate}=setup();
    client.request(desired);
    const old=sent();
    client.request({...desired,phase:"commit",dx:9});
    candidate(old);
    const commit=sent();
    expect(commit.phase).toBe("commit");
    expect(commit.dx).toBe(9);
    candidate(commit);
    expect(client.request({...desired,gestureId:2})).toBe(false);
    client.receive({ type:"lockedBezierStartLengthResult", incarnationId:"view",gestureId:1,requestId:commit.requestId,status:"committed" });
    expect(draw).toHaveBeenLastCalledWith(null);
    expect(post).toHaveBeenCalledTimes(2);
    expect(client.request(desired)).toBe(false);
  });
  it("retires a released commit still awaiting native evaluation on cancellation",()=>{
    const {client,post,draw,sent,candidate}=setup();
    client.request({...desired,phase:"commit"});
    const pending=sent();
    expect(client.cancel()).toBe(true);
    expect(post).toHaveBeenLastCalledWith({type:"lockedBezierStartLengthCancel",incarnationId:"view",gestureId:1});
    candidate(pending);
    client.receive({type:"lockedBezierStartLengthResult",incarnationId:"view",gestureId:1,requestId:pending.requestId,status:"committed"});
    expect(draw).toHaveBeenLastCalledWith(null);
    expect(client.request(desired)).toBe(false);
  });

});
