import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { compileDslDocument, createModuleRuntimeContext } from "@nuinuicad/nui-language";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost,
  moduleDeclarationContributor, savedSourceFingerprintFromHost } from "@nuinuicad/nui-language/workspace";
import { buildRustEvaluationInput } from "../src/geometry/rustEvaluationInput";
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

describe("#2469 Module transformation geometry-property slots", () => {
  let rust: ReturnType<typeof createRustStdioParityClient>;
  beforeAll(() => {
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !binary) throw new Error("Missing immutable Rust stdio provision");
    rust = createRustStdioParityClient(repoRoot, { prebuiltBinaryPath: binary });
  }, 30000);
  afterAll(() => rust?.dispose());

  const moduleRecipeSource = (expression: string, instances = true) => [
    "nui 1", "module Shape(dx: number) {",
    "  point P = coordinate(x: dx, y: 0)",
    "  line L = segment(start: (0, 0), end: (20, 0))",
    `  move L(from: (0, 0), to: (${expression}, 0))`,
    "  export { L }", "}",
    ...(instances ? ["instance A = Shape(dx: 3)", "instance B = Shape(dx: 7)"] : [])
  ].join("\n");

  it.each([
    { expression: "P#x", starts: [3, 7], geometry: true, scalar: false },
    { expression: "P#x + 0", starts: [3, 7], geometry: true, scalar: false },
    { expression: "dx", starts: [3, 7], geometry: false, scalar: true },
    { expression: "P#x + dx", starts: [6, 14], geometry: true, scalar: true },
    { expression: "9", starts: [9, 9], geometry: false, scalar: false }
  ])("preserves the exact slot, instance and endpoints for $expression", async ({ expression, starts, geometry, scalar }) => {
    const fixture = fixtureFromSource(moduleRecipeSource(expression), true);
    if (!fixture.compiled) throw new Error("expected canonical source compilation");
    const compiled = fixture.compiled.doc;
    expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const materialization = compiled.moduleMaterialization;
    if (!materialization) throw new Error("expected exact Module materialization");

    const runtimePaths = materialization.runtimeIdentityByElementId;
    const instance = (name: string) => {
      const found = fixture.elements.find(element => element.name === name);
      if (!found) throw new Error(`expected Module instance ${name}`);
      const identity = runtimePaths.get(found.id);
      if (!identity || identity.kind !== "moduleInstance") throw new Error(`expected instance identity for ${name}`);
      const prefix = identity.path;
      const inInstance = (path?: readonly string[]) =>
        path?.length === prefix.length + 1 && prefix.every((part, i) => path[i] === part);
      const elementFor = (name: string) => {
        const one = fixture.elements.find(element => element.name === name && inInstance(runtimePaths.get(element.id)?.path));
        if (!one) throw new Error(`expected exact Module member ${name}`);
        return one;
      };
      const recipe = compiled.runtimeTransformationRecipes?.find(candidate => candidate.construction === "move" &&
        candidate.runtimeInstancePath?.length === prefix.length &&
        prefix.every((part, i) => candidate.runtimeInstancePath?.[i] === part));
      if (!recipe) throw new Error("expected this instance's move recipe");
      return { point: elementFor("P"), line: elementFor("L"), recipe };
    };
    const instances = [instance("A"), instance("B")];
    expect(instances[0]!.recipe.id).not.toBe(instances[1]!.recipe.id);
    const options = optionsFor(fixture);
    const input = buildRustEvaluationInput(fixture.elements, options);
    const wire = input.transformationRecipes;
    if (!wire || !("numericBindings" in wire)) throw new Error("expected canonical recipe wire");
    for (const { point, recipe } of instances) {
      const slots = compiled.transformationNumericBindings?.filter(binding => binding.recipeId === recipe.id) ?? [];
      const payloadSlots = wire.numericBindings.filter(binding => binding.recipeId === recipe.id);
      expect(slots.map(slot => slot.parameterPath)).toEqual(geometry || scalar ? ["endPoint.x"] : []);
      expect(payloadSlots.map(slot => slot.parameterPath)).toEqual(geometry || scalar ? ["endPoint.x"] : []);
      if (geometry || scalar) {
        expect(slots[0]?.binding.typedExpression?.type).toEqual({ kind: "number" });
        expect(slots[0]?.binding.references).toHaveLength(scalar ? 1 : 0);
        expect(payloadSlots[0]?.typedExpression).toEqual(slots[0]?.binding.typedExpression);
      }
      const plan = compiled.typedDependencyGraph?.transformationPlans.find(plan => plan.recipeId === recipe.id);
      expect(plan?.argumentDependencies).toEqual(geometry ? [{ ownerId: point.id, stagePath: ["final"] }] : []);
    }
    const payloads = [evaluateElementsReferencePayload(fixture.elements, options), await rust.evaluateInput(input)];
    for (const payload of payloads) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      instances.forEach(({ line }, i) => expect(result.computedGeometry.get(line.id)).toMatchObject({
        kind: "line", start: { x: starts[i], y: 0 }, end: { x: starts[i]! + 20, y: 0 }
      }));
    }
  }, 30000);

  it.each([true, false])("selects the geometry dependency at its Source use, preceding transform=%s", async preceding => {
    const scale = "  move P(from: (0, 0), to: (0, 0), scale: 2)";
    const fixture = fixtureFromSource([
      "nui 1", "module Shape(dx: number) {",
      "  line P = segment(start: (0, 0), end: (dx, 0))",
      "  line L = segment(start: (0, 0), end: (20, 0))",
      ...(preceding ? [scale] : []),
      "  move L(from: (0, 0), to: (P#length, 0))",
      ...(!preceding ? [scale] : []),
      "  export { L }", "}", "instance A = Shape(dx: 3)", "instance B = Shape(dx: 7)"
    ].join("\n"), true);
    const options = optionsFor(fixture);
    const results = [evaluateElementsReferencePayload(fixture.elements, options), await rust.evaluate(fixture.elements, options)];
    for (const payload of results) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      const byName = (name: string) => fixture.elements.filter(element => element.name === name)
        .map(element => result.computedGeometry.get(element.id));
      const starts = preceding ? [6, 14] : [3, 7];
      expect(byName("P")).toMatchObject([
        { kind: "line", start: { x: 0, y: 0 }, end: { x: 6, y: 0 } },
        { kind: "line", start: { x: 0, y: 0 }, end: { x: 14, y: 0 } }
      ]);
      expect(byName("L")).toMatchObject(starts.map(x => ({
        kind: "line", start: { x, y: 0 }, end: { x: x + 20, y: 0 }
      })));
    }
  }, 30000);

  it("schedules a forward eager property without admitting an unschedulable guarded property slot", async () => {
    const source = (input: string) => [
      "nui 1", "module Shape(dx: number) {",
      "  line L = segment(start: (0, 0), end: (20, 0))",
      `  move L(from: (0, 0), to: (${input}, 0))`,
      "  line P = segment(start: (0, 0), end: (dx, 0))",
      "  export { L }", "}", "instance A = Shape(dx: 3)", "instance B = Shape(dx: 7)"
    ].join("\n");
    const eager = fixtureFromSource(source("P#length"), true);
    expect(eager.compiled?.doc.transformationNumericBindings).toHaveLength(2);
    for (const plan of eager.compiled!.doc.typedDependencyGraph!.transformationPlans) {
      expect(plan.argumentDependencies).toHaveLength(1);
    }
    const options = optionsFor(eager);
    for (const payload of [evaluateElementsReferencePayload(eager.elements, options), await rust.evaluate(eager.elements, options)]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      expect(eager.elements.filter(element => element.name === "L")
        .map(element => result.computedGeometry.get(element.id))).toMatchObject([
        { kind: "line", start: { x: 3, y: 0 }, end: { x: 23, y: 0 } },
        { kind: "line", start: { x: 7, y: 0 }, end: { x: 27, y: 0 } }
      ]);
    }

    const guarded = fixtureFromSource(source("if (true) { P#length } else { 0 }"), true).compiled!.doc;
    expect(guarded.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    const site = guarded.moduleSemanticAnalysis?.definitions.find(definition => definition.name === "Shape")?.bodyStatements
      .find(body => body.statementKind === "transformation")?.scalarExpressions.find(site => site.parameterKey === "endPoint.x");
    expect(site?.expression.references).toEqual([]);
    expect(site?.expression.geometryProperties).toContainEqual(expect.objectContaining({ resolution: "resolved" }));
    expect(guarded.transformationNumericBindings ?? []).toEqual([]);
  }, 30000);

  it("keeps a valid source site in an unused definition without materializing a runtime recipe", () => {
    const { compiled } = fixtureFromSource(moduleRecipeSource("P#x", false), true);
    const doc = compiled!.doc;
    const definition = doc.moduleSemanticAnalysis?.definitions.find(definition => definition.name === "Shape");
    expect(definition?.bodyStatements.find(body => body.statementKind === "transformation")?.scalarExpressions)
      .toContainEqual(expect.objectContaining({ parameterKey: "endPoint.x", expression: expect.objectContaining({
        references: [], geometryProperties: [expect.objectContaining({ resolution: "resolved" })]
      }) }));
    expect(doc.runtimeTransformationRecipes ?? []).toEqual([]);
    expect(doc.transformationNumericBindings ?? []).toEqual([]);
  });

  it("keeps rejecting an unresolved source geometry property", () => {
    expect(() => fixtureFromSource(moduleRecipeSource("Missing#x"), true)).toThrow("module-geometry-property-reference");
  });
});
