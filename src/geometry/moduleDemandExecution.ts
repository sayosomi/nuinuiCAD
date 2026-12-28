import { queryEndpointsForEvaluation } from "./calculationOnlyQuery";
import {
  geometryValueOccurrenceKey,moduleDemandScope,projectModuleDemand,moduleDemandGraphWithTemporal,typedDependencyEndpointId,typedGeometryStageEndpointId,moduleGeneratedIndexSelector,typedDependencyControllerCandidates,
  type ModuleDemandProjection,type TypedDependencyEdge,type ModuleDemandIndex,type TypedScalarExpression,typedDependencyScalarControllerBranch
} from "@nuinuicad/nui-language";
import type { CadElement,ElementId,ForGroupGeneratedOccurrenceStep,ForGroupGeneratedRow } from "../types/geometry";
import type { EvaluateElementsOptions } from "./evaluate";

type GeometryValueEntry=NonNullable<EvaluateElementsOptions["geometryValueProgram"]>[number];
export type OrdinaryFrameDemand={endpointIds:ReadonlySet<string>;inactiveElements:ReadonlySet<ElementId>};
type Projection=Extract<ModuleDemandProjection,{status:"projected"}>;
const startsWith=(path:readonly string[],prefix:readonly string[])=>prefix.every((part,index)=>path[index]===part);
const sameMap=<K,V>(a:ReadonlyMap<K,V>,b:ReadonlyMap<K,V>)=>a.size===b.size&&[...a].every(([key,value])=>b.has(key)&&b.get(key)===value);
const valueEndpoint=(entry:GeometryValueEntry)=>`geometry-value:${geometryValueOccurrenceKey(entry.occurrence)}`;

/** Demand-only state; the existing evaluator remains the sole scheduler. The
 * reference path consumes the same compiler projection and exact call owners
 * as native execution, and never resolves reference spellings again. */
