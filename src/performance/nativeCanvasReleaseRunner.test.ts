import { describe, expect, it, vi } from "vitest";
import { runNativeReleaseTrials, type NativeReleaseTrialDriver } from "./nativeCanvasReleaseRunner";
import { emptyNativeReleasePipelineDiagnostic, type NativeReleaseDiagnosticSnapshot, type NativeReleaseTiming } from "./nativeCanvasReleaseTrace";

const timing: NativeReleaseTiming = {
  operationId: 1, documentVersion: 2, sourceRevision: 2, graphRevision: 2, evaluationRequestRevision: 2,
  webview: {
    releaseToCommitPostMs: 1, releaseToNativeSourceMs: 2, releaseToHostAckMs: 3, releaseToGraphMs: 4,
    releaseToRustReadyMs: 5, releaseToFormalDrawMs: 6, releaseToFrameMs: 7
  },
  counts: { postedCommits: 1, observedRustEvaluations: 1, projectedDraws: 0 }
};

const snapshot: NativeReleaseDiagnosticSnapshot = {
  identity: {
    runId: "run", scenario: "coordinate", phase: "measured", trial: 1, pointerId: 10_001,
    target: { identity: "target-1", tagName: "DIV", id: "canvas" }, start: { x: 1, y: 2 }, end: { x: 3, y: 4 },
    initialDocument: { rootUri: "file:///fixture/root.nui", documentVersion: 1 }, elementId: "point", operationId: null
  },
  pointerDispatches: [], canvasObservations: [], sourcePredicate: null, pipeline: emptyNativeReleasePipelineDiagnostic()
};

const testDriver = (
  events: string[],
  diagnosticSnapshot?: () => NativeReleaseDiagnosticSnapshot | null,
  recordTerminalFailure?: (reason: string) => void
) => ({
  prepare: vi.fn<NativeReleaseTrialDriver["prepare"]>(async (scenario) => { events.push(scenario); }),
  release: vi.fn<NativeReleaseTrialDriver["release"]>(async () => {
    events.push("release");
    return { status: "complete", timing };
  }),
  reset: vi.fn<NativeReleaseTrialDriver["reset"]>(async () => { events.push("reset"); }),
  dispose: vi.fn<NativeReleaseTrialDriver["dispose"]>(() => { events.push("dispose"); }),
  ...(diagnosticSnapshot ? { diagnosticSnapshot } : {}),
  ...(recordTerminalFailure ? { recordTerminalFailure } : {})
});

describe("native release trial sequencing", () => {
  it("settles before the first action and after every exact release, including the last", async () => {
    const events: string[] = [];
    const result = await runNativeReleaseTrials("smoke", testDriver(events));
    expect(result.trials.map(trial => [trial.scenario, trial.status])).toEqual([
      ["coordinate", "complete"], ["offset", "complete"], ["bezier", "complete"]
    ]);
    expect(events).toEqual(["reset", "coordinate", "release", "reset", "offset", "release", "reset", "bezier", "release", "reset", "dispose"]);
  });

  it("never tries another release or writes a reset after timeout with an uncertain Host state", async () => {
    const events: string[] = [];
    let terminalReason: string | null = null;
    const getSnapshot = vi.fn(() => {
      events.push("snapshot");
      return { ...snapshot, pipeline: { ...snapshot.pipeline, terminalFailure: terminalReason } };
    });
    const recordFailure = vi.fn((reason: string) => { events.push("terminal-failure"); terminalReason = reason; });
    const driver = testDriver(events, getSnapshot, recordFailure);
    driver.release.mockResolvedValueOnce({ status: "timeout", reason: "no Source observation" });
    const result = await runNativeReleaseTrials("measurement", driver);
    expect(result.trials).toEqual([
      { scenario: "coordinate", phase: "warmup", trial: 1, status: "timeout", reason: "no Source observation",
        diagnostics: { ...snapshot, pipeline: { ...snapshot.pipeline, terminalFailure: "no Source observation" } } }
    ]);
    expect(recordFailure).toHaveBeenCalledWith("no Source observation");
    expect(events.indexOf("terminal-failure")).toBeLessThan(events.indexOf("snapshot"));
    expect(events.indexOf("snapshot")).toBeLessThan(events.indexOf("dispose"));
    expect(getSnapshot).toHaveBeenCalledOnce();
    expect(driver.reset).toHaveBeenCalledTimes(1);
    expect(driver.dispose).toHaveBeenCalledOnce();
  });

  it("keeps successful trial shape and completion sequencing unchanged", async () => {
    const events: string[] = [];
    const getSnapshot = vi.fn(() => snapshot);
    const result = await runNativeReleaseTrials("smoke", testDriver(events, getSnapshot));
    expect(result.trials[0]).toEqual({ scenario: "coordinate", phase: "measured", trial: 1, status: "complete", timing });
    expect(result.trials[0]).not.toHaveProperty("diagnostics");
    expect(getSnapshot).not.toHaveBeenCalled();
    expect(events.slice(0, 5)).toEqual(["reset", "coordinate", "release", "reset", "offset"]);
  });

  it("preserves the measured entry and stops when its restore cannot settle", async () => {
    const driver = testDriver([]);
    driver.reset.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("restore graph mismatch"));
    const result = await runNativeReleaseTrials("smoke", driver);
    expect(result.resetFailure).toBe("restore graph mismatch");
    expect(result.trials).toHaveLength(1);
    expect(driver.prepare).toHaveBeenCalledOnce();
    expect(driver.dispose).toHaveBeenCalledOnce();
  });
});
