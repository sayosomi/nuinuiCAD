import { expect, inject, it } from "vitest";
import { compileDslDocument, createModuleRuntimeContext } from "@nuinuicad/nui-language";
import { analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost, moduleDeclarationContributor, savedSourceFingerprintFromHost } from "@nuinuicad/nui-language/workspace";
import { evaluateElements } from "../src/geometry/evaluate";
import { evaluatePreparedRust, prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { createRustStdioParityClient } from "./evaluationParitySupport";

const points = [
  "point A = coordinate(x: 0, y: 0)",
  "point B = coordinate(x: 10, y: 0)",
  "line L = segment(start: A, end: B)"
];
const copy = (start: string, end: string) =>
  `transformCopy Out(startPoint: ${start}, endPoint: ${end}, parts: [C: L])`;
const chain = "transformCopy Next(startPoint: (0, 0), endPoint: (1, 2), parts: [D: Out.C])";
const savedId = documentIdFromHost("file:///shape.nui");
const savedShape = [
  "nui 1", "export module Shape(base: point, Height: number) {", ...points, copy("A", "base"), "}"
].join("\n");

it.each([
  ["start parameter", ["module Shape(base: point) {", ...points, copy("base", "A"), "}", "example {", "instance Demo = Shape(base: (2, 40))", "}"], [[-2, -40]], []],
  ["end parameter, two instances and two stages", ["module Shape(base: point) {", ...points, copy("A", "base"), chain, "}", "example {", "instance Demo = Shape(base: (2, 40))", "instance Other = Shape(base: (7, 63))", "}"], [[2, 40], [7, 63]], [[3, 42], [8, 65]]],
  ["named caller", ["point Caller = coordinate(x: 2, y: 40)", "module Shape(base: point) {", ...points, copy("A", "base"), "}", "example {", "instance Demo = Shape(base: Caller)", "}"], [[2, 40]], []],
  ["local alias", ["module Shape(base: point) {", ...points, "point Target = from(source: base)", copy("A", "Target"), "}", "example {", "instance Demo = Shape(base: (2, 40))", "}"], [[2, 40]], []],
  ["root literal", [...points, copy("A", "(2, 40)"), chain], [[2, 40]], [[3, 42]]],
  ["formal instance uses a root scalar tuple at its start", ["const Height: number = 32",
    "module Shape(base: point, Height: number) {", ...points, copy("base", "A"), "}",
    "instance One = Shape(base: (Height - 30, Height), Height: 700)"], [[-2, -32]], []],
  ["nested numeric caller with receiver shadow", ["module Shape(base: point, Height: number) {", ...points, copy("A", "base"), "}",
    "module Caller(Height: number) {", "instance Inner = Shape(base: (Height - 38, Height), Height: 999)", "}",
    "example {", "instance One = Caller(Height: 40)", "instance Two = Caller(Height: 63)", "}"], [[2, 40], [25, 63]], []],
  ["forwarded caller point keeps the original binding", ["module Shape(base: point, Size: number) {", ...points, copy("A", "base"), "}",
    "module Relay(source: point, Size: number) {", "instance Inner = Shape(base: source, Size: 800)", "}",
    "module Caller(Size: number) {", "instance Forward = Relay(source: (Size - 10, Size), Size: 500)", "}",
    "instance One = Caller(Size: 25)", "instance Two = Caller(Size: 40)"], [[15, 25], [30, 40]], []],
  ["saved external receiver uses the current local caller", ['import "./shape.nui" as Parts',
    "module Caller(Height: number) {", "instance Inner = Parts::Shape(base: (Height - 38, Height), Height: 999)", "}",
    "instance One = Caller(Height: 40)", "instance Two = Caller(Height: 63)"], [[2, 40], [25, 63]], []],
] as const)("#2632 preserves transformCopy point input: %s", async (_label, lines, first, second) => {
  const root = {
    kind: "root-current" as const, documentId: documentIdFromHost("file:///transform-copy-module-point.nui"),
    normalizedSource: ["nui 1", ...lines].join("\n"), sourceRevision: 1
  };
  const graph = await buildMultiDocumentImportGraph({
    root, loader: { loadSavedDependency: async (importer, path) => importer === root.documentId && path === "./shape.nui"
      ? { status: "loaded", snapshot: { kind: "dependency-saved", documentId: savedId, normalizedSource: savedShape,
          savedSourceFingerprint: savedSourceFingerprintFromHost("shape:1") } }
      : { status: "failed", reason: "missing" } },
    declarationContributors: [moduleDeclarationContributor]
  });
  expect(graph.valid).toBe(true);
  const artifact = graph.nodes.get(root.documentId)!.artifact;
  const compiled = compileDslDocument(root.normalizedSource, {
    sourceRevision: 1, preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex,
    moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph))
  });
  expect(compiled.diagnostics).toEqual([]);
  if (!compiled.document) throw new Error("Missing exact compiled fixture");
  const { elements, evaluationLimitIndex } = compiled.document;
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex });
  const prepared = prepareRustEvaluation(elements, options);
  expect(prepared.rustEligible).toBe(true);
  const prebuiltBinaryPath = inject("rustStdioParityBinaryPath");
  if (typeof prebuiltBinaryPath !== "string" || prebuiltBinaryPath.trim() === "") {
    throw new Error("Missing selection-provisioned Rust stdio evaluator");
  }
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath });
  try {
    for (const evaluation of [evaluateElements(elements, options), await evaluatePreparedRust(prepared, rust.evaluateInput)]) {
      expect(evaluation.errors).toEqual([]);
      expect(evaluation.geometryValueErrors ?? []).toEqual([]);
      for (const [name, expected] of [["C", first], ["D", second]] as const) {
        const parts = elements.filter(element => element.type === "materializedPath" && element.name === name);
        expect(parts).toHaveLength(expected.length);
        for (const [i, element] of parts.entries()) {
          const [x, y] = expected[i]!;
          expect(evaluation.computedGeometry.get(element.id)).toMatchObject({
            kind: "offsetLine", start: { x, y }, end: { x: x + 10, y }, length: 10
          });
        }
      }
    }
  } finally { await rust.dispose(); }
});

it("#2632 does not use a line as a coordinate tuple for a point input", () => {
  const source = ["nui 1", "module Shape(base: point) {", ...points, copy("A", "base"), "}", ...points,
    "instance Wrong = Shape(base: L)"].join("\n");
  const compiled = compileDslDocument(source);
  expect(compiled.diagnostics.length).toBeGreaterThan(0);
  expect(compiled.document?.elements.some(element => element.type === "materializedPath" && element.name === "C") ?? false)
    .toBe(false);
});
