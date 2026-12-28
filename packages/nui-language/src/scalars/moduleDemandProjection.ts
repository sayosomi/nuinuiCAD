import type { ModuleMaterializationSnapshot } from "../dsl/moduleMaterialization";
import { encodeIdentityTuple } from "../document/identityTuple";
import type { ElementId } from "../types/geometry";
import {
  typedDependencyControllerCandidates,
  typedDependencyEdgeIsActive,
  typedDependencyEndpointId,
  typedModuleOccurrenceEndpointId,
  typedGeometryStageEndpointId,
  walkTypedDependencyPrerequisites,
  type ModuleDemandIndex,
  type ModuleCarryPhase,
  type ModuleGeneratedOccurrenceDemand,
  type TypedDependencyBranchSelection,
  type TypedDependencyEdge,
  type TypedDependencyGraph
} from "./typedDependencyGraph";

const pathKey = (path: readonly string[]) => encodeIdentityTuple(path);
const occurrenceInstanceId = (endpoint: TypedDependencyEdge["from"]): ElementId | undefined =>
  endpoint.kind === "module-occurrence" && endpoint.id.startsWith("module-occurrence:")
    ? endpoint.id.slice("module-occurrence:".length) : undefined;

/** A calculation-only caller owns its nested calls as well. This is an exact
 * materialized path relation, independent of authored names and Layer state. */
export const moduleDemandScope = (
  snapshots: readonly ModuleMaterializationSnapshot[],
  calculationOnlyIds: ReadonlySet<ElementId>
): ReadonlySet<ElementId> | null => {
  if (!calculationOnlyIds.size) return new Set();
  const byPath = new Map<string, ModuleMaterializationSnapshot>();
  const byId = new Map<ElementId, ModuleMaterializationSnapshot>();
  for (const snapshot of snapshots) {
    const path = snapshot.instancePath;
    if (!path?.length || byPath.has(pathKey(path)) || byId.has(snapshot.instanceId)) return null;
    byPath.set(pathKey(path), snapshot);
    byId.set(snapshot.instanceId, snapshot);
  }
  if ([...calculationOnlyIds].some(id => !byId.has(id))) return null;
  const sparse = new Set<ElementId>();
  for (const snapshot of [...snapshots].sort((a,b) => a.instancePath!.length-b.instancePath!.length)) {
    const parentPath = snapshot.instancePath!.slice(0,-1);
    const parent = parentPath.length ? byPath.get(pathKey(parentPath)) : undefined;
    if (parentPath.length && !parent) return null;
    if (calculationOnlyIds.has(snapshot.instanceId) || (parent && sparse.has(parent.instanceId)))
      sparse.add(snapshot.instanceId);
  }
  return sparse;
};

/** Transport of compiler-owned scope and direct scalar slot ownership.
 * Runtime branch selections and scheduling remain evaluator-owned. */
export type ModuleDemandWire = {
  sparseInstanceIds: readonly ElementId[];
  bindingOwners: readonly { bindingId: string; instanceId: ElementId }[];
  carryPhases:readonly ModuleCarryPhase[];
};

export const moduleDemandWireFor = (
  graph: TypedDependencyGraph,
  snapshots: readonly ModuleMaterializationSnapshot[],
  calculationOnlyIds: ReadonlySet<ElementId>
): ModuleDemandWire | null => {
  const sparse=moduleDemandScope(snapshots,calculationOnlyIds);
  if(!sparse)return null;
  return {sparseInstanceIds:[...sparse],carryPhases:(graph.moduleCarryPhases??[]).filter(phase=>phase.scalarCarry||phase.instanceId!==null&&sparse.has(phase.instanceId)),
    bindingOwners:[...(graph.moduleBindingOwnerById??[])].flatMap(([bindingId,instanceId])=>
      sparse.has(instanceId)?[{bindingId,instanceId}]:[])};
};

const sparseCompletion = (edge: TypedDependencyEdge, sparse: ReadonlySet<ElementId>, sparseMembers: ReadonlySet<string>) => {
  // An ordinary parent snapshot includes nested instance descendants. Its
  // completion fence waits for the sparse child's requested work, not every
  // member in that child's materialization. Genuine reads remain untouched.
  if(edge.moduleCompletion==="snapshot-member"&&sparseMembers.has(typedDependencyEndpointId(edge.to)))return true;
  const owner = edge.moduleCompletion === "snapshot-member" ? occurrenceInstanceId(edge.from)
    : edge.moduleCompletion === "snapshot-reader" ? occurrenceInstanceId(edge.to)
    : edge.moduleCompletion === "eager-export" && edge.from.kind === "element" ? edge.from.id : undefined;
  return owner !== undefined && sparse.has(owner);
};

