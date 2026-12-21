import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, inject, it } from "vitest";
import { compileFreshCanonicalText, isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { parsePdf } from "../../test/pdfArtifactInspector";
import { evaluateElementsReferencePayload } from "../geometry/evaluationEngine";
import type { EvaluationPayload } from "../geometry/evaluationPayload";
import { evaluatePreparedRust, prepareRustEvaluation } from "../geometry/rustEvaluationRunner";
import { RustEvaluationProcess } from "../node/rustEvaluationProcess";
import { evaluateOutputPlan, type OutputText } from "./outputCore";

const fixture = readFileSync("test/fixtures/issue-2416/text-background.nui", "utf8");
const asText = (item: unknown): item is OutputText => !!item && typeof item === "object" && "kind" in item && item.kind === "text";

it.each([
  [false, "fixed"], [true, "fixed"], [false, "contrast"], [true, "contrast"],
  [false, "readable"], [true, "readable"], [false, "invalid"]
] as const)("resolves the authored text backdrop in actual SVG and PDF (mirrored=%s, mode=%s)", async (mirrored, mode) => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string") throw new Error("Expected immutable Rust stdio binary");
  const rust = new RustEvaluationProcess(binary);
  const dir = mkdtempSync(join(tmpdir(), "bg2416-"));
  const placement = "at: (30, 40), scale: 1, angle: 0, mirror: false";
  const expected = { fixed: "#333333", contrast: "#222222", readable: null, invalid: "#FFFFFF" }[mode];
  const argument = { fixed: null, contrast: "#FFFFFF", readable: "#000000", invalid: "DMC300" }[mode];
  const labelColor = mode === "readable" || mode === "invalid" ? "#000000" : "#FFFFFF";
  const replacement = argument !== null ? `background: autoContrast("${argument}")` : "background: #333333";
  // Retain the authored fixed background and override it with the recipe.
  const authored = fixture.replace("color: #FFFFFF", `color: ${labelColor}`)
    .replace("style Clear {", `style Auto {
  ${replacement},
}
style Clear {`)
    .replaceAll("LightText, Backdrop", "LightText, Backdrop, Auto")
    .replace("text Blank[Backdrop]", "text Blank[Backdrop, Auto]");
  const source = mirrored
    ? authored.replace(placement, "at: (110, 40), scale: 2, angle: 90, mirror: true")
    : authored;
  try {
    const compiledBySource = new Map<string, ReturnType<typeof compileFreshCanonicalText>["currentCompiled"]>();
    const plan = async (text: string, kind: "svg" | "print", native: boolean) => {
      const doc = compiledBySource.get(text) ?? compileFreshCanonicalText(text, true).currentCompiled;
      compiledBySource.set(text, doc);
      expect(doc.diagnostics).toEqual(text.includes('autoContrast("DMC300")')
        ? [expect.objectContaining({ severity: "warning", code: "style-auto-contrast-non-color" })]
        : []);
      if (!isLastGoodDslDocument(doc)) throw new Error("invalid background fixture");
      return evaluateOutputPlan({
        compiledDocument: doc,
        output: (kind === "svg" ? doc.document.svgOutputs : doc.document.printOutputs)[0]!,
        evaluate: (elements, options) => {
          const prepared = prepareRustEvaluation(elements, options);
          expect(prepared.rustEligible).toBe(true);
          return evaluatePreparedRust(prepared, input => native
            ? rust.request(input) as Promise<EvaluationPayload>
            : Promise.resolve(evaluateElementsReferencePayload(elements, options)));
        }
      });
    };
    const scale = mirrored ? 2 : 1;
    const svgPlan = await plan(source, "svg", true);
    const printPlan = await plan(source, "print", true);
    expect(svgPlan.rustPayload).toEqual((await plan(source, "svg", false)).rustPayload);
    expect(printPlan.rustPayload).toEqual((await plan(source, "print", false)).rustPayload);
    const output = svgPlan.drawables.filter(asText);
    const [caption] = output;
    if (!caption) throw new Error("expected Caption");
    expect(output.map(item => [item.name, item.background?.colorHex ?? null])).toEqual([
      ["Caption", expected], ["Compare", null], ["Turned", expected], ["Blank", null]
    ]);
    expect(svgPlan.drawables[0]).not.toHaveProperty("background");
    expect(caption.fontSizeMm).toBe(4 * scale);
    expect(caption.rotationDeg).toBe(mirrored ? 90 : 0);
    expect(caption.mirrorX).toBe(mirrored);
    expect(caption.colorHex).toBe(labelColor.toLowerCase());
    const backdrop = caption.background!;
    if (expected) {
      expect(backdrop.bounds.minX).toBe(-scale);
      expect(backdrop.bounds.maxX).toBe(9 * scale);
      expect(backdrop.bounds.minY).toBeCloseTo(-6.6 * scale);
      expect(backdrop.bounds.maxY).toBeCloseTo(4.2 * scale);
    }
    const noBacking = source.replace(`style Auto {
  ${replacement},`, `style Auto {
  background: none,`);
    const without = await plan(noBacking, "print", true);
    if (printPlan.rustPayload.kind !== "print" || without.rustPayload.kind !== "print") throw new Error("expected print plans");
    expect(printPlan.rustPayload.pages.map(page => page.origin)).toEqual(without.rustPayload.pages.map(page => page.origin));

    const svgPath = join(dir, "result.svg"), pdfPath = join(dir, "result.pdf");
    expect(await rust.exportOutput({ path: svgPath, payload: svgPlan.rustPayload })).toEqual({ exported: true });
    expect(await rust.exportOutput({ path: pdfPath, payload: printPlan.rustPayload })).toEqual({ exported: true });
    const svg = new DOMParser().parseFromString(readFileSync(svgPath, "utf8"), "image/svg+xml");
    expect(svg.querySelector("parsererror")).toBeNull();
    const nodes = [...svg.documentElement.children];
    if (mode === "readable") {
      expect(nodes.map(node => node.localName)).toEqual(["path", "text", "text", "text", "text"]);
      const bareSvgPath = join(dir, "bare.svg"), barePdfPath = join(dir, "bare.pdf");
      expect(await rust.exportOutput({ path: bareSvgPath, payload: (await plan(noBacking, "svg", true)).rustPayload }))
        .toEqual({ exported: true });
      expect(await rust.exportOutput({ path: barePdfPath, payload: without.rustPayload })).toEqual({ exported: true });
      expect(readFileSync(svgPath, "utf8")).toBe(readFileSync(bareSvgPath, "utf8"));
      expect(parsePdf(readFileSync(pdfPath)).pages.map(page => page.ops))
        .toEqual(parsePdf(readFileSync(barePdfPath)).pages.map(page => page.ops));
      return;
    }
    expect(nodes.map(node => node.localName)).toEqual(["path", "rect", "text", "text", "rect", "text", "text"]);
    expect(nodes[1]!.getAttribute("fill")).toBe(expected);
    expect(nodes[1]!.getAttribute("stroke")).toBeNull();
    expect(nodes[1]!.getAttribute("transform")).toBe(nodes[2]!.getAttribute("transform"));
    expect(nodes[4]!.getAttribute("transform")).toBe(nodes[5]!.getAttribute("transform"));
    for (const [attribute, expected] of [
      ["x", -scale], ["y", -4.2 * scale], ["width", 10 * scale], ["height", 10.8 * scale]
    ] as const) {
      expect(Number(nodes[1]!.getAttribute(attribute))).toBeCloseTo(expected, 4);
    }

    const pdf = parsePdf(readFileSync(pdfPath));
    const operations = pdf.pages[0]!.ops;
    // The PDF writer emits sRGB components rounded to three decimal places.
    const channel = { fixed: 0.2, contrast: 0.133, invalid: 1 }[mode];
    const colors = operations.map((op, i) => op.op === "rg" && op.args.every(value => value === channel) ? i : -1)
      .filter(i => i >= 0);
    expect(colors).toHaveLength(2);
    const first = colors[0]!;
    expect(operations.slice(first - 1, first + 9).map(op => op.op))
      .toEqual(["q", "rg", "m", "l", "l", "l", "h", "f", "Q", "BT"]);
    const pageOrigin = printPlan.rustPayload.pages[0]!.origin;
    // Independent authored-origin geometry; rotate/mirror and scale exactly once.
    const world = (x: number, y: number) => mirrored
      ? { x: 110 - 2 * y, y: 40 - 2 * x }
      : { x: 30 + x, y: 40 + y };
    const mmToPt = 72 / 25.4;
    for (const [i, [x, y]] of [[7, 4.2], [17, 4.2], [17, 15], [7, 15]].entries()) {
      const point = world(x!, y!);
      const actual = operations[first + 1 + i]!.args;
      expect(Number(actual[0])).toBeCloseTo((point.x - pageOrigin.x) * mmToPt, 3);
      expect(Number(actual[1])).toBeCloseTo((point.y - pageOrigin.y) * mmToPt, 3);
    }

    const malformed = structuredClone(svgPlan.rustPayload);
    const invalid = malformed.drawables.find(asText)!;
    invalid.background = { ...backdrop, bounds: { ...backdrop.bounds, maxY: backdrop.bounds.minY } };
    await expect(rust.exportOutput({ path: join(dir, "bad.svg"), payload: malformed })).rejects.toThrow(/background height/);
  } finally {
    await rust.dispose();
    rmSync(dir, { recursive: true, force: true });
  }
}, 30000);
