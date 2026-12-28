import { ascendingRangeValues, parseScalarEvaluationJson, typedDependencyScalarControllerBranch, type DslNonArrayValueType, type GeometryValueOccurrence, type ScalarEvaluation } from "@nuinuicad/nui-language";
import type { ForGroupGeneratedOccurrenceStep } from "../geometry/evaluationTypes";
import {ScopedGeneratedExpectedCounts} from "../geometry/generatedOrdinalRows";
import { equalFinite, isRuntimePublicationData } from "../geometry/runtimePublicationEquality";

/** Auxiliary native request evidence, not a drawing publication. Keep it
 * separate from EvaluationPayload/runtimePublicationFields so ordinary
 * replay and operation retention compare only the actual published values.
 * RustEvaluationProcess verifies this envelope together with the raw payload.
 * A decoded journal alone is never compiler ownership or edit authority. */
type NativeIterationSource = {kind:"range";min:number;max:number;step:number} |
  {kind:"collection";valueId:string;elementValueType:DslNonArrayValueType};
type NativeMemberValue = {kind:"ordinal"|"explicitNone"|"unavailable"|"unsupportedTarget"} |
  {kind:"scalar";evaluation:ScalarEvaluation} |
  {kind:"coordinate";anchor:unknown} | {kind:"number";value:number} |
  {kind:"geometryValueMap";occurrence:GeometryValueOccurrence;binderId:string;geometryType:string;pointKey:string|null;source:NativeMemberValue} |
  {kind:"drawable";elementId:string;geometryType:string;pointKey:string|null;stagePath:string[]|null} |
  {kind:"geometryValue";occurrence:GeometryValueOccurrence;geometryType:string;pointKey:string|null;stagePath:string[]|null};
type LoopEnter = {kind:"loopEnter";invocationId:number;templateForGroupId:string;runtimeForGroupId:string;
  ancestorOccurrencePath:ForGroupGeneratedOccurrenceStep[];iterationBindingId:string;source:NativeIterationSource;
  members:{ordinal:number;variableValue:number;value:NativeMemberValue}[];
  selectedRecordSource?:{literalValueId:string;memberValueIds:string[]}};
type LoopExit = {kind:"loopExit";invocationId:number;completed:boolean};
type FrameEnter={kind:"frameEnter";invocationId:number;ordinal:number};
type FrameExit={kind:"frameExit";invocationId:number;ordinal:number;completed:boolean};
type Version={kind:"bindingVersion";invocationId:number;ordinal:number;version:{versionId:string;statementId:string;bindingId:string;status:"executed"|"poisoned"|"inactive-control"|"skipped-control";evaluation?:ScalarEvaluation}};
export type ScopedLoopCountProof={scope:string;scopeTemplate:string;templateLoop:string;runtimeLoop:string;
  parentTemplateLoop:string|null;parentRuntimeLoop:string|null;parentOrdinal:number|null;
  count:number|null;reason:"prepared"|"inactive"|"invalidRange"|"failed";ownedTemplates:string[];occurrencePath:ForGroupGeneratedOccurrenceStep[]};
type ScopedLoopCount={kind:"scopedLoopCount";proof:ScopedLoopCountProof};
type GeneratedElementOutcome={kind:"generatedElementOutcome";invocationId:number;ordinal:number;runtimeElementId:string;templateElementId:string;
  outcome:"computed"|"condition"|"failed"|"inactive";branch:"then"|"else"|null};

type RetainedEndpoint={kind:"bindingVersion";versionId:string;bindingId:string} |
  {kind:"element";templateElementId:string;runtimeElementId:string};
type RetainedEventAdmit={kind:"retainedEventAdmit";tokenId:number;invocationId:number;ordinal:number;
  endpoint:RetainedEndpoint;sourceOrder:number;scope:string;targetTemplate:string;producer:string;guardSelections:{controllerId:string;branch:string;evaluation:ScalarEvaluation}[];additionalWaits:{scope:string;targetTemplate:string;producer:string}[]};
