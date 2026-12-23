import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const text = (receiver: string, gap = " ") => [
  "nui 1", "point Base = coordinate(x: 99, y: 0)", "namespace G {", "  point Base = coordinate(x: 4, y: 2)",
  "  point Lower = offset(from: Base, dx: 6, dy: 0)",
  `  point Geo = offset(from:${gap}${receiver}#input#from, dx: 1, dy: 0)`, "}"
].join("\n");
const compile = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `n-input:${i}`])),
    stagedRootScalarReferenceRoles: true
  });
  return { compiled, query: (offset: number) => queryDslReferenceSpellingEdits(source, compiled, offset) };
};

it.each([
  ["Lower", "expand", "::G::Lower"], ["::G::Lower", "shorten", "Lower"],
] as const)("preserves exactly the authored construction point supplier: %s", (name, direction, alternate) => {
  const input = text(name);
  const from = input.lastIndexOf(name);
  const { compiled, query } = compile(input);
  const edit = query(from + 1)[direction];
  expect(edit).toEqual({ from, to: from + name.length, expectedText: name, newText: alternate });
  expect(query(input.lastIndexOf("#from") + 2)).toEqual({});
  const changed = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
  expect(changed).toBe(text(alternate));
  for (const candidate of [compiled, compile(changed).compiled]) {
    expect(candidate.diagnostics).toEqual([]);
    const semantic = candidate.moduleSemanticAnalysis ?? candidate.sourceSemanticAnalysis;
    expect(semantic?.rootGeometryReferencesByStatementId.get("n-input:5")).toMatchObject([{ reference: { target: {
      kind: "constructionInput", ownerStatementId: "n-input:4", argument: "from", parameterKey: "fromPoint",
      sourceTarget: { kind: "sourceGeometry", statementId: "n-input:3", stagePath: ["final"] }
    } } }]);
    expect(candidate.sourceElementsByStatementIndex.get(5)).toMatchObject({
      fromPoint: { mode: "reference", pointId: "n-input:3" }
    });
  }
});

it("does not insert the root qualifier after a compact named-argument colon", () => {
  const input = text("Lower", "");
  const { compiled, query } = compile(input);
  expect(compiled.diagnostics).toEqual([]);
  expect(query(input.lastIndexOf("Lower") + 1)).toEqual({});
});
