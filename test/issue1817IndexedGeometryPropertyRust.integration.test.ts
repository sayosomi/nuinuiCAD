import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { emptyDocument, geometryPropertiesIn } from "@nuinuicad/nui-language";
import { compileCanonicalText, regenerateCanonicalFromModel } from "@nuinuicad/nui-language/document";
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
  "const first: number = paths[0].length",
  "const second: number = paths[1].length",
  "const dynamic: number = paths[index].length",
  "const selected: path = paths[0]",
  "const selectedLength: number = selected.length",
  "line Curve = polyline(points: [(0, 0), (30, 0), (30, 40)], closed: false)",
  "const curvePaths: path[] = [Curve]",
  "const indexedCurveLength: number = curvePaths[0].length",
  `const takeBoth: boolean = ${branchFlag}`,
  "const selectedMany: path[] = if (takeBoth) { [A, B] } else { [A] }",
  "const manyCount: number = selectedMany.length",
  "const manySecond: number = if (takeBoth) { selectedMany[1].length } else { 7 }",
  "const takeOne: boolean = false",
  "const selectedOne: path[] = if (takeOne) { [A, B] } else { [A] }",
  "const oneCount: number = selectedOne.length",
  "const oneFirst: number = selectedOne[0].length",
  "module Measure(paths: path[], index: number) {",
  "  export const count: number = paths.length",
  "  export const selected: number = paths[index].length",
  "}",
  "instance First = Measure(paths: [A, B], index: 0)",
  "instance Second = Measure(paths: [A, B], index: 1)",
  "instance Curved = Measure(paths: [Curve], index: 0)",
  "const moduleFirst: number = First::selected",
  "const moduleSecond: number = Second::selected",
  "const moduleCount: number = Second::count",
  "const moduleCurve: number = Curved::selected"
].join("\n");

const compileSource = (source: string) => compileCanonicalText(
  regenerateCanonicalFromModel(emptyDocument(), 1),
  source
);

describe("Issue #1817 indexed geometry collection properties through production Rust", () => {
  let client: ReturnType<typeof createRustStdioParityClient>;

  beforeAll(() => {
    client = createRustStdioParityClient(repoRoot);
  }, 30_000);

  afterAll(() => client?.dispose());

  it.each([true, false])("selects path properties from root and per-instance Module collections (branch %s)", async (branchFlag) => {
    const fixture: EvaluationFixture = fixtureFromSource(sourceFor(branchFlag));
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
      "const selectedLength: number = paths[index].length"
    ].join("\n"));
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
      "const covarianceSecond: number = covariantPaths[1].length",
      "module Measure(input: line[], pick: number, maybeLines: line[]?, maybePaths: path[]?, rows: Pair[]) {",
      "  const localPaths: path[] = input",
      "  export const localSelected: number = localPaths[pick].length",
      "  export const paths: path[] = localPaths",
      "  export const lineMatch: number = match maybeLines { none => 7 some selected => selected[pick].length }",
      "  export const pathMatch: number = match maybePaths { none => 8 some selected => selected[pick].length }",
      "  export const recordTag: number = rows[1].tag",
      "  export const recordField: number = rows[1].xs[1]",
      "}",
      "instance Use = Measure(input: lines, pick: 1, maybeLines: lines, maybePaths: lines, rows: rows)",
      "instance Empty = Measure(input: lines, pick: 3, maybeLines: none, maybePaths: none, rows: rows)",
      "const moduleLocal: number = Use::localSelected",
      "const qualifiedExport: number = Use::paths[0].length",
      "const matchedLine: number = Use::lineMatch",
      "const matchedPath: number = Use::pathMatch",
      "const matchedNoneLine: number = Empty::lineMatch",
      "const matchedNonePath: number = Empty::pathMatch",
      "const recordTag: number = Use::recordTag",
      "const recordField: number = Use::recordField",
      "const wholeLength: number = covariantPaths.length"
    ].join("\n"));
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
      ["qualifiedExport", "Use::paths", "path"],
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
      "const invalid: number = points[0].length"
    ].join("\n"));
    expect(invalidPointLength.status).toBe("fatal");
    expect(invalidPointLength.diagnostics.filter((diagnostic) => diagnostic.severity === "error").map((diagnostic) => diagnostic.code))
      .toContain("geometry-property-invalid");

    const invalidMatchAngle = compileSource([
      "nui 1",
      "module Measure(values: path[]?) {",
      "  export const angle: number = match values { none => 0 some selected => selected[0].startAngleDeg }",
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

  const verify = async (lines: string[], x: number, y: number, scalar?: Readonly<Record<string, number>>) => {
    const fixture = fixtureFromSource(lines.join("\n"));
    expect(fixture.compiled?.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    const target = fixture.elements.find((element) => element.name === "Target");
    expect(target).toBeDefined();
    const options = optionsFor(fixture);
    const input = buildRustEvaluationInput(fixture.elements, options);
    const payloads = [
      ["TypeScript", evaluateElementsReferencePayload(fixture.elements, options)],
      ["Rust", await client.evaluateInput(input)]
    ] as const;
    for (const [engine, payload] of payloads) {
      const result = evaluationPayloadToResult(payload);
      expect.soft(result.errors, engine).toEqual([]);
      expect.soft(result.computedGeometry.get(target!.id), engine).toMatchObject({ kind: "point", x, y });
      for (const [name, value] of Object.entries(scalar ?? {})) {
        expect.soft(scalarValueFor(fixture, payload, name), `${engine} ${name}`).toMatchObject({
          status: "ok", value: { kind: "number", value }
        });
      }
    }
    expect(normalizeParityPayload(payloads[0][1])).toEqual(normalizeParityPayload(payloads[1][1]));
  };

  it.each([
    ["dynamic zero", "i", 0, 13, 24],
    ["dynamic one", "i", 1, 33, 44],
    ["literal one", "1", 0, 33, 44]
  ])("evaluates the selected point coordinates in a drawable (%s)", async (_label, index, i, x, y) => {
    await verify([...points, `const i: number = ${i}`,
      `point Target = coordinate(x: Points[${index}].x + 3, y: Points[${index}].y + 4)`
    ], x, y);
  });

  it("evaluates both typed scalar properties and the dependent drawable", async () => {
    await verify([...points, "const i: number = 1",
      "const xx: number = Points[i].x",
      "const yy: number = Points[i].y",
      "point Target = coordinate(x: xx + 3, y: yy + 4)"
    ], 33, 44, { xx: 30, yy: 40 });
  });

  it.each([[0, 13, 24], [1, 33, 44]])("keeps indexed geometry offsets working (%s)", async (i, x, y) => {
    await verify([...points, `const i: number = ${i}`, "point Target = offset(from: Points[i], dx: 3, dy: 4)"], x, y);
  });

  it("keeps aliased selected point properties working", async () => {
    await verify([...points, "const i: number = 1", "const Alias: point = Points[i]",
      "point Target = coordinate(x: Alias.x + 3, y: Alias.y + 4)"
    ], 33, 44);
  });

  it("keeps generated occurrence properties distinct from point collection properties", async () => {
    await verify(["nui 1",
      "for k in range(min: 0, max: 1, step: 1) {",
      "  point Mark = coordinate(x: 10 + k * 20, y: 20 + k * 20)",
      "}",
      "const i: number = 1",
      "point Target = coordinate(x: Mark[i].x + 3, y: Mark[i].y + 4)"
    ], 33, 44);
  });
});
