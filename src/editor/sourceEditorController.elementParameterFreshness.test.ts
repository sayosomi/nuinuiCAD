// Regression coverage for a historical Tauri-host report: Rust-first evaluation
// (useEvaluationEngine.ts) is asynchronous, so ElementName.property
// completion candidates (computedGeometry/effectiveEnabledElementIds-gated)
// can go blank exactly when bare typed binding completion (compile-time
// bindingAnalysis only) keeps working. This must surface as an explicit
// "pending" state - never a synchronous TS re-evaluation substitute, &&
// never a confirmed "no candidates" result - && once evaluation catches up,
// completion must reopen on its own (see
// SourceEditorController.retryElementParameterCompletionIfNewlyCurrent),
// without the user retyping anything.
import { acceptCompletion, completionStatus, currentCompletions, setSelectedCompletion } from "@codemirror/autocomplete";
import type { EditorState } from "@codemirror/state";
import { Transaction } from "@codemirror/state";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { initialCadDocumentState, useCadDocumentStore } from "../state/cadDocumentStore";
import { initialCadUiState, useCadUiStore } from "../state/cadUiStore";
import { dslTextForElements } from "@nuinuicad/nui-language";
import { SourceEditorController } from "./sourceEditorController";

type ControllerInternals = {
  view: {
    state: EditorState & {
      doc: { toString: () => string; length: number };
    };
    dispatch: (spec: unknown) => void;
  };
};

const POLL = { timeout: 1000, interval: 20 };

let nextEvaluationRequestRevision = 1;

const setUp = () => {
  useCadDocumentStore.setState(initialCadDocumentState());
  useCadUiStore.setState(initialCadUiState());
  Object.defineProperty(Range.prototype, "getClientRects", { configurable: true, value: () => [] });
  nextEvaluationRequestRevision = 1;
};

// `dx: 直線AB.` (empty suffix) is the same shape already proven to compile
// cleanly in cmAutocomplete.test.ts's "elementParameter" describe block - a
// numeric field tolerates a dangling ElementName. reference as an
// (initially unresolved) dependency rather than a fatal parse error.
const buildSource = () => dslTextForElements([
  { id: "a", name: "A", type: "freePoint", activity: "visible", x: 0, y: 0 },
  { id: "b", name: "B", type: "freePoint", activity: "visible", x: 10, y: 0 },
  { id: "ab", name: "直線AB", type: "line", activity: "visible", startPoint: { mode: "reference", pointId: "a" }, endPoint: { mode: "reference", pointId: "b" } },
  { id: "p", name: "P", type: "offsetPoint", activity: "visible", fromPoint: { mode: "reference", pointId: "a" }, dx: { kind: "expression", expression: "直線AB." }, dy: 0 }
]);

const lineGeometryFixture = (elementId: string) => ({
  kind: "line" as const,
  elementId,
  name: "直線AB",
  startPointId: null,
  endPointId: null,
  start: { kind: "point" as const, elementId: "a", name: "a", x: 0, y: 0 },
  end: { kind: "point" as const, elementId: "b", name: "b", x: 10, y: 0 },
  length: 10,
  startAngleDeg: 0,
  endAngleDeg: 0,
  startTangentAngleDeg: 0,
  endTangentAngleDeg: 0
});

