// End-to-end coverage for Task 25: compiles real nui 1 source through the
// production document pipeline, builds the elementId-keyed control-boolean
// entries/condition map, && evaluates through evaluateElements - proving
// the whole compile -> build -> resolve -> evaluate path works together for
// typed conditions and independent for-group visibility.

import { describe, expect, it } from "vitest";
import { compileCanonicalText, regenerateCanonicalFromModel, type LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { emptyDocument } from "@nuinuicad/nui-language";
import { buildEvaluationOptions } from "./productionEvaluationContext";
import { evaluateElements } from "./evaluate";
import { projectCanvasLayerPresentation, canvasLayerVisibleElementIds } from "../model/canvasLayerPresentation";
const layerDrawIds=(compiled:LastGoodDslDocument,result:ReturnType<typeof evaluateElements>,hidden:boolean)=>{
 const projected=projectCanvasLayerPresentation({compiledDocument:compiled,elements:compiled.document.elements,evaluation:result});
 const id=projected.layers.find(row=>row.name==="HiddenLayer")?.id;
 if(!id)throw Error("expected exact layer");
 return canvasLayerVisibleElementIds(result.effectiveVisibleElementIds??new Set(),{...projected,hiddenLayerIds:new Set(hidden?[id]:[])});
};

const compileCanonical = (source: string): LastGoodDslDocument => {
  const baseline = regenerateCanonicalFromModel(emptyDocument(), 1, true);
  const result = compileCanonicalText(baseline, source);
  expect(result.status).not.toBe("fatal");
  return result.doc;
};

const idByName = (compiled: LastGoodDslDocument, name: string): string => {
  const fallbackIndex = name === "Inner" ? 1 : 0;
  const element = compiled.document.elements.find((candidate) => candidate.name === name) ??
    (name === "Outer" || name === "Inner" || name === "Loop" || name === "繰返し"
      ? compiled.document.elements.filter((candidate) => candidate.type === "forGroup")[fallbackIndex]
      : undefined);
  if (!element) throw new Error(`no element named "${name}" in compiled document`);
  return element.id;
};

const optionsFor = (compiled: LastGoodDslDocument) => buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex });

