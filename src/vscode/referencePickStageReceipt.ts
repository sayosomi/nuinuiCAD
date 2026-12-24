import { isLineLikeGeometry } from "../geometry/offsetPaths";
import { runtimeGeometryStagePublication } from "../geometry/runtimeGeometryStagePublication";
import { exactStructuredRuntimePublicationMatches, structuredRuntimePublicationProofMatches, prepareStructuredRuntimePublicationProof, type StructuredRuntimePublicationProof, type StructuredRuntimeWitness } from "./referencePickStructuredReceipt";
import { affectedRuntimeFromSeeds, retainedAffectedRuntimeMatches } from "./referencePickRuntimeRetention";
import { completedStagePointIdForReference, completedStagePointSlotForTarget, sourceOwnerForRuntimeElementId, type DslReferencePickTarget } from "@nuinuicad/nui-language";
import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { equalFinite } from "../geometry/runtimePublicationEquality";
import type { PreparedRustEvaluation } from "../geometry/rustEvaluationRunner";
import type { ReferencePickCandidate } from "../model/referencePickCandidates";
import type { EvaluationResult } from "../types/geometry";
import { referencePickAuthoredText, referencePickReferenceKey } from "./referencePickProtocol";

type StageSource = NonNullable<ReturnType<typeof completedStagePointSlotForTarget>>;
export const stageOwnerIds=(proof:StageSource)=>[...new Set(proof.source.occurrences.flatMap(row=>row.plan.ownerIds))];

export const prepareCompletedStagePublicationProof=async(
  compiled:LastGoodDslDocument,target:DslReferencePickTarget,prepared:PreparedRustEvaluation,evaluation:EvaluationResult,
  witness:StructuredRuntimeWitness,isCurrent:()=>boolean, evaluateLiteral:(prepared:PreparedRustEvaluation)=>Promise<EvaluationResult>
)=>{
  const proof=completedStagePointSlotForTarget(compiled,target);
  if(!proof)return null;
  return prepareStructuredRuntimePublicationProof(compiled,prepared,evaluation,stageOwnerIds(proof),isCurrent,witness,evaluateLiteral);
};

export const completedStagePointOperationReceiptFor = (
  compiled: LastGoodDslDocument, target: DslReferencePickTarget,
  prepared: PreparedRustEvaluation, evaluation: EvaluationResult
): StageSource | null => {
  const proof = completedStagePointSlotForTarget(compiled, target);
  if (!proof || !prepared.rustEligible) return null;
  const payload = prepared.input.transformationRecipes;
  if(!payload||Array.isArray(payload)||!("recipes" in payload)||proof.source.occurrences.some(({recipe,plan})=>
    !equalFinite(payload.recipes[plan.recipeIndex],recipe)||!equalFinite(payload.dependencyPlans[plan.recipeIndex],plan)))return null;
  const publicationFor=(dependency: {ownerId:string;stagePath:readonly string[];occurrenceIndex?:string})=>{
    if(dependency.occurrenceIndex!==undefined)return undefined;
    return runtimeGeometryStagePublication(evaluation,dependency.ownerId,dependency.stagePath);
  };
  if(proof.source.occurrences.some(({plan})=>plan.prerequisites.some(dependency=>!isLineLikeGeometry(publicationFor(dependency)))||
    plan.outputStages.some(dependency=>!isLineLikeGeometry(publicationFor(dependency)))||
    plan.argumentDependencies.some(dependency=>publicationFor(dependency)?.kind!=="point")))return null;
  return proof;
};

/** Legacy publication adapter; the operation receipt by itself is not
 * evidence that a frame is authentic. Native callers acquire a separate
 * independently issued frame before calling the operation-only receipt. */
export const completedStagePointReceiptFor = (
  compiled:LastGoodDslDocument,target:DslReferencePickTarget,prepared:PreparedRustEvaluation,
  evaluation:EvaluationResult,publicationProof?:StructuredRuntimePublicationProof
)=>{
  const proof=completedStagePointSlotForTarget(compiled,target);
  return proof&&(publicationProof?structuredRuntimePublicationProofMatches(publicationProof,compiled,evaluation,stageOwnerIds(proof)):
    exactStructuredRuntimePublicationMatches(compiled,evaluation))?
    completedStagePointOperationReceiptFor(compiled,target,prepared,evaluation):null;
};

export const completedStagePointProposals = (
  compiled: LastGoodDslDocument, receipt: StageSource, candidates: readonly ReferencePickCandidate[], evaluation: EvaluationResult,
  authoringSourceOnly=false
) => {
  const result=new Map<string,{replacement:string;selectedIds:readonly string[];candidateIds:Set<string>}>();
  const affected=affectedRuntimeFromSeeds(compiled,{elements:stageOwnerIds(receipt)});
  if(!affected)return result;
  for(const candidate of candidates)for(const option of candidate.options){
    const ref=option.reference;
    if(option.kind!=="point"||ref.pointKey!==undefined||ref.occurrenceIndex!==undefined||ref.authoredMember)continue;
    const replacement=referencePickAuthoredText(ref),key=referencePickReferenceKey(ref);
    if(result.has(key))continue;
    const selectedIds=receipt.source.occurrences.map(({occurrence,recipe,pointIds})=>{
      const id=completedStagePointIdForReference(compiled,recipe.sourceStatementIndex,replacement,occurrence);
      const point=id&&evaluation.computedGeometry.get(id);
      if(!id||affected.elements.has(id)||!point||point.kind!=="point")return null;
      if(!authoringSourceOnly&&recipe.operation.kind==="mirrorMove"){
        const other=evaluation.computedGeometry.get(pointIds[1-receipt.slot.ordinal]!);
        if(other?.kind!=="point"||other.x===point.x&&other.y===point.y)return null;
      }
      return id;
    });
    if(selectedIds.some(id=>!id)||new Set(selectedIds).size!==selectedIds.length)continue;
    const candidateIds=new Set<string>();
    let complete=true;
    receipt.source.occurrences.forEach(({occurrence},index)=>{
      if(!occurrence.pickVisible)return;
      const id=selectedIds[index]!;
      if(!evaluation.effectiveVisibleElementIds?.has(id)||!evaluation.effectiveEnabledElementIds?.has(id)||
        !candidates.some(row=>row.elementId===id&&row.options.some(item=>referencePickReferenceKey(item.reference)===key))){complete=false;return;}
      candidateIds.add(id);
    });
    if(complete&&candidateIds.size)result.set(key,{replacement,selectedIds:selectedIds.map(id=>id!),candidateIds});
  }

  return result;
};

