import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const short = "Outline, Bright, layer Outline";
const long = "Outline: Outline, Bright: Bright, layer Outline: layer Outline";
const textFor = (table: string, instantiate = true) => [
  "nui 1",
  "module Piece() {",
  "  layer Outline",
  "  const Bright: number = 7",
  "  line Outline = segment(start:(0,0), end:(20,0))",
  "  line Stitch in Outline = segment(start:(0,5), end:(20,5))",
  `  export { ${table} } // keep`,
  "}",
  ...(instantiate ? ["instance A = Piece()", "point Probe = coordinate(x:A.Bright, y:A.Outline#length)"] : [])
].join("\n");

const compile = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `export:${i}`]))
  });
  const editAt = (offset: number) => queryDslReferenceSpellingEdits(source, compiled, offset);
  return { compiled, editAt };
};

const identities = (compiled: ReturnType<typeof compile>["compiled"]) => {
  expect(compiled.diagnostics).toEqual([]);
  const d = compiled.moduleSemanticAnalysis!.definitions[0]!;
  expect(d.sourceExportEntries).toHaveLength(3);
  return d.sourceExportEntries!.map(slot => ({
    definitionId: d.statementId, blockId: slot.blockStatementId, index: slot.entryIndex,
    name: slot.name, layer: Boolean(slot.layerKeywordSpan), backingPath: slot.declarationStatementIds,
    backingId: slot.targetStatementId
  }));
};

it.each([
  { shorthand: "Outline", explicit: "Outline: Outline" },
  { shorthand: "Bright", explicit: "Bright: Bright" },
  { shorthand: "layer Outline", explicit: "layer Outline: layer Outline" }
])("shortens only the selected export entry: $shorthand", ({ shorthand, explicit }) => {
  const input = textFor(long);
  const start = input.indexOf(long) + long.indexOf(explicit);
  const token = explicit.endsWith("Bright") ? "Bright" : "Outline";
  const from = start + explicit.lastIndexOf(token);
  const { compiled, editAt } = compile(input);
  expect(editAt(from + 1)).toEqual({
    shorten: { from: start, to: start + explicit.length, expectedText: explicit, newText: shorthand }
  });
  const edit = editAt(from + 1).shorten!;
  const edited = input.slice(0, edit.from) + edit.newText + input.slice(edit.to);
  expect(edited).toBe(input.slice(0, start) + shorthand + input.slice(start + explicit.length));
  const initial = identities(compiled);
  expect(new Set(initial.map(x => x.backingId)).size).toBe(3);
  expect(identities(compile(edited).compiled)).toEqual(initial);
});

it("applies the same physical source fence to the early export shorthand path",()=>{
  const normalizedSource=textFor(long),{compiled,editAt}=compile(normalizedSource);
  const start=normalizedSource.indexOf("Outline: Outline");
  const at=start+"Outline: ".length+1;
  expect(editAt(at).shorten?.newText).toBe("Outline");
  const idx=compiled.statements.findIndex(s=>s.kind==="moduleExportBlock"),owner=compiled.statements[idx]!;
  const statements=[...compiled.statements];
  statements[idx]={...owner,physicalSpan:{...owner.physicalSpan,segments:[{from:owner.documentRange.from,to:start}]}};
  expect(queryDslReferenceSpellingEdits({normalizedSource,sourceRevision:compiled.spans.sourceMap.sourceRevision},{...compiled,statements},at)).toEqual({});
});

it("does not offer an explicit mapping without a genuinely more qualified internal target", () => {
  const input = textFor(short);
  const { compiled, editAt } = compile(input);
  expect(identities(compiled)).toHaveLength(3);
  const start = input.indexOf(short);
  for (const name of ["Outline", "Bright", "layer Outline"]) {
    expect(editAt(start + short.indexOf(name) + (name === "layer Outline" ? "layer O".length : 1))).toEqual({});
  }
});

it("uses the canonical table for an uninstantiated Module", () => {
  const input = textFor(long, false);
  const { compiled, editAt } = compile(input);
  expect(compiled.moduleSemanticAnalysis!.instances).toHaveLength(0);
  expect(editAt(input.lastIndexOf("layer Outline") + "layer O".length).shorten?.newText).toBe("layer Outline");
});

it("qualifies only a renamed target, leaving public names, direct const declarations and invalid tables unchanged", () => {
  const explicit = textFor(long);
  expect(compile(explicit).editAt(explicit.lastIndexOf("layer Outline:") + "layer O".length)).toEqual({});
  const renamed = textFor("Outline, Lit: Bright, layer Outline", false);
  const target=renamed.indexOf("Lit: Bright")+"Lit: ".length;
  expect(compile(renamed).editAt(target+1)).toEqual({expand:{from:target,to:target+"Bright".length,expectedText:"Bright",newText:"::Bright"}});
  expect(compile(renamed).editAt(target-"Lit: ".length+1)).toEqual({});
  const direct = textFor("Outline, const Lit: number = 3, layer Outline", false);
  expect(compile(direct).editAt(direct.indexOf("const Lit") + "const L".length)).toEqual({});
  const invalid = textFor("Outline, Bright: Missing, layer Outline", false);
  const bad = compile(invalid);
  expect(bad.compiled.diagnostics.some(d => d.severity === "error")).toBe(true);
  expect(bad.editAt(invalid.lastIndexOf("layer Outline") + "layer O".length)).toEqual({});
});
