import type { CompiledDslDocument } from "./dslDocument";
import type { SourceSnapshot } from "./logicalStatementSourceMap";
import { physicalSpanForLogicalRange, physicalToLogicalOffset } from "./logicalStatementSourceMap";
import { authoredLogicalStatementEnvelopeAtIndex, authoredStatementIdentityAt, safePhysicalSegments,sourceAndParsedMatch } from "./sourceOwnership";
import { sourceOperationReadOnlyRootContext } from "../document/sourceOperationAuthority";
import { resolveParameterTargetFromOwner,resolveParameterValueSpanFromOwner,type DslParameterValueSpan } from "./dslParameterSpans";
import { findParameterDefinition } from "../parameters/parameterDefinitions";
import { getParameterValue } from "../parameters/parameterAccess";
import type { DslSpan } from "./dslTypes";

/** Source authority shared by value display, token stepping and gestures.
 * This establishes only ownership and value location, not edit eligibility,
 * rendering, runtime availability, or geometry constraints. */
export const currentSourceValueOwnerAtIndex=(source:SourceSnapshot,compiled:CompiledDslDocument,index:number)=>{
  if(!sourceAndParsedMatch(source,compiled)||compiled.statementMap&&compiled.statementMap.sourceRevision!==source.sourceRevision||
    compiled.moduleRuntimeContext&&sourceOperationReadOnlyRootContext(compiled).status!=="ready")return null;
  const envelope=authoredLogicalStatementEnvelopeAtIndex(source,compiled,index);
  const identity=authoredStatementIdentityAt(compiled,index);
  if(!envelope||envelope.statement.kind!=="element"||identity.status!=="ready")return null;
  const {statement,logical}=envelope,element=compiled.sourceElementsByStatementIndex.get(index);
  const runtimeId=compiled.statementMap?.elementIdByStatementIndex.get(index);
  if(!element||statement.type!==element.type||runtimeId&&runtimeId!==element.id)return null;
  const parsedOwner={elementType:statement.type,name:statement.name,nameSpan:statement.nameSpan,payloadSpans:statement.payloadSpans};
  const physical=(logicalRange:DslSpan)=>{
    if(!Number.isSafeInteger(logicalRange.start)||!Number.isSafeInteger(logicalRange.end)||
      logicalRange.start<0||logicalRange.end>logical.logicalText.length||logicalRange.end<=logicalRange.start)return null;
    const span=physicalSpanForLogicalRange(compiled.spans.sourceMap,logical,logicalRange);
    const segments=safePhysicalSegments(source,span);
    return segments?.length&&segments.every(segment=>envelope.segments.some(owner=>owner.from<=segment.from&&segment.to<=owner.to))?segments:null;
  };
  // Named key tokens and argument value ranges are independent evidence.
  // A malformed named-token claim cannot erase a valid value claim, but
  // contradicting logical/physical value ranges invalidate this statement.
  for(const [key,span] of Object.entries(statement.payloadSpans)){
    const authored=statement.payloadPhysicalSpans?.[key];
    if(!authored)continue;
    const checked=safePhysicalSegments(source,authored),projected=physical(span);
    if(!checked||!projected||checked.length!==projected.length||!checked.every((row,i)=>
      row.from===projected[i]?.from&&row.to===projected[i]?.to))return null;
  }
  const describe=(target:DslParameterValueSpan|null)=>{
    if(!target)return null;
    const outer=target.source==="name"?statement.nameSpan:statement.payloadSpans[target.key];
    if(!outer||target.start<outer.start||target.end>outer.end)return null;
    const authored=target.source==="name"?statement.namePhysicalSpan:statement.payloadPhysicalSpans?.[target.key];
    const outerSegments=physical(outer);
    if(!outerSegments)return null;
    if(authored){
      const checked=safePhysicalSegments(source,authored);
      if(!checked||checked.length!==outerSegments.length||!checked.every((row,index)=>
        row.from===outerSegments[index]?.from&&row.to===outerSegments[index]?.to))return null;
    }
    const segments=physical(target);if(!segments)return null;
    return {target,segments,definition:findParameterDefinition(element,target.parameterKey),value:getParameterValue(element,target.parameterKey)};
  };
  const logicalSelection=(selection:DslSpan)=>{
    const start=physicalToLogicalOffset(compiled.spans.sourceMap,logical,selection.start);
    const end=physicalToLogicalOffset(compiled.spans.sourceMap,logical,selection.end);
    return start===null||end===null||end<start?null:{start,end};
  };
  const parameterCache=new Map<string,ReturnType<typeof describe>>();
  const byParameter=(key:string)=>{
    if(!parameterCache.has(key))parameterCache.set(key,describe(resolveParameterValueSpanFromOwner(logical.logicalText,element,key,parsedOwner,{})));
    return parameterCache.get(key)??null;
  };
  return {source,statement,statementId:identity.statementId,index,element,runtimeId,logical,physical,logicalSelection,byParameter,
    atSelection:(selection:DslSpan)=>{
      const local=logicalSelection(selection);
      return local?describe(resolveParameterTargetFromOwner(logical.logicalText,element,local,parsedOwner)):null;
    }};
};
