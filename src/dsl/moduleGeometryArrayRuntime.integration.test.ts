import { describe, expect, it } from "vitest";
import { compileDslDocument } from "@nuinuicad/nui-language";
import { parseDslSnapshot } from "@nuinuicad/nui-language";

const compileWithIds = (source: string, prefix = "array-module") => {
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 0 }, true);
  return compileDslDocument(source, {
    preparsed: parsed,
    stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `${prefix}:${index}`] as const))
  });
};

const errorsOf = (compiled: ReturnType<typeof compileWithIds>) =>
  compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error");

const named = (compiled: ReturnType<typeof compileWithIds>, name: string) => {
  const element = compiled.document?.elements.find((candidate) => candidate.name === name);
  if (!element) throw new Error(`missing element ${name}`);
  return element;
};

const namedUnder = (compiled: ReturnType<typeof compileWithIds>, name: string, parentName: string) => {
  const parent = named(compiled, parentName);
  const element = compiled.document?.elements.find((candidate) => candidate.name === name && candidate.parentGroupId === parent.id);
  if (!element) throw new Error(`missing element ${parentName}::${name}`);
  return element;
};

describe("module geometry array runtime", () => {
  it("lowers only the demanded members of a numeric range into non-drawable points", () => {
    const compiled = compileWithIds([
      "nui 1",
      "const lo: number = 0",
      "const hi: number = 4",
      "const points: point[] = for i in range(min: lo, max: hi, step: 2) { coordinate(x: i * 10, y: 1) }",
      "line Selected = segment(start: points[0], end: points[2])"
    ].join("\n"));

    expect(errorsOf(compiled)).toEqual([]);
    expect(compiled.document?.elements.map((element) => element.name)).toEqual(["Selected"]);
    const selected = named(compiled, "Selected");
    const targets = compiled.moduleGeometryRuntime?.geometryInputTargetsByRuntimeElementId.get(selected.id);
    expect([...targets?.keys() ?? []]).toEqual(["startPoint", "endPoint"]);
    for (const slot of ["startPoint", "endPoint"]) {
      expect(targets?.get(slot)).toMatchObject({ kind: "collectionIndex", value: { kind: "geometryValueMap", source: { kind: "scalar" } } });
    }
  });


  it("preserves selected-stage drawable targets in module-local inline join path lists", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module Draft() {",
      "  line L = segment(start: (0, 0), end: (10, 0))",
      "  move L(from: (0, 0), to: (0, 20))",
      "const L_shifted: line = L",
      "  move L(from: (0, 20), to: (0, 50))",
      "const L_finish: line = L",
      "  line Tail = segment(start: (30, 20), end: (10, 20))",
      "  line InlineJoin = join(paths: [L_shifted, Tail], closed: false)",
      "}",
      "instance Use = Draft()"
    ].join("\n"), "module-stage-join");

    expect(errorsOf(compiled)).toEqual([]);
    const inlineJoin = namedUnder(compiled, "InlineJoin", "Use");
    const targetsFor = (elementId: string) => compiled.moduleGeometryRuntime?.geometryInputTargetsByRuntimeElementId.get(elementId)?.get("pathIds");
    const targets = targetsFor(inlineJoin.id);
    expect(Array.isArray(targets)).toBe(true);
    if (!Array.isArray(targets)) throw new Error("expected a canonical module path target list");
    expect(targets.map((target) => target.kind === "drawable" ? [target.elementId, target.stagePath] : target.kind)).toEqual([
      [namedUnder(compiled, "L", "Use").id, [compiled.transformationRecipes![0]!.stageName]],
      [namedUnder(compiled, "Tail", "Use").id, ["final"]]
    ]);
    expect(inlineJoin.type).toBe("joinedPath");
  });

  it("lowers literal line[] arguments at existing path-list consumers with order and duplicates", () => {
    const compiled = compileWithIds([
      "nui 1",
      "line A = segment(start: (0, 0), end: (10, 0))",
      "line B = segment(start: (0, 10), end: (10, 10))",
      "module M(paths: path[]) {",
      "  line Copy = offset(sources: paths, distance: 1, side: @left, closed: false, suppressTrimWarnings: false)",
      "}",
      "instance Use = M(paths: [A, B, A])"
    ].join("\n"));

    expect(errorsOf(compiled)).toEqual([]);
    expect(compiled.document).not.toBeNull();
    const copy = namedUnder(compiled, "Copy", "Use");
    expect(copy.type).toBe("offsetLine");
    if (copy.type !== "offsetLine") throw new Error("expected offsetLine");
    expect(copy.baseLineIds).toEqual([named(compiled, "A").id, named(compiled, "B").id, named(compiled, "A").id]);
  });

  it("retains each indexed mapped path target in an authored construction list", () => {
    const compiled = compileWithIds([
      "nui 1",
      "line A = segment(start: (0, 0), end: (10, 0))",
      "line B = segment(start: (10, 0), end: (20, 0))",
      "const lines: line[] = [A, B]",
      "const mapped: path[] = for item in lines { item }",
      "line Use = offset(sources: [mapped[0], mapped[1]], distance: 1, side: @left, closed: false, suppressTrimWarnings: false)"
    ].join("\n"), "ordered-mapped-geometry-inputs");

    expect(errorsOf(compiled)).toEqual([]);
    const use = named(compiled, "Use");
    const target = compiled.moduleGeometryRuntime?.geometryInputTargetsByRuntimeElementId.get(use.id)?.get("baseLineIds");
    expect(Array.isArray(target)).toBe(true);
    if (!Array.isArray(target)) throw new Error("expected an ordered geometry target list");
    expect(target.map((entry) =>
      entry.kind === "geometryValueMap" || entry.kind === "geometryValue"
        ? entry.occurrence.mappedMemberIndex
        : undefined
    )).toEqual([0, 1]);
  });

  it("preserves line[] to path[] through local aliases and nested Module pass-through", () => {
    const compiled = compileWithIds([
      "nui 1",
      "line A = segment(start: (0, 0), end: (10, 0))",
      "line B = segment(start: (0, 10), end: (10, 10))",
      "module Inner(paths: path[]) {",
      "  line Copy = offset(sources: paths, distance: 1, side: @left, closed: false, suppressTrimWarnings: false)",
      "}",
      "module Outer(paths: line[]) {",
      "  const forwarded: path[] = paths",
      "  instance Child = Inner(paths: forwarded)",
      "}",
      "instance Use = Outer(paths: [A, B, A])"
    ].join("\n"));

    expect(errorsOf(compiled)).toEqual([]);
    expect(compiled.document).not.toBeNull();
    const child = compiled.document!.elements.find((candidate) => candidate.name === "Child");
    expect(child).toBeDefined();
    const copy = compiled.document!.elements.find((candidate) => candidate.name === "Copy" && candidate.parentGroupId === child?.id);
    expect(copy?.type).toBe("offsetLine");
    if (!copy || copy.type !== "offsetLine") throw new Error("expected nested offsetLine");
    expect(copy.baseLineIds).toEqual([named(compiled, "A").id, named(compiled, "B").id, named(compiled, "A").id]);
  });

  it("resolves exported arrays through qualified instance references without flattening source semantics", () => {
    const compiled = compileWithIds([
      "nui 1",
      "line A = segment(start: (0, 0), end: (10, 0))",
      "line B = segment(start: (0, 10), end: (10, 10))",
      "module Producer(paths: line[]) {",
      "  const edges: path[] = paths",
      "  export { edges: edges }",
      "}",
      "module Consumer(paths: path[]) {",
      "  line Copy = offset(sources: paths, distance: 1, side: @left, closed: false, suppressTrimWarnings: false)",
      "}",
      "instance Source = Producer(paths: [A, B, A])",
      "instance Use = Consumer(paths: Source.edges)",
      "line RootCopy = offset(sources: Source.edges, distance: 2, side: @right, closed: false, suppressTrimWarnings: false)"
    ].join("\n"));

    expect(errorsOf(compiled)).toEqual([]);
    expect(compiled.document).not.toBeNull();
    const expected = [named(compiled, "A").id, named(compiled, "B").id, named(compiled, "A").id];
    const moduleCopy = namedUnder(compiled, "Copy", "Use");
    const rootCopy = named(compiled, "RootCopy");
    expect(moduleCopy.type).toBe("offsetLine");
    expect(rootCopy.type).toBe("offsetLine");
    if (moduleCopy.type !== "offsetLine" || rootCopy.type !== "offsetLine") throw new Error("expected offsetLine values");
    expect(moduleCopy.baseLineIds).toEqual(expected);
    expect(rootCopy.baseLineIds).toEqual(expected);
  });

  it("accepts coordinate and derived point members in inline point[] arguments", () => {
    const compiled = compileWithIds([
      "nui 1",
      "line L = segment(start: (0, 0), end: (10, 0))",
      "module M(points: point[]) {",
      "}",
      "instance Use = M(points: [L#start, L#end, (1, 2)])"
    ].join("\n"));

    expect(errorsOf(compiled)).toEqual([]);
    expect(compiled.document).not.toBeNull();
  });

  it("preserves selected-stage point anchors through inline and aliased Module point[] inputs", () => {
    const compiled = compileWithIds([
      "nui 1",
      "line L = segment(start: (0, 0), end: (10, 0))",
      "const L_base: line = L",
      "move L(from: (0, 0), to: (4, 6), angleDeg: 0)",
      "const L_tilted: line = L",
      "move L(from: (4, 6), to: (9, 9), angleDeg: 0)",
      "const L_turned: line = L",
      "const selected: point[] = [L_base#start, L_tilted#end, L#start]",
      "const aliased: point[] = selected",
      "module M(points: point[]) {",
      "  line P = polyline(points: points, closed: false)",
      "}",
      "instance Direct = M(points: [L_base#start, L_tilted#end, L#start])",
      "instance Alias = M(points: aliased)"
    ].join("\n"), "module-selected-point-array-stages");

    expect(errorsOf(compiled)).toEqual([]);
    const lineId = named(compiled, "L").id;
    const expectedDerived = [
      { mode: "geometryValue", pointKey: "start", occurrence: { sourceStatementId: "module-selected-point-array-stages:2", instancePath: [] } },
      { mode: "geometryValue", pointKey: "end", occurrence: { sourceStatementId: "module-selected-point-array-stages:4", instancePath: [] } },
      { mode: "derived", elementId: lineId, pointKey: "start", stagePath: [compiled.transformationRecipes![1]!.stageName] }
    ];
    const direct = namedUnder(compiled, "P", "Direct");
    const alias = namedUnder(compiled, "P", "Alias");
    expect(direct.type).toBe("polyline");
    expect(alias.type).toBe("polyline");
    if (direct.type !== "polyline" || alias.type !== "polyline") {
      throw new Error("expected selected point arrays to produce Module polylines");
    }
    expect(direct.points).toMatchObject(expectedDerived);
    expect(alias.points).toMatchObject(expectedDerived);
  });

  it("passes named point[] values into polyline construction in module instances", () => {
    const compiled = compileWithIds([
      "nui 1",
      "line L = segment(start: (0, 0), end: (10, 0))",
      "line R = segment(start: (10, 0), end: (10, 10))",
      "const vertices: point[] = [L#start, L#end, R#end]",
      "module M(points: point[]) {",
      "  line P = polyline(points: points, closed: false)",
      "}",
      "instance Use = M(points: vertices)"
    ].join("\n"));

    expect(errorsOf(compiled)).toEqual([]);
    const polyline = namedUnder(compiled, "P", "Use");
    expect(polyline.type).toBe("polyline");
    if (polyline.type !== "polyline") throw new Error("expected polyline");
    expect(polyline.points).toHaveLength(3);
  });

  it("checks array argument assignability directionally", () => {
    const compiled = compileWithIds([
      "nui 1",
      "line A = segment(start: (0, 0), end: (10, 0))",
      "arc Arc = arc(center: (0, 0), radius: 5, start: 0, end: 90)",
      "const strict: line[] = [A]",
      "const broad: path[] = [Arc]",
      "module Strict(paths: line[]) {",
      "}",
      "module Broad(paths: path[]) {",
      "}",
      "instance Allowed = Broad(paths: strict)",
      "instance Rejected = Strict(paths: broad)"
    ].join("\n"));

    expect(errorsOf(compiled)).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "geometry-array-assignability-mismatch" })
    ]));
  });
});