export const createModuleDemandExecution=(options:EvaluateElementsOptions,elements:readonly CadElement[])=>{
  const queryEndpoints = queryEndpointsForEvaluation(options);
  const roots=options.calculationOnlyModuleIds;
  if(!roots?.size){
    if(queryEndpoints.length)throw Error("Calculation-only query without scope");
    return undefined;
  }
  const sourceGraph=options.typedDependencyGraph;
  const graph=sourceGraph?moduleDemandGraphWithTemporal(sourceGraph):undefined;
  const snapshots=options.moduleMaterialization?.instanceBaseGeometrySnapshots??[];
  const sparse=moduleDemandScope(snapshots,roots);
  if(!graph||!sparse)throw Error("Unproved calculation-only Module scope");
  const sparseElements=new Set<ElementId>(sparse), sparseSnapshots=snapshots.filter(row=>sparse.has(row.instanceId));
  // Snapshot geometry membership deliberately excludes control containers.
  // Use the materialized parent relation to include every execution owner,
  // without inventing container IDs from authored names or binding spellings.
  const byId=new Map(elements.map(element=>[element.id,element]));
  const children=new Map<ElementId,ElementId[]>();
  for(const element of elements)if(element.parentGroupId){
    const list=children.get(element.parentGroupId)??[];list.push(element.id);children.set(element.parentGroupId,list);
  }
  const pending=[...sparse];
  for(let cursor=0;cursor<pending.length;cursor++)for(const id of children.get(pending[cursor]!)??[])
    if(!sparseElements.has(id)){sparseElements.add(id);pending.push(id);}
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
  const ordinaryBindingRoots:Array<{key:string;controls:readonly {owner:ElementId;branch:"then"|"else"}[]}>=[];
  const groupsByOwner=new Map([...(options.conditionalOwnerStatementIdByElementId??[]),
    ...(options.moduleConditionalOwnerStatementIdByElementId??[])].map(([element,owner])=>[owner,element]));
  const versionByBinding=new Map<string,string>();
  const atomicGlobalBindings=new Set((options.bindingVersions?.versions??[]).filter(version=>!version.control.ownerChain.length).map(version=>version.bindingId));
  if(!options.bindingVersions)for(const statement of options.scalarProgram?.statements??[])if(!statement.iterationOwnerBindingId)atomicGlobalBindings.add(statement.bindingId);
  const scalarCarryIds=new Set([...(options.bindingVersions?.immutableForGroups?.values()??[])].flatMap(plan=>plan.carries.map(carry=>carry.bindingId)));
  let atomicDemandByInstance=new Map<ElementId,Set<string>>();
  for(const version of options.bindingVersions?.versions??[]){
    const key=`binding:${version.bindingId}`,versionId=`version:${version.id}`;
    knownLeaves.add(key);knownLeaves.add(versionId);
    versionByBinding.set(versionId,version.bindingId);
    if(!sparseBindings.has(version.bindingId)){
      const controls:Array<{owner:ElementId;branch:"then"|"else"}>=[];
      for(const control of version.control.ownerChain){
        if(control.kind==="forGroup")break;
        const owner=groupsByOwner.get(control.ownerStatementId);
        if(owner)controls.push({owner,branch:control.branch});
      }
      ordinaryBindingRoots.push({key,controls});
    }
  }
  if(!options.bindingVersions?.requiresExecutionOrdering)for(const statement of options.scalarProgram?.statements??[]){
    const key=`binding:${statement.bindingId}`;knownLeaves.add(key);
    if(!sparseBindings.has(statement.bindingId)&&!statement.iterationOwnerBindingId)ordinaryBindingRoots.push({key,controls:[]});
  }
  for (const queryEndpoint of queryEndpoints) {
    const binding=queryEndpoint.startsWith("binding:")&&sparseBindings.has(queryEndpoint.slice("binding:".length))&&knownLeaves.has(queryEndpoint);
    const value=valuePaths.has(queryEndpoint);
    const element=queryEndpoint.startsWith("geometry-stage:") && elements.some(element=>sparseSnapshots.some(snapshot=>snapshot.descendantIds.includes(element.id))&&!sparse.has(element.id)&&
      queryEndpoint===typedGeometryStageEndpointId(element.id,["final"])&&graph.directByEndpointId.has(queryEndpoint));
    const range = queryEndpoint.startsWith("element:") && elements.some(element =>
      element.type === "forGroup" && sparseElements.has(element.id) && queryEndpoint === `element:${element.id}`);
    if(!binding&&!value&&!element&&!range)throw Error("Unproved calculation-only query endpoint");
  }
  let projection:Projection|undefined;
  const indexSelections=new Map<string,number>();
  let previousIndices=new Map<string,number>();
  const selectedOrdinal=(selector:ModuleDemandIndex)=>selector.expression.kind==="numberLiteral"?selector.expression.value:indexSelections.get(selector.id);
  const pendingIndexSource=(source:string)=>[...(projection?.pendingIndices.values()??[])].some(index=>index.sourceEndpointId===source);
  const recordIndex=(selector:ModuleDemandIndex,value:number)=>{
    if(indexSelections.has(selector.id)||!Number.isSafeInteger(value)||value<0||
      (selector.target.kind==="collection"&&selector.target.length!==null&&value>=selector.target.length))return false;
    indexSelections.set(selector.id,value);return true;
  };
  let requestedInstances=new Set<ElementId>(),requiredBindingIds=new Set<string>();
  let frameDemands=new Map<ElementId,Map<number,Set<string>>>();
  let loopMemberCaptureFrames=new Map<ElementId,Map<number,Set<ElementId>>>();
  let expandedFrameDemandOwners:ElementId[]=[];
  type NestedFrame={template:ElementId;leafOwner:ElementId;rootOwner:ElementId;ordinal:number;ancestors:ReadonlySet<ElementId>;endpoints:ReadonlySet<string>;controllers:ReadonlySet<string>;captureTemplate?:ElementId};
  let nestedFrames:NestedFrame[]=[];
  const pathPrefix=(path:readonly ForGroupGeneratedOccurrenceStep[],prefix:readonly ForGroupGeneratedOccurrenceStep[])=>path.length>=prefix.length&&
    prefix.every((step,index)=>step.templateForGroupId===path[index]?.templateForGroupId&&step.iterationIndex===path[index]?.iterationIndex);
  const frameSelections=new Map<ElementId,Map<number,Map<string,string>>>();
  const frameIndexSelections=new Map<ElementId,Map<number,Map<string,number>>>();
  let pendingFrameIndices=new Map<ElementId,Map<number,ModuleDemandIndex[]>>();
  const frameIndexFacts=(owner:ElementId,ordinal:number)=>new Map([...indexSelections,...(frameIndexSelections.get(owner)?.get(ordinal)??[])]);
  const recordFrameIndex=(owner:ElementId,ordinal:number,selector:ModuleDemandIndex,value:number)=>{
    if(!Number.isSafeInteger(value)||value<0||(selector.target.kind==="collection"&&selector.target.length!==null&&value>=selector.target.length))return false;
    const frames=frameIndexSelections.get(owner)??new Map<number,Map<string,number>>(),facts=frames.get(ordinal)??new Map<string,number>();
    if(facts.has(selector.id))return false;
    facts.set(selector.id,value);frames.set(ordinal,facts);frameIndexSelections.set(owner,frames);frameRevision++;changedFrameOwners.add(owner);return true;
  };

  const phasesByAccess=new Map((graph.moduleCarryPhases??[]).filter(phase=>phase.scalarCarry||phase.instanceId!==null&&sparse.has(phase.instanceId)).map(phase=>[phase.accessEndpointId,phase]));
  // An ordinary loop that only consumes its existing document bindings does
  // not need sparse-frame replay. Register ordinary phase roots only where
  // the canonical phase has a direct calculation-only owner prerequisite.
  // Once registered all ordinary slots still execute, not demand-selected.
  const ordinaryDemandOwners=new Set<ElementId>(),eagerGeometryValues=new Set(ordinaryValueRoots);
  const ordinaryPhase=(phase:NonNullable<typeof graph.moduleCarryPhases>[number])=>phase.instanceId===null||!sparse.has(phase.instanceId);
  for(const phase of phasesByAccess.values())if(ordinaryPhase(phase)){
    const pending=[phase.initializerEndpointId,phase.nextEndpointId],seen=new Set<string>();
    let needed=false;
    while(pending.length&&!needed){
      const endpoint=pending.pop()!;
      if(seen.has(endpoint))continue;
      seen.add(endpoint);
      for(const {to} of graph.directByEndpointId.get(endpoint)??[]){
        const key=typedDependencyEndpointId(to);
        if(to.kind==="binding"?sparseBindings.has(to.id):
          to.kind==="element"?sparseElements.has(to.id):
          to.kind==="geometry-stage"||to.kind==="transformation-recipe"||to.kind==="style-property"?sparseElements.has(to.ownerId):
          to.kind==="geometry-value"?valuePaths.has(key):false){needed=true;break;}
        // Scalar intermediaries and lazy geometry aliases may have no
        // independent eager geometry root. Their canonical dependencies
        // belong to the actual carry phase.
        if(to.kind==="binding"||to.kind==="version"||to.kind==="geometry-value"&&!eagerGeometryValues.has(key))pending.push(key);
      }
    }
    if(needed)ordinaryDemandOwners.add(phase.ownerElementId);
  }
  // The parent generated frame owns each actual nested occurrence even
  // when it has no carries of its own. Register only those ancestors, not
  // unrelated ordinary loops.
  for(const owner of [...ordinaryDemandOwners]){
    const seen=new Set<ElementId>();let parent=byId.get(owner)?.parentGroupId;
    while(parent&&!seen.has(parent)){
      seen.add(parent);
      const element=byId.get(parent);
      if(element?.type==="forGroup")ordinaryDemandOwners.add(parent);
      parent=element?.parentGroupId;
    }
  }
  const carryBindingsByOwner=new Map<ElementId,string[]>();
  for(const phase of phasesByAccess.values()){
    const list=carryBindingsByOwner.get(phase.ownerElementId)??[];list.push(phase.accessEndpointId);carryBindingsByOwner.set(phase.ownerElementId,list);
  }
  type CarryScope={template:ElementId;count:number;parent?:{owner:ElementId;ordinal:number}};
  const carryScopes=new Map<ElementId,CarryScope>();
  const ownerElementByStatement=new Map<string,ElementId>([...(options.forGroupMutationOwnerByElementId??[]),...(options.moduleForGroupExecutionOwnerByElementId??[])].map(([id,owner])=>[owner.ownerStatementId,id]));
  const bindingFrameOwner=new Map<string,ElementId>();
  for(const version of options.bindingVersions?.versions??[]){
    const frame=[...version.control.ownerChain].reverse().find(owner=>owner.kind==="forGroup");
    const element=frame&&ownerElementByStatement.get(frame.ownerStatementId);
    if(element)bindingFrameOwner.set(`binding:${version.bindingId}`,element);
  }

  // A normal scalar alias can be a prerequisite of a conditionally
  // demanded call. Its immutable slot must not be poisoned by traversing
  // its authored position before that call's sparse provider is released.
  // Classify only aliases of sparse values through the canonical reverse
  // dependency graph, not ordinary drawable consumers or source spellings.
  const frameSparsePrerequisiteBindings=new Set<string>();
  const sparseFrameOwners=new Set<ElementId>();
  for(const id of sparse){
    let parent=byId.get(id)?.parentGroupId;
    while(parent&&byId.get(parent)?.type!=="forGroup")parent=byId.get(parent)?.parentGroupId;
    if(parent&&!sparseElements.has(parent))sparseFrameOwners.add(parent);
  }
  const sparseEndpoint=(endpoint:TypedDependencyEdge["to"])=>endpoint.kind==="binding"?sparseBindings.has(endpoint.id):
    endpoint.kind==="element"?sparseElements.has(endpoint.id):
    endpoint.kind==="geometry-stage"||endpoint.kind==="transformation-recipe"||endpoint.kind==="style-property"?sparseElements.has(endpoint.ownerId):
    endpoint.kind==="geometry-value"&&valuePaths.has(typedDependencyEndpointId(endpoint));
  const aliasEdge=(edge:TypedDependencyEdge)=>!edge.moduleCompletion&&!edge.generatedSelectionStage&&!edge.temporalCarryDemand&&!edge.moduleConservativeSchedulingOwner&&
    !edge.activation?.guards.some(guard=>guard.staticSelection==="unselected")&&
    (edge.from.kind==="binding"||edge.from.kind==="version"||edge.from.kind==="geometry-value");
  const potential=new Set(sparseFrameOwners.size?graph.edges.filter(edge=>aliasEdge(edge)&&sparseEndpoint(edge.to)).map(edge=>typedDependencyEndpointId(edge.to)):[]);
  const aliasQueue=[...potential];
  for(let cursor=0;cursor<aliasQueue.length;cursor++)for(const edge of graph.reverseByEndpointId.get(aliasQueue[cursor]!)??[]){
    if(!aliasEdge(edge))continue;
    const from=edge.from;
    const key=typedDependencyEndpointId(from);
    if(from.kind==="binding"&&sparseFrameOwners.has(bindingFrameOwner.get(key)??""))
      frameSparsePrerequisiteBindings.add(from.id);
    if(!potential.has(key)){potential.add(key);aliasQueue.push(key);}
  }
  let carrySeedBindings=new Map<ElementId,Set<string>>();
  let carryNextBindings=new Map<ElementId,Map<number,Set<string>>>();
  let carrySeedPrerequisites=new Map<ElementId,Set<string>>();
  let pendingSeedControllers=new Map<ElementId,FrameController[]>();
  let pendingSeedIndices=new Map<ElementId,ModuleDemandIndex[]>();
  let frameRevision=0,previousFrameRevision=-1;
  // Project carry-free generated queries at actual frame entry. Registering a
  // carry scope would stop and replay the enclosing inspection.
  const generatedQueryFrames = new Map<ElementId, string[]>();
  const registerCarryFrames=(owner:ElementId,count:number,template=owner,parent?:CarryScope["parent"])=>{
    if (parent && generatedQueryFrames.has(template)) return false;
    if(carryScopes.get(owner)?.count===count)return false;
    carryScopes.set(owner,{template,count,parent});frameRevision++;
    let root=owner;while(carryScopes.get(root)?.parent)root=carryScopes.get(root)!.parent!.owner;
    changedFrameOwners.add(root);return true;
  };
  const changedFrameOwners=new Set<ElementId>();
  type FrameController=ReturnType<typeof typedDependencyControllerCandidates>[number];
  let pendingFrameControllers=new Map<ElementId,Map<number,FrameController[]>>();
  let frameControllerIds=new Set<string>();
  const recordFrameSelection=(owner:ElementId,ordinal:number,controllerId:string,branch:string)=>{
    const frames=frameSelections.get(owner)??new Map<number,Map<string,string>>();
    const selections=frames.get(ordinal)??new Map<string,string>();
    if(selections.has(controllerId))return false;
    selections.set(controllerId,branch);frames.set(ordinal,selections);frameSelections.set(owner,frames);frameRevision++;changedFrameOwners.add(owner);
    return true;
  };
  let pendingGenerationEndpoints=new Set<string>();
  let prevGroups=new Map<ElementId,"then"|"else"|null>(),prevBranches=new Map<string,string>();
  const endpointDemanded=(key:string)=>projection?.endpointIds.has(key)===true;
  const demandedBindings=()=>{
    const ids=new Set([...sparseBindings].filter(id=>endpointDemanded(`binding:${id}`)));
    for(const [version,id] of versionByBinding)if(sparseBindings.has(id)&&endpointDemanded(version))ids.add(id);
    const pendingSources=new Set(typedDependencyControllerCandidates(graph,prevBranches)
      .filter(candidate=>projection?.pendingControllerIds.has(candidate.controllerId)).map(candidate=>candidate.sourceEndpointId));
    for(const id of ids)if(pendingIndexSource(`binding:${id}`)||pendingSources.has(`binding:${id}`))ids.delete(id);
    return ids;
  };
  const refresh=(elements:readonly CadElement[],evaluated:ReadonlySet<ElementId>,templates:ReadonlySet<ElementId>,
    groups:ReadonlyMap<ElementId,"then"|"else"|null>,branches:ReadonlyMap<string,string>,
    active:(element:CadElement)=>boolean):boolean=>{
    if(projection&&sameMap(prevGroups,groups)&&sameMap(prevBranches,branches)&&sameMap(previousIndices,indexSelections)&&previousFrameRevision===frameRevision)return false;
    const seedSet=new Set([...ordinaryBindingRoots.filter(root=>root.controls.every(({owner,branch})=>groups.get(owner)===branch))
      .map(root=>root.key),...ordinaryValueRoots]);
    generatedQueryFrames.clear();
    const queryFrames = new Map<ElementId, string[]>();
    for (const endpoint of queryEndpoints) {
      // A binder still needs a frame filter, even with no body reads.
      let owner = endpoint.startsWith("element:") ? endpoint.slice("element:".length) : bindingFrameOwner.get(endpoint);
      // A global projection cannot resolve a loop binder. Project the body
      // only with actual frame facts, or its pending guard blocks publication.
      if (!owner) {
        seedSet.add(endpoint);
        continue;
      }
      const frameRoots = queryFrames.get(owner) ?? [];
      frameRoots.push(endpoint);
      queryFrames.set(owner, frameRoots);
      const target = owner;
      let hasLoop = false;
      while (owner) {
        const element = byId.get(owner);
        if (element?.type === "forGroup") {
          hasLoop = true;
          seedSet.add(`element:${owner}`);
          if (owner !== target && !sparseElements.has(owner) && !carryBindingsByOwner.has(target)) {
            generatedQueryFrames.set(target, frameRoots);
          }
        }
        owner=element?.parentGroupId;
      }
      if (!hasLoop) seedSet.add(endpoint);
    }
    const activeOrdinary=new Set<ElementId>();
    for(const element of elements){
      const key=`element:${element.id}`;knownLeaves.add(key);
      if(!evaluated.has(element.id)||sparseElements.has(element.id)||templates.has(element.id)||!active(element))continue;
      activeOrdinary.add(element.id);seedSet.add(key);
    }
    for(const edge of graph.edges)if(edge.from.kind==="style-property"&&activeOrdinary.has(edge.from.ownerId))
      seedSet.add(typedDependencyEndpointId(edge.from));
    const result=projectModuleDemand(graph,snapshots,roots,[...seedSet],branches,indexSelections,knownLeaves,false,false);
    prevBranches=new Map(branches);prevGroups=new Map(groups);previousIndices=new Map(indexSelections);previousFrameRevision=frameRevision;
    if(result.status!=="projected"){projection=undefined;requestedInstances.clear();throw Error(`Unproved Module demand: ${result.status}`);}
    const previousFrames=frameDemands;frameDemands=new Map();loopMemberCaptureFrames=new Map();nestedFrames=[];pendingFrameControllers=new Map();pendingFrameIndices=new Map();frameControllerIds=new Set();
    const allEndpoints=new Set(result.endpointIds);
    const finalCarryAccesses=new Set([...phasesByAccess.keys()].filter(id=>result.endpointIds.has(id)));
    const incomingCarryAccesses=new Map<ElementId,Map<number,Set<string>>>();
    const addIncomingAccess=(owner:ElementId,ordinal:number,id:string)=>{
      const frames=incomingCarryAccesses.get(owner)??new Map<number,Set<string>>();
      const access=frames.get(ordinal)??new Set<string>();access.add(id);frames.set(ordinal,access);incomingCarryAccesses.set(owner,frames);
    };
    pendingGenerationEndpoints=new Set(graph.edges.filter(edge=>edge.generatedOccurrenceDemands?.some(request=>
      result.pendingIndices.has(moduleGeneratedIndexSelector(edge,request).id))).map(edge=>typedDependencyEndpointId(edge.to)));
    for(const request of result.generatedOccurrenceDemands)pendingGenerationEndpoints.delete(request.generationEndpointId);
    const generatedRequestKeys=new Set<string>();
    const processGeneratedRequests=(requests:Projection["generatedOccurrenceDemands"])=>{
      let changed=false;
      for(const request of requests){
      const key=JSON.stringify([request.sourceEndpointId,request.generationEndpointId,request.templateElementId,request.stagePath,request.selectedIndex,request.loopMemberBinderId??null]);
      if(generatedRequestKeys.has(key))continue;
      generatedRequestKeys.add(key);changed=true;
      // A verified seed/next selection releases the provider even if the
      // same lazy alias has a pending document-level selector.
      pendingGenerationEndpoints.delete(request.generationEndpointId);
      if(!request.generationEndpointId.startsWith("element:"))continue;
      const owner=request.generationEndpointId.slice("element:".length);
      let current=byId.get(request.templateElementId)?.parentGroupId,nested=false;
      const visited=new Set<string>(),ancestorLoops:ElementId[]=[],ancestorGates:ElementId[]=[];
      while(current&&current!==owner){
        if(visited.has(current))break;
        if(byId.get(current)?.type==="forGroup"){nested=true;ancestorLoops.push(current);}
        if(byId.get(current)?.type==="conditionalGroup")ancestorGates.push(current);
        visited.add(current);current=byId.get(current)?.parentGroupId;
      }
      if(current!==owner)continue;
      const frameBranches=new Map([...branches,...(frameSelections.get(owner)?.get(request.selectedIndex)??[])]);
      const frame=projectModuleDemand(graph,snapshots,roots,[...(request.loopMemberBinderId?ancestorGates.map(id=>`element:${id}`):[typedGeometryStageEndpointId(request.templateElementId,request.stagePath)]),
        ...ancestorLoops.map(id=>`element:${id}`)],frameBranches,frameIndexFacts(owner,request.selectedIndex),knownLeaves);
      if(frame.status!=="projected")throw Error(`Unproved generated Module frame: ${frame.status}`);
      for(const endpoint of frame.endpointIds){
        allEndpoints.add(endpoint);const phase=phasesByAccess.get(endpoint);
        if(phase){if(phase.ownerElementId===owner&&!nested)addIncomingAccess(owner,request.selectedIndex,endpoint);
          else if(!visited.has(phase.ownerElementId))finalCarryAccesses.add(endpoint);}
      }
      if(nested){
        nestedFrames.push({template:request.templateElementId,leafOwner:ancestorLoops[0]!,rootOwner:owner,ordinal:request.selectedIndex,
          ancestors:visited,endpoints:frame.endpointIds,controllers:frame.pendingControllerIds,...(request.loopMemberBinderId?{captureTemplate:request.templateElementId}:{})});
        for(const id of frame.pendingControllerIds)frameControllerIds.add(id);
        for(const id of frameSelections.get(owner)?.get(request.selectedIndex)?.keys()??[])frameControllerIds.add(id);
        continue;
      }
      const controllers=typedDependencyControllerCandidates(graph,frameBranches).filter(candidate=>frame.pendingControllerIds.has(candidate.controllerId));
      const byOrdinal=pendingFrameControllers.get(owner)??new Map<number,FrameController[]>();
      const previous=byOrdinal.get(request.selectedIndex)??[];
      byOrdinal.set(request.selectedIndex,[...new Map([...previous,...controllers].map(c=>[c.controllerId,c])).values()]);
      pendingFrameControllers.set(owner,byOrdinal);
      const indexFrames=pendingFrameIndices.get(owner)??new Map<number,ModuleDemandIndex[]>();indexFrames.set(request.selectedIndex,[...frame.pendingIndices.values()]);pendingFrameIndices.set(owner,indexFrames);
      for(const controller of controllers)frameControllerIds.add(controller.controllerId);
      for(const id of frameSelections.get(owner)?.get(request.selectedIndex)?.keys()??[])frameControllerIds.add(id);
      if(request.loopMemberBinderId){
        const captures=loopMemberCaptureFrames.get(owner)??new Map<number,Set<ElementId>>();
        const selected=captures.get(request.selectedIndex)??new Set<ElementId>();selected.add(request.templateElementId);captures.set(request.selectedIndex,selected);loopMemberCaptureFrames.set(owner,captures);
      }
      const frames=frameDemands.get(owner)??new Map<number,Set<string>>();
      frames.set(request.selectedIndex,new Set([...(frames.get(request.selectedIndex)??[]),...frame.endpointIds]));
      frameDemands.set(owner,frames);
      }
      return changed;
    };
    processGeneratedRequests(result.generatedOccurrenceDemands);
    carrySeedBindings=new Map();carryNextBindings=new Map();carrySeedPrerequisites=new Map();pendingSeedControllers=new Map();pendingSeedIndices=new Map();
    // A later loop may demand the completed value of an earlier one. Iterate
    // the finite set of access roots, never rely on owner visitation order.
    const nestedFinalAccesses=new Map<string,Set<string>>();
    const nestedKey=(parent:{owner:ElementId;ordinal:number},template:ElementId)=>JSON.stringify([parent.owner,parent.ordinal,template]);
    const isDescendant=(child:ElementId,ancestor:ElementId)=>{let current=byId.get(child)?.parentGroupId;while(current){if(current===ancestor)return true;current=byId.get(current)?.parentGroupId;}return false;};
    let propagated=true;
    const addNestedAccess=(parent:{owner:ElementId;ordinal:number},template:ElementId,id:string)=>{
      const key=nestedKey(parent,template),set=nestedFinalAccesses.get(key)??new Set<string>();
      if(!set.has(id)){set.add(id);nestedFinalAccesses.set(key,set);propagated=true;}
    };
    // Independent occurrences of the same inner loop cannot share a count,
    // a prior carry snapshot, or controller decisions.
    while(propagated){propagated=false;
    for(const [owner,scope] of carryScopes){
      const bindings=carryBindingsByOwner.get(scope.template)??[];
      const final=scope.parent?nestedFinalAccesses.get(nestedKey(scope.parent,scope.template))??new Set<string>():finalCarryAccesses;
      const ordinary=bindings.filter(id=>{const phase=phasesByAccess.get(id);return !!phase&&ordinaryPhase(phase);});
      let needed=new Set([...bindings.filter(id=>final.has(id)),...ordinary]);
      const incoming=incomingCarryAccesses.get(owner);
      const count=scope.count;
      if(!needed.size&&!incoming?.size)continue;
      const nextByOrdinal=new Map<number,Set<string>>();carryNextBindings.set(owner,nextByOrdinal);
      // The final slot is produced by the last actual frame. A read of a
      // carry in its next expression requests the *incoming* prior frame.
      const externalPrerequisites=new Set<string>();
      const includeEndpoint=(endpoint:string,ordinal?:number)=>{
        allEndpoints.add(endpoint);
        const phase=phasesByAccess.get(endpoint);
        if(phase&&phase.ownerElementId!==scope.template){
          let parent=scope.parent,joined=false;
          if(ordinal!==undefined&&isDescendant(phase.ownerElementId,scope.template)){addNestedAccess({owner,ordinal},phase.ownerElementId,endpoint);joined=true;}
          while(parent&&!joined){
            const ancestor=carryScopes.get(parent.owner);if(!ancestor)break;
            if(ancestor.template===phase.ownerElementId){
              const prior=incomingCarryAccesses.get(parent.owner)?.get(parent.ordinal)?.has(endpoint);
              addIncomingAccess(parent.owner,parent.ordinal,endpoint);if(!prior)propagated=true;joined=true;break;
            }
            if(isDescendant(phase.ownerElementId,ancestor.template)){addNestedAccess(parent,phase.ownerElementId,endpoint);joined=true;break;}
            parent=ancestor.parent;
          }
          if(!joined&&!finalCarryAccesses.has(endpoint)){finalCarryAccesses.add(endpoint);propagated=true;}
        }
        let lexicalOwner=bindingFrameOwner.get(endpoint);
        if(endpoint.startsWith("element:")){
          let cursor=byId.get(endpoint.slice("element:".length))?.parentGroupId;
          while(cursor){if(byId.get(cursor)?.type==="forGroup"){lexicalOwner=cursor;break;}cursor=byId.get(cursor)?.parentGroupId;}
        }
        let parentFrame=scope.parent;
        while(lexicalOwner&&parentFrame){
          const ancestor=carryScopes.get(parentFrame.owner);if(!ancestor)break;
          if(ancestor.template===lexicalOwner){
            const frames=frameDemands.get(parentFrame.owner)??new Map<number,Set<string>>();const ids=frames.get(parentFrame.ordinal)??new Set<string>();
            if(!ids.has(endpoint)){ids.add(endpoint);frames.set(parentFrame.ordinal,ids);frameDemands.set(parentFrame.owner,frames);}
            break;
          }
          parentFrame=ancestor.parent;
        }
        if(endpoint.startsWith("element:")&&endpoint!==`element:${scope.template}`&&!templates.has(endpoint.slice("element:".length)))externalPrerequisites.add(endpoint.slice("element:".length));
      };
      for(let ordinal=count-1;ordinal>=0;ordinal--){
        const bodyReads=incoming?.get(ordinal)??new Set<string>();
        if(!needed.size){needed=new Set(bodyReads);continue;}
        nextByOrdinal.set(ordinal,new Set([...needed].map(id=>phasesByAccess.get(id)!.bindingId)));
        const seeds=[...needed].map(id=>phasesByAccess.get(id)?.nextEndpointId).filter((id):id is string=>id!==undefined);
        const facts=new Map([...branches,...(frameSelections.get(owner)?.get(ordinal)??[])]);
        const frame=projectModuleDemand(graph,snapshots,roots,seeds,facts,frameIndexFacts(owner,ordinal),knownLeaves,true,false);
        if(frame.status!=="projected")throw Error(`Unproved carry Module frame: ${frame.status}`);
        if(processGeneratedRequests(frame.generatedOccurrenceDemands))propagated=true;
        for(const endpoint of frame.endpointIds)includeEndpoint(endpoint,ordinal);
        const frames=frameDemands.get(owner)??new Map<number,Set<string>>();
        frames.set(ordinal,new Set([...(frames.get(ordinal)??[]),...frame.endpointIds]));frameDemands.set(owner,frames);
        const controllers=typedDependencyControllerCandidates(graph,facts).filter(candidate=>frame.pendingControllerIds.has(candidate.controllerId));
        const byOrdinal=pendingFrameControllers.get(owner)??new Map<number,FrameController[]>();
        byOrdinal.set(ordinal,[...new Map([...(byOrdinal.get(ordinal)??[]),...controllers].map(c=>[c.controllerId,c])).values()]);
        pendingFrameControllers.set(owner,byOrdinal);
        const indexFrames=pendingFrameIndices.get(owner)??new Map<number,ModuleDemandIndex[]>();indexFrames.set(ordinal,[...new Map([...(indexFrames.get(ordinal)??[]),...frame.pendingIndices.values()].map(selector=>[selector.id,selector])).values()]);pendingFrameIndices.set(owner,indexFrames);
        for(const controller of controllers)frameControllerIds.add(controller.controllerId);
        needed=new Set([...bindings.filter(id=>frame.endpointIds.has(id)),...bodyReads,...ordinary]);
      }
      carrySeedBindings.set(owner,new Set([...needed].map(id=>phasesByAccess.get(id)!.bindingId)));
      const seeds=[...needed].map(id=>phasesByAccess.get(id)?.initializerEndpointId).filter((id):id is string=>id!==undefined);
      const seedFacts=new Map([...branches,...(frameSelections.get(owner)?.get(-1)??[])]);
      const seed=projectModuleDemand(graph,snapshots,roots,seeds,seedFacts,frameIndexFacts(owner,-1),knownLeaves,false,false);
      if(seed.status!=="projected")throw Error(`Unproved carry seed: ${seed.status}`);
      if(processGeneratedRequests(seed.generatedOccurrenceDemands))propagated=true;
      for(const endpoint of seed.endpointIds)includeEndpoint(endpoint);
      const seedControllers=typedDependencyControllerCandidates(graph,seedFacts).filter(candidate=>seed.pendingControllerIds.has(candidate.controllerId));
      pendingSeedControllers.set(owner,seedControllers);
      for(const controller of seedControllers)frameControllerIds.add(controller.controllerId);
      pendingSeedIndices.set(owner,[...seed.pendingIndices.values()]);
      carrySeedPrerequisites.set(owner,new Set([...(carrySeedPrerequisites.get(owner)??[]),...externalPrerequisites]));
      let root=owner;while(carryScopes.get(root)?.parent)root=carryScopes.get(root)!.parent!.owner;
      if(root!==owner)carrySeedPrerequisites.set(root,new Set([...(carrySeedPrerequisites.get(root)??[]),...externalPrerequisites]));
    }
    }
    // A definition-local range query requests its actual lexical loop and
    // selected value in every admitted frame, not the other body statements.
    if (queryFrames.size) {
      for(const [owner,scope] of carryScopes){
        const frameRoots = queryFrames.get(scope.template);
        if (!frameRoots) continue;
        for(let ordinal=0;ordinal<scope.count;ordinal++){
          const facts=new Map([...branches,...(frameSelections.get(owner)?.get(ordinal)??[])]);
          const frame=projectModuleDemand(graph,snapshots,roots,frameRoots,facts,frameIndexFacts(owner,ordinal),knownLeaves);
          if(frame.status!=="projected")throw Error(`Unproved query frame: ${frame.status}`);
          const frames=frameDemands.get(owner)??new Map<number,Set<string>>();
          frames.set(ordinal,new Set([...(frames.get(ordinal)??[]),...frame.endpointIds]));frameDemands.set(owner,frames);
          for(const endpoint of frame.endpointIds)allEndpoints.add(endpoint);
          const controllers=typedDependencyControllerCandidates(graph,facts).filter(candidate=>frame.pendingControllerIds.has(candidate.controllerId));
          const byOrdinal=pendingFrameControllers.get(owner)??new Map<number,FrameController[]>();
          byOrdinal.set(ordinal,[...new Map([...(byOrdinal.get(ordinal)??[]),...controllers].map(c=>[c.controllerId,c])).values()]);
          pendingFrameControllers.set(owner,byOrdinal);
          for(const controller of controllers)frameControllerIds.add(controller.controllerId);
          const indices=pendingFrameIndices.get(owner)??new Map<number,ModuleDemandIndex[]>();
          indices.set(ordinal,[...new Map([...(indices.get(ordinal)??[]),...frame.pendingIndices.values()].map(c=>[c.id,c])).values()]);
          pendingFrameIndices.set(owner,indices);
        }
      }
    }
    expandedFrameDemandOwners=[...frameDemands].filter(([owner,frames])=>[...frames].some(([ordinal,endpoints])=>
      [...endpoints].some(endpoint=>!previousFrames.get(owner)?.get(ordinal)?.has(endpoint)))).map(([owner])=>owner);
    expandedFrameDemandOwners=[...new Set([...expandedFrameDemandOwners,...changedFrameOwners])];changedFrameOwners.clear();
    projection={...result,endpointIds:allEndpoints};
    atomicDemandByInstance=new Map();
    for(const [id,owner] of bindingOwners){
      const key=`binding:${id}`;
      if(!(atomicGlobalBindings.has(id)&&allEndpoints.has(key))&&!(scalarCarryIds.has(id)&&result.endpointIds.has(key)))continue;
      const list=atomicDemandByInstance.get(owner)??new Set<string>();list.add(id);atomicDemandByInstance.set(owner,list);
    }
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
    frameBindingRequiresDemand:(id:string)=>frameSparsePrerequisiteBindings.has(id),
    calculationOnlyElementIds:(rows:readonly ForGroupGeneratedRow[])=>new Set([...sparseElements,...rows.filter(row=>sparseElements.has(row.templateElementId)).map(row=>row.generatedElementId)]),
    atomicScalarBindings:(id:ElementId)=>atomicDemandByInstance.get(id)??new Set<string>(),
    allowsWithdrawalEndpoint:(endpoint:TypedDependencyEdge["from"])=>{
      const key=typedDependencyEndpointId(endpoint);
      if(endpoint.kind==="module-occurrence"){
        const id=endpoint.id.replace(/^module-occurrence:/,"");
        return !sparse.has(id)||requestedInstances.has(id);
      }
      if(endpoint.kind==="element"&&sparse.has(endpoint.id))return requestedInstances.has(endpoint.id);
      const owner=endpoint.kind==="element"?endpoint.id:
        endpoint.kind==="style-property"||endpoint.kind==="geometry-stage"||endpoint.kind==="transformation-recipe"?endpoint.ownerId:undefined;
      const isSparse=owner!==undefined?sparseElements.has(owner):endpoint.kind==="binding"?sparseBindings.has(endpoint.id):
        endpoint.kind==="version"?sparseBindings.has(endpoint.bindingId):endpoint.kind==="geometry-value"&&valuePaths.has(key);
      return !isSparse||endpointDemanded(key);
    },
    requestsInstance:(id:ElementId)=>!sparse.has(id)||requestedInstances.has(id),
    allowsElement:(id:ElementId)=>!pendingGenerationEndpoints.has(`element:${id}`)&&(!sparseElements.has(id)||sparse.has(id)||endpointDemanded(`element:${id}`)),
    frameDemands:(owner:ElementId)=>frameDemands.get(owner),
    nestedFrameDemands:(owner:ElementId,prefix:readonly ForGroupGeneratedOccurrenceStep[],rows:readonly ForGroupGeneratedRow[],count:number)=>{
      const frames=new Map<number,Set<string>>();
      let applicable=false;
      for(const request of nestedFrames.filter(request=>request.leafOwner===owner)){
        applicable=true;
        const members=rows.filter(row=>row.templateElementId===request.template);
        const existing=members.findIndex(row=>pathPrefix(row.occurrencePath,prefix));
        const base=existing<0?members.length:existing;
        const ordinal=request.ordinal-base;
        if(ordinal>=0&&ordinal<count)frames.set(ordinal,new Set([...(frames.get(ordinal)??[]),...request.endpoints]));
      }
      return applicable?frames:undefined;
    },
    expandedFrameDemandOwners:()=>expandedFrameDemandOwners,
    hasOrdinaryCarryPhases:(owner:ElementId)=>ordinaryDemandOwners.has(owner),
    pendingFrameControllers:(owner:ElementId)=>pendingFrameControllers.get(owner),pendingFrameIndices:(owner:ElementId)=>pendingFrameIndices.get(owner),recordFrameSelection,recordFrameIndex,registerCarryFrames,
    requiresActualCarryFrame:(owner:ElementId)=>carryBindingsByOwner.has(carryScopes.get(owner)?.template??owner),
    allowsCarrySeed:(owner:ElementId,id:string)=>!sparseBindings.has(id)||carrySeedBindings.get(owner)?.has(id)===true,
    allowsCarryNext:(owner:ElementId,ordinal:number,id:string)=>!sparseBindings.has(id)||carryNextBindings.get(owner)?.get(ordinal)?.has(id)===true,
    carrySeedPrerequisites:(owner:ElementId)=>carrySeedPrerequisites.get(owner)??new Set<string>(),
    pendingSeedControllers:(owner:ElementId)=>pendingSeedControllers.get(owner)??[],
    pendingSeedIndices:(owner:ElementId)=>pendingSeedIndices.get(owner)??[],
    carryFrameReceipt:(owner:ElementId,ordinal:number,evaluate:(expression:TypedScalarExpression)=>import("@nuinuicad/nui-language").ScalarEvaluation,sourceEndpoint?:string)=>{
      const ownsSource=(source:string)=>sourceEndpoint!==undefined?sourceEndpoint===source:carryBindingsByOwner.get(carryScopes.get(owner)?.template??owner)?.some(id=>source===phasesByAccess.get(id)?.nextEndpointId)??false;
      let changed=false;
      for(const selector of pendingFrameIndices.get(owner)?.get(ordinal)??[]){
        if(!ownsSource(selector.sourceEndpointId))continue;
        const value=evaluate(selector.expression);if(value.status==="ok"&&value.value.kind==="number"&&recordFrameIndex(owner,ordinal,selector,value.value.value))changed=true;
      }
      for(const controller of pendingFrameControllers.get(owner)?.get(ordinal)??[]){
        if(!controller.expression||!ownsSource(controller.sourceEndpointId))continue;
        const value=evaluate(controller.expression),branch=value.status==="ok"?typedDependencyScalarControllerBranch(value,controller.branches):undefined;
        if(branch&&recordFrameSelection(owner,ordinal,controller.controllerId,branch))changed=true;
      }
      return changed;
    },
    isSparseTemplate:(id:ElementId)=>sparseElements.has(id),
    nestedFrameReceipts:(template:ElementId,path:readonly ForGroupGeneratedOccurrenceStep[],rows:readonly ForGroupGeneratedRow[],
      branches:ReadonlyMap<string,string>,evaluate:(expression:TypedScalarExpression)=>import("@nuinuicad/nui-language").ScalarEvaluation)=>{
      const endpoint=`element:${template}`;
      let defer=false;
      for(const request of nestedFrames){
        if(!request.controllers.size||!request.endpoints.has(endpoint)||path.at(-1)?.templateForGroupId!==request.leafOwner)continue;
        const members=rows.filter(row=>row.templateElementId===request.template);
        const existing=members.findIndex(row=>row.occurrencePath.length===path.length&&pathPrefix(row.occurrencePath,path));
        if((existing<0?members.length:existing)!==request.ordinal)continue;
        const facts=new Map([...branches,...(frameSelections.get(request.rootOwner)?.get(request.ordinal)??[])]);
        for(const controller of typedDependencyControllerCandidates(graph,facts)){
          if(!request.controllers.has(controller.controllerId)||!controller.expression)continue;
          const value=evaluate(controller.expression);
          const branch=value.status==="ok"?typedDependencyScalarControllerBranch(value,controller.branches):undefined;
          if(branch){recordFrameSelection(request.rootOwner,request.ordinal,controller.controllerId,branch);defer=true;}
          else if(controller.sourceEndpointId===endpoint)defer=true;
        }
      }
      return defer;
    },
    allowsRecipe:(recipe:NonNullable<EvaluateElementsOptions["transformationRecipes"]>[number])=>{
      const sparse=recipe.targets.some(target=>sparseElements.has(target.ownerId))||
        Boolean(recipe.runtimeInstancePath&&[...paths.values()].some(path=>startsWith(recipe.runtimeInstancePath!,path)));
      return !sparse||endpointDemanded(`transformation-recipe:recipe:${recipe.id}`);
    },
    bindingOwner:(id:string)=>bindingOwners.get(id),
    inOccurrence:(row:ForGroupGeneratedRow,owner:ForGroupGeneratedRow)=>pathPrefix(row.occurrencePath,owner.occurrencePath),
    // Ordinary children seed only the actual frame and selected statement branches.
    // The canonical projection follows value edges and skips sparse completion waits.
    ordinaryFrame:(owner:ElementId,templates:ReadonlySet<ElementId>,branches:ReadonlyMap<string,string>,
      evaluate:(expression:TypedScalarExpression, sourceOrder?:number)=>import("@nuinuicad/nui-language").ScalarEvaluation,
      selection:(template:ElementId)=>"then"|"else"|null|undefined,
      actualFrame:{owner:ElementId;ordinal:number},
      recordBranch?:(controller:string,branch:string|undefined)=>void)=>{
      const selectedLoop = generatedQueryFrames.get(owner);
      if (!selectedLoop && (sparseElements.has(owner) || ![...templates].some(id => sparse.has(id)))) return;
      const seeds:string[]=[],inactiveElements=new Set<ElementId>();
      for(const id of templates){
        if(sparseElements.has(id))continue;
        let child=byId.get(id);
        const guards=[];
        while(child?.parentGroupId&&child.parentGroupId!==owner){
          const parent=byId.get(child.parentGroupId);
          if(parent?.type==="conditionalGroup")guards.unshift({id:parent.id,branch:child.conditionalBranch??"then"});
          child=parent;
        }
        // Pending is not an inactive branch. The condition opener itself
        // seeds the first projection; its actual execution makes a later
        // projection include only the selected body.
        let active=true;
        for(const guard of guards){
          const branch=selection(guard.id);
          if(branch===guard.branch)continue;
          active=false;
          if(branch!==undefined)inactiveElements.add(id);
          break;
        }
        if(active)seeds.push(`element:${id}`);
      }
      if (selectedLoop) seeds.push(...selectedLoop);
      else for (const [id, endpoints] of generatedQueryFrames) {
        if (templates.has(id)) seeds.push(`element:${id}`, ...endpoints);
      }
      const facts=new Map(branches);
      for(;;){
        const frame=projectModuleDemand(graph,snapshots,roots,seeds,facts,indexSelections,knownLeaves);
        if(frame.status!=="projected")throw Error(`Unproved ordinary Module frame: ${frame.status}`);
        const before=facts.size;
        if(frame.pendingControllerIds.size)for(const controller of typedDependencyControllerCandidates(graph,facts)){
          if(!controller.expression||!frame.pendingControllerIds.has(controller.controllerId)||facts.has(controller.controllerId))continue;
          const branch=typedDependencyScalarControllerBranch(evaluate(controller.expression),controller.branches);
          if(branch){
            facts.set(controller.controllerId,branch);
            recordBranch?.(controller.controllerId,branch);
          }
        }
        if(before===facts.size){
          // An unresolved caller guard cannot justify omitting a publication.
          if(recordBranch)for(const id of frame.pendingControllerIds)recordBranch(id,undefined);
          // Authored ordinary roots and already-proved temporal/carry roots
          // are two sources of demand in this exact live frame.
          const temporal=frameDemands.get(actualFrame.owner)?.get(actualFrame.ordinal);
          return {endpointIds:temporal?new Set([...frame.endpointIds,...temporal]):frame.endpointIds,inactiveElements};
        }
      }
    },
    allowsGenerated:(owner:ElementId,template:ElementId,ordinal:number,path:readonly ForGroupGeneratedOccurrenceStep[],rows:readonly ForGroupGeneratedRow[],runtimeOwner=owner,ordinaryFrame?:OrdinaryFrameDemand)=>{
      if(ordinaryFrame)return ordinaryFrame.endpointIds.has(`element:${template}`)||ordinaryFrame.inactiveElements.has(template);
      // Indexed consumers do not turn an ordinary loop into a sparse loop.
      if (!sparseElements.has(owner)) return true;
      if(frameDemands.has(runtimeOwner)||loopMemberCaptureFrames.has(runtimeOwner))return frameDemands.get(runtimeOwner)?.get(ordinal)?.has(`element:${template}`)===true||loopMemberCaptureFrames.get(runtimeOwner)?.get(ordinal)?.has(template)===true;
      let nestedCandidate=false;
      for(const request of nestedFrames){
        if(request.leafOwner!==owner&&request.ancestors.has(template))return true;
        if(request.leafOwner!==owner||!request.endpoints.has(`element:${template}`)&&request.captureTemplate!==template)continue;
        nestedCandidate=true;
        const members=rows.filter(row=>row.templateElementId===request.template);
        const existing=members.findIndex(row=>row.occurrencePath.length===path.length&&pathPrefix(row.occurrencePath,path));
        if((existing<0?members.length:existing)===request.ordinal)return true;
      }
      return !nestedCandidate&&(!sparseElements.has(template)||sparse.has(template)||endpointDemanded(`element:${template}`));
    },
    captureOnlyGenerated:(owner:ElementId,template:ElementId,ordinal:number,path:readonly ForGroupGeneratedOccurrenceStep[],rows:readonly ForGroupGeneratedRow[],runtimeOwner=owner)=>{
      if(!sparseElements.has(owner))return false;
      const real=frameDemands.get(runtimeOwner)?.get(ordinal)?.has(`element:${template}`);
      if(real)return false;
      if(loopMemberCaptureFrames.get(runtimeOwner)?.get(ordinal)?.has(template))return true;
      const requests=nestedFrames.filter(request=>request.leafOwner===owner&&(request.captureTemplate===template||request.endpoints.has(`element:${template}`)));
      const matches=requests.filter(request=>{
        const members=rows.filter(row=>row.templateElementId===request.template);
        const existing=members.findIndex(row=>row.occurrencePath.length===path.length&&pathPrefix(row.occurrencePath,path));
        return (existing<0?members.length:existing)===request.ordinal;
      });
      return matches.some(request=>request.captureTemplate===template)&&!matches.some(request=>request.endpoints.has(`element:${template}`));
    },
    allowsGeometryValue:(entry:GeometryValueEntry)=>(!valuePaths.has(valueEndpoint(entry))||endpointDemanded(valueEndpoint(entry)))&&!pendingIndexSource(valueEndpoint(entry)),
    allowsBinding:(id:string)=>!sparseBindings.has(id)||requiredBindingIds.has(id),
    generatedSelections:()=>projection?.generatedOccurrenceDemands??[],
    pendingNestedFrames:()=>nestedFrames.filter(frame=>frame.controllers.size),
    pendingIndices:()=>[...(projection?.pendingIndices.values()??[])],recordIndex,
    allowsEdge:(edge:TypedDependencyEdge)=>!edge.generatedSelectionStage&&!(edge.moduleConservativeSchedulingOwner&&sparse.has(edge.moduleConservativeSchedulingOwner))&&(!edge.demandIndexAlternatives||edge.demandIndexAlternatives.some(alternative=>
      alternative.every(({selector,ordinal})=>selectedOrdinal(selector)!==undefined&&(ordinal===undefined||selectedOrdinal(selector)===ordinal)))),
    allowsController:(id:string,source:string)=>!frameControllerIds.has(id)&&(projection?.pendingControllerIds.has(id)||
      (!pendingIndexSource(source)&&!valuePaths.has(source)&&!sparseBindings.has(source.replace(/^binding:/,""))&&endpointDemanded(source)))
  };
};
