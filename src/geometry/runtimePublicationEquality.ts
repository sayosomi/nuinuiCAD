// Runtime results from the JSON wire are exact data, not approximate UI
// coordinates. Absent optional object properties are equivalent to explicit
// undefined; Set and Map order is deliberately not the paint/evaluation clock.
// Ordered runtime effects and arrays are checked where the owner declares them.
export const equalFinite = (left: unknown, right: unknown): boolean => {
  if (typeof left === "number" || typeof right === "number")
    return typeof left === "number" && typeof right === "number" && Number.isFinite(left) && Object.is(left, right);
  if (left === null || right === null || typeof left !== "object" || typeof right !== "object")
    return left === right;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length ||
        Object.keys(left).length !== left.length || Object.keys(right).length !== right.length) return false;
    // Sparse/mutated arrays are not JSON wire publications. Array.every
    // silently skips deleted indices, so check both indexed presences.
    for (let index=0;index<left.length;index++) {
      if (!Object.hasOwn(left,index)||!Object.hasOwn(right,index)||!equalFinite(left[index],right[index])) return false;
    }
    return true;
  }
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
