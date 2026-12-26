import { dirname,join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll,beforeAll,describe,expect,inject,it } from "vitest";
import {compileDslDocument,createModuleRuntimeContext} from "@nuinuicad/nui-language";
import {analyzeMultiDocumentModuleSemantics,buildMultiDocumentImportGraph,documentIdFromHost,moduleDeclarationContributor,savedSourceFingerprintFromHost} from "@nuinuicad/nui-language/workspace";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { createRustStdioParityClient,fixtureFromSource,optionsFor } from "./evaluationParitySupport";
const repoRoot=join(dirname(fileURLToPath(import.meta.url)),"..");
const body=(value:string,index:string)=>[
 `const B:number?=${value}`,
 "point Base=coordinate(x:0,y:0)",
 "for i in range(min:0,max:4,step:1){",
 " point Mark=coordinate(x:i,y:0)",
 "}",
 `point Result=coordinate(x:distance(Base,Mark[${index}]),y:20)`
];
describe("#3126 measurement geometry argument uses typed optional match index",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{
  const prebuiltBinaryPath=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof prebuiltBinaryPath!=="string"||!prebuiltBinaryPath)throw new Error("missing immutable Rust stdio");
  rust=createRustStdioParityClient(repoRoot,{prebuiltBinaryPath});
 },120000);
 afterAll(()=>rust?.dispose());
 for(const module of [false,true])for(const [value,index,expected] of [
  ["2","match B {none=>0 some Inner=>1}",1],
  ["none","match B {none=>0 some Inner=>1}",0],
  ["2","match B {none=>0 some Inner=>Inner}",2],
  ["2","if (true) { 1 } else { 0 }",1],
  ["2","match B {none=>0 some Inner=>Inner+(match B {none=>0 some Inner=>1})}",3],
  ["2","match B {none=>0 some Inner=>(match B {none=>0 some Inner=>Inner})}",2]
 ] as const)it(`Module=${module}, ${value}, ${index}`,async()=>{
  const source=["nui 1",...(module?["module M() {",...body(value,index),"}","instance I=M()"]:body(value,index))].join("\n");
  const fixture=fixtureFromSource(source,true,true),opts=optionsFor(fixture);
  expect(fixture.compiled!.doc.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  const ts=evaluateElementsReferencePayload(fixture.elements,opts),rs=await rust.evaluate(fixture.elements,opts);
  for(const payload of [ts,rs]){
   expect(payload.errors).toEqual([]);
   expect(payload.computedGeometry.flatMap(row=>row.kind==="point"&&row.y===20?[[row.x,row.y]]:[])).toEqual([[expected,20]]);
  }
 },60000);
 it("Example uses the same generated measurement and direct attribute control",async()=>{
  const index="match B {none=>0 some Inner=>Inner}";
  const source=["nui 1","example {",...body("2",index),`point Direct=coordinate(x:Mark[${index}]#x,y:21)`,"}"].join("\n");
  const fixture=fixtureFromSource(source,true,true),opts=optionsFor(fixture);
  for(const payload of [evaluateElementsReferencePayload(fixture.elements,opts),await rust.evaluate(fixture.elements,opts)]){
   expect(payload.errors).toEqual([]);expect(payload.computedGeometry.flatMap(row=>row.kind==="point"&&row.y>=20?[[row.x,row.y]]:[])).toEqual([[2,20],[2,21]]);
  }
 },60000);
 it("saved Module and separate instances evaluate their own matched index",async()=>{
  const definition=["nui 1","export module M(B:number?,Y:number) {",...body("2","match B {none=>0 some Inner=>Inner}").slice(1).map(row=>row.replace("y:20","y:Y")),"}"].join("\n");
  const source=["nui 1",'import "./lib.nui" as lib',"instance A=lib::M(B:2,Y:20)","instance B=lib::M(B:none,Y:21)"].join("\n");
  const root={kind:"root-current" as const,sourceRevision:1,normalizedSource:source,documentId:documentIdFromHost("file:///3126/root.nui")};
  const graph=await buildMultiDocumentImportGraph({root,stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],
    loader:{loadSavedDependency:async(_importer,request)=>request==="./lib.nui"?{status:"loaded",snapshot:{kind:"dependency-saved",documentId:documentIdFromHost("file:///3126/lib.nui"),savedSourceFingerprint:savedSourceFingerprintFromHost("3126-lib"),normalizedSource:definition}}:{status:"failed",reason:"missing"}}});
  const artifact=graph.nodes.get(root.documentId)!.artifact,context=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}));
  expect(context.valid).toBe(true);const compiled=compileDslDocument(source,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:root.sourceRevision,moduleRuntimeContext:context,namespaceTransition:true,stagedRootScalarReferenceRoles:true});
  expect(compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);expect(compiled.document).toBeTruthy();
  const elements=compiled.document!.elements,opts=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document!.evaluationLimitIndex});
  for(const payload of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
   expect(payload.errors).toEqual([]);expect(payload.computedGeometry.flatMap(row=>row.kind==="point"&&row.y>=20?[[row.x,row.y]]:[])).toEqual([[2,20],[0,21]]);
  }
 },60000);
 for(const module of [false,true])for(const index of ["match B {none=>0 some Inner=>true}","match B {none=>0 some Inner=>1.5}","match B {none=>0 some Inner=>99}","match B {none=>0 some Inner=>-1}"])it(`reject invalid index (module=${module}): ${index}`,async()=>{
  const source=["nui 1",...(module?["module M() {",...body("2",index),"}","instance I=M()"]:body("2",index))].join("\n");
  let fixture:ReturnType<typeof fixtureFromSource>;
  try{fixture=fixtureFromSource(source,true,true)}catch(error){expect(String(error)).toContain("failed to compile");return;}
  const opts=optionsFor(fixture);
  for(const payload of [evaluateElementsReferencePayload(fixture.elements,opts),await rust.evaluate(fixture.elements,opts)]){
   expect(payload.errors.length).toBeGreaterThan(0);expect(payload.computedGeometry.filter(row=>row.kind==="point"&&row.y===20)).toEqual([]);
  }
 },60000);
 for(const scope of ["root","module","example"] as const)for(const [expr,expected] of [
 ["lineAngle(Lines[match B {none=>0 some N=>N}]#start,Axis#start)",45],
 ["pathDistance(point2:Marks[match B {none=>0 some N=>N}],path:Axis,point1:Start)",2],
 ["lineDistance(Above,Horizontal[match B {none=>0 some N=>N}])",2],
 ["match B {none=>0 some Outer=>distance(Start,Marks[Outer])}",2],
 ["distance(Start,Marks[match B {none=>0 some Outer=>distance(Start,Marks[Outer])}])",2],
 ["distance(Start,Marks[match B {none=>0 some Outer=>Marks[Outer]#x}])",2],
 ["distance(Start,Marks[match B {none=>0 some Outer=>Above#x+1}])",2],
 ["distance(Start,Marks[if (true) { Above#x+1 } else { 0 }])",2],
 ["Marks[match B {none=>0 some Outer=>Above#x+1}]#x",2],
 ["Marks[match B {none=>0 some Outer=>Marks[Outer]#x}]#x",2],
 ] as const)it(scope+" "+expr,async()=>{
 const body=["const B:number?=2","point Start=coordinate(x:0,y:0)","point End=coordinate(x:3,y:0)","point Above=coordinate(x:1,y:4)","line Axis=segment(start:(0,0),end:(4,0))","for i in range(min:0,max:4,step:1){","point Marks=coordinate(x:i,y:0)","line Lines=segment(start:(0,0),end:(2,i))","line Horizontal=segment(start:(0,i),end:(4,i))","}", "point Result=coordinate(x:"+expr+",y:20)"];
 const source=["nui 1",...(scope==="root"?body:scope==="module"?["module M(){",...body,"}","instance I=M()"]:["example {",...body,"}"])].join("\n");
 const f=fixtureFromSource(source,true,true),opts=optionsFor(f);
 expect(f.compiled!.doc.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
 for(const payload of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){expect(payload.errors).toEqual([]);expect(payload.computedGeometry.flatMap(row=>row.kind==="point"&&row.y===20?[row.x]:[])).toEqual([expected]);}
 },60000);

 for(const scope of ["Root","Example","Module"])for(const [expression,expected] of [
  ["distance(G[distance(Anchor,G[1])/20],Anchor)",20],
  ["distance(G[distance(Anchor,H[1])/10],Anchor)",40],
  ["distance(Anchor,G[distance(Anchor,G[1])/20])",20],
  ["distance(G[match B {none=>0 some N=>distance(Anchor,G[N])/20}],Anchor)",20],
  ["distance(Anchor,G[match B {none=>0 some N=>distance(Anchor,G[N])/20}])",20],
  ["distance(G[if (true) {distance(Anchor,G[1])/20} else {0}],Anchor)",20],
  ["distance(G[1],Anchor)",20]
 ] as const)it(`${scope}: exact outer and inner builtin argument ownership ${expression}`,async()=>{
  const body=["point Anchor=coordinate(x:0,y:0)","const B:number?=1","for i in range(min:0,max:2,step:1){"," point G=coordinate(x:i*20,y:0)"," point H=coordinate(x:i*20,y:0)","}",`point Result=coordinate(x:${expression},y:20)`];
  const fixture=fixtureFromSource(["nui 1",...(scope==="Root"?body:[scope==="Example"?"example {":"module M(){",...body,"}",...(scope==="Module"?["instance One=M()"]:[])])].join("\n"),true,true),options=optionsFor(fixture);
  expect(fixture.compiled!.doc.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  for(const payload of [evaluateElementsReferencePayload(fixture.elements,options),await rust.evaluate(fixture.elements,options)]){
   expect(payload.errors).toEqual([]);
   expect(payload.computedGeometry.flatMap(row=>row.kind==="point"?[[row.x,row.y]]:[]).at(-1)).toEqual([expected,20]);
  }
 },60000);
});
