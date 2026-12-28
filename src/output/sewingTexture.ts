import {
  isAuthoredDslName,
  parseDslSourceReference,
  resolveSourceLexicalPath,
  resolveSourceOutputLayerPath
} from "@nuinuicad/nui-language";
import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { authoredDrawingOrderById, compareAuthoredDrawingOrder } from "../geometry/authoredDrawingOrder";
import type { EvaluationResult } from "../geometry/evaluationTypes";
import { artworkDrawables, type OutputDrawable, type OutputPathSegment } from "./outputCore";
import { gap, type Panel } from "./sewingOutline";
import { attr, id, list, type Assembly, type Values } from "./sewingSource";

export type RenderPng = (svg: string) => string;
export type Texture = { image: string; side: string; originMm: number[]; uMm: number[]; vMm: number[] };

// No authored XML, font names, paths or external assets enter the rasterizer.
function pathData(segment: OutputPathSegment, first: boolean) {
  if (segment.kind === "arc") {
    const at = (degrees: number) => {
      const r = (degrees * Math.PI) / 180;
      return (
        segment.center.x + segment.radius * Math.cos(r) + " " + (segment.center.y + segment.radius * Math.sin(r))
      );
    };
    const { radius, startAngleDeg: start, sweepAngleDeg: sweep } = segment;
    const arc = " A " + radius + " " + radius + " 0 0 " + Number(sweep > 0) + " ";
    return (first ? "M " + at(start) : "") + arc + at(start + sweep / 2) + arc + at(start + sweep);
  }
  const pos = (p: { x: number; y: number }) => p.x + " " + p.y;
  return (
    (first ? "M " + pos(segment.start) : "") +
    (segment.kind === "line" ? " L " : " C " + pos(segment.control1) + " " + pos(segment.control2) + " ") +
    pos(segment.end)
  );
}

function pathSvg(d: OutputDrawable) {
  if (d.kind === "text") throw Error("模様は線と塗りで指定してください。文字には対応していません。");
  const parts = "segments" in d ? d.segments : [d];
  const data = parts.map((p, i) => pathData(p, i === 0)).join("");
  const width = d.stroke.widthMm;
  if (!width && !d.fill?.opacity) return "";
  const dash =
    d.stroke.style === "solid" ? "" : ' stroke-dasharray="' + (d.stroke.style === "dashed" ? "4 3" : "1 2") + '"';
  return (
    '<path d="' +
    data +
    '" fill="' +
    (d.fill?.colorHex ?? "none") +
    '" fill-opacity="' +
    (d.fill?.opacity ?? 1) +
    '" stroke="' +
    (width ? d.stroke.colorHex : "none") +
    '" stroke-width="' +
    width +
    '"' +
    dash +
    "/>"
  );
}

// Clip to the finished panel, not just its expanded UV rectangle. Preserve
// analytic arcs and cubics so transparent margins do not count as artwork.
function clipOutline(paths: Panel["paths"]) {
  const data = ["M " + paths[0].section.start.join(" ")];
  for (const { section, ends } of paths) {
    let start = section.start;
    for (const [i, segment] of section.segments.entries()) {
      const end = ends[i];
      if (segment.kind === "arc") {
        const r = gap(start, segment.center);
        data.push(
          ["A", r, r, 0, Number(Math.abs(segment.sweepDeg) > 180), Number(segment.sweepDeg > 0), ...end].join(" ")
        );
      } else if (segment.kind === "cubic") {
        data.push(["C", ...segment.c1, ...segment.c2, ...end].join(" "));
      } else data.push("L " + end.join(" "));
      start = end;
    }
  }
  return data.join(" ") + " Z";
}

