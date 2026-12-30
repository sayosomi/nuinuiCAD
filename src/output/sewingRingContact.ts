import { gap, sample, sampleCount, type Path, type Span, type XY } from "./sewingOutline";

export const turn = (a: XY, b: XY, c: XY) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

// Maximum deviation from a chord over parameter interval h is bounded by
// h² max |p''| / 8. For cubics p'' is linear. Keep the bound so a tangent
// contact between two receiver samples cannot slip through a polygon test.
function deviation(s: Span, h: number) {
  const { start, end, control, arc } = s;
  if (arc) return (gap(start, arc.center) * (((arc.sweepDeg * Math.PI) / 180) * h) ** 2) / 8;
  if (!control) return 0;
  const [c, d] = control;
  const second = (a: XY, b: XY, c: XY) => Math.hypot(a[0] - 2 * b[0] + c[0], a[1] - 2 * b[1] + c[1]);
  return 0.75 * h * h * Math.max(second(start, c, d), second(c, d, end));
}

function chord(a: XY, b: XY, margin: number, span: Span, t: number, h: number) {
  return {
    a,
    b,
    margin,
    span,
    t,
    h,
    xmin: Math.min(a[0], b[0]) - margin,
    xmax: Math.max(a[0], b[0]) + margin,
    ymin: Math.min(a[1], b[1]) - margin,
    ymax: Math.max(a[1], b[1]) + margin,
  };
}
type Edge = ReturnType<typeof chord>;
export type Edges = Edge[];

// A slit is open. Closing a one-span ring would collapse it to a point.
export function lineEdge(span: Span): Edges {
  return [chord(span.start, span.end, 0, span, 0, 1)];
}

// The receiver closes each section against the start of the next section.
export function edges(paths: Path[]) {
  const result: Edges = [];
  for (const [i, path] of paths.entries()) {
    const next = paths[(i + 1) % paths.length].section.start;
    let j = 0;
    for (const span of path.parts) {
      const count = sampleCount(span);
      const margin = deviation(span, 1 / count);
      for (let k = 0; k < count; k++, j++) {
        const end = j + 1 === path.points.length - 1 ? next : path.points[j + 1];
        result.push(chord(path.points[j], end, margin, span, k / count, 1 / count));
      }
    }
  }
  return result;
}

function split(s: Edge) {
  const h = s.h / 2;
  const mid = sample(s.span, s.t + h);
  return [chord(s.a, mid, s.margin / 4, s.span, s.t, h), chord(mid, s.b, s.margin / 4, s.span, s.t + h, h)];
}

function meets(e: Edge, f: Edge, sampled = true): boolean {
  if (f.xmax < e.xmin || e.xmax < f.xmin || f.ymax < e.ymin || e.ymax < f.ymin) return false;
  const { a, b } = e,
    { a: c, b: d } = f;
  const ac = turn(a, b, c),
    ad = turn(a, b, d),
    ca = turn(c, d, a),
    cb = turn(c, d, b);
  const clearance = e.margin + f.margin;
  const apart = (x: number, y: number, length: number) =>
    x * y > 0 && Math.min(Math.abs(x), Math.abs(y)) > clearance * length;
  if (apart(ac, ad, gap(a, b)) || apart(ca, cb, gap(c, d))) return false;
  if (clearance < 1e-12) return true;
  // Reject an intersection of the sampled chords too. Those are precisely
  // the edges sent to the receiver's polygon validator.
  if (
    sampled &&
    ac * ad <= 0 &&
    ca * cb <= 0 &&
    Math.max(Math.min(a[0], b[0]), Math.min(c[0], d[0])) <= Math.min(Math.max(a[0], b[0]), Math.max(c[0], d[0])) &&
    Math.max(Math.min(a[1], b[1]), Math.min(c[1], d[1])) <= Math.min(Math.max(a[1], b[1]), Math.max(c[1], d[1]))
  )
    return true;
  if (e.span === f.span) return false; // Injectivity was checked on the entire primitive.
  const [s, other] = e.margin >= f.margin ? [e, f] : [f, e];
  return split(s).some((part) => meets(part, other, false));
}

