import { describe, expect, it } from "vitest";
import { compileDslDocument, planSourceOutputSection, queryDslFormatting, queryDslDefinition, queryDslReferenceSpellingEdits, queryDslRenameTarget, serializeDocumentToDsl } from "@nuinuicad/nui-language";
import { parseDsl } from "@nuinuicad/nui-language";
import { compileFormalOutputFor, compileFreshCanonicalText, isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { evaluateElementsReference } from "../geometry/evaluationEngine";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { buildOutputPlan } from "../output/outputCore";
import { projectCanvasLayerPresentation } from "../model/canvasLayerPresentation";
import { projectEffectiveDrawableLayers } from "../model/effectiveDrawableLayer";

const validSource = [
  "nui 1",
  "layer 完成",
  "layer 标记",
  "namespace 前身頃 {",
  "  point 基準点 = coordinate(x: 0, y: 0)",
  "  point 袖点 = coordinate(x: 20, y: 30)",
  "}",
  "namespace 後身頃 {",
  "  point 基準点 = coordinate(x: 5, y: 5)",
  "}",
  "group 前身頃集合=前身頃::*", "group 後身頃集合=後身頃::*",
  "layout 型紙 {",
  "  place 前身頃集合(origin: 前身頃::基準点, at: (0, 0), scale: 2, angle: 360, mirror: true)",
  "  place 後身頃集合(at: (10, 20))",
  "}",
  "layout 空レイアウト {",
  "}",
  "print 家庭用A4(layout: 型紙, layers: [完成, 标记], paper: a4, orientation: portrait, overlap: 10)",
  "svg 型紙SVG(layout: 型紙, layers: [完成])",
].join("\n");

const errors = (source: string) => compileDslDocument(source).diagnostics.filter((diagnostic) => diagnostic.severity === "error");

const compileWithStatementIds = (source: string) => {
  const statements = parseDsl(source).statements;
  return compileDslDocument(source, {
    assignedStatementIds: new Map(statements.map((_, index) => [index, `test:${index}`]))
  });
};

describe("SAY-63 output layers DSL v1", () => {
  it("parses and compiles layouts, placements, print outputs, and SVG outputs", () => {
    const compiled = compileDslDocument(validSource);
    expect(errors(validSource)).toEqual([]);
    expect(compiled.document?.layouts).toHaveLength(2);
    expect(compiled.document?.layouts[0].placements).toHaveLength(2);
    expect(compiled.document?.layouts[0].placements.map(placement=>placement.geometrySetTarget?.reference)).toEqual(["前身頃集合","後身頃集合"]);
    expect(compiled.document?.layouts[0].placements[0]).toMatchObject({
      origin: { kind: "point" },
      at: { x: 0, y: 0 },
      scale: 2,
      angleDeg: 0,
      mirror: true,
    });
    expect(compiled.document?.layouts[0].placements[1]).toMatchObject({
      origin: { kind: "localOrigin" },
      at: { x: 10, y: 20 },
      angleDeg: 0,
      mirror: false,
    });
    expect(compiled.document?.layouts[0].placements[1].scale).toBeUndefined();
    expect(compiled.document?.printOutputs[0]).toMatchObject({
      paper: "a4",
      orientation: "portrait",
      overlap: 10,
    });
    expect(compiled.document?.printOutputs[0]).not.toHaveProperty("margin");
    expect(compiled.document?.svgOutputs[0]).toMatchObject({ margin: 0 });
    expect(compiled.document?.printOutputs[0].layers.map(({ name, reference }) => ({ name, reference }))).toEqual([
      { name: "完成", reference: "完成" },
      { name: "标记", reference: "标记" }
    ]);
  });

  it.each([
    ["same names", "Outline", "Outline", "Outline", "Outline"],
    ["distinct names", "RootInk", "DetailInk", "RootStroke", "DetailStroke"]
  ])("#2040 selects the actual placed drawables by qualified Layer identity with %s",
    (_variant, rootLayer, detailLayer, rootStyle, detailStyle) => {
      const source = [
        "nui 1", "const Outline: number = 7", `layer ${rootLayer}`,
        `style ${rootStyle} {`, "  width: 2px,", "}",
        "namespace Panel {",
        `  line RootSeam[${rootStyle}] in ${rootLayer} = segment(start: (0, 0), end: (15, 0))`,
        "  line Background = segment(start: (0, 3), end: (15, 3))",
        "}",
        "namespace Detail {",
        `  layer ${detailLayer}`, `  style ${detailStyle} {`, "    width: 4px,", "  }",
        `  line Outline[${detailStyle}] in ${detailLayer} = segment(start: (0, 0), end: (20, 0))`,
        "}",
        "group PanelGeometry=Panel::*","group DetailGeometry=Detail::*", "layout L {", "  place PanelGeometry(at: (0, 0))", "  place DetailGeometry(at: (30, 0))", "}",
        `print P(layout: L, layers: [::${rootLayer}], paper: a4, orientation: portrait, overlap: 10)`,
        `svg S(layout: L, layers: [Detail::${detailLayer}])`
      ].join("\n");
      const result = compileFreshCanonicalText(source);
      if (result.status === "fatal") throw new Error(JSON.stringify(result.diagnostics));
      const compiled = result.doc;
      const { document, sourceLexicalNamespace: index } = compiled;
      const atLine = (line: number) => compiled.statements.findIndex(statement => statement.line === line);
      const layerAt = (line: number) => index!.layerDeclarations.find(item => item.statementIndex === atLine(line))!;
      const sourceDrawable = (line: number) => {
        const statementIndex = atLine(line);
        const id = compiled.statementMap!.elementIdByStatementIndex.get(statementIndex)!;
        const sourceStatementId = compiled.statementMap!.statementIdByStatementIndex!.get(statementIndex)!;
        return { id, sourceStatementId };
      };
      const root = sourceDrawable(8);
      const detail = sourceDrawable(16);
      const backgroundId = compiled.statementMap!.elementIdByStatementIndex.get(atLine(9))!;
      expect(document.elements.filter(element => [root.id, detail.id, backgroundId].includes(element.id))
        .map(element => element.name)).toEqual(["RootSeam", "Background", "Outline"]);
      expect(new Set([root.id, detail.id, backgroundId]).size).toBe(3);
      expect(layerAt(3).statementId).not.toBe(layerAt(12).statementId);
      const assignments = document.sourceLayerMembershipsBySourceStatementId!;
      const rootAssignment = assignments.get(root.sourceStatementId)!;
      const detailAssignment = assignments.get(detail.sourceStatementId)!;
      expect(rootAssignment).toMatchObject({ layerName: rootLayer, layerIdentity: layerAt(3).statementId, explicit: true });
      expect(detailAssignment).toMatchObject({ layerName: detailLayer, layerIdentity: layerAt(12).statementId, explicit: true });
      const effective = projectEffectiveDrawableLayers({
        elements: document.elements, assignmentByElementId: new Map([
          [root.id, rootAssignment], [detail.id, detailAssignment]
        ])
      });
      expect(effective.get(root.id)).toEqual({ layerName: rootLayer, layerIdentity: layerAt(3).statementId });
      expect(effective.get(detail.id)).toEqual({ layerName: detailLayer, layerIdentity: layerAt(12).statementId });
      expect(effective.get(backgroundId)?.layerName).toBe("default");
      const evaluation = evaluateElementsReference(document.elements, buildEvaluationOptions({
        compiledDocument: compiled, evaluationLimitIndex: document.evaluationLimitIndex
      }));
      expect(evaluation.errors).toEqual([]);
      const print = buildOutputPlan({ compiledDocument: compiled, output: document.printOutputs[0]!, evaluation });
      const svg = buildOutputPlan({ compiledDocument: compiled, output: document.svgOutputs[0]!, evaluation });
      expect(print.drawables.map(drawable => [drawable.elementId, drawable.name])).toEqual([[root.id, "RootSeam"]]);
      expect(svg.drawables.map(drawable => [drawable.elementId, drawable.name])).toEqual([[detail.id, "Outline"]]);
    }
  );

  it("accepts omitted layout parentheses and empty layouts", () => {
    const compiled = compileDslDocument([
      "nui 1",
      "layout 空レイアウト {",
      "}",
    ].join("\n"));
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(compiled.document?.layouts).toHaveLength(1);
    expect(compiled.document?.layouts[0]).toMatchObject({ name: "空レイアウト", scale: 1, placements: [] });
  });

  it("accepts place mirror false, true, and both without changing stable source identity", () => {
    const source = [
      "nui 1",
      "namespace GScope {",
      "  line L = segment(start: (0, 0), end: (10, 0))",
      "}", "group G=GScope::*",
      "layout Layout {",
      "  place G(at: (0, 0))",
      "  place G(at: (10, 0), mirror: false)",
      "  place G(at: (20, 0), mirror: true)",
      "  place G(at: (30, 0), mirror: both)",
      "}",
      "svg Preview(layout: Layout, layers: [default])"
    ].join("\n");
    const compiled = compileWithStatementIds(source);
    expect(errors(source)).toEqual([]);
    const placements = compiled.document!.layouts[0]!.placements;
    expect(placements.map(({ mirror }) => mirror)).toEqual([false, false, true, "both"]);

    expect(()=>serializeDocumentToDsl(compiled.document!,1)).toThrow(/Group集合/);
    const canonical=compileFreshCanonicalText(source);
    expect(canonical.status).toBe("valid");
    expect(canonical.sourceText).toContain("mirror: both");
    expect(canonical.doc.document.layouts[0]!.placements.map(({mirror})=>mirror)).toEqual(placements.map(({mirror})=>mirror));
  });

  it.each([
    ["true", true], ["false", false],
    ["1", true], ["0", false],
    ["yes", true], ["no", false],
    ["on", true], ["off", false],
    ["TRUE", true], ["False", false],
    ["YES", true], ["No", false],
    ["ON", true], ["Off", false]
  ] as const)("preserves existing place mirror boolean spelling %s", (value, expected) => {
    const source = [
      "nui 1",
      "group G = []",
      "layout Layout {",
      `  place G(at: (0, 0), mirror: ${value})`,
      "}",
      "svg Preview(layout: Layout, layers: [default])"
    ].join("\n");
    const compiled = compileDslDocument(source);
    expect(errors(source)).toEqual([]);
    expect(compiled.document?.layouts[0]?.placements[0]?.mirror).toBe(expected);
  });

  it("rejects unsupported place mirror strings, identifiers, expressions, and numbers", () => {
    for (const value of ['"both"', '"yes"', "bothElse", "other", "both + 0", "2"]) {
      const source = [
        "nui 1",
        "group G = []",
        "layout Layout {",
        `  place G(at: (0, 0), mirror: ${value})`,
        "}",
        "svg Preview(layout: Layout, layers: [default])"
      ].join("\n");
      const diagnostics = compileDslDocument(source).diagnostics;
      expect(diagnostics.filter(({ severity }) => severity === "error").map(({ code }) => code)).toContain("invalid-place-mirror");
    }
  });

  it("accepts the canonical pi constant in layout, placement, print, and SVG numeric fields", () => {
    const source = [
      "nui 1",
      "group G = []",
      "layout L(scale: pi) {",
      "  place G(at: (0, 0), scale: pi, angle: pi)",
      "}",
      "print P(layout: L, layers: [default], paper: a4, overlap: pi)",
      "svg S(layout: L, layers: [default], margin: pi)"
    ].join("\n");
    const compiled = compileWithStatementIds(source);
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(compiled.document?.layouts[0]).toMatchObject({ scale: { kind: "expression", expression: "pi" } });
    expect(compiled.document?.layouts[0].placements[0]).toMatchObject({
      scale: { kind: "expression", expression: "pi" },
      angleDeg: { kind: "expression", expression: "pi" }
    });
    expect(compiled.document?.printOutputs[0].overlap).toMatchObject({ kind: "expression", expression: "pi" });
    expect(compiled.document?.svgOutputs[0].margin).toMatchObject({ kind: "expression", expression: "pi" });
  });

  it("rejects the removed print margin attribute through normal DSL validation", () => {
    const compiled = compileDslDocument([
      "nui 1",
      "layout L {",
      "}",
      "print P(layout: L, layers: [default], paper: a4, margin: 10, overlap: 10)"
    ].join("\n"));
    expect(compiled.diagnostics.some((diagnostic) => diagnostic.message.includes("引数「margin」"))).toBe(true);
  });

  it("preserves the canonical Source selection instead of serializing erased namespace and set identities",()=>{
    const compiled=compileFreshCanonicalText(validSource);
    expect(compiled.status).toBe("valid");
    expect(compiled.sourceText).toBe(validSource);
    expect(()=>serializeDocumentToDsl(compiled.doc.document,1)).toThrow(/Group集合/);
    const reopened=compileFreshCanonicalText(compiled.sourceText);
    expect(reopened.status).toBe("valid");
    expect(reopened.doc.document.layouts[0]?.placements.map(p=>p.geometrySetTarget?.reference)).toEqual(["前身頃集合","後身頃集合"]);
    expect(reopened.doc.document.printOutputs[0]?.layers.map(layer=>layer.reference)).toEqual(["完成","标记"]);
  });

  it("serializes a default layout without an empty settings block", () => {
    const source = [
      "nui 1",
      "layout 型紙 {",
      "}"
    ].join("\n");
    const compiled = compileDslDocument(source);
    expect(errors(source)).toEqual([]);
    const serialized = serializeDocumentToDsl(compiled.document!, 1);
    expect(serialized).toContain("layout 型紙 {");
    expect(serialized).not.toContain("layout 型紙(");
    expect(serialized).not.toContain("scale: 1");
    expect(compileDslDocument(serialized).diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
  });

  it("rejects a drawable or pure namespace as place target, accepts independent set origins", () => {
    const forward = compileDslDocument([
      "nui 1",
      "print 出力(layout: 後出し, layers: [default], paper: a4, overlap: 0)",
      "layout 後出し {",
      "}",
    ].join("\n"));
    expect(errors(forward.sourceLines.join("\n")).some((diagnostic) => diagnostic.message.includes("後で宣言"))).toBe(false);

    const invalid = compileDslDocument([
      "nui 1",
      "namespace A {",
      "  point P = coordinate(x: 0, y: 0)",
      "}",
      "namespace B {",
      "  point Q = coordinate(x: 0, y: 0)",
      "}",
      "layout L {",
      "  place A::P(at: (0, 0))",
      "  place A(origin: B::Q, at: (0, 0))",
      "}",
    ].join("\n"));
    expect(invalid.diagnostics.filter(d=>d.severity==="error")).toHaveLength(2);
    const allowed=invalid.sourceLines.join("\n").replace("layout L {","group PlaceA=A::*\nlayout L {").replace("  place A::P(at: (0, 0))\n","").replace("place A(origin:","place PlaceA(origin:");
    expect(compileDslDocument(allowed).diagnostics).toEqual([]);
  });

  it("enforces required fields and static literal constraints", () => {
    const source = [
      "nui 1",
      "group G = []",
      "layout L(scale: 0) {",
      "  place G(at: (0, 0))",
      "}",
      "print P(layout: L, layers: [default], paper: a4, overlap: 200)",
      "svg S(layout: L, layers: [default], margin: -1)",
    ].join("\n");
    const compiled = compileDslDocument(source);
    const diagnostics = errors(source);
    expect(diagnostics.some((diagnostic) => diagnostic.message.includes("正の値"))).toBe(true);
    const overlapDiagnostic = diagnostics.find((diagnostic) => diagnostic.message.includes("overlap が大きすぎます"));
    expect(overlapDiagnostic?.message).toContain("A4 portrait では overlap を 105mm 未満にしてください。");
    const overlapFrom = source.indexOf("200");
    expect(overlapDiagnostic?.physicalSpan).toEqual({
      segments: [{ from: overlapFrom, to: overlapFrom + "200".length }],
      sourceRevision: compiled.spans.sourceMap.sourceRevision
    });
    expect(diagnostics.some((diagnostic) => diagnostic.message.includes("svg margin"))).toBe(true);
    expect(parseDsl("layout L {\n  place G()\n}").diagnostics.some((diagnostic) => diagnostic.message.includes("必須引数「at」"))).toBe(true);
  });

  it.each([
    ["layout scale", "layout L(scale: 1e999) {"],
    ["place scale", "  place G(at: (0, 0), scale: 1e999)"],
    ["place angle", "  place G(at: (0, 0), angle: 1e999)"],
  ])("rejects non-finite literal %s while keeping expressions compile-time-valid", (_label, line) => {
    const source = [
      "nui 1",
      "const finite: number = 2",
      "group G = []",
      line.startsWith("layout") ? line : "layout L {",
      line.startsWith("layout") ? "}" : line,
      line.startsWith("layout") ? "" : "}",
      "print P(layout: L, layers: [default], paper: a4, overlap: finite)",
      "svg S(layout: L, layers: [default], margin: finite)"
    ].filter((item) => item !== "").join("\n");
    const diagnostics = errors(source);
    expect(diagnostics.some((diagnostic) => diagnostic.message.includes("有限"))).toBe(true);

    const expressionSource = [
      "nui 1",
      "const finite: number = 2",
      "group G = []",
      "layout L(scale: finite) {",
      "  place G(at: (0, 0), scale: finite, angle: finite)",
      "}",
      "print P(layout: L, layers: [default], paper: a4, overlap: finite)",
      "svg S(layout: L, layers: [default], margin: finite)"
    ].join("\n");
    const expressionCompiled = compileDslDocument(expressionSource, {
      assignedStatementIds: new Map(parseDsl(expressionSource).statements.map((_, index) => [index, `test:${index}`]))
    });
    expect(expressionCompiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
  });

  it("rejects Drawing Profile syntax and nested source outputs", () => {
    expect(parseDsl("printLayout A4(output: pdf)").diagnostics.some((diagnostic) => diagnostic.severity === "error")).toBe(true);
    expect(parseDsl("activePrintLayout A4").diagnostics.some((diagnostic) => diagnostic.severity === "error")).toBe(true);
    expect(parseDsl("profile Print").diagnostics.some((diagnostic) => diagnostic.code === "unknown-dsl-keyword")).toBe(true);
    expect(parseDsl("style Seam {\n  for @Print {\n    visible: false,\n  }\n}")
      .diagnostics.some((diagnostic) => diagnostic.code === "drawing-profile-syntax-removed")).toBe(true);
    const legacyOutput = compileDslDocument([
      "nui 1", "layout L {", "}", "print P(layout: L, profile: Print, paper: a4, overlap: 0)"
    ].join("\n"));
    expect(legacyOutput.diagnostics.some((diagnostic) => diagnostic.code === "settings-unknown-argument" && diagnostic.message.includes("profile"))).toBe(true);
    const nested = parseDsl([
      "nui 1",
      "namespace G {",
      "  layout L {",
      "  }",
      "}",
    ].join("\n"));
    expect(nested.diagnostics.some((diagnostic) => diagnostic.message.includes("トップレベル"))).toBe(true);
    for (const field of ["printEnabled", "printAnchor"]) {
      const legacyGroup = parseDsl(["nui 1", `group G (${field}: true) {`, "}"].join("\n"));
      expect(legacyGroup.diagnostics.some((diagnostic) => diagnostic.message.includes(field))).toBe(true);
    }
  });

  it.each([
    ["missing", "", "settings-missing-named-argument"],
    ["empty", "layers: []", "output-layers-empty"],
    ["empty entry", "layers: [, default]", "output-layers-entry-empty"],
    ["whitespace-only list", "layers: [ ]", "output-layers-entry-empty"],
    ["comma-only list", "layers: [, ]", "output-layers-entry-empty"],
    ["empty middle entry", "layers: [default, , finished]", "output-layers-entry-empty"],
    ["consecutive final separators", "layers: [default,, ]", "output-layers-entry-empty"],
    ["marked entry", "layers: [@finished]", "output-layers-entry-malformed"],
    ["indexed entry", "layers: [default[0]]", "output-layers-entry-malformed"],
    ["unresolved entry", "layers: [missing]", "output-layer-reference-undefined"],
    ["wrong-kind entry", "layers: [L]", "output-layer-reference-not-layer"]
  ] as const)("rejects %s layer selection for both output kinds", (_label, selector, code) => {
    const selectorSuffix = selector ? `, ${selector}` : "";
    const compiled = compileDslDocument([
      "nui 1",
      "group G = []",
      "layout L {",
      "}",
      `print P(layout: L${selectorSuffix}, paper: a4, overlap: 0)`,
      `svg S(layout: L${selectorSuffix}, margin: 0)`
    ].join("\n"));
    const diagnostics = compiled.diagnostics.filter((diagnostic) => diagnostic.code === code);
    expect(diagnostics).toHaveLength(2);
    expect(new Set(diagnostics.map(diagnostic => diagnostic.line)).size).toBe(2);
  });

  it("retains source spans and declaration identity for output layer references", () => {
    const source = [
      "nui 1",
      "layer finished",
      "group G = []",
      "layout L {",
      "}",
      "print P(layout: L, layers: [finished, default], paper: a4, overlap: 0)",
      "svg S(layout: L, layers: [finished], margin: 0)"
    ].join("\n");
    const compiled = compileWithStatementIds(source);
    const selected = compiled.document!.printOutputs[0].layers;
    const finished = compiled.document!.sourceLayerDeclarations!.find((layer) => layer.name === "finished")!;

    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(selected[0]).toMatchObject({ identity: finished.identity, name: "finished", reference: "finished" });
    expect(source.slice(selected[0].sourceSpan.start, selected[0].sourceSpan.end)).toBe("finished");
    expect(selected[1]).toMatchObject({ identity: "source-layer:builtin:default", name: "default", scopeId: "builtin" });
    const serialized = serializeDocumentToDsl(compiled.document!, 1);
    expect(serialized).toContain("layers: [finished, default]");
    const reopened = compileDslDocument(serialized);
    expect(reopened.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(reopened.document?.printOutputs[0].layers.map(({ name }) => name)).toEqual(["finished", "default"]);
  });

  it("#2040 resolves ordinary prefixes and exact Layer terminals independently", () => {
    const compiled = compileWithStatementIds([
      "nui 1",
      "style Detail {",
      "  width: 2px,",
      "}",
      "layer Outline",
      "point Outline = coordinate(x: 1, y: 2)",
      "namespace Detail {",
      "  layer Outline",
      "  point Outline in Outline = coordinate(x: 3, y: 4)",
      "}",
      "layout L {",
      "}",
      "print Paper(layout: L, layers: [::Outline], paper: a4, overlap: 0)",
      "svg Vector(layout: L, layers: [Detail::Outline], margin: 0)"
    ].join("\n"));
    expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    const document = compiled.document!;
    const declarations = document.sourceLayerDeclarations!.filter(layer => layer.name === "Outline");
    expect(declarations).toHaveLength(2);
    const [root, nested] = declarations;
    expect(root.identity).not.toEqual(nested.identity);
    expect(document.printOutputs[0].layers).toEqual([
      expect.objectContaining({ identity: root.identity, reference: "::Outline" })
    ]);
    expect(document.svgOutputs[0].layers).toEqual([
      expect.objectContaining({ identity: nested.identity, reference: "Detail::Outline" })
    ]);
  });

  it("#2121 D1 proves ordered output IDs, selected Layer identities and repeated placement owners", () => {
    const lines = [
      "nui 1", "layer Outline", "point Outline = coordinate(x: 1, y: 2)",
      "namespace Detail {", "  layer Outline", "  point Origin = coordinate(x: 3, y: 4)", "}",
      "group DetailGeometry=Detail::*","layout L {", "  place DetailGeometry(at: (1, 2))",
      "  place ::DetailGeometry(origin: Detail::Origin, at: (4, 6))", "}",
      "print P(layout: L, layers: [::Outline, Detail::Outline, default], paper: a4, overlap: 0)",
      "svg V(layout: L, layers: [Detail::Outline], margin: 0)",
      "print Q(layout: L, layers: [Outline], paper: a4, overlap: 0)",
      "svg W(layout: L, layers: [Outline], margin: 0)",
    ];
    const source = lines.join("\n");
    const base = compileWithStatementIds(source);
    const rewrite = compileWithStatementIds(source.replace("layers: [::Outline, Detail::Outline, default]",
      "layers: [Outline, ::Detail::Outline, default]"));
    for (const compiled of [base, rewrite]) {
      expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
      const doc = compiled.document!;
      const map = compiled.statementMap!;
      expect(doc.printOutputs.map(output => [output.id, map.statementIndexByStatementId?.get(output.id)]))
        .toEqual([["test:12", 12], ["test:14", 14]]);
      expect(doc.svgOutputs.map(output => [output.id, map.statementIndexByStatementId?.get(output.id)]))
        .toEqual([["test:13", 13], ["test:15", 15]]);
      expect(map.byKey.get("print:test:12")?.statementIndex).toBe(12);
      expect(doc.printOutputs[0]!.layers.map(layer => layer.identity))
        .toEqual(["test:1", "test:4", "source-layer:builtin:default"]);
      expect(doc.svgOutputs[0]!.layers[0]?.identity).toBe("test:4");
      expect(doc.layouts[0]?.placements.map(placement => [placement.id, placement.geometrySetTarget?.statementId, placement.origin?.kind]))
        .toEqual([["test:9", "test:7", "localOrigin"], ["test:10", "test:7", "point"]]);
    }
    const invalid = compileWithStatementIds(source.replace("place DetailGeometry(", "place Missing("));
    expect(invalid.diagnostics).toContainEqual(expect.objectContaining({ severity: "error" }));
    // Missing first authored placement is not the source identity of the next
    // valid placement, whether or not an errored document facade is retained.
    expect(invalid.document?.layouts[0]?.placements[0]?.id).not.toBe("test:8");
    const refs = base.document!.printOutputs[0]!.layers;
    expect(refs.map(ref => source.slice(ref.sourceSpan.start, ref.sourceSpan.end)))
      .toEqual(["::Outline", "Detail::Outline", "default"]);
  });

  it("#2121 D1 rewrites only the selected ordinary Layer path and preserves canonical output identities", () => {
    const source = [
      "nui 1", "layer Outline", "namespace Detail {", "  layer Outline", "}", "layout L {", "}",
      "print Other(layout: L, layers: [Outline], paper: a4, overlap: 0)",
      "svg V(layout: L, layers: [::Outline, Detail::Outline, default], margin: 0) // keep",
      "print Last(layout: L, layers: [::Detail::Outline], paper: a4, overlap: 0)"
    ].join("\n");
    const compiled = compileWithStatementIds(source);
    const snapshot = { normalizedSource: source, sourceRevision: compiled.spans.sourceMap.sourceRevision };
    const outputIndex = source.indexOf("svg V");
    const root = source.indexOf("::Outline", outputIndex);
    const detail = source.indexOf("Detail::Outline", outputIndex);
    const builtin = source.indexOf("default", outputIndex);
    const finalPrint = source.lastIndexOf("::Detail::Outline");
    const query = (caret: number) => queryDslReferenceSpellingEdits(snapshot, compiled, caret);
    const edits = [
      [query(root + "::Outline".length).shorten, root, "::Outline", "Outline"],
      [query(detail + 1).expand, detail, "Detail::Outline", "::Detail::Outline"],
      [query(finalPrint + 2).shorten, finalPrint, "::Detail::Outline", "Detail::Outline"]
    ] as const;
    const projection = (doc: NonNullable<typeof compiled.document>) => [...doc.printOutputs, ...doc.svgOutputs]
      .map(output => [output.id, output.layoutId, output.layers.map(layer => layer.identity)]);
    expect(query(detail + 1).shorten).toBeUndefined(); // Bare Outline is a different Layer.
    expect(query(builtin + 2)).toEqual({});
    expect(query(source.indexOf(" // keep") + 4)).toEqual({});
    expect(queryDslReferenceSpellingEdits({ ...snapshot, sourceRevision: snapshot.sourceRevision + 1 }, compiled, detail)).toEqual({});
    for (const [edit, offset, expectedText, newText] of edits) {
      expect(edit).toEqual({ from: offset, to: offset + expectedText.length, expectedText, newText });
      const after = source.slice(0, edit!.from) + edit!.newText + source.slice(edit!.to);
      const verified = compileWithStatementIds(after);
      expect(verified.diagnostics.filter(d => d.severity === "error")).toEqual([]);
      expect(projection(verified.document!)).toEqual(projection(compiled.document!));
      expect(after).toContain("margin: 0) // keep");
    }
  });

  it("#2121 D1 preserves output layout and the selected placement's group or explicit origin", () => {
    const source = [
      "nui 1", "point Origin = coordinate(x: 99, y: 99)",
      "namespace Detail {", "  point Origin = coordinate(x: 3, y: 4)", "}",
      "group DetailGeometry=Detail::*","layout L {", "  place DetailGeometry(at: (1, 2))",
      "  place ::DetailGeometry(origin: Detail::Origin, at: (4, 6)) // preserve",
      "  place DetailGeometry(at: (7, 8))", "}",
      "svg V(layout: L, layers: [default], margin: 0)"
    ].join("\n");
    const base = compileWithStatementIds(source);
    expect(base.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const snapshot = { normalizedSource: source, sourceRevision: base.spans.sourceMap.sourceRevision };
    const originPoint = source.indexOf("Detail::Origin");
    const projection = (doc: NonNullable<typeof base.document>) => ({
      svg: doc.svgOutputs.map(output => [output.id, output.layoutId, output.layers.map(layer => layer.identity)]),
      places: doc.layouts.map(layout => [layout.id, layout.placements.map(({ id, geometrySetTarget, origin }) => [id, geometrySetTarget?.statementId, origin])]),
    });
    for (const [anchor, token, direction, replacement] of [
      ["place DetailGeometry", "DetailGeometry", "expand", "::DetailGeometry"],
      ["place ::DetailGeometry", "::DetailGeometry", "shorten", "DetailGeometry"],
      ["origin: Detail::Origin", "Detail::Origin", "expand", "::Detail::Origin"],
      ["layout: L,", "L", "expand", "::L"]
    ] as const) {
      const from = source.indexOf(anchor) + anchor.indexOf(token);
      const edit = queryDslReferenceSpellingEdits(snapshot, base, from + token.length)[direction];
      expect(edit).toEqual({ from, to: from + token.length, expectedText: token, newText: replacement });
      const after = source.slice(0, edit!.from) + edit!.newText + source.slice(edit!.to);
      const compiled = compileWithStatementIds(after);
      expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
      expect(projection(compiled.document!)).toEqual(projection(base.document!));
      expect(after).toContain("at: (4, 6)) // preserve");
    }
    expect(queryDslReferenceSpellingEdits(snapshot, base, originPoint).shorten).toBeUndefined();
    expect(queryDslReferenceSpellingEdits(snapshot, base, source.indexOf("at: (7, 8)") + 5)).toEqual({});
    const brokenSource = source.replace("place DetailGeometry(", "place Missing(");
    const broken = compileWithStatementIds(brokenSource);
    expect(broken.diagnostics.some(d => d.severity === "error")).toBe(true);
    expect(queryDslReferenceSpellingEdits(
      { normalizedSource: brokenSource, sourceRevision: broken.spans.sourceMap.sourceRevision },
      broken, brokenSource.indexOf("Missing") + 2
    )).toEqual({});
  });

  it("resolves qualified nested placement targets and origins for both output kinds", () => {
    const compiled = compileWithStatementIds([
      "nui 1",
      "namespace Outer {",
      "  namespace Inner {",
      "    point Origin = coordinate(x: 0, y: 0)",
      "  }", "group InnerGeometry=Inner::*",
      "}",
      "layout L {",
      "  place Outer::InnerGeometry(origin: Outer::Inner::Origin, at: (1, 2))",
      "}",
      "print Paper(layout: L, layers: [default], paper: a4, overlap: 0)",
      "svg Vector(layout: L, layers: [default], margin: 0)"
    ].join("\n"));
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(compiled.document?.layouts[0].placements[0].origin).toMatchObject({ kind: "point" });
    expect(compiled.document?.printOutputs[0].layoutId).toBe(compiled.document?.layouts[0].id);
    expect(compiled.document?.svgOutputs[0].layoutId).toBe(compiled.document?.layouts[0].id);
  });

  it("reports undefined, forward, and wrong-kind layout references", () => {
    const undefinedReferences = compileWithStatementIds([
      "nui 1",
      "namespace G {",
      "  point Origin = coordinate(x: 0, y: 0)",
      "}",
      "layout L {",
      "  place missingGroup(origin: missingOrigin, at: (0, 0))",
      "}",
      "print Paper(layout: missingLayout, layers: [default], paper: a4, overlap: 0)",
      "svg Vector(layout: missingLayout, layers: [default], margin: 0)"
    ].join("\n"));
    expect(undefinedReferences.diagnostics.filter((diagnostic) => diagnostic.message.includes("未定義の参照"))).not.toHaveLength(0);

    const forward = compileWithStatementIds([
      "nui 1",
      "print Paper(layout: Later, layers: [default], paper: a4, overlap: 0)",
      "layout Later {",
      "}"
    ].join("\n"));
    expect(forward.diagnostics.some((diagnostic) => diagnostic.message.includes("後で宣言"))).toBe(false);

    const wrongKind = compileWithStatementIds([
      "nui 1",
      "group G = []",
      "namespace H {",
      "}",
      "layout L {",
      "  place G(origin: H, at: (0, 0))",
      "}",
      "print Paper(layout: G, layers: [L], paper: a4, overlap: 0)"
    ].join("\n"));
    expect(wrongKind.diagnostics.some((diagnostic) => diagnostic.message.includes("layout ではありません"))).toBe(true);
    expect(wrongKind.diagnostics.some((diagnostic) => diagnostic.code === "output-layer-reference-not-layer")).toBe(true);
    expect(wrongKind.diagnostics.some((diagnostic) => diagnostic.message.includes("点ではありません"))).toBe(true);
  });

  it("accepts typed numeric references in layout, place, print, and SVG fields", () => {
    const compiled = compileWithStatementIds([
      "nui 1",
      "const n: number = 2",
      "group G = []",
      "layout L(scale: n) {",
      "  place G(at: (0, 0), scale: n, angle: n)",
      "}",
      "print Paper(layout: L, layers: [default], paper: a4, overlap: n)",
      "svg Vector(layout: L, layers: [default], margin: n)"
    ].join("\n"));
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(compiled.document?.layouts[0].scale).toMatchObject({ kind: "expression" });
    expect(compiled.document?.layouts[0].placements[0].scale).toMatchObject({ kind: "expression" });
    expect(compiled.document?.svgOutputs[0].margin).toMatchObject({ kind: "expression" });
  });

  it.each([
    ["undefined", "missing", "numeric-binding-unresolved"],
    ["forward", "later", "numeric-binding-unresolved"],
    ["wrong type", "text", "numeric-binding-type-mismatch"]
  ] as const)("rejects %s typed numeric references", (_label, reference, code) => {
    const declarations = reference === "later"
      ? ["const later: number = 2"]
      : reference === "text"
        ? ["const text: string = \"not a number\""]
        : [];
    const layoutBeforeDeclaration = reference === "later" ? [
      `layout L(scale: ${reference}) {`,
      `  place G(at: (0, 0), scale: ${reference}, angle: ${reference})`,
      "}"
    ] : [
      `layout L(scale: ${reference}) {`,
      `  place G(at: (0, 0), scale: ${reference}, angle: ${reference})`,
      "}"
    ];
    const lines = [
      "nui 1",
      ...(reference === "later" ? [] : declarations),
      "group G = []",
      ...layoutBeforeDeclaration,
      `print Paper(layout: L, layers: [default], paper: a4, overlap: ${reference})`,
      `svg Vector(layout: L, layers: [default], margin: ${reference})`,
      ...(reference === "later" ? declarations : [])
    ];
    const compiled = compileWithStatementIds(lines.join("\n"));
    const matchingDiagnostics = compiled.diagnostics.filter((diagnostic) => diagnostic.code === code);
    if (reference === "later") {
      expect(matchingDiagnostics).toEqual([]);
    } else {
      expect(matchingDiagnostics.length).toBeGreaterThan(0);
    }
  });

  it("keeps default and inherited placement values in the source model while preserving explicit overrides and identities", () => {
    const source = [
      "nui 1",
      "group G = []",
      "layout L {",
      "  place G(at: (0, 0))",
      "  place G(at: (10, 0), scale: 2)",
      "}"
    ].join("\n");
    const parsed = parseDsl(source);
    const compiled = compileWithStatementIds(source);
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const layout = compiled.document!.layouts[0];
    const placeIndexes = parsed.statements.flatMap((statement, index) => statement.kind === "place" ? [index] : []);
    expect(layout.scale).toBe(1);
    expect(layout.placements.map((placement) => placement.scale)).toEqual([undefined, 2]);
    expect(layout.placements.map((placement) => placement.id)).toEqual(placeIndexes.map((index) => `test:${index}`));
    expect(layout.placements.map((placement) => placement.at.x)).toEqual([0, 10]);
  });
});

describe("#2257 public Module Layer output selection", () => {
  const source = [
    "nui 1", "layer Seam",
    "module Piece() {", "  layer Seam", "  layer Draft",
    "  line Outline = segment(start: (0, 0), end: (20, 0))",
    "  line Stitch in Seam = segment(start: (0, 5), end: (20, 5))",
    "  line Helper in Draft = segment(start: (0, 400), end: (20, 400))",
    "  export { layer seam: layer Seam, outline: Outline }", "}",
    "namespace Left {", "  instance A = Piece()",
    "  line Caller in Seam = segment(start: (0, 420), end: (20, 420))", "}",
    "namespace Right {", "  instance B = Piece()", "}",
    "group LeftGeometry=Left::*","group RightGeometry=Right::*","layout L {", "  place LeftGeometry(at: (10, 10))", "  place RightGeometry(at: (260, 40))", "}",
    "svg SA(layout: L, layers: [Left::A.seam], margin: 0)",
    "svg SB(layout: L, layers: [Right::B.seam], margin: 0)",
    "svg SAB(layout: L, layers: [Left::A.seam, Right::B.seam], margin: 0)",
    "print PA(layout: L, layers: [Left::A.seam], paper: a4, orientation: portrait, overlap: 10)",
    "print PB(layout: L, layers: [Right::B.seam], paper: a4, orientation: portrait, overlap: 10)",
    "print PAB(layout: L, layers: [Left::A.seam, Right::B.seam], paper: a4, orientation: portrait, overlap: 10)"
  ].join("\n");

  it("keeps instance-specific Layer proofs and filters before geometry bounds and pagination", () => {
    const result = compileFreshCanonicalText(source);
    expect(result.diagnostics).toEqual([]);
    if (result.status !== "valid") throw new Error("expected exact local output fixture");
    const doc = result.doc, document = doc.document;
    const map = doc.statementMap!;
    const ids = (kind: string, name: string) => map.statementIdByStatementIndex!.get(
      doc.statements.findIndex(row => row.kind === kind && row.name === name)
    );
    const layerIndex = doc.statements.findIndex(row => row.kind === "layerDeclaration" && row.name === "Seam" && row.enclosing !== null);
    const layerId = map.statementIdByStatementIndex!.get(layerIndex);
    expect(layerId).toBeTruthy();
    const a = ids("moduleInstance", "A"), b = ids("moduleInstance", "B");
    expect(a).toBeTruthy();
    expect(b).not.toBe(a);
    const selectors = document.svgOutputs[2]!.layers;
    expect(selectors.map(layer => layer.publicLayer)).toEqual([a, b].map(instanceId => ({
      receiverStatementId: instanceId, instancePath: [instanceId], moduleStatementId: ids("moduleDefinition", "Piece"),
      slotBlockStatementId: map.statementIdByStatementIndex!.get(doc.statements.findIndex(row => row.kind === "moduleExportBlock")),
      slotEntryIndex: 0, slotName: "seam", layerStatementId: layerId
    })));
    expect(selectors[0]!.identity).not.toBe(selectors[1]!.identity);
    const evalOptions = buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex: doc.document.evaluationLimitIndex });
    const evaluation = evaluateElementsReference(document.elements, evalOptions);
    expect(evaluation.errors).toEqual([]);
    const targetIds = [a,b].map(instanceId => [...doc.moduleMaterialization!.originByRuntimeElementId].find(
      ([, origin]) => origin.kind === "moduleBody" && origin.instancePath[0] === instanceId &&
        doc.statements[origin.sourceStatementIndex]?.name === "Stitch"
    )?.[0]);
    expect(new Set(targetIds).size).toBe(2);
    expect(targetIds.every(Boolean)).toBe(true);
    for (const outputs of [document.svgOutputs, document.printOutputs]) {
      for (const [i, expected] of [[0], [1], [0, 1]].entries()) {
        const plan = buildOutputPlan({ compiledDocument: doc, output: outputs[i]!, evaluation });
        expect(plan.drawables.map(item => item.elementId)).toEqual(expected.map(index => targetIds[index]));
        expect(plan.drawables).toMatchObject(expected.map(index => ({
          name: "Stitch", kind: "line",
          start: index === 0 ? { x: 10, y: 15 } : { x: 260, y: 45 },
          end: index === 0 ? { x: 30, y: 15 } : { x: 280, y: 45 }
        })));
        if (plan.print) expect(plan.print.pages).toHaveLength(i === 0 ? 1 : 2);
      }
    }
    const selected = selectors[0]!;
    if (!selected.publicLayer) throw Error("expected a public Layer reference");
    const forged = { ...document.svgOutputs[0]!, layers: [{
      ...selected, publicLayer: { ...selected.publicLayer, instancePath: [b!] }
    }] };
    expect(() => buildOutputPlan({ compiledDocument: doc, output: forged, evaluation }))
      .toThrow("unresolved public ownership");
  });

  it.each([["no final comma", ""], ["tight", ","], ["space", ", "], ["multiline", ",\n  "]] as const)(
    "#2819 preserves print and SVG layer selection with %s",
    (_case, ending) => {
      const selected = "default, Seam, all Draft, Left::A.seam";
      const compile = (suffix: string) => {
        const text = source.replaceAll("[Left::A.seam, Right::B.seam]", `[${selected}${suffix}]`);
        const compiled = compileWithStatementIds(text);
        expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
        if (!isLastGoodDslDocument(compiled)) throw new Error("expected a valid output-layer fixture");
        const document = compiled.document;
        const evaluation = evaluateElementsReference(document.elements, buildEvaluationOptions({
          compiledDocument: compiled, evaluationLimitIndex: document.evaluationLimitIndex
        }));
        expect(evaluation.errors).toEqual([]);
        return [document.printOutputs[2]!, document.svgOutputs[2]!].map(output => {
          const references = output.layers.map(layer => text.slice(layer.sourceSpan.start, layer.sourceSpan.end));
          expect(references).toEqual(["default", "Seam", "all Draft", "Left::A.seam"]);
          expect(output.layers.at(-1)?.publicLayer).toMatchObject({ slotName: "seam" });
          const plan = buildOutputPlan({ compiledDocument: compiled, output, evaluation });
          expect(plan.drawables.map(item => item.name).sort()).toEqual(["Caller", "Helper", "Helper", "Outline", "Outline", "Stitch"]);
          return { layers: output.layers.map(layer => ({ ...layer, sourceSpan: undefined })), plan };
        });
      };
      expect(compile(ending)).toEqual(compile(""));
    }
  );

  it("#2310 keeps Canvas visibility out of the formal output plans", () => {
    const result = compileFreshCanonicalText(source);
    expect(result.diagnostics).toEqual([]);
    if (result.status !== "valid") throw new Error("expected a valid visibility and output fixture");
    const doc = result.doc;
    const evaluation = evaluateElementsReference(doc.document.elements, buildEvaluationOptions({
      compiledDocument: doc, evaluationLimitIndex: doc.document.evaluationLimitIndex
    }));
    expect(evaluation.errors).toEqual([]);
    const args={compiledDocument:doc,moduleMaterialization:doc.moduleMaterialization,elements:doc.document.elements,evaluation,sourceVisibility:true};
    const first=projectCanvasLayerPresentation(args);
    const layer=first.layers.find(row=>row.name==="Seam")!;
    const hidden=projectCanvasLayerPresentation({...args,viewOverrides:new Map([[layer.id,{rowId:layer.id,sourceVisible:true,visible:false}]])});
    expect(hidden.hiddenLayerIds.has(layer.id)).toBe(true);
    for (const output of [doc.document.svgOutputs[2]!, doc.document.printOutputs[2]!]) {
      const plan = buildOutputPlan({ compiledDocument: doc, output, evaluation });
      expect(plan.drawables).toHaveLength(2);
      expect(plan.drawables).toMatchObject([
        { name: "Stitch", kind: "line", start: { x: 10, y: 15 }, end: { x: 30, y: 15 } },
        { name: "Stitch", kind: "line", start: { x: 260, y: 45 }, end: { x: 280, y: 45 } }
      ]);
      if (plan.print) expect(plan.print.pages).toHaveLength(2);
    }
  });

  it("does not substitute the same Layer in another placed instance for an empty selection", () => {
    const result = compileFreshCanonicalText(source.replace("  place RightGeometry(at: (260, 40))\n", ""));
    expect(result.diagnostics).toEqual([]);
    if (result.status !== "valid") throw new Error("expected a valid selector with no matching placement");
    const doc = result.doc;
    const evaluation = evaluateElementsReference(doc.document.elements, buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex: doc.document.evaluationLimitIndex }));
    const plan = buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[1]!, evaluation });
    expect(plan.empty).toBe(true);
    expect(plan.drawables).toEqual([]);
  });

  it.each([
    ["Left::A.draft", "output-layer-reference-undefined"],
    ["Left::A.outline", "output-layer-reference-undefined"],
    ["Left::A?.seam", "output-layers-entry-malformed"],
    ["Left::A.seam#x", "output-layers-entry-malformed"],
    ["Left::A.seam[0]", "output-layers-entry-malformed"],
    ["Left::A.seam, Left::A.seam", "output-layers-duplicate-reference"],
    ["Left::A.seam, ::Left::A.seam", "output-layers-duplicate-reference"]
  ] as const)("rejects %s with an exact authored selector diagnostic", (replacement, code) => {
    const candidate = source.replace("layers: [Left::A.seam]", "layers: [" + replacement + "]");
    const result = compileFreshCanonicalText(candidate);
    expect(result.status).toBe("fatal");
    const line = candidate.split("\n").find(line => line.startsWith("svg SA("))!;
    const token = replacement.split(", ").at(-1)!;
    const from = candidate.indexOf(line) + line.lastIndexOf(token);
    expect(result.diagnostics.filter(row => row.severity === "error").map(row => [row.code, row.physicalSpan?.segments]))
      .toEqual([[code, [{ from, to: from + token.length }]]]);
  });
});

