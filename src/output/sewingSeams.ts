import { eps, gap, insidePanel, type Panel, type Path, type XY } from "./sewingOutline";
import { resolveSeamPaths, seamGeometry, type Chain } from "./sewingMeasurements";
import { boundarySlit, contact, containsPoint, edges, lineEdge, type Edges } from "./sewingRingContact";
import { sewingDiamonds } from "./sewingDiamonds";
import { resolveInsertions } from "./sewingInserts";
import { ringSuccessors, validateFold } from "./sewingInsertRoots";
import { attr, id, memberId, type Assembly, type Member, type Piece, type Values } from "./sewingSource";

type Dart = Assembly["darts"][number];
export function sewingSeams(plan: Assembly, panels: Map<Piece, Panel>, v: Values) {
  const { field, where, choice } = v;
  if (!plan.seams.length) throw Error(where(plan.source) + " には sew で縫い目を1本以上指定してください。");
  const geometry = seamGeometry(plan, panels, v);
  const { panel, path, mark, tucks, finished } = geometry;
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

  const paths = resolveSeamPaths(plan, geometry, legs, v);
  const { rings, neighbor, directions, resolved } = paths;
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
  const inserts = resolveInsertions(plan, geometry, paths, v, { dartHosts, slitHost, legs });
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
