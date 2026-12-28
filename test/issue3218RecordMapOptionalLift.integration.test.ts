import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {createRustStdioParityClient,fixtureFromSource,optionsFor} from "./evaluationParitySupport";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {buildRecordImport} from "./issue1439Support";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";

describe("#3218 canonical optional lift at Record map field materialization",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string")throw Error("missing native evaluator");
  rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
 });
 afterAll(()=>rust?.dispose());
 const scopes=["root","example","module","saved"] as const;
 const header=["nui 1","record A(flag:number?,l:number,r:number){","const score:number=match self.flag {none=>self.r some V=>self.l+V}","}"];
 const setup=async(scope:typeof scopes[number],body:readonly string[])=>{
  if(scope==="saved"){
   const {compiled,errors}=await buildRecordImport('nui 1\nimport "./provider.nui" as lib\ninstance I=lib::M(N:19)\ninstance J=lib::M(N:59)',{"provider.nui":[...header,"export module M(N:number){",...body,"}"].join("\n")},undefined,true);
   expect(errors).toEqual([]);if(!isLastGoodDslDocument(compiled))throw Error("missing graph");
   return {elements:compiled.document.elements,opts:buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex})};
  }
  const source=[...header,...(scope==="root"?["const N:number=19",...body]:scope==="example"?["example {","const N:number=19",...body,"}"]:["module M(N:number){",...body,"}","instance I=M(N:19)","instance J=M(N:59)"])].join("\n");
  const f=fixtureFromSource(source,true,true);return {elements:f.elements,opts:optionsFor(f)};
 };
 const mapCases=[
  {label:"bare scalar",flag:"5",expected:(n:number)=>[5,n+5]},
  {label:"bare expression",flag:"a.l+1",expected:(n:number)=>[n+1,2*n+1]},
  {label:"already optional",flag:"if(N>20){5}",expected:(n:number)=>n>20?[5,n+5]:[0,n+100]},
  {label:"none",flag:"none",expected:(n:number)=>[0,n+100]}
 ];
 for(const scope of scopes)for(const row of mapCases)it(`${scope} mapped ${row.label} ordinary and computed values`,async()=>{
  const {elements,opts}=await setup(scope,["const Arr:A[]=[A(flag:none,l:N,r:N+100)]",`const Out:A[]=for a in Arr {A(flag:${row.flag},l:a.l,r:a.r)}`,"const Idx:number=0","point R=coordinate(x:Out[Idx].flag ?? 0,y:Out[0].score)"]);
  for(const result of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
   expect(result.errors).toEqual([]);
   expect(result.computedGeometry.flatMap(g=>g.kind==="point"&&g.name==="R"?[[g.x,g.y]]:[])).toEqual((scope==="module"||scope==="saved"?[19,59]:[19]).map(row.expected));
  }
 });
 for(const scope of scopes)for(const mode of ["direct","if","choice","arrayIf","arrayChoice"] as const)it(`${scope} selected ${mode} optional lift`,async()=>{
  const a="A(flag:none,l:0,r:N+100)",b="A(flag:5,l:N,r:0)",array=mode.startsWith("array");
  const choice=["const Side:choice(a,b)=if(N>20){@b}else{@a}"];
  const rows=mode==="direct"?[`const Q:A=${b}`]:mode==="if"?[`const Q:A=if(N>20){${b}}else{${a}}`]:mode==="choice"?[...choice,`const Q:A=match Side {@a=>${a} @b=>${b}}`]:mode==="arrayIf"?[`const Q:A[]=if(N>20){[${b}]}else{[${a}]}`]:[...choice,`const Q:A[]=match Side {@a=>[${a}] @b=>[${b}]}`];
  const member=array?"Q[0]":"Q",{elements,opts}=await setup(scope,[...rows,`point R=coordinate(x:${member}.flag ?? 0,y:${member}.score)`]);
  for(const result of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
   expect(result.errors).toEqual([]);expect(result.computedGeometry.flatMap(g=>g.kind==="point"&&g.name==="R"?[[g.x,g.y]]:[])).toEqual((scope==="module"||scope==="saved"?[19,59]:[19]).map(n=>mode==="direct"||n>20?[5,n+5]:[0,n+100]));
  }
 });
 for(const scope of scopes)it(`${scope} unselected invalid optional field remains lazy`,async()=>{
  const {elements,opts}=await setup(scope,["const Arr:A[]=[A(flag:none,l:N,r:N+100)]","const Out:A[]=for a in Arr {A(flag:if(N>0){5}else{1/0},l:a.l,r:1/0)}","point R=coordinate(x:Out[0].flag ?? 0,y:Out[0].score)"]);
  for(const result of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
   expect(result.errors).toEqual([]);expect(result.computedGeometry.flatMap(g=>g.kind==="point"&&g.name==="R"?[[g.x,g.y]]:[])).toEqual((scope==="module"||scope==="saved"?[19,59]:[19]).map(n=>[5,n+5]));
  }
 });
 it("wrong base type is still rejected at compile time",()=>{
  expect(()=>fixtureFromSource([...header,"const Arr:A[]=[A(flag:none,l:1,r:2)]",'const Out:A[]=for a in Arr {A(flag:"bad",l:a.l,r:a.r)}',"point R=coordinate(x:Out[0].flag ?? 0,y:0)"].join("\n"),true,true)).toThrow();
 });
});
