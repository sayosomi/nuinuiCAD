import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {createRustStdioParityClient,fixtureFromSource,optionsFor} from "./evaluationParitySupport";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {buildRecordImport} from "./issue1439Support";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";

describe("#3217 nominal nested branch field paths",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string")throw Error("missing native evaluator");
  rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
 });
 afterAll(()=>rust?.dispose());
 const scopes=["root","example","namespace","module","saved"] as const;
 const base=["record A(n:number)","record B(left:A)"];
 const cases={
  direct:{defs:base,body:["const Q:B=B(left:A(n:61))"],field:"Q.left.n",values:[61,61]},
  flat:{defs:["record A(n:number)"],body:["const Q:A=if(N>20){A(n:17)}else{A(n:61)}"],field:"Q.n",values:[61,17]},
  nested:{defs:base,body:["const Q:B=if(N>20){B(left:A(n:17))}else{B(left:A(n:61))}"],field:"Q.left.n",values:[61,17]},
  collision:{defs:["record A(n:number)","record B(tag:number,left:A)"],body:["const Q:B=if(N>20){B(tag:8,left:A(n:17))}else{B(tag:9,left:A(n:61))}"],field:"Q.left.n",values:[61,17],side:"Q.tag",sideValues:[9,8]},
  multiField:{defs:["record A(n:number,m:number)","record B(tag:number,left:A,m:number)"],body:["const Q:B=if(N>20){B(tag:8,left:A(n:17,m:21),m:7)}else{B(tag:9,left:A(n:61,m:71),m:5)}"],field:"Q.left.m",values:[71,21],side:"Q.m",sideValues:[5,7]},
  deep:{defs:[...base,"record C(b:B)"],body:["const Q:C=if(N>20){C(b:B(left:A(n:17)))}else{C(b:B(left:A(n:61)))}"],field:"Q.b.left.n",values:[61,17]},
  wholeAlias:{defs:base,body:["const One:B=B(left:A(n:17))","const Two:B=B(left:A(n:61))","const Q:B=if(N>20){One}else{Two}"],field:"Q.left.n",values:[61,17]},
  nestedAlias:{defs:base,body:["const One:A=A(n:17)","const Two:A=A(n:61)","const Q:B=if(N>20){B(left:One)}else{B(left:Two)}"],field:"Q.left.n",values:[61,17]},
  mixed:{defs:base,body:["const One:B=B(left:A(n:17))","const Q:B=if(N>20){One}else{B(left:A(n:61))}"],field:"Q.left.n",values:[61,17]},
  choice:{defs:base,body:["const Side:choice(left,right)=if(N>20){@left}else{@right}","const Q:B=match Side {@left=>B(left:A(n:17)) @right=>B(left:A(n:61))}"],field:"Q.left.n",values:[61,17]},
  optionalScalar:{defs:base,body:["const Input:number?=if(N>20){61}","const Q:B=match Input {none=>B(left:A(n:17)) some Item=>B(left:A(n:Item))}"],field:"Q.left.n",values:[17,61]},
  optionalRecord:{defs:base,body:["const Input:A?=A(n:61)","const Q:B=match Input {none=>B(left:A(n:17)) some Item=>B(left:Item)}"],field:"Q.left.n",values:[61,61]},
  lazy:{defs:base,body:["const Q:B=if(N>100){B(left:A(n:1/0))}else{B(left:A(n:N))}"],field:"Q.left.n",values:[19,59]},
 } as const;
 const setup=async(scope:typeof scopes[number],defs:readonly string[],body:readonly string[])=>{
  const header=["nui 1",...defs];
  if(scope==="saved"){
   const root='nui 1\nimport "./provider.nui" as lib\ninstance I=lib::M(N:19)\ninstance J=lib::M(N:59)';
   const {compiled,errors}=await buildRecordImport(root,{"provider.nui":[...header,"export module M(N:number){",...body,"}"].join("\n")},undefined,true);
   expect(errors).toEqual([]);if(!isLastGoodDslDocument(compiled))throw Error("missing graph");
   return {elements:compiled.document.elements,opts:buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex})};
  }
  const lines=["const N:number=19",...body];
  const source=[...header,...(scope==="root"?lines:scope==="example"?["example {",...lines,"}"]:scope==="namespace"?["namespace Nsp {",...lines,"}"]:["module M(N:number){",...body,"}","instance I=M(N:19)","instance J=M(N:59)"])].join("\n");
  const f=fixtureFromSource(source,true,true);return {elements:f.elements,opts:optionsFor(f)};
 };
 for(const scope of scopes)for(const [name,v] of Object.entries(cases))it(`${scope} ${name} follows the full nominal field path`,async()=>{
  const {elements,opts}=await setup(scope,v.defs,[...v.body,`point R=coordinate(x:${v.field},y:${"side" in v?v.side:"0"})`]);
  for(const result of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
   expect(result.errors).toEqual([]);
   const count=scope==="module"||scope==="saved"?2:1;
   expect(result.computedGeometry.flatMap(g=>g.kind==="point"&&g.name==="R"?[[g.x,g.y]]:[]))
     .toEqual(v.values.slice(0,count).map((n,i)=>[n,"sideValues" in v?v.sideValues[i]:0]));
  }
 });
 for(const scope of ["root","example","namespace","module"] as const)it(`${scope} statically rejects a wrong nominal nested type even in an unselected branch`,async()=>{
  await expect(setup(scope,["record A(n:number)","record X(n:number)","record B(tag:number,left:A)"],
   ["const Q:B=if(N>100){B(tag:8,left:X(n:17))}else{B(tag:9,left:A(n:61))}","point R=coordinate(x:Q.left.n,y:0)"])).rejects.toThrow(/record-reference-invalid|nominal-type-mismatch/);
 });
});
