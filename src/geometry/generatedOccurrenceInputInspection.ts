import type { LocalLoopInspectionSelector } from "../scalars/localLoopInspectionCapture";
import { sameLocalLoopInspectionSelector } from "../scalars/localLoopInspectionPayload";
import type { EvaluationResult } from "../types/geometry";
import { equalFinite } from "./runtimePublicationEquality";
import { forGroupGeneratedElementId } from "./forGroupExpansion";
import type { DslLocalRangeInspectionSite } from "@nuinuicad/nui-language";
import type { EvaluateDocumentInput } from "./rustEvaluationInput";
import {numericBindingRuntimeEntryFor} from "./numericBindingRuntime";
import {geometryValueOccurrenceKey,selectedGeometryValueGeneratedIndexAtPath,selectedScalarGeneratedIndexAtPath,type GeneratedOccurrenceInputProof} from "@nuinuicad/nui-language";

export type GeneratedOccurrenceInputSelector = {
  addresses: readonly (Pick<GeneratedOccurrenceInputProof["addresses"][number],"consumerTemplateId"|"parameterKey"|"targetMemberIndex"|"targetTemplateId"|"scalarVersion"|"numericParameter"|"carryVersion"> & {
    publicExport?:{sourceOrder:number;target:GeneratedOccurrenceInputProof["addresses"][number]["expectedTarget"]};
    geometryValue?:NonNullable<GeneratedOccurrenceInputProof["addresses"][number]["geometryValue"]>&{frameOwners:readonly string[]};
  })[];
};

/** Admit a selected inspection only against the exact already prepared
 * production input. A source index or a template id alone is not evidence. */
