import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("vscode", () => {
  class Position {
    constructor(public readonly line: number, public readonly character: number) {}
  }
  class Range {
    constructor(public readonly start: Position, public readonly end: Position) {}
  }
  class TextEdit {
    constructor(public readonly range: Range, public readonly newText: string) {}
    static replace(range: Range, newText: string) { return new TextEdit(range, newText); }
  }
  return {
    Position,
    Range,
    TextEdit,
    EndOfLine: { LF: 1, CRLF: 2 },
    languages: {
      registerDocumentFormattingEditProvider: vi.fn(() => ({ dispose: vi.fn() })),
      registerDocumentRangeFormattingEditProvider: vi.fn(() => ({ dispose: vi.fn() }))
    },
    workspace: {
      onWillSaveTextDocument: vi.fn(),
      onDidSaveTextDocument: vi.fn(),
      getConfiguration: vi.fn(() => ({ get: vi.fn(() => false) }))
    }
  };
// @ts-expect-error Vitest's runtime supports the virtual-module options used here.
}, { virtual: true });

import * as vscode from "vscode";
import { compileDslDocument } from "@nuinuicad/nui-language";
import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import {
  createNuiDocumentFormattingProvider,
  createNuiDocumentRangeFormattingProvider,
  nuiFormattingSelector,
  registerNuiFormattingProviders
} from "./formattingProvider";

type TestDocument = {
  fileName: string;
  uri: { scheme: string };
  eol: number;
  getText: () => string;
  positionAt: (offset: number) => { line: number; character: number };
};

const documentFor = (
  source: string,
  options: { fileName?: string; scheme?: string; eol?: number } = {}
): TestDocument => ({
  fileName: options.fileName ?? "/tmp/pattern.nui",
  uri: { scheme: options.scheme ?? "file" },
  eol: options.eol ?? vscode.EndOfLine.LF,
  getText: () => source,
  positionAt: (offset) => {
    let line = 0;
    let lineStart = 0;
    for (let index = 0; index < offset && index < source.length; index += 1) {
      if (source[index] === "\n") {
        line += 1;
        lineStart = index + 1;
      }
    }
    return new vscode.Position(line, offset - lineStart);
  }
});

const token: vscode.CancellationToken = {
  isCancellationRequested: false,
  onCancellationRequested: () => ({ dispose: () => undefined })
};

const defaultOptions = { tabSize: 2, insertSpaces: true };

