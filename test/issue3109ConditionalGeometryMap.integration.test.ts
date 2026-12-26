import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {fixtureFromSource,optionsFor,createRustStdioParityClient} from "./evaluationParitySupport";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {compileDslDocument,createModuleRuntimeContext} from "@nuinuicad/nui-language";
import {analyzeMultiDocumentModuleSemantics,buildMultiDocumentImportGraph,documentIdFromHost,moduleDeclarationContributor,savedSourceFingerprintFromHost} from "@nuinuicad/nui-language/workspace";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
const source=(scope:"Root"|"Example"|"Module",lines:readonly string[])=>["nui 1",...(scope==="Root"?lines:[scope==="Example"?"example {":"module Scan(){",...lines,"}",...(scope==="Module"?["instance One=Scan()"]:[])])].join("\n");
describe("#3109 conditional collection keeps selected geometry map members",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{const bin=inject("rustStdioParityBinaryPath" as never) as unknown;if(typeof bin!=="string")throw Error("missing rust");rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:bin});},120000);
 afterAll(()=>rust?.dispose());
 for(const scope of ["Root","Example","Module"] as const)for(const [label,local,expected] of [
  ["if",["const local:point[]=if(i==0){[(4,2)]}else{[(5,2),(8,3)]}"],[[5,2],[6,2]]],
  ["static",["const local:point[]=[(4,2),(5,3)]"],[[5,2],[5,2]]],
  ["alias",["const chosen:point[]=if(i==0){[(4,2)]}else{[(5,2),(8,3)]}","const local:point[]=chosen"],[[5,2],[6,2]]],
  ["coalesce",["const chosen:point[]?=if(i==0){[(4,2)]}","const local:point[]=chosen ?? [(5,2),(8,3)]"],[[5,2],[6,2]]],
  ["match",["const selector:number?=if(i==0){1}","const local:point[]=match selector {none=>[(5,2),(8,3)] some N=>[(4,2)]}"],[[5,2],[6,2]]],
  ["computed coordinates",["const local:point[]=if(i==0){[(4+i,2)]}else{[(5*i,2),(8,3)]}"],[[5,2],[6,2]]],
  ["unselected bad coordinate",["const local:point[]=if(i<2){if(i==0){[(4,2)]}else{[(5,2),(8,3)]}}else{[(1/0,2)]}"],[[5,2],[6,2]]]
 ] as const)it(scope+" "+label,async()=>{
  const f=fixtureFromSource(source(scope,["for i in range(min:0,max:1,step:1){",...local,
   "const mapped:point[]=for p in local {coordinate(x:p#x+1,y:p#y)}","point Marker=coordinate(x:mapped[0]#x,y:mapped[0]#y)","point Count=coordinate(x:mapped.length,y:100)","}"]),true,true),opts=optionsFor(f);
  for(const [i,p] of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)].entries()){
   expect.soft(p.errors,i?"Rust":"TS").toEqual([]);expect.soft(p.computedGeometry.flatMap(g=>g.kind==="point"&&g.name?.includes("Marker")?[[g.x,g.y]]:[]),i?"Rust":"TS").toEqual(expected);
   expect.soft(p.computedGeometry.flatMap(g=>g.kind==="point"&&g.name?.includes("Count")?[g.x]:[]),i?"Rust":"TS").toEqual(label==="static"?[2,2]:[1,2]);
  }
 });
 for(const scope of ["Root","Example","Module"] as const){
  it(scope+" named members keep source order and two maps",async()=>{
    const f=fixtureFromSource(source(scope,["point A=coordinate(x:4,y:2)","point B=coordinate(x:5,y:2)","point C=coordinate(x:8,y:3)",
      "for i in range(min:0,max:1,step:1){","const local:point[]=if(i==0){[A]}else{[C,B]}",
      "const mapped:point[]=for p in local {coordinate(x:p#x+1,y:p#y)}","const second:point[]=for q in mapped {coordinate(x:q#x+2,y:q#y)}",
      "point Marker=coordinate(x:second[0]#x,y:second[0]#y)","}"]),true,true),opts=optionsFor(f);
    for(const p of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
      expect(p.errors).toEqual([]);expect(p.computedGeometry.flatMap(g=>g.kind==="point"&&g.name?.includes("Marker")?[[g.x,g.y]]:[])).toEqual([[7,2],[11,3]]);
    }
  });
  it(scope+" selects scalar match binder in geometry member evaluation (#3160)",async()=>{
    const f=fixtureFromSource(source(scope,["for i in range(min:0,max:1,step:1){",
      "const selector:number?=if(i==0){1}",
      "const local:point[]=match selector {none=>[(5,2),(8,3)] some N=>[(N+3,2)]}",
      "point Marker=coordinate(x:local[0]#x,y:2)","}"]),true,true),opts=optionsFor(f);
    for(const p of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
      expect(p.errors).toEqual([]);
      expect(p.computedGeometry.flatMap(g=>g.kind==="point"&&g.name?.includes("Marker")?[[g.x,g.y]]:[])).toEqual([[4,2],[5,2]]);
    }
  });
  it(scope+" nested frames preserve the enclosing map while refreshing the inner map",async()=>{
    const f=fixtureFromSource(source(scope,["for i in range(min:0,max:1,step:1){",
      "const outer:point[]=if(i==0){[(4,2)]}else{[(5,2),(8,3)]}",
      "const outerMap:point[]=for p in outer {coordinate(x:p#x+1,y:p#y)}",
      "for j in range(min:0,max:1,step:1){",
      "const inner:point[]=if(j==0){[(10,3)]}else{[(20,3),(30,3)]}",
      "const innerMap:point[]=for p in inner {coordinate(x:p#x+i,y:p#y)}",
      "point Marker=coordinate(x:outerMap[0]#x,y:innerMap[0]#x)",
      "}","}"]),true,true),opts=optionsFor(f);
    for(const p of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
      expect(p.errors).toEqual([]);
      expect(p.computedGeometry.flatMap(g=>g.kind==="point"&&g.name?.includes("Marker")?[[g.x,g.y]]:[])).toEqual([[5,10],[5,20],[6,11],[6,21]]);
    }
  });
  it(scope+" retains earlier committed map generations through subsequent refreshes",async()=>{
    const f=fixtureFromSource(source(scope,["const seed:point[]=[(99,0)]",
      "for i in range(min:0,max:1,step:1) carry a:point[]=seed carry b:point[]=seed {",
      "const local:point[]=if(i==0){[(4,2)]}else{[(5,2),(8,3)]}",
      "const mapped:point[]=for p in local {coordinate(x:p#x+1,y:p#y)}",
      "point Marker=coordinate(x:mapped[0]#x,y:mapped[0]#y)",
      "next a=mapped","next b=a","}","line Final=segment(start:a[0],end:b[0])"]),true,true),opts=optionsFor(f);
    for(const p of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
      expect(p.errors).toEqual([]);
      expect(p.computedGeometry.flatMap(g=>g.kind==="point"&&g.name?.includes("Marker")?[[g.x,g.y]]:[])).toEqual([[5,2],[6,2]]);
      expect(p.computedGeometry.find(g=>g.kind==="line"&&g.name==="Final")).toMatchObject({start:{x:6,y:2},end:{x:5,y:2}});
    }
  });
  it(scope+" selected empty branch has length zero",async()=>{
    const f=fixtureFromSource(source(scope,["for i in range(min:0,max:1,step:1){","const local:point[]=if(i==0){[]}else{[(5,2)]}",
      "const mapped:point[]=for p in local {coordinate(x:p#x+1,y:p#y)}","point Count=coordinate(x:mapped.length,y:100)","}"]),true,true),opts=optionsFor(f);
    for(const p of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
      expect(p.errors).toEqual([]);
      expect(p.computedGeometry.flatMap(g=>g.kind==="point"&&g.name?.includes("Count")?[g.x]:[])).toEqual([0,1]);
    }
  });
  it(scope+" selected empty branch rejects index",async()=>{
    const f=fixtureFromSource(source(scope,["for i in range(min:0,max:0,step:1){","const local:point[]=if(i==0){[]}else{[(5,2)]}",
      "const mapped:point[]=for p in local {coordinate(x:p#x+1,y:p#y)}","point Marker=coordinate(x:mapped[0]#x,y:mapped[0]#y)","}"]),true,true),opts=optionsFor(f);
    for(const p of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
      expect(p.computedGeometry.filter(g=>g.kind==="point"&&g.name?.includes("Marker"))).toEqual([]);
      expect(p.errors.length).toBeGreaterThan(0);
    }
  });
 }
 it("saved Module and two concrete instances have distinct selected map frames",async()=>{
  const library=["nui 1","export module Scan(delta:number){","for i in range(min:0,max:1,step:1){",
   "const local:point[]=if(i==0){[(4+delta,2)]}else{[(5+delta,2),(8+delta,3)]}",
   "const mapped:point[]=for p in local {coordinate(x:p#x+1,y:p#y)}",
   "point Marker=coordinate(x:mapped[0]#x,y:mapped[0]#y)","point Count=coordinate(x:mapped.length,y:100)","}","}"].join("\n");
  const rootText=["nui 1",'import "./provider.nui" as lib',"instance One=lib::Scan(delta:0)","instance Two=lib::Scan(delta:10)"].join("\n");
  const root={kind:"root-current" as const,sourceRevision:1,normalizedSource:rootText,documentId:documentIdFromHost("file:///3109/root.nui")};
  const graph=await buildMultiDocumentImportGraph({root,stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],
    loader:{loadSavedDependency:async(_importer,request)=>request==="./provider.nui"?{status:"loaded",snapshot:{kind:"dependency-saved",documentId:documentIdFromHost("file:///3109/provider.nui"),
     savedSourceFingerprint:savedSourceFingerprintFromHost("3109-provider"),normalizedSource:library}}:{status:"failed",reason:"missing"}}});
  const artifact=graph.nodes.get(root.documentId)!.artifact,context=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}));
  expect(context.valid).toBe(true);
  const compiled=compileDslDocument(rootText,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:1,
    moduleRuntimeContext:context,namespaceTransition:true,stagedRootScalarReferenceRoles:true});
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("expected valid source");
  const elements=compiled.document.elements,opts=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
  for(const p of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
    expect(p.errors).toEqual([]);
    expect(p.computedGeometry.flatMap(g=>g.kind==="point"&&g.name?.includes("Marker")?[[g.x,g.y]]:[])).toEqual([[5,2],[6,2],[15,2],[16,2]]);
    expect(p.computedGeometry.flatMap(g=>g.kind==="point"&&g.name?.includes("Count")?[g.x]:[])).toEqual([1,2,1,2]);
  }
 });

});
