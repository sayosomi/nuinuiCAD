import { buildOutputPlan } from "../src/output/outputCore";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { describe, expect, inject, it } from "vitest";
import {
  evaluateWithRustOptions,
  fixtureFromSource,
  isRustEligibleFixture,
  optionsFor
} from "./evaluationParitySupport";

const evaluateWithProvidedRust = (
  repoRoot: string,
  elements: Parameters<typeof evaluateWithRustOptions>[1],
  options: Parameters<typeof evaluateWithRustOptions>[2]
) => {
  const prebuiltBinaryPath = inject("rustFixtureParityBinaryPath" as never) as unknown;
  if (typeof prebuiltBinaryPath !== "string" || prebuiltBinaryPath.trim().length === 0) {
    throw new Error("rustFixtureParityBinaryPath was not provided as a non-empty path");
  }
  return evaluateWithRustOptions(repoRoot, elements, options, { prebuiltBinaryPath });
};

describe("geometry collection value-for Rust evaluation", () => {
  it("evaluates only the selected numbers as typed binders for geometry range maps", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const i: number = 0",
      "const points: point[] = for i in range(min: i, max: 4, step: 2) { coordinate(x: 40 / (i - 2), y: 1) }",
      "line Selected = segment(start: points[0], end: points[2])"
    ].join("\n"));
    expect(isRustEligibleFixture(fixture)).toBe(true);
    expect(fixture.elements.map(element => element.name)).toEqual(["Selected"]);
    const options = optionsFor(fixture);
    for (const payload of [
      evaluateElementsReferencePayload(fixture.elements, options),
      evaluateWithProvidedRust(process.cwd(), fixture.elements, options)
    ]) {
      expect(payload.errors).toEqual([]);
      expect(payload.computedGeometry.find(geometry => geometry.name === "Selected")).toMatchObject({
        kind: "line", start: { x: -20, y: 1 }, end: { x: 20, y: 1 }
      });
      expect(payload.computedGeometryValues?.map(entry => entry.occurrence.mappedMemberIndex).sort()).toEqual([0, 2]);
      expect(payload.computedGeometryValues?.every(entry => !entry.value.elementId && !entry.value.name)).toBe(true);
    }
  });


  it("keeps two Module instances on their own range bounds and binder IDs", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "module Points(lo: number, hi: number) {",
      "  const points: point[] = for i in range(min: lo, max: hi, step: 2) { coordinate(x: i, y: 1) }",
      "  export { points: points }",
      "}",
      "instance near = Points(lo: 1, hi: 3)",
      "instance far = Points(lo: 7, hi: 11)",
      "line Selected = segment(start: near.points[1], end: far.points[2])"
    ].join("\n"), true);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const options = optionsFor(fixture);
    for (const payload of [
      evaluateElementsReferencePayload(fixture.elements, options),
      evaluateWithProvidedRust(process.cwd(), fixture.elements, options)
    ]) {
      expect(payload.errors).toEqual([]);
      expect(payload.computedGeometry.find(geometry => geometry.name === "Selected")).toMatchObject({
        kind: "line", start: { x: 3, y: 1 }, end: { x: 11, y: 1 }
      });
      expect(new Set(payload.computedGeometryValues?.map(entry => entry.occurrence.instancePath.join("/"))).size).toBe(2);
    }
  });

  it.each(["line", "path"] as const)("feeds demanded %s range members to the existing path-list consumer", (type) => {
    const fixture = fixtureFromSource([
      "nui 1",
      `const parts: ${type}[] = for i in range(min: 0, max: 2, step: 1) { segment(start: (0, i * 10), end: (10, i * 10)) }`,
      "line Selected = offset(sources: [parts[2]], distance: 1, side: @left, closed: false, suppressTrimWarnings: false)"
    ].join("\n"));
    expect(fixture.compiled?.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const options = optionsFor(fixture);
    for (const payload of [
      evaluateElementsReferencePayload(fixture.elements, options),
      evaluateWithProvidedRust(process.cwd(), fixture.elements, options)
    ]) {
      expect(payload.errors).toEqual([]);
      expect(payload.computedGeometry.find(geometry => geometry.name === "Selected")).toMatchObject({ kind: "offsetLine" });
      expect(payload.computedGeometryValues).toHaveLength(1);
      expect(payload.computedGeometryValues?.[0]?.occurrence.mappedMemberIndex).toBe(2);
      expect(payload.computedGeometryValues?.[0]?.value).toMatchObject({
        kind: "line", start: { x: 0, y: 20 }, end: { x: 10, y: 20 }
      });
    }
  });

  it("exposes point range cardinality and properties using the original normal consumers", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const points: point[] = for i in range(min: 0, max: 4, step: 1) { coordinate(x: i * 10, y: 0) }",
      "const count: number = points.length",
      "const selectedX: number = points[2]#x",
      "line Selected = segment(start: points[0], end: points[2])"
    ].join("\n"), true);
    const options = optionsFor(fixture);
    for (const payload of [
      evaluateElementsReferencePayload(fixture.elements, options),
      evaluateWithProvidedRust(process.cwd(), fixture.elements, options)
    ]) {
      expect(payload.errors).toEqual([]);
      expect(payload.computedGeometry.find(geometry => geometry.name === "Selected")).toMatchObject({
        kind: "line", length: 20, start: { x: 0, y: 0 }, end: { x: 20, y: 0 }
      });
      const values = evaluationPayloadToResult(payload).computedScalarBindings;
      for (const [name, value] of [["count", 5], ["selectedX", 20]] as const) {
        const binding = fixture.compiled?.doc.bindingAnalysis?.catalog.bindings.find(entry => entry.name === name);
        expect(binding).toBeDefined();
        expect(values?.get(binding!.id), name).toMatchObject({ status: "ok", value: { kind: "number", value } });
      }
    }
  });

  it("projects the consuming line but not its range values into SVG and print", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "namespace Pattern {",
      "  const points: point[] = for i in range(min: 0, max: 4, step: 1) { coordinate(x: i * 10, y: 0) }",
      "  line Selected = segment(start: points[0], end: points[2])",
      "}",
      "group PatternSet = Pattern::*",
      "layout Paper {",
      "  place PatternSet(at: (0, 0))",
      "}",
      "svg Sheet(layout: Paper, layers: [default], margin: 0)",
      "print PrintSheet(layout: Paper, layers: [default], paper: a4, overlap: 0)"
    ].join("\n"), true);
    const compiledDocument = fixture.compiled!.doc;
    const options = optionsFor(fixture);
    for (const payload of [
      evaluateElementsReferencePayload(fixture.elements, options),
      evaluateWithProvidedRust(process.cwd(), fixture.elements, options)
    ]) {
      expect(payload.errors).toEqual([]);
      const evaluation = evaluationPayloadToResult(payload);
      for (const output of [...compiledDocument.document.svgOutputs, ...compiledDocument.document.printOutputs]) {
        const plan = buildOutputPlan({ compiledDocument, output, evaluation });
        expect(plan.drawables.map(drawable => [drawable.kind, drawable.name])).toEqual([["line", "Selected"]]);
      }
    }
  });

  it("reports a failing body only when that range member is requested", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const points: point[] = for i in range(min: 0, max: 4, step: 2) { coordinate(x: 40 / (i - 2), y: 1) }",
      "line Selected = segment(start: points[1], end: (0, 0))"
    ].join("\n"));
    const options = optionsFor(fixture);
    for (const payload of [
      evaluateElementsReferencePayload(fixture.elements, options),
      evaluateWithProvidedRust(process.cwd(), fixture.elements, options)
    ]) {
      expect(payload.computedGeometry.some(geometry => geometry.name === "Selected")).toBe(false);
      expect(payload.computedGeometryValues ?? []).toEqual([]);
      expect(payload.errors.length).toBeGreaterThan(0);
    }
  });

  it("reports descending bounds consistently at length, property, and drawable reads", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const points: point[] = for i in range(min: 4, max: 0, step: 1) { coordinate(x: i * 10, y: 0) }",
      "const count: number = points.length",
      "const selectedX: number = points[2]#x",
      "line Selected = segment(start: points[0], end: points[2])"
    ].join("\n"), true);
    expect(fixture.compiled?.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    const options = optionsFor(fixture);
    for (const payload of [
      evaluateElementsReferencePayload(fixture.elements, options),
      evaluateWithProvidedRust(process.cwd(), fixture.elements, options)
    ]) {
      const values = evaluationPayloadToResult(payload).computedScalarBindings;
      for (const name of ["count", "selectedX"]) {
        const binding = fixture.compiled?.doc.bindingAnalysis?.catalog.bindings.find(entry => entry.name === name);
        expect(binding).toBeDefined();
        expect(values?.get(binding!.id), name).toMatchObject({
          status: "error", issueCode: "evaluation-range-min-greater-than-max"
        });
      }
      expect(payload.errors.map(error => error.message).join(" ")).toContain("evaluation-range-min-greater-than-max");
    }
  });

  it.each([true, false])("uses the same range length for a whole path-list input (valid=%s)", (valid) => {
    const fixture = fixtureFromSource([
      "nui 1",
      `const paths: path[] = for i in range(min: ${valid ? 0 : 4}, max: 0, step: 1) { segment(start: (0, i), end: (10, i)) }`,
      "line Selected = offset(sources: paths, distance: 1, side: @left, closed: false, suppressTrimWarnings: false)"
    ].join("\n"), true);
    const options = optionsFor(fixture);
    for (const payload of [
      evaluateElementsReferencePayload(fixture.elements, options),
      evaluateWithProvidedRust(process.cwd(), fixture.elements, options)
    ]) {
      if (valid) {
        expect(payload.errors).toEqual([]);
        expect(payload.computedGeometry.find(geometry => geometry.name === "Selected")).toMatchObject({ kind: "offsetLine" });
        expect(payload.computedGeometryValues?.map(entry => entry.occurrence.mappedMemberIndex)).toEqual([0]);
      } else {
        expect(payload.errors.map(error => error.message).join(" ")).toContain("evaluation-range-min-greater-than-max");
        expect(payload.computedGeometryValues ?? []).toEqual([]);
      }
    }
  });

  it.each([true, false])("uses a path fallback only for absence, not an invalid range (present=%s)", (present) => {
    const fixture = fixtureFromSource([
      "nui 1",
      "line Fallback = segment(start: (0, 0), end: (10, 0))",
      "const paths: path[] = for i in range(min: 4, max: 0, step: 1) { segment(start: (0, i), end: (10, i)) }",
      `const maybe: path[]? = if (${present}) { paths }`,
      "const selected: path[] = maybe ?? [Fallback]",
      "line Selected = offset(sources: selected, distance: 1, side: @left, closed: false, suppressTrimWarnings: false)"
    ].join("\n"), true);
    const options = optionsFor(fixture);
    for (const payload of [
      evaluateElementsReferencePayload(fixture.elements, options),
      evaluateWithProvidedRust(process.cwd(), fixture.elements, options)
    ]) {
      if (present) {
        expect(payload.errors.map(error => error.message).join(" ")).toContain("evaluation-range-min-greater-than-max");
        expect(payload.computedGeometry.some(geometry => geometry.name === "Selected")).toBe(false);
      } else {
        expect(payload.errors).toEqual([]);
        expect(payload.computedGeometry.some(geometry => geometry.name === "Selected")).toBe(true);
      }
    }
  });

  it.each([true, false])("chooses the coalescing collection before indexing (present=%s)", (present) => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const fallback: point[] = [(10, 0), (20, 0)]",
      "const points: point[] = for i in range(min: 0, max: 0, step: 1) { coordinate(x: i, y: 0) }",
      `const maybe: point[]? = if (${present}) { points }`,
      "const selected: point[] = maybe ?? fallback",
      "line Selected = segment(start: selected[1], end: (30, 0))"
    ].join("\n"), true);
    const options = optionsFor(fixture);
    for (const [engine, payload] of [
      ["TS", evaluateElementsReferencePayload(fixture.elements, options)],
      ["Rust", evaluateWithProvidedRust(process.cwd(), fixture.elements, options)]
    ] as const) {
      const line = payload.computedGeometry.find(geometry => geometry.name === "Selected");
      if (present) {
        expect(payload.errors.map(error => error.message).join(" "), engine).toContain("evaluation-collection-index-invalid");
        expect(line).toBeUndefined();
      } else {
        expect(payload.errors, engine).toEqual([]);
        expect(line).toMatchObject({ kind: "line", start: { x: 20, y: 0 }, end: { x: 30, y: 0 } });
      }
    }
  });

  it("preserves coordinate-backed map members through the Rust evaluation boundary", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const points: point[] = [(1, 2), (3, 4)]",
      "const mapped: point[] = for item in points { item }",
      "line Selected = segment(start: mapped[0], end: mapped[1])"
    ].join("\n"));
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const payload = evaluateWithProvidedRust(process.cwd(), fixture.elements, optionsFor(fixture));

    expect(payload.errors).toEqual([]);
    const selected = fixture.elements.find((element) => element.name === "Selected");
    expect(selected).toBeDefined();
    expect(payload.computedGeometry.find((geometry) => geometry.elementId === selected!.id)).toMatchObject({
      kind: "line",
      start: { x: 1, y: 2 },
      end: { x: 3, y: 4 }
    });
    expect(payload.computedGeometryValues).toHaveLength(2);
    expect(payload.computedGeometryValues?.every((entry) => !entry.value.elementId && !entry.value.name)).toBe(true);
  });

  it("materializes point map members only through their consuming geometry targets", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "point A = coordinate(x: 1, y: 2)",
      "point B = coordinate(x: 3, y: 4)",
      "const points: point[] = [A, B]",
      "const mapped: point[] = for item in points { item }",
      "line Selected = segment(start: mapped[0], end: mapped[1])"
    ].join("\n"));
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const payload = evaluateWithProvidedRust(process.cwd(), fixture.elements, optionsFor(fixture));

    expect(payload.errors).toEqual([]);
    const selected = fixture.elements.find((element) => element.name === "Selected");
    expect(selected).toBeDefined();
    expect(payload.computedGeometry.find((geometry) => geometry.elementId === selected!.id)).toMatchObject({
      kind: "line",
      start: { x: 1, y: 2 },
      end: { x: 3, y: 4 }
    });
    expect(payload.computedGeometryValues).toHaveLength(2);
  });

  it("preserves line-to-path assignability for lazy map members", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "line Base = segment(start: (0, 0), end: (10, 0))",
      "const lines: line[] = [Base]",
      "const mapped: path[] = for item in lines { item }",
      "line Selected = offset(sources: [mapped[0]], distance: 1, side: @left, closed: false, suppressTrimWarnings: false)"
    ].join("\n"));
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const payload = evaluateWithProvidedRust(process.cwd(), fixture.elements, optionsFor(fixture));

    expect(payload.errors).toEqual([]);
    const selected = fixture.elements.find((element) => element.name === "Selected");
    expect(selected).toBeDefined();
    expect(payload.computedGeometry.find((geometry) => geometry.elementId === selected!.id)).toMatchObject({
      kind: "offsetLine"
    });
  });
});

