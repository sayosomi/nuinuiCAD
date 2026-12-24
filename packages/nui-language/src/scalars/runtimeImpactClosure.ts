import type { ScalarEvaluation, ScalarExpressionType } from "./types";
import {
  typedDependencyEndpointId,typedDependencyEdgeIdentity,walkTypedDependencyDependents,typedDependencyControllerCandidates,
  type TypedDependencyGraph,type TypedDependencyEndpoint,type TypedDependencyBranchSelection
} from "./typedDependencyGraph";

export type RuntimeImpactSeeds = {
  bindings?:readonly string[];versions?:readonly string[];elements?:readonly string[];
  values?:readonly string[];recipes?:readonly string[];
  /** Exact compiler-owned changed dependency sources, not native result ids. */
  endpoints?:readonly TypedDependencyEndpoint[];
};
export type RuntimeImpactClosure = {
  bindings:Set<string>;versions:Set<string>;elements:Set<string>;stages:Set<string>;
  values:Set<string>;recipes:Set<string>;moduleOccurrences:Set<string>;styleProperties:Set<string>;
  endpointIds:ReadonlySet<string>;
};
export type RuntimeImpactResult = {status:"impact";closure:RuntimeImpactClosure}|
  {status:"unproved-edge"|"unproved-recipe"|"unproved-endpoint"|"unproved-controller";endpointId:string};
const endpointFor=(graph:TypedDependencyGraph,id:string)=>graph.directByEndpointId.get(id)?.[0]?.from??
  graph.reverseByEndpointId.get(id)?.[0]?.to;

/** Compiler-owned affected runtime closure; eligibility for the operation's
 * postcondition, NOT blanket permission to change these rows. Dynamic
 * guards are allowed only when the caller supplies verified branch facts. */
export const typedRuntimeImpactClosure = (graph:TypedDependencyGraph,seeds:RuntimeImpactSeeds,
  branches:TypedDependencyBranchSelection=new Map()):RuntimeImpactResult=>{
  if(branches.size){
    const checked=checkRuntimeDependencyActivationSelections(graph,branches);
    if(checked.status!=="activation-census")return {status:"unproved-controller",endpointId:checked.controllerId};
  }
  const bindings=new Set(seeds.bindings),versions=new Set(seeds.versions),elements=new Set(seeds.elements);
  const stages=new Set<string>(),values=new Set(seeds.values),recipes=new Set(seeds.recipes);
  const moduleOccurrences=new Set<string>(),styleProperties=new Set<string>();
  const recipeCounts=new Map<string,number>();
  for(const plan of graph.transformationPlans)recipeCounts.set(plan.recipeId,(recipeCounts.get(plan.recipeId)??0)+1);
  const knownRecipe=(id:string)=>recipeCounts.get(id)===1;
  for(const id of recipes)if(!knownRecipe(id))return {status:"unproved-recipe",endpointId:id};
  const addEndpoint=(endpoint:TypedDependencyEndpoint):boolean=>{
    if(endpoint.kind==="binding")bindings.add(endpoint.id);
    else if(endpoint.kind==="version"){versions.add(endpoint.id);bindings.add(endpoint.bindingId);}
    else if(endpoint.kind==="element")elements.add(endpoint.id);
    else if(endpoint.kind==="geometry-stage"){elements.add(endpoint.ownerId);stages.add(endpoint.id);}
    else if(endpoint.kind==="geometry-value")values.add(endpoint.id);
    else if(endpoint.kind==="transformation-recipe"){
      if(!endpoint.id.startsWith("recipe:")||!knownRecipe(endpoint.id.slice(7)))return false;
      recipes.add(endpoint.id.slice(7));
    }else if(endpoint.kind==="module-occurrence")moduleOccurrences.add(endpoint.id);
    else if(endpoint.kind==="style-property")styleProperties.add(endpoint.id);
    else if(endpoint.kind==="missing")return false;
    return true;
  };
  for(const endpoint of seeds.endpoints??[]){
    const id=typedDependencyEndpointId(endpoint);
    const owned=endpointFor(graph,id);
    if(!owned||owned.kind!==endpoint.kind)return {status:"unproved-endpoint",endpointId:id};
    if(!addEndpoint(owned))return {status:"unproved-endpoint",endpointId:id};
  }
  // Classification records a stage's owner for the retention check; it
  // does not turn that stage into a new independent owner-wide seed.
  const initial=[...(seeds.bindings??[])].map(id=>`binding:${id}`).concat([...(seeds.versions??[])].map(id=>`version:${id}`),
    [...(seeds.elements??[])].map(id=>`element:${id}`),[...(seeds.values??[])].map(id=>`geometry-value:${id}`),
    [...(seeds.recipes??[])].map(id=>`transformation-recipe:recipe:${id}`),(seeds.endpoints??[]).map(typedDependencyEndpointId));
  const walk=walkTypedDependencyDependents(graph,initial,edge=>{
    if(edge.reason)return "reject";
    if(edge.requiredness!=="conditional")return "follow";
    const guards=edge.activation?.guards;
    if(!guards)return "reject";
    if(guards.some(guard=>guard.staticSelection==="unselected"||
      (guard.staticSelection===undefined&&branches.has(guard.controllerId)&&branches.get(guard.controllerId)!==guard.branch)))return "skip";
    return guards.every(guard=>guard.staticSelection==="selected"||
      (guard.staticSelection===undefined&&branches.get(guard.controllerId)===guard.branch))?"follow":"reject";
  });
  if(walk.status==="unproved-edge")return {status:"unproved-edge",endpointId:typedDependencyEndpointId(walk.edge.from)};
  for(const endpoint of walk.reached)if(!addEndpoint(endpoint))return {status:"unproved-endpoint",endpointId:typedDependencyEndpointId(endpoint)};
  return {status:"impact",closure:{bindings,versions,elements,stages,values,recipes,moduleOccurrences,styleProperties,endpointIds:walk.endpointIds}};
};