it("#2257 round-trips generated source without collapsing the receiver and public name into one token", () => {
  const saved = [
    "nui 1", "module 型紙() {", "  layer 内側",
    "  line 縫い in 内側 = segment(start: (0, 5), end: (20, 5))",
    "  export { layer 公開: layer 内側 }", "}",
    "namespace 前 {", "  instance 部品 = 型紙()", "}",
    "group 前集合=前::*","layout L {", "  place 前集合(at: (10, 10))", "}",
    'svg S(layout: L, layers: [default, ::前::部品.公開], margin: 0)'
  ];
  const quoted = saved.join("\r\n").replace("::前::部品.公開", '"前"::"部品".公開');
  expect(compileFreshCanonicalText(quoted).diagnostics.filter(row => row.severity === "error").map(row => row.code))
    .toEqual(["output-layers-entry-malformed"]);
  const original = compileFreshCanonicalText(saved.join("\r\n"));
  expect(original.diagnostics).toEqual([]);
  if (original.status !== "valid") throw new Error("expected admissible qualified selector");
  expect(()=>planSourceOutputSection(original.doc.document,true)).toThrow(/Group集合/);
  const normalized=saved.join("\n");
  const edits=queryDslFormatting({normalizedSource:normalized,options:{tabSize:2,insertSpaces:true}});
  const formatted=[...edits].sort((a,b)=>b.range.from-a.range.from).reduce((text,edit)=>text.slice(0,edit.range.from)+edit.newText+text.slice(edit.range.to),normalized);
  expect(formatted).toContain("::前::部品.公開");
  const candidate=compileFreshCanonicalText(formatted);
  expect(candidate.diagnostics).toEqual([]);
  if (candidate.status !== "valid") throw new Error("expected valid projected source");
  const actual = candidate.doc.document.svgOutputs[0]!.layers;
  const prefix = candidate.doc.statements.findIndex(row => row.name === "部品");
  const layerIndex = candidate.doc.statements.findIndex(row => row.kind === "layerDeclaration" && row.name === "内側");
  const ids = candidate.doc.statementMap!.statementIdByStatementIndex!;
  expect(actual).toMatchObject([
    { name: "default", reference: "default" },
    { name: "内側", reference: "::前::部品.公開", publicLayer: {
      slotName: "公開", instancePath: [ids.get(prefix)], layerStatementId: ids.get(layerIndex)
    } }
  ]);
});

