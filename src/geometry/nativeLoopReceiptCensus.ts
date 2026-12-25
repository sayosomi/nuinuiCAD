import { elementDisplayName, elementTypesWithoutOwnDrawableGeometry, isGroupElement, type CadElement } from "@nuinuicad/nui-language";
import type { ForGroupGeneratedRow } from "./evaluationTypes";
import { forGroupGeneratedElementId, forGroupIterationLabel, forGroupOwnedTemplateElements, forGroupTemplateDescendantIds } from "./forGroupExpansion";
import { equalFinite } from "./runtimePublicationEquality";
import type { NativeScheduleEvent, NativeScheduleReceipt } from "../node/nativeScheduleReceipt";

/** Loop-only roster proof from the exact compiler template tree and a verified
 * native control receipt. The caller supplies the independently established
 * active root and generated control owners, not the response's own enabled
 * set. Member bounds, branch decisions, carry values and other publication
 * channels have separate proof owners; this function never certifies them. */
type LoopEnter=Extract<NativeScheduleEvent,{kind:"loopEnter"}>;
type ExpectedInvocation=Pick<LoopEnter,"iterationBindingId"|"source"|"members">;
export const verifyNativeLoopReceiptCensus=(input:{
  elements:CadElement[];receipt:NativeScheduleReceipt;rows:readonly ForGroupGeneratedRow[];
  sourceEnabled:ReadonlySet<string>;activeInvocation:(runtimeId:string)=>boolean;
  // The typed compiler/control owner must supply these independently of the
  // journal. No default that lets a caller use the published members as an
  // expected count or silently accept a same-sized different collection.
  expectedInvocation:(template:CadElement,runtimeId:string,path:ForGroupGeneratedRow["occurrencePath"])=>ExpectedInvocation|undefined;
})=>{
  const {elements,receipt,rows,sourceEnabled,activeInvocation,expectedInvocation}=input;
  if(receipt.status!=="complete"||!receipt.coverage.includes("loopInvocation"))return {status:"incomplete" as const};
  const templates=new Map(elements.map(element=>[element.id,element]));
  if(templates.size!==elements.length)return {status:"mismatch" as const,reason:"compiler-identity"};
  const loopDescendants=forGroupTemplateDescendantIds(elements);
  const enters=new Map(receipt.events.flatMap(event=>event.kind==="loopEnter"?[[event.runtimeForGroupId,event] as const]:[]));
  const completed=new Set(receipt.events.flatMap(event=>event.kind==="loopExit"&&event.completed?[event.invocationId]:[]));
  const consumed=new Set<string>(),expectedRows=new Map<string,ForGroupGeneratedRow>();
  const visit=(template:CadElement,runtimeId:string,path:ForGroupGeneratedRow["occurrencePath"]):boolean=>{
    const enter=enters.get(runtimeId);
    if(!activeInvocation(runtimeId))return !enter;
    if(!enter||consumed.has(runtimeId)||!completed.has(enter.invocationId)||enter.templateForGroupId!==template.id||
      !equalFinite(enter.ancestorOccurrencePath,path)||template.type!=="forGroup")return false;
    const expected=expectedInvocation(template,runtimeId,path);
    if(!expected||expected.iterationBindingId!==enter.iterationBindingId||
      !equalFinite(expected.source,enter.source)||!equalFinite(expected.members,enter.members))return false;
    if(template.iterationSourceValueId){
      if(enter.source.kind!=="collection"||enter.source.valueId!==template.iterationSourceValueId||
         !equalFinite(enter.source.elementValueType,template.iterationElementValueType))return false;
    }else if(enter.source.kind!=="range")return false;
    consumed.add(runtimeId);
    const variableName=template.variableName.trim()||"i",members=forGroupOwnedTemplateElements(elements,template.id);
    for(const member of enter.members){
      const iterationIndex=member.ordinal,variableValue=member.variableValue;
      const occurrencePath=[...path,{templateForGroupId:template.id,iterationIndex}];
      for(const child of members){
        if(!sourceEnabled.has(child.id))continue;
        const generatedElementId=forGroupGeneratedElementId({forGroupId:runtimeId,templateElementId:child.id,iterationIndex});
        if(child.type==="forGroup"){
          if(!visit(child,generatedElementId,occurrencePath))return false;
        }else if(!isGroupElement(child)){
          if(expectedRows.has(generatedElementId))return false;
          const name=elementTypesWithoutOwnDrawableGeometry.has(child.type)?"":`[${forGroupIterationLabel(variableName,variableValue)}] ${child.name}`;
          expectedRows.set(generatedElementId,{forGroupId:runtimeId,templateElementId:child.id,generatedElementId,
            iterationIndex,occurrencePath,variableName,variableValue,elementName:elementDisplayName({...child,id:generatedElementId,name}),elementType:child.type});
        }
      }
    }
    return true;
  };
  for(const loop of elements){
    if(loop.type!=="forGroup"||loopDescendants.has(loop.id))continue;
    if(sourceEnabled.has(loop.id)&&!visit(loop,loop.id,[]))return {status:"mismatch" as const,reason:"invocation-roster"};
  }
  if(consumed.size!==enters.size)return {status:"mismatch" as const,reason:"unexpected-invocation"};
  const actual=new Map(rows.map(row=>[row.generatedElementId,row]));
  if(actual.size!==rows.length||!equalFinite(expectedRows,actual))return {status:"mismatch" as const,reason:"generated-roster"};
  const expectedOrder=receipt.events.flatMap(event=>event.kind==="generatedRow"?[event.generatedElementId]:[]);
  if(!equalFinite(expectedOrder,rows.map(row=>row.generatedElementId)))return {status:"mismatch" as const,reason:"generated-order"};

  return {status:"loop-roster-matches" as const,rows:expectedRows};
};
