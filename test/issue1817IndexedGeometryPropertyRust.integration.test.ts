import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { compileDslDocument, createModuleRuntimeContext, emptyDocument, geometryPropertiesIn } from "@nuinuicad/nui-language";
import { compileCanonicalText, regenerateCanonicalFromModel } from "@nuinuicad/nui-language/document";
import { analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost,
  moduleDeclarationContributor, savedSourceFingerprintFromHost } from "@nuinuicad/nui-language/workspace";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { evaluationPayloadToResult, type EvaluationPayload } from "../src/geometry/evaluationPayload";
import { buildRustEvaluationInput } from "../src/geometry/rustEvaluationInput";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import {
  createRustStdioParityClient,
  fixtureFromSource,
  isRustEligibleFixture,
  normalizeParityPayload,
  optionsFor,
  type EvaluationFixture
} from "./evaluationParitySupport";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
type Fixture = ReturnType<typeof fixtureFromSource>;

const typedBindingFor = (fixture: Fixture, name: string) => {
  const binding = fixture.compiled?.doc.bindingAnalysis?.catalog.bindings.find(
    (candidate) => candidate.kind === "typed" && candidate.name === name
  );
  if (!binding) throw new Error(`missing typed binding ${name}`);
  return binding;
};

const scalarValueFor = (fixture: Fixture, payload: EvaluationPayload, name: string) =>
  evaluationPayloadToResult(payload).computedScalarBindings?.get(typedBindingFor(fixture, name).id);

const sourceFor = (branchFlag: boolean) => [
  "nui 1",
  "line A = segment(start: (0, 0), end: (50, 0))",
  "line B = segment(start: (50, 0), end: (50, 30))",
  "const paths: path[] = [A, B]",
  "const index: number = 1",
  "const count: number = paths.length",
  "const first: number = paths[0]#length",
  "const second: number = paths[1]#length",
  "const dynamic: number = paths[index]#length",
  "const selected: path = paths[0]",
  "const selectedLength: number = selected#length",
  "line Curve = polyline(points: [(0, 0), (30, 0), (30, 40)], closed: false)",
  "const curvePaths: path[] = [Curve]",
  "const indexedCurveLength: number = curvePaths[0]#length",
  `const takeBoth: boolean = ${branchFlag}`,
  "const selectedMany: path[] = if (takeBoth) { [A, B] } else { [A] }",
  "const manyCount: number = selectedMany.length",
  "const manySecond: number = if (takeBoth) { selectedMany[1]#length } else { 7 }",
  "const takeOne: boolean = false",
  "const selectedOne: path[] = if (takeOne) { [A, B] } else { [A] }",
  "const oneCount: number = selectedOne.length",
  "const oneFirst: number = selectedOne[0]#length",
  "module Measure(paths: path[], index: number) {",
  "  const count: number = paths.length",
  "  const selected: number = paths[index]#length",
  "  export { count: count, selected: selected }",
  "}",
  "instance First = Measure(paths: [A, B], index: 0)",
  "instance Second = Measure(paths: [A, B], index: 1)",
  "instance Curved = Measure(paths: [Curve], index: 0)",
  "const moduleFirst: number = First.selected",
  "const moduleSecond: number = Second.selected",
  "const moduleCount: number = Second.count",
  "const moduleCurve: number = Curved.selected"
].join("\n");

const compileSource = (source: string) => compileCanonicalText(
  regenerateCanonicalFromModel(emptyDocument(), 1),
  source, { stagedRootScalarReferenceRoles: true }
);

