import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  active: undefined as unknown,
  writable: true,
  commands: new Map<string, (...args: unknown[]) => Promise<void>>(),
  notify: vi.fn()
}));

vi.mock("vscode", () => ({
  window: { get activeTextEditor() { return mocks.active; }, showInformationMessage: mocks.notify },
  workspace: { fs: { isWritableFileSystem: () => mocks.writable } },
  commands: {
    registerCommand: (id: string, fn: (...args: unknown[]) => Promise<void>) => {
      mocks.commands.set(id, fn);
      return { dispose: () => mocks.commands.delete(id) };
    }
  },
  Range: class Range {
    constructor(public start: number, public end: number) {}
  },
  env: { language: "en" }
// @ts-expect-error Vitest supports a virtual vscode module at runtime.
}), { virtual: true });

import type * as vscode from "vscode";
import { normalizedSourceFor } from "./sourceOffsetAdapter";
import { createLanguageAnalysisSession, currentCompiledSemanticSnapshotFor } from "./languageAnalysisSession";
import { referenceSpellingCommandId, registerVscodeReferenceSpellingFeature } from "./referenceSpellingCommandFeature";

type Pos = { line: number; character: number };
type Range = { start: Pos; end: Pos };
const fixture = (reference = "::Front::A") =>
  ["nui 1", "namespace Front {", "  point A = coordinate(x: 0, y: 0)", "  point B = coordinate(x: 5, y: 0)",
    `  line L = segment(start: ${reference}, end: B) // untouched`, "}", ""].join("\r\n");

const host = (initial = fixture(), targetText = "::Front::A") => {
  let source = initial;
  let version = 1;
  const positionAt = (offset: number) => {
    const lines = source.slice(0, offset).split("\n");
    return { line: lines.length - 1, character: lines.at(-1)!.length };
  };
  const offsetAt = (pos: Pos) => {
    const lines = source.split("\n");
    return lines.slice(0, pos.line).reduce((n, l) => n + l.length + 1, 0) + pos.character;
  };
  const document = {
    uri: { scheme: "file", toString: () => "file:///tmp/1838.nui" }, fileName: "/tmp/1838.nui",
    languageId: "nui", isClosed: false, get version() { return version; },
    getText: (range?: Range) => range ? source.slice(offsetAt(range.start), offsetAt(range.end)) : source,
    positionAt, offsetAt
  };
  const start = positionAt(source.indexOf(targetText));
  const selection = { active: start, anchor: start };
  const replace = vi.fn((range: Range, text: string) => {
    source = source.slice(0, offsetAt(range.start)) + text + source.slice(offsetAt(range.end));
    version += 1;
  });
  const edit = vi.fn(async (run: (builder: { replace: typeof replace }) => void) => {
    run({ replace });
    return true;
  });
  const editor = { document, selection, selections: [selection], edit };
  mocks.active = editor;
  const session = createLanguageAnalysisSession(source);
  const replaceSource = vi.spyOn(session, "replaceSource");
  const peek = vi.fn(() => session as typeof session | undefined);
  const readAuthority = (_doc: unknown, raw: string) => {
    const local = peek();
    if (!local || local.getSource() !== raw) return null;
    const sourceRevision = local.getSourceRevision();
    const source = { normalizedSource: normalizedSourceFor(raw), sourceRevision };
    const compiled = currentCompiledSemanticSnapshotFor(local, source)?.compiled;
    if (!compiled) return null;
    return {
      compiled, sourceRevision,
      stamp: {owner: "local" as const, host: 1, publication: 1, rootGeneration: sourceRevision},
      isCurrent: () => peek() === local && currentCompiledSemanticSnapshotFor(local, source)?.compiled === compiled
    };
  };
  const feature = registerVscodeReferenceSpellingFeature({
    activeSourceEditor: () => mocks.active as vscode.TextEditor | undefined,
    readExecutionAuthority: readAuthority
  });
  const available = () => {
    const raw = document.getText();
    const proof = readAuthority(document, raw);
    return proof ? feature.availableFor(editor as unknown as vscode.TextEditor, raw, proof) : [];
  };
  return { initial, document, editor, feature, available, edit, replace, replaceSource, session, peek, readAuthority,
    select: (offset: number) => { selection.active = selection.anchor = positionAt(offset); },
    alter: (next: string) => { source = next; version += 1; },
    alterSameVersion: (next:string)=>{source=next;}
  };
};

