import { describe, expect, it } from "vitest";
import { assembleNativeReleaseResult, type NativeReleaseCaptureInput, type NativeReleaseTrial } from "./nativeCanvasReleaseResult";
import type { NativeReleaseTiming } from "./nativeCanvasReleaseTrace";

const timing = (operationId: number, ms: number): NativeReleaseTiming => ({
  operationId, documentVersion: operationId + 1, sourceRevision: operationId + 1,
  graphRevision: operationId + 1, evaluationRequestRevision: operationId + 1,
  webview: {
    releaseToCommitPostMs: ms, releaseToNativeSourceMs: ms, releaseToHostAckMs: ms,
    releaseToGraphMs: ms, releaseToRustReadyMs: ms, releaseToFormalDrawMs: ms, releaseToFrameMs: ms + 1
  },
  counts: { postedCommits: 1, observedRustEvaluations: 1, projectedDraws: 0 }
});
const input: NativeReleaseCaptureInput = {
  runId: "test", execution: "gui-free-harness", mode: "measurement",
  fixture: { id: "fixture", hash: "fixture-hash", fileSha256: {} },
  build: { gitCommit: "a".repeat(40), appVersion: "1", rustBinarySha256: "hash" },
  environment: {
    machine: { platform: "linux", arch: "test", osRelease: "test", cpuModel: "test", logicalCpuCount: 1 },
    webviewUserAgent: "test", renderSurface: null
  },
  trials: [], resetFailure: null
};
const sample = (phase: "warmup" | "measured", n: number): NativeReleaseTrial => ({
  scenario: "coordinate", phase, trial: n, status: "complete",
  timing: timing(phase === "warmup" ? 100 + n : n, phase === "warmup" ? 900 : n)
});

describe("native release evidence", () => {
  it("computes nearest-rank percentiles only from all 21 measurements, never warmups", () => {
    const trials = [
      ...Array.from({ length: 5 }, (_, i) => sample("warmup", i + 1)),
      ...Array.from({ length: 21 }, (_, i) => sample("measured", i + 1))
    ];
    const result = assembleNativeReleaseResult({ ...input, trials });
    expect(result.execution).toBe("gui-free-harness");
    expect(result.summaries[0]?.webview?.releaseToCommitPostMs).toMatchObject({ p50: 11, p95: 20, max: 21 });
    expect(result.summaries[1]).toMatchObject({ completed: 0, unmeasured: 26, webview: null });
  });

  it("retains raw smoke data without presenting a comparative p95", () => {
    const trials = [sample("measured", 1)];
    const result = assembleNativeReleaseResult({ ...input, mode: "smoke", trials });
    expect(result.trials).toEqual(trials);
    expect(result.summaries[0]).toMatchObject({ completed: 1, unmeasured: 0, webview: null });
  });

  it("makes timeout and unavailable phases explicit rather than injecting zeros", () => {
    const trials: NativeReleaseTrial[] = [{ scenario: "offset", phase: "measured", trial: 2, status: "timeout", reason: "no exact frame" }];
    const result = assembleNativeReleaseResult({ ...input, trials });
    expect(result.summaries[1]).toMatchObject({ timedOut: 1, unmeasured: 25, webview: null });
    expect(result.unavailable).toContain("physical-scanout");
  });

  it("rejects duplicate trial positions and operations, and nonmonotonic frame times", () => {
    const trial = sample("measured", 1);
    expect(() => assembleNativeReleaseResult({ ...input, trials: [trial, trial] })).toThrow("duplicate");
    expect(() => assembleNativeReleaseResult({ ...input, trials: [trial, { ...trial, trial: 2 }] })).toThrow("correlation");
    const broken = timing(1, 5);
    broken.webview.releaseToFrameMs = 4;
    expect(() => assembleNativeReleaseResult({
      ...input, trials: [{ ...trial, status: "complete", timing: broken }]
    })).toThrow("timing");
  });
});
