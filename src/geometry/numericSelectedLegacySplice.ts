import { createSelectedNumericSpanProjection, type SelectedLegacyCoordinateArithmeticTarget } from "@nuinuicad/nui-language";

export type SelectedLegacySpliceRequest = {
  target: SelectedLegacyCoordinateArithmeticTarget;
  sourceRevision: SelectedLegacyCoordinateArithmeticTarget["sourceRevision"];
  runtimeElementId: string;
};

export type MaterializedLegacyArithmeticOperator = {
  runtimeElementId: string;
  key: SelectedLegacyCoordinateArithmeticTarget["key"];
  expression: string;
  operatorSpan: { start: number; end: number };
  projectConsumedToNormalized: (span: { start: number; end: number }) => { start: number; end: number } | null;
};

/** Only created for an exact selected entry. The caller supplies successful
 * splice events from the existing materialization, in execution order. */
export const traceSelectedLegacySplices = (target: SelectedLegacyCoordinateArithmeticTarget) => {
  let { start, end } = target.operatorSpan;
  let previousStart = target.expression.length;
  const edits: { start: number; end: number; replacementLength: number }[] = [];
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
      edits.push({ start: from, end: to, replacementLength });
      if (to <= start) {
        const shift = replacementLength - (to - from);
        start += shift;
        end += shift;
      }
    },
    finish: (expression: string) => {
      if (!valid || expression.slice(start, end) !== target.operator) return undefined;
      const projection = createSelectedNumericSpanProjection(target.expression, expression, edits);
      if (!projection) return undefined;
      return {
        operatorSpan: { start, end },
        projectConsumedToNormalized: (span: { start: number; end: number }) =>
          span.start < start && span.end > end ? projection.reverseProject(span) : null
      };
    }
  };
};
