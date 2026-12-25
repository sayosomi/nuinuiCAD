import { transformationStageKey } from "@nuinuicad/nui-language";
import type { EvaluationResult,ComputedGeometry } from "./evaluationTypes";

/** Exact runtime publication for a caller-proved owner and stage.
 * Visibility, diagnostics, freshness and operation constraints remain the
 * caller's responsibility; never substitute another stage or owner. */
export const runtimeDrawableAtStage=(evaluation:EvaluationResult,id:string,stagePath:readonly string[]=["final"]):ComputedGeometry|null=>{
  if(!id||stagePath.length!==1)return null;
  const stage=stagePath[0];
  const row=stage==="final"?evaluation.computedGeometry.get(id)
    :stage==="base"?evaluation.preMutationGeometry?.get(id)
    :/^\$prefix:(0|[1-9]\d*)$/.test(stage!)?evaluation.transformationStageGeometry?.get(transformationStageKey(id,undefined,stagePath)):undefined;
  return row?.elementId===id?row:null;
};
