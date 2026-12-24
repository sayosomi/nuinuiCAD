import { checkRuntimeDependencyActivationSelections, geometryValueOccurrenceKey, typedRuntimeImpactClosure,
  type CompiledDslDocument } from "@nuinuicad/nui-language";
import type { EvaluationResult } from "./evaluationTypes";
import { equalFinite } from "./runtimePublicationEquality";
import { generatedOccurrenceTemplateIndex } from "./runtimePublicationOwners";

type Frame = { compiled: CompiledDslDocument; result: EvaluationResult };
const diagnosticRows=(result:EvaluationResult)=>({
  errors:result.errors,warnings:result.warnings,geometryValueErrors:result.geometryValueErrors
});

/** Strict representation-preserving edits may retain a pre-existing error
 * only when both native frames publish the very same diagnostic and the
 * compiler proves that every attributed owner is outside the affected
 * dependency closure. Missing, changed or unattributed diagnostics are not
 * evidence that an affected construction was preserved. */
export const retainUnrelatedRuntimeDiagnostics = (
  before:Frame,after:Frame,affectedElementIds:readonly string[]
):boolean=>{
  if(!equalFinite(diagnosticRows(before.result),diagnosticRows(after.result)))return false;
  if(!before.result.errors.length&&!before.result.warnings.length&&!before.result.geometryValueErrors?.length)return true;
  const retained=(frame:Frame)=>{
    const {compiled,result}=frame,graph=compiled.typedDependencyGraph;
    if(!compiled.document||!graph)return false;
    const activation=checkRuntimeDependencyActivationSelections(graph,result.dependencyActivationSelections??new Map());
    if(activation.status!=="activation-census")return false;
    const influence=typedRuntimeImpactClosure(graph,{elements:affectedElementIds},activation.selections);
    if(influence.status!=="impact")return false;
    const {closure}=influence;
    const generated=generatedOccurrenceTemplateIndex(compiled,result);
    if(!generated)return false;
    const elements=new Set(compiled.document.elements.map(row=>row.id));
    const recipes=new Set((compiled.runtimeTransformationRecipes??compiled.transformationRecipes??[]).map(row=>row.id));
    const values=new Set(compiled.geometryValueProgram?.map(row=>geometryValueOccurrenceKey(row.occurrence))??[]);
    const unaffected=(id:string)=>{
      const template=generated.get(id)?.templateElementId;
      if(template)return elements.has(template)&&!closure.elements.has(template)&&!closure.elements.has(id);
      if(elements.has(id))return !closure.elements.has(id);
      if(recipes.has(id))return !closure.recipes.has(id);
      return false;
    };
    return result.errors.every(error=>unaffected(error.elementId)&&unaffected(error.missingDependencyId)&&
      (error.generatedTemplateElementId===undefined||
        generated.get(error.elementId)?.templateElementId===error.generatedTemplateElementId&&unaffected(error.generatedTemplateElementId)))&&
      result.warnings.every(warning=>unaffected(warning.elementId))&&
      (result.geometryValueErrors??[]).every(error=>{
        const id=geometryValueOccurrenceKey(error.occurrence);
        return values.has(id)&&!closure.values.has(id);
      });
  };
  return retained(before)&&retained(after);
};
