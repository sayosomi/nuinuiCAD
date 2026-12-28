import { documentFor, editorFor, emitDocumentChange, mocks, setup, waitForRegisteredSourceDiagnostics, type TestDocument } from "./extensionTestFixture";
import * as vscode from "vscode";
import { expect, inject, it } from "vitest";
import { realpathSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { activate as activateProductionEntry } from "./extensionEntry";
import { activeVscodeMultiDocumentHost } from "./multiDocumentHost";
import { compileDslDocument, createModuleRuntimeContext } from "@nuinuicad/nui-language";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost,
  moduleDeclarationContributor, savedSourceFingerprintFromHost } from "@nuinuicad/nui-language/workspace";
import { createRustStdioParityClient } from "../../test/evaluationParitySupport";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";
import {conditionalCarrySourceCases} from "../../test/conditionalCarrySourceCases";

type SourceFile = "root.nui" | "lib.nui";
type ExpectedEdit = { file: SourceFile; from: number; to: number; text: string };
type RawEdit = { uri: vscode.Uri; range: vscode.Range; replacement: string };
const occurrence = (file: SourceFile, source: string, context: string, token: string, replacement: string): ExpectedEdit => {
  const offset = source.indexOf(context);
  const relative = context.indexOf(token);
  if (offset < 0 || relative < 0 || source.indexOf(context, offset + 1) >= 0) throw Error(`Ambiguous fixture token ${context}`);
  return { file, from: offset + relative, to: offset + relative + token.length, text: replacement };
};
const sorted = (edits: ExpectedEdit[]) => edits.sort((a,b)=>a.file.localeCompare(b.file)||a.from-b.from);
const rename = async (texts: Record<SourceFile,string>, starts: readonly ExpectedEdit[], expected: ExpectedEdit[], collision?: string,
  options?:{requestedName:string;selected:readonly ExpectedEdit[];undoRedo?:boolean;undoRedoOwner?:SourceFile}) => {
  const directory = realpathSync(await mkdtemp(join(tmpdir(), "nui-3000-f2-ownership-")));
  let context: ReturnType<typeof setup> | undefined;
  const previousFindFiles = Object.getOwnPropertyDescriptor(vscode.workspace,"findFiles");
  try {
    const docs = new Map<SourceFile,TestDocument>();
    for (const file of ["root.nui","lib.nui"] as const) {
      const path=join(directory,file), source=texts[file];
      await writeFile(path,source);
      const doc=documentFor(path,`file://${path}`,source);
      doc.languageId="nui";
      const original=doc.getText;
      doc.getText=(range?:vscode.Range)=>range?original().slice(doc.offsetAt(range.start),doc.offsetAt(range.end)):original();
      docs.set(file,doc);
    }
    Object.defineProperty(vscode.workspace,"findFiles",{configurable:true,value:async()=>[...docs.values()].map(doc=>doc.uri)});
    context=setup(false,editorFor(docs.get(starts[0]!.file)!),[...docs.values()],undefined,undefined,activateProductionEntry);
    const host=activeVscodeMultiDocumentHost()!;
    for(const doc of docs.values()) await waitForRegisteredSourceDiagnostics(host,doc);
    const provider=mocks.renameRegistrations[0]!.provider as vscode.RenameProvider;
    const definitions=mocks.definitionRegistrations[0]!.provider as vscode.DefinitionProvider;
    const references=mocks.referenceRegistrations[0]!.provider as vscode.ReferenceProvider;
    const byUri=new Map([...docs.entries()].map(([file,doc])=>[doc.uri.toString(),{file,doc}]));
    for(const start of starts){
      const doc=docs.get(start.file)!;
      const native=doc as unknown as vscode.TextDocument;
      const pos=doc.positionAt(start.from+1) as unknown as vscode.Position;
      const prepared=await provider.prepareRename!(native,pos,undefined as never);
      expect(prepared).toMatchObject({placeholder:texts[start.file].slice(start.from,start.to),range: {start:doc.positionAt(start.from),end:doc.positionAt(start.to)}});
      const declaration=expected[0]!;
      if(start.file!==declaration.file||start.from!==declaration.from){
        const links=await definitions.provideDefinition(native,pos,undefined as never) as vscode.DefinitionLink[]|undefined;
        expect(links).toHaveLength(1);
        const owner=docs.get(declaration.file)!;
        expect(links![0]!.targetUri.toString()).toBe(owner.uri.toString());
        expect(links![0]!.targetSelectionRange).toEqual({start:owner.positionAt(declaration.from),end:owner.positionAt(declaration.to)});
      }
      const found=await references.provideReferences(native,pos,{includeDeclaration:true},undefined as never);
      expect(sorted((found??[]).map(row=>{
        const owner=byUri.get(row.uri.toString());
        if(!owner)throw Error("Unexpected reference document");
        return {file:owner.file,from:owner.doc.offsetAt(row.range.start),to:owner.doc.offsetAt(row.range.end),text:start.text};
      }))).toEqual(sorted((options?.selected??expected).map(row=>({...row,text:start.text}))));
      const result=await provider.provideRenameEdits(native,pos,options?.requestedName??start.text,undefined as never) as unknown as {replacements:RawEdit[]};
      expect(sorted(result.replacements.map(row=>{
        const owner=byUri.get(row.uri.toString());
        if(!owner)throw Error("Unexpected edited document");
        return {file:owner.file,from:owner.doc.offsetAt(row.range.start),to:owner.doc.offsetAt(row.range.end),text:row.replacement};
      }))).toEqual(sorted([...expected]));
      for(const [file,current] of docs) expect(current.getText()).toBe(texts[file]);
      if(collision){
        let refused=false;
        try { const invalid=await provider.provideRenameEdits(native,pos,collision,undefined as never);refused=invalid===undefined||invalid===null; }
        catch { refused=true; }
        expect(refused).toBe(true);
      }
    }
    if(options?.undoRedo){
      const owner=options.undoRedoOwner??"root.nui";
      const root=docs.get(owner)!;
      const native=root as unknown as vscode.TextDocument;
      const source=texts[owner];
      const changed=expected.filter(row=>row.file===owner).sort((a,b)=>b.from-a.from).reduce((text,row)=>text.slice(0,row.from)+row.text+text.slice(row.to),source);
      const transition=async(text:string,reason?:number)=>{
        root.setSourceText(text);root.version++;emitDocumentChange(root,reason);
        await waitForRegisteredSourceDiagnostics(host,root,text);
        const snapshot=await host.languageSemanticSnapshotFor(native);
        expect(snapshot?.sourceText).toBe(text);
        expect(snapshot?.compiled.diagnostics).toEqual([]);
      };
      await transition(changed);await transition(source,1);await transition(changed,2);
      expect(root.getText()).toBe(changed);
      for(const [file,current] of docs)if(file!==owner)expect(current.getText()).toBe(texts[file]);
    }
  } finally {
    context?.subscriptions.forEach(item=>item.dispose());
    if(previousFindFiles) Object.defineProperty(vscode.workspace,"findFiles",previousFindFiles);
    else Reflect.deleteProperty(vscode.workspace,"findFiles");
    await rm(directory,{recursive:true,force:true});
  }
};
const evaluate = async (texts: Record<SourceFile,string>, expected: readonly {name:string;x:number;y:number}[], edits: ExpectedEdit[]) => {
  const rootId=documentIdFromHost("file:///virtual/root.nui"),libId=documentIdFromHost("file:///virtual/lib.nui");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  const observe=async(current:Record<SourceFile,string>)=>{
    const source={kind:"root-current" as const,documentId:rootId,normalizedSource:current["root.nui"],sourceRevision:1};
    const library=current["lib.nui"];
    const graph=await buildMultiDocumentImportGraph({root:source,stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],loader:{async loadSavedDependency(){return {status:"loaded" as const,snapshot:{kind:"dependency-saved" as const,documentId:libId,normalizedSource:library,savedSourceFingerprint:savedSourceFingerprintFromHost(library)}};}}});
    const artifact=graph.nodes.get(rootId)!.artifact;
    const compiled=compileDslDocument(source.normalizedSource,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:1,stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}))});
    expect(compiled.diagnostics).toEqual([]);
    if(!isLastGoodDslDocument(compiled))throw Error("Missing formal document");
    const frame=await rust.evaluate(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
    expect(frame.errors).toEqual([]);
    expect(frame.computedGeometry.filter(row=>row.kind==="point"&&expected.some(point=>point.name===row.name)).map(row=>{
      if(row.kind!=="point")throw Error("Point expected");
      return {name:row.name,x:row.x,y:row.y};
    })).toEqual(expected);
  };
  try{
    await observe(texts);
    const next={...texts};
    for(const file of ["root.nui","lib.nui"] as const) next[file]=edits.filter(row=>row.file===file).sort((a,b)=>b.from-a.from).reduce((text,row)=>text.slice(0,row.from)+row.text+text.slice(row.to),texts[file]);
    await observe(next);
  } finally { await rust.dispose(); }
};
const library="nui 1\nexport module Anchor() {\npoint A=coordinate(x:0,y:0)\n}";
it("#3000 renames a current-document public Layer from its declaration and output selector with a saved graph",async()=>{
  const root=["nui 1",'import "./lib.nui" as unused',"module Maker() {","layer Sewing","point Origin=coordinate(x:0,y:0)","line Rail in Sewing=segment(start:Origin,end:(3,0))","export { layer PublicLayer: layer Sewing, PublicRail: Rail }","}","instance Shape=Maker()","point Tip=offset(from:Shape.PublicRail#end,dx:3,dy:0)","layout Page {","place Shape(at:(0,0))","}","svg Result(layout:Page,layers:[Shape.PublicLayer])"].join("\n");
  const edits=[occurrence("root.nui",root,"PublicLayer: layer Sewing","PublicLayer","RenamedLayer"),occurrence("root.nui",root,"Shape.PublicLayer","PublicLayer","RenamedLayer")];
  const texts={"root.nui":root,"lib.nui":library};
  await rename(texts,edits,edits);
  await evaluate(texts,[{name:"Tip",x:6,y:0}],edits);
},20000);
it("#3000 renames a named instance-view public slot from either side without editing backing or same-named owner",async()=>{
  const root=["nui 1",'import "./lib.nui" as unused',"module Maker() {","point Origin=coordinate(x:2,y:3)","export { Public: Origin }","}","module Reader(Input: instance Maker) {","point Shift=offset(from:Input.Public,dx:1,dy:2)","}","module Other() {","point Elsewhere=coordinate(x:12,y:13)","export { Public: Elsewhere }","}","instance Producer=Maker()","instance Consumer=Reader(Input:Producer)","instance Another=Other()","point OtherUse=offset(from:Another.Public,dx:5,dy:6)"].join("\n");
  const edits=[occurrence("root.nui",root,"Public: Origin","Public","RenamedPublic"),occurrence("root.nui",root,"Input.Public","Public","RenamedPublic")];
  const texts={"root.nui":root,"lib.nui":library};
  await rename(texts,edits,edits);
  await evaluate(texts,[{name:"Shift",x:3,y:5},{name:"OtherUse",x:17,y:19}],edits);
},20000);
it.each([false,true])("#3000 public Module parameter declaration and call labels share exact owner/ordinal (default=%s)",async defaulted=>{
  const lib=["nui 1",`export module Maker(Width:number${defaulted?"=3":""},Height:number=7) {`,"point Origin=coordinate(x:0,y:0)","line Rail=segment(start:Origin,end:(Width,Height))","export { Rail }","}","export module Other(Width:number=9) {","point Result=coordinate(x:Width,y:1)","export { Result }","}"].join("\n");
  const root=["nui 1",'import "./lib.nui" as lib',"const Width:number=5","instance Shape=lib::Maker(Width: Width)","instance Second=lib::Maker(Width: 8)","instance Short=lib::Maker(Width)",...(defaulted?["instance Spare=lib::Maker()"]:[]),"instance Neighbor=lib::Other(Width: 11)","point Tip=offset(from:Shape.Rail#end,dx:1,dy:0)","point OtherTip=offset(from:Second.Rail#end,dx:1,dy:0)","point ShortTip=offset(from:Short.Rail#end,dx:1,dy:0)","point NeighborTip=offset(from:Neighbor.Result,dx:1,dy:0)",...(defaulted?["point DefaultTip=offset(from:Spare.Rail#end,dx:1,dy:0)"]:[])].join("\n");
  const edits=[occurrence("lib.nui",lib,"Maker(Width:number","Width","RenamedWidth"),occurrence("lib.nui",lib,"end:(Width,Height)","Width","RenamedWidth"),occurrence("root.nui",root,"Maker(Width: Width)","Width","RenamedWidth"),occurrence("root.nui",root,"Maker(Width: 8)","Width","RenamedWidth"),occurrence("root.nui",root,"Maker(Width)","Width","RenamedWidth: Width")];
  const texts={"root.nui":root,"lib.nui":lib};
  await rename(texts,[edits[0]!,edits[2]!],edits,"Height");
  await evaluate(texts,[{name:"Tip",x:6,y:7},{name:"OtherTip",x:9,y:7},{name:"ShortTip",x:6,y:7},{name:"NeighborTip",x:12,y:1},...(defaulted?[{name:"DefaultTip",x:4,y:7}]:[])],edits);
},20000);

