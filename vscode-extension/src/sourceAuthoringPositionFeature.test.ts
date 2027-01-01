import { beforeEach, describe, expect, it, vi } from "vitest";
import { sourcePositionTestDocument } from "./sourcePositionTestDocument";

const mocks = vi.hoisted(() => ({
  selectionListeners: [] as Array<(event: { textEditor: TestEditor; kind?: number }) => void>,
  documentChangeListeners: [] as Array<(event: { document: TestDocument; contentChanges: unknown[]; reason?: number }) => void>,
  closeListeners: [] as Array<(document: TestDocument) => void>
}));

type TestDocument = ReturnType<typeof sourcePositionTestDocument>;

type TestEditor = {
  document: TestDocument;
  selection: { active: { line: number; character: number } };
};

const disposable = (dispose: () => void = () => undefined) => ({ dispose });

vi.mock("vscode", () => ({
  window: {
    onDidChangeTextEditorSelection: (listener: (event: { textEditor: TestEditor; kind?: number }) => void) => {
      mocks.selectionListeners.push(listener);
      return disposable();
    },
    activeTextEditor: null
  },
  workspace: {
    onDidChangeTextDocument: (listener: (event: { document: TestDocument; contentChanges: unknown[]; reason?: number }) => void) => {
      mocks.documentChangeListeners.push(listener);
      return disposable();
    },
    onDidCloseTextDocument: (listener: (document: TestDocument) => void) => {
      mocks.closeListeners.push(listener);
      return disposable();
    }
  },
  TextEditorSelectionChangeKind: { Keyboard: 1, Mouse: 2 },
  TextDocumentChangeReason: { Undo: 1, Redo: 2 },
  Disposable: {
    from: (...items: Array<{ dispose: () => void }>) => disposable(() => {
      for (const item of items) item.dispose();
    })
  }
}));

import { registerVscodeSourceAuthoringPositionFeature } from "./sourceAuthoringPositionFeature";

const documentFor = sourcePositionTestDocument;

beforeEach(() => {
  mocks.selectionListeners.length = 0;
  mocks.documentChangeListeners.length = 0;
  mocks.closeListeners.length = 0;
});

