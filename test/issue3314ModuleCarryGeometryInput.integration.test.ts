import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {buildRecordImport} from "./issue1439Support";
import {compileFreshCanonicalText,isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import {buildRustEvaluationInput} from "../src/geometry/rustEvaluationInput";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {createRustStdioParityClient} from "./evaluationParitySupport";

type Scope="root"|"example"|"module"|"saved";
type Collection="point"|"line"|"path";
const caller=["nui 1",'import "./lib.nui" as lib',"instance One=lib::T(N:0)","instance Two=lib::T(N:100)"].join("\n");
const wrap=(scope:Scope,body:readonly string[])=>(scope==="root"?["nui 1","const N:number=0",...body]:
 scope==="example"?["nui 1","example {","const N:number=0",...body,"}"]:
 scope==="module"?["nui 1","module T(N:number){",...body,"}","instance One=T(N:0)","instance Two=T(N:100)"]:
 ["nui 1","export module T(N:number){",...body,"}"]).join("\n");
const bodyFor=(type:Collection,ns=false,index="0",empty=false)=>{
 const geometry=(name:string,x:number,y:number)=>type==="point"?`point ${name}=coordinate(x:N+${x},y:${y})`:
   `line ${name}=segment(start:(N+${x},${y}),end:(N+${x+2},${y}))`;
 const seed=ns?"Left::Items":"Seed",next=ns?"Right::Items":"Following";
 const rows=[...(ns?["namespace Left {"]:[]),geometry("A",3,4),`const ${ns?"Items":"Seed"}:${type}[]=[A]`,...(ns?["}","namespace Right {"]:[]),
   geometry("B",7,8),`const ${ns?"Items":"Following"}:${type}[]=[B]`,...(ns?["}"]:[]),
   ...(empty?["const Empty:number[]=[]"]:[]),`for i in ${empty?"Empty":"range(min:0,max:0,step:1)"} carry Q:${type}[]=${seed} {`,
   `next Q=${next}`,"}",...(index==="K"?["const K:number=0"]:[]),
   type==="point"?`point Result=from(source:Q[${index}])`:
    type==="line"?`line Result=from(source:Q[${index}])`:
    `line Result=offset(sources:[Q[${index}]],distance:1,side:@left,closed:false,suppressTrimWarnings:false)`];
 return rows;
};

describe("#3314 canonical Module geometry carry input targets",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{const binary=inject("rustStdioParityBinaryPath" as never) as unknown;if(typeof binary!=="string")throw Error("Expected exact native binary");rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});});
 afterAll(()=>rust?.dispose());
 const compile=async(scope:Scope,source:string)=>{
   const c=scope==="saved"?(await buildRecordImport(caller,{"lib.nui":source},undefined,true)).compiled:compileFreshCanonicalText(source,true,true).doc;
   expect(c.diagnostics).toEqual([]);
   if(!isLastGoodDslDocument(c))throw Error("Expected formal document");
   const elements=c.document.elements,opts=buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:c.document.evaluationLimitIndex});
   return {c,elements,opts};
 };
 const verify=async(scope:Scope,type:Collection,source:string,empty=false)=>{
   const {c,elements,opts}=await compile(scope,source),two=scope==="module"||scope==="saved";
   const results=elements.filter(e=>e.name==="Result");
   expect(results).toHaveLength(two?2:1);
   const carries=[...opts.bindingVersions?.immutableForGroups?.values()??[]].flatMap(plan=>plan.geometryCollectionCarries??[]);
   expect(carries).toHaveLength(two?2:1);
   const ids=new Set(carries.map(c=>c.collectionValueId));
   expect(ids.size).toBe(carries.length);
   const wire=buildRustEvaluationInput(elements,opts);
   const parameter=type==="path"?"baseLineIds":"source";
   for(const result of results){
     if(two){
       const sourceTarget=c.moduleGeometryRuntime?.geometryInputTargetSourcesByRuntimeElementId.get(result.id)?.get(parameter);
       const item=Array.isArray(sourceTarget)?sourceTarget[0]:sourceTarget;
       expect.soft(item).toMatchObject({kind:"collectionIndex",target:{kind:"collectionIndex",elementInterfaceType:type,expectedGeometryKind:type==="point"?"point":"line"},members:[]});
       expect.soft(item&&"currentPath" in item?item.currentPath:undefined).toHaveLength(1);
     }
     const parameterTarget=opts.geometryInputTargetsByElementId?.get(result.id)?.get(parameter);
     const lowered=Array.isArray(parameterTarget)?parameterTarget[0]:parameterTarget;
     expect.soft(lowered).toMatchObject({kind:"collectionIndex",collectionLength:null,targetSourceOrder:-1});
     if(lowered?.kind==="collectionIndex")expect.soft(ids.delete(lowered.collectionValueId)).toBe(true);
     const wireTarget=wire.geometryInputTargets?.find(row=>row.elementId===result.id)?.parameters.find(row=>row.parameterKey===parameter)?.target;
     expect.soft(wireTarget).toBeDefined();
   }
   expect.soft(ids.size).toBe(0);
   const x=empty?3:7,y=empty?4:8;
   for(const [engine,payload] of [["TS",evaluateElementsReferencePayload(elements,opts)],["Rust",await rust.evaluateInput(wire)]] as const){
     expect.soft(payload.errors,engine).toEqual([]);
     const actual=payload.computedGeometry.filter(g=>g.name==="Result").map(g=>g.kind==="point"?{kind:g.kind,x:g.x,y:g.y}:
       g.kind==="line"||g.kind==="offsetLine"?{kind:g.kind,start:g.start?{x:g.start.x,y:g.start.y}:null,end:g.end?{x:g.end.x,y:g.end.y}:null}:g.kind);
     expect.soft(actual,engine).toEqual((two?[0,100]:[0]).map(n=>type==="point"?{kind:"point",x:x+n,y}:
       {kind:type==="line"?"line":"offsetLine",start:{x:x+n,y:y+(type==="path"?1:0)},end:{x:x+n+2,y:y+(type==="path"?1:0)}}));
   }
 };
 for(const scope of ["root","example","module","saved"] as const)for(const type of ["point","line","path"] as const)it(`${scope} ${type} direct consumer`,async()=>{
   await verify(scope,type,wrap(scope,bodyFor(type)));
 });
 for(const scope of ["module","saved"] as const)for(const type of ["line","path"] as const)it(`${scope} ${type} qualified dynamic index and empty initializer`,async()=>{
   await verify(scope,type,wrap(scope,bodyFor(type,true,"K",true)),true);
 });
});
