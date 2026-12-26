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
