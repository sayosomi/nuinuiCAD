import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {createRustStdioParityClient} from "./evaluationParitySupport";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {buildRecordImport} from "./issue1439Support";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
describe("#3163 saved external Record optional collection",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string")throw Error("missing prebuilt Rust evaluator");
  rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
 },120000);
 afterAll(()=>rust?.dispose());
 for(const scope of ["root","example","module"] as const)for(const present of [true,false])for(const shadow of [true,false])it(`${scope} present=${present} shadow=${shadow}`,async()=>{
  const body=[...(shadow?["const X:l::P[]=[l::P(v:90)]"]:[]),"const A:l::P[]=[l::P(v:3)]","const B:l::P[]=[l::P(v:11)]",`const K:l::P[]?=if(${present}){B}`,"const C:l::P[]=match K {none=>A some X=>X}","point R=coordinate(x:C[0].v,y:1)"];
  const root=["nui 1",'import "./provider.nui" as l',...(scope==="root"?body:[scope==="example"?"example {":"module Scan(){",...body,"}",...(scope==="module"?["instance One=Scan()","instance Two=Scan()"]:[])])].join("\n");
  const {compiled,errors}=await buildRecordImport(root,{"provider.nui":"nui 1\nexport record P(v:number)"},undefined,true);
  expect(errors).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("invalid saved graph");
  const elements=compiled.document.elements,opts=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
  for(const payload of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
   expect(payload.errors).toEqual([]);
   expect(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name==="R"?[[g.x,g.y]]:[])).toEqual(Array.from({length:scope==="module"?2:1},()=>[present?11:3,1]));
  }
 });
 it("same-spelled external Record identities cannot substitute for the selected optional collection",async()=>{
  const saved={"a.nui":"nui 1\nexport record P(v:number)","b.nui":"nui 1\nexport record P(v:number)"};
  const prefix=["nui 1",'import "./a.nui" as a','import "./b.nui" as b',"const A:a::P[]=[a::P(v:3)]","const B:b::P[]=[b::P(v:11)]"];
  const wrong=await buildRecordImport([...prefix,"const K:b::P[]?=if(true){B}","const C:a::P[]=match K {none=>A some X=>X}","point R=coordinate(x:C[0].v,y:1)"].join("\n"),saved,undefined,true);
  expect(wrong.errors.length).toBeGreaterThan(0);
  const valid=await buildRecordImport([...prefix,"const K:b::P[]?=if(true){B}","const C:b::P[]=match K {none=>B some X=>X}","point R=coordinate(x:C[0].v,y:A[0].v)"].join("\n"),saved,undefined,true);
  expect(valid.errors).toEqual([]);
  if(!isLastGoodDslDocument(valid.compiled))throw Error("invalid saved graph");
  const elements=valid.compiled.document.elements,opts=buildEvaluationOptions({compiledDocument:valid.compiled,evaluationLimitIndex:valid.compiled.document.evaluationLimitIndex});
  for(const payload of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
   expect(payload.errors).toEqual([]);
   expect(payload.computedGeometry.find(g=>g.kind==="point"&&g.name==="R")).toMatchObject({x:11,y:3});
  }
 });
});
