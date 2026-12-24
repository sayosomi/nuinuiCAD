import { documentFor, editorFor, mocks, setup, waitForRegisteredSourceDiagnostics, type TestDocument } from "./extensionTestFixture";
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
const rename = async (texts: Record<SourceFile,string>, starts: readonly ExpectedEdit[], expected: ExpectedEdit[], collision?: string) => {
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
      }))).toEqual(sorted(expected.map(row=>({...row,text:start.text}))));
      const result=await provider.provideRenameEdits(native,pos,start.text,undefined as never) as unknown as {replacements:RawEdit[]};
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
