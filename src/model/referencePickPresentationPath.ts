import {
  indexedForGroupTemplateDeclarationsAt, parseDslReferenceToken, resolveSourceLexicalPath, sourceOwnerForRuntimeElementId,
  type CompiledDslDocument
} from "@nuinuicad/nui-language";
import { sourceLexicalCaptionsFor,sourceOwnerCaptionText,type SourceLexicalCaption } from "./sourceLexicalCaptions";
import type { ModuleOrigin } from "@nuinuicad/nui-language";
import type { CanonicalGeometrySourceReference } from "./moduleSemanticCandidateBoundary";

/** Presentation-only scope identities; never used as edit or candidate authority. */
export type ReferencePickPresentationPath = {
  scopes: readonly SourceLexicalCaption[];
  name:string;
  /** Different materializations of one Source reference have distinct captions. */
  occurrenceLabel?:string;
};

const pathKey = (path:readonly string[]) => JSON.stringify(path);

/** Resolve each materialized site's lexical path in its exact owning Source,
 * including saved callers. No split or interpretation of runtime IDs. */
const materializedLexicalCaptionsFor = (compiled:CompiledDslDocument) => {
  const byDocument=new Map<object,ReturnType<typeof sourceLexicalCaptionsFor>>();
  return (origin:ModuleOrigin) => {
    const source=origin.sourceDocumentId ? compiled.moduleRuntimeContext?.documentFor(origin.sourceDocumentId) : undefined;
    if(origin.sourceDocumentId&&!source)return null;
    const document=source??compiled;
    const ids=source?.statementIdByStatementIndex??compiled.statementMap?.statementIdByStatementIndex;
    if(ids?.get(origin.sourceStatementIndex)!==origin.sourceStatementId)return null;
    const scopeId=document.sourceLexicalNamespace?.scopeIndex.scopeOfStatement.get(origin.sourceStatementIndex);
    if(!scopeId)return null;
    let captions=byDocument.get(document);
    if(!captions){captions=sourceLexicalCaptionsFor(document,true);byDocument.set(document,captions);}
    return captions(scopeId);
  };
};

const materializedInstanceCaptionsFor = (compiled:CompiledDslDocument) => {
  const instanceCaptions=new Map<string,readonly SourceLexicalCaption[]|null>();
  const captionsFor=materializedLexicalCaptionsFor(compiled);
  for(const entry of compiled.moduleMaterialization?.executionStatements??[]){
    const origin=entry.origin;
    if(origin?.kind!=="moduleInstance"||!entry.statement.name)continue;
    const key=pathKey(origin.runtimeInstancePath??origin.instancePath);
    const scopes=captionsFor(origin);
    instanceCaptions.set(key,instanceCaptions.has(key)||!scopes?null:[...scopes,{id:origin.sourceStatementId,label:entry.statement.name,kind:"instance"}]);
  }
  return (origin: ModuleOrigin | undefined): SourceLexicalCaption[] => {
    const path=origin?.runtimeInstancePath??origin?.instancePath??[];
    const names:SourceLexicalCaption[]=[];
    for(let length=1;length<=path.length;length++){
      const captions=instanceCaptions.get(pathKey(path.slice(0,length)));
      if(!captions)return [];
      names.push(...captions);
    }
    return names;
  };
};

/** Read only the scope chain of an already-authorized reference. Anonymous
 * control scopes do not create names; the concrete occurrence remains a
 * distinct option owned by the evaluation/native proof. Public member labels
 * come from the caller-authorized receiver/export, never a callee-private name. */
