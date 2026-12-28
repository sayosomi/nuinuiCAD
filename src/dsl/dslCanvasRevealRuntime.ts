import type { GeneratedOccurrenceRevealReceipt } from "../vscode/generatedOccurrenceReveal";
import {parseGeneratedOccurrenceInputInspectionResult,prepareGeneratedOccurrenceInputInspection} from "../geometry/generatedOccurrenceInputInspection";
import type {EvaluateDocumentInput} from "../geometry/rustEvaluationInput";
import {equalFinite} from "../geometry/runtimePublicationEquality";
import type { CompiledDslDocument } from "@nuinuicad/nui-language";
import type { ModuleGeometryRuntimeCompilation } from "@nuinuicad/nui-language";
import { projectDslRevealRuntimeTarget } from "@nuinuicad/nui-language";
import type { ElementId, CadElement, EvaluationResult, ForGroupGeneratedRow } from "../types/geometry";
import type { GeneratedCanvasSelectionIndex } from "../model/generatedCanvasSelection";
import { generatedOccurrenceRowsWithOrdinals } from "../model/runtimeOccurrence";
import type { CanvasSelectionMember } from "../state/cadUiStore";
import type {
  DslCanvasRevealDegradation,
  DslCanvasRevealOwnerFallbackCause,
  DslCanvasRevealResult,
  DslCanvasRevealRuntimeOmissionCause,
  DslCanvasRevealSemanticTarget,
  DslCanvasRevealSourceTarget,
  DslRevealRuntimeSemanticProjection,
  DslRevealRuntimeProjection
} from "@nuinuicad/nui-language";

export type DslCanvasRevealRuntimeInput = {
  target: DslCanvasRevealSourceTarget;
  compiled: Pick<
    CompiledDslDocument,
    "statementMap" | "moduleSemanticAnalysis" | "sourceSemanticAnalysis" | "moduleMaterialization" | "diagnostics"
  >;
  moduleGeometryRuntime?: ModuleGeometryRuntimeCompilation;
  elements: readonly CadElement[];
  effectiveVisibleElementIds: ReadonlySet<ElementId>;
  effectiveEnabledElementIds: ReadonlySet<ElementId>;
  selectionEligibleElementIds: ReadonlySet<ElementId>;
};

type RuntimeCandidate = ElementId | null;

const hasExactSemanticTarget = (semantic: DslCanvasRevealSemanticTarget): boolean =>
  !!semantic.reference.target && ["resolved", "deferred"].includes(semantic.reference.resolution);

/** The authored target roster, never a statement-owner fallback. A resolved
 * semantic target may legitimately have no current runtime candidate. */
export const exactDslCanvasRevealCandidates = (
  target: DslCanvasRevealSourceTarget,
  projection: Pick<DslRevealRuntimeProjection, "candidates">
): readonly RuntimeCandidate[] =>
  target.kind === "statement-owner" ? projection.candidates :
    target.kind === "semantic" && hasExactSemanticTarget(target.semantic)
      ? projection.candidates : [];

export type GeneratedRevealRosterEntry =
  | { kind: "candidate"; id: ElementId }
  | { kind: "omitted"; cause: DslCanvasRevealRuntimeOmissionCause };

type GeneratedRevealRuntimeResolution = {
  result: DslCanvasRevealResult;
  members: readonly CanvasSelectionMember[];
  /** Exact current occurrence admission, before visibility/selection tokens. */
  roster: readonly GeneratedRevealRosterEntry[];
};

type RevealableSet = {
  ids: readonly ElementId[];
  omittedCount: number;
  causes: readonly DslCanvasRevealRuntimeOmissionCause[];
};

const uniqueCauses = (
  causes: readonly DslCanvasRevealRuntimeOmissionCause[]
): readonly DslCanvasRevealRuntimeOmissionCause[] => {
  const seen = new Set<DslCanvasRevealRuntimeOmissionCause>();
  return causes.filter((cause) => {
    if (seen.has(cause)) return false;
    seen.add(cause);
    return true;
  });
};

type DslCanvasRevealRuntimePresentationInput = Omit<
  DslCanvasRevealRuntimeInput,
  "target" | "compiled" | "moduleGeometryRuntime"
>;

