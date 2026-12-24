import { exactAuthoredValuePhysicalSpan } from "./dslDiagnosticSpan";
import { completedModuleScalarArgumentPickSource } from "./dslModuleScalarArgumentPickSource";
import { moduleCallSourceAuthority } from "./moduleCallSourceAuthority";
import type { ModuleRuntimeContext } from "./moduleRuntimeContext";
import type { CompiledDslDocument } from "./dslDocument";
import type { DslReferencePickTarget } from "./dslReferencePickQuery";
import { occupiedNumericConstructionSource } from "./dslStructuredReferenceSource";
import { queryDslReferencePickTarget } from "./dslReferencePickQuery";
import { logicalOffsetToPhysical, type DslPhysicalSpan, type LogicalStatement } from "./logicalStatementSourceMap";
import { numericReferenceSourceSitesInStatement } from "./dslScalarGeometryCall";
import { constructionArgumentSource } from "./dslConstructionArgumentSource";
import { authoredReferenceSlotOwnerFor } from "./sourceOwnership";
import { parseScalarExpression } from "../scalars/expressionParser";
import { mayEndWithScalarOperator } from "../scalars/expressionTokenizer";
import { isModuleShorthandArgument } from "./dslModuleParser";
import type { DslDiagnostic, DslSpan, ParseDslResult } from "./dslTypes";

/** A single missing scalar operand at the end of a typed numeric cell.
 * The private authoring parser tests only syntactic repairability; it never
 * compiles or evaluates the marker as a value. */
const missingNumericOperandAt=(text:string)=>{
  if(text==="")return 0;
  if(!mayEndWithScalarOperator(text))return null;
  const parsed=parseScalarExpression(text,{start:0,end:text.length},{rolePostfix:true});
  const missing=parsed.diagnostics[0];
  if(parsed.ast||parsed.diagnostics.length!==1||missing?.code!=="missing-operand"||
    missing.span.start!==text.length||missing.span.end!==text.length)return null;
  const filled=text+"<?>";
  const proof=parseScalarExpression(filled,{start:0,end:filled.length},{rolePostfix:true,referencePickAuthoringMarkers:true});
  return proof.ast&&!proof.diagnostics.length?text.length:null;
};
const numericVacancySlotAt=(authored:ParseDslResult,logical:LogicalStatement,label:string,logicalOffset:number)=>{
  const offset=logicalOffsetToPhysical(authored.sourceMap,logical,logicalOffset);
  if(offset===null)return null;
  const range={from:offset,to:offset};
  return {label,logicalSpan:{start:logicalOffset,end:logicalOffset},physicalSpan:{sourceRevision:authored.sourceRevision,segments:[range]},range,
    geometryInterface:"path" as const,role:"numericPropertyBase" as const,multiplicity:"single" as const,numericVacancy:true as const};
};

// A parser diagnostic may identify an exact empty named Module argument
// before a graph exists. This projection is not typed Pick admission.
const moduleNumericArgumentSyntaxVacancies=(authored:ParseDslResult,index:number)=>{
  const statement=authored.statements[index];
  if(statement?.kind!=="moduleInstance"||
    !statement.arguments.some(argument=>argument.value===""||mayEndWithScalarOperator(argument.value))||
    !authoredReferenceSlotOwnerFor(authored.statements,statement))return [];
  const logical=authored.logicalStatementByRangeFrom.get(statement.documentRange.from);
  if(!logical)return [];
  return statement.arguments.flatMap(argument=>{
    const label=argument.label;
    const missing=missingNumericOperandAt(argument.value);
    if(!label||!argument.labelSpan||isModuleShorthandArgument(argument)||missing===null||statement.arguments.filter(row=>row.label===label).length!==1)return [];
    const slot=numericVacancySlotAt(authored,logical,label,argument.valueSpan.start+missing);
    return slot?[slot]:[];
  });
};
/** A vacant numeric operand is an authored typed cell, not a synthetic
 * number. Only the compiler's exact missing scalar operand can be withheld. */
export const numericVacancySlotsFor = (authored: ParseDslResult, index: number,context?:ModuleRuntimeContext) => {
  const statement = authored.statements[index];
  if(statement?.kind==="moduleInstance"){
    const slots=moduleNumericArgumentSyntaxVacancies(authored,index);
    const authority=slots.length&&context&&moduleCallSourceAuthority(authored,context,index);
    return authority?slots.filter(slot=>authority.definition.parameters.filter(formal=>formal.name===slot.label&&formal.valueType?.kind==="number").length===1):[];
  }
  if (!statement || !authoredReferenceSlotOwnerFor(authored.statements,statement) ||
      statement.kind !== "typedDeclaration" && statement.kind !== "element" && !(statement.kind==="extract"&&statement.declaration==="transformCopy") ||
      ("exported" in statement&&statement.exported) || statement.kind === "element" && statement.extractPart) return [];
  const logical = authored.logicalStatementByRangeFrom.get(statement.documentRange.from);
  if (!logical) return [];
  return numericReferenceSourceSitesInStatement(statement).flatMap(site => {
    if(site.kind==="textTemplate")return [];
    const missing=missingNumericOperandAt(site.expression);
    if(missing===null)return [];
    const label=site.kind==="binding"?"initializer":site.label;
    if((statement.kind==="element"||statement.kind==="extract")&&(!constructionArgumentSource(statement,label,logical,authored.sourceMap,site.expression?"occupied":"blank")))return [];
    if(statement.kind==="typedDeclaration"&&(site.kind!=="binding"||logical.logicalText.slice(0,site.span.start).trimEnd().at(-1)!=="="))return [];
    const slot=numericVacancySlotAt(authored,logical,label,site.span.start+missing);
    return slot?[slot]:[];
  });
};

