import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {fixtureFromSource,optionsFor,createRustStdioParityClient} from "./evaluationParitySupport";
import {buildRecordImport} from "./issue1439Support";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
const source=(scope:"root"|"example"|"module",lines:string[])=>["nui 1","record Q(n:number)","record P(q:Q,v:number)",...(scope==="root"?lines:[scope==="module"?"module Scan(){":"example {",...lines,"}",...(scope==="module"?["instance One=Scan()"]:[])])].join("\n");
describe("#3164 nested nominal Record map member",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string")throw Error("missing prebuilt Rust evaluator");
  rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
 },120000);
 afterAll(()=>rust?.dispose());
 for(const scope of ["root","example","module"] as const)for(const preserve of [true,false])it(`${scope} preserve=${preserve}`,async()=>{
  const f=fixtureFromSource(source(scope,["const B:P[]=[P(q:Q(n:5),v:11),P(q:Q(n:9),v:17)]",`const C:P[]=for p in B {P(q:${preserve?"p.q":"Q(n:4)"},v:p.v)}`,"point R=coordinate(x:C[0].q.n,y:C[1].q.n)"]),true,true),opts=optionsFor(f);
  for(const payload of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
   expect(payload.errors).toEqual([]);
   expect(payload.computedGeometry.find(g=>g.kind==="point"&&g.name==="R")).toMatchObject({x:preserve?5:4,y:preserve?9:4});
  }
 });
 for(const scope of ["root","example","module"] as const)it(`direct nested map result ${scope}`,async()=>{
  const f=fixtureFromSource(source(scope,["const B:P[]=[P(q:Q(n:5),v:11),P(q:Q(n:9),v:17)]","const C:Q[]=for p in B {p.q}","point R=coordinate(x:C[0].n,y:C[1].n)"]),true,true),opts=optionsFor(f);
  for(const payload of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
   expect(payload.errors).toEqual([]);
   expect(payload.computedGeometry.find(g=>g.kind==="point"&&g.name==="R")).toMatchObject({x:5,y:9});
  }
 });
 for(const scope of ["root","example","module"] as const)it(`arbitrary-depth whole Record field projection ${scope}`,async()=>{
  const raw=source(scope,[
    "const B:O[]=[O(p:P(q:Q(n:23),v:1)),O(p:P(q:Q(n:41),v:2))]",
    "const C:Q[]=for o in B {o.p.q}",
    "point R=coordinate(x:C[1].n,y:C[0].n)"]).replace("record P(q:Q,v:number)","record P(q:Q,v:number)\nrecord O(p:P)");
  const f=fixtureFromSource(raw,true,true),opts=optionsFor(f);
  for(const payload of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
   expect(payload.errors).toEqual([]);
   expect(payload.computedGeometry.find(g=>g.kind==="point"&&g.name==="R")).toMatchObject({x:41,y:23});
  }
 });
 for(const scope of ["root","example","module"] as const)it(`optional nominal Record field projection ${scope}`,async()=>{
  const raw=source(scope,[
    "const B:P[]=[P(q:Q(n:23),v:5),P(q:none,v:9)]",
    "const C:P[]=for p in B {P(q:p.q,v:p.v)}",
    "point R=coordinate(x:C[0].v,y:C[1].v)"]).replace("record P(q:Q,v:number)","record P(q:Q?,v:number)");
  const f=fixtureFromSource(raw,true,true),opts=optionsFor(f);
  const semantic=f.compiled?.doc.moduleSemanticAnalysis;
  const mapped=(scope==="module"?semantic?.definitions.flatMap(definition=>definition.mappedRecordCollectionBodies??[]):semantic?.mappedRecordCollectionBodies)?.[0]?.expression;
  expect(mapped?.kind).toBe("constructor");
  if(mapped?.kind!=="constructor")throw Error("missing whole record projection");
  expect(mapped.constructor.fields.find(field=>field.fieldName==="q")?.valueExpression).toMatchObject({
    kind:"record",expression:{kind:"reference",reference:{resolution:"resolved",target:{kind:"recordValueForBinder"},
      valueType:{kind:"optional",valueType:{kind:"record",name:"Q"}},fieldProjection:{fields:[{identity:{fieldIndex:0}}]}}}
  });
  for(const payload of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
   expect(payload.errors).toEqual([]);
   expect(payload.computedGeometry.find(g=>g.kind==="point"&&g.name==="R")).toMatchObject({x:5,y:9});
  }
  const required=raw.replace("const C:P[]=for p in B {P(q:p.q,v:p.v)}","const C:Q[]=for p in B {p.q}")
    .replace("x:C[0].v,y:C[1].v","x:C[0].n,y:C[1].n");
  expect(()=>fixtureFromSource(required,true,true)).toThrow(/module-record-reference-invalid/);
 });
 for(const scope of ["root","example","module"] as const)it(`nested projected array contents ${scope}`,async()=>{
  const body=["record Q(xs:number[],n:number)","record P(q:Q,v:number)","const B:P[]=[P(q:Q(xs:[5,7],n:1),v:11),P(q:Q(xs:[9,13],n:2),v:17)]","const C:P[]=for p in B {P(q:p.q,v:p.v)}","point R=coordinate(x:C[0].q.xs[1],y:C[1].q.xs[1])"];
  const raw=["nui 1",...body.slice(0,2),...(scope==="root"?body.slice(2):[scope==="module"?"module Scan(){":"example {",...body.slice(2),"}",...(scope==="module"?["instance One=Scan()"]:[])])].join("\n");
  const f=fixtureFromSource(raw,true,true),opts=optionsFor(f);
  for(const payload of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
   expect(payload.errors).toEqual([]);
   expect(payload.computedGeometry.find(g=>g.kind==="point"&&g.name==="R")).toMatchObject({x:7,y:13});
  }
 });
 it("saved imported nominal types and multiple actual Module instances",async()=>{
  const provider="nui 1\nexport record Q(xs:number[],n:number)\nexport record P(q:Q,v:number)";
  const library=["nui 1",'import "./types.nui" as t',"export module Scan(N:number){","const B:t::P[]=[t::P(q:t::Q(xs:[N,N+1],n:N),v:11)]","const C:t::P[]=for p in B {t::P(q:p.q,v:p.v)}","point R=coordinate(x:C[0].q.n,y:C[0].q.xs[1])","export {R}","}"].join("\n");
  const root=["nui 1",'import "./lib.nui" as l',"instance A=l::Scan(N:5)","instance B=l::Scan(N:19)"].join("\n");
  const {compiled,errors}=await buildRecordImport(root,{"lib.nui":library,"types.nui":provider},undefined,true);
  expect(errors).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("invalid saved graph");
  const elements=compiled.document.elements,opts=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
  for(const payload of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
   expect(payload.errors).toEqual([]);
   expect(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name==="R"?[[g.x,g.y]]:[])).toEqual([[5,6],[19,20]]);
  }
 });
 for(const scope of ["root","example","module"] as const)it(`scalar field is not a nested Record ${scope}`,()=>{
   expect(()=>fixtureFromSource(source(scope,["const B:P[]=[P(q:Q(n:5),v:11)]","const C:P[]=for p in B {P(q:p.v,v:p.v)}","point R=coordinate(x:C[0].q.n,y:0)"]),true,true)).toThrow(/module-record-reference-invalid/);
 });
 it("same-spelled nominal nested Record from another document is rejected",async()=>{
   const saved={"a.nui":"nui 1\nexport record Q(n:number)","b.nui":"nui 1\nexport record Q(n:number)"};
   const {errors}=await buildRecordImport(["nui 1",'import "./a.nui" as a','import "./b.nui" as b',"record P(q:a::Q,v:number)","record Other(q:b::Q,v:number)","const B:P[]=[P(q:a::Q(n:5),v:11)]","const C:Other[]=for p in B {Other(q:p.q,v:p.v)}","point R=coordinate(x:C[0].q.n,y:0)"].join("\n"),saved,undefined,true);
   expect(errors.length).toBeGreaterThan(0);
 });
});
