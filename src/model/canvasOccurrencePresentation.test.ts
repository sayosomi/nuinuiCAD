import { AutomationDocument } from "@nuinuicad/nui-language/document";
import { describe, expect, it } from "vitest";
import { evaluateElements } from "../geometry/evaluate";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { canvasShapeSourceFor, pruneCanvasShapeHistory, reconcileCanvasErrorShapes, type CanvasShapeHistory } from "./canvasOccurrencePresentation";

const root = "file:///root.nui";

const evaluateCurrent = (document: AutomationDocument, rootDocumentId = root) => {
  const { currentCompiled } = document.getState();
  const source = canvasShapeSourceFor(currentCompiled, rootDocumentId);
  if (!source || !currentCompiled.document || !currentCompiled.statementMap || currentCompiled.majorVersion !== 1) {
    throw new Error("Expected a current source-backed evaluation");
  }
  const compiledDocument = {
    ...currentCompiled, document: currentCompiled.document, statementMap: currentCompiled.statementMap, majorVersion: currentCompiled.majorVersion
  };
  return {
    source,
    evaluation: evaluateElements(compiledDocument.document.elements, buildEvaluationOptions({ compiledDocument, evaluationLimitIndex: compiledDocument.document.evaluationLimitIndex }))
  };
};

describe("Canvas occurrence presentation", () => {
  it("keeps one surviving shape through a rename and repeated errors, then replaces it on repair", () => {
    const input = (name: string, start: string, length: number) =>
      `nui 1\nline ${name} = segment(start: ${start}, end: (${length}, 0))\nline Healthy = segment(start: (0, 0), end: (0, 10))`;
    const document = AutomationDocument.fromSource(input("Probe", "(0, 0)", 20), true);
    let history: CanvasShapeHistory | undefined;
    const reconcile = () => {
      const current = evaluateCurrent(document);
      const result = reconcileCanvasErrorShapes(history, current.source, current.evaluation);
      history = result.history;
      return { ...result, evaluation: current.evaluation };
    };
    expect(reconcile().retained).toEqual([]);
    document.replaceSource(input("Renamed", "(0, 0)", 20));
    expect(reconcile().retained).toEqual([]);
    document.replaceSource(input("Renamed", "Missing#start", 40));
    const failed = reconcile();
    expect(failed.retained).toEqual([expect.objectContaining({ name: "Renamed", length: 20 })]);
    expect([...failed.evaluation.computedGeometry.values()].map(shape => shape.name)).toEqual(["Healthy"]);
    document.replaceSource(input("Renamed", "OtherMissing#start", 60));
    expect(reconcile().retained).toEqual(failed.retained);
    expect(history?.shapes.size).toBe(2);
    document.replaceSource(input("Renamed", "(0, 0)", 60));
    expect(reconcile().retained).toEqual([]);
    document.replaceSource(input("Renamed", "Missing#start", 70));
    expect(reconcile().retained).toEqual([expect.objectContaining({ name: "Renamed", length: 60 })]);
  });

  it("does not retain a former drawable as an error ghost after it becomes calculation-only", () => {
    const document = AutomationDocument.fromSource("nui 1\nline Probe = segment(start: (0, 0), end: (20, 0))", true);
    const initial = evaluateCurrent(document);
    const {history} = reconcileCanvasErrorShapes(undefined, initial.source, initial.evaluation);
    expect(history.shapes.size).toBe(1);
    const id = [...initial.evaluation.computedGeometry.keys()][0]!;
    document.replaceSource("nui 1\nline Probe = segment(start: Missing#start, end: (20, 0))");
    const failed = evaluateCurrent(document);
    const result = reconcileCanvasErrorShapes(history,failed.source,{...failed.evaluation,calculationOnlyElementIds:new Set([id])});
    expect(result.retained).toEqual([]);
    expect(result.history.shapes.size).toBe(0);
  });

  it("forgets a deleted occurrence even when no evaluation runs before its name is recreated", () => {
    const document = AutomationDocument.fromSource("nui 1\nline Probe = segment(start: (0, 0), end: (20, 0))", true);
    const initial = evaluateCurrent(document);
    const { history } = reconcileCanvasErrorShapes(undefined, initial.source, initial.evaluation);
    document.replaceSource("nui 1\n");
    const afterDeletion = pruneCanvasShapeHistory(history, evaluateCurrent(document).source);
    expect(afterDeletion.shapes.size).toBe(0);
    document.replaceSource("nui 1\nline Probe = segment(start: Missing#start, end: (20, 0))");
    const recreated = evaluateCurrent(document);
    expect(reconcileCanvasErrorShapes(afterDeletion, recreated.source, recreated.evaluation).retained).toEqual([]);
    expect(reconcileCanvasErrorShapes(history, recreated.source, recreated.evaluation).retained).toEqual([]);
    const distinct = evaluateCurrent(document, "file:///other.nui");
    expect(reconcileCanvasErrorShapes(history, distinct.source, distinct.evaluation).retained).toEqual([]);
  });

  it("keeps literal for occurrences distinct and omits collisions and changed iteration domains", () => {
    const source = [
      "nui 1",
      "for i in range(min: 0, max: 1, step: 1) {",
      "  line Probe = segment(start: (i, 0), end: (i, 20))",
      "}"
    ].join("\n");
    const document = AutomationDocument.fromSource(source, true);
    const initial = evaluateCurrent(document);
    const { history } = reconcileCanvasErrorShapes(undefined, initial.source, initial.evaluation);
    const failedSource = source.replace("start: (i, 0)", "start: Missing#start");
    document.replaceSource(failedSource);
    const failed = evaluateCurrent(document);
    const result = reconcileCanvasErrorShapes(history, failed.source, failed.evaluation);
    expect(result.retained.map(shape => shape.kind === "line" && shape.start.x).sort()).toEqual([0, 1]);
    expect(new Set(result.retained.map(shape => shape.elementId)).size).toBe(2);
    const row = failed.evaluation.forGroupGeneratedRows?.[0];
    if (!row) throw new Error("Expected evaluator-owned generated rows");
    const collision = reconcileCanvasErrorShapes(history, failed.source, {
      ...failed.evaluation,
      forGroupGeneratedRows: [...failed.evaluation.forGroupGeneratedRows!, { ...row, iterationIndex: 999 }]
    });
    expect(collision.retained).toHaveLength(1);
    expect(collision.retained.some(shape => shape.elementId === row.generatedElementId)).toBe(false);
    document.replaceSource(failedSource.replace("max: 1", "max: 2"));
    const changed = evaluateCurrent(document);
    expect(reconcileCanvasErrorShapes(result.history, changed.source, changed.evaluation).retained).toEqual([]);
  });
});
