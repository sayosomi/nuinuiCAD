import { describe, expect, it } from "vitest";
import { compileDslDocument } from "@nuinuicad/nui-language";
import { queryDslCompletion } from "@nuinuicad/nui-language";
import { queryDslDefinition, queryDslReferences, queryDslSourceValueStepIntent } from "@nuinuicad/nui-language";
import { planDslRenameEditsResult } from "@nuinuicad/nui-language";
import { parseDslSnapshot } from "@nuinuicad/nui-language";
import { createModifierAuthoringIndex } from "@nuinuicad/nui-language";
import {
  parseModifierColorValue,
  parseModifierFillOpacityValue,
  parseModifierFillValue,
  parseModifierLineTypeValue,
  parseModifierVisibleValue,
  parseModifierWidthValue,
  resolveModifierValueStep
} from "@nuinuicad/nui-language";

const source = [
  "nui 1",
  'style Guide_Line {',
  "  ",
  "  width: 1.5px,",
  "  lineType: dotted,",
  "  color: accent,",
  "}",
  "point A = coordinate(x: 0, y: 0)",
  'line L [Guide_Line] = segment(start: A, end: A)'
].join("\n");

const compiled = (text = source, revision = 1) => {
  const parsed = parseDslSnapshot({ normalizedSource: text, sourceRevision: revision });
  return compileDslDocument(text, {
    preparsed: parsed,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `modifier-test:${index}`]))
  });
};

const completion = (text: string, marker: string) => queryDslCompletion({
  source: { normalizedSource: text, sourceRevision: 1 },
  position: text.indexOf(marker) + marker.length,
  semantic: { sourceRevision: 1, compiled: compiled(text) }
});

const completionAt = (text: string, position: number) => queryDslCompletion({
  source: { normalizedSource: text, sourceRevision: 1 },
  position,
  semantic: { sourceRevision: 1, compiled: compiled(text) }
});

