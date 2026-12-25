import type {EvaluateDocumentInput} from "./rustEvaluationInput";
import type {EvaluationResult,ForGroupGeneratedRow} from "./evaluationTypes";
import {evaluateTypedExpression,type ScalarEvaluationEnvironment} from "../scalars/expressionEvaluator";
import {equalFinite} from "./runtimePublicationEquality";

/** Resolve the exact compiler parameter occurrence from the independent
 * generated row inventory; a matching coordinate cannot substitute an owner. */
export const nativeModuleParameterCensus=(input:EvaluateDocumentInput,rows:readonly ForGroupGeneratedRow[],
  result:EvaluationResult,enabled:ReadonlySet<string>,environment:ScalarEvaluationEnvironment)=>{
  const expected=new Map<string,string>();
  for(const request of input.moduleMaterialization?.parameterOccurrenceRequests??[]){
    if(!enabled.has(request.instanceId))continue;
    if(expected.has(request.bindingKey))return "mismatch" as const;
    const candidates=rows.filter(row=>row.templateElementId===request.target.templateElementId);
    let selected:ForGroupGeneratedRow|undefined;
    if(request.target.index!==null){
      try{
        const index=evaluateTypedExpression(request.target.index,environment);
        if(index.status!=="ok"||index.value.kind!=="number"||!Number.isSafeInteger(index.value.value)||index.value.value<0)return "unsupported" as const;
        selected=candidates[index.value.value];
      }catch{return "unsupported" as const;}
    }else if(candidates.length===1)selected=candidates[0];
    if(!selected||!enabled.has(selected.generatedElementId))return "unsupported" as const;
    expected.set(request.bindingKey,selected.generatedElementId);
  }
  return equalFinite(expected,result.moduleParameterOccurrences??new Map())?"matched" as const:"mismatch" as const;
};
