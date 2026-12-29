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
  if (separation > 8 * (l + r)) return false;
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
