import type { nativeGeometryCarryCensus } from "./nativeGeometryCarryCensus";
import {geometryValueControllerId,scopedTypedDependencyControllerId,geometryValueOccurrenceKey,type GeometryValueOccurrence} from "@nuinuicad/nui-language";
import type {EvaluateDocumentInput} from "./rustEvaluationInput";
import type {NativeScheduleReceipt} from "../node/nativeScheduleReceipt";
import type {nativeFrameLedger} from "./nativeFrameLedger";
import {nativeGeometryCollectionCaptures} from "./nativeGeometryCollectionCaptures";
import {equalFinite} from "./runtimePublicationEquality";
import {evaluateTypedExpression,type ScalarEvaluationEnvironment} from "../scalars/expressionEvaluator";

type Entry=NonNullable<EvaluateDocumentInput["geometryValueProgram"]>[number];
type Node=Entry["construction"];
type GeometryKey=ReturnType<typeof geometryValueOccurrenceKey>;
type Interface=Entry["declaredInterfaceType"];
export const geometryValueNodeAtPath=(node:Node,path:readonly string[]):Node|undefined=>{
  let current:Node|undefined=node;
  for(const part of path){
    if(!current)return undefined;
    if(current.kind==="coalesce")current=part==="left"?current.left:part==="right"?current.right:undefined;
    else if(current.kind==="if")current=part==="then"?current.thenBranch:part==="else"?current.elseBranch:undefined;
    else if(current.kind==="match")current=current.arms.find(arm=>part===`match:${arm.label}`)?.expression;
    else return undefined;
  }
  return current;
};

export const nativeGeometryControllerSelections=(input:EvaluateDocumentInput,receipt:NativeScheduleReceipt)=>{
  const program=new Map((input.geometryValueProgram??[]).map(entry=>[geometryValueOccurrenceKey(entry.occurrence),entry]));
  const selections=new Map<string,Set<string>>();
  for(const event of receipt.events){
    if(event.kind!=="geometryControl")continue;
    const entry=program.get(geometryValueOccurrenceKey(event.occurrence));
    const node=entry&&geometryValueNodeAtPath(entry.construction,event.path);
    const localController=node&&geometryValueControllerId(event.occurrence,node,event.path);
    const key=geometryValueOccurrenceKey(event.occurrence);
    const controller=localController&&scopedTypedDependencyControllerId(`geometry-value:${key}`,localController,key);
    if(!controller)continue; // runtime map entries checked against their capture/program separately
    const branches=selections.get(controller)??new Set<string>();
    branches.add(event.selection);selections.set(controller,branches);
  }
  return selections;
};

/** Independently join the actual value lifecycle to compiler-owned occurrences.
 * Frame retirement is not a missing value, explicit none is not an error,
 * and a probe is not authority for an unrelated occurrence. The demanded set
 * comes from the typed dependency graph, never the result's own key roster. */
