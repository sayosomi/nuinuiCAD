import type { CompiledDslDocument } from "./dslDocument";
import type { DslReferencePickTarget } from "./dslReferencePickQuery";
import { selectGeometrySetTemplates, geometrySetPublicDrawableExport } from "./geometrySetRuntimeSelection";
import { sourcePlacementFor } from "./dslSourceOutputProducts";
import { parseDslAuthoredGeometryOperandReference, parseDslAuthoredTransformationTarget } from "./dslReferenceTokens";
import { completedStageHeaderSourceForTarget, stageReferenceSlotsInStatement } from "./dslStageReferenceSource";
import { sourceStyleIdentity, resolveSourceLexicalPath } from "./sourceLexicalNamespaceIndex";
import { publicSlotTarget } from "./moduleSemanticEditor";
import { createDslSemanticOccurrenceIndex, savedModuleOccurrenceSourceView, semanticIdentityForModuleTarget, dslSemanticOccurrenceSet, dslSemanticIdentityKey, type DslSemanticIdentity } from "./dslSemanticOccurrenceIndex";
import { authoredLogicalStatementIndexForRange, sourceOwnerForRuntimeElementId } from "./sourceOwnership";
import { exactPhysicalSpan } from "./dslDiagnosticSpan";
import { staticModuleOccurrencesFor } from "./referencePickExampleOccurrenceScope";
import { moduleScalarBindingIdFor, moduleParameterScalarBindingIdFor } from "../scalars/moduleScalarRuntime";
import { bindingIdForStableStatementId } from "../scalars/bindingCatalog";
import { stylePaintIdentity } from "./dslModuleStyleParameterResolution";
import { styleOriginValueSelector } from "../model/drawingModifierInspection";
import { effectiveDrawingModifierRuntimeById } from "../model/elementActivity";
import { geometryValueOccurrenceKey } from "../model/geometryValueOccurrence";
import { stylePropertyDependencyId, typedDependencyEndpointId, type TypedDependencyEndpoint } from "../scalars/typedDependencyGraph";
import type { DocumentId } from "../document/multiDocumentPrimitives";
import type { LastGoodDslDocument } from "../document/canonicalDocument";
import { isInlineGeometryOperand, unwrapModuleGeometrySourceTarget, type ModuleGeometryReferenceSite, type ModuleGeometrySourceTarget, type ModuleGeometryPropertySourceTarget } from "./moduleSemanticTypes";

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

/** Exact public-slot authority shared by consumers and selected export
 * inspection. The materialized instance is a graph identity, not a display
 * name or the geometry id at the end of an alias. */
