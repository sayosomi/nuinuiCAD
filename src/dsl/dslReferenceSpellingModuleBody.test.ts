import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const text = (initializer: string, instantiate: boolean) => [
  "nui 1", "const width: number = 90", "module Piece() {",
  "  group Band {", "    const width: number = 7",
  `    const result: number = ${initializer} // keep`,
  "    point A = coordinate(x:result,y:0)", "  }",
  "  export { Result: Band::result }", "}",
  ...(instantiate ? ["instance Use = Piece()", "point Probe = coordinate(x:Use.Result,y:0)"] : [])
].join("\n");

const compile = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `m1:${i}`]))
  });
  return { compiled, query: (position: number) => queryDslReferenceSpellingEdits(source, compiled, position) };
};

const semantic = (compiled: ReturnType<typeof compile>["compiled"]) => {
  const definition = compiled.moduleSemanticAnalysis?.definitions[0];
  return definition?.bodyStatements.find(statement => statement.statementId === "m1:5")
    ?.scalarExpressions[0]?.expression;
};

it.each([false, true])("edits the exact closed Module body reference (instantiated=%s)", instantiate => {
  for (const direction of ["expand", "shorten"] as const) {
    const fromText = direction === "expand" ? "width" : "Band::width";
    const newText = direction === "expand" ? "Band::width" : "width";
    const before = text(fromText, instantiate);
    const from = before.lastIndexOf(fromText);
    const { compiled, query } = compile(before);
    const edit = { from, to: from + fromText.length, expectedText: fromText, newText };
    expect(query(from + 1)).toEqual({ [direction]: edit });
    const after = before.slice(0, edit.from) + edit.newText + before.slice(edit.to);
    expect(after).toBe(text(newText, instantiate));
    for (const candidate of [compiled, compile(after).compiled]) {
      expect(candidate.diagnostics).toEqual([]);
      expect(candidate.moduleSemanticAnalysis!.instances).toHaveLength(instantiate ? 1 : 0);
      expect(semantic(candidate)?.references).toMatchObject([
        { resolution: "resolved", target: { kind: "moduleLocal", statementId: "m1:4" } }
      ]);
    }
  }
});

it("does not admit an absolute root capture in the closed Module", () => {
  const source = text("::width", false);
  const { compiled, query } = compile(source);
  expect(compiled.diagnostics.some(d => d.severity === "error")).toBe(true);
  expect(semantic(compiled)?.references[0]?.target?.kind).not.toBe("documentBinding");
  expect(query(source.lastIndexOf("::width") + 2)).toEqual({});
});

it("does not widen the adapter to complex expressions", () => {
  const source = text("width + 1", false);
  const { compiled, query } = compile(source);
  expect(compiled.diagnostics).toEqual([]);
  expect(query(source.lastIndexOf("width + 1") + 1)).toEqual({});
});
