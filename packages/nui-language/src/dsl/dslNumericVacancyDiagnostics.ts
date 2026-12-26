import { sameAuthoredDiagnosticFact } from "./dslDiagnosticFactIdentity";
import { compileSourceSemanticDiagnosticWitness } from "../document/sourceSemanticRenameCandidate";
import type { CompiledDslDocument } from "./dslDocument";
import type { DslDiagnostic, ParseDslResult } from "./dslTypes";
import { moduleGeometryArgumentSourceSlots, type GraphUnassignedReferenceTarget } from "./moduleUnassignedReference";
import { physicalToLogicalOffset, type DslPhysicalSpan } from "./logicalStatementSourceMap";
import { retainedStaticGeometryWitnessChoices } from "./dslMeasurementDraftSource";
import { directConstructionGeometryArgument } from "./dslGeometryReferenceRole";
import { constructionArgumentSource,ordinaryConstructionArgumentState } from "./dslConstructionArgumentSource";

/** Translate only unchanged authored character segments out of the private
 * witness. Failed overlap, provenance, or content checks never produce a
 * guessed physical position. The same projection is used for related spans. */
export const projectDiagnosticWitnessSpan = (
  span:DslPhysicalSpan|undefined,source:string,witness:string,sourceRevision:number,witnessRevision:number,
  replacements:readonly {from:number;to:number;delta:number}[]
):DslPhysicalSpan|null=>{
  if(!span||span.sourceRevision!==witnessRevision||!span.segments.length)return null;
  const segments=[];
  for(const segment of span.segments){
    if(segment.from>=segment.to||replacements.some(edit=>segment.from<edit.to&&segment.to>edit.from))return null;
    const shift=replacements.filter(edit=>edit.to<=segment.from).reduce((sum,edit)=>sum+edit.delta,0);
    const from=segment.from-shift,to=segment.to-shift;
    if(from<0||to>source.length||source.slice(from,to)!==witness.slice(segment.from,segment.to))return null;
    segments.push({from,to});
  }
  return {sourceRevision,segments};
};

/** Type-check occupied source that the unfinished receiver prevents the
 * ordinary binding compiler from visiting. A private numeric type witness
 * has no authority over the original dependency graph or any candidate.
 * Only diagnostics on unmodified authored characters may leave this pass. */
export const numericVacancySourceDiagnostics=(
  authored:ParseDslResult,before:CompiledDslDocument,ids:ReadonlyMap<number,string>,
  targets:ReadonlyMap<number,readonly GraphUnassignedReferenceTarget[]>,excluded:ReadonlySet<string>
):readonly DslDiagnostic[]|null=>{
  const source=authored.sourceMap.source,context=before.moduleRuntimeContext;
  if(!context)return null;
  const edits:{from:number;to:number;text:string}[]=[];
  for(const [index,slots] of targets){
    const statement=authored.statements[index];
    const geometries=slots.filter(slot=>!slot.numericVacancy);
    const choices=geometries.length?retainedStaticGeometryWitnessChoices(authored,context,index,excluded,geometries):null;
    if(geometries.length&&!choices)return null;
    for(const slot of slots){
      if(slot.numericVacancy){
        // A private number token supplies only the declared scalar type.
        if(slot.range.from!==slot.range.to)return null;
        edits.push({...slot.range,text:"1"});
        continue;
      }
      if(slot.structuredSlot||slot.phase||slot.parameterMeasurement)return null;
      if(statement?.kind==="moduleInstance"){
        const authorities=moduleGeometryArgumentSourceSlots(authored,context,index,"marker").filter(operand=>
          operand.label===slot.label&&operand.role===slot.role&&operand.geometryInterface===slot.geometryInterface&&
          operand.multiplicity===(slot.multiplicity??"single")&&operand.moduleArrayMemberIndex===slot.moduleArrayMemberIndex&&
          operand.range.from===slot.range.from&&operand.range.to===slot.range.to);
        if(authorities.length!==1)return null;
      }else{
        if(statement?.kind!=="element")return null;
        const logical=authored.logicalStatementByRangeFrom.get(statement.documentRange.from);
        const schema=directConstructionGeometryArgument(statement,slot.label);
        const attr=statement.attrs.find(row=>row.key===slot.label);
        const state=attr&&ordinaryConstructionArgumentState(attr.value);
        const operand=logical&&state&&state!=="occupied"?constructionArgumentSource(statement,slot.label,logical,authored.sourceMap,state):null;
        if(!schema||!operand||operand.physical.segments.length!==1||operand.physical.segments[0]?.from!==slot.range.from||
            operand.physical.segments[0]?.to!==slot.range.to||schema.role.role!==slot.role||
            schema.role.expectedGeometryInterface!==slot.geometryInterface||schema.role.multiplicity!==(slot.multiplicity??"single"))return null;
      }
      const spelling=slot.role==="endpoint"?(choices!.has("path")?`${choices!.get("path")}#start`:undefined):choices!.get(slot.geometryInterface);
      if(!spelling)return null;
      edits.push({...slot.range,text:slot.multiplicity==="multiple"?`[${spelling}]`:spelling});
    }
  }
  edits.sort((a,b)=>a.from-b.from||a.to-b.to);
  if(!edits.length||edits.some((edit,index)=>!Number.isSafeInteger(edit.from)||!Number.isSafeInteger(edit.to)||
    edit.from<0||edit.to<edit.from||edit.to>source.length||index>0&&(edit.from<edits[index-1]!.to||edit.from===edits[index-1]!.from)))return null;
  // Every geometry spelling was independently resolved to a compatible
  // retained static declaration. Only its hypothetical type is used; none
  // of these replacements can leave this diagnostic-only compiler pass.
  let witness=source,shift=0;
  const replacements=edits.map(edit=>{
    const from=edit.from+shift,to=from+edit.text.length,delta=edit.text.length-(edit.to-edit.from);
    witness=witness.slice(0,from)+edit.text+witness.slice(edit.to+shift);
    shift+=delta;
    return {from,to,delta};
  });
  const result=compileSourceSemanticDiagnosticWitness(witness,before,ids);
  if(!result)return null;
  const inverse=(span:DslPhysicalSpan|undefined)=>projectDiagnosticWitnessSpan(
    span,source,witness,authored.sourceRevision,result.sourceRevision,replacements);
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
    const same=diagnostics.some(previous=>sameAuthoredDiagnosticFact(previous,diagnostic));
    if(!same)diagnostics.push(diagnostic);
  }
  return diagnostics;
};
