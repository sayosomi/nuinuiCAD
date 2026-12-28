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
          expect.soft(payload.errors.length).toBeGreaterThan(0);
          expect.soft(payload.errors.every(error=>error.message.includes("evaluation-collection-index-invalid"))).toBe(true);
          expect.soft(payload.computedGeometry.some(g=>g.name==="Result")).toBe(false);
        }else{
          expect.soft(payload.errors).toEqual([]);
          expect.soft(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name==="Result"?[[g.x,g.y]]:[])).toEqual(two?[[23,41],[123,41]]:[[23,41]]);
        }
      }
    });
});
