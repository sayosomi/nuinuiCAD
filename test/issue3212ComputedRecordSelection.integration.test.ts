import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {createRustStdioParityClient,fixtureFromSource,optionsFor} from "./evaluationParitySupport";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {buildRecordImport} from "./issue1439Support";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";

describe("#3212 selected Record computed field owners",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string")throw Error("missing native evaluator");
  rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
 });
 afterAll(()=>rust?.dispose());
 const scopes=["root","example","module","saved"] as const;
 const header=["nui 1","record A(n:number) {","const total:number=self.double+1","const double:number=self.n*2","}","record B(left:A)"];
 const setup=async(scope:typeof scopes[number],body:readonly string[],definitions:readonly string[]=header)=>{
  if(scope==="saved"){
   const source='nui 1\nimport "./provider.nui" as lib\ninstance I=lib::M(N:19)\ninstance J=lib::M(N:59)';
   const {compiled,errors}=await buildRecordImport(source,{"provider.nui":[...definitions,"export module M(N:number){",...body,"}"].join("\n")},undefined,true);
   expect(errors).toEqual([]);if(!isLastGoodDslDocument(compiled))throw Error("missing graph");
   return {elements:compiled.document.elements,opts:buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex})};
  }
  const source=[...definitions,...(scope==="root"?["const N:number=19",...body]:scope==="example"?["example {","const N:number=19",...body,"}"]:["module M(N:number){",...body,"}","instance I=M(N:19)","instance J=M(N:59)"])].join("\n");
  const f=fixtureFromSource(source,true,true);return {elements:f.elements,opts:optionsFor(f)};
 };
 const cases={
  direct:["const Q:A=if(N>20){A(n:17)}else{A(n:61)}"],
  alias:["const Left:A=A(n:61)","const Right:A=A(n:17)","const Q:A=if(N>20){Right}else{Left}"],
  mixed:["const Left:A=A(n:61)","const Q:A=if(N>20){A(n:17)}else{Left}"],
  inverse:["const Right:A=A(n:17)","const Q:A=if(N>20){Right}else{A(n:61)}"],
  choice:["const Pick:choice(a,b)=if(N>20){@b}else{@a}","const Q:A=match Pick {@a=>A(n:61) @b=>A(n:17)}"],
  optional:["const Input:number?=if(N>20){17}","const Q:A=match Input {none=>A(n:61) some Item=>A(n:Item)}"],
 } as const;
 for(const scope of scopes)for(const [name,body] of Object.entries(cases))it(`${scope} ${name} uses selected constructor computed values`,async()=>{
  const {elements,opts}=await setup(scope,[...body,"point R=coordinate(x:Q.double,y:Q.total)","point Ordinary=coordinate(x:Q.n,y:0)"]);
  const declarations=opts.scalarProgram?.statements??[];
  expect(new Set(declarations.map(row=>row.bindingId)).size).toBe(declarations.length);
  for(const result of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
   expect(result.errors).toEqual([]);
   expect(result.computedGeometry.flatMap(g=>g.kind==="point"&&["R","Ordinary"].includes(g.name??"")?[[g.name,g.x,g.y]]:[]))
     .toEqual((scope==="module"||scope==="saved"?[61,17]:[61]).flatMap(n=>[["R",n*2,n*2+1],["Ordinary",n,0]]));
  }
 });
 for(const scope of ["module","saved"] as const)for(const nested of [false,true])it(`${scope} nested=${nested} unused computed leaves have valid declarations`,async()=>{
  const body=nested?["const Q:B=if(N>20){B(left:A(n:17))}else{B(left:A(n:61))}","point R=coordinate(x:Q.left.n,y:0)"]:
   ["const Q:A=if(N>20){A(n:17)}else{A(n:61)}","point R=coordinate(x:Q.n,y:0)"];
  const {elements,opts}=await setup(scope,body);
  for(const result of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
   expect(result.errors).toEqual([]);expect(result.computedGeometry.flatMap(g=>g.kind==="point"&&g.name==="R"?[g.x]:[])).toEqual([61,17]);
  }
 });
 for(const scope of ["module","saved"] as const)it(`${scope} nested computed constructor fields and mixed references`,async()=>{
  const {elements,opts}=await setup(scope,["const Left:A=A(n:61)","const Q:B=if(N>20){B(left:A(n:17))}else{B(left:Left)}","point R=coordinate(x:Q.left.double,y:Q.left.total)"]);
  for(const result of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
   expect(result.errors).toEqual([]);expect(result.computedGeometry.flatMap(g=>g.kind==="point"&&g.name==="R"?[[g.x,g.y]]:[])).toEqual([[122,123],[34,35]]);
  }
 });
 for(const scope of scopes)for(const invalidSelected of [false,true])it(`${scope} invalid branch selected=${invalidSelected}`,async()=>{
  const {elements,opts}=await setup(scope,[`const Q:A=if(N>${invalidSelected?20:0}){A(n:${invalidSelected?"1/0":"N"})}else{A(n:${invalidSelected?"N":"1/0"})}`,"point R=coordinate(x:Q.double,y:Q.total)"]);
  for(const result of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
   const actual=result.computedGeometry.flatMap(g=>g.kind==="point"&&g.name==="R"?[[g.x,g.y]]:[]);
   if(invalidSelected&&(scope==="module"||scope==="saved")){
    expect(result.errors.length).toBeGreaterThan(0);expect(actual).toEqual([[38,39]]);
   }else{
    expect(result.errors).toEqual([]);expect(actual).toEqual((scope==="module"||scope==="saved"?[19,59]:[19]).map(n=>[n*2,n*2+1]));
   }
  }
 });
 for(const scope of ["module","saved"] as const)it(`${scope} computed leaf transitively depends on the selected branch's geometry input`,async()=>{
  const {elements,opts}=await setup(scope,["point P=coordinate(x:N,y:N+10)","const Q:A=if(N>20){A(n:P#x)}else{A(n:P#y)}","point R=coordinate(x:Q.double,y:Q.total)"]);
  for(const result of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
   expect(result.errors).toEqual([]);
   expect(result.computedGeometry.flatMap(g=>g.kind==="point"&&g.name==="R"?[[g.x,g.y]]:[])).toEqual([[58,59],[118,119]]);
  }
 });
 for(const scope of ["module","saved"] as const)it(`${scope} Record constructor measurement dependency uses the selected mapped field`,async()=>{
  const {elements,opts}=await setup(scope,["point P=coordinate(x:0,y:0)","point End=coordinate(x:N,y:0)","const Q:A=if(N>20){A(n:distance(P,End))}else{A(n:distance(P,End)+10)}","point R=coordinate(x:Q.double,y:Q.total)"]);
  for(const result of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
   expect(result.errors).toEqual([]);
   expect(result.computedGeometry.flatMap(g=>g.kind==="point"&&g.name==="R"?[[g.x,g.y]]:[])).toEqual([[58,59],[118,119]]);
  }
 });
 for(const scope of ["module","saved"] as const)for(const measurement of [false,true])it(`${scope} Record map-local computed guard is projected from selected fields, measurement=${measurement}`,async()=>{
  const definitions=["nui 1","record Guarded(flag:boolean,l:number,r:number) {","const score:number=if(self.flag){self.l}else{self.r}","}"];
  const branch=measurement?"distance(P,T)":"P#x";
  const {elements,opts}=await setup(scope,["point P=coordinate(x:N,y:1)","point T=coordinate(x:N+100,y:1)",`const Q:Guarded=if(N>0){Guarded(flag:N>20,l:${branch},r:T#x)}else{Guarded(flag:false,l:1,r:2)}`,"point R=coordinate(x:Q.score,y:0)"],definitions);
  for(const result of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
   expect(result.errors).toEqual([]);
   expect(result.computedGeometry.flatMap(g=>g.kind==="point"&&g.name==="R"?[g.x]:[])).toEqual([119,measurement?100:59]);
  }
 });
 it("a real computed dependency cycle still produces a Source error",()=>{
  expect(()=>fixtureFromSource(["nui 1","record C(n:number) {","const a:number=self.b","const b:number=self.a","}","module M(){","const Q:C=if(true){C(n:1)}else{C(n:2)}","point R=coordinate(x:Q.a,y:0)","}","instance I=M()"].join("\n"),true,true)).toThrow(/binding-cycle/);
 });
});