export const prepareGeneratedOccurrenceInputInspection = (
  proof: GeneratedOccurrenceInputProof, input: EvaluateDocumentInput
): EvaluateDocumentInput | null => {
  if (input.inspectionSelector || input.evaluationLimitIndex !== undefined || !proof.addresses.length ||
      proof.addresses.length>1000 || input.elements.length>20_000) return null;
  const tables=new Map<string,NonNullable<EvaluateDocumentInput["geometryInputTargets"]>[number]["parameters"]>();
  for(const row of input.geometryInputTargets??[]){
    if(tables.has(row.elementId))return null;
    tables.set(row.elementId,row.parameters);
  }
  const seen=new Set<string>();
  const addresses:GeneratedOccurrenceInputSelector["addresses"][number][]=[];
  for(const address of proof.addresses){
    const key=JSON.stringify([address.consumerTemplateId,address.parameterKey,address.targetMemberIndex]);
    if(seen.has(key)||!Number.isSafeInteger(address.targetMemberIndex)||address.targetMemberIndex<0)return null;
    seen.add(key);
    if(address.geometryValue){
      const occurrence=address.geometryValue.occurrence;
      const entry=address.expectedGeometryValueEntry;
      const matches=input.geometryValueProgram?.filter(row=>geometryValueOccurrenceKey(row.occurrence)===address.consumerTemplateId);
      if(address.scalarVersion||address.carryVersion||address.numericParameter||address.publicExport||address.targetMemberIndex!==0||
        occurrence.mappedMemberIndex!==undefined||occurrence.runtimeGeneration!==undefined||geometryValueOccurrenceKey(occurrence)!==address.consumerTemplateId||
        !entry||matches?.length!==1||JSON.stringify(matches[0])!==JSON.stringify(entry)||
        JSON.stringify(entry.occurrence)!==JSON.stringify(occurrence))return null;
      const selected=selectedGeometryValueGeneratedIndexAtPath(entry.construction,address.parameterKey);
      if(!selected||selected.template!==address.targetTemplateId||selected.sourceOrder!==address.expectedTarget.targetSourceOrder||
        JSON.stringify(selected.index)!==JSON.stringify(address.expectedTarget.index))return null;
      const frameOwners:string[]=[];
      for(const owner of entry.frameOwnerIds??[]){
        const candidates=input.bindingVersions?.forGroupOwners.filter(row=>row.ownerStatementId===owner)??[];
        const template=candidates.length===1?candidates[0]!.elementId:candidates.length===0?owner:null;
        if(!template||frameOwners.includes(template)||input.elements.filter(e=>e.type==="forGroup"&&e.id===template).length!==1)return null;
        frameOwners.push(template);
      }
      if(frameOwners.length>256)return null;
      addresses.push({consumerTemplateId:address.consumerTemplateId,parameterKey:address.parameterKey,targetMemberIndex:0,
        targetTemplateId:address.targetTemplateId,geometryValue:{...address.geometryValue,frameOwners}});
      continue;
    }
    if(address.publicExport){
      const instances=input.moduleMaterialization?.instances.filter(row=>row.instanceId===address.consumerTemplateId);
      if(address.scalarVersion||address.carryVersion||address.numericParameter||address.targetMemberIndex!==0||
        !address.expectedTarget.index||address.expectedTarget.templateElementId!==address.targetTemplateId||
        !Number.isFinite(address.publicExport.sourceOrder)||address.publicExport.sourceOrder<=address.expectedTarget.targetSourceOrder||
        instances?.length!==1||!instances[0]!.descendantIds.includes(address.targetTemplateId)||
        input.elements.filter(row=>row.id===address.consumerTemplateId&&row.type==="moduleInstance").length!==1)return null;
      addresses.push({consumerTemplateId:address.consumerTemplateId,parameterKey:address.parameterKey,targetMemberIndex:0,
        targetTemplateId:address.targetTemplateId,publicExport:{sourceOrder:address.publicExport.sourceOrder,target:address.expectedTarget}});
      continue;
    }
    if(address.scalarVersion){
      if(address.numericParameter!==undefined||address.carryVersion!==undefined)return null;
      const matches=input.bindingVersions?.versions.filter(v=>v.versionId===address.consumerTemplateId);
      const version=matches?.[0];
      if(matches?.length!==1||!version||version.kind!=="declare"||version.statementId!==address.consumerTemplateId||
        version.bindingId!==address.scalarVersion.bindingId||version.sourceOrder!==address.scalarVersion.sourceOrder||
        !record(version.control)||!Array.isArray(version.control.ownerChain)||
        JSON.stringify(version.initializer)!==JSON.stringify(address.expectedScalarInitializer)||
        address.targetMemberIndex!==0||!address.expectedScalarInitializer)return null;
      const selected=selectedScalarGeneratedIndexAtPath(address.expectedScalarInitializer,address.parameterKey);
      if(!selected||selected.template!==address.targetTemplateId||selected.sourceOrder!==address.expectedTarget.targetSourceOrder||
        JSON.stringify(selected.index)!==JSON.stringify(address.expectedTarget.index))return null;
      const control=address.scalarVersion.localControl;
      if(address.scalarVersion.loopOwners!==undefined)return null;
      if(control?JSON.stringify(control)!==JSON.stringify(version.control):version.control.kind!=="linear"||version.control.ownerChain.length)return null;
      const loopOwners:NonNullable<NonNullable<typeof address.scalarVersion>["loopOwners"]>[number][]=[];
      if(control){
        if(control.ownerChain.length>256)return null;
        for(const owner of control.ownerChain){
          if(owner.kind!=="forGroup")continue;
          const matches=input.bindingVersions?.forGroupOwners.filter(row=>row.ownerStatementId===owner.ownerStatementId&&row.scopeId===owner.scopeId&&
            (owner.iterationBindingId===undefined||row.iterationBindingId===owner.iterationBindingId));
          const matched=matches?.[0];
          if(matches?.length!==1||!matched||loopOwners.some(row=>row.templateForGroupId===matched.elementId))return null;
          loopOwners.push({ownerStatementId:owner.ownerStatementId,templateForGroupId:matched.elementId,scopeId:matched.scopeId,iterationBindingId:matched.iterationBindingId});
        }
      }
      addresses.push({consumerTemplateId:address.consumerTemplateId,parameterKey:address.parameterKey,targetMemberIndex:0,
        targetTemplateId:address.targetTemplateId,scalarVersion:{...address.scalarVersion,...(control?{loopOwners}:{})}});
      continue;
    }
    if(address.carryVersion){
      const carry=address.carryVersion;
      if(address.numericParameter!==undefined||carry.loopOwners!==undefined||address.targetMemberIndex!==0||carry.ownerChain.length>256)return null;
      const payload=input.bindingVersions;
      const plans=payload?.immutableForGroups?.filter(plan=>plan.ownerStatementId===carry.ownerStatementId);
      const rows=plans?.[0]?.carries.filter(row=>row.bindingId===carry.bindingId&&row.nextBindingId===carry.nextBindingId&&row.nextSourceOrder===carry.nextSourceOrder);
      const owners=payload?.forGroupOwners.filter(owner=>owner.ownerStatementId===carry.ownerStatementId&&owner.elementId===carry.ownerTemplateId);
      const entry=rows?.[0],expression=carry.phase==="seed"?entry?.initializer:entry?.nextExpression;
      if(plans?.length!==1||rows?.length!==1||owners?.length!==1||!expression||
        address.consumerTemplateId!==(carry.phase==="seed"?carry.bindingId:carry.nextBindingId)||
        JSON.stringify(expression)!==JSON.stringify(address.expectedScalarInitializer))return null;
      if(!address.expectedScalarInitializer)return null;
      const selected=selectedScalarGeneratedIndexAtPath(address.expectedScalarInitializer,address.parameterKey);
      if(!selected||selected.template!==address.targetTemplateId||selected.sourceOrder!==address.expectedTarget.targetSourceOrder||
         JSON.stringify(selected.index)!==JSON.stringify(address.expectedTarget.index))return null;
      const loopOwners:NonNullable<NonNullable<GeneratedOccurrenceInputProof["addresses"][number]["carryVersion"]>["loopOwners"]>[number][]=[];
      for(const frame of carry.ownerChain){
        const matches=payload?.forGroupOwners.filter(owner=>owner.ownerStatementId===frame.ownerStatementId&&owner.elementId===frame.templateForGroupId);
        const matched=matches?.[0];
        if(loopOwners.some(owner=>owner.templateForGroupId===frame.templateForGroupId))return null;
        if(matches?.length===1&&matched){
          loopOwners.push({...frame,scopeId:matched.scopeId,iterationBindingId:matched.iterationBindingId});
        }else{
          // A generic authored root ancestor is deliberately not promoted to
          // ordered execution just to observe a carry. Native validates its
          // actual generated occurrence prefix.
          const elements=input.elements.filter(element=>element.id===frame.templateForGroupId&&element.type==="forGroup");
          if(matches?.length||frame.ownerStatementId!==frame.templateForGroupId||elements.length!==1||
            payload?.forGroupOwners.some(owner=>owner.elementId===frame.templateForGroupId))return null;
          loopOwners.push({...frame,scopeId:`for:${frame.ownerStatementId}`,iterationBindingId:`binding:iteration:${frame.ownerStatementId}`,generic:true});
        }
      }
      const last=loopOwners.at(-1);
      if(carry.phase==="next"?last?.ownerStatementId!==carry.ownerStatementId:
        loopOwners.some(owner=>owner.ownerStatementId===carry.ownerStatementId))return null;
      addresses.push({consumerTemplateId:address.consumerTemplateId,parameterKey:address.parameterKey,targetMemberIndex:0,
        targetTemplateId:address.targetTemplateId,carryVersion:{...carry,loopOwners}});
      continue;
    }
    if(address.numericParameter!==undefined){
      const binding=address.expectedNumericBinding;
      const matches=input.scalarExpressionPayload?.numericBindings.filter(row=>row.elementId===address.consumerTemplateId&&row.parameterKey===address.numericParameter);
      if(!binding?.typedExpression||binding.parameterKey!==address.numericParameter||matches?.length!==1||
        address.targetMemberIndex!==0||JSON.stringify(matches[0])!==JSON.stringify(numericBindingRuntimeEntryFor(address.consumerTemplateId,binding)))return null;
      const selected=selectedScalarGeneratedIndexAtPath(binding.typedExpression,address.parameterKey);
      if(!selected||selected.template!==address.targetTemplateId||selected.sourceOrder!==address.expectedTarget.targetSourceOrder||
        JSON.stringify(selected.index)!==JSON.stringify(address.expectedTarget.index))return null;
      addresses.push({consumerTemplateId:address.consumerTemplateId,parameterKey:address.parameterKey,targetMemberIndex:0,
        targetTemplateId:address.targetTemplateId,numericParameter:address.numericParameter});
      continue;
    }
    const keys=[address.parameterKey,...address.aliasParameterKeys??[]];
    if(new Set(keys).size!==keys.length)return null;
    for(const parameterKey of keys){
      const parameters=tables.get(address.consumerTemplateId)?.filter(p=>p.parameterKey===parameterKey);
      if(parameters?.length!==1)return null;
      const target=parameters[0]!.target;
      if(address.expectedParameterTargets){
        if(address.aliasParameterKeys?.length||!Array.isArray(target)||
          JSON.stringify(target)!==JSON.stringify(address.expectedParameterTargets)||
          JSON.stringify(target[address.targetMemberIndex])!==JSON.stringify(address.expectedTarget))return null;
      }else if(address.targetMemberIndex!==0||JSON.stringify(target)!==JSON.stringify(address.expectedTarget))return null;
    }
    addresses.push({consumerTemplateId:address.consumerTemplateId,parameterKey:address.parameterKey,
      targetMemberIndex:address.targetMemberIndex,targetTemplateId:address.targetTemplateId});
  }
  const selector={addresses};
  if(new TextEncoder().encode(JSON.stringify(selector)).length>1_048_320)return null;
  return {...input,inspectionSelector:{mode:"generatedOccurrenceInputs",selector}};
};

