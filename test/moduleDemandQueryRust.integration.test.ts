import {queryDslLocalModuleRangeConstInstances,queryDslLocalRangeInspectionSite} from "@nuinuicad/nui-language";
import {parseLocalLoopInspectionResult,parseModuleLoopInspectionBatchSelector} from "../src/scalars/localLoopInspectionPayload";
import {localLoopInspectionSelectorFor} from "../src/scalars/localLoopInspectionCapture";
import {createLanguageAnalysisSession} from "../vscode-extension/src/languageAnalysisSession";
import {createNuiRuntimeEvaluationService} from "../vscode-extension/src/runtimeEvaluationService";
import {calculationOnlyInspectionEndpoint} from "../src/geometry/calculationOnlyQuery";
import {resolveCalculationOnlyReveal} from "../src/vscode/calculationOnlyReveal";
// @vitest-environment node
import { afterAll,beforeAll,expect,inject,it } from "vitest";
import { compileFreshCanonicalText,isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { geometryValueOccurrenceKey,typedGeometryStageEndpointId,queryDslEvaluationResult,queryDslCanvasRevealSourceTarget } from "@nuinuicad/nui-language";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { evaluateElements } from "../src/geometry/evaluate";
import { evaluatePreparedRust,prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { createRustStdioParityClient } from "./evaluationParitySupport";
let rust:ReturnType<typeof createRustStdioParityClient>;
beforeAll(()=>{
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string")throw Error("expected actual Rust binary");
  rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
});
afterAll(()=>rust?.dispose());

it("#2941 an isolated query evaluates an otherwise unused scalar, immutable value or drawable without publishing it",async()=>{
 const source=`nui 1
module M(x:number,bad:number){
 const Size:number=x+2
 const V:point=coordinate(x:x+3,y:0)
 point P=coordinate(x:x+4,y:0)
 point Broken=coordinate(x:bad,y:0)
 export {Size,V,P,Broken}
}
instance I=M(x:3,bad:1/0)
point Reader=coordinate(x:8,y:0)`;
 const compile=compileFreshCanonicalText(source,true,true);expect(compile.diagnostics).toEqual([]);const compiled=compile.doc;if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
 const elements=compiled.document.elements,id=(name:string)=>elements.find(element=>element.name===name)!.id;
 const base={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id("I")])};
 const binding=compiled.bindingAnalysis!.catalog.bindings.find(row=>row.name==="Size"&&compiled.typedDependencyGraph!.moduleBindingOwnerById!.get(row.id)===id("I"))!.id;
 const value=compiled.geometryValueProgram!.find(row=>row.occurrence.instancePath.length&&row.declaredInterfaceType==="point")!;
 const valueKey=geometryValueOccurrenceKey(value.occurrence);
 const broken=typedGeometryStageEndpointId(id("Broken"),["final"]);
 const cases=[undefined,`binding:${binding}`,`geometry-value:${valueKey}`,typedGeometryStageEndpointId(id("P"),["final"]),broken];
 for(const endpoint of cases){
   const options={...base,...(endpoint?{calculationOnlyQueryEndpointId:endpoint}:{})};
   const prepared=prepareRustEvaluation(elements,options);expect(prepared.rustEligible).toBe(true);
   for(const [engine,result] of [["TS",evaluateElements(elements,options)],["Rust",await evaluatePreparedRust(prepared,rust.evaluateInput)]] as const){
     expect(result.computedGeometry.get(id("Reader")),engine).toMatchObject({kind:"point",x:8,y:0});
     if(endpoint===`binding:${binding}`)expect(result.computedScalarBindings?.get(binding),engine).toMatchObject({status:"ok",value:{kind:"number",value:5}});
     else expect(result.computedScalarBindings?.has(binding),engine).not.toBe(true);
     if(endpoint===`geometry-value:${valueKey}`)expect(result.computedGeometryValues?.get(valueKey)?.value,engine).toMatchObject({kind:"point",x:6,y:0});
     else expect(result.computedGeometryValues?.has(valueKey),engine).not.toBe(true);
     if(endpoint===typedGeometryStageEndpointId(id("P"),["final"]))expect(result.computedGeometry.get(id("P")),engine).toMatchObject({kind:"point",x:7,y:0});
     else expect(result.computedGeometry.has(id("P")),engine).toBe(false);
     expect(result.effectiveVisibleElementIds?.has(id("P")),engine).toBe(false);
     expect(result.errors.length>0,engine).toBe(endpoint===broken);
   }
 }
});


