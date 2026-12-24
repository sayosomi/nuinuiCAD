import { decodeRuntimePublicationWithLegacyCardinality } from "../geometry/runtimePublicationEvidence";
import {
  numericVacancyDraftSourceAt,numericVacancyReplacementMatches,numericDraftSourceDiagnosticsRetained,completedStageHeaderSourceForTarget, bindingIdForStableStatementId, moduleScalarBindingIdFor, staticModuleOccurrencesFor, geometryValueOccurrenceKey, geometryValueProgramDependencies, typedDependencyEndpointId, geometryLineConsumerPolicyFor, getParameterDefinitions, getParameterValue, completedModuleArgumentSourceAt, moduleArgumentDraftSourceAt, generatedDraftReferenceSourceAt, completedGeneratedReferenceSourceAt, generatedReferenceSourceForAnchor, generatedMemberCensus, queryDslReferencePickTarget, completedPureConstructionSourceAt, pureConstructionDraftSourceAt, pureConstructionDraftReplacementMatches, occupiedImmutableGeometryReferenceSource, occupiedConstructionPickSource, ordinaryConstructionDraftReplacementMatches, ordinaryConstructionDraftOwnerAt, ordinaryConstructionDraftSource, sourceOwnerForRuntimeElementId, structuredAuthoredPickScope, structuredPickScope, structuredReplacementMatches, type CompiledDslDocument, type DslReferencePickTarget
} from "@nuinuicad/nui-language";
import { isLastGoodDslDocument, type LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { evaluateElements } from "../geometry/evaluate";
import { evaluationResultToPayload } from "../geometry/evaluationPayload";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { finiteArithmeticPublicationMatches, sameConstructionPublication, witnessedArithmeticSanityMatches } from "../geometry/runtimeArithmeticPublication";
import { prepareRustEvaluation, type PreparedRustEvaluation, type RustEvaluationTransport } from "../geometry/rustEvaluationRunner";
import { runtimeGeometryStagePublication } from "../geometry/runtimeGeometryStagePublication";
import { equalFinite } from "../geometry/runtimePublicationEquality";
import { geometryValuePoint } from "../geometry/geometryValueKernels";
import { isModuleGeometryInterfaceAssignable } from "@nuinuicad/nui-language";
import type { EvaluationResult } from "../types/geometry";
import { releasedDraftPublicationsMatch } from "./referencePickMeasurementReceipt";
import { affectedRuntimeFromSeeds, retainedAffectedRuntimeMatches } from "./referencePickRuntimeRetention";
import { retainedStageReaderInputsMatch, ownedRuntimeValueSeeds, authoredImmutableValueKeys, generatedOccurrenceTemplateIndex, runtimeBindingPublicationPlan } from "../geometry/runtimePublicationOwners";
import { exactRuntimePublicationsMatch, lineMetricWitnessFamily, prepareNumericRuntimePublicationProof } from "./referencePickNumericPublication";

export const isConstructionDraftGraphPick = (compiled: CompiledDslDocument, target: DslReferencePickTarget) => {
  if(numericVacancyDraftSourceAt(compiled,target)||moduleArgumentDraftSourceAt(compiled,target)||generatedDraftReferenceSourceAt(compiled,target)||ordinaryConstructionDraftOwnerAt(compiled,target)||pureConstructionDraftSourceAt(compiled,target))return true;
  const statement = compiled.statements[target.sourceAnchor.statementIndex];
  const slot = compiled.graphUnassignedReferenceTargets?.get(target.sourceAnchor.statementIndex)?.find(item =>
    item.range.from === target.range.from && item.range.to === target.range.to);
  return !!slot?.structuredSlot&&!slot.parameterMeasurement&&statement?.kind==="element"&&
    ((slot.structuredSlot.field==="point"||slot.structuredSlot.field===undefined)&&statement.attrs.some(attr=>attr.key===slot.label&&attr.value.startsWith("["))||
      slot.structuredSlot.field==="lengthReceiver"&&statement.type==="text"&&slot.label==="text");

};

/** Compatibility name for the existing structured Pick wire boundary. */
export const decodeStructuredPickPayload = decodeRuntimePublicationWithLegacyCardinality;

export const evaluateStructuredPick = async (prepared: PreparedRustEvaluation, transport: RustEvaluationTransport) =>
  decodeStructuredPickPayload(await transport(prepared.input));

const optionsFor = (compiled: LastGoodDslDocument) => buildEvaluationOptions({
  compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex
});

/** Newly released immutable paths can expose the same terminal drawing
 * through both its value and drawable publication. A redundant tangent on
 * a straight-segment path is arithmetic metadata, not an identity witness.
 * Admit the existing independent-construction arithmetic bound only after
 * proving the whole value/drawable observer closure is terminal, every
 * non-angle field is exact, and the native value is exactly its own native
 * drawable. No tolerance applies to retained rows or actual readers. */
const terminalReleasedValuePublicationMatches=(compiled:LastGoodDslDocument,expected:EvaluationResult,native:EvaluationResult,
  previouslyExcluded:ReadonlySet<string>)=>{
  const old=expected.computedGeometryValues,next=native.computedGeometryValues;
  const graph=compiled.typedDependencyGraph;
  if(!old||!next||!graph||old.size!==next.size)return false;
  for(const [key,row] of old){
    const actual=next.get(key);if(!actual)return false;
    if(equalFinite(row,actual))continue;
    const expectedValue=row.value,value=actual.value;
    if(expectedValue.kind!=="offsetLine"||value.kind!=="offsetLine"||!equalFinite(row.occurrence,actual.occurrence)||
       !previouslyExcluded.has(row.occurrence.sourceStatementId)||row.occurrence.mappedMemberIndex!==undefined||row.occurrence.runtimeGeneration!==undefined||
       value.segments.some(segment=>segment.kind!=="line"))return false;
    const {startTangentAngleDeg:start,endTangentAngleDeg:end,...body}=value;
    const {startTangentAngleDeg:expectedStart,endTangentAngleDeg:expectedEnd,...expectedBody}=expectedValue;
    if(!equalFinite(body,expectedBody)||start===null||end===null||expectedStart===null||expectedEnd===null||
       !finiteArithmeticPublicationMatches(expectedStart,start)||!finiteArithmeticPublicationMatches(expectedEnd,end))return false;
    const entries=compiled.geometryValueProgram?.filter(entry=>geometryValueOccurrenceKey(entry.occurrence)===key)??[];
    const entry=entries[0];if(entries.length!==1||!entry||entry.lazy||entry.declaredInterfaceType!=="path"||entry.sourceStatementId!==row.occurrence.sourceStatementId)return false;
    const owners=compiled.document.elements.filter(element=>{
      const owner=sourceOwnerForRuntimeElementId(compiled,element.id);
      return element.type==="materializedPath"&&owner?.sourceStatementId===entry.sourceStatementId&&owner.sourceStatementIndex===entry.sourceStatementIndex&&
        (!owner.sourceDocumentId||owner.sourceDocumentId===compiled.moduleRuntimeContext?.rootDocumentId)&&
        equalFinite(owner.origin?.runtimeInstancePath??[],row.occurrence.instancePath);
    });
    const owner=owners[0];if(owners.length!==1||!owner)return false;
    const queue=["geometry-value:"+key,"element:"+owner.id],seen=new Set(queue);
    const moduleAggregates=new Set((compiled.moduleMaterialization?.instanceBaseGeometrySnapshots??[])
      .filter(snapshot=>snapshot.descendantIds.includes(owner.id)).map(snapshot=>"module-occurrence:"+snapshot.instanceId));
    // Traverse actual reverse edges including aggregate and stage aliases.
    // A scalar, other drawable, another immutable value, or runtime effect
    // is an observer, even if it happened not to change on this input.
    for(let i=0;i<queue.length;i++)for(const edge of graph.reverseByEndpointId.get(queue[i]!)??[]){
      if(edge.reason||edge.requiredness==="conditional")return false;
      const from=edge.from,endpoint=typedDependencyEndpointId(from);
      if(from.kind==="element"&&from.id===owner.id||from.kind==="module-occurrence"&&moduleAggregates.has(from.id)||
         from.kind==="geometry-stage"&&from.ownerId===owner.id&&from.stagePath.length===1&&["base","final"].includes(from.stagePath[0]!)){
        if(!seen.has(endpoint)){seen.add(endpoint);queue.push(endpoint);}
      }else return false;
    }
    const point=(p:{x:number;y:number}|null)=>p&&({x:p.x,y:p.y});
    const drawable=native.computedGeometry.get(owner.id);
    if(drawable?.kind!=="offsetLine"||drawable.segments.some(segment=>segment.kind!=="line"))return false;
    const projected={kind:drawable.kind,start:point(drawable.start),end:point(drawable.end),closed:drawable.closed,length:drawable.length,
      segments:drawable.segments.map(segment=>segment.kind==="line"?{kind:segment.kind,start:point(segment.start),end:point(segment.end),length:segment.length}:null),
      startTangentAngleDeg:drawable.startTangentAngleDeg,endTangentAngleDeg:drawable.endTangentAngleDeg};
    if(!equalFinite(value,projected))return false;
  }
  return true;
};

/** The concrete final/base publications of an untransformed drawable
 * are the same native row. Arithmetic parity cannot authorize a native
 * frame which contradicts itself, even before an independent witness. */
const nativeModuleBaseCopiesMatch=(compiled:LastGoodDslDocument,native:EvaluationResult)=>{
  const transformed=new Set(compiled.typedDependencyGraph?.transformationPlans.flatMap(plan=>plan.ownerIds));
  return [...native.instanceBaseGeometry?.values()??[]].every(rows=>rows.every(row=>
    transformed.has(row.elementId)||equalFinite(row,native.computedGeometry.get(row.elementId))));
};

// Check construction arithmetic against the independent reference kernel.
// Exact key sets, runtime status and native-to-native retention are separate.
const frameMatches = (compiled: LastGoodDslDocument, native: EvaluationResult, module: boolean, previouslyExcluded?:ReadonlySet<string>,reference?:EvaluationResult) => {
  const expected = reference??evaluateElements(compiled.document.elements, optionsFor(compiled));
  const matches = <T>(reference: ReadonlyMap<string, T> | undefined, actual: ReadonlyMap<string, T> | undefined) =>
    reference && actual ? reference.size === actual.size && [...reference].every(([id, row]) =>
      actual.has(id) && sameConstructionPublication(row, actual.get(id))) : reference === actual;
  if (module) {
    if (!matches(expected.instanceBaseGeometry, native.instanceBaseGeometry)) return false;
    if(!nativeModuleBaseCopiesMatch(compiled,native))return false;
  }
  const valuesMatch=equalFinite(expected.computedGeometryValues,native.computedGeometryValues)||!!previouslyExcluded&&terminalReleasedValuePublicationMatches(compiled,expected,native,previouslyExcluded);
  return valuesMatch&&matches(expected.computedGeometry, native.computedGeometry) &&
    matches(expected.preMutationGeometry, native.preMutationGeometry) &&
    matches(expected.mirrorCopyPreviews, native.mirrorCopyPreviews) &&
    exactRuntimePublicationsMatch({ ...expected, ...(module ? { instanceBaseGeometry: native.instanceBaseGeometry } : {}), computedGeometry: native.computedGeometry,
      preMutationGeometry: native.preMutationGeometry, mirrorCopyPreviews: native.mirrorCopyPreviews, computedGeometryValues:native.computedGeometryValues }, native);
};

export type StructuredRuntimeWitness=(compiled:LastGoodDslDocument,prepared:PreparedRustEvaluation)=>Promise<EvaluationResult|null>;

/** Exact native publication evidence comes from a second independently
 * rebuilt authoritative source graph, never from the first result.
 * The parity sanity check only admits arithmetic differences; unrelated
 * runtime decisions, owner roster and exact retention remain mandatory. */
const structuredFrameMatches=async(compiled:LastGoodDslDocument,prepared:PreparedRustEvaluation,native:EvaluationResult,
  current:()=>boolean,witness?:StructuredRuntimeWitness,previouslyExcluded?:ReadonlySet<string>,requireExactReference=false)=>{
  if(!current()||compiled.moduleMaterialization&&!nativeModuleBaseCopiesMatch(compiled,native))return false;
  const reference=evaluateElements(compiled.document.elements,optionsFor(compiled));
  if(requireExactReference?exactRuntimePublicationsMatch(reference,native):frameMatches(compiled,native,!!compiled.moduleMaterialization,previouslyExcluded,reference))return true;
  if(!witness)return false;
  if(reference.errors.length||native.errors.length||reference.geometryValueErrors?.length||native.geometryValueErrors?.length||
    !equalFinite(reference.conditionEvaluationTraces,native.conditionEvaluationTraces)||
    !equalFinite(reference.dependencyActivationSelections,native.dependencyActivationSelections)||
    !equalFinite(reference.conditionInactiveElementIds,native.conditionInactiveElementIds)||
    !equalFinite(reference.forGroupGeneratedRows,native.forGroupGeneratedRows)||
    !equalFinite(reference.moduleParameterOccurrences,native.moduleParameterOccurrences)||
    !equalFinite(reference.geometryMutationExecutions,native.geometryMutationExecutions)||
    !equalFinite(reference.effectiveDrawingModifierStrokes,native.effectiveDrawingModifierStrokes)||
    !equalFinite(reference.warnings,native.warnings)||
    !witnessedArithmeticSanityMatches({...evaluationResultToPayload(reference),labelPresentation:undefined},
      {...evaluationResultToPayload(native),labelPresentation:undefined}))return false;
  const checked=await witness(compiled,prepared);
  return !!checked&&current()&&equalFinite(native,checked);
};

const structuredPublicationBrand=Symbol("structured-runtime-publication");
const issuedStructuredPublications=new WeakSet<StructuredRuntimePublicationProof>();
export type StructuredRuntimePublicationProof={
  readonly [structuredPublicationBrand]:true;
  readonly compiled:LastGoodDslDocument;
  readonly native:EvaluationResult;
  readonly ownerIds:readonly string[];
  readonly usedWitness:boolean;
  readonly current?:()=>boolean;
};
export const structuredRuntimePublicationProofMatches=(proof:StructuredRuntimePublicationProof|undefined,compiled:LastGoodDslDocument,
  native:EvaluationResult,ownerIds:readonly string[])=>
  !!proof&&issuedStructuredPublications.has(proof)&&(!proof.current||proof.current())&&proof.compiled===compiled&&proof.native===native&&equalFinite(proof.ownerIds,ownerIds);
export const prepareStructuredRuntimePublicationProof=async(compiled:LastGoodDslDocument,prepared:PreparedRustEvaluation,
  native:EvaluationResult,ownerIds:readonly string[],current:()=>boolean,witness?:StructuredRuntimeWitness,
  evaluateLiteral?:(prepared:PreparedRustEvaluation)=>Promise<EvaluationResult>)=>{
  let usedWitness=false;
  if(!prepared.rustEligible||!current()||!nativeModuleBaseCopiesMatch(compiled,native))return null;
  const reference=evaluateElements(compiled.document.elements,optionsFor(compiled));
  if(lineMetricWitnessFamily(reference,native)&&ownerIds.every(id=>compiled.document.elements.some(element=>element.id===id))){
    if(!evaluateLiteral)return null;
    const literal=await prepareNumericRuntimePublicationProof(compiled,native,ownerIds,evaluateLiteral,current);
    if(!literal)return null;
    usedWitness=literal.usedWitness;
  }else if(!await structuredFrameMatches(compiled,prepared,native,current,
    witness?async(execution,input)=>{usedWitness=true;return witness(execution,input);}:undefined,undefined,true))return null;
  if(!current())return null;
  const proof:StructuredRuntimePublicationProof=Object.freeze({[structuredPublicationBrand]:true as const,compiled,native,ownerIds:Object.freeze([...ownerIds]),usedWitness});
  issuedStructuredPublications.add(proof);
  return proof;
};
/** Candidate-display receipt only. The extension Host has already obtained
 * an independently rebuilt, process-custody native frame and supplies its
 * live fence. This does not mint native transition authority or authorize a
 * Source write. The native custody and exact compiler input are checked
 * by the Host. Each consumer additionally proves its particular owner
 * publication; unrelated geometry errors do not disqualify that owner. */
export const prepareNativeStructuredCandidatePublication=(compiled:LastGoodDslDocument,prepared:PreparedRustEvaluation,
  native:EvaluationResult,ownerIds:readonly string[],current:()=>boolean):StructuredRuntimePublicationProof|null=>{
  if(!current()||!prepared.rustEligible)return null;
  const owners=new Set([...compiled.document.elements.map(element=>element.id),
    ...compiled.geometryValueProgram?.map(row=>geometryValueOccurrenceKey(row.occurrence))??[]]);
  if(!ownerIds.length||new Set(ownerIds).size!==ownerIds.length||ownerIds.some(id=>!owners.has(id)))return null;
  const proof:StructuredRuntimePublicationProof=Object.freeze({[structuredPublicationBrand]:true as const,compiled,native,
    ownerIds:Object.freeze([...ownerIds]),usedWitness:true,current});
  if(!current())return null;
  issuedStructuredPublications.add(proof);
  return proof;
};
export const exactStructuredRuntimePublicationMatches=(compiled:LastGoodDslDocument,native:EvaluationResult)=>
  nativeModuleBaseCopiesMatch(compiled,native)&&exactRuntimePublicationsMatch(evaluateElements(compiled.document.elements,optionsFor(compiled)),native);

/** One source edit affects every materialized call, including instances
 * outside the Example. Use the compiler's instance boundaries and paths,
 * never drawable names or the list of native rows as the expected count. */
const moduleReceiverPaths = (
  execution: LastGoodDslDocument, definitionId: string, examples: readonly string[],
  receivers: ReadonlySet<string>, withheld: boolean, exampleRuntimePaths?:readonly (readonly string[])[]
) => {
  const context = execution.moduleRuntimeContext;
  const materialization = execution.moduleMaterialization;
  if (!context?.valid || !materialization) return null;
  const missing = new Set(examples);
  const missingRuntime=new Set(exampleRuntimePaths?.map(path=>JSON.stringify(path))??[]);
  const seen = new Set<string>();
  const calls = new Map<string, readonly (readonly string[])[]>();
  for (const snapshot of materialization.instanceBaseGeometrySnapshots) {
    const instance = sourceOwnerForRuntimeElementId(execution, snapshot.instanceId)?.origin;
    if (instance?.moduleDefinitionIdentity?.documentId !== context.rootDocumentId ||
        instance.moduleDefinitionIdentity.localIdentity !== definitionId) continue;
    if (instance.kind !== "moduleInstance" || !instance.runtimeInstancePath ||
        !equalFinite(snapshot.instancePath, instance.runtimeInstancePath) || calls.has(snapshot.instanceId)) return null;
    calls.set(snapshot.instanceId, [instance.instancePath, instance.runtimeInstancePath]);
    if (exampleRuntimePaths&&instance.instancePath[0])missing.delete(instance.instancePath[0]);
    else if (instance.instancePath.length === 1 && instance.sourceDocumentId === context.rootDocumentId)missing.delete(instance.sourceStatementId);
    missingRuntime.delete(JSON.stringify(instance.runtimeInstancePath));
    const ids = snapshot.descendantIds.filter(id => receivers.has(id));
    if (ids.length !== (withheld ? 0 : 1)) return null;
    for (const id of ids) {
      const body = sourceOwnerForRuntimeElementId(execution, id)?.origin;
      if (seen.has(id) || body?.kind !== "moduleBody" || body.sourceDocumentId !== context.rootDocumentId ||
          body.moduleDefinitionIdentity?.documentId !== context.rootDocumentId ||
          body.moduleDefinitionIdentity.localIdentity !== definitionId ||
          !equalFinite(body.instancePath, instance.instancePath) ||
          !equalFinite(body.runtimeInstancePath, instance.runtimeInstancePath)) return null;
      seen.add(id);
    }
  }
  return !missing.size&&!missingRuntime.size && seen.size === receivers.size ? calls : null;
};

const retainedBasesMatch = (before: EvaluationResult, after: EvaluationResult,mayChange:(id:string)=>boolean=()=>false) => {
  const previous = before.instanceBaseGeometry, current = after.instanceBaseGeometry;
  if (!previous || !current || previous.size !== current.size) return false;
  for (const [id, rows] of previous) {
    const next = current.get(id);
    if (!next) return false;
    const retained = new Set(rows.map(row => row.elementId));
    const kept=next.filter(row=>retained.has(row.elementId));
    if(rows.length!==kept.length||rows.some((row,i)=>row.elementId!==kept[i]?.elementId||
      (!mayChange(row.elementId)&&!equalFinite(row,kept[i]))))return false;
  }
  return true;
};

/** Exact authored slot and projected execution owner proof, prior to
 * evaluating either frame. Shared by both completed and partial releases. */
export const constructionDraftRuntimePlan=(
  source:CompiledDslDocument,completed:CompiledDslDocument,target:DslReferencePickTarget,replacement:string
)=>{
  const draft = source.unassignedReferenceDraft;
  const before = draft?.compiled;
  const after = completed.unassignedReferenceDraft?.compiled ?? completed;
  const owner = target.sourceAnchor.statementId;
  const pure=pureConstructionDraftSourceAt(source,target);
  const ordinary=ordinaryConstructionDraftSource(source,target);
  const numeric=numericVacancyDraftSourceAt(source,target);
  const mixedNumericDraft=[...source.graphUnassignedReferenceTargets?.values()??[],...completed.graphUnassignedReferenceTargets?.values()??[]]
    .some(slots=>slots.some(slot=>slot.numericVacancy));
  if(mixedNumericDraft&&!numeric&&!numericDraftSourceDiagnosticsRetained(source,completed,target.range,replacement))return null;
  const authoredMatches=numeric?numericVacancyReplacementMatches(source,completed,target,replacement):pure?pureConstructionDraftReplacementMatches(source,completed,target,replacement):
    ordinary?ordinaryConstructionDraftReplacementMatches(source,completed,target,replacement):
    structuredReplacementMatches(source,completed,target,replacement);
  if (!draft || !before || !isLastGoodDslDocument(before) || !isLastGoodDslDocument(after) ||
      !draft.excludedStatementIds.has(owner) || !authoredMatches) return null;
  const ownedByTarget = (execution: LastGoodDslDocument, id: string) => {
    const origin = sourceOwnerForRuntimeElementId(execution, id);
    return origin?.sourceStatementId === owner && (!origin.origin?.sourceDocumentId ||
      origin.origin.sourceDocumentId === source.moduleRuntimeContext?.rootDocumentId);
  };
  if (before.document.elements.some(item => ownedByTarget(before, item.id))||
    (pure&&before.geometryValueProgram?.some(entry=>entry.sourceStatementId===owner))) return null;
  const scope = source.moduleRuntimeContext && structuredPickScope(source.moduleRuntimeContext,
    target.sourceAnchor.statementIndex, owner, source.graphUnassignedReferenceTargets?.get(target.sourceAnchor.statementIndex) ?? []);
  if (!scope) return null;
  const excluded = completed.unassignedReferenceDraft?.excludedStatementIds ?? new Set<string>();
  const receivers = after.document.elements.filter(item => ownedByTarget(after, item.id));
  if (scope.kind === "module") {
    const previous = moduleReceiverPaths(before, scope.definitionId, scope.calls, new Set(), true,"runtimePaths" in scope?scope.runtimePaths:undefined);
    const currentPaths = moduleReceiverPaths(after, scope.definitionId, scope.calls,
      new Set(receivers.map(item => item.id)), !!pure||!!numeric&&["typedDeclaration","extract"].includes(source.statements[target.sourceAnchor.statementIndex]?.kind??"")||excluded.has(owner),"runtimePaths" in scope?scope.runtimePaths:undefined);
    if (!previous || !currentPaths || !equalFinite(previous, currentPaths)) return null;
  }
  const initial = prepareRustEvaluation(before.document.elements, optionsFor(before));
  const final = prepareRustEvaluation(after.document.elements, optionsFor(after));
  if (!initial.rustEligible || !final.rustEligible) return null;
  return {draft,before,after,owner,pure,ordinary,numeric,scope,excluded,receivers,initial,final};
};

export const verifyConstructionDraftPickCompletion = async (
  source: CompiledDslDocument, completed: CompiledDslDocument, target: DslReferencePickTarget, replacement: string,
  evaluate: (prepared: PreparedRustEvaluation) => Promise<EvaluationResult>, current: () => boolean,witness?:StructuredRuntimeWitness
): Promise<boolean> => {
  if(moduleArgumentDraftSourceAt(source,target))return verifyModuleArgumentDraftPickCompletion(source,completed,target,replacement,evaluate,current,witness);
  if(generatedDraftReferenceSourceAt(source,target))return verifyGeneratedDraftPickCompletion(source,completed,target,replacement,evaluate,current,witness);
  const plan=constructionDraftRuntimePlan(source,completed,target,replacement);
  if(!plan||!current())return false;
  const {draft,before,after,initial,final}=plan;
  const kept = await evaluate(initial);
  if (!await structuredFrameMatches(before,initial,kept,current,witness)) return false;
  const result = await evaluate(final);
  if (!await structuredFrameMatches(after,final,result,current,witness,draft.excludedStatementIds)) return false;
  return constructionDraftRetainedPublicationsMatch(plan,completed,target,replacement,kept,result);
};

/** Operation-specific release ownership and retained comparison on actual
 * independently verified native frames, without cross-kernel numerics. */
export const constructionDraftRetainedPublicationsMatch=(
  plan:NonNullable<ReturnType<typeof constructionDraftRuntimePlan>>,completed:CompiledDslDocument,target:DslReferencePickTarget,
  replacement:string,kept:EvaluationResult,result:EvaluationResult
):boolean=>{
  const {draft,before,after,owner,pure,ordinary,numeric,scope,excluded,receivers,final}=plan;
  if (excluded.has(owner)) {
    return (!before.moduleMaterialization||retainedBasesMatch(kept,result))&&!receivers.length && equalFinite(draft.excludedStatementIds, excluded) &&
      exactRuntimePublicationsMatch(kept, result);
  }
  if(pure){
    const nextIndex=completed.statementMap?.statementIndexByStatementId?.get(owner);
    const nextTarget=nextIndex===undefined?null:queryDslReferencePickTarget({source:{normalizedSource:completed.spans.sourceMap.source,
      sourceRevision:completed.spans.sourceMap.sourceRevision},position:target.range.from,
      semantic:{compiled:completed,sourceRevision:completed.spans.sourceMap.sourceRevision}});
    const next=nextTarget&&completedPureConstructionSourceAt(completed,nextTarget);
    if(!nextTarget||next?.slotKind!=="pure"||next.statementId!==owner||next.label!==pure.label||
      (pure.structure==="list"&&pure.ordinal!==undefined?next.structure!=="list"||next.ordinal!==undefined:
        next.ordinal!==pure.ordinal||nextTarget.range.from!==target.range.from||nextTarget.range.to!==target.range.from+replacement.length)||
      !authoredImmutableValueKeys(after,final,owner,equalFinite))return false;
    const releasedPreviews=new Set(after.document.elements.filter(item=>{
      const id=sourceOwnerForRuntimeElementId(after,item.id)?.sourceStatementId;
      return item.type==="symmetricCopyLine"&&!!id&&draft.excludedStatementIds.has(id)&&!excluded.has(id);
    }).map(item=>item.id));
    const previews=new Map(result.mirrorCopyPreviews);
    for(const id of releasedPreviews)previews.delete(id);
    return equalFinite(kept.mirrorCopyPreviews,previews)&&
      (!before.moduleMaterialization||retainedBasesMatch(kept,result))&&
      releasedDraftPublicationsMatch(before,draft.excludedStatementIds,kept,after,excluded,final,result,equalFinite,
        releasedPreviews,undefined,undefined,completed,true);
  }
  if (!numeric&&(!receivers.length || (scope.kind !== "module" && receivers.length !== 1))) return false;
  const released=ordinary||numeric?after.document.elements.filter(item=>{
    const id=sourceOwnerForRuntimeElementId(after,item.id)?.sourceStatementId;
    return !!id&&draft.excludedStatementIds.has(id)&&!excluded.has(id);
  }):receivers;
  const previewIds = new Set(released.filter(item => item.type === "symmetricCopyLine").map(item => item.id));
  const previews = new Map(result.mirrorCopyPreviews);
  for (const id of previewIds) previews.delete(id);
  const mutationRoots=constructionDraftMutationSeeds(plan);
  if(!mutationRoots)return false;
  // A released mutation can change existing source lines and their readers.
  // The old and rebuilt compiler dependency closures must both admit the
  // retained change; every newly released publication still needs its census.
  const previousMutation=mutationRoots.length?affectedRuntimeFromSeeds(before,{elements:mutationRoots}):undefined;
  const nextMutation=mutationRoots.length?affectedRuntimeFromSeeds(after,{elements:mutationRoots}):undefined;
  if(mutationRoots.length&&(!previousMutation||!nextMutation))return false;
  const changed=previousMutation&&nextMutation?{before:previousMutation,after:nextMutation}:undefined;
  const keptPreviews=changed?!!kept.mirrorCopyPreviews&&kept.mirrorCopyPreviews.size===previews.size&&
    [...kept.mirrorCopyPreviews].every(([id,row])=>previews.has(id)&&
      (changed.before.elements.has(id)&&changed.after.elements.has(id)||equalFinite(row,previews.get(id)))):equalFinite(kept.mirrorCopyPreviews,previews);
  const baseRetained=!before.moduleMaterialization||retainedBasesMatch(kept,result,id=>!!changed?.before.elements.has(id)&&changed.after.elements.has(id));
  return keptPreviews && baseRetained &&
    releasedDraftPublicationsMatch(before, draft.excludedStatementIds, kept, after, excluded, final,
      result, equalFinite, previewIds, changed, undefined, completed, !!ordinary||!!numeric);
};

export const constructionDraftMutationSeeds=(plan:NonNullable<ReturnType<typeof constructionDraftRuntimePlan>>):readonly string[]|null=>{
  const {ordinary,numeric,after,before,draft,excluded}=plan;
  if(!ordinary&&!numeric)return [];
  const released=after.document.elements.filter(item=>{
    const id=sourceOwnerForRuntimeElementId(after,item.id)?.sourceStatementId;
    return !!id&&draft.excludedStatementIds.has(id)&&!excluded.has(id);
  });
  const mutations=constructionMutationTargets(after,released.map(item=>item.id));
  return mutations?[...mutations].filter(id=>before.document.elements.some(item=>item.id===id)):null;
};

/** Admission for completed static authored slots: the same Module scope
 * and direct Example roster as the structured hole path. */
const occupiedScope=(compiled:CompiledDslDocument,target:DslReferencePickTarget)=>{
  const slot=occupiedConstructionPickSource(compiled,target);
  if(!slot)return null;
  const context=compiled.moduleRuntimeContext;
  const scope=context?.valid&&context.graph.valid?
    structuredAuthoredPickScope(context,target.sourceAnchor.statementIndex,slot.statementId,true,true):null;
  if(!scope||scope.kind!==slot.scope.kind)return null;
  return {slot,scope};
};

export const isOccupiedConstructionGraphPick=(compiled:CompiledDslDocument,target:DslReferencePickTarget)=>
  !!occupiedScope(compiled,target);

/** The exact receiver roster is derived from authored ownership and every
 * graph materialization, shared by occupied input and completion receipts. */
export const occupiedConstructionReceiverIds=(execution:LastGoodDslDocument,target:DslReferencePickTarget)=>{
  const proof=occupiedScope(execution,target);
  if(!proof)return null;
  const {slot,scope}=proof;
  const receivers=execution.document.elements.filter(element=>{
    const owner=sourceOwnerForRuntimeElementId(execution,element.id);
    return owner?.sourceStatementId===slot.statementId&&element.type===slot.type&&
      (scope.kind==="module"?owner.kind==="moduleBody"&&owner.sourceDocumentId===execution.moduleRuntimeContext?.rootDocumentId&&
        owner.origin?.moduleDefinitionIdentity?.localIdentity===scope.definitionId:owner.kind==="ordinary");
  }).map(element=>element.id);
  if(!receivers.length||new Set(receivers).size!==receivers.length)return null;
  let paths:ReturnType<typeof moduleReceiverPaths>|undefined;
  if(scope.kind==="module"){
    paths=moduleReceiverPaths(execution,scope.definitionId,scope.calls,new Set(receivers),false,
      "runtimePaths" in scope?scope.runtimePaths:undefined);
    if(!paths)return null;
  }else if(receivers.length!==1)return null;
  return {receivers,paths};
};

/** A valid immutable value is an authored input, not a selected Canvas
 * drawable. Prove each receiver's exact lowered slot and native publication
 * before treating the old value as an empty UI selection. */
export const occupiedImmutableGeometryValueReceipt=(compiled:LastGoodDslDocument,target:DslReferencePickTarget,
  native:EvaluationResult,publicationProof?:StructuredRuntimePublicationProof|null,memberOrdinal?:number)=>{
  // Null records a failed Host publication proof; it must never silently
  // become the direct-evaluation test/standalone proof route.
  if(publicationProof===null)return null;
  const source=occupiedImmutableGeometryReferenceSource(compiled,target,memberOrdinal);
  if(!source||source.slot.slotKind==="pureDraft"||native.errors.length||native.geometryValueErrors?.length)return null;
  const {slot,reference,value}=source;
  const pure=slot.slotKind==="pure";
  const receiverIds=pure?occupiedPureConstructionValueKeys(compiled,target):occupiedConstructionReceiverIds(compiled,target)?.receivers;
  if(!receiverIds?.length)return null;
  const options=optionsFor(compiled);
  const prepared=prepareRustEvaluation(compiled.document.elements,options);
  if(!prepared.rustEligible)return null;
  const witnessed=structuredRuntimePublicationProofMatches(publicationProof,compiled,native,receiverIds);
  const referenceFrame=witnessed?undefined:evaluateElements(compiled.document.elements,options);
  if(publicationProof!==undefined&&!witnessed)return null;
  if(referenceFrame&&(referenceFrame.errors.length||referenceFrame.geometryValueErrors?.length||
     !nativeModuleBaseCopiesMatch(compiled,native)||!exactRuntimePublicationsMatch(referenceFrame,native)))return null;
  const keys:string[]=[];
  for(const id of receiverIds){
    const ownerProgram=pure?compiled.geometryValueProgram?.find(row=>geometryValueOccurrenceKey(row.occurrence)===id):undefined;
    const origin=pure?undefined:sourceOwnerForRuntimeElementId(compiled,id)?.origin;
    const path=value.ownerModuleDefinitionStatementId===null?[]:pure?ownerProgram?.occurrence.instancePath:origin?.runtimeInstancePath;
    if(!path)return null;
    let canonical: {kind:"geometryValue";occurrence:import("@nuinuicad/nui-language").GeometryValueOccurrence;pointKey?:string;stagePath?:readonly string[]};
    if(pure){
      if(!ownerProgram||!native.computedGeometryValues?.has(geometryValueOccurrenceKey(ownerProgram.occurrence)))return null;
      const inputs=geometryValueProgramDependencies(ownerProgram).flatMap(dependency=>dependency.kind==="target"&&!dependency.guards.length&&
        dependency.target.kind==="geometryValue"&&dependency.target.occurrence.sourceStatementId===value.statementId&&
        equalFinite(dependency.target.occurrence.instancePath,path)&&dependency.target.pointKey===reference.pointKey?[dependency.target]:[]);
      if(!inputs.length||inputs.some(input=>!equalFinite(input,inputs[0])))return null;
      canonical=inputs[0]!;
      const key=geometryValueOccurrenceKey(canonical.occurrence);
      if(!compiled.typedDependencyGraph?.directByEndpointId.get("geometry-value:"+id)?.some(edge=>
        edge.to.kind==="geometry-value"&&edge.to.id===key&&!edge.reason&&edge.requiredness==="required"))return null;
    }else{
      if(!native.evaluatedElementIds?.has(id)||!native.computedGeometry.has(id)||!native.effectiveEnabledElementIds?.has(id))return null;
      const input=options.geometryInputTargetsByElementId?.get(id)?.get(slot.parameterKey);
      const rows=prepared.input.geometryInputTargets?.filter(row=>row.elementId===id)??[];
      const nativeSlots=rows[0]?.parameters.filter(row=>row.parameterKey===slot.parameterKey)??[];
      const lowered=nativeSlots[0]?.target;
      if(!input||!("kind" in input)||input.kind!=="geometryValue"||rows.length!==1||nativeSlots.length!==1||
         !lowered||!("kind" in lowered)||lowered.kind!=="geometryValue")return null;
      const {sourceText,...canonicalInput}=input;
      if(sourceText!==undefined&&sourceText.trim()!==compiled.spans.sourceMap.source.slice(target.range.from,target.range.to).trim()||
        !equalFinite(canonicalInput,lowered))return null;
      canonical=input;
    }
    if(canonical.occurrence.sourceStatementId!==value.statementId||
      !equalFinite(canonical.occurrence.instancePath,path)||canonical.occurrence.mappedMemberIndex!==undefined||
      canonical.occurrence.runtimeGeneration!==undefined||canonical.pointKey!==reference.pointKey||
      canonical.stagePath?.some(stage=>stage!=="final")||reference.stagePath?.some(stage=>stage!=="final"))return null;
    const key=geometryValueOccurrenceKey(canonical.occurrence);
    const program=compiled.geometryValueProgram?.filter(entry=>geometryValueOccurrenceKey(entry.occurrence)===key)??[];
    const loweredProgram=prepared.input.geometryValueProgram?.filter(entry=>geometryValueOccurrenceKey(entry.occurrence)===key)??[];
    const actual=native.computedGeometryValues?.get(key),independent=referenceFrame?.computedGeometryValues?.get(key);
    if(program.length!==1||loweredProgram.length!==1||program[0]!==loweredProgram[0]||
      program[0]!.lazy||program[0]!.sourceStatementId!==value.statementId||program[0]!.sourceStatementIndex!==value.statementIndex||
      program[0]!.declaredInterfaceType!==value.declaredInterfaceType||!actual||
      !equalFinite(actual.occurrence,canonical.occurrence)||!equalFinite(actual,actual)||(!witnessed&&!equalFinite(independent,actual)))return null;
    const actualInterface=canonical.pointKey?"point":value.declaredInterfaceType;
    if(!isModuleGeometryInterfaceAssignable(actualInterface,target.expectedGeometryInterface))return null;
    if(actualInterface==="point"){
      const point=geometryValuePoint(actual.value,canonical.pointKey);
      if(!point||!Number.isFinite(point.x)||!Number.isFinite(point.y))return null;
    }else if(actual.value.kind==="point")return null;
    keys.push(key);
  }
  return {statementId:slot.statementId,parameterKey:slot.parameterKey,receiverIds,valueKeys:keys};
};

/** In an incomplete pure owner there is deliberately no native receiver
 * yet. The occupied sibling must still resolve to a retained, fully
 * materialized immutable value across the exact authored calls. */
export const draftImmutableGeometryValueKeys=(authored:CompiledDslDocument,target:DslReferencePickTarget)=>{
  const source=occupiedImmutableGeometryReferenceSource(authored,target);
  const execution=authored.unassignedReferenceDraft?.compiled;
  if(source?.slot.slotKind!=="pureDraft"||!execution||!isLastGoodDslDocument(execution))return null;
  const keys=authoredImmutableValueKeys(execution,prepareRustEvaluation(execution.document.elements,optionsFor(execution)),source.value.statementId,equalFinite);
  return keys?{source,execution,keys}:null;
};

export const draftImmutableGeometryValuePublicationMatches=(authored:CompiledDslDocument,target:DslReferencePickTarget,native:EvaluationResult,
  publicationProof?:StructuredRuntimePublicationProof|null)=>{
  const receipt=draftImmutableGeometryValueKeys(authored,target);
  if(!receipt||publicationProof===null||native.errors.length||native.geometryValueErrors?.length)return false;
  const {source,execution,keys}=receipt;
  const witnessed=structuredRuntimePublicationProofMatches(publicationProof,execution,native,keys);
  if(publicationProof!==undefined&&!witnessed)return false;
  if(!witnessed&&!exactStructuredRuntimePublicationMatches(execution,native))return false;
  return keys.every(key=>{
    const row=native.computedGeometryValues?.get(key as ReturnType<typeof geometryValueOccurrenceKey>);
    if(!row||!equalFinite(row,row)||row.occurrence.sourceStatementId!==source.value.statementId||
      source.reference.stagePath?.some(stage=>stage!=="final"))return false;
    const type=source.reference.pointKey?"point":source.value.declaredInterfaceType;
    if(!isModuleGeometryInterfaceAssignable(type,target.expectedGeometryInterface))return false;
    if(type==="point")return !!geometryValuePoint(row.value,source.reference.pointKey);
    return row.value.kind!=="point";
  });
};

/** A pure constructor publishes a typed immutable row at every authored
 * static occurrence, including formal instances outside the Example. */
export const occupiedPureConstructionValueKeys=(execution:LastGoodDslDocument,target:DslReferencePickTarget)=>{
  const proof=occupiedScope(execution,target);
  if(!proof||proof.slot.slotKind!=="pure")return null;
  return authoredImmutableValueKeys(execution,prepareRustEvaluation(execution.document.elements,optionsFor(execution)),proof.slot.statementId,equalFinite);
};

/** Current native immutable publications, never a substitute shape at
 * the same coordinates, authorize the completed pure-owner start. */
export const occupiedPureConstructionPublicationMatches=(compiled:LastGoodDslDocument,target:DslReferencePickTarget,native:EvaluationResult,publicationProof?:StructuredRuntimePublicationProof|null)=>{
  const keys=occupiedPureConstructionValueKeys(compiled,target);
  if(!keys||native.errors.length||native.geometryValueErrors?.length||publicationProof===null)return false;
  const witnessed=structuredRuntimePublicationProofMatches(publicationProof,compiled,native,keys);
  if(publicationProof!==undefined&&!witnessed)return false;
  const reference=witnessed?undefined:evaluateElements(compiled.document.elements,optionsFor(compiled));
  return (!reference||!reference.errors.length&&!reference.geometryValueErrors?.length&&
    nativeModuleBaseCopiesMatch(compiled,native)&&exactRuntimePublicationsMatch(reference,native))&&keys.every(key=>{
    const actual=native.computedGeometryValues?.get(key as ReturnType<typeof geometryValueOccurrenceKey>);
    return !!actual&&equalFinite(actual,actual);
  });
};

/** A construction can modify existing source geometry in addition to its
 * own receiver (split and corner are examples). Derive its mutation inputs
 * from the canonical parameter consumer policy and required graph edges.
 * The union of old/new targets is necessary: replacement can restore an
 * old source as well as modify the new one. Never expand by native results. */
const constructionMutationTargets=(execution:LastGoodDslDocument,receivers:readonly string[])=>{
  const graph=execution.typedDependencyGraph;
  if(!graph)return null;
  const ids=new Set<string>();
  for(const receiver of receivers){
    const element=execution.document.elements.find(item=>item.id===receiver);
    if(!element)return null;
    const direct=graph.directByEndpointId.get("element:"+receiver)??[];
    for(const parameter of getParameterDefinitions(element)){
      if(geometryLineConsumerPolicyFor(element.type,parameter.key)!=="identityMutation")continue;
      const value=getParameterValue(element,parameter.key);
      const id=parameter.kind==="lineReference"&&typeof value==="string"?value:
        parameter.kind==="lineEndpointReference"&&value&&typeof value==="object"&&"lineId" in value&&typeof value.lineId==="string"?value.lineId:null;
      if(!id||id===receiver||!execution.document.elements.some(item=>item.id===id)||
         !direct.some(edge=>edge.kind==="geometry"&&!edge.reason&&edge.requiredness==="required"&&
           edge.to.kind==="geometry-stage"&&edge.to.ownerId===id&&
           equalFinite(edge.to.stagePath,["final"])&&edge.to.occurrenceIndex===undefined))return null;
      ids.add(id);
    }
  }
  return ids;
};

/** Exact immutable scalar owner across every static occurrence. */
const occupiedNumericBindingIds=(source:LastGoodDslDocument,completed:LastGoodDslDocument,slot:Extract<NonNullable<ReturnType<typeof occupiedScope>>["slot"],{slotKind:"numericBinding"}>,scope:NonNullable<ReturnType<typeof occupiedScope>>["scope"])=>{
    const ids=(execution:LastGoodDslDocument)=>{
      if(scope.kind!=="module")return [bindingIdForStableStatementId(slot.statementId)];
      const context=execution.moduleRuntimeContext;
      if(!context)return null;
      const paths=staticModuleOccurrencesFor(context,{documentId:context.rootDocumentId,localIdentity:scope.definitionId});
      const origins=[...execution.moduleMaterialization?.originByRuntimeElementId.values()??[]].filter(origin=>
        origin.kind==="moduleInstance"&&origin.moduleDefinitionIdentity?.documentId===context.rootDocumentId&&
        origin.moduleDefinitionIdentity.localIdentity===scope.definitionId);
      if(!paths.length||paths.length!==origins.length||paths.some(path=>origins.filter(origin=>
        origin.sourceDocumentId===path.instanceDocumentId&&origin.sourceStatementId===path.instanceId&&
        equalFinite(origin.instancePath,path.sourceInstancePath)&&equalFinite(origin.runtimeInstancePath,path.runtimeInstancePath)).length!==1))return null;
      return paths.map(path=>moduleScalarBindingIdFor(path.runtimeInstancePath,scope.definitionId,slot.statementId));
    };
    const old=ids(source),next=ids(completed);
    if(!old||!next||!equalFinite(old,next)||new Set(old).size!==old.length)return null;
    return old;
};

/** Completed structured and ordinary operands use the same independent frame proof as
 * released holes, but their existing receiver/dependents may change.
 * All other publications are retained exactly without geometry-name matching. */
export const verifyOccupiedConstructionPickCompletion = async (
  source:LastGoodDslDocument,completed:LastGoodDslDocument,target:DslReferencePickTarget,nextTarget:DslReferencePickTarget,
  evaluate:(prepared:PreparedRustEvaluation)=>Promise<EvaluationResult>,current:()=>boolean,witness?:StructuredRuntimeWitness
):Promise<boolean>=>{
  const beforeSource=occupiedScope(source,target),afterSource=occupiedScope(completed,nextTarget);
  if(!beforeSource||!afterSource||!equalFinite(beforeSource,afterSource))return false;
  const {slot,scope}=beforeSource;
  if(slot.slotKind==="stageHeader")return verifyOccupiedStageHeaderRuntimeCompletion(source,completed,target,nextTarget,evaluate,current,witness);
  if(slot.slotKind==="pure"){
    const old=occupiedPureConstructionValueKeys(source,target),next=occupiedPureConstructionValueKeys(completed,nextTarget);
    if(!old||!next||!equalFinite(old,next))return false;
    return verifyOccupiedReferenceRuntimeCompletion(source,completed,[],[],evaluate,current,[],witness,undefined,old);
  }
  if(slot.slotKind==="numericBinding"){
    const ids=occupiedNumericBindingIds(source,completed,slot,scope);
    return !!ids&&verifyOccupiedReferenceRuntimeCompletion(source,completed,[],[],evaluate,current,ids,witness);
  }
  if(slot.slotKind==="generated"||slot.slotKind==="numericGenerated")return verifyOccupiedGeneratedReferencePickCompletion(source,completed,target,nextTarget,evaluate,current,witness);
  const oldRoster=occupiedConstructionReceiverIds(source,target),newRoster=occupiedConstructionReceiverIds(completed,nextTarget);
  if(!oldRoster||!newRoster||!equalFinite(oldRoster,newRoster))return false;
  const oldReceivers=oldRoster.receivers,newReceivers=newRoster.receivers;
  return verifyOccupiedReferenceRuntimeCompletion(source,completed,oldReceivers,newReceivers,evaluate,current,[],witness);
};

/** Completed header edit changes a recipe's exact target roster and
 * corresponding plan only. Named inputs and other recipes remain owned by
 * their original source slots. Old/new target owners, not their drawables'
 * construction mutation inputs, seed the common retained-runtime closure. */
const occupiedStageHeaderPlan=(
  source:LastGoodDslDocument,completed:LastGoodDslDocument,target:DslReferencePickTarget,nextTarget:DslReferencePickTarget
)=>{
  const a=completedStageHeaderSourceForTarget(source,target),b=completedStageHeaderSourceForTarget(completed,nextTarget);
  if(!a||!b||a.source.statementId!==b.source.statementId||a.ordinal!==b.ordinal||
    a.source.occurrences.length!==b.source.occurrences.length||
    !equalFinite(a.source.slots.filter(slot=>slot.phase==="stagePoint").map(slot=>[slot.label,slot.source]),
      b.source.slots.filter(slot=>slot.phase==="stagePoint").map(slot=>[slot.label,slot.source])))return null;
  if(a.ordinal!==undefined&&(a.source.headers.length!==b.source.headers.length||
     a.source.headers.some((slot,index)=>index!==a.ordinal&&slot.source!==b.source.headers[index]?.source)))return null;
  const initial=prepareRustEvaluation(source.document.elements,optionsFor(source)),final=prepareRustEvaluation(completed.document.elements,optionsFor(completed));
  const before=initial.input.transformationRecipes,after=final.input.transformationRecipes;
  if(!initial.rustEligible||!final.rustEligible||!before||Array.isArray(before)||!("recipes" in before)||
     !after||Array.isArray(after)||!("recipes" in after))return null;
  const changed=new Map<string,typeof b.source.occurrences[number]>();
  const changedOwners=new Set<string>();
  for(const [index,old] of a.source.occurrences.entries()){
    const next=b.source.occurrences[index];
    if(!next||!equalFinite(old.occurrence,next.occurrence)||old.recipe.id!==next.recipe.id||
       !equalFinite({...old.recipe,targets:next.recipe.targets,recipeOwnerPath:next.recipe.recipeOwnerPath},next.recipe))return null;
    if(a.ordinal!==undefined&&old.recipe.targets.some((selector,i)=>i!==a.ordinal&&!equalFinite(selector,next.recipe.targets[i])))return null;
    for(const id of old.plan.ownerIds)if(!next.plan.ownerIds.includes(id))changedOwners.add(id);
    for(const id of next.plan.ownerIds)if(!old.plan.ownerIds.includes(id))changedOwners.add(id);
    changed.set(old.recipe.id,next);
  }
  if(!retainedStageReaderInputsMatch(source,completed,initial.input.elements,final.input.elements,changedOwners,equalFinite)||
     !equalFinite(before.recipes.map(recipe=>changed.get(recipe.id)?.recipe??recipe),after.recipes)||
     !equalFinite(before.dependencyPlans.map(plan=>changed.get(plan.recipeId)?.plan??plan),after.dependencyPlans)||
     !equalFinite(before.numericBindings,after.numericBindings))return null;
  const ids=[...new Set([...a.source.occurrences,...b.source.occurrences].flatMap(row=>row.plan.ownerIds))];
  const candidateOwners=b.source.occurrences.filter(row=>row.occurrence.pickVisible).flatMap(row=>row.recipe.targets.map(selector=>selector.ownerId));
  const plan=prepareOccupiedRuntimePlan(source,completed,ids,ids,[],true);
  const graph=source.typedDependencyGraph,nextGraph=completed.typedDependencyGraph;
  if(!graph||!nextGraph)return null;
  const targets=[...a.source.occurrences,...b.source.occurrences].flatMap(row=>row.recipe.targets);
  const endpointsFor=(g:typeof graph)=>targets.map(target=>{
    const path=[...target.stagePath,"final"];
    const endpoints=g.edges.flatMap(edge=>[edge.from,edge.to]).filter(endpoint=>endpoint.kind==="geometry-stage"&&endpoint.ownerId===target.ownerId&&
      endpoint.occurrenceIndex===target.occurrenceIndex&&equalFinite(endpoint.stagePath,path));
    const unique=new Map(endpoints.map(endpoint=>[typedDependencyEndpointId(endpoint),endpoint]));return unique.size===1?[...unique.values()][0]:undefined;
  });
  const endpoints=endpointsFor(graph),nextEndpoints=endpointsFor(nextGraph);
  if(endpoints.some(row=>!row)||nextEndpoints.some(row=>!row)||!equalFinite(endpoints,nextEndpoints))return null;
  const seeds={recipes:[...changed.keys()],endpoints:[...new Map(endpoints.map(endpoint=>[typedDependencyEndpointId(endpoint!),endpoint!])).values()]};
  return plan?{...plan,stage:{recipeIds:[...changed.keys()],seeds,
    validateBefore:(frame:EvaluationResult)=>candidateOwners.every(id=>frame.evaluatedElementIds?.has(id)&&
      frame.effectiveEnabledElementIds?.has(id)&&frame.effectiveVisibleElementIds?.has(id)),
    validateAfter:(frame:EvaluationResult)=>b.source.occurrences.every(({plan})=>plan.outputStages.every(stage=>
        runtimeGeometryStagePublication(frame,stage.ownerId,stage.stagePath,stage.occurrenceIndex)?.elementId===stage.ownerId))}}:null;
};

const verifyOccupiedStageHeaderRuntimeCompletion=async(
  source:LastGoodDslDocument,completed:LastGoodDslDocument,target:DslReferencePickTarget,nextTarget:DslReferencePickTarget,
  evaluate:(prepared:PreparedRustEvaluation)=>Promise<EvaluationResult>,current:()=>boolean,witness?:StructuredRuntimeWitness
)=>{
  const plan=occupiedStageHeaderPlan(source,completed,target,nextTarget);
  return !!plan&&verifyOccupiedReferenceRuntimeCompletion(source,completed,plan.seeds.elements,plan.seeds.elements,evaluate,current,[],witness,
    {stageHeader:true,validateBefore:plan.stage.validateBefore,validateAfter:plan.stage.validateAfter});
};

/** The source-specific proof supplies an exact runtime receiver roster.
 * Every occupied reference edit then uses the same native frame, mutation
 * input census and retained publication contract. */
const prepareOccupiedRuntimePlan=(
  source:LastGoodDslDocument,completed:LastGoodDslDocument,oldReceivers:readonly string[],newReceivers:readonly string[],
  bindingIds:readonly string[]=[],stageHeader=false,immutableValues:readonly string[]=[]
)=>{
  if((!oldReceivers.length&&!bindingIds.length&&!immutableValues.length)||!equalFinite(oldReceivers,newReceivers))return null;
  const oldMutationTargets=stageHeader?new Set<string>():constructionMutationTargets(source,oldReceivers);
  const newMutationTargets=stageHeader?new Set<string>():constructionMutationTargets(completed,newReceivers);
  if(!oldMutationTargets||!newMutationTargets)return null;
  const seeds=[...new Set([...oldReceivers,...oldMutationTargets,...newMutationTargets])];
  if(seeds.some(id=>!source.document.elements.some(item=>item.id===id)||
      !completed.document.elements.some(item=>item.id===id)))return null;
  const initial=prepareRustEvaluation(source.document.elements,optionsFor(source));
  const final=prepareRustEvaluation(completed.document.elements,optionsFor(completed));
  if(!initial.rustEligible||!final.rustEligible)return null;
  const oldValues=stageHeader?[]:ownedRuntimeValueSeeds(source,initial,oldReceivers,equalFinite);
  const newValues=stageHeader?[]:ownedRuntimeValueSeeds(completed,final,newReceivers,equalFinite);
  if(!oldValues||!newValues||!equalFinite(oldValues,newValues))return null;
  const versions:string[]=[];
  for(const id of bindingIds){
    const old=runtimeBindingPublicationPlan(source,initial,id),next=runtimeBindingPublicationPlan(completed,final,id);
    if(!old||!next||!old.linear||!next.linear||old.declaredType.kind!=="number"||next.declaredType.kind!=="number"||
      old.declarationId!==next.declarationId||!equalFinite(old.declaredType,next.declaredType))return null;
    versions.push(old.declarationId);
  }
  return {initial,final,seeds:{elements:seeds,values:[...oldValues,...immutableValues],bindings:bindingIds,versions}};
};

/** Paired compiler-owned construction slot plan (drawn or immutable).
 * Geometry list/knot members use the same actual receiver roster as a
 * direct argument; immutable construction slots use their value keys.
 * The Host executes
 * and verifies native frames separately; this plan grants no edit authority. */
export const occupiedConstructionTransitionPlan=(
  source:LastGoodDslDocument,completed:LastGoodDslDocument,target:DslReferencePickTarget,nextTarget:DslReferencePickTarget
)=>{
  const before=occupiedScope(source,target),after=occupiedScope(completed,nextTarget);
  if(!before||!after||!equalFinite(before,after))return null;
  if(before.slot.slotKind==="stageHeader"){
    const plan=occupiedStageHeaderPlan(source,completed,target,nextTarget);
    return plan?{...plan,seeds:plan.stage.seeds}:null;
  }
  if(before.slot.slotKind==="pure"){
    const a=occupiedPureConstructionValueKeys(source,target),b=occupiedPureConstructionValueKeys(completed,nextTarget);
    return a&&b&&equalFinite(a,b)?prepareOccupiedRuntimePlan(source,completed,[],[],[],false,a):null;
  }
  if(before.slot.slotKind==="generated"||before.slot.slotKind==="numericGenerated"){
    const plan=generatedOccupiedRuntimePlan(source,completed,target,nextTarget);
    return plan?prepareOccupiedRuntimePlan(source,completed,plan.oldReceivers,plan.newReceivers):null;
  }
  if(before.slot.slotKind==="numericBinding"){
    const ids=occupiedNumericBindingIds(source,completed,before.slot,before.scope);
    return ids?prepareOccupiedRuntimePlan(source,completed,[],[],ids):null;
  }
  if(before.slot.slotKind!=="ordinary"&&before.slot.slotKind!=="structured"&&before.slot.slotKind!=="numericProperty")return null;
  const a=occupiedConstructionReceiverIds(source,target),b=occupiedConstructionReceiverIds(completed,nextTarget);
  if(!a||!b||!equalFinite(a,b))return null;
  return prepareOccupiedRuntimePlan(source,completed,a.receivers,b.receivers);
};

const verifyOccupiedReferenceRuntimeCompletion=async(
  source:LastGoodDslDocument,completed:LastGoodDslDocument,oldReceivers:readonly string[],newReceivers:readonly string[],
  evaluate:(prepared:PreparedRustEvaluation)=>Promise<EvaluationResult>,current:()=>boolean,bindingIds:readonly string[]=[],witness?:StructuredRuntimeWitness,
  stageEdit?:{stageHeader:true;validateBefore:(evaluation:EvaluationResult)=>boolean;validateAfter:(evaluation:EvaluationResult)=>boolean},
  immutableValues:readonly string[]=[]
):Promise<boolean>=>{
  const plan=prepareOccupiedRuntimePlan(source,completed,oldReceivers,newReceivers,bindingIds,!!stageEdit,immutableValues);
  if(!plan||!current())return false;
  const {initial,final,seeds}=plan;
  const a=affectedRuntimeFromSeeds(source,seeds);
  const b=affectedRuntimeFromSeeds(completed,seeds);
  if(!a||!b)return false;
  const before=await evaluate(initial);
  if(!await structuredFrameMatches(source,initial,before,current,witness)||stageEdit&&!stageEdit.validateBefore(before))return false;
  const after=await evaluate(final);
  if(!await structuredFrameMatches(completed,final,after,current,witness)||stageEdit&&!stageEdit.validateAfter(after))return false;
  if(immutableValues.length&&(before.errors.length||after.errors.length||before.geometryValueErrors?.length||after.geometryValueErrors?.length||
    immutableValues.some(key=>!before.computedGeometryValues?.has(key as ReturnType<typeof geometryValueOccurrenceKey>)||
      !after.computedGeometryValues?.has(key as ReturnType<typeof geometryValueOccurrenceKey>))))return false;
  const oldRows=generatedOccurrenceTemplateIndex(source,before),newRows=generatedOccurrenceTemplateIndex(completed,after);
  if(!oldRows||!newRows)return false;
  const affected=(id:string)=>{const old=oldRows.get(id)?.templateElementId??id,next=newRows.get(id)?.templateElementId??id;return old===next&&a.elements.has(old)&&b.elements.has(next);};
  const retainPreviews=(old:EvaluationResult["mirrorCopyPreviews"],next:EvaluationResult["mirrorCopyPreviews"])=>{
    if(!old||!next)return old===next;
    return old.size===next.size&&[...old].every(([id,row])=>next.has(id)&&(affected(id)||equalFinite(row,next.get(id))));
  };
  const retainBases=(old:EvaluationResult["instanceBaseGeometry"],next:EvaluationResult["instanceBaseGeometry"])=>{
    if(!old||!next)return old===next;
    return old.size===next.size&&[...old].every(([id,rows])=>{
      const currentRows=next.get(id);
      return !!currentRows&&rows.length===currentRows.length&&rows.every((row,i)=>row.elementId===currentRows[i]?.elementId&&
        (affected(row.elementId)||equalFinite(row,currentRows[i])));
    });
  };
  return retainedAffectedRuntimeMatches(source,initial,before,completed,final,after,a,b,equalFinite,!!stageEdit)&&
    retainPreviews(before.mirrorCopyPreviews,after.mirrorCopyPreviews)&&
    retainBases(before.instanceBaseGeometry,after.instanceBaseGeometry)&&
    equalFinite(before.conditionInactiveElementIds,after.conditionInactiveElementIds);
};


/** The compiler, not the native result, owns every concrete call of the
 * selected authored Module instance. Include descendants and their readers
 * in the changed closure; formal and nested occurrences cannot go missing. */
const moduleArgumentReceivers=(execution:LastGoodDslDocument,target:DslReferencePickTarget,
  source:NonNullable<ReturnType<typeof completedModuleArgumentSourceAt>>)=>{
  const context=execution.moduleRuntimeContext,materialization=execution.moduleMaterialization;
  if(!context?.valid||!materialization||!context.graph.valid)return null;
  const root=context.documentFor(context.rootDocumentId);
  const instance=root?.moduleSemanticAnalysis.instancesByStatementId.get(target.sourceAnchor.statementId);
  if(!instance||instance.statementIndex!==target.sourceAnchor.statementIndex||
     instance.callee?.definitionIdentity?.documentId!==source.definitionId.documentId||
     instance.callee.definitionIdentity.localIdentity!==source.definitionId.localIdentity)return null;
  const caller=instance.callerModuleDefinitionIdentity;
  const snapshots=materialization.instanceBaseGeometrySnapshots;
  const parents=caller?snapshots.filter(snapshot=>{
    const origin=sourceOwnerForRuntimeElementId(execution,snapshot.instanceId)?.origin;
    return origin?.kind==="moduleInstance"&&origin.moduleDefinitionIdentity?.documentId===caller.documentId&&
      origin.moduleDefinitionIdentity.localIdentity===caller.localIdentity;
  }):[null];
  if(!parents.length)return null;
  const missing=new Set(source.exampleInstanceIds??[]);
  const missingRuntime=new Set(source.exampleRuntimePaths?.map(path=>JSON.stringify(path))??[]);
  const calls=new Map<string,readonly string[]>(),receivers=new Set<string>();
  for(const parent of parents){
    const parentOrigin=parent?sourceOwnerForRuntimeElementId(execution,parent.instanceId)?.origin:undefined;
    if(parent&&(!parentOrigin?.runtimeInstancePath||!equalFinite(parent.instancePath,parentOrigin.runtimeInstancePath)))return null;
    if(parentOrigin?.instancePath[0])missing.delete(parentOrigin.instancePath[0]);
    const parentPath=parentOrigin?.runtimeInstancePath??[];
    missingRuntime.delete(JSON.stringify(parentPath));
    const path=context.runtimePathForInstance(parentPath,instance);
    const authoredPath=[...parentOrigin?.instancePath??[],instance.statementId];
    const matched=snapshots.filter(snapshot=>equalFinite(snapshot.instancePath,path));
    const snapshot=matched.length===1?matched[0]:undefined;
    const owner=snapshot&&sourceOwnerForRuntimeElementId(execution,snapshot.instanceId);
    const origin=owner?.origin;
    if(!snapshot||owner?.kind!=="moduleInstance"||owner.sourceDocumentId!==context.rootDocumentId||
       owner.sourceStatementId!==instance.statementId||!origin||
       origin.moduleDefinitionIdentity?.documentId!==source.definitionId.documentId||
       origin.moduleDefinitionIdentity.localIdentity!==source.definitionId.localIdentity||
       !equalFinite(origin.instancePath,authoredPath)||!equalFinite(origin.runtimeInstancePath,path)||calls.has(snapshot.instanceId))return null;
    calls.set(snapshot.instanceId,snapshot.descendantIds);
    for(const id of [snapshot.instanceId,...snapshot.descendantIds]){
      if(receivers.has(id)||!execution.document.elements.some(el=>el.id===id))return null;
      receivers.add(id);
    }
  }
  return missing.size||missingRuntime.size?null:{calls,receivers:[...receivers]};
};

export const occupiedModuleArgumentTransitionOwners=(
  source:LastGoodDslDocument,completed:LastGoodDslDocument,target:DslReferencePickTarget,nextTarget:DslReferencePickTarget
)=>{
  const before=completedModuleArgumentSourceAt(source,target),after=completedModuleArgumentSourceAt(completed,nextTarget);
  if(!before||!after||target.sourceAnchor.statementId!==nextTarget.sourceAnchor.statementId||
     !equalFinite(before.definitionId,after.definitionId)||before.parameterIndex!==after.parameterIndex||
     before.label!==after.label||before.geometryInterface!==after.geometryInterface||before.multiplicity!==after.multiplicity||
     !equalFinite(before.exampleInstanceIds,after.exampleInstanceIds)||!equalFinite(before.exampleRuntimePaths,after.exampleRuntimePaths))return null;
  const oldReceivers=moduleArgumentReceivers(source,target,before),newReceivers=moduleArgumentReceivers(completed,nextTarget,after);
  if(!oldReceivers||!newReceivers||!equalFinite(oldReceivers.calls,newReceivers.calls))return null;
  return {oldReceivers,newReceivers};
};

export const verifyOccupiedModuleArgumentPickCompletion=async(
  source:LastGoodDslDocument,completed:LastGoodDslDocument,target:DslReferencePickTarget,nextTarget:DslReferencePickTarget,
  evaluate:(prepared:PreparedRustEvaluation)=>Promise<EvaluationResult>,current:()=>boolean,witness?:StructuredRuntimeWitness
):Promise<boolean>=>{
  const owners=occupiedModuleArgumentTransitionOwners(source,completed,target,nextTarget);
  return !!owners&&verifyOccupiedReferenceRuntimeCompletion(source,completed,owners.oldReceivers.receivers,owners.newReceivers.receivers,evaluate,current,[],witness);
};

/** One draft argument uses the same physical named binding as completed
 * arguments. Releasing its call also releases compiler-owned descendants,
 * not arbitrary new native rows. */
export const moduleArgumentDraftSourceReplacementMatches=(
  source:CompiledDslDocument,completed:CompiledDslDocument,target:DslReferencePickTarget,replacement:string
)=>{
  const opening=moduleArgumentDraftSourceAt(source,target);
  const afterExcluded=completed.unassignedReferenceDraft?.excludedStatementIds??new Set<string>();
  if(!opening)return null;
  const sourceText=completed.spans.sourceMap.source;
  const nextTarget=queryDslReferencePickTarget({source:{normalizedSource:sourceText,sourceRevision:completed.spans.sourceMap.sourceRevision},
    position:target.range.from,semantic:{compiled:completed,sourceRevision:completed.spans.sourceMap.sourceRevision}});
  const oldStatement=source.statements[target.sourceAnchor.statementIndex],newStatement=completed.statements[target.sourceAnchor.statementIndex];
  const slot=opening.slot,argument=slot.argument,argumentRange=argument.valuePhysicalSpan?.segments[0];
  if(!argumentRange)return null;
  const newValue=argument.value.slice(0,slot.range.from-argumentRange.from)+replacement+
    argument.value.slice(slot.range.to-argumentRange.from);
  if(!nextTarget||oldStatement?.kind!=="moduleInstance"||newStatement?.kind!=="moduleInstance"||
    nextTarget.sourceAnchor.statementId!==target.sourceAnchor.statementId||oldStatement.arguments.length!==newStatement.arguments.length||
    oldStatement.arguments.some((arg,i)=>arg.label!==newStatement.arguments[i]?.label||newStatement.arguments[i]?.value!==(arg===argument?newValue:arg.value)))return null;
  const nextSlot=afterExcluded.has(target.sourceAnchor.statementId)?moduleArgumentDraftSourceAt(completed,nextTarget)?.slot:
    completedModuleArgumentSourceAt(completed,nextTarget);
  if(!nextSlot||!equalFinite(slot.definitionId,nextSlot.definitionId)||slot.parameterIndex!==nextSlot.parameterIndex||slot.label!==nextSlot.label||
    slot.geometryInterface!==nextSlot.geometryInterface||(slot.moduleArrayMemberIndex===undefined?slot.multiplicity: "multiple")!==nextSlot.multiplicity||
    !equalFinite(slot.exampleInstanceIds,nextSlot.exampleInstanceIds)||!equalFinite(slot.exampleRuntimePaths,nextSlot.exampleRuntimePaths))return null;
  return {nextTarget,nextSlot,afterExcluded};
};

const moduleArgumentDraftRuntimePlan=(
  source:CompiledDslDocument,completed:CompiledDslDocument,target:DslReferencePickTarget,replacement:string
)=>{
  const draft=source.unassignedReferenceDraft,before=draft?.compiled,after=completed.unassignedReferenceDraft?.compiled??completed;
  const matched=moduleArgumentDraftSourceReplacementMatches(source,completed,target,replacement);
  if(!matched||!draft||!before||!isLastGoodDslDocument(before)||!isLastGoodDslDocument(after))return null;
  const {nextTarget,nextSlot,afterExcluded}=matched;
  const ownerId=target.sourceAnchor.statementId;
  const owned=(execution:LastGoodDslDocument)=>execution.document.elements.filter(element=>{
    const owner=sourceOwnerForRuntimeElementId(execution,element.id);
    return owner?.sourceStatementId===ownerId&&(!owner.sourceDocumentId||owner.sourceDocumentId===execution.moduleRuntimeContext?.rootDocumentId);
  });
  if(owned(before).length)return null;
  const initial=prepareRustEvaluation(before.document.elements,optionsFor(before)),final=prepareRustEvaluation(after.document.elements,optionsFor(after));
  if(!initial.rustEligible||!final.rustEligible)return null;
  const retainedOnly=afterExcluded.has(ownerId);
  const released=retainedOnly?null:moduleArgumentReceivers(after,nextTarget,nextSlot);
  if(retainedOnly?owned(after).length||!equalFinite(draft.excludedStatementIds,afterExcluded):
    !released||!released.receivers.length||released.receivers.some(id=>before.document.elements.some(element=>element.id===id)))return null;
  return {draft,before,after,excluded:afterExcluded,initial,final,retainedOnly,receivers:released?.receivers??[]};
};

const moduleArgumentDraftRetainedPublicationsMatch=(
  plan:NonNullable<ReturnType<typeof moduleArgumentDraftRuntimePlan>>,kept:EvaluationResult,result:EvaluationResult
):boolean=>{
  const {draft,before,after,excluded,final,retainedOnly}=plan;
  if(retainedOnly)return exactRuntimePublicationsMatch(kept,result);
  const ids=new Set(plan.receivers),previous=kept.instanceBaseGeometry,currentBases=result.instanceBaseGeometry;
  // Every existing call still has its prior rows in the same order. New
  // base snapshots belong only to the independently enumerated descendants.
  if(!currentBases||[...previous??[]].some(([id,rows])=>{
    const next=currentBases.get(id);if(!next)return true;
    const retained=next.filter(row=>!ids.has(row.elementId));
    return !equalFinite(rows,retained);
  })||[...currentBases.keys()].some(id=>!previous?.has(id)&&!ids.has(id)))return false;
  if([...kept.moduleParameterOccurrences??[]].some(([id,element])=>result.moduleParameterOccurrences?.get(id)!==element))return false;
  const previewIds=new Set(after.document.elements.filter(element=>ids.has(element.id)&&element.type==="symmetricCopyLine").map(element=>element.id));
  const previews=new Map(result.mirrorCopyPreviews);for(const id of previewIds)previews.delete(id);
  return equalFinite(kept.mirrorCopyPreviews,previews)&&releasedDraftPublicationsMatch(before,draft.excludedStatementIds,kept,
    after,excluded,final,result,equalFinite,previewIds,undefined,ids);
};

const verifyModuleArgumentDraftPickCompletion=async(
  source:CompiledDslDocument,completed:CompiledDslDocument,target:DslReferencePickTarget,replacement:string,
  evaluate:(prepared:PreparedRustEvaluation)=>Promise<EvaluationResult>,current:()=>boolean,witness?:StructuredRuntimeWitness
):Promise<boolean>=>{
  const plan=moduleArgumentDraftRuntimePlan(source,completed,target,replacement);
  if(!plan||!current())return false;
  const {before,after,initial,final}=plan;
  const kept=await evaluate(initial);
  if(!await structuredFrameMatches(before,initial,kept,current,witness))return false;
  const result=await evaluate(final);
  return await structuredFrameMatches(after,final,result,current,witness)&&moduleArgumentDraftRetainedPublicationsMatch(plan,kept,result);
};

/** Generated declarations share the authored physical leaf and complete
 * member roster with the rest of the native draft release proof. The head
 * is source-only; each member publishes its own compiler occurrence. */
const generatedDraftRuntimePlan=(
  source:CompiledDslDocument,completed:CompiledDslDocument,target:DslReferencePickTarget,replacement:string
)=>{
  const opening=generatedDraftReferenceSourceAt(source,target),draft=source.unassignedReferenceDraft;
  const before=draft?.compiled,after=completed.unassignedReferenceDraft?.compiled??completed;
  if(!opening||!draft||!before||!isLastGoodDslDocument(before)||!isLastGoodDslDocument(after))return null;
  const nextSource=completed.spans.sourceMap,ids=completed.statementMap?.statementIdByStatementIndex;
  const nextTarget=queryDslReferencePickTarget({source:{normalizedSource:nextSource.source,sourceRevision:nextSource.sourceRevision},position:target.range.from,
    semantic:{compiled:completed,sourceRevision:nextSource.sourceRevision}});
  const next=nextTarget&&generatedReferenceSourceForAnchor(completed,nextTarget.sourceAnchor);
  const census=ids&&nextTarget&&generatedMemberCensus(completed.statements,ids,nextTarget.sourceAnchor.statementIndex);
  if(!next||!census||opening.statementId!==next.statementId||opening.head.declaration!==next.head.declaration||
     opening.slots.length!==next.slots.length||opening.census.members.size!==census.members.size)return null;
  const key=(slot:typeof opening.slot)=>JSON.stringify([slot.label,slot.role,slot.geometryInterface,slot.structuredSlot,slot.copySource]);
  const selected=next.slots.filter(slot=>key(slot)===key(opening.slot)&&slot.source===replacement);
  if(selected.length!==1||next.slots.some((slot,i)=>key(slot)!==key(opening.slots[i]!)||slot.source!==(opening.slots[i]===opening.slot?replacement:opening.slots[i]!.source))||
     [...opening.census.members].some(([ordinal,member])=>census.members.get(ordinal)?.name!==member.name))return null;
  const excluded=completed.unassignedReferenceDraft?.excludedStatementIds??new Set<string>();
  const scope=source.moduleRuntimeContext&&structuredAuthoredPickScope(source.moduleRuntimeContext,target.sourceAnchor.statementIndex,opening.statementId);
  if(!scope)return null;
  // Verify each concrete part identity, including all nested/formal calls.
  for(const [ordinal,member] of opening.census.members){
    const nextMember=census.members.get(ordinal)!;
    const owned=(execution:LastGoodDslDocument,id:string)=>new Set(execution.document.elements.filter(element=>{
      const owner=sourceOwnerForRuntimeElementId(execution,element.id);
      return owner?.sourceStatementId===id&&(!owner.sourceDocumentId||owner.sourceDocumentId===execution.moduleRuntimeContext?.rootDocumentId);
    }).map(element=>element.id));
    const old=owned(before,member.id),currentIds=owned(after,nextMember.id);
    const wasWithheld=draft.excludedStatementIds.has(member.id),stillWithheld=excluded.has(nextMember.id);
    if(wasWithheld!==!old.size||stillWithheld!==!currentIds.size)return null;
    if(scope.kind==="module"){
      const previous=moduleReceiverPaths(before,scope.definitionId,scope.calls,old,wasWithheld,"runtimePaths" in scope?scope.runtimePaths:undefined);
      const currentPaths=moduleReceiverPaths(after,scope.definitionId,scope.calls,currentIds,stillWithheld,"runtimePaths" in scope?scope.runtimePaths:undefined);
      if(!previous||!currentPaths||!equalFinite(previous,currentPaths))return null;
    }else if(old.size>1||currentIds.size>1)return null;
  }
  const initial=prepareRustEvaluation(before.document.elements,optionsFor(before)),final=prepareRustEvaluation(after.document.elements,optionsFor(after));
  if(!initial.rustEligible||!final.rustEligible)return null;
  // An executable source-only header with every child still withheld
  // is also a retained-only publication transition.
  const retainedOnly=equalFinite(draft.excludedStatementIds,excluded)||
    (draft.excludedStatementIds.has(opening.statementId)&&!excluded.has(opening.statementId)&&
     equalFinite(new Set([...draft.excludedStatementIds].filter(id=>id!==opening.statementId)),excluded)&&
     [...opening.census.members].every(([ordinal,member])=>census.members.get(ordinal)?.id===member.id&&
       draft.excludedStatementIds.has(member.id)&&excluded.has(member.id)));
  const receivers=after.document.elements.filter(element=>{
    const owner=sourceOwnerForRuntimeElementId(after,element.id);
    return !!owner&&draft.excludedStatementIds.has(owner.sourceStatementId)&&!excluded.has(owner.sourceStatementId);
  }).map(element=>element.id);
  return {draft,before,after,excluded,initial,final,retainedOnly,receivers};
};

const generatedDraftRetainedPublicationsMatch=(
  plan:NonNullable<ReturnType<typeof generatedDraftRuntimePlan>>,completed:CompiledDslDocument,kept:EvaluationResult,result:EvaluationResult
):boolean=>{
  const {draft,before,after,excluded,final,retainedOnly}=plan;
  if(retainedOnly)return exactRuntimePublicationsMatch(kept,result);
  const releaseIds=new Set(plan.receivers);
  const previewIds=new Set(after.document.elements.filter(element=>releaseIds.has(element.id)&&element.type==="symmetricCopyLine").map(element=>element.id));
  const previews=new Map(result.mirrorCopyPreviews);for(const id of previewIds)previews.delete(id);
  return (!before.moduleMaterialization||retainedBasesMatch(kept,result))&&
    equalFinite(kept.mirrorCopyPreviews,previews)&&releasedDraftPublicationsMatch(before,draft.excludedStatementIds,kept,after,excluded,final,result,equalFinite,previewIds,undefined,undefined,completed);
};

const verifyGeneratedDraftPickCompletion=async(
  source:CompiledDslDocument,completed:CompiledDslDocument,target:DslReferencePickTarget,replacement:string,
  evaluate:(prepared:PreparedRustEvaluation)=>Promise<EvaluationResult>,current:()=>boolean,witness?:StructuredRuntimeWitness
):Promise<boolean>=>{
  const plan=generatedDraftRuntimePlan(source,completed,target,replacement);
  if(!plan||!current())return false;
  const {draft,before,after,initial,final}=plan;
  const kept=await evaluate(initial);if(!await structuredFrameMatches(before,initial,kept,current,witness))return false;
  const result=await evaluate(final);
  return await structuredFrameMatches(after,final,result,current,witness,draft.excludedStatementIds)&&generatedDraftRetainedPublicationsMatch(plan,completed,kept,result);
};

/** Common execution-plan boundary. Operation-owned authored/receiver
 * facts remain in the underlying plans; one Host route executes frames for
 * all draft families and compares the independently reconstructed plan. */
export const nativeConstructionDraftPlan=(
  source:CompiledDslDocument,completed:CompiledDslDocument,target:DslReferencePickTarget,replacement:string
)=>{
  if(moduleArgumentDraftSourceAt(source,target)){
    const plan=moduleArgumentDraftRuntimePlan(source,completed,target,replacement);
    return plan?{...plan,kind:"module-argument" as const,mutationSeeds:[] as readonly string[],semantic:plan}:null;
  }
  if(generatedDraftReferenceSourceAt(source,target)){
    const plan=generatedDraftRuntimePlan(source,completed,target,replacement);
    return plan?{...plan,kind:"generated" as const,mutationSeeds:[] as readonly string[],semantic:plan}:null;
  }
  const plan=constructionDraftRuntimePlan(source,completed,target,replacement);
  if(!plan)return null;
  const retainedOnly=plan.excluded.has(plan.owner);
  if(retainedOnly&&(plan.receivers.length||!equalFinite(plan.draft.excludedStatementIds,plan.excluded)))return null;
  const mutationSeeds=constructionDraftMutationSeeds(plan);
  if(!mutationSeeds)return null;
  return {...plan,kind:"construction" as const,retainedOnly,receivers:plan.receivers.map(row=>row.id),mutationSeeds,semantic:plan};
};
export const nativeConstructionDraftRetainedMatch=(
  plan:NonNullable<ReturnType<typeof nativeConstructionDraftPlan>>,completed:CompiledDslDocument,target:DslReferencePickTarget,
  replacement:string,kept:EvaluationResult,result:EvaluationResult
)=>{
  switch(plan.kind){
  case "module-argument":return moduleArgumentDraftRetainedPublicationsMatch(plan.semantic,kept,result);
  case "generated":return generatedDraftRetainedPublicationsMatch(plan.semantic,completed,kept,result);
  case "construction":return constructionDraftRetainedPublicationsMatch(plan.semantic,completed,target,replacement,kept,result);
  }
};

/** Generated head edit changes the roster of the selected parser member (or
 * all members for a header operand). Share the completed native runtime
 * receipt after proving each member and every actual caller occurrence. */
const generatedOccupiedRuntimePlan=(
  source:LastGoodDslDocument,completed:LastGoodDslDocument,target:DslReferencePickTarget,nextTarget:DslReferencePickTarget
)=>{
  const before=generatedReferenceSourceForAnchor(source,target.sourceAnchor),after=generatedReferenceSourceForAnchor(completed,nextTarget.sourceAnchor);
  const beforeIds=source.statementMap.statementIdByStatementIndex,afterIds=completed.statementMap.statementIdByStatementIndex;
  const beforeCensus=beforeIds&&generatedMemberCensus(source.statements,beforeIds,target.sourceAnchor.statementIndex);
  const afterCensus=afterIds&&generatedMemberCensus(completed.statements,afterIds,nextTarget.sourceAnchor.statementIndex);
  if(!before||!after||!beforeCensus||!afterCensus||before.statementId!==after.statementId||before.head.declaration!==after.head.declaration||
    before.slots.length!==after.slots.length||beforeCensus.members.size!==afterCensus.members.size)return null;
  const key=(slot:typeof before.slots[number])=>JSON.stringify([slot.label,slot.role,slot.geometryInterface,slot.structuredSlot,slot.copySource]);
  const slot=occupiedConstructionPickSource(source,target),nextSlot=occupiedConstructionPickSource(completed,nextTarget);
  let selectedOrdinal:number|undefined;
  if(slot?.slotKind==="numericGenerated"&&nextSlot?.slotKind==="numericGenerated"){
    if(slot.label!==nextSlot.label||slot.statementId!==nextSlot.statementId||
      before.slots.some((item,i)=>key(item)!==key(after.slots[i]!)||item.source!==after.slots[i]!.source)||
      before.head.attrs.length!==after.head.attrs.length||before.head.attrs.some((attr,i)=>
        attr.key!==after.head.attrs[i]?.key||attr.key!==slot.label&&attr.value!==after.head.attrs[i]?.value))return null;
    // The exact scalar source leaf belongs to the head's schema. All members
    // are receivers of that shared option; no unrelated source owner is seeded.
  }else{
    const old=completedGeneratedReferenceSourceAt(source,target),next=completedGeneratedReferenceSourceAt(completed,nextTarget);
    if(!old||!next||key(old.slot)!==key(next.slot)||old.slots.some((item,i)=>key(item)!==key(next.slots[i]!)||
       (item!==old.slot&&item.source!==next.slots[i]!.source)))return null;
    selectedOrdinal=old.slot.structuredSlot?.index;
  }
  const scope=source.moduleRuntimeContext&&structuredAuthoredPickScope(source.moduleRuntimeContext,target.sourceAnchor.statementIndex,before.statementId);
  if(!scope)return null;
  const oldReceivers:string[]=[],newReceivers:string[]=[];
  for(const [ordinal,member] of beforeCensus.members){
    const next=afterCensus.members.get(ordinal);
    if(!next||next.name!==member.name)return null;
    const receivers=(execution:LastGoodDslDocument,id:string)=>execution.document.elements.filter(element=>{
      const owner=sourceOwnerForRuntimeElementId(execution,element.id);
      return owner?.sourceStatementId===id&&(!owner.sourceDocumentId||owner.sourceDocumentId===execution.moduleRuntimeContext?.rootDocumentId);
    }).map(element=>element.id);
    const old=receivers(source,member.id),currentIds=receivers(completed,next.id);
    if(!old.length||!currentIds.length)return null;
    if(scope.kind==="module"){
      const oldPaths=moduleReceiverPaths(source,scope.definitionId,scope.calls,new Set(old),false,"runtimePaths" in scope?scope.runtimePaths:undefined);
      const newPaths=moduleReceiverPaths(completed,scope.definitionId,scope.calls,new Set(currentIds),false,"runtimePaths" in scope?scope.runtimePaths:undefined);
      if(!oldPaths||!newPaths||!equalFinite(oldPaths,newPaths))return null;
    }else if(old.length!==1||currentIds.length!==1)return null;
    if(selectedOrdinal===undefined||selectedOrdinal===ordinal){oldReceivers.push(...old);newReceivers.push(...currentIds);}
  }
  return {oldReceivers,newReceivers};
};

const verifyOccupiedGeneratedReferencePickCompletion=async(
  source:LastGoodDslDocument,completed:LastGoodDslDocument,target:DslReferencePickTarget,nextTarget:DslReferencePickTarget,
  evaluate:(prepared:PreparedRustEvaluation)=>Promise<EvaluationResult>,current:()=>boolean,witness?:StructuredRuntimeWitness
):Promise<boolean>=>{
  const plan=generatedOccupiedRuntimePlan(source,completed,target,nextTarget);
  return !!plan&&verifyOccupiedReferenceRuntimeCompletion(source,completed,plan.oldReceivers,plan.newReceivers,evaluate,current,[],witness);
};
