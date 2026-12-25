import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildConditionalGroupConditionsByElementId } from "./controlBooleanRuntime";
import {
  buildNumericBindingRuntimeEntries,
  buildTransformationNumericBindingRuntimeEntries
} from "./numericBindingRuntime";
import { buildPropertyBindingRuntimeEntries } from "./propertyBindingRuntime";
import { buildTextPropertyBindingRuntimeEntries, buildTextTemplateEntriesByElementId } from "./textTemplateRuntime";
import { buildConditionalMutationOwners, conditionalOwnerIdByElementId } from "../scalars/conditionalMutationControl";
import { buildForGroupExecutionOwners, forGroupMutationOwnerByElementId as mapForGroupExecutionOwnersByElementId } from "../scalars/forGroupMutationControl";
import type { EvaluateElementsOptions } from "./evaluate";
import { compiledJoinPathSlotKey } from "./rustEvaluationEligibility";
import { moduleFailureIsolationFor } from "./extractFailureIsolation";

export type BuildEvaluationOptionsInput = {
  compiledDocument: LastGoodDslDocument;
  evaluationLimitIndex: number | undefined;
  purpose?:"canvas-authoring";
};

/**
 * Lowers one last-good compiled document into the metadata consumed by the
 * evaluation engines. Runtime elements stay outside this context so canvas
 * previews can replace them without rebuilding compiled metadata.
 */
