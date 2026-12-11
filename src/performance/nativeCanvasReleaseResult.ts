import { BENCHMARK_PROTOCOL } from "./benchmarkContract";
import type { BenchmarkMachine, BenchmarkRenderSurface } from "./benchmarkResultSchema";
import { calculateBenchmarkStatistics, type BenchmarkStatistics } from "./benchmarkStatistics";
import type { NativeReleaseDiagnosticSnapshot, NativeReleaseTiming } from "./nativeCanvasReleaseTrace";

export const NATIVE_RELEASE_SCENARIOS = ["coordinate", "offset", "bezier"] as const;
export type NativeReleaseScenario = (typeof NATIVE_RELEASE_SCENARIOS)[number];
export type NativeReleaseCaptureMode = "smoke" | "measurement";
export type NativeReleaseExecution = "vscode-development-host" | "gui-free-harness";

export const nativeReleaseTrialCounts = (mode: NativeReleaseCaptureMode) => mode === "smoke"
  ? { warmup: 0, measured: 1 }
  : { warmup: BENCHMARK_PROTOCOL.warmupRuns, measured: BENCHMARK_PROTOCOL.trials };

type TrialPosition = { scenario: NativeReleaseScenario; phase: "warmup" | "measured"; trial: number };
export type NativeReleaseTrial = TrialPosition & (
  | { status: "complete"; timing: NativeReleaseTiming }
  | { status: "failed" | "timeout"; reason: string; diagnostics?: NativeReleaseDiagnosticSnapshot }
);

export type NativeReleaseCaptureInput = {
  runId: string;
  mode: NativeReleaseCaptureMode;
  execution: NativeReleaseExecution;
  fixture: { id: string; hash: string; fileSha256: Readonly<Record<string, string>> };
  build: { gitCommit: string; appVersion: string; rustBinarySha256: string };
  environment: {
    machine: BenchmarkMachine;
    webviewUserAgent: string;
    renderSurface: BenchmarkRenderSurface | null;
  };
  trials: readonly NativeReleaseTrial[];
  resetFailure: string | null;
};

const WEBVIEW_METRICS = [
  "releaseToCommitPostMs", "releaseToNativeSourceMs", "releaseToHostAckMs", "releaseToGraphMs",
  "releaseToRustReadyMs", "releaseToFormalDrawMs", "releaseToFrameMs"
] as const satisfies readonly (keyof NativeReleaseTiming["webview"])[];

type Summary = {
  scenario: NativeReleaseScenario;
  completed: number;
  failed: number;
  timedOut: number;
  unmeasured: number;
  webview: Record<keyof NativeReleaseTiming["webview"], BenchmarkStatistics> | null;
};

/** Keep raw smoke/failure data, but publish percentiles only for whole successful case matrices. */
export const assembleNativeReleaseResult = (input: NativeReleaseCaptureInput) => {
  const counts = nativeReleaseTrialCounts(input.mode);
  const trialKeys = new Set<string>();
  const operationIds = new Set<number>();
  for (const trial of input.trials) {
    const key = `${trial.scenario}/${trial.phase}/${trial.trial}`;
    if (!NATIVE_RELEASE_SCENARIOS.includes(trial.scenario) ||
        (trial.phase !== "warmup" && trial.phase !== "measured") ||
        !Number.isSafeInteger(trial.trial) || trial.trial < 1 ||
        trial.trial > counts[trial.phase] || trialKeys.has(key)) {
      throw new Error(`Invalid or duplicate native release trial: ${key}`);
    }
    trialKeys.add(key);
    if (trial.status !== "complete") continue;
    const { timing } = trial;
    if (!Number.isSafeInteger(timing.operationId) || operationIds.has(timing.operationId) ||
        WEBVIEW_METRICS.some(metric => !Number.isFinite(timing.webview[metric]) || timing.webview[metric] < 0) ||
        timing.webview.releaseToFrameMs < timing.webview.releaseToFormalDrawMs) {
      throw new Error(`Invalid native release correlation or timing: ${key}`);
    }
    operationIds.add(timing.operationId);
  }
  const summaries = NATIVE_RELEASE_SCENARIOS.map((scenario): Summary => {
    const trials = input.trials.filter(trial => trial.scenario === scenario);
    const successful = trials.flatMap(trial => trial.phase === "measured" && trial.status === "complete" ? [trial.timing] : []);
    const failed = trials.filter(trial => trial.status === "failed").length;
    const timedOut = trials.filter(trial => trial.status === "timeout").length;
    const unmeasured = counts.warmup + counts.measured - trials.length;
    const eligible = input.mode === "measurement" && input.resetFailure === null && failed === 0 && timedOut === 0 && unmeasured === 0;
    return {
      scenario, completed: successful.length, failed, timedOut, unmeasured,
      webview: eligible ? Object.fromEntries(WEBVIEW_METRICS.map(metric => [
        metric, calculateBenchmarkStatistics(successful.map(sample => sample.webview[metric]))
      ])) as Summary["webview"] : null
    };
  });
  return {
    schema: "native-canvas-release-v1" as const, ...input, summaries,
    // Only filled timings are emitted; unobserved phases are not zero.
    unavailable: [
      "physical-scanout", "inside-rust-process",
      ...(!input.trials.some(trial => trial.status === "complete" && trial.timing.host)
        ? ["host-domain-breakdown"] : [])
    ]
  };
};
export type NativeReleaseCaptureResult = ReturnType<typeof assembleNativeReleaseResult>;
