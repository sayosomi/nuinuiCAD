import {dirname,join} from "node:path";
import {fileURLToPath} from "node:url";
import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {compileDslDocument,createModuleRuntimeContext} from "@nuinuicad/nui-language";
import {analyzeMultiDocumentModuleSemantics,buildMultiDocumentImportGraph,documentIdFromHost,moduleDeclarationContributor,savedSourceFingerprintFromHost} from "@nuinuicad/nui-language/workspace";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {createRustStdioParityClient,fixtureFromSource,optionsFor} from "./evaluationParitySupport";
const repoRoot=join(dirname(fileURLToPath(import.meta.url)),"..");
const wrap=(scope:string,lines:readonly string[])=>["nui 1","record Pack(xs:number[],value:number)",...(scope==="Root"?lines:[scope==="Example"?"example {":"module Pattern(){",...lines,"}",...(scope==="Module"?["instance One=Pattern()"]:[])])].join("\n");
const setup=["const I:number=1","const J:number=0","const Items:Pack[]=[Pack(xs:[2,3],value:3),Pack(xs:[7,8],value:8)]","const Other:Pack[]=[Pack(xs:[10,11],value:11)]"];
describe("#3149 selected Record collection member field contents",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{const binary=inject("rustStdioParityBinaryPath" as never) as unknown;if(typeof binary!=="string"||!binary)throw Error("missing Rust binary");rust=createRustStdioParityClient(repoRoot,{prebuiltBinaryPath:binary});},120000);
 afterAll(()=>rust?.dispose());
 for(const scope of ["Root","Example","Module"])for(const [label,lines,expr,expected] of [
 ["if true",["const Choice:Pack[]=if(true){Items}else{Other}"],"Choice[I].xs[1]",8],
 ["if false",["const Choice:Pack[]=if(false){Items}else{Other}"],"Choice[J].xs[1]",11],
 ["if fixed",["const Choice:Pack[]=if(true){Items}else{Other}"],"Choice[1].xs[1]",8],
 ["inline literal",["const Choice:Pack[]=if(false){Items}else{[Pack(xs:[20,21],value:21)]}"],"Choice[J].xs[1]",21],
 ["nested alias",["const A:Pack[]=if(false){Items}else{Other}","const Choice:Pack[]=if(true){A}else{Items}"],"Choice[J].xs[1]",11],
 ["optional match",["const K:number?=5","const Choice:Pack[]=match K {none=>Other some N=>if(N>0){Items}else{Other}}"],"Choice[I].xs[1]",8],
 ["optional no value",["const K:number?=none","const Choice:Pack[]=match K {none=>Other some N=>Items}"],"Choice[J].xs[1]",11],
 ["coalesce some",["const Maybe:Pack[]?=if(true){Items}","const Choice:Pack[]=Maybe ?? Other"],"Choice[I].xs[1]",8],
 ["coalesce none",["const Maybe:Pack[]?=if(false){Items}","const Choice:Pack[]=Maybe ?? Other"],"Choice[J].xs[1]",11],
 ["mapped field",["const A:Pack[]=if(true){Items}else{Other}","const Choice:Pack[]=for p in A {Pack(xs:p.xs,value:p.value)}"],"Choice[I].xs[1]",8],
 ["local outer selector",["const Opt:number?=1","const Choice:Pack[]=if(true){Items}else{Other}"],"match Opt {none=>0 some N=>Choice[N].xs[J+1]}",8],
 ["selected source shorter",["const Choice:Pack[]=if(false){Items}else{Other}"],"Choice[I].xs[1]",null],
 ["coalesce left short does not use right",["const Maybe:Pack[]?=Other","const Choice:Pack[]=Maybe ?? Items"],"Choice[I].xs[1]",null],
 ["mapped output shorter",["const A:Pack[]=if(false){Items}else{Other}","const Choice:Pack[]=for p in A {Pack(xs:[42,43],value:1)}"],"Choice[I].xs[1]",null]
 ] as const)it(scope+": "+label,async()=>{
   const f=fixtureFromSource(wrap(scope,[...setup,...lines,`point Result=coordinate(x:${expr},y:100)`]),true,true),opts=optionsFor(f);
   for(const [i,p] of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)].entries()){
      if(expected===null){expect(p.errors.length).toBeGreaterThan(0);expect(p.computedGeometry.filter(row=>row.kind==="point"&&row.y===100)).toEqual([]);}
      else{expect(p.errors,i===0?"TS":"Rust").toEqual([]);expect(p.computedGeometry.flatMap(row=>row.kind==="point"&&row.y===100?[row.x]:[])).toEqual([expected]);}
   }
 });
 it.each(["if(true){Items}else{Other}","Maybe ?? Other","match Flag {none=>Other some Chosen=>if(Chosen>0){Items}else{Other}}"])("saved Module receives conditional Record array (%s) and selects independent branches",async callerExpression=>{
  const definition=["nui 1","export record Pack(xs:number[],value:number)","export module Scan(Items:Pack[],Other:Pack[],On:boolean,I:number){",
   "const Choice:Pack[]=if(On){Items}else{Other}","point Result=coordinate(x:Choice[I].xs[1],y:100)","export {Result}","}"].join("\n");
  const source=["nui 1",'import "./provider.nui" as lib',"const A:lib::Pack=lib::Pack(xs:[2,3],value:3)","const B:lib::Pack=lib::Pack(xs:[7,8],value:8)",
   "const C:lib::Pack=lib::Pack(xs:[10,11],value:11)","const Items:lib::Pack[]=[A,B]","const Other:lib::Pack[]=[C]",
   "const Maybe:lib::Pack[]?=Items","const Flag:number?=1",`const Alias:lib::Pack[]=${callerExpression}`,"instance One=lib::Scan(Items:Alias,Other:Other,On:true,I:1)","instance Two=lib::Scan(Items:Alias,Other:Other,On:false,I:0)"].join("\n");
  const root={kind:"root-current" as const,sourceRevision:1,normalizedSource:source,documentId:documentIdFromHost("file:///3149/root.nui")};
  const graph=await buildMultiDocumentImportGraph({root,stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],loader:{loadSavedDependency:async(_importer,request)=>request==="./provider.nui"?{status:"loaded",snapshot:{kind:"dependency-saved",documentId:documentIdFromHost("file:///3149/provider.nui"),savedSourceFingerprint:savedSourceFingerprintFromHost("3149-provider"),normalizedSource:definition}}:{status:"failed",reason:"missing"}}});
  const artifact=graph.nodes.get(root.documentId)!.artifact,context=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}));
  expect(context.valid,JSON.stringify([...context.analysis.analysesByDocument.values()].map(a=>a.diagnostics))).toBe(true);
  const compiled=compileDslDocument(source,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:root.sourceRevision,moduleRuntimeContext:context,namespaceTransition:true,stagedRootScalarReferenceRoles:true});
  expect(compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  const elements=compiled.document!.elements,opts=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document!.evaluationLimitIndex});
  for(const [i,p] of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)].entries()){
   expect(p.errors,i===0?"TS":"Rust").toEqual([]);expect(p.computedGeometry.flatMap(row=>row.kind==="point"&&row.y===100?[row.x]:[])).toEqual([8,11]);
  }
 });
 for(const scope of ["Root","Example","Module"])for(const [label,lines,expr,expected] of [
 ["map constructed field uses selected record scalar",["const A:Pack[]=if(false){Items}else{Other}","const Choice:Pack[]=for p in A {Pack(xs:[p.value,p.value+1],value:p.value)}"],"Choice[J].xs[1]",12],
 ["branch map anonymous",["const Choice:Pack[]=if(false){Items}else{for p in Other {Pack(xs:p.xs,value:p.value)}}"],"Choice[J].xs[1]",11],
 ["invalid not selected",["const Bad:Pack[]=[Pack(xs:[1/0],value:0)]","const Choice:Pack[]=if(true){Items}else{Bad}"],"Choice[I].xs[1]",8],
 ["coalesce empty left stays selected",["const Maybe:Pack[]?=[]","const Choice:Pack[]=Maybe ?? Items"],"Choice[I].xs[1]",null],
 ["nested optional alias binder",["const Maybe:Pack[]?=Items","const Choice:Pack[]=match Maybe {none=>Other some Picked=>Picked}"],"Choice[I].xs[1]",8],
 ] as const)it(scope+" stronger "+label,async()=>{
   const f=fixtureFromSource(wrap(scope,[...setup,...lines,`point Result=coordinate(x:${expr},y:100)`]),true,true),opts=optionsFor(f);
   for(const [i,p] of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)].entries()){
      if(expected===null){expect(p.errors.length).toBeGreaterThan(0);expect(p.computedGeometry.filter(row=>row.kind==="point"&&row.y===100)).toEqual([]);}
      else{expect(p.errors,i===0?"TS":"Rust").toEqual([]);expect(p.computedGeometry.flatMap(row=>row.kind==="point"&&row.y===100?[row.x]:[])).toEqual([expected]);}
   }
 });

});
