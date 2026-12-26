import {expect,it,vi} from "vitest";
import * as vscode from "vscode";
import {mkdtemp,rm,writeFile} from "node:fs/promises";
import {realpathSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {documentFor,editorFor,emitDocumentChange,emitDocumentClose,emitDocumentOpen,emitActiveEditorChange,mocks,setupAuthoredNativeGraph} from "./extensionTestFixture";
import {activeVscodeMultiDocumentHost} from "./multiDocumentHost";

it.each(["\n","\r\n"])("#3061 registered definition and typed Style read use exact ranges and current source (%j)",async newline=>{
 const folder=await mkdtemp(join(realpathSync(tmpdir()),"nui-3061-")),path=join(folder,"root.nui");
 const raw=["nui 1","// 🧵","style Ink {"," color: accent,"," width: 2px, // keep"," fill: none,","}","line Edge[Ink]=segment(start:(0,0),end:(10,0))","const Result:string?=Edge#style#fill // keep"].join(newline);
 await writeFile(path,raw);const doc=documentFor(path,`file://${path}`,raw);doc.languageId="nui";const context=setupAuthoredNativeGraph(editorFor(doc),doc);
 try{
  const native=doc as unknown as vscode.TextDocument,provider=mocks.completionRegistrations[0]!.provider as vscode.CompletionItemProvider,token={isCancellationRequested:false} as vscode.CancellationToken;
  const complete=async(at:number)=>await provider.provideCompletionItems(native,doc.positionAt(at) as vscode.Position,token,{triggerKind:0} as vscode.CompletionContext);
  const rows=(r:Awaited<ReturnType<typeof complete>>)=>Array.isArray(r)?r:r?.items??[];
  for(const [name,from,expected] of [["width",raw.indexOf("width:"),["width","lineType","fillOpacity","background"]],["fill",raw.lastIndexOf("#fill")+1,["fill"]]] as const){
   let result:ReturnType<typeof rows>=[];await vi.waitFor(async()=>{result=rows(await complete(from+1));expect(result.map(row=>row.label)).toEqual(expected);},{timeout:10000});const item=result.find(row=>row.label===name)!,range=item.range as vscode.Range;expect(doc.offsetAt(range.start)).toBe(from);expect(doc.offsetAt(range.end)).toBe(from+name.length);const edited=raw.slice(0,from)+String(item.insertText)+raw.slice(from+name.length);expect(edited).toBe(raw);
  }
  const host=activeVscodeMultiDocumentHost()!,original=host.completionSemanticSnapshotFor.bind(host);let release!:()=>void,capture!:()=>void;const gate=new Promise<void>(r=>{release=r;}),ready=new Promise<void>(r=>{capture=r;});const held=vi.spyOn(host,"completionSemanticSnapshotFor").mockImplementationOnce(async d=>{const snapshot=await original(d);capture();await gate;return snapshot;});
  const at=raw.lastIndexOf("#fill")+2,pending=complete(at);await ready;const changed=raw.replace("Result:string?=Edge#style#fill","Result:string=Edge#style#color");doc.setSourceText(changed);emitDocumentChange(doc);release();expect(await pending).toEqual([]);held.mockRestore();
  await vi.waitFor(async()=>{const fresh=rows(await complete(changed.lastIndexOf("#color")+2));expect(fresh.map(row=>row.label)).toEqual(["color"]);},{timeout:10000});
  let releaseClose!:()=>void,captureClose!:()=>void;const closeGate=new Promise<void>(r=>{releaseClose=r;}),closeReady=new Promise<void>(r=>{captureClose=r;});const heldClose=vi.spyOn(host,"completionSemanticSnapshotFor").mockImplementationOnce(async d=>{const snapshot=await original(d);captureClose();await closeGate;return snapshot;});const closing=complete(changed.lastIndexOf("#color")+2);await closeReady;
  Object.defineProperty(doc,"isClosed",{value:true,configurable:true});emitDocumentClose(doc);const otherPath=join(folder,"other.nui"),otherText="nui 1\npoint X=coordinate(x:0,y:0)";await writeFile(otherPath,otherText);const other=documentFor(otherPath,`file://${otherPath}`,otherText);other.languageId="nui";mocks.textDocuments=[other];emitDocumentOpen(other);const editor=editorFor(other);mocks.activeTextEditor=editor;emitActiveEditorChange(editor);releaseClose();expect(await closing).toEqual([]);heldClose.mockRestore();expect(other.getText()).toBe(otherText);
 }finally{for(const subscription of context.subscriptions)subscription.dispose();await rm(folder,{recursive:true,force:true});}
},30000);

it.each(["\n","\r\n"])("#3061 registered no-space value and dependent paint preserve source (%j)",async newline=>{
 const folder=await mkdtemp(join(realpathSync(tmpdir()),"nui-3061-paint-")),path=join(folder,"root.nui");
 const raw=["nui 1","style Base {"," color:accent, // keep","}","line Edge[Base]=segment(start:(0,0),end:(10,0))","style Ink {"," fill:Edge#style#fill, // keep","}","point P[Ink]=coordinate(x:0,y:0)"].join(newline);
 await writeFile(path,raw);const doc=documentFor(path,`file://${path}`,raw);doc.languageId="nui";const context=setupAuthoredNativeGraph(editorFor(doc),doc);
 try{
  const native=doc as unknown as vscode.TextDocument,provider=mocks.completionRegistrations[0]!.provider as vscode.CompletionItemProvider,token={isCancellationRequested:false} as vscode.CancellationToken;
  for(const [start,old,replacement] of [[raw.indexOf("color:")+6,"accent","muted"],[raw.indexOf("#fill")+1,"fill","color"]] as const){
   const item=await vi.waitFor(async()=>{
    const result=await provider.provideCompletionItems(native,doc.positionAt(start) as vscode.Position,token,{triggerKind:0} as vscode.CompletionContext);
    const rows=Array.isArray(result)?result:result?.items??[];const found=rows.find(row=>(typeof row.label==="string"?row.label:row.label.label)===replacement);expect(found,JSON.stringify(rows)).toBeDefined();return found!;
   },{timeout:10000});
   const range=item.range as vscode.Range;expect(doc.offsetAt(range.start)).toBe(start);expect(doc.offsetAt(range.end)).toBe(start+old.length);
   const edited=raw.slice(0,start)+String(item.insertText)+raw.slice(start+old.length);expect(edited).toBe(raw.slice(0,start)+replacement+raw.slice(start+old.length));
  }
 }finally{for(const subscription of context.subscriptions)subscription.dispose();await rm(folder,{recursive:true,force:true});}
},30000);
