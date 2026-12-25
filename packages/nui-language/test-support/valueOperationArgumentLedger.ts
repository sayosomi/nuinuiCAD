import { allConstructionSpecs } from "../src/dsl/dslConstructions";
import { setPointAnchor } from "../src/parameters/parameterAccess";
import { createCadElement } from "../src/model/elementFactory";
import { findParameterDefinition, getParameterDefinitions } from "../src/parameters/parameterDefinitions";

/** #2949. The census is independent of whether a command returns a candidate.
 * Pin the authored argument, lowered parameter key and schema kind. New
 * constructions/aliases/parameters cannot silently inherit a success status. */
const authoredArguments=[
  {construction:"point.coordinate",runtime:"freePoint",arguments:"x:x:number y:y:number"},
  {construction:"point.from",runtime:"materializedPoint",arguments:"source:source:reference"},
  {construction:"point.offset",runtime:"offsetPoint",arguments:"from:fromPoint:reference dx:dx:number dy:dy:number"},
  {construction:"point.polar",runtime:"polarOffsetPoint",arguments:"from:fromPoint:reference angle:angleDeg:number distance:distance:number"},
  {construction:"point.between",runtime:"divisionPoint",arguments:"start:startPoint:reference end:endPoint:reference distance:distance:number ratio:ratio:number"},
  {construction:"point.onLine",runtime:"lineDivisionPoint",arguments:"from:endpoint:lineEndpointReference distance:distance:number ratio:ratio:number"},
  {construction:"point.intersection",runtime:"intersectionPoint",arguments:"line1:line1Id:lineReference line2:line2Id:lineReference index:intersectionIndex:number extensions:useExtensions:boolean"},
  {construction:"point.tangentOffset",runtime:"lineTangentOffsetPoint",arguments:"line:baseLineId:lineReference base:basePoint:reference angle:tangentAngleDeg:number curveSide:curveSide:choice distance:distance:number"},
  {construction:"point.bezierExtremePoint",runtime:"bezierExtremePoint",arguments:"source:baseLineId:lineReference segmentIndex:segmentIndex:number direction:directionDeg:number"},
  {construction:"point.bezierBulgePoint",runtime:"bezierBulgePoint",arguments:"source:baseLineId:lineReference segmentIndex:segmentIndex:number"},
  {construction:"line.segment",runtime:"line",arguments:"start:startPoint:reference end:endPoint:reference"},
  {construction:"line.from",runtime:"materializedLine",arguments:"source:source:lineReference"},
  {construction:"line.polar",runtime:"angleLengthLine",arguments:"start:startPoint:reference angle:angleDeg:number length:length:number"},
  {construction:"line.commonTangent",runtime:"commonTangentLine",arguments:"first:firstLineId:lineReference second:secondLineId:lineReference kind:kind:choice side:side:choice"},
  {construction:"line.offset",runtime:"offsetLine",arguments:"sources:baseLineIds:lineReferenceList distance:offset:number side:side:choice closed:closed:boolean suppressTrimWarnings:suppressTrimWarnings:boolean"},
  {construction:"line.join",runtime:"joinedPath",arguments:"paths:pathIds:lineReferenceList closed:closed:boolean"},
  {construction:"line.polyline",runtime:"polyline",arguments:"points:points:points closed:closed:boolean"},
  {construction:"line.split",runtime:"splitLine",arguments:"source:baseLineId:lineReference at:splitPoint:reference"},
  {construction:"line.mirrorCopy",runtime:"symmetricCopyLine",arguments:"axis1:axisPoint1:reference axis2:axisPoint2:reference baseLines:baseLineIds:lineReferenceList"},
  {construction:"path.from",runtime:"materializedPath",arguments:"source:source:lineReference"},
  {construction:"transformation.edge",runtime:"edge",arguments:"index:intersectionIndex:number enabled:enabled:unclassified"},
  {construction:"transformation.extend",runtime:"extendTrim",arguments:"to:point:reference enabled:enabled:unclassified"},
  {construction:"transformation.move",runtime:"move",arguments:"from:startPoint:reference to:endPoint:reference scale:scale:number angleDeg:angleDeg:number mirrorX:mirrorX:boolean enabled:enabled:unclassified"},
  {construction:"transformation.mirrorMove",runtime:"symmetricMove",arguments:"axis1:axisPoint1:reference axis2:axisPoint2:reference enabled:enabled:unclassified"},
  {construction:"transformation.reverse",runtime:"pathReverse",arguments:"enabled:enabled:unclassified"},
  {construction:"mutation.edge",runtime:"edge",arguments:"end1:endpoint1:lineEndpointReference end2:endpoint2:lineEndpointReference index:intersectionIndex:number"},
  {construction:"mutation.extend",runtime:"extendTrim",arguments:"end:endpoint:lineEndpointReference to:point:reference"},
  {construction:"mutation.move",runtime:"move",arguments:"targets:baseLineIds:lineReferenceList from:startPoint:reference to:endPoint:reference scale:scale:number angleDeg:angleDeg:number mirrorX:mirrorX:boolean"},
  {construction:"mutation.mirrorMove",runtime:"symmetricMove",arguments:"targets:baseLineIds:lineReferenceList axis1:axisPoint1:reference axis2:axisPoint2:reference"},
  {construction:"mutation.reverse",runtime:"pathReverse",arguments:"target:targetLineId:lineReference"},
  {construction:"curve.bezier",runtime:"bezierCurve",arguments:"start:startPoint:reference end:endPoint:reference startAngle:startHandleAngleDeg:number startLength:startHandleLength:number endAngle:endHandleAngleDeg:number endLength:endHandleLength:number intermediates:intermediates:intermediates"},
  {construction:"arc.arc",runtime:"arcLine",arguments:"center:centerPoint:reference radius:radius:number start:startAngleDeg:number end:endAngleDeg:number direction:direction:choice"},
  {construction:"arc.through",runtime:"threePointArcLine",arguments:"point1:point1:reference point2:point2:reference point3:point3:reference start:startAngleDeg:number end:endAngleDeg:number"},
  {construction:"arc.corner",runtime:"cornerRadiusArcLine",arguments:"end1:endpoint1:lineEndpointReference end2:endpoint2:lineEndpointReference radius:radius:number index:intersectionIndex:number"},
  {construction:"text.label",runtime:"text",arguments:"text:text:text anchor:anchor:reference size:fontSize:number angleDeg:angleDeg:number anchorPosition:anchorPosition:choice"},
  {construction:"image.image",runtime:"image",arguments:"source:sourcePath:text origin:originPoint:reference naturalWidthPx:naturalWidthPx:number naturalHeightPx:naturalHeightPx:number sourceDpi:sourceDpi:number targetPixelsPerMm:targetPixelsPerMm:number scale:scale:number angleDeg:angleDeg:number mirrorX:mirrorX:boolean"},
  {construction:"group.",runtime:"group",arguments:""},
  {construction:"if.",runtime:"conditionalGroup",arguments:"condition:condition:number"},
  {construction:"for.",runtime:"forGroup",arguments:"variable:variableName:text min:min:number max:max:number step:step:number"},
] as const;
export const valueOperations=["display","step","point-drag","bezier-drag"] as const;
type Operation=typeof valueOperations[number];
type Disposition={kind:"pending"|"not-applicable"|"proved"|"existing-gap";reason:string;evidence?:string};
type ArgumentRow={id:string;runtime:string;argument:string;parameterKey:string;kind:string;operations:Record<Operation,Disposition>};
type InventoryRow=Omit<ArgumentRow,"operations">;
const authoredCompoundRoles:Readonly<Record<string,string>>={
  "point.offset":"from.x|fromPoint:x|number from.y|fromPoint:y|number",
  "point.polar":"from.x|fromPoint:x|number from.y|fromPoint:y|number",
  "point.between":"start.x|startPoint:x|number start.y|startPoint:y|number end.x|endPoint:x|number end.y|endPoint:y|number",
  "line.segment":"start.x|startPoint:x|number start.y|startPoint:y|number end.x|endPoint:x|number end.y|endPoint:y|number",
  "line.polar":"start.x|startPoint:x|number start.y|startPoint:y|number",
  "line.polyline":"points:{index}:x|points:{index}:x|number points:{index}:y|points:{index}:y|number",
  "line.mirrorCopy":"axis1.x|axisPoint1:x|number axis1.y|axisPoint1:y|number axis2.x|axisPoint2:x|number axis2.y|axisPoint2:y|number",
  "transformation.move":"from.x|startPoint:x|number from.y|startPoint:y|number to.x|endPoint:x|number to.y|endPoint:y|number",
  "transformation.mirrorMove":"axis1.x|axisPoint1:x|number axis1.y|axisPoint1:y|number axis2.x|axisPoint2:x|number axis2.y|axisPoint2:y|number",
  "mutation.move":"from.x|startPoint:x|number from.y|startPoint:y|number to.x|endPoint:x|number to.y|endPoint:y|number",
  "mutation.mirrorMove":"axis1.x|axisPoint1:x|number axis1.y|axisPoint1:y|number axis2.x|axisPoint2:x|number axis2.y|axisPoint2:y|number",
  "curve.bezier":"start.x|startPoint:x|number start.y|startPoint:y|number end.x|endPoint:x|number end.y|endPoint:y|number intermediate:{knot}:point|intermediate:{knot}:point|reference intermediate:{knot}:point:x|intermediate:{knot}:point:x|number intermediate:{knot}:point:y|intermediate:{knot}:point:y|number intermediate:{knot}:handleAngleDeg|intermediate:{knot}:handleAngleDeg|number intermediate:{knot}:incomingHandleLength|intermediate:{knot}:incomingHandleLength|number intermediate:{knot}:outgoingHandleLength|intermediate:{knot}:outgoingHandleLength|number",
  "arc.arc":"center.x|centerPoint:x|number center.y|centerPoint:y|number",
  "arc.through":"point1.x|point1:x|number point1.y|point1:y|number point2.x|point2:x|number point2.y|point2:y|number point3.x|point3:x|number point3.y|point3:y|number",
  "text.label":"anchor.x|anchor:x|number anchor.y|anchor:y|number",
  "image.image":"origin.x|originPoint:x|number origin.y|originPoint:y|number",
};
const sampleAnchor={mode:"coordinate" as const,x:1,y:2};
const sampleKnotId="sample:knot";