// A strictly positive combination of vectors on each side cannot be
// parallel to one on the other if all cross products have the same weak
// sign, with at least one strict. Zero handles are allowed in either set.
const difference = (a: XY, b: XY): XY => [a[0] - b[0], a[1] - b[1]];
function ordered(a: XY[], b: XY[], roundoff: number) {
  let direction = 0;
  for (const p of a)
    for (const q of b) {
      const cross = p[0] * q[1] - p[1] * q[0];
      // The vectors are differences of rounded coordinates. In particular
      // a nominally zero handle can retain the residual of sin(π).
      if (Math.abs(cross) <= roundoff * (Math.hypot(...p) + Math.hypot(...q))) continue;
      const sign = Math.sign(cross);
      if (direction && sign && direction !== sign) return false;
      direction ||= sign;
    }
  return direction !== 0;
}

function separatedControls(left: Edge, right: Edge) {
  const tip = left.b;
  function rays({ control, arc }: Span, end: XY, reverse: boolean): XY[] {
    if (arc) {
      // The initial arc interval is shorter than a half turn. Each
      // displacement combines the outgoing tangent and inward radius.
      const [x, y] = difference(arc.center, tip);
      const sign = Math.sign(arc.sweepDeg) * (reverse ? -1 : 1);
      return [
        [sign * y, -sign * x],
        [x, y],
      ];
    }
    if (!control) return [difference(end, tip)];
    const [p, q] = control;
    return (reverse ? [q, p, end] : [p, q, end]).map((v) => difference(v, tip));
  }
  const a = rays(left.span, left.span.start, true);
  const b = rays(right.span, right.span.end, false);
  const scale = Math.max(Math.hypot(...tip), ...a.map((v) => Math.hypot(...v)), ...b.map((v) => Math.hypot(...v)));
  const roundoff = 16 * Number.EPSILON * scale;
  if (ordered(a, b, roundoff)) return true;
  if (a.length !== 3 || b.length !== 3) return false;
  // At any interior t the difference A(t)-B(t) combines corresponding
  // control differences. At a crossing it would have to equal an increment
  // along one cubic, hence be parallel to a combination of its polygon edges.
  const delta = a.map((p, i) => difference(p, b[i]));
  const increments = (v: XY[]) => [v[0], difference(v[1], v[0]), difference(v[2], v[1])];
  return ordered(delta, increments(a), roundoff) || ordered(delta, increments(b), roundoff);
}

// At a common tangent, even valid legs become arbitrarily close to one
// another. Express each as a graph y(x) along a monotone coordinate from
// the join. If the first derivative ranges overlap, compare curvature and
// higher derivatives before resorting to chord subdivision.
function graph(edge: Edge, reverse: boolean, axis: number, sign: number) {
  const { control, arc } = edge.span;
  const [tip, end] = reverse ? [edge.b, edge.span.start] : [edge.a, edge.span.end];
  // Derivatives of each coordinate in increasing powers of t. For an arc
  // t = tan(angle/2), with common denominator (1+t²)².
  const h = arc ? Math.tan((Math.abs(arc.sweepDeg) * Math.PI * edge.h) / 360) : edge.h;
  function velocity(i: number) {
    if (arc) {
      const radius = tip[i] - arc.center[i];
      const tangent =
        (tip[1 - i] - arc.center[1 - i]) * (i === 0 ? -1 : 1) * Math.sign(arc.sweepDeg) * (reverse ? -1 : 1);
      return [2 * tangent, -4 * radius, -2 * tangent];
    }
    if (!control) return [end[i] - tip[i]];
    const p = control[reverse ? 1 : 0][i],
      q = control[reverse ? 0 : 1][i];
    const u = p - tip[i],
      v = q - p,
      w = end[i] - q;
    return [3 * u, 6 * (v - u), 3 * (w - 2 * v + u)];
  }
  const dx = velocity(axis).map((x) => sign * x);
  const speed = dx[0];
  if (!(speed > 0)) return;
  const w = dx.map((c) => c / speed);
  let n = velocity(1 - axis).map((c) => c / speed);
  const variation = (p: number[]) => p.reduce((sum, c, i) => (i === 0 ? 0 : sum + Math.abs(c) * h ** i), 0);
  const width = variation(w);
  if (!(width < 1)) return; // x must advance throughout this interval.
  let k = 1;
  return {
    range() {
      const d = variation(n);
      const values = [n[0] - d, n[0] + d].flatMap((a) => [a / (1 - width) ** k, a / (1 + width) ** k]);
      return { start: n[0], min: Math.min(...values), max: Math.max(...values) };
    },
    next() {
      // d/dx of n/w^k has numerator (n'w - k n w') / speed,
      // multiplied by (1+t²)² for arcs, and denominator w^(k+2).
      const result = Array(n.length + w.length + (arc ? 4 : 0)).fill(0) as number[];
      n.forEach((a, i) =>
        w.forEach((b, j) => {
          if (i + j === 0) return;
          const value = ((i - k * j) * a * b) / speed,
            degree = i + j - 1;
          result[degree] += value;
          if (arc) {
            result[degree + 2] += 2 * value;
            result[degree + 4] += value;
          }
        })
      );
      n = result;
      k += 2;
    },
  };
}

