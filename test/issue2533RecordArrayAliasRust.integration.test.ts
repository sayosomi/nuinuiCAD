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
      const frames=input.elements.flatMap(element=>element.type==="forGroup"&&element.recordIterationFrame?[element.recordIterationFrame]:[]);
      expect(frames).toHaveLength(2);
      expect(frames[0]?.literalValueId).toBe(frames[1]?.literalValueId);
      expect(frames[0]?.binderValueId).not.toBe(frames[1]?.binderValueId);
      const reordered=structuredClone(input);
      const source=reordered.bindingVersions?.collectionValues?.find(node=>node.valueId===frames[0]?.literalValueId);
      if(source?.kind!=="literal")throw Error("missing authored source");
      source.members.reverse();
      await expect(rust.evaluateInput(reordered)).rejects.toThrow(/compiled owner or members/i);
    }
  });
  it("resolves a longer alias chain via the canonical Record value", async () => {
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
      expect(payload.computedGeometry.filter(point=>point.kind==="point").map(point=>point.x)).toEqual([7]);
      expect(payload.errors).toHaveLength(0);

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
    expect(ordinary).toBe(ordered);
    expect(new Set(wire.elements.flatMap(loop=>loop.type==="forGroup"&&loop.recordIterationFrame?[loop.recordIterationFrame.literalValueId]:[]))).toEqual(new Set([ordered]));
    for (const payload of [evaluateElementsReferencePayload(f.elements, options), await rust.evaluateInput(wire)]) {
      const points = payload.computedGeometry.filter(point => point.kind === "point");
      expect(points.map(({ x, y }) => [x, y])).toEqual([[7, 90], [23, 90], [7,0], [23,7], [23, 42], [7, 11], [23, 11]]);
      expect(payload.errors).toEqual([]);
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
  it.each([false, true])("keeps same-parameter Module consumers separate (ordered reads field: %s)", async readField => {
    const f = fixtureFromSource([
      "nui 1", "record Pair(x: number)", "const A: Pair = Pair(x: 7)", "const B: Pair = Pair(x: 23)",
      "const Alias: Pair = A", "const Items: Pair[] = [Alias, B]",
      "module Scan(items: Pair[], position: number) {",
      "  for item in items {", "    point Mark = coordinate(x: item.x, y: position)", "  }",
      "  for entry in items carry n: number = 0 {",
      ...(readField ? ["    point Ordered = coordinate(x: entry.x, y: n)"] : []),
      "    next n = n + 1", "  }",
      "  point End = coordinate(x: n, y: position + 10)",
      "}", "instance First = Scan(items: Items, position: 1)", "instance Second = Scan(items: Items, position: 2)",
    ].join("\n"), true);
    expect(f.compiled?.diagnostics).toEqual([]);
    const options = optionsFor(f);
    const wire = buildRustEvaluationInput(f.elements, options);
    const loops = wire.elements.filter(element => element.type === "forGroup");
    const ordinary = loops.filter(loop => !loop.carries?.length);
    const ordered = loops.filter(loop => loop.carries?.length);
    expect(ordinary).toHaveLength(2);
    expect(ordered).toHaveLength(2);
    expect(ordinary.every(loop => loop.iterationSourceValueId?.startsWith("module-collection:"))).toBe(true);
    expect(ordered.every(loop => loop.iterationSourceValueId?.startsWith("module-collection:"))).toBe(true);
    for (const payload of [evaluateElementsReferencePayload(f.elements, options), await rust.evaluateInput(wire)]) {
      expect(payload.errors).toEqual([]);
      // Each ordered frame independently reads the same nominal collection.
      expect(payload.computedGeometry.filter(point => point.kind === "point").map(({x, y}) => [x, y]))
        .toEqual(readField ? [[7,1],[23,1],[7,0],[23,1],[2,11],[7,2],[23,2],[7,0],[23,1],[2,12]] : [[7, 1], [23, 1], [2, 11], [7, 2], [23, 2], [2, 12]]);
    }
    if (readField) {
      const tampered = structuredClone(wire);
      const target = tampered.elements.find(element => element.id === ordered[0]?.id);
      if (target?.type !== "forGroup") throw new Error("missing ordered sibling");
      target.iterationSourceValueId = ordinary[1]?.iterationSourceValueId;
      await expect(rust.evaluateInput(tampered)).rejects.toThrow(/compiled owner or members/i);
    }
  });
});
