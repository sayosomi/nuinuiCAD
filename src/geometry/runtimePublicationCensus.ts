import { isComputedGeometryValuePublicationShape, isMirrorCopyPreviewPublicationShape } from "./evaluationPayload";
import {
  effectiveEvaluationElementIds, effectiveDrawElementIds, runtimeElementPublicationContract,
  geometryValueOccurrenceKey, type GeometryValueOccurrence, type RuntimeDrawablePublicationKind
} from "@nuinuicad/nui-language";
import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "./productionEvaluationContext";
import { prepareRustEvaluation, type PreparedRustEvaluation } from "./rustEvaluationRunner";
import type { EvaluationResult } from "./evaluationTypes";
import { equalFinite } from "./runtimePublicationEquality";

/** A compiler-projected static frame census. This deliberately does not
 * authorize edits or extrapolate across dynamic schedules. Later impact
 * proof owns conditional, generated, staged and scalar-history transitions.
 * Expected rows are derived from compiler input, never from native output. */
const issuedCensuses=new WeakMap<StaticCensus,StaticCensus>();
type StaticCensus = {
  readonly drawn: ReadonlyMap<string, readonly RuntimeDrawablePublicationKind[]>;
  readonly previews: ReadonlySet<string>;
  readonly values: ReadonlyMap<string,{ occurrence: GeometryValueOccurrence; interface: "point"|"line"|"path" }>;
  readonly evaluated: ReadonlySet<string>;
  readonly visible: ReadonlySet<string>;
  readonly instances: ReadonlyMap<string,ReadonlySet<string>>;
  readonly evaluationLimitIndex: number;
};
export type StaticRuntimeCensusResult =
  | {status:"static-census";census:StaticCensus}
  | {status:"input-mismatch"|"unsupported-runtime-control"|"ambiguous-compiler-publication"};

export const staticRuntimePublicationCensus = (compiled:LastGoodDslDocument,prepared:PreparedRustEvaluation,purpose?:"canvas-authoring"):StaticRuntimeCensusResult => {
  const expected=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({
    compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex,purpose
  }));
  if(!prepared.rustEligible||!expected.rustEligible||!equalFinite(expected.input,prepared.input))return {status:"input-mismatch"};
  const input=prepared.input;
  if((input.evaluationLimitIndex??input.elements.length)!==input.elements.length||
     input.elements.some(element=>element.type==="conditionalGroup"||element.type==="forGroup")||
     input.conditionExpressions?.length||input.bindingVersions?.conditionalOwners.length||input.bindingVersions?.forGroupOwners.length||
     input.propertyBindings?.some(entry=>["activity","enabled","visible"].includes(entry.parameterKey))||
     input.geometryValueProgram?.some(entry=>entry.lazy||entry.frameOwnerIds?.length||
       entry.occurrence.mappedMemberIndex!==undefined||entry.occurrence.runtimeGeneration!==undefined)) {
    return {status:"unsupported-runtime-control"};
  }
  const elements=new Map(input.elements.map(element=>[element.id,element]));
  if(elements.size!==input.elements.length)return {status:"ambiguous-compiler-publication"};
  const evaluated=effectiveEvaluationElementIds(input.elements,input.drawingModifiers);
  const visible=effectiveDrawElementIds(input.elements,input.drawingModifiers);
  const drawn=new Map<string,readonly RuntimeDrawablePublicationKind[]>(),previews=new Set<string>();
  for(const element of input.elements){
    if(!evaluated.has(element.id))continue;
    const contract=runtimeElementPublicationContract(element.type);
    if(contract.kind==="drawable")drawn.set(element.id,contract.allowedKinds);
    else if(contract.kind==="mirror-preview")previews.add(element.id);
  }
  const values=new Map<string,{occurrence:GeometryValueOccurrence;interface:"point"|"line"|"path"}>();
  for(const entry of input.geometryValueProgram??[]){
    const key=geometryValueOccurrenceKey(entry.occurrence);
    if(values.has(key))return {status:"ambiguous-compiler-publication"};
    values.set(key,{occurrence:entry.occurrence,interface:entry.declaredInterfaceType});
  }
  const instances=new Map<string,ReadonlySet<string>>();
  for(const snapshot of input.moduleMaterialization?.instances??[]){
    if(instances.has(snapshot.instanceId)||elements.get(snapshot.instanceId)?.type!=="moduleInstance"||
       snapshot.descendantIds.some(id=>!elements.has(id))||new Set(snapshot.descendantIds).size!==snapshot.descendantIds.length){
      return {status:"ambiguous-compiler-publication"};
    }
    instances.set(snapshot.instanceId,new Set(snapshot.descendantIds.filter(id=>drawn.has(id))));
  }
  const census:StaticCensus=Object.freeze({drawn,previews,values,evaluated,visible,instances,evaluationLimitIndex:input.elements.length});
  issuedCensuses.set(census,structuredClone(census));
  return {status:"static-census",census};
};