export const resolveExactModuleGeometryExportOccurrence=(
  compiled:Pick<CompiledDslDocument,"moduleRuntimeContext"|"moduleGeometryRuntime"|"moduleMaterialization"|"moduleSemanticAnalysis">,
  definitionDocumentId:DocumentId|undefined,
  slot:ReturnType<typeof publicSlotTarget>,
  targetPath:readonly string[],
  requireStatic=true
)=>{
  const context=compiled.moduleRuntimeContext,runtime=compiled.moduleGeometryRuntime;
  if(!runtime?.resolvePublishedGeometryInput||!targetPath.length||
    context&&(!context.valid||context.analysis.graph!==context.graph||!definitionDocumentId))return null;
  if(requireStatic&&(!context||!definitionDocumentId||
    staticModuleOccurrencesFor(context,{documentId:definitionDocumentId,localIdentity:slot.moduleStatementId})
      .filter(row=>JSON.stringify(row.runtimeInstancePath)===JSON.stringify(targetPath)).length!==1))return null;
  const defining=context&&definitionDocumentId?context.documentFor(definitionDocumentId)?.moduleSemanticAnalysis:compiled.moduleSemanticAnalysis;
  const definition=defining?.definitionsByStatementId.get(slot.moduleStatementId);
  const entries=definition?.exports.filter(row=>row.kind==="geometry"&&row.sourceSlot?.entryIndex===slot.entryIndex&&row.sourceSlot.blockStatementId===slot.statementId)??[];
  const entry=entries.length===1?entries[0]:undefined;
  const occurrences=compiled.moduleMaterialization?.executionStatements.filter(row=>row.type==="moduleInstance"&&
    row.origin?.moduleDefinitionStatementId===slot.moduleStatementId&&
    (!context||row.origin.moduleDefinitionIdentity?.documentId===definitionDocumentId&&row.origin.moduleDefinitionIdentity?.localIdentity===slot.moduleStatementId)&&
    JSON.stringify(row.origin.runtimeInstancePath??row.instancePath)===JSON.stringify(targetPath))??[];
  const occurrence=occurrences.length===1?occurrences[0]:undefined;
  const origin=occurrence?.origin;
  if(!entry||entry.kind!=="geometry"||!occurrence||!origin)return null;
  const instance=context
    ? origin.sourceIdentity&&context.instanceFor(origin.sourceIdentity)
    : compiled.moduleSemanticAnalysis?.instancesByStatementId.get(occurrence.sourceStatementId);
  if(!instance||instance.statementId!==occurrence.sourceStatementId||instance.statementIndex!==occurrence.sourceStatementIndex||
    instance.callee?.definitionStatementId!==slot.moduleStatementId||
    context&&(!instance.identity||instance.identity.documentId!==origin.sourceDocumentId||
      JSON.stringify(context.runtimePathForInstance(targetPath.slice(0,-1),instance))!==JSON.stringify(targetPath)))return null;
  const binding=runtime.resolvePublishedGeometryInput({instanceStatementId:instance.statementId,
    ...(context?{instanceIdentity:instance.identity}:{}),exportName:entry.name},targetPath.slice(0,-1));
  if(!binding||context&&binding.exported.ownerModuleDefinitionIdentity?.documentId!==definitionDocumentId||
    binding.exported.sourceSlot?.blockStatementId!==slot.statementId||binding.exported.sourceSlot.entryIndex!==slot.entryIndex||
    binding.exported.ownerModuleDefinitionStatementId!==slot.moduleStatementId||
    JSON.stringify(binding.instancePath)!==JSON.stringify(targetPath))return null;
  return {binding,occurrence};
};

type LoweredReader={
  key:string;
  target:RuntimeGeometryInputTarget|ModuleGeometryPropertyRuntimeTarget;
  field?:string;
  fieldIndex?:number;
};

/** Authored readers of a public slot are found by public identity, never by
 * the terminal geometry ID. Forwarding exports and document-qualified formal parameters
 * are additional identities in the same worklist. */
