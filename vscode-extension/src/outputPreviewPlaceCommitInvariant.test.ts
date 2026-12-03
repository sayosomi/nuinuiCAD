import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import type { TextDocument, TextEditor, WebviewPanel } from "vscode";
import { describe, expect, it, vi } from "vitest";
import type { VscodeToExtensionMessage } from "../../src/vscode/protocol";
import { createOutputPreviewSourceInteractionFeature } from "./outputPreviewSourceInteractionFeature";

const mocks = vi.hoisted(() => {
  type Position = { line: number; character: number };
  class Range {
    constructor(readonly start: Position, readonly end: Position) {}
  }
  const replace = vi.fn();
  const WorkspaceEdit = vi.fn(function () { return { replace }; });
  return { Range, replace, WorkspaceEdit, applyEdit: vi.fn() };
});
vi.mock("vscode", () => ({
  Range: mocks.Range,
  WorkspaceEdit: mocks.WorkspaceEdit,
  workspace: { applyEdit: mocks.applyEdit }
}));

const extensionPath = resolve(process.cwd(), "vscode-extension/src/extension.ts");
const featurePath = resolve(process.cwd(), "vscode-extension/src/outputPreviewSourceInteractionFeature.ts");
const outputPreviewFeaturePath = resolve(process.cwd(), "vscode-extension/src/outputPreviewFeature.ts");

const outputPreviewPlaceCommitSource = (): Promise<string> => readFile(featurePath, "utf8");

type PlaceCommit = Extract<VscodeToExtensionMessage, { type: "outputPreviewPlaceCommit" }>;
const source = "nui 1\nplace G(at: (10, 20))\n";
const rawSource = source.replaceAll("\n", "\r\n");
const xPatch = { range: { from: 19, to: 21 }, expectedText: "10", replacement: "-3" };
const yPatch = { range: { from: 23, to: 25 }, expectedText: "20", replacement: "25.5" };
const commit: PlaceCommit = {
  type: "outputPreviewPlaceCommit",
  documentVersion: 7,
  normalizedSourceSnapshot: source,
  statementRange: { from: 6, to: 27 },
  patches: [xPatch, yPatch]
};

const commitFixture = () => {
  mocks.WorkspaceEdit.mockClear();
  mocks.replace.mockClear();
  mocks.applyEdit.mockReset().mockResolvedValue(true);
  const uri = { scheme: "file", fsPath: "/tmp/place.nui" };
  const document = {
    uri,
    version: 7,
    getText: () => rawSource,
    positionAt: (offset: number) => {
      const lines = rawSource.slice(0, offset).split("\r\n");
      return { line: lines.length - 1, character: lines.at(-1)!.length };
    }
  } as unknown as TextDocument;
  const editorEdit = vi.fn();
  const resync = vi.fn();
  const feature = createOutputPreviewSourceInteractionFeature({
    isAuthorityCurrent: () => true,
    revalidateAuthority: async () => true,
    isOpenDocument: () => true,
    isNormalizedRangeSafe: () => true,
    visibleEditorFor: () => ({ edit: editorEdit }) as unknown as TextEditor,
    resyncOutputPreview: resync
  });
  const session = { document, panel: { active: true } as WebviewPanel };
  return {
    uri, session, resync, editorEdit,
    apply: (message: PlaceCommit) => feature.applyPlaceCommit(session, message)
  };
};

describe("Output Preview place native Undo boundary", () => {
  it("keeps Source navigation exact-current and fail-closed", async () => {
    const source = await outputPreviewPlaceCommitSource();

    expect(source).toContain("!session.panel.active");
    expect(source).toContain("session.document.version !== message.documentVersion");
    expect(source).toContain("isNormalizedRangeSafe");
    expect(source).toContain("vscode.window.showTextDocument(session.document");
    expect(source).toContain('vscode.commands.executeCommand("editor.unfold")');
    expect(source).toContain("editor.revealRange(range");
  });

  it("writes both coordinate replacements to one native WorkspaceEdit for CRLF Source", async () => {
    const fixture = commitFixture();
    await fixture.apply(commit);

    expect(mocks.WorkspaceEdit).toHaveBeenCalledOnce();
    expect(mocks.replace.mock.calls).toEqual([
      [fixture.uri, { start: { line: 1, character: 13 }, end: { line: 1, character: 15 } }, "-3"],
      [fixture.uri, { start: { line: 1, character: 17 }, end: { line: 1, character: 19 } }, "25.5"]
    ]);
    expect(mocks.applyEdit).toHaveBeenCalledExactlyOnceWith(mocks.WorkspaceEdit.mock.results[0]?.value);
    for (const order of mocks.replace.mock.invocationCallOrder) {
      expect(order).toBeLessThan(mocks.applyEdit.mock.invocationCallOrder[0]!);
    }
    expect(fixture.editorEdit).not.toHaveBeenCalled();
    expect(fixture.resync).not.toHaveBeenCalled();
  });

  it.each([
    ["stale document version", { ...commit, documentVersion: 6 }],
    ["stale Source snapshot", { ...commit, normalizedSourceSnapshot: source.replace("G", "H") }],
    ["mismatched second patch", { ...commit, patches: [xPatch, { ...yPatch, expectedText: "99" }] }],
    ["second patch outside the statement", {
      ...commit, patches: [xPatch, { ...yPatch, range: { from: 4, to: 5 }, expectedText: "1" }]
    }]
  ] satisfies Array<[string, PlaceCommit]>)("resyncs without editing for a %s", async (_scenario, message) => {
    const fixture = commitFixture();
    await fixture.apply(message);

    expect(mocks.WorkspaceEdit).not.toHaveBeenCalled();
    expect(mocks.replace).not.toHaveBeenCalled();
    expect(mocks.applyEdit).not.toHaveBeenCalled();
    expect(fixture.editorEdit).not.toHaveBeenCalled();
    expect(fixture.resync).toHaveBeenCalledExactlyOnceWith(fixture.session);
  });

  it("delegates the production root message paths to the feature owner", async () => {
    const [extensionSource, outputPreviewFeatureSource] = await Promise.all([
      readFile(extensionPath, "utf8"),
      readFile(outputPreviewFeaturePath, "utf8")
    ]);

    expect(extensionSource).toContain("registerOutputPreviewFeature");
    expect(extensionSource).toContain("outputPreviewFeature,");
    expect(outputPreviewFeatureSource).toContain("createOutputPreviewSourceInteractionFeature");
    expect(outputPreviewFeatureSource).toContain("sourceInteraction.handleSourceNavigation(session, message)");
    expect(outputPreviewFeatureSource).toContain("sourceInteraction.applyPlaceCommit(session, message)");
  });
});
