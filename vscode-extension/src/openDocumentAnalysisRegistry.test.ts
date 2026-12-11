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
  it.each([["LF", "\n"], ["CRLF", "\r\n"]])(
    "#2309 tracks ordinary Source move plus rename on one open registry session (%s)",
    (_lineEnding, eol) => {
      const before = [
        "nui 1",
        "layer outline",
        "layer allowance",
        "point Tip = coordinate(x: 40, y: 50)",
        "group A in outline {",
        "  group Inner {",
        "    point Origin = coordinate(x: 3, y: 4)",
        "    point Tip = offset(from: Origin, dx: 2, dy: 3) // keep this comment",
        "  }",
        "}",
        "group B in allowance {",
        "  group Inner {",
        "    point Origin = coordinate(x: 103, y: 104)",
        "    point Tip = coordinate(x: 75, y: 3)",
        "    point Existing = offset(from: ::Tip, dx: 0, dy: 0)",
        "  }",
        "}",
        "line Trace = segment(start: A::Inner::Tip, end: Tip)",
        "const MeasuredX: number = A::Inner::Tip.x",
        "const AuthoredDx: number = A::Inner::Tip.input.dx",
        'text Readout = label(text: "x=${A::Inner::Tip.x}", anchor: A::Inner::Tip)',
        "line ExistingTrace = segment(start: B::Inner::Tip, end: Tip)"
      ].join(eol);
      const after = before
        .replace("    point Tip = offset(from: Origin, dx: 2, dy: 3) // keep this comment" + eol, "")
        .replace(
          "    point Existing = offset(from: ::Tip, dx: 0, dy: 0)" + eol,
          "    point Existing = offset(from: ::Tip, dx: 0, dy: 0)" + eol +
            "    point Tip_moved = offset(from: ::A::Inner::Origin, dx: 2, dy: 3) // keep this comment" + eol
        )
        .replaceAll("A::Inner::Tip", "::B::Inner::Tip_moved");
      const doc = documentFor("file:///work/move-rename.nui", before);
      workspace.textDocuments = [doc.document];
      const registry = registryForTest();
      const live = registry.getOrSync(doc.document);
      const read = (rawSource: string, version: number, moved: boolean) => {
        const normalizedSource = rawSource.replaceAll("\r\n", "\n");
        expect(doc.document.getText()).toBe(rawSource);
        expect(doc.document.version).toBe(version);
        expect(registry.getOrSync(doc.document)).toBe(live);
        expect(live.getSource()).toBe(rawSource);
        expect(live.getDiagnostics()).toEqual([]);
        const revision = live.getSourceRevision();
        const compiled = analysis.currentCompiledSemanticSnapshotFor(live, { normalizedSource, sourceRevision: revision })?.compiled;
        expect(compiled?.diagnostics).toEqual([]);
        const elements = compiled?.document?.elements;
        expect(elements).toBeDefined();
        const tips = elements!.filter(element => element.name === "Tip").map(element => element.id);
        expect(tips).toHaveLength(moved ? 2 : 3);
        const target = moved ? elements!.find(element => element.name === "Tip_moved")?.id : tips[1];
        const others = [
          tips[0], tips.at(-1),
          ...["Existing", "Trace", "Readout", "ExistingTrace"].map(name => elements!.find(element => element.name === name)?.id)
        ];
        expect(target).toEqual(expect.any(String));
        expect(others).toEqual(Array.from({ length: 6 }, () => expect.any(String)));
        return { revision, target, others };
      };
      // Ordinary registry synchronizations, not native editor history events.
      const original = read(before, 1, false);
      doc.change(after);
      const forward = read(after, 2, true);
      doc.change(before);
      const inverse = read(before, 3, false);
      doc.change(after);
      const reapplied = read(after, 4, true);
      expect([forward.revision, inverse.revision, reapplied.revision])
        .toEqual([original.revision + 1, original.revision + 2, original.revision + 3]);
      for (const state of [forward, inverse, reapplied]) expect(state.others).toEqual(original.others);
      expect(new Set([original.target, forward.target, inverse.target, reapplied.target]).size).toBe(4);
    }
  );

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
