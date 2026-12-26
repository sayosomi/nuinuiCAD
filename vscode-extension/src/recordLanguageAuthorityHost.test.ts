import { expect,it,vi } from "vitest";
import * as vscode from "vscode";
import { mkdtemp,rm,writeFile } from "node:fs/promises";
import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { disposable,documentFor,editorFor,emitDocumentChange,emitDocumentClose,emitDocumentOpen,emitActiveEditorChange,mocks,setupAuthoredNativeGraph } from "./extensionTestFixture";
import { activeVscodeMultiDocumentHost } from "./multiDocumentHost";

it("#3056 registered completion writes an exact Record field and Hover honors current saved definition",async()=>{
 const folder=await mkdtemp(join(realpathSync(tmpdir()),"nui-3056-host-")),rootPath=join(folder,"root.nui"),libPath=join(folder,"lib.nui");
 const computed=["nui 1","export record Seam(wide:number) {","const notch:number=self.wide+1","}"].join("\n"),ordinary="nui 1\nexport record Seam(wide:number,notch:number=9)";
 const initial=["nui 1",'import "./lib.nui" as lib',"record Seam(wide:number,notch:number=3)","const A:lib::Seam=lib::Seam(wide:7)","const B:Seam=Seam(wide:4)","const result:number=A.wide // keep 🧵", "const ordinary:number=B.notch"].join("\r\n");
 await writeFile(rootPath,initial);await writeFile(libPath,computed);
 let hover:vscode.HoverProvider|undefined;mocks.registerHoverProvider=(_selector,provider)=>{hover=provider;return disposable();};
 const doc=documentFor(rootPath,`file://${rootPath}`,initial);doc.languageId="nui";
 const context=setupAuthoredNativeGraph(editorFor(doc),doc);
 try{
  const native=doc as unknown as vscode.TextDocument,host=activeVscodeMultiDocumentHost()!;
  const provider=mocks.completionRegistrations[0]!.provider as vscode.CompletionItemProvider;
  const token={isCancellationRequested:false} as vscode.CancellationToken;
  const complete=async(at:number,cancellation=token)=>await provider.provideCompletionItems(native,doc.positionAt(at) as vscode.Position,cancellation,{triggerKind:0} as vscode.CompletionContext);
  const hovered=async(at:number,cancellation=token)=>await hover?.provideHover(native,doc.positionAt(at) as vscode.Position,cancellation);
  const items=(rows:Awaited<ReturnType<typeof complete>>)=>Array.isArray(rows)?rows:rows?.items??[];
  const at=initial.indexOf("A.wide")+2;
  const candidate=await vi.waitFor(async()=>{const row=items(await complete(at)).find(item=>item.label==="notch");expect(row).toBeDefined();return row!;},{timeout:10000});
  const range=candidate.range as vscode.Range,source=doc.getText();
  const edited=source.slice(0,doc.offsetAt(range.start))+String(candidate.insertText)+source.slice(doc.offsetAt(range.end));
  expect(edited).toBe(initial.replace("A.wide //","A.notch //"));
  doc.setSourceText(edited);doc.version++;emitDocumentChange(doc);
  const use=edited.indexOf("A.notch")+2,other=edited.indexOf("B.notch")+2;
  const verifyComputed=async()=>{
    const result=await hovered(use+1);expect(JSON.stringify(result?.contents)).toContain("Read-only computed field.");
    expect(result?.range).toMatchObject({start:doc.positionAt(use),end:doc.positionAt(use+5)});
    expect(await hovered(other+1)).toBeUndefined();
  };
  await vi.waitFor(verifyComputed,{timeout:10000});
  // Dirty open dependency must not supersede saved declaration identity.
  const dirty=documentFor(libPath,`file://${libPath}`,ordinary);dirty.languageId="nui";
  Object.defineProperty(dirty,"isDirty",{configurable:true,value:true});mocks.textDocuments.push(dirty);emitDocumentOpen(dirty);
  await vi.waitFor(verifyComputed,{timeout:10000});
  const oldCompletion=host.completionSemanticSnapshotFor.bind(host);
  let release!:()=>void,captured!:()=>void;const barrier=new Promise<void>(resolve=>{release=resolve;}),ready=new Promise<void>(resolve=>{captured=resolve;});
  const held=vi.spyOn(host,"completionSemanticSnapshotFor").mockImplementationOnce(async document=>{const snapshot=await oldCompletion(document);captured();await barrier;return snapshot;});
  const pending=complete(use+2);await ready;
  await writeFile(libPath,ordinary);dirty.version++;
  for(const watcher of mocks.savedFileWatchers)watcher.change?.(dirty.uri);
  await vi.waitFor(async()=>{
    const fresh=items(await complete(use+2));expect(fresh.map(row=>row.label)).toContain("notch");
    expect(await hovered(use+1)).toBeUndefined();
  },{timeout:10000});
  release();expect(await pending).toEqual([]);held.mockRestore();
  const cancelled={isCancellationRequested:true} as vscode.CancellationToken;
  expect(await complete(use+2,cancelled)).toEqual([]);expect(await hovered(use+1,cancelled)).toBeUndefined();
  expect(doc.getText()).toBe(edited);
  Object.defineProperty(doc,"isClosed",{value:true,configurable:true});emitDocumentClose(doc);
  const nextPath=join(folder,"next.nui"),nextText="nui 1\nrecord New(x:number)\nconst N:New=New(x:4)\nconst result:number=N.x";
  await writeFile(nextPath,nextText);const next=documentFor(nextPath,`file://${nextPath}`,nextText);next.languageId="nui";
  mocks.textDocuments=[dirty,next];emitDocumentOpen(next);const editor=editorFor(next);mocks.activeTextEditor=editor;emitActiveEditorChange(editor);
  expect(await hovered(use+1)).toBeUndefined();
 }finally{for(const subscription of context.subscriptions)subscription.dispose();await rm(folder,{recursive:true,force:true});}
},30000);

