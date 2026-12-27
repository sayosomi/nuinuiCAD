import type { GeometryInputTarget } from "../model/cadDocumentTypes";
import type { CompiledDslDocument } from "./dslDocument";
import type { SourceSnapshot } from "./logicalStatementSourceMap";
import type { DslCanvasRevealSourceTarget } from "./dslCanvasRevealQuery";
import { authoredGeometryReadOnlyAuthority, authoredGeometrySiteOwner } from "./dslAuthoredGeometrySemanticSites";
import { exactPhysicalSpan } from "./dslDiagnosticSpan";
import { projectDslRevealRuntimeStatementOwner, isGeneratedRevealDeclaration } from "./dslRevealRuntimeProjection";
import { sourceOwnerForRuntimeElementId } from "./sourceOwnership";

/** A selected authored direct geometry operand and its actual compiler-lowered
 * singleton slots. This is not a native occurrence selection: an index may
 * select a different generated geometry in each execution of the consumer. */
export type GeneratedOccurrenceInputProof = {
  site: NonNullable<ReturnType<typeof authoredGeometrySiteOwner>>;
  role: string;
  addresses: readonly {
    consumerTemplateId: string;
    parameterKey: string;
    targetMemberIndex: number;
    expectedParameterTargets?:readonly GeometryInputTarget[];
    targetTemplateId: string;
    /** Additional physical-slot spellings that must be present and agree in the actual native wire. */
    aliasParameterKeys?: readonly string[];
    /** Compiler wire comparison, not a second scalar or geometry evaluator. */
    expectedTarget: Extract<GeometryInputTarget, {kind:"forGroupOccurrence"}>;
  }[];
};

const singletonGeneratedTarget = (value: GeometryInputTarget | readonly GeometryInputTarget[] | undefined) =>
  value && "kind" in value && value.kind === "forGroupOccurrence" && value.index !== null ? value : undefined;
const withoutSourceText = <T extends GeometryInputTarget>(target:T):T => {
  const wire={...target} as T & {sourceText?:string};
  delete wire.sourceText;
  return wire;
};

export const isGeneratedOccurrenceInputSelection=(selection:DslCanvasRevealSourceTarget,compiled?:CompiledDslDocument):boolean=>{
  if(selection.kind!=="semantic"||selection.semantic.kind!=="geometry-reference"||selection.semantic.exactOccurrence||selection.semantic.authoredEndpoint)return false;
  const target=selection.semantic.reference.target;
  if(target?.kind==="forGroupOccurrence")return target.index!==null;
  if(target?.kind!=="deferredModuleExport"||!compiled)return false;
  const site=selection.semantic.reference;
  // Only an actually lowered generated export triggers selected inspection;
  // ordinary exports retain their established Reveal path.
  return projectDslRevealRuntimeStatementOwner(compiled,selection.semantic.sourceStatementIndex).candidates.some(id=>
    id!==null&&[...compiled.moduleGeometryRuntime?.geometryInputAuthoredOccurrenceSitesByRuntimeElementId?.get(id)?.values()??[]].some(proof=>
      proof.statementIndex===selection.semantic.sourceStatementIndex&&proof.span.start===site.span.start&&proof.span.end===site.span.end&&
      JSON.stringify(proof.publishedTarget)===JSON.stringify(target)));
};

