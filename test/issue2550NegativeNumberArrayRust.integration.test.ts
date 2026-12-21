import { isAbsolute } from "node:path";
import { afterEach, beforeEach, describe, expect, inject, it } from "vitest";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { buildRustEvaluationInput } from "../src/geometry/rustEvaluationInput";
import { createRustStdioParityClient, fixtureFromSource, optionsFor } from "./evaluationParitySupport";

describe("#2550 authored negative number-array literals", () => {
  let rust: ReturnType<typeof createRustStdioParityClient>;
  beforeEach(() => {
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
    rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  });
  afterEach(() => rust.dispose());

  it.each([
    { ordered: false, items: "-11, 8, 13", expected: [-11, 8, 13] },
    { ordered: true, items: "-11, 8, 13", expected: [-11, 8, 13] },
    { ordered: false, items: "-1.25, -0.5, 0", expected: [-1.25, -0.5, 0] },
    { ordered: false, items: "Prior, 8, 13", expected: [-11, 8, 13] },
    { ordered: true, items: "4, 8, 13", expected: [4, 8, 13] },
  ])("reads [$items] with ordered=$ordered", async ({ ordered, items, expected }) => {
    const fixture = fixtureFromSource([
      "nui 1",
      ...(items.includes("Prior") ? ["const Prior: number = -11"] : []),
      `const Named: number[] = [${items}]`,
      `for x in Named${ordered ? " carry count: number = 0" : ""} {`,
      "  point Mark = coordinate(x: x, y: 0)",
      ...(ordered ? ["  next count = count + 1"] : []),
      "}",
      ...(ordered ? ["point Final = coordinate(x: count, y: 0)"] : []),
    ].join("\n"), true);
    expect(fixture.compiled?.diagnostics).toEqual([]);
    const options = optionsFor(fixture);
    const input = buildRustEvaluationInput(fixture.elements, options);
    const loop = fixture.elements.find(element => element.type === "forGroup");
    if (!loop?.iterationSourceValueId) throw new Error("missing canonical iteration source ID");
    const values = options.scalarProgram?.collectionValues;
    const descriptor = values?.find(value => value.valueId === loop.iterationSourceValueId);
    expect(descriptor).toMatchObject({ kind: "literal" });
    if (!items.includes("Prior")) expect(descriptor).toMatchObject({ members: expected.map(value => ({
      kind: "literal", type: { kind: "number" }, value: { kind: "number", value }
    })) });
    const ts = evaluateElementsReferencePayload(fixture.elements, options);
    const native = await rust.evaluateInput(input);
    for (const payload of [ts, native]) {
      expect(payload.errors).toEqual([]);
      const label = fixture.elements.find(element => element.name === "Mark");
      const rows = payload.forGroupGeneratedRows?.filter(row => row.templateElementId === label?.id) ?? [];
      expect(rows.map(row => row.occurrencePath)).toEqual(expected.map((_, iterationIndex) =>
        [{ templateForGroupId: loop.id, iterationIndex }]));
      expect(new Set(rows.map(row => row.generatedElementId)).size).toBe(expected.length);
      expect(rows.map(row => payload.computedGeometry.find(value => value.elementId === row.generatedElementId)))
        .toMatchObject(expected.map(x => ({ kind: "point", x, y: 0 })));
      if (ordered) expect(payload.computedGeometry.find(value => value.name === "Final")).toMatchObject({ kind: "point", x: 3 });
    }
    expect(native.forGroupGeneratedRows).toEqual(ts.forGroupGeneratedRows);
  });
  it("does not materialize malformed array entries", async () => {
    const malformed = fixtureFromSource([
      "nui 1",
      'const Named: number[] = [-"not a number"]',
      "for x in Named {", "  point Mark = coordinate(x: x, y: 0)", "}",
    ].join("\n"), true);
    const options = optionsFor(malformed);
    const loop = malformed.elements.find(element => element.type === "forGroup");
    expect(loop?.iterationSourceValueId).toBeDefined();
    expect(options.scalarProgram?.collectionValues?.some(value => value.valueId === loop?.iterationSourceValueId) ?? false)
      .toBe(false);
    for (const payload of [evaluateElementsReferencePayload(malformed.elements, options),
      await rust.evaluateInput(buildRustEvaluationInput(malformed.elements, options))]) {
      expect(payload.forGroupGeneratedRows ?? []).toEqual([]);
      expect(payload.errors).toHaveLength(1);
    }
    expect(() => fixtureFromSource("nui 1\nconst Named: number[] = [-1.25mm]", true))
      .toThrow(/array-invalid-member/);
  });
  it("keeps the existing map for an optional outer array", () => {
    const fixture = fixtureFromSource("nui 1\nconst Named: number[]? = [-11]", true);
    expect(fixture.compiled?.diagnostics).toEqual([]);
    const descriptors = optionsFor(fixture).scalarProgram?.collectionValues ?? [];
    const mapped = descriptors.find(value => value.kind === "map");
    expect(mapped).toBeDefined();
    expect(descriptors.find(value => value.valueId === mapped?.sourceValueId))
      .toMatchObject({ kind: "literal", members: [{ kind: "literal", value: { kind: "number", value: 0 } }] });
  });
});
