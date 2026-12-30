import { eps, gap, insetRoot, type Path, type XY } from "./sewingOutline";
import type { resolveSeamPaths, seamGeometry, Chain } from "./sewingMeasurements";
import { resolveInsertRoots, ringSuccessors, type InsertRoot } from "./sewingInsertRoots";
import { attr, id, list, memberId, type Assembly, type Member, type Piece, type Values } from "./sewingSource";

type Seam = Assembly["seams"][number];
type Dart = Assembly["darts"][number];
type Insert = Assembly["inserts"][number];
type Targets = {
  legs: Set<Path>;
  dartHosts: Map<Dart, { a: Chain; b: Chain; matchMm: XY[]; toleranceMm: number }>;
  slitHost: (m: Member, location: string, boundary: boolean) => {
    a: Chain; matchMm: XY[]; slit: { piece: string; slit: string; start: XY; end: XY; boundaryStart?: boolean };
  };
};

export type Mount = {
  base: Chain;
  host: Chain;
  rangeMm: XY;
  rootRef: { reverse: boolean };
  inset?: XY[];
};
type Inspection = {
  mounts: Map<Insert, Mount>;
  issues: Map<Insert, string>;
  rootGroup: Map<Piece, Insert[]>;
};

function straightRoot({ points }: Path) {
  const start = points[0], end = points.at(-1)!;
  const dx = end[0] - start[0], dy = end[1] - start[1];
  const length = gap(start, end);
  return length > eps && points.every(([x, y], i) =>
    Math.abs((x - start[0]) * dy - (y - start[1]) * dx) < eps * length &&
    (!i || (x - points[i - 1][0]) * dx + (y - points[i - 1][1]) * dy >= 0)
  );
}

function at(chain: Chain, distance: number): XY {
  for (const { points, section } of chain.paths) {
    if (distance > section.lengthMm + eps) {
      distance -= section.lengthMm;
      continue;
    }
    let remaining = chain.reverse ? section.lengthMm - distance : distance;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i],
        l = gap(a, b);
      if (l && remaining <= l)
        return [a[0] + ((b[0] - a[0]) * remaining) / l, a[1] + ((b[1] - a[1]) * remaining) / l];
      remaining -= l;
    }
    return points.at(-1)!;
  }
  throw Error("縫い目の範囲外です。");
}

/** Export requires all targets. Inspection requests only the inserts
 * belonging to sew rows and keeps failures local to their root group. */
