import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const text = (argument: string, sibling = false) => [
  "nui 1", "point base = coordinate(x:7,y:3)", "point spare = coordinate(x:90,y:0)",
  `module Marker(base: point${sibling ? ", other: point" : ""}) {`,
  "  point P = coordinate(x:base#x,y:base#y)", "  export { P }", "}",
  `instance Sample = Marker(${argument}${sibling ? ", other: spare" : ""}) // keep`,
  "point Mark = offset(from:Sample.P,dx:0,dy:0)"
].join("\n");

const compile = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const parsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed: parsed, assignedStatementIds: new Map(parsed.statements.map((_, i) => [i, `point-short:${i}`]))
  });
  return { compiled, query: (caret: number) => queryDslReferenceSpellingEdits(source, compiled, caret) };
};

it.each([
  ["base", "expand", "base: ::base"], ["base: ::base", "shorten", "base"]
] as const)("touches only the same-name point argument %s", (argument, direction, replacement) => {
  const source = text(argument);
  const from = source.indexOf(argument, source.indexOf("instance Sample"));
  const { compiled, query } = compile(source);
  const edit = query(from + argument.lastIndexOf("base") + 2)[direction];
  expect(edit).toEqual({ from, to: from + argument.length, expectedText: argument, newText: replacement });
  const rewritten = source.slice(0, edit!.from) + edit!.newText + source.slice(edit!.to);
  expect(rewritten).toBe(text(replacement));
  for (const candidate of [compiled, compile(rewritten).compiled]) {
    expect(candidate.diagnostics).toEqual([]);
    expect(candidate.moduleSemanticAnalysis?.instancesByStatementId.get("point-short:7")?.parameterBindings[0]).toMatchObject({
      parameterName: "base", parameterIndex: 0, argumentLabel: "base", state: "supplied",
      value: { kind: "geometry", reference: { target: {
        kind: "sourceGeometry", statementId: "point-short:1", geometryKind: "point", stagePath: ["final"]
      } } }
    });
  }
});

it("shortens only the RHS when the later geometry argument is outside the collapse proof", () => {
  const source = text("base: ::base", true);
  const { compiled, query } = compile(source);
  expect(compiled.diagnostics).toEqual([]);
  const from = source.indexOf("::base");
  expect(query(from + 2)).toEqual({ shorten: { from, to: from + "::base".length, expectedText: "::base", newText: "base" } });
});

it.each([
  ["base", "expand", "base: ::base"], ["base: ::base", "shorten", "base"]
] as const)("touches only the same-name line argument %s", (argument, direction, replacement) => {
  const fixture = (value: string) => text(value)
    .replace("point base = coordinate(x:7,y:3)", "line base = segment(start:(0,0),end:(7,0))")
    .replace("module Marker(base: point)", "module Marker(base: line)")
    .replace("point P = coordinate(x:base#x,y:base#y)", "point P = coordinate(x:base#length,y:0)");
  const source = fixture(argument);
  const from = source.indexOf(argument, source.indexOf("instance Sample"));
  const { compiled, query } = compile(source);
  const edit = query(from + argument.lastIndexOf("base") + 2)[direction];
  expect(edit).toEqual({ from, to: from + argument.length, expectedText: argument, newText: replacement });
  const rewritten = source.slice(0, edit!.from) + edit!.newText + source.slice(edit!.to);
  expect(rewritten).toBe(fixture(replacement));
  for (const candidate of [compiled, compile(rewritten).compiled]) {
    expect(candidate.diagnostics).toEqual([]);
    expect(candidate.moduleSemanticAnalysis?.instancesByStatementId.get("point-short:7")?.parameterBindings[0]).toMatchObject({
      parameterName: "base", parameterIndex: 0, argumentLabel: "base", state: "supplied",
      value: { kind: "geometry", reference: { target: {
        kind: "sourceGeometry", statementId: "point-short:1", geometryKind: "line", stagePath: ["final"]
      } } }
    });
  }
});