afterEach(() => { mocks.commands.clear(); mocks.notify.mockReset(); mocks.active = undefined; mocks.writable = true; });

describe("#1838 S1 native reference spelling commands", () => {
  it("uses the existing compiled snapshot, preserves CRLF and groups one exact replacement into a native Undo step", async () => {
    const h = host();
    expect(h.peek).not.toHaveBeenCalled(); // registration does not admit analysis
    const choices = h.available();
    expect(choices.map(x => x.direction)).toEqual(["shorten"]);
    await mocks.commands.get(referenceSpellingCommandId.shorten)!(choices[0]!.ticket);
    expect(h.document.getText()).toBe(fixture("A"));
    expect(h.replace).toHaveBeenCalledTimes(1);
    expect(h.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function), { undoStopBefore: true, undoStopAfter: true });
    expect(h.replaceSource).not.toHaveBeenCalled();
    expect(mocks.notify).not.toHaveBeenCalled();

    // Ordinary analysis changes are owned by the host, not the command.
    h.session.replaceSource(h.document.getText());
    h.select(h.document.getText().lastIndexOf("start: A") + "start: A".length);
    await mocks.commands.get(referenceSpellingCommandId.expand)!();
    expect(h.document.getText()).toBe(h.initial);
    expect(h.replace).toHaveBeenCalledTimes(2);
    expect(h.edit).toHaveBeenLastCalledWith(expect.any(Function), { undoStopBefore: true, undoStopAfter: true });
    expect(mocks.notify).not.toHaveBeenCalled();
    expect(h.replaceSource).toHaveBeenCalledTimes(1);
    h.feature.dispose();
    expect(mocks.commands.size).toBe(0);
  });

  it("#2141 refuses a caret beyond the exact terminal and reports one unavailable edit", async () => {
    const h = host();
    const caret = h.initial.indexOf("::Front::A") + "::Front::A".length + 1;
    h.select(caret);
    expect(h.available()).toEqual([]);
    await mocks.commands.get(referenceSpellingCommandId.shorten)!();
    expect(h.edit).not.toHaveBeenCalled();
    expect(mocks.notify).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^No equivalent reference spelling/));
  });

  it("refuses a stale menu target even if a fresh analysis is available at the same caret", async () => {
    const h = host();
    const [choice] = h.available();
    h.alter(h.initial.replace("untouched", "changed"));
    h.session.replaceSource(h.document.getText());
    await mocks.commands.get(referenceSpellingCommandId.shorten)!(choice!.ticket);
    expect(h.edit).not.toHaveBeenCalled();
    expect(mocks.notify).toHaveBeenCalledOnce();
  });

  it("does not publish or execute an older source receipt even when the version is unchanged",async()=>{
    const h=host(),raw=h.document.getText(),proof=h.readAuthority(h.document,raw)!;
    const [choice]=h.available();
    expect(choice?.direction).toBe("shorten");
    const version=h.document.version;
    h.alterSameVersion(raw.replace("untouched","different"));
    expect(h.document.version).toBe(version);
    // Registered listing borrows exactly one fresh text read. A stale
    // analysis cannot offer a command against those newly read bytes, and
    // an already-issued ticket cannot authorize the asynchronous edit.
    expect(h.available()).toEqual([]);
    expect(h.feature.availableFor(h.editor as unknown as vscode.TextEditor,h.document.getText(),proof)).toEqual([]);
    h.session.replaceSource(h.document.getText());
    await mocks.commands.get(referenceSpellingCommandId.shorten)!(choice!.ticket);
    expect(h.edit).not.toHaveBeenCalled();
    expect(h.document.getText()).toBe(raw.replace("untouched","different"));
  });

  it("does not apply an explicit edit if focus leaves Source during the semantic read", async () => {
    const h = host();
    h.peek.mockImplementationOnce(() => {
      mocks.active = undefined;
      return h.session;
    });
    await mocks.commands.get(referenceSpellingCommandId.shorten)!();
    expect(h.peek).toHaveBeenCalledOnce();
    expect(h.document.getText()).toBe(h.initial);
    expect(h.edit).not.toHaveBeenCalled();
    expect(mocks.notify).toHaveBeenCalledOnce();
  });

  it("does not retry or claim a replacement when the native editor refuses its edit", async () => {
    const h = host();
    h.edit.mockResolvedValueOnce(false);
    await mocks.commands.get(referenceSpellingCommandId.shorten)!();
    expect(h.edit).toHaveBeenCalledOnce();
    expect(h.replace).not.toHaveBeenCalled();
    expect(h.document.getText()).toBe(h.initial);
    expect(mocks.notify).toHaveBeenCalledOnce();
  });

  it("makes no edit or sync for read-only, missing or mismatched analysis, or unsupported positions", async () => {
    const h = host();
    const run = mocks.commands.get(referenceSpellingCommandId.shorten)!;
    mocks.active = undefined;
    await run();
    mocks.active = h.editor;
    mocks.writable = false;
    await run();
    expect(h.peek).not.toHaveBeenCalled();
    mocks.writable = true;
    h.peek.mockReturnValueOnce(undefined);
    await run();
    h.select(h.initial.indexOf("line L"));
    await run();
    h.alter(h.initial.replace("untouched", "changed"));
    await run();
    expect(h.replaceSource).not.toHaveBeenCalled();
    expect(h.edit).not.toHaveBeenCalled();
    expect(mocks.notify).toHaveBeenCalledTimes(3);
  });
});

