import { execFileSync, spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { compileDslDocument, createModuleRuntimeContext } from "@nuinuicad/nui-language";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import {
  analyzeMultiDocumentModuleSemantics,
  buildMultiDocumentImportGraph,
  documentIdFromHost,
  moduleDeclarationContributor,
  SavedDocumentArtifactCache,
  savedSourceFingerprintFromHost,
  type DependencySavedSourceSnapshot,
  type RootCurrentSourceSnapshot
} from "@nuinuicad/nui-language/workspace";
import { parsePdf } from "../../test/pdfArtifactInspector";
import { evaluatePreparedRust, prepareRustEvaluation } from "../geometry/rustEvaluationRunner";
import type { EvaluationPayload } from "../geometry/evaluationPayload";
import { RustEvaluationProcess } from "../node/rustEvaluationProcess";
import { buildOutputPlan, evaluateOutputPlan, type OutputPlan } from "./outputCore";

const librarySource = [
  "nui 1",
  "export module Panel() {",
  "  line Seam = segment(start: (0, 0), end: (50, 0))",
  "}"
].join("\n");

const rootSource = [
  "nui 1",
  'import "./lib.nui" as lib',
  "layer selected",
  "group Placed in selected {",
  "  instance Imported = lib::Panel()",
  "  text JapaneseLabel = label(text: \"胸囲 ABCD\\n半身頃\", anchor: (8, 8), size: 4)",
  "  text AsciiLabel = label(text: \"Wide Waist\\nPattern\", anchor: (12, 24), size: 5)",
  "}",
  "layout Both {",
  "  place Placed(at: (45, 120), angle: 37, mirror: both)",
  "}",
  "layout Control {",
  "  place Placed(at: (45, 120), angle: 37, mirror: false)",
  "  place Placed(at: (45, 120), angle: 37, mirror: true)",
  "}",
  "svg BothSvg(layout: Both, layers: [selected], margin: 5)",
  "svg ControlSvg(layout: Control, layers: [selected], margin: 5)",
  "print BothPrint(layout: Both, layers: [selected], paper: a4, orientation: portrait, overlap: 10)"
].join("\n");

let artifactDirectory = "";
let ownsArtifactDirectory = false;
let rust: RustEvaluationProcess | undefined;
let child: ChildProcessWithoutNullStreams | undefined;
let childClosed: Promise<void> | undefined;
let closure: { code: number | null; signal: NodeJS.Signals | null } | undefined;
let childError: string | undefined;

const authoredLabels = [...rootSource.matchAll(/text ([A-Za-z]+) = label\(text: ("(?:\\.|[^"])*"), anchor: \(([-\d.]+), ([-\d.]+)\), size: ([\d.]+)\)/g)].map((match) => ({
  name: match[1]!,
  text: JSON.parse(match[2]!) as string,
  authoredAnchor: { x: Number(match[3]), y: Number(match[4]) },
  fontSizeMm: Number(match[5])
}));
const sourcePlace = rootSource.match(/place Placed\(at: \(([-\d.]+), ([-\d.]+)\), angle: ([-\d.]+), mirror: both\)/);
if (!sourcePlace) throw new Error("#1766 authored place transform is missing from the fixture");
const placeAt = { x: Number(sourcePlace[1]), y: Number(sourcePlace[2]) };
const placeAngleDeg = Number(sourcePlace[3]);
const transformAuthoredPoint = (point: { x: number; y: number }) => {
  const radians = placeAngleDeg * Math.PI / 180;
  return {
    x: placeAt.x + point.x * Math.cos(radians) - point.y * Math.sin(radians),
    y: placeAt.y + point.x * Math.sin(radians) + point.y * Math.cos(radians)
  };
};
const expectedLabelPlacements = authoredLabels.map(({ name, text, authoredAnchor, fontSizeMm }) => ({
  name,
  text,
  fontSizeMm,
  // OutputText.anchor remains the first baseline. Derive it from the authored
  // top-left, then independently apply the ordinary side of the 37° place.
  anchor: transformAuthoredPoint({ x: authoredAnchor.x, y: authoredAnchor.y - fontSizeMm * 0.8 })
}));
const codepointAdvanceMm = (character: string, fontSizeMm: number) => {
  if (/\p{Mark}/u.test(character)) return 0;
  return (character.codePointAt(0)! > 0x2e80 ? 1 : 0.62) * fontSizeMm;
};
const graphemeRunsForLine = (line: string, fontSizeMm: number) => {
  let start = 0;
  return [...new Intl.Segmenter("und", { granularity: "grapheme" }).segment(line)].map(({ segment }) => {
    const advanceMm = [...segment].reduce((sum, character) => sum + codepointAdvanceMm(character, fontSizeMm), 0);
    const run = { text: segment, x: start, advanceMm };
    start += advanceMm;
    return run;
  });
};
const near = (actual: number, expected: number, tolerance = 0.001) =>
  expect(Math.abs(actual - expected), `${actual} != ${expected}`).toBeLessThanOrEqual(tolerance);

