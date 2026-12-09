export type NativeReleaseSyncPhase = "pointerup" | "dispatch-mutation" | "module-patch" | "canonical-compile" | "root-model-commit";
export type NativeReleaseSyncSpan = { phase: NativeReleaseSyncPhase; durationMs: number };

type Scope = { now: () => number; spans: NativeReleaseSyncSpan[] };
let active: Scope | null = null;

/** Capture only synchronous work performed by the fixture's pointerup dispatch. */
export const recordNativeReleasePointerUp = (run: () => void, now = () => performance.now()): readonly NativeReleaseSyncSpan[] => {
  if (active) throw new Error("Native release synchronous capture cannot overlap");
  const scope = { now, spans: [] as NativeReleaseSyncSpan[] };
  active = scope;
  try {
    measureNativeReleaseWork("pointerup", run);
    return scope.spans;
  } finally {
    active = null;
  }
};

export const measureNativeReleaseWork = <T>(phase: NativeReleaseSyncPhase, run: () => T): T => {
  const scope = active;
  if (!scope) return run();
  const start = scope.now();
  try {
    return run();
  } finally {
    const durationMs = scope.now() - start;
    if (Number.isFinite(durationMs) && durationMs >= 0) scope.spans.push({ phase, durationMs });
  }
};
