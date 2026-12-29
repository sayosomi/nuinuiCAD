import { expect,it,vi } from "vitest";
import * as vscode from "vscode";
import { mkdtemp,rm,writeFile } from "node:fs/promises";
import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { documentFor,editorFor,emitDocumentChange,emitDocumentClose,emitDocumentOpen,emitActiveEditorChange,mocks,setupAuthoredNativeGraph } from "./extensionTestFixture";
import { activeVscodeMultiDocumentHost } from "./multiDocumentHost";

it.each(["\n","\r\n"])("#3059 registered part Style completion preserves text, identity and stale-document guards (newline=%j)",async newline=>{
 const folder=await mkdtemp(join(realpathSync(tmpdir()),"nui-3059-")),path=join(folder,"root.nui");
 const raw=["nui 1","style Ink {"," width:1px,","}","namespace Shape {","style Ink {"," width:2px,","}","line L=segment(start:(0,0),end:(10,0))","extract E(source:L,parts:[Part[In]:start..end]) // keep", "}"].join(newline);
 await writeFile(path,raw);const doc=documentFor(path,`file://${path}`,raw);doc.languageId="nui";const context=setupAuthoredNativeGraph(editorFor(doc),doc);
 try{
  const native=doc as unknown as vscode.TextDocument,provider=mocks.completionRegistrations[0]!.provider as vscode.CompletionItemProvider,definitions=mocks.definitionRegistrations[0]!.provider as vscode.DefinitionProvider,token={isCancellationRequested:false} as vscode.CancellationToken;
  const complete=async(at:number)=>await provider.provideCompletionItems(native,doc.positionAt(at) as vscode.Position,token,{triggerKind:0} as vscode.CompletionContext);
  const label=(row:vscode.CompletionItem)=>typeof row.label==="string"?row.label:row.label.label;
  const rows=(r:Awaited<ReturnType<typeof complete>>)=>Array.isArray(r)?r:r?.items??[];
  const from=raw.lastIndexOf("[In")+1;let offered:ReturnType<typeof rows>=[];await vi.waitFor(async()=>{offered=rows(await complete(from+2));expect(offered.filter(row=>label(row)==="Ink"),JSON.stringify(offered)).toHaveLength(1);},{timeout:10000});const item=offered.find(row=>label(row)==="Ink")!;
  expect(offered.filter(row=>label(row)==="Ink")).toHaveLength(1);expect(item).toBeDefined();
  const range=item.range as vscode.Range;expect(doc.offsetAt(range.start)).toBe(from);expect(doc.offsetAt(range.end)).toBe(from+2);
  const edited=raw.slice(0,from)+String(item.insertText)+raw.slice(from+2);expect(edited).toBe(raw.replace("Part[In]","Part[Ink]"));
  doc.setSourceText(edited);doc.version++;emitDocumentChange(doc);
  await vi.waitFor(async()=>{const links=await definitions.provideDefinition(native,doc.positionAt(from+1) as vscode.Position,token) as vscode.DefinitionLink[];expect(links).toHaveLength(1);const selection=links[0]?.targetSelectionRange;if(!selection)throw Error("Missing exact definition selection range");expect(doc.offsetAt(selection.start)).toBe(edited.lastIndexOf("style Ink")+6);},{timeout:10000});
  const host=activeVscodeMultiDocumentHost()!,original=host.completionSemanticSnapshotFor.bind(host);let release!:()=>void,capture!:()=>void;
  const gate=new Promise<void>(r=>{release=r;}),ready=new Promise<void>(r=>{capture=r;});
  const held=vi.spyOn(host,"completionSemanticSnapshotFor").mockImplementationOnce(async d=>{const snapshot=await original(d);capture();await gate;return snapshot;});
  const pending=complete(from+1);await ready;
  const changed=edited.replace("style Ink {"+newline+" width:2px,","style Seam {"+newline+" width:2px,").replace("Part[Ink]","Part[Seam]");
  doc.setSourceText(changed);emitDocumentChange(doc); // same version, changed fingerprint
  release();expect(await pending).toEqual([]);held.mockRestore();
  await vi.waitFor(async()=>{const fresh=rows(await complete(changed.lastIndexOf("[Seam")+3));expect(fresh.map(label)).toContain("Seam");},{timeout:10000});
  let releaseClose!:()=>void,captureClose!:()=>void;const closeGate=new Promise<void>(r=>{releaseClose=r;}),closeReady=new Promise<void>(r=>{captureClose=r;});const heldClose=vi.spyOn(host,"completionSemanticSnapshotFor").mockImplementationOnce(async d=>{const snapshot=await original(d);captureClose();await closeGate;return snapshot;});
  const closing=complete(changed.lastIndexOf("[Seam")+2);await closeReady;
  Object.defineProperty(doc,"isClosed",{value:true,configurable:true});emitDocumentClose(doc);
  const otherPath=join(folder,"other.nui"),otherText="nui 1\npoint X=coordinate(x:0,y:0)";await writeFile(otherPath,otherText);const other=documentFor(otherPath,`file://${otherPath}`,otherText);other.languageId="nui";mocks.textDocuments=[other];emitDocumentOpen(other);const editor=editorFor(other);mocks.activeTextEditor=editor;emitActiveEditorChange(editor);
  releaseClose();expect(await closing).toEqual([]);heldClose.mockRestore();expect(other.getText()).toBe(otherText);
 }finally{for(const subscription of context.subscriptions)subscription.dispose();await rm(folder,{recursive:true,force:true});}
},30000);