/** Compare stable author/occurrence identity independently of range shifts
 * and root revision changes caused by replacing one exact source token. */
const stageRuntimeOwnerCensus=(compiled:LastGoodDslDocument,prepared:PreparedRustEvaluation)=>{
  const owners=new Map<string,unknown>();
  for(const element of prepared.input.elements){
    const owner=sourceOwnerForRuntimeElementId(compiled,element.id);
    if(!owner||owners.has(element.id))return null;
    owners.set(element.id,{
      kind:owner.kind,sourceStatementId:owner.sourceStatementId,sourceStatementIndex:owner.sourceStatementIndex,
      sourceDocumentId:owner.sourceDocumentId,sourceIdentity:owner.sourceIdentity,
      sourceKind:owner.source?.kind,definition:owner.origin?.moduleDefinitionIdentity,
      sourceInstancePath:owner.origin?.instancePath,runtimeInstancePath:owner.origin?.runtimeInstancePath,
      runtimeIdentity:compiled.moduleMaterialization?.runtimeIdentityByElementId.get(element.id)
    });
  }
  return owners;
};

export const completedStagePointTransitionPlan = (
  before: StageSource, after: StageSource,
  beforeCompiled:LastGoodDslDocument, beforePrepared: PreparedRustEvaluation,
  afterCompiled:LastGoodDslDocument,afterPrepared: PreparedRustEvaluation,
  selectedIds: readonly string[]
) => {
  const {source: a, slot: old} = before;
  const {source: b, slot: next} = after;
  if(a.statementId!==b.statementId||old.ordinal!==next.ordinal||old.parameterKey!==next.parameterKey||
    a.occurrences.length!==b.occurrences.length||selectedIds.length!==a.occurrences.length||
    !equalFinite(beforePrepared.input.elements,afterPrepared.input.elements)||
    a.occurrences.some((row,i)=>{
      const rebuilt=b.occurrences[i];
      return !rebuilt||!equalFinite(row.occurrence,rebuilt.occurrence)||row.pointIds.length!==rebuilt.pointIds.length||
        rebuilt.pointIds.some((id,ordinal)=>id!==(ordinal===old.ordinal?selectedIds[i]:row.pointIds[ordinal]));
    }))return null;
  const oldOwners=stageRuntimeOwnerCensus(beforeCompiled,beforePrepared),newOwners=stageRuntimeOwnerCensus(afterCompiled,afterPrepared);
  if(!oldOwners||!newOwners||!equalFinite(oldOwners,newOwners))return null;
  const beforePayload = beforePrepared.input.transformationRecipes;
  const afterPayload = afterPrepared.input.transformationRecipes;
  if (!beforePayload || Array.isArray(beforePayload) || !("recipes" in beforePayload) ||
      !afterPayload || Array.isArray(afterPayload) || !("recipes" in afterPayload)) return null;
  // The schema's canonical parameter key is the lowered operation key. Only
  // that argument may differ, never the target, sibling, scale/angle, earlier
  // or later recipe, predecessor or outputs.
  const changed=new Map(a.occurrences.map((row,i)=>[row.recipe.id,b.occurrences[i]!]));
  const expectedRecipes=beforePayload.recipes.map(recipe=>{
    const next=changed.get(recipe.id);
    return next?{...recipe,operation:{...recipe.operation,[old.parameterKey]:next.recipe.operation[old.parameterKey as keyof typeof next.recipe.operation]}}:recipe;
  });
  const expectedPlans=beforePayload.dependencyPlans.map(plan=>{
    const next=changed.get(plan.recipeId);
    return next?{...plan,argumentDependencies:next.plan.argumentDependencies}:plan;
  });
  if(!equalFinite(expectedRecipes,afterPayload.recipes)||
    !equalFinite(expectedPlans,afterPayload.dependencyPlans)||
    !equalFinite(beforePayload.numericBindings,afterPayload.numericBindings))return null;
  return {recipes:[...changed.keys()]};
};

export const completedStagePointReplacementMatches = (
  before: StageSource, after: StageSource,
  beforeCompiled:LastGoodDslDocument,beforePrepared:PreparedRustEvaluation,beforeEvaluation:EvaluationResult,
  afterCompiled:LastGoodDslDocument,afterPrepared:PreparedRustEvaluation,afterEvaluation:EvaluationResult,
  selectedIds:readonly string[]
)=>!!completedStagePointTransitionPlan(before,after,beforeCompiled,beforePrepared,afterCompiled,afterPrepared,selectedIds)&&
  retainedAffectedRuntimeMatches(beforeCompiled,beforePrepared,beforeEvaluation,afterCompiled,afterPrepared,afterEvaluation,
    affectedRuntimeFromSeeds(beforeCompiled,{elements:stageOwnerIds(before)}),affectedRuntimeFromSeeds(afterCompiled,{elements:stageOwnerIds(after)}),equalFinite);
