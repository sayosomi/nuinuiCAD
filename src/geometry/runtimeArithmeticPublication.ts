/** Existing independent construction-publication arithmetic sanity bound.
 * Never use this as an identity, key census, branch or unchanged-runtime
 * comparison. Exact native witness comparisons remain exact. */
export const finiteArithmeticPublicationMatches = (expected: number, actual: number): boolean =>
  Number.isFinite(expected) &&
  Number.isFinite(actual) &&
  Math.abs(expected - actual) <= Math.max(1e-10, Math.abs(expected) * Number.EPSILON * 4);
