import {geometryValueOccurrenceKey,type GeometryValueOccurrence} from "@nuinuicad/nui-language";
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
const nodeAt=(node:Node,path:readonly string[]):Node|undefined=>{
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

/** Independently join the actual value lifecycle to compiler-owned occurrences.
 * Frame retirement is not a missing value, explicit none is not an error,
 * and a probe is not authority for an unrelated occurrence. The demanded set
 * comes from the typed dependency graph, never the result's own key roster. */
export const nativeGeometryValueCensus=(input:EvaluateDocumentInput,receipt:NativeScheduleReceipt,
  ledger:NonNullable<ReturnType<typeof nativeFrameLedger>>,demanded:ReadonlySet<GeometryKey>,
  inactiveInstancePaths:readonly (readonly string[])[],environment:ScalarEvaluationEnvironment,
  frameDemand:ReadonlySet<string>)=>{
  const program=new Map((input.geometryValueProgram??[]).map(entry=>[geometryValueOccurrenceKey(entry.occurrence),entry]));
  if(program.size!==(input.geometryValueProgram?.length??0))return {status:"mismatch" as const};
  const captures=nativeGeometryCollectionCaptures(input,receipt,ledger,environment);
  if(captures.status!=="matched")return captures;
  for(const [key,target] of captures.demanded){
    if(program.has(key))continue;
    program.set(key,{sourceStatementId:target.occurrence.sourceStatementId,sourceStatementIndex:-1,
      declaredInterfaceType:target.declaredInterfaceType,occurrence:target.occurrence,executionPosition:target.executionPosition,
      construction:target.program,lazy:true});
  }
  const completeDemand=new Set([...demanded,...captures.demanded.keys()]);
  const values=new Map<string,{occurrence:GeometryValueOccurrence;interface:Interface}>();
  const evaluated=new Set<GeometryKey>();
  const refreshed=new Set<string>();
  const evaluatedFrames=new Set<string>();
  const ownerByBinder=new Map(input.bindingVersions?.forGroupOwners.map(row=>[row.iterationBindingId,row.ownerStatementId]));
  const inactive=(occurrence:GeometryValueOccurrence)=>inactiveInstancePaths.some(path=>path.length&&path.every((part,index)=>occurrence.instancePath[index]===part));
  const frameKey=(invocationId:number,ordinal:number,key:GeometryKey)=>JSON.stringify([invocationId,ordinal,key]);
  for(const event of receipt.events){
    if(event.kind!=="geometryValue"&&event.kind!=="geometryControl")continue;
    const key=geometryValueOccurrenceKey(event.occurrence),entry=program.get(key);
    if(!entry)return {status:"unsupported" as const}; // runtime-only map generation has a separate source/capture proof
    if(!equalFinite(entry.occurrence,event.occurrence))return {status:"mismatch" as const};
    if(event.kind==="geometryControl"){
      const node=nodeAt(entry.construction,event.path);
      if(!node||!nodeAt(entry.construction,[...event.path,event.selection]))return {status:"mismatch" as const};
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
      }else if(node.kind!=="coalesce")return {status:"mismatch" as const};
      continue;
    }
    if(event.declaredInterfaceType!==entry.declaredInterfaceType)return {status:"mismatch" as const};
    if(event.phase==="retired"){
      if(event.invocationId===null||event.ordinal===null)return {status:"mismatch" as const};
      const owner=ledger.byId.get(event.invocationId);
      if(!owner||!entry.frameOwnerIds?.includes(ownerByBinder.get(owner.enter.iterationBindingId)??""))return {status:"mismatch" as const};
      const frame=frameKey(event.invocationId,event.ordinal,key);
      if(refreshed.has(frame))return {status:"mismatch" as const};
      refreshed.add(frame);values.delete(key);
      continue;
    }
    if(event.phase==="probe"&&!nodeAt(entry.construction,event.path))return {status:"mismatch" as const};
    if(event.phase==="evaluated"){
      evaluated.add(key);
      if(event.invocationId!==null&&event.ordinal!==null)evaluatedFrames.add(frameKey(event.invocationId,event.ordinal,key));
    }
    if(event.status==="value"&&!inactive(event.occurrence))values.set(key,{occurrence:event.occurrence,interface:entry.declaredInterfaceType});
    else values.delete(key);
    if(event.status==="error"||event.status==="unavailable")return {status:"unsupported" as const};
  }
  for(const [key,entry] of program){
    if(inactive(entry.occurrence))continue;
    if(completeDemand.has(key)&&!evaluated.has(key))return {status:"mismatch" as const};
    if(!entry.frameOwnerIds?.length)continue;
    for(const invocation of ledger.byId.values()){
      const owner=ownerByBinder.get(invocation.enter.iterationBindingId);
      if(!owner||!entry.frameOwnerIds.includes(owner))continue;
      for(const ordinal of invocation.frames.keys()){
        if(!refreshed.has(frameKey(invocation.enter.invocationId,ordinal,key)))return {status:"mismatch" as const};
      }
    }
  }
  if([...frameDemand].some(key=>!evaluatedFrames.has(key)))return {status:"mismatch" as const};
  // An eager/root or actually reached lazy owner, not an arbitrary extra
  // published row. Frame-local demand is independently derived by the caller.
  if([...values.keys()].some(key=>!completeDemand.has(key as GeometryKey)))return {status:"unsupported" as const};
  return {status:"matched" as const,values};
};
