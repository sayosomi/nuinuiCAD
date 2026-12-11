import { describe, expect, it } from "vitest";
import lineAngleExample from "../../examples/line-angle.nui?raw";

import { compileCanonicalText, regenerateCanonicalFromModel, type LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { emptyDocument } from "@nuinuicad/nui-language";
import type { EvaluationResult } from "../types/geometry";
import { buildNumericBindingRuntimeEntries } from "./numericBindingRuntime";
import { evaluateElements, type EvaluateElementsOptions } from "./evaluate";

const compile = (source: string, stagedAuthoredRoles?: true): LastGoodDslDocument => {
  const result = compileCanonicalText(regenerateCanonicalFromModel(emptyDocument(), 1), source, { stagedRootScalarReferenceRoles: stagedAuthoredRoles });
  if (result.status === "fatal") throw new Error(JSON.stringify(result.diagnostics));
  return result.doc;
};

const optionsFor = (compiled: LastGoodDslDocument): EvaluateElementsOptions => ({
  scalarProgram: compiled.scalarProgram,
  bindingVersions: compiled.bindingVersions,
  statementInfoByElementId: compiled.statementMap.byElementId,
  statementIdByStatementIndex: compiled.statementMap.statementIdByStatementIndex,
  numericBindingEntries: buildNumericBindingRuntimeEntries({
    numericBindings: compiled.numericBindings ?? new Map(),
    elementIdByStatementIndex: compiled.statementMap.elementIdByStatementIndex
  }, compiled.document.elements)
});

const point = (compiled: LastGoodDslDocument, name: string) => {
  const element = compiled.document.elements.find((candidate) => candidate.name === name);
  if (!element) throw new Error(`missing ${name}`);
  return element;
};

const pointCoordinates = (compiled: LastGoodDslDocument, evaluation: EvaluationResult, name: string) => {
  const geometry = evaluation.computedGeometry.get(point(compiled, name).id);
  return geometry?.kind === "point" ? { x: geometry.x, y: geometry.y } : undefined;
};

describe("geometry measurement builtins through the production TS scalar path", () => {
  it.each([undefined, true] as const)("evaluates distance, angle, lineDistance, and lineAngle before downstream point construction (authored=%s)", stagedAuthoredRoles => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 3, y: 4)",
      "point U = coordinate(x: 0, y: 1)",
      "point Lend = coordinate(x: 1, y: 0)",
      "point P = coordinate(x: 10, y: 3)",
      "line L = segment(start: A, end: Lend)",
      "line V = segment(start: (0, 0), end: (0, 1))",
      "const distanceValue: number = distance(A, B)",
      "const angleValue: number = angle(A, U)",
      "const lineDistanceValue: number = lineDistance(P, L)",
      `const lineAngleValue: number = lineAngle(L${stagedAuthoredRoles ? "#" : "."}start, V${stagedAuthoredRoles ? "#" : "."}end)`,
      "point DistanceResult = coordinate(x: distanceValue, y: 0)",
      "point AngleResult = coordinate(x: angleValue, y: 0)",
      "point LineDistanceResult = coordinate(x: lineDistanceValue, y: 0)",
      "point LineAngleResult = coordinate(x: lineAngleValue, y: 0)"
    ].join("\n");
    const compiled = compile(source, stagedAuthoredRoles);

    const result = evaluateElements(compiled.document.elements, optionsFor(compiled));

    expect(result.errors).toEqual([]);
    expect(pointCoordinates(compiled, result, "DistanceResult")).toEqual({ x: 5, y: 0 });
    expect(pointCoordinates(compiled, result, "AngleResult")).toEqual({ x: 90, y: 0 });
    expect(pointCoordinates(compiled, result, "LineDistanceResult")).toEqual({ x: 3, y: 0 });
    expect(pointCoordinates(compiled, result, "LineAngleResult")).toEqual({ x: 90, y: 0 });
    if (stagedAuthoredRoles) {
      const refreshed = compileCanonicalText({
        sourceText: source, docText: source, doc: compiled, diagnostics: [], bindingIssueDiagnostics: []
      }, source + "\n// after");
      expect(refreshed.status).toBe("valid");
      expect(point(refreshed.doc, "LineAngleResult").id).toBe(point(compiled, "LineAngleResult").id);
      const evaluation = evaluateElements(refreshed.doc.document.elements, optionsFor(refreshed.doc));
      expect(pointCoordinates(refreshed.doc, evaluation, "LineAngleResult")).toEqual({ x: 90, y: 0 });
    }
  });

  it("retains the staged grammar across an empty document and a failed edit", () => {
    const baseline = regenerateCanonicalFromModel(emptyDocument(), 1);
    const empty = compileCanonicalText(baseline, "nui 1\n// empty", { stagedRootScalarReferenceRoles: true });
    expect(empty.status).toBe("valid");
    const failed = compileCanonicalText(empty, "nui 1\nconst broken: number = )");
    expect(failed.status).toBe("fatal");
    const text = [
      "nui 1", "line L = segment(start: (0, 0), end: (7, 0))",
      "point P = coordinate(x: L#length, y: 0)"
    ].join("\n");
    const repaired = compileCanonicalText(failed, text);
    expect(repaired.status).toBe("valid");
    const evaluation = evaluateElements(repaired.doc.document.elements, optionsFor(repaired.doc));
    expect(pointCoordinates(repaired.doc, evaluation, "P")).toEqual({ x: 7, y: 0 });
  });

  it("keeps geometry builtin declarations working alongside ordinary immutable bindings", () => {
    const compiled = compile([
      "nui 1",
      "const unrelated: number = 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 3, y: 4)",
      "const distanceValue: number = distance(A, B)",
      "const unrelatedAfter: number = 2",
      "point Result = coordinate(x: distanceValue, y: 0)"
    ].join("\n"));

    const result = evaluateElements(compiled.document.elements, optionsFor(compiled));

    expect(result.errors).toEqual([]);
    expect(pointCoordinates(compiled, result, "Result")).toEqual({ x: 5, y: 0 });
  });
});

it("#2320 evaluates the migrated line-angle sample through canonical Source", () => {
  const compiled = compile(lineAngleExample, true);
  const binding = compiled.bindingAnalysis?.catalog.bindings.find(binding => binding.name === "measured_angle");
  expect(binding).toBeDefined();
  const result = evaluateElements(compiled.document.elements, optionsFor(compiled));
  expect(result.errors).toEqual([]);
  expect(result.computedScalarBindings?.get(binding!.id)).toMatchObject({
    status: "ok", value: { kind: "number", value: 45 }
  });
});
