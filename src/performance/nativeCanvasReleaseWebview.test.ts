import { describe, expect, it } from "vitest";
import { emptyEvaluationResult } from "../geometry/evaluationEngine";
import { NativeCanvasReleaseWebview } from "./nativeCanvasReleaseWebview";
import { nativeReleaseSourceChangeIsIsolated } from "./nativeCanvasReleaseGeometry";

const rootUri = "file:///fixture/root.nui";
const before = { rootUri, documentVersion: 7 };
const after = { rootUri, documentVersion: 8, sourceRevision: 8, graphRevision: 5, evaluationRequestRevision: 6 };
const originalSource = "nui 1\npoint DragPoint = coordinate(x: 0, y: 0)";
const next = originalSource.replace("x: 0", "x: 12");
const source = (candidate: string) => nativeReleaseSourceChangeIsIsolated(originalSource, candidate, "coordinate");
const evaluation = emptyEvaluationResult([]);

describe("native release capture Webview boundary", () => {
  it("retains the existing takeReleaseCommit rejection condition in the trial snapshot", () => {
    const capture = new NativeCanvasReleaseWebview("capture-1", () => 1, true);
    const target = { identity: "target-1", tagName: "DIV", id: "canvas" };
    capture.beginTrial({
      scenario: "coordinate", phase: "measured", trial: 1, pointerId: 10_001,
      target, start: { x: 10, y: 20 }, end: { x: 18, y: 27 }, initialDocument: before, elementId: "point"
    });
    const trace = capture.arm({ document: before, originalSource, elementId: "point", expectedGeometry: () => true, expectedSource: source });
    const rejected = capture.takeReleaseCommit({ document: before, elementId: "other", operationId: -12, source: next });
    expect(rejected).toBeNull();
    expect(trace.failure).toBeNull();
    capture.recordTerminalFailure("No matching Source/ACK/graph/Rust/frame before timeout");
    capture.close(trace);
    expect(capture.diagnosticSnapshot()).toMatchObject({
      identity: { runId: "capture-1", scenario: "coordinate", phase: "measured", trial: 1,
        pointerId: 10_001, target, operationId: -12 },
      pipeline: {
        commitPost: { status: "rejected", condition: "element-id-mismatch" },
        nativeSource: { status: "not-observed" },
        terminalFailure: "No matching Source/ACK/graph/Rust/frame before timeout"
      }
    });
  });

  it("excludes pointer and pipeline events that cannot correlate to the active trial", () => {
    const capture = new NativeCanvasReleaseWebview("capture-1", () => 1, true);
    const target = { identity: "target-1", tagName: "DIV", id: "canvas" };
    capture.beginTrial({
      scenario: "coordinate", phase: "measured", trial: 1, pointerId: 10_001,
      target, start: { x: 10, y: 20 }, end: { x: 18, y: 27 }, initialDocument: before, elementId: "point"
    });
    capture.observePointerDispatch({
      type: "pointerdown", pointerId: 99, target, clientX: 10, clientY: 20, buttons: 1,
      dispatchReturned: true, defaultPrevented: false
    });
    capture.observeCanvasPointer({ stage: "handler-reached", eventType: "pointerdown", pointerId: 99 });
    const trace = capture.arm({ document: before, originalSource, elementId: "point", expectedGeometry: () => true, expectedSource: source });
    capture.observeSource({ ...after, rootUri: "file:///unrelated.nui" }, next);
    capture.observeAck(-99, 8, false);
    capture.observeGraph({ ...after, rootUri: "file:///unrelated.nui" }, next);
    capture.observeRustReady({ ...after, rootUri: "file:///unrelated.nui" });
    capture.close(trace);

    const snapshot = capture.diagnosticSnapshot();
    expect(snapshot?.pointerDispatches).toEqual([]);
    expect(snapshot?.canvasObservations).toEqual([]);
    expect(snapshot?.pipeline.nativeSource.status).toBe("not-observed");
    expect(snapshot?.pipeline.hostAcknowledgement.status).toBe("not-observed");
    expect(snapshot?.pipeline.graph.status).toBe("not-observed");
    expect(snapshot?.pipeline.rustResult.status).toBe("not-observed");
  });

  it("admits only one expected target and mutation at the armed root and version", () => {
    const capture = new NativeCanvasReleaseWebview("capture-1", () => 1);
    const trace = capture.arm({ document: before, originalSource, elementId: "point", expectedGeometry: () => true, expectedSource: source });
    const request = { document: before, elementId: "point", operationId: -12, source: next };
    expect(capture.takeReleaseCommit({ ...request, source: next + "\nconst junk: number = 2" })).toBeNull();
    expect(capture.takeReleaseCommit({ ...request, elementId: "other" })).toBeNull();
    expect(capture.takeReleaseCommit({ ...request, document: { ...before, documentVersion: 6 } })).toBeNull();
    expect(capture.takeReleaseCommit(request)).toEqual({ runId: "capture-1", purpose: "release" });
    expect(capture.takeReleaseCommit(request)).toBeNull();
    capture.close(trace);
    expect(capture.takeReleaseCommit(request)).toBeNull();
  });

  it("settles only the matching Rust formal frame after rAF, independent of a late Host ACK", () => {
    let clock = 0;
    const capture = new NativeCanvasReleaseWebview("capture-1", () => ++clock);
    capture.observeSource(before, originalSource);
    const trace = capture.arm({ document: before, originalSource, elementId: "point", expectedGeometry: () => true, expectedSource: source });
    capture.takeReleaseCommit({ document: before, elementId: "point", operationId: -12, source: next });
    capture.observeSource(after, next);
    capture.invalidateGraph(after); // Normal building before the matched publication.
    capture.observeGraph(after, next);
    capture.observeRustReady(after);
    capture.invalidateGraph(before); // A stale predecessor must not revoke the new graph.
    capture.invalidateGraph({ ...after, rootUri: "file:///unrelated.nui" });
    const frameCallbacks: Array<() => void> = [];
    capture.observeFormalDraw(after, evaluation, callback => frameCallbacks.push(callback));
    expect(trace.complete()).toBeNull();
    expect(capture.settled()).toBeNull();
    frameCallbacks.splice(0).forEach(callback => callback());
    expect(capture.settled()?.document).toMatchObject({ documentVersion: 8, text: next });
    expect(trace.complete()).toBeNull();
    capture.observeAck(-12, 8, true);
    const measured = trace.complete();
    expect(measured?.webview.releaseToHostAckMs).toBeGreaterThan(measured?.webview.releaseToFrameMs ?? Infinity);
    const host = {
      operationId: -12, documentVersion: 8, graphRevision: 5,
      authorityAndPatchMs: 4, editorEditMs: 5, commitToDocumentChangeMs: 6, documentChangeToGraphMs: 7, rustRequests: []
    };
    capture.observeHostEvidence("different-run", host);
    capture.observeHostEvidence(capture.runId, { ...host, operationId: -99 });
    expect(capture.hostEvidenceFor(trace, 8, 5)).toBeNull();
    capture.observeHostEvidence(capture.runId, host);
    expect(capture.hostEvidenceFor(trace, 9, 5)).toBeNull();
    expect(capture.hostEvidenceFor(trace, 8, 6)).toBeNull();
    expect(capture.hostEvidenceFor(trace, 8, 5)).toEqual(host);
  });

  it.each(["before rAF", "before late ACK"] as const)(
    "revokes the matched graph for a same-version dependency invalidation %s", order => {
      let clock = 0;
      const capture = new NativeCanvasReleaseWebview("capture-1", () => ++clock);
      capture.observeSource(before, originalSource);
      const trace = capture.arm({
        document: before, originalSource, elementId: "point", expectedGeometry: () => true, expectedSource: source
      });
      capture.takeReleaseCommit({ document: before, elementId: "point", operationId: -12, source: next });
      capture.observeSource(after, next);
      capture.observeGraph(after, next);
      capture.observeRustReady(after);
      if (order === "before rAF") capture.observeAck(-12, 8, true);
      const callbacks: Array<() => void> = [];
      capture.observeFormalDraw(after, evaluation, callback => callbacks.push(callback));
      expect(callbacks).toHaveLength(2);
      const advanceFrame = () => callbacks.splice(0).forEach(callback => callback());
      if (order === "before late ACK") {
        advanceFrame();
        expect(capture.settled()).not.toBeNull();
      }
      expect(trace.complete()).toBeNull();

      capture.invalidateGraph(after);
      expect(capture.settled()).toBeNull();
      if (order === "before rAF") advanceFrame();
      else capture.observeAck(-12, 8, true);

      expect(trace.complete()).toBeNull();
      expect(trace.failure).toBe("graph invalidated before release sample completed");
      expect(capture.settled()).toBeNull();
    }
  );

  it("does not accept a changed offset anchor or unrelated edit", () => {
    const before = "nui 1\npoint CurveEnd = offset(from: DragPoint, dx: 120, dy: 40)";
    const after = before.replace("dx: 120", "dx: 132");
    expect(nativeReleaseSourceChangeIsIsolated(before, after, "offset")).toBe(true);
    expect(nativeReleaseSourceChangeIsIsolated(before, after.replace("from: DragPoint", "from: Other"), "offset")).toBe(false);
    expect(nativeReleaseSourceChangeIsIsolated(before, after + "\n", "offset")).toBe(false);
  });
});
