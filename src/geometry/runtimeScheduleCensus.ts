import type { ScalarEvaluation, ScalarValue } from "@nuinuicad/nui-language";
import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import type { EvaluationResult } from "./evaluationTypes";
import { runtimePublicationRoster, type RuntimePublicationRoster } from "./runtimeRosterRetention";
import { evaluateElements } from "./evaluate";
import { buildEvaluationOptions } from "./productionEvaluationContext";
import { prepareRustEvaluation, type PreparedRustEvaluation } from "./rustEvaluationRunner";
import { equalFinite } from "./runtimePublicationEquality";
import { generatedOccurrenceTemplateIndex } from "./runtimePublicationOwners";
import { effectiveDrawingModifierResolutionsFromResult } from "../model/drawingModifierInspection";
import { runtimePublicationFields, validateDecodedRuntimePublication } from "./runtimePublicationEvidence";
import type { ConditionEvaluationTrace } from "../scalars/conditionEvaluationTrace";
import type { BindingVersionRuntimeHistory } from "../scalars/linearMutationEvaluator";

// This is the independent schedule/identity check, NOT a tolerance or a
// statement that different numeric values have the same meaning. Native
// before/after preservation and the operation's own arithmetic proof remain
// exact/separately required. Only declared calculation fields are projected;
// unknown fields, occurrence indices, segment indices, types, nulls, and
// ordering must match. No coordinate-based identity matching is performed.
// Private symbol cannot collide with any ordinary wire string, number,
// object, or externally constructed Symbol with the same description.
const finiteCalculation=Symbol("finite-calculation");
const calculationFields = new Set([
  "x", "y", "length", "radius", "startAngleDeg", "endAngleDeg", "startTangentAngleDeg", "endTangentAngleDeg",
  "startHandleAngleDeg", "startHandleLength", "endHandleAngleDeg", "endHandleLength", "t", "sourceDpi",
  "targetPixelsPerMm", "scale", "angleDeg", "widthMm", "heightMm", "fontSize"
]);
const geometryShape = (value:unknown):unknown => {
  if(Array.isArray(value))return value.map(geometryShape);
  if(!value||typeof value!=="object")return value;
  return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,
    typeof item==="number"&&Number.isFinite(item)&&calculationFields.has(key)?finiteCalculation:
    // Direction of an arc is discrete even when its sweep is computed.
    key==="sweepAngleDeg"&&typeof item==="number"&&Number.isFinite(item)?Math.sign(item):geometryShape(item)]));
};
const scalarValue=(value:ScalarValue|undefined):unknown=>value?.kind==="number"&&Number.isFinite(value.value)
  ?{...value,value:finiteCalculation}:value;
const scalar=(value:ScalarEvaluation|undefined):unknown=>value?.status==="ok"?{...value,value:scalarValue(value.value)}:value;
const version=(value:BindingVersionRuntimeHistory):unknown=>({...value,evaluation:scalar(value.evaluation)});
export const runtimeConditionScheduleShape=(value:ConditionEvaluationTrace):unknown=>({...value,finalEvaluation:scalar(value.finalEvaluation),
  nodes:value.nodes.map(node=>({...node,evaluation:scalar(node.evaluation),comparisonOperands:node.comparisonOperands&&{
    ...node.comparisonOperands,left:scalarValue(node.comparisonOperands.left),right:scalarValue(node.comparisonOperands.right)
  }}))});
const map=<V>(values:ReadonlyMap<string,V>|undefined,project:(row:V)=>unknown)=>values===undefined?undefined:
  new Map([...values].map(([key,row])=>[key,project(row)]));

