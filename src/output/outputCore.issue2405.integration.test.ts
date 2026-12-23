import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CanvasOverlay } from "../components/CanvasOverlay";
import { LEGACY_CANVAS_THEME } from "../components/canvasTheme";
import { renderCanvasGeometryFixture as renderCanvasGeometry } from "../../test/canvasRendererFixture";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { expect, inject, it } from "vitest";
import { compileDslDocument, createModuleRuntimeContext } from "@nuinuicad/nui-language";
import { compileCanonicalText, compileFreshCanonicalText, isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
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
import { projectCanvasLayerPresentation, canvasLayerVisibleElementIds } from "../model/canvasLayerPresentation";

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
  "namespace Figure {",
  "  point Origin = coordinate(x: 0, y: 0)",
  `  instance A = ${modulePrefix}Painted(dx: 0, tint: ${override})`,
  `  instance B = ${modulePrefix}Painted(dx: 40, tint: Palette.DMC300)`,
  `  instance C = ${modulePrefix}Painted(dx: 80)`,
  `  instance D = ${modulePrefix}Painted(dx: 120, tint: Palette.DMC300)`,
  "}",
  "group FigurePrint = Figure::*", "layout Page {",
  "  place FigurePrint(origin: Figure::Origin, at: (20, 20))",
  "}",
  "svg FigureSvg(layout: Page, layers: [default], margin: 1)",
  "print FigurePdf(layout: Page, layers: [default], paper: a4, orientation: portrait, overlap: 0)"
];

