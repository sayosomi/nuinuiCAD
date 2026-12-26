import {expect,it,vi} from "vitest";
import * as vscode from "vscode";
import {mkdtemp,rm,writeFile} from "node:fs/promises";
import {realpathSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {documentFor,editorFor,emitDocumentChange,emitDocumentClose,emitDocumentOpen,emitActiveEditorChange,mocks,setupAuthoredNativeGraph,disposable} from "./extensionTestFixture";
import {activeVscodeMultiDocumentHost} from "./multiDocumentHost";

it.each(["\n","\r\n"])("#3062 registered nested export and public output retain source range and distinct Hover roles (%j)",async newline=>{
 const folder=await mkdtemp(join(realpathSync(tmpdir()),"nui-3062-")),path=join(folder,"root.nui");
 const raw=["nui 1","// 🧵","layer Outline","module Piece() {","namespace Deep {","namespace Inner {","layer Outline","point Outline in Outline=coordinate(x:1,y:1)","}","}","export {layer Common:layer Deep::Inner::Outline,Common:Deep::Inner::Outline}","}","namespace Placed {","instance A=Piece()","instance B=Piece()","}", "group Parts=Placed::*","layout L {","place Parts(at:(0,0))","}","line Use=segment(start:(0,0),end:Placed::A.Common)","svg S(layout:L,layers:[::Outline,Placed::A.Common,Placed::B.Common],margin:0) // keep"].join(newline);
 await writeFile(path,raw);const doc=documentFor(path,`file://${path}`,raw);doc.languageId="nui";
 let hover:vscode.HoverProvider|undefined;mocks.registerHoverProvider=(_selector,provider)=>{hover=provider;return disposable();};const context=setupAuthoredNativeGraph(editorFor(doc),doc);
 try{
  const native=doc as unknown as vscode.TextDocument,provider=mocks.completionRegistrations[0]!.provider as vscode.CompletionItemProvider,token={isCancellationRequested:false} as vscode.CancellationToken;
  const complete=async(at:number)=>await provider.provideCompletionItems(native,doc.positionAt(at) as vscode.Position,token,{triggerKind:0} as vscode.CompletionContext);
  const label=(row:vscode.CompletionItem)=>typeof row.label==="string"?row.label:row.label.label;
  const rows=(r:Awaited<ReturnType<typeof complete>>)=>Array.isArray(r)?r:r?.items??[];
  for(const [name,from] of [["Outline",raw.indexOf("Deep::Inner::Outline")+"Deep::Inner::".length],["Common",raw.lastIndexOf("Placed::B.Common")+"Placed::B.".length]] as const){const result=rows(await complete(from+1));expect(result.map(label)).toEqual([name]);const range=result[0]!.range as vscode.Range;expect(doc.offsetAt(range.start)).toBe(from);expect(doc.offsetAt(range.end)).toBe(from+name.length);expect(raw.slice(0,from)+String(result[0]!.insertText)+raw.slice(from+name.length)).toBe(raw);expect(await hover?.provideHover(native,doc.positionAt(from+1) as vscode.Position,token)).toBeUndefined();}
  expect(hover).toBeDefined();const ordinary=raw.indexOf("end:Placed::A.Common")+"end:Placed::A.".length;
  const ordinaryCandidates=rows(await complete(ordinary+1));expect(ordinaryCandidates.filter(row=>typeof row.label!=="string"&&row.label.detail?.includes("Layer"))).toEqual([]);
  // Geometry paint Hover requires an evaluated presentation; the existing
  // #2040 provider test supplies it and verifies the positive lane.
  const host=activeVscodeMultiDocumentHost()!,original=host.completionSemanticSnapshotFor.bind(host);let release!:()=>void,capture!:()=>void;const gate=new Promise<void>(r=>{release=r;}),ready=new Promise<void>(r=>{capture=r;});const held=vi.spyOn(host,"completionSemanticSnapshotFor").mockImplementationOnce(async d=>{const snapshot=await original(d);capture();await gate;return snapshot;});
  const pending=complete(raw.lastIndexOf("Placed::B.Common")+"Placed::B.C".length);await ready;const changed=raw.replace("layer Common:layer","layer Seam:layer").replace("layers:[::Outline,Placed::A.Common,Placed::B.Common]","layers:[::Outline,Placed::A.Seam,Placed::B.Seam]");doc.setSourceText(changed);emitDocumentChange(doc);release();expect(await pending).toEqual([]);held.mockRestore();
  await vi.waitFor(async()=>{const fresh=rows(await complete(changed.lastIndexOf("Placed::B.Seam")+"Placed::B.S".length));expect(fresh.map(label)).toEqual(["Seam"]);},{timeout:10000});
  let releaseClose!:()=>void,captureClose!:()=>void;const closeGate=new Promise<void>(r=>{releaseClose=r;}),closeReady=new Promise<void>(r=>{captureClose=r;});const heldClose=vi.spyOn(host,"completionSemanticSnapshotFor").mockImplementationOnce(async d=>{const snapshot=await original(d);captureClose();await closeGate;return snapshot;});const closing=complete(changed.lastIndexOf("Placed::B.Seam")+"Placed::B.S".length);await closeReady;
  Object.defineProperty(doc,"isClosed",{value:true,configurable:true});emitDocumentClose(doc);const otherPath=join(folder,"other.nui"),otherText="nui 1\nlayer Other";await writeFile(otherPath,otherText);const other=documentFor(otherPath,`file://${otherPath}`,otherText);other.languageId="nui";mocks.textDocuments=[other];emitDocumentOpen(other);const editor=editorFor(other);mocks.activeTextEditor=editor;emitActiveEditorChange(editor);releaseClose();expect(await closing).toEqual([]);heldClose.mockRestore();expect(other.getText()).toBe(otherText);
 }finally{for(const subscription of context.subscriptions)subscription.dispose();await rm(folder,{recursive:true,force:true});}
},30000);