it("#3056 registered local Record completion supports unfinished input",async()=>{
 const folder=await mkdtemp(join(realpathSync(tmpdir()),"nui-3056-local-")),path=join(folder,"root.nui");
 const raw=["nui 1","record Seam(wide:number) {","const notch:number=self.wide+1","}","const A:Seam=Seam(wide:7)","const R:number=A.no"].join("\n");
 await writeFile(path,raw);let hover:vscode.HoverProvider|undefined;mocks.registerHoverProvider=(_selector,provider)=>{hover=provider;return disposable();};
 const doc=documentFor(path,`file://${path}`,raw);doc.languageId="nui";const context=setupAuthoredNativeGraph(editorFor(doc),doc);
 try{
  const native=doc as unknown as vscode.TextDocument,provider=mocks.completionRegistrations[0]!.provider as vscode.CompletionItemProvider,token={isCancellationRequested:false} as vscode.CancellationToken;
  const offered=await provider.provideCompletionItems(native,doc.positionAt(raw.length) as vscode.Position,token,{triggerKind:0} as vscode.CompletionContext);
  const item=(Array.isArray(offered)?offered:offered?.items??[]).find(row=>row.label==="notch");expect(item).toBeDefined();
  const range=item!.range as vscode.Range,changed=raw.slice(0,doc.offsetAt(range.start))+String(item!.insertText)+raw.slice(doc.offsetAt(range.end));
  expect(changed).toBe(raw.replace("A.no","A.notch"));doc.setSourceText(changed);doc.version++;emitDocumentChange(doc);
  await vi.waitFor(async()=>{const result=await hover?.provideHover(native,doc.positionAt(changed.lastIndexOf("notch")+2) as vscode.Position,token);expect(JSON.stringify(result?.contents)).toContain("Read-only computed field.");},{timeout:10000});
  expect(doc.getText()).toBe(changed);
 }finally{for(const subscription of context.subscriptions)subscription.dispose();await rm(folder,{recursive:true,force:true});}
},20000);

it("#3056 registered Unicode Record completion excludes the supplied sibling",async()=>{
 const folder=await mkdtemp(join(realpathSync(tmpdir()),"nui-3056-unicode-")),path=join(folder,"root.nui");
 const raw=["nui 1","record Fit(幅:number,gap:number=1)","module Read(input:Fit) {","const Local:Fit=Fit(幅:2,gap:3)","}","const Copy:Fit=Fit(gap:3,幅:2)","instance I=Read(input:Fit(幅:2,gap:3))"].join("\n");
 await writeFile(path,raw);const doc=documentFor(path,`file://${path}`,raw);doc.languageId="nui";const context=setupAuthoredNativeGraph(editorFor(doc),doc);
 try{
  const provider=mocks.completionRegistrations[0]!.provider as vscode.CompletionItemProvider,native=doc as unknown as vscode.TextDocument,token={isCancellationRequested:false} as vscode.CancellationToken;
  for(const marker of ["const Local:Fit=Fit(幅:2,","const Copy:Fit=Fit(","instance I=Read(input:Fit(幅:2,"]){
   const position=raw.indexOf(marker)+marker.length;
   const candidate=await vi.waitFor(async()=>{
    const result=await provider.provideCompletionItems(native,doc.positionAt(position) as vscode.Position,token,{triggerKind:0} as vscode.CompletionContext);
    const rows=Array.isArray(result)?result:result?.items??[];
    expect(rows.map(row=>row.label)).toEqual(["gap"]);return rows[0]!;
   });
   const range=candidate.range as vscode.Range;
   expect(raw.slice(0,doc.offsetAt(range.start))+String(candidate.insertText)+raw.slice(doc.offsetAt(range.end))).toBe(raw);
  }
  expect(doc.getText()).toBe(raw);
 }finally{for(const subscription of context.subscriptions)subscription.dispose();await rm(folder,{recursive:true,force:true});}
},30000);

