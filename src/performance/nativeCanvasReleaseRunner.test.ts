import { describe, expect, it, vi } from "vitest";
import { runNativeReleaseTrials, type NativeReleaseTrialDriver } from "./nativeCanvasReleaseRunner";
import type { NativeReleaseTiming } from "./nativeCanvasReleaseTrace";

const timing: NativeReleaseTiming = {
  operationId: 1, documentVersion: 2, sourceRevision: 2, graphRevision: 2, evaluationRequestRevision: 2,
  webview: {
    releaseToCommitPostMs: 1, releaseToNativeSourceMs: 2, releaseToHostAckMs: 3, releaseToGraphMs: 4,
    releaseToRustReadyMs: 5, releaseToFormalDrawMs: 6, releaseToFrameMs: 7
  },
  counts: { postedCommits: 1, observedRustEvaluations: 1, projectedDraws: 0 }
};

const testDriver = (events: string[]) => ({
  prepare: vi.fn<NativeReleaseTrialDriver["prepare"]>(async (scenario) => { events.push(scenario); }),
  release: vi.fn<NativeReleaseTrialDriver["release"]>(async () => {
    events.push("release");
    return { status: "complete", timing };
  }),
  reset: vi.fn<NativeReleaseTrialDriver["reset"]>(async () => { events.push("reset"); }),
  dispose: vi.fn<NativeReleaseTrialDriver["dispose"]>(() => { events.push("dispose"); })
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
    const driver = testDriver(events);
    driver.release.mockResolvedValueOnce({ status: "timeout", reason: "no Source observation" });
    const result = await runNativeReleaseTrials("measurement", driver);
    expect(result.trials).toEqual([
      { scenario: "coordinate", phase: "warmup", trial: 1, status: "timeout", reason: "no Source observation" }
    ]);
    expect(driver.reset).toHaveBeenCalledTimes(1);
    expect(driver.dispose).toHaveBeenCalledOnce();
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
