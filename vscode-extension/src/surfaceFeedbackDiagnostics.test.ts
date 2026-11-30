import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  statusItems: [] as Array<{
    text: string;
    tooltip: string | undefined;
    show: ReturnType<typeof vi.fn>;
    hide: ReturnType<typeof vi.fn>;
    dispose: ReturnType<typeof vi.fn>;
  }>
}));

vi.mock("vscode", () => ({
  StatusBarAlignment: { Right: 2 },
  window: {
    createStatusBarItem: vi.fn(() => {
      const item = { text: "", tooltip: undefined as string | undefined, show: vi.fn(), hide: vi.fn(), dispose: vi.fn() };
      mocks.statusItems.push(item);
      return item;
    })
  },
  DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2 }
}));

import { SurfaceFeedbackDiagnostics } from "./surfaceFeedbackDiagnostics";

const publication = (
  surface: "canvas" | "outputPreview",
  incarnationId: string,
  presentationId: number,
  diagnostics: readonly { id: string; severity: "error" | "warning" | "info"; message: string }[]
) => ({ type: "surfaceDiagnosticsPublication" as const, incarnationId, surface, documentVersion: 5, presentationId, diagnostics });

const frameIdentity = (updateGeneration: number, overrides: Record<string, unknown> = {}) => ({
  documentVersion: 5,
  updateGeneration,
  sourceRevision: 8,
  graphIdentity: {
    hostDocumentUri: "file:///a.nui",
    graphRevision: 14,
    sourceRevision: 8
  },
  evaluationRevision: 14,
  evaluationRequestRevision: 29,
  ...overrides
});

const confirm = (feedback: SurfaceFeedbackDiagnostics, session: ReturnType<typeof feedback.createSession>, incarnationId: string) => {
  const challengeId = feedback.beginIncarnationChallenge(session);
  if (!challengeId) throw new Error("Expected an active incarnation challenge");
  expect(feedback.confirmIncarnation(session, { challengeId, incarnationId })).toBe("new");
  return challengeId;
};

