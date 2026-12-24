import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import type { PreparedRustEvaluation } from "../geometry/rustEvaluationRunner";
import { verifyRuntimeScheduleCensusWithRoster, type RuntimeScheduleCensusResult } from "../geometry/runtimeScheduleCensus";
import { runtimeRosterTransition, type RuntimePublicationRoster } from "../geometry/runtimeRosterRetention";
import { generatedOccurrenceTemplateIndex } from "../geometry/runtimePublicationOwners";
import { equalFinite, isRuntimePublicationData } from "../geometry/runtimePublicationEquality";
import { compareRuntimeReplay, validateDecodedRuntimePublication, type PublicationRefusal } from "../geometry/runtimePublicationEvidence";
import { observeCurrentNativeRuntimeRequest, type NativePublicationRequestResult } from "./nativeRuntimePublication";
import { RustEvaluationProcess } from "./rustEvaluationProcess";

type Observed=Extract<NativePublicationRequestResult,{status:"native-observed"}>;
const issued=new WeakMap<VerifiedNativeRuntimeFrame,{
  process:RustEvaluationProcess;observed:Observed;first:PreparedRustEvaluation;recompiled:PreparedRustEvaluation;
  current:()=>boolean;snapshot:Observed["observation"]["result"];roster:RuntimePublicationRoster;
}>();
const frameBrand=Symbol("verified-native-runtime-frame");
export type VerifiedNativeRuntimeFrame={readonly [frameBrand]:true;readonly request:object;
  readonly compiled:LastGoodDslDocument;readonly result:Observed["observation"]["result"]};
export type NativeFrameRefusal=PublicationRefusal|Exclude<NativePublicationRequestResult,Observed>|
  Exclude<RuntimeScheduleCensusResult,{status:"independent-schedule-matches"}>|
  {status:"independent-static-census-refused"|"native-frame-inconsistent"|"untrusted-native-process"};

/** A native frame is a process-custody observation of an independently
 * rebuilt compiler input. The host must rebuild from the current source and
 * saved graph; an ordinary result callback cannot mint this capability. */
export const observeVerifiedNativeRuntimeFrame=async({process,request,compiled,first,recompiled,current}:{
  process:RustEvaluationProcess;request:object;compiled:LastGoodDslDocument;first:PreparedRustEvaluation;
  recompiled:PreparedRustEvaluation;current:()=>boolean;
}):Promise<{status:"verified-native-frame";frame:VerifiedNativeRuntimeFrame}|NativeFrameRefusal>=>{
  if(!current())return {status:"stale-request"};
  if(!(process instanceof RustEvaluationProcess))return {status:"untrusted-native-process"};
  if(!first.rustEligible||!recompiled.rustEligible||!equalFinite(first.input,recompiled.input))return {status:"input-mismatch"};
  const observed=await observeCurrentNativeRuntimeRequest({process,request,compiled,prepared:recompiled,current});
  if(observed.status!=="native-observed")return observed;
  if(observed.census.status!=="static-census-matches"&&observed.census.status!=="unsupported-runtime-control")
    return {status:"independent-static-census-refused"};
  const native=observed.observation.result;
  const schedule=verifyRuntimeScheduleCensusWithRoster(compiled,recompiled,native);
  if(schedule.status!=="independent-schedule-matches")return schedule;
  // Check native-to-native copies against the compiler's exact transformation
  // and mutation owner roster. Coordinate parity is not this responsibility.
  const generated=generatedOccurrenceTemplateIndex(compiled,native);
  if(!generated)return {status:"native-frame-inconsistent"};
  const transformed=new Set(compiled.typedDependencyGraph?.transformationPlans.flatMap(plan=>plan.ownerIds));
  for(const row of native.geometryMutationExecutions??[])for(const id of row.targetElementIds)transformed.add(id);
  const changed=(id:string)=>transformed.has(id)||transformed.has(generated.get(id)?.templateElementId??id);
  if([...native.instanceBaseGeometry?.values()??[]].some(rows=>rows.some(row=>!changed(row.elementId)&&
    !equalFinite(row,native.computedGeometry.get(row.elementId)))))return {status:"native-frame-inconsistent"};
  if(!current())return {status:"stale-request"};
  const frame:VerifiedNativeRuntimeFrame=Object.freeze({[frameBrand]:true as const,request,compiled,result:native});
  issued.set(frame,{process,observed,first,recompiled,current,snapshot:structuredClone(native),roster:schedule.roster});
  return {status:"verified-native-frame",frame};
};
export const currentVerifiedNativeRuntimeFrame=(frame:VerifiedNativeRuntimeFrame,request:object,prepared:PreparedRustEvaluation):boolean=>{
  const record=issued.get(frame);
  return !!record&&frame.request===request&&record.current()&&record.first===prepared&&prepared.rustEligible&&
    record.recompiled.rustEligible&&equalFinite(prepared.input,record.recompiled.input)&&
    RustEvaluationProcess.prototype.verifyWireReceipt.call(record.process,record.observed.wire,prepared.input,record.observed.invocation).status==="correlated-native-response"&&
    isRuntimePublicationData(record.observed.wire.payload,false)&&
    validateDecodedRuntimePublication(frame.result).status==="valid-decoded-publication"&&
    compareRuntimeReplay(record.snapshot,frame.result).status==="repeatable";
};

/** Independent schedule key delta, not permission to release any row. The
 * operation must still prove the authored source release and exact owners. */
export const currentNativeRuntimeRosterPlan=(request:object,before:VerifiedNativeRuntimeFrame,first:PreparedRustEvaluation,
  after:VerifiedNativeRuntimeFrame,final:PreparedRustEvaluation)=>{
  if(!currentVerifiedNativeRuntimeFrame(before,request,first)||!currentVerifiedNativeRuntimeFrame(after,request,final))return null;
  return runtimeRosterTransition(issued.get(before)!.roster,issued.get(after)!.roster);
};
