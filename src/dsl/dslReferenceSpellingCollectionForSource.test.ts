import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const fixture = (path: string) => [
  "nui 1", "group G {", "  const values: number[] = [1, 7]", `  for item in ${path} { // keep`,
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
    "nui 1", "const values: number[] = [5]", "group G {", "  const values: number[] = [41]",
    "  for item in ::values {", "    point Mark = coordinate(x: item, y: 0)", "  }", "}"
  ].join("\n");
  const { compiled, query } = compile(input);
  expect(compiled.diagnostics).toEqual([]);
  expect(compiled.sourceElementsByStatementIndex.get(4)).toMatchObject({ iterationSourceValueId: "collection-for:1" });
  expect(query(input.lastIndexOf("::values") + 2)).toEqual({});
});
