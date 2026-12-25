import type { NativeScheduleReceipt } from "../node/nativeScheduleReceipt";
import type { EvaluationPayload } from "./evaluationPayload";
import type { EvaluateDocumentInput } from "./rustEvaluationInput";
import { equalFinite } from "./runtimePublicationEquality";
import { needsModuleDemandControls } from "./nativeModuleDemandCensus";

export type NativeEditSchedule=(input:EvaluateDocumentInput,payload:EvaluationPayload)=>NativeScheduleReceipt|undefined;

// Recheck both live wire observations after the second asynchronous request.
// A process retirement or mutation of the first response invalidates the pair.
export const nativeEditSchedules=(read?:NativeEditSchedule)=>{
  const checks:(()=>boolean)[]=[];
  return {
    observe(input:EvaluateDocumentInput,payload:EvaluationPayload){
      const receipt=read?.(input,payload);
      if(read&&needsModuleDemandControls(input)){
        const snapshot=structuredClone(receipt);
        checks.push(()=>snapshot?.status==="complete"&&equalFinite(snapshot,read(input,payload)));
      }
      return receipt;
    },
    current:()=>checks.every(check=>check())
  };
};
