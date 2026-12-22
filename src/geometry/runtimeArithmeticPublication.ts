/** Existing independent construction-publication arithmetic sanity bound.
 * Never use this as an identity, key census, branch or unchanged-runtime
 * comparison. Exact native witness comparisons remain exact. */
export const finiteArithmeticPublicationMatches = (expected: number, actual: number): boolean =>
  Number.isFinite(expected) &&
  Number.isFinite(actual) &&
  Math.abs(expected - actual) <= Math.max(1e-10, Math.abs(expected) * Number.EPSILON * 4);

const record = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;

/** Compare the independently constructed receiver to the native publication.
 * Coordinates have floating point parity tolerance, not identity tolerance.
 * Every expected construction field, including anchors, other numeric
 * fields, and Bézier knot controls, is required. Native may attach extra
 * presentation metadata, which cannot replace a required field. */
export const sameConstructionPublication=(expected:unknown,actual:unknown):boolean=>{
  if(typeof expected==="number")return typeof actual==="number"&&finiteArithmeticPublicationMatches(expected,actual);
  if(Array.isArray(expected))return Array.isArray(actual)&&expected.length===actual.length&&
    expected.every((item,index)=>sameConstructionPublication(item,actual[index]));
  const value=record(expected),native=record(actual);
  if(value)return !!native&&Object.entries(value).every(([key,item])=>Object.hasOwn(native,key)&&sameConstructionPublication(item,native[key]));
  return expected===actual;
};
