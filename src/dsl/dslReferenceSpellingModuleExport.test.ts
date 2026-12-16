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
  { shorthand: "Outline", explicit: "Outline: Outline", expansion: "Outline: Outline" },
  { shorthand: "Bright", explicit: "Bright: Bright", expansion: "Bright: Bright" },
  { shorthand: "layer Outline", explicit: "layer Outline: layer Outline", expansion: "Outline: layer Outline" }
])("changes only the selected export entry: $shorthand", ({ shorthand, explicit, expansion }) => {
  for (const direction of ["expand", "shorten"] as const) {
    const table = direction === "expand" ? short : long;
    const entry = direction === "expand" ? shorthand : explicit;
    const input = textFor(table);
    const start = input.indexOf(table) + table.indexOf(entry);
    const token = entry.endsWith("Bright") ? "Bright" : "Outline";
    const from = start + entry.lastIndexOf(token);
    const { compiled, editAt } = compile(input);
    expect(editAt(from + 1)).toEqual({
      [direction]: direction === "expand"
        ? { from, to: from + token.length, expectedText: token, newText: expansion }
        : { from: start, to: start + entry.length, expectedText: entry, newText: shorthand }
    });
    const edit = editAt(from + 1)[direction]!;
    const after = input.slice(0, edit.from) + edit.newText + input.slice(edit.to);
    expect(after).toBe(input.slice(0, start) + (direction === "expand" ? explicit : shorthand) + input.slice(start + entry.length));
    const initial = identities(compiled);
    expect(new Set(initial.map(x => x.backingId)).size).toBe(3);
    expect(identities(compile(after).compiled)).toEqual(initial);
  }
});

it("uses the canonical table for an uninstantiated Module", () => {
  const input = textFor(short, false);
  const { compiled, editAt } = compile(input);
  expect(compiled.moduleSemanticAnalysis!.instances).toHaveLength(0);
  expect(editAt(input.lastIndexOf("layer Outline") + "layer O".length).expand?.newText).toBe("Outline: layer Outline");
});

it("leaves public-only names, renamed targets, direct const declarations, and invalid tables unchanged", () => {
  const explicit = textFor(long);
  expect(compile(explicit).editAt(explicit.lastIndexOf("layer Outline:") + "layer O".length)).toEqual({});
  const renamed = textFor("Outline, Lit: Bright, layer Outline", false);
  expect(compile(renamed).editAt(renamed.indexOf("Lit: Bright") + "Lit: B".length)).toEqual({});
  const direct = textFor("Outline, const Lit: number = 3, layer Outline", false);
  expect(compile(direct).editAt(direct.indexOf("const Lit") + "const L".length)).toEqual({});
  const invalid = textFor("Outline, Bright: Missing, layer Outline", false);
  const bad = compile(invalid);
  expect(bad.compiled.diagnostics.some(d => d.severity === "error")).toBe(true);
  expect(bad.editAt(invalid.lastIndexOf("layer Outline") + "layer O".length)).toEqual({});
});
