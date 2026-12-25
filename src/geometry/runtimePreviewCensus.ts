import { geometryValueOccurrenceKey, transformationStageKey } from "@nuinuicad/nui-language";
import type { EvaluationResult } from "./evaluationTypes";
import type { EvaluateDocumentInput } from "./rustEvaluationInput";
import { hasSemanticClosedPath, isLineLikeGeometryInput } from "./linePaths";
import { sourceSegmentsForGeometry } from "./offsetSourceSegments";
import type {CadElement,GeometryInputTarget} from "../types/geometry";
import {forGroupGeneratedElementId} from "./forGroupExpansion";
import type {nativeFrameLedger} from "./nativeFrameLedger";
import {evaluateTypedExpression,type ScalarEvaluationEnvironment} from "../scalars/expressionEvaluator";
import { equalFinite } from "./runtimePublicationEquality";

/** Independent, ordered input roster for render-only reflection. Read only
 * the already-calculated source rows, not the reflected coordinates. The
 * native copy kernel can discard degenerate segments; when the roster is
 * not statically determinate this check cannot issue its own proof. */
export const verifyRuntimePreviewCensus=(input:EvaluateDocumentInput,result:EvaluationResult,enabled:ReadonlySet<string>,
  schedule?:{generated:ReadonlyMap<string,CadElement>;frameByElementId:ReadonlyMap<string,{runtimeForGroupId:string;ordinal:number}>;
  ledger:NonNullable<ReturnType<typeof nativeFrameLedger>>;environment:ScalarEvaluationEnvironment}):"matched"|"mismatch"|"unsupported"=>{
  const elements=new Map(input.elements.map(element=>[element.id,element]));
  for(const [id,element] of [...elements,...schedule?.generated??[]]){
    if(element.type!=="symmetricCopyLine"||!enabled.has(id))continue;
    const frame=schedule?.frameByElementId.get(id),invocation=frame&&schedule?.ledger.byRuntime.get(frame.runtimeForGroupId);
    const ancestry=invocation&&frame?[...invocation.enter.ancestorOccurrencePath,{templateForGroupId:invocation.enter.templateForGroupId,iterationIndex:frame.ordinal}]:[];
    const runtimeId=(templateId:string)=>{
      if(!schedule)return templateId;
      for(let depth=ancestry.length-1;depth>=0;depth--){
        const step=ancestry[depth]!,owner=[...schedule.ledger.byRuntime.values()].find(candidate=>candidate.enter.templateForGroupId===step.templateForGroupId&&
          equalFinite(candidate.enter.ancestorOccurrencePath,ancestry.slice(0,depth)));
        if(!owner)continue;
        const resolved=forGroupGeneratedElementId({forGroupId:owner.enter.runtimeForGroupId,templateElementId:templateId,iterationIndex:step.iterationIndex});
        if(schedule.generated.has(resolved))return resolved;
      }
      return templateId;
    };
    const row=input.geometryInputTargets?.find(entry=>entry.elementId===element.id);
    const targets=row?.parameters.find(parameter=>parameter.parameterKey==="baseLineIds")?.target;
    const sources=targets&&Array.isArray(targets)?targets:element.baseLineIds.map(elementId=>({kind:"drawable" as const,elementId}));
    const expected=[];
    for(const source of sources){
      let resolved=source;
      if(source.kind==="forGroupOccurrence"&&schedule){
        let targetId:string|undefined;
        if(source.index===null){
          const direct=runtimeId(source.templateElementId);
          if(direct!==source.templateElementId)targetId=direct;
          else{
            const candidates=(result.forGroupGeneratedRows??[]).filter(row=>row.templateElementId===source.templateElementId);
            if(candidates.length===1)targetId=candidates[0]?.generatedElementId;
          }
        }else{
          const facts=frame&&schedule.ledger.frameBindings(frame.runtimeForGroupId,frame.ordinal);
          const ordinal=evaluateTypedExpression(source.index,{...schedule.environment,lookupBinding:key=>facts?.get(key)??schedule.environment.lookupBinding(key)});
          if(ordinal.status==="ok"&&ordinal.value.kind==="number"&&Number.isSafeInteger(ordinal.value.value)&&ordinal.value.value>=0)
            targetId=(result.forGroupGeneratedRows??[]).filter(row=>row.templateElementId===source.templateElementId)[ordinal.value.value]?.generatedElementId;
        }
        if(!targetId)return "unsupported";
        resolved={kind:"drawable",elementId:targetId,geometryType:source.geometryType,stagePath:source.stagePath,pointKey:source.pointKey} as GeometryInputTarget;
      }
      if(resolved.kind!=="drawable"&&resolved.kind!=="geometryValue")return "unsupported";
      const sourceId=resolved.kind==="drawable"?runtimeId(resolved.elementId):undefined;
      const stage="stagePath" in resolved?resolved.stagePath:undefined;
      const geometry=resolved.kind==="geometryValue"?result.computedGeometryValues?.get(geometryValueOccurrenceKey(resolved.occurrence))?.value:
        !stage?.length||stage.length===1&&stage[0]==="final"?result.computedGeometry.get(sourceId!):
        stage.length===1&&stage[0]==="base"?result.preMutationGeometry?.get(sourceId!):
        result.transformationStageGeometry?.get(transformationStageKey(sourceId!,undefined,stage));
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
      expected.push({sourceElementId:resolved.kind==="drawable"?sourceId:undefined,
        closed:hasSemanticClosedPath(geometry),segments:kept});
    }
    const actual=result.mirrorCopyPreviews?.get(id)?.groups.map(group=>({sourceElementId:group.sourceElementId,
      closed:group.closed,segments:group.segments.map(segment=>segment.kind)}));
    if(!equalFinite(expected,actual))return "mismatch";
  }
  return "matched";
};
