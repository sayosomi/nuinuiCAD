import type { RuntimeImpactClosure } from "@nuinuicad/nui-language";
import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import type { EvaluationResultWithDrawingModifierInspection } from "../model/drawingModifierInspection";
import type { PreparedRustEvaluation } from "./rustEvaluationRunner";
import { runtimeConditionScheduleShape } from "./runtimeScheduleCensus";
import { retainedRuntimeLabelPresentation } from "./runtimeLabelPresentationRetention";
import { equalFinite } from "./runtimePublicationEquality";
import { runtimePublicationFields, validateDecodedRuntimePublication } from "./runtimePublicationEvidence";
import { retainRuntimeMap,retainRuntimeSet,type RuntimeRosterDelta,type RuntimeRosterField } from "./runtimeRosterRetention";
import { generatedOccurrenceTemplateIndex, runtimeBindingPublicationPlan } from "./runtimePublicationOwners";

type Result=EvaluationResultWithDrawingModifierInspection;
type PublicationField=keyof typeof runtimePublicationFields;
type Impact={compiled:LastGoodDslDocument;prepared:PreparedRustEvaluation;result:Result;closure:RuntimeImpactClosure};
export type RuntimeRetentionResult={status:"unrelated-publications-retained"}|
  {status:"retention-mismatch";field:PublicationField;key?:string}|
  {status:"unproved-generated-ownership"}|{status:"malformed-retention-publication";field?:PublicationField};

export type RuntimeRosterPlan={
  fields?:Partial<Record<RuntimeRosterField,RuntimeRosterDelta>>;
  instanceBaseRows?:ReadonlyMap<string,RuntimeRosterDelta>;
  evaluationLimitIndex?:{before:number;after:number};
};

type RetentionPlan={elements:Set<string>;stages:ReadonlySet<string>;values:ReadonlySet<string>;
  bindings:ReadonlySet<string>;versions:Set<string>;parameterKeys:Set<string>};
const retainedOwners=(impact:Impact,parameterKeys:ReadonlySet<string>):RetentionPlan|null=>{
  const {compiled,prepared,result,closure}=impact;
  const generated=generatedOccurrenceTemplateIndex(compiled,result);
  if(!generated)return null;
  const elements=new Set(closure.elements);
  for(const [id,row] of generated)if(closure.elements.has(row.templateElementId))elements.add(id);
  const versions=new Set(closure.versions);
  for(const binding of closure.bindings){
    const plan=runtimeBindingPublicationPlan(compiled,prepared,binding);
    if(plan?.linear)versions.add(plan.declarationId);
  }
  return {elements,versions,stages:closure.stages,values:closure.values,bindings:closure.bindings,parameterKeys:new Set(parameterKeys)};
};

/** Exact retained publication comparison, only after both independent native
 * frames/census and compiler impact have been verified. No cross-kernel
 * numeric comparison and no generic tolerance. The caller still proves the
 * requested operation's meaning and source commit freshness separately. */
