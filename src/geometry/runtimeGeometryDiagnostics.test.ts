import { describe, expect, it } from "vitest";
import { compileCanonicalText, compileFreshCanonicalText, regenerateCanonicalFromModel } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "./productionEvaluationContext";
import { evaluateElementsReference } from "./evaluationEngine";
import { compileDslDocument } from "@nuinuicad/nui-language";
import { emptyDocument } from "@nuinuicad/nui-language";
import type { DependencyError } from "../types/geometry";
import { runtimeGeometryDiagnostics } from "./runtimeGeometryDiagnostics";

const source = [
  "nui 1",
  "point C1 = coordinate(x: 0, y: 0)",
  "point C2 = coordinate(x: 20, y: 0)",
  "arc A = arc(center: C1, radius: 20, start: 0, end: 359)",
  "arc B = arc(center: C2, radius: 12, start: 0, end: 359)",
  "line T = commonTangent(first: A, second: B, kind: @internal, side: @left)"
].join("\n");

const compiledFixture = () => {
  const compiledDocument = compileDslDocument(source);
  expect(compiledDocument.document).not.toBeNull();
  expect(compiledDocument.statementMap).not.toBeNull();
  const tangent = compiledDocument.document!.elements.find((element) => element.name === "T");
  expect(tangent).toBeTruthy();
  return { compiledDocument, tangent: tangent! };
};

const typedCompiledFixture = (sourceLines: readonly string[]) => {
  const compiled = compileCanonicalText(
    regenerateCanonicalFromModel(emptyDocument(), 1, true),
    sourceLines.join("\n")
  );
  expect(compiled.status).toBe("valid");
  expect(compiled.doc.statementMap.statementIndexByStatementId).toBeDefined();
  return compiled.doc;
};

