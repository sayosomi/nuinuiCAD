import {
  NATIVE_RELEASE_SCENARIOS,
  nativeReleaseTrialCounts,
  type NativeReleaseCaptureMode,
  type NativeReleaseScenario,
  type NativeReleaseTrial
} from "./nativeCanvasReleaseResult";
import type { NativeReleaseTiming } from "./nativeCanvasReleaseTrace";

export type NativeReleaseTrialDriver = {
  /** Select target and perform pointer-down/move before the release observer is armed. */
  prepare: (scenario: NativeReleaseScenario) => Promise<void>;
  /** Arm the observer immediately before pointerup; resolve only after the exact formal frame. */
  release: () => Promise<{ status: "complete"; timing: NativeReleaseTiming } | { status: "failed" | "timeout"; reason: string }>;
  /** Restore original text through the Host and wait for authoritative Source, Rust and draw. */
  reset: () => Promise<void>;
  /** Disarm observers and abandon the pointer without posting a second release. */
  dispose: () => void;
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
            await driver.prepare(scenario);
            const result = await driver.release();
            trials.push({ scenario, phase, trial, ...result });
          } catch (error) {
            trials.push({ scenario, phase, trial, status: "failed", reason: errorMessage(error) });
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
