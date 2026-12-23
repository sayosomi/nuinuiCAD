import { describe, expect, it } from "vitest";
import { createNuiLanguageSession } from "@nuinuicad/nui-language";
import { compileDslDocument } from "@nuinuicad/nui-language";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { parseDslSnapshot } from "@nuinuicad/nui-language";
import { queryDslCompletion, queryDslFormatting, queryDslReferenceSpellingEdits, serializeDocumentToDsl } from "@nuinuicad/nui-language";
import { queryDslReferencePickTarget } from "@nuinuicad/nui-language";
import { referencePickSourceForReference } from "../vscode/referencePickProtocol";
import { evaluateElements } from "../geometry/evaluate";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";

const compile = (source: string, authored?: true) => {
  const sourceRevision = 41;
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision }, authored);
  const compiled = compileDslDocument(source, {
    preparsed: parsed,
    stagedRootScalarReferenceRoles: authored,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `recipe-language:${index}`]))
  });
  return { sourceRevision, compiled };
};

describe("#2121 R1 authored transformation numeric spelling", () => {
  const source = [
    "nui 1", "const dx: number = 3", "point P = coordinate(x: 7, y: 3)",
    "line L = segment(start: (0, 0), end: (20, 0))",
    "move L(from: (0, 0), to: (P#x + ::dx, dx)) // preserve",
  ].join("\n");
  it.each([
    ["P", "expand", "::P", [10, 3]], ["::dx", "shorten", "dx", [10, 3]], ["dx))", "expand", "::dx", [10, 3]]
  ] as const)("rewrites %s in its exact operation slot without changing prefix or result", (token, direction, newText, coordinates) => {
    const { compiled, sourceRevision } = compile(source, true);
    expect(isLastGoodDslDocument(compiled)).toBe(true);
    const from = source.indexOf(token, source.indexOf("move L"));
    const expectedText = token.replace(/\)\)$/u, "");
    const edit = queryDslReferenceSpellingEdits({ normalizedSource: source, sourceRevision }, compiled, from + expectedText.length)[direction];
    expect(edit).toEqual({ from, to: from + expectedText.length, expectedText, newText });
    const candidate = source.slice(0, edit!.from) + edit!.newText + source.slice(edit!.to);
    expect(candidate).toContain(")) // preserve");
    expect(candidate).toContain("#x");
    const altered = compile(candidate, true).compiled;
    for (const result of [compiled, altered]) {
      if (!isLastGoodDslDocument(result)) throw new Error("invalid canonical recipe");
      const owner = result.document.elements.find(element => element.name === "L");
      const options = buildEvaluationOptions({ compiledDocument: result, evaluationLimitIndex: undefined });
      const evaluated = evaluateElements(result.document.elements, options);
      expect(evaluated.errors).toEqual([]);
      expect(evaluated.computedGeometry.get(owner!.id)).toMatchObject({
        kind: "line", start: { x: coordinates[0], y: coordinates[1] }, end: { x: coordinates[0] + 20, y: coordinates[1] }
      });
      expect(result.transformationRecipes?.[0]?.id).toBe(compiled.transformationRecipes?.[0]?.id);
    }
  });

  it("refuses to shorten to a same-value shadow in a named Group", () => {
    const text = [
      "nui 1", "const dx: number = 3", "namespace G {", "  const dx: number = 3",
      "  line L = segment(start: (0, 0), end: (20, 0))", "  move L(from: (0, 0), to: (::dx, dx))", "}"
    ].join("\n");
    const { compiled, sourceRevision } = compile(text, true);
    expect(isLastGoodDslDocument(compiled)).toBe(true);
    expect(queryDslReferenceSpellingEdits({ normalizedSource: text, sourceRevision }, compiled, text.indexOf("::dx") + 2))
      .toEqual({});
  });
});

