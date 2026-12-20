/** Bounded binary64 exact predicates for tangentAngle only. Any limit is
 * uncertainty, not evidence for or against a common station. */
const zero = BigInt(0), one = BigInt(1), two = BigInt(2), three = BigInt(3);
const max = (one << BigInt(127)) - one;
class ExactLimit extends Error {}
const fit = (n: bigint) => { if (n < -max || n > max) throw new ExactLimit(); return n; };
const add = (a: bigint, b: bigint) => fit(a + b);
const sub = (a: bigint, b: bigint) => fit(a - b);
const mul = (a: bigint, b: bigint) => fit(a * b);

const view = new DataView(new ArrayBuffer(8));
function dyadic(value: number): [bigint, number] {
  if (!Number.isFinite(value)) throw new ExactLimit();
  view.setFloat64(0, value);
  const high = view.getUint32(0), low = view.getUint32(4);
  const exponent = (high >>> 20) & 2047;
  let m = (BigInt(high & 0xfffff) << BigInt(32)) + BigInt(low);
  if (exponent) m += one << BigInt(52);
  if (!m) return [zero, 0];
  let e = exponent ? exponent - 1075 : -1074;
  while ((m & one) === zero) { m >>= one; e++; }
  return [(high >>> 31) ? -m : m, e];
}
const align = (values: readonly number[]): { terms: bigint[]; exponent: number } => {
  const pairs = values.map(dyadic);
  const nonzero = pairs.filter(([m]) => m).map(([, e]) => e);
  const exponent = nonzero.length ? Math.min(...nonzero) : 0;
  return { terms: pairs.map(([m, e]) => {
    if (!m) return zero;
    if (e - exponent >= 127) throw new ExactLimit();
    return fit(m << BigInt(e - exponent));
  }), exponent };
};
export const exactTangentPredicate = <T>(fn: () => T): T | undefined => {
  try { return fn(); } catch (err) { if (err instanceof ExactLimit) return undefined; throw err; }
};
type Point = { x: number; y: number };

/** Direction of AB versus CD; a proved zero determinant still needs the
 * sign of a nonzero component, never a tolerant angle comparison. */
export function directedCollinearity(a: Point, b: Point, c: Point, d: Point): boolean | undefined {
  return exactTangentPredicate(() => {
    const { terms: [ax, bx, cx, dx] } = align([a.x, b.x, c.x, d.x]);
    const { terms: [ay, by, cy, dy] } = align([a.y, b.y, c.y, d.y]);
    const x = sub(bx, ax), y = sub(by, ay), u = sub(dx, cx), v = sub(dy, cy);
    if (mul(x, v) !== mul(y, u)) return false;
    if (x && u) return (x > zero) === (u > zero);
    if (y && v) return (y > zero) === (v > zero);
    throw new ExactLimit();
  });
}
export function exactRadialDistance(a: number, b: number, radius: number): boolean | undefined {
  return exactTangentPredicate(() => {
    const { terms: [aa, bb, r] } = align([a, b, radius]);
    const difference = sub(aa, bb);
    return (difference < zero ? -difference : difference) === r;
  });
}
export function sameAnalyticAngle(a: number, da: number, oa: number, b: number, db: number, ob: number): boolean | undefined {
  return exactTangentPredicate(() => {
    const { terms: [x, y, tx, u, v, tu, period] } = align([a, da, oa, b, db, ob, 360]);
    return sub(add(add(x, y), tx), add(add(u, v), tu)) % period === zero;
  });
}
export function insideSignedSweep(radial: number, start: number, sweep: number, radialOffset = 0): boolean | undefined {
  return exactTangentPredicate(() => {
    const { terms: [p, dp, a, s, period] } = align([radial, radialOffset, start, sweep, 360]);
    const angle = add(p, dp);
    const d = (s > zero ? sub(angle, a) : sub(a, angle)) % period;
    const progress = d < zero ? add(d, period) : d;
    return progress > zero && progress < abs(s);
  });
}
const abs = (n: bigint) => n < zero ? -n : n;
const div = (a: bigint, b: bigint): bigint => b ? div(b, a % b) : a;
function primitive(p: bigint[]): bigint[] {
  while (p.length && p.at(-1) === zero) p.pop();
  const factor = p.reduce((v, n) => div(v, abs(n)), zero);
  return factor > one ? p.map(n => n / factor) : p;
}
function commonPolynomial(x: bigint[], y: bigint[]): bigint[] {
  while (y.length) {
    if (y.length === 1) return [one];
    while (x.length >= y.length) {
      const a = x.at(-1)!, b = y.at(-1)!, shift = x.length - y.length;
      x = primitive(x.map((coefficient, i) => sub(mul(coefficient, b), i < shift ? zero : mul(a, y[i - shift]))));
    }
    [x, y] = [y, x];
  }
  return x;
}
const sign = (n: bigint) => n < zero ? -1 : n > zero ? 1 : 0;
/** Has any new station after dividing out x=0 (oriented known P). */
function rootAfterZero(p: bigint[]): boolean {
  if (!p.length) return true;
  while (p[0] === zero) p = p.slice(1);
  if (p.length <= 1) return false;
  const start = sign(p[0]), end = sign(p.reduce(add, zero));
  if (!end || start !== end) return true;
  if (p.length === 2) return false;
  const [c,b,a] = p;
  let n = -b, d = mul(two, a);
  if (d < zero) { n = -n; d = -d; }
  if (!(zero < n && n < d)) return false;
  const turn = sign(add(add(mul(mul(a,n),n),mul(mul(b,n),d)),mul(mul(c,d),d)));
  return !turn || turn !== start;
}
export function cubicHasSecondEndpointHit(
  startsAtQuery: boolean, start: Point, control1: Point, control2: Point, end: Point
): boolean | undefined {
  return exactTangentPredicate(() => {
    const controls = startsAtQuery ? [start,control1,control2,end] : [end,control2,control1,start];
    if (controls.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y))) throw new ExactLimit();
    // All three non-query Bernstein weights are positive in the open
    // interval. A one-sided control hull proves no internal re-passage.
    // The opposite endpoint must also be distinct from the query.
    const [query, ...other] = controls;
    const oneSide = (key: "x" | "y") => other[2][key] !== query[key] &&
      (other.every(pt => pt[key] >= query[key]) || other.every(pt => pt[key] <= query[key]));
    if (oneSide("x") || oneSide("y")) return false;
    const axis = (key: "x" | "y") => {
      const { terms: [p, a, b, c] } = align(controls.map(pt => pt[key]));
      const u = sub(a,p), v = sub(b,p), w = sub(c,p);
      return primitive([mul(three,u),mul(three,sub(v,mul(two,u))),add(sub(mul(three,u),mul(three,v)),w)]);
    };
    return rootAfterZero(commonPolynomial(axis("x"),axis("y")));
  });
}

