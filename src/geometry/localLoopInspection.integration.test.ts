import { describe, expect, it } from "vitest";
import { queryDslLocalRangeInspectionSite } from "@nuinuicad/nui-language";
import { localLoopInspectionSelectorFor } from "../scalars/localLoopInspectionCapture";
import { evaluateElements } from "./evaluate";
import { fixtureFromSource, optionsFor } from "../../test/evaluationParitySupport";

describe("#2468 actual root range binder retirement (TS)", () => {
  it.each([
    { ordered: false, owned: false }, { ordered: true, owned: false }, { ordered: true, owned: true }
  ])("uses the actual route (ordered document=$ordered, ordered owner=$owned)", ({ ordered, owned }) => {
    const unrelated = ordered ? [
      "for j in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
      "  next total = total + 1", "}"
    ] : [];
    const rows = ["nui 1", ...unrelated,
      "for i in range(min: 5, max: 6, step: 1) {",
      ...(owned ? ["  const v: number = i + 12"] : []),
      `  point P = coordinate(x: ${owned ? "v" : "i"}, y: 0)`, "}"];
    const fixture = fixtureFromSource(rows.join("\n"), true);
    const doc = fixture.compiled!.doc;
    const source = queryDslLocalRangeInspectionSite(doc, { line: 1 + unrelated.length, character: 4 });
    if (!source) throw new Error("missing authored target");
    const localLoopInspectionSelector = localLoopInspectionSelectorFor(source);
    const options = optionsFor(fixture);
    expect(options.bindingVersions?.requiresExecutionOrdering ?? false).toBe(ordered);
    expect(options.forGroupMutationOwnerByElementId?.has(source.ownerElementId) ?? false).toBe(owned);
    const ordinary = evaluateElements(fixture.elements, options);
    const { localLoopInspectionResult, ...inspected } = evaluateElements(fixture.elements, { ...options, localLoopInspectionSelector });
    expect(ordinary.errors).toEqual([]);
    expect(ordinary).not.toHaveProperty("localLoopInspectionResult");
    expect(inspected).toEqual(ordinary);
    const witness = owned ? { route: "ordered", terminal: "committed" } : { route: "generic", terminal: "retired" };
    expect(localLoopInspectionResult).toMatchObject({
      selector: localLoopInspectionSelector, status: "complete", unreached: false, failed: false,
      rows: [
        { ordinal: 0, binder: 5, ...witness, value: { kind: "number", value: 5 } },
        { ordinal: 1, binder: 6, ...witness, value: { kind: "number", value: 6 } }
      ]
    });
  });
});

describe("#2468 actual local const-name retirement (TS)", () => {
  const cases = [
    { declaration: "const v: number = 1 / (i - 5)", consumer: "point P = coordinate(x: v, y: 0)", kind: "number", values: [1], ordinals: [1], failed: true },
    { declaration: "const v: boolean = i > 5", consumer: "point P = coordinate(x: if (v) { 1 } else { 0 }, y: 0)", kind: "boolean", values: [false, true], ordinals: [0, 1], failed: false },
    { declaration: 'const v: string = "前身頃"', consumer: "text T = label(text: v, anchor: none, size: 3)", kind: "string", values: ["前身頃", "前身頃"], ordinals: [0, 1], failed: false }
  ];
  it.each(cases.flatMap(fixture => [false, true].map(ordered => ({ ...fixture, ordered }))))(
    "reads only actual values of $declaration (ordered=$ordered)", ({ declaration, consumer, kind, values, ordinals, failed, ordered }) => {
    const unrelated = ordered ? [
      "for j in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
      "  next total = total + 1", "}"
    ] : [];
    const fixture = fixtureFromSource([
      "nui 1", ...unrelated, "for i in range(min: 5, max: 6, step: 1) {",
      `  ${declaration}`, `  ${consumer}`, "}"
    ].join("\n"), true);
    const target = queryDslLocalRangeInspectionSite(fixture.compiled!.doc, { line: 2 + unrelated.length, character: 8 });
    expect(target?.selected.kind).toBe("const-name");
    if (!target) throw new Error("missing declaration selection");
    const options = optionsFor(fixture);
    const localLoopInspectionSelector = localLoopInspectionSelectorFor(target);
    const ordinary = evaluateElements(fixture.elements, options);
    const { localLoopInspectionResult, ...inspected } = evaluateElements(fixture.elements, { ...options, localLoopInspectionSelector });
    expect(inspected).toEqual(ordinary);
    expect(localLoopInspectionResult).toMatchObject({
      selector: localLoopInspectionSelector,
      status: "complete", unreached: false, failed,
      rows: values.map((value, index) => ({
        ordinal: ordinals[index], binder: 5 + ordinals[index]!,
        route: ordered ? "ordered" : "generic", terminal: ordered ? "committed" : "retired", value: { kind, value }
      }))
    });
  });
});

