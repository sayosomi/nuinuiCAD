import { transformationStageKey } from "@nuinuicad/nui-language";
import type { EvaluationResult } from "./evaluationTypes";

/** Canonical publication locations for an actual runtime geometry owner.
 * Base/final are ordinary captures, while named checkpoints have their own
 * key. An indexed base/final template does not establish a concrete owner. */
export const runtimeGeometryStagePublication = (
  evaluation: EvaluationResult,
  ownerId: string,
  stagePath: readonly string[],
  occurrenceIndex?: string
) => {
  if(stagePath.length===1&&stagePath[0]==="base")
    return occurrenceIndex===undefined?evaluation.preMutationGeometry?.get(ownerId):undefined;
  if(stagePath.length===1&&stagePath[0]==="final")
    return occurrenceIndex===undefined?evaluation.computedGeometry.get(ownerId):undefined;
  return evaluation.transformationStageGeometry?.get(transformationStageKey(ownerId,occurrenceIndex,stagePath));
};
