import { eps, type Path, type XY } from "./sewingOutline";
import type { Assembly, Piece, Values } from "./sewingSource";

type Seam = Assembly["seams"][number];
type Chain = { paths: Path[]; reverse: boolean; length: number };
type ResolvedSeam = { a: Chain; b: Chain; matchMm: XY[] };
type Station = Path | { distanceMm: number };

// Paths identify material vertices by their starting point on the ring.
function endPath(side: Chain, end: boolean, next: Map<Path, Path>) {
  const path = end ? side.paths.at(-1)! : side.paths[0];
  return end !== side.reverse ? next.get(path)! : path;
}

export function ringSuccessors(rings: Map<Piece, Path[]>) {
  const next = new Map<Path, Path>();
  for (const ring of rings.values())
    ring.forEach((p, i) => next.set(p, ring[(i + 1) % ring.length]));
  return next;
}

/** Check the two lips before welding. Welding first would erase the
 * distinction between a→a, d→d and a twisted a→d, d→a perimeter. */
export function validateFold(
  fold: [Seam, Seam],
  resolved: Map<Seam, ResolvedSeam & { ease: string }>,
  next: Map<Path, Path>,
  where: Values["where"]
) {
  const pieces = fold.map(s => s.a[0].piece);
  const joints = fold.map((s, i) => {
    const { a, b } = resolved.get(s)!;
    const tip = i === 1;
    const left = endPath(a, !tip, next), right = endPath(b, !tip, next);
    if (endPath(a, tip, next) !== endPath(b, tip, next) || left === right)
      throw Error(where(s.source, "a") + " の折り位置が一致しません。肩口の順序と reverse を確認してください。");
    return [left, right];
  });
  const pairs = new Map<Path, Path>();
  for (const [s, { a, b, ease }] of resolved) {
    if (!pieces.includes(s.a[0].piece)) continue;
    if (ease !== "none") throw Error(where(s.source, "ease") + " 肩口を折る袋の縫い目は等長にしてください。");
    if (fold.includes(s)) continue;
    if (s.a[0].piece === s.b[0].piece)
      throw Error(where(s.source, "b") + " 袋の外周は2枚の布の間で縫い合わせてください。");
    for (const end of [false, true]) {
      const x = endPath(a, end, next), y = endPath(b, end, next);
      // Adjacent seams must agree on a single mate at every junction,
      // even if equal lengths would allow the sections to swap.
      if ((pairs.has(x) && pairs.get(x) !== y) || (pairs.has(y) && pairs.get(y) !== x))
        throw Error(where(s.source, "b") + " 袋の外周の端点が別の縫い目と一致しません。区間の順序を確認してください。");
      pairs.set(x, y);
      pairs.set(y, x);
    }
  }
  if (joints[0].some((p, i) => pairs.get(p) !== joints[1][i]))
    throw Error(where(fold[1].source, "a") + " 肩口の合印が外周の縫い合わせと一致しません。");
}

// A split flat root stays flat if a straight segment is subdivided.
function collinear(a: Path, b: Path) {
  const [x, y] = a.points[0], [u, v] = b.points.at(-1)!;
  const dx = u - x, dy = v - y;
  const length = Math.hypot(dx, dy);
  return length > eps && [a, b].every(path =>
    path.points.every(([p, q]) => Math.abs((p - x) * dy - (q - y) * dx) < eps * length));
}
// The importer coalesces partition cuts at this distance. This is
// much smaller than the tolerance for snapping a centred insert to a mark.
const partitionToleranceMm = 1e-8;
export type InsertRoot = {
  item: Assembly["inserts"][number];
  path: Path;
  host: Seam | { dart: Assembly["darts"][number]; mouth: Path };
  range: XY;
  output: { reverse: boolean };
  explicit: boolean;
  perpendicular: boolean;
  location: string;
};

function sectionBreaks(side: Chain) {
  let distance = 0;
  return side.paths.slice(0, -1).map(path => {
    distance += path.section.lengthMm;
    return distance;
  });
}