describe("style authoring semantics", () => {
  it("attaches stable codes to producer-owned invalid modifier values", () => {
    expect(parseModifierWidthValue("0px")).toEqual({ value: 0 });
    expect(parseModifierWidthValue("0.0px")).toEqual({ value: 0 });
    expect(parseModifierWidthValue("1.5px")).toEqual({ value: 1.5 });
    for (const invalid of ["-0.1px", "Infinitypx", "NaNpx", "0", "1", "1em"]) {
      expect(parseModifierWidthValue(invalid)).toMatchObject({ code: "style-width-invalid" });
    }
    expect(parseModifierLineTypeValue("stripe")).toEqual({
      message: "style の lineType は solid / dashed / dotted のいずれかで指定してください。",
      code: "style-line-type-invalid"
    });
    expect(parseModifierVisibleValue("maybe")).toEqual({
      message: "style の visible は true / false のいずれかで指定してください。",
      code: "style-visible-invalid"
    });
    expect(parseModifierColorValue("#12")).toEqual({
      message: "style の color 固定色は #RRGGBB の形式で指定してください。",
      code: "style-color-fixed-invalid"
    });
    expect(parseModifierColorValue("brand")).toEqual({
      message: "style の color は foreground / muted / accent / info / warning / error または #RRGGBB で指定してください。",
      code: "style-color-invalid"
    });
    expect(parseModifierFillValue("brand")).toEqual({
      message: "style の fill は foreground / muted / accent / info / warning / error、#RRGGBB、または none で指定してください。",
      code: "style-fill-invalid"
    });
    expect(parseModifierFillOpacityValue("wat")).toEqual({
      message: "style の fillOpacity は有限な数値で指定してください。",
      code: "style-fill-opacity-invalid-number"
    });
    expect(parseModifierFillOpacityValue("1.1")).toEqual({
      message: "style の fillOpacity は 0 以上 1 以下で指定してください。",
      code: "style-fill-opacity-out-of-range"
    });
    expect(resolveModifierValueStep("width", "width", "1.5", 1)).toEqual({ insert: "1.6" });
    expect(resolveModifierValueStep("width", "width", "0.1", -1)).toEqual({ insert: "0" });
    expect(resolveModifierValueStep("width", "width", "0", -1)).toBeNull();
    expect(resolveModifierValueStep("width", "width", "0", 1)).toEqual({ insert: "0.1" });
    expect(resolveModifierValueStep("fillOpacity", "value", "0.5", 1)).toEqual({ insert: "0.6" });
  });

  it("keeps exact parser-owned width/unit and color sub-token spans", () => {
    const result = compiled();
    const property = result.statements.find((statement) => statement.kind === "modifierProperty" && statement.property.key === "width");
    expect(property?.kind === "modifierProperty" ? property.property.authoringTokens : []).toEqual([
      { kind: "width", span: { start: 7, end: 10 } },
      { kind: "unit", span: { start: 10, end: 12 } }
    ]);
    const color = result.statements.find((statement) => statement.kind === "modifierProperty" && statement.property.key === "color");
    expect(color?.kind === "modifierProperty" ? color.property.authoringTokens?.[0]?.kind : null).toBe("themeRole");
    expect(createModifierAuthoringIndex(result).properties.find((property) => property.key === "width")?.tokens).toEqual([
      { kind: "width", range: { from: source.indexOf("1.5px"), to: source.indexOf("1.5px") + 3 } },
      { kind: "unit", range: { from: source.indexOf("1.5px") + 3, to: source.indexOf("1.5px") + 5 } }
    ]);
  });

  it("provides style reference, partial property, and value completion from shared metadata", () => {
    const referenceSource = source.replace('Guide_Line]', 'Gui]');
    const reference = completionAt(referenceSource, referenceSource.lastIndexOf("Gui") + 3);
    expect(reference?.category).toBe("modifierReference");
    expect(reference?.candidates).toEqual(expect.arrayContaining([
      expect.objectContaining({ label: "Guide_Line", sourceText: 'Guide_Line' })
    ]));

    const propertySource = source.replace("  lineType: dotted,", "  str");
    const property = completion(propertySource, "str");
    expect(property?.category).toBe("modifierProperty");
    expect(property?.candidates.map((candidate) => candidate.label)).toContain("lineType");
    expect(property?.candidates.map((candidate) => candidate.label)).toEqual(expect.arrayContaining(["fill", "fillOpacity"]));
    expect(property?.candidates.map((candidate) => candidate.label)).not.toContain("state");

    const widthValue = completion(source.replace("width: 1.5px", "width: 0."), "width: 0.");
    expect(widthValue?.category).toBe("modifierValue");
    expect(widthValue?.candidates.map((candidate) => candidate.label)).toContain("0px");

    const valueSource = source.replace("lineType: dotted", "lineType: d");
    const value = completion(valueSource, "lineType: d");
    expect(value?.category).toBe("modifierValue");
    expect(value?.candidates.map((candidate) => candidate.label)).toEqual(["solid", "dashed", "dotted"]);

    const fillValue = completion(source.replace("  color: accent,", "  fill: a,"), "fill: a");
    expect(fillValue?.category).toBe("modifierValue");
    expect(fillValue?.candidates.map((candidate) => candidate.label)).toEqual([
      "foreground", "muted", "accent", "info", "warning", "error", "none"
    ]);
    const colorValue = completion(source.replace("  color: accent,", "  color: n"), "color: n");
    expect(colorValue?.candidates.map((candidate) => candidate.label)).not.toContain("none");

    const fillOpacityValue = completion(source.replace("  color: accent,", "  fillOpacity: 0."), "fillOpacity: 0.");
    expect(fillOpacityValue?.category).toBe("modifierValue");
    expect(fillOpacityValue?.candidates.map((candidate) => candidate.label)).toEqual(["0", "0.25", "0.5", "0.75", "1"]);

    const legacyProfileSource = source.replace("  color: accent,", "  for @Pri");
    expect(completion(legacyProfileSource, "Pri")).toBeNull();

    const fixedColor = completion(source.replace("color: accent", "color: #ff"), "#ff");
    expect(fixedColor).toBeNull();
  });

  it("navigates and renames only exact document-global style semantics", () => {
    const result = compiled();
    const reference = source.lastIndexOf('Guide_Line');
    const definition = queryDslDefinition({
      source: { normalizedSource: source, sourceRevision: 1 },
      position: reference + 2,
      semantic: { sourceRevision: 1, compiled: result }
    });
    expect(source.slice(definition!.declarationRange.from, definition!.declarationRange.to)).toBe('Guide_Line');

    const renamed = planDslRenameEditsResult({
      source: { normalizedSource: source, sourceRevision: 1 },
      semantic: { sourceRevision: 1, compiled: result }
    }, reference + 2, "Guide");
    expect(renamed.status).toBe("ok");
    expect(renamed.status === "ok" && renamed.plan.edits.map((edit) => edit.newText)).toEqual(["Guide", "Guide"]);
  });
});

