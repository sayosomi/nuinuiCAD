import {
  geometryValueOccurrenceKey,moduleDemandScope,projectModuleDemand,typedDependencyEndpointId,
  type ModuleDemandProjection,type TypedDependencyEdge
} from "@nuinuicad/nui-language";
import type { CadElement,ElementId } from "../types/geometry";
import type { EvaluateElementsOptions } from "./evaluate";

type GeometryValueEntry=NonNullable<EvaluateElementsOptions["geometryValueProgram"]>[number];
type Projection=Extract<ModuleDemandProjection,{status:"projected"}>;
const startsWith=(path:readonly string[],prefix:readonly string[])=>prefix.every((part,index)=>path[index]===part);
const sameMap=<K,V>(a:ReadonlyMap<K,V>,b:ReadonlyMap<K,V>)=>a.size===b.size&&[...a].every(([key,value])=>b.has(key)&&b.get(key)===value);
const valueEndpoint=(entry:GeometryValueEntry)=>`geometry-value:${geometryValueOccurrenceKey(entry.occurrence)}`;

/** Demand-only state; the existing evaluator remains the sole scheduler. The
 * reference path consumes the same compiler projection and exact call owners
 * as native execution, and never resolves reference spellings again. */
export const createModuleDemandExecution=(options:EvaluateElementsOptions)=>{
  const roots=options.calculationOnlyModuleIds;
  if(!roots?.size)return undefined;
  const graph=options.typedDependencyGraph;
  const snapshots=options.moduleMaterialization?.instanceBaseGeometrySnapshots??[];
  const sparse=moduleDemandScope(snapshots,roots);
  if(!graph||!sparse)throw Error("Unproved calculation-only Module scope");
  const sparseElements=new Set<ElementId>(sparse), sparseSnapshots=snapshots.filter(row=>sparse.has(row.instanceId));
  for(const row of sparseSnapshots)for(const id of row.descendantIds)sparseElements.add(id);
  const paths=new Map(sparseSnapshots.map(row=>[row.instanceId,row.instancePath!]));
  const bindingOwners=new Map([...(graph.moduleBindingOwnerById??[])].filter(([,owner])=>sparse.has(owner)));
  const sparseBindings=new Set(bindingOwners.keys());
  const valuePaths=new Map<string,readonly string[]>();
  const ordinaryValueRoots:string[]=[];
  const knownLeaves=new Set<string>();
  for(const entry of options.geometryValueProgram??[]){
    const key=valueEndpoint(entry);
    knownLeaves.add(key);
    if([...paths.values()].some(path=>startsWith(entry.occurrence.instancePath,path)))valuePaths.set(key,entry.occurrence.instancePath);
    else if(!entry.lazy)ordinaryValueRoots.push(key);
  }
  const ordinaryBindingRoots:string[]=[];
  const versionByBinding=new Map<string,string>();
  for(const version of options.bindingVersions?.versions??[]){
    const key=`binding:${version.bindingId}`,versionId=`version:${version.id}`;
    knownLeaves.add(key);knownLeaves.add(versionId);
    versionByBinding.set(versionId,version.bindingId);
    if(!sparseBindings.has(version.bindingId))ordinaryBindingRoots.push(key);
  }
  if(!options.bindingVersions?.requiresExecutionOrdering)for(const statement of options.scalarProgram?.statements??[]){
    const key=`binding:${statement.bindingId}`;knownLeaves.add(key);
    if(!sparseBindings.has(statement.bindingId)&&!statement.iterationOwnerBindingId)ordinaryBindingRoots.push(key);
  }
  let projection:Projection|undefined;
  let requestedInstances=new Set<ElementId>(),requiredBindingIds=new Set<string>();
  let prevGroups=new Map<ElementId,"then"|"else"|null>(),prevBranches=new Map<string,string>();
  const endpointDemanded=(key:string)=>projection?.endpointIds.has(key)===true;
  const demandedBindings=()=>{
    const ids=new Set([...sparseBindings].filter(id=>endpointDemanded(`binding:${id}`)));
    for(const [version,id] of versionByBinding)if(sparseBindings.has(id)&&endpointDemanded(version))ids.add(id);
    return ids;
  };
  const refresh=(elements:readonly CadElement[],evaluated:ReadonlySet<ElementId>,templates:ReadonlySet<ElementId>,
    groups:ReadonlyMap<ElementId,"then"|"else"|null>,branches:ReadonlyMap<string,string>,
    active:(element:CadElement)=>boolean):boolean=>{
    if(projection&&sameMap(prevGroups,groups)&&sameMap(prevBranches,branches))return false;
    const seedSet=new Set([...ordinaryBindingRoots,...ordinaryValueRoots]);
    const activeOrdinary=new Set<ElementId>();
    for(const element of elements){
      const key=`element:${element.id}`;knownLeaves.add(key);
      if(!evaluated.has(element.id)||sparseElements.has(element.id)||templates.has(element.id)||!active(element))continue;
      activeOrdinary.add(element.id);seedSet.add(key);
    }
    for(const edge of graph.edges)if(edge.from.kind==="style-property"&&activeOrdinary.has(edge.from.ownerId))
      seedSet.add(typedDependencyEndpointId(edge.from));
    const result=projectModuleDemand(graph,snapshots,roots,[...seedSet],branches,new Map(),knownLeaves);
    prevBranches=new Map(branches);prevGroups=new Map(groups);
    if(result.status!=="projected"){projection=undefined;requestedInstances.clear();throw Error(`Unproved Module demand: ${result.status}`);}
    projection=result;
    requestedInstances=new Set(result.completionWaits.map(edge=>edge.to.id.slice("module-occurrence:".length)));
    const neededBindings=demandedBindings();requiredBindingIds=neededBindings;
    for(const snapshot of sparseSnapshots){
      const path=paths.get(snapshot.instanceId)!;
      if(snapshot.descendantIds.some(id=>endpointDemanded(`element:${id}`))||
        [...valuePaths].some(([key,ownerPath])=>startsWith(ownerPath,path)&&endpointDemanded(key))||
        [...neededBindings].some(id=>{const owner=bindingOwners.get(id);return owner!==undefined&&startsWith(paths.get(owner)??[],path);}))
        requestedInstances.add(snapshot.instanceId);
    }
    return true;
  };
  return {
    sparseInstanceIds:sparse,sparseBindingIds:sparseBindings,demandedBindings,refresh,
    requestsInstance:(id:ElementId)=>!sparse.has(id)||requestedInstances.has(id),
    allowsElement:(id:ElementId)=>!sparseElements.has(id)||sparse.has(id)||endpointDemanded(`element:${id}`),
    allowsGeometryValue:(entry:GeometryValueEntry)=>!valuePaths.has(valueEndpoint(entry))||endpointDemanded(valueEndpoint(entry)),
    allowsBinding:(id:string)=>!sparseBindings.has(id)||requiredBindingIds.has(id),
    allowsEdge:(edge:TypedDependencyEdge)=>!projection||projection.endpointIds.has(typedDependencyEndpointId(edge.to))||projection.completionWaits.includes(edge),
    allowsController:(id:string,source:string)=>projection?.pendingControllerIds.has(id)||endpointDemanded(source)
  };
};
