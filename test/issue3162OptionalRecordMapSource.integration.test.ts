import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {fixtureFromSource,optionsFor,createRustStdioParityClient} from "./evaluationParitySupport";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {buildRecordImport} from "./issue1439Support";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";

const record="record P(v:number)";
const source=(scope:"root"|"example"|"module",lines:string[])=>["nui 1",record,...(scope==="root"?lines:[scope==="module"?"module Scan(){":"example {",...lines,"}",...(scope==="module"?["instance One=Scan()"]:[])])].join("\n");
describe("#3162 optional Record collection map source binder",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string")throw Error("missing prebuilt Rust evaluator");
  rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
 },120000);
 afterAll(()=>rust?.dispose());
 for(const scope of ["root","example","module"] as const)for(const present of [true,false])for(const shadow of [true,false])it(`${scope} selected=${present} shadow=${shadow}`,async()=>{
  const lines=[...(shadow?["const X:P[]=[P(v:90)]"]:[]),"const A:P[]=[P(v:3)]","const B:P[]=[P(v:11),P(v:17)]",`const K:P[]?=if(${present}){B}`,"const C:P[]=match K {none=>A some X=>for p in X {P(v:p.v)}}","point R=coordinate(x:C[0].v,y:C.length)"];
  const f=fixtureFromSource(source(scope,lines),true,true),opts=optionsFor(f);
  for(const payload of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
   expect(payload.errors).toEqual([]);
   expect(payload.computedGeometry.find(g=>g.kind==="point"&&g.name==="R")).toMatchObject({x:present?11:3,y:present?2:1});
  }
 });
 for(const scope of ["root","example","module"] as const)it(`${scope} present empty does not use outer source or inactive fallback`,async()=>{
  const f=fixtureFromSource(source(scope,["const X:P[]=[P(v:90)]","const A:P[]=[P(v:3)]","const B:P[]=[]","const K:P[]?=if(true){B}","const C:P[]=match K {none=>for p in A {P(v:1/0)} some X=>for p in X {P(v:p.v)}}","point R=coordinate(x:C.length,y:1)"]),true,true),opts=optionsFor(f);
  for(const payload of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
   expect(payload.errors).toEqual([]);
   expect(payload.computedGeometry.find(g=>g.kind==="point"&&g.name==="R")).toMatchObject({x:0,y:1});
  }
 });
 for(const scope of ["root","example","module"] as const)it(`${scope} scalar binder cannot fall through to outer collection`,()=>{
  const raw=source(scope,["const X:P[]=[P(v:90)]","const A:P[]=[P(v:3)]","const K:number?=11","const C:P[]=match K {none=>A some X=>for p in X {P(v:p.v)}}"]);
  expect(()=>fixtureFromSource(raw,true,true)).toThrow(/array-reference-not-array/);
 });
 it("saved Module uses each actual optional collection independently",async()=>{
  const lib=["nui 1",record,"export module Scan(Select:boolean,N:number){","const X:P[]=[P(v:90)]","const A:P[]=[P(v:3)]","const B:P[]=[P(v:N)]","const K:P[]?=if(Select){B}","const C:P[]=match K {none=>A some X=>for p in X {P(v:p.v)}}","point R=coordinate(x:C[0].v,y:1)","export {R}","}"].join("\n");
  const root=["nui 1",'import "./lib.nui" as lib',"instance A=lib::Scan(Select:false,N:10)","instance B=lib::Scan(Select:true,N:20)","instance C=lib::Scan(Select:true,N:30)"].join("\n");
  const {compiled,errors}=await buildRecordImport(root,{"lib.nui":lib},undefined,true);
  expect(errors).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("invalid saved Module");
  const elements=compiled.document.elements,opts=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
  for(const payload of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
   expect(payload.errors).toEqual([]);
   expect(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name==="R"?[[g.x,g.y]]:[])).toEqual([[3,1],[20,1],[30,1]]);
  }
 });
});
