import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import type { EvaluationResult } from "../geometry/evaluationTypes";
import { eps, gap, sewingOutline, type Panel, type Path, type XY } from "./sewingOutline";
import { resolveInsertions, type Mount } from "./sewingInserts";
import { seamTraces, insertTraces } from "./sewingTraces";
import { sewingTucks } from "./sewingTucks";
import { attr, id, memberId, sewingValues, type Assembly, type Member, type Piece, type Values } from "./sewingSource";

type Seam = Assembly["seams"][number];
export type Chain = { paths: Path[]; reverse: boolean; piece: Piece; length: number };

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

export function station(chain: Chain | Chain[], mark: XY, mode: "match" | "tuck" = "match") {
  const hits = (Array.isArray(chain) ? chain : [chain]).flatMap(c => stationHits(c, mark, mode));
  if (!hits.length || Math.max(...hits) - Math.min(...hits) >= eps)
    throw Error("合印の位置を縫い目上で特定できません。");
  return hits[0];
}

function seamIntervals(matchMm: XY[], a: number, b: number): XY[] {
  const knots: XY[] = [[0, 0], ...matchMm, [a, b]];
  return knots.slice(1).map(([x, y], i) => [x - knots[i][0], y - knots[i][1]]);
}

function compatible(intervals: XY[], a: number, b: number, ease: string, tolerance: number) {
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

export function seamGeometry(
  plan: Assembly, panels: Map<Piece, Panel>, v: Values, invalidFolds?: Map<Path, string>
) {
  const { where } = v;
  const panel = (p: Piece) => panels.get(p)!;
  const path = (m: Member) => panel(m.piece).paths.find((p) => p.section.id === memberId(m))!;
  const mark = (m: Member) => {
    const { marks, markErrors } = panel(m.piece);
    const error = markErrors.get(id(m.name));
    if (error) throw Error(error);
    const key = marks.has(memberId(m)) ? memberId(m) : id(m.name);
    const point = marks.get(key);
    if (!point)
      throw Error(where(m.piece.panel.declaration, "marks") + " の " + m.name + " は左右を指定してください。");
    return { key, point };
  };
  const pairs = new Map(plan.unfilled.flatMap(pair => pair.parts.map(p => [p, pair] as const)));
  const { tucks, folded, finished } = sewingTucks(plan, panel, path, mark, station, v,
    invalidFolds ? (edge, error) => invalidFolds.set(edge, message(error)) : undefined);
  return { panel, path, mark, pairs, tucks, finished, folded, station };
}

type Measurement = { a: Chain; b: Chain; matchMm: XY[]; intervals: XY[]; ease: string; tolerance: number };

// Export fails on the first error. Inspection may retain lengths on
// invalid rows, but never invent a direction or a missing match.
export function resolveSeamPaths(
  plan: Assembly, geometry: ReturnType<typeof seamGeometry>, legs: Set<Path>, v: Values,
  issues?: Map<Seam, string>
) {
  const { field, choice, where } = v;
  const { panel, path, mark, pairs, finished, folded } = geometry;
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
  const resolved = new Map<Seam, Measurement>();
  const directions = new Map<Piece, number>();
  for (const ch of plan.chambers) directions.set(ch.parts.includes(plan.front) ? plan.front : ch.parts[0], 1);
  // An unpressurized cut has its own orientation. The two sides of a
  // self-seam must traverse its rim oppositely, without seeding a chamber.
  for (const piece of plan.pieces) if (piece.shapedInsert) directions.set(piece, 1);
  for (const { parts } of plan.unfilled) directions.set(parts[0], 1);
  function resolve(s: Seam) {
    const tolerance = field(s.source, "toleranceMm", 0.2);
    const ease = choice(s.source, "ease", ["none", "stretchShorter", "aIntoB", "bIntoA"], "none");
    const left = s.a[0].piece,
      right = s.b[0].piece;
    const l = directions.get(left),
      r = directions.get(right);
    if (!l && !r) return false;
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
        if (!intervals.every(([x, y]) => x > 0 && y > 0)) continue;
        const valid = compatible(intervals, a.length, b.length, ease, tolerance);
        // At a shared endpoint, adjoining sections can belong to the same
        // seam, or meet the same third piece at a three-way junction.
        const linked = [false, true].some((end) => {
          const u = adjacent(a, end),
            w = adjacent(b, end);
          return u && w && u.seam !== s && w.seam !== s && (u.seam === w.seam || (!pair && u.other === w.other));
        });
        candidates.push({ a, b, matchMm, sign, linked, intervals, valid });
      }
    const valid = candidates.filter(c => c.valid);
    if (!valid.length && !issues) throw issue("全長、合印間の長さ、または縫い方向が一致しません。");
    if (!candidates.length) throw issue("合印の順序・位置または縫い方向が一致しません。");
    const pool = valid.length ? valid : candidates;
    const feasible = pool.some(c => c.linked) ? pool.filter(c => c.linked) : pool;
    if (feasible.some(c => c.sign !== feasible[0].sign)) return false;
    const selected = feasible[0];
    resolved.set(s, { ...selected, ease, tolerance });
    if (!valid.length) throw issue("全長または合印間の長さの差が許容差を超えています。");
    const error = easeError(selected.intervals, ease, tolerance);
    if (error) throw Error(where(s.source, "ease") + " 縫い目「" + s.name + "」" + error);
    if (l) directions.set(right, l * selected.sign);
    else directions.set(left, r! * selected.sign);
    return true;
  }
  const remaining = new Set(plan.seams);
  while (remaining.size) {
    const before = remaining.size;
    for (const s of remaining) {
      try {
        if (resolve(s)) remaining.delete(s);
      } catch (error) {
        if (!issues) throw error;
        issues.set(s, message(error));
        remaining.delete(s);
      }
    }
    if (before !== remaining.size) continue;
    for (const s of remaining) {
      const reason = where(s.source, "a") + " の縫い方向が決まりません。接続、合印または reverse を指定してください。";
      if (!issues) throw Error(reason);
      issues.set(s, reason);
    }
    break;
  }
  return { rings, neighbor, options, directions, resolved };
}