describe("#2121 R2 closed Module property operands", () => {
  it.each([false, true])("proves the authored property slot separately from materialization (instances=%s)", instances => {
    const forPath = (path: string) => [
      "nui 1", "module Mark(dx: number) {", "  namespace Shell {",
      "    point P = coordinate(x: dx, y: 0)",
      "    line Edge = segment(start: (0, 0), end: (20, 0))",
      `    move Edge(from: (0, 0), to: (${path}#x, dx))`,
      "  }", "}", ...(instances ? ["instance A = Mark(dx: 3)", "instance B = Mark(dx: 7)"] : []),
    ].join("\n");
    for (const path of ["P", "Shell::P"]) {
      const text = forPath(path);
      const { compiled, sourceRevision } = compile(text, true);
      expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
      const from = text.indexOf(`${path}#x`);
      const direction = path === "P" ? "expand" : "shorten";
      const newText = path === "P" ? "Shell::P" : "P";
      const edit = queryDslReferenceSpellingEdits({ normalizedSource: text, sourceRevision }, compiled, from + path.length)[direction];
      expect(edit).toEqual({ from, to: from + path.length, expectedText: path, newText });
      expect(text.slice(0, edit!.from) + edit!.newText + text.slice(edit!.to)).toBe(forPath(newText));
      if (!isLastGoodDslDocument(compiled)) throw new Error("missing compiled Module");
      const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
      const owner = analysis?.definitionsByStatementId.get("recipe-language:1");
      expect(owner?.bodyStatements.every((statement, i, all) => i === 0 || all[i - 1]!.statementIndex < statement.statementIndex)).toBe(true);
      const slot = owner?.bodyStatements.find(statement => statement.statementId === "recipe-language:5")?.scalarExpressions
        .find(site => site.parameterKey === "endPoint.x");
      expect(slot?.expression.geometryProperties).toEqual([expect.objectContaining({
        geometryName: path, property: "x", resolution: "resolved",
        target: expect.objectContaining({ kind: "sourceGeometryProperty", statementId: "recipe-language:3", property: "x" })
      })]);
      const authored = compiled.sourceTransformationSpelling?.recipesByStatementIndex.get(5);
      expect(authored?.sourceStatementId).toBe("recipe-language:5");
      const recipes = compiled.runtimeTransformationRecipes?.filter(recipe => recipe.sourceStatementIndex === 5) ?? [];
      expect(recipes).toHaveLength(instances ? 2 : 0);
      if (instances) {
        expect(new Set(recipes.map(recipe => recipe.targets[0]?.ownerId)).size).toBe(2);
        const result = evaluateElements(compiled.document.elements,
          buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined }));
        expect(result.errors).toEqual([]);
        expect(recipes.map(recipe => result.computedGeometry.get(recipe.targets[0]!.ownerId))).toMatchObject([
          { kind: "line", start: { x: 3 }, end: { x: 23 } },
          { kind: "line", start: { x: 7 }, end: { x: 27 } },
        ]);
      }
    }
  });
});

