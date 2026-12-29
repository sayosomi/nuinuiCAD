import type { Path, XY } from "./sewingOutline";
import type { Assembly, Piece } from "./sewingSource";

type Seam = Assembly["seams"][number];
type Chain = { paths: Path[]; reverse: boolean; length: number };
type ResolvedSeam = { a: Chain; b: Chain; matchMm: XY[] };
type Station = Path | { distanceMm: number };
// The 0.1 importer coalesces partition cuts at this distance. This is
// much smaller than the tolerance for snapping a centred insert to a mark.
const partitionToleranceMm = 1e-8;
export type InsertRoot = {
  path: Path;
  host: Seam;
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
  rings: Map<Piece, Path[]>,
  seams: Map<Seam, ResolvedSeam>,
  intervals: Map<Seam, XY[]>
) {
  if (!roots.size) return;
  const next = new Map<Path, Path>();
  for (const ring of rings.values()) {
    ring.forEach((p, i) => next.set(p, ring[(i + 1) % ring.length]));
  }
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
    const path = end ? side.paths.at(-1)! : side.paths[0];
    return vertex(end !== side.reverse ? next.get(path)! : path);
  }
  for (const { a, b } of seams.values()) {
    for (const end of [false, true]) {
      const u = endpoint(a, end), v = endpoint(b, end);
      if (u !== v) parent.set(u, v);
    }
  }

  // Compare the ends of the surviving intervals, preserving the original
  // range for overlap validation and JSON. Only a complete interval can
  // support a root, even when its requested ends were close to other cuts.
  const hosts = new Map<Seam, { cuts: number[]; stations: Station[] }>();
  function anchors({ host, range: [lo, hi], location }: InsertRoot) {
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
  for (const group of roots.values()) {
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
}