type TerminalCount={scope:string;template:string;count:number|null};
type RetainedEventBegin={kind:"retainedEventBegin";tokenId:number;receipt:TerminalCount;additionalReceipts:TerminalCount[]};
type RetainedEventEnd={kind:"retainedEventEnd";tokenId:number;completed:boolean};
type ScalarCarrySeed={kind:"scalarCarrySeed";invocationId:number;ownerStatementId:string;values:{bindingId:string;evaluation:ScalarEvaluation}[]};
type ScalarCarryCommit={kind:"scalarCarryCommit";invocationId:number;ordinal:number;ownerStatementId:string;values:{bindingId:string;evaluation:ScalarEvaluation}[]};
type GeometryValue={kind:"geometryValue";invocationId:number|null;ordinal:number|null;occurrence:GeometryValueOccurrence;declaredInterfaceType:string;phase:"evaluated"|"probe"|"retired";path:string[];status:"value"|"none"|"error"|"unavailable"};
type GeometryControl={kind:"geometryControl";invocationId:number|null;ordinal:number|null;occurrence:GeometryValueOccurrence;path:string[];selection:string};
type Transformation={kind:"transformation";invocationId:number|null;ordinal:number|null;recipeId:string;status:"executed"|"skipped"|"failed"|"prefix";targets:{ownerId:string;runtimeOwnerId:string;stagePath:string[];endpointKey:string|null}[];checkpoints:string[]};
type LocalScalar={kind:"localScalar";invocationId:number;ordinal:number;observation:{bindingId:string;ownerBindingId:string;sourceOrder:number;evaluation:ScalarEvaluation;transient:boolean}};
type TypedCarryValue={bindingId:string;status:"value"|"unavailable";valueId?:string;selectedValueId?:string|null;localBindings?:{bindingId:string;evaluation:ScalarEvaluation}[];target?:unknown;node?:unknown};
type TypedCarry={kind:"typedCarry";invocationId:number;ordinal:number|null;ownerStatementId:string;phase:"seed"|"commit";carryType:"geometry"|"collection"|"geometryCollection";values:TypedCarryValue[]};
type GeneratedRow={kind:"generatedRow";invocationId:number;ordinal:number;generatedElementId:string;templateElementId:string};
type RecordFields={kind:"recordFields";invocationId:number;ordinal:number;values:{bindingId:string;evaluation:ScalarEvaluation}[]};
export type NativeDemandFact={kind:"moduleDemand";owner:string|null;ordinal:number|null;key:string;selection:string};
export type NativeScheduleEvent = GeneratedElementOutcome|ScopedLoopCount|RetainedEventAdmit|RetainedEventBegin|RetainedEventEnd|NativeDemandFact|RecordFields|GeneratedRow| GeometryValue|GeometryControl|Transformation|LocalScalar|TypedCarry| LoopEnter|LoopExit|FrameEnter|FrameExit|Version|ScalarCarrySeed|ScalarCarryCommit;
export type NativeScheduleReceipt = {schemaVersion:1;status:"complete"|"overflow"|"incomplete";
  coverage:["loopInvocation","iterationFrame","scalarVersion","scalarCarry","geometryValue","geometryControl","transformation","localScalar","typedCarry","generatedRow","recordFields","moduleDemand"];events:NativeScheduleEvent[]};

const record=(value:unknown):Record<string,unknown>|undefined=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:undefined;
const keys=(row:Record<string,unknown>,required:readonly string[],optional:readonly string[]=[])=>
  required.every(key=>Object.hasOwn(row,key))&&Object.keys(row).every(key=>required.includes(key)||optional.includes(key));
