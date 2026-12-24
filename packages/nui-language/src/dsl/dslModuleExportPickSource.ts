import type { CompiledDslDocument } from "./dslDocument";
import type { DslReferencePickTarget } from "./dslReferencePickQuery";
import { publicSlotTarget } from "./moduleSemanticEditor";
import { createDslSemanticOccurrenceIndex, dslSemanticOccurrenceSet, dslSemanticIdentityKey, type DslSemanticIdentity } from "./dslSemanticOccurrenceIndex";
import { authoredLogicalStatementIndexForRange, sourceOwnerForRuntimeElementId } from "./sourceOwnership";
import { exactPhysicalSpan } from "./dslDiagnosticSpan";
import { staticModuleOccurrencesFor } from "./referencePickExampleOccurrenceScope";
import { moduleScalarBindingIdFor, moduleParameterScalarBindingIdFor } from "../scalars/moduleScalarRuntime";
import { bindingIdForStableStatementId } from "../scalars/bindingCatalog";
import { geometryValueOccurrenceKey } from "../model/geometryValueOccurrence";
import { typedDependencyEndpointId, type TypedDependencyEndpoint } from "../scalars/typedDependencyGraph";
import type { LastGoodDslDocument } from "../document/canonicalDocument";
import type { ModuleGeometryReferenceSite, ModuleGeometrySourceTarget, ModuleGeometryPropertySourceTarget } from "./moduleSemanticTypes";

import type { RuntimeGeometryInputTarget, ModuleGeometryPropertyRuntimeTarget } from "./moduleGeometryRuntimeLowering";

/** Explicit Module geometry export operands have a distinct authored public
 * slot identity. The selected RHS declaration is not that slot's identity. */
export const completedModuleExportPickSource=(compiled:CompiledDslDocument,target:DslReferencePickTarget)=>{
  const anchor=target.sourceAnchor,statement=compiled.statements[anchor.statementIndex];
  if(!compiled.document||compiled.unassignedReferenceDraft||statement?.kind!=="moduleExportBlock"||
     target.role!=="geometry"||target.multiplicity!=="single"||target.numericProperty||
     compiled.statementMap?.statementIdByStatementIndex?.get(anchor.statementIndex)!==anchor.statementId)return null;
  const defs=compiled.moduleSemanticAnalysis?.definitions.filter(def=>def.bodyScopeId===anchor.scopeId)??[];
  if(defs.length!==1)return null;
  const definition=defs[0]!;
  const exported=definition.exports.filter(entry=>{
    const slot=entry.sourceSlot,range=slot?.targetPhysicalSpan?.segments[0];
    return entry.kind==="geometry"&&entry.interfaceType===target.expectedGeometryInterface&&slot&&!slot.shorthand&&
      !slot.directConstSpan&&!slot.optionalMarkerSpan&&slot.blockStatementId===anchor.statementId&&
      slot.blockStatementIndex===anchor.statementIndex&&slot.targetPhysicalSpan?.sourceRevision===anchor.sourceRevision&&
      slot.targetPhysicalSpan.segments.length===1&&range?.from===target.range.from&&range.to===target.range.to;
  });
  const entry=exported.length===1?exported[0]:undefined;
  if(entry?.kind!=="geometry"||!entry.sourceSlot)return null;
  return {definition,entry,slot:entry.sourceSlot,identity:publicSlotTarget(entry.sourceSlot,definition.statementId)};
};

type LoweredReader={
  key:string;
  target:RuntimeGeometryInputTarget|ModuleGeometryPropertyRuntimeTarget;
  field?:string;
  fieldIndex?:number;
};

/** Authored readers of a public slot are found by public identity, never by
 * the terminal geometry ID. Forwarding exports and local formal parameters
 * are additional identities in the same worklist. */
