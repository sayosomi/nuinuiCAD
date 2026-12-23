import { spawn } from "node:child_process";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { accessSync, constants, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import {
  applyLineSplices, buildModuleModelPatch, compileFormalOutputFor, compileFreshCanonicalText, isLastGoodDslDocument
} from "@nuinuicad/nui-language/document";
import { projectCanvasFills, paintCanvasFill } from "../components/canvasFillPresentation";
import type { CanvasTheme } from "../components/canvasTheme";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { evaluateElementsReference } from "../geometry/evaluationEngine";
import { evaluationPayloadToResult, type EvaluationPayload } from "../geometry/evaluationPayload";
import { prepareRustEvaluation } from "../geometry/rustEvaluationRunner";
import { RustEvaluationProcess } from "../node/rustEvaluationProcess";
import type { EvaluationResult } from "../types/geometry";
import { PX_TO_MM, buildOutputPlan, evaluateOutputPlan, type OutputPlan } from "./outputCore";
import { projectOutputPlaces } from "./outputPlaceProjection";
import { beginOutputPreviewPlaceDrag, outputPreviewPlacePreviewSourceFor } from "../vscode/outputPreviewPlaceDrag";
import { parsePdf } from "../../test/pdfArtifactInspector";

import { compileDslDocument, createModuleRuntimeContext } from "@nuinuicad/nui-language";
import {
  analyzeMultiDocumentModuleSemantics,
  buildMultiDocumentImportGraph,
  documentIdFromHost,
  moduleDeclarationContributor,
  savedSourceFingerprintFromHost
} from "@nuinuicad/nui-language/workspace";

import exampleOutput from "../../test/fixtures/issue-1760/output.nui?raw";

const source = [
  "nui 1",
  "namespace Placed {",
  "  line Base = segment(start: (0, 0), end: (100, 0))",
  "  line Preview = mirrorCopy(axis1: (0, 0), axis2: (0, 100), baseLines: [Base])",
  "}",
  "group PlacedSet = Placed::*",
  "layout L {",
  "  place PlacedSet(at: (0, 0))",
  "}",
  "svg Vector(layout: L, layers: [default], margin: 1)",
  "print Paper(layout: L, layers: [default], paper: a4, orientation: portrait, overlap: 0)"
].join("\n");

const numericValues = (value: string) => (value.match(/[-+]?(?:\d*\.\d+|\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number);
const compare = (actual: readonly number[], expected: readonly number[], tolerance = 0.00051) => {
  expect(actual).toHaveLength(expected.length);
  actual.forEach((value, index) => expect(Math.abs(value - expected[index]!)).toBeLessThanOrEqual(tolerance));
};
const requireRustStdioSnapshotPath = (): string => {
  let value: unknown;
  try {
    value = inject("rustStdioParityBinaryPath" as never) as unknown;
  } catch (error) {
    throw new Error("rustStdioParityBinaryPath injection is missing", { cause: error });
  }
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error("rustStdioParityBinaryPath must be a non-empty executable file path");
  }
  if (!isAbsolute(value)) {
    throw new Error("rustStdioParityBinaryPath must be an absolute executable file path");
  }
  let stats: ReturnType<typeof statSync>;
  try {
    stats = statSync(value);
  } catch (error) {
    throw new Error("rustStdioParityBinaryPath does not point to an executable file", { cause: error });
  }
  if (!stats.isFile() || (stats.mode & 0o111) === 0) {
    throw new Error("rustStdioParityBinaryPath must point to an executable file");
  }
  try {
    accessSync(value, constants.X_OK);
  } catch (error) {
    throw new Error("rustStdioParityBinaryPath must be executable", { cause: error });
  }
  return value;
};

let rust: RustEvaluationProcess | undefined;
let setupCompleted = false;
let child: ChildProcessWithoutNullStreams | undefined;
let closed: Promise<void> | undefined;
let closure: { code: number | null; signal: NodeJS.Signals | null } | undefined;
let childError: Error | undefined;
let artifactDirectory = "";
const bounded = async <T,>(operation: Promise<T>, label: string, timeoutMs = 10_000): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          rust?.dispose();
          reject(new Error(`#1748 ${label} exceeded the ${timeoutMs / 1000}s bound`));
        }, timeoutMs);
      })
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
};

beforeAll(() => {
  const binaryPath = requireRustStdioSnapshotPath();
  artifactDirectory = mkdtempSync(join(tmpdir(), "nuinui-1748-output-"));
  rust = new RustEvaluationProcess(binaryPath, {
    spawnProcess: ((...args: Parameters<typeof spawn>) => {
      child = spawn(...args) as ChildProcessWithoutNullStreams;
      // Observe process failure and completion before the evaluator starts any request.
      child.once("error", (error) => { childError = error; });
      closed = new Promise<void>((resolveClosed) => {
        child!.once("close", (code, signal) => {
          closure = { code, signal };
          resolveClosed();
        });
      });
      return child;
    }) as typeof spawn
  });
  setupCompleted = true;
}, 125_000);

afterAll(async () => {
  rust?.dispose();
  if (closed) await bounded(closed, "process cleanup", 5_000);
  if (artifactDirectory) rmSync(artifactDirectory, { recursive: true, force: true });
  expect(childError).toBeUndefined();
  if (setupCompleted || child) expect(closure).toBeDefined();
});

const expectedPaths = [
  { name: "Base", kind: "line", start: { x: 0, y: 0 }, end: { x: 100, y: 0 } },
  { name: "Preview", kind: "joinedPath", segments: [{ kind: "line", start: { x: 0, y: 0 }, end: { x: -100, y: 0 } }] }
];

const expectIndependentPlan = (plan: OutputPlan, kind: "svg" | "print") => {
  expect(plan.kind).toBe(kind);
  expect(plan.drawables.map((drawable) => drawable.name)).toEqual(["Base", "Preview"]);
  expect(plan.drawables[0]).toMatchObject(expectedPaths[0]);
  expect(plan.drawables[1]).toMatchObject(expectedPaths[1]);
  expect(plan.rustPayload.drawables).toEqual(plan.drawables);
  expect(plan.renderedBounds.minX).toBeCloseTo(-100 - PX_TO_MM / 2, 10);
  expect(plan.renderedBounds.maxX).toBeCloseTo(100 + PX_TO_MM / 2, 10);
  if (kind === "svg") {
    expect(plan.svg?.widthMm).toBeCloseTo(202 + PX_TO_MM, 10);
    expect(plan.svg?.heightMm).toBeCloseTo(2 + PX_TO_MM, 10);
  } else {
    expect(plan.print).toMatchObject({
      columns: 1,
      rows: 1,
      pages: [expect.objectContaining({ column: 0, row: 0, origin: { x: 0, y: 0 } })]
    });
  }
};

const expectEvaluation = (evaluation: EvaluationResult, ownerId: string) => {
  expect(evaluation.errors).toEqual([]);
  expect(evaluation.geometryValueErrors ?? []).toEqual([]);
  expect(evaluation.mirrorCopyPreviews?.get(ownerId)?.groups).toMatchObject([
    { sourceElementId: expect.any(String), segments: [{ kind: "line", start: { x: 0, y: 0 }, end: { x: -100, y: 0 } }] }
  ]);
  expect(evaluation.computedGeometry.has(ownerId)).toBe(false);
};

describe("#1748 canonical live mirrorCopy output through Rust artifacts", () => {
  it("plans TS and actual Rust evaluation, then inspects exported SVG and PDF geometry", async () => {
    const compiled = compileFreshCanonicalText(source);
    expect(compiled.status).not.toBe("fatal");
    expect(compiled.diagnostics).toEqual([]);
    const doc = compiled.doc;
    const ownerId = doc.document.elements.find((element) => element.name === "Preview")!.id;
    const options = buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex: doc.document.evaluationLimitIndex });
    const prepared = prepareRustEvaluation(doc.document.elements, options);
    expect(prepared.rustEligible).toBe(true);

    const typescript = evaluateElementsReference(doc.document.elements, options);
    expectEvaluation(typescript, ownerId);
    const rustPayload = await bounded(rust!.request(prepared.input) as Promise<EvaluationPayload>, "evaluation request");
    const actualRust = evaluationPayloadToResult(rustPayload);
    expectEvaluation(actualRust, ownerId);

    const svgPlan = buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0]!, evaluation: actualRust });
    const printPlan = buildOutputPlan({ compiledDocument: doc, output: doc.document.printOutputs[0]!, evaluation: actualRust });
    const typescriptSvgPlan = buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0]!, evaluation: typescript });
    const typescriptPrintPlan = buildOutputPlan({ compiledDocument: doc, output: doc.document.printOutputs[0]!, evaluation: typescript });
    expectIndependentPlan(typescriptSvgPlan, "svg");
    expectIndependentPlan(typescriptPrintPlan, "print");
    expectIndependentPlan(svgPlan, "svg");
    expectIndependentPlan(printPlan, "print");

    const svgPath = join(artifactDirectory, "mirror.svg");
    const pdfPath = join(artifactDirectory, "mirror.pdf");
    expect(await bounded(rust!.exportOutput({ path: svgPath, payload: svgPlan.rustPayload }), "SVG export")).toEqual({ exported: true });
    expect(await bounded(rust!.exportOutput({ path: pdfPath, payload: printPlan.rustPayload }), "PDF export")).toEqual({ exported: true });
    expect(statSync(svgPath).size).toBeGreaterThan(0);
    expect(statSync(pdfPath).size).toBeGreaterThan(0);

    const svgDocument = new DOMParser().parseFromString(readFileSync(svgPath, "utf8"), "image/svg+xml");
    expect(svgDocument.querySelector("parsererror")).toBeNull();
    const svg = svgDocument.documentElement;
    const halfStroke = PX_TO_MM / 2;
    const margin = 1;
    const expectedSvgWidth = 200 + PX_TO_MM + 2 * margin;
    const expectedSvgHeight = PX_TO_MM + 2 * margin;
    compare([parseFloat(svg.getAttribute("width")!), parseFloat(svg.getAttribute("height")!)], [expectedSvgWidth, expectedSvgHeight]);
    const svgPaths = [...svg.children];
    expect(svgPaths).toHaveLength(2);
    const expectedY = expectedSvgHeight - (halfStroke + margin);
    const expectedLeft = 100 + halfStroke + margin;
    for (const path of svgPaths) {
      expect(path.tagName).toBe("path");
      expect(path.getAttribute("stroke")).toBe("#31322f");
      expect(path.getAttribute("fill")).toBe("none");
      compare([Number(path.getAttribute("stroke-width"))], [PX_TO_MM]);
    }
    compare(numericValues(svgPaths[0]!.getAttribute("d")!), [expectedLeft, expectedY, expectedLeft + 100, expectedY]);
    compare(numericValues(svgPaths[1]!.getAttribute("d")!), [expectedLeft, expectedY, expectedLeft - 100, expectedY]);

    const pdf = parsePdf(readFileSync(pdfPath));
    expect(pdf.pages).toHaveLength(1);
    compare(pdf.pages[0]!.box, [0, 0, 210 * 72 / 25.4, 297 * 72 / 25.4]);
    const pathOps = pdf.pages[0]!.ops.filter((operation) => ["m", "l", "S"].includes(operation.op));
    expect(pathOps.map((operation) => operation.op)).toEqual(["m", "l", "S", "m", "l", "S"]);
    const pointsToMm = 25.4 / 72;
    const pageOriginX = 0;
    const pageOriginY = 0;
    const pageLines = [pathOps.slice(0, 3), pathOps.slice(3, 6)].map((line) => {
      const start = line[0]!.args as number[];
      const end = line[1]!.args as number[];
      return [start[0]! * pointsToMm + pageOriginX, start[1]! * pointsToMm + pageOriginY,
        end[0]! * pointsToMm + pageOriginX, end[1]! * pointsToMm + pageOriginY];
    });
    compare(pageLines[0]!, [0, 0, 100, 0]);
    compare(pageLines[1]!, [0, 0, -100, 0]);
    compare(pdf.pages[0]!.ops.filter((operation) => operation.op === "w").map((operation) => (operation.args as number[])[0]!), [0.75, 0.75]);
    compare(pdf.pages[0]!.ops.filter((operation) => operation.op === "RG").flatMap((operation) => operation.args as number[]), [
      49 / 255, 50 / 255, 47 / 255,
      49 / 255, 50 / 255, 47 / 255
    ]);
  }, 30_000);
});