export type GeneratedOccurrenceInputInspectionResult = {
  selector: GeneratedOccurrenceInputSelector;
  status: "complete" | "partial" | "unavailable";
  /** Native scheduler's independently enumerated local execution contexts. */
  unavailableAddresses?:readonly number[];
  executionContexts?:readonly {addressIndex:number;runtimeConsumerId:string;consumerOccurrencePath:readonly {templateForGroupId:string;iterationIndex:number}[]}[];
  rows: readonly ({
    addressIndex: number;
    runtimeConsumerId: string;
    consumerOccurrencePath: readonly {templateForGroupId:string;iterationIndex:number}[];
  } & ({status:"unavailable"}|{status:"resolved";generatedElementId:string;
    targetOccurrencePath:readonly {templateForGroupId:string;iterationIndex:number}[]}))[];
};

const record=(value:unknown):value is Record<string,unknown>=>Boolean(value&&typeof value==="object"&&!Array.isArray(value)&&Object.getPrototypeOf(value)===Object.prototype);
const exactKeys=(value:Record<string,unknown>,keys:readonly string[])=>Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const id=(value:unknown):value is string=>typeof value==="string"&&value.length>0;
const index=(value:unknown):value is number=>typeof value==="number"&&Number.isSafeInteger(value)&&value>=0;
const path=(value:unknown):boolean=>Array.isArray(value)&&value.length<=20_000&&value.every(step=>record(step)&&
  exactKeys(step,["templateForGroupId","iterationIndex"])&&id(step.templateForGroupId)&&index(step.iterationIndex));

