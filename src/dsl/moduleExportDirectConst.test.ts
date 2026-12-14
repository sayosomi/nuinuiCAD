import { describe, expect, it } from "vitest";
import { compileDslDocument, parseDsl, queryDslFormatting } from "@nuinuicad/nui-language";
import { evaluateElements } from "../geometry/evaluate";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";

const palette = (table: string) => [
  "nui 1",
  "export module Palette() {",
  "  point Before = coordinate(x: A, y: 0)",
  ...table.split("\n"),
  "  point After = coordinate(x: A, y: 3)",
  "}",
  "instance P = Palette()",
  "point Probe = coordinate(x: P.A, y: 6)"
].join("\n");

describe("#2398 physical direct const declarations", () => {
  it.each([
    ["newline", "  export {\n    const A: number = 12\n    const Ink: string = \"#D0FBB2\"\n  }"],
    ["one line", "  export { const A: number = 12, const Ink: string = \"#D0FBB2\" }"],
    ["mixed", "  export {\n    const A: number = (\n      6 + 6\n    ),\n    const Ink: string = \"#D0FBB2\",\n  }"],
    ["explicit", "  const A: number = 12\n  const Ink: string = \"#D0FBB2\"\n  export { A: A, Ink: Ink }"]
  ])("independent public and lexical values: %s", (_mode, table) => {
    const compiled = compileDslDocument(palette(table), { stagedRootScalarReferenceRoles: true });
    expect(compiled.diagnostics).toEqual([]);
    if (!compiled.document) throw new Error("Expected a current document");
    const evaluated = evaluateElements(compiled.document.elements, buildEvaluationOptions({
      compiledDocument: compiled as Parameters<typeof buildEvaluationOptions>[0]["compiledDocument"],
      evaluationLimitIndex: compiled.document.evaluationLimitIndex
    }));
    expect(evaluated.errors).toEqual([]);
    for (const [name, y] of [["Before", 0], ["After", 3], ["Probe", 6]] as const) {
      const element = compiled.document.elements.find(candidate => candidate.name === name);
      expect(element).toBeDefined();
      expect(evaluated.computedGeometry.get(element!.id)).toMatchObject({ kind: "point", x: 12, y });
    }
  });

  it("supports an ordinary shorthand and a typed Layer in a mixed CRLF table", () => {
    const source = [
      "nui 1", "module Palette() {", "  layer Seam",
      "  line Guide = segment(start: (0,0), end: (20,0))",
      "  export {",
      "    const 幅: number = 12 // mm",
      "    Guide,",
      "    layer Seam,",
      "    const Ink: string = \"a,b{c}\",", "  }", "}",
      "instance P = Palette()", "point Probe = coordinate(x: P.幅, y: 0)"
    ].join("\r\n");
    const parsed = parseDsl(source);
    const table = parsed.statements.find(s => s.kind === "moduleExportBlock");
    expect(parsed.diagnostics).toEqual([]);
    expect(table?.entries.map(e => [e.name, !!e.directConstSpan, !!e.layerKeywordSpan])).toEqual([
      ["幅", true, false], ["Guide", false, false], ["Seam", false, true], ["Ink", true, false]
    ]);
    expect(compileDslDocument(source).diagnostics).toEqual([]);
  });

  it("formats the authored table without emitting a second declaration", () => {
    const normalizedSource = palette(' export {\n const A: number = 12 // mm\n const Ink: string = "#D0FBB2"\n }');
    const edits = queryDslFormatting({ normalizedSource, options: { tabSize: 2, insertSpaces: true } });
    const formatted = [...edits].reverse().reduce(
      (src, edit) => src.slice(0, edit.range.from) + edit.newText + src.slice(edit.range.to), normalizedSource
    );
    expect(formatted.match(/const A/g)).toHaveLength(1);
    expect(formatted.match(/const Ink/g)).toHaveLength(1);
    expect(formatted).toContain("// mm");
    expect(parseDsl(formatted).diagnostics).toEqual([]);
    expect(queryDslFormatting({ normalizedSource: formatted, options: { tabSize: 2, insertSpaces: true } })).toEqual([]);
  });

  it("uses distinct same-line physical ranges and a real table range", () => {
    const source = palette('  export { const A: number = 12, const Ink: string = "#D0FBB2" }');
    const parsed = parseDsl(source);
    expect(parsed.diagnostics).toEqual([]);
    const decls = parsed.statements.filter(s => s.kind === "typedDeclaration");
    const block = parsed.statements.find(s => s.kind === "moduleExportBlock");
    expect(decls.map(s => [s.name, source.slice(s.documentRange.from, s.documentRange.to)])).toEqual([
      ["A", "const A: number = 12"], ["Ink", 'const Ink: string = "#D0FBB2"']
    ]);
    expect(decls.map(s => s.line)).toEqual([4, 4]);
    expect(block?.entries.map(s => s.name)).toEqual(["A", "Ink"]);
    expect(new Set([...decls.map(s => s.documentRange.from), block?.documentRange.from]).size).toBe(3);
  });

  it.each([
    ["duplicate slot", "  export { const A: number = 12, A: Ink }"],
    ["missing separator", "  export { const A: number = 12 const Ink: string = \"#D0FBB2\" }"],
    ["incomplete initializer", "  export { const A: number = 12, const Ink: string = }"],
    ["double comma", "  export { const A: number = 12,, const Ink: string = \"#D0FBB2\" }"]
  ])("does not project partial declarations when table syntax is invalid: %s", (_mode, table) => {
    const parsed = parseDsl(palette(table));
    expect(parsed.diagnostics.length).toBeGreaterThan(0);
    expect(parsed.statements.find(s => s.kind === "moduleExportBlock")?.entries).toEqual([]);
    expect(parsed.statements.filter(s => s.kind === "typedDeclaration")).toEqual([]);
  });

  it("does not project direct const into a wrong scope or duplicate table", () => {
    for (const source of [
      'nui 1\nexport { const A: number = 12 }',
      palette('  export { const A: number = 12 }\n  export { const Ink: string = "#D0FBB2" }')
    ]) {
      const parsed = parseDsl(source);
      expect(parsed.diagnostics.length).toBeGreaterThan(0);
      expect(parsed.statements.filter(s => s.kind === "typedDeclaration")).toEqual([]);
    }
  });

  it("keeps a recovered ordinary const outside an unclosed export table", () => {
    const source = palette("  export {\n  const A: number = 12");
    const parsed = parseDsl(source);
    expect(parsed.diagnostics.map(d => d.code)).toContain("module-export-block-unclosed");
    expect(parsed.statements.find(s => s.kind === "moduleExportBlock")?.entries).toEqual([]);
    expect(parsed.statements.find(s => s.kind === "typedDeclaration")).toMatchObject({ name: "A", line: 5 });
    expect(parsed.statements.filter(s => s.kind === "blockEnd")).toHaveLength(1);
  });
});
