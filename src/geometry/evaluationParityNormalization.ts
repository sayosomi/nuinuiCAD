/** Production evaluator parity normalization. This comparison is not an
 * identity or exact runtime publication witness. */
export const normalizeEvaluationPayloadForComparison = (value: unknown): unknown => {
  if (typeof value === "number") {
    const normalized = Math.round(value * 1e7) / 1e7;
    return Object.is(normalized, -0) ? 0 : normalized;
  }
  if (Array.isArray(value)) {
    return value.map(normalizeEvaluationPayloadForComparison);
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, nested]) => nested !== undefined)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, nested]) => [key, normalizeEvaluationPayloadForComparison(nested)])
    );
  }
  return value;
};

