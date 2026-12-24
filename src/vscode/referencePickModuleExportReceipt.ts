import { styleOriginValueSelector, effectiveDrawingModifierRuntimeById, stylePropertyDependencyId, referencesIn, geometryPropertiesIn, compileGeometrySetEffectiveAttributes, preservesGeometrySetSelections, getParameterDefinitions, getParameterValue, createDslSemanticOccurrenceIndex, dslSemanticIdentityKey, moduleExportPickReaders, typedDependencyTopologyChangedSources, typedDependencyEdgeIdentity, typedDependencyEndpointId, type DslReferencePickTarget, type TypedDependencyEdge, type TypedDependencyGraph, type TypedDependencyEndpoint, type RuntimeImpactSeeds } from "@nuinuicad/nui-language";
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
):(RuntimeImpactSeeds&{stageRoster?:true;stageOwners?:readonly string[];attributeOwners?:readonly string[];beforeOnlyEndpoints?:readonly TypedDependencyEndpoint[];afterOnlyEndpoints?:readonly TypedDependencyEndpoint[]})|null=>{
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
  const oldLineage=a.lineage.map(row=>row.documentId===before.moduleRuntimeContext?.rootDocumentId&&row.statementId===oldTarget.sourceAnchor.statementId&&row.relativeFrom>=logicalOffset?
    {...row,relativeFrom:row.relativeFrom+delta,relativeTo:row.relativeTo+delta}:row);
  if(!equalFinite(oldLineage,b.lineage)||a.publicBindings.size!==b.publicBindings.size||
    [...a.publicBindings].some(([key,row])=>!equalFinite(row.path,b.publicBindings.get(key)?.path)))return null;
  if(a.groupReaders.size!==b.groupReaders.size||!preservesGeometrySetSelections(before.sourceLexicalNamespace,after.sourceLexicalNamespace))return null;
  const groupOwners=new Set<string>();
  for(const [id,left] of a.groupReaders){
    const right=b.groupReaders.get(id);if(!right)return null;
    const affected=new Set([...left.selectedIds,...right.selectedIds]);
    if(!equalFinite(left.members.filter(member=>!affected.has(member.id)),right.members.filter(member=>!affected.has(member.id))))return null;
    for(const owner of affected)groupOwners.add(owner);
  }
  // The compiler's existing ordered Apply resolution owns effective layer
  // and style contributions. Recompute from the exact source selection on
  // each side and compare the actual model attributes of every drawable.
  const oldApply=compileGeometrySetEffectiveAttributes(before),newApply=compileGeometrySetEffectiveAttributes(after);
  if(oldApply.diagnostics.length||newApply.diagnostics.length)return null;
  const attributeOwners=new Set<string>();
  const attrs=(element:typeof before.document.elements[number])=>({
    ...(element.effectiveApplyLayer?{layer:element.effectiveApplyLayer}:{}),
    ...(element.orderedStyleContributions?{style:element.orderedStyleContributions}:{})
  });
  const afterElements=new Map(after.document.elements.map(row=>[row.id,row]));
  for(const element of before.document.elements){
    const current=afterElements.get(element.id);if(!current)return null;
    const old=attrs(element),next=attrs(current);
    if(!equalFinite(old,oldApply.attributes.get(element.id)??{})||!equalFinite(next,newApply.attributes.get(element.id)??{}))return null;
    if(equalFinite(old,next))continue;
    if(!groupOwners.has(element.id))return null;
    attributeOwners.add(element.id);
  }
  // Retain all Style declarations and sibling fields. Only the exact
  // typed materialized read at the indexed source Style field may change.
  if(a.styleReads.size!==b.styleReads.size)return null;
  const oldModifiers=before.document.modifiers??[],newModifiers=after.document.modifiers??[];
  if(oldModifiers.length!==newModifiers.length)return null;
  for(let i=0;i<oldModifiers.length;i++){
    const old=oldModifiers[i]!,next=newModifiers[i]!;
    if(old.sourceIdentity!==next.sourceIdentity)return null;
    let projected=old;
    for(const key of ["color","fill"] as const){
      const receiptKey=JSON.stringify([old.sourceIdentity,key]),left=a.styleReads.get(receiptKey),right=b.styleReads.get(receiptKey);
      if(!left&&!right)continue;
      if(!left||!right||left.styleIdentity!==right.styleIdentity||left.key!==right.key||
        left.target.kind!=="runtime"||right.target.kind!=="runtime")return null;
      const oldCell=old.paintReads?.[key],newCell=next.paintReads?.[key];
      if(oldCell?.read.kind!=="geometryProperty"||newCell?.read.kind!=="geometryProperty")return null;
      const retainedRead=(cell:typeof oldCell)=>Object.fromEntries(Object.entries(cell.read).filter(([key])=>
        key!=="elementId"&&key!=="targetSourceOrder"&&key!=="stagePath"));
      if(!equalFinite({...oldCell,read:retainedRead(oldCell)},{...newCell,read:retainedRead(newCell)}))return null;
      projected={...projected,paintReads:{...projected.paintReads,[key]:newCell}};
    }
    if(!equalFinite(projected,next))return null;
  }
  const placements=new Set(a.layoutOrigins.keys());
  if(placements.size!==b.layoutOrigins.size||[...placements].some(id=>!b.layoutOrigins.has(id)))return null;
  const layouts=before.document.layouts.map(layout=>({...layout,placements:layout.placements.map(placement=>{
    if(!placements.has(placement.id))return placement;
    return {...placement,origin:{kind:"point",pointId:b.layoutOrigins.get(placement.id)}};
  })}));
  if(!equalFinite(layouts,after.document.layouts)||!equalFinite(before.document.printOutputs,after.document.printOutputs)||
    !equalFinite(before.document.svgOutputs,after.document.svgOutputs))return null;
  const oldGraph=before.typedDependencyGraph,newGraph=after.typedDependencyGraph;
  if(!oldGraph||!newGraph)return null;
  const endpoints:NonNullable<RuntimeImpactSeeds["endpoints"]>[number][]=[];
  const stageOwners=new Set<string>(),recipes:string[]=[],stagePrefixes=new Map<string,Set<string>>();
  if(a.stageReaders.size!==b.stageReaders.size)return null;
  for(const [id,left] of a.stageReaders){
    const right=b.stageReaders.get(id);
    if(!right||!equalFinite([...left.ordinals].sort(),[...right.ordinals].sort()))return null;
    const {recipe:oldRecipe,plan:oldPlan,occurrence:oldOccurrence}=left.proof,
      {recipe:newRecipe,plan:newPlan,occurrence:newOccurrence}=right.proof;
    if(!equalFinite(oldOccurrence,newOccurrence)||oldRecipe.targets.length!==newRecipe.targets.length||
      !equalFinite({...oldRecipe,targets:newRecipe.targets,recipeOwnerPath:newRecipe.recipeOwnerPath},newRecipe)||
      !equalFinite(oldPlan.argumentDependencies,newPlan.argumentDependencies)||
      !equalFinite(oldPlan.scalarPrerequisites,newPlan.scalarPrerequisites)||
      !equalFinite(oldPlan.geometryValuePrerequisites,newPlan.geometryValuePrerequisites))return null;
    for(let i=0;i<oldRecipe.targets.length;i++){
      const old=oldRecipe.targets[i]!,next=newRecipe.targets[i]!;
      if(!left.ordinals.has(i)){if(!equalFinite(old,next))return null;continue;}
      if(!equalFinite({...old,ownerId:next.ownerId},next))return null;
      if(old.ownerId===next.ownerId)continue;
      for(const owner of [old.ownerId,next.ownerId]){
        stageOwners.add(owner);const names=stagePrefixes.get(owner)??new Set<string>();
        if(!oldRecipe.stageName)return null;
        names.add(oldRecipe.stageName);stagePrefixes.set(owner,names);
      }
    }
    if(!equalFinite(oldRecipe,newRecipe))recipes.push(id);
  }
  const oldRecipes=before.runtimeTransformationRecipes??before.transformationRecipes??[],
    newRecipes=after.runtimeTransformationRecipes??after.transformationRecipes??[];
  if(!equalFinite(oldRecipes.map(row=>b.stageReaders.get(row.id)?.proof.recipe??row),newRecipes)||
     !equalFinite(oldGraph.transformationPlans.map(row=>b.stageReaders.get(row.recipeId)?.proof.plan??row),newGraph.transformationPlans))return null;
  const endpointFor=(graph:TypedDependencyGraph,id:string):TypedDependencyEndpoint|undefined=>
    graph.directByEndpointId.get(id)?.[0]?.from??graph.reverseByEndpointId.get(id)?.[0]?.to;
  const isOwnedStage=(endpoint:TypedDependencyEndpoint|undefined)=>endpoint?.kind==="geometry-stage"&&
    endpoint.occurrenceIndex===undefined&&stageOwners.has(endpoint.ownerId)&&
    (endpoint.stagePath.length===1&&endpoint.stagePath[0]==="final"||
      stagePrefixes.get(endpoint.ownerId)?.has(endpoint.stagePath[0]!));
  // Seed final-stage readers, not the target's base declaration. The recipe
  // itself owns newly added/removed named stage outputs.
  for(const owner of stageOwners){
    const finals=[...new Set([...oldGraph.directByEndpointId.keys(),...oldGraph.reverseByEndpointId.keys()])]
      .map(id=>endpointFor(oldGraph,id)).filter((row):row is Extract<TypedDependencyEndpoint,{kind:"geometry-stage"}>=>
        row?.kind==="geometry-stage"&&row.ownerId===owner&&row.stagePath.length===1&&row.stagePath[0]==="final"&&row.occurrenceIndex===undefined);
    if(finals.length!==1)return null;
    const next=endpointFor(newGraph,typedDependencyEndpointId(finals[0]!));
    if(!next||next.kind!=="geometry-stage"||next.ownerId!==owner)return null;
    endpoints.push(finals[0]!);
  }
  const beforeOnlyEndpoints:TypedDependencyEndpoint[]=[],afterOnlyEndpoints:TypedDependencyEndpoint[]=[];
  const styleChanges=new Set<string>();
  const previousStyle=effectiveDrawingModifierRuntimeById(before.document.elements,oldModifiers);
  const currentStyle=effectiveDrawingModifierRuntimeById(after.document.elements,newModifiers);
  const cellFor=(runtime:ReturnType<typeof previousStyle.get>,key:"color"|"fill")=>({
    cell:runtime?.paintReads[key],winner:runtime?.resolution[key].winner,
    previous:key==="color"?runtime?.previousColorPaints:undefined
  });
  // An Apply reader can move the exact winning paint cell to/from a
  // selected drawable. Derive the changed field from the compiler cascade.
  // The actual outgoing edges must belong to typed reads of that cell.
  const paintEdgesMatch=(graph:TypedDependencyGraph,endpoint:TypedDependencyEndpoint,id:string,key:"color"|"fill",runtime:typeof previousStyle)=>{
    const cell=cellFor(runtime.get(id),key);
    const expressions=[cell.cell?.read,...cell.previous?.map(row=>row.cell.read)??[]].filter(row=>row!==undefined);
    const refs=expressions.flatMap(row=>referencesIn(row)),properties=expressions.flatMap(row=>geometryPropertiesIn(row));
    return (graph.directByEndpointId.get(typedDependencyEndpointId(endpoint))??[]).every(edge=>{
      const spanMatches=(span:{start:number;end:number})=>!edge.span||equalFinite(span,edge.span);
      if(edge.to.kind==="binding")return refs.some(row=>row.bindingId===edge.to.id&&spanMatches(row.span));
      if(edge.to.kind==="geometry-stage"){
        const to=edge.to;
        return properties.some(row=>row.elementId===to.ownerId&&equalFinite(row.stagePath??["final"],to.stagePath)&&spanMatches(row.span));
      }
      if(edge.to.kind==="style-property"){
        const to=edge.to;
        return properties.some(row=>{
          const property=styleOriginValueSelector(row.property)??row.property;
          return row.elementId===to.ownerId&&(property==="style.color"||property==="style.fill")&&
            to.id===stylePropertyDependencyId(to.ownerId,property==="style.color"?"color":"fill")&&spanMatches(row.span);
        });
      }
      return false;
    });
  };
  for(const owner of attributeOwners)for(const key of ["color","fill"] as const){
    const previous=cellFor(previousStyle.get(owner),key),current=cellFor(currentStyle.get(owner),key);
    if(equalFinite(previous,current)||!previous.cell&&!current.cell)continue;
    const id="style-property:"+stylePropertyDependencyId(owner,key);
    const left=endpointFor(oldGraph,id),right=endpointFor(newGraph,id);
    if(left&&(left.kind!=="style-property"||left.ownerId!==owner||!previous.cell||!paintEdgesMatch(oldGraph,left,owner,key,previousStyle)))return null;
    if(right&&(right.kind!=="style-property"||right.ownerId!==owner||!current.cell||!paintEdgesMatch(newGraph,right,owner,key,currentStyle)))return null;
    if(!left&&!right)continue;
    styleChanges.add(id);
    if(left&&right)endpoints.push(left);
    else if(left)beforeOnlyEndpoints.push(left);
    else if(right)afterOnlyEndpoints.push(right);
  }
  for(const id of typedDependencyTopologyChangedSources(oldGraph,newGraph)){
    if(styleChanges.has(id))continue;
    if(recipes.some(recipe=>"transformation-recipe:recipe:"+recipe===id))continue;
    const oldStage=endpointFor(oldGraph,id),newStage=endpointFor(newGraph,id);
    if((!oldStage||isOwnedStage(oldStage))&&(!newStage||isOwnedStage(newStage))&&(oldStage||newStage))continue;
    const previousEdges=oldGraph.directByEndpointId.get(id)??[],currentEdges=newGraph.directByEndpointId.get(id)??[];
    const retainedPaintEdges=(rows:readonly TypedDependencyEdge[],other:readonly TypedDependencyEdge[])=>{
      const keys=new Set(other.map(edgeKey));
      return rows.filter(edge=>!keys.has(edgeKey(edge))).every(edge=>edge.to.kind==="style-property"&&styleChanges.has(typedDependencyEndpointId(edge.to))&&
        other.some(stage=>stage.to.kind==="geometry-stage"&&stage.to.ownerId===(edge.to as Extract<TypedDependencyEndpoint,{kind:"style-property"}>).ownerId&&
          equalFinite(stage.span,edge.span)&&stage.kind===edge.kind&&stage.requiredness===edge.requiredness));
    };
    if(retainedPaintEdges(previousEdges,currentEdges)&&retainedPaintEdges(currentEdges,previousEdges)&&oldStage&&newStage){
      endpoints.push(oldStage);continue;
    }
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
  // Ordinary point anchors and direct line IDs are stored on the canonical
  // element itself; the immutable-input map is intentionally sparse. Check
  // the same authored field ordinal against that representation as well.
  const storedLeafMatches=(value:unknown,target:unknown)=>{
    if(!target||typeof target!=="object")return false;
    const t=target as Record<string,unknown>;
    if(t.kind==="drawable"&&typeof value==="string")return value===t.elementId&&!t.pointKey&&!t.stagePath;
    if(!value||typeof value!=="object")return false;
    const a=value as Record<string,unknown>;
    if(a.mode==="reference")return t.kind==="drawable"&&t.elementId===a.pointId&&!t.pointKey&&equalFinite(t.stagePath,a.stagePath);
    if(a.mode==="derived")return t.kind==="drawable"&&t.elementId===a.elementId&&t.pointKey===a.pointKey&&equalFinite(t.stagePath,a.stagePath);
    if(a.mode==="geometryValue")return t.kind==="geometryValue"&&equalFinite(t.occurrence,a.occurrence)&&t.pointKey===a.pointKey&&equalFinite(t.stagePath,a.stagePath);
    if(a.mode==="coordinate")return t.kind==="coordinate"&&equalFinite(t.anchor,a);
    if(typeof a.lineId==="string")return t.kind==="drawable"&&t.elementId===a.lineId&&t.pointKey===a.endpointKey&&!t.stagePath;
    return leafMatches(a,t);
  };
  const geometryKinds=new Set(["reference","lineReference","lineReferenceList","pointReferenceList","lineEndpointReference"]);
  const nextElements=new Map(after.document.elements.map(element=>[element.id,element]));
  if(nextElements.size!==before.document.elements.length)return null;
  for(const oldElement of before.document.elements){
    const nextElement=nextElements.get(oldElement.id);if(!nextElement||oldElement.type!==nextElement.type)return null;
    const keys=new Set([...getParameterDefinitions(oldElement),...getParameterDefinitions(nextElement)]
      .filter(row=>geometryKinds.has(row.kind)).map(row=>row.key));
    for(const key of keys){
      const old=getParameterValue(oldElement,key),next=getParameterValue(nextElement,key);
      if(equalFinite(old,next))continue;
      if(oldInputs.get(oldElement.id)?.has(key)&&newInputs.get(oldElement.id)?.has(key)&&
        !equalFinite(oldInputs.get(oldElement.id)?.get(key),newInputs.get(oldElement.id)?.get(key)))continue;
      const left=a.receivers.get("element:"+oldElement.id),right=b.receivers.get("element:"+oldElement.id);
      if(!left||!right)return null;
      const oldLeaves=Array.isArray(old)?old:[old],newLeaves=Array.isArray(next)?next:[next];
      if(oldLeaves.length!==newLeaves.length)return null;
      for(let n=0;n<oldLeaves.length;n++){
        if(equalFinite(oldLeaves[n],newLeaves[n]))continue;
        const reads=[...left.reads.values()].filter(row=>row.field===key&&row.fieldIndex===n);
        if(reads.length!==1)return null;
        const oldRead=reads[0]!,newRead=right.reads.get(oldRead.key);
        if(!newRead||!storedLeafMatches(oldLeaves[n],oldRead.target)||!storedLeafMatches(newLeaves[n],newRead.target))return null;
      }
      add(left.endpoint);
    }
  }
  return {endpoints:endpoints.sort((a,b)=>typedDependencyEndpointId(a).localeCompare(typedDependencyEndpointId(b))),
    ...(beforeOnlyEndpoints.length?{beforeOnlyEndpoints:beforeOnlyEndpoints.sort((a,b)=>typedDependencyEndpointId(a).localeCompare(typedDependencyEndpointId(b)))}:{}),
    ...(afterOnlyEndpoints.length?{afterOnlyEndpoints:afterOnlyEndpoints.sort((a,b)=>typedDependencyEndpointId(a).localeCompare(typedDependencyEndpointId(b)))}:{}),
    ...(attributeOwners.size?{attributeOwners:[...attributeOwners].sort()}:{}),
    ...(recipes.length?{recipes:recipes.sort(),stageRoster:true as const,stageOwners:[...stageOwners].sort()}:{} )};
};
