import { typedRuntimeImpactClosure, type CompiledDslDocument } from "@nuinuicad/nui-language";
import type { PreparedRustEvaluation } from "../geometry/rustEvaluationRunner";
import type { EvaluationResult } from "../types/geometry";
import { runtimeBindingPublicationPlan, checkedScalarPublication, generatedOccurrenceTemplateIndex } from "../geometry/runtimePublicationOwners";

/** Static dependency closure from the canonical runtime graph, not a read
 * of source names or a geometry-equality heuristic. Dynamic control closure
 * is outside this static completion proof. */
export const affectedRuntimeFromSeeds=(compiled:CompiledDslDocument,seeds:{
  bindings?:readonly string[];versions?:readonly string[];elements?:readonly string[];values?:readonly string[];recipes?:readonly string[];
})=>{
  const graph=compiled.typedDependencyGraph;
  if(!graph)return null;
  const result=typedRuntimeImpactClosure(graph,seeds);
  if(result.status!=="impact")return null;
  const {bindings,versions,elements,stages,values,recipes}=result.closure;
  return {bindings,versions,elements,stages,values,recipes};
};

/** Only the actual static dependent closure may change after a typed
 * reference replacement. All unaffected publications remain identical. */
export const retainedAffectedRuntimeMatches=(
  beforeCompiled:CompiledDslDocument,beforePrepared:PreparedRustEvaluation,before:EvaluationResult,
  afterCompiled:CompiledDslDocument,afterPrepared:PreparedRustEvaluation,after:EvaluationResult,
  a:ReturnType<typeof affectedRuntimeFromSeeds>,b:ReturnType<typeof affectedRuntimeFromSeeds>,equal:(a:unknown,b:unknown)=>boolean,allowAffectedStageRosterChange=false
):boolean=>{
  if (!a || !b || before.errors.length || after.errors.length || before.geometryValueErrors?.length || after.geometryValueErrors?.length) return false;
  // Affected scalar rows may change value, not their independently
  // declared type or validity. Retained unpublished rows still use the
  // existing exact key census; no synthetic publication is required.
  const checkAffected=(compiled:CompiledDslDocument,prepared:PreparedRustEvaluation,evaluation:EvaluationResult,affected:ReadonlySet<string>)=>
    prepared.rustEligible&&[...evaluation.computedScalarBindings??[]].every(([id,actual])=>{
      if(!affected.has(id))return true;
      const plan=runtimeBindingPublicationPlan(compiled,prepared,id);
      return !!plan&&!!checkedScalarPublication(actual,plan.declaredType,equal);
    });
  if(!checkAffected(beforeCompiled,beforePrepared,before,a.bindings)||
     !checkAffected(afterCompiled,afterPrepared,after,b.bindings))return false;
  const retainMap = <K extends string, V>(
    old: ReadonlyMap<K,V> | undefined, next: ReadonlyMap<K,V> | undefined, oldAffected: ReadonlySet<string>, nextAffected: ReadonlySet<string>
  ) => {
    // Individually verified frames may omit an empty optional publication
    // when no runtime program needs it. A newly active scalar expression
    // can publish that empty map without adding or dropping any row.
    if (!old || !next) return (old?.size ?? 0) === 0 && (next?.size ?? 0) === 0;
    if (old.size !== next.size || [...old.keys()].some(key => !next.has(key))) return false;
    return [...old].every(([key,value]) => oldAffected.has(key) && nextAffected.has(key) || equal(value,next.get(key)));
  };
  // Dynamic publications are indexed by the compiler template and exact
  // generated occurrence path. The independent native frame has already
  // checked the complete roster; this transition may not change its
  // schedule, condition decisions, or any unrelated generated row.
  if(!equal(before.forGroupGeneratedRows,after.forGroupGeneratedRows)||
     !equal(before.conditionEvaluationTraces,after.conditionEvaluationTraces)||
     !equal(before.dependencyActivationSelections,after.dependencyActivationSelections))return false;
  const retainStages=()=>{
    const old=before.transformationStageGeometry,next=after.transformationStageGeometry;
    if(!allowAffectedStageRosterChange)return retainMap(old,next,a.stages,b.stages);
    // A source-proved recipe target change may remove its old checkpoint or
    // add the new one. Individual exact frame proofs still require every
    // actual checkpoint; this transition never permits unrelated omissions.
    return [...old??[]].every(([id,row])=>
      next?.has(id)?a.stages.has(id)&&b.stages.has(id)||equal(row,next.get(id)):a.stages.has(id))&&
      [...next?.keys()??[]].every(id=>old?.has(id)||b.stages.has(id));
  };
  const oldElements=new Set(a.elements),nextElements=new Set(b.elements);
  const oldRows=generatedOccurrenceTemplateIndex(beforeCompiled,before),newRows=generatedOccurrenceTemplateIndex(afterCompiled,after);
  if(!oldRows||!newRows)return false;
  for(const [id,row] of oldRows){
    if(a.elements.has(row.templateElementId)&&b.elements.has(row.templateElementId)){
      oldElements.add(id);nextElements.add(id);
    }
  }
  // A linear immutable binding can have an authored declaration history
  // even when the graph uses a binding edge rather than a version edge.
  // Derive the permitted history IDs from the canonical program, not rows.
  const affectedVersions=(compiled:CompiledDslDocument,prepared:PreparedRustEvaluation,closure:NonNullable<ReturnType<typeof affectedRuntimeFromSeeds>>)=>{
    const ids=new Set(closure.versions);
    for(const binding of closure.bindings){
      const plan=runtimeBindingPublicationPlan(compiled,prepared,binding);
      if(plan?.linear)ids.add(plan.declarationId);
    }
    return ids;
  };
  return retainMap(before.computedGeometry, after.computedGeometry, oldElements, nextElements) &&
    retainMap(before.preMutationGeometry, after.preMutationGeometry, oldElements, nextElements) &&
    retainMap(before.consumedGeometryInputs, after.consumedGeometryInputs, oldElements, nextElements) &&
    retainStages() &&
    retainMap(before.computedGeometryValues, after.computedGeometryValues, a.values, b.values) &&
    retainMap(before.computedScalarBindings, after.computedScalarBindings, a.bindings, b.bindings) &&
    retainMap(before.computedScalarBindingVersions, after.computedScalarBindingVersions, affectedVersions(beforeCompiled,beforePrepared,a), affectedVersions(afterCompiled,afterPrepared,b)) &&
    retainMap(before.effectiveDrawingModifierStrokes, after.effectiveDrawingModifierStrokes, oldElements, nextElements) &&
    equal(before.evaluatedElementIds, after.evaluatedElementIds) &&
    equal(before.effectiveEnabledElementIds, after.effectiveEnabledElementIds) &&
    equal(before.effectiveVisibleElementIds, after.effectiveVisibleElementIds);
};
