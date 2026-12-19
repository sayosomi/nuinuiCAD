import type { ComputedGeometry, ComputedGeometryValue, ComputedJoinedPath, ComputedOffsetLineSegment, ComputedPoint } from "./evaluationTypes";
import { isLineLikeGeometryInput, type LineLikeGeometryInput } from "./linePaths";
import { approximateCubicLength, cubicDerivativeAt, cubicPointAt, distance, interpolate, solveRealQuadratic, type Point } from "./bezierMath";
import { splitOffsetSegment } from "./splitLineEvaluator";
import { offsetLineEndpointMeasurements } from "./lineMeasurements";
import { reverseLineLikeGeometry } from "./reversePathGeometry";

const EPS = 1e-9;
const TOLERANCE_MM = 0.001;
export type ExtractBoundary = "start" | "end" | Point;
export type ExtractStation = { segmentIndex: number; t: number };
export type ExtractIntervalResult =
  | { ok: true; geometry: ComputedJoinedPath; left: ExtractStation; right: ExtractStation }
  | { ok: false; code: "invalid-source" | "closed-source" | "off-source" | "ambiguous-station" | "zero-interval"; boundary?: "left" | "right" };

const point = (p: Point): ComputedPoint => ({ kind: "point", elementId: "", name: "", ...p });
const finitePoint = (p: Point) => Number.isFinite(p.x) && Number.isFinite(p.y);

/** Isolate every root on monotonic polynomial intervals, including repeated roots.
 * This is a station solver, never a nearest-segment/sample heuristic. */
const cubicRoots = (a: number, b: number, c: number, d: number,
  residuals: readonly [number, number, number, number], exactEnd: boolean): number[] => {
  const value = (t: number) => {
    if (!exactEnd) return ((a * t + b) * t + c) * t + d;
    // A terminal root is known from the original control data. Evaluate
    // its brackets in Bernstein form, avoiding cancellation of large
    // power-basis coefficients near that root, without dropping any cuts.
    const [r0, r1, r2, r3] = residuals;
    const lerp = (left: number, right: number) => (1 - t) * left + t * right;
    const a0 = lerp(r0, r1), a1 = lerp(r1, r2), a2 = lerp(r2, r3);
    return lerp(lerp(a0, a1), lerp(a1, a2));
  };
  const cuts = [0, ...solveRealQuadratic(3 * a, 2 * b, c).filter(t => t > 0 && t < 1), 1].sort((x, y) => x - y);
  const roots = cuts.filter(t => Math.abs(value(t)) <= 1e-10);
  for (let i = 1; i < cuts.length; i++) {
    let lo = cuts[i - 1], hi = cuts[i];
    if (value(lo) * value(hi) >= 0) continue;
    for (let step = 0; step < 64; step++) {
      const mid = (lo + hi) / 2;
      if (value(lo) * value(mid) <= 0) hi = mid;
      else lo = mid;
    }
    roots.push((lo + hi) / 2);
  }
  // Prefer the exact endpoint over its already-equivalent near-end cut.
  return roots.map(t => exactEnd && 1 - t <= EPS ? 1 : t)
    .sort((x, y) => x - y).filter((t, i, all) => i === 0 || t - all[i - 1] > EPS);
};