const runtimeOmissionCause=(candidate:RuntimeCandidate,elementsById:ReadonlyMap<ElementId,CadElement>,
  effectiveVisibleElementIds:ReadonlySet<ElementId>,effectiveEnabledElementIds:ReadonlySet<ElementId>,
  selectionEligibleElementIds:ReadonlySet<ElementId>):DslCanvasRevealRuntimeOmissionCause|null=>
  !candidate||!elementsById.has(candidate)?"runtime-target-unavailable":
    !effectiveEnabledElementIds.has(candidate)?"disabled":
    !effectiveVisibleElementIds.has(candidate)?"hidden":
    !selectionEligibleElementIds.has(candidate)?"runtime-target-unavailable":null;

const filterRevealable = ({
  candidates,
  elements,
  effectiveVisibleElementIds,
  effectiveEnabledElementIds,
  selectionEligibleElementIds
}: DslCanvasRevealRuntimePresentationInput & {
  candidates: readonly RuntimeCandidate[];
}): RevealableSet => {
  const elementsById = new Map(elements.map((element) => [element.id, element]));
  const ids: ElementId[] = [];
  const seenIds = new Set<ElementId>();
  const causes: DslCanvasRevealRuntimeOmissionCause[] = [];
  let omittedCount = 0;

  for (const candidate of candidates) {
    const cause=runtimeOmissionCause(candidate,elementsById,effectiveVisibleElementIds,effectiveEnabledElementIds,selectionEligibleElementIds);

    if (cause) {
      omittedCount += 1;
      causes.push(cause);
      continue;
    }
    if (seenIds.has(candidate!)) continue;
    seenIds.add(candidate!);
    ids.push(candidate!);
  }

  return { ids, omittedCount, causes: uniqueCauses(causes) };
};

const partialDegradation = (set: RevealableSet): DslCanvasRevealDegradation | null =>
  set.omittedCount > 0
    ? { kind: "partial-targets", omittedCount: set.omittedCount, causes: set.causes }
    : null;

/** The exact visible result excludes owner fallback. Reconcile temporary
 * success with the same omission classifier, retaining all genuine failures. */
export const exactRevealDegradationsAfterTemporary = ({
  candidates,presentation,generatedRoster,visibleIds,completeTargetIds,incompleteTargetIds
}: {
  candidates:readonly RuntimeCandidate[];
  presentation?:DslCanvasRevealRuntimePresentationInput;
  generatedRoster?:readonly GeneratedRevealRosterEntry[];
  visibleIds:ReadonlySet<ElementId>;
  completeTargetIds:ReadonlySet<ElementId>;
  incompleteTargetIds:ReadonlySet<ElementId>;
}):readonly DslCanvasRevealDegradation[]=>{
  const causes:DslCanvasRevealRuntimeOmissionCause[]=[];
  const incompleteSeen=new Set<ElementId>();
  const consider=(id:RuntimeCandidate,cause:DslCanvasRevealRuntimeOmissionCause|null)=>{
    if(id&&incompleteTargetIds.has(id)){
      if(!incompleteSeen.has(id)){incompleteSeen.add(id);causes.push("runtime-target-unavailable");}
      return;
    }
    if(id&&(completeTargetIds.has(id)||visibleIds.has(id)))return;
    causes.push(cause??"runtime-target-unavailable");
  };
  if(generatedRoster){
    for(const row of generatedRoster)if(row.kind==="omitted")causes.push(row.cause);else consider(row.id,"hidden");
  }else if(presentation){
    const elementsById=new Map(presentation.elements.map(element=>[element.id,element]));
    for(const candidate of candidates)consider(candidate,runtimeOmissionCause(candidate,elementsById,
      presentation.effectiveVisibleElementIds,presentation.effectiveEnabledElementIds,presentation.selectionEligibleElementIds));
  }
  return causes.length?[{kind:"partial-targets",omittedCount:causes.length,causes:uniqueCauses(causes)}]:[];
};

const resolvedResult = (
  set: RevealableSet,
  degradations: readonly DslCanvasRevealDegradation[] = []
): DslCanvasRevealResult => {
  const primaryRuntimeElementId = set.ids[0];
  return primaryRuntimeElementId
    ? {
        status: "resolved",
        runtimeElementIds: set.ids,
        primaryRuntimeElementId,
        degradations
      }
    : { status: "failed", reason: "no-revealable-runtime-target" };
};

/** Expand an authored declaration through the current frame's actual
 * generated roster, in compiler declaration and canonical ordinal order.
 * A semantic occurrence or ordinary owner fallback does not use this path. */
