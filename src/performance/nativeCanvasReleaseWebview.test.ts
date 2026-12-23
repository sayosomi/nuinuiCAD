import { describe, expect, it } from "vitest";
import { emptyEvaluationResult } from "../geometry/evaluationEngine";
import { NativeCanvasReleaseWebview } from "./nativeCanvasReleaseWebview";
import { diagnoseNativeReleaseSourceChange, nativeReleaseSourceChangeIsIsolated } from "./nativeCanvasReleaseGeometry";

const rootUri = "file:///fixture/root.nui";
const before = { rootUri, documentVersion: 7 };
const after = { rootUri, documentVersion: 8, sourceRevision: 8, graphRevision: 5, evaluationRequestRevision: 6 };
const originalSource = "nui 1\npoint DragPoint = coordinate(x: 0, y: 0)";
const next = originalSource.replace("x: 0", "x: 12");
const observedOriginalSource = `nui 1

const benchOffset: number = 6

namespace Benchmark {
  point DragPoint = coordinate(
    x: 0,
    y: 0
  )

  point CurveEnd = offset(
    from: DragPoint,
    dx: 120,
    dy: 40
  )

  line Baseline = segment(
    start: DragPoint,
    end: CurveEnd
  )

  curve DragCurve = bezier(
    start: DragPoint,
    end: CurveEnd,
    startAngle: 25,
    startLength: 45,
    endAngle: 200,
    endLength: 40
  )

  line DependentOffset = offset(
    sources: [DragCurve],
    distance: benchOffset,
    side: @left,
    closed: false,
    suppressTrimWarnings: true
  )
}
`;
const observedCandidateSource = observedOriginalSource
  .replace("x: 0,", "x: 12,")
  .replace("y: 0\n  )", "y: -8,\n  )");
const observedBezierCandidateSource = observedOriginalSource
  .replace("startAngle: 25,", "startAngle: 27.105987557857304,")
  .replace("startLength: 45,", "startLength: 59.296690957024595,")
  .replace("endLength: 40\n  )", "endLength: 40,\n  )");
const source = (candidate: string) => nativeReleaseSourceChangeIsIsolated(originalSource, candidate, "coordinate");
const expectPredicateDecision = (
  original: string, candidate: string, scenario: "coordinate" | "offset" | "bezier", expected: boolean
) => {
  const accepted = nativeReleaseSourceChangeIsIsolated(original, candidate, scenario);
  const diagnostic = diagnoseNativeReleaseSourceChange(original, candidate, scenario);
  expect(diagnostic.predicateAccepted).toBe(accepted);
  expect(accepted).toBe(expected);
  return diagnostic;
};
const evaluation = emptyEvaluationResult([]);