export const numericVacancyDiagnosticSourceFor=(authored:ParseDslResult,index:number,diagnostic:DslDiagnostic)=>{
  const statement=authored.statements[index];
  if(!statement||diagnostic.line!==statement.line||diagnostic.physicalSpan?.sourceRevision!==authored.sourceRevision||
     diagnostic.physicalSpan.segments.length!==0||diagnostic.statementIndex!==undefined&&diagnostic.statementIndex!==index)return null;
  const slots=(statement.kind==="moduleInstance"?moduleNumericArgumentSyntaxVacancies(authored,index):numericVacancySlotsFor(authored,index)).filter(slot=>
    (diagnostic.code==="module-missing-operand"&&diagnostic.presentation?.key==="diagnostic.module-missing-operand"||
     diagnostic.code==="missing-operand"&&diagnostic.presentation?.key==="diagnostic.missing-operand")&&
      diagnostic.exactSpanOnly===true&&diagnostic.column===slot.logicalSpan.start+1?true:slot.label==="initializer"?
    diagnostic.code==="empty-declaration-initializer"&&diagnostic.presentation?.key==="diagnostic.empty-declaration-initializer"&&
      diagnostic.column===1:
    diagnostic.code==="missing-attribute-value"&&diagnostic.presentation?.key==="diagnostic.missing-attribute-value"&&
      diagnostic.presentation.parameters?.parameter===slot.label&&diagnostic.column===1);
  return slots.length===1?slots[0]:null;
};
export const isNumericAuthoringVacancyDiagnostic=(authored:ParseDslResult,diagnostic:DslDiagnostic)=>
  authored.statements.filter((_,index)=>!!numericVacancyDiagnosticSourceFor(authored,index,diagnostic)).length===1;

export const numericVacancyMarkerMatches=(compiled:CompiledDslDocument,index:number,marker:import("./moduleUnassignedReference").GraphUnassignedReferenceTarget)=>{
  const authored=compiled.moduleRuntimeContext?.graph.nodes.get(compiled.moduleRuntimeContext.rootDocumentId)?.artifact.parsed;
  return !!authored&&authored.sourceRevision===compiled.spans.sourceMap.sourceRevision&&authored.sourceMap.source===compiled.spans.sourceMap.source&&
    numericVacancySlotsFor(authored,index,compiled.moduleRuntimeContext).filter(slot=>marker.numericVacancy&&slot.label===marker.label&&
      slot.role===marker.role&&slot.geometryInterface===marker.geometryInterface&&slot.multiplicity===marker.multiplicity&&
      slot.range.from===marker.range.from&&slot.range.to===marker.range.to&&slot.logicalSpan.start===marker.logicalSpan.start&&
      slot.logicalSpan.end===marker.logicalSpan.end&&slot.physicalSpan.sourceRevision===marker.physicalSpan.sourceRevision&&
      marker.physicalSpan.segments.length===1&&marker.physicalSpan.segments[0]?.from===slot.range.from&&
      marker.physicalSpan.segments[0]?.to===slot.range.to).length===1;
};
export const numericVacancyDraftSourceAt=(compiled:CompiledDslDocument,target:DslReferencePickTarget)=>{
  if(!compiled.unassignedReferenceDraft||target.role!=="numericPropertyBase"||target.range.from!==target.range.to||
    compiled.statementMap?.statementIdByStatementIndex?.get(target.sourceAnchor.statementIndex)!==target.sourceAnchor.statementId)return null;
  const matches=compiled.graphUnassignedReferenceTargets?.get(target.sourceAnchor.statementIndex)?.filter(slot=>
    slot.numericVacancy&&slot.range.from===target.range.from&&slot.range.to===target.range.to&&numericVacancyMarkerMatches(compiled,target.sourceAnchor.statementIndex,slot));
  return matches?.length===1?matches[0]:null;
};

/** Mixed numeric/geometry edits cannot erase or introduce an independent
 * authored error while either typed slot remains withheld. The exact
 * diagnostic spans shift only after the same single physical edit. */
