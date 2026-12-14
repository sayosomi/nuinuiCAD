import { describe, expect, it } from "vitest";
import {
  compileDslDocument, createNuiLanguageSession, dslCompletionInsertionTextFor,
  parseDslSnapshot, queryDslCompletion
} from "@nuinuicad/nui-language";

const compile = (source: string, sourceRevision = 1) => {
  const preparsed = parseDslSnapshot({ normalizedSource: source, sourceRevision });
  return compileDslDocument(source, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `layer-completion:${i}`]))
  });
};
const query = (marked: string) => {
  const position = marked.indexOf("|");
  const source = marked.replace("|", "");
  const compiled = compile(source);
  const result = queryDslCompletion({ source: { normalizedSource: source, sourceRevision: 1 }, position,
    semantic: { sourceRevision: 1, compiled } });
  return { source, compiled, result };
};
const names = (marked: string) => query(marked).result?.candidates.map(c => c.label);
const layers = "nui 1\nlayer outline\nlayer seam\nlayer guide\n";
const line = "line L in | = segment(start: (0, 0), end: (10, 0))";

describe("lexical Layer reference completion (#1581)", () => {
  it("#2165 completes the actual Layer slot after a legal declaration name in", () => {
    const input = layers + "const in : point in se|am = coordinate(x: 3, y: 4)";
    const { source, compiled, result } = query(input);
    expect(compiled.diagnostics).toEqual([]);
    expect(result?.category).toBe("layerReference");
    const target = source.indexOf("in seam") + 3;
    expect(result?.replacementRange).toEqual({ from: target, to: target + 4 });
    expect(result?.candidates).toEqual([expect.objectContaining({ label: "seam", kind: "layer" })]);
    const ordinary = "nui 1\nrecord in(width: number)\nconst Probe: i|n = in(width: 4)";
    expect(query(ordinary).result?.category).not.toBe("layerReference");
  });

  it("#2165 retains incomplete exported Layer completion and refuses initializer in", () => {
    const exported = "nui 1\nmodule M() {\n  layer seam\n  const in : point in | = (3, 4)\n  export { in: in }\n}";
    const { result } = query(exported);
    expect(result?.category).toBe("layerReference");
    expect(result?.replacementRange).toEqual({ from: exported.indexOf("|"), to: exported.indexOf("|") });
    expect(result?.candidates.map(item => item.label)).toEqual(["default", "seam"]);

    const unfinished = layers + "const in : point in |";
    expect(query(unfinished).result?.candidates.map(item => item.label)).toEqual(["default", "outline", "seam", "guide"]);

    const initializer = layers + "const A: point[] = [(3, 4) for i in se|am]";
    expect(query(initializer).result?.category).not.toBe("layerReference");
  });

  it("#2165 completes only the singular const Layer token and preserves the initializer", () => {
    const { source, result } = query(layers + "const A: point in se|om = coordinate(x: 3, y: 4)");
    expect(result?.category).toBe("layerReference");
    expect(source.slice(result!.replacementRange.from, result!.replacementRange.to)).toBe("seom");
    expect(result?.candidates.map(item => item.label)).toEqual(["seam"]);
    const candidate = result!.candidates[0]!;
    const { from, to } = result!.replacementRange;
    const completed = source.slice(0, from) + dslCompletionInsertionTextFor(candidate, result!.category, result!.replacementRange, source) + source.slice(to);
    const compiled = compile(completed);
    expect(compiled.diagnostics.filter(item => item.severity === "error")).toEqual([]);
    const index = compiled.statements.findIndex(statement => statement.kind === "typedDeclaration");
    expect(compiled.sourceLexicalNamespace?.layerMembershipsByStatementIndex.get(index))
      .toMatchObject({ layerName: "seam", layerIdentity: candidate.identity, explicit: true });
    expect(compiled.statements[index]).toMatchObject({ initializer: "coordinate(x: 3, y: 4)" });
    expect(compiled.statementMap?.elementIdByStatementIndex.has(index)).toBe(false);
  });

  it.each(["number", "point?", "point[]"])("#2165 never offers Layers for %s", type => {
    expect(query(layers + `const A: ${type} in | = (3, 4)`).result?.category).not.toBe("layerReference");
  });

  it("offers the independent oracle and resolves the selected drawable to seam", () => {
    const { source, result } = query(layers + line);
    expect(result?.category).toBe("layerReference");
    expect(result?.candidates.map(c => c.label)).toEqual(["default", "outline", "seam", "guide"]);
    const candidate = result!.candidates.find(c => c.label === "seam")!;
    const range = result!.replacementRange;
    const inserted = source.slice(0, range.from) + dslCompletionInsertionTextFor(candidate, result!.category, range, source) + source.slice(range.to);
    expect(inserted).toBe(layers + line.replace("|", "seam"));
    const fixed = compile(inserted);
    expect(fixed.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    expect([...fixed.sourceLexicalNamespace!.layerMembershipsByStatementIndex.values()]).toEqual([
      expect.objectContaining({ layerIdentity: candidate.identity, layerName: "seam", explicit: true })
    ]);
  });

  it("classifies complete and incomplete Group layer headers with lexical candidates", () => {
    const setup = "nui 1\nlayer outline\nlayer seam\ngroup Outer {\n  layer local\n";
    for (const site of ["group Inner in | {", "group Inner [Ink] in | (visible: true) {"]) {
      const { source, result } = query(setup + site + "\n}");
      const cursor = (setup + site + "\n}").indexOf("|");
      expect(result?.category).toBe("layerReference");
      expect(result?.candidates.map(candidate => candidate.label)).toEqual(["default", "local", "outline", "seam"]);
      expect(result?.replacementRange).toEqual({ from: cursor, to: cursor });
      const seam = result!.candidates.find(candidate => candidate.label === "seam")!;
      const range = result!.replacementRange;
      const completed = source.slice(0, range.from) + dslCompletionInsertionTextFor(seam, result!.category, range, source) + source.slice(range.to);
      expect(completed).toContain(site.replace("|", "seam"));
    }

    const { source, result } = query("nui 1\nlayer seam\ngroup G in se|am {");
    expect(result?.category).toBe("layerReference");
    expect(result?.candidates.map(candidate => candidate.label)).toEqual(["seam"]);
    expect(source.slice(result!.replacementRange.from, result!.replacementRange.to)).toBe("seam");
  });

  it("classifies instance Layer references and resumes Module callee and argument completion", () => {
    const reference = query(layers + "module Pattern() {\n}\ninstance Use(enabled: true) in | = Pattern()");
    expect(reference.result?.category).toBe("layerReference");
    expect(reference.result?.candidates.map(candidate => candidate.label)).toEqual(["default", "outline", "seam", "guide"]);

    const callee = query(layers + "module Pattern() {\n}\ninstance Use(enabled: true) in seam = Pat|");
    expect(callee.result?.category).toBe("moduleCallee");
    expect(callee.result?.candidates.map(candidate => candidate.label)).toContain("Pattern");

    const argument = query(layers + "module Pattern(width: number) {\n}\ninstance Use in seam = Pattern(width: |)");
    expect(argument.result?.category).toBe("moduleArgumentValue");
  });

  it("keeps malformed Group references and uncertain lexical scopes fail-closed", () => {
    for (const site of ["group G in I::| {", 'group G in "se|am" {']) {
      const { result } = query("nui 1\nlayer seam\n" + site);
      expect(result?.category).toBe("layerReference");
      expect(result?.candidates).toEqual([]);
    }
    expect(names("nui 1\nlayer outside\nmodule M() {\n group G in | {"))
      .toEqual(["default"]);
    expect(names("nui 1\nlayer outside\nmodule M() {\n group G in | {\n}\n}"))
      .toEqual(["default"]);
  });

  it.each([
    line, line.replace("L in", "L [Ink] in"),
    "extract E in |(source: Base, parts: [p: start..end])",
    "extract E(source: Base, parts: [p in |: start..end])",
    "extract E(source: Base, parts: [p: start..end, q [Ink] in |: start..end])",
    "print P(layout: Layout, layers: [|], paper: a4, overlap: 10)",
    "svg S(layout: Layout, layers: [outline, |], margin: 0)",
    "svg S(\n layout: Layout,\n layers: [\n outline,\n |\n ],\n margin: 0,\n)",
    "extract E(\n source: Base,\n parts: [\n p [Ink] in |: start..end,\n ],\n)",
    "line L in |", "svg S(layers: [|", "print P(layers: [outline, |",
    "extract E in |", "extract E(source: Base, parts: [p in |"
  ])("classifies complete and unfinished sites: %s", site => {
    const { source, result } = query(layers + site);
    expect(result?.candidates.map(c => c.label)).toEqual(["default", "outline", "seam", "guide"]);
    const cursor = (layers + site).indexOf("|");
    expect(result?.replacementRange).toEqual({ from: cursor, to: cursor });
    expect(source).toBe(layers + site.replace("|", ""));
  });

  it.each([
    line,
    "line L [Ink] in | = segment(start: (0, 0), end: (10, 0))",
    "line L in | = segment(\n start: (0, 0),\n end: (10, 0),\n)",
    "extract E in |(source: Base, parts: [p: start..end])",
    "extract E(source: Base, parts: [p in |: start..end])",
    "extract E(\n source: Base,\n parts: [\n p [Ink] in |: start..end,\n ],\n)",
    "print P(layout: Layout, layers: [outline, |], paper: a4, overlap: 10)",
    "svg S(\n layout: Layout,\n layers: [|],\n margin: 0,\n)"
  ])("produces a compilable resolved reference at each complete site: %s", site => {
    const setup = layers + "style Ink {\n width: 1px,\n}\nline Base = segment(start: (0, 0), end: (20, 0))\ngroup Shape {\n line Placed = segment(start: (0, 0), end: (10, 0))\n}\nlayout Layout {\n place Shape(at: (0, 0))\n}\n";
    const { source, result } = query(setup + site);
    const candidate = result!.candidates.find(c => c.label === "seam")!;
    const range = result!.replacementRange;
    const inserted = source.slice(0, range.from) + candidate.sourceText + source.slice(range.to);
    expect(inserted).toBe(setup + site.replace("|", "seam"));
    const compiled = compile(inserted);
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    if (site.startsWith("line") || site.startsWith("extract")) {
      expect([...compiled.sourceLexicalNamespace!.layerMembershipsByStatementIndex.values()].some(m => m.layerIdentity === candidate.identity && m.layerName === "seam")).toBe(true);
    }
  });

  it.each([line, "extract E in |(source: Base, parts: [p: start..end])",
    "extract E(source: Base, parts: [p in |: start..end])", "svg S(layers: [|])"])(
    "filters prefixes and replaces the full token without touching syntax: %s", site => {
      const { source, result } = query(layers + site.replace("|", "se|am"));
      expect(result?.candidates.map(c => c.label)).toEqual(["seam"]);
      expect(source.slice(result!.replacementRange.from, result!.replacementRange.to)).toBe("seam");
      const range = result!.replacementRange;
      expect(source.slice(0, range.from) + "seam" + source.slice(range.to)).toBe(layers + site.replace("|", "seam"));
    });

  it("uses nearest Layer identities and forward declarations without cross-namespace shadowing", () => {
    const root = "nui 1\nlayer root\nlayer same\nlayer blocked\n";
    const grouped = root + "group G {\n const blocked: number = 1\n layer same\n group Inner {\n" + line + "\n layer future\n }\n layer local\n}\nmodule Hidden() {\n layer private\n}";
    const { compiled, result } = query(grouped);
    expect(result?.candidates.map(c => c.label)).toEqual(["default", "future", "same", "local", "root", "blocked"]);
    expect(result?.candidates.find(c => c.label === "same")?.identity).toBe(
      compiled.sourceLexicalNamespace!.layerDeclarations.filter(d => d.name === "same")[1]!.statementId);
    expect(names(root + line + "\ngroup G {\n layer local\n}\nmodule M() {\n layer private\n}"))
      .toEqual(["default", "root", "same", "blocked"]);
  });

  it("closes outer scopes at each Module boundary, including unfinished declarations", () => {
    for (const site of [line, "line L in |"]) {
      expect(names("nui 1\nlayer outer\nmodule M() {\n layer local\n group G {\n" + site + "\n }\n}"))
        .toEqual(["default", "local"]);
      expect(names("nui 1\nlayer outer\nmodule M() {\n layer local\n module N() {\n" + site + "\n layer nested\n }\n}"))
        .toEqual(["default", "nested"]);
    }
  });

  it("excludes ambiguous, invalid-scope and non-Layer declarations", () => {
    expect(names("nui 1\nlayer duplicate\nlayer duplicate\nconst scalar: number = 1\npoint P = coordinate(x: 0, y: 0)\nstyle Ink {\n}\nmodule M() {\n}\n" + line))
      .toEqual(["default"]);
    expect(names("nui 1\nlayer hidden\ngroup G {\n layer hidden\n const hidden: number = 1\n" + line + "\n}"))
      .toEqual(["default", "hidden"]);
    expect(names("nui 1\nif (true) {\n layer invalid\n" + line + "\n}"))
      .toEqual(["default"]);
    expect(names("nui 1\nlayer default\n" + line)).toEqual(["default"]);
  });

  it("does not publish names from an uncertain scope while delimiters are edited", () => {
    for (const header of ["module M()", "group G", "}"]) {
      expect(names("nui 1\nlayer outside\n" + header + "\n" + line)).toEqual(["default"]);
    }
    const session = createNuiLanguageSession("nui 1\nlayer outside\n" + line.replace("|", ""));
    const isolated = "nui 1\nlayer outside\nmodule M() {\n" + line.replace("|", "") + "\n layer local\n}";
    session.replaceSource(isolated);
    expect(session.completion(isolated.indexOf("in ") + "in ".length)?.candidates.map(c => c.label)).toEqual(["default", "local"]);
  });

  it("projects unfinished declarations into their body rather than an adjacent namespace", () => {
    expect(names("nui 1\nlayer seam\nline Base = segment(start: (0, 0), end: (10, 0))\nextract E(source: Base, parts: [seam: start..end])\nline L in |"))
      .toEqual(["default", "seam"]);
    for (const site of [line, "line L in |"]) {
      expect(names("nui 1\nlayer seam\nif (true) {\nconst seam: number = 1\n" + site + "\n} else {\n}\n"))
        .toEqual(["default", "seam"]);
      expect(names("nui 1\nlayer seam\nif (true) {\nconst seam: number = 1\n} else {\n" + site + "\n}\n"))
        .toEqual(["default", "seam"]);
    }
  });

  it("inserts a Unicode layer name at an exact UTF-16 position", () => {
    const setup = "nui 1\n// 😀\nlayer 縫い線\nlayer 輪郭\n";
    const { source, result } = query(setup + line.replace("|", "縫い|線"));
    expect(result?.candidates.map(c => c.label)).toEqual(["縫い線"]);
    const range = result!.replacementRange;
    expect(source.slice(range.from, range.to)).toBe("縫い線");
    const inserted = source.slice(0, range.from) + result!.candidates[0]!.sourceText + source.slice(range.to);
    expect(inserted).toBe(setup + line.replace("|", "縫い線"));
    const compiled = compile(inserted);
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    expect([...compiled.sourceLexicalNamespace!.layerMembershipsByStatementIndex.values()][0]?.layerName).toBe("縫い線");
  });

  it.each(["縫い 線", "前 身頃", 'quote"slash\\', "dot.name", "colon::name", "tab\tname"])(
    "does not insert the quoted layer reference %s", name => {
      const spelling = JSON.stringify(name);
      const declaration = `nui 1\nlayer ${spelling}\n`;
      const declarationStart = declaration.indexOf(spelling);
      expect(compile(declaration).diagnostics).toContainEqual(expect.objectContaining({
        code: "quoted-identifier-not-allowed",
        physicalSpan: { sourceRevision: 1, segments: [{ from: declarationStart, to: declarationStart + spelling.length }] }
      }));
      const marked = spelling.slice(0, 2) + "|" + spelling.slice(2);
      const { source, compiled, result } = query(layers + line.replace("|", marked));
      expect(result?.category).toBe("layerReference");
      expect(result?.candidates).toEqual([]);
      const start = source.indexOf(spelling);
      expect(compiled.diagnostics).toContainEqual(expect.objectContaining({
        code: "layer-membership-invalid-reference",
        physicalSpan: { sourceRevision: 1, segments: [{ from: start, to: start + spelling.length }] }
      }));
    });

  it.each(['"縫い|', '"quote\\"|tail"', '"slash\\\\ |tail"', '"tab\\t|tail"'])(
    "never inserts a candidate for a quoted partial token %s", token => {
      const { result } = query(layers + line.replace("|", token));
      expect(result?.candidates ?? []).toEqual([]);
    });

  it("never reuses stale names or scopes across live edits, revisions and Undo/Redo", () => {
    const original = layers + line.replace("|", "");
    const edited = original.replace("layer seam", "layer renamed");
    const session = createNuiLanguageSession(original);
    for (const source of [original, edited, original, edited, edited.replace("layer renamed\n", "")]) {
      session.replaceSource(source);
      const labels = session.completion(source.lastIndexOf("in ") + "in ".length)?.candidates.map(c => c.label);
      expect(labels).toContain("outline");
      expect(labels?.includes("seam")).toBe(source.includes("layer seam"));
      expect(labels?.includes("renamed")).toBe(source.includes("layer renamed"));
    }
    const compiled = compile(original);
    for (const [text, revision] of [[edited, 1], [original, 2]] as const) {
      const result = queryDslCompletion({ source: { normalizedSource: text, sourceRevision: revision }, position: text.lastIndexOf("in ") + "in ".length,
        semantic: { sourceRevision: 1, compiled } });
      expect(result?.candidates).toEqual([]);
    }
  });

  it.each([
    "const x: number = |", "for i in | {", "point P = coordinate(x: |, y: 0)",
    'text T = label(text: "in |", anchor: (0, 0), size: 3)',
    "// line L in |", "/* line L in | */", "line L [|] = segment()"
  ])("does not classify unrelated text as a Layer site: %s", site => {
    expect(query(layers + site).result?.category).not.toBe("layerReference");
  });

  it("keeps invalid Layer paths out of geometry/Module completion lanes", () => {
    const setup = "nui 1\nmodule M() {\n point P = coordinate(x: 0, y: 0)\n  export { P: P }\n}\ninstance I = M()\n";
    for (const site of [line.replace("|", "I::|"), "svg S(layers: [I::|])", "line L in I.| = segment()"] ) {
      const { result } = query(setup + site);
      expect(result?.category).toBe("layerReference");
      expect(result?.candidates).toEqual([]);
    }
  });
});

describe("#2257 role-specific Layer completion", () => {
  const prefix = [
    "nui 1", "layer Elsewhere", "module Piece() {", "  layer Seam",
    "  line Seam = segment(start: (0, 0), end: (10, 0))", "  layer Hidden",
    "  group Inner {", "    layer Mark", "  }",
    "  export { layer publicSeam: layer Seam, publicLine: Seam }", "}",
    "group Placed {", "  instance A = Piece()", "}",
    "layout L {", "  place Placed(at: (0, 0))", "}"
  ].join("\n");

  it("offers only the current receiver's public Layer at the output member", () => {
    const { source, result } = query(prefix + "\nsvg S(layout: L, layers: [default, Placed::A.pub|licSeam], margin: 0)");
    expect(result?.category).toBe("publicLayerMember");
    expect(result?.candidates.map(row => [row.kind, row.label])).toEqual([["layer", "publicSeam"]]);
    expect(source.slice(result!.replacementRange.from, result!.replacementRange.to)).toBe("publicSeam");
    for (const member of ["pub|", "|"]) {
      const editing = query(prefix + `\nsvg S(layout: L, layers: [Placed::A.${member}], margin: 0)`);
      expect(editing.result?.category, member).toBe("publicLayerMember");
      expect(editing.result?.candidates.map(row => row.label), member).toEqual(["publicSeam"]);
      expect(editing.source.slice(editing.result!.replacementRange.from, editing.result!.replacementRange.to)).toBe(member.replace("|", ""));
    }
    const uncertain = query(prefix + "\nsvg S(layout: L, layers: [Placed::Missing.pub|], margin: 0)");
    expect(uncertain.result?.candidates).toEqual([]);
    const ordinary = query(prefix + "\nline Q = segment(start: (0,0), end: Placed::A.pub|licLine#end)");
    expect(ordinary.result?.candidates.map(row => row.label)).not.toContain("publicSeam");
  });

  it("completes the same public slot in a visibility setter, not an ordinary export", () => {
    const full = query(prefix + "\nlayer Placed::A.pub|licSeam(visible: true)");
    expect(full.result?.category).toBe("publicLayerMember");
    expect(full.result?.candidates.map(row => row.label)).toEqual(["publicSeam"]);
    expect(full.source.slice(full.result!.replacementRange.from, full.result!.replacementRange.to)).toBe("publicSeam");
    const editing = query(prefix + "\nlayer Placed::A.|(visible: true)");
    expect(editing.compiled.document).toBeNull();
    expect(editing.compiled.diagnostics.map(item => item.code)).toContain("layer-visibility-public-target-incomplete");
    expect(editing.result?.candidates.map(row => row.label)).toEqual(["publicSeam"]);
    expect(query(prefix + "\nlayer Placed::Missing.|(visible: true)").result?.candidates).toEqual([]);
    expect(query(prefix + "\nlayer Placed::A.Child.|(visible: true)").result?.category).not.toBe("publicLayerMember");
  });

  it("refuses ambiguous typed Layer terminals in the exact Module or qualified Group", () => {
    const moduleSite = prefix.replace("layer Seam, publicLine:", "layer S|eam, publicLine:");
    expect(query(moduleSite.replace("  layer Seam", "  layer Seam\n  layer Seam")).result?.candidates).toEqual([]);
    const groupSite = prefix.replace("layer Seam, publicLine:", "layer Inner::M|ark, publicLine:");
    expect(query(groupSite.replace("    layer Mark", "    layer Mark\n    layer Mark")).result?.candidates).toEqual([]);
    const differentScope = groupSite.replace("  group Inner {", "  layer Mark\n  group Inner {");
    expect(query(differentScope).result?.candidates.map(candidate => candidate.label)).toEqual(["Mark"]);
  });

  it("keeps ordinary and typed RHS namespaces separate and binds the exact Group", () => {
    const { source, result } = query(prefix.replace("layer Seam, publicLine:", "layer S|eam, publicLine:"));
    expect(result?.category).toBe("exportLayerTarget");
    expect(result?.candidates.map(row => [row.kind, row.label])).toEqual([["layer", "Seam"]]);
    expect(source.slice(result!.replacementRange.from, result!.replacementRange.to)).toBe("Seam");
    const empty = query(prefix.replace("layer Seam, publicLine:", "layer |, publicLine:"));
    expect(empty.result?.candidates.map(row => row.label)).toEqual(["Seam", "Hidden"]);
    const spaced = query(prefix.replace("layer Seam, publicLine:", "layer | , publicLine:"));
    expect(spaced.result?.category).toBe("exportLayerTarget");
    expect(spaced.result?.candidates.map(row => row.label)).toEqual(["Seam", "Hidden"]);
    const caret = spaced.source.indexOf("layer  , publicLine:") + "layer ".length;
    expect(spaced.result?.replacementRange).toEqual({ from: caret, to: caret });
    for (const retired of ["export { publicSeam: layer S|eam", "export { layer publicSeam: S|eam"]) {
      expect(query(prefix.replace("export { layer publicSeam: layer Seam", retired)).result?.category)
        .not.toBe("exportLayerTarget");
    }
    const nested = query(prefix.replace("layer Seam, publicLine:", "layer Inner::M|ark, publicLine:"));
    expect(nested.result?.candidates.map(row => row.label)).toEqual(["Mark"]);
    expect(nested.source.slice(nested.result!.replacementRange.from, nested.result!.replacementRange.to)).toBe("Mark");
    expect(query(prefix.replace("publicLine: Seam", "publicLine: S|eam")).result?.category).not.toBe("exportLayerTarget");
  });
});

it.each([false, true])("#2257 completes the same public spelling independently (Layer first=%s)", layerFirst => {
  const table = layerFirst ? "layer Common: layer Inside, Common: Inside" : "Common: Inside, layer Common: layer Inside";
  const source = [
    "nui 1", "module Piece() {", "  layer Inside", "  point Inside = coordinate(x: 7, y: 8)",
    "  export { " + table + " }", "}", "group Placed {", "  instance A = Piece()", "}",
    "layout L {", "  place Placed(at: (0, 0))", "}",
    "line Use = segment(start: (0, 0), end: Placed::A.Common)",
    "svg S(layout: L, layers: [Placed::A.Common], margin: 0)"
  ].join("\n");
  const leaf = source.indexOf(".Common") + 1;
  const output = source.lastIndexOf(".Common") + 1;
  const ordinary = query(source.slice(0, leaf + 1) + "|" + source.slice(leaf + 1));
  const layer = query(source.slice(0, output + 1) + "|" + source.slice(output + 1));
  const definition = ordinary.compiled.moduleSemanticAnalysis?.definitions.find(item => item.name === "Piece");
  if (!definition) throw new Error("missing local Piece definition");
  expect(definition.sourceExportEntries).toHaveLength(2);
  const layerSlot = definition.sourceExportEntries![layerFirst ? 0 : 1]!;
  const ordinarySlot = definition.sourceExportEntries![layerFirst ? 1 : 0]!;
  expect(ordinary.result?.replacementRange).toEqual({ from: leaf, to: leaf + 6 });
  expect(ordinary.result?.candidates).toEqual([expect.objectContaining({
    label: "Common", kind: "geometry",
    identity: "module-export-slot:" + JSON.stringify([null, definition.statementId, ordinarySlot.entryIndex])
  })]);
  expect(layer.result?.replacementRange).toEqual({ from: output, to: output + 6 });
  expect(layer.result?.candidates).toEqual([expect.objectContaining({
    label: "Common", kind: "layer",
    identity: "moduleExportSlot:" + JSON.stringify([
      null, definition.statementId, layerSlot.blockStatementId, layerSlot.entryIndex, "layer"
    ])
  })]);
});

it("#2310 offers only Boolean literals and the canonical visible binding in all Layer visibility forms", () => {
  const root = "nui 1\nconst Show: boolean = false\nconst Size: number = 20\n";
  for (const setting of ["layer Guide", "layer default", "layer A.Guide"]) {
    const lead = setting === "layer A.Guide" ? root + [
      "module M() {", "  layer Inside", "  export { layer Guide: layer Inside }", "}", "instance A = M()", ""
    ].join("\n") : root;
    const marked = lead + setting + "(visible: |)";
    const { result } = query(marked);
    expect(result?.replacementRange).toEqual({ from: marked.indexOf("|"), to: marked.indexOf("|") });
    expect(result?.candidates.map(c => c.label).sort()).toEqual(["Show", "false", "true"]);
  }
  const shadowed = root + "group G {\n  const Show: number = 0\n  const Local: boolean = true\n  layer Inner(visible: |)\n}";
  expect(names(shadowed)?.sort()).toEqual(["Local", "false", "true"]);
  const partial = root + "layer Guide(visible: Sh|ow)";
  expect(query(partial).result?.replacementRange).toEqual({ from: partial.lastIndexOf("Sh"), to: partial.indexOf("|") + 2 });
  expect(names(partial)).toEqual(["Show"]);
  expect(query(root + "layer Guide(visible: !|Show)").result?.category).not.toBe("layerVisibilityOperand");
});

it("#2310 offers Module Boolean parameters and body bindings without a root capture", () => {
  const source = [
    "nui 1", "const Global: boolean = true", "module M(gate: boolean, maybe: boolean?, size: number) {",
    "  const Local: boolean = false", "  layer Ink(visible: |)", "}"
  ].join("\n");
  const { result, source: blank } = query(source);
  expect(result?.candidates.map(candidate => candidate.label).sort()).toEqual(["Local", "false", "gate", "true"]);
  for (const candidate of result!.candidates) {
    const range = result!.replacementRange;
    const edited = blank.slice(0, range.from) + candidate.label + blank.slice(range.to);
    expect(compile(edited).diagnostics).toEqual([]);
  }
  expect(compile(source.replace("|", "maybe")).diagnostics.map(diagnostic => diagnostic.code))
    .toContain("layer-visibility-value-not-boolean");
});
