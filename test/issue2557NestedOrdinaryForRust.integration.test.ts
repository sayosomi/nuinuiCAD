import { isAbsolute } from "node:path";
import { afterEach, beforeEach, describe, expect, inject, it } from "vitest";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { canUseRustEvaluationForElements } from "../src/geometry/rustEvaluationEligibility";
import { buildRustEvaluationInput } from "../src/geometry/rustEvaluationInput";
import { createRustStdioParityClient, fixtureFromSource, optionsFor } from "./evaluationParitySupport";

const range = "for item in range(min: 5, max: 6, step: 1)";
const ordinary = [`  ${range} {`, "    point Child = coordinate(x: item + marker, y: outer)", "  }"];
const ordered = [`  ${range} carry secondary: number = 2 {`,
  "    point Ordered = coordinate(x: item + marker + secondary, y: outer)",
  "    next secondary = secondary + 1", "  }"];
const lineChild = ["  for item in Entries {",
  "    point Child = coordinate(x: item#length + outer, y: marker)", "  }"];
const lines = [
  "line A = segment(start: (0, 0), end: (7, 0))",
  "line B = segment(start: (0, 0), end: (13, 0))",
  "const Entries: line[] = [A, B]",
];
const rangePoints = [[35, 3], [36, 3], [36, 4], [37, 4]];

const examples = [
  { label: "ordinary child range", body: ordinary, points: rangePoints },
  { label: "ordinary line sequence", body: lineChild, points: [[10, 30], [16, 30], [11, 31], [17, 31]], setup: lines },
  { label: "empty line sequence", body: lineChild, points: [], setup: ["const Entries: line[] = []"] },
  { label: "no child", body: [], points: [] },
  { label: "both owners ordered", body: ordered, points: [] },
  { label: "ordered sibling before ordinary", body: [...ordered, ...ordinary], points: rangePoints },
  { label: "ordered sibling after ordinary", body: [...ordinary, ...ordered], points: rangePoints },
  { label: "both loops ordinary", body: ordinary, points: [[35, 3], [36, 3], [35, 4], [36, 4]], genericParent: true },
];

describe("#2557 ordinary nested for within a current ordered frame", () => {
  let rust: ReturnType<typeof createRustStdioParityClient>;
  beforeEach(() => {
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
    rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  });
  afterEach(() => rust.dispose());

  it.each(examples)("preserves values and generated identity: $label", async ({ body, setup, points, genericParent }) => {
    const source = [
      "nui 1", ...(setup ?? []), ...(genericParent ? ["const marker: number = 30"] : []),
      "for outer in range(min: 3, max: 4, step: 1)" + (genericParent ? " {" : " carry marker: number = 30 {"),
      ...body, "  point Parent = coordinate(x: marker, y: outer)",
      ...(genericParent ? [] : ["  next marker = marker + 1"]),
      "}", "point Final = coordinate(x: marker, y: 0)",
    ].join("\n");
    const fixture = fixtureFromSource(source, true);
    expect(fixture.compiled?.diagnostics).toEqual([]);
    const options = optionsFor(fixture);
    expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
    const input = buildRustEvaluationInput(fixture.elements, options);
    const authoredLoops = fixture.elements.filter(element => element.type === "forGroup");
    const expectedOwners = genericParent ? [] : [authoredLoops[0]!.id];
    if (body.includes(ordered[0]!)) expectedOwners.push(authoredLoops[body[0] === ordered[0] ? 1 : 2]!.id);
    expect(input.bindingVersions?.forGroupOwners.map(owner => owner.elementId) ?? []).toEqual(expectedOwners);

    const ts = evaluateElementsReferencePayload(fixture.elements, options);
    const native = await rust.evaluateInput(input);
    expect(native.forGroupGeneratedRows).toEqual(ts.forGroupGeneratedRows);
    expect(native.computedGeometry).toEqual(ts.computedGeometry);
    for (const result of [ts, native]) {
      expect(result.errors).toEqual([]);
      const childTemplateId = fixture.elements.find(element => element.name === "Child")?.id;
      const children = (result.forGroupGeneratedRows ?? []).filter(row => row.templateElementId === childTemplateId);
      expect(new Set(children.map(row => row.generatedElementId)).size).toBe(points.length);
      expect(children.map(row => row.occurrencePath.map(step => step.iterationIndex)))
        .toEqual(points.length ? [[0, 0], [0, 1], [1, 0], [1, 1]] : []);
      const xy = (id: string | undefined) => {
        const geometry = result.computedGeometry.find(value => value.elementId === id);
        return geometry?.kind === "point" ? [geometry.x, geometry.y] : null;
      };
      expect(children.map(row => xy(row.generatedElementId))).toEqual(points);
      const parentId = fixture.elements.find(element => element.name === "Parent")?.id;
      const parents = (result.forGroupGeneratedRows ?? []).filter(row => row.templateElementId === parentId);
      expect(parents.map(row => xy(row.generatedElementId))).toEqual([[30, 3], [genericParent ? 30 : 31, 4]]);
      expect(xy(fixture.elements.find(element => element.name === "Final")?.id)).toEqual([genericParent ? 30 : 32, 0]);
    }
  });
  it("rejects a deeper mixed chain without aborting the parent's next update", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "for outer in range(min: 3, max: 4, step: 1) carry marker: number = 30 {",
      `  ${range} {`,
      "    for deeper in range(min: 1, max: 2, step: 1) {",
      "      point Deep = coordinate(x: deeper, y: marker)",
      "    }",
      "  }",
      "  next marker = marker + 1",
      "}",
      "point Final = coordinate(x: marker, y: 0)",
    ].join("\n"), true);
    expect(fixture.compiled?.diagnostics).toEqual([]);
    const payload = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, optionsFor(fixture)));
    expect(payload.errors).toHaveLength(2);
    expect(payload.errors.every(error => error.message.includes("deeper nesting through an ordinary child"))).toBe(true);
    const deepId = fixture.elements.find(element => element.name === "Deep")?.id;
    expect((payload.forGroupGeneratedRows ?? []).some(row => row.templateElementId === deepId)).toBe(false);
    expect(payload.computedGeometry.find(geometry => geometry.name === "Final"))
      .toMatchObject({ kind: "point", x: 32, y: 0 });
  });
  it("does not dispatch an ordinary child of an already nested ordered parent", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "for pre in range(min: 10, max: 11, step: 1) {",
      "  for outer in range(min: 3, max: 4, step: 1) carry marker: number = 30 {",
      `    ${range} {`,
      "      point Crossed = coordinate(x: pre + item, y: outer + marker)",
      "    }",
      "    next marker = marker + 1",
      "  }",
      "  point After = coordinate(x: marker, y: pre)",
      "}",
    ].join("\n"), true);
    expect(fixture.compiled?.diagnostics).toEqual([]);
    const options = optionsFor(fixture);
    const reference = evaluateElementsReferencePayload(fixture.elements, options);
    expect(reference.errors).toEqual([]);
    expect(reference.computedGeometry).toHaveLength(10);
    const payload = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options));
    expect(payload.errors).toHaveLength(4);
    expect(payload.errors.every(error => error.message.includes("deeper nesting through an ordinary child"))).toBe(true);
    expect(payload.computedGeometry).toMatchObject([
      { kind: "point", x: 32, y: 10 },
      { kind: "point", x: 32, y: 11 },
    ]);
  });
});
