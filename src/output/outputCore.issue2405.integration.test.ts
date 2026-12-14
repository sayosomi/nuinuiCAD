import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { expect, inject, it } from "vitest";
import { compileDslDocument, createModuleRuntimeContext } from "@nuinuicad/nui-language";
import { compileFreshCanonicalText, isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost,
  moduleDeclarationContributor, savedSourceFingerprintFromHost } from "@nuinuicad/nui-language/workspace";
import { evaluateElementsReferencePayload } from "../geometry/evaluationEngine";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { effectiveDrawingModifierResolutionsFromResult } from "../model/drawingModifierInspection";
import type { EvaluationPayload } from "../geometry/evaluationPayload";
import { evaluatePreparedRust, prepareRustEvaluation } from "../geometry/rustEvaluationRunner";
import { RustEvaluationProcess } from "../node/rustEvaluationProcess";
import { parsePdf } from "../../test/pdfArtifactInspector";
import { evaluateOutputPlan } from "./outputCore";

const definitions = [
  'module Painted(dx: number, tint: string = "#6F2F00") {',
  "  style Body {", "    fill: tint,", "    width: 0px,", "  }",
  "  style Border {", "    color: tint,", "    width: 2px,", "  }",
  "  line Patch[Body] = polyline(points: [(dx,0),(dx + 20,0),(dx + 20,20)], closed: true)",
  "  line Edge[Border] = segment(start: (dx,25), end: (dx + 20,25))",
  "}",
  "module ThreadPalette() {",
  '  const Dark: string = "#6F2F00"',
  "  export { DMC300: Dark }",
  "}"
];

const diagram = (modulePrefix: string, override: string) => [
  `instance Palette = ${modulePrefix}ThreadPalette()`,
  "group Figure {",
  "  point Origin = coordinate(x: 0, y: 0)",
  `  instance A = ${modulePrefix}Painted(dx: 0, tint: ${override})`,
  `  instance B = ${modulePrefix}Painted(dx: 40, tint: Palette.DMC300)`,
  `  instance C = ${modulePrefix}Painted(dx: 80)`,
  "}",
  "layout Page {",
  "  place Figure(origin: Figure::Origin, at: (20, 20))",
  "}",
  "svg FigureSvg(layout: Page, layers: [default], margin: 1)",
  "print FigurePdf(layout: Page, layers: [default], paper: a4, orientation: portrait, overlap: 0)"
];

const compile = async (saved: boolean, override: string, paletteHex = "#6F2F00") => {
  const text = ["nui 1", ...(saved ? ['import "./a.nui" as use'] : definitions), ...diagram(saved ? "use::" : "", override)].join("\n");
  if (!saved) {
    const doc = compileFreshCanonicalText(text).currentCompiled;
    expect(doc.diagnostics).toEqual([]);
    if (!isLastGoodDslDocument(doc)) throw new Error("invalid local document");
    return doc;
  }
  const rootId = documentIdFromHost("file:///paint/root.nui");
  const partId = documentIdFromHost("file:///paint/a.nui");
  const normalizedSource = ["nui 1", ...definitions.map(line => line.startsWith("module ") ? "export " + line : line)]
    .join("\n").replace('const Dark: string = "#6F2F00"', `const Dark: string = "${paletteHex}"`);
  const graph = await buildMultiDocumentImportGraph({
    root: { kind: "root-current", documentId: rootId, sourceRevision: 1, normalizedSource: text },
    stagedAuthoredEndpoint: true,
    declarationContributors: [moduleDeclarationContributor],
    loader: { loadSavedDependency: async (importer, path) =>
      importer === rootId && path === "./a.nui" ? { status: "loaded", snapshot: {
        kind: "dependency-saved", documentId: partId, normalizedSource,
        savedSourceFingerprint: savedSourceFingerprintFromHost("palette:" + paletteHex)
      } } : { status: "failed", reason: "missing" } }
  });
  const artifact = graph.nodes.get(rootId)!.artifact;
  const ctx = createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph, {stagedRootScalarReferenceRoles: true}));
  const doc = compileDslDocument(text, {sourceRevision: 1, preparsed: artifact.parsed,
    assignedStatementIds: artifact.statementIdByStatementIndex, moduleRuntimeContext: ctx, stagedRootScalarReferenceRoles: true});
  expect(doc.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(doc)) throw new Error("invalid saved graph");
  return doc;
};