const message = (e: unknown) => e instanceof Error ? e.message : String(e);

function compare(a?: number, b?: number) {
  if (a === undefined || b === undefined) return { a, b, difference: undefined, longer: undefined };
  const delta = a - b;
  return { a, b, difference: Math.abs(delta), longer: Math.abs(delta) < 1e-8 ? undefined : delta > 0 ? "a" : "b" };
}

const memberName = (m: Member) => [m.piece.name, m.side, m.name].filter(Boolean).join(".");

/** Nothing here serializes output or falls back to another document revision. */
export function inspectSeamLengths(doc: LastGoodDslDocument, result: EvaluationResult, plan: Assembly) {
  const v = sewingValues(doc, result);
  const pitch = v.field(plan.source, "pitchMm", 4);
  const panels = new Map<Piece, Panel>();
  const missing = new Map<Piece, string>();
  for (const piece of plan.pieces) {
    try {
      panels.set(piece, sewingOutline(piece, v, pitch, "inspection"));
    } catch (error) {
      missing.set(piece, piece.name + " " + message(error));
    }
  }
  const issues = new Map<Seam, string>();
  const usable = {
    ...plan,
    pieces: plan.pieces.filter(p => panels.has(p)),
    darts: plan.darts.filter(d => panels.has(d.left.piece) && panels.has(d.right.piece)),
    tucks: plan.tucks.filter(t => panels.has(t.edge.piece)),
    seams: plan.seams.filter(s => {
      const reason = Object.values(s.bindingErrors ?? {})[0] ??
        [...s.a, ...s.b].map(m => missing.get(m.piece)).find(Boolean);
      if (!reason && s.a.length && s.b.length) return true;
      issues.set(s, reason ?? "縫い合わせる区間を確認してください。");
      return false;
    })
  };
  const invalidFolds = new Map<Path, string>();
  const geometry = seamGeometry(usable, panels, v, invalidFolds);
  // A failed tuck withholds its finished section, not the entire cut.
  const invalidFold = (m: Member) => invalidFolds.get(geometry.path(m));
  if (invalidFolds.size) {
    usable.seams = usable.seams.filter(s => {
      const reason = [...s.a, ...s.b].map(invalidFold).find(Boolean);
      if (reason) issues.set(s, reason);
      return !reason;
    });
  }
  const legs = new Set(usable.darts.flatMap(d => [geometry.path(d.left), geometry.path(d.right)]));
  const paths = resolveSeamPaths(usable, geometry, legs, v, issues);
  const { resolved, options } = paths;
  type Insert = Assembly["inserts"][number];
  const mounts = new Map<Insert, Mount>(), errors = new Map<Insert, string>();
  const bySeam = new Map<Seam, Insert[]>();
  const rootGroup = new Map<Piece, Insert[]>();
  const inserts = plan.inserts.filter(item => {
    const { into, root } = item;
    if (!("a" in into)) return false;
    const siblings = bySeam.get(into) ?? [];
    siblings.push(item);
    bySeam.set(into, siblings);
    const roots = "piece" in root ? [] : "fold" in root ? root.fold : [root];
    const pieces = "piece" in root ? [root.piece] : roots.flatMap(s => [...s.a, ...s.b].map(m => m.piece));
    for (const piece of new Set(pieces)) {
      const group = rootGroup.get(piece) ?? [];
      group.push(item);
      rootGroup.set(piece, group);
    }
    const reason = item.bindingError ?? issues.get(into) ?? roots.map(s => issues.get(s)).find(Boolean)
      ?? pieces.map(p => p.insertError ?? missing.get(p)).find(Boolean);
    if (reason) errors.set(item, reason);
    return !reason;
  });
  resolveInsertions({ ...usable, inserts }, geometry, paths, v, undefined, { mounts, issues: errors, rootGroup });
  function inspectInsert(item: Insert) {
    const mount = mounts.get(item);
    const issue = errors.get(item);
    const span = item.source.namePhysicalSpan?.segments[0] ?? item.source.documentRange;
    const value = mount && !issue ? mount : undefined;
    return {
      name: item.name, span, issue,
      before: value?.rangeMm[0],
      width: value && value.rangeMm[1] - value.rangeMm[0],
      after: value && value.host.length - value.rangeMm[1],
      traces: value && insertTraces(geometry, item, value, resolved)
    };
  }
  const seams = plan.seams.map(s => {
    const measured = resolved.get(s);
    function bank(key: "a" | "b") {
      const members = s[key];
      const known = !s.bindingErrors?.[key] && members.length && members.every(m => panels.has(m.piece) && !invalidFold(m));
      const chain = measured?.[key];
      const label = known ? members.map((m, i) => {
        const reverse = chain ? chain.reverse !== chain.paths[i].reversed : m.reverse;
        return reverse ? "reverse(" + memberName(m) + ")" : memberName(m);
      }).join(", ") : attr(s.source, key);
      return { label, length: chain?.length ?? (known ? options(members)[0]?.length : undefined) };
    }
    const a = bank("a"), b = bank("b");
    const span = s.source.namePhysicalSpan?.segments[0] ?? s.source.documentRange;
    return {
      kind: "seam" as const, name: s.name, side: s.side, span, a: a.label, b: b.label,
      ease: attr(s.source, "ease") ?? "@none",
      tolerance: measured?.tolerance,
      total: compare(a.length, b.length),
      marks: s.matches.map(([u, w]) => memberName(u) + " / " + memberName(w)),
      intervals: measured?.intervals.map(([x, y]) => compare(x, y)),
      issue: issues.get(s),
      traces: measured && !issues.has(s) ? seamTraces(geometry, s, resolved) : undefined,
      inserts: (bySeam.get(s) ?? []).map(inspectInsert)
    };
  });
  // Measure the declared legs before closure, independently of rim traversal and ease.
  const darts = plan.incompleteDarts
    ? [...plan.darts, ...plan.incompleteDarts].sort((a, b) => a.index - b.index)
    : plan.darts;
  const legLength = (leg?: Member) => leg && panels.has(leg.piece) ? geometry.path(leg).section.lengthMm : undefined;
  const dartRows = darts.map(d => {
    const { source, left, right } = d;
    const issue = "bindingError" in d ? d.bindingError : missing.get(d.left.piece) ?? missing.get(d.right.piece);
    return {
      kind: "dart" as const, name: d.name, side: d.side,
      span: source.namePhysicalSpan?.segments[0] ?? source.documentRange,
      a: left ? memberName(left) : attr(source, "left"),
      b: right ? memberName(right) : attr(source, "right"),
      total: compare(legLength(left), legLength(right)), issue,
      marks: [], intervals: undefined, inserts: [], traces: undefined
    };
  });
  return [...seams, ...dartRows];
}

export type SeamLengthRow = ReturnType<typeof inspectSeamLengths>[number];