it("#2941 existing Source value and Reveal targets request only the selected unused member and do not publish an ordinary frame",async()=>{
 const source=`nui 1
module M(x:number,bad:number){
 const Size:number=x+2
 const V:point=coordinate(x:x+3,y:0)
 point P=coordinate(x:x+4,y:0)
 point Broken=coordinate(x:bad,y:0)
 export {Size,V,P,Broken}
}
instance I=M(x:3,bad:1/0)
point Reader=coordinate(x:8,y:0)`;
 const compile=compileFreshCanonicalText(source,true,true);expect(compile.diagnostics).toEqual([]);const compiled=compile.doc;if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
 const elements=compiled.document.elements,id=(name:string)=>elements.find(element=>element.name===name)!.id;
 const marked={...compiled,moduleMaterialization:{...compiled.moduleMaterialization!,calculationOnlyInstanceIds:new Set([id("I")])}};
 const base=buildEvaluationOptions({compiledDocument:marked,evaluationLimitIndex:marked.document.evaluationLimitIndex});
 const sourceScalar=queryDslEvaluationResult(marked,{line:2,character:9});
 expect(sourceScalar?.selector).toBeDefined();
 const inspectionSelector=sourceScalar!.selector!;
 const calculationOnlyQueryEndpointId=calculationOnlyInspectionEndpoint(marked,inspectionSelector);
 expect(calculationOnlyQueryEndpointId).toBeDefined();
 const scalarOptions={...base,inspectionSelector,calculationOnlyQueryEndpointId};
 const before=await evaluatePreparedRust(prepareRustEvaluation(elements,base),rust.evaluateInput);
 const scalar=await evaluatePreparedRust(prepareRustEvaluation(elements,scalarOptions),rust.evaluateInput,sourceScalar!.selectedModuleInstanceIds);
 expect(scalar.inspectionResult).toMatchObject({status:"ok",ownerRoot:{kind:"number",value:5}});
 expect(scalar.computedGeometry.has(id("P"))).toBe(false);
 const target=(token:string)=>{
   const position=source.indexOf(token)+1;
   const result=queryDslCanvasRevealSourceTarget({compiled:marked,source:{normalizedSource:source,sourceRevision:marked.spans.sourceMap.sourceRevision},position});
   expect(result.status).toBe("resolved");
   if(result.status!=="resolved")throw Error("unresolved Source target");
   return result.target;
 };
 let checks=0;
 const denied=async()=>{checks++;return false;};
 expect(await resolveCalculationOnlyReveal(marked,target("Reader=coordinate"),rust.evaluateInput,()=>true,denied)).toEqual({status:"ordinary"});
 expect(checks).toBe(0);
 expect(await resolveCalculationOnlyReveal(marked,target("P=coordinate"),rust.evaluateInput,()=>true,denied)).toEqual({status:"unavailable"});
 expect(checks).toBe(1);
 const reveal=await resolveCalculationOnlyReveal(marked,target("P=coordinate"),rust.evaluateInput,()=>true);
 expect(reveal).toEqual({status:"ready",shape:{kind:"point",point:{x:7,y:0}}});
 const immutable=await resolveCalculationOnlyReveal(marked,target("V:point"),rust.evaluateInput,()=>true);
 expect(immutable).toEqual({status:"ready",shape:{kind:"point",point:{x:6,y:0}}});
 expect(await resolveCalculationOnlyReveal(marked,target("Broken=coordinate"),rust.evaluateInput,()=>true)).toEqual({status:"unavailable"});
 expect(await resolveCalculationOnlyReveal(marked,target("P=coordinate"),rust.evaluateInput,()=>false)).toEqual({status:"unavailable"});
 let revealCurrent=true;
 expect(await resolveCalculationOnlyReveal(marked,target("P=coordinate"),async input=>{
   const payload=await rust.evaluateInput(input);revealCurrent=false;return payload;
 },()=>revealCurrent)).toEqual({status:"unavailable"});
 const after=await evaluatePreparedRust(prepareRustEvaluation(elements,base),rust.evaluateInput);
 expect(after.computedGeometry).toEqual(before.computedGeometry);
 expect(after.errors).toEqual([]);
 expect(after.effectiveVisibleElementIds).toEqual(before.effectiveVisibleElementIds);
});