export const valueOperationArgumentInventory=():readonly InventoryRow[]=>allConstructionSpecs().flatMap(spec=>{
  const element=createCadElement(spec.elementType,[],{createId:()=>"inventory",authoredName:"Inventory"});
  Object.assign(element,spec.preset??{});
  const construction=spec.category+"."+spec.construction;
  const row=(argument:string,parameterKey:string,kind:string):InventoryRow=>({id:construction+"/"+argument,runtime:spec.elementType,argument,parameterKey,kind});
  const rows=[row("$construction","$construction","construction")];
  for(const arg of spec.args){
    const key=arg.parameterKey??arg.arg;
    rows.push(row(arg.arg,key,arg.special??findParameterDefinition(element,key)?.kind??"unclassified"));
    const withCoordinate=setPointAnchor(element,key,sampleAnchor);
    for(const axis of ["x","y"] as const){
      const component=findParameterDefinition(withCoordinate,key+":"+axis);
      if(component)rows.push(row(arg.arg+"."+axis,component.key,component.kind));
    }
  }
  if(element.type==="polyline"){
    for(const definition of getParameterDefinitions({...element,points:[sampleAnchor]})){
      if(definition.key.startsWith("points:0:")){
        const key=definition.key.replace("points:0:","points:{index}:");
        rows.push(row(key,key,definition.kind));
      }
    }
  }
  if(element.type==="bezierCurve"){
    const knot={id:sampleKnotId,point:sampleAnchor,handleAngleDeg:11,incomingHandleLength:12,outgoingHandleLength:13};
    for(const definition of getParameterDefinitions({...element,intermediatePoints:[knot]})){
      if(definition.key.startsWith("intermediate:"+sampleKnotId+":")){
        const key=definition.key.replace("intermediate:"+sampleKnotId+":","intermediate:{knot}:");
        rows.push(row(key,key,definition.kind));
      }
    }
  }
  return rows;
});
const pending=(reason:string):Disposition=>({kind:"pending",reason});
const excluded=(reason:string):Disposition=>({kind:"not-applicable",reason});
const pointParameters:Readonly<Record<string,readonly string[]>>={
  freePoint:["x","y"],offsetPoint:["dx","dy"],polarOffsetPoint:["angleDeg","distance"],
  divisionPoint:["distance","ratio"],lineTangentOffsetPoint:["tangentAngleDeg","distance"]
};
const curveParameters=["startHandleAngleDeg","startHandleLength","endHandleAngleDeg","endHandleLength","intermediates"];
const classify=(row:InventoryRow):Record<Operation,Disposition>=>{
  const retired=row.argument==="enabled"||row.argument==="visible";
  const literal=row.kind==="number"||row.kind==="boolean"||row.kind==="choice";
  const operands=["reference","lineEndpointReference","lineReference","lineReferenceList","pointReferenceList","intermediates","points"].includes(row.kind);
  const point=pointParameters[row.runtime]?.includes(row.parameterKey)===true;
  const curve=row.runtime==="bezierCurve"&&(curveParameters.includes(row.parameterKey)||/^intermediate:\{knot\}:(?:handleAngleDeg|incomingHandleLength|outgoingHandleLength)$/.test(row.parameterKey));
  return {
    display:!retired&&(literal||operands)?pending("Audit the existing authored argument/operand display role independently from edit eligibility."):excluded(retired?"Retired activity spelling.":"Not a geometry argument or supported numeric/choice value display role."),
    step:!retired&&(literal||row.kind==="reference"||row.kind==="points"||row.kind==="intermediates")?pending("Audit exact editable literal or coordinate/knot subcomponent; do not permit replacing a reference/expression."):excluded(retired?"Retired activity spelling.":"No existing scalar or nested coordinate token to step."),
    "point-drag":point?pending("Existing point gesture family; admissibility depends on fixed operands and actual occurrence."):excluded("Not an existing editable point-gesture parameter."),
    "bezier-drag":curve?pending("Existing curve handle parameter family; exact knot/handle and fixed component required."):excluded("Not an existing Bézier handle parameter.")
  };
};
export const valueOperationArgumentLedger:readonly ArgumentRow[]=authoredArguments.flatMap(spec=>{
  const rows:InventoryRow[]=[{id:spec.construction+"/$construction",runtime:spec.runtime,argument:"$construction",parameterKey:"$construction",kind:"construction"}];
  for(const token of spec.arguments?spec.arguments.split(" "):[]){
    const [argument,parameterKey,kind]=token.split(":") as [string,string,string];
    rows.push({id:spec.construction+"/"+argument,runtime:spec.runtime,argument,parameterKey,kind});
  }
  for(const token of authoredCompoundRoles[spec.construction]?.split(" ")??[]){
    const [argument,parameterKey,kind]=token.split("|") as [string,string,string];
    rows.push({id:spec.construction+"/"+argument,runtime:spec.runtime,argument,parameterKey,kind});
  }
  return rows.map(row=>({...row,operations:classify(row)}));
});
export const verifyValueOperationArgumentLedger=(inventory:readonly InventoryRow[],ledger:readonly ArgumentRow[],
  receipts:ReadonlyMap<string,ReadonlySet<string>>,complete=false)=>{
  const remaining=new Map(ledger.map(row=>[row.id,row]));
  if(remaining.size!==ledger.length||new Set(inventory.map(row=>row.id)).size!==inventory.length)throw Error("Duplicate argument row");
  const eligible=new Map<string,string>();
  for(const item of inventory){
    const row=remaining.get(item.id);
    if(!row||row.runtime!==item.runtime||row.parameterKey!==item.parameterKey||row.kind!==item.kind||row.argument!==item.argument)throw Error("Unclassified argument "+item.id);
    for(const operation of valueOperations){
      const disposition=row.operations[operation],role=row.id+"/"+operation;
      if(!disposition?.reason.trim())throw Error("Missing operation disposition "+role);
      if(disposition.kind==="pending"&&complete)throw Error("Unmigrated argument role "+role);
      if(disposition.kind==="proved"){
        if(!disposition.evidence||!receipts.get(disposition.evidence)?.has(role))throw Error("Missing execution receipt "+role);
        eligible.set(role,disposition.evidence);
      }
      if(disposition.kind==="existing-gap"&&!disposition.evidence)throw Error("Existing gap lacks responsible issue/evidence "+role);
    }
    if(Object.keys(row.operations).length!==valueOperations.length)throw Error("Unknown operation "+row.id);
    remaining.delete(item.id);
  }
  if(remaining.size)throw Error("Removed or unknown argument "+[...remaining.keys()][0]);
  for(const [evidence,roles] of receipts)for(const role of roles)if(eligible.get(role)!==evidence)throw Error("Unclaimed execution receipt "+role);
};