const bounded = async <T,>(operation: Promise<T>, label: string, timeoutMs = 20_000): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          rust?.dispose();
          reject(new Error(`#1766 ${label} exceeded ${timeoutMs}ms`));
        }, timeoutMs);
      })
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
};

const importedDocument = async () => {
  const root: RootCurrentSourceSnapshot = {
    kind: "root-current",
    documentId: documentIdFromHost("issue1766-root"),
    normalizedSource: rootSource,
    sourceRevision: 1
  };
  const dependency: DependencySavedSourceSnapshot = {
    kind: "dependency-saved",
    documentId: documentIdFromHost("issue1766-library"),
    normalizedSource: librarySource,
    savedSourceFingerprint: savedSourceFingerprintFromHost(`sha256:${librarySource}`)
  };
  const graph = await buildMultiDocumentImportGraph({
    root,
    cache: new SavedDocumentArtifactCache(),
    declarationContributors: [moduleDeclarationContributor],
    loader: { async loadSavedDependency() { return { status: "loaded" as const, snapshot: dependency }; } }
  });
  expect(graph.valid).toBe(true);
  const moduleSemantics = analyzeMultiDocumentModuleSemantics(graph);
  const moduleContext = createModuleRuntimeContext(graph, moduleSemantics);
  expect(moduleContext.valid).toBe(true);
  const rootNode = graph.nodes.get(root.documentId);
  if (!rootNode) throw new Error("missing issue #1766 root import graph node");
  const compiled = compileDslDocument(rootSource, {
    preparsed: rootNode.artifact.parsed,
    sourceRevision: root.sourceRevision,
    assignedStatementIds: rootNode.artifact.statementIdByStatementIndex,
    moduleRuntimeContext: moduleContext
  });
  if (!isLastGoodDslDocument(compiled)) throw new Error("issue #1766 imported source did not produce a current document");
  expect(compiled.diagnostics.filter(({ severity }) => severity === "error")).toEqual([]);
  return { compiled, dependency };
};

const outputPlan = async (
  compiled: Awaited<ReturnType<typeof importedDocument>>["compiled"],
  output: Parameters<typeof buildOutputPlan>[0]["output"]
): Promise<OutputPlan> => evaluateOutputPlan({
  compiledDocument: compiled,
  output,
  evaluate: async (elements, options) => {
    const prepared = prepareRustEvaluation(elements, options);
    expect(prepared.rustEligible, JSON.stringify({
      elements: elements.map(({ id, name, type }) => ({ id, name, type })),
      textTemplateIds: [...(options.textTemplateEntriesByElementId?.keys() ?? [])],
      textPropertyIds: options.textPropertyBindingEntries?.map(({ elementId }) => elementId)
    })).toBe(true);
    return await bounded(
      evaluatePreparedRust(prepared, async (input) => await rust!.request(input) as EvaluationPayload),
      `Rust evaluation for ${output.name}`
    );
  }
});