describe("#2768 formal by-name layer selectors", () => {
  const sourceFor = (layers: string) => [
    "nui 1", "layer all", "layer 色", "namespace G {",
    "  line DefaultInk = segment(start: (1, 5), end: (6, 5))",
    "  line NamedAll in all = segment(start: (1, 10), end: (6, 10))",
    "  line NamedInk in 色 = segment(start: (1, 15), end: (6, 15))", "}",
    "group GGeometry=G::*","layout Sheet {", "  place GGeometry(at: (0, 0))", "}",
    `svg Vector(layout: Sheet, layers: [${layers}], margin: 0)`,
    `print Paper(layout: Sheet, layers: [${layers}], paper: a4, overlap: 0)`
  ].join("\n");

  it.each([
    ["all", ["NamedAll"]], ["default", ["DefaultInk"]], ["all default", ["DefaultInk"]],
    ["all    色, 色, all default", ["DefaultInk", "NamedInk"]], ["all missing", []]
  ] as const)("plans %s for both formal formats and round-trips the authored selector kind", (layers, names) => {
    const source = sourceFor(layers);
    const compiled = compileFreshCanonicalText(source);
    expect(compiled.diagnostics).toEqual([]);
    if (compiled.status !== "valid") throw Error("expected a valid formal document");
    const doc = compiled.doc;
    const evaluation = evaluateElementsReference(doc.document.elements, buildEvaluationOptions({
      compiledDocument: doc, evaluationLimitIndex: undefined
    }));
    for (const output of [...doc.document.svgOutputs, ...doc.document.printOutputs]) {
      const plan = buildOutputPlan({ compiledDocument: doc, output, evaluation });
      expect(plan.drawables.map(drawable => drawable.name)).toEqual(names);
      expect(plan.empty).toBe(names.length === 0);
      for (const selector of output.layers) {
        if (selector.kind === "allByName") {
          expect(source.slice(selector.sourceSpan.start, selector.sourceSpan.end)).toMatch(/^all\s+/u);
          const forged = { ...output, layers: [{ ...selector, name: "all" }] };
          expect(() => buildOutputPlan({ compiledDocument: doc, output: forged, evaluation })).toThrow(/by-name layer selector/);
        }
      }
    }
    expect(()=>serializeDocumentToDsl(doc.document,1)).toThrow(/Group集合/);
    const edits=queryDslFormatting({normalizedSource:source,options:{tabSize:2,insertSpaces:true}});
    const formatted=[...edits].sort((a,b)=>b.range.from-a.range.from).reduce((text,edit)=>text.slice(0,edit.range.from)+edit.newText+text.slice(edit.range.to),source);
    const again=compileFreshCanonicalText(formatted);
    expect(again.diagnostics).toEqual([]);
    if (again.status !== "valid") throw Error("expected the normalized source to recompile");
    const namesFor = (doc: typeof compiled.doc) => [doc.document.svgOutputs[0]!, doc.document.printOutputs[0]!].map(
      output => output.layers.map(layer => [layer.kind, layer.name])
    );
    expect(namesFor(again.doc)).toEqual(namesFor(doc));
    if(layers.includes("    "))expect(again.doc.document.svgOutputs[0]?.layers.map(layer=>layer.name)).toEqual(["色","色","default"]);
  });

  it("does not give a by-name selector the definition or rename authority of a named layer occurrence", () => {
    const normalizedSource = sourceFor("all 色, 色");
    const compiled = compileWithStatementIds(normalizedSource);
    const sourceRevision = compiled.spans.sourceMap.sourceRevision;
    const source = { normalizedSource, sourceRevision };
    const semantic = { sourceRevision, compiled };
    const start = normalizedSource.indexOf("all 色, 色");
    const selector = start + "all ".length;
    const named = start + "all 色, ".length;
    expect(queryDslDefinition({ source, semantic, position: selector })).toBeNull();
    expect(queryDslRenameTarget({ source, semantic }, selector)).toBeNull();
    expect(queryDslReferenceSpellingEdits(source, compiled, selector)).toEqual({});
    expect(queryDslDefinition({ source, semantic, position: named })).not.toBeNull();
    expect(queryDslRenameTarget({ source, semantic }, named)).toMatchObject({ oldName: "色" });
  });

  it.each([
    ["all G::色", "output-layers-entry-malformed"], ["all ::色", "output-layers-entry-malformed"],
    ["all A.色", "output-layers-entry-malformed"], ["all 色#x", "output-layers-entry-malformed"],
    ["all @色", "output-layers-entry-malformed"], ["all 色, all 色", "output-layers-duplicate-reference"],
    ["misspelt", "output-layer-reference-undefined"]
  ] as const)("does not broaden ordinary resolution or accept invalid by-name spelling %s", (layers, code) => {
    expect(errors(sourceFor(layers)).map(diagnostic => diagnostic.code)).toEqual([code, code]);
  });
});