export const proveGeneratedOccurrenceInputSite = (
  source: SourceSnapshot, compiled: CompiledDslDocument, selection: DslCanvasRevealSourceTarget
): GeneratedOccurrenceInputProof | null => {
  if (selection.kind !== "semantic" || selection.semantic.kind !== "geometry-reference" ||
      selection.semantic.sourceStatementIndex !== selection.ownerSourceStatementIndex ||
      selection.semantic.exactOccurrence || selection.semantic.authoredEndpoint || !compiled.statementMap || !compiled.document) return null;
  const reference=selection.semantic.reference;
  const target=reference.target;
  if(!target||!(target.kind==="forGroupOccurrence"&&target.index!==null&&reference.resolution==="resolved"||
      target.kind==="deferredModuleExport"&&reference.resolution==="deferred"))return null;
  const sourceIndex=selection.semantic.sourceStatementIndex, statement=compiled.statements[sourceIndex];
  const authority=authoredGeometryReadOnlyAuthority(source,compiled);
  if (!authority || statement?.kind !== "element" || statement.extractPart ||
      target.kind==="forGroupOccurrence"&&!isGeneratedRevealDeclaration(compiled,target.statementIndex)) return null;
  if (authority.root && target.kind==="forGroupOccurrence" && (target.identity?.documentId!==authority.root.documentId || target.identity.localIdentity!==target.statementId)) return null;
  if(authority.root&&target.kind==="deferredModuleExport"&&
      (target.instanceIdentity?.documentId!==authority.root.documentId||target.instanceIdentity.localIdentity!==target.instanceStatementId))return null;
  const physical=exactPhysicalSpan(compiled.spans,statement,reference.span);
  const segment=physical?.segments[0];
  if (physical?.sourceRevision!==source.sourceRevision || physical.segments.length!==1 || !segment) return null;
  const site=authoredGeometrySiteOwner(authority,sourceIndex,segment);
  if (!site || site.expectedText!==reference.source || (target.kind==="forGroupOccurrence"?
      compiled.statementMap.statementIdByStatementIndex?.get(target.statementIndex)!==target.statementId:
      compiled.statementMap.statementIdByStatementIndex?.get(target.instanceStatementIndex)!==target.instanceStatementId)) return null;
  const candidateIds=projectDslRevealRuntimeStatementOwner(compiled,sourceIndex).candidates;
  const targetIds=target.kind==="forGroupOccurrence"?projectDslRevealRuntimeStatementOwner(compiled,target.statementIndex).candidates:[];
  if (!candidateIds.length || candidateIds.some(id=>id===null) || new Set(candidateIds).size!==candidateIds.length ||
      target.kind==="forGroupOccurrence"&&(!targetIds.length || targetIds.some(id=>id===null) || new Set(targetIds).size!==targetIds.length) ||
      candidateIds.length+targetIds.length>20_000) return null;
  const targets=new Set(targetIds);
  const elements=new Map(compiled.document.elements.map(element=>[element.id,element]));
  const runtime=compiled.moduleGeometryRuntime;
  if (!runtime?.geometryInputAuthoredOccurrenceSitesByRuntimeElementId) return null;
  const addresses: GeneratedOccurrenceInputProof["addresses"][number][]=[];
  for(const id of candidateIds){
    if(id===null)return null;
    const owner=sourceOwnerForRuntimeElementId({...compiled,statementMap:compiled.statementMap},id);
    if(!owner || owner.sourceStatementId!==site.statementId || owner.sourceStatementIndex!==sourceIndex ||
       (authority.root&&owner.sourceDocumentId!==undefined&&owner.sourceDocumentId!==authority.root.documentId))return null;
    const proven=[...(runtime.geometryInputAuthoredOccurrenceSitesByRuntimeElementId.get(id)??[])].filter(([,proof])=>
      proof.statementIndex===sourceIndex&&proof.span.start===reference.span.start&&proof.span.end===reference.span.end&&
      proof.role===reference.role&&proof.source===reference.source&&
      (target.kind==="forGroupOccurrence"?proof.targetStatementId===target.statementId&&!proof.publishedTarget:
        JSON.stringify(proof.publishedTarget)===JSON.stringify(target)));
    if(proven.length!==1)return null;
    const [siteKey,proof]=proven[0]!;
    const key=proof.wireMember?.parameterKey??siteKey;
    const targetMemberIndex=proof.wireMember?.index??0;
    const raw=runtime.geometryInputTargetsByRuntimeElementId.get(id)?.get(key);
    const expectedParameterTargets=proof.wireMember&&Array.isArray(raw)?raw.map(withoutSourceText):undefined;
    if(proof.wireMember&&(!expectedParameterTargets||key!==proof.parameterKey||
       siteKey!==JSON.stringify([key,targetMemberIndex])||!Number.isSafeInteger(targetMemberIndex)||targetMemberIndex<0||
       targetMemberIndex>=expectedParameterTargets.length))return null;
    const actual=singletonGeneratedTarget(expectedParameterTargets?.[targetMemberIndex]??raw);
    if(!actual||!proof.loweredTarget||
        JSON.stringify(withoutSourceText(actual))!==JSON.stringify(withoutSourceText(proof.loweredTarget))||
        JSON.stringify(expectedParameterTargets)!==JSON.stringify(proof.loweredParameterTargets?.map(withoutSourceText)))return null;
    const producer=sourceOwnerForRuntimeElementId({...compiled,statementMap:compiled.statementMap},actual.templateElementId);
    if(!producer||producer.sourceStatementId!==proof.targetStatementId)return null;
    const ownerPath=owner.origin?.runtimeInstancePath??owner.origin?.instancePath??[];
    const producerPath=producer.origin?.runtimeInstancePath??producer.origin?.instancePath??[];
    if(target.kind==="forGroupOccurrence"){
      if(!targets.has(actual.templateElementId)||producer.sourceStatementIndex!==target.statementIndex||
         JSON.stringify(producerPath)!==JSON.stringify(ownerPath))return null;
    }else{
      const published=runtime.resolvePublishedGeometryInput?.(target,ownerPath);
      const alias=published?.input;
      if(!published||alias?.kind!=="forGroupOccurrenceSource"||alias.index===null||
        alias.templateElementId!==actual.templateElementId||
        JSON.stringify(alias.templateOwnerPath??[])!==JSON.stringify(producerPath)||
        (authority.root&&(!target.exportedIdentity||published.exported.exportedIdentity?.documentId!==target.exportedIdentity.documentId||
          published.exported.exportedIdentity?.localIdentity!==target.exportedIdentity.localIdentity)))return null;
    }
    // Source ordinal and runtime knot identity are the same physical slot.
    // Never accept a second candidate for that slot with a different target.
    const aliasParameterKeys:string[]=[];
    const knot=/^intermediates:(0|[1-9]\d*):point$/.exec(proof.parameterKey);
    if(proof.wireMember){
      const rootTarget=compiled.geometryInputTargetsByElementId?.get(id)?.get(key);
      if(rootTarget!==undefined&&(!Array.isArray(rootTarget)||JSON.stringify(rootTarget.map(withoutSourceText))!==JSON.stringify(expectedParameterTargets)))return null;
    }else if(knot){
      const element=elements.get(id);
      const knots=element?.type==="bezierCurve"?element.intermediatePoints:undefined;
      const member=knots?.[Number(knot[1])];
      if(!member||knots?.filter(k=>k.id===member.id).length!==1||key!==`intermediate:${member.id}:point`)return null;
      const rootAlias=compiled.geometryInputTargetsByElementId?.get(id)?.get(proof.parameterKey);
      if(owner.kind==="ordinary"&&rootAlias===undefined)return null;
      if(rootAlias!==undefined){
        const alias=singletonGeneratedTarget(rootAlias);
        if(!alias||JSON.stringify(withoutSourceText(alias))!==JSON.stringify(withoutSourceText(actual)))return null;
        aliasParameterKeys.push(proof.parameterKey);
      }
    }else{
      // Explicit point arrays are lowered by the argument owner into
      // individual canonical point slots. The compiler has recorded the
      // exact authored site on the actual slot, not a re-derived index.
      const pointSlot=/^points:(0|[1-9]\d*)$/.exec(key);
      const consumer=elements.get(id);
      if(key!==proof.parameterKey&&!(proof.parameterKey==="points"&&pointSlot&&consumer?.type==="polyline"&&
        Number(pointSlot[1])<consumer.points.length))return null;
      const rootTarget=compiled.geometryInputTargetsByElementId?.get(id)?.get(key);
      if(rootTarget!==undefined){
        const duplicate=singletonGeneratedTarget(rootTarget);
        if(!duplicate||JSON.stringify(withoutSourceText(duplicate))!==JSON.stringify(withoutSourceText(actual)))return null;
      }
    }
    addresses.push({consumerTemplateId:id,parameterKey:key,targetMemberIndex,targetTemplateId:actual.templateElementId,
      ...(expectedParameterTargets?{expectedParameterTargets}:{}),
      ...(aliasParameterKeys.length?{aliasParameterKeys}:{}),expectedTarget:withoutSourceText(actual)});
  }
  const result={site,role:reference.role,addresses};
  return JSON.stringify(result).length<=1_048_576?result:null;
};