it("#3000 preserves a different callee label when the public parameter is the shorthand value",async()=>{
  const lib=["nui 1","module Maker(Width:number) {","point Point=coordinate(x:Width,y:2)","export { Point }","}","export module Wrapper(Width:number) {","instance Inner=Maker(Width)","point Result=offset(from:Inner.Point,dx:1,dy:0)","export { Result }","}"].join("\n");
  const root=["nui 1",'import "./lib.nui" as lib',"instance Shape=lib::Wrapper(Width:5)","point Tip=offset(from:Shape.Result,dx:1,dy:0)"].join("\n");
  const edits=[occurrence("lib.nui",lib,"Wrapper(Width:number","Width","RenamedWidth"),occurrence("lib.nui",lib,"Maker(Width)","Width","Width: RenamedWidth"),occurrence("root.nui",root,"Wrapper(Width:5)","Width","RenamedWidth")];
  const texts={"root.nui":root,"lib.nui":lib};
  await rename(texts,[edits[0]!,edits[2]!],edits);
  await evaluate(texts,[{name:"Tip",x:7,y:2}],edits);
},20000);

// #2991: independently authored source/after witnesses, not expectations from the rename planner.
const captureFixtures=[
  {
    id: "module-definition-root",
    source: [
      "nui 1",
      "module Maker() {",
      "point Old=coordinate(x:0,y:0)",
      "namespace Inner {",
      "point New=coordinate(x:10,y:0)",
      "point Use=offset(from:Old,dx:1,dy:2)",
      "}",
      "}",
      "instance Shape=Maker()",
    ].join("\n"),
    after: [
      "nui 1",
      "module Maker() {",
      "point New=coordinate(x:0,y:0)",
      "namespace Inner {",
      "point New=coordinate(x:10,y:0)",
      "point Use=offset(from: ::New,dx:1,dy:2)",
      "}",
      "}",
      "instance Shape=Maker()",
    ].join("\n"),
    edits: [
      {"from": 29, "to": 32, "expectedText": "Old", "newText": "New"},
      {"from": 124, "to": 127, "expectedText": "Old", "newText": " ::New"},
    ],
    expected: [{"name": "Use", "x": 1, "y": 2}],
  },
  {
    id: "generated-receiver",
    source: [
      "nui 1",
      "point A=coordinate(x:0,y:0)",
      "point B=coordinate(x:10,y:0)",
      "point C=coordinate(x:0,y:5)",
      "point D=coordinate(x:10,y:5)",
      "line Rail=segment(start:A,end:B)",
      "line OtherRail=segment(start:C,end:D)",
      "extract Old(source:Rail,parts:[Part:A..B])",
      "namespace Inner {",
      "extract New(source:OtherRail,parts:[Part:C..D])",
      "point Use=offset(from:Old.Part#end,dx:1,dy:2)",
      "}",
    ].join("\n"),
    after: [
      "nui 1",
      "point A=coordinate(x:0,y:0)",
      "point B=coordinate(x:10,y:0)",
      "point C=coordinate(x:0,y:5)",
      "point D=coordinate(x:10,y:5)",
      "line Rail=segment(start:A,end:B)",
      "line OtherRail=segment(start:C,end:D)",
      "extract New(source:Rail,parts:[Part:A..B])",
      "namespace Inner {",
      "extract New(source:OtherRail,parts:[Part:C..D])",
      "point Use=offset(from: ::New.Part#end,dx:1,dy:2)",
      "}",
    ].join("\n"),
    edits: [
      {"from": 199, "to": 202, "expectedText": "Old", "newText": "New"},
      {"from": 322, "to": 325, "expectedText": "Old", "newText": " ::New"},
    ],
    expected: [{"name": "Use", "x": 11, "y": 2}],
  },
  {
    id: "relative-owner-qualifier",
    source: [
      "nui 1",
      "namespace Outer {",
      "point Old=coordinate(x:0,y:0)",
      "namespace Inner {",
      "point New=coordinate(x:10,y:0)",
      "point Use=offset(from:Old,dx:1,dy:2)",
      "}",
      "}",
    ].join("\n"),
    after: [
      "nui 1",
      "namespace Outer {",
      "point New=coordinate(x:0,y:0)",
      "namespace Inner {",
      "point New=coordinate(x:10,y:0)",
      "point Use=offset(from:Outer::New,dx:1,dy:2)",
      "}",
      "}",
    ].join("\n"),
    edits: [
      {"from": 30, "to": 33, "expectedText": "Old", "newText": "New"},
      {"from": 125, "to": 128, "expectedText": "Old", "newText": "Outer::New"},
    ],
    expected: [{"name": "Use", "x": 1, "y": 2}],
  },
  {
    id: "root-point-target-captured",
    source: [
      "nui 1",
      "point Old=coordinate(x:0,y:0)",
      "namespace Work {",
      "point New=coordinate(x:10,y:0)",
      "point Use=offset(from:Old,dx:1,dy:2)",
      "}",
    ].join("\n"),
    after: [
      "nui 1",
      "point New=coordinate(x:0,y:0)",
      "namespace Work {",
      "point New=coordinate(x:10,y:0)",
      "point Use=offset(from: ::New,dx:1,dy:2)",
      "}",
    ].join("\n"),
    edits: [
      {"from": 12, "to": 15, "expectedText": "Old", "newText": "New"},
      {"from": 106, "to": 109, "expectedText": "Old", "newText": " ::New"},
    ],
    expected: [{"name": "Use", "x": 1, "y": 2}],
  },
  {
    id: "inner-point-captures-outer-use",
    source: [
      "nui 1",
      "point New=coordinate(x:10,y:0)",
      "namespace Work {",
      "point Old=coordinate(x:0,y:0)",
      "point Use=offset(from:New,dx:1,dy:2)",
      "point Own=offset(from:Old,dx:3,dy:4)",
      "}",
    ].join("\n"),
    after: [
      "nui 1",
      "point New=coordinate(x:10,y:0)",
      "namespace Work {",
      "point New=coordinate(x:0,y:0)",
      "point Use=offset(from: ::New,dx:1,dy:2)",
      "point Own=offset(from:New,dx:3,dy:4)",
      "}",
    ].join("\n"),
    edits: [
      {"from": 60, "to": 63, "expectedText": "Old", "newText": "New"},
      {"from": 106, "to": 109, "expectedText": "New", "newText": " ::New"},
      {"from": 143, "to": 146, "expectedText": "Old", "newText": "New"},
    ],
    expected: [{"name": "Use", "x": 11, "y": 2}, {"name": "Own", "x": 3, "y": 4}],
  },
  {
    id: "number-const-capture",
    source: [
      "nui 1",
      "const Old:number=2",
      "namespace Work {",
      "const New:number=3",
      "point Use=coordinate(x:Old,y:New)",
      "}",
    ].join("\n"),
    after: [
      "nui 1",
      "const New:number=2",
      "namespace Work {",
      "const New:number=3",
      "point Use=coordinate(x: ::New,y:New)",
      "}",
    ].join("\n"),
    edits: [
      {"from": 12, "to": 15, "expectedText": "Old", "newText": "New"},
      {"from": 84, "to": 87, "expectedText": "Old", "newText": " ::New"},
    ],
    expected: [{"name": "Use", "x": 2, "y": 3}],
  },
  {
    id: "instance-receiver-captured",
    source: [
      "nui 1",
      "module M(X:number) {",
      "point Point=coordinate(x:X,y:0)",
      "export { Point }",
      "}",
      "instance Old=M(X:2)",
      "namespace Work {",
      "instance New=M(X:10)",
      "point Use=offset(from:Old.Point,dx:1,dy:2)",
      "}",
    ].join("\n"),
    after: [
      "nui 1",
      "module M(X:number) {",
      "point Point=coordinate(x:X,y:0)",
      "export { Point }",
      "}",
      "instance New=M(X:2)",
      "namespace Work {",
      "instance New=M(X:10)",
      "point Use=offset(from: ::New.Point,dx:1,dy:2)",
      "}",
    ].join("\n"),
    edits: [
      {"from": 87, "to": 90, "expectedText": "Old", "newText": "New"},
      {"from": 158, "to": 161, "expectedText": "Old", "newText": " ::New"},
    ],
    expected: [{"name": "Use", "x": 3, "y": 2}],
  },
  {
    id: "nested-namespace-owner-capture",
    source: [
      "nui 1",
      "namespace Old {",
      "point P=coordinate(x:1,y:2)",
      "}",
      "namespace Work {",
      "namespace New {",
      "point P=coordinate(x:5,y:6)",
      "}",
      "point Use=offset(from:Old::P,dx:1,dy:2)",
      "}",
    ].join("\n"),
    after: [
      "nui 1",
      "namespace New {",
      "point P=coordinate(x:1,y:2)",
      "}",
      "namespace Work {",
      "namespace New {",
      "point P=coordinate(x:5,y:6)",
      "}",
      "point Use=offset(from: ::New::P,dx:1,dy:2)",
      "}",
    ].join("\n"),
    edits: [
      {"from": 16, "to": 19, "expectedText": "Old", "newText": "New"},
      {"from": 137, "to": 140, "expectedText": "Old", "newText": " ::New"},
    ],
    expected: [{"name": "Use", "x": 2, "y": 4}],
  },
  {
    id: "selected-shorthand-backing",
    source: ["nui 1","const Old:number=3","module M(Old:number) {","point Use=coordinate(x:Old,y:0)","}","namespace Work {","const New:number=4","instance Shape=M(Old)","}"].join("\n"),
    after: ["nui 1","const New:number=3","module M(Old:number) {","point Use=coordinate(x:Old,y:0)","}","namespace Work {","const New:number=4","instance Shape=M(Old: ::New)","}"].join("\n"),
    edits:[{"from":12,"to":15,"expectedText":"Old","newText":"New"},{"from":135,"to":138,"expectedText":"Old","newText":"Old: ::New"}],
    expected:[{"name":"Use","x":3,"y":0}],
  },
  {
    id: "untouched-shorthand-backing",
    source:["nui 1","const New:number=3","module M(New:number) {","point Use=coordinate(x:New,y:0)","}","namespace Work {","const Old:number=4","instance Shape=M(New)","point Own=coordinate(x:Old,y:0)","}"].join("\n"),
    after:["nui 1","const New:number=3","module M(New:number) {","point Use=coordinate(x:New,y:0)","}","namespace Work {","const New:number=4","instance Shape=M(New: ::New)","point Own=coordinate(x:New,y:0)","}"].join("\n"),
    edits:[{"from":105,"to":108,"expectedText":"Old","newText":"New"},{"from":135,"to":138,"expectedText":"New","newText":"New: ::New"},{"from":163,"to":166,"expectedText":"Old","newText":"New"}],
    expected:[{"name":"Use","x":3,"y":0},{"name":"Own","x":4,"y":0}],
  },
  {
    id:"five-level-two-qualifiers",
    source:["nui 1","namespace Outer {","namespace A {","namespace B {","point Old=coordinate(x:0,y:0)","namespace C {","namespace D {","point New=coordinate(x:10,y:0)","namespace B {","point New=coordinate(x:20,y:0)","}","point Use=offset(from:Old,dx:1,dy:2)","}","}","}","}","}"].join("\n"),
    after:["nui 1","namespace Outer {","namespace A {","namespace B {","point New=coordinate(x:0,y:0)","namespace C {","namespace D {","point New=coordinate(x:10,y:0)","namespace B {","point New=coordinate(x:20,y:0)","}","point Use=offset(from:A::B::New,dx:1,dy:2)","}","}","}","}","}"].join("\n"),
    edits:[{"from":58,"to":61,"expectedText":"Old","newText":"New"},{"from":210,"to":213,"expectedText":"Old","newText":"A::B::New"}],
    expected:[{"name":"Use","x":1,"y":2}],
  },
 ] as const;
