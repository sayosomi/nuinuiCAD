import { directConstructionGeometryArgument } from "./dslGeometryReferenceRole";
import { UNASSIGNED_GEOMETRY_REFERENCE_TOKEN } from "./dslReferenceTokens";
import { logicalOffsetToPhysical, physicalSpanForLogicalRange, type LogicalStatement, type LogicalStatementSourceMap } from "./logicalStatementSourceMap";
import { authoredReferenceSlotOwnerFor } from "./sourceOwnership";
import type { DslStatement, DslDiagnostic, ParseDslResult } from "./dslTypes";

type ElementStatement=Extract<DslStatement,{kind:"element"}>;

/** A complete direct argument has one compiler-owned value, even when a
 * whole-list edit bridges comments or continuation lines. Keep the logical
 * members and the physical projection together for caret queries. */
export const constructionArgumentSource = (
  statement:ElementStatement|Extract<DslStatement,{kind:"extract"}>,key:string,logical:LogicalStatement,map:LogicalStatementSourceMap,state:"occupied"|"marker"|"blank"="occupied"
)=>{
  const attrs = statement.attrs.filter(attr => attr.key === key);
  const attr = attrs.length === 1 ? attrs[0] : undefined;
  const span = statement.payloadSpans[key];
  if (!attr?.physicalSpan || !span || statement.sourceRevision !== map.sourceRevision ||
      logical.logicalText.slice(attr.keyStart, attr.keyStart + key.length) !== key || attr.valueStart !== span.start || attr.valueEnd !== span.end ||
      logical.logicalText.slice(span.start, span.end) !== attr.value || attr.structuredReferenceMarkers?.length ||
      (state==="marker"?attr.value!==UNASSIGNED_GEOMETRY_REFERENCE_TOKEN:
        state==="blank"?attr.value!==""||span.start!==span.end:!attr.value||attr.value.includes(UNASSIGNED_GEOMETRY_REFERENCE_TOKEN))) return null;
  const physical = physicalSpanForLogicalRange(map, logical, span);
  if (!physical) return null;
  if(state==="blank"){
    // The parser's empty physical span owns no source characters. Derive
    // the exact insertion offset from the same logical slot, not its neighbour.
    const offset=logicalOffsetToPhysical(map,logical,span.start);
    if(offset==null||[attr.physicalSpan,statement.payloadPhysicalSpans?.[key]].some(recorded=>
      !recorded||recorded.sourceRevision!==map.sourceRevision||recorded.segments.length!==0))return null;
    return {attr,span,physical:{sourceRevision:map.sourceRevision,segments:[{from:offset,to:offset}]},keyStart:attr.keyStart};
  }
  for (const recorded of [attr.physicalSpan, statement.payloadPhysicalSpans?.[key]]) {
    if (!recorded || recorded.sourceRevision !== physical.sourceRevision ||
        recorded.segments.length !== physical.segments.length || physical.segments.some(({ from, to }, i) =>
          recorded.segments[i]?.from !== from || recorded.segments[i]?.to !== to)) return null;
  }
  return {attr,span,physical,keyStart:attr.keyStart};
};

/** One physical state classifier shared by the graph target census and
 * ordinary authored reference proof. A blank is not an occupied value. */
export const ordinaryConstructionArgumentState=(value:string)=>value===UNASSIGNED_GEOMETRY_REFERENCE_TOKEN?"marker" as const:
  value===""?"blank" as const:"occupied" as const;
export const isOrdinaryBlankReferenceArgument=(statement:ElementStatement,key:string):boolean=>{
  const attrs=statement.attrs.filter(attr=>attr.key===key);
  const schema=directConstructionGeometryArgument(statement,key);
  return attrs.length===1&&attrs[0]?.value===""&&!!schema;
};
export const ordinaryBlankReferenceArgumentSource=(statement:ElementStatement,key:string,logical:LogicalStatement,map:LogicalStatementSourceMap)=>{
  if(!isOrdinaryBlankReferenceArgument(statement,key))return null;
  const source=constructionArgumentSource(statement,key,logical,map,"blank"),schema=directConstructionGeometryArgument(statement,key);
  return source&&schema?{...source,schema}:null;
};

/** The physical edit stays at the canonical empty value, while any
 * actual whitespace fragment of that raw cell may activate it. Lexical
 * comments are never part of an activation region or the edit itself. */