it("#2941 production Source runtime service keeps an inspection request separate from ordinary evaluation",async()=>{
 const source="nui 1\nmodule M(x:number){\n const Size:number=x+2\n point P=coordinate(x:1/0,y:0)\n export {Size,P}\n}\ninstance I=M(x:3)\npoint Read=coordinate(x:8,y:0)";
 const session=createLanguageAnalysisSession(source);
 const compiled=session.runtimeEvaluationSnapshot()!.compiled;
 if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
 expect(compiled.diagnostics).toEqual([]);
 const instance=compiled.document.elements.find(element=>element.name==="I")!.id;
 compiled.moduleMaterialization!.calculationOnlyInstanceIds=new Set([instance]); // compiler artifact seam until stage 6.
 const target=queryDslEvaluationResult(compiled,{line:2,character:9});
 expect(target?.selector).toBeDefined();
 let current=true;
 const service=createNuiRuntimeEvaluationService({rustProcessOwner:{get:()=>({request:rust.evaluateInput})} as never,
   isDocumentCurrent:()=>current});
 const request={documentKey:"file:///pattern.nui",documentVersion:1,source:{sourceRevision:session.getSourceRevision(),normalizedSource:source},session};
 try{
   const before=await service.evaluateCurrent(request);expect(before?.source).toBe("rust");
   const queried=await service.evaluateCurrent({...request,inspectionSelector:target!.selector,selectedModuleInstanceIds:target!.selectedModuleInstanceIds});
   expect(queried?.source).toBe("rust");
   expect(queried?.evaluation.inspectionResult).toMatchObject({status:"ok",ownerRoot:{kind:"number",value:5}});
   expect(queried?.evaluation.computedGeometry).toEqual(before?.evaluation.computedGeometry);
   const after=await service.evaluateCurrent(request);expect(after?.evaluation.inspectionResult).toBeUndefined();
   expect(after?.evaluation.computedScalarBindings).toEqual(before?.evaluation.computedScalarBindings);
   current=false;expect(await service.evaluateCurrent({...request,inspectionSelector:target!.selector})).toBeUndefined();
 }finally{service.dispose();}
});


it("#2941 existing Source inspection can demand just a selected local range scalar",async()=>{
 const source="nui 1\nmodule Mark(){\n for i in range(min:0,max:1,step:1){\n  const selected:number=i+12\n  point P=coordinate(x:selected,y:0)\n  point Unused=coordinate(x:1/0,y:0)\n }\n}\ninstance One=Mark()";
 const session=createLanguageAnalysisSession(source);
 const compiled=session.runtimeEvaluationSnapshot()!.compiled;if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
 expect(compiled.diagnostics).toEqual([]);
 const instance=compiled.document.elements.find(element=>element.name==="One")!.id;
 compiled.moduleMaterialization!.calculationOnlyInstanceIds=new Set([instance]);
 const caret={line:3,character:9};
 const target=queryDslLocalRangeInspectionSite(compiled,caret);expect(target).not.toBeNull();
 const selector=localLoopInspectionSelectorFor(target!);
 const service=createNuiRuntimeEvaluationService({rustProcessOwner:{get:()=>({request:rust.evaluateInput})} as never,isDocumentCurrent:()=>true});
 try{
   const request={documentKey:"file:///pattern.nui",documentVersion:1,source:{sourceRevision:session.getSourceRevision(),normalizedSource:source},session};
   const result=await service.evaluateCurrent({...request,localLoopInspection:{caret,selector}});
   expect(result?.evaluation.localLoopInspectionResult?.rows.map(row=>row.value)).toEqual([{kind:"number",value:12},{kind:"number",value:13}]);
   expect(result?.evaluation.errors).toEqual([]);
   if(selector.selected.kind!=="const-name"&&selector.selected.kind!=="const-expression")throw Error("expected selected local const");
   const reference=evaluateElements(compiled.document.elements,{...buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex}),
      localLoopInspectionSelector:selector,calculationOnlyQueryEndpointId:`binding:${selector.selected.bindingId}`});
   expect(reference.localLoopInspectionResult?.rows.map(row=>row.value)).toEqual([{kind:"number",value:12},{kind:"number",value:13}]);
   expect(reference.errors).toEqual([]);
 }finally{service.dispose();}
});


