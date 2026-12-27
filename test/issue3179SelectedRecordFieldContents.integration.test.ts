import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { fixtureFromSource, optionsFor, createRustStdioParityClient } from "./evaluationParitySupport";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { buildRecordImport } from "./issue1439Support";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";

const header = ["nui 1","record Pack(xs:number[],value:number)"];
const lines = (selected: string, choice: "plain"|"conditional", outer: string, inner: string, alias: boolean) => [
  "const Items:Pack[]=[Pack(xs:[2,3],value:3),Pack(xs:[4,5,6],value:4)]",
  `const K:number?=${selected=== "param" ? "arg" : selected}`,
  choice === "plain" ? "const Choice:Pack[]=Items" : "const Choice:Pack[]=match K {none=>Items some N=>[Pack(xs:[N,N+1],value:N),Pack(xs:[N+2,N+3,N+4],value:N+2)]}",
  "const I:number=1", "const J:number=1", `const Selected:Pack=Choice[${outer}]`,
  ...(alias?["const Alias:Pack=Selected"]:[]),
  `point Result=coordinate(x:${alias?"Alias":"Selected"}.value,y:${alias?"Alias":"Selected"}.xs[${inner}])`,
  `point Length=coordinate(x:${alias?"Alias":"Selected"}.xs.length,y:0)`
];
describe("#3179 selected Record field contents",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{const bin=inject("rustStdioParityBinaryPath" as never) as unknown;if(typeof bin!=="string")throw Error("missing native binary");rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:bin});});
 afterAll(()=>rust?.dispose());
 for(const scope of ["root","example","module"] as const) for(const choice of ["plain","conditional"] as const)for(const selected of ["7","none"])for(const dynamic of [false,true]) it(`${scope} ${choice} ${selected} expression indices=${dynamic}`,async()=>{
   const body=lines(selected,choice,dynamic?"I":"0",dynamic?"J":"1",dynamic);
   const source=[...header,...(scope==="root"?body:[scope==="example"?"example {":"module Scan(){",...body,"}",...(scope==="module"?["instance One=Scan()"]:[])])].join("\n");
   const f=fixtureFromSource(source,true,true),opts=optionsFor(f);
   const present=choice==="conditional"&&selected!=="none";
   const expected=dynamic?(present?[[9,10],[3,0]]:[[4,5],[3,0]]):(present?[[7,8],[2,0]]:[[3,3],[2,0]]);
   for(const value of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
     expect(value.errors).toEqual([]);expect(value.computedGeometry.flatMap(g=>g.kind==="point"?[[g.x,g.y]]:[])).toEqual(expected);
   }
 });
 it("saved graph mixed selected frames retain both field index and length",async()=>{
   const lib=[...header,"export module Scan(arg:number?){",...lines("param","conditional","I","J",true),"}"].join("\n");
   const root=["nui 1",'import "./lib.nui" as lib',"instance First=lib::Scan(arg:7)","instance Second=lib::Scan(arg:11)","instance Third=lib::Scan(arg:none)"].join("\n");
   const {compiled,errors}=await buildRecordImport(root,{"lib.nui":lib},undefined,true);expect(errors).toEqual([]);if(!isLastGoodDslDocument(compiled))throw Error("missing saved graph");
   const elements=compiled.document.elements,opts=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
   for(const value of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
     expect(value.errors).toEqual([]);expect(value.computedGeometry.flatMap(g=>g.kind==="point"?[[g.x,g.y]]:[])).toEqual([[9,10],[3,0],[13,14],[3,0],[4,5],[3,0]]);
   }
 });
 for(const scope of ["root","example","module"] as const) it(`lazy nested collection branches ${scope}`,async()=>{
   const body=["const K:number?=7","const Choice:Pack[]=match K { none=>[Pack(xs:[1/0],value:1/0)] some N=>if(N>0){[Pack(xs:[N,N+1],value:N)]}else{[Pack(xs:[1/0],value:1/0)]} }","const I:number=0","const J:number=1","const Selected:Pack=Choice[I]","const Alias:Pack=Selected","point Result=coordinate(x:Alias.value,y:Alias.xs[J])"];
   const src=[...header,...(scope==="root"?body:[scope==="example"?"example {":"module Scan(){",...body,"}",...(scope==="module"?["instance One=Scan()"]:[])])].join("\n");
   const f=fixtureFromSource(src,true,true),opts=optionsFor(f);
   for(const value of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
     expect(value.errors).toEqual([]);expect(value.computedGeometry.flatMap(g=>g.kind==="point"?[[g.x,g.y]]:[])).toEqual([[7,8]]);
   }
 });
 for(const [outer,inner] of [["3","1"],["-1","1"],["0.5","1"],["0","3"],["0","-1"],["0","0.5"]]) it(`rejects out-of-range indices ${outer} / ${inner}`,async()=>{
   const body=["const Items:Pack[]=[Pack(xs:[2,3],value:3)]","const K:number?=7","const Choice:Pack[]=match K {none=>Items some N=>[Pack(xs:[N,N+1],value:N)]}",`const I:number=${outer}`,`const J:number=${inner}`,"const Selected:Pack=Choice[I]","point Result=coordinate(x:Selected.value,y:Selected.xs[J])"];
   const f=fixtureFromSource([...header,...body].join("\n"),true,true),opts=optionsFor(f);
   for(const value of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
     expect(value.errors.length).toBeGreaterThan(0);expect(value.computedGeometry.filter(g=>g.kind==="point"&&g.name==="Result")).toEqual([]);
   }
 });
 for(const expression of ["Selected.missing[J]","Selected.xs[TextIndex]","Selected.value[J]"]) it(`rejects wrong field or index ${expression}`,()=>{
   const body=["const Items:Pack[]=[Pack(xs:[2,3],value:3)]","const Selected:Pack=Items[0]","const J:number=1",'const TextIndex:string="1"',`point Result=coordinate(x:0,y:${expression})`];
   expect(()=>fixtureFromSource([...header,...body].join("\n"),true,true)).toThrow();
 });

 for(const scope of ["root","example","module"] as const) for(const choice of ["match","coalesce"] as const) for(const present of [true,false]) it(`${scope} ${choice} whole Record array present=${present}`,async()=>{
   const body=["const A:Pack[]=[Pack(xs:[2,3],value:3)]","const B:Pack[]=[Pack(xs:[7,8,9],value:7),Pack(xs:[11,12],value:11)]",`const K:Pack[]?=if(${present}){B}`,
     choice==="match"?"const Choice:Pack[]=match K {none=>A some Items=>Items}":"const Choice:Pack[]=K ?? A",`const Outer:number=${present?1:0}`,"const Inner:number=1","const Selected:Pack=Choice[Outer]","point Result=coordinate(x:Selected.value,y:Selected.xs[Inner])","point Length=coordinate(x:Selected.xs.length,y:0)"];
   const src=[...header,...(scope==="root"?body:[scope==="example"?"example {":"module Scan(){",...body,"}",...(scope==="module"?["instance One=Scan()"]:[])])].join("\n");
   const f=fixtureFromSource(src,true,true),opts=optionsFor(f);
   for(const value of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
     expect(value.errors).toEqual([]);expect(value.computedGeometry.flatMap(g=>g.kind==="point"?[[g.x,g.y]]:[])).toEqual(present?[[11,12],[2,0]]:[[3,3],[2,0]]);
   }
 });
 it("a shorter selected branch cannot fall through to an available unselected ordinal",async()=>{
   const src=[...header,"const A:Pack[]=[Pack(xs:[2,3],value:3),Pack(xs:[4,5],value:4)]","const K:Pack[]?=if(true){[Pack(xs:[7,8],value:7)]}","const Choice:Pack[]=K ?? A","const I:number=1","const Selected:Pack=Choice[I]","point Result=coordinate(x:Selected.value,y:Selected.xs.length)"].join("\n");
   const f=fixtureFromSource(src,true,true),opts=optionsFor(f);
   for(const value of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
     expect(value.errors.length).toBeGreaterThan(0);expect(value.computedGeometry.filter(g=>g.kind==="point"&&g.name==="Result")).toEqual([]);
   }
 });
 it("rejects same-shape different nominal selection",()=>{
   const src=[...header,"record Other(xs:number[],value:number)","const A:Other[]=[Other(xs:[2,3],value:3)]","const Selected:Pack=A[0]","point Result=coordinate(x:0,y:Selected.xs[1])"].join("\n");
   expect(()=>fixtureFromSource(src,true,true)).toThrow();
 });

 for(const scope of ["root","example","module"] as const) for(const dynamic of [false,true])it(`${scope} selected mapped Record field dynamic=${dynamic}`,async()=>{
   const body=["const Items:Pack[]=[Pack(xs:[2,3],value:3),Pack(xs:[4,5,6],value:4)]","const Choice:Pack[]=for item in Items { Pack(xs:item.xs,value:item.value+1) }","const I:number=1",`const Selected:Pack=Choice[${dynamic?"I":"0"}]`,"point Result=coordinate(x:Selected.value,y:Selected.xs[1])","point Length=coordinate(x:Selected.xs.length,y:0)"];
   const src=[...header,...(scope==="root"?body:[scope==="example"?"example {":"module Scan(){",...body,"}",...(scope==="module"?["instance One=Scan()"]:[])])].join("\n");
   const f=fixtureFromSource(src,true,true),opts=optionsFor(f);
   for(const value of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
     expect(value.errors).toEqual([]);expect(value.computedGeometry.flatMap(g=>g.kind==="point"?[[g.x,g.y]]:[])).toEqual(dynamic?[[5,5],[3,0]]:[[4,3],[2,0]]);
   }
 });

 for(const present of [true,false])it(`mapped source actual branch cardinality, shorter=${present}`,async()=>{
   const src=[...header,"const A:Pack[]=[Pack(xs:[2,3],value:3),Pack(xs:[4,5,6],value:4)]","const B:Pack[]=[Pack(xs:[7,8],value:7)]",`const K:Pack[]?=if(${present}){B}`,"const Inputs:Pack[]=K ?? A","const Choice:Pack[]=for item in Inputs { Pack(xs:item.xs,value:item.value+1) }","const I:number=1","const Selected:Pack=Choice[I]","point Length=coordinate(x:Selected.xs.length,y:0)"].join("\n");
   const f=fixtureFromSource(src,true,true),opts=optionsFor(f);
   for(const value of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
     if(present){expect(value.errors.length).toBeGreaterThan(0);expect(value.computedGeometry).toEqual([]);}
     else{expect(value.errors).toEqual([]);expect(value.computedGeometry.flatMap(g=>g.kind==="point"?[[g.x,g.y]]:[])).toEqual([[3,0]]);}
   }
 });

 for(const scope of ["root","example","module"] as const) it(`nested nominal array field path ${scope}`,async()=>{
   const body=["const K:number?=7","const P:Pack=Pack(xs:[10,20])","const Q:Pack=Pack(xs:[1,2,3])","const Items:Outer[]=match K {none=>[Outer(inner:Q)] some N=>[Outer(inner:P)]}","const I:number=0","const J:number=1","const Selected:Outer=Items[I]","const Alias:Outer=Selected","point Result=coordinate(x:0,y:Alias.inner.xs[J])","point Length=coordinate(x:Alias.inner.xs.length,y:0)"];
   const src=["nui 1","record Pack(xs:number[])","record Outer(inner:Pack)",...(scope==="root"?body:[scope==="example"?"example {":"module Scan(){",...body,"}",...(scope==="module"?["instance One=Scan()"]:[])])].join("\n");
   const f=fixtureFromSource(src,true,true),opts=optionsFor(f);
   for(const value of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
     expect(value.errors).toEqual([]);expect(value.computedGeometry.flatMap(g=>g.kind==="point"?[[g.x,g.y]]:[])).toEqual([[0,20],[2,0]]);
   }
 });

 for(const scope of ["root","example","module"] as const) for(const index of ["J + 1","J+1","(J+1)*1"] as const)it(`${scope} authored singleton field arithmetic ${index}`,async()=>{
   const body=["const Items:Pack[]=[Pack(xs:[3,4],value:5)]","const K:number?=7","const Choice:Pack[]=match K {none=>Items some N=>[Pack(xs:[N,N+1],value:N)]}","const J:number=0","const Selected:Pack=Choice[0]",`point SelectedPoint=coordinate(x:Selected.value,y:Selected.xs[${index}])`,`point DirectPoint=coordinate(x:Choice[0].value,y:Choice[0].xs[${index}])`];
   const source=[...header,...(scope==="root"?body:[scope==="example"?"example {":"module Scan(){",...body,"}",...(scope==="module"?["instance One=Scan()"]:[])])].join("\n");
   const f=fixtureFromSource(source,true,true),opts=optionsFor(f);
   for(const value of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
     expect(value.errors).toEqual([]);expect(value.computedGeometry.flatMap(g=>g.kind==="point"?[[g.x,g.y]]:[])).toEqual([[7,8],[7,8]]);
   }
 });

 it("saved singleton arithmetic field reads independently select each instance",async()=>{
   const lib=[...header,"export module Scan(arg:number?){",...lines("param","conditional","I - 1","J + 0",true),"export {Result,Length}","}"].join("\n");
   const root=["nui 1",'import "./lib.nui" as lib',"instance First=lib::Scan(arg:7)","instance Second=lib::Scan(arg:11)","instance Third=lib::Scan(arg:none)"].join("\n");
   const {compiled,errors}=await buildRecordImport(root,{"lib.nui":lib},undefined,true);expect(errors).toEqual([]);if(!isLastGoodDslDocument(compiled))throw Error("missing saved graph");
   const elements=compiled.document.elements,opts=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
   for(const value of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
     expect(value.errors).toEqual([]);expect(value.computedGeometry.flatMap(g=>g.kind==="point"?[[g.x,g.y]]:[])).toEqual([[7,8],[2,0],[11,12],[2,0],[3,3],[2,0]]);
   }
 });

});
