import { geometryValueOccurrenceKey, type DslRevealImmutableGeometryTarget } from "@nuinuicad/nui-language";
import type { CadElement } from "../types/geometry";
import { generatedOccurrenceRowsWithOrdinals, runtimeOccurrenceIdsFor } from "../model/runtimeOccurrence";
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

/** An immutable template occurrence may be shared by multiple loop frames.
 * Only a unique actual Module invocation can give the value an ordinal; do
 * not name the last stored value after multiple invocations. Ancestor names
 * come from the same reconstructed generated IDs, never display strings. */
const currentImmutableRevealName = (
  evaluation:EvaluationResult, target:DslRevealImmutableGeometryTarget, elements:readonly CadElement[]
):string|undefined=>{
  const plan=target.generatedDisplayName;
  if(!plan)return target.displayName;
  const generated=plan.parts.filter(part=>part.generatedOwnerId!==undefined);
  const deepest=generated.at(-1)?.generatedOwnerId;
  if(!deepest)return undefined;
  const sourceRows=evaluation.forGroupGeneratedRows??[];
  const rows=[...generatedOccurrenceRowsWithOrdinals(sourceRows)];
  const lastRows=rows.filter(({row})=>row.templateElementId===deepest);
  if(lastRows.length!==1||sourceRows.filter(row=>row?.templateElementId===deepest).length!==1)return undefined;
  const byId=new Map(elements.map(element=>[element.id,element]));
  if(byId.size!==elements.length)return undefined;
  const deepestTemplate=byId.get(deepest);
  if(deepestTemplate?.type!=="moduleInstance")return undefined;
  const ancestorIds=runtimeOccurrenceIdsFor(deepestTemplate,byId,lastRows[0]!.row);
  if(!ancestorIds)return undefined;
  const ordinals=new Map<string,number>();
  for(const part of generated){
    const templateId=part.generatedOwnerId!;
    const id=ancestorIds.get(templateId), template=byId.get(templateId);
    if(!id||template?.type!=="moduleInstance")return undefined;
    const matching=rows.filter(({row})=>row.templateElementId===templateId&&row.generatedElementId===id);
    if(matching.length!==1||rows.filter(({row})=>row.generatedElementId===id).length!==1||
        sourceRows.filter(row=>row?.templateElementId===templateId).length!==rows.filter(({row})=>row.templateElementId===templateId).length||
        evaluation.conditionInactiveElementIds?.has(id)||evaluation.errors.some(error=>error.elementId===id)||
        !runtimeOccurrenceIdsFor(template,byId,matching[0]!.row))return undefined;
    ordinals.set(templateId,matching[0]!.ordinal);
  }
  return plan.parts.map(part=>part.name+(part.indexed&&part.generatedOwnerId!==undefined
    ? `[${ordinals.get(part.generatedOwnerId)}]`:"")).join("::")+plan.suffix;
};

export const currentImmutableRevealGeometry = (
  evaluation:EvaluationResult, target:DslRevealImmutableGeometryTarget, elements:readonly CadElement[]=[]
):ImmutableGeometryReveal|null=>{
  const key=geometryValueOccurrenceKey(target.occurrence);
  if(evaluation.geometryValueErrors?.some(error=>geometryValueOccurrenceKey(error.occurrence)===key))return null;
  const entry=evaluation.computedGeometryValues?.get(key);
  if(!entry||geometryValueOccurrenceKey(entry.occurrence)!==key||!isComputedGeometryValuePublicationShape(entry.value))return null;
  const value=entry.value,actual=valueInterfaces[value.kind];
  const displayName=currentImmutableRevealName(evaluation,target,elements);
  const name=displayName ? {displayName} : {};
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
