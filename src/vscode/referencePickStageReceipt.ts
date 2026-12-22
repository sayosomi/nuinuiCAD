import { affectedRuntimeFromSeeds, retainedAffectedRuntimeMatches } from "./referencePickRuntimeRetention";
import { completedStagePointIdForReference, completedStagePointSlotForTarget, transformationStageKey, sourceOwnerForRuntimeElementId, type DslReferencePickTarget } from "@nuinuicad/nui-language";
import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { evaluateElements } from "../geometry/evaluate";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { equalFinite } from "../geometry/staticSegmentMoveEvidence";
import type { PreparedRustEvaluation } from "../geometry/rustEvaluationRunner";
import type { ReferencePickCandidate } from "../model/referencePickCandidates";
import type { EvaluationResult } from "../types/geometry";
import { referencePickAuthoredText, referencePickReferenceKey } from "./referencePickProtocol";

type StageSource = NonNullable<ReturnType<typeof completedStagePointSlotForTarget>>;

const actualStagePublicationsMatch = (
  compiled: LastGoodDslDocument, prepared: PreparedRustEvaluation, native: EvaluationResult
) => {
  if (!prepared.rustEligible || native.errors.length || native.geometryValueErrors?.length) return false;
  // This deliberately small static family has independent reference evaluation
  // over the same canonical lowered graph. Compare actual Rust publications,
  // including all capture/stage/reader and activity key censuses; do not
  // accept a mutually consistent pair of forged native output fields.
  const expected = evaluateElements(compiled.document.elements, buildEvaluationOptions({
    compiledDocument: compiled, evaluationLimitIndex: undefined
  }));
  return !expected.errors.length && !expected.geometryValueErrors?.length &&
    equalFinite(expected.computedGeometry, native.computedGeometry) &&
    equalFinite(expected.preMutationGeometry, native.preMutationGeometry) &&
    equalFinite(expected.transformationStageGeometry, native.transformationStageGeometry) &&
    equalFinite(expected.computedGeometryValues, native.computedGeometryValues) &&
    equalFinite(expected.computedScalarBindings, native.computedScalarBindings) &&
    equalFinite(expected.evaluatedElementIds, native.evaluatedElementIds) &&
    equalFinite(expected.effectiveEnabledElementIds, native.effectiveEnabledElementIds) &&
    equalFinite(expected.effectiveVisibleElementIds, native.effectiveVisibleElementIds) &&
    equalFinite(expected.conditionInactiveElementIds, native.conditionInactiveElementIds) &&
    equalFinite(expected.mirrorCopyPreviews, native.mirrorCopyPreviews) &&
    equalFinite(expected.instanceBaseGeometry,native.instanceBaseGeometry) &&
    equalFinite(expected.moduleParameterOccurrences,native.moduleParameterOccurrences);
};

export const completedStagePointReceiptFor = (
  compiled: LastGoodDslDocument, target: DslReferencePickTarget,
  prepared: PreparedRustEvaluation, evaluation: EvaluationResult
): StageSource | null => {
  const proof = completedStagePointSlotForTarget(compiled, target);
  if (!proof || !actualStagePublicationsMatch(compiled, prepared, evaluation)) return null;
  const payload = prepared.input.transformationRecipes;
  if (!payload || Array.isArray(payload) || !("recipes" in payload) ||
      !equalFinite(payload.recipes[proof.source.plan.recipeIndex], proof.source.recipe) ||
      !equalFinite(payload.dependencyPlans[proof.source.plan.recipeIndex], proof.source.plan)) return null;
  const publicationFor=(dependency: {ownerId:string;stagePath:readonly string[];occurrenceIndex?:string})=>{
    if(dependency.occurrenceIndex!==undefined)return undefined;
    const path=dependency.stagePath;
    return path.length===1&&path[0]==="base"?evaluation.preMutationGeometry?.get(dependency.ownerId):
      path.length===1&&path[0]==="final"?evaluation.computedGeometry.get(dependency.ownerId):
      evaluation.transformationStageGeometry?.get(transformationStageKey(dependency.ownerId,undefined,path));
  };
  const plan=proof.source.plan;
  if(plan.prerequisites.some(dependency=>publicationFor(dependency)?.kind!=="line") ||
     plan.outputStages.some(dependency=>publicationFor(dependency)?.kind!=="line") ||
     plan.argumentDependencies.some(dependency=>publicationFor(dependency)?.kind!=="point"))return null;
  return proof;
};

