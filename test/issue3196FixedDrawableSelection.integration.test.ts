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
   for(const access of ["fixed0","fixed1","dynamic","alias"] as const)it(`${scope} ${kind} ${access}`,async()=>{
    const ordinal=access==="fixed0"?0:1;
    const point=(name:string,x:number,y:number)=>`${kind==="immutable"?"const "+name+":point":"point "+name}=coordinate(x:${x}+N,y:${y})`;
    const body=kind==="derived"?["point A=coordinate(x:23+N,y:41)","point B=coordinate(x:31+N,y:47)","line L=segment(start:A,end:B)","const C:point[]=[L#start,L#end]"]:
     [point("A",23,41),point("B",31,47),"const C:point[]=[A,B]"];
    body.push("const I:number=1",...(access==="alias"?["const D:point[]=C"]:[]),
      `point Result=from(source:${access==="alias"?"D":"C"}[${access==="dynamic"?"I":String(ordinal)}])`);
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
    for(const [engine,payload] of [["TS",evaluateElementsReferencePayload(elements,opts)],["Rust",await rust.evaluate(elements,opts)]] as const){
     expect.soft(payload.errors,engine).toEqual([]);
     const [x,y]=ordinal===0?[23,41]:[31,47];
     expect.soft(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name==="Result"?[[g.x,g.y]]:[]),engine).toEqual(two?[[x,y],[x+100,y]]:[[x,y]]);
     if(kind==="immutable")expect(payload.computedGeometry.filter(g=>g.kind==="point")).toHaveLength(two?2:1);
    }
    if(kind!=="immutable"&&access!=="dynamic"){
     const input=buildRustEvaluationInput(elements,opts);
     const resultIds=new Set(elements.filter(e=>e.name==="Result").map(e=>e.id));
     const targets=input.geometryInputTargets?.filter(row=>resultIds.has(row.elementId)).flatMap(row=>row.parameters.filter(p=>p.parameterKey==="source")).flatMap(row=>Array.isArray(row.target)?row.target:[row.target])??[];
     const selected=targets.filter(target=>target.kind==="drawable");
     const expectedIds=elements.filter(e=>e.name===(kind==="derived"?"L":ordinal===0?"A":"B")).map(e=>e.id).sort();
     expect(selected).toHaveLength(two?2:1);
     expect(selected.map(row=>row.elementId).sort()).toEqual(expectedIds);
     expect(selected.every(row=>row.geometryType==="point")).toBe(true);
     if(kind==="derived")expect(selected.every(row=>row.pointKey===(ordinal===0?"start":"end"))).toBe(true);
    }
   });
  it.each([0,1])("fixed selection demands only the selected drawable in a calculation-only call (%s)",async ordinal=>{
    const source=[
      "nui 1","module T(good:number,bad:number){","point A=coordinate(x:good,y:41)","point B=coordinate(x:bad,y:47)",
      "const C:point[]=[A,B]",`point Result=from(source:C[${ordinal}])`,"const Out:number=Result#x","export {Out}","}",
      "instance I=T(good:23,bad:1/0)","point Reader=coordinate(x:I.Out,y:0)"
    ].join("\n");
    const f=fixtureFromSource(source,true,true),id=f.elements.find(e=>e.name==="I")!.id;
    const opts={...optionsFor(f),calculationOnlyModuleIds:new Set([id])};
    for(const [engine,payload] of [["TS",evaluateElementsReferencePayload(f.elements,opts)],["Rust",await rust.evaluate(f.elements,opts)]] as const){
      const read=payload.computedGeometry.find(g=>g.kind==="point"&&g.name==="Reader");
      if(ordinal===0){
        expect.soft(payload.errors,engine).toEqual([]);
        expect.soft(read,engine).toMatchObject({x:23,y:0});
        expect.soft(payload.computedGeometry.some(g=>g.name==="B"),engine).toBe(false);
      }else{
        expect.soft(payload.errors.length,engine).toBeGreaterThan(0);
        expect.soft(read,engine).toBeUndefined();
      }
    }
  });
  it.each([0,1])("ordinary offset, segment, and line selection retain their typed operands (%s)",async ordinal=>{
    const source=[
      "nui 1","module T(N:number){","point A=coordinate(x:N+23,y:41)","point B=coordinate(x:N+31,y:47)",
      "const C:point[]=[A,B]",`point Offset=offset(from:C[${ordinal}],dx:2,dy:3)`,
      "line L=segment(start:C[0],end:C[1])","const Lines:line[]=[L]","line Copy=from(source:Lines[0])","}",
      "instance One=T(N:0)","instance Two=T(N:100)"
    ].join("\n");
    const f=fixtureFromSource(source,true,true),opts=optionsFor(f);
    for(const [engine,payload] of [["TS",evaluateElementsReferencePayload(f.elements,opts)],["Rust",await rust.evaluate(f.elements,opts)]] as const){
      expect.soft(payload.errors,engine).toEqual([]);
      const offsets=payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name==="Offset"?[[g.x,g.y]]:[]);
      expect.soft(offsets,engine).toEqual((ordinal===0?[0,100].map(n=>[n+25,44]):[0,100].map(n=>[n+33,50])));
      const lines=payload.computedGeometry.filter(g=>g.kind==="line"&&g.name==="Copy");
      expect.soft(lines,engine).toHaveLength(2);
      expect.soft(lines.map(g=>g.kind==="line"?[g.start.x,g.start.y,g.end.x,g.end.y]:[]),engine).toEqual([[23,41,31,47],[123,41,131,47]]);
    }
  });
  it.each([2,0.5])("invalid dynamic index is still rejected after the selected target fix (%s)",async invalid=>{
    const source=["nui 1","module T(N:number){","point A=coordinate(x:N+23,y:41)","point B=coordinate(x:N+31,y:47)","const C:point[]=[A,B]",`const I:number=${invalid}`,"point Result=from(source:C[I])","}","instance One=T(N:0)","instance Two=T(N:100)"].join("\n");
    const f=fixtureFromSource(source,true,true),opts=optionsFor(f);
    for(const [engine,payload] of [["TS",evaluateElementsReferencePayload(f.elements,opts)],["Rust",await rust.evaluate(f.elements,opts)]] as const){
      expect.soft(payload.errors.length,engine).toBeGreaterThan(0);
      expect.soft(payload.errors.every(e=>e.message.includes("evaluation-collection-index-invalid")),engine).toBe(true);
      expect.soft(payload.computedGeometry.some(g=>g.name==="Result"),engine).toBe(false);
    }
  });

  for(const scope of ["root","module"] as const) for(const ordinal of [0,1]) it(`${scope} fixed derived member retains the transformed line stage (${ordinal})`,async()=>{
    const body=["line L=segment(start:(N+23,41),end:(N+31,47))","move L(from:(0,0),to:(5,7))","const C:point[]=[L#start,L#end]","move L(from:(0,0),to:(50,70))",`point Result=from(source:C[${ordinal}])`];
    const source=(scope==="root"?["nui 1","const N:number=0",...body]:["nui 1","module T(N:number){",...body,"}","instance One=T(N:0)","instance Two=T(N:100)"]).join("\n");
    const f=fixtureFromSource(source,true,true),opts=optionsFor(f);
    const targets=buildRustEvaluationInput(f.elements,opts).geometryInputTargets?.filter(row=>f.elements.some(e=>e.id===row.elementId&&e.name==="Result")).flatMap(row=>row.parameters).flatMap(row=>Array.isArray(row.target)?row.target:[row.target])??[];
    expect(targets).toHaveLength(scope==="root"?1:2);
    for(const target of targets) expect(target).toMatchObject({kind:"drawable",geometryType:"point",pointKey:ordinal===0?"start":"end",stagePath:["$prefix:3"]});
    for(const [engine,payload] of [["TS",evaluateElementsReferencePayload(f.elements,opts)],["Rust",await rust.evaluate(f.elements,opts)]] as const){
      expect.soft(payload.errors,engine).toEqual([]);
      const [x,y]=ordinal===0?[28,48]:[36,54];
      expect.soft(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name==="Result"?[[g.x,g.y]]:[]),engine).toEqual(scope==="root"?[[x,y]]:[[x,y],[x+100,y]]);
    }
  });

});