export const buildEvaluationOptions = ({
  compiledDocument,
  evaluationLimitIndex,purpose
}: BuildEvaluationOptionsInput): EvaluateElementsOptions => {
  const {
    document,
    scalarProgram,
    bindingVersions,
    propertyBindings,
    numericBindings,
    transformationNumericBindings,
    conditionalGroupConditions,
    textTemplates,
    materializedPropertyBindings,
    materializedNumericBindings,
    materializedTextTemplates,
    materializedConditionalGroupConditions,
    moduleConditionalOwnerStatementIdByElementId,
    moduleForGroupExecutionOwnerByElementId,
    statementMap
  } = compiledDocument;
  const compiledElements = document.elements;
  const elementIdByStatementIndex = statementMap.elementIdByStatementIndex;
  const statementInfoByElementId = statementMap.byElementId;
  const statementIdByStatementIndex = statementMap.statementIdByStatementIndex;
  const sourceExecutionPositionByElementId =
    compiledDocument.moduleMaterialization?.sourceExecutionPositionByRuntimeElementId;
  const scalarExecutionPositionByElementId = compiledDocument.scalarExecutionPositionByRuntimeElementId;

  const propertyBindingEntries = scalarProgram && propertyBindings
    ? buildPropertyBindingRuntimeEntries(
        { propertyBindings, elementIdByStatementIndex, materializedPropertyBindings },
        compiledElements
      )
    : undefined;
  const numericBindingEntries = scalarProgram && numericBindings
    ? buildNumericBindingRuntimeEntries(
        { numericBindings, elementIdByStatementIndex, materializedNumericBindings },
        compiledElements
    )
    : undefined;
  const runtimeModuleRecipeIds = !scalarProgram && transformationNumericBindings?.length
    ? new Set(compiledDocument.runtimeTransformationRecipes?.filter(recipe => recipe.runtimeInstancePath).map(recipe => recipe.id))
    : undefined;
  const transformationNumericBindingEntries = transformationNumericBindings
    ? buildTransformationNumericBindingRuntimeEntries(scalarProgram ? transformationNumericBindings
      : transformationNumericBindings.filter(({ recipeId, binding }) =>
        runtimeModuleRecipeIds?.has(recipeId) && binding.references.length === 0 &&
        binding.typedExpression?.kind === "call" && binding.typedExpression.target?.kind === "builtin" &&
        binding.typedExpression.target.name === "pathDistance"))
    : undefined;
  const conditionalGroupConditionsByElementId = scalarProgram &&
    (conditionalGroupConditions || materializedConditionalGroupConditions)
    ? new Map([
        ...(conditionalGroupConditions
          ? buildConditionalGroupConditionsByElementId(
              conditionalGroupConditions,
              elementIdByStatementIndex
            )
          : new Map()),
        ...(materializedConditionalGroupConditions ?? []).map((entry) => [entry.elementId, entry.expression] as const)
      ])
    : undefined;
  const textTemplateEntriesByElementId = textTemplates || materializedTextTemplates
    ? buildTextTemplateEntriesByElementId({
        textTemplates: textTemplates ?? new Map(),
        elementIdByStatementIndex,
        materializedTextTemplates
      })
    : undefined;
  const textPropertyBindingEntries = scalarProgram && propertyBindings
    ? buildTextPropertyBindingRuntimeEntries(
        { propertyBindings, elementIdByStatementIndex, materializedPropertyBindings },
        compiledElements
      )
    : undefined;
  const conditionalOwnerStatementIdByElementId = bindingVersions
    ? new Map([
        ...conditionalOwnerIdByElementId(buildConditionalMutationOwners(
          bindingVersions,
          compiledElements,
          statementInfoByElementId,
          statementIdByStatementIndex,
          new Set(moduleConditionalOwnerStatementIdByElementId?.values() ?? [])
        )),
        ...(moduleConditionalOwnerStatementIdByElementId
          ? [...moduleConditionalOwnerStatementIdByElementId]
          : [])
      ])
    : undefined;
  const forGroupMutationOwnerByElementId = bindingVersions
    ? new Map([
        ...mapForGroupExecutionOwnersByElementId(buildForGroupExecutionOwners(
          bindingVersions,
          compiledElements,
          statementInfoByElementId,
          statementIdByStatementIndex,
          new Set(moduleForGroupExecutionOwnerByElementId
            ? [...moduleForGroupExecutionOwnerByElementId.values()].map((owner) => owner.ownerStatementId)
            : [])
        )),
        ...(moduleForGroupExecutionOwnerByElementId
          ? [...moduleForGroupExecutionOwnerByElementId]
          : [])
      ])
    : undefined;
  const compiledGeometryInputTargets = compiledDocument.geometryInputTargetsByElementId;
  const runtimeGeometryInputTargets =
    compiledDocument.moduleGeometryRuntime?.geometryInputTargetsByRuntimeElementId;
  const geometryInputTargetsByElementId = compiledGeometryInputTargets || runtimeGeometryInputTargets
    ? (() => {
        const mergedTargetsByElementId = new Map(compiledGeometryInputTargets ?? []);
        for (const [elementId, runtimeTargetsByParameter] of runtimeGeometryInputTargets ?? []) {
          const compiledTargetsByParameter = compiledGeometryInputTargets?.get(elementId);
          if (!compiledTargetsByParameter) {
            mergedTargetsByElementId.set(elementId, runtimeTargetsByParameter);
            continue;
          }
          const mergedTargetsByParameter = new Map(compiledTargetsByParameter);
          for (const [parameterKey, target] of runtimeTargetsByParameter) {
            mergedTargetsByParameter.set(parameterKey, target);
          }
          mergedTargetsByElementId.set(elementId, mergedTargetsByParameter);
        }
        return mergedTargetsByElementId;
      })()
    : undefined;

  const compiledJoinPathSlotsByElementId = new Map<string, readonly string[]>();
  for (const element of compiledDocument.document.elements) {
    if (element.type !== "joinedPath") continue;
    const slots = geometryInputTargetsByElementId?.get(element.id)?.get("pathIds");
    if (!Array.isArray(slots) || slots.length !== element.pathIds.length ||
        !slots.some(slot => slot.kind === "geometryValue")) continue;
    const keys = slots.map((slot, index) => compiledJoinPathSlotKey(element.pathIds[index]!, slot));
    if (keys.every((key): key is string => key !== undefined)) compiledJoinPathSlotsByElementId.set(element.id, keys);
  }

  return {
    extractFailureIsolation: moduleFailureIsolationFor(compiledDocument,purpose),
    evaluationLimitIndex,
    ...(compiledDocument.typedDependencyGraph
      ? { typedDependencyGraph: compiledDocument.typedDependencyGraph }
      : {}),
    ...(compiledDocument.typedDependencyGraph?.evaluationOrder
      ? { evaluationOrder: compiledDocument.typedDependencyGraph.evaluationOrder }
      : {}),
    ...(compiledDocument.typedDependencyGraph?.transformationPlans
      ? { transformationDependencyPlans: compiledDocument.typedDependencyGraph.transformationPlans }
      : {}),
    ...((compiledDocument.runtimeTransformationRecipes ?? document.transformationRecipes)?.length
      ? { transformationRecipes: compiledDocument.runtimeTransformationRecipes ?? document.transformationRecipes }
      : {}),
    statementInfoByElementId,
    drawingModifiers: document.modifiers ?? [],
    ...(scalarProgram ? { scalarProgram } : {}),
    ...(bindingVersions ? {
      bindingVersions,
      statementInfoByElementId,
      sourceExecutionPositionByElementId,
      scalarExecutionPositionByElementId,
      statementIdByStatementIndex,
      conditionalOwnerStatementIdByElementId,
      forGroupMutationOwnerByElementId,
      moduleConditionalOwnerStatementIdByElementId,
      moduleForGroupExecutionOwnerByElementId
    } : {}),
    ...(compiledDocument.moduleMaterialization ? { moduleMaterialization: compiledDocument.moduleMaterialization } : {}),
    ...(compiledDocument.moduleMaterialization?.calculationOnlyInstanceIds?.size?{calculationOnlyModuleIds:compiledDocument.moduleMaterialization.calculationOnlyInstanceIds}:{}),
    ...(sourceExecutionPositionByElementId ? { sourceExecutionPositionByElementId } : {}),
    ...(scalarExecutionPositionByElementId ? { scalarExecutionPositionByElementId } : {}),
    ...(compiledJoinPathSlotsByElementId.size ? { compiledJoinPathSlotsByElementId } : {}),
    ...(geometryInputTargetsByElementId ? { geometryInputTargetsByElementId } : {}),
    ...(compiledDocument.moduleGeometryRuntime?.parameterOccurrenceRequests?.length
      ? { moduleParameterOccurrenceRequests: compiledDocument.moduleGeometryRuntime.parameterOccurrenceRequests }
      : {}),
    ...(compiledDocument.moduleGeometryRuntime?.geometryCollectionNodesByValueId
      ? { geometryCollectionNodesByValueId: compiledDocument.moduleGeometryRuntime.geometryCollectionNodesByValueId }
      : {}),
    ...(compiledDocument.moduleGeometryRuntime?.optionalGeometryIterationSources
      ? { optionalGeometryIterationSources: compiledDocument.moduleGeometryRuntime.optionalGeometryIterationSources }
      : {}),
    ...(compiledDocument.geometryValueProgram ? { geometryValueProgram: compiledDocument.geometryValueProgram } : {}),
    ...(propertyBindingEntries?.length ? { propertyBindingEntries } : {}),
    ...(numericBindingEntries?.length ? { numericBindingEntries } : {}),
    ...(transformationNumericBindingEntries?.length ? { transformationNumericBindingEntries } : {}),
    ...(conditionalGroupConditionsByElementId?.size ? { conditionalGroupConditionsByElementId } : {}),
    ...(textTemplateEntriesByElementId?.size ? { textTemplateEntriesByElementId } : {}),
    ...(textPropertyBindingEntries?.length ? { textPropertyBindingEntries } : {})
  };
};
