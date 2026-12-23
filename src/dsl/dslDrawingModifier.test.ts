import { describe, expect, it } from "vitest";
import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { evaluateElementsReference } from "../geometry/evaluationEngine";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { effectiveDrawingModifierResolutionsFromResult } from "../model/drawingModifierInspection";
import { compileDslDocument, modifierStylePaintRead, serializeDocumentToDsl } from "@nuinuicad/nui-language";
import { parseDsl, queryDslDefinition, queryDslFormatting, queryDslReferences } from "@nuinuicad/nui-language";

const sourceLines = (...lines: string[]) => lines.join("\n");
const errors = (source: string) => compileDslDocument(source).diagnostics.filter((item) => item.severity === "error");
const compileWithIds = (source: string) => {
  const parsed = parseDsl(source);
  const assignedStatementIds = new Map(parsed.statements.map((_, index) => [index, `statement:test:${index}`]));
  return compileDslDocument(source, { preparsed: parsed, assignedStatementIds });
};

const asLastGoodDocument = (compiled: ReturnType<typeof compileDslDocument>): LastGoodDslDocument => {
  if (!compiled.document || !compiled.statementMap || compiled.majorVersion === null) {
    throw new Error(`expected valid document: ${JSON.stringify(compiled.diagnostics)}`);
  }
  return compiled as LastGoodDslDocument;
};

// Reparsed source may allocate fresh statement IDs. Compare authored values
// separately from the exact within-document identity and winner checks.
const modifierValues = (compiled: ReturnType<typeof compileDslDocument>) =>
  compiled.document?.modifiers?.map(style => {
    const authored = { ...style };
    delete authored.sourceIdentity;
    return authored;
  });

