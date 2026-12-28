import {
  createContainerDeclarationTemplatesLookup, sourceOwnerByRuntimeElementId,
  type CompiledDslDocument, type ContainerMembershipDeclaration,
  type SourceLexicalDeclaration, type SourceOwner
} from "@nuinuicad/nui-language";
import type { DocumentId } from "@nuinuicad/nui-language/workspace";
import type { CadElement, ElementId, EvaluationResult } from "../types/geometry";
import { canvasGeneratedSelectionEligibility, canvasPresentationEligibleElementIds } from "../geometry/canvasDrawingBounds";
import type { CanvasLayerPresentation } from "./canvasLayerPresentation";
import { indexGeneratedCanvasSelection, type GeneratedCanvasSelection, type GeneratedCanvasSelectionIndex } from "./generatedCanvasSelection";
import { prepareContainerMembershipFrameInventory, resolveContainerMembershipFrames, type ContainerMembershipFrame } from "./containerRevealMembership";
import { runtimeOccurrenceIdsFor } from "./runtimeOccurrence";

/** A logical selection subject, not an ElementId or an ordinary selection set.
 * The exact frame token is retired upon replacement of Canvas presentation. */
export type BelongingRangeSubject = Readonly<{
  key:string;
  frameToken:object;
  declaration:ContainerMembershipDeclaration;
  name:string;
  membership:ContainerMembershipFrame;
  /** Exact enclosing loop path of an iteration-local lexical range. */
  scopeOccurrencePath?:GeneratedCanvasSelection["occurrencePath"];
  /** Complete current evaluated membership for containment proof. */
  canonicalMemberIds:readonly ElementId[];
  /** The only members eligible for the current selection frame. */
  visibleMemberIds:readonly ElementId[];
}>;

export type BelongingRangeSelection =
  | {kind:"drawables";ordinaryIds:readonly ElementId[];generated:readonly GeneratedCanvasSelection[]}
  | {kind:"range";subject:BelongingRangeSubject};

export type BelongingRangeCandidates =
  | {status:"ready";candidates:readonly BelongingRangeSubject[]}
  | {status:"invalid";reason:"unavailable"|"stale"|"unprovedSelection"};

type SourceCatalog = {
  documentId?:DocumentId;
  statements:Readonly<CompiledDslDocument["statements"]>;
  statementIds:ReadonlyMap<number,string>;
  declarationsByIndex:ReadonlyMap<number,SourceLexicalDeclaration>;
};
const pathKey=(path:GeneratedCanvasSelection["occurrencePath"])=>JSON.stringify(path.map(step=>[step.templateForGroupId,step.iterationIndex]));
const declarationKey=(declaration:ContainerMembershipDeclaration)=>JSON.stringify([
  declaration.documentId??null,declaration.kind,declaration.statementId,declaration.statementIndex
]);
const structural=(subject:BelongingRangeSubject)=>subject.declaration.kind!=="geometrySet";

const declarationFor=(catalog:SourceCatalog,row:SourceLexicalDeclaration):ContainerMembershipDeclaration|null=>{
  const kind=row.kind==="extract"&&row.statement.kind==="extract"?row.statement.declaration:row.kind;
  if(kind!=="namespace"&&kind!=="geometrySet"&&kind!=="moduleInstance"&&kind!=="extract"&&kind!=="transformCopy")return null;
  return {kind,statementId:row.statementId,statementIndex:row.statementIndex,documentId:catalog.documentId};
};

/** One current compiler/evaluator membership inventory. Reuses the authored
 * #3302 membership/query and exact occurrence partition. It does not create
 * a second Source resolver, publish geometry or grant edit authority. */
