import type { CompiledDslDocument } from "./dslDocument";
import type { DslReferencePickTarget } from "./dslReferencePickQuery";
import { occupiedNumericConstructionSource } from "./dslStructuredReferenceSource";
import { queryDslReferencePickTarget } from "./dslReferencePickQuery";
import { physicalSpanForLogicalRange } from "./logicalStatementSourceMap";

import { numericReferenceSourceSitesInStatement } from "./dslScalarGeometryCall";
import { constructionArgumentSource } from "./dslConstructionArgumentSource";
import { authoredReferenceSlotOwnerFor } from "./sourceOwnership";
import { logicalOffsetToPhysical } from "./logicalStatementSourceMap";
import type { DslDiagnostic, ParseDslResult } from "./dslTypes";

/** A vacant numeric operand is an authored typed cell, not a synthetic
 * number. Only the compiler's exact empty scalar site can be withheld. */
export const numericVacancySlotsFor = (authored: ParseDslResult, index: number) => {
  const statement = authored.statements[index];
  if (!statement || !authoredReferenceSlotOwnerFor(authored.statements,statement) ||
      statement.kind !== "typedDeclaration" && statement.kind !== "element" && !(statement.kind==="extract"&&statement.declaration==="transformCopy") ||
      ("exported" in statement&&statement.exported) || statement.kind === "element" && statement.extractPart) return [];
  const logical = authored.logicalStatementByRangeFrom.get(statement.documentRange.from);
  if (!logical) return [];
  return numericReferenceSourceSitesInStatement(statement).flatMap(site => {
    if(site.kind==="textTemplate"||site.expression!==""||site.span.start!==site.span.end)return [];
    const label=site.kind==="binding"?"initializer":site.label;
    const offset=logicalOffsetToPhysical(authored.sourceMap,logical,site.span.start);
    if(offset===null)return [];
    if((statement.kind==="element"||statement.kind==="extract")&&(!constructionArgumentSource(statement,label,logical,authored.sourceMap,"blank")))return [];
    if(statement.kind==="typedDeclaration"&&(site.kind!=="binding"||logical.logicalText.slice(0,site.span.start).trimEnd().at(-1)!=="="))return [];
    const range={from:offset,to:offset};
    return [{label,logicalSpan:site.span,physicalSpan:{sourceRevision:authored.sourceRevision,segments:[range]},range,
      geometryInterface:"path" as const,role:"numericPropertyBase" as const,multiplicity:"single" as const,numericVacancy:true as const}];
  });
};

export const numericVacancyDiagnosticSourceFor=(authored:ParseDslResult,index:number,diagnostic:DslDiagnostic)=>{
  const statement=authored.statements[index];
  if(!statement||diagnostic.line!==statement.line||diagnostic.physicalSpan?.sourceRevision!==authored.sourceRevision||
     diagnostic.physicalSpan.segments.length!==0||diagnostic.statementIndex!==undefined&&diagnostic.statementIndex!==index)return null;
  const slots=numericVacancySlotsFor(authored,index).filter(slot=>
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
    numericVacancySlotsFor(authored,index).filter(slot=>marker.numericVacancy&&slot.label===marker.label&&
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
  const statement=index===undefined?undefined:completed.statements[index];
  const logical=statement&&completed.spans.logicalStatementByRangeFrom.get(statement.documentRange.from);
  if(!statement||!logical)return false;
  const sites=numericReferenceSourceSitesInStatement(statement).filter(site=>
    (site.kind==="binding"?"initializer":site.label)===slot.label&&site.expression===replacement&&site.kind!=="textTemplate"&&
    physicalSpanForLogicalRange(completed.spans.sourceMap,logical,site.span)?.segments.some(segment=>
      segment.from===target.range.from&&segment.to===target.range.from+replacement.length));
  if(sites.length!==1)return false;
  if(completed.unassignedReferenceDraft?.excludedStatementIds.has(target.sourceAnchor.statementId))return true;
  const execution=completed.unassignedReferenceDraft?.compiled??completed;
  const next=queryDslReferencePickTarget({source:{normalizedSource:after,sourceRevision:execution.spans.sourceMap.sourceRevision},
    position:target.range.from,semantic:{compiled:execution,sourceRevision:execution.spans.sourceMap.sourceRevision}});
  const occupied=next&&occupiedNumericConstructionSource(execution,next);
  return !!occupied&&occupied.statementId===target.sourceAnchor.statementId&&occupied.label===slot.label&&
    next!.range.from===target.range.from&&next!.range.to===target.range.from+replacement.length;
};
