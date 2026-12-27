import type { EvaluateDocumentInput } from "./rustEvaluationInput";
import {numericBindingRuntimeEntryFor} from "./numericBindingRuntime";
import {selectedScalarGeneratedIndexAtPath,type GeneratedOccurrenceInputProof} from "@nuinuicad/nui-language";

export type GeneratedOccurrenceInputSelector = {
  addresses: readonly Pick<GeneratedOccurrenceInputProof["addresses"][number],"consumerTemplateId"|"parameterKey"|"targetMemberIndex"|"targetTemplateId"|"scalarVersion"|"numericParameter">[];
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
    if(address.scalarVersion){
      if(address.numericParameter!==undefined)return null;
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
    if(!record(address)||!exactKeys(address,["consumerTemplateId","parameterKey","targetMemberIndex","targetTemplateId",...(address.scalarVersion===undefined?[]:["scalarVersion"]),...(address.numericParameter===undefined?[]:["numericParameter"])])||
       !id(address.consumerTemplateId)||!id(address.parameterKey)||!index(address.targetMemberIndex)||address.targetMemberIndex>=20_000||!id(address.targetTemplateId)||
       address.consumerTemplateId===address.targetTemplateId)return undefined;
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
    if(address.numericParameter!==undefined&&(!id(address.numericParameter)||address.scalarVersion!==undefined||address.targetMemberIndex!==0))return undefined;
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
    record(a)&&record(a.scalarVersion)&&Array.isArray(a.scalarVersion.loopOwners)&&a.scalarVersion.loopOwners.length?[i]:[]));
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