describe("#1760 formal output through Rust artifacts", () => {
  it.each([
    ["base", exampleOutput.slice(0, exampleOutput.indexOf("example {"))],
    ["valid", exampleOutput],
    ["broken", exampleOutput.replace("line Far =", "unknown Far =")],
  ])("exports the same physical line from %s Source", async (label, source) => {
    const authored = compileFreshCanonicalText(source).currentCompiled;
    const formal = compileFormalOutputFor(authored);
    if (!isLastGoodDslDocument(formal)) throw new Error(JSON.stringify(formal.diagnostics));
    expect(formal.document.elements.map(element => element.name)).toEqual(["Base"]);
    const prepared = prepareRustEvaluation(formal.document.elements, buildEvaluationOptions({
      compiledDocument: formal, evaluationLimitIndex: formal.document.evaluationLimitIndex
    }));
    expect(prepared.rustEligible).toBe(true);
    const evaluation = evaluationPayloadToResult(await bounded(
      rust!.request(prepared.input) as Promise<EvaluationPayload>, "evaluate formal output"
    ));
    expect(evaluation.errors).toEqual([]);
    const svg = buildOutputPlan({ compiledDocument: formal, output: formal.document.svgOutputs[0]!, evaluation });
    const print = buildOutputPlan({ compiledDocument: formal, output: formal.document.printOutputs[0]!, evaluation });
    for (const plan of [svg, print]) {
      expect(plan.drawables.map(item => item.name)).toEqual(["Base"]);
      expect(plan.renderedBounds.minX).toBeCloseTo(-PX_TO_MM / 2, 10);
      expect(plan.renderedBounds.maxX).toBeCloseTo(100 + PX_TO_MM / 2, 10);
    }

    const svgPath = join(artifactDirectory, `example-${label}.svg`);
    const pdfPath = join(artifactDirectory, `example-${label}.pdf`);
    expect(await bounded(rust!.exportOutput({ path: svgPath, payload: svg.rustPayload }), "formal SVG")).toEqual({ exported: true });
    expect(await bounded(rust!.exportOutput({ path: pdfPath, payload: print.rustPayload }), "formal PDF")).toEqual({ exported: true });
    const paths = new DOMParser().parseFromString(readFileSync(svgPath, "utf8"), "image/svg+xml").querySelectorAll("path");
    expect(paths).toHaveLength(1);
    const offset = 1 + PX_TO_MM / 2;
    compare(numericValues(paths[0]!.getAttribute("d")!), [offset, offset, offset + 100, offset]);
    const pdf = parsePdf(readFileSync(pdfPath));
    expect(pdf.pages).toHaveLength(1);
    const ops = pdf.pages[0]!.ops.filter(entry => ["m", "l", "S"].includes(entry.op));
    expect(ops.map(entry => entry.op)).toEqual(["m", "l", "S"]);
    compare(ops.slice(0, 2).flatMap(entry => (entry.args as number[]).map(value => value * 25.4 / 72)), [0, 0, 100, 0]);
  }, 30_000);
});

describe("#1796 source paint and semantic closed fill", () => {
  it("refreshes imported source paint and mirror axis across successive evaluations", async () => {
    for (const [revision, x, sourceX, color, opacity, startX] of [
      [1, 20, 2, "#238946", 0.4, 38],
      [2, 25, 3, "#2244bb", 0.7, 47],
      [3, 20, 2, "#238946", 0.4, 38]
    ] as const) {
      const dependency = [
        "nui 1",
        "export module Piece() {",
        "  style EarPaint {",
        "    width: 0px,",
        `    fill: ${color},`,
        `    fillOpacity: ${opacity},`,
        "  }",
        `  line Ear [EarPaint] = polyline(points: [(${sourceX}, 3), (6, 3), (6, 7), (${sourceX}, 7)], closed: true)`,
        "  export { Ear: Ear }",
        "}"
      ].join("\n");
      const root = [
        "nui 1",
        'import "./piece.nui" as piece',
        "namespace Placed {",
        "  instance Panel = piece::Piece()",
        `  line Reflected = mirrorCopy(axis1: (${x}, 0), axis2: (${x}, 100), baseLines: [Panel.Ear])`,
        "}",
        "group PlacedSet = Placed::*",
        "layout L {",
        "  place PlacedSet(at: (0, 0))",
        "}",
        "svg Vector(layout: L, layers: [default], margin: 1)"
      ].join("\n");
      const documentId = documentIdFromHost("file:///mirror-copy/root.nui");
      const graph = await buildMultiDocumentImportGraph({
        root: { kind: "root-current", documentId, normalizedSource: root, sourceRevision: revision },
        stagedAuthoredEndpoint: true,
        declarationContributors: [moduleDeclarationContributor],
        loader: {
          loadSavedDependency: async () => ({
            status: "loaded",
            snapshot: {
              kind: "dependency-saved",
              documentId: documentIdFromHost("file:///mirror-copy/piece.nui"),
              normalizedSource: dependency,
              savedSourceFingerprint: savedSourceFingerprintFromHost(`saved:${dependency}`)
            }
          })
        }
      });
      const artifact = graph.nodes.get(documentId)!.artifact;
      const compiled = compileDslDocument(root, {
        preparsed: artifact.parsed,
        stagedRootScalarReferenceRoles: true,
        assignedStatementIds: artifact.statementIdByStatementIndex,
        sourceRevision: revision,
        moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true }))
      });
      expect(graph.valid).toBe(true);
      expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
      const output = compileFormalOutputFor(compiled);
      if (!isLastGoodDslDocument(output)) throw new Error("expected an accepted imported output document");
      const options = buildEvaluationOptions({ compiledDocument: output, evaluationLimitIndex: output.document.evaluationLimitIndex });
      const prepared = prepareRustEvaluation(output.document.elements, options);
      expect(prepared.rustEligible).toBe(true);
      const reference = evaluateElementsReference(output.document.elements, options);
      const native = evaluationPayloadToResult(await bounded(rust!.request(prepared.input) as Promise<EvaluationPayload>, "#1796 imported Rust evaluation"));
      const owner = output.document.elements.find(element => element.name === "Reflected")!;
      const ear = output.document.elements.find(element => element.name === "Ear")!;
      for (const evaluation of [reference, native]) {
        expect(evaluation.errors).toEqual([]);
        expect(evaluation.mirrorCopyPreviews?.get(owner.id)?.groups).toMatchObject([
          { closed: true, sourceElementId: ear.id, stroke: { widthPx: 0 }, fill: { color: { kind: "fixed", hex: color }, opacity } }
        ]);
        const plan = buildOutputPlan({ compiledDocument: output, output: output.document.svgOutputs[0]!, evaluation });
        expect(plan.drawables.find(drawable => drawable.elementId === ear.id)).toMatchObject({
          kind: "polyline", stroke: { widthMm: 0 }, fill: { colorHex: color, opacity }
        });
        const reflected = plan.drawables.find(drawable => drawable.name === "Reflected");
        expect(reflected).toMatchObject({ kind: "joinedPath", stroke: { widthMm: 0 }, fill: { colorHex: color, opacity } });
        if (reflected?.kind !== "joinedPath") throw new Error("expected a reflected contour");
        expect(reflected.segments[0]).toMatchObject({ kind: "line", start: { x: expect.closeTo(startX, 10), y: 3 } });
      }
    }
  });

  it("keeps a fill-only reflected contour separate from a stroked source", async () => {
    const source1796 = [
      "nui 1",
      "style Green {",
      "  width: 0px,",
      "  fill: #238946,",
      "  fillOpacity: 0.4,",
      "}",
      "style Ink {",
      "  width: 3px,",
      "  color: #182b50,",
      "  lineType: dashed,",
      "}",
      "namespace Placed {",
      "  line Ear [Green] = polyline(points: [(2, 3), (6, 3), (6, 7), (2, 7)], closed: true)",
      "  line Eye [Ink] = segment(start: (12, 4), end: (16, 4))",
      "  line Reflected = mirrorCopy(axis1: (0, 0), axis2: (0, 100), baseLines: [Ear, Eye])",
      "}",
      "group PlacedSet = Placed::*",
      "layout L {",
      "  place PlacedSet(at: (30, 0))",
      "}",
      "svg Vector(layout: L, layers: [default], margin: 1)",
      "print Paper(layout: L, layers: [default], paper: a4, orientation: portrait, overlap: 0)"
    ].join("\n");
    const compiled = compileFreshCanonicalText(source1796);
    expect(compiled.status).not.toBe("fatal");
    expect(compiled.diagnostics).toEqual([]);
    const doc = compiled.doc;
    const options = buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex: doc.document.evaluationLimitIndex });
    const prepared = prepareRustEvaluation(doc.document.elements, options);
    expect(prepared.rustEligible).toBe(true);
    const ts = evaluateElementsReference(doc.document.elements, options);
    const native = evaluationPayloadToResult(await bounded(rust!.request(prepared.input) as Promise<EvaluationPayload>, "#1796 Rust evaluation"));
    const owner = doc.document.elements.find(element => element.name === "Reflected")!;
    const ear = doc.document.elements.find(element => element.name === "Ear")!;
    const eye = doc.document.elements.find(element => element.name === "Eye")!;
    const contour = [
      { start: { x: -2, y: 3 }, end: { x: -6, y: 3 } },
      { start: { x: -6, y: 3 }, end: { x: -6, y: 7 } },
      { start: { x: -6, y: 7 }, end: { x: -2, y: 7 } },
      { start: { x: -2, y: 7 }, end: { x: -2, y: 3 } }
    ];
    const placedContour = contour.map(({ start, end }) => ({
      start: { x: start.x + 30, y: start.y },
      end: { x: end.x + 30, y: end.y }
    }));
    const stable = (value: unknown): unknown => JSON.parse(JSON.stringify(value, (_key, item) =>
      typeof item === "number" ? Math.round(item * 1e10) / 1e10 : item
    ));
    for (const [engine, evaluation] of [["TypeScript", ts], ["Rust", native]] as const) {
      expect(evaluation.errors, engine).toEqual([]);
      expect(evaluation.computedGeometry.has(owner.id), engine).toBe(false);
      const groups = evaluation.mirrorCopyPreviews?.get(owner.id)?.groups;
      expect(stable(groups), engine).toMatchObject([
        {
          sourceElementId: ear.id, closed: true, segments: contour, stroke: { widthPx: 0 },
          fill: { color: { kind: "fixed", hex: "#238946" }, opacity: 0.4 }
        },
        {
          sourceElementId: eye.id, closed: false, fill: null,
          stroke: { widthPx: 3, style: "dashed", color: { kind: "fixed", hex: "#182b50" } },
          segments: [{ start: { x: -12, y: 4 }, end: { x: -16, y: 4 } }]
        }
      ]);
      for (const output of [doc.document.svgOutputs[0]!, doc.document.printOutputs[0]!]) {
        const plan = buildOutputPlan({ compiledDocument: doc, output, evaluation });
        expect(plan.drawables.find(x => x.name === "Ear"), engine).toMatchObject({
          kind: "polyline", fill: { colorHex: "#238946", opacity: 0.4 }, stroke: { widthMm: 0 }
        });
        expect.soft(stable(plan.drawables.filter(x => x.name === "Reflected")), engine + " " + plan.kind).toMatchObject([
          { kind: "joinedPath", segments: placedContour, stroke: { widthMm: 0 }, fill: { colorHex: "#238946", opacity: 0.4 } },
          { kind: "joinedPath", stroke: { widthMm: Math.round(3 * PX_TO_MM * 1e10) / 1e10, colorHex: "#182b50", style: "dashed" } }
        ]);
      }
    }
    const nativeSvg = buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0]!, evaluation: native });
    const nativePrint = buildOutputPlan({ compiledDocument: doc, output: doc.document.printOutputs[0]!, evaluation: native });
    const svgPath = join(artifactDirectory, "per-source-mirror.svg");
    const pdfPath = join(artifactDirectory, "per-source-mirror.pdf");
    for (const [path, plan] of [[svgPath, nativeSvg], [pdfPath, nativePrint]] as const) {
      expect(await bounded(rust!.exportOutput({ path, payload: plan.rustPayload }), "#1796 artifact export")).toEqual({ exported: true });
    }
    const svgDocument = new DOMParser().parseFromString(readFileSync(svgPath, "utf8"), "image/svg+xml");
    expect(svgDocument.querySelector("parsererror")).toBeNull();
    const filledPaths = [...svgDocument.querySelectorAll('path[fill="#238946"][fill-opacity="0.4"][stroke="none"]')];
    const dashedInk = [...svgDocument.querySelectorAll('path[stroke="#182b50"][stroke-dasharray][fill="none"]')];
    expect(filledPaths).toHaveLength(2);
    expect(dashedInk).toHaveLength(2);
    expect(filledPaths.every(path => /Z$/.test(path.getAttribute("d") ?? ""))).toBe(true);
    const pdf = parsePdf(readFileSync(pdfPath));
    expect(pdf.pages).toHaveLength(1);
    const page = pdf.pages[0]!;
    const drawOps = page.ops.filter(({ op }) =>
      ["m", "l", "h", "c", "f", "S", "s", "B", "b", "rg", "RG", "gs", "w", "d"].includes(op)
    );
    // Assert paint in stream order: original ear, original eye, reflected ear,
    // reflected eye. Neither zero-width contour may emit a stroke or combine
    // filling and stroking in a single operation.
    expect(drawOps.map(({ op }) => op)).toEqual([
      "rg", "gs", "m", "l", "l", "l", "l", "h", "f",
      "RG", "w", "d", "m", "l", "S",
      "rg", "gs", "m", "l", "l", "l", "l", "h", "f",
      "RG", "w", "d", "m", "l", "S"
    ]);
    const millimetresPerPoint = 25.4 / 72;
    const coords = (from: number, to: number) => drawOps.slice(from, to)
      .flatMap(({ args }) => (args as number[]).map(value => value * millimetresPerPoint));
    // Evaluate the artifact against independent coordinates in the physical
    // page space, not against the OutputPlan passed into the encoder.
    compare(coords(2, 7), [32, 3, 36, 3, 36, 7, 32, 7, 32, 3]);
    compare(coords(12, 14), [42, 4, 46, 4]);
    compare(coords(17, 22), [28, 3, 24, 3, 24, 7, 28, 7, 28, 3]);
    compare(coords(27, 29), [18, 4, 14, 4]);
    for (const start of [0, 15]) {
      compare(drawOps[start]!.args as number[], [35 / 255, 137 / 255, 70 / 255]);
      const stateName = drawOps[start + 1]!.args[0];
      const resources = /\/ExtGState\s*<<([^>]*)>>/.exec(page.object)?.[1] ?? "";
      const reference = [...resources.matchAll(/(\/\w+)\s+(\d+)\s+0\s+R/g)]
        .find(([, name]) => name === stateName);
      expect(reference).toBeDefined();
      const state = pdf.objects.get(Number(reference![2]));
      expect(state).toMatch(/\/Type\s+\/ExtGState\b/);
      expect(Number(/\/ca\s+([\d.]+)/.exec(state ?? "")?.[1])).toBe(0.4);
    }
    for (const start of [9, 24]) {
      compare(drawOps[start]!.args as number[], [24 / 255, 43 / 255, 80 / 255]);
      compare(drawOps[start + 1]!.args as number[], [2.25]); // 3px at 96 DPI
      const [dash, phase] = drawOps[start + 2]!.args;
      compare(dash as number[], [4 / millimetresPerPoint, 3 / millimetresPerPoint]);
      expect(phase).toBe(0);
    }
  });
});

