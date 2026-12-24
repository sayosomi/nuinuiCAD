import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { effectiveDrawingModifierRuntimeById, canonicalTransformationStageIdentity, proveModuleTopologyImpact, checkRuntimeDependencyActivationSelections, typedRuntimeImpactClosure, typedDependencyTopologyChangedSources, typedDependencyEndpointId, type TypedDependencyEndpoint, type RuntimeImpactSeeds, type RuntimeImpactClosure } from "@nuinuicad/nui-language";
import type { PreparedRustEvaluation } from "../geometry/rustEvaluationRunner";
import { verifySameRosterRuntimeRetention, verifyRuntimeRetention, type RuntimeRosterPlan } from "../geometry/runtimeTransition";
import { equalFinite } from "../geometry/runtimePublicationEquality";
import { currentVerifiedNativeRuntimeFrame, currentNativeRuntimeRosterPlan, type VerifiedNativeRuntimeFrame } from "./nativeRuntimeFrame";

export type TransitionFrame={compiled:LastGoodDslDocument;prepared:PreparedRustEvaluation;frame:VerifiedNativeRuntimeFrame};
export type NativeTransitionResult={status:"native-transition-proved"}|
  {status:"stale-or-unissued-frame"|"unproved-dependency-graph"|"unproved-activation"|"unproved-module-impact"|"unproved-parameter-occurrence"}|
  Exclude<ReturnType<typeof verifySameRosterRuntimeRetention>,{status:"unrelated-publications-retained"}>;

export const currentNativeTransition=(request:object,before:TransitionFrame,after:TransitionFrame)=>
  currentVerifiedNativeRuntimeFrame(before.frame,request,before.prepared)&&
  currentVerifiedNativeRuntimeFrame(after.frame,request,after.prepared);

type NativePairedSeedPlan=RuntimeImpactSeeds&{beforeOnlyEndpoints?:readonly TypedDependencyEndpoint[];afterOnlyEndpoints?:readonly TypedDependencyEndpoint[]};
type NativePairedImpact={status:"paired-impact";before:RuntimeImpactClosure;after:RuntimeImpactClosure}|
  {status:"stale-or-unissued-frame"|"unproved-dependency-graph"|"unproved-activation"};

/** One paired dependency/activation boundary for every operation-owned seed
 * plan. Both independent compiler graphs must reach the same exact owners. */
const nativePairedImpact=(request:object,before:TransitionFrame,after:TransitionFrame,
  seeds:NativePairedSeedPlan,independentSeeds:NativePairedSeedPlan):NativePairedImpact=>{
  if(!currentNativeTransition(request,before,after))return {status:"stale-or-unissued-frame"};
  if(!equalFinite(seeds,independentSeeds))return {status:"unproved-dependency-graph"};
  const old=before.frame.result,next=after.frame.result;
  if(old.errors.length||next.errors.length||old.geometryValueErrors?.length||next.geometryValueErrors?.length)
    return {status:"unproved-dependency-graph"};
  const closure=(compiled:LastGoodDslDocument,result:typeof old,seed:RuntimeImpactSeeds)=>{
    const graph=compiled.typedDependencyGraph;
    if(!graph)return null;
    const activation=checkRuntimeDependencyActivationSelections(graph,result.dependencyActivationSelections??new Map());
    if(activation.status!=="activation-census")return null;
    const impact=typedRuntimeImpactClosure(graph,seed,activation.selections);
    return impact.status==="impact"?impact.closure:null;
  };
  // A style-property reader may enter or leave the selected Combine/Apply
  // roster. Only exact side-specific paint endpoints are admissible here.
  const side=(plan:NativePairedSeedPlan,side:"before"|"after"):RuntimeImpactSeeds|null=>{
    const selected=side==="before"?plan.beforeOnlyEndpoints:plan.afterOnlyEndpoints;
    if(selected?.some(endpoint=>endpoint.kind!=="style-property"))return null;
    return {...plan,endpoints:[...plan.endpoints??[],...selected??[]]};
  };
  const oldSeeds=side(seeds,"before"),newSeeds=side(seeds,"after"),oldIndependentSeeds=side(independentSeeds,"before"),newIndependentSeeds=side(independentSeeds,"after");
  if(!oldSeeds||!newSeeds||!oldIndependentSeeds||!newIndependentSeeds)return {status:"unproved-dependency-graph"};
  const a=closure(before.compiled,old,oldSeeds),b=closure(after.compiled,next,newSeeds);
  const c=closure(before.frame.compiled,old,oldIndependentSeeds),d=closure(after.frame.compiled,next,newIndependentSeeds);
  if(!a||!b||!c||!d||!equalFinite(a,c)||!equalFinite(b,d))return {status:"unproved-dependency-graph"};
  return {status:"paired-impact",before:a,after:b};
};


