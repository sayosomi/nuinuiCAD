import type { DslGeneratedLegacyRangeTarget } from "@nuinuicad/nui-language";
import type { LocalLoopInspectionSelector } from "../scalars/localLoopInspectionCapture";

export type GeneratedLegacyRangeRow = {
  generatedElementId: string;
  ordinal: number;
  binder: number;
  coordinate: number;
  value: number;
  span: { start: number; end: number };
};

/** Internal TS verification seam, not a Host or transport request. */
export type GeneratedLegacyRangeInspection = {
  target: DslGeneratedLegacyRangeTarget;
  complete: (result: { target: DslGeneratedLegacyRangeTarget; status: "complete" | "truncated"; rows: readonly GeneratedLegacyRangeRow[] }) => void;
};

export const generatedLegacyRangeTerminalSelector = (target: DslGeneratedLegacyRangeTarget): LocalLoopInspectionSelector => ({
  ownerElementId: target.ownerElementId,
  ownerStatementId: target.ownerStatementId,
  scopeId: target.scopeId,
  iterationBindingId: target.iterationBindingId,
  requiresExecutionOrdering: false,
  selected: { kind: "binder" }
});