describe("#2386 source-only Style selectors on geometry const", () => {
  const declarations = [
    "nui 1", "// 🧵", "style Guide {", "  width: 2px,", "}",
    "style Accent {", "  color: accent,", "}", "layer Guide"
  ];
  const withHeader = (header: string) => [...declarations, header].join("\n");

  it.each([
    ["const Anchor: point[Gu", "[Gu", "Gu"],
    ["const Anchor: point [|", "[", ""],
    ["const Anchor: point[Accent, Gu|ide] in Guide = coordinate(x: 3, y: 4)", " Gu", "Guide"],
    ["const Anchor: point[Accent,\n  Gu|ide\n] = coordinate(x: 3, y: 4)", " Gu", "Guide"]
  ])("offers canonical Style candidates inside %s", (marked, fallbackMarker, replaced) => {
    const marker = marked.indexOf("|");
    const text = withHeader(marked.replace("|", ""));
    const position = marker < 0 ? text.lastIndexOf(fallbackMarker) + fallbackMarker.length
      : text.length - marked.length + marker + 1;
    const result = completionAt(text, position);
    expect(result?.category).toBe("modifierReference");
    expect(result?.candidates.some(candidate => candidate.label === "Guide")).toBe(true);
    const range = result!.replacementRange;
    expect(text.slice(range.from, range.to)).toBe(replaced);
  });

  it.each([
    "const Anchor: point[|] = []",
    "const Anchor: point?[Gu|] = none",
    "const Anchor: point[][Gu|] = []",
    "const Anchor: number[Gu|] = 1",
    "const Anchor: point = Some[Gu|]",
    "const Anchor: point = (0, 0) // Style[Gu|]"
  ])("does not offer Style in %s", marked => {
    const text = withHeader(marked.replace("|", ""));
    const result = completionAt(text, text.length - marked.length + marked.indexOf("|") + 1);
    expect(result?.category).not.toBe("modifierReference");
  });

  it("keeps Style candidates separate from stale semantics and from the Layer suffix", () => {
    const partial = withHeader("const Anchor: point[Gu");
    const stale = queryDslCompletion({
      source: { normalizedSource: partial, sourceRevision: 2 }, position: partial.length,
      semantic: { sourceRevision: 1, compiled: compiled(partial) }
    });
    expect(stale?.candidates ?? []).toEqual([]);
    const layer = withHeader("const Anchor: point[Accent] in Gu");
    expect(completionAt(layer, layer.length)?.category).toBe("layerReference");
  });

  it("#2386 preserves Module export selectors and exact CRLF-normalized spans", () => {
    const text = [
      ...declarations,
      "module Shape() {",
      "  style Inside {", "    width: 4px,", "  }",
      "  export {", "    const Anchor: point[", "      Inside", "    ] = coordinate(x: 3, y: 4)", "  }",
      "}", "instance Use = Shape()", "line Edge = segment(start: (0, 0), end: Use.Anchor)"
    ].join("\n");
    const result = compileDslDocument(text.replaceAll("\n", "\r\n"), { sourceRevision: 1 });
    expect(result.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const anchor = result.statements.find(statement => statement.kind === "typedDeclaration" && statement.name === "Anchor");
    expect(anchor?.modifierNames).toEqual(["Inside"]);
    const selected = text.indexOf("      Inside") + 6;
    expect(anchor?.modifierNamePhysicalSpans?.[0]?.segments).toEqual([{ from: selected, to: selected + "Inside".length }]);
    const declaration = text.indexOf("style Inside") + "style ".length;
    expect(queryDslDefinition({
      source: { normalizedSource: text, sourceRevision: 1 }, position: selected + 2,
      semantic: { sourceRevision: 1, compiled: result }
    })).toEqual({
      referenceRange: { from: selected, to: selected + "Inside".length },
      declarationRange: { from: declaration, to: declaration + "Inside".length }
    });
    expect(result.document?.elements.some(element => element.name === "Anchor")).toBe(false);
    expect(result.document?.elements.find(element => element.name === "Edge")?.modifierSourceIdentities ?? []).toEqual([]);
    const inaccessible = compiled(text.replace("      Inside", "      Guide"));
    expect(inaccessible.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "style-reference-inaccessible" })
    ]));
    const unknown = compiled(text.replace("      Inside", "      Missing"));
    expect(unknown.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "undefined-drawing-style" })
    ]));
  });

  const directExportFixture = (entry: string) => [
    ...declarations,
    "module Shape() {",
    "  style Guide {", "    width: 4px,", "  }",
    "  style Inside {", "    width: 6px,", "  }",
    "  const Alias: number = 2",
    entry,
    "}"
  ].join("\n");

  it.each([
    ["  export { const Anchor: point[In|side] = coordinate(x: 3, y: 4) }", "Inside"],
    ["  export { Alias, const Anchor: point[Guide, In|side] = coordinate(x: 3, y: 4) }", "Inside"],
    ["  export {\n    const First: number = 1\n    const Anchor: point[Guide,\n      In|side\n    ] = coordinate(x: 3, y: 4)\n  }", "Inside"],
    ["  export {\n    const Anchor: point[Guide,\n      In|\n    ] = coordinate(x: 3, y: 4)\n  }", "In"],
    ["  export { const Anchor: point[Gu| }", "Gu"],
    ["  export { const Anchor: point[Guide, | ] = coordinate(x: 3, y: 4) }", ""],
    ["  export {\n    const Anchor: point[Guide,\n      |\n    ] = coordinate(x: 3, y: 4)\n  }", ""],
    ["  export {\n    const Anchor: point[Guide,\n      |\n    ]\n  }", ""]
  ])("projects direct export Style completion for %s", (entry, replaced) => {
    const marked = directExportFixture(entry);
    const position = marked.indexOf("|");
    const text = marked.replace("|", "");
    const current = compiled(text);
    const result = queryDslCompletion({
      source: { normalizedSource: text, sourceRevision: 1 }, position,
      semantic: { sourceRevision: 1, compiled: current }
    });
    const expectedStyles = current.sourceLexicalNamespace!.styleDeclarations
      .filter(style => style.name === "Inside" || style.name === "Guide" && style.statementIndex > current.statements.findIndex(statement => statement.kind === "moduleDefinition"))
      .map(style => ({ kind: "style", label: style.name, identity: style.statementId, sourceText: style.name }));
    expect(expectedStyles).toHaveLength(2);
    expect(result?.category).toBe("modifierReference");
    expect(result?.candidates).toEqual(expect.arrayContaining(expectedStyles));
    expect(result?.candidates).toHaveLength(2);
    const before = entry.slice(0, entry.indexOf("|")).match(/[a-zA-Z]+$/)?.[0]?.length ?? 0;
    expect(result?.replacementRange).toEqual({ from: position - before, to: position - before + replaced.length });
    expect(text.slice(result!.replacementRange.from, result!.replacementRange.to)).toBe(replaced);
    if (entry.includes("] =")) {
      const range = result!.replacementRange;
      const candidate = result!.candidates.find(style => style.label === "Inside")!;
      const inserted = text.slice(0, range.from) + candidate.sourceText + text.slice(range.to);
      const applied = compiled(inserted);
      expect(applied.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
      const index = applied.statements.findIndex(statement => statement.kind === "typedDeclaration" && statement.name === "Anchor");
      expect(applied.sourceLexicalNamespace?.styleSelectorsByStatementIndex.get(index)?.at(-1)).toMatchObject({
        name: "Inside", resolution: "resolved", declaration: { statementId: candidate.identity }
      });
    }
    const stale = queryDslCompletion({
      source: { normalizedSource: text, sourceRevision: 2 }, position,
      semantic: { sourceRevision: 1, compiled: current }
    });
    expect(stale?.candidates ?? []).not.toEqual(expect.arrayContaining(expectedStyles));
    expect(stale?.candidates.some(candidate => candidate.kind === "style") ?? false).toBe(false);
  });

  it.each([
    "  export {\n    const Anchor: point[Guide,\n      |\n      Inside\n    ] = coordinate(x: 3, y: 4)\n  }",
    "  export {\n    const Anchor: point[Guide,\n      |\n      Inside\n    ]\n  }"
  ])("does not insert a second Style name into an occupied continuation slot: %s", entry => {
    const marked = directExportFixture(entry);
    const position = marked.indexOf("|"), text = marked.replace("|", "");
    const current = compiled(text);
    const result = queryDslCompletion({
      source: { normalizedSource: text, sourceRevision: 1 }, position,
      semantic: { sourceRevision: 1, compiled: current }
    });
    expect(result?.candidates.filter(candidate => candidate.kind === "style") ?? []).toEqual([]);
  });

  it.each([
    "  export { const Anchor: point[|] = [] }",
    "  export { const Anchor: point?[In|side] = none }",
    "  export { const Count: number[In|side] = 1 }",
    "  export { const Anchor: point = Value[In|side] }",
    "  export { Alias: Some[In|side] }",
    "  export { const Anchor: point[Inside] in In|k = coordinate(x: 3, y: 4) }",
    "  export { const Anchor: point[Inside] = coordinate(x: 3, y: 4) // [In|side]\n  }",
    "  export {\n    const Anchor: point[Inside]\n    |\n  }",
    "  export {\n    const Anchor: point[Guide,\n      // | Inside\n      Inside\n    ]\n  }"
  ])("does not claim a direct-export selector at %s", entry => {
    const marked = directExportFixture(entry);
    const result = completionAt(marked.replace("|", ""), marked.indexOf("|"));
    expect(result?.category).not.toBe("modifierReference");
  });

  it("rejects ambiguous Style selection at the exact const token", () => {
    const text = withHeader("style Guide {\n  width: 6px,\n}\nconst Anchor: point[Guide] = coordinate(x: 3, y: 4)");
    const result = compiled(text);
    const position = text.lastIndexOf("[Guide]") + 1;
    const statementIndex = result.statements.findIndex(statement => statement.name === "Anchor");
    expect(result.diagnostics).toEqual(expect.arrayContaining([expect.objectContaining({
      code: "style-reference-ambiguous",
      physicalSpan: { sourceRevision: 1, segments: [{ from: position, to: position + "Guide".length }] }
    })]));
    expect(result.sourceLexicalNamespace?.styleSelectorsByStatementIndex.get(statementIndex)).toMatchObject([
      { name: "Guide", partIndex: null, resolution: "ambiguous", declaration: null }
    ]);
  });

  it("binds const and drawable uses to the same lexical declaration without paint leakage", () => {
    const text = [...declarations,
      "namespace Shape {",
      "  const Anchor: point[Guide, Accent] = coordinate(x: 3, y: 4)",
      "  style Guide {", "    width: 5px,", "  }",
      "  line Styled[Guide] = segment(start: (0, 0), end: Anchor)",
      "  line Plain = segment(start: (4, 1), end: Anchor)",
      "}",
      "line Root[Guide] = segment(start: (0, 2), end: (1, 3))"
    ].join("\n");
    const result = compiled(text);
    expect(result.diagnostics).toEqual([]);
    const anchor = result.statements.find(statement => statement.name === "Anchor")!;
    expect(anchor.modifierNames).toEqual(["Guide", "Accent"]);
    const ref = text.indexOf("[Guide, Accent]") + 1;
    const style = text.indexOf("  style Guide") + "  style ".length;
    const drawable = text.indexOf("Styled[Guide]") + "Styled[".length;
    const exact = (from: number) => ({ from, to: from + "Guide".length });
    const snapshot = { source: { normalizedSource: text, sourceRevision: 1 }, semantic: { sourceRevision: 1, compiled: result } };
    expect(queryDslDefinition({ ...snapshot, position: ref + 1 })).toEqual({ referenceRange: exact(ref), declarationRange: exact(style) });
    expect(queryDslReferences({ ...snapshot, position: ref + 1 })?.referenceRanges).toEqual([exact(ref), exact(drawable)]);
    const plan = planDslRenameEditsResult(snapshot, ref + 1, "Contour");
    expect(plan.status).toBe("ok");
    if (plan.status !== "ok") throw new Error(JSON.stringify(plan));
    expect(plan.plan.edits.map(({ from, to, newText }) => ({ from, to, newText })))
      .toEqual([ref, style, drawable].map(from => ({ ...exact(from), newText: "Contour" })));
    const elements = result.document!.elements;
    expect(elements.some(element => element.name === "Anchor")).toBe(false);
    expect(elements.find(element => element.name === "Plain")?.modifierSourceIdentities ?? []).toEqual([]);
  });
});