it("#2941 a failing additional Reveal does not invalidate the ordinary frame or choose an ambiguous instance",async()=>{
 const source=`nui 1
module M(x:number,bad:number){
 point P=coordinate(x:x,y:0)
 point Broken=coordinate(x:bad,y:0)
 export {P,Broken}
}
instance I=M(x:3,bad:1/0)
point Read=offset(from:I.P,dx:1,dy:0)`;
 const compile=compileFreshCanonicalText(source,true,true);expect(compile.diagnostics).toEqual([]);const compiled=compile.doc;if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
 const elements=compiled.document.elements,id=(name:string)=>elements.find(element=>element.name===name)!.id;
 const marked={...compiled,moduleMaterialization:{...compiled.moduleMaterialization!,calculationOnlyInstanceIds:new Set([id("I")])}};
 const base=buildEvaluationOptions({compiledDocument:marked,evaluationLimitIndex:marked.document.evaluationLimitIndex});
 const ordinary=()=>evaluatePreparedRust(prepareRustEvaluation(elements,base),rust.evaluateInput);
 const before=await ordinary();expect(before.computedGeometry.get(id("Read"))).toMatchObject({kind:"point",x:4,y:0});
 const selected=queryDslCanvasRevealSourceTarget({compiled:marked,source:{normalizedSource:source,sourceRevision:marked.spans.sourceMap.sourceRevision},position:source.indexOf("Broken=coordinate")+1});
 if(selected.status!=="resolved")throw Error("expected current target");
 expect(await resolveCalculationOnlyReveal(marked,selected.target,rust.evaluateInput,()=>true)).toEqual({status:"unavailable"});
 const after=await ordinary();expect(after.computedGeometry).toEqual(before.computedGeometry);expect(after.errors).toEqual([]);
 const multipleSource=source+"\ninstance J=M(x:8,bad:1/0)";
 const many=compileFreshCanonicalText(multipleSource,true,true).doc;if(!isLastGoodDslDocument(many))throw Error("invalid fixture");
 many.moduleMaterialization!.calculationOnlyInstanceIds=new Set(many.document.elements.filter(element=>element.name==="I"||element.name==="J").map(element=>element.id));
 const ambiguous=queryDslCanvasRevealSourceTarget({compiled:many,source:{normalizedSource:multipleSource,sourceRevision:many.spans.sourceMap.sourceRevision},position:multipleSource.indexOf("P=coordinate")+1});
 if(ambiguous.status!=="resolved")return; // the existing Source selector may reject ambiguity before projection.
 let calls=0;
 expect(await resolveCalculationOnlyReveal(many,ambiguous.target,async input=>{calls++;return rust.evaluateInput(input)},()=>true)).toEqual({status:"ordinary"});
 expect(calls).toBe(0);
});

