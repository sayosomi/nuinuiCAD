import { describe, expect, it } from "vitest";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { evaluateElements } from "../geometry/evaluate";
import { compileDslDocument } from "@nuinuicad/nui-language";
import { parseDsl } from "@nuinuicad/nui-language";

const stableIdsFor = (source: string) =>
  new Map(parseDsl(source).statements.map((_, index) => [index, `blocking:${index}`] as const));

const runtimeNames = (source: string) => {
  const compiled = compileDslDocument(source, { assignedStatementIds: stableIdsFor(source) });
  expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
  expect(compiled.document).not.toBeNull();
  return compiled;
};

const evaluateCompiled = (compiled: ReturnType<typeof runtimeNames>) => {
  if (!compiled.document || !compiled.statementMap || compiled.majorVersion===null) throw new Error("expected compiled document");
  return evaluateElements(compiled.document.elements, buildEvaluationOptions({
    compiledDocument:{...compiled,document:compiled.document,statementMap:compiled.statementMap,majorVersion:compiled.majorVersion},
    evaluationLimitIndex:compiled.document.evaluationLimitIndex
  }));
};

describe("module materialization blocking regressions", () => {
  it("keeps private refs instance-local and opaque to ordinary callers", () => {
    const repeated = runtimeNames([
      "nui 1",
      "module M() {",
      "  point P = coordinate(x: 10, y: 20)",
      "  point Q = offset(from: P, dx: 1, dy: 2)",
      "}",
      "instance A = M()",
      "instance B = M()"
    ].join("\n"));
    const repeatedElements = repeated.document!.elements;
    const a = repeatedElements.find((element) => element.name === "A")!;
    const b = repeatedElements.find((element) => element.name === "B")!;
    const aP = repeatedElements.find((element) => element.name === "P" && element.parentGroupId === a.id)!;
    const aQ = repeatedElements.find((element) => element.name === "Q" && element.parentGroupId === a.id)!;
    const bP = repeatedElements.find((element) => element.name === "P" && element.parentGroupId === b.id)!;
    const bQ = repeatedElements.find((element) => element.name === "Q" && element.parentGroupId === b.id)!;
    expect(aQ).toMatchObject({ fromPoint: { mode: "reference", pointId: aP.id } });
    expect(bQ).toMatchObject({ fromPoint: { mode: "reference", pointId: bP.id } });
    expect(aQ).not.toMatchObject({ fromPoint: { pointId: bP.id } });

    const source = [
      "nui 1",
      "module M() {",
      "  point P = coordinate(x: 10, y: 20)",
      "}",
      "instance A = M()",
      "point Q = offset(from: A.P, dx: 1, dy: 2)"
    ].join("\n");
    const compileCaller = (text: string) => compileDslDocument(text, {
      assignedStatementIds: stableIdsFor(text),
      stagedRootScalarReferenceRoles: true
    });
    const caller = compileCaller(source);
    expect(caller.document).toBeNull();
    expect(caller.diagnostics.some((diagnostic) => diagnostic.code === "module-private-member")).toBe(true);
    expect(compileCaller(source.replace("A.P", "A::P")).document).toBeNull();
  });

  it("retains ordinary group qualified lookup while nested module refs stay local", () => {
    const compiled = runtimeNames([
      "nui 1",
      "module Inner() {",
      "  point P = coordinate(x: 1, y: 2)",
      "  point Q = offset(from: P, dx: 3, dy: 4)",
      "}",
      "module Outer() {",
      "  instance Nested = Inner()",
      "}",
      "instance A = Outer()",
      "namespace G {",
      "  point Child = coordinate(x: 5, y: 6)",
      "}",
      "point Outside = offset(from: G::Child, dx: 1, dy: 2)"
    ].join("\n"));
    const elements = compiled.document!.elements;
    const nested = elements.find((element) => element.name === "Nested")!;
    const nestedP = elements.find((element) => element.name === "P" && element.parentGroupId === nested.id)!;
    const nestedQ = elements.find((element) => element.name === "Q" && element.parentGroupId === nested.id)!;
    const outside = elements.find((element) => element.name === "Outside")!;
    const child = elements.find((element) => element.name === "Child")!;
    expect(nestedQ).toMatchObject({ fromPoint: { mode: "reference", pointId: nestedP.id } });
    expect(outside).toMatchObject({ fromPoint: { mode: "reference", pointId: child.id } });
  });

  it("propagates branch activity through materialized geometry evaluation", () => {
    const compiled = runtimeNames([
      "nui 1", "module M() {", "  point P = coordinate(x: 1, y: 2)", "}",
      "instance Default = M()", "if (false) {", "  instance Inactive = M()", "}"
    ].join("\n"));
    const elements = compiled.document!.elements;
    const instanceNamed = (name: string) => elements.find((element) => element.name === name && element.type === "moduleInstance")!;
    const pointOwnedBy = (instanceId: string) => elements.find((element) => element.name === "P" && element.parentGroupId === instanceId)!;
    const activePoint = pointOwnedBy(instanceNamed("Default").id);
    const inactivePoint = pointOwnedBy(instanceNamed("Inactive").id);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.has(activePoint.id)).toBe(true);
    expect(result.computedGeometry.has(inactivePoint.id)).toBe(false);
    expect(result.conditionInactiveElementIds).toContain(inactivePoint.id);
  });

  it("resolves caller and Module-local Styles through collections across nested namespaces", () => {
    const compiled = runtimeNames([
      "nui 1", "style Caller {", "  color: #123456,", "}",
      "module M() {", "  style Local {", "    width: 3px,", "  }",
      "  namespace Inner {", "    line P[Local] = segment(start: (1, 2), end: (3, 4))", "  }", "}",
      "namespace Outer {", "  instance Use = M()", "}",
      "group All = Outer::*", "apply All(style: Caller)",
      "line Independent = segment(start: (3, 4), end: (5, 6))"
    ].join("\n"));
    const elements = compiled.document!.elements;
    const point = elements.find(element => element.name === "P")!;
    const use = elements.find(element => element.name === "Use")!;
    const independent = elements.find(element => element.name === "Independent")!;
    expect(point.parentGroupId).toBe(use.id);
    expect(elements.some(element=>element.name==="Inner"||element.name==="Outer")).toBe(false);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.has(point.id)).toBe(true);
    expect(result.effectiveDrawingModifierResolutions?.get(point.id)?.widthPx.value).toBe(3);
    expect(result.effectiveDrawingModifierResolutions?.get(point.id)?.color.value).toEqual({kind:"fixed",hex:"#123456"});
    expect(result.effectiveDrawingModifierResolutions?.get(independent.id)?.color.value).not.toEqual({kind:"fixed",hex:"#123456"});
    expect(result.computedGeometry.has(independent.id)).toBe(true);
  });
});
