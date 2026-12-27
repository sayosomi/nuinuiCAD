import {
  proveGeneratedOccurrenceInputSite,isGeneratedOccurrenceInputSelection,
  type DslCanvasRevealSourceTarget,
  type GeneratedOccurrenceInputProof
} from "@nuinuicad/nui-language";
import type {LastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {type RustEvaluationTransport} from "../geometry/rustEvaluationRunner";
import {
  parseGeneratedOccurrenceInputInspectionResult,prepareGeneratedOccurrenceInputInspection,
  type GeneratedOccurrenceInputInspectionResult
} from "../geometry/generatedOccurrenceInputInspection";
import type {EvaluateDocumentInput} from "../geometry/rustEvaluationInput";
import {equalFinite} from "../geometry/runtimePublicationEquality";

export type GeneratedOccurrenceRevealReceipt={
  proof:GeneratedOccurrenceInputProof;
  native:GeneratedOccurrenceInputInspectionResult;
};
export const isDirectGeneratedOccurrenceReveal=isGeneratedOccurrenceInputSelection;

export type GeneratedOccurrenceRevealResolution={status:"ordinary"}|{status:"unavailable"}|
  {status:"ready";receipt:GeneratedOccurrenceRevealReceipt};

/** One explicit native request for an exact current consumer. The normal
 * Canvas result remains untouched: it must independently admit the returned
 * rows against its current presentation and wire addresses. */
export const resolveGeneratedOccurrenceReveal=async(
  compiled:LastGoodDslDocument,target:DslCanvasRevealSourceTarget,input:EvaluateDocumentInput,transport:RustEvaluationTransport,
  isCurrent:()=>boolean,verifySaved?:()=>Promise<boolean>
):Promise<GeneratedOccurrenceRevealResolution>=>{
  if(!isDirectGeneratedOccurrenceReveal(target,compiled)||target.kind!=="semantic")return {status:"ordinary"};
  if(!["element","typedDeclaration","next"].includes(compiled.statements[target.semantic.sourceStatementIndex]?.kind??""))return {status:"ordinary"};
  if(!isCurrent())return {status:"unavailable"};
  try{
    if(verifySaved&&!await verifySaved()||!isCurrent())return {status:"unavailable"};
    const source={normalizedSource:compiled.spans.sourceMap.source,sourceRevision:compiled.spans.sourceMap.sourceRevision};
    const proof=proveGeneratedOccurrenceInputSite(source,compiled,target);
    if(!proof)return {status:"unavailable"};
    const selected=prepareGeneratedOccurrenceInputInspection(proof,input);
    if(!selected||selected.inspectionSelector?.mode!=="generatedOccurrenceInputs")return {status:"unavailable"};
    const payload=await transport(selected);
    if(!isCurrent()||verifySaved&&!await verifySaved()||!isCurrent())return {status:"unavailable"};
    const native=parseGeneratedOccurrenceInputInspectionResult(payload.generatedOccurrenceInputInspectionResult);
    if(!native||native.status==="unavailable"||!equalFinite(native.selector,selected.inspectionSelector.selector))return {status:"unavailable"};
    return {status:"ready",receipt:{proof,native}};
  }catch{return {status:"unavailable"};}
};