const id=(value:unknown):value is string=>typeof value==="string"&&value.length>0;
const index=(value:unknown):value is number=>typeof value==="number"&&Number.isSafeInteger(value)&&value>=0;
const oneOf=(value:unknown,allowed:readonly string[]):value is string=>typeof value==="string"&&allowed.includes(value);
const finite=(value:unknown):value is number=>typeof value==="number"&&Number.isFinite(value);
const path=(value:unknown)=>Array.isArray(value)&&value.every(id);
const interfaceType=(value:unknown)=>value==="point"||value==="line"||value==="path";
const valueType=(value:unknown,optional=true,array=true):boolean=>{
  const row=record(value);if(!row)return false;
  if(interfaceType(row.kind)||row.kind==="number"||row.kind==="boolean"||row.kind==="string")return keys(row,["kind"]);
  if(row.kind==="choice")return keys(row,["kind","options"])&&path(row.options)&&new Set(row.options as string[]).size===(row.options as string[]).length;
  if(row.kind==="record")return keys(row,["kind","name"],["identity"])&&id(row.name)&&(row.identity===undefined||id(row.identity));
  if(row.kind==="optional")return optional&&keys(row,["kind","valueType"])&&valueType(row.valueType,false,array);
  if(row.kind==="array")return array&&keys(row,["kind","elementType"])&&valueType(row.elementType,true,false);
  return false;
};
const occurrence=(value:unknown)=>{
  const row=record(value);return !!row&&keys(row,["sourceStatementId","instancePath"],["mappedMemberIndex","runtimeGeneration"])&&
    id(row.sourceStatementId)&&path(row.instancePath)&&(row.mappedMemberIndex===undefined||index(row.mappedMemberIndex))&&
    (row.runtimeGeneration===undefined||index(row.runtimeGeneration));
};
const scalarEvaluation=(value:unknown)=>{try{parseScalarEvaluationJson(value);return true;}catch{return false;}};
const carryValues=(value:unknown)=>{
  if(!Array.isArray(value)||!value.length)return false;
  const ids=new Set<string>();
  return value.every(item=>{const row=record(item);if(!row||!keys(row,["bindingId","evaluation"])||!id(row.bindingId)||
    ids.has(row.bindingId)||!scalarEvaluation(row.evaluation))return false;ids.add(row.bindingId);return true;});
};
const numericValue=(value:unknown):boolean=>{
  if(finite(value))return true;
  const expression=record(value);return !!expression&&keys(expression,["kind","expression"],["resolvedReferences"])&&
    expression.kind==="expression"&&id(expression.expression)&&(expression.resolvedReferences===undefined||
      Array.isArray(expression.resolvedReferences)&&expression.resolvedReferences.every(reference=>{
        const r=record(reference);return !!r&&keys(r,["elementId","stagePath"],["property"])&&id(r.elementId)&&path(r.stagePath)&&
          (r.property===undefined||id(r.property));
      }));
};
const coordinateAnchor=(value:unknown):boolean=>{
  const anchor=record(value);return !!anchor&&keys(anchor,["mode","x","y"])&&anchor.mode==="coordinate"&&numericValue(anchor.x)&&numericValue(anchor.y);
};
const memberValue=(value:unknown,depth=0):boolean=>{
  if(depth>64)return false;
  const row=record(value);if(!row)return false;
  if(row.kind==="scalar"){
    if(!keys(row,["kind","evaluation"]))return false;
    try{parseScalarEvaluationJson(row.evaluation);return true;}catch{return false;}
  }
  if(row.kind==="number")return keys(row,["kind","value"])&&finite(row.value);
  if(row.kind==="coordinate")return keys(row,["kind","anchor"])&&coordinateAnchor(row.anchor);
  if(row.kind==="geometryValueMap")return keys(row,["kind","occurrence","binderId","geometryType","pointKey","source"])&&
    occurrence(row.occurrence)&&id(row.binderId)&&interfaceType(row.geometryType)&&(row.pointKey===null||id(row.pointKey))&&memberValue(row.source,depth+1);
  if(row.kind==="drawable"||row.kind==="geometryValue"){
    const owner=row.kind==="drawable"?"elementId":"occurrence";
    return keys(row,["kind",owner,"geometryType","pointKey","stagePath"])&&
      (owner==="elementId"?id(row.elementId):occurrence(row.occurrence))&&interfaceType(row.geometryType)&&
      (row.pointKey===null||id(row.pointKey))&&(row.stagePath===null||path(row.stagePath));
  }
  return oneOf(row.kind,["ordinal","explicitNone","unavailable","unsupportedTarget"])&&keys(row,["kind"]);
};
const targetReceipt=(value:unknown)=>{
  const t=record(value);
  if(t?.kind==="collectionIndex")return keys(t,["kind","collectionValueId","index","member"])&&
    id(t.collectionValueId)&&index(t.index)&&memberValue(t.member)&&
    (record(t.member)?.kind==="coordinate"||
      oneOf(record(t.member)?.kind,["drawable","geometryValue"])&&record(t.member)?.geometryType==="point");
  return !!t&&keys(t,["statementId","geometryType","pointKey","stagePath","occurrence","binderId","binderTarget"])&&
    id(t.statementId)&&interfaceType(t.geometryType)&&(t.pointKey===null||id(t.pointKey))&&(t.stagePath===null||path(t.stagePath))&&
    (t.occurrence===null||occurrence(t.occurrence))&&(t.binderId===null||id(t.binderId))&&(t.binderTarget===null||memberValue(t.binderTarget));
};
const collectionReceipt=(value:unknown,depth=0):boolean=>{
  if(depth>64)return false;
  const node=record(value);if(!node)return false;
  if(node.kind==="leaf")return keys(node,["kind","members"])&&Array.isArray(node.members)&&node.members.every(member=>memberValue(member));
  if(node.kind==="coalesce")return keys(node,["kind","left","right"])&&collectionReceipt(node.left,depth+1)&&collectionReceipt(node.right,depth+1);
  if(node.kind==="geometryValueMap"){
    if(!keys(node,["kind","sourceStatementId","instancePath","binderId","geometryType","runtimeGeneration","source"])||
      !id(node.sourceStatementId)||!path(node.instancePath)||!id(node.binderId)||!interfaceType(node.geometryType)||
      (node.runtimeGeneration!==null&&!index(node.runtimeGeneration)))return false;
    const source=record(node.source);if(!source)return false;
    if(source.kind==="scalar")return keys(source,["kind","valueId","members"])&&id(source.valueId)&&
      (source.members===null||Array.isArray(source.members)&&source.members.every(finite));
    if(source.kind==="value")return keys(source,["kind","valueId"])&&id(source.valueId);
    return collectionReceipt(source,depth+1);
  }
  return oneOf(node.kind,["none","unsupportedTarget"])&&keys(node,["kind"]);
};


/** Fail closed on malformed, duplicate, out-of-order or incompatible proof
 * evidence. An overflow/incomplete receipt is explicitly non-admissible for
 * operation proof, but its well-formed prefix remains observable. */