describe("Issue #1817 indexed geometry collection properties through production Rust", () => {
  let client: ReturnType<typeof createRustStdioParityClient>;

  beforeAll(() => {
    client = createRustStdioParityClient(repoRoot);
  }, 30_000);

  afterAll(() => client?.dispose());

  it.each([true, false])("selects path properties from root and per-instance Module collections (branch %s)", async (branchFlag) => {
    const fixture: EvaluationFixture = fixtureFromSource(sourceFor(branchFlag), true);
    expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);

    const options = optionsFor(fixture);
    const rust = await client.evaluate(fixture.elements, options);
    const reference = evaluateElementsReferencePayload(fixture.elements, options);
    expect(normalizeParityPayload(rust)).toEqual(normalizeParityPayload(reference));

    const typed = fixture.compiled!.doc.scalarProgram!.statements.find(
      (statement) => statement.bindingId === typedBindingFor(fixture, "dynamic").id
    )!;
    const property = geometryPropertiesIn(typed.declaration.initializer).find(
      (candidate) => candidate.geometryCollectionPropertyArgument !== undefined
    );
    expect(property).toBeDefined();
    expect(property).toMatchObject({
      property: "length",
      geometryCollectionDeclaredMemberType: "path",
      geometryCollectionPropertyArgument: {
        expectedGeometryType: "path",
        target: {
          kind: "geometryCollectionIndex",
          geometryType: "path",
          collectionValueId: expect.any(String),
          targetSourceOrder: expect.any(Number),
          index: { kind: "reference" }
        }
      }
    });
    const target = property!.geometryCollectionPropertyArgument!.target;
    expect(target.kind === "geometryCollectionIndex" && options.geometryCollectionNodesByValueId?.has(target.collectionValueId)).toBe(true);

    const expected = {
      count: 2,
      first: 50,
      second: 30,
      dynamic: 30,
      selectedLength: 50,
      indexedCurveLength: 70,
      manyCount: branchFlag ? 2 : 1,
      manySecond: branchFlag ? 30 : 7,
      oneCount: 1,
      oneFirst: 50,
      moduleFirst: 50,
      moduleSecond: 30,
      moduleCount: 2,
      moduleCurve: 70
    };
    expect(evaluationPayloadToResult(reference).errors).toEqual([]);
    expect(evaluationPayloadToResult(rust).errors).toEqual([]);
    for (const [name, value] of Object.entries(expected)) {
      const expectedEvaluation = { status: "ok", value: { kind: "number", value } };
      expect(scalarValueFor(fixture, reference, name), `TypeScript ${name}`).toMatchObject(expectedEvaluation);
      expect(scalarValueFor(fixture, rust, name), `Rust ${name}`).toMatchObject(expectedEvaluation);
    }
  }, 30_000);

  it.each([
    ["-1", "negative"],
    ["1 / 2", "fractional"],
    ["1 + 1", "out of range"]
  ])("keeps the established invalid-index error for a %s selector (%s)", async (index, label) => {
    const fixture = fixtureFromSource([
      "nui 1",
      "line A = segment(start: (0, 0), end: (50, 0))",
      "line B = segment(start: (50, 0), end: (50, 30))",
      "const paths: path[] = [A, B]",
      `const index: number = ${index}`,
      "const selectedLength: number = paths[index]#length"
    ].join("\n"), true);
    expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);

    const options = optionsFor(fixture);
    const rust = await client.evaluate(fixture.elements, options);
    const reference = evaluateElementsReferencePayload(fixture.elements, options);
    expect(normalizeParityPayload(rust)).toEqual(normalizeParityPayload(reference));
    for (const [engine, payload] of [["TypeScript", reference], ["Rust", rust]] as const) {
      expect(scalarValueFor(fixture, payload, "selectedLength"), `${engine} ${label} selector`).toMatchObject({
        status: "error",
        issueCode: "evaluation-collection-index-invalid"
      });
    }
  }, 30_000);

  it("keeps covariant, Module, optional-match, and record-index paths distinct", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "record Pair(xs: number[], tag: number)",
      "const firstPair: Pair = Pair(xs: [5, 11], tag: 91)",
      "const secondPair: Pair = Pair(xs: [7, 13], tag: 101)",
      "const rows: Pair[] = [firstPair, secondPair]",
      "line A = segment(start: (0, 0), end: (50, 0))",
      "line B = segment(start: (50, 0), end: (50, 30))",
      "const lines: line[] = [A, B]",
      "const covariantPaths: path[] = lines",
      "const covarianceSecond: number = covariantPaths[1]#length",
      "module Measure(input: line[], pick: number, maybeLines: line[]?, maybePaths: path[]?, rows: Pair[]) {",
      "  const localPaths: path[] = input",
      "  const localSelected: number = localPaths[pick]#length",
      "  const paths: path[] = localPaths",
      "  const lineMatch: number = match maybeLines { none => 7 some selected => selected[pick]#length }",
      "  const pathMatch: number = match maybePaths { none => 8 some selected => selected[pick]#length }",
      "  const recordTag: number = rows[1].tag",
      "  const recordField: number = rows[1].xs[1]",
      "  export { localSelected: localSelected, paths: paths, lineMatch: lineMatch, pathMatch: pathMatch, recordTag: recordTag, recordField: recordField }",
      "}",
      "instance Use = Measure(input: lines, pick: 1, maybeLines: lines, maybePaths: lines, rows: rows)",
      "instance Empty = Measure(input: lines, pick: 3, maybeLines: none, maybePaths: none, rows: rows)",
      "const moduleLocal: number = Use.localSelected",
      "const qualifiedExport: number = Use.paths[0]#length",
      "const matchedLine: number = Use.lineMatch",
      "const matchedPath: number = Use.pathMatch",
      "const matchedNoneLine: number = Empty.lineMatch",
      "const matchedNonePath: number = Empty.pathMatch",
      "const recordTag: number = Use.recordTag",
      "const recordField: number = Use.recordField",
      "const wholeLength: number = covariantPaths.length"
    ].join("\n"), true);
    expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);

    const options = optionsFor(fixture);
    const rust = await client.evaluate(fixture.elements, options);
    const reference = evaluateElementsReferencePayload(fixture.elements, options);
    expect(normalizeParityPayload(rust)).toEqual(normalizeParityPayload(reference));

    const expected = {
      covarianceSecond: 30,
      moduleLocal: 30,
      qualifiedExport: 50,
      matchedLine: 30,
      matchedPath: 30,
      matchedNoneLine: 7,
      matchedNonePath: 8,
      recordTag: 101,
      recordField: 13,
      wholeLength: 2
    };
    expect(evaluationPayloadToResult(reference).errors).toEqual([]);
    expect(evaluationPayloadToResult(rust).errors).toEqual([]);
    for (const [name, value] of Object.entries(expected)) {
      const expectedEvaluation = { status: "ok", value: { kind: "number", value } };
      expect(scalarValueFor(fixture, reference, name), `TypeScript ${name}`).toMatchObject(expectedEvaluation);
      expect(scalarValueFor(fixture, rust, name), `Rust ${name}`).toMatchObject(expectedEvaluation);
    }

    const propertyFor = (name: string, elementName: string, memberType: string) => {
      const properties = fixture.compiled!.doc.scalarProgram!.statements.flatMap((statement) =>
        geometryPropertiesIn(statement.declaration.initializer)
      );
      const property = properties.find((candidate) =>
        candidate.elementName === elementName &&
        candidate.geometryCollectionDeclaredMemberType === memberType &&
        candidate.geometryCollectionPropertyArgument !== undefined
      );
      expect(property, `compiled geometry property ${name}`).toBeDefined();
      return property!;
    };
    const compilerCases = [
      ["covarianceSecond", "covariantPaths", "path"],
      ["localSelected", "localPaths", "path"],
      ["qualifiedExport", "Use.paths", "path"],
      ["lineMatch", "selected", "line"],
      ["pathMatch", "selected", "path"]
    ] as const;
    for (const [name, elementName, memberType] of compilerCases) {
      const property = propertyFor(name, elementName, memberType);
      expect(property.geometryCollectionDeclaredMemberType, name).toBe(memberType);
      const target = property.geometryCollectionPropertyArgument!.target;
      expect(target).toMatchObject({
        kind: "geometryCollectionIndex",
        geometryType: "path",
        collectionValueId: expect.any(String),
        targetSourceOrder: expect.any(Number),
        index: expect.any(Object)
      });
      if (name === "qualifiedExport") {
        expect(target.collectionValueId).toContain("module-collection:");
        expect(options.geometryCollectionNodesByValueId?.has(target.collectionValueId)).toBe(true);
      }
      if (name === "lineMatch" || name === "pathMatch") {
        expect(target.collectionValueId).toContain("module-collection-binder:");
      }
    }
  }, 30_000);

  it("rejects point member length and unsupported indexed match-binder properties", () => {
    const invalidPointLength = compileSource([
      "nui 1",
      "const points: point[] = [(0, 0), (3, 4)]",
      "const invalid: number = points[0]#length"
    ].join("\n"));
    expect(invalidPointLength.status).toBe("fatal");
    expect(invalidPointLength.diagnostics.filter((diagnostic) => diagnostic.severity === "error").map((diagnostic) => diagnostic.code))
      .toContain("geometry-property-invalid");

    const invalidMatchAngle = compileSource([
      "nui 1",
      "module Measure(values: path[]?) {",
      "  const angle: number = match values { none => 0 some selected => selected[0]#startAngleDeg }",
      "  export { angle: angle }",
      "}",
      "line A = segment(start: (0, 0), end: (10, 0))",
      "instance Use = Measure(values: [A])"
    ].join("\n"));
    expect(invalidMatchAngle.status).toBe("fatal");
    expect(invalidMatchAngle.diagnostics.filter((diagnostic) => diagnostic.severity === "error").map((diagnostic) => diagnostic.code))
      .toContain("module-unknown-geometry-property");
  });
});

