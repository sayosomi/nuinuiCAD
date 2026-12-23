import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const text = (receiver: string, color = "#ABCDEF") => [
  "nui 1", "module PaletteMaker() {", `  const Paint: string = "${color}"`, "  export { Ink: Paint }", "}",
  "namespace Colors {", "  instance Palette = PaletteMaker()", "  style Face {", `    fill: ${receiver}.Ink,`, "  }",
  "  line Shape[Face] = polyline(points:[(0,0),(20,0),(20,20)],closed:true)", "}"
].join("\n");

const compile = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `palette-spell:${i}`]))
  });
  return { compiled, query: (position: number) => queryDslReferenceSpellingEdits(source, compiled, position) };
};

it.each([
  ["Palette", "expand", "::Colors::Palette"], ["::Colors::Palette", "shorten", "Palette"]
] as const)("preserves compiled fill and its public slot while editing only %s", (receiver, direction, replacement) => {
  const source = text(receiver);
  const from = source.lastIndexOf(receiver);
  const { compiled, query } = compile(source);
  expect(compiled.diagnostics).toEqual([]);
  const edit = query(from + 2)[direction];
  expect(edit).toEqual({ from, to: from + receiver.length, expectedText: receiver, newText: replacement });
  expect(query(from + receiver.length + 2)).toEqual({});
  const changed = source.slice(0, edit!.from) + edit!.newText + source.slice(edit!.to);
  expect(changed).toBe(text(replacement));
  const after = compile(changed).compiled;
  expect(after.diagnostics).toEqual([]);
  expect(compiled.document?.modifiers).toHaveLength(1);
  expect(after.document?.modifiers).toEqual(compiled.document?.modifiers);
  expect(after.document?.modifiers?.[0]).toMatchObject({
    fill: { kind: "fixed", hex: "#abcdef" }, scalarSources: { fill: { name: "Ink" } }
  });
});

it("does not offer a rewrite when a public string is not a valid color", () => {
  const source = text("Palette", "not a color");
  const { compiled, query } = compile(source);
  expect(compiled.diagnostics.length).toBeGreaterThan(0);
  expect(query(source.lastIndexOf("Palette") + 2)).toEqual({});
});