type RecompileState = {
  root?: ReturnType<typeof compileFreshCanonicalText>;
  library?: ReturnType<typeof compileFreshCanonicalText>;
  rootIds?: ReadonlyMap<number, string>;
  source?: string;
  revision: number;
};
const compile = async (state: RecompileState, saved: boolean, override: string, paletteHex = "#6F2F00") => {
  const text = ["nui 1", ...(saved ? ['import "./a.nui" as use'] : definitions), ...diagram(saved ? "use::" : "", override)].join("\n");
  if (text !== state.source) { state.revision++; state.source = text; }
  if (!saved) {
    state.root = state.root ? compileCanonicalText(state.root, text) : compileFreshCanonicalText(text);
    const doc = state.root.currentCompiled;
    expect(doc.diagnostics).toEqual([]);
    if (!isLastGoodDslDocument(doc)) throw new Error("invalid local document");
    return doc;
  }
  const rootId = documentIdFromHost("file:///paint/root.nui");
  const partId = documentIdFromHost("file:///paint/a.nui");
  const normalizedSource = ["nui 1", ...definitions.map(line => line.startsWith("module ") ? "export " + line : line)]
    .join("\n").replace('const Dark: string = "#6F2F00"', `const Dark: string = "${paletteHex}"`);
  const oldLibraryIds = state.library?.currentCompiled.statementMap?.statementIdByStatementIndex;
  state.library = state.library ? compileCanonicalText(state.library, normalizedSource) : compileFreshCanonicalText(normalizedSource);
  expect(state.library.diagnostics).toEqual([]);
  const savedIds = state.library.currentCompiled.statementMap?.statementIdByStatementIndex;
  expect(savedIds?.size).toBeGreaterThan(0);
  if (oldLibraryIds) expect(savedIds).toEqual(oldLibraryIds);
  const graph = await buildMultiDocumentImportGraph({
    root: { kind: "root-current", documentId: rootId, sourceRevision: state.revision, normalizedSource: text },
    ...(state.rootIds ? {rootStatementIdByStatementIndex: state.rootIds} : {}),
    savedDependencyStatementIdsForDocument: snapshot => {
      expect(snapshot.documentId).toBe(partId);
      expect(snapshot.normalizedSource).toBe(normalizedSource);
      return savedIds;
    },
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
  if (state.rootIds) expect(artifact.statementIdByStatementIndex).toEqual(state.rootIds);
  state.rootIds = artifact.statementIdByStatementIndex;
  const doc = compileDslDocument(text, {sourceRevision: state.revision, preparsed: artifact.parsed,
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
    const state: RecompileState = {revision: 0};
    const render = async (override: string, paletteHex: string, tag: string) => {
      const doc = await compile(state, saved, override, paletteHex);
      const elements = doc.document.elements;
      const options = buildEvaluationOptions({compiledDocument: doc, evaluationLimitIndex: undefined});
      const prepared = prepareRustEvaluation(elements, options);
      expect(prepared.rustEligible).toBe(true);
      const expectedColors = [JSON.parse(override).toLowerCase() as string, paletteHex.toLowerCase(), "#6f2f00", paletteHex.toLowerCase()];
      const ids = new Map(elements.map(element => [element.id, {
        type: element.type, owner: element.parentGroupId ?? null,
        selectors: element.modifierSourceIdentities ?? []
      }]));
      for (const evaluate of [
        (input: Parameters<RustEvaluationProcess["request"]>[0]) => rust.request(input) as Promise<EvaluationPayload>,
        () => Promise.resolve(evaluateElementsReferencePayload(elements, options))
      ]) {
        const result = await evaluatePreparedRust(prepared, evaluate);
        const styles = effectiveDrawingModifierResolutionsFromResult(result);
        const keys = new Set<string>();
        for (const [i, name] of ["A", "B", "C", "D"].entries()) {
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
          expect(result.effectiveDrawingModifierStrokes?.get(edge.id)).toMatchObject({
            widthPx: 2, style: "solid", color: {kind: "fixed", hex: expectedColors[i]}
          });
          expect(result.effectiveDrawingModifierStrokes?.get(patch.id)?.widthPx).toBe(0);
          expect(result.computedGeometry.get(edge.id)).toMatchObject({
            kind: "line", start: {x: i * 40, y: 25}, end: {x: i * 40 + 20, y: 25}
          });
        }
        expect(keys.size).toBe(8);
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
      expect(fills).toHaveLength(4);
      expect(strokes).toHaveLength(4);
      const pt = 72 / 25.4, widthMm = 2 * 25.4 / 96, pad = 1 + widthMm / 2;
      const near = (actual: unknown, expected: number) => expect(Number(actual)).toBeCloseTo(expected, 3);
      const coordinatePairs = (path: Element) =>
        (path.getAttribute("d")?.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
      const compareCoordinates = (actual: readonly unknown[], expected: readonly number[]) => {
        expect(actual).toHaveLength(expected.length);
        actual.forEach((value, index) => near(value, expected[index]!));
      };
      const physicalMm = (attribute: "width" | "height", expected: number) => {
        const authored = svg.documentElement.getAttribute(attribute);
        const match = authored?.match(/^([0-9]+(?:\.[0-9]+)?)mm$/);
        expect(match, `SVG ${attribute} must be a physical length in millimetres: ${authored}`).not.toBeNull();
        expect(match?.[1]).toBeDefined();
        near(match?.[1], expected);
      };
      physicalMm("width", 140 + 2 * pad);
      physicalMm("height", 25 + 1 + pad);
      compareCoordinates(svg.documentElement.getAttribute("viewBox")!.split(" "), [0,0,140 + 2 * pad,25 + 1 + pad]);
      expect(plans[0]?.drawables).toHaveLength(8);
      for (const [i, hex] of expectedColors.entries()) {
        const x = 20 + i * 40;
        const low = {x,y:20}, right = {x:x+20,y:20}, top = {x:x+20,y:40};
        const segment = (start: {x:number;y:number}, end: {x:number;y:number}) => ({kind:"line",start,end});
        expect(plans[0]?.drawables[2 * i]).toMatchObject({
          kind: "polyline", closed: true, segments: [segment(low,right),segment(right,top),segment(top,low)],
          stroke: {widthMm: 0}, fill: {colorHex: hex, opacity: 1}
        });
        expect(plans[0]?.drawables[2 * i + 1]).toMatchObject({
          ...segment({x,y:45},{x:x + 20,y:45}), stroke: {widthMm, colorHex: hex}
        });
        const sx = pad + i * 40;
        compareCoordinates(coordinatePairs(fills[i]!), [sx,25+pad,sx+20,25+pad,sx+20,5+pad,sx,25+pad]);
        expect(fills[i]!.getAttribute("d")).toMatch(/ Z$/);
        compareCoordinates(coordinatePairs(strokes[i]!), [sx,pad,sx+20,pad]);
        near(strokes[i]!.getAttribute("stroke-width"), widthMm);
      }
      const pdf = parsePdf(readFileSync(pdfPath));
      expect(pdf.pages).toHaveLength(1);
      const ops = pdf.pages[0]!.ops;
      const rgb = (key: string) => ops.filter(x => x.op === key).map(x => x.args.map(a => Math.round(Number(a) * 255)));
      compareCoordinates(pdf.pages[0]!.box, [0,0,210*pt,297*pt]);
      compareCoordinates(ops.find(op => op.op === "re")!.args, [0,0,210*pt,297*pt]);
      const geometryOps = ops.filter(x => ["rg","RG","w","m","l","h","f","S"].includes(x.op));
      const operatorOrder = ["rg","m","l","l","l","h","f","RG","w","m","l","S"];
      expect(geometryOps.map(op => op.op)).toEqual(expectedColors.flatMap(() => operatorOrder));
      for (const [i] of expectedColors.entries()) {
        const x = 20 + i * 40;
        const row = geometryOps.slice(i * operatorOrder.length,(i + 1) * operatorOrder.length);
        compareCoordinates([1,2,3,4].flatMap(j => row[j]!.args), [x,20,x+20,20,x+20,40,x,20].map(v => v*pt));
        compareCoordinates([9,10].flatMap(j => row[j]!.args), [x,45,x+20,45].map(v => v*pt));
        near(row[8]!.args[0], widthMm * pt);
      }
      return {fills: fills.map(x => x.getAttribute("fill")), strokes: strokes.map(x => x.getAttribute("stroke")),
        fillRgb: rgb("rg"), strokeRgb: rgb("RG"),
        geometry: [...fills, ...strokes].map(x => x.getAttribute("d")), ids,
        dimensions: [svg.documentElement.getAttribute("width"), svg.documentElement.getAttribute("height"),
          svg.documentElement.getAttribute("viewBox"), pdf.pages[0]!.box],
        root: { source: doc.spans.sourceMap.source, revision: doc.spans.sourceMap.sourceRevision } };
    };
    const original = await render('"#D0FBB2"', "#6F2F00", "original");
    const edited = await render('"#FFC9C9"', "#6F2F00", "edited");
    const expected = (first: string, second = "#6f2f00") => [first, second, "#6f2f00", second];
    expect(original.fills).toEqual(expected("#d0fbb2"));
    expect(original.strokes).toEqual(original.fills);
    expect(original.fillRgb).toEqual([[208,251,178],[111,47,0],[111,47,0],[111,47,0]]);
    expect(original.strokeRgb).toEqual(original.fillRgb);
    expect(edited.fills).toEqual(expected("#ffc9c9"));
    expect(edited.strokes).toEqual(edited.fills);
    expect(edited.fillRgb).toEqual([[255,201,201],[111,47,0],[111,47,0],[111,47,0]]);
    expect(edited.strokeRgb).toEqual(edited.fillRgb);
    expect(edited.geometry).toEqual(original.geometry);
    expect(edited.ids).toEqual(original.ids);
    expect(edited.dimensions).toEqual(original.dimensions);
    expect(new Set(original.geometry).size).toBe(8);
    if (saved) {
      // The immediately preceding root (A = DMC761) is unchanged;
      // only the saved palette backing B and D moves to #AABBCC.
      const updated = await render('"#FFC9C9"', "#AABBCC", "saved-palette-update");
      expect(edited.root.source).not.toBe(original.root.source);
      expect(edited.root.revision).toBeGreaterThan(original.root.revision);
      expect(updated.root).toEqual(edited.root);
      expect(updated.fills).toEqual(expected("#ffc9c9", "#aabbcc"));
      expect(updated.strokes).toEqual(expected("#ffc9c9", "#aabbcc"));
      expect(updated.fillRgb).toEqual([[255,201,201],[170,187,204],[111,47,0],[170,187,204]]);
      expect(updated.strokeRgb).toEqual(updated.fillRgb);
      expect(updated.geometry).toEqual(edited.geometry);
      expect(updated.ids).toEqual(edited.ids);
      expect(updated.dimensions).toEqual(edited.dimensions);
    }
  } finally {
    rust.dispose();
    rmSync(dir, {force: true, recursive: true});
  }
}, 90_000);

it("#2405 keeps caller and callee paint distinct through forwarding, cascade, and transformCopy", async () => {
  const text = [
    "nui 1",
    "style Tint {", "  color: #123456,", "  width: 5px,", "  fill: #ABCDEF,", "}",
    'module Leaf(tone: string, outline: string = "#6F2F00") {',
    "  style Tint {", "    color: outline,", "    width: 2px,", "  }",
    "  style Fill {", "    fill: tone,", "    width: 0px,", "  }",
    "  style Clear {", "    fill: none,", "  }",
    "  line Caller = segment(start: (1,2), end: (11,2))",
    "  line Source[Tint] = segment(start: (0,0), end: (10,0))",
    "  transformCopy Copies[Tint](startPoint: (0,0), endPoint: (30,15), parts: [Part: Source])",
    "  line Filled[Fill] = polyline(points: [(0,0),(5,0),(5,5)], closed: true)",
    "  line Cleared[Fill, Clear] = polyline(points: [(0,10),(5,10),(5,15)], closed: true)",
    "}",
    "module Wrapper(tone: string) {",
    "  style Tint {", "    color: tone,", "    width: 3px,", "  }",
    "  instance Inner[Tint] = Leaf(tone: tone)",
    "}",
    "layer HiddenLayer",
    'instance A[Tint] = Wrapper(tone: "#D0FBB2")',
    'instance B[Tint] = Wrapper(tone: "#FFC9C9")', "group Hidden = [B]", "apply Hidden(layer: HiddenLayer)"
  ].join("\n");
  const compiled = compileFreshCanonicalText(text).currentCompiled;
  expect(compiled.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw new Error("invalid cascade fixture");
  const elements = compiled.document.elements;
  const options = buildEvaluationOptions({compiledDocument: compiled, evaluationLimitIndex: undefined});
  const prepared = prepareRustEvaluation(elements, options);
  expect(prepared.rustEligible).toBe(true);
  const bin = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof bin !== "string" || !isAbsolute(bin)) throw new Error("missing Rust stdio");
  const rust = new RustEvaluationProcess(bin);
  const fixed = (hex: string) => ({kind: "fixed", hex});
  const instancePaint = (owner: string, path: readonly string[]) =>
    "module-style-paint:" + [owner, ...path].map(id => id.length + ":" + id).join("");
  try {
    for (const evaluate of [
      () => Promise.resolve(evaluateElementsReferencePayload(elements, options)),
      (input: Parameters<RustEvaluationProcess["request"]>[0]) => rust.request(input) as Promise<EvaluationPayload>
    ]) {
      const result = await evaluatePreparedRust(prepared, evaluate);
      expect(result.errors).toEqual([]);
      const resolutions = effectiveDrawingModifierResolutionsFromResult(result);
      const graph = compiled.moduleMaterialization!;
      const assigned = projectCanvasLayerPresentation({compiledDocument:compiled,elements,evaluation:result,moduleMaterialization:graph});
      const hidden = assigned.layers.find(row => row.name === "HiddenLayer")!;
      const layerView = {...assigned,hiddenLayerIds:new Set([hidden.id])};
      const visibleIds = canvasLayerVisibleElementIds(result.effectiveVisibleElementIds ?? new Set(),layerView);
      for (const [name, visible, color] of [["A", true, "#d0fbb2"], ["B", false, "#ffc9c9"]] as const) {
        const wrapper = elements.find(el => el.type === "moduleInstance" && el.name === name)!;
        const inner = elements.find(el => el.type === "moduleInstance" && el.parentGroupId === wrapper.id)!;
        const body = (elementName: string) => {
          const el = elements.find(elem => elem.name === elementName && elem.parentGroupId === inner.id);
          if (!el) throw new Error("missing nested body " + elementName);
          return el;
        };
        const caller = body("Caller"), seed = body("Source"), patch = body("Filled"), clear = body("Cleared");
        const copy = elements.find(el => el.name === "Part" &&
          graph.originByRuntimeElementId.get(el.id)?.instancePath[0] === graph.originByRuntimeElementId.get(wrapper.id)?.instancePath[0]);
        expect(copy).toBeDefined();
        const wrapperPath = graph.originByRuntimeElementId.get(wrapper.id)!.instancePath;
        const innerPath = graph.originByRuntimeElementId.get(inner.id)!.instancePath;
        const localStyle = compiled.sourceLexicalNamespace!.styleDeclarations.filter(item => item.name === "Tint");
        expect(localStyle).toHaveLength(3);
        const authored = (i: number) => "source-style:0:" + localStyle[i]!.statementId.length + ":" + localStyle[i]!.statementId;
        const wrapped = instancePaint(authored(2), wrapperPath), leaf = instancePaint(authored(1), innerPath);
        expect(leaf).not.toEqual(wrapped);
        expect(wrapper.modifierSourceIdentities).toEqual([authored(0)]);
        expect(inner.modifierSourceIdentities).toEqual([wrapped]);
        expect(seed.modifierSourceIdentities).toEqual([leaf]);
        expect(resolutions.get(caller.id)).toMatchObject({color: {value: fixed(color), winner: {
          modifierSourceIdentity: wrapped, ownerElementId: inner.id
        }}});
        expect(resolutions.get(seed.id)).toMatchObject({color: {value: fixed("#6f2f00"), winner: {
          modifierSourceIdentity: leaf, ownerElementId: seed.id
        }}});
        expect(result.effectiveDrawingModifierStrokes?.get(caller.id)).toMatchObject({widthPx: 3, color: fixed(color)});
        expect(result.effectiveDrawingModifierStrokes?.get(copy!.id)).toMatchObject({widthPx: 2, color: fixed("#6f2f00")});
        expect(result.computedGeometry.get(copy!.id)).toMatchObject({kind: "offsetLine",start: {x:30,y:15},end:{x:40,y:15}});
        expect(resolutions.get(patch.id)?.fill?.value).toEqual(fixed(color));
        expect(resolutions.get(clear.id)?.fill?.value).toEqual({kind: "none"});
        for (const elem of [caller, seed, copy!, patch, clear]) {
          expect(result.effectiveEnabledElementIds?.has(elem.id)).toBe(true);
          expect(result.effectiveVisibleElementIds?.has(elem.id)).toBe(true);
          expect(visibleIds.has(elem.id)).toBe(visible);
        }
      }
      const strokes: [string, number][] = [];
      const canvas = {
        strokeStyle: "", lineWidth: 0, setLineDash() {}, clearRect() {}, fillRect() {}, beginPath() {},
        moveTo() {}, lineTo() {},
        stroke() { strokes.push([this.strokeStyle, this.lineWidth]); }
      };
      const geometries = [...result.computedGeometry.values()];
      renderCanvasGeometry({
        ctx: canvas as unknown as CanvasRenderingContext2D, size: {width:500,height:300},
        viewport: {panX:0,panY:0,zoom:1}, lines: geometries.filter(el => el.kind === "line"),
        arcs: [], curves: [], offsetLines: geometries.filter(el => el.kind === "offsetLine"),
        polylines: geometries.filter(el => el.kind === "polyline"), points: [],
        visibleElementIds: visibleIds,
        selectedElementId: null, selectedElementIdSet: new Set(),
        effectiveDrawingModifierStrokes: result.effectiveDrawingModifierStrokes,
        canvasGridSettings: {enabled:false,spacingMm:10,majorEvery:5,snapEnabled:false},
        showCanvasPoints: false, isPointPickActive: false,
        isNumericReferencePickActive: false, isLinePickActive: false
      });
      expect(strokes).toEqual([["#d0fbb2",3],["#6f2f00",2],["#6f2f00",2]]);
    }
  } finally { rust.dispose(); }
}, 90_000);

it("#2418 publishes changing supplier text and paint to Canvas, output plans, SVG and PDF", async () => {
  const bin = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof bin !== "string" || !isAbsolute(bin)) throw new Error("Expected immutable Rust stdio binary");
  const rust = new RustEvaluationProcess(bin);
  const dir = mkdtempSync(join(tmpdir(), "style2418-"));
  try {
    let canonical: ReturnType<typeof compileFreshCanonicalText> | undefined;
    for (const [name, hex, rgb] of [
      ["First", "#6f2f00", [111, 47, 0]],
      ["Second", "#d0fbb2", [208, 251, 178]]
    ] as const) {
      const source = [
        "nui 1",
        'const First: string = "#6F2F00"',
        'const Second: string = "#D0FBB2"',
        "namespace Figure {",
        "  point Origin = coordinate(x: 0, y: 0)",
        "  style Hair {", `    fill: ${name},`, "    width: 0px,", "  }",
        "  line Patch[Hair] = polyline(points: [(0, 0), (20, 0), (20, 20)], closed: true)",
        "  style Annotation {", '    color: Patch#style#fill ?? "#000000",', "  }",
        '  text Tag[Annotation] = label(text: sourceName(Patch#style#fill) ?? "", anchor: (0, -5), size: 3)',
        "}",
        "group FigurePrint = Figure::*", "layout Page {", "  place FigurePrint(origin: Figure::Origin, at: (20, 20))", "}",
        "svg FigureSvg(layout: Page, layers: [default], margin: 1)",
        "print FigurePdf(layout: Page, layers: [default], paper: a4, orientation: portrait, overlap: 0)"
      ].join("\n");
      canonical = canonical ? compileCanonicalText(canonical, source) : compileFreshCanonicalText(source);
      const doc = canonical.currentCompiled;
      expect(doc.diagnostics.filter(d => d.severity === "error")).toEqual([]);
      if (!isLastGoodDslDocument(doc)) throw new Error("invalid dependent paint fixture");
      const elements = doc.document.elements;
      const opts = buildEvaluationOptions({compiledDocument: doc, evaluationLimitIndex: undefined});
      const evaluate = (native: boolean, items: typeof elements, options: typeof opts) => {
        const prepared = prepareRustEvaluation(items, options);
        expect(prepared.rustEligible).toBe(true);
        return evaluatePreparedRust(prepared, input => native
          ? rust.request(input) as Promise<EvaluationPayload>
          : Promise.resolve(evaluateElementsReferencePayload(items, options)));
      };
      for (const native of [false, true]) {
        const result = await evaluate(native, elements, opts);
        expect(result.errors).toEqual([]);
        const text = [...result.computedGeometry.values()].find(value => value.kind === "text");
        if (!text) throw new Error("missing computed label");
        const markup = renderToStaticMarkup(createElement(CanvasOverlay, {
          viewportSize: {width: 400, height: 300},
          overlayLines: [], overlayArcs: [], overlayCurves: [], overlayOffsetLines: [], overlayPoints: [],
          overlayTexts: [{text, screen: {x: 20, y: 30}, fontSizePx: 12}],
          selectedBezierEditingHelper: null, selectedBezierHandles: [], overlayPointPickCandidates: [],
          selectedElementIdSet: new Set<string>(), draftLinePickElementIds: new Set<string>(), pickCandidateLineIds: new Set<string>(),
          selectedElementId: null, canvasTheme: LEGACY_CANVAS_THEME,
          effectiveDrawingModifierStrokes: result.effectiveDrawingModifierStrokes,
          showCanvasPointNames: false, showCanvasGeometryNames: false, showCanvasPoints: false,
          isPointPickActive: false, isNumericReferencePickActive: false, isLinePickActive: false,
          hoveredElementIds: new Set<string>(), hoverRepresentativeElementId: null
        }));
        const canvasText = new DOMParser().parseFromString(markup, "text/html").querySelector("text.overlay-text");
        expect(canvasText?.textContent).toBe(name);
        expect(canvasText?.getAttribute("fill")).toBe(hex);
      }
      const plans = await Promise.all([doc.document.svgOutputs[0]!, doc.document.printOutputs[0]!].map(async output => {
        const plan = (native: boolean) => evaluateOutputPlan({
          compiledDocument: doc, output,
          evaluate: (items, options) => evaluate(native, items, options)
        });
        const ts = await plan(false), native = await plan(true);
        expect(native.rustPayload).toEqual(ts.rustPayload);
        expect(native.drawables.find(drawable => drawable.kind === "text")).toMatchObject({
          text: name, colorHex: hex
        });
        expect(native.drawables.find(drawable => drawable.kind === "polyline")).toMatchObject({
          fill: {colorHex: hex}
        });
        return native;
      }));
      const svgPath = join(dir, name + ".svg"), pdfPath = join(dir, name + ".pdf");
      expect(await rust.exportOutput({path: svgPath, payload: plans[0]!.rustPayload})).toEqual({exported: true});
      expect(await rust.exportOutput({path: pdfPath, payload: plans[1]!.rustPayload})).toEqual({exported: true});
      const svg = new DOMParser().parseFromString(readFileSync(svgPath, "utf8"), "image/svg+xml");
      expect(svg.querySelector("parsererror")).toBeNull();
      expect(svg.querySelector('path[stroke="none"]')?.getAttribute("fill")).toBe(hex);
      expect(svg.querySelector("text")?.getAttribute("fill")).toBe(hex);
      expect(svg.querySelector("text")?.textContent).toBe(name);
      const pdf = parsePdf(readFileSync(pdfPath));
      expect(pdf.pages).toHaveLength(1);
      const ops = pdf.pages[0]!.ops;
      const begin = ops.findIndex(op => op.op === "BT");
      const end = ops.findIndex(op => op.op === "ET");
      const color = (row: typeof ops) => row.find(op => op.op === "rg")?.args.map(x => Math.round(Number(x) * 255));
      expect(begin).toBeGreaterThan(0);
      expect(end).toBeGreaterThan(begin);
      expect(color(ops.slice(0, begin))).toEqual(rgb);
      expect(color(ops.slice(begin, end))).toEqual(rgb);
      const glyphs = ops.slice(begin, end).find(op => op.op === "TJ")?.args[0];
      expect(Array.isArray(glyphs) ? glyphs.filter(x => typeof x === "string").join("") : glyphs)
        .toBe([...name].map(x => "<" + x.charCodeAt(0).toString(16).padStart(4, "0").toUpperCase() + ">").join(""));
    }
  } finally {
    await rust.dispose();
    rmSync(dir, {recursive: true, force: true});
  }
}, 60_000);

it.each([
  ["Edge#style#width", 2],
  ["Edge#style#fillOpacity", 0.25],
  ["Edge[1]#style#width", 2],
  ["IndirectWidth", 2],
  ["Edge#length", 20]
] as const)("#2418 resolves %s as an ordinary numeric SVG margin", async (margin, expected) => {
  const generated = margin.includes("[1]");
  const source = [
    "nui 1",
    "style Ink {", "  width: 2px,", "  fillOpacity: 0.25,", "}",
    ...(generated ? [
      "for i in range(min: 0, max: 1, step: 1) {",
      "  line Edge[Ink] = segment(start: (0, i), end: (20, i))",
      "}"
    ] : ["line Edge[Ink] = segment(start: (0, 0), end: (20, 0))"]),
    "namespace Figure {", "  point Origin = coordinate(x: 0, y: 0)",
    "  line LayoutEdge = segment(start: (0, 0), end: (20, 0))", "}",
    ...(margin === "IndirectWidth" ? ["const IndirectWidth: number = Edge#style#width"] : []),
    "group FigurePrint = Figure::*", "layout Page {", "  place FigurePrint(origin: Figure::Origin, at: (20, 20))", "}",
    `svg FigureSvg(layout: Page, layers: [default], margin: ${margin})`
  ].join("\n");
  const doc = compileFreshCanonicalText(source).currentCompiled;
  expect(doc.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  if (!isLastGoodDslDocument(doc)) throw new Error("invalid Style margin fixture");
  const bin = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof bin !== "string" || !isAbsolute(bin)) throw new Error("Expected immutable Rust stdio binary");
  const rust = new RustEvaluationProcess(bin);
  try {
    for (const native of [false, true]) {
      const plan = await evaluateOutputPlan({
        compiledDocument: doc,
        output: doc.document.svgOutputs[0]!,
        evaluate: async (elements, options) => {
          const prepared = prepareRustEvaluation(elements, options);
          expect(prepared.rustEligible).toBe(true);
          return evaluatePreparedRust(prepared, input => native
            ? rust.request(input) as Promise<EvaluationPayload>
            : Promise.resolve(evaluateElementsReferencePayload(elements, options)));
        }
      });
      expect(plan.marginMm, native ? "Rust" : "TypeScript").toBe(expected);
    }
  } finally {
    await rust.dispose();
  }
}, 60_000);
