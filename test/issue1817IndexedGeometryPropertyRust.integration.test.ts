import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { geometryPropertiesIn } from "@nuinuicad/nui-language";
import { evaluationPayloadToResult, type EvaluationPayload } from "../src/geometry/evaluationPayload";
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
});