describe("VS Code native .nui formatting providers", () => {
  beforeEach(() => {
    vi.mocked(vscode.languages.registerDocumentFormattingEditProvider).mockClear();
    vi.mocked(vscode.languages.registerDocumentRangeFormattingEditProvider).mockClear();
    vi.mocked(vscode.workspace.onWillSaveTextDocument).mockClear();
    vi.mocked(vscode.workspace.onDidSaveTextDocument).mockClear();
  });

  it("provides document edits and preserves CRLF line endings", async () => {
    const source = "namespace G {\r\npoint P = coordinate(x:0,y:0)\r\n}";
    const provider = createNuiDocumentFormattingProvider();
    const edits = await provider.provideDocumentFormattingEdits(
      documentFor(source, { eol: vscode.EndOfLine.CRLF }) as unknown as vscode.TextDocument,
      defaultOptions, token
    );

    if (!edits) throw new Error("Expected format edits");
    expect(edits).toHaveLength(1);
    expect(edits[0]!.range.start).toMatchObject({ line: 1, character: 0 });
    expect(edits[0]!.newText).toContain("\r\n");
    expect(edits[0]!.newText).toContain("\r\n    x: 0,");
  });

  it("formats only the exact requested selection through the range provider", async () => {
    const source = [
      "point before = coordinate(x:0,y:0)",
      "point selected = coordinate(x:0,y:0)",
      "point after = coordinate(x:0,y:0)"
    ].join("\n");
    const start = source.indexOf("point selected");
    const end = source.indexOf("\n", start);
    const range = new vscode.Range(
      new vscode.Position(1, 0),
      new vscode.Position(1, end - start)
    );
    const provider = createNuiDocumentRangeFormattingProvider();
    const edits = await provider.provideDocumentRangeFormattingEdits(
      documentFor(source) as unknown as vscode.TextDocument,
      range,
      defaultOptions, token
    );

    if (!edits) throw new Error("Expected format edits");
    expect(edits).toHaveLength(1);
    expect(edits[0]!.range).toMatchObject({
      start: { line: 1, character: 0 },
      end: { line: 1, character: end - start }
    });
    expect(edits[0]!.newText).toContain("point selected = coordinate(\n  x: 0,\n  y: 0,\n)");
  });

  it("formats full sewing statements through both registered providers with CRLF and tabs", async () => {
    const seam = "sew 縁(a:[A.底,A.上],b:[B.底,B.上])";
    const raw = ["nui 1", "assembly 袋(fabric:布,front:A) {", "piece A(panel:表)", seam, "}"].join("\r\n");
    const doc = documentFor(raw, { eol: vscode.EndOfLine.CRLF }) as unknown as vscode.TextDocument;
    const options = { tabSize: 4, insertSpaces: false };
    const providers = registerNuiFormattingProviders();
    const whole = vi.mocked(vscode.languages.registerDocumentFormattingEditProvider).mock.calls[0]![1];
    const range = vi.mocked(vscode.languages.registerDocumentRangeFormattingEditProvider).mock.calls[0]![1];
    const span = new vscode.Range(new vscode.Position(3, 0), new vscode.Position(3, seam.length));
    const expected = vscode.TextEdit.replace(span,
      "\tsew 縁(\r\n\t\ta: [A.底, A.上],\r\n\t\tb: [B.底, B.上],\r\n\t)");
    const all = await whole.provideDocumentFormattingEdits(doc, options, token);
    expect(all).toContainEqual(expected);
    expect(all?.map(edit => edit.newText)).toContain("\tpiece A(panel: 表)");
    expect(await range.provideDocumentRangeFormattingEdits(doc, span, options, token)).toEqual([expected]);
    const partial = new vscode.Range(new vscode.Position(3, 1), span.end);
    expect(await range.provideDocumentRangeFormattingEdits(doc, partial, options, token)).toEqual([]);
    providers.forEach(provider => provider.dispose());
  });

  it("uses the nui file selector and registers both native providers for disposal", () => {
    expect(nuiFormattingSelector).toEqual({ language: "nui", scheme: "file" });
    const registered = registerNuiFormattingProviders();

    expect(vscode.languages.registerDocumentFormattingEditProvider).toHaveBeenCalledWith(
      nuiFormattingSelector,
      expect.objectContaining({ provideDocumentFormattingEdits: expect.any(Function) })
    );
    expect(vscode.languages.registerDocumentRangeFormattingEditProvider).toHaveBeenCalledWith(
      nuiFormattingSelector,
      expect.objectContaining({ provideDocumentRangeFormattingEdits: expect.any(Function) })
    );
    expect(registered).toHaveLength(2);
    registered.forEach((disposable) => disposable.dispose());
  });

  it("does not force format-on-save or install an independent save listener", () => {
    registerNuiFormattingProviders();

    expect(vscode.workspace.onWillSaveTextDocument).not.toHaveBeenCalled();
    expect(vscode.workspace.onDidSaveTextDocument).not.toHaveBeenCalled();
    expect(vscode.workspace.getConfiguration).not.toHaveBeenCalled();
  });

  it("ignores non-file and non-.nui documents", async () => {
    const provider = createNuiDocumentFormattingProvider();
    expect(await provider.provideDocumentFormattingEdits(
      documentFor("point P", { fileName: "/tmp/pattern.txt" }) as unknown as vscode.TextDocument,
      defaultOptions, token
    )).toEqual([]);
    expect(await provider.provideDocumentFormattingEdits(
      documentFor("point P", { scheme: "untitled" }) as unknown as vscode.TextDocument,
      defaultOptions, token
    )).toEqual([]);
  });
});