describe("shared VS Code Source authoring position owner", () => {
  it("supplies one retained position to free-point command requests", () => {
    const document = documentFor();
    const editor = { document, selection: { active: { line: 4, character: 2 } } };
    const feature = registerVscodeSourceAuthoringPositionFeature();
    mocks.selectionListeners[0]?.({ textEditor: editor, kind: 1 });

    const freeRequestId = feature.beginCommandOwnedEdit({
      sessionToken: {},
      document,
      sourcePosition: { documentVersion: 1, line: 4, character: 2 }
    });

    expect(freeRequestId).toEqual(expect.any(Number));
    expect(feature.sourceAuthoringPositionFor(document)).toEqual({ documentVersion: 1, line: 4, character: 2 });
    feature.dispose();
  });

  it("advances only after the marked host edit is observed and accepted", () => {
    const document = documentFor();
    const feature = registerVscodeSourceAuthoringPositionFeature();
    mocks.selectionListeners[0]?.({
      textEditor: { document, selection: { active: { line: 2, character: 1 } } },
      kind: 1
    });
    const requestId = feature.beginCommandOwnedEdit({
      sessionToken: {},
      document,
      sourcePosition: { documentVersion: 1, line: 2, character: 1 }
    })!;
    feature.markCommandOwnedEdit(requestId);
    document.version = 2;
    mocks.documentChangeListeners[0]?.({ document, contentChanges: [{}] });

    expect(feature.completeCommandOwnedEdit({
      requestId,
      document,
      documentVersion: 2,
      postPosition: { line: 2, character: 25 }
    })).toBe(true);
    expect(feature.sourceAuthoringPositionFor(document)).toEqual({
      documentVersion: 2,
      line: 2,
      character: 25
    });
    feature.dispose();
  });

  it("does not advance a rejected command-owned edit", () => {
    const document = documentFor();
    const feature = registerVscodeSourceAuthoringPositionFeature();
    mocks.selectionListeners[0]?.({
      textEditor: { document, selection: { active: { line: 2, character: 1 } } },
      kind: 1
    });
    const requestId = feature.beginCommandOwnedEdit({
      sessionToken: {},
      document,
      sourcePosition: { documentVersion: 1, line: 2, character: 1 }
    })!;
    feature.markCommandOwnedEdit(requestId);
    feature.rejectCommandOwnedEdit(requestId);
    document.version = 2;

    expect(feature.completeCommandOwnedEdit({
      requestId,
      document,
      documentVersion: 2,
      postPosition: { line: 2, character: 25 }
    })).toBe(false);
    expect(feature.sourceAuthoringPositionFor(document)).toEqual({ documentVersion: 1, line: 2, character: 1 });
    feature.dispose();
  });

  it("refreshes after an ordinary edit when the current editor exposes a URI-equivalent document object", async () => {
    const document = documentFor();
    const currentDocument = documentFor(2);
    const feature = registerVscodeSourceAuthoringPositionFeature();
    mocks.selectionListeners[0]?.({
      textEditor: { document, selection: { active: { line: 2, character: 1 } } },
      kind: 1
    });

    const activeTextEditor = (await import("vscode")).window as unknown as { activeTextEditor: TestEditor | null };
    activeTextEditor.activeTextEditor = {
      document: currentDocument,
      selection: { active: { line: 7, character: 8 } }
    };
    document.version = 2;
    mocks.documentChangeListeners[0]?.({ document, contentChanges: [{}] });
    await Promise.resolve();

    expect(feature.sourceAuthoringPositionFor(document)).toEqual({
      documentVersion: 2,
      line: 7,
      character: 8
    });
    feature.dispose();
  });
  it("reuses the anchor history for an explicitly scoped TypeScript source without widening NUI",()=>{
    const ts=Object.assign(documentFor(1,"","/pattern.ts"),{languageId:"typescript"});
    const nui=documentFor();
    const legacy=registerVscodeSourceAuthoringPositionFeature();
    const feature=registerVscodeSourceAuthoringPositionFeature({supportsDocument:doc=>doc.languageId==="typescript"&&doc.uri.scheme==="file"});
    for(const listener of mocks.selectionListeners){
      listener({textEditor:{document:ts,selection:{active:{line:3,character:2}}},kind:2});
      listener({textEditor:{document:nui,selection:{active:{line:7,character:1}}},kind:2});
    }
    expect(legacy.sourceAuthoringPositionFor(ts)).toBeNull();
    expect(feature.sourceAuthoringPositionFor(nui)).toBeNull();
    const initial={documentVersion:1,line:3,character:2};
    expect(feature.sourceAuthoringPositionFor(ts)).toEqual(initial);
    const id=feature.beginCommandOwnedEdit({sessionToken:{},document:ts,sourcePosition:initial})!;
    expect(id).toEqual(expect.any(Number));
    feature.markCommandOwnedEdit(id);
    ts.version=2;
    mocks.documentChangeListeners[1]!({document:ts,contentChanges:[{}]});
    expect(feature.completeCommandOwnedEdit({requestId:id,document:ts,documentVersion:2,postPosition:{line:4,character:2}})).toBe(true);
    expect(feature.sourceAuthoringPositionFor(ts)).toEqual({documentVersion:2,line:4,character:2});
    ts.version=3;mocks.documentChangeListeners[1]!({document:ts,contentChanges:[{}],reason:1});
    expect(feature.sourceAuthoringPositionFor(ts)).toEqual({documentVersion:3,line:3,character:2});
    ts.version=4;mocks.documentChangeListeners[1]!({document:ts,contentChanges:[{}],reason:2});
    expect(feature.sourceAuthoringPositionFor(ts)).toEqual({documentVersion:4,line:4,character:2});
    feature.dispose();legacy.dispose();
  });
});