export function resolveInsertions(
  plan: Assembly, geometry: ReturnType<typeof seamGeometry>, paths: ReturnType<typeof resolveSeamPaths>,
  v: Values, targets?: Targets, inspection?: Inspection
) {
  const { field, where, choice } = v;
  const { panel, path, mark, pairs, station } = geometry;
  const { rings, options, resolved } = paths;
  const next = ringSuccessors(rings);
  const owners = new Map(plan.chambers.flatMap(ch => ch.parts.map(p => [p, ch] as const)));
  const intervals = new Map<Seam | Dart | Member, XY[]>();
  const shapedRoots = new Map<Piece, InsertRoot[]>();
  function resolve(item: Insert) {
    const { source, name, root, into, center, reverseRoot } = item;
    const target = "piece" in into ? targets!.slitHost(into, where(source, "into"), !!attr(source, "slitStart")) :
      "left" in into ? targets!.dartHosts.get(into)! : resolved.get(into)!;
    const slit = "slit" in target ? target.slit : undefined;
    const { a: host, matchMm } = target;
    const dart = "toleranceMm" in target;
    if (dart && Math.abs(host.length - target.b.length) > target.toleranceMm + 1e-8)
      throw Error(where(source, "into") + " の取付先には両脚が等長の外周ダーツを指定してください。");
    const fold = "fold" in root ? root.fold : undefined;
    const base = "piece" in root ? options([root])[0] : resolved.get("fold" in root ? root.fold[0] : root)!.a;
    const invalid = (reason: string) => Error(where(source, "root") + " " + reason);
    const straight = base.paths.length === 1 && base.paths[0].section.segments.length === 1 &&
      base.paths[0].section.segments[0].kind === "line";
    const pair = pairs.get(base.piece);
    const bag = owners.get(base.piece);
    const splitBag = bag?.splitRoot ? bag : undefined;
    if (pair && "a" in root) {
      const { a, b } = resolved.get(root)!;
      for (const side of [a, b]) {
        const p = side.paths[0];
        if (side.paths.length !== 1 || !straightRoot(p))
          throw invalid("unfilled の根元には各布の直線1区間を指定してください。");
      }
      if (Math.abs(a.length - b.length) >= 0.001)
        throw invalid("unfilled の根元は折った後の長さを揃えてください。");
    }
    if (!pair && !("piece" in root) && !fold && !straight)
      throw invalid("根元には直線を1本指定してください。");
    let halfFold: { over: "start" | "end" } | undefined;
    if (attr(source, "halfFold")) {
      if (!pair || !("a" in root)) throw invalid("halfFold には unfilled の根元を指定してください。");
      const { a, b } = resolved.get(root)!;
      const front = a.piece === pair.parts[0] ? a : b;
      // Source names the endpoint on the drawn line. The receiver sees
      // the same material section in ring order, independent of sew travel.
      const start = choice(source, "halfFold", ["start", "end"]) === "start";
      halfFold = { over: start !== front.paths[0].reversed ? "start" : "end" };
    }
    const rootLength = halfFold ? base.length / 2 : base.length + (fold ? resolved.get(fold[1])!.a.length : 0);
    const widthMm =
      !attr(source, "width") || attr(source, "width") === "@rootLength" ? undefined : field(source, "width");
    let centerId: string | undefined;
    let rangeMm: XY;
    if (center) {
      const m = mark(center);
      centerId = m.key;
      let pos: number;
      try {
        pos = station(dart ? [host, target.b] : host, m.point);
      } catch (e) {
        throw Error(where(source, "center") + " " + String(e), { cause: e });
      }
      const half = (widthMm ?? rootLength) / 2;
      // Only center-based interval ends snap to the nearest side-a knot
      // in the importer. Explicit ranges are already final distances.
      const knots = [0, ...matchMm.map(([x]) => x), host.length];
      const snapped = (x: number) => {
        const near = knots.reduce((a, b) => (Math.abs(b - x) < Math.abs(a - x) ? b : a));
        return Math.abs(near - x) < eps ? near : x;
      };
      rangeMm = [snapped(pos - half), snapped(pos + half)];
    } else {
      const pair = list(source, "rangeMm").map((x) => v.number(source, x, "rangeMm"));
      if (pair.length !== 2) throw invalid("rangeMm には2つの距離を指定してください。");
      rangeMm = [pair[0], pair[1]];
    }
    const [lo, hi] = rangeMm;
    const used = intervals.get(into) ?? [];
    // Only the boundary-slit tip shares the receiver's 1e-8 mm snap.
    // Keep the authored interval, including a nominally full-length end.
    const limit = slit?.boundaryStart && Math.abs(hi - host.length) <= 1e-8 ? hi : host.length;
    if (!(0 <= lo && lo < hi && hi <= limit) || used.some(([x, y]) => lo < y && hi > x))
      throw Error(where(source, center ? "center" : "rangeMm") + " 取付区間が縫い目の範囲外、または別の取付区間と重なります。");
    const insetMm = field(source, "insetMm", 0);
    if (pair && insetMm !== 0) throw invalid("unfilled の insetMm は 0 にしてください。");
    const chain = "piece" in root && (base.piece.shapedInsert || base.piece.pairedInsert || !straight);
    if (slit && (!("piece" in root) || chain || insetMm !== 0))
      throw invalid("切り込みには直線の根元が1本の単布を insetMm 0 で指定してください。");
    if (splitBag && insetMm !== 0)
      throw invalid("二つの根元を持つ先詰め袋の insetMm は 0 にしてください。");
    const splitDart = dart && base.piece.pairedInsert && straight;
    if (dart && (fold || chain && !splitDart || pair))
      throw invalid("外周ダーツには直線の根元を持つ単布または同形の先詰め袋を指定してください。");
    if ((fold || chain) && insetMm !== 0)
      throw invalid("単布の曲線・複合経路・複数の根元、ダーツ・縫い目のある単布と折った肩口の insetMm は 0 にしてください。");
    const ease = choice(source, "ease", ["none", "stretchShorter"], pair ? "none" : "stretchShorter");
    if (splitDart && (lo !== 0 || ease !== "none"))
      throw invalid("2本の外周ダーツにはそれぞれ口の 0 mm から ease: @none で取り付けてください。");
    if (pair && ease !== "none") throw invalid("unfilled の取付は @none にしてください。");
    const inset = insetMm ? insetRoot(panel(base.piece), base.paths[0], insetMm) : undefined;
    const length = inset ? gap(inset[0], inset[1]) : insetMm ? 0 : rootLength;
    if (length <= eps) throw invalid("根元が消えるか分割されます。insetMm と pitchMm を確認してください。");
    if (ease === "none" && Math.abs(hi - lo - length) >= 0.001)
      throw invalid("根元の長さと取付区間の幅が一致しません。");
    used.push(rangeMm);
    intervals.set(into, used);
    const u = at(host, lo),
      w = at(host, hi),
      p = at(base, 0),
      q = at(base, pair ? base.paths[0].section.lengthMm : base.length);
    const dot = (w[0] - u[0]) * (q[0] - p[0]) + (w[1] - u[1]) * (q[1] - p[1]);
    const perpendicular = Math.abs(dot) < 1e-10;
    if (!slit && !splitBag && !dart && perpendicular && !chain && !pair && !fold && reverseRoot === undefined)
      throw invalid("根元の向きが取付区間と直交しています。");
    const rootRef = "fold" in root
      ? { fold: root.fold.map(s => id(s.name)), reverse: !!reverseRoot }
      : "piece" in root
        ? {
            piece: id(root.piece.name),
            section: memberId(root),
            reverse: slit || dart || root.reverse ? base.reverse : base.reverse !== dot < 0
          }
        : { seam: id(root.name), ...(halfFold ? { halfFold } : {}), reverse: reverseRoot ?? (!halfFold && !dart && dot < 0) };
    const layers = pair ?? splitBag;
    if (!halfFold && layers && "a" in root && "a" in into) {
      const { a, b } = resolved.get(root)!;
      const front = layers.parts[0];
      const side = a.piece === front ? a : b;
      // resolveInsertRoots works in ring order. A sewn root records
      // direction relative to the resolved seam instead.
      const group = shapedRoots.get(front) ?? [];
      group.push({
        item,
        path: side.paths[0], host: into, range: rangeMm,
        output: {
          get reverse() { return rootRef.reverse !== side.reverse; },
          set reverse(value: boolean) { rootRef.reverse = value !== side.reverse; }
        },
        explicit: !!reverseRoot, perpendicular, location: where(source, "root")
      });
      shapedRoots.set(front, group);
    }
    if (chain && !("piece" in into)) {
      let host: InsertRoot["host"];
      if ("left" in into) {
        // Walk past adjoining closed legs to the first surviving rim vertex.
        const paths = panel(into.left.piece).paths;
        let i = paths.indexOf(path(into.left));
        if (!rings.get(into.left.piece)?.length) throw invalid("ダーツの口に外周の縫い目がありません。");
        while (targets!.legs.has(paths[i])) i = (i + 1) % paths.length;
        host = { dart: into, mouth: paths[i] };
      } else host = into;
      const group = shapedRoots.get(base.piece) ?? [];
      group.push({
        item,
        path: base.paths[0], host, range: rangeMm, output: rootRef,
        explicit: !!reverseRoot, perpendicular, location: where(source, "root")
      });
      shapedRoots.set(base.piece, group);
    }
    inspection?.mounts.set(item, { base, host, rangeMm, rootRef, inset });
    return [
      id(name),
      {
        root: rootRef,
        into: slit ?? (dart ? { dart: id(into.name) } : id(into.name)),
        ...(centerId ? { center: centerId, widthMm } : { rangeMm }),
        insetMm,
        ease
      }
    ] as const;
  }

  const entries = plan.inserts.flatMap(item => {
    try {
      return [resolve(item)];
    } catch (error) {
      if (!inspection) throw error;
      inspection.issues.set(item, error instanceof Error ? error.message : String(error));
      return [];
    }
  });
  // A missing neighbour can change the orientation of the entire root.
  // Share the original binding or range error before traversing the chain.
  if (inspection) for (const [piece, group] of inspection.rootGroup) {
    const reason = group.map(item => inspection.issues.get(item)).find(Boolean);
    if (!reason) continue;
    shapedRoots.delete(piece);
    for (const item of group) if (!inspection.issues.has(item)) inspection.issues.set(item, reason);
  }
  resolveInsertRoots(shapedRoots, next, resolved, intervals, inspection && ((group, error) => {
    for (const { item } of group) inspection.issues.set(item, error instanceof Error ? error.message : String(error));
  }));
  return Object.fromEntries(entries);
}