describe("Task 25 conditionalGroup.condition, end-to-end through the real compiler", () => {
  it("boolean literal condition selects the then branch", () => {
    // A leading unrelated typed declaration is required for scalarAnalysis
    // (and therefore this compiler) to run at all in production wiring.
    const compiled = compileCanonical([
      "nui 1",
      "const _unused: number = 0",
      "if (true) {",
      "  point A = coordinate(x: 0, y: 0)",
      "} else {",
      "  point B = coordinate(x: 1, y: 1)",
      "}"
    ].join("\n"));
    const result = evaluateElements(compiled.document.elements, optionsFor(compiled));
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.has(idByName(compiled, "A"))).toBe(true);
    expect(result.conditionInactiveElementIds?.has(idByName(compiled, "B"))).toBe(true);
  });

  it("bare boolean binding reference condition selects the correct branch", () => {
    const compiled = compileCanonical([
      "nui 1",
      "const flag: boolean = false",
      "if (flag) {",
      "  point A = coordinate(x: 0, y: 0)",
      "} else {",
      "  point B = coordinate(x: 1, y: 1)",
      "}"
    ].join("\n"));
    const result = evaluateElements(compiled.document.elements, optionsFor(compiled));
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.has(idByName(compiled, "B"))).toBe(true);
    expect(result.conditionInactiveElementIds?.has(idByName(compiled, "A"))).toBe(true);
  });

  it("comparison condition (typed number binding) selects the correct branch", () => {
    const compiled = compileCanonical([
      "nui 1",
      "const n: number = 5",
      "if (n > 10) {",
      "  point A = coordinate(x: 0, y: 0)",
      "} else {",
      "  point B = coordinate(x: 1, y: 1)",
      "}"
    ].join("\n"));
    const result = evaluateElements(compiled.document.elements, optionsFor(compiled));
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.has(idByName(compiled, "B"))).toBe(true);
    expect(result.conditionInactiveElementIds?.has(idByName(compiled, "A"))).toBe(true);
  });

  it("resolves a geometry-property condition against earlier computed geometry", () => {
    const compiled = compileCanonical([
      "nui 1",
      "const _unused: number = 0",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line AB = segment(start: A, end: B)",
      "if (AB#length > 0) {",
      "  point Then = coordinate(x: 0, y: 0)",
      "} else {",
      "  point Else = coordinate(x: 1, y: 1)",
      "}"
    ].join("\n"));
    const result = evaluateElements(compiled.document.elements, optionsFor(compiled));
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.has(idByName(compiled, "Then"))).toBe(true);
    expect(result.conditionInactiveElementIds?.has(idByName(compiled, "Else"))).toBe(true);
  });

  it("schedules a forward geometry-property condition through the canonical graph", () => {
    const compiled = compileCanonical([
      "nui 1",
      "if (AB#length > 0) {",
      "  point Then = coordinate(x: 0, y: 0)",
      "} else {",
      "  point Else = coordinate(x: 1, y: 1)",
      "}",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line AB = segment(start: A, end: B)"
    ].join("\n"));
    const result = evaluateElements(compiled.document.elements, optionsFor(compiled));
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.has(idByName(compiled, "Then"))).toBe(true);
    expect(result.conditionInactiveElementIds?.has(idByName(compiled, "Else"))).toBe(true);
  });

  it("logical  and  condition (typed boolean bindings) selects the correct branch", () => {
    const compiled = compileCanonical([
      "nui 1",
      "const a: boolean = true",
      "const b: boolean = false",
      "if (a  and  b) {",
      "  point A = coordinate(x: 0, y: 0)",
      "} else {",
      "  point B = coordinate(x: 1, y: 1)",
      "}"
    ].join("\n"));
    const result = evaluateElements(compiled.document.elements, optionsFor(compiled));
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.has(idByName(compiled, "B"))).toBe(true);
    expect(result.conditionInactiveElementIds?.has(idByName(compiled, "A"))).toBe(true);
  });

  it("a poisoned typed condition disables both branches (matches legacy poison semantics)", () => {
    const compiled = compileCanonical([
      "nui 1",
      "point Z1 = coordinate(x: 0, y: 0)",
      "point Z2 = coordinate(x: 3, y: 4)",
      "line D = segment(start: Z1, end: (3, 1 / 0))",
      "const flag: boolean = D#length > 0",
      "if (flag) {",
      "  point A = coordinate(x: 0, y: 0)",
      "} else {",
      "  point B = coordinate(x: 1, y: 1)",
      "}"
    ].join("\n"));
    const result = evaluateElements(compiled.document.elements, optionsFor(compiled));
    expect(result.computedGeometry.has(idByName(compiled, "A"))).toBe(false);
    expect(result.computedGeometry.has(idByName(compiled, "B"))).toBe(false);
    expect(result.conditionInactiveElementIds?.has(idByName(compiled, "A"))).toBe(true);
    expect(result.conditionInactiveElementIds?.has(idByName(compiled, "B"))).toBe(true);
  });

  it("a plain boolean condition (no typed declarations at all) is evaluated", () => {
    const compiled = compileCanonical([
      "nui 1",
      "if (true) {",
      "  point A = coordinate(x: 0, y: 0)",
      "} else {",
      "  point B = coordinate(x: 1, y: 1)",
      "}"
    ].join("\n"));
    const result = evaluateElements(compiled.document.elements, optionsFor(compiled));
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.has(idByName(compiled, "A"))).toBe(true);
    expect(result.conditionInactiveElementIds?.has(idByName(compiled, "B"))).toBe(true);
  });

  it("a typed condition inside a forGroup template resolves the same active branch on every generated iteration", () => {
    const compiled = compileCanonical([
      "nui 1",
      "const flag: boolean = true",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line AB = segment(start: A, end: B)",
      "for i in range(min: 0, max: 2, step: 1) {",
      "  if (flag) {",
      "    transformCopy Copies_Then(startPoint: A, endPoint: B, scale: 1, angleDeg: 0, mirrorX: false, parts: [Then: AB])",
      "  } else {",
      "    transformCopy Copies_Else(startPoint: A, endPoint: B, scale: 1, angleDeg: 0, mirrorX: true, parts: [Else: AB])",
      "  }",
      "}"
    ].join("\n"));
    const result = evaluateElements(compiled.document.elements, optionsFor(compiled));
    expect(result.errors).toEqual([]);
    // Generated row `elementName` carries an iteration-label prefix (e.g.
    // "[i=0] Then"), so match by templateElementId instead of an exact name.
    const thenTemplateId = idByName(compiled, "Then");
    const elseTemplateId = idByName(compiled, "Else");
    const thenRows = (result.forGroupGeneratedRows ?? []).filter((row) => row.templateElementId === thenTemplateId);
    const elseRows = (result.forGroupGeneratedRows ?? []).filter((row) => row.templateElementId === elseTemplateId);
    expect(thenRows).toHaveLength(3);
    expect(elseRows).toHaveLength(3);
    for (const row of thenRows) expect(result.computedGeometry.has(row.generatedElementId)).toBe(true);
    for (const row of elseRows) {
      expect(result.computedGeometry.has(row.generatedElementId)).toBe(false);
      expect(result.conditionInactiveElementIds?.has(row.generatedElementId)).toBe(true);
    }
  });
});