describe("Issue 1766 imported Module output and production artifacts", () => {
  beforeAll(() => {
    const configuredDirectory = process.env.ISSUE1766_ARTIFACTS?.trim();
    if (configuredDirectory) {
      artifactDirectory = resolve(configuredDirectory);
      mkdirSync(artifactDirectory, { recursive: true });
    } else {
      artifactDirectory = mkdtempSync(join(tmpdir(), "nuinui-issue1766-"));
      ownsArtifactDirectory = true;
    }
    execFileSync("cargo", ["build", "--quiet", "--manifest-path", "rust-evaluator/Cargo.toml", "--bin", "evaluation_stdio"], {
      cwd: process.cwd(),
      timeout: 120_000,
      stdio: "inherit"
    });
    const binary = resolve(process.env.CARGO_TARGET_DIR ?? "rust-evaluator/target", "debug", process.platform === "win32" ? "evaluation_stdio.exe" : "evaluation_stdio");
    rust = new RustEvaluationProcess(binary, {
      reportDiagnostic: (message) => { childError = message; },
      spawnProcess: ((...args: Parameters<typeof spawn>) => {
        child = spawn("/bin/sh", ["-c", 'ulimit -t 60 || exit 1; exec "$@"', "issue1766-rust", args[0]], { stdio: ["pipe", "pipe", "pipe"] }) as ChildProcessWithoutNullStreams;
        child.once("error", (error) => { childError = String(error); });
        childClosed = new Promise<void>((resolveClosed) => {
          child!.once("close", (code, signal) => {
            closure = { code, signal };
            resolveClosed();
          });
          child!.once("error", () => resolveClosed());
        });
        return child;
      }) as typeof spawn
    });
  }, 130_000);

  afterAll(async () => {
    rust?.dispose();
    if (childClosed) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          childClosed,
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error("#1766 evaluation_stdio close exceeded 5 seconds")), 5_000);
          })
        ]);
      } finally {
        if (timer) clearTimeout(timer);
      }
    }
    if (ownsArtifactDirectory) rmSync(artifactDirectory, { recursive: true, force: true });
    expect(childError).toBeUndefined();
    expect(closure).toBeDefined();
    expect(closure?.code).toBeNull();
    expect(closure?.signal).toBe("SIGTERM");
  }, 10_000);

  it("keeps imported source provenance, matches the two-place control, and exports inspected SVG/PDF", async () => {
    const { compiled, dependency } = await importedDocument();
    const bothSvg = await outputPlan(compiled, compiled.document.svgOutputs.find(({ name }) => name === "BothSvg")!);
    const controlSvg = await outputPlan(compiled, compiled.document.svgOutputs.find(({ name }) => name === "ControlSvg")!);
    const printPlan = await outputPlan(compiled, compiled.document.printOutputs[0]!);
    const ordinary = controlSvg.placements[0]!;
    const mirrored = controlSvg.placements[1]!;
    const expected = [
      ...ordinary.drawables,
      ...mirrored.drawables.filter((drawable) => drawable.kind !== "text")
    ];
    const labels = bothSvg.drawables.filter((drawable) => drawable.kind === "text");
    const importedRuntimeIds = [...(compiled.moduleMaterialization?.originByRuntimeElementId ?? [])]
      .filter(([, origin]) => origin.kind === "moduleBody" && origin.sourceDocumentId === dependency.documentId)
      .map(([runtimeId]) => runtimeId);

    expect(bothSvg.placements).toHaveLength(1);
    expect(controlSvg.placements).toHaveLength(2);
    expect(bothSvg.placements[0]?.mirror).toBe("both");
    expect(bothSvg.drawables).toEqual(expected);
    expect(bothSvg.rustPayload.drawables).toEqual(bothSvg.drawables);
    expect(JSON.stringify(bothSvg.rustPayload)).not.toContain('"mirror":"both"');
    expect(labels.map((drawable) => drawable.name)).toEqual(["JapaneseLabel", "AsciiLabel"]);
    expect(labels.map((drawable) => drawable.text)).toEqual(["胸囲 ABCD\n半身頃", "Wide Waist\nPattern"]);
    expect(labels.every((drawable) => drawable.kind === "text" && drawable.mirrorX === false)).toBe(true);
    for (const [index, expectedLabel] of expectedLabelPlacements.entries()) {
      const drawable = labels[index];
      if (drawable?.kind !== "text") throw new Error(`missing ordinary-side ${expectedLabel.name}`);
      expect(drawable).toMatchObject({
        name: expectedLabel.name,
        text: expectedLabel.text,
        fontSizeMm: expectedLabel.fontSizeMm,
        rotationDeg: 37,
        mirrorX: false
      });
      near(drawable.anchor.x, expectedLabel.anchor.x);
      near(drawable.anchor.y, expectedLabel.anchor.y);
    }
    expect(new Set(labels.map(({ elementId }) => elementId).values()).size).toBe(2);
    expect(importedRuntimeIds).toContain(bothSvg.drawables.find(({ name }) => name === "Seam")?.elementId);
    expect(printPlan.print?.pages.length).toBeGreaterThan(0);
    expect(printPlan.print?.warning).toBeNull();
    expect(printPlan.rustPayload.drawables).toEqual(printPlan.drawables);

    const svgPath = join(artifactDirectory, "output-mirror-both.svg");
    const pdfPath = join(artifactDirectory, "output-mirror-both.pdf");
    expect(await bounded(rust!.exportOutput({ path: svgPath, payload: bothSvg.rustPayload }), "SVG artifact export")).toEqual({ exported: true });
    expect(await bounded(rust!.exportOutput({ path: pdfPath, payload: printPlan.rustPayload }), "PDF artifact export")).toEqual({ exported: true });

    const svgBytes = readFileSync(svgPath);
    const svg = new DOMParser().parseFromString(svgBytes.toString("utf8"), "image/svg+xml");
    expect(svg.querySelector("parsererror")).toBeNull();
    expect(Number.parseFloat(svg.documentElement.getAttribute("width")!)).toBeCloseTo(bothSvg.svg!.widthMm, 2);
    expect(Number.parseFloat(svg.documentElement.getAttribute("height")!)).toBeCloseTo(bothSvg.svg!.heightMm, 2);
    const svgTexts = [...svg.querySelectorAll("text")];
    expect(svgTexts).toHaveLength(2);
    const svgPayload = bothSvg.rustPayload;
    if (svgPayload.kind !== "svg") throw new Error("BothSvg must use the SVG payload");
    for (const [index, expectedLabel] of expectedLabelPlacements.entries()) {
      const node = svgTexts[index]!;
      expect(Number(node.getAttribute("font-size"))).toBe(expectedLabel.fontSizeMm);
      expect(node.getAttribute("xml:space")).toBe("preserve");
      const sourceLines = expectedLabel.text.split("\n");
      const groupedRuns: { y: number; runs: { text: string; x: number; textLength: number | null; lengthAdjust: string | null }[] }[] = [];
      for (const run of node.querySelectorAll(":scope > tspan")) {
        const y = Number(run.getAttribute("y"));
        const previous = groupedRuns.at(-1);
        const value = {
          text: run.textContent ?? "",
          x: Number(run.getAttribute("x")),
          textLength: run.hasAttribute("textLength") ? Number(run.getAttribute("textLength")) : null,
          lengthAdjust: run.getAttribute("lengthAdjust")
        };
        if (!previous || previous.y !== y) groupedRuns.push({ y, runs: [value] });
        else previous.runs.push(value);
      }
      expect(groupedRuns).toHaveLength(sourceLines.length);
      expect(groupedRuns.map(({ runs }) => runs.map(({ text }) => text).join("")).join("\n")).toBe(expectedLabel.text);
      for (const [lineIndex, line] of sourceLines.entries()) {
        const actualLine = groupedRuns[lineIndex]!;
        near(actualLine.y, lineIndex * expectedLabel.fontSizeMm * 1.2, 0.001);
        const expectedRuns = graphemeRunsForLine(line, expectedLabel.fontSizeMm);
        expect(actualLine.runs.map(({ text }) => text)).toEqual(expectedRuns.map(({ text }) => text));
        for (const [runIndex, expectedRun] of expectedRuns.entries()) {
          const actualRun = actualLine.runs[runIndex]!;
          near(actualRun.x, expectedRun.x, 0.001);
          if (expectedRun.advanceMm > 0) {
            near(actualRun.textLength ?? Number.NaN, expectedRun.advanceMm, 0.001);
            expect(actualRun.lengthAdjust).toBe("spacingAndGlyphs");
          } else {
            expect(actualRun.textLength).toBeNull();
          }
        }
      }
      const transform = node.getAttribute("transform");
      const match = /^translate\(([-\d.]+) ([-\d.]+)\) rotate\(([-\d.]+) 0 0\) scale\(([-\d.]+) 1\)$/.exec(transform ?? "");
      expect(match, `${expectedLabel.name} SVG transform`).not.toBeNull();
      near(Number(match![1]), expectedLabel.anchor.x - svgPayload.contentOrigin.x);
      near(Number(match![2]), svgPayload.heightMm - (expectedLabel.anchor.y - svgPayload.contentOrigin.y));
      near(Number(match![3]), -37);
      near(Number(match![4]), 1);
    }

    const pdf = parsePdf(readFileSync(pdfPath));
    expect(pdf.pages).toHaveLength(printPlan.print!.pages.length);
    const pointsPerMm = 72 / 25.4;
    expect(pdf.pages[0]!.box[2]).toBeCloseTo(210 * pointsPerMm, 3);
    expect(pdf.pages[0]!.box[3]).toBeCloseTo(297 * pointsPerMm, 3);
    const textRecords = pdf.pages.flatMap((page, pageIndex) => page.ops.flatMap((operation, operationIndex) => {
      if (operation.op !== "TJ") return [];
      const values = operation.args.find(Array.isArray) as (string | number)[] | undefined;
      const codepoints = values?.filter((value): value is string => typeof value === "string" && /^<[0-9A-Fa-f]{4}>$/.test(value))
        .map((value) => Number.parseInt(value.slice(1, -1), 16)) ?? [];
      if (!codepoints.length) return [];
      const previous = page.ops.slice(0, operationIndex).reverse();
      const matrix = previous.find((candidate) => candidate.op === "Tm")?.args as number[] | undefined;
      const font = previous.find((candidate) => candidate.op === "Tf")?.args as (string | number)[] | undefined;
      return [{ pageIndex, codepoints, matrix, fontSizePt: font?.slice().reverse().find((value) => typeof value === "number") as number | undefined }];
    }));
    const expectedTextLines = expectedLabelPlacements.flatMap((label) => label.text.split("\n").map((line, lineIndex) => ({
      label,
      line,
      lineIndex,
      codepoints: [...line].map((character) => character.codePointAt(0)!)
    })));
    expect(textRecords).toHaveLength(expectedTextLines.length);
    const pageOrigin = printPlan.print!.pages[0]!.origin;
    const radians = 37 * Math.PI / 180;
    const cosine = Math.cos(radians);
    const sine = Math.sin(radians);
    for (const expectedLine of expectedTextLines) {
      const matches = textRecords.filter(({ codepoints }) => JSON.stringify(codepoints) === JSON.stringify(expectedLine.codepoints));
      expect(matches, `${expectedLine.label.name} PDF line ${expectedLine.lineIndex}`).toHaveLength(1);
      const record = matches[0]!;
      expect(record.pageIndex).toBe(0);
      expect(record.matrix).toHaveLength(6);
      const lineY = -expectedLine.lineIndex * expectedLine.label.fontSizeMm * 1.2;
      const expectedMatrix = [
        cosine,
        sine,
        -sine,
        cosine,
        (expectedLine.label.anchor.x - sine * lineY - pageOrigin.x) * pointsPerMm,
        (expectedLine.label.anchor.y + cosine * lineY - pageOrigin.y) * pointsPerMm
      ];
      record.matrix!.forEach((value, matrixIndex) => near(value, expectedMatrix[matrixIndex]!, 0.002));
      near(record.fontSizePt!, expectedLine.label.fontSizeMm * pointsPerMm, 0.002);
    }
  }, 60_000);
});