export const parseNativeScheduleReceipt=(value:unknown,sparseCarryOwners:ReadonlySet<string>=new Set()):NativeScheduleReceipt|undefined=>{
  if(!isRuntimePublicationData(value,false))return undefined;
  const root=record(value);if(!root||!keys(root,["schemaVersion","status","coverage","events"])||root.schemaVersion!==1||
    !oneOf(root.status,["complete","overflow","incomplete"])||!Array.isArray(root.events)||root.events.length>100_000)return undefined;
  const geometry=equalFinite(root.coverage,["loopInvocation","iterationFrame","scalarVersion","scalarCarry","geometryValue","geometryControl","transformation","localScalar","typedCarry","generatedRow","recordFields","moduleDemand"]);
  const frames=geometry;
  if(!frames)return undefined;
  type Open={enter:LoopEnter;next:number;active?:number;failed:boolean;seedOwner?:string;seedValues?:{bindingId:string;evaluation:ScalarEvaluation}[];committed:boolean;typedSeeds:Map<string,{owner:string;ids:string[]}>;typedCommits:Set<string>;versions:Set<string>};
  const stack:Open[]=[],seen=new Set<string>(),generatedRows=new Set<string>();let totalMembers=0;
  const demandKeys=new Set<string>();
  type Retained={admit:RetainedEventAdmit;versions:Set<string>;ancestorBinders:Set<string>;outcome?:boolean;count?:number|null};
  const retained=new Map<number,Retained>(),retainedEndpoints=new Set<string>();
  const scopedCounts=new ScopedGeneratedExpectedCounts(),scopedInvocations=new Set<string>();
  const publishedRows=new Map<string,{template:string;framePath:ForGroupGeneratedOccurrenceStep[]}>();
  const computedProducers=new Set<string>();
  const observedOutcomes=new Set<string>();

  let activeRetained:Retained|undefined,nextToken=0;

  for(const [eventIndex,event] of root.events.entries()){
    const row=record(event);if(!row)return undefined;
    if(row.kind==="moduleDemand"){
      if(activeRetained||retained.size||stack.length||!keys(row,["kind","owner","ordinal","key","selection"])||
        !id(row.key)||!id(row.selection)||(row.owner===null?row.ordinal!==null:
          !id(row.owner)||row.ordinal!==null&&!index(row.ordinal)))return undefined;
      if(row.key.startsWith("module-index:")&&(row.key==="module-index:"||!index(Number(row.selection))||
        String(Number(row.selection))!==row.selection))return undefined;
      const identity=JSON.stringify([row.owner,row.ordinal,row.key]);
      if(demandKeys.has(identity))return undefined;
      demandKeys.add(identity);continue;
    }
    if(demandKeys.size)return undefined;
    const open=stack.at(-1);
    if(row.kind==="scopedLoopCount"){
      const p=record(row.proof);
      if(activeRetained||!open||!keys(row,["kind","proof"])||!p||
        !keys(p,["scope","scopeTemplate","templateLoop","runtimeLoop","parentTemplateLoop","parentRuntimeLoop","parentOrdinal","count","reason","ownedTemplates","occurrencePath"])||
        !id(p.scope)||!id(p.scopeTemplate)||!id(p.templateLoop)||!id(p.runtimeLoop)||!path(p.ownedTemplates)||
        !oneOf(p.reason,["prepared","inactive","invalidRange","failed"])||
        (p.reason==="failed"?p.count!==null:!index(p.count))||
        (p.reason==="inactive"||p.reason==="invalidRange")&&p.count!==0||
        !Array.isArray(p.occurrencePath)||!(p.occurrencePath as unknown[]).every(value=>{
          const step=record(value);return !!step&&keys(step,["templateForGroupId","iterationIndex"])&&id(step.templateForGroupId)&&index(step.iterationIndex);
        }))return undefined;
      const owned=p.ownedTemplates as string[];
      if(new Set(owned).size!==owned.length)return undefined;
      const module=publishedRows.get(p.scope);
      const occurrencePath=p.occurrencePath as ForGroupGeneratedOccurrenceStep[];
      if(!module||module.template!==p.scopeTemplate||!module.framePath.every((step,index)=>
        step.templateForGroupId===occurrencePath[index]?.templateForGroupId&&step.iterationIndex===occurrencePath[index]?.iterationIndex))return undefined;
      const physicalParent=p.reason==="prepared"?stack.at(-2):open;
      if(!physicalParent||physicalParent.active===undefined||
        !equalFinite(occurrencePath,[...physicalParent.enter.ancestorOccurrencePath,{templateForGroupId:physicalParent.enter.templateForGroupId,iterationIndex:physicalParent.active}]))return undefined;
      if(p.reason==="prepared"&&(open.enter.templateForGroupId!==p.templateLoop||open.enter.runtimeForGroupId!==p.runtimeLoop||
        open.active!==undefined||open.next!==0||open.enter.members.length!==p.count||!equalFinite(open.enter.ancestorOccurrencePath,occurrencePath)))return undefined;
      if(p.runtimeLoop!==`${p.templateLoop}@${physicalParent.enter.runtimeForGroupId}:${physicalParent.active}`)return undefined;
      // A scope root starts directly in the Module owner's publication
      // frame; nested scopes prove their concrete parent invocation.
      const scopeRoot=equalFinite(module.framePath,occurrencePath);
      if(scopeRoot?(p.parentTemplateLoop!==null||p.parentRuntimeLoop!==null||p.parentOrdinal!==null):
        p.parentTemplateLoop!==physicalParent.enter.templateForGroupId||p.parentRuntimeLoop!==physicalParent.enter.runtimeForGroupId||p.parentOrdinal!==physicalParent.active)return undefined;
      const identity=JSON.stringify([p.scope,p.templateLoop,p.runtimeLoop]);
      if(scopedInvocations.has(identity))return undefined;
      scopedInvocations.add(identity);
      scopedCounts.record(p.scope,p.templateLoop,p.runtimeLoop,scopeRoot?undefined:p.parentTemplateLoop as string,
        p.count===null?"failed":p.count as number,owned,
        scopeRoot?undefined:{runtimeLoop:p.parentRuntimeLoop as string,ordinal:p.parentOrdinal as number});
      continue;
    }
    if(row.kind==="retainedEventAdmit"){
      const endpoint=record(row.endpoint);
      if(activeRetained||!open||open.active===undefined||row.invocationId!==open.enter.invocationId||row.ordinal!==open.active||
        !keys(row,["kind","tokenId","invocationId","ordinal","endpoint","sourceOrder","scope","targetTemplate","producer","guardSelections","additionalWaits"])||
        row.tokenId!==nextToken||!index(row.sourceOrder)||!id(row.scope)||!generatedRows.has(row.scope)||!id(row.targetTemplate)||!id(row.producer)||!generatedRows.has(row.producer)||!computedProducers.has(row.producer)||!endpoint)return undefined;
      const guardIds=new Set<string>();
      if(!Array.isArray(row.guardSelections)||row.guardSelections.some(value=>{const g=record(value);if(!g||!keys(g,["controllerId","branch","evaluation"])||!id(g.controllerId)||guardIds.has(g.controllerId)||!id(g.branch)||!scalarEvaluation(g.evaluation)||typedDependencyScalarControllerBranch(parseScalarEvaluationJson(g.evaluation),[g.branch])!==g.branch)return true;guardIds.add(g.controllerId);return false;}))return undefined;
      const waits=new Set<string>();
      const validWait=(wait:Record<string,unknown>)=>{
        if(!id(wait.scope)||!id(wait.targetTemplate)||!id(wait.producer)||!computedProducers.has(wait.producer))return false;
        const producer=publishedRows.get(wait.producer),scope=publishedRows.get(wait.scope),key=JSON.stringify([wait.scope,wait.targetTemplate]);
        if(waits.has(key)||!producer||producer.template!==wait.targetTemplate||!scope||
          !scope.framePath.every((step,index)=>step.templateForGroupId===producer.framePath[index]?.templateForGroupId&&step.iterationIndex===producer.framePath[index]?.iterationIndex)||
          !scopedCounts.hasOwner(wait.scope,wait.targetTemplate)||scopedCounts.receipt(wait.scope,wait.targetTemplate).kind!=="pending")return false;
        waits.add(key);return true;
      };
      if(!validWait(row)||!Array.isArray(row.additionalWaits)||row.additionalWaits.some(value=>{
        const wait=record(value);return !wait||!keys(wait,["scope","targetTemplate","producer"])||!validWait(wait);
      }))return undefined;
      let endpointKey:string;
      if(endpoint.kind==="bindingVersion"){
        if(!keys(endpoint,["kind","versionId","bindingId"])||!id(endpoint.versionId)||!id(endpoint.bindingId)||open.versions.has(endpoint.versionId))return undefined;
        endpointKey=endpoint.versionId;
      }else if(endpoint.kind==="element"){
        if(!keys(endpoint,["kind","templateElementId","runtimeElementId"])||!id(endpoint.templateElementId)||!id(endpoint.runtimeElementId)||endpoint.runtimeElementId!==`${endpoint.templateElementId}@${open.enter.runtimeForGroupId}:${open.active}`)return undefined;
        endpointKey=endpoint.runtimeElementId;
      }else return undefined;
      const identity=JSON.stringify([row.invocationId,row.ordinal,endpoint.kind,endpointKey]);
      if(retainedEndpoints.has(identity))return undefined;
      retainedEndpoints.add(identity);
      retained.set(nextToken++,{admit:row as unknown as RetainedEventAdmit,versions:open.versions,ancestorBinders:new Set(stack.map(frame=>frame.enter.iterationBindingId))});
      continue;
    }
    if(row.kind==="retainedEventBegin"){
      const receipt=record(row.receipt);
      const existing=index(row.tokenId)?retained.get(row.tokenId):undefined;
      if(activeRetained||!existing||!keys(row,["kind","tokenId","receipt","additionalReceipts"])||
        !Array.isArray(row.additionalReceipts)||row.additionalReceipts.length!==existing.admit.additionalWaits.length)return undefined;
      const validTerminal=(value:unknown,wait:{scope:string;targetTemplate:string})=>{
        const proof=record(value);
        if(!proof||!keys(proof,["scope","template","count"])||proof.scope!==wait.scope||proof.template!==wait.targetTemplate||
          (proof.count!==null&&!index(proof.count)))return false;
        const terminal=scopedCounts.receipt(wait.scope,wait.targetTemplate);
        return terminal.kind!=="pending"&&(terminal.kind==="failed"?proof.count===null:proof.count===terminal.count);
      };
      if(!receipt||!validTerminal(receipt,existing.admit)||row.additionalReceipts.some((proof,index)=>!validTerminal(proof,existing.admit.additionalWaits[index])))return undefined;
      retained.delete(existing.admit.tokenId);
      activeRetained=existing;activeRetained.count=row.additionalReceipts.every(proof=>record(proof)?.count===1)?receipt.count as number|null:null;continue;
    }
    if(row.kind==="retainedEventEnd"){
      if(!activeRetained||row.tokenId!==activeRetained.admit.tokenId||!keys(row,["kind","tokenId","completed"])||typeof row.completed!=="boolean"||
        activeRetained.outcome===undefined||activeRetained.outcome!==row.completed)return undefined;
      activeRetained=undefined;continue;
    }
    if(activeRetained&&!(["bindingVersion","localScalar","geometryValue","geometryControl","transformation","generatedElementOutcome"] as unknown[]).includes(row.kind))return undefined;
    const eventInvocationId=activeRetained?.admit.invocationId??open?.enter.invocationId??null;
    const eventOrdinal=activeRetained?.admit.ordinal??open?.active??null;
    if(row.kind==="generatedElementOutcome"){
      if(eventInvocationId===null||eventOrdinal===null||row.invocationId!==eventInvocationId||row.ordinal!==eventOrdinal||
        !keys(row,["kind","invocationId","ordinal","runtimeElementId","templateElementId","outcome","branch"])||
        !id(row.runtimeElementId)||!id(row.templateElementId)||!oneOf(row.outcome,["computed","condition","failed","inactive"])||
        (row.outcome==="condition"?(row.branch!==null&&!oneOf(row.branch,["then","else"])):row.branch!==null))return undefined;
      const identity=JSON.stringify([row.invocationId,row.ordinal,row.runtimeElementId]);
      if(observedOutcomes.has(identity))return undefined;
      observedOutcomes.add(identity);
      if(activeRetained){
        const endpoint=activeRetained.admit.endpoint;
        if(endpoint.kind!=="element"||activeRetained.outcome!==undefined||endpoint.templateElementId!==row.templateElementId||endpoint.runtimeElementId!==row.runtimeElementId)return undefined;
        const completed=row.outcome==="computed"||row.outcome==="inactive"||row.outcome==="condition"&&row.branch!==null;
        if(completed&&activeRetained.count!==1&&row.outcome!=="inactive")return undefined;
        activeRetained.outcome=completed;
      }else if(!open||row.runtimeElementId!==`${row.templateElementId}@${open.enter.runtimeForGroupId}:${open.active}`)return undefined;
      if(row.outcome==="computed"){
        if(!generatedRows.has(row.runtimeElementId))return undefined;
        computedProducers.add(row.runtimeElementId);
      }
      continue;
    }


    if(row.kind==="recordFields"){
      if(!open||row.invocationId!==open.enter.invocationId||!index(row.ordinal)||row.ordinal!==open.active||
        !keys(row,["kind","invocationId","ordinal","values"])||!carryValues(row.values))return undefined;
      continue;
    }
    if(row.kind==="generatedRow"){
      if(!open||row.invocationId!==open.enter.invocationId||!index(row.ordinal)||row.ordinal!==open.active||
        !keys(row,["kind","invocationId","ordinal","generatedElementId","templateElementId"])||
        !id(row.generatedElementId)||!id(row.templateElementId)||generatedRows.has(row.generatedElementId))return undefined;
      generatedRows.add(row.generatedElementId);
      publishedRows.set(row.generatedElementId,{template:row.templateElementId,framePath:[...open.enter.ancestorOccurrencePath,{templateForGroupId:open.enter.templateForGroupId,iterationIndex:row.ordinal}]});continue;
    }
    if(row.kind==="typedCarry"){
      if(!geometry||!open||row.invocationId!==open.enter.invocationId||row.ordinal!==(open.active??null)||
        !keys(row,["kind","invocationId","ordinal","ownerStatementId","phase","carryType","values"])||
        !id(row.ownerStatementId)||!oneOf(row.phase,["seed","commit"])||!oneOf(row.carryType,["geometry","collection","geometryCollection"])||
        !Array.isArray(row.values)||!row.values.length)return undefined;
      const ids:string[]=[];
      for(const value of row.values){
        const v=record(value);if(!v||!id(v.bindingId)||ids.includes(v.bindingId)||!oneOf(v.status,["value","unavailable"]))return undefined;
        ids.push(v.bindingId);
        if(row.carryType==="geometry"){
          if(!keys(v,["bindingId","target","status"])||(v.target===null?v.status==="value":!targetReceipt(v.target)))return undefined;
        }else if(row.carryType==="collection"){
          if(!keys(v,["bindingId","valueId","selectedValueId","localBindings","status"])||!id(v.valueId)||
            (v.selectedValueId===null?v.status==="value":!id(v.selectedValueId))||!Array.isArray(v.localBindings)||
            (v.localBindings.length!==0&&!carryValues(v.localBindings)))return undefined;
        }else if(!keys(v,["bindingId","valueId","node","status"])||!id(v.valueId)||
          (v.node===null?v.status==="value":!collectionReceipt(v.node)))return undefined;
      }
      if(row.phase==="seed"){
        if(open.active!==undefined||open.next!==0||open.typedSeeds.has(row.carryType))return undefined;
        open.typedSeeds.set(row.carryType,{owner:row.ownerStatementId,ids});
      }else{
        if(open.active===undefined||open.typedCommits.has(row.carryType)||open.typedSeeds.get(row.carryType)?.owner!==row.ownerStatementId||!equalFinite(open.typedSeeds.get(row.carryType)?.ids,ids))return undefined;
        open.typedCommits.add(row.carryType);
      }
      continue;
    }
    if(row.kind==="localScalar"){
      const observation=record(row.observation);
      if(!geometry||eventInvocationId===null||row.invocationId!==eventInvocationId||!index(row.ordinal)||row.ordinal!==eventOrdinal||
        !keys(row,["kind","invocationId","ordinal","observation"])||!observation||
        !keys(observation,["bindingId","ownerBindingId","sourceOrder","evaluation","transient"])||
        !id(observation.bindingId)||!id(observation.ownerBindingId)||!index(observation.sourceOrder)||!scalarEvaluation(observation.evaluation)||
        typeof observation.transient!=="boolean"||observation.transient&&record(observation.evaluation)?.status!=="error"||
        !(activeRetained?activeRetained.ancestorBinders.has(observation.ownerBindingId):stack.some(frame=>frame.enter.iterationBindingId===observation.ownerBindingId)))return undefined;
      continue;
    }
    if(row.kind==="transformation"){
      if(!geometry||row.invocationId!==eventInvocationId||row.ordinal!==eventOrdinal||
        !keys(row,["kind","invocationId","ordinal","recipeId","status","targets","checkpoints"])||!id(row.recipeId)||
        !oneOf(row.status,["executed","skipped","failed","prefix"])||!Array.isArray(row.targets)||!row.targets.length||!path(row.checkpoints))return undefined;
      const targetIds=new Set<string>();
      for(const value of row.targets){
        const t=record(value);if(!t||!keys(t,["ownerId","runtimeOwnerId","stagePath","endpointKey"])||!id(t.ownerId)||!id(t.runtimeOwnerId)||
          !path(t.stagePath)||(t.endpointKey!==null&&!id(t.endpointKey)))return undefined;
        targetIds.add(t.runtimeOwnerId);
      }
      if(row.status==="failed"&&(row.checkpoints as string[]).length)return undefined;
      if((row.checkpoints as string[]).some(key=>!targetIds.has(key.split("\0*\0")[0]!)))return undefined;
      continue;
    }
    if(row.kind==="geometryValue"||row.kind==="geometryControl"){
      if(!geometry||row.invocationId!==eventInvocationId||row.ordinal!==eventOrdinal||
        !occurrence(row.occurrence)||!path(row.path))return undefined;
      const controlPath=(value:unknown)=>typeof value==="string"&&(["left","right","then","else"].includes(value)||value.startsWith("match:")&&value.length>6);
      if(!(row.path as string[]).every(controlPath))return undefined;
      if(row.kind==="geometryValue"){
        if(!keys(row,["kind","invocationId","ordinal","occurrence","declaredInterfaceType","phase","path","status"])||
          !interfaceType(row.declaredInterfaceType)||!oneOf(row.phase,["evaluated","probe","retired"])||
          !oneOf(row.status,["value","none","error","unavailable"])||
          (row.phase==="probe"?(row.path as string[]).at(-1)!=="left":(row.path as string[]).length!==0)||
          row.phase==="retired"&&eventOrdinal===null)return undefined;
      }else if(!keys(row,["kind","invocationId","ordinal","occurrence","path","selection"])||!controlPath(row.selection))return undefined;
      continue;
    }
    if(row.kind==="loopExit"){
      if(!keys(row,["kind","invocationId","completed"])||!index(row.invocationId)||typeof row.completed!=="boolean"||
         !open||open.enter.invocationId!==row.invocationId||frames&&(open.active!==undefined||row.completed&&(open.failed||open.next!==open.enter.members.length)))return undefined;
      stack.pop();continue;
    }
    if(row.kind==="frameEnter"||row.kind==="frameExit"){
      if(!frames||!open||row.invocationId!==open.enter.invocationId||!index(row.ordinal))return undefined;
      if(row.kind==="frameEnter"){
        if(!keys(row,["kind","invocationId","ordinal"])||open.active!==undefined||open.failed||row.ordinal!==open.next||row.ordinal>=open.enter.members.length)return undefined;
        open.active=row.ordinal;open.committed=false;open.versions=new Set();open.typedCommits.clear();
      }else{
        if(!keys(row,["kind","invocationId","ordinal","completed"])||row.ordinal!==open.active||typeof row.completed!=="boolean"||row.completed&&(!sparseCarryOwners.has(open.enter.templateForGroupId)&&open.seedOwner!==undefined&&!open.committed||[...open.typedSeeds.keys()].some(kind=>!open.typedCommits.has(kind))))return undefined;
        open.active=undefined;open.next++;open.failed=!row.completed;
      }
      continue;
    }
    if(row.kind==="bindingVersion"){
      const version=record(row.version);
      const versions=activeRetained?.versions??open?.versions;
      if(!frames||!versions||eventInvocationId===null||row.invocationId!==eventInvocationId||!index(row.ordinal)||row.ordinal!==eventOrdinal||
        !keys(row,["kind","invocationId","ordinal","version"])||!version||
        !keys(version,["versionId","statementId","bindingId","status"],["evaluation"])||!id(version.versionId)||!id(version.statementId)||!id(version.bindingId)||
        versions.has(version.versionId)||!oneOf(version.status,["executed","poisoned","inactive-control","skipped-control"]))return undefined;
      const needsValue=version.status==="executed"||version.status==="poisoned";
      if(needsValue!==Object.hasOwn(version,"evaluation")||needsValue&&!scalarEvaluation(version.evaluation))return undefined;
      if(needsValue&&record(version.evaluation)?.status!==(version.status==="executed"?"ok":"error"))return undefined;
      if(activeRetained){
        const endpoint=activeRetained.admit.endpoint;
        if(endpoint.kind!=="bindingVersion"||activeRetained.outcome!==undefined||endpoint.versionId!==version.versionId||endpoint.bindingId!==version.bindingId)return undefined;
        const completed=version.status==="executed"||version.status==="inactive-control"||version.status==="skipped-control";
        if(version.status==="executed"&&activeRetained.count!==1)return undefined;
        activeRetained.outcome=completed;
      }
      versions.add(version.versionId);continue;
    }
    if(row.kind==="scalarCarrySeed"||row.kind==="scalarCarryCommit"){
      if(!frames||!open||row.invocationId!==open.enter.invocationId||!id(row.ownerStatementId)||!carryValues(row.values))return undefined;
      if(row.kind==="scalarCarrySeed"){
        if(!keys(row,["kind","invocationId","ownerStatementId","values"])||open.active!==undefined||open.next!==0||open.seedOwner)return undefined;
        open.seedOwner=row.ownerStatementId;open.seedValues=row.values as ScalarCarrySeed["values"];
      }else{
        if(!keys(row,["kind","invocationId","ordinal","ownerStatementId","values"])||!index(row.ordinal)||row.ordinal!==open.active||open.committed||
          !sparseCarryOwners.has(open.enter.templateForGroupId)&&(open.seedOwner!==row.ownerStatementId||!equalFinite(open.seedValues?.map(value=>value.bindingId),(row.values as ScalarCarryCommit["values"]).map(value=>value.bindingId))||
          !equalFinite(open.seedValues?.map(value=>value.evaluation.type),(row.values as ScalarCarryCommit["values"]).map(value=>value.evaluation.type))))return undefined;
        open.committed=true;
      }
      continue;
    }
    if(row.kind!=="loopEnter"||!keys(row,["kind","invocationId","templateForGroupId","runtimeForGroupId","ancestorOccurrencePath","iterationBindingId","source","members"],["selectedRecordSource"])||
      row.invocationId!==eventIndex||!id(row.templateForGroupId)||!id(row.runtimeForGroupId)||!id(row.iterationBindingId)||
      !Array.isArray(row.ancestorOccurrencePath)||!Array.isArray(row.members))return undefined;
    for(const step of row.ancestorOccurrencePath){const part=record(step);if(!part||!keys(part,["templateForGroupId","iterationIndex"])||!id(part.templateForGroupId)||!index(part.iterationIndex))return undefined;}
    const parent=stack.at(-1),ancestry=row.ancestorOccurrencePath as ForGroupGeneratedOccurrenceStep[];
    if(parent){const tail=ancestry.at(-1);if(!tail||!equalFinite(ancestry.slice(0,-1),parent.enter.ancestorOccurrencePath)||
      tail.templateForGroupId!==parent.enter.templateForGroupId||tail.iterationIndex>=parent.enter.members.length||frames&&parent.active!==tail.iterationIndex)return undefined;}
    else if(ancestry.length)return undefined;
    if(seen.has(row.runtimeForGroupId))return undefined;seen.add(row.runtimeForGroupId);
    totalMembers+=row.members.length;if(totalMembers>100_000)return undefined;
    const source=record(row.source);if(!source)return undefined;
    let expected:number[];
    if(source.kind==="range"){
      if(!keys(source,["kind","min","max","step"])||!finite(source.min)||!finite(source.max)||!finite(source.step))return undefined;
      const range=ascendingRangeValues(source.min,source.max,source.step);if("error" in range)return undefined;expected=range.values;
    }else if(source.kind==="collection"){
      if(!keys(source,["kind","valueId","elementValueType"])||!id(source.valueId)||!valueType(source.elementValueType,true,false))return undefined;
      expected=Array.from({length:row.members.length},(_,ordinal)=>ordinal);
    }else return undefined;
    if(row.selectedRecordSource!==undefined){
      const selected=record(row.selectedRecordSource),type=record(source.elementValueType);
      if(source.kind!=="collection"||type?.kind!=="record"||!id(type.identity)||!selected||
        !keys(selected,["literalValueId","memberValueIds"])||!id(selected.literalValueId)||!path(selected.memberValueIds)||
        (selected.memberValueIds as string[]).length!==row.members.length)return undefined;
    }
    if(expected.length!==row.members.length)return undefined;
    for(const [ordinal,member] of row.members.entries()){
      const item=record(member);if(!item||!keys(item,["ordinal","variableValue","value"])||item.ordinal!==ordinal||
        !finite(item.variableValue)||item.variableValue!==expected[ordinal]||!memberValue(item.value))return undefined;
    }
    stack.push({enter:row as unknown as LoopEnter,next:0,failed:false,committed:false,versions:new Set(),typedSeeds:new Map(),typedCommits:new Set()});
  }
  if(root.status==="complete"&&(stack.length||retained.size||activeRetained))return undefined;
  return value as NativeScheduleReceipt;
};