export const moduleExportPickReaders = (compiled:LastGoodDslDocument,target:DslReferencePickTarget) => {
  const selected=completedModuleExportPickSource(compiled,target),context=compiled.moduleRuntimeContext;
  if(!selected||!context?.valid||!compiled.moduleSemanticAnalysis||!compiled.typedDependencyGraph)return null;
  const rootView={compiled,source:context.graph.rootSource,index:createDslSemanticOccurrenceIndex(compiled)};
  const sourceViews=new Map<DocumentId,NonNullable<ReturnType<typeof savedModuleOccurrenceSourceView>>>([[context.rootDocumentId,rootView]]);
  const sourceViewFor=(documentId:DocumentId)=>{
    const existing=sourceViews.get(documentId);if(existing)return existing;
    const view=savedModuleOccurrenceSourceView(context,documentId);
    if(view)sourceViews.set(documentId,view);
    return view;
  };
  const initialPaths=staticModuleOccurrencesFor(context,{documentId:context.rootDocumentId,localIdentity:selected.definition.statementId}).map(row=>row.runtimeInstancePath);
  if(!initialPaths.length)return null;
  type Item={identity:DslSemanticIdentity;documentId:DocumentId;path:readonly string[];geometryValueId?:string};
  const queue:Item[]=initialPaths.map(path=>({identity:{kind:"module",target:selected.identity},documentId:context.rootDocumentId,path}));
  const visited=new Set<string>();
  const receivers=new Map<string,{endpoint:TypedDependencyEndpoint; fields:Set<string>; spans:{start:number;end:number}[]; dependencies:Set<string>;reads:Map<string,LoweredReader>}>();
  const runtime=compiled.moduleGeometryRuntime;
  if(!runtime?.resolveInputTarget||!runtime.resolvePublishedGeometryInput)return null;
  const elements=new Map(compiled.document.elements.map(row=>[row.id,row]));
  const lower=(target:ModuleGeometrySourceTarget|ModuleGeometryPropertySourceTarget|null|undefined,path:readonly string[])=>{
    if(!target)return null;
    if(target.kind==="deferredModuleExportProperty"||target.kind==="parameterProperty"||target.kind==="instanceViewMemberProperty"||target.kind==="geometryValueProperty")
      return runtime.resolvePropertyTarget(target,path,elements)??null;
    if(target.kind==="deferredModuleExport"||target.kind==="parameter"||target.kind==="instanceViewMember"||target.kind==="geometryValue")
      return runtime.resolveInputTarget!(target,path);
    return null;
  };
  const dependencyForTarget=(target:ReturnType<typeof lower>)=>{
    if(target?.kind==="runtime"||target?.kind==="drawable")return "element:"+target.elementId;
    if(target?.kind==="value"||target?.kind==="geometryValue")return "geometry-value:"+geometryValueOccurrenceKey(target.occurrence);
    return null;
  };
  const dependenciesForTargets=(targets:readonly (ModuleGeometrySourceTarget|ModuleGeometryPropertySourceTarget|null|undefined)[],path:readonly string[])=>{
    const result:string[]=[];
    for(const source of targets){
      const target=lower(source,path),dependency=dependencyForTarget(target);
      if(!dependency)return null;
      result.push(dependency);
      if(target?.kind==="runtime"){
        const property=styleOriginValueSelector(target.property)??target.property;
        const key=property==="style.color"?"color":property==="style.fill"?"fill":null;
        if(key&&effectiveStyle.get(target.elementId)?.paintReads[key])result.push("style-property:"+stylePropertyDependencyId(target.elementId,key));
      }
    }
    return result;
  };
  const publicBindings=new Map<string,{path:readonly string[];input:RuntimeGeometryInputTarget}>();
  const layoutOrigins=new Map<string,string>();
  const styleReads=new Map<string,{styleIdentity:string;key:"color"|"fill";target:ModuleGeometryPropertyRuntimeTarget}>();
  const effectiveStyle=effectiveDrawingModifierRuntimeById(compiled.document.elements,compiled.document.modifiers);

  const groupReaders=new Map<string,{members:readonly {id:string;source:import("./geometrySetSelection").GeometrySetSourceMember}[];selectedIds:Set<string>}>();

  type StageOccurrence=NonNullable<ReturnType<typeof completedStageHeaderSourceForTarget>>["source"]["occurrences"][number];
  const stageReaders=new Map<string,{proof:StageOccurrence;ordinals:Set<number>}>();
  const lineage:{identity:string;documentId:DocumentId;statementId:string;relativeFrom:number;relativeTo:number;path:readonly string[]}[]=[];
  const add=(endpoint:TypedDependencyEndpoint,fields:readonly string[],spans:readonly {start:number;end:number}[],dependencies:readonly string[],reads:readonly LoweredReader[]=[])=>{
    const id=typedDependencyEndpointId(endpoint),old=receivers.get(id);
    const row=old??{endpoint,fields:new Set<string>(),spans:[],dependencies:new Set<string>(),reads:new Map<string,LoweredReader>()};
    fields.forEach(key=>row.fields.add(key));row.spans.push(...spans);dependencies.forEach(id=>row.dependencies.add(id));for(const read of reads)row.reads.set(read.key,read);receivers.set(id,row);
  };
  for(let i=0;i<queue.length;i++){
    const {identity,documentId:definitionDocumentId,path:targetPath,geometryValueId}=queue[i]!,key=dslSemanticIdentityKey(identity),visitKey=JSON.stringify([definitionDocumentId,key,targetPath]);
    if(visited.has(visitKey))continue;visited.add(visitKey);
    const defining=sourceViewFor(definitionDocumentId);
    if(!defining?.compiled.moduleSemanticAnalysis)return null;
    if(identity.kind==="module"&&identity.target.kind==="moduleExportSlot"){
      const slot=identity.target;
      const resolved=resolveExactModuleGeometryExportOccurrence(compiled,definitionDocumentId,slot,targetPath);
      if(!resolved)return null;
      const {binding}=resolved;
      publicBindings.set(visitKey,{path:targetPath,input:binding.input});
    }
    const set=dslSemanticOccurrenceSet(defining.index,identity);
    if(set.status!=="ready")return null;
    const readerDocuments=[{documentId:definitionDocumentId,view:defining,occurrences:set.occurrences}];
    // Formal value reads are confined to their defining document (argument
    // labels elsewhere are not reads). A public slot may be observed from
    // any graph importer, always through its document-qualified identity.
    if(identity.kind==="module"&&identity.target.kind==="moduleExportSlot"&&definitionDocumentId!==context.rootDocumentId){
      const foreignIdentity={kind:"module" as const,target:{...identity.target,documentId:definitionDocumentId}};
      const foreignKey=dslSemanticIdentityKey(foreignIdentity);
      for(const documentId of context.documentsById.keys()){
        if(documentId===definitionDocumentId)continue;
        const view=sourceViewFor(documentId);if(!view)return null;
        readerDocuments.push({documentId,view,occurrences:view.index.occurrences.filter(row=>dslSemanticIdentityKey(row.identity)===foreignKey)});
      }
    }
    for(const {documentId,view,occurrences} of readerDocuments)for(const occurrence of occurrences){
      if(occurrence.kind!=="reference")continue;
      const source=view.source,authored=view.compiled,analysis=authored.moduleSemanticAnalysis;
      const statementIndex=authoredLogicalStatementIndexForRange(source,authored,occurrence);
      const statement=statementIndex===null?undefined:authored.statements[statementIndex];
      const paintSites=analysis?.stylePaintSites?.filter(site=>site.statementIndex===statementIndex)??[];
      const paintSite=paintSites.length===1?paintSites[0]:undefined;
      const styleOwner=statement?.kind==="modifierProperty"&&statement.enclosing&&paintSite?.key===statement.property.key&&
        authored.statements[statement.enclosing.statementIndex]?.kind==="modifierDefinition"&&
        authored.statementMap?.statementIdByStatementIndex?.get(statement.enclosing.statementIndex)===paintSite.ownerStatementId?
        paintSite.ownerStatementId:undefined;
      const statementId=statementIndex===null?undefined:authored.statementMap?.statementIdByStatementIndex?.get(statementIndex)??styleOwner;
      if(!statement||statementIndex===null||!statementId||!analysis)return null;
      const start=styleOwner&&statement.enclosing?authored.statements[statement.enclosing.statementIndex]!.documentRange.from:statement.documentRange.from;
      lineage.push({identity:key,documentId,statementId,relativeFrom:occurrence.from-start,relativeTo:occurrence.to-start,path:targetPath});
      const contains=(span:{start:number;end:number})=>{
        const physical=exactPhysicalSpan(authored.spans,statement,span);
        return physical?.segments.some(segment=>segment.from<=occurrence.from&&segment.to>=occurrence.to)??false;
      };
      // A layout origin is a compiler-owned output product, not an
      // evaluated drawable reader. Its selected public binding must match
      // the exact authored placement and concrete instance path.
      if(statement.kind==="place"){
        if(documentId!==context.rootDocumentId||identity.kind!=="module"||identity.target.kind!=="moduleExportSlot"||
          !statement.payloadSpans.origin||!contains(statement.payloadSpans.origin)||!authored.sourceLexicalNamespace)return null;
        const span=statement.payloadSpans.origin,logical=authored.spans.logicalStatementByRangeFrom.get(statement.documentRange.from);
        const reference=logical&&parseDslAuthoredGeometryOperandReference(logical.logicalText.slice(span.start,span.end));
        const member=reference?.postfix?.[0];
        if(!reference||reference.postfix?.length!==1||member?.kind!=="member"||member.optional)return null;
        const receiver=resolveSourceLexicalPath(authored.sourceLexicalNamespace,statementIndex,reference.path,{authoredRolePath:true});
        const instance=receiver.kind==="resolved"&&receiver.declaration.kind==="moduleInstance"?
          analysis.instancesByStatementId.get(receiver.declaration.statementId):undefined;
        if(!instance)return null;
        if(JSON.stringify(context.runtimePathForInstance([],instance))!==JSON.stringify(targetPath))continue;
        const binding=runtime.resolvePublishedGeometryInput!({instanceStatementId:instance.statementId,instanceIdentity:instance.identity,
          exportName:member.name},[]);
        const placement=sourcePlacementFor(compiled,statement,statementIndex,statementId)?.placement;
        if(!placement||placement.origin.kind!=="point"||!binding||binding.input.kind!=="drawable"||
          binding.input.geometryType!=="point"||binding.input.pointKey||binding.input.stagePath||
          binding.exported.sourceSlot?.blockStatementId!==identity.target.statementId||
          binding.exported.sourceSlot.entryIndex!==identity.target.entryIndex||placement.origin.pointId!==binding.input.elementId||
          layoutOrigins.has(placement.id))return null;
        layoutOrigins.set(placement.id,placement.origin.pointId);
        continue;
      }
      if(statement.kind==="geometrySet"){
        if(!authored.sourceLexicalNamespace||identity.kind!=="module"||identity.target.kind!=="moduleExportSlot")return null;
        const plan=authored.sourceLexicalNamespace.geometrySetPlans?.get(statementId);
        const matches=plan?.selectors.filter(row=>row.publicMember&&contains(row.selector.span))??[];
        const selected=matches.length===1?matches[0]:undefined,atom=selected?.publicMember;
        if(!plan||!selected||!atom)return null;
        const exported=geometrySetPublicDrawableExport(atom,analysis,context);
        if(!exported||exported.sourceSlot?.blockStatementId!==identity.target.statementId||exported.sourceSlot.entryIndex!==identity.target.entryIndex)return null;
        const instance=analysis.instancesByStatementId.get(atom.statementId);
        if(!instance)return null;
        const definition=analysis.definitions.find(row=>row.bodyStatementIds.includes(statementId));
        const paths=definition?staticModuleOccurrencesFor(context,{documentId,localIdentity:definition.statementId}).map(row=>row.runtimeInstancePath):[[]];
        for(const path of paths){
          if(JSON.stringify(context.runtimePathForInstance(path,instance))!==JSON.stringify(targetPath))continue;
          const binding=runtime.resolvePublishedGeometryInput!({instanceStatementId:instance.statementId,instanceIdentity:instance.identity,exportName:atom.memberName},path);
          if(!binding||binding.input.kind!=="drawable"||binding.input.pointKey||binding.input.stagePath)return null;
          const publicId=binding.input.elementId;
          // Group composition is already flattened by the canonical source
          // plan. Retain each composition's ordered exact runtime membership,
          // with only the selected public atom's owner allowed to change.
          for(const group of authored.sourceLexicalNamespace.geometrySetPlans?.values()??[]){
            if(!group.members.some(member=>member.atom.kind==="publicMember"&&member.atom.statementId===atom.statementId&&member.atom.memberName===atom.memberName))continue;
            const groupDefinition=analysis.definitions.find(row=>row.bodyStatementIds.includes(group.groupStatementId));
            if(groupDefinition?.statementId!==definition?.statementId)continue;
            const templateSelection=selectGeometrySetTemplates(compiled,{documentId,groupStatementId:group.groupStatementId,instancePath:path});
            if(templateSelection.status!=="ready"||!templateSelection.members.some(member=>member.templateElementId===publicId))return null;
            const groupKey=JSON.stringify([documentId,group.groupStatementId,path]);
            const row=groupReaders.get(groupKey)??{members:templateSelection.members.map(member=>({id:member.templateElementId,source:member.source})),selectedIds:new Set<string>()};
            row.selectedIds.add(publicId);groupReaders.set(groupKey,row);
          }
        }
        continue;
      }
      if(statement.kind==="transformation"){
        const headerSlots=stageReferenceSlotsInStatement(authored.spans,statement).filter(slot=>slot.phase==="stageHeader"&&contains(slot.logicalSpan));
        if(headerSlots.length){
          // Borrow the same full parser/header/recipe ownership proof used by
          // direct stage-target Pick, then bind the *public reader* occurrence.
          if(documentId!==context.rootDocumentId||headerSlots.length!==1||!authored.sourceLexicalNamespace)return null;
          const header=headerSlots[0]!,ref=parseDslAuthoredTransformationTarget(header.source);
          if(!ref||identity.kind!=="module"||identity.target.kind!=="moduleExportSlot")return null;
          const member=ref.postfix?.find(item=>item.kind==="member");
          if(member?.kind!=="member"||member.optional)return null;
          const receiver=resolveSourceLexicalPath(authored.sourceLexicalNamespace,statementIndex,ref.path,{authoredRolePath:true});
          const instance=receiver.kind==="resolved"&&receiver.declaration.kind==="moduleInstance"?
            analysis.instancesByStatementId.get(receiver.declaration.statementId):undefined;
          if(!instance)return null;
          const owned=completedStageHeaderSourceForTarget(compiled,{sourceAnchor:{statementIndex,statementId,
            statementRange:statement.documentRange,sourceRevision:statement.sourceRevision},range:header.range,
            role:header.role,expectedGeometryInterface:header.geometryInterface,multiplicity:"single",syntax:"transformationTarget"});
          if(!owned)return null;
          for(const proof of owned.source.occurrences){
            const path=proof.occurrence.runtimePath;
            if(JSON.stringify(context.runtimePathForInstance(path,instance))!==JSON.stringify(targetPath))continue;
            const binding=runtime.resolvePublishedGeometryInput!({instanceStatementId:instance.statementId,instanceIdentity:instance.identity,exportName:member.name},path);
            const selector=proof.recipe.targets[header.ordinal];
            if(!binding||binding.input.kind!=="drawable"||!selector||
              binding.input.elementId!==selector.ownerId||binding.exported.sourceSlot?.blockStatementId!==identity.target.statementId||
              binding.exported.sourceSlot.entryIndex!==identity.target.entryIndex)return null;
            const old=stageReaders.get(proof.recipe.id)??{proof,ordinals:new Set<number>()};
            old.ordinals.add(header.ordinal);stageReaders.set(proof.recipe.id,old);
          }
          continue;
        }
      }
      const def=analysis.definitions.find(d=>d.bodyStatementIds.includes(statementId));
      const body=def?.bodyStatements.find(item=>item.statementId===statementId);
      const geometrySites:readonly ModuleGeometryReferenceSite[]=body?.geometryReferences??analysis.rootGeometryReferencesByStatementId.get(statementId)??[];
      const matched=geometrySites.filter(site=>!site.runtimeOnly&&contains(site.span));
      const scalarSites=[
        ...paintSites.map(site=>({parameterKey:site.key,span:site.expression.ast.span,expression:site.expression})),
        ...(body?.scalarExpressions??[analysis.rootScalarExpressionsByStatementId.get(statementId),
          ...(analysis.rootElementScalarExpressionsByStatementId.get(statementId)??[])].filter(site=>site!==undefined)),
        ...(body?.textTemplateHoles??analysis.rootOptionalTextHolesByStatementId?.get(statementId)??[])
          .map(site=>({parameterKey:"text",span:site.span,expression:site.expression}))
      ];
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
        instance?.callee?.definitionIdentity?.documentId===definitionDocumentId&&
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
        // Property analysis may flatten an immutable alias directly to its
        // source-semantic backing public or formal slot. The indexed occurrence
        // still names the alias. Require its exact declaration, owner path and
        // backing slot identity; equality of terminal runtime IDs is insufficient.
        if(geometryValueId && documentId===definitionDocumentId && pathKey(path)===pathKey(targetPath)){
          const value=analysis.geometryValuesByStatementId.get(geometryValueId);
          const backing=value?.backingTarget && unwrapModuleGeometrySourceTarget(value.backingTarget).target;
          if(backing?.kind==="deferredModuleExport"&&sourceTarget?.kind==="deferredModuleExportProperty")
            return backing.instanceStatementId===sourceTarget.instanceStatementId&&backing.exportName===sourceTarget.exportName&&
              (backing.instanceIdentity?.documentId??documentId)===(sourceTarget.instanceIdentity?.documentId??documentId);
          if(backing?.kind==="parameter"&&sourceTarget?.kind==="parameterProperty")
            return backing.definitionStatementId===sourceTarget.definitionStatementId&&backing.parameterIndex===sourceTarget.parameterIndex&&
              (backing.definitionIdentity?.documentId??documentId)===(sourceTarget.definitionIdentity?.documentId??documentId);
        }
        if(sourceTarget?.kind==="deferredModuleExport"||sourceTarget?.kind==="deferredModuleExportProperty"){
          const receiver=analysis.instancesByStatementId.get(sourceTarget.instanceStatementId);
          return !!receiver&&pathKey(context.runtimePathForInstance(path,receiver))===pathKey(targetPath);
        }
        if(sourceTarget?.kind==="instanceViewMember"||sourceTarget?.kind==="instanceViewMemberProperty"){
          const member=sourceTarget.kind==="instanceViewMember"?sourceTarget:sourceTarget.member;
          const binding=runtime.resolvePublishedGeometryInput!(member,path);
          return !!binding&&pathKey(binding.instancePath)===pathKey(targetPath);
        }
        if(sourceTarget?.kind==="geometryValue"||sourceTarget?.kind==="geometryValueProperty"){
          return sourceTarget.statementId===geometryValueId&&
            (sourceTarget.identity?.documentId??documentId)===definitionDocumentId&&pathKey(path)===pathKey(targetPath);
        }
        if(sourceTarget?.kind==="parameter"||sourceTarget?.kind==="parameterProperty")return pathKey(path)===pathKey(targetPath);
        return false;
      });
      if(!targets.length)return null;
      const scope=forwards[0]?.definition??def??analysis.definitions.find(d=>paintSites.some(site=>site.ownerDefinitionStatementId===d.statementId));
      const paths=(scope?staticModuleOccurrencesFor(context,{documentId,localIdentity:scope.statementId}).map(row=>row.runtimeInstancePath):[[]]).filter(matchesTargetPath);
      if(statement.kind==="moduleExportBlock"){
        if(forwards.length!==1||!forwards[0]!.entry.sourceSlot)return null;
        const {definition,entry}=forwards[0]!;
        for(const path of paths)queue.push({identity:{kind:"module",target:publicSlotTarget(entry.sourceSlot!,definition.statementId)},documentId,path});
        continue;
      }
      if(statement.kind==="moduleInstance"){
        const callee=instance?.callee?.definitionIdentity;
        if(!instance||!callee||slots.length!==1)return null;
        const slot=slots[0]!;
        if(slot.value?.kind==="geometry"){
          for(const path of paths)queue.push({identity:{kind:"module",target:{kind:"moduleParameter",slot:{definitionStatementId:callee.localIdentity,parameterIndex:slot.parameterIndex}}},documentId:callee.documentId,path:context.runtimePathForInstance(path,instance)});
          continue;
        }
        if(slot.value?.kind!=="scalar")return null;
        for(const path of paths){
          const dependencies=dependenciesForTargets(targets,path);if(!dependencies)return null;
          const id=moduleParameterScalarBindingIdFor(context.runtimePathForInstance(path,instance),callee.localIdentity,String(slot.parameterIndex));
          const scalarEndpoint=compiled.typedDependencyGraph.directByEndpointId.get("binding:"+id)?.[0]?.from;
          if(scalarEndpoint)add(scalarEndpoint,[],[slot.argumentSpan!],dependencies);
          for(const version of compiled.bindingVersions?.versionIdsByBindingId.get(id)??[]){
            const endpoint=compiled.typedDependencyGraph.directByEndpointId.get("version:"+version)?.[0]?.from;
            if(endpoint)add(endpoint,[],[slot.argumentSpan!],dependencies);
          }
        }
        continue;
      }
      const fields=[...matched.flatMap(site=>site.parameterKey?[site.parameterKey]:[]),...scalarReads.flatMap(site=>site.field?[site.field]:[])];
      const spans=[...matched.map(site=>site.span),...scalarReads.map(site=>site.span)];
      for(const path of paths){
        const dependencies=dependenciesForTargets(targets,path);if(!dependencies)return null;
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
        // Dynamic paint is a field of its materialized Style, and its
        // effective recipients are compiler cascade winners, not its geometry.
        for(const site of paintSites){
          const read=site.expression.geometryProperties.filter(property=>contains(property.span));
          if(read.length!==1)return null;
          const target=lower(read[0]!.target,path);
          if(target?.kind!=="runtime")return null;
          const authored=sourceStyleIdentity(site.ownerStatementId,documentId);
          const styleIdentity=scope?stylePaintIdentity(authored,path):authored;
          const modifier=compiled.document.modifiers?.find(row=>row.sourceIdentity===styleIdentity);
          const cell=modifier?.paintReads?.[site.key];
          if(cell?.read.kind!=="geometryProperty"||cell.read.elementId!==target.elementId||cell.read.property!==target.property||
            pathKey(cell.read.stagePath??[])!==pathKey(target.stagePath??[]))return null;
          const paintKey=JSON.stringify([styleIdentity,site.key]);
          styleReads.set(paintKey,{styleIdentity,key:site.key,target});
          for(const [id,row] of effectiveStyle){
            const owns=row.resolution[site.key].winner?.modifierSourceIdentity===styleIdentity||
              site.key==="color"&&row.previousColorPaints?.some(paint=>paint.winner?.modifierSourceIdentity===styleIdentity);
            if(!owns)continue;
            const endpoint=compiled.typedDependencyGraph.directByEndpointId.get("style-property:"+stylePropertyDependencyId(id,site.key))?.[0]?.from;
            if(!endpoint)return null;
            add(endpoint,[site.key],spans,dependencies,reads);
          }
        }
        // A static immutable alias may be flattened by the compiler into
        // its backing geometry at later readers. Follow that declaration's
        // canonical identity and exact occurrence, never the terminal ID.
        const value=analysis.geometryValuesByStatementId.get(statementId);
        if(value?.backingTarget&&!isInlineGeometryOperand(value)){
          const aliasIdentity=semanticIdentityForModuleTarget(authored,{kind:"moduleSource",statementId});
          if(!aliasIdentity)return null;
          queue.push({identity:aliasIdentity,documentId,path,geometryValueId:statementId});
        }
        const samePath=(other:readonly string[])=>JSON.stringify(path)===JSON.stringify(other);
        for(const element of compiled.document.elements){
          const owner=sourceOwnerForRuntimeElementId(compiled,element.id);
          if(owner?.sourceStatementId!==statementId||(owner.sourceDocumentId??context.rootDocumentId)!==documentId||!samePath(owner.origin?.runtimeInstancePath??[]))continue;
          const endpoint=compiled.typedDependencyGraph.directByEndpointId.get("element:"+element.id)?.[0]?.from;
          if(endpoint)add(endpoint,fields,spans,dependencies,reads);
        }
        for(const value of compiled.geometryValueProgram??[]){
          if(value.sourceStatementId!==statementId||!samePath(value.occurrence.instancePath))continue;
          const endpoint=compiled.typedDependencyGraph.directByEndpointId.get("geometry-value:"+geometryValueOccurrenceKey(value.occurrence))?.[0]?.from;
          if(endpoint)add(endpoint,fields,spans,dependencies,reads);
        }
        const binding=def?moduleScalarBindingIdFor(path,def.statementId,statementId):bindingIdForStableStatementId(statementId);
        const scalarEndpoint=compiled.typedDependencyGraph.directByEndpointId.get("binding:"+binding)?.[0]?.from;
        if(scalarEndpoint)add(scalarEndpoint,fields,spans,dependencies,reads);
        for(const version of compiled.bindingVersions?.versionIdsByBindingId.get(binding)??[]){
          const endpoint=compiled.typedDependencyGraph.directByEndpointId.get("version:"+version)?.[0]?.from;
          if(endpoint)add(endpoint,fields,spans,dependencies,reads);
        }
        for(const recipe of compiled.runtimeTransformationRecipes??compiled.transformationRecipes??[]){
          if(recipe.sourceStatementId!==statementId||!samePath(recipe.runtimeInstancePath??[]))continue;
          const endpoint=compiled.typedDependencyGraph.directByEndpointId.get("transformation-recipe:recipe:"+recipe.id)?.[0]?.from;
          if(endpoint)add(endpoint,fields,spans,dependencies,reads);
        }
      }
    }
  }
  return {selected,receivers,lineage,publicBindings,layoutOrigins,stageReaders,groupReaders,styleReads};
};