export const createBelongingRangeSelectionIndex=({
  compiled,evaluation,frameToken,showCanvasPoints,canvasLayerPresentation,generatedSelectionTokens
}:{
  compiled:CompiledDslDocument;
  evaluation:EvaluationResult;
  frameToken:object;
  showCanvasPoints:boolean;
  canvasLayerPresentation?:CanvasLayerPresentation;
  /** Optional current render-issued selection tokens. Their visibility token
   * retires independently of a still-current evaluation frame. */
  generatedSelectionTokens?:GeneratedCanvasSelectionIndex;
})=>{
  const elements=compiled.document?.elements;
  const unavailable=():BelongingRangeCandidates=>({status:"invalid",reason:"unavailable"});
  if(!elements||!compiled.statementMap||!compiled.sourceLexicalNamespace||
      compiled.unassignedReferenceDraft||compiled.moduleRuntimeContext&&!compiled.moduleRuntimeContext.valid)
    return {subjects:[] as readonly BelongingRangeSubject[],resolve:unavailable};
  const rootId=compiled.moduleRuntimeContext?.rootDocumentId??compiled.moduleMaterialization?.rootDocumentId;
  const owners=sourceOwnerByRuntimeElementId({...compiled,statementMap:compiled.statementMap});
  const inventory=prepareContainerMembershipFrameInventory(elements,evaluation);
  if(inventory.prepared.malformedRows||inventory.byId.size!==elements.length)
    return {subjects:[] as readonly BelongingRangeSubject[],resolve:unavailable};

  const catalogs=new Map<DocumentId|undefined,SourceCatalog>();
  const addCatalog=(documentId:DocumentId|undefined,statements:Readonly<CompiledDslDocument["statements"]>,statementIds:ReadonlyMap<number,string>|undefined,rows:readonly SourceLexicalDeclaration[])=>{
    if(!statementIds)return;
    const declarationsByIndex=new Map<number,SourceLexicalDeclaration>();
    // Only actual authored scope/instance declarations are candidates.
    for(const row of rows){
      if(row.kind!=="namespace"&&row.kind!=="geometrySet"&&row.kind!=="moduleInstance"&&row.kind!=="extract")continue;
      if(statements[row.statementIndex]!==row.statement||statementIds.get(row.statementIndex)!==row.statementId||declarationsByIndex.has(row.statementIndex))return;
      declarationsByIndex.set(row.statementIndex,row);
    }
    catalogs.set(documentId,{documentId,statements,statementIds,declarationsByIndex});
  };
  addCatalog(rootId,compiled.statements,compiled.statementMap.statementIdByStatementIndex,compiled.sourceLexicalNamespace.allDeclarations);
  for(const [id,doc] of compiled.moduleRuntimeContext?.documentsById??[]){
    if(id===rootId)continue;
    addCatalog(id,doc.statements,doc.statementIdByStatementIndex,doc.sourceLexicalNamespace.allDeclarations);
  }
  if(!catalogs.has(rootId))return {subjects:[] as readonly BelongingRangeSubject[],resolve:unavailable};
  const presentation={elements,evaluation,showCanvasPoints,canvasLayerPresentation};
  const generatedIndex=indexGeneratedCanvasSelection({elements,evaluation,frame:frameToken});
  const visibleGenerated=canvasGeneratedSelectionEligibility(presentation,generatedIndex);
  const visibleOrdinary=canvasPresentationEligibleElementIds(presentation);
  const failed=new Set(evaluation.errors.map(error=>error.elementId));
  const active=(id:ElementId)=>evaluation.computedGeometry.get(id)?.elementId===id&&!failed.has(id)&&
    !evaluation.calculationOnlyElementIds?.has(id)&&!evaluation.conditionInactiveElementIds?.has(id)&&
    evaluation.effectiveEnabledElementIds?.has(id)!==false;
  const visible=(id:ElementId)=>visibleOrdinary.has(id)||visibleGenerated.has(id);
  const lookup=createContainerDeclarationTemplatesLookup(compiled);
  const controlKey=(documentId:DocumentId|undefined,statementId:string,statementIndex:number,instancePath:readonly string[])=>JSON.stringify([documentId??null,statementId,statementIndex,instancePath]);
  const controlOwners=new Map<string,ElementId|null>();
  for(const owner of owners.values()){
    if(inventory.byId.get(owner.runtimeElementId)?.type!=="forGroup")continue;
    const key=controlKey(owner.sourceDocumentId??rootId,owner.sourceStatementId,owner.sourceStatementIndex,
      owner.origin?.runtimeInstancePath??owner.origin?.instancePath??[]);
    controlOwners.set(key,controlOwners.has(key)?null:owner.runtimeElementId);
  }
  // Source Reveal deliberately retains a declaration-wide frame. Reverse
  // selection of a lexical declaration *inside* a loop instead proves its
  // concrete enclosing iteration from the exact control template and rows.
  const localScopeFrames=(catalog:SourceCatalog,row:SourceLexicalDeclaration,frame:ContainerMembershipFrame)=>{
    if(row.kind!=="namespace"&&row.kind!=="geometrySet")return [{membership:frame}];
    const ids:ElementId[]=[];
    const seen=new Set<number>([row.statementIndex]);
    let enclosure=row.statement.enclosing;
    while(enclosure){
      const index=enclosure.statementIndex,statement=catalog.statements[index];
      if(!statement||seen.has(index))return [];
      seen.add(index);
      if(statement.kind==="moduleDefinition")break;
      if(statement.kind==="element"&&statement.type==="forGroup"){
        const statementId=catalog.statementIds.get(index);
        const id=statementId&&controlOwners.get(controlKey(catalog.documentId,statementId,index,frame.instancePath));
        if(!id)return [];
        ids.unshift(id);
      }
      enclosure=statement.enclosing;
    }
    if(!ids.length)return [{membership:frame}];
    type Partition={scopeOccurrencePath:GeneratedCanvasSelection["occurrencePath"];indices:number[]};
    const partitions=new Map<string,Partition>();
    const external:{path:GeneratedCanvasSelection["occurrencePath"];index:number}[]=[];
    for(const [memberIndex,member] of frame.members.entries()){
      const path=member.generatedOccurrence?.occurrencePath??[];
      let cursor=0,last=-1;
      for(const [index,step] of path.entries()){
        if(step.templateForGroupId===ids[cursor]){last=index;cursor++;}
      }
      if(cursor!==ids.length){external.push({path,index:memberIndex});continue;}
      const local=path.slice(0,last+1),key=pathKey(local);
      const partition=partitions.get(key);
      if(partition)partition.indices.push(memberIndex);
      else partitions.set(key,{scopeOccurrencePath:local,indices:[memberIndex]});
    }
    if(!partitions.size||external.length&&row.kind!=="geometrySet")return [];
    // Index ancestor scopes once. A Group may include a static/outer-frame
    // authored member; only matching ancestor occurrences are shared.
    if(external.length){
      const ancestorPartitions=new Map<string,Partition[]>();
      for(const partition of partitions.values())for(let length=0;length<=partition.scopeOccurrencePath.length;length++){
        const key=pathKey(partition.scopeOccurrencePath.slice(0,length)),matches=ancestorPartitions.get(key);
        if(matches)matches.push(partition);else ancestorPartitions.set(key,[partition]);
      }
      for(const {path,index} of external){
        const matches=ancestorPartitions.get(pathKey(path));
        if(!matches)return [];
        for(const partition of matches)partition.indices.push(index);
      }
    }
    return [...partitions.values()].map(({scopeOccurrencePath,indices})=>({
      membership:{...frame,members:indices.sort((a,b)=>a-b).map(index=>frame.members[index]!)},
      scopeOccurrencePath
    }));
  };

  const subjects:BelongingRangeSubject[]=[];
  const subjectByKey=new Map<string,BelongingRangeSubject>();
  const byMember=new Map<ElementId,BelongingRangeSubject[]>();
  const concreteInstances=new Map<ElementId,BelongingRangeSubject>();
  for(const catalog of catalogs.values())for(const row of catalog.declarationsByIndex.values()){
    const declaration=declarationFor(catalog,row);
    if(!declaration)continue;
    const selection=lookup(declaration);
    if(selection.status!=="ready")continue;
    const members=resolveContainerMembershipFrames(selection,elements,evaluation,inventory);
    if(members.status!=="ready")continue;
    for(const frame of members.frames)for(const scoped of localScopeFrames(catalog,row,frame)){
      const {membership}=scoped;
      const scopeOccurrencePath="scopeOccurrencePath" in scoped?scoped.scopeOccurrencePath:undefined;
      const canonicalMemberIds=membership.members.map(member=>member.elementId).filter(active);
      const visibleMemberIds=canonicalMemberIds.filter(visible);
      if(!visibleMemberIds.length||new Set(canonicalMemberIds).size!==canonicalMemberIds.length)continue;
      const key=JSON.stringify([declarationKey(members.declaration),membership.instancePath,
        membership.owner?.runtimeElementId??null,pathKey(scopeOccurrencePath??membership.operationOccurrencePath??[])]);
      // Duplicate subjects are not silently merged. The current inventory
      // cannot prove which concrete owner is selected.
      if(subjectByKey.has(key))return {subjects:[] as readonly BelongingRangeSubject[],resolve:unavailable};
      const subject:BelongingRangeSubject={key,frameToken,declaration:members.declaration,name:row.name,
        membership,...(scopeOccurrencePath?{scopeOccurrencePath}:{}),canonicalMemberIds,visibleMemberIds};
      subjects.push(subject);subjectByKey.set(key,subject);
      if(subject.declaration.kind==="moduleInstance"&&membership.owner){
        const id=membership.owner.runtimeElementId;
        if(concreteInstances.has(id))return {subjects:[] as readonly BelongingRangeSubject[],resolve:unavailable};
        concreteInstances.set(id,subject);
      }
      for(const id of canonicalMemberIds){
        const group=byMember.get(id);
        if(group)group.push(subject);else byMember.set(id,[subject]);
      }
    }
  }

  // Structural ancestry is derived from source enclosure and actual Module
  // ancestors of the selected occurrence, never from coincidentally equal
  // memberships. Explicit Groups are separate, many-to-many associations.
  const buildStructuralChain=(elementId:ElementId):readonly BelongingRangeSubject[]|null=>{
    const row=inventory.prepared.rowsByGeneratedId.get(elementId);
    const template=inventory.byId.get(row?.templateElementId??elementId);
    if(!template||!owners.has(template.id)||row===null)return null;
    const actualIds=row?runtimeOccurrenceIdsFor(template,inventory.byId,row):undefined;
    if(row&&!actualIds)return null;
    const ancestors:CadElement[]=[];
    const seen=new Set<ElementId>([template.id]);
    let parentId=template.parentGroupId;
    while(parentId){
      const parent=inventory.byId.get(parentId);
      if(!parent||seen.has(parent.id))return null;
      seen.add(parent.id);
      if(parent.type==="moduleInstance")ancestors.push(parent);
      parentId=parent.parentGroupId;
    }
    const candidates=byMember.get(elementId)??[];
    const result:BelongingRangeSubject[]=[];
    const append=(declaration:ContainerMembershipDeclaration,actualOwnerId:ElementId|undefined)=>{
      const matches=candidates.filter(subject=>structural(subject)&&declarationKey(subject.declaration)===declarationKey(declaration)&&
        subject.membership.owner?.runtimeElementId===actualOwnerId);
      if(matches.length>1)return false;
      if(matches.length===1&&!result.includes(matches[0]!))result.push(matches[0]!);
      return true;
    };
    const sourceFor=(owner:SourceOwner)=>{
      const catalog=catalogs.get(owner.sourceDocumentId??rootId);
      return catalog&&catalog.statementIds.get(owner.sourceStatementIndex)===owner.sourceStatementId?catalog:null;
    };
    const appendLexical=(owner:SourceOwner,scopeOwnerId:ElementId|undefined)=>{
      const catalog=sourceFor(owner);
      if(!catalog)return false;
      const visited=new Set<number>([owner.sourceStatementIndex]);
      let enclosure=catalog.statements[owner.sourceStatementIndex]?.enclosing;
      while(enclosure){
        const index=enclosure.statementIndex,statement=catalog.statements[index];
        if(!statement||visited.has(index))return false;
        visited.add(index);
        if(statement.kind==="moduleDefinition")break;
        if(statement.kind==="namespace"||statement.kind==="extract"){
          const row=catalog.declarationsByIndex.get(index);
          const declaration=row&&declarationFor(catalog,row);
          if(!declaration||!append(declaration,scopeOwnerId))return false;
        }
        enclosure=statement.enclosing;
      }
      return true;
    };
    const actual=(element:CadElement|undefined)=>element?(actualIds?actualIds.get(element.id):element.id):undefined;
    if(!appendLexical(owners.get(template.id)!,actual(ancestors[0])))return null;
    for(const [index,ancestor] of ancestors.entries()){
      const owner=owners.get(ancestor.id),catalog=owner&&sourceFor(owner);
      const declarationRow=owner&&catalog?.declarationsByIndex.get(owner.sourceStatementIndex);
      const declaration=declarationRow&&catalog&&declarationFor(catalog,declarationRow);
      if(!owner||!declaration||declaration.kind!=="moduleInstance"||!append(declaration,actual(ancestor))||
          !appendLexical(owner,actual(ancestors[index+1])))return null;
    }
    return result;
  };

  const structuralChains=new Map<ElementId,readonly BelongingRangeSubject[]|null>();
  const structuralChain=(id:ElementId)=>{
    if(!structuralChains.has(id))structuralChains.set(id,buildStructuralChain(id));
    return structuralChains.get(id)??null;
  };
  const resolve=(selection:BelongingRangeSelection):BelongingRangeCandidates=>{
    const bad=():BelongingRangeCandidates=>({status:"invalid",reason:"unprovedSelection"});
    let selected:readonly ElementId[];
    let repeated=false;
    if(selection.kind==="range"){
      const current=subjectByKey.get(selection.subject.key);
      if(selection.subject.frameToken!==frameToken||current!==selection.subject)return{status:"invalid",reason:"stale"};
      selected=current.canonicalMemberIds;repeated=true;
    }else{
      const ids=new Set<ElementId>();
      const explicitIds=new Set<ElementId>();
      for(const id of selection.ordinaryIds){
        if(explicitIds.has(id))return bad();
        explicitIds.add(id);
        if(!owners.has(id))return bad();
        if(inventory.byId.get(id)?.type==="moduleInstance"){
          // The existing ordinary Instance selection is already a concrete
          // range. Its membership is for containment only, not a new editor
          // selection set, and the next candidate must strictly enclose it.
          const instance=concreteInstances.get(id);
          if(!instance)return bad();
          instance.canonicalMemberIds.forEach(member=>ids.add(member));
          repeated=true;
        }else{
          if(!visibleOrdinary.has(id)||!active(id))return bad();
          ids.add(id);
        }
      }
      for(const token of selection.generated){
        if(explicitIds.has(token.generatedElementId))return bad();
        explicitIds.add(token.generatedElementId);
        const current=visibleGenerated.get(token.generatedElementId);
        if(token.frame!==frameToken)return{status:"invalid",reason:"stale"};
        if(!current||current.templateElementId!==token.templateElementId||current.elementType!==token.elementType||
            current.ordinal!==token.ordinal||pathKey(current.occurrencePath)!==pathKey(token.occurrencePath))return bad();
        if(generatedSelectionTokens){
          const issued=generatedSelectionTokens.get(token.generatedElementId);
          if(!issued?.visibilityToken||issued.visibilityToken!==token.visibilityToken||issued.frame!==frameToken||
              issued.generatedElementId!==token.generatedElementId||issued.templateElementId!==current.templateElementId||
              issued.ordinal!==current.ordinal||pathKey(issued.occurrencePath)!==pathKey(current.occurrencePath))return{status:"invalid",reason:"stale"};
        }
        ids.add(token.generatedElementId);
      }
      selected=[...ids];
    }
    if(!selected.length)return{status:"ready",candidates:[]};
    const common=new Set(byMember.get(selected[0]!)??[]);
    for(const id of selected.slice(1)){
      const membership=new Set(byMember.get(id)??[]);
      for(const subject of common)if(!membership.has(subject))common.delete(subject);
    }
    if(repeated)for(const subject of common)
      if(subject.canonicalMemberIds.length<=selected.length)common.delete(subject);
    const chains=selected.map(structuralChain);
    if(chains.some(chain=>chain===null))return bad();
    const nearest=chains.map(chain=>chain!.find(subject=>common.has(subject)));
    const nearestStructural=nearest[0];
    if(nearest.some(subject=>subject!==nearestStructural))return bad();
    const groups=[...common].filter(subject=>!structural(subject));
    return {status:"ready",candidates:[...(nearestStructural?[nearestStructural]:[]),...groups]};
  };
  return {subjects,resolve};
};
