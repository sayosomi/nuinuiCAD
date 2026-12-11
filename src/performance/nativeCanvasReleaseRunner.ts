import {
  NATIVE_RELEASE_SCENARIOS,
  nativeReleaseTrialCounts,
  type NativeReleaseCaptureMode,
  type NativeReleaseScenario,
  type NativeReleaseTrial
} from "./nativeCanvasReleaseResult";
import type { NativeReleaseDiagnosticSnapshot, NativeReleaseTiming } from "./nativeCanvasReleaseTrace";

export type NativeReleaseTrialDriver = {
  /** Select target and perform pointer-down/move before the release observer is armed. */
  prepare: (scenario: NativeReleaseScenario, phase: "warmup" | "measured", trial: number) => Promise<void>;
  /** Arm the observer immediately before pointerup; resolve only after the exact formal frame. */
  release: () => Promise<{ status: "complete"; timing: NativeReleaseTiming } | { status: "failed" | "timeout"; reason: string }>;
  /** Restore original text through the Host and wait for authoritative Source, Rust and draw. */
  reset: () => Promise<void>;
  /** Disarm observers and abandon the pointer without posting a second release. */
  dispose: () => void;
  /** Snapshot only the active/last trial's opt-in diagnostic observations. */
  diagnosticSnapshot?: () => NativeReleaseDiagnosticSnapshot | null;
  /** Record the runner's terminal timeout/failure before the snapshot is copied. */
  recordTerminalFailure?: (reason: string) => void;
};

const errorMessage = (error: unknown) => error instanceof Error ? error.message : String(error);

/** A failed or ambiguous restore invalidates subsequent trials in this run. */
export const runNativeReleaseTrials = async (
  mode: NativeReleaseCaptureMode,
  driver: NativeReleaseTrialDriver
): Promise<{ trials: readonly NativeReleaseTrial[]; resetFailure: string | null }> => {
  const counts = nativeReleaseTrialCounts(mode);
  const trials: NativeReleaseTrial[] = [];
  try {
    // The initial fixture must be authoritative and formally drawn too.
    await driver.reset();
    for (const scenario of NATIVE_RELEASE_SCENARIOS) {
      for (const phase of ["warmup", "measured"] as const) {
        for (let trial = 1; trial <= counts[phase]; trial++) {
          try {
            await driver.prepare(scenario, phase, trial);
            const result = await driver.release();
            if (result.status === "complete") {
              trials.push({ scenario, phase, trial, ...result });
            } else {
              driver.recordTerminalFailure?.(result.reason);
              const diagnostics = driver.diagnosticSnapshot?.() ?? undefined;
              trials.push({ scenario, phase, trial, ...result, ...(diagnostics ? { diagnostics } : {}) });
            }
          } catch (error) {
            const reason = errorMessage(error);
            driver.recordTerminalFailure?.(reason);
            const diagnostics = driver.diagnosticSnapshot?.() ?? undefined;
            trials.push({ scenario, phase, trial, status: "failed", reason,
              ...(diagnostics ? { diagnostics } : {}) });
          }
          const result = trials.at(-1)!;
          // Do not guess whether a timed out or rejected commit still has work
          // in flight. Keep its raw evidence and stop rather than writing a reset
          // over an operation we cannot correlate.
          if (result.status !== "complete") return { trials, resetFailure: null };
          await driver.reset();
        }
      }
    }
    return { trials, resetFailure: null };
  } catch (error) {
    return { trials, resetFailure: errorMessage(error) };
  } finally {
    driver.dispose();
  }
};