export function pairedStation({ a, b, matchMm }: ResolvedSeam, d: number, from: 0 | 1) {
  const knots: XY[] = [[0, 0], ...matchMm, [a.length, b.length]];
  const to = 1 - from;
  const i = knots.findIndex((p, k) => k > 0 && p[from] >= d);
  const p = knots[i - 1], q = knots[i];
  return p[to] + (d - p[from]) * ((q[to] - p[to]) / (q[from] - p[from]));
}

// The receiver divides the host at both cuts' section boundaries, marks
// and insert ends. Map b back to a between each pair of matched marks.
function hostPartition({ a, b, matchMm }: ResolvedSeam, ranges: XY[]) {
  const knots: XY[] = [[0, 0], ...matchMm, [a.length, b.length]];
  const cuts = [...sectionBreaks(a), ...knots.map(([x]) => x), ...ranges.flat()];
  let j = 1;
  for (const distance of sectionBreaks(b)) {
    while (distance > knots[j][1]) j++;
    const [x0, y0] = knots[j - 1], [x1, y1] = knots[j];
    cuts.push(x0 + (distance - y0) * ((x1 - x0) / (y1 - y0)));
  }
  cuts.sort((x, y) => x - y);
  const kept = cuts.filter((d, i) => !i || d - cuts[i - 1] > partitionToleranceMm);
  kept[kept.length - 1] = a.length;
  return kept;
}

/** A path names its start vertex on the dart-closed ring. Join the ends
 * of matched seams before comparing roots, including on the host shell.
 * Two flat coordinates alone say nothing about a join after sewing. */
