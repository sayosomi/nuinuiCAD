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
export const projectModuleDemand = (
  graph: TypedDependencyGraph,
  snapshots: readonly ModuleMaterializationSnapshot[],
  calculationOnlyIds: ReadonlySet<ElementId>,
  seeds: readonly string[],
  branchSelections: TypedDependencyBranchSelection = new Map(),
  indexSelections: ReadonlyMap<string,number> = new Map()
): ModuleDemandProjection => {
  const sparse = moduleDemandScope(snapshots, calculationOnlyIds);
  if (!sparse) return {status:"unproved-scope"};
  for(const endpointId of seeds) {
    if(graph.directByEndpointId.has(endpointId)||graph.reverseByEndpointId.has(endpointId)||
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
  const generatedIndex=(edge:TypedDependencyEdge,request:ModuleGeneratedOccurrenceDemand):ModuleDemandIndex=>({
    id:encodeIdentityTuple([typedDependencyEndpointId(edge.from),request.templateElementId,...request.stagePath,
      String(request.index.span.start),String(request.index.span.end)]),
    collectionValueId:request.templateElementId,expression:request.index
  });
  const compilerSelectors=new Set(graph.edges.flatMap(edge=>[
    ...(edge.demandIndexAlternatives?.flatMap(alternative=>alternative.map(requirement=>requirement.selector.id))??[]),
    ...(edge.generatedOccurrenceDemands?.filter(request=>request.index.kind!=="numberLiteral").map(request=>generatedIndex(edge,request).id)??[])
  ]));
  for(const [selectorId,index] of indexSelections)
    if(!compilerSelectors.has(selectorId)||!Number.isSafeInteger(index)||index<0)return {status:"unproved-index",selectorId};
  const demandedSeeds=new Set(seeds);
  const decide=(edge:TypedDependencyEdge):"follow"|"skip"|"reject"=>{
    const isSparseCompletion = sparseCompletion(edge,sparse,sparseMembers);
    if (!typedDependencyEdgeIsActive(edge,branchSelections)) {
      // Only the first unresolved guard on an otherwise active prefix is
      // eligible for controller evaluation. Inactive branches are never
      // requested as a side effect of examining their dependencies.
      const guards=edge.activation?.guards??[];
      const impossible=guards.some(guard=>guard.staticSelection==="unselected"||
        (guard.staticSelection!=="selected"&&branchSelections.has(guard.controllerId)&&
          branchSelections.get(guard.controllerId)!==guard.branch));
      if (!isSparseCompletion&&!impossible) for (const guard of guards) {
        if (guard.staticSelection === "selected") continue;
        if (!branchSelections.has(guard.controllerId)) { unresolved.add(guard.controllerId); break; }
      }
      return "skip";
    }
    if (!isSparseCompletion && edge.demandIndexAlternatives) {
      const candidates=edge.demandIndexAlternatives.filter(alternative=>alternative.every(({selector,ordinal})=>
        selectedOrdinal(selector)===undefined||ordinal===undefined||selectedOrdinal(selector)===ordinal));
      if(!candidates.some(alternative=>alternative.every(({selector})=>selectedOrdinal(selector)!==undefined))) {
        for(const alternative of candidates) {
          const next=alternative.find(({selector})=>selectedOrdinal(selector)===undefined);
          if(next)pendingIndices.set(next.selector.id,next.selector);
        }
        return "skip";
      }
    }
    if (edge.reason) return "reject";
    if (!isSparseCompletion) {
      for(const request of edge.generatedOccurrenceDemands??[]) {
        if(request.requirements?.some(({selector,ordinal})=>selectedOrdinal(selector)===undefined||
          (ordinal!==undefined&&selectedOrdinal(selector)!==ordinal)))continue;
        const selector=generatedIndex(edge,request);
        const selectedIndex=request.index.kind==="numberLiteral"?request.index.value:indexSelections.get(selector.id);
        if(selectedIndex===undefined){pendingIndices.set(selector.id,selector);continue;}
        if(!Number.isSafeInteger(selectedIndex)||selectedIndex<0)return "reject";
        generatedOccurrenceDemands.push({...request,selectedIndex,sourceEndpointId:typedDependencyEndpointId(edge.from),
          generationEndpointId:typedDependencyEndpointId(edge.to)});
      }
      return "follow";
    }
    if (edge.moduleCompletion === "snapshot-reader") completionWaits.push(edge);
    return "skip";
  };
  let walk=walkTypedDependencyPrerequisites(graph,[...demandedSeeds],decide);
  // Selected generated templates join the same canonical stage graph. The
  // concrete iteration ordinal travels with the request; sibling templates
  // and other iterations are not roots of this projection.
  while(walk.status==="reached") {
    let changed=false;
    for(const request of generatedOccurrenceDemands) {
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
