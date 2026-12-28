import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {fixtureFromSource,optionsFor,createRustStdioParityClient} from "./evaluationParitySupport";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {buildRecordImport} from "./issue1439Support";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import {buildRustEvaluationInput} from "../src/geometry/rustEvaluationInput";

describe("#3196 selected drawable source authority",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string")throw Error("Missing native binary");
  rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
 });
 afterAll(()=>rust?.dispose());
 for(const scope of ["root","example","module","saved"] as const)
  for(const kind of ["drawable","immutable","derived"] as const)
   for(const access of ["fixed","dynamic","alias"] as const)it(`${scope} ${kind} ${access}`,async()=>{
    const point=(name:string,x:number,y:number)=>`${kind==="immutable"?"const "+name+":point":"point "+name}=coordinate(x:${x}+N,y:${y})`;
    const body=kind==="derived"?["point A=coordinate(x:23+N,y:41)","point B=coordinate(x:31+N,y:47)","line L=segment(start:A,end:B)","const C:point[]=[L#start,L#end]"]:
     [point("A",23,41),point("B",31,47),"const C:point[]=[A,B]"];
    body.push("const I:number=1",...(access==="alias"?["const D:point[]=C"]:[]),
      `point Result=from(source:${access==="alias"?"D":"C"}[${access==="dynamic"?"I":"1"}])`);
    let elements,opts;
    if(scope==="saved"){
     const provider=["nui 1","export module T(N:number){",...body,"}"].join("\n");
     const source=["nui 1",'import "./provider.nui" as lib',"instance One=lib::T(N:0)","instance Two=lib::T(N:100)"].join("\n");
     const graph=await buildRecordImport(source,{"provider.nui":provider},undefined,true);
     expect(graph.errors).toEqual([]);
     const c=graph.compiled;if(!isLastGoodDslDocument(c))throw Error("Missing saved graph");
     elements=c.document.elements;opts=buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:c.document.evaluationLimitIndex});
    }else{
     const raw=(scope==="root"?["nui 1","const N:number=0",...body]:scope==="example"?["nui 1","example {","const N:number=0",...body,"}"]:["nui 1","module T(N:number){",...body,"}","instance One=T(N:0)","instance Two=T(N:100)"]).join("\n");
     const f=fixtureFromSource(raw,true,true);elements=f.elements;opts=optionsFor(f);
    }
    const two=scope==="module"||scope==="saved";
    for(const payload of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
     expect(payload.errors).toEqual([]);
     expect(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name==="Result"?[[g.x,g.y]]:[])).toEqual(two?[[31,47],[131,47]]:[[31,47]]);
     if(kind==="immutable")expect(payload.computedGeometry.filter(g=>g.kind==="point")).toHaveLength(two?2:1);
    }
    if(two&&kind!=="immutable"&&access!=="dynamic"){
     const input=buildRustEvaluationInput(elements,opts);
     const targets=input.geometryInputTargets?.flatMap(row=>row.parameters).flatMap(row=>Array.isArray(row.target)?row.target:[row.target])??[];
     const selected=targets.filter(target=>target.kind==="drawable");
     expect(selected).toHaveLength(2);
     expect(new Set(selected.map(row=>row.elementId)).size).toBe(2);
     if(kind==="derived")expect(selected.every(row=>row.pointKey==="end")).toBe(true);
    }
   });
});