/** A module argument reference replacement supplies only the exact selected
 * authored call identities. Derive changed value seeds and their readers
 * from the paired compiler graphs. The selected call's entire subtree is
 * NOT automatically allowed to change. */
export const proveNativeModuleArgumentTransition=(request:object,before:TransitionFrame,after:TransitionFrame,
  calls:readonly string[]):NativeTransitionResult=>{
  const current=()=>currentNativeTransition(request,before,after);
  if(!current())return {status:"stale-or-unissued-frame"};
  const oldGraph=before.compiled.typedDependencyGraph,newGraph=after.compiled.typedDependencyGraph;
  if(!oldGraph||!newGraph||!before.frame.compiled.typedDependencyGraph||!after.frame.compiled.typedDependencyGraph)
    return {status:"unproved-dependency-graph"};
  // Both original and independently rebuilt source inputs are verified by
  // the wire receipt. Also require their compiler graph topology here,
  // rather than taking impact seeds from claimed runtime rows.
  const a=before.frame.result,b=after.frame.result;
  const oldActivation=checkRuntimeDependencyActivationSelections(oldGraph,a.dependencyActivationSelections??new Map());
  const newActivation=checkRuntimeDependencyActivationSelections(newGraph,b.dependencyActivationSelections??new Map());
  if(oldActivation.status!=="activation-census"||newActivation.status!=="activation-census")return {status:"unproved-activation"};
  const impact=proveModuleTopologyImpact(oldGraph,newGraph,calls,oldActivation.selections,newActivation.selections);
  const independent=proveModuleTopologyImpact(before.frame.compiled.typedDependencyGraph,after.frame.compiled.typedDependencyGraph,calls,
    oldActivation.selections,newActivation.selections);
  if(impact.status!=="module-topology-impact"||independent.status!=="module-topology-impact"||!equalFinite(impact,independent))
    return {status:"unproved-module-impact"};
  // Parameter occurrence request keys are owned by the compiler, not by
  // names or native rows. Same-roster changes to a requested generated
  // parameter are permitted only when the selected call is the exact owner
  // and both independently prepared inputs describe the changed target.
  const oldRequests=new Map((before.prepared.input.moduleMaterialization?.parameterOccurrenceRequests??[]).map(row=>[row.bindingKey,row]));
  const newRequests=new Map((after.prepared.input.moduleMaterialization?.parameterOccurrenceRequests??[]).map(row=>[row.bindingKey,row]));
  if(oldRequests.size!==newRequests.size)return {status:"unproved-parameter-occurrence"};
  const parameterKeys=new Set<string>();
  for(const [key,row] of oldRequests){
    const next=newRequests.get(key);
    if(!next||row.instanceId!==next.instanceId)return {status:"unproved-parameter-occurrence"};
    if(!equalFinite(row,next)){
      if(!calls.includes(row.instanceId))return {status:"unproved-parameter-occurrence"};
      parameterKeys.add(key);
    }
  }
  const retained=verifySameRosterRuntimeRetention({compiled:before.compiled,prepared:before.prepared,result:a,closure:impact.before},
    {compiled:after.compiled,prepared:after.prepared,result:b,closure:impact.after},parameterKeys);
  if(retained.status!=="unrelated-publications-retained")return retained;
  return current()?{status:"native-transition-proved"}:{status:"stale-or-unissued-frame"};
};