it.each([
  {count:0}, {count:1}, {count:2}, {count:2, binder:true}, {count:1, generated:true}, {count:2, generated:true}
])("#2941 Source batch retains actual rows %#", async ({count, binder, generated}) => {
  const source = `nui 1
module Mark(tag:number,bad:number){
 for i in range(min:5,max:6,step:1){
  const selected:number=i+tag*10+7
  point P=coordinate(x:selected,y:0)
  point Unused=coordinate(x:bad,y:0)
 }
}
instance One=Mark(tag:3,bad:${count ? "1/0" : "0"})
${generated ? "for j in range(min:1,max:2,step:1){\n instance Two=Mark(tag:j,bad:0)\n}" :
  `instance Two=Mark(tag:1,bad:${count === 2 ? "1/0" : "0"})`}`;
  const session = createLanguageAnalysisSession(source);
  const compiled = session.runtimeEvaluationSnapshot()!.compiled;
  if (!isLastGoodDslDocument(compiled)) throw Error("invalid fixture");
  expect(compiled.diagnostics).toEqual([]);
  const caret = binder ? {line:2,character:5} : {line:3, character:9};
  const sites = queryDslLocalModuleRangeConstInstances(compiled, caret)!;
  const selector = parseModuleLoopInspectionBatchSelector({
    kind:"module-instances", instances:sites.map(localLoopInspectionSelectorFor)
  })!;
  expect(selector.instances).toHaveLength(2);
  const ids = selector.instances.map(instance => instance.moduleInstanceId);
  if (count) compiled.moduleMaterialization!.calculationOnlyInstanceIds = new Set(ids.slice(0, count));
  let calls = 0;
  let current = true;
  const service = createNuiRuntimeEvaluationService({
    rustProcessOwner:{get:()=>({request:(input:Parameters<typeof rust.evaluateInput>[0])=>{
      calls++;
      return rust.evaluateInput(input);
    }})} as never, isDocumentCurrent:()=>current
  });
  const base = {documentKey:"file:///batch.nui",documentVersion:1,
    source:{sourceRevision:session.getSourceRevision(),normalizedSource:source},session};
  const request = {...base,moduleLoopInspection:{caret,selector}};
  try {
    if (generated && count === 2) {
      // No partial direct result or speculative outer-frame evaluation.
      expect(await service.evaluateCurrent(request)).toBeUndefined();
      expect(calls).toBe(0);
      return;
    }
    const expected = binder ? [[5,6],[5,6]] : [[42,43],generated ? [22,23,32,33] : [22,23]];
    const pending = service.evaluateCurrent(request);
    let cancelled = false;
    const joined = service.evaluateCurrent({...request,isCancelled:()=>cancelled});
    cancelled = true;
    const result = await pending;
    expect(await joined).toBeUndefined();
    expect(result?.source).toBe("rust");
    expect(result?.evaluation.moduleLoopInspectionBatchResult?.results.map(child =>
      child.rows.map(row => row.value.value))).toEqual(expected);
    expect(result?.evaluation.errors).toEqual([]);
    expect([...result!.evaluation.computedScalarBindingVersions?.values() ?? []]
      .some(version => version.status === "poisoned")).toBe(false);
    expect(await service.evaluateCurrent(request)).toBe(result);
    expect(calls).toBe(1);

    const elements = compiled.document.elements;
    const calculationOnlyQueryEndpointIds = selector.instances.slice(0,count).map(instance =>
      instance.selected.kind === "binder" ? `element:${instance.ownerElementId}` : `binding:${instance.selected.bindingId}`);
    const options = {...buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex}),
      moduleLoopInspectionBatchSelector:selector, calculationOnlyQueryEndpointIds};
    const reference = evaluateElements(elements,options);
    expect(reference.moduleLoopInspectionBatchResult?.results.map(child =>
      child.rows.map(row => row.value.value))).toEqual(expected);
    expect(reference.errors).toEqual([]);
    expect([...reference.computedScalarBindingVersions?.values() ?? []]
      .some(version => version.status === "poisoned")).toBe(false);
    if (count !== 2 || binder) return;

    const forged = {...selector,instances:[...selector.instances].reverse()};
    expect(await service.evaluateCurrent({...base,moduleLoopInspection:{caret,selector:forged}})).toBeUndefined();
    expect(await service.evaluateCurrent({...request,calculationOnlyQueryEndpointId:calculationOnlyQueryEndpointIds[0]})).toBeUndefined();
    expect(calls).toBe(1);
    const ordinary = await service.evaluateCurrent(base);
    expect(ordinary?.source).toBe("rust");
    expect(ordinary?.evaluation.moduleLoopInspectionBatchResult).toBeUndefined();
    expect(ordinary?.evaluation.computedGeometry).toEqual(result?.evaluation.computedGeometry);
    expect(calls).toBe(2);
    const stale = service.evaluateCurrent(request);
    current = false;
    expect(await stale).toBeUndefined();
    current = true;
    expect((await service.evaluateCurrent(request))?.evaluation.moduleLoopInspectionBatchResult).toBeDefined();
    expect(calls).toBe(4);

    const invalid = {...options,calculationOnlyQueryEndpointIds:[calculationOnlyQueryEndpointIds[0]!, "binding:missing"]};
    expect(()=>evaluateElements(elements,invalid)).toThrow(/Unproved calculation-only query endpoint/);
    const rejected = await evaluatePreparedRust(prepareRustEvaluation(elements,invalid),rust.evaluateInput);
    expect(rejected.moduleLoopInspectionBatchResult).toBeUndefined();
    expect(rejected.errors).toContainEqual(expect.objectContaining({
      code:"module-demand-unproved", message:"Unproved calculation-only query endpoint"
    }));
  } finally { service.dispose(); }
});

