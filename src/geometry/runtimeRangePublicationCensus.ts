import { elementDisplayName, elementTypesWithoutOwnDrawableGeometry, isGroupElement, type ScalarEvaluation } from "@nuinuicad/nui-language";
import type { CadElement, ForGroupElement, NumericValue } from "../types/geometry";
import type { EvaluationResult, ForGroupGeneratedRow } from "./evaluationTypes";
import type { EvaluateDocumentInput } from "./rustEvaluationInput";
import { createScalarProgramCollectionResolver } from "../scalars/declarationEvaluator";
import { geometryCollectionLengthForNode, resolveGeometryCollectionMemberForNode, resolveDocumentGeometryProperty, resolveDocumentGeometryTarget } from "./scalarProgramEvaluation";
import { evaluateTypedExpression, type ScalarEvaluationEnvironment } from "../scalars/expressionEvaluator";
import { forGroupGeneratedElementId, forGroupIterationLabel, forGroupOwnedTemplateElements, forGroupRangeValues, forGroupTemplateDescendantIds } from "./forGroupExpansion";
import { conditionTraceMatchesExpression } from "./runtimeConditionPublication";
import { equalFinite } from "./runtimePublicationEquality";
import type { nativeScalarCollectionCaptures } from "./nativeScalarCollectionCaptures";
import type { nativeFrameLedger } from "./nativeFrameLedger";
import type { NativeScheduleEvent } from "../node/nativeScheduleReceipt";
type LoopEnter=Extract<NativeScheduleEvent,{kind:"loopEnter"}>;
type Member=LoopEnter["members"][number]["value"];
import {nativeGeometryTargetIdentity as targetIdentity} from "./nativeGeometryTargetIdentity";

/** Census only: enumerate range occurrences from the same language range and
 * typed scalar bound owners. No geometry evaluator, clone, or remapping of
 * geometry references is involved. Enclosing invocation bindings are exact,
 * so varying nested ranges do not rely on a guessed product of counts. */