/** For a strict representation-preserving source operation, no evaluated
 * publication is licensed to change. This is only the runtime part of its
 * operation-specific contract; the source planner still proves semantics. */
export const proveNativeRepresentationRetention=(request:object,before:TransitionFrame,after:TransitionFrame):NativeTransitionResult=>{
  const current=()=>currentNativeTransition(request,before,after);
  if(!current())return {status:"stale-or-unissued-frame"};
  const a=before.compiled.typedDependencyGraph,b=after.compiled.typedDependencyGraph;
  if(!a||!b)return {status:"unproved-dependency-graph"};
  const old=typedRuntimeImpactClosure(a,{}),next=typedRuntimeImpactClosure(b,{});
  if(old.status!=="impact"||next.status!=="impact")return {status:"unproved-dependency-graph"};
  const retained=verifySameRosterRuntimeRetention({compiled:before.compiled,prepared:before.prepared,result:before.frame.result,closure:old.closure},
    {compiled:after.compiled,prepared:after.prepared,result:after.frame.result,closure:next.closure});
  return retained.status!=="unrelated-publications-retained"?retained:current()?{status:"native-transition-proved"}:{status:"stale-or-unissued-frame"};
};

/** Generic paired seeded transition. The operation supplies independently
 * proved compiler-owned seeds on both independently built source pairs. */