describe("#1776 lexical Style authoring", () => {
  const snapshotFor = (text: string) => ({
    source: { normalizedSource: text, sourceRevision: 1 },
    semantic: { sourceRevision: 1, compiled: compiled(text) }
  });
  const rangeAfter = (text: string, marker: string, name: string) => {
    const from = text.indexOf(marker) + marker.length;
    return { from, to: from + name.length };
  };
  const scoped = [
    "nui 1", "// 🧵 exact UTF-16 coordinates",
    "style Ink {", "  width: 1px,", "}",
    "module Shape() {", "  style Ink {", "    width: 3px,", "  }",
    "  point End[Ink] = coordinate(x: 10, y: 0)", "}",
    "point RootMark[Ink] = coordinate(x: 1, y: 1)", "namespace Front {", "  style Ink {", "    width: 2px,", "  }",
    "  instance Draw[Ink] = Shape()", "  point Surface[Ink] = coordinate(x: 0, y: 0)", "}",
    "namespace Back {", "  style Other {", "    width: 4px,", "  }",
    "  point Another[Other] = coordinate(x: 0, y: 1)", "}"
  ].join("\n");

  it("jumps, lists references and renames only the matching lexical definition", () => {
    const snapshot = snapshotFor(scoped);
    expect(snapshot.semantic.compiled.diagnostics).toEqual([]);
    const root = rangeAfter(scoped, "\nstyle ", "Ink");
    const leaf = rangeAfter(scoped, "module Shape() {\n  style ", "Ink");
    const front = rangeAfter(scoped, "namespace Front {\n  style ", "Ink");
    const header = rangeAfter(scoped, "point RootMark[", "Ink");
    const endpoint = rangeAfter(scoped, "point End[", "Ink");
    const instance = rangeAfter(scoped, "instance Draw[", "Ink");
    const surface = rangeAfter(scoped, "point Surface[", "Ink");
    for (const [ref, decl, refs] of [
      [header, root, [header]], [endpoint, leaf, [endpoint]], [instance, front, [instance, surface]]
    ] as const) {
      expect(queryDslDefinition({ ...snapshot, position: ref.from + 1 })).toEqual({ declarationRange: decl, referenceRange: ref });
      expect(queryDslReferences({ ...snapshot, position: ref.from + 1 })?.referenceRanges).toEqual(refs);
    }
    const renamed = planDslRenameEditsResult(snapshot, instance.from + 1, "Other");
    expect(renamed.status).toBe("ok");
    if (renamed.status === "ok") expect(renamed.plan.edits).toEqual(
      [front, instance, surface].map(range => ({ ...range, expectedText: "Ink", newText: "Other" }))
    );
  });

  it("rejects both ways of capture even when the candidate remains legal", () => {
    const draft = [
      "nui 1", "style A {", "  width: 1px,", "}", "style B {", "  width: 2px,", "}",
      "namespace Outer {", "  style Local {", "    width: 3px,", "  }",
      "  point One[B] = coordinate(x: 1, y: 0)",
      "  namespace Inner {", "    style Taken {", "      width: 4px,", "    }",
      "    point Two[Local] = coordinate(x: 2, y: 0)",
      "    point Three[A] = coordinate(x: 3, y: 0)", "  }", "}"
    ].join("\n");
    const snapshot = snapshotFor(draft);
    for (const name of ["B", "Taken"]) {
      const position = draft.indexOf("style Local") + "style ".length;
      expect(planDslRenameEditsResult(snapshot, position, name).status).toBe("rejected");
    }
    const position = draft.indexOf("style Local") + "style ".length;
    expect(planDslRenameEditsResult(snapshot, position, "two words").status).toBe("rejected");
  });

  it("uses the current instance header scope while a selector is unfinished", () => {
    const full = scoped.replace("  instance Draw[Ink] = Shape()",
      "  instance Draw[In] = Shape()");
    const unfinished = scoped.replace("  instance Draw[Ink] = Shape()", "  instance Draw[In");
    for (const text of [full, unfinished]) {
      const result = completion(text, "  instance Draw[In");
      expect(result?.category).toBe("modifierReference");
      const candidate = result?.candidates.find(item => item.label === "Ink");
      const expected = compiled(text).sourceLexicalNamespace?.styleDeclarations.find(item => item.statement.line === 14);
      expect(candidate).toMatchObject({ kind: "style", identity: expected?.statementId });
      expect(expected?.statementId).toBeTruthy();
      expect(result?.candidates.map(item => item.label)).not.toContain("Other");
    }
    const multiline = scoped.replace("Draw[Ink]", "Draw[\n    In,\n  ]");
    const continued = completion(multiline, "    In");
    const token = rangeAfter(multiline, "Draw[\n    ", "In");
    expect(continued?.replacementRange).toEqual(token);
    expect(continued?.candidates).toMatchObject([{ kind: "style", label: "Ink" }]);
    const stale = queryDslCompletion({
      source: { normalizedSource: full, sourceRevision: 2 },
      position: full.indexOf("Draw[In") + "Draw[In".length,
      semantic: { sourceRevision: 1, compiled: compiled(full) }
    });
    expect(stale?.candidates).toEqual([]);
  });

  it("offers exact lexical completion in empty selector gaps and whitespace-only continuation to EOF", () => {
    const prefix = [
      "nui 1", "style Ink {", "  width: 1px,", "}",
      "module Shape() {", "  point Tip = coordinate(x: 0, y: 0)", "}",
      "namespace Front {", "  style Ink {", "    width: 2px,", "  }", "  instance Use["
    ].join("\n");
    for (const suffix of ["\n  ] = Shape()\n}", "", "\n    "]) {
      const source = prefix + "\n    " + suffix;
      const caret = prefix.length + "\n    ".length;
      const result = completionAt(source, caret);
      expect(result?.category).toBe("modifierReference");
      expect(result?.replacementRange).toEqual({ from: caret, to: caret });
      const expected = compiled(source).sourceLexicalNamespace?.styleDeclarations.find(item => item.statement.line === 9);
      expect(expected).toBeDefined();
      expect(result?.candidates).toEqual([{ kind: "style", label: "Ink", sourceText: "Ink", identity: expected?.statementId }]);
    }
    const closed = prefix + "Ink] = Shape()\n    ";
    expect(completionAt(closed, closed.length)?.category).not.toBe("modifierReference");
    const comment = prefix + "\n    // leave this alone\n  ] = Shape()\n}";
    expect(completionAt(comment, comment.indexOf("leave"))?.category).not.toBe("modifierReference");
    const separate = prefix + "\n    \n  point Elsewhere = coordinate(x: 2, y: 2)";
    expect(completionAt(separate, prefix.length + 5)?.category).not.toBe("modifierReference");
  });

  it.each([
    [["  instance Use[", "    |", "    , Other] = Shape()"], "first"],
    [["  instance Use[Ink,", "    |", "    , Other,", "    Ink] = Shape()"], "middle"],
    [["  instance Use[Ink,", "    |", "    ] = Shape()"], "last"]
  ] as const)("completes a split list with existing entries (%s, %s)", (header, slot) => {
    const source = [
      "nui 1", "style RootOnly {", "  width: 1px,", "}",
      "module Shape() {", "  point Tip = coordinate(x: 0, y: 0)", "}",
      "namespace Front {", "  style Ink {", "    width: 2px,", "  }",
      "  style Other {", "    width: 3px,", "  }", ...header, "}"
    ].join("\n");
    const caret = source.indexOf("|");
    const text = source.replace("|", "");
    const result = completionAt(text, caret);
    expect(result?.category, slot).toBe("modifierReference");
    expect(result?.replacementRange).toEqual({ from: caret, to: caret });
    expect(result?.candidates.map(item => [item.label, item.identity])).toEqual(
      compiled(text).sourceLexicalNamespace?.styleDeclarations.map(item => [item.name, item.statementId])
    );
    const unrelated = text.slice(0, caret) + "\n  point Separate = coordinate(x: 0, y: 0)\n    , Other] = Shape()\n}";
    expect(completionAt(unrelated, caret)?.category).not.toBe("modifierReference");
  });

  it("does not allow a non-Style declaration to shadow Style source queries", () => {
    const text = scoped.replace("  style Ink {\n    width: 2px,\n  }", "  point Ink = coordinate(x: 2, y: 2)");
    const snapshot = snapshotFor(text);
    const ref = rangeAfter(text, "instance Draw[", "Ink");
    expect(queryDslDefinition({ ...snapshot, position: ref.from + 1 })).toEqual({
      declarationRange: rangeAfter(text, "\nstyle ", "Ink"), referenceRange: ref
    });
    expect(queryDslReferences({ ...snapshot, position: ref.from + 1 })?.referenceRanges).toEqual([
      rangeAfter(text, "point RootMark[", "Ink"), ref, rangeAfter(text, "point Surface[", "Ink")
    ]);
    expect(completion(text, "instance Draw[I")?.candidates.map(item => item.label)).toEqual(["Ink"]);

    const missing = text.replace("instance Draw[Ink]", "instance Draw[Missing]");
    const missingRef = rangeAfter(missing, "instance Draw[", "Missing");
    const unresolved = snapshotFor(missing);
    expect(queryDslDefinition({ ...unresolved, position: missingRef.from + 1 })).toBeNull();
    expect(queryDslReferences({ ...unresolved, position: missingRef.from + 1 })).toBeNull();
    expect(completion(missing, "instance Draw[Miss")?.candidates.map(item => item.label)).toEqual(["Ink"]);
  });
});