it.each(captureFixtures.flatMap(fixture=>[false,true].map(saved=>({fixture,saved}))))("#2991 capture-safe F2 $fixture.id saved=$saved",async({fixture,saved})=>{
  const importLine=saved?'\nimport "./lib.nui" as unused':"";
  const source=fixture.source.replace("nui 1","nui 1"+importLine);
  const after=fixture.after.replace("nui 1","nui 1"+importLine);
  const edits:ExpectedEdit[]=fixture.edits.map(row=>({file:"root.nui",from:row.from+importLine.length,to:row.to+importLine.length,text:row.newText}));
  expect([...edits].sort((a,b)=>b.from-a.from).reduce((text,row)=>text.slice(0,row.from)+row.text+text.slice(row.to),source)).toBe(after);
  const selected=edits.filter(row=>source.slice(row.from,row.to)==="Old");
  const texts={"root.nui":source,"lib.nui":library};
  await rename(texts,[selected[0]!,selected[1]!],edits,undefined,{requestedName:"New",selected,undoRedo:fixture.id==="inner-point-captures-outer-use"&&saved});
  await evaluate(texts,fixture.expected,edits);
},20000);

it("#2991 qualifies a renamed instance receiver of a real saved external Module public member",async()=>{
  const lib=["nui 1","export module Maker(X:number) {","point Point=coordinate(x:X,y:0)","export { Point }","}"].join("\n");
  const root=["nui 1",'import "./lib.nui" as lib',"instance Old=lib::Maker(X:2)","namespace Work {","instance New=lib::Maker(X:10)","point Use=offset(from:Old.Point,dx:1,dy:2)","}"].join("\n");
  const edits=[occurrence("root.nui",root,"instance Old=","Old","New"),occurrence("root.nui",root,"Old.Point","Old"," ::New")];
  const texts={"root.nui":root,"lib.nui":lib};
  await rename(texts,edits,edits,undefined,{requestedName:"New",selected:edits,undoRedo:true});
  await evaluate(texts,[{name:"Use",x:3,y:2}],edits);
},20000);

it.each([false,true])("#2991 qualified point rename survives a nearer non-geometry const (saved=%s)",async saved=>{
  const root=["nui 1",...(saved?['import "./lib.nui" as unused']:[]),
    "point Old=coordinate(x:0,y:0)","namespace Work {","const New:number=3",
    "point Use=offset(from:Old,dx:1,dy:2)","}"].join("\n");
  const edits=[occurrence("root.nui",root,"point Old=","Old","New"),occurrence("root.nui",root,"from:Old","Old"," ::New")];
  const texts={"root.nui":root,"lib.nui":library};
  await rename(texts,edits,edits,undefined,{requestedName:"New",selected:edits,undoRedo:saved});
  await evaluate(texts,[{name:"Use",x:1,y:2}],edits);
},20000);

it.each([false,true])("#2991 qualified scalar rename survives a nearer drawable point (saved=%s)",async saved=>{
  const root=["nui 1",...(saved?['import "./lib.nui" as unused']:[]),
    "const Old:number=3","namespace Work {","point New=coordinate(x:10,y:0)",
    "point Use=coordinate(x:Old,y:2)","}"].join("\n");
  const edits=[occurrence("root.nui",root,"const Old:","Old","New"),occurrence("root.nui",root,"x:Old","Old"," ::New")];
  const texts={"root.nui":root,"lib.nui":library};
  await rename(texts,edits,edits,undefined,{requestedName:"New",selected:edits,undoRedo:saved});
  await evaluate(texts,[{name:"Use",x:3,y:2}],edits);
},20000);

const captureLib=["nui 1","export module Maker(X:number=2) {","point P=coordinate(x:X,y:0)","export { P }","}"].join("\n");
it("#2991 graph import alias selected and captured by a nearer const",async()=>{
  const root=["nui 1",'import "./lib.nui" as Old',"export Old::Maker","namespace Inner {","const New:number=2",
    "instance Shape=Old::Maker()","point Tip=offset(from:Shape.P,dx:1,dy:2)","}"].join("\n");
  const edits=[occurrence("root.nui",root,"as Old","Old","New"),occurrence("root.nui",root,"export Old::Maker","Old","New"),occurrence("root.nui",root,"Shape=Old::Maker","Old","::New")];
  const texts={"root.nui":root,"lib.nui":captureLib};
  await rename(texts,edits,edits,undefined,{requestedName:"New",selected:edits,undoRedo:true});
  await evaluate(texts,[{name:"Tip",x:3,y:2}],edits);
},20000);
it("#2991 graph Example import alias selected and captures an unchanged root alias reader",async()=>{
  const root=["nui 1",'import "./lib.nui" as New',"example {",'import "./lib.nui" as Old',
    "instance Shape=New::Maker(X:5)","instance Another=Old::Maker(X:7)",
    "point Tip=offset(from:Shape.P,dx:1,dy:2)","point Other=offset(from:Another.P,dx:1,dy:2)","}"].join("\n");
  const selected=[occurrence("root.nui",root,"as Old","Old","New"),occurrence("root.nui",root,"Old::Maker","Old","New")];
  const edits=[...selected,occurrence("root.nui",root,"New::Maker","New","::New")];
  const texts={"root.nui":root,"lib.nui":captureLib};
  await rename(texts,selected,edits,undefined,{requestedName:"New",selected,undoRedo:true});
  await evaluate(texts,[{name:"Tip",x:6,y:2},{name:"Other",x:8,y:2}],edits);
},20000);
it("#2991 graph Example import alias selected and captures an unchanged point reader",async()=>{
  const root=["nui 1","point New=coordinate(x:2,y:3)","example {",'import "./lib.nui" as Old',
    "point Read=offset(from:New,dx:1,dy:0)","instance Shape=Old::Maker()","}"].join("\n");
  const selected=[occurrence("root.nui",root,"as Old","Old","New"),occurrence("root.nui",root,"Old::Maker","Old","New")];
  const edits=[...selected,occurrence("root.nui",root,"from:New","New"," ::New")];
  const texts={"root.nui":root,"lib.nui":captureLib};
  await rename(texts,selected,edits,undefined,{requestedName:"New",selected,undoRedo:true});
  await evaluate(texts,[{name:"Read",x:3,y:3}],edits);
},20000);
it("#2991 ordinary lexical rename captures an unchanged graph import alias reader",async()=>{
  const root=["nui 1",'import "./lib.nui" as New',"namespace Inner {","const Old:number=2",
    "instance Shape=New::Maker(X:5)","point Tip=coordinate(x:Old,y:0)","point Read=offset(from:Shape.P,dx:1,dy:2)","}"].join("\n");
  const selected=[occurrence("root.nui",root,"const Old:","Old","New"),occurrence("root.nui",root,"x:Old","Old","New")];
  const edits=[...selected,occurrence("root.nui",root,"New::Maker","New","::New")];
  const texts={"root.nui":root,"lib.nui":captureLib};
  await rename(texts,selected,edits,undefined,{requestedName:"New",selected,undoRedo:true});
  await evaluate(texts,[{name:"Tip",x:2,y:0},{name:"Read",x:6,y:2}],edits);
},20000);

it("#3105 registered F2 and F12 keep caller scalar identity in collection coordinates",async()=>{
  const root=[
    "nui 1",'import "./lib.nui" as lib',
    "const val:number=13",
    "const own:point[]=[(val*2,val+1)]",
    "instance A=lib::Relay(input:[(val,0)])",
    "point Marker=coordinate(x:own[0]#x,y:A.out[0]#x)"
  ].join("\n");
  const lib=[
    "nui 1","export module Relay(input:point[]) {",
    "const val:number=99",
    "const alias:point[]=input",
    "export {out:alias}",
    "}"
  ].join("\n");
  const edits=[
    occurrence("root.nui",root,"const val","val","width"),
    occurrence("root.nui",root,"val*2","val","width"),
    occurrence("root.nui",root,"val+1","val","width"),
    occurrence("root.nui",root,"val,0","val","width")
  ];
  const texts={"root.nui":root,"lib.nui":lib};
  await rename(texts,edits,edits);
  await evaluate(texts,[{name:"Marker",x:26,y:13}],edits);
},25000);

it.each(["number","point","path"] as const)("#3103 registered saved Module collection argument references and rename (%s[])",async type=>{
  const lib=`nui 1
export module Relay(input:${type}[]) {
  const Alias:${type}[]=input
  export {out:Alias}
}`;
  const declarations=type==="number"?"const items:number[]=[13,21]":type==="point"
    ?"point Shape=coordinate(x:13,y:0)\nconst items:point[]=[Shape,Shape]"
    :"line Shape=segment(start:(0,0),end:(10,0))\nconst items:path[]=[Shape,Shape]";
  const root=`nui 1
import "./lib.nui" as lib
${declarations}
instance A=lib::Relay(input:items)
instance B=lib::Relay(input:items)
point Marker=coordinate(x:A.out.length,y:B.out.length)`;
  const edits=[
    occurrence("root.nui",root,"const items:","items","renamed"),
    occurrence("root.nui",root,"A=lib::Relay(input:items)","items","renamed"),
    occurrence("root.nui",root,"B=lib::Relay(input:items)","items","renamed")
  ];
  const texts={"root.nui":root,"lib.nui":lib};
  await rename(texts,edits,edits,undefined,{requestedName:"renamed",selected:edits,undoRedo:true});
  await evaluate(texts,[{name:"Marker",x:2,y:2}],edits);
},20000);

