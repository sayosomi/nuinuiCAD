import { expect,it,vi } from "vitest";
import * as vscode from "vscode";
import { mkdtemp,rm,writeFile } from "node:fs/promises";
import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { disposable,documentFor,editorFor,emitDocumentChange,emitDocumentClose,emitDocumentOpen,emitActiveEditorChange,mocks,setupAuthoredNativeGraph } from "./extensionTestFixture";
import { activeVscodeMultiDocumentHost } from "./multiDocumentHost";

it("#3054 registered providers select exact saved Module descriptions through completion, edit, save, and document replacement",async()=>{
 const folder=await mkdtemp(join(realpathSync(tmpdir()),"nui-3054-host-")),rootPath=join(folder,"root.nui"),libPath=join(folder,"lib.nui"),otherPath=join(folder,"other.nui");
 const library=(tag:string,count:number)=>[
  "nui 1","/// @ja","/// "+tag+" 定義","/// @en","/// "+tag+" definition","export module Panel(",
  " /// @en"," /// "+tag+" value"," value:number,"," /// @en"," /// "+tag+" count"," count:number="+count,") {",
  " const N:number=count"," export {"," /// @en"," /// "+tag+" amount"," Amount:N"," }","}"
 ].join("\n");
 const root=["nui 1",'import "./lib.nui" as lib','import "./other.nui" as other',
  library("Local",5).split("\n").slice(1).join("\n"),
  "instance first = lib::Panel(value: 1, )","instance second = other::Panel(value: 2, )","instance third = Panel(value: 3, )",
  "const A: number = first.Amount","const B: number = second.Amount","const C: number = third.Amount"].join("\n");
 await writeFile(rootPath,root);await writeFile(libPath,library("Saved",3));await writeFile(otherPath,library("Other",9));
 let hover:vscode.HoverProvider|undefined;
 mocks.registerHoverProvider=(_selector,provider)=>{hover=provider;return disposable();};
 const doc=documentFor(rootPath,`file://${rootPath}`,root);doc.languageId="nui";
 const context=setupAuthoredNativeGraph(editorFor(doc),doc);
 try{
  const native=doc as unknown as vscode.TextDocument,host=activeVscodeMultiDocumentHost()!;
  const completion=mocks.completionRegistrations[0]!.provider as vscode.CompletionItemProvider;
  const signature=mocks.signatureHelpRegistrations[0]!.provider as vscode.SignatureHelpProvider;
  const token={isCancellationRequested:false} as vscode.CancellationToken;
  const callAt=(alias:string)=>alias==="local"
   ? doc.getText().indexOf("instance third = Panel(value: 3, ")+"instance third = Panel(value: 3, ".length
   : doc.getText().indexOf(alias+"::Panel(value: ")+(alias+"::Panel(value: 1, ").length;
  const memberAt=(receiver:string)=>doc.getText().indexOf(receiver+".Amount")+receiver.length+2;
  const complete=async(at:number,cancellation=token)=>await completion.provideCompletionItems(native,doc.positionAt(at) as vscode.Position,cancellation,{triggerKind:0} as vscode.CompletionContext);
  const help=async(at:number,cancellation=token)=>await signature.provideSignatureHelp(native,doc.positionAt(at) as vscode.Position,cancellation,undefined as never);
  const hovered=async(at:number,cancellation=token)=>await hover?.provideHover(native,doc.positionAt(at) as vscode.Position,cancellation);
  const items=(result:Awaited<ReturnType<typeof complete>>)=>Array.isArray(result)?result:result?.items??[];
  const verify=async(alias:string,receiver:string,tag:string,count:number,alreadyFilled=false)=>{
   const offset=alreadyFilled?doc.getText().indexOf("count: 7")+7:callAt(alias);
   const sig=await help(offset);
   expect(sig?.signatures[0]?.label).toContain(String(count));
   expect(JSON.stringify(sig?.signatures[0]?.documentation)).toContain(tag+" definition");
   expect(JSON.stringify(sig?.signatures[0]?.parameters[1]?.documentation)).toContain(tag+" count");
   if(alreadyFilled)expect(sig?.activeParameter).toBe(1);
   else{
    const result=items(await complete(offset)),candidate=result.find(item=>item.label==="count");
    expect(result.map(item=>item.label)).not.toContain("value");
    expect(candidate?.insertText).toBe("count: ");
    expect(JSON.stringify(candidate?.documentation)).toContain(tag+" count");
   }
   const at=memberAt(receiver),h=await hovered(at);
   expect(h?.range).toMatchObject({start:doc.positionAt(at-1),end:doc.positionAt(at+5)});
   expect(JSON.stringify(h?.contents)).toContain(tag+" amount");
  };
  await vi.waitFor(async()=>verify("lib","first","Saved",3),{timeout:10000});
  await verify("other","second","Other",9);
  await verify("local","third","Local",5);
  // Opening dirty dependency bytes must not replace the saved public API.
  const dirty=documentFor(libPath,`file://${libPath}`,library("Dirty",8));dirty.languageId="nui";
  Object.defineProperty(dirty,"isDirty",{configurable:true,value:true});
  mocks.textDocuments.push(dirty);emitDocumentOpen(dirty);
  await vi.waitFor(async()=>verify("lib","first","Saved",3),{timeout:10000});
  expect(dirty.getText()).toContain("Dirty definition");
  // A docs-only save keeps definition and parameter identities but updates
  // all three existing presentation paths to the exact new saved bytes.
  const strictBeforeSave=host.languageSemanticSnapshotFor.bind(host),completionBeforeSave=host.completionSemanticSnapshotFor.bind(host);
  let releaseOld!:()=>void,strictCaptured!:()=>void,completionCaptured!:()=>void;
  const oldBarrier=new Promise<void>(resolve=>{releaseOld=resolve;});
  const strictReady=new Promise<void>(resolve=>{strictCaptured=resolve;}),completionReady=new Promise<void>(resolve=>{completionCaptured=resolve;});
  const heldOldStrict=vi.spyOn(host,"languageSemanticSnapshotFor").mockImplementationOnce(async document=>{const result=await strictBeforeSave(document);strictCaptured();await oldBarrier;return result;});
  const heldOldCompletion=vi.spyOn(host,"completionSemanticSnapshotFor").mockImplementationOnce(async document=>{const result=await completionBeforeSave(document);completionCaptured();await oldBarrier;return result;});
  const oldHelp=help(callAt("lib")),oldCompletion=complete(callAt("lib"));
  await Promise.all([strictReady,completionReady]);
  await writeFile(libPath,library("Updated",3));dirty.setSourceText(library("Updated",3));dirty.version++;
  for(const watcher of mocks.savedFileWatchers)watcher.change?.(dirty.uri);
  await vi.waitFor(async()=>verify("lib","first","Updated",3),{timeout:10000});
  releaseOld();
  expect(await oldHelp).toBeUndefined();
  expect(await oldCompletion).toEqual([]);
  heldOldStrict.mockRestore();heldOldCompletion.mockRestore();
  await verify("other","second","Other",9);
  await verify("local","third","Local",5);
  const at=callAt("lib"),candidate=items(await complete(at)).find(item=>item.label==="count")!;
  const range=candidate.range as vscode.Range,raw=doc.getText();
  const edited=raw.slice(0,doc.offsetAt(range.start))+String(candidate.insertText)+"7"+raw.slice(doc.offsetAt(range.end));
  expect(edited).toContain("lib::Panel(value: 1, count: 7)");
  doc.setSourceText(edited);doc.version++;emitDocumentChange(doc);
  await vi.waitFor(async()=>verify("lib","first","Updated",3,true),{timeout:10000});
  const cancelled={isCancellationRequested:true} as vscode.CancellationToken;
  expect(await hovered(memberAt("first"),cancelled)).toBeUndefined();
  expect(await help(at,cancelled)).toBeUndefined();
  expect(await complete(at,cancelled)).toEqual([]);
  const original=host.languageSemanticSnapshotFor.bind(host),originalCompletion=host.completionSemanticSnapshotFor.bind(host);
  let release!:()=>void;const barrier=new Promise<void>(resolve=>{release=resolve;});
  const heldSig=vi.spyOn(host,"languageSemanticSnapshotFor").mockImplementationOnce(async document=>{const value=await original(document);await barrier;return value;});
  const heldCom=vi.spyOn(host,"completionSemanticSnapshotFor").mockImplementationOnce(async document=>{const value=await originalCompletion(document);await barrier;return value;});
  const pendingSig=help(callAt("other")),pendingCom=complete(callAt("other"));
  Object.defineProperty(doc,"isClosed",{configurable:true,value:true});emitDocumentClose(doc);
  const nextText="nui 1\nmodule New(value:number=11) {\n}\ninstance Go = New(value: 1)";
  const nextPath=join(folder,"new.nui");await writeFile(nextPath,nextText);
  const next=documentFor(nextPath,`file://${nextPath}`,nextText);next.languageId="nui";
  mocks.textDocuments=[dirty,next];emitDocumentOpen(next);
  const editor=editorFor(next);mocks.activeTextEditor=editor;emitActiveEditorChange(editor);
  release();
  expect(await pendingSig).toBeUndefined();expect(await pendingCom).toEqual([]);
  heldSig.mockRestore();heldCom.mockRestore();
  expect(await hovered(memberAt("first"))).toBeUndefined();
  const fresh=await signature.provideSignatureHelp(next as unknown as vscode.TextDocument,next.positionAt(nextText.indexOf("value: 1")+7) as vscode.Position,token,undefined as never);
  expect(fresh?.signatures[0]?.label).toContain("New");
  expect(JSON.stringify(fresh?.signatures[0]?.documentation)).not.toContain("Updated");
 }finally{
  for(const subscription of context.subscriptions)subscription.dispose();
  await rm(folder,{recursive:true,force:true});
 }
});
