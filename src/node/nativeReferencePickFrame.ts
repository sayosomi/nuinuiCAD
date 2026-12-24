import { runtimeElementPublicationContract } from "@nuinuicad/nui-language";
import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { generatedOccurrenceTemplateIndex } from "../geometry/runtimePublicationOwners";
import { equalFinite } from "../geometry/runtimePublicationEquality";
import { observeRuntimePublication } from "../geometry/runtimePublicationEvidence";
import type { EvaluationPayload } from "../geometry/evaluationPayload";
import type { PreparedRustEvaluation } from "../geometry/rustEvaluationRunner";
import { RustEvaluationProcess } from "./rustEvaluationProcess";

/** Candidate publication is intentionally not a geometry-preserving mutation
 * proof. Correlate the exact Rust input and native response, validate decoded
 * rows against their canonical compiler owners, then let the typed candidate
 * resolver select only current valid geometry. A downstream evaluation error
 * does not make an otherwise valid reference unselectable. */
export const observeNativeReferencePickFrame=async({process,compiled,first,recompiled,current}:{
 process:RustEvaluationProcess;compiled:LastGoodDslDocument;first:PreparedRustEvaluation;
 recompiled:PreparedRustEvaluation;current:()=>boolean;
})=>{
 if(!(process instanceof RustEvaluationProcess)||!current()||!first.rustEligible||!recompiled.rustEligible||
   !equalFinite(first.input,recompiled.input))return null;
 try{
  const existing=process.reusableEvaluationWireReceipt(recompiled.input);
  const invocation=existing?.invocation??{};
  const wire=existing?.receipt??await process.requestWithWireReceipt(recompiled.input,invocation);
  const verified=()=>current()&&RustEvaluationProcess.prototype.verifyWireReceipt.call(process,wire,recompiled.input,invocation).status==="correlated-native-response";
  if(!verified())return null;
  const decoded=observeRuntimePublication({},recompiled,wire.payload as EvaluationPayload,current);
  if(decoded.status!=="observed")return null;
  const result=decoded.observation.result;
  const generated=generatedOccurrenceTemplateIndex(compiled,result);
  if(!generated)return null;
  const elements=new Map(compiled.document.elements.map(element=>[element.id,element]));
  for(const [id,row] of result.computedGeometry){
   const element=elements.get(id)??elements.get(generated.get(id)?.templateElementId??"");
   const contract=element&&runtimeElementPublicationContract(element.type);
   if(!contract||contract.kind!=="drawable"||!contract.allowedKinds.includes(row.kind)||row.elementId!==id)return null;
  }
  // Do not publish a stale/failed drawable as a normal candidate even if a
  // lower stage happened to publish coordinates before its error.
  const failed=new Set(result.errors.map(issue=>issue.elementId));
  const evaluation={...result,computedGeometry:new Map([...result.computedGeometry].filter(([id])=>!failed.has(id)))};
  const snapshot=structuredClone(evaluation);
  const live=()=>verified()&&equalFinite(first.input,recompiled.input)&&equalFinite(snapshot,evaluation);
  return live()?{evaluation,live}:null;
 }catch{return null;}
};
