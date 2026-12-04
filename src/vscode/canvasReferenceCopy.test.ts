import { describe, expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, type CompiledDslDocument } from "@nuinuicad/nui-language";
import { canvasPresentationEligibleElementIds } from "../geometry/canvasDrawingBounds";
import { evaluateElements } from "../geometry/evaluate";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { referencePickCandidateForSelectedElement, referencePickCandidates } from "../model/referencePickCandidates";
import { canvasReferenceCopyLeavesForCandidate } from "./canvasReferenceCopy";
import { buildImportedRevealFreshnessFixture, importedRevealRootSource } from "./testSupport/importedRevealFreshnessFixture";

const compile = (source: string) => {
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 1 });
  const compiled = compileDslDocument(source, {
    preparsed: parsed,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `copy-reference:${index}`]))
  });
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  return compiled;
};

const setup = (compiled: CompiledDslDocument) => {
  if (!compiled.document || !compiled.statementMap || !compiled.majorVersion) throw new Error("invalid copy fixture");
  const { elements, visibilityProfiles, activeVisibilityProfileId } = compiled.document;
  const evaluation = evaluateElements(elements, buildEvaluationOptions({
    compiledDocument: { ...compiled, document: compiled.document, statementMap: compiled.statementMap, majorVersion: compiled.majorVersion },
    evaluationLimitIndex: undefined
  }));
  expect(evaluation.errors).toEqual([]);
  const eligible = canvasPresentationEligibleElementIds({
    elements, visibilityProfiles, activeVisibilityProfileId, evaluation, showCanvasPoints: true
  });
  const select = (id: string) => referencePickCandidateForSelectedElement({
    compiled, evaluation, selectedElementId: id, canvasEligibleElementIds: eligible
  });
  return { elements, evaluation, eligible, select };
};

describe("#1761 canonical Canvas reference copy leaves", () => {
  it("keeps canonical text, one leaf per property and no duplicates", () => {
    const { elements, select } = setup(compile([
      "nui 1", "point A = coordinate(x: 0, y: 0)", "group Front {",
      "  line Seam = segment(start: (0, 0), end: (20, 0))", "}"
    ].join("\n")));
    const candidate = select(elements.find(element => element.name === "Seam")!.id)!;
    expect(candidate).toBeTruthy();
    const leaves = canvasReferenceCopyLeavesForCandidate(candidate);
    expect(leaves.map(leaf => leaf.sourceText)).toEqual(expect.arrayContaining([
      "Front::Seam", "Front::Seam.start", "Front::Seam.end",
      "Front::Seam.length", "Front::Seam.startPoint.x", "Front::Seam.endPoint.y"
    ]));
    expect(leaves.some(leaf => leaf.sourceText === "Front::Seam.radius")).toBe(false);
    expect(new Set(leaves.map(leaf => leaf.key)).size).toBe(leaves.length);
    expect(canvasReferenceCopyLeavesForCandidate({
      ...candidate, options: [...candidate.options, ...candidate.options]
    })).toEqual(leaves);
    expect(canvasReferenceCopyLeavesForCandidate({
      ...candidate, authority: { status: "unverified", reason: "No insertion destination" }
    })).toEqual(leaves);
    expect(canvasReferenceCopyLeavesForCandidate(null)).toEqual([]);

    expect(canvasReferenceCopyLeavesForCandidate(select(elements.find(element => element.name === "A")!.id))
      .map(leaf => leaf.sourceText)).toEqual(["A", "A.x", "A.y"]);
  });

  it("projects the existing canonical references for a curve, local export, nested group and extract parts", () => {
    const compiled = compile([
      "nui 1",
      "line L = segment(start: (0, 0), end: (100, 0))",
      "point Cut = coordinate(x: 40, y: 0)",
      "extract E(source: L, parts: [lower: start..Cut, upper: Cut..end])",
      "move E::lower(from: (0, 0), to: (0, 8))",
      "move E::upper(from: (40, 0), to: (40, 12))",
      "curve Curve = bezier(start: (0, 20), end: (20, 20), startAngle: 0, startLength: 5, endAngle: 180, endLength: 5)",
      "group Outer {",
      "  group Inner {",
      "    line Seam = segment(start: (0, 30), end: (40, 30))",
      "  }",
      "}",
      "module M() {",
      "  export line Public = segment(start: (0, 40), end: (20, 40))",
      "}",
      "instance X = M()"
    ].join("\n"));
    const { evaluation, select } = setup(compiled);
    const browse = referencePickCandidates({ compiled, evaluation, target: null });
    const expected = ["L", "E::lower", "E::upper", "Curve", "Outer::Inner::Seam", "X::Public"];
    for (const base of expected) {
      const candidate = browse.find(row => row.options.some(option => option.reference.base === base));
      expect(candidate, base).toBeDefined();
      const selected = select(candidate!.elementId);
      expect(selected?.options, base).toEqual(candidate!.options);
      const texts = canvasReferenceCopyLeavesForCandidate(selected).map(leaf => leaf.sourceText);
      expect(texts, base).toEqual(expect.arrayContaining([base, `${base}.start`, `${base}.length`]));
      expect(texts.every(text => text === base || text.startsWith(`${base}.`))).toBe(true);
    }
  });

  it("preserves separate imported instances and refuses private geometry without hiding valid exports", async () => {
    const { compiled } = await buildImportedRevealFreshnessFixture(
      `${importedRevealRootSource}\ngroup Back {\n  instance Other = lib::Panel(value: 40)\n}`
    );
    const { elements, evaluation, eligible, select } = setup(compiled);
    const browse = referencePickCandidates({ compiled, evaluation, target: null });
    for (const path of ["Direct::Outline", "Back::Other::Outline"]) {
      const row = browse.find(candidate => candidate.options.some(option => option.reference.base === path));
      expect(row).toBeDefined();
      const candidate = select(row!.elementId);
      expect(candidate?.options).toEqual(row!.options);
      expect(canvasReferenceCopyLeavesForCandidate(candidate).map(leaf => leaf.sourceText))
        .toEqual([path, `${path}.x`, `${path}.y`]);
    }
    const [direct, other] = ["Direct::Outline", "Back::Other::Outline"].map(path =>
      select(browse.find(row => row.options.some(option => option.reference.base === path))!.elementId)!);
    expect(direct.identity.runtimeElementId).not.toBe(other.identity.runtimeElementId);
    expect(direct.identity.instancePath).not.toEqual(other.identity.instancePath);
    expect(direct.identity.sourceStatementId).toEqual(other.identity.sourceStatementId);
    expect(direct.identity.sourceDocumentId).toEqual(other.identity.sourceDocumentId);
    const privateElements = elements.filter(element => element.name === "Base" && eligible.has(element.id));
    expect(privateElements).toHaveLength(2);
    expect(privateElements.every(element => select(element.id) === null)).toBe(true);
  });
});