it("#3103 registered inline public geometry member retains saved export identity",async()=>{
  const lib=`nui 1
export module Producer() {
  point val=coordinate(x:13,y:0)
  export {value:val}
}`;
  const root=`nui 1
import "./lib.nui" as lib
module Relay(input:point[]) {
  const Alias:point[]=input
  export {out:Alias}
}
const value:number=99
instance p=lib::Producer()
instance A=Relay(input:[p.value])
point Marker=coordinate(x:A.out[0]#x,y:value)`;
  const edits=[
    occurrence("lib.nui",lib,"value:val","value","published"),
    occurrence("root.nui",root,"p.value","value","published")
  ];
  const texts={"root.nui":root,"lib.nui":lib};
  await rename(texts,edits,[...edits],undefined,{requestedName:"published",selected:edits});
  await evaluate(texts,[{name:"Marker",x:13,y:99}],edits);
},20000);

it.each(["point","line","path"].flatMap(type=>["none","geometry"].map(value=>({type,value}))))(
  "#3103 registered optional geometry literal member ($type, $value)",async({type,value})=>{
    const lib=`nui 1
export module Relay(input:${type}?[]) {
  const Alias:${type}?[]=input
  export {out:Alias}
}`;
    const primitive=type==="point"?"point Shape=coordinate(x:13,y:0)":"line Shape=segment(start:(0,0),end:(13,0))";
    const root=`nui 1
import "./lib.nui" as lib
${primitive}
namespace N {
  const maybe:${type}?=${value==="none"?"none":"Shape"}
}
instance A=lib::Relay(input:[::N::maybe])
instance B=lib::Relay(input:[::N::maybe])
point Marker=coordinate(x:A.out.length,y:B.out.length)`;
    const edits=[
      occurrence("root.nui",root,"const maybe:","maybe","renamed"),
      occurrence("root.nui",root,"A=lib::Relay(input:[::N::maybe])","maybe","renamed"),
      occurrence("root.nui",root,"B=lib::Relay(input:[::N::maybe])","maybe","renamed")
    ];
    const texts={"root.nui":root,"lib.nui":lib};
    await rename(texts,edits,edits,undefined,{requestedName:"renamed",selected:edits,undoRedo:true});
    await evaluate(texts,[{name:"Marker",x:1,y:1}],edits);
  },20000);

it.each([false,true])("#2983 registered optional match binder (Example=%s), saved graph, F2/F12/references/UndoRedo",async example=>{
  const lib=`nui 1
export module Producer() {
  const Seed:number=2
  export {Seed}
}`;
  const source=[
    "nui 1", 'import "./lib.nui" as lib',
    "instance Seed=lib::Producer()",
    ...(example?["example {","  const Input:number?=2","  const Value:number=match Input {none=>0 some Item=>Item+1}","  point Result=coordinate(x:Value,y:0)","}"]:
      ["module Pattern(Input:number?) {","  const Value:number=match Input {none=>0 some Item=>Item+1}","  export {Value}","}",
       "instance A=Pattern(Input:Seed.Seed)","instance B=Pattern(Input:none)","point Marker=coordinate(x:A.Value,y:B.Value)"]),
    ""
  ].join("\n");
  const edits=[
    occurrence("root.nui",source,"some Item","Item","Selected"),
    occurrence("root.nui",source,"Item+1","Item","Selected")
  ];
  const texts={"root.nui":source,"lib.nui":lib};
  await rename(texts,edits,edits,undefined,{requestedName:"Selected",selected:edits,undoRedo:true});
  if(!example)await evaluate(texts,[{name:"Marker",x:3,y:0}],edits);
},20000);

it("#3035 registered F2/F12/Shift+F12 distinguish two carries and keep a saved dependency and Undo/Redo intact",async()=>{
  const root=["nui 1",'import "./lib.nui" as lib',"instance Dep=lib::Anchor()","module Piece() {","namespace Origin {",
    "for i in range(min:0,max:1,step:1) carry Sum:number=0 carry Other:number=10 {",
    " next Sum=Sum+1"," next Other=Other+2","}","point Result=coordinate(x:Sum,y:Other)","}",
    "namespace Elsewhere {","for j in range(min:0,max:0,step:1) carry Sum:number=99 {"," next Sum=Sum-2","}","}",
    "export { Result:Origin::Result }","}","instance One=Piece()","instance Two=Piece()",
    "point Tip=from(source:One.Result)","point TipTwo=from(source:Two.Result)"].join("\n");
  const edits=[occurrence("root.nui",root,"carry Sum:number=0","Sum","Total"),
    occurrence("root.nui",root,"next Sum=Sum+1","Sum","Total"),
    occurrence("root.nui",root,"=Sum+1","Sum","Total"),
    occurrence("root.nui",root,"x:Sum,y:Other","Sum","Total")];
  const texts={"root.nui":root,"lib.nui":library};
  await rename(texts,edits,edits,"Other",{requestedName:"Total",selected:edits,undoRedo:true});
  await evaluate(texts,[{name:"Tip",x:2,y:14},{name:"TipTwo",x:2,y:14}],edits);
},20000);

it("#3035 registered F2 includes collection carry consumed by a subsequent statement-for",async()=>{
  const root=["nui 1",'import "./lib.nui" as lib',"namespace Origin {"," const Empty:number[]=[]",
    " for i in Empty carry Items:number[]=[8] carry Other:number[]=[99] {",
    "  next Items=Items","  next Other=Other"," }",
    " for j in Items {","  point Inside=coordinate(x:5,y:0)"," }",
    " point Marker=coordinate(x: Items[0],y: Other[0])","}"].join("\n");
  const edits=[occurrence("root.nui",root,"carry Items:number[]","Items","Values"),
    occurrence("root.nui",root,"next Items=Items","Items","Values"),
    occurrence("root.nui",root,"=Items","Items","Values"),
    occurrence("root.nui",root,"in Items {","Items","Values"),
    occurrence("root.nui",root,"x: Items[0]","Items","Values")];
  const texts={"root.nui":root,"lib.nui":library};
  await rename(texts,edits,edits,"Other",{requestedName:"Values",selected:edits,undoRedo:true});
  await evaluate(texts,[{name:"Marker",x:8,y:99}],edits);
},20000);

it.each([false,true])("#2983 registered optional match binder in Module initializer (default=%s)",async defaulted=>{
  const lib=`nui 1
export module Producer() {
  const Seed:number=2
  export {Seed}
}`;
  const head=["nui 1",'import "./lib.nui" as lib',"instance Seed=lib::Producer()"];
  const expr="match Input {none=>0 some Item=>Item+1}";
  const root=[...head,...(defaulted?[
    `module Pattern(Input:number?,x:number=${expr}) {`,"const Out:number=x","export {Out}","}","instance One=Pattern(Input:Seed.Seed)"
  ]:["const Input:number?=Seed.Seed","module Pattern(x:number) {","const Out:number=x","export {Out}","}",`instance One=Pattern(x:${expr})`]),
    "point Marker=coordinate(x:One.Out,y:0)"].join("\n");
  const edits=[occurrence("root.nui",root,"some Item","Item","Selected"),occurrence("root.nui",root,"Item+1","Item","Selected")];
  const texts={"root.nui":root,"lib.nui":lib};
  await rename(texts,edits,edits,undefined,{requestedName:"Selected",selected:edits,undoRedo:true});
  await evaluate(texts,[{name:"Marker",x:3,y:0}],edits);
},20000);

it.each(["root","module","example"] as const)("#3126 registered F2/F12/Shift+F12 for match binder in generated measurement (%s)",async scope=>{
 const lib="nui 1\nexport module Producer() {\nconst Seed:number=2\nexport {Seed}\n}";
 const body=["const B:number?=2","point Base=coordinate(x:0,y:0)","for i in range(min:0,max:4,step:1) {"," point Mark=coordinate(x:i,y:0)","}","point Result=coordinate(x:distance(Base,Mark[match B {none=>0 some Inner=>Inner}]),y:20)"];
 const root=["nui 1",'import "./lib.nui" as lib',"instance Dep=lib::Producer()",...(scope==="root"?body:[scope==="module"?"module M() {":"example {",...body,"}",...(scope==="module"?["instance One=M()","instance Two=M()"]:[])])].join("\n");
 const edits=[occurrence("root.nui",root,"some Inner","Inner","Selected"),occurrence("root.nui",root,"=>Inner}","Inner","Selected")];
 const texts={"root.nui":root,"lib.nui":lib};
 await rename(texts,edits,edits,undefined,{requestedName:"Selected",selected:edits,undoRedo:true});
 const mark=[occurrence("root.nui",root,"point Mark","Mark","Sample"),occurrence("root.nui",root,"Mark[match","Mark","Sample")];
 await rename(texts,mark,mark,undefined,{requestedName:"Sample",selected:mark,undoRedo:true});
 const binding=[occurrence("root.nui",root,"const B:number?","B","Maybe"),occurrence("root.nui",root,"match B","B","Maybe")];
 await rename(texts,binding,binding,undefined,{requestedName:"Maybe",selected:binding,undoRedo:true});
},20000);

it.each(["root","module","example"] as const)("#3145 registered F2/F12/Shift+F12 for a measurement within an ordinal (%s)", async scope => {
  const lib="nui 1\nexport module Producer() {\nconst Seed:number=2\nexport {Seed}\n}";
  const body=["point Start=coordinate(x:0,y:0)","point End=coordinate(x:2,y:0)","const Optional:number?=2",
    "for i in range(min:0,max:4,step:1) {"," point Mark=coordinate(x:i,y:i+10)"," point Alt=coordinate(x:i,y:20-i)","}",
    "point Result=coordinate(x:100,y:Mark[match Optional {none=>0 some N=>distance(Mark[N],Alt[N])-4}]#y)"];
  const root=["nui 1",'import "./lib.nui" as lib',"instance Dep=lib::Producer()",...(scope==="root"?body:[scope==="module"?"module M() {":"example {",...body,"}",...(scope==="module"?["instance One=M()","instance Two=M()"]:[])])].join("\n");
  const texts={"root.nui":root,"lib.nui":lib};
  const binder=[occurrence("root.nui",root,"some N","N","Selected"),occurrence("root.nui",root,"Mark[N]","N","Selected"),occurrence("root.nui",root,"Alt[N]","N","Selected")];
  await rename(texts,binder,binder,undefined,{requestedName:"Selected",selected:binder,undoRedo:true});
  const mark=[occurrence("root.nui",root,"point Mark","Mark","Sample"),occurrence("root.nui",root,"Mark[match","Mark","Sample"),occurrence("root.nui",root,"Mark[N]","Mark","Sample")];
  await rename(texts,mark,mark,undefined,{requestedName:"Sample",selected:mark,undoRedo:true});
  const alt=[occurrence("root.nui",root,"point Alt","Alt","Other"),occurrence("root.nui",root,"Alt[N]","Alt","Other")];
  await rename(texts,alt,alt,undefined,{requestedName:"Other",selected:alt,undoRedo:true});
}, 20000);