it.each([
  ["record field", "pair", (path: string) => `${path}.x`],
  ["immutable property", "Anchor", (path: string) => `${path}#x`],
  ["geometry first operand", "Origin", (path: string) => `distance(${path}, Anchor)`],
  ["geometry second operand", "Anchor", (path: string) => `distance(Origin, ${path})`],
  ["optional record", "maybe", (path: string) => `${path}.inner?.x ?? 0`],
] as const)("#2430 native commands round-trip exact %s condition and literal operands", async (_family, bare, expression) => {
  const token = `::${bare}`;
  const operand = expression(token);
  const original = [
    "nui 1", "point Origin = coordinate(x: 7, y: 0)", "const Anchor: point = coordinate(x: 7, y: 1)",
    "record Pair(x: number)", "record Box(inner: Pair?)",
    "const pair: Pair = Pair(x: 7)", "const maybe: Box = Box(inner: pair)", "const xs: number[] = [7]",
    `const out: number[] = if ((${operand}) > 0) { [(${operand}) + 1] } else { xs } // untouched`,
    "point Probe = coordinate(x: out[0], y: 0)", ""
  ].join("\r\n");
  const condition = original.indexOf(token);
  const literal = original.indexOf(token, condition + token.length);
  for (const from of [condition, literal]) {
    const h = host(original, token);
    h.select(from + 1);
    expect(h.available().map(choice => choice.direction)).toEqual(["shorten"]);
    await mocks.commands.get(referenceSpellingCommandId.shorten)!();
    expect(h.document.getText()).toBe(original.slice(0, from) + bare + original.slice(from + token.length));
    expect(h.replace).toHaveBeenCalledTimes(1);
    expect(h.edit).toHaveBeenLastCalledWith(expect.any(Function), { undoStopBefore: true, undoStopAfter: true });
    // The registered command may not revive an edit with stale compile authority.
    h.select(from + 1);
    await mocks.commands.get(referenceSpellingCommandId.expand)!();
    expect(h.replace).toHaveBeenCalledTimes(1);
    h.session.replaceSource(h.document.getText());
    expect(h.available().map(choice => choice.direction)).toEqual(["expand"]);
    await mocks.commands.get(referenceSpellingCommandId.expand)!();
    expect(h.document.getText()).toBe(original);
    expect(h.replace).toHaveBeenCalledTimes(2);
    h.feature.dispose();
  }
});

