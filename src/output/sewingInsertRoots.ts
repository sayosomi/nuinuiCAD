import type { Path, XY } from "./sewingOutline";
import type { Assembly, Piece } from "./sewingSource";

type Seam = Assembly["seams"][number];
type Chain = { paths: Path[]; reverse: boolean; length: number };
export type InsertRoot = {
  path: Path;
  host: Seam;
  range: XY;
  output: { reverse: boolean };
  explicit: boolean;
  perpendicular: boolean;
  location: string;
};

/** A path names its start vertex on the dart-closed ring. Join the ends
 * of matched seams before comparing roots, including on the host shell.
 * Two flat coordinates alone say nothing about a join after sewing. */
export function resolveInsertRoots(
  roots: Map<Piece, InsertRoot[]>,
  rings: Map<Piece, Path[]>,
  seams: Map<Seam, { a: Chain; b: Chain }>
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

  function anchor(host: Seam, distance: number) {
    const { a } = seams.get(host)!;
    if (distance === 0) return endpoint(a, false);
    if (distance === a.length) return endpoint(a, true);
    // Interior stations refer to the authored a-side distance on this seam.
    return host.name + "@" + distance;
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
    const stations = ordered.map(r => r.range.map(d => anchor(r.host, d)));
    const used = new Set<Path | string>();
    let previous: Path | string | undefined;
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
