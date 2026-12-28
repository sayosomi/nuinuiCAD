import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {fixtureFromSource,optionsFor,createRustStdioParityClient} from "./evaluationParitySupport";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {buildRecordImport} from "./issue1439Support";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";

describe("#3193 carry frame in geometry collection selection",()=>{
  let rust:ReturnType<typeof createRustStdioParityClient>;
  beforeAll(()=>{
    const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
    if(typeof binary!=="string")throw Error("Missing native evaluator");
    rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  });
  afterAll(()=>rust?.dispose());
  for(const scope of ["root","example","module","saved"] as const)
    for(const kind of ["index","condition"] as const)
      for(const where of ["inside","after"] as const)
        for(const copy of [true,false])
          for(const drawable of [true,false])it(`${scope} ${kind} ${where} copy=${copy} drawable=${drawable}`,async()=>{
            const declaration=drawable?"point":"const";
            const point=(name:string,x:number,y:number)=>`${declaration} ${name}${drawable?"":":point"}=coordinate(x:${x}+N,y:${y})`;
            const source=(v:string)=>kind==="index"?[`point Result=from(source:C[${v}])`]:
              [`const Choice:point[]=if(${v}==1){M}else{L}`,"point Result=from(source:Choice[0])"];
            const selection=[...(copy?["const Copy:number=Index"]:[]),...source(copy?"Copy":"Index")];
            const body=[point("A",23,41),point("B",31,47),"const C:point[]=[A,B]","const L:point[]=[A]","const M:point[]=[B]",
              "const Baseline:number=0","point Before=from(source:C[Baseline])","for i in range(min:0,max:0,step:1) carry Index:number=N/100 {",
              ...(where==="inside"?selection:[]),"next Index=1-Index","}",...(where==="after"?selection:[])];
            const raw=(scope==="root"?["nui 1","const N:number=0",...body]:
              scope==="example"?["nui 1","example {","const N:number=0",...body,"}"]:
              ["nui 1","module T(N:number){",...body,"}","instance One=T(N:0)","instance Two=T(N:100)"]).join("\n");
            const two=scope==="module"||scope==="saved";
            const expected=where==="inside"?[[23,41],...(two?[[131,47]]:[])]:[[31,47],...(two?[[123,41]]:[])];
            let elements,opts;
            if(scope==="saved"){
              const importer=["nui 1",'import "./provider.nui" as lib',"instance One=lib::T(N:0)","instance Two=lib::T(N:100)"].join("\n");
              const provider=["nui 1","export module T(N:number){",...body,"}"].join("\n");
              const graph=await buildRecordImport(importer,{"provider.nui":provider},undefined,true);
              expect(graph.errors).toEqual([]);
              const c=graph.compiled;if(!isLastGoodDslDocument(c))throw Error("Missing saved graph");
              elements=c.document.elements;opts=buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:c.document.evaluationLimitIndex});
            }else{
              const f=fixtureFromSource(raw,true,true);elements=f.elements;opts=optionsFor(f);
            }
            for(const payload of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
              expect(payload.errors).toEqual([]);
              expect(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name.includes("Result")?[[g.x,g.y]]:[])).toEqual(expected);
            }
          });
  for(const bad of ["-1","1.5","2"] as const)it(`invalid runtime carry index ${bad}`,async()=>{
    const source=["nui 1","point A=coordinate(x:0,y:0)","const C:point[]=[A]",
      "for i in range(min:0,max:0,step:1) carry Index:number=0 {",`next Index=${bad}`,"}","point Result=from(source:C[Index])"].join("\n");
    const f=fixtureFromSource(source,true,true),opts=optionsFor(f);
    for(const payload of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
      expect(payload.errors.length).toBeGreaterThan(0);
      expect(payload.computedGeometry.some(g=>g.name==="Result")).toBe(false);
    }
  });
});