it.each(["root","module","example"] as const)("#3120 registered F2/F12/Shift+F12 preserves both record array selectors (%s)",async scope=>{
  const lib="nui 1\nexport module Producer() {\nconst Seed:number=1\nexport {Seed}\n}";
  const body=["const Index:number=1","const FieldIndex:number=0","const Optional:number?=1",
    "const Items:Pack[]=[Pack(xs:[2,3]),Pack(xs:[7,8])]",
    "point Result=coordinate(x:Items[match Optional {none=>0 some Bound=>Index+Bound-1}].xs[FieldIndex+1],y:100)"];
  const root=["nui 1",'import "./lib.nui" as lib',"instance Dep=lib::Producer()","record Pack(xs:number[])",...(scope==="root"?body:[scope==="module"?"module M() {":"example {",...body,"}",...(scope==="module"?["instance One=M()"]:[])])].join("\n");
  const texts={"root.nui":root,"lib.nui":lib};
  const outer=[occurrence("root.nui",root,"const Index:number","Index","OuterIndex"),occurrence("root.nui",root,"=>Index+Bound","Index","OuterIndex")];
  await rename(texts,outer,outer,undefined,{requestedName:"OuterIndex",selected:outer,undoRedo:true});
  const inner=[occurrence("root.nui",root,"const FieldIndex:number","FieldIndex","InnerIndex"),occurrence("root.nui",root,"xs[FieldIndex+1]","FieldIndex","InnerIndex")];
  await rename(texts,inner,inner,undefined,{requestedName:"InnerIndex",selected:inner,undoRedo:true});
  const binder=[occurrence("root.nui",root,"some Bound","Bound","Selected"),occurrence("root.nui",root,"Index+Bound-1","Bound","Selected")];
  await rename(texts,binder,binder,undefined,{requestedName:"Selected",selected:binder,undoRedo:true});
},20000);

it.each(["root","module","example"] as const)("#3123 registered optional geometry match binders (%s)",async scope=>{
  for(const result of ["scalar","geometry","scalar-input"] as const){
    const body=[
      "point Start=coordinate(x:0,y:0)","point Item=coordinate(x:99,y:99)",
      "const Original:point?=coordinate(x:5,y:0)","const Input:number?=2","const Other:number=3",
      result==="scalar"?"const Chosen:number=match Original {none=>0 some Item=>distance(Start,Item)+Item#x}"
      :result==="geometry"?"const Chosen:point=match Original {none=>coordinate(x:0,y:100) some Item=>offset(from:Item,dx:Item#x+Start#x,dy:100)}"
      :"const Chosen:point=match Input {none=>coordinate(x:0,y:100) some Item=>coordinate(x:Item+Other,y:100)}",
      result==="scalar"?"point Result=coordinate(x:Chosen,y:100)":"point Result=from(source:Chosen)"
    ];
    const source=["nui 1",'import "./lib.nui" as lib',"instance Dep=lib::Anchor()",...(scope==="root"?body:[scope==="module"?"module Pattern() {":"example {",...body,"}",...(scope==="module"?["instance One=Pattern()"]:[])])].join("\n");
    const edits=[occurrence("root.nui",source,"some Item","Item","Selected"),
      ...(result==="scalar"?[occurrence("root.nui",source,"Start,Item","Item","Selected"),occurrence("root.nui",source,"Item#x","Item","Selected")]
        :result==="geometry"?[occurrence("root.nui",source,"from:Item","Item","Selected"),occurrence("root.nui",source,"Item#x","Item","Selected")]
        :[occurrence("root.nui",source,"Item+Other","Item","Selected")])];
    await rename({"root.nui":source,"lib.nui":library},edits,edits,result==="scalar-input"?"Other":"Start",{requestedName:"Selected",selected:edits,undoRedo:true});
  }
},30000);

it("#3123 registered saved Module optional match binder retains provider ownership",async()=>{
  const lib=["nui 1","export module Scan(Input:point?) {","point Start=coordinate(x:0,y:0)",
    "const Chosen:number=match Input {none=>0 some Item=>distance(Start,Item)+Item#x}",
    "point Result=coordinate(x:Chosen,y:100)","export {Result}","}"].join("\n");
  const root=["nui 1",'import "./lib.nui" as lib',"point Item=coordinate(x:3,y:0)",
    "instance One=lib::Scan(Input:Item)","instance Two=lib::Scan(Input:none)"].join("\n");
  const edits=[occurrence("lib.nui",lib,"some Item","Item","Selected"),occurrence("lib.nui",lib,"Start,Item","Item","Selected"),
    occurrence("lib.nui",lib,"Item#x","Item","Selected")];
  await rename({"root.nui":root,"lib.nui":lib},edits,edits,"Start",{requestedName:"Selected",selected:edits});
},30000);

it.each(["root","module","example"] as const)("#3123 registered direct construction match binders (%s)",async scope=>{
  const body=["point Start=coordinate(x:0,y:99)","const Original:point?=coordinate(x:5,y:99)",
    "point Result=coordinate(x:match (Original) {none=>0 some Item=>distance(Start,Item)+Item#x},y:100)"];
  const root=["nui 1",'import "./lib.nui" as lib',"instance Dep=lib::Anchor()",...(scope==="root"?body:[
    scope==="module"?"module Pattern() {":"example {",...body,"}",...(scope==="module"?["instance One=Pattern()"]:[])])].join("\n");
  const edits=[occurrence("root.nui",root,"some Item","Item","Selected"),occurrence("root.nui",root,"Start,Item","Item","Selected"),occurrence("root.nui",root,"Item#x","Item","Selected")];
  await rename({"root.nui":root,"lib.nui":library},edits,edits,"Start",{requestedName:"Selected",selected:edits,undoRedo:true});
},30000);

it.each(["root","module","example"] as const)("#3123 registered inline scrutinee retains both geometry and match identities (%s)",async scope=>{
  const body=["point End=coordinate(x:5,y:99)","const Measure:number=match (if(true){End}) {none=>0 some Item=>Item#x}","point Result=coordinate(x:Measure,y:100)"];
  const root=["nui 1",'import "./lib.nui" as lib',"instance Dep=lib::Anchor()",...(scope==="root"?body:[
    scope==="module"?"module Pattern() {":"example {",...body,"}",...(scope==="module"?["instance One=Pattern()"]:[])])].join("\n");
  const binder=[occurrence("root.nui",root,"some Item","Item","Selected"),occurrence("root.nui",root,"Item#x","Item","Selected")];
  const point=[occurrence("root.nui",root,"point End","End","Tip"),occurrence("root.nui",root,"{End}","End","Tip")];
  const texts={"root.nui":root,"lib.nui":library};
  await rename(texts,binder,binder,undefined,{requestedName:"Selected",selected:binder,undoRedo:true});
  await rename(texts,point,point,undefined,{requestedName:"Tip",selected:point,undoRedo:true});
},30000);
it.each(["root","module","example"] as const)("independent #3123 stage2 lexical capture (%s)",async scope=>{
 const body=["const Input:number?=2","const Other:number=3","const X:number=match Input {none=>1 some Count=>match (if(Count>0){coordinate(x:Count+Other,y:99)}) {none=>2 some Item=>Item#x+Count}}","point Result=coordinate(x:X,y:100)"];
 const root=["nui 1",'import "./lib.nui" as lib',"instance Dep=lib::Anchor()",...(scope==="root"?body:[scope==="module"?"module Pattern() {":"example {",...body,"}",...(scope==="module"?["instance One=Pattern()","instance Two=Pattern()"]:[])])].join("\n");
 const outer=[occurrence("root.nui",root,"some Count","Count","OuterBinder"),occurrence("root.nui",root,"Count>0","Count","OuterBinder"),occurrence("root.nui",root,"Count+Other","Count","OuterBinder"),occurrence("root.nui",root,"Item#x+Count","Count","OuterBinder")];
 const inner=[occurrence("root.nui",root,"some Item","Item","InnerBinder"),occurrence("root.nui",root,"Item#x","Item","InnerBinder")];
 const texts={"root.nui":root,"lib.nui":library};
 await rename(texts,outer,outer,"Other",{requestedName:"OuterBinder",selected:outer,undoRedo:true});
 await rename(texts,inner,inner,"Count",{requestedName:"InnerBinder",selected:inner,undoRedo:true});
},30000);

it.each(["root","module","example"] as const)("#3123 inline indexed geometry preserves captured ordinal identity (%s)",async scope=>{
 const body=["point Start=coordinate(x:0,y:99)","point End=coordinate(x:5,y:99)","const Points:point[]=[Start,End]","const Input:number?=1",
  "const X:number=match Input {none=>1 some Count=>match (if(true){Points[Count]}) {none=>2 some Item=>Item#x+Count}}","point Result=coordinate(x:X,y:100)"];
 const root=["nui 1",'import "./lib.nui" as lib',"instance Dep=lib::Anchor()",...(scope==="root"?body:[scope==="module"?"module Pattern() {":"example {",...body,"}",...(scope==="module"?["instance One=Pattern()","instance Two=Pattern()"]:[])])].join("\n");
 const outer=[occurrence("root.nui",root,"some Count","Count","Ordinal"),occurrence("root.nui",root,"Points[Count]","Count","Ordinal"),occurrence("root.nui",root,"Item#x+Count","Count","Ordinal")];
 await rename({"root.nui":root,"lib.nui":library},outer,outer,undefined,{requestedName:"Ordinal",selected:outer,undoRedo:true});
},30000);

it.each(["root","module","example"] as const)("#3160 registered collection coordinate lexical binder (%s)",async scope=>{
  const body=["const N:number=90","const Selector:number?=1",
    "const Local:point[]=match Selector {none=>[(N+5,2)] some N=>[(N+3,2)]}",
    "point Marker=coordinate(x:Local[0]#x,y:2)"];
  const root=["nui 1",'import "./lib.nui" as lib',"instance Dep=lib::Anchor()",...(scope==="root"?body:[scope==="module"?"module Pattern(){":"example {",...body,"}",...(scope==="module"?["instance One=Pattern()","instance Two=Pattern()"]:[])])].join("\n");
  const texts={"root.nui":root,"lib.nui":library};
  const inner=[occurrence("root.nui",root,"some N","N","Selected"),occurrence("root.nui",root,"N+3","N","Selected")];
  const outer=[occurrence("root.nui",root,"const N:number","N","Outside"),occurrence("root.nui",root,"N+5","N","Outside")];
  await rename(texts,inner,inner,undefined,{requestedName:"Selected",selected:inner,undoRedo:true});
  await rename(texts,outer,outer,undefined,{requestedName:"Outside",selected:outer,undoRedo:true});
},30000);