describe("#1801 const-backed paint in production artifacts", () => {
  it("emits the same SVG and PDF bytes as equivalent literal Styles", async () => {
    const common = [
      "nui 1",
      'const Paint: string = "#238946"',
      "const Width: number = 0",
      "const Alpha: number = 0.4",
      "style Filled {",
      "  width: Width,",
      "  fill: Paint,",
      "  fillOpacity: Alpha,",
      "}",
      "style Outline {",
      "  color: Paint,",
      "  width: 2px,",
      "}",
      "namespace Placed {",
      "  line Ear [Filled] = polyline(points: [(10, 10), (30, 10), (30, 20)], closed: true)",
      "  line Eye [Outline] = segment(start: (10, 30), end: (30, 30))",
      "}",
      "group PlacedSet = Placed::*",
      "layout L {",
      "  place PlacedSet(at: (10, 10))",
      "}",
      "svg S(layout: L, layers: [default], margin: 1)",
      "print P(layout: L, layers: [default], paper: a4, overlap: 0)"
    ].join("\n");
    const artifacts = new Map<string, Buffer>();
    for (const [variant, text] of [
      ["const", common],
      ["literal", common.replace("width: Width", "width: 0px").replace("fill: Paint", "fill: #238946")
        .replace("fillOpacity: Alpha", "fillOpacity: 0.4").replace("color: Paint", "color: #238946")]
    ] as const) {
      const compiled = compileFreshCanonicalText(text);
      expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
      const doc = compiled.doc;
      const options = buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex: doc.document.evaluationLimitIndex });
      const prepared = prepareRustEvaluation(doc.document.elements, options);
      expect(prepared.rustEligible).toBe(true);
      const evaluation = evaluationPayloadToResult(await bounded(rust!.request(prepared.input) as Promise<EvaluationPayload>, "#1801 evaluation"));
      expect(evaluation.errors).toEqual([]);
      for (const [extension, output] of [["svg", doc.document.svgOutputs[0]!], ["pdf", doc.document.printOutputs[0]!]] as const) {
        const plan = buildOutputPlan({ compiledDocument: doc, output, evaluation });
        const path = join(artifactDirectory, `style-const-${variant}.${extension}`);
        expect(await bounded(rust!.exportOutput({ path, payload: plan.rustPayload }), "#1801 export")).toEqual({ exported: true });
        const bytes = readFileSync(path);
        expect(bytes.length).toBeGreaterThan(0);
        if (variant === "const") artifacts.set(extension, bytes);
        else expect(bytes).toEqual(artifacts.get(extension));
      }
    }
    const svg = new DOMParser().parseFromString(artifacts.get("svg")!.toString("utf8"), "image/svg+xml");
    expect(svg.querySelector('path[fill="#238946"][fill-opacity="0.4"][stroke="none"]')).not.toBeNull();
    expect(svg.querySelector('path[stroke="#238946"][fill="none"]')).not.toBeNull();
    const pdf = parsePdf(artifacts.get("pdf")!);
    expect(pdf.pages[0]!.ops.filter(({ op }) => op === "f" || op === "S").map(({ op }) => op)).toEqual(["f", "S"]);
  });
});

