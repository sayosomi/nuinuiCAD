import { isAbsolute } from "node:path";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import { canUseRustEvaluationForElements } from "../src/geometry/rustEvaluationEligibility";
import { buildRustEvaluationInput } from "../src/geometry/rustEvaluationInput";
import { createRustStdioParityClient, fixtureFromSource, optionsFor } from "./evaluationParitySupport";

const outer = "for outer in range(min: 3, max: 4, step: 1) {";
const nestedRange = "for item in range(min: 5, max: 7, step: 1)";

const observe = (
  fixture: ReturnType<typeof fixtureFromSource>, result: ReturnType<typeof evaluationPayloadToResult>, name: string
) => {
  const templateId = fixture.elements.find(element => element.name === name)?.id;
  const rows = result.forGroupGeneratedRows?.filter(row => row.templateElementId === templateId) ?? [];
  expect(new Set(rows.map(row => row.generatedElementId)).size).toBe(rows.length);
  return rows.map(row => {
    const value = result.computedGeometry.get(row.generatedElementId);
    return { path: row.occurrencePath.map(step => step.iterationIndex), x: value?.kind === "point" ? value.x : value?.kind === "line" ? value.start.y : null };
  });
};

describe("#2556 generic outer dispatch to the canonical nested ordered owner", () => {
  let rust: ReturnType<typeof createRustStdioParityClient>;
  beforeAll(() => {
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
    rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  });
  afterAll(() => rust.dispose());

  it("starts separately at the canonical seed in each generic outer occurrence", async () => {
    const fixture = fixtureFromSource(["nui 1", outer, `  ${nestedRange} carry last: number = 1 {`,
      "    point Incoming = coordinate(x: last, y: 9)", "    next last = last * 2 + item", "  }",
      "  point Final = coordinate(x: last, y: 9)", "}"].join("\n"), true);
    expect(fixture.compiled?.diagnostics).toEqual([]);
    const options = optionsFor(fixture);
    expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
    const input = buildRustEvaluationInput(fixture.elements, options);
    for (const payload of [evaluateElementsReferencePayload(fixture.elements, options), await rust.evaluateInput(input)]) {
      const result = evaluationPayloadToResult(payload);
      expect(observe(fixture, result, "Incoming")).toEqual([0, 1].flatMap(parent =>
        [1, 7, 20].map((x, child) => ({ path: [parent, child], x }))));
      expect(observe(fixture, result, "Final")).toEqual([0, 1].map(parent => ({ path: [parent], x: 47 })));
      expect(result.errors).toEqual([]);
    }
  });

  const evaluateBoth = async (lines: readonly string[]) => {
    const fixture = fixtureFromSource(lines.join("\n"), true);
    expect(fixture.compiled?.diagnostics).toEqual([]);
    const options = optionsFor(fixture);
    expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
    const input = buildRustEvaluationInput(fixture.elements, options);
    const results = [evaluateElementsReferencePayload(fixture.elements, options), await rust.evaluateInput(input)]
      .map(payload => evaluationPayloadToResult(payload));
    return { fixture, input, results };
  };

  it.each(["range", "line", "path"] as const)("reads a concrete generic %s ancestor in an admitted ordered drawable", async kind => {
    const rangeParent = kind === "range";
    const parent = rangeParent ? [outer] : [
      "line Short = segment(start: (0, 0), end: (3, 0))",
      "line Long = segment(start: (0, 1), end: (4, 1))",
      `const Parents: ${kind}[] = [Short, Long]`,
      "for outer in Parents {"
    ];
    const ordinate = rangeParent ? "outer" : "outer#length";
    const { fixture, input, results } = await evaluateBoth(["nui 1", ...parent,
      `  ${nestedRange} carry last: number = 1 {`,
      `    point Incoming = coordinate(x: last, y: ${ordinate})`, "    next last = last + item", "  }",
      `  point Final = coordinate(x: last, y: ${ordinate})`, "}"]);
    const loops = fixture.elements.filter(element => element.type === "forGroup");
    expect(loops).toHaveLength(2);
    expect(input.bindingVersions?.forGroupOwners.map(owner => owner.elementId)).toEqual([loops[1]!.id]);
    for (const result of results) {
      expect(result.errors).toEqual([]);
      for (const [name, expected] of [["Incoming", [[1, 6, 12], [1, 6, 12]]],
        ["Final", [[19], [19]]]] as const) {
        const template = fixture.elements.find(element => element.name === name)!;
        const rows = result.forGroupGeneratedRows?.filter(row => row.templateElementId === template.id) ?? [];
        expect(new Set(rows.map(row => row.generatedElementId)).size).toBe(rows.length);
        expect(rows.map(row => {
          const point = result.computedGeometry.get(row.generatedElementId);
          return { path: row.occurrencePath.map(step => step.iterationIndex), point };
        })).toEqual(expected.flatMap((values, parent) => values.map((x, child) => ({
          path: name === "Incoming" ? [parent, child] : [parent],
          point: expect.objectContaining({ kind: "point", x, y: parent + 3 })
        }))));
      }
    }
  });

  it("rejects the former shadowed range fixture at its exact duplicate binder before ordered execution (#2163)", () => {
    // The former positive shadowing case is now explicitly illegal. Keep its
    // full original nested carry source, not a reduced unrelated duplicate.
    const source = ["nui 1", outer, `  ${nestedRange.replace("for item", "for outer")} carry last: number = 1 {`,
      "    point Incoming = coordinate(x: last, y: outer)", "    next last = last + outer", "  }",
      "  point Final = coordinate(x: last, y: outer)", "}"].join("\n");
    const result = compileFreshCanonicalText(source, true, true);
    const outerStart = source.indexOf("for outer") + 4, innerStart = source.lastIndexOf("for outer") + 4;
    expect(result.status).toBe("fatal");
    expect(result.diagnostics).toHaveLength(1);
    expect(result.diagnostics[0]).toMatchObject({
      severity: "error", code: "nested-iteration-binder-duplicate", line: 3,
      physicalSpan: { segments: [{ from: innerStart, to: innerStart + "outer".length }] },
      relatedInformation: [{ physicalSpan: { segments: [{ from: outerStart, to: outerStart + "outer".length }] } }]
    });
  });

  it.each(["line", "path"] as const)("retains %s binder identity and advances both genuine carry kinds", async type => {
    const { fixture, results } = await evaluateBoth(["nui 1",
      "line Seed = segment(start: (0, 2), end: (5, 2))", "line A = segment(start: (0, 11), end: (7, 11))",
      "line B = segment(start: (0, 22), end: (7, 22))", "line C = segment(start: (0, 33), end: (13, 33))",
      `const Entries: ${type}[] = [A, B, C]`, outer,
      `  for item in Entries carry last: number = 1 carry beam: ${type} = Seed {`,
      `    ${type} Chosen = from(source: item)`,
      "    point Incoming = coordinate(x: last, y: 9)",
      `    ${type} GeometryIncoming = from(source: beam)`,
      "    next last = last * 2 + item#length",
      "    next beam = item",
      "  }",
      "  point Final = coordinate(x: last, y: 9)",
      `  ${type} GeometryFinal = from(source: beam)`,
      "}"]);
    for (const result of results) {
      expect(result.errors).toEqual([]);
      for (const [name, xs] of [["Chosen", [11, 22, 33]], ["Incoming", [1, 9, 25]],
        ["GeometryIncoming", [2, 11, 22]]] as const) {
        expect(observe(fixture, result, name)).toEqual([0, 1].flatMap(parent =>
          xs.map((x, child) => ({ path: [parent, child], x }))));
      }
      expect(observe(fixture, result, "Final")).toEqual([0, 1].map(parent => ({ path: [parent], x: 63 })));
      expect(observe(fixture, result, "GeometryFinal")).toEqual([0, 1].map(parent => ({ path: [parent], x: 33 })));
    }
  });

  it("preserves a generic sibling and keeps two ordered sibling owners separate", async () => {
    const { fixture, results } = await evaluateBoth(["nui 1", outer,
      "  for item in range(min: 5, max: 6, step: 1) carry left: number = 1 {",
      "    next left = left + item", "  }",
      "  for item in range(min: 7, max: 8, step: 1) {",
      "    point Generic = coordinate(x: item + outer, y: 9)", "  }",
      "  for item in range(min: 9, max: 10, step: 1) carry right: number = 20 {",
      "    point RightIncoming = coordinate(x: right, y: 9)", "    next right = right + item", "  }",
      "  point LeftFinal = coordinate(x: left, y: 9)",
      "  point RightFinal = coordinate(x: right, y: 9)", "}"]);
    for (const result of results) {
      expect(result.errors).toEqual([]);
      expect(observe(fixture, result, "Generic")).toEqual([[10, 11], [11, 12]].flatMap((xs, parent) =>
        xs.map((x, child) => ({ path: [parent, child], x }))));
      expect(observe(fixture, result, "RightIncoming")).toEqual([0, 1].flatMap(parent =>
        [20, 29].map((x, child) => ({ path: [parent, child], x }))));
      expect(observe(fixture, result, "LeftFinal")).toEqual([0, 1].map(parent => ({ path: [parent], x: 12 })));
      expect(observe(fixture, result, "RightFinal")).toEqual([0, 1].map(parent => ({ path: [parent], x: 39 })));
    }
  });

  it("seeds an empty inner collection without generating any child body", async () => {
    const { fixture, results } = await evaluateBoth(["nui 1", "const Empty: number[] = []", outer,
      "  for item in Empty carry last: number = 13 {",
      "    point Incoming = coordinate(x: last, y: 9)", "    next last = last + item", "  }",
      "  point Final = coordinate(x: last, y: 9)", "}"]);
    for (const result of results) {
      expect(result.errors).toEqual([]);
      expect(observe(fixture, result, "Incoming")).toEqual([]);
      expect(observe(fixture, result, "Final")).toEqual([0, 1].map(parent => ({ path: [parent], x: 13 })));
    }
  });

  it("does not publish a successful following read after next produces a runtime error", async () => {
    const { fixture, results } = await evaluateBoth(["nui 1", outer,
      `  ${nestedRange} carry last: number = 1 {`,
      "    point Incoming = coordinate(x: last, y: 9)",
      "    next last = last / (6 - item)", "  }",
      "  point Final = coordinate(x: last, y: 9)", "}"]);
    for (const result of results) {
      expect(observe(fixture, result, "Incoming")).toEqual([0, 1].flatMap(parent =>
        [1, 1, null].map((x, child) => ({ path: [parent, child], x }))));
      expect(observe(fixture, result, "Final")).toEqual([0, 1].map(parent => ({ path: [parent], x: null })));
      expect(result.errors.length).toBeGreaterThan(0);
    }
  });
});
