import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const fixture = (path: string) => [
  "nui 1", "namespace G {", "  const values: number[] = [1, 7]", `  for item in ${path} { // keep`,
  "    const value: number = item", "    point Mark = coordinate(x: value, y: 0)", "  }", "}"
].join("\n");

const compile = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `collection-for:${i}`]))
  });
  return { compiled, query: (caret: number) => queryDslReferenceSpellingEdits(source, compiled, caret) };
};

it.each([
  ["values", "expand", "::G::values"], ["::G::values", "shorten", "values"]
] as const)("preserves the collection selected by for when changing %s", (path, direction, replacement) => {
  const input = fixture(path);
  const { compiled, query } = compile(input);
  const from = input.lastIndexOf(path);
  const edit = query(from + 2)[direction];
  expect(edit).toEqual({ from, to: from + path.length, expectedText: path, newText: replacement });
  expect(query(input.indexOf("for item") + 5)).toEqual({});
  const rewritten = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
  expect(rewritten).toBe(fixture(replacement));
  for (const candidate of [compiled, compile(rewritten).compiled]) {
    expect(candidate.diagnostics).toEqual([]);
    expect(candidate.sourceElementsByStatementIndex.get(3)).toMatchObject({
      id: "collection-for:3", variableName: "item", iterationSourceValueId: "collection-for:2",
      iterationSourceOrder: 2, iterationElementValueType: { kind: "number" }
    });
  }
});

it("does not shorten to a different collection with the same name", () => {
  const input = [
    "nui 1", "const values: number[] = [5]", "namespace G {", "  const values: number[] = [41]",
    "  for item in ::values {", "    point Mark = coordinate(x: item, y: 0)", "  }", "}"
  ].join("\n");
  const { compiled, query } = compile(input);
  expect(compiled.diagnostics).toEqual([]);
  expect(compiled.sourceElementsByStatementIndex.get(4)).toMatchObject({ iterationSourceValueId: "collection-for:1" });
  expect(query(input.lastIndexOf("::values") + 2)).toEqual({});
});

const moduleFixture = (path: string, materialized: boolean) => [
  "nui 1", "module Cut() {", "  namespace Band {", "    const values: number[] = [1, 7]",
  `    for item in ${path} { // keep`, "      const value: number = item",
  "      point Mark = coordinate(x: value, y: 0)", "    }", "  }", "}",
  ...(materialized ? ["instance Sample = Cut()"] : [])
].join("\n");

it.each([
  ["values", "expand", "Band::values", false], ["Band::values", "shorten", "values", false],
  ["values", "expand", "Band::values", true], ["Band::values", "shorten", "values", true]
] as const)("keeps the same Module collection for %s (%s, %s, materialized %s)", (path, direction, replacement, materialized) => {
  const input = moduleFixture(path, materialized);
  const { compiled, query } = compile(input);
  const from = input.lastIndexOf(path);
  const edit = query(from + 2)[direction];
  expect(edit).toEqual({ from, to: from + path.length, expectedText: path, newText: replacement });
  expect(query(input.indexOf("for item") + 5)).toEqual({});
  const rewritten = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
  expect(rewritten).toBe(moduleFixture(replacement, materialized));
  const after = compile(rewritten).compiled;
  for (const candidate of [compiled, after]) {
    expect(candidate.diagnostics).toEqual([]);
    expect(candidate.moduleSemanticAnalysis?.definitionsByStatementId.get("collection-for:1")?.bodyStatements)
      .toEqual(expect.arrayContaining([expect.objectContaining({ statementId: "collection-for:4", statementKind: "element" })]));
    const loops = candidate.document?.elements.filter(e => e.type === "forGroup");
    if (materialized) expect(loops).toEqual([expect.objectContaining({
      iterationSourceValueId: expect.stringContaining("collection-for:3"),
      iterationElementValueType: { kind: "number" }, variableName: "item"
    })]);
    else expect(loops).toEqual([]);
  }
  const sourceId = (doc: typeof compiled) => doc.document?.elements.find(e => e.type === "forGroup")?.iterationSourceValueId;
  expect(sourceId(after)).toEqual(sourceId(compiled));
});

it.each([
  ["items", "expand", "::G::items"], ["::G::items", "shorten", "items"]
] as const)("preserves the collection and the independent carry plan when changing %s", (path, direction, replacement) => {
  const text = (source: string) => [
    "nui 1", "namespace G {", "  const Seed: number = 7", "  const items: number[] = [1, 2, 3]",
    `  for item in ${source} carry total: number = Seed { // keep`, "    next total = total + item",
    "  }", "  point Mark = coordinate(x: total, y: 0)", "}"
  ].join("\n");
  const input = text(path);
  const from = input.lastIndexOf(path);
  const { compiled, query } = compile(input);
  const edit = query(from + 2)[direction];
  expect(edit).toEqual({ from, to: from + path.length, expectedText: path, newText: replacement });
  const output = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
  expect(output).toBe(text(replacement));
  const after = compile(output).compiled;
  const beforePlan = compiled.bindingVersions?.immutableForGroups?.get("collection-for:4");
  expect(beforePlan?.carries[0]).toMatchObject({
    declaredType: { kind: "number" },
    initializer: { bindingId: "binding:collection-for:2" },
    nextExpression: { kind: "binary" }
  });
  for (const candidate of [compiled, after]) {
    expect(candidate.diagnostics).toEqual([]);
    expect(candidate.sourceElementsByStatementIndex.get(4)).toMatchObject({
      iterationSourceValueId: "collection-for:3", iterationElementValueType: { kind: "number" }, variableName: "item"
    });
  }
  expect(after.bindingVersions?.immutableForGroups?.get("collection-for:4")?.executionOwner).toEqual(beforePlan?.executionOwner);
  expect(after.bindingVersions?.immutableForGroups?.get("collection-for:4")?.carries[0]).toMatchObject({
    bindingId: beforePlan?.carries[0]?.bindingId, nextBindingId: beforePlan?.carries[0]?.nextBindingId
  });
});
