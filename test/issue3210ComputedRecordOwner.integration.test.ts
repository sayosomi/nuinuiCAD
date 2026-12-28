import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {createRustStdioParityClient,fixtureFromSource,optionsFor} from "./evaluationParitySupport";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {buildRecordImport} from "./issue1439Support";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";

describe("#3210 computed Record field initializer ownership",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string")throw Error("missing native evaluator");
  rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
 });
 afterAll(()=>rust?.dispose());
 const scopes=["root","example","module","saved"] as const;
 const headers=["nui 1","record A(n:number) {","const total:number=self.double+1","const double:number=self.n*2","}","record B(left:A)","record C(inner:B)"];
 const setup=async(scope:typeof scopes[number],body:readonly string[])=>{
  if(scope==="saved"){
   const source='nui 1\nimport "./provider.nui" as lib\ninstance I=lib::M(N:19)\ninstance J=lib::M(N:59)';
   const {compiled,errors}=await buildRecordImport(source,{"provider.nui":[...headers,"export module M(N:number){",...body,"}"].join("\n")},undefined,true);
   expect(errors).toEqual([]);if(!isLastGoodDslDocument(compiled))throw Error("missing graph");
   return {elements:compiled.document.elements,opts:buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex})};
  }
  const source=[...headers,...(scope==="root"?["const N:number=19",...body]:scope==="example"?["example {","const N:number=19",...body,"}"]:["module M(N:number){",...body,"}","instance I=M(N:19)","instance J=M(N:59)"])].join("\n");
  const fixture=fixtureFromSource(source,true,true);return {elements:fixture.elements,opts:optionsFor(fixture)};
 };
 const variants={
  nestedAlias:{prefix:["const L:A=A(n:N)","const S:B=B(left:L)"],ref:"S.left",delta:0},
  nestedInline:{prefix:["const S:B=B(left:A(n:N))"],ref:"S.left",delta:0},
  wholeAlias:{prefix:["const L:A=A(n:N)","const S:A=L"],ref:"S",delta:0},
  nestedWholeAlias:{prefix:["const L:A=A(n:N)","const S:B=B(left:L)","const T:B=S"],ref:"T.left",delta:0},
  deeperAlias:{prefix:["const L:A=A(n:N)","const S:B=B(left:L)","const T:C=C(inner:S)"],ref:"T.inner.left",delta:0},
  selected:{prefix:["const Arr:A[]=[A(n:N),A(n:N+10)]","const L:A=Arr[1]"],ref:"L",delta:10},
  dynamicSelected:{prefix:["const Arr:A[]=[A(n:N),A(n:N+10)]","const Index:number=1","const L:A=Arr[Index]"],ref:"L",delta:10},
  selectedNested:{prefix:["const Arr:A[]=[A(n:N),A(n:N+10)]","const L:A=Arr[1]","const S:B=B(left:L)"],ref:"S.left",delta:10},
  directSelected:{prefix:["const Arr:A[]=[A(n:N),A(n:N+10)]"],ref:"Arr[1]",delta:10},
 } as const;
 for(const scope of scopes)for(const [mode,v] of Object.entries(variants))it(`${scope} ${mode} computes every field under its canonical owner`,async()=>{
  const {elements,opts}=await setup(scope,[...v.prefix,`point R=coordinate(x:${v.ref}.double,y:${v.ref}.total)`,`point Ordinary=coordinate(x:${v.ref}.n,y:0)`]);
  const declarations=opts.scalarProgram?.statements??[];
  const ids=declarations.map(row=>row.bindingId);
  expect(new Set(ids).size).toBe(ids.length);
  for(const declaration of declarations.filter(row=>row.bindingId.startsWith("module-record-binding:")||row.bindingId.startsWith("module-record-binding-path:"))) {
   expect(opts.bindingVersions?.versionIdsByBindingId.get(declaration.bindingId)).toHaveLength(1);
  }
  for(const result of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
   expect(result.errors).toEqual([]);
   const ns=scope==="module"||scope==="saved"?[19,59]:[19];
   expect(result.computedGeometry.flatMap(g=>g.kind==="point"&&["R","Ordinary"].includes(g.name??"")?[[g.name,g.x,g.y]]:[]))
     .toEqual(ns.flatMap(n=>{const x=n+v.delta;return [["R",x*2,x*2+1],["Ordinary",x,0]];}));
  }
 });
 for(const scope of scopes)it(`${scope} ordinary sibling alone does not duplicate unused computed producers`,async()=>{
  const {elements,opts}=await setup(scope,["const L:A=A(n:N)","const S:B=B(left:L)","point R=coordinate(x:S.left.n,y:0)"]);
  for(const result of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
   expect(result.errors).toEqual([]);
   expect(result.computedGeometry.flatMap(g=>g.kind==="point"&&g.name==="R"?[g.x]:[])).toEqual(scope==="module"||scope==="saved"?[19,59]:[19]);
  }
 });
 const parameterHeader=[...headers,"module Read(arg:B) {","point R=coordinate(x:arg.left.double,y:arg.left.total)","}"];
 for(const [mode,body] of Object.entries({
  inline:["instance I=Read(arg:B(left:A(n:19)))"],
  nestedAlias:["const L:A=A(n:19)","instance I=Read(arg:B(left:L))"],
  existingRecord:["const L:A=A(n:19)","const S:B=B(left:L)","instance I=Read(arg:S)"]
 }))it(`Module parameter ${mode} has exactly one computed initializer per receiving leaf`,async()=>{
  const f=fixtureFromSource([...parameterHeader,...body].join("\n"),true,true),opts=optionsFor(f);
  for(const result of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
   expect(result.errors).toEqual([]);
   expect(result.computedGeometry.flatMap(g=>g.kind==="point"&&g.name==="R"?[[g.x,g.y]]:[])).toEqual([[38,39]]);
  }
 });
 it("does not relax nominal Record types or unknown field checks",()=>{
  expect(()=>fixtureFromSource([...parameterHeader,"record X(n:number)","const L:X=X(n:19)","instance I=Read(arg:B(left:L))"].join("\n"),true,true)).toThrow(/module-record-reference-invalid/);
  expect(()=>fixtureFromSource([...headers,"module M(){","const L:A=A(n:19)","const S:B=B(left:L)","point R=coordinate(x:S.left.invalid,y:0)","}","instance I=M()"].join("\n"),true,true)).toThrow();
 });
 it("preserves actual computed field cycles as diagnostic errors",()=>{
  expect(()=>fixtureFromSource(["nui 1","record C(n:number) {","const a:number=self.b","const b:number=self.a","}","const L:C=C(n:19)","point R=coordinate(x:L.a,y:0)"].join("\n"),true,true)).toThrow(/binding-cycle/);
 });
});
