import { beforeEach, describe, expect, it, vi } from "vitest";
import { compileDslDocument, parseDslSnapshot, type GeometryConstConversionDirection } from "@nuinuicad/nui-language";
import type * as vscode from "vscode";

const mocks = vi.hoisted(() => ({
  commands: new Map<string, (...args: never[]) => Promise<void>>(),
  proof: vi.fn(),
  information: vi.fn(),
  choose: vi.fn(),
  writeText: vi.fn(),
  executeCommand: vi.fn(),
  activeListeners: new Set<()=>void>(),
  selectionListeners: new Set<(event:{textEditor:unknown})=>void>(),
  token: { isCancellationRequested: false }
}));

vi.mock("vscode", () => ({
  env: { language: "en", clipboard: {writeText: mocks.writeText} }, workspace: { fs: { isWritableFileSystem: () => true } },
  commands: { executeCommand: mocks.executeCommand, registerCommand: (id: string, fn: (...args: never[]) => Promise<void>) => {
    mocks.commands.set(id, fn); return { dispose: () => mocks.commands.delete(id) };
  } },
  ProgressLocation: { Notification: 15 },
  window: {
    onDidChangeActiveTextEditor:(listener:()=>void)=>{mocks.activeListeners.add(listener);return {dispose:()=>mocks.activeListeners.delete(listener)};},
    onDidChangeTextEditorSelection:(listener:(event:{textEditor:unknown})=>void)=>{mocks.selectionListeners.add(listener);return {dispose:()=>mocks.selectionListeners.delete(listener)};},
    withProgress: (_options: unknown, body: (progress: unknown, token: typeof mocks.token) => Promise<void>) => body({}, mocks.token),
    showInformationMessage: mocks.information,
    showQuickPick: mocks.choose
  },
  Selection: class {
    constructor(public anchor: number, public active: number) {}
  },
  Range: class {
    constructor(public start: number, public end: number) {}
  }
  // @ts-expect-error The host is virtual for unit tests.
}), { virtual: true });
vi.mock("../../src/geometry/geometryConstConversionProof", () => ({ proveGeometryConstConversion: mocks.proof }));

import { conversionTicketFor, geometryConstConversionCommands, registerVscodeGeometryConstConversionFeature } from "./geometryConstConversionCommandFeature";

const setup = (initial = "nui 1\r\npoint Subject = coordinate(x: 3, y: 4)\r\nline Edge = segment(start: (0, 0), end: Subject)", options: { caret?: number; direction?: GeometryConstConversionDirection; locale?: string; authored?: true; canvas?:"ready"|"unavailable" } = {}) => {
  let raw = initial;
  const source = { normalizedSource: raw.replace(/\r\n/g, "\n"), sourceRevision: 31 };
  const preparsed = parseDslSnapshot(source, options.authored);
  const compiled = compileDslDocument(source.normalizedSource, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `host:${i}`])),
    stagedRootScalarReferenceRoles: options.authored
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
  const revealRange = vi.fn();
  const editor = { document, selection, selections: [selection], edit, revealRange } as unknown as vscode.TextEditor;
  const readAuthority = vi.fn();
  const savedDependenciesAreCurrent = vi.fn(async () => true);
  readAuthority.mockReturnValue({ sourceRevision: source.sourceRevision, compiled, isCurrent: () => true, savedDependenciesAreCurrent });
  const transport = vi.fn();
  let active: vscode.TextEditor | undefined = editor;
  let canvasCurrent=true;
  const feature = registerVscodeGeometryConstConversionFeature({ activeSourceEditor: () => active, readAuthority, transport,
    activeCanvasInvocation:()=>options.canvas==="unavailable"?{status:"unavailable"}:options.canvas==="ready"?
      {status:"ready",document:editor.document,authority:{sourceRevision:source.sourceRevision,compiled,isCurrent:()=>true,savedDependenciesAreCurrent},
        normalizedCaret:source.normalizedSource.indexOf("Subject"),isCurrent:()=>canvasCurrent}:null,
    editorForCanvasDocument:async()=>editor,
    displayLanguageFor: () => options.locale ?? "en" });
  const execute = (ticket?: ReturnType<typeof conversionTicketFor>) =>
    mocks.commands.get(geometryConstConversionCommands[options.direction ?? "to-const"])!(...(ticket ? [ticket as never] : []));
  return { document, editor, edit, replace, revealRange, transport, readAuthority, savedDependenciesAreCurrent, feature, execute,
    deactivate: () => { active = undefined; }, invalidateCanvas:()=>{canvasCurrent=false;} };
};

