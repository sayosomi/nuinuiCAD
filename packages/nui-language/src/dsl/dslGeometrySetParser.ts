import { matchingDslDelimiter, scanCallArgs } from "./dslArgScanner";
import type { DslAttribute } from "./dslTypes";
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

type ApplyHeaderResult =
  | { kind:"valid"; target:DslGeometrySetSelector; attributes:{role:"layer"|"style";selector:DslGeometrySetSelector}[]; attrs:DslAttribute[]; payloadSpans:Record<string,DslSpan> }
  | { kind:"invalid"; span:DslSpan };

/** Source-only attribute assignment; reuse strict reference and call scanners.
 * A Group remains the sole selection operand. This is not a drawing call. */
export const parseGeometrySetApplyHeader = (text:string):ApplyHeaderResult|null => {
  if(!/^apply\s/.test(text))return null;
  const opening=text.indexOf("(");
  if(opening<0)return{kind:"invalid",span:{start:0,end:text.length}};
  const close=matchingDslDelimiter(text,opening,text.length);
  if(close!==text.trimEnd().length-1)return{kind:"invalid",span:{start:opening,end:text.length}};
  const readPath=(span:DslSpan):DslGeometrySetSelector|null=>{
    const raw=text.slice(span.start,span.end);
    const parsed=parseDslSourceReference(raw);
    if(parsed.kind!=="valid"||raw.startsWith("@")||parsed.reference.path.moduleBody||
      parsed.reference.property!==null||parsed.reference.occurrenceIndex!==null||(parsed.reference.postfix?.length??0)!==0)return null;
    return{kind:"reference",reference:parsed.reference,span};
  };
  const targetSpan=trimDslSpan(text,{start:"apply".length,end:opening});
  const target=readPath(targetSpan);
  if(!target)return{kind:"invalid",span:targetSpan};
  const {args,errors}=scanCallArgs(text,{start:opening+1,end:close});
  if(errors.length)return{kind:"invalid",span:errors[0]!.span};
  if(!args.length)return{kind:"invalid",span:{start:opening,end:close+1}};
  const attributes:Extract<ApplyHeaderResult,{kind:"valid"}>["attributes"]=[];
  const attrs:DslAttribute[]=[];
  const payloadSpans:Record<string,DslSpan>={target:targetSpan};
  const seen=new Set<string>();
  for(const arg of args){
    const role=arg.key;
    if((role!=="layer"&&role!=="style")||!arg.keySpan||arg.optionalSpan||seen.has(role))
      return{kind:"invalid",span:arg.keySpan??arg.valueSpan};
    const selector=readPath(arg.valueSpan);
    if(!selector)return{kind:"invalid",span:arg.valueSpan};
    seen.add(role);
    attributes.push({role,selector});
    attrs.push({key:role,value:arg.value,keyStart:arg.keySpan.start,valueStart:arg.valueSpan.start,valueEnd:arg.valueSpan.end});
    payloadSpans[role]=arg.valueSpan;
  }
  return{kind:"valid",target,attributes,attrs,payloadSpans};
};