/** Topology comparison uses the exact same edge identity as graph
 * construction, plus requiredness/reason. It is not scalar AST equivalence:
 * command semantics and controller/evaluation traces still need evidence. */
const outgoing=(graph:TypedDependencyGraph,id:string)=>(graph.directByEndpointId.get(id)??[]).map(edge=>
  JSON.stringify([typedDependencyEdgeIdentity(edge),edge.requiredness??"required",edge.reason??null])).sort();
const sameStrings=(a:readonly string[],b:readonly string[])=>a.length===b.length&&a.every((key,index)=>key===b[index]);
export const typedDependencyTopologyChangedSources=(before:TypedDependencyGraph,after:TypedDependencyGraph):ReadonlySet<string>=>
  new Set([...new Set([...before.directByEndpointId.keys(),...after.directByEndpointId.keys()])].filter(id=>
    !sameStrings(outgoing(before,id),outgoing(after,id))));

export type ModuleTopologyImpactResult =
  | {status:"module-topology-impact";changedSources:ReadonlySet<string>;before:RuntimeImpactClosure;after:RuntimeImpactClosure}
  | {status:"unproved-module-membership"|"unexpected-dependency-change";endpointId?:string}
  | Exclude<RuntimeImpactResult,{status:"impact"}>;

/** Derive module-argument impact from the changed dependency sources in
 * both exact compiler graphs. Membership comes from compiler snapshot
 * closure; only sources actually re-bound become seeds, never the entire
 * call path or the old/new input drawable itself. */
