import type { OutputPathSegment, OutputPlacementPlan, OutputPlan, OutputPoint } from "./outputCore";

export const OUTPUT_PLACE_SNAP_RADIUS_PX = 10;

export type OutputPlaceSnapPoint = {
  placeId: string;
  drawableIndex: number;
  segmentIndex: number;
  endpoint: 0 | 1;
  point: OutputPoint;
};

export type OutputPlaceSnapEdge = { axis: "x" | "y"; coordinate: number; from: number; to: number };
export type OutputPlaceSnapSnapshot = {
  points: readonly OutputPlaceSnapPoint[];
  edges: readonly OutputPlaceSnapEdge[];
};
export type OutputPlaceSnapCorrection =
  | { kind: "point"; target: OutputPlaceSnapPoint; x: number; y: number }
  | { kind: "page"; edges: readonly OutputPlaceSnapEdge[]; x?: number; y?: number };

const finitePoint = ({ x, y }: OutputPoint) => Number.isFinite(x) && Number.isFinite(y);

const segmentEndpoints = (segment: OutputPathSegment): [OutputPoint, OutputPoint] => {
  if (segment.kind !== "arc") return [segment.start, segment.end];
  const pointAt = (degrees: number) => {
    const radians = degrees * Math.PI / 180;
    return {
      x: segment.center.x + segment.radius * Math.cos(radians),
      y: segment.center.y + segment.radius * Math.sin(radians)
    };
  };
  return [pointAt(segment.startAngleDeg), pointAt(segment.startAngleDeg + segment.sweepAngleDeg)];
};

/** Use accepted plan paths, not bounds, runtime IDs, or sampled rendering points. */
export const outputPlaceSnapPointsFor = (placement: OutputPlacementPlan): OutputPlaceSnapPoint[] =>
  placement.drawables.flatMap((drawable, drawableIndex) => {
    if (drawable.kind === "text") return [];
    const segments = "segments" in drawable ? drawable.segments : [drawable];
    return segments.flatMap((segment, segmentIndex) => segmentEndpoints(segment).flatMap((point, index) =>
      finitePoint(point) ? [{
        placeId: placement.id, drawableIndex, segmentIndex, endpoint: index === 0 ? 0 as const : 1 as const,
        point: { ...point }
      }] : []
    ));
  });

const usablePageEdges = (plan: OutputPlan): OutputPlaceSnapEdge[] => {
  const print = plan.kind === "print" ? plan.print : undefined;
  if (!print || !Number.isFinite(print.strideXmm) || !Number.isFinite(print.strideYmm) ||
      print.strideXmm <= 0 || print.strideYmm <= 0) return [];
  const { strideXmm: sx, strideYmm: sy } = print;
  const edges = new Map<string, OutputPlaceSnapEdge>();
  const add = (axis: "x" | "y", coordinate: number, from: number, to: number) => {
    if (![coordinate, from, to].every(Number.isFinite)) return;
    edges.set(`${axis}:${coordinate}:${from}:${to}`, { axis, coordinate, from, to });
  };
  for (const { column, row } of print.pages) {
    const left = column * sx;
    const right = (column + 1) * sx;
    const top = row * sy;
    const bottom = (row + 1) * sy;
    add("x", left, top, bottom);
    add("x", right, top, bottom);
    add("y", top, left, right);
    add("y", bottom, left, right);
  }
  return [...edges.values()].sort((a, b) =>
    a.axis.localeCompare(b.axis) || a.coordinate - b.coordinate || a.from - b.from || a.to - b.to);
};

export const outputPlaceSnapSnapshotFor = (plan: OutputPlan, movingPlaceId: string): OutputPlaceSnapSnapshot => ({
  points: plan.placements.filter(placement => placement.id !== movingPlaceId).flatMap(outputPlaceSnapPointsFor),
  edges: usablePageEdges(plan)
});

const within = (value: number, from: number, to: number) => value >= from && value <= to;

export const outputPlaceSnapCorrectionFor = (
  snapshot: OutputPlaceSnapSnapshot, raw: OutputPoint, zoom: number, lockedAxis?: "x" | "y"
): OutputPlaceSnapCorrection | null => {
  if (!finitePoint(raw) || !Number.isFinite(zoom) || zoom <= 0) return null;
  const radius = OUTPUT_PLACE_SNAP_RADIUS_PX / zoom;
  let point: OutputPlaceSnapPoint | undefined;
  let pointDistance = Infinity;
  for (const target of snapshot.points) {
    if (lockedAxis && raw[lockedAxis] !== target.point[lockedAxis]) continue;
    const distance = Math.hypot(target.point.x - raw.x, target.point.y - raw.y);
    if (distance > radius || distance >= pointDistance) continue;
    point = target;
    pointDistance = distance;
  }

  // An edge can move only its normal axis. Prefer the nearest finite edge
  // on each axis, then verify that a combined correction still hits both.
  const nearestEdge = (axis: "x" | "y", other: "x" | "y") => {
    if (axis === lockedAxis) return undefined;
    let nearest: OutputPlaceSnapEdge | undefined;
    let best = Infinity;
    for (const edge of snapshot.edges) {
      if (edge.axis !== axis || !within(raw[other], edge.from, edge.to)) continue;
      const distance = Math.abs(edge.coordinate - raw[axis]);
      if (distance > radius || distance >= best) continue;
      nearest = edge;
      best = distance;
    }
    return nearest;
  };
  let vertical = nearestEdge("x", "y");
  let horizontal = nearestEdge("y", "x");
  if (vertical && horizontal &&
      (!within(horizontal.coordinate, vertical.from, vertical.to) ||
        !within(vertical.coordinate, horizontal.from, horizontal.to))) {
    if (Math.abs(vertical.coordinate - raw.x) <= Math.abs(horizontal.coordinate - raw.y)) horizontal = undefined;
    else vertical = undefined;
  }
  // When the raw pointer is beyond both finite sides, accept a nearby
  // genuine corner, never the intersection of infinitely extended edges.
  if (!vertical && !horizontal && !lockedAxis) {
    let best = Infinity;
    for (const edge of snapshot.edges) {
      if (edge.axis !== "x" || Math.abs(edge.coordinate - raw.x) > radius) continue;
      for (const y of [edge.from, edge.to]) {
        if (Math.abs(y - raw.y) > radius) continue;
        const across = snapshot.edges.find(candidate => candidate.axis === "y" && candidate.coordinate === y &&
          (candidate.from === edge.coordinate || candidate.to === edge.coordinate));
        if (!across) continue;
        const distance = Math.hypot(edge.coordinate - raw.x, y - raw.y);
        if (distance >= best) continue;
        best = distance;
        vertical = edge;
        horizontal = across;
      }
    }
  }
  const pageDistance = vertical || horizontal
    ? Math.hypot(vertical ? vertical.coordinate - raw.x : 0, horizontal ? horizontal.coordinate - raw.y : 0)
    : Infinity;
  if (point && pointDistance <= pageDistance) return { kind: "point", target: point, ...point.point };
  return vertical || horizontal ? {
    kind: "page",
    edges: [...(vertical ? [vertical] : []), ...(horizontal ? [horizontal] : [])],
    ...(vertical ? { x: vertical.coordinate } : {}),
    ...(horizontal ? { y: horizontal.coordinate } : {})
  } : null;
};