export const parseGeneratedOccurrenceInputInspectionResult=(value:unknown):GeneratedOccurrenceInputInspectionResult|undefined=>{
  if(!record(value)||!exactKeys(value,["selector","status","rows",...(value.executionContexts===undefined?[]:["executionContexts"]),...(value.unavailableAddresses===undefined?[]:["unavailableAddresses"])])||
     !record(value.selector)||!exactKeys(value.selector,["addresses"])||!Array.isArray(value.selector.addresses)||
     !value.selector.addresses.length||value.selector.addresses.length>1000||!Array.isArray(value.rows)||value.rows.length>20_000)return undefined;
  const addressKeys=new Set<string>();
  for(const address of value.selector.addresses){
    if(!record(address)||!exactKeys(address,["consumerTemplateId","parameterKey","targetMemberIndex","targetTemplateId",...(address.scalarVersion===undefined?[]:["scalarVersion"]),...(address.numericParameter===undefined?[]:["numericParameter"]),...(address.carryVersion===undefined?[]:["carryVersion"]),...(address.publicExport===undefined?[]:["publicExport"]),...(address.geometryValue===undefined?[]:["geometryValue"])])||
       !id(address.consumerTemplateId)||!id(address.parameterKey)||!index(address.targetMemberIndex)||address.targetMemberIndex>=20_000||!id(address.targetTemplateId)||
       address.consumerTemplateId===address.targetTemplateId)return undefined;
    if(address.geometryValue!==undefined){
      const geometry=address.geometryValue;
      const occurrence=record(geometry)?geometry.occurrence:null;
      if(address.scalarVersion!==undefined||address.numericParameter!==undefined||address.carryVersion!==undefined||address.publicExport!==undefined||
        address.targetMemberIndex!==0||!record(geometry)||!exactKeys(geometry,["occurrence","frameOwners"])||!Array.isArray(geometry.frameOwners)||geometry.frameOwners.length>256||!geometry.frameOwners.every(id)||new Set(geometry.frameOwners).size!==geometry.frameOwners.length||!record(occurrence)||
        !exactKeys(occurrence,["sourceStatementId","instancePath"])||!id(occurrence.sourceStatementId)||!Array.isArray(occurrence.instancePath)||
        occurrence.instancePath.length>256||!occurrence.instancePath.every(id)||
        geometryValueOccurrenceKey({sourceStatementId:occurrence.sourceStatementId,instancePath:occurrence.instancePath})!==address.consumerTemplateId)return undefined;
    }
    if(address.publicExport!==undefined){
      const exported=address.publicExport;
      const target=record(exported)?exported.target:null;
      if(address.scalarVersion!==undefined||address.numericParameter!==undefined||address.carryVersion!==undefined||
        address.targetMemberIndex!==0||!record(exported)||!exactKeys(exported,["sourceOrder","target"])||
        typeof exported.sourceOrder!=="number"||!Number.isFinite(exported.sourceOrder)||!record(target)||target.kind!=="forGroupOccurrence"||
        target.templateElementId!==address.targetTemplateId||!record(target.index)||
        typeof target.targetSourceOrder!=="number"||!Number.isFinite(target.targetSourceOrder)||exported.sourceOrder<=target.targetSourceOrder)return undefined;
    }
    if(address.scalarVersion!==undefined){
      const scalar=address.scalarVersion;
      if(!record(scalar)||!exactKeys(scalar,["bindingId","sourceOrder",...(scalar.localControl===undefined?[]:["localControl","loopOwners"])])||
         !id(scalar.bindingId)||!index(scalar.sourceOrder)||address.targetMemberIndex!==0)return undefined;
      if(scalar.localControl!==undefined){
        if(!record(scalar.localControl)||!Array.isArray(scalar.localControl.ownerChain)||!scalar.localControl.ownerChain.length||
           scalar.localControl.ownerChain.length>256||!Array.isArray(scalar.loopOwners)||scalar.loopOwners.length>256||
           !scalar.loopOwners.every(owner=>record(owner)&&exactKeys(owner,["ownerStatementId","templateForGroupId","scopeId","iterationBindingId"])&&
             id(owner.ownerStatementId)&&id(owner.templateForGroupId)&&id(owner.scopeId)&&id(owner.iterationBindingId)))return undefined;
      }
    }
    if(address.numericParameter!==undefined&&(!id(address.numericParameter)||address.scalarVersion!==undefined||address.carryVersion!==undefined||address.targetMemberIndex!==0))return undefined;
    if(address.carryVersion!==undefined){
      const carry=address.carryVersion;
      if(!record(carry)||!exactKeys(carry,["ownerStatementId","ownerTemplateId","bindingId","nextBindingId","nextSourceOrder","phase","ownerChain","loopOwners"])||
        address.scalarVersion!==undefined||address.numericParameter!==undefined||address.targetMemberIndex!==0||
        !id(carry.ownerStatementId)||!id(carry.ownerTemplateId)||!id(carry.bindingId)||!id(carry.nextBindingId)||!index(carry.nextSourceOrder)||
        carry.phase!=="seed"&&carry.phase!=="next"||!Array.isArray(carry.ownerChain)||!Array.isArray(carry.loopOwners)||
        carry.ownerChain.length!==carry.loopOwners.length||carry.ownerChain.length>256||
        !carry.ownerChain.every(owner=>record(owner)&&exactKeys(owner,["ownerStatementId","templateForGroupId"])&&id(owner.ownerStatementId)&&id(owner.templateForGroupId))||
        !carry.loopOwners.every(owner=>record(owner)&&exactKeys(owner,["ownerStatementId","templateForGroupId","scopeId","iterationBindingId",...(owner.generic===undefined?[]:["generic"])])&&
          id(owner.ownerStatementId)&&id(owner.templateForGroupId)&&id(owner.scopeId)&&id(owner.iterationBindingId)&&(owner.generic===undefined||owner.generic===true)))return undefined;
    }
    const key=JSON.stringify([address.consumerTemplateId,address.parameterKey,address.targetMemberIndex]);
    if(addressKeys.has(key))return undefined;addressKeys.add(key);
  }
  const rowKeys=new Set<string>(),covered=new Set<number>();
  let resolved=0, work=value.selector.addresses.length;
  for(const row of value.rows){
    if(!record(row)||!index(row.addressIndex)||row.addressIndex>=value.selector.addresses.length||
       !id(row.runtimeConsumerId)||!path(row.consumerOccurrencePath))return undefined;
    const base=["addressIndex","runtimeConsumerId","consumerOccurrencePath","status"];
    work+=1+(row.consumerOccurrencePath as unknown[]).length;
    if(row.status==="resolved"){
      if(!exactKeys(row,[...base,"generatedElementId","targetOccurrencePath"])||!id(row.generatedElementId)||
         !path(row.targetOccurrencePath)||!Array.isArray(row.targetOccurrencePath)||!row.targetOccurrencePath.length)return undefined;
      resolved++;
      work+=row.targetOccurrencePath.length;
    }else if(row.status!=="unavailable"||!exactKeys(row,base))return undefined;
    if(work>20_000)return undefined;
    const key=JSON.stringify([row.addressIndex,row.runtimeConsumerId]);
    if(rowKeys.has(key))return undefined;rowKeys.add(key);covered.add(row.addressIndex);
  }
  const localAddresses=new Set(value.selector.addresses.flatMap((a,i)=>
    record(a)&&(record(a.carryVersion)||record(a.scalarVersion)&&Array.isArray(a.scalarVersion.loopOwners)&&a.scalarVersion.loopOwners.length||record(a.geometryValue)&&Array.isArray(a.geometryValue.frameOwners)&&a.geometryValue.frameOwners.length)?[i]:[]));
  const unavailableAddresses=new Set<number>();
  if(value.unavailableAddresses!==undefined){
    if(!Array.isArray(value.unavailableAddresses)||!value.unavailableAddresses.length||value.unavailableAddresses.length>1000)return undefined;
    for(const address of value.unavailableAddresses){
      if(!index(address)||!localAddresses.has(address)||covered.has(address)||unavailableAddresses.has(address))return undefined;
      unavailableAddresses.add(address);covered.add(address);
    }
  }
  if(value.executionContexts!==undefined){
    if(!Array.isArray(value.executionContexts)||value.executionContexts.length>20_000)return undefined;
    const contexts=new Map<string,unknown>();
    for(const context of value.executionContexts){
      if(!record(context)||!exactKeys(context,["addressIndex","runtimeConsumerId","consumerOccurrencePath"])||
        !index(context.addressIndex)||!localAddresses.has(context.addressIndex)||!id(context.runtimeConsumerId)||!path(context.consumerOccurrencePath))return undefined;
      const key=JSON.stringify([context.addressIndex,context.runtimeConsumerId]);
      if(contexts.has(key))return undefined;
      contexts.set(key,context.consumerOccurrencePath);
      work+=1+(context.consumerOccurrencePath as unknown[]).length;
      if(work>20_000)return undefined;
    }
    for(const row of value.rows)if(record(row)&&index(row.addressIndex)&&localAddresses.has(row.addressIndex)){
      const key=JSON.stringify([row.addressIndex,row.runtimeConsumerId]);
      if(JSON.stringify(contexts.get(key))!==JSON.stringify(row.consumerOccurrencePath))return undefined;
      contexts.delete(key);
    }
    if(contexts.size)return undefined;
  }else if(value.rows.length&&[...localAddresses].some(address=>!unavailableAddresses.has(address)))return undefined;
  const expected=resolved===0?"unavailable":resolved===value.rows.length&&!unavailableAddresses.size?"complete":"partial";
  if(value.status!==expected||(value.rows.length||unavailableAddresses.size)&&covered.size!==value.selector.addresses.length)return undefined;
  if(new TextEncoder().encode(JSON.stringify(value)).length>1_048_576)return undefined;
  return value as GeneratedOccurrenceInputInspectionResult;
};

