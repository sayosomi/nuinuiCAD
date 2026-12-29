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

function chord(a: XY, b: XY, margin = 0, span?: Span, t = 0, h = 0) {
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
  if (clearance < 1e-9) return true;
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
  const [s, other] = e.margin >= f.margin ? [e, f] : [f, e];
  const h = s.h / 2,
    mid = sample(s.span!, s.t + h);
  return (
    meets(chord(s.a, mid, s.margin / 4, s.span, s.t, h), other, false) ||
    meets(chord(mid, s.b, s.margin / 4, s.span, s.t + h, h), other, false)
  );
}

export function touchesPoint(boundary: Edges, point: XY) {
  const target = chord(point, point);
  return boundary.some((edge) => meets(edge, target));
}

// Only consecutive chords in a single ring may share a vertex. Adjacency
// uses sample identity, so distinct positions with equal coordinates still
// count as a contact.
export function contact(first: Edges, second?: Edges) {
  const active = new Set<Edge>();
  const other = second && new Set(second);
  for (const e of [...first, ...(second ?? [])].sort((a, b) => a.xmin - b.xmin)) {
    for (const f of active) {
      if (f.xmax < e.xmin) {
        active.delete(f);
        continue;
      }
      if (f.ymax < e.ymin || e.ymax < f.ymin || (other && other.has(e) === other.has(f))) continue;
      const { a, b } = e,
        { a: c, b: d } = f;
      if (!second && (a === d || b === c)) {
        const [u, v, w] = a === d ? [c, a, b] : [a, b, d];
        if (turn(u, v, w) === 0 && (u[0] - v[0]) * (w[0] - v[0]) + (u[1] - v[1]) * (w[1] - v[1]) > 0) return true;
        continue;
      }
      if (meets(e, f)) return true;
    }
    active.add(e);
  }
  return false;
}
