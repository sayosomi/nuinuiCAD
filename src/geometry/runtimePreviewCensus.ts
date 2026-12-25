import { geometryValueOccurrenceKey, transformationStageKey } from "@nuinuicad/nui-language";
import type { EvaluationResult } from "./evaluationTypes";
import type { EvaluateDocumentInput } from "./rustEvaluationInput";
import { hasSemanticClosedPath, isLineLikeGeometryInput } from "./linePaths";
import { sourceSegmentsForGeometry } from "./offsetSourceSegments";
import { equalFinite } from "./runtimePublicationEquality";

/** Independent, ordered input roster for render-only reflection. Read only
 * the already-calculated source rows, not the reflected coordinates. The
 * native copy kernel can discard degenerate segments; when the roster is
 * not statically determinate this check cannot issue its own proof. */
export const verifyRuntimePreviewCensus=(input:EvaluateDocumentInput,result:EvaluationResult,enabled:ReadonlySet<string>):"matched"|"mismatch"|"unsupported"=>{
  for(const element of input.elements){
    if(element.type!=="symmetricCopyLine"||!enabled.has(element.id))continue;
    const row=input.geometryInputTargets?.find(entry=>entry.elementId===element.id);
    const targets=row?.parameters.find(parameter=>parameter.parameterKey==="baseLineIds")?.target;
    const sources=targets&&Array.isArray(targets)?targets:element.baseLineIds.map(elementId=>({kind:"drawable" as const,elementId}));
    const expected=[];
    for(const source of sources){
      if(source.kind!=="drawable"&&source.kind!=="geometryValue")return "unsupported";
      const stage="stagePath" in source?source.stagePath:undefined;
      const geometry=source.kind==="geometryValue"?result.computedGeometryValues?.get(geometryValueOccurrenceKey(source.occurrence))?.value:
        !stage?.length||stage.length===1&&stage[0]==="final"?result.computedGeometry.get(source.elementId):
        stage.length===1&&stage[0]==="base"?result.preMutationGeometry?.get(source.elementId):
        result.transformationStageGeometry?.get(transformationStageKey(source.elementId,undefined,stage));
      if(!isLineLikeGeometryInput(geometry))return "unsupported";
      const segments=sourceSegmentsForGeometry(geometry);
      // A root Bezier segment does not publish a length. Its nonzero
      // chord is a lower bound, not a second approximation of the curve.
      const lengths="segments" in geometry?geometry.segments.map(segment=>"length" in segment?segment.length:
        Math.max(Math.abs(segment.end.x-segment.start.x),Math.abs(segment.end.y-segment.start.y))):[geometry.length];
      if(lengths.length!==segments.length)return "unsupported";
      const kept=[];
      for(const [index,segment] of segments.entries()){
        const length=lengths[index];
        if(typeof length!=="number"||!Number.isFinite(length))return "unsupported";
        if(length>1e-8){kept.push(segment.kind);continue;}
        // Only a known native segment length, far below the copy kernel's
        // 1e-9 cutoff, proves that the segment is discarded. A chord alone
        // cannot prove a closed Bezier is degenerate; arc admission also
        // depends on radius/sweep. Near-threshold rows need the full witness.
        if(length<1e-10&&segment.kind!=="arc"&&geometry.kind!=="bezierCurve")continue;
        return "unsupported";
      }
      if(!kept.length)continue;
      expected.push({sourceElementId:source.kind==="drawable"?source.elementId:undefined,
        closed:hasSemanticClosedPath(geometry),segments:kept});
    }
    const actual=result.mirrorCopyPreviews?.get(element.id)?.groups.map(group=>({sourceElementId:group.sourceElementId,
      closed:group.closed,segments:group.segments.map(segment=>segment.kind)}));
    if(!equalFinite(expected,actual))return "mismatch";
  }
  return "matched";
};