export function sewingTexture(
  doc: LastGoodDslDocument,
  result: EvaluationResult,
  rows: Assembly["textures"],
  { bounds, paths: rim }: Panel,
  where: Values["where"],
  render?: RenderPng
) {
  const ranks = new Map<string, number>();
  type Row = Assembly["textures"][number];
  function located<T>(row: Row, run: () => T) {
    try {
      return run();
    } catch (e) {
      throw Error(where(row.source) + " の模様 " + (e instanceof Error ? e.message : e), { cause: e });
    }
  }
  function select(row: Row) {
    const { source, index, target } = row;
    const ref = parseDslSourceReference(attr(source, "source") ?? "");
    const found =
      ref.kind === "valid" &&
      !ref.reference.occurrenceRange &&
      !ref.reference.property &&
      !ref.reference.postfix?.length &&
      doc.sourceLexicalNamespace
        ? resolveSourceLexicalPath(doc.sourceLexicalNamespace, index, ref.reference.path)
        : undefined;
    if (found?.kind !== "resolved") throw Error("模様の source を解決できません。");
    const selectors = list(source, "layers");
    if (!selectors.length) throw Error("模様のレイヤーを指定してください。");
    const names = new Set<string>(),
      layers = new Set<string>();
    for (const entry of selectors) {
      if (/^all\s/u.test(entry)) {
        const name = entry.slice(3).trim();
        if (!isAuthoredDslName(name) || name.includes("."))
          throw Error("all の後には修飾していないレイヤー名を1つ指定してください。");
        if (names.has(name)) throw Error("同じレイヤー指定を複数回選択できません。");
        names.add(name);
        continue;
      }
      const name = parseDslSourceReference(entry);
      const layer =
        name.kind === "valid" &&
        !name.reference.occurrenceRange &&
        !name.reference.property &&
        !name.reference.postfix?.length &&
        doc.sourceLexicalNamespace
          ? resolveSourceOutputLayerPath(doc.sourceLexicalNamespace, doc.statements, index, name.reference.path)
              .lookup
          : undefined;
      if (layer?.kind !== "resolved") throw Error("模様のレイヤー " + entry + " を解決できません。");
      if (layers.has(layer.declaration.statementId)) throw Error("同じレイヤーを複数回選択できません。");
      layers.add(layer.declaration.statementId);
    }
    const selects: Parameters<typeof artworkDrawables>[3] = (l) =>
      names.has(l.layerName) || (layers.has(l.layerIdentity) && !l.ownerInstancePath?.length);
    const items = artworkDrawables(doc, result, found.declaration, selects, target.side === "R");
    const order = list(source, "order");
    if (order.length) {
      for (const name of order) {
        const item = parseDslSourceReference(name);
        const decl =
          item.kind === "valid" &&
          !item.reference.postfix?.length &&
          !item.reference.occurrenceRange &&
          !item.reference.property &&
          doc.sourceLexicalNamespace
            ? resolveSourceLexicalPath(doc.sourceLexicalNamespace, index, item.reference.path)
            : undefined;
        const key =
          decl?.kind === "resolved" &&
          doc.statementMap.elementIdByStatementIndex.get(decl.declaration.statementIndex);
        if (!key || !items.some((x) => x.elementId === key)) throw Error("模様の描画順の対象外です " + name);
        if (ranks.has(key)) throw Error("模様の描画順が重複しています。");
        ranks.set(key, ranks.size);
      }
    }
    if (!items.some(pathSvg)) throw Error("模様の対象が空です。source と layers を確認してください。");
    return { row, owner: found.declaration, selects, items };
  }
  const layersBySource = rows.map((row) => located(row, () => select(row)));
  // A texture declaration filters the source. It does not make the entire
  // layer paint over all earlier declarations. Merge selectors before drawing.
  const owners = new Set(layersBySource.map((l) => l.owner));
  const combined = [...owners].flatMap((owner) => {
    const group = layersBySource.filter((l) => l.owner === owner);
    return group.length === 1
      ? group[0].items
      : artworkDrawables(
          doc,
          result,
          owner,
          (layer) => group.some((l) => l.selects(layer)),
          rows[0].target.side === "R"
        );
  });
  if (owners.size > 1) {
    const order = authoredDrawingOrderById(doc.document.elements, result.forGroupGeneratedRows ?? []);
    combined.sort((a, b) =>
      compareAuthoredDrawingOrder(order.get(a.elementId) ?? [Infinity], order.get(b.elementId) ?? [Infinity])
    );
  }
  if (ranks.size) combined.sort((a, b) => (ranks.get(a.elementId) ?? -1) - (ranks.get(b.elementId) ?? -1));
  const { xmin, xmax, ymin, ymax } = bounds;
  const x = xmin - 1,
    y = ymin - 1,
    w = xmax - xmin + 2,
    h = ymax - ymin + 2;
  const density = Math.min(24, 4096 / Math.max(w, h));
  const width = Math.min(4096, Math.ceil(w * density)),
    height = Math.min(4096, Math.ceil(h * density));
  const svg = (items: OutputDrawable[]) =>
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    width +
    '" height="' +
    height +
    '" preserveAspectRatio="none" viewBox="' +
    [x, -(y + h), w, h].join(" ") +
    '"><defs><clipPath id="panel"><path d="' +
    clipOutline(rim) +
    '"/></clipPath></defs><g transform="scale(1,-1)" clip-path="url(#panel)" ' +
    'stroke-linecap="round" stroke-linejoin="round">' +
    items.map(pathSvg).join("") +
    "</g></svg>";
  if (!render) throw Error(where(rows[0].source) + " の模様の PNG 出力には画像処理が必要です。");
  if (rows.length > 1) for (const { row, items } of layersBySource) located(row, () => render(svg(items)));
  const image = id(rows[0].name);
  const texture: Texture = {
    image,
    side: attr(rows[0].source, "side") === "@inside" ? "inside" : "outside",
    originMm: [x, y],
    uMm: [w, 0],
    vMm: [0, h]
  };
  return {
    texture,
    image: { mimeType: "image/png", colorSpace: "sRGB", dataBase64: located(rows[0], () => render(svg(combined))) }
  };
}
