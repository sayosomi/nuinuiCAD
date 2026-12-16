import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const text = (form: string, instantiate: boolean) => [
  "nui 1", "const angle: number = 90", "module M() {", "  group Band {",
  "    const angle: number = 30", "    line Edge = segment(start:(0,0),end:(12,0))",
  `    move Edge(from:(0,0),to:(4,0),angleDeg:${form}) // keep`,
  "  }", "  export { Edge: Band::Edge }", "}", ...(instantiate ? ["instance One = M()"] : [])
].join("\n");
const compile = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `r-mod-n:${i}`]))
  });
  return { compiled, query: (position: number) => queryDslReferenceSpellingEdits(source, compiled, position) };
};

it.each([false, true])("spells the selected Module move angle with instance=%s", instantiate => {
  for (const direction of ["expand", "shorten"] as const) {
    const original = direction === "expand" ? "angle" : "Band::angle";
    const next = direction === "expand" ? "Band::angle" : "angle";
    const input = text(original, instantiate);
    const from = input.lastIndexOf(original);
    const { compiled, query } = compile(input);
    const edit = query(from + 1)[direction];
    expect(edit).toEqual({ from, to: from + original.length, expectedText: original, newText: next });
    const after = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
    expect(after).toBe(text(next, instantiate));
    for (const candidate of [compiled, compile(after).compiled]) {
      expect(candidate.diagnostics).toEqual([]);
      expect(candidate.moduleSemanticAnalysis?.instances).toHaveLength(instantiate ? 1 : 0);
      const rec = candidate.moduleSemanticAnalysis?.definitions[0]?.bodyStatements.find(x => x.statementId === "r-mod-n:6");
      const slot = rec?.scalarExpressions.find(x => x.parameterKey === "angleDeg");
      expect(slot?.expression.references).toMatchObject([
        { resolution: "resolved", target: { kind: "moduleLocal", statementId: "r-mod-n:4" } }
      ]);
      const recipe = candidate.sourceTransformationSpelling?.recipesByStatementIndex.get(6);
      expect(recipe).toMatchObject({ id: "r-mod-n:6", operation: { kind: "move" } });
    }
  }
});

it("does not manufacture a root reference for a closed angle slot", () => {
  const input = text("::angle", false);
  const { compiled, query } = compile(input);
  expect(compiled.diagnostics.some(d => d.severity === "error")).toBe(true);
  expect(query(input.indexOf("::angle") + 2)).toEqual({});
});
