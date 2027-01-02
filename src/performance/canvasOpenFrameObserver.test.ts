import { describe, expect, it } from "vitest";
import type { CanvasOpenFrameEvidence, CanvasOpenPanelConfig } from "./canvasOpenCapture";
import { createCanvasOpenFrameObserver } from "./canvasOpenFrameObserver";

const config: CanvasOpenPanelConfig = {
  runId: "run-1",
  openId: "open-1",
  documentToken: "doc-1",
  mode: "warm",
  phase: "measured",
  sampleIndex: 2,
  expectedDocumentVersion: 5,
  fixture: {
    id: "imported",
    hash: `sha256:${"c".repeat(64)}`,
    rootSourceSha256: "d".repeat(64),
    kind: "imported",
    expectedDependencyCount: 1,
    minimumRuntimeElementCount: 100,
    minimumComputedGeometryCount: 100,
    minimumDrawablePrimitiveCount: 50
  }
};

const current = (): Omit<CanvasOpenFrameEvidence, "drawablePrimitiveCount"> => ({
  runId: "run-1",
  openId: "open-1",
  documentToken: "doc-1",
  documentVersion: 5,
  sourceRevision: 3,
  graphRevision: 8,
  rustEvaluationRequestId: 19,
  activeDocumentMatches: true,
  sourceMatchesCurrentDocument: true,
  graphCurrent: true,
  graphValid: true,
  graphMatchesRuntime: true,
  dependencyCount: 1,
  rustStatus: "ready",
  rustSource: "rust",
  rustEligible: true,
  evaluationIsCurrent: true,
  evaluationErrorCount: 0,
  lastGoodFallback: false,
  placeholderPaint: false,
  runtimeElementCount: 120,
  computedGeometryCount: 120,
  evaluationRequestRevision: 10,
  renderSurface: {
    cssWidthPx: 800,
    cssHeightPx: 600,
    backingWidthPx: 1600,
    backingHeightPx: 1200,
    devicePixelRatio: 2
  },
  webviewUserAgent: "test"
});

const setup = (pairedGeometryAtAcknowledgement?: Parameters<typeof createCanvasOpenFrameObserver>[0]["pairedGeometryAtAcknowledgement"],postPairedSourceReaction?:Parameters<typeof createCanvasOpenFrameObserver>[0]["postPairedSourceReaction"]) => {
  let now = 100;
  let evidence = current();
  const frames: Array<(timestamp: number) => void> = [];
  const acknowledgements: unknown[] = [];
  const statuses: unknown[] = [];
  const observer = createCanvasOpenFrameObserver({
    getCurrentEvidence: () => evidence,
    requestAnimationFrame: (callback) => {
      frames.push(callback);
      return frames.length;
    },
    now: () => now,
    pairedGeometryAtAcknowledgement,
    postPairedSourceReaction,
    postAcknowledgement: (message) => acknowledgements.push(message),
    phaseEvidenceAtAcknowledgement: (identity, atMs) => ({
      clockOrigin: "webview",
      events: [{ ...identity, name: "rafAcknowledgementBoundary", clockOrigin: "webview", atMs, graphBuildRequestRevision: null }]
    }),
    postStatus: (status) => statuses.push(status)
  });
  return {
    observer,
    frames,
    acknowledgements,
    statuses,
    setEvidence: (next: Omit<CanvasOpenFrameEvidence, "drawablePrimitiveCount">) => { evidence = next; },
    setNow: (value: number) => { now = value; }
  };
};

