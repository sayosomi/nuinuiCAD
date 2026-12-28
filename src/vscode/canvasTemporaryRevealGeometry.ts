import type { ComputedImage, ComputedText, EvaluationResult } from "../types/geometry";
import type { LabelTextReceipt } from "../geometry/labelFontPresentation";
import { labelReceiptForText } from "../geometry/labelFontPresentation";
import { canvasDrawingBoundsForVisibleIds, canvasPathSegmentsDrawingBounds, type CanvasDrawingBounds } from "../geometry/canvasDrawingBounds";
import { imageWorldCorners } from "../geometry/imageGeometry";
import { sourceSegmentsForGeometry } from "../geometry/offsetSourceSegments";
import type { Point, SourceSegment } from "../geometry/offsetPathTypes";
import type { CanvasRevealLayerOnlyPiece, CanvasRevealLayerOnlyTarget } from "./canvasRevealLayerOnlyCohort";
import { immutableRevealGeometryBounds, type ImmutableGeometryReveal } from "./canvasImmutableGeometryReveal";

/** A local presentation receipt. Native/Host const Reveal remains a separate
 * serializable point/path message; these shapes never cross the Host boundary. */
export type TemporaryRevealShape = ImmutableGeometryReveal |
  {kind:"text"; text:ComputedText; labelReceipt?:LabelTextReceipt; bounds:CanvasDrawingBounds; displayName?:string} |
  {kind:"image"; image:ComputedImage; asset:HTMLImageElement; bounds:CanvasDrawingBounds; displayName?:string};
export type TemporaryInstanceRevealFrame={instanceId:string;name:string;bounds:CanvasDrawingBounds};
export type TemporaryRevealPresentation = ImmutableGeometryReveal | {kind:"cohort"; shapes:readonly TemporaryRevealShape[];
  instanceFrames?:readonly TemporaryInstanceRevealFrame[]};

export const mergeTemporaryRevealBounds = (
  a:CanvasDrawingBounds|null, b:CanvasDrawingBounds|null
):CanvasDrawingBounds|null => !a ? b : !b ? a : ({
  minX:Math.min(a.minX,b.minX),minY:Math.min(a.minY,b.minY),
  maxX:Math.max(a.maxX,b.maxX),maxY:Math.max(a.maxY,b.maxY)
});
export const temporaryRevealShapeBounds = (shape:TemporaryRevealShape):CanvasDrawingBounds|null =>
  shape.kind==="text"||shape.kind==="image" ? shape.bounds : immutableRevealGeometryBounds(shape);

const finitePoint=(point:Point)=>Number.isFinite(point.x)&&Number.isFinite(point.y);
const finiteSegment=(segment:SourceSegment)=>segment.kind==="line" ?
  finitePoint(segment.start)&&finitePoint(segment.end) : segment.kind==="bezier" ?
  finitePoint(segment.start)&&finitePoint(segment.end)&&finitePoint(segment.control1)&&finitePoint(segment.control2) :
  finitePoint(segment.center)&&Number.isFinite(segment.radius)&&segment.radius>=0&&
  Number.isFinite(segment.startAngleDeg)&&Number.isFinite(segment.sweepAngleDeg);
const boundsForPoints=(points:readonly Point[]):CanvasDrawingBounds|null =>
  points.length&&points.every(finitePoint) ? {
    minX:Math.min(...points.map(p=>p.x)),minY:Math.min(...points.map(p=>p.y)),
    maxX:Math.max(...points.map(p=>p.x)),maxY:Math.max(...points.map(p=>p.y))
  } : null;

const pathShape=(segments:readonly SourceSegment[],displayName?:string):TemporaryRevealShape|null=>
  segments.length&&segments.every(finiteSegment)&&canvasPathSegmentsDrawingBounds(segments)
    ? {kind:"path",segments,displayName}:null;

/** Reuse the existing current drawable and label extent projection. Images
 * may only be returned with an already decoded asset from the admitted URL. */