/** One closed request joins the existing terminal observer and selected
 * authored input observer. It does not request a schedule journal. */
export type LocalRangeGeneratedInputSelector = {
  localRange: LocalLoopInspectionSelector;
  generatedInput: GeneratedOccurrenceInputSelector;
};

export const prepareLocalRangeGeneratedInputInspection = (
  source: NonNullable<DslLocalRangeInspectionSite["generatedInput"]>, input: EvaluateDocumentInput
): EvaluateDocumentInput | null => {
  const { inspectionSelector, ...ordinary } = input;
  if (inspectionSelector?.mode!=="localRange") return null;
  const loop=inspectionSelector.selector;
  const selected=loop.selected;
  const addressed=prepareGeneratedOccurrenceInputInspection(source.proof,ordinary);
  if (addressed?.inspectionSelector?.mode!=="generatedOccurrenceInputs" ||
      !loop.requiresExecutionOrdering || loop.moduleInstanceId || loop.ancestor || loop.collection || loop.carryPhase ||
      selected.kind!=="const-name" || selected.valueType!=="number" || selected.targetPath.length ||
      addressed.inspectionSelector.selector.addresses.length!==1) return null;
  const address=addressed.inspectionSelector.selector.addresses[0]!;
  const owner=address.scalarVersion?.loopOwners;
  const lexical=selected.lexical;
  const proofAddress=source.proof.addresses[0];
  const property=lexical?.kind==="namespace" && !lexical.conditional && lexical.scopeId===`namespace:${lexical.ownerId}` &&
      source.proof.role==="geometry-property" &&
      address.parameterKey==='["property"]' && address.scalarVersion?.localControl?.scopeId===lexical.scopeId &&
      proofAddress?.expectedTarget.geometryType==="line" && proofAddress.expectedScalarInitializer?.kind==="geometryProperty" &&
      proofAddress.expectedScalarInitializer.property==="length" && proofAddress.expectedTarget.index?.kind==="reference" &&
      proofAddress.expectedTarget.index.bindingId===loop.iterationBindingId && proofAddress.expectedTarget.index.type?.kind==="number";
  const distance=!lexical&&address.parameterKey==='["geometryArg","0"]';
  if((!property&&!distance) || address.targetMemberIndex!==0 ||
     address.consumerTemplateId!==selected.statementId || address.scalarVersion?.bindingId!==selected.bindingId ||
     address.scalarVersion.sourceOrder!==selected.sourceOrder || owner?.length!==1 ||
     owner[0]?.templateForGroupId!==loop.ownerElementId || owner[0].ownerStatementId!==loop.ownerStatementId ||
     owner[0].scopeId!==loop.scopeId || owner[0].iterationBindingId!==loop.iterationBindingId || owner[0].generic ||
     source.producerId===loop.ownerElementId) return null;
  const selector={localRange:loop,generatedInput:addressed.inspectionSelector.selector};
  return new TextEncoder().encode(JSON.stringify(selector)).length<=1_048_320
    ? {...ordinary,inspectionSelector:{mode:"localRangeGeneratedInput",selector}} : null;
};

