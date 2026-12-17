import { describe, expect, it } from "vitest";
import { compileDslDocument } from "@nuinuicad/nui-language";
import { parseDslSnapshot } from "@nuinuicad/nui-language";
import { dslCompletionInsertionTextFor, queryDslCompletion } from "@nuinuicad/nui-language";

const revision = 33;

const compile = (source: string) => {
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: revision });
  return compileDslDocument(source, {
    preparsed: parsed,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `array-completion:${index}`]))
  });
};

const queryAt = (source: string, marker: string) => {
  const compiled = compile(source);
  const position = source.lastIndexOf(marker) + marker.length;
  expect(position).toBeGreaterThanOrEqual(marker.length);
  return queryDslCompletion({
    source: { normalizedSource: source, sourceRevision: revision },
    position,
    semantic: { sourceRevision: revision, sourceText: source, compiled }
  });
};

const labels = (result: ReturnType<typeof queryDslCompletion>) => result?.candidates.map((candidate) => candidate.label) ?? [];

const geometryBase = [
  "nui 1",
  "point A = coordinate(x: 0, y: 0)",
  "point B = coordinate(x: 10, y: 0)",
  "line L = segment(start: A, end: B)",
  "arc Curve = arc(center: A, radius: 10, start: 0, end: 90, direction: @counterclockwise)"
];

describe("range-source completion", () => {
  it("completes the value-for source without replacing the binder or body", () => {
    const source = ["nui 1", "const values: number[] = for i in ra { i * 10 }"].join("\n");
    const result = queryAt(source, "in ra");
    const range = result?.replacementRange;
    expect(range && source.slice(range.from, range.to)).toBe("ra");
    const candidate = result?.candidates.find(item => item.label.startsWith("range(min:"));
    expect(candidate).toBeDefined();
    const completed = source.slice(0, range!.from) +
      dslCompletionInsertionTextFor(candidate!, result!.category, range!, source) + source.slice(range!.to);
    expect(completed).toBe("nui 1\nconst values: number[] = for i in range(min: 0, max: 0, step: 1) { i * 10 }");
    expect(compile(completed).diagnostics.filter(item => item.severity === "error")).toEqual([]);
  });

  it("uses the same source completion for geometry collection results", () => {
    const source = "nui 1\nconst points: point[] = for i in ran { coordinate(x: i, y: 0) }";
    expect(labels(queryAt(source, "in ran"))).toContain("range(min: 0, max: 0, step: 1)");
  });

  it("offers only enclosing numeric operands at the range bounds, without the local binder", () => {
    const source = [
      "nui 1",
      "const limit: number = 4",
      'const literal: string = "x"',
      "const values: number[] = for i in range(min: lim, max: limit, step: 1) { i }"
    ].join("\n");
    const result = queryAt(source, "min: lim");
    expect(labels(result)).toContain("limit");
    expect(labels(result)).not.toContain("literal");
    expect(labels(result)).not.toContain("i");
    expect(source.slice(result!.replacementRange.from, result!.replacementRange.to)).toBe("lim");
    const empty = queryAt(source.replace("min: lim", "min: "), "min: ");
    expect(labels(empty)).toContain("limit");
    const incomplete = queryAt(source.replace(", max: limit, step: 1", ""), "min: lim");
    // A structurally incomplete call does not have an exact binding snapshot.
    // Keep numeric syntax suggestions, but do not guess a lexical binder.
    expect(labels(incomplete)).toContain("sqrt");
    expect(labels(incomplete)).not.toContain("i");
  });

  it("reuses numeric bound completion for a Module conditional collection branch", () => {
    const source = [
      "nui 1",
      "module M(limit: number) {",
      "  const values: number[] = if (limit < 3) { for i in range(min: 0, max: limit, step: 1) { i + limit } } else { [1] }",
      "}"
    ].join("\n");
    const result = queryAt(source, "max: lim");
    expect(labels(result)).toContain("limit");
    expect(labels(result)).not.toContain("i");
    const empty = queryAt(source.replace("max: limit", "max: "), "max: ");
    expect(labels(empty)).toContain("limit");
    const prefix = queryAt(source.replace("range(min: 0, max: limit, step: 1)", "ra"), "in ra");
    expect(labels(prefix)).toContain("range(min: 0, max: 0, step: 1)");
    const blankSource = queryAt(source.replace("range(min: 0, max: limit, step: 1) ", ""), "in ");
    expect(labels(blankSource)).toContain("range(min: 0, max: 0, step: 1)");
  });

  it("does not propose a range for records, plain bindings or an existing call", () => {
    for (const line of [
      "const values: Item[] = for i in ra { i }",
      "const value: number = ra",
      "const values: number[] = for i in range(min: 0, max: 0, step: 1) { i }"
    ]) {
      const source = ["nui 1", "record Item(n: number)", line].join("\n");
      expect(labels(queryAt(source, "ra")).every(label => !label.startsWith("range(min:"))).toBe(true);
    }
  });
});

