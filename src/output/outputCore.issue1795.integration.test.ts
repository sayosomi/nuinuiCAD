import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { accessSync, constants, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import { parsePdf } from "../../test/pdfArtifactInspector";
import type { EvaluationPayload } from "../geometry/evaluationPayload";
import { evaluatePreparedRust, prepareRustEvaluation } from "../geometry/rustEvaluationRunner";
import { evaluateOutputPlan } from "./outputCore";

const fixture = readFileSync("test/fixtures/issue-1795/combining-labels.nui", "utf8");
const retain = process.env.ISSUE1795_ARTIFACTS;
const sha256 = (v: string | Buffer) => createHash("sha256").update(v).digest("hex");
let artifacts: string;
let binary: string;
const exchange = (frame: Record<string, unknown>) => {
  const stdout = execFileSync(binary, [], {
    input: JSON.stringify({ id: 1, ...frame }) + "\n", encoding: "utf8", timeout: 10_000, maxBuffer: 4 * 1024 * 1024
  });
  const res = JSON.parse(stdout) as { id: number; payload?: unknown; error?: string };
  expect(res.id).toBe(1);
  return res;
};

const artifactsFor = async (id: string, label: string, tiled = true) => {
  const input = fixture.replace('"FIXTURE"', JSON.stringify(label));
  const source = tiled ? input : input.replace(/^ {2}place PatternGeometry\(at: \(260, 70\).*\n/m, "");
  const compiled = compileFreshCanonicalText(source);
  expect(compiled.status).not.toBe("fatal");
  expect(compiled.diagnostics).toEqual([]);
  const { doc } = compiled;
  const evaluate = async (...[elements, options]: Parameters<NonNullable<Parameters<typeof evaluateOutputPlan>[0]["evaluate"]>>) => {
    const prepared = prepareRustEvaluation(elements, options);
    expect(prepared.rustEligible).toBe(true);
    const result = await evaluatePreparedRust(prepared, async frame => {
      const res = exchange({ input: frame });
      expect(res.error).toBeUndefined();
      return res.payload as EvaluationPayload;
    });
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors ?? []).toEqual([]);
    return result;
  };
  const svg = await evaluateOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0]!, evaluate });
  const print = await evaluateOutputPlan({ compiledDocument: doc, output: doc.document.printOutputs[0]!, evaluate });
  expect(svg.drawables).toEqual(print.drawables);
  const svgPath = join(artifacts, id + ".svg");
  const path = join(artifacts, id + ".pdf");
  expect(exchange({ exportOutput: { path: svgPath, payload: svg.rustPayload } }).payload).toEqual({ exported: true });
  const svgBytes = readFileSync(svgPath);
  const dom = new DOMParser().parseFromString(svgBytes.toString("utf8"), "image/svg+xml");
  expect(dom.querySelector("parsererror")).toBeNull();
  if (!label.includes("\n")) {
    expect([...dom.querySelectorAll("text")].map(node => node.textContent)).toEqual(tiled ? [label, label] : [label]);
  } else {
    expect(dom.querySelectorAll("text")).toHaveLength(tiled ? 2 : 1);
    for (const text of dom.querySelectorAll("text")) {
      expect(text.textContent).toBe(label.replaceAll("\n", ""));
    }
  }
  if (retain) writeFileSync(join(artifacts, id + ".json"), JSON.stringify({ sourceSha256: sha256(source), svgSha256: sha256(svgBytes), plan: print }, null, 2));
  return { path, plan: print };
};

const pair = (hex: string, adjustment: number) => ["<" + hex + ">", adjustment];
const success = [
  ["acute", "e\u0301B", "éB", "00E9", 380, 6.2],
  ["grave", "e\u0300B", "èB", "00E8", 380, 6.2],
  ["diaeresis", "e\u0308B", "ëB", "00EB", 380, 6.2],
  ["hiragana-voiced", "か\u3099B", "がB", "304C", 0, 10],
  ["hiragana-semi", "は\u309AB", "ぱB", "3071", 0, 10],
  ["katakana-voiced", "カ\u3099B", "ガB", "30AC", 0, 10],
  ["katakana-semi", "ハ\u309AB", "パB", "30D1", 0, 10]
] as const;
const near = (actual: number, expected: number, tolerance = 0.001) =>
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);
const pt = 72 / 25.4;
const cos30 = Math.sqrt(3) / 2;

