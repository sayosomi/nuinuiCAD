import {
  runtimeAncestors, prepareDrawableOccurrenceInventory, selectContainerMembershipOccurrences,
  type ContainerMembershipDeclaration, type ContainerTemplateMembershipSelection,
  type DrawableSelectionOccurrence, type DrawableSourceMember, type DrawableTemplateOwner, type SourceOwner
} from "@nuinuicad/nui-language";
import type { CadElement, ElementId, EvaluationResult, ForGroupGeneratedRow } from "../types/geometry";
import { runtimeOccurrenceIdsFor } from "./runtimeOccurrence";

export type ContainerFrameOwner = {
  templateElementId:ElementId;
  /** Real evaluated Module call identity. No logical Group/Namespace ID is
   * represented as a drawing or a selection element. */
  runtimeElementId:ElementId;
  generatedOccurrence?:ForGroupGeneratedRow;
  ordinal?:number;
};
export type ContainerMembershipFrame<O extends DrawableTemplateOwner=SourceOwner> = {
  instancePath:readonly string[];
  owner?:ContainerFrameOwner;
  /** Actual enclosing iteration path of a generated source-only operation. */
  operationOccurrencePath?:readonly ForGroupGeneratedRow["occurrencePath"][number][];
  members:readonly DrawableSelectionOccurrence<DrawableSourceMember,O>[];
};
export type ContainerMembershipFrames<O extends DrawableTemplateOwner=SourceOwner> =
  | {status:"ready";declaration:ContainerMembershipDeclaration;frames:readonly ContainerMembershipFrame<O>[]}
  | {status:"invalid";reason:"unavailable"|"wrongContext"|"unresolvedPublicMember"|"missingTemplate"|"missingOccurrenceOrder"|"unprovedOccurrence"};

export const prepareContainerMembershipFrameInventory=(elements:readonly CadElement[],evaluation:EvaluationResult)=>{
  const byId=new Map(elements.map(element=>[element.id,element]));
  const prepared=prepareDrawableOccurrenceInventory<ForGroupGeneratedRow>(evaluation);
  const generatedAncestry=new Map<ForGroupGeneratedRow,ReturnType<typeof runtimeOccurrenceIdsFor>>();
  const ordinaryAncestry=new Map<ElementId,ReadonlySet<ElementId>>();
  const generatedAncestors=(template:CadElement,row:ForGroupGeneratedRow)=>{
    if(!generatedAncestry.has(row))generatedAncestry.set(row,runtimeOccurrenceIdsFor(template,byId,row));
    return generatedAncestry.get(row)??null;
  };
  const ordinaryAncestors=(template:CadElement)=>{
    if(!ordinaryAncestry.has(template.id))ordinaryAncestry.set(template.id,new Set(runtimeAncestors(byId,template).map(ancestor=>ancestor.id)));
    return ordinaryAncestry.get(template.id)!;
  };
  return {elements,evaluation,byId,prepared,generatedAncestors,ordinaryAncestors};
};
export type ContainerMembershipFrameInventory=ReturnType<typeof prepareContainerMembershipFrameInventory>;

const rejected=():Extract<ContainerMembershipFrames,{status:"invalid"}>=>({status:"invalid",reason:"unprovedOccurrence"});

/**
 * Partition the already proven authored membership plan into exact concrete
 * Module invocations, using the evaluator's actual rows and canonical
 * occurrence ancestry. A root Group/Namespace remains one aggregate even
 * when it names multiple calls. This is presentation membership only:
 * visibility/error/currentness, shape and edit authority remain with the
 * current Canvas presentation consumers.
 */
export const resolveContainerMembershipFrames=<O extends DrawableTemplateOwner>(
  selection:ContainerTemplateMembershipSelection<O>,elements:readonly CadElement[],evaluation:EvaluationResult,
  inventory=prepareContainerMembershipFrameInventory(elements,evaluation)
):ContainerMembershipFrames<O>=>{
  if(selection.status!=="ready")return selection;
  if(inventory.elements!==elements||inventory.evaluation!==evaluation)return rejected();
  const {byId,prepared}=inventory;
  if(byId.size!==elements.length)return rejected();
  if(prepared.malformedRows)return rejected();
  const {rowsByGeneratedId:byGeneratedId,rowsByTemplate:generatedRowsByTemplate}=prepared;

  const frames:ContainerMembershipFrame<O>[]=[];
  const seenOwners=new Set<ElementId>();
  for(const context of selection.contexts){
    const occurrences=selectContainerMembershipOccurrences(context.selection,prepared);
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
          !inventory.generatedAncestors(ownerTemplate,row))return rejected();
        owners.set(row.generatedElementId,{templateElementId:ownerTemplate.id,runtimeElementId:row.generatedElementId,
          generatedOccurrence:row,ordinal});
      }
    }

    const aggregate:DrawableSelectionOccurrence<DrawableSourceMember,O>[]=[];
    const partition=new Map<ElementId,DrawableSelectionOccurrence<DrawableSourceMember,O>[]>();
    for(const occurrence of occurrences.members){
      const template=byId.get(occurrence.templateElementId);
      if(!template||occurrence.owner.runtimeElementId!==template.id)return rejected();
      if(evaluation.calculationOnlyElementIds?.has(occurrence.elementId)||evaluation.calculationOnlyElementIds?.has(template.id))continue;
      let actualOwnerId:ElementId|undefined;
      if(occurrence.generatedOccurrence){
        const row=byGeneratedId.get(occurrence.elementId);
        if(!row||row!==occurrence.generatedOccurrence||byId.has(occurrence.elementId))return rejected();
        const ancestry=inventory.generatedAncestors(template,row);
        if(!ancestry)return rejected();
        actualOwnerId=ownerTemplateId?ancestry.get(ownerTemplateId):undefined;
      }else{
        if(occurrence.elementId!==template.id||byGeneratedId.has(occurrence.elementId))return rejected();
        if(ownerTemplateId!==undefined){
          if(!inventory.ordinaryAncestors(template).has(ownerTemplateId))return rejected();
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
  if(selection.declaration.kind==="extract"||selection.declaration.kind==="transformCopy"){
    const operationFrames:ContainerMembershipFrame<O>[]=[];
    for(const frame of frames){
      const partitions=new Map<string,{path:readonly ForGroupGeneratedRow["occurrencePath"][number][];members:DrawableSelectionOccurrence<DrawableSourceMember,O>[]}>();
      for(const member of frame.members){
        const path=member.generatedOccurrence?.occurrencePath??[];
        const key=JSON.stringify(path.map(step=>[step.templateForGroupId,step.iterationIndex]));
        const previous=partitions.get(key);
        if(previous)previous.members.push(member);
        else partitions.set(key,{path,members:[member]});
      }
      for(const {path,members} of partitions.values())operationFrames.push({...frame,operationOccurrencePath:path,members});
    }
    return{status:"ready",declaration:selection.declaration,frames:operationFrames};
  }
  return{status:"ready",declaration:selection.declaration,frames};
};
