import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const text = (name: string, gap = " ") => [
  "nui 1", "const Flag: boolean = true", "namespace G {", "  const Flag: boolean = false",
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

it.each(["Flag","::G::Flag","false"])("retired Layer visibility has a precise diagnostic and no spelling edit: %s", name=>{
  const input=text(name);
  const {compiled,query}=compile(input);
  expect(compiled.diagnostics.map(d=>d.code)).toContain("retired-activity-layerDeclaration-visible");
  expect(compiled.document).toBeNull();
  expect(query(input.lastIndexOf(name)+1)).toEqual({});
});

it.each(["G::Part","::G::Part"])("retired public Layer visibility cannot be expanded or shortened: %s",name=>{
  const input=["nui 1","module Piece() {","layer Guide","export { layer Seams: layer Guide }","}",
    "namespace G {","instance Part=Piece()","}",`layer ${name}.Seams(visible:false)`].join("\n");
  const {compiled,query}=compile(input);
  expect(compiled.diagnostics.map(d=>d.code)).toContain("retired-activity-layerConfiguration-visible");
  expect(compiled.document).toBeNull();
  expect(query(input.lastIndexOf(name)+1)).toEqual({});
});