it.each(["inner","outer"] as const)("#3160 registered saved Module collection coordinate binder retains %s source ownership",async selected=>{
  const lib=["nui 1","export module Scan(Selector:number?){","const N:number=90",
    "const Local:point[]=match Selector {none=>[(N+5,2)] some N=>[(N+3,2)]}",
    "point Marker=coordinate(x:Local[0]#x,y:2)","export {Marker}","}"].join("\n");
  const root=["nui 1",'import "./lib.nui" as lib',"const N:number=100","instance One=lib::Scan(Selector:1)","instance Two=lib::Scan(Selector:N)","instance Three=lib::Scan(Selector:none)"].join("\n");
  const texts={"root.nui":root,"lib.nui":lib};
  const inner=[occurrence("lib.nui",lib,"some N","N","Selected"),occurrence("lib.nui",lib,"N+3","N","Selected")];
  const outer=[occurrence("lib.nui",lib,"const N:number","N","Outside"),occurrence("lib.nui",lib,"N+5","N","Outside")];
  const edits=selected==="inner"?inner:outer;
  await rename(texts,edits,edits,undefined,{requestedName:selected==="inner"?"Selected":"Outside",selected:edits});
},30000);

it.each(["root","module","example"] as const)("#3160 registered map inside match retains both binder occurrences (%s)",async scope=>{
  const body=["const N:number=90","const Selector:number?=7","const P:point[]=[(2,1)]",
    "const L:point[]=match Selector {none=>[(N+5,2)] some N=>for p in P {coordinate(x:p#x+N,y:N)}}",
    "point Marker=coordinate(x:L[0]#x,y:2)"];
  const root=["nui 1",'import "./lib.nui" as lib',"instance Dep=lib::Anchor()",...(scope==="root"?body:[scope==="module"?"module Pattern(){":"example {",...body,"}",...(scope==="module"?["instance One=Pattern()","instance Two=Pattern()"]:[])])].join("\n");
  const texts={"root.nui":root,"lib.nui":library};
  const inner=[occurrence("root.nui",root,"some N","N","Selected"),occurrence("root.nui",root,"p#x+N","N","Selected"),occurrence("root.nui",root,"y:N","N","Selected")];
  await rename(texts,inner,inner,undefined,{requestedName:"Selected",selected:inner,undoRedo:true});
},30000);

for(const scope of ["root","module","example","saved"] as const) {
  it.each(["array","range"] as const)(`#3160 registered nested value-for binder (%s, ${scope})`,async variant=>{
    const body=["const N:number=90","const Selector:number?=7","const P:point[]=[(2,1)]",
      variant==="array"
        ?"const L:point[]=match Selector {none=>[(0,2)] some N=>for j in P {coordinate(x:j#x+N,y:N)}}"
        :"const L:point[]=match Selector {none=>[(0,2)] some N=>for j in range(min:0,max:N,step:1){coordinate(x:j+N,y:N)}}",
      "point Marker=coordinate(x:L[0]#x,y:2)"];
    const root=["nui 1",'import "./lib.nui" as lib',...(scope==="saved"?["instance One=lib::Scan()","instance Two=lib::Scan()"]:["instance Dep=lib::Anchor()",...(scope==="root"?body:[scope==="module"?"module Pattern(){":"example {",...body,"}",...(scope==="module"?["instance One=Pattern()","instance Two=Pattern()"]:[])])])].join("\n");
    const lib=scope==="saved"?["nui 1","export module Scan(){",...body,"export {Marker}","}"].join("\n"):library;
    const file=scope==="saved"?"lib.nui":"root.nui", text=scope==="saved"?lib:root;
    const edits=[occurrence(file,text,"for j","j","Index"),occurrence(file,text,variant==="array"?"j#x+N":"j+N","j","Index")];
    await rename({"root.nui":root,"lib.nui":lib},edits,edits,undefined,{requestedName:"Index",selected:edits,undoRedo:scope!=="saved"});
  },30000);
}

for(const scope of ["root","example","module"] as const)it.each(["Outer","Inner"] as const)(`#3154 registered public Record index identity ${scope} %s`,async index=>{
 const lib=["nui 1","export record Pack(xs:number[],value:number)","export module Factory(){","const Choice:Pack[]=[Pack(xs:[2,3],value:3),Pack(xs:[7,8],value:8)]","export {Choice}","}"].join("\n");
 const body=["const Outer:number=1","const Inner:number=1","instance A=lib::Factory()","point Marker=coordinate(x:A.Choice[Outer].xs[Inner],y:0)"];
 const root=["nui 1",'import "./lib.nui" as lib',...(scope==="root"?body:[scope==="example"?"example {":"module Pattern(){",...body,"}",...(scope==="module"?["instance One=Pattern()"]:[])])].join("\n");
 const edits=[occurrence("root.nui",root,`const ${index}`,index,"Selected"),occurrence("root.nui",root,index==="Outer"?"Choice[Outer]":"xs[Inner]",index,"Selected")];
 await rename({"root.nui":root,"lib.nui":lib},edits,edits,undefined,{requestedName:"Selected",selected:edits,undoRedo:true});
},30000);

it.each(["root","example"] as const)("#3174 next Record field retains definition and rename identity (%s)",async scope=>{
 const body=["const Inputs:number[]=[7,99,23]","for item in Inputs carry total:number=0 {",
   "const typed:Pair?=Pair(x:item)","const chosen:Pair=typed ?? Pair(x:0)","point Mark=coordinate(x:chosen.x,y:0)","next total=total+chosen.x","}","point Total=coordinate(x:total,y:0)"];
 const root=["nui 1","record Pair(x:number)",'import "./lib.nui" as lib',"instance Dep=lib::Anchor()",...(scope==="root"?body:["example {",...body,"}"])].join("\n");
 const edits=[occurrence("root.nui",root,"const chosen","chosen","Selected"),occurrence("root.nui",root,"x:chosen.x","chosen","Selected"),occurrence("root.nui",root,"total+chosen.x","chosen","Selected")];
 await rename({"root.nui":root,"lib.nui":library},edits,edits,undefined,{requestedName:"Selected",selected:edits,undoRedo:true});
},30000);

it.each([false,true])("#3176 external Record Graph local Rename (Module instance=%s)",async withInstance=>{
 const lib=["nui 1","export record P(v:number)","export module Anchor(){","point A=coordinate(x:0,y:0)","export {A}","}"].join("\n");
 const root=["nui 1",'import "./lib.nui" as l',...(withInstance?["instance Dep=l::Anchor()"]:[]),"const Item:l::P=l::P(v:11)","point Marker=coordinate(x:Item.v,y:0)"].join("\n");
 const edits=[occurrence("root.nui",root,"const Item","Item","Selected"),occurrence("root.nui",root,"Item.v","Item","Selected")];
 await rename({"root.nui":root,"lib.nui":lib},edits,edits,"Marker",{requestedName:"Selected",selected:edits,undoRedo:true});
},30000);

for (const alias of ["l", "lib"]) it(`#3176 local Rename with unrelated external Record via ${alias}`, async () => {
 const lib="nui 1\nexport record P(v:number)";
 const root=["nui 1",`import "./lib.nui" as ${alias}`,`const A:${alias}::P=${alias}::P(v:2)`,"const Item:number=1","const Bbb:number=Item","point Marker=coordinate(x:Bbb,y:0)"].join("\n");
 const edits=[occurrence("root.nui",root,"const Item","Item","Selected"),occurrence("root.nui",root,"number=Item","Item","Selected")];
 await rename({"root.nui":root,"lib.nui":lib},edits,edits,"Marker",{requestedName:"Selected",selected:edits,undoRedo:true});
},30000);

it.each(["root","module","example","saved-inner","saved-outer"] as const)("#3155 registered Record collection constructor lexical binder (%s)",async scope=>{
  const saved=scope.startsWith("saved-");
  const record="record Pack(xs:number[],value:number)";
  const body=["const N:number=90","const K:number?=7",
    "const A:Pack[]=[Pack(xs:[N+3,1],value:2)]",
    "const B:Pack[]=match K {none=>A some N=>[Pack(xs:[N,N+1],value:N)]}",
    "point Marker=coordinate(x:B[0].value,y:B[0].xs[1])"];
  const lib=saved?["nui 1",record,"export module Pattern(){",...body,"export {Marker}","}"].join("\n"):library;
  const root=saved?["nui 1",'import "./lib.nui" as lib',"instance One=lib::Pattern()","instance Two=lib::Pattern()"].join("\n"):
    ["nui 1",record,'import "./lib.nui" as lib',"instance Dep=lib::Anchor()",...(scope==="root"?body:[scope==="module"?"module Pattern(){":"example {",...body,"}",...(scope==="module"?["instance One=Pattern()","instance Two=Pattern()"]:[])])].join("\n");
  const owner=saved?"lib.nui":"root.nui",text=saved?lib:root,texts={"root.nui":root,"lib.nui":lib};
  const inner=[occurrence(owner,text,"some N","N","Selected"),occurrence(owner,text,"xs:[N,N+1]","N","Selected"),occurrence(owner,text,"N+1","N","Selected"),occurrence(owner,text,"value:N","N","Selected")];
  const outer=[occurrence(owner,text,"const N:number","N","Outside"),occurrence(owner,text,"N+3","N","Outside")];
  if(scope!=="saved-outer")await rename(texts,inner,inner,undefined,{requestedName:"Selected",selected:inner,undoRedo:!saved});
  if(scope!=="saved-inner")await rename(texts,outer,outer,undefined,{requestedName:"Outside",selected:outer,undoRedo:!saved});
},30000);

it.each(["root","module","example","saved"] as const)("#3155 registered array-valued match binder constructor ownership (%s)",async scope=>{
  const record="record Pack(xs:number[],value:number)";
  const body=["const N:number[]=[90,91]","const K:number[]?=[7,8]","const A:Pack[]=[Pack(xs:[2,3],value:3)]",
    "const B:Pack[]=match K {none=>A some N=>[Pack(xs:N,value:N[0]+N.length)]}",
    "point Marker=coordinate(x:B[0].value,y:B[0].xs[1])"];
  const lib=scope==="saved"?["nui 1",record,"export module Pattern(){",...body,"export {Marker}","}"].join("\n"):library;
  const root=scope==="saved"?["nui 1",'import "./lib.nui" as lib',"instance One=lib::Pattern()","instance Two=lib::Pattern()"].join("\n"):
    ["nui 1",record,'import "./lib.nui" as lib',"instance Dep=lib::Anchor()",...(scope==="root"?body:[scope==="module"?"module Pattern(){":"example {",...body,"}",...(scope==="module"?["instance One=Pattern()"]:[])])].join("\n");
  const owner=scope==="saved"?"lib.nui":"root.nui",text=scope==="saved"?lib:root,texts={"root.nui":root,"lib.nui":lib};
  const edits=[occurrence(owner,text,"some N","N","Selected"),occurrence(owner,text,"xs:N","N","Selected"),occurrence(owner,text,"N[0]","N","Selected"),occurrence(owner,text,"N.length","N","Selected")];
  await rename(texts,edits,edits,undefined,{requestedName:"Selected",selected:edits,undoRedo:scope!=="saved"});
},30000);

it.each(["root","module","example"] as const)("#3163 registered saved external optional Record alias binder (%s)",async scope=>{
 const lib="nui 1\nexport record P(v:number)\nexport module Anchor(){\npoint A=coordinate(x:0,y:0)\nexport {A}\n}";
 const body=["const Item:l::P[]=[l::P(v:90)]","const A:l::P[]=[l::P(v:3)]","const B:l::P[]=[l::P(v:11)]","const K:l::P[]?=if(true){B}",
  "const C:l::P[]=match K {none=>A some Item=>Item}","point Marker=coordinate(x:C[0].v,y:0)"];
 const root=["nui 1",'import "./lib.nui" as l',"instance Dep=l::Anchor()",...(scope==="root"?body:[scope==="module"?"module Pattern(){":"example {",...body,"}",...(scope==="module"?["instance One=Pattern()","instance Two=Pattern()"]:[])])].join("\n");
 const text=root,texts={"root.nui":root,"lib.nui":lib};
 const edits=[occurrence("root.nui",text,"some Item","Item","Selected"),occurrence("root.nui",text,"=>Item","Item","Selected")];
 await rename(texts,edits,edits,undefined,{requestedName:"Selected",selected:edits,undoRedo:true});
},30000);

