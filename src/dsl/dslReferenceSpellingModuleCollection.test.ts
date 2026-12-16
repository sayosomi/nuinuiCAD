import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const text = (name: string, index: string, instantiate: boolean) => [
  "nui 1", "const cfg: number[] = [99, 98]", "module Outer() {", "  group Band {",
  "    const cfg: number[] = [7, 8]", "    const i: number = 0",
  `    const V: number = ${name}[${index}] // preserve`,
  "    point Probe = coordinate(x: V, y: 0)", "  }", "}",
  ...(instantiate ? ["instance Draw = Outer()"] : [])
].join("\n");

const compile = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `m-list:${i}`]))
  });
  return { compiled, query: (position: number) => queryDslReferenceSpellingEdits(source, compiled, position) };
};

it.each([false, true])("keeps the exact Module-local collection and index (instance = %s)", instantiate => {
  for (const [name, direction, newText] of [
    ["cfg", "expand", "Band::cfg"], ["Band::cfg", "shorten", "cfg"],
  ] as const) {
    for (const index of ["0", "1"]) {
      const input = text(name, index, instantiate);
      const from = input.lastIndexOf(name);
      const { compiled, query } = compile(input);
      expect(compiled.diagnostics).toEqual([]);
      const field = compiled.moduleSemanticAnalysis?.definitionsByStatementId.get("m-list:2")?.bodyStatements
        .find(statement => statement.statementId === "m-list:6");
      expect(field?.scalarExpressions[0]?.expression.references).toMatchObject([{
        target: { kind: "collectionValue", statementId: "m-list:4", statementIndex: 4 },
        collectionValueId: "m-list:4", collectionLength: 2
      }]);
      const edit = query(from + 1)[direction];
      expect(edit).toEqual({ from, to: from + name.length, expectedText: name, newText });
      expect(input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to)).toBe(text(newText, index, instantiate));
      expect(query(from + name.length + 2)).toEqual({});
    }
  }
});

it("does not admit a computed index through the literal-index proof", () => {
  const input = text("cfg", "i", true);
  const { compiled, query } = compile(input);
  expect(compiled.diagnostics).toEqual([]);
  expect(query(input.lastIndexOf("cfg[i]") + 1)).toEqual({});
});