describe("#1801 Style const references", () => {
  const text = [
    "nui 1",
    'const Brand: string = "#D65A8A"',
    "const LineWidth: number = 2",
    "style Outline {",
    "  color: Brand,",
    "  width: LineWidth,",
    "}",
    "style Detail {",
    "  color: accent,",
    "  fill: Brand,",
    "  width: LineWidth,",
    "  fillOpacity: Alpha,",
    "}",
    "const Alpha: number = 0.25",
    "line Guide [Outline] = segment(start: (0, 0), end: (3, 0))",
    "line Test [Detail] = polyline(points: [(0, 0), (3, 0), (2, 2)], closed: true)"
  ].join("\n");

  it("resolves shared literals from both sides of the Style and preserves the authored reference", () => {
    for (const [revision, hex, lineWidth, alpha] of [
      [1, "#d65a8a", 2, 0.25],
      [2, "#6488c8", 0, 0.75]
    ] as const) {
      const draft = text.replace("#D65A8A", hex)
        .replace("number = 2", `number = ${lineWidth}`)
        .replace("number = 0.25", `number = ${alpha}`);
      const result = compiled(draft, revision);
      expect(result.diagnostics.filter(item => item.severity === "error")).toEqual([]);
      expect(result.document?.modifiers).toEqual([
        {
          name: "Outline",
          widthPx: lineWidth,
          color: { kind: "fixed", hex },
          sourceIdentity: expect.any(String),
          scalarSources: {
            widthPx: { name: "LineWidth", identity: expect.any(String) },
            color: { name: "Brand", identity: expect.any(String) }
          }
        },
        {
          name: "Detail", sourceIdentity: expect.any(String),
          color: { kind: "themeRole", role: "accent" },
          widthPx: lineWidth,
          fill: { kind: "fixed", hex },
          fillOpacity: alpha,
          scalarSources: {
            widthPx: { name: "LineWidth", identity: expect.any(String) },
            fill: { name: "Brand", identity: expect.any(String) },
            fillOpacity: { name: "Alpha", identity: expect.any(String) }
          }
        }
      ]);
      const [outline, detail] = result.document?.modifiers ?? [];
      expect(outline?.scalarSources?.color).toEqual(detail?.scalarSources?.fill);
      expect(outline?.scalarSources?.widthPx).toEqual(detail?.scalarSources?.widthPx);
      expect(result.statements.some(statement => statement.kind === "modifierProperty" &&
        statement.property.key === "fill" && statement.property.value === "Brand")).toBe(true);
    }
  });

  it("rejects wrong const targets at the precise property value without falling back to a Style default", () => {
    for (const [declaration, field, token, code] of [
      ["", "color", "Missing", "style-const-unresolved"],
      ["namespace G {\n  const Scoped: number = 2\n}", "width", "Scoped", "style-const-unresolved"],
      ["point Pin = coordinate(x: 0, y: 0)", "width", "Pin", "style-const-invalid-type"],
      ["const Bad: number = 2", "color", "Bad", "style-const-invalid-type"],
      ['const Bad: string = "accent"', "fill", "Bad", "style-const-invalid-color"],
      ['const Bad: string = "#123"', "color", "Bad", "style-const-invalid-color"],
      ['const Hex: string = "#114455"\nconst Bad: string = Hex', "color", "Bad", "style-const-not-literal"],
      ["const Fine: number = 2\nconst Bad: number = Fine", "width", "Bad", "style-const-not-literal"],
      ["const Bad: number = 1 + 1", "width", "Bad", "style-const-not-literal"],
      [`const Bad: number = ${"9".repeat(310)}`, "width", "Bad", "style-const-invalid-width"],
      ["const Bad: number = -1", "width", "Bad", "style-const-invalid-width"],
      ["const Bad: number = 1.25", "fillOpacity", "Bad", "style-const-invalid-fill-opacity"],
      ["", "width", "2", "style-width-invalid"]
    ] as const) {
      const draft = ["nui 1", declaration, "style Box {", `  ${field}: ${token},`, "}"].join("\n");
      const result = compiled(draft);
      const found = result.diagnostics.find(diagnostic => diagnostic.code === code);
      expect(found?.severity, draft).toBe("error");
      if (code.startsWith("style-const-")) {
        const from = draft.lastIndexOf(token);
        expect(found?.physicalSpan?.segments, draft).toEqual([{ from, to: from + token.length }]);
      }
    }
  });

  it("uses the canonical typed identity for definition, references, and rename", () => {
    const result = compiled(text);
    const position = text.lastIndexOf("Brand") + 1;
    const snapshot = {
      source: { normalizedSource: text, sourceRevision: 1 },
      semantic: { sourceRevision: 1, compiled: result }
    };
    expect(queryDslDefinition({ ...snapshot, position })?.declarationRange).toEqual({
      from: text.indexOf("Brand"), to: text.indexOf("Brand") + 5
    });
    expect(queryDslReferences({ ...snapshot, position })?.referenceRanges).toEqual(
      [...text.matchAll(/Brand/g)].slice(1).map(match => ({ from: match.index, to: match.index + 5 }))
    );
    const rename = planDslRenameEditsResult(snapshot, position, "UpdatedBrand");
    expect(rename.status, JSON.stringify(rename)).toBe("ok");
    expect(rename.status === "ok" && rename.plan.edits.map(edit => edit.newText)).toEqual([
      "UpdatedBrand", "UpdatedBrand", "UpdatedBrand"
    ]);
    expect(planDslRenameEditsResult(snapshot, position, "accent").status).toBe("rejected");
    expect(queryDslDefinition({ ...snapshot, position, source: { ...snapshot.source, sourceRevision: 2 } })).toBeNull();
  });

  it("keeps reserved Style spellings even when same-name fixed-color consts exist", () => {
    const draft = [
      "nui 1",
      'const none: string = "#112233"',
      'const accent: string = "#882211"',
      "style Swatches {",
      "  color: accent,",
      "  fill: none,",
      "}",
      "line Art [Swatches] = polyline(points: [(0, 0), (3, 0), (0, 3)], closed: true)"
    ].join("\n");
    const result = compiled(draft);
    expect(result.diagnostics.filter(item => item.severity === "error")).toEqual([]);
    expect(result.document?.modifiers).toEqual([
      { name: "Swatches", color: { kind: "themeRole", role: "accent" }, fill: { kind: "none" }, sourceIdentity: expect.any(String) }
    ]);
    for (const [field, reserved] of [["color", "accent"], ["fill", "none"]] as const) {
      const token = `${field}: ${reserved}`;
      const pos = draft.indexOf(token) + token.length - 1;
      const snapshot = {
        source: { normalizedSource: draft, sourceRevision: 1 },
        semantic: { sourceRevision: 1, compiled: result }
      };
      expect(queryDslDefinition({ ...snapshot, position: pos })).toBeNull();
      expect(queryDslReferences({ ...snapshot, position: pos })).toBeNull();
      const candidates = completion(draft, token)?.candidates ?? [];
      expect(candidates).toContainEqual(expect.objectContaining({ label: reserved, kind: "literal" }));
      expect(candidates).not.toContainEqual(expect.objectContaining({ label: reserved, kind: "binding" }));
    }
    const invalid = compiled(draft.replace("color: accent", "color: none"));
    expect(invalid.diagnostics.map(item => item.code)).toContain("style-color-invalid");
    expect(invalid.document).toBeNull();
    expect(completion(draft, "color: accent")?.candidates.some(candidate => candidate.label === "none")).toBe(false);
  });

  it("binds root Style uses to the root const, never to the shadow inside a Group", () => {
    const scoped = text + "\n" + [
      "namespace Local {",
      "  const LineWidth: number = 9",
      "  const Hidden: number = 8",
      "  point Probe = coordinate(x: LineWidth, y: Hidden)",
      "}"
    ].join("\n");
    const result = compiled(scoped);
    expect(result.diagnostics.filter(item => item.severity === "error")).toEqual([]);
    const root = scoped.indexOf("LineWidth");
    const range = (from: number) => ({ from, to: from + "LineWidth".length });
    const rootUses = [...scoped.matchAll(/width: LineWidth/g)].map(match => range(match.index + "width: ".length));
    const nested = scoped.indexOf("LineWidth", scoped.indexOf("namespace Local"));
    const innerUse = scoped.lastIndexOf("LineWidth") + 1;
    const pos = rootUses[0]!.from + 1;
    const snapshot = {
      source: { normalizedSource: scoped, sourceRevision: 1 },
      semantic: { sourceRevision: 1, compiled: result }
    };
    expect(result.document?.modifiers?.map(style => style.widthPx)).toEqual([2, 2]);
    expect(queryDslDefinition({ ...snapshot, position: pos })?.declarationRange).toEqual(range(root));
    expect(queryDslDefinition({ ...snapshot, position: innerUse })?.declarationRange).toEqual(range(nested));
    expect(queryDslReferences({ ...snapshot, position: pos })?.referenceRanges).toEqual(rootUses);
    const rename = planDslRenameEditsResult(snapshot, pos, "RootWidth");
    expect(rename.status, JSON.stringify(rename)).toBe("ok");
    if (rename.status !== "ok") throw new Error("expected root rename");
    expect(rename.plan.edits.map(({ from, to }) => ({ from, to })).sort((a, b) => a.from - b.from)).toEqual([range(root), ...rootUses]);
    const candidates = completion(scoped, "width: LineWidth")?.candidates.filter(candidate => candidate.kind === "binding") ?? [];
    expect(candidates.filter(candidate => candidate.label === "LineWidth")).toHaveLength(1);
    expect(candidates.some(candidate => candidate.label === "Hidden")).toBe(false);
    for (const token of ["width: LineWidth", "fillOpacity: Alpha"]) {
      const start = scoped.indexOf(token) + token.indexOf(": ") + 3;
      expect(queryDslSourceValueStepIntent({
        ...snapshot, selections: [{ start, end: start }], direction: 1
      })).toEqual({ kind: "none" });
    }
  });

  it("offers only compatible, reachable literal consts in exact-current Style completion", () => {
    const draft = [
      'const Hue: string = "#a53b6c"',
      'const Short: string = "#aaa"',
      'const accent: string = "#114455"',
      'const Computed: number = 1 + 2',
      'const Negative: number = -1',
      'const Thick: number = 2',
      text
    ].join("\n").replace("nui 1\n", "");
    const withVersion = "nui 1\n" + draft;
    const candidates = (marker: string) => completion(withVersion, marker)?.candidates ?? [];
    expect(candidates("color: Brand")).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "binding", label: "Brand" }),
      expect.objectContaining({ kind: "binding", label: "Hue" }),
      expect.objectContaining({ kind: "literal", label: "accent" })
    ]));
    const foundBindings = (marker: string) => candidates(marker).filter(candidate => candidate.kind === "binding").map(candidate => candidate.label);
    expect(foundBindings("color: Brand")).toEqual(expect.arrayContaining(["Brand", "Hue"]));
    for (const excluded of ["Short", "accent", "Thick"]) expect(foundBindings("color: Brand")).not.toContain(excluded);
    expect(foundBindings("width: LineWidth")).toEqual(expect.arrayContaining(["LineWidth", "Thick", "Alpha"]));
    for (const excluded of ["Computed", "Negative", "Brand"]) expect(foundBindings("width: LineWidth")).not.toContain(excluded);
    expect(foundBindings("fillOpacity: Alpha")).toEqual(["Alpha"]);
  });

});
