import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {fixtureFromSource,optionsFor,createRustStdioParityClient} from "./evaluationParitySupport";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {buildRecordImport} from "./issue1439Support";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";

describe("#3201 legal forward geometry collection selections",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{
   const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
   if(typeof binary!=="string")throw Error("Missing native binary");
   rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
 });
 afterAll(()=>rust?.dispose());
 for(const scope of ["root","example","module","saved"] as const)
  for(const forward of [true,false])
   for(const index of ["I","I+0","0","I+2","I+0.5"] as const)
    for(const drawable of [true,false])it(`${scope} before=${forward} index=${index} drawable=${drawable}`,async()=>{
      const point=(name:string,x:number,y:number)=>`${drawable?"point "+name:"const "+name+":point"}=coordinate(x:${x}+N,y:${y})`;
      const decl=[point("A",23,41),point("B",31,47),"const C:point[]=[A,B]","const I:number=0"];
      const use=`point Result=from(source:C[${index}])`;
      const body=forward?[use,...decl]:[...decl,use];
      let elements,opts;
      if(scope==="saved"){
        const lib=["nui 1","export module T(N:number){",...body,"}"].join("\n");
        const root=["nui 1",'import "./lib.nui" as lib',"instance One=lib::T(N:0)","instance Two=lib::T(N:100)"].join("\n");
        const graph=await buildRecordImport(root,{"lib.nui":lib},undefined,true);
        expect(graph.errors).toEqual([]);
        const c=graph.compiled;if(!isLastGoodDslDocument(c))throw Error("Missing saved graph");
        elements=c.document.elements;opts=buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:c.document.evaluationLimitIndex});
      }else{
        const raw=(scope==="root"?["nui 1","const N:number=0",...body]:scope==="example"?["nui 1","example {","const N:number=0",...body,"}"]:["nui 1","module T(N:number){",...body,"}","instance One=T(N:0)","instance Two=T(N:100)"]).join("\n");
        const f=fixtureFromSource(raw,true,true);elements=f.elements;opts=optionsFor(f);
      }
      const two=scope==="module"||scope==="saved";
      for(const [engine,payload] of [["TS",evaluateElementsReferencePayload(elements,opts)],["Rust",await rust.evaluate(elements,opts)]] as const){
        if(index==="I+2"||index==="I+0.5"){
          expect.soft(payload.errors.length,engine).toBeGreaterThan(0);
          expect.soft(payload.errors.every(error=>error.message.includes("evaluation-collection-index-invalid")),engine).toBe(true);
          expect.soft(payload.computedGeometry.some(g=>g.name==="Result"),engine).toBe(false);
        }else{
          expect.soft(payload.errors,engine).toEqual([]);
          expect.soft(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name==="Result"?[[g.x,g.y]]:[]),engine).toEqual(two?[[23,41],[123,41]]:[[23,41]]);
        }
      }
    });
  for(const scope of ["root","example","module"] as const) for(const selected of [false,true]) for(const forward of [false,true]) it(`${scope} selected branch only / poison=${selected} / forward=${forward}`,async()=>{
    const declarations=[
      `const Flag:boolean=${!selected}`,
      "const C:point[]=if(Flag){[(23+N,41)]}else{[(1/0,47)]}",
      "const I:number=0"
    ];
    const consumer="point Result=from(source:C[I])";
    const body=forward?[consumer,...declarations]:[...declarations,consumer];
    const raw=(scope==="root"?["nui 1","const N:number=0",...body]:scope==="example"?["nui 1","example {","const N:number=0",...body,"}"]:["nui 1","module T(N:number){",...body,"}","instance One=T(N:0)","instance Two=T(N:100)"]).join("\n");
    const f=fixtureFromSource(raw,true,true),opts=optionsFor(f);
    for(const [engine,payload] of [["TS",evaluateElementsReferencePayload(f.elements,opts)],["Rust",await rust.evaluate(f.elements,opts)]] as const){
      const points=payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name==="Result"?[[g.x,g.y]]:[]);
      if(!selected){
        expect.soft(payload.errors,engine).toEqual([]);
        expect.soft(payload.geometryValueErrors??[],engine).toEqual([]);
        expect.soft(points,engine).toEqual(scope==="module"?[[23,41],[123,41]]:[[23,41]]);
      }else{
        expect.soft(payload.errors.length+(payload.geometryValueErrors?.length??0),engine).toBeGreaterThan(0);
        expect.soft(points,engine).toEqual([]);
      }
    }
  });
  for(const scope of ["root","example","module"] as const) it(`${scope} existing immutable selected geometry alias`,async()=>{
    const declarations=["const A:point=coordinate(x:23+N,y:41)","const B:point=coordinate(x:31+N,y:47)","const C:point[]=[A,B]","const I:number=1"];
    const consumer=["const Selected:point=from(source:C[I])","point Result=from(source:Selected)"];
    const body=[...declarations,...consumer];
    const raw=(scope==="root"?["nui 1","const N:number=0",...body]:scope==="example"?["nui 1","example {","const N:number=0",...body,"}"]:["nui 1","module T(N:number){",...body,"}","instance One=T(N:0)","instance Two=T(N:100)"]).join("\n");
    const f=fixtureFromSource(raw,true,true),opts=optionsFor(f);
    for(const [engine,payload] of [["TS",evaluateElementsReferencePayload(f.elements,opts)],["Rust",await rust.evaluate(f.elements,opts)]] as const){
      expect.soft(payload.errors,engine).toEqual([]);
      expect.soft(payload.geometryValueErrors??[],engine).toEqual([]);
      expect.soft(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name==="Result"?[[g.x,g.y]]:[]),engine).toEqual(scope==="module"?[[31,47],[131,47]]:[[31,47]]);
    }
  });

});
