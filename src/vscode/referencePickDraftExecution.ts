import { extendPhaseSlotForPick } from "@nuinuicad/nui-language";
export { extendPhaseSlotForPick };
import type { CompiledDslDocument, DslReferencePickTarget } from "@nuinuicad/nui-language";

type PhaseTarget = Pick<DslReferencePickTarget, "range" | "role" | "syntax">;

/** A header needs pre-effect geometry, never the published independent Canvas frame. */
export const referencePickDraftExecutionFor = (compiled: CompiledDslDocument, target: PhaseTarget) => {
  const draft = compiled.unassignedReferenceDraft;
  if (!draft || !draft.extendPhase) return draft?.compiled;
  const slot = extendPhaseSlotForPick(compiled, target);
  if (!slot) return undefined;
  return slot.phase === "extendHeader" ? draft.extendPhase.headerCandidate : draft.compiled;
};
