import {
  parseDslSourceReference,
  resolveSourceLexicalPath,
  resolveSourceOutputLayerPath
} from "@nuinuicad/nui-language";
import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import type { EvaluationResult } from "../geometry/evaluationTypes";
import { artworkDrawables, type OutputDrawable, type OutputPathSegment } from "./outputCore";
import type { Panel } from "./sewingOutline";
import { attr, id, list, type Assembly } from "./sewingSource";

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

export function sewingTexture(
  doc: LastGoodDslDocument,
  result: EvaluationResult,
  rows: Assembly["textures"],
  { bounds }: Panel,
  render?: RenderPng
) {
  const paths = rows.flatMap(({ source, index, target }) => {
    const ref = parseDslSourceReference(attr(source, "source") ?? "");
    const found =
      ref.kind === "valid" && !ref.reference.property && !ref.reference.postfix?.length && doc.sourceLexicalNamespace
        ? resolveSourceLexicalPath(doc.sourceLexicalNamespace, index, ref.reference.path)
        : undefined;
    if (found?.kind !== "resolved") throw Error("模様の source を解決できません。");
    const selectors = list(source, "layers");
    if (!selectors.length) throw Error("模様のレイヤーを指定してください。");
    const names = new Set<string>(),
      layers = new Set<string>();
    for (const entry of selectors) {
      const all = /^all\s+(.+)$/u.exec(entry);
      if (all) {
        names.add(all[1]);
        continue;
      }
      const name = parseDslSourceReference(entry);
      const layer =
        name.kind === "valid" &&
        !name.reference.property &&
        !name.reference.postfix?.length &&
        doc.sourceLexicalNamespace
          ? resolveSourceOutputLayerPath(doc.sourceLexicalNamespace, doc.statements, index, name.reference.path)
              .lookup
          : undefined;
      if (layer?.kind !== "resolved") throw Error("模様のレイヤー " + entry + " を解決できません。");
      layers.add(layer.declaration.statementId);
    }
    const items = artworkDrawables(
      doc,
      result,
      found.declaration,
      (l) => names.has(l.layerName) || (layers.has(l.layerIdentity) && !l.ownerInstancePath?.length),
      target.side === "R"
    );
    const order = list(source, "order");
    if (order.length) {
      const ranks = new Map(
        order.map((name, i) => {
          const item = parseDslSourceReference(name);
          const decl =
            item.kind === "valid" &&
            !item.reference.postfix?.length &&
            !item.reference.property &&
            doc.sourceLexicalNamespace
              ? resolveSourceLexicalPath(doc.sourceLexicalNamespace, index, item.reference.path)
              : undefined;
          const key =
            decl?.kind === "resolved" &&
            doc.statementMap.elementIdByStatementIndex.get(decl.declaration.statementIndex);
          if (!key || !items.some((x) => x.elementId === key)) throw Error("模様の描画順の対象外です " + name);
          return [key, i];
        })
      );
      if (ranks.size !== order.length) throw Error("模様の描画順が重複しています。");
      items.sort((a, b) => (ranks.get(a.elementId) ?? -1) - (ranks.get(b.elementId) ?? -1));
    }
    const data = items.map(pathSvg).filter(Boolean);
    if (!data.length) throw Error("模様の対象が空です。source と layers を確認してください。");
    return data;
  });
  const { xmin, xmax, ymin, ymax } = bounds;
  const x = xmin - 1,
    y = ymin - 1,
    w = xmax - xmin + 2,
    h = ymax - ymin + 2;
  const density = Math.min(24, 4096 / Math.max(w, h));
  const width = Math.min(4096, Math.ceil(w * density)),
    height = Math.min(4096, Math.ceil(h * density));
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    width +
    '" height="' +
    height +
    '" preserveAspectRatio="none" viewBox="' +
    [x, -(y + h), w, h].join(" ") +
    '"><g transform="scale(1,-1)" ' +
    'stroke-linecap="round" stroke-linejoin="round">' +
    paths.join("") +
    "</g></svg>";
  if (!render) throw Error("模様の PNG 出力には画像処理が必要です。");
  const image = id(rows[0].name);
  const texture: Texture = {
    image,
    side: attr(rows[0].source, "side") === "@inside" ? "inside" : "outside",
    originMm: [x, y],
    uMm: [w, 0],
    vMm: [0, h]
  };
  return { texture, image: { mimeType: "image/png", colorSpace: "sRGB", dataBase64: render(svg) } };
}
