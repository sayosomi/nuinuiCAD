import { spawn } from "node:child_process";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { accessSync, constants, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { compileFormalOutputFor, compileFreshCanonicalText, isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { evaluateElementsReference } from "../geometry/evaluationEngine";
import { evaluationPayloadToResult, type EvaluationPayload } from "../geometry/evaluationPayload";
import { prepareRustEvaluation } from "../geometry/rustEvaluationRunner";
import { RustEvaluationProcess } from "../node/rustEvaluationProcess";
import type { EvaluationResult } from "../types/geometry";
import { PX_TO_MM, buildOutputPlan, type OutputPlan } from "./outputCore";
import { parsePdf } from "../../test/pdfArtifactInspector";

import exampleOutput from "../../test/fixtures/issue-1760/output.nui?raw";

const source = [
  "nui 1",
  "group Placed {",
  "  line Base = segment(start: (0, 0), end: (100, 0))",
  "  line Preview = mirrorCopy(axis1: (0, 0), axis2: (0, 100), baseLines: [Base])",
  "}",
  "layout L {",
  "  place Placed(at: (0, 0))",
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
    expect(formal.document.elements.map(element => element.name)).toEqual(["Placed", "Base"]);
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
