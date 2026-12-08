import { beforeEach, describe, expect, it, vi } from "vitest";
import { compileDslDocument, parseDslSnapshot } from "@nuinuicad/nui-language";
import type * as vscode from "vscode";

const mocks = vi.hoisted(() => ({
  commands: new Map<string, (...args: never[]) => Promise<void>>(),
  proof: vi.fn(),
  information: vi.fn(),
  token: { isCancellationRequested: false }
}));

vi.mock("vscode", () => ({
  env: { language: "en" }, workspace: { fs: { isWritableFileSystem: () => true } },
  commands: { registerCommand: (id: string, fn: (...args: never[]) => Promise<void>) => {
    mocks.commands.set(id, fn); return { dispose: () => mocks.commands.delete(id) };
  } },
  ProgressLocation: { Notification: 15 },
  window: {
    withProgress: (_options: unknown, body: (progress: unknown, token: typeof mocks.token) => Promise<void>) => body({}, mocks.token),
    showInformationMessage: mocks.information
  },
  Range: class {
    constructor(public start: number, public end: number) {}
  }
  // @ts-expect-error The host is virtual for unit tests.
}), { virtual: true });
vi.mock("../../src/geometry/geometryConstConversionProof", () => ({ proveGeometryConstConversion: mocks.proof }));

import { conversionTicketFor, geometryConstConversionCommands, registerVscodeGeometryConstConversionFeature } from "./geometryConstConversionCommandFeature";

const setup = (initial = "nui 1\r\npoint Subject = coordinate(x: 3, y: 4)\r\nline Edge = segment(start: (0, 0), end: Subject)") => {
  let raw = initial;
  const source = { normalizedSource: raw.replace(/\r\n/g, "\n"), sourceRevision: 31 };
  const preparsed = parseDslSnapshot(source);
  const compiled = compileDslDocument(source.normalizedSource, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `host:${i}`]))
  });
  type Range = { start: number; end: number };
  const document = {
    version: 7, isClosed: false, languageId: "nui", fileName: "/tmp/conversion.nui",
    uri: { scheme: "file", toString: () => "file:///tmp/conversion.nui" },
    getText: (range?: Range) => range ? raw.slice(range.start, range.end) : raw,
    offsetAt: (position: number) => position, positionAt: (offset: number) => offset
  };
  const selection = { active: raw.indexOf("Subject"), anchor: raw.indexOf("Subject") };
  const edit = vi.fn(async (apply: (builder: { replace: (range: Range, text: string) => void }) => void) => {
    apply({ replace: ({start, end}, replacement) => { raw = raw.slice(0, start) + replacement + raw.slice(end); } });
    document.version++;
    return true;
  });
  const editor = { document, selection, selections: [selection], edit } as unknown as vscode.TextEditor;
  const readAuthority = vi.fn();
  const savedDependenciesAreCurrent = vi.fn(async () => true);
  readAuthority.mockReturnValue({ sourceRevision: source.sourceRevision, compiled, isCurrent: () => true, savedDependenciesAreCurrent });
  const transport = vi.fn();
  const feature = registerVscodeGeometryConstConversionFeature({ activeSourceEditor: () => editor, readAuthority, transport });
  const execute = (ticket?: ReturnType<typeof conversionTicketFor>) =>
    mocks.commands.get(geometryConstConversionCommands["to-const"])!(...(ticket ? [ticket as never] : []));
  return { document, editor, edit, transport, readAuthority, savedDependenciesAreCurrent, feature, execute };
};

beforeEach(() => {
  mocks.proof.mockReset().mockResolvedValue({ status: "proven" });
  mocks.information.mockClear();
  mocks.token.isCancellationRequested = false;
});

