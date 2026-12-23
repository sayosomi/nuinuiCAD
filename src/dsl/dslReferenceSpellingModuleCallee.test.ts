import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const group = [
  "namespace Makers {",
  "  module Piece(length: number) {",
  "    point P = coordinate(x:length,y:0)",
  "    export { P }",
  "  }",
  "  instance Cut = CALLEE(length:7) // keep",
  "}"
];
const text = (callee: string, nested: boolean) => [
  "nui 1",
  ...(nested ? ["module Outer() {", ...group.map(line => "  " + line), "}", "instance Use = Outer()"] : group)
].join("\n").replace("CALLEE", callee);

const compile = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `m2-callee:${i}`]))
  });
  return { compiled, query: (position: number) => queryDslReferenceSpellingEdits(source, compiled, position) };
};

it.each([
  { nested: false, spelling: "Piece", expand: "::Makers::Piece" },
  { nested: false, spelling: "Makers::Piece", expand: "::Makers::Piece", shorten: "Piece" },
  { nested: false, spelling: "::Makers::Piece", shorten: "Piece" },
  { nested: true, spelling: "Piece", expand: "Makers::Piece" },
  { nested: true, spelling: "Makers::Piece", shorten: "Piece" }
])("preserves the exact local callee and its argument: $nested $spelling", ({ nested, spelling, expand, shorten }) => {
  const source = text(spelling, nested);
  const from = source.lastIndexOf(spelling);
  const { compiled, query } = compile(source);
  expect(compiled.diagnostics).toEqual([]);
  const original = compiled.moduleSemanticAnalysis?.instances.find(instance => instance.name === "Cut");
  expect(original?.callee?.definitionStatementId).toBe(nested ? "m2-callee:3" : "m2-callee:2");
  expect(query(from + 1)).toEqual({
    ...(expand ? { expand: { from, to: from + spelling.length, expectedText: spelling, newText: expand } } : {}),
    ...(shorten ? { shorten: { from, to: from + spelling.length, expectedText: spelling, newText: shorten } } : {})
  });
  for (const edit of Object.values(query(from + 1))) {
    const edited = source.slice(0, edit.from) + edit.newText + source.slice(edit.to);
    expect(edited).toBe(text(edit.newText, nested));
    const candidate = compile(edited).compiled;
    expect(candidate.diagnostics).toEqual([]);
    const actual = candidate.moduleSemanticAnalysis?.instances.find(instance => instance.name === "Cut");
    expect(actual?.statementId).toBe(original?.statementId);
    expect(actual?.callee?.definitionStatementId).toBe(original?.callee?.definitionStatementId);
    expect(actual?.parameterBindings).toMatchObject([
      { parameterIndex: 0, argumentIndex: 0, argumentLabel: "length", state: "supplied" }
    ]);
  }
});

it("does not treat a one-segment absolute spelling as a valid callee", () => {
  for (const callee of ["Piece", "::Piece"]) {
    const source = ["nui 1", "module Piece() {", "}", `instance Cut = ${callee}()`].join("\n");
    const { compiled, query } = compile(source);
    expect(compiled.moduleSemanticAnalysis?.instances[0]?.callee?.definitionStatementId)
      .toBe(callee === "Piece" ? "m2-callee:1" : undefined);
    expect(query(source.lastIndexOf(callee) + 1)).toEqual({});
  }
});
