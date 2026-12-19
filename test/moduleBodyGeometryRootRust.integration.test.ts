import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, inject, it } from "vitest";
import { compileDslDocument, createModuleRuntimeContext } from "@nuinuicad/nui-language";
import {
  analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost,
  moduleDeclarationContributor, savedSourceFingerprintFromHost
} from "@nuinuicad/nui-language/workspace";
import { evaluateElements } from "../src/geometry/evaluate";
import { evaluatePreparedRust, prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { createRustStdioParityClient } from "./evaluationParitySupport";

it.each(["authoring", "formal-output"] as const)(
  "keeps whole Module-root geometry bound to each saved definition occurrence in TS and Rust (%s)", async sourcePurpose => {
  const library = [
    "nui 1", "line head_dart_lower = segment(start: (40,0), end: (50,0))",
    "export module Face(X: number) {",
    "curve head_dart_lower = bezier(start: (X,0), end: (X + 10,0), startAngle: 0, startLength: 2, endAngle: 180, endLength: 2)",
    "arc Round = arc(center: (X,10), radius: 5, start: 0, end: 90)",
    "line Back = polyline(points: [(X,20), (X + 6,20), (X + 6,22)], closed: false)",
    "path Wire = from(source: Back)",
    "line Straight = segment(start: (X,30), end: (X + 7,30))",
    "group A {", "group Deep {",
    "line head_dart_lower = segment(start: I, end: (30,10))",
    "line Axis = segment(start: (X + 5,-5), end: (X + 5,5))",
    "point I = intersection(line1: module::head_dart_lower, line2: Axis, index: 0, extensions: false)",
    "path RoundRead = from(source: module::Round)",
    "path WireRead = from(source: module::Wire)",
    "line StraightRead = from(source: module::Straight)",
    "point ArcRead = offset(from: RoundRead#start, dx: 0, dy: 0)",
    "point PathRead = offset(from: WireRead#start, dx: 0, dy: 0)",
    "point LineRead = offset(from: StraightRead#start, dx: 0, dy: 0)",
    "}", "}",
    "export { Out: A::Deep::I, CurvePort: module::head_dart_lower, ArcPort: module::Round, PathPort: module::Wire, LinePort: module::Straight }",
    "}"
  ].join("\n");
  const source = [
    "nui 1", 'import "./lib.nui" as lib',
    "line head_dart_lower = segment(start: (80,90), end: (90,90))",
    "module Caller() {",
    "line head_dart_lower = segment(start: (100,190), end: (190,190))",
    "instance F = lib::Face(X: 5)", "instance S = lib::Face(X: 30)",
    "point First = offset(from: F.Out, dx: 1, dy: 2)",
    "point Second = offset(from: S.Out, dx: 1, dy: 2)",
    "point FirstCurve = offset(from: F.CurvePort#start, dx: 0, dy: 0)",
    "point SecondCurve = offset(from: S.CurvePort#start, dx: 0, dy: 0)",
    "point ArcStart = offset(from: F.ArcPort#start, dx: 0, dy: 0)",
    "point PathStart = offset(from: S.PathPort#start, dx: 0, dy: 0)",
    "point LineStart = offset(from: F.LinePort#start, dx: 0, dy: 0)",
    "}", "instance Show = Caller()", "example {", "instance Trial = lib::Face(X: 55)", "}"
  ].join("\n");
  const workspace = await mkdtemp(join(tmpdir(), "nuinui-module-body-"));
  const savedPath = join(workspace, "lib.nui");
  const root = {
    kind: "root-current" as const,
    documentId: documentIdFromHost(pathToFileURL(join(workspace, "main.nui")).href),
    normalizedSource: source, sourceRevision: 1
  };
  const savedId = documentIdFromHost(pathToFileURL(savedPath).href);
  const graph = await (async () => {
    try {
      await writeFile(savedPath, library);
      return await buildMultiDocumentImportGraph({
        root, rootPurpose: sourcePurpose, declarationContributors: [moduleDeclarationContributor],
        loader: { loadSavedDependency: async (importer, path) => importer === root.documentId && path === "./lib.nui"
          ? { status: "loaded", snapshot: { kind: "dependency-saved", documentId: savedId,
              normalizedSource: await readFile(savedPath, "utf8"),
              savedSourceFingerprint: savedSourceFingerprintFromHost("face:1") } }
          : { status: "failed", reason: "missing" } }
      });
    } finally {
      await rm(workspace, { recursive: true, force: true });
    }
  })();
  expect(graph.valid).toBe(true);
  const artifact = graph.nodes.get(root.documentId)!.artifact;
  const runtime = createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph));
  const face = runtime.analysisFor(savedId)?.definitions.find(definition => definition.name === "Face");
  expect(face?.exports.flatMap(entry => entry.kind === "geometry" ? [[entry.name, entry.interfaceType]] : [])).toEqual([
    ["Out", "point"], ["CurvePort", "path"], ["ArcPort", "path"], ["PathPort", "path"], ["LinePort", "line"]
  ]);
  const compiled = compileDslDocument(source, {
    sourcePurpose, sourceRevision: 1, preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex,
    moduleRuntimeContext: runtime
  });
  expect(compiled.diagnostics).toEqual([]);
  if (!compiled.document) throw new Error("Expected complete document");
  const { elements, evaluationLimitIndex } = compiled.document;
  expect(elements.some(element => element.name === "Trial")).toBe(sourcePurpose === "authoring");
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex });
  const prepared = prepareRustEvaluation(elements, options);
  expect(prepared.rustEligible).toBe(true);
  const prebuiltBinaryPath = inject("rustStdioParityBinaryPath");
  if (typeof prebuiltBinaryPath !== "string") throw new Error("Missing selected Rust evaluator");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath });
  try {
    for (const result of [evaluateElements(elements, options), await evaluatePreparedRust(prepared, rust.evaluateInput)]) {
      expect(result.errors).toEqual([]);
      expect(result.geometryValueErrors ?? []).toEqual([]);
      const geometry = [...result.computedGeometry.values()];
      for (const [name, offset, y] of [["ArcRead", 5, 10], ["PathRead", 0, 20], ["LineRead", 0, 30]] as const) {
        const points = geometry.flatMap(item => item.name === name && item.kind === "point" ? [[item.x, item.y]] : []);
        const xs = sourcePurpose === "authoring" ? [5, 30, 55] : [5, 30];
        expect(points).toEqual(xs.map(x => [x + offset, y]));
      }
      for (const [name, x, y] of [
        ["First", 11, 2], ["Second", 36, 2], ["FirstCurve", 5, 0], ["SecondCurve", 30, 0], ["ArcStart", 10, 10], ["PathStart", 30, 20], ["LineStart", 5, 30]
      ] as const) {
        const g = geometry.find(item => item.name === name);
        if (g?.kind !== "point") throw new Error(`Missing point ${name}`);
        expect(g.x).toBeCloseTo(x, 5);
        expect(g.y).toBeCloseTo(y, 5);
      }
    }
  } finally {
    await rust.dispose();
  }
});
