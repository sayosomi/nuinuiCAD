import {geometryValueOccurrenceKey,moduleDemandScope,typedGeometryStageEndpointId,type CompiledDslDocument,type GeometryValueOccurrence,type ScalarInspectionSelector} from "@nuinuicad/nui-language";

/** Source's existing target resolver is the admission authority. This helper
 * merely converts its exact runtime identity to an additional demand root
 * when the current compiler artifact identifies a calculation-only owner. */
export type CalculationOnlyQueryTarget =
  | {kind:"binding";bindingId:string;versionId?:string}
  | {kind:"geometry-value";occurrence:GeometryValueOccurrence}
  | {kind:"drawable";elementId:string};

export const calculationOnlyQueryEndpointFor=(compiled:CompiledDslDocument,target:CalculationOnlyQueryTarget):string|undefined=>{
  const materialization=compiled.moduleMaterialization,graph=compiled.typedDependencyGraph;
  const roots=materialization?.calculationOnlyInstanceIds;
  if(!roots?.size||!graph||!materialization)return undefined;
  const snapshots=materialization.instanceBaseGeometrySnapshots;
  const sparse=moduleDemandScope(snapshots,roots);
  if(!sparse)return undefined;
  if(target.kind==="binding"){
    const owner=graph.moduleBindingOwnerById?.get(target.bindingId);
    if(!owner||!sparse.has(owner))return undefined;
    if(target.versionId){
      const version=compiled.bindingVersions?.versionsById.get(target.versionId);
      if(version?.bindingId!==target.bindingId)return undefined;
      // The compiler binding root owns its semantic prerequisites. The
      // existing runtime inspection selector independently proves the version.
    }
    return `binding:${target.bindingId}`;
  }
  const selected=snapshots.filter(snapshot=>sparse.has(snapshot.instanceId));
  if(target.kind==="drawable"){
    if(sparse.has(target.elementId)||!selected.some(snapshot=>snapshot.descendantIds.includes(target.elementId)))return undefined;
    const key=typedGeometryStageEndpointId(target.elementId,["final"]);
    return graph.directByEndpointId.has(key)?key:undefined;
  }
  const key=geometryValueOccurrenceKey(target.occurrence);
  const entry=compiled.geometryValueProgram?.find(entry=>geometryValueOccurrenceKey(entry.occurrence)===key);
  if(!entry||!selected.some(snapshot=>snapshot.instancePath?.length&&snapshot.instancePath.every((part,index)=>part===entry.occurrence.instancePath[index])))return undefined;
  return `geometry-value:${key}`;
};

export const calculationOnlyInspectionEndpoint=(compiled:CompiledDslDocument,selector:ScalarInspectionSelector|undefined):string|undefined=>{
  if(!selector)return undefined;
  if(selector.ownerKind===undefined)return calculationOnlyQueryEndpointFor(compiled,{kind:"binding",bindingId:selector.bindingId,...(selector.mode==="ordered"?{versionId:selector.versionId}:{})});
  if("elementId" in selector)return calculationOnlyQueryEndpointFor(compiled,{kind:"drawable",elementId:selector.elementId});
  return undefined;
};