describe("#2121 authored transformation source authority", () => {
  const rows = [
    "nui 1", "const dx: number = 3", "point P = coordinate(x: 7, y: 3)",
    "line L = segment(start: (0, 0), end: (20, 0))",
    "move L(from: (0, 0), to: (dx + P#x, dx))",
    "module Mark(dx: number) {",
    "  point Anchor = coordinate(x: dx, y: 0)",
    "  line Edge = segment(start: (0, 0), end: (20, 0))",
    "  move Edge(from: (0, 0), to: (Anchor#x, dx))",
    "}",
    "move L(from: (0, 0), to: (::dx + P#x, ::dx))",
  ];
  it.each([false, true])("shares authored recipe and ordered numeric sidecar identity (instances=%s)", instances => {
    const source = [...rows, ...(instances ? ["instance A = Mark(dx: 3)", "instance B = Mark(dx: 7)"] : [])].join("\n");
    const { compiled } = compile(source, true);
    expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    const selected = compiled.sourceTransformationSpelling;
    if (!selected) throw new Error("missing exact authored recipe authority");
    const lookup = selected.recipesByStatementIndex;
    expect([...lookup.keys()].sort((left, right) => left - right)).toEqual([4, 8, 10]);
    for (const index of [4, 8, 10]) {
      const recipe = lookup.get(index);
      const sourceId = compiled.statementMap?.statementIdByStatementIndex?.get(index);
      expect(recipe?.sourceStatementId).toBe(sourceId);
      expect(recipe).toBe(compiled.transformationRecipes?.find(candidate => candidate.sourceStatementIndex === index));
    }
    const ordered = selected.numericBindings.map(binding => ({
      index: compiled.statementMap?.statementIndexByStatementId?.get(binding.recipeId),
      path: binding.parameterPath,
    }));
    expect(ordered).toEqual([4, 10].flatMap(index => ["endPoint.x", "endPoint.y"].map(path => ({ index, path }))));
    for (const sidecar of selected.numericBindings) {
      expect(sidecar.binding.typedExpression?.span).toBeDefined();
      expect(compiled.transformationNumericBindings?.find(binding =>
        binding.recipeId === sidecar.recipeId && binding.parameterPath === sidecar.parameterPath)).toBe(sidecar);
    }
    const sourceIds = new Set([...lookup.values()].map(recipe => recipe.id));
    const materialized = (compiled.runtimeTransformationRecipes ?? []).filter(recipe => !sourceIds.has(recipe.id));
    expect(materialized).toHaveLength(instances ? 2 : 0);
    expect(materialized.every(recipe => recipe.sourceStatementIndex === 8)).toBe(true);
  });
});