export const verifyRuntimeRetention=(before:Impact,after:Impact,
  parameterKeys:ReadonlySet<string>=new Set(),roster:RuntimeRosterPlan={},
  publicationScope?:{constructionCaptures?:ReadonlySet<string>;attributeOwners?:ReadonlySet<string>;attributeFields?:ReadonlyMap<string,ReadonlySet<string>>;styleFields?:ReadonlyMap<string,ReadonlySet<"color"|"fill">>;stageIdentity?:{before:ReadonlyMap<string,string>;after:ReadonlyMap<string,string>;replaceAffected?:true}}):RuntimeRetentionResult=>{
  for(const frame of [before,after]){
    const schema=validateDecodedRuntimePublication(frame.result);
    if(schema.status!=="valid-decoded-publication")return {status:"malformed-retention-publication",...(schema.status==="malformed-publication"&&schema.field?{field:schema.field}:{})};
  }
  const a=retainedOwners(before,parameterKeys),b=retainedOwners(after,parameterKeys);
  if(!a||!b)return {status:"unproved-generated-ownership"};
  const old=before.result,next=after.result;
  const both=(field:keyof RetentionPlan)=>(key:string)=>a[field].has(key)&&b[field].has(key);
  const elements=both("elements");
  const broadAttribute=(id:string)=>publicationScope?.attributeOwners?
    !publicationScope.attributeFields&&publicationScope.attributeOwners.has(id):elements(id);
  const exactAttributeFields=(id:string)=>new Set<string>([
    ...publicationScope?.attributeFields?.get(id)??[],...publicationScope?.styleFields?.get(id)??[]]);
  const attribute=(id:string)=>broadAttribute(id)||exactAttributeFields(id).size>0;
  const retainPaintFields=(x:unknown,y:unknown,id:string)=>{
    if(broadAttribute(id))return true;
    const fields=exactAttributeFields(id);
    if(!fields.size||!x||!y||typeof x!=="object"||typeof y!=="object")return false;
    // Stroke style is the wire spelling of resolution.lineType.
    if(fields.has("lineType"))fields.add("style");
    const retained=(value:object)=>Object.fromEntries(Object.entries(value).filter(([field])=>!fields.has(field)));
    return equalFinite(retained(x),retained(y));
  };
  const retainMap=<K extends string,V>(field:RuntimeRosterField,old:ReadonlyMap<K,V>|undefined,next:ReadonlyMap<K,V>|undefined,
    mayChange:(key:K)=>boolean,changed?:(a:V,b:V,key:K)=>boolean,independentlyEmptyOptional=false)=>
    retainRuntimeMap(old,next,mayChange,changed,independentlyEmptyOptional,roster.fields?.[field]);
  const retainSet=(field:RuntimeRosterField,old:ReadonlySet<string>|undefined,next:ReadonlySet<string>|undefined)=>
    retainRuntimeSet(old,next,roster.fields?.[field]);
  const retainBase=(oldRows:NonNullable<Result["instanceBaseGeometry"]> extends Map<string,infer T>?T:never,
    newRows:NonNullable<Result["instanceBaseGeometry"]> extends Map<string,infer T>?T:never,instanceId:string)=>{
    const delta=roster.instanceBaseRows?.get(instanceId),old=new Map(oldRows.map(row=>[row.elementId,row])),next=new Map(newRows.map(row=>[row.elementId,row]));
    return old.size===oldRows.length&&next.size===newRows.length&&
      retainRuntimeMap(old,next,elements,undefined,false,delta)&&
      equalFinite(oldRows.filter(row=>!delta?.removed.has(row.elementId)).map(row=>row.elementId),
        newRows.filter(row=>!delta?.added.has(row.elementId)).map(row=>row.elementId));
  };
  for(const [id] of roster.instanceBaseRows??[]){
    const oldRows=old.instanceBaseGeometry?.get(id),newRows=next.instanceBaseGeometry?.get(id);
    if(!oldRows||!newRows||!retainBase(oldRows,newRows,id))return {status:"retention-mismatch",field:"instanceBaseGeometry",key:id};
  }
  const retainCanonicalStages=()=>{
    const canonical=publicationScope?.stageIdentity;
    if(!canonical)return retainMap("transformationStageGeometry",old.transformationStageGeometry,next.transformationStageGeometry,both("stages"));
    // A positional raw stage key may now denote a different producer. Each
    // previously published checkpoint must survive under its authored identity.
    const collect=(rows:Result["transformationStageGeometry"],identity:ReadonlyMap<string,string>)=>{
      const byIdentity=new Map<string,{key:string;row:NonNullable<Result["transformationStageGeometry"]> extends ReadonlyMap<string,infer R>?R:never}>();
      for(const [key,row] of rows??[]){
        const id=identity.get(key);if(!id||byIdentity.has(id))return null;
        byIdentity.set(id,{key,row});
      }
      return byIdentity;
    };
    const prior=collect(old.transformationStageGeometry,canonical.before),later=collect(next.transformationStageGeometry,canonical.after);
    return !!prior&&!!later&&[...prior].every(([id,previous])=>{
      const current=later.get(id);
      if(!current)return !!canonical.replaceAffected&&a.stages.has(previous.key);
      return (canonical.replaceAffected?a.stages.has(previous.key)&&b.stages.has(current.key):both("stages")(current.key))||
        equalFinite(previous.row,current.row);
    })&&[...later].every(([id,current])=>prior.has(id)||b.stages.has(current.key)||
      !canonical.replaceAffected&&!old.computedGeometry.has(current.row.elementId));
  };
  // All publication fields are classified here. Exact is the default policy
  // for controls, schedule, diagnostics, inspection and non-arithmetic style
  // state. New channels must be accounted for at compile time.
  const rules={
    labelPresentation:()=>retainedRuntimeLabelPresentation(old,next),
    computedGeometry:()=>retainMap("computedGeometry",old.computedGeometry,next.computedGeometry,elements),
    mirrorCopyPreviews:()=>retainMap("mirrorCopyPreviews",old.mirrorCopyPreviews,next.mirrorCopyPreviews,elements),
    transformationStageGeometry:retainCanonicalStages,
    computedGeometryValues:()=>retainMap("computedGeometryValues",old.computedGeometryValues,next.computedGeometryValues,both("values")),
    geometryValueErrors:()=>equalFinite(old.geometryValueErrors,next.geometryValueErrors),
    preMutationGeometry:()=>retainMap("preMutationGeometry",old.preMutationGeometry,next.preMutationGeometry,
      id=>elements(id)&&(!publicationScope?.constructionCaptures||publicationScope.constructionCaptures.has(id))),
    consumedGeometryInputs:()=>retainMap("consumedGeometryInputs",old.consumedGeometryInputs,next.consumedGeometryInputs,
      id=>elements(id)&&(!publicationScope?.constructionCaptures||publicationScope.constructionCaptures.has(id))),
    geometryMutationExecutions:()=>equalFinite(old.geometryMutationExecutions,next.geometryMutationExecutions),
    instanceBaseGeometry:()=>retainMap("instanceBaseGeometry",old.instanceBaseGeometry,next.instanceBaseGeometry,()=>true,retainBase),
    errors:()=>equalFinite(old.errors,next.errors),
    warnings:()=>equalFinite(old.warnings,next.warnings),
    evaluatedElementIds:()=>retainSet("evaluatedElementIds",old.evaluatedElementIds,next.evaluatedElementIds),
    evaluationLimitIndex:()=>roster.evaluationLimitIndex?
      old.evaluationLimitIndex===roster.evaluationLimitIndex.before&&next.evaluationLimitIndex===roster.evaluationLimitIndex.after&&
      old.evaluationLimitIndex===(before.prepared.input.evaluationLimitIndex??before.prepared.input.elements.length)&&
      next.evaluationLimitIndex===(after.prepared.input.evaluationLimitIndex??after.prepared.input.elements.length):
      equalFinite(old.evaluationLimitIndex,next.evaluationLimitIndex),
    calculationOnlyElementIds:()=>equalFinite(old.calculationOnlyElementIds,next.calculationOnlyElementIds),
    effectiveVisibleElementIds:()=>retainSet("effectiveVisibleElementIds",old.effectiveVisibleElementIds,next.effectiveVisibleElementIds),
    effectiveEnabledElementIds:()=>retainSet("effectiveEnabledElementIds",old.effectiveEnabledElementIds,next.effectiveEnabledElementIds),
    effectiveDrawingModifierStrokes:()=>retainMap("effectiveDrawingModifierStrokes",old.effectiveDrawingModifierStrokes,next.effectiveDrawingModifierStrokes,attribute,retainPaintFields),
    effectiveDrawingModifierResolutions:()=>retainMap("effectiveDrawingModifierResolutions",old.effectiveDrawingModifierResolutions,next.effectiveDrawingModifierResolutions,attribute,retainPaintFields),
    conditionInactiveElementIds:()=>retainSet("conditionInactiveElementIds",old.conditionInactiveElementIds,next.conditionInactiveElementIds),
    // Dependent conditions can recompute their numeric operands while the
    // selected branch and reached expression structure remain unchanged.
    // Only exact compiler-owned affected controller IDs may do so; actual
    // branch/activation and roster transitions require their own proof.
    conditionEvaluationTraces:()=>retainMap("conditionEvaluationTraces",old.conditionEvaluationTraces,next.conditionEvaluationTraces,elements,
      (a,b)=>equalFinite(runtimeConditionScheduleShape(a),runtimeConditionScheduleShape(b))),
    dependencyActivationSelections:()=>equalFinite(old.dependencyActivationSelections,next.dependencyActivationSelections),
    forGroupGeneratedRows:()=>equalFinite(old.forGroupGeneratedRows,next.forGroupGeneratedRows),
    moduleParameterOccurrences:()=>retainMap("moduleParameterOccurrences",old.moduleParameterOccurrences,next.moduleParameterOccurrences,both("parameterKeys")),
    inspectionResult:()=>equalFinite(old.inspectionResult,next.inspectionResult),
    localLoopInspectionResult:()=>equalFinite(old.localLoopInspectionResult,next.localLoopInspectionResult),
    generatedLegacyRangeInspectionResult:()=>equalFinite(old.generatedLegacyRangeInspectionResult,next.generatedLegacyRangeInspectionResult),
    generatedOccurrenceInputInspectionResult:()=>equalFinite(old.generatedOccurrenceInputInspectionResult,next.generatedOccurrenceInputInspectionResult),
    moduleLoopInspectionBatchResult:()=>equalFinite(old.moduleLoopInspectionBatchResult,next.moduleLoopInspectionBatchResult),
    // The independent schedule verifies presence on each source separately.
    // A representation change can remove the last scalar program; empty
    // optional scalar maps have no retained result row to compare.
    computedScalarBindings:()=>retainMap("computedScalarBindings",old.computedScalarBindings,next.computedScalarBindings,both("bindings"),undefined,true),
    computedScalarBindingVersions:()=>retainMap("computedScalarBindingVersions",old.computedScalarBindingVersions,next.computedScalarBindingVersions,both("versions"),undefined,true)
  } satisfies Record<PublicationField,()=>boolean>;
  for(const field of Object.keys(rules) as PublicationField[])if(!rules[field]())return {status:"retention-mismatch",field};
  return {status:"unrelated-publications-retained"};
};

export const verifySameRosterRuntimeRetention=(before:Impact,after:Impact,parameterKeys:ReadonlySet<string>=new Set())=>
  verifyRuntimeRetention(before,after,parameterKeys);