describe("#2257 exact instance Layer selection in real SVG and PDF output", () => {
  it.each([false, true].flatMap(imported => [
    { imported, layerFirst: false, direct: false },
    { imported, layerFirst: true, direct: false },
    { imported, layerFirst: false, direct: true }
  ]))(
    "keeps only the selected instance's Layer geometry with equal public names (imported=$imported, Layer first=$layerFirst, direct=$direct)",
    async ({ imported, layerFirst, direct }) => {
    const table = layerFirst ? "layer seam: layer Seam, seam: Outline" : "seam: Outline, layer seam: layer Seam";
    const definition = [
      "module Piece() {", "  layer Seam", "  layer Draft",
      "  style Thread {", "    color: #0f4f81,", "  }",
      "  line Outline = segment(start: (0, 0), end: (20, 0))",
      "  line Stitch[Thread] in Seam = segment(start: (0, 5), end: (20, 5))",
      "  line Helper in Draft = segment(start: (0, 400), end: (20, 400))",
      "  point Base = coordinate(x: 2, y: 4)", "  export { base: Base, " + table + " }", "}"
    ].join("\n");
    const callee = imported ? "p::Piece()" : "Piece()";
    const root = [
      "nui 1", imported ? 'import "./piece.nui" as p' : definition, "layer Seam",
      "namespace Left {", "  instance A = " + callee,
      "  line Decoy in Seam = segment(start: (0, 420), end: (20, 420))", "}",
      "namespace Right {", "  instance B = " + callee, "}",
      "group LeftSet = Left::*", "group RightSet = Right::*",
      "point OrdinaryProbe = coordinate(x: Left::A.seam#length, y: 0)",
      "layout L {", direct ? "  place Left::A(origin: Left::A.base, at: (12, 14))" : "  place LeftSet(at: (10, 10))",
      direct ? "  place Right::B(at: (260, 40))" : "  place RightSet(at: (260, 40))", "}",
      "svg SA(layout: L, layers: [Left::A.seam], margin: 0)",
      "svg SB(layout: L, layers: [Right::B.seam], margin: 0)",
      "svg SAB(layout: L, layers: [Left::A.seam, Right::B.seam], margin: 0)",
      "print PA(layout: L, layers: [Left::A.seam], paper: a4, orientation: portrait, overlap: 10)",
      "print PB(layout: L, layers: [Right::B.seam], paper: a4, orientation: portrait, overlap: 10)",
      "print PAB(layout: L, layers: [Left::A.seam, Right::B.seam], paper: a4, orientation: portrait, overlap: 10)"
    ].join("\n");
    const libraryId = documentIdFromHost("file:///2257/piece.nui");
    const compile = async () => {
      if (!imported) return compileFreshCanonicalText(root).currentCompiled;
      const rootId = documentIdFromHost("file:///2257/root.nui");
      const dependency = "nui 1\nexport " + definition + "\nexample {\n  instance Demo = Piece()\n}";
      const graph = await buildMultiDocumentImportGraph({
        root: { kind: "root-current", documentId: rootId, normalizedSource: root, sourceRevision: 7 },
        stagedAuthoredEndpoint: true,
        declarationContributors: [moduleDeclarationContributor],
        loader: { loadSavedDependency: async () => ({
          status: "loaded", snapshot: {
            kind: "dependency-saved", documentId: libraryId, normalizedSource: dependency,
            savedSourceFingerprint: savedSourceFingerprintFromHost("2257-piece-saved")
          }
        }) }
      });
      expect(graph.valid).toBe(true);
      const artifact = graph.nodes.get(rootId)!.artifact;
      return compileDslDocument(root, {
        preparsed: artifact.parsed, stagedRootScalarReferenceRoles: true, sourceRevision: 7,
        assignedStatementIds: artifact.statementIdByStatementIndex,
        moduleRuntimeContext: createModuleRuntimeContext(graph,
          analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true }))
      });
    };
    const compiled = await compile();
    expect(compiled.diagnostics).toEqual([]);
    const doc = compileFormalOutputFor(compiled);
    if (!isLastGoodDslDocument(doc)) throw new Error("expected accepted formal output");
    expect(doc.document.svgOutputs[2]?.layers.map(row => row.publicLayer?.documentId))
      .toEqual([imported ? libraryId : undefined, imported ? libraryId : undefined]);
    const options = buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex: doc.document.evaluationLimitIndex });
    const prepared = prepareRustEvaluation(doc.document.elements, options);
    expect(prepared.rustEligible).toBe(true);
    const ts = evaluateElementsReference(doc.document.elements, options);
    const native = evaluationPayloadToResult(await bounded(rust!.request(prepared.input) as Promise<EvaluationPayload>, "#2257 evaluation"));
    const edges = [
      { kind: "line", name: "Stitch", start: { x: 10, y: 15 }, end: { x: 30, y: 15 } },
      { kind: "line", name: "Stitch", start: { x: 260, y: 45 }, end: { x: 280, y: 45 } }
    ];
    const ordinaryProbe = doc.document.elements.find(element => element.name === "OrdinaryProbe");
    expect(ordinaryProbe).toBeDefined();
    for (const evaluation of [ts, native]) {
      expect(evaluation.errors).toEqual([]);
      expect(evaluation.computedGeometry.get(ordinaryProbe!.id)).toMatchObject({ kind: "point", x: 20, y: 0 });
      for (const [i, indices] of [[0], [1], [0, 1]].entries()) {
        for (const output of [doc.document.svgOutputs[i]!, doc.document.printOutputs[i]!]) {
          const plan = buildOutputPlan({ compiledDocument: doc, output, evaluation });
          expect(plan.drawables).toMatchObject(indices.map(k => edges[k]!));
          if (plan.print) expect(plan.print.pages).toHaveLength(i === 0 ? 1 : 2);
        }
      }
    }
    const halfStroke = PX_TO_MM / 2;
    const mmPerPoint = 25.4 / 72;
    for (const [i, indices] of [[0], [1], [0, 1]].entries()) {
      const svg = buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[i]!, evaluation: native });
      const pdf = buildOutputPlan({ compiledDocument: doc, output: doc.document.printOutputs[i]!, evaluation: native });
      const svgPath = join(artifactDirectory, `public-layer-${imported}-${layerFirst}-${direct}-${i}.svg`);
      const pdfPath = join(artifactDirectory, `public-layer-${imported}-${layerFirst}-${direct}-${i}.pdf`);
      expect(await bounded(rust!.exportOutput({ path: svgPath, payload: svg.rustPayload }), "#2257 SVG")).toEqual({ exported: true });
      expect(await bounded(rust!.exportOutput({ path: pdfPath, payload: pdf.rustPayload }), "#2257 PDF")).toEqual({ exported: true });
      const svgRoot = new DOMParser().parseFromString(readFileSync(svgPath, "utf8"), "image/svg+xml").documentElement;
      const svgPaths = [...svgRoot.children];
      expect(svgPaths).toHaveLength(indices.length);
      const minX = i === 1 ? 260 : 10;
      const maxY = i === 0 ? 15 : 45;
      svgPaths.forEach((element, order) => {
        expect(element.getAttribute("stroke")).toBe("#0f4f81");
        const { start, end } = edges[indices[order]!]!;
        compare(numericValues(element.getAttribute("d")!), [
          start.x - minX + halfStroke, maxY - start.y + halfStroke,
          end.x - minX + halfStroke, maxY - end.y + halfStroke
        ]);
      });
      const actual = parsePdf(readFileSync(pdfPath));
      expect(actual.pages).toHaveLength(i === 0 ? 1 : 2);
      const matched = new Map<number, number[]>();
      actual.pages.forEach((page, pageIndex) => {
        const originX = pageIndex * 190 - 10;
        const originY = -10;
        expect(page.ops.find(row => row.op === "re")?.args).toEqual([0, 0, 595.276, 841.89]);
        let color = false;
        let move: number[] | undefined;
        let line: number[] | undefined;
        for (const { op, args } of page.ops) {
          if (op === "Q" || op === "G") color = false;
          if (op === "RG") color = (args as number[]).every((value, k) => Math.abs(value - [15, 79, 129][k]! / 255) <= 0.00051);
          if (op === "m") { move = args as number[]; line = undefined; }
          if (op === "l") line = args as number[];
          if (op === "S" && color && move && line) {
            const points = [move[0]! * mmPerPoint + originX, move[1]! * mmPerPoint + originY,
              line[0]! * mmPerPoint + originX, line[1]! * mmPerPoint + originY];
            const index = edges.findIndex(edge => Math.abs(edge.start.x - points[0]!) < 0.001);
            expect(indices).toContain(index);
            const edge = edges[index]!;
            compare(points, [edge.start.x, edge.start.y, edge.end.x, edge.end.y]);
            if (edge.start.x >= originX && edge.end.x <= originX + 210) {
              const pages = matched.get(index) ?? [];
              pages.push(pageIndex);
              matched.set(index, pages);
            }
          }
        }
      });
      for (const index of indices) expect(matched.get(index)).toEqual([index]);
    }
  }, 30_000);
});

it.each([false, true])("#2257 selects nested inheritors, not overrides or sibling instances, imported=%s", async imported => {
  const leaf = [
    "module Leaf() {", "  layer Other",
    "  point AxisA = coordinate(x: 0, y: 0)", "  point AxisB = coordinate(x: 0, y: 100)",
    "  line Inherited = segment(start: (0, 5), end: (20, 5))",
    "  line Override in Other = segment(start: (3, 9), end: (8, 9))",
    "  line Reflected = mirrorCopy(axis1: AxisA, axis2: AxisB, baseLines: [Override])",
    "  for i in range(min: 12, max: 14, step: 2) {",
    "    line Generated = segment(start: (1, 12), end: (6, 12))", "  }", "}"
  ].join("\n");
  const outer = [
    "module Outer() {", "  layer Seam", "  instance Inside in Seam = " + (imported ? "child::Leaf()" : "Leaf()"),
    "  export { layer seam: layer Seam }", "}"
  ].join("\n");
  const callee = imported ? "lib::Outer()" : "Outer()";
  const source = [
    "nui 1", imported ? 'import "./lib.nui" as lib' : leaf + "\n" + outer,
    "namespace Left {", "  instance A = " + callee,
    "  line RootDefault = segment(start: (2, 20), end: (7, 20))", "}",
    "namespace Right {", "  instance B = " + callee, "}",
      "group LeftSet = Left::*", "group RightSet = Right::*",
    "layout L {", "  place LeftSet(at: (10, 10))", "  place RightSet(at: (260, 40))", "}",
    "svg S(layout: L, layers: [Left::A.seam], margin: 0)",
    "print P(layout: L, layers: [Left::A.seam], paper: a4, orientation: portrait, overlap: 10)",
    "svg Mixed(layout: L, layers: [default, Left::A.seam], margin: 0)",
    "print MixedPaper(layout: L, layers: [default, Left::A.seam], paper: a4, orientation: portrait, overlap: 10)"
  ].join("\n");
  const rootId = documentIdFromHost("file:///2257-nested/root.nui");
  const dependencyId = documentIdFromHost("file:///2257-nested/lib.nui");
  const leafId = documentIdFromHost("file:///2257-nested/child.nui");
  const collision = "same-local-layer-id";
  const graph = imported ? await buildMultiDocumentImportGraph({
    root: { kind: "root-current", documentId: rootId, normalizedSource: source, sourceRevision: 9 },
    stagedAuthoredEndpoint: true,
    declarationContributors: [moduleDeclarationContributor],
    savedDependencyStatementIdsForDocument: snapshot =>
      new Map([[snapshot.documentId === dependencyId ? 3 : 2, collision]]),
    loader: { loadSavedDependency: async (_importer, relativePath) => {
      const child = relativePath === "./child.nui";
      return {
        status: "loaded", snapshot: {
          kind: "dependency-saved", documentId: child ? leafId : dependencyId,
          normalizedSource: child ? "nui 1\nexport " + leaf : 'nui 1\nimport "./child.nui" as child\nexport ' + outer,
          savedSourceFingerprint: savedSourceFingerprintFromHost(child ? "2257-child-saved" : "2257-outer-saved")
        }
      };
    } }
  }) : undefined;
  if (graph) {
    expect(graph.diagnostics).toEqual([]);
    expect(graph.valid).toBe(true);
    expect(graph.nodes.get(dependencyId)?.artifact.statementIdByStatementIndex.get(3)).toBe(collision);
    expect(graph.nodes.get(leafId)?.artifact.statementIdByStatementIndex.get(2)).toBe(collision);
  }
  const artifact = graph?.nodes.get(rootId)?.artifact;
  const semantic = graph && analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true });
  const compiled = graph && artifact && semantic ? compileDslDocument(source, {
    preparsed: artifact.parsed, stagedRootScalarReferenceRoles: true, sourceRevision: 9,
    assignedStatementIds: artifact.statementIdByStatementIndex,
    moduleRuntimeContext: createModuleRuntimeContext(graph, semantic)
  }) : compileFreshCanonicalText(source).currentCompiled;
  expect(compiled.diagnostics, JSON.stringify(semantic && semantic.diagnostics)).toEqual([]);
  const doc = compileFormalOutputFor(compiled);
  if (!isLastGoodDslDocument(doc)) throw new Error("expected accepted formal output");
  if (imported) expect(doc.document.svgOutputs[0]!.layers[0]!.publicLayer).toMatchObject({
    documentId: dependencyId, layerStatementId: collision
  });
  const options = buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex: doc.document.evaluationLimitIndex });
  const prepared = prepareRustEvaluation(doc.document.elements, options);
  expect(prepared.rustEligible).toBe(true);
  const native = evaluationPayloadToResult(await bounded(rust!.request(prepared.input) as Promise<EvaluationPayload>, "#2257 nested evaluation"));
  const geometryKey = (x: number, y: number, endX: number, endY: number) =>
    [x, y, endX, endY].map(value => Math.round(value * 1e8) / 1e8).join(",");
  const publicGeometry = [
    geometryKey(10, 15, 30, 15), // nested direct line
    geometryKey(7, 19, 2, 19), // selected mirror owner; its source is not selected
    geometryKey(11, 22, 16, 22), geometryKey(11, 22, 16, 22) // distinct generated rows
  ];
  for (const evaluated of [evaluateElementsReference(doc.document.elements, options), native]) {
    expect(evaluated.errors).toEqual([]);
    for (const index of [0, 1]) {
      for (const output of [doc.document.svgOutputs[index]!, doc.document.printOutputs[index]!]) {
        const plan = buildOutputPlan({ compiledDocument: doc, output, evaluation: evaluated });
        expect(plan.drawables.map(row => row.name)).toHaveLength(index === 0 ? 4 : 5);
        const keys = plan.drawables.flatMap(drawable => {
          if (drawable.kind === "line") return [geometryKey(drawable.start.x, drawable.start.y, drawable.end.x, drawable.end.y)];
          if (drawable.kind === "joinedPath") return drawable.segments.map(segment => {
            if (segment.kind !== "line") throw new Error("expected straight reflected segment");
            return geometryKey(segment.start.x, segment.start.y, segment.end.x, segment.end.y);
          });
          throw new Error("unexpected output drawable " + drawable.kind);
        });
        const expected = index === 0 ? publicGeometry : [...publicGeometry, geometryKey(12, 30, 17, 30)];
        expect(keys.sort()).toEqual([...expected].sort());
        expect(plan.drawables.filter(row => row.name === "Reflected")).toHaveLength(1);
        expect(plan.drawables.some(row => row.name === "Override")).toBe(false);
        if (plan.print) expect(plan.print.pages).toHaveLength(1);
      }
    }
  }
  const svg = buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0]!, evaluation: native });
  const print = buildOutputPlan({ compiledDocument: doc, output: doc.document.printOutputs[0]!, evaluation: native });
  const svgPath = join(artifactDirectory, `nested-public-layer-${imported}.svg`);
  const printPath = join(artifactDirectory, `nested-public-layer-${imported}.pdf`);
  expect(await bounded(rust!.exportOutput({ path: svgPath, payload: svg.rustPayload }), "#2257 nested SVG"))
    .toEqual({ exported: true });
  expect(await bounded(rust!.exportOutput({ path: printPath, payload: print.rustPayload }), "#2257 nested PDF"))
    .toEqual({ exported: true });
  const svgRoot = new DOMParser().parseFromString(readFileSync(svgPath, "utf8"), "image/svg+xml").documentElement;
  expect([...svgRoot.children]).toHaveLength(4);
  expect(parsePdf(readFileSync(printPath)).pages).toHaveLength(1);
}, 30_000);