describe("declarative transformation language integration", () => {
  it("completes bare transformation targets while preserving ordinary reference completion", () => {
    const targetSource = [
      "nui 1",
      "line A = segment(start: (0, 0), end: (10, 0))",
      "reverse "
    ].join("\n");
    const target = compile(targetSource);
    const targetResult = queryDslCompletion({
      source: { normalizedSource: targetSource, sourceRevision: target.sourceRevision },
      position: targetSource.length,
      semantic: { sourceRevision: target.sourceRevision, compiled: target.compiled }
    });
    expect(targetResult?.category).toBe("transformationTarget");
    expect(targetResult?.candidates.find((candidate) => candidate.label === "A")).toMatchObject({
      sourceText: "A"
    });

    const referenceSource = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = offset(from: "
    ].join("\n");
    const reference = compile(referenceSource);
    const referenceResult = queryDslCompletion({
      source: { normalizedSource: referenceSource, sourceRevision: reference.sourceRevision },
      position: referenceSource.length,
      semantic: { sourceRevision: reference.sourceRevision, compiled: reference.compiled }
    });
    expect(referenceResult?.candidates.find((candidate) => candidate.label === "A")).toMatchObject({
      kind: "geometry"
    });
    expect(referenceResult?.candidates.find((candidate) => candidate.label === "A")?.sourceText).toBeUndefined();
  });

  it("uses the Module export candidate authority for qualified target completion", () => {
    const source = [
      "nui 1",
      "module Dress() {",
      "  line outline = segment(start: (0, 0), end: (10, 0))",
      "  export { outline: outline }",
      "}",
      "instance front = Dress()",
      "reverse front.outline ()"
    ].join("\n");
    const { sourceRevision, compiled } = compile(source);
    const position = source.lastIndexOf("front.") + "front.".length;
    const result = queryDslCompletion({
      source: { normalizedSource: source, sourceRevision },
      position,
      semantic: { sourceRevision, compiled }
    });
    expect(result?.category).toBe("transformationTarget");
    expect(result?.candidates.find((candidate) => candidate.label === "front.outline")).toMatchObject({ kind: "geometry", sourceText: "front.outline" });
    expect(source.slice(result!.replacementRange.from, result!.replacementRange.to)).toBe("front.outline");
  });

  it("offers ordinary members without public stage intelligence", () => {
    const source = [
      "nui 1",
      "line A = segment(start: (0, 0), end: (10, 0))",
      "move A (from: (0, 0), to: (5, 0))",
      "move A (from: A.st, to: (1, 0))"
    ].join("\n");
    const { sourceRevision, compiled } = compile(source);
    const result = queryDslCompletion({
      source: { normalizedSource: source, sourceRevision },
      position: source.indexOf("A.st") + "A.st".length,
      semantic: { sourceRevision, compiled }
    });
    expect(result?.candidates.map((candidate) => candidate.label)).toContain("start");
    expect(result?.candidates.map((candidate) => candidate.label)).not.toEqual(expect.arrayContaining(["base", "final", "as"]));
    const obsolete = source.replace("A.st", "A.shifted");
    const session = createNuiLanguageSession(obsolete);
    const offset = obsolete.indexOf("shifted") + 2;
    expect(session.transformationHover(offset)).toBeNull();
    expect(session.definition(offset)).toBeNull();
  });

  it("uses the shared Pick lifecycle with a bare target replacement", () => {
    const source = [
      "nui 1",
      "line A = segment(start: (0, 0), end: (10, 0))",
      "line B = segment(start: (0, 10), end: (10, 10))",
      "reverse A ()"
    ].join("\n");
    const { sourceRevision, compiled } = compile(source);
    const position = source.lastIndexOf("A") + 1;
    const target = queryDslReferencePickTarget({
      source: { normalizedSource: source, sourceRevision },
      position,
      semantic: { sourceRevision, sourceText: source, compiled }
    });
    expect(target?.syntax).toBe("transformationTarget");
    expect(referencePickSourceForReference({ base: "B" })).toBe("B");
    expect(referencePickSourceForReference({ base: "B" })).toBe("B");
  });

  it("lowers module recipes per instance and keeps prefixes instance-local", () => {
    const source = [
      "nui 1",
      "module Dress() {",
      "  line A = segment(start: (0, 0), end: (10, 0))",
      "  move A (from: (0, 0), to: (5, 0))",
      "  reverse A ()",
      "}",
      "instance one = Dress()",
      "instance two = Dress()"
    ].join("\n");
    const { compiled } = compile(source);
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(compiled.transformationRecipes?.filter((recipe) => recipe.construction === "move")).toHaveLength(1);
    expect(compiled.runtimeTransformationRecipes?.filter((recipe) => recipe.construction === "move")).toHaveLength(2);

    const evaluation = evaluateElements(compiled.document!.elements, {
      transformationRecipes: compiled.runtimeTransformationRecipes,
      sourceExecutionPositionByElementId: compiled.moduleMaterialization?.sourceExecutionPositionByRuntimeElementId
    });
    expect(evaluation.errors).toEqual([]);
    expect([...evaluation.transformationStageGeometry!.keys()].filter((key) => key.endsWith(compiled.runtimeTransformationRecipes![0]!.stageName!))).toHaveLength(2);
    const session = createNuiLanguageSession(source);
    const targetOffset = source.indexOf("move A") + "move ".length;
    expect(session.transformationHover(targetOffset)?.kind).toBe("transformationTarget");
  });

  it("resolves module-qualified transformation targets through materialized exports", () => {
    const source = [
      "nui 1",
      "module Dress() {",
      "  line outline = segment(start: (0, 0), end: (10, 0))",
      "  export { outline: outline }",
      "}",
      "instance front = Dress()",
      "reverse front::outline ()"
    ].join("\n");
    const { compiled } = compile(source);
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const sourceRecipe = compiled.transformationRecipes?.find((recipe) => recipe.construction === "reverse");
    const runtimeRecipe = compiled.runtimeTransformationRecipes?.find((recipe) => recipe.construction === "reverse");
    const sourceTarget = sourceRecipe?.targets[0];
    const runtimeTarget = runtimeRecipe?.targets[0];
    const exportedLine = compiled.moduleMaterialization?.executionStatements.find((entry) =>
      entry.origin?.kind === "moduleBody" && entry.sourceStatementId === "recipe-language:2"
    );

    expect(sourceRecipe).toMatchObject({
      targets: [{ ownerId: "recipe-language:2" }]
    });
    expect(exportedLine?.type).toBe("line");
    expect(sourceTarget?.ownerId).toBe(exportedLine?.sourceStatementId);
    expect(runtimeTarget?.ownerId).toBe(exportedLine?.runtimeElementId);
    expect(runtimeTarget?.ownerId).not.toBe(sourceTarget?.ownerId);

    const evaluation = evaluateElements(compiled.document!.elements, {
      transformationRecipes: compiled.runtimeTransformationRecipes,
      sourceExecutionPositionByElementId: compiled.moduleMaterialization?.sourceExecutionPositionByRuntimeElementId
    });
    expect(evaluation.errors).toEqual([]);
    expect([...evaluation.transformationStageGeometry!.keys()].some((key) => key.endsWith(compiled.runtimeTransformationRecipes![0]!.stageName!))).toBe(true);
  });

  it("uses the public slot for external mutation navigation without changing runtime ownership", () => {
    const source = [
      "nui 1",
      "module Dress() {",
      "  line Edge = segment(start: (0, 0), end: (10, 0))",
      "  line Internal = from(source: Edge)",
      "  export { Visible: Edge }",
      "}",
      "instance front = Dress()",
      "instance back = Dress()",
      "reverse front.Visible ()",
      "line ReadFront = from(source: front.Visible)",
      "line ReadBack = from(source: back.Visible)"
    ].join("\n");
    const session = createNuiLanguageSession(source, { stagedRootScalarReferenceRoles: true });
    const range = (from: number, word: string) => ({ from, to: from + word.length });
    const publicSite = range(source.indexOf("Visible:"), "Visible");
    const backingSite = range(source.indexOf("line Edge") + "line ".length, "Edge");
    const internalSites = [
      range(source.indexOf("source: Edge") + "source: ".length, "Edge"),
      range(source.indexOf("Visible: Edge") + "Visible: ".length, "Edge")
    ];
    const externalSites = [...source.matchAll(/(?:front|back)\.Visible/g)].map(match =>
      range(match.index + match[0].indexOf(".") + 1, "Visible"));
    expect(externalSites).toHaveLength(3);
    const targetOffset = externalSites[0]!.from + 2;
    expect(session.transformationHover(targetOffset)?.kind).toBe("transformationTarget");
    for (const referenceRange of externalSites) {
      expect(session.definition(referenceRange.from + 2)).toMatchObject({ referenceRange, declarationRange: publicSite });
    }
    expect(session.references(targetOffset)?.referenceRanges).toEqual(externalSites);
    expect(session.references(backingSite.from + 2)?.referenceRanges).toEqual(internalSites);
    for (const [position, sites, previous, newText] of [
      [targetOffset, [publicSite, ...externalSites], "Visible", "PublicEdge"],
      [backingSite.from + 2, [backingSite, ...internalSites], "Edge", "BackingEdge"]
    ] as const) {
      const renamed = session.rename(position, newText);
      expect(renamed.status).toBe("ok");
      if (renamed.status !== "ok") throw new Error("expected exact rename plan");
      expect(renamed.plan.edits).toEqual(sites.map(site => ({ ...site, expectedText: previous, newText })));
    }

    const { compiled } = compile(source, true);
    expect(compiled.diagnostics.filter(item => item.severity === "error")).toEqual([]);
    const backing = "recipe-language:2";
    const occurrences = compiled.moduleMaterialization?.executionStatements.filter(item => item.sourceStatementId === backing);
    expect(occurrences).toHaveLength(2);
    expect(occurrences?.[0]?.runtimeElementId).not.toBe(occurrences?.[1]?.runtimeElementId);
    expect(compiled.transformationRecipes?.[0]?.targets.map(item => item.ownerId)).toEqual([backing]);
    expect(compiled.runtimeTransformationRecipes?.[0]?.targets.map(item => item.ownerId))
      .toEqual([occurrences?.[0]?.runtimeElementId]);
    if (!isLastGoodDslDocument(compiled)) throw new Error("expected compiled geometry");
    const evaluation = evaluateElements(compiled.document.elements,
      buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined }));
    expect(evaluation.errors).toEqual([]);
    const geometry = (name: string) => evaluation.computedGeometry.get(
      compiled.document!.elements.find(element => element.name === name)!.id
    );
    expect(geometry("ReadFront")).toMatchObject({ start: { x: 10, y: 0 }, end: { x: 0, y: 0 } });
    expect(geometry("ReadBack")).toMatchObject({ start: { x: 0, y: 0 }, end: { x: 10, y: 0 } });
  });

  it("renames module-local captured values with statement edits only", () => {
    const source = [
      "nui 1",
      "// keep this comment",
      "",
      "module Dress() {",
      "  line A = segment(start: (0, 0), end: (10, 0))",
      "  move A (from: (0, 0), to: (5, 0))",
      "  const shifted: line = A",
      "  line Preview = from(source: shifted)",
      "}",
      "instance dress = Dress()"
    ].join("\n");
    const session = createNuiLanguageSession(source);
    const result = session.rename(source.lastIndexOf("shifted") + 2, "moved");
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.plan.edits).toHaveLength(2);
    let edited = source;
    for (const edit of [...result.plan.edits].sort((left, right) => right.from - left.from)) {
      edited = `${edited.slice(0, edit.from)}${edit.newText}${edited.slice(edit.to)}`;
    }
    expect(edited).toContain("// keep this comment\n\nmodule Dress");
    expect(edited).toContain("const moved: line = A");
    expect(edited).toContain("from(source: moved)");
  });
});