it("does not evaluate an unused generic local const just to inspect it", () => {
  const fixture = fixtureFromSource([
    "nui 1", "for i in range(min: 5, max: 6, step: 1) {",
    '  const v: string = "前身頃"', "  point P = coordinate(x: i, y: 0)", "}"
  ].join("\n"), true);
  const target = queryDslLocalRangeInspectionSite(fixture.compiled!.doc, { line: 2, character: 8 });
  if (!target) throw new Error("missing declaration selection");
  const options = optionsFor(fixture);
  expect(target.requiresExecutionOrdering).toBe(false);
  const localLoopInspectionSelector = localLoopInspectionSelectorFor(target);
  const ordinary = evaluateElements(fixture.elements, options);
  const { localLoopInspectionResult, ...inspected } =
    evaluateElements(fixture.elements, { ...options, localLoopInspectionSelector });
  expect(inspected).toEqual(ordinary);
  expect(localLoopInspectionResult).toMatchObject({
    selector: localLoopInspectionSelector, status: "complete", unreached: true, failed: false, rows: []
  });
});

it.each([false, true])("records only reached partial-expression occurrences (ordered=%s)", ordered => {
  const unrelated = ordered ? [
    "for j in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
    "  next total = total + 1", "}"
  ] : [];
  const declaration = "  const v: number = if (i > 5) { i + 12 } else { i + 50 }";
  const fixture = fixtureFromSource([
    "nui 1", ...unrelated, "for i in range(min: 5, max: 6, step: 1) {",
    declaration, "  point P = coordinate(x: v, y: 0)", "}"
  ].join("\n"), true);
  const target = queryDslLocalRangeInspectionSite(fixture.compiled!.doc, {
    line: 2 + unrelated.length, character: declaration.indexOf("12") + 1
  });
  expect(target?.selected.kind).toBe("const-expression");
  expect(target?.expression).toBe("12");
  if (!target || target.selected.kind !== "const-expression") throw new Error("missing partial expression target");
  const localLoopInspectionSelector = localLoopInspectionSelectorFor(target);
  const options = optionsFor(fixture);
  const ordinary = evaluateElements(fixture.elements, options);
  const { localLoopInspectionResult, ...inspected } =
    evaluateElements(fixture.elements, { ...options, localLoopInspectionSelector });
  expect(inspected).toEqual(ordinary);
  expect(localLoopInspectionResult).toMatchObject({
    selector: localLoopInspectionSelector, status: "complete", unreached: true, failed: false,
    rows: [{
      ordinal: 1, binder: 6, route: ordered ? "ordered" : "generic", terminal: ordered ? "committed" : "retired",
      value: { kind: "number", value: 12 }
    }]
  });
  expect(evaluateElements(fixture.elements, {
    ...options, localLoopInspectionSelector: {
      ...localLoopInspectionSelector, selected: { ...target.selected, targetPath: [] }
    }
  }).localLoopInspectionResult).toBeUndefined();
});