export function resolveInsertRoots(
  roots: Map<Piece, InsertRoot[]>,
  next: Map<Path, Path>,
  seams: Map<Seam, ResolvedSeam>,
  intervals: Pick<Map<Seam, XY[]>, "get">,
  onInvalid?: (group: InsertRoot[], error: unknown) => void
) {
  if (!roots.size) return;
  const parent = new Map<Path, Path>();
  function vertex(p: Path) {
    while (parent.has(p)) {
      const up = parent.get(p)!;
      if (parent.has(up)) parent.set(p, parent.get(up)!);
      p = up;
    }
    return p;
  }
  function endpoint(side: Chain, end: boolean) {
    return vertex(endPath(side, end, next));
  }
  const mouths = new Set<Path>();
  for (const group of roots.values()) for (const { host } of group)
    if ("dart" in host) mouths.add(host.mouth);
  for (const { a, b, matchMm } of seams.values()) {
    for (const end of [false, true]) {
      const u = endpoint(a, end), v = endpoint(b, end);
      if (u !== v) parent.set(u, v);
    }
    // A seam can span a dart on each bank. Its internal section breaks
    // coincide only when the matched arc-length stations coincide.
    if (!mouths.size || a.paths.length < 2 || b.paths.length < 2) continue;
    const junction = (side: Chain, i: number) =>
      side.reverse ? side.paths[i] : side.paths[i + 1];
    const breaks = sectionBreaks(a);
    let i = 0;
    for (const [j, d] of sectionBreaks(b).entries()) {
      const onA = pairedStation({ a, b, matchMm }, d, 1);
      while (i < breaks.length && breaks[i] < onA - partitionToleranceMm) i++;
      if (i >= breaks.length || Math.abs(breaks[i] - onA) > partitionToleranceMm) continue;
      const p = junction(a, i), q = junction(b, j);
      if (mouths.has(p) && mouths.has(q) && vertex(p) !== vertex(q)) parent.set(vertex(p), vertex(q));
    }
  }

  // Compare the ends of the surviving intervals, preserving the original
  // range for overlap validation and JSON. Only a complete interval can
  // support a root, even when its requested ends were close to other cuts.
  const hosts = new Map<Seam, { cuts: number[]; stations: Station[] }>();
  function anchors({ host, range: [lo, hi], location }: InsertRoot) {
    // A dart attachment starts at the welded mouth and ends on its
    // own leg. Only the mouth can be shared with a different dart.
    if ("dart" in host) return [vertex(host.mouth), { distanceMm: hi }];
    let partition = hosts.get(host);
    if (!partition) {
      const seam = seams.get(host)!;
      const cuts = hostPartition(seam, intervals.get(host)!);
      const stations = cuts.map((distanceMm, i) =>
        i === 0 ? endpoint(seam.a, false) : i === cuts.length - 1 ? endpoint(seam.a, true) : { distanceMm }
      );
      partition = { cuts, stations };
      hosts.set(host, partition);
    }
    const { cuts, stations } = partition;
    const first = cuts.findIndex(d => d >= lo - partitionToleranceMm);
    let last = cuts.length - 1;
    while (last > 0 && cuts[last] > hi + partitionToleranceMm) last--;
    if (first < 0 || first >= last)
      throw Error(location + " の根元に対応する取付区間が分割後に残りません。範囲と合印を確認してください。");
    return [stations[first], stations[last]];
  }
  function resolve(piece: Piece, group: InsertRoot[]) {
    if (piece.pairedInsert && group.length !== 2)
      throw Error(group[0].location + " の根元の向きには隣り合う2区間の取付先が必要です。");
    const forward = new Map<Path, InsertRoot>();
    const incoming = new Set<Path>();
    for (const root of group) {
      const start = vertex(root.path), end = vertex(next.get(root.path)!);
      if (forward.has(start) || incoming.has(end))
        throw Error(root.location + " の根元が分岐しています。");
      forward.set(start, root);
      incoming.add(end);
    }

    // A traversal from one open end must consume every root. This also
    // excludes a separate cycle alongside an otherwise valid chain.
    const start = [...forward.keys()].find(p => !incoming.has(p));
    const ordered: InsertRoot[] = [];
    let root = start && forward.get(start);
    while (root && ordered.length < group.length) {
      ordered.push(root);
      root = forward.get(vertex(next.get(root.path)!));
    }
    if (ordered.length !== group.length)
      throw Error(group[0].location + " の根元は縫い合わせ後に一本の開いた線につなげてください。");
    if (piece.pairedInsert && ordered.some(r => "dart" in r.host)) {
      const [a, b] = ordered.map(r => r.host);
      if (!("dart" in a && "dart" in b) || a.dart === b.dart)
        throw Error(ordered[1].location + " の根元には別々の外周ダーツを2本指定してください。");
    }
    if (piece.pairedInsert && ordered[0].host === ordered[1].host && collinear(ordered[0].path, ordered[1].path))
      throw Error(ordered[1].location + " 直線を分けた根元には別々の縫い目を指定してください。");

    // A shared station fixes the direction independently of how the
    // pattern was laid out. Keep the existing direction rule for one root.
    const stations = ordered.map(anchors);
    const used = new Set<Station>();
    let previous: Station | undefined;
    for (const [i, r] of ordered.entries()) {
      const [lo, hi] = stations[i];
      let reverse = r.output.reverse;
      if (i > 0) reverse = previous === hi;
      else if (ordered.length > 1) reverse = stations[1].includes(lo);
      else if (r.perpendicular && !r.explicit)
        throw Error(r.location + " 根元の向きが取付区間と直交しています。");
      const a = reverse ? hi : lo, b = reverse ? lo : hi;
      if ((r.explicit && reverse !== r.output.reverse) || (i > 0 && a !== previous))
        throw Error(r.location + " の根元のつなぎ目が取付先で一致しません。範囲と reverse を確認してください。");
      if (i === 0) used.add(a);
      if (used.has(b)) throw Error(r.location + " の取付先で根元が閉じるか分岐しています。");
      used.add(b);
      previous = b;
      r.output.reverse = reverse;
    }
  }
  for (const [piece, group] of roots) {
    try {
      resolve(piece, group);
    } catch (error) {
      if (!onInvalid) throw error;
      onInvalid(group, error);
    }
  }
}
