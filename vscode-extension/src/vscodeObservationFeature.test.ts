import { beforeEach, describe, expect, it, vi } from "vitest";
import type { VscodeCanvasObservationSnapshot } from "../../src/vscode/protocol";
import {
  VscodeObservationState,
  type VscodeObservationHostDocument,
  type VscodeObservationHostFacts
} from "./vscodeObservationState";

const mocks = vi.hoisted(() => ({
  executeCommand: vi.fn(),
  activeEditorListeners: [] as Array<() => void>,
  tabListeners: [] as Array<() => void>,
  tabGroupListeners: [] as Array<() => void>
}));

const removeListener = (listeners: Array<() => void>, listener: () => void): void => {
  const index = listeners.indexOf(listener);
  if (index >= 0) listeners.splice(index, 1);
};

vi.mock("vscode", () => ({
  commands: {
    executeCommand: mocks.executeCommand
  },
  window: {
    onDidChangeActiveTextEditor: (listener: () => void) => {
      mocks.activeEditorListeners.push(listener);
      return { dispose: () => removeListener(mocks.activeEditorListeners, listener) };
    },
    tabGroups: {
      onDidChangeTabs: (listener: () => void) => {
        mocks.tabListeners.push(listener);
        return { dispose: () => removeListener(mocks.tabListeners, listener) };
      },
      onDidChangeTabGroups: (listener: () => void) => {
        mocks.tabGroupListeners.push(listener);
        return { dispose: () => removeListener(mocks.tabGroupListeners, listener) };
      }
    }
  }
// @ts-expect-error Vitest's runtime supports the virtual-module options used here.
}), { virtual: true });

import {
  registerVscodeObservationFeature,
  VSCODE_CANVAS_CAN_SELECT_INSTANCE_CONTEXT_KEY,
  VSCODE_CANVAS_HAS_COORDINATE_POINT_CONVERSION_TARGET_CONTEXT_KEY,
  VSCODE_CANVAS_HAS_SELECTION_CONTEXT_KEY
} from "./vscodeObservationFeature";

const documentUri = "file:///tmp/pattern.nui";

const hostDocument = (
  overrides: Partial<VscodeObservationHostDocument> = {}
): VscodeObservationHostDocument => ({
  documentUri,
  documentPath: "/tmp/pattern.nui",
  documentVersion: 3,
  isDirty: true,
  activeSurface: "canvas",
  sourceSelection: null,
  diagnostics: [],
  canvasSessionPresent: true,
  outputPreviewSessionPresent: false,
  ...overrides
});

const factsFor = (
  documents: readonly VscodeObservationHostDocument[]
): readonly VscodeObservationHostFacts[] => documents.map((document) => {
  const { diagnostics, ...facts } = document;
  void diagnostics;
  return facts;
});

const runtimeSnapshot = (
  documentVersion = 3,
  selectedElementIds: readonly string[] = ["point-a"],
  canvasCanSelectInstance = false
): VscodeCanvasObservationSnapshot => ({
  documentVersion,
  selectedElementIds,
  canvasCanSelectInstance,
  selectionSubject: { kind: "elements" },
  compiledDocumentRevision: 8,
  previewActive: false,
  evaluationRevision: 8,
  evaluationRequestRevision: 13,
  evaluationStatus: "ready",
  evaluationSource: "rust",
  rustEligible: true,
  isStale: false,
  isCurrent: true,
  errorCount: 0,
  warningCount: 0,
  errorSummaries: [],
  warningSummaries: []
});

const publication = (
  snapshot = runtimeSnapshot(),
  overrides: Partial<{
    sessionDocumentUri: string;
    currentDocumentVersion: number;
  }> = {}
) => ({
  sessionDocumentUri: documentUri,
  sessionSurfaceKind: "canvas" as const,
  sessionIsCurrent: true,
  currentDocumentVersion: 3,
  snapshot,
  ...overrides
});

const flushContextUpdates = async (): Promise<void> => {
  for (let index = 0; index < 10; index += 1) await Promise.resolve();
};

