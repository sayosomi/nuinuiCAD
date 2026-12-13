import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { compileDslDocument, createModuleRuntimeContext } from "@nuinuicad/nui-language";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost,
  moduleDeclarationContributor, savedSourceFingerprintFromHost } from "@nuinuicad/nui-language/workspace";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { canUseRustEvaluationForElements } from "../src/geometry/rustEvaluationEligibility";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import {
  createRustStdioParityClient,
  fixtureFromSource,
  isRustEligibleFixture,
  normalizeParityPayload,
  optionsFor
} from "./evaluationParitySupport";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

describe("SAY-451 caller-qualified Module geometry properties over Rust stdio", () => {
  let rustStdio: ReturnType<typeof createRustStdioParityClient> | undefined;

  beforeAll(() => {
    const prebuiltBinaryPath = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof prebuiltBinaryPath !== "string" || !prebuiltBinaryPath) {
      throw new Error("Vitest did not provide a prebuilt Rust evaluation binary path");
    }
    rustStdio = createRustStdioParityClient(repoRoot, { prebuiltBinaryPath });
  }, 30000);

  afterAll(() => rustStdio?.dispose());

  it("matches direct and materialized export length fields per Module instance", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "module Direct() {",
      "  line B = segment(start: (0, 0), end: (9, 12))",
      "  export { B: B }",
      "}",
      "instance I = Direct()",
      "point P = coordinate(x: I.B#length, y: 0)",
      "module Materialized(end: point) {",
      "  line A = segment(start: (0, 0), end: end)",
      "  line B = from(source: A)",
      "  export { B: B }",
      "}",
      "instance First = Materialized(end: (3, 4))",
      "instance Second = Materialized(end: (5, 12))",
      "point FirstLength = coordinate(x: First.B#length, y: 0)",
      "point SecondLength = coordinate(x: Second.B#length, y: 0)"
    ].join("\n"), true);
    if (!fixture.compiled) throw new Error("expected compiled SAY-451 fixture");
    expect(fixture.compiled.doc.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);

    const options = optionsFor(fixture);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    for (const result of [evaluationPayloadToResult(tsPayload), evaluationPayloadToResult(rustPayload)]) {
      expect(result.errors).toEqual([]);
      expect(result.geometryValueErrors ?? []).toEqual([]);
      const geometry = (name: string) => {
        const element = fixture.elements.find((candidate) => candidate.name === name);
        if (!element) throw new Error(`missing geometry ${name}`);
        return result.computedGeometry.get(element.id);
      };
      expect(geometry("P")).toMatchObject({ kind: "point", x: 15, y: 0 });
      expect(geometry("FirstLength")).toMatchObject({ kind: "point", x: 5, y: 0 });
      expect(geometry("SecondLength")).toMatchObject({ kind: "point", x: 13, y: 0 });
    }
  }, 30000);
});

