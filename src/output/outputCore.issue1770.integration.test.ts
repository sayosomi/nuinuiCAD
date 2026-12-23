import { execFileSync, spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import { parsePdf } from "../../test/pdfArtifactInspector";
import { canvasDrawingBoundsForVisibleIds } from "../geometry/canvasDrawingBounds";
import { prepareRustEvaluation, evaluatePreparedRust } from "../geometry/rustEvaluationRunner";
import type { EvaluationPayload } from "../geometry/evaluationPayload";
import type { EvaluationResult } from "../types/geometry";
import { RustEvaluationProcess } from "../node/rustEvaluationProcess";
import { canvasRectangleMemberIds } from "../components/canvasRectangleSelection";
import { hitTestCanvasGeometry, textHitBounds } from "../components/DrawingCanvasHitTest";
import { LabelTextRuns } from "../components/LabelTextRuns";
import { evaluateOutputPlan, outputDrawableBounds, rebuildOutputPlanFromResolvedPlacements, type OutputPlan, type OutputText } from "./outputCore";

const fixturePath = "test/fixtures/issue-1770/label-layout.nui";
const fixture = readFileSync(fixturePath, "utf8");
const fixtureLabel = 'text Caption = label(text: "AB\\n日本", anchor: (20, 30), size: 4)';
const artifactDirectory = process.env.ISSUE1770_ARTIFACTS?.trim()
  ? resolve(process.env.ISSUE1770_ARTIFACTS)
  : mkdtempSync(join(tmpdir(), "nuinui-issue1770-base-"));
const ownsArtifactDirectory = !process.env.ISSUE1770_ARTIFACTS?.trim();
const sourceForAnchor = (y: number) => {
  if (!fixture.includes(fixtureLabel)) throw new Error("Issue 1770 fixture label anchor changed");
  return fixture.replace(fixtureLabel, `text Caption = label(text: "AB\\n日本", anchor: (20, ${y}), size: 4)`);
};
const compileSource = (source: string) => {
  const result = compileFreshCanonicalText(source);
  if (result.status === "fatal" || !result.doc) {
    throw new Error(`Issue 1770 fixture failed canonical compilation: ${JSON.stringify(result.diagnostics)}`);
  }
  expect(result.diagnostics).toEqual([]);
  return result.doc;
};
let rust: RustEvaluationProcess | undefined;
let child: ChildProcessWithoutNullStreams | undefined;
let closed: Promise<void> | undefined;
let closeResult: { code: number | null; signal: NodeJS.Signals | null } | undefined;
let childError: string | undefined;
let baseSvgPlan: OutputPlan;
let basePrintPlan: OutputPlan;
let boundaryPages: number[];
type PlacementCase = { name: string; angle: number; mirror: boolean; scale: number };
const placementCases: PlacementCase[] = [
  { name: "identity", angle: 0, mirror: false, scale: 1 },
  { name: "rotated-scaled", angle: 30, mirror: false, scale: 2 },
  { name: "quarter-turn-mirrored", angle: 90, mirror: true, scale: 2 },
  { name: "oblique-mirrored", angle: -37, mirror: true, scale: 0.5 }
];
const transformOracle = (point: { x: number; y: number }, placement: PlacementCase) => {
  const x = point.x * placement.scale * (placement.mirror ? -1 : 1);
  const y = point.y * placement.scale;
  const angle = placement.angle * Math.PI / 180;
  return {
    x: 100 + x * Math.cos(angle) - y * Math.sin(angle),
    y: 100 + x * Math.sin(angle) + y * Math.cos(angle)
  };
};
const lineWidthsAtSize4 = [4.96, 8];
const lineCharacterStartsAtSize4 = [[0, 2.48], [0, 4]];
const placementSource = (placement: PlacementCase, text = "AB\n日本") => {
  const withOrigin = fixture.replace(
    "  point Start = coordinate(x: 0, y: 30)",
    "  point Origin = coordinate(x: 0, y: 0)\n  point Start = coordinate(x: 0, y: 30)"
  );
  const withText = withOrigin.replace(fixtureLabel, `text Caption = label(text: ${JSON.stringify(text)}, anchor: (20, 30), size: 4)`);
  return withText.replace(
    "place PatternGeometry(at: (0, 0), scale: 1, angle: 0, mirror: false)",
    `place PatternGeometry(origin: Pattern::Origin, at: (100, 100), scale: ${placement.scale}, angle: ${placement.angle}, mirror: ${placement.mirror})`
  );
};
let placementObservations: Array<{
  name: string;
  angle: number;
  mirror: boolean;
  scale: number;
  svgFile: string;
  pdfFile: string;
  text: string;
  fontSizeMm: number;
  pageOrigin: { x: number; y: number };
  svgLayout: { widthMm: number; heightMm: number; contentOrigin: { x: number; y: number } };
  expectedLines: Array<{
    baseline: { x: number; y: number };
    characterStarts: Array<{ x: number; y: number }>;
    regionCorners: Array<{ x: number; y: number }>;
  }>;
}> = [];
let richObservation: Record<string, unknown> | undefined;
let combiningObservation: Record<string, unknown> | undefined;
let decomposedJapaneseObservation: Record<string, unknown> | undefined;

const bounded = async <T,>(promise: Promise<T>, label: string, timeoutMs = 15_000): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          rust?.dispose();
          reject(new Error(`#1770 ${label} exceeded ${timeoutMs}ms`));
        }, timeoutMs);
      })
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
};

