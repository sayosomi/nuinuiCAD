import {dirname,join} from "node:path";
import {fileURLToPath} from "node:url";
import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {compileDslDocument,createModuleRuntimeContext} from "@nuinuicad/nui-language";
import {analyzeMultiDocumentModuleSemantics,buildMultiDocumentImportGraph,documentIdFromHost,moduleDeclarationContributor,savedSourceFingerprintFromHost} from "@nuinuicad/nui-language/workspace";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {createRustStdioParityClient,fixtureFromSource,optionsFor} from "./evaluationParitySupport";

const repoRoot=join(dirname(fileURLToPath(import.meta.url)),"..");

const wrap=(scope:string,lines:string[])=>["nui 1",...(scope==="Root"?lines:[scope==="Example"?"example {":"module Pattern(){",...lines,"}",...(scope==="Module"?["instance One=Pattern()"]:[])])].join("\n");
describe("#3123 geometry-value match lexical bindings",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string"||!binary)throw new Error("missing immutable Rust stdio");
  rust=createRustStdioParityClient(repoRoot,{prebuiltBinaryPath:binary});
 },120000);
 afterAll(()=>rust?.dispose());
 for(const scope of ["Root","Example","Module"])for(const [input,expr,expected] of [
  ["2","match Input {none=>coordinate(x:0,y:100) some Item=>coordinate(x:Item,y:100)}",2],
  ["none","match Input {none=>coordinate(x:0,y:100) some Item=>coordinate(x:Item,y:100)}",0],
  ["2","match Input {none=>coordinate(x:0,y:100) some Item=>coordinate(x:Item+1,y:100)}",3],
  ["2","match Input {none=>coordinate(x:0,y:100) some Item=>if(Item>1){coordinate(x:Item,y:100)}else{coordinate(x:0,y:100)}}",2],
  ["2","match Input {none=>coordinate(x:0,y:100) some Item=>match Other {none=>coordinate(x:Item,y:100) some Item=>coordinate(x:Item,y:100)}}",7],
 ] as const)it(`${scope} ${input}: ${expr}`,async()=>{
  const source=wrap(scope,[`const Input:number?=${input}`,"const Other:number?=7","const Item:number=9",`const Chosen:point=${expr}`,"point Result=from(source:Chosen)"]);
  const f=fixtureFromSource(source,true,true), options=optionsFor(f);
  for(const payload of [evaluateElementsReferencePayload(f.elements,options),await rust.evaluate(f.elements,options)]){
   expect(payload.errors).toEqual([]);
   expect(payload.computedGeometry.flatMap(row=>row.kind==="point"&&row.y===100?[row.x]:[])).toEqual([expected]);
  }
 },60000);

 for(const scope of ["Root","Example","Module"]) {
  it(`${scope}: scalar binder shadows outer drawable, cannot capture it`,()=>{
   const source=wrap(scope,["const Input:number?=2","point Item=coordinate(x:8,y:4)",
    "const Chosen:point=match Input {none=>coordinate(x:0,y:100) some Item=>offset(from:Item,dx:0,dy:100)}","point Result=from(source:Chosen)"]);
   expect(()=>fixtureFromSource(source,true,true)).toThrow(/failed to compile/);
  });
  it(`${scope}: scalar binder does not leak outside arm`,()=>{
   const source=wrap(scope,["const Input:number?=2","const Chosen:point=match Input {none=>coordinate(x:0,y:100) some Item=>coordinate(x:Item,y:100)}",
    "point Result=coordinate(x:Item,y:100)"]);
   expect(()=>fixtureFromSource(source,true,true)).toThrow(/failed to compile/);
  });
  it(`${scope}: boolean optional uses same scope and evaluates chosen branch`,async()=>{
   const source=wrap(scope,["const Input:boolean?=true","const Chosen:point=match Input {none=>coordinate(x:0,y:100) some Item=>if(Item){coordinate(x:7,y:100)}else{coordinate(x:3,y:100)}}","point Result=from(source:Chosen)"]);
   const f=fixtureFromSource(source,true,true),opts=optionsFor(f);
   for(const payload of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
    expect(payload.errors).toEqual([]);expect(payload.computedGeometry.flatMap(row=>row.kind==="point"&&row.y===100?[row.x]:[])).toEqual([7]);
   }
  });
 }

 for(const scope of ["Root","Example","Module"])for(const [input,expression,expected] of [
  ["coordinate(x:2,y:100)","match Original {none=>coordinate(x:0,y:100) some Item=>Item}",2],
  ["none","match Original {none=>coordinate(x:0,y:100) some Item=>Item}",0],
  ["coordinate(x:3,y:99)","match Original {none=>coordinate(x:0,y:100) some Item=>coordinate(x:Item#x+1,y:100)}",4],
  ["coordinate(x:3,y:99)","match Original {none=>coordinate(x:0,y:100) some Item=>offset(from:Item,dx:1,dy:1)}",4],
 ] as const)it(`${scope}: optional geometry ${input}: ${expression}`,async()=>{
  const f=fixtureFromSource(wrap(scope,[`const Original:point?=${input}`,`const Chosen:point=${expression}`,"point Result=from(source:Chosen)"]),true,true),opts=optionsFor(f);
  const payloads=[evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)];
  for(const payload of payloads){
   expect(payload.errors).toEqual([]);expect(payload.computedGeometry.flatMap(row=>row.kind==="point"&&row.y===100?[row.x]:[])).toEqual([expected]);
  }
 },60000);

 for(const scope of ["Root","Example","Module"])for(const [type,input,expression,expected] of [
  ["point","coordinate(x:3,y:5)","match Original {none=>0 some Item=>Item#x}",3],
  ["point","none","match Original {none=>0 some Item=>Item#x}",0],
  ["point","coordinate(x:3,y:0)","match Original {none=>0 some Item=>distance(Start,Item)}",3],
  ["line","segment(start:Start,end:End)","match Original {none=>0 some Item=>Item#length}",5],
  ["line","none","match Original {none=>0 some Item=>Item#length}",0],
  ["path","segment(start:Start,end:End)","match Original {none=>0 some Item=>Item#end#x}",5],
 ] as const)it(`${scope}: scalar from optional ${type} ${input}: ${expression}`,async()=>{
  const body=["point Start=coordinate(x:0,y:0)","point End=coordinate(x:5,y:0)",
    `const Original:${type}?=${input}`,`const Chosen:number=${expression}`,"point Result=coordinate(x:Chosen,y:100)"];
  const f=fixtureFromSource(wrap(scope,body),true,true),opts=optionsFor(f);
  for(const payload of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
   expect(payload.errors).toEqual([]);expect(payload.computedGeometry.flatMap(row=>row.kind==="point"&&row.y===100?[row.x]:[])).toEqual([expected]);
  }
 },60000);
 for(const scope of ["Root","Example","Module"])for(const kind of ["line","path"])it(`${scope}: optional ${kind} as geometry result`,async()=>{
  const body=["point Start=coordinate(x:0,y:0)","point End=coordinate(x:5,y:0)",
    `const Original:${kind}?=segment(start:Start,end:End)`,`const Chosen:${kind}=match Original {none=>segment(start:End,end:Start) some Item=>Item}`,
    "point Result=coordinate(x:Chosen#length,y:100)"];
  const f=fixtureFromSource(wrap(scope,body),true,true),opts=optionsFor(f);
  for(const payload of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
   expect(payload.errors).toEqual([]);expect(payload.computedGeometry.flatMap(row=>row.kind==="point"&&row.y===100?[row.x]:[])).toEqual([5]);
  }
 },60000);

 it("saved Module optional geometry parameter uses actual supplied and absent values per instance",async()=>{
  const definition=["nui 1","export module Scan(Input:point?) {",
    "const Chosen:point=match Input {none=>coordinate(x:0,y:100) some Item=>offset(from:Item,dx:Item#x,dy:100)}",
    "const Measure:number=match Input {none=>0 some Item=>Item#x}",
    "point Result=coordinate(x:Chosen#x,y:100+Measure)","export {Result}","}"].join("\n");
  const source=["nui 1",'import "./provider.nui" as lib',"const Original:point=coordinate(x:3,y:0)",
    "instance One=lib::Scan(Input:Original)","instance Two=lib::Scan(Input:none)"].join("\n");
  const root={kind:"root-current" as const,sourceRevision:1,normalizedSource:source,documentId:documentIdFromHost("file:///3123/root.nui")};
  const graph=await buildMultiDocumentImportGraph({root,stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],
    loader:{loadSavedDependency:async(_importer,request)=>request==="./provider.nui"?{status:"loaded",snapshot:{kind:"dependency-saved",documentId:documentIdFromHost("file:///3123/provider.nui"),savedSourceFingerprint:savedSourceFingerprintFromHost("3123-provider"),normalizedSource:definition}}:{status:"failed",reason:"missing"}}});
  const artifact=graph.nodes.get(root.documentId)!.artifact,context=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}));
  expect(context.valid).toBe(true);
  const compiled=compileDslDocument(source,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:root.sourceRevision,moduleRuntimeContext:context,namespaceTransition:true,stagedRootScalarReferenceRoles:true});
  expect(compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  const elements=compiled.document!.elements,options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document!.evaluationLimitIndex});
  for(const payload of [evaluateElementsReferencePayload(elements,options),await rust.evaluate(elements,options)]){
   expect(payload.errors).toEqual([]);
   expect(payload.computedGeometry.flatMap(row=>row.kind==="point"&&row.y>=100?[[row.x,row.y]]:[])).toEqual([[6,103],[0,100]]);
  }
 },60000);

 it("optional geometry public export of two Module instances",async()=>{
  const source=["nui 1","module Producer(On:boolean){","point Always=coordinate(x:6,y:0)","const Original:point?=if(On){Always}","export {tip:Original}","}",
    "instance One=Producer(On:true)","instance Two=Producer(On:false)",
    "const A:number=match One.tip {none=>0 some Item=>Item#x}",
    "const B:point=match Two.tip {none=>coordinate(x:2,y:100) some Item=>offset(from:Item,dx:0,dy:100)}",
    "point Result=coordinate(x:A,y:B#x)"].join("\n");
  const f=fixtureFromSource(source,true,true),opts=optionsFor(f);
  for(const p of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
   expect(p.errors).toEqual([]);expect(p.computedGeometry.flatMap(row=>row.kind==="point"&&row.name==="Result"?[[row.x,row.y]]:[])).toEqual([[6,2]]);
  }
 },60000);

 for(const scope of ["Root","Example","Module"]) {
  it(`${scope}: selected line endpoint retains underlying occurrence`,async()=>{
   const f=fixtureFromSource(wrap(scope,["point Start=coordinate(x:1,y:100)","point End=coordinate(x:5,y:100)",
    "const Original:line?=segment(start:Start,end:End)","const Chosen:point=match Original {none=>coordinate(x:0,y:100) some Item=>Item#end}","point Result=from(source:Chosen)"]),true,true),opts=optionsFor(f);
   for(const p of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
    expect(p.errors).toEqual([]);expect(p.computedGeometry.flatMap(row=>row.kind==="point"&&row.name.endsWith("Result")?[row.x]:[])).toEqual([5]);
   }
  });
  it(`${scope}: inner scalar binder cannot capture outer geometry binder`,()=>{
   const source=wrap(scope,["const Original:point?=coordinate(x:5,y:0)","const Input:number?=2","const Value:number=match Original {none=>0 some Item=>match Input {none=>Item#x some Item=>Item#x}}","point Result=coordinate(x:Value,y:100)"]);
   expect(()=>fixtureFromSource(source,true,true)).toThrow(/failed to compile/);
  });
 }

 for(const scope of ["Root","Example","Module"]) {
  it(`${scope}: inactive optional arm is not evaluated`,async()=>{
   const f=fixtureFromSource(wrap(scope,["const Input:number?=none","const Chosen:point=match Input {none=>coordinate(x:4,y:100) some Item=>coordinate(x:Item/0,y:100)}","point Result=from(source:Chosen)"]),true,true),opts=optionsFor(f);
   for(const p of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
    expect(p.errors).toEqual([]);expect(p.computedGeometry.flatMap(row=>row.kind==="point"&&row.y===100?[row.x]:[])).toEqual([4]);
   }
  });
  it(`${scope}: optional geometry failure is not successful none`,async()=>{
   const f=fixtureFromSource(wrap(scope,["const Zero:number=0","const Original:point?=coordinate(x:1/Zero,y:100)","const Chosen:point=match Original {none=>coordinate(x:0,y:100) some Item=>Item}","point Result=from(source:Chosen)"]),true,true),opts=optionsFor(f);
   for(const p of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
    expect(p.errors.length).toBeGreaterThan(0);expect(p.computedGeometry.filter(row=>row.kind==="point"&&row.y===100)).toEqual([]);
   }
  });
  it(`${scope}: lexical geometry remains available in selected coalesce branch`,async()=>{
   const f=fixtureFromSource(wrap(scope,["const Other:point?=none","const Original:point?=coordinate(x:5,y:99)",
     "const Chosen:point=match Original {none=>coordinate(x:0,y:100) some Item=>Other ?? offset(from:Item,dx:2,dy:1)}","point Result=from(source:Chosen)"]),true,true),opts=optionsFor(f);
   const payloads=[evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)];
   for(const p of payloads){
    expect(p.errors).toEqual([]);expect(p.computedGeometry.flatMap(row=>row.kind==="point"&&row.y===100?[row.x]:[])).toEqual([7]);
   }
  });
 }
 for(const scope of ["Root","Example","Module"]) {
  it(`${scope}: nested local conditional chooses only ACTUAL geometry prerequisite`,async()=>{
   const f=fixtureFromSource(wrap(scope,["point A=coordinate(x:7,y:99)","point B=coordinate(x:9,y:99)","const Input:number?=2",
    "const Chosen:point=match Input {none=>coordinate(x:0,y:100) some Item=>if(Item>1){offset(from:A,dx:0,dy:1)}else{offset(from:B,dx:0,dy:1)}}",
    "point Result=from(source:Chosen)"]),true,true),opts=optionsFor(f);
   for(const p of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
    expect(p.errors).toEqual([]);expect(p.computedGeometry.filter(row=>row.kind==="point"&&row.y===100).map(row=>row.kind==="point"?row.x:0)).toEqual([7]);
   }
  });
  it(`${scope}: optional local construction in coalesce must run in lexical frame`,async()=>{
   const f=fixtureFromSource(wrap(scope,["const Original:point?=coordinate(x:5,y:99)","point Fallback=coordinate(x:0,y:99)",
    "const Chosen:point=match Original {none=>coordinate(x:0,y:100) some Item=>(if(Item#x>1){offset(from:Item,dx:2,dy:1)}) ?? offset(from:Fallback,dx:0,dy:1)}",
    "point Result=from(source:Chosen)"]),true,true),opts=optionsFor(f);
   for(const p of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
    expect(p.errors).toEqual([]);expect(p.computedGeometry.flatMap(row=>row.kind==="point"&&row.y===100?[row.x]:[])).toEqual([7]);
   }
  });
 }

 for(const scope of ["Root","Example","Module"]) for(const [expr,expected] of [
  ["match Input {none=>0 some Item=>match Original {none=>Item some Item=>Item#x}}",5],
  ["match Input {none=>0 some Outer=>match Original {none=>0 some Inner=>Inner#x}}",5],
  ["match (Original) {none=>0 some Item=>Item#x}",5],
  ["match ((Original)) {none=>0 some Item=>distance(Start,Item)}",5]
 ] as const)it(`${scope}: scalar nested or grouped geometry match ${expr}`,async()=>{
  const f=fixtureFromSource(wrap(scope,["point Start=coordinate(x:0,y:99)","const Input:number?=2","const Original:point?=coordinate(x:5,y:99)",
    `const Chosen:number=${expr}`,"point Result=coordinate(x:Chosen,y:100)"]),true,true),opts=optionsFor(f);
  const result=evaluateElementsReferencePayload(f.elements,opts);
  for(const p of [result,await rust.evaluate(f.elements,opts)]){
    expect(p.errors).toEqual([]);expect(p.computedGeometry.flatMap(row=>row.kind==="point"&&row.y===100?[row.x]:[])).toEqual([expected]);
  }
 });

 for(const scope of ["Root","Example","Module"])for(const [original,expr,expected] of [
    ["coordinate(x:5,y:99)","match Original {none=>0 some Item=>Item#x}",5],
    ["none","match Original {none=>3 some Item=>Item#x}",3],
    ["coordinate(x:5,y:99)","match (Original) {none=>0 some Item=>distance(Start,Item)}",5]
  ] as const)it(`${scope}: directly authored geometry match in coordinate argument ${expr} / ${original}`,async()=>{
  const f=fixtureFromSource(wrap(scope,["point Start=coordinate(x:0,y:99)",`const Original:point?=${original}`,`point Result=coordinate(x:${expr},y:100)`]),true,true),opts=optionsFor(f);
  const result=evaluateElementsReferencePayload(f.elements,opts);
  for(const p of [result,await rust.evaluate(f.elements,opts)]){
    expect(p.errors).toEqual([]);expect(p.computedGeometry.flatMap(row=>row.kind==="point"&&row.y===100?[row.x]:[])).toEqual([expected]);
  }
 });
 for(const scope of ["Root","Example","Module"])for(const [expr,expected] of [
  ["lineAngle(Item#start,Axis#start)",45],
  ["distance(Start,Item#end)",5]
 ] as const)it(`${scope}: selected optional line endpoint measurement ${expr}`,async()=>{
    const f=fixtureFromSource(wrap(scope,["point Start=coordinate(x:0,y:5)","line Axis=segment(start:(0,0),end:(5,0))",
      "const Original:line?=segment(start:(0,0),end:(5,5))",
      `const Measure:number=match Original {none=>0 some Item=>${expr}}`, "point Result=coordinate(x:Measure,y:100)"]),true,true),opts=optionsFor(f);
    for(const result of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
      expect(result.errors).toEqual([]);expect(result.computedGeometry.flatMap(row=>row.kind==="point"&&row.y===100?[row.x]:[])).toEqual([expected]);
    }
 });

 for(const scope of ["Root","Example","Module"])for(const [input,expected] of [["End",5],["none",2]] as const)it(`${scope}: optional geometry record field as match scrutinee ${input}`,async()=>{
    const f=fixtureFromSource(["nui 1","record Box(p:point?)",...(scope==="Root"?[]:[scope==="Module"?"module Pattern(){":"example {"]),
      "point End=coordinate(x:5,y:99)",`const Container:Box=Box(p:${input})`,
      "const Measure:number=match Container.p {none=>2 some Item=>Item#x}","point Result=coordinate(x:Measure,y:100)",
      ...(scope==="Root"?[]:["}"]),...(scope==="Module"?["instance One=Pattern()"]:[])].join("\n"),true,true),opts=optionsFor(f);
    for(const result of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
      expect(result.errors).toEqual([]);expect(result.computedGeometry.flatMap(row=>row.kind==="point"&&row.y===100?[row.x]:[])).toEqual([expected]);
    }
 });


 for(const scope of ["Root","Example","Module"])for(const [condition,expected] of [["true",5],["false",2]] as const)
 it(`${scope}: inline optional geometry if scrutinee ${condition}`,async()=>{
    const f=fixtureFromSource(wrap(scope,["point End=coordinate(x:5,y:99)",`const Measure:number=match (if(${condition}){End}) {none=>2 some Item=>Item#x}`,
      "point Result=coordinate(x:Measure,y:100)"]),true,true),opts=optionsFor(f);
    const payloads=[evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)];
    for(const [i,p] of payloads.entries()){
      expect(p.errors,i===0?"TS":"Rust").toEqual([]);expect(p.computedGeometry.flatMap(row=>row.kind==="point"&&row.y===100?[row.x]:[])).toEqual([expected]);
    }
 });

 for(const scope of ["Root","Example","Module"])for(const [input,expected] of [["2",5],["0",2],["none",1]] as const)
 it(`${scope}: nested inline optional geometry inside scalar binder frame ${input}`,async()=>{
    const f=fixtureFromSource(wrap(scope,["point End=coordinate(x:5,y:99)",`const Input:number?=${input}`,
      "const Measure:number=match Input {none=>1 some Count=>match (if(Count>0){End}) {none=>2 some Item=>Item#x}}",
      "point Result=coordinate(x:Measure,y:100)"]),true,true),opts=optionsFor(f);
    const payloads=[evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)];
    for(const [i,p] of payloads.entries()){
      expect(p.errors,i===0?"TS":"Rust").toEqual([]);expect(p.computedGeometry.flatMap(row=>row.kind==="point"&&row.y===100?[row.x]:[])).toEqual([expected]);
    }
 });

 for(const scope of ["Root","Example","Module"])for(const [label,lines,expected] of [
   ["direct input",["point End=coordinate(x:5,y:99)","point Result=coordinate(x:match (if(true){End}) {none=>2 some Item=>Item#x},y:100)"],5],
   ["geometry result",["point End=coordinate(x:5,y:99)","const Chosen:point=match (if(true){End}) {none=>coordinate(x:2,y:100) some Item=>offset(from:Item,dx:0,dy:1)}","point Result=from(source:Chosen)"],5],
   ["geometry result nested capture",["point End=coordinate(x:5,y:99)","const Input:number?=2","const Chosen:point=match Input {none=>coordinate(x:1,y:100) some Count=>match (if(Count>0){End}) {none=>coordinate(x:2,y:100) some Item=>offset(from:Item,dx:Count,dy:1)}}","point Result=from(source:Chosen)"],7],
   ["two nested scalar binders",["point End=coordinate(x:5,y:99)","const Input:number?=2","const Other:number?=3","const Chosen:number=match Input {none=>1 some Outer=>match Other {none=>2 some Inner=>match (if(Outer+Inner>0){End}) {none=>3 some Item=>Item#x+Outer+Inner}}}","point Result=coordinate(x:Chosen,y:100)"],10],
   ["captured constructor",["const Input:number?=2","const Chosen:number=match Input {none=>1 some Count=>match (if(Count>0){coordinate(x:Count+4,y:99)}) {none=>2 some Item=>Item#x}}","point Result=coordinate(x:Chosen,y:100)"],6],
   ["inactive constructor",["const Input:number?=none","const Zero:number=0","const Chosen:number=match Input {none=>1 some Count=>match (if(Count>0){coordinate(x:Count/Zero,y:99)}) {none=>2 some Item=>Item#x}}","point Result=coordinate(x:Chosen,y:100)"],1],
   ["forward geometry",["const Input:number?=2","const Chosen:number=match Input {none=>1 some Count=>match (if(Count>0){End}) {none=>2 some Item=>Item#x}}","point Result=coordinate(x:Chosen,y:100)","point End=coordinate(x:5,y:99)"],5],
   ["line construction",["point Start=coordinate(x:0,y:0)","point End=coordinate(x:3,y:4)","const Chosen:number=match (if(true){segment(start:Start,end:End)}) {none=>2 some Item=>Item#length}","point Result=coordinate(x:Chosen,y:100)"],5],
   ["line tuple construction",["const Chosen:number=match (if(true){segment(start:(0,0),end:(3,4))}) {none=>2 some Item=>Item#length}","point Result=coordinate(x:Chosen,y:100)"],5],
   ["overloaded polar point",["point Start=coordinate(x:0,y:0)","const Chosen:number=match (if(true){polar(from:Start,angle:0,distance:5)}) {none=>2 some Item=>Item#x}","point Result=coordinate(x:Chosen,y:100)"],5],
   ["overloaded polar line",["point Start=coordinate(x:0,y:0)","const Chosen:number=match (if(true){polar(start:Start,angle:0,length:5)}) {none=>2 some Item=>Item#length}","point Result=coordinate(x:Chosen,y:100)"],5],
   ["inner geometry match source",["const Input:point?=coordinate(x:5,y:99)","const Chosen:number=match (match Input {none=>none some Inner=>Inner}) {none=>2 some Item=>Item#x}","point Result=coordinate(x:Chosen,y:100)"],5],
   ["indexed geometry collection",["point Start=coordinate(x:0,y:99)","point End=coordinate(x:5,y:99)","const Points:point[]=[Start,End]","const Chosen:number=match (if(true){Points[1]}) {none=>2 some Item=>Item#x}","point Result=coordinate(x:Chosen,y:100)"],5],
   ["indexed generated point",["for i in range(min:0,max:1,step:1){","point G=coordinate(x:i+4,y:99)","}","const Chosen:number=match (if(true){G[1]}) {none=>2 some Item=>Item#x}","point Result=coordinate(x:Chosen,y:100)"],5],
   ["indexed generated line endpoint",["for i in range(min:0,max:1,step:1){","line G=segment(start:(0,i),end:(4+i,99))","}","const Chosen:number=match (if(true){G[1]#end}) {none=>2 some Item=>Item#x}","point Result=coordinate(x:Chosen,y:100)"],5],
   ["captured indexed geometry collection",["point Start=coordinate(x:0,y:99)","point End=coordinate(x:5,y:99)","const Points:point[]=[Start,End]","const Input:number?=1","const Chosen:number=match Input {none=>1 some Count=>match (if(true){Points[Count]}) {none=>2 some Item=>Item#x}}","point Result=coordinate(x:Chosen,y:100)"],5],
   ["inner scalar binder shadows outer geometry",["const Input:point?=coordinate(x:5,y:99)","const Original:number?=2","const Chosen:number=match Input {none=>0 some Item=>match Original {none=>Item#x some Item=>match(if(Item>0){coordinate(x:Item+3,y:99)}) {none=>3 some P=>P#x}}}","point Result=coordinate(x:Chosen,y:100)"],5],
   ["outer geometry binder capture",["const Input:point?=coordinate(x:5,y:99)","const Chosen:number=match Input {none=>1 some Outer=>match (if(Outer#x>0){Outer}) {none=>2 some Item=>Item#x}}","point Result=coordinate(x:Chosen,y:100)"],5],
 ] as const)it(`${scope}: inline lexical contract ${label}`,async()=>{
    const f=fixtureFromSource(wrap(scope,[...lines]),true,true),opts=optionsFor(f);
    const results=[evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)];
    for(const [i,p] of results.entries()){
      expect(p.errors,i===0?"TS":"Rust").toEqual([]);expect(p.computedGeometry.flatMap(row=>row.kind==="point"&&row.y===100?[row.x]:[])).toEqual([expected]);
    }
 });
 it("inline lexical capture is isolated per Module instance",async()=>{
   const source=["nui 1","module Scan(Input:number?){","const Chosen:number=match Input {none=>1 some Count=>match (if(Count>0){coordinate(x:Count+4,y:99)}) {none=>2 some Item=>Item#x}}","point Result=coordinate(x:Chosen,y:100)","export {Result}","}","instance One=Scan(Input:2)","instance Two=Scan(Input:7)","instance Three=Scan(Input:none)","instance Four=Scan(Input:0)"].join("\n");
   const f=fixtureFromSource(source,true,true),opts=optionsFor(f);
   for(const [i,p] of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)].entries()){
    expect(p.errors,i===0?"TS":"Rust").toEqual([]);expect(p.computedGeometry.flatMap(row=>row.kind==="point"&&row.y===100?[row.x]:[])).toEqual([6,11,1,2]);
   }
 });

 for(const scope of ["Root","Example","Module"])it(`${scope}: inline operand reevaluates for each loop frame`,async()=>{
    const f=fixtureFromSource(wrap(scope,["for i in range(min:0,max:2,step:1){","const Input:number?=i","const Chosen:number=match Input {none=>1 some Count=>match (if(Count>0){coordinate(x:Count+4,y:99)}) {none=>2 some Item=>Item#x}}","point Result=coordinate(x:Chosen,y:100)","}"]),true,true),opts=optionsFor(f);
    const results=[evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)];
    for(const [i,p] of results.entries()){
      expect(p.errors,i===0?"TS":"Rust").toEqual([]);expect(p.computedGeometry.flatMap(row=>row.kind==="point"&&row.y===100?[row.x]:[]).sort((a,b)=>a-b)).toEqual([2,5,6]);
    }
 });
 it("const instance demands only the reached inline optional geometry",async()=>{
   const source=["nui 1","module Scan(Input:number?){","const Zero:number=0","const Chosen:number=match Input {none=>1 some Count=>match (if(Count>0){coordinate(x:Count+4,y:99)}) {none=>2 some Item=>Item#x}}","point Unused=coordinate(x:1/Zero,y:88)","export {Chosen}","}","const instance One=Scan(Input:2)","const instance Two=Scan(Input:none)","point Result=coordinate(x:One.Chosen,y:Two.Chosen)"].join("\n");
   const f=fixtureFromSource(source,true,true),opts=optionsFor(f);
   for(const [i,p] of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)].entries()){
    expect(p.errors,i===0?"TS":"Rust").toEqual([]);expect(p.computedGeometry.flatMap(row=>row.kind==="point"&&row.name==="Result"?[[row.x,row.y]]:[])).toEqual([[6,1]]);
   }
 });
 for(const scope of ["Root","Example","Module"])it(`${scope}: reached invalid inline geometry is not none`,async()=>{
    const f=fixtureFromSource(wrap(scope,["const Zero:number=0","const Chosen:number=match (if(true){coordinate(x:1/Zero,y:99)}) {none=>2 some Item=>Item#x}","point Result=coordinate(x:Chosen,y:100)"]),true,true),opts=optionsFor(f);
    for(const p of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
      expect(p.errors.length).toBeGreaterThan(0);expect(p.computedGeometry.filter(row=>row.kind==="point"&&row.y===100)).toEqual([]);
    }
 });

 for(const scope of ["Root","Example","Module"])it(`${scope}: named optional match in loop control`,async()=>{
    const f=fixtureFromSource(wrap(scope,["for i in range(min:0,max:2,step:1){","const Input:number?=i","const Chosen:number=match Input {none=>1 some Count=>Count+4}","point Result=coordinate(x:Chosen,y:100)","}"]),true,true),opts=optionsFor(f);
    for(const [i,p] of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)].entries()){
      expect(p.errors,i===0?"TS":"Rust").toEqual([]);expect(p.computedGeometry.flatMap(row=>row.kind==="point"&&row.y===100?[row.x]:[]).sort((a,b)=>a-b)).toEqual([4,5,6]);
    }
 });

 it("saved Module inline geometry captures are independent per instance",async()=>{
  const definition=["nui 1","export module Scan(Input:number?){","const Chosen:number=match Input {none=>1 some Count=>match (if(Count>0){coordinate(x:Count+4,y:99)}) {none=>2 some Item=>Item#x}}","point Result=coordinate(x:Chosen,y:100)","export {Result}","}"].join("\n");
  const source=["nui 1",'import "./provider.nui" as lib',"instance One=lib::Scan(Input:2)","instance Two=lib::Scan(Input:7)","instance Three=lib::Scan(Input:none)"].join("\n");
  const root={kind:"root-current" as const,sourceRevision:1,normalizedSource:source,documentId:documentIdFromHost("file:///3123/inline-root.nui")};
  const graph=await buildMultiDocumentImportGraph({root,stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],
    loader:{loadSavedDependency:async(_importer,request)=>request==="./provider.nui"?{status:"loaded",snapshot:{kind:"dependency-saved",documentId:documentIdFromHost("file:///3123/provider.nui"),savedSourceFingerprint:savedSourceFingerprintFromHost("3123-inline-provider"),normalizedSource:definition}}:{status:"failed",reason:"missing"}}});
  const artifact=graph.nodes.get(root.documentId)!.artifact,context=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}));
  expect(context.valid).toBe(true);
  const compiled=compileDslDocument(source,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:root.sourceRevision,moduleRuntimeContext:context,namespaceTransition:true,stagedRootScalarReferenceRoles:true});
  expect(compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  const elements=compiled.document!.elements,options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document!.evaluationLimitIndex});
  for(const p of [evaluateElementsReferencePayload(elements,options),await rust.evaluate(elements,options)]){
   expect(p.errors).toEqual([]);expect(p.computedGeometry.flatMap(row=>row.kind==="point"&&row.y===100?[row.x]:[])).toEqual([6,11,1]);
  }
 });
 for(const scope of ["Root","Example","Module"])it(`${scope}: named optional geometry match in loop control`,async()=>{
    const f=fixtureFromSource(wrap(scope,["const Input:point?=coordinate(x:4,y:99)","for i in range(min:0,max:2,step:1){","const Chosen:number=match Input {none=>2 some Item=>Item#x+i}","point Result=coordinate(x:Chosen,y:100)","}"]),true,true),opts=optionsFor(f);
    for(const [i,p] of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)].entries()){
      expect(p.errors,i===0?"TS":"Rust").toEqual([]);expect(p.computedGeometry.flatMap(row=>row.kind==="point"&&row.y===100?[row.x]:[]).sort((a,b)=>a-b)).toEqual([4,5,6]);
    }
 });

 for(const scope of ["Root","Example","Module"])for(const [label,extra,expr,expected] of [
 ["conditional explicit none",[],"match (if(true){End}else{none}) {none=>2 some Item=>Item#x}",5],
 ["conditional false bad constructor",[],"match (if(false){coordinate(x:1/Zero,y:99)}) {none=>2 some Item=>Item#x}",2],
 ["named condition builtin control",["const P:point?=if(distance(Start,End)>1){End}"],"match P {none=>2 some Item=>Item#x}",5],
 ["named endpoint control",["const P:point?=if(true){Axis#end}"],"match P {none=>2 some Item=>Item#x}",5],
 ["condition builtin",[],"match (if(distance(Start,End)>1){End}) {none=>2 some Item=>Item#x}",5],
 ["endpoint branch",[],"match (if(true){Axis#end}) {none=>2 some Item=>Item#x}",5],
 ["nested geometry binder endpoint",["const L:line?=Axis"],"match L {none=>0 some Outer=>match (if(true){Outer#end}) {none=>2 some Item=>Item#x}}",5],
 ["nested geometry binder conditional builtin",["const Input:point?=End"],"match Input {none=>0 some Outer=>match (if(distance(Start,Outer)>1){Outer}) {none=>2 some Item=>Item#x}}",5],
 ["nested geometry binder constructed offset",["const Input:point?=End"],"match Input {none=>0 some Outer=>match (if(Outer#x>1){offset(from:Outer,dx:2,dy:0)}) {none=>2 some Item=>Item#x}}",7],
 ["two inline same spelling",[],"(match (if(true){End}) {none=>2 some Item=>Item#x})+(match (if(true){Start}) {none=>2 some Item=>Item#x})",5],
 ["nested inline geometry with distinct locals",["const Input:number?=2","const Other:number?=3"],"match Input {none=>1 some N=>match Other {none=>1 some M=>match (if(N>0){coordinate(x:N+M,y:99)}) {none=>2 some N=>N#x+M}}}",8],
 ["condition optional if nested branch",[],"match (if(true){if(true){End}}) {none=>2 some Item=>Item#x}",5],
 ["geometry branch nested condition builtin",[],"match (if(distance(Start,End)>0){coordinate(x:7,y:99)}) {none=>2 some Item=>Item#x}",7]
 ] as const)it("inline match regression "+scope+" "+label,async()=>{
  const body=["point Start=coordinate(x:0,y:99)","point End=coordinate(x:5,y:99)","line Axis=segment(start:Start,end:End)","const Zero:number=0",...extra,"const X:number="+expr,"point Result=coordinate(x:X,y:100)"];
  const f=fixtureFromSource(wrap(scope,body),true,true),opts=optionsFor(f);
  expect(f.compiled!.doc.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  const ts=evaluateElementsReferencePayload(f.elements,opts),rs=await rust.evaluate(f.elements,opts);
  for(const p of [ts,rs]){
   expect(p.errors).toEqual([]);expect(p.computedGeometry.flatMap(row=>row.kind==="point"&&row.y===100?[row.x]:[])).toEqual([expected]);
  }
 },60000);


 for(const scope of ["Root","Example","Module"])for(const [label,geometry,receiver,expression] of [
 ["bare",["point Item=coordinate(x:5,y:99)"],"Item","Item"],
 ["endpoint",["line L=segment(start:(0,0),end:(5,99))"],"L","L#end"],
 ["array",["point Start=coordinate(x:0,y:99)","point End=coordinate(x:5,y:99)","const Points:point[]=[Start,End]"],"Points","Points[1]"],
 ["generated",["for i in range(min:0,max:1,step:1){","point G=coordinate(x:i+4,y:99)","}"],"G","G[1]"],
 ] as const)it(scope+" rejects wrong local receiver "+label,()=>{
    const source=wrap(scope,[...geometry,"const Input:number?=2","const X:number=match Input {none=>0 some "+receiver+"=>match (if(true){"+expression+"}) {none=>2 some Result=>Result#x}}","point Final=coordinate(x:X,y:100)"]);
    expect(()=>fixtureFromSource(source,true,true)).toThrow(/parity source failed to compile/);
 });

});