const contextValue = (key: string): boolean | undefined => {
  const calls = mocks.executeCommand.mock.calls.filter(
    (call) => call[0] === "setContext" && call[1] === key
  );
  return calls.at(-1)?.[2] as boolean | undefined;
};

const freshProjectionEvents = [
  ["active editor changes", () => mocks.activeEditorListeners],
  ["Tab changes", () => mocks.tabListeners],
  ["Tab Group changes", () => mocks.tabGroupListeners]
] as const;

beforeEach(() => {
  mocks.executeCommand.mockReset();
  mocks.executeCommand.mockResolvedValue(undefined);
  mocks.activeEditorListeners = [];
  mocks.tabListeners = [];
  mocks.tabGroupListeners = [];
});

describe("registerVscodeObservationFeature", () => {
  it("refreshes lightweight host facts once for the initial context projection", async () => {
    const hostDocuments = vi.fn(() => [hostDocument()]);
    const hostFacts = vi.fn(() => factsFor([hostDocument()]));
    const feature = registerVscodeObservationFeature(
      { hostDocuments, hostFacts },
      new VscodeObservationState()
    );

    await flushContextUpdates();
    expect(hostFacts).toHaveBeenCalledTimes(1);
    expect(hostDocuments).not.toHaveBeenCalled();

    feature.dispose();
    await flushContextUpdates();
  });

  it.each(freshProjectionEvents)("refreshes lightweight host facts once for %s", async (_event, getListeners) => {
    const hostDocuments = vi.fn(() => [hostDocument()]);
    const hostFacts = vi.fn(() => factsFor([hostDocument()]));
    const feature = registerVscodeObservationFeature(
      { hostDocuments, hostFacts },
      new VscodeObservationState()
    );
    await flushContextUpdates();
    hostFacts.mockClear();
    hostDocuments.mockClear();

    for (const listener of [...getListeners()]) listener();
    await flushContextUpdates();
    expect(hostFacts).toHaveBeenCalledTimes(1);
    expect(hostDocuments).not.toHaveBeenCalled();

    feature.dispose();
    await flushContextUpdates();
  });

  it("keeps cached projections at zero host calls apart from publication freshness", async () => {
    const hostDocuments = vi.fn(() => [hostDocument()]);
    const hostFacts = vi.fn(() => factsFor([hostDocument()]));
    const feature = registerVscodeObservationFeature(
      { hostDocuments, hostFacts },
      new VscodeObservationState()
    );
    await flushContextUpdates();

    hostFacts.mockClear();
    hostDocuments.mockClear();
    expect(feature.acceptCanvasPublication(publication())).toBe(true);
    expect(hostFacts).toHaveBeenCalledTimes(1);
    expect(hostDocuments).not.toHaveBeenCalled();
    await flushContextUpdates();

    for (const projectCachedContext of [
      () => feature.invalidateDocumentRuntime(documentUri),
      () => feature.removeCanvasSession(documentUri),
      () => feature.removeDocument(documentUri)
    ]) {
      hostFacts.mockClear();
      hostDocuments.mockClear();
      projectCachedContext();
      expect(hostFacts).not.toHaveBeenCalled();
      expect(hostDocuments).not.toHaveBeenCalled();
    }

    hostFacts.mockClear();
    hostDocuments.mockClear();
    feature.dispose();
    expect(hostFacts).not.toHaveBeenCalled();
    expect(hostDocuments).not.toHaveBeenCalled();
    await flushContextUpdates();
  });

  it("owns provider setup and projects exact-current active Canvas selection", async () => {
    let document = hostDocument();
    const state = new VscodeObservationState();
    const hostDocuments = vi.fn(() => [document]);
    const hostFacts = vi.fn(() => factsFor([document]));
    const feature = registerVscodeObservationFeature({ hostDocuments, hostFacts }, state);

    await flushContextUpdates();
    expect(contextValue(VSCODE_CANVAS_HAS_SELECTION_CONTEXT_KEY)).toBe(false);
    expect(contextValue(VSCODE_CANVAS_CAN_SELECT_INSTANCE_CONTEXT_KEY)).toBe(false);
    expect(contextValue(VSCODE_CANVAS_HAS_COORDINATE_POINT_CONVERSION_TARGET_CONTEXT_KEY)).toBe(false);

    expect(feature.acceptCanvasPublication(publication({
      ...runtimeSnapshot(),
      coordinatePointConversionTargetIds: ["point-a"]
    }))).toBe(true);
    await flushContextUpdates();
    expect(hostFacts).toHaveBeenCalled();
    expect(hostDocuments).not.toHaveBeenCalled();
    expect(state.snapshot().documents[0]?.canvas?.selectedElementIds).toEqual(["point-a"]);
    expect(hostDocuments).toHaveBeenCalledTimes(1);
    expect(contextValue(VSCODE_CANVAS_HAS_SELECTION_CONTEXT_KEY)).toBe(true);
    expect(contextValue(VSCODE_CANVAS_CAN_SELECT_INSTANCE_CONTEXT_KEY)).toBe(false);
    expect(contextValue(VSCODE_CANVAS_HAS_COORDINATE_POINT_CONVERSION_TARGET_CONTEXT_KEY)).toBe(true);

    document = hostDocument({ activeSurface: "source" });
    for (const listener of [...mocks.activeEditorListeners]) listener();
    await flushContextUpdates();
    expect(contextValue(VSCODE_CANVAS_HAS_SELECTION_CONTEXT_KEY)).toBe(false);
    expect(contextValue(VSCODE_CANVAS_CAN_SELECT_INSTANCE_CONTEXT_KEY)).toBe(false);
    expect(contextValue(VSCODE_CANVAS_HAS_COORDINATE_POINT_CONVERSION_TARGET_CONTEXT_KEY)).toBe(false);

    document = hostDocument({ activeSurface: "canvas" });
    for (const listener of [...mocks.tabListeners]) listener();
    await flushContextUpdates();
    expect(contextValue(VSCODE_CANVAS_HAS_SELECTION_CONTEXT_KEY)).toBe(true);
    expect(contextValue(VSCODE_CANVAS_CAN_SELECT_INSTANCE_CONTEXT_KEY)).toBe(false);
    expect(contextValue(VSCODE_CANVAS_HAS_COORDINATE_POINT_CONVERSION_TARGET_CONTEXT_KEY)).toBe(true);

    feature.dispose();
    await flushContextUpdates();
    expect(feature.acceptCanvasPublication(publication())).toBe(false);
    expect(state.snapshot().documents).toEqual([]);
    expect(contextValue(VSCODE_CANVAS_HAS_SELECTION_CONTEXT_KEY)).toBe(false);
    expect(contextValue(VSCODE_CANVAS_CAN_SELECT_INSTANCE_CONTEXT_KEY)).toBe(false);
    expect(contextValue(VSCODE_CANVAS_HAS_COORDINATE_POINT_CONVERSION_TARGET_CONTEXT_KEY)).toBe(false);
  });

  it("reprojects when the active Canvas changes without a new selection publication", async () => {
    const secondDocumentUri = "file:///tmp/second.nui";
    let documents: readonly VscodeObservationHostDocument[] = [
      hostDocument(),
      hostDocument({
        documentUri: secondDocumentUri,
        documentPath: "/tmp/second.nui",
        activeSurface: "none"
      })
    ];
    const state = new VscodeObservationState();
    const feature = registerVscodeObservationFeature({
      hostDocuments: () => documents,
      hostFacts: () => factsFor(documents)
    }, state);

    expect(feature.acceptCanvasPublication(publication())).toBe(true);
    expect(feature.acceptCanvasPublication(publication(runtimeSnapshot(3, []), {
      sessionDocumentUri: secondDocumentUri
    }))).toBe(true);
    await flushContextUpdates();
    expect(contextValue(VSCODE_CANVAS_HAS_SELECTION_CONTEXT_KEY)).toBe(true);
    expect(contextValue(VSCODE_CANVAS_CAN_SELECT_INSTANCE_CONTEXT_KEY)).toBe(false);

    documents = [
      hostDocument({ activeSurface: "none" }),
      hostDocument({
        documentUri: secondDocumentUri,
        documentPath: "/tmp/second.nui",
        activeSurface: "canvas"
      })
    ];
    for (const listener of [...mocks.tabListeners]) listener();
    await flushContextUpdates();
    expect(contextValue(VSCODE_CANVAS_HAS_SELECTION_CONTEXT_KEY)).toBe(false);
    expect(contextValue(VSCODE_CANVAS_CAN_SELECT_INSTANCE_CONTEXT_KEY)).toBe(false);

    documents = [
      hostDocument(),
      hostDocument({
        documentUri: secondDocumentUri,
        documentPath: "/tmp/second.nui",
        activeSurface: "none"
      })
    ];
    for (const listener of [...mocks.tabGroupListeners]) listener();
    await flushContextUpdates();
    expect(contextValue(VSCODE_CANVAS_HAS_SELECTION_CONTEXT_KEY)).toBe(true);
    expect(contextValue(VSCODE_CANVAS_CAN_SELECT_INSTANCE_CONTEXT_KEY)).toBe(false);

    feature.dispose();
  });

  it("#1837 withdraws only an exact current Canvas session and clears cached context", async () => {
    const documents = [hostDocument()];
    const hostDocuments = vi.fn(() => documents);
    const hostFacts = vi.fn(() => factsFor(documents));
    const state = new VscodeObservationState();
    const feature = registerVscodeObservationFeature({ hostDocuments, hostFacts }, state);
    const { snapshot: _unused, ...session } = publication();
    void _unused;
    const withdrawal = { ...session, snapshot: null, documentVersion: session.currentDocumentVersion };
    expect(feature.acceptCanvasPublication(publication(runtimeSnapshot(3, ["graph-a"], true)))).toBe(true);
    await flushContextUpdates();
    expect(contextValue(VSCODE_CANVAS_HAS_SELECTION_CONTEXT_KEY)).toBe(true);
    expect(contextValue(VSCODE_CANVAS_CAN_SELECT_INSTANCE_CONTEXT_KEY)).toBe(true);

    expect(feature.acceptCanvasPublication({ ...withdrawal, documentVersion: 2 })).toBe(false);
    expect(feature.acceptCanvasPublication({ ...withdrawal, sessionIsCurrent: false })).toBe(false);
    expect(feature.acceptCanvasPublication({ ...withdrawal, sessionSurfaceKind: "outputPreview" })).toBe(false);
    expect(feature.acceptCanvasPublication({
      ...withdrawal, sessionDocumentUri: "file:///tmp/other.nui"
    })).toBe(false);
    expect(state.cachedSnapshot().documents[0]?.canvas?.selectedElementIds).toEqual(["graph-a"]);

    expect(feature.acceptCanvasPublication(withdrawal)).toBe(true);
    expect(state.cachedSnapshot().documents[0]?.canvas).toBeNull();
    await vi.waitFor(() => {
      expect(contextValue(VSCODE_CANVAS_HAS_SELECTION_CONTEXT_KEY)).toBe(false);
      expect(contextValue(VSCODE_CANVAS_CAN_SELECT_INSTANCE_CONTEXT_KEY)).toBe(false);
    });
    expect(hostDocuments).not.toHaveBeenCalled();

    expect(feature.acceptCanvasPublication(publication(runtimeSnapshot(3, ["graph-b"])))).toBe(true);
    await flushContextUpdates();
    expect(contextValue(VSCODE_CANVAS_HAS_SELECTION_CONTEXT_KEY)).toBe(true);
    expect(state.cachedSnapshot().documents[0]?.canvas?.selectedElementIds).toEqual(["graph-b"]);
    feature.dispose();
  });

  it("projects accepted Select Instance availability and clears it for an ineligible snapshot", async () => {
    const state = new VscodeObservationState();
    const documents = [hostDocument()];
    const feature = registerVscodeObservationFeature({
      hostDocuments: () => documents,
      hostFacts: () => factsFor(documents)
    }, state);

    expect(feature.acceptCanvasPublication(publication(runtimeSnapshot(3, ["body"], true)))).toBe(true);
    await flushContextUpdates();
    expect(contextValue(VSCODE_CANVAS_CAN_SELECT_INSTANCE_CONTEXT_KEY)).toBe(true);

    expect(feature.acceptCanvasPublication(publication(runtimeSnapshot(3, ["instance"], false)))).toBe(true);
    await flushContextUpdates();
    expect(contextValue(VSCODE_CANVAS_CAN_SELECT_INSTANCE_CONTEXT_KEY)).toBe(false);

    feature.dispose();
  });

  it("invalidates Canvas selection context for source changes and Canvas disposal", async () => {
    const state = new VscodeObservationState();
    const documents = [hostDocument()];
    const feature = registerVscodeObservationFeature({
      hostDocuments: () => documents,
      hostFacts: () => factsFor(documents)
    }, state);

    expect(feature.acceptCanvasPublication(publication())).toBe(true);
    await flushContextUpdates();
    expect(contextValue(VSCODE_CANVAS_HAS_SELECTION_CONTEXT_KEY)).toBe(true);
    expect(contextValue(VSCODE_CANVAS_CAN_SELECT_INSTANCE_CONTEXT_KEY)).toBe(false);

    feature.invalidateDocumentRuntime(documentUri);
    await flushContextUpdates();
    expect(state.snapshot().documents[0]?.canvas).toBeNull();
    expect(contextValue(VSCODE_CANVAS_HAS_SELECTION_CONTEXT_KEY)).toBe(false);
    expect(contextValue(VSCODE_CANVAS_CAN_SELECT_INSTANCE_CONTEXT_KEY)).toBe(false);

    expect(feature.acceptCanvasPublication(publication())).toBe(true);
    await flushContextUpdates();
    expect(contextValue(VSCODE_CANVAS_HAS_SELECTION_CONTEXT_KEY)).toBe(true);
    expect(contextValue(VSCODE_CANVAS_CAN_SELECT_INSTANCE_CONTEXT_KEY)).toBe(false);

    feature.removeCanvasSession(documentUri);
    await flushContextUpdates();
    expect(state.snapshot().documents[0]?.canvas).toBeNull();
    expect(contextValue(VSCODE_CANVAS_HAS_SELECTION_CONTEXT_KEY)).toBe(false);
    expect(contextValue(VSCODE_CANVAS_CAN_SELECT_INSTANCE_CONTEXT_KEY)).toBe(false);

    feature.dispose();
  });

  it("removes closed documents and rejects stale publications fail-closed", async () => {
    const state = new VscodeObservationState();
    let documents: readonly VscodeObservationHostDocument[] = [hostDocument()];
    const feature = registerVscodeObservationFeature({
      hostDocuments: () => documents,
      hostFacts: () => factsFor(documents)
    }, state);

    expect(feature.acceptCanvasPublication(publication())).toBe(true);
    await flushContextUpdates();
    expect(contextValue(VSCODE_CANVAS_HAS_SELECTION_CONTEXT_KEY)).toBe(true);
    expect(contextValue(VSCODE_CANVAS_CAN_SELECT_INSTANCE_CONTEXT_KEY)).toBe(false);

    documents = [hostDocument({ documentVersion: 4 })];
    expect(feature.acceptCanvasPublication(publication())).toBe(false);
    await flushContextUpdates();
    expect(contextValue(VSCODE_CANVAS_HAS_SELECTION_CONTEXT_KEY)).toBe(false);
    expect(contextValue(VSCODE_CANVAS_CAN_SELECT_INSTANCE_CONTEXT_KEY)).toBe(false);

    documents = [];
    feature.removeDocument(documentUri);
    await flushContextUpdates();
    expect(state.snapshot().documents).toEqual([]);
    expect(feature.acceptCanvasPublication(publication())).toBe(false);
    expect(contextValue(VSCODE_CANVAS_HAS_SELECTION_CONTEXT_KEY)).toBe(false);
    expect(contextValue(VSCODE_CANVAS_CAN_SELECT_INSTANCE_CONTEXT_KEY)).toBe(false);

    feature.dispose();
  });
});
