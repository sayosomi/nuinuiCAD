import { isAbsolute } from "node:path";
import { afterEach, beforeEach, describe, expect, inject, it } from "vitest";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { buildRustEvaluationInput } from "../src/geometry/rustEvaluationInput";
import { createRustStdioParityClient, fixtureFromSource, optionsFor } from "./evaluationParitySupport";

describe("#2551 numeric statement-for labels", () => {
  let rust: ReturnType<typeof createRustStdioParityClient>;
  beforeEach(() => {
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
    rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  });
  afterEach(() => rust.dispose());

  it.each([
    { ordered: false, source: "Named", values: [4, 8, 13] },
    { ordered: true, source: "Named", values: [4, 8, 13] },
    { ordered: false, source: "range(min: 4, max: 6, step: 1)", values: [4, 5, 6] },
  ])("shows values from $source with ordered=$ordered", async ({ ordered, source, values }) => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const Named: number[] = [4, 8, 13]",
      `for x in ${source}${ordered ? " carry n: number = 0" : ""} {`,
      '  text Mark = label(text: "${x}:${x + 1}", anchor: none, size: 3)',
      "  point Witness = coordinate(x: x, y: 0)",
      ...(ordered ? ["  next n = n + 1"] : []),
      "}",
      ...(ordered ? ["point Final = coordinate(x: n, y: 0)"] : []),
    ].join("\n"), true);
    expect(fixture.compiled?.diagnostics).toEqual([]);
    const options = optionsFor(fixture);
    const input = buildRustEvaluationInput(fixture.elements, options);
    const ts = evaluateElementsReferencePayload(fixture.elements, options);
    const native = await rust.evaluateInput(input);
    const loop = fixture.elements.find(element => element.type === "forGroup");
    for (const payload of [ts, native]) {
      expect(payload.errors).toEqual([]);
      const label = fixture.elements.find(element => element.name === "Mark");
      const rows = payload.forGroupGeneratedRows?.filter(row => row.templateElementId === label?.id) ?? [];
      expect(rows.map(row => row.occurrencePath)).toEqual(values.map((_, iterationIndex) =>
        [{ templateForGroupId: loop?.id, iterationIndex }]));
      expect(new Set(rows.map(row => row.generatedElementId)).size).toBe(values.length);
      expect(rows.map(row => payload.computedGeometry.find(value => value.elementId === row.generatedElementId)))
        .toMatchObject(values.map(value => ({ kind: "text", text: `${value}:${value + 1}` })));
      const witness = fixture.elements.find(element => element.name === "Witness");
      expect(payload.forGroupGeneratedRows?.filter(row => row.templateElementId === witness?.id)
        .map(row => payload.computedGeometry.find(value => value.elementId === row.generatedElementId)))
        .toMatchObject(values.map(x => ({ kind: "point", x, y: 0 })));
      if (ordered) expect(payload.computedGeometry.find(value => value.name === "Final")).toMatchObject({ kind: "point", x: 3 });
    }
    expect(native.forGroupGeneratedRows).toEqual(ts.forGroupGeneratedRows);
  });
  it("uses each sibling's exact current binder even when the name is reused", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const A: number[] = [4, 8]",
      "const B: number[] = [13, 21]",
      "for x in A {",
      '  text First = label(text: "${x}", anchor: none, size: 3)',
      "}",
      "for x in B carry n: number = 0 {",
      '  text Second = label(text: "${x}", anchor: none, size: 3)',
      "  next n = n + 1",
      "}",
    ].join("\n"), true);
    expect(fixture.compiled?.diagnostics).toEqual([]);
    const options = optionsFor(fixture);
    const input = buildRustEvaluationInput(fixture.elements, options);
    const loops = fixture.elements.filter(element => element.type === "forGroup");
    expect(loops).toHaveLength(2);
    expect(input.bindingVersions?.forGroupOwners.map(owner => owner.elementId)).toEqual([loops[1]?.id]);
    for (const payload of [evaluateElementsReferencePayload(fixture.elements, options), await rust.evaluateInput(input)]) {
      expect(payload.errors).toEqual([]);
      expect(payload.computedGeometry.filter(value => value.kind === "text").map(value => value.text))
        .toEqual(["4", "8", "13", "21"]);
    }
  });
});
