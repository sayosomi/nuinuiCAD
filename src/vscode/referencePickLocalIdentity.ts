import { sourceOwnerForRuntimeElementId, type CompiledDslDocument } from "@nuinuicad/nui-language";
import type { EvaluationResult } from "../types/geometry";

/** Cross-compiler identity for the same exact normalized root. Stable IDs
 * belong to each compiler; physical authored statements, static call paths
 * and evaluated generated occurrence ordinals supply the correspondence. */
export const indexLocalPickIdentities = (compiled:CompiledDslDocument,evaluation:EvaluationResult) => {
  const map=compiled.statementMap;
  if(!map||!compiled.document||map.sourceRevision!==compiled.spans.sourceMap.sourceRevision)return null;
  const elements=new Map(compiled.document.elements.map(element=>[element.id,element]));
  const generated=new Map<string,NonNullable<EvaluationResult["forGroupGeneratedRows"]>[number]>();
  for(const row of evaluation.forGroupGeneratedRows??[]){
    if(generated.has(row.generatedElementId))return null;
    generated.set(row.generatedElementId,row);
  }
  const rootId=compiled.moduleRuntimeContext?.rootDocumentId??compiled.moduleMaterialization?.rootDocumentId;
  const authored=(id:string)=>{
    const owner=sourceOwnerForRuntimeElementId({...compiled,statementMap:map},id);
    const element=elements.get(id);
    if(!owner||!element||owner.sourceDocumentId&&owner.sourceDocumentId!==rootId)return null;
    const statement=compiled.statements[owner.sourceStatementIndex];
    if(!statement||statement.documentRange.sourceRevision!==map.sourceRevision)return null;
    const path:number[]=[];
    for(const call of owner.origin?.instancePath??[]){
      const index=map.statementIndexByStatementId?.get(call);
      if(index===undefined||compiled.statements[index]?.kind!=="moduleInstance")return null;
      path.push(index);
    }
    return {kind:owner.kind,index:owner.sourceStatementIndex,range:[statement.documentRange.from,statement.documentRange.to],
      type:element.type,path};
  };
  const keys=new Map<string,string>(),idsByKey=new Map<string,string[]>();
  for(const id of [...elements.keys(),...generated.keys()]){
    const row=generated.get(id);
    const owner=authored(row?.templateElementId??id);
    if(!owner)continue;
    const occurrence=row?.occurrencePath.map(step=>{
      const group=authored(step.templateForGroupId);
      return group?.type==="forGroup"?{group,iteration:step.iterationIndex}:null;
    });
    if(occurrence?.some(step=>!step)||row&&row.elementType!==owner.type)continue;
    const key=JSON.stringify({owner,occurrence:occurrence??null,index:row?.iterationIndex??null});
    keys.set(id,key);
    const ids=idsByKey.get(key)??[];
    ids.push(id);idsByKey.set(key,ids);
  }
  return {
    keyFor:(elementId:string)=>keys.get(elementId),
    uniqueIdFor:(key:string)=>{const ids=idsByKey.get(key);return ids?.length===1?ids[0]:undefined;}
  };
};
