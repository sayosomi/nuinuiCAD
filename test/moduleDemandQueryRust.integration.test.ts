import {queryDslLocalModuleRangeConstInstances,queryDslLocalRangeInspectionSite} from "@nuinuicad/nui-language";
import {parseLocalLoopInspectionResult,parseModuleLoopInspectionBatchSelector} from "../src/scalars/localLoopInspectionPayload";
import {localLoopInspectionSelectorFor} from "../src/scalars/localLoopInspectionCapture";
import {createLanguageAnalysisSession} from "../vscode-extension/src/languageAnalysisSession";
import {createNuiRuntimeEvaluationService} from "../vscode-extension/src/runtimeEvaluationService";
import {calculationOnlyInspectionEndpoint,calculationOnlyLoopEndpoints} from "../src/geometry/calculationOnlyQuery";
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
 expect(immutable).toEqual({status:"ready",shape:{kind:"point",point:{x:6,y:0},displayName:"I::V"}});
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

it.each(["root","namespace","example","module","if","for"])("#2941 public const instance works in the same declaration scope as instance: %s",async scope=>{
 const body=`const instance I=M(x:4,bad:1/0)
point Read=offset(from:I.P,dx:1,dy:0)`;
 const wrapper=scope==="namespace"?`namespace N {\n${body}\n}`:scope==="example"?`example {\n${body}\n}`:
 scope==="module"?`module Wrap(){\n${body}\n export {Read}\n}\ninstance W=Wrap()\npoint Outside=offset(from:W.Read,dx:2,dy:0)`:
 scope==="if"?`if (true){\n${body}\n}`:scope==="for"?`for i in range(min:0,max:1,step:1){\n${body}\n}`:body;
 const source=`nui 1
module M(x:number,bad:number){
 point P=coordinate(x:x,y:0)
 point Bad=coordinate(x:bad,y:0)
 export {P,Bad}
}
${wrapper}`;
 const compile=compileFreshCanonicalText(source,true,true);
 const ordinary=compileFreshCanonicalText(source.replace("const instance I","instance I"),true,true);
 expect(compile.diagnostics).toEqual(ordinary.diagnostics);
 expect(compile.diagnostics).toEqual([]);
 const compiled=compile.doc;if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
 const elements=compiled.document.elements,id=(name:string)=>elements.find(element=>element.name===name)!.id;
 expect(compiled.moduleMaterialization?.calculationOnlyInstanceIds).toEqual(new Set([id("I")]));
 const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
 const prepared=prepareRustEvaluation(elements,options);expect(prepared.rustEligible).toBe(true);
 for(const [engine,result] of [["TS",evaluateElements(elements,options)],["Rust",await evaluatePreparedRust(prepared,rust.evaluateInput)]] as const){
   expect(result.errors,engine).toEqual([]);
   if(scope==="for"){
     const rows=result.forGroupGeneratedRows.filter(row=>row.templateElementId===id("Read"));
     expect(rows.length,engine).toBe(2);
     for(const row of rows)expect(result.computedGeometry.get(row.generatedElementId),engine).toMatchObject({kind:"point",x:5,y:0});
   }else expect(result.computedGeometry.get(id("Read")),engine).toMatchObject({kind:"point",x:5,y:0});
   expect(result.computedGeometry.has(id("Bad")),engine).toBe(false);
   expect(result.effectiveVisibleElementIds?.has(id("P")),engine).toBe(false);
 }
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
  {count:0}, {count:1}, {count:2}, {count:2, binder:true}, {count:1, generated:true}, {count:2, generated:true},
  {count:2, generated:true, authored:true}, {count:1, generated:true, authored:true},
  {count:2, generated:true, authored:true, sibling:true}, {count:2, binder:true, authored:true},
  {count:0, generated:true, binder:true}, {count:2, generated:true, binder:true, authored:true},
  {count:2, generated:true, binder:true, authored:true, sibling:true},
  {count:2, generated:true, binder:true, authored:true, transitive:true}
])("#2941 Source batch retains actual rows %#", async ({count, binder, generated, authored, sibling, transitive}) => {
  const generatedBinder = binder && generated;
  const directSparse = authored ? count === 2 : count > 0;
  const source = `nui 1
module Mark(tag:number,bad:number){
 for i in range(min:${generatedBinder ? "tag,max:tag+1" : "5,max:6"},step:1){
  const selected:number=i+tag*10+7
  point P=coordinate(x:selected,y:0)
  point Unused=coordinate(x:bad,y:0)
 }
}
${transitive ? `module Wrapper(tag:number,bad:number){
 instance Nested=Mark(tag:tag,bad:bad)
}
const instance One=Wrapper(tag:3,bad:1/0)` :
`${authored && directSparse ? "const " : ""}instance One=Mark(tag:3,bad:${directSparse ? "1/0" : "0"})`}
${generated ? `for j in range(min:1,max:2,step:1){
 ${authored ? "const " : ""}instance Two=Mark(tag:j,bad:${authored ? "1/0" : "0"})${sibling ? "\n instance Three=Mark(tag:j+10,bad:0)" : ""}
}` :
  `${authored ? "const " : ""}instance Two=Mark(tag:1,bad:${count === 2 ? "1/0" : "0"})`}`;
  const session = createLanguageAnalysisSession(source);
  const compiled = session.runtimeEvaluationSnapshot()!.compiled;
  if (!isLastGoodDslDocument(compiled)) throw Error("invalid fixture");
  expect(compiled.diagnostics).toEqual([]);
  const caret = binder ? {line:2,character:5} : {line:3, character:9};
  const sites = queryDslLocalModuleRangeConstInstances(compiled, caret)!;
  expect(sites?.map(site => site.expression)).toEqual(Array(sibling ? 3 : 2).fill(binder ? "i" : "i+tag*10+7"));
  const selector = parseModuleLoopInspectionBatchSelector({
    kind:"module-instances", instances:sites.map(localLoopInspectionSelectorFor)
  })!;
  expect(selector.instances).toHaveLength(sibling ? 3 : 2);
  const ids = selector.instances.map(instance => instance.moduleInstanceId);
  if (transitive) {
    expect(compiled.moduleMaterialization!.calculationOnlyInstanceIds?.has(ids[0]!)).toBe(false);
  } else if (authored) expect(compiled.moduleMaterialization!.calculationOnlyInstanceIds).toEqual(new Set(ids.slice(2-count,2)));
  else if (count) compiled.moduleMaterialization!.calculationOnlyInstanceIds = new Set(ids.slice(0, count));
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
    const expected = generatedBinder ? [[3,4],[1,2,2,3]]
      : binder ? [[5,6],[5,6]]
      : [[42,43],generated ? [22,23,32,33] : [22,23]];
    if (sibling) expected.push(binder ? [11,12,12,13] : [122,123,132,133]);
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
    const calculationOnlyQueryEndpointIds = calculationOnlyLoopEndpoints(compiled, selector.instances)!;
    expect(calculationOnlyQueryEndpointIds).toHaveLength(count);
    if (transitive) expect(calculationOnlyQueryEndpointIds).toEqual(
      selector.instances.map(instance => `element:${instance.ownerElementId}`));
    const options = {...buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex}),
      moduleLoopInspectionBatchSelector:selector, calculationOnlyQueryEndpointIds};
    const reference = evaluateElements(elements,options);
    expect(reference.moduleLoopInspectionBatchResult?.results.map(child =>
      child.rows.map(row => row.value.value))).toEqual(expected);
    if (generated) {
      for (const evaluation of [result!.evaluation, reference]) {
        const child = evaluation.moduleLoopInspectionBatchResult!.results[1]!;
        expect(child.rows.map(row => row.path?.map(step => [step.ordinal,step.binder]))).toEqual(generatedBinder ? [
          [[0,1],[0,1]], [[0,1],[1,2]], [[1,2],[0,2]], [[1,2],[1,3]]
        ] : [
          [[0,1],[0,5]], [[0,1],[1,6]], [[1,2],[0,5]], [[1,2],[1,6]]
        ]);
      }
    }
    expect(reference.errors).toEqual([]);
    expect([...reference.computedScalarBindingVersions?.values() ?? []]
      .some(version => version.status === "poisoned")).toBe(false);
    if (generated) {
      const wrongCaret = binder ? {line:3,character:9} : {line:2, character:5};
      expect(await service.evaluateCurrent({...base,moduleLoopInspection:{caret:wrongCaret,selector}})).toBeUndefined();
      expect(calls).toBe(1);
    }
    if (count !== 2 || (binder && !generated)) return;

    if (transitive) {
      const [direct, child] = selector.instances;
      for (const altered of [
        {...child!, ancestor:{ownerId:direct!.ownerElementId}},
        {...child!, selected:{kind:"binder" as const, sourceOrder:child!.selected.sourceOrder+1}}
      ]) {
        const mismatch = {...selector, instances:[direct!, altered]};
        expect(parseModuleLoopInspectionBatchSelector(mismatch)).toBeDefined();
        expect(await service.evaluateCurrent({...base,moduleLoopInspection:{caret,selector:mismatch}})).toBeUndefined();
        const forgedOptions = {...options,moduleLoopInspectionBatchSelector:mismatch};
        expect(evaluateElements(elements,forgedOptions).moduleLoopInspectionBatchResult).toBeUndefined();
        const native = await evaluatePreparedRust(prepareRustEvaluation(elements,forgedOptions),rust.evaluateInput);
        expect(native.moduleLoopInspectionBatchResult).toBeUndefined();
      }
    }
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
const generatedModule = `module M(x:number,bad:number){
 point P=coordinate(x:x,y:0)
 point Bad=coordinate(x:bad,y:0)
 const Wrong:number=bad
 export {P,Bad,Wrong}
}`;
const readPoint = "point Read=offset(from:I.P,dx:1,dy:0)";
const readBoth = `const instance I=M(x:i,bad:1/i)
${readPoint}`;