describe("optional terminal Style comma", () => {
  it("preserves effective values at root, in a Group and in a Module", () => {
    const source = sourceLines(
      "nui 1",
      "style Ink {", "  width: 2px,", "  color: #112233", "}",
      "line Root[Ink] = segment(start: (0, 0), end: (10, 0))",
      "namespace Pieces {", "  style Ink {", "    width: 3px,", "    color: #224466", "  }",
      "  line GroupEdge[Ink] = segment(start: (0, 1), end: (10, 1))", "}",
      "module Shape() {", "  style Ink {", "    color: #335599", "  }",
      "  line ModuleEdge[Ink] = segment(start: (0, 2), end: (10, 2))", "}",
      "instance Part = Shape()"
    );
    const strokes = (text: string) => {
      const compiled = asLastGoodDocument(compileWithIds(text));
      expect(compiled.diagnostics).toEqual([]);
      const evaluation = evaluateElementsReference(compiled.document.elements, buildEvaluationOptions({
        compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex
      }));
      expect(evaluation.errors).toEqual([]);
      return ["Root", "GroupEdge", "ModuleEdge"].map(name => {
        const element = compiled.document.elements.find(candidate => candidate.name === name);
        if (!element) throw new Error(`missing line ${name}`);
        const stroke = evaluation.effectiveDrawingModifierStrokes?.get(element.id);
        return [stroke?.widthPx, stroke?.color];
      });
    };
    const optional = strokes(source);
    expect(optional).toEqual([
      [2, { kind: "fixed", hex: "#112233" }],
      [3, { kind: "fixed", hex: "#224466" }],
      [1, { kind: "fixed", hex: "#335599" }]
    ]);
    expect(strokes(source.replace(/(color: #[0-9a-f]+)$/gm, "$1,"))).toEqual(optional);
  });

  it("formats a single terminal property with trailing trivia safely", () => {
    const source = sourceLines(
      "nui 1", "style Ink {", "color: #112233   // inline", "", "/* after */", "}",
      "line Edge[Ink] = segment(start: (0, 0), end: (10, 0))"
    );
    expect(errors(source)).toEqual([]);
    const options = { tabSize: 2, insertSpaces: true };
    const edits = queryDslFormatting({ normalizedSource: source, options });
    expect(edits.length).toBeGreaterThan(0);
    const formatted = [...edits].sort((a, b) => b.range.from - a.range.from)
      .reduce((text, { range, newText }) => text.slice(0, range.from) + newText + text.slice(range.to), source);
    expect(formatted).toContain("// inline");
    expect(formatted).toContain("/* after */");
    expect(errors(formatted)).toEqual([]);
    expect(modifierValues(compileWithIds(formatted))).toEqual(modifierValues(compileWithIds(source)));
    expect(queryDslFormatting({ normalizedSource: formatted, options })).toEqual([]);
  });

  it.each([
    ["middle", ["style Ink {", "  width: 2px", "  // not terminal", "", "  color: #112233", "}"],
      ["style-property-missing-trailing-comma"]],
    ["unclosed", ["style Ink {", "  width: 2px"], ["style-property-missing-trailing-comma", "unclosed-block"]],
    ["outside Style", ["width: 2px", "}"], ["style-property-missing-trailing-comma", "style-property-outside-style"]],
    ["empty value", ["style Ink {", "  width:", "}"], ["style-property-missing-value"]],
    ["two on one line", ["style Ink {", "  width: 2px, color: #112233", "}"], ["style-property-multiple-per-line"]],
    ["unknown statement", ["style Ink {", "  width: 2px", "  bogus", "}"], ["style-property-missing-trailing-comma"]],
    ["intervening opening token", ["style Ink {", "  width: 2px", "{", "}"], ["style-property-missing-trailing-comma"]],
    ["retired override", ["style Ink {", "  for @Print {", "    width: 2px", "  }", "}"],
      ["drawing-profile-syntax-removed", "style-property-missing-trailing-comma"]]
  ] as const)("preserves rejection for %s", (_name, lines, expected) => {
    const diagnostics = parseDsl(sourceLines("nui 1", ...lines)).diagnostics;
    expect(diagnostics.map(item => item.code)).toEqual(expect.arrayContaining([...expected]));
    if (_name === "middle") {
      expect(diagnostics.filter(item => item.code === "style-property-missing-trailing-comma")
        .map(item => item.line)).toEqual([3]);
    }
  });
});

describe("nui1 drawing style source model", () => {
  it("resolves lexical Style definitions independently", () => {
    const source = sourceLines(
      "nui 1", "style Guide {", "  color: foreground,", "}",
      "namespace Front {", "  style Guide {", "    color: muted,", "    lineType: dashed,", "  }",
      "  line A[Guide] = segment(start: (0, 0), end: (100, 0))", "}",
      "namespace Back {", "  line B[Guide] = segment(start: (0, 50), end: (100, 50))",
      "  style Guide {", "    color: accent,", "    lineType: dotted,", "  }", "}",
      "line C[Guide] = segment(start: (0, 100), end: (100, 100))"
    );
    const compiled = compileWithIds(source);
    expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    const valid = asLastGoodDocument(compiled);
    const evaluation = evaluateElementsReference(valid.document.elements, buildEvaluationOptions({
      compiledDocument: valid, evaluationLimitIndex: valid.document.evaluationLimitIndex
    }));
    expect(evaluation.errors).toEqual([]);
    const resolutions = effectiveDrawingModifierResolutionsFromResult(evaluation);
    const definitions = valid.sourceLexicalNamespace?.styleDeclarations ?? [];
    expect(definitions.map(definition => definition.statement.line)).toEqual([2, 6, 14]);
    const ids = valid.document.modifiers?.map(style => style.sourceIdentity) ?? [];
    expect(ids.every(Boolean)).toBe(true);
    expect(new Set(ids).size).toBe(3);
    for (const [name, role, style, declarationSlot] of [
      ["A", "muted", "dashed", 1], ["B", "accent", "dotted", 2], ["C", "foreground", "solid", 0]
    ] as const) {
      const element = valid.document.elements.find(candidate => candidate.name === name);
      expect(element, name).toBeDefined();
      expect(evaluation.effectiveDrawingModifierStrokes?.get(element!.id)).toMatchObject({
        color: { kind: "themeRole", role }, style
      });
      expect(element!.modifierSourceIdentities).toEqual([ids[declarationSlot]]);
      expect(resolutions.get(element!.id)?.color.winner).toEqual({
        ownerElementId: element!.id, modifierName: "Guide", modifierSourceIdentity: ids[declarationSlot]
      });
    }
    expect(() => serializeDocumentToDsl(valid.document, valid.majorVersion, { preserveElementOrder: true })).toThrow("正規Source");
    const serialized = queryDslFormatting({ normalizedSource: source, options: { insertSpaces: true, tabSize: 2 } })
      .sort((a,b) => b.range.from-a.range.from).reduce((text,edit)=>text.slice(0,edit.range.from)+edit.newText+text.slice(edit.range.to), source);
    expect(serialized.match(/^style Guide/gm)).toHaveLength(1);
    expect(serialized.match(/^ {2}style Guide/gm)).toHaveLength(2);
    const reopened = asLastGoodDocument(compileDslDocument(serialized));
    const reopenedEvaluation = evaluateElementsReference(reopened.document.elements, buildEvaluationOptions({
      compiledDocument: reopened, evaluationLimitIndex: reopened.document.evaluationLimitIndex
    }));
    expect(reopened.diagnostics).toEqual([]);
    expect(reopened.document.elements.filter(element => /^[ABC]$/.test(element.name)).map(element =>
      reopenedEvaluation.effectiveDrawingModifierStrokes?.get(element.id)?.color
    )).toEqual(["muted", "accent", "foreground"].map(role => ({ kind: "themeRole", role })));
  });

  it("does not resolve document-root Style directly from a Module", () => {
    const source = sourceLines(
      "nui 1", "style Guide {", "  width: 2px,", "}", "module Shape() {",
      "  line Inside[Guide] = segment(start: (0, 0), end: (10, 0))", "}", "instance Use = Shape()"
    );
    expect(errors(source)).toEqual([expect.objectContaining({ line: 6, code: "style-reference-inaccessible" })]);
  });

  it.each([
    ["applies caller Style directly to named Module instances", ["instance Use[Mouth] = Shape()"]],
    ["applies caller Style through an explicit Group collection", ["namespace Wrapper {", "  instance Use = Shape()", "}", "group Shapes = Wrapper::*", "apply Shapes(style: Mouth)"]]
  ] as const)("%s", (_label, invocation) => {
    const source = sourceLines(
      "nui 1", "style Mouth {", "  width: 2px,", "  color: #6F2F00,", "}",
      "module Shape() {", "  line Inside = segment(start: (0, 0), end: (10, 0))", "}",
      ...invocation
    );
    const compiled = compileWithIds(source);
    expect(compiled.diagnostics).toEqual([]);
    const valid = asLastGoodDocument(compiled);
    const line = valid.document.elements.find(element => element.name === "Inside");
    expect(line).toBeDefined();
    const evaluation = evaluateElementsReference(valid.document.elements, buildEvaluationOptions({
      compiledDocument: valid, evaluationLimitIndex: valid.document.evaluationLimitIndex
    }));
    expect(evaluation.errors).toEqual([]);
    expect(evaluation.computedGeometry.get(line!.id)).toMatchObject({
      kind: "line", start: { x: 0, y: 0 }, end: { x: 10, y: 0 }
    });
    const owner = valid.document.elements.find(element => element.name === "Use")!;
    const index = valid.statements.findIndex(statement => statement.name === owner.name);
    const declaration = valid.sourceLexicalNamespace!.styleDeclarations[0]!;
    const expectedIdentity = `source-style:0:${declaration.statementId.length}:${declaration.statementId}`;
    if (invocation.length === 1) {
      expect(valid.sourceLexicalNamespace!.styleSelectorsByStatementIndex.get(index)?.[0]?.declaration?.statementId).toBe(declaration.statementId);
      expect(owner.modifierSourceIdentities).toEqual([expectedIdentity]);
    } else {
      expect([...valid.sourceLexicalNamespace!.geometrySetApplyPlans!.values()].flatMap(plan => plan.operands)
        .find(operand => operand.role === "style")?.declarationStatementId).toBe(declaration.statementId);
    }
    expect(effectiveDrawingModifierResolutionsFromResult(evaluation).get(line!.id)?.color.winner).toMatchObject({
      modifierName: "Mouth", modifierSourceIdentity: expectedIdentity
    });
    expect(evaluation.effectiveDrawingModifierStrokes?.get(line!.id)).toEqual({
      widthPx: 2, style: "solid", color: { kind: "fixed", hex: "#6f2f00" }
    });
  });

  it("applies ordered Style cascade to anonymous geometry without naming them (#1715)", () => {
    const source = sourceLines(
      "nui 1", "style Guide {", "  color: muted,", "  lineType: dashed,", "}",
      "style Weight {", "  width: 2px,", "}", "style Accent {", "  color: accent,", "}", "layer Finished",
      "line [Guide, Weight, Accent] in Finished = segment(start: (0, 0), end: (10, 0))",
      "point [Guide, Accent] = coordinate(x: 2, y: 3)",
      'text [Guide, Accent] = label(text: "note", anchor: none, size: 3)',
      "line = segment(start: (0, 1), end: (10, 1))"
    );
    const compiled = asLastGoodDocument(compileWithIds(source));
    expect(compiled.diagnostics).toEqual([]);
    const [line, dot, text, control] = compiled.document.elements;
    expect([line, dot, text, control].map(element => element.name)).toEqual(["", "", "", ""]);
    expect([line, dot, text].map(element => element.modifierNames)).toEqual([
      ["Guide", "Weight", "Accent"], ["Guide", "Accent"], ["Guide", "Accent"]
    ]);
    const evaluation = evaluateElementsReference(compiled.document.elements, buildEvaluationOptions({
      compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex
    }));
    expect(evaluation.errors).toEqual([]);
    expect(evaluation.effectiveDrawingModifierStrokes?.get(line.id)).toEqual({
      color: { kind: "themeRole", role: "accent" }, widthPx: 2, style: "dashed"
    });
    expect(evaluation.effectiveDrawingModifierStrokes?.get(control.id)).toBeUndefined();
    const serialized = serializeDocumentToDsl(compiled.document, compiled.majorVersion);
    expect(serialized).toContain("line [Guide, Weight, Accent] in Finished =");
    const reopened = asLastGoodDocument(compileDslDocument(serialized));
    expect(reopened.diagnostics).toEqual([]);
    expect(reopened.document.elements.map(element => [element.name, element.modifierNames]))
      .toEqual(compiled.document.elements.map(element => [element.name, element.modifierNames]));
  });

  it("keeps names required on exports and extract parts and rejects missing Styles", () => {
    const source = sourceLines(
      "nui 1", "style Guide {", "  width: 2px,", "}",
      "module M() {", "  export point [Guide] = coordinate(x: 2, y: 3)", "}",
      "line L = segment(start: (0, 0), end: (10, 0))",
      "extract E(source: L, parts: [[Guide]: start..end])",
      "point [Unknown] = coordinate(x: 1, y: 2)"
    );
    const parsed = parseDsl(source);
    expect(parsed.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "style-reference-name-required", line: 6 }),
      expect.objectContaining({ code: "extract-part-name-required", line: 9 })
    ]));
    expect(errors("nui 1\npoint [Unknown] = coordinate(x: 1, y: 2)"))
      .toEqual([expect.objectContaining({ message: expect.stringContaining("Unknown") })]);
  });

  it.each(['"Draft"', "'Draft'", '"Draft Line"', "'Draft Line'"])(
    "rejects quoted Style selector %s at the selector span",
    (selector) => {
      const source = sourceLines(
        "nui 1",
        "// 🧵",
        "style Draft {",
        "  width: 1px,",
        "}",
        `point A [${selector}] = coordinate(x: 0, y: 0)`
      );
      const from = source.indexOf(selector);
      expect(errors(source)).toEqual([expect.objectContaining({
        code: "quoted-identifier-not-allowed",
        physicalSpan: { segments: [{ from, to: from + selector.length }], sourceRevision: 0 }
      })]);
    }
  );

  it("reports quoted geometry and Style names at their distinct spans", () => {
    const source = 'nui 1\npoint "G" ["Draft"] = coordinate(x:0,y:0)';
    const quotedNames = ['"G"', '"Draft"'];
    const diagnostics = parseDsl(source).diagnostics.filter(item => item.severity === "error").sort((a,b) => (a.physicalSpan?.segments[0]?.from ?? 0)-(b.physicalSpan?.segments[0]?.from ?? 0));
    expect(diagnostics.map(item => [item.code, item.physicalSpan?.segments])).toEqual(quotedNames.map(name => {
      const from = source.indexOf(name);
      return ["quoted-identifier-not-allowed", [{ from, to: from + name.length }]];
    }));
  });

  it("applies bare Style selectors and preserves quoted property and label values", () => {
    const source = sourceLines(
      "nui 1",
      "style Draft {",
      "  width: 1px,",
      "}",
      "style 裁断線 {",
      "  color: #AA3366,",
      "}",
      'text T [Draft, 裁断線] = label(text: "Draft @ 裁断線", anchor: none, size: 3)'
    );
    const compiled = compileDslDocument(source);
    expect(errors(source)).toEqual([]);
    expect(modifierValues(compiled)).toEqual([
      { name: "Draft", widthPx: 1 },
      { name: "裁断線", color: { kind: "fixed", hex: "#aa3366" } }
    ]);
    expect(compiled.document?.elements).toEqual([expect.objectContaining({
      name: "T",
      text: "Draft @ 裁断線",
      modifierNames: ["Draft", "裁断線"]
    })]);
  });

  it("stores Japanese definitions and supported presentation properties", () => {
    const compiled = compileDslDocument(sourceLines(
      "nui 1",
      "style 基本線 {",
      "  lineType: solid,",
      "}",
      "style 元袖ぐり {",
      "  lineType: dashed,",
      "}",
      "style 裁断線 {",
      "  lineType: dashed,",
      "}"
    ));

    expect(errors(sourceLines(
      "nui 1",
      "style 基本線 {",
      "  lineType: solid,",
      "}",
      "style 元袖ぐり {",
      "  lineType: dashed,",
      "}",
      "style 裁断線 {",
      "  lineType: dashed,",
      "}"
    ))).toEqual([]);
    expect(modifierValues(compiled)).toEqual([
      { name: "基本線", lineType: "solid" },
      { name: "元袖ぐり", lineType: "dashed" },
      { name: "裁断線", lineType: "dashed" }
    ]);
  });

  it("preserves ordered geometry and group style references", () => {
    const source = sourceLines(
      "nui 1",
      "style 基本線 {",
      "  lineType: solid,",
      "}",
      "style 元袖ぐり {",
      "  lineType: dashed,",
      "}",
      "point A = coordinate(x: 0, y: 0)",
      "line 袖ぐりA [基本線, 元袖ぐり] = segment(start: A, end: A)",
      "line 前身頃 [元袖ぐり, 基本線] = segment(start: A, end: A)"
    );
    const parsed = parseDsl(source);
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.statements.find((statement) => statement.name === "袖ぐりA")?.modifierNames)
      .toEqual(["基本線", "元袖ぐり"]);
    expect(parsed.statements.find((statement) => statement.name === "前身頃")?.modifierNames)
      .toEqual(["元袖ぐり", "基本線"]);

    const compiled = compileDslDocument(source);
    expect(errors(source)).toEqual([]);
    expect(compiled.document?.elements.map((element) => [element.name, element.modifierNames])).toEqual([
      ["A", undefined],
      ["袖ぐりA", ["基本線", "元袖ぐり"]],
      ["前身頃", ["元袖ぐり", "基本線"]]
    ]);
    for (const [name, startLine, endLine] of [["基本線", 2, 4], ["元袖ぐり", 5, 7]] as const) {
      const declaration = compiled.sourceLexicalNamespace?.styleDeclarations.find(item => item.name === name);
      expect(declaration).toBeDefined();
      expect(compiled.statementMap?.statementRangeById.get(declaration!.statementId)?.range).toEqual({ startLine, endLine });
    }
  });

  it("diagnoses same-scope duplicates, illegal nesting, and undefined references", () => {
    const duplicate = errors(sourceLines(
      "nui 1",
      "style A {",
      "  lineType: solid,",
      "}",
      "style A {",
      "  lineType: dashed,",
      "}"
    ));
    expect(duplicate.some((item) => item.message.includes("重複"))).toBe(true);

    const nested = errors(sourceLines(
      "nui 1",
      "if (true) {",
      "  style A {",
      "    lineType: solid,",
      "  }",
      "}"
    ));
    expect(nested.some((item) => item.code === "style-declaration-invalid-scope")).toBe(true);

    const nestedModifier = errors(sourceLines(
      "nui 1",
      "style Outer {",
      "  style Inner {",
      "    lineType: solid,",
      "  }",
      "  lineType: solid,",
      "}"
    ));
    expect(nestedModifier.some((item) => item.message.includes("ネスト"))).toBe(true);

    const undefinedReference = errors(sourceLines(
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "line L [未定義] = segment(start: A, end: A)"
    ));
    expect(undefinedReference.filter((item) => item.message.includes("未定義の style"))).toHaveLength(1);
  });

  it("keeps undefined style diagnostics in Module documents", () => {
    const compiled = compileWithIds(sourceLines(
      "nui 1",
      "module M() {",
      "  point Internal = coordinate(x: 0, y: 0)",
      "}",
      "instance Use = M()",
      "point Root [未定義] = coordinate(x: 1, y: 1)"
    ));

    expect(compiled.diagnostics.filter((item) => item.message.includes("未定義の style"))).toEqual([
      expect.objectContaining({ line: 6, message: "未定義の style です: 未定義" })
    ]);
  });

  it("warns once for a valid top-level Style with no source references", () => {
    const source = sourceLines(
      "nui 1",
      "style Unused {",
      "  lineType: solid,",
      "}"
    );
    const compiled = compileDslDocument(source);
    const diagnostics = compiled.diagnostics.filter((item) => item.code === "unused-drawing-style");
    const nameStart = source.indexOf("Unused");

    expect(diagnostics).toEqual([
      expect.objectContaining({
        severity: "warning",
        code: "unused-drawing-style",
        message: "Style「Unused」はどこからも使用されていません。",
        presentation: { key: "diagnostic.unused-drawing-style", parameters: { name: "Unused" } },
        physicalSpan: expect.objectContaining({
          segments: [{ from: nameStart, to: nameStart + "Unused".length }]
        })
      })
    ]);
    expect(diagnostics).toHaveLength(1);
    expect(compiled.diagnostics.filter((item) => item.severity === "error")).toEqual([]);
    expect(compiled.document).not.toBeNull();
  });

  it("does not warn for an ordinary geometry reference", () => {
    const source = sourceLines(
      "nui 1",
      "style Used {",
      "  lineType: solid,",
      "}",
      "point A [Used] = coordinate(x: 0, y: 0)"
    );

    expect(compileDslDocument(source).diagnostics.filter((item) => item.code === "unused-drawing-style")).toEqual([]);
  });

  it("does not warn for a group reference", () => {
    const source = sourceLines(
      "nui 1",
      "style Used {",
      "  lineType: solid,",
      "}",
      "namespace G {", "  point P = coordinate(x:0,y:0)", "}", "group UsedGeometry = G::*", "apply UsedGeometry(style: Used)"
    );

    expect(compileDslDocument(source).diagnostics.filter((item) => item.code === "unused-drawing-style")).toEqual([]);
  });

  it("counts a Module-body reference without an instance or materialized occurrence", () => {
    const compiled = compileWithIds(sourceLines(
      "nui 1",
      "module M() {",
      "  style Used {",
      "    lineType: solid,",
      "  }",
      "  point Internal [Used] = coordinate(x: 0, y: 0)",
      "}"
    ));

    expect(compiled.diagnostics.filter((item) => item.code === "unused-drawing-style")).toEqual([]);
  });

  it("projects Module-aware unused style diagnostics from their final source statements", () => {
    const source = sourceLines(
      "nui 1",
      "style ActuallyUnused {",
      "  lineType: solid,",
      "}",
      "module M() {",
      "  style ModuleUsed {",
      "    lineType: solid,",
      "  }",
      "  point Internal [ModuleUsed] = coordinate(x: 0, y: 0)",
      "}"
    );
    const compiled = compileWithIds(source);
    const unusedDiagnostics = compiled.diagnostics.filter((item) => item.code === "unused-drawing-style");
    const unusedNameStart = source.indexOf("ActuallyUnused");

    expect(compiled.document).not.toBeNull();
    expect(compiled.diagnostics.filter((item) => item.severity === "error")).toEqual([]);
    expect(unusedDiagnostics).toEqual([
      expect.objectContaining({
        severity: "warning",
        code: "unused-drawing-style",
        message: "Style「ActuallyUnused」はどこからも使用されていません。",
        physicalSpan: expect.objectContaining({
          segments: [{ from: unusedNameStart, to: unusedNameStart + "ActuallyUnused".length }]
        })
      })
    ]);
    expect(unusedDiagnostics.some((item) => item.message.includes("ModuleUsed"))).toBe(false);
  });

  it("keeps an undefined reference distinct from an unrelated unused definition", () => {
    const compiled = compileDslDocument(sourceLines(
      "nui 1",
      "style A {",
      "  lineType: solid,",
      "}",
      "point Root [B] = coordinate(x: 0, y: 0)"
    ));

    expect(compiled.diagnostics.filter((item) => item.message === "未定義の style です: B")).toHaveLength(1);
    expect(compiled.diagnostics.filter((item) => item.code === "unused-drawing-style")).toEqual([
      expect.objectContaining({
        severity: "warning",
        code: "unused-drawing-style",
        message: "Style「A」はどこからも使用されていません。"
      })
    ]);
  });

  it("resolves valid style references against document-level definitions in Module documents", () => {
    const compiled = compileWithIds(sourceLines(
      "nui 1",
      "style 基本線 {",
      "  lineType: solid,",
      "}",
      "module M() {",
      "  point Internal = coordinate(x: 0, y: 0)",
      "}",
      "instance Use = M()",
      "point Root [基本線] = coordinate(x: 1, y: 1)"
    ));

    expect(compiled.moduleMaterialization).toBeDefined();
    expect(compiled.diagnostics.filter((item) => item.message.includes("未定義の style"))).toEqual([]);
  });

  it("preserves ordinary Style values through Module compilation and evaluation", () => {
    const compiled = asLastGoodDocument(compileWithIds(sourceLines(
      "nui 1",
      "module M() {",
      "  style Guide {",
      "    width: 0.5px,",
      "    lineType: dashed,",
      "    color: warning,",
      "  }",
      "  point Internal [Guide] = coordinate(x: 0, y: 0)",
      "}",
      "instance Use = M()"
    )));
    const modifier = compiled.document.modifiers?.find((candidate) => candidate.name === "Guide");
    const internal = compiled.document.elements.find((element) => element.name === "Internal");
    expect(modifier).toMatchObject({
      widthPx: 0.5,
      lineType: "dashed",
      color: { kind: "themeRole", role: "warning" }
    });
    expect(internal).toBeDefined();

    const evaluation = evaluateElementsReference(compiled.document.elements, buildEvaluationOptions({
      compiledDocument: compiled,
      evaluationLimitIndex: compiled.document.evaluationLimitIndex
    }));
    expect(evaluation.errors.filter((error) => error.elementId === internal?.id)).toEqual([]);
    expect(evaluation.computedGeometry.get(internal!.id)).toMatchObject({ kind: "point", x: 0, y: 0 });
    expect(evaluation.effectiveDrawingModifierStrokes?.get(internal!.id)).toEqual({
      widthPx: 0.5,
      style: "dashed",
      color: { kind: "themeRole", role: "warning" }
    });
  });

  it("validates style references on geometry declarations inside Module bodies", () => {
    const compiled = compileWithIds(sourceLines(
      "nui 1",
      "module M() {",
      "  style 基本線 {",
      "    lineType: solid,",
      "  }",
      "  point Valid [基本線] = coordinate(x: 0, y: 0)",
      "  point Invalid [未定義] = coordinate(x:1,y:1)",
      "}",
      "instance Use = M()"
    ));

    expect(compiled.document).toBeNull();
    expect(compiled.diagnostics.filter((item) => item.severity === "error")).toHaveLength(1);
    expect(compiled.diagnostics.filter((item) => item.message.includes("未定義の style"))).toEqual([
      expect.objectContaining({ line: 7, message: "未定義の style です: 未定義" })
    ]);
  });

  it("rejects duplicate or invalid visible, missing commas, and unknown properties", () => {
    const cases = [
      ["duplicate visible", ["visible: true,", "visible: false,"], "visible プロパティは1つだけ"],
      ["invalid visible", ["visible: maybe,"], "true / false"],
      ["missing middle comma", ["visible: false", "color: #112233,"], "末尾の「,」"],
      ["invalid color literal", ["color: red(),"], "color は foreground"]
    ] as const;
    for (const [, properties, message] of cases) {
      const source = sourceLines("nui 1", "style A {", ...properties.map((property) => `  ${property}`), "}");
      expect(errors(source).some((item) => item.message.includes(message))).toBe(true);
    }

    const onePerLine = errors(sourceLines(
      "nui 1",
      "style A {",
      "  visible: false, color: red,",
      "}"
    ));
    expect(onePerLine.some((item) => item.message.includes("1行に1つ"))).toBe(true);

    expect(errors("nui 1\nstyle A").some((item) => item.message.includes("ブロックが必要"))).toBe(true);
    expect(errors("nui 1\nstyle A (visible: false) {").some((item) => item.code === "style-invalid-name")).toBe(true);
  });

  it("compiles independent ordinary Style properties", () => {
    const source = sourceLines(
      "nui 1",
      "style Basic {",
      "  width: 1px,",
      "  lineType: solid,",
      "  color: foreground,",
      "}",
      "style Guide {",
      "  lineType: dashed,",
      "  width: 0.5px,",
      "  color: info,",
      "}",
      "style Custom {",
      "  color: #FF3355,",
      "}"
    );
    const compiled = compileDslDocument(source);
    expect(errors(source)).toEqual([]);
    expect(modifierValues(compiled)).toEqual([
      {
        name: "Basic",
        widthPx: 1,
        lineType: "solid",
        color: { kind: "themeRole", role: "foreground" }
      },
      {
        name: "Guide",
        lineType: "dashed",
        widthPx: 0.5,
        color: { kind: "themeRole", role: "info" }
      },
      {
        name: "Custom",
        color: { kind: "fixed", hex: "#ff3355" }
      }
    ]);
  });

  it("preserves explicit zero width through compilation and canonical serialization", () => {
    const source = sourceLines(
      "nui 1",
      "style FillOnly {",
      "  width: 0px,",
      "  fill: #E8A0BF,",
      "  fillOpacity: 0.5,",
      "}",
      "style DecimalZero {",
      "  width: 0.0px,",
      "}",
      "style Positive {",
      "  width: 1.25px,",
      "}"
    );
    const first = compileDslDocument(source);
    expect(first.diagnostics.filter((item) => item.severity === "error")).toEqual([]);
    expect(modifierValues(first)).toEqual([
      { name: "FillOnly", widthPx: 0, fill: { kind: "fixed", hex: "#e8a0bf" }, fillOpacity: 0.5 },
      { name: "DecimalZero", widthPx: 0 },
      { name: "Positive", widthPx: 1.25 }
    ]);
    const canonical = serializeDocumentToDsl(first.document!, first.majorVersion!);
    expect(canonical).toContain("width: 0px,");
    expect(canonical.match(/width: 0px,/g)).toHaveLength(2);
    expect(compileDslDocument(canonical).diagnostics.filter((item) => item.severity === "error")).toEqual([]);
  });

  it("accepts fill values and opacity bounds with property-wise cascade", () => {
    const source = sourceLines(
      "nui 1",
      "style Common {",
      "  fill: accent,",
      "  fillOpacity: 0.25,",
      "}",
      "style Profiled {",
      "  fill: #123456,",
      "  fillOpacity: 1,",
      "}",
      "style Clear {",
      "  fill: none,",
      "}",
      "line Outline [Common, Profiled, Clear] = polyline(points: [(0, 0), (10, 0), (0, 10)], closed: true)"
    );
    const compiled = asLastGoodDocument(compileDslDocument(source));
    const outline = compiled.document.elements.find((element) => element.name === "Outline");
    expect(outline).toBeDefined();
    expect(compiled.document.modifiers).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: "Common", fill: { kind: "themeRole", role: "accent" }, fillOpacity: 0.25 }),
      expect.objectContaining({ name: "Profiled", fill: { kind: "fixed", hex: "#123456" }, fillOpacity: 1 }),
      expect.objectContaining({ name: "Clear", fill: { kind: "none" } })
    ]));

    const evaluation = evaluateElementsReference(compiled.document.elements, buildEvaluationOptions({
      compiledDocument: compiled,
      evaluationLimitIndex: compiled.document.evaluationLimitIndex
    }));
    expect(evaluation.effectiveDrawingModifierResolutions?.get(outline!.id)).toMatchObject({
      fill: { value: { kind: "none" } },
      fillOpacity: { value: 1 }
    });
  });

  it("accepts every theme role and rejects malformed independent values", () => {
    const roles = ["foreground", "muted", "accent", "info", "warning", "error"];
    for (const role of roles) {
      expect(errors(sourceLines("nui 1", "style Fill {", "  fill: " + role + ",", "}"))).toEqual([]);
    }
    for (const [index, role] of roles.entries()) {
      const source = sourceLines("nui 1", `style M${index} {`, `  color: ${role},`, "}");
      expect(errors(source)).toEqual([]);
    }
    const invalidCases = [
      ["width: -0.1px,", "有限な非負の10進数"],
      ["width: -Infinitypx,", "有限な非負の10進数"],
      ["width: -NaNpx,", "有限な非負の10進数"],
      ["width: 0,", "有限な非負の10進数"],
      ["width: 1,", "有限な非負の10進数"],
      ["width: 1em,", "有限な非負の10進数"],
      ["width: 1e2px,", "有限な非負の10進数"],
      ["lineType: zigzag,", "solid / dashed / dotted"],
      ["color: primary(),", "foreground / muted / accent"],
      ["color: none,", "foreground / muted / accent"],
      ["color: #fff,", "#RRGGBB"],
      ["color: #gg3355,", "#RRGGBB"],
      ["fill: red(),", "fill は foreground"],
      ["fill: #fff,", "#RRGGBB"],
      ["fill: #gg3355,", "#RRGGBB"],
      ["fillOpacity: -0.1,", "0 以上 1 以下"],
      ["fillOpacity: 1.1,", "0 以上 1 以下"],
      ["fillOpacity: -Infinity,", "有限な数値"],
      ["fillOpacity: -NaN,", "有限な数値"]
    ] as const;
    for (const [property, message] of invalidCases) {
      const source = sourceLines("nui 1", "style Broken {", `  ${property}`, "}");
      expect(errors(source).some((item) => item.message.includes(message))).toBe(true);
    }
  });

  it("rejects duplicate independent properties, old stroke syntax, and empty modifiers", () => {
    const duplicate = errors(sourceLines(
      "nui 1",
      "style A {",
      "  width: 1px,",
      "  width: 2px,",
      "}"
    ));
    expect(duplicate.some((item) => item.message.includes("width プロパティは1つだけ"))).toBe(true);
    expect(errors(sourceLines("nui 1", "style Old {", "  stroke: 1px solid foreground,", "}")).some((item) => item.message.includes("未知のプロパティ"))).toBe(true);
    expect(errors(sourceLines("nui 1", "style Empty {", "}")).some((item) => item.message.includes("width / lineType / color"))).toBe(true);
  });

  it("rejects removed Drawing Profile syntax", () => {
    const legacyProfile = compileDslDocument(sourceLines("nui 1", "profile Print"));
    expect(legacyProfile.diagnostics.some((item) => item.code === "unknown-dsl-keyword")).toBe(true);
    const legacyStyle = compileDslDocument(sourceLines(
      "nui 1",
      "style Guide {",
      "  for @Print {",
      "    width: 0.5px,",
      "  }",
      "}"
    ));
    expect(legacyStyle.diagnostics.some((item) => item.code === "drawing-profile-syntax-removed")).toBe(true);
  });

  it("round-trips definitions and ordered references through canonical serialization", () => {
    const source = sourceLines(
      "nui 1",
      "style 元袖ぐり {",
      "  lineType: dashed,",
      "}",
      "style 基本線 {",
      "  lineType: solid,",
      "}",
      "point A = coordinate(x: 0, y: 0)",
      "line L [基本線, 元袖ぐり] = segment(start: A, end: A)"
    );
    const first = compileDslDocument(source);
    expect(first.document).not.toBeNull();
    const canonical = serializeDocumentToDsl(first.document!, first.majorVersion!);
    expect(canonical).toContain("style 元袖ぐり {\n  lineType: dashed,\n}");
    expect(canonical).toContain("line L [基本線, 元袖ぐり] = segment(");

    const second = compileDslDocument(canonical);
    expect(second.diagnostics.filter((item) => item.severity === "error")).toEqual([]);
    expect(modifierValues(second)).toEqual(modifierValues(first));
    expect(second.document?.elements.at(-1)?.modifierNames).toEqual(["基本線", "元袖ぐり"]);
  });

  it("serializes ordinary Style definitions without profile constructs", () => {
    const source = sourceLines(
      "nui 1",
      "style Guide {",
      "  width: 0.5px,",
      "  lineType: dashed,",
      "  color: warning,",
      "}"
    );
    const first = compileDslDocument(source);
    expect(first.document).not.toBeNull();
    const canonical = serializeDocumentToDsl(first.document!, first.majorVersion!);
    expect(canonical).toContain("style Guide {");
    expect(canonical).toContain("width: 0.5px,");
    expect(canonical).not.toContain("profile");
    expect(canonical).not.toContain("for @");
    const second = compileDslDocument(canonical);
    expect(second.diagnostics.filter((item) => item.severity === "error")).toEqual([]);
    expect(modifierValues(second)).toEqual(modifierValues(first));
  });

  it("round-trips fill and fillOpacity in canonical Style properties", () => {
    const source = sourceLines(
      "nui 1",
      "style Fill {",
      "  fill: #FF3355,",
      "  fillOpacity: 0.25,",
      "}"
    );
    const first = compileDslDocument(source);
    expect(first.document).not.toBeNull();
    const canonical = serializeDocumentToDsl(first.document!, first.majorVersion!);
    expect(canonical).toContain("fill: #ff3355,");
    expect(canonical).toContain("fillOpacity: 0.25,");

    const second = compileDslDocument(canonical);
    expect(second.diagnostics.filter((item) => item.severity === "error")).toEqual([]);
    expect(modifierValues(second)).toEqual(modifierValues(first));
  });

  it("serializes style properties in canonical order and lowercases fixed colors", () => {
    const compiled = compileDslDocument(sourceLines(
      "nui 1",
      "style Combined {",
      "  color: #FF3355,",
      "  lineType: dashed,",
      "}"
    ));
    const canonical = serializeDocumentToDsl(compiled.document!, compiled.majorVersion!);
    expect(canonical).toContain("style Combined {\n  lineType: dashed,\n  color: #ff3355,\n}");
    expect(compileDslDocument(canonical).diagnostics.filter((item) => item.severity === "error")).toEqual([]);
  });

  it("serializes a property-only style in canonical source form", () => {
    const compiled = compileDslDocument(sourceLines(
      "nui 1",
      "style Guide {",
      "  width: 1px,",
      "}"
    ));
    expect(serializeDocumentToDsl(compiled.document!, compiled.majorVersion!)).toContain(
      "style Guide {\n  width: 1px,\n}"
    );
  });

  it("keeps property-only modifiers visible while preserving their style metadata", () => {
    const compiled = compileDslDocument(sourceLines(
      "nui 1",
      "style StrokeOnly {",
      "  lineType: dashed,",
      "}",
      "point A [StrokeOnly] = coordinate(x: 0, y: 0)"
    ));
    expect(compiled.document?.elements[0]?.activity).toBe("visible");
    expect(modifierValues(compiled)).toEqual([
      {
        name: "StrokeOnly",
        lineType: "dashed"
      }
    ]);
  });

  it("rejects retired direct visible and the removed element color argument", () => {
    const stateOnly = compileDslDocument(
      "nui 1\npoint P = coordinate(x: 0, y: 0, visible: false)"
    );
    expect(stateOnly.diagnostics.filter((item) => item.severity === "error")).toEqual([expect.objectContaining({ code: "retired-activity-element-visible" })]);
    expect(stateOnly.document).toBeNull();

    const withColor = compileDslDocument(
      "nui 1\npoint P = coordinate(x: 0, y: 0, color: pattern-black)"
    );
    expect(withColor.diagnostics.filter((item) => item.severity === "error")).toEqual([
      expect.objectContaining({ message: expect.stringContaining("引数「color」") })
    ]);

    const containerColor = compileDslDocument(
      "nui 1\ngroup G (color: pattern-black) {\n}"
    );
    expect(containerColor.diagnostics.filter((item) => item.severity === "error")).toEqual(expect.arrayContaining([
      expect.objectContaining({ message: expect.stringContaining("引数「color」") })
    ]));
  });

  it("rejects the superseded modifier, state, and line-pattern syntax", () => {
    const oldKeyword = errors(sourceLines(
      "nui 1",
      "modifier Guide {",
      "  state: hidden,",
      "}"
    ));
    expect(oldKeyword.some((item) => item.code === "unknown-dsl-keyword")).toBe(true);

    const oldState = errors(sourceLines(
      "nui 1",
      "style Guide {",
      "  state: hidden,",
      "}"
    ));
    expect(oldState.some((item) => item.message.includes("未知のプロパティ"))).toBe(true);

    const oldLineType = errors(sourceLines(
      "nui 1",
      "style Guide {",
      "  style: dashed,",
      "}"
    ));
    expect(oldLineType.length).toBeGreaterThan(0);
  });

});

