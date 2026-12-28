import type { ContainerMembershipFrames } from "../model/containerRevealMembership";
import type { CanvasDrawingBounds } from "../geometry/canvasDrawingBounds";
import type { EvaluationResult, ComputedImage } from "../types/geometry";
import { canvasRevealLayerOnlyCohort, type CanvasRevealLayerOnlyPiece } from "./canvasRevealLayerOnlyCohort";
import { mergeTemporaryRevealBounds, projectTemporaryLayerReveal, type TemporaryRevealShape } from "./canvasTemporaryRevealGeometry";

export type LogicalContainerRevealFrame = {
  statementId:string;containerKind:"geometrySet"|"namespace"|"moduleInstance";
  ownerId?:string;name:string;bounds:CanvasDrawingBounds;
};
export type LogicalContainerRevealPresentation={
  kind:"logical-container";frames:readonly LogicalContainerRevealFrame[];shapes:readonly TemporaryRevealShape[];
};

export const projectLogicalContainerReveal=({
  membership,name,evaluation,ownerName,nameFor,imageAssetFor,...input
}: Omit<Parameters<typeof canvasRevealLayerOnlyCohort>[0],"candidates"|"exactMirrorIds"|"includeCurrentTargets"|"requireHidden"|"evaluation"> & {
  membership:Extract<ContainerMembershipFrames,{status:"ready"}>;name:string;evaluation:EvaluationResult;
  ownerName?:(ownerId:string,templateId:string,ordinal?:number)=>string|undefined;
  nameFor?:(piece:CanvasRevealLayerOnlyPiece)=>string|undefined;
  imageAssetFor?:(image:ComputedImage)=>HTMLImageElement|undefined;
})=>{
  const {declaration}=membership;
  // Operation scopes are Canvas membership subjects; Source Reveal continues
  // to use its existing dedicated generated-part navigation route.
  if(declaration.kind==="extract"||declaration.kind==="transformCopy")return null;
  const byId=new Map(input.elements.map(element=>[element.id,element]));
  const candidates=new Set(membership.frames.flatMap(frame=>frame.members.map(member=>member.elementId)));
  const exactMirrorIds=new Set([...candidates].filter(id=>byId.get(id)?.type==="symmetricCopyLine"));
  const pieces=canvasRevealLayerOnlyCohort({...input,candidates:[...candidates],evaluation,exactMirrorIds,
    includeCurrentTargets:true,requireHidden:false});
  const projected=projectTemporaryLayerReveal(pieces,evaluation,nameFor,imageAssetFor);
  const frames:LogicalContainerRevealFrame[]=[];
  let bounds:CanvasDrawingBounds|null=null;
  for(const frame of membership.frames){
    let frameBounds:CanvasDrawingBounds|null=null;
    for(const member of frame.members)
      frameBounds=mergeTemporaryRevealBounds(frameBounds,projected.boundsByTarget.get(member.elementId)??null);
    if(!frameBounds)continue;
    const owner=frame.owner;
    const caption=owner&&ownerName?.(owner.runtimeElementId,owner.templateElementId,owner.ordinal);
    frames.push({statementId:declaration.statementId,containerKind:declaration.kind,
      ...(owner?{ownerId:owner.runtimeElementId}:{}),name:caption?(declaration.kind==="moduleInstance"?caption:`${caption} / ${name}`):name,bounds:frameBounds});
    bounds=mergeTemporaryRevealBounds(bounds,frameBounds);
  }
  if(!bounds||!frames.length)return null;
  const omittedCount=[...candidates].filter(id=>!projected.boundsByTarget.has(id)||projected.incompleteTargetIds.has(id)).length;
  const presentation:LogicalContainerRevealPresentation={kind:"logical-container",frames,shapes:projected.shapes};
  return {presentation,bounds,omittedCount};
};
