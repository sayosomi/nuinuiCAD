import type { TextDocument } from "vscode";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as analysis from "./languageAnalysisSession";
import { createOpenDocumentAnalysisRegistry } from "./openDocumentAnalysisRegistry";

const workspace = vi.hoisted(() => {
  const open = new Set<(document: TextDocument) => void>();
  const close = new Set<(document: TextDocument) => void>();
  return {
    textDocuments: [] as TextDocument[],
    open,
    close,
    onDidOpenTextDocument: (handler: (document: TextDocument) => void) => {
      open.add(handler);
      return { dispose: () => open.delete(handler) };
    },
    onDidCloseTextDocument: (handler: (document: TextDocument) => void) => {
      close.add(handler);
      return { dispose: () => close.delete(handler) };
    }
  };
});
vi.mock("vscode", () => ({ workspace }));

const source = "nui 1\npoint A = coordinate(x: 2, y: 0)";
const edited = source.replace("x: 2", "x: 3");
const documentFor = (uri: string, initial: string = source) => {
  const document = { uri: { toString: () => uri }, version: 1, getText: () => text };
  let text = initial;
  return {
    document: document as unknown as TextDocument,
    change(next: string) { text = next; document.version++; }
  };
};

const registries: ReturnType<typeof createOpenDocumentAnalysisRegistry>[] = [];
const registryForTest = () => {
  const registry = createOpenDocumentAnalysisRegistry();
  registry.start();
  registries.push(registry);
  return registry;
};
afterEach(() => {
  for (const registry of registries.splice(0)) registry.dispose();
  workspace.textDocuments = [];
  vi.restoreAllMocks();
});

describe("open document analysis registry", () => {
  it("shares one session, advances only for real edits, and never compiles in a passive lookup", () => {
    const doc = documentFor("file:///work/pattern.nui");
    workspace.textDocuments = [doc.document];
    const create = vi.spyOn(analysis, "createLanguageAnalysisSession");
    const registry = registryForTest();
    expect(registry.peek(doc.document)).toBeUndefined();
    expect(create).not.toHaveBeenCalled();
    const session = registry.getOrSync(doc.document);
    const initialRevision = session.getSourceRevision();
    const replace = vi.spyOn(session, "replaceSource");
    expect(registry.getOrSync(doc.document)).toBe(session);
    doc.change(source);
    expect(registry.peek(doc.document)).toBeUndefined();
    expect(registry.getOrSync(doc.document)).toBe(session);
    expect(replace).not.toHaveBeenCalled();
    doc.change(edited);
    expect(registry.peek(doc.document)).toBeUndefined();
    expect(registry.getOrSync(doc.document)).toBe(session);
    expect(registry.getOrSync(doc.document)).toBe(session);
    expect(replace).toHaveBeenCalledTimes(1);
    expect(session.getSourceRevision()).toBeGreaterThan(initialRevision);
    const editedRevision = session.getSourceRevision();
    doc.change(source);
    expect(registry.getOrSync(doc.document)).toBe(session);
    expect(session.getSource()).toBe(source);
    expect(session.getSourceRevision()).toBeGreaterThan(editedRevision);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("captures the validated document raw text and session with one passive read", () => {
    const doc = documentFor("file:///work/capture.nui");
    workspace.textDocuments = [doc.document];
    const registry = registryForTest();
    const session = registry.getOrSync(doc.document);
    const read = vi.spyOn(doc.document, "getText");

    expect(registry.peekWithSource(doc.document)).toEqual({ rawSource: source, session });
    expect(read).toHaveBeenCalledTimes(1);
    read.mockImplementationOnce(() => { throw new Error("closed during read"); });
    expect(registry.peekWithSource(doc.document)).toBeUndefined();
    read.mockReturnValueOnce(source.replaceAll("\n", "\r\n"));
    expect(registry.peekWithSource(doc.document)).toBeUndefined();
    expect(registry.peek(doc.document)).toBe(session);
  });

  it("does not share aliases or lifetimes and cannot resurrect a closing document", () => {
    const original = documentFor("file:///work/caf%C3%A9.nui");
    const alias = documentFor("file:///work/cafe%CC%81.nui");
    const reopened = documentFor("file:///work/caf%C3%A9.nui");
    workspace.textDocuments = [original.document, alias.document];
    const registry = registryForTest();
    const first = registry.getOrSync(original.document);
    const second = registry.getOrSync(alias.document);
    expect(second).not.toBe(first);
    for (const close of workspace.close) close(original.document);
    // Closing callbacks can still see the document in the workspace array.
    expect(registry.peek(original.document)).toBeUndefined();
    expect(() => registry.getOrSync(original.document)).toThrow("current opened document");
    workspace.textDocuments = [reopened.document, alias.document];
    for (const open of workspace.open) open(reopened.document);
    const current = registry.getOrSync(reopened.document);
    for (const close of workspace.close) close(original.document);
    expect(current).not.toBe(first);
    expect(registry.peek(reopened.document)).toBe(current);
    expect(registry.peek(alias.document)).toBe(second);
    registry.dispose();
    expect(registry.peek(reopened.document)).toBeUndefined();
    expect(() => registry.getOrSync(reopened.document)).toThrow("current opened document");
    expect(workspace.close.size).toBe(0);
  });

  it("latches a compiler exception for the same source and recovers on a genuine edit", () => {
    const doc = documentFor("file:///work/failure.nui");
    workspace.textDocuments = [doc.document];
    const registry = registryForTest();
    const old = registry.getOrSync(doc.document);
    const failure = new Error("injected compiler exception");
    const replace = vi.spyOn(old, "replaceSource").mockImplementationOnce(() => { throw failure; });
    doc.change(edited);
    expect(() => registry.getOrSync(doc.document)).toThrow(failure);
    expect(registry.peek(doc.document)).toBeUndefined();
    expect(() => registry.getOrSync(doc.document)).toThrow(failure);
    doc.change(edited);
    expect(() => registry.getOrSync(doc.document)).toThrow(failure);
    expect(replace).toHaveBeenCalledTimes(1);
    doc.change(source);
    expect(registry.getOrSync(doc.document)).not.toBe(old);
    expect(registry.peek(doc.document)?.getSource()).toBe(source);
  });
});
