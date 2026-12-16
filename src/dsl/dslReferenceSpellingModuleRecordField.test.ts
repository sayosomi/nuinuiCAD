import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const text = (name: string, instantiate: boolean) => [
  "nui 1", "record Pair(x: number)", "module Outer() {", "  group Band {",
  "    const cfg: Pair = Pair(x: 7)", `    const V: number = ${name}.x // preserve`,
  "    point Probe = coordinate(x: V, y: 0)", "  }", "}",
  ...(instantiate ? ["instance Draw = Outer()"] : [])
].join("\n");

const compile = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `m-record:${i}`]))
  });
  return { compiled, query: (position: number) => queryDslReferenceSpellingEdits(source, compiled, position) };
};

it.each([false, true])("uses the exact closed-Module nominal Record field (instance = %s)", instantiate => {
  for (const [name, direction, newText] of [
    ["cfg", "expand", "Band::cfg"], ["Band::cfg", "shorten", "cfg"],
  ] as const) {
    const input = text(name, instantiate);
    const from = input.lastIndexOf(name);
    const { compiled, query } = compile(input);
    expect(compiled.diagnostics).toEqual([]);
    const field = compiled.moduleSemanticAnalysis?.definitionsByStatementId.get("m-record:2")?.bodyStatements
      .find(statement => statement.statementId === "m-record:5");
    expect(field?.scalarExpressions[0]?.expression.references).toMatchObject([{ target: {
      kind: "recordField", record: { kind: "recordValue", statementId: "m-record:4", typeIdentity: "m-record:1" },
      field: { recordStatementId: "m-record:1", fieldIndex: 0 }, fieldName: "x"
    } }]);
    const edit = query(from + 1)[direction];
    expect(edit).toEqual({ from, to: from + name.length, expectedText: name, newText });
    expect(input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to)).toBe(text(newText, instantiate));
    expect(query(from + name.length + 2)).toEqual({});
  }
});

it("does not treat a Record parameter as a local constructor-backed value", () => {
  const input = [
    "nui 1", "record Pair(x: number)", "module Outer(cfg: Pair) {", "  group Band {",
    "    const V: number = cfg.x", "    point Probe = coordinate(x: V, y: 0)", "  }", "}"
  ].join("\n");
  const { compiled, query } = compile(input);
  expect(compiled.diagnostics).toEqual([]);
  expect(query(input.lastIndexOf("cfg.x") + 1)).toEqual({});
});
