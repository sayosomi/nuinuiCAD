import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const text = (form: string, instantiate: boolean) => [
  "nui 1", "point Anchor = coordinate(x:90,y:1)", "module M() {", "  namespace Band {",
  "    point Anchor = coordinate(x:7,y:2)",
  `    point Out = offset(from: ${form}, dx: 2, dy: 0) // keep`,
  "  }", "  export { Out: Band::Out }", "}",
  ...(instantiate ? ["instance Cut = M()", "point Read = offset(from:Cut.Out,dx:0,dy:0)"] : [])
].join("\n");

const compile = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `m1-geo:${i}`]))
  });
  return { compiled, query: (position: number) => queryDslReferenceSpellingEdits(source, compiled, position) };
};

it.each([false, true])("keeps the exact Module point target and final stage (instantiated=%s)", instantiate => {
  for (const direction of ["expand", "shorten"] as const) {
    const old = direction === "expand" ? "Anchor" : "Band::Anchor";
    const next = direction === "expand" ? "Band::Anchor" : "Anchor";
    const source = text(old, instantiate);
    const from = source.lastIndexOf(old);
    const { compiled, query } = compile(source);
    const edit = query(from + 1)[direction];
    expect(edit).toEqual({ from, to: from + old.length, expectedText: old, newText: next });
    const edited = source.slice(0, edit!.from) + edit!.newText + source.slice(edit!.to);
    expect(edited).toBe(text(next, instantiate));
    for (const candidate of [compiled, compile(edited).compiled]) {
      expect(candidate.diagnostics).toEqual([]);
      expect(candidate.moduleSemanticAnalysis?.instances).toHaveLength(instantiate ? 1 : 0);
      const body = candidate.moduleSemanticAnalysis?.definitions[0]?.bodyStatements.find(x => x.statementId === "m1-geo:5");
      expect(body?.geometryReferences).toMatchObject([
        { parameterKey: "fromPoint", reference: { resolution: "resolved",
          target: { kind: "sourceGeometry", statementId: "m1-geo:4", stagePath: ["final"] } } }
      ]);
    }
  }
});

it("cannot use the same-name root point in a closed Module", () => {
  const source = text("::Anchor", false);
  const { compiled, query } = compile(source);
  expect(compiled.diagnostics.some(d => d.severity === "error")).toBe(true);
  expect(query(source.lastIndexOf("::Anchor") + 2)).toEqual({});
});
