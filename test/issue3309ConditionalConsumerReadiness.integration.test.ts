import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {fixtureFromSource,optionsFor,createRustStdioParityClient} from "./evaluationParitySupport";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {buildRecordImport} from "./issue1439Support";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import {typedDependencyControllerCandidates} from "@nuinuicad/nui-language";
import type {CadElement} from "../src/types/geometry";
import type {EvaluateElementsOptions} from "../src/geometry/evaluate";

type Scope="root"|"example"|"module"|"saved";
type Member="alias-inline"|"external-value"|"inline"|"literal"|"drawable";
type Variant="none"|"dummy"|"force"|"after";
const fixture=async(scope:Scope,member:Member,selected:boolean,variant:Variant,forward=false)=>{
  const declaration=member==="alias-inline"?["const L:point[]=[(23+N,41)]"]:
    member==="external-value"?["const Base:point=coordinate(x:23+N,y:41)"]:
    member==="drawable"?["point A=coordinate(x:23+N,y:41)"]:[];
  const then=member==="alias-inline"?"L":member==="external-value"?"[Base]":member==="drawable"?"[A]":member==="literal"?"[(23,41)]":"[(23+N,41)]";
  const bindings=[...declaration,`const Flag:boolean=${selected}`,`const C:point[]=if(Flag){${then}}else{[(1/0,47)]}`,"const I:number=0"];
  const before=variant==="dummy"?["point Before=coordinate(x:0,y:0)"]:variant==="force"?["point Before=coordinate(x:I,y:if(Flag){1}else{2})"]:[];
  const after=variant==="after"?["point After=coordinate(x:0,y:0)"]:[];
  const result="point Result=from(source:C[I])";
  const body=forward?[...before,result,...bindings,...after]:[...bindings,...before,result,...after];
  if(scope==="saved"){
    const lib=["nui 1","export module T(N:number){",...body,"}"].join("\n");
    const root=["nui 1",'import "./lib.nui" as lib',"instance One=lib::T(N:0)","instance Two=lib::T(N:100)"].join("\n");
    const graph=await buildRecordImport(root,{"lib.nui":lib},undefined,true);
    expect(graph.errors).toEqual([]);const compiled=graph.compiled;
    if(!isLastGoodDslDocument(compiled))throw Error("Missing saved graph");
    return {elements:compiled.document.elements,opts:buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex})};
  }
  const root=(scope==="root"?["nui 1","const N:number=0",...body]:
    scope==="example"?["nui 1","example {","const N:number=0",...body,"}"]:
      ["nui 1","module T(N:number){",...body,"}","instance One=T(N:0)","instance Two=T(N:100)"]).join("\n");
  const f=fixtureFromSource(root,true,true);
  return {elements:f.elements,opts:optionsFor(f)};
};
const scopes=["root","example","module","saved"] as const;
const members=["alias-inline","external-value","inline","literal","drawable"] as const;
const check=(payload:ReturnType<typeof evaluateElementsReferencePayload>,scope:Scope,member:Member,selected:boolean,engine:string,
    elements:readonly CadElement[],opts:EvaluateElementsOptions)=>{
  const count=scope==="module"||scope==="saved"?2:1;
  const resultIds=new Set(elements.filter(element=>element.name==="Result").map(element=>`element:${element.id}`));
  const controllers=typedDependencyControllerCandidates(opts.typedDependencyGraph!,new Map()).filter(candidate=>resultIds.has(candidate.sourceEndpointId));
  expect.soft(controllers,engine).toHaveLength(count);
  for(const controller of controllers)
    expect.soft(payload.dependencyActivationSelections,engine).toContainEqual({controllerId:controller.controllerId,branch:selected?"then":"else"});

  const result=payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name==="Result"?[[g.x,g.y]]:[]);
  if(selected){
    expect.soft(payload.errors,engine).toEqual([]);
    expect.soft(payload.geometryValueErrors??[],engine).toEqual([]);
    const expected=count===2?[[23,41],[member==="literal"?23:123,41]]:[[23,41]];
    expect.soft(result,engine).toEqual(expected);
    expect.soft((payload.computedGeometryValues??[]).flatMap(entry=>entry.value.kind==="point"?[[entry.value.x,entry.value.y]]:[]),engine)
      .toEqual(member==="drawable"||member==="literal"?[]:expected);
  }else{
    expect.soft(payload.errors.length,engine).toBeGreaterThan(0);
    expect.soft(result,engine).toEqual([]);
  }
};