it.each([
  {
    name: "compound generated index", from: "I", to: "::I", marker: "I + 0",
    lines: [
      "nui 1", "const I: number = 0", "for i in range(min:0,max:1,step:1) {", "  namespace G {",
      "    line Mark = segment(start:(0,i),end:(10,i))",
      "    const Read: number = Mark[I + 0]#length // keep",
      "    point Consumer = coordinate(x:Read,y:0)", "  }", "}"
    ]
  },
  {
    name: "Module collection receiver", from: "cfg", to: "Band::cfg", marker: "cfg[i+0]",
    lines: [
      "nui 1", "const cfg: number[] = [99, 98]", "module Outer() {", "  namespace Band {",
      "    const cfg: number[] = [7, 8]", "    const i: number = 0",
      "    const V: number = cfg[i+0] // keep", "    point Probe = coordinate(x: V, y: 0)",
      "  }", "}", "instance Draw = Outer()"
    ]
  },
  {
    name: "caller-guarded move", from: "dx", to: "Band::dx", marker: "dx }",
    lines: [
      "nui 1", "module Piece(gate: boolean) {", "  namespace Band {",
      "    const dx: number = 3", "    line Edge = segment(start:(0,0),end:(12,0))",
      "    move Edge(from:(0,0),to:(if (gate) { dx } else { 40 },0)) // keep", "  }", "}",
      "instance Left = Piece(gate:true)", "instance Right = Piece(gate:false)"
    ]
  }
])("#2117 registered commands edit only the $name path in one Undo step", async ({ from, to, marker, lines }) => {
  const original = lines.join("\r\n");
  const offset = original.indexOf(marker);
  expect(offset).toBeGreaterThanOrEqual(0);
  const h = host(original, marker);
  expect(h.available().map(choice => choice.direction)).toEqual(["expand"]);
  await mocks.commands.get(referenceSpellingCommandId.expand)!();
  const expanded = original.slice(0, offset) + to + original.slice(offset + from.length);
  expect(h.document.getText()).toBe(expanded);
  expect(h.replace).toHaveBeenCalledTimes(1);
  expect(h.edit).toHaveBeenCalledExactlyOnceWith(expect.any(Function), { undoStopBefore: true, undoStopAfter: true });

  h.session.replaceSource(expanded);
  h.select(offset + 1);
  expect(h.available().map(choice => choice.direction)).toEqual(["shorten"]);
  await mocks.commands.get(referenceSpellingCommandId.shorten)!();
  expect(h.document.getText()).toBe(original);
  expect(h.replace).toHaveBeenCalledTimes(2);
  expect(h.edit).toHaveBeenLastCalledWith(expect.any(Function), { undoStopBefore: true, undoStopAfter: true });
  expect(mocks.notify).not.toHaveBeenCalled();
  h.feature.dispose();
});

