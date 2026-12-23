import { isActivityGateKey } from "./activityGateTransition";
import { transformCopyDeclarationArguments } from "./dslExtractDeclarationSchema";
import { elementTypeLabels } from "../types/geometry";
import { dslCompletionMetadataForType } from "./dslCompletionMetadata";
import {
  allConstructionSpecs,
  constructionCandidatesFor,
  type DslConstructionCategory,
  type DslConstructionSpec,
} from "./dslConstructions";
import { isModuleGeometryInterfaceAssignable } from "./moduleGeometryInterfaces";

export type DslCallCompletionCandidate = {
  label: string;
  apply: string;
  detail: string;
};

export const constructionCompletionCandidates = (category: DslConstructionCategory): readonly DslCallCompletionCandidate[] =>
  constructionCandidatesFor(category)
    .filter((spec) => spec.construction)
    .map((spec) => ({
      label: spec.construction,
      apply: spec.construction,
      detail: elementTypeLabels[spec.elementType]
    }));

export const pureGeometryValueConstructionCandidates = (
  interfaceType: "point" | "line" | "path"
): readonly DslCallCompletionCandidate[] => {
  return allConstructionSpecs()
    .filter((spec) => spec.pureValueInterface !== undefined)
    .filter((spec) => isModuleGeometryInterfaceAssignable(spec.pureValueInterface, interfaceType))
    .map((spec) => ({
      label: spec.construction,
      apply: spec.construction,
      detail: elementTypeLabels[spec.elementType]
    }));
};

export const userFacingTransformCopyArguments = (_namespaceTransition?: true) =>
  (void _namespaceTransition, transformCopyDeclarationArguments.filter(arg => !isActivityGateKey(arg.name)));

/** The public construction argument projection is shared by Completion,
 * Signature Help and the generated reference. Runtime-owned model fields
 * and retired activity controls do not become Source arguments. */
export const userFacingConstructionArgumentSpecs = (spec:DslConstructionSpec,_namespaceTransition?:true):readonly DslConstructionSpec["args"][number][] =>
  (void _namespaceTransition, spec.args.filter(arg=>!isActivityGateKey(arg.arg)));

/**
 * The construction spec is the sole argument-key authority. Completion
 * metadata only enriches those keys with the parameter label that the
 * serializer-derived UI metadata already owns; it never broadens the set.
 */
export const argumentCompletionCandidates = (
  spec: DslConstructionSpec,
  usedArgumentNames: ReadonlySet<string>,
  namespaceTransition?: true
): readonly DslCallCompletionCandidate[] => {
  const labels = new Map(
    dslCompletionMetadataForType(spec.elementType).attributes
      .map((parameter) => [parameter.key, parameter.definition.label])
  );
  const excludedExclusiveArgumentNames = new Set(
    (spec.exclusiveGroups ?? [])
      .filter((group) => group.some((arg) => usedArgumentNames.has(arg)))
      .flat(),
  );
  return userFacingConstructionArgumentSpecs(spec, namespaceTransition)
    .filter((arg) => !arg.positional && !usedArgumentNames.has(arg.arg) && !excludedExclusiveArgumentNames.has(arg.arg))
    .map((arg) => ({
      label: arg.arg,
      apply: `${arg.arg}: `,
      detail: labels.get(arg.arg) ?? arg.arg
    }));
};
