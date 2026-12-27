import {expect,inject,it} from "vitest";
import {fixtureFromSource,optionsFor,createRustStdioParityClient} from "./evaluationParitySupport";
import {prepareRustEvaluation} from "../src/geometry/rustEvaluationRunner";
import {evaluationPayloadToResult} from "../src/geometry/evaluationPayload";
import {relativePathStationSourceProofFor} from "@nuinuicad/nui-language/document";
import {resolveRelativePathStation} from "../src/geometry/relativePathStationInput";
import {proveLocalRelativePathFormalInput,prepareRelativePathStationCandidate,relativePathStationCandidateMatches} from "../vscode-extension/src/relativePathStationCandidate";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";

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
    const formal=await client.evaluateInput(prepared.input);
    const result=evaluationPayloadToResult(formal);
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
    const compiled=fixture.compiled!.doc;
    if(!isLastGoodDslDocument(compiled))throw Error("Missing exact source");
    const raw=source.replaceAll("\n","\r\n");
    const candidate=prepareRelativePathStationCandidate({compiled,rawSource:raw,formalInput:prepared.input,formal,elementId:first.id,
      samples:[{dx:18,dy:0},{dx:-3,dy:4}]});
    expect(candidate).toMatchObject({status:"ready",nextValue:15,sourceText:raw.replace("distance:5","distance:15")});
    if(candidate?.status!=="ready")throw Error("Missing candidate");
    const preview=await client.evaluateInput(candidate.input);
    expect(relativePathStationCandidateMatches(candidate,preview)).toBe(true);
    expect(preview.preMutationGeometry?.find(row=>row.elementId===first.id)).toMatchObject({x:15,y:0});
    expect(prepareRelativePathStationCandidate({compiled,rawSource:raw+" ",formalInput:prepared.input,formal,elementId:first.id,samples:[{dx:1,dy:0}]})).toBeNull();
    expect(prepareRelativePathStationCandidate({compiled,rawSource:raw,formalInput:prepared.input,formal,elementId:first.id,samples:[{dx:0,dy:5}]})).toEqual({status:"noop"});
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
  point Dep=offset(from:Along,dx:1,dy:0)
  export {Along,Across,Dep}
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
    const formal=await client.evaluateInput(prepared.input);
    const result=evaluationPayloadToResult(formal);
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
    const compiled=fixture.compiled!.doc;
    if(!isLastGoodDslDocument(compiled))throw Error("Missing exact source");
    const along=fixture.elements.filter(el=>el.name==="Along").find(el=>resolveRelativePathStation(prepared.input,result,el.id)?.ratioLength===10)!;
    const candidate=prepareRelativePathStationCandidate({compiled,rawSource:source,formalInput:prepared.input,formal,elementId:along.id,samples:[{dx:-3,dy:4}]});
    expect(candidate).toMatchObject({status:"ready",nextValue:1,sourceText:source.replace("ratio:0.5","ratio:1")});
    if(candidate?.status!=="ready")throw Error("Missing Module candidate");
    expect(candidate.affectedIds).toHaveLength(2);
    const preview=await client.evaluateInput(candidate.input);
    expect(relativePathStationCandidateMatches(candidate,preview)).toBe(true);
    expect(preview.computedGeometry.filter(row=>row.kind==="point"&&row.name==="Along").map(row=>row.kind==="point"?row.x:null)).toEqual([0,0]);
    expect(preview.computedGeometry.filter(row=>row.kind==="point"&&row.name==="Dep").map(row=>row.kind==="point"?row.x:null)).toEqual([1,1]);
  }finally{client.dispose();}
});


it("rebinds a local formal request by exact source IDs and full native input, not geometry names",()=>{
 const source="nui 1\npoint Start=coordinate(x:0,y:0)\npoint End=coordinate(x:100,y:0)\nline Rail=segment(start:Start,end:End)\npoint Follow=onLine(from:Rail#start,ratio:0.5)\n";
 const a=fixtureFromSource(source,true,true),b=fixtureFromSource(source,true,true);
 const authority=a.compiled!.doc,local=b.compiled!.doc;
 if(!isLastGoodDslDocument(authority)||!isLastGoodDslDocument(local))throw Error("Missing source");
 const ids=[...local.statementMap.statementIdByStatementIndex!];
 const formalInput=prepareRustEvaluation(local.document.elements,optionsFor(b)).input;
 const args={authority,rawSource:source,sourceRevision:local.spans.sourceMap.sourceRevision,statementIds:ids,formalInput};
 expect(proveLocalRelativePathFormalInput(args)?.compiled.document.elements.map(g=>g.id)).toEqual(local.document.elements.map(g=>g.id));
 expect(proveLocalRelativePathFormalInput({...args,formalInput:{...formalInput,elements:formalInput.elements.slice(1)}})).toBeNull();
 expect(proveLocalRelativePathFormalInput({...args,statementIds:ids.map(([index,id],i)=>[index,i===1?ids[0]![1]:id] as const)})).toBeNull();
 expect(proveLocalRelativePathFormalInput({...args,rawSource:source+"// stale"})).toBeNull();
});