function separateTangents(left: Edge, right: Edge) {
  const { a, b } = left;
  const axis = Math.abs(a[0] - b[0]) > Math.abs(a[1] - b[1]) ? 0 : 1;
  const sign = Math.sign(a[axis] - b[axis]);
  const l = graph(left, true, axis, sign),
    r = graph(right, false, axis, sign);
  if (!l || !r) return false;
  let direction = 0;
  // Integrating a strict derivative difference preserves its sign when
  // all lower differences at the join are zero or have that same sign.
  // Two distinct cubics have order of contact at most nine.
  for (let order = 1; order <= 9; order++) {
    const u = l.range(),
      v = r.range();
    // Reflection and a 90° direction can leave a few ulps instead of zero.
    const roundoff = 32 * Number.EPSILON * Math.max(1, Math.abs(u.start), Math.abs(v.start));
    const atTip = Math.abs(u.start - v.start) <= roundoff ? 0 : Math.sign(u.start - v.start);
    if (direction && atTip && direction !== atTip) return false;
    direction ||= atTip;
    if (u.min - v.max > roundoff || v.min - u.max > roundoff) return true;
    l.next();
    r.next();
  }
  return false;
}

// At a shared endpoint only the endpoint itself is exempt. The interpolation
// error bound at fraction u from the join is 4*margin*u*(1-u). Thus every
// secant from the join differs from the chord by at most 4*margin after
// division by u. Refine only when the cones of possible directions overlap.
function meetsBeyondJoin(left: Edge, right: Edge, sampled = true): boolean {
  const a = left.a,
    b = left.b,
    c = right.b;
  const u = gap(a, b),
    v = gap(b, c);
  if (!u || !v) return true;
  if (sampled && turn(a, b, c) === 0 && (a[0] - b[0]) * (c[0] - b[0]) + (a[1] - b[1]) * (c[1] - b[1]) > 0)
    return true;
  if (left.span === right.span || (!left.margin && !right.margin)) return false;
  const separation = Math.hypot((a[0] - b[0]) / u - (c[0] - b[0]) / v, (a[1] - b[1]) / u - (c[1] - b[1]) / v);
  const l = left.margin / u,
    r = right.margin / v;
  if (separation > 8 * (l + r) || separatedControls(left, right) || separateTangents(left, right)) return false;
  if (Math.max(left.margin, right.margin) < 1e-12) return false;
  if (l > r) {
    const [far, near] = split(left);
    return meets(far, right, false) || meetsBeyondJoin(near, right, false);
  }
  const [near, far] = split(right);
  return meets(left, far, false) || meetsBeyondJoin(left, near, false);
}