const segmentStations = (s: ComputedOffsetLineSegment, p: Point): number[] => {
  if (!finitePoint(p)) return [];
  if (s.kind === "line") {
    const dx = s.end.x - s.start.x, dy = s.end.y - s.start.y;
    const t = ((p.x - s.start.x) * dx + (p.y - s.start.y) * dy) / (dx * dx + dy * dy);
    return t >= -EPS && t <= 1 + EPS && distance(interpolate(s.start, s.end, t), p) <= TOLERANCE_MM ? [Math.max(0, Math.min(1, t))] : [];
  }
  if (s.kind === "arc") {
    if (Math.abs(distance(s.center, p) - s.radius) > TOLERANCE_MM) return [];
    const angle = Math.atan2(p.y - s.center.y, p.x - s.center.x) * 180 / Math.PI;
    const normalize = (n: number) => ((n % 360) + 360) % 360;
    const sweep = Math.abs(s.sweepAngleDeg);
    const progress = s.sweepAngleDeg > 0 ? normalize(angle - s.startAngleDeg) : normalize(s.startAngleDeg - angle);
    // At most three hits establish ambiguity even for a multiply wound arc.
    const first = distance(s.start, p) <= EPS ? 0 : progress;
    const hits = [first, first + 360, first + 720].map(v => v / sweep).filter(t => t >= -EPS && t <= 1 + EPS);
    if (distance(s.end, p) <= EPS) hits.push(1);
    return hits.sort((a, b) => a - b).filter((t, i, all) => i === 0 || t - all[i - 1] > EPS).map(t => Math.max(0, Math.min(1, t)));
  }
  const coefficients = (axis: "x" | "y") => [
    -s.start[axis] + 3 * s.control1[axis] - 3 * s.control2[axis] + s.end[axis],
    3 * s.start[axis] - 6 * s.control1[axis] + 3 * s.control2[axis],
    -3 * s.start[axis] + 3 * s.control1[axis],
    s.start[axis] - p[axis]
  ] as const;
  const x = coefficients("x"), y = coefficients("y");
  const magnitude = (c: readonly number[]) => Math.max(...c.slice(0, 3).map(Math.abs));
  const axis = magnitude(x) >= magnitude(y) ? "x" : "y";
  // A root on the selected coordinate alone need not be the endpoint.
  const exactEnd = s.end.x === p.x && s.end.y === p.y;
  return cubicRoots(...(axis === "x" ? x : y), [
    s.start[axis] - p[axis], s.control1[axis] - p[axis], s.control2[axis] - p[axis], s.end[axis] - p[axis]
  ], exactEnd).filter(t => distance(cubicPointAt(s, t), p) <= TOLERANCE_MM);
};

const segmentsFor = (source: LineLikeGeometryInput): ComputedOffsetLineSegment[] => {
  const segment = (s: { start: Point; end: Point; kind?: string; control1?: Point; control2?: Point }): ComputedOffsetLineSegment => {
    if (s.control1 && s.control2) {
      const curve = { kind: "bezier" as const, start: point(s.start), end: point(s.end), control1: s.control1, control2: s.control2 };
      return { ...curve, length: approximateCubicLength(curve) };
    }
    return { kind: "line", start: point(s.start), end: point(s.end), length: distance(s.start, s.end) };
  };
  if (source.kind === "line") return [segment(source)];
  if (source.kind === "arcLine") return [{ kind: "arc", start: point(source.start), end: point(source.end), center: point(source.center), radius: source.radius, startAngleDeg: source.startAngleDeg, sweepAngleDeg: source.sweepAngleDeg, length: source.radius * Math.abs(source.sweepAngleDeg * (Math.PI / 180)) }];
  return source.segments.map(s => "kind" in s && s.kind === "arc"
    ? { ...s, start: point(s.start), end: point(s.end), center: point(s.center), length: s.radius * Math.abs(s.sweepAngleDeg * (Math.PI / 180)) }
    : segment(s));
};

const validatedSegments = (source: LineLikeGeometryInput): ComputedOffsetLineSegment[] | null => {
  const segments = segmentsFor(source);
  if (!segments.length || segments.some(s => !finitePoint(s.start) || !finitePoint(s.end) || !Number.isFinite(s.length) || s.length <= EPS ||
    (s.kind === "bezier" && (!finitePoint(s.control1) || !finitePoint(s.control2))) ||
    (s.kind === "arc" && (!finitePoint(s.center) || !Number.isFinite(s.startAngleDeg) || !Number.isFinite(s.sweepAngleDeg) || !Number.isFinite(s.radius) || s.radius <= EPS || !Number.isFinite(s.startAngleDeg + s.sweepAngleDeg) || s.startAngleDeg + s.sweepAngleDeg === s.startAngleDeg || Math.abs(s.sweepAngleDeg) <= EPS))) ||
    segments.some((s, i) => i > 0 && distance(segments[i - 1].end, s.start) > TOLERANCE_MM)) return null;
  return segments;
};

const stationsFor = (segments: ComputedOffsetLineSegment[], p: Point, closed = false): number[] =>
  segments.flatMap((s, i) => segmentStations(s, p).map(t => {
    const station = i + t;
    return closed && Math.abs(station - segments.length) <= EPS ? 0 : station;
  })).sort((a, b) => a - b).filter((v, i, all) => i === 0 || v - all[i - 1] > EPS);

const intervalSegments = (segments: ComputedOffsetLineSegment[], lo: number, hi: number): ComputedOffsetLineSegment[] =>
  segments.flatMap((s, i) => {
    const from = Math.max(0, lo - i), to = Math.min(1, hi - i);
    if (to - from <= EPS) return [];
    let cut = s;
    if (to < 1) cut = splitOffsetSegment(cut, to, s.kind === "line" ? interpolate(s.start, s.end, to) : s.kind === "bezier" ? cubicPointAt(s, to) : arcPoint(s, to))[0];
    if (from > 0) cut = splitOffsetSegment(cut, from / to, s.kind === "line" ? interpolate(s.start, s.end, from) : s.kind === "bezier" ? cubicPointAt(s, from) : arcPoint(s, from))[1];
    return [cut];
  });

