import { afterAll,beforeAll,describe,expect,inject,it } from "vitest";
import { createRustStdioParityClient,fixtureFromSource,optionsFor } from "./evaluationParitySupport";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { buildRecordImport } from "./issue1439Support";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";

const headers=(kind:"scalar"|"array"|"mixed",depth:number)=>[
 "nui 1",`record Pack(${kind==="mixed"?"xs:number[],value:number":kind==="scalar"?"value:number":"xs:number[]"})`,
 "record Outer(inner:Pack)",...(depth===3?["record Top(outer:Outer)"]:[])
];
const body=(kind:"scalar"|"array"|"mixed",depth:number,choice:"plain"|"if"|"some"|"none",fixed:boolean,alias:boolean,read:boolean,parameter=false)=>{
 const pack=(which:"P"|"Q")=>`Pack(${kind!=="scalar"?`xs:${which==="P"?"[10,20]":"[1,2,3]"}`:""}${kind==="mixed"?",":""}${kind!=="array"?`value:${which==="P"?5:2}`:""})`;
 const outer=depth===3?"Top":"Outer";
 const wrap=(name:string)=>depth===3?`Top(outer:Outer(inner:${name}))`:`Outer(inner:${name})`;
 const name=alias?"Alias":"Selected",prefix=`${name}.${depth===3?"outer.":""}inner`;
 return [
  ...(parameter?[]:[`const K:number?=${choice==="none"?"none":"7"}`]),
  `const P:Pack=${pack("P")}`,`const Q:Pack=${pack("Q")}`,
  `const Items:${outer}[]=${choice==="plain"?`[${wrap("P")}]`:choice==="if"?`if(true){[${wrap("P")}]}else{[${wrap("Q")}]}`:`match K {none=>[${wrap("Q")}] some N=>[${wrap("P")}]}`}`,
  "const I:number=0",`const Selected:${outer}=Items[${fixed?"0":"I"}]`,...(alias?[`const Alias:${outer}=Selected`]:[]),
  `point Result=coordinate(x:${read&&kind!=="array"?prefix+".value":"0"},y:${read&&kind!=="scalar"?prefix+".xs[1]":"0"})`
 ];
};
describe("#3181 exact nested Record scalar binding declarations",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{const bin=inject("rustStdioParityBinaryPath");if(typeof bin!=="string")throw Error("missing Rust binary");rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:bin});});
 afterAll(()=>rust?.dispose());
 for(const scope of ["root","example","module"] as const)for(const depth of [2,3])for(const kind of ["scalar","array","mixed"] as const)for(const [choice,fixed,alias,read] of [
  ["plain",true,false,false],["plain",false,true,true],["if",false,false,true],["some",false,true,true],["none",false,true,true]
 ] as const)it(`${scope} depth=${depth} ${kind} ${choice} fixed=${fixed} alias=${alias} read=${read}`,async()=>{
  const lines=body(kind,depth,choice,fixed,alias,read);
  const text=[...headers(kind,depth),...(scope==="root"?lines:[scope==="example"?"example {":"module Scan(){",...lines,"}",...(scope==="module"?["instance One=Scan()"]:[])])].join("\n");
  const f=fixtureFromSource(text,true,true),opts=optionsFor(f);
  const expected=read?[kind==="array"?0:choice==="none"?2:5,kind==="scalar"?0:choice==="none"?2:20]:[0,0];
  for(const result of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
   expect(result.errors).toEqual([]);
   expect(result.computedGeometry.flatMap(g=>g.kind==="point"?[[g.x,g.y]]:[])).toEqual([expected]);
  }
 });
 it.each(["scalar","mixed"] as const)("saved Module with asymmetric selected nested %s",async kind=>{
  const lib=[...headers(kind,3),"export module Scan(K:number?){",...body(kind,3,"some",false,true,true,true),"export {Result}","}"].join("\n");
  const root=["nui 1",'import "./lib.nui" as lib',"instance First=lib::Scan(K:7)","instance Second=lib::Scan(K:none)"].join("\n");
  const {compiled,errors}=await buildRecordImport(root,{"lib.nui":lib},undefined,true);
  expect(errors).toEqual([]);if(!isLastGoodDslDocument(compiled))throw Error("invalid saved fixture");
  const elements=compiled.document.elements,opts=buildEvaluationOptions({compiledDocument:compiled});
  for(const result of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
   expect(result.errors).toEqual([]);expect(result.computedGeometry.flatMap(g=>g.kind==="point"?[[g.x,g.y]]:[])).toEqual([[5,kind==="mixed"?20:0],[2,kind==="mixed"?2:0]]);
  }
 });
 for(const scope of ["root","example","module"] as const)it(`unselected nested scalar constructor remains lazy (${scope})`,async()=>{
  const lines=["const P:Pack=Pack(value:5)","const K:number?=7","const Items:Outer[]=match K { none=>[Outer(inner:Pack(value:1/0))] some N=>[Outer(inner:P)] }","const I:number=0","const Selected:Outer=Items[I]","const Alias:Outer=Selected","point Result=coordinate(x:Alias.inner.value,y:0)"];
  const text=[...headers("scalar",2),...(scope==="root"?lines:[scope==="example"?"example {":"module Scan(){",...lines,"}",...(scope==="module"?["instance One=Scan()"]:[])])].join("\n");
  const f=fixtureFromSource(text,true,true),opts=optionsFor(f);
  for(const result of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
   expect(result.errors).toEqual([]);expect(result.computedGeometry.flatMap(g=>g.kind==="point"?[[g.x,g.y]]:[])).toEqual([[5,0]]);
  }
 });
 it("rejects a different nominal record even when it has matching scalar fields",()=>{
  const text=["nui 1","record Pack(value:number)","record Other(value:number)","record Outer(inner:Pack)","module Scan(){","const Items:Outer[]=[Outer(inner:Other(value:5))]","const Selected:Outer=Items[0]","point Result=coordinate(x:Selected.inner.value,y:0)","}","instance One=Scan()"].join("\n");
  expect(()=>fixtureFromSource(text,true,true)).toThrow();
 });
});