export const proveNativeSeededTransition=(
  request:object,before:TransitionFrame,after:TransitionFrame,seeds:NativePairedSeedPlan,independentSeeds:NativePairedSeedPlan,stageRoster=false,attributeOwners?:readonly string[]
):NativeTransitionResult=>{
  let impact=nativePairedImpact(request,before,after,seeds,independentSeeds);
  if(impact.status!=="paired-impact")return impact;
  const a=before.compiled.typedDependencyGraph!,b=after.compiled.typedDependencyGraph!,
    c=before.frame.compiled.typedDependencyGraph!,d=after.frame.compiled.typedDependencyGraph!;
  const changed=typedDependencyTopologyChangedSources(a,b);
  if(!equalFinite(changed,typedDependencyTopologyChangedSources(c,d)))return {status:"unproved-dependency-graph"};
  if(stageRoster){
    // Retargeting a stage can rebind a later reader to the *preceding*
    // still-valid stage (and conversely). Seed that exact changed reader on
    // both graphs, never its earlier stage or its construction owner.
    const readers=(left:typeof a,right:typeof b,old:RuntimeImpactClosure,next:RuntimeImpactClosure)=>{
      const result:TypedDependencyEndpoint[]=[];
      const edgeIdentity=(edge:typeof left.edges[number])=>JSON.stringify([
        edge.kind,edge.requiredness??"required",edge.reason??null,edge.activation??null,typedDependencyEndpointId(edge.to)]);
      for(const id of changed){
        if(old.endpointIds.has(id)===next.endpointIds.has(id))continue;
        const x=left.directByEndpointId.get(id)??[],y=right.directByEndpointId.get(id)??[];
        if(!x.length||!y.length)continue;
        const owner=x[0]!.from;
        if(!["binding","version","element","geometry-value"].includes(owner.kind)||
          typedDependencyEndpointId(owner)!==typedDependencyEndpointId(y[0]!.from))continue;
        const removed=x.filter(edge=>!y.some(other=>edgeIdentity(edge)===edgeIdentity(other)));
        const added=y.filter(edge=>!x.some(other=>edgeIdentity(edge)===edgeIdentity(other)));
        if(!removed.length||removed.length!==added.length)continue;
        const used=new Set<number>();
        if(!removed.every(edge=>{
          if(edge.to.kind!=="geometry-stage"||edge.reason)return false;
          const target=edge.to;
          const matches=added.flatMap((candidate,index)=>candidate.to.kind==="geometry-stage"&&!candidate.reason&&!used.has(index)&&
            candidate.to.ownerId===target.ownerId&&candidate.to.occurrenceIndex===target.occurrenceIndex&&
            candidate.kind===edge.kind&&candidate.requiredness===edge.requiredness&&equalFinite(candidate.activation,edge.activation)&&
            (old.endpointIds.has(typedDependencyEndpointId(target))||next.endpointIds.has(typedDependencyEndpointId(candidate.to)))?[index]:[]);
          if(matches.length!==1)return false;
          used.add(matches[0]!);return true;
        }))continue;
        result.push(owner);
      }
      return result;
    };
    const first=readers(a,b,impact.before,impact.after),second=readers(c,d,impact.before,impact.after);
    if(!equalFinite(first,second))return {status:"unproved-dependency-graph"};
    if(first.length){
      impact=nativePairedImpact(request,before,after,{...seeds,endpoints:[...seeds.endpoints??[],...first]},
        {...independentSeeds,endpoints:[...independentSeeds.endpoints??[],...second]});
      if(impact.status!=="paired-impact")return impact;
    }
  }
  const oneSidedStyle=new Set([...seeds.beforeOnlyEndpoints??[],...seeds.afterOnlyEndpoints??[]].map(typedDependencyEndpointId));
  const reached=(id:string,graph:typeof a,closure:RuntimeImpactClosure)=>closure.endpointIds.has(id)||
    (stageRoster||oneSidedStyle.has(id))&&!graph.directByEndpointId.has(id)&&!graph.reverseByEndpointId.has(id);
  if([...changed].some(id=>!reached(id,a,impact.before)||!reached(id,b,impact.after)))
    return {status:"unproved-dependency-graph"};
  // A source-proved change of transformation targets can add/remove the
  // exact affected checkpoints, not unrelated fields or geometry owners.
  const paintFields=(graph:typeof a,closure:RuntimeImpactClosure)=>{
    const fields=new Map<string,Set<"color"|"fill">>();
    for(const id of closure.styleProperties){
      const source=graph.directByEndpointId.get("style-property:"+id)?.[0]?.from??graph.reverseByEndpointId.get("style-property:"+id)?.[0]?.to;
      if(source?.kind!=="style-property")return null;
      const field=source.property;
      const set=fields.get(source.ownerId)??new Set<"color"|"fill">();set.add(field);fields.set(source.ownerId,set);
    }
    return fields;
  };
  const beforePaint=paintFields(a,impact.before),afterPaint=paintFields(b,impact.after);
  if(!beforePaint||!afterPaint||!equalFinite(beforePaint,paintFields(c,impact.before))||!equalFinite(afterPaint,paintFields(d,impact.after)))
    return {status:"unproved-dependency-graph"};
  const dynamicFields=new Map<string,ReadonlySet<"color"|"fill">>();
  for(const id of new Set([...beforePaint.keys(),...afterPaint.keys()])){
    const old=beforePaint.get(id),next=afterPaint.get(id);
    const bothFields=new Set([...old??[]].filter(field=>next?.has(field)));
    if(bothFields.size)dynamicFields.set(id,bothFields);
  }
  const attributes=new Set(attributeOwners);
  if(attributes.size!==(attributeOwners?.length??0)||[...attributes].some(id=>
    !before.compiled.document.elements.some(row=>row.id===id)||!after.compiled.document.elements.some(row=>row.id===id)))
    return {status:"unproved-dependency-graph"};
  const attributeFields=new Map<string,ReadonlySet<string>>();
  if(attributeOwners){
    const oldRuntime=effectiveDrawingModifierRuntimeById(before.prepared.input.elements,before.prepared.input.drawingModifiers);
    const newRuntime=effectiveDrawingModifierRuntimeById(after.prepared.input.elements,after.prepared.input.drawingModifiers);
    for(const id of attributes){
      const old=oldRuntime.get(id),next=newRuntime.get(id);if(!old||!next)return {status:"unproved-dependency-graph"};
      const fields=new Set<string>();
      for(const field of ["visible","widthPx","lineType","color","fill","fillOpacity","background"] as const){
        if(!equalFinite(old.resolution[field],next.resolution[field])||
          !equalFinite((old.scalarSources as Record<string,unknown>)[field],(next.scalarSources as Record<string,unknown>)[field])||
          !equalFinite((old.paintReads as Record<string,unknown>)[field],(next.paintReads as Record<string,unknown>)[field])||
          field==="color"&&(!equalFinite(old.previousColorPaints,next.previousColorPaints)||!equalFinite(old.colorBaseWinner,next.colorBaseWinner)))fields.add(field);
      }
      attributeFields.set(id,fields);
    }
  }
  const roster:RuntimeRosterPlan|null=stageRoster||attributes.size||dynamicFields.size?currentNativeRuntimeRosterPlan(request,before.frame,before.prepared,after.frame,after.prepared):{};
  if(!roster)return {status:"stale-or-unissued-frame"};
  if(Object.entries(roster.fields??{}).some(([field,change])=>{
      if(field==="transformationStageGeometry")return !stageRoster;
      if(field==="effectiveDrawingModifierStrokes"||field==="effectiveDrawingModifierResolutions")
        return [...change.added,...change.removed].some(id=>!attributes.has(id)&&!dynamicFields.has(id));
      return true;
    })||roster.instanceBaseRows?.size)
    return {status:"unproved-dependency-graph"};
  let stageScope:Parameters<typeof verifyRuntimeRetention>[4]=attributeOwners||dynamicFields.size?{...(attributeOwners?{attributeOwners:attributes,attributeFields}:{}),styleFields:dynamicFields}:undefined;
  if(stageRoster){
    const old=canonicalTransformationStageIdentity(before.compiled),next=canonicalTransformationStageIdentity(after.compiled);
    const oldIndependent=canonicalTransformationStageIdentity(before.frame.compiled),nextIndependent=canonicalTransformationStageIdentity(after.frame.compiled);
    if(!old||!next||!oldIndependent||!nextIndependent||!equalFinite(old,oldIndependent)||!equalFinite(next,nextIndependent))
      return {status:"unproved-dependency-graph"};
    const constructionCaptures=new Set([...impact.before.elements].filter(id=>
      impact.before.endpointIds.has("element:"+id)&&impact.after.endpointIds.has("element:"+id)));
    stageScope={...stageScope,constructionCaptures,stageIdentity:{before:old,after:next,replaceAffected:true}};
  }
  const retained=verifyRuntimeRetention(
    {compiled:before.compiled,prepared:before.prepared,result:before.frame.result,closure:impact.before},
    {compiled:after.compiled,prepared:after.prepared,result:after.frame.result,closure:impact.after},new Set(),roster,stageScope);
  return retained.status!=="unrelated-publications-retained"?retained:
    currentNativeTransition(request,before,after)?{status:"native-transition-proved"}:{status:"stale-or-unissued-frame"};
};

