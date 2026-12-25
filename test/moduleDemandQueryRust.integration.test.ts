// @vitest-environment node
import { afterAll,beforeAll,expect,inject,it } from "vitest";
import { compileFreshCanonicalText,isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { geometryValueOccurrenceKey,typedGeometryStageEndpointId } from "@nuinuicad/nui-language";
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
