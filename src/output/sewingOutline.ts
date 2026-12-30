import type {
  ComputedGeometryValue,
  ComputedGeometryValueBezierSegment,
  ComputedGeometryValueOffsetLineSegment,
  ComputedGeometryValueArcLine
} from "../geometry/evaluationTypes";
import { isSelfIntersectingClosedContour } from "../geometry/lineIntersections";
import { attr, id, list, type Piece, type Values } from "./sewingSource";

export type XY = [number, number];
type Part =
  | { kind: "line"; to: XY }
  | { kind: "arc"; center: XY; sweepDeg: number }
  | { kind: "cubic"; c1: XY; c2: XY; to: XY };
type Section = { id: string; start: XY; segments: Part[]; lengthMm: number };
export type Span = { start: XY; end: XY; control?: [XY, XY]; arc?: { center: XY; sweepDeg: number } };
export type Path = { section: Section; parts: Span[]; reversed: boolean; points: XY[]; ends: XY[] };
export type Panel = ReturnType<typeof sewingOutline>;
export const gap = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const eps = 1e-5;
const xy = (p: { x: number; y: number }): XY => [p.x, p.y];
const reflectX = ([x, y]: XY): XY => [-x, y];

function spans(g: ComputedGeometryValue): Span[] {
  if (g.kind === "point") throw Error("輪郭には線を指定してください。");
  const parts: (
    | ComputedGeometryValueBezierSegment
    | ComputedGeometryValueOffsetLineSegment
    | ComputedGeometryValueArcLine
    | { start: { x: number; y: number }; end: { x: number; y: number } }
  )[] = g.kind === "line" || g.kind === "arcLine" ? [g] : g.segments;
  return parts.map((p) => ({
    start: xy(p.start),
    end: xy(p.end),
    ...("control1" in p ? { control: [xy(p.control1), xy(p.control2)] as [XY, XY] } : {}),
    ...("center" in p ? { arc: { center: xy(p.center), sweepDeg: p.sweepAngleDeg } } : {})
  }));
}

function transform(parts: Span[], reverse: boolean, mirror?: (p: XY) => XY) {
  const map = mirror ?? ((p: XY) => p);
  return (reverse ? [...parts].reverse() : parts).map(
    ({ start, end, control, arc }): Span => ({
      start: map(reverse ? end : start),
      end: map(reverse ? start : end),
      control: control && [map(control[reverse ? 1 : 0]), map(control[reverse ? 0 : 1])],
      arc: arc && { center: map(arc.center), sweepDeg: arc.sweepDeg * (reverse === !!mirror ? 1 : -1) }
    })
  );
}

// Match the receiver's station metric for projection, independently of
// pitchMm. Keep the original analytic primitives in the exchange file.
export const sampleCount = (part: Span) => part.control || part.arc ? 2048 : 1;

export function sample(s: Span, t: number): XY {
  const { start: a, end: b, arc, control: c } = s;
  if (arc) {
    const r = ((arc.sweepDeg * Math.PI) / 180) * t;
    const [x, y] = arc.center,
      dx = a[0] - x,
      dy = a[1] - y;
    return [x + dx * Math.cos(r) - dy * Math.sin(r), y + dx * Math.sin(r) + dy * Math.cos(r)];
  }
  if (!c) return b;
  const u = 1 - t;
  const axis = (i: number) => u ** 3 * a[i] + 3 * u * u * t * c[0][i] + 3 * u * t * t * c[1][i] + t ** 3 * b[i];
  return [axis(0), axis(1)];
}

function measure(name: string, parts: Span[], reversed: boolean): Path {
  const points = [parts[0].start];
  let lengthMm = 0;
  const segments = parts.map((part): Part => {
    if (!(gap(points.at(-1)!, part.start) < eps)) throw Error(name + " の複合経路に隙間があります。");
    const count = sampleCount(part);
    const before = lengthMm;
    for (let i = 1; i <= count; i++) {
      const p = sample(part, i / count);
      lengthMm += gap(points.at(-1)!, p);
      points.push(p);
    }
    if (!(lengthMm - before > 1e-10) || !Number.isFinite(lengthMm)) throw Error(name + " に長さのない線があります。");
    if (part.arc) {
      const sweep = Math.abs(part.arc.sweepDeg);
      if (!(sweep > 0 && sweep < 360)) throw Error(name + " の円弧を分割してください。");
      const exact = gap(part.start, part.arc.center) * ((sweep * Math.PI) / 180);
      if (Math.abs(exact - (lengthMm - before)) < 0.0009 / parts.length) lengthMm = before + exact;
      return { kind: "arc", ...part.arc };
    }
    if (part.control) return { kind: "cubic", c1: part.control[0], c2: part.control[1], to: part.end };
    return { kind: "line", to: part.end };
  });
  return {
    parts,
    section: { id: name, start: points[0], lengthMm, segments },
    points,
    reversed,
    ends: parts.map((p) => p.end)
  };
}