// Every publication channel needs an explicit policy. Inspection requests
// are a separate responsibility; these normal evaluation requests must not
// contain them. Styles, mutation order and generated loop values are never
// put through the geometry numeric projection.
const projectors={
  labelPresentation:()=>undefined,
  computedGeometry:(e:EvaluationResult)=>map(e.computedGeometry,geometryShape),
  mirrorCopyPreviews:(e:EvaluationResult)=>map(e.mirrorCopyPreviews,preview=>({...preview,groups:preview.groups.map(group=>({
    ...group,segments:geometryShape(group.segments)
  }))})),
  transformationStageGeometry:(e:EvaluationResult)=>map(e.transformationStageGeometry,geometryShape),
  computedGeometryValues:(e:EvaluationResult)=>map(e.computedGeometryValues,row=>({...row,value:geometryShape(row.value)})),
  geometryValueErrors:(e:EvaluationResult)=>e.geometryValueErrors,
  preMutationGeometry:(e:EvaluationResult)=>map(e.preMutationGeometry,geometryShape),
  consumedGeometryInputs:(e:EvaluationResult)=>map(e.consumedGeometryInputs,row=>({kind:row.kind,elementId:row.elementId,
    ...(row.originElementId?{originElementId:row.originElementId}:{})})),
  geometryMutationExecutions:(e:EvaluationResult)=>e.geometryMutationExecutions,
  instanceBaseGeometry:(e:EvaluationResult)=>map(e.instanceBaseGeometry,geometryShape),
  errors:(e:EvaluationResult)=>e.errors,
  warnings:(e:EvaluationResult)=>e.warnings,
  evaluatedElementIds:(e:EvaluationResult)=>e.evaluatedElementIds,
  evaluationLimitIndex:(e:EvaluationResult)=>e.evaluationLimitIndex,
  calculationOnlyElementIds:(e:EvaluationResult)=>e.calculationOnlyElementIds,
  effectiveVisibleElementIds:(e:EvaluationResult)=>e.effectiveVisibleElementIds,
  effectiveEnabledElementIds:(e:EvaluationResult)=>e.effectiveEnabledElementIds,
  effectiveDrawingModifierStrokes:(e:EvaluationResult)=>e.effectiveDrawingModifierStrokes,
  // The existing inspection owner normalizes an absent empty map.
  effectiveDrawingModifierResolutions:effectiveDrawingModifierResolutionsFromResult,
  conditionInactiveElementIds:(e:EvaluationResult)=>e.conditionInactiveElementIds,
  conditionEvaluationTraces:(e:EvaluationResult)=>map(e.conditionEvaluationTraces,runtimeConditionScheduleShape),
  dependencyActivationSelections:(e:EvaluationResult)=>e.dependencyActivationSelections,
  forGroupGeneratedRows:(e:EvaluationResult)=>e.forGroupGeneratedRows,
  moduleParameterOccurrences:(e:EvaluationResult)=>e.moduleParameterOccurrences,
  inspectionResult:(e:EvaluationResult)=>e.inspectionResult,
  localLoopInspectionResult:(e:EvaluationResult)=>e.localLoopInspectionResult,
  generatedLegacyRangeInspectionResult:(e:EvaluationResult)=>e.generatedLegacyRangeInspectionResult,
  generatedOccurrenceInputInspectionResult:(e:EvaluationResult)=>e.generatedOccurrenceInputInspectionResult,
  moduleLoopInspectionBatchResult:(e:EvaluationResult)=>e.moduleLoopInspectionBatchResult,
  computedScalarBindings:(e:EvaluationResult)=>map(e.computedScalarBindings,scalar),
  computedScalarBindingVersions:(e:EvaluationResult)=>map(e.computedScalarBindingVersions,version)
} satisfies Record<keyof typeof runtimePublicationFields,(e:EvaluationResult)=>unknown>;
type ScheduleField=keyof typeof projectors;
export type RuntimeScheduleCensusResult={status:"independent-schedule-matches"}|
  {status:"schedule-mismatch";fields:ScheduleField[]}|
  {status:"malformed-schedule-publication";field?:ScheduleField}|
  {status:"input-mismatch"|"unsupported-inspection"|"schedule-evaluation-failed"|"unproved-generated-owner"};

/** The dynamic compiler schedule witness uses the existing independent
 * reference execution to enumerate reached branches, concrete generated
 * occurrences, scalar versions, and named stage rows. It never compares
 * general coordinate/length user edits across kernels. The native receipt
 * and exact unrelated retention are separate, mandatory proof steps. */
export const verifyRuntimeScheduleCensusWithRoster=(compiled:LastGoodDslDocument,prepared:PreparedRustEvaluation,native:EvaluationResult):
  Exclude<RuntimeScheduleCensusResult,{status:"independent-schedule-matches"}>|{status:"independent-schedule-matches";roster:RuntimePublicationRoster}=>{
  const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
  const expectedInput=prepareRustEvaluation(compiled.document.elements,options);
  if(!prepared.rustEligible||!expectedInput.rustEligible||!equalFinite(prepared.input,expectedInput.input))return {status:"input-mismatch"};
  const schema=validateDecodedRuntimePublication(native);
  if(schema.status!=="valid-decoded-publication")return {status:"malformed-schedule-publication",...(schema.status==="malformed-publication"&&schema.field?{field:schema.field}:{})};
  if(native.inspectionResult||native.localLoopInspectionResult||native.generatedLegacyRangeInspectionResult||native.generatedOccurrenceInputInspectionResult||native.moduleLoopInspectionBatchResult)
    return {status:"unsupported-inspection"};
  const expected=evaluateElements(compiled.document.elements,options);
  if(expected.errors.length||native.errors.length||expected.geometryValueErrors?.length||native.geometryValueErrors?.length)
    return {status:"schedule-evaluation-failed"};
  if(!generatedOccurrenceTemplateIndex(compiled,expected)||!generatedOccurrenceTemplateIndex(compiled,native))return {status:"unproved-generated-owner"};
  const fields=(Object.keys(projectors) as ScheduleField[]).filter(field=>{
    try{return !equalFinite(projectors[field](expected),projectors[field](native));}catch{return true;}
  });
  return fields.length?{status:"schedule-mismatch",fields}:{status:"independent-schedule-matches",roster:runtimePublicationRoster(expected)};
};

export const verifyRuntimeScheduleCensus=(compiled:LastGoodDslDocument,prepared:PreparedRustEvaluation,native:EvaluationResult):RuntimeScheduleCensusResult=>{
  const result=verifyRuntimeScheduleCensusWithRoster(compiled,prepared,native);
  return result.status==="independent-schedule-matches"?{status:result.status}:result;
};
