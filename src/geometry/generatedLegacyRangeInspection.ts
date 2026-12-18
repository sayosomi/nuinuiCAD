import { isNumericArithmeticOperator, type DslGeneratedLegacyRangeTarget, type CompiledDslDocument } from "@nuinuicad/nui-language";
import type { LocalLoopInspectionSelector } from "../scalars/localLoopInspectionCapture";

export type GeneratedLegacyRangeRow = {
  generatedElementId: string;
  ordinal: number;
  binder: number;
  coordinate: number;
  value: number;
  span: { start: number; end: number };
};

export const generatedLegacyRowForPayload = ({
  generatedElementId, ordinal, binder, coordinate, value, span
}: GeneratedLegacyRangeRow): GeneratedLegacyRangeRow => ({ generatedElementId, ordinal, binder, coordinate, value, span });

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
  requiresExecutionOrdering: target.executionMode === "ordered",
  selected: { kind: "binder" }
});

export type GeneratedLegacyRangeSelector = Omit<DslGeneratedLegacyRangeTarget, "source"> & {
  ownerStatementIndex: number;
  templateElementId: string;
  templateStatementIndex: number;
  parameterKey: "x" | "y";
  normalizedExpression: string;
} & (
  | { operatorSpan: GeneratedLegacyRangeRow["span"] }
  | { referenceSpan: GeneratedLegacyRangeRow["span"]; referenceBindingId: string }
);

export type GeneratedLegacyRangeResult = {
  selector: GeneratedLegacyRangeSelector;
  status: "complete" | "truncated";
  rows: readonly GeneratedLegacyRangeRow[];
};

const maxBytes = 1_048_576;
const maxRows = 1_000;
const bytes = new TextEncoder();
const record = (value: unknown, keys: readonly string[]): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value) &&
  Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
const integer = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const id = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 1024;
const span = (value: unknown): value is GeneratedLegacyRangeRow["span"] =>
  record(value, ["start", "end"]) && integer(value.start) && integer(value.end) && value.start < value.end;

export const parseGeneratedLegacyRangeSelector = (value: unknown): GeneratedLegacyRangeSelector | undefined => {
  const common = ["executionMode", "ownerElementId", "ownerStatementId", "ownerStatementIndex", "scopeId", "iterationBindingId",
    "templateElementId", "templateStatementId", "templateStatementIndex", "parameterKey", "normalizedExpression"];
  const reference = value !== null && typeof value === "object" && Object.hasOwn(value, "referenceSpan");
  if (!record(value, reference ? [...common, "referenceSpan", "referenceBindingId"] : [...common, "operatorSpan"]) ||
      (value.executionMode !== "generic" && value.executionMode !== "ordered") ||
      !id(value.ownerElementId) || !id(value.ownerStatementId) || !id(value.templateElementId) ||
      !id(value.templateStatementId) || value.ownerElementId === value.templateElementId ||
      value.ownerStatementId === value.templateStatementId ||
      value.scopeId !== `for:${value.ownerStatementId}` || value.iterationBindingId !== `binding:iteration:${value.ownerStatementId}` ||
      !integer(value.ownerStatementIndex) || !integer(value.templateStatementIndex) ||
      value.ownerStatementIndex >= value.templateStatementIndex ||
      (value.parameterKey !== "x" && value.parameterKey !== "y") ||
      typeof value.normalizedExpression !== "string" || value.normalizedExpression.length > maxBytes ||
      bytes.encode(JSON.stringify(value)).length > maxBytes) return undefined;
  if (reference) {
    if (!id(value.referenceBindingId) || !span(value.referenceSpan) ||
        value.referenceSpan.end > value.normalizedExpression.length) return undefined;
  } else if (!span(value.operatorSpan) || value.operatorSpan.start < 1 || value.operatorSpan.end !== value.operatorSpan.start + 1 ||
      value.operatorSpan.end >= value.normalizedExpression.length ||
      !isNumericArithmeticOperator(value.normalizedExpression.slice(value.operatorSpan.start, value.operatorSpan.end))) return undefined;
  return value as GeneratedLegacyRangeSelector;
};