it.each([
  {expression:"i+good", reader:true, expected:[null]},
  {expression:"i+good", reader:true, expected:[null,[20,21]]},
  {expression:"i+good", reader:true, binder:true, expected:[null,[0,1]]},
  {expression:"if(i==0){good}else{good+1}", expected:[[10,11]]},
  {expression:"if(i==0){good}else{good+1}", expected:[[10,11],[20,21]]},
  {expression:"if(i<2){good}else{bad}", expected:[[10,10]]},
  {expression:"if(i<2){good}else{bad}", expected:[[10,10],[20,20]]},
  {expression:"if(i==0){good}else{bad}", expected:[null,[20,0]]},
  {expression:"if(i+good<15){good}else{bad}", bothSparse:true, expected:[[10,10],[0,0]]}
])("#2941 publishes only available actual loop values %#", async ({expression, reader, binder, bothSparse, expected}) => {
  const batch = expected.length > 1;
  const failed = expected.includes(null);
  const source = `nui 1
module Mark(good:number,bad:number){
 for i in range(min:0,max:1,step:1){
  const selected:number=${expression}
 }
 point Broken=coordinate(x:bad,y:0)
 export {Broken}
}
instance One=Mark(good:10,bad:1/0)
${batch ? "instance Two=Mark(good:20,bad:0)" : ""}
${reader ? "point Reader=offset(from:One.Broken,dx:1,dy:0)" : ""}`;
  const session = createLanguageAnalysisSession(source);
  const compiled = session.runtimeEvaluationSnapshot()!.compiled;
  if (!isLastGoodDslDocument(compiled)) throw Error("invalid fixture");
  expect(compiled.diagnostics).toEqual([]);
  const elements = compiled.document.elements;
  const one = elements.find(element => element.name === "One")!.id;
  compiled.moduleMaterialization!.calculationOnlyInstanceIds = new Set(
    bothSparse ? [one, elements.find(element => element.name === "Two")!.id] : [one]);
  const caret = binder ? {line:2,character:5} : {line:3,character:9};
  const instances = batch ? queryDslLocalModuleRangeConstInstances(compiled,caret)!.map(localLoopInspectionSelectorFor)
    : [localLoopInspectionSelectorFor(queryDslLocalRangeInspectionSite(compiled,caret)!)];
  const local = instances[0]!;
  expect(local.moduleInstanceId).toBe(one);
  const selector = parseModuleLoopInspectionBatchSelector({kind:"module-instances",instances});
  const roots = instances.slice(0,bothSparse ? 2 : 1).map(instance => instance.selected.kind === "binder"
    ? `element:${instance.ownerElementId}` : `binding:${instance.selected.bindingId}`);
  const options = buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
  const service = createNuiRuntimeEvaluationService({
    rustProcessOwner:{get:()=>({request:rust.evaluateInput})} as never,isDocumentCurrent:()=>true
  });
  const request = {documentKey:"file:///loops.nui",documentVersion:1,session,
    source:{sourceRevision:session.getSourceRevision(),normalizedSource:source}};
  try {
    const before = await service.evaluateCurrent(request);
    const result = await service.evaluateCurrent({...request,...(batch ? {moduleLoopInspection:{caret,selector:selector!}}
      : {localLoopInspection:{caret,selector:local}})});
    expect(result?.source).toBe("rust");
    const reference = evaluateElements(elements,{...options,...(batch
      ? {moduleLoopInspectionBatchSelector:selector,calculationOnlyQueryEndpointIds:roots}
      : {localLoopInspectionSelector:local,calculationOnlyQueryEndpointId:roots[0]})});
    const inspected = result!.evaluation;
    expect(batch ? inspected.moduleLoopInspectionBatchResult : inspected.localLoopInspectionResult)
      .toEqual(batch ? reference.moduleLoopInspectionBatchResult : reference.localLoopInspectionResult);
    if (binder) {
      const healthy = inspected.moduleLoopInspectionBatchResult!.results[1]!;
      expect(parseLocalLoopInspectionResult({...healthy,failed:true})).toBeUndefined();
    }
    for (const [engine,evaluation] of [["Rust",result!.evaluation],["TS",reference]] as const) {
      const group = evaluation.moduleLoopInspectionBatchResult;
      const children = batch ? group!.results : [evaluation.localLoopInspectionResult!];
      if (batch) expect.soft(group?.failed,engine).toBe(failed);
      expect.soft(children.map(child => [child.failed,child.unreached,child.rows.map(row => row.value.value)]),engine)
        .toEqual(expected.map(values => [values === null,false,values ?? []]));
      expect.soft(evaluation.errors.length > 0,engine).toBe(failed);
      if (failed) expect(evaluation.instanceBaseGeometry?.has(one),engine).toBe(false);
    }
    const after = await service.evaluateCurrent(request);
    expect(after?.source).toBe("rust");
    expect(after?.evaluation.localLoopInspectionResult).toBeUndefined();
    expect(after?.evaluation.moduleLoopInspectionBatchResult).toBeUndefined();
    expect(after?.evaluation.effectiveVisibleElementIds).toEqual(before?.evaluation.effectiveVisibleElementIds);
    expect(after?.evaluation.computedGeometry).toEqual(before?.evaluation.computedGeometry);
    expect(after?.evaluation.errors).toEqual(before?.evaluation.errors);
    if (!reader) expect(after?.evaluation.errors).toEqual([]);
  } finally { service.dispose(); }
});