describe("geometry const conversion Source transaction", () => {
  it("applies a single native Undo unit using exact CRLF Source offsets", async () => {
    const state = setup();
    try {
      const original = state.document.getText();
      await state.execute(conversionTicketFor(state.editor));
      expect(state.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function), { undoStopBefore: true, undoStopAfter: true });
      expect(state.document.getText()).toBe(original.replace("point Subject", "const Subject: point"));
      expect(state.savedDependenciesAreCurrent).toHaveBeenCalledTimes(2);
      expect(mocks.proof).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ proposedSource: expect.stringContaining("const Subject: point") }), state.transport, expect.any(Function));
    } finally { state.feature.dispose(); }
  });

  it("preserves CRLF print and SVG settings when applying the existing single-unit edit", async () => {
    const original = [
      "nui 1", "point Subject = coordinate(x: 3, y: 4)", "layer Ink", "group Pattern in Ink {",
      "  line Edge = segment(start: (0, 0), end: (10, 10))", "}",
      "layout L {", "  place Pattern(at: (10, 20))", "}",
      "print Paper(layout: L, layers: [Ink], paper: a4, overlap: 0)",
      "svg Vector(layout: L, layers: [Ink], margin: 0)"
    ].join("\r\n");
    const state = setup(original);
    try {
      const ticket = conversionTicketFor(state.editor);
      await state.execute(ticket);
      expect(state.document.getText()).toBe(original.replace("point Subject", "const Subject: point"));
      expect(state.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function), { undoStopBefore: true, undoStopAfter: true });
      expect(mocks.proof).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
        header: expect.objectContaining({ expectedText: "point Subject", newText: "const Subject: point" })
      }), state.transport, expect.any(Function));
      await state.execute(ticket);
      expect(state.edit).toHaveBeenCalledOnce();
      expect(mocks.proof).toHaveBeenCalledOnce();
    } finally { state.feature.dispose(); }
  });

  it("removes the exact explicit Layer header in one native edit, after proof only", async () => {
    const original = "nui 1\r\nlayer Ink\r\npoint Subject in Ink  = coordinate(x: 3, y: 4)\r\nline Edge = segment(start: (0, 0), end: Subject)";
    for (const mode of ["representative legal edit", "cancel", "failed proof", "stale dependencies"] as const) {
      const state = setup(original);
      try {
        if (mode === "cancel") mocks.proof.mockImplementationOnce(async () => {
          mocks.token.isCancellationRequested = true; return { status: "proven" };
        });
        if (mode === "failed proof") mocks.proof.mockResolvedValueOnce({ status: "rejected", reason: "runtime-mismatch" });
        if (mode === "stale dependencies") state.savedDependenciesAreCurrent.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
        await state.execute(conversionTicketFor(state.editor));
        expect(mocks.proof).toHaveBeenLastCalledWith(expect.objectContaining({
          header: expect.objectContaining({ expectedText: "point Subject in Ink", newText: "const Subject: point" })
        }), state.transport, expect.any(Function));
        if (mode === "representative legal edit") {
          expect(state.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function), { undoStopBefore: true, undoStopAfter: true });
          expect(state.document.getText()).toBe(original.replace("point Subject in Ink", "const Subject: point"));
        } else {
          expect(state.edit).not.toHaveBeenCalled();
          expect(state.document.getText()).toBe(original);
        }
      } finally { mocks.token.isCancellationRequested = false; state.feature.dispose(); }
    }
  });

  it("refuses an out-of-date menu ticket before acquiring analysis", async () => {
    const state = setup();
    try {
      const ticket = conversionTicketFor(state.editor);
      state.document.version++;
      await state.execute(ticket);
      expect(state.readAuthority).not.toHaveBeenCalled();
      expect(state.edit).not.toHaveBeenCalled();
      expect(mocks.information).toHaveBeenCalledOnce();
    } finally { state.feature.dispose(); }
  });

  it("refuses stale saved dependencies immediately before the edit", async () => {
    const state = setup();
    try {
      state.savedDependenciesAreCurrent.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
      await state.execute();
      expect(mocks.proof).toHaveBeenCalledOnce();
      expect(state.edit).not.toHaveBeenCalled();
    } finally { state.feature.dispose(); }
  });

  it("refuses changed Source or cancellation after evaluation even if proof returned success", async () => {
    for (const change of ["version", "cancel"]) {
      const state = setup();
      try {
        mocks.token.isCancellationRequested = false;
        mocks.proof.mockImplementationOnce(async () => {
          if (change === "version") state.document.version++;
          else mocks.token.isCancellationRequested = true;
          return { status: "proven" };
        });
        await state.execute();
        expect(state.edit).not.toHaveBeenCalled();
      } finally { state.feature.dispose(); }
    }
  });
});