it("real native stationary cubic endpoints and a fold retain their ordered drag direction",async()=>{
 const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
 if(typeof binary!=="string")throw Error("Missing native fixture binary");
 const client=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
 try{
  for(const [curve,samples,expected] of [
   ["bezier(start:(0,0),end:(20,0),startLength:0,endLength:0)",[{dx:5,dy:0}],0.25],
   ["bezier(start:(0,0),end:(10,0),startAngle:0,startLength:20,endLength:0)",[{dx:12.5,dy:0},{dx:-2,dy:0}],14.5/15]
  ] as const){
   const source=`nui 1\ncurve Rail=${curve}\npoint Follow=onLine(from:Rail#start,ratio:0)\n`;
   const fixture=fixtureFromSource(source,true,true),compiled=fixture.compiled!.doc;
   if(!isLastGoodDslDocument(compiled))throw Error("Missing compiled");
   const input=prepareRustEvaluation(fixture.elements,optionsFor(fixture)).input;
   const formal=await client.evaluateInput(input);expect(formal.errors).toEqual([]);
   const target=fixture.elements.find(el=>el.name==="Follow")!;
   const candidate=prepareRelativePathStationCandidate({compiled,rawSource:source,formalInput:input,formal,elementId:target.id,samples});
   if(candidate?.status!=="ready")throw Error("Station did not move "+JSON.stringify(candidate));
   expect(candidate.nextValue).toBeCloseTo(expected,10);
   expect(relativePathStationCandidateMatches(candidate,await client.evaluateInput(candidate.input))).toBe(true);
  }
 }finally{client.dispose();}
});

it("real Rust mixed joined path retains tiny analytic endpoint differences and remains draggable from both ends",async()=>{
 const source=["nui 1","line L=segment(start:(-10,0),end:(0,0))","arc A=arc(center:(0,10),radius:10,start:270,end:360,direction:@counterclockwise)","curve B=bezier(start:(10,10),startAngle:0,startLength:3,end:(20,10),endAngle:0,endLength:3)","line Rail=join(paths:[L,A,B],closed:false)","point F=onLine(from:Rail#start,distance:5)","point G=onLine(from:Rail#end,distance:5)",""].join("\n");
 const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
 if(typeof binary!=="string")throw Error("Missing native fixture binary");
 const client=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
 try{
  const fixture=fixtureFromSource(source,true,true),compiled=fixture.compiled!.doc;
  if(!isLastGoodDslDocument(compiled))throw Error("Missing exact compiled source");
  const input=prepareRustEvaluation(fixture.elements,optionsFor(fixture)).input,formal=await client.evaluateInput(input);
  expect(formal.errors).toEqual([]);
  const rail=formal.computedGeometry.find(row=>row.kind==="joinedPath"&&row.name==="Rail");
  if(rail?.kind!=="joinedPath")throw Error("Missing native rail");
  expect(rail.segments).toHaveLength(3);
  expect(rail.segments[0]!.end.x).not.toBe(rail.segments[1]!.start.x);
  const geometry=evaluationPayloadToResult(formal);
  for(const [name,dx,nextX,nextY] of [["F",1,-4,0],["G",-1,14,10]] as const){
   const element=fixture.elements.find(row=>row.name===name)!;
   const resolved=resolveRelativePathStation(input,geometry,element.id);expect(resolved).not.toBeNull();
   expect(resolved!.traversal.length).toBeCloseTo(20+5*Math.PI,10);
   const candidate=prepareRelativePathStationCandidate({compiled,rawSource:source,formalInput:input,formal,elementId:element.id,samples:[{dx,dy:0}]});
   if(candidate?.status!=="ready")throw Error("Missing ready station");
   expect(candidate.nextValue).toBe(6);
   const preview=await client.evaluateInput(candidate.input);expect(relativePathStationCandidateMatches(candidate,preview)).toBe(true);
   const point=preview.preMutationGeometry?.find(row=>row.kind==="point"&&row.name===name);
   expect(point?.kind).toBe("point");if(point?.kind!=="point")throw Error("Missing preview point");
   expect(point.x).toBeCloseTo(nextX,10);expect(point.y).toBeCloseTo(nextY,10);
   expect(preview.computedGeometry.find(row=>row.kind==="joinedPath"&&row.name==="Rail")).toEqual(rail);
  }
 }finally{client.dispose();}
});

it("#2771 exact two-path Human fixture publishes both relative draggable points",async()=>{
  const source=`nui 1
point A = coordinate(x: 0, y: 40)
point B = coordinate(x: 100, y: 40)
line Rail = segment(start: A, end: B)
point Slide = onLine(from: Rail#start, distance: 35)

point C = coordinate(x: 0, y: 0)
point D = coordinate(x: 100, y: 0)
line Lower = segment(start: C, end: D)
point Middle = between(start: C, end: D, ratio: 0.6)
`;
  const f=fixtureFromSource(source,true,true);
  expect(f.compiled?.diagnostics).toEqual([]);
  const prepared=prepareRustEvaluation(f.elements,optionsFor(f));
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
  try{
    const native=await rust.evaluateInput(prepared.input);
    const evaluated=evaluationPayloadToResult(native);
    expect(evaluated.errors).toEqual([]);
    for(const [name,x,y] of [["Slide",35,40],["Middle",60,0]] as const){
      const element=f.elements.find(e=>e.name===name)!;
      expect(evaluated.computedGeometry.get(element.id)).toMatchObject({x,y});
      const proof=relativePathStationSourceProofFor(f.compiled!.doc);
      expect(proof(element),name).not.toBeNull();
      expect(resolveRelativePathStation(prepared.input,evaluated,element.id),name).not.toBeNull();
    }
  }finally{await rust.dispose();}
});