it.each(["\n","\r\n"])("#3059 registered blank part selector completion preserves comments and physical lines (newline=%j)",async newline=>{
 const folder=await mkdtemp(join(realpathSync(tmpdir()),"nui-3059-gap-")),path=join(folder,"root.nui");
 const raw=["nui 1","style Guide {"," width:1px,","}","style Ink {"," width:2px,","}","line L=segment(start:(0,0),end:(10,0))","extract E(source:L,parts:[Part[Guide, // keep","  ","]:start..end])"].join(newline);
 await writeFile(path,raw);const doc=documentFor(path,`file://${path}`,raw);doc.languageId="nui";const context=setupAuthoredNativeGraph(editorFor(doc),doc);
 try{
  const native=doc as unknown as vscode.TextDocument,provider=mocks.completionRegistrations[0]!.provider as vscode.CompletionItemProvider,definitions=mocks.definitionRegistrations[0]!.provider as vscode.DefinitionProvider,token={isCancellationRequested:false} as vscode.CancellationToken;
  const cursor=raw.indexOf("  "+newline+"]:start..end")+2;
  const item=await vi.waitFor(async()=>{
    const result=await provider.provideCompletionItems(native,doc.positionAt(cursor) as vscode.Position,token,{triggerKind:0} as vscode.CompletionContext);
    const rows=Array.isArray(result)?result:result?.items??[];
    const found=rows.find(row=>(typeof row.label==="string"?row.label:row.label.label)==="Ink");expect(found,JSON.stringify(rows)).toBeDefined();return found!;
  },{timeout:10000});
  const range=item.range as vscode.Range;
  expect(doc.offsetAt(range.start)).toBe(cursor);expect(doc.offsetAt(range.end)).toBe(cursor);
  const edited=raw.slice(0,cursor)+String(item.insertText)+raw.slice(cursor);expect(edited).toBe(raw.slice(0,cursor)+"Ink"+raw.slice(cursor));
  doc.setSourceText(edited);doc.version++;emitDocumentChange(doc);
  await vi.waitFor(async()=>{const links=await definitions.provideDefinition(native,doc.positionAt(cursor+1) as vscode.Position,token) as vscode.DefinitionLink[];expect(links).toHaveLength(1);const selection=links[0]?.targetSelectionRange;if(!selection)throw Error("Missing exact definition selection range");expect(doc.offsetAt(selection.start)).toBe(edited.indexOf("style Ink")+6);},{timeout:10000});
 }finally{for(const subscription of context.subscriptions)subscription.dispose();await rm(folder,{recursive:true,force:true});}
},30000);
