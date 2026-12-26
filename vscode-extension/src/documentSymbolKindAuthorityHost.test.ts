import { expect,it } from "vitest";
import * as vscode from "vscode";
import { mkdtemp,rm,writeFile } from "node:fs/promises";
import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { documentFor,editorFor,emitDocumentChange,emitDocumentClose,emitDocumentOpen,emitActiveEditorChange,mocks,setupAuthoredNativeGraph } from "./extensionTestFixture";
import { createNuiLanguageSession } from "@nuinuicad/nui-language";

it("#2990 registered Outline provides the exact recursive kinds and physical selections after edit and reopen",async()=>{
 const folder=await mkdtemp(join(realpathSync(tmpdir()),"nui-2990-host-")),file=join(folder,"root.nui");
 const raw=[
  "nui 1","// 🧵","style Ink {"," width:1px,","}","const Fixed:number=2",
  "module Maker() {"," namespace Outer {","  namespace Inner {","   style Ink {","    width:2px,","   }",
  "   if (true) {","    point A=coordinate(x:0,y:0)","   } else {","    point A=coordinate(x:1,y:1)","   }",
  "   for i in range(min:0,max:1,step:1) {","    point 雪=coordinate(x:i,y:0)","   }","  }"," }","}",
  "instance Item=Maker()","const instance Hidden=Maker()","example {"," point Trial=coordinate(x:0,y:0)","}"
 ].join("\r\n");
 const doc=documentFor(file,`file://${file}`,raw);doc.languageId="nui";
 await writeFile(file,raw);
 const context=setupAuthoredNativeGraph(editorFor(doc),doc);
 try{
  expect(mocks.documentSymbolRegistrations).toHaveLength(1);
  const provider=mocks.documentSymbolRegistrations[0]!.provider as vscode.DocumentSymbolProvider;
  const token={isCancellationRequested:false} as vscode.CancellationToken;
  const read=async(document:typeof doc,cancellation=token)=>await provider.provideDocumentSymbols(document as unknown as vscode.TextDocument,cancellation) as vscode.DocumentSymbol[]|undefined;
  const details=(nodes:readonly vscode.DocumentSymbol[],parent=""):string[]=>nodes.flatMap(node=>{
   const path=parent+node.name;
   expect(node.detail.trim(),path).not.toBe("");
   return [path+" — "+node.detail,...details(node.children,path+"/")];
  });
  const check=async(document:typeof doc,expected:readonly string[])=>{
   const symbols=(await read(document))!;
   expect(details(symbols)).toEqual(expected);
   const source=document.getText(),core=createNuiLanguageSession(source).documentSymbols();
   const compare=(native:readonly vscode.DocumentSymbol[],language:typeof core)=>{
    expect(native).toHaveLength(language.length);
    for(const [index,symbol] of native.entries()){
     const expected=language[index]!;
     expect([symbol.name,symbol.detail]).toEqual([expected.name,expected.detail]);
     const normalized=(rawOffset:number)=>source.slice(0,rawOffset).replace(/\r\n/g,"\n").length;
     expect({from:normalized(document.offsetAt(symbol.range.start)),to:normalized(document.offsetAt(symbol.range.end))}).toEqual(expected.range);
     expect({from:normalized(document.offsetAt(symbol.selectionRange.start)),to:normalized(document.offsetAt(symbol.selectionRange.end))}).toEqual(expected.selectionRange);
     compare(symbol.children,expected.children);
    }
   };
   compare(symbols,core);
   return symbols;
  };
  const expected=[
   "Ink — style","Fixed — const","Maker — module","Maker/Outer — namespace","Maker/Outer/Inner — namespace","Maker/Outer/Inner/Ink — style",
   "Maker/Outer/Inner/if (true) — if","Maker/Outer/Inner/if (true)/THEN — then","Maker/Outer/Inner/if (true)/THEN/A — point",
   "Maker/Outer/Inner/if (true)/ELSE — else","Maker/Outer/Inner/if (true)/ELSE/A — point","Maker/Outer/Inner/for i — for",
   "Maker/Outer/Inner/for i/雪 — point","Item — instance","Hidden — const instance","example — example","example/Trial — point"
  ];
  const first=await check(doc,expected);
  expect(await read(doc)).toBe(first);
  const rootInk=first[0]!,nestedInk=first[2]!.children[0]!.children[0]!.children[0]!;
  expect(doc.offsetAt(rootInk.selectionRange.start)).not.toBe(doc.offsetAt(nestedInk.selectionRange.start));
  expect(raw.slice(doc.offsetAt(rootInk.selectionRange.start),doc.offsetAt(rootInk.selectionRange.end))).toBe("Ink");
  expect(raw.slice(doc.offsetAt(nestedInk.selectionRange.start),doc.offsetAt(nestedInk.selectionRange.end))).toBe("Ink");
  const snow=first[2]!.children[0]!.children[0]!.children.find(node=>node.name==="for i")!.children[0]!;
  const authored=raw.indexOf("point 雪")+6;
  expect([doc.offsetAt(snow.selectionRange.start),doc.offsetAt(snow.selectionRange.end)]).toEqual([authored,authored+1]);
  expect(raw.slice(authored,authored+1)).toBe("雪");
  const edited=raw.replace("const Fixed","const Changed").replace(/\r\n/g,"\n");
  doc.setSourceText(edited);doc.version++;emitDocumentChange(doc);
  const second=await check(doc,expected.map(row=>row==="Fixed — const"?"Changed — const":row));
  expect(second).not.toBe(first);
  expect(await read(doc,{isCancellationRequested:true} as vscode.CancellationToken)).toBeUndefined();
  // Reopening the same URI starts a distinct document incarnation.
  Object.defineProperty(doc,"isClosed",{configurable:true,value:true});
  emitDocumentClose(doc);
  const reopenedText="nui 1\r\nexample {\r\n point Other=coordinate(x:0,y:0)";
  const reopened=documentFor(file,`file://${file}`,reopenedText);reopened.languageId="nui";
  mocks.textDocuments=[reopened];emitDocumentOpen(reopened);
  const editor=editorFor(reopened);mocks.activeTextEditor=editor;emitActiveEditorChange(editor);
  const third=await check(reopened,["example — example","example/Other — point"]);
  expect(third).not.toBe(second);
  expect(reopened.getText()).toBe(reopenedText);
 }finally{
  for(const subscription of context.subscriptions)subscription.dispose();
  await rm(folder,{recursive:true,force:true});
 }
});
