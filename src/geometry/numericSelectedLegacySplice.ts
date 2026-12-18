import type { SelectedLegacyPointAdditiveTarget } from "@nuinuicad/nui-language";

export type SelectedLegacySpliceRequest = {
  target: SelectedLegacyPointAdditiveTarget;
  sourceRevision: SelectedLegacyPointAdditiveTarget["sourceRevision"];
  runtimeElementId: string;
};

export type MaterializedLegacyAdditiveOperator = {
  runtimeElementId: string;
  key: SelectedLegacyPointAdditiveTarget["key"];
  expression: string;
  operatorSpan: { start: number; end: number };
};

/** Only created for an exact selected entry. The caller supplies successful
 * splice events from the existing materialization, in execution order. */
export const traceSelectedLegacySplices = (target: SelectedLegacyPointAdditiveTarget) => {
  let { start, end } = target.operatorSpan;
  let previousStart = target.expression.length;
  let valid = Number.isSafeInteger(start) && Number.isSafeInteger(end) &&
    end === start + 1 && start >= 0 && target.expression.slice(start, end) === target.operator;

  return {
    applied: (from: number, to: number, replacementLength: number) => {
      if (!valid) return;
      if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 0 ||
          from >= to || to > previousStart || (from < end && to > start)) {
        valid = false;
        return;
      }
      previousStart = from;
      if (to <= start) {
        const shift = replacementLength - (to - from);
        start += shift;
        end += shift;
      }
    },
    finish: (expression: string) =>
      valid && expression.slice(start, end) === target.operator ? { start, end } : undefined
  };
};
