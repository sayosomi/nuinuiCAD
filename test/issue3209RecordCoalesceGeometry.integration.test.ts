import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {createRustStdioParityClient,fixtureFromSource,optionsFor} from "./evaluationParitySupport";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {buildRecordImport} from "./issue1439Support";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";

describe("#3209 Record selection and geometry field projection",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string")throw Error("missing native evaluator");
  rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
 });
 afterAll(()=>rust?.dispose());
 const scopes=["root","example","module","saved"] as const;
 const setup=async(scope:typeof scopes[number],body:readonly string[],recordType="record Q(p:point,q:point)")=>{
  const definitions=["nui 1",recordType];
  if(scope==="saved"){
   const source='nui 1\nimport "./provider.nui" as lib\ninstance I=lib::M(N:23)\ninstance J=lib::M(N:31)';
   const {compiled,errors}=await buildRecordImport(source,{"provider.nui":[...definitions,"export module M(N:number){",...body,"}"].join("\n")},undefined,true);
   expect(errors).toEqual([]);
   if(!isLastGoodDslDocument(compiled))throw Error("missing graph");
   return {elements:compiled.document.elements,opts:buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex})};
  }
  const source=[...definitions,...(scope==="root"?["const N:number=23",...body]:scope==="example"?["example {","const N:number=23",...body,"}"]:["module M(N:number){",...body,"}","instance I=M(N:23)","instance J=M(N:31)"])].join("\n");
  const fixture=fixtureFromSource(source,true,true);
  return {elements:fixture.elements,opts:optionsFor(fixture)};
 };
 const record=(delta:number)=>`Q(p:coordinate(x:N+${delta},y:41),q:coordinate(x:N+${delta+8},y:53))`;
 for(const scope of scopes)for(const mode of ["some","none","mixed","lazy","alias","chain","nestedIf","nestedMatch","afterAlias","afterIfAlias"] as const)
 it(`${scope} ${mode} uses one whole-Record selection for both geometry fields`,async()=>{
  const left=mode==="none"?"none":mode==="mixed"?`if(N==23){${record(0)}}`:record(0);
  const pre=mode==="alias"?[`const Original:Q=${left}`,"const A:Q?=Original"]:[`const A:Q?=${left}`];
  const fallback=mode==="lazy"?"Q(p:coordinate(x:1/0,y:41),q:coordinate(x:1/0,y:53))":record(100);
  const selection=mode==="chain"?[`const Middle:Q=A ?? ${fallback}`,"const Empty:Q?=none","const B:Q=Empty ?? Middle"]:
    mode==="nestedIf"?[`const B:Q=if(N>0){A ?? ${fallback}}else{${record(200)}}`]:
    mode==="nestedMatch"?["const Input:number?=N",`const B:Q=match Input {none=>${record(200)} some Item=>A ?? ${fallback}}`]:
    mode==="afterIfAlias"?[`const B:Q=if(N>0){${record(0)}}else{${fallback}}`]:
    [`const B:Q=A ?? ${fallback}`];
  const after=mode==="afterAlias"||mode==="afterIfAlias"?["const C:Q=B","const D:Q=C"]:[];
  const owner=after.length?"D":"B";
  const {elements,opts}=await setup(scope,[...pre,...selection,...after,`point R=from(source:${owner}.p)`,`point S=from(source:${owner}.q)`,`point Read=coordinate(x:${owner}.p#x,y:${owner}.q#y)`]);
  for(const result of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
   expect(result.errors).toEqual([]);
   expect(result.geometryValueErrors??[]).toEqual([]);
   const actual=result.computedGeometry.flatMap(g=>g.kind==="point"&&["R","S","Read"].includes(g.name??"")?[[g.name,g.x,g.y]]:[]);
   const ns=scope==="module"||scope==="saved"?[23,31]:[23];
   expect(actual).toEqual(ns.flatMap(n=>{
    const x=n+(mode==="none"||mode==="mixed"&&n===31?100:0);
    return [["R",x,41],["S",x+8,53],["Read",x,53]];
   }));
  }
 });
 for(const scope of scopes)it(`${scope} present invalid geometry does not select fallback`,async()=>{
  const {elements,opts}=await setup(scope,["const A:Q?=Q(p:coordinate(x:1/0,y:41),q:coordinate(x:N,y:53))",`const B:Q=A ?? ${record(100)}`,"point R=from(source:B.p)"]);
  for(const result of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
   expect(result.computedGeometry.some(g=>g.name==="R")).toBe(false);
   expect(result.errors.length+(result.geometryValueErrors?.length??0)).toBeGreaterThan(0);
  }
 });
 for(const scope of scopes)it(`${scope} present Record with absent field does not select whole-Record fallback`,async()=>{
  const {elements,opts}=await setup(scope,["const A:Q?=Q(p:none)","const B:Q=A ?? Q(p:coordinate(x:900,y:0))",
    "const Chosen:point=B.p ?? coordinate(x:N,y:41)","point R=from(source:Chosen)"],"record Q(p:point?)");
  for(const result of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
   expect(result.errors).toEqual([]);expect(result.geometryValueErrors??[]).toEqual([]);
   expect(result.computedGeometry.flatMap(g=>g.kind==="point"&&g.name==="R"?[[g.x,g.y]]:[]))
     .toEqual((scope==="module"||scope==="saved"?[23,31]:[23]).map(n=>[n,41]));
  }
 });
 for(const scope of scopes)it(`${scope} line field and numeric property use the same selected producer`,async()=>{
  const {elements,opts}=await setup(scope,["const P:point=coordinate(x:N,y:41)","const E:point=coordinate(x:N+3,y:45)",
   "const Wrong:point=coordinate(x:900,y:0)","const A:Q?=Q(p:segment(start:P,end:E))",
   "const B:Q=A ?? Q(p:segment(start:Wrong,end:E))","line R=from(source:B.p)","point Read=coordinate(x:B.p#length,y:B.p#start#x)"],"record Q(p:line)");
  for(const result of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
   expect(result.errors).toEqual([]);expect(result.geometryValueErrors??[]).toEqual([]);
   expect(result.computedGeometry.flatMap(g=>g.kind==="line"&&g.name==="R"?[[g.start.x,g.start.y,g.end.x,g.end.y]]:[]))
     .toEqual((scope==="module"||scope==="saved"?[23,31]:[23]).map(n=>[n,41,n+3,45]));
   expect(result.computedGeometry.flatMap(g=>g.kind==="point"&&g.name==="Read"?[[g.x,g.y]]:[]))
     .toEqual((scope==="module"||scope==="saved"?[23,31]:[23]).map(n=>[5,n]));
  }
 });
 it("rejects different nominal Record types rather than selecting by field spelling",()=>{
  const source=["nui 1","record Q(p:point)","record X(p:point)","const A:Q?=none","const B:Q=A ?? X(p:coordinate(x:1,y:2))"].join("\n");
  expect(()=>fixtureFromSource(source,true,true)).toThrow(/record-nominal-type-mismatch/);
 });
});