it.each([false, true])("#2405 native SVG/PDF paint and geometry, saved=%s", async saved => {
  const bin = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof bin !== "string" || !isAbsolute(bin)) throw new Error("Expected immutable Rust stdio binary");
  const rust = new RustEvaluationProcess(bin);
  const dir = mkdtempSync(join(tmpdir(), "paint2405-"));
  try {
    const render = async (override: string, paletteHex: string, tag: string) => {
      const doc = await compile(saved, override, paletteHex);
      const elements = doc.document.elements;
      const options = buildEvaluationOptions({compiledDocument: doc, evaluationLimitIndex: undefined});
      const prepared = prepareRustEvaluation(elements, options);
      expect(prepared.rustEligible).toBe(true);
      const expectedColors = [JSON.parse(override).toLowerCase() as string, paletteHex.toLowerCase(), "#6f2f00"];
      for (const evaluate of [
        (input: Parameters<RustEvaluationProcess["request"]>[0]) => rust.request(input) as Promise<EvaluationPayload>,
        () => Promise.resolve(evaluateElementsReferencePayload(elements, options))
      ]) {
        const result = await evaluatePreparedRust(prepared, evaluate);
        const styles = effectiveDrawingModifierResolutionsFromResult(result);
        const keys = new Set<string>();
        for (const [i, name] of ["A", "B", "C"].entries()) {
          const instance = elements.find(element => element.type === "moduleInstance" && element.name === name)!;
          const patch = elements.find(element => element.name === "Patch" && element.parentGroupId === instance.id)!;
          const edge = elements.find(element => element.name === "Edge" && element.parentGroupId === instance.id)!;
          const fillId = patch.modifierSourceIdentities?.[0], strokeId = edge.modifierSourceIdentities?.[0];
          expect(fillId).toMatch(/^module-style-paint:/);
          expect(strokeId).toMatch(/^module-style-paint:/);
          keys.add(fillId!); keys.add(strokeId!);
          expect(styles.get(patch.id)).toMatchObject({
            widthPx: {value: 0},
            fill: { value: {kind: "fixed", hex: expectedColors[i]}, winner: {
              ownerElementId: patch.id, modifierSourceIdentity: fillId
            }}
          });
          expect(styles.get(edge.id)).toMatchObject({
            widthPx: {value: 2},
            color: { value: {kind: "fixed", hex: expectedColors[i]}, winner: {
              ownerElementId: edge.id, modifierSourceIdentity: strokeId
            }}
          });
          expect(result.computedGeometry.get(edge.id)).toMatchObject({
            kind: "line", start: {x: i * 40, y: 25}, end: {x: i * 40 + 20, y: 25}
          });
        }
        expect(keys.size).toBe(6);
      }
      const plans = await Promise.all([doc.document.svgOutputs[0]!, doc.document.printOutputs[0]!].map(async output => {
        const plan = (native: boolean) => evaluateOutputPlan({
          compiledDocument: doc, output, evaluate: async (elements, options) => {
            const prepared = prepareRustEvaluation(elements, options);
            expect(prepared.rustEligible).toBe(true);
            const result = await evaluatePreparedRust(prepared, input => native
              ? rust.request(input) as Promise<EvaluationPayload>
              : Promise.resolve(evaluateElementsReferencePayload(elements, options)));
            expect(result.errors).toEqual([]);
            return result;
          }
        });
        const ts = await plan(false), actual = await plan(true);
        expect(actual.rustPayload).toEqual(ts.rustPayload);
        return actual;
      }));
      const svgPath = join(dir, tag + ".svg"), pdfPath = join(dir, tag + ".pdf");
      expect(await rust.exportOutput({path: svgPath, payload: plans[0]!.rustPayload})).toEqual({exported: true});
      expect(await rust.exportOutput({path: pdfPath, payload: plans[1]!.rustPayload})).toEqual({exported: true});
      const svg = new DOMParser().parseFromString(readFileSync(svgPath, "utf8"), "image/svg+xml");
      expect(svg.querySelector("parsererror")).toBeNull();
      const fills = [...svg.querySelectorAll('path[stroke="none"]')];
      const strokes = [...svg.querySelectorAll('path[fill="none"][stroke]')];
      expect(fills).toHaveLength(3);
      expect(strokes).toHaveLength(3);
      const pdf = parsePdf(readFileSync(pdfPath));
      expect(pdf.pages).toHaveLength(1);
      const ops = pdf.pages[0]!.ops;
      const rgb = (key: string) => ops.filter(x => x.op === key).map(x => x.args.map(a => Math.round(Number(a) * 255)));
      expect(ops.filter(x => x.op === "f")).toHaveLength(3);
      expect(ops.filter(x => x.op === "S")).toHaveLength(3);
      return {fills: fills.map(x => x.getAttribute("fill")), strokes: strokes.map(x => x.getAttribute("stroke")),
        fillRgb: rgb("rg"), strokeRgb: rgb("RG"),
        geometry: [...fills, ...strokes].map(x => x.getAttribute("d"))};
    };
    const original = await render('"#D0FBB2"', "#6F2F00", "original");
    const edited = await render('"#FFC9C9"', "#6F2F00", "edited");
    const expected = (first: string, second = "#6f2f00") => [first, second, "#6f2f00"];
    expect(original.fills).toEqual(expected("#d0fbb2"));
    expect(original.strokes).toEqual(original.fills);
    expect(original.fillRgb).toEqual([[208,251,178],[111,47,0],[111,47,0]]);
    expect(original.strokeRgb).toEqual(original.fillRgb);
    expect(edited.fills).toEqual(expected("#ffc9c9"));
    expect(edited.strokes).toEqual(edited.fills);
    expect(edited.fillRgb).toEqual([[255,201,201],[111,47,0],[111,47,0]]);
    expect(edited.strokeRgb).toEqual(edited.fillRgb);
    expect(edited.geometry).toEqual(original.geometry);
    expect(new Set(original.geometry).size).toBe(6);
    if (saved) {
      const updated = await render('"#D0FBB2"', "#FFC9C9", "saved-palette-update");
      expect(updated.fills).toEqual(expected("#d0fbb2", "#ffc9c9"));
      expect(updated.fillRgb).toEqual([[208,251,178],[255,201,201],[111,47,0]]);
      expect(updated.strokeRgb).toEqual(updated.fillRgb);
      expect(updated.geometry).toEqual(original.geometry);
    }
  } finally {
    rust.dispose();
    rmSync(dir, {force: true, recursive: true});
  }
}, 90_000);