describe("#2817 optional Style fill in concrete Module instances", () => {
  const definition = [
    "module Bang(color_bang: string? = none, color_rim: string? = none) {",
    "  const absent: string? = none",
    "  const bang_ink: string? = if (color_bang != absent) { color_bang } else { color_rim }",
    "  style BangInk {",
    "    fill: bang_ink,",
    "  }",
    "  style DirectInk {",
    "    fill: color_bang,",
    "  }",
    "  namespace Colored {",
    "    const rim_ink: string? = if (color_rim != absent) { color_rim } else { color_bang }",
    "    style RimInk {",
    "      fill: rim_ink,",
    "    }",
    "    line BangPart[BangInk] = polyline(points: [(0,0),(8,0),(8,8)], closed: true)",
    "    line RimPart[RimInk] = polyline(points: [(10,0),(18,0),(18,8)], closed: true)",
    "    line DirectPart[DirectInk] = polyline(points: [(20,0),(28,0),(28,8)], closed: true)",
    "  }",
    "  export { patch: Colored::BangPart, direct: Colored::DirectPart }",
    "}"
  ].join("\n");
  const expected = [
    ["#a10203", "#04b506", "#a10203"],
    ["#a10203", "#a10203", "#a10203"],
    ["#04b506", "#04b506", null],
    [null, null, null],
    [null, null, null]
  ] as const;
  const args = [
    'color_bang: "#A10203", color_rim: "#04B506"', 'color_bang: "#A10203"',
    'color_rim: "#04B506"', "", "color_bang: none, color_rim: none"
  ];
  const compile = async (imported: boolean, calls: readonly string[], opts?: { override?: boolean; probe?: boolean }) => {
    const bang = imported ? "lib::Bang" : "Bang";
    const authored = opts?.override ? definition.replace("    line BangPart[BangInk]",
      '    style Override {\n      fill: #e0f0a0,\n    }\n    line BangPart[BangInk, Override]') : definition;
    const root = [
      "nui 1", imported ? 'import "./style.nui" as lib' : authored,
      ...(opts?.probe ? ['const Named: string = "#A10203"'] : []),
      "style Parent {", "  color: #223344,", "  width: 2px,", "}",
      "namespace Placed {",
      ...calls.map((call, i) => `  instance I${i} = ${bang}(${call})`), "}",
      "group PlacedSet = Placed::*", "apply PlacedSet(style: Parent)",
      ...(opts?.probe ? [
        'const ReadInk: string? = Placed::I0.patch#style#fill',
        "style Relay {",
        '  fill: Placed::I0.patch#style#fill ?? "#c0ffee",',
        "}",
        "line Relayed[Relay] = polyline(points: [(65,0),(73,0),(73,8)], closed: true)",
        "const ComputedOrigin: string? = sourceName(Relayed#style#fill)",
        "const DirectOrigin: string? = sourceName(Placed::I0.direct#style#fill)",
        'text Read = label(text: ReadInk ?? "unpainted", anchor: (40,0), size: 3)',
        'text Computed = label(text: ComputedOrigin ?? "unnamed", anchor: (40,5), size: 3)',
        'text Direct = label(text: DirectOrigin ?? "unnamed", anchor: (40,10), size: 3)'
      ] : []),
      "layout L {", "  place PlacedSet(at: (0, 0))", "}",
      "svg Vector(layout: L, layers: [default], margin: 1)",
      "print Paper(layout: L, layers: [default], paper: a4, overlap: 0)"
    ].join("\n");
    if (!imported) return compileFreshCanonicalText(root).currentCompiled;
    const rootId = documentIdFromHost("file:///2817/root.nui");
    const graph = await buildMultiDocumentImportGraph({
      root: { kind: "root-current", documentId: rootId, normalizedSource: root, sourceRevision: 7 },
      stagedAuthoredEndpoint: true, declarationContributors: [moduleDeclarationContributor],
      loader: { loadSavedDependency: async () => ({
        status: "loaded", snapshot: {
          kind: "dependency-saved", documentId: documentIdFromHost("file:///2817/style.nui"),
          normalizedSource: "nui 1\nexport " + authored,
          savedSourceFingerprint: savedSourceFingerprintFromHost("2817-" + Number(!!opts?.override))
        }
      }) }
    });
    expect(graph.valid).toBe(true);
    const artifact = graph.nodes.get(rootId)!.artifact;
    return compileDslDocument(root, {
      preparsed: artifact.parsed, stagedRootScalarReferenceRoles: true, sourceRevision: 7,
      assignedStatementIds: artifact.statementIdByStatementIndex,
      moduleRuntimeContext: createModuleRuntimeContext(graph,
        analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true }))
    });
  };
  const evaluated = async (compiled: Awaited<ReturnType<typeof compile>>) => {
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const doc = compileFormalOutputFor(compiled);
    if (!isLastGoodDslDocument(doc)) throw new Error("expected accepted optional fill document");
    const options = buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex: doc.document.evaluationLimitIndex });
    const prepared = prepareRustEvaluation(doc.document.elements, options);
    expect(prepared.rustEligible).toBe(true);
    const ts = evaluateElementsReference(doc.document.elements, options);
    const native = evaluationPayloadToResult(await bounded(rust!.request(prepared.input) as Promise<EvaluationPayload>, "#2817 evaluation"));
    return { doc, ts, native };
  };

  it.each([false, true])("applies none/paint per instance without any other scalar consumer (imported=%s)", async imported => {
    const { doc, ts, native } = await evaluated(await compile(imported, args));
    const colors = expected.flat();
    for (const evaluation of [ts, native]) {
      expect(evaluation.errors).toEqual([]);
      const paths = [...evaluation.computedGeometry.values()].filter(g => g.kind === "polyline");
      expect(paths.map(g => g.name)).toEqual(expected.flatMap(() => ["BangPart", "RimPart", "DirectPart"]));
      for (const [i, path] of paths.entries()) {
        const style = evaluation.effectiveDrawingModifierResolutions?.get(path.elementId);
        expect(style?.fill.value).toEqual(colors[i] === null ? { kind: "none" } : { kind: "fixed", hex: colors[i] });
        expect(style?.color.value).toEqual({ kind: "fixed", hex: "#223344" });
        expect(style?.widthPx.value).toBe(2);
      }
      const calls: [string, CanvasFillRule | undefined][] = [];
      const ctx = {
        fillStyle: "", globalAlpha: 1, save() {}, restore() {},
        fill(rule?: CanvasFillRule) { calls.push([this.fillStyle, rule]); }
      };
      for (const { paint } of projectCanvasFills(evaluation).values()) {
        paintCanvasFill(ctx as unknown as CanvasRenderingContext2D, paint, {} as CanvasTheme);
      }
      expect(calls).toEqual(colors.flatMap(hex => hex ? [[hex, "nonzero"]] : []));
    }
    if (!imported) return; // Export once, against the independently supplied saved-source graph.
    const svgPath = join(artifactDirectory, "optional-fill.svg");
    const pdfPath = join(artifactDirectory, "optional-fill.pdf");
    for (const [path, output] of [[svgPath, doc.document.svgOutputs[0]!], [pdfPath, doc.document.printOutputs[0]!]] as const) {
      const plan = buildOutputPlan({ compiledDocument: doc, output, evaluation: native });
      expect(await bounded(rust!.exportOutput({ path, payload: plan.rustPayload }), "#2817 artifact export")).toEqual({ exported: true });
    }
    const svg = new DOMParser().parseFromString(readFileSync(svgPath, "utf8"), "image/svg+xml");
    expect([...svg.querySelectorAll("path")].map(path => [path.getAttribute("fill"), path.getAttribute("stroke")]))
      .toEqual(colors.map(hex => [hex ?? "none", "#223344"]));
    const pdf = parsePdf(readFileSync(pdfPath));
    expect(pdf.pages).toHaveLength(1);
    const ops = pdf.pages[0]!.ops;
    expect(ops.filter(({ op }) => op === "S" || op === "B").map(({ op }) => op)).toEqual(colors.map(hex => hex ? "B" : "S"));
    expect(ops.filter(({ op }) => op === "RG").map(({ args }) => args)).toEqual(colors.map(() => [0.133, 0.2, 0.267]));
    expect(ops.filter(({ op }) => op === "w").map(({ args }) => args)).toEqual(colors.map(() => [1.5]));
    for (const [i, { args: paint }] of ops.filter(({ op }) => op === "rg").entries()) {
      const hex = colors.filter(Boolean)[i]!;
      compare(paint as number[], [1, 3, 5].map(start => parseInt(hex.slice(start, start + 2), 16) / 255));
    }
  });

  it.each([
    { call: args[0]!, override: false, color: "#a10203", origin: "unnamed" },
    { call: "color_bang: Named", override: false, color: "#a10203", origin: "Named" },
    { call: args[0]!, override: true, color: "#e0f0a0", origin: "unnamed" },
    { call: "", override: false, color: "unpainted", origin: "unnamed" }
  ])("feeds #style#fill without inventing supplier names ($call, override=$override)", async ({
    call, override, color, origin
  }) => {
    const { ts, native } = await evaluated(await compile(true, [call], { override, probe: true }));
    for (const result of [ts, native]) {
      expect(result.errors).toEqual([]);
      const text = new Map([...result.computedGeometry.values()].flatMap(g => g.kind === "text" ? [[g.name, g.text]] : []));
      expect(text.get("Read")).toBe(color);
      expect(text.get("Computed")).toBe("unnamed");
      expect(text.get("Direct")).toBe(origin);
      const relayed = [...result.computedGeometry.values()].find(g => g.name === "Relayed")!;
      expect(result.effectiveDrawingModifierResolutions?.get(relayed.elementId)?.fill.value).toEqual({
        kind: "fixed", hex: color === "unpainted" ? "#c0ffee" : color
      });
    }
  });

  it("diagnoses invalid evaluated text only on the affected instance instead of falling back", async () => {
    const { ts, native } = await evaluated(await compile(true, ['color_bang: "foreground"', args[0]!]));
    for (const result of [ts, native]) {
      const paths = [...result.computedGeometry.values()].filter(g => g.kind === "polyline");
      expect(paths).toHaveLength(6);
      expect(result.errors.map(error => error.elementId)).toEqual(paths.slice(0, 3).map(path => path.elementId));
      expect(result.errors.every(error => error.message?.includes("#RRGGBB"))).toBe(true);
      expect(paths.slice(0, 3).map(path => result.effectiveDrawingModifierResolutions?.get(path.elementId)?.fill.value))
        .toEqual([null, null, null]);
      expect([...projectCanvasFills(result).values()].map(fill => fill.paint.color)).toEqual(
        expected[0].map(hex => ({ kind: "fixed", hex }))
      );
    }
  });

  it.each(["color_bang: 5", "color_rim: Missing"])("retains Source diagnostics for %s", async call => {
    const compiled = await compile(true, [call]);
    expect(compiled.diagnostics.some(d => d.severity === "error" && d.line > 7)).toBe(true);
  });
});