describe("runtimeGeometryDiagnostics", () => {
  it("#2109 projects both generated failures to one exact authored statement without accepting ambiguous or stale rows", () => {
    const authored = "point P = coordinate(x: v, y: 0)";
    const text = [
      "nui 1", "for i in range(min: 0, max: 1, step: 1) {",
      "  const v: number = 1 / (i - i)", "  " + authored, "}",
      "point Elsewhere = coordinate(x: 1, y: 0)"
    ].join("\n");
    const compiledDocument = compileFreshCanonicalText(text, true).doc;
    const evaluation = evaluateElementsReference(compiledDocument.document.elements,
      buildEvaluationOptions({ compiledDocument, evaluationLimitIndex: undefined }));
    const errors = evaluation.errors;
    const rows = evaluation.forGroupGeneratedRows ?? [];
    const [first, second] = rows;
    if (!first || !second) throw new Error("expected two generated occurrences");
    expect(errors.map(error => error.elementId)).toEqual([first.generatedElementId, second.generatedElementId]);
    const template = compiledDocument.statements[3]!;
    const diagnostics = runtimeGeometryDiagnostics({ errors, forGroupGeneratedRows: rows, compiledDocument });
    expect(diagnostics).toEqual(errors.map(error => expect.objectContaining({
      elementId: error.elementId, statementIndex: 3, line: 4, exactSpanOnly: true,
      message: error.message, sourceRevision: template.sourceRevision,
      navigationTarget: { kind: "element", elementId: first.templateElementId }
    })));
    for (const diagnostic of diagnostics) {
      expect(diagnostic.physicalSpan?.segments.map(segment => text.slice(segment.from, segment.to)).join("")).toBe(authored);
    }
    const elsewhereId = compiledDocument.statementMap.elementIdByStatementIndex.get(5)!;
    const currentInfo = compiledDocument.statementMap.byElementId.get(first.templateElementId)!;
    const staleDocument = { ...compiledDocument, statementMap: {
      ...compiledDocument.statementMap,
      byElementId: new Map(compiledDocument.statementMap.byElementId).set(first.templateElementId, { ...currentInfo, statementIndex: 5 })
    } };
    for (const [candidate, forGroupGeneratedRows] of [
      [compiledDocument, []],
      [compiledDocument, [first, first]],
      [compiledDocument, [{ ...first, templateElementId: elsewhereId }]],
      [staleDocument, [first]]
    ] as const) {
      expect(runtimeGeometryDiagnostics({ errors: errors.slice(0, 1), forGroupGeneratedRows, compiledDocument: candidate })).toEqual([]);
    }
  });

  it("projects extract failures onto the exact authored boundary, including multiline calls", () => {
    const text = `nui 1\nline L = segment(start: (0,0), end: (100,0))\npoint Off = coordinate(x: 30, y: 7)\nextract E(\n  source: L,\n  parts: [\n    bad: start..Off,\n    good: start..end,\n  ],\n)`;
    const compiled = compileFreshCanonicalText(text, true).doc;
    const evaluation = evaluateElementsReference(compiled.document.elements, buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined }));
    const diagnostics = runtimeGeometryDiagnostics({ compiledDocument: compiled, geometryValueErrors: evaluation.geometryValueErrors });
    expect(diagnostics).toHaveLength(1);
    const segments = diagnostics[0].physicalSpan!.segments;
    expect(segments.map(s => text.slice(s.from, s.to)).join("")).toBe("Off");
    expect(diagnostics[0].exactSpanOnly).toBe(true);
  });
  it("projects a geometry evaluation error onto its authored statement", () => {
    const { compiledDocument, tangent } = compiledFixture();
    const message = "kind: internal の共通接線は存在しません。2つの円の位置・半径または kind を変更してください。";
    const error: DependencyError = {
      elementId: tangent.id,
      elementName: tangent.name,
      missingDependencyId: tangent.id,
      message
    };

    expect(runtimeGeometryDiagnostics({ errors: [error], compiledDocument })).toEqual([
      expect.objectContaining({
        severity: "error",
        line: 6,
        column: 1,
        message,
        origin: "runtime",
        elementId: tangent.id,
        statementIndex: 5,
        navigationTarget: { kind: "element", elementId: tangent.id }
      })
    ]);
  });

  it.each([
    {
      id: "invalid edge index",
      source: [
        "nui 1",
        "line A = segment(start: (0, 0), end: (10, 0))",
        "line B = segment(start: (5, -5), end: (5, 5))",
        "edge [",
        "  A#end,",
        "  B#start",
        "](index: 999)"
      ]
    },
    {
      id: "missing intersection",
      source: [
        "nui 1",
        "line A = segment(start: (0, 0), end: (10, 0))",
        "line B = segment(start: (0, 5), end: (10, 5))",
        "edge [A#end, B#start](index: 0)"
      ]
    }
  ])("projects a $id failure to the exact authored edge statement", ({ source }) => {
    const text = source.join("\n");
    const compiledDocument = compileFreshCanonicalText(text, true).doc;
    const evaluation = evaluateElementsReference(
      compiledDocument.document!.elements,
      buildEvaluationOptions({ compiledDocument, evaluationLimitIndex: undefined })
    );
    expect(evaluation.errors).toHaveLength(1);
    const recipes = compiledDocument.runtimeTransformationRecipes ?? compiledDocument.transformationRecipes ?? [];
    const recipe = recipes.find(candidate => candidate.construction === "edge");
    expect(recipe).toBeTruthy();
    expect(evaluation.errors[0]!.elementId).toBe(recipe!.id);

    const statementIndex = recipe!.sourceStatementIndex;
    const statement = compiledDocument.statements[statementIndex];
    expect(statement?.kind).toBe("transformation");
    const [diagnostic] = runtimeGeometryDiagnostics({ errors: evaluation.errors, compiledDocument });
    expect(diagnostic).toMatchObject({
      severity: "error",
      line: statement!.line,
      sourceRevision: statement!.sourceRevision,
      statementIndex,
      physicalSpan: statement!.physicalSpan,
      exactSpanOnly: true,
      origin: "runtime",
      navigationTarget: { kind: "sourceSpan", physicalSpan: statement!.physicalSpan }
    });
    expect(diagnostic?.message).toBe(evaluation.errors[0]!.message);
    expect(diagnostic).not.toHaveProperty("elementId");
    expect(diagnostic?.physicalSpan?.segments.map(segment => text.slice(segment.from, segment.to)).join(""))
      .toContain("edge");
  });

  it("fails closed for a recipe whose current source identity is stale", () => {
    const compiledDocument = typedCompiledFixture([
      "nui 1",
      "line A = segment(start: (0, 0), end: (10, 0))",
      "line B = segment(start: (5, -5), end: (5, 5))",
      "edge [A#end, B#start](index: 999)"
    ]);
    const recipes = compiledDocument.runtimeTransformationRecipes ?? compiledDocument.transformationRecipes ?? [];
    const recipe = recipes.find(candidate => candidate.construction === "edge");
    expect(recipe).toBeTruthy();
    const staleDocument = {
      ...compiledDocument,
      runtimeTransformationRecipes: [{ ...recipe!, sourceStatementId: "stale-statement-identity" }]
    };

    expect(runtimeGeometryDiagnostics({
      errors: [{
        elementId: recipe!.id,
        elementName: "edge",
        missingDependencyId: recipe!.id,
        message: "invalid index"
      }],
      compiledDocument: staleDocument
    })).toEqual([]);
  });

  it("does not invent a source location for an unmapped runtime error", () => {
    const { compiledDocument } = compiledFixture();
    const error: DependencyError = {
      elementId: "runtime-only",
      elementName: "runtime-only",
      missingDependencyId: "runtime-only",
      message: "runtime failure"
    };

    expect(runtimeGeometryDiagnostics({ errors: [error], compiledDocument })).toEqual([]);
  });

  it("projects a root geometry value error onto the exact typed declaration name span", () => {
    const compiledDocument = typedCompiledFixture([
      "nui 1",
      "const Value: point = coordinate(x: 0, y: 0)"
    ]);
    const occurrence = compiledDocument.geometryValueProgram![0]!.occurrence;
    const statementIndex = compiledDocument.statementMap.statementIndexByStatementId!.get(occurrence.sourceStatementId)!;
    const statement = compiledDocument.statements[statementIndex];
    expect(statement.kind).toBe("typedDeclaration");
    if (statement.kind !== "typedDeclaration" || !statement.namePhysicalSpan) throw new Error("expected typed declaration name span");
    const error = {
      occurrence,
      message: "Geometry value construction is incompatible with its declared interface type."
    };

    expect(runtimeGeometryDiagnostics({ geometryValueErrors: [error], compiledDocument })).toEqual([{
      severity: "error",
      line: statement.line,
      column: 7,
      message: error.message,
      sourceRevision: statement.sourceRevision,
      physicalSpan: statement.namePhysicalSpan,
      exactSpanOnly: true,
      origin: "runtime",
      statementIndex,
      navigationTarget: { kind: "sourceSpan", physicalSpan: statement.namePhysicalSpan }
    }]);
  });

  it("#2737 scopes the authored Example intersection to the exact local occurrence and deduplicates it", () => {
    const compiledDocument = typedCompiledFixture([
      "nui 1",
      "module M() {",
      "  line A = segment(start: (0, 0), end: (10, 0))",
      "  line B = segment(start: (-3, -1), end: (-3, 1))",
      "  const P: point = intersection(line1: A, line2: B)",
      "  extend A#start(to: P)",
      "  export { A }",
      "}",
      "example {",
      "  instance I = M()",
      "}"
    ]);
    const [error] = evaluateElementsReference(compiledDocument.document.elements,
      buildEvaluationOptions({ compiledDocument, evaluationLimitIndex: undefined })).geometryValueErrors ?? [];
    if (!error) throw new Error("expected the actual failed intersection");
    const project = (geometryValueErrors: NonNullable<ReturnType<typeof evaluateElementsReference>["geometryValueErrors"]>) =>
      runtimeGeometryDiagnostics({ compiledDocument, localModuleIntersections: true, geometryValueErrors });
    expect(project([error, error])).toEqual([expect.objectContaining({
      line: 5, column: 9, message: `\`I\`: ${error.message}`
    })]);
    for (const occurrence of [
      { ...error.occurrence, instancePath: [] },
      { ...error.occurrence, instancePath: ["forged"] },
      { ...error.occurrence, sourceStatementId: "forged" },
      { ...error.occurrence, runtimeGeneration: 1 }
    ]) expect(project([{ ...error, occurrence }])).toEqual([]);
  });

  it("projects Module-local and exported geometry value occurrences to their defining declarations", () => {
    const compiledDocument = typedCompiledFixture([
      "nui 1",
      "module M() {",
      "  const Local: point = coordinate(x: 0, y: 0)",
      "  const Exported: point = coordinate(x: 1, y: 1)",
      "  export { Exported: Exported }",
      "}",
      "instance One = M()"
    ]);
    const program = compiledDocument.geometryValueProgram!;
    expect(program).toHaveLength(2);
    const errors = program.map(({ occurrence }) => ({
      occurrence,
      message: `failure ${occurrence.sourceStatementId}`
    }));
    const diagnostics = runtimeGeometryDiagnostics({ geometryValueErrors: errors, compiledDocument });

    expect(diagnostics).toHaveLength(2);
    for (const [index, diagnostic] of diagnostics.entries()) {
      const statementIndex = compiledDocument.statementMap.statementIndexByStatementId!.get(errors[index]!.occurrence.sourceStatementId)!;
      const statement = compiledDocument.statements[statementIndex];
      expect(statement.kind).toBe("typedDeclaration");
      expect(diagnostic).toMatchObject({
        message: errors[index]!.message,
        column: 9,
        statementIndex,
        physicalSpan: statement.namePhysicalSpan,
        navigationTarget: { kind: "sourceSpan", physicalSpan: statement.namePhysicalSpan },
        exactSpanOnly: true
      });
      expect(diagnostic).not.toHaveProperty("elementId");
      expect(diagnostic).not.toHaveProperty("bindingId");
    }
  });

  it("keeps distinct Module occurrences as distinct diagnostics and appends them after drawable errors", () => {
    const compiledDocument = typedCompiledFixture([
      "nui 1",
      "module M() {",
      "  const Value: point = coordinate(x: 0, y: 0)",
      "}",
      "instance One = M()",
      "instance Two = M()"
    ]);
    const [first, second] = compiledDocument.geometryValueProgram!;
    expect(first?.occurrence.sourceStatementId).toBe(second?.occurrence.sourceStatementId);
    expect(first?.occurrence.instancePath).not.toEqual(second?.occurrence.instancePath);
    const drawable = compiledDocument.document!.elements.find((element) => element.name === "One")!;
    const drawableError: DependencyError = {
      elementId: drawable.id,
      elementName: drawable.name,
      missingDependencyId: drawable.id,
      message: "drawable failure"
    };

    const diagnostics = runtimeGeometryDiagnostics({
      errors: [drawableError],
      geometryValueErrors: [first!, second!].map(({ occurrence }) => ({ occurrence, message: "value failure" })),
      compiledDocument
    });

    expect(diagnostics).toHaveLength(3);
    expect(diagnostics[0]).toMatchObject({ elementId: drawable.id, message: drawableError.message });
    expect(diagnostics.slice(1).map((diagnostic) => diagnostic.message)).toEqual(["value failure", "value failure"]);
    expect(diagnostics.slice(1).map((diagnostic) => diagnostic.navigationTarget)).toEqual(
      [first!, second!].map(({ occurrence }) => ({
        kind: "sourceSpan",
        physicalSpan: compiledDocument.statements[
          compiledDocument.statementMap.statementIndexByStatementId!.get(occurrence.sourceStatementId)!
        ]!.namePhysicalSpan
      }))
    );
  });

  it("fails closed when a geometry value occurrence has no exact current typed declaration owner", () => {
    const { compiledDocument } = compiledFixture();
    expect(runtimeGeometryDiagnostics({
      geometryValueErrors: [{
        occurrence: { sourceStatementId: "missing", instancePath: [] },
        message: "value failure"
      }],
      compiledDocument
    })).toEqual([]);
  });

  it("treats an omitted geometry error layer as empty", () => {
    const { compiledDocument } = compiledFixture();
    expect(runtimeGeometryDiagnostics({ compiledDocument })).toEqual([]);
  });
});