beforeEach(() => {
  mocks.proof.mockReset().mockResolvedValue({ status: "proven" });
  mocks.information.mockReset().mockResolvedValue(undefined);
  mocks.choose.mockReset().mockResolvedValue(undefined);
  mocks.writeText.mockReset().mockResolvedValue(undefined);
  mocks.executeCommand.mockReset().mockImplementation((id, ...args) => mocks.commands.get(id)?.(...args as never[]));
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

  it.each([
    ["en", "Geometry ‘A’ has a move transformation and cannot be converted to const.", "Go to move transformation"],
    ["ja", "図形『A』には移動操作（move）が適用されているため、constに変換できません。", "移動操作へ移動"]
  ] as const)("#2388 explains the exact moved Layer refusal in %s", async (locale, message, action) => {
    const original = ["nui 1", "layer Ink", "line A in Ink = segment(start: (0, 0), end: (3, 4))",
      "move A (from: (0, 0), to: (1, 0))"].join("\r\n");
    const state = setup(original, { caret: original.indexOf("A in"), locale });
    try {
      expect(state.readAuthority().compiled.diagnostics).toEqual([]);
      await state.execute();
      expect(mocks.information).toHaveBeenCalledExactlyOnceWith(message, action);
      expect(state.document.getText()).toBe(original);
      expect(state.edit).not.toHaveBeenCalled();
      expect(mocks.proof).not.toHaveBeenCalled();
      expect(state.transport).not.toHaveBeenCalled();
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
    ["unsupported", "Cannot verify that references and evaluation results are preserved. Source was not changed.", "Copy diagnostic information"],
    ["stale", "Cannot verify current Source or dependencies. Check the document and try again.", undefined],
    ["rust-unavailable", "The calculation engine could not verify the conversion. Source was not changed.", "Retry"],
    ["runtime", "Cannot verify that references and evaluation results are preserved. Source was not changed.", "Copy diagnostic information"]
  ] as const)("#2388 reports %s without inventing a more specific cause", async (kind, message, action) => {
    const source = "nui 1\npoint A = coordinate(x: 3, y: 4)  // keep comment";
    const state = setup(source, {
      direction: kind === "unsupported" ? "to-drawable" : "to-const",
      caret: kind === "stale" ? source.indexOf("keep") : source.indexOf("A =")
    });
    try {
      if (kind === "stale") state.savedDependenciesAreCurrent.mockResolvedValue(false);
      if (kind === "rust-unavailable" || kind === "runtime") {
        mocks.proof.mockResolvedValue({ status: "rejected", reason: kind === "runtime" ? "runtime-proof-failed" : kind });
      }
      await state.execute();
      expect(state.edit).not.toHaveBeenCalled();
      expect(state.document.getText()).toBe(source);
      expect(mocks.information).toHaveBeenCalledExactlyOnceWith(message, ...(action ? [action] : []));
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

  it.each(["current", "retired"] as const)("#3040 registered conversion transports the current frame once, %s",async mode=>{
    const state=setup();
    const beforeInput={elements:[]},afterInput={elements:[],evaluationLimitIndex:1};
    const beforePayload={marker:"current"},afterPayload={marker:"fresh"};
    let current=true;
    const baseline=vi.fn((input:unknown)=>input===beforeInput?beforePayload:undefined);
    const authority=state.readAuthority();
    state.readAuthority.mockReturnValue({...authority,isCurrent:()=>current,currentNativeEvaluation:baseline});
    state.transport.mockResolvedValue(afterPayload);
    mocks.proof.mockImplementation(async(_plan,transport,isCurrent)=>{
      expect(await transport(beforeInput)).toBe(beforePayload);
      if(mode==="retired"){
        current=false;
        await expect(transport(afterInput)).rejects.toThrow("expired");
        expect(isCurrent()).toBe(false);
        return {status:"rejected",reason:"stale"};
      }
      expect(await transport(afterInput)).toBe(afterPayload);
      return {status:"proven"};
    });
    try{
      await state.execute();
      expect(baseline).toHaveBeenCalledTimes(mode==="current"?2:1);
      if(mode==="current"){
        expect(state.transport).toHaveBeenCalledExactlyOnceWith(afterInput);
        expect(state.edit).toHaveBeenCalledOnce();
      }else{
        expect(state.transport).not.toHaveBeenCalled();
        expect(state.edit).not.toHaveBeenCalled();
      }
    }finally{state.feature.dispose();}
  });

  it("preserves CRLF print and SVG settings when applying the existing single-unit edit", async () => {
    const original = [
      "nui 1", "point Subject = coordinate(x: 3, y: 4)", "layer Ink", "group PatternPrint=Pattern::*", "namespace Pattern {",
      "  line Edge in Ink = segment(start: (0, 0), end: (10, 10))", "}",
      "layout L {", "  place PatternPrint(at: (10, 20))", "}",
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

describe("#2388 native rejection actions with exact captured ownership", () => {
  const moved = [
    "nui 1", "layer Ink", "line A in Ink = segment(start: (0, 0), end: (3, 4))",
    "move A (from: (0, 0), to: (1, 0))"
  ].join("\r\n");

  it("navigates to the proven CRLF move after selection without editing", async () => {
    const state = setup(moved, { caret: moved.indexOf("A in") });
    try {
      mocks.information.mockResolvedValueOnce("Go to move transformation");
      await state.execute();
      const from = moved.indexOf("move A");
      await vi.waitFor(() => expect(state.revealRange).toHaveBeenCalledExactlyOnceWith({start:from,end:from+4}));
      expect(state.editor.selection).toEqual({anchor:from,active:from+4});
      expect(state.edit).not.toHaveBeenCalled();
      expect(state.document.getText()).toBe(moved);
      expect(mocks.proof).not.toHaveBeenCalled();
    } finally { state.feature.dispose(); }
  });

  const invalidations = ["version","dependency","dispose","cancel"] as const;
  it.each(invalidations)("rejects a delayed action after %s changes", async invalidation => {
      const state = setup(moved, { caret: moved.indexOf("A in") });
      let choose!: (value:string) => void;
      const notification = new Promise<string>(resolve => { choose=resolve; });
      mocks.information.mockReturnValueOnce(notification);
      try {
        await state.execute();
        expect(mocks.information).toHaveBeenCalledOnce();
        if (invalidation === "version") state.document.version++;
        if (invalidation === "dependency") state.savedDependenciesAreCurrent.mockResolvedValueOnce(false);
        if (invalidation === "dispose") state.feature.dispose();
        if (invalidation === "cancel") mocks.token.isCancellationRequested=true;
        choose("Go to move transformation");
        await new Promise<void>(resolve => setImmediate(resolve));
        expect(state.revealRange).not.toHaveBeenCalled();
        expect(state.edit).not.toHaveBeenCalled();
        expect(state.document.getText()).toBe(moved);
      } finally { state.feature.dispose(); }
    });

  it("copies only the refusal classification on explicit request", async () => {
    const original = "nui 1\npoint SecretName = coordinate(x: 3, y: 4)";
    const state = setup(original, { caret: original.indexOf("SecretName"), direction: "to-drawable" });
    try {
      mocks.information.mockResolvedValueOnce("Copy diagnostic information");
      await state.execute();
      await vi.waitFor(() => expect(mocks.writeText).toHaveBeenCalledOnce());
      expect(JSON.parse(mocks.writeText.mock.calls[0]![0])).toEqual({direction:"to-drawable",reason:"unsupported-or-stale"});
      expect(state.edit).not.toHaveBeenCalled();
    } finally { state.feature.dispose(); }
  });

  it("retries only the original checked command ticket", async () => {
    const state = setup();
    try {
      const ticket = conversionTicketFor(state.editor);
      mocks.proof.mockResolvedValueOnce({status:"rejected",reason:"rust-unavailable"});
      mocks.information.mockResolvedValueOnce("Retry");
      await state.execute();
      await vi.waitFor(() => expect(state.edit).toHaveBeenCalledOnce());
      expect(mocks.executeCommand).toHaveBeenCalledExactlyOnceWith(geometryConstConversionCommands["to-const"],ticket);
      expect(mocks.proof).toHaveBeenCalledTimes(2);
    } finally { state.feature.dispose(); }
  });
});

describe("#2388 registered rejection text and navigation classification", () => {
  const cases = [
    {title:"constructor", marker:"R =", dir:"to-const", unproved:false, lines:[
      "line A = segment(start: (0, 0), end: (100, 0))", "line B = segment(start: (100, 0), end: (100, 10))",
      "arc R = corner(end1: A#end, end2: B#start, radius: 10)"
    ], en:"Conversion from corner to const is not supported.",
    ja:"cornerによる図形構築は、現在constへの変換に対応していません。"},
    {title:"alias", marker:"A: point", dir:"to-drawable", unproved:false, lines:[
      "const Origin: point = coordinate(x: 0, y: 0)", "const A: point = Origin"
    ], en:"A const that references another geometry cannot currently be converted to drawable geometry.",
    ja:"別の図形を参照しているconstは、現在描画ジオメトリへの変換に対応していません。"},
    {title:"exported", marker:"A =", dir:"to-const", unproved:false, lines:[
      "module Panel() {", "  point A = coordinate(x: 3, y: 4)", "  export { Shared: A }", "}", "instance I = Panel()"
    ], en:"Cannot convert exported Module geometry because external references may be affected.",
    ja:"Moduleの公開図形は、外部からの参照に影響する可能性があるため変換できません。"},
    {title:"private occurrence", marker:"A =", dir:"to-const", unproved:true, lines:[
      "module Panel() {", "  point A = coordinate(x: 3, y: 4)", "}", "instance I = Panel()"
    ], en:"Cannot verify that references and evaluation results are preserved. Source was not changed.",
    ja:"変換前後で参照や計算結果が維持されることを確認できませんでした。ソースは変更されていません。"},
    {title:"layout origin", marker:"A =", dir:"to-const", unproved:false, lines:[
      "namespace Pattern {", "  point A = coordinate(x: 3, y: 4)", "}", "group PatternPrint=Pattern::*", "layout L {",
      "  place PatternPrint(origin: Pattern::A, at: (10, 20))", "}",
      "print Paper(layout: L, layers: [default], paper: a4, overlap: 0)"
    ], en:"Geometry ‘A’ is used as an output layout origin and cannot be converted to const.",
    ja:"図形『A』は出力レイアウトの基準として使用されているため、constに変換できません。",
    action:{en:"Go to output setting",ja:"出力設定へ移動", token:"Pattern::A"}},
    {title:"drawable-specific", marker:"A =", dir:"to-const", unproved:false, lines:[
      "line A = segment(start: (0, 0), end: (3, 4))", "point B = coordinate(x: A#style#width, y: 0)"
    ], en:"Geometry ‘B’ references information specific to drawable geometry ‘A’. Cannot convert to const while preserving this reference.",
    ja:"図形『B』が図形『A』の描画ジオメトリ固有の情報を参照しています。この参照を保持したままconstに変換できません。",
    action:{en:"Go to reference",ja:"参照箇所へ移動",token:"A#"}},
    {title:"affected missing binding", marker:"A =", dir:"to-const", unproved:false, lines:[
      "const broken: number = missing", "point A = coordinate(x: broken, y: 4)"
    ], en:"Cannot resolve ‘missing’, referenced by geometry ‘A’. Fix the reference error and try again.",
    ja:"図形『A』が参照している『missing』を解決できません。参照エラーを修正してから再試行してください。",
    action:{en:"Go to reference error",ja:"参照エラーへ移動",token:"missing"}}
  ] as const;
  const localized = cases.flatMap(entry => (["en","ja"] as const).map(locale => ({...entry,locale})));
  it.each(localized)("shows one proved $title notice ($locale)", async entry => {
      const original = ["nui 1",...entry.lines].join("\r\n");
      const state = setup(original, { direction:entry.dir, caret:original.indexOf(entry.marker), locale:entry.locale, authored:true });
      const action = "action" in entry ? entry.action : undefined;
      const button = action?.[entry.locale] ?? (entry.unproved
        ? entry.locale==="ja" ? "診断情報をコピー" : "Copy diagnostic information" : undefined);
      try {
        expect(state.readAuthority().compiled.document).not.toBeNull();
        expect(state.readAuthority().compiled.diagnostics).toEqual([]);
        if (action) mocks.information.mockResolvedValueOnce(button);
        await state.execute();
        expect(mocks.information).toHaveBeenCalledExactlyOnceWith(entry[entry.locale], ...(button ? [button] : []));
        if (action) {
          const from = original.indexOf(action.token);
          await vi.waitFor(() => expect(state.revealRange).toHaveBeenCalledExactlyOnceWith({
            start:from, end:from+(action.token === "A#" ? 1 : action.token.length)
          }));
        }
        expect(state.document.getText()).toBe(original);
        expect(state.edit).not.toHaveBeenCalled();
        expect(mocks.proof).not.toHaveBeenCalled();
      } finally { state.feature.dispose(); }
    });

  it.each([false,true])("uses native choice for proved multiple moves; selected=%s", async choose => {
    const original = ["nui 1","line A = segment(start: (0, 0), end: (3, 4))",
      "move A (from: (0, 0), to: (1, 0))","move A (from: (1, 0), to: (2, 0))"].join("\r\n");
    const state = setup(original,{caret:original.indexOf("A ="),authored:true});
    try {
      mocks.information.mockResolvedValueOnce("Select a related transformation");
      mocks.choose.mockImplementationOnce(async items => choose ? items[1] : undefined);
      await state.execute();
      await vi.waitFor(() => expect(mocks.choose).toHaveBeenCalledOnce());
      expect(mocks.choose.mock.calls[0]![0]).toHaveLength(2);
      expect(mocks.choose.mock.calls[0]![1]).toMatchObject({ignoreFocusOut:true});
      if (choose) await vi.waitFor(() => expect(state.revealRange).toHaveBeenCalledExactlyOnceWith({
        start:original.lastIndexOf("move A"),end:original.lastIndexOf("move A")+4
      }));
      else {
        await new Promise<void>(resolve=>setImmediate(resolve));
        expect(state.revealRange).not.toHaveBeenCalled();
      }
      expect(state.edit).not.toHaveBeenCalled();
    } finally { state.feature.dispose(); }
  });

  it.each(["en","ja"] as const)("uses a proved updated-Source notice, not the unknown-freshness text (%s)", async locale => {
    const state = setup(undefined,{locale});
    try {
      mocks.proof.mockImplementationOnce(async () => {
        state.document.version++;
        return {status:"rejected",reason:"stale"};
      });
      await state.execute();
      expect(mocks.information).toHaveBeenCalledExactlyOnceWith(locale==="ja"
        ? "ソースまたは依存ファイルが更新されたため、変換を中止しました。もう一度実行してください。"
        : "Source or dependencies changed. Conversion was stopped. Run the command again.");
      expect(state.edit).not.toHaveBeenCalled();
    } finally { state.feature.dispose(); }
  });

  it("distinguishes a proved result change from missing runtime proof", async () => {
    const state=setup();
    try {
      mocks.proof.mockResolvedValueOnce({status:"rejected",reason:"runtime-proof-failed",changed:true});
      await state.execute();
      expect(mocks.information).toHaveBeenCalledExactlyOnceWith("Conversion would change geometry or evaluation results. Conversion was stopped.");
      expect(state.edit).not.toHaveBeenCalled();
    } finally { state.feature.dispose(); }
  });
});

it.each(["copy","retry"] as const)("#2388 rechecks %s after the last awaited guard", async action => {
  const source = "nui 1\npoint A = coordinate(x: 3, y: 4)";
  const state = setup(source, { caret:source.indexOf("A ="), direction:action==="copy" ? "to-drawable" : "to-const" });
  try {
    if (action === "retry") mocks.proof.mockResolvedValueOnce({status:"rejected", reason:"rust-unavailable"});
    mocks.information.mockResolvedValueOnce(action==="copy" ? "Copy diagnostic information" : "Retry");
    state.savedDependenciesAreCurrent.mockResolvedValueOnce(true).mockImplementationOnce(() => {
      // Invalidate the ticket after saved() has checked currentness but before
      // the detached notification continuation can dispatch the selected action.
      queueMicrotask(() => queueMicrotask(() => { state.document.version++; }));
      return Promise.resolve(true);
    });
    await state.execute();
    await new Promise<void>(resolve=>setImmediate(resolve));
    expect(state.document.version).toBe(8);
    expect(mocks.writeText).not.toHaveBeenCalled();
    expect(mocks.executeCommand).not.toHaveBeenCalled();
    expect(state.edit).not.toHaveBeenCalled();
  } finally { state.feature.dispose(); }
});

it.each(["supersede","close","deactivate"] as const)("#2388 ignores selection from Quick Pick after %s", async invalidation => {
  const original = ["nui 1","line A = segment(start: (0, 0), end: (3, 4))",
    "move A (from: (0, 0), to: (1, 0))","move A (from: (1, 0), to: (2, 0))"].join("\r\n");
  const state = setup(original,{caret:original.indexOf("A ="),authored:true});
  try {
    let select!: (value: {label:string}) => void;
    mocks.information.mockResolvedValueOnce("Select a related transformation");
    mocks.choose.mockImplementationOnce(() => new Promise<{label:string}>(resolve=>{select=resolve;}));
    await state.execute();
    await vi.waitFor(() => expect(mocks.choose).toHaveBeenCalledOnce());
    if (invalidation === "supersede") await state.execute();
    else if (invalidation === "close") state.document.isClosed = true;
    else state.deactivate();
    select(mocks.choose.mock.calls[0]![0][1]);
    await new Promise<void>(resolve=>setImmediate(resolve));
    expect(state.revealRange).not.toHaveBeenCalled();
    expect(state.edit).not.toHaveBeenCalled();
    expect(state.document.getText()).toBe(original);
  } finally { state.feature.dispose(); }
});

it("#2388 navigates to the original operation token in a multiline CRLF move", async () => {
  const original = ["nui 1","line A = segment(start: (0, 0), end: (3, 4))","move A (",
    "  from: (0, 0),","  to: (1, 0)",")"].join("\r\n");
  const state = setup(original,{caret:original.indexOf("A ="),locale:"ja",authored:true});
  try {
    mocks.information.mockResolvedValueOnce("移動操作へ移動");
    await state.execute();
    const start=original.indexOf("move");
    await vi.waitFor(() => expect(state.revealRange).toHaveBeenCalledExactlyOnceWith({start,end:start+4}));
    expect(state.document.getText()).toBe(original);
    expect(state.edit).not.toHaveBeenCalled();
  } finally { state.feature.dispose(); }
});

it("#2948 refuses a declaration-spanning selection from Palette or a stale Refactor ticket",async()=>{
  const source="nui 1\npoint Subject=coordinate(x:3,y:4)\npoint Other=coordinate(x:5,y:6)";
  const state=setup(source);
  try{
    const ticket=conversionTicketFor(state.editor);
    // Keep the active caret unchanged; a changed anchor is a new selection.
    Object.assign(state.editor.selection,{anchor:source.indexOf("Other")});
    await state.execute(ticket);
    expect(state.edit).not.toHaveBeenCalled();
    expect(mocks.proof).not.toHaveBeenCalled();
    await state.execute();
    expect(state.edit).not.toHaveBeenCalled();
    expect(mocks.proof).not.toHaveBeenCalled();
    expect(state.document.getText()).toBe(source);
  }finally{state.feature.dispose();}
});

it.each(["selection","editor"] as const)("#2948 refuses a departed-and-returned %s during native evaluation",async mode=>{
  const state=setup();
  try{
    const raw=state.document.getText(), at=state.editor.selection.active;
    mocks.proof.mockImplementationOnce(async()=>{
      if(mode==="selection"){
        Object.assign(state.editor.selection,{active:0,anchor:0});
        for(const listener of mocks.selectionListeners)listener({textEditor:state.editor});
        Object.assign(state.editor.selection,{active:at,anchor:at});
        for(const listener of mocks.selectionListeners)listener({textEditor:state.editor});
      }else for(const listener of mocks.activeListeners){listener();listener();}
      return {status:"proven"};
    });
    await state.execute();
    expect(state.edit).not.toHaveBeenCalled();expect(state.document.getText()).toBe(raw);
  }finally{state.feature.dispose();}
});

describe("#3042 Canvas const conversion",()=>{
  it("uses the selected declaration, not the inactive Source caret, and writes one header",async()=>{
    const initial="nui 1\npoint Subject=coordinate(x:3,y:4)\npoint Other=coordinate(x:8,y:9)";
    const fixture=setup(initial,{caret:initial.indexOf("Other"),canvas:"ready"});
    try{
      fixture.deactivate();await fixture.execute();
      expect(fixture.document.getText()).toBe(initial.replace("point Subject","const Subject: point"));
      expect(fixture.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function),{undoStopBefore:true,undoStopAfter:true});
      expect(fixture.readAuthority).not.toHaveBeenCalled();
    }finally{fixture.feature.dispose();}
  });
  it("never falls through to the retained Source editor while Canvas is unavailable",async()=>{
    const fixture=setup(undefined,{canvas:"unavailable"});
    try{await fixture.execute();expect(fixture.edit).not.toHaveBeenCalled();expect(mocks.proof).not.toHaveBeenCalled();}
    finally{fixture.feature.dispose();}
  });
  it("does not write after the Canvas target changes during native proof",async()=>{
    const fixture=setup(undefined,{canvas:"ready"});
    try{
      mocks.proof.mockImplementationOnce(async()=>{fixture.invalidateCanvas();return {status:"proven"};});
      await fixture.execute();expect(fixture.edit).not.toHaveBeenCalled();
    }finally{fixture.feature.dispose();}
  });
});