describe("geometry values in authored conditional scopes", () => {
  it.each([false, true])("demands only the active branch's alias (flip=%s)", flip => {
    const fixture = fixtureFromSource([
      "nui 1", `const flip: boolean = ${flip}`,
      "module Value(seed: number) {",
      "  const P: point = if (seed > 0) { coordinate(x: seed, y: 17) } else { coordinate(x: 1/0, y: 0) }",
      "  point Mark = from(source: P)", "  export { Mark: Mark }", "}",
      "if (flip) {",
      "  instance Bad = Value(seed: 0)",
      "  const BadValue: point = Bad.Mark",
      "  point Unavailable = from(source: BadValue)",
      "} else {",
      "  instance Good = Value(seed: 11)",
      "  const Alias: point = Good.Mark",
      "  point Selected = from(source: Alias)",
      "}",
      "point Independent = coordinate(x: 19, y: 23)"
    ].join("\n"), true);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const options = optionsFor(fixture);
    for (const payload of [evaluateElementsReferencePayload(fixture.elements, options),
      evaluateWithProvidedRust(process.cwd(), fixture.elements, options)]) {
      expect(payload.computedGeometry.filter(value=>value.name==="Selected")).toHaveLength(flip ? 0 : 1);
      if (!flip) expect(payload.computedGeometry.find(value=>value.name==="Selected")).toMatchObject({x:11,y:17});
      expect(payload.computedGeometry.find(value=>value.name==="Independent")).toMatchObject({x:19,y:23});
      expect(payload.computedGeometry.some(value=>value.name==="Unavailable")).toBe(false);
      const badAlias = fixture.compiled!.doc.geometryValueProgram!.find(entry =>
        fixture.compiled!.doc.statements[entry.sourceStatementIndex]?.name === "BadValue")!;
      expect(badAlias.lazy).toBe(true);
      const failed = payload.geometryValueErrors ?? [];
      expect(failed.filter(error=>JSON.stringify(badAlias.occurrence)===JSON.stringify(error.occurrence))).toHaveLength(0);
      // Active failing Module publishes its real originating drawable
      // error, not a second eager alias error. Inactive invocation is silent.
      const badId = fixture.elements.find(element=>element.type==="moduleInstance" && element.name==="Bad")!.id;
      const badMark = fixture.elements.find(element=>element.name==="Mark" && element.parentGroupId===badId)!;
      expect(payload.errors.map(error=>error.elementId)).toEqual(flip ? [badMark.id] : []);
    }
  });
});
