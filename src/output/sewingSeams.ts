import { eps, gap, insidePanel, insetRootLength, type Panel, type Path, type XY } from "./sewingOutline";
import { sewingTucks } from "./sewingTucks";
import { sewingDiamonds } from "./sewingDiamonds";
import { resolveInsertRoots, ringSuccessors, validateFold, type InsertRoot } from "./sewingInsertRoots";
import { attr, id, list, memberId, type Assembly, type Member, type Piece, type Values } from "./sewingSource";

type Seam = Assembly["seams"][number];
type Dart = Assembly["darts"][number];
type Chain = { paths: Path[]; reverse: boolean; piece: Piece; length: number };

function straightRoot({ points }: Path) {
  const start = points[0], end = points.at(-1)!;
  const dx = end[0] - start[0], dy = end[1] - start[1];
  const length = gap(start, end);
  return length > eps && points.every(([x, y], i) =>
    Math.abs((x - start[0]) * dy - (y - start[1]) * dx) < eps * length &&
    (!i || (x - points[i - 1][0]) * dx + (y - points[i - 1][1]) * dy >= 0)
  );
}

function stationHits(chain: Chain, mark: XY, mode: "match" | "tuck") {
  const hits: number[] = [];
  let base = 0;
  for (const { points, section } of chain.paths) {
    let distance = Infinity,
      length = 0,
      best = 0;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i],
        l = gap(a, b);
      if (!l) continue;
      const x = (b[0] - a[0]) / l,
        y = (b[1] - a[1]) / l;
      const t = Math.min(l, Math.max(0, (mark[0] - a[0]) * x + (mark[1] - a[1]) * y));
      const d = gap(mark, [a[0] + x * t, a[1] + y * t]);
      if (d < distance) {
        distance = d;
        best = length + t;
      }
      length += l;
    }
    if (mode === "tuck" ? distance < eps : distance <= 0.001)
      hits.push(base + section.lengthMm * (chain.reverse ? 1 - best / length : best / length));
    base += section.lengthMm;
  }
  return hits;
}

