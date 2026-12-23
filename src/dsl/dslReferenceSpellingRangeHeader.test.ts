import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const text = (spelling: string, space = " ") => [
  "nui 1", "const Limit: number = 90", "namespace Band {", "  const Limit: number = 2",
  `  for i in range(min:0,max:${space}${spelling},step:1) {`,
  "    point Probe = coordinate(x:i,y:0)", "  }", "}"
].join("\n");

const compile = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `c-range:${i}`]))
  });
  return { compiled, query: (position: number) => queryDslReferenceSpellingEdits(source, compiled, position) };
};

it.each([
  ["Limit", "expand", "::Band::Limit"],
  ["::Band::Limit", "shorten", "Limit"]
] as const)("spells only the range maximum's exact source binding: %s", (form, direction, newText) => {
  const input = text(form);
  const from = input.lastIndexOf(form);
  const { compiled, query } = compile(input);
  const edit = query(from + 1)[direction];
  expect(edit).toEqual({ from, to: from + form.length, expectedText: form, newText });
  expect(query(input.indexOf("step:1") + "step:".length)).toEqual({});
  const changed = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
  expect(changed).toBe(text(newText));
  for (const candidate of [compiled, compile(changed).compiled]) {
    expect(candidate.diagnostics).toEqual([]);
    expect(candidate.numericBindings?.get("4:max")).toMatchObject({
      typedExpression: { kind: "reference", bindingId: "binding:c-range:3" },
      references: [{ bindingId: "binding:c-range:3", site: { statementIndex: 4, scopeId: "namespace:c-range:2" } }]
    });
    expect(candidate.numericBindings?.get("5:x")).toMatchObject({
      typedExpression: { kind: "reference", bindingId: "binding:iteration:c-range:4" }
    });
  }
});

it("does not turn a compact named bound into a triple-colon token", () => {
  const compact = text("Limit", "");
  const { compiled, query } = compile(compact);
  expect(compiled.diagnostics).toEqual([]);
  expect(query(compact.lastIndexOf("Limit") + 1)).toEqual({});
  expect(compile(text("::Band::Limit", "")).compiled.diagnostics.some(diagnostic => diagnostic.severity === "error")).toBe(true);
});

it.each([
  ["min", "Start", 4], ["step", "Size", 5],
] as const)("uses the exact authored %s slot, not a neighboring control argument", (slot, name, bindingIndex) => {
  const before = [
    "nui 1", "const Start: number = 9", "const Size: number = 9", "namespace Band {",
    "  const Start: number = 2", "  const Size: number = 3",
    "  for i in range(min: Start,max:9,step: Size) {",
    "    point Probe = coordinate(x:i,y:0)", "  }", "}"
  ].join("\n");
  const from = before.lastIndexOf(name);
  const qualified = `::Band::${name}`;
  const after = before.slice(0, from) + qualified + before.slice(from + name.length);
  for (const [input, oldText, direction, newText] of [
    [before, name, "expand", qualified], [after, qualified, "shorten", name],
  ] as const) {
    const { compiled, query } = compile(input);
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.numericBindings?.get(`6:${slot}`)).toMatchObject({
      typedExpression: { kind: "reference", bindingId: `binding:c-range:${bindingIndex}` },
      references: [{ bindingId: `binding:c-range:${bindingIndex}`, site: { statementIndex: 6, scopeId: "namespace:c-range:3" } }]
    });
    expect(compiled.numericBindings?.get("7:x")?.typedExpression).toMatchObject({ bindingId: "binding:iteration:c-range:6" });
    expect(query(from + oldText.length)[direction]).toEqual({ from, to: from + oldText.length, expectedText: oldText, newText });
  }
});
