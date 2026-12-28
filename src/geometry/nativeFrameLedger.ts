import type { BindingVersionGraph, ScalarEvaluation } from "@nuinuicad/nui-language";
import type { EvaluateDocumentInput } from "./rustEvaluationInput";
import { parseNativeScheduleReceipt, type NativeScheduleEvent, type NativeScheduleReceipt } from "../node/nativeScheduleReceipt";
import { equalFinite } from "./runtimePublicationEquality";

type LoopEnter = Extract<NativeScheduleEvent,{kind:"loopEnter"}>;
type Version = Extract<NativeScheduleEvent,{kind:"bindingVersion"}>;
type Local = Extract<NativeScheduleEvent,{kind:"localScalar"}>;
type Carry = Extract<NativeScheduleEvent,{kind:"scalarCarrySeed"|"scalarCarryCommit"|"typedCarry"}>;
type Frame = {
  readonly ordinal:number;
  readonly versions:Map<string,Version["version"]>;
  readonly locals:Map<string,Local["observation"][]>;
  readonly commits:Map<string,Carry>;
  recordFields?:Extract<NativeScheduleEvent,{kind:"recordFields"}>["values"];
};
type Invocation = {
  readonly enter:LoopEnter;
  readonly frames:Map<number,Frame>;
  readonly seeds:Map<string,Carry>;
};

const carryKind=(event:Carry)=>event.kind==="typedCarry"?event.carryType:"scalar";
const record=(value:unknown):Record<string,unknown>|undefined=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:undefined;
const carryIds=(event:Carry)=>event.values.map(value=>value.bindingId);

/** Compiler-owned frame slots, not a derivation from final publication keys.
 * A journal is merely the record of actual execution. This ledger checks
 * local-version and carry ownership. Caller-local sparse version presence
 * also requires the range census to verify the projected frame endpoints.
 * Final geometry, conditions and transitions are separate proof obligations. */
