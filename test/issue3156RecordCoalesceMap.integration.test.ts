import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {fixtureFromSource,optionsFor,createRustStdioParityClient} from "./evaluationParitySupport";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {buildRecordImport} from "./issue1439Support";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
const record="record Pack(xs:number[],value:number)";
const src=(scope:"root"|"example"|"module",lines:string[])=>["nui 1",record,...(scope==="root"?lines:[scope==="module"?"module Scan(){":"example {",...lines,"}",...(scope==="module"?["instance One=Scan()"]:[])])].join("\n");
describe("#3156 anonymous Record map coalesce",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{
   const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
   if(typeof binary!=="string")throw Error("missing prebuilt Rust evaluator");
   rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
 },120000);
 afterAll(()=>rust?.dispose());
 for(const scope of ["root","example","module"] as const)for(const present of [true,false])for(const named of [true,false])it(`${scope} selected=${present} named=${named}`,async()=>{
  const expression="for p in Other {Pack(xs:p.xs,value:p.value)}";
  const lines=["const Items:Pack[]=[Pack(xs:[2,3],value:3)]","const Other:Pack[]=[Pack(xs:[10,11],value:11)]",`const Maybe:Pack[]?=if(${present}){Items}`,...(named?[`const Map:Pack[]=${expression}`]:[]),`const Choice:Pack[]=Maybe ?? ${named?"Map":expression}`,"point Result=coordinate(x:Choice[0].value,y:Choice[0].xs[1])"];
  const f=fixtureFromSource(src(scope,lines),true,true),opts=optionsFor(f);
  for(const payload of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
   expect(payload.errors).toEqual([]);
   expect(payload.computedGeometry.find(g=>g.kind==="point"&&g.name==="Result")).toMatchObject({x:present?3:11,y:present?3:11});
  }
 });
 for(const scope of ["root","example","module"] as const)it(`present empty and unselected divide by zero stay lazy (${scope})`,async()=>{
  const f=fixtureFromSource(src(scope,["const Items:Pack[]=[]","const Other:Pack[]=[Pack(xs:[10,11],value:11)]","const Maybe:Pack[]?=if(true){Items}",
   "const Choice:Pack[]=Maybe ?? for p in Other {Pack(xs:[1/0],value:1/0)}","point Result=coordinate(x:Choice.length,y:0)"]),true,true),opts=optionsFor(f);
  for(const payload of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
   expect(payload.errors).toEqual([]);
   expect(payload.computedGeometry.find(g=>g.kind==="point"&&g.name==="Result")).toMatchObject({x:0,y:0});
  }
 });
 it("saved Module chooses each actual input independently",async()=>{
   const lib=["nui 1",record,"export module Scan(Select:boolean,N:number){","const Items:Pack[]=[Pack(xs:[2,3],value:3)]","const Other:Pack[]=[Pack(xs:[N,N+1],value:N+1)]",
     "const Maybe:Pack[]?=if(Select){Items}","const Choice:Pack[]=Maybe ?? for p in Other {Pack(xs:p.xs,value:p.value)}","point Result=coordinate(x:Choice[0].value,y:Choice[0].xs[1])","export {Result}","}"].join("\n");
   const root=["nui 1",'import "./lib.nui" as lib',"instance A=lib::Scan(Select:true,N:10)","instance B=lib::Scan(Select:false,N:20)","instance C=lib::Scan(Select:false,N:30)"].join("\n");
   const {compiled,errors}=await buildRecordImport(root,{"lib.nui":lib},undefined,true);
   expect(errors).toEqual([]);
   if(!isLastGoodDslDocument(compiled))throw Error("invalid saved Module");
   const elements=compiled.document.elements,opts=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
   for(const payload of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
    expect(payload.errors).toEqual([]);
    expect(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name==="Result"?[[g.x,g.y]]:[])).toEqual([[3,3],[21,21],[31,31]]);
   }
 });
 for(const scope of ["root","example","module"] as const)it(`selected empty map and invalid ordinal do not manufacture a fallback (${scope})`,async()=>{
  const declarations=["const Items:Pack[]=[Pack(xs:[2,3],value:3)]","const Other:Pack[]=[]","const Maybe:Pack[]?=if(false){Items}",
   "const Choice:Pack[]=Maybe ?? for p in Other {Pack(xs:p.xs,value:p.value)}"];
  const counted=fixtureFromSource(src(scope,[...declarations,"point Count=coordinate(x:Choice.length,y:0)"]),true,true),countOpts=optionsFor(counted);
  for(const payload of [evaluateElementsReferencePayload(counted.elements,countOpts),await rust.evaluate(counted.elements,countOpts)]){
   expect(payload.errors).toEqual([]);
   expect(payload.computedGeometry.find(g=>g.kind==="point"&&g.name==="Count")).toMatchObject({x:0,y:0});
  }
  const selected=fixtureFromSource(src(scope,[...declarations,"point Missing=coordinate(x:Choice[0].value,y:0)"]),true,true),selectOpts=optionsFor(selected);
  for(const payload of [evaluateElementsReferencePayload(selected.elements,selectOpts),await rust.evaluate(selected.elements,selectOpts)]){
   expect(payload.computedGeometry.some(g=>g.name==="Missing")).toBe(false);
   expect(payload.errors.some(error=>error.elementName==="Missing")).toBe(true);
  }

 });

});