type GeneratedCase = {
  name: string;
  module?: string;
  body: string;
  expected: Record<string, (number | undefined)[]>;
  failure?: string;
  unusedArgument?: string;
};

const generatedCases: GeneratedCase[] = [
  {
    name: "current binder and unused argument",
    unusedArgument: "bad",
    body: `const instance I=M(x:i,bad:1/0)
${readPoint}`,
    expected: { Read: [1,2], Bad: [undefined,undefined] }
  },
  {
    name: "statement branches",
    body: `${readBoth}
if (i < 1){
 point More=offset(from:I.P,dx:2,dy:0)
} else {
 point Alternate=offset(from:I.Bad,dx:2,dy:0)
}`,
    expected: { Read: [1,2], More: [2,undefined], Alternate: [undefined,3], Bad: [undefined,1] }
  },
  {
    name: "expression branches",
    body: `${readBoth}
point Selected=coordinate(x:if(i==0){I.P#x}else{I.Bad#x},y:0)`,
    expected: { Read: [1,2], Selected: [0,1], Bad: [undefined,1] }
  },
  {
    name: "nested binders",
    unusedArgument: "bad",
    body: `for j in range(min:2,max:3,step:1){
 const instance I=M(x:i+j,bad:1/0)
 ${readPoint}
}`,
    expected: { Read: [3,4,4,5] }
  },
  {
    name: "failed geometry export isolated by call and iteration",
    body: `${readBoth}
point Other=offset(from:I.Bad,dx:1,dy:0)
const instance J=M(x:i,bad:1/0)
point Safe=offset(from:J.P,dx:3,dy:0)`,
    failure: "[i=0] Bad",
    expected: { Read: [undefined,2], Other: [undefined,2], Safe: [3,4] }
  },
  {
    name: "nested failure isolated by full occurrence path",
    body: `for j in range(min:0,max:1,step:1){
 const instance I=M(x:i*10+j,bad:1/(i+j))
 ${readPoint}
 point Other=offset(from:I.Bad,dx:1,dy:0)
}`,
    failure: "[j=0] Bad",
    expected: { Read: [undefined,2,11,12], Other: [undefined,2,2,1.5] }
  },
  {
    name: "nested local alias and unselected sibling at repeated inner ordinal",
    module: `module M(x:number){
 const Good:number=x
 point Bad=coordinate(x:1/(x-10),y:0)
 export {Good,Bad}
}`,
    body: `for j in range(min:0,max:1,step:1){
 const instance I=M(x:i*10+j)
 const Local:number=I.Good
 point Read=coordinate(x:Local,y:0)
 const Choice:number=if (j==0) { 8 } else { Local }
 point Safe=coordinate(x:Choice,y:0)
 point Other=offset(from:I.Bad,dx:1,dy:0)
}`,
    failure: "[j=0] Bad",
    expected: { Read: [0,1,undefined,11], Safe: [8,1,8,11] }
  },
  {
    name: "failed scalar export",
    body: `${readBoth}
point Fails=coordinate(x:I.Wrong,y:0)`,
    failure: "[i=0] Fails",
    expected: { Read: [undefined,2], Fails: [undefined,1] }
  },
  {
    name: "ordinary call still evaluates unreferenced geometry",
    body: `instance I=M(x:i,bad:7)
${readPoint}`,
    expected: { Read: [1,2], Bad: [7,7] }
  },
  {
    name: "parameterless call in the generic loop runtime",
    module: `module M(){
 point P=coordinate(x:4,y:0)
 point Bad=coordinate(x:1/0,y:0)
 export {P,Bad}
}`,
    body: `const instance I=M()
point Read=offset(from:I.P,dx:i,dy:0)`,
    expected: { Read: [4,5], Bad: [undefined,undefined] }
  }
];

