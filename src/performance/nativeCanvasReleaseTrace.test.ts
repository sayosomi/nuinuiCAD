import { describe, expect, it } from "vitest";
import { NativeCanvasReleaseTrace } from "./nativeCanvasReleaseTrace";

const rootUri = "file:///tmp/synthetic/main.nui";
const before = { rootUri, documentVersion: 7 };
const after = { rootUri, documentVersion: 8, sourceRevision: 23, graphRevision: 40 };
const evaluation = { ...after, evaluationRequestRevision: 92 };
const formal = { ...evaluation, projected: false, current: true, geometryMatches: true };
const source0 = "nui 1\npoint A = coordinate(x: 0, y: 0)";
const source1 = source0.replace("x: 0", "x: 3");

const trial = () => {
  let time = 200;
  const trace = new NativeCanvasReleaseTrace(before, source0, () => time, true);
  const step = (fn: () => void) => { time += 5; fn(); };
  return { trace, step };
};

describe("native release benchmark correlation", () => {
  it.each(["ack first", "Source first"] as const)("waits for the exact native and formal paths (%s)", order => {
    const { trace, step } = trial();
    step(() => trace.observeCommitPost(-9, source1, before));
    step(() => trace.observeGraph({ ...after, documentVersion: 7 }, source0));
    step(() => {
      if (order === "ack first") trace.observeAck(-9, 8, true);
      else trace.observeSource(after, source1);
    });
    step(() => trace.observeGraph(after, source1));
    step(() => trace.observeRustReady(evaluation));
    expect(trace.observeDraw({ ...formal, projected: true, current: false })).toBe(false);
    expect(trace.observeDraw({ ...formal, evaluationRequestRevision: 91 })).toBe(false);
    expect(trace.complete()).toBeNull();
    step(() => {
      if (order === "ack first") trace.observeSource(after, source1);
      else trace.observeAck(-9, 8, true);
    });
    step(() => expect(trace.observeDraw(formal)).toBe(true));
    step(() => trace.observeAnimationFrame(formal));
    expect(trace.complete()).toEqual({
      operationId: -9, documentVersion: 8, sourceRevision: 23, graphRevision: 40, evaluationRequestRevision: 92,
      webview: {
        releaseToCommitPostMs: 5,
        releaseToNativeSourceMs: order === "ack first" ? 30 : 15,
        releaseToHostAckMs: order === "ack first" ? 15 : 30,
        releaseToGraphMs: 20,
        releaseToRustReadyMs: 25,
        releaseToFormalDrawMs: 35,
        releaseToFrameMs: 40
      },
      counts: { postedCommits: 1, observedRustEvaluations: 1, projectedDraws: 1 }
    });
  });

  it("joins a late Host acknowledgement without substituting its time for the animation frame", () => {
    const { trace, step } = trial();
    step(() => trace.observeCommitPost(1, source1, before));
    step(() => trace.observeSource(after, source1));
    step(() => trace.observeGraph(after, source1));
    step(() => trace.observeRustReady(evaluation));
    step(() => expect(trace.observeDraw(formal)).toBe(true));
    trace.observeAnimationFrame({ ...formal, evaluationRequestRevision: 91 });
    step(() => trace.observeAck(1, 8, true));
    expect(trace.complete()).toBeNull();
    step(() => trace.observeAnimationFrame(formal));
    step(() => trace.observeAnimationFrame(formal));
    expect(trace.complete()?.webview).toMatchObject({ releaseToFormalDrawMs: 25, releaseToFrameMs: 35 });

    const late = trial();
    late.step(() => late.trace.observeCommitPost(2, source1, before));
    late.step(() => late.trace.observeSource(after, source1));
    late.step(() => late.trace.observeGraph(after, source1));
    late.step(() => late.trace.observeRustReady(evaluation));
    late.step(() => late.trace.observeDraw(formal));
    late.step(() => late.trace.observeAnimationFrame(formal));
    expect(late.trace.complete()).toBeNull();
    late.step(() => late.trace.observeAck(2, 8, true));
    expect(late.trace.complete()?.webview).toMatchObject({ releaseToHostAckMs: 35, releaseToFrameMs: 30 });
  });

  it("snapshots partial evidence and distinguishes absent, rejected, and mismatched stages", () => {
    const { trace } = trial();
    const beforeRelease = trace.diagnosticSnapshot();
    expect(beforeRelease.commitPost.status).toBe("not-observed");
    expect(beforeRelease.nativeSource.status).toBe("not-observed");
    expect(beforeRelease.rustResult.status).toBe("not-observed");

    trace.observeCommitPost(17, source1, before);
    trace.observeAck(17, 6, false);
    const snapshot = trace.diagnosticSnapshot();
    expect(snapshot.commitPost).toMatchObject({ status: "observed" });
    expect(snapshot.hostAcknowledgement).toMatchObject({
      status: "rejected", condition: "host-rejected-release",
      observations: [{ identity: { operationId: 17, documentVersion: 6, accepted: false } }]
    });
    expect(snapshot.nativeSource.status).toBe("not-observed");
    expect(snapshot.terminalFailure).toBe("Host rejected release");
  });

  it("records a mismatched formal identity without treating it as a formal frame", () => {
    const { trace } = trial();
    trace.observeCommitPost(17, source1, before);
    trace.observeSource(after, source1);
    trace.observeAck(17, 8, true);
    trace.observeGraph(after, source1);
    trace.observeRustReady(evaluation);
    expect(trace.observeDraw({ ...formal, graphRevision: formal.graphRevision + 1 })).toBe(false);
    expect(trace.diagnosticSnapshot().formalDraw).toMatchObject({
      status: "mismatched", condition: "formal-draw-identity-not-current-for-release"
    });
    expect(trace.diagnosticSnapshot().animationFrame.status).toBe("not-observed");
  });

  it.each([
    ["no-op", "release posted no Source edit"],
    ["rejected", "Host rejected release"],
    ["wrong Source", "native Source superseded the release"],
    ["wrong graph", "graph superseded the release"],
    ["duplicate post", "duplicate or superseding commit post"],
    ["bad geometry", "formal geometry did not match the release oracle"]
  ] as const)("does not sample %s", (mode, reason) => {
    const { trace } = trial();
    trace.observeCommitPost(-9, mode === "no-op" ? source0 : source1, before);
    trace.observeAck(-8, 8, true);
    expect(trace.complete()).toBeNull();
    if (mode === "rejected") trace.observeAck(-9, 8, false);
    if (mode === "wrong Source") trace.observeSource(after, source0);
    if (mode === "wrong graph") {
      trace.observeGraph(after, source1);
      trace.observeGraph({ ...after, graphRevision: 41 }, source1);
    }
    if (mode === "duplicate post") trace.observeCommitPost(-10, source1, before);
    trace.observeSource(after, source1);
    trace.observeAck(-9, 8, true);
    trace.observeGraph(after, source1);
    trace.observeRustReady(evaluation);
    trace.observeDraw({ ...formal, geometryMatches: mode !== "bad geometry" });
    expect(trace.failure).toBe(reason);
    expect(trace.complete()).toBeNull();
  });
});