export const numericDraftSourceDiagnosticsRetained=(source:CompiledDslDocument,completed:CompiledDslDocument,
  range:{from:number;to:number},replacement:string)=>{
  if(!completed.unassignedReferenceDraft)return true;
  const diagnostics=(compiled:CompiledDslDocument,prior:boolean)=>[...compiled.unassignedReferenceDraft?.withheldSourceDiagnostics??[]]
      .map(diagnostic=>{
        const segments=diagnostic.physicalSpan?.segments;
        if(!segments?.length||diagnostic.physicalSpan?.sourceRevision!==compiled.spans.sourceMap.sourceRevision||
          prior&&segments.some(segment=>segment.from<range.to&&segment.to>range.from))return null;
        const projected=segments.map(segment=>{
          const shift=prior&&segment.from>=range.to?replacement.length-(range.to-range.from):0;
          return {from:segment.from+shift,to:segment.to+shift};
        });
        return JSON.stringify([diagnostic.code,diagnostic.presentation,projected]);
      }).sort();
  const previous=diagnostics(source,true),current=diagnostics(completed,false);
  return !previous.some(item=>item===null)&&!current.some(item=>item===null)&&JSON.stringify(previous)===JSON.stringify(current);
};

/** The vacancy is filled only by the exact published reference spelling in
 * the same authored numeric cell. Completed cells must acquire the normal
 * occupied scalar site; partial releases still prove the exact syntax owner. */
export const numericVacancyReplacementMatches=(source:CompiledDslDocument,completed:CompiledDslDocument,target:DslReferencePickTarget,replacement:string)=>{
  const slot=numericVacancyDraftSourceAt(source,target);
  const before=source.spans.sourceMap.source,after=completed.spans.sourceMap.source;
  if(!slot||!replacement||after!==before.slice(0,target.range.from)+replacement+before.slice(target.range.to))return false;
  if(!numericDraftSourceDiagnosticsRetained(source,completed,target.range,replacement))return false;
  const index=completed.statementMap?.statementIndexByStatementId?.get(target.sourceAnchor.statementId);
  if(index===undefined)return false;
  const statement=completed.statements[index],original=source.statements[target.sourceAnchor.statementIndex];
  if(!statement||!original||statement.kind!==original.kind)return false;
  // Both ordinary numeric sites and Module formals use the same exact
  // one-operand edit witness. The enclosing cell may cross physical lines,
  // but the selected reference must remain one contiguous authored token.
  const cellReplaced=(prior:{expression:string;span:DslSpan},next:{expression:string;span:DslSpan;physical?:DslPhysicalSpan|null})=>{
    const local=slot.logicalSpan.start-prior.span.start,oldLength=slot.range.to-slot.range.from;
    if(local<0||local+oldLength>prior.expression.length)return false;
    const expected=prior.expression.slice(0,local)+replacement+prior.expression.slice(local+oldLength);
    return next.expression===expected&&
      exactAuthoredValuePhysicalSpan(completed.spans,statement,next.span,next.expression,next.physical)?.segments.some(segment=>
        segment.from<=target.range.from&&segment.to>=target.range.from+replacement.length);
  };
  const moduleFormal=statement.kind==="moduleInstance"&&original.kind==="moduleInstance";
  if(moduleFormal){
    const context=completed.moduleRuntimeContext,authored=context?.graph.nodes.get(context.rootDocumentId)?.artifact.parsed;
    const authority=context&&authored&&moduleCallSourceAuthority(authored,context,index);
    if(!authority||authority.definition.parameters.filter(formal=>formal.name===slot.label&&formal.valueType?.kind==="number").length!==1)return false;
    const prev=original.arguments.filter(arg=>arg.label===slot.label);
    if(prev.length!==1)return false;
    const prior={expression:prev[0]!.value,span:prev[0]!.valueSpan};
    const matches=statement.arguments.filter(arg=>arg.label===slot.label&&cellReplaced(prior,
      {expression:arg.value,span:arg.valueSpan,physical:arg.valuePhysicalSpan??null}));
    if(matches.length!==1)return false;
  }else{
    const previous=numericReferenceSourceSitesInStatement(original).filter(site=>
      (site.kind==="binding"?"initializer":site.label)===slot.label&&site.kind!=="textTemplate");
    if(previous.length!==1)return false;
    const prior=previous[0]!;
    const sites=numericReferenceSourceSitesInStatement(statement).filter(site=>
      (site.kind==="binding"?"initializer":site.label)===slot.label&&site.kind===prior.kind&&cellReplaced(prior,site));
    if(sites.length!==1)return false;
  }
  if(completed.unassignedReferenceDraft?.excludedStatementIds.has(target.sourceAnchor.statementId))return true;
  const execution=completed.unassignedReferenceDraft?.compiled??completed;
  const next=queryDslReferencePickTarget({source:{normalizedSource:after,sourceRevision:execution.spans.sourceMap.sourceRevision},
    position:target.range.from,semantic:{compiled:execution,sourceRevision:execution.spans.sourceMap.sourceRevision}});
  if(!next||next.range.from!==target.range.from||next.range.to!==target.range.from+replacement.length||
    next.sourceAnchor.statementId!==target.sourceAnchor.statementId)return false;
  if(moduleFormal){
    const occupied=completedModuleScalarArgumentPickSource(execution,next);
    return !!occupied&&occupied.instanceId===target.sourceAnchor.statementId&&occupied.parameter.name===slot.label;
  }
  const occupied=occupiedNumericConstructionSource(execution,next);
  return !!occupied&&occupied.statementId===target.sourceAnchor.statementId&&occupied.label===slot.label;
};