export const runtimeRangePublicationCensus=(input:EvaluateDocumentInput,native:EvaluationResult,
  environment:ScalarEvaluationEnvironment,sourceEnabled:ReadonlySet<string>,sourceVisible:ReadonlySet<string>,
  scalarProgram?:import("@nuinuicad/nui-language").ScalarProgram,ledger?:NonNullable<ReturnType<typeof nativeFrameLedger>>,scalarCaptures?:Extract<ReturnType<typeof nativeScalarCollectionCaptures>,{status:"matched"}>,
  demand?:ReturnType<typeof import("./moduleDemandExecution").createModuleDemandExecution>)=>{
  const elements=input.elements,templates=forGroupTemplateDescendantIds(elements);
  const loops=elements.filter((element):element is ForGroupElement=>element.type==="forGroup");
  const unsupported={status:"unsupported" as const};
  if(loops.some(loop=>!ledger&&loop.carries?.length||loop.iterationSource&&!loop.iterationSourceValueId)||
    elements.some(element=>templates.has(element.id)&&!ledger&&(element.type==="moduleInstance"||element.type==="symmetricCopyLine")))return unsupported;
  const generated=new Map<string,CadElement>();
  const frameByElementId=new Map<string,{runtimeForGroupId:string;ordinal:number}>();
  const rows:ForGroupGeneratedRow[]=[];
  const enabled=new Set([...sourceEnabled].filter(id=>!templates.has(id))),visible=new Set(sourceVisible);
  const callerBranches=new Map<string,Map<string,string>>();
  const evaluatedTemplates=new Set<string>();
  const inactive=new Set<string>(),traceIds=new Set<string>();
  let invalidTrace=false;
  const matchedInvocations=new Set<string>();
  const expressions=new Map((input.conditionExpressions??[]).map(row=>[row.elementId,row.expression]));
  const entries=input.scalarExpressionPayload?.numericBindings??input.numericBindings??[];
  const iterationOwners=new Map(input.bindingVersions?.forGroupOwners.map(owner=>[owner.elementId,owner.iterationBindingId] as const));
  const collectionNodes=new Map((input.geometryCollectionNodes??[]).flatMap(row=>"value" in row?[[row.collectionValueId,row.value] as const]:[]));
  const collectionResolver=scalarCaptures?.collectionResolver??createScalarProgramCollectionResolver(scalarProgram??input.scalarProgram??{},environment.lookupBinding,
    environment.lookupGeometryProperty,environment.lookupGeometryTarget);
  const bound=(loop:ForGroupElement,key:"min"|"max"|"step",ancestors:ReadonlyMap<string,ScalarEvaluation>,runtimeId:string)=>{
    const value:NumericValue=loop[key];
    if(typeof value==="number")return value;
    const matches=entries.filter(row=>row.elementId===loop.id&&row.parameterKey===key);
    if(matches.length!==1||!matches[0]?.typedExpression)return undefined;
    try{
      const selected=evaluateTypedExpression(matches[0].typedExpression,{...environment,...collectionResolver?.environmentFor(loop.iterationSourceOrder??0,ancestors,scalarCaptures?.invocationSnapshots.get(runtimeId)),
        lookupBinding:id=>ancestors.get(id)??environment.lookupBinding(id)});
      return selected.status==="ok"&&selected.value.kind==="number"?selected.value.value:undefined;
    }catch{return undefined;}
  };
  const expand=(loop:ForGroupElement,runtimeId:string,path:ForGroupGeneratedRow["occurrencePath"],ancestorBindings:ReadonlyMap<string,ScalarEvaluation>,ancestorScope:ReadonlyMap<string,string>):boolean=>{
    let values:number[],memberAt:((index:number)=>ScalarEvaluation|undefined)|undefined;
    let expectedSource:LoopEnter["source"]|undefined,geometryMemberAt:((index:number)=>Member|undefined)|undefined;
    let selectedRecord:import("../scalars/declarationEvaluator").ScalarProgramCollectionSnapshot|undefined;
    let selectedRecordLeaf:NonNullable<NonNullable<ForGroupElement["recordIterationFrame"]>["selectedLeaves"]>[number]|undefined;
    const recorded=ledger?.byRuntime.get(runtimeId);
    if(ledger&&(!recorded||recorded.enter.templateForGroupId!==loop.id||!equalFinite(recorded.enter.ancestorOccurrencePath,path)))return false;
    if(loop.iterationSourceValueId){
      const sourceId=loop.iterationSourceValueId,sourceOrder=loop.iterationSourceOrder??0;
      if(!loop.iterationElementValueType)return false;
      expectedSource={kind:"collection",valueId:sourceId,elementValueType:loop.iterationElementValueType};
      const collectionEnv=collectionResolver?.environmentFor(sourceOrder,ancestorBindings,scalarCaptures?.invocationSnapshots.get(runtimeId));
      const node=collectionNodes.get(sourceId);
      const optionalSource=input.geometryCollectionNodes?.find(row=>row.collectionValueId===sourceId&&"optionalIterationSource" in row);
      const leaves=loop.recordIterationFrame?.selectedLeaves;
      if(leaves){
        selectedRecord=collectionResolver?.selectRecordIterationSource(sourceId,sourceOrder,ancestorBindings,scalarCaptures?.invocationSnapshots.get(runtimeId));
        selectedRecordLeaf=leaves.find(leaf=>leaf.literalValueId===selectedRecord?.valueId);
        if(!selectedRecordLeaf||ledger&&!equalFinite(recorded?.enter.selectedRecordSource,{literalValueId:selectedRecordLeaf.literalValueId,memberValueIds:selectedRecordLeaf.memberValueIds}))return false;
      }
      const length=leaves?selectedRecordLeaf?.memberValueIds.length:optionalSource&&"optionalIterationSource" in optionalSource?optionalSource.optionalIterationSource.members.length:
        node?geometryCollectionLengthForNode(node,order=>({...environment,...collectionResolver?.environmentFor(order,ancestorBindings),
          lookupBinding:id=>ancestorBindings.get(id)??environment.lookupBinding(id)}),id=>collectionNodes.get(id)):
        collectionEnv?.lookupCollectionLength?.(sourceId);
      if(typeof length!=="number"||!Number.isInteger(length)||length<0||length>100_000)return false;
      values=Array.from({length},(_,index)=>index);
      if(loop.iterationElementType){
        memberAt=index=>collectionEnv?.lookupCollectionIndex?.(sourceId,index,loop.iterationElementType!,length,sourceOrder);
      }
      if(ledger&&optionalSource&&"optionalIterationSource" in optionalSource){
        geometryMemberAt=index=>{
          const member=optionalSource.optionalIterationSource.members[index];
          if(!member)return undefined;
          return member.kind==="none"?{kind:"explicitNone"}:member.kind==="unavailable"?{kind:"unavailable"}:targetIdentity(member.target);
        };
      }else if(ledger&&node){
        geometryMemberAt=index=>{
          const member=resolveGeometryCollectionMemberForNode(node,index,order=>({...environment,...collectionResolver?.environmentFor(order,ancestorBindings),
            lookupBinding:id=>ancestorBindings.get(id)??environment.lookupBinding(id)}),{resolveSourceCollectionNode:id=>collectionNodes.get(id)});
          if(member?.kind==="geometryValueMap")return {kind:"geometryValue",occurrence:member.occurrence,
            geometryType:member.geometryType,pointKey:member.pointKey??null,stagePath:null};
          return member&&targetIdentity(member);
        };
      }
    }else{
      const min=bound(loop,"min",ancestorBindings,runtimeId),max=bound(loop,"max",ancestorBindings,runtimeId),step=bound(loop,"step",ancestorBindings,runtimeId);
      if(min===undefined||max===undefined||step===undefined)return false;
      expectedSource={kind:"range",min,max,step};
      const range=forGroupRangeValues(min,max,step);if("error" in range)return false;
      values=range.values;
      memberAt=index=>({status:"ok",type:{kind:"number"},value:{kind:"number",value:values[index]!}});
    }
    if(ledger){
      if(!recorded||matchedInvocations.has(runtimeId)||!equalFinite(expectedSource,recorded.enter.source)||
        recorded.enter.members.length!==values.length)return false;
      for(const [ordinal,variableValue] of values.entries()){
        const row=recorded.enter.members[ordinal];
        const scalar=memberAt?.(ordinal);
        const value:Member|undefined=expectedSource?.kind==="range"?{kind:"ordinal"}:geometryMemberAt?geometryMemberAt(ordinal):
          scalar?{kind:"scalar",evaluation:scalar}:{kind:"ordinal"};
        if(!row||!value||row.ordinal!==ordinal||row.variableValue!==variableValue||!equalFinite(value,row.value)){invalidTrace=true;return false;}
      }
      matchedInvocations.add(runtimeId);
    }
    const variableName=loop.variableName.trim()||"i",members=forGroupOwnedTemplateElements(elements,loop.id);
    const memberIds=demand&&new Set(members.map(member=>member.id));
    for(const [iterationIndex,variableValue] of values.entries()){
      const occurrencePath=[...path,{templateForGroupId:loop.id,iterationIndex}];
      const bindings=new Map(ancestorBindings),binding=memberAt?.(iterationIndex);
      if(memberAt&&(!binding||binding.status!=="ok"))return false;
      if(binding)bindings.set(iterationOwners.get(loop.id)??`binding:iteration:${loop.id}`,binding);
      if(ledger){
        const frame=ledger.frameBindings(runtimeId,iterationIndex);if(!frame)return false;
        if(loop.iterationRecordProjection){
          const sourceId=loop.iterationSourceValueId,sourceOrder=loop.iterationSourceOrder??0;
          if(!sourceId||!collectionResolver)return false;
          const captured=scalarCaptures?.invocationSnapshots.get(runtimeId);
          const env=collectionResolver.environmentFor(sourceOrder,ancestorBindings,captured);
          for(const field of loop.iterationRecordProjection.fields){
            let value:ScalarEvaluation|undefined;
            const optional=loop.iterationRecordProjection.optionalMemberValueIds;
            if(optional&&field.type.kind==="optional"&&field.type.valueType.kind==="number"){
              const memberValueId=optional[iterationIndex];
              if(memberValueId)value=env.lookupOptionalMember?.({kind:"recordField",collectionValueId:memberValueId,collectionLength:1,
                targetSourceOrder:sourceOrder,field:{...field,type:field.type.valueType}},field.type);
            }else if(selectedRecordLeaf&&selectedRecord){
              const member=selectedRecordLeaf.memberValueIds[iterationIndex];
              if(member)value=collectionResolver.recordFieldFor(member,0,field,sourceOrder,new Set(),selectedRecord.localBindings,selectedRecord.collectionCarrySnapshots);
            }else value=collectionResolver.recordFieldFor(sourceId,iterationIndex,field,sourceOrder,new Set(),ancestorBindings,captured);
            if(!value||!equalFinite(value,frame.get(field.bindingId))){invalidTrace=true;return false;}
          }
        }
        for(const [id,value] of frame)bindings.set(id,value);
      }
      const localMissed=new Set<string>(),decisions=new Map<string,"then"|"else">();
      const scope=new Map(ancestorScope);
      for(const member of members)scope.set(member.id,forGroupGeneratedElementId({forGroupId:runtimeId,templateElementId:member.id,iterationIndex}));
      // Only a caller with native geometry custody may verify generated
      // geometry leaves. The exact occurrence IDs are compiler-derived.
      const frameElements=new Map(elements.map(element=>[element.id,element]));
      for(const [template,id] of scope){
        const element=frameElements.get(template);
        if(element)frameElements.set(id,{...element,id});
      }
      const geometry={computedGeometry:native.computedGeometry,baseTransformationGeometry:native.preMutationGeometry,
        transformationStageGeometry:native.transformationStageGeometry,computedGeometryValues:native.computedGeometryValues,
        forGroupGeneratedRows:native.forGroupGeneratedRows,elementsById:frameElements,activities:new Map(),currentFrameElementIds:()=>scope};
      const localEnvironment:ScalarEvaluationEnvironment={...environment,...collectionResolver?.environmentFor(loop.iterationSourceOrder??0,bindings,scalarCaptures?.frameSnapshots.get(JSON.stringify([runtimeId,iterationIndex]))),
        lookupBinding:(id:string)=>bindings.get(id)??environment.lookupBinding(id),
        ...(environment.lookupGeometryProperty?{lookupGeometryProperty:reference=>resolveDocumentGeometryProperty(geometry,reference,reference.targetSourceOrder??0,undefined,
          expression=>evaluateTypedExpression(expression,localEnvironment),scope,undefined,"verified-publication")}:{}),
        ...(environment.lookupGeometryTarget?{lookupGeometryTarget:target=>resolveDocumentGeometryTarget(geometry,target,0,
          expression=>evaluateTypedExpression(expression,localEnvironment),"verified-publication")}:{}),
      };
      const projectOrdinaryFrame=()=>demand?.ordinaryFrame(loop.id,memberIds!,
        native.dependencyActivationSelections??new Map(),expression=>evaluateTypedExpression(expression,localEnvironment),
        id=>decisions.get(id),{owner:runtimeId,ordinal:iterationIndex},
        (controller,branch)=>{
          if(branch===undefined){invalidTrace=true;return;}
          const key=JSON.stringify([runtimeId,iterationIndex]);
          const facts=callerBranches.get(key)??new Map<string,string>();
          facts.set(controller,branch);
          callerBranches.set(key,facts);
        });
      let ordinaryFrame=projectOrdinaryFrame();
      const localValues=new Map([...native.computedScalarBindings??[],...bindings]);
      for(const member of members){
        if(!sourceEnabled.has(member.id))continue;
        const parentId=member.parentGroupId;
        if(parentId&&(localMissed.has(parentId)||decisions.has(parentId)&&decisions.get(parentId)!==(member.conditionalBranch??"then")))localMissed.add(member.id);
        if(localMissed.has(member.id)||member.type!=="conditionalGroup")continue;
        const selected=!demand||demand.allowsGenerated(loop.id,member.id,iterationIndex,occurrencePath,rows,runtimeId,ordinaryFrame);
        if(!selected)continue;
        const id=scope.get(member.id)!;
        const expression=expressions.get(member.id),trace=native.conditionEvaluationTraces?.get(id);
        if(!expression||!trace){invalidTrace=true;return false;}
        let value:ScalarEvaluation;
        try{value=evaluateTypedExpression(expression,localEnvironment);}catch{return false;}
        if(value.status!=="ok"||value.value.kind!=="boolean")return false;
        if(!equalFinite(value,trace.finalEvaluation)||!conditionTraceMatchesExpression(expression,trace,localValues,
          localEnvironment.lookupGeometryProperty??(()=>({status:"error",type:{kind:"number"},issueCode:"evaluation-geometry-property-unavailable"})))){
          invalidTrace=true;return false;
        }
        decisions.set(member.id,value.value.value?"then":"else");traceIds.add(id);
        ordinaryFrame=projectOrdinaryFrame();
      }
      for(const member of members){
        if(!sourceEnabled.has(member.id))continue;
        const id=forGroupGeneratedElementId({forGroupId:runtimeId,templateElementId:member.id,iterationIndex});
        if(generated.has(id)||generated.size>=100_000)return false;
        generated.set(id,member);frameByElementId.set(id,{runtimeForGroupId:runtimeId,ordinal:iterationIndex});evaluatedTemplates.add(member.id);
        const parentId=member.parentGroupId;
        if(parentId&&(localMissed.has(parentId)||decisions.has(parentId)&&decisions.get(parentId)!==(member.conditionalBranch??"then")))localMissed.add(member.id);
        const active=!localMissed.has(member.id);
        const selected=!demand||demand.allowsGenerated(loop.id,member.id,iterationIndex,occurrencePath,rows,runtimeId,ordinaryFrame);
        if(active&&selected)enabled.add(id);
        if(!active)inactive.add(id);
        if(visible.has(runtimeId)&&sourceVisible.has(member.id))visible.add(id);
        if(member.type==="conditionalGroup"&&active&&selected&&!decisions.has(member.id)){
          invalidTrace=true;return false;
        }
        if(member.type==="forGroup"){
          if(active&&selected&&!expand(member,id,occurrencePath,bindings,scope))return false;
          continue;
        }
        if(isGroupElement(member))continue;
        const name=elementTypesWithoutOwnDrawableGeometry.has(member.type)?"":`[${forGroupIterationLabel(variableName,variableValue)}] ${member.name}`;
        rows.push({forGroupId:runtimeId,templateElementId:member.id,generatedElementId:id,iterationIndex,occurrencePath,
          variableName,variableValue,elementName:elementDisplayName({...member,id,name}),elementType:member.type});
      }
      if(invalidTrace)return false;
      const slots=ledger?.generatedVersions.get(runtimeId);
      if(slots){
        const frame=recorded?.frames.get(iterationIndex);
        if(!frame||!ordinaryFrame){invalidTrace=true;return false;}
        for(const [version,binding] of slots){
          if(frame.versions.has(version)!==ordinaryFrame.endpointIds.has(`binding:${binding}`)){invalidTrace=true;return false;}
        }
      }
    }
    return true;
  };
  for(const loop of loops){
    if(templates.has(loop.id)||!sourceEnabled.has(loop.id))continue;
    if(!expand(loop,loop.id,[],new Map(),new Map()))return invalidTrace?{status:"mismatch" as const}:unsupported;
  }
  if(ledger&&matchedInvocations.size!==ledger.byRuntime.size)return {status:"mismatch" as const};
  const keyed=(items:readonly ForGroupGeneratedRow[])=>new Map(items.map(row=>[row.generatedElementId,row]));
  const actual=native.forGroupGeneratedRows??[];
  if(keyed(actual).size!==actual.length||!equalFinite(keyed(rows),keyed(actual)))return {status:"mismatch" as const};
  if(ledger){
    const byId=keyed(rows);
    const expectedOrder=ledger.generatedRows.map(event=>{
      const row=byId.get(event.generatedElementId),invocation=ledger.byId.get(event.invocationId);
      return row&&invocation&&row.forGroupId===invocation.enter.runtimeForGroupId&&row.templateElementId===event.templateElementId&&
        row.iterationIndex===event.ordinal?row.generatedElementId:undefined;
    });
    if(expectedOrder.some(id=>id===undefined)||!equalFinite(expectedOrder,actual.map(row=>row.generatedElementId)))return {status:"mismatch" as const};
  }
  return {status:"matched" as const,templates,generated,rows,enabled,visible,evaluatedTemplates,inactive,traceIds,frameByElementId,callerBranches};
};