export const nativeFrameLedger=(input:EvaluateDocumentInput,receipt:NativeScheduleReceipt,graph?:BindingVersionGraph,
  generatedBinding?:(id:string)=>boolean)=>{
  if(receipt.status!=="complete")return undefined;
  const sparseCarryOwners=new Set(input.scalarExpressionPayload?.conditionalDependencyGraph?.moduleDemand?.carryPhases.map(phase=>phase.ownerElementId));
  const hasRetained=receipt.events.some(event=>event.kind==="retainedEventAdmit"||event.kind==="retainedEventBegin"||event.kind==="retainedEventEnd");
  if(hasRetained&&!parseNativeScheduleReceipt(receipt,sparseCarryOwners))return undefined;

  const owners=new Map((input.bindingVersions?.forGroupOwners??[]).map(owner=>[owner.elementId,owner]));
  const plans=new Map((input.bindingVersions?.immutableForGroups??[]).map(plan=>[plan.ownerStatementId,plan]));
  const localDeclarations=new Map((input.scalarProgram?.statements??[]).map(row=>[row.bindingId,row]));
  const versionRows=new Map<string,Record<string,unknown>>();
  const versionsByOwner=new Map<string,Map<string,Record<string,unknown>>>();
  for(const version of input.bindingVersions?.versions??[]){
    if(typeof version.versionId!=="string"||typeof version.bindingId!=="string"||versionRows.has(version.versionId))return undefined;
    versionRows.set(version.versionId,version);
    const chain=record(version.control)?.ownerChain;
    if(!Array.isArray(chain))return undefined;
    const owner=chain.map(record).filter(row=>row?.kind==="forGroup").at(-1)?.ownerStatementId;
    if(typeof owner!=="string")continue;
    const plan=plans.get(owner);
    if(plan?.carries.some(carry=>carry.bindingId===version.bindingId))continue;
    const rows=versionsByOwner.get(owner)??new Map();
    rows.set(version.versionId,version);versionsByOwner.set(owner,rows);
  }
  const byId=new Map<number,Invocation>(),byRuntime=new Map<string,Invocation>();
  const latestVersions=new Map<string,Version["version"]>();
  const generatedRows:Extract<NativeScheduleEvent,{kind:"generatedRow"}>[]=[];
  const retainedAdmissions:Extract<NativeScheduleEvent,{kind:"retainedEventAdmit"}>[]=[];
  const retainedBegins=new Map<number,Extract<NativeScheduleEvent,{kind:"retainedEventBegin"}>>();

  for(const event of receipt.events){
    if(event.kind==="loopEnter"){
      if(byId.has(event.invocationId)||byRuntime.has(event.runtimeForGroupId))return undefined;
      const expectedBinder=owners.get(event.templateForGroupId)?.iterationBindingId??`binding:iteration:${event.templateForGroupId}`;
      if(event.iterationBindingId!==expectedBinder)return undefined;
      const invocation:Invocation={enter:event,frames:new Map(),seeds:new Map()};
      byId.set(event.invocationId,invocation);byRuntime.set(event.runtimeForGroupId,invocation);
      continue;
    }
    if(event.kind==="generatedRow"){generatedRows.push(event);continue;}
    if(event.kind==="retainedEventAdmit"){retainedAdmissions.push(event);continue;}
    if(event.kind==="retainedEventBegin"){retainedBegins.set(event.tokenId,event);continue;}
    if(event.kind==="loopExit"){
      if(!event.completed)return undefined;
      continue;
    }
    if(event.kind!=="recordFields"&&event.kind!=="frameEnter"&&event.kind!=="frameExit"&&event.kind!=="bindingVersion"&&event.kind!=="localScalar"&&
      event.kind!=="scalarCarrySeed"&&event.kind!=="scalarCarryCommit"&&event.kind!=="typedCarry")continue;
    const invocation=byId.get(event.invocationId);if(!invocation)return undefined;
    if(event.kind==="frameEnter"){
      if(invocation.frames.has(event.ordinal))return undefined;
      invocation.frames.set(event.ordinal,{ordinal:event.ordinal,versions:new Map(),locals:new Map(),commits:new Map()});continue;
    }
    if(event.kind==="scalarCarrySeed"||event.kind==="typedCarry"&&event.phase==="seed"){
      const kind=carryKind(event);if(invocation.seeds.has(kind))return undefined;
      invocation.seeds.set(kind,event);continue;
    }
    const ordinal=event.ordinal;
    if(ordinal===null)return undefined;
    const frame=invocation.frames.get(ordinal);if(!frame)return undefined;
    if(event.kind==="recordFields"){
      if(frame.recordFields)return undefined;frame.recordFields=event.values;
    }else if(event.kind==="frameExit"){
      if(!event.completed)return undefined;
    }else if(event.kind==="bindingVersion"){
      const version=versionRows.get(event.version.versionId);
      if(!version||frame.versions.has(event.version.versionId)||
        version.statementId!==event.version.statementId||version.bindingId!==event.version.bindingId||
        (event.version.evaluation!==undefined&&!equalFinite(event.version.evaluation.type,version.declaredType)))return undefined;
      frame.versions.set(event.version.versionId,event.version);latestVersions.set(event.version.versionId,event.version);
    }else if(event.kind==="localScalar"){
      const row=localDeclarations.get(event.observation.bindingId);
      if(!row||row.iterationOwnerBindingId!==event.observation.ownerBindingId||row.sourceOrder!==event.observation.sourceOrder||
        !equalFinite(row.declaration.declaredType,event.observation.evaluation.type))return undefined;
      const values=frame.locals.get(row.bindingId)??[];
      if(values.some(value=>!value.transient))return undefined;
      values.push(event.observation);frame.locals.set(row.bindingId,values);
    }else{
      const kind=carryKind(event);if(frame.commits.has(kind))return undefined;
      frame.commits.set(kind,event);
    }
  }
  // Token shape validation did not establish compiler ownership. Reconcile
  // original event endpoint, source clock, full Module scope and producer
  // identity against actual invocation/row evidence before accepting it.
  if(hasRetained){
    const elements=new Map(input.elements.map(element=>[element.id,element]));
    const sourceOrders=new Map(input.sourceStatementIndices?.map(row=>[row.elementId,row.statementIndex])??[]);
    for(const row of input.bindingVersions?.elementSourceOrders??[])sourceOrders.set(row.elementId,row.sourceOrder);
    const rows=new Map(generatedRows.map(row=>[row.generatedElementId,row]));
    const pathFor=(invocationId:number,ordinal:number)=>{
      const enter=byId.get(invocationId)?.enter;
      return enter?[...enter.ancestorOccurrencePath,{templateForGroupId:enter.templateForGroupId,iterationIndex:ordinal}]:undefined;
    };
    const prefix=(path:NonNullable<ReturnType<typeof pathFor>>,head:NonNullable<ReturnType<typeof pathFor>>)=>
      head.every((step,index)=>step.templateForGroupId===path[index]?.templateForGroupId&&step.iterationIndex===path[index]?.iterationIndex);
    const generatedModuleOwner=(template:string)=>{
      let current=elements.get(template),nearest:string|undefined;
      const seen=new Set<string>();
      while(current?.parentGroupId&&!seen.has(current.parentGroupId)){
        const id=current.parentGroupId;
        seen.add(id);current=elements.get(id);
        if(current?.type==="moduleInstance"&&!nearest)nearest=id;
        if(current?.type==="forGroup"&&nearest)return nearest;
      }
      return undefined;
    };
    const loopOwner=(template:string)=>{
      let current=elements.get(template);
      const seen=new Set<string>();
      while(current?.parentGroupId&&!seen.has(current.parentGroupId)){
        const id=current.parentGroupId;seen.add(id);
        current=elements.get(id);
        if(current?.type==="forGroup")return id;
      }
      return undefined;
    };
    for(const token of retainedAdmissions){
      const invocation=byId.get(token.invocationId),scope=rows.get(token.scope),producer=rows.get(token.producer);
      const consumerPath=pathFor(token.invocationId,token.ordinal);
      const scopePath=scope&&pathFor(scope.invocationId,scope.ordinal),producerPath=producer&&pathFor(producer.invocationId,producer.ordinal);
      if(!invocation?.frames.has(token.ordinal)||!scope||!producer||!consumerPath||!scopePath||!producerPath||
        elements.get(scope.templateElementId)?.type!=="moduleInstance"||
        generatedModuleOwner(token.targetTemplate)!==scope.templateElementId||
        producer.templateElementId!==token.targetTemplate||!prefix(consumerPath,scopePath)||!prefix(producerPath,scopePath))return undefined;
      const begin=retainedBegins.get(token.tokenId),ownerLoop=loopOwner(token.targetTemplate);
      if(!begin||!ownerLoop||byId.get(producer.invocationId)?.enter.templateForGroupId!==ownerLoop)return undefined;
      if(begin.receipt.count!==null){
        // Runtime minting proves actual invocation completeness, not row
        // length. Correlate the claimed terminal cardinality to the actual
        // prepared loop receipts in this exact scope; inactive/invalid
        // invocations have no members to add.
        let preparedMembers=0;
        for(const row of byId.values())if(row.enter.templateForGroupId===ownerLoop&&prefix(row.enter.ancestorOccurrencePath,scopePath)){
          preparedMembers+=row.enter.members.length;
        }
        if(!Number.isSafeInteger(preparedMembers)||preparedMembers!==begin.receipt.count)return undefined;
      }

      if(token.endpoint.kind==="bindingVersion"){
        const version=versionRows.get(token.endpoint.versionId);
        const owner=owners.get(invocation.enter.templateForGroupId);
        if(!version||version.bindingId!==token.endpoint.bindingId||version.sourceOrder!==token.sourceOrder||!owner||
          !versionsByOwner.get(owner.ownerStatementId)?.has(token.endpoint.versionId))return undefined;
        const outcome=invocation.frames.get(token.ordinal)?.versions.get(token.endpoint.versionId);
        if(!outcome||begin.receipt.count!==1&&outcome.status==="executed")return undefined;

      }else{
        const row=rows.get(token.endpoint.runtimeElementId);
        if(!row||row.templateElementId!==token.endpoint.templateElementId||row.invocationId!==token.invocationId||
          row.ordinal!==token.ordinal||sourceOrders.get(row.templateElementId)!==token.sourceOrder)return undefined;
      }
    }
  }
  const generatedVersions=new Map<string,Map<string,string>>();
  for(const invocation of byId.values()){
    const template=input.elements.find(element=>element.id===invocation.enter.templateForGroupId);
    if(template?.type!=="forGroup")return undefined;
    const recordFields=new Map(template.iterationRecordProjection?.fields.map(field=>[field.bindingId,field.type]));
    const owner=owners.get(invocation.enter.templateForGroupId);
    const plan=owner&&plans.get(owner.ownerStatementId);
    const expectedVersions=owner?versionsByOwner.get(owner.ownerStatementId)??new Map():new Map();
    // Sparse caller-local slots are conditional on this iteration's demand.
    // Check ownership here and require exact membership during range expansion.
    const conditional=new Map<string,string>();
    for(const [id,row] of expectedVersions)if(generatedBinding?.(row.bindingId))conditional.set(id,row.bindingId);
    if(conditional.size)generatedVersions.set(invocation.enter.runtimeForGroupId,conditional);
    const expectedCarries=new Map<string,readonly {bindingId:string}[]>();
    if(plan?.carries.length)expectedCarries.set("scalar",plan.carries);
    if(plan?.geometryCarries?.length)expectedCarries.set("geometry",plan.geometryCarries);
    if(plan?.collectionCarries?.length)expectedCarries.set("collection",plan.collectionCarries);
    if(plan?.geometryCollectionCarries?.length)expectedCarries.set("geometryCollection",plan.geometryCollectionCarries);
    // Sparse scalar slots vary by temporal phase. Validate owner and type
    // here, then check exact seed/next membership after demand projection.
    const sparseScalar=sparseCarryOwners.has(template.id);
    if(sparseScalar)expectedCarries.delete("scalar");
    const carriesMatch=(actual:ReadonlyMap<string,Carry>,seed:boolean)=>{
      const scalar=sparseScalar&&actual.get("scalar");
      if(scalar){
        if(!owner||!plan||scalar.ownerStatementId!==owner.ownerStatementId||
          (scalar.kind!=="scalarCarrySeed"&&scalar.kind!=="scalarCarryCommit")||
          scalar.values.some(value=>!equalFinite(value.evaluation.type,plan.carries.find(c=>c.bindingId===value.bindingId)?.declaredType)))return false;
      }
      if(actual.size!==expectedCarries.size+(scalar?1:0))return false;
      for(const [kind,expected] of expectedCarries){
        const row=actual.get(kind);
        if(!owner||!row||row.ownerStatementId!==owner.ownerStatementId||!equalFinite(carryIds(row),expected.map(value=>value.bindingId)))return false;
        if(row.kind==="scalarCarrySeed"||row.kind==="scalarCarryCommit"){
          if(!plan||row.values.some((value,index)=>!equalFinite(value.evaluation.type,plan.carries[index]?.declaredType)))return false;
        }else{
          const collection=kind==="collection"?plan?.collectionCarries:kind==="geometryCollection"?plan?.geometryCollectionCarries:undefined;
          if(collection&&row.values.some((value,index)=>value.valueId!==collection[index]?.collectionValueId))return false;
          if(seed&&kind==="collection"&&row.values.some((value,index)=>value.selectedValueId!==plan?.collectionCarries?.[index]?.initializerValueId))return false;
        }
      }
      return true;
    };
    if(invocation.frames.size!==invocation.enter.members.length||!carriesMatch(invocation.seeds,true))return undefined;
    for(const [ordinal,frame] of invocation.frames){
      const fields=frame.recordFields??[];
      if(fields.length!==recordFields.size||fields.some(field=>!equalFinite(field.evaluation.type,recordFields.get(field.bindingId))))return undefined;
      if(ordinal>=invocation.enter.members.length||[...frame.versions.keys()].some(id=>!expectedVersions.has(id))||
        [...expectedVersions.keys()].some(id=>!conditional.has(id)&&!frame.versions.has(id))||
        !carriesMatch(frame.commits,false))return undefined;
    }
  }
  const frameBindings=(runtimeId:string,ordinal:number)=>{
    const invocation=byRuntime.get(runtimeId),frame=invocation?.frames.get(ordinal);
    if(!invocation||!frame)return undefined;
    const facts=new Map<string,ScalarEvaluation>();
    const member=invocation.enter.members[ordinal];
    if(!member)return undefined;
    if(member.value.kind==="ordinal")facts.set(invocation.enter.iterationBindingId,{status:"ok",type:{kind:"number"},value:{kind:"number",value:member.variableValue}});
    else if(member.value.kind==="scalar")facts.set(invocation.enter.iterationBindingId,member.value.evaluation);
    const seed=ordinal===0?invocation.seeds.get("scalar"):invocation.frames.get(ordinal-1)?.commits.get("scalar");
    if(seed?.kind==="scalarCarrySeed"||seed?.kind==="scalarCarryCommit")for(const row of seed.values)facts.set(row.bindingId,row.evaluation);
    for(const row of frame.recordFields??[])facts.set(row.bindingId,row.evaluation);
    for(const version of frame.versions.values())if(version.evaluation!==undefined)facts.set(version.bindingId,version.evaluation);
    for(const [id,observations] of frame.locals){
      const last=observations.at(-1);
      if(last&&!last.transient)facts.set(id,last.evaluation);
    }
    return facts;
  };
  const finalCarries=new Map<string,ScalarEvaluation>();
  // Rust's final public scalar binding table keeps the last completed
  // invocation of each compiler-owned carry, including nested carries.
  // The per-frame reader still resolves the enclosing occurrence separately.
  for(const invocation of byId.values()){
    // A sparse phase can leave individual slots unchanged. The last
    // committed value for each slot survives later omitted transitions.
    const publish=(carry:Carry|undefined)=>{
      if(carry?.kind==="scalarCarrySeed"||carry?.kind==="scalarCarryCommit")
        for(const row of carry.values)finalCarries.set(row.bindingId,row.evaluation);
    };
    const owner=owners.get(invocation.enter.templateForGroupId);
    // The scheduler seeds omitted sparse slots with an unavailable value.
    // Only an actual seed or commit can replace that sentinel.
    if(owner&&sparseCarryOwners.has(invocation.enter.templateForGroupId)){
      const plan=graph?.immutableForGroups?.get(owner.ownerStatementId);
      if(!plan)return undefined;
      for(const carry of plan.carries){
        finalCarries.set(carry.bindingId,{status:"error",type:carry.declaredType,
          issueCode:"evaluation-binding-unavailable",bindingId:carry.bindingId});
      }
    }
    publish(invocation.seeds.get("scalar"));
    for(const frame of invocation.frames.values())publish(frame.commits.get("scalar"));
  }
  return {byId,byRuntime,generatedVersions,latestVersions,frameBindings,finalCarries,generatedRows};
};
