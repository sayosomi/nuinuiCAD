import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {createRustStdioParityClient,fixtureFromSource,optionsFor} from "./evaluationParitySupport";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {buildRecordImport} from "./issue1439Support";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import {buildRustEvaluationInput} from "../src/geometry/rustEvaluationInput";

describe("#3215 lexical match binders in computed Record templates",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string")throw Error("missing native evaluator");
  rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
 });
 afterAll(()=>rust?.dispose());
 const scopes=["root","example","module","saved"] as const;
 const common=["nui 1","record A(flag:number?,l:number,r:number){","const total:number=self.score+1","const score:number=match self.flag {none=>self.r some V=>self.l+V}","}"];
 const setup=async(scope:typeof scopes[number],body:readonly string[],headers:readonly string[]=common,values=[19,59])=>{
  const instances=values.map((n,i)=>`instance I${i}=M(N:${n})`);
  if(scope==="saved"){
   const root=['nui 1','import "./provider.nui" as lib',...instances.map(row=>row.replace("=M(","=lib::M("))].join("\n");
   const {compiled,errors}=await buildRecordImport(root,{"provider.nui":[...headers,"export module M(N:number){",...body,"}"].join("\n")},undefined,true);
   expect(errors).toEqual([]);if(!isLastGoodDslDocument(compiled))throw Error("missing graph");
   return {elements:compiled.document.elements,opts:buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex})};
  }
  const source=[...headers,...(scope==="root"?[`const N:number=${values[0]}`,...body]:scope==="example"?["example {",`const N:number=${values[0]}`,...body,"}"]:["module M(N:number){",...body,"}",...instances])].join("\n");
  const f=fixtureFromSource(source,true,true);return {elements:f.elements,opts:optionsFor(f)};
 };
 const checkTypedReferences=(value:unknown):void=>{
  if(Array.isArray(value)){value.forEach(checkTypedReferences);return;}
  if(!value||typeof value!=="object")return;
  const row=value as Record<string,unknown>;
  if(row.kind==="reference"&&row.type&&"bindingId" in row)expect(row.bindingId).not.toBeNull();
  Object.values(row).forEach(checkTypedReferences);
 };
 for(const scope of scopes)for(const mode of ["direct","conditional","match","allNone","lazyNone"] as const)it(`${scope} ${mode} retains exact optional match binding`,async()=>{
  const arg=mode==="allNone"||mode==="lazyNone"?"flag:none": "flag:if(N>20){5}";
  const ctor=`A(${arg},l:${mode==="lazyNone"?"1/0":"N"},r:N+100)`;
  const body=mode==="conditional"?[`const Q:A=if(N>0){${ctor}}else{A(flag:none,l:0,r:0)}`]:
   mode==="match"?["const Side:choice(a,b)=if(N>20){@b}else{@a}",`const Q:A=match Side {@a=>${ctor} @b=>${ctor}}`]:
   [`const Q:A=${ctor}`];
  const {elements,opts}=await setup(scope,[...body,"point R=coordinate(x:Q.score,y:Q.total)"]);
  const input=buildRustEvaluationInput(elements,opts);checkTypedReferences(input.scalarExpressionPayload);
  for(const result of [evaluateElementsReferencePayload(elements,opts),await rust.evaluateInput(input)]){
   expect(result.errors).toEqual([]);
   const ns=scope==="module"||scope==="saved"?[19,59]:[19];
   expect(result.computedGeometry.flatMap(g=>g.kind==="point"&&g.name==="R"?[[g.x,g.y]]:[])).toEqual(ns.map(n=>{
    const score=mode==="allNone"||mode==="lazyNone"||n===19?n+100:n+5;return [score,score+1];
   }));
  }
 });
 for(const scope of scopes)it(`${scope} nested same-name match binders restore outer frame and external variable`,async()=>{
  const header=["nui 1","const V:number=901","record A(flag:number?,other:number?){","const score:number=match self.flag {none=>V some V=>V+(match self.other{none=>0 some V=>V})+V}","}"];
  const {elements,opts}=await setup(scope,["const Q:A=A(flag:5,other:7)","point R=coordinate(x:Q.score,y:0)"],header);
  const input=buildRustEvaluationInput(elements,opts);checkTypedReferences(input.scalarExpressionPayload);
  for(const result of [evaluateElementsReferencePayload(elements,opts),await rust.evaluateInput(input)]){
   expect(result.errors).toEqual([]);expect(result.computedGeometry.flatMap(g=>g.kind==="point"&&g.name==="R"?[g.x]:[])).toEqual(scope==="module"||scope==="saved"?[17,17]:[17]);
  }
 });
 it("out-of-arm names and incorrect operand types retain actual diagnostics",()=>{
  expect(()=>fixtureFromSource(["nui 1","record A(flag:number?){","const score:number=match self.flag {none=>V some V=>V}","}","const Q:A=A(flag:5)","point R=coordinate(x:Q.score,y:0)"].join("\n"),true,true)).toThrow(/undefined-binding/);
  expect(()=>fixtureFromSource(["nui 1","record A(flag:string?){","const score:number=match self.flag {none=>0 some V=>V+1}","}","const Q:A=A(flag:none)","point R=coordinate(x:Q.score,y:0)"].join("\n"),true,true)).toThrow(/scalar-type-mismatch/);
 });
});