function station(chain: Chain | Chain[], mark: XY, mode: "match" | "tuck" = "match") {
  const hits = (Array.isArray(chain) ? chain : [chain]).flatMap(c => stationHits(c, mark, mode));
  if (!hits.length || Math.max(...hits) - Math.min(...hits) >= eps)
    throw Error("合印の位置を縫い目上で特定できません。");
  return hits[0];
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

function seamIntervals(matchMm: XY[], a: number, b: number): XY[] {
  const knots: XY[] = [[0, 0], ...matchMm, [a, b]];
  return knots.slice(1).map(([x, y], i) => [x - knots[i][0], y - knots[i][1]]);
}

function compatible(intervals: XY[], a: number, b: number, ease: string, tolerance: number) {
  if (!intervals.every(([x, y]) => x > 0 && y > 0)) return false;
  if (ease !== "none") return true;
  const equal = (x: number, y: number) => Math.abs(x - y) <= tolerance + 1e-8;
  return equal(a, b) && intervals.every(([x, y]) => equal(x, y));
}

// Resolve travel independently of which fabric is eased. A short span
// must not silently flip the seam or borrow excess past a match mark.
function easeError(intervals: XY[], ease: string, tolerance: number) {
  if (ease !== "aIntoB" && ease !== "bIntoA") return;
  const i = intervals.findIndex(([a, b]) => (ease === "aIntoB" ? b - a : a - b) > tolerance + 1e-8);
  if (i < 0) return;
  const [a, b] = intervals[i];
  return (
    `の第${i + 1}区間（a: ${a.toFixed(4)} mm、b: ${b.toFixed(4)} mm）では` +
    ` @${ease} でいせる側が短すぎます。合印の位置といせる側を確認してください。`
  );
}

export function sewingSeams(plan: Assembly, panels: Map<Piece, Panel>, v: Values) {
  const { field, where, choice } = v;
  if (!plan.seams.length) throw Error(where(plan.source) + " には sew で縫い目を1本以上指定してください。");
  const panel = (p: Piece) => panels.get(p)!;
  const path = (m: Member) => panel(m.piece).paths.find((p) => p.section.id === memberId(m))!;
  const mark = (m: Member) => {
    const marks = panel(m.piece).marks;
    const key = marks.has(memberId(m)) ? memberId(m) : id(m.name);
    const point = marks.get(key);
    if (!point)
      throw Error(where(m.piece.panel.declaration, "marks") + " の " + m.name + " は左右を指定してください。");
    return { key, point };
  };
  const bend = (p: Piece) => field(p.fabric.declaration, "bend");
  const owners = new Map(plan.chambers.flatMap((ch) => ch.parts.map((p) => [p, ch] as const)));
  const pairs = new Map(plan.unfilled.flatMap(pair => pair.parts.map(p => [p, pair] as const)));
  const { tucks, folded, finished } = sewingTucks(plan, panel, path, mark, station, v);
  const legs = new Set<Path>();
  const { diamonds, excluded } = sewingDiamonds(plan, panels, v);
  const dartHosts = new Map<Dart, { a: Chain; b: Chain; matchMm: XY[]; toleranceMm: number }>();
  const outerDarts = Object.fromEntries(
    plan.darts.map(dart => {
      const { name, left, right, source } = dart;
      if (!left.piece.shapedInsert && owners.get(left.piece)?.fill !== "afterSewing")
        throw Error(where(source) + " のダーツは主室の布または挟み込む単布に指定してください。");
      const { paths } = panel(left.piece);
      const a = path(left),
        b = path(right);
      const next = (p: Path) => paths[(paths.indexOf(p) + 1) % paths.length];
      const toleranceMm = field(source, "toleranceMm", 0.001);
      const ease = choice(source, "ease", ["none", "stretchShorter", "leftIntoRight", "rightIntoLeft"], "none");
      const l = a.section.lengthMm, r = b.section.lengthMm;
      const forward = next(a) === b;
      if (!forward && next(b) !== a) throw Error(where(source) + " のダーツには隣り合う2区間を指定してください。");
      if (ease === "none" && Math.abs(l - r) > toleranceMm + 1e-8)
        throw Error(where(source) + " のダーツには隣り合う等長の2区間を指定してください。");
      if ((ease === "leftIntoRight" && r - l > toleranceMm + 1e-8) ||
          (ease === "rightIntoLeft" && l - r > toleranceMm + 1e-8))
        throw Error(where(source, "ease") + ` のダーツ「${name}」は @${ease} でいせる側が短すぎます（left: ${l.toFixed(5)} mm、right: ${r.toFixed(5)} mm）。`);
      // Both chains start at the mouth. Only traversal depends on rim order.
      dartHosts.set(dart, {
        a: { paths: [a], piece: left.piece, length: l, reverse: !forward },
        b: { paths: [b], piece: right.piece, length: r, reverse: forward },
        matchMm: [], toleranceMm
      });
      legs.add(a);
      legs.add(b);
      return [
        id(name),
        {
          piece: id(left.piece.name),
          legs: [a.section.id, b.section.id],
          ...(attr(source, "ease") ? { ease } : {}),
          toleranceMm,
          bend: field(source, "bend", bend(left.piece))
        }
      ] as const;
    })
  );

  const darts = { ...outerDarts, ...diamonds };

  // Closed dart mouths are adjacent in the sewing ring. Subdivision
  // endpoints are not match marks. Only explicit pairs split the metric.
  const rings = new Map(plan.pieces.map((p) => [p, panel(p).paths.filter((s) => !legs.has(s))]));
  const neighbor = new Map<Path, { seam: Seam; other: Piece }>();
  for (const seam of plan.seams) {
    for (const m of seam.a) neighbor.set(path(m), { seam, other: seam.b[0].piece });
    for (const m of seam.b) neighbor.set(path(m), { seam, other: seam.a[0].piece });
  }
  function adjacent(chain: Chain, end: boolean) {
    const ring = rings.get(chain.piece)!;
    const i = ring.indexOf(end ? chain.paths.at(-1)! : chain.paths[0]);
    return neighbor.get(ring[(i + (end !== chain.reverse ? 1 : -1) + ring.length) % ring.length]);
  }
  function options(side: Member[]): Chain[] {
    const piece = side[0].piece,
      paths = side.map(path),
      ring = rings.get(piece)!;
    const length = paths.reduce((n, p) => n + finished(p), 0);
    const natural = paths[0].reversed;
    return [natural, !natural]
      .filter((reverse) =>
        paths.every(
          (p, i) =>
            (!side[i].reverse || reverse !== p.reversed) &&
            (!i || ring[(ring.indexOf(paths[i - 1]) + (reverse ? -1 : 1) + ring.length) % ring.length] === p)
        )
      )
      .map((reverse) => ({ paths, piece, length, reverse }));
  }
  const samePanel = (a: Piece, b: Piece) =>
    a.panel.declaration === b.panel.declaration && a.panel.instanceId === b.panel.instanceId;
  const format = (chain: Chain) => ({
    piece: id(chain.piece.name),
    sections: chain.paths.map((p) => ({ id: p.section.id, reverse: chain.reverse }))
  });
  const resolved = new Map<Seam, { a: Chain; b: Chain; matchMm: XY[]; ease: string }>();
  const directions = new Map<Piece, number>();
  for (const ch of plan.chambers) directions.set(ch.parts.includes(plan.front) ? plan.front : ch.parts[0], 1);
  // An unpressurized cut has its own orientation. The two sides of a
  // self-seam must traverse its rim oppositely, without seeding a chamber.
  for (const piece of plan.pieces) if (piece.shapedInsert) directions.set(piece, 1);
  for (const { parts } of plan.unfilled) directions.set(parts[0], 1);
  const remaining = new Set(plan.seams);
  while (remaining.size) {
    const before = remaining.size;
    for (const s of remaining) {
      const tolerance = field(s.source, "toleranceMm", 0.2);
      const ease = choice(s.source, "ease", ["none", "stretchShorter", "aIntoB", "bIntoA"], "none");
      const left = s.a[0].piece,
        right = s.b[0].piece;
      const l = directions.get(left),
        r = directions.get(right);
      if (!l && !r) continue;
      const issue = (message: string) => Error(where(s.source, "a") + " " + message);
      const pair = pairs.has(left);
      if (pair && ease !== "none") throw issue("unfilled は折った後で等長にしてください。");
      const ac = options(s.a),
        bc = options(s.b);
      if (!ac.length || !bc.length) throw issue("区間がつながりません。順序と reverse を確認してください。");
      const candidates = [];
      for (const a of ac)
        for (const b of bc) {
          const sign = a.reverse === b.reverse ? -1 : 1;
          if (l && r && l * sign !== r) continue;
          if (
            samePanel(left, right) &&
            s.a.length === s.b.length &&
            s.a.every((m, i) => memberId(m) === memberId(s.b[i])) &&
            a.reverse !== b.reverse
          )
            continue;
          let matchMm: XY[];
          try {
            const distance = (chain: Chain, m: Member) => {
              const d = station(chain, mark(m).point);
              return folded(chain.paths, chain.reverse, d);
            };
            matchMm = s.matches.map(([u, w]) => [distance(a, u), distance(b, w)]);
          } catch (e) {
            throw issue(String(e));
          }
          const intervals = seamIntervals(matchMm, a.length, b.length);
          if (!compatible(intervals, a.length, b.length, ease, tolerance)) continue;
          // At a shared endpoint, adjoining sections can belong to the same
          // seam, or meet the same third piece at a three-way junction.
          const linked = [false, true].some((end) => {
            const u = adjacent(a, end),
              w = adjacent(b, end);
            return u && w && u.seam !== s && w.seam !== s && (u.seam === w.seam || (!pair && u.other === w.other));
          });
          candidates.push({ a, b, matchMm, sign, linked, intervals });
        }
      if (!candidates.length) throw issue("全長、合印間の長さ、または縫い方向が一致しません。");
      const feasible = candidates.some((c) => c.linked) ? candidates.filter((c) => c.linked) : candidates;
      if (feasible.some((c) => c.sign !== feasible[0].sign)) continue;
      const selected = feasible[0];
      const error = easeError(selected.intervals, ease, tolerance);
      if (error) throw Error(where(s.source, "ease") + " 縫い目「" + s.name + "」" + error);
      resolved.set(s, { ...selected, ease });
      if (l) directions.set(right, l * selected.sign);
      else directions.set(left, r! * selected.sign);
      remaining.delete(s);
    }
    if (before === remaining.size) {
      const s = [...remaining][0];
      throw Error(where(s.source, "a") + " の縫い方向が決まりません。接続、合印または reverse を指定してください。");
    }
  }
  // A dart can consume an entire rim without joining the cut to its
  // chamber. Only seams propagate a direction from the chamber's reference piece.
  for (const chamber of plan.chambers) {
    const loose = chamber.parts.find((piece) => !directions.has(piece));
    if (loose) {
      throw Error(where(chamber.source, "parts") + " の " + loose.name + " が同じ室の布と縫い合わされていません。");
    }
  }
  const seams = Object.fromEntries(
    plan.seams.map((s) => {
      const { a, b, matchMm, ease } = resolved.get(s)!;
      return [
        id(s.name),
        {
          a: format(a),
          b: format(b),
          matchMm,
          toleranceMm: field(s.source, "toleranceMm", 0.2),
          bend: field(s.source, "bend", s.bend === "0" ? 0 : bend(a.piece)),
          ease
        }
      ] as const;
    })
  );

  const next = ringSuccessors(rings);
  for (const chamber of plan.chambers) {
    if (chamber.fill === "afterSewing") continue;
    if (chamber.foldedRoot) {
      validateFold(chamber.foldedRoot.fold, resolved, next, where);
      continue;
    }
    // The conventional bag copies one rim, so every station must coincide.
    const [first, second] = chamber.parts;
    const perimeter = new Set<number>();
    for (const p of panel(first).paths) {
      const link = neighbor.get(p);
      if (!link || link.other !== second)
        throw Error(where(chamber.source) + " の先詰めする袋は表裏を縫い合わせてください。");
      const seam = seams[id(link.seam.name)];
      if (
        seam.matchMm.some(([x, y]) => Math.abs(x - y) >= eps) ||
        seam.a.sections.length !== seam.b.sections.length ||
        seam.a.sections.some((a, i) => a.id !== seam.b.sections[i].id || a.reverse !== seam.b.sections[i].reverse)
      )
        throw Error(where(link.seam.source) + " の先詰めには表裏の区間・向き・合印を揃えてください。");
      if (!plan.inserts.some((m) => m.root === link.seam)) perimeter.add(seam.bend);
    }
    if (perimeter.size !== 1)
      throw Error(where(chamber.source) + " の先詰めする袋の外周の bend を統一してください。");
  }
  // Each finished perimeter station has a unique counterpart. In
  // particular, two adjacent roots must share Y on *both* cuts.
  for (const { parts: [front, back], source } of plan.unfilled) {
    const mates = new Map<Path, Path>();
    for (const [s, { a, b, matchMm }] of resolved) {
      if (a.piece !== front && b.piece !== front) continue;
      const [left, right] = a.piece === front ? [a, b] : [b, a];
      const mismatch = () => Error(where(s.source, "b") + " の unfilled の区間と合印は折った後で揃えてください。");
      if (left.paths.length !== right.paths.length || matchMm.some(([x, y]) => Math.abs(x - y) >= 0.001))
        throw mismatch();
      let leftMm = 0, rightMm = 0;
      for (let i = 0; i < left.paths.length; i++) {
        const p = left.paths[i], q = right.paths[i];
        const l = finished(p), r = finished(q);
        leftMm += l;
        rightMm += r;
        if (Math.abs(l - r) >= 0.001 || Math.abs(leftMm - rightMm) >= 0.001) throw mismatch();
        const [start, end] = left.reverse === right.reverse ? [q, next.get(q)!] : [next.get(q)!, q];
        for (const [from, to] of [[p, start], [next.get(p)!, end]]) {
          if (mates.has(from) && mates.get(from) !== to)
            throw Error(where(s.source, "b") + " の unfilled の外周の端点が一致しません。");
          mates.set(from, to);
        }
      }
    }
    if (mates.size !== panel(front).paths.length || new Set(mates.values()).size !== panel(back).paths.length)
      throw Error(where(source, "parts") + " の unfilled の外周が一致しません。");
  }
  const intervals = new Map<Seam | Dart, XY[]>();
  const shapedRoots = new Map<Piece, InsertRoot[]>();
  const inserts = Object.fromEntries(
    plan.inserts.map(({ source, name, root, into, center, reverseRoot }) => {
      const target = "left" in into ? dartHosts.get(into)! : resolved.get(into)!;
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
      const rootLength = base.length + (fold ? resolved.get(fold[1])!.a.length : 0);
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
      if (!(0 <= lo && lo < hi && hi <= host.length) || used.some(([x, y]) => lo < y && hi > x))
        throw Error(where(source, center ? "center" : "rangeMm") + " 取付区間が縫い目の範囲外、または別の取付区間と重なります。");
      const insetMm = field(source, "insetMm", 0);
      if (pair && insetMm !== 0) throw invalid("unfilled の insetMm は 0 にしてください。");
      const chain = "piece" in root && (base.piece.shapedInsert || base.piece.pairedInsert || !straight);
      if (dart && (fold || chain || pair))
        throw invalid("外周ダーツには直線の根元が1本の単布または同形の先詰め袋を指定してください。");
      if ((fold || chain) && insetMm !== 0)
        throw invalid("単布の曲線・複合経路・複数の根元、ダーツ・縫い目のある単布と折った肩口の insetMm は 0 にしてください。");
      const ease = choice(source, "ease", ["none", "stretchShorter"], pair ? "none" : "stretchShorter");
      if (pair && ease !== "none") throw invalid("unfilled の取付は @none にしてください。");
      const length = insetMm ? insetRootLength(panel(base.piece), base.paths[0], insetMm) : rootLength;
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
      if (!dart && perpendicular && !chain && !pair && !fold && !reverseRoot)
        throw invalid("根元の向きが取付区間と直交しています。");
      const rootRef = "fold" in root
        ? { fold: root.fold.map(s => id(s.name)), reverse: !!reverseRoot }
        : "piece" in root
          ? {
              piece: id(root.piece.name),
              section: memberId(root),
              reverse: dart || root.reverse ? base.reverse : base.reverse !== dot < 0
            }
          : { seam: id(root.name), reverse: !!reverseRoot || (!dart && dot < 0) };
      if (pair && "a" in root && "a" in into) {
        const { a, b } = resolved.get(root)!;
        const front = pair.parts[0];
        const side = a.piece === front ? a : b;
        // resolveInsertRoots works in ring order. A sewn root records
        // direction relative to the resolved seam instead.
        const group = shapedRoots.get(front) ?? [];
        group.push({
          path: side.paths[0], host: into, range: rangeMm,
          output: {
            get reverse() { return rootRef.reverse !== side.reverse; },
            set reverse(value: boolean) { rootRef.reverse = value !== side.reverse; }
          },
          explicit: !!reverseRoot, perpendicular, location: where(source, "root")
        });
        shapedRoots.set(front, group);
      }
      if (chain && "a" in into) {
        const group = shapedRoots.get(base.piece) ?? [];
        group.push({
          path: base.paths[0], host: into, range: rangeMm, output: rootRef,
          explicit: !!reverseRoot, perpendicular, location: where(source, "root")
        });
        shapedRoots.set(base.piece, group);
      }
      return [
        id(name),
        {
          root: rootRef,
          into: dart ? { dart: id(into.name) } : id(into.name),
          ...(centerId ? { center: centerId, widthMm } : { rangeMm }),
          insetMm,
          ease
        }
      ] as const;
    })
  );
  resolveInsertRoots(shapedRoots, next, resolved, intervals);
  const free = plan.free.map((m) => ({ piece: id(m.piece.name), section: memberId(m) }));
  const site = (m: Member) => ({ piece: id(m.piece.name), xyMm: mark(m).point });
  const attachments = Object.fromEntries(
    plan.attachments.map(({ source, name, part, to }) => {
      if (owners.get(part.piece)?.parts[0] !== part.piece)
        throw Error(where(source, "part") + " の取付元は先詰めの室の先頭の布を指定してください。");
      const target = site(to);
      if (!insidePanel(panel(to.piece), target.xyMm))
        throw Error(where(source, "to") + " の取付先は主室の布の内側に置いてください。");
      if (excluded(to.piece, target.xyMm))
        throw Error(where(source, "to") + " の取付先はひし形ダーツの外側に置いてください。");
      const from = site(part);
      if (!panel(part.piece).paths.some((p) => p.ends.some((q) => gap(q, from.xyMm) < eps)))
        throw Error(where(source, "part") + " の取付点は区間の端点に置いてください。");
      return [
        id(name),
        {
          from,
          to: target,
          join: choice(source, "join", ["surfacePoint"]),
          side: choice(source, "side", ["outside"]),
          direction: choice(source, "direction", ["up", "down", "left", "right"]),
          rootAngleDeg: field(source, "rootAngleDeg"),
          bendLengthMm: field(source, "bendLengthMm"),
          endAngleDeg: field(source, "endAngleDeg"),
          bendProfile: choice(source, "bendProfile", ["circular"])
        }
      ] as const;
    })
  );
  return { darts, seams, inserts, free, attachments, tucks };
}
