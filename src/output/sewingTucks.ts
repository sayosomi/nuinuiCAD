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
  station: (chain: Bank, point: XY) => number,
  { where, field }: Values
) {
  const turns = new Map<Path, { start: number; width: number; direction: number }>();
  const tucks = Object.fromEntries(plan.tucks.map(({ name, source, edge, stack, tip, layTo }) => {
    const { piece } = edge;
    const shape = panel(piece);
    const p = path(edge);
    const length = p.section.lengthMm;
    const points = stack.map(mark);
    const end = mark(layTo), apex = mark(tip);
    const onEdge = (point: XY, key: string) => {
      try {
        return station({ paths: [p], piece, length, reverse: false }, point);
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
    const rim = shape.paths.filter(candidate => !roots.has(candidate));
    try {
      station({ paths: rim, piece, length, reverse: false }, apex.point);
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
    turns.set(p, { start: a, width, direction });
    return [id(name), {
      piece: id(piece.name), section: p.section.id, stack: points.map(m => m.key),
      tip: apex.key, layTo: end.key, stayMm, intakeMm: b - a, finishedMm: length - (b - a)
    }] as const;
  }));
  const finished = (p: Path) => p.section.lengthMm - 2 * (turns.get(p)?.width ?? 0);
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
      const { start, width, direction } = turn;
      const d = reverse ? l - distance : distance;
      const t = d - start;
      const value = t <= 0 ? d : t >= 2 * width ? d - 2 * width
        : start + direction * Math.min(t, 2 * width - t);
      return base + (reverse ? finished(p) - value : value);
    }
    return base;
  }
  return { tucks, folded, finished };
}