// Collinear, ordered handles describe a straight edge without backtracking.
function straightSpan(span: Span): Span {
  if (!span.control) return span;
  const { start, end, control: [a, b] } = span;
  const dx = end[0] - start[0], dy = end[1] - start[1];
  const projected = ([x, y]: XY) => dx * (x - start[0]) + dy * (y - start[1]);
  const onLine = ([x, y]: XY) => dx * (y - start[1]) === dy * (x - start[0]);
  if (projected(end) > 0 && onLine(a) && onLine(b) &&
      0 <= projected(a) && projected(a) <= projected(b) && projected(b) <= projected(end))
    return { start, end };
  return span;
}

// A notch can divide one straight edge into consecutive sections. The
// intersection query classifies collinear segments as overlaps, so test
// their union only. Keep the original sections and every material station.
function contourForIntersection(spans: Span[]) {
  const result: Span[] = [];
  for (const original of spans) {
    const span = straightSpan(original);
    const prev = result.at(-1);
    if (prev && !prev.arc && !prev.control && !span.arc && !span.control && gap(prev.end, span.start) === 0) {
      const dx = prev.end[0] - prev.start[0], dy = prev.end[1] - prev.start[1];
      const u = span.end[0] - span.start[0], v = span.end[1] - span.start[1];
      if (Math.abs(dx * v - dy * u) <= Number.EPSILON * (Math.abs(dx * v) + Math.abs(dy * u)) && dx * u + dy * v > 0) {
        result[result.length - 1] = { start: prev.start, end: span.end };
        continue;
      }
    }
    result.push(span);
  }
  return result;
}

