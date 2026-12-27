import {expect,inject,it} from "vitest";
import {fixtureFromSource,optionsFor,createRustStdioParityClient} from "./evaluationParitySupport";
import {prepareRustEvaluation} from "../src/geometry/rustEvaluationRunner";
import {evaluationPayloadToResult} from "../src/geometry/evaluationPayload";
import {relativePathStationSourceProofFor} from "@nuinuicad/nui-language/document";
import {resolveRelativePathStation} from "../src/geometry/relativePathStationInput";

it("resolves relative station inputs from the exact ordinary Rust publication",async()=>{
  const source=`nui 1
point A=coordinate(x:0,y:0)
point B=coordinate(x:20,y:0)
line Axis=segment(start:A,end:B)
point First=onLine(from:Axis#start,distance:5)
reverse Axis()
point Second=onLine(from:Axis#start,ratio:0.25)
const Pure:line=segment(start:(0,0),end:(30,0))
point Third=onLine(from:Pure#end,distance:7)
point Fourth=between(start:(1,2),end:B,ratio:0.5)
point Fifth=between(start:Pure#start,end:Pure#end,distance:4)
`;
  const fixture=fixtureFromSource(source,true,true);
  expect(fixture.compiled?.diagnostics).toEqual([]);
  const prepared=prepareRustEvaluation(fixture.elements,optionsFor(fixture));
  expect(prepared.rustEligible).toBe(true);
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string")throw Error("Missing native fixture binary");
  const client=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  try{
    const result=evaluationPayloadToResult(await client.evaluateInput(prepared.input));
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors??[]).toEqual([]);
    const sourceProof=relativePathStationSourceProofFor(fixture.compiled!.doc);
    for(const [name,length,direction] of [["First",20,1],["Second",20,-1],["Third",30,-1],["Fourth",Math.hypot(19,2),1],["Fifth",30,1]] as const){
      const element=fixture.elements.find(el=>el.name===name)!;
      expect(sourceProof(element)).not.toBeNull();
      const path=resolveRelativePathStation(prepared.input,result,element.id);
      expect(path,name).not.toBeNull();
      expect(path!.traversal.length).toBeCloseTo(length,10);
      expect(Math.sign(path!.traversal.directionsAt(path!.station)!.outgoing!.x)).toBe(direction);
    }
    const first=fixture.elements.find(el=>el.name==="First")!;
    const rows=prepared.input.geometryInputTargets!;
    const pointRow=rows.find(row=>row.elementId===first.id)!;
    const exact=pointRow.parameters.find(row=>row.parameterKey==="endpoint")!;
    expect(exact.target).toMatchObject({kind:"drawable"});
    const withEndpoint=(target:typeof exact.target)=>({...prepared.input,geometryInputTargets:rows.map(row=>
      row===pointRow?{...row,parameters:row.parameters.map(param=>param===exact?{...param,target}:param)}:row)});
    if(!("kind" in exact.target)||exact.target.kind!=="drawable")throw Error("missing exact authored input");
    expect(resolveRelativePathStation(withEndpoint({...exact.target,elementId:"unrelated"}),result,first.id)).toBeNull();
    expect(resolveRelativePathStation(withEndpoint({...exact.target,stagePath:["unpublished"]}),result,first.id)).toBeNull();
    expect(resolveRelativePathStation({...prepared.input,geometryInputTargets:rows.filter(row=>row!==pointRow)},result,first.id)).toBeNull();
  }finally{client.dispose();}
});

it("retains separately materialized Module operand paths and source owner",async()=>{
  const source=`nui 1
module Piece(n:number){
  point A=coordinate(x:0,y:0)
  const B:point=coordinate(x:n,y:0)
  const Path:line=segment(start:A,end:B)
  point Along=onLine(from:Path#end,ratio:0.5)
  point Across=between(start:A,end:B,distance:2)
  export {Along,Across}
}
instance One=Piece(n:10)
instance Two=Piece(n:30)
`;
  const fixture=fixtureFromSource(source,true,true);
  expect(fixture.compiled?.diagnostics).toEqual([]);
  const prepared=prepareRustEvaluation(fixture.elements,optionsFor(fixture));
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string")throw Error("Missing native fixture binary");
  const client=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  try{
    expect(prepared.rustEligible).toBe(true);
    const result=evaluationPayloadToResult(await client.evaluateInput(prepared.input));
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors??[]).toEqual([]);
    const proof=relativePathStationSourceProofFor(fixture.compiled!.doc);
    for(const name of ["Along","Across"]){
      const elements=fixture.elements.filter(el=>el.name===name);
      expect(elements).toHaveLength(2);
      const paths=elements.map(el=>resolveRelativePathStation(prepared.input,result,el.id));
      expect(paths.every(Boolean),name).toBe(true);
      expect(paths.map(path=>path?.ratioLength).sort((a,b)=>a!-b!)).toEqual([10,30]);
      expect(new Set(elements.map(el=>proof(el)?.sourceStatementId)).size).toBe(1);
      expect(elements.every(el=>proof(el)!==null)).toBe(true);
    }
  }finally{client.dispose();}
});
