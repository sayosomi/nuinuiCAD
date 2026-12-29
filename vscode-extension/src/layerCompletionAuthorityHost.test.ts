import {expect,it,vi} from "vitest";
import * as vscode from "vscode";
import {mkdtemp,rm,writeFile} from "node:fs/promises";
import {realpathSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {documentFor,editorFor,emitDocumentChange,emitDocumentClose,emitDocumentOpen,emitActiveEditorChange,mocks,setupAuthoredNativeGraph} from "./extensionTestFixture";
import {activeVscodeMultiDocumentHost} from "./multiDocumentHost";

it.each(["\n","\r\n"])("#3060 registered anonymous membership and output Layer selectors preserve exact scope and edits (%j)",async newline=>{
 const folder=await mkdtemp(join(realpathSync(tmpdir()),"nui-3060-")),path=join(folder,"root.nui");
 const raw=["nui 1","// 🧵","layer Seam","layer Se","layer Guide","point in Se=coordinate(x:1,y:2)","line L=segment(start:(0,0),end:(10,0))","group Set=[L]","layout Layout {","place Set(at:(0,0))","}","svg S(layout:Layout,layers:[Guide,Se],margin:0) // keep"].join(newline);
 await writeFile(path,raw);const doc=documentFor(path,`file://${path}`,raw);doc.languageId="nui";const context=setupAuthoredNativeGraph(editorFor(doc),doc);
 try{
  const native=doc as unknown as vscode.TextDocument,provider=mocks.completionRegistrations[0]!.provider as vscode.CompletionItemProvider,definitions=mocks.definitionRegistrations[0]!.provider as vscode.DefinitionProvider,token={isCancellationRequested:false} as vscode.CancellationToken;
  const complete=async(at:number)=>await provider.provideCompletionItems(native,doc.positionAt(at) as vscode.Position,token,{triggerKind:0} as vscode.CompletionContext);
  const label=(row:vscode.CompletionItem)=>typeof row.label==="string"?row.label:row.label.label;
  const rows=(r:Awaited<ReturnType<typeof complete>>)=>Array.isArray(r)?r:r?.items??[];
  let text=raw;
  for(const marker of ["point in Se","layers:[Guide,Se"]){
   const at=text.indexOf(marker)+marker.length,from=at-2;let offered:ReturnType<typeof rows>=[];await vi.waitFor(async()=>{offered=rows(await complete(at));expect(offered.map(label).sort()).toEqual(["Se","Seam"].sort());},{timeout:10000});const item=offered.find(row=>label(row)==="Seam")!;
   expect(item.label).toMatchObject({label:"Seam"});const range=item.range as vscode.Range;expect(doc.offsetAt(range.start)).toBe(from);expect(doc.offsetAt(range.end)).toBe(at);
   const edited=text.slice(0,from)+String(item.insertText)+text.slice(at);expect(edited).toBe(text.slice(0,at)+"am"+text.slice(at));doc.setSourceText(edited);doc.version++;emitDocumentChange(doc);
   await vi.waitFor(async()=>{const links=await definitions.provideDefinition(native,doc.positionAt(from+1) as vscode.Position,token) as vscode.DefinitionLink[];expect(links).toHaveLength(1);const selection=links[0]?.targetSelectionRange;if(!selection)throw Error("Missing exact definition selection range");expect(doc.offsetAt(selection.start)).toBe(edited.indexOf("layer Seam")+6);},{timeout:10000});text=edited;
  }
  expect(doc.getText()).toBe(raw.replace("point in Se=","point in Seam=").replace("Guide,Se]","Guide,Seam]"));
  const host=activeVscodeMultiDocumentHost()!,original=host.completionSemanticSnapshotFor.bind(host);let release!:()=>void,capture!:()=>void;
  const gate=new Promise<void>(r=>{release=r;}),ready=new Promise<void>(r=>{capture=r;});const held=vi.spyOn(host,"completionSemanticSnapshotFor").mockImplementationOnce(async d=>{const snapshot=await original(d);capture();await gate;return snapshot;});
  const pending=complete(text.lastIndexOf("Guide,Seam")+8);await ready;const changed=text.replaceAll("Seam","Shape");doc.setSourceText(changed);emitDocumentChange(doc);release();expect(await pending).toEqual([]);held.mockRestore();
  await vi.waitFor(async()=>{const fresh=rows(await complete(changed.lastIndexOf("Guide,Shape")+8));expect(fresh.map(label)).toEqual(["Shape"]);},{timeout:10000});
  doc.setSourceText(text);doc.version++;emitDocumentChange(doc);await vi.waitFor(async()=>{const fresh=rows(await complete(text.lastIndexOf("Guide,Seam")+8));expect(fresh.map(label).sort()).toEqual(["Se","Seam"].sort());},{timeout:10000});
  let releaseClose!:()=>void,captureClose!:()=>void;const closeGate=new Promise<void>(r=>{releaseClose=r;}),closeReady=new Promise<void>(r=>{captureClose=r;});const heldClose=vi.spyOn(host,"completionSemanticSnapshotFor").mockImplementationOnce(async d=>{const snapshot=await original(d);captureClose();await closeGate;return snapshot;});const closing=complete(text.lastIndexOf("Guide,Seam")+8);await closeReady;
  Object.defineProperty(doc,"isClosed",{value:true,configurable:true});emitDocumentClose(doc);const otherPath=join(folder,"other.nui"),otherText="nui 1\nlayer Other";await writeFile(otherPath,otherText);const other=documentFor(otherPath,`file://${otherPath}`,otherText);other.languageId="nui";mocks.textDocuments=[other];emitDocumentOpen(other);const editor=editorFor(other);mocks.activeTextEditor=editor;emitActiveEditorChange(editor);releaseClose();expect(await closing).toEqual([]);heldClose.mockRestore();expect(other.getText()).toBe(otherText);
 }finally{for(const subscription of context.subscriptions)subscription.dispose();await rm(folder,{recursive:true,force:true});}
},30000);

it.each(["\n","\r\n"])("#3060 registered direct export const Layer gap (%j)",async newline=>{
 const folder=await mkdtemp(join(realpathSync(tmpdir()),"nui-3060-gap-")),path=join(folder,"root.nui");
 const raw=["nui 1","layer Local","module M() {"," layer Local"," export {"," const Mark:point in // keep","   =coordinate(x:1,y:1),"," }","}"].join(newline);
 await writeFile(path,raw);const doc=documentFor(path,`file://${path}`,raw);doc.languageId="nui";const context=setupAuthoredNativeGraph(editorFor(doc),doc);
 try{
  const native=doc as unknown as vscode.TextDocument,provider=mocks.completionRegistrations[0]!.provider as vscode.CompletionItemProvider,definitions=mocks.definitionRegistrations[0]!.provider as vscode.DefinitionProvider,token={isCancellationRequested:false} as vscode.CancellationToken;
  const cursor=raw.indexOf("   =coordinate")+3;
  const item=await vi.waitFor(async()=>{
   const result=await provider.provideCompletionItems(native,doc.positionAt(cursor) as vscode.Position,token,{triggerKind:0} as vscode.CompletionContext);
   const rows=Array.isArray(result)?result:result?.items??[];
   const found=rows.filter(row=>(typeof row.label==="string"?row.label:row.label.label)==="Local");expect(found,JSON.stringify(rows)).toHaveLength(1);return found[0]!;
  },{timeout:10000});
  const range=item.range as vscode.Range;
  expect(doc.offsetAt(range.start)).toBe(cursor);expect(doc.offsetAt(range.end)).toBe(cursor);
  const edited=raw.slice(0,cursor)+String(item.insertText)+raw.slice(cursor);expect(edited).toBe(raw.slice(0,cursor)+"Local"+raw.slice(cursor));
  doc.setSourceText(edited);doc.version++;emitDocumentChange(doc);
  await vi.waitFor(async()=>{const links=await definitions.provideDefinition(native,doc.positionAt(cursor+1) as vscode.Position,token) as vscode.DefinitionLink[];expect(links).toHaveLength(1);const selection=links[0]?.targetSelectionRange;if(!selection)throw Error("Missing exact definition selection range");expect(doc.offsetAt(selection.start)).toBe(edited.lastIndexOf("layer Local")+6);},{timeout:10000});
 }finally{for(const subscription of context.subscriptions)subscription.dispose();await rm(folder,{recursive:true,force:true});}
},30000);
