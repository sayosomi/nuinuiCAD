import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const text = (name: string, instantiate: boolean) => [
  "nui 1", "module Outer() {", "  group Band {", "    const Width: number = 7",
  "    module Inner(p: number) {", "      point P = coordinate(x:p,y:0)", "      export { P }", "    }",
  `    instance Cut = Inner(p: ${name}) // preserve`, "    point Probe = offset(from: Cut.P, dx: 0, dy: 0)",
  "  }", "}", ...(instantiate ? ["instance Draw = Outer()"] : [])
].join("\n");

it.each([false, true])("preserves caller ownership and nested formal slot (instance = %s)", instantiate => {
  for (const [name, direction, replacement] of [
    ["Width", "expand", "Band::Width"], ["Band::Width", "shorten", "Width"]
  ] as const) {
    const normalizedSource = text(name, instantiate);
    const source = { normalizedSource, sourceRevision: 1 };
    const preparsed = parseDslSnapshot(source, true);
    const compiled = compileDslDocument(normalizedSource, {
      preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `m-nested:${i}`]))
    });
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.moduleSemanticAnalysis?.instancesByStatementId.get("m-nested:8")).toMatchObject({
      callerModuleDefinitionStatementId: "m-nested:1",
      callee: { definitionStatementId: "m-nested:4" },
      parameterBindings: [{ parameterIndex: 0, argumentLabel: "p", state: "supplied", value: {
        kind: "scalar", expression: { references: [{ target: { kind: "moduleLocal", statementId: "m-nested:3" } }] }
      } }]
    });
    const from = normalizedSource.lastIndexOf(name);
    const edit = queryDslReferenceSpellingEdits(source, compiled, from + 1)[direction];
    expect(edit).toEqual({ from, to: from + name.length, expectedText: name, newText: replacement });
    expect(normalizedSource.slice(0, edit!.from) + edit!.newText + normalizedSource.slice(edit!.to))
      .toBe(text(replacement, instantiate));
  }
});