/** The caller has already proved exact authored release ownership. Capture
 * roster delta independently from the already checked reference schedule,
 * then use the same complete native retention carrier. */
export const proveNativeDraftRetention=(request:object,before:TransitionFrame,after:TransitionFrame,
  mutationSeeds:readonly string[],independentSeeds:readonly string[]):NativeTransitionResult=>{
  const impact=nativePairedImpact(request,before,after,{elements:mutationSeeds},{elements:independentSeeds});
  if(impact.status!=="paired-impact")return impact;
  const roster:RuntimeRosterPlan|null=currentNativeRuntimeRosterPlan(request,before.frame,before.prepared,after.frame,after.prepared);
  if(!roster)return {status:"stale-or-unissued-frame"};
  const retained=verifyRuntimeRetention(
    {compiled:before.compiled,prepared:before.prepared,result:before.frame.result,closure:impact.before},
    {compiled:after.compiled,prepared:after.prepared,result:after.frame.result,closure:impact.after},new Set(),roster);
  return retained.status!=="unrelated-publications-retained"?retained:
    currentNativeTransition(request,before,after)?{status:"native-transition-proved"}:{status:"stale-or-unissued-frame"};
};


/** Release exactly one withheld transformation recipe. The old projection
 * cannot contain that recipe. The completed compiler's reverse dependency
 * graph is the authority for retained output changes on *both* sides; seeding
 * the base/owner would wrongly license earlier checkpoints and readers. */
