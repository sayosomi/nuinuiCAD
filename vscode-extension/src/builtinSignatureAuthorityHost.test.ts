import { expect,it,vi } from "vitest";
import * as vscode from "vscode";
import { mkdtemp,rm,writeFile } from "node:fs/promises";
import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { disposable,documentFor,editorFor,emitDocumentChange,mocks,setupAuthoredNativeGraph } from "./extensionTestFixture";
import { activeVscodeMultiDocumentHost } from "./multiDocumentHost";

it("#2996 registered language providers honor exact builtin call, applied completion, cancellation and replaced source",async()=>{
  const folder=await mkdtemp(join(realpathSync(tmpdir()),"nui-2996-host-"));
  const file=join(folder,"root.nui");
  const initial="nui 1\nconst Value:number=spreadAngle(";
  const other="nui 1\nconst Name:string=nameOf(A)";
  let hover:vscode.HoverProvider|undefined;
  mocks.registerHoverProvider=(_selector,provider)=>{hover=provider;return disposable();};
  const doc=documentFor(file,`file://${file}`,initial);doc.languageId="nui";
  await writeFile(file,initial);
  const context=setupAuthoredNativeGraph(editorFor(doc),doc);
  try{
    const native=doc as unknown as vscode.TextDocument;
    const host=activeVscodeMultiDocumentHost()!;
    const completion=mocks.completionRegistrations[0]!.provider as vscode.CompletionItemProvider;
    const signature=mocks.signatureHelpRegistrations[0]!.provider as vscode.SignatureHelpProvider;
    const token={isCancellationRequested:false} as vscode.CancellationToken;
    const complete=async()=>await completion.provideCompletionItems(native,doc.positionAt(doc.getText().length) as vscode.Position,token,{triggerKind:0} as vscode.CompletionContext);
    const help=async()=>await signature.provideSignatureHelp(native,doc.positionAt(doc.getText().length) as vscode.Position,token,undefined as never);
    const readItems=(result:Awaited<ReturnType<typeof complete>>)=>Array.isArray(result)?result:result?.items??[];
    const change=(source:string)=>{doc.setSourceText(source);doc.version++;emitDocumentChange(doc);};
    const initialItems=readItems(await complete());
    const spread=initialItems.find(item=>item.label==="spread")!;
    expect(spread.insertText).toBe("spread: ");
    const firstHelp=await help();
    expect(firstHelp?.signatures[0]?.label).toContain("spreadAngle");
    expect(firstHelp?.signatures[0]?.parameters).toHaveLength(2);
    const range=spread.range as vscode.Range;
    const next=initial.slice(0,doc.offsetAt(range.start))+String(spread.insertText)+initial.slice(doc.offsetAt(range.end));
    expect(next).toBe(initial+"spread: ");
    change(next);
    expect((await help())?.activeParameter).toBe(1);
    change(next+"10, ");
    expect(readItems(await complete()).filter(row=>row.label==="length"||row.label==="spread").map(row=>row.label)).toEqual(["length"]);
    expect((await help())?.signatures[0]?.parameters).toHaveLength(2);
    // A pending request must not use its original caret in the newer source.
    let resume!:()=>void;
    const barrier=new Promise<void>(resolve=>{resume=resolve;});
    const original=host.languageSemanticSnapshotFor.bind(host);
    const delayed=vi.spyOn(host,"languageSemanticSnapshotFor").mockImplementationOnce(async document=>{
      const snapshot=await original(document);
      await barrier;
      return snapshot;
    });
    const pending=help();
    change("nui 1\nconst Value:number=round(1, ");
    resume();
    expect(await pending).toBeUndefined();
    delayed.mockRestore();
    expect(await help()).toMatchObject({activeSignature:1,activeParameter:1});
    const cancelled={isCancellationRequested:true} as vscode.CancellationToken;
    expect(await signature.provideSignatureHelp(native,doc.positionAt(doc.getText().length) as vscode.Position,cancelled,undefined as never)).toBeUndefined();
    expect(await completion.provideCompletionItems(native,doc.positionAt(doc.getText().length) as vscode.Position,cancelled,{triggerKind:0} as vscode.CompletionContext)).toEqual([]);
    // Cancellation during an async graph read is distinct from a request
    // already cancelled at entry, and must not publish either result.
    let release!:()=>void;
    const wait=new Promise<void>(resolve=>{release=resolve;});
    const late={isCancellationRequested:false};
    const holdSignature=vi.spyOn(host,"languageSemanticSnapshotFor").mockImplementationOnce(async document=>{
      const snapshot=await original(document);await wait;return snapshot;
    });
    const originalCompletion=host.completionSemanticSnapshotFor.bind(host);
    const holdCompletion=vi.spyOn(host,"completionSemanticSnapshotFor").mockImplementationOnce(async document=>{
      const snapshot=await originalCompletion(document);await wait;return snapshot;
    });
    const position=doc.positionAt(doc.getText().length) as vscode.Position;
    const lateHelp=signature.provideSignatureHelp(native,position,late as vscode.CancellationToken,undefined as never);
    const lateItems=completion.provideCompletionItems(native,position,late as vscode.CancellationToken,{triggerKind:0} as vscode.CompletionContext);
    late.isCancellationRequested=true;
    release();
    expect(await lateHelp).toBeUndefined();expect(await lateItems).toEqual([]);
    holdSignature.mockRestore();holdCompletion.mockRestore();
    change(other);
    const from=other.indexOf("nameOf");
    const hoverResult=await hover?.provideHover(native,doc.positionAt(from+1) as vscode.Position,token);
    expect(JSON.stringify(hoverResult?.contents)).toContain("nameOf(ref) -> string");
    expect(hoverResult?.range).toMatchObject({start:doc.positionAt(from),end:doc.positionAt(from+6)});
    expect(await hover?.provideHover(native,doc.positionAt(from+1) as vscode.Position,cancelled)).toBeUndefined();
    expect(doc.getText()).toBe(other);
  }finally{
    for(const subscription of context.subscriptions)subscription.dispose();
    await rm(folder,{recursive:true,force:true});
  }
});
