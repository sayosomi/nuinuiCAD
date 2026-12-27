import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {fixtureFromSource,optionsFor,createRustStdioParityClient} from "./evaluationParitySupport";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
describe("#3174 carry next nominal Record member",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string")throw Error("missing prebuilt Rust evaluator");
  rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
 },120000);
 afterAll(()=>rust?.dispose());
 for(const scope of ["root","example","module"] as const)for(const throughConst of [false,true])it(`${scope} via const=${throughConst}`,async()=>{
  const lines=["const Inputs:number[]=[7,99,23]","for item in Inputs carry total:number=0 {","const typed:Pair?=Pair(x:item)","const chosen:Pair=typed ?? Pair(x:0)","point Mark=coordinate(x:chosen.x,y:0)",...(throughConst?["const dx:number=chosen.x","next total=total+dx"]:["next total=total+chosen.x"]),"}","point Total=coordinate(x:total,y:0)"];
  const raw=["nui 1","record Pair(x:number)",...(scope==="root"?lines:[scope==="module"?"module Scan(){":"example {",...lines,"}",...(scope==="module"?["instance One=Scan()"]:[])])].join("\n");
  const f=fixtureFromSource(raw,true,true),opts=optionsFor(f);
  for(const payload of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
   expect(payload.errors).toEqual([]);
   expect(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name?.includes("Mark")?[g.x]:[])).toEqual([7,99,23]);
   expect(payload.computedGeometry.find(g=>g.kind==="point"&&g.name==="Total")).toMatchObject({x:129,y:0});
  }
 });
 for(const scope of ["root","module"] as const)it(`original optional nominal collection and direct next ${scope}`,async()=>{
  const lines=["const A:Pair=Pair(x:7)","const B:Pair=Pair(x:23)","const Inputs:Pair?[]=[A,none,B]","const fallback:Pair=Pair(x:99)","for item in Inputs carry total:number=0 {","const typed:Pair?=item","const chosen:Pair=typed ?? fallback","point Mark=coordinate(x:chosen.x,y:item?.x ?? 99)","next total=total+chosen.x","}","point Total=coordinate(x:total,y:0)"];
  const raw=["nui 1","record Pair(x:number)",...(scope==="root"?lines:["module Scan(){",...lines,"}","instance A=Scan()","instance B=Scan()"])].join("\n");
  const f=fixtureFromSource(raw,true,true),opts=optionsFor(f),count=scope==="root"?1:2;
  for(const payload of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
   expect(payload.errors).toEqual([]);
   expect(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name?.includes("Mark")?[[g.x,g.y]]:[])).toEqual(Array.from({length:count},()=>[[7,7],[99,99],[23,23]]).flat());
   expect(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name==="Total"?[g.x]:[])).toEqual(Array(count).fill(129));
  }
 });
 for(const scope of ["root","example","module"] as const)for(const throughConst of [false,true])for(const mark of ["item","chosen.v","chosen.w",null] as const)it(`${scope} next field demand via const=${throughConst} drawing=${mark}`,async()=>{
  const body=["const Inputs:number[]=[7,99,23]","for item in Inputs carry total:number=0 {","const typed:Pair?=Pair(v:item,w:item)","const chosen:Pair=typed ?? Pair(v:0,w:0)",...(mark?[`point Mark=coordinate(x:${mark},y:0)`]:[]),...(throughConst?["const read:number=chosen.w","next total=total+read"]:["next total=total+chosen.w"]),"}","point Total=coordinate(x:total,y:0)"];
  const raw=["nui 1","record Pair(v:number,w:number)",...(scope==="root"?body:[scope==="module"?"module Scan(){":"example {",...body,"}",...(scope==="module"?["instance One=Scan()"]:[])])].join("\n");
  const f=fixtureFromSource(raw,true,true),opts=optionsFor(f);
  for(const payload of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
   expect(payload.errors).toEqual([]);
   expect(payload.computedGeometry.find(g=>g.kind==="point"&&g.name==="Total")).toMatchObject({x:129,y:0});
  }
 });
 for(const scope of ["root","example"] as const)for(const member of ["chosen.missing","typed.x","outside.x"])it(`reject wrong next field ${scope} ${member}`,()=>{
  const body=["const Inputs:number[]=[7,99,23]","for item in Inputs carry total:number=0 {","const typed:Pair?=Pair(x:item)","const chosen:Pair=typed ?? Pair(x:0)",`next total=total+${member}`,"}","point Total=coordinate(x:total,y:0)"];
  const source=["nui 1","record Pair(x:number)",...(scope==="root"?body:["example {",...body,"}"])].join("\n");
  expect(()=>fixtureFromSource(source,true,true)).toThrow(/parity source failed to compile/);
 });
});
