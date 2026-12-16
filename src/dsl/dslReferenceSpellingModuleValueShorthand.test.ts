import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

it.each(["collection", "record"] as const)("keeps the exact supplied %s identity when expanding shorthand", kind => {
  const isRecord = kind === "record";
  const fixture = (argument: string) => [
    "nui 1", ...(isRecord ? ["record Pair(x: number)", "const value: Pair = Pair(x: 7)"] : ["const value: number[] = [3, 7, 12]"]),
    `module Marker(value: ${isRecord ? "Pair" : "number[]"}) {`,
    `  const Read: number = value${isRecord ? ".x" : "[1]"}`, "  export { Read }", "}",
    `instance Sample = Marker(${argument}) // keep`, "point Mark = coordinate(x: Sample.Read, y: 0)"
  ].join("\n");
  const compile = (normalizedSource: string) => {
    const source = { normalizedSource, sourceRevision: 1 };
    const parsed = parseDslSnapshot(source, true);
    const compiled = compileDslDocument(normalizedSource, {
      preparsed: parsed, assignedStatementIds: new Map(parsed.statements.map((_, i) => [i, `value-short:${i}`]))
    });
    return { compiled, query: (caret: number) => queryDslReferenceSpellingEdits(source, compiled, caret) };
  };
  for (const [argument, direction, replacement] of [
    ["value", "expand", "value: ::value"], ["value: ::value", "shorten", "value"]
  ] as const) {
    const input = fixture(argument);
    const from = input.indexOf(argument, input.indexOf("instance Sample"));
    const { compiled, query } = compile(input);
    const edit = query(from + argument.lastIndexOf("value") + 2)[direction];
    expect(edit).toEqual({ from, to: from + argument.length, expectedText: argument, newText: replacement });
    const changed = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
    expect(changed).toBe(fixture(replacement));
    for (const checked of [compiled, compile(changed).compiled]) {
      expect(checked.diagnostics).toEqual([]);
      expect(checked.moduleSemanticAnalysis?.instancesByStatementId.get(isRecord ? "value-short:7" : "value-short:6")
        ?.parameterBindings[0]).toMatchObject({
        parameterIndex: 0, parameterName: "value", state: "supplied",
        value: isRecord ? { kind: "record", reference: { typeIdentity: "value-short:1", target: {
          kind: "recordValue", statementId: "value-short:2"
        } } } : { kind: "collection", targetValueId: "value-short:1" }
      });
    }
  }
});
