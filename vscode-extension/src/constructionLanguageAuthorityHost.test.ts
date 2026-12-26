import { expect,it,vi } from "vitest";
import * as vscode from "vscode";
import { mkdtemp,rm,writeFile } from "node:fs/promises";
import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { disposable,documentFor,editorFor,emitDocumentChange,emitDocumentClose,emitDocumentOpen,emitActiveEditorChange,mocks,setupAuthoredNativeGraph } from "./extensionTestFixture";
import { activeVscodeMultiDocumentHost } from "./multiDocumentHost";

it("#2989 registered completion, signature and Hover stay on the same authored construction input",async()=>{
  const folder=await mkdtemp(join(realpathSync(tmpdir()),"nui-2989-host-"));
  const file=join(folder,"root.nui"),initial=[
    "nui 1","// 🧵",
    "curve First=bezier(start:(0,0),end:(9,0),startLength:99,endLength:.startLength)",
    "curve Second=bezier(start:(0,0),end:(9,0),startLength:6, "
  ].join("\n");
  let hover:vscode.HoverProvider|undefined;
  mocks.registerHoverProvider=(_selector,provider)=>{hover=provider;return disposable();};
  const doc=documentFor(file,`file://${file}`,initial);doc.languageId="nui";
  await writeFile(file,initial);
  const context=setupAuthoredNativeGraph(editorFor(doc),doc);
  try{
    const native=doc as unknown as vscode.TextDocument,host=activeVscodeMultiDocumentHost()!;
    const completion=mocks.completionRegistrations[0]!.provider as vscode.CompletionItemProvider;
    const signature=mocks.signatureHelpRegistrations[0]!.provider as vscode.SignatureHelpProvider;
    const token={isCancellationRequested:false} as vscode.CancellationToken;
    const complete=async(at=doc.getText().length,cancellation=token)=>await completion.provideCompletionItems(native,doc.positionAt(at) as vscode.Position,cancellation,{triggerKind:0} as vscode.CompletionContext);
    const help=async(at=doc.getText().length,cancellation=token)=>await signature.provideSignatureHelp(native,doc.positionAt(at) as vscode.Position,cancellation,undefined as never);
    const hovered=async(at:number,cancellation=token)=>await hover?.provideHover(native,doc.positionAt(at) as vscode.Position,cancellation);
    const items=(result:Awaited<ReturnType<typeof complete>>)=>Array.isArray(result)?result:result?.items??[];
    const change=(source:string)=>{doc.setSourceText(source);doc.version++;emitDocumentChange(doc);};
    const choose=(source:string,item:vscode.CompletionItem)=>{
      const range=item.range as vscode.Range;
      return source.slice(0,doc.offsetAt(range.start))+String(item.insertText)+source.slice(doc.offsetAt(range.end));
    };
    const end=items(await complete()).find(row=>row.label==="endLength")!;
    expect(end.insertText).toBe("endLength: ");
    expect(items(await complete()).map(row=>row.label)).not.toContain("startLength");
    const initialHelp=await help();
    expect(initialHelp?.signatures[0]?.label).toContain("bezier");
    expect(initialHelp?.signatures[0]?.parameters).toHaveLength(7);
    const changed=choose(initial,end);
    expect(changed).toBe(initial+"endLength: ");
    change(changed);
    expect((await help())?.activeParameter).toBe(5);
    change(changed+".startL");
    const prior=items(await complete()).find(row=>row.label==="startLength")!;
    expect(prior).toBeDefined();
    const final=choose(doc.getText(),prior)+")";
    expect(final).toBe(changed+".startLength)");
    change(final);
    const from=final.lastIndexOf(".startLength")+1;
    expect((await help(from+2))?.activeParameter).toBe(5);
    const result=await hovered(from+2);
    expect(result?.range).toMatchObject({start:doc.positionAt(from),end:doc.positionAt(from+11)});
    expect(JSON.stringify(result?.contents)).toContain("earlier numeric argument in this call");
    // No geometry-evaluation request is needed for this typed source Hover.
    change(final+"\nconst Length:number=Second#input#startLength");
    const inputFrom=doc.getText().lastIndexOf("#input#startLength")+7;
    const input=await hovered(inputFrom+2);
    expect(input?.range).toMatchObject({start:doc.positionAt(inputFrom),end:doc.positionAt(inputFrom+11)});
    expect(JSON.stringify(input?.contents)).toContain("startLength: 6");
    expect(JSON.stringify(input?.contents)).not.toContain("startLength: 99");
    const cancelled={isCancellationRequested:true} as vscode.CancellationToken;
    expect(await hovered(inputFrom+2,cancelled)).toBeUndefined();
    expect(await help(from+2,cancelled)).toBeUndefined();
    expect(await complete(from+2,cancelled)).toEqual([]);

    // The provider must discard all pending old-Source queries rather than
    // treating the old argument position as a call in the new document.
    change(changed);
    const original=host.languageSemanticSnapshotFor.bind(host),originalCompletion=host.completionSemanticSnapshotFor.bind(host);
    let release!:()=>void;const barrier=new Promise<void>(resolve=>{release=resolve;});
    const heldSignature=vi.spyOn(host,"languageSemanticSnapshotFor").mockImplementationOnce(async document=>{const snapshot=await original(document);await barrier;return snapshot;});
    const heldCompletion=vi.spyOn(host,"completionSemanticSnapshotFor").mockImplementationOnce(async document=>{const snapshot=await originalCompletion(document);await barrier;return snapshot;});
    const pendingHelp=help(),pendingItems=complete();
    const secondFile=join(folder,"second.nui"),other="nui 1\nline Shift=offset(side: ";
    await writeFile(secondFile,other);
    const second=documentFor(secondFile,`file://${secondFile}`,other);second.languageId="nui";
    Object.defineProperty(doc,"isClosed",{configurable:true,value:true});
    mocks.textDocuments=[second];emitDocumentClose(doc);emitDocumentOpen(second);
    const editor=editorFor(second);mocks.activeTextEditor=editor;emitActiveEditorChange(editor);
    release();
    expect(await pendingHelp).toBeUndefined();expect(await pendingItems).toEqual([]);
    heldSignature.mockRestore();heldCompletion.mockRestore();
    expect(await hovered(from+2)).toBeUndefined();
    const otherHelp=await signature.provideSignatureHelp(second as unknown as vscode.TextDocument,second.positionAt(other.length) as vscode.Position,token,undefined as never);
    expect(otherHelp?.signatures[0]?.label).toContain("offset");
    expect(otherHelp?.activeParameter).toBe(2);
    expect(second.getText()).toBe(other);
  }finally{
    for(const subscription of context.subscriptions)subscription.dispose();
    await rm(folder,{recursive:true,force:true});
  }
});