describe("native surface feedback projection and incarnation lifetime", () => {
  beforeEach(() => {
    mocks.statusItems.length = 0;
  });

  it("projects feedback to one native StatusBarItem per surface, with full localized context and disposal", () => {
    const feedback = new SurfaceFeedbackDiagnostics();
    const canvas = feedback.createSession("canvas", "file:///patterns/a%20skirt.nui");
    const output = feedback.createSession("outputPreview", "file:///patterns/a%20skirt.nui");
    const canvasItem = mocks.statusItems[0]!;
    const outputItem = mocks.statusItems[1]!;
    confirm(feedback, canvas, "canvas-1");
    confirm(feedback, output, "output-1");

    expect(feedback.accept(canvas, publication("canvas", "canvas-1", 1, [
      { id: "stale", severity: "warning", message: "Canvas geometry is stale" },
      { id: "warning2", severity: "warning", message: "A second full reason" }
    ]))).toBe(true);
    expect(feedback.accept(output, publication("outputPreview", "output-1", 1, [
      { id: "unavailable", severity: "error", message: "Output Preview is unavailable: graph failed" }
    ]))).toBe(true);

    expect(canvasItem.show).toHaveBeenCalledOnce();
    expect(canvasItem.text).toContain("Canvas");
    expect(canvasItem.text).toContain("2 warnings");
    expect(canvasItem.text).toContain("$(warning)");
    expect(canvasItem.tooltip).toContain("Canvas");
    expect(canvasItem.tooltip).toContain("file:///patterns/a%20skirt.nui");
    expect(canvasItem.tooltip).toContain("Canvas geometry is stale");
    expect(canvasItem.tooltip).toContain("A second full reason");
    expect(outputItem.text).toContain("Output Preview");
    expect(outputItem.text).toContain("$(error)");
    expect(outputItem.tooltip).toContain("Output Preview is unavailable: graph failed");

    canvasItem.hide.mockClear();
    outputItem.hide.mockClear();
    expect(feedback.accept(canvas, publication("canvas", "canvas-1", 2, []))).toBe(true);
    expect(canvasItem.hide).toHaveBeenCalledOnce();
    expect(outputItem.hide).not.toHaveBeenCalled();
    feedback.disposeSession(output);
    expect(outputItem.hide).toHaveBeenCalledOnce();
    expect(canvasItem.dispose).not.toHaveBeenCalled();
    feedback.dispose();
    expect(canvasItem.dispose).toHaveBeenCalledOnce();
    expect(outputItem.dispose).toHaveBeenCalledOnce();
  });

  it("aggregates documents by surface and keeps pending plus warning counts together", () => {
    const feedback = new SurfaceFeedbackDiagnostics();
    const canvasA = feedback.createSession("canvas", "file:///a.nui");
    const canvasB = feedback.createSession("canvas", "file:///b.nui");
    const outputA = feedback.createSession("outputPreview", "file:///a.nui");
    const canvasItem = mocks.statusItems[0]!;
    const outputItem = mocks.statusItems[1]!;
    confirm(feedback, canvasA, "canvas-a");
    confirm(feedback, canvasB, "canvas-b");
    confirm(feedback, outputA, "output-a");
    const update = feedback.beginCanvasUpdate(canvasA, { documentVersion: 5, message: "Canvasを更新中…" });
    expect(feedback.accept(canvasA, {
      ...publication("canvas", "canvas-a", 1, [{ id: "warn-a", severity: "warning", message: "reason A" }]),
      canvasUpdate: { generation: update!.generation, frameIdentity: frameIdentity(update!.generation) }
    })).toBe(true);
    expect(feedback.accept(canvasB, publication("canvas", "canvas-b", 1, [
      { id: "warn-b", severity: "warning", message: "reason B" }
    ]))).toBe(true);
    expect(feedback.accept(outputA, publication("outputPreview", "output-a", 1, [
      { id: "info", severity: "info", message: "output info" }
    ]))).toBe(true);

    expect(canvasItem.text).toContain("$(sync~spin)");
    expect(canvasItem.text).toContain("Canvasを更新中…");
    expect(canvasItem.text).toContain("2 warnings");
    expect(canvasItem.tooltip).toContain("a.nui");
    expect(canvasItem.tooltip).toContain("b.nui");
    expect(canvasItem.tooltip).toContain("reason A");
    expect(canvasItem.tooltip).toContain("reason B");
    expect(outputItem.text).toContain("1 notices");

    feedback.disposeSession(canvasB);
    expect(canvasItem.text).not.toContain("2 warnings");
    expect(canvasItem.text).toContain("1 warnings");
    expect(outputItem.show).toHaveBeenCalledOnce();
    feedback.dispose();
  });

  it("distinguishes documents with identical basenames by full URI", () => {
    const feedback = new SurfaceFeedbackDiagnostics();
    const first = feedback.createSession("canvas", "file:///patterns/first/skirt.nui");
    const second = feedback.createSession("canvas", "file:///patterns/second/skirt.nui");
    confirm(feedback, first, "canvas-first");
    confirm(feedback, second, "canvas-second");
    const statusItem = mocks.statusItems[0]!;

    expect(feedback.accept(first, publication("canvas", "canvas-first", 1, [
      { id: "bounds", severity: "warning", message: "Negative rendered bounds" }
    ]))).toBe(true);
    expect(feedback.accept(second, publication("canvas", "canvas-second", 1, [
      { id: "bounds", severity: "warning", message: "Negative rendered bounds" }
    ]))).toBe(true);

    expect(statusItem.tooltip).toContain("file:///patterns/first/skirt.nui");
    expect(statusItem.tooltip).toContain("file:///patterns/second/skirt.nui");
    expect(statusItem.tooltip?.match(/Negative rendered bounds/g)).toHaveLength(2);
    feedback.dispose();
  });

  it("accepts identical duplicate delivery and rejects old or conflicting presentations", () => {
    const feedback = new SurfaceFeedbackDiagnostics();
    const session = feedback.createSession("outputPreview", "file:///a.nui");
    confirm(feedback, session, "output-1");
    const current = publication("outputPreview", "output-1", 8, [{ id: "warn", severity: "warning", message: "current" }]);
    expect(feedback.accept(session, current)).toBe(true);
    const callsAfterCurrent = mocks.statusItems[1]!.show.mock.calls.length;
    expect(feedback.accept(session, current)).toBe(true);
    expect(mocks.statusItems[1]!.show.mock.calls).toHaveLength(callsAfterCurrent);
    expect(feedback.accept(session, publication("outputPreview", "output-1", 7, []))).toBe(false);
    expect(feedback.accept(session, publication("outputPreview", "output-1", 8, []))).toBe(false);
    expect(feedback.accept(session, publication("outputPreview", "old-incarnation", 9, []))).toBe(false);
    feedback.disposeSession(session);
    expect(feedback.accept(session, publication("outputPreview", "output-1", 9, []))).toBe(false);
    feedback.dispose();
  });

  it("clears Canvas progress only after a matching actual frame completion", () => {
    const feedback = new SurfaceFeedbackDiagnostics();
    const session = feedback.createSession("canvas", "file:///a.nui");
    confirm(feedback, session, "canvas-1");
    const item = mocks.statusItems[0]!;
    const update = feedback.beginCanvasUpdate(session, { documentVersion: 5, message: "Updating Canvas…" });
    expect(feedback.beginCanvasUpdate(session, { documentVersion: 5, message: "Updating Canvas…" })).toEqual(update);
    expect(feedback.accept(session, {
      ...publication("canvas", "canvas-1", 1, [{ id: "warning", severity: "warning", message: "Unresolved geometry" }]),
      canvasUpdate: { generation: update!.generation, frameIdentity: frameIdentity(update!.generation) }
    })).toBe(true);
    expect(item.text).toContain("$(sync~spin)");
    expect(item.text).toContain("$(warning)");

    expect(feedback.completeCanvasUpdate(session, {
      type: "canvasFrameDrawn", incarnationId: "canvas-1", ...frameIdentity(update!.generation)
    })).toBe(true);
    expect(item.text).not.toContain("$(sync~spin)");
    expect(item.tooltip).toContain("Unresolved geometry");
    feedback.dispose();
  });

  it("rejects stale draw evidence across Source, graph, generation, evaluation, request, and incarnation", () => {
    const feedback = new SurfaceFeedbackDiagnostics();
    const session = feedback.createSession("canvas", "file:///a.nui");
    confirm(feedback, session, "canvas-1");
    const item = mocks.statusItems[0]!;
    const update = feedback.beginCanvasUpdate(session, { documentVersion: 5, message: "Updating Canvas…" });
    const current = frameIdentity(update!.generation);
    expect(feedback.accept(session, {
      ...publication("canvas", "canvas-1", 1, []),
      canvasUpdate: { generation: update!.generation, frameIdentity: current }
    })).toBe(true);
    const staleCandidates = [
      { ...current, documentVersion: 4 },
      { ...current, updateGeneration: update!.generation - 1 },
      { ...current, sourceRevision: current.sourceRevision - 1 },
      { ...current, graphIdentity: { ...current.graphIdentity, graphRevision: 13 } },
      { ...current, graphIdentity: { ...current.graphIdentity, sourceRevision: current.graphIdentity.sourceRevision - 1 } },
      { ...current, evaluationRevision: 13 },
      { ...current, evaluationRequestRevision: 28 }
    ];
    for (const candidate of staleCandidates) {
      expect(feedback.completeCanvasUpdate(session, {
        type: "canvasFrameDrawn", incarnationId: "canvas-1", ...candidate
      })).toBe(false);
    }
    expect(feedback.completeCanvasUpdate(session, {
      type: "canvasFrameDrawn", incarnationId: "retired", ...current
    })).toBe(false);
    expect(item.text).toContain("$(sync~spin)");
    item.hide.mockClear();
    expect(feedback.completeCanvasUpdate(session, {
      type: "canvasFrameDrawn", incarnationId: "canvas-1", ...current
    })).toBe(true);
    expect(item.hide).toHaveBeenCalledOnce();
    feedback.dispose();
  });

  it("preserves proof on duplicate readiness, suppresses hidden progress, then resets only incarnation sequence and frame proof", () => {
    const feedback = new SurfaceFeedbackDiagnostics();
    const session = feedback.createSession("canvas", "file:///a.nui");
    const item = mocks.statusItems[0]!;
    const firstChallenge = confirm(feedback, session, "canvas-1");
    const update = feedback.beginCanvasUpdate(session, { documentVersion: 5, message: "Updating Canvas…" });
    const frame = frameIdentity(update!.generation);
    const warning = [{ id: "retained", severity: "warning" as const, message: "Retained real warning" }];
    expect(feedback.accept(session, {
      ...publication("canvas", "canvas-1", 12, warning),
      canvasUpdate: { generation: update!.generation, frameIdentity: frame }
    })).toBe(true);

    const duplicateChallenge = feedback.beginIncarnationChallenge(session)!;
    expect(feedback.confirmIncarnation(session, { challengeId: duplicateChallenge, incarnationId: "canvas-1" })).toBe("same");
    expect(feedback.accept(session, publication("canvas", "canvas-1", 12, []))).toBe(false);
    expect(feedback.completeCanvasUpdate(session, {
      type: "canvasFrameDrawn", incarnationId: "canvas-1", ...frame
    })).toBe(true);
    expect(item.tooltip).toContain("Retained real warning");

    const pending = feedback.beginCanvasUpdate(session, { documentVersion: 6, message: "Updating Canvas…" });
    const pendingFrame = { ...frameIdentity(pending!.generation), documentVersion: 6, updateGeneration: pending!.generation };
    expect(feedback.accept(session, {
      ...publication("canvas", "canvas-1", 13, warning),
      documentVersion: 6,
      canvasUpdate: { generation: pending!.generation, frameIdentity: pendingFrame }
    })).toBe(true);
    expect(feedback.setVisible(session, false)).toBe(true);
    expect(item.text).not.toContain("$(sync~spin)");
    expect(item.tooltip).toContain("Retained real warning");
    expect(feedback.beginIncarnationChallenge(session)).toBeNull();
    expect(feedback.confirmIncarnation(session, { challengeId: duplicateChallenge, incarnationId: "canvas-2" })).toBeNull();
    expect(feedback.confirmedIncarnationId(session)).toBeNull();
    expect(feedback.accept(session, publication("canvas", "canvas-1", 14, []))).toBe(false);

    expect(feedback.setVisible(session, true)).toBe(true);
    const newChallenge = feedback.beginIncarnationChallenge(session)!;
    expect(feedback.confirmIncarnation(session, { challengeId: newChallenge, incarnationId: "canvas-2" })).toBe("new");
    expect(feedback.confirmIncarnation(session, { challengeId: firstChallenge, incarnationId: "canvas-1" })).toBeNull();
    expect(feedback.accept(session, publication("canvas", "canvas-1", 14, []))).toBe(false);
    expect(feedback.accept(session, {
      ...publication("canvas", "canvas-2", 1, warning),
      documentVersion: 6,
      canvasUpdate: { generation: pending!.generation, frameIdentity: pendingFrame }
    })).toBe(true);
    expect(feedback.completeCanvasUpdate(session, {
      type: "canvasFrameDrawn", incarnationId: "canvas-1", ...pendingFrame
    })).toBe(false);
    expect(item.text).toContain("$(sync~spin)");
    expect(item.tooltip).toContain("Retained real warning");
    expect(feedback.completeCanvasUpdate(session, {
      type: "canvasFrameDrawn", incarnationId: "canvas-2", ...pendingFrame
    })).toBe(true);
    feedback.dispose();
  });

  it("restores the same incarnation after hide without resetting its presentation or frame proof", () => {
    const feedback = new SurfaceFeedbackDiagnostics();
    const session = feedback.createSession("canvas", "file:///a.nui");
    confirm(feedback, session, "canvas-1");
    const update = feedback.beginCanvasUpdate(session, { documentVersion: 5, message: "Updating Canvas…" });
    const frame = frameIdentity(update!.generation);
    const warning = [{ id: "retained", severity: "warning" as const, message: "Warning retained through hide" }];
    const current = {
      ...publication("canvas", "canvas-1", 22, warning),
      canvasUpdate: { generation: update!.generation, frameIdentity: frame }
    };
    expect(feedback.accept(session, current)).toBe(true);
    expect(feedback.setVisible(session, false)).toBe(true);
    expect(feedback.accept(session, publication("canvas", "canvas-1", 23, []))).toBe(false);

    expect(feedback.setVisible(session, true)).toBe(true);
    const challengeId = feedback.beginIncarnationChallenge(session)!;
    expect(feedback.confirmIncarnation(session, { challengeId, incarnationId: "canvas-1" })).toBe("same");
    expect(feedback.accept(session, current)).toBe(true);
    expect(feedback.accept(session, publication("canvas", "canvas-1", 21, []))).toBe(false);
    expect(feedback.completeCanvasUpdate(session, {
      type: "canvasFrameDrawn", incarnationId: "canvas-1", ...frame
    })).toBe(true);
    expect(mocks.statusItems[0]!.tooltip).toContain("Warning retained through hide");
    feedback.dispose();
  });

  it("preserves unavailable and stale terminal outcomes until a newer valid recovery", () => {
    const feedback = new SurfaceFeedbackDiagnostics();
    const session = feedback.createSession("canvas", "file:///a.nui");
    confirm(feedback, session, "canvas-1");
    const item = mocks.statusItems[0]!;
    const update = feedback.beginCanvasUpdate(session, { documentVersion: 5, message: "Updating Canvas…" });
    const warning = { id: "retained-frame", severity: "warning" as const, message: "Showing last valid geometry" };
    expect(feedback.terminateCanvasUpdate(session, {
      generation: update!.generation,
      documentVersion: 5,
      diagnostic: warning
    })).toBe(true);
    expect(item.tooltip).toContain(warning.message);
    expect(item.text).not.toContain("$(sync~spin)");

    expect(feedback.markUnavailable(session, 5, {
      id: "canvas-update-unavailable",
      severity: "error",
      message: "Unexpected internal compiler failure: injected exception"
    })).toBe(true);
    expect(feedback.beginCanvasUpdate(session, { documentVersion: 5, message: "stale retry" })).toBeNull();
    expect(item.tooltip).toContain("Unexpected internal compiler failure: injected exception");
    expect(feedback.accept(session, { ...publication("canvas", "canvas-1", 1, []), documentVersion: 4 })).toBe(false);
    expect(feedback.accept(session, {
      ...publication("canvas", "canvas-1", 2, [{ id: "recovered", severity: "warning", message: "Current warning" }]),
      documentVersion: 6
    })).toBe(true);
    expect(item.tooltip).toContain("Current warning");
    expect(item.tooltip).not.toContain("injected exception");
    feedback.dispose();
  });
});
