import { describe, expect, it } from "vitest";
import { compileDslDocument, parseDsl, queryDslFormatting, planDslRenameEditsResult, queryDslReferences } from "@nuinuicad/nui-language";
import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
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

  it.each([
    ["ordinary first", "    Existing,", "\n"],
    ["same-row ordinary LF", "    Existing, const A: number = 12", "\n"],
    ["same-row Layer CRLF", "    layer Seam, const A: number = 12", "\r\n"],
    ["Layer first", "    layer Seam,", "\r\n"],
    ["ordinary then Layer", "    Existing,\n    layer Seam,", "\r\n"]
  ])("compiles mixed exports before the first direct const: %s", (_mode, prefix, eol) => {
    const source = [
      "nui 1", "module Palette() {",
      "  const Existing: number = 5", "  layer Seam",
      "  export {", ...prefix.split("\n"), ...(prefix.includes("const A") ? [] : ["    const A: number = 12"]), "  }",
      "  point Local = coordinate(x: A, y: Existing)",
      "}", "instance P = Palette()", `point Probe = coordinate(x: P.A, y: ${prefix.includes("Existing") ? "P.Existing" : "6"})`
    ].join(eol);
    const parsed = parseDsl(source);
    expect(parsed.diagnostics).toEqual([]);
    const table = parsed.statements.find(s => s.kind === "moduleExportBlock");
    expect(table?.entries.map(e => [e.name, !!e.directConstSpan, !!e.layerKeywordSpan])).toEqual([
      ...(prefix.includes("Existing") ? [["Existing", false, false]] : []),
      ...(prefix.includes("layer Seam") ? [["Seam", false, true]] : []),
      ["A", true, false]
    ]);
    const compiled = compileDslDocument(source, { stagedRootScalarReferenceRoles: true });
    expect(compiled.diagnostics).toEqual([]);
    if (!compiled.document) throw new Error("Expected an evaluable document");
    const result = evaluateElements(compiled.document.elements, buildEvaluationOptions({
      compiledDocument: compiled as Parameters<typeof buildEvaluationOptions>[0]["compiledDocument"],
      evaluationLimitIndex: compiled.document.evaluationLimitIndex
    }));
    expect(result.errors).toEqual([]);
    for (const [name, y] of [["Local", 5], ["Probe", prefix.includes("Existing") ? 5 : 6]] as const) {
      const element = compiled.document.elements.find(candidate => candidate.name === name);
      expect(element).toBeDefined();
      expect(result.computedGeometry.get(element!.id)).toMatchObject({ kind: "point", x: 12, y });
    }
  });

  it.each(["Existing,", "layer Seam,"])("preserves the ordinary const and Module close after an unclosed mixed table: %s", prefix => {
    const source = [
      "nui 1", "module Palette() {", "  export {", "    " + prefix,
      "  const A: number = 12", "}", "module Sibling() {", "  const B: number = 8", "}"
    ].join("\n");
    const parsed = parseDsl(source);
    expect(parsed.diagnostics.map(d => d.code)).toContain("module-export-block-unclosed");
    expect(parsed.statements.find(s => s.kind === "moduleExportBlock")?.entries).toEqual([]);
    expect(parsed.statements.filter(s => s.kind === "typedDeclaration").map(s => [s.name, s.line])).toEqual([["A", 5], ["B", 8]]);
    expect(parsed.statements.filter(s => s.kind === "blockEnd")).toHaveLength(2);
  });

  it("keeps declarations inside a closed invalid mixed export", () => {
    const parsed = parseDsl([
      "nui 1", "module Palette() {", "  const Existing: number = 5",
      "  export {", "    Existing,", "    Existing,", "    const A: number = 12",
      "  }", "}", "module Sibling() {", "  const B: number = 8", "}"
    ].join("\n"));
    expect(parsed.diagnostics.map(d => d.code)).toContain("module-export-name-duplicate");
    expect(parsed.statements.find(s => s.kind === "moduleExportBlock")?.entries).toEqual([]);
    expect(parsed.statements.filter(s => s.kind === "typedDeclaration").map(s => s.name)).toEqual(["Existing", "B"]);
    expect(parsed.statements.filter(s => s.kind === "blockEnd")).toHaveLength(2);
  });

  it.each(["Existing,,", "Existing, \"bad-name\",", "Existing, Broken: ,"])(
    "keeps a malformed same-row prefix inside its physically closed table: %s", prefix => {
      const parsed = parseDsl([
        "nui 1", "module Palette() {", "  const Existing: number = 5",
        "  export {", "    " + prefix + " const A: number = 12",
        "    const B: number = 8", "  }", "}"
      ].join("\n"));
      expect(parsed.diagnostics.some(d => d.code === "module-export-entry-invalid" || d.code === "module-export-target-invalid")).toBe(true);
      expect(parsed.statements.find(s => s.kind === "moduleExportBlock")?.entries).toEqual([]);
      expect(parsed.statements.filter(s => s.kind === "typedDeclaration").map(s => s.name)).toEqual(["Existing"]);
      expect(parsed.statements.filter(s => s.kind === "blockEnd")).toHaveLength(1);
    }
  );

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

