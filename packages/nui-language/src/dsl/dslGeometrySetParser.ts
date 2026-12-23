import { isAuthoredDslName } from "./dslTokens";
import { splitDslTopLevelSpans, trimDslSpan } from "./dslParameterSpanScanner";
import { parseDslAuthoredGeometryOperandReference, parseDslSourceReference } from "./dslReferenceTokens";
import type { DslGeometrySetSelector, DslSpan } from "./dslTypes";

type GeometrySetHeaderResult =
  | { kind:"valid"; name:string; nameSpan:DslSpan; selectors:DslGeometrySetSelector[] }
  | { kind:"invalid"; span:DslSpan };

/** Parse the collection declaration using the existing strict authored
 * reference and top-level list readers. Legacy Group blocks are not this
 * grammar, and no new runtime/container node is manufactured by it. */
export const parseGeometrySetHeader = (text:string):GeometrySetHeaderResult|null => {
  if (!/^group\s/.test(text)) return null;
  const equals = text.indexOf("=");
  if (equals < 0 || /[({[]/.test(text.slice(0,equals))) return null;
  const nameSpan=trimDslSpan(text,{start:"group".length,end:equals});
  const name=text.slice(nameSpan.start,nameSpan.end);
  const rhs=trimDslSpan(text,{start:equals+1,end:text.length});
  if (!isAuthoredDslName(name) || name.startsWith("@")) return {kind:"invalid",span:nameSpan};
  const readSelector=(span:DslSpan, wildcard:boolean):DslGeometrySetSelector|null => {
    const value=text.slice(span.start,span.end);
    const pathText=wildcard?value.slice(0,-3):value;
    const plain=parseDslSourceReference(pathText);
    const reference=parseDslAuthoredGeometryOperandReference(pathText) ?? (plain.kind==="valid" ? plain.reference : null);
    if(!reference || reference.path.moduleBody || reference.property !== null ||
       reference.occurrenceIndex !== null || (wildcard && (reference.postfix?.length ?? 0)!==0)) return null;
    const postfix=reference.postfix??[];
    if(postfix.length&&!(postfix.length===1&&postfix[0]?.kind==="member"&&!postfix[0].optional))return null;
    return {kind:wildcard?"namespaceWildcard":"reference",reference,span};
  };
  if(text[rhs.start]==="["&&text[rhs.end-1]==="]"){
    const interior=trimDslSpan(text,{start:rhs.start+1,end:rhs.end-1});
    if(interior.start===interior.end)return{kind:"valid",name,nameSpan,selectors:[]};
    const parts=splitDslTopLevelSpans(text,interior,",");
    if(parts.at(-1)?.start===parts.at(-1)?.end)parts.pop();
    const selectors:DslGeometrySetSelector[]=[];
    for(const span of parts){
      const selector=readSelector(span,false);
      if(!selector)return{kind:"invalid",span};
      selectors.push(selector);
    }
    return{kind:"valid",name,nameSpan,selectors};
  }
  if(text.slice(rhs.start,rhs.end).endsWith("::*")){
    const selected=readSelector(rhs,true);
    if(selected)return{kind:"valid",name,nameSpan,selectors:[selected]};
  }
  return{kind:"invalid",span:rhs};
};