it("example Style references use a real document Style declaration and preserve distinct owners", () => {
  const source = sourceLines(
    "nui 1",
    "example [Guide, Wider] {",
    "  point Base = coordinate(x: 1, y: 2)",
    "  namespace Scoped {", "    point Nested[Other] = coordinate(x: 3, y: 4)", "  }",
    "}",
    "style Guide {", "  color: muted,", "  lineType: dashed,", "}",
    "style Wider {", "  width: 3px,", "}",
    "style Other {", "  color: foreground,", "}"
  );
  const compiled = asLastGoodDocument(compileWithIds(source));
  expect(compiled.diagnostics).toEqual([]);
  const index = compiled.statements.findIndex(statement => statement.kind === "example");
  const selectors = compiled.sourceLexicalNamespace!.styleSelectorsByStatementIndex.get(index)!;
  expect(selectors.map(selector => [selector.name, selector.declaration?.name])).toEqual([
    ["Guide", "Guide"], ["Wider", "Wider"]
  ]);
  const revision = compiled.spans.sourceMap.sourceRevision;
  const header = source.indexOf("[Guide") + 1;
  const declaration = source.indexOf("style Guide") + "style ".length;
  const inquiry = { source: { normalizedSource: source, sourceRevision: revision },
    semantic: { sourceRevision: revision, compiled }, position: header + 1 };
  expect(queryDslDefinition(inquiry)?.declarationRange).toEqual({ from: declaration, to: declaration + 5 });
  expect(queryDslReferences(inquiry)?.referenceRanges).toEqual([{ from: header, to: header + 5 }]);
  const evaluation = evaluateElementsReference(compiled.document.elements, buildEvaluationOptions({
    compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex
  }));
  const byName = (name: string) => compiled.document.elements.find(item => item.name === name)!;
  const all = effectiveDrawingModifierResolutionsFromResult(evaluation);
  expect(all.get(byName("Base").id)).toMatchObject({
    widthPx: { value: 3, winner: { modifierName: "Wider", ownerExampleSourceIdentity: byName("Base").exampleDrawingStyle!.sourceIdentity } },
    lineType: { value: "dashed", winner: { modifierName: "Guide" } }
  });
  expect(all.get(byName("Nested").id)?.color).toMatchObject({
    value: { kind: "themeRole", role: "foreground" }, winner: { modifierName: "Other", ownerElementId: byName("Nested").id }
  });
});