describe("#2370 ordinary visibility for generated occurrences", () => {
  it("a view-hidden generated layer never affects iteration count or generated rows", () => {
    const compiled = compileCanonical([
      "nui 1", "layer HiddenLayer",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line AB = segment(start: A, end: B)",
      "for i in range(min: 0, max: 2, step: 1) {",
      "  transformCopy Copies_C in HiddenLayer(startPoint: A, endPoint: B, scale: 1, angleDeg: 0, mirrorX: false, parts: [C: AB])",
      "}"
    ].join("\n"));
    const result = evaluateElements(compiled.document.elements, optionsFor(compiled));
    expect(result.errors).toEqual([]);
    expect(result.forGroupGeneratedRows).toHaveLength(3);
    expect(result.forGroupGeneratedRows?.map(row =>
      layerDrawIds(compiled,result,true).has(row.generatedElementId))).toEqual([false, false, false]);
  });

  it("view-hidden copies retain their occurrence identities", () => {
    const compiled = compileCanonical([
      "nui 1", "layer HiddenLayer",
      "const 表示: boolean = false",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line AB = segment(start: A, end: B)",
      "for i in range(min: 0, max: 2, step: 1) {",
      "  transformCopy Copies_C in HiddenLayer(startPoint: A, endPoint: B, scale: 1, angleDeg: 0, mirrorX: false, parts: [C: AB])",
      "}"
    ].join("\n"));
    const result = evaluateElements(compiled.document.elements, optionsFor(compiled));
    expect(result.errors).toEqual([]);
    const copyId = idByName(compiled, "C");
    const rows = result.forGroupGeneratedRows ?? [];
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect(result.computedGeometry.has(row.generatedElementId)).toBe(true);
      expect(result.effectiveVisibleElementIds?.has(row.generatedElementId)).toBe(true);
      expect(layerDrawIds(compiled,result,true).has(row.generatedElementId)).toBe(false);
      expect(row.templateElementId).toBe(copyId);
    }
  });

  it("view-shown layer admits the generated rows", () => {
    const compiled = compileCanonical([
      "nui 1", "layer HiddenLayer",
      "const 表示: boolean = true",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line AB = segment(start: A, end: B)",
      "for i in range(min: 0, max: 2, step: 1) {",
      "  transformCopy Copies_C in HiddenLayer(startPoint: A, endPoint: B, scale: 1, angleDeg: 0, mirrorX: false, parts: [C: AB])",
      "}"
    ].join("\n"));
    const result = evaluateElements(compiled.document.elements, optionsFor(compiled));
    expect(result.errors).toEqual([]);
    expect(result.forGroupGeneratedRows).toHaveLength(3);
    expect(result.forGroupGeneratedRows?.map(row =>
      layerDrawIds(compiled,result,false).has(row.generatedElementId))).toEqual([true, true, true]);
  });

  it("nested generated descendants obey the view layer mask", () => {
    const compiled = compileCanonical([
      "nui 1", "layer HiddenLayer",
      "const outerShown: boolean = false",
      "const innerShown: boolean = true",
      "for i in range(min: 0, max: 1, step: 1) {",
      "  for j in range(min: 0, max: 1, step: 1) {",
      "    point P in HiddenLayer = coordinate(x: 10, y: 20)",
      "  }",
      "}"
    ].join("\n"));
    const result = evaluateElements(compiled.document.elements, optionsFor(compiled));
    const pointId = idByName(compiled, "P");
    const pointRows = (result.forGroupGeneratedRows ?? []).filter((row) => row.templateElementId === pointId);

    expect(result.errors).toEqual([]);
    expect(pointRows.length).toBeGreaterThan(0);
    for (const row of pointRows) {
      expect(result.computedGeometry.has(row.generatedElementId)).toBe(true);
      expect(result.effectiveEnabledElementIds?.has(row.generatedElementId)).toBe(true);
      expect(result.effectiveVisibleElementIds?.has(row.generatedElementId)).toBe(true);
      expect(layerDrawIds(compiled,result,true).has(row.generatedElementId)).toBe(false);
    }
  });

  it("unrelated poisoned scalar cannot change view-hidden iteration rows", () => {
    const compiled = compileCanonical([
      "nui 1", "layer HiddenLayer",
      "point Z1 = coordinate(x: 0, y: 0)",
      "point Z2 = coordinate(x: 3, y: 4)",
      "line D = segment(start: Z1, end: (3, 1 / 0))",
      "const 表示: boolean = D#length > 0",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line AB = segment(start: A, end: B)",
      "for i in range(min: 0, max: 2, step: 1) {",
      "  transformCopy Copies_C in HiddenLayer(startPoint: A, endPoint: B, scale: 1, angleDeg: 0, mirrorX: false, parts: [C: AB])",
      "}"
    ].join("\n"));
    const result = evaluateElements(compiled.document.elements, optionsFor(compiled));
    expect(result.forGroupGeneratedRows).toHaveLength(3);
    expect(result.forGroupGeneratedRows?.map(row =>
      layerDrawIds(compiled,result,true).has(row.generatedElementId))).toEqual([false, false, false]);
  });
});