describe("#2398 exact local split-role rename", () => {
  const source = [
    "nui 1", "module Palette() {", "  const Seed: number = 3", "  export {",
    "    const A: number = 1,",
    "    /// @en", "    /// Public paint width.",
    "    const Ink: number = Seed + 9, const Shade: number = 7, // retain",
    "  }", "  point Local = coordinate(x: Ink, y: 0)", "}",
    "instance Use = Palette()", "point Read = coordinate(x: Use.Ink, y: 0)"
  ].join("\n");
  it.each(["backing", "public"] as const)("moves only the selected declaration for %s rename", role => {
    const compiled = compileFreshCanonicalText(source, true).currentCompiled;
    expect(compiled.diagnostics).toEqual([]);
    const sourceRevision = compiled.spans.sourceMap.sourceRevision;
    const snapshot = { source: { normalizedSource: source, sourceRevision }, semantic: { compiled, sourceRevision } };
    const pos = role === "backing" ? source.indexOf("Ink: number") + 1 : source.indexOf("Use.Ink") + 5;
    const rename = planDslRenameEditsResult(snapshot, pos, "Width");
    expect(rename.status).toBe("ok");
    if (rename.status !== "ok") throw new Error("Expected safe split-role rename");
    const candidate = [...rename.plan.edits].reverse().reduce(
      (text, edit) => text.slice(0, edit.from) + edit.newText + text.slice(edit.to), source
    );
    const expected = source
      .replace("  export {", `  const ${role === "backing" ? "Width" : "Ink"}: number = Seed + 9\n  export {`)
      .replace("const Ink: number = Seed + 9,", role === "backing" ? "Ink: Width," : "Width: Ink,")
      .replace(role === "backing" ? "x: Ink" : "Use.Ink", role === "backing" ? "x: Width" : "Use.Width");
    expect(candidate).toBe(expected);
    expect(compileFreshCanonicalText(candidate, true).currentCompiled.diagnostics).toEqual([]);
    const reference = role === "backing" ? "x: Ink" : "Use.Ink";
    expect(queryDslReferences({ ...snapshot, position: pos })?.referenceRanges).toEqual([
      { from: source.indexOf(reference) + reference.length - 3, to: source.indexOf(reference) + reference.length }
    ]);
  });
});

it.each(["direct", "mapped"] as const)("#2398 retains ordinary Boolean, Record, collection and geometry semantics in %s form", form => {
  const declarations = [
    "const Flag: boolean = true",
    "const Wrap: Packet = Packet(value: 9)",
    "const OtherPoints: point[] = [(2,3),(5,6)]",
    "const Points: number[] = [3,7]",
    "const Count: number = Points.length",
    "const FlagValue: number = if (Flag) { 5 } else { 0 }",
    "const Edge: line = segment(start: (0,0), end: (8,0))"
  ];
  const source = [
    "nui 1", "record Packet(value: number)", "module Values() {",
    ...(form === "direct"
      ? ["  export {", ...declarations.map(line => "    " + line), "  }"]
      : [...declarations.map(line => "  " + line), "  export { Flag, Wrap, OtherPoints, Points, Count, FlagValue, Edge }"]),
    "}", "instance Use = Values()",
    "const Width: number = Use.Wrap.value",
    "const Length: number = Use.Edge#length",
    "const Size: number = Use.Count",
    "const Branch: number = Use.FlagValue",
    "point Marker = coordinate(x: Width, y: Length)",
    "point Number = coordinate(x: Size, y: Branch)"
  ].join("\n");
  const compiled = compileFreshCanonicalText(source, true).currentCompiled;
  expect(compiled.diagnostics).toEqual([]);
  if (form === "direct") {
    const sourceRevision = compiled.spans.sourceMap.sourceRevision;
    const snapshot = { source: { normalizedSource: source, sourceRevision }, semantic: { compiled, sourceRevision } };
    for (const name of ["Wrap", "OtherPoints", "Points", "Edge"]) {
      const renamed = planDslRenameEditsResult(snapshot, source.indexOf("const " + name + ":") + "const ".length + 1, `New${name}`);
      expect.soft(renamed.status, name).toBe("ok");
      if (renamed.status !== "ok") continue;
      const text = [...renamed.plan.edits].reverse().reduce(
        (current, edit) => current.slice(0, edit.from) + edit.newText + current.slice(edit.to), source
      );
      expect.soft(text).toContain(`    ${name}: New${name}`);
      expect.soft(compileFreshCanonicalText(text, true).currentCompiled.diagnostics).toEqual([]);
    }
  }
  expect(compiled.moduleSemanticAnalysis?.definitions[0]?.exports.map(entry => [entry.name, entry.kind])).toEqual([
    ["Flag", "scalar"], ["Wrap", "record"], ["OtherPoints", "collection"], ["Points", "collection"], ["Count", "scalar"], ["FlagValue", "scalar"], ["Edge", "geometry"]
  ]);
  if (!compiled.document) throw new Error("Expected an evaluable document");
  const result = evaluateElements(compiled.document.elements, buildEvaluationOptions({
    compiledDocument: compiled as Parameters<typeof buildEvaluationOptions>[0]["compiledDocument"],
    evaluationLimitIndex: compiled.document.evaluationLimitIndex
  }));
  expect(result.errors).toEqual([]);
  for (const [name, x, y] of [["Marker", 9, 8], ["Number", 2, 5]] as const) {
    const element = compiled.document.elements.find(candidate => candidate.name === name);
    expect(result.computedGeometry.get(element!.id)).toMatchObject({ kind: "point", x, y });
  }
});