it.each([false, true])("proves the exact ordered prefix from two actual numeric loop frames (ordered=%s)", ordered => {
  const prefix = ordered ? [
    "for j in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
    "  next total = total + 1", "}"
  ] : [];
  const fixture = fixtureFromSource([
    "nui 1", ...prefix, "for i in range(min: 3, max: 4, step: 1) {",
    "  for k in range(min: i, max: i + 1, step: 1) {",
    "    point P = coordinate(x: k, y: i)", "  }", "}"
  ].join("\n"), true);
  const target = queryDslLocalRangeInspectionSite(fixture.compiled!.doc, { line: 2 + prefix.length, character: 6 });
  if (!target?.ancestor) throw new Error("missing direct authored ancestor");
  const localLoopInspectionSelector = localLoopInspectionSelectorFor(target);
  const options = optionsFor(fixture);
  const ordinary = evaluateElements(fixture.elements, options);
  const { localLoopInspectionResult, ...inspected } = evaluateElements(fixture.elements, { ...options, localLoopInspectionSelector });
  expect(ordinary.errors).toEqual([]);
  expect(inspected).toEqual(ordinary);
  expect(localLoopInspectionResult?.selector).toEqual(localLoopInspectionSelector);
  expect(localLoopInspectionResult?.rows.map(row => [row.ordinal, row.binder, row.path])).toEqual([
    [0, 3, [{ ordinal: 0, binder: 3 }, { ordinal: 0, binder: 3 }]],
    [1, 4, [{ ordinal: 0, binder: 3 }, { ordinal: 1, binder: 4 }]],
    [2, 4, [{ ordinal: 1, binder: 4 }, { ordinal: 0, binder: 4 }]],
    [3, 5, [{ ordinal: 1, binder: 4 }, { ordinal: 1, binder: 5 }]]
  ]);
});

describe("#2468 D1 direct numeric const in a single local Module", () => {
  const sourceLines = [
    "nui 1", "module Mark() {", "  for i in range(min: 0, max: 1, step: 1) {",
    "    const selected: number = i + 12", "    point P = coordinate(x: selected, y: 0)",
    "  }", "}", "instance One = Mark()"
  ];
  it.each([
    { character: 11, kind: "const-name", expression: "i + 12", values: [12, 13] },
    { character: 35, kind: "const-expression", expression: "12", values: [12, 12] }
  ])("captures $kind from committed frames without changing ordinary evaluation", ({ character, kind, expression, values }) => {
    const fixture = fixtureFromSource(sourceLines.join("\n"), true);
    const site = queryDslLocalRangeInspectionSite(fixture.compiled!.doc, { line: 3, character });
    expect(site).toMatchObject({ expression, selected: { kind } });
    if (!site) throw new Error("missing Module range target");
    const selector = localLoopInspectionSelectorFor(site);
    expect(selector.moduleInstanceId).toBe(fixture.compiled!.doc.moduleMaterialization?.instanceBaseGeometrySnapshots[0]?.instanceId);
    const options = optionsFor(fixture);
    const baseline = evaluateElements(fixture.elements, options);
    const inspect = (localLoopInspectionSelector: typeof selector) =>
      evaluateElements(fixture.elements, { ...options, localLoopInspectionSelector });
    const { localLoopInspectionResult, ...inspected } = inspect(selector);
    expect(baseline.errors).toEqual([]);
    expect(baseline).not.toHaveProperty("localLoopInspectionResult");
    expect(inspected).toEqual(baseline);
    expect(localLoopInspectionResult).toMatchObject({ selector, status: "complete", failed: false, unreached: false,
      rows: values.map((value, ordinal) => ({ ordinal, binder: ordinal, route: "ordered", terminal: "committed",
        value: { kind: "number", value } }))
    });
    expect(inspect({ ...selector, moduleInstanceId: "unrelated" })).toEqual(baseline);
  });
  it.each(["uninstantiated", "ambiguous"])("withholds %s Module bodies", (scenario) => {
    const lines = scenario === "ambiguous" ? [...sourceLines, "instance Two = Mark()"] : sourceLines.slice(0, -1);
    const fixture = fixtureFromSource(lines.join("\n"), true);
    expect(queryDslLocalRangeInspectionSite(fixture.compiled!.doc, { line: 3, character: 11 })).toBeNull();
  });
});

