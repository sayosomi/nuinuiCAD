import { geometryValueOccurrenceKey, type BindingVersionGraph, type GeometryValueOccurrence, type ScalarEvaluation } from "@nuinuicad/nui-language";
import type { EvaluateDocumentInput } from "./rustEvaluationInput";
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
  for(const event of receipt.events){
    if(event.kind==="generatedRow"){
      const row=rowsById.get(event.generatedElementId);
      if(!row)return "mismatch" as const;
      const existing=admitted.get(row.templateElementId)??[];
      existing.push(row);admitted.set(row.templateElementId,existing);continue;
    }
    if(event.kind==="geometryValue"){
      const key=geometryValueOccurrenceKey(event.occurrence);
      if(event.phase==="retired")live.delete(key);else live.set(key,event.status==="value");
      continue;
    }
    if(event.kind!=="typedCarry"||event.carryType!=="geometry")continue;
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
      if(leaf.kind==="geometryCollectionIndex")return "unsupported" as const;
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