describe("geometry array expected-type completion", () => {
  it("filters inline members by point/line/path interface", () => {
    const strict = [...geometryBase, "const strict: line[] = []"].join("\n");
    expect(labels(queryAt(strict, "["))).toContain("L");
    expect(labels(queryAt(strict, "["))).not.toContain("Curve");

    const paths = [...geometryBase, "const paths: path[] = []"].join("\n");
    expect(labels(queryAt(paths, "["))).toEqual(expect.arrayContaining(["L", "Curve"]));

    const points = [...geometryBase, "const points: point[] = []"].join("\n");
    expect(labels(queryAt(points, "["))).toEqual(expect.arrayContaining(["A", "B", "L.start", "L.end"]));
  });

  it("reuses broad-path completion for Join's paths parameter", () => {
    const source = [...geometryBase, "line Joined = join(paths: [], closed: false)"].join("\n");
    const result = queryAt(source, "paths: [");

    expect(result?.category).toBe("geometryArrayValue");
    expect(labels(result)).toEqual(expect.arrayContaining(["L", "Curve"]));

    const named = [
      ...geometryBase,
      "const strict: line[] = [L]",
      "const paths: path[] = [Curve]",
      "line Joined = join(paths: , closed: false)"
    ].join("\n");
    expect(labels(queryAt(named, "paths: "))).toEqual(expect.arrayContaining(["strict", "paths"]));
  });

  it("offers only assignable named arrays for a whole-array reference", () => {
    const source = [
      ...geometryBase,
      "const strict: line[] = [L]",
      "const paths: path[] = [Curve]",
      "const points: point[] = [A]",
      "const copy: path[] = "
    ].join("\n");
    const result = queryAt(source, "const copy: path[] = ");
    expect(labels(result)).toEqual(expect.arrayContaining(["strict", "paths"]));
    expect(labels(result)).not.toContain("points");
  });

  it("projects an optional geometry-array declaration to its underlying completion shape", () => {
    const source = [
      ...geometryBase,
      "const paths: path[]? = []"
    ].join("\n");
    expect(labels(queryAt(source, "const paths: path[]? = ["))).toEqual(expect.arrayContaining(["L", "Curve"]));
  });

  it("uses the Module parameter array type for inline and named arguments", () => {
    const named = [
      ...geometryBase,
      "const strict: line[] = [L]",
      "const paths: path[] = [Curve]",
      "module Use(paths: path[]) {",
      "}",
      "instance x = Use(paths: )"
    ].join("\n");
    expect(labels(queryAt(named, "paths: "))).toEqual(expect.arrayContaining(["strict", "paths"]));

    const inline = [
      ...geometryBase,
      "module Use(paths: path[]) {",
      "}",
      "instance x = Use(paths: [])"
    ].join("\n");
    const result = queryAt(inline, "paths: [");
    expect(labels(result)).toEqual(expect.arrayContaining(["L", "Curve"]));
    expect(inline.slice(result!.replacementRange.from, result!.replacementRange.to)).toBe("");
  });

  it("offers Module array parameters inside local array declarations", () => {
    const source = [
      "nui 1",
      "module Copy(paths: path[]) {",
      "  const local: path[] = ",
      "}",
    ].join("\n");
    expect(labels(queryAt(source, "const local: path[] = "))).toContain("paths");
  });

  it("offers compatible exported arrays through a qualified instance reference", () => {
    const source = [
      "nui 1",
      "module Maker() {",
      "  point A = coordinate(x: 0, y: 0)",
      "  point B = coordinate(x: 10, y: 0)",
      "  line L = segment(start: A, end: B)",
      "  const edges: line[] = [L]",
      "  export { edges: edges }",
      "}",
      "instance made = Maker()",
      "const copy: path[] = made."
    ].join("\n");
    const result = queryAt(source, "made.");
    const edges = result?.candidates.find((candidate) => candidate.label === "edges");
    expect(edges?.kind).toBe("binding");
    const range = result!.replacementRange;
    const completed = source.slice(0, range.from) +
      dslCompletionInsertionTextFor(edges!, result!.category, range, source) + source.slice(range.to);
    expect(completed).toBe(source + "edges");
    expect(compile(completed).diagnostics.filter(item => item.severity === "error")).toEqual([]);
    expect(labels(queryAt(source.replace("made.", "made::"), "made::"))).not.toContain("edges");
  });

  it("inserts authored endpoints from public lines inside typed Module point-array arguments", () => {
    const base = [
      "nui 1",
      "module Make() {",
      "  line Edge = segment(start: (0, 0), end: (6, 0))",
      "  point Pin = coordinate(x: 2, y: 0)",
      "  const pins: point[] = [Pin]",
      "  export { Edge: Edge, Pin: Pin, pins: pins }",
      "}",
      "module Take(points: point[]) {",
      "}",
      "instance I = Make()"
    ].join("\n");
    const inline = `${base}\ninstance C = Take(points: [I., I.Pin])`;
    const candidates = queryAt(inline, "points: [I.");
    expect(labels(candidates)).toEqual(expect.arrayContaining(["Edge#start", "Edge#end", "Pin"]));
    expect(labels(candidates)).not.toContain("Edge.start");
    const whole = `${base}\ninstance C = Take(points: I.)`;
    expect(labels(queryAt(whole, "points: I."))).toEqual(["pins"]);
    const retired = inline.replace("[I.", "[I::");
    expect(labels(queryAt(retired, "points: [I::"))).not.toContain("Edge#start");
    expect(compile(inline.replace("[I.,", "[I.Edge.start,")).diagnostics.some(item => item.severity === "error")).toBe(true);

    for (const [text, marker, endpoint] of [
      [inline, "points: [I.", "start"],
      [inline, "points: [I.", "end"],
      [inline.replace("[I.,", "[I.Edge#end,"), "points: [I.Ed", "start"],
      [inline.replace("[I.,", "[I.Edge#start,"), "points: [I.Ed", "end"]
    ] as const) {
      const result = queryAt(text, marker);
      const candidate = result?.candidates.find(item => item.label === `Edge#${endpoint}`);
      expect(candidate?.identity).toMatch(new RegExp(`:${endpoint}$`));
      const range = result!.replacementRange;
      const insert = dslCompletionInsertionTextFor(candidate!, result!.category, range, text);
      const applied = text.slice(0, range.from) + insert + text.slice(range.to);
      expect(applied).toBe(`${base}\ninstance C = Take(points: [I.Edge#${endpoint}, I.Pin])`);
      expect(compile(applied).diagnostics.filter(item => item.severity === "error")).toEqual([]);
    }
  });

  it("advertises immutable geometry-array types for const declarations", () => {
    const constSource = "const value: pa";
    expect(labels(queryAt(constSource, "pa"))).toEqual(expect.arrayContaining(["point[]", "path[]"]));

  });
});

it("#1967 completes immutable public geometry by canonical interface, not backing name", () => {
  const base = [
    "nui 1", "module Provider() {",
    "  const G: line = segment(start: (0, 0), end: (6, 0))",
    "  point P = coordinate(x: 2, y: 0)",
    "  line Hidden = segment(start: (0, 1), end: (6, 1))",
    "  export { fixed: G, tip: P }", "}",
    "module Take(edge: line) {", "}",
    "instance A = Provider()"
  ].join("\n");
  for (const [tail, marker, expected] of [
    ["const Members: point[] = [A.]", "[A.", ["fixed#end", "fixed#start", "tip"]],
    ["const Members: path[] = [A.]", "[A.", ["fixed"]],
    ["instance X = Take(edge: A.)", "edge: A.", ["fixed"]]
  ] as const) {
    expect(labels(queryAt(base + "\n" + tail, marker)).sort()).toEqual(expected);
  }
});
