import { geometryValueOccurrenceKey } from "@nuinuicad/nui-language";
import type { GeometryInputTarget, PointAnchor } from "../types/geometry";
import type { EvaluateDocumentInput } from "./rustEvaluationInput";
import type { EvaluationResult } from "./evaluationTypes";
import { runtimeDrawableAtStage } from "./runtimeDrawablePublication";
import { geometryValuePoint } from "./geometryValueKernels";
import { isLineLikeGeometryInput, orderedPathStationFor, orderedSegmentStationFor } from "./linePaths";
import { derivedPoint } from "../model/pointAnchorsRuntime";

/** Recover a traversal from the exact compiled operands used by the current
 * native evaluation. The caller must supply the current prepared formal frame,
 * not a preview or a result from a different source revision. */
export const resolveRelativePathStation=(input:EvaluateDocumentInput,result:EvaluationResult,id:string)=>{
  const matches=input.elements.filter(item=>item.id===id);
  const element=matches.length===1?matches[0]:undefined;
  if(!element||(element.type!=="divisionPoint"&&element.type!=="lineDivisionPoint")||
    typeof element.placement.value!=="number"||!Number.isFinite(element.placement.value)||
    runtimeDrawableAtStage(result,id,["base"])?.kind!=="point"||
    result.geometryMutationExecutions?.some(execution=>execution.targetElementIds.includes(id)))return null;
  const rows=input.geometryInputTargets?.filter(row=>row.elementId===id)??[];
  if(rows.length>1)return null;
  const parameters=rows[0]?.parameters??[];
  const slot=(key:string)=>{
    const candidates=parameters.filter(row=>row.parameterKey===key);
    return candidates.length===1&&"kind" in candidates[0]!.target?candidates[0]!.target:null;
  };
  const immutableValueFor=(target:Extract<GeometryInputTarget,{kind:"geometryValue"}>)=>{
    const key=geometryValueOccurrenceKey(target.occurrence);
    const entry=result.computedGeometryValues?.get(key);
    return entry&&geometryValueOccurrenceKey(entry.occurrence)===key?entry.value:undefined;
  };
  const drawableFor=(elementId:string,stagePath?:readonly string[])=>{
    // A missing stage is only equivalent to final for an unmutated owner.
    if(!stagePath&&(result.geometryMutationExecutions?.some(execution=>execution.targetElementIds.includes(elementId))||
      !runtimeDrawableAtStage(result,elementId,["base"])))return undefined;
    return runtimeDrawableAtStage(result,elementId,stagePath)??undefined;
  };
  const valueFor=(target:GeometryInputTarget)=>{
    if(target.kind==="geometryValue")return immutableValueFor(target);
    if(target.kind==="drawable")return drawableFor(target.elementId,target.stagePath);
    return undefined;
  };
  const pointFor=(anchor:PointAnchor,key:string)=>{
    const target=slot(key);
    if(anchor.mode==="coordinate"){
      if(parameters.some(row=>row.parameterKey===key)||typeof anchor.x!=="number"||typeof anchor.y!=="number"||
        !Number.isFinite(anchor.x)||!Number.isFinite(anchor.y))return null;
      return {x:anchor.x,y:anchor.y};
    }
    const pointKey=anchor.mode==="reference"?undefined:anchor.pointKey;
    // Lowered Module anchors may contain a nonsemantic placeholder name, while
    // the prepared immutable operand alone identifies the exact occurrence.
    if(target?.kind==="geometryValue"){
      if(target.pointKey!==pointKey||
        (anchor.mode==="geometryValue"&&geometryValueOccurrenceKey(anchor.occurrence)!==geometryValueOccurrenceKey(target.occurrence)))return null;
      const value=immutableValueFor(target);
      return value?geometryValuePoint(value,target.pointKey):null;
    }
    if(anchor.mode==="geometryValue")return null;
    const elementId=anchor.mode==="reference"?anchor.pointId:anchor.elementId;
    if(target&&(target.kind!=="drawable"||target.elementId!==elementId||target.pointKey!==pointKey))return null;
    if(!target&&parameters.some(row=>row.parameterKey===key))return null;
    const value=drawableFor(elementId,target?.kind==="drawable"?target.stagePath:anchor.stagePath);
    if(!value)return null;
    return pointKey?derivedPoint(value,pointKey):value.kind==="point"?value:null;
  };
  if(element.type==="divisionPoint"){
    const start=pointFor(element.startPoint,"startPoint"),end=pointFor(element.endPoint,"endPoint");
    const traversal=start&&end?orderedSegmentStationFor(start,end):null;
    if(!traversal)return null;
    return {traversal,station:element.placement.kind==="ratio"?element.placement.value*traversal.length:element.placement.value,
      ratioLength:traversal.length};
  }
  const target=slot("endpoint");
  if(target?.kind==="drawable"&&target.elementId!==element.endpoint.lineId)return null;
  // The ordinary native wire stores an unmutated drawable's exact endpoint
  // ID directly, without a separate slot table. This is not a fallback for
  // missing entries within an explicit table or a path with stage mutations.
  const value=target?valueFor(target):input.geometryInputTargets===undefined
    ?drawableFor(element.endpoint.lineId):undefined;
  if(!isLineLikeGeometryInput(value))return null;
  const traversal=orderedPathStationFor(value,element.endpoint.endpointKey);
  if(!traversal)return null;
  return {traversal,station:element.placement.kind==="ratio"?element.placement.value*value.length:element.placement.value,
    ratioLength:value.length};
};
