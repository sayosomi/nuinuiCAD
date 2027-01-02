import {withFormalLayoutInputs,type FormalDrawingResult} from "../../packages/pattern-runtime/src/formal-execution";
import type {FormalLayoutInputs,FormalLayoutPath} from "../../packages/pattern-runtime/src/formal-layout";
import {exactOccurrenceKey} from "../../packages/pattern-runtime/src/source-occurrence";
import {MAX_CANVAS_GEOMETRY_ITEMS} from "../../packages/pattern-runtime/src/canvas-geometry";
import {
  OUTPUT_PALETTE,PX_TO_MM,OutputPlanError,placeResolvedPathRecipe,placementSides,resolvePhysicalOutput,resolvePrivatePhysicalPrint,
  type OutputPathSegment,type ResolvedPathRecipe
} from "./outputCore";

// Only the bounded admitted native row kinds from the formal projection.
// Preserve kernel ordering/closure and grouped joined paths. Do not convert
// arbitrary Canvas records or populate legacy CadElement/OutputPlan objects.
const recipeFor=(path:FormalLayoutPath):ResolvedPathRecipe=>{
  const row=path.geometry;
  if(row.kind==="segment")return {kind:"paths",segments:[{kind:"line",start:row.start,end:row.end}]};
  if(row.kind==="arc")return {kind:"paths",segments:[{kind:"arc",center:row.center,radius:row.radius,startAngleDeg:row.startAngleDeg,sweepAngleDeg:row.sweepAngleDeg}]};
  if(row.kind==="bezier")return {kind:"paths",segments:row.segments.map(s=>({kind:"bezier",start:s.start,control1:s.control1,control2:s.control2,end:s.end}))};
  if(row.kind==="polyline")return {kind:"polyline",closed:row.closed,segments:row.segments.map(s=>({kind:"line",start:s.start,end:s.end}))};
  if(row.kind==="joinedPath")return {kind:"joinedPath",segments:row.segments.map((s):OutputPathSegment=>
    s.kind==="arc"?{kind:"arc",center:s.center,radius:s.radius,startAngleDeg:s.startAngleDeg,sweepAngleDeg:s.sweepAngleDeg}:
    s.kind==="bezier"?{kind:"bezier",start:s.start,control1:s.control1,control2:s.control2,end:s.end}:
    {kind:"line",start:s.start,end:s.end})};
  throw new OutputPlanError("Unsupported formal path geometry.");
};

