import {afterAll,beforeAll,expect,inject,it} from "vitest";
import {compileDslDocument,createModuleRuntimeContext} from "@nuinuicad/nui-language";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {analyzeMultiDocumentModuleSemantics,buildMultiDocumentImportGraph,documentIdFromHost,moduleDeclarationContributor,savedSourceFingerprintFromHost} from "@nuinuicad/nui-language/workspace";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import {prepareRustEvaluation} from "../src/geometry/rustEvaluationRunner";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {forGroupGeneratedElementId} from "../src/geometry/forGroupExpansion";
import {createRustStdioParityClient} from "./evaluationParitySupport";
import {RustEvaluationProcess} from "../src/node/rustEvaluationProcess";
import {inspectRuntimePublication} from "../src/geometry/runtimePublicationEvidence";
import {nativeRuntimePublicationCensus,verifyStaticRuntimePublicationCensus} from "../src/geometry/runtimePublicationCensus";
import type {EvaluationPayload} from "../src/geometry/evaluationPayload";

let rust:ReturnType<typeof createRustStdioParityClient>;
beforeAll(()=>{rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});});
afterAll(()=>rust?.dispose());

const compile=async (body:readonly string[],provider?:readonly string[])=>{
  const source=["nui 1",...body].join("\n");
  const root={kind:"root-current" as const,documentId:documentIdFromHost("file:///3285/root.nui"),sourceRevision:9,normalizedSource:source};
  const graph=await buildMultiDocumentImportGraph({root,stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],
    loader:{loadSavedDependency:async()=>provider?{status:"loaded",snapshot:{kind:"dependency-saved",documentId:documentIdFromHost("file:///3285/provider.nui"),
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

const provider=["export module M(I:number){","point Guide=coordinate(x:I,y:0)","point Poison=coordinate(x:1/0,y:0)","export {Guide,Poison}","}"];
const loop=(condition:string,sparse:boolean,call="M")=>["for k in range(min: 0,max: 2,step: 1){",...(sparse?[`const instance A=${call}(I:k)`]:[]),"point P=coordinate(x:k,y:0)",`if(${condition}){`,"point Force=coordinate(x:k,y:1)","} else {","point Other=coordinate(x:k,y:-1)","}","}"];
const scopes=["root","example","module","saved","nested"] as const;
it.each(scopes.flatMap(scope=>["P#x>1","k>1"].flatMap(condition=>[true,false].map(sparse=>({scope,condition,sparse})))))("$scope $condition sparse=$sparse",async({scope,condition,sparse})=>{
 const lines=loop(condition,sparse,scope==="saved"?"p::M":"M");
 const statements=scope==="root"||scope==="saved"?lines:scope==="example"?["example{",...lines,"}"]:scope==="nested"?["for n in range(min: 0,max: 1,step: 1){",...lines,"}"]:["module Outer(){",...lines,"}","instance O=Outer()"];
 const body=[...(scope==="saved"?['import "./provider.nui" as p']:provider),...statements];
 for(const [engine,out] of (await evaluate(body,scope==="saved"?provider:undefined)).entries()){
   expect(out.errors,`engine=${engine}`).toEqual([]);
   expect(out.computedGeometry.filter(r=>r.name?.endsWith("Force")).map(r=>r.kind==="point"&&r.x)).toEqual(scope==="nested"?[2,2]:[2]);
   expect(out.computedGeometry.filter(r=>r.name?.endsWith("Other")).map(r=>r.kind==="point"&&r.x)).toEqual(scope==="nested"?[0,1,0,1]:[0,1]);
   expect(out.computedGeometry.filter(r=>r.name?.endsWith("Poison"))).toEqual([]);
   expect(out.conditionEvaluationTraces?.filter(r=>r.trace.finalEvaluation.status==="ok").length).toBe(scope==="nested"?6:3);
 }
});
it.each(["root-original","saved-consumer","root-measurement","root-demanded"] as const)("independent reduction %s",async scope=>{
 const statements=[...provider,"point Base=coordinate(x:0,y:0)",...loop(scope==="root-measurement"?"distance(P,Base)>1":"P#x>1",true)];
 if(scope==="root-original")statements.splice(statements.indexOf("} else {"),3,"}");
 if(scope==="root-demanded")statements.splice(statements.indexOf("point P=coordinate(x:k,y:0)")+1,0,"point Used=from(source:A.Guide)");
 const saved=scope==="saved-consumer";
 const savedProvider=saved?[...provider,"export module Outer(){",...loop("P#x>1",true),"}"]:undefined;
 for(const [engine,out] of (await evaluate(saved?['import "./provider.nui" as p',"instance O=p::Outer()"]:statements,savedProvider)).entries()){
  expect(out.errors,`engine=${engine}`).toEqual([]);
  expect(out.computedGeometry.filter(r=>r.name?.endsWith("Force")).map(r=>r.kind==="point"&&r.x)).toEqual([2]);
  expect(out.computedGeometry.filter(r=>r.name?.endsWith("Other")).map(r=>r.kind==="point"&&r.x)).toEqual(scope==="root-original"?[]:[0,1]);
  expect(out.computedGeometry.filter(r=>r.name?.endsWith("Poison"))).toEqual([]);
  expect(out.computedGeometry.filter(r=>r.name?.endsWith("Used")).length).toBe(scope==="root-demanded"?3:0);
 }
});

it.each(["P#x>1","k>1"])("selected ordinary branch demands earlier sparse provider: %s",async condition=>{
 const body=[...provider,...loop(condition,true).map(row=>row==="point Force=coordinate(x:k,y:1)"?"point Force=from(source:A.Guide)":row)];
 for(const [engine,out] of (await evaluate(body)).entries()){
  expect(out.errors,`engine=${engine}`).toEqual([]);
  expect(out.computedGeometry.filter(r=>r.name?.endsWith("Force")).map(r=>r.kind==="point"&&r.x)).toEqual([2]);
  expect(out.computedGeometry.filter(r=>r.name?.endsWith("Poison"))).toEqual([]);
 }
});

it.each([false,true])("native current publication proves selected geometry branches; demanded earlier provider=%s",async demandProvider=>{
 const lines=loop("P#x>1",true).map(row=>demandProvider&&row==="point Force=coordinate(x:k,y:1)"?"point Force=from(source:A.Guide)":row);
 const compiled=await compile([...provider,...lines]);
 if(!isLastGoodDslDocument(compiled))throw Error("Missing canonical document");
 const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
 const process=new RustEvaluationProcess(inject("rustStdioParityBinaryPath" as never) as unknown as string,{scheduleReceipt:true});
 try{
  const wire=await process.requestWithWireReceipt(prepared.input,{});
  const decoded=inspectRuntimePublication(wire.payload as EvaluationPayload);
  if(decoded.status!=="decoded")throw Error(decoded.status);
  const census=()=>nativeRuntimePublicationCensus(compiled,prepared,decoded.result,undefined,true,wire.scheduleReceipt);
  const result=census();
  expect(result.status).toBe("static-census");
  if(result.status!=="static-census")return;
  expect(verifyStaticRuntimePublicationCensus(result.census,decoded.result)).toEqual({status:"static-census-matches"});
  const target=[...decoded.result.conditionEvaluationTraces??[]].find(([,trace])=>trace.finalEvaluation.status==="ok"&&trace.finalEvaluation.value.kind==="boolean"&&trace.finalEvaluation.value.value);
  if(!target)throw Error("No true condition receipt");
  const other=[...decoded.result.conditionEvaluationTraces!].find(([,trace])=>trace.finalEvaluation.status==="ok"&&trace.finalEvaluation.value.kind==="boolean"&&!trace.finalEvaluation.value.value)!;
  decoded.result.conditionEvaluationTraces!.set(target[0],other[1]);
  expect(census().status).not.toBe("static-census");
  decoded.result.conditionEvaluationTraces!.delete(target[0]);
  expect(census().status).not.toBe("static-census");
 }finally{process.dispose();}
});

it.each(["multiple","in-branch","nested","short-circuit","array","carry","forward","invalid","zero"] as const)(
 "selected actual frame demand remains isolated: %s",async family=>{
 const condition=family==="short-circuit"?"P#x>1 || false && 1/0>0":family==="invalid"?"P#x>1/0":"P#x>1";
 const body=[...provider,...(family==="array"?["const Flags:number[]=[0,1,2]"]:[]),...loop(condition,true)];
 const p=body.indexOf("point P=coordinate(x:k,y:0)");
 if(family==="multiple")body.splice(p,0,"const instance B=M(I:1/0)");
 if(family==="in-branch") {
  body.splice(body.indexOf("const instance A=M(I:k)"),1);
  body.splice(body.indexOf("point Force=coordinate(x:k,y:1)"),0,"const instance A=M(I:k)","const instance B=M(I:1/0)");
  body[body.indexOf("point Force=coordinate(x:k,y:1)")]="point Force=from(source:A.Guide)";
 }
 if(family==="nested")body.splice(body.indexOf("point Force=coordinate(x:k,y:1)"),1,"if(P#x>0){","point Force=from(source:A.Guide)","} else {","point No=from(source:A.Poison)","}");
 if(family==="carry"){
  body[body.indexOf("for k in range(min: 0,max: 2,step: 1){")]="for k in range(min: 0,max: 2,step: 1) carry Sum:number=0 {";
  body.splice(body.indexOf("point P=coordinate(x:k,y:0)"),1,"point P=coordinate(x:Sum,y:0)");
  body.splice(body.length-1,0,"next Sum=Sum+k+1");
 }
 if(family==="forward"){
  body[p]="point P=coordinate(x:Threshold,y:0)";
  body.splice(p+1,0,"const Threshold:number=k");
 }
 if(family==="array")body[body.indexOf("for k in range(min: 0,max: 2,step: 1){")]="for k in Flags {";
 if(family==="zero"){
  const at=body.indexOf("for k in range(min: 0,max: 2,step: 1){");
  body.splice(at,1,"const Empty:number[]=[]","for k in Empty {");
 }
 for(const [engine,out] of (await evaluate(body)).entries()){
  expect(out.errors, family+" engine="+engine).toEqual([]);
  const names=(name:string)=>out.computedGeometry.filter(r=>r.name?.endsWith(name)).map(r=>r.kind==="point"&&r.x);
  expect(names("Force"),family+" engine="+engine).toEqual(family==="invalid"||family==="zero"?[]:[2]);
  expect(names("Other"),family+" engine="+engine).toEqual(family==="invalid"||family==="zero"?[]:[0,1]);
  expect(names("Poison")).toEqual([]);
  expect(names("No")).toEqual([]);
 }
});

it("partial document limits and repeated native requests never reuse an old frame receipt",async()=>{
 const body=[...provider,"point Before=coordinate(x:-1,y:0)",...loop("P#x>1",true),"point End=coordinate(x:100,y:0)"];
 const compiled=await compile(body);
 if(!isLastGoodDslDocument(compiled))throw Error("Missing canonical document");
 const elements=compiled.document.elements;
 const loopIndex=elements.findIndex(element=>element.type==="forGroup");
 const endIndex=elements.findIndex(element=>element.name==="End");
 expect(loopIndex).toBeGreaterThan(0);expect(endIndex).toBeGreaterThan(loopIndex);
 for(const [limit,draws,ending] of [[undefined,[2],true],[loopIndex,[],false],[endIndex,[2],false],[undefined,[2],true]] as const){
  const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:limit});
  const prepared=prepareRustEvaluation(elements,options);
  expect(prepared.rustEligible).toBe(true);
  for(const out of [evaluateElementsReferencePayload(elements,options),await rust.evaluateInput(prepared.input)]){
   expect(out.errors).toEqual([]);
   expect(out.computedGeometry.filter(r=>r.kind==="point"&&r.name?.endsWith("Force")).map(r=>r.kind==="point"&&r.x)).toEqual(draws);
   expect(out.computedGeometry.some(r=>r.name==="End")).toBe(ending);
   expect(out.computedGeometry.filter(r=>r.name?.endsWith("Poison"))).toEqual([]);
  }
 }
});

it("same template, multiple Module occurrences: condition receipts follow their own parameter",async()=>{
 const body=[...provider,"module Outer(N:number){",...loop("P#x>1",true).map(row=>row==="point P=coordinate(x:k,y:0)"?"point P=coordinate(x:k+N,y:0)":row),"}","instance O=Outer(N:0)","instance U=Outer(N:2)"];
 for(const out of await evaluate(body)){
  expect(out.errors).toEqual([]);
  expect(out.computedGeometry.filter(row=>row.name?.endsWith("Force")).map(row=>row.kind==="point"&&row.x)).toEqual([2,0,1,2]);
  expect(out.computedGeometry.filter(row=>row.name?.endsWith("Other")).map(row=>row.kind==="point"&&row.x)).toEqual([0,1]);
  expect(out.computedGeometry.filter(row=>row.name?.endsWith("Poison"))).toEqual([]);
 }
});

it("selected branch's value-if only demands its reached provider",async()=>{
 const body=[...provider,...loop("P#x>1",true).map(row=>row==="point Force=coordinate(x:k,y:1)"?"point Force=coordinate(x:if(P#x>1){A.Guide#x}else{A.Poison#x},y:1)":row)];
 for(const out of await evaluate(body)){
  expect(out.errors).toEqual([]);
  expect(out.computedGeometry.filter(row=>row.name?.endsWith("Force")).map(row=>row.kind==="point"&&row.x)).toEqual([2]);
  expect(out.computedGeometry.filter(row=>row.name?.endsWith("Poison"))).toEqual([]);
 }
});

it("opposite branches select different sparse calls and never evaluate the unused sibling",async()=>{
 const body=[...provider,...loop("P#x>1",true).map(row=>row==="point Force=coordinate(x:k,y:1)"?"point Force=from(source:A.Guide)":row==="point Other=coordinate(x:k,y:-1)"?"point Other=from(source:B.Guide)":row)];
 const at=body.indexOf("const instance A=M(I:k)");
 body.splice(at,1,"const instance A=M(I:k+10)","const instance B=M(I:k+20)");
 for(const out of await evaluate(body)){
  expect(out.errors).toEqual([]);
  expect(out.computedGeometry.filter(row=>row.name?.endsWith("Force")).map(row=>row.kind==="point"&&row.x)).toEqual([12]);
  expect(out.computedGeometry.filter(row=>row.name?.endsWith("Other")).map(row=>row.kind==="point"&&row.x)).toEqual([20,21]);
  expect(out.computedGeometry.filter(row=>row.name?.endsWith("Poison"))).toEqual([]);
 }
});

it.each(["root","example","module","saved","nested"] as const)("late frame demand through ordinary scalar intermediary: %s",async scope=>{
 const lines=["for k in range(min:0,max:2,step:1){","const instance A=M(I:k+10)","const N:number=A.Guide#x","const Alias:number=N","const instance B=M(I:Alias+10)","point P=coordinate(x:k,y:0)","if(P#x>1){","point Force=from(source:B.Guide)","}","}"];
 const body=scope==="root"?lines:scope==="example"?["example{",...lines,"}"]:scope==="nested"?["for n in range(min:0,max:1,step:1){",...lines,"}"]:["module Outer(){",...lines,"}","instance O=Outer()"];
 const saved=scope==="saved";
 const savedProvider=saved?[...provider,"export module Outer(){",...lines,"}"]:undefined;
 for(const [engine,out] of (await evaluate(saved?['import "./provider.nui" as p',"instance O=p::Outer()"]:[...provider,...body],savedProvider)).entries()){
  expect(out.errors,"engine="+engine).toEqual([]);
  expect(out.computedGeometry.filter(row=>row.name?.endsWith("Force")).map(row=>row.kind==="point"&&row.x)).toEqual(scope==="nested"?[22,22]:[22]);
  expect(out.computedGeometry.filter(row=>row.name?.endsWith("Guide")).map(row=>row.kind==="point"&&row.x)).toEqual(scope==="nested"?[12,22,12,22]:[12,22]);
  expect(out.computedGeometry.filter(row=>row.name?.endsWith("Poison"))).toEqual([]);
 }
});

it("native schedule custody verifies deferred ordinary alias and sparse providers",async ()=>{
 const compiled=await compile([...provider,"for k in range(min:0,max:2,step:1){","const instance A=M(I:k+10)","const N:number=A.Guide#x","const instance B=M(I:N+10)","point P=coordinate(x:k,y:0)","if(P#x>1){","point Force=from(source:B.Guide)","}","}"]);
 if(!isLastGoodDslDocument(compiled))throw Error("Missing canonical document");
 const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
 const process=new RustEvaluationProcess(inject("rustStdioParityBinaryPath" as never) as unknown as string,{scheduleReceipt:true});
 try{
  const wire=await process.requestWithWireReceipt(prepared.input,{});
  const decoded=inspectRuntimePublication(wire.payload as EvaluationPayload);
  if(decoded.status!=="decoded")throw Error(decoded.status);
  const ordinaryAlias=compiled.bindingVersions?.versions.filter(version=>version.initializer?.kind==="geometryProperty");
  expect(ordinaryAlias).toHaveLength(1);
  const alias=ordinaryAlias?.[0]?.bindingId;
  if(!alias)throw Error("Missing compiler-owned ordinary alias");
  const aliasReceipts=wire.scheduleReceipt?.events.flatMap(event=>event.kind==="bindingVersion"&&event.version.bindingId===alias?[event]:[])??[];
  expect(aliasReceipts.map(event=>[event.ordinal,event.version.status,event.version.evaluation])).toEqual([[2,"executed",{status:"ok",type:{kind:"number"},value:{kind:"number",value:12}}]]);
  const result=nativeRuntimePublicationCensus(compiled,prepared,decoded.result,undefined,true,wire.scheduleReceipt);
  expect(result.status).toBe("static-census");
  if(result.status==="static-census")expect(verifyStaticRuntimePublicationCensus(result.census,decoded.result)).toEqual({status:"static-census-matches"});
 }finally{process.dispose();}
});

it("ordinary carry still demands its intermediary in every actual frame",async()=>{
 const lines=["for k in range(min:0,max:2,step:1) carry Total:number=0 {","const instance A=M(I:k+10)","const N:number=A.Guide#x","point P=coordinate(x:k,y:0)","if(P#x>1){","point Force=coordinate(x:Total,y:1)","}","next Total=Total+N","}","point End=coordinate(x:Total,y:0)"];
 for(const [engine,out] of (await evaluate([...provider,...lines])).entries()){
  expect(out.errors,"engine="+engine).toEqual([]);
  expect(out.computedGeometry.filter(row=>row.name?.endsWith("Force")).map(row=>row.kind==="point"&&row.x)).toEqual([21]);
  expect(out.computedGeometry.find(row=>row.name==="End")).toMatchObject({kind:"point",x:33});
  expect(out.computedGeometry.filter(row=>row.name?.endsWith("Guide")).map(row=>row.kind==="point"&&row.x)).toEqual([10,11,12]);
  expect(out.computedGeometry.filter(row=>row.name?.endsWith("Poison"))).toEqual([]);
 }
});

it("native carry publication proof includes the aliased sparse phase",async()=>{
 const compiled=await compile([...provider,"for k in range(min:0,max:2,step:1) carry Total:number=0 {","const instance A=M(I:k+10)","const N:number=A.Guide#x","point P=coordinate(x:k,y:0)","if(P#x>1){","point Force=coordinate(x:Total,y:1)","}","next Total=Total+N","}","point End=coordinate(x:Total,y:0)"]);
 if(!isLastGoodDslDocument(compiled))throw Error("Missing canonical document");
 const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
 const process=new RustEvaluationProcess(inject("rustStdioParityBinaryPath" as never) as unknown as string,{scheduleReceipt:true});
 try{
  const wire=await process.requestWithWireReceipt(prepared.input,{});
  const decoded=inspectRuntimePublication(wire.payload as EvaluationPayload);
  if(decoded.status!=="decoded")throw Error(decoded.status);
  const result=nativeRuntimePublicationCensus(compiled,prepared,decoded.result,undefined,true,wire.scheduleReceipt);
  expect(result.status).toBe("static-census");
  if(result.status==="static-census")expect(verifyStaticRuntimePublicationCensus(result.census,decoded.result)).toEqual({status:"static-census-matches"});
 }finally{process.dispose();}
});

it.each(["unconditional","explicit","inline"] as const)("ordinary intermediary neighboring control: %s",async mode=>{
 const lines=["for k in range(min:0,max:2,step:1){","const instance A=M(I:k+10)","const N:number=A.Guide#x","const instance B=M(I:N+10)","point P=coordinate(x:k,y:0)",...(mode==="explicit"?["point Seen=from(source:A.Guide)"]:[]),...(mode==="unconditional"?[]:["if(P#x>1){"]),"point Force=from(source:B.Guide)",...(mode==="unconditional"?[]:["}"]),"}"];
 if(mode==="inline")lines.splice(2,2,"const instance B=M(I:A.Guide#x+10)");
 for(const out of await evaluate([...provider,...lines])){
  expect(out.errors).toEqual([]);
  expect(out.computedGeometry.filter(row=>row.name?.endsWith("Force")).map(row=>row.kind==="point"&&row.x)).toEqual(mode==="unconditional"?[20,21,22]:[22]);
  expect(out.computedGeometry.filter(row=>row.name?.endsWith("Guide")).map(row=>row.kind==="point"&&row.x)).toEqual(mode==="unconditional"?[10,20,11,21,12,22]:mode==="explicit"?[10,11,12,22]:[12,22]);
  expect(out.computedGeometry.filter(row=>row.name?.endsWith("Poison"))).toEqual([]);
 }
});

it.each([false,true])("nested ordinary carry demand replay admits each container exactly once (condition=%s)",async conditional=>{
 const compiled=await compile([
  "module M(x:number){","const P:number=x","export {P}","}",
  "for j in range(min:0,max:1,step:1){",
  "for i in range(min:0,max:1,step:1) carry sum:number=0 {",
  "const instance I=M(x:i+j*10)","const A:number=I.P",
  ...(conditional?["if(i>0){","point Reader=coordinate(x:A+sum,y:0)","} else {","point Other=coordinate(x:A+sum,y:0)","}"]:["point Reader=coordinate(x:A+sum,y:0)"]),
  "next sum=sum+A","}","}",
  "point Base=coordinate(x:10,y:20)","point Subject=coordinate(x:Base#x+3,y:Base#y+4)"
 ]);
 if(!isLastGoodDslDocument(compiled))throw Error("Missing canonical document");
 const elements=compiled.document.elements;
 const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined,purpose:"canvas-authoring"});
 const prepared=prepareRustEvaluation(elements,options);
 const loops=elements.filter(element=>element.type==="forGroup");
 expect(loops).toHaveLength(2);
 const containers=[0,1].map(ordinal=>forGroupGeneratedElementId({forGroupId:loops[0]!.id,templateElementId:loops[1]!.id,iterationIndex:ordinal}));
 const process=new RustEvaluationProcess(inject("rustStdioParityBinaryPath" as never) as unknown as string,{scheduleReceipt:true});
 try{
  const wire=await process.requestWithWireReceipt(prepared.input,{});
  const native=wire.payload as EvaluationPayload;
  for(const payload of [evaluateElementsReferencePayload(elements,options),native]){
   expect(payload.errors).toEqual([]);
   expect(payload.computedGeometry.filter(row=>row.name?.endsWith(" Reader")).map(row=>row.kind==="point"&&row.x)).toEqual(conditional?[1,21]:[0,1,10,21]);
   if(conditional){
    expect(payload.computedGeometry.filter(row=>row.name?.endsWith(" Other")).map(row=>row.kind==="point"&&row.x)).toEqual([0,10]);
    expect(payload.conditionEvaluationTraces).toHaveLength(4);
    expect(new Set(payload.conditionEvaluationTraces?.map(row=>row.elementId)).size).toBe(4);
   }
   for(const id of containers)expect(payload.effectiveVisibleElementIds.filter(candidate=>candidate===id)).toHaveLength(1);
   expect(new Set(payload.effectiveVisibleElementIds).size).toBe(payload.effectiveVisibleElementIds.length);
   expect(new Set(payload.effectiveEnabledElementIds).size).toBe(payload.effectiveEnabledElementIds.length);
  }
  const invocations=wire.scheduleReceipt?.events.filter(event=>event.kind==="loopEnter")??[];
  expect(invocations.map(event=>event.runtimeForGroupId)).toEqual([loops[0]!.id,...containers]);
  const decoded=inspectRuntimePublication(native);
  if(decoded.status!=="decoded")throw Error(decoded.status);
  const proof=nativeRuntimePublicationCensus(compiled,prepared,decoded.result,"canvas-authoring",true,wire.scheduleReceipt);
  expect(proof.status).toBe("static-census");
  if(proof.status==="static-census")expect(verifyStaticRuntimePublicationCensus(proof.census,decoded.result)).toEqual({status:"static-census-matches"});
  expect(inspectRuntimePublication({...native,effectiveVisibleElementIds:[...native.effectiveVisibleElementIds,containers[0]!]})).toEqual({status:"duplicate-publication",field:"effectiveVisibleElementIds"});
 }finally{process.dispose();}
});
