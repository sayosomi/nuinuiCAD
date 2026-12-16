import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const text = (name: string, gap = " ") => [
  "nui 1", "const Flag: boolean = true", "group G {", "  const Flag: boolean = false",
  `  layer Ink(visible:${gap}${name})`, "  line Edge in Ink = segment(start:(0,0),end:(9,0))", "}"
].join("\n");

const compile = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `d-vis:${i}`]))
  });
  return { compiled, query: (position: number) => queryDslReferenceSpellingEdits(source, compiled, position) };
};

it.each([
  ["Flag", "expand", "::G::Flag"], ["::G::Flag", "shorten", "Flag"]
] as const)("retains the authored Boolean layer visibility supplier: %s", (name, direction, replacement) => {
  const input = text(name);
  const from = input.lastIndexOf(name);
  const { compiled, query } = compile(input);
  expect(compiled.diagnostics).toEqual([]);
  const edit = query(from + 1)[direction];
  expect(edit).toEqual({ from, to: from + name.length, expectedText: name, newText: replacement });
  const changed = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
  expect(changed).toBe(text(replacement));
  for (const c of [compiled, compile(changed).compiled]) {
    expect(c.document?.sourceLayerVisibilityValues?.get(4)).toEqual({ kind: "binding", bindingId: "binding:d-vis:3" });
    expect(c.document?.sourceLayerMembershipsBySourceStatementId?.get("d-vis:5")).toMatchObject({ layerName: "Ink" });
  }
});

it("does not manufacture an alternative for a literal or compact option", () => {
  for (const [value, gap] of [["false", " "], ["Flag", ""]] as const) {
    const input = text(value, gap);
    const { compiled, query } = compile(input);
    expect(compiled.diagnostics).toEqual([]);
    expect(query(input.lastIndexOf(value) + 1)).toEqual({});
  }
});

it.each([
  ["G::Part", "expand", "::G::Part"], ["::G::Part", "shorten", "G::Part"]
] as const)("retains the public Layer's Canvas override and changes only its receiver: %s", (name, direction, replacement) => {
  const input = [
    "nui 1", "module Piece() {", "  layer Guide", "  export { layer Seams: layer Guide }", "}",
    "group G {", "  instance Part = Piece()", "}", `layer ${name}.Seams(visible: false)`
  ].join("\n");
  const { compiled, query } = compile(input);
  expect(compiled.diagnostics).toEqual([]);
  expect(compiled.document?.sourcePublicLayerVisibilityConfigurations).toEqual([
    { statementIndex: 8, layerStatementId: "d-vis:2", instancePath: ["d-vis:6"], reference: `${name}.Seams` }
  ]);
  const from = input.lastIndexOf(name);
  expect(query(from + 1)[direction]).toEqual({ from, to: from + name.length, expectedText: name, newText: replacement });
  expect(query(input.lastIndexOf("Seams") + 1)).toEqual({});
});
