import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult, type EvaluationPayload } from "../src/geometry/evaluationPayload";
import {
  createRustStdioParityClient,
  fixtureFromSource,
  isRustEligibleFixture,
  normalizeParityPayload,
  optionsFor
} from "./evaluationParitySupport";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

const scalarFor = (
  fixture: ReturnType<typeof fixtureFromSource>,
  payload: EvaluationPayload,
  name: string
) => {
  const binding = fixture.compiled?.doc.bindingAnalysis?.catalog.bindings.find(
    (candidate) => candidate.kind === "typed" && candidate.name === name
  );
  if (!binding) throw new Error(`typed binding ${name} not found`);
  return evaluationPayloadToResult(payload).computedScalarBindings?.get(binding.id);
};

describe("SAY-474 Module collection carry indexing through persistent Rust stdio", () => {
  let rustStdio: ReturnType<typeof createRustStdioParityClient> | undefined;

  beforeAll(() => {
    const prebuiltBinaryPath = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof prebuiltBinaryPath !== "string" || !prebuiltBinaryPath) {
      throw new Error("Vitest did not provide a prebuilt Rust evaluation binary path");
    }
    rustStdio = createRustStdioParityClient(repoRoot, { prebuiltBinaryPath });
  }, 120_000);

  afterAll(() => rustStdio?.dispose());

  it("matches TypeScript for single-instance self, swap, and asymmetric collection carries", async () => {
    const cases = [
      {
        name: "reduced self-carry",
        source: [
          "nui 1",
          "module M() {",
          "  for i in range(min: 0, max: 0, step: 1) carry a: number[] = [1] {",
          "    next a = a",
          "  }",
          "  const output: number = a[0]",
          "  export { output: output }",
          "}",
          "instance A = M()",
          "const result: number = A.output"
        ].join("\n"),
        expected: { result: 1 }
      },
      {
        name: "direct Module parameter self-carry with inline literal argument",
        source: [
          "nui 1",
          "module M(items: number[]) {",
          "  for i in range(min: 0, max: 0, step: 1) carry a: number[] = items {",
          "    next a = a",
          "  }",
          "  const output: number = a[0]",
          "  export { output: output }",
          "}",
          "instance A = M(items: [1])",
          "const result: number = A.output"
        ].join("\n"),
        expected: { result: 1 }
      },
      {
        name: "direct Module parameter shadows same-named root collection",
        source: [
          "nui 1",
          "const items: number[] = [99]",
          "module M(items: number[]) {",
          "  for i in range(min: 0, max: 0, step: 1) carry a: number[] = items {",
          "    next a = a",
          "  }",
          "  const output: number = a[0]",
          "  export { output: output }",
          "}",
          "instance A = M(items: [1])",
          "const result: number = A.output"
        ].join("\n"),
        expected: { result: 1 }
      },
      {
        name: "direct Module parameter self-carry with named root collection argument",
        source: [
          "nui 1",
          "const initial: number[] = [5, 6]",
          "module M(items: number[]) {",
          "  for i in range(min: 0, max: 0, step: 1) carry a: number[] = items {",
          "    next a = a",
          "  }",
          "  const output: number = a[1]",
          "  export { output: output }",
          "}",
          "instance A = M(items: initial)",
          "const result: number = A.output"
        ].join("\n"),
        expected: { result: 6 }
      },
      {
        name: "asymmetric direct Module parameter self-carry instances",
        source: [
          "nui 1",
          "const longer: number[] = [20, 21, 22]",
          "module M(items: number[]) {",
          "  for i in range(min: 0, max: 0, step: 1) carry a: number[] = items {",
          "    next a = a",
          "  }",
          "  const first: number = a[0]",
          "  const itemCount: number = a.length",
          "  export { first: first, itemCount: itemCount }",
          "}",
          "instance A = M(items: [10, 11])",
          "instance B = M(items: longer)",
          "const firstA: number = A.first",
          "const countA: number = A.itemCount",
          "const firstB: number = B.first",
          "const countB: number = B.itemCount"
        ].join("\n"),
        expected: { firstA: 10, countA: 2, firstB: 20, countB: 3 }
      },
      {
        name: "simultaneous collection swap",
        source: [
          "nui 1",
          "module M() {",
          "  for i in range(min: 0, max: 0, step: 1) carry a: number[] = [1] carry b: number[] = [2] {",
          "    next a = b",
          "    next b = a",
          "  }",
          "  const output: number = a[0]",
          "  export { output: output }",
          "}",
          "instance A = M()",
          "const result: number = A.output"
        ].join("\n"),
        expected: { result: 2 }
      },
      {
        name: "asymmetric renamed collection swap",
        source: [
          "nui 1",
          "const unrelatedRoot: number = 99",
          "module CollectionBox() {",
          "  const unrelatedLocal: number = 7",
          "  for stepIndex in range(min: 0, max: 0, step: 1) carry leftItems: number[] = [10, 11] carry rightItems: number[] = [20, 21, 22] {",
          "    next leftItems = rightItems",
          "    next rightItems = leftItems",
          "  }",
          "  const selected: number = leftItems[2]",
          "  const itemCount: number = leftItems.length",
          "  export { selected: selected, itemCount: itemCount }",
          "}",
          "instance RenamedInstance = CollectionBox()",
          "const result: number = RenamedInstance.selected",
          "const count: number = RenamedInstance.itemCount"
        ].join("\n"),
        expected: { result: 22, count: 3 }
      }
    ];

    for (const testCase of cases) {
      const fixture = fixtureFromSource(testCase.source, true);
      expect(fixture.compiled!.doc.diagnostics.filter((diagnostic) => diagnostic.severity === "error"), testCase.name).toEqual([]);
      const options = optionsFor(fixture);
      expect(isRustEligibleFixture(fixture), testCase.name).toBe(true);

      const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
      const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
      expect(normalizeParityPayload(rustPayload), testCase.name).toEqual(normalizeParityPayload(tsPayload));

      expect(evaluationPayloadToResult(tsPayload).errors, testCase.name).toEqual([]);
      expect(evaluationPayloadToResult(rustPayload).errors, testCase.name).toEqual([]);
      for (const payload of [tsPayload, rustPayload]) {
        for (const [name, value] of Object.entries(testCase.expected)) {
          expect(scalarFor(fixture, payload, name), `${testCase.name}: ${name}`).toMatchObject({
            status: "ok",
            value: { kind: "number", value }
          });
        }
      }
    }
  }, 60_000);

  it("preserves named optional-match collection carries across Module instances", async () => {
    const module = [
      "module Select(p: number?, items: number[]) {",
      "  const selector: number? = p",
      "  const localItems: number[] = items",
      "  for i in range(min: 0, max: 0, step: 1) carry selected: number[] = [] {",
      "    const chosen: number[] = match selector {",
      "      none => localItems",
      "      some x => [x]",
      "    }",
      "    next selected = chosen",
      "  }",
      "  const first: number = selected[0]",
      "  const length: number = selected.length",
      "  export { first: first, length: length }",
      "}"
    ];
    const values = [
      "const presentFirst: number = Present.first",
      "const presentLength: number = Present.length",
      "const absentFirst: number = Absent.first",
      "const absentLength: number = Absent.length"
    ];
    const document = (instances: string[], outputs: string[]) => [
      "nui 1",
      ...module,
      ...instances,
      ...outputs
    ].join("\n");
    const cases = [
      {
        name: "two instances in authored order",
        source: document([
          "instance Present = Select(p: 4, items: [7])",
          "instance Absent = Select(p: none, items: [9, 8])"
        ], values),
        expected: { presentFirst: 4, presentLength: 1, absentFirst: 9, absentLength: 2 }
      },
      {
        name: "two instances in reversed order",
        source: document([
          "instance Absent = Select(p: none, items: [9, 8])",
          "instance Present = Select(p: 4, items: [7])"
        ], values),
        expected: { presentFirst: 4, presentLength: 1, absentFirst: 9, absentLength: 2 }
      },
      {
        name: "single-instance control",
        source: document(
          ["instance Present = Select(p: 4, items: [7])"],
          values.slice(0, 2)
        ),
        expected: { presentFirst: 4, presentLength: 1 }
      },
      {
        name: "unselected failing some arm stays lazy",
        source: document(
          ["instance Absent = Select(p: none, items: [9, 8])"],
          [
            "const absentFirst: number = Absent.first",
            "const absentLength: number = Absent.length"
          ]
        )
          .replace(
            "const localItems: number[] = items",
            "const localItems: number[] = items\n  const failingItems: number[] = for y in localItems { y / 0 }"
          )
          .replace("some x => [x]", "some x => failingItems"),
        expected: { absentFirst: 9, absentLength: 2 }
      }
    ];

    for (const testCase of cases) {
      const fixture = fixtureFromSource(testCase.source, true);
      expect(fixture.compiled!.doc.diagnostics.filter((diagnostic) => diagnostic.severity === "error"), testCase.name).toEqual([]);
      const options = optionsFor(fixture);
      expect(isRustEligibleFixture(fixture), testCase.name).toBe(true);

      const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
      const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
      expect(normalizeParityPayload(rustPayload), testCase.name).toEqual(normalizeParityPayload(tsPayload));

      for (const payload of [tsPayload, rustPayload]) {
        const result = evaluationPayloadToResult(payload);
        expect(result.errors, testCase.name).toEqual([]);
        for (const [name, value] of Object.entries(testCase.expected)) {
          expect(scalarFor(fixture, payload, name), `${testCase.name}: ${name}`).toMatchObject({
            status: "ok",
            value: { kind: "number", value }
          });
        }
      }
    }
  }, 60_000);

  it("#2244 preserves optional iteration values and their order across Module instances", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "module Scan(items: number?[]) {",
      "  const localItems: number?[] = items",
      "  for item in localItems carry last: number? = 1 {",
      "    next last = item",
      "  }",
      "  const result: number = last ?? -11",
      "  export { result: result }",
      "}",
      "instance A = Scan(items: [7, none])",
      "instance B = Scan(items: [none, 7])",
      "point Absent = coordinate(x: A.result, y: 0)",
      "point Present = coordinate(x: B.result, y: 10)"
    ].join("\n"), true);
    expect(fixture.compiled?.doc.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const options = optionsFor(fixture);
    const loops = fixture.elements.filter(element => element.type === "forGroup" && element.iterationElementType?.kind === "optional");
    expect(loops).toHaveLength(2);
    expect(loops[0]?.iterationSourceValueId).not.toBe(loops[1]?.iterationSourceValueId);
    for (const payload of [
      evaluateElementsReferencePayload(fixture.elements, options),
      await rustStdio!.evaluate(fixture.elements, options)
    ]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      const points = [...result.computedGeometry.values()];
      expect(points.find(geometry => geometry.name === "Absent")).toMatchObject({ kind: "point", x: -11, y: 0 });
      expect(points.find(geometry => geometry.name === "Present")).toMatchObject({ kind: "point", x: 7, y: 10 });
    }
  }, 60_000);

  it("reads authored immutable and drawable Module exports through their canonical carriers", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "module Provider() {",
      "  const Published: point = coordinate(x: 11, y: 23)",
      "  line Edge = segment(start: (0, 0), end: (9, 12))",
      "  export { Published: Published, Edge: Edge }",
      "}",
      "instance Source = Provider()",
      "point Qualified = coordinate(x: Source.Published#x, y: Source.Published#y)",
      "point Length = coordinate(x: Source.Edge#length, y: 0)"
    ].join("\n"), true);
    expect(fixture.compiled?.doc.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const options = optionsFor(fixture);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    for (const payload of [tsPayload, rustPayload]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      const points = [...result.computedGeometry.values()].filter(geometry => geometry.kind === "point");
      expect(points.find(geometry => geometry.name === "Qualified")).toMatchObject({ kind: "point", x: 11, y: 23 });
      expect(points.find(geometry => geometry.name === "Length")).toMatchObject({ kind: "point", x: 15, y: 0 });
    }
  }, 60_000);
});
