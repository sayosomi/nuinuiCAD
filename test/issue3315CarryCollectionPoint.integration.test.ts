import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {buildRecordImport} from "./issue1439Support";
import {compileFreshCanonicalText,isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import {buildRustEvaluationInput} from "../src/geometry/rustEvaluationInput";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {createRustStdioParityClient} from "./evaluationParitySupport";

type Scope="root"|"example"|"module"|"saved";
type Collection="line"|"path";
const caller=["nui 1",'import "./lib.nui" as lib',"instance One=lib::T(N:0)","instance Two=lib::T(N:100)"].join("\n");
const wrap=(scope:Scope,body:readonly string[])=>(scope==="root"?["nui 1","const N:number=0",...body]:
 scope==="example"?["nui 1","example {","const N:number=0",...body,"}"]:
 scope==="module"?["nui 1","module T(N:number){",...body,"}","instance One=T(N:0)","instance Two=T(N:100)"]:
 ["nui 1","export module T(N:number){",...body,"}"]).join("\n");
const bodyFor=(type:Collection,carry:boolean)=>[
 "line A=segment(start:(N+3,4),end:(N+5,4))",`const Seed:${type}[]=[A]`,
 "line B=segment(start:(N+7,8),end:(N+9,8))",`const Following:${type}[]=[B]`,
 ...(carry?[`for i in range(min:0,max:0,step:1) carry Q:${type}[]=Seed {`,"next Q=Following","}"]:[`const Q:${type}[]=[B]`]),
 "line Result=segment(start:Q[0]#start,end:Q[0]#end)"
];
describe("#3315 carry collection derived point inputs",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{const binary=inject("rustStdioParityBinaryPath" as never) as unknown;if(typeof binary!=="string")throw Error("Expected exact native binary");rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});});
 afterAll(()=>rust?.dispose());
 const compile=async(scope:Scope,body:readonly string[])=>{
   const source=wrap(scope,body);
   const c=scope==="saved"?(await buildRecordImport(caller,{"lib.nui":source},undefined,true)).compiled:compileFreshCanonicalText(source,true,true).doc;
   expect(c.diagnostics).toEqual([]);
   if(!isLastGoodDslDocument(c))throw Error("Expected formal document");
   const elements=c.document.elements,opts=buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:c.document.evaluationLimitIndex});
   return {c,elements,opts,wire:buildRustEvaluationInput(elements,opts)};
 };
 for(const scope of ["root","example","module","saved"] as const)for(const type of ["line","path"] as const)for(const carry of [false,true])it(`${scope} ${type} ${carry?"carry":"ordinary"} selected endpoints`,async()=>{
   const {c,elements,opts,wire}=await compile(scope,bodyFor(type,carry));
   const resultElements=elements.filter(e=>e.name==="Result"),two=scope==="module"||scope==="saved";
   expect(resultElements).toHaveLength(two?2:1);
   if(carry)for(const result of resultElements)for(const [parameter,pointKey] of [["startPoint","start"],["endPoint","end"]] as const){
     if(two)expect.soft(c.moduleGeometryRuntime?.geometryInputTargetSourcesByRuntimeElementId.get(result.id)?.get(parameter)).toMatchObject({kind:"collectionIndex",target:{pointKey,elementInterfaceType:type,expectedGeometryKind:"point"}});
     expect.soft(opts.geometryInputTargetsByElementId?.get(result.id)?.get(parameter)).toMatchObject({kind:"collectionIndex",pointKey});
     expect.soft(wire.geometryInputTargets?.find(row=>row.elementId===result.id)?.parameters.find(row=>row.parameterKey===parameter)?.target).toMatchObject({kind:"collectionIndex",pointKey});
   }
   for(const [engine,payload] of [["TS",evaluateElementsReferencePayload(elements,opts)],["Rust",await rust.evaluateInput(wire)]] as const){
     expect.soft(payload.errors,engine).toEqual([]);
     const actual=payload.computedGeometry.filter(g=>g.name==="Result").map(g=>g.kind==="line"?[g.start.x,g.start.y,g.end.x,g.end.y]:[]);
     expect.soft(actual,engine).toEqual(two?[[7,8,9,8],[107,8,109,8]]:[[7,8,9,8]]);
   }
 });
});
