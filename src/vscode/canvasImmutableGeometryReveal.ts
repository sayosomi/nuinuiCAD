import { geometryValueOccurrenceKey, type DslRevealImmutableGeometryTarget } from "@nuinuicad/nui-language";
import type { ComputedGeometryValue, EvaluationResult } from "../geometry/evaluationTypes";
import { isComputedGeometryValuePublicationShape } from "../geometry/evaluationPayload";
import { geometryValuePoint } from "../geometry/geometryValueKernels";
import { sourceSegmentsForGeometry } from "../geometry/offsetSourceSegments";
import type { Point, SourceSegment } from "../geometry/offsetPathTypes";
import { canvasPathSegmentsDrawingBounds, type CanvasDrawingBounds } from "../geometry/canvasDrawingBounds";

export type ImmutableGeometryReveal = ({kind:"point";point:Point}|{kind:"path";segments:readonly SourceSegment[]}) & {displayName?:string};
const valueInterfaces={
  point:"point",line:"line",arcLine:"path",bezierCurve:"path",polyline:"path",offsetLine:"path",joinedPath:"path"
} satisfies Record<ComputedGeometryValue["kind"],"point"|"line"|"path">;

export const currentImmutableRevealGeometry = (
  evaluation:EvaluationResult, target:DslRevealImmutableGeometryTarget
):ImmutableGeometryReveal|null=>{
  const key=geometryValueOccurrenceKey(target.occurrence);
  if(evaluation.geometryValueErrors?.some(error=>geometryValueOccurrenceKey(error.occurrence)===key))return null;
  const entry=evaluation.computedGeometryValues?.get(key);
  if(!entry||geometryValueOccurrenceKey(entry.occurrence)!==key||!isComputedGeometryValuePublicationShape(entry.value))return null;
  const value=entry.value,actual=valueInterfaces[value.kind];
  const name=target.displayName ? {displayName:target.displayName} : {};
  if(actual!==target.interfaceType&&!(actual==="line"&&target.interfaceType==="path"))return null;
  if(value.kind==="point"||target.pointKey){
    const point=geometryValuePoint(value,target.pointKey);
    return point&&Number.isFinite(point.x)&&Number.isFinite(point.y)?{kind:"point",point:{x:point.x,y:point.y},...name}:null;
  }
  const segments=sourceSegmentsForGeometry(value);
  return segments.length?{kind:"path",segments,...name}:null;
};

export const immutableRevealGeometryBounds=(shape:ImmutableGeometryReveal):CanvasDrawingBounds|null=>
  shape.kind==="point"?{minX:shape.point.x,maxX:shape.point.x,minY:shape.point.y,maxY:shape.point.y}:
    canvasPathSegmentsDrawingBounds(shape.segments);