export const moduleGeneratedIndexSelector=(edge:TypedDependencyEdge,request:ModuleGeneratedOccurrenceDemand):ModuleDemandIndex=>({
    id:encodeIdentityTuple([typedDependencyEndpointId(edge.from),request.templateElementId,...request.stagePath,...(request.loopMemberBinderId?[request.loopMemberBinderId,String(request.singletonLoopMember??false)]:[]),
      String(request.index.span.start),String(request.index.span.end)]),
    sourceEndpointId:typedDependencyEndpointId(edge.from),expression:request.index,
    target:{kind:"generated",templateElementId:request.templateElementId,stagePath:request.stagePath}
  });

export type ModuleDemandProjection = {
  status: "projected";
  /** Compiler endpoint IDs actually reached by the current activation facts. */
  endpointIds: ReadonlySet<string>;
  sparseInstanceIds: ReadonlySet<ElementId>;
  /** Retain atomic completion waits separately from data demand. A sparse
   * wait must not expand to every internal member. The evaluator will satisfy
   * it only when all requested work in that call has succeeded. */
  completionWaits: readonly TypedDependencyEdge[];
  /** Unselected, reached controllers; the scheduler's current controller
   * machinery owns their evaluation and supplies the next branch facts. */
  pendingControllerIds: ReadonlySet<string>;
  /** Exact typed index expressions to evaluate before following selected
   * member edges. No candidate member is evaluated to discover its index. */
  pendingIndices: ReadonlyMap<string,ModuleDemandIndex>;
  /** Indexed generated reads retain the template, index and stage rather
   * than implicitly requesting every member of a loop. */
  generatedOccurrenceDemands: readonly (ModuleGeneratedOccurrenceDemand & {sourceEndpointId:string; generationEndpointId:string; selectedIndex:number})[];
} | { status: "unproved-scope" } | { status: "unproved-seed"; endpointId: string }
  | { status: "unproved-controller"; controllerId: string }
  | { status: "unproved-edge"; edge: TypedDependencyEdge }
  | { status: "unproved-index"; selectorId:string };

/** Forward dependency projection only: no new resolver, evaluator, scheduling
 * order, or eager execution. The compiler's full graph remains the static
 * validation graph for both demanded and unused branches. */
const temporalGraphCache=new WeakMap<TypedDependencyGraph,TypedDependencyGraph>();
export const moduleDemandGraphWithTemporal=(graph:TypedDependencyGraph):TypedDependencyGraph=>{
  const cached=temporalGraphCache.get(graph);if(cached)return cached;
  // Recurrence edges extend demand adjacency only, not the static SCC or
  // evaluator readiness graph. The same canonical forward walker owns both.
  if(graph.temporalCarryDemandEdges?.length){
    const direct=new Map(graph.directByEndpointId),reverse=new Map(graph.reverseByEndpointId);
    for(const edge of graph.temporalCarryDemandEdges){
      const from=typedDependencyEndpointId(edge.from),to=typedDependencyEndpointId(edge.to);
      direct.set(from,[...(direct.get(from)??[]),edge]);reverse.set(to,[...(reverse.get(to)??[]),edge]);
    }
    const combined={...graph,edges:[...graph.edges,...graph.temporalCarryDemandEdges],directByEndpointId:direct,reverseByEndpointId:reverse,
      moduleBindingOwnerById:graph.moduleBindingOwnerById,moduleCarryPhases:graph.moduleCarryPhases};
    temporalGraphCache.set(graph,combined);return combined;
  }
  return graph;
};

const dispatchPhaseCache=new WeakMap<TypedDependencyGraph,ReadonlyMap<string,ModuleCarryPhase>>();
const dispatchPhasesFor=(graph:TypedDependencyGraph)=>{
  const existing=dispatchPhaseCache.get(graph);if(existing)return existing;
  const index=new Map((graph.moduleCarryPhases??[]).flatMap(phase=>phase.collectionAccess?
    [[encodeIdentityTuple([phase.bindingId,phase.collectionAccess.kind,String(phase.collectionAccess.ordinal)]),phase] as const]:[]));
  dispatchPhaseCache.set(graph,index);return index;
};
const compilerSelectorCache=new WeakMap<TypedDependencyGraph,ReadonlyMap<string,ModuleDemandIndex>>();
const compilerSelectorsFor=(graph:TypedDependencyGraph)=>{
  const existing=compilerSelectorCache.get(graph);if(existing)return existing;
  const index=new Map(graph.edges.flatMap(edge=>[
    ...(edge.demandIndexAlternatives?.flatMap(alternative=>alternative.map(requirement=>[requirement.selector.id,requirement.selector] as const))??[]),
    ...(edge.generatedOccurrenceDemands?.filter(request=>request.index.kind!=="numberLiteral").map(request=>{
      const selector=moduleGeneratedIndexSelector(edge,request);return [selector.id,selector] as const;
    })??[])
  ]));compilerSelectorCache.set(graph,index);return index;
};

