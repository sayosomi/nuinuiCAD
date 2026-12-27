import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {buildRecordImport} from "./issue1439Support";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {createRustStdioParityClient} from "./evaluationParitySupport";
describe("#3154 public Record collection with two indices",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string")throw Error("missing prebuilt Rust evaluator");
  rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
 },120000);
 afterAll(()=>rust?.dispose());
 const lib=["nui 1","export record Pack(xs:number[],value:number)","export module Factory(N:number){","const Choice:Pack[]=[Pack(xs:[2,3],value:3),Pack(xs:[N,N+1],value:N+1)]","export {Choice}","}"].join("\n");
 for(const scope of ["root","example","module"] as const)for(const alias of ["direct","alias","conditional","scalar"] as const)for(const fixed of [false,true])it(`${scope} ${alias} fixed=${fixed}`,async()=>{
   const lines=["const I:number=1","const J:number=1","instance A=lib::Factory(N:7)","instance B=lib::Factory(N:19)",...(alias==="alias"?["const CA:lib::Pack[]=A.Choice","const CB:lib::Pack[]=B.Choice"]:alias==="conditional"?["const CA:lib::Pack[]=if(true){A.Choice}else{B.Choice}","const CB:lib::Pack[]=if(false){A.Choice}else{B.Choice}"]:[]),
    `point Result=coordinate(x:${alias==="alias"||alias==="conditional"?"CA":"A.Choice"}[${fixed?"1":"I"}].${alias==="scalar"?"value":fixed?"xs[1]":"xs[J]"},y:${alias==="alias"||alias==="conditional"?"CB":"B.Choice"}[${fixed?"1":"I"}].${alias==="scalar"?"value":fixed?"xs[1]":"xs[J]"})`];
   const raw=["nui 1",'import "./provider.nui" as lib',...(scope==="root"?lines:[scope==="module"?"module Scan(){":"example {",...lines,"}",...(scope==="module"?["instance One=Scan()"]:[])])].join("\n");
   const {compiled,errors}=await buildRecordImport(raw,{"provider.nui":lib},undefined,true);
   expect(errors).toEqual([]);
   if(!isLastGoodDslDocument(compiled))throw Error("invalid saved graph");
   const elements=compiled.document.elements,opts=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
   for(const payload of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
    expect(payload.errors).toEqual([]);
    expect(payload.computedGeometry.find(g=>g.kind==="point"&&g.name==="Result")).toMatchObject({x:8,y:20});
   }
 });
 for(const scope of ["root","example","module"] as const)for(const forms of [["I","J+1"],["J + 1","I"],["J+1","J + 1"]] as const)it(`${scope} arithmetic selectors ${forms.join("/")}`,async()=>{
   const provider=["nui 1","export record Leaf(nums:number[])","export record Pack(xs:number[],node:Leaf)","export module Factory(N:number){","const Choice:Pack[]=[Pack(xs:[2,3],node:Leaf(nums:[4,5])),Pack(xs:[N,N+1],node:Leaf(nums:[N+2,N+3]))]","export {Choice}","}"].join("\n");
   const lines=["const I:number=1","const J:number=0","instance A=lib::Factory(N:7)","instance B=lib::Factory(N:19)",
    `point Result=coordinate(x:A.Choice[${forms[0]}].node.nums[${forms[1]}],y:B.Choice[${forms[0]}].xs[${forms[1]}])`];
   const raw=["nui 1",'import "./provider.nui" as lib',...(scope==="root"?lines:[scope==="module"?"module Scan(){":"example {",...lines,"}",...(scope==="module"?["instance One=Scan()"]:[])])].join("\n");
   const {compiled,errors}=await buildRecordImport(raw,{"provider.nui":provider},undefined,true);
   expect(errors).toEqual([]);if(!isLastGoodDslDocument(compiled))throw Error("invalid graph");
   const elements=compiled.document.elements,opts=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
   for(const payload of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
    expect(payload.errors).toEqual([]);expect(payload.computedGeometry.find(g=>g.name==="Result")).toMatchObject({x:10,y:20});
   }
 });
 for(const expr of ["A.Choice[9].xs[0]","A.Choice[0].xs[9]","A.Choice[0].xs[-1]"])it(`out of range must not manufacture a result ${expr}`,async()=>{
   const {compiled,errors}=await buildRecordImport(["nui 1",'import "./provider.nui" as lib',"instance A=lib::Factory(N:7)",`point Result=coordinate(x:${expr},y:100)`].join("\n"),{"provider.nui":lib},undefined,true);
   if(errors.length) { expect(errors.some(error=>error.severity==="error")).toBe(true);return; }
   if(!isLastGoodDslDocument(compiled))throw Error("expected rejected or executable Source");
   const elements=compiled.document.elements,opts=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
   for(const payload of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
    expect(payload.computedGeometry.some(g=>g.name==="Result")).toBe(false);expect(payload.errors.length).toBeGreaterThan(0);
   }
 });
 for(const scope of ["root","example","module"] as const)for(const invalid of ["missing[J]","value[J]","xs[true]"])it(`${scope} unproved public field must reject before evaluation ${invalid}`,async()=>{
   const lines=["const I:number=1","const J:number=0","instance A=lib::Factory(N:7)",`const Value:number=A.Choice[I].${invalid}`,"point Result=coordinate(x:Value,y:0)"];
   const raw=["nui 1",'import "./provider.nui" as lib',...(scope==="root"?lines:[scope==="module"?"module Scan(){":"example {",...lines,"}",...(scope==="module"?["instance One=Scan()"]:[])])].join("\n");
   const result=await buildRecordImport(raw,{"provider.nui":lib},undefined,true);
   expect(result.errors.some(error=>error.severity==="error")).toBe(true);
 });
 it("same-spelled Record from a different document cannot receive the public array",async()=>{
  const foreign="nui 1\nexport record Pack(xs:number[],value:number)";
  const raw=["nui 1",'import "./provider.nui" as lib','import "./other.nui" as other',"instance A=lib::Factory(N:7)","const C:other::Pack[]=A.Choice","point Result=coordinate(x:C[1].xs[1],y:100)"].join("\n");
  const {errors}=await buildRecordImport(raw,{"provider.nui":lib,"other.nui":foreign},undefined,true);
  expect(errors.length).toBeGreaterThan(0);
 });
 it("an empty public collection stays empty",async()=>{
  const empty=["nui 1","export record Pack(xs:number[],value:number)","export module Factory(){","const Choice:Pack[]=[]","export {Choice}","}"].join("\n");
  const raw=["nui 1",'import "./provider.nui" as lib',"instance A=lib::Factory()","point Result=coordinate(x:A.Choice[0].xs[0],y:100)"].join("\n");
  const {compiled,errors}=await buildRecordImport(raw,{"provider.nui":empty},undefined,true);
  if(errors.length){expect(errors.some(error=>error.severity==="error")).toBe(true);return;}
  if(!isLastGoodDslDocument(compiled))throw Error("invalid saved graph");
  const elements=compiled.document.elements,opts=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
  for(const payload of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
   expect(payload.computedGeometry.some(g=>g.name==="Result")).toBe(false);expect(payload.errors.length).toBeGreaterThan(0);
  }
 });
});