export const resolveGeneratedDeclarationReveal = ({
  candidates, evaluation, index, eligibility, selectedIds, unavailableCount=0
}: {
  candidates: readonly RuntimeCandidate[];
  evaluation: EvaluationResult;
  index: GeneratedCanvasSelectionIndex;
  eligibility: GeneratedCanvasSelectionIndex;
  selectedIds?:ReadonlySet<ElementId>;
  unavailableCount?:number;
}): GeneratedRevealRuntimeResolution => {
  const roster: GeneratedRevealRosterEntry[] = Array.from({length: unavailableCount}, () => ({kind:"omitted", cause:"runtime-target-unavailable"}));
  const members: CanvasSelectionMember[] = [];
  const seenTemplates = new Set<ElementId>(), seenIds = new Set<ElementId>();
  const causes: DslCanvasRevealRuntimeOmissionCause[] = [];
  let omittedCount = unavailableCount;
  if(unavailableCount)causes.push("runtime-target-unavailable");
  const omit = (cause: DslCanvasRevealRuntimeOmissionCause, admitted = false) => {
    omittedCount++; causes.push(cause);
    if (!admitted) roster.push({kind:"omitted",cause});
  };
  const byTemplate=new Map<ElementId,Array<{row:ForGroupGeneratedRow;ordinal:number}>>();
  for(const item of generatedOccurrenceRowsWithOrdinals(evaluation.forGroupGeneratedRows)){
    const list=byTemplate.get(item.row.templateElementId)??[];
    list.push(item);byTemplate.set(item.row.templateElementId,list);
  }
  for (const template of candidates) {
    if (!template) { omit("runtime-target-unavailable"); continue; }
    if (seenTemplates.has(template)) continue;
    seenTemplates.add(template);
    const templateRoster = (byTemplate.get(template)??[]).filter(({row})=>!selectedIds||selectedIds.has(row.generatedElementId));
    if (!templateRoster.length) { if(!selectedIds)omit("runtime-target-unavailable"); continue; }
    for (const {row,ordinal} of templateRoster) {
      const id = row.generatedElementId;
      const exact = index.get(id), visible = eligibility.get(id);
      if (evaluation.effectiveEnabledElementIds?.has(id)===false) { omit("disabled"); continue; }
      if (!exact || exact.templateElementId!==template || exact.ordinal!==ordinal) {
        omit("runtime-target-unavailable"); continue;
      }
      // A mismatched published visibility token is a stale frame, never a
      // layer-only omission. A hidden row can carry no selection token at all.
      if (visible && (visible.frame!==exact.frame || visible.templateElementId!==template || visible.ordinal!==ordinal)) {
        omit("runtime-target-unavailable"); continue;
      }
      if (seenIds.has(id)) continue;
      seenIds.add(id);
      roster.push({kind:"candidate",id});
      if (!visible || !visible.visibilityToken) { omit("hidden", true); continue; }
      members.push({...visible,kind:"generated"});
    }
  }
  const ids=members.flatMap(member=>member.kind==="generated"?[member.generatedElementId]:[]);
  const set={ids,omittedCount,causes:uniqueCauses(causes)};
  const partial=partialDegradation(set);
  return {result:resolvedResult(set,partial?[partial]:[]),members,roster};
};

/** Actual native reads are admitted only in the current accepted Canvas
 * frame. The native receipt owns the index result, and the presentation
 * owner still owns visibility and atomic selection tokens. */
