import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

it.each(["boolean", "string"] as const)("does not change the supplied %s value when making its argument explicit", type => {
  const fixture = (argument: string) => [
    "nui 1", `const arg: ${type} = ${type === "boolean" ? "true" : '"ink"'}`,
    `module Marker(arg: ${type}) {`,
    `  const Read: number = if (${type === "boolean" ? "arg" : 'arg == "ink"'}) { 7 } else { 33 }`,
    "  export { Read }", "}", `instance Sample = Marker(${argument}) // keep`,
    "point Mark = coordinate(x: Sample.Read, y: 0)"
  ].join("\n");
  const compile = (normalizedSource: string) => {
    const source = { normalizedSource, sourceRevision: 1 };
    const parsed = parseDslSnapshot(source, true);
    const compiled = compileDslDocument(normalizedSource, {
      preparsed: parsed, assignedStatementIds: new Map(parsed.statements.map((_, i) => [i, `scalar-short:${i}`]))
    });
    return { compiled, query: (caret: number) => queryDslReferenceSpellingEdits(source, compiled, caret) };
  };
  for (const [argument, direction, replacement] of [
    ["arg", "expand", "arg: ::arg"], ["arg: ::arg", "shorten", "arg"]
  ] as const) {
    const source = fixture(argument);
    const from = source.indexOf(argument, source.indexOf("instance Sample"));
    const { compiled, query } = compile(source);
    const edit = query(from + argument.lastIndexOf("arg") + 1)[direction];
    expect(edit).toEqual({ from, to: from + argument.length, expectedText: argument, newText: replacement });
    const after = source.slice(0, edit!.from) + edit!.newText + source.slice(edit!.to);
    expect(after).toBe(fixture(replacement));
    for (const candidate of [compiled, compile(after).compiled]) {
      expect(candidate.diagnostics).toEqual([]);
      expect(candidate.moduleSemanticAnalysis?.instancesByStatementId.get("scalar-short:6")?.parameterBindings[0])
        .toMatchObject({
          parameterName: "arg", parameterIndex: 0, argumentLabel: "arg", state: "supplied",
          parameterValueType: { kind: type }, value: { kind: "scalar", expression: {
            type: { kind: type }, references: [{ target: { kind: "documentBinding", statementId: "scalar-short:1",
              bindingId: "binding:scalar-short:1" } }]
          } }
        });
    }
  }
});

it.each(["number?", "number = 30"] as const)("preserves an explicitly supplied shorthand for %s without rewriting omissions", parameterType => {
  const fixture = (argument: string) => [
    "nui 1", "const arg: number = 7", `module Marker(arg: ${parameterType}) {`,
    `  const Read: number = ${parameterType.endsWith("?") ? "arg ?? 33" : "arg"}`,
    "  export { Read }", "}", `instance Sample = Marker(${argument}) // keep`,
    "point Mark = coordinate(x: Sample.Read, y: 0)"
  ].join("\n");
  const compile = (normalizedSource: string) => {
    const source = { normalizedSource, sourceRevision: 1 };
    const parsed = parseDslSnapshot(source, true);
    const compiled = compileDslDocument(normalizedSource, {
      preparsed: parsed, assignedStatementIds: new Map(parsed.statements.map((_, i) => [i, `optional-short:${i}`]))
    });
    return { compiled, query: (caret: number) => queryDslReferenceSpellingEdits(source, compiled, caret) };
  };
  for (const [argument, direction, replacement] of [
    ["arg", "expand", "arg: ::arg"], ["arg: ::arg", "shorten", "arg"]
  ] as const) {
    const source = fixture(argument);
    const from = source.indexOf(argument, source.indexOf("instance Sample"));
    const { compiled, query } = compile(source);
    const edit = query(from + argument.lastIndexOf("arg") + 1)[direction];
    expect(edit).toEqual({ from, to: from + argument.length, expectedText: argument, newText: replacement });
    const after = source.slice(0, edit!.from) + edit!.newText + source.slice(edit!.to);
    expect(after).toBe(fixture(replacement));
    for (const candidate of [compiled, compile(after).compiled]) {
      expect(candidate.diagnostics).toEqual([]);
      expect(candidate.moduleSemanticAnalysis?.instancesByStatementId.get("optional-short:6")?.parameterBindings[0])
        .toMatchObject({
          parameterName: "arg", parameterIndex: 0, argumentLabel: "arg", state: "supplied", usesDefault: false,
          value: { kind: "scalar", expression: { references: [{ target: { kind: "documentBinding",
            statementId: "optional-short:1" } }] } }
        });
    }
  }
  const empty = fixture("");
  expect(compile(empty).query(empty.indexOf("Marker()", empty.indexOf("instance Sample")) + "Marker(".length)).toEqual({});
});

const groupCall = (argument: string, dependent = false) => [
  "nui 1", "const base: number = 90",
  `module Marker(base: number${dependent ? ", extra: number" : ""}) {`,
  `  const Read: number = ${dependent ? "base + extra" : "base"}`, "  export { Read }", "}",
  "group Band {", "  const base: number = 7",
  `  instance Sample = Marker(${argument}${dependent ? ", extra: .base * 2" : ""}) // keep`,
  "  point Mark = coordinate(x: Sample.Read, y: 0)", "}"
].join("\n");

const compileGroupCall = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const parsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed: parsed, assignedStatementIds: new Map(parsed.statements.map((_, i) => [i, `group-short:${i}`]))
  });
  return { compiled, query: (caret: number) => queryDslReferenceSpellingEdits(source, compiled, caret) };
};

it.each([
  ["base", "expand", "base: ::Band::base"], ["base: ::Band::base", "shorten", "base"],
  ["base: Band::base", "shorten", "base"]
] as const)("keeps the Group-local binding in same-name shorthand %s", (argument, direction, replacement) => {
  const input = groupCall(argument);
  const from = input.indexOf(argument, input.indexOf("instance Sample"));
  const { compiled, query } = compileGroupCall(input);
  const edit = query(from + argument.lastIndexOf("base") + 2)[direction];
  expect(edit).toEqual({ from, to: from + argument.length, expectedText: argument, newText: replacement });
  const rewritten = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
  expect(rewritten).toBe(groupCall(replacement));
  for (const candidate of [compiled, compileGroupCall(rewritten).compiled]) {
    expect(candidate.diagnostics).toEqual([]);
    expect(candidate.moduleSemanticAnalysis?.instancesByStatementId.get("group-short:8")?.parameterBindings[0])
      .toMatchObject({ parameterName: "base", parameterIndex: 0, value: { kind: "scalar", expression: {
        references: [{ target: { kind: "documentBinding", statementId: "group-short:7" } }]
      } } });
  }
});

it("keeps the explicit label of a Group argument consumed by a later .base", () => {
  const input = groupCall("base: ::Band::base", true);
  const { compiled, query } = compileGroupCall(input);
  expect(compiled.diagnostics).toEqual([]);
  const from = input.indexOf("::Band::base");
  expect(query(from + "::Band::".length + 1)).toEqual({
    shorten: { from, to: from + "::Band::base".length, expectedText: "::Band::base", newText: "base" }
  });
});