const usedInlineGeometryArgument = (member: string, nested: boolean, endpoints: boolean) => [
  "nui 1",
  "line A = segment(start: (0, 0), end: (10, 0))",
  "line B = segment(start: (0, 10), end: (10, 10))",
  endpoints ? "module M(points: point[]) {" : "module M(paths: path[]) {",
  endpoints ? "  line Copy = polyline(points: points, closed: false)"
    : "  line Copy = offset(sources: paths, distance: 1, side: @left, closed: false, suppressTrimWarnings: false)",
  "}",
  ...(nested ? ["module Outer(P: path) {"] : []),
  endpoints ? `instance Direct = M(points: [${member}, (1, 2)])`
    : `instance Direct = M(paths: [${member}, ${nested ? "P" : "B"}])`,
  ...(nested ? ["}", "instance Use = Outer(P: A)"] : [])
].join("\n");

it.each([
  ["A.Missing[0]", false, false, "Missing"], ["A.Missing[0]#end", false, true, "Missing"],
  ["A[0]", false, false, "[0]"], ["A[0]#end", false, true, "[0]"],
  ["P.Missing[0]", true, false, "Missing"], ["P.Missing[0]#end", true, true, "Missing"],
  ["P[0]", true, false, "[0]"], ["P[0]#end", true, true, "[0]"]
] as const)("#2320 does not erase an invalid suffix on inline Module argument %s", (member, nested, endpoints, suffix) => {
  const source = usedInlineGeometryArgument(member, nested, endpoints);
  const compiled = compileDslDocument(source);
  expect(compiled.document).toBeNull();
  expect(errorsOf(compiled)).toContainEqual(expect.objectContaining({ code: "geometry-array-invalid-member" }));
  expect(errorsOf(compiled).some(diagnostic => diagnostic.code === "geometry-array-invalid-member" &&
    diagnostic.physicalSpan?.segments.some(segment => source.slice(segment.from, segment.to) === suffix))).toBe(true);
});