export const completedStagePointProposals = (
  compiled: LastGoodDslDocument, receipt: StageSource, candidates: readonly ReferencePickCandidate[], evaluation: EvaluationResult
) => {
  const result = new Map<string, { replacement: string; candidateId: string }>();
  for (const candidate of candidates) for (const option of candidate.options) {
    const ref = option.reference;
    if (option.kind !== "point" || ref.pointKey !== undefined || ref.occurrenceIndex !== undefined || ref.authoredMember) continue;
    const replacement = referencePickAuthoredText(ref);
    if (completedStagePointIdForReference(compiled, receipt.source.recipe.sourceStatementIndex, replacement,receipt.source.occurrence) !== candidate.elementId) continue;
    if (receipt.source.recipe.operation.kind === "mirrorMove") {
      const other = evaluation.computedGeometry.get(receipt.source.pointIds[1 - receipt.slot.ordinal]!);
      const point = evaluation.computedGeometry.get(candidate.elementId);
      if (other?.kind !== "point" || point?.kind !== "point" || other.x === point.x && other.y === point.y) continue;
    }
    const key = referencePickReferenceKey(ref);
    const prior = result.get(key);
    if (prior && prior.candidateId !== candidate.elementId) return new Map();
    result.set(key, { replacement, candidateId: candidate.elementId });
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

export const completedStagePointReplacementMatches = (
  before: StageSource, after: StageSource,
  beforeCompiled:LastGoodDslDocument, beforePrepared: PreparedRustEvaluation,beforeEvaluation:EvaluationResult,
  afterCompiled:LastGoodDslDocument,afterPrepared: PreparedRustEvaluation,afterEvaluation:EvaluationResult,
  selectedId: string
) => {
  const {source: a, slot: old} = before;
  const {source: b, slot: next} = after;
  if (a.statementId !== b.statementId || !equalFinite(a.occurrence,b.occurrence) || old.ordinal !== next.ordinal || old.parameterKey !== next.parameterKey ||
      a.pointIds.length !== b.pointIds.length ||
      b.pointIds.some((id, ordinal) => id !== (ordinal === old.ordinal ? selectedId : a.pointIds[ordinal])) ||
      !equalFinite(beforePrepared.input.elements, afterPrepared.input.elements)) return false;
  const oldOwners=stageRuntimeOwnerCensus(beforeCompiled,beforePrepared),newOwners=stageRuntimeOwnerCensus(afterCompiled,afterPrepared);
  if(!oldOwners||!newOwners||!equalFinite(oldOwners,newOwners))return false;
  const beforePayload = beforePrepared.input.transformationRecipes;
  const afterPayload = afterPrepared.input.transformationRecipes;
  if (!beforePayload || Array.isArray(beforePayload) || !("recipes" in beforePayload) ||
      !afterPayload || Array.isArray(afterPayload) || !("recipes" in afterPayload)) return false;
  // The schema's canonical parameter key is the lowered operation key. Only
  // that argument may differ, never the target, sibling, scale/angle, earlier
  // or later recipe, predecessor or outputs.
  const op = a.recipe.operation;
  const newOp = b.recipe.operation;
  const expectedOperation = { ...op, [old.parameterKey]: newOp[old.parameterKey as keyof typeof newOp] };
  const expectedRecipes = beforePayload.recipes.map(recipe => recipe.id === a.recipe.id
    ? { ...recipe, operation: expectedOperation } : recipe);
  const expectedPlans = beforePayload.dependencyPlans.map(plan => plan.recipeId === a.recipe.id
    ? { ...plan, argumentDependencies: b.plan.argumentDependencies } : plan);
  return equalFinite(expectedRecipes, afterPayload.recipes) &&
    equalFinite(expectedPlans, afterPayload.dependencyPlans) &&
    equalFinite(beforePayload.numericBindings, afterPayload.numericBindings) &&
    retainedAffectedRuntimeMatches(beforeCompiled,beforePrepared,beforeEvaluation,afterCompiled,afterPrepared,afterEvaluation,
      affectedRuntimeFromSeeds(beforeCompiled,{elements:a.plan.ownerIds}),affectedRuntimeFromSeeds(afterCompiled,{elements:b.plan.ownerIds}),equalFinite);
};
