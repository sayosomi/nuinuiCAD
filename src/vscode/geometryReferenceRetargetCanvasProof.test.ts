import { expect, it } from "vitest";
import { queryDslGeometryReferenceRetargetTarget } from "@nuinuicad/nui-language";
import { fixtureFromSource, optionsFor } from "../../test/evaluationParitySupport";
import { projectCanvasLayerPresentation } from "../model/canvasLayerPresentation";
import { evaluateElementsReference } from "../geometry/evaluationEngine";
import { geometryRetargetCanvasCandidateProofs, resolveGeometryRetargetCanvasCandidates } from "./geometryReferenceRetargetCanvasProof";

const raw = [
  "nui 1", "layer Concealed", "line A = segment(start: (0,0), end: (10,0))",
  "line B = segment(start: (0,10), end: (10,10))",
  "namespace Other {", "  line B = segment(start: (0,10), end: (10,10))", "}",
  "point C = coordinate(x: 0, y: 10)",
  "line Hidden in Concealed = segment(start: (0,10), end: (10,10))",
  "if (false) {", "  line Disabled = segment(start: (0,10), end: (10,10))", "}",
  "line PathUse = offset(sources: [A], distance: 1, side: @left, closed: false)",
  "namespace Use {", "  point PointUse = onLine(from: A#start, distance: 1)", "}"
].join("\n");

const sourceProofsFor = () => {
  const fixture = fixtureFromSource(raw, true);
  const compiled = fixture.compiled!.doc;
  const { source, sourceRevision } = compiled.spans.sourceMap;
  const target = queryDslGeometryReferenceRetargetTarget({
    source: { normalizedSource: source, sourceRevision },
    semantic: { compiled, sourceRevision }
  }, raw.indexOf("sources: [A") + "sources: [".length)!;
  return { compiled, target, proofs: geometryRetargetCanvasCandidateProofs(compiled, target) };
};

it("intersects the explicit Source catalogue with the current Canvas's independently compiled visible drawables", () => {
  const { target, proofs } = sourceProofsFor();
  expect(target.candidates.map(candidate => candidate.name).sort()).toEqual(["B", "B", "Hidden"]);
  const fixture = fixtureFromSource(raw, true);
  const compiled = fixture.compiled!.doc;
  const evaluation = evaluateElementsReference(fixture.elements, optionsFor(fixture));
  const layers = projectCanvasLayerPresentation({compiledDocument:compiled,elements:fixture.elements,evaluation});
  const hidden=projectCanvasLayerPresentation({compiledDocument:compiled,elements:fixture.elements,evaluation,hiddenLayerIds:new Set([layers.layers.find(l=>l.name==="Concealed")!.id])});
  const chosen = resolveGeometryRetargetCanvasCandidates({ proofs, compiled, evaluation, evaluationIsCurrent: true,canvasLayerPresentation:hidden });
  expect(chosen.map(({proof}) => target.candidates[proof.candidateIndex]!.referencePaths[0]).sort()).toEqual(["B", "Other::B"]);
  const ids = chosen.map(candidate => candidate.geometry.elementId);
  expect(new Set(ids).size).toBe(2);
  expect(ids).toEqual(chosen.map(({proof}) => compiled.sourceElementsByStatementIndex.get(proof.statementIndex)?.id));
});

it("does not allow a stale frame, ambiguous catalogue entry, or changed physical owner to supply a choice", () => {
  const { target, compiled, proofs } = sourceProofsFor();
  const fixture = fixtureFromSource(raw, true);
  const evaluation = evaluateElementsReference(fixture.elements, optionsFor(fixture));
  const layers = projectCanvasLayerPresentation({compiledDocument:fixture.compiled!.doc,elements:fixture.elements,evaluation});
  const hidden=projectCanvasLayerPresentation({compiledDocument:fixture.compiled!.doc,elements:fixture.elements,evaluation,hiddenLayerIds:new Set([layers.layers.find(l=>l.name==="Concealed")!.id])});
  const input = { proofs, compiled: fixture.compiled!.doc, evaluation, evaluationIsCurrent: true,canvasLayerPresentation:hidden };
  expect(geometryRetargetCanvasCandidateProofs(compiled, { ...target, sourceRevision: target.sourceRevision + 1 })).toEqual([]);
  expect(resolveGeometryRetargetCanvasCandidates({ ...input, evaluationIsCurrent: false })).toEqual([]);
  expect(resolveGeometryRetargetCanvasCandidates({ ...input, proofs: [...proofs, proofs[0]!] })).toEqual([]);
  expect(resolveGeometryRetargetCanvasCandidates({ ...input, proofs: [{ ...proofs[0]!, from: proofs[0]!.from + 1 }] })).toEqual([]);
  const [first, second] = resolveGeometryRetargetCanvasCandidates(input);
  const computedGeometry = new Map(evaluation.computedGeometry);
  computedGeometry.set(first!.geometry.elementId, second!.geometry);
  const newChoices = resolveGeometryRetargetCanvasCandidates({ ...input, evaluation: { ...evaluation, computedGeometry } });
  expect(newChoices.map(choice => choice.proof)).toEqual([second!.proof]);
});
