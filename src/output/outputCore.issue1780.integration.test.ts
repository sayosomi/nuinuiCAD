import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { compileCanonicalText, compileFreshCanonicalText, type LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { compileDslDocument, createModuleRuntimeContext } from "@nuinuicad/nui-language";
import {
  analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost,
  moduleDeclarationContributor, savedSourceFingerprintFromHost
} from "@nuinuicad/nui-language/workspace";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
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
const cornerOffsets = {
  topLeft: [0, 0], bottomLeft: [0, -8.8], topRight: [8, 0],
  bottomRight: [8, -8.8], topCenter: [4, 0], bottomCenter: [4, -8.8]
} as const;
type Case = { name: string; theta: number; phi: number; scale: number; mirror: false | true | "both";
  anchorPosition?: keyof typeof cornerOffsets };
const cases: Case[] = [
  { name: "none", theta: 0, phi: 0, scale: 1, mirror: false },
  { name: "right", theta: 90, phi: 90, scale: 2, mirror: false },
  { name: "right-reflected", theta: 90, phi: 90, scale: 2, mirror: true },
  { name: "oblique", theta: 30, phi: 45, scale: 2, mirror: false },
  { name: "oblique-reflected", theta: 30, phi: 45, scale: 2, mirror: true },
  { name: "oblique-both", theta: 30, phi: 45, scale: 2, mirror: "both" },
  { name: "negative", theta: -30, phi: 0, scale: 1, mirror: false },
  { name: "half", theta: 180, phi: 0, scale: 1, mirror: false },
  ...Object.keys(cornerOffsets).map(anchorPosition => ({
    name: `anchored-${anchorPosition}`, theta: 90, phi: 0, scale: 1, mirror: false as const,
    anchorPosition: anchorPosition as keyof typeof cornerOffsets
  })),
  { name: "anchored-oblique-reflected", theta: 30, phi: 45, scale: 2, mirror: true, anchorPosition: "bottomRight" }
];
const rotate = (x: number, y: number, degrees: number): Point => {
  const a = Math.PI * degrees / 180;
  return { x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a) };
};
const expectedPoint = (x: number, y: number, variant: Case): Point => {
  const [hx, hy] = variant.anchorPosition ? cornerOffsets[variant.anchorPosition] : [0, 0];
  const q = rotate(x - hx, y - hy, variant.theta);
  // A=(7,6), O=(2,3), B=(40,226). Use authored transforms, never the plan.
  const r = rotate((q.x + 5) * (variant.mirror === true ? -1 : 1), q.y + 3, variant.phi);
  return { x: 40 + variant.scale * r.x, y: 226 + variant.scale * r.y };
};
const pointsBounds = (points: readonly Point[]) => {
  const x = points.map(p => p.x), y = points.map(p => p.y);
  return { minX: Math.min(...x), minY: Math.min(...y), maxX: Math.max(...x), maxY: Math.max(...y) };
};
const axisFootprint = (variant: Case): Point[] => {
  const halfStroke = 25.4 / 96 / 2; // one default CSS pixel, converted to physical units
  const sides = variant.mirror === "both" ? [false, true] : [variant.mirror];
  return sides.flatMap(mirror => [[0, 0], [4, 0], [0, -4]].flatMap(([x, y]) => {
    const point = expectedPoint(x!, y!, { ...variant, theta: 0, mirror, anchorPosition: undefined });
    return [-halfStroke, halfStroke].flatMap(dx => [-halfStroke, halfStroke].map(dy => ({ x: point.x + dx, y: point.y + dy })));
  }));
};
const svgFrameFor = (variant: Case) => {
  // Both lines have two positive glyph advances at size 4; the existing SVG
  // guard protects at least two em with a quarter-em gap on each side.
  const glyphRoom = baselines.flatMap(y => [-1, 9].flatMap(x =>
    [y - descent - 1, y + ascent + 1].map(cornerY => expectedPoint(x, cornerY, variant))
  ));
  const bounds = pointsBounds([...axisFootprint(variant), ...glyphRoom]);
  return {
    origin: { x: bounds.minX - 1, y: bounds.minY - 1 },
    width: bounds.maxX - bounds.minX + 2,
    height: bounds.maxY - bounds.minY + 2
  };
};
// A4 portrait with 10 mm overlap has horizontal/vertical strides 190/277.
const pageOriginFor = (column: number, row: number): Point => ({ x: 190 * column - 10, y: 277 * row - 10 });
const near = (actual: number, expected: number, tolerance = 1e-6) => {
  expect(Number.isFinite(actual)).toBe(true);
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);
};
const checkPoint = (actual: Point, expected: Point, tolerance?: number) => {
  near(actual.x, expected.x, tolerance);
  near(actual.y, expected.y, tolerance);
};
const checkA4Clip = (page: ReturnType<typeof parsePdf>["pages"][number]) => {
  const frame = [0, 0, 210 * mmToPt, 297 * mmToPt];
  page.box.forEach((value, i) => near(value, frame[i]!, 0.001));
  const clip = page.ops.find((op, i) => op.op === "re" && page.ops[i + 1]?.op === "W");
  expect(clip?.args).toHaveLength(4);
  clip!.args.forEach((value, i) => near(Number(value), frame[i]!, 0.001));
};
const sourceFor = (variant: Case) =>
  fixture
    .replace("size: 4, angleDeg: 30)\n}\n\ngroup ExportLabelGeometry", `size: 4, angleDeg: ${variant.theta}${variant.anchorPosition ? `, anchorPosition: @${variant.anchorPosition}` : ""})\n}\n\ngroup ExportLabelGeometry`)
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
    const injected = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof injected !== "string" || !isAbsolute(injected)) {
      throw new Error("#1780 requires the provisioned immutable Rust stdio snapshot");
    }
    const binary = realpathSync(injected);
    const pathFromCheckout = relative(resolve(process.cwd()), binary);
    const stat = statSync(binary);
    expect(stat.isFile()).toBe(true);
    expect(stat.mode & 0o111).not.toBe(0);
    expect(stat.mode & 0o222).toBe(0);
    expect(pathFromCheckout === ".." || pathFromCheckout.startsWith(`..${sep}`) || isAbsolute(pathFromCheckout)).toBe(true);
    rust = new RustEvaluationProcess(binary);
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

  const evaluatedLabels = async (doc: LastGoodDslDocument) => {
    const elements = doc.document.elements;
    const evaluationOptions = buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex: doc.document.evaluationLimitIndex });
    const prepared = prepareRustEvaluation(elements, evaluationOptions);
    expect(prepared.rustEligible).toBe(true);
    const outputs = await Promise.all([
      evaluatePreparedRust(prepared, async () => evaluateElementsReferencePayload(elements, evaluationOptions)),
      evaluatePreparedRust(prepared, input => rust.request(input) as Promise<EvaluationPayload>)
    ]);
    return outputs.map(result => {
      expect(result.errors).toEqual([]);
      return [...result.computedGeometry.values()].filter(item => item.kind === "text").map(label => [label.elementId, label] as const);
    });
  };
  const verifyUpdates = async (previous: LastGoodDslDocument, next: LastGoodDslDocument, anglesBefore: number[], anglesAfter: number[]) => {
    const before = await evaluatedLabels(previous);
    const after = await evaluatedLabels(next);
    for (let evaluator = 0; evaluator < before.length; evaluator++) {
      const original = before[evaluator]!;
      const updated = new Map(after[evaluator]!);
      expect(new Set(original.map(([id]) => id)).size).toBe(anglesBefore.length);
      expect(updated.size).toBe(anglesAfter.length);
      const ordered = [...original].sort((a, b) => (a[1].angleDeg ?? 0) - (b[1].angleDeg ?? 0));
      ordered.forEach(([id, label], index) => {
        expect(label.angleDeg).toBe(anglesBefore[index]);
        expect(label.anchor).toMatchObject({ x: 7, y: 6 });
        expect(updated.get(id)).toMatchObject({
          kind: "text", angleDeg: anglesAfter[index],
          anchor: expect.objectContaining({ x: 7, y: 6 })
        });
      });
      expect(ordered.map(([id]) => id)).toEqual(
        [...before[0]!].sort((a, b) => (a[1].angleDeg ?? 0) - (b[1].angleDeg ?? 0)).map(([id]) => id)
      );
    }
  };

  it("updates only affected nested loop occurrences through the real angle-only ancestor/current geometry dependencies", async () => {
    const sourceFor = (bump: number) => [
      "nui 1",
      `const Bump: number = ${bump}`,
      "for i in range(min: 1, max: 2, step: 1) {",
      "  point K = coordinate(x: i * 10 + (i - 1) * Bump, y: 0)",
      "  line OuterAxis = segment(start: (0, 0), end: K)",
      "  for j in range(min: 1, max: 2, step: 1) {",
      "    point Tip = coordinate(x: j, y: 0)",
      "    line InnerAxis = segment(start: (0, 0), end: Tip)",
      '    text Tag = label(text: "AB", anchor: (7, 6), size: 4, angleDeg: OuterAxis#length + InnerAxis#length)',
      "  }",
      "}"
    ].join("\n");
    const before = compileFreshCanonicalText(sourceFor(0), true);
    expect(before.diagnostics).toEqual([]);
    if (!before.doc) throw new Error("Missing loop proof");
    const after = compileCanonicalText(before, sourceFor(5));
    expect(after.diagnostics).toEqual([]);
    // The first outer row's two siblings retain 11/12; only the second row moves 21/22 → 26/27.
    await verifyUpdates(before.doc, after.doc, [11, 12, 21, 22], [11, 12, 26, 27]);
  });

  it("updates a saved imported Module's angle-only dependency without mixing instance identities", async () => {
    const rootId = documentIdFromHost("file:///workspace/label-root.nui");
    const libraryId = documentIdFromHost("file:///workspace/labels.nui");
    const source = [
      "nui 1",
      'import "./labels.nui" as art',
      'instance First = art::Panel(width: 12, adjust: 1, caption: "AB")',
      'instance Second = art::Panel(width: 27, adjust: 0, caption: "AB")'
    ].join("\n");
    const imported = async (
      adjustment: number,
      previous?: { ids: ReadonlyMap<number, string>; library: ReturnType<typeof compileFreshCanonicalText> }
    ) => {
      const savedSource = [
        "nui 1",
        "export module Panel(width: number, adjust: number, caption: string) {",
        `  point Tip = coordinate(x: width + adjust * ${adjustment}, y: 0)`,
        "  line Driver = segment(start: (0, 0), end: Tip)",
        "  point LabelAnchor = coordinate(x: 7, y: 6)",
        "  text Tag = label(text: caption, anchor: LabelAnchor, size: 4, angleDeg: Driver#length)",
        "}"
      ].join("\n");
      const library = previous
        ? compileCanonicalText(previous.library, savedSource)
        : compileFreshCanonicalText(savedSource, true);
      expect(library.diagnostics).toEqual([]);
      if (!library.doc) throw new Error("Missing saved dependency compiler proof");
      const libraryIds = library.doc.statementMap.statementIdByStatementIndex;
      const graph = await buildMultiDocumentImportGraph({
        stagedAuthoredEndpoint: true,
        root: { kind: "root-current", documentId: rootId, normalizedSource: source, sourceRevision: 1 },
        ...(previous ? { rootStatementIdByStatementIndex: previous.ids } : {}),
        savedDependencyStatementIdsForDocument: snapshot => {
          expect(snapshot.documentId).toBe(libraryId);
          expect(snapshot.normalizedSource).toBe(savedSource);
          return libraryIds;
        },
        declarationContributors: [moduleDeclarationContributor],
        loader: { loadSavedDependency: async () => ({
          status: "loaded", snapshot: {
            kind: "dependency-saved", documentId: libraryId, normalizedSource: savedSource,
            savedSourceFingerprint: savedSourceFingerprintFromHost(`saved:${savedSource}`)
          }
        }) }
      });
      const artifact = graph.nodes.get(rootId)?.artifact;
      if (!artifact) throw new Error("Missing graph-backed source");
      const compiled = compileDslDocument(source, {
        preparsed: artifact.parsed,
        stagedRootScalarReferenceRoles: true,
        assignedStatementIds: artifact.statementIdByStatementIndex,
        sourceRevision: 1,
        moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true }))
      });
      expect(compiled.diagnostics).toEqual([]);
      if (!compiled.document || !compiled.statementMap) throw new Error("Missing imported Module label document");
      return { compiled: compiled as LastGoodDslDocument, ids: artifact.statementIdByStatementIndex, library };
    };
    const before = await imported(0);
    const after = await imported(7, before);
    // The root bytes/revision are fixed. The saved source changes only the first occurrence's driver.
    await verifyUpdates(before.compiled, after.compiled, [12, 27], [19, 27]);
  });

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
      const frame = svgFrameFor(variant);
      const origin = frame.origin;
      checkPoint(svg.rustPayload.contentOrigin, origin);
      near(svg.rustPayload.widthMm, frame.width);
      near(svg.rustPayload.heightMm, frame.height);
      const size = /width="([-\d.]+)mm" height="([-\d.]+)mm" viewBox="0 0 ([-\d.]+) ([-\d.]+)"/.exec(svgText);
      if (!size) throw new Error("Missing physical SVG frame");
      [frame.width, frame.height, frame.width, frame.height].forEach((value, i) => near(Number(size[i + 1]), value, 0.001));
      const match = /transform="translate\(([-\d.]+) ([-\d.]+)\) rotate\(([-\d.]+) 0 0\) scale\(([-\d.]+) 1\)">/.exec(svgText);
      if (!match) throw new Error("Missing SVG label transform");
      near(Number(match[1]), lines[0]!.baseline.x - origin.x, 0.001);
      near(Number(match[2]), origin.y + frame.height - lines[0]!.baseline.y, 0.001);
      near(Number(match[3]), -angle, 0.001);
      expect(Number(match[4])).toBe(mirrorX ? -1 : 1);
      expect(svgText).toContain(`<tspan x="0" y="0">AB</tspan><tspan x="0" y="${4.8 * variant.scale}">日本</tspan>`);

      const parsed = parsePdf(await artifact(pdfName, pdf));
      expect(parsed.pages).toHaveLength(1);
      const matrices = parsed.pages[0]!.ops.filter(op => op.op === "Tm");
      expect(matrices).toHaveLength(2);
      const pageOrigin = pageOriginFor(0, 0);
      expect(pdf.print!.pages).toHaveLength(1);
      checkPoint(pdf.print!.pages[0]!.origin, pageOrigin);
      const page = parsed.pages[0]!;
      checkA4Clip(page);
      const clip = rotate(mirrorX ? -1 : 1, 0, angle);
      const vertical = rotate(0, 1, angle);
      matrices.forEach(({ args }, row) => {
        const anchor = lines[row]!.baseline;
        const expected = [clip.x, clip.y, vertical.x, vertical.y,
          (anchor.x - pageOrigin.x) * mmToPt, (anchor.y - pageOrigin.y) * mmToPt];
        args.forEach((actual, component) => near(Number(actual), expected[component]!, 0.001));
      });
      observations.push({ svgName, pdfName, lines, svgOrigin: origin, svgHeight: frame.height, pageOrigin });
    }
    writeFileSync(join(artifacts, "observation.json"), JSON.stringify(observations, null, 2));
  }, 90_000);

  it("uses the rotated transformed line boundary to allocate real A4 pages", async () => {
    const observations = [];
    const cases = [
      { position: "topLeft", threshold: 269, dx: 0, dy: 0 },
      { position: "bottomRight", threshold: 277, dx: -8.8, dy: -8 }
    ] as const;
    for (const { position, threshold, dx, dy } of cases) for (const [offset, rows] of [[-0.001, 1], [0, 1], [0.001, 2]] as const) {
      const y = threshold + offset;
      const source = frozen.replace("anchor: (20, 30), size: 4)",
        `anchor: (20, ${y}), size: 4, angleDeg: 90, anchorPosition: @${position})`);
      expect(source).not.toBe(frozen);
      const plan = await planFor(compile(source), "print");
      const text = plan.drawables.find((d): d is OutputText => d.kind === "text")!;
      near(outputDrawableBounds(text).maxY, y + dy + 8);
      expect(plan.print!.pages).toHaveLength(rows);
      const name = `a4-${position}-${y}.pdf`;
      const parsed = parsePdf(await artifact(name, plan));
      expect(parsed.pages).toHaveLength(rows);
      const pageOrigins = parsed.pages.map((page, row) => {
        const origin = pageOriginFor(0, row);
        checkPoint(plan.print!.pages[row]!.origin, origin);
        checkA4Clip(page);
        const transforms = page.ops.filter(op => op.op === "Tm" && Number(op.args[1]) === 1);
        expect(transforms).toHaveLength(2);
        transforms.forEach(({ args }, i) => {
          const expected = [0, 1, -1, 0, ([23.2, 28][i]! + dx - origin.x) * mmToPt, (y + dy - origin.y) * mmToPt];
          args.forEach((value, component) => near(Number(value), expected[component]!, 0.001));
        });
        return origin;
      });
      observations.push({ name, pageOrigins, starts: [
        { x: 23.2 + dx, y: y + dy }, { x: 23.2 + dx, y: y + dy + 2.48 },
        { x: 28 + dx, y: y + dy }, { x: 28 + dx, y: y + dy + 4 }
      ] });
    }
    writeFileSync(join(artifacts, "boundary-observation.json"), JSON.stringify(observations, null, 2));
  }, 30_000);
});
