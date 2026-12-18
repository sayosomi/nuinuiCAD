import { rootStageSlotForPick } from "@nuinuicad/nui-language";
export { rootStageSlotForPick };
import type { CompiledDslDocument, DslReferencePickTarget } from "@nuinuicad/nui-language";

type PhaseTarget = Pick<DslReferencePickTarget, "range" | "role" | "syntax">;

/** A header needs pre-effect geometry, never the published independent Canvas frame. */
export const referencePickDraftExecutionFor = (compiled: CompiledDslDocument, target: PhaseTarget) => {
  const draft = compiled.unassignedReferenceDraft;
  if (!draft || !draft.rootStagePhase) return draft?.compiled;
  const slot = rootStageSlotForPick(compiled, target);
  if (!slot) {
    const ordinary = [...compiled.graphUnassignedReferenceTargets?.values() ?? []].some(slots => slots.some(candidate =>
      !candidate.phase && candidate.role === target.role && target.syntax !== "transformationTarget" &&
      candidate.range.from === target.range.from && candidate.range.to === target.range.to));
    return ordinary ? draft.compiled : undefined;
  }
  return slot.phase === "stageHeader" ? draft.rootStagePhase.headerCandidate : draft.compiled;
};