it.each([false,true])("#3182 registered Graph Style reference identity, without instance (import=%s)",async saved=>{
 const lib="nui 1\nexport record P(v:number)";
 const root=["nui 1",...(saved?['import "./lib.nui" as lib']:[]),"style Ink {","width: 2px,","}","line Edge=segment(start:(0,0),end:(20,0))","group All=[Edge]","apply All(style: Ink)"].join("\n");
 const edits=[occurrence("root.nui",root,"style Ink {","Ink","Brush"),occurrence("root.nui",root,"style: Ink","Ink","Brush")];
 await rename({"root.nui":root,"lib.nui":lib},edits,edits,undefined,{requestedName:"Brush",selected:edits,undoRedo:true});
},30000);

for(const scope of ["root","example","module","saved"] as const) it.each(["Outer","Inner","Alias"] as const)(`#3179 selected Record field keeps ${scope} %s identity`,async name=>{
 const record="record Pack(xs:number[],value:number)";
 const body=["const Items:Pack[]=[Pack(xs:[2,3],value:3)]","const K:number?=7","const Choice:Pack[]=match K {none=>Items some N=>[Pack(xs:[N,N+1],value:N)]}",
   "const Outer:number=0","const Inner:number=1","const Selected:Pack=Choice[Outer]","const Alias:Pack=Selected","point Marker=coordinate(x:Alias.value,y:Alias.xs[Inner])","point Length=coordinate(x:Alias.xs.length,y:0)"];
 const lib=scope==="saved"?["nui 1",record,"export module Scan(){",...body,"}"] .join("\n"):library;
 const root=scope==="saved"?["nui 1",'import "./lib.nui" as lib',"instance One=lib::Scan()","instance Two=lib::Scan()"].join("\n"):
  ["nui 1",record,'import "./lib.nui" as lib',"instance Dep=lib::Anchor()",...(scope==="root"?body:[scope==="example"?"example {":"module Scan(){",...body,"}",...(scope==="module"?["instance One=Scan()","instance Two=Scan()"]:[])])].join("\n");
 const owner=scope==="saved"?"lib.nui":"root.nui",text=scope==="saved"?lib:root;
 const contexts=name==="Outer"?["const Outer","Choice[Outer]"]:name==="Inner"?["const Inner","xs[Inner]"]:["const Alias","x:Alias.value","y:Alias.xs[Inner]","x:Alias.xs.length"];
 const edits=contexts.map(source=>occurrence(owner,text,source,name,"Replacement"));
 await rename({"root.nui":root,"lib.nui":lib},edits,edits,undefined,{requestedName:"Replacement",selected:edits,undoRedo:scope!=="saved"});
},30000);

it.each(["root","module","example","saved"] as const)("#3156 registered Record map binder in anonymous coalesce rhs (%s)",async scope=>{
  const record="record Pack(xs:number[],value:number)";
  const body=["const Items:Pack[]=[Pack(xs:[2,3],value:3)]","const Other:Pack[]=[Pack(xs:[10,11],value:11)]","const Maybe:Pack[]?=if(false){Items}",
    "const Choice:Pack[]=Maybe ?? for p in Other {Pack(xs:p.xs,value:p.value)}","point Marker=coordinate(x:Choice[0].value,y:Choice[0].xs[1])"];
  const lib=scope==="saved"?["nui 1",record,"export module Pattern(){",...body,"export {Marker}","}"].join("\n"):library;
  const root=scope==="saved"?["nui 1",'import "./lib.nui" as lib',"instance One=lib::Pattern()","instance Two=lib::Pattern()"].join("\n"):
    ["nui 1",record,'import "./lib.nui" as lib',"instance Dep=lib::Anchor()",...(scope==="root"?body:[scope==="module"?"module Pattern(){":"example {",...body,"}",...(scope==="module"?["instance One=Pattern()"]:[])])].join("\n");
  const owner=scope==="saved"?"lib.nui":"root.nui",text=scope==="saved"?lib:root,texts={"root.nui":root,"lib.nui":lib};
  const edits=[occurrence(owner,text,"for p in Other","p","member"),occurrence(owner,text,"p.xs","p","member"),occurrence(owner,text,"p.value","p","member")];
  await rename(texts,edits,edits,undefined,{requestedName:"member",selected:edits,undoRedo:scope!=="saved"});
},30000);

it.each(["root","module","example","saved"] as const)("#3162 registered optional collection map source identity (%s)",async scope=>{
  const record="record P(v:number)";
  const body=["const Item:P[]=[P(v:90)]","const A:P[]=[P(v:3)]","const B:P[]=[P(v:11)]","const K:P[]?=if(true){B}",
    "const C:P[]=match K {none=>A some Item=>for p in Item {P(v:p.v)}}","point Marker=coordinate(x:C[0].v,y:0)"];
  const lib=scope==="saved"?["nui 1",record,"export module Pattern(){",...body,"export {Marker}","}"].join("\n"):library;
  const root=scope==="saved"?["nui 1",'import "./lib.nui" as lib',"instance One=lib::Pattern()","instance Two=lib::Pattern()"].join("\n"):
    ["nui 1",record,'import "./lib.nui" as lib',"instance Dep=lib::Anchor()",...(scope==="root"?body:[scope==="module"?"module Pattern(){":"example {",...body,"}",...(scope==="module"?["instance One=Pattern()"]:[])])].join("\n");
  const owner=scope==="saved"?"lib.nui":"root.nui",text=scope==="saved"?lib:root,texts={"root.nui":root,"lib.nui":lib};
  const edits=[occurrence(owner,text,"some Item","Item","Selected"),occurrence(owner,text,"for p in Item","Item","Selected")];
  await rename(texts,edits,edits,undefined,{requestedName:"Selected",selected:edits,undoRedo:scope!=="saved"});
},30000);

for(const scope of ["root","module","example","saved"] as const)it.each(["binder","field"] as const)(`#3164 registered nested Record map ${scope} %s`,async role=>{
 const definitions=["record Q(n:number)","record P(q:Q,v:number)"];
 const body=["const B:P[]=[P(q:Q(n:5),v:11)]","const C:P[]=for p in B {P(q:p.q,v:p.v)}","point Marker=coordinate(x:C[0].q.n,y:0)"];
 const lib=scope==="saved"?["nui 1",...definitions,"export module Pattern(){",...body,"export {Marker}","}"].join("\n"):library;
 const root=scope==="saved"?["nui 1",'import "./lib.nui" as l',"instance One=l::Pattern()","instance Two=l::Pattern()"].join("\n"):
 ["nui 1",...definitions,'import "./lib.nui" as lib',"instance Dep=lib::Anchor()",...(scope==="root"?body:[scope==="module"?"module Pattern(){":"example {",...body,"}",...(scope==="module"?["instance One=Pattern()"]:[])])].join("\n");
 const owner=scope==="saved"?"lib.nui":"root.nui",text=scope==="saved"?lib:root,texts={"root.nui":root,"lib.nui":lib};
 const edits=[occurrence(owner,text,"for p in B","p","Selected"),occurrence(owner,text,"p.q","p","Selected"),occurrence(owner,text,"p.v","p","Selected")];
 if(role==="binder"){await rename(texts,edits,edits,undefined,{requestedName:"Selected",selected:edits,undoRedo:scope!=="saved"});return;}
 const fields=[occurrence(owner,text,"record P(q:Q","q","Nested"),occurrence(owner,text,"q:Q(n:5)","q","Nested"),occurrence(owner,text,"q:p.q","q","Nested"),occurrence(owner,text,"p.q","q","Nested"),occurrence(owner,text,"C[0].q.n","q","Nested")];
 await rename(texts,fields,fields,undefined,{requestedName:"Nested",selected:fields,undoRedo:scope!=="saved"});
},30000);

for(const scope of ["root","example","module","saved"] as const)it.each(["named","anonymous"] as const)(`#3179 indexed downstream nominal field from ${scope} %s map`,async variant=>{
 const record="record Pack(xs:number[],value:number)";
 const body=["const Items:Pack[]=[Pack(xs:[2,3],value:3)]","const Other:Pack[]=[Pack(xs:[10,11],value:11)]","const Maybe:Pack[]?=if(false){Items}",
  ...(variant==="named"?["const Map:Pack[]=for p in Other {Pack(xs:p.xs,value:p.value)}","const Choice:Pack[]=Maybe ?? Map"]:["const Choice:Pack[]=Maybe ?? for p in Other {Pack(xs:p.xs,value:p.value)}"]),
  "point Marker=coordinate(x:Choice[0].value,y:Choice[0].xs[1])"];
 const lib=scope==="saved"?["nui 1",record,"export module Scan(){",...body,"}"].join("\n"):library;
 const root=scope==="saved"?["nui 1",'import "./lib.nui" as lib',"instance One=lib::Scan()","instance Two=lib::Scan()"].join("\n"):
 ["nui 1",record,'import "./lib.nui" as lib',"instance Dep=lib::Anchor()",...(scope==="root"?body:[scope==="example"?"example {":"module Scan(){",...body,"}",...(scope==="module"?["instance One=Scan()","instance Two=Scan()"]:[])])].join("\n");
 const owner=scope==="saved"?"lib.nui":"root.nui",source=scope==="saved"?lib:root;
 const edits=[occurrence(owner,source,"record Pack(xs","xs","Values"),occurrence(owner,source,"Pack(xs:[2","xs","Values"),occurrence(owner,source,"Pack(xs:[10","xs","Values"),occurrence(owner,source,"Pack(xs:p.xs","xs","Values"),occurrence(owner,source,"p.xs","xs","Values"),occurrence(owner,source,"Choice[0].xs","xs","Values")];
 await rename({"root.nui":root,"lib.nui":lib},edits,edits,undefined,{requestedName:"Values",selected:edits,undoRedo:scope!=="saved"});
 },30000);

for(const scope of ["root","module","example","saved"] as const)it.each(["binder","outer","inner"] as const)(`#3164 registered multi-member nominal Record map ${scope} %s`,async role=>{
 const definitions=["record Q(n:number)","record P(q:Q,v:number)","record O(p:P)"];
 const body=["const B:O[]=[O(p:P(q:Q(n:23),v:1))]","const C:Q[]=for o in B {o.p.q}","point Marker=coordinate(x:C[0].n,y:0)"];
 const lib=scope==="saved"?["nui 1",...definitions,"export module Pattern(){",...body,"export {Marker}","}"].join("\n"):library;
 const root=scope==="saved"?["nui 1",'import "./lib.nui" as l',"instance One=l::Pattern()","instance Two=l::Pattern()"].join("\n"):
 ["nui 1",...definitions,'import "./lib.nui" as lib',"instance Dep=lib::Anchor()",...(scope==="root"?body:[scope==="module"?"module Pattern(){":"example {",...body,"}",...(scope==="module"?["instance One=Pattern()"]:[])])].join("\n");
 const owner=scope==="saved"?"lib.nui":"root.nui",text=scope==="saved"?lib:root,texts={"root.nui":root,"lib.nui":lib};
 const name=role==="binder"?"Selected":role==="outer"?"OuterField":"InnerField";
 const occurrences=role==="binder"?[occurrence(owner,text,"o in B","o",name),occurrence(owner,text,"o.p.q","o",name)]
  :role==="outer"?[occurrence(owner,text,"record O(p:P","p",name),occurrence(owner,text,"p:P(q:Q","p",name),occurrence(owner,text,"o.p.q","p",name)]
  :[occurrence(owner,text,"record P(q:Q","q",name),occurrence(owner,text,"q:Q(n:23)","q",name),occurrence(owner,text,"o.p.q","q",name)];
 await rename(texts,occurrences,occurrences,undefined,{requestedName:name,selected:occurrences,undoRedo:scope!=="saved"});
},30000);