// No huge-value or page materialization in either selected format.
// Finite authored coordinates can still overflow after scaling or bounds
// subtraction. Do not return a physical computation containing nonfinite data.
const finiteGeometry=(segment:OutputPathSegment):boolean=>{
  const point=(p:{x:number;y:number})=>Number.isFinite(p.x)&&Number.isFinite(p.y);
  return segment.kind==="arc"?point(segment.center)&&Number.isFinite(segment.radius)&&segment.radius>0&&
    Number.isFinite(segment.startAngleDeg)&&Number.isFinite(segment.sweepAngleDeg):
    point(segment.start)&&point(segment.end)&&(segment.kind!=="bezier"||point(segment.control1)&&point(segment.control2));
};
function resolvedFormalPlacements(inputs:FormalLayoutInputs){
  const format=inputs.layout.kind==="private-svg-layout"?"SVG":"print";
  // Repeated placement is bounded by the same private receipt primitive
  // budget as native Canvas geometry, not a new product coordinate/page cap.
  // Check the complete expansion before recipe copies or side materialization.
  let primitives=0;
  const overBudget=()=>{throw new OutputPlanError(`Formal ${format} projection exceeds the private geometry receipt budget.`);};
  for(const path of inputs.paths){
    const row=path.geometry,count=row.kind==="segment"||row.kind==="arc"?1:row.segments.length;
    if(!count||count>MAX_CANVAS_GEOMETRY_ITEMS-primitives)overBudget();
    primitives+=count;
  }
  let remaining=MAX_CANVAS_GEOMETRY_ITEMS;
  for(const placement of inputs.layout.placements){
    if(primitives>remaining)overBudget();
    remaining-=primitives;
    if(placement.mirror==="both"){
      if(primitives>remaining)overBudget();
      remaining-=primitives;
    }
  }
  const stroke={widthMm:PX_TO_MM,style:"solid" as const,colorHex:OUTPUT_PALETTE.foreground};
  const recipes=inputs.paths.map(path=>({recipe:recipeFor(path),id:exactOccurrenceKey(path.occurrence),name:path.leaf.publicPath.join(".")}));
  const placements=inputs.layout.placements.map(p=>{
    const drawables=placementSides(p.mirror,mirror=>recipes.flatMap(item=>placeResolvedPathRecipe(item.recipe,item.id,item.name,stroke,undefined,{
      origin:inputs.origin.position,at:p.at,scale:p.scale,angleDeg:((p.angleDeg%360)+360)%360,mirror
    },true)));
    if(!drawables.length||drawables.some(d=>d.kind==="text"||("segments" in d?!d.segments.length||!d.segments.every(finiteGeometry):!finiteGeometry(d))))
      throw new OutputPlanError(`Invalid formal ${format} placed geometry.`);
    return {id:p.id,drawables};
  });
  return placements;
}
function compute(inputs:FormalLayoutInputs){
  if(inputs.layout.kind!=="private-svg-layout")throw new OutputPlanError("Formal Layout format mismatch.");
  const placements=resolvedFormalPlacements(inputs);
  const physical=resolvePhysicalOutput({kind:"svg",marginMm:inputs.layout.marginMm},placements.flatMap(p=>p.drawables),true);
  if(physical.empty||!physical.svg||![...Object.values(physical.renderedBounds),...Object.values(physical.bounds),
    physical.svg.widthMm,physical.svg.heightMm,...Object.values(physical.svg.viewBox)].every(Number.isFinite))
    throw new OutputPlanError("Invalid formal SVG physical bounds.");
  return {status:"physical-computed" as const,identity:inputs.identity,designationId:inputs.designationId,preparationSeal:inputs.preparationSeal,artifactFingerprint:inputs.artifactFingerprint,origin:inputs.origin,placements,physical,exportEligible:false as const};
}

/** Consumes the opaque one-use current saved projection, not a drawing result
 * supplied by name/shape. The returned geometry is not output eligibility. */
export function computeFormalPhysicalSvg(result:FormalDrawingResult){
  try{return withFormalLayoutInputs(result,compute)??{status:"cancelled" as const,exportEligible:false as const}}
  catch(error){return {status:"error" as const,diagnostic:error instanceof Error?error.message:String(error),exportEligible:false as const}}
}

/** Same one-use selected geometry custody, distinct format-specific plan.
 * No materialized page list, encoder payload or output permission. */
export function computeFormalPhysicalPrint(result:FormalDrawingResult){
  try{return withFormalLayoutInputs(result,inputs=>{
    if(inputs.layout.kind!=="private-print-layout")throw new OutputPlanError("Formal Layout format mismatch.");
    const placements=resolvedFormalPlacements(inputs);
    const {paper,orientation,overlapMm}=inputs.layout;
    const physical=resolvePrivatePhysicalPrint({paper,orientation,overlapMm},placements.flatMap(p=>p.drawables));
    return {status:"physical-computed" as const,identity:inputs.identity,designationId:inputs.designationId,preparationSeal:inputs.preparationSeal,
      artifactFingerprint:inputs.artifactFingerprint,origin:inputs.origin,placements,physical,exportEligible:false as const};
  })??{status:"cancelled" as const,exportEligible:false as const}}
  catch(error){return {status:"error" as const,diagnostic:error instanceof Error?error.message:String(error),exportEligible:false as const}}
}
