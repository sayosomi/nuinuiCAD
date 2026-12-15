import { beforeEach, describe, expect, it, vi } from "vitest";
import { compileDslDocument, parseDslSnapshot, type GeometryConstConversionDirection } from "@nuinuicad/nui-language";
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

const setup = (initial = "nui 1\r\npoint Subject = coordinate(x: 3, y: 4)\r\nline Edge = segment(start: (0, 0), end: Subject)", options: { caret?: number; direction?: GeometryConstConversionDirection; locale?: string } = {}) => {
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
  const caret = options.caret ?? raw.indexOf("Subject");
  const selection = { active: caret, anchor: caret };
  const replace = vi.fn(({ start, end }: Range, replacement: string) => {
    raw = raw.slice(0, start) + replacement + raw.slice(end);
  });
  const edit = vi.fn(async (apply: (builder: { replace: (range: Range, text: string) => void }) => void) => {
    apply({ replace });
    document.version++;
    return true;
  });
  const editor = { document, selection, selections: [selection], edit } as unknown as vscode.TextEditor;
  const readAuthority = vi.fn();
  const savedDependenciesAreCurrent = vi.fn(async () => true);
  readAuthority.mockReturnValue({ sourceRevision: source.sourceRevision, compiled, isCurrent: () => true, savedDependenciesAreCurrent });
  const transport = vi.fn();
  const feature = registerVscodeGeometryConstConversionFeature({ activeSourceEditor: () => editor, readAuthority, transport,
    displayLanguageFor: () => options.locale ?? "en" });
  const execute = (ticket?: ReturnType<typeof conversionTicketFor>) =>
    mocks.commands.get(geometryConstConversionCommands[options.direction ?? "to-const"])!(...(ticket ? [ticket as never] : []));
  return { document, editor, edit, replace, transport, readAuthority, savedDependenciesAreCurrent, feature, execute };
};

beforeEach(() => {
  mocks.proof.mockReset().mockResolvedValue({ status: "proven" });
  mocks.information.mockClear();
  mocks.token.isCancellationRequested = false;
});

describe("geometry const conversion Source transaction", () => {
  it.each([
    ["to-const", "en", "\n", "Place the cursor on the geometry declaration you want to convert."],
    ["to-drawable", "en", "\r\n", "Place the cursor on the geometry const declaration you want to convert."],
    ["to-const", "ja", "\r\n", "変換する図形の宣言にカーソルを置いてください。"],
    ["to-drawable", "ja-JP", "\n", "変換する図形型のconst宣言にカーソルを置いてください。"]
  ] as const)("#2195 guides %s at a trailing comment (%s, %j)", async (direction, locale, newline, message) => {
    const header = direction === "to-const" ? "point A" : "const A: point";
    const original = [
      "nui 1", header + " = coordinate(x: 3, y: 4)  // keep comment",
      "line Edge = segment(start: (0, 0), end: A)"
    ].join(newline);
    const caret = original.indexOf("keep") + 1;
    const state = setup(original, { caret, direction, locale });
    try {
      await state.execute();
      expect(state.document.getText()).toBe(original);
      expect(state.editor.selection).toEqual({ active: caret, anchor: caret });
      expect(state.edit).not.toHaveBeenCalled();
      expect(mocks.proof).not.toHaveBeenCalled();
      expect(state.transport).not.toHaveBeenCalled();
      expect(mocks.information).toHaveBeenCalledExactlyOnceWith(message);
    } finally { state.feature.dispose(); }
  });

  it.each(["to-const", "to-drawable"] as const)("#2195 still converts at the exact code terminal for %s", async direction => {
    const header = direction === "to-const" ? "point A" : "const A: point";
    const replacement = direction === "to-const" ? "const A: point" : "point A";
    const source = "nui 1\n" + header + " = coordinate(x: 3, y: 4)  // keep comment\nline Edge = segment(start: (0, 0), end: A)";
    const state = setup(source, { caret: source.indexOf(")  //") + 1, direction });
    try {
      await state.execute();
      expect(state.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function), { undoStopBefore: true, undoStopAfter: true });
      expect(state.document.getText()).toBe(source.replace(header, replacement));
      expect(mocks.proof).toHaveBeenCalledOnce();
      expect(mocks.information).not.toHaveBeenCalled();
    } finally { state.feature.dispose(); }
  });

  it.each([
    ["unsupported", "Cannot safely convert while preserving references and diagnostics."],
    ["stale", "Cannot verify current Source or dependencies. Check the document and try again."],
    ["rust-unavailable", "Rust geometry verification is unavailable; nothing was changed."],
    ["runtime", "Cannot verify that the geometry and evaluation results are unchanged."]
  ] as const)("#2195 retains the pre-existing %s rejection notice", async (kind, message) => {
    const source = "nui 1\npoint A = coordinate(x: 3, y: 4)  // keep comment";
    const state = setup(source, {
      direction: kind === "unsupported" ? "to-drawable" : "to-const",
      caret: kind === "stale" ? source.indexOf("keep") : source.indexOf("A =")
    });
    try {
      if (kind === "stale") state.savedDependenciesAreCurrent.mockResolvedValue(false);
      if (kind === "rust-unavailable" || kind === "runtime") {
        mocks.proof.mockResolvedValue({ status: "rejected", reason: kind });
      }
      await state.execute();
      expect(state.edit).not.toHaveBeenCalled();
      expect(state.document.getText()).toBe(source);
      expect(mocks.information).toHaveBeenCalledExactlyOnceWith(message);
    } finally { state.feature.dispose(); }
  });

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

it.each([
  ["to-const", "point Subject", "const Subject: point", "Ink"],
  ["to-drawable", "const Subject: point", "point Subject", "default"]
] as const)("#2166 preserves CRLF, Layer bytes and comments with one native edit (%s)", async (direction, header, replacement, layer) => {
  const raw = ["nui 1", "// 🧵", "layer Ink", header + " \t in " + layer + "  = coordinate(x: 3, y: 4) // keep",
    "line Edge = segment(start: (0, 0), end: Subject)"].join("\r\n");
  const state = setup(raw, { direction });
  try {
    await state.execute();
    expect(state.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function), { undoStopBefore: true, undoStopAfter: true });
    expect(state.document.getText()).toBe(raw.replace(header, replacement));
    expect(mocks.proof).toHaveBeenCalledOnce();
    expect(mocks.information).not.toHaveBeenCalled();
  } finally { state.feature.dispose(); }
});