export const proveNativeRecipeRelease=(request:object,before:TransitionFrame,after:TransitionFrame,
  recipeId:string,independentRecipeId:string):NativeTransitionResult=>{
  const current=()=>currentNativeTransition(request,before,after);
  if(!current())return {status:"stale-or-unissued-frame"};
  if(recipeId!==independentRecipeId)return {status:"unproved-dependency-graph"};
  const result=after.frame.result,old=before.frame.result;
  if(old.errors.length||result.errors.length||old.geometryValueErrors?.length||result.geometryValueErrors?.length)
    return {status:"unproved-dependency-graph"};
  const derive=(compiled:LastGoodDslDocument,frame:typeof result,seeds:RuntimeImpactSeeds)=>{
    const graph=compiled.typedDependencyGraph;
    if(!graph)return null;
    const active=checkRuntimeDependencyActivationSelections(graph,frame.dependencyActivationSelections??new Map());
    if(active.status!=="activation-census")return null;
    const impact=typedRuntimeImpactClosure(graph,seeds,active.selections);
    return impact.status==="impact"?impact.closure:null;
  };
  const oldGraphs=[before.compiled,before.frame.compiled];
  if(oldGraphs.some(doc=>doc.typedDependencyGraph?.transformationPlans.some(plan=>plan.recipeId===recipeId))||
    oldGraphs.some(doc=>!derive(doc,old,{})))return {status:"unproved-dependency-graph"};
  const affected=derive(after.compiled,result,{recipes:[recipeId]});
  const independent=derive(after.frame.compiled,result,{recipes:[independentRecipeId]});
  if(!affected||!independent||!equalFinite(affected,independent))return {status:"unproved-dependency-graph"};
  const roster=currentNativeRuntimeRosterPlan(request,before.frame,before.prepared,after.frame,after.prepared);
  if(!roster)return {status:"stale-or-unissued-frame"};
  // A checkpoint owner may have a new final row without a new construction
  // capture. Only reached element-construction endpoints can alter captures.
  const constructionCaptures=new Set([...affected.elements].filter(id=>affected.endpointIds.has("element:"+id)));
  const a=canonicalTransformationStageIdentity(before.compiled),b=canonicalTransformationStageIdentity(after.compiled);
  const c=canonicalTransformationStageIdentity(before.frame.compiled),d=canonicalTransformationStageIdentity(after.frame.compiled);
  if(!a||!b||!c||!d||!equalFinite(a,c)||!equalFinite(b,d))return {status:"unproved-dependency-graph"};
  const retained=verifyRuntimeRetention(
    {compiled:before.compiled,prepared:before.prepared,result:old,closure:affected},
    {compiled:after.compiled,prepared:after.prepared,result,closure:affected},new Set(),roster,{constructionCaptures,stageIdentity:{before:a,after:b}});
  return retained.status!=="unrelated-publications-retained"?retained:
    current()?{status:"native-transition-proved"}:{status:"stale-or-unissued-frame"};
};
