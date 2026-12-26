import type {ScalarEvaluation} from "@nuinuicad/nui-language";
import type {EvaluateDocumentInput} from "./rustEvaluationInput";
import type {NativeScheduleReceipt} from "../node/nativeScheduleReceipt";
import type {nativeFrameLedger} from "./nativeFrameLedger";
import {createScalarProgramCollectionResolver,type ScalarProgramCollectionSnapshot} from "../scalars/declarationEvaluator";
import {materializeCollectionCarrySnapshot,resolveCollectionCarrySnapshot} from "../scalars/collectionCarrySnapshot";
import {evaluateTypedExpression,type ScalarEvaluationEnvironment} from "../scalars/expressionEvaluator";
import {equalFinite} from "./runtimePublicationEquality";

/** Exact compiler-selected immutable scalar collection descriptor capture.
 * Uses the same existing scalar-only snapshot resolver as the TS scheduler;
 * no geometry evaluation. Every commit observes the precommit snapshot. */
export const nativeScalarCollectionCaptures=(input:EvaluateDocumentInput,receipt:NativeScheduleReceipt,
  ledger:NonNullable<ReturnType<typeof nativeFrameLedger>>,environment:ScalarEvaluationEnvironment)=>{
  const collectionValuesById=new Map((input.bindingVersions?.collectionValues??input.scalarProgram?.collectionValues??[]).map(row=>[row.valueId,row]));
  const plans=new Map((input.bindingVersions?.immutableForGroups??[]).map(row=>[row.ownerStatementId,row]));
  const snapshots=new Map<string,ScalarProgramCollectionSnapshot>();
  const invocationSnapshots=new Map<string,ReadonlyMap<string,ScalarProgramCollectionSnapshot>>();
  const frameSnapshots=new Map<string,ReadonlyMap<string,ScalarProgramCollectionSnapshot>>();
  let activeFacts:ReadonlyMap<string,ScalarEvaluation>=new Map();
  const collectionResolver=createScalarProgramCollectionResolver({collectionValues:[...collectionValuesById.values()]},id=>activeFacts.get(id)??environment.lookupBinding(id),
    environment.lookupGeometryProperty,environment.lookupGeometryTarget,environment.lookupCollectionLength?(id)=>environment.lookupCollectionLength!(id):undefined,
    (id,order,captured)=>resolveCollectionCarrySnapshot(id,order,captured??snapshots,new Map(),captured));
  const factsFor=(invocationId:number,ordinal:number)=>{
    const invocation=ledger.byId.get(invocationId);
    if(!invocation)return undefined;
    const facts=new Map<string,ScalarEvaluation>();
    for(const [depth,step] of invocation.enter.ancestorOccurrencePath.entries()){
      const owner=[...ledger.byId.values()].find(candidate=>candidate.enter.templateForGroupId===step.templateForGroupId&&
        equalFinite(candidate.enter.ancestorOccurrencePath,invocation.enter.ancestorOccurrencePath.slice(0,depth)));
      const values=owner&&ledger.frameBindings(owner.enter.runtimeForGroupId,step.iterationIndex);
      if(!values)return undefined;
      for(const [key,value] of values)facts.set(key,value);
    }
    const local=ledger.frameBindings(invocation.enter.runtimeForGroupId,ordinal);
    if(!local)return undefined;
    for(const [key,value] of local)facts.set(key,value);
    return facts;
  };
  for(const event of receipt.events){
    if(event.kind==="loopEnter"){
      invocationSnapshots.set(event.runtimeForGroupId,new Map(snapshots));continue;
    }
    if(event.kind==="frameEnter"){
      const invocation=ledger.byId.get(event.invocationId);
      if(!invocation)return {status:"mismatch" as const};
      frameSnapshots.set(JSON.stringify([invocation.enter.runtimeForGroupId,event.ordinal]),new Map(snapshots));continue;
    }
    if(event.kind!=="typedCarry"||event.carryType!=="collection")continue;
    const plan=plans.get(event.ownerStatementId);
    if(!plan)return {status:"mismatch" as const};
    const facts=event.ordinal===null?new Map<string,ScalarEvaluation>():factsFor(event.invocationId,event.ordinal);
    if(!facts)return {status:"mismatch" as const};
    activeFacts=facts;
    const prior=new Map(snapshots),next=new Map<string,ScalarProgramCollectionSnapshot>();
    for(const [index,carry] of (plan.collectionCarries??[]).entries()){
      const expected=event.phase==="seed"?{valueId:carry.initializerValueId,localBindings:new Map<string,ScalarEvaluation>()}:
        materializeCollectionCarrySnapshot(carry.nextValueId,prior,facts,{
          collectionValuesById,collectionResolver,resolveCurrent:id=>facts.get(id)??environment.lookupBinding(id),
          evaluateTypedExpression,bindingIsPending:id=>environment.lookupBinding(id).status==="error"
        });
      if(!expected||expected.error)return {status:"unsupported" as const};
      const actual=event.values[index];
      if(!actual||actual.bindingId!==carry.bindingId||actual.valueId!==carry.collectionValueId||
        actual.status!=="value"||actual.selectedValueId!==expected.valueId||
        !equalFinite(new Map(actual.localBindings?.map(row=>[row.bindingId,row.evaluation])),expected.localBindings))return {status:"mismatch" as const};
      next.set(carry.collectionValueId,expected);
    }
    for(const [id,value] of next)snapshots.set(id,value);
  }
  activeFacts=new Map();
  return {status:"matched" as const,collectionResolver,invocationSnapshots,frameSnapshots,finalSnapshots:snapshots};
};