export const resolveGeneratedOccurrenceReveal = ({
  receipt,input,evaluation,index,eligibility
}:{
  receipt:GeneratedOccurrenceRevealReceipt;input:EvaluateDocumentInput;evaluation:EvaluationResult;
  index:GeneratedCanvasSelectionIndex;eligibility:GeneratedCanvasSelectionIndex;
}):GeneratedRevealRuntimeResolution=>{
  const reject=():GeneratedRevealRuntimeResolution=>({result:{status:"failed",reason:"no-revealable-runtime-target"},members:[],roster:[]});
  const prepared=prepareGeneratedOccurrenceInputInspection(receipt.proof,input);
  const native=parseGeneratedOccurrenceInputInspectionResult(receipt.native);
  if(!prepared||prepared.inspectionSelector?.mode!=="generatedOccurrenceInputs"||
     !native||!equalFinite(native.selector,prepared.inspectionSelector.selector)||native.status==="unavailable")return reject();
  const rows=evaluation.forGroupGeneratedRows??[];
  if(rows.length>20_000)return reject();
  const byId=new Map(rows.map(row=>[row.generatedElementId,row]));
  if(byId.size!==rows.length)return reject();
  const selected=new Set<ElementId>();
  const expected=new Map<string,readonly {templateForGroupId:string;iterationIndex:number}[]>();
  const contexts=new Map<string,(typeof rows)[number][]>();
  for(const row of rows){
    const list=contexts.get(row.templateElementId)??[];
    list.push(row);contexts.set(row.templateElementId,list);
  }
  const localAddressIndexes=new Set<number>();
  const exactLocalKey=(addressIndex:number,versionId:string,path:readonly {templateForGroupId:string;iterationIndex:number}[])=>
    JSON.stringify([addressIndex,JSON.stringify([versionId,path.map(step=>step.iterationIndex)])]);
  for(const [addressIndex,address] of receipt.proof.addresses.entries()){
    const addressWire=prepared.inspectionSelector.selector.addresses[addressIndex];
    const carry=addressWire?.carryVersion;
    const owners=carry?.loopOwners??addressWire?.scalarVersion?.loopOwners??addressWire?.geometryValue?.frameOwners.map(templateForGroupId=>({templateForGroupId}));
    if(owners&&(carry||owners.length)){
      localAddressIndexes.add(addressIndex);
      // Actual native frame census, including scalar-only iterations. The
      // exact current wire proves each lexical loop owner; require every
      // independently available Canvas occurrence prefix too.
      const matches=(path:readonly {templateForGroupId:string;iterationIndex:number}[])=>path.length>=owners.length&&
        owners.every((owner,i)=>owner.templateForGroupId===path[i]?.templateForGroupId);
      const registered=native.executionContexts?.filter(row=>row.addressIndex===addressIndex)??[];
      if(!registered.length&&!native.unavailableAddresses?.includes(addressIndex))return reject();
      for(const item of registered){
        const path=item.consumerOccurrencePath;
        const key=exactLocalKey(addressIndex,address.consumerTemplateId,path);
        if(path.length!==owners.length||!matches(path)||key!==JSON.stringify([addressIndex,item.runtimeConsumerId])||
          expected.has(key))return reject();
        expected.set(key,path);
      }
      if(carry?.phase!=="seed")for(const row of rows)if(matches(row.occurrencePath)&&!expected.has(exactLocalKey(addressIndex,address.consumerTemplateId,row.occurrencePath.slice(0,owners.length))))return reject();
      if(expected.size>20_000)return reject();
      continue;
    }
    const consumers=address.scalarVersion||address.geometryValue?undefined:contexts.get(address.consumerTemplateId);
    if(consumers?.length){
      for(const row of consumers)expected.set(JSON.stringify([addressIndex,row.generatedElementId]),row.occurrencePath);
    }else expected.set(JSON.stringify([addressIndex,address.consumerTemplateId]),[]);
    if(expected.size>20_000)return reject();
  }
  if(expected.size!==native.rows.length)return reject();
  let omitted=native.unavailableAddresses?.length??0;
  for(const item of native.rows){
    const address=receipt.proof.addresses[item.addressIndex];
    const key=JSON.stringify([item.addressIndex,item.runtimeConsumerId]);
    const path=expected.get(key);
    if(!address||!path||!equalFinite(path,item.consumerOccurrencePath))return reject();
    expected.delete(key);
    if(item.status==="unavailable"){omitted++;continue;}
    const target=byId.get(item.generatedElementId);
    const consumerReady=address.geometryValue
      ? localAddressIndexes.has(item.addressIndex)||evaluation.computedGeometryValues?.has(address.consumerTemplateId as import("@nuinuicad/nui-language").GeometryValueOccurrenceKey)
      : address.publicExport
      ? evaluation.instanceBaseGeometry?.get(address.consumerTemplateId)?.some(geometry=>geometry.elementId===item.generatedElementId)&&
        !!target&&target.occurrencePath.length>=path.length&&path.every((step,i)=>equalFinite(step,target.occurrencePath[i]))
      : localAddressIndexes.has(item.addressIndex)?true:address.scalarVersion
      ? evaluation.computedScalarBindingVersions?.get(item.runtimeConsumerId)?.status==="executed"
      : evaluation.computedGeometry.has(item.runtimeConsumerId);
    if(!consumerReady||!target||target.templateElementId!==address.targetTemplateId||
       !equalFinite(target.occurrencePath,item.targetOccurrencePath))return reject();
    selected.add(item.generatedElementId);
  }
  return resolveGeneratedDeclarationReveal({candidates:receipt.proof.addresses.map(a=>a.targetTemplateId),
    selectedIds:selected,unavailableCount:omitted,evaluation,index,eligibility});
};

