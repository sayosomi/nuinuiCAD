import { eps, gap, insidePanel, type Panel, type Path, type XY } from "./sewingOutline";
import { id, type Assembly, type Piece, type Values } from "./sewingSource";
import { contact, edges, containsPoint, turn, type Edges } from "./sewingRingContact";

function opening(paths: Path[], pitch: number, tolerance: number) {
  const corners = paths.map((p) => p.section.start);
  if (!(gap(paths[3].points.at(-1)!, corners[0]) < eps)) throw Error("最初の先端で閉じていません。");
  // Close the last sample exactly as in the receiver before pairing.
  const last = paths[3].points;
  last[last.length - 1] = corners[0];
  const turns = corners.map((p, i) => turn(p, corners[(i + 1) % 4], corners[(i + 2) % 4]));
  const cornerArea = Math.abs(turns[0] + turns[2]) / 2;
  if (!(cornerArea > eps ** 2) || (!turns.every((t) => t > 0) && !turns.every((t) => t < 0)))
    throw Error("異なる4頂点を凸四角形になる順に指定してください。");

  const boundary = edges(paths);
  const twiceArea = boundary.reduce((sum, e) => sum + turn(corners[0], e.a, e.b), 0);
  if (!(Math.abs(twiceArea) > 2 * eps ** 2) || contact(boundary))
    throw Error("面積のある自己交差しない経路を指定してください。");

  // In contrast to outline lengthMm (which can use exact arc lengths),
  // the importer pairs samples by cumulative chord length on each leg.
  const lengths = paths.map(({ points }) => points.slice(1).reduce((sum, p, i) => sum + gap(points[i], p), 0));
  let vertices = 1;
  for (const i of [0, 1]) {
    const a = lengths[i],
      b = lengths[3 - i];
    if (Math.abs(a - b) > tolerance + 1e-8)
      throw Error(`先端${i + 1}の両脚の長さが一致しません（${a} / ${b} mm）。`);
    if (Math.max(a, b) / pitch > 6000) throw Error("辺の分割数が多すぎます。pitchMm を調整してください。");
    const count = (a + b) / (2 * pitch);
    vertices += Math.max(1, count % 2 === 0.5 ? Math.floor(count) : Math.round(count));
  }
  return { paths, boundary, vertices, start: corners[0], segments: paths.map((p) => p.section.segments[0]) };
}

function contains(o: ReturnType<typeof opening>, point: XY) {
  return insidePanel(o, point, true) || containsPoint(o.boundary, point);
}

export function sewingDiamonds(plan: Assembly, panels: Map<Piece, Panel>, v: Values) {
  const byPiece = new Map<Piece, ReturnType<typeof opening>[]>();
  const rims = new Map<Piece, Edges>();
  const excluded = (piece: Piece, point: XY) => byPiece.get(piece)?.some((o) => contains(o, point));
  let vertices = 0;
  const diamonds = Object.fromEntries(
    plan.diamonds.map(({ diamond, source, name }) => {
      const { piece } = diamond;
      const panel = panels.get(piece)!;
      const toleranceMm = v.field(source, "toleranceMm", 0.001);
      const bend = v.field(source, "bend", v.field(piece.fabric.declaration, "bend"));
      try {
        const hole = opening(panel.internal(diamond.name, diamond.side, "diamond"), panel.pitch, toleranceMm);
        vertices += hole.vertices;
        if (vertices > 6000) throw Error("ひし形ダーツの分割後の頂点数が全体で 6000 を超えました。");
        const rim = rims.get(piece) ?? edges(panel.paths);
        rims.set(piece, rim);
        const siblings = byPiece.get(piece) ?? [];
        if (!insidePanel(panel, hole.start) || !containsPoint(rim, hole.start) || contact(hole.boundary, rim))
          throw Error("全ての辺を外周に触れないよう布の内側に置いてください。");
        if (
          siblings.some(
            (o) => contains(o, hole.start) || contains(hole, o.start) || contact(hole.boundary, o.boundary)
          )
        )
          throw Error("他のひし形ダーツに接触または重複しています。");
        siblings.push(hole);
        byPiece.set(piece, siblings);
        const { start, segments } = hole;
        return [id(name), { piece: id(piece.name), diamond: { start, segments }, toleranceMm, bend }] as const;
      } catch (e) {
        throw Error(v.where(source, "diamond") + " のひし形ダーツ " + (e instanceof Error ? e.message : e), {
          cause: e,
        });
      }
    })
  );
  const crosses = (piece: Piece, line: Edges) => byPiece.get(piece)?.some(o => contact(line, o.boundary));
  return { diamonds, excluded, crosses };
}
