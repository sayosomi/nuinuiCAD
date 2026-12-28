import { geometryValueOccurrenceKey, transformationStageKey, type BindingVersionGraph, type GeometryValueOccurrence, type ScalarEvaluation } from "@nuinuicad/nui-language";
import type { EvaluateDocumentInput } from "./rustEvaluationInput";
import type { GeometryInputCollectionNode, GeometryInputTarget } from "../types/geometry";
import { selectedCollectionPointTarget } from "../model/pointAnchorsRuntime";
import { resolveGeometryCollectionMemberForNode } from "./scalarProgramEvaluation";
import { generatedOrdinalScope } from "./generatedOrdinalRows";
import type { EvaluationResult, ForGroupGeneratedRow } from "./evaluationTypes";
import type { NativeScheduleReceipt } from "../node/nativeScheduleReceipt";
import type { nativeFrameLedger } from "./nativeFrameLedger";
import { evaluateTypedExpression, type ScalarEvaluationEnvironment } from "../scalars/expressionEvaluator";
import { equalFinite } from "./runtimePublicationEquality";

type GeometryCarryPlan=NonNullable<BindingVersionGraph["immutableForGroups"]> extends ReadonlyMap<string,infer Plan>?Plan:never;
type GeometryCarry=NonNullable<GeometryCarryPlan["geometryCarries"]>[number];
type TargetPlan=GeometryCarry["nextTarget"];
type LeafTarget=Exclude<TargetPlan,{kind:"if"|"match"}>;
type FrameLedger=NonNullable<ReturnType<typeof nativeFrameLedger>>;
type Invocation=NonNullable<ReturnType<FrameLedger["byId"]["get"]>>;
type CarryFact={geometryType:string;available:boolean};
type CollectionCarry=NonNullable<GeometryCarryPlan["geometryCollectionCarries"]>[number];
type CollectionSnapshot={
  epoch:number;
  source:CollectionCarry["initializer"];
  receipt:unknown;
  environment:ScalarEvaluationEnvironment;
  framePath:ForGroupGeneratedRow["occurrencePath"];
};
const record=(value:unknown):Record<string,unknown>|undefined=>
  value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:undefined;
const collectionMemberIdentity=(member:GeometryInputTarget)=>{
  if(member.kind==="coordinate")return {kind:"coordinate",anchor:member.anchor};
  if(member.kind==="drawable")return {kind:"drawable",elementId:member.elementId,geometryType:member.geometryType,pointKey:member.pointKey??null,stagePath:member.stagePath??null};
  if(member.kind==="geometryValue")return {kind:"geometryValue",occurrence:member.occurrence,geometryType:member.geometryType,pointKey:member.pointKey??null,stagePath:member.stagePath??null};
  return undefined;
};
type CollectionSelection=GeometryInputTarget|"unsupported"|"mismatch"|undefined;

const memberTarget=(value:unknown)=>{
  if(!value||typeof value!=="object"||!("kind" in value))return null;
  return ["drawable","geometryValue","geometryValueMap","coordinate"].includes(String(value.kind))?value:null;
};
const pathPrefix=(prefix:ForGroupGeneratedRow["occurrencePath"],path:ForGroupGeneratedRow["occurrencePath"])=>
  prefix.length<=path.length&&equalFinite(prefix,path.slice(0,prefix.length));

/** Exact geometry-carry source identity, independent of either coordinate
 * equality or the carry's self-reported target. Generated occurrence selection
 * uses only preceding, compiler-validated admissions. All next targets read
 * the same prior carry map before committing together. */
