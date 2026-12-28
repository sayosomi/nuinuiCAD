import type {BelongingRangeSubject} from "../model/belongingRangeSelection";
import type {EvaluationResult} from "../types/geometry";
import {projectTemporaryLayerReveal} from "./canvasTemporaryRevealGeometry";

/** The same visible-only extent receipts used for Source Reveal; no geometry
 * is drawn a second time and hidden members are never admitted here. */
export const belongingRangeFrameBounds=(subject:BelongingRangeSubject,evaluation:EvaluationResult)=>{
  const pieces=subject.visibleMemberIds.flatMap(id=>{
    const geometry=evaluation.computedGeometry.get(id);
    return geometry?.elementId===id?[{id,visible:[{kind:"drawable" as const,id,geometry}],hidden:[]}]:[];
  });
  if(pieces.length!==subject.visibleMemberIds.length)return null;
  const projected=projectTemporaryLayerReveal(pieces,evaluation);
  return projected.boundsByTarget.size===pieces.length?projected.bounds:null;
};