describe("Issue #2304 indexed point collection properties through production Rust", () => {
  let client: ReturnType<typeof createRustStdioParityClient>;
  beforeAll(() => { client = createRustStdioParityClient(repoRoot); }, 30_000);
  afterAll(() => client?.dispose());

  const points = [
    "nui 1",
    "point First = coordinate(x: 10, y: 20)",
    "point Second = coordinate(x: 30, y: 40)",
    "const Points: point[] = [First, Second]"
  ];

  const checkPointArguments = (
    input: ReturnType<typeof buildRustEvaluationInput>,
    options: ReturnType<typeof optionsFor>,
    targetId: string
  ) => {
    const entries = input.scalarExpressionPayload!.numericBindings.filter((entry) => entry.elementId === targetId);
    expect(entries.map((entry) => entry.parameterKey).sort()).toEqual(["x", "y"]);
    const collectionIds = entries.map(({ typedExpression, parameterKey }) => {
      const properties = geometryPropertiesIn(typedExpression!);
      expect(properties).toHaveLength(1);
      expect(properties[0]).toMatchObject({
        elementId: null, property: parameterKey, geometryCollectionDeclaredMemberType: "point",
        geometryCollectionPropertyArgument: {
          expectedGeometryType: "point", target: { kind: "geometryCollectionIndex", geometryType: "point",
            index: { kind: "numberLiteral", value: 1 } }
        }
      });
      const selected = properties[0]!.geometryCollectionPropertyArgument!.target!;
      if (selected.kind !== "geometryCollectionIndex") throw new Error("missing indexed point target");
      expect(options.geometryCollectionNodesByValueId?.has(selected.collectionValueId)).toBe(true);
      return selected.collectionValueId;
    });
    expect(new Set(collectionIds).size).toBe(1);
  };

  const verify = async (lines: string[], x: number, y: number, scalar?: Readonly<Record<string, number>>, expectPointArguments = false,
    authoredRoles = true, declarativeOrder?: readonly string[]) => {
    const fixture = fixtureFromSource(lines.join("\n"), authoredRoles ? true : undefined);
    expect(fixture.compiled?.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    const target = fixture.elements.find((element) => element.name === "Target");
    expect(target).toBeDefined();
    const options = optionsFor(fixture);
    const input = buildRustEvaluationInput(fixture.elements, options);
    if (expectPointArguments) checkPointArguments(input, options, target!.id);
    if (declarativeOrder) {
      expect(input.scalarProgram).toBeDefined();
      expect(input.bindingVersions).toBeUndefined();
    }
    const payloads = [
      ["TypeScript", evaluateElementsReferencePayload(fixture.elements, options)],
      ["Rust", await client.evaluateInput(input)]
    ] as const;
    for (const [engine, payload] of payloads) {
      const result = evaluationPayloadToResult(payload);
      expect.soft(result.errors, engine).toEqual([]);
      expect.soft(result.computedGeometry.get(target!.id), engine).toMatchObject({ kind: "point", x, y });
      if (declarativeOrder) {
        expect([...result.computedGeometry.values()].map(geometry => geometry.name), engine).toEqual(declarativeOrder);
        expect([...(result.preMutationGeometry?.values() ?? [])].map(geometry => geometry.name), engine).toEqual(declarativeOrder);
      }
      for (const [name, value] of Object.entries(scalar ?? {})) {
        expect.soft(scalarValueFor(fixture, payload, name), `${engine} ${name}`).toMatchObject({
          status: "ok", value: { kind: "number", value }
        });
      }
    }
    // The consumer treats enabled IDs as a Set, not a traversal order.
    const parityView = (payload: EvaluationPayload) => normalizeParityPayload({
      ...payload, effectiveEnabledElementIds: [...(payload.effectiveEnabledElementIds ?? [])].sort()
    });
    expect(parityView(payloads[0][1])).toEqual(parityView(payloads[1][1]));
  };

  it.each([
    ["dynamic zero", "i", 0, 13, 24],
    ["dynamic one", "i", 1, 33, 44],
    ["literal one", "1", 0, 33, 44]
  ])("evaluates the selected point coordinates in a drawable (%s)", async (_label, index, i, x, y) => {
    await verify([...points, `const i: number = ${i}`,
      `point Target = coordinate(x: Points[${index}]#x + 3, y: Points[${index}]#y + 4)`
    ], x, y);
  });

  it("evaluates both typed scalar properties and the dependent drawable", async () => {
    await verify([...points, "const i: number = 1",
      "const xx: number = Points[i]#x",
      "const yy: number = Points[i]#y",
      "point Target = coordinate(x: xx + 3, y: yy + 4)"
    ], 33, 44, { xx: 30, yy: 40 });
  });

  it("carries the same canonical collection and typed index through both drawable axes", async () => {
    const fixture = fixtureFromSource([...points, "const i: number = 1",
      "point Target = coordinate(x: Points[i]#x, y: Points[i]#y)"
    ].join("\n"), true);
    const target = fixture.elements.find((element) => element.name === "Target")!;
    const options = optionsFor(fixture);
    const input = buildRustEvaluationInput(fixture.elements, options);
    const entries = input.scalarExpressionPayload!.numericBindings.filter((entry) => entry.elementId === target.id);
    expect(entries.map((entry) => entry.parameterKey).sort()).toEqual(["x", "y"]);
    const bindingId = typedBindingFor(fixture, "i").id;
    const members = entries.map(({ typedExpression, parameterKey }) => {
      const property = geometryPropertiesIn(typedExpression!)[0]!;
      expect(property).toMatchObject({
        elementId: null, property: parameterKey, geometryCollectionDeclaredMemberType: "point",
        geometryCollectionPropertyArgument: {
          expectedGeometryType: "point", target: { kind: "geometryCollectionIndex", geometryType: "point",
            collectionLength: 2, index: { kind: "reference", bindingId } }
        }
      });
      const selected = property.geometryCollectionPropertyArgument!.target!;
      expect(selected.kind).toBe("geometryCollectionIndex");
      if (selected.kind !== "geometryCollectionIndex") throw new Error("no selected collection");
      expect(options.geometryCollectionNodesByValueId?.has(selected.collectionValueId)).toBe(true);
      return selected.collectionValueId;
    });
    expect(new Set(members).size).toBe(1);
    const endpoints = input.scalarExpressionPayload!.conditionalDependencyGraph!.edges
      .filter((edge) => edge.from.id === target.id).map((edge) => edge.to);
    expect(endpoints).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "binding", id: bindingId }),
      ...fixture.elements.filter(({ name }) => name === "First" || name === "Second").map(({ id }) =>
        expect.objectContaining({ kind: "geometry-stage", ownerId: id, stagePath: ["final"] })
      )
    ]));
    const forged = structuredClone(input);
    for (const entry of forged.scalarExpressionPayload!.numericBindings) {
      const argument = geometryPropertiesIn(entry.typedExpression!)[0]?.geometryCollectionPropertyArgument?.target;
      if (argument?.kind === "geometryCollectionIndex") Object.assign(argument, { collectionValueId: "unavailable" });
    }
    const result = await client.evaluateInput(forged);
    expect(evaluationPayloadToResult(result).computedGeometry.has(target.id)).toBe(false);
  });

  it("preserves selected point identity across Module parameters, optional matches, and exports", async () => {
    await verify([...points,
      "module Read(input: point[], i: number, maybe: point[]?) {",
      "  const local: point[] = input",
      "  const values: point[] = local",
      "  const x: number = local[i]#x",
      "  const y: number = match maybe { none => 7 some selected => selected[i]#y }",
      "  export { values: values, x: x, y: y }",
      "}",
      "instance One = Read(input: Points, i: 0, maybe: Points)",
      "instance Two = Read(input: [Second, First], i: 0, maybe: none)",
      "const xx: number = One.x",
      "const yy: number = One.y",
      "const swapped: number = Two.x",
      "const absent: number = Two.y",
      "const qualified: number = One.values[1]#y",
      "point Target = coordinate(x: xx + 3 + swapped - 30, y: yy + 4 + qualified - 40 + absent - 7)"
    ], 13, 24, { xx: 10, yy: 20, swapped: 30, absent: 7, qualified: 40 });
  });

  it("uses the published point collection directly in both drawable axes", async () => {
    await verify([...points,
      "module Read(input: point[]) {",
      "  const values: point[] = input", "  export { values: values }",
      "}",
      "instance One = Read(input: Points)",
      "point Target = coordinate(x: One.values[1]#x + 3, y: One.values[1]#y + 4)"
    ], 33, 44, undefined, true);
  });

  it("reads x and y from inline coordinate members rather than drawable IDs", async () => {
    await verify(["nui 1",
      "const Inline: point[] = [(10, 20), (30, 40)]",
      "const i: number = 1",
      "const xx: number = Inline[i]#x",
      "const yy: number = Inline[i]#y",
      "point Target = coordinate(x: xx + 3, y: yy + 4)"
    ], 33, 44, { xx: 30, yy: 40 });
  });

  it("evaluates the indexed point exported by an imported Module", async () => {
    const source = [...points.slice(0, 1), 'import "./library.nui" as lib', ...points.slice(1),
      "instance One = lib::Read(input: Points)",
      "const xx: number = One.values[1]#x",
      "const yy: number = One.values[1]#y",
      "point Target = coordinate(x: xx + 3, y: yy + 4)",
      "point Direct = coordinate(x: One.values[1]#x + 3, y: One.values[1]#y + 4)"
    ].join("\n");
    const library = [
      "nui 1",
      "export module Read(input: point[]) {",
      "  const values: point[] = input",
      "  export { values: values }",
      "}"
    ].join("\n");
    const rootId = documentIdFromHost("/issue2304/root.nui");
    const graph = await buildMultiDocumentImportGraph({
      root: { kind: "root-current", documentId: rootId, normalizedSource: source, sourceRevision: 1 },
      loader: {
        async loadSavedDependency() {
          return { status: "loaded", snapshot: {
            kind: "dependency-saved", documentId: documentIdFromHost("/issue2304/library.nui"),
            normalizedSource: library, savedSourceFingerprint: savedSourceFingerprintFromHost("issue2304-library")
          } };
        }
      },
      declarationContributors: [moduleDeclarationContributor], stagedAuthoredEndpoint: true
    });
    expect(graph.valid).toBe(true);
    const artifact = graph.nodes.get(rootId)!.artifact;
    const compiled = compileDslDocument(source, {
      preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex, sourceRevision: 1,
      stagedRootScalarReferenceRoles: true,
      moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true }))
    });
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const elements = compiled.document!.elements;
    const target = elements.find((element) => element.name === "Target")!;
    const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: compiled.document!.evaluationLimitIndex });
    const payload = buildRustEvaluationInput(elements, options);
    expect(payload.bindingVersions).toBeDefined();
    expect(payload.scalarProgram).toBeUndefined();
    const direct = elements.find((element) => element.name === "Direct")!;
    checkPointArguments(payload, options, direct.id);
    for (const [engine, result] of [
      ["TypeScript", evaluateElementsReferencePayload(elements, options)],
      ["Rust", await client.evaluateInput(payload)]
    ] as const) {
      const evaluated = evaluationPayloadToResult(result);
      expect(evaluated.errors, engine).toEqual([]);
      for (const point of [target, direct]) {
        expect(evaluated.computedGeometry.get(point.id), engine).toMatchObject({ kind: "point", x: 33, y: 44 });
      }
    }
  });

  it("keeps indexed expression and lazy branch payload order", async () => {
    await verify([...points, "const i: number = 0", "const bad: number = -1",
      "const reordered: point[] = [Second, First, Second]",
      "const xx: number = reordered[i + 1]#x",
      "const yy: number = reordered[2]#y",
      "const choose: boolean = true",
      "const lazy: number = if (choose) { Points[0]#x } else { Points[bad]#x }",
      "const count: number = reordered.length",
      "point Target = coordinate(x: xx + 3, y: yy + 4)"
    ], 13, 44, { xx: 10, yy: 40, lazy: 10, count: 3 }, false, true, ["Second", "First", "Target"]);
  });

  it.each([
    ["-1", "evaluation-collection-index-invalid"],
    ["1 / 2", "evaluation-collection-index-invalid"],
    ["1 + 1", "evaluation-collection-index-invalid"],
    [`1${"0".repeat(308)} * 2`, "evaluation-non-finite-result"]
  ])("refuses an invalid evaluated point index (%s) without drawing Target", async (index, issueCode) => {
    const fixture = fixtureFromSource([...points, `const i: number = ${index}`,
      "const xx: number = Points[i]#x",
      "point Target = coordinate(x: xx, y: 0)"
    ].join("\n"), true);
    const target = fixture.elements.find((element) => element.name === "Target")!;
    const options = optionsFor(fixture);
    const input = buildRustEvaluationInput(fixture.elements, options);
    for (const [engine, payload] of [
      ["TypeScript", evaluateElementsReferencePayload(fixture.elements, options)],
      ["Rust", await client.evaluateInput(input)]
    ] as const) {
      expect(scalarValueFor(fixture, payload, "xx"), engine).toMatchObject({
        status: "error", issueCode
      });
      expect(evaluationPayloadToResult(payload).computedGeometry.has(target.id), engine).toBe(false);
    }
  });

  it("rejects a point property on an unresolved optional or nonexistent qualified member", () => {
    for (const lines of [
      [...points, "const maybe: point[]? = Points", "const xx: number = maybe[0]#x"],
      [...points, "module Read() {", "  const x: number = 1", "  export { x: x }", "}", "instance One = Read()",
        "const xx: number = One.missing[0]#x"],
      ...["One::values[1]#x", "One#values[1]#x", "One.values[false]#x"].map(spelling => [
        ...points, "module Read(input: point[]) {", "  const values: point[] = input", "  export { values: values }", "}",
        "instance One = Read(input: Points)", `const xx: number = ${spelling}`
      ])
    ]) {
      const result = compileSource(lines.join("\n"));
      expect(result.status).toBe("fatal");
      expect(result.diagnostics.some((diagnostic) => diagnostic.severity === "error")).toBe(true);
    }
  });

  it.each(["length", "secret"])("rejects unsupported indexed point property %s", (property) => {
    const result = compileSource([...points, `const xx: number = Points[1]#${property}`].join("\n"));
    expect(result.status).toBe("fatal");
    expect(result.diagnostics.some((diagnostic) => diagnostic.severity === "error")).toBe(true);
  });

  it.each([[0, 13, 24], [1, 33, 44]])("keeps indexed geometry offsets working (%s)", async (i, x, y) => {
    await verify([...points, `const i: number = ${i}`, "point Target = offset(from: Points[i], dx: 3, dy: 4)"], x, y);
  });

  it("keeps aliased selected point properties working", async () => {
    await verify([...points, "const i: number = 1", "const Alias: point = Points[i]",
      "point Target = coordinate(x: Alias#x + 3, y: Alias#y + 4)"
    ], 33, 44);
  });

  it("keeps generated occurrence properties distinct from point collection properties", async () => {
    await verify(["nui 1",
      "for k in range(min: 0, max: 1, step: 1) {",
      "  point Mark = coordinate(x: 10 + k * 20, y: 20 + k * 20)",
      "}",
      "const i: number = 1",
      "point Target = coordinate(x: Mark[i]#x + 3, y: Mark[i]#y + 4)"
    ], 33, 44);
  });
});