/** Synthetic division by u−numerator for u=denominator*t, entirely over
 * exact integer coefficients. Missing factor is a proved non-match. */
function removeRationalRoot(p: bigint[], numerator: bigint, denominator: bigint): bigint[] | null {
  if (!p.length) return [];
  const degree = p.length - 1;
  if (!degree) return null;
  const power = (n: number) => fit(denominator ** BigInt(n));
  const quotient = [p[degree]];
  for (let i = degree - 1; i >= 1; i--) {
    quotient.unshift(add(mul(p[i], power(degree - i)), mul(numerator, quotient[0])));
  }
  if (add(mul(p[0], power(degree)), mul(numerator, quotient[0])) !== zero) return null;
  return primitive(quotient.map((n, i) => mul(n, power(i))));
}

/** No tolerance creates a proof. A finite interior candidate must be
 * exactly a root of both coordinate polynomials before testing repeats. */
export function certifyCubicTangentInterior(
  start: Point, control1: Point, control2: Point, end: Point, query: Point, t: number
): "not-at-station" | "unique" | "repeat" | undefined {
  return exactTangentPredicate(() => {
    if (!(t > 0 && t < 1)) return "not-at-station";
    const [n, exponent] = dyadic(t);
    if (exponent >= 0 || exponent <= -127) throw new ExactLimit();
    const d = one << BigInt(-exponent);
    const factor = (key: "x" | "y") => {
      const { terms: [p, a, b, c, q] } = align([start[key], control1[key], control2[key], end[key], query[key]]);
      const u = sub(a,p), v = sub(b,p), w = sub(c,p);
      return removeRationalRoot(primitive([sub(p,q), mul(three,u), mul(three,sub(v,mul(two,u))), add(sub(mul(three,u),mul(three,v)),w)]), n, d);
    };
    const x = factor("x");
    if (x === null) return "not-at-station";
    const y = factor("y");
    if (y === null) return "not-at-station";
    let other = commonPolynomial(x,y);
    while (other.length) {
      const next = removeRationalRoot(other,n,d);
      if (next === null) break;
      other = next;
    }
    return other[0] === zero || rootAfterZero(other) ? "repeat" : "unique";
  });
}

/** Exact derivative numerator with a common positive scale for x and y.
 * The caller must already have proved the station and its uniqueness. */
export function firstExactCubicDerivative(start: Point, c1: Point, c2: Point, end: Point, t: number):
    { order: number; vector: Point } | undefined {
  return exactTangentPredicate(() => {
    const [n, exponent] = dyadic(t);
    if (!(t >= 0 && t <= 1) || exponent > 0 || exponent <= -127) throw new ExactLimit();
    const d = one << BigInt(-exponent);
    const { terms } = align([start.x,c1.x,c2.x,end.x,start.y,c1.y,c2.y,end.y]);
    const axis = ([a,b,c,z]: bigint[]) => {
      const u = sub(b,a), v = sub(c,a), w = sub(z,a);
      return [mul(three,u), mul(three,sub(v,mul(two,u))), add(sub(mul(three,u),mul(three,v)),w)];
    };
    const [x,y] = [axis(terms.slice(0,4)), axis(terms.slice(4))];
    const derivative = ([a,b,c]: bigint[], order: number) => order === 1
      ? add(add(mul(mul(a,d),d),mul(mul(mul(two,b),n),d)),mul(mul(mul(three,c),n),n))
      : order === 2 ? add(mul(mul(two,b),d),mul(mul(BigInt(6),c),n)) : mul(BigInt(6),c);
    for (const order of [1,2,3]) {
      const dx = derivative(x,order), dy = derivative(y,order);
      if (dx !== zero || dy !== zero) return { order, vector:{ x:Number(dx), y:Number(dy) } };
    }
    return undefined;
  });
}
