import { expect,it,vi } from "vitest";
import * as vscode from "vscode";
import { mkdtemp,rm,writeFile } from "node:fs/promises";
import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { documentFor,editorFor,emitDocumentChange,emitDocumentClose,emitDocumentOpen,emitActiveEditorChange,mocks,setupAuthoredNativeGraph } from "./extensionTestFixture";
import { activeVscodeMultiDocumentHost } from "./multiDocumentHost";

it("#3058 registered scalar completion applies a Module input at an unfinished numeric initializer",async()=>{
 const folder=await mkdtemp(join(realpathSync(tmpdir()),"nui-3058-local-")),path=join(folder,"root.nui");
 const raw=["nui 1","const RootCount:number=2","module Pattern(width:number) {","const Local:number=3",'const Caption:string="text"',"const Target:number= ","}","instance One=Pattern(width:4)"].join("\r\n");
 await writeFile(path,raw);const doc=documentFor(path,`file://${path}`,raw);doc.languageId="nui";const context=setupAuthoredNativeGraph(editorFor(doc),doc);
 try{
  const native=doc as unknown as vscode.TextDocument,provider=mocks.completionRegistrations[0]!.provider as vscode.CompletionItemProvider;
  const definitions=mocks.definitionRegistrations[0]!.provider as vscode.DefinitionProvider,token={isCancellationRequested:false} as vscode.CancellationToken;
  const pos=raw.indexOf("const Target:number= ")+"const Target:number= ".length;
  const offered=await provider.provideCompletionItems(native,doc.positionAt(pos) as vscode.Position,token,{triggerKind:0} as vscode.CompletionContext);
  const rows=Array.isArray(offered)?offered:offered?.items??[];expect(rows.map(row=>row.label)).toEqual(expect.arrayContaining(["Local","width"]));
  expect(rows.map(row=>row.label)).not.toContain("RootCount");expect(rows.map(row=>row.label)).not.toContain("Target");expect(rows.map(row=>row.label)).not.toContain("Caption");
  const item=rows.find(row=>row.label==="width")!,range=item.range as vscode.Range;
  const edited=raw.slice(0,doc.offsetAt(range.start))+String(item.insertText)+raw.slice(doc.offsetAt(range.end));
  expect(edited).toEqual(raw.slice(0,pos)+"width"+raw.slice(pos));doc.setSourceText(edited);doc.version++;emitDocumentChange(doc);
  await vi.waitFor(async()=>{const links=await definitions.provideDefinition(native,doc.positionAt(pos+2) as vscode.Position,token) as vscode.DefinitionLink[];const decl=edited.indexOf("width:number");expect(links?.[0]?.targetSelectionRange).toMatchObject({start:doc.positionAt(decl),end:doc.positionAt(decl+5)});},{timeout:10000});
  const mid=await provider.provideCompletionItems(native,doc.positionAt(pos+2) as vscode.Position,token,{triggerKind:0} as vscode.CompletionContext);
  const midRows=Array.isArray(mid)?mid:mid?.items??[],midItem=midRows.find(row=>row.label==="width")!,midRange=midItem.range as vscode.Range;
  expect(doc.offsetAt(midRange.start)).toBe(pos);expect(doc.offsetAt(midRange.end)).toBe(pos+5);expect(edited.slice(0,pos)+String(midItem.insertText)+edited.slice(pos+5)).toBe(edited);
  const cancelled={isCancellationRequested:true} as vscode.CancellationToken;
  expect(await provider.provideCompletionItems(native,doc.positionAt(pos+2) as vscode.Position,cancelled,{triggerKind:0} as vscode.CompletionContext)).toEqual([]);
  expect(doc.getText()).toBe(edited);
 }finally{for(const subscription of context.subscriptions)subscription.dispose();await rm(folder,{recursive:true,force:true});}
},20000);