it("#2818 places an entire Group using an imported descendant's exact public point", async () => {
  const dependency = [
    "nui 1", "export module Head(x: number) {", "  namespace Internal {",
    "    point Mark = coordinate(x: x, y: 6)",
    "    line Ink = segment(start: Mark, end: (x + 10, 6))", "  }",
    "  export { anchor: Internal::Mark }", "}"
  ].join("\n");
  const rootId = documentIdFromHost("file:///2818/root.nui");
  const libraryId = documentIdFromHost("file:///2818/head.nui");
  const compile = async (origin: string) => {
    const text = [
      "nui 1", 'import "./head.nui" as lib', "namespace Whole {",
      "  line Peer = segment(start: (30, 20), end: (40, 20))",
      "  namespace Inner {", "    instance A = lib::Head(x: 5)", "    instance B = lib::Head(x: 15)", "  }",
      "  point Helper = from(source: Inner::A.anchor)", "}",
      "namespace Outside {", "  instance A = lib::Head(x: 50)", "}",
      "group WholeSet = Whole::*",
      "layout L {", `  place WholeSet(origin: ${origin}, at: (70, 70), angle: 90, mirror: true)`, "}",
      "svg S(layout: L, layers: [default])", "print P(layout: L, layers: [default], paper: a4, overlap: 0)"
    ].join("\n");
    const graph = await buildMultiDocumentImportGraph({
      root: { kind: "root-current", documentId: rootId, normalizedSource: text, sourceRevision: 7 },
      stagedAuthoredEndpoint: true,
      declarationContributors: [moduleDeclarationContributor],
      loader: { loadSavedDependency: async () => ({ status: "loaded", snapshot: {
        kind: "dependency-saved", documentId: libraryId, normalizedSource: dependency,
        savedSourceFingerprint: savedSourceFingerprintFromHost("2818-head-saved")
      } }) }
    });
    expect(graph.valid).toBe(true);
    const artifact = graph.nodes.get(rootId)!.artifact;
    return compileFormalOutputFor(compileDslDocument(text, {
      preparsed: artifact.parsed, stagedRootScalarReferenceRoles: true, sourceRevision: 7,
      assignedStatementIds: artifact.statementIdByStatementIndex,
      moduleRuntimeContext: createModuleRuntimeContext(graph,
        analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true }))
    }));
  };
  const libraryBaseline = [
    { name: "Peer", start: { x: 56, y: 45 }, end: { x: 56, y: 35 } },
    { name: "Ink", start: { x: 70, y: 70 }, end: { x: 70, y: 60 } },
    { name: "Ink", start: { x: 70, y: 60 }, end: { x: 70, y: 50 } }
  ];
  const out = [];
  for (const [label, origin, yOffset] of [
    ["helper", "Whole::Helper", 0], ["direct-A", "Whole::Inner::A.anchor", 0], ["direct-B", "Whole::Inner::B.anchor", 10],
    ["independent-outside", "Outside::A.anchor", 45]
  ] as const) {
    const doc = await compile(origin);
    expect(doc.diagnostics.filter(row => row.severity === "error")).toEqual([]);
    if (!isLastGoodDslDocument(doc)) throw new Error("expected a valid Group placement");
    const opts = buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex: doc.document.evaluationLimitIndex });
    const prepared = prepareRustEvaluation(doc.document.elements, opts);
    expect(prepared.rustEligible).toBe(true);
    const native = evaluationPayloadToResult(await bounded(rust!.request(prepared.input) as Promise<EvaluationPayload>, "#2818 evaluation"));
    const reference = evaluateElementsReference(doc.document.elements, opts);
    const expected = libraryBaseline.map(row => ({ name: row.name,
      start: { ...row.start, y: row.start.y + yOffset }, end: { ...row.end, y: row.end.y + yOffset }
    }));
    for (const evaluation of [native, reference]) {
      expect(evaluation.errors).toEqual([]);
      for (const output of [doc.document.svgOutputs[0]!, doc.document.printOutputs[0]!]) {
        const plan = buildOutputPlan({ compiledDocument: doc, evaluation, output });
        expect(plan.drawables).toMatchObject(expected);
      }
    }
    if (yOffset !== 0) continue;
    const svg = buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0]!, evaluation: native });
    const pdf = buildOutputPlan({ compiledDocument: doc, output: doc.document.printOutputs[0]!, evaluation: native });
    const svgPath = join(artifactDirectory, `group-origin-${label}.svg`);
    const pdfPath = join(artifactDirectory, `group-origin-${label}.pdf`);
    expect(await bounded(rust!.exportOutput({ path: svgPath, payload: svg.rustPayload }), "#2818 SVG")).toEqual({ exported: true });
    expect(await bounded(rust!.exportOutput({ path: pdfPath, payload: pdf.rustPayload }), "#2818 PDF")).toEqual({ exported: true });
    out.push([readFileSync(svgPath, "utf8"), parsePdf(readFileSync(pdfPath)).pages.map(page => page.ops)]);
  }
  expect(out).toHaveLength(2);
  expect(out[0]).toEqual(out[1]);
  const missing = await compile("Outside::A.missing");
  expect(missing.diagnostics.some(row => row.severity === "error")).toBe(true);
}, 30_000);

it("#2838 re-evaluates a moved root point without changing an imported public placement origin", async () => {
  const source = [
    "nui 1", 'import "./head.nui" as lib',
    "point Base = coordinate(x: 0, y: 10)",
    "point Dep = offset(from: Base, dx: 2, dy: 3)",
    "namespace Whole {", "  instance A = lib::Head()", "}", "group WholeSet = Whole::*",
    "layout L {", "  place WholeSet(origin: Whole::A.anchor, at: (70, 70)) // preserve", "}",
    "svg S(layout: L, layers: [default])", "print P(layout: L, layers: [default], paper: a4, overlap: 0)"
  ].join("\n");
  const dependency = [
    "nui 1", "export module Head() {", "  point Mark = coordinate(x: 5, y: 6)",
    "  line Ink = segment(start: Mark, end: (15, 6))", "  export { anchor: Mark }", "}"
  ].join("\n");
  const rootId = documentIdFromHost("file:///2838/root.nui");
  const libraryId = documentIdFromHost("file:///2838/head.nui");
  const compile = async (text: string, sourceRevision: number) => {
    const graph = await buildMultiDocumentImportGraph({
      root: { kind: "root-current", documentId: rootId, normalizedSource: text, sourceRevision },
      stagedAuthoredEndpoint: true,
      declarationContributors: [moduleDeclarationContributor],
      loader: { loadSavedDependency: async () => ({ status: "loaded", snapshot: {
        kind: "dependency-saved", documentId: libraryId, normalizedSource: dependency,
        savedSourceFingerprint: savedSourceFingerprintFromHost("2838-head-saved")
      } }) }
    });
    expect(graph.diagnostics).toEqual([]);
    expect(graph.valid).toBe(true);
    const artifact = graph.nodes.get(rootId)!.artifact;
    const doc = compileDslDocument(text, {
      preparsed: artifact.parsed, stagedRootScalarReferenceRoles: true, sourceRevision,
      assignedStatementIds: artifact.statementIdByStatementIndex,
      moduleRuntimeContext: createModuleRuntimeContext(graph,
        analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true }))
    });
    expect(doc.diagnostics).toEqual([]);
    if (!isLastGoodDslDocument(doc)) throw new Error("Expected a valid saved-import document");
    return doc;
  };
  const before = await compile(source, 1);
  const patch = buildModuleModelPatch({
    sourceText: source, docText: source, doc: before, diagnostics: [], bindingIssueDiagnostics: []
  }, {
    ...before.document,
    elements: before.document.elements.map(element =>
      element.type === "freePoint" && element.name === "Base" ? { ...element, y: 20 } : element
    )
  });
  expect(patch.status).toBe("ready");
  if (patch.status !== "ready") throw new Error("Expected a Base-only patch");
  expect(patch.splices).toHaveLength(1);
  const patched = applyLineSplices(source, patch.splices);
  expect(patched).toBe(source.replace("y: 10)", "y: 20)"));

  const after = await compile(patched, 2);
  for (const [compiled, y] of [[before, 10], [after, 20]] as const) {
    const doc = compileFormalOutputFor(compiled);
    if (!isLastGoodDslDocument(doc)) throw new Error("Expected valid outputs");
    const options = buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex: doc.document.evaluationLimitIndex });
    const prepared = prepareRustEvaluation(doc.document.elements, options);
    expect(prepared.rustEligible).toBe(true);
    const actual = evaluationPayloadToResult(await bounded(
      rust!.request(prepared.input) as Promise<EvaluationPayload>, "#2838 evaluation"
    ));
    expect(actual.errors).toEqual([]);
    expect(actual.geometryValueErrors ?? []).toEqual([]);
    expect([...actual.computedGeometry.values()]).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "point", name: "Base", x: 0, y }),
      expect.objectContaining({ kind: "point", name: "Dep", x: 2, y: y + 3 })
    ]));
    for (const output of [doc.document.svgOutputs[0]!, doc.document.printOutputs[0]!]) {
      expect(buildOutputPlan({ compiledDocument: doc, evaluation: actual, output }).drawables).toMatchObject([
        { name: "Ink", start: { x: 70, y: 70 }, end: { x: 80, y: 70 } }
      ]);
    }
  }
});

