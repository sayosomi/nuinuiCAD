import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import { evaluateElementsReferencePayload } from "../geometry/evaluationEngine";
import type { EvaluationPayload } from "../geometry/evaluationPayload";
import { evaluatePreparedRust, prepareRustEvaluation } from "../geometry/rustEvaluationRunner";
import { RustEvaluationProcess } from "../node/rustEvaluationProcess";
import { parsePdf } from "../../test/pdfArtifactInspector";
import { evaluateOutputPlan, outputDrawableBounds, type OutputPlan, type OutputText } from "./outputCore";

const fixture = readFileSync("test/fixtures/issue-1780/label-angle.nui", "utf8");
const frozen = readFileSync("test/fixtures/issue-1770/label-layout.nui", "utf8");
const width = [4.96, 8] as const;
const baselines = [-3.2, -8] as const;
const ascent = 3.2;
const descent = 0.8;
const mmToPt = 72 / 25.4;
type Point = { x: number; y: number };
type Case = { name: string; theta: number; phi: number; scale: number; mirror: false | true | "both" };
const cases: Case[] = [
  { name: "none", theta: 0, phi: 0, scale: 1, mirror: false },
  { name: "right", theta: 90, phi: 90, scale: 2, mirror: false },
  { name: "right-reflected", theta: 90, phi: 90, scale: 2, mirror: true },
  { name: "oblique", theta: 30, phi: 45, scale: 2, mirror: false },
  { name: "oblique-reflected", theta: 30, phi: 45, scale: 2, mirror: true },
  { name: "oblique-both", theta: 30, phi: 45, scale: 2, mirror: "both" },
  { name: "negative", theta: -30, phi: 0, scale: 1, mirror: false },
  { name: "half", theta: 180, phi: 0, scale: 1, mirror: false }
];
const rotate = (x: number, y: number, degrees: number): Point => {
  const a = Math.PI * degrees / 180;
  return { x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a) };
};
const expectedPoint = (x: number, y: number, variant: Case): Point => {
  const q = rotate(x, y, variant.theta);
  // A=(7,6), O=(2,3), B=(40,226). Use authored transforms, never the plan.
  const r = rotate((q.x + 5) * (variant.mirror === true ? -1 : 1), q.y + 3, variant.phi);
  return { x: 40 + variant.scale * r.x, y: 226 + variant.scale * r.y };
};
const near = (actual: number, expected: number, tolerance = 1e-6) => {
  expect(Number.isFinite(actual)).toBe(true);
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);
};
const checkPoint = (actual: Point, expected: Point, tolerance?: number) => {
  near(actual.x, expected.x, tolerance);
  near(actual.y, expected.y, tolerance);
};
const sourceFor = (variant: Case) =>
  fixture
    .replace("size: 4, angleDeg: 30)\n}\n\nlayout Ordinary", `size: 4, angleDeg: ${variant.theta})\n}\n\nlayout Ordinary`)
    .replace("at: (40, 226), scale: 2, angle: 45, mirror: false", `at: (40, 226), scale: ${variant.scale}, angle: ${variant.phi}, mirror: ${variant.mirror}`);
const compile = (source: string) => {
  const result = compileFreshCanonicalText(source);
  expect(result.diagnostics).toEqual([]);
  if (!result.doc) throw new Error("Expected compiled label document");
  return result.doc;
};