it("#3058 registered scalar completion rejects held stale graph, edit and document replacement",async()=>{
 const folder=await mkdtemp(join(realpathSync(tmpdir()),"nui-3058-graph-")),path=join(folder,"root.nui"),libPath=join(folder,"lib.nui");
 const lib=(value:number,extra=false)=>["nui 1","export module Seed() {",`const N:number=${value}`,...(extra?["const Extra:number=7","export {N,Extra}"]:["export {N}"]),"}"].join("\n");
 const raw=["nui 1",'import "./lib.nui" as lib',"instance A=lib::Seed()","const Count:number=A.N",'const Name:string="hi"',"const Result:number=Count // retain"].join("\n");
 await writeFile(path,raw);await writeFile(libPath,lib(2));const doc=documentFor(path,`file://${path}`,raw);doc.languageId="nui";const context=setupAuthoredNativeGraph(editorFor(doc),doc);
 try{
  const host=activeVscodeMultiDocumentHost()!,native=doc as unknown as vscode.TextDocument,provider=mocks.completionRegistrations[0]!.provider as vscode.CompletionItemProvider,token={isCancellationRequested:false} as vscode.CancellationToken;
  const complete=async(at:number)=>await provider.provideCompletionItems(native,doc.positionAt(at) as vscode.Position,token,{triggerKind:0} as vscode.CompletionContext);
  const rows=(r:Awaited<ReturnType<typeof complete>>)=>Array.isArray(r)?r:r?.items??[],at=raw.lastIndexOf("Count")+2;
  const verify=async()=>{const result=rows(await complete(at));expect(result.map(item=>item.label)).toContain("Count");expect(result.map(item=>item.label)).not.toContain("Name");};
  await vi.waitFor(verify,{timeout:10000});
  const original=host.completionSemanticSnapshotFor.bind(host);let release!:()=>void,captured!:()=>void;const gate=new Promise<void>(r=>{release=r;}),ready=new Promise<void>(r=>{captured=r;});
  const held=vi.spyOn(host,"completionSemanticSnapshotFor").mockImplementationOnce(async document=>{const snapshot=await original(document);captured();await gate;return snapshot;});
  const pending=complete(at);await ready;await writeFile(libPath,lib(5,true));
  const dependency=documentFor(libPath,`file://${libPath}`,lib(5,true));dependency.languageId="nui";
  for(const watcher of mocks.savedFileWatchers)watcher.change?.(dependency.uri);
  await vi.waitFor(async()=>{await verify();const fresh=rows(await complete(at));expect(fresh.map(item=>item.label)).toContain("A::Extra");},{timeout:10000});release();expect(await pending).toEqual([]);held.mockRestore();
  const modified=raw.replace("const Count:number","const Renamed:number").replace("=Count //","=Renamed //");
  doc.setSourceText(modified);doc.version++;emitDocumentChange(doc);
  await vi.waitFor(async()=>{const fresh=rows(await complete(modified.lastIndexOf("Renamed")+2));expect(fresh.map(item=>item.label)).toContain("Renamed");expect(fresh.map(item=>item.label)).not.toContain("Count");},{timeout:10000});
  let releaseClose!:()=>void,capturedClose!:()=>void;
  const closeGate=new Promise<void>(r=>{releaseClose=r;}),closeReady=new Promise<void>(r=>{capturedClose=r;});
  const oldClose=vi.spyOn(host,"completionSemanticSnapshotFor").mockImplementationOnce(async document=>{const snapshot=await original(document);capturedClose();await closeGate;return snapshot;});
  const pendingClosed=complete(modified.lastIndexOf("Renamed")+2);await closeReady;
  Object.defineProperty(doc,"isClosed",{value:true,configurable:true});emitDocumentClose(doc);
  const nextPath=join(folder,"next.nui"),nextText="nui 1\nconst New:number=2\nconst Result:number=New";await writeFile(nextPath,nextText);
  const next=documentFor(nextPath,`file://${nextPath}`,nextText);next.languageId="nui";mocks.textDocuments=[next];emitDocumentOpen(next);const editor=editorFor(next);mocks.activeTextEditor=editor;emitActiveEditorChange(editor);
  releaseClose();expect(await pendingClosed).toEqual([]);oldClose.mockRestore();expect(next.getText()).toBe(nextText);
 }finally{for(const subscription of context.subscriptions)subscription.dispose();await rm(folder,{recursive:true,force:true});}
},30000);

