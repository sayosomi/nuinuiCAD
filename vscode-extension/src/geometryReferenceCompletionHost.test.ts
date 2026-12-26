import { expect,it,vi } from "vitest";
import * as vscode from "vscode";
import { mkdtemp,rm,writeFile } from "node:fs/promises";
import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { documentFor,editorFor,emitDocumentChange,mocks,setupAuthoredNativeGraph } from "./extensionTestFixture";

it.each(["module","array","onLine"] as const)("#3055 registered endpoint completion replaces only the authored reference (%s)",async role=>{
 const folder=await mkdtemp(join(realpathSync(tmpdir()),"nui-3055-endpoint-")),file=join(folder,"root.nui");
 const statement=role==="module"?"instance U=Fit(anchor: ::Ax#end)":role==="array"?"const Points:point[]=[::Ax#end,(1,2)]":"point P=onLine(from: ::Ax#end,distance:1)";
 const raw=["nui 1","line Axis=segment(start:(0,0),end:(7,2))","module Fit(anchor:point) {","}","namespace Mid {","line Axis=segment(start:(0,0),end:(9,5))",statement,"}"].join("\n");
 const doc=documentFor(file,`file://${file}`,raw);doc.languageId="nui";
 await writeFile(file,raw);
 const context=setupAuthoredNativeGraph(editorFor(doc),doc);
 try{
  const native=doc as unknown as vscode.TextDocument,provider=mocks.completionRegistrations[0]!.provider as vscode.CompletionItemProvider;
  const token={isCancellationRequested:false} as vscode.CancellationToken,at=raw.lastIndexOf("::Ax#end")+4;
  const candidate=await vi.waitFor(async()=>{
   const result=await provider.provideCompletionItems(native,doc.positionAt(at) as vscode.Position,token,{triggerKind:0} as vscode.CompletionContext);
   const rows=Array.isArray(result)?result:result?.items??[];
   const item=rows.find(row=>row.label==="::Axis#end"||row.insertText==="::Axis#end");
   expect(item).toBeDefined();return item!;
  });
  const range=candidate.range as vscode.Range;
  const edited=raw.slice(0,doc.offsetAt(range.start))+String(candidate.insertText)+raw.slice(doc.offsetAt(range.end));
  expect(edited).toBe(raw.replace("::Ax#end","::Axis#end"));
  expect(doc.getText()).toBe(raw);
  doc.setSourceText(edited);doc.version++;emitDocumentChange(doc);
  if(role!=="array"){
   const definition=mocks.definitionRegistrations[0]!.provider as vscode.DefinitionProvider;
   const referenceAt=edited.lastIndexOf("::Axis#end")+3,declAt=edited.indexOf("line Axis")+5;
   await vi.waitFor(async()=>{
    const links=await definition.provideDefinition(native,doc.positionAt(referenceAt) as vscode.Position,token) as vscode.DefinitionLink[]|undefined;
    expect(links).toHaveLength(1);
    expect(links![0]!.targetSelectionRange).toEqual({start:doc.positionAt(declAt),end:doc.positionAt(declAt+4)});
   });
  }
 }finally{
  for(const subscription of context.subscriptions)subscription.dispose();
  await rm(folder,{recursive:true,force:true});
 }
},30000);
