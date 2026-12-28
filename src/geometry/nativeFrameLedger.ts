import {typedDependencyEndpointId,typedGeometryStageEndpointId,typedDependencyScalarControllerBranch,type BindingVersionGraph,type ScalarEvaluation} from "@nuinuicad/nui-language";
import {forGroupOwnedTemplateElements,forGroupGeneratedElementId} from "./forGroupExpansion";
import type {EvaluationResult} from "./evaluationTypes";
import type { EvaluateDocumentInput } from "./rustEvaluationInput";
import { parseNativeScheduleReceipt, type NativeScheduleEvent, type NativeScheduleReceipt } from "../node/nativeScheduleReceipt";
import {evaluateTypedExpression} from "../scalars/expressionEvaluator";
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
  generatedBinding?:(id:string)=>boolean,native?:EvaluationResult)=>{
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
  const latestVersionOrder=new Map<string,number>();
  const retainedVersionOrder=new Map<number,number>();
  let versionOrder=0,activeRetainedVersionOrder:number|undefined;
  const generatedRows:Extract<NativeScheduleEvent,{kind:"generatedRow"}>[]=[];
  const retainedAdmissions:Extract<NativeScheduleEvent,{kind:"retainedEventAdmit"}>[]=[];
  const retainedBegins=new Map<number,Extract<NativeScheduleEvent,{kind:"retainedEventBegin"}>>();
  const scopedProofs:Extract<NativeScheduleEvent,{kind:"scopedLoopCount"}>["proof"][]=[];
  const drawableOutcomes=new Map<string,Extract<NativeScheduleEvent,{kind:"generatedElementOutcome"}>>();


  const frameBindings=(runtimeId:string,ordinal:number,requested?:ReadonlySet<string>)=>{
    const invocation=byRuntime.get(runtimeId),frame=invocation?.frames.get(ordinal);
    if(!invocation||!frame)return undefined;
    const facts=new Map<string,ScalarEvaluation>();
    const set=(id:string,value:ScalarEvaluation)=>{if(!requested||requested.has(id))facts.set(id,value);};
    const member=invocation.enter.members[ordinal];
    if(!member)return undefined;
    if(member.value.kind==="ordinal")set(invocation.enter.iterationBindingId,{status:"ok",type:{kind:"number"},value:{kind:"number",value:member.variableValue}});
    else if(member.value.kind==="scalar")set(invocation.enter.iterationBindingId,member.value.evaluation);
    const seed=ordinal===0?invocation.seeds.get("scalar"):invocation.frames.get(ordinal-1)?.commits.get("scalar");
    if(seed?.kind==="scalarCarrySeed"||seed?.kind==="scalarCarryCommit")for(const row of seed.values)set(row.bindingId,row.evaluation);
    for(const row of frame.recordFields??[])set(row.bindingId,row.evaluation);
    for(const version of frame.versions.values())if(version.evaluation!==undefined)set(version.bindingId,version.evaluation);
    for(const [id,observations] of frame.locals){
      const last=observations.at(-1);
      if(last&&!last.transient)set(id,last.evaluation);
    }
    return facts;
  };
  const graphEdges=input.scalarExpressionPayload?.conditionalDependencyGraph?.edges??[];
  const edgesByEndpoint=new Map<string,(typeof graphEdges)[number][]>();
  const guardBindings=new Map<string,Set<string>>();
  if(hasRetained)for(const edge of graphEdges){
    const key=typedDependencyEndpointId(edge.from),list=edgesByEndpoint.get(key)??[];
    list.push(edge);edgesByEndpoint.set(key,list);
    for(const guard of edge.activation?.guards??[]){
      if(!guard.controllerExpression||guardBindings.has(guard.controllerId))continue;
      const bindings=new Set<string>(),pending:unknown[]=[guard.controllerExpression];
      while(pending.length){
        const value=pending.pop(),node=record(value);
        if(Array.isArray(value)){pending.push(...value);continue;}
        if(!node)continue;
        if(node.kind==="reference"&&typeof node.bindingId==="string")bindings.add(node.bindingId);
        pending.push(...Object.values(node).filter(value=>value&&typeof value==="object"));
      }
      guardBindings.set(guard.controllerId,bindings);
    }
  }
  const admissionFacts=new Map<number,Map<string,ScalarEvaluation>>();
  const admissionOrder=new Map<number,number>(),beginOrder=new Map<number,number>();
  let eventOrder=0;
  const framesByPath=new Map<string,{runtimeId:string;ordinal:number}>();
  const pathKey=(path:LoopEnter["ancestorOccurrencePath"])=>JSON.stringify(path.map(step=>[step.templateForGroupId,step.iterationIndex]));
  for(const event of receipt.events){
    eventOrder++;
    if(event.kind==="loopEnter"){
      if(byId.has(event.invocationId)||byRuntime.has(event.runtimeForGroupId))return undefined;
      const expectedBinder=owners.get(event.templateForGroupId)?.iterationBindingId??`binding:iteration:${event.templateForGroupId}`;
      if(event.iterationBindingId!==expectedBinder)return undefined;
      const invocation:Invocation={enter:event,frames:new Map(),seeds:new Map()};
      byId.set(event.invocationId,invocation);byRuntime.set(event.runtimeForGroupId,invocation);
      continue;
    }
    if(event.kind==="generatedRow"){generatedRows.push(event);continue;}
    if(event.kind==="retainedEventAdmit"){
      retainedAdmissions.push(event);
      if(event.endpoint.kind==="bindingVersion")retainedVersionOrder.set(event.tokenId,versionOrder++);
      admissionOrder.set(event.tokenId,eventOrder);
      const enter=byId.get(event.invocationId)?.enter;
      if(!enter)return undefined;
      const path=[...enter.ancestorOccurrencePath,{templateForGroupId:enter.templateForGroupId,iterationIndex:event.ordinal}];
      const facts=new Map<string,ScalarEvaluation>();
      const requested=new Set(event.guardSelections.flatMap(guard=>[...(guardBindings.get(guard.controllerId)??[])]));
      for(let depth=1;requested.size&&depth<=path.length;depth++){
        const owner=framesByPath.get(pathKey(path.slice(0,depth)));
        const values=owner&&frameBindings(owner.runtimeId,owner.ordinal,requested);
        if(!values)return undefined;
        for(const [id,value] of values)facts.set(id,value);
      }
      admissionFacts.set(event.tokenId,facts);
      continue;
    }
    if(event.kind==="retainedEventBegin"){beginOrder.set(event.tokenId,eventOrder);retainedBegins.set(event.tokenId,event);activeRetainedVersionOrder=retainedVersionOrder.get(event.tokenId);continue;}
    if(event.kind==="retainedEventEnd"){activeRetainedVersionOrder=undefined;continue;}
    if(event.kind==="scopedLoopCount"){scopedProofs.push(event.proof);continue;}
    if(event.kind==="generatedElementOutcome"){drawableOutcomes.set(event.runtimeElementId,event);continue;}

    if(event.kind==="loopExit"){
      if(!event.completed)return undefined;
      continue;
    }
    if(event.kind!=="recordFields"&&event.kind!=="frameEnter"&&event.kind!=="frameExit"&&event.kind!=="bindingVersion"&&event.kind!=="localScalar"&&
      event.kind!=="scalarCarrySeed"&&event.kind!=="scalarCarryCommit"&&event.kind!=="typedCarry")continue;
    const invocation=byId.get(event.invocationId);if(!invocation)return undefined;
    if(event.kind==="frameEnter"){
      if(invocation.frames.has(event.ordinal))return undefined;
      invocation.frames.set(event.ordinal,{ordinal:event.ordinal,versions:new Map(),locals:new Map(),commits:new Map()});
      if(hasRetained){
        const key=pathKey([...invocation.enter.ancestorOccurrencePath,{templateForGroupId:invocation.enter.templateForGroupId,iterationIndex:event.ordinal}]);
        if(framesByPath.has(key))return undefined;
        framesByPath.set(key,{runtimeId:invocation.enter.runtimeForGroupId,ordinal:event.ordinal});
      }
      continue;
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
      frame.versions.set(event.version.versionId,event.version);
      const order=activeRetainedVersionOrder??versionOrder++;
      if(order>=(latestVersionOrder.get(event.version.versionId)??-1)){
        latestVersionOrder.set(event.version.versionId,order);latestVersions.set(event.version.versionId,event.version);
      }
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
    const templatesByLoop=new Map<string,Set<string>>();
    const ownedBy=(loop:string)=>{
      let owned=templatesByLoop.get(loop);
      if(!owned){owned=new Set(forGroupOwnedTemplateElements(input.elements,loop).map(row=>row.id));templatesByLoop.set(loop,owned);}
      return owned;
    };
    for(const proof of scopedProofs){
      const scope=rows.get(proof.scope),scopePath=scope&&pathFor(scope.invocationId,scope.ordinal);
      if(!scope||!scopePath||scope.templateElementId!==proof.scopeTemplate||
        generatedModuleOwner(proof.templateLoop)!==scope.templateElementId||elements.get(proof.templateLoop)?.type!=="forGroup"||
        !prefix(proof.occurrencePath,scopePath)||!equalFinite([...ownedBy(proof.templateLoop)].sort(),[...proof.ownedTemplates].sort())||
        proof.parentTemplateLoop!==null&&loopOwner(proof.templateLoop)!==proof.parentTemplateLoop)return undefined;
      if(proof.reason!=="prepared"){
        if(!native)return undefined;
        const exactError=native.errors.find(error=>error.elementId===proof.runtimeLoop&&error.generatedTemplateElementId===proof.templateLoop);
        if(proof.reason==="inactive"){
          if(!native.conditionInactiveElementIds?.has(proof.runtimeLoop))return undefined;
          let child=elements.get(proof.templateLoop),settledOpposite=false;
          const visited=new Set<string>();
          while(child?.parentGroupId&&!visited.has(child.parentGroupId)){
            const parent=elements.get(child.parentGroupId);
            if(!parent)break;
            visited.add(parent.id);
            if(parent.type==="conditionalGroup"){
              const owner=loopOwner(parent.id);
              let runtime=parent.id;
              if(owner){
                const depth=proof.occurrencePath.findIndex(step=>step.templateForGroupId===owner);
                if(depth<0)break;
                const frame=framesByPath.get(pathKey(proof.occurrencePath.slice(0,depth+1)));
                if(!frame)break;
                runtime=forGroupGeneratedElementId({forGroupId:frame.runtimeId,templateElementId:parent.id,iterationIndex:frame.ordinal});
              }
              const evaluation=native.conditionEvaluationTraces?.get(runtime)?.finalEvaluation;
              if(evaluation?.status==="ok"&&evaluation.value.kind==="boolean"&&
                 (evaluation.value.value?"then":"else")!==(child.conditionalBranch??"then")){settledOpposite=true;break;}
            }
            child=parent;
          }
          if(!settledOpposite)return undefined;
        }else if(!exactError)return undefined;
        else if(proof.reason==="invalidRange"){
          const loop=elements.get(proof.templateLoop);
          if(loop?.type!=="forGroup"||loop.iterationSourceValueId||
            !["の min は有限の値にしてください。","の max は有限の値にしてください。","の step は有限の値にしてください。",
            "の min は max 以下にしてください。","の step は0より大きい値にしてください。","の範囲は1000回以下にしてください。"].some(suffix=>exactError.message.endsWith(suffix)))return undefined;
        }
      }

    }
    // Actual retained endpoints must have an authored selected dependency
    // path to the original producer. Unknown conditional data edges are not
    // treated as selected; statement controllers themselves have required
    // graph dependencies.
    const verifiedRetained=new Map<string,Set<string>>();
    const retainedKey=(token:typeof retainedAdmissions[number])=>JSON.stringify([token.invocationId,token.ordinal,token.scope,token.targetTemplate,token.producer]);
    const reachabilityByToken=new Map<number,Set<string>|null>();
    let proofBudget=100_000;
    const reachable=(start:string,token:typeof retainedAdmissions[number])=>{
      if(reachabilityByToken.has(token.tokenId))return reachabilityByToken.get(token.tokenId);
      const facts=admissionFacts.get(token.tokenId);
      if(!facts)return undefined;
      const selections=new Map(token.guardSelections.map(guard=>[guard.controllerId,guard]));
      const validated=new Set<string>(),pending=[start],seen=new Set<string>();
      while(pending.length){
        const key=pending.pop()!;
        if(seen.has(key))continue;
        seen.add(key);
        for(const edge of edgesByEndpoint.get(key)??[]){
          if(--proofBudget<0)return undefined;
          if(edge.moduleCompletion||edge.temporalCarryDemand||edge.moduleConservativeSchedulingOwner)continue;
          if(edge.requiredness==="conditional"){
            const locals=new Map(facts);
            if(!edge.activation?.guards.length||!edge.activation.guards.every(guard=>{
              if(guard.staticSelection==="selected")return true;
              if(guard.staticSelection==="unselected")return false;
              const proof=selections.get(guard.controllerId);
              if(!proof||proof.branch!==guard.branch||!guard.controllerExpression||guard.controllerKind==="geometry-value-coalesce")return false;
              let evaluation:ScalarEvaluation;
              try{evaluation=evaluateTypedExpression(guard.controllerExpression,{lookupBinding:id=>{
                const value=locals.get(id);
                if(!value)throw new Error("Missing original frame guard slot");
                return value;
              }});}catch{return false;}
              if(!equalFinite(evaluation,proof.evaluation)||typedDependencyScalarControllerBranch(evaluation,[guard.branch])!==guard.branch)return false;
              validated.add(guard.controllerId);
              if(guard.branch==="match:some"&&guard.controllerBinderId&&evaluation.status==="ok"&&evaluation.type.kind==="optional"&&evaluation.value.kind!=="none")
                locals.set(guard.controllerBinderId,{status:"ok",type:evaluation.type.valueType as ScalarEvaluation["type"],value:evaluation.value});
              return true;
            }))continue;
          }
          pending.push(typedDependencyEndpointId(edge.to));
        }
      }
      const result=validated.size===selections.size?seen:null;
      reachabilityByToken.set(token.tokenId,result);return result;
    };
    const requiresProducer=(start:string,template:string,token:typeof retainedAdmissions[number])=>{
      const seen=reachable(start,token);
      if(!seen)return false;
      const predecessor=verifiedRetained.get(retainedKey(token));
      return seen.has(`element:${template}`)||seen.has(typedGeometryStageEndpointId(template,["final"]))||
        [...(predecessor??[])].some(key=>key!==start&&seen.has(key));
    };
    const priorAdmissionsByFrame=new Map<string,typeof retainedAdmissions>();
    for(const token of retainedAdmissions){
      const invocation=byId.get(token.invocationId),consumerPath=pathFor(token.invocationId,token.ordinal);
      if(!invocation?.frames.has(token.ordinal)||!consumerPath)return undefined;
      const begin=retainedBegins.get(token.tokenId);
      if(!begin)return undefined;
      const waitTokens=[token,...token.additionalWaits.map(wait=>({...token,...wait}))];
      const source=token.endpoint.kind==="bindingVersion"?`binding:${token.endpoint.bindingId}`:`element:${token.endpoint.templateElementId}`;
      const claimed=new Set(waitTokens.map(retainedKey));
      // A reachable predecessor retained in the exact same frame carries its
      // original pending root authority transitively. Dropping one of those
      // authorities from a multi-input consumer is not a valid proof.
      const frameKey=JSON.stringify([token.invocationId,token.ordinal]);
      const priorAdmissions=priorAdmissionsByFrame.get(frameKey)??[];
      for(const prior of priorAdmissions){
        if((beginOrder.get(prior.tokenId)??0)<(admissionOrder.get(token.tokenId)??0))continue;
        for(const wait of [prior,...prior.additionalWaits.map(item=>({...prior,...item}))]){
          const candidate={...token,scope:wait.scope,targetTemplate:wait.targetTemplate,producer:wait.producer};
          if(!claimed.has(retainedKey(candidate))&&requiresProducer(source,candidate.targetTemplate,candidate))return undefined;
        }
      }
      for(const wait of waitTokens){
        const scope=rows.get(wait.scope),producer=rows.get(wait.producer);
        const scopePath=scope&&pathFor(scope.invocationId,scope.ordinal),producerPath=producer&&pathFor(producer.invocationId,producer.ordinal);
        if(!scope||!producer||!scopePath||!producerPath||
          elements.get(scope.templateElementId)?.type!=="moduleInstance"||
          generatedModuleOwner(wait.targetTemplate)!==scope.templateElementId||
          producer.templateElementId!==wait.targetTemplate||!prefix(consumerPath,scopePath)||!prefix(producerPath,scopePath))return undefined;
        const ownerLoop=loopOwner(wait.targetTemplate),producerOrder=sourceOrders.get(wait.targetTemplate);
        if(producerOrder===undefined||producerOrder>=token.sourceOrder||!ownerLoop||byId.get(producer.invocationId)?.enter.templateForGroupId!==ownerLoop)return undefined;
        const producerOutcome=drawableOutcomes.get(wait.producer);
        if(producerOutcome?.outcome!=="computed"||producerOutcome.templateElementId!==wait.targetTemplate||
           !requiresProducer(source,wait.targetTemplate,wait))return undefined;
      }
      if(token.endpoint.kind==="bindingVersion"){
        const version=versionRows.get(token.endpoint.versionId);
        const owner=owners.get(invocation.enter.templateForGroupId);
        if(!version||version.bindingId!==token.endpoint.bindingId||version.sourceOrder!==token.sourceOrder||!owner||
          !versionsByOwner.get(owner.ownerStatementId)?.has(token.endpoint.versionId))return undefined;
        const outcome=invocation.frames.get(token.ordinal)?.versions.get(token.endpoint.versionId);
        if(!outcome||[begin.receipt,...begin.additionalReceipts].some(receipt=>receipt.count!==1)&&outcome.status==="executed")return undefined;

      }else{
        const endpoint=token.endpoint;
        const row=rows.get(endpoint.runtimeElementId);
        const template=elements.get(endpoint.templateElementId);
        const outcome=drawableOutcomes.get(endpoint.runtimeElementId);
        if(!template||!ownedBy(invocation.enter.templateForGroupId).has(template.id)||
          endpoint.runtimeElementId!==forGroupGeneratedElementId({forGroupId:invocation.enter.runtimeForGroupId,templateElementId:template.id,iterationIndex:token.ordinal})||
          sourceOrders.get(template.id)!==token.sourceOrder||(!row&&template.type!=="conditionalGroup")||
          row&&(row.templateElementId!==template.id||row.invocationId!==token.invocationId||row.ordinal!==token.ordinal)||
          !outcome||outcome.templateElementId!==template.id||outcome.invocationId!==token.invocationId||outcome.ordinal!==token.ordinal||!native)return undefined;
        // Terminal element/control evidence must agree with real runtime
        // publication, not merely token Begin/End.
        switch(outcome.outcome){
          case "computed":if(!native.computedGeometry.has(endpoint.runtimeElementId))return undefined;break;
          case "condition":{
            const result=native.conditionEvaluationTraces?.get(endpoint.runtimeElementId)?.finalEvaluation;
            const branch=result?.status==="ok"&&result.value.kind==="boolean"?(result.value.value?"then":"else"):null;
            if(branch!==outcome.branch)return undefined;
            break;
          }
          case "inactive":if(!native.conditionInactiveElementIds?.has(endpoint.runtimeElementId))return undefined;break;
          case "failed":if(!native.errors.some(error=>error.elementId===endpoint.runtimeElementId))return undefined;break;
        }

      }
      for(const wait of waitTokens){
        const prior=verifiedRetained.get(retainedKey(wait))??new Set<string>();
        if(token.endpoint.kind==="bindingVersion"){
          prior.add(`binding:${token.endpoint.bindingId}`);
          prior.add(`version:${token.endpoint.versionId}`);
        }else{
          prior.add(`element:${token.endpoint.templateElementId}`);
          prior.add(typedGeometryStageEndpointId(token.endpoint.templateElementId,["final"]));
        }
        verifiedRetained.set(retainedKey(wait),prior);
      }
      priorAdmissions.push(token);priorAdmissionsByFrame.set(frameKey,priorAdmissions);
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
