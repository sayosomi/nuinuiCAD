import { isAbsolute } from "node:path";
import { afterEach, beforeEach, describe, expect, inject, it } from "vitest";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { buildRustEvaluationInput } from "../src/geometry/rustEvaluationInput";
import { createRustStdioParityClient, fixtureFromSource, optionsFor } from "./evaluationParitySupport";

describe("#2533 direct numeric fields of aliases in required Record arrays", () => {
  let rust: ReturnType<typeof createRustStdioParityClient>;
  beforeEach(() => {
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
    rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  });
  afterEach(() => rust.dispose());

  it.each([
    { members: "Alias, B", expected: [7, 23], module: false },
    { members: "Alias, B", expected: [7, 23], module: true },
    { members: "B, Alias, Alias", expected: [23, 7, 7], module: false },
    { members: "B, Alias, Alias", expected: [23, 7, 7], module: true },
    { members: "Pair(x: 29), B", expected: [29, 23], module: true },
    { members: "A, B", expected: [7, 23], module: true },
  ])("keeps [$members] in source order inside Module=$module", async ({ members, expected, module }) => {
    const f = fixtureFromSource([
      "nui 1",
      "record Pair(x: number)",
      "const A: Pair = Pair(x: 7)",
      "const B: Pair = Pair(x: 23)",
      "const Alias: Pair = A",
      `const Items: Pair[] = [${members}]`,
      ...(module ? [
        "module Scan(items: Pair[], offset: number) {",
        "  for item in items {", "    point Mark = coordinate(x: item.x, y: offset)", "  }", "}",
        "instance First = Scan(items: Items, offset: 1)", "instance Second = Scan(items: Items, offset: 2)",
      ] : ["for item in Items {", "  point Mark = coordinate(x: item.x, y: 0)", "}"]),
    ].join("\n"), true);
    expect(f.compiled?.diagnostics).toEqual([]);
    const o = optionsFor(f);
    const input = buildRustEvaluationInput(f.elements, o);
    const ts = evaluateElementsReferencePayload(f.elements, o);
    const native = await rust.evaluateInput(input);
    for (const payload of [ts, native]) {
      expect(payload.errors).toEqual([]);
      const rows = payload.forGroupGeneratedRows ?? [];
      const points = payload.computedGeometry.filter(point => point.kind === "point");
      expect(points.map(({ x, y }) => [x, y])).toEqual(
        (module ? [1, 2] : [0]).flatMap(y => expected.map(x => [x, y])));
      expect(rows.map(row => row.iterationIndex)).toEqual((module ? [1, 2] : [0]).flatMap(() => expected.map((_, i) => i)));
      expect(new Set(rows.map(row => row.generatedElementId)).size).toBe(points.length);
    }
    expect(native.forGroupGeneratedRows).toEqual(ts.forGroupGeneratedRows);
    if (module && members === "Alias, B") {
      const callers = input.bindingVersions?.moduleRequiredRecordCallerAuthority ?? [];
      const occurrences = input.bindingVersions?.moduleRecordIterationAuthority ?? [];
      expect(callers).toHaveLength(1);
      expect(occurrences.map(occurrence => occurrence.callerSourceValueId))
        .toEqual([callers[0]?.sourceValueId, callers[0]?.sourceValueId]);
      const reordered = structuredClone(input);
      reordered.bindingVersions!.moduleRequiredRecordCallerAuthority = callers.map(caller => ({
        ...caller, memberStatementIds: [...caller.memberStatementIds].reverse()
      }));
      await expect(rust.evaluateInput(reordered)).rejects.toThrow(/record projection disagrees with its call-site authority/i);
    }
  });
  it("does not resolve a longer alias chain as a single direct member", async () => {
    const f = fixtureFromSource([
      "nui 1", "record Pair(x: number)", "const A: Pair = Pair(x: 7)",
      "const Alias: Pair = A", "const SecondAlias: Pair = Alias",
      "const Items: Pair[] = [SecondAlias]",
      "for item in Items {", "  point Mark = coordinate(x: item.x, y: 0)", "}",
    ].join("\n"), true);
    expect(f.compiled?.diagnostics).toEqual([]);
    const options = optionsFor(f);
    for (const payload of [evaluateElementsReferencePayload(f.elements, options),
      await rust.evaluateInput(buildRustEvaluationInput(f.elements, options))]) {
      expect(payload.computedGeometry).toEqual([]);
      expect(payload.errors).toHaveLength(1);
      expect(payload.errors[0]?.missingDependencyId).toMatch(/^record-field-binding:/);
    }
  });
  it("keeps ordered carry unchanged alongside ordinary and Module consumers of the same literal", async () => {
    const f = fixtureFromSource([
      "nui 1", "record Pair(x: number)", "const A: Pair = Pair(x: 7)",
      "const B: Pair = Pair(x: 23)", "const Alias: Pair = A", "const Items: Pair[] = [Alias, B]",
      "for item in Items {", "  point Ordinary = coordinate(x: item.x, y: 90)", "}",
      "for item in Items carry last: number = 0 {",
      "  point Ordered = coordinate(x: item.x, y: last)", "  next last = item.x", "}",
      "point End = coordinate(x: last, y: 42)",
      "module Scan(items: Pair[]) {", "  for item in items {",
      "    point ViaModule = coordinate(x: item.x, y: 11)", "  }", "}",
      "instance Sample = Scan(items: Items)",
    ].join("\n"), true);
    expect(f.compiled?.diagnostics).toEqual([]);
    const options = optionsFor(f);
    const wire = buildRustEvaluationInput(f.elements, options);
    const loops = wire.elements.filter(element => element.type === "forGroup" && !element.parentGroupId);
    const ordered = loops.find(loop => loop.carries?.length)?.iterationSourceValueId;
    const ordinary = loops.find(loop => !loop.carries?.length)?.iterationSourceValueId;
    expect(ordered).toEqual(expect.stringMatching(/^statement:typedDeclaration:/));
    expect(ordinary).toEqual(expect.stringMatching(/^record-iteration-fields:/));
    expect(wire.bindingVersions?.moduleRequiredRecordCallerAuthority.map(caller => caller.sourceValueId)).toEqual([ordinary]);
    for (const payload of [evaluateElementsReferencePayload(f.elements, options), await rust.evaluateInput(wire)]) {
      const points = payload.computedGeometry.filter(point => point.kind === "point");
      expect(points.map(({ x, y }) => [x, y])).toEqual([[7, 90], [23, 90], [23, 42], [7, 11], [23, 11]]);
      expect(payload.errors.map(error => error.elementName)).toEqual(["[item=0] Ordered", "[item=1] Ordered"]);
    }
  });
  it("keeps a proven Module parameter with independent carry, array export, and forwarding", async () => {
    const f = fixtureFromSource([
      "nui 1", "record Pair(x: number)", "const A: Pair = Pair(x: 7)", "const B: Pair = Pair(x: 23)",
      "const Alias: Pair = A", "const Items: Pair[] = [Alias, B]",
      "module Child(values: number[]) {", "}", "module Scan(items: Pair[], position: number) {",
      "  const Other: number[] = [4, 8]",
      "  instance Nested = Child(values: Other)",
      "  for item in items {", "    point Read = coordinate(x: item.x, y: position)", "  }",
      "  for index in range(min: 1, max: 2, step: 1) carry total: number = 0 {",
      "    next total = total + index", "  }",
      "  point End = coordinate(x: total, y: position + 10)",
      "  export { Readback: Other }",
      "}", "instance First = Scan(items: Items, position: 1)", "instance Second = Scan(items: Items, position: 2)",
    ].join("\n"), true);
    expect(f.compiled?.diagnostics).toEqual([]);
    const options = optionsFor(f);
    const wire = buildRustEvaluationInput(f.elements, options);
    for (const payload of [evaluateElementsReferencePayload(f.elements, options), await rust.evaluateInput(wire)]) {
      expect(payload.errors).toEqual([]);
      expect(payload.computedGeometry.filter(point => point.kind === "point").map(({x, y}) => [x, y]))
        .toEqual([[7, 1], [23, 1], [3, 11], [7, 2], [23, 2], [3, 12]]);
    }
  });
});