export function sewingOutline(piece: Piece, values: Values, pitch: number, mode: "export" | "inspection" = "export") {
  const panel = piece.panel.declaration;
  const point = (value: string, key: string) => {
    const p = values.geometry(piece, value, key);
    if (p.kind !== "point") throw Error(value + " は点で指定してください。");
    return xy(p);
  };
  const axis = list(panel, "symmetry").map((v) => point(v, "symmetry"));
  const symmetric = !!attr(panel, "symmetry");
  if (symmetric && (axis.length !== 2 || !(gap(axis[0], axis[1]) >= eps)))
    throw Error("symmetry には異なる2点を指定してください。");
  const mirror = ([x, y]: XY): XY => {
    const [[a, b], [c, d]] = axis;
    const t = ((x - a) * (c - a) + (y - b) * (d - b)) / ((c - a) ** 2 + (d - b) ** 2);
    return [2 * (a + t * (c - a)) - x, 2 * (b + t * (d - b)) - y];
  };
  const cut = piece.side === "R" ? reflectX : undefined;
  const raw = panel.members
    .filter((m) => m.group === "outline")
    .map((m) => ({
      name: id(m.name),
      parts: spans(values.geometry(piece, m.value, "outline"))
    }));
  if (!raw.length || raw.some((r) => !r.parts.length)) throw Error("輪郭が空です。");
  if (raw.reduce((n, r) => n + r.parts.length, 0) * (symmetric ? 2 : 1) > 4096) throw Error("区間数が多すぎます。");
  function walk(reverseFirst: boolean) {
    const rows = [];
    let endpoint = symmetric ? axis[0] : undefined;
    for (const [i, row] of raw.entries()) {
      const reversed = i === 0 ? reverseFirst : gap(endpoint!, row.parts[0].start) >= eps;
      const parts = transform(row.parts, reversed);
      if (endpoint && !(gap(endpoint, parts[0].start) < eps)) return;
      rows.push({ ...row, parts, reversed });
      endpoint = parts.at(-1)!.end;
    }
    if (gap(endpoint!, symmetric ? axis[1] : rows[0].parts[0].start) < eps) return rows;
  }
  const chain = walk(false) ?? walk(true);
  if (!chain) throw Error("区間の始点と終点が一致しません。輪郭の順序と対称軸を確認してください。");
  const pointOf = ([x, y]: XY) => ({ x, y });
  const contour = chain.flatMap((r) => r.parts);
  if (symmetric) contour.push(...transform(contour, true, mirror));
  const segments = contourForIntersection(contour).map(({ start: a, end: b, arc, control }): ComputedGeometryValueOffsetLineSegment => {
    const start = pointOf(a),
      end = pointOf(b),
      length = gap(a, b);
    if (arc)
      return {
        kind: "arc",
        start,
        end,
        length,
        center: pointOf(arc.center),
        radius: gap(a, arc.center),
        sweepAngleDeg: arc.sweepDeg,
        startAngleDeg: (Math.atan2(a[1] - arc.center[1], a[0] - arc.center[0]) * 180) / Math.PI
      };
    if (control)
      return { kind: "bezier", start, end, length, control1: pointOf(control[0]), control2: pointOf(control[1]) };
    return { kind: "line", start, end, length };
  });
  const paths = chain.map((r) =>
    measure(r.name + (symmetric ? ".L" : ""), transform(r.parts, false, cut), r.reversed)
  );
  if (symmetric)
    for (const r of [...chain].reverse()) {
      paths.push(measure(r.name + ".R", transform(transform(r.parts, true, mirror), false, cut), !r.reversed));
    }
  const marks = new Map<string, XY>();
  const markErrors = new Map<string, string>();
  for (const m of panel.members.filter((m) => m.group === "marks")) {
    let p: XY;
    try {
      p = point(m.value, "marks");
    } catch (error) {
      if (mode === "export") throw error;
      // Match coordinates are independent of the oriented rim. Retain
      // the cause for the specific seams which consume this mark.
      markErrors.set(id(m.name), error instanceof Error ? error.message : String(error));
      continue;
    }
    const add = (suffix: string, q: XY) => marks.set(id(m.name) + suffix, cut ? cut(q) : q);
    if (!symmetric || gap(mirror(p), p) < eps) add("", p);
    else {
      add(".L", p);
      add(".R", mirror(p));
    }
  }
  let xmin = Infinity,
    xmax = -Infinity,
    ymin = Infinity,
    ymax = -Infinity;
  let twiceArea = 0,
    chordArea = 0,
    count = 0,
    curved = false;
  for (const { section, points } of paths) {
    const n = section.lengthMm / pitch;
    const intervals = Math.max(1, n % 2 === 0.5 ? Math.floor(n) : Math.round(n));
    count += intervals;
    curved ||= intervals > 1 && points.length > 2;
    const [a, b] = points[0],
      [c, d] = points.at(-1)!;
    chordArea += a * d - b * c;
    for (let i = 0; i < points.length; i++) {
      const [x, y] = points[i];
      xmin = Math.min(xmin, x);
      ymin = Math.min(ymin, y);
      xmax = Math.max(xmax, x);
      ymax = Math.max(ymax, y);
      if (i) twiceArea += points[i - 1][0] * y - points[i - 1][1] * x;
    }
  }
  if (!(Math.abs(twiceArea) > 1e-10)) throw Error("凸形状など面積のある輪郭が必要です。");
  if (count < 3 || count > 6000 || ((xmax - xmin) * (ymax - ymin)) / pitch ** 2 > 30000)
    throw Error("輪郭の分割数が範囲外です。pitchMm を調整してください。");
  if (!curved && Math.abs(chordArea) < 1e-10) throw Error("分割後の輪郭が直線です。pitchMm を小さくしてください。");
  if (isSelfIntersectingClosedContour({ closed: true, segments })) throw Error("輪郭が自己交差しています。");
  const internals = new Map<string, ComputedGeometryValue>();
  for (const m of panel.members.filter(m => mode === "export" && m.group === "internal")) {
    const g = values.geometry(piece, m.value, "internal");
    if (g.kind === "point") throw Error(m.name + " の内部経路には線を指定してください。");
    internals.set(m.name, g);
  }
  // Internal paths keep their authored tip order under reflection. Unlike
  // the rim they do not need to follow the winding of the finished cut.
  function internal(name: string, side: "L" | "R" | undefined, kind: "diamond" | "slit") {
    const geometry = internals.get(name);
    if (!geometry) throw Error(name + " は型紙の内部経路にありません。");
    const parts = transform(spans(geometry), false, side === "R" ? mirror : undefined);
    if (kind === "slit") {
      if (parts.length !== 1 || parts[0].arc || parts[0].control || ("closed" in geometry && geometry.closed))
        throw Error(name + " には直線を1本指定してください。");
    } else if (!("closed" in geometry && geometry.closed && geometry.segments.length === 4))
      throw Error(name + " には4辺で閉じた経路を指定してください。");
    const legs = transform(parts, false, cut);
    // The exchange format carries just the initial point. Subsequent arcs
    // start at the previous primitive's actual endpoint, including roundoff.
    let start = legs[0].start;
    return legs.map((leg) => {
      if (!(gap(start, leg.start) < eps)) throw Error(name + " の内部経路に隙間があります。");
      const path = measure(name, [{ ...leg, start }], false);
      start = path.points.at(-1)!;
      return path;
    });
  }
  // Undo cut reflection first, then unfold a symmetric panel onto
  // the single authored half. Keep the directed traversal unchanged.
  function sourcePoint(path: Path, p: XY) {
    const point = cut ? cut(p) : p;
    return symmetric && path.section.id.endsWith(".R") ? mirror(point) : point;
  }
  return { paths, marks, markErrors, pitch, internal, sourcePoint, bounds: { xmin, xmax, ymin, ymax } };
}