it("#2257 preserves the typed Layer target, qualified selector and comments through native formatting", async () => {
    const lines = [
      "nui 1", "// 🧵", "module Piece() {", "  layer 縫い目",
      "  line 縫い目 = segment(start: (0, 0), end: (3, 4))",
      "  line Stitch in 縫い目 = segment(start: (0, 0), end: (1, 2))",
      "  export { layer seam: layer 縫い目, edge: 縫い目 } // retained", "}",
      "namespace Pieces {", "  instance A = Piece()", "  instance B = Piece()", "}",
      "layout L {", "  place PiecesPrint(at: (10, 10))", "}",
      "svg One(layout: L, layers: [Pieces::A.seam])",
      "svg Two(layout: L, layers: [Pieces::B.seam])","group PiecesPrint=Pieces::*"
    ];
    const source = lines.join("\r\n");
  const unformatted = source.replace("seam: layer", "seam:layer").replace("layout: L", "layout:L");
  const provider = createNuiDocumentFormattingProvider();
  const edits = await provider.provideDocumentFormattingEdits(
    documentFor(unformatted, { eol: vscode.EndOfLine.CRLF }) as unknown as vscode.TextDocument,
    defaultOptions, undefined as never
  );
  expect(edits).toBeDefined();
  if (!edits) throw new Error("Expected native formatting edits");
  const offsetAt = ({ line, character }: { line: number; character: number }) =>
    unformatted.split("\r\n").slice(0, line).reduce((offset, line) => offset + line.length + 2, character);
  const after = [...edits].reverse().reduce((source, edit) =>
    source.slice(0, offsetAt(edit.range.start)) + edit.newText + source.slice(offsetAt(edit.range.end)),
  unformatted);
  expect(edits.length).toBeGreaterThan(0);
  expect(after).toContain("export { layer seam:layer 縫い目, edge: 縫い目 } // retained");
  expect(after).toContain("Pieces::A.seam");
  expect(after).toContain("Pieces::B.seam");
  const compiled = compileDslDocument(after);
  expect(compiled.diagnostics).toEqual([]);
  expect(compiled.document!.svgOutputs.map(output => output.layers[0]!.reference))
    .toEqual(["Pieces::A.seam", "Pieces::B.seam"]);
  expect(compiled.document!.svgOutputs.every(output => output.layers[0]!.publicLayer !== undefined)).toBe(true);
  expect(after.replaceAll("\r\n", "")).not.toContain("\n");
});

it.each(["document","range"] as const)("#2559 native CRLF %s formatting keeps the authored endpoint continuation",async mode=>{
  const lines=["nui 1","namespace G {","  line L = segment(start:(0,0),end:(10,0))",
    "  line M = segment(start:(0,0),end:(0,10))","  const Turn: number =",
    "    angle(L#start, L#end)","     - angle(M#start, M#end) // retain","  point Result = coordinate(x: Turn, y: 0)","}"];
  const source=lines.join("\r\n");
  const document=documentFor(source,{eol:vscode.EndOfLine.CRLF}) as unknown as vscode.TextDocument;
  const [fromLine,toLine]=[4,6];
  const range=new vscode.Range(new vscode.Position(fromLine,0),new vscode.Position(toLine,lines[toLine]!.length));
  const edits=mode==="document" ? await createNuiDocumentFormattingProvider().provideDocumentFormattingEdits(document,defaultOptions,token)
    : await createNuiDocumentRangeFormattingProvider().provideDocumentRangeFormattingEdits(document,range,defaultOptions,token);
  expect(edits?.length).toBeGreaterThan(0);
  const offset=(p:{line:number;character:number})=>lines.slice(0,p.line).reduce((n,line)=>n+line.length+2,p.character);
  const after=[...(edits??[])].sort((a,b)=>offset(b.range.start)-offset(a.range.start)).reduce((text,edit)=>
    text.slice(0,offset(edit.range.start))+edit.newText+text.slice(offset(edit.range.end)),source);
  expect(after).toContain("\r\n    - angle(M#start, M#end) // retain");
  expect(after.replaceAll("\r\n","")).not.toContain("\n");
  const compiled=compileFreshCanonicalText(after);
  expect(compiled.status).toBe("valid");
  expect(compiled.doc.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(mode==="range")expect(after.slice(after.indexOf("\r\n  point Result"))).toBe(source.slice(source.indexOf("\r\n  point Result")));
});