it.each(["ga","ga: 3 + 4"] as const)("#3056 registered unfinished nested Record label (%s) retains the bound nominal owner",async label=>{
 const folder=await mkdtemp(join(realpathSync(tmpdir()),"nui-3056-partial-")),path=join(folder,"root.nui");
 const raw=["nui 1","record Fit(幅:number,gap:number=1)","module Read(input:Fit) {","}",`instance I=Read(input:Fit(  幅:  2 ,  ${label}))`].join("\n");
 await writeFile(path,raw);const doc=documentFor(path,`file://${path}`,raw);doc.languageId="nui";const context=setupAuthoredNativeGraph(editorFor(doc),doc);
 try{
  const provider=mocks.completionRegistrations[0]!.provider as vscode.CompletionItemProvider,token={isCancellationRequested:false} as vscode.CancellationToken,native=doc as unknown as vscode.TextDocument;
  const pos=raw.lastIndexOf("ga")+2;
  const candidate=await vi.waitFor(async()=>{
   const rows=await provider.provideCompletionItems(native,doc.positionAt(pos) as vscode.Position,token,{triggerKind:0} as vscode.CompletionContext);
   const items=Array.isArray(rows)?rows:rows?.items??[];
   expect(items.map(row=>row.label)).toEqual(["gap"]);return items[0]!;
  });
  const range=candidate.range as vscode.Range;
  expect(raw.slice(0,doc.offsetAt(range.start))+String(candidate.insertText)+raw.slice(doc.offsetAt(range.end))).toBe(raw.slice(0,pos-2)+(label==="ga"?"gap: ":"gap: 3 + 4")+raw.slice(pos-2+label.length));
  expect(doc.getText()).toBe(raw);
 }finally{for(const subscription of context.subscriptions)subscription.dispose();await rm(folder,{recursive:true,force:true});}
},30000);

it("#3056 registered incomplete saved Record constructor stays on the imported type",async()=>{
 const folder=await mkdtemp(join(realpathSync(tmpdir()),"nui-3056-saved-partial-")),path=join(folder,"root.nui"),libPath=join(folder,"lib.nui");
 const lib=["nui 1","export record Fit(幅:number,gap:number=1)","export module Read(input:Fit) {","}"].join("\n");
 const raw=["nui 1",'import "./lib.nui" as lib',"record Fit(幅:number,gap:number=1,unrelated:number=0)","instance I=lib::Read(input:lib::Fit(幅:2, ga: 3 + 4))"].join("\n");
 await writeFile(path,raw);await writeFile(libPath,lib);const doc=documentFor(path,`file://${path}`,raw);doc.languageId="nui";const context=setupAuthoredNativeGraph(editorFor(doc),doc);
 try{
  const provider=mocks.completionRegistrations[0]!.provider as vscode.CompletionItemProvider,native=doc as unknown as vscode.TextDocument,token={isCancellationRequested:false} as vscode.CancellationToken;
  const pos=raw.lastIndexOf("ga")+2;
  const result=await vi.waitFor(async()=>{
   const rows=await provider.provideCompletionItems(native,doc.positionAt(pos) as vscode.Position,token,{triggerKind:0} as vscode.CompletionContext);
   const items=Array.isArray(rows)?rows:rows?.items??[];expect(items.map(row=>row.label)).toEqual(["gap"]);return items[0]!;
  });
  const range=result.range as vscode.Range;
  expect(raw.slice(0,doc.offsetAt(range.start))+String(result.insertText)+raw.slice(doc.offsetAt(range.end))).toBe(raw.slice(0,pos-2)+"gap"+raw.slice(pos));
 }finally{for(const subscription of context.subscriptions)subscription.dispose();await rm(folder,{recursive:true,force:true});}
},30000);