it.each([["A", false, false], ["A#end", false, true], ["P", true, false], ["P#end", true, true]] as const)(
  "#2320 keeps the canonical bare or endpoint inline argument %s through a real consumer",
  (member, nested, endpoints) => {
    const compiled = compileWithIds(usedInlineGeometryArgument(member, nested, endpoints));
    expect(errorsOf(compiled)).toEqual([]);
    const copy = named(compiled, "Copy");
    if (endpoints) {
      if (copy.type !== "polyline") throw new Error("expected polyline consumer");
      expect(copy.points[0]).toMatchObject({ mode: "derived", elementId: named(compiled, "A").id, pointKey: "end" });
    } else {
      if (copy.type !== "offsetLine") throw new Error("expected offset consumer");
      if (nested) {
        const a = named(compiled, "A").id;
        const target = { kind: "drawable", elementId: a, stagePath: ["final"] };
        expect(compiled.moduleGeometryRuntime?.geometryInputTargetsByRuntimeElementId.get(copy.id)?.get("baseLineIds"))
          .toMatchObject({ kind: "collectionValue", value: { kind: "leaf", targets: [target, target] } });
      } else {
        expect(copy.baseLineIds).toEqual([named(compiled, "A").id, named(compiled, "B").id]);
      }
    }
  }
);

it("#2320 rejects inline indexed suffixes before an enclosing Module is ever instantiated", () => {
  const source = usedInlineGeometryArgument("P.Missing[0]", true, false).replace("\ninstance Use = Outer(P: A)", "");
  const compiled = compileDslDocument(source);
  expect(compiled.document).toBeNull();
  expect(errorsOf(compiled).some(diagnostic => diagnostic.code === "geometry-array-invalid-member" &&
    diagnostic.physicalSpan?.segments.some(segment => source.slice(segment.from, segment.to) === "Missing"))).toBe(true);
});
