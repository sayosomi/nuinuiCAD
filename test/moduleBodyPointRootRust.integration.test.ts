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

it("uses the defining Module's ordinary point in two calls from a saved import, including direct export", async () => {
  const library = [
    "nui 1", "point top = coordinate(x: 400, y: 50)",
    "module Small(base: point) {", "point N = offset(from: base, dx: 1, dy: 2)", "export { N }", "}",
    "export module Face(X: number) {", "point top = coordinate(x: X, y: 0)",
    "group A {", "group notch {", "instance top = Small(base: module::top)",
    "point P = offset(from: top.N, dx: 0, dy: 0)",
    "point Q = offset(from: module::top, dx: 2, dy: 3)",
    'text Label = label(anchor: module::top, text: "Tag", size: 2)', "}", "}",
    "group Near {", "point top = coordinate(x: 66, y: 2)",
    "point Own = offset(from: top, dx: 1, dy: 1)", "}",
    "export { Out: A::notch::P, Shift: A::notch::Q, top: module::top, Bare: Near::Own }", "}"
  ].join("\n");
  const source = [
    "nui 1", 'import "./lib.nui" as lib', "point top = coordinate(x: 800, y: 99)",
    "module Caller() {", "point top = coordinate(x: 900, y: 87)",
    "instance First = lib::Face(X: 5)", "instance Second = lib::Face(X: 30)",
    "point F = offset(from: First.Out, dx: 0, dy: 0)", "point S = offset(from: Second.Out, dx: 0, dy: 0)",
    "point FirstPort = offset(from: First.top, dx: 0, dy: 0)",
    "point SecondPort = offset(from: Second.top, dx: 0, dy: 0)",
    "point FirstShift = offset(from: First.Shift, dx: 0, dy: 0)",
    "point SecondShift = offset(from: Second.Shift, dx: 0, dy: 0)",
    "point Bare = offset(from: First.Bare, dx: 0, dy: 0)",
    "}", "instance C = Caller()", "point FileRoot = offset(from: ::top, dx: 0, dy: 0)"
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
        root, declarationContributors: [moduleDeclarationContributor],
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
  const compiled = compileDslDocument(source, {
    sourceRevision: 1, preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex,
    moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph))
  });
  expect(compiled.diagnostics).toEqual([]);
  if (!compiled.document) throw new Error("Expected complete document");
  const { elements, evaluationLimitIndex } = compiled.document;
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
      for (const [name, x, y] of [
        ["F", 6, 2], ["S", 31, 2], ["FirstPort", 5, 0], ["SecondPort", 30, 0],
        ["FirstShift", 7, 3], ["SecondShift", 32, 3], ["FileRoot", 800, 99], ["Bare", 67, 3]
      ] as const) expect(geometry.find(item => item.name === name)).toMatchObject({ kind: "point", x, y });
      expect(geometry.filter(item => item.kind === "text").map(item => ({ x: item.anchor.x, y: item.anchor.y })))
        .toEqual([{ x: 5, y: 0 }, { x: 30, y: 0 }]);
    }
  } finally {
    await rust.dispose();
  }
});
