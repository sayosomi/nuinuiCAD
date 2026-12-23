import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  statusItems: [] as Array<{
    text: string;
    show: ReturnType<typeof vi.fn>;
    hide: ReturnType<typeof vi.fn>;
    dispose: ReturnType<typeof vi.fn>;
  }>,
  collections: [] as Array<{ name: string; entries: Map<string, readonly unknown[]>; set: ReturnType<typeof vi.fn>; delete: ReturnType<typeof vi.fn>; clear: ReturnType<typeof vi.fn>; dispose: ReturnType<typeof vi.fn> }>,
  providers: new Map<string, { provideTextDocumentContent: (uri: { toString: () => string }) => string }>()
}));

const mockUri = (value: string) => ({
  scheme: value.split(":", 1)[0] ?? "",
  toString: () => value
});

const surfaceVirtualUriFor = (surface: "canvas" | "outputPreview", documentUri: string) =>
  `nuinui-surface-feedback:/${surface === "canvas" ? "canvas" : "output-preview"}/document/${encodeURIComponent(documentUri)}`;

const collection = () => mocks.collections[0]!;
const textFor = (documentUri: string) => {
  const contents = (["canvas", "outputPreview"] as const)
    .map((surface) => textForSurface(surface, documentUri))
    .filter((content) => content !== "No current surface diagnostics.");
  return contents.join("\n") || "No current surface diagnostics.";
};
const textForSurface = (surface: "canvas" | "outputPreview", documentUri: string) => {
  const provider = mocks.providers.get("nuinui-surface-feedback");
  if (!provider) throw new Error("surface feedback provider is not registered");
  return provider.provideTextDocumentContent(mockUri(surfaceVirtualUriFor(surface, documentUri)));
};

vi.mock("vscode", () => ({
  StatusBarAlignment: { Right: 2 },
  DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2 },
  EventEmitter: class {
    readonly listeners: Array<(value: unknown) => void> = [];
    readonly event = (listener: (value: unknown) => void) => {
      this.listeners.push(listener);
      return { dispose: vi.fn() };
    };
    readonly fire = (value: unknown) => this.listeners.forEach((listener) => listener(value));
    readonly dispose = vi.fn();
  },
  Range: class {
    readonly start: { line: number; character: number };
    readonly end: { line: number; character: number };
    constructor(start: { line: number; character: number } | number, second: { line: number; character: number } | number, endLine?: number, endCharacter?: number) {
      if (typeof start === "number") {
        this.start = { line: start, character: Number(second) };
        this.end = { line: endLine ?? start, character: endCharacter ?? Number(second) };
      } else {
        this.start = start;
        this.end = second as { line: number; character: number };
      }
    }
  },
  Diagnostic: class {
    source?: string;
    code?: string | number;
    constructor(public readonly range: unknown, public readonly message: string, public readonly severity: number) {}
  },
  Uri: { parse: (value: string) => ({ scheme: value.split(":", 1)[0] ?? "", toString: () => value }) },
  window: {
    createStatusBarItem: vi.fn(() => {
      const item = { text: "", show: vi.fn(), hide: vi.fn(), dispose: vi.fn() };
      mocks.statusItems.push(item);
      return item;
    })
  },
  languages: {
    createDiagnosticCollection: vi.fn((name: string) => {
      const entries = new Map<string, readonly unknown[]>();
      const result = {
        name,
        entries,
        set: vi.fn((uri: { toString: () => string }, diagnostics: readonly unknown[]) => entries.set(uri.toString(), diagnostics)),
        delete: vi.fn((uri: { toString: () => string }) => entries.delete(uri.toString())),
        clear: vi.fn(() => entries.clear()),
        dispose: vi.fn()
      };
      mocks.collections.push(result);
      return result;
    })
  },
  workspace: {
    registerTextDocumentContentProvider: vi.fn((scheme: string, provider: { provideTextDocumentContent: (uri: { toString: () => string }) => string }) => {
      mocks.providers.set(scheme, provider);
      return { dispose: vi.fn(() => mocks.providers.delete(scheme)) };
    })
  }
}));