describe("#3309 ordinary selected collection frontier",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string")throw Error("Missing exact native binary");
  rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
 });
 afterAll(()=>rust?.dispose());
 for(const scope of scopes)for(const member of members)for(const selected of [true,false])
   for(const variant of (member==="alias-inline"||member==="external-value"?["none","dummy","force","after"] as const:["none"] as const))
    it(`prior ${scope} ${member} branch=${selected} ${variant}`,async()=>{
      const {elements,opts}=await fixture(scope,member,selected,variant);
      for(const [engine,payload] of [["TS",evaluateElementsReferencePayload(elements,opts)],["Rust",await rust.evaluate(elements,opts)]] as const)
        check(payload,scope,member,selected,engine,elements,opts);
    });
 // The reference scheduler and native forward-read admission have independent
 // contracts (#3309 and #3201). The combined candidate must satisfy both
 // against the same compiler-owned selected source and exact coordinate oracle.
 for(const scope of scopes)for(const member of members)for(const selected of [true,false])
   it(`forward both engines ${scope} ${member} branch=${selected}`,async()=>{
     const {elements,opts}=await fixture(scope,member,selected,"none",true);
     for(const [engine,payload] of [["TS",evaluateElementsReferencePayload(elements,opts)],["Rust",await rust.evaluate(elements,opts)]] as const)
       check(payload,scope,member,selected,engine,elements,opts);
   });
 it("separate materialized ordinary controllers select opposite branches without a stale sibling rank",async()=>{
   const source=["nui 1","module T(N:number,Flag:boolean){",
     "const A:point[]= [(23+N,41)]","const B:point[]=[(31+N,47)]",
     "const C:point[]=if(Flag){A}else{B}","const I:number=0","point Result=from(source:C[I])","}",
     "instance One=T(N:0,Flag:true)","instance Two=T(N:100,Flag:false)"].join("\n");
   const f=fixtureFromSource(source,true,true),opts=optionsFor(f);
   const snapshots=opts.moduleMaterialization!.instanceBaseGeometrySnapshots;
   for(const [engine,payload] of [["TS",evaluateElementsReferencePayload(f.elements,opts)],["Rust",await rust.evaluate(f.elements,opts)]] as const){
     expect.soft(payload.errors,engine).toEqual([]);
     expect.soft(payload.geometryValueErrors??[],engine).toEqual([]);
     for(const [name,branch,coordinates] of [["One","then",{x:23,y:41}],["Two","else",{x:131,y:47}]] as const){
       const instance=f.elements.find(element=>element.name===name)!;
       const snapshot=snapshots.find(row=>row.instanceId===instance.id)!;
       const result=f.elements.find(element=>element.name==="Result"&&snapshot.descendantIds.includes(element.id))!;
       const controller=typedDependencyControllerCandidates(opts.typedDependencyGraph!,new Map())
         .find(candidate=>candidate.sourceEndpointId===`element:${result.id}`)!;
       expect.soft(payload.dependencyActivationSelections,engine).toContainEqual({controllerId:controller.controllerId,branch});
       expect.soft(payload.computedGeometry.find(geometry=>geometry.elementId===result.id),engine).toMatchObject(coordinates);
     }
   }
 });

 it("an excluded ordinary consumer is never admitted or painted by preparation",async()=>{
   const source=["nui 1","point Before=coordinate(x:7,y:8)","const Base:point=coordinate(x:23,y:41)",
     "const Flag:boolean=true","const C:point[]=if(Flag){[Base]}else{[(1/0,47)]}",
     "const I:number=0","point Result=from(source:C[I])"].join("\n");
   const f=fixtureFromSource(source,true,true),limit=f.elements.findIndex(element=>element.name==="Result");
   const opts=optionsFor({...f,evaluationLimitIndex:limit});
   for(const [engine,payload] of [["TS",evaluateElementsReferencePayload(f.elements,opts)],["Rust",await rust.evaluate(f.elements,opts)]] as const){
     expect.soft(payload.errors,engine).toEqual([]);
     expect.soft(payload.computedGeometry.filter(geometry=>geometry.kind==="point").map(geometry=>geometry.name),engine).toEqual(["Before"]);
   }
 });

});
