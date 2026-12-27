import {afterAll,beforeAll,expect,inject,it} from "vitest";
import {compileDslDocument,createModuleRuntimeContext} from "@nuinuicad/nui-language";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {analyzeMultiDocumentModuleSemantics,buildMultiDocumentImportGraph,documentIdFromHost,moduleDeclarationContributor,savedSourceFingerprintFromHost} from "@nuinuicad/nui-language/workspace";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import {prepareRustEvaluation} from "../src/geometry/rustEvaluationRunner";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {createRustStdioParityClient,fixtureFromSource,optionsFor} from "./evaluationParitySupport";

let rust:ReturnType<typeof createRustStdioParityClient>;
beforeAll(()=>{rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});});
afterAll(()=>rust?.dispose());

const compile=async (body:readonly string[],provider?:readonly string[])=>{
  const source=["nui 1",...body].join("\n");
  const root={kind:"root-current" as const,documentId:documentIdFromHost("file:///3282/root.nui"),sourceRevision:9,normalizedSource:source};
  const graph=await buildMultiDocumentImportGraph({root,stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],
    loader:{loadSavedDependency:async()=>provider?{status:"loaded",snapshot:{kind:"dependency-saved",documentId:documentIdFromHost("file:///3282/provider.nui"),
      savedSourceFingerprint:savedSourceFingerprintFromHost("provider:1"),normalizedSource:["nui 1",...provider].join("\n")}}:{status:"failed",reason:"missing"}}});
  const artifact=graph.nodes.get(root.documentId)!.artifact;
  return compileDslDocument(source,{preparsed:artifact.parsed,sourceRevision:9,assignedStatementIds:artifact.statementIdByStatementIndex,
    stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}))});
};
const evaluate=async (body:readonly string[],provider?:readonly string[])=>{
  const compiled=await compile(body,provider);
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("Missing canonical document");
  const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined});
  const prepared=prepareRustEvaluation(compiled.document.elements,options);
  expect(prepared.rustEligible).toBe(true);
  return [evaluateElementsReferencePayload(compiled.document.elements,options),await rust.evaluateInput(prepared.input)];
};
const cases=[
  {kind:"drawable",prelude:["point Guide=coordinate(x:I,y:0)","point Base=coordinate(x:0,y:0)"],condition:"distance(Guide,Base)>1"},
  {kind:"const",prelude:["const Guide:point=coordinate(x:I,y:0)","point Base=coordinate(x:0,y:0)"],condition:"distance(Guide,Base)>1"},
  {kind:"endpoint",prelude:["line L=segment(start:(0,0),end:(I+1,0))","point Base=coordinate(x:0,y:0)"],condition:"distance(L#end,Base)>2"},
  {kind:"array",prelude:["point A=coordinate(x:0,y:0)","const Guide:point=coordinate(x:I,y:0)","const Points:point[]=[A,Guide]"],condition:"distance(Points[1],A)>1"},
  {kind:"ordinal",prelude:["for n in range(min:0,max:2,step:1){","point Guide=coordinate(x:n,y:0)","}","point Base=coordinate(x:0,y:0)"],condition:"distance(Guide[I],Base)>1"},
  {kind:"dynamic array",prelude:["point A=coordinate(x:0,y:0)","point B=coordinate(x:1,y:0)","point C=coordinate(x:3,y:0)","const Points:point[]=[A,B,C]"],condition:"distance(Points[I],A)>1"},
  {kind:"lineAngle endpoints",prelude:["line H=segment(start:(0,0),end:(1,0))","line L=polar(start:(0,0),angle:I*45,length:10)"],condition:"lineAngle(H#start,L#end)>60"},
  {kind:"property",prelude:["point Guide=coordinate(x:I,y:0)"],condition:"Guide#x>1"},
] as const;
it.each(cases.flatMap(c=>["Root","Example","static","saved-static","saved","generated","nested"].map(scope=>({scope,...c}))))("#3282 $scope / $kind",async({scope,prelude,condition})=>{
 const body=[...prelude,`if(${condition}){`,"point Force=coordinate(x:I,y:1)","} else {","point Other=coordinate(x:I,y:2)","}"];
 const provider=["export module M(I:number){",...body,"}",...(scope==="nested"?["export module Outer(I:number){","instance Inner=M(I:I)","}"]:[])];
 const source=scope==="Root"?["const I:number=2",...body]:scope==="Example"?["example {","const I:number=2",...body,"}"]:
   [...(scope.startsWith("saved")?['import "./provider.nui" as p']:provider),
   ...(scope==="static"||scope==="saved-static"?[0,1,2].map(i=>`instance A${i}=${scope==="saved-static"?"p::":""}M(I:${i})`):
   ["for k in range(min:0,max:2,step:1){",scope==="saved"?"instance A=p::M(I:k)":scope==="nested"?"instance A=Outer(I:k)":"instance A=M(I:k)","}"])];
 const single=scope==="Root"||scope==="Example";
 for(const [index,out] of (await evaluate(source,scope.startsWith("saved")?provider:undefined)).entries()){
   const backend=index?"native":"reference";
   expect(out.errors,backend).toEqual([]);
   expect(out.geometryValueErrors??[],backend).toEqual([]);
   expect(out.computedGeometry.filter(r=>r.kind==="point"&&r.name?.endsWith("Force")).map(r=>r.kind==="point"?r.x:null),backend).toEqual([2]);
   expect(out.computedGeometry.filter(r=>r.kind==="point"&&r.name?.endsWith("Other")).map(r=>r.kind==="point"?r.x:null),backend).toEqual(single?[]:[0,1]);
   expect(out.conditionEvaluationTraces?.map(r=>r.trace.finalEvaluation),backend).toEqual((single?[true]:[false,false,true]).map(value=>({status:"ok",type:{kind:"boolean"},value:{kind:"boolean",value}})));
 }
});
it.each(["Root","Example"])("no scalar declaration required: %s",async scope=>{
 const body=["point Guide=coordinate(x:3,y:0)","point Base=coordinate(x:0,y:0)","if(distance(Guide,Base)>1){","point Force=coordinate(x:1,y:1)","}"];
 for(const out of await evaluate(scope==="Root"?body:["example {",...body,"}"])){
   expect(out.errors).toEqual([]);
   expect(out.computedGeometry.filter(r=>r.name?.endsWith("Force"))).toHaveLength(1);
   expect(out.conditionEvaluationTraces?.[0]?.trace.finalEvaluation).toMatchObject({status:"ok",value:{kind:"boolean",value:true}});
 }
});
it.each(["Root","Module","Example"])("generated geometry read in actual current frame %s",async scope=>{
 const body=["point RootBase=coordinate(x:0,y:0)","for i in range(min:0,max:2,step:1){","point Guide=coordinate(x:i,y:0)","if(distance(Guide,RootBase)>1){","point Force=coordinate(x:i,y:1)","}","}"];
 const source=scope==="Root"?body:scope==="Example"?["example {",...body,"}"]:["module M(){",...body,"}","instance A=M()"];
 for(const [index,out] of (await evaluate(source)).entries()){
   expect(out.errors,index?"native":"reference").toEqual([]);
   expect(out.computedGeometry.filter(r=>r.kind==="point"&&r.name?.endsWith("Force")).map(r=>r.kind==="point"?r.x:null)).toEqual([2]);
   expect(out.conditionEvaluationTraces?.map(r=>r.trace.finalEvaluation)).toEqual([false,false,true].map(value=>({status:"ok",type:{kind:"boolean"},value:{kind:"boolean",value}})));
 }
});
it.each(["&&","||"])("unreached lazy measurement is not evaluated (%s)",async operator=>{
 const guard=operator==="&&"?"I>0":"I==0";
 const body=["module M(I:number){","const Guide:point=coordinate(x:1/I,y:0)","point Base=coordinate(x:0,y:0)",`if(${guard} ${operator} distance(Guide,Base)>0){`,"point Force=coordinate(x:I,y:1)","}","}","for k in range(min:0,max:2,step:1){","instance A=M(I:k)","}"];
 for(const [index,out] of (await evaluate(body)).entries()){
   const backend=index?"native":"reference";
   expect(out.errors,backend).toEqual([]);
   expect(out.geometryValueErrors??[],backend).toEqual([]);
   expect(out.computedGeometry.filter(r=>r.kind==="point"&&r.name?.endsWith("Force")).map(r=>r.kind==="point"?r.x:null),backend).toEqual(operator==="&&"?[1,2]:[0,1,2]);
   expect(out.conditionEvaluationTraces?.[0]?.trace.nodes.some(node=>node.kind==="call"),backend).toBe(false);
   expect(out.conditionEvaluationTraces?.slice(1).every(row=>row.trace.nodes.some(node=>node.kind==="call")),backend).toBe(true);
 }
});
it("ordinary canonical compiler without workspace context",async()=>{
 const fixture=fixtureFromSource(["nui 1","point Guide=coordinate(x:3,y:0)","point Base=coordinate(x:0,y:0)","if(distance(Guide,Base)>1){","point Force=coordinate(x:1,y:1)","}"].join("\n"),true,true);
 const options=optionsFor(fixture);
 for(const out of [evaluateElementsReferencePayload(fixture.elements,options),await rust.evaluate(fixture.elements,options)]){
   expect(out.errors).toEqual([]);
   expect(out.computedGeometry.filter(r=>r.name?.endsWith("Force"))).toHaveLength(1);
 }
});
it("invalid reached ordinal is poison, never a false branch",async()=>{
 const body=["for n in range(min:0,max:2,step:1){","point Guide=coordinate(x:n,y:0)","}","point Base=coordinate(x:0,y:0)","const I:number=4","if(distance(Guide[I],Base)>1){","point Force=coordinate(x:1,y:1)","} else {","point Other=coordinate(x:2,y:1)","}","point Survivor=coordinate(x:10,y:10)"];
 for(const [index,out] of (await evaluate(body)).entries()){
   expect(out.computedGeometry.filter(r=>r.name?.endsWith("Force")||r.name?.endsWith("Other"))).toEqual([]);
   expect(out.computedGeometry.filter(r=>r.name?.endsWith("Survivor"))).toHaveLength(1);
   // Each engine preserves its ordinary measurement error, rather than
   // converting an unavailable geometry target to boolean false.
   expect(out.conditionEvaluationTraces?.[0]?.trace.finalEvaluation).toMatchObject({status:"error",
     issueCode:index?"evaluation-collection-index-invalid":"evaluation-geometry-builtin-unavailable"
   });
 }
});
it.each([
 ["wrong interface",["line Guide=segment(start:(0,0),end:(1,0))","point Base=coordinate(x:0,y:0)","if(distance(Guide,Base)>1){","point Force=coordinate(x:1,y:1)","}"]],
 ["missing",["point Base=coordinate(x:0,y:0)","if(distance(Missing,Base)>1){","point Force=coordinate(x:1,y:1)","}"]],
 ["cycle",["point Base=coordinate(x:0,y:0)","if(distance(Force,Base)>1){","point Force=coordinate(x:1,y:1)","}"]],
 ["nonboolean",["point Guide=coordinate(x:1,y:0)","point Base=coordinate(x:0,y:0)","if(distance(Guide,Base)){","point Force=coordinate(x:1,y:1)","}"]],
] as const)("root invalid condition %s",async(_kind,body)=>{
 const compiled=await compile(body);
 const errors=compiled.diagnostics.filter(d=>d.severity==="error");
 expect(errors.map(d=>d.code)).toContain(_kind==="wrong interface"?"module-geometry-type-mismatch":_kind==="nonboolean"?"module-scalar-type-mismatch":"module-undefined-geometry-reference");
 expect(errors.some(d=>d.code==="conditional-group-condition-unresolved")).toBe(false);
 expect(isLastGoodDslDocument(compiled)).toBe(false);
});
it.each([false,true])("root measurement of public Module geometry (saved=%s)",async saved=>{
 const provider=["export module M(I:number){","point Guide=coordinate(x:I,y:0)","export {Guide}","}"];
 const body=[...(saved?['import "./provider.nui" as p']:provider),
  `instance A=${saved?"p::":""}M(I:3)`,
  "point Base=coordinate(x:0,y:0)","if(distance(A.Guide,Base)>1){","point Force=coordinate(x:1,y:1)","}"];
 for(const out of await evaluate(body,saved?provider:undefined)){
   expect(out.errors).toEqual([]);
   expect(out.computedGeometry.filter(r=>r.name?.endsWith("Force"))).toHaveLength(1);
   expect(out.conditionEvaluationTraces?.[0]?.trace.finalEvaluation).toMatchObject({status:"ok",value:{kind:"boolean",value:true}});
 }
});
it("a real geometry dependency cycle feeding a measurement condition is rejected",async()=>{
 const body=["const X:number=Guide#x","point Guide=coordinate(x:X,y:0)","point Base=coordinate(x:0,y:0)","if(distance(Guide,Base)>1){","point Force=coordinate(x:1,y:1)","}"];
 const compiled=await compile(body);
 expect(compiled.diagnostics.filter(d=>d.severity==="error").map(d=>d.code)).toContain("dependency-cycle");
 expect(isLastGoodDslDocument(compiled)).toBe(false);
});
it("calculation-only provider only materializes the reached measurement receiver",async()=>{
 const body=["module M(I:number){","point Guide=coordinate(x:I,y:0)","point Poison=coordinate(x:1/0,y:0)","export {Guide,Poison}","}","const instance A=M(I:3)","point Base=coordinate(x:0,y:0)","if(distance(A.Guide,Base)>1){","point Force=coordinate(x:1,y:1)","}"];
 for(const [index,out] of (await evaluate(body)).entries()){
   expect(out.errors,index?"native":"reference").toEqual([]);
   expect(out.computedGeometry.filter(r=>r.name?.endsWith("Force"))).toHaveLength(1);
   expect(out.computedGeometry.filter(r=>r.name?.endsWith("Poison"))).toEqual([]);
 }
});
