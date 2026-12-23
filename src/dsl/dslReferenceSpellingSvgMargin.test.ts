import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const text = (name: string, space = " ") => [
  "nui 1", "const Margin: number = 5", "namespace G {", "  line Edge = segment(start:(0,0),end:(12,0))", "}",
  "group Placed=G::*", "layout Sheet {", "  place Placed(at:(0,0))", "}",
  `svg Preview(layout:Sheet,layers:[default],margin:${space}${name}) // keep`
].join("\n");

const compile = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `d-margin:${i}`]))
  });
  return { compiled, query: (position: number) => queryDslReferenceSpellingEdits(source, compiled, position) };
};

it.each([
  ["Margin", "expand", "::Margin"],
  ["::Margin", "shorten", "Margin"]
] as const)("keeps the SVG output and exact margin binding: %s", (name, direction, newText) => {
  const input = text(name);
  const from = input.lastIndexOf(name);
  const { compiled, query } = compile(input);
  const edit = query(from + 1)[direction];
  expect(edit).toEqual({ from, to: from + name.length, expectedText: name, newText });
  const after = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
  expect(after).toBe(text(newText));
  for (const checked of [compiled, compile(after).compiled]) {
    expect(checked.diagnostics).toEqual([]);
    expect(checked.document?.svgOutputs[0]).toMatchObject({ id: "d-margin:9", layoutId: "d-margin:6" });
    expect(checked.numericBindings?.get("9:margin")?.typedExpression)
      .toMatchObject({ kind: "reference", bindingId: "binding:d-margin:1" });
  }
});

it("does not alter an ordinary compact SVG argument separator", () => {
  const input = text("Margin", "");
  const { compiled, query } = compile(input);
  expect(compiled.diagnostics).toEqual([]);
  expect(query(input.lastIndexOf("Margin") + 1)).toEqual({});
  expect(compile(text("::Margin", "")).compiled.diagnostics.some(d => d.severity === "error")).toBe(true);
});