export const nativeGeometryCarryCensus=(input:EvaluateDocumentInput,receipt:NativeScheduleReceipt,ledger:FrameLedger,
  rows:readonly ForGroupGeneratedRow[],native:EvaluationResult,environment:ScalarEvaluationEnvironment)=>{
  const plans=new Map((input.bindingVersions?.immutableForGroups??[]).map(plan=>[plan.ownerStatementId,plan]));
  const rowsById=new Map(rows.map(row=>[row.generatedElementId,row]));
  const templates=new Set(rows.map(row=>row.templateElementId));
  const admitted=new Map<string,ForGroupGeneratedRow[]>();
  const live=new Map<string,boolean>();
  const carries=new Map<string,CarryFact>();
  const hasCollectionTarget=(value:unknown):boolean=>{
    const plan=record(value);if(!plan)return false;
    return plan.kind==="geometryCollectionIndex"||
      (plan.kind==="if"&&(hasCollectionTarget(plan.thenTarget)||hasCollectionTarget(plan.elseTarget)))||
      (plan.kind==="match"&&Array.isArray(plan.arms)&&plan.arms.some(arm=>hasCollectionTarget(record(arm)?.target)));
  };
  const needsCollectionProof=(input.bindingVersions?.immutableForGroups??[]).some(plan=>
    (plan.geometryCarries??[]).some(carry=>hasCollectionTarget(carry.initializerTarget)||hasCollectionTarget(carry.nextTarget)));
  const collectionNodes=new Map<string,GeometryInputCollectionNode>((needsCollectionProof?input.geometryCollectionNodes??[]:[]).flatMap(entry=>
    "value" in entry?[[entry.collectionValueId,entry.value] as const]:[]));
  const snapshots=new Map<string,CollectionSnapshot[]>();
  const verifiedCapturedSelections=new WeakMap<CollectionSnapshot,Map<number,CollectionSelection>>();
  const rowEpochs=new Map<string,number>();
  const sourceElements=new Map((needsCollectionProof?input.elements:[]).map(element=>[element.id,element]));
  const lazyPrograms=new Map((needsCollectionProof?input.geometryValueProgram??[]:[]).filter(entry=>entry.lazy).map(entry=>[geometryValueOccurrenceKey(entry.occurrence),entry]));
  const snapshotAt=(id:string,epoch:number):CollectionSnapshot|undefined=>{
    const values=snapshots.get(id);if(!values)return undefined;
    let low=0,high=values.length;
    while(low<high){const mid=(low+high)>>>1;if(values[mid]!.epoch<epoch)low=mid+1;else high=mid;}
    return values[low-1];
  };
  const remapDrawable=(target:GeometryInputTarget,framePath:ForGroupGeneratedRow["occurrencePath"],epoch:number):GeometryInputTarget|"unsupported"=>{
    if(target.kind!=="drawable"||!templates.has(target.elementId))return target;
    const candidates=(admitted.get(target.elementId)??[]).filter(row=>(rowEpochs.get(row.generatedElementId)??Infinity)<epoch&&pathPrefix(row.occurrencePath,framePath));
    if(candidates.length!==1)return "unsupported";
    return {...target,elementId:candidates[0]!.generatedElementId};
  };
  const concretizeMember=(target:GeometryInputTarget,env:ScalarEvaluationEnvironment,
    framePath:ForGroupGeneratedRow["occurrencePath"],epoch:number):CollectionSelection=>{
    if(target.kind!=="forGroupOccurrence")return remapDrawable(target,framePath,epoch);
    const candidates=(admitted.get(target.templateElementId)??[]).filter(row=>(rowEpochs.get(row.generatedElementId)??Infinity)<epoch);
    let row:ForGroupGeneratedRow|undefined;
    if(target.index===null){
      // Only a uniquely authenticated current frame is sufficient without
      // an explicit index; absence of a later row is not a count proof.
      const current=candidates.filter(row=>pathPrefix(row.occurrencePath,framePath));
      if(current.length===1)row=current[0];
    }else{
      const selected=evaluateTypedExpression(target.index,env);
      if(selected.status!=="ok"||selected.value.kind!=="number"||!Number.isSafeInteger(selected.value.value)||selected.value.value<0)return "unsupported";
      const frame=new Map<string,string>();
      let parent=sourceElements.get(target.templateElementId);
      const seen=new Set<string>();
      while(parent?.parentGroupId){
        if(seen.has(parent.parentGroupId))return "unsupported";
        seen.add(parent.parentGroupId);
        parent=sourceElements.get(parent.parentGroupId);
        if(parent?.type!=="moduleInstance")continue;
        const exact=(admitted.get(parent.id)??[]).filter(candidate=>(rowEpochs.get(candidate.generatedElementId)??Infinity)<epoch&&pathPrefix(candidate.occurrencePath,framePath));
        if(exact.length===1)frame.set(parent.id,exact[0]!.generatedElementId);
      }
      const scope=generatedOrdinalScope(target.templateElementId,(owner,runtime)=>{
        const entry=rowsById.get(runtime);
        return entry?.templateElementId===owner&&(rowEpochs.get(runtime)??Infinity)<epoch?entry:undefined;
      },sourceElements,frame);
      if(!scope)return "unsupported";
      const roster=scope.kind==="generated-module"?candidates.filter(candidate=>pathPrefix(scope.prefix,candidate.occurrencePath)):candidates;
      row=roster[selected.value.value];
    }
    if(!row)return "unsupported";
    return {kind:"drawable",elementId:row.generatedElementId,geometryType:target.geometryType,
      ...(target.pointKey?{pointKey:target.pointKey}:{}),...(target.stagePath?{stagePath:target.stagePath}:{})};
  };
  // Prove a captured collection member at its producer frame, not against
  // the most recent carry values. The version lookup is chronological and
  // selection touches only the requested member.
  const selectCollection=(source:CollectionCarry["initializer"],index:number,env:ScalarEvaluationEnvironment,
    epoch:number,framePath:ForGroupGeneratedRow["occurrencePath"],seen:ReadonlySet<string>=new Set()):CollectionSelection=>{
    if(source.kind==="value"){
      const id=source.valueId;
      const prior=snapshotAt(id,epoch);
      if(prior){
        const key=JSON.stringify([id,prior.epoch]);
        if(seen.has(key))return "unsupported";
        const cache=verifiedCapturedSelections.get(prior)??new Map<number,CollectionSelection>();
        if(cache.has(index))return cache.get(index);
        const verify=():CollectionSelection=>{
          const captured=selectCollection(prior.source,index,prior.environment,prior.epoch,prior.framePath,new Set([...seen,key]));
          if(captured===undefined||typeof captured==="string")return captured;
          let selected=concretizeMember(captured,prior.environment,prior.framePath,prior.epoch);
          if(!selected||typeof selected==="string")return selected;
          if(selected.kind==="geometryValue"&&!selected.pointKey&&!selected.stagePath?.some(stage=>stage!=="final")){
            const program=lazyPrograms.get(geometryValueOccurrenceKey(selected.occurrence));
            if(program?.construction.kind==="coordinate"){
              const x=evaluateTypedExpression(program.construction.x,prior.environment),y=evaluateTypedExpression(program.construction.y,prior.environment);
              if(x.status!=="ok"||x.value.kind!=="number"||y.status!=="ok"||y.value.kind!=="number")return "unsupported";
              selected={kind:"coordinate",anchor:{mode:"coordinate",x:x.value.value,y:y.value.value}};
            }else if(program?.construction.kind==="reference"){
              const reference=program.construction.target;
              if(reference.kind!=="forGroupOccurrence")return "unsupported";
              const concrete=concretizeMember({kind:"forGroupOccurrence",templateElementId:reference.templateElementId,
                geometryType:reference.geometryType,targetSourceOrder:reference.targetSourceOrder,index:reference.index,
                ...(reference.pointKey?{pointKey:reference.pointKey}:{}),...(reference.stagePath?{stagePath:reference.stagePath}:{})},prior.environment,prior.framePath,prior.epoch);
              if(!concrete||typeof concrete==="string")return concrete;
              selected=concrete;
            }
          }
          const identity=collectionMemberIdentity(selected);
          const capturedNode=record(prior.receipt);
          // The selected capture is independent of the receipt: require the
          // compiler-proven identity, then compare the exact captured slot.
          if(capturedNode?.kind!=="leaf"||!Array.isArray(capturedNode.members)||!identity)return "unsupported";
          if(!equalFinite(capturedNode.members[index],identity))return "mismatch";
          return selected;
        };
        const result=verify();cache.set(index,result);verifiedCapturedSelections.set(prior,cache);
        return result;
      }
      if(seen.has(id))return "unsupported";
      const node=collectionNodes.get(id);
      return node?selectCollection({kind:"node",node},index,env,epoch,framePath,new Set([...seen,id])):"unsupported";
    }
    const node=source.node;
    if(node.kind==="carryReference")return selectCollection({kind:"value",valueId:node.collectionValueId},index,env,epoch,framePath,seen);
    // Ordinary indexed resolution uses the same typed collection selector.
    // A reference into a separately captured collection must go through
    // the chronological path above; never expose its self-reported node.
    let unresolved=false;
    const selected=resolveGeometryCollectionMemberForNode(node,index,()=>env,{
      resolveSourceCollectionNode:id=>{
        if(snapshotAt(id,epoch)){unresolved=true;return undefined;}
        return collectionNodes.get(id);
      },
      materializeGeometryValueMap:member=>({kind:"geometryValue",occurrence:member.occurrence,geometryType:member.geometryType,
        ...(member.pointKey?{pointKey:member.pointKey}:{})})
    },seen);
    if(unresolved)return "unsupported";
    if(selected?.kind==="geometryValueMap")return {kind:"geometryValue",occurrence:selected.occurrence,geometryType:selected.geometryType,
      ...(selected.pointKey?{pointKey:selected.pointKey}:{})};
    return selected?concretizeMember(selected,env,framePath,epoch):undefined;
  };
  const constructions=new Map<ReturnType<typeof geometryValueOccurrenceKey>,{target:Extract<LeafTarget,{kind:"geometryValueConstruction"}>;frames:Set<string>;sourceOrder:number}>();
  const currentFrames=(invocation:Invocation,ordinal:number|null)=>{
    const path=invocation.enter.ancestorOccurrencePath;
    const frames:{invocation:Invocation;ordinal:number}[]=[];
    for(const [index,step] of path.entries()){
      const owner=[...ledger.byRuntime.values()].find(candidate=>candidate.enter.templateForGroupId===step.templateForGroupId&&
        equalFinite(candidate.enter.ancestorOccurrencePath,path.slice(0,index)));
      if(!owner)return undefined;
      frames.push({invocation:owner,ordinal:step.iterationIndex});
    }
    if(ordinal!==null)frames.push({invocation,ordinal});
    return frames;
  };
  const select=(plan:TargetPlan,env:ScalarEvaluationEnvironment):LeafTarget|undefined=>{
    if(plan.kind!=="if"&&plan.kind!=="match")return plan;
    const evaluation=evaluateTypedExpression(plan.kind==="if"?plan.condition:plan.scrutinee,env);
    if(evaluation.status!=="ok")return undefined;
    if(plan.kind==="if")return evaluation.value.kind==="boolean"?select(evaluation.value.value?plan.thenTarget:plan.elseTarget,env):undefined;
    const label=evaluation.value.kind==="choice"?evaluation.value.value:evaluation.value.kind==="none"?"none":"some";
    const arm=plan.arms.find(candidate=>candidate.label===label);
    return arm&&select(arm.target,env);
  };
  let epoch=0;
  for(const event of receipt.events){
    epoch++;
    if(event.kind==="generatedRow"){
      const row=rowsById.get(event.generatedElementId);
      if(!row)return "mismatch" as const;
      const existing=admitted.get(row.templateElementId)??[];
      existing.push(row);admitted.set(row.templateElementId,existing);if(needsCollectionProof)rowEpochs.set(row.generatedElementId,epoch);continue;
    }
    if(event.kind==="geometryValue"){
      const key=geometryValueOccurrenceKey(event.occurrence);
      if(event.phase==="retired")live.delete(key);else live.set(key,event.status==="value");
      continue;
    }
    if(event.kind!=="typedCarry"||event.carryType==="collection"||event.carryType==="geometryCollection"&&!needsCollectionProof)continue;
    const invocation=ledger.byId.get(event.invocationId),plan=plans.get(event.ownerStatementId);
    if(!invocation||!plan)return "mismatch" as const;
    const frames=currentFrames(invocation,event.ordinal);
    if(!frames)return "mismatch" as const;
    const facts=new Map<string,ScalarEvaluation>();
    for(const frame of frames){
      const bindings=ledger.frameBindings(frame.invocation.enter.runtimeForGroupId,frame.ordinal);
      if(!bindings)return "mismatch" as const;
      for(const [id,value] of bindings)facts.set(id,value);
    }
    const env={...environment,lookupBinding:(id:string)=>facts.get(id)??environment.lookupBinding(id)};
    const framePath=frames.map(frame=>({templateForGroupId:frame.invocation.enter.templateForGroupId,iterationIndex:frame.ordinal}));
    if(event.carryType==="geometryCollection"){
      const collectionCarries=new Map((plan.geometryCollectionCarries??[]).map(carry=>[carry.bindingId,carry]));
      for(const actual of event.values){
        const carry=collectionCarries.get(actual.bindingId);
        if(!carry||actual.valueId!==carry.collectionValueId)return "mismatch" as const;
        const source=event.phase==="seed"?carry.initializer:carry.next;
        const shape=record(source);
        if(!shape||!(shape.kind==="value"&&typeof shape.valueId==="string"||shape.kind==="node"&&record(shape.node)))return "mismatch" as const;
        const versions=snapshots.get(carry.collectionValueId)??[];
        versions.push({epoch,source:source as CollectionCarry["initializer"],receipt:actual.node,environment:env,framePath});
        snapshots.set(carry.collectionValueId,versions);
      }
      continue;
    }
    const pending=new Map<string,CarryFact>();
    for(const [index,carry] of (plan.geometryCarries??[]).entries()){
      const actual=event.values[index]!;
      let target:LeafTarget|undefined;
      try{target=select((event.phase==="seed"?carry.initializerTarget:carry.nextTarget) as TargetPlan,env);}
      catch{return "unsupported" as const;}
      if(!target)return "unsupported" as const;
      if(target.kind==="geometryValueConstruction"){
        if(event.ordinal===null)return "mismatch" as const;
        const key=geometryValueOccurrenceKey(target.occurrence);
        const row=constructions.get(key)??{target,frames:new Set<string>(),sourceOrder:carry.nextSourceOrder};
        const frame=JSON.stringify([event.invocationId,event.ordinal,key]);
        if(!equalFinite(row.target,target)||row.frames.has(frame))return "mismatch" as const;
        row.frames.add(frame);constructions.set(key,row);
      }
      const leaf=target.kind==="geometryValueConstruction"?
        {kind:"geometryValue" as const,statementId:target.sourceStatementId,occurrence:target.occurrence,geometryType:target.geometryType}:target;
      if(leaf.kind==="geometryCollectionIndex"){
        if(!leaf.index||leaf.geometryType==="point"&&leaf.pointKey!==undefined||leaf.geometryType!=="point"&&leaf.pointKey!=="start"&&leaf.pointKey!=="end"||
          leaf.stagePath!==undefined||leaf.statementId!==leaf.collectionValueId||leaf.statementIndex!==leaf.targetSourceOrder)return "mismatch" as const;
        const evaluated=evaluateTypedExpression(leaf.index,env);
        if(evaluated.status!=="ok"||evaluated.value.kind!=="number"||!Number.isSafeInteger(evaluated.value.value)||evaluated.value.value<0||
          leaf.collectionLength!==null&&evaluated.value.value>=leaf.collectionLength){
          if(!actual||actual.bindingId!==carry.bindingId||actual.target!==null||actual.status!=="unavailable")return "mismatch" as const;
          pending.set(carry.bindingId,{geometryType:"point",available:false});continue;
        }
        const selectedIndex=evaluated.value.value;
        const selected=selectCollection({kind:"value",valueId:leaf.collectionValueId},selectedIndex,env,epoch,framePath);
        if(typeof selected==="string")return selected;
        if(!selected)return "unsupported" as const;
        if(selected.kind==="forGroupOccurrence"||selected.kind==="geometryCarry")return "unsupported" as const;
        const projected=selectedCollectionPointTarget(selected,{kind:"collectionIndex",collectionValueId:leaf.collectionValueId,
          collectionLength:leaf.collectionLength,targetSourceOrder:leaf.targetSourceOrder,index:leaf.index,members:[],
          ...(leaf.pointKey==="start"||leaf.pointKey==="end"?{pointKey:leaf.pointKey}:{})});
        const member=projected&&collectionMemberIdentity(projected);
        if(!member)return "unsupported" as const;
        const expected={kind:"collectionIndex",collectionValueId:leaf.collectionValueId,index:selectedIndex,member};
        const available=projected.kind==="drawable"?(!projected.stagePath?.length||equalFinite(projected.stagePath,["final"])?native.computedGeometry.has(projected.elementId):
          equalFinite(projected.stagePath,["base"])?native.preMutationGeometry?.has(projected.elementId):
          native.transformationStageGeometry?.has(transformationStageKey(projected.elementId,undefined,projected.stagePath))):
          projected.kind==="geometryValue"?live.get(geometryValueOccurrenceKey(projected.occurrence))??native.computedGeometryValues?.has(geometryValueOccurrenceKey(projected.occurrence)):
          projected.kind==="coordinate"?true:undefined;
        if(!actual||actual.bindingId!==carry.bindingId||!equalFinite(actual.target,expected)||
          available!==undefined&&(actual.status==="value")!==available)return "mismatch" as const;
        pending.set(carry.bindingId,{geometryType:"point",available:actual.status==="value"});continue;
      }
      let statementId=leaf.statementId,binderId:string|null=null,binderTarget:unknown=null,occurrence:GeometryValueOccurrence|null=null;
      let available:boolean|undefined;
      if(leaf.kind==="geometryValue"){
        occurrence=leaf.occurrence;
        available=live.get(geometryValueOccurrenceKey(occurrence))??native.computedGeometryValues?.has(geometryValueOccurrenceKey(occurrence));
      }else if(leaf.kind==="geometryCarry"){
        binderId=leaf.bindingId;const prior=carries.get(binderId);available=prior?.available??false;
        if(prior?.available)binderTarget={kind:"geometryValue",occurrence:{sourceStatementId:binderId,instancePath:[]},
          geometryType:prior.geometryType,pointKey:null,stagePath:null};
      }else if(leaf.kind==="geometryValueForBinder"){
        binderId=leaf.binderId;
        const frame=[...frames].reverse().find(frame=>frame.invocation.enter.iterationBindingId===binderId);
        if(!frame)return "mismatch" as const;
        binderTarget=memberTarget(frame.invocation.enter.members[frame.ordinal]?.value);
        available=binderTarget!==null;
      }else{
        const templateId=leaf.kind==="forGroupOccurrence"?leaf.templateElementId:leaf.statementId;
        if(templates.has(templateId)||leaf.kind==="forGroupOccurrence"){
          const candidates=admitted.get(templateId)??[];
          let selected:ForGroupGeneratedRow|undefined;
          if(leaf.kind==="forGroupOccurrence"&&leaf.index){
            const evaluation=evaluateTypedExpression(leaf.index,env);
            if(evaluation.status!=="ok"||evaluation.value.kind!=="number"||!Number.isSafeInteger(evaluation.value.value)||evaluation.value.value<0)return "unsupported" as const;
            selected=candidates[evaluation.value.value];
          }else{
            const scoped=candidates.filter(row=>pathPrefix(row.occurrencePath,framePath));
            if(scoped.length===1)selected=scoped[0];
            else if(leaf.kind==="forGroupOccurrence"&&candidates.length===1)selected=candidates[0];
          }
          if(!selected)return "unsupported" as const;
          statementId=selected.generatedElementId;
        }
        available=native.computedGeometry.has(statementId);
      }
      const expected={statementId,geometryType:leaf.geometryType,pointKey:"pointKey" in leaf?leaf.pointKey??null:null,
        stagePath:"stagePath" in leaf?leaf.stagePath??null:null,occurrence,binderId,binderTarget};
      if(!actual||actual.bindingId!==carry.bindingId||!equalFinite(actual.target,expected)||
        available!==undefined&&(actual.status==="value")!==available)return "mismatch" as const;
      pending.set(carry.bindingId,{geometryType:leaf.geometryType,available:actual.status==="value"});
    }
    for(const [id,fact] of pending)carries.set(id,fact);
  }
  return {status:"matched" as const,constructions};
};