it.each(generatedCases)("#2941 ordinary generated readers $name", async fixture => {
  const source = `nui 1
${fixture.module ?? generatedModule}
for i in range(min:0,max:1,step:1){
${fixture.body}
}`;
  const compile = compileFreshCanonicalText(source,true,true);
  expect(compile.diagnostics).toEqual([]);
  const compiled = compile.doc;
  if (!isLastGoodDslDocument(compiled)) throw Error("invalid fixture");
  const elements = compiled.document.elements;
  const options = buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
  const prepared = prepareRustEvaluation(elements,options);
  expect(prepared.rustEligible).toBe(true);
  const native = await evaluatePreparedRust(prepared,rust.evaluateInput);
  for (const [engine,result] of [["TS",evaluateElements(elements,options)],["Rust",native]] as const) {
    if (fixture.failure) {
      expect(result.errors.map(error=>error.elementName),engine).toContain(fixture.failure);
      expect(result.errors.some(error=>error.elementName.startsWith("[i=1]")),engine).toBe(false);
    } else expect(result.errors,engine).toEqual([]);
    for (const [name,xs] of Object.entries(fixture.expected)) {
      const template = elements.find(element=>element.name===name)!;
      const rows = result.forGroupGeneratedRows.filter(row=>row.templateElementId===template.id);
      expect(rows.map(row=>result.computedGeometry.get(row.generatedElementId)),`${engine} ${name}`).toEqual(
        xs.map(x=>x===undefined ? undefined : expect.objectContaining({kind:"point",x,y:0}))
      );
    }
    if (fixture.unusedArgument) {
      const owners = prepared.input.scalarExpressionPayload!.conditionalDependencyGraph!.moduleDemand!.bindingOwners;
      const unused = owners.find(row=>compiled.bindingAnalysis!.catalog.bindings.some(
        binding=>binding.id===row.bindingId && binding.name===fixture.unusedArgument
      ))!;
      expect([...result.computedScalarBindingVersions!.values()].some(version=>version.bindingId===unused.bindingId),engine).toBe(false);
    }
  }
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

it.each([0,1].flatMap(fail => [true,false].flatMap(selected =>
  ["I.P#x", "I.Good"].map(expression => ({fail,selected,expression})))))(
  "#2941 generated atomic failure $fail selected $selected $expression", async ({fail,selected,expression}) => {
  const source = `nui 1
module M(x:number){
 point P=coordinate(x:x,y:0)
 point Bad=coordinate(x:1/(x-${fail}),y:0)
 const Good:number=x
 export {P,Bad,Good}
}
for i in range(min:0,max:1,step:1){
 const instance I=M(x:i)
 point Direct=offset(from:I.P,dx:1,dy:0)
 point Other=offset(from:I.Bad,dx:1,dy:0)
 const Local:number=if (i==${selected ? fail : 1-fail}) { ${expression} } else { 9 }
 const Alias:number=Local
 point Read=coordinate(x:Alias,y:0)
}
point Zero=coordinate(x:Read[0]#x,y:0)
point One=coordinate(x:Read[1]#x,y:0)
point Down=offset(from:Direct[${fail}],dx:1,dy:0)
point Next=offset(from:Down,dx:1,dy:0)
const Selected:number=Read[${fail}]#x
point Via=coordinate(x:Selected+1,y:0)
point Ignore=coordinate(x:if (1>0) { 17 } else { Selected },y:0)`;
  const compiled = compileFreshCanonicalText(source,true,true).doc;
  expect(compiled.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw Error("invalid fixture");
  const elements = compiled.document.elements;
  const options = buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
  const native = await evaluatePreparedRust(prepareRustEvaluation(elements,options),rust.evaluateInput);
  for (const [engine,result] of [["TS",evaluateElements(elements,options)],["Rust",native]] as const) {
    const id = (name:string) => elements.find(element=>element.name===name)!.id;
    const x = (key:string) => (result.computedGeometry.get(key) as {x:number}|undefined)?.x;
    expect.soft(result.errors.map(error=>error.elementName),engine).toContain(`[i=${fail}] Bad`);
    expect.soft(result.errors.some(error=>error.elementName.startsWith(`[i=${1-fail}]`)),engine).toBe(false);
    const expected = [0,1].map(i=>i===(selected ? fail : 1-fail) ? i===fail ? undefined : i : 9);
    expect.soft(result.forGroupGeneratedRows.filter(row=>row.templateElementId===id("Read")).map(row=>x(row.generatedElementId)),engine).toEqual(expected);
    const alias = compiled.bindingAnalysis!.catalog.bindings.find(binding=>binding.name==="Alias")!.id;
    expect.soft([...result.computedScalarBindingVersions!.values()].some(version=>
      version.bindingId===alias && version.evaluation?.status==="ok"),engine).toBe(expected[1]!==undefined);
    expect.soft(x(id("Via")),engine).toBe(selected ? undefined : 10);
    expect.soft(x(id("Ignore")),engine).toBe(17);
    expect.soft(["Zero","One","Down","Next"].map(name=>x(id(name))),engine).toEqual([...expected,undefined,undefined]);
  }
});

it.each([false,true].flatMap(binder=>[false,true].map(sibling=>({binder,sibling}))))(
  "#2941 generated atomic inspection binder=$binder sibling=$sibling", async ({binder,sibling}) => {
  const source = `nui 1
module Mark(tag:number,bad:number){
 for k in range(min:0,max:1,step:1){
  const selected:number=k+tag
 }
 point Broken=coordinate(x:bad,y:0)
 export {Broken}
}
const instance One=Mark(tag:20,bad:0)
for i in range(min:0,max:1,step:1){
 const instance Two=Mark(tag:10+i,bad:1/i)
 point Reader=offset(from:Two.Broken,dx:1,dy:0)
 ${sibling ? "instance Three=Mark(tag:30+i,bad:0)" : ""}
}`;
  const compiled = compileFreshCanonicalText(source,true,true).doc;
  expect(compiled.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw Error("invalid fixture");
  const caret = binder ? {line:2,character:5} : {line:3,character:9};
  const instances = queryDslLocalModuleRangeConstInstances(compiled,caret)!.map(localLoopInspectionSelectorFor);
  const options = {...buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex}),
    moduleLoopInspectionBatchSelector:parseModuleLoopInspectionBatchSelector({kind:"module-instances",instances})!,
    calculationOnlyQueryEndpointIds:calculationOnlyLoopEndpoints(compiled,instances)!};
  const elements = compiled.document.elements;
  const native = await evaluatePreparedRust(prepareRustEvaluation(elements,options),rust.evaluateInput);
  for (const [engine,result] of [["TS",evaluateElements(elements,options)],["Rust",native]] as const) {
    const batch = result.moduleLoopInspectionBatchResult!;
    const expected = binder ? [[0,1],[0,1]] : [[20,21],[11,12]];
    if (sibling) expected.push(binder ? [0,1,0,1] : [30,31,31,32]);
    expect.soft(batch.results.map(child=>child.rows.map(row=>row.value.value)),engine).toEqual(expected);
    expect.soft(batch.failed,engine).toBe(true);
    expect.soft(batch.results[1]!.rows.map(row=>row.path![0]!.ordinal),engine).toEqual([1,1]);
    expect.soft(batch.results.map(child=>child.failed),engine).toEqual(sibling ? [false,true,false] : [false,true]);
  }
});

it("#2941 generated atomic query-only failure leaves ordinary geometry intact", async () => {
  const source = `nui 1
module Mark(tag:number){
 for k in range(min:0,max:1,step:1){
  const selected:number=1/(k+tag)
 }
 point P=coordinate(x:tag,y:0)
 export {P}
}
const instance One=Mark(tag:2)
for i in range(min:0,max:1,step:1){
 const instance Two=Mark(tag:i)
 point Reader=offset(from:Two.P,dx:1,dy:0)
}`;
  const session = createLanguageAnalysisSession(source);
  const compiled = session.runtimeEvaluationSnapshot()!.compiled;
  if (!isLastGoodDslDocument(compiled)) throw Error("invalid fixture");
  expect(compiled.diagnostics).toEqual([]);
  const caret = {line:3,character:9};
  const instances = queryDslLocalModuleRangeConstInstances(compiled,caret)!.map(localLoopInspectionSelectorFor);
  const selector = parseModuleLoopInspectionBatchSelector({kind:"module-instances",instances})!;
  const options = buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
  const elements = compiled.document.elements;
  const reader = elements.find(element=>element.name==="Reader")!.id;
  const service = createNuiRuntimeEvaluationService({
    rustProcessOwner:{get:()=>({request:rust.evaluateInput})} as never,isDocumentCurrent:()=>true
  });
  const request = {documentKey:"file:///atomic.nui",documentVersion:1,session,
    source:{sourceRevision:session.getSourceRevision(),normalizedSource:source}};
  try {
    const before = await service.evaluateCurrent(request);
    const query = await service.evaluateCurrent({...request,moduleLoopInspection:{caret,selector}});
    expect(query?.source).toBe("rust");
    expect(await service.evaluateCurrent(request)).toEqual(before);
    const reference = evaluateElements(elements,{...options,moduleLoopInspectionBatchSelector:selector,
      calculationOnlyQueryEndpointIds:calculationOnlyLoopEndpoints(compiled,instances)!});
    for (const [engine,ordinary,inspection] of [["TS",evaluateElements(elements,options),reference],
      ["Rust",before!.evaluation,query!.evaluation]] as const) {
      const points = (evaluation:typeof reference) => evaluation.forGroupGeneratedRows
        .filter(row=>row.templateElementId===reader).map(row=>evaluation.computedGeometry.get(row.generatedElementId));
      expect(ordinary.errors,engine).toEqual([]);
      expect(points(ordinary),engine).toEqual([1,2].map(x=>expect.objectContaining({x})));
      expect.soft(points(inspection),engine).toEqual([undefined,expect.objectContaining({x:2})]);
      expect.soft(inspection.moduleLoopInspectionBatchResult!.results.map(child=>child.rows.map(row=>row.value.value)),engine)
        .toEqual([[0.5,1/3],[1,0.5]]);
    }
  } finally { service.dispose(); }
});