export const ordinaryBlankReferenceActivationRegion=(statement:ElementStatement,key:string,logical:LogicalStatement,map:LogicalStatementSourceMap,position:number)=>{
  const blank=ordinaryBlankReferenceArgumentSource(statement,key,logical,map),raw=blank?.attr.rawValueSpan;
  const canonical=blank?.physical.segments[0];
  if(!blank||!raw||!canonical)return null;
  const start=logicalOffsetToPhysical(map,logical,raw.start,-1),end=canonical.from;
  const keyStart=logicalOffsetToPhysical(map,logical,blank.keyStart);
  // Key/colon belong to the exact same cell, not its sibling. The
  // compiler-scanned key must physically precede the raw empty value.
  if(start===null||keyStart===null||keyStart>start||start>end||position<keyStart||position>end||
     !new RegExp("^"+key+"\\s*:\\s*$","u").test(map.source.slice(keyStart,start)))return null;
  if(map.source.slice(start,end).trim()==="")return {from:keyStart,to:end};
  // Source-length-preserving lexical code distinguishes comments from
  // actual operands across continuation fragments.
  const code=map.lexicalLines.map(line=>line.code).join("\n");
  if(code.length!==map.source.length||code.slice(start,end).trim()!=="")return null;
  let lower=keyStart,upper=end,lineStart=0;
  for(const line of map.lexicalLines){
    for(const comment of line.comments){
      const from=lineStart+comment.start,to=lineStart+comment.end;
      if(from>=end||to<=start)continue;
      if(position>=from&&position<to)return null;
      if(to<=position)lower=Math.max(lower,to);
      else if(from>position)upper=Math.min(upper,from);
    }
    lineStart+=line.text.length+1;
    if(lineStart>end)break;
  }
  return position>=lower&&position<=upper&&map.source.slice(Math.max(lower,start),upper).trim()===""?{from:lower,to:upper}:null;
};

/** Exact direct occupied sibling activation inside a withheld construction.
 * Unlike a broad line fallback, its key and value are owned together. */
export const ordinaryDirectReferenceActivationRegion=(statement:ElementStatement,key:string,logical:LogicalStatement,map:LogicalStatementSourceMap)=>{
  const schema=directConstructionGeometryArgument(statement,key),attr=statement.attrs.find(row=>row.key===key);
  const state=attr&&ordinaryConstructionArgumentState(attr.value);
  const source=state&&state!=="blank"?constructionArgumentSource(statement,key,logical,map,state):null;
  if(!schema||!source||source.physical.segments.length!==1)return null;
  const region=physicalSpanForLogicalRange(map,logical,{start:source.keyStart,end:source.span.end});
  return region?.segments.length===1?region.segments[0]:null;
};

/** Same exact physical typed blank slot used at graph admission and
 * execution-withholding diagnostic reconciliation. Saved/formal sources
 * never use the authoring-only admission. */
export const ordinaryBlankDiagnosticSourceFor=(authored:ParseDslResult,index:number,diagnostic:DslDiagnostic)=>{
  const statement=authored.statements[index];
  const key=diagnostic.presentation?.parameters?.parameter;
  if(statement?.kind!=="element"||statement.exported||statement.extractPart||typeof key!=="string"||
     !authoredReferenceSlotOwnerFor(authored.statements,statement)||
     diagnostic.code!=="missing-attribute-value"||diagnostic.presentation?.key!=="diagnostic.missing-attribute-value"||
     diagnostic.line!==statement.line||diagnostic.column!==1||
     diagnostic.physicalSpan?.sourceRevision!==authored.sourceRevision||diagnostic.physicalSpan.segments.length!==0||
     diagnostic.statementIndex!==undefined&&diagnostic.statementIndex!==index)return null;
  const logical=authored.logicalStatementByRangeFrom.get(statement.documentRange.from);
  return logical?ordinaryBlankReferenceArgumentSource(statement,key,logical,authored.sourceMap):null;
};
export const isOrdinaryAuthoringBlankDiagnostic=(authored:ParseDslResult,diagnostic:DslDiagnostic)=>
  authored.statements.filter((_,index)=>!!ordinaryBlankDiagnosticSourceFor(authored,index,diagnostic)).length===1;