/** Consumes only the two parsed outputs of the same correlated native
 * invocation. No reconstruction of distance, length or an iteration expression. */
export const admitsLocalRangeGeneratedInputResult = (
  evaluation: EvaluationResult, selector: LocalRangeGeneratedInputSelector, producerId: string
): boolean => {
  const terminal=evaluation.localLoopInspectionResult, selected=evaluation.generatedOccurrenceInputInspectionResult;
  const generated=evaluation.forGroupGeneratedRows;
  const address=selector.generatedInput.addresses[0];
  if(!terminal || !selected || !generated || !address || selector.generatedInput.addresses.length!==1 ||
      !sameLocalLoopInspectionSelector(terminal.selector,selector.localRange) ||
      !equalFinite(selected.selector,selector.generatedInput) || terminal.status!=="complete" || terminal.failed || terminal.unreached ||
      selected.status!=="complete" || selected.unavailableAddresses?.length || !terminal.rows.length ||
      selected.rows.length!==terminal.rows.length || selected.executionContexts?.length!==terminal.rows.length ||
      evaluation.errors.length || generated.length+terminal.nodeCount+selected.rows.length*4>20_000 ||
      new TextEncoder().encode(JSON.stringify([terminal,selected])).length>1_048_576) return false;
  const local=selector.localRange.selected;
  if(local.kind!=="const-name" || local.valueType!=="number") return false;
  const lexical=local.lexical;
  const expectedKind=address.parameterKey==='["property"]'&&lexical?.kind==="namespace"&&!lexical.conditional&&
      lexical.scopeId===`namespace:${lexical.ownerId}`&&address.scalarVersion?.localControl?.scopeId===lexical.scopeId
    ?"line":address.parameterKey==='["geometryArg","0"]'&&!lexical?"point":undefined;
  if(!expectedKind)return false;
  const actualRows=new Map(selected.rows.map(row=>[row.runtimeConsumerId,row]));
  if(actualRows.size!==selected.rows.length) return false;
  const producers=new Map<string,typeof generated[number]>();
  for(const row of generated){
    if(row.templateElementId!==address.targetTemplateId) continue;
    if(producers.has(row.generatedElementId)) return false;
    producers.set(row.generatedElementId,row);
  }
  for(const row of terminal.rows){
    const consumer=JSON.stringify([address.consumerTemplateId,[row.ordinal]]);
    const actual=actualRows.get(consumer);
    if(row.route!=="ordered" || row.terminal!=="committed" || row.value.kind!=="number" || row.path || row.member ||
       !Number.isSafeInteger(row.binder) || row.binder<0 || !actual || actual.status!=="resolved" || actual.addressIndex!==0 ||
       !equalFinite(actual.consumerOccurrencePath,[{templateForGroupId:selector.localRange.ownerElementId,iterationIndex:row.ordinal}]) ||
       !equalFinite(actual.targetOccurrencePath,[{templateForGroupId:producerId,iterationIndex:row.binder}])) return false;
    const id=forGroupGeneratedElementId({forGroupId:producerId,templateElementId:address.targetTemplateId,iterationIndex:row.binder});
    const producer=producers.get(id);
    if(actual.generatedElementId!==id || !producer || producer.forGroupId!==producerId || producer.iterationIndex!==row.binder ||
       !equalFinite(producer.occurrencePath,actual.targetOccurrencePath) || (expectedKind==="line"&&producer.elementType!=="line") || evaluation.computedGeometry.get(id)?.kind!==expectedKind) return false;
    actualRows.delete(consumer);
  }
  return actualRows.size===0;
};
