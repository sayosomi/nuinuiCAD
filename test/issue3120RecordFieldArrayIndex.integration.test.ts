import {dirname,join} from "node:path";
import {fileURLToPath} from "node:url";
import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {compileDslDocument,createModuleRuntimeContext} from "@nuinuicad/nui-language";
import {analyzeMultiDocumentModuleSemantics,buildMultiDocumentImportGraph,documentIdFromHost,moduleDeclarationContributor,savedSourceFingerprintFromHost} from "@nuinuicad/nui-language/workspace";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {createRustStdioParityClient,fixtureFromSource,optionsFor} from "./evaluationParitySupport";

const repoRoot=join(dirname(fileURLToPath(import.meta.url)),"..");
const body=(expression:string, optional="1")=>[
  `const Optional:number?=${optional}`,
  "const I:number=1",
  "const J:number=0",
  "const Values:number[]=[7,8]",
  "point Start=coordinate(x:0,y:0)",
  "point End=coordinate(x:1,y:0)",
  "const Items:Pack[]=[Pack(xs:[2,3],ys:[10,11]),Pack(xs:[7,8],ys:[20,21])]",
  `point Result=coordinate(x:${expression},y:100)`
];
const wrap=(scope:string,lines:string[])=>["nui 1","record Pack(xs:number[],ys:number[])",...(scope==="Root"?lines:[scope==="Example"?"example {":"module Pattern(){",...lines,"}",...(scope==="Module"?["instance One=Pattern()"]:[])])].join("\n");
describe("#3120 typed Record array member's owned array field",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string"||!binary)throw new Error("missing immutable Rust stdio");
  rust=createRustStdioParityClient(repoRoot,{prebuiltBinaryPath:binary});
 },120000);
 afterAll(()=>rust?.dispose());
 for(const scope of ["Root","Example","Module"])for(const [expression,expected,optional] of [
  ["Items[1].xs[1]",8,"1"],
  ["match Optional {none=>0 some Bound=>Items[1].xs[1]}",8,"1"],
  ["match Optional {none=>0 some Bound=>Items[1].xs[1]}",0,"none"],
  ["Items[0].xs[1]",3,"1"],
  ["Items[I].xs[J+1]",8,"1"],
  ["Items[J].ys[I]",11,"1"],
  ["Items[distance(Start,End)].xs[1]",8,"1"],
  ["Items[match Optional {none=>0 some Bound=>distance(Start,End)+Bound-1}].xs[1]",8,"1"],
  ["Items[I].xs[1]+Items[J].ys[1]",19,"1"],
  ["Items[I].xs[1]+Items[J].xs[1]",11,"1"],
  ["if (true) {Items[I].xs[1]} else {Items[99].ys[6]}",8,"1"],
  ["match Optional {none=>0 some Bound=>Items[Bound].xs[1]}",8,"1"],
  ["Values[1]",8,"1"]
 ] as const)it(`${scope}: ${expression}/${optional}`,async()=>{
  const f=fixtureFromSource(wrap(scope,body(expression,optional)),true,true),options=optionsFor(f);
  expect(f.compiled!.doc.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  for(const p of [evaluateElementsReferencePayload(f.elements,options),await rust.evaluate(f.elements,options)]){
   expect(p.errors).toEqual([]);
   expect(p.computedGeometry.flatMap(row=>row.kind==="point"&&row.y===100?[row.x]:[])).toEqual([expected]);
  }
 },60000);
 it.each(["Root","Example","Module"])("distinct authored dynamic selectors at identical relative spans %s",async scope=>{
  const lines=body("Items[I].xs[1]").slice(0,-1);
  lines.push("point First=coordinate(x:Items[I].xs[1],y:100)","point Other=coordinate(x:Items[J].xs[1],y:101)");
  const f=fixtureFromSource(wrap(scope,lines),true,true),options=optionsFor(f);
  for(const p of [evaluateElementsReferencePayload(f.elements,options),await rust.evaluate(f.elements,options)]){
   expect(p.errors).toEqual([]);
   expect(p.computedGeometry.flatMap(row=>row.kind==="point"&&row.y>=100?[[row.x,row.y]]:[])).toEqual([[8,100],[3,101]]);
  }
 },60000);
 for(const scope of ["Root","Example","Module"]) {
  it(`${scope}: measurement ordinal of a scalar Record field uses the same resolver`,async()=>{
   const lines=["point Start=coordinate(x:0,y:0)","point End=coordinate(x:1,y:0)",
    "const Items:Packet[]=[Packet(value:3),Packet(value:8)]","point Result=coordinate(x:Items[distance(Start,End)].value,y:100)"];
   const f=fixtureFromSource(["nui 1","record Packet(value:number)",...(scope==="Root"?lines:[scope==="Example"?"example {":"module Pattern(){",...lines,"}",...(scope==="Module"?["instance One=Pattern()"]:[])])].join("\n"),true,true),options=optionsFor(f);
   for(const payload of [evaluateElementsReferencePayload(f.elements,options),await rust.evaluate(f.elements,options)]){
    expect(payload.errors).toEqual([]);
    expect(payload.computedGeometry.flatMap(row=>row.kind==="point"&&row.y===100?[row.x]:[])).toEqual([8]);
   }
  },60000);
  it(`${scope}: record contents selection retains each iteration's local index`,async()=>{
   const lines=body("Items[I].xs[1]").slice(0,-1);
   lines.push("for i in range(min:0,max:1,step:1){"," point Result=coordinate(x:Items[i].xs[1],y:100+i)","}");
   const f=fixtureFromSource(wrap(scope,lines),true,true),options=optionsFor(f);
   for(const p of [evaluateElementsReferencePayload(f.elements,options),await rust.evaluate(f.elements,options)]){
    expect(p.errors).toEqual([]);
    expect(p.computedGeometry.flatMap(row=>row.kind==="point"&&row.y>=100?[[row.x,row.y]]:[])).toEqual([[3,100],[8,101]]);
   }
  },60000);
  it(`${scope}: the const initializer and drawable use the same selector`,async()=>{
   const lines=body("Items[I].xs[1]").slice(0,-1);
   lines.push("const V:number=match Optional {none=>0 some Bound=>Items[Bound].xs[1]}","point Result=coordinate(x:V,y:100)");
   const f=fixtureFromSource(wrap(scope,lines),true,true),options=optionsFor(f);
   for(const p of [evaluateElementsReferencePayload(f.elements,options),await rust.evaluate(f.elements,options)]){
    expect(p.errors).toEqual([]);
    expect(p.computedGeometry.flatMap(row=>row.kind==="point"&&row.y===100?[row.x]:[])).toEqual([8]);
   }
  },60000);
  it(`${scope}: mapped and alias arrays preserve field identity`,async()=>{
   const lines=body("Items[I].xs[1]").slice(0,-1);
   lines.push("const Alias:Pack[]=Items","const Mapped:Pack[]=for item in Alias { Pack(xs:item.xs,ys:item.ys) }",
    "point Result=coordinate(x:Mapped[I].xs[1]+Alias[J].ys[1],y:100)");
   const f=fixtureFromSource(wrap(scope,lines),true,true),options=optionsFor(f);
   for(const p of [evaluateElementsReferencePayload(f.elements,options),await rust.evaluate(f.elements,options)]){
    expect(p.errors).toEqual([]);
    expect(p.computedGeometry.flatMap(row=>row.kind==="point"&&row.y===100?[row.x]:[])).toEqual([19]);
   }
  },60000);
  for(const expr of ["Items[I+10].xs[0]","Items[I-2].xs[0]","Items[I/2].xs[0]","Items[I].xs[J+10]","Items[I].xs[J-1]"])
   it(`${scope}: rejects invalid selector ${expr}`,async()=>{
    let f:ReturnType<typeof fixtureFromSource>;
    try{f=fixtureFromSource(wrap(scope,body(expr)),true,true)}catch(error){expect(String(error)).toMatch(/failed to compile/);return;}
    const opts=optionsFor(f);
    for(const p of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
     expect(p.errors.length).toBeGreaterThan(0);
     expect(p.computedGeometry.filter(row=>row.kind==="point"&&row.y===100)).toEqual([]);
    }
   },60000);
  it(`${scope}: wrong index type is rejected`,()=>{
   for(const expr of ["Items[true].xs[1]","Items[1].xs[true]"])
    expect(()=>fixtureFromSource(wrap(scope,body(expr)),true,true)).toThrow(/failed to compile/);
  });
 }
 it("saved Module with nominal record array parameter selects its own field per instance",async()=>{
  const definition=["nui 1","export record Pack(xs:number[],ys:number[])","export module Scan(Items:Pack[],I:number) {",
   "point Result=coordinate(x:Items[I].xs[1],y:100)","export {Result}","}"].join("\n");
  const source=["nui 1",'import "./provider.nui" as lib',"const A:lib::Pack=lib::Pack(xs:[2,3],ys:[10,11])",
   "const B:lib::Pack=lib::Pack(xs:[7,8],ys:[20,21])","const Items:lib::Pack[]=[A,B]",
   "instance One=lib::Scan(Items:Items,I:0)","instance Two=lib::Scan(Items:Items,I:1)"].join("\n");
  const root={kind:"root-current" as const,sourceRevision:1,normalizedSource:source,documentId:documentIdFromHost("file:///3120/root.nui")};
  const graph=await buildMultiDocumentImportGraph({root,stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],
    loader:{loadSavedDependency:async(_importer,request)=>request==="./provider.nui"?{status:"loaded",snapshot:{kind:"dependency-saved",documentId:documentIdFromHost("file:///3120/provider.nui"),savedSourceFingerprint:savedSourceFingerprintFromHost("3120-provider"),normalizedSource:definition}}:{status:"failed",reason:"missing"}}});
  const artifact=graph.nodes.get(root.documentId)!.artifact,context=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}));
  expect(context.valid).toBe(true);
  const compiled=compileDslDocument(source,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:root.sourceRevision,moduleRuntimeContext:context,namespaceTransition:true,stagedRootScalarReferenceRoles:true});
  expect(compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  const elements=compiled.document!.elements,options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document!.evaluationLimitIndex});
  for(const payload of [evaluateElementsReferencePayload(elements,options),await rust.evaluate(elements,options)]){
   expect(payload.errors).toEqual([]);
   expect(payload.computedGeometry.flatMap(row=>row.kind==="point"&&row.y===100?[row.x]:[])).toEqual([3,8]);
  }
 },60000);
});
