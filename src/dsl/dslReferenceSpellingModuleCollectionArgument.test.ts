import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const text = (form: string, space = " ") => [
  "nui 1", "module M(items: number[]) {", "  const Pick: number = items[0]", "  export { Pick }", "}",
  "const values: number[] = [90, 91]", "namespace Band {", "  const values: number[] = [7, 8]",
  `  instance Cut = M(items:${space}${form}) // keep`,
  "  point Probe = coordinate(x:Cut.Pick,y:0)", "}"
].join("\n");
const compile = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `m2-list:${i}`]))
  });
  return { compiled, query: (position: number) => queryDslReferenceSpellingEdits(source, compiled, position) };
};

it.each([
  ["values", "expand", "::Band::values"],
  ["::Band::values", "shorten", "values"]
] as const)("keeps the exact authored array and parameter slot: %s", (form, direction, newText) => {
  const input = text(form);
  const from = input.lastIndexOf(form);
  const { compiled, query } = compile(input);
  const edit = query(from + 1)[direction];
  expect(edit).toEqual({ from, to: from + form.length, expectedText: form, newText });
  const after = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
  expect(after).toBe(text(newText));
  for (const checked of [compiled, compile(after).compiled]) {
    expect(checked.diagnostics).toEqual([]);
    expect(checked.moduleSemanticAnalysis?.instances[0]?.parameterBindings[0]).toMatchObject({
      argumentIndex: 0, parameterIndex: 0, argumentLabel: "items", state: "supplied",
      value: { kind: "collection", targetValueId: "m2-list:7" }
    });
  }
});

it("does not rewrite a literal, argument label, or compact colon", () => {
  const inline = text("[1, 2]");
  expect(compile(inline).query(inline.lastIndexOf("[1, 2]") + 2)).toEqual({});
  const ordinary = text("values");
  expect(compile(ordinary).query(ordinary.lastIndexOf("items:") + 1)).toEqual({});
  const compact = text("values", "");
  const { compiled, query } = compile(compact);
  expect(compiled.diagnostics).toEqual([]);
  expect(query(compact.lastIndexOf("values") + 1)).toEqual({});
});

it.each([["values", "expand", "::values"], ["::values", "shorten", "values"]] as const)(
  "retains the exact compiler-owned array at the ordinary root call: %s", (form, direction, replacement) => {
    const fixture = (path: string) => [
      "nui 1", "module M(items: number[]) {", "  const Pick: number = items[0]", "  export { Pick }", "}",
      "const values: number[] = [7, 8]", `instance Cut = M(items: ${path}) // keep`
    ].join("\n");
    const before = fixture(form);
    const from = before.lastIndexOf(form);
    const { compiled, query } = compile(before);
    for (const candidate of [compiled, compile(fixture(replacement)).compiled]) {
      expect(candidate.diagnostics).toEqual([]);
      expect(candidate.moduleSemanticAnalysis?.instances[0]?.parameterBindings[0]).toMatchObject({
        argumentIndex: 0, parameterIndex: 0, argumentLabel: "items", state: "supplied",
        value: { kind: "collection", targetValueId: "m2-list:5" }
      });
    }
    const edit = query(from + 1)[direction];
    expect(edit).toEqual({ from, to: from + form.length, expectedText: form, newText: replacement });
    expect(before.slice(0, edit!.from) + edit!.newText + before.slice(edit!.to)).toBe(fixture(replacement));
  }
);