it.each([
  { token: "selected", values: [11, 12], kind: "const-name" },
  { token: "x +", values: [1, 2], kind: "const-expression" }
])("#2468 C1 retires only the selected scalar in a real Record iteration ($kind)", ({ token, values, kind }) => {
  const lines = [
    "nui 1", "record Pair(x: number, label: string)",
    'const entries: Pair[] = [Pair(x: 1, label: "one"), Pair(x: 2, label: "two")]',
    "for item in entries {", "  const selected: number = item.x + 10",
    "  point Result = coordinate(x: selected, y: 0)", "}"
  ];
  const f = fixtureFromSource(lines.join("\n"), true);
  const doc = f.compiled!.doc;
  const options = optionsFor(f);
  const target = queryDslLocalRangeInspectionSite(doc, { line: 4, character: lines[4]!.indexOf(token) });
  if (!target) throw new Error("missing selected exact Record field witness");
  expect(target.collection?.valueType).toMatchObject({ kind: "recordField", fieldIndex: 0 });
  expect(target.selected.kind).toBe(kind);
  expect(queryDslLocalRangeInspectionSite(doc, { line: 3, character: lines[3]!.indexOf("item") })).toBeNull();
  const localLoopInspectionSelector = localLoopInspectionSelectorFor(target);
  const baseline = evaluateElements(f.elements, options);
  const { localLoopInspectionResult, ...ordinary } = evaluateElements(f.elements, { ...options, localLoopInspectionSelector });
  expect(ordinary).toEqual(baseline);
  expect(localLoopInspectionResult).toMatchObject({
    status: "complete", unreached: false, failed: false,
    rows: values.map((value, ordinal) => ({
      ordinal, binder: ordinal, route: "ordered", terminal: "committed",
      member: { kind: "number", value: ordinal + 1 }, value: { kind: "number", value }
    }))
  });
});

it.each([
  { property: "x", geometryKind: "point", source: ["const entries: point[] = [(1, 2), (2, 4)]"] },
  { property: "length", geometryKind: "line", source: ["line A = segment(start: (0, 0), end: (1, 0))",
    "line B = segment(start: (0, 0), end: (2, 0))", "const entries: line[] = [A, B]"] }
].flatMap(lane => [false, true].flatMap(ordered => [false, true].map(fragment => ({ ...lane, ordered, fragment })))))(
  "#2468 C2 publishes the exact prepared $geometryKind const (ordered=$ordered, fragment=$fragment)",
  ({ property, geometryKind, source, ordered, fragment }) => {
    const unrelated = ordered ? ["for j in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
      "  next total = total + 1", "}"] : [];
    const text = `  const selected: number = item#${property} + 10`;
    const lines = ["nui 1", ...unrelated, ...source, "for item in entries {", text,
      "  point Result = coordinate(x: selected, y: 0)", "}"];
    const f = fixtureFromSource(lines.join("\n"), true);
    const doc = f.compiled!.doc;
    const options = optionsFor(f);
    const line = lines.indexOf(text);
    expect(Boolean(options.bindingVersions?.requiresExecutionOrdering)).toBe(ordered);
    const site = queryDslLocalRangeInspectionSite(doc, { line, character: fragment ? text.indexOf("#") + 1 : text.indexOf("selected") });
    if (!site) throw new Error("missing exact active geometry selection");
    expect(site.collection?.valueType).toEqual({ kind: "geometryMember", geometryKind });
    expect(site.selected.kind).toBe(fragment ? "const-expression" : "const-name");
    const localLoopInspectionSelector = localLoopInspectionSelectorFor(site);
    const { localLoopInspectionResult, ...ordinary } = evaluateElements(f.elements, { ...options, localLoopInspectionSelector });
    expect(ordinary).toEqual(evaluateElements(f.elements, options));
    expect(localLoopInspectionResult).toMatchObject({
      status: "complete", rows: (fragment ? [1, 2] : [11, 12]).map((value, ordinal) => ({
        ordinal, binder: ordinal, route: ordered ? "ordered" : "generic", terminal: ordered ? "committed" : "retired",
        value: { kind: "number", value }
      }))
    });
    expect(localLoopInspectionResult?.rows.every(row => !Object.hasOwn(row, "member"))).toBe(true);
  }
);