/** Boundary points cannot anchor an external attachment. Use the same
 * sampled rim as the receiver, including the implicit closing edge. */
export function insidePanel({ paths }: Pick<Panel, "paths">, [x, y]: XY, includeBoundary = false) {
  let inside = false;
  let [u, v] = paths.at(-1)!.points.at(-1)!;
  for (const path of paths)
    for (const [a, b] of path.points) {
      const dx = a - u,
        dy = b - v;
      const length = Math.hypot(dx, dy);
      if (length > 0) {
        const t = Math.max(0, Math.min(1, ((x - u) * dx + (y - v) * dy) / (length * length)));
        if (Math.hypot(x - u - t * dx, y - v - t * dy) < 1e-9) return includeBoundary;
        if (v > y !== b > y && x < u + (dx * (y - v)) / dy) inside = !inside;
      }
      u = a;
      v = b;
    }
  return inside;
}

// The importer resamples each free section by cumulative distance before
// cutting off hidden fabric. Its coarse vertices can miss a short curved tip.
function pitchedPoints({ points, section }: Path, pitch: number): XY[] {
  const count = Math.ceil(section.lengthMm / pitch);
  const cumulative = [0];
  for (let i = 1; i < points.length; i++) cumulative.push(cumulative[i - 1] + gap(points[i - 1], points[i]));
  const result: XY[] = [];
  let j = 1;
  for (let i = 0; i < count; i++) {
    const distance = (cumulative.at(-1)! * i) / count;
    while (j < cumulative.length - 1 && cumulative[j] <= distance) j++;
    const t = (distance - cumulative[j - 1]) / (cumulative[j] - cumulative[j - 1] || 1);
    const [x, y] = points[j - 1];
    result.push([x + t * (points[j][0] - x), y + t * (points[j][1] - y)]);
  }
  return result;
}

/** Intersect a parallel cut with the free rim in traversal order. A valid
 * inset leaves one continuous run and two endpoints on the new root. */
export function insetRoot({ paths, pitch }: Panel, root: Path, inset: number) {
  const { lengthMm } = root.section;
  const [a, b] = root.points;
  const dx = (b[0] - a[0]) / lengthMm,
    dy = (b[1] - a[1]) / lengthMm;
  const j = paths.indexOf(root);
  const rim = [...paths.slice(j + 1), ...paths.slice(0, j)];
  // Measure width on the dense contour. Separately require a surviving
  // connected run in the vertices the layout stage actually receives.
  const cut = (free: XY[]) => {
    free.push(a);
    let low = 0,
      high = 0;
    const heights = free.map(([x, y]) => {
      const h = dx * (y - a[1]) - dy * (x - a[0]);
      low = Math.min(low, h);
      high = Math.max(high, h);
      return h;
    });
    const sign = -low > high ? -1 : 1;
    const hits: XY[] = [];
    for (let i = 1; i < free.length; i++) {
      const prev = sign * heights[i - 1] - inset,
        next = sign * heights[i] - inset;
      if (prev > 0 === next > 0) continue;
      const t = prev / (prev - next);
      const [x, y] = free[i - 1];
      hits.push([x + t * (free[i][0] - x), y + t * (free[i][1] - y)]);
    }
    return hits.length === 2 && gap(hits[0], hits[1]) > eps ? hits.reverse() : undefined;
  };
  const dense = cut(rim.flatMap((p) => p.points.slice(0, -1)));
  if (!dense || !cut(rim.flatMap((p) => pitchedPoints(p, pitch)))) return;
  return dense;
}