it.each([false, true])("#1967 preserves explicit geometry, scalar, Record and array exports (saved import=%s)", async imported => {
  const provider = [
    imported ? "export record Box(x: number)" : "record Box(x: number)",
    imported ? "export module Provider(n: number) {" : "module Provider(n: number) {",
    "  group result {",
    "    point P = coordinate(x: n, y: 0)",
    "    line L = segment(start: (0, 0), end: (n, 0))",
    "  }",
    "  const G: line = segment(start: (0, 10), end: (n, 10))",
    "  const Amount: number = n + 1",
    "  const Data: Box = Box(x: n)",
    "  const Values: number[] = [n, n + 1, n]",
    "  point Hidden = coordinate(x: 99, y: 99)",
    "  const Points: point[] = [(3, 4), (8, 9)]",
    "  export { tip: result::P, edge: result::L, fixed: G, amount: Amount, data: Data, values: Values, points: Points }",
    "}"
  ];
  const callee = imported ? "defs::Provider" : "Provider";
  const consumer = [
    `instance A = ${callee}(n: 10)`, `instance B = ${callee}(n: 20)`,
    "point AProbe = coordinate(x: A.amount, y: A.data.x)",
    "point BProbe = coordinate(x: B.values[1], y: B.values.length)",
    "point EdgeLengths = coordinate(x: A.edge#length, y: B.edge#length)",
    "line Use = segment(start: A.tip, end: A.fixed#end)",
    "const Alias: point[] = A.points",
    "line FromAlias = segment(start: Alias[0], end: Alias[1])",
    ...(!imported ? [
      "const Selected: point[] = [B.tip, A.edge#end, B.tip]",
      "point FromSelected = coordinate(x: Selected[0]#x, y: Selected[1]#x)",
      "point Repeated = coordinate(x: Selected[2]#x, y: Selected.length)"
    ] : [])
  ];
  const getCompiled = async () => {
    if (!imported) return fixtureFromSource(["nui 1", ...provider, ...consumer].join("\n"), true).compiled!.doc;
    const source = ["nui 1", 'import "./provider.nui" as defs', ...consumer].join("\n");
    const root = { kind: "root-current" as const, sourceRevision: 1, normalizedSource: source,
      documentId: documentIdFromHost("file:///fixture-1967/main.nui") };
    const graph = await buildMultiDocumentImportGraph({
      root, declarationContributors: [moduleDeclarationContributor],
      loader: { loadSavedDependency: async (_importer, request) => request === "./provider.nui"
        ? { status: "loaded", snapshot: { kind: "dependency-saved",
          documentId: documentIdFromHost("file:///fixture-1967/provider.nui"),
          savedSourceFingerprint: savedSourceFingerprintFromHost("fixture-1967-provider"),
          normalizedSource: ["nui 1", ...provider].join("\n") } }
        : { status: "failed", reason: "missing" } }
    });
    const artifact = graph.nodes.get(root.documentId)!.artifact;
    const context = createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph));
    expect(context.valid).toBe(true);
    const compiled = compileDslDocument(source, { preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex,
      sourceRevision: root.sourceRevision, moduleRuntimeContext: context, stagedRootScalarReferenceRoles: true });
    expect(compiled.diagnostics.filter(row => row.severity === "error")).toEqual([]);
    if (!isLastGoodDslDocument(compiled)) throw new Error("missing graph compilation");
    return compiled;
  };
  const compiled = await getCompiled();
  expect(compiled.diagnostics.filter(row => row.severity === "error")).toEqual([]);
  const elements = compiled.document.elements;
  const find = (name: string) => {
    const element = elements.find(row => row.name === name);
    if (!element) throw new Error("Missing fixture element " + name);
    return element.id;
  };
  const options = buildEvaluationOptions({ compiledDocument: compiled,
    evaluationLimitIndex: compiled.document.evaluationLimitIndex });
  expect(canUseRustEvaluationForElements(elements, options)).toBe(true);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !binary) throw new Error("Missing immutable Rust stdio provision");
  const rust = createRustStdioParityClient(repoRoot, { prebuiltBinaryPath: binary });
  try {
    const tsPayload = evaluateElementsReferencePayload(elements, options);
    const rustPayload = await rust.evaluate(elements, options);
    for (const payload of [tsPayload, rustPayload]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      expect(result.computedGeometry.get(find("AProbe"))).toMatchObject({ kind: "point", x: 11, y: 10 });
      expect(result.computedGeometry.get(find("BProbe"))).toMatchObject({ kind: "point", x: 21, y: 3 });
      expect(result.computedGeometry.get(find("EdgeLengths"))).toMatchObject({ kind: "point", x: 10, y: 20 });
      expect(result.computedGeometry.get(find("FromAlias"))).toMatchObject({
        kind: "line", start: { x: 3, y: 4 }, end: { x: 8, y: 9 }
      });
      if (!imported) {
        expect(result.computedGeometry.get(find("FromSelected"))).toMatchObject({ kind: "point", x: 20, y: 10 });
        expect(result.computedGeometry.get(find("Repeated"))).toMatchObject({ kind: "point", x: 20, y: 3 });
      }
      expect(result.computedGeometry.get(find("Use"))).toMatchObject({
        kind: "line", start: { x: 10, y: 0 }, end: { x: 10, y: 10 }, length: 10
      });
    }
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
  } finally {
    await rust.dispose();
  }
}, 30000);