describe("#2829 omitted move destination", () => {
  const source = [
    "nui 1", "point P = coordinate(x: 10, y: 0)",
    "line L = segment(start: (10, 0), end: (20, 0))",
    "move L(from:P,angleDeg:90)"
  ].join("\n");

  it("retains only authored ranges through formatting and canonical serialization", () => {
    const options = { tabSize: 2, insertSpaces: true };
    const edits = queryDslFormatting({ normalizedSource: source, options });
    expect(edits.length).toBeGreaterThan(0);
    const formatted = [...edits].sort((a, b) => b.range.from - a.range.from).reduce(
      (text, { range, newText }) => text.slice(0, range.from) + newText + text.slice(range.to), source
    );
    expect(formatted).toContain("from: P");
    expect(formatted).not.toContain("to:");
    const first = compile(formatted, true).compiled;
    expect(first.diagnostics).toEqual([]);
    const serialized = serializeDocumentToDsl(first.document!, 1);
    expect(serialized).not.toContain("to:");
    for (const text of [formatted, serialized]) {
      const { compiled, sourceRevision } = compile(text, true);
      expect(isLastGoodDslDocument(compiled)).toBe(true);
      expect(compiled.diagnostics).toEqual([]);
      expect(compiled.transformationRecipes?.[0]?.operation).toMatchObject({ kind: "move" });
      expect(compiled.transformationRecipes?.[0]?.operation).not.toHaveProperty("endPoint");
      expect(queryDslReferenceSpellingEdits(
        { normalizedSource: text, sourceRevision }, compiled, text.indexOf("angleDeg") + 2
      )).toEqual({});
    }
  });

  it.each([
    ["to: P", "missing-construction-argument"],
    ["from: P, to: .from", "invalid-source-reference"],
    ["from: P, to: ", "missing-attribute-value"]
  ])("rejects %s rather than treating an explicit destination as omitted", (args, code) => {
    const { compiled } = compile(source.replace("from:P,angleDeg:90", args), true);
    expect(compiled.diagnostics.filter(d => d.severity === "error").map(d => d.code)).toContain(code);
    if (code === "missing-attribute-value") {
      // Empty values are recoverable editor drafts, not omission.
      expect(compiled.transformationRecipes?.[0]?.operation).toHaveProperty("endPoint");
    } else {
      expect(isLastGoodDslDocument(compiled)).toBe(false);
    }
  });
});
