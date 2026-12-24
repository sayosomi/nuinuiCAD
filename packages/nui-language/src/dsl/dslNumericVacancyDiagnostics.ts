import { compileSourceSemanticDiagnosticWitness } from "../document/sourceSemanticRenameCandidate";
import type { CompiledDslDocument } from "./dslDocument";
import type { DslDiagnostic, ParseDslResult } from "./dslTypes";
import type { GraphUnassignedReferenceTarget } from "./moduleUnassignedReference";
import { physicalToLogicalOffset, type DslPhysicalSpan } from "./logicalStatementSourceMap";

/** Type-check occupied source that the unfinished receiver prevents the
 * ordinary binding compiler from visiting. A private numeric type witness
 * has no authority over the original dependency graph or any candidate.
 * Only diagnostics on unmodified authored characters may leave this pass. */
export const numericVacancySourceDiagnostics=(
  authored:ParseDslResult,before:CompiledDslDocument,ids:ReadonlyMap<number,string>,
  targets:ReadonlyMap<number,readonly GraphUnassignedReferenceTarget[]>
):readonly DslDiagnostic[]|null=>{
  const source=authored.sourceMap.source;
  const holes=[...targets.values()].flat().filter(slot=>slot.numericVacancy).map(slot=>slot.range.from).sort((a,b)=>a-b);
  if(!holes.length||new Set(holes).size!==holes.length||holes.some(offset=>!Number.isSafeInteger(offset)||offset<0||offset>source.length))return null;
  // A numeric literal supplies the declared scalar type in the canonical
  // compiler only. Never publish that literal, a compiled object, a graph
  // edge, or geometry from this hypothetical document to the caller.
  const typeToken="1";
  let witness=source;
  const insertions=holes.map((offset,index)=>({offset,from:offset+index*typeToken.length,to:offset+(index+1)*typeToken.length}));
  for(const insertion of insertions)witness=witness.slice(0,insertion.from)+typeToken+witness.slice(insertion.from);
  const result=compileSourceSemanticDiagnosticWitness(witness,before,ids);
  if(!result)return null;
  const inverse=(span:DslPhysicalSpan|undefined):DslPhysicalSpan|null=>{
    if(!span||span.sourceRevision!==result.sourceRevision||!span.segments.length)return null;
    const segments=[];
    for(const segment of span.segments){
      if(segment.from>=segment.to||insertions.some(insert=>segment.from<insert.to&&segment.to>insert.from))return null;
      const shift=insertions.filter(insert=>insert.to<=segment.from).length*typeToken.length;
      const from=segment.from-shift,to=segment.to-shift;
      if(from<0||to>source.length||source.slice(from,to)!==witness.slice(segment.from,segment.to))return null;
      segments.push({from,to});
    }
    return {sourceRevision:authored.sourceRevision,segments};
  };
  const diagnostics:DslDiagnostic[]=[];
  for(const issue of result.diagnostics){
    if(issue.location&&issue.location.source.kind!=="root-current")return null;
    const physicalSpan=inverse(issue.physicalSpan);
    // Fail closed instead of blaming an invented operand, or guessing a
    // physical destination from a line-only diagnostic.
    if(!physicalSpan)return null;
    const owners=authored.statements.flatMap((statement,index)=>statement.kind==="element"&&statement.extractPart?[]:
      ids.has(index)&&physicalSpan.segments.every(segment=>segment.from>=statement.documentRange.from&&segment.to<=statement.documentRange.to)
        ?[{statement,index}]:[]);
    const owner=owners.length===1?owners[0]:undefined;
    if(!owner)return null;
    const logical=authored.logicalStatementByRangeFrom.get(owner.statement.documentRange.from);
    const from=logical&&physicalToLogicalOffset(authored.sourceMap,logical,physicalSpan.segments[0]!.from);
    if(from===undefined||from===null)return null;
    const relatedInformation=issue.relatedInformation?.flatMap(related=>{
      const physicalSpan=inverse(related.physicalSpan);
      return physicalSpan?[{...related,physicalSpan}]:[];
    });
    // The witness's runtime IDs and navigation receipt are private and may
    // not escape. Only the compiler issue and original authored range survive.
    const diagnostic:DslDiagnostic={severity:issue.severity,line:owner.statement.line,column:from+1,
      statementIndex:owner.index,code:issue.code,message:issue.message,presentation:issue.presentation,
      expectedType:issue.expectedType,actualType:issue.actualType,exactSpanOnly:true,
      physicalSpan,sourceRevision:authored.sourceRevision,...(relatedInformation?.length?{relatedInformation}:{})};
    const same=diagnostics.some(previous=>previous.code===diagnostic.code&&
      JSON.stringify(previous.physicalSpan)===JSON.stringify(diagnostic.physicalSpan));
    if(!same)diagnostics.push(diagnostic);
  }
  return diagnostics;
};
