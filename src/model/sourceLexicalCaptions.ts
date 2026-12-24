import { scopeChain, type CompiledDslDocument, type DslStatement } from "@nuinuicad/nui-language";

export type SourceLexicalCaptionKind =
  "namespace"|"group"|"instance"|"extract"|"transformCopy"|"for"|"if"|"else";
export type SourceLexicalCaption = {id:string;label:string;kind:SourceLexicalCaptionKind};

/** Display-only joined label, without treating separators or text as type evidence. */
export const sourceOwnerCaptionText=(captions:readonly SourceLexicalCaption[])=>captions.length
  ? captions.map(caption=>caption.label).join(" › ") : "::";

/** Exact authored scope captions for presentation, not runtime identity. */
export const sourceLexicalCaptionsFor = (compiled: {
  sourceLexicalNamespace?: CompiledDslDocument["sourceLexicalNamespace"];
  statements: readonly DslStatement[];
}, includeControls=false):
  ((scopeId:string)=>readonly SourceLexicalCaption[]|null) => {
  const namespace=compiled.sourceLexicalNamespace;
  if(!namespace?.namespaceTransition)return ()=>null;
  const {scopeIndex}=namespace;
  const captionsByScope=new Map<string,readonly SourceLexicalCaption[]>();
  const lexicalCaptions=(scopeId:string)=>{
    const known=captionsByScope.get(scopeId);
    if(known)return known;
    const chain=scopeChain(scopeIndex,scopeId);
    if(!chain.length||chain.at(-1)!==scopeIndex.rootScopeId)return null;
    const captions: SourceLexicalCaption[]=[];
    for(const id of [...chain].reverse()){
      const scope=scopeIndex.scopes.get(id);
      if(!scope)return null;
      const opener=scope.openingStatementIndex===null?undefined:compiled.statements[scope.openingStatementIndex];
      if(includeControls&&scope.kind==="forGroup"){
        if(opener?.kind!=="element"||opener.type!=="forGroup")return null;
        const variable=scopeIndex.forGroupIterationSlots.get(id)?.name;
        captions.push({id,kind:"for",label:`for${variable?` ${variable}`:""} (L${opener.line})`});
        continue;
      }
      if(includeControls&&(scope.kind==="then"||scope.kind==="else")){
        if(!opener)return null;
        captions.push({id,kind:scope.kind==="then"?"if":"else",label:`${scope.kind==="then"?"if":"else"} (L${opener.line})`});
        continue;
      }
      if(scope.kind!=="namespace"&&scope.kind!=="group"&&scope.kind!=="extract")continue;
      if(opener?.kind!==scope.kind||!opener.name)return null;
      captions.push({id,label:opener.name,kind:opener.kind==="extract"?opener.declaration:opener.kind});
    }
    captionsByScope.set(scopeId,captions);
    return captions;
  };
  return lexicalCaptions;
};