it.each([
  ["Bézier knot","curve Result=bezier(start:P,end:Q,intermediates:[knot(point:R,angle: N,incoming:2,outgoing:3)])","angle: N","N"],
  ["generated multi-part header","transformCopy Result(startPoint:P,endPoint:Q,scale: N,parts:[One:Edge,Two:Cross])","scale: N","N"],
  ["control body","if (true) {\nfor i in range(min:1,max:2,step:1) {\npoint Result=offset(from:P,dx: N,dy:i)\n}\n}","dx: N","N"],
  ["segment measurement","const Result: number = pathDistance(path: Edge, point1: P, point2: Q)","pathDistance(path: Edge","Edge"],
])("#2985 registered command round-trips %s",async(_family,body,marker,name)=>{
  const initial=["nui 1","namespace Box {","const N: number = 2",
    "point P=coordinate(x:0,y:0)","point Q=coordinate(x:20,y:0)","point R=coordinate(x:10,y:10)",
    "line Edge=segment(start:P,end:Q)","line Cross=segment(start:Q,end:R)",body,"}"].join("\n").replace(/\n/g,"\r\n");
  const from=initial.lastIndexOf(marker)+marker.length-name.length;
  const h=host(initial,marker);h.select(from+1);
  expect(h.available().map(choice=>choice.direction)).toEqual(["expand"]);
  await mocks.commands.get(referenceSpellingCommandId.expand)!();
  const expanded=initial.slice(0,from)+"::Box::"+name+initial.slice(from+name.length);
  expect(h.document.getText()).toBe(expanded);
  h.session.replaceSource(expanded);h.select(from+7);
  expect(h.available().map(choice=>choice.direction)).toEqual(["shorten"]);
  await mocks.commands.get(referenceSpellingCommandId.shorten)!();
  expect(h.document.getText()).toBe(initial);
  expect(h.edit).toHaveBeenCalledTimes(2);
  expect(h.edit).toHaveBeenLastCalledWith(expect.any(Function),{undoStopBefore:true,undoStopAfter:true});
  h.feature.dispose();
});

it.each([
  ["group member","group Set=[Part::Origin]","[Part::Origin","Part::Origin","::Part::Origin"],
  ["group wildcard","group Set=Part::*","=Part","Part","::Part"],
  ["group composition","group Set=[Piece]","[Piece","Piece","::Piece"],
  ["apply target","apply Piece(layer: Draft,style: Ink)","apply Piece","Piece","::Piece"],
  ["apply layer","apply Piece(layer: Draft,style: Ink)","layer: Draft","Draft","::Draft"],
  ["apply style","apply Piece(layer: Draft,style: Ink)","style: Ink","Ink","::Ink"],
  ["export target","module Maker() {\npoint P=coordinate(x:1,y:2)\nexport { Q: P }\n}","Q: P","P","::P"],
  ["Module view","module Reader(Input: instance Part::Maker) {\n}","instance Part::Maker","Part::Maker","::Part::Maker"],
  ["root reverse","reverse E()","reverse E","E","::E"],
  ["root named move point","move E(from: P,to:(10,1))","from: P","P","::P"],
  ["root range","for i in range(min: N,max:3,step:1) {\npoint Temp=coordinate(x:i,y:0)\n}","min: N","N","::N"],
])("#2985 S2 registered command round-trips %s",async(_family,body,marker,oldText,newText)=>{
  const initial=["nui 1","layer Draft","style Ink {","width: 2px,","}",
    "namespace Part {","point Origin=coordinate(x:0,y:0)","module Maker() {","}","}",
    "group Piece=Part::*","const N:number=2","point P=coordinate(x:0,y:0)","line E=segment(start:P,end:(10,0))",
    body].join("\n").replace(/\n/g,"\r\n");
  const from=initial.lastIndexOf(marker)+marker.length-oldText.length;
  const h=host(initial,marker);h.select(from+oldText.lastIndexOf("::")+2);
  // A single-character path is selected at its trailing caret; longer paths
  // use the terminal component, not an arbitrary receiver prefix.
  expect(h.available().map(choice=>choice.direction)).toContain("expand");
  await mocks.commands.get(referenceSpellingCommandId.expand)!();
  const expanded=initial.slice(0,from)+newText+initial.slice(from+oldText.length);
  expect(h.document.getText()).toBe(expanded);
  h.session.replaceSource(expanded);h.select(from+newText.lastIndexOf("::")+2);
  expect(h.available().map(choice=>choice.direction)).toContain("shorten");
  await mocks.commands.get(referenceSpellingCommandId.shorten)!();
  expect(h.document.getText()).toBe(initial);
  expect(h.edit).toHaveBeenCalledTimes(2);
  expect(h.edit).toHaveBeenLastCalledWith(expect.any(Function),{undoStopBefore:true,undoStopAfter:true});
  h.feature.dispose();
});