describe("SourceEditorController element-property completion freshness", () => {
  beforeEach(setUp);
  afterEach(() => vi.restoreAllMocks());

  it("completes an unfinished authored input while the last good document is still valid", async () => {
    const source = [
      "nui 1",
      "point Origin = coordinate(x: 0, y: 0)",
      "group G {",
      "  point Lower = offset(from: Origin, dx: 5, dy: 0)",
      "}",
      "const Read: number = G::Lower.input.dx"
    ].join("\n");
    useCadDocumentStore.getState().commitText(source, "test");
    const parent = document.createElement("div");
    document.body.append(parent);
    const controller = new SourceEditorController(parent);
    const { view } = controller as unknown as ControllerInternals;
    const from = source.length - "input.dx".length;
    const unfinished = source.slice(0, from) + "input.";
    try {
      expect(useCadDocumentStore.getState().doc.spans.sourceMap.source).toBe(source);
      view.dispatch({
        changes: { from, to: source.length, insert: "input." },
        selection: { anchor: unfinished.length },
        annotations: Transaction.userEvent.of("input.type")
      });
      expect(view.state.doc.toString()).toBe(unfinished);
      await expect.poll(() => currentCompletions(view.state).map(option => option.label).sort(), POLL).toEqual(["dx", "dy"]);
      const selectedIndex = currentCompletions(view.state).findIndex(option => option.label === "dy");
      view.dispatch({ effects: setSelectedCompletion(selectedIndex) });
      await expect.poll(() => acceptCompletion(view as never), POLL).toBe(true);
      expect(view.state.doc.toString()).toBe(source.replace("input.dx", "input.dy"));
    } finally {
      controller.destroy();
      parent.remove();
    }
  });

  it("shows no candidates while evaluation is pending, then reopens on its own (no retyping) once it becomes current", async () => {
    const source = buildSource();
    useCadDocumentStore.getState().commitText(source, "test");
    const documentState = useCadDocumentStore.getState();
    const abId = documentState.elements.find((element) => element.type === "line")!.id;
    const pos = source.indexOf("直線AB.") + "直線AB.".length;

    const parent = document.createElement("div");
    document.body.append(parent);
    const controller = new SourceEditorController(parent);
    const internals = controller as unknown as ControllerInternals;
    internals.view.dispatch({ selection: { anchor: pos } });

    // No evaluation has been published yet at all (appliedEvaluation is
    // still null - evaluationIsCurrent() defaults to false) - typing here
    // must not show candidates, && must not run a synchronous TS
    // re-evaluation as a substitute.
    internals.view.dispatch({
      changes: { from: pos, insert: "l" },
      selection: { anchor: pos + 1 },
      annotations: Transaction.userEvent.of("input.type")
    });
    await expect.poll(() => internals.view.state.doc.toString().slice(pos, pos + 1), POLL).toBe("l");
    await expect.poll(() => completionStatus(internals.view.state as never), POLL).toBeNull();

    // Evaluation arrives && is current for this document revision.
    controller.setEvaluation({
      evaluation: {
        computedGeometry: new Map([[abId, lineGeometryFixture(abId)]]),
        computedVariables: new Map(),
        errors: [],
        warnings: [],
        effectiveEnabledElementIds: new Set([abId])
      } as never,
      compiledDocumentRevision: documentState.compiledDocumentRevision,
      evaluationRequestRevision: nextEvaluationRequestRevision++,
      evaluationIsCurrent: true
    });

    // No further keystroke - the retry fired on its own.
    expect(internals.view.state.doc.toString().slice(pos, pos + 1)).toBe("l");
    await expect.poll(() => completionStatus(internals.view.state as never), POLL).toBe("active");
    const labels = currentCompletions(internals.view.state as never).map((option: { label: string }) => option.label);
    expect(labels).toContain("length");

    controller.destroy();
    parent.remove();
  });

  it("does not loop or duplicate: the retry dispatch fires exactly once, only on the pending -> current edge", async () => {
    const source = buildSource();
    useCadDocumentStore.getState().commitText(source, "test");
    const documentState = useCadDocumentStore.getState();
    const abId = documentState.elements.find((element) => element.type === "line")!.id;
    const pos = source.indexOf("直線AB.") + "直線AB.".length;

    const parent = document.createElement("div");
    document.body.append(parent);
    const controller = new SourceEditorController(parent);
    const internals = controller as unknown as ControllerInternals;
    internals.view.dispatch({ selection: { anchor: pos } });
    internals.view.dispatch({
      changes: { from: pos, insert: "l" },
      selection: { anchor: pos + 1 },
      annotations: Transaction.userEvent.of("input.type")
    });
    await expect.poll(() => completionStatus(internals.view.state as never), POLL).toBeNull();

    const evaluation = {
      computedGeometry: new Map([[abId, lineGeometryFixture(abId)]]),
      computedVariables: new Map(),
      errors: [],
      warnings: [],
      effectiveEnabledElementIds: new Set([abId])
    } as never;
    const isRetryDispatch = (spec: unknown) =>
      typeof spec === "object" && spec !== null && "annotations" in spec &&
      (spec as { annotations: { value?: unknown } }).annotations?.value === "input.type";
    const dispatchSpy = vi.spyOn(internals.view, "dispatch");

    // First ,publish: appliedEvaluation was null (wasCurrent=false), so this
    // is a genuine pending -> current edge - exactly one retry dispatch.
    controller.setEvaluation({
      evaluation,
      compiledDocumentRevision: documentState.compiledDocumentRevision,
      evaluationRequestRevision: nextEvaluationRequestRevision++,
      evaluationIsCurrent: true
    });
    await expect.poll(() => completionStatus(internals.view.state as never), POLL).toBe("active");
    const retryDispatchesAfterFirst = dispatchSpy.mock.calls.filter((call) => isRetryDispatch(call[0])).length;
    expect(retryDispatchesAfterFirst).toBe(1);

    // Second publish with the same ,currency: wasCurrent is now already true,
    // so retryElementParameterCompletionIfNewlyCurrent's edge guard must
    // return immediately - no additional retry dispatch.
    controller.setEvaluation({
      evaluation,
      compiledDocumentRevision: documentState.compiledDocumentRevision,
      evaluationRequestRevision: nextEvaluationRequestRevision++,
      evaluationIsCurrent: true
    });
    const retryDispatchesAfterSecond = dispatchSpy.mock.calls.filter((call) => isRetryDispatch(call[0])).length;
    expect(retryDispatchesAfterSecond).toBe(1);

    controller.destroy();
    parent.remove();
  });

  describe("parity mode's identical-revision publication pattern (deferScalarReferenceEvaluation)", () => {
    // Regression coverage for a real parity-mode (npm run desktop:dev:parity)
    // report: unlike Rust-first mode - where the "not yet resolved"
    // publication republishes the *previous*, already-applied (and now
    // stale/rejected) compiledDocumentRevision - parity mode's
    // deferScalarReferenceEvaluation path (useEvaluationEngine.ts) publishes
    // both the "evaluating" placeholder && the later resolved
    // shadow-reference result under the *identical*
    // (compiledDocumentRevision, evaluationRequestRevision) pair for one
    // edit. The de-dup guard's old `>=` comparison treated the second
    // (resolved) publication as a stale duplicate of the first (pending)
    // one && silently dropped it, leaving evaluationIsCurrent stuck at
    // false forever for that revision - these tests publish that exact
    // same-identity sequence directly, which the tests above (each publish
    // using a fresh, strictly increasing evaluationRequestRevision) never
    // exercised.
    const publishAt = (
      controller: SourceEditorController,
      evaluation: unknown,
      compiledDocumentRevision: number,
      evaluationRequestRevision: number,
      evaluationIsCurrent: boolean
    ) => controller.setEvaluation({
      evaluation: evaluation as never,
      compiledDocumentRevision,
      evaluationRequestRevision,
      evaluationIsCurrent
    });

    it("pending(false) -> current(true) at the identical revision+request applies once and retries once", async () => {
      const source = buildSource();
      useCadDocumentStore.getState().commitText(source, "test");
      const documentState = useCadDocumentStore.getState();
      const abId = documentState.elements.find((element) => element.type === "line")!.id;
      const pos = source.indexOf("直線AB.") + "直線AB.".length;

      const parent = document.createElement("div");
      document.body.append(parent);
      const controller = new SourceEditorController(parent);
      const internals = controller as unknown as ControllerInternals;
      internals.view.dispatch({ selection: { anchor: pos } });
      internals.view.dispatch({
        changes: { from: pos, insert: "l" },
        selection: { anchor: pos + 1 },
        annotations: Transaction.userEvent.of("input.type")
      });
      await expect.poll(() => completionStatus(internals.view.state as never), POLL).toBeNull();

      const R = nextEvaluationRequestRevision++;
      const revision = documentState.compiledDocumentRevision;
      const isRetryDispatch = (spec: unknown) =>
        typeof spec === "object" && spec !== null && "annotations" in spec &&
        (spec as { annotations: { value?: unknown } }).annotations?.value === "input.type";
      const dispatchSpy = vi.spyOn(internals.view, "dispatch");

      // Publication 1: "evaluating" placeholder, same revision+request the
      // eventual resolved result will also carry.
      publishAt(controller, { computedGeometry: new Map(), computedVariables: new Map(), errors: [], warnings: [], effectiveEnabledElementIds: new Set() }, revision, R, false);
      expect(completionStatus(internals.view.state as never)).toBeNull();
      expect(dispatchSpy.mock.calls.filter((call) => isRetryDispatch(call[0]))).toHaveLength(0);

      // Publication 2: resolved shadow-reference result, identical
      // (revision, R) - must still supersede publication 1 because it
      // upgrades pending -> current.
      publishAt(controller, {
        computedGeometry: new Map([[abId, lineGeometryFixture(abId)]]),
        computedVariables: new Map(),
        errors: [],
        warnings: [],
        effectiveEnabledElementIds: new Set([abId])
      }, revision, R, true);

      await expect.poll(() => completionStatus(internals.view.state as never), POLL).toBe("active");
      const labels = currentCompletions(internals.view.state as never).map((option: { label: string }) => option.label);
      expect(labels).toContain("length");
      expect(dispatchSpy.mock.calls.filter((call) => isRetryDispatch(call[0]))).toHaveLength(1);

      controller.destroy();
      parent.remove();
    });

    it("current(true) -> pending(false) at the identical revision+request is ignored (never regresses)", async () => {
      const source = buildSource();
      useCadDocumentStore.getState().commitText(source, "test");
      const documentState = useCadDocumentStore.getState();
      const abId = documentState.elements.find((element) => element.type === "line")!.id;
      const pos = source.indexOf("直線AB.") + "直線AB.".length;

      const parent = document.createElement("div");
      document.body.append(parent);
      const controller = new SourceEditorController(parent);
      const internals = controller as unknown as ControllerInternals;
      internals.view.dispatch({ selection: { anchor: pos } });
      internals.view.dispatch({
        changes: { from: pos, insert: "l" },
        selection: { anchor: pos + 1 },
        annotations: Transaction.userEvent.of("input.type")
      });

      const R = nextEvaluationRequestRevision++;
      const revision = documentState.compiledDocumentRevision;
      const currentEvaluation = {
        computedGeometry: new Map([[abId, lineGeometryFixture(abId)]]),
        computedVariables: new Map(),
        errors: [],
        warnings: [],
        effectiveEnabledElementIds: new Set([abId])
      };
      publishAt(controller, currentEvaluation, revision, R, true);
      await expect.poll(() => completionStatus(internals.view.state as never), POLL).toBe("active");

      // A same-identity publication claiming to go backward to pending must
      // not regress the already-applied current state.
      publishAt(controller, { computedGeometry: new Map(), computedVariables: new Map(), errors: [], warnings: [], effectiveEnabledElementIds: new Set() }, revision, R, false);
      expect(completionStatus(internals.view.state as never)).toBe("active");
      const labels = currentCompletions(internals.view.state as never).map((option: { label: string }) => option.label);
      expect(labels).toContain("length");

      controller.destroy();
      parent.remove();
    });

    it("current(true) -> current(true) at the identical revision+request is ignored (no duplicate dispatch)", async () => {
      const source = buildSource();
      useCadDocumentStore.getState().commitText(source, "test");
      const documentState = useCadDocumentStore.getState();
      const abId = documentState.elements.find((element) => element.type === "line")!.id;
      const pos = source.indexOf("直線AB.") + "直線AB.".length;

      const parent = document.createElement("div");
      document.body.append(parent);
      const controller = new SourceEditorController(parent);
      const internals = controller as unknown as ControllerInternals;
      internals.view.dispatch({ selection: { anchor: pos } });
      internals.view.dispatch({
        changes: { from: pos, insert: "l" },
        selection: { anchor: pos + 1 },
        annotations: Transaction.userEvent.of("input.type")
      });
      // Let CodeMirror's own query from typing "l" fully settle to null
      // first (evaluation isn't current yet), so the transition below is
      // unambiguously attributable to the retry mechanism && not a race
      // with CM's own still-in-flight query independently resolving once
      // evaluation happens to already be current by the time it runs.
      await expect.poll(() => completionStatus(internals.view.state as never), POLL).toBeNull();

      const R = nextEvaluationRequestRevision++;
      const revision = documentState.compiledDocumentRevision;
      const currentEvaluation = {
        computedGeometry: new Map([[abId, lineGeometryFixture(abId)]]),
        computedVariables: new Map(),
        errors: [],
        warnings: [],
        effectiveEnabledElementIds: new Set([abId])
      };
      const isRetryDispatch = (spec: unknown) =>
        typeof spec === "object" && spec !== null && "annotations" in spec &&
        (spec as { annotations: { value?: unknown } }).annotations?.value === "input.type";
      const dispatchSpy = vi.spyOn(internals.view, "dispatch");

      publishAt(controller, currentEvaluation, revision, R, true);
      await expect.poll(() => completionStatus(internals.view.state as never), POLL).toBe("active");
      expect(dispatchSpy.mock.calls.filter((call) => isRetryDispatch(call[0]))).toHaveLength(1);

      // Identical (revision, R, true) publication again - must not re-fire.
      publishAt(controller, currentEvaluation, revision, R, true);
      expect(dispatchSpy.mock.calls.filter((call) => isRetryDispatch(call[0]))).toHaveLength(1);

      controller.destroy();
      parent.remove();
    });
  });

  it("bare typed binding completion keeps working while element-property completion is pending", async () => {
    const source = [
      "nui 1",
      "const length: number = 12.3456",
      "point A = coordinate(x: 0, y: 0)"
    ].join("\n");
    useCadDocumentStore.getState().commitText(source, "test");
    const pos = source.length;

    const parent = document.createElement("div");
    document.body.append(parent);
    const controller = new SourceEditorController(parent);
    const internals = controller as unknown as ControllerInternals;
    internals.view.dispatch({ selection: { anchor: pos } });
    const insertion = "\nconst test: number = len";
    internals.view.dispatch({
      changes: { from: pos, insert: insertion },
      selection: { anchor: pos + insertion.length },
      annotations: Transaction.userEvent.of("input.type")
    });

    await expect.poll(() => completionStatus(internals.view.state as never), POLL).toBe("active");
    const labels = currentCompletions(internals.view.state as never).map((option: { label: string }) => option.label);
    expect(labels).toContain("length");

    controller.destroy();
    parent.remove();
  });
});