it("#3058 registered optional scalar insertion preserves exact token and nested required argument compatibility",async()=>{
 const folder=await mkdtemp(join(realpathSync(tmpdir()),"nui-3058-optional-")),path=join(folder,"root.nui");
 const raw=["nui 1","const Maybe:number?=none","const MaybeText:string?=none","const Other:number=2","const Target:number?=Other","const Compare:boolean=(Maybe??Other)>0","module M(width:number?) {","const Local:number=2",'text T=label(text:"${round(Local)}",anchor:none,size:1)',"}","instance I=M(width:round(Other))","instance J=M(width:(Maybe))"].join("\r\n");
 await writeFile(path,raw);const doc=documentFor(path,`file://${path}`,raw);doc.languageId="nui";const context=setupAuthoredNativeGraph(editorFor(doc),doc);
 try{
  const native=doc as unknown as vscode.TextDocument,provider=mocks.completionRegistrations[0]!.provider as vscode.CompletionItemProvider;
  const definitions=mocks.definitionRegistrations[0]!.provider as vscode.DefinitionProvider,token={isCancellationRequested:false} as vscode.CancellationToken;
  const complete=async(pos:number)=>{const result=await provider.provideCompletionItems(native,doc.positionAt(pos) as vscode.Position,token,{triggerKind:0} as vscode.CompletionContext);return Array.isArray(result)?result:result?.items??[];};
  const pos=raw.indexOf("Other",raw.indexOf("const Target"));
  const rows=await complete(pos+2),item=rows.find(row=>row.label==="Maybe")!;
  expect(item).toBeDefined();const range=item.range as vscode.Range;
  expect(doc.offsetAt(range.start)).toBe(pos);expect(doc.offsetAt(range.end)).toBe(pos+5);
  const nested=await complete(raw.indexOf("round(Local)")+8);
  expect(nested.map(row=>row.label)).toContain("Local");expect(nested.map(row=>row.label)).not.toContain("width");
  const argStart=raw.indexOf("Other",raw.indexOf("instance I="));
  const argRows=await complete(argStart+2),argItem=argRows.find(row=>row.label==="Other")!;
  expect(argItem).toBeDefined();expect(argRows.map(row=>row.label)).not.toContain("Maybe");
  const argRange=argItem.range as vscode.Range;expect(doc.offsetAt(argRange.start)).toBe(argStart);expect(doc.offsetAt(argRange.end)).toBe(argStart+5);
  expect(raw.slice(0,argStart)+String(argItem.insertText)+raw.slice(argStart+5)).toBe(raw);
  const compareStart=raw.indexOf("Maybe",raw.indexOf("const Compare:"));
  const compareRows=await complete(compareStart+2);expect(compareRows.map(row=>row.label)).toContain("Maybe");expect(compareRows.map(row=>row.label)).not.toContain("MaybeText");expect(compareRows.map(row=>row.label)).not.toContain("Other");
  const groupedStart=raw.indexOf("Maybe",raw.indexOf("instance J="));
  const groupedRows=await complete(groupedStart+2),groupedItem=groupedRows.find(row=>row.label==="Maybe")!;
  expect(groupedItem).toBeDefined();const groupedRange=groupedItem.range as vscode.Range;
  expect(doc.offsetAt(groupedRange.start)).toBe(groupedStart);expect(doc.offsetAt(groupedRange.end)).toBe(groupedStart+5);
  const edited=raw.slice(0,pos)+String(item.insertText)+raw.slice(pos+5);
  expect(edited).toBe(raw.slice(0,pos)+"Maybe"+raw.slice(pos+5));doc.setSourceText(edited);doc.version++;emitDocumentChange(doc);
  await vi.waitFor(async()=>{const links=await definitions.provideDefinition(native,doc.positionAt(pos+2) as vscode.Position,token) as vscode.DefinitionLink[];const decl=edited.indexOf("Maybe");expect(links?.[0]?.targetSelectionRange).toMatchObject({start:doc.positionAt(decl),end:doc.positionAt(decl+5)});},{timeout:10000});
 }finally{for(const subscription of context.subscriptions)subscription.dispose();await rm(folder,{recursive:true,force:true});}
},20000);
