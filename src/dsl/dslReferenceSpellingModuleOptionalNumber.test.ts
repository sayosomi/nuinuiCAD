import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const text = (name: string, optional: boolean) => [
  "nui 1", `module M(p: ${optional ? "number?" : "number = 3"}) {`,
  `  point P = coordinate(x: ${optional ? "p ?? 0" : "p"}, y: 0)`, "  export { P }", "}",
  "const Width: number = 90", "namespace Band {", "  const Width: number = 7",
  `  instance Cut = M(${name ? `p: ${name}` : ""}) // preserve`,
  "  point Probe = offset(from:Cut.P,dx:0,dy:0)", "}"
].join("\n");

const compile = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `m-option:${i}`]))
  });
  return { compiled, query: (position: number) => queryDslReferenceSpellingEdits(source, compiled, position) };
};

it.each([false, true])("retains the explicitly supplied Number slot (optional = %s)", optional => {
  for (const [form, direction, newText] of [
    ["Width", "expand", "::Band::Width"], ["::Band::Width", "shorten", "Width"]
  ] as const) {
    const input = text(form, optional);
    const from = input.lastIndexOf(form);
    const { compiled, query } = compile(input);
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.moduleSemanticAnalysis?.instances[0]?.parameterBindings[0]).toMatchObject({
      argumentIndex: 0, argumentLabel: "p", parameterIndex: 0, state: "supplied", usesDefault: false,
      value: { kind: "scalar", expression: { references: [{
        target: { kind: "documentBinding", statementId: "m-option:7", bindingId: "binding:m-option:7" }
      }] } }
    });
    const edit = query(from + 1)[direction];
    expect(edit).toEqual({ from, to: from + form.length, expectedText: form, newText });
    expect(input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to)).toBe(text(newText, optional));
  }
});

it.each([false, true])("does not edit an unsupplied Number slot (optional = %s)", optional => {
  const input = text("", optional);
  const { compiled, query } = compile(input);
  expect(compiled.diagnostics).toEqual([]);
  expect(compiled.moduleSemanticAnalysis?.instances[0]?.parameterBindings[0]?.state)
    .toBe(optional ? "omitted" : "defaulted");
  expect(query(input.indexOf("M()") + 2)).toEqual({});
});

it.each([true, false])("keeps the supplied nested Number and leaves omission alone (optional=%s)", optional => {
  const fixture = (argument: string) => [
    "nui 1", "const Width: number = 91", "module Outer() {", "  namespace Band {",
    "    const Width: number = 7", "    const p: number = 8",
    `    module Inner(p: ${optional ? "number?" : "number = 3"}) {`,
    `      point Result = coordinate(x:${optional ? "p ?? 0" : "p"},y:0)`,
    "      export { Result }", "    }", `    instance Cut = Inner(${argument})`, "  }", "}"
  ].join("\n");
  for (const [argument, direction, replacement, id] of [
    ["p: Width", "expand", "p: Band::Width", "m-option:4"],
    ["p: Band::Width", "shorten", "p: Width", "m-option:4"],
    ["p", "expand", "p: Band::p", "m-option:5"],
    ["p: Band::p", "shorten", "p", "m-option:5"]
  ] as const) {
    const input = fixture(argument);
    const from = input.indexOf(argument, input.indexOf("Inner(", input.indexOf("instance Cut")) + "Inner(".length);
    const { compiled, query } = compile(input);
    const edit = query(from + argument.length - 1)[direction];
    expect(edit).toBeDefined();
    const edited = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
    expect(edited).toBe(fixture(replacement));
    for (const candidate of [compiled, compile(edited).compiled]) {
      expect(candidate.diagnostics).toEqual([]);
      expect(candidate.moduleSemanticAnalysis?.instancesByStatementId.get("m-option:10")?.parameterBindings[0]).toMatchObject({
        argumentIndex: 0, parameterIndex: 0, parameterName: "p", state: "supplied", usesDefault: false,
        value: { kind: "scalar", expression: { references: [{ target: { kind: "moduleLocal", statementId: id } }] } }
      });
    }
  }
  const omitted = fixture("");
  const { compiled, query } = compile(omitted);
  expect(compiled.diagnostics).toEqual([]);
  expect(compiled.moduleSemanticAnalysis?.instancesByStatementId.get("m-option:10")?.parameterBindings[0]?.state)
    .toBe(optional ? "omitted" : "defaulted");
  expect(query(omitted.indexOf("Inner()") + "Inner(".length)).toEqual({});
});