export const proveModuleTopologyImpact=(before:TypedDependencyGraph,after:TypedDependencyGraph,instanceIds:readonly string[],
  beforeBranches?:TypedDependencyBranchSelection,afterBranches?:TypedDependencyBranchSelection):ModuleTopologyImpactResult=>{
  if(!instanceIds.length||new Set(instanceIds).size!==instanceIds.length)return {status:"unproved-module-membership"};
  const oldOwned=new Map<string,TypedDependencyEndpoint>(),newOwned=new Map<string,TypedDependencyEndpoint>();
  for(const id of instanceIds){
    const a=before.moduleOccurrenceOwnedEndpoints?.get(id),b=after.moduleOccurrenceOwnedEndpoints?.get(id);
    if(!a||!b)return {status:"unproved-module-membership",endpointId:id};
    const oldIds=a.map(typedDependencyEndpointId).sort(),newIds=b.map(typedDependencyEndpointId).sort();
    if(!sameStrings(oldIds,newIds))return {status:"unproved-module-membership",endpointId:id};
    for(const endpoint of a)oldOwned.set(typedDependencyEndpointId(endpoint),endpoint);
    for(const endpoint of b)newOwned.set(typedDependencyEndpointId(endpoint),endpoint);
  }
  const changedSources=typedDependencyTopologyChangedSources(before,after);
  const oldSeeds:TypedDependencyEndpoint[]=[],newSeeds:TypedDependencyEndpoint[]=[];
  for(const id of changedSources){
    const a=oldOwned.get(id),b=newOwned.get(id);
    if(!a||!b)return {status:"unexpected-dependency-change",endpointId:id};
    oldSeeds.push(a);newSeeds.push(b);
  }
  const a=typedRuntimeImpactClosure(before,{endpoints:oldSeeds},beforeBranches);
  if(a.status!=="impact")return a;
  const b=typedRuntimeImpactClosure(after,{endpoints:newSeeds},afterBranches);
  if(b.status!=="impact")return b;
  return {status:"module-topology-impact",changedSources,before:a.closure,after:b.closure};
};


/** Compiler branch-family and typed scalar domain are separate from the
 * sparse edges that happen to read a dependency. In particular an optional
 * boolean/choice's present value is not itself the match arm label. */
const controllerBranchDomain=(declared:readonly string[],type:ScalarExpressionType|null|undefined,kind:"scalar"|"geometry-value-coalesce"="scalar"):readonly string[]=>{
  if(declared.some(branch=>branch.startsWith("match:")))return type?.kind==="choice"?type.options.map(option=>`match:${option}`):
    type?.kind==="optional"?["match:some","match:none"]:[];
  if(kind==="geometry-value-coalesce"||declared.includes("right")||declared.includes("left"))return ["left","right"];
  if(declared.includes("then")||declared.includes("else"))return ["then","else"];
  return declared;
};
export const typedDependencyScalarControllerBranch=(evaluation:ScalarEvaluation,declared:readonly string[]):string|undefined=>{
  if(evaluation.status!=="ok")return undefined;
  const {type,value}=evaluation,domain=controllerBranchDomain(declared,type);
  const branch=domain.includes("right")?value.kind==="none"?"right":"left":
    type.kind==="optional"&&domain.includes("match:some")?value.kind==="none"?"match:none":"match:some":
    type.kind==="choice"&&value.kind==="choice"?`match:${value.value}`:
    type.kind==="boolean"&&value.kind==="boolean"?value.value?"then":"else":undefined;
  return branch&&domain.includes(branch)?branch:undefined;
};

/** Check the published reached controllers against the compiler's own
 * guarded dependency candidates. This checks admissibility, not the truth
 * of a supplied branch. A caller must obtain selections from its current
 * trusted native observation; missing controllers remain unproved. */
export const checkRuntimeDependencyActivationSelections=(
  graph:TypedDependencyGraph,selections:TypedDependencyBranchSelection
):{status:"activation-census";selections:TypedDependencyBranchSelection}|
  {status:"invalid-controller-selection";controllerId:string}=>{
  const candidates=new Map(typedDependencyControllerCandidates(graph,selections).map(candidate=>[candidate.controllerId,candidate]));
  for(const [controllerId,branch] of selections){
    const candidate=candidates.get(controllerId);
    if(!candidate)return {status:"invalid-controller-selection",controllerId};
    const allowed=controllerBranchDomain(candidate.branches,candidate.expression?.type,candidate.kind);
    if(!allowed.includes(branch))return {status:"invalid-controller-selection",controllerId};
  }
  return {status:"activation-census",selections:new Map(selections)};
};