export const sameGeneratedLegacyRangeSelector = (
  a: GeneratedLegacyRangeSelector | undefined, b: GeneratedLegacyRangeSelector | undefined
): boolean => a === b || !!a && !!b &&
  a.executionMode === b.executionMode && a.ownerElementId === b.ownerElementId && a.ownerStatementId === b.ownerStatementId && a.ownerStatementIndex === b.ownerStatementIndex &&
  a.scopeId === b.scopeId && a.iterationBindingId === b.iterationBindingId &&
  a.templateElementId === b.templateElementId && a.templateStatementId === b.templateStatementId &&
  a.templateStatementIndex === b.templateStatementIndex && a.parameterKey === b.parameterKey &&
  a.normalizedExpression === b.normalizedExpression &&
  ("referenceSpan" in a
    ? "referenceSpan" in b && a.referenceBindingId === b.referenceBindingId &&
      a.referenceSpan.start === b.referenceSpan.start && a.referenceSpan.end === b.referenceSpan.end
    : "operatorSpan" in b && a.operatorSpan.start === b.operatorSpan.start && a.operatorSpan.end === b.operatorSpan.end);

export const parseGeneratedLegacyRangeResult = (value: unknown): GeneratedLegacyRangeResult | undefined => {
  if (!record(value, ["selector", "status", "rows"]) ||
    (value.status !== "complete" && value.status !== "truncated") ||
    !Array.isArray(value.rows) || value.rows.length > maxRows) return undefined;
  const selector = parseGeneratedLegacyRangeSelector(value.selector);
  if (!selector) return undefined;
  let previous = -1;
  const seen = new Set<string>();
  for (const row of value.rows) {
    if (!record(row, ["generatedElementId", "ordinal", "binder", "coordinate", "value", "span"]) || !id(row.generatedElementId) ||
      !integer(row.ordinal) || row.ordinal <= previous || seen.has(row.generatedElementId) ||
      !finite(row.binder) || !finite(row.coordinate) || !finite(row.value) || !span(row.span) ||
      ("referenceSpan" in selector
        ? row.span.start !== selector.referenceSpan.start || row.span.end !== selector.referenceSpan.end
        : row.span.start > selector.operatorSpan.start || row.span.end <= selector.operatorSpan.end ||
          (row.span.start === selector.operatorSpan.start &&
            !"+-".includes(selector.normalizedExpression[selector.operatorSpan.start]!)) ||
          row.span.end > selector.normalizedExpression.length)) return undefined;
    previous = row.ordinal;
    seen.add(row.generatedElementId);
  }
  if (bytes.encode(JSON.stringify(value)).length > maxBytes) return undefined;
  return value as GeneratedLegacyRangeResult;
};

/** Project existing compiler IDs only after the command has re-proved the
 * selected caret against the exact current artifact. */
export const generatedLegacyRangeSelectorFor = (
  compiled: CompiledDslDocument, target: DslGeneratedLegacyRangeTarget
) => {
  const statement = compiled.statementMap;
  const ownerStatementIndex = statement?.statementIndexByStatementId?.get(target.ownerStatementId);
  const templateStatementIndex = statement?.statementIndexByStatementId?.get(target.templateStatementId);
  if (!statement || ownerStatementIndex === undefined || templateStatementIndex === undefined ||
      target.source.sourceRevision !== compiled.spans.sourceMap.sourceRevision ||
      target.executionMode !== (compiled.bindingVersions?.requiresExecutionOrdering ? "ordered" : "generic") ||
      statement.elementIdByStatementIndex.get(ownerStatementIndex) !== target.ownerElementId ||
      statement.elementIdByStatementIndex.get(templateStatementIndex) !== target.source.elementId) return undefined;
  return parseGeneratedLegacyRangeSelector({
    executionMode: target.executionMode, ownerElementId: target.ownerElementId, ownerStatementId: target.ownerStatementId, ownerStatementIndex,
    scopeId: target.scopeId, iterationBindingId: target.iterationBindingId,
    templateElementId: target.source.elementId, templateStatementId: target.templateStatementId, templateStatementIndex,
    parameterKey: target.source.key, normalizedExpression: target.source.expression,
    ...("referenceSpan" in target.source
      ? { referenceSpan: target.source.referenceSpan, referenceBindingId: target.source.referenceBindingId }
      : { operatorSpan: target.source.operatorSpan })
  });
};
