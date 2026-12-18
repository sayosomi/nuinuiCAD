import { createSelectedNumericSpanProjection, type SelectedLegacyCoordinateArithmeticTarget } from "@nuinuicad/nui-language";

export type SelectedLegacyReferenceTarget = Pick<SelectedLegacyCoordinateArithmeticTarget,
  "elementId" | "key" | "sourceRevision" | "sourceOffset" | "expression"> & {
  referenceSpan: { start: number; end: number };
  referenceBindingId: string;
};

export type SelectedLegacySpliceRequest = {
  target: SelectedLegacyCoordinateArithmeticTarget | SelectedLegacyReferenceTarget;
  sourceRevision: SelectedLegacyCoordinateArithmeticTarget["sourceRevision"];
  runtimeElementId: string;
};

export type MaterializedLegacyArithmeticOperator = {
  runtimeElementId: string;
  key: SelectedLegacyCoordinateArithmeticTarget["key"];
  expression: string;
  operatorSpan: { start: number; end: number };
  rawValue?: number;
  projectConsumedToNormalized: (span: { start: number; end: number }) => { start: number; end: number } | null;
};

/** Only created for an exact selected entry. The caller supplies successful
 * splice events from the existing materialization, in execution order. */
export const traceSelectedLegacySplices = (target: SelectedLegacySpliceRequest["target"]) => {
  const reference = "referenceSpan" in target ? target : undefined;
  const normalizedSpan = "operatorSpan" in target ? target.operatorSpan : target.referenceSpan;
  let { start, end } = normalizedSpan;
  let raw: { value: number; literal: string } | undefined;
  let previousStart = target.expression.length;
  const edits: { start: number; end: number; replacementLength: number }[] = [];
  let valid = Number.isSafeInteger(start) && Number.isSafeInteger(end) && start >= 0 && end <= target.expression.length &&
    ("operator" in target ? end === start + 1 && target.expression.slice(start, end) === target.operator
      : end > start && !!target.referenceBindingId);

  return {
    applied: (from: number, to: number, replacementLength: number, bindingId?: string, value?: number, literal?: string) => {
      if (!valid) return;
      if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 0 || from >= to || to > previousStart) {
        valid = false;
        return;
      }
      previousStart = from;
      edits.push({ start: from, end: to, replacementLength });
      if (from < end && to > start) {
        if (!reference || raw || from !== normalizedSpan.start || to !== normalizedSpan.end ||
          bindingId !== reference.referenceBindingId || typeof value !== "number" || !Number.isFinite(value) ||
          typeof literal !== "string" || literal.length !== replacementLength) {
          valid = false;
          return;
        }
        raw = { value, literal };
        end = start + replacementLength;
      } else if (to <= start) {
        const shift = replacementLength - (to - from);
        start += shift;
        end += shift;
      }
    },
    finish: (expression: string) => {
      if (!valid || expression.slice(start, end) !== ("operator" in target ? target.operator : raw?.literal)) return undefined;
      const projection = createSelectedNumericSpanProjection(target.expression, expression, edits);
      if (!projection) return undefined;
      const projectConsumedToNormalized = (span: { start: number; end: number }) => {
        if (reference) {
          if (!raw || span.start !== start || span.end !== end) return null;
          const projected = projection.reverseProject(span);
          return projected?.start === normalizedSpan.start && projected.end === normalizedSpan.end ? projected : null;
        }
        const startsAtUnary = span.start === start && "operator" in target &&
          (target.operator === "+" || target.operator === "-");
        return (span.start < start || startsAtUnary) && span.end > end ? projection.reverseProject(span) : null;
      };
      return { operatorSpan: { start, end }, ...(raw ? { rawValue: raw.value } : {}), projectConsumedToNormalized };
    }
  };
};