/**
 * Applies the current Canvas presentation and selection rules to an already
 * projected statement-owner candidate set.
 */
export const queryDslCanvasRevealRuntimeStatementOwner = ({
  candidates,
  ...presentation
}: DslCanvasRevealRuntimePresentationInput & {
  candidates: readonly RuntimeCandidate[];
}): DslCanvasRevealResult => {
  const ownerSet = filterRevealable({ candidates, ...presentation });
  if (ownerSet.ids.length === 0) return { status: "failed", reason: "no-revealable-runtime-target" };
  const partial = partialDegradation(ownerSet);
  return resolvedResult(ownerSet, partial ? [partial] : []);
};

export const canvasRevealSemanticResolutionCause = (
  semantic: DslCanvasRevealSemanticTarget,
  compiled: Pick<DslCanvasRevealRuntimeInput["compiled"], "diagnostics">
): DslRevealRuntimeSemanticProjection["unresolvedCause"] => {
  const ambiguous = compiled.diagnostics.some((diagnostic) =>
    diagnostic.statementIndex === semantic.sourceStatementIndex &&
    diagnostic.code?.includes("ambiguous")
  );
  return ambiguous ? "ambiguous" : "unresolved";
};

const ownerFallback = ({
  semantic,
  cause,
  ownerSourceStatementIndex,
  ownerCandidates,
  input
}: {
  semantic: DslCanvasRevealSemanticTarget;
  cause: DslCanvasRevealOwnerFallbackCause;
  ownerSourceStatementIndex: number | null;
  ownerCandidates: readonly RuntimeCandidate[];
  input: DslCanvasRevealRuntimePresentationInput;
}): DslCanvasRevealResult => {
  if (ownerSourceStatementIndex === null) return { status: "failed", reason: "no-revealable-runtime-target" };
  const ownerSet = filterRevealable({
    candidates: ownerCandidates,
    elements: input.elements,
    effectiveVisibleElementIds: input.effectiveVisibleElementIds,
    effectiveEnabledElementIds: input.effectiveEnabledElementIds,
    selectionEligibleElementIds: input.selectionEligibleElementIds
  });
  if (ownerSet.ids.length === 0) return { status: "failed", reason: "no-revealable-runtime-target" };

  const degradations: DslCanvasRevealDegradation[] = [{
    kind: "owner-fallback",
    cause,
    referenceText: semantic.referenceText
  }];
  const partial = partialDegradation(ownerSet);
  if (partial) degradations.push(partial);
  return resolvedResult(ownerSet, degradations);
};

/** Applies the same reference precedence and owner fallback to local and
 * host-projected candidates, using the current Canvas presentation. */
export const queryDslCanvasRevealRuntimeSemantic = (
  target: Extract<DslCanvasRevealSourceTarget, { kind: "semantic" }>,
  projection: DslRevealRuntimeSemanticProjection,
  input: DslCanvasRevealRuntimePresentationInput
): DslCanvasRevealResult => {
  const { semantic, ownerSourceStatementIndex } = target;
  const fallback = (cause: DslCanvasRevealOwnerFallbackCause) => ownerFallback({
    semantic, cause, ownerSourceStatementIndex, ownerCandidates: projection.ownerCandidates, input
  });
  if (!hasExactSemanticTarget(semantic)) {
    return fallback(projection.unresolvedCause);
  }
  const semanticSet = filterRevealable({ ...input, candidates: projection.candidates });
  if (semanticSet.ids.length > 0) {
    const partial = partialDegradation(semanticSet);
    return resolvedResult(semanticSet, partial ? [partial] : []);
  }
  return fallback(semanticSet.causes[0] ?? "runtime-target-unavailable");
};

/** Expands a local Reveal source target into the current materialized runtime set. */
export const queryDslCanvasRevealRuntimeTarget = (
  input: DslCanvasRevealRuntimeInput
): DslCanvasRevealResult => {
  if (input.target.kind === "container-declaration") return { status: "failed", reason: "no-revealable-runtime-target" };
  const projection = projectDslRevealRuntimeTarget(input);
  if (input.target.kind === "statement-owner") {
    return queryDslCanvasRevealRuntimeStatementOwner({ ...input, candidates: projection.candidates });
  }
  const unresolvedCause = !hasExactSemanticTarget(input.target.semantic)
    ? canvasRevealSemanticResolutionCause(input.target.semantic, input.compiled)
    : "unresolved";
  return queryDslCanvasRevealRuntimeSemantic(input.target, { ...projection, unresolvedCause }, input);
};
