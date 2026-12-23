import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const input = (selector: string, kind: "svg" | "print" = "svg") => [
  "nui 1", "module Piece() {", "  layer Ink", "  layer Hidden",
  "  line Edge in Ink = segment(start:(0,0), end:(12,0))",
  "  export { layer Public: layer Ink }",
  "}", "namespace Placed {", "  instance A = Piece()", "  instance B = Piece()", "}",
  "group Placement=Placed::*", "layout Sheet {", "  place Placement(at:(0,0))", "}",
  `${kind} Preview(layout:Sheet,layers:[${selector}],${kind === "svg" ? "margin:0" : "paper:a4,orientation:portrait,overlap:10"}) // keep`
].join("\n");

const compile = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `public:${i}`]))
  });
  const query = (position: number) => queryDslReferenceSpellingEdits(source, compiled, position);
  return { compiled, query };
};

it.each(["svg", "print"] as const)("preserves the exact public Layer slot and sibling receiver in %s", kind => {
  for (const direction of ["expand", "shorten"] as const) {
    const receiver = direction === "expand" ? "Placed::A" : "::Placed::A";
    const next = direction === "expand" ? "::Placed::A" : "Placed::A";
    const before = input(`${receiver}.Public, Placed::B.Public`, kind);
    const first = before.lastIndexOf(receiver + ".Public");
    const { compiled, query } = compile(before);
    expect(compiled.diagnostics).toEqual([]);
    const expected = { from: first, to: first + receiver.length, expectedText: receiver, newText: next };
    expect(query(first + 1)).toEqual({ [direction]: expected });
    expect(query(first + receiver.length + ".P".length)).toEqual({});
    const edit = query(first + 1)[direction]!;
    const edited = before.slice(0, edit.from) + edit.newText + before.slice(edit.to);
    expect(edited).toBe(input(`${next}.Public, Placed::B.Public`, kind));
    const updated = compile(edited).compiled;
    expect(updated.diagnostics).toEqual([]);
    const layers = (candidate: typeof compiled) =>
      (kind === "svg" ? candidate.document?.svgOutputs : candidate.document?.printOutputs)?.[0]?.layers;
    const entries = layers(compiled)!;
    expect(entries).toHaveLength(2);
    expect(entries[0]!.publicLayer?.layerStatementId).toBe(entries[1]!.publicLayer?.layerStatementId);
    expect(entries[0]!.identity).not.toBe(entries[1]!.identity);
    const identity = (layer: (typeof entries)[number]) => ({ identity: layer.identity, publicLayer: layer.publicLayer });
    expect(layers(updated)!.map(identity)).toEqual(entries.map(identity));
  }
});

it.each(["Placed::A.Ink", "Missing::A.Public", "Placed::A?.Public"])("cannot spell rejected public selectors: %s", selector => {
  const source = input(selector);
  const { compiled, query } = compile(source);
  expect(compiled.diagnostics.some(d => d.severity === "error")).toBe(true);
  expect(query(source.lastIndexOf(selector) + 1)).toEqual({});
});

it("shortens the placement receiver and public origin independently", () => {
  const before = input("Placed::A.Public")
    .replace("  export {", "  point Base = coordinate(x:1,y:2)\n  export { base: Base,")
    .replace("place Placement(", "place ::Placed::A(origin: ::Placed::A.base, ");
  const { compiled, query } = compile(before);
  expect(compiled.diagnostics).toEqual([]);
  for (const from of [before.indexOf("::Placed"), before.lastIndexOf("::Placed")]) {
    expect(query(from + 3).shorten).toEqual({ from, to: from + 11, expectedText: "::Placed::A", newText: "Placed::A" });
  }
});