for(const scope of ["root","example","module","saved"] as const)it.each(["field","index"] as const)(`#3179 singleton arithmetic field identity ${scope} %s`,async role=>{
 const definitions=["record Pack(xs:number[],value:number)"];
 const body=["const A:Pack[]=[Pack(xs:[2,3],value:3)]","const B:Pack[]=[Pack(xs:[10,11],value:11)]",
 "const Maybe:Pack[]?=if(false){A}","const Choice:Pack[]=Maybe ?? B","const Selected:Pack=Choice[0]",
 "const Inner:number=0","point Marker=coordinate(x:Selected.value,y:Selected.xs[Inner + 1])"];
 const lib=scope==="saved"?["nui 1",...definitions,"export module Scan(){",...body,"}"].join("\n"):library;
 const root=scope==="saved"?["nui 1",'import "./lib.nui" as lib',"instance One=lib::Scan()"].join("\n"):
 ["nui 1",...definitions,'import "./lib.nui" as lib',"instance Dep=lib::Anchor()",...(scope==="root"?body:[scope==="example"?"example {":"module Scan(){",...body,"}",...(scope==="module"?["instance One=Scan()"]:[])])].join("\n");
 const owner=scope==="saved"?"lib.nui":"root.nui",source=scope==="saved"?lib:root;
 const name=role==="field"?"Values":"Index";
 const edits=role==="field"?[occurrence(owner,source,"record Pack(xs","xs",name),occurrence(owner,source,"Pack(xs:[2","xs",name),occurrence(owner,source,"Pack(xs:[10","xs",name),occurrence(owner,source,"Selected.xs","xs",name)]:
 [occurrence(owner,source,"const Inner:number","Inner",name),occurrence(owner,source,"Inner + 1","Inner",name)];
 await rename({"root.nui":root,"lib.nui":lib},edits,edits,undefined,{requestedName:name,selected:edits,undoRedo:scope!=="saved"});
},30000);

for(const scope of ["root","example","module","saved"] as const)it.each(["Initial","Following"] as const)(`#3310 registered geometry carry source ${scope} %s`,async selected=>{
 const body=["const Initial:point[]=[(N+3,4)]","const Following:point[]=[(N+7,8)]",
 "for i in range(min:0,max:0,step:1) carry Q:point[]=Initial {","next Q=Following","}",
 "point Result=from(source:Q[0])"];
 const lib=scope==="saved"?["nui 1","export module T(N:number){",...body,"}"].join("\n"):library;
 const root=scope==="saved"?["nui 1",'import "./lib.nui" as lib',"instance One=lib::T(N:0)","instance Two=lib::T(N:100)"].join("\n"):
 ["nui 1",...(scope==="module"?["module T(N:number){",...body,"}","instance One=T(N:0)","instance Two=T(N:100)"]:scope==="example"?["example {","const N:number=0",...body,"}"]:["const N:number=0",...body])].join("\n");
 const owner=scope==="saved"?"lib.nui":"root.nui",source=scope==="saved"?lib:root;
 const edits=[occurrence(owner,source,`const ${selected}:`,selected,"Renamed"),
 occurrence(owner,source,selected==="Initial"?"=Initial {":"next Q=Following",selected,"Renamed")];
 const texts={"root.nui":root,"lib.nui":lib};
 await rename(texts,edits,edits,undefined,{requestedName:"Renamed",selected:edits,undoRedo:true,undoRedoOwner:owner});
 await evaluate(texts,scope==="module"||scope==="saved"?[{name:"Result",x:7,y:8},{name:"Result",x:107,y:8}]:[{name:"Result",x:7,y:8}],edits);
},30000);

for(const scope of ["root","example","module","saved"] as const)for(const form of ["if-direct","if-alias","match-direct","coalesce-direct","conditional-initializer"] as const){
 const fixture=conditionalCarrySourceCases(scope,form);
 for(const target of fixture.targets)it(`#3202 registered conditional carry Source ${scope}/${form} ${target.name}`,async()=>{
   const texts={"root.nui":fixture.root,"lib.nui":fixture.lib};
   const requestedName=target.name+"Renamed";
   const edits=target.ranges.map(range=>({file:fixture.owner,...range,text:requestedName}));
   await rename(texts,edits,edits,undefined,{requestedName,selected:edits,undoRedo:true,undoRedoOwner:fixture.owner});
   await evaluate(texts,fixture.expected.map(([x,y])=>({name:"Result",x,y})),edits);
 },30000);
}

for(const scope of ["root","example","module"] as const)it(`#3195 registered singleton Record field index identity ${scope}`,async()=>{
 const lib=["nui 1","export record Pack(xs:number[])","export module Factory(){","const Single:Pack=Pack(xs:[7,8])","export {Public:Single}","}"].join("\n");
 const body=["const I:number=1","instance A=lib::Factory()","point Marker=coordinate(x:A.Public.xs[I],y:0)"];
 const root=["nui 1",'import "./lib.nui" as lib',...(scope==="root"?body:[scope==="example"?"example {":"module Pattern(){",...body,"}",...(scope==="module"?["instance One=Pattern()"]:[])])].join("\n");
 const edits=[occurrence("root.nui",root,"const I","I","Selected"),occurrence("root.nui",root,"xs[I]","I","Selected")];
 await rename({"root.nui":root,"lib.nui":lib},edits,edits,undefined,{requestedName:"Selected",selected:edits,undoRedo:true});
},30000);

it.each([false,true])("#3195 local singleton Record nominal field references (dynamic=%s)",async dynamic=>{
 const root=["nui 1","record Pack(xs:number[])","module Factory(){","const Single:Pack=Pack(xs:[7,8])","export {Public:Single}","}",'import "./lib.nui" as lib',"instance Dep=lib::Anchor()","const I:number=1","instance A=Factory()",`point Marker=coordinate(x:A.Public.xs[${dynamic?"I":"1"}],y:0)`].join("\n");
 const edits=[occurrence("root.nui",root,"record Pack(xs:","xs","Values"),occurrence("root.nui",root,"Pack(xs:[","xs","Values"),occurrence("root.nui",root,"Public.xs[","xs","Values")];
 await rename({"root.nui":root,"lib.nui":library},edits,edits,undefined,{requestedName:"Values",selected:edits,undoRedo:true});
},30000);

for(const scope of ["example","module","saved"] as const)it.each(["field","index"] as const)(`#3195 nested singleton Record exact source identity ${scope} %s`,async role=>{
 const defs=["record Leaf(nums:number[])","record Pack(node:Leaf)","module Factory(N:number){",
  "const Single:Pack=Pack(node:Leaf(nums:[N,N+1]))","export {Public:Single}","}"];
 const body=["const I:number=1","instance A=Factory(N:7)","instance B=Factory(N:19)",
  "const V:number=A.Public.node.nums[I]","point Marker=coordinate(x:V,y:B.Public.node.nums[1])"];
 const lib=scope==="saved"?["nui 1",...defs,"export module Consumer(){",...body,"}"].join("\n"):library;
 const root=scope==="saved"?["nui 1",'import "./lib.nui" as lib',"instance One=lib::Consumer()"].join("\n"):
  ["nui 1",...defs,'import "./lib.nui" as lib',"instance Dep=lib::Anchor()",scope==="example"?"example {":"module Consumer(){",...body,"}",...(scope==="module"?["instance One=Consumer()"]:[])].join("\n");
 const owner=scope==="saved"?"lib.nui":"root.nui",source=scope==="saved"?lib:root;
 const name=role==="field"?"Values":"Selected";
 const edits=role==="field"?[occurrence(owner,source,"record Leaf(nums:","nums",name),occurrence(owner,source,"Leaf(nums:[","nums",name),
   occurrence(owner,source,"A.Public.node.nums[","nums",name),occurrence(owner,source,"B.Public.node.nums[","nums",name)]:
   [occurrence(owner,source,"const I:number","I",name),occurrence(owner,source,"nums[I]","I",name)];
 await rename({"root.nui":root,"lib.nui":lib},edits,edits,undefined,{requestedName:name,selected:edits,undoRedo:true,undoRedoOwner:owner});
},30000);

for(const scope of ["root","example","module","saved"] as const)it.each(["field","index"] as const)(`#3187 selected nominal geometry field identity ${scope} %s`,async role=>{
 const defs=["record Pack(p:point)"];
 const body=["const A:point=coordinate(x:23,y:41)","const B:point=coordinate(x:31,y:47)","const Items:Pack[]=[Pack(p:A),Pack(p:B)]","const Index:number=0",
   "point R=from(source:Items[Index + 1].p)","point S=coordinate(x:Items[Index + 1].p#x,y:Items[Index + 1].p#y)","const Measured:number=distance(A,Items[Index + 1].p)"];
 const lib=scope==="saved"?["nui 1",...defs,"export module Scan(){",...body,"}"].join("\n"):library;
 const root=scope==="saved"?["nui 1",'import "./lib.nui" as lib',"instance One=lib::Scan()"].join("\n"):
 ["nui 1",...defs,'import "./lib.nui" as lib',"instance Dep=lib::Anchor()",...(scope==="root"?body:[scope==="example"?"example {":"module Scan(){",...body,"}",...(scope==="module"?["instance One=Scan()"]:[])])].join("\n");
 const owner=scope==="saved"?"lib.nui":"root.nui",source=scope==="saved"?lib:root;
 const name=role==="field"?"Origin":"Ordinal";
 const edits=role==="field"?[occurrence(owner,source,"record Pack(p","p",name),occurrence(owner,source,"Pack(p:A","p",name),occurrence(owner,source,"Pack(p:B","p",name),
  occurrence(owner,source,"from(source:Items[Index + 1].p)","p",name),occurrence(owner,source,"Items[Index + 1].p#x","p",name),occurrence(owner,source,"Items[Index + 1].p#y","p",name),occurrence(owner,source,"distance(A,Items[Index + 1].p)","p",name)]:
 [occurrence(owner,source,"const Index:number","Index",name),occurrence(owner,source,"from(source:Items[Index + 1].p)","Index",name),
  occurrence(owner,source,"Items[Index + 1].p#x","Index",name),occurrence(owner,source,"Items[Index + 1].p#y","Index",name),occurrence(owner,source,"distance(A,Items[Index + 1].p)","Index",name)];
 await rename({"root.nui":root,"lib.nui":lib},edits,edits,undefined,{requestedName:name,selected:edits,undoRedo:scope!=="saved"});
},30000);
