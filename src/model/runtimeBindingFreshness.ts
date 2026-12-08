// Canonical freshness rule for presenting resolved runtime binding values.
// Callers supply source-dirty and evaluation-stale state from their own view.
export type RuntimeBindingFreshnessInput = {
  /** True when the live source text has advanced past the last successful
   * compile (a fatal parse/compile error is currently blocking a fresh
   * document) - the compiled document being read is a last-good document. */
  isSourceDirty: boolean;
  /** True when the evaluation result being read does not correspond to the
   * current compiled-document revision (pending/in-flight, || a genuinely
   * stale async result). */
  isEvaluationStale: boolean;
};

/**
 * Both conditions must be false before a resolved binding value may be
 * shown. If freshness cannot be proven, the caller must fall back to its own
 * defined "unknown"/literal-only default instead of displaying a value that
 * might be stale.
 */
export const isRuntimeBindingDisplayFresh = ({ isSourceDirty, isEvaluationStale }: RuntimeBindingFreshnessInput): boolean =>
  !isSourceDirty && !isEvaluationStale;
