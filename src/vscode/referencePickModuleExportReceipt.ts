import { createDslSemanticOccurrenceIndex, dslSemanticIdentityKey, moduleExportPickReaders, typedDependencyTopologyChangedSources, typedDependencyEdgeIdentity, typedDependencyEndpointId, type DslReferencePickTarget, type TypedDependencyEdge, type RuntimeImpactSeeds } from "@nuinuicad/nui-language";
import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { equalFinite } from "../geometry/runtimePublicationEquality";

const dependencyId=(edge:TypedDependencyEdge)=>
  edge.to.kind==="geometry-stage"?"element:"+edge.to.ownerId:typedDependencyEndpointId(edge.to);
const edgeKey=(edge:TypedDependencyEdge)=>JSON.stringify([typedDependencyEdgeIdentity(edge),edge.requiredness??"required",edge.reason??null]);

/** An export operand is a single authored public-slot edit. All changed
 * runtime dependency sources must be exact readers of that slot (including
 * forwarded slots and formal parameters), and each removed/added edge must
 * refer to a lowered dependency of the exact physical reader. No selected
 * geometry is itself an impact seed. */
export const moduleExportPickTransitionSeeds=(
  before:LastGoodDslDocument,after:LastGoodDslDocument,oldTarget:DslReferencePickTarget,newTarget:DslReferencePickTarget
):RuntimeImpactSeeds|null=>{
  const a=moduleExportPickReaders(before,oldTarget),b=moduleExportPickReaders(after,newTarget);
  if(!a||!b||!equalFinite(a.selected.identity,b.selected.identity)||a.selected.entry.name!==b.selected.entry.name||
    a.selected.entry.interfaceType!==b.selected.entry.interfaceType)return null;
  const old=before.spans.sourceMap.source,next=after.spans.sourceMap.source;
  if(oldTarget.range.from!==newTarget.range.from||old.slice(0,oldTarget.range.from)!==next.slice(0,newTarget.range.from)||
    old.slice(oldTarget.range.to)!==next.slice(newTarget.range.to))return null;
  // Compare the complete authored identity reader set. An RHS length change
  // shifts later entries in the same logical export statement, not its ID.
  const logicalOffset=oldTarget.range.to-before.statements[oldTarget.sourceAnchor.statementIndex]!.documentRange.from;
  const delta=newTarget.range.to-oldTarget.range.to;
  const identities=(doc:LastGoodDslDocument,range:{from:number;to:number},shift:number)=>{
    const rows:string[]=[];
    for(const occurrence of createDslSemanticOccurrenceIndex(doc).occurrences){
      if(occurrence.from>=range.from&&occurrence.to<=range.to)continue;
      if(occurrence.from<range.to&&occurrence.to>range.from)return null;
      const offset=occurrence.from>=range.to?shift:0;
      rows.push(JSON.stringify([occurrence.from+offset,occurrence.to+offset,occurrence.kind,dslSemanticIdentityKey(occurrence.identity)]));
    }
    return rows.sort();
  };
  const oldIdentities=identities(before,oldTarget.range,delta),newIdentities=identities(after,newTarget.range,0);
  if(!oldIdentities||!newIdentities||!equalFinite(oldIdentities,newIdentities))return null;
  const oldLineage=a.lineage.map(row=>row.statementId===oldTarget.sourceAnchor.statementId&&row.relativeFrom>=logicalOffset?
    {...row,relativeFrom:row.relativeFrom+delta,relativeTo:row.relativeTo+delta}:row);
  if(!equalFinite(oldLineage,b.lineage)||a.publicBindings.size!==b.publicBindings.size||
    [...a.publicBindings].some(([key,row])=>!equalFinite(row.path,b.publicBindings.get(key)?.path)))return null;
  const oldGraph=before.typedDependencyGraph,newGraph=after.typedDependencyGraph;
  if(!oldGraph||!newGraph)return null;
  const endpoints:NonNullable<RuntimeImpactSeeds["endpoints"]>[number][]=[];
  for(const id of typedDependencyTopologyChangedSources(oldGraph,newGraph)){
    const left=a.receivers.get(id),right=b.receivers.get(id);
    if(!left||!right||!equalFinite(left.fields,right.fields))return null;
    const oldEdges=oldGraph.directByEndpointId.get(id)??[],newEdges=newGraph.directByEndpointId.get(id)??[];
    const changed=(rows:readonly TypedDependencyEdge[],retained:readonly TypedDependencyEdge[],reader:typeof left)=>{
      const keys=new Set(retained.map(edgeKey));
      return rows.filter(edge=>!keys.has(edgeKey(edge))).every(edge=>reader.dependencies.has(dependencyId(edge))&&
        (!edge.span||reader.spans.some(span=>span.start<=edge.span!.start&&span.end>=edge.span!.end)));
    };
    if(!changed(oldEdges,newEdges,left)||!changed(newEdges,oldEdges,right))return null;
    endpoints.push(left.endpoint);
  }
  const add=(endpoint:typeof endpoints[number])=>{
    if(!endpoints.some(row=>typedDependencyEndpointId(row)===typedDependencyEndpointId(endpoint)))endpoints.push(endpoint);
  };
  // A point key or stage can change without changing graph topology. The
  // exact lowered authored leaf, not the terminal owner ID, is the seed.
  for(const [id,left] of a.receivers){
    const right=b.receivers.get(id);
    if(!right||left.reads.size!==right.reads.size)return null;
    for(const [key,read] of left.reads){
      const next=right.reads.get(key);
      if(!next||read.field!==next.field||read.fieldIndex!==next.fieldIndex)return null;
      if(!equalFinite(read.target,next.target))add(left.endpoint);
    }
  }
  // Check actual per-parameter lowered input leaves against the exact
  // authored reader ordinal in that parameter. In particular, a matching
  // owner ID does not authorize a different endpoint or sibling array slot.
  const inputs=(compiled:LastGoodDslDocument)=>{
    const merged=new Map<string,ReadonlyMap<string,unknown>>(compiled.geometryInputTargetsByElementId);
    for(const [id,fields] of compiled.moduleGeometryRuntime?.geometryInputTargetSourcesByRuntimeElementId??[])
      merged.set(id,new Map([...(merged.get(id)??[]),...fields]));
    return merged;
  };
  const oldInputs=inputs(before),newInputs=inputs(after);
  if(oldInputs.size!==newInputs.size)return null;
  const leafMatches=(a:unknown,b:unknown)=>{
    if(!a||!b||typeof a!=="object"||typeof b!=="object")return false;
    const canonical=(value:object)=>Object.fromEntries(Object.entries(value).filter(([key])=>key!=="sourceText"));
    return equalFinite(canonical(a),canonical(b));
  };
  for(const [id,fields] of oldInputs){
    const nextFields=newInputs.get(id);
    if(!nextFields||fields.size!==nextFields.size)return null;
    for(const [key,value] of fields){
      if(!nextFields.has(key))return null;
      const next=nextFields.get(key);
      if(equalFinite(value,next))continue;
      const left=a.receivers.get("element:"+id),right=b.receivers.get("element:"+id);
      if(!left||!right)return null;
      const oldLeaves=Array.isArray(value)?value:[value],newLeaves=Array.isArray(next)?next:[next];
      if(oldLeaves.length!==newLeaves.length)return null;
      for(let n=0;n<oldLeaves.length;n++){
        if(equalFinite(oldLeaves[n],newLeaves[n]))continue;
        const reads=[...left.reads.values()].filter(row=>row.field===key&&row.fieldIndex===n);
        if(reads.length!==1)return null;
        const oldRead=reads[0]!,newRead=right.reads.get(oldRead.key);
        if(!newRead||!leafMatches(oldLeaves[n],oldRead.target)||!leafMatches(newLeaves[n],newRead.target))return null;
      }
      add(left.endpoint);
    }
  }
  return {endpoints:endpoints.sort((a,b)=>typedDependencyEndpointId(a).localeCompare(typedDependencyEndpointId(b)))};
};
