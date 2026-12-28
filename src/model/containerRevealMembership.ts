import {
  runtimeAncestors, selectContainerMembershipOccurrences,
  type ContainerMembershipDeclaration, type ContainerTemplateMembershipSelection,
  type DrawableSelectionOccurrence, type DrawableSourceMember
} from "@nuinuicad/nui-language";
import type { CadElement, ElementId, EvaluationResult, ForGroupGeneratedRow } from "../types/geometry";
import { generatedOccurrenceRowsWithOrdinals, runtimeOccurrenceIdsFor } from "./runtimeOccurrence";

export type ContainerFrameOwner = {
  templateElementId:ElementId;
  /** Real evaluated Module call identity. No logical Group/Namespace ID is
   * represented as a drawing or a selection element. */
  runtimeElementId:ElementId;
  generatedOccurrence?:ForGroupGeneratedRow;
  ordinal?:number;
};
export type ContainerMembershipFrame = {
  instancePath:readonly string[];
  owner?:ContainerFrameOwner;
  members:readonly DrawableSelectionOccurrence<DrawableSourceMember>[];
};
export type ContainerMembershipFrames =
  | {status:"ready";declaration:ContainerMembershipDeclaration;frames:readonly ContainerMembershipFrame[]}
  | {status:"invalid";reason:"unavailable"|"wrongContext"|"unresolvedPublicMember"|"missingTemplate"|"missingOccurrenceOrder"|"unprovedOccurrence"};

const rejected=():ContainerMembershipFrames=>({status:"invalid",reason:"unprovedOccurrence"});

/**
 * Partition the already proven authored membership plan into exact concrete
 * Module invocations, using the evaluator's actual rows and canonical
 * occurrence ancestry. A root Group/Namespace remains one aggregate even
 * when it names multiple calls. This is presentation membership only:
 * visibility/error/currentness, shape and edit authority remain with the
 * current Canvas presentation consumers.
 */
export const resolveContainerMembershipFrames=(
  selection:ContainerTemplateMembershipSelection,elements:readonly CadElement[],evaluation:EvaluationResult
):ContainerMembershipFrames=>{
  if(selection.status!=="ready")return selection;
  const byId=new Map(elements.map(element=>[element.id,element]));
  if(byId.size!==elements.length)return rejected();
  const byGeneratedId=new Map<ElementId,ForGroupGeneratedRow|null>();
  const generatedRowsByTemplate=new Map<ElementId,{row:ForGroupGeneratedRow;ordinal:number}[]>();
  for(const occurrence of generatedOccurrenceRowsWithOrdinals(evaluation.forGroupGeneratedRows)){
    const {row}=occurrence;
    if(!row.generatedElementId||!row.templateElementId)return rejected();
    byGeneratedId.set(row.generatedElementId,byGeneratedId.has(row.generatedElementId)?null:row);
    const rows=generatedRowsByTemplate.get(row.templateElementId);
    if(rows)rows.push(occurrence);else generatedRowsByTemplate.set(row.templateElementId,[occurrence]);
  }

  const frames:ContainerMembershipFrame[]=[];
  const seenOwners=new Set<ElementId>();
  for(const context of selection.contexts){
    const occurrences=selectContainerMembershipOccurrences(context.selection,evaluation);
    if(occurrences.status!=="ready")return occurrences;
    // An authored Group/Namespace has no drawable instance; its root
    // membership is a single aggregate of precisely the admitted members.
    const ownerTemplateId=context.frameOwnerTemplateId;
    const ownerTemplate=ownerTemplateId===undefined?undefined:byId.get(ownerTemplateId);
    if(ownerTemplateId!==undefined&&ownerTemplate?.type!=="moduleInstance")return rejected();
    if(ownerTemplateId===undefined&&(selection.declaration.kind==="moduleInstance"||
      selection.contexts.length!==1||context.instancePath.length))return rejected();
    const owners=new Map<ElementId,ContainerFrameOwner>();
    if(ownerTemplate){
      const rows=generatedRowsByTemplate.get(ownerTemplate.id)??[];
      if(!rows.length)owners.set(ownerTemplate.id,{templateElementId:ownerTemplate.id,runtimeElementId:ownerTemplate.id});
      for(const {row,ordinal} of rows){
        if(byGeneratedId.get(row.generatedElementId)!==row||byId.has(row.generatedElementId)||
          !runtimeOccurrenceIdsFor(ownerTemplate,byId,row))return rejected();
        owners.set(row.generatedElementId,{templateElementId:ownerTemplate.id,runtimeElementId:row.generatedElementId,
          generatedOccurrence:row,ordinal});
      }
    }

    const aggregate:DrawableSelectionOccurrence<DrawableSourceMember>[]=[];
    const partition=new Map<ElementId,DrawableSelectionOccurrence<DrawableSourceMember>[]>();
    for(const occurrence of occurrences.members){
      const template=byId.get(occurrence.templateElementId);
      if(!template||occurrence.owner.runtimeElementId!==template.id)return rejected();
      if(evaluation.calculationOnlyElementIds?.has(occurrence.elementId)||evaluation.calculationOnlyElementIds?.has(template.id))continue;
      let actualOwnerId:ElementId|undefined;
      if(occurrence.generatedOccurrence){
        const row=byGeneratedId.get(occurrence.elementId);
        if(!row||row!==occurrence.generatedOccurrence||byId.has(occurrence.elementId))return rejected();
        const ancestry=runtimeOccurrenceIdsFor(template,byId,row);
        if(!ancestry)return rejected();
        actualOwnerId=ownerTemplateId?ancestry.get(ownerTemplateId):undefined;
      }else{
        if(occurrence.elementId!==template.id||byGeneratedId.has(occurrence.elementId))return rejected();
        if(ownerTemplateId!==undefined){
          if(!runtimeAncestors(byId,template).some(ancestor=>ancestor.id===ownerTemplateId))return rejected();
          actualOwnerId=ownerTemplateId;
        }
      }
      if(ownerTemplateId===undefined){
        aggregate.push(occurrence);
      }else{
        if(!actualOwnerId||!owners.has(actualOwnerId))return rejected();
        const members=partition.get(actualOwnerId);
        if(members)members.push(occurrence);else partition.set(actualOwnerId,[occurrence]);
      }
    }
    if(ownerTemplateId===undefined){
      if(aggregate.length)frames.push({instancePath:context.instancePath,members:aggregate});
    }else{
      // Real Module occurrence order is independent of a particular Group's
      // authored selector order. Each frame retains the canonical member order.
      for(const [id,owner] of owners){
        if(seenOwners.has(id))return rejected();
        seenOwners.add(id);
        const members=partition.get(id);
        if(members?.length&&!evaluation.calculationOnlyElementIds?.has(id)&&
          !evaluation.calculationOnlyElementIds?.has(owner.templateElementId))frames.push({instancePath:context.instancePath,owner,members});
      }
    }
  }
  return{status:"ready",declaration:selection.declaration,frames};
};
