import { bindingIdForStableStatementId } from "@nuinuicad/nui-language";
import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import type { EvaluationResult } from "../geometry/evaluationTypes";
import { runtimeIssueMessage } from "../scalars/runtimeIssueMessages";
import { sewingOutline, type Panel } from "./sewingOutline";
import { sewingSeams } from "./sewingSeams";
import { sewingValues, id, attr, type Piece } from "./sewingSource";
import { sewingTexture, type RenderPng, type Texture } from "./sewingTexture";

export function planSewingJson(
  doc: LastGoodDslDocument,
  result: EvaluationResult,
  assembly?: string,
  render?: RenderPng
) {
  const error = [...doc.diagnostics, ...(doc.bindingIssueDiagnostics ?? [])].find((d) => d.severity === "error");
  if (error) throw new Error(error.line + ": " + error.message);
  const drawing = result.errors[0];
  const immutable = result.geometryValueErrors?.[0];
  if (drawing || immutable) {
    const info = drawing
      ? doc.statementMap.byElementId.get(drawing.elementId)
      : doc.statementMap.statementRangeById.get(immutable!.occurrence.sourceStatementId);
    const location = info ? info.line + " 行目 " : "";
    throw new Error(location + (drawing?.message ?? immutable!.message));
  }
  for (const [id, scalar] of result.computedScalarBindings ?? []) {
    if (scalar.status !== "error") continue;
    const decl = doc.sourceLexicalNamespace?.allDeclarations.find(
      (d) => bindingIdForStableStatementId(d.statementId) === id
    );
    const location = decl ? decl.statement.line + " 行目 " + decl.name + " " : "";
    throw new Error(location + runtimeIssueMessage(scalar.issueCode));
  }
  const plans = (doc.sewingAssemblies ?? []).filter((p) => assembly === undefined || p.source.name === assembly);
  if (plans.length !== 1) throw Error("出力する assembly を 1 件指定してください。");
  const plan = plans[0];
  const v = sewingValues(doc, result);
  const { field, where } = v;
  const pitchMm = field(plan.source, "pitchMm", 4);
  const panels = new Map<Piece, Panel>();
  const images: Record<string, ReturnType<typeof sewingTexture>["image"]> = Object.create(null);
  const materials = new Map<string, Piece["fabric"]>();
  // Use resolved identity to unify re-exports. Never put document paths
  // or host-generated statement IDs in the file. Sort aliases so changing
  // piece order cannot rename a shared material.
  const identity = (p: Piece) => JSON.stringify([p.fabric.documentId, p.fabric.statementId]);
  const ids = new Map<string, string>();
  for (const p of plan.pieces) {
    const key = identity(p);
    const ref = attr(p.source, "fabric") ?? attr(plan.source, "fabric")!;
    const name = ref
      .split("::")
      .filter(Boolean)
      .map((part) => id(part.trim()))
      .join(".");
    if (!ids.has(key) || name < ids.get(key)!) ids.set(key, name);
  }
  const clothId = (p: Piece) => ids.get(identity(p))!;
  let segments = 4 * plan.diamonds.length;
  const pieces = Object.fromEntries(
    plan.pieces.map((p) => {
      const panel = p.panel.declaration;
      let shape;
      try {
        shape = sewingOutline(p, v, pitchMm);
      } catch (e) {
        throw Error(where(panel, "outline") + " の輪郭 " + (e instanceof Error ? e.message : e), { cause: e });
      }
      panels.set(p, shape);
      const outline = shape.paths.map((path) => path.section);
      segments += outline.reduce((n, s) => n + s.segments.length, 0);
      if (segments > 4096) throw Error(where(panel) + " で全体の区間数が 4096 を超えました。");
      const colors = plan.colors.filter((c) => c.targets.includes(p));
      if (colors.length > 1) throw Error(where(p.source) + " の color が重複しています。");
      const linearRGB = colors.length ? v.rgb(colors[0].source) : [1, 1, 1];
      const paint = plan.textures.filter((t) => t.target === p);
      let texture: Texture | undefined;
      if (paint.length) {
        const layer = sewingTexture(doc, result, paint, shape, where, render);
        texture = layer.texture;
        images[texture.image] = layer.image;
      }
      const fabric = clothId(p);
      const existing = materials.get(fabric);
      if (existing && existing.declaration !== p.fabric.declaration)
        throw Error(where(p.source) + " の生地名が重複しています。");
      materials.set(fabric, p.fabric);
      const angle = field(p.fabric.declaration, "weftDeg");
      const facing = attr(p.source, "facing") && v.choice(p.source, "facing", ["front", "back"]);
      return [
        id(p.name),
        {
          fabric,
          weftDeg: p.side === "R" && angle ? -angle : angle,
          linearRGB,
          outline,
          ...(shape.marks.size ? { marks: Object.fromEntries(shape.marks) } : {}),
          ...(texture ? { texture } : {}),
          ...(facing ? { facing } : {})
        }
      ] as const;
    })
  );
  const fabrics = Object.fromEntries(
    [...materials].map(
      ([name, { declaration: f }]) =>
        [
          name,
          {
            weftStiffness: field(f, "weftStiffness"),
            warpStiffness: field(f, "warpStiffness"),
            shearStiffness: field(f, "shearStiffness"),
            bend: field(f, "bend"),
            densityKgM2: field(f, "densityKgM2"),
            roughness: field(f, "roughness")
          }
        ] as const
    )
  );
  for (const { parts: [front, back], source } of plan.unfilled) {
    if (fabrics[clothId(front)].densityKgM2 !== fabrics[clothId(back)].densityKgM2)
      throw Error(where(source, "parts") + " では同じ面密度の生地を指定してください。");
  }
  const chambers = Object.fromEntries(
    plan.chambers.map(({ name, source, parts, fill, foldedRoot }) => {
      const [a, b] = parts.map((p) => pieces[id(p.name)]);
      if (parts.some((p) => fabrics[clothId(p)].densityKgM2 !== fabrics[a.fabric].densityKgM2))
        throw Error(where(source) + " では同じ面密度の生地を指定してください。");
      if (
        fill !== "afterSewing" && !foldedRoot &&
        (parts.length !== 2 || a.weftDeg !== b.weftDeg || JSON.stringify(a.outline) !== JSON.stringify(b.outline))
      )
        throw Error(where(source) + " の先詰めには輪郭と布目が同じ2枚を指定してください。");
      return [
        id(name),
        { pieces: parts.map((p) => id(p.name)), pressurePa: field(source, "pressurePa"), fill }
      ] as const;
    })
  );
  return {
    format: "nuinuiCAD.sewing",
    version: "0.3",
    name: plan.source.name,
    units: { length: "mm", angle: "deg", pressure: "Pa", yAxis: "up" },
    front: id(plan.front.name),
    fabrics,
    pieces,
    ...sewingSeams(plan, panels, v),
    chambers,
    unfilled: Object.fromEntries(
      plan.unfilled.map(({ name, parts }) => [id(name), { pieces: parts.map(p => id(p.name)) }])
    ),
    simulation: { profile: "newton-style3d-2", pitchMm },
    images
  };
}