const planForSource = async (source: string, kind: "svg" | "print", label: string): Promise<OutputPlan> => {
  const doc = compileSource(source);
  const output = kind === "svg" ? doc.document.svgOutputs[0]! : doc.document.printOutputs[0]!;
  return evaluateOutputPlan({
    compiledDocument: doc,
    output,
    evaluate: async (elements, options) => {
      const prepared = prepareRustEvaluation(elements, options);
      expect(prepared.rustEligible).toBe(true);
      const evaluated = await bounded(
        evaluatePreparedRust(prepared, async (input) => await rust!.request(input) as EvaluationPayload),
        `${kind} evaluation ${label}`
      );
      expect(evaluated.errors).toEqual([]);
      expect(evaluated.geometryValueErrors ?? []).toEqual([]);
      return evaluated;
    }
  });
};
const planFor = (y: number, kind: "svg" | "print") => planForSource(sourceForAnchor(y), kind, `at y=${y}`);

const exportArtifact = async (name: string, plan: OutputPlan) => {
  const path = join(artifactDirectory, name);
  const response = await bounded(rust!.exportOutput({ path, payload: plan.rustPayload }), `${name} production export`);
  expect(response).toEqual({ exported: true });
  return readFileSync(path);
};

describe("Issue 1770 Base contract reproduction", () => {
  beforeAll(async () => {
    mkdirSync(artifactDirectory, { recursive: true });
    execFileSync("cargo", ["build", "--quiet", "--manifest-path", "rust-evaluator/Cargo.toml", "--bin", "evaluation_stdio"], {
      cwd: process.cwd(),
      timeout: 120_000,
      stdio: "inherit"
    });
    const binary = resolve(process.env.CARGO_TARGET_DIR ?? "rust-evaluator/target", "debug", process.platform === "win32" ? "evaluation_stdio.exe" : "evaluation_stdio");
    rust = new RustEvaluationProcess(binary, {
      spawnProcess: ((...args: Parameters<typeof spawn>) => {
        child = spawn("/bin/sh", ["-c", 'ulimit -t 60 || exit 1; exec "$@"', "issue1770-rust", args[0]], { stdio: ["pipe", "pipe", "pipe"] }) as ChildProcessWithoutNullStreams;
        child.once("error", (error) => { childError = String(error); });
        closed = new Promise<void>((resolveClosed) => {
          child!.once("close", (code, signal) => {
            closeResult = { code, signal };
            resolveClosed();
          });
          child!.once("error", () => resolveClosed());
        });
        return child;
      }) as typeof spawn
    });

    baseSvgPlan = await planFor(30, "svg");
    basePrintPlan = await planFor(30, "print");
    const svgBytes = await exportArtifact("base-layout.svg", baseSvgPlan);
    const pdfBytes = await exportArtifact("base-layout.pdf", basePrintPlan);
    const boundaries = [277, 276.999, 277.001];
    boundaryPages = [];
    for (const y of boundaries) {
      const plan = await planFor(y, "print");
      const bytes = await exportArtifact(`boundary-${y}.pdf`, plan);
      boundaryPages.push(parsePdf(bytes).pages.length);
    }
    placementObservations = [];
    for (const placement of placementCases) {
      const source = placementSource(placement);
      const svgPlan = await planForSource(source, "svg", `${placement.name} placement`);
      const printPlan = await planForSource(source, "print", `${placement.name} placement`);
      const svgText = svgPlan.drawables.find((drawable): drawable is OutputText => drawable.kind === "text")!;
      const pdfText = printPlan.drawables.find((drawable): drawable is OutputText => drawable.kind === "text")!;
      const expectedAnchor = transformOracle({ x: 20, y: 26.8 }, placement);
      expect(svgText.anchor.x).toBeCloseTo(expectedAnchor.x, 6);
      expect(svgText.anchor.y).toBeCloseTo(expectedAnchor.y, 6);
      expect(svgText.text).toBe("AB\n日本");
      expect(svgText.rotationDeg).toBe((placement.angle % 360 + 360) % 360);
      expect(svgText.mirrorX).toBe(placement.mirror);
      expect(svgText.fontSizeMm).toBe(4 * placement.scale);
      expect(svgText.lineWidthsMm).toEqual(lineWidthsAtSize4.map((width) => width * placement.scale));

      const expectedLines = lineWidthsAtSize4.map((width, index) => {
        const baselineLocalY = 26.8 - index * 4.8;
        const baseline = transformOracle({ x: 20, y: baselineLocalY }, placement);
        const characterStarts = lineCharacterStartsAtSize4[index]!.map((x) =>
          transformOracle({ x: 20 + x, y: baselineLocalY }, placement)
        );
        const regionCorners = [
          { x: 20, y: baselineLocalY - 0.8 },
          { x: 20 + width, y: baselineLocalY - 0.8 },
          { x: 20, y: baselineLocalY + 3.2 },
          { x: 20 + width, y: baselineLocalY + 3.2 }
        ].map((point) => transformOracle(point, placement));
        return { baseline, characterStarts, regionCorners };
      });
      const expectedBoundsPoints = expectedLines.flatMap((line) => line.regionCorners);
      const expectedBounds = {
        minX: Math.min(...expectedBoundsPoints.map((point) => point.x)),
        minY: Math.min(...expectedBoundsPoints.map((point) => point.y)),
        maxX: Math.max(...expectedBoundsPoints.map((point) => point.x)),
        maxY: Math.max(...expectedBoundsPoints.map((point) => point.y))
      };
      const actualBounds = outputDrawableBounds(pdfText);
      for (const key of ["minX", "minY", "maxX", "maxY"] as const) {
        expect(actualBounds[key]).toBeCloseTo(expectedBounds[key], 6);
      }

      const svgBytes = await exportArtifact(`${placement.name}.svg`, svgPlan);
      const pdfBytes = await exportArtifact(`${placement.name}.pdf`, printPlan);
      const svgPayload = svgPlan.rustPayload;
      expect(svgPayload.kind).toBe("svg");
      if (svgPayload.kind !== "svg") throw new Error("Expected an SVG payload");
      placementObservations.push({
        ...placement,
        svgFile: `${placement.name}.svg`,
        pdfFile: `${placement.name}.pdf`,
        text: pdfText.text,
        fontSizeMm: pdfText.fontSizeMm,
        pageOrigin: printPlan.print!.pages[0]!.origin,
        svgLayout: { widthMm: svgPayload.widthMm, heightMm: svgPayload.heightMm, contentOrigin: svgPayload.contentOrigin },
        expectedLines
      });
      expect(svgBytes.length).toBeGreaterThan(0);
      expect(pdfBytes.length).toBeGreaterThan(0);
      expect(parsePdf(pdfBytes).pages).toHaveLength(1);
    }
    const richText = "AB日本\n\n A  日本 B \n";
    const richSource = placementSource(placementCases[0]!, richText);
    const richSvgPlan = await planForSource(richSource, "svg", "whitespace SVG");
    const richPrintPlan = await planForSource(richSource, "print", "whitespace PDF");
    const richSvgText = richSvgPlan.drawables.find((drawable): drawable is OutputText => drawable.kind === "text")!;
    const richPdfText = richPrintPlan.drawables.find((drawable): drawable is OutputText => drawable.kind === "text")!;
    expect(richSvgText.text).toBe(richText);
    expect(richSvgText.lineWidthsMm).toEqual([12.96, 0, 25.36, 0]);
    expect(richSvgText.lineHeightMm).toBe(4.8);
    expect(richSvgText.lineAdvancesMm[2]).toEqual([2.48, 2.48, 2.48, 2.48, 4, 4, 2.48, 2.48, 2.48]);
    expect(richSvgText.lineClusterLengths).toEqual([[1, 1, 1, 1], [], [1, 1, 1, 1, 1, 1, 1, 1, 1], []]);
    const richSvgBytes = await exportArtifact("whitespace.svg", richSvgPlan);
    const richPdfBytes = await exportArtifact("whitespace.pdf", richPrintPlan);
    const richSvgPayload = richSvgPlan.rustPayload;
    expect(richSvgPayload.kind).toBe("svg");
    if (richSvgPayload.kind !== "svg") throw new Error("Expected a whitespace SVG payload");
    richObservation = {
      name: "whitespace",
      svgFile: "whitespace.svg",
      pdfFile: "whitespace.pdf",
      text: richPdfText.text,
      angle: 0,
      mirror: false,
      fontSizeMm: richPdfText.fontSizeMm,
      pageOrigin: richPrintPlan.print!.pages[0]!.origin,
      svgLayout: { widthMm: richSvgPayload.widthMm, heightMm: richSvgPayload.heightMm, contentOrigin: richSvgPayload.contentOrigin },
      lineWidthsMm: richPdfText.lineWidthsMm,
      lineHeightMm: richPdfText.lineHeightMm,
      expectedLines: [
        { baseline: { x: 120, y: 126.8 }, characterStarts: [0, 2.48, 4.96, 8.96].map((x) => ({ x: 120 + x, y: 126.8 })) },
        { baseline: { x: 120, y: 122 }, characterStarts: [] },
        { baseline: { x: 120, y: 117.2 }, characterStarts: [0, 2.48, 4.96, 7.44, 9.92, 13.92, 17.92, 20.4, 22.88].map((x) => ({ x: 120 + x, y: 117.2 })) },
        { baseline: { x: 120, y: 112.4 }, characterStarts: [] }
      ]
    };
    expect(richSvgBytes.length).toBeGreaterThan(0);
    expect(richPdfBytes.length).toBeGreaterThan(0);
    expect(parsePdf(richPdfBytes).pages).toHaveLength(1);

    const combiningText = "がe\u0301";
    const combiningSource = placementSource(placementCases[0]!, combiningText);
    const combiningSvgPlan = await planForSource(combiningSource, "svg", "combining SVG");
    const combiningPrintPlan = await planForSource(combiningSource, "print", "combining PDF");
    const combiningSvgText = combiningSvgPlan.drawables.find((drawable): drawable is OutputText => drawable.kind === "text")!;
    const combiningPdfText = combiningPrintPlan.drawables.find((drawable): drawable is OutputText => drawable.kind === "text")!;
    expect(combiningSvgText.text).toBe(combiningText);
    expect(combiningSvgText.lineWidthsMm).toEqual([6.48]);
    expect(combiningSvgText.lineAdvancesMm).toEqual([[4, 2.48, 0]]);
    expect(combiningSvgText.lineClusterLengths).toEqual([[1, 2]]);
    const combiningSvgBytes = await exportArtifact("combining.svg", combiningSvgPlan);
    const combiningPdfBytes = await exportArtifact("combining.pdf", combiningPrintPlan);
    const legacyBaseline = transformOracle({ x: 20, y: 30 }, placementCases[0]!);
    const legacyBaselinePlacements = combiningPrintPlan.placements.map((placement) => ({
      ...placement,
      drawables: placement.drawables.map((drawable) => drawable.kind === "text"
        ? { ...drawable, anchor: legacyBaseline }
        : drawable)
    }));
    const legacyBaselineControl = rebuildOutputPlanFromResolvedPlacements(combiningPrintPlan, legacyBaselinePlacements);
    const legacyBaselineControlPdfBytes = await exportArtifact("combining-legacy-baseline-control.pdf", legacyBaselineControl);
    const combiningSvgPayload = combiningSvgPlan.rustPayload;
    expect(combiningSvgPayload.kind).toBe("svg");
    if (combiningSvgPayload.kind !== "svg") throw new Error("Expected a combining SVG payload");
    combiningObservation = {
      name: "combining",
      svgFile: "combining.svg",
      pdfFile: "combining.pdf",
      legacyBaselineControlPdfFile: "combining-legacy-baseline-control.pdf",
      legacyBaselineControlKind: "synthetic legacy-baseline placement using the candidate production PDF exporter; not a retained Base artifact",
      text: combiningPdfText.text,
      angle: 0,
      mirror: false,
      fontSizeMm: combiningPdfText.fontSizeMm,
      pageOrigin: combiningPrintPlan.print!.pages[0]!.origin,
      lineWidthsMm: combiningPdfText.lineWidthsMm,
      legacyBaselineWorld: legacyBaseline,
      legacyBaselineControlPageOrigin: legacyBaselineControl.print!.pages[0]!.origin,
      svgLayout: { widthMm: combiningSvgPayload.widthMm, heightMm: combiningSvgPayload.heightMm, contentOrigin: combiningSvgPayload.contentOrigin },
      expectedLines: [{
        baseline: { x: 120, y: 126.8 },
        characterStarts: [0, 4, 6.48].map((x) => ({ x: 120 + x, y: 126.8 }))
      }]
    };
    expect(combiningSvgBytes.length).toBeGreaterThan(0);
    expect(combiningPdfBytes.length).toBeGreaterThan(0);
    expect(legacyBaselineControlPdfBytes.length).toBeGreaterThan(0);
    expect(parsePdf(combiningPdfBytes).pages).toHaveLength(1);

    const decomposedJapaneseText = "か\u3099";
    const decomposedJapaneseSource = placementSource(placementCases[0]!, decomposedJapaneseText);
    const decomposedJapaneseSvgPlan = await planForSource(decomposedJapaneseSource, "svg", "decomposed Japanese SVG");
    const decomposedJapanesePrintPlan = await planForSource(decomposedJapaneseSource, "print", "decomposed Japanese PDF");
    const decomposedJapaneseSvgText = decomposedJapaneseSvgPlan.drawables.find((drawable): drawable is OutputText => drawable.kind === "text")!;
    expect(decomposedJapaneseSvgText.text).toBe(decomposedJapaneseText);
    expect(decomposedJapaneseSvgText.lineAdvancesMm).toEqual([[4, 0]]);
    expect(decomposedJapaneseSvgText.lineClusterLengths).toEqual([[2]]);
    const decomposedJapaneseSvgBytes = await exportArtifact("decomposed-japanese.svg", decomposedJapaneseSvgPlan);
    expect(decomposedJapaneseSvgBytes.length).toBeGreaterThan(0);
    // #1795 composes this supported sequence in PDF only. Keep a distinct
    // uncomposable input for the original rejection and destination guard.
    const decomposedJapanesePdf = await exportArtifact("decomposed-japanese.pdf", decomposedJapanesePrintPlan);
    const decomposedJapanesePdfText = parsePdf(decomposedJapanesePdf).pages[0]!.ops.filter(op => op.op === "TJ");
    expect(decomposedJapanesePdfText.map(op => op.args[0])).toContainEqual(["<304C>", 0]);
    const rejectedJapaneseText = "x\u3099";
    const rejectedJapanesePlan = await planForSource(
      placementSource(placementCases[0]!, rejectedJapaneseText), "print", "uncomposable Japanese PDF rejection"
    );
    const protectedPdfPath = join(artifactDirectory, "decomposed-japanese-protected.pdf");
    writeFileSync(protectedPdfPath, "preserve-existing-destination");
    await expect(bounded(
      rust!.exportOutput({ path: protectedPdfPath, payload: rejectedJapanesePlan.rustPayload }),
      "uncomposable Japanese PDF rejection"
    )).rejects.toThrow(/U\+3099/);
    expect(readFileSync(protectedPdfPath, "utf8")).toBe("preserve-existing-destination");
    const decomposedJapanesePayload = decomposedJapaneseSvgPlan.rustPayload;
    expect(decomposedJapanesePayload.kind).toBe("svg");
    if (decomposedJapanesePayload.kind !== "svg") throw new Error("Expected decomposed Japanese SVG payload");
    decomposedJapaneseObservation = {
      name: "decomposed-japanese",
      svgFile: "decomposed-japanese.svg",
      text: decomposedJapaneseSvgText.text,
      angle: 0,
      mirror: false,
      fontSizeMm: decomposedJapaneseSvgText.fontSizeMm,
      svgLayout: { widthMm: decomposedJapanesePayload.widthMm, heightMm: decomposedJapanesePayload.heightMm, contentOrigin: decomposedJapanesePayload.contentOrigin },
      expectedLines: [{
        baseline: { x: 120, y: 126.8 },
        characterStarts: [0, 4].map((x) => ({ x: 120 + x, y: 126.8 }))
      }],
      pdfFile: "decomposed-japanese.pdf",
      pdfEmittedCodepoint: "U+304C",
      pdfRejectedText: rejectedJapaneseText,
      pdfRejectedCodepoint: "U+3099"
    };

    const lineEndingText = "AB\r\n日本\r";
    const lineEndingSource = placementSource(placementCases[0]!, lineEndingText);
    const lineEndingSvgPlan = await planForSource(lineEndingSource, "svg", "CRLF/CR SVG");
    const lineEndingPrintPlan = await planForSource(lineEndingSource, "print", "CRLF/CR PDF");
    const lineEndingSvgText = lineEndingSvgPlan.drawables.find((drawable): drawable is OutputText => drawable.kind === "text")!;
    const lineEndingPdfText = lineEndingPrintPlan.drawables.find((drawable): drawable is OutputText => drawable.kind === "text")!;
    expect(lineEndingSvgText.text).toBe(lineEndingText);
    expect(lineEndingSvgText.lineWidthsMm).toEqual([4.96, 8, 0]);
    const lineEndingSvgBytes = await exportArtifact("line-endings.svg", lineEndingSvgPlan);
    const lineEndingPdfBytes = await exportArtifact("line-endings.pdf", lineEndingPrintPlan);
    const lineEndingSvgPayload = lineEndingSvgPlan.rustPayload;
    expect(lineEndingSvgPayload.kind).toBe("svg");
    if (lineEndingSvgPayload.kind !== "svg") throw new Error("Expected a line-ending SVG payload");
    const lineEndingObservation = {
      name: "line-endings",
      svgFile: "line-endings.svg",
      pdfFile: "line-endings.pdf",
      text: lineEndingPdfText.text,
      angle: 0,
      mirror: false,
      fontSizeMm: lineEndingPdfText.fontSizeMm,
      pageOrigin: lineEndingPrintPlan.print!.pages[0]!.origin,
      svgLayout: { widthMm: lineEndingSvgPayload.widthMm, heightMm: lineEndingSvgPayload.heightMm, contentOrigin: lineEndingSvgPayload.contentOrigin },
      expectedLines: [
        { baseline: { x: 120, y: 126.8 }, characterStarts: [0, 2.48].map((x) => ({ x: 120 + x, y: 126.8 })) },
        { baseline: { x: 120, y: 122 }, characterStarts: [0, 4].map((x) => ({ x: 120 + x, y: 122 })) },
        { baseline: { x: 120, y: 117.2 }, characterStarts: [] }
      ]
    };
    expect(lineEndingSvgBytes.length).toBeGreaterThan(0);
    expect(lineEndingPdfBytes.length).toBeGreaterThan(0);
    expect(parsePdf(lineEndingPdfBytes).pages).toHaveLength(1);
    writeFileSync(join(artifactDirectory, "candidate-observation.json"), JSON.stringify({
      placements: placementObservations,
      richWhitespace: richObservation,
      combining: combiningObservation,
      decomposedJapanese: decomposedJapaneseObservation,
      lineEndings: lineEndingObservation,
      chromeCalibrationMm: { positions: [10, 12.48, 14.96, 18.96], baselineY: 20 },
      pdfReaderPython: process.env.ISSUE1770_PYTHON ?? null,
      expectedFontConditions: {
        svg: "requested HeiseiKakuGo-W5; actual Chrome platform fonts are recorded by the independent reader probe",
        pdf: "existing non-embedded HeiseiKakuGo-W5 with UniJIS-UCS2-H encoding; no font or CMap changes"
      }
    }, null, 2) + "\n", "utf8");
    const text = basePrintPlan.drawables.find((drawable): drawable is OutputText => drawable.kind === "text")!;
    const svgPayload = baseSvgPlan.rustPayload;
    writeFileSync(join(artifactDirectory, "base-observation.json"), JSON.stringify({
      base: "f9ae2374338862d3ab8e475b8d1cfac43b32328e",
      fixture: fixturePath,
      fixtureText: "AB\\n日本",
      svgBytes: svgBytes.length,
      pdfBytes: pdfBytes.length,
      planAnchor: text.anchor,
      lineWidthsMm: text.lineWidthsMm,
      lineAdvancesMm: text.lineAdvancesMm,
      lineHeightMm: text.lineHeightMm,
      renderedBounds: basePrintPlan.renderedBounds,
      svgLayout: svgPayload.kind === "svg" ? {
        widthMm: svgPayload.widthMm,
        heightMm: svgPayload.heightMm,
        contentOrigin: svgPayload.contentOrigin
      } : null,
      pageOrigins: basePrintPlan.print?.pages.map((page) => page.origin),
      boundaryAnchors: boundaries,
      boundaryPages
    }, null, 2) + "\n", "utf8");
  }, 150_000);

  afterAll(async () => {
    rust?.dispose();
    if (closed) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          closed,
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error("#1770 evaluation_stdio close exceeded 5 seconds")), 5_000);
          })
        ]);
      } finally {
        if (timer) clearTimeout(timer);
      }
    }
    if (ownsArtifactDirectory) rmSync(artifactDirectory, { recursive: true, force: true });
    expect(childError).toBeUndefined();
    expect(closeResult).toEqual({ code: null, signal: "SIGTERM" });
  }, 10_000);

  it("exports the #1823 label matrix for an independent Chrome reader", async () => {
    if (!process.env.ISSUE1823_PROBE) return;
    const naturalFixture = readFileSync("test/fixtures/issue-1823/label-natural-flow.nui", "utf8");
    const cases = [
      { name: "plain", scale: 1, angle: 0, mirror: false },
      { name: "transformed", scale: 2, angle: 30, mirror: true }
    ].flatMap(pose => [0, 3].map(margin => ({
      ...pose, margin, name: `${pose.name}-margin-${margin}`,
      source: naturalFixture.replace(
        "scale: 1, angle: 0, mirror: false", `scale: ${pose.scale}, angle: ${pose.angle}, mirror: ${pose.mirror}`
      ).replace("margin: 0", `margin: ${margin}`)
    })));
    const expectedLines = [
      ["iiii llll 1111 mmmm wwww", "日本語の型紙 ABC123", "縫い代 10mm", "WWWWWWWWWW", "", "  A  B & < ", "é が", "  end  "],
      [" l1 "]
    ];
    const artifacts: {
      name: string; svgFile: string; canvasFile: string; lines: string[][];
      anchorPoints: { x: number; y: number }[]; contentOrigin: { x: number; y: number };
      size: number; angle: number; mirror: boolean;
      expectedSvg: { minX: number; minY: number; width: number; height: number; line: number[][] };
    }[] = [];
    for (const { name, source, scale, angle, mirror, margin } of cases) {
      const plan = await planForSource(source, "svg", `#1823 ${name}`);
      const svgFile = `natural-${name}.svg`;
      const canvasFile = `natural-${name}-canvas.svg`;
      await exportArtifact(svgFile, plan);
      const labels = plan.drawables.filter((drawable): drawable is OutputText => drawable.kind === "text");
      expect(labels).toHaveLength(2);
      expect(labels.map(label => label.text.replace(/\r\n?/g, "\n").split("\n"))).toEqual(expectedLines);
      const theta = angle * Math.PI / 180;
      const anchorPoints = [[20, 52], [8, 20]].map(([x, y]) => {
        const mx = x! * scale * (mirror ? -1 : 1);
        const baseline = (y! - 4) * scale;
        return { x: 10 + mx * Math.cos(theta) - baseline * Math.sin(theta),
          y: 20 + mx * Math.sin(theta) + baseline * Math.cos(theta) };
      });
      labels.forEach((label, index) => {
        expect(label.anchor.x).toBeCloseTo(anchorPoints[index]!.x, 8);
        expect(label.anchor.y).toBeCloseTo(anchorPoints[index]!.y, 8);
      });
      const markup = renderToStaticMarkup(createElement("svg", {
        xmlns: "http://www.w3.org/2000/svg", width: 180, height: 180, viewBox: "0 0 180 180"
      }, labels.map((label, index) => createElement(LabelTextRuns, {
        key: index, text: label.text, fontSize: label.fontSizeMm,
        x: 20, y: index === 0 ? 8 : 122, anchor: "top-left"
      }))));
      writeFileSync(join(artifactDirectory, canvasFile), markup);
      const payload = plan.rustPayload;
      if (payload.kind !== "svg") throw new Error("expected SVG payload");
      // Fixture-only oracle in authored, top-left coordinates before placement.
      // Numbers are separately counted positive advances on the literal rows;
      // mark scalars do not count. All old widths are <= these widths. Row 4
      // has a zero-width logical height but no SVG-only guard. In particular
      // the ten W row uses [0, 50] before guarding and -1.25..51.25 after.
      const advances = [[24, 13, 8, 10, 0, 11, 3, 7], [4]];
      const point = (x: number, y: number) => {
        const horizontal = mirror ? -x : x;
        return [
          10 + scale * (horizontal * Math.cos(theta) - y * Math.sin(theta)),
          20 + scale * (horizontal * Math.sin(theta) + y * Math.cos(theta))
        ];
      };
      const corners = advances.flatMap((counts, labelIndex) => {
        const [x, y] = labelIndex === 0 ? [20, 52] : [8, 20];
        return counts.flatMap((count, row) => {
          const guard = count === 0 ? 0 : 1.25;
          return [x! - guard, x! + count * 5 + guard].flatMap(px =>
            [y! - row * 6 + guard, y! - row * 6 - 5 - guard].map(py => point(px, py)));
        });
      });
      const line = [point(4, 10), point(18, 10)];
      const radius = 25.4 / 192; // default 1 CSS px round stroke is not placement-scaled
      for (const [x, y] of line) {
        corners.push([x! - radius, y! - radius], [x! + radius, y! + radius]);
      }
      const minX = Math.min(...corners.map(p => p[0]!)) - margin;
      const minY = Math.min(...corners.map(p => p[1]!)) - margin;
      const maxX = Math.max(...corners.map(p => p[0]!)) + margin;
      const maxY = Math.max(...corners.map(p => p[1]!)) + margin;
      const expectedSvg = { minX, minY, width: maxX - minX, height: maxY - minY,
        line: line.map(([x, y]) => [x! - minX, maxY - y!]) };
      expect(payload.contentOrigin.x).toBeCloseTo(minX, 8);
      expect(payload.contentOrigin.y).toBeCloseTo(minY, 8);
      artifacts.push({ name, svgFile, canvasFile, lines: expectedLines, anchorPoints,
        contentOrigin: payload.contentOrigin, expectedSvg, size: 5 * scale, angle, mirror });
    }
    writeFileSync(join(artifactDirectory, "natural-observation.json"), JSON.stringify(artifacts));
  });

  it("uses the authored top-left anchor while keeping OutputText.anchor on the first baseline", () => {
    const text = basePrintPlan.drawables.find((drawable): drawable is OutputText => drawable.kind === "text")!;
    expect(text.anchor).toEqual({ x: 20, y: 26.8 });
  });

  it("uses the shared logical block for Canvas hit and rectangle selection", () => {
    const text = { elementId: "caption", name: "Caption", text: "AB\n日本" };
    expect(textHitBounds({ text: "AB\n日本", screen: { x: 20, y: 30 }, fontSizePx: 4 })).toEqual({
      left: 20,
      top: 30,
      width: 8,
      height: 8.8
    });
    const hitInput = {
      lines: [],
      points: [],
      texts: [{ text, screen: { x: 20, y: 30 }, fontSizePx: 4 }]
    };
    expect(hitTestCanvasGeometry({ ...hitInput, screen: { x: 27.9, y: 38.7 } })).toBe("caption");
    expect(hitTestCanvasGeometry({ ...hitInput, screen: { x: 28.1, y: 34 } })).toBeNull();

    const selectionText = { text: { elementId: "caption", text: "AB\n日本" }, screen: { x: 20, y: 30 }, fontSizePx: 4 };
    expect(canvasRectangleMemberIds({
      rectangle: { left: 20, top: 30, right: 28, bottom: 38.8 },
      mode: "window",
      texts: [selectionText]
    })).toEqual(["caption"]);
    expect(canvasRectangleMemberIds({
      rectangle: { left: 20, top: 30, right: 27.9, bottom: 38.8 },
      mode: "window",
      texts: [selectionText]
    })).toEqual([]);
    expect(canvasRectangleMemberIds({
      rectangle: { left: 27, top: 36, right: 28, bottom: 37 },
      mode: "crossing",
      texts: [selectionText]
    })).toEqual(["caption"]);
    expect(canvasRectangleMemberIds({
      rectangle: { left: 29, top: 36, right: 30, bottom: 37 },
      mode: "crossing",
      texts: [selectionText]
    })).toEqual([]);
  });

  it("preserves decomposed Japanese as one shared Canvas and preview grapheme run", () => {
    const text = "か\u3099";
    const graphemes = [...new Intl.Segmenter("und", { granularity: "grapheme" }).segment(text)];
    expect(graphemes.map(({ segment }) => segment)).toEqual([text]);
    const markup = renderToStaticMarkup(createElement(LabelTextRuns, {
      text,
      fontSize: 4,
      x: 20,
      y: 30,
      anchor: "top-left"
    }));
    expect(markup).toContain(`>${text}</tspan>`);
    expect(markup).not.toMatch(/textLength|lengthAdjust/);
    expect(markup.match(/<tspan\b/g)).toHaveLength(1);
  });

  it("uses logical label bounds for fit without browser font measurement", () => {
    const evaluation = {
      computedGeometry: new Map([["caption", {
        kind: "text",
        elementId: "caption",
        text: "AB\n日本",
        fontSize: 4,
        anchor: { x: 20, y: 30 }
      }]])
    } as unknown as EvaluationResult;
    expect(canvasDrawingBoundsForVisibleIds({
      evaluation,
      visibleIds: new Set(["caption"]),
      elementById: new Map()
    })).toEqual({ minX: 20, minY: 21.2, maxX: 28, maxY: 30 });
  });

  it("places the A4 overlap boundary at the authored top edge", () => {
    expect(boundaryPages).toEqual([1, 1, 2]);
  });

  it("keeps adjacent line spacing, advances and the L-shaped reference geometry", () => {
    const texts = basePrintPlan.drawables.filter((drawable): drawable is OutputText => drawable.kind === "text");
    expect(texts).toHaveLength(1);
    expect(texts[0]!.lineWidthsMm).toEqual([4.96, 8]);
    expect(texts[0]!.lineAdvancesMm).toEqual([[2.48, 2.48], [4, 4]]);
    expect(texts[0]!.lineHeightMm).toBe(4.8);
    expect(basePrintPlan.drawables.filter((drawable) => drawable.kind === "line").map((line) => line.kind === "line" ? [line.start, line.end] : [])).toEqual([
      [{ x: 0, y: 30 }, { x: 20, y: 30 }],
      [{ x: 20, y: 30 }, { x: 20, y: 50 }]
    ]);
  });
});
