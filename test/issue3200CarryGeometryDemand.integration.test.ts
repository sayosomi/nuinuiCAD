import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {fixtureFromSource,optionsFor,createRustStdioParityClient} from "./evaluationParitySupport";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {buildRecordImport} from "./issue1439Support";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";

describe("#3200 immutable geometry dependencies at the expansion boundary",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string")throw Error("Missing native binary");
  rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
 });
 afterAll(()=>rust?.dispose());
 for(const scope of ["root","example","module","saved"] as const)
  for(const before of [true,false])
   for(const kind of ["carry","alias","binder","conditional"] as const)it(`${scope} ${kind} independent drawing=${before}`,async()=>{
    const body=["const A:point=coordinate(x:23+N,y:41)","const B:point=coordinate(x:31+N,y:47)","const C:point[]=[A,B]",
      ...(before?["point Before=from(source:C[0])"]:[]),
      `for i in range(min:0,max:1,step:1)${kind==="binder"?"":" carry Index:number=0"} {`,
      ...(kind==="alias"||kind==="conditional"?["const Copy:number=Index"]:[]),
      ...(kind==="conditional"?["const L:point[]=[A]","const M:point[]=[B]","const Choice:point[]=if(Copy==0){L}else{M}","point Result=from(source:Choice[0])"]:[`point Result=from(source:C[${kind==="alias"?"Copy":kind==="carry"?"Index":"i"}])`]),
      ...(kind==="binder"?[]:["next Index=Index+1"]),"}"];
    let elements,opts;
    if(scope==="saved"){
     const lib=["nui 1","export module T(N:number){",...body,"}"].join("\n");
     const root=["nui 1",'import "./lib.nui" as lib',"instance One=lib::T(N:0)","instance Two=lib::T(N:100)"].join("\n");
     const graph=await buildRecordImport(root,{"lib.nui":lib},undefined,true);
     expect(graph.errors).toEqual([]);const c=graph.compiled;
     if(!isLastGoodDslDocument(c))throw Error("Missing saved graph");
     elements=c.document.elements;opts=buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:c.document.evaluationLimitIndex});
    }else{
     const raw=(scope==="root"?["nui 1","const N:number=0",...body]:scope==="example"?["nui 1","example {","const N:number=0",...body,"}"]:["nui 1","module T(N:number){",...body,"}","instance One=T(N:0)","instance Two=T(N:100)"]).join("\n");
     const f=fixtureFromSource(raw,true,true);elements=f.elements;opts=optionsFor(f);
    }
    const expected=scope==="module"||scope==="saved"?[[23,41],[31,47],[123,41],[131,47]]:[[23,41],[31,47]];
    for(const payload of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
     expect(payload.errors).toEqual([]);
     expect(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name.endsWith("Result")?[[g.x,g.y]]:[])).toEqual(expected);
    }
   });
 for(const scope of ["root","example"] as const)
  for(const selected of [false,true])it(`${scope} conditional external const and lazy inline branch selected=${selected}`,async()=>{
   const body=["const A:point=coordinate(x:23,y:41)","const L:point[]=[A]",`for i in range(min:0,max:0,step:1) carry Index:number=${selected?1:0} {`,"const Copy:number=Index","const Choice:point[]=if(Copy==0){L}else{[(1/0,47)]}","point Result=from(source:Choice[0])","next Index=Index+1","}"];
   const f=fixtureFromSource((scope==="root"?["nui 1",...body]:["nui 1","example {",...body,"}"]).join("\n"),true,true);
   const opts=optionsFor(f);
   for(const payload of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
    if(selected){expect(payload.errors.length).toBeGreaterThan(0);expect(payload.computedGeometry.some(g=>g.name.endsWith("Result"))).toBe(false);}
    else{expect(payload.errors).toEqual([]);expect(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name.endsWith("Result")?[[g.x,g.y]]:[])).toEqual([[23,41]]);}
   }
  });
 for(const before of [true,false])for(const selected of [false,true])it(`loop preparation does not introduce a cycle: B before=${before} selected=${selected}`,async()=>{
   const b="const B:point=coordinate(x:Result[0]#x,y:47)";
   const raw=["nui 1","const A:point=coordinate(x:23,y:41)",...(before?[b]:[]),"const L:point[]=[A]","const M:point[]=[B]",
    `for i in range(min:0,max:0,step:1) carry Index:number=${selected?1:0} {`,"const Copy:number=Index","const Choice:point[]=if(Copy==0){L}else{M}","point Result=from(source:Choice[0])","next Index=Index+1","}",...(!before?[b]:[])].join("\n");
   const f=fixtureFromSource(raw,true,true);const opts=optionsFor(f);
   for(const payload of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
    if(selected){expect(payload.errors.length).toBeGreaterThan(0);expect(payload.computedGeometry.some(g=>g.name.endsWith("Result"))).toBe(false);}
    else{expect(payload.errors).toEqual([]);expect(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name.endsWith("Result")?[[g.x,g.y]]:[])).toEqual([[23,41]]);}
   }
  });
});