it("#2839 resolves sibling origins for Preview, SVG and PDF without selecting outside geometry", async () => {
  const dependency = [
    "nui 1", "export module Head(x: number) {", "  layer Ink",
    "  point Mark = coordinate(x: x, y: 6)",
    "  line Edge in Ink = segment(start: Mark, end: (x + 10, 6))",
    "  export { anchor: Mark }", "}"
  ].join("\n");
  const declarations = [
    "nui 1", 'import "./head.nui" as lib', "layer Ink",
    "point P = coordinate(x: 2, y: 3)",
    "line Decoy in Ink = segment(start: (1000, 1000), end: (2000, 2000))",
    "instance A = lib::Head(x: 5)",
    "namespace G {", "  point P = coordinate(x: 3, y: 4)", "  instance A = lib::Head(x: 10)", "}",
    "namespace Other {", "  point P = coordinate(x: 99, y: 98)", "  instance A = lib::Head(x: 50)", "}"
  ].join("\n");
  const rootId = documentIdFromHost("file:///2839/root.nui");
  const libraryId = documentIdFromHost("file:///2839/head.nui");
  const compile = async (text: string, sourceRevision: number) => {
    const graph = await buildMultiDocumentImportGraph({
      root: { kind: "root-current", documentId: rootId, normalizedSource: text, sourceRevision },
      stagedAuthoredEndpoint: true,
      declarationContributors: [moduleDeclarationContributor],
      loader: { loadSavedDependency: async () => ({ status: "loaded", snapshot: {
        kind: "dependency-saved", documentId: libraryId, normalizedSource: dependency,
        savedSourceFingerprint: savedSourceFingerprintFromHost("2839-head-saved")
      } }) }
    });
    expect(graph.diagnostics).toEqual([]);
    const artifact = graph.nodes.get(rootId)!.artifact;
    const doc = compileFormalOutputFor(compileDslDocument(text, {
      preparsed: artifact.parsed, stagedRootScalarReferenceRoles: true, sourceRevision,
      assignedStatementIds: artifact.statementIdByStatementIndex,
      moduleRuntimeContext: createModuleRuntimeContext(graph,
        analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true }))
    }));
    expect(doc.diagnostics).toEqual([]);
    if (!isLastGoodDslDocument(doc)) throw new Error("Expected a saved-import output document");
    return doc;
  };
  const textFor = (decls: string, target: string, origin?: string) => [
    decls, "layout L {",
    `  place ${target}(${origin ? `origin: ${origin}, ` : ""}at: (70, 80), angle: 90, mirror: true, scale: 2) // retain`,
    "}", "svg S(layout: L, layers: [all Ink])", "print Pout(layout: L, layers: [all Ink], paper: a4, overlap: 0)"
  ].join("\n");
  const evaluate: NonNullable<Parameters<typeof evaluateOutputPlan>[0]["evaluate"]> = async (elements, options) => {
    const prepared = prepareRustEvaluation(elements, options);
    expect(prepared.rustEligible).toBe(true);
    return evaluationPayloadToResult(await bounded(
      rust!.request(prepared.input) as Promise<EvaluationPayload>, "#2839 evaluation"
    ));
  };
  for (const [label, decls, target, origin, x, startY, pdfStart] of [
    ["root", declarations, "A", "P", 64, 74, [181.417, 209.764]],
    ["nested", declarations, "G::A", "G::P", 66, 66, [187.087, 187.087]],
    ["root-moved", declarations.replace("x: 2, y: 3", "x: 3, y: 1"), "A", "P", 60, 76, null]
  ] as const) {
    const text = textFor(decls, target, origin);
    const doc = await compile(text, label === "root-moved" ? 2 : 1);
    for (const output of [doc.document.svgOutputs[0]!, doc.document.printOutputs[0]!]) {
      const plan = await evaluateOutputPlan({ compiledDocument: doc, output, evaluate });
      expect(plan.drawables).toMatchObject([
        { name: "Edge", start: { x, y: startY }, end: { x, y: startY - 20 } }
      ]);
      const [projection] = projectOutputPlaces({ compiledDocument: doc, plan });
      expect(projection?.transformedOrigin).toEqual({ x: 70, y: 80 });
      const declaration = text.indexOf(label === "nested" ? "point P = coordinate(x: 3, y: 4)" : "point P =") + "point ".length;
      expect(projection?.authored.origin?.targetRange).toEqual({ from: declaration, to: declaration + 1 });
      const proof = beginOutputPreviewPlaceDrag({
        projection: projection!, normalizedSource: text, currentSourceRevision: projection!.sourceRevision,
        documentVersion: 7, plan
      });
      expect(proof).not.toBeNull();
      expect(outputPreviewPlacePreviewSourceFor(proof!, { x: 70, y: 90 })).toBe(text.replace("at: (70, 80)", "at: (70, 90)"));
      if (!pdfStart) continue;
      const path = join(artifactDirectory, `sibling-origin-${label}.${plan.kind === "svg" ? "svg" : "pdf"}`);
      expect(await bounded(rust!.exportOutput({ path, payload: plan.rustPayload }), "#2839 export")).toEqual({ exported: true });
      if (plan.kind === "svg") {
        expect([...readFileSync(path, "utf8").matchAll(/<path d="([^"]+)"/g)].map(match => match[1]))
          .toEqual(["M 0.132 0.132 L 0.132 20.132"]);
      } else {
        const ops = parsePdf(readFileSync(path)).pages[0]!.ops;
        expect(ops.filter(op => op.op === "m" || op.op === "l")).toEqual(expect.arrayContaining([
          { op: "m", args: [...pdfStart] },
          { op: "l", args: [pdfStart[0], Number((pdfStart[1] - 20 * 72 / 25.4).toFixed(3))] }
        ]));
      }
    }
  }

  const failingPoint = declarations.replace("point P = coordinate(x: 2, y: 3)", [
    "line H = segment(start: (0, 0), end: (10, 0))",
    "line Parallel = segment(start: (0, 1), end: (10, 1))",
    "point P = intersection(line1: H, line2: Parallel)"
  ].join("\n"));
  const needed = await compile(textFor(failingPoint, "A", "P"), 1);
  await expect(evaluateOutputPlan({ compiledDocument: needed, output: needed.document.svgOutputs[0]!, evaluate }))
    .rejects.toThrow(/Output evaluation failed: P/);
  const unrelated = await compile(textFor(failingPoint, "A"), 1);
  const plan = await evaluateOutputPlan({ compiledDocument: unrelated, output: unrelated.document.svgOutputs[0]!, evaluate });
  expect(plan.drawables.map(drawable => drawable.name)).toEqual(["Edge"]);
});

