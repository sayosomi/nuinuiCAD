import type { DslDiagnostic, DslDiagnosticPresentation } from "./dslTypes";
import { sameDocumentSourceIdentity } from "../document/multiDocumentPrimitives";

const sameValue = (left: unknown, right: unknown): boolean => JSON.stringify(left) === JSON.stringify(right);
const validRange = (range: {from:number;to:number}) => Number.isSafeInteger(range.from) &&
  Number.isSafeInteger(range.to) && range.from >= 0 && range.to > range.from;
const presentationKey = (presentation: DslDiagnosticPresentation | undefined) => presentation && [
  presentation.key,
  Object.entries(presentation.parameters ?? {}).sort(([left],[right])=>left.localeCompare(right))
];

/** An exact diagnostic receipt is deduplicated only when its authored owner,
 * position and compiler facts agree. Line/message alone cannot prove that
 * two independent failures have the same cause. Unproven ranges are retained. */
export const sameAuthoredDiagnosticFact = (left: DslDiagnostic, right: DslDiagnostic): boolean => {
  const samePhysical = left.physicalSpan && right.physicalSpan &&
    left.physicalSpan.segments.length > 0 && left.physicalSpan.segments.every(validRange) &&
    left.physicalSpan.sourceRevision === right.physicalSpan.sourceRevision &&
    sameValue(left.physicalSpan.segments,right.physicalSpan.segments);
  const sameQualified = left.location && right.location &&
    sameDocumentSourceIdentity(left.location.source,right.location.source) &&
    left.location.range.from === right.location.range.from && left.location.range.to === right.location.range.to &&
    validRange(left.location.range);
  if ((left.location || right.location) ? !sameQualified : !samePhysical) return false;
  if (left.physicalSpan && right.physicalSpan && !samePhysical) return false;
  return left.severity === right.severity && left.code === right.code && left.message === right.message &&
    left.origin === right.origin && left.bindingId === right.bindingId && left.elementId === right.elementId &&
    left.propertyKey === right.propertyKey && left.sourceRevision === right.sourceRevision &&
    sameValue(left.navigationTarget,right.navigationTarget) &&
    sameValue(left.expectedType,right.expectedType) && sameValue(left.actualType,right.actualType) &&
    sameValue(presentationKey(left.presentation),presentationKey(right.presentation)) &&
    sameValue(left.relatedInformation?.map(row=>[row.message,row.physicalSpan,presentationKey(row.presentation)]),
      right.relatedInformation?.map(row=>[row.message,row.physicalSpan,presentationKey(row.presentation)])) &&
    sameValue(left.isolatedExtractPart,right.isolatedExtractPart);
};

/** Reconcile a source resolver receipt with the private numeric type witness.
 * Only explicit equivalent causes on a proved authored token coalesce.
 * Independent errors may overlap and still must survive. */
export const mergeWitnessReferenceDiagnostic = (
  retained: DslDiagnostic[], diagnostic:DslDiagnostic, sourceRevision:number
):void=>{
  if(retained.some(existing=>sameAuthoredDiagnosticFact(existing,diagnostic)))return;
  const piece=diagnostic.physicalSpan?.segments.length===1?diagnostic.physicalSpan.segments[0]:null;
  const equivalents=retained.flatMap((existing,index)=>{
    const previous=existing.physicalSpan?.segments.length===1?existing.physicalSpan.segments[0]:null;
    if(!piece||!previous||existing.statementIndex!==diagnostic.statementIndex||
       existing.physicalSpan?.sourceRevision!==sourceRevision||diagnostic.physicalSpan?.sourceRevision!==sourceRevision||
       !validRange(piece)||!validRange(previous)||existing.location||diagnostic.location)return [];
    const sameToken=piece.from===previous.from&&piece.to===previous.to;
    if(diagnostic.code==="module-undefined-reference"&&sameToken&&
       (existing.code==="numeric-binding-unresolved"||existing.code==="undefined-binding")&&
       typeof diagnostic.presentation?.parameters?.name==="string"&&
       diagnostic.presentation.parameters.name===(existing.presentation?.parameters?.referencedName??existing.presentation?.parameters?.name))
      return [{index,detail:false}];
    if(existing.code==="numeric-binding-unresolved"&&existing.presentation?.parameters?.referenceKind==="authored-geometry-reference"&&
       (diagnostic.code==="module-unknown-geometry-property"&&sameToken||
        diagnostic.code==="module-geometry-property-reference"&&piece.from<=previous.from&&previous.to<=piece.to))
      return [{index,detail:true}];
    return [];
  });
  if(equivalents.length===1){
    if(equivalents[0]!.detail)retained[equivalents[0]!.index]=diagnostic;
  }else retained.push(diagnostic);
};
