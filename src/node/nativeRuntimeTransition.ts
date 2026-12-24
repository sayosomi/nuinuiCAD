import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { proveModuleTopologyImpact, checkRuntimeDependencyActivationSelections, typedRuntimeImpactClosure } from "@nuinuicad/nui-language";
import type { PreparedRustEvaluation } from "../geometry/rustEvaluationRunner";
import { verifySameRosterRuntimeRetention } from "../geometry/runtimeTransition";
import { equalFinite } from "../geometry/runtimePublicationEquality";
import { currentVerifiedNativeRuntimeFrame, type VerifiedNativeRuntimeFrame } from "./nativeRuntimeFrame";

type TransitionFrame={compiled:LastGoodDslDocument;prepared:PreparedRustEvaluation;frame:VerifiedNativeRuntimeFrame};
export type NativeTransitionResult={status:"native-transition-proved"}|
  {status:"stale-or-unissued-frame"|"unproved-dependency-graph"|"unproved-activation"|"unproved-module-impact"|"unproved-parameter-occurrence"}|
  Exclude<ReturnType<typeof verifySameRosterRuntimeRetention>,{status:"unrelated-publications-retained"}>;

/** A module argument reference replacement supplies only the exact selected
 * authored call identities. Derive changed value seeds and their readers
 * from the paired compiler graphs. The selected call's entire subtree is
 * NOT automatically allowed to change. */
export const proveNativeModuleArgumentTransition=(request:object,before:TransitionFrame,after:TransitionFrame,
  calls:readonly string[]):NativeTransitionResult=>{
  const current=()=>currentVerifiedNativeRuntimeFrame(before.frame,request,before.prepared)&&
    currentVerifiedNativeRuntimeFrame(after.frame,request,after.prepared);
  if(!current())return {status:"stale-or-unissued-frame"};
  const oldGraph=before.compiled.typedDependencyGraph,newGraph=after.compiled.typedDependencyGraph;
  if(!oldGraph||!newGraph||!before.frame.compiled.typedDependencyGraph||!after.frame.compiled.typedDependencyGraph)
    return {status:"unproved-dependency-graph"};
  // Both original and independently rebuilt source inputs are verified by
  // the wire receipt. Also require their compiler graph topology here,
  // rather than taking impact seeds from claimed runtime rows.
  const a=before.frame.result,b=after.frame.result;
  const oldActivation=checkRuntimeDependencyActivationSelections(oldGraph,a.dependencyActivationSelections??new Map());
  const newActivation=checkRuntimeDependencyActivationSelections(newGraph,b.dependencyActivationSelections??new Map());
  if(oldActivation.status!=="activation-census"||newActivation.status!=="activation-census")return {status:"unproved-activation"};
  const impact=proveModuleTopologyImpact(oldGraph,newGraph,calls,oldActivation.selections,newActivation.selections);
  const independent=proveModuleTopologyImpact(before.frame.compiled.typedDependencyGraph,after.frame.compiled.typedDependencyGraph,calls,
    oldActivation.selections,newActivation.selections);
  if(impact.status!=="module-topology-impact"||independent.status!=="module-topology-impact"||!equalFinite(impact,independent))
    return {status:"unproved-module-impact"};
  // Parameter occurrence request keys are owned by the compiler, not by
  // names or native rows. Same-roster changes to a requested generated
  // parameter are permitted only when the selected call is the exact owner
  // and both independently prepared inputs describe the changed target.
  const oldRequests=new Map((before.prepared.input.moduleMaterialization?.parameterOccurrenceRequests??[]).map(row=>[row.bindingKey,row]));
  const newRequests=new Map((after.prepared.input.moduleMaterialization?.parameterOccurrenceRequests??[]).map(row=>[row.bindingKey,row]));
  if(oldRequests.size!==newRequests.size)return {status:"unproved-parameter-occurrence"};
  const parameterKeys=new Set<string>();
  for(const [key,row] of oldRequests){
    const next=newRequests.get(key);
    if(!next||row.instanceId!==next.instanceId)return {status:"unproved-parameter-occurrence"};
    if(!equalFinite(row,next)){
      if(!calls.includes(row.instanceId))return {status:"unproved-parameter-occurrence"};
      parameterKeys.add(key);
    }
  }
  const retained=verifySameRosterRuntimeRetention({compiled:before.compiled,prepared:before.prepared,result:a,closure:impact.before},
    {compiled:after.compiled,prepared:after.prepared,result:b,closure:impact.after},parameterKeys);
  if(retained.status!=="unrelated-publications-retained")return retained;
  return current()?{status:"native-transition-proved"}:{status:"stale-or-unissued-frame"};
};

/** For a strict representation-preserving source operation, no evaluated
 * publication is licensed to change. This is only the runtime part of its
 * operation-specific contract; the source planner still proves semantics. */
export const proveNativeRepresentationRetention=(request:object,before:TransitionFrame,after:TransitionFrame):NativeTransitionResult=>{
  const current=()=>currentVerifiedNativeRuntimeFrame(before.frame,request,before.prepared)&&
    currentVerifiedNativeRuntimeFrame(after.frame,request,after.prepared);
  if(!current())return {status:"stale-or-unissued-frame"};
  const a=before.compiled.typedDependencyGraph,b=after.compiled.typedDependencyGraph;
  if(!a||!b)return {status:"unproved-dependency-graph"};
  const old=typedRuntimeImpactClosure(a,{}),next=typedRuntimeImpactClosure(b,{});
  if(old.status!=="impact"||next.status!=="impact")return {status:"unproved-dependency-graph"};
  const retained=verifySameRosterRuntimeRetention({compiled:before.compiled,prepared:before.prepared,result:before.frame.result,closure:old.closure},
    {compiled:after.compiled,prepared:after.prepared,result:after.frame.result,closure:next.closure});
  return retained.status!=="unrelated-publications-retained"?retained:current()?{status:"native-transition-proved"}:{status:"stale-or-unissued-frame"};
};
