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

describe("#3068 continuous locked Bézier input", () => {
  it.each([16, 240])("samples motion every %i ms with 160 ms replies", interval => {
    const { client, post, draw, sent, candidate } = setup();
    const paints: { time: number; position: number }[] = [];
    let due = Infinity;
    let last = 0;
    for (let time = 0; time <= 3520; time += 16) {
      // Input wins ties. Hold the pointer down until the final preview settles.
      if (time <= 3200 && time % interval === 0) {
        last = time;
        const before = post.mock.calls.length;
        client.request({ ...desired, dx: time + 1 });
        expect(post.mock.calls.length - before).toBe(Number(due === Infinity));
        if (due === Infinity) due = time + 160;
      }
      if (time !== due) continue;
      const request = sent();
      const count = draw.mock.calls.length;
      candidate(request);
      if (draw.mock.calls.length !== count) {
        expect(draw.mock.calls.at(-1)?.[0]?.evaluation).toBeTruthy();
        paints.push({ time, position: request.dx - 1 });
      }
      due = sent() === request ? Infinity : time + 160;
      expect(sent().dx).toBe(last + 1);
    }
    expect(due).toBe(Infinity);
    expect(post).toHaveBeenCalledTimes(interval === 16 ? 21 : 14);
    expect(paints.at(-1)).toEqual({ time: last + 160, position: last });
    expect(paints[0].time).toBeLessThanOrEqual(interval === 16 ? 320 : 160);
    for (const start of [0, 1000, 2000]) {
      expect(paints.filter(p => p.time >= start && p.time < start + 1000).length).toBeGreaterThan(1);
    }
    for (const [i, paint] of paints.entries()) {
      expect(paint.time - paint.position).toBe(160);
      if (i) {
        expect(paint.position).toBeGreaterThan(paints[i - 1].position);
        expect(paint.time - paints[i - 1].time).toBeLessThanOrEqual(Math.max(interval, 160));
      }
    }
  });
});

describe("#3068 sampled preview retirement", () => {
  const sampling = () => {
    const lane = setup();
    lane.client.request(desired);
    const first = lane.sent();
    lane.client.request({ ...desired, dx: 2 });
    lane.candidate(first);
    lane.client.request({ ...desired, dx: 3 });
    return lane;
  };

  it("supersedes the sample and buffered move immediately on release", () => {
    const { client, post, draw, sent, candidate } = sampling();
    const preview = sent();
    expect(preview.dx).toBe(2);
    client.request({ ...desired, phase: "commit", dx: 4 });
    const commit = sent();
    expect(commit).toMatchObject({ phase: "commit", dx: 4 });
    candidate(preview);
    expect(draw).toHaveBeenCalledTimes(1);
    candidate(commit);
    candidate(preview);
    candidate(commit);
    expect(draw).toHaveBeenCalledTimes(2);
    expect(client.request({ ...desired, phase: "commit", dx: 5 })).toBe(false);
    client.receive({ type: "lockedBezierStartLengthResult", incarnationId: "view",
      gestureId: 1, requestId: commit.requestId, status: "committed" });
    expect(draw).toHaveBeenLastCalledWith(null);
    expect(post).toHaveBeenCalledTimes(3);
  });

  it.each(["before release", "after release", "after commit success"] as const)(
    "resolves a preview rejection delivered %s without stranding release", order => {
      const { client, post, draw, sent, candidate, rejected } = sampling();
      const preview = sent();
      const reject = (request: LockedBezierStartLengthRequest) => client.receive({
        type: "lockedBezierStartLengthResult", incarnationId: request.incarnationId,
        gestureId: request.gestureId, requestId: request.requestId, status: "rejected"
      });
      if (order === "before release") {
        reject(preview);
        expect(client.request({ ...desired, phase: "commit", dx: 4 })).toBe(false);
        expect(post).toHaveBeenCalledTimes(2);
      } else {
        expect(client.request({ ...desired, phase: "commit", dx: 4 })).toBe(true);
        const commit = sent();
        expect(commit.requestId).toBeGreaterThan(preview.requestId);
        if (order === "after release") {
          reject(preview);
          expect(rejected).not.toHaveBeenCalled();
          expect(client.request({ ...desired, gestureId: 2 })).toBe(false);
          reject(commit);
        } else {
          candidate(commit);
          client.receive({ type:"lockedBezierStartLengthResult",incarnationId:"view",
            gestureId:1,requestId:commit.requestId,status:"committed" });
          reject(preview);
        }
      }
      expect(draw).toHaveBeenLastCalledWith(null);
      expect(rejected).toHaveBeenCalledTimes(order === "after commit success" ? 0 : 1);
      expect(client.request({ ...desired, gestureId: 2 })).toBe(true);
      const next = sent();
      reject(preview);
      candidate(next);
      expect(draw).toHaveBeenLastCalledWith(expect.objectContaining({gestureId:2,evaluation:expect.anything()}));
      expect(rejected).toHaveBeenCalledTimes(order === "after commit success" ? 0 : 1);
    }
  );

  it.each(["cancel", "graph", "rejection", "invalid"])("discards the buffered move on %s", reason => {
    const { client, post, draw, sent, candidate, rejected } = sampling();
    const preview = sent();
    const reply = { type: "lockedBezierStartLengthResult" as const, incarnationId: "view",
      gestureId: 1, requestId: preview.requestId };
    if (reason === "cancel") client.cancel();
    if (reason === "graph") client.invalidateUnless({ ...frame, graphRevision: 9 }, "view");
    if (reason === "rejection") client.receive({ ...reply, status: "rejected" });
    if (reason === "invalid") client.receive({ ...reply, status: "candidate",
      payload: { ...payload, errors: [{ elementId: "shape", elementName: "Bend", missingDependencyId: "point", message: "Missing point" }] } });
    candidate(preview);
    expect(draw).toHaveBeenCalledTimes(2);
    expect(draw).toHaveBeenLastCalledWith(null);
    expect(rejected).toHaveBeenCalledTimes(Number(reason === "rejection" || reason === "invalid"));
    expect(post.mock.calls.filter(([m]) => m.type === "lockedBezierStartLengthRequest")).toHaveLength(2);
    expect(client.request(desired)).toBe(false);
  });
});

it("#2771 sampling retains ordered motion even at the same final displacement",()=>{
 const {client,post,draw,sent,candidate}=setup();
 const opening={...desired,relativePathSamples:[{dx:5,dy:0}]};
 expect(client.request(opening)).toBe(true);
 const old=sent();
 expect(client.request({...desired})).toBe(false); // cannot change gesture family
 const trace=[...opening.relativePathSamples,{dx:4,dy:0},{dx:-4,dy:0}];
 expect(client.request({...opening,relativePathSamples:trace})).toBe(true);
 candidate(old);
 expect(sent().relativePathSamples).toEqual(trace);
 expect(draw).toHaveBeenCalledTimes(1);
 const latest=sent();candidate(latest);
 expect(draw).toHaveBeenCalledTimes(2);
 expect(client.request({...opening,relativePathSamples:trace})).toBe(true);
 expect(post).toHaveBeenCalledTimes(2);
 expect(client.request({...opening,relativePathSamples:trace,phase:"commit"})).toBe(true);
 expect(sent().relativePathSamples).toEqual(trace);
 expect(sent().phase).toBe("commit");
});
