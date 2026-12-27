import {afterAll,beforeAll,expect,inject,it} from "vitest";
import {compileDslDocument,createModuleRuntimeContext} from "@nuinuicad/nui-language";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {analyzeMultiDocumentModuleSemantics,buildMultiDocumentImportGraph,documentIdFromHost,moduleDeclarationContributor,savedSourceFingerprintFromHost} from "@nuinuicad/nui-language/workspace";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import {prepareRustEvaluation} from "../src/geometry/rustEvaluationRunner";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {createRustStdioParityClient} from "./evaluationParitySupport";

let rust:ReturnType<typeof createRustStdioParityClient>;
beforeAll(()=>{rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});});
afterAll(()=>rust?.dispose());

const evaluate=async (body:readonly string[],provider?:readonly string[])=>{
  const source=["nui 1",...body].join("\n");
  const root={kind:"root-current" as const,documentId:documentIdFromHost("file:///3277/root.nui"),sourceRevision:9,normalizedSource:source};
  const graph=await buildMultiDocumentImportGraph({root,stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],
    loader:{loadSavedDependency:async()=>provider?{status:"loaded",snapshot:{kind:"dependency-saved",documentId:documentIdFromHost("file:///3277/provider.nui"),
      savedSourceFingerprint:savedSourceFingerprintFromHost("provider:1"),normalizedSource:["nui 1",...provider].join("\n")}}:{status:"failed",reason:"missing"}}});
  const artifact=graph.nodes.get(root.documentId)!.artifact;
  const compiled=compileDslDocument(source,{preparsed:artifact.parsed,sourceRevision:9,assignedStatementIds:artifact.statementIdByStatementIndex,
    stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}))});
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("Missing canonical document");
  const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined});
  const prepared=prepareRustEvaluation(compiled.document.elements,options);
  expect(prepared.rustEligible).toBe(true);
  return [evaluateElementsReferencePayload(compiled.document.elements,options),await rust.evaluateInput(prepared.input)];
};
const cases = [
  {kind:"property", statements:["const Guide:point=coordinate(x:I+1,y:0)","point Force=coordinate(x:Guide#x,y:1)"], expected:[1,2,3]},
  {kind:"alias", statements:["const Guide:point=coordinate(x:I+1,y:0)","const Alias:point=Guide","point Force=coordinate(x:Alias#x,y:1)"], expected:[1,2,3]},
  {kind:"builtin", statements:["const Guide:point=coordinate(x:I+1,y:0)","point Base=coordinate(x:0,y:0)","point Force=coordinate(x:distance(Base,Guide),y:1)"], expected:[1,2,3]},
  {kind:"line constructor and endpoint", statements:["const Guide:line=segment(start:(I+1,0),end:(I+1,I+10))","point Force=coordinate(x:Guide#length+Guide#start#x,y:1)"], expected:[11,13,15]},
  {kind:"nested construction", statements:["const Guide:point=coordinate(x:I+1,y:0)","const Offset:point=offset(from:Guide,dx:10,dy:0)","point Force=coordinate(x:Offset#x,y:1)"], expected:[11,12,13]},
  {kind:"drawing source", statements:["const Guide:point=coordinate(x:I+1,y:0)","point Force=from(source:Guide)"], expected:[1,2,3]},
  {kind:"array", statements:["const Guide:point=coordinate(x:I+1,y:0)","const Points:point[]=[Guide,(99,0)]","point Force=coordinate(x:Points[0]#x,y:1)"], expected:[1,2,3]},
  {kind:"binding", statements:["const Guide:point=coordinate(x:I+1,y:0)","const Value:number=Guide#x","point Force=coordinate(x:Value,y:1)"], expected:[1,2,3]},
  {kind:"unused poison", statements:["const Bad:point=coordinate(x:1/0,y:0)","const Guide:point=coordinate(x:I+1,y:0)","point Force=coordinate(x:Guide#x,y:1)"], expected:[1,2,3]},
  {kind:"conditional consumer", statements:["const Guide:point=coordinate(x:I+1,y:0)","if(Guide#x>1){","point Force=coordinate(x:I+1,y:1)","}"], expected:[2,3]},
  {kind:"optional alias", statements:["const Maybe:point?=if(I>0){coordinate(x:I,y:0)}else{none}","const Alias:point?=Maybe","point Force=coordinate(x:Alias?#x ?? -1,y:1)"], expected:[-1,1,2]},
  {kind:"optional alias chain", statements:["const Maybe:point?=if(I>0){coordinate(x:I,y:0)}else{none}","const Alias:point?=Maybe","const Again:point?=Alias","point Force=coordinate(x:Again?#x ?? -1,y:1)"], expected:[-1,1,2]},
  {kind:"optional path alias", statements:["const Maybe:path?=if(I>0){segment(start:(I,0),end:(I,10+I))}else{none}","const Alias:path?=Maybe","point Force=coordinate(x:Alias?#length ?? -1,y:1)"], expected:[-1,11,12]},
  {kind:"optional alias coalesce", statements:["const Maybe:point?=if(I>0){coordinate(x:I,y:0)}else{none}","const Alias:point?=Maybe","const Fallback:point=Alias ?? coordinate(x:-1,y:0)","point Force=coordinate(x:Fallback#x,y:1)"], expected:[-1,1,2]},
  {kind:"optional alias match", statements:["const Maybe:point?=if(I>0){coordinate(x:I,y:0)}else{none}","const Alias:point?=Maybe","const Value:number=match Alias {none=>-1 some G=>G#x}","point Force=coordinate(x:Value,y:1)"], expected:[-1,1,2]},
  {kind:"optional property", statements:["const Maybe:point?=if(I>0){coordinate(x:I,y:0)}else{none}","point Force=coordinate(x:Maybe?#x ?? -1,y:1)"], expected:[-1,1,2]},
  {kind:"optional match presence", statements:["const Maybe:point?=if(I>0){coordinate(x:I,y:0)}else{none}","const Value:number=match Maybe {none=>-1 some G=>G#x}","point Force=coordinate(x:Value,y:1)"], expected:[-1,1,2]},
  {kind:"optional unselected poison", statements:["const Maybe:point?=if(I>0){coordinate(x:1/I,y:0)}else{none}","point Force=coordinate(x:Maybe?#x ?? -1,y:1)"], expected:[-1,1,.5]},
  {kind:"optional path receiver", statements:["const Maybe:path?=if(I>0){segment(start:(I,0),end:(I,10))}else{none}","point Force=coordinate(x:Maybe?#length ?? -1,y:1)"], expected:[-1,10,10]},
  {kind:"optional short circuit", statements:["const Maybe:point?=if(I>0){coordinate(x:I,y:0)}else{coordinate(x:1/0,y:0)}","point Force=coordinate(x:if(I>0){Maybe?#x ?? -1}else{0},y:1)"], expected:[0,1,2]},
  {kind:"inactive and frame error", statements:["const Guide:point=coordinate(x:1/I,y:0)","if(I>0){","point Force=coordinate(x:Guide#x,y:1)","}"], expected:[1,0.5]},
] as const;
it.each(cases.flatMap(c=>["local","saved","nested",...(c.kind==="optional property"||c.kind==="optional match presence"||c.kind==="optional unselected poison"||c.kind.startsWith("optional alias")||c.kind==="optional path alias"?["static"]:[])].map(scope=>({scope,...c}))))("#3277 $scope $kind",async({scope,statements,expected})=>{
  const provider=["export module M(I:number){",...statements,"}",...(scope==="nested"?["export module Outer(J:number){","instance Inner=M(I:J)","}"]:[])];
  const body=[...(scope==="saved"?['import "./provider.nui" as p']:provider),
    ...(scope==="static"?["instance A=M(I:0)","instance B=M(I:1)","instance C=M(I:2)"]:
    ["for k in range(min:0,max:2,step:1){",scope==="saved"?"instance A=p::M(I:k)":scope==="nested"?"instance A=Outer(J:k)":"instance A=M(I:k)","}"])];
  for(const [index,result] of (await evaluate(body,scope==="saved"?provider:undefined)).entries()){
    expect(result.errors, index?"native":"reference").toEqual([]);
    expect(result.geometryValueErrors??[],index?"native const":"reference const").toEqual([]);
    expect(result.computedGeometry.filter(r=>r.kind==="point"&&r.name?.endsWith("Force")).map(r=>r.kind==="point"?r.x:null)).toEqual(expected);
  }
});
it.each([
  {kind:"static",body:["module M(I:number){","const Guide:point=coordinate(x:I,y:0)","point Force=coordinate(x:Guide#x,y:1)","}","instance A=M(I:10)","instance B=M(I:20)"],expected:[10,20]},
  {kind:"two caller/inner loop",body:["module Inner(I:number){","const Guide:point=coordinate(x:I,y:0)","point Force=coordinate(x:Guide#x,y:1)","}","module M(I:number){","for j in range(min:0,max:1,step:1){","instance In=Inner(I:I*10+j)","}","}","for k in range(min:0,max:1,step:1){","instance A=M(I:k)","instance B=M(I:k+2)","}"],expected:[0,1,10,11,20,21,30,31]},
  {kind:"zero",body:["module M(I:number){","const Guide:point=coordinate(x:1/0,y:0)","point Force=coordinate(x:Guide#x,y:1)","}","const Empty:number[]=[]","for k in Empty{","instance A=M(I:k)","}"],expected:[]},
  {kind:"raw input",body:["module M(I:number){","const Guide:point=coordinate(x:I+1,y:0)","point Marker=from(source:Guide)","point Force=coordinate(x:Marker#x,y:1)","}","for k in range(min:0,max:2,step:1){","instance A=M(I:k)","}"],expected:[1,2,3]},
  {kind:"carry",body:["module M(I:number){","const Guide:point=coordinate(x:I+2,y:0)","point Seed=coordinate(x:I,y:0)","for j in range(min:0,max:1,step:1) carry Last:point=Seed{","next Last=Guide","}","point Force=from(source:Last)","}","for k in range(min:0,max:2,step:1){","instance A=M(I:k*10)","}"],expected:[2,12,22]},
])("#3277 $kind frame controls",async({kind,body,expected})=>{
  for(const [index,result] of (await evaluate(body)).entries()){
    expect(result.errors, index?"native":"reference").toEqual([]);
    expect(result.geometryValueErrors??[],index?"native const":"reference const").toEqual([]);
    const actual=result.computedGeometry.filter(r=>r.kind==="point"&&r.name?.endsWith("Force")).map(r=>r.kind==="point"?r.x:0);
    expect(kind==="two caller/inner loop"?actual.sort((a,b)=>a-b):actual).toEqual(expected);
  }
});
it("generated construction input does not force a geometry value",async()=>{
  const body=["module M(I:number){","const Guide:point=coordinate(x:I+1,y:1/0)","point Force=coordinate(x:Guide#input#x,y:1)","}","for k in range(min:0,max:2,step:1){","instance A=M(I:k)","}"];
  for(const result of await evaluate(body)){
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors??[]).toEqual([]);
    expect(result.computedGeometry.filter(r=>r.kind==="point"&&r.name?.endsWith("Force")).map(r=>r.kind==="point"?r.x:0)).toEqual([1,2,3]);
  }
});
it("generated text interpolation consumes the same const value",async()=>{
  const body=["module M(I:number){","const Guide:point=coordinate(x:I+1,y:0)",'text Force=label(anchor:(0,0),text:"${Guide#x}",size:3)',"}","for k in range(min:0,max:2,step:1){","instance A=M(I:k)","}"];
  for(const result of await evaluate(body)){
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors??[]).toEqual([]);
    expect(result.computedGeometry.filter(r=>r.kind==="text"&&r.name?.endsWith("Force")).map(r=>r.kind==="text"?r.text:"")).toEqual(["1","2","3"]);
  }
});
it.each([false,true])("a failed generated call preserves ordinary Module failure isolation (const=%s)",async useConst=>{
  const body=["module M(I:number){",...(useConst?["const Guide:point=coordinate(x:1/I,y:0)","point Force=coordinate(x:Guide#x,y:1)"]:["point Force=coordinate(x:1/I,y:1)"]),"}","for k in range(min:0,max:2,step:1){","instance A=M(I:k)","}"];
  for(const result of await evaluate(body)){
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]?.elementName).toBe("[k=0] Force");
    // Existing Module failure isolation removes the failed template's
    // publication as a whole; a geometry const must not bypass that gate.
    expect(result.computedGeometry.filter(r=>r.kind==="point"&&r.name?.endsWith("Force"))).toEqual([]);
  }
});
it("inactive invocation does not suppress later active invocation consts",async()=>{
  const body=["module Inner(I:number){","const Guide:point=coordinate(x:1/I,y:0)","point Force=coordinate(x:Guide#x,y:1)","}","module Outer(I:number){","if(I>0){","instance In=Inner(I:I)","}","}","for k in range(min:0,max:2,step:1){","instance A=Outer(I:k)","}"];
  for(const [index,result] of (await evaluate(body)).entries()){
    expect(result.errors,index?"native":"reference").toEqual([]);
    expect(result.geometryValueErrors??[]).toEqual([]);
    expect(result.computedGeometry.filter(r=>r.kind==="point"&&r.name?.endsWith("Force")).map(r=>r.kind==="point"?r.x:0)).toEqual([1,.5]);
  }
});
it.each([false,true])("a failed optional receiver is not explicit none and cannot choose the fallback (alias=%s)",async alias=>{
  const body=["module M(I:number){","const Maybe:point?=if(I>0){coordinate(x:I,y:0)}else{coordinate(x:1/0,y:0)}",...(alias?["const Alias:point?=Maybe","point Force=coordinate(x:Alias?#x ?? -1,y:1)"]:["point Force=coordinate(x:Maybe?#x ?? -1,y:1)"]),"}","for k in range(min:0,max:2,step:1){","instance A=M(I:k)","}"];
  for(const [index,result] of (await evaluate(body)).entries()){
    expect(result.errors,index?"native":"reference").toHaveLength(1);
    expect(result.errors[0]?.elementName).toBe("[k=0] Force");
    expect(result.computedGeometry.filter(r=>r.kind==="point"&&r.name?.endsWith("Force"))).toEqual([]);
  }
});