export const moduleExportPickReaders = (compiled:LastGoodDslDocument,target:DslReferencePickTarget) => {
  const selected=completedModuleExportPickSource(compiled,target),context=compiled.moduleRuntimeContext;
  if(!selected||!context?.valid||!compiled.moduleSemanticAnalysis||!compiled.typedDependencyGraph)return null;
  const source=context.graph.rootSource,analysis=compiled.moduleSemanticAnalysis;
  const index=createDslSemanticOccurrenceIndex(compiled);
  const initialPaths=staticModuleOccurrencesFor(context,{documentId:context.rootDocumentId,localIdentity:selected.definition.statementId}).map(row=>row.runtimeInstancePath);
  if(!initialPaths.length)return null;
  type Item={identity:DslSemanticIdentity;path:readonly string[]};
  const queue:Item[]=initialPaths.map(path=>({identity:{kind:"module",target:selected.identity},path}));
  const visited=new Set<string>();
  const receivers=new Map<string,{endpoint:TypedDependencyEndpoint; fields:Set<string>; spans:{start:number;end:number}[]; dependencies:Set<string>;reads:Map<string,LoweredReader>}>();
  const runtime=compiled.moduleGeometryRuntime;
  if(!runtime?.resolveInputTarget||!runtime.resolvePublishedGeometryInput)return null;
  const elements=new Map(compiled.document.elements.map(row=>[row.id,row]));
  const lower=(target:ModuleGeometrySourceTarget|ModuleGeometryPropertySourceTarget|null|undefined,path:readonly string[])=>{
    if(!target)return null;
    if(target.kind==="deferredModuleExportProperty"||target.kind==="parameterProperty")
      return runtime.resolvePropertyTarget(target,path,elements)??null;
    if(target.kind==="deferredModuleExport"||target.kind==="parameter")
      return runtime.resolveInputTarget!(target,path);
    return null;
  };
  const dependencyForTarget=(target:ReturnType<typeof lower>)=>{
    if(target?.kind==="runtime"||target?.kind==="drawable")return "element:"+target.elementId;
    if(target?.kind==="value"||target?.kind==="geometryValue")return "geometry-value:"+geometryValueOccurrenceKey(target.occurrence);
    return null;
  };
  const publicBindings=new Map<string,{path:readonly string[];input:RuntimeGeometryInputTarget}>();
  const lineage:{identity:string;statementId:string;relativeFrom:number;relativeTo:number;path:readonly string[]}[]=[];
  const add=(endpoint:TypedDependencyEndpoint,fields:readonly string[],spans:readonly {start:number;end:number}[],dependencies:readonly string[],reads:readonly LoweredReader[]=[])=>{
    const id=typedDependencyEndpointId(endpoint),old=receivers.get(id);
    const row=old??{endpoint,fields:new Set<string>(),spans:[],dependencies:new Set<string>(),reads:new Map<string,LoweredReader>()};
    fields.forEach(key=>row.fields.add(key));row.spans.push(...spans);dependencies.forEach(id=>row.dependencies.add(id));for(const read of reads)row.reads.set(read.key,read);receivers.set(id,row);
  };
  for(let i=0;i<queue.length;i++){
    const {identity,path:targetPath}=queue[i]!,key=dslSemanticIdentityKey(identity),visitKey=JSON.stringify([key,targetPath]);
    if(visited.has(visitKey))continue;visited.add(visitKey);
    if(identity.kind==="module"&&identity.target.kind==="moduleExportSlot"){
      const slot=identity.target;
      const definition=analysis.definitionsByStatementId.get(slot.moduleStatementId);
      const entry=definition?.exports.find(row=>row.kind==="geometry"&&row.sourceSlot?.entryIndex===slot.entryIndex&&row.sourceSlot.blockStatementId===slot.statementId);
      const occurrences=staticModuleOccurrencesFor(context,{documentId:context.rootDocumentId,localIdentity:slot.moduleStatementId})
        .filter(row=>JSON.stringify(row.runtimeInstancePath)===JSON.stringify(targetPath));
      const occurrence=occurrences.length===1?occurrences[0]:undefined;
      if(!entry||entry.kind!=="geometry"||!occurrence)return null;
      const owner=context.documentsById.entries();
      const caller=[...owner].find(([documentId])=>documentId===occurrence.instanceDocumentId)?.[1];
      const instance=caller?.moduleSemanticAnalysis.instancesByStatementId.get(occurrence.instanceId);
      if(!instance?.identity||instance.identity.documentId!==occurrence.instanceDocumentId)return null;
      const binding=runtime.resolvePublishedGeometryInput({instanceStatementId:occurrence.instanceId,
        instanceIdentity:instance.identity,exportName:entry.name},targetPath.slice(0,-1));
      if(!binding||binding.exported.sourceSlot?.blockStatementId!==slot.statementId||
        binding.exported.sourceSlot.entryIndex!==slot.entryIndex||binding.exported.ownerModuleDefinitionStatementId!==slot.moduleStatementId||
        JSON.stringify(binding.instancePath)!==JSON.stringify(targetPath))return null;
      publicBindings.set(visitKey,{path:targetPath,input:binding.input});
    }
    const set=dslSemanticOccurrenceSet(index,identity);
    if(set.status!=="ready")return null;
    for(const occurrence of set.occurrences){
      if(occurrence.kind!=="reference")continue;
      const statementIndex=authoredLogicalStatementIndexForRange(source,compiled,occurrence);
      const statement=statementIndex===null?undefined:compiled.statements[statementIndex];
      const statementId=statementIndex===null?undefined:compiled.statementMap.statementIdByStatementIndex?.get(statementIndex);
      if(!statement||statementIndex===null||!statementId)return null;
      lineage.push({identity:key,statementId,relativeFrom:occurrence.from-statement.documentRange.from,relativeTo:occurrence.to-statement.documentRange.from,path:targetPath});
      const contains=(span:{start:number;end:number})=>{
        const physical=exactPhysicalSpan(compiled.spans,statement,span);
        return physical?.segments.some(segment=>segment.from<=occurrence.from&&segment.to>=occurrence.to)??false;
      };
      const def=analysis.definitions.find(d=>d.bodyStatementIds.includes(statementId));
      const body=def?.bodyStatements.find(item=>item.statementId===statementId);
      const geometrySites:readonly ModuleGeometryReferenceSite[]=body?.geometryReferences??analysis.rootGeometryReferencesByStatementId.get(statementId)??[];
      const matched=geometrySites.filter(site=>!site.runtimeOnly&&contains(site.span));
      const scalarSites=body?.scalarExpressions??[analysis.rootScalarExpressionsByStatementId.get(statementId)].filter(site=>site!==undefined);
      const scalarReads=scalarSites.flatMap(site=>[
        ...site.expression.geometryProperties.filter(property=>contains(property.span)).map(property=>({target:property.target,span:property.span,field:site.parameterKey})),
        ...site.expression.geometryBuiltinArguments.filter(argument=>contains(argument.span)).map(argument=>({target:argument.reference.target,span:argument.span,field:site.parameterKey}))
      ]);
      const instance=statement.kind==="moduleInstance"?analysis.instancesByStatementId.get(statementId):undefined;
      const slots=instance?.parameterBindings.filter(binding=>binding.argumentSpan&&contains(binding.argumentSpan))??[];
      // Argument labels are occurrences for rename/navigation, but not reads
      // of the parameter's runtime value. Exclude exactly the label belonging
      // to this checked callee and formal slot.
      if(identity.kind==="module"&&identity.target.kind==="moduleParameter"&&statement.kind==="moduleInstance"&&
        instance?.callee?.definitionIdentity?.documentId===context.rootDocumentId&&
        instance.callee.definitionIdentity.localIdentity===identity.target.slot.definitionStatementId){
        const parameterIndex=identity.target.slot.parameterIndex;
        const formal=instance.parameterBindings.find(binding=>binding.parameterIndex===parameterIndex);
        const authored=formal?.argumentIndex===null||formal?.argumentIndex===undefined?undefined:statement.arguments[formal.argumentIndex];
        if(authored?.labelSpan&&contains(authored.labelSpan))continue;
      }
      const forwards=statement.kind==="moduleExportBlock"?analysis.definitions.flatMap(d=>d.exports.flatMap(entry=>entry.kind==="geometry"&&entry.sourceSlot?.blockStatementId===statementId&&contains(entry.sourceSlot.targetSpan)?
          [{definition:d,entry}]:[])):[];
      const targets=[...matched.map(site=>site.reference.target),...scalarReads.map(site=>site.target),
        ...slots.flatMap(slot=>slot.value?.kind==="geometry"?[slot.value.reference.target]:slot.value?.kind==="scalar"?
          [...slot.value.expression.geometryProperties.filter(property=>contains(property.span)).map(property=>property.target),
          ...slot.value.expression.geometryBuiltinArguments.filter(argument=>contains(argument.span)).map(argument=>argument.reference.target)]:[]),
        ...forwards.map(row=>row.entry.backingTarget)];
      const pathKey=(path:readonly string[])=>JSON.stringify(path);
      const matchesTargetPath=(path:readonly string[])=>targets.some(sourceTarget=>{
        if(sourceTarget?.kind==="deferredModuleExport"||sourceTarget?.kind==="deferredModuleExportProperty"){
          const receiver=analysis.instancesByStatementId.get(sourceTarget.instanceStatementId);
          return !!receiver&&pathKey(context.runtimePathForInstance(path,receiver))===pathKey(targetPath);
        }
        if(sourceTarget?.kind==="parameter"||sourceTarget?.kind==="parameterProperty")return pathKey(path)===pathKey(targetPath);
        return false;
      });
      if(!targets.length)return null;
      const scope=forwards[0]?.definition??def;
      const paths=(scope?staticModuleOccurrencesFor(context,{documentId:context.rootDocumentId,localIdentity:scope.statementId}).map(row=>row.runtimeInstancePath):[[]]).filter(matchesTargetPath);
      if(statement.kind==="moduleExportBlock"){
        if(forwards.length!==1||!forwards[0]!.entry.sourceSlot)return null;
        const {definition,entry}=forwards[0]!;
        for(const path of paths)queue.push({identity:{kind:"module",target:publicSlotTarget(entry.sourceSlot!,definition.statementId)},path});
        continue;
      }
      if(statement.kind==="moduleInstance"){
        const callee=instance?.callee?.definitionIdentity;
        if(!instance||!callee||slots.length!==1)return null;
        const slot=slots[0]!;
        if(slot.value?.kind==="geometry"){
          if(callee.documentId!==context.rootDocumentId)return null;
          for(const path of paths)queue.push({identity:{kind:"module",target:{kind:"moduleParameter",slot:{definitionStatementId:callee.localIdentity,parameterIndex:slot.parameterIndex}}},path:context.runtimePathForInstance(path,instance)});
          continue;
        }
        if(slot.value?.kind!=="scalar")return null;
        for(const path of paths){
          const dependencies=targets.map(target=>dependencyForTarget(lower(target,path)));if(dependencies.some(id=>id===null))return null;
          const id=moduleParameterScalarBindingIdFor(context.runtimePathForInstance(path,instance),callee.localIdentity,String(slot.parameterIndex));
          const scalarEndpoint=compiled.typedDependencyGraph.directByEndpointId.get("binding:"+id)?.[0]?.from;
          if(scalarEndpoint)add(scalarEndpoint,[],[slot.argumentSpan!],dependencies as string[]);
          for(const version of compiled.bindingVersions?.versionIdsByBindingId.get(id)??[]){
            const endpoint=compiled.typedDependencyGraph.directByEndpointId.get("version:"+version)?.[0]?.from;
            if(endpoint)add(endpoint,[],[slot.argumentSpan!],dependencies as string[]);
          }
        }
        continue;
      }
      const fields=[...matched.flatMap(site=>site.parameterKey?[site.parameterKey]:[]),...scalarReads.flatMap(site=>site.field?[site.field]:[])];
      const spans=[...matched.map(site=>site.span),...scalarReads.map(site=>site.span)];
      for(const path of paths){
        const dependencies=targets.map(target=>dependencyForTarget(lower(target,path)));if(dependencies.some(id=>id===null))return null;
        const reads:LoweredReader[]=[];
        for(const site of matched){
          const target=lower(site.reference.target,path);if(!target)return null;
          const field=site.parameterKey??undefined;
          const fieldIndex=field===undefined?undefined:geometrySites.filter(row=>row.parameterKey===field&&!row.runtimeOnly)
            .sort((a,b)=>a.span.start-b.span.start).indexOf(site);
          if(fieldIndex!==undefined&&fieldIndex<0)return null;
          reads.push({key:JSON.stringify([site.span.start,site.span.end,field]),target,field,fieldIndex});
        }
        for(const site of scalarReads){
          const target=lower(site.target,path);if(!target)return null;
          reads.push({key:JSON.stringify([site.span.start,site.span.end,site.field]),target});
        }
        const samePath=(other:readonly string[])=>JSON.stringify(path)===JSON.stringify(other);
        for(const element of compiled.document.elements){
          const owner=sourceOwnerForRuntimeElementId(compiled,element.id);
          if(owner?.sourceStatementId!==statementId||(owner.sourceDocumentId&&owner.sourceDocumentId!==context.rootDocumentId)||!samePath(owner.origin?.runtimeInstancePath??[]))continue;
          const endpoint=compiled.typedDependencyGraph.directByEndpointId.get("element:"+element.id)?.[0]?.from;
          if(endpoint)add(endpoint,fields,spans,dependencies as string[],reads);
        }
        for(const value of compiled.geometryValueProgram??[]){
          if(value.sourceStatementId!==statementId||!samePath(value.occurrence.instancePath))continue;
          const endpoint=compiled.typedDependencyGraph.directByEndpointId.get("geometry-value:"+geometryValueOccurrenceKey(value.occurrence))?.[0]?.from;
          if(endpoint)add(endpoint,fields,spans,dependencies as string[],reads);
        }
        const binding=def?moduleScalarBindingIdFor(path,def.statementId,statementId):bindingIdForStableStatementId(statementId);
        const scalarEndpoint=compiled.typedDependencyGraph.directByEndpointId.get("binding:"+binding)?.[0]?.from;
        if(scalarEndpoint)add(scalarEndpoint,fields,spans,dependencies as string[],reads);
        for(const version of compiled.bindingVersions?.versionIdsByBindingId.get(binding)??[]){
          const endpoint=compiled.typedDependencyGraph.directByEndpointId.get("version:"+version)?.[0]?.from;
          if(endpoint)add(endpoint,fields,spans,dependencies as string[],reads);
        }
        for(const recipe of compiled.runtimeTransformationRecipes??compiled.transformationRecipes??[]){
          if(recipe.sourceStatementId!==statementId||!samePath(recipe.runtimeInstancePath??[]))continue;
          const endpoint=compiled.typedDependencyGraph.directByEndpointId.get("transformation-recipe:recipe:"+recipe.id)?.[0]?.from;
          if(endpoint)add(endpoint,fields,spans,dependencies as string[],reads);
        }
      }
    }
  }
  return {selected,receivers,lineage,publicBindings};
};
