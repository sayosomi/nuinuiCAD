import { eps, gap, insidePanel, insetRootLength, type Panel, type Path, type XY } from "./sewingOutline";
import { resolveSeamPaths, seamGeometry, station, type Chain } from "./sewingMeasurements";
import { boundarySlit, contact, containsPoint, edges, lineEdge, type Edges } from "./sewingRingContact";
import { sewingDiamonds } from "./sewingDiamonds";
import { resolveInsertRoots, ringSuccessors, validateFold, type InsertRoot } from "./sewingInsertRoots";
import { attr, id, list, memberId, type Assembly, type Member, type Piece, type Values } from "./sewingSource";

type Seam = Assembly["seams"][number];
type Dart = Assembly["darts"][number];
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

export function sewingSeams(plan: Assembly, panels: Map<Piece, Panel>, v: Values) {
  const { field, where, choice } = v;
  if (!plan.seams.length) throw Error(where(plan.source) + " には sew で縫い目を1本以上指定してください。");
  const geometry = seamGeometry(plan, panels, v);
  const { panel, path, mark, pairs, tucks, finished } = geometry;
  const bend = (p: Piece) => field(p.fabric.declaration, "bend");
  const owners = new Map(plan.chambers.flatMap((ch) => ch.parts.map((p) => [p, ch] as const)));
  const legs = new Set<Path>();
  const { diamonds, excluded, crosses } = sewingDiamonds(plan, panels, v);
  const slits = new Map<Piece, Edges>();
  function slitHost(m: Member, location: string, boundary: boolean) {
    const { piece } = m;
    const shape = panel(piece);
    try {
      const [line] = shape.internal(m.name, m.side, "slit");
      const { start, end } = line.parts[0];
      const segment = lineEdge(line.parts[0]);
      const rim = edges(shape.paths);
      if (boundary) {
        if (!insidePanel(shape, end) || !boundarySlit(segment[0], rim))
          throw Error("始点だけを外周上に置き、先端は布の内側に置いてください。");
      } else if (!insidePanel(shape, start) || !insidePanel(shape, end) || !containsPoint(rim, start) || contact(segment, rim))
        throw Error("全長を外周に触れないよう布の内側に置いてください。");
      const previous = slits.get(piece) ?? [];
      if (excluded(piece, start) || crosses(piece, segment) || contact(segment, previous))
        throw Error("他の切り込みまたはひし形ダーツに接触・重複しています。");
      previous.push(...segment);
      slits.set(piece, previous);
      return {
        a: { piece, paths: [line], reverse: false, length: line.section.lengthMm },
        matchMm: [],
        slit: { piece: id(piece.name), slit: memberId(m), start, end, ...(boundary ? { boundaryStart: true } : {}) }
      };
    } catch (e) {
      throw Error(location + ` の切り込み「${piece.name}.${memberId(m)}」` + (e instanceof Error ? e.message : e), { cause: e });
    }
  }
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

  const { rings, neighbor, options, directions, resolved } = resolveSeamPaths(plan, geometry, legs, v);
  const format = (chain: Chain) => ({
    piece: id(chain.piece.name),
    sections: chain.paths.map((p) => ({ id: p.section.id, reverse: chain.reverse }))
  });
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
  const intervals = new Map<Seam | Dart | Member, XY[]>();
  const shapedRoots = new Map<Piece, InsertRoot[]>();
  const inserts = Object.fromEntries(
    plan.inserts.map(({ source, name, root, into, center, reverseRoot }) => {
      const target = "piece" in into ? slitHost(into, where(source, "into"), !!attr(source, "slitStart")) :
        "left" in into ? dartHosts.get(into)! : resolved.get(into)!;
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
      const halfFold = attr(source, "halfFold") ? { over: choice(source, "halfFold", ["start", "end"]) } : undefined;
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
      if (!(0 <= lo && lo < hi && hi <= host.length) || used.some(([x, y]) => lo < y && hi > x))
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
      if (!slit && !splitBag && !dart && perpendicular && !chain && !pair && !fold && !reverseRoot)
        throw invalid("根元の向きが取付区間と直交しています。");
      const rootRef = "fold" in root
        ? { fold: root.fold.map(s => id(s.name)), reverse: !!reverseRoot }
        : "piece" in root
          ? {
              piece: id(root.piece.name),
              section: memberId(root),
              reverse: slit || dart || root.reverse ? base.reverse : base.reverse !== dot < 0
            }
          : { seam: id(root.name), ...(halfFold ? { halfFold } : {}), reverse: !!reverseRoot || (!halfFold && !dart && dot < 0) };
      const layers = pair ?? splitBag;
      if (!halfFold && layers && "a" in root && "a" in into) {
        const { a, b } = resolved.get(root)!;
        const front = layers.parts[0];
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
      if (chain && !("piece" in into)) {
        let host: InsertRoot["host"];
        if ("left" in into) {
          // Walk past adjoining closed legs to the first surviving rim vertex.
          const paths = panel(into.left.piece).paths;
          let i = paths.indexOf(path(into.left));
          if (!rings.get(into.left.piece)?.length) throw invalid("ダーツの口に外周の縫い目がありません。");
          while (legs.has(paths[i])) i = (i + 1) % paths.length;
          host = { dart: into, mouth: paths[i] };
        } else host = into;
        const group = shapedRoots.get(base.piece) ?? [];
        group.push({
          path: base.paths[0], host, range: rangeMm, output: rootRef,
          explicit: !!reverseRoot, perpendicular, location: where(source, "root")
        });
        shapedRoots.set(base.piece, group);
      }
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
