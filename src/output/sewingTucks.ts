import { eps, gap, insidePanel, type Panel, type Path, type XY } from "./sewingOutline";
import { turn } from "./sewingRingContact";
import { id, type Assembly, type Member, type Piece, type Values } from "./sewingSource";

type Bank = { paths: Path[]; reverse: boolean; piece: Piece; length: number };

// Keep the cut metric intact. Only the seam correspondence travels back
// from the first crease to the return and forward to the last crease.
export function sewingTucks(
  plan: Assembly,
  panel: (piece: Piece) => Panel,
  path: (member: Member) => Path,
  mark: (member: Member) => { key: string; point: XY },
  station: (chain: Bank, point: XY, mode: "tuck") => number,
  { where, field }: Values,
  onInvalid?: (edge: Path, error: unknown) => void
) {
  const turns = new Map<Path, { start: number; middle: number; end: number; direction: number }>();
  function measure({ name, source, edge, stack, tip, layTo }: Assembly["tucks"][number]) {
    const { piece } = edge;
    const shape = panel(piece);
    const p = path(edge);
    const length = p.section.lengthMm;
    const points = stack.map(mark);
    const end = mark(layTo), apex = mark(tip);
    const onEdge = (point: XY, key: string) => {
      try {
        return station({ paths: [p], piece, length, reverse: false }, point, "tuck");
      } catch (cause) {
        throw Error(where(source, key) + " の " + key + " は edge 上に置いてください。", { cause });
      }
    };
    const [a, m, b] = points.map(({ point }) => onEdge(point, "stack"));
    const width = m - a;
    if (!(a > eps && width > eps && b < length - eps && Math.abs(b - m - width) < eps))
      throw Error(where(source, "stack") + " の stack には区間の内側に順に並ぶ等間隔の3点が必要です。");
    const side = onEdge(end.point, "layTo");
    const direction = side < eps ? -1 : 1;
    if (Math.min(side, length - side) >= eps || (direction < 0 ? a : length - b) <= width + eps)
      throw Error(where(source, "layTo") + " の layTo は折り返しが収まる側の端点にしてください。");
    const stayMm = field(source, "stayMm");
    const depth = gap(points[1].point, apex.point);
    if (stayMm >= depth - eps)
      throw Error(where(source, "stayMm") + " の stayMm は折り先までの距離未満にしてください。");
    const roots = new Set(plan.inserts.flatMap(({ root }) => "a" in root
      ? [...root.a, ...root.b].filter(m => m.piece === piece).map(path) : []));
    // The open rim starts after the roots, regardless of the first authored edge.
    const first = shape.paths.findIndex((p, i, ring) =>
      !roots.has(p) && roots.has(ring[(i + ring.length - 1) % ring.length]));
    const rim = [...shape.paths.slice(first), ...shape.paths.slice(0, first)].filter(p => !roots.has(p));
    const rimLength = rim.reduce((sum, p) => sum + p.section.lengthMm, 0);
    try {
      const pos = station({ paths: rim, piece, length: rimLength, reverse: false }, apex.point, "tuck");
      const fraction = pos / rimLength;
      if (!(fraction > eps && fraction < 1 - eps)) throw Error("根元の端点です。");
    } catch (cause) {
      throw Error(where(source, "tip") + " の tip は根元以外の外周に置いてください。", { cause });
    }
    for (const { point: [x, y] } of points) {
      const [u, v] = apex.point;
      const crosses = shape.paths.some(({ points }) => points.slice(1).some((b, i) => {
        const a = points[i];
        const f = turn(a, b, [x, y]), g = turn(a, b, [u, v]);
        return f * g < 0 && Math.abs(f) > eps && Math.abs(g) > eps &&
          turn([x, y], [u, v], a) * turn([x, y], [u, v], b) <= 0;
      }));
      if (crosses || !insidePanel(shape, [(x + u) / 2, (y + v) / 2]))
        throw Error(where(source, "tip") + " の tip への折り線が布の内側にありません。");
    }
    turns.set(p, { start: a, middle: m, end: b, direction });
    return [id(name), {
      piece: id(piece.name), section: p.section.id, stack: points.map(m => m.key),
      tip: apex.key, layTo: end.key, stayMm, intakeMm: b - a, finishedMm: length - (b - a)
    }] as const;
  }
  const tucks = Object.fromEntries(plan.tucks.flatMap(tuck => {
    try {
      return [measure(tuck)];
    } catch (error) {
      if (!onInvalid) throw error;
      onInvalid(path(tuck.edge), error);
      return [];
    }
  }));
  function finished(p: Path) {
    const fold = turns.get(p);
    return p.section.lengthMm - (fold ? fold.end - fold.start : 0);
  }
  function folded(paths: Path[], reverse: boolean, distance: number) {
    let base = 0;
    for (const p of paths) {
      const l = p.section.lengthMm;
      if (distance > l) {
        base += finished(p);
        distance -= l;
        continue;
      }
      const turn = turns.get(p);
      if (!turn) return base + distance;
      const { start, middle, end, direction } = turn;
      const d = reverse ? l - distance : distance;
      const value = d <= start ? d : d >= end ? d - (end - start)
        : start + direction * (d <= middle ? d - start : (end - d) * (middle - start) / (end - middle));
      return base + (reverse ? finished(p) - value : value);
    }
    return base;
  }
  return { tucks, folded, finished };
}