describe("#2418 dependent Style paint syntax", () => {
  it.each([
    ["color", "Edge#style#color", "Edge", "color", undefined],
    ["fill", "Part.Public#style#fill", "Part", "fill", undefined],
    ["color", '  Group::Edge[1]#style#fill ?? "#AABBCC"  ', "Group::Edge", "fill", "#aabbcc"],
    ["fill", 'Part.Public#style#fill ?? "#112233"', "Part", "fill", "#112233"]
  ])("recognizes only the authored paint selector and literal fallback: %s %s", (key, value, path, property, hex) => {
    const result = modifierStylePaintRead(key, value);
    expect(result?.reference.pathText).toBe(path);
    expect(result?.property).toBe(property);
    expect(result?.fallback?.color.hex).toBe(hex);
    if (result?.fallback) expect(value.slice(result.fallback.span.start, result.fallback.span.end)).toMatch(/^"#[0-9A-Fa-f]{6}"$/);
  });

  it.each([
    ["width", "Edge#style#color"],
    ["color", "Edge#style#fill"],
    ["color", 'Edge#style#color ?? "#112233"'],
    ["color", 'Edge#style#fill ?? "foreground"'],
    ["color", "Edge#style#fill ?? Palette"],
    ["color", 'Edge#style#fill ?? ("#112233")'],
    ["color", 'Edge#style#fill ?? "#112233" ?? "#000000"'],
    ["fill", "Edge?#style#fill"],
    ["fill", "Part?.Public#style#fill"],
    ["fill", "Edge#style#opacity"],
    ["fill", "Edge#style#fill.extra"]
  ])("rejects out-of-scope value %s %s", (key, value) => {
    expect(modifierStylePaintRead(key, value)).toBeNull();
  });
});

