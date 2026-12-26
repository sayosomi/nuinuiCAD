import { elementTypeCategories,type CadElement,type ElementId } from "../types/geometry";
import type { CompiledDslDocument } from "./dslDocument";
import type { DslSemanticOccurrence } from "./dslSemanticOccurrenceIndex";
import { sourceOwnerByRuntimeElementId,type SourceOwner } from "./sourceOwnership";

export const isSupportedNamedGeometry=(element:CadElement|undefined):element is CadElement=>
  Boolean(element&&element.name.trim().length>0&&
    (elementTypeCategories[element.type]==="point"||elementTypeCategories[element.type]==="line"));

/** Check the authored scope in the defining document, not in the caller at
 * a coincident statement index. An unavailable defining document is unknown. */
export const isInsideGeneratedForGroup=(compiled:CompiledDslDocument,owner:SourceOwner):boolean=>{
  const rootId=compiled.moduleRuntimeContext?.rootDocumentId??compiled.moduleMaterialization?.rootDocumentId;
  const statements=owner.sourceDocumentId&&owner.sourceDocumentId!==rootId
    ? compiled.moduleRuntimeContext?.documentFor(owner.sourceDocumentId)?.statements
    : compiled.statements;
  if(!statements?.[owner.sourceStatementIndex])return true;
  let enclosing=statements[owner.sourceStatementIndex]!.enclosing??null;
  while(enclosing){
    const statement=statements[enclosing.statementIndex];
    if(!statement)return true;
    if(statement.kind==="element"&&statement.type==="forGroup")return true;
    enclosing=statement.enclosing;
  }
  return false;
};

/** Use the same document-qualified authored owners for direct and prepared
 * Source Hover. Runtime multiplicity is independent of the source spelling;
 * a generated or ambiguous owner never borrows the first runtime geometry. */
export const createGeometryHoverOwnership=(compiled:CompiledDslDocument|undefined,occurrences:readonly DslSemanticOccurrence[]=[])=>{
  const rootId=compiled?.moduleRuntimeContext?.rootDocumentId??compiled?.moduleMaterialization?.rootDocumentId;
  const owners=compiled?.statementMap?sourceOwnerByRuntimeElementId({...compiled,statementMap:compiled.statementMap}):new Map<ElementId,SourceOwner>();
  const key=(owner:SourceOwner)=>JSON.stringify([owner.sourceDocumentId??rootId??null,owner.sourceStatementId]);
  const currentRoot=(owner:SourceOwner)=>!owner.sourceDocumentId||owner.sourceDocumentId===rootId;
  const uniqueByOwner=new Map<string,ElementId|null>();
  for(const owner of owners.values()){
    const id=key(owner),prior=uniqueByOwner.get(id);
    uniqueByOwner.set(id,prior===undefined||prior===owner.runtimeElementId?owner.runtimeElementId:null);
  }
  const elements=new Map(compiled?.document?.elements.filter(isSupportedNamedGeometry).map(element=>[element.id,element]));
  const uniqueGeometry=new Map<ElementId,CadElement>();
  if(compiled)for(const [id,owner] of owners){
    const unique=uniqueByOwner.get(key(owner));
    const element=unique?elements.get(unique):undefined;
    if(element&&!isInsideGeneratedForGroup(compiled,owner))uniqueGeometry.set(id,element);
  }
  const candidates=new Map<string,{from:number;to:number}|null>();
  for(const occurrence of occurrences){
    if(occurrence.kind!=="declaration")continue;
    const identity=occurrence.identity;
    const owner=identity.kind==="element"?owners.get(identity.elementId):undefined;
    const candidateKey=identity.kind==="module"&&identity.target.kind==="moduleSource"
      ? (!identity.target.documentId||identity.target.documentId===rootId?
          JSON.stringify([identity.target.documentId??rootId??null,identity.target.statementId]):undefined)
      : owner&&currentRoot(owner)?key(owner):undefined;
    if(!candidateKey)continue;
    const prior=candidates.get(candidateKey);
    candidates.set(candidateKey,prior===undefined||(prior?.from===occurrence.from&&prior.to===occurrence.to)
      ? {from:occurrence.from,to:occurrence.to}:null);
  }
  return {
    geometryElement:(id:ElementId)=>elements.get(id),
    uniqueGeometryFor:(id:ElementId)=>uniqueGeometry.get(id),
    declarationRange:(id:ElementId)=>{
      const owner=owners.get(id);
      return owner&&currentRoot(owner)&&uniqueGeometry.get(id)?.id===id?candidates.get(key(owner))??null:null;
    }
  };
};
