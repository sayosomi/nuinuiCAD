import { needsModuleDemandControls } from "../geometry/nativeModuleDemandCensus";
import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import type { PreparedRustEvaluation } from "../geometry/rustEvaluationRunner";
import type { EvaluationPayload } from "../geometry/evaluationPayload";
import { observeRuntimePublication, type RuntimePublicationObservation, type PublicationRefusal } from "../geometry/runtimePublicationEvidence";
import {
  staticRuntimePublicationCensus, verifyStaticRuntimePublicationCensus,
  type StaticRuntimeCensusResult, type StaticCensusCheck
} from "../geometry/runtimePublicationCensus";
import type { NativeScheduleReceipt } from "./nativeScheduleReceipt";
import { RustEvaluationProcess, type NativeEvaluationWireReceipt, type NativeEvaluationWireVerification } from "./rustEvaluationProcess";

type CurrentNativeRequest = {
  process: RustEvaluationProcess;
  request: object;
  compiled: LastGoodDslDocument;
  prepared: PreparedRustEvaluation;
  current: () => boolean;
};
type NativePublicationObservation = {
  status: "native-observed";
  readonly wire: NativeEvaluationWireReceipt;
  readonly invocation: object;
  readonly observation: RuntimePublicationObservation;
  /** Static channels only; unsupported/missing evidence is not authority.
   * Full transition and operation postconditions remain separate gates. */
  readonly census: StaticCensusCheck | Exclude<StaticRuntimeCensusResult,{status:"static-census"}>;
};
export type NativePublicationRequestResult = NativePublicationObservation | PublicationRefusal |
  { status: "wire-refused"; reason: Exclude<NativeEvaluationWireVerification,{status:"correlated-native-response"}>["status"] };

/** Compose the shared compiler census, native wire custody and decoded
 * observation at an explicit Host edit-proof request. Ordinary evaluation
 * callers do not opt in to the extra verification/retained snapshots.
 * No cross-kernel calculation or extra native evaluation is performed. */
export const observeCurrentNativeRuntimeRequest=async({
  process,request,compiled,prepared,current
}:CurrentNativeRequest):Promise<NativePublicationRequestResult>=>{
  if(!current())return {status:"stale-request"};
  if(!prepared.rustEligible)return {status:"ineligible-input"};
  const census=staticRuntimePublicationCensus(compiled,prepared);
  if(census.status==="input-mismatch")return {status:"input-mismatch"};
  if(!current())return {status:"stale-request"};
  try{
    const invocation={};
    const wire=await process.requestWithWireReceipt(prepared.input,invocation);
    if(!current())return {status:"stale-request"};
    const verification=RustEvaluationProcess.prototype.verifyWireReceipt.call(process,wire,prepared.input,invocation);
    if(verification.status!=="correlated-native-response")return {status:"wire-refused",reason:verification.status};
    const decoded=observeRuntimePublication(request,prepared,wire.payload as EvaluationPayload,current);
    if(decoded.status!=="observed")return decoded;
    return {status:"native-observed",wire,invocation,observation:decoded.observation,
      census:census.status==="static-census"?verifyStaticRuntimePublicationCensus(census.census,decoded.observation.result):census};
  }catch{return {status:"evaluation-failed"};}
};

/** Verify the exact payload object retained by this native process for this
 * input. Ordinary transport callbacks cannot attest a substitute response.
 * The caller separately proves live Source/Graph and process ownership. */
export const verifyNativeEvaluationPayload = (process: RustEvaluationProcess, input:unknown, payload:EvaluationPayload):boolean => {
  if(!(process instanceof RustEvaluationProcess))return false;
  const cached=RustEvaluationProcess.prototype.reusableEvaluationWireReceipt.call(process,input,payload);
  return !!cached&&cached.receipt.payload===payload;
};

/** Read the optional schedule only through the same live process and exact
 * request/payload instance. Never recover it by matching publication keys. */
export const verifiedNativeScheduleForPayload=(process:RustEvaluationProcess,input:unknown,payload:EvaluationPayload):NativeScheduleReceipt|undefined=>{
  if(!(process instanceof RustEvaluationProcess))return undefined;
  const cached=RustEvaluationProcess.prototype.reusableEvaluationWireReceipt.call(process,input,payload);
  if(!cached||cached.receipt.payload!==payload)return undefined;
  if(needsModuleDemandControls(input as PreparedRustEvaluation["input"])&&!RustEvaluationProcess.prototype.ownsScheduleInput.call(process,input,cached.receipt))return undefined;
  return cached.receipt.scheduleReceipt?structuredClone(cached.receipt.scheduleReceipt):undefined;
};

/** Ordinary static authoring still uses the existing fast census. Request the
 * extra execution journal only when compiler inputs can require dynamic
 * schedule evidence; the formal edit candidate uses the same predicate. */
export const needsNativeScheduleReceipt=(value:unknown):boolean=>{
  if(!value||typeof value!=="object")return false;
  const input=value as PreparedRustEvaluation["input"];
  return Array.isArray(input.elements)&&(
    needsModuleDemandControls(input)||
    input.elements.some(element=>["forGroup","edge","extendTrim","pathReverse","move","symmetricMove"].includes(element.type))||
    !!input.bindingVersions?.immutableForGroups?.length||!!input.bindingVersions?.conditionalOwners?.length||
    !!input.scalarProgram?.statements.some(row=>row.scopeId!=="root")||
    !!input.geometryValueProgram?.some(entry=>entry.frameOwnerIds?.length||entry.occurrence.mappedMemberIndex!==undefined||entry.occurrence.runtimeGeneration!==undefined)||
    !!input.geometryCollectionNodes?.some(row=>"value" in row&&row.value.kind==="geometryValueMap")||
    !!input.moduleMaterialization?.parameterOccurrenceRequests?.length||
    !!input.transformationDependencyPlans?.some(plan=>plan.outputStages.some(stage=>stage.occurrenceIndex!==undefined)));
};
