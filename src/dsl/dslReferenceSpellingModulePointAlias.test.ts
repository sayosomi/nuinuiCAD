import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const text = (name: string, instantiate: boolean, drawable = false) => [
  "nui 1", "point P = coordinate(x: 90, y: 2)", "module M() {", "  namespace Band {",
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

it.each([false, true])("uses the separate final-stage drawable proof (instance = %s)", instantiate => {
  for (const [name, direction, newText] of [
    ["P", "expand", "Band::P"], ["Band::P", "shorten", "P"],
  ] as const) {
    const input = text(name, instantiate, true);
    const from = input.indexOf(`= ${name} //`) + 2;
    const { compiled, query } = compile(input);
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.moduleSemanticAnalysis?.geometryValuesByStatementIndex.get(5)?.initializer?.target).toMatchObject({
      kind: "sourceGeometry", statementId: "m-alias:4", stagePath: ["final"]
    });
    expect(query(from + 1)[direction]).toEqual({ from, to: from + name.length, expectedText: name, newText });
  }
});

it("fails closed for a non-final source carrier", () => {
  const input = text("P", true, true);
  const { compiled, query } = compile(input);
  const alias = compiled.moduleSemanticAnalysis?.geometryValuesByStatementIndex.get(5);
  const target = alias?.initializer?.target;
  if (target?.kind !== "sourceGeometry") throw new Error("missing drawable carrier");
  const old = target.stagePath;
  target.stagePath = ["base"];
  try {
    expect(query(input.indexOf("= P //") + 2)).toEqual({});
  } finally {
    target.stagePath = old;
  }
});

it.each([false, true])("uses the exact immutable or drawable segment carrier (drawable = %s)", drawable => {
  for (const [name, direction, next] of [
    ["P", "expand", "Band::P"], ["Band::P", "shorten", "P"],
  ] as const) {
    const input = [
      "nui 1", "line P = segment(start:(0,0),end:(90,0))", "module M() {", "  namespace Band {",
      `    ${drawable ? "line P" : "const P: line"} = segment(start:(0,0),end:(7,0))`,
      `    const Alias: line = ${name} // preserve`, "    line Probe = from(source: Alias)",
      "  }", "}", "instance Draw = M()"
    ].join("\n");
    const from = input.indexOf(`= ${name} //`) + 2;
    const { compiled, query } = compile(input);
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.moduleSemanticAnalysis?.geometryValuesByStatementIndex.get(5)?.initializer?.target).toMatchObject({
      kind: drawable ? "sourceGeometry" : "geometryValue", statementId: "m-alias:4"
    });
    expect(query(from + 1)[direction]).toEqual({ from, to: from + name.length, expectedText: name, newText: next });
  }
});
