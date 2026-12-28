import {projectDslRevealImmutableGeometry,projectDslRevealRuntimeTarget,type DslCanvasRevealSourceTarget,type DslRevealImmutableGeometryTarget} from "@nuinuicad/nui-language";
import type {LastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {calculationOnlyQueryEndpointFor} from "../geometry/calculationOnlyQuery";
import {buildEvaluationOptions} from "../geometry/productionEvaluationContext";
import {evaluatePreparedRust,prepareRustEvaluation,type RustEvaluationTransport} from "../geometry/rustEvaluationRunner";
import {sourceSegmentsForGeometry} from "../geometry/offsetSourceSegments";
import {currentImmutableRevealGeometry,immutableRevealGeometryBounds,type ImmutableGeometryReveal} from "./canvasImmutableGeometryReveal";

export type CalculationOnlyRevealResult={status:"ordinary"}|{status:"unavailable"}|{status:"ready";shape:ImmutableGeometryReveal};

/** The existing Reveal resolver must identify exactly one current value.
 * Additional evaluation is an isolated request: its frame never enters
 * ordinary Canvas state, Layer state, error history or formal output. */
export const resolveCalculationOnlyReveal=async (
 compiled:LastGoodDslDocument,target:DslCanvasRevealSourceTarget,transport:RustEvaluationTransport,isCurrent:()=>boolean,
 verifySaved?:()=>Promise<boolean>
):Promise<CalculationOnlyRevealResult>=>{
 if(target.kind==="container-declaration"||!compiled.moduleMaterialization?.calculationOnlyInstanceIds?.size)return {status:"ordinary"};
 const elements=compiled.document.elements;
 const input={compiled,target,moduleGeometryRuntime:compiled.moduleGeometryRuntime,elements};
 const immutable=projectDslRevealImmutableGeometry(input);
 let endpoint:string|undefined,elementId:string|undefined,immutableTarget:DslRevealImmutableGeometryTarget|undefined;
 if(immutable!==undefined){
   if(!immutable)return {status:"ordinary"};
   immutableTarget=immutable;
   endpoint=calculationOnlyQueryEndpointFor(compiled,{kind:"geometry-value",occurrence:immutable.occurrence});
 }else{
   const {candidates}=projectDslRevealRuntimeTarget(input);
   if(candidates.length!==1||!candidates[0])return {status:"ordinary"};
   elementId=candidates[0];
   endpoint=calculationOnlyQueryEndpointFor(compiled,{kind:"drawable",elementId});
 }
 if(!endpoint)return {status:"ordinary"};
 if(!isCurrent())return {status:"unavailable"};
 try{
   if(verifySaved&&!await verifySaved()||!isCurrent())return {status:"unavailable"};
   const prepared=prepareRustEvaluation(elements,{...buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex}),
      calculationOnlyQueryEndpointId:endpoint});
   if(!prepared.rustEligible)return {status:"unavailable"};
   const result=await evaluatePreparedRust(prepared,transport);
   if(!isCurrent()||verifySaved&&!await verifySaved()||!isCurrent())return {status:"unavailable"};
   let shape:ImmutableGeometryReveal|null=null;
   if(immutableTarget)shape=currentImmutableRevealGeometry(result,immutableTarget,elements);
   else if(elementId&&result.calculationOnlyElementIds?.has(elementId)&&!result.errors.some(error=>error.elementId===elementId)){
     const geometry=result.computedGeometry.get(elementId);
     if(geometry?.kind==="point"&&Number.isFinite(geometry.x)&&Number.isFinite(geometry.y))shape={kind:"point",point:{x:geometry.x,y:geometry.y}};
     else if(geometry){
       const segments=sourceSegmentsForGeometry(geometry);
       if(segments.length)shape={kind:"path",segments};
     }
   }
   return shape&&immutableRevealGeometryBounds(shape)?{status:"ready",shape}:{status:"unavailable"};
 }catch{return {status:"unavailable"};}
};