describe("#1780 real label-angle output", () => {
  let rust: RustEvaluationProcess;
  let artifacts: string;
  let ownsArtifacts: boolean;

  beforeAll(() => {
    const selected = process.env.ISSUE1780_ARTIFACTS?.trim();
    ownsArtifacts = !selected;
    artifacts = selected ? resolve(selected) : mkdtempSync(join(tmpdir(), "nuinui-1780-"));
    mkdirSync(artifacts, { recursive: true });
    execFileSync("cargo", ["build", "--quiet", "--manifest-path", "rust-evaluator/Cargo.toml", "--bin", "evaluation_stdio"], {
      timeout: 120_000, stdio: "inherit"
    });
    rust = new RustEvaluationProcess(resolve(
      process.env.CARGO_TARGET_DIR ?? "rust-evaluator/target",
      "debug", process.platform === "win32" ? "evaluation_stdio.exe" : "evaluation_stdio"
    ));
  }, 130_000);

  afterAll(() => {
    rust?.dispose();
    if (artifacts && ownsArtifacts) rmSync(artifacts, { recursive: true, force: true });
  });

  const planFor = (
    compiledDocument: ReturnType<typeof compile>,
    kind: "svg" | "print",
    options: { reference?: boolean; outputName?: string } = {}
  ) => {
    const list = kind === "svg" ? compiledDocument.document.svgOutputs : compiledDocument.document.printOutputs;
    const output = options.outputName ? list.find(entry => entry.name === options.outputName) : list[0];
    if (!output) throw new Error(`Missing ${kind} output`);
    return evaluateOutputPlan({
      compiledDocument, output,
      evaluate: async (elements, evaluationOptions) => {
        const prepared = prepareRustEvaluation(elements, evaluationOptions);
        expect(prepared.rustEligible).toBe(true);
        const result = await evaluatePreparedRust(prepared, input =>
          options.reference ? Promise.resolve(evaluateElementsReferencePayload(elements, evaluationOptions)) :
            rust.request(input) as Promise<EvaluationPayload>
        );
        expect(result.errors).toEqual([]);
        return result;
      }
    });
  };
  const artifact = async (name: string, plan: OutputPlan) => {
    const path = join(artifacts, name);
    expect(await rust.exportOutput({ path, payload: plan.rustPayload })).toEqual({ exported: true });
    return readFileSync(path);
  };

  it("checks independent transformed line bounds and real SVG/PDF text operators", async () => {
    const observations = [];
    for (const variant of cases) {
      const doc = compile(sourceFor(variant));
      const svg = await planFor(doc, "svg");
      const pdf = await planFor(doc, "print");
      const reference = await planFor(doc, "svg", { reference: true });
      expect(svg.rustPayload).toEqual(reference.rustPayload);
      const angle = ((variant.phi + (variant.mirror === true ? -variant.theta : variant.theta)) % 360 + 360) % 360;
      const mirrorX = variant.mirror === true;
      const lines = baselines.map((y, row) => ({
        baseline: expectedPoint(0, y, variant),
        starts: [0, row === 0 ? 2.48 : 4].map(x => expectedPoint(x, y, variant)),
        corners: [0, width[row]!].flatMap(x => [y - descent, y + ascent].map(y => expectedPoint(x, y, variant)))
      }));
      for (const plan of [svg, pdf]) {
        const labels = plan.drawables.filter((drawable): drawable is OutputText => drawable.kind === "text");
        expect(labels).toHaveLength(1);
        expect(plan.drawables.filter(drawable => drawable.kind === "line")).toHaveLength(variant.mirror === "both" ? 4 : 2);
        const label = labels[0]!;
        expect(label).toMatchObject({
          text: "AB\n日本", rotationDeg: angle, mirrorX, fontSizeMm: 4 * variant.scale,
          lineWidthsMm: width.map(line => line * variant.scale)
        });
        checkPoint(label.anchor, lines[0]!.baseline);
        const corners = lines.flatMap(line => line.corners);
        const bounds = outputDrawableBounds(label);
        near(bounds.minX, Math.min(...corners.map(p => p.x)));
        near(bounds.maxX, Math.max(...corners.map(p => p.x)));
        near(bounds.minY, Math.min(...corners.map(p => p.y)));
        near(bounds.maxY, Math.max(...corners.map(p => p.y)));
      }
      const svgName = `${variant.name}.svg`;
      const pdfName = `${variant.name}.pdf`;
      const svgText = (await artifact(svgName, svg)).toString("utf8");
      if (svg.rustPayload.kind !== "svg") throw new Error("Expected SVG");
      const origin = svg.rustPayload.contentOrigin;
      const match = /transform="translate\(([-\d.]+) ([-\d.]+)\) rotate\(([-\d.]+) 0 0\) scale\(([-\d.]+) 1\)">/.exec(svgText);
      if (!match) throw new Error("Missing SVG label transform");
      near(Number(match[1]), lines[0]!.baseline.x - origin.x, 0.001);
      near(Number(match[2]), origin.y + svg.rustPayload.heightMm - lines[0]!.baseline.y, 0.001);
      near(Number(match[3]), -angle, 0.001);
      expect(Number(match[4])).toBe(mirrorX ? -1 : 1);
      expect(svgText).toContain(`<tspan x="0" y="0">AB</tspan><tspan x="0" y="${4.8 * variant.scale}">日本</tspan>`);

      const parsed = parsePdf(await artifact(pdfName, pdf));
      expect(parsed.pages).toHaveLength(1);
      const matrices = parsed.pages[0]!.ops.filter(op => op.op === "Tm");
      expect(matrices).toHaveLength(2);
      const pageOrigin = pdf.print!.pages[0]!.origin;
      const clip = rotate(mirrorX ? -1 : 1, 0, angle);
      const vertical = rotate(0, 1, angle);
      matrices.forEach(({ args }, row) => {
        const anchor = lines[row]!.baseline;
        const expected = [clip.x, clip.y, vertical.x, vertical.y,
          (anchor.x - pageOrigin.x) * mmToPt, (anchor.y - pageOrigin.y) * mmToPt];
        args.forEach((actual, component) => near(Number(actual), expected[component]!, 0.001));
      });
      observations.push({ svgName, pdfName, lines, svgOrigin: origin, svgHeight: svg.rustPayload.heightMm, pageOrigin });
    }
    writeFileSync(join(artifacts, "observation.json"), JSON.stringify(observations, null, 2));
  }, 90_000);

  it("uses the rotated transformed line boundary to allocate real A4 pages", async () => {
    for (const [y, rows] of [[268.999, 1], [269, 1], [269.001, 2]] as const) {
      const source = frozen.replace("anchor: (20, 30), size: 4)", `anchor: (20, ${y}), size: 4, angleDeg: 90)`);
      expect(source).not.toBe(frozen);
      const plan = await planFor(compile(source), "print");
      const text = plan.drawables.find((d): d is OutputText => d.kind === "text")!;
      near(outputDrawableBounds(text).maxY, y + 8);
      expect(plan.print!.pages).toHaveLength(rows);
      expect(parsePdf(await artifact(`a4-${y}.pdf`, plan)).pages).toHaveLength(rows);
    }
  }, 30_000);
});