describe("#2853 imported paint activation preserves the scoped geometry timeline", () => {
  it.each([
    { name: "existing placed Module", probe: null, placed: false, showInk: true, primary: false },
    { name: "unused mixed value in an unplaced instance", probe: "B#x - S.box", placed: false, showInk: true, primary: false },
    { name: "geometry-only control", probe: "B#x", placed: false, showInk: true, primary: false },
    { name: "record-only control", probe: "S.box", placed: false, showInk: true, primary: false },
    { name: "used mixed value in a directly placed instance", probe: "B#x - S.box", placed: true, showInk: true, primary: true },
    { name: "genuinely inactive branch", probe: "B#x - S.box", placed: false, showInk: false, primary: false },
    { name: "paint and a forward geometry controller", probe: "B#x - S.box", placed: false, showInk: true, primary: false, forward: true },
    { name: "genuine geometry failure", probe: "B#x - S.box", placed: false, showInk: true, primary: false, invalid: true }
  ])("$name", async ({ probe, placed, showInk, primary, forward, invalid }) => {
    const root = [
      "nui 1", 'import "./parts.nui" as lib',
      probe && "const S: lib::Sizes = lib::Sizes()",
      primary ? 'instance Panel = lib::Ink(first: "#445566", second: "#aabbcc")' :
        'instance Panel = lib::Ink(second: "#aabbcc")',
      probe && "point Far = coordinate(x: 20, y: 10)",
      probe && "instance Spare = lib::Extra(S: S, B: Far)",
      invalid && "instance Fault = lib::Invalid()",
      ...(forward ? [
        "const useFuture: boolean = Far#x > 0",
        "const span: number = if (useFuture) { Producer#length } else { 0 }",
        "line Witness = segment(start: (0, 0), end: (span, 1))",
        "line Producer = segment(start: (0, 0), end: (7, 0))"
      ] : []),
      "layout Layout {", "  place Panel(at: (10, 10))", placed && "  place Spare(at: (30, 20))",
      invalid && "  place Fault(at: (30, 20))", "}",
      "svg Vector(layout: Layout, layers: [default])",
      "print Paper(layout: Layout, layers: [default], paper: a4, overlap: 0)"
    ].filter(Boolean).join("\n");
    const dependency = [
      "nui 1", "export record Sizes(", "  box: number = 2,", ")",
      "export module Ink(first: string? = none, second: string? = none, d: number = 1) {",
      "  style Fill {", "    fill: first ?? second,", "  }",
      `  point Gate = coordinate(x: ${showInk ? 5 : -5}, y: 2)`,
      "  const GateOpen: boolean = Gate#x > 0", "  const dy: number = d + 2",
      "  if (GateOpen) {", "    const Y: number = dy + 2",
      "    line A[Fill] = segment(start: (0, Y), end: (10, Y))",
      "    line B = segment(start: (5, 0), end: (5, 10))", "  }",
      "  line Static = segment(start: (0, 1), end: (1, 1))", "}",
      "export module Extra(S: Sizes, B: point) {",
      `  const probe: number = ${probe ?? "0"}`,
      placed ? "  point Mark = coordinate(x: probe, y: 0)" : "  point Mark = from(source: B)",
      placed ? "  line ExtraInk = segment(start: Mark, end: (18, 2))" : "", "}",
      ...(invalid ? [
        "export module Invalid() {",
        "  line Flat = segment(start: (0, 1), end: (1, 1))",
        "  line Parallel = segment(start: (0, 2), end: (1, 2))",
        "  point Broken = intersection(line1: Flat, line2: Parallel)",
        "  line NeedsBroken = segment(start: Broken, end: (3, 2))", "}"
      ] : [])
    ].join("\n");
    const rootId = documentIdFromHost("file:///2853/root.nui");
    const dependencyId = documentIdFromHost("file:///2853/parts.nui");
    const graph = await buildMultiDocumentImportGraph({
      root: { kind: "root-current", documentId: rootId, normalizedSource: root, sourceRevision: 7 },
      stagedAuthoredEndpoint: true,
      declarationContributors: [moduleDeclarationContributor],
      loader: { loadSavedDependency: async () => ({
        status: "loaded", snapshot: {
          kind: "dependency-saved", documentId: dependencyId, normalizedSource: dependency,
          savedSourceFingerprint: savedSourceFingerprintFromHost(dependency)
        }
      }) }
    });
    expect(graph.valid).toBe(true);
    const artifact = graph.nodes.get(rootId)!.artifact;
    const semantics = analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true });
    expect(semantics.diagnostics).toEqual([]);
    const canvas = compileDslDocument(root, {
      preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex, sourceRevision: 7,
      stagedRootScalarReferenceRoles: true, moduleRuntimeContext: createModuleRuntimeContext(graph, semantics)
    });
    const formal = compileFormalOutputFor(canvas);
    const panelLines = [
      ...(showInk ? [
        { name: "A", start: { x: 10, y: 15 }, end: { x: 20, y: 15 } },
        { name: "B", start: { x: 15, y: 10 }, end: { x: 15, y: 20 } }
      ] : []),
      { name: "Static", start: { x: 10, y: 11 }, end: { x: 11, y: 11 } },
      ...(placed ? [{ name: "ExtraInk", start: { x: 48, y: 20 }, end: { x: 48, y: 22 } }] : [])
    ];
    for (const [purpose, compiled] of [["Canvas", canvas], ["formal output", formal]] as const) {
      expect(compiled.diagnostics).toEqual([]);
      if (!isLastGoodDslDocument(compiled)) throw new Error("expected a valid #2853 document");
      const options = buildEvaluationOptions({
        compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex
      });
      const prepared = prepareRustEvaluation(compiled.document.elements, options);
      expect(prepared.rustEligible).toBe(true);
      const native = evaluationPayloadToResult(await bounded(
        rust!.request(prepared.input) as Promise<EvaluationPayload>, `#2853 ${purpose}`
      ));
      const reference = evaluateElementsReference(compiled.document.elements, options);
      for (const evaluation of [native, reference]) {
        if (invalid) {
          expect(evaluation.errors).toEqual(expect.arrayContaining([
            expect.objectContaining({ elementName: "Broken" })
          ]));
        } else {
          expect(evaluation.errors).toEqual([]);
          expect(evaluation.geometryValueErrors ?? []).toEqual([]);
        }
        const geometry = [...evaluation.computedGeometry.values()];
        const a = geometry.find((item) => item.name === "A");
        if (showInk) {
          expect(a).toMatchObject({ kind: "line", start: { x: 0, y: 5 }, end: { x: 10, y: 5 } });
          expect(evaluation.effectiveDrawingModifierResolutions?.get(a!.elementId)?.fill.value)
            .toEqual({ kind: "fixed", hex: primary ? "#445566" : "#aabbcc" });
        } else {
          expect(a).toBeUndefined();
          expect(geometry.find((item) => item.name === "B")).toBeUndefined();
        }
        if (probe) {
          expect(geometry.find((item) => item.name === "Mark")).toMatchObject(
            placed ? { kind: "point", x: 18, y: 0 } : { kind: "point", x: 20, y: 10 }
          );
        }
        if (forward) {
          expect(geometry.find((item) => item.name === "Witness")).toMatchObject({ kind: "line", end: { x: 7, y: 1 } });
        }
        if (purpose === "Canvas") continue;
        for (const output of [compiled.document.svgOutputs[0]!, compiled.document.printOutputs[0]!]) {
          if (invalid) {
            expect(() => buildOutputPlan({ compiledDocument: compiled, evaluation, output }))
              .toThrow(/Output evaluation failed: .*Broken/);
          } else {
            const plan = buildOutputPlan({ compiledDocument: compiled, evaluation, output });
            expect(plan.drawables).toMatchObject(panelLines);
          }
        }
      }
    }
  });
});

it("#2830 renders only drawable consumers of immutable from values in a saved Module", async () => {
  const dependency = [
    "nui 1",
    "export module Part(x: number) {",
    "  layer Draft",
    "  layer Ink",
    "  namespace Detail {",
    "    line Edge in Draft = segment(start: (x, 5), end: (x + 10, 5))",
    "    const Early: point = from(source: Edge#start)",
    "    point Marked in Draft = from(source: Early)",
    "    move Edge(from: (0, 0), to: (3, 4))",
    "    reverse Edge()",
    "    const Later: point = from(source: Edge#start)",
    "    line Stitch in Ink = segment(start: Early, end: Later)",
    "    arc Bend in Draft = arc(center: (x, 20), radius: 5, start: 0, end: 90, direction: @counterclockwise)",
    "    const RoundValue: path = from(source: Bend)",
    "    path Round in Ink = from(source: RoundValue)",
    "    line Border in Draft = polyline(points: [(x, 40), (x + 3, 40), (x + 3, 44)], closed: true)",
    "    const ClosedValue: path = from(source: Border)",
    "    path Closed in Ink = from(source: ClosedValue)",
    "  }",
    "  export { anchor: Detail::Marked, curve: Detail::Round }",
    "}"
  ].join("\n");
  const text = [
    "nui 1", 'import "./part.nui" as lib', "layer Probe",
    "namespace Pieces {",
    "  instance A = lib::Part(x: 20)", "  instance B = lib::Part(x: 60)",
    "  const PublicPoint: point = from(source: A.anchor)",
    "  const PublicPath: path = from(source: B.curve)",
    "  line ExternalStitch in Probe = segment(start: PublicPoint, end: (20, 12))",
    "  path ExternalRound in Probe = from(source: PublicPath)",
    "}",
    "group PiecesSet = Pieces::*",
    "layout L {", "  place PiecesSet(at: (0, 0))", "}",
    "svg S(layout: L, layers: [all Ink])", "print P(layout: L, layers: [all Ink], paper: a4, overlap: 0)"
  ].join("\n");
  const rootId = documentIdFromHost("file:///2830/root.nui");
  const libraryId = documentIdFromHost("file:///2830/part.nui");
  const graph = await buildMultiDocumentImportGraph({
    root: { kind: "root-current", documentId: rootId, normalizedSource: text, sourceRevision: 3 },
    stagedAuthoredEndpoint: true,
    declarationContributors: [moduleDeclarationContributor],
    loader: { loadSavedDependency: async () => ({ status: "loaded", snapshot: {
      kind: "dependency-saved", documentId: libraryId, normalizedSource: dependency,
      savedSourceFingerprint: savedSourceFingerprintFromHost("2830-saved")
    } }) }
  });
  expect(graph.diagnostics).toEqual([]);
  const root = graph.nodes.get(rootId)!.artifact;
  const doc = compileDslDocument(text, {
    preparsed: root.parsed, stagedRootScalarReferenceRoles: true, sourceRevision: 3,
    assignedStatementIds: root.statementIdByStatementIndex,
    moduleRuntimeContext: createModuleRuntimeContext(graph,
      analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true }))
  });
  expect(doc.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(doc)) throw new Error("Expected valid saved-import document");
  const formal = compileFormalOutputFor(doc);
  expect(formal.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(formal)) throw new Error("Expected a valid formal output document");
  const options = buildEvaluationOptions({ compiledDocument: formal, evaluationLimitIndex: formal.document.evaluationLimitIndex });
  const prepared = prepareRustEvaluation(formal.document.elements, options);
  expect(prepared.rustEligible).toBe(true);
  const ts = evaluateElementsReference(formal.document.elements, options);
  const native = evaluationPayloadToResult(await bounded(rust!.request(prepared.input) as Promise<EvaluationPayload>, "#2830 evaluation"));
  expect(formal.geometryValueProgram).toHaveLength(10);
  // Neither of the element surfaces that feed Canvas (authored/runtime
  // elements and computed drawable IDs) gain an entry for a const.
  const originals = ["Edge", "Bend", "Border", "Marked"];
  const consumers = ["Stitch", "Round", "Closed"];
  const expected = [...originals, ...consumers, ...originals, ...consumers, "ExternalStitch", "ExternalRound"].sort();
  expect(formal.document.elements.filter(element => !["group", "moduleInstance"].includes(element.type))
    .map(element => element.name).sort()).toEqual(expected);
  for (const evaluation of [ts, native]) {
    expect(evaluation.errors).toEqual([]);
    expect(evaluation.geometryValueErrors ?? []).toEqual([]);
    const geometry = [...evaluation.computedGeometry.values()];
    expect(geometry.map(row => row.name).sort()).toEqual(expected);
    const byName = (name: string) => geometry.filter(row => row.name === name);
    expect(byName("Marked")).toMatchObject([20, 60].map(x => ({ kind: "point", x, y: 5 })));
    expect(byName("Stitch")).toMatchObject([20, 60].map(x =>
      ({ kind: "line", start: { x, y: 5 }, end: { x: x + 13, y: 9 } })));
    expect(byName("ExternalStitch")).toMatchObject([{ kind: "line", start: { x: 20, y: 5 }, end: { x: 20, y: 12 } }]);
    expect(byName("ExternalRound")).toMatchObject([{ kind: "arcLine", start: { x: 65, y: 20 }, end: { x: 60, y: 25 } }]);
    expect(byName("Round")).toMatchObject([20, 60].map(x =>
      ({ kind: "arcLine", start: { x: x + 5, y: 20 }, end: { x, y: 25 }, radius: 5 })));
    expect(byName("Closed")).toMatchObject([20, 60].map(x => ({
      kind: "polyline", closed: true, segments: [
        { start: { x, y: 40 }, end: { x: x + 3, y: 40 } },
        { start: { x: x + 3, y: 40 }, end: { x: x + 3, y: 44 } },
        { start: { x: x + 3, y: 44 }, end: { x, y: 40 } }
      ]
    })));
    for (const output of [formal.document.svgOutputs[0]!, formal.document.printOutputs[0]!]) {
      const plan = buildOutputPlan({ compiledDocument: formal, output, evaluation });
      expect(plan.drawables.map(row => row.name).sort()).toEqual([...consumers, ...consumers].sort());
      if (evaluation !== native) continue;
      const path = join(artifactDirectory, `immutable-from.${plan.kind === "svg" ? "svg" : "pdf"}`);
      expect(await bounded(rust!.exportOutput({ path, payload: plan.rustPayload }), "#2830 export")).toEqual({ exported: true });
      if (plan.kind === "svg") {
        const svg = new DOMParser().parseFromString(readFileSync(path, "utf8"), "image/svg+xml");
        const paths = [...svg.querySelectorAll("path")].map(row => row.getAttribute("d"));
        expect(paths).toHaveLength(6);
        expect(paths.filter(row => row?.includes("A "))).toHaveLength(2);
        expect(paths.filter(row => row?.endsWith("Z"))).toHaveLength(2);
      } else {
        const [page] = parsePdf(readFileSync(path)).pages;
        expect(page?.ops.filter(row => row.op === "c")).toHaveLength(2);
        expect(page?.ops.filter(row => row.op === "S")).toHaveLength(6);
      }
    }
  }
});