export const temporaryRevealShapeForPiece = (
  piece:CanvasRevealLayerOnlyPiece,evaluation:EvaluationResult,
  displayName?:string,imageAssetFor?:(image:ComputedImage)=>HTMLImageElement|undefined
):TemporaryRevealShape|null=>{
  if(piece.kind==="mirror")return evaluation.mirrorCopyPreviews?.get(piece.id)?.groups.includes(piece.group)
    ? pathShape(piece.group.segments,displayName):null;
  const geometry=piece.geometry;
  if(evaluation.computedGeometry.get(piece.id)!==geometry)return null;
  switch(geometry.kind){
    case "point": return finitePoint(geometry)?{kind:"point",point:{x:geometry.x,y:geometry.y},displayName}:null;
    case "arcLine": return geometry.radius>=0?pathShape(sourceSegmentsForGeometry(geometry),displayName):null;
    case "line": case "bezierCurve": case "offsetLine": case "joinedPath": case "polyline":
      return pathShape(sourceSegmentsForGeometry(geometry),displayName);
    case "text": {
      if(!geometry.anchor||!finitePoint(geometry.anchor)||!Number.isFinite(geometry.fontSize)||geometry.fontSize<=0||
        !Number.isFinite(geometry.angleDeg??0))return null;
      if(evaluation.labelPresentation&&(!evaluation.labelPresentation.face||evaluation.labelPresentation.unsupported.includes(geometry.text)))return null;
      const labelReceipt=labelReceiptForText(evaluation.labelPresentation,geometry.text);
      if(!labelReceipt&&(evaluation.labelPresentation||import.meta.env.VITE_EVALUATION_ENGINE==="rust"))return null;
      try{
        const bounds=canvasDrawingBoundsForVisibleIds({evaluation:{...evaluation,computedGeometry:new Map([[piece.id,geometry]])},
          visibleIds:new Set([piece.id]),elementById:new Map()});
        return bounds?{kind:"text",text:geometry,labelReceipt,bounds,displayName}:null;
      }catch{return null;}
    }
    case "image": {
      if(!(geometry.widthMm>0&&geometry.heightMm>0)||!Number.isFinite(geometry.angleDeg))return null;
      const asset=imageAssetFor?.(geometry);
      if(!asset||asset.naturalWidth!==geometry.naturalWidthPx||asset.naturalHeight!==geometry.naturalHeightPx)return null;
      const bounds=boundsForPoints(imageWorldCorners(geometry));
      return bounds?{kind:"image",image:geometry,asset,bounds,displayName}:null;
    }
  }
};

export type ProjectedTemporaryReveal = {
  shapes:readonly TemporaryRevealShape[];
  bounds:CanvasDrawingBounds|null;
  /** Exact projected bounds of each admitted candidate, for logical frame partitioning. */
  boundsByTarget:ReadonlyMap<string,CanvasDrawingBounds>;
  /** Entire target's hidden parts must be projected for its omission to be resolved. */
  completeTargetIds:ReadonlySet<string>;
  /** Some parts were unavailable; preserve a partial warning. */
  incompleteTargetIds:ReadonlySet<string>;
};
export const projectTemporaryLayerReveal = (
  cohort:readonly CanvasRevealLayerOnlyTarget[],evaluation:EvaluationResult,
  nameFor?:(piece:CanvasRevealLayerOnlyPiece)=>string|undefined,
  imageAssetFor?:(image:ComputedImage)=>HTMLImageElement|undefined
):ProjectedTemporaryReveal=>{
  const shapes:TemporaryRevealShape[]=[],completeTargetIds=new Set<string>(),incompleteTargetIds=new Set<string>();
  const seenGeometry=new Map<string,TemporaryRevealShape|null>(),seenMirrors=new Map<string,Map<object,TemporaryRevealShape|null>>();
  let bounds:CanvasDrawingBounds|null=null;
  const boundsByTarget=new Map<string,CanvasDrawingBounds>();
  for(const target of cohort){
    let targetBounds:CanvasDrawingBounds|null=null;
    let all=target.hidden.length>0;
    for(const piece of target.hidden){
      let mirrorGroups=piece.kind==="mirror"?seenMirrors.get(piece.id):undefined;
      if(piece.kind==="mirror"&&!mirrorGroups){mirrorGroups=new Map();seenMirrors.set(piece.id,mirrorGroups);}
      let shape=piece.kind==="drawable"?seenGeometry.get(piece.id):mirrorGroups?.get(piece.group);
      if(shape===undefined){
        shape=temporaryRevealShapeForPiece(piece,evaluation,nameFor?.(piece),imageAssetFor);
        if(piece.kind==="drawable")seenGeometry.set(piece.id,shape);
        else mirrorGroups!.set(piece.group,shape);
        if(shape)shapes.push(shape);
      }
      if(shape)targetBounds=mergeTemporaryRevealBounds(targetBounds,temporaryRevealShapeBounds(shape));
      else all=false;
    }
    if(target.hidden.length)(all?completeTargetIds:incompleteTargetIds).add(target.id);
    // A mixed container's already drawn pieces contribute to the overall
    // reveal extent but never create duplicate temporary shapes.
    for(const piece of target.visible){
      const shape=temporaryRevealShapeForPiece(piece,evaluation);
      // An ordinary visible image's exact footprint is known even while its
      // normal renderer is loading the asset. Hidden image display still
      // requires a decoded admitted asset above.
      const visibleBounds=shape?temporaryRevealShapeBounds(shape):
        piece.kind==="drawable"&&piece.geometry.kind==="image"&&evaluation.computedGeometry.get(piece.id)===piece.geometry
          ?boundsForPoints(imageWorldCorners(piece.geometry)):null;
      targetBounds=mergeTemporaryRevealBounds(targetBounds,visibleBounds);
    }
    if(targetBounds)boundsByTarget.set(target.id,targetBounds);
    bounds=mergeTemporaryRevealBounds(bounds,targetBounds);
  }
  return {shapes,bounds,boundsByTarget,completeTargetIds,incompleteTargetIds};
};