describe("existing instance placement", () => {
  const source = [
    "nui 1", "module Part() {", "  layer Ink",
    "  point Base = coordinate(x: 2, y: 4)",
    "  line Edge in Ink = segment(start: Base, end: (12, 4))",
    "  export { base: Base, edge: Edge, layer ink: layer Ink }", "}",
    "namespace Left {", "  instance A = Part()", "}",
    "instance B = Part()", "instance Other = Part()",
    "layout Sheet {",
    "  place Left::A(at: (10, 20))",
    "  place B(origin: B.base, at: (100, 50), angle: 90, mirror: true)",
    "  place Left::A(at: (30, 40))", "}",
    "svg V(layout: Sheet, layers: [all Ink, Left::A.ink])"
  ].join("\n");

  it("places only the specified runtime subtrees in authored order with each origin and transform", () => {
    const compiled = compileFreshCanonicalText(source).currentCompiled;
    expect(compiled.diagnostics).toEqual([]);
    if (!isLastGoodDslDocument(compiled)) throw new Error("missing document");
    const evaluation = evaluateElementsReference(compiled.document.elements, buildEvaluationOptions({
      compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex
    }));
    const plan = buildOutputPlan({ compiledDocument: compiled, evaluation, output: compiled.document.svgOutputs[0]! });
    expect(plan.drawables).toMatchObject([
      { start: { x: 12, y: 24 }, end: { x: 22, y: 24 } },
      { start: { x: 100, y: 50 }, end: { x: 100, y: 40 } },
      { start: { x: 32, y: 44 }, end: { x: 42, y: 44 } }
    ]);
    const [first, second] = compiled.document.elements.filter(e => e.name === "Edge");
    expect(plan.drawables.map(d => d.elementId)).toEqual([first!.id, second!.id, first!.id]);
  });

  it("navigates to the instance and its public origin", () => {
    const compiled = compileWithStatementIds(source);
    const sourceRevision = compiled.spans.sourceMap.sourceRevision;
    const input = { source: { normalizedSource: source, sourceRevision }, semantic: { sourceRevision, compiled } };
    for (const position of [source.indexOf("A(at:"), source.indexOf("B.base"), source.indexOf("B.base") + 3]) {
      expect(queryDslDefinition({ ...input, position })).not.toBeNull();
    }
  });

  it.each(["Other.base", "B.Base", "B.edge", "B.unknown", "B.base.x", "B?.base"])(
    "rejects an invalid instance origin %s", origin => {
      expect(errors(source.replace("B.base", origin))).not.toEqual([]);
    });
  it("rejects an exported immutable point value as a placement origin", () => {
    const value = source.replace("  export { base: Base", "  const Value: point = Base\n  export { base: Value");
    expect(errors(value.replace("origin: B.base, ", ""))).toEqual([]);
    expect(errors(value)).toMatchObject([{ code: "place-origin-unresolved" }]);
  });

  it.each(["Part", "Missing", "Demo", "B[0]"])("rejects non-instance target %s", name => {
    expect(errors(source.replace("place B(", "place " + name + "(").replace("origin: B.base, ", "") +
      "\nexample {\n  instance Demo = Part()\n}")).not.toEqual([]);
  });
});