export const referencePickPresentationPathFor = (compiled:CompiledDslDocument) => {
  const namespace=compiled.sourceLexicalNamespace;
  if(!compiled.namespaceTransition||!namespace)return ()=>undefined;
  const instanceCaptionsFor=materializedInstanceCaptionsFor(compiled);
  const lexicalCaptions=sourceLexicalCaptionsFor(compiled);
  return (reference:CanonicalGeometrySourceReference,useIndex:number,origin?:ModuleOrigin, sourceStatementId?:string):ReferencePickPresentationPath|undefined=>{
    const member=reference.authoredMember;
    const path=parseDslReferenceToken(member?.receiver??reference.base);
    const lookup=resolveSourceLexicalPath(namespace,useIndex,path,{authoredRolePath:true});
    // A generated template is intentionally outside ordinary lexical lookup.
    // Re-use the compiler's indexed-template lookup and the exact evaluator
    // template declaration, not the ordinal or an encoded runtime ID.
    const indexed=lookup.kind==="undefined"&&!member&&reference.occurrenceIndex!==undefined&&
      sourceStatementId
      ? indexedForGroupTemplateDeclarationsAt(namespace,compiled.statements,useIndex,reference.base).declarations
      : [];
    const declaration=lookup.kind==="resolved"?lookup.declaration
      : indexed.length===1&&indexed[0]?.statementId===sourceStatementId?indexed[0]:undefined;
    if(!declaration)return;
    const scopes=lexicalCaptions(declaration.scopeId);
    if(!scopes)return;
    if(member){
      if(declaration.kind!=="moduleInstance"&&declaration.kind!=="extract")return;
      const kind=declaration.kind==="moduleInstance"?"instance":declaration.statement.kind==="extract"?declaration.statement.declaration:null;
      if(!kind)return;
      return {scopes:[...scopes,{id:declaration.statementId,label:declaration.name,kind}],name:member.name};
    }
    if(declaration.kind!=="geometry"&&declaration.kind!=="typedDeclaration")return;
    const names=instanceCaptionsFor(origin);
    return {scopes,name:declaration.name,...(names.length?{occurrenceLabel:names.map(scope=>scope.label).join(".")}:{})};
  };
};


/** Normal Canvas labels are presentation facts, not legal Source references.
 * A private Module drawable can show its receiving instance without granting
 * permission to Copy/Pick it. Resolve root declarations by exact Source owner;
 * identify instances by materialization metadata, not names or runtime IDs. */
export const canvasIdentityOwnerCaptionsFor = (compiled:CompiledDslDocument) => {
  const namespace=compiled.sourceLexicalNamespace;
  const map=compiled.statementMap;
  if(!compiled.namespaceTransition||!namespace||!map||map.sourceRevision!==compiled.spans.sourceMap.sourceRevision)return undefined;
  const lexicalCaptions=sourceLexicalCaptionsFor(compiled,true);
  const instanceCaptionsFor=materializedInstanceCaptionsFor(compiled);
  const bodyCaptionsFor=materializedLexicalCaptionsFor(compiled);
  const declarations=new Map(namespace.allDeclarations.map(declaration=>[declaration.statementId,declaration]));
  const result=new Map<string,readonly SourceLexicalCaption[]>();
  for(const element of compiled.document?.elements??[]){
    const origin=compiled.moduleMaterialization?.originByRuntimeElementId.get(element.id);
    if(origin?.kind==="moduleBody"){
      const root=declarations.get(origin.instancePath[0]!);
      if(root?.kind!=="moduleInstance")continue;
      const names=instanceCaptionsFor(origin);
      const body=bodyCaptionsFor(origin);
      if(!names.length||!body)continue;
      result.set(element.id,[...names,...body]);
      continue;
    }
    const owner=sourceOwnerForRuntimeElementId({...compiled,statementMap:map},element.id);
    const declaration=owner?.kind==="ordinary"?declarations.get(owner.sourceStatementId):undefined;
    if(!declaration||declaration.statementIndex!==owner?.sourceStatementIndex)continue;
    const scopes=lexicalCaptions(declaration.scopeId);
    if(scopes)result.set(element.id,scopes);
  }
  return result;
};


export const canvasIdentityOwnerPathsFromCaptions=(captions:ReadonlyMap<string,readonly SourceLexicalCaption[]>|undefined)=>
  captions?new Map([...captions].map(([id,path])=>[id,sourceOwnerCaptionText(path)])):undefined;

export const canvasIdentityOwnerPathsFor=(compiled:CompiledDslDocument)=>
  canvasIdentityOwnerPathsFromCaptions(canvasIdentityOwnerCaptionsFor(compiled));