export const nativeGeometryValueCensus=(input:EvaluateDocumentInput,receipt:NativeScheduleReceipt,
  ledger:NonNullable<ReturnType<typeof nativeFrameLedger>>,demanded:ReadonlySet<GeometryKey>,
  inactiveInstancePaths:readonly (readonly string[])[],environment:ScalarEvaluationEnvironment,
  frameDemand:ReadonlySet<string>,carryConstructions:Extract<ReturnType<typeof nativeGeometryCarryCensus>,{status:"matched"}>["constructions"])=>{
  const program=new Map((input.geometryValueProgram??[]).map(entry=>[geometryValueOccurrenceKey(entry.occurrence),entry]));
  if(program.size!==(input.geometryValueProgram?.length??0))return {status:"mismatch" as const};
  const captures=nativeGeometryCollectionCaptures(input,receipt,ledger,environment);
  if(captures.status!=="matched")return captures;
  for(const [key,target] of captures.demanded){
    const existing=program.get(key);
    if(existing){
      if(!equalFinite(existing.occurrence,target.occurrence)||existing.declaredInterfaceType!==target.declaredInterfaceType||
        !equalFinite(existing.construction,target.program))return {status:"mismatch" as const};
      continue;
    }
    program.set(key,{sourceStatementId:target.occurrence.sourceStatementId,sourceStatementIndex:-1,
      declaredInterfaceType:target.declaredInterfaceType,occurrence:target.occurrence,executionPosition:target.executionPosition,
      construction:target.program,lazy:true});
  }
  for(const [key,{target,sourceOrder}] of carryConstructions){
    if(program.has(key))return {status:"mismatch" as const};
    program.set(key,{sourceStatementId:target.sourceStatementId,sourceStatementIndex:target.sourceStatementIndex,
      declaredInterfaceType:target.geometryType,occurrence:target.occurrence,executionPosition:sourceOrder,
      construction:target.construction,lazy:true});
  }
  const completeDemand=new Set([...demanded,...captures.demanded.keys()]);
  const mappedPredecessors=new Map<GeometryKey,GeometryKey>();
  for(const [key,target] of captures.demanded){
    if(target.source.kind!=="geometryValue"||target.source.occurrence.mappedMemberIndex===undefined)continue;
    const predecessor=geometryValueOccurrenceKey(target.source.occurrence);
    if(key===predecessor||!program.has(predecessor))return {status:"unsupported" as const};
    mappedPredecessors.set(key,predecessor);
    completeDemand.add(predecessor);
  }

  // Iteration preparation materializes compiler-mapped members before the
  // loop entry. The independently matched member roster is a demand even
  // if the loop body only commits it to a carry, with no drawable reader.
  for(const invocation of ledger.byId.values()){
    for(const member of invocation.enter.members){
      if(member.value.kind==="geometryValue"&&member.value.occurrence.mappedMemberIndex!==undefined){
        const key=geometryValueOccurrenceKey(member.value.occurrence);
        if(!program.has(key))return {status:"unsupported" as const};
        completeDemand.add(key);
      }
    }
  }
  const values=new Map<string,{occurrence:GeometryValueOccurrence;interface:Interface}>();
  const evaluated=new Set<GeometryKey>();
  const refreshed=new Set<string>();
  const evaluatedFrames=new Set<string>();
  const pendingControls=new Map<string,Map<string,string>>();
  const controlsComplete=(node:Node,path:readonly string[],controls:Map<string,string>,used:Set<string>):boolean=>{
    if(node.kind!=="if"&&node.kind!=="match"&&node.kind!=="coalesce")return true;
    const key=JSON.stringify(path),branch=controls.get(key);
    if(!branch||used.has(key))return false;
    used.add(key);
    if(node.kind==="coalesce"){
      if(branch!=="left"&&branch!=="right"||node.left.kind==="none"&&branch!=="right")return false;
      return controlsComplete(node.left,[...path,"left"],controls,used)&&
        (branch==="left"||controlsComplete(node.right,[...path,"right"],controls,used));
    }
    const selected=geometryValueNodeAtPath(node,[branch]);
    return !!selected&&controlsComplete(selected,[...path,branch],controls,used);
  };
  const ownerByBinder=new Map(input.bindingVersions?.forGroupOwners.map(row=>[row.iterationBindingId,row.ownerStatementId]));
  // Ordered scalar owners are keyed by their compiler binding; ordinary
  // generated frames use the already-proved source template owner.
  const frameOwner=(invocation:{enter:{iterationBindingId:string;templateForGroupId:string}})=>
    ownerByBinder.get(invocation.enter.iterationBindingId)??invocation.enter.templateForGroupId;
  const inactive=(occurrence:GeometryValueOccurrence)=>inactiveInstancePaths.some(path=>path.length&&path.every((part,index)=>occurrence.instancePath[index]===part));
  const frameKey=(invocationId:number,ordinal:number,key:GeometryKey)=>JSON.stringify([invocationId,ordinal,key]);
  for(const [epoch,event] of receipt.events.entries()){
    if(event.kind!=="geometryValue"&&event.kind!=="geometryControl")continue;
    const key=geometryValueOccurrenceKey(event.occurrence),entry=program.get(key);
    if(!entry)return {status:"unsupported" as const}; // runtime-only map generation has a separate source/capture proof
    if(!equalFinite(entry.occurrence,event.occurrence))return {status:"mismatch" as const};
    const captureEpoch=captures.demandedCaptureEpochs.get(key);
    if(captureEpoch!==undefined&&captureEpoch>=epoch)return {status:"mismatch" as const};
    const predecessor=mappedPredecessors.get(key);
    if(predecessor&&!(event.kind==="geometryValue"&&event.phase==="retired")&&
      (!evaluated.has(predecessor)||!values.has(predecessor)))return {status:"mismatch" as const};
    const controlKey=JSON.stringify([event.invocationId,event.ordinal,key]);
    if(event.kind==="geometryControl"){
      const controls=pendingControls.get(controlKey)??new Map<string,string>();
      const pathKey=JSON.stringify(event.path);
      if(controls.has(pathKey))return {status:"mismatch" as const};
      controls.set(pathKey,event.selection);pendingControls.set(controlKey,controls);
      const node=geometryValueNodeAtPath(entry.construction,event.path);
      if(!node||!geometryValueNodeAtPath(entry.construction,[...event.path,event.selection]))return {status:"mismatch" as const};
      const invocation=event.invocationId===null?undefined:ledger.byId.get(event.invocationId);
      const facts=invocation&&event.ordinal!==null?ledger.frameBindings(invocation.enter.runtimeForGroupId,event.ordinal):undefined;
      if(node.kind==="if"||node.kind==="match"){
        const expr=node.kind==="if"?node.condition:node.scrutinee;
        try{
          const evaluation=evaluateTypedExpression(expr,{...environment,lookupBinding:id=>facts?.get(id)??environment.lookupBinding(id)});
          if(evaluation.status!=="ok")return {status:"unsupported" as const};
          const expected=node.kind==="if"&&evaluation.value.kind==="boolean"?(evaluation.value.value?"then":"else"):
            node.kind==="match"?evaluation.value.kind==="choice"?`match:${evaluation.value.value}`:
            evaluation.value.kind==="none"?"match:none":"match:some":undefined;
          if(!expected||expected!==event.selection)return {status:"mismatch" as const};
        }catch{return {status:"unsupported" as const};}
      }else if(node.kind==="coalesce"){
        const target=node.left.kind==="reference"?node.left.target:undefined;
        if(target?.kind==="geometryValueForBinder"&&invocation&&event.ordinal!==null){
          const member=invocation.enter.members[event.ordinal]?.value;
          if(target.binderId===invocation.enter.iterationBindingId&&(!member||
            event.selection!==(member.kind==="explicitNone"?"right":"left")))return {status:"mismatch" as const};
        }
      }else return {status:"mismatch" as const};
      continue;
    }
    if(event.declaredInterfaceType!==entry.declaredInterfaceType)return {status:"mismatch" as const};
    if(event.phase==="retired"){
      if(event.invocationId===null||event.ordinal===null)return {status:"mismatch" as const};
      const owner=ledger.byId.get(event.invocationId);
      if(!owner||!entry.frameOwnerIds?.includes(frameOwner(owner)))return {status:"mismatch" as const};
      const frame=frameKey(event.invocationId,event.ordinal,key);
      if(refreshed.has(frame))return {status:"mismatch" as const};
      refreshed.add(frame);values.delete(key);
      continue;
    }
    const node=geometryValueNodeAtPath(entry.construction,event.path);
    if(!node)return {status:"mismatch" as const};
    const controls=pendingControls.get(controlKey)??new Map<string,string>(),used=new Set<string>();
    if(!controlsComplete(node,event.path,controls,used)||used.size!==controls.size)return {status:"mismatch" as const};
    pendingControls.delete(controlKey);
    const carry=carryConstructions.get(key);
    if(carry){
      if(event.phase!=="evaluated"||event.invocationId===null||event.ordinal===null)return {status:"mismatch" as const};
      const frame=frameKey(event.invocationId,event.ordinal,key);
      if(!carry.frames.has(frame)||evaluatedFrames.has(frame)||event.status!=="value")return {status:"mismatch" as const};
      // Embedded next-value constructions are transient compiler-owned
      // carry inputs, not public document geometry values.
      evaluatedFrames.add(frame);continue;
    }
    if(event.phase==="evaluated"){
      evaluated.add(key);
      if(event.invocationId!==null&&event.ordinal!==null)evaluatedFrames.add(frameKey(event.invocationId,event.ordinal,key));
    }
    if(event.status==="value"&&!inactive(event.occurrence))values.set(key,{occurrence:event.occurrence,interface:entry.declaredInterfaceType});
    else values.delete(key);
    if(event.status==="error"||event.status==="unavailable")return {status:"unsupported" as const};
  }
  if(pendingControls.size)return {status:"mismatch" as const};
  for(const [key,entry] of program){
    if(inactive(entry.occurrence))continue;
    if(completeDemand.has(key)&&!evaluated.has(key))return {status:"mismatch" as const};
    if(!entry.frameOwnerIds?.length)continue;
    for(const invocation of ledger.byId.values()){
      const owner=frameOwner(invocation);
      if(!owner||!entry.frameOwnerIds.includes(owner))continue;
      for(const ordinal of invocation.frames.keys()){
        if(!refreshed.has(frameKey(invocation.enter.invocationId,ordinal,key)))return {status:"mismatch" as const};
      }
    }
  }
  if([...frameDemand,...[...carryConstructions.values()].flatMap(carry=>[...carry.frames])].some(key=>!evaluatedFrames.has(key)))return {status:"mismatch" as const};
  // An eager/root or actually reached lazy owner, not an arbitrary extra
  // published row. Frame-local demand is independently derived by the caller.
  if([...values.keys()].some(key=>!completeDemand.has(key as GeometryKey)))return {status:"unsupported" as const};
  return {status:"matched" as const,values};
};