describe("#2818 public point origin for a Group placement", () => {
  const before = [
    "nui 1", "module Part() {",
    "  point Anchor = coordinate(x: 2, y: 4)",
    "  point Private = coordinate(x: 3, y: 5)",
    "  line Edge = segment(start: Anchor, end: (12, 4))",
    "  const Value: point = coordinate(x: 2, y: 4)",
    "  export { origin: Anchor, edge: Edge, value: Value }", "}",
    "namespace Whole {", "  namespace Inner {", "    instance A = Part()", "  }", "}",
    "namespace Other {", "  instance A = Part()", "}",
    "group WholeGeometry=Whole::*","layout Sheet {",
    "  place WholeGeometry(origin: ORIGIN, at: (10, 20))", "}", "svg V(layout: Sheet, layers: [default])"
  ].join("\n");
  const compile = (text: string) => compileFormalOutputFor(compileDslDocument(text, {
    stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(parseDsl(text).statements.map((_, index) => [index, `test:${index}`]))
  }));
  it.each([
    ["::Whole::Inner::A", "shorten", "Whole::Inner::A"],
    ["Whole::Inner::A", "expand", "::Whole::Inner::A"]
  ] as const)("edits only the receiver and preserves the exact selected point (%s)", (receiver, direction, newText) => {
    const text = before.replace("ORIGIN", receiver + ".origin");
    const compiled = compile(text);
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const sourceRevision = compiled.spans.sourceMap.sourceRevision;
    const source = { normalizedSource: text, sourceRevision };
    const from = text.lastIndexOf(receiver + ".origin");
    const edits = queryDslReferenceSpellingEdits(source, compiled, from + receiver.lastIndexOf("A"));
    expect(edits[direction]).toEqual({ from, to: from + receiver.length, expectedText: receiver, newText });
    const after = text.slice(0, from) + newText + text.slice(from + receiver.length);
    const verified = compile(after);
    expect(verified.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const point = compiled.document?.layouts[0]?.placements[0]?.origin;
    expect(point).toMatchObject({ kind: "point" });
    expect(verified.document?.layouts[0]?.placements[0]?.origin).toEqual(point);
    const semantic = { sourceRevision, compiled };
    for (const [position, token, declaration] of [
      [from + receiver.indexOf("Whole"), "Whole", text.indexOf("namespace Whole") + "namespace ".length],
      [from + receiver.lastIndexOf("A"), "A", text.indexOf("instance A") + "instance ".length],
      [from + receiver.length + 2, "origin", text.indexOf("export { origin") + "export { ".length]
    ] as const) {
      const definition = queryDslDefinition({ source, semantic, position });
      expect(definition?.declarationRange).toEqual({ from: declaration, to: declaration + token.length });
    }
    expect(queryDslReferenceSpellingEdits(source, compiled, from + receiver.length + 2)).toEqual({});
  });
  it.each([
    ["Whole::Inner::A.Private", "place-origin-unresolved"],
    ["Whole::Inner::A.edge", "place-origin-unresolved"],
    ["Whole::Inner::A.value", "place-origin-unresolved"],
    ["Whole::Inner::A.origin.x", "invalid-source-reference"]
  ])("rejects %s as an origin for the selected Group", (origin, code) => {
    expect(compile(before.replace("ORIGIN", origin)).diagnostics.filter(d => d.severity === "error").map(d => d.code)).toEqual([code]);
  });
});

describe("#2839 authored sibling point origins for directly placed instances", () => {
  const declarations = [
    "nui 1", "module Ear() {", "  point Tip = coordinate(x: 4, y: 8)",
    "  export { tip: Tip }", "}", "point P = coordinate(x: 2, y: 3)",
    "const Value: point = coordinate(x: 8, y: 9)",
    "line Edge = segment(start: (0, 0), end: (1, 0))",
    "instance A = Ear()", "instance Other = Ear()",
    "namespace G {", "  point P = coordinate(x: 3, y: 4)", "  instance A = Ear()", "}",
    "namespace Outside {", "  point P = coordinate(x: 90, y: 90)", "}"
  ].join("\n");
  const sourceFor = (target: string, origin: string) =>
    `${declarations}\nlayout L {\n  place ${target}(origin: ${origin}, at: (70, 80)) // keep\n}`;

  it.each([
    ["A", "::P", "shorten", "P", "point P = coordinate(x: 2"],
    ["G::A", "G::P", "expand", "::G::P", "point P = coordinate(x: 3"]
  ] as const)("proves the exact origin of %s at %s after a spelling edit and reload", (target, origin, action, replacement, declaration) => {
    const text = sourceFor(target, origin);
    const from = text.lastIndexOf("origin: ") + "origin: ".length;
    const doc = compileWithStatementIds(text);
    expect(doc.diagnostics).toEqual([]);
    const sourceRevision = doc.spans.sourceMap.sourceRevision;
    const edits = queryDslReferenceSpellingEdits({ normalizedSource: text, sourceRevision }, doc, from + origin.lastIndexOf("P"));
    expect(edits[action]).toEqual({ from, to: from + origin.length, expectedText: origin, newText: replacement });
    for (const saved of [text, text.slice(0, from) + replacement + text.slice(from + origin.length)]) {
      const compiled = compileWithStatementIds(saved);
      expect(compiled.diagnostics).toEqual([]);
      const position = saved.indexOf(declaration) + "point ".length;
      const originRange = queryDslDefinition({
        source: { normalizedSource: saved, sourceRevision },
        semantic: { compiled, sourceRevision },
        position: from + (saved === text ? origin : replacement).lastIndexOf("P")
      })?.declarationRange;
      expect(originRange).toEqual({ from: position, to: position + 1 });
      const selected = compiled.document?.layouts[0]?.placements[0]?.origin;
      const point = compiled.document?.elements.find(element => element.id === (selected?.kind === "point" ? selected.pointId : null));
      expect(point).toMatchObject({ type: "freePoint", x: target === "A" ? 2 : 3 });
    }
  });

  it.each([
    ["G::A", "P", "place-origin-outside-instance-scope"],
    ["G::A", "Outside::P", "place-origin-outside-instance-scope"],
    ["A", "G::P", "place-origin-outside-instance-scope"],
    ["G", "P", "source-reference-kind-mismatch"],
    ["A", "Edge", "place-origin-not-point"],
    ["A", "Value", "place-origin-not-point"],
    ["A", "Missing", "place-origin-unresolved"],
    ["A", "Other.tip", "place-origin-unresolved"]
  ])("rejects %s origin %s without crossing the declaration boundary", (target, origin, code) => {
    expect(errors(sourceFor(target, origin)).map(row => row.code)).toEqual([code]);
  });
});