export type PathDistanceResult = { ok: true; distance: number } | { ok: false; code: "invalid-source" | "off-source" | "ambiguous-station"; boundary?: "point1" | "point2" };

/** Coordinate-based stations on the exact evaluated prefix, independent of rendering. */
export const pathDistance = (source: ComputedGeometry | ComputedGeometryValue, point1: Point, point2: Point): PathDistanceResult => {
  if (!isLineLikeGeometryInput(source)) return { ok: false, code: "invalid-source" };
  const segments = validatedSegments(source);
  if (!segments || !finitePoint(point1) || !finitePoint(point2)) return { ok: false, code: "invalid-source" };
  const total = segments.reduce((sum, s) => sum + s.length, 0);
  if (!Number.isFinite(total)) return { ok: false, code: "invalid-source" };
  const closed = ("closed" in source && source.closed) || distance(segments[0].start, segments.at(-1)!.end) <= EPS;
  const stations: number[] = [];
  for (const [boundary, p] of [["point1", point1], ["point2", point2]] as const) {
    const hits = stationsFor(segments, p, closed);
    if (hits.length !== 1) return { ok: false, code: hits.length ? "ambiguous-station" : "off-source", boundary };
    stations.push(hits[0]);
  }
  const [a, b] = stations;
  if (Math.abs(a - b) <= EPS) return { ok: true, distance: 0 };
  const interval = intervalSegments(segments, Math.min(a, b), Math.max(a, b)).reduce((sum, s) => sum + s.length, 0);
  if (!Number.isFinite(interval)) return { ok: false, code: "invalid-source" };
  return { ok: true, distance: closed ? Math.min(interval, Math.max(0, total - interval)) : interval };
};

export type TangentAngleResult = { ok: true; angle: number } | { ok: false;
  code: "invalid-source" | "off-source" | "ambiguous-station" | "unsupported-segments" | "unsupported-stationary" };

/** Read the exact evaluated segment's forward tangent, using the same
 * coordinate station proof as pathDistance, not a closest-point heuristic. */
export const tangentAngle = (source: ComputedGeometry | ComputedGeometryValue, p: Point): TangentAngleResult => {
  if (!isLineLikeGeometryInput(source) || !finitePoint(p)) return { ok: false, code: "invalid-source" };
  const segments = validatedSegments(source);
  if (!segments) return { ok: false, code: "invalid-source" };
  if (segments.length !== 1) return { ok: false, code: "unsupported-segments" };
  const s = segments[0]!;
  if (s.kind === "arc" && p.x === s.center.x && p.y === s.center.y) return { ok: false, code: "off-source" };
  // The shared arc station admits a small parameter tolerance before
  // clamping. Confirm coordinate proximity after clamping, so a large
  // radius cannot turn that parameter slack into an off-arc distance.
  const stations = segmentStations(s, p).filter(t =>
    s.kind !== "arc" || distance(t === 0 ? s.start : t === 1 ? s.end : arcPoint(s, t), p) <= TOLERANCE_MM);
  if (stations.length !== 1) return { ok: false, code: stations.length ? "ambiguous-station" : "off-source" };
  const t = stations[0]!;
  let degrees: number;
  if (s.kind === "arc") {
    degrees = (s.startAngleDeg % 360 + s.sweepAngleDeg * t) % 360 + (s.sweepAngleDeg > 0 ? 90 : -90);
  } else {
    const velocity = s.kind === "bezier" ? cubicDerivativeAt(s, t) :
      { x: s.end.x - s.start.x, y: s.end.y - s.start.y };
    if (!finitePoint(velocity)) return { ok: false, code: "invalid-source" };
    // A derivative at the scale of control-vector rounding cannot prove a
    // direction. Use local differences, not absolute coordinates or mm.
    const rounding = s.kind === "bezier" ? 32 * Number.EPSILON * Math.max(
      Math.abs(s.control1.x-s.start.x), Math.abs(s.control1.y-s.start.y),
      Math.abs(s.control2.x-s.control1.x), Math.abs(s.control2.y-s.control1.y),
      Math.abs(s.end.x-s.control2.x), Math.abs(s.end.y-s.control2.y)
    ) : 0;
    if (Math.max(Math.abs(velocity.x), Math.abs(velocity.y)) <= rounding) return { ok: false, code: "unsupported-stationary" };
    degrees = Math.atan2(velocity.y, velocity.x) * 180 / Math.PI;
  }
  if (!Number.isFinite(degrees)) return { ok: false, code: "invalid-source" };
  const wrapped = degrees % 360;
  const angle = wrapped < 0 ? wrapped + 360 : wrapped;
  return { ok: true, angle: angle >= 360 || angle === 0 ? 0 : angle };
};

