export type AscendingRangeValuesResult =
  | { values: number[] }
  | { error: "non-finite-min" | "non-finite-max" | "non-finite-step" | "min-greater-than-max" | "non-positive-step" | "iteration-limit" };

export const MAX_ASCENDING_RANGE_VALUES=1000;

/** Evaluate the canonical ascending min/max/step range without clamping. */
export const ascendingRangeValues = (
  min: number,
  max: number,
  step: number
): AscendingRangeValuesResult => {
  if (!Number.isFinite(min)) return { error: "non-finite-min" };
  if (!Number.isFinite(max)) return { error: "non-finite-max" };
  if (!Number.isFinite(step)) return { error: "non-finite-step" };
  // Numeric ranges require ascending bounds. Empty collection sources are
  // handled by the collection iteration path instead.
  if (min > max) return { error: "min-greater-than-max" };
  if (step <= 0) return { error: "non-positive-step" };

  const values: number[] = [];
  for (let iterationIndex = 0; ; iterationIndex += 1) {
    const value = min + iterationIndex * step;
    if (!(value <= max)) break;
    values.push(value);
    if (values.length > MAX_ASCENDING_RANGE_VALUES) return { error: "iteration-limit" };
  }
  return { values };
};
