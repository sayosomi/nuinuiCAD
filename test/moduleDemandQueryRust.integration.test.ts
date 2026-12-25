import {queryDslLocalRangeInspectionSite} from "@nuinuicad/nui-language";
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
 }finally{service.dispose();}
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