export const projectModuleDemand = (
  graph: TypedDependencyGraph,
  snapshots: readonly ModuleMaterializationSnapshot[],
  calculationOnlyIds: ReadonlySet<ElementId>,
  seeds: readonly string[],
  branchSelections: TypedDependencyBranchSelection = new Map(),
  indexSelections: ReadonlyMap<string,number> = new Map(),
  knownLeafEndpointIds:ReadonlySet<string>=new Set(),
  includeTemporalCarry=false,
  expandGenerated=true
): ModuleDemandProjection => {
  const sparse = moduleDemandScope(snapshots, calculationOnlyIds);
  if (!sparse) return {status:"unproved-scope"};
  graph=moduleDemandGraphWithTemporal(graph);
  for(const endpointId of seeds) {
    if(knownLeafEndpointIds.has(endpointId)||graph.directByEndpointId.has(endpointId)||graph.reverseByEndpointId.has(endpointId)||
      (endpointId.startsWith("binding:")&&graph.moduleBindingOwnerById?.has(endpointId.slice("binding:".length))))continue;
    return {status:"unproved-seed",endpointId};
  }
  const sparseMembers=new Set<string>();
  for(const id of sparse)for(const edge of graph.directByEndpointId.get(typedModuleOccurrenceEndpointId(id))??[])
    if(edge.moduleCompletion==="snapshot-member")sparseMembers.add(typedDependencyEndpointId(edge.to));
  const completionWaits: TypedDependencyEdge[] = [];
  const unresolved = new Set<string>();
  const pendingIndices=new Map<string,ModuleDemandIndex>();
  const selectedOrdinal=(selector:ModuleDemandIndex)=>selector.expression.kind==="numberLiteral"
    ? selector.expression.value:indexSelections.get(selector.id);
  const generatedOccurrenceDemands: Array<ModuleGeneratedOccurrenceDemand & {sourceEndpointId:string; generationEndpointId:string; selectedIndex:number}>=[];
  if(indexSelections.size){
    const compilerSelectors=compilerSelectorsFor(graph);
    for(const [selectorId,index] of indexSelections){
      const selector=compilerSelectors.get(selectorId);
      if(!selector||!Number.isSafeInteger(index)||index<0||
        (selector.target.kind==="collection"&&selector.target.length!==null&&index>=selector.target.length))
        return {status:"unproved-index",selectorId};
    }
  }
  const demandedSeeds=new Set(seeds);
  const dispatchPhaseByKey=dispatchPhasesFor(graph);
  let dispatchChanged=false;
  const decide=(edge:TypedDependencyEdge):"follow"|"skip"|"reject"=>{
    if(edge.moduleCarryAccessDispatch){
      const owner=graph.moduleBindingOwnerById?.get(edge.moduleCarryAccessDispatch.bindingId);
      if(!owner||edge.to.kind!=="binding"||edge.to.id!==edge.moduleCarryAccessDispatch.bindingId||!edge.moduleCarryDemandOnly)return "reject";
      if(!sparse.has(owner))return "skip";
    }
    if(edge.generatedSelectionStage||edge.temporalCarryDemand&&!includeTemporalCarry||edge.moduleConservativeSchedulingOwner&&sparse.has(edge.moduleConservativeSchedulingOwner))return "skip";
    const isSparseCompletion = sparseCompletion(edge,sparse,sparseMembers);
    if(isSparseCompletion){
      if(!typedDependencyEdgeIsActive(edge,branchSelections))return "skip";
      if(edge.reason)return "reject";
      if(edge.moduleCompletion==="snapshot-reader")completionWaits.push(edge);
      return "skip";
    }
    const guards=edge.requiredness==="conditional"?edge.activation?.guards??[]:[];
    if(guards.some(guard=>guard.staticSelection==="unselected"||
      (guard.staticSelection!=="selected"&&branchSelections.has(guard.controllerId)&&branchSelections.get(guard.controllerId)!==guard.branch)))
      return "skip";
    // Index requests and controllers share the same ordered activation path.
    // A mapped member must establish its frame before its inner controller;
    // an unselected outer branch never even requests that member's index.
    const localIndices=new Map<string,ModuleDemandIndex>(),localControllers=new Set<string>();
    let follows=false;
    for(const alternative of edge.demandIndexAlternatives??[[]]){
      if(alternative.some(({selector,ordinal})=>selectedOrdinal(selector)!==undefined&&ordinal!==undefined&&selectedOrdinal(selector)!==ordinal))continue;
      let pending=false;
      for(let position=0;position<=guards.length;position++){
        const next=alternative.find(requirement=>(requirement.afterGuardCount??guards.length)<=position&&selectedOrdinal(requirement.selector)===undefined);
        if(next){localIndices.set(next.selector.id,next.selector);pending=true;break;}
        const guard=guards[position];
        if(guard&&guard.staticSelection!=="selected"&&!branchSelections.has(guard.controllerId)){
          localControllers.add(guard.controllerId);pending=true;break;
        }
      }
      if(!pending){follows=true;break;}
    }
    if(!follows){
      for(const [id,selector] of localIndices)pendingIndices.set(id,selector);
      for(const controllerId of localControllers)unresolved.add(controllerId);
      return "skip";
    }
    if (edge.reason) return "reject";
    if(edge.moduleCarryAccessDispatch){
      const dispatch=edge.moduleCarryAccessDispatch;
      const selector=edge.demandIndexAlternatives?.flat().find(requirement=>requirement.selector.id===dispatch.selectorId)?.selector;
      const ordinal=selector&&selectedOrdinal(selector);
      if(ordinal===undefined)return "reject";
      const phase=dispatchPhaseByKey.get(encodeIdentityTuple([dispatch.bindingId,dispatch.accessKind,String(ordinal)]));
      if(!phase||phase.instanceId===null||!sparse.has(phase.instanceId))return "reject";
      if(!demandedSeeds.has(phase.accessEndpointId)){demandedSeeds.add(phase.accessEndpointId);dispatchChanged=true;}
    }
    {
      for(const request of edge.generatedOccurrenceDemands??[]) {
        if(request.requirements?.some(({selector,ordinal})=>selectedOrdinal(selector)===undefined||
          (ordinal!==undefined&&selectedOrdinal(selector)!==ordinal)))continue;
        const selector=moduleGeneratedIndexSelector(edge,request);
        const selectedIndex=request.index.kind==="numberLiteral"?request.index.value:indexSelections.get(selector.id);
        if(selectedIndex===undefined){pendingIndices.set(selector.id,selector);continue;}
        if(!Number.isSafeInteger(selectedIndex)||selectedIndex<0)return "reject";
        generatedOccurrenceDemands.push({...request,selectedIndex,sourceEndpointId:typedDependencyEndpointId(edge.from),
          generationEndpointId:typedDependencyEndpointId(edge.to)});
      }
      return "follow";
    }
  };
  let walk=walkTypedDependencyPrerequisites(graph,[...demandedSeeds],decide);
  // Selected generated templates join the same canonical stage graph. The
  // concrete iteration ordinal travels with the request; sibling templates
  // and other iterations are not roots of this projection.
  while(walk.status==="reached") {
    let changed=dispatchChanged;dispatchChanged=false;
    for(const request of expandGenerated?generatedOccurrenceDemands:[]) {
      if(request.loopMemberBinderId)continue;
      const endpointId=typedGeometryStageEndpointId(request.templateElementId,request.stagePath);
      if(demandedSeeds.has(endpointId))continue;
      if(!graph.directByEndpointId.has(endpointId)&&!graph.reverseByEndpointId.has(endpointId))
        return {status:"unproved-seed",endpointId};
      demandedSeeds.add(endpointId);changed=true;
    }
    if(!changed)break;
    completionWaits.length=0;unresolved.clear();pendingIndices.clear();generatedOccurrenceDemands.length=0;
    walk=walkTypedDependencyPrerequisites(graph,[...demandedSeeds],decide);
  }
  if (walk.status !== "reached") return walk;
  const pendingControllerIds = new Set(unresolved.size?typedDependencyControllerCandidates(graph,branchSelections)
    .filter(candidate=>unresolved.has(candidate.controllerId)&&walk.endpointIds.has(candidate.sourceEndpointId))
    .map(candidate=>candidate.controllerId):[]);
  for(const controllerId of unresolved)if(!pendingControllerIds.has(controllerId))
    return {status:"unproved-controller",controllerId};
  return {status:"projected",endpointIds:walk.endpointIds,sparseInstanceIds:sparse,
    completionWaits,pendingControllerIds,pendingIndices,generatedOccurrenceDemands};
};
