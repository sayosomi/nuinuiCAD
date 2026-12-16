import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const text = (name: string, instantiate: boolean, drawable = false) => [
  "nui 1", "point P = coordinate(x: 90, y: 2)", "module M() {", "  group Band {",
  `    ${drawable ? "point P" : "const P: point"} = coordinate(x: 7, y: 2)`,
  `    const Alias: point = ${name} // preserve`, "    point Probe = offset(from: Alias, dx: 1, dy: 0)",
  "  }", "}", ...(instantiate ? ["instance Draw = M()"] : [])
].join("\n");

const compile = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `m-alias:${i}`])),
    stagedRootScalarReferenceRoles: true
  });
  return { compiled, query: (position: number) => queryDslReferenceSpellingEdits(source, compiled, position) };
};

it.each([false, true])("borrows the same immutable point value in the closed Module (instance = %s)", instantiate => {
  for (const [name, direction, newText] of [
    ["P", "expand", "Band::P"], ["Band::P", "shorten", "P"],
  ] as const) {
    const input = text(name, instantiate);
    const from = input.indexOf(`= ${name} //`) + 2;
    const { compiled, query } = compile(input);
    expect(compiled.diagnostics).toEqual([]);
    const alias = compiled.moduleSemanticAnalysis?.geometryValuesByStatementIndex.get(5);
    expect(alias?.initializer?.target).toMatchObject({
      kind: "geometryValue", statementId: "m-alias:4", ownerModuleDefinitionStatementId: "m-alias:2"
    });
    const edit = query(from + 1)[direction];
    expect(edit).toEqual({ from, to: from + name.length, expectedText: name, newText });
    expect(input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to)).toBe(text(newText, instantiate));
  }
});

it("does not reuse the immutable-value proof for a drawable of the same name", () => {
  const input = text("P", true, true);
  const { compiled, query } = compile(input);
  expect(compiled.diagnostics).toEqual([]);
  expect(compiled.moduleSemanticAnalysis?.geometryValuesByStatementIndex.get(5)?.initializer?.target).toMatchObject({
    kind: "sourceGeometry", statementId: "m-alias:4"
  });
  expect(query(input.indexOf("= P //") + 2)).toEqual({});
});
