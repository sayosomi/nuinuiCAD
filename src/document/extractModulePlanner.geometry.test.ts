import { describe, expect, it } from "vitest";
import { compileDslDocument, type CompiledDslDocument } from "@nuinuicad/nui-language";
import { parseDslSnapshot } from "@nuinuicad/nui-language";
import { planExtractModule } from "@nuinuicad/nui-language/document";
import { applyLineSplices } from "@nuinuicad/nui-language/document";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { evaluateElements } from "../geometry/evaluate";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";

const REVISION = 74;

const compileCurrent = (source: string, authored?: true): CompiledDslDocument => {
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: REVISION }, authored);
  const ids = new Map(parsed.statements.map((_, index) => [index, `extract-geometry:${index}`]));
  const compiled = compileDslDocument(source, {
    preparsed: parsed,
    stagedRootScalarReferenceRoles: authored,
    sourceRevision: REVISION,
    assignedElementIds: ids,
    assignedStatementIds: ids
  });
  expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
  expect(compiled.bindingIssueDiagnostics?.filter((diagnostic) => diagnostic.severity === "error") ?? []).toEqual([]);
  expect(compiled.statementMap).not.toBeNull();
  return compiled;
};

const statementIdAt = (compiled: CompiledDslDocument, index: number): string => {
  const id = compiled.statementMap?.statementIdByStatementIndex?.get(index);
  if (!id) throw new Error(`missing statement id at ${index}`);
  return id;
};

const plan = (source: string, selectedIndexes: readonly number[], authored?: true) => {
  const compiled = compileCurrent(source, authored);
  return planExtractModule({
    source: { normalizedSource: source, sourceRevision: REVISION },
    compiled,
    statementIds: selectedIndexes.map((index) => statementIdAt(compiled, index)),
    moduleName: "Extracted",
    instanceName: "Part"
  });
};

describe("planExtractModule checkpoint 2 direct geometry", () => {
  it("parameterizes a direct point dependency, exports selected geometry, and rewrites the outside reference", () => {
    const source = [
      "nui 1",
      "point Base = coordinate(x: 10, y: 20)",
      "point Inside = offset(from: Base, dx: 1, dy: 2)",
      "point After = offset(from: Inside, dx: 3, dy: 4)",
      "point Observed = coordinate(x: Inside#x, y: Inside#y)"
    ].join("\n");

    const result = plan(source, [2], true);
    expect(result.status).toBe("planned");
    if (result.status !== "planned") return;

    expect(result.dependencies.map((dependency) => [dependency.name, dependency.typeText, dependency.argumentSource])).toEqual([
      ["Base", "point", "Base"]
    ]);
    expect(result.exports.map((entry) => entry.name)).toEqual(["Inside"]);
    const candidate = applyLineSplices(source, result.splices);
    expect(candidate).toBe([
      "nui 1",
      "point Base = coordinate(x: 10, y: 20)",
      "module Extracted(Base: point) {",
      "  point Inside = offset(from: Base, dx: 1, dy: 2)",
      "  export {",
      "    Inside: Inside,",
      "  }",
      "}",
      "instance Part = Extracted(Base: Base)",
      "point After = offset(from: Part.Inside, dx: 3, dy: 4)",
      "point Observed = coordinate(x: Part.Inside#x, y: Part.Inside#y)"
    ].join("\n"));
    const compiled = compileCurrent(candidate, true);
    if (!isLastGoodDslDocument(compiled)) throw new Error("expected a compiled extracted Module");
    const evaluation = evaluateElements(compiled.document.elements, buildEvaluationOptions({
      compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex
    }));
    expect(evaluation.errors).toEqual([]);
    for (const [name, x, y] of [["After", 14, 26], ["Observed", 11, 22]] as const) {
      const element = compiled.document.elements.find(entry => entry.name === name);
      expect(element).toBeDefined();
      expect(evaluation.computedGeometry.get(element!.id)).toMatchObject({ kind: "point", x, y });
    }
  });

  it("classifies direct geometry dependencies as strict line or broad path from existing Module semantics", () => {
    const source = [
      "nui 1",
      "line Guide = segment(start: (0, 0), end: (10, 0))",
      "curve Bezier = bezier(start: (0, 0), end: (10, 10))",
      "point FromLine = offset(from: Guide#start, dx: 1, dy: 0)",
      "line FromPath = offset(sources: [Bezier], distance: 1, side: @left, closed: false, suppressTrimWarnings: false)"
    ].join("\n");

    const result = plan(source, [3, 4], true);
    expect(result.status).toBe("planned");
    if (result.status !== "planned") return;

    expect(result.dependencies.map((dependency) => [dependency.name, dependency.typeText, dependency.argumentSource])).toEqual([
      ["Guide", "line", "Guide"],
      ["Bezier", "path", "Bezier"]
    ]);
    expect(result.exports).toEqual([]);
    expect(applyLineSplices(source, result.splices)).toContain(
      "module Extracted(Guide: line, Bezier: path) {"
    );
  });

  it("keeps deterministic source-order parameters across scalar and point dependencies while preserving internal references", () => {
    const source = [
      "nui 1",
      "const dx: number = 2",
      "point Base = coordinate(x: 10, y: 20)",
      "const local: number = dx + 1",
      "point Moved = offset(from: Base, dx: local, dy: 0)"
    ].join("\n");

    const result = plan(source, [3, 4]);
    expect(result.status).toBe("planned");
    if (result.status !== "planned") return;

    expect(result.dependencies.map((dependency) => [dependency.name, dependency.typeText, dependency.argumentSource])).toEqual([
      ["dx", "number", "dx"],
      ["Base", "point", "Base"]
    ]);
    expect(result.exports).toEqual([]);
    const next = applyLineSplices(source, result.splices);
    expect(next).toContain("module Extracted(dx: number, Base: point) {");
    expect(next).toContain("  const local: number = dx + 1");
    expect(next).toContain("  point Moved = offset(from: Base, dx: local, dy: 0)");
  });
});