type CensusField = "computedGeometry"|"preMutationGeometry"|"mirrorCopyPreviews"|"computedGeometryValues"|
  "evaluatedElementIds"|"effectiveEnabledElementIds"|"effectiveVisibleElementIds"|"instanceBaseGeometry"|
  "evaluationLimitIndex"|"errors";
export type StaticCensusCheck = {status:"static-census-matches"} | {status:"unissued-or-modified-census"} |
  {status:"missing-publication"|"unexpected-publication"|"publication-type-mismatch"|"evaluation-failed";field:CensusField;key?:string};

const keysMatch=(expected:ReadonlySet<string>|ReadonlyMap<string,unknown>,actual:ReadonlySet<string>|ReadonlyMap<string,unknown>|undefined,
  field:CensusField): StaticCensusCheck=>{
  for(const key of expected.keys())if(!actual?.has(key))return {status:"missing-publication",field,key};
  for(const key of actual?.keys()??[])if(!expected.has(key))return {status:"unexpected-publication",field,key};
  return {status:"static-census-matches"};
};

/** Exact required roster and interface evidence for the static channels
 * above. No arithmetic tolerance, no reliance on a result proving that its
 * own omitted occurrence was unnecessary. Does not prove scalar, stage or
 * operation-specific semantics. */
export const verifyStaticRuntimePublicationCensus = (census:StaticCensus,evaluation:EvaluationResult):StaticCensusCheck => {
  const original=issuedCensuses.get(census);
  if(!original||!equalFinite(original,census))return {status:"unissued-or-modified-census"};
  if(evaluation.errors.length||evaluation.geometryValueErrors?.length)return {status:"evaluation-failed",field:"errors"};
  if(evaluation.evaluationLimitIndex!==census.evaluationLimitIndex)return {status:"publication-type-mismatch",field:"evaluationLimitIndex"};
  for(const field of ["computedGeometry","preMutationGeometry"] as const){
    const table=evaluation[field];
    const check=keysMatch(census.drawn,table,field);if(check.status!=="static-census-matches")return check;
    for(const [id,kinds] of census.drawn){
      const row=table?.get(id);
      if(!row||row.elementId!==id||!kinds.includes(row.kind))return {status:"publication-type-mismatch",field,key:id};
    }
  }
  const channelPairs=[
    [census.previews,evaluation.mirrorCopyPreviews,"mirrorCopyPreviews"],
    [census.values,evaluation.computedGeometryValues,"computedGeometryValues"],
    [census.evaluated,evaluation.evaluatedElementIds,"evaluatedElementIds"],
    [census.evaluated,evaluation.effectiveEnabledElementIds,"effectiveEnabledElementIds"],
    [census.visible,evaluation.effectiveVisibleElementIds,"effectiveVisibleElementIds"],
    [census.instances,evaluation.instanceBaseGeometry,"instanceBaseGeometry"]
  ] as const;
  for(const [expected,actual,field] of channelPairs){
    const check=keysMatch(expected,actual,field);if(check.status!=="static-census-matches")return check;
  }
  for(const id of census.previews)if(!isMirrorCopyPreviewPublicationShape(evaluation.mirrorCopyPreviews?.get(id)))
    return {status:"publication-type-mismatch",field:"mirrorCopyPreviews",key:id};
  for(const [key,expected] of census.values){
    const value=evaluation.computedGeometryValues?.get(key as ReturnType<typeof geometryValueOccurrenceKey>);
    const kind=value?.value?.kind;
    const contract=runtimeElementPublicationContract(expected.interface==="point"?"materializedPoint":
      expected.interface==="line"?"materializedLine":"materializedPath");
    if(!value||!isComputedGeometryValuePublicationShape(value.value)||!equalFinite(value.occurrence,expected.occurrence)||contract.kind!=="drawable"||
       !kind||!contract.allowedKinds.includes(kind))return {status:"publication-type-mismatch",field:"computedGeometryValues",key};
  }
  for(const [instanceId,ids] of census.instances){
    const rows=evaluation.instanceBaseGeometry?.get(instanceId)??[];
    const rowIds=new Set(rows.map(row=>row.elementId));
    if(rowIds.size!==rows.length)return {status:"unexpected-publication",field:"instanceBaseGeometry",key:instanceId};
    const check=keysMatch(ids,rowIds,"instanceBaseGeometry");if(check.status!=="static-census-matches")return check;
    for(const row of rows)if(!census.drawn.get(row.elementId)?.includes(row.kind)){
      return {status:"publication-type-mismatch",field:"instanceBaseGeometry",key:row.elementId};
    }
  }
  return {status:"static-census-matches"};
};

