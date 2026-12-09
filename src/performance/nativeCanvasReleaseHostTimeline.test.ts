import { describe, expect, it } from "vitest";
import { NativeCanvasReleaseHostTimeline } from "./nativeCanvasReleaseHostTimeline";

describe("native release Extension Host timing", () => {
  it("measures only matched native edits, graph and Rust requests using the Host clock", () => {
    let now = 100;
    const trace = new NativeCanvasReleaseHostTimeline(-5, 7, "release", () => now);
    now += 8;
    trace.beginEditorEdit();
    now += 3;
    expect(trace.observeDocumentChange(8, "wrong")).toBe(false);
    expect(trace.observeDocumentChange(7, "release")).toBe(false);
    expect(trace.observeDocumentChange(8, "release")).toBe(true);
    now += 4;
    trace.editorEditFinished();
    now += 10;
    expect(trace.observeGraph(8, 3, "wrong")).toBe(false);
    expect(trace.observeGraph(8, 3, "release")).toBe(true);
    expect(trace.beginRustRequest(25, 7, 3)).toBe(false);
    expect(trace.beginRustRequest(25, 8, 3)).toBe(true);
    now += 1;
    trace.rustSent(25);
    now += 12;
    trace.rustFinished(25, false);
    expect(trace.evidence()).toEqual({
      operationId: -5, documentVersion: 8, graphRevision: 3, authorityAndPatchMs: 8, editorEditMs: 7,
      commitToDocumentChangeMs: 11, documentChangeToGraphMs: 14, rustRequests: [
        { requestId: 25, graphRevision: 3, preparationMs: 1, stdioRoundTripMs: 12, hostRequestMs: 13, failed: false }
      ]
    });
  });

  it("leaves unobserved sends and separately-dispatched graph intervals unavailable", () => {
    let now = 100;
    const trace = new NativeCanvasReleaseHostTimeline(-5, 7, "release", () => now);
    expect(trace.observeGraph(8, 3, "release")).toBe(true);
    now += 1;
    expect(trace.observeDocumentChange(8, "release")).toBe(true);
    expect(trace.beginRustRequest(25, 8, 3)).toBe(true);
    now += 2;
    trace.rustFinished(25, false);
    expect(trace.evidence()).toMatchObject({
      documentChangeToGraphMs: null, editorEditMs: null,
      rustRequests: [{ preparationMs: null, stdioRoundTripMs: null, hostRequestMs: 2 }]
    });
  });
});
