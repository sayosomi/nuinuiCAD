import type { CompiledDslDocument } from "@nuinuicad/nui-language";
import type { ModuleGeometryRuntimeCompilation } from "@nuinuicad/nui-language";
import { projectDslRevealRuntimeTarget } from "@nuinuicad/nui-language";
import type { ElementId, CadElement } from "../types/geometry";
import type {
  DslCanvasRevealDegradation,
  DslCanvasRevealOwnerFallbackCause,
  DslCanvasRevealResult,
  DslCanvasRevealRuntimeOmissionCause,
  DslCanvasRevealSemanticTarget,
  DslCanvasRevealSourceTarget,
  DslRevealRuntimeSemanticProjection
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
  profileVisibleElementIds: ReadonlySet<ElementId>;
  selectionEligibleElementIds: ReadonlySet<ElementId>;
};

type RuntimeCandidate = ElementId | null;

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

const filterRevealable = ({
  candidates,
  elements,
  effectiveVisibleElementIds,
  effectiveEnabledElementIds,
  profileVisibleElementIds,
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
    let cause: DslCanvasRevealRuntimeOmissionCause | null = null;
    if (!candidate || !elementsById.has(candidate)) cause = "runtime-target-unavailable";
    else if (!effectiveEnabledElementIds.has(candidate)) cause = "disabled";
    else if (!effectiveVisibleElementIds.has(candidate)) cause = "hidden";
    else if (!profileVisibleElementIds.has(candidate)) cause = "profile-excluded";
    else if (!selectionEligibleElementIds.has(candidate)) cause = "runtime-target-unavailable";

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
    profileVisibleElementIds: input.profileVisibleElementIds,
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
  const reference = semantic.reference;
  const fallback = (cause: DslCanvasRevealOwnerFallbackCause) => ownerFallback({
    semantic, cause, ownerSourceStatementIndex, ownerCandidates: projection.ownerCandidates, input
  });
  if (!reference.target || !["resolved", "deferred"].includes(reference.resolution)) {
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
  const projection = projectDslRevealRuntimeTarget(input);
  if (input.target.kind === "statement-owner") {
    return queryDslCanvasRevealRuntimeStatementOwner({ ...input, candidates: projection.candidates });
  }
  const reference = input.target.semantic.reference;
  const unresolvedCause = !reference.target || !["resolved", "deferred"].includes(reference.resolution)
    ? canvasRevealSemanticResolutionCause(input.target.semantic, input.compiled)
    : "unresolved";
  return queryDslCanvasRevealRuntimeSemantic(input.target, { ...projection, unresolvedCause }, input);
};