/** Extract a directed interval without mutating the captured source. Segment
 * indexes and parameters refer to that exact prefix, including joins/reversal. */
export const extractPathInterval = (
  source: ComputedGeometry | ComputedGeometryValue,
  left: ExtractBoundary,
  right: ExtractBoundary,
  elementId: string,
  name: string
): ExtractIntervalResult => {
  if (!isLineLikeGeometryInput(source)) return { ok: false, code: "invalid-source" };
  const segments = validatedSegments(source);
  if (!segments) return { ok: false, code: "invalid-source" };
  const seamGap = distance(segments[0].start, segments.at(-1)!.end);
  const explicitlyClosed = "closed" in source && source.closed;
  if (explicitlyClosed && seamGap > TOLERANCE_MM) return { ok: false, code: "invalid-source" };
  const only = segments[0];
  // A single exact turn closes by its sweep, even if evaluating the two
  // endpoint angles separately rounds them apart. Require both endpoint
  // coordinates to corroborate that parameterization; don't relax other seams.
  const fullCircle = segments.length === 1 && only.kind === "arc" && Math.abs(only.sweepAngleDeg) === 360 &&
    distance(only.start, arcPoint(only, 0)) <= TOLERANCE_MM &&
    distance(only.end, arcPoint(only, 1)) <= TOLERANCE_MM;
  const closed = explicitlyClosed || seamGap <= EPS || fullCircle;
  // A full turn within a source that does not close is not a closed source.
  // Preserve the existing rejection for that open-source shape.
  if (!closed && segments.some(s => s.kind === "arc" && Math.abs(s.sweepAngleDeg) >= 360 - EPS)) {
    return { ok: false, code: "closed-source" };
  }
  const stations: number[] = [];
  for (const [boundary, bound] of [["left", left], ["right", right]] as const) {
    if (bound === "start") { stations.push(0); continue; }
    if (bound === "end") { stations.push(closed ? 0 : segments.length); continue; }
    // On a proven single turn, neither evaluated endpoint has a second
    // distinct station. Resolve it before the angle solver can round a duplicate.
    if (fullCircle && (distance(only.start, bound) <= EPS || distance(only.end, bound) <= EPS)) {
      stations.push(0);
      continue;
    }
    const hits = stationsFor(segments, bound, closed);
    if (hits.length !== 1) return { ok: false, code: hits.length ? "ambiguous-station" : "off-source", boundary };
    stations.push(hits[0]);
  }
  const [a, b] = stations;
  if (Math.abs(a - b) <= EPS) return { ok: false, code: "zero-interval" };
  // Closed traversal wraps rather than reversing the shorter ordered interval.
  const selected = closed && a > b
    ? [...intervalSegments(segments, a, segments.length), ...intervalSegments(segments, 0, b)]
    : intervalSegments(segments, Math.min(a, b), Math.max(a, b));
  const length = selected.reduce((sum, s) => sum + s.length, 0);
  if (!Number.isFinite(length)) return { ok: false, code: "invalid-source" };
  if (length <= EPS) return { ok: false, code: "zero-interval" };
  const geometry: ComputedJoinedPath = {
    kind: "joinedPath", elementId, name, pathIds: "elementId" in source ? [source.elementId] : [], closed: false,
    segments: selected, length, ...offsetLineEndpointMeasurements(selected)
  };
  const station = (n: number): ExtractStation => n === segments.length ? { segmentIndex: n - 1, t: 1 } : { segmentIndex: Math.floor(n), t: n % 1 };
  return { ok: true, geometry: (!closed && a > b ? reverseLineLikeGeometry(geometry) : geometry) as ComputedJoinedPath, left: station(a), right: station(b) };
};

const arcPoint = (s: Extract<ComputedOffsetLineSegment, { kind: "arc" }>, t: number): Point => {
  const angle = (s.startAngleDeg + s.sweepAngleDeg * t) * Math.PI / 180;
  return { x: s.center.x + s.radius * Math.cos(angle), y: s.center.y + s.radius * Math.sin(angle) };
};