it.each([
  "Missing#style#color",
  'Missing#style#fill ?? "#000000"',
  "NumberValue#style#color"
])("#2418 refuses unresolved or non-drawable Style reads without falling back: %s", value => {
  const compiled = compileDslDocument([
    "nui 1", "const NumberValue: number = 1",
    "style Ink {", `  color: ${value},`, "}",
    "line Edge[Ink] = segment(start: (0, 0), end: (20, 0))"
  ].join("\n"));
  expect(compiled.diagnostics.some(item => item.severity === "error")).toBe(true);
});

describe("#2416 independent label background Style", () => {
  it("accepts literal and theme backgrounds, without changing existing color and fill", () => {
    const source = sourceLines(
      "nui 1",
      "style Painted {", "  color: #FFFFFF,", "  fill: accent,", "  background: #333333,", "}",
      "style Themed {", "  background: muted,", "}",
      "style Clear {", "  background: none,", "}",
      'text A[Painted] = label(text: "A", anchor: (0, 0), size: 4)',
      'text B[Painted, Themed] = label(text: "B", anchor: (10, 0), size: 4)',
      'text C[Painted, Clear] = label(text: "C", anchor: (20, 0), size: 4)',
      'text Plain = label(text: "D", anchor: (30, 0), size: 4)'
    );
    expect(errors(source)).toEqual([]);
    const compiled = asLastGoodDocument(compileWithIds(source));
    expect(compiled.document.modifiers).toMatchObject([
      { name: "Painted", color: { kind: "fixed", hex: "#ffffff" }, fill: { kind: "themeRole", role: "accent" },
        background: { kind: "fixed", hex: "#333333" } },
      { name: "Themed", background: { kind: "themeRole", role: "muted" } },
      { name: "Clear", background: { kind: "none" } }
    ]);
    const result = evaluateElementsReference(compiled.document.elements, buildEvaluationOptions({
      compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex
    }));
    const resolutions = effectiveDrawingModifierResolutionsFromResult(result);
    for (const [name, value, modifierName] of [
      ["A", { kind:"fixed", hex:"#333333" }, "Painted"],
      ["B", { kind:"themeRole", role:"muted" }, "Themed"],
      ["C", { kind:"none" }, "Clear"],
      ["Plain", { kind:"none" }, null]
    ] as const) {
      const element = compiled.document.elements.find(candidate => candidate.name === name)!;
      expect.soft(resolutions.get(element.id), name).toMatchObject({
        background: { value, winner: modifierName ? { modifierName, ownerElementId: element.id } : null }
      });
    }
    expect(result.errors).toEqual([]);
  });
});
