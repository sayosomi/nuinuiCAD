import type { ComputedArcLine, ComputedLine } from "../geometry/evaluationTypes";

type Point = { x: number; y: number };
type Edge = { id: string; geometry: ComputedLine | ComputedArcLine };
const point = ({ x, y }: Point) => [x, y] as const;
const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
const turn = 2 * Math.PI;

function tangent(g: Edge["geometry"], at: Point) {
  if (g.kind === "line") return Math.atan2(g.end.y - g.start.y, g.end.x - g.start.x);
  return Math.atan2(at.y - g.center.y, at.x - g.center.x) + Math.sign(g.sweepAngleDeg) * Math.PI / 2;
}

/** The first exporter accepts convex, single-loop panels. Prove that the
 * tangent turns exactly once, in one direction, including arc interiors.
 * Keep the analytic arcs in the output, independent of the mesh pitch. */
export function sewingOutline(edges: Edge[], pitchMm: number) {
  if (edges.length < 2 || 2 * edges.length > 4096) {
    throw new Error("2 枚の袋には 2～2048 区間の輪郭を指定してください。");
  }
  let total = 0, absolute = 0, boundarySamples = 0;
  let arcArea = 0, chordArea = 0;
  let sampledArc = false;
  const origin = edges[0].geometry.start;
  const addTurn = (angle: number) => {
    total += angle;
    absolute += Math.abs(angle);
  };
  let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity;
  const include = (p: Point) => {
    left = Math.min(left, p.x);
    right = Math.max(right, p.x);
    bottom = Math.min(bottom, p.y);
    top = Math.max(top, p.y);
  };
  const outline = edges.map(({ id, geometry: g }, index) => {
    const prev = edges[(index + edges.length - 1) % edges.length].geometry;
    if (!(distance(prev.end, g.start) < 0.00001)) throw new Error(id + " の始点が直前の区間の終点と一致しません。");
    if (!(distance(g.start, g.end) > 0.00001 && g.length > 0 && g.length / pitchMm <= 6000)) {
      throw new Error(id + " の長さまたは pitchMm を確認してください。");
    }
    // With one seam per edge, each interval is sampled at least once.
    // Ties round to even in the 0.1 importer.
    const count = g.length / pitchMm;
    const rounded = count % 2 === 0.5 ? Math.floor(count) : Math.round(count);
    boundarySamples += Math.max(1, rounded);
    chordArea += (g.start.x - origin.x) * (g.end.y - origin.y) - (g.start.y - origin.y) * (g.end.x - origin.x);
    const corner = tangent(g, g.start) - tangent(prev, prev.end);
    addTurn(Math.atan2(Math.sin(corner), Math.cos(corner)));
    include(g.start);
    include(g.end);
    const base = { id, start: point(g.start), lengthMm: g.length };
    if (g.kind === "line") return { ...base, segments: [{ kind: "line", to: point(g.end) }] };
    const sweep = g.sweepAngleDeg * Math.PI / 180;
    // The receiver checks against 2048 chords per circular segment.
    const radius = distance(g.center, g.start);
    const chordSum = 4096 * radius * Math.sin(Math.abs(sweep) / 4096);
    if (!(Math.abs(sweep) > 0 && Math.abs(sweep) < turn && Math.abs(chordSum - g.length) < 0.001)) {
      throw new Error(id + " の円弧を短い区間に分割してください。");
    }
    sampledArc ||= rounded >= 2;
    arcArea += radius * radius * (sweep - Math.sin(sweep));
    addTurn(sweep);
    const angle = Math.atan2(g.start.y - g.center.y, g.start.x - g.center.x);
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2;
      const delta = ((a - angle) * Math.sign(sweep) % turn + turn) % turn;
      if (delta <= Math.abs(sweep)) {
        include({ x: g.center.x + radius * Math.cos(a), y: g.center.y + radius * Math.sin(a) });
      }
    }
    return { ...base, segments: [{ kind: "arc", center: point(g.center), sweepDeg: g.sweepAngleDeg }] };
  });
  if (boundarySamples < 3 || boundarySamples > 6000) throw new Error("輪郭の分割数が範囲外です。pitchMm を調整してください。");
  if (!(Math.abs(arcArea + chordArea) > 0 && Math.abs(Math.abs(total) - turn) < 1e-7 && Math.abs(absolute - turn) < 1e-7)) {
    throw new Error("現在は直線と円弧で凸形状を一周する輪郭に対応しています。");
  }
  // With one interval per arc the sampler keeps only the chords.
  if (!sampledArc && Math.abs(chordArea) <= Number.EPSILON * (right - left + top - bottom) ** 2) {
    throw new Error("分割後の輪郭が直線です。pitchMm を小さくしてください。");
  }
  if (!((right - left) * (top - bottom) / pitchMm ** 2 <= 30000)) {
    throw new Error("型紙の大きさに対して pitchMm が細かすぎます。");
  }
  return outline;
}