describe("PDF-only canonical composition (#1795)", () => {
  beforeAll(() => {
    artifacts = retain ? resolve(retain) : mkdtempSync(join(tmpdir(), "nuinui-1795-"));
    mkdirSync(artifacts, { recursive: true });
    const snapshot = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof snapshot !== "string" || !isAbsolute(snapshot) || !statSync(snapshot).isFile()) {
      throw new Error("#1795 requires the provisioned Rust stdio snapshot executable");
    }
    accessSync(snapshot, constants.X_OK);
    binary = snapshot;
  }, 130_000);
  afterAll(() => {
    if (artifacts && !retain) rmSync(artifacts, { recursive: true, force: true });
  });

  it.each(success)("%s composes in real PDF, not the plan or SVG", async (id, raw, _normalized, hex, adjustment, advance) => {
    const { path, plan } = await artifactsFor(id, raw);
    const texts = plan.drawables.filter(d => d.kind === "text");
    expect(texts.map(d => d.text)).toEqual([raw, raw]);
    expect(texts.map(d => d.lineAdvancesMm)).toEqual([[[advance, 0, 6.2]], [[advance * 2, 0, 12.4]]]);
    expect(texts.map(d => d.lineWidthsMm)).toEqual([[advance + 6.2], [(advance + 6.2) * 2]]);
    expect(texts.map(d => [d.rotationDeg, d.mirrorX, d.fontSizeMm])).toEqual([[0, false, 10], [30, true, 20]]);
    const result = exchange({ exportOutput: { path, payload: plan.rustPayload } });
    expect(result.error).toBeUndefined();
    const pdf = parsePdf(readFileSync(path));
    expect(pdf.pages).toHaveLength(2);
    expect([...pdf.objects.values()].join("\n")).toContain("/BaseFont /HeiseiKakuGo-W5 /Encoding /UniJIS-UCS2-H");
    for (const [pageIndex, page] of pdf.pages.entries()) {
      const expected = [...pair(hex, adjustment), ...pair("0042", 380)];
      const matches = page.ops.flatMap((op, index) => op.op === "TJ" &&
        JSON.stringify(op.args[0]) === JSON.stringify(expected)
        ? [{ matrix: page.ops[index - 1]!, font: page.ops.slice(0, index).reverse().find(op => op.op === "Tf")! }]
        : []);
      expect(matches).toHaveLength(2);
      const originX = [-10, 180][pageIndex]!;
      const matrices = [
        [1, 0, 0, 1, (28 - originX) * pt, (30 + 80 - 8 + 10) * pt],
        [-cos30, -0.5, -0.5, cos30, (260 - 16*cos30 - 80 + 8 - originX) * pt, (70 - 8 + 160*cos30 - 16*cos30 + 10) * pt]
      ];
      for (const [ix, match] of matches.entries()) {
        expect(match.matrix.op).toBe("Tm");
        match.matrix.args.forEach((v, j) => near(Number(v), matrices[ix]![j]!));
        near(Number(match.font.args[1]), (ix + 1) * 10 * pt);
      }
      expect(page.ops.some(op => op.op === "W")).toBe(true);
      expect(page.ops.some(op => op.op === "TJ" && JSON.stringify(op.args[0]) === JSON.stringify(pair("0031", 380)))).toBe(true);
    }
  }, 30_000);

  it.each(success)("%s single-page PDF matches its precomposed control", async (id, raw, normalized) => {
    const control = await artifactsFor(id + "-composed", normalized, false);
    const raster = await artifactsFor(id + "-raw-single", raw, false);
    expect(exchange({ exportOutput: { path: control.path, payload: control.plan.rustPayload } }).error).toBeUndefined();
    expect(exchange({ exportOutput: { path: raster.path, payload: raster.plan.rustPayload } }).error).toBeUndefined();
    expect(sha256(readFileSync(raster.path))).toBe(sha256(readFileSync(control.path)));
  });

  it.each([
    ["lone-acute", "\u0301", ["0301"], [1000]],
    ["noncomposable", "x\u0301", ["0078", "0301"], [380, 1000]],
    ["no-partial", "e\u0301\u0308", ["0065", "0301", "0308"], [380, 1000, 1000]],
    ["no-unmapped-composite", "d\u0307", ["0064", "0307"], [380, 1000]],
    ["lone-angstrom", "\u212B", ["212B"], [380]],
    ["halfwidth-no-compatibility", "\uFF76\uFF9E", ["FF76", "FF9E"], [0, 0]],
    ["plain", "日本AB", ["65E5", "672C", "0041", "0042"], [0, 0, 380, 380]]
  ] as const)("preserves existing encoding for %s", async (id, raw, hex, adjustments) => {
    const { path, plan } = await artifactsFor(id, raw, false);
    expect(exchange({ exportOutput: { path, payload: plan.rustPayload } }).error).toBeUndefined();
    const ops = parsePdf(readFileSync(path)).pages[0]!.ops;
    expect(ops.filter(op => op.op === "TJ").map(op => op.args[0])).toContainEqual(hex.flatMap((s, i) => pair(s, adjustments[i]!)));
  });

  it.each([
    ["uncomposable-kana", "x\u3099", "3099"], ["lone-voicing", "\u3099", "3099"],
    ["lone-semi", "\u309A", "309A"], ["unassigned", "\u0378", "0378"],
    ["euro", "€", "20AC"], ["arabic", "ا", "0627"], ["emoji", "😀", "1F600"]
  ] as const)("rejects %s without overwriting or leaving a partial file", async (id, raw, code) => {
    const { path, plan } = await artifactsFor(id, raw, false);
    const sentinel = Buffer.from("protected destination:" + id);
    writeFileSync(path, sentinel);
    for (const destination of [path, path + ".new.pdf"]) {
      expect(exchange({ exportOutput: { path: destination, payload: plan.rustPayload } }).error)
        .toBe(`PDF text character U+${code} is not ${code.length > 4 ? "representable by" : "mapped by"} /UniJIS-UCS2-H`);
    }
    expect(readFileSync(path)).toEqual(sentinel);
    expect(existsSync(path + ".new.pdf")).toBe(false);
  });

  it("composes whole eligible runs without crossing a line or dropping empty rows", async () => {
    const raw = "e\u0301B か\u3099B\n\neB\n\u0301";
    const { path, plan } = await artifactsFor("mixed-rows", raw, false);
    expect(exchange({ exportOutput: { path, payload: plan.rustPayload } }).error).toBeUndefined();
    const lines = parsePdf(readFileSync(path)).pages[0]!.ops.filter(op => op.op === "TJ").map(op => op.args[0]);
    expect(lines.slice(0, 4)).toEqual([
      [...pair("00E9", 380), ...pair("0042", 380), ...pair("0020", 380), ...pair("304C", 0), ...pair("0042", 380)],
      [],
      [...pair("0065", 380), ...pair("0042", 380)],
      pair("0301", 1000)
    ]);
  });
});