describe("native release capture Webview boundary", () => {
  it("accepts the exact native smoke coordinate Source change with its canonical trailing comma", () => {
    expect(nativeReleaseSourceChangeIsIsolated(observedOriginalSource, observedCandidateSource, "coordinate")).toBe(true);
    expect(diagnoseNativeReleaseSourceChange(observedOriginalSource, observedCandidateSource, "coordinate"))
      .toMatchObject({
        originalRegexMatched: true,
        candidateRegexMatched: true,
        numericValidationFailed: false,
        numericValuesChanged: true,
        maskedSourcesEqual: true,
        predicateAccepted: true,
        predicateRejectionCondition: null
      });
  });

  it("accepts the exact native smoke Bézier Source change with its canonical trailing comma", () => {
    expect(nativeReleaseSourceChangeIsIsolated(observedOriginalSource, observedBezierCandidateSource, "bezier")).toBe(true);
    expect(diagnoseNativeReleaseSourceChange(observedOriginalSource, observedBezierCandidateSource, "bezier"))
      .toMatchObject({
        originalRegexMatched: true,
        candidateRegexMatched: true,
        numericValidationFailed: false,
        numericValuesChanged: true,
        maskedSourcesEqual: true,
        predicateAccepted: true,
        predicateRejectionCondition: null
      });
  });

  it.each([
    { document: before, elementId: "other", condition: "element-id-mismatch" },
    { document: { ...before, rootUri: "file:///other.nui" }, elementId: "point", condition: "root-uri-mismatch" },
    { document: { ...before, documentVersion: 6 }, elementId: "point", condition: "document-version-mismatch" }
  ])("records $condition as an attempt, not an admitted operation", ({ document, elementId, condition }) => {
    const capture = new NativeCanvasReleaseWebview("capture-1", () => 1, true);
    const target = { identity: "target-1", tagName: "DIV", id: "canvas" };
    capture.beginTrial({
      scenario: "coordinate", phase: "measured", trial: 1, pointerId: 10_001,
      target, start: { x: 10, y: 20 }, end: { x: 18, y: 27 }, initialDocument: before, elementId: "point"
    });
    const trace = capture.arm({ document: before, originalSource, elementId: "point", expectedGeometry: () => true, expectedSource: source });
    const rejected = capture.takeReleaseCommit({ document, elementId, operationId: -12, source: next });
    expect(rejected).toBeNull();
    expect(trace.failure).toBeNull();
    capture.recordTerminalFailure("No matching Source/ACK/graph/Rust/frame before timeout");
    capture.close(trace);
    expect(capture.diagnosticSnapshot()).toMatchObject({
      identity: { runId: "capture-1", scenario: "coordinate", phase: "measured", trial: 1,
        pointerId: 10_001, target, operationId: null },
      pipeline: {
        correlation: { operationId: null },
        commitPost: { status: "rejected", condition, observations: [expect.objectContaining({
          status: "rejected", condition, identity: { operationId: -12, rootUri: document.rootUri,
            documentVersion: document.documentVersion, elementId }
        })] },
        nativeSource: { status: "not-observed" },
        terminalFailure: "No matching Source/ACK/graph/Rust/frame before timeout"
      }
    });
  });

  it("keeps the admitted identity after duplicate and foreign attempts without hiding their diagnostics", () => {
    const capture = new NativeCanvasReleaseWebview("capture-1", () => 1, true);
    const target = { identity: "target-1", tagName: "DIV", id: "canvas" };
    capture.beginTrial({
      scenario: "coordinate", phase: "measured", trial: 1, pointerId: 10_001,
      target, start: { x: 10, y: 20 }, end: { x: 18, y: 27 }, initialDocument: before, elementId: "point"
    });
    const trace = capture.arm({ document: before, originalSource, elementId: "point", expectedGeometry: () => true, expectedSource: source });
    expect(capture.takeReleaseCommit({ document: before, elementId: "point", operationId: -12, source: next }))
      .toEqual({ runId: "capture-1", purpose: "release" });
    expect(capture.takeReleaseCommit({ document: before, elementId: "point", operationId: -12, source: next })).toBeNull();
    expect(capture.takeReleaseCommit({
      document: { rootUri: "file:///other.nui", documentVersion: 91 },
      elementId: "other", operationId: -99, source: next
    })).toBeNull();
    expect(trace.failure).toBeNull();
    const snapshot = capture.diagnosticSnapshot();
    expect(snapshot?.identity.operationId).toBe(-12);
    expect(snapshot?.pipeline.correlation.operationId).toBe(-12);
    expect(snapshot?.pipeline.commitPost.observations).toEqual([
      expect.objectContaining({ status: "observed", identity: expect.objectContaining({ operationId: -12 }) }),
      expect.objectContaining({ status: "rejected", condition: "already-posted", identity: expect.objectContaining({ operationId: -12 }) }),
      expect.objectContaining({ status: "rejected", condition: "already-posted",
        identity: { operationId: -99, rootUri: "file:///other.nui", documentVersion: 91, elementId: "other" } })
    ]);
    capture.close(trace);
    expect(capture.diagnosticSnapshot()?.identity.operationId).toBe(-12);
    expect(capture.diagnosticSnapshot()?.pipeline.correlation.operationId).toBe(-12);
  });

  it("records exact source isolation evidence only when the smoke predicate rejects", () => {
    const capture = new NativeCanvasReleaseWebview("capture-1", () => 1, true);
    const target = { identity: "target-1", tagName: "DIV", id: "canvas" };
    capture.beginTrial({
      scenario: "coordinate", phase: "measured", trial: 1, pointerId: 10_001,
      target, start: { x: 10, y: 20 }, end: { x: 18, y: 27 }, initialDocument: before, elementId: "point"
    });
    const candidate = `${next}\nconst unrelated: number = 1`;
    const trace = capture.arm({
      document: before, originalSource, elementId: "point", expectedGeometry: () => true,
      expectedSource: source
    });

    expect(capture.takeReleaseCommit({ document: before, elementId: "point", operationId: -12, source: candidate })).toBeNull();
    capture.close(trace);

    const snapshot = capture.diagnosticSnapshot();
    expect(snapshot?.identity.operationId).toBeNull();
    expect(snapshot?.pipeline.commitPost).toMatchObject({
      status: "rejected", condition: "expected-Source-change-rejected",
      identity: { operationId: -12, rootUri: before.rootUri, documentVersion: before.documentVersion, elementId: "point" }
    });
    expect(snapshot?.sourcePredicate).toEqual(diagnoseNativeReleaseSourceChange(originalSource, candidate, "coordinate"));
    expect(snapshot?.sourcePredicate).toMatchObject({
      originalSource, candidateSource: candidate,
      originalRegexMatched: true, candidateRegexMatched: true,
      numericArguments: {
        original: [{ raw: "0", numericValue: 0, valid: true }, { raw: "0", numericValue: 0, valid: true }],
        candidate: [{ raw: "12", numericValue: 12, valid: true }, { raw: "0", numericValue: 0, valid: true }]
      },
      numericValidationPerformed: true, numericValidationFailed: false,
      candidateUnchanged: false, maskedSourcesEqual: false,
      predicateAccepted: false, predicateRejectionCondition: "masked-source-mismatch"
    });
    expect(snapshot?.sourcePredicate?.originalMaskedSource).toBe(originalSource.replace("x: 0", "x: <arg>").replace("y: 0", "y: <arg>"));
    expect(snapshot?.sourcePredicate?.candidateMaskedSource).toBe(candidate.replace("x: 12", "x: <arg>").replace("y: 0", "y: <arg>"));
  });

  it("excludes pointer and pipeline events that cannot correlate to the active trial", () => {
    const capture = new NativeCanvasReleaseWebview("capture-1", () => 1, true);
    const target = { identity: "target-1", tagName: "DIV", id: "canvas" };
    capture.beginTrial({
      scenario: "coordinate", phase: "measured", trial: 1, pointerId: 10_001,
      target, start: { x: 10, y: 20 }, end: { x: 18, y: 27 }, initialDocument: before, elementId: "point"
    });
    capture.observePointerDispatch({
      type: "pointerdown", pointerId: 99, target, clientX: 10, clientY: 20, buttons: 1,
      dispatchReturned: true, defaultPrevented: false
    });
    capture.observeCanvasPointer({ stage: "handler-reached", eventType: "pointerdown", pointerId: 99 });
    const trace = capture.arm({ document: before, originalSource, elementId: "point", expectedGeometry: () => true, expectedSource: source });
    capture.observeSource({ ...after, rootUri: "file:///unrelated.nui" }, next);
    capture.observeAck(-99, 8, false);
    capture.observeGraph({ ...after, rootUri: "file:///unrelated.nui" }, next);
    capture.observeRustReady({ ...after, rootUri: "file:///unrelated.nui" });
    capture.close(trace);

    const snapshot = capture.diagnosticSnapshot();
    expect(snapshot?.pointerDispatches).toEqual([]);
    expect(snapshot?.canvasObservations).toEqual([]);
    expect(snapshot?.pipeline.nativeSource.status).toBe("not-observed");
    expect(snapshot?.pipeline.hostAcknowledgement.status).toBe("not-observed");
    expect(snapshot?.pipeline.graph.status).toBe("not-observed");
    expect(snapshot?.pipeline.rustResult.status).toBe("not-observed");
  });

  it("admits only one expected target and mutation at the armed root and version", () => {
    const capture = new NativeCanvasReleaseWebview("capture-1", () => 1);
    const trace = capture.arm({ document: before, originalSource, elementId: "point", expectedGeometry: () => true, expectedSource: source });
    const request = { document: before, elementId: "point", operationId: -12, source: next };
    expect(capture.takeReleaseCommit({ ...request, source: next + "\nconst junk: number = 2" })).toBeNull();
    expect(capture.takeReleaseCommit({ ...request, elementId: "other" })).toBeNull();
    expect(capture.takeReleaseCommit({ ...request, document: { ...before, documentVersion: 6 } })).toBeNull();
    expect(capture.takeReleaseCommit(request)).toEqual({ runId: "capture-1", purpose: "release" });
    expect(capture.takeReleaseCommit(request)).toBeNull();
    capture.close(trace);
    expect(capture.takeReleaseCommit(request)).toBeNull();
  });

  it("settles only the matching Rust formal frame after rAF, independent of a late Host ACK", () => {
    let clock = 0;
    const capture = new NativeCanvasReleaseWebview("capture-1", () => ++clock);
    capture.observeSource(before, originalSource);
    const trace = capture.arm({ document: before, originalSource, elementId: "point", expectedGeometry: () => true, expectedSource: source });
    capture.takeReleaseCommit({ document: before, elementId: "point", operationId: -12, source: next });
    capture.observeSource(after, next);
    capture.invalidateGraph(after); // Normal building before the matched publication.
    capture.observeGraph(after, next);
    capture.observeRustReady(after);
    capture.invalidateGraph(before); // A stale predecessor must not revoke the new graph.
    capture.invalidateGraph({ ...after, rootUri: "file:///unrelated.nui" });
    const frameCallbacks: Array<() => void> = [];
    capture.observeFormalDraw(after, evaluation, callback => frameCallbacks.push(callback));
    expect(trace.complete()).toBeNull();
    expect(capture.settled()).toBeNull();
    frameCallbacks.splice(0).forEach(callback => callback());
    expect(capture.settled()?.document).toMatchObject({ documentVersion: 8, text: next });
    expect(trace.complete()).toBeNull();
    capture.observeAck(-12, 8, true);
    const measured = trace.complete();
    expect(measured?.webview.releaseToHostAckMs).toBeGreaterThan(measured?.webview.releaseToFrameMs ?? Infinity);
    const host = {
      operationId: -12, documentVersion: 8, graphRevision: 5,
      authorityAndPatchMs: 4, editorEditMs: 5, commitToDocumentChangeMs: 6, documentChangeToGraphMs: 7, rustRequests: []
    };
    capture.observeHostEvidence("different-run", host);
    capture.observeHostEvidence(capture.runId, { ...host, operationId: -99 });
    expect(capture.hostEvidenceFor(trace, 8, 5)).toBeNull();
    capture.observeHostEvidence(capture.runId, host);
    expect(capture.hostEvidenceFor(trace, 9, 5)).toBeNull();
    expect(capture.hostEvidenceFor(trace, 8, 6)).toBeNull();
    expect(capture.hostEvidenceFor(trace, 8, 5)).toEqual(host);
  });

  it.each(["before rAF", "before late ACK"] as const)(
    "revokes the matched graph for a same-version dependency invalidation %s", order => {
      let clock = 0;
      const capture = new NativeCanvasReleaseWebview("capture-1", () => ++clock);
      capture.observeSource(before, originalSource);
      const trace = capture.arm({
        document: before, originalSource, elementId: "point", expectedGeometry: () => true, expectedSource: source
      });
      capture.takeReleaseCommit({ document: before, elementId: "point", operationId: -12, source: next });
      capture.observeSource(after, next);
      capture.observeGraph(after, next);
      capture.observeRustReady(after);
      if (order === "before rAF") capture.observeAck(-12, 8, true);
      const callbacks: Array<() => void> = [];
      capture.observeFormalDraw(after, evaluation, callback => callbacks.push(callback));
      expect(callbacks).toHaveLength(2);
      const advanceFrame = () => callbacks.splice(0).forEach(callback => callback());
      if (order === "before late ACK") {
        advanceFrame();
        expect(capture.settled()).not.toBeNull();
      }
      expect(trace.complete()).toBeNull();

      capture.invalidateGraph(after);
      expect(capture.settled()).toBeNull();
      if (order === "before rAF") advanceFrame();
      else capture.observeAck(-12, 8, true);

      expect(trace.complete()).toBeNull();
      expect(trace.failure).toBe("graph invalidated before release sample completed");
      expect(capture.settled()).toBeNull();
    }
  );

  it("accepts coordinate and offset changes with or without the final comma", () => {
    const coordinateWithoutComma = observedOriginalSource
      .replace("x: 0,", "x: 12,")
      .replace("y: 0\n  )", "y: -8\n  )");
    const coordinateOriginalWithComma = observedOriginalSource.replace("y: 0\n  )", "y: 0,\n  )");
    const coordinateBothWithComma = coordinateOriginalWithComma
      .replace("x: 0,", "x: 12,")
      .replace("y: 0,\n  )", "y: -8,\n  )");

    const offsetWithoutComma = "nui 1\npoint CurveEnd = offset(\n  from: DragPoint,\n  dx: 120,\n  dy: 40\n)";
    const offsetWithComma = offsetWithoutComma.replace("dy: 40\n)", "dy: 40,\n)");
    const offsetChangedWithoutComma = offsetWithoutComma.replace("dx: 120", "dx: 132");
    const offsetChangedWithComma = offsetWithComma.replace("dx: 120", "dx: 132");
    const offsetChangedWithNewComma = offsetWithoutComma
      .replace("dx: 120", "dx: 132")
      .replace("dy: 40\n)", "dy: 40,\n)");

    const acceptedPairs: Array<[string, string, "coordinate" | "offset"]> = [
      [observedOriginalSource, coordinateWithoutComma, "coordinate"],
      [observedOriginalSource, observedCandidateSource, "coordinate"],
      [coordinateOriginalWithComma, coordinateBothWithComma, "coordinate"],
      [offsetWithoutComma, offsetChangedWithoutComma, "offset"],
      [offsetWithoutComma, offsetChangedWithNewComma, "offset"],
      [offsetWithComma, offsetChangedWithComma, "offset"]
    ];
    for (const [original, candidate, scenario] of acceptedPairs) {
      const accepted = nativeReleaseSourceChangeIsIsolated(original, candidate, scenario);
      const diagnosis = diagnoseNativeReleaseSourceChange(original, candidate, scenario);
      expect(accepted).toBe(true);
      expect(diagnosis.predicateAccepted).toBe(accepted);
      expect(diagnosis.numericValuesChanged).toBe(true);
      expect(diagnosis.maskedSourcesEqual).toBe(true);
    }
  });

  it("rejects comma-only changes, changed offset anchors, and edits to other calls", () => {
    const commaOnly = originalSource.replace("y: 0)", "y: 0,)");
    const commaOnlyDiagnosis = diagnoseNativeReleaseSourceChange(originalSource, commaOnly, "coordinate");
    expect(nativeReleaseSourceChangeIsIsolated(originalSource, commaOnly, "coordinate")).toBe(false);
    expect(commaOnlyDiagnosis).toMatchObject({
      originalRegexMatched: true, candidateRegexMatched: true, numericValuesChanged: false,
      maskedSourcesEqual: true, predicateAccepted: false,
      predicateRejectionCondition: "numeric-values-unchanged"
    });

    const numericSpellingOnly = originalSource.replace("x: 0", "x: 0.0");
    const numericSpellingDiagnosis = diagnoseNativeReleaseSourceChange(originalSource, numericSpellingOnly, "coordinate");
    expect(nativeReleaseSourceChangeIsIsolated(originalSource, numericSpellingOnly, "coordinate")).toBe(false);
    expect(numericSpellingDiagnosis).toMatchObject({
      originalRegexMatched: true, candidateRegexMatched: true, numericValuesChanged: false,
      maskedSourcesEqual: true, predicateAccepted: false,
      predicateRejectionCondition: "numeric-values-unchanged"
    });

    const offsetOriginal = "nui 1\npoint CurveEnd = offset(from: DragPoint, dx: 120, dy: 40)";
    const offsetChanged = offsetOriginal.replace("dx: 120", "dx: 132");
    const changedAnchor = offsetChanged.replace("from: DragPoint", "from: Other");
    const anchorDiagnosis = diagnoseNativeReleaseSourceChange(offsetOriginal, changedAnchor, "offset");
    expect(nativeReleaseSourceChangeIsIsolated(offsetOriginal, changedAnchor, "offset")).toBe(false);
    expect(anchorDiagnosis).toMatchObject({ candidateRegexMatched: false, predicateAccepted: false,
      predicateRejectionCondition: "candidate-regex-mismatch" });

    const otherCallChanged = observedCandidateSource.replace("dx: 120", "dx: 121");
    const otherCallDiagnosis = diagnoseNativeReleaseSourceChange(observedOriginalSource, otherCallChanged, "coordinate");
    expect(nativeReleaseSourceChangeIsIsolated(observedOriginalSource, otherCallChanged, "coordinate")).toBe(false);
    expect(otherCallDiagnosis).toMatchObject({ numericValuesChanged: true, maskedSourcesEqual: false,
      predicateAccepted: false, predicateRejectionCondition: "masked-source-mismatch" });

    const doubleComma = observedCandidateSource.replace("y: -8,\n  )", "y: -8,,\n  )");
    const doubleCommaDiagnosis = diagnoseNativeReleaseSourceChange(observedOriginalSource, doubleComma, "coordinate");
    expect(nativeReleaseSourceChangeIsIsolated(observedOriginalSource, doubleComma, "coordinate")).toBe(false);
    expect(doubleCommaDiagnosis).toMatchObject({ candidateRegexMatched: false, predicateAccepted: false,
      predicateRejectionCondition: "candidate-regex-mismatch" });
  });

  it("accepts only DragCurve start-parameter changes with either final-comma form", () => {
    const changedWithoutComma = observedOriginalSource
      .replace("startAngle: 25,", "startAngle: 30,")
      .replace("startLength: 45,", "startLength: 50,");
    const originalWithComma = observedOriginalSource.replace("endLength: 40\n  )", "endLength: 40,\n  )");
    const changedWithComma = originalWithComma
      .replace("startAngle: 25,", "startAngle: 30,")
      .replace("startLength: 45,", "startLength: 50,");

    for (const [original, candidate] of [
      [observedOriginalSource, changedWithoutComma],
      [observedOriginalSource, observedBezierCandidateSource],
      [originalWithComma, changedWithComma]
    ]) {
      const diagnosis = expectPredicateDecision(original, candidate, "bezier", true);
      expect(diagnosis.numericValuesChanged).toBe(true);
      expect(diagnosis.maskedSourcesEqual).toBe(true);
      expect(diagnosis.predicateRejectionCondition).toBeNull();
    }
  });

  it("rejects Bézier no-ops, invalid values, multiple commas, and changed references or end parameters", () => {
    const unchanged = expectPredicateDecision(observedOriginalSource, observedOriginalSource, "bezier", false);
    expect(unchanged.predicateRejectionCondition).toBe("candidate-unchanged");

    const commaOnly = observedOriginalSource.replace("endLength: 40\n  )", "endLength: 40,\n  )");
    const commaOnlyDiagnosis = expectPredicateDecision(observedOriginalSource, commaOnly, "bezier", false);
    expect(commaOnlyDiagnosis).toMatchObject({ numericValuesChanged: false, maskedSourcesEqual: true,
      predicateRejectionCondition: "numeric-values-unchanged" });

    const numericSpellingOnly = observedOriginalSource.replace("startAngle: 25,", "startAngle: 25.0,");
    const spellingDiagnosis = expectPredicateDecision(observedOriginalSource, numericSpellingOnly, "bezier", false);
    expect(spellingDiagnosis).toMatchObject({ numericValuesChanged: false, maskedSourcesEqual: true,
      predicateRejectionCondition: "numeric-values-unchanged" });

    const invalid = observedOriginalSource.replace("startAngle: 25,", "startAngle: ..,");
    const invalidDiagnosis = expectPredicateDecision(observedOriginalSource, invalid, "bezier", false);
    expect(invalidDiagnosis).toMatchObject({ candidateRegexMatched: true, numericValidationFailed: true,
      predicateRejectionCondition: "invalid-numeric-argument" });

    const multipleCommas = observedBezierCandidateSource.replace("endLength: 40,\n  )", "endLength: 40,,\n  )");
    const commaDiagnosis = expectPredicateDecision(observedOriginalSource, multipleCommas, "bezier", false);
    expect(commaDiagnosis).toMatchObject({ candidateRegexMatched: false,
      predicateRejectionCondition: "candidate-regex-mismatch" });

    const changedStartReference = observedBezierCandidateSource.replace(
      "curve DragCurve = bezier(\n    start: DragPoint,",
      "curve DragCurve = bezier(\n    start: OtherPoint,"
    );
    const startReferenceDiagnosis = expectPredicateDecision(observedOriginalSource, changedStartReference, "bezier", false);
    expect(startReferenceDiagnosis).toMatchObject({ candidateRegexMatched: false,
      predicateRejectionCondition: "candidate-regex-mismatch" });

    const changedEndReference = observedBezierCandidateSource.replace(
      "curve DragCurve = bezier(\n    start: DragPoint,\n    end: CurveEnd,",
      "curve DragCurve = bezier(\n    start: DragPoint,\n    end: OtherCurveEnd,"
    );
    const endReferenceDiagnosis = expectPredicateDecision(observedOriginalSource, changedEndReference, "bezier", false);
    expect(endReferenceDiagnosis).toMatchObject({ candidateRegexMatched: false,
      predicateRejectionCondition: "candidate-regex-mismatch" });

    const changedEndAngle = observedOriginalSource
      .replace("startAngle: 25,", "startAngle: 30,")
      .replace("endAngle: 200,", "endAngle: 201,");
    const endAngleDiagnosis = expectPredicateDecision(observedOriginalSource, changedEndAngle, "bezier", false);
    expect(endAngleDiagnosis).toMatchObject({ numericValuesChanged: true, maskedSourcesEqual: false,
      predicateRejectionCondition: "masked-source-mismatch" });

    const changedEndLength = observedOriginalSource
      .replace("startAngle: 25,", "startAngle: 30,")
      .replace("endLength: 40\n  )", "endLength: 41\n  )");
    const endLengthDiagnosis = expectPredicateDecision(observedOriginalSource, changedEndLength, "bezier", false);
    expect(endLengthDiagnosis).toMatchObject({ numericValuesChanged: true, maskedSourcesEqual: false,
      predicateRejectionCondition: "masked-source-mismatch" });

    const unrelatedEdit = observedBezierCandidateSource.replace("x: 0,", "x: 1,");
    const unrelatedDiagnosis = expectPredicateDecision(observedOriginalSource, unrelatedEdit, "bezier", false);
    expect(unrelatedDiagnosis).toMatchObject({ numericValuesChanged: true, maskedSourcesEqual: false,
      predicateRejectionCondition: "masked-source-mismatch" });
  });

  it("does not apply the DragCurve allowance to another Bézier call", () => {
    const otherCurve = `curve OtherCurve = bezier(
    start: OtherStart,
    end: OtherEnd,
    startAngle: 10,
    startLength: 20,
    endAngle: 30,
    endLength: 40
  )
`;
    const original = `${otherCurve}${observedOriginalSource}`;
    const otherOnlyChanged = original
      .replace("startAngle: 10,", "startAngle: 11,")
      .replace("startLength: 20,", "startLength: 21,");
    const diagnosis = expectPredicateDecision(original, otherOnlyChanged, "bezier", false);
    expect(diagnosis.numericArguments.original).toEqual([
      { raw: "25", numericValue: 25, valid: true },
      { raw: "45", numericValue: 45, valid: true }
    ]);
    expect(diagnosis.numericArguments.candidate).toEqual(diagnosis.numericArguments.original);
    expect(diagnosis).toMatchObject({ numericValuesChanged: false,
      predicateRejectionCondition: "numeric-values-unchanged" });
  });

  it("reports each existing source predicate rejection without changing its boolean result", () => {
    const unchanged = diagnoseNativeReleaseSourceChange(originalSource, originalSource, "coordinate");
    expect(nativeReleaseSourceChangeIsIsolated(originalSource, originalSource, "coordinate")).toBe(false);
    expect(unchanged).toMatchObject({ candidateUnchanged: true, predicateAccepted: false,
      predicateRejectionCondition: "candidate-unchanged" });

    const invalid = originalSource.replace("x: 0", "x: .");
    const invalidDiagnosis = diagnoseNativeReleaseSourceChange(originalSource, invalid, "coordinate");
    expect(nativeReleaseSourceChangeIsIsolated(originalSource, invalid, "coordinate")).toBe(false);
    expect(invalidDiagnosis).toMatchObject({
      originalRegexMatched: true, candidateRegexMatched: true, numericValidationFailed: true,
      numericArguments: { candidate: [{ raw: ".", numericValue: null, valid: false }, { raw: "0", numericValue: 0, valid: true }] },
      predicateRejectionCondition: "invalid-numeric-argument"
    });

    const noCandidateMatch = originalSource.replace("coordinate(", "coordinate ( ").replace(")", " )");
    const mismatchDiagnosis = diagnoseNativeReleaseSourceChange(originalSource, noCandidateMatch, "coordinate");
    expect(nativeReleaseSourceChangeIsIsolated(originalSource, noCandidateMatch, "coordinate")).toBe(false);
    expect(mismatchDiagnosis).toMatchObject({
      originalRegexMatched: true, candidateRegexMatched: false,
      predicateRejectionCondition: "candidate-regex-mismatch"
    });

    const noOriginalMatch = originalSource.replace("coordinate(", "coordinate ( ");
    const originalMismatchDiagnosis = diagnoseNativeReleaseSourceChange(noOriginalMatch, next, "coordinate");
    expect(nativeReleaseSourceChangeIsIsolated(noOriginalMatch, next, "coordinate")).toBe(false);
    expect(originalMismatchDiagnosis).toMatchObject({
      originalRegexMatched: false, candidateRegexMatched: true,
      originalMaskedSource: noOriginalMatch, candidateMaskedSource: next.replace("x: 12", "x: <arg>").replace("y: 0", "y: <arg>"),
      predicateRejectionCondition: "original-regex-mismatch"
    });

    const accepted = next;
    const acceptedDiagnosis = diagnoseNativeReleaseSourceChange(originalSource, accepted, "coordinate");
    expect(nativeReleaseSourceChangeIsIsolated(originalSource, accepted, "coordinate")).toBe(true);
    expect(acceptedDiagnosis).toMatchObject({
      predicateAccepted: true, candidateUnchanged: false, numericValuesChanged: true, maskedSourcesEqual: true,
      predicateRejectionCondition: null
    });
  });
});