describe("Canvas-open frame observer", () => {
  it("waits for the next animation-frame callback before acknowledging the drawn frame", () => {
    const harness = setup();
    harness.observer.configure(config);
    harness.observer.notifyProductionDrawCompleted(80, true, false);
    expect(harness.acknowledgements).toEqual([]);
    expect(harness.frames).toHaveLength(1);
    harness.setNow(145);
    harness.frames.shift()!(145);
    expect(harness.acknowledgements).toHaveLength(1);
    expect(harness.acknowledgements[0]).toMatchObject({
      runId: config.runId,
      openId: config.openId,
      phase: "measured",
      sampleIndex: 2,
      documentVersion: 5,
      sourceRevision: 3,
      graphRevision: 8,
      rustEvaluationRequestId: 19,
      drawablePrimitiveCount: 80,
      webviewElapsedMs: 45,
      phaseEvidence: {
        clockOrigin: "webview",
        events: [expect.objectContaining({
          name: "rafAcknowledgementBoundary",
          clockOrigin: "webview",
          atMs: 145,
          documentVersion: 5,
          sourceRevision: 3,
          graphRevision: 8,
          rustEvaluationRequestId: 19
        })]
      }
    });
    harness.observer.notifyProductionDrawCompleted(80, true, false);
    expect(harness.frames).toHaveLength(0);
    harness.observer.dispose();
  });

  it("rejects a frame if any identity token changes before the animation-frame boundary", () => {
    const harness = setup();
    harness.observer.configure(config);
    harness.observer.notifyProductionDrawCompleted(80, true, false);
    harness.setEvidence({ ...current(), graphRevision: 9 });
    harness.frames.shift()!(110);
    expect(harness.acknowledgements).toEqual([]);
    expect(harness.statuses).toContainEqual(expect.objectContaining({
      reason: "stale-after-animation-frame",
      graphRevision: 9
    }));
    harness.observer.dispose();
  });

  it("paired evidence is observed only after an exact current draw survives rAF",()=>{
    let reads=0;
    const geometry={rows:[],transportRows:0,derivedRows:0};
    const harness=setup(()=>{reads++;return geometry});
    harness.observer.configure({...config,capturePairedGeometry:true});
    harness.observer.notifyProductionDrawCompleted(80,true,false);
    expect(reads).toBe(0);
    harness.setEvidence({...current(),graphRevision:9});
    harness.frames.shift()!(110);
    expect(reads).toBe(0);
    expect(harness.acknowledgements).toEqual([]);
    harness.observer.notifyProductionDrawCompleted(80,true,false);
    harness.frames.shift()!(120);
    expect(reads).toBe(1);
    expect(harness.acknowledgements[0]).toMatchObject({graphRevision:9,pairedGeometry:geometry});
    harness.observer.dispose();
  });
  it("paired capture cannot acknowledge a frame with unavailable normalized geometry",()=>{
    const harness=setup(()=>undefined);
    harness.observer.configure({...config,capturePairedGeometry:true});
    harness.observer.notifyProductionDrawCompleted(80,true,false);
    harness.frames.shift()!(110);
    expect(harness.acknowledgements).toEqual([]);
    expect(harness.statuses).toContainEqual(expect.objectContaining({reason:"paired-geometry-unavailable"}));
    harness.observer.dispose();
  });

  it("same-panel native Source observer reports first actual edit-version draw separately from current rAF",()=>{
    const reactions:unknown[]=[];
    const harness=setup(()=>({rows:[],transportRows:0,derivedRows:0}),reaction=>reactions.push(reaction));
    harness.observer.configure({...config,capturePairedGeometry:true,pairedSourceEdit:true,expectedDocumentVersion:6});
    harness.observer.notifyProductionDrawCompleted(80,true,false); // previous native document
    expect(reactions).toEqual([]);
    harness.setEvidence({...current(),documentVersion:6,graphCurrent:false});
    harness.observer.notifyProductionDrawCompleted(80,false,true);
    expect(reactions).toEqual([expect.objectContaining({documentVersion:6,isCurrentDraw:false,isProjectedDraw:true})]);
    expect(harness.acknowledgements).toEqual([]);
    harness.setEvidence({...current(),documentVersion:6,sourceRevision:4,graphRevision:9});
    harness.observer.notifyProductionDrawCompleted(80,true,false);
    expect(reactions).toHaveLength(1);
    expect(harness.acknowledgements).toEqual([]);
    harness.frames.shift()!(125);
    expect(harness.acknowledgements[0]).toMatchObject({documentVersion:6,graphRevision:9});
    harness.observer.dispose();
  });

  it("does not acknowledge stale, projected, or empty draws", () => {
    const harness = setup();
    harness.observer.configure(config);
    harness.observer.notifyProductionDrawCompleted(80, false, false);
    harness.observer.notifyProductionDrawCompleted(80, true, true);
    harness.observer.notifyProductionDrawCompleted(0, true, false);
    expect(harness.frames).toHaveLength(0);
    expect(harness.acknowledgements).toEqual([]);
    expect(harness.statuses).toEqual(expect.arrayContaining([
      expect.objectContaining({ reason: "evaluation-not-current" }),
      expect.objectContaining({ reason: "last-good-fallback" }),
      expect.objectContaining({ reason: "blank-frame" })
    ]));
    harness.observer.dispose();
  });

  it("invalidates a scheduled callback when the observer is disposed", () => {
    const harness = setup();
    harness.observer.configure(config);
    harness.observer.notifyProductionDrawCompleted(80, true, false);
    expect(harness.frames).toHaveLength(1);
    harness.observer.dispose();
    harness.frames.shift()!(110);
    expect(harness.acknowledgements).toEqual([]);
  });

  it("does not finalize an old panel rAF after a new panel config replaces it", () => {
    const harness = setup();
    harness.observer.configure(config);
    harness.observer.notifyProductionDrawCompleted(80, true, false);
    const oldFrame = harness.frames.shift()!;
    const nextConfig = { ...config, openId: "open-next", documentToken: "doc-next" };
    harness.setEvidence({ ...current(), openId: nextConfig.openId, documentToken: nextConfig.documentToken });
    harness.observer.configure(nextConfig);
    oldFrame(110);
    expect(harness.acknowledgements).toEqual([]);
    harness.observer.notifyProductionDrawCompleted(80, true, false);
    harness.frames.shift()!(120);
    expect(harness.acknowledgements).toHaveLength(1);
    expect(harness.acknowledgements[0]).toMatchObject({ openId: nextConfig.openId, documentToken: nextConfig.documentToken });
    harness.observer.dispose();
  });

  it("keeps a valid frame acknowledgement when its process-local elapsed clock is reversed", () => {
    const harness = setup();
    harness.observer.configure(config);
    harness.observer.notifyProductionDrawCompleted(80, true, false);
    harness.setNow(99);
    harness.frames.shift()!(99);
    expect(harness.acknowledgements).toHaveLength(1);
    expect(harness.acknowledgements[0]).toMatchObject({ webviewElapsedMs: null });
    harness.observer.dispose();
  });
});