import { SurfaceFeedbackDiagnostics } from "./surfaceFeedbackDiagnostics";
import { webviewPresentationTextFor } from "./webviewPresentationLocalization";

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
    mocks.collections.length = 0;
    mocks.providers.clear();
  });

  it("projects feedback to native Problems and keeps the StatusBarItem for Canvas progress", () => {
    const feedback = new SurfaceFeedbackDiagnostics();
    const canvas = feedback.createSession("canvas", "file:///patterns/a%20skirt.nui");
    const output = feedback.createSession("outputPreview", "file:///patterns/a%20skirt.nui");
    const canvasItem = mocks.statusItems[0]!;
    confirm(feedback, canvas, "canvas-1");
    confirm(feedback, output, "output-1");

    expect(feedback.accept(canvas, publication("canvas", "canvas-1", 1, [
      { id: "stale", severity: "warning", message: "Canvas geometry is stale" },
      { id: "warning2", severity: "warning", message: "A second full reason" }
    ]))).toBe(true);
    expect(feedback.accept(output, publication("outputPreview", "output-1", 1, [
      { id: "unavailable", severity: "error", message: "Output Preview is unavailable: graph failed" }
    ]))).toBe(true);

    expect(mocks.statusItems).toHaveLength(1);
    expect(canvasItem.show).not.toHaveBeenCalled();
    expect(collection().name).toBe("nuinuiCAD surface feedback");
    expect(textFor("file:///patterns/a%20skirt.nui")).toContain("file:///patterns/a%20skirt.nui");
    expect(textFor("file:///patterns/a%20skirt.nui")).toContain("Canvas geometry is stale");
    expect(textFor("file:///patterns/a%20skirt.nui")).toContain("A second full reason");
    expect(textFor("file:///patterns/a%20skirt.nui")).toContain("Output Preview is unavailable: graph failed");
    expect(collection().entries.get(surfaceVirtualUriFor("canvas", "file:///patterns/a%20skirt.nui"))).toHaveLength(2);
    expect(collection().entries.get(surfaceVirtualUriFor("outputPreview", "file:///patterns/a%20skirt.nui"))).toHaveLength(1);

    expect(feedback.accept(canvas, publication("canvas", "canvas-1", 2, []))).toBe(true);
    expect(textFor("file:///patterns/a%20skirt.nui")).not.toContain("Canvas geometry is stale");
    expect(textFor("file:///patterns/a%20skirt.nui")).toContain("Output Preview is unavailable: graph failed");
    expect(canvasItem.dispose).not.toHaveBeenCalled();
    feedback.dispose();
    expect(canvasItem.dispose).toHaveBeenCalledOnce();
  });

  it("aggregates documents by surface and keeps pending plus warning counts together", () => {
    const feedback = new SurfaceFeedbackDiagnostics();
    const canvasA = feedback.createSession("canvas", "file:///a.nui");
    const canvasB = feedback.createSession("canvas", "file:///b.nui");
    const outputA = feedback.createSession("outputPreview", "file:///a.nui");
    const canvasItem = mocks.statusItems[0]!;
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
    expect(textFor("file:///a.nui")).toContain("reason A");
    expect(textFor("file:///b.nui")).toContain("reason B");
    expect(textFor("file:///a.nui")).toContain("output info");

    feedback.disposeSession(canvasB);
    expect(textFor("file:///b.nui")).toContain("No current surface diagnostics.");
    feedback.dispose();
  });

  it("distinguishes documents with identical basenames by full URI", () => {
    const feedback = new SurfaceFeedbackDiagnostics();
    const first = feedback.createSession("canvas", "file:///patterns/first/skirt.nui");
    const second = feedback.createSession("canvas", "file:///patterns/second/skirt.nui");
    confirm(feedback, first, "canvas-first");
    confirm(feedback, second, "canvas-second");

    expect(feedback.accept(first, publication("canvas", "canvas-first", 1, [
      { id: "bounds", severity: "warning", message: "Negative rendered bounds" }
    ]))).toBe(true);
    expect(feedback.accept(second, publication("canvas", "canvas-second", 1, [
      { id: "bounds", severity: "warning", message: "Negative rendered bounds" }
    ]))).toBe(true);

    expect(textFor("file:///patterns/first/skirt.nui")).toContain("Negative rendered bounds");
    expect(textFor("file:///patterns/second/skirt.nui")).toContain("Negative rendered bounds");
    expect(surfaceVirtualUriFor("canvas", "file:///patterns/first/skirt.nui"))
      .not.toBe(surfaceVirtualUriFor("canvas", "file:///patterns/second/skirt.nui"));
    feedback.dispose();
  });

  it("qualifies fallback resources by surface and full document URI, aggregates sessions, and clears independently", () => {
    const feedback = new SurfaceFeedbackDiagnostics();
    feedback.setSourceLocationResolver((session) => ({
      kind: "fallback",
      reasonKey: session.surface === "canvas"
        ? "surfaceFeedback.fallbackReason.canvasSourceMapUnavailable"
        : "surfaceFeedback.fallbackReason.outputNoExactSource"
    }));
    const firstUri = "file:///patterns/first/skirt.nui";
    const secondUri = "file:///patterns/second/skirt.nui";
    const canvasA = feedback.createSession("canvas", firstUri);
    const canvasB = feedback.createSession("canvas", firstUri);
    const outputA = feedback.createSession("outputPreview", firstUri);
    const canvasSameBasename = feedback.createSession("canvas", secondUri);
    confirm(feedback, canvasA, "canvas-a");
    confirm(feedback, canvasB, "canvas-b");
    confirm(feedback, outputA, "output-a");
    confirm(feedback, canvasSameBasename, "canvas-second");

    expect(feedback.accept(canvasA, publication("canvas", "canvas-a", 1, [
      { id: "canvas-a", severity: "warning", message: "Canvas session A" }
    ]))).toBe(true);
    expect(feedback.accept(canvasB, publication("canvas", "canvas-b", 1, [
      { id: "canvas-b", severity: "error", message: "Canvas session B" }
    ]))).toBe(true);
    expect(feedback.accept(outputA, publication("outputPreview", "output-a", 1, [
      { id: "output-a", severity: "error", message: "Output Preview failure" }
    ]))).toBe(true);
    expect(feedback.accept(canvasSameBasename, publication("canvas", "canvas-second", 1, [
      { id: "canvas-second", severity: "warning", message: "Second full URI" }
    ]))).toBe(true);

    const canvasUri = surfaceVirtualUriFor("canvas", firstUri);
    const outputUri = surfaceVirtualUriFor("outputPreview", firstUri);
    const secondCanvasUri = surfaceVirtualUriFor("canvas", secondUri);
    expect(canvasUri).not.toBe(outputUri);
    expect(canvasUri).not.toBe(secondCanvasUri);
    expect(collection().entries.get(canvasUri)).toHaveLength(2);
    expect(collection().entries.get(outputUri)).toHaveLength(1);
    expect(textForSurface("canvas", firstUri)).toContain("Canvas diagnostics — file:///patterns/first/skirt.nui");
    expect(textForSurface("canvas", firstUri)).toContain("Canvas session A");
    expect(textForSurface("canvas", firstUri)).toContain("Canvas session B");
    expect(textForSurface("canvas", firstUri)).not.toContain("Output Preview failure");
    expect(textForSurface("outputPreview", firstUri)).toContain("Output Preview diagnostics — file:///patterns/first/skirt.nui");
    expect(textForSurface("outputPreview", firstUri)).toContain("Output Preview failure");
    expect(textForSurface("canvas", secondUri)).toContain("Second full URI");

    feedback.disposeSession(canvasA);
    expect(collection().entries.get(canvasUri)).toHaveLength(1);
    expect(textForSurface("canvas", firstUri)).toContain("Canvas session B");
    expect(collection().entries.get(outputUri)).toHaveLength(1);

    expect(feedback.accept(outputA, publication("outputPreview", "output-a", 2, []))).toBe(true);
    expect(collection().entries.has(outputUri)).toBe(false);
    expect(collection().entries.get(canvasUri)).toHaveLength(1);
    expect(textForSurface("canvas", firstUri)).toContain("Canvas session B");
    feedback.dispose();
  });

  it("renders the complete selected-output fallback explanation in Japanese and English", () => {
    for (const locale of ["en", "ja"] as const) {
      const feedback = new SurfaceFeedbackDiagnostics((key, parameters) =>
        webviewPresentationTextFor(key as never, locale, parameters));
      feedback.setSourceLocationResolver(() => ({
        kind: "fallback",
        reasonKey: "surfaceFeedback.fallbackReason.outputNoExactSource"
      } as never));
      const session = feedback.createSession("outputPreview", "file:///patterns/dress.nui");
      confirm(feedback, session, `output-${locale}`);
      expect(feedback.accept(session, publication("outputPreview", `output-${locale}`, 1, [
        { id: "output-preview-unavailable", severity: "error", message: "Selected output evaluation failed." }
      ]))).toBe(true);

      const content = textForSurface("outputPreview", "file:///patterns/dress.nui");
      expect(content).toContain(locale === "en"
        ? "The selected output has no trustworthy current Source location."
        : "選択中の出力に、信頼できる現在のSource位置がありません。");
      expect(content).not.toContain("surfaceFeedback.fallbackReason.outputNoExactSource");
      feedback.dispose();
    }
  });

  it("uses current Source locations for native Problems and a readable virtual document only for unresolved locations", () => {
    const feedback = new SurfaceFeedbackDiagnostics();
    let sourceIsCurrent = true;
    feedback.setSourceLocationResolver((session, currentPublication, diagnostic) => {
      if (sourceIsCurrent && diagnostic.id === "exact" && currentPublication?.documentVersion === 5) {
        return {
          kind: "source",
          uri: "file:///workspace/current/skirt.nui",
          range: { start: { line: 4, character: 2 }, end: { line: 4, character: 9 } } as never
        };
      }
      return { kind: "fallback", reasonKey: "surfaceFeedback.fallbackReason.canvasElementOwnerMissing" };
    });
    const session = feedback.createSession("canvas", "file:///workspace/current/skirt.nui");
    confirm(feedback, session, "canvas-current");
    expect(feedback.accept(session, publication("canvas", "canvas-current", 1, [
      { id: "exact", severity: "error", message: "Current Source diagnostic" },
      { id: "unmapped", severity: "warning", message: "No authored location\nAdditional copyable detail" }
    ]))).toBe(true);

    const sourceEntries = collection().entries.get("file:///workspace/current/skirt.nui") as Array<{
      code?: string;
      message: string;
      range: { start: { line: number; character: number }; end: { line: number; character: number } };
    }>;
    expect(sourceEntries).toHaveLength(1);
    expect(sourceEntries[0]).toMatchObject({
      code: "exact",
      message: "Current Source diagnostic",
      range: { start: { line: 4, character: 2 }, end: { line: 4, character: 9 } }
    });
    const virtualUri = surfaceVirtualUriFor("canvas", "file:///workspace/current/skirt.nui");
    expect(collection().entries.get(virtualUri)).toHaveLength(1);
    expect(textFor("file:///workspace/current/skirt.nui")).toContain("No authored location");
    expect(textFor("file:///workspace/current/skirt.nui")).toContain("Additional copyable detail");
    expect(textFor("file:///workspace/current/skirt.nui")).toContain("no authored Source owner");
    expect(textFor("file:///workspace/current/skirt.nui")).not.toContain("Current Source diagnostic");

    sourceIsCurrent = false;
    feedback.refreshSourceLocations();
    expect(collection().entries.get("file:///workspace/current/skirt.nui")).toBeUndefined();
    expect(collection().entries.get(virtualUri)).toHaveLength(2);
    expect(textFor("file:///workspace/current/skirt.nui")).toContain("Current Source diagnostic");
    feedback.dispose();
  });

  it("accepts identical duplicate delivery and rejects old or conflicting presentations", () => {
    const feedback = new SurfaceFeedbackDiagnostics();
    const session = feedback.createSession("outputPreview", "file:///a.nui");
    confirm(feedback, session, "output-1");
    const current = publication("outputPreview", "output-1", 8, [{ id: "warn", severity: "warning", message: "current" }]);
    expect(feedback.accept(session, current)).toBe(true);
    const afterCurrent = textFor("file:///a.nui");
    expect(feedback.accept(session, current)).toBe(true);
    expect(textFor("file:///a.nui")).toBe(afterCurrent);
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

    expect(feedback.completeCanvasUpdate(session, {
      type: "canvasFrameDrawn", incarnationId: "canvas-1", ...frameIdentity(update!.generation)
    })).toBe(true);
    expect(item.text).not.toContain("$(sync~spin)");
    expect(textForSurface("canvas", "file:///a.nui")).not.toContain(`Update: ${update!.message}`);
    expect(textFor("file:///a.nui")).toContain("Unresolved geometry");
    feedback.dispose();
  });

  it("projects visible pending Canvas updates as document-qualified Problems Information from the same state as the status bar", () => {
    const feedback = new SurfaceFeedbackDiagnostics();
    const canvasA = feedback.createSession("canvas", "file:///patterns/a.nui");
    const canvasB = feedback.createSession("canvas", "file:///patterns/b.nui");
    confirm(feedback, canvasA, "canvas-a");
    confirm(feedback, canvasB, "canvas-b");
    const statusItem = mocks.statusItems[0]!;
    const infoFor = (documentUri: string) => (collection().entries.get(surfaceVirtualUriFor("canvas", documentUri)) ?? []) as Array<{
      source?: string;
      message: string;
      severity: number;
    }>;

    const updateA = feedback.beginCanvasUpdate(canvasA, { documentVersion: 5, message: "Canvas Aを更新中…" })!;
    const updateB = feedback.beginCanvasUpdate(canvasB, { documentVersion: 5, message: "Canvas Bを更新中…" })!;
    const frameFor = (documentUri: string, update: { generation: number; documentVersion: number }) => ({
      documentVersion: update.documentVersion,
      updateGeneration: update.generation,
      sourceRevision: 8,
      graphIdentity: { hostDocumentUri: documentUri, graphRevision: 14, sourceRevision: 8 },
      evaluationRevision: 14,
      evaluationRequestRevision: 29
    });
    const frameA = frameFor(canvasA.documentUri, updateA);
    const frameB = frameFor(canvasB.documentUri, updateB);
    expect(feedback.accept(canvasA, {
      ...publication("canvas", "canvas-a", 1, []),
      canvasUpdate: { generation: updateA.generation, frameIdentity: frameA }
    })).toBe(true);
    expect(feedback.accept(canvasB, {
      ...publication("canvas", "canvas-b", 1, []),
      canvasUpdate: { generation: updateB.generation, frameIdentity: frameB }
    })).toBe(true);
    expect.soft(infoFor(canvasA.documentUri)).toEqual([expect.objectContaining({
      source: "Canvas",
      message: updateA.message,
      severity: 2
    })]);
    expect.soft(infoFor(canvasB.documentUri)).toEqual([expect.objectContaining({
      source: "Canvas",
      message: updateB.message,
      severity: 2
    })]);
    expect.soft(collection().entries.has(canvasA.documentUri)).toBe(false);
    expect.soft(collection().entries.has(canvasB.documentUri)).toBe(false);
    expect.soft(textForSurface("canvas", canvasA.documentUri)).toContain(`Update: ${updateA.message}`);
    expect.soft(textForSurface("canvas", canvasB.documentUri)).toContain(`Update: ${updateB.message}`);
    expect.soft(statusItem.text).toContain("2 updating");

    expect(feedback.setVisible(canvasA, false)).toBe(true);
    expect.soft(infoFor(canvasA.documentUri).filter(({ severity }) => severity === 2)).toHaveLength(0);
    expect.soft(textForSurface("canvas", canvasA.documentUri)).not.toContain(`Update: ${updateA.message}`);
    expect.soft(infoFor(canvasB.documentUri)).toEqual(expect.arrayContaining([
      expect.objectContaining({ message: updateB.message, severity: 2 })
    ]));
    expect.soft(statusItem.text).toContain("Canvas Bを更新中…");

    expect(feedback.setVisible(canvasA, true)).toBe(true);
    const revealChallenge = feedback.beginIncarnationChallenge(canvasA);
    expect(revealChallenge).toBeTruthy();
    expect(feedback.confirmIncarnation(canvasA, {
      challengeId: revealChallenge!, incarnationId: "canvas-a-revealed"
    })).toBe("new");
    expect.soft(infoFor(canvasA.documentUri)).toEqual(expect.arrayContaining([
      expect.objectContaining({ message: updateA.message, severity: 2 })
    ]));
    expect.soft(statusItem.text).toContain("2 updating");

    const newerA = feedback.beginCanvasUpdate(canvasA, {
      documentVersion: 6,
      message: "Canvas Aの新しい描画を待機中…"
    })!;
    const staleFrame = frameIdentity(updateA.generation);
    expect(feedback.completeCanvasUpdate(canvasA, {
      type: "canvasFrameDrawn",
      incarnationId: "canvas-a-revealed",
      ...staleFrame
    })).toBe(false);
    expect.soft(infoFor(canvasA.documentUri)).toEqual(expect.arrayContaining([
      expect.objectContaining({ message: newerA.message, severity: 2 })
    ]));
    expect.soft(statusItem.text).toContain("$(sync~spin)");

    const currentFrame = frameFor(canvasA.documentUri, newerA);
    expect(feedback.accept(canvasA, {
      ...publication("canvas", "canvas-a-revealed", 3, []),
      documentVersion: newerA.documentVersion,
      canvasUpdate: { generation: newerA.generation, frameIdentity: currentFrame }
    })).toBe(true);
    expect(feedback.completeCanvasUpdate(canvasA, {
      type: "canvasFrameDrawn",
      incarnationId: "canvas-a-revealed",
      ...currentFrame
    })).toBe(true);
    expect.soft(infoFor(canvasA.documentUri).filter(({ severity }) => severity === 2)).toHaveLength(0);
    expect.soft(textForSurface("canvas", canvasA.documentUri)).not.toContain(`Update: ${newerA.message}`);
    expect.soft(infoFor(canvasB.documentUri)).toEqual(expect.arrayContaining([
      expect.objectContaining({ message: updateB.message, severity: 2 })
    ]));

    expect(feedback.markUnavailable(canvasB, 5, {
      id: "canvas-update-unavailable",
      severity: "error",
      message: "Canvas update failed"
    })).toBe(true);
    expect.soft(infoFor(canvasB.documentUri).filter(({ severity }) => severity === 2)).toHaveLength(0);
    expect.soft(textForSurface("canvas", canvasB.documentUri)).not.toContain(`Update: ${updateB.message}`);
    expect.soft(statusItem.text).not.toContain("$(sync~spin)");

    const pendingA = feedback.beginCanvasUpdate(canvasA, {
      documentVersion: 7,
      message: "Canvas A再描画中…"
    })!;
    expect.soft(infoFor(canvasA.documentUri)).toEqual(expect.arrayContaining([
      expect.objectContaining({ message: pendingA.message, severity: 2 })
    ]));
    feedback.disposeSession(canvasA);
    expect.soft(infoFor(canvasA.documentUri).filter(({ severity }) => severity === 2)).toHaveLength(0);
    expect.soft(textForSurface("canvas", canvasA.documentUri)).not.toContain(`Update: ${pendingA.message}`);
    expect.soft(statusItem.text).not.toContain("$(sync~spin)");
    feedback.disposeSession(canvasB);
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
    expect(textFor("file:///a.nui")).toContain("Retained real warning");

    const pending = feedback.beginCanvasUpdate(session, { documentVersion: 6, message: "Updating Canvas…" });
    const pendingFrame = { ...frameIdentity(pending!.generation), documentVersion: 6, updateGeneration: pending!.generation };
    expect(feedback.accept(session, {
      ...publication("canvas", "canvas-1", 13, warning),
      documentVersion: 6,
      canvasUpdate: { generation: pending!.generation, frameIdentity: pendingFrame }
    })).toBe(true);
    expect(feedback.setVisible(session, false)).toBe(true);
    expect(item.text).not.toContain("$(sync~spin)");
    expect(textFor("file:///a.nui")).toContain("Retained real warning");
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
    expect(textFor("file:///a.nui")).toContain("Retained real warning");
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
    expect(textFor("file:///a.nui")).toContain("Warning retained through hide");
    feedback.dispose();
  });

  it("does not consume graph-bound progress with terminal feedback from a provisional or different graph", () => {
    const feedback = new SurfaceFeedbackDiagnostics();
    const session = feedback.createSession("canvas", "file:///a.nui");
    confirm(feedback, session, "canvas-1");
    const update = feedback.beginCanvasUpdate(session, { documentVersion: 5, message: "Updating Canvas…" })!;
    const frame = frameIdentity(update.generation);
    expect(feedback.setCanvasUpdateGraphIdentity(session, update, frame.graphIdentity)).toBe(true);
    const terminal = { generation: update.generation, outcome: "terminal" as const };
    for (const [index, graphIdentity] of [
      undefined,
      { ...frame.graphIdentity, hostDocumentUri: "file:///other.nui" },
      { ...frame.graphIdentity, graphRevision: frame.graphIdentity.graphRevision - 1 },
      { ...frame.graphIdentity, sourceRevision: frame.graphIdentity.sourceRevision - 1 }
    ].entries()) {
      expect(feedback.accept(session, { ...publication("canvas", "canvas-1", index + 1, []),
        graphIdentity, canvasUpdate: terminal })).toBe(true);
      expect(feedback.currentCanvasUpdate(session)).toEqual(update);
    }
    expect(feedback.accept(session, { ...publication("canvas", "canvas-1", 5, []),
      graphIdentity: frame.graphIdentity, canvasUpdate: { generation: update.generation, frameIdentity: frame } })).toBe(true);
    expect(feedback.completeCanvasUpdate(session, { type: "canvasFrameDrawn", incarnationId: "canvas-1", ...frame })).toBe(true);
    expect(feedback.currentCanvasUpdate(session)).toBeNull();

    const next = feedback.beginCanvasUpdate(session, { documentVersion: 5, message: "Updating Canvas…" })!;
    expect(feedback.setCanvasUpdateGraphIdentity(session, next, frame.graphIdentity)).toBe(true);
    const error = [{ id: "evaluation-error", severity: "error" as const, message: "Current evaluation failed" }];
    expect(feedback.accept(session, { ...publication("canvas", "canvas-1", 6, error),
      graphIdentity: frame.graphIdentity, canvasUpdate: terminal })).toBe(true);
    expect(feedback.currentCanvasUpdate(session)).toEqual(next); // old generation does not consume new progress
    expect(feedback.accept(session, { ...publication("canvas", "canvas-1", 7, error),
      graphIdentity: frame.graphIdentity, canvasUpdate: { ...terminal, generation: next.generation } })).toBe(true);
    expect(feedback.currentCanvasUpdate(session)).toBeNull();
    expect(textFor("file:///a.nui")).toContain("Current evaluation failed");

    const local = feedback.beginCanvasUpdate(session, { documentVersion: 5, message: "Updating local Canvas…" })!;
    expect(feedback.accept(session, { ...publication("canvas", "canvas-1", 8, error),
      canvasUpdate: { ...terminal, generation: local.generation } })).toBe(true);
    expect(feedback.currentCanvasUpdate(session)).toBeNull(); // graphless local terminal remains supported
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
    expect(textFor("file:///a.nui")).toContain(warning.message);
    expect(item.text).not.toContain("$(sync~spin)");

    expect(feedback.markUnavailable(session, 5, {
      id: "canvas-update-unavailable",
      severity: "error",
      message: "Unexpected internal compiler failure: injected exception"
    })).toBe(true);
    expect(feedback.beginCanvasUpdate(session, { documentVersion: 5, message: "stale retry" })).toBeNull();
    expect(textFor("file:///a.nui")).toContain("Unexpected internal compiler failure: injected exception");
    expect(feedback.accept(session, { ...publication("canvas", "canvas-1", 1, []), documentVersion: 4 })).toBe(false);
    expect(feedback.accept(session, {
      ...publication("canvas", "canvas-1", 2, [{ id: "recovered", severity: "warning", message: "Current warning" }]),
      documentVersion: 6
    })).toBe(true);
    expect(textFor("file:///a.nui")).toContain("Current warning");
    expect(textFor("file:///a.nui")).not.toContain("injected exception");
    feedback.dispose();
  });
});
