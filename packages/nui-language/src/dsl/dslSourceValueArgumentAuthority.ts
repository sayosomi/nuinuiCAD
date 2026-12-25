import type { CompiledDslDocument } from "./dslDocument";
import type { SourceSnapshot } from "./logicalStatementSourceMap";
import { physicalSpanForLogicalRange, physicalToLogicalOffset } from "./logicalStatementSourceMap";
import { authoredLogicalStatementEnvelopeAtIndex, authoredStatementIdentityAt, safePhysicalSegments,sourceAndParsedMatch,sourceOwnerForRuntimeElementId } from "./sourceOwnership";
import { sourceOperationReadOnlyRootContext } from "../document/sourceOperationAuthority";
import { resolveParameterTargetFromOwner,resolveParameterValueSpanFromOwner,type DslParameterValueSpan } from "./dslParameterSpans";
import { findParameterDefinition } from "../parameters/parameterDefinitions";
import { getParameterValue } from "../parameters/parameterAccess";
import type { CadElement } from "../types/geometry";
import type { DslSpan } from "./dslTypes";

/** Source authority shared by value display, token stepping and gestures.
 * This establishes only ownership and value location, not edit eligibility,
 * rendering, runtime availability, or geometry constraints. */
export const currentSourceValueStatementAtIndex=(source:SourceSnapshot,compiled:CompiledDslDocument,index:number)=>{
  if(!sourceAndParsedMatch(source,compiled)||compiled.statementMap&&compiled.statementMap.sourceRevision!==source.sourceRevision||
    compiled.moduleRuntimeContext&&sourceOperationReadOnlyRootContext(compiled).status!=="ready")return null;
  const envelope=authoredLogicalStatementEnvelopeAtIndex(source,compiled,index);
  const identity=authoredStatementIdentityAt(compiled,index);
  if(!envelope||envelope.statement.kind!=="element"||identity.status!=="ready")return null;
  const {statement,logical}=envelope;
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
  const logicalSelection=(selection:DslSpan)=>{
    const start=physicalToLogicalOffset(compiled.spans.sourceMap,logical,selection.start);
    const end=physicalToLogicalOffset(compiled.spans.sourceMap,logical,selection.end);
    return start===null||end===null||end<start?null:{start,end};
  };
  return {source,statement,statementId:identity.statementId,index,logical,physical,logicalSelection};
};

type StatementAuthority=NonNullable<ReturnType<typeof currentSourceValueStatementAtIndex>>;
const bindGeometryArgumentOwner=(authority:StatementAuthority,element:CadElement,runtimeId:string|undefined,committedKnot=false)=>{
  const {source,statement,logical,physical,logicalSelection}=authority;
  if(statement.type!==element.type)return null;
  const parsedOwner={elementType:statement.type,name:statement.name,nameSpan:statement.nameSpan,payloadSpans:statement.payloadSpans};
  const context=committedKnot?{committedLineText:logical.logicalText}:{};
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
  const parameterCache=new Map<string,ReturnType<typeof describe>>();
  const byParameter=(key:string)=>{
    if(!parameterCache.has(key))parameterCache.set(key,describe(resolveParameterValueSpanFromOwner(logical.logicalText,element,key,parsedOwner,context)));
    return parameterCache.get(key)??null;
  };
  return {...authority,element,runtimeId,byParameter,definitionFor:(key:string)=>findParameterDefinition(element,key),
    atSelection:(selection:DslSpan)=>{
      const local=logicalSelection(selection);
      return local?describe(resolveParameterTargetFromOwner(logical.logicalText,element,local,parsedOwner,context)):null;
    }};
};

export const currentSourceValueOwnerAtIndex=(source:SourceSnapshot,compiled:CompiledDslDocument,index:number)=>{
  const authority=currentSourceValueStatementAtIndex(source,compiled,index);
  const element=compiled.sourceElementsByStatementIndex.get(index);
  const runtimeId=compiled.statementMap?.elementIdByStatementIndex.get(index);
  if(!authority||!element||runtimeId&&runtimeId!==element.id)return null;
  return bindGeometryArgumentOwner(authority,element,runtimeId);
};

/** Route an actual current runtime occurrence back to the same authored
 * argument authority. Saved external owners cannot be used for Source edits.
 * The caller still chooses a root/module writer and its edit policy. */
export const currentRuntimeSourceValueOwnersFor=(compiled:CompiledDslDocument)=>{
  const map=compiled.statementMap,sourceMap=compiled.spans.sourceMap,runtime=compiled.moduleRuntimeContext;
  const elements=new Map(compiled.document?.elements.map(element=>[element.id,element] as const));
  const statementCache=new Map<number,StatementAuthority|null>();
  return (element:CadElement)=>{
  if(!map||!compiled.document||map.sourceRevision!==sourceMap.sourceRevision)return null;
  const current=elements.get(element.id);
  if(!current||current.type!==element.type)return null;
  const owner=sourceOwnerForRuntimeElementId({...compiled,statementMap:map},current.id);
  if(!owner||owner.kind==="moduleInstance"||owner.source?.kind==="dependency-saved"||
    runtime&&owner.sourceDocumentId!==undefined&&owner.sourceDocumentId!==runtime.rootDocumentId)return null;
  if(!statementCache.has(owner.sourceStatementIndex))statementCache.set(owner.sourceStatementIndex,
    currentSourceValueStatementAtIndex({normalizedSource:sourceMap.source,sourceRevision:sourceMap.sourceRevision},compiled,owner.sourceStatementIndex));
  const authority=statementCache.get(owner.sourceStatementIndex);
  if(!authority||authority.statementId!==owner.sourceStatementId)return null;
  const argument=bindGeometryArgumentOwner(authority,{...current,name:authority.statement.name},current.id,true);
  return argument?{owner,argument}:null;
  };
};