/** In dynamic or diagnostic-bearing documents, the full static census is not
 * available. Independently require the unconditional compiler-owned root
 * drawable/preview subset. This deliberately does not claim a complete
 * dynamic schedule or infer generated membership from the native response. */
export const verifyUnconditionalRuntimePublicationSubset = (
  compiled:LastGoodDslDocument,prepared:PreparedRustEvaluation,evaluation:EvaluationResult
):boolean=>{
  const expected=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({
    compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex
  }));
  if(!prepared.rustEligible||!expected.rustEligible||!equalFinite(expected.input,prepared.input))return false;
  const input=prepared.input,limit=input.evaluationLimitIndex??input.elements.length;
  const active=effectiveEvaluationElementIds(input.elements,input.drawingModifiers);
  const diagnosed=new Set(evaluation.errors.map(row=>row.elementId));
  const dynamicActivity=new Set(input.propertyBindings?.filter(row=>["activity","enabled","visible"].includes(row.parameterKey)).map(row=>row.elementId));
  for(const element of input.elements.slice(0,limit)){
    if(element.parentGroupId||element.conditionalBranch||dynamicActivity.has(element.id)||!active.has(element.id))continue;
    const contract=runtimeElementPublicationContract(element.type);
    if(diagnosed.has(element.id))continue; // the caller independently retains attributable diagnostics
    if(contract.kind==="drawable"){
      for(const table of [evaluation.computedGeometry,evaluation.preMutationGeometry]){
        const row=table?.get(element.id);
        if(!row||row.elementId!==element.id||!contract.allowedKinds.includes(row.kind))return false;
      }
    }else if(contract.kind==="mirror-preview"&&!isMirrorCopyPreviewPublicationShape(evaluation.mirrorCopyPreviews?.get(element.id)))return false;
  }
  return true;
};

/** A generated occurrence is not merely a provenance row: whenever the
 * actual schedule reports that occurrence as evaluated, its compiler-owned
 * publication kind must be present in both corresponding live channels.
 * Callers separately validate the generated template and dynamic schedule. */
export const verifyGeneratedRuntimePublicationMembership=(evaluation:EvaluationResult):boolean=>{
  const diagnosed=new Set(evaluation.errors.map(issue=>issue.elementId));
  for(const row of evaluation.forGroupGeneratedRows??[]){
    const id=row.generatedElementId;
    if(diagnosed.has(id)||evaluation.conditionInactiveElementIds?.has(id)||
      (!evaluation.evaluatedElementIds?.has(id)&&!evaluation.effectiveEnabledElementIds?.has(id)))continue;
    const contract=runtimeElementPublicationContract(row.elementType);
    if(contract.kind==="drawable"){
      for(const table of [evaluation.computedGeometry,evaluation.preMutationGeometry]){
        const value=table?.get(id);
        if(!value||value.elementId!==id||!contract.allowedKinds.includes(value.kind))return false;
      }
    }else if(contract.kind==="mirror-preview"&&!isMirrorCopyPreviewPublicationShape(evaluation.mirrorCopyPreviews?.get(id)))return false;
  }
  return true;
};