// A cubic can loop entirely within one sample. For distinct s,t with
// P(s)=P(t), divide the difference by s-t to obtain
// a(s²+st+t²) + 3b(s+t) + 3u = 0 in the power basis of P.
function loops({ start, end, control }: Span) {
  if (!control) return false;
  const [p, q] = control;
  const diff = (x: XY, y: XY): XY => [x[0] - y[0], x[1] - y[1]];
  const cross = (x: XY, y: XY) => x[0] * y[1] - x[1] * y[0];
  const u = diff(p, start),
    v = diff(q, p),
    w = diff(end, q);
  const a = diff(diff(w, v), diff(v, u)),
    b = diff(v, u);
  // Coefficients of t² and t are 3b and 3u respectively.
  const det = cross(a, b);
  if (det !== 0) {
    const sum = -cross(a, u) / det;
    const discriminant = (12 * cross(b, u)) / det - 3 * sum * sum;
    return discriminant > 0 && Math.sqrt(discriminant) <= Math.min(sum, 2 - sum);
  }
  // On a line, a reversal of the projected derivative retraces the path.
  if (turn(start, end, p) || turn(start, end, q)) return false;
  const axis = Math.abs(end[0] - start[0]) > Math.abs(end[1] - start[1]) ? 0 : 1;
  const sign = Math.sign(end[axis] - start[axis]);
  const t = -b[axis] / a[axis];
  return sign * u[axis] < 0 || sign * w[axis] < 0 || (t > 0 && t < 1 && sign * (u[axis] + b[axis] * t) < 0);
}

// Ray parity for the analytic ring. A chord can replace its curve without
// changing the winding number only if the error strip misses the query point.
export function containsPoint(boundary: Edges, point: XY) {
  const [x, y] = point;
  let inside = false;
  function visit(edge: Edge): boolean {
    if (edge.xmax < x || y < edge.ymin || y > edge.ymax) return false;
    const { a, b, margin } = edge;
    if (edge.xmin <= x && Math.abs(turn(a, b, point)) <= margin * gap(a, b)) {
      if (margin < 1e-9) return true;
      return split(edge).some(visit);
    }
    if (a[1] > y !== b[1] > y && x < a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1])) inside = !inside;
    return false;
  }
  return boundary.some(visit) || inside;
}

// The receiver splits the sampled rim within 1e-8 mm of a mouth.
// Exempt only this endpoint from contact, including on an oblique edge
// whose translated midpoint rounds to either side of the line.
export function boundarySlit(line: Edge, rim: Edges) {
  const { a, b } = line;
  const tolerance = 1e-8;
  const length = gap(a, b);
  if (length <= tolerance || !containsPoint(rim, b)) return false;
  function atMouth({ a: u, b: v }: Edge) {
    const dx = v[0] - u[0], dy = v[1] - u[1];
    const t = Math.min(1, Math.max(0, ((a[0] - u[0]) * dx + (a[1] - u[1]) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(a[0] - u[0] - t * dx, a[1] - u[1] - t * dy) <= tolerance;
  }
  if (!rim.some(atMouth)) return false;
  const t = tolerance / length;
  const start: XY = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
  const interior = chord(start, b, 0, line.span, t, 1 - t);
  return !rim.some(edge => meets(atMouth(edge) ? interior : line, edge));
}

// Only consecutive chords in a single ring may share a vertex. Adjacency
// uses sample identity, so distinct positions with equal coordinates still
// count as a contact.
export function contact(first: Edges, second?: Edges) {
  const active = new Set<Edge>();
  const other = second && new Set(second);
  for (const e of [...first, ...(second ?? [])].sort((a, b) => a.xmin - b.xmin)) {
    if (!second && e.t === 0 && loops(e.span)) return true;
    for (const f of active) {
      if (f.xmax < e.xmin) {
        active.delete(f);
        continue;
      }
      if (f.ymax < e.ymin || e.ymax < f.ymin || (other && other.has(e) === other.has(f))) continue;
      if (!second && e.a === f.b) {
        if (meetsBeyondJoin(f, e)) return true;
      } else if (!second && e.b === f.a) {
        if (meetsBeyondJoin(e, f)) return true;
      } else if (meets(e, f)) return true;
    }
    active.add(e);
  }
  return false;
}
