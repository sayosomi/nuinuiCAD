import { describe, expect, it, vi } from "vitest";
import { createCanvasCustomEditorLifecycle, revealExistingCanvas } from "./canvasCustomEditorLifecycle";

type Document = { uri: string };
type Panel = { id: number };
type Session = { document: Document; panel: Panel };
const fixture = () => {
  const a = { uri: "file:///a.nui" }, b = { uri: "file:///b.nui" };
  const live = new Set([a,b]);
  const sessions = new Map<string, Session>();
  let settle!: () => void;
  const openNative = vi.fn<(document: Document, preserveFocus: boolean) => Promise<void>>(() => new Promise<void>(resolve => { settle=resolve; }));
  const reveal = vi.fn();
  const initialize = vi.fn<(document: Document,panel: Panel, config?: { sample:number })=>Session>((document,panel) => {
    const session={document,panel};sessions.set(document.uri,session);return session;
  });
  const disposePanel=vi.fn();
  const life=createCanvasCustomEditorLifecycle<Document,Panel,Session,{sample:number}>({
    key: document=>document.uri,isLiveDocument:document=>live.has(document),currentSession:key=>sessions.get(key),
    documentForSession:session=>session.document,openNative,reveal,initialize,disposePanel
  });
  return {a,b,live,sessions,openNative,reveal,initialize,disposePanel,life,settle:()=>settle()};
};
describe("#3147 native Canvas custom editor lifecycle",()=>{
  it("reveals an existing editor in its concrete native group, never Beside",()=>{
    const panel={viewColumn:3,reveal:vi.fn()};
    revealExistingCanvas(panel,true);
    expect(panel.reveal).toHaveBeenCalledExactlyOnceWith(3,true);
  });
  it("initializes the exact document from its provider and shares overlapping opens",async()=>{
    const f=fixture(),first=f.life.open(f.a,true),second=f.life.open(f.a,false);
    expect(f.openNative).toHaveBeenCalledExactlyOnceWith(f.a,true);
    const session=f.life.resolve(f.a,{id:1},false);
    f.settle();
    expect(await first).toBe(session);expect(await second).toBe(session);
    expect(f.initialize).toHaveBeenCalledTimes(1);expect(f.reveal).toHaveBeenCalledExactlyOnceWith(session,false);
    expect(await f.life.open(f.a,true)).toBe(session);expect(f.openNative).toHaveBeenCalledTimes(1);
  });
  it("admits native restoration without an extension-owned open request",()=>{
    const f=fixture();const session=f.life.resolve(f.b,{id:2},false);
    expect(session?.document).toBe(f.b);expect(f.openNative).not.toHaveBeenCalled();
    const duplicate={id:3};expect(f.life.resolve(f.b,duplicate,false)).toBeUndefined();expect(f.disposePanel).toHaveBeenCalledWith(duplicate);
    expect(f.sessions.get(f.b.uri)).toBe(session);
  });
  it("never binds a pending open to a reincarnated same-URI document",async()=>{
    const f=fixture(),old=f.life.open(f.a);
    const replacement={uri:f.a.uri};f.live.delete(f.a);f.live.add(replacement);
    expect(await f.life.open(replacement)).toBeUndefined();
    const panel={id:4};expect(f.life.resolve(replacement,panel,false)).toBeUndefined();
    expect(f.disposePanel).toHaveBeenCalledWith(panel);
    f.life.retireDocument(f.a);f.settle();expect(await old).toBeUndefined();
    expect(f.life.resolve(replacement,{id:5},false)?.document).toBe(replacement);
  });
  it("rejects a cancelled provider and a native open with no completed provider",async()=>{
    const f=fixture(),request=f.life.open(f.a);const panel={id:6};
    expect(f.life.resolve(f.a,panel,true)).toBeUndefined();f.settle();expect(await request).toBeUndefined();
    expect(f.disposePanel).toHaveBeenCalledWith(panel);expect(f.initialize).not.toHaveBeenCalled();
    const again=f.life.open(f.a);f.settle();expect(await again).toBeUndefined();
  });
  it("retains benchmark config only for that exact opening and forbids overlapping samples",async()=>{
    const f=fixture(),config={sample:9},request=f.life.open(f.a,false,config);
    expect(await f.life.open(f.a,false,{sample:10})).toBeUndefined();
    const panel={id:7};const session=f.life.resolve(f.a,panel,false);f.settle();
    expect(await request).toBe(session);expect(f.initialize).toHaveBeenCalledExactlyOnceWith(f.a,panel,config);
    expect(await f.life.open(f.a,false,config)).toBeUndefined();
  });
  it("returns no session after the resolved panel disappeared during native opening",async()=>{
    const f=fixture(),request=f.life.open(f.a);f.life.resolve(f.a,{id:8},false);
    f.sessions.delete(f.a.uri);f.settle();expect(await request).toBeUndefined();
  });
});
