// Runtime results from the JSON wire are exact data, not approximate UI
// coordinates. Absent optional object properties are equivalent to explicit
// undefined; Set and Map order is deliberately not the paint/evaluation clock.
// Ordered runtime effects and arrays are checked where the owner declares them.
export const equalFinite = (left: unknown, right: unknown): boolean => {
  if (typeof left === "number" || typeof right === "number")
    return typeof left === "number" && typeof right === "number" && Number.isFinite(left) && Object.is(left, right);
  if (left === null || right === null || typeof left !== "object" || typeof right !== "object")
    return left === right;
  if (Array.isArray(left) || Array.isArray(right))
    return Array.isArray(left) && Array.isArray(right) && left.length === right.length &&
      left.every((item, index) => equalFinite(item, right[index]));
  if (left instanceof Map || right instanceof Map)
    return left instanceof Map && right instanceof Map && left.size === right.size &&
      [...left].every(([id, value]) => typeof id === "string" && right.has(id) && equalFinite(value, right.get(id)));
  if (left instanceof Set || right instanceof Set)
    return left instanceof Set && right instanceof Set && left.size === right.size &&
      [...left].every(id => typeof id === "string" && right.has(id));
  if (Object.getPrototypeOf(left) !== Object.prototype || Object.getPrototypeOf(right) !== Object.prototype)
    return false;
  const entries = (record: object) => Object.entries(record)
    .filter(([, value]) => value !== undefined)
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  return equalFinite(entries(left), entries(right));
};


export type OrderReversal<Id> = { behindBefore: Id; inFrontBefore: Id };

/** Compare the production paint sequence, not evaluation order. No
 * non-target relative order or relative order among targets may change. */
export const isolatedOrderReversals = <Id extends string>(
  before: readonly Id[], after: readonly Id[], moved: ReadonlySet<Id>
): OrderReversal<Id>[] | null => {
  const old = new Set(before), rank = new Map(after.map((id, index) => [id, index]));
  if (old.size !== before.length || rank.size !== after.length || before.length !== after.length ||
      before.some(id => !rank.has(id)) ||
      !equalFinite(before.filter(id => !moved.has(id)), after.filter(id => !moved.has(id))) ||
      !equalFinite(before.filter(id => moved.has(id)), after.filter(id => moved.has(id)))) return null;

  const reversals: OrderReversal<Id>[] = [];
  const unchanged = before.filter(id => !moved.has(id));
  const prior = new Map(before.map((id, index) => [id, index]));
  for (const id of before.filter(id => moved.has(id))) {
    for (const other of unchanged) {
      const wasBehind = prior.get(id)! < prior.get(other)!;
      if (wasBehind === (rank.get(id)! < rank.get(other)!)) continue;
      reversals.push(wasBehind
        ? { behindBefore: id, inFrontBefore: other }
        : { behindBefore: other, inFrontBefore: id });
    }
  }
  return reversals;
};