it.each([
  ["to-const", "point Subject", "const Subject: point"],
  ["to-drawable", "const Subject: point", "point Subject"]
] as const)("#2387 preserves exact CRLF Style and Layer bytes through the registered %s command", async (direction, header, replacement) => {
  const raw = ["nui 1", "// 🧵", "layer Ink", "style Guide {", "  width: 2px,", "}",
    "style Accent {", "  color: #386A96,", "}", header + "[ Guide,",
    "  Accent ] in Ink = coordinate(x: 3, y: 4) // keep"].join("\r\n");
  for (const mode of ["success", "stale", "mismatch", "cancel", "runtime", "invalid"] as const) {
    const original = mode === "invalid" ? raw.replace("Accent ]", "Missing ]") : raw;
    const state = setup(original, { direction });
    try {
      const ticket = conversionTicketFor(state.editor);
      expect(mocks.proof).not.toHaveBeenCalled();
      if (mode === "stale") state.savedDependenciesAreCurrent.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
      if (mode === "mismatch") {
        const getText = state.document.getText;
        state.document.getText = range => range ? "wrong expectedText" : getText();
      }
      if (mode === "cancel") mocks.proof.mockImplementationOnce(async () => {
        mocks.token.isCancellationRequested = true;
        return { status: "proven" };
      });
      if (mode === "runtime") mocks.proof.mockResolvedValueOnce({ status: "rejected", reason: "runtime-proof-failed" });
      await state.execute(ticket);
      if (mode === "success") {
        expect(state.document.getText()).toBe(original.replace(header, replacement));
        expect(state.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function), { undoStopBefore: true, undoStopAfter: true });
        const rawOffset = original.indexOf(header);
        expect(state.replace).toHaveBeenCalledExactlyOnceWith({ start: rawOffset, end: rawOffset + header.length }, replacement);
        const offset = original.replace(/\r\n/g, "\n").indexOf(header);
        expect(mocks.proof).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
          header: expect.objectContaining({ from: offset, to: offset + header.length, expectedText: header, newText: replacement })
        }), state.transport, expect.any(Function));
      } else {
        expect(state.document.getText()).toBe(original);
        expect(state.edit).not.toHaveBeenCalled();
        expect(state.replace).not.toHaveBeenCalled();
        if (mode === "invalid") expect(mocks.proof).not.toHaveBeenCalled();
        else expect(mocks.proof).toHaveBeenCalledOnce();
      }
    } finally {
      state.feature.dispose();
      mocks.token.isCancellationRequested = false;
      mocks.proof.mockReset().mockResolvedValue({ status: "proven" });
    }
  }
});
