import {
  defaultNumericParameterStep,
  findParameterDefinition
} from "../parameters/parameterDefinitions";
import type { CadElement } from "../types/geometry";
import { findAuthoredNumericExpressionLiteralSpanAt } from "../geometry/numericExpressionLiteralSpan";
import { resolveParameterTargetAt, type DslParameterSpanContext,type DslParameterValueSpan } from "./dslParameterSpans";
import type { DslSpan } from "./dslTypes";

export type DslValueStepDirection = -1 | 1;

export type DslValueStepResult = {
  parameterKey: string;
  from: number;
  to: number;
  insert: string;
  selection: DslSpan;
};

const numericLiteral = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/;

type Decimal = {
  sign: 1 | -1;
  digits: string;
  scale: number;
};

// BigInt literals are avoided: the darwin build target (safari13) cannot
// represent the `0n` syntax && its tolerated transform emits a warning.
const zeroBigInt = BigInt(0);
const tenBigInt = BigInt(10);

const decimalFromText = (text: string): Decimal | null => {
  const match = text.match(/^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:e([+-]?\d+))?$/i);
  if (!match) return null;
  const number = Number(text);
  if (!Number.isFinite(number)) return null;
  // Output accepts exponent notation. A value that evaluates to zero
  // needs no exponent expansion, even for an underflowed literal.
  if (number === 0) return { sign: 1, digits: "0", scale: 0 };

  const sign = match[1] === "-" ? -1 : 1;
  const integer = match[2] ?? "0";
  const fraction = match[3] ?? match[4] ?? "";
  const exponent = Number(match[5] ?? "0");
  if (!Number.isInteger(exponent)) return null;
  let digits = `${integer}${fraction}`.replace(/^0+/, "") || "0";
  let scale = fraction.length - exponent;
  if (scale < 0) {
    digits += "0".repeat(-scale);
    scale = 0;
  }
  return { sign, digits, scale };
};

const decimalFromStep = (step: number) =>
  Number.isFinite(step) && step > 0 ? decimalFromText(`${step}`) : null;

const scaleDecimal = (decimal: Decimal, scale: number) => {
  if (scale < decimal.scale) return null;
  return BigInt(decimal.sign) * BigInt(decimal.digits) * (tenBigInt ** BigInt(scale - decimal.scale));
};

const formatDecimal = (value: bigint, scale: number) => {
  if (value === zeroBigInt) return "0";
  const sign = value < zeroBigInt ? "-" : "";
  let digits = (value < zeroBigInt ? -value : value).toString();
  if (scale > 0) {
    digits = digits.padStart(scale + 1, "0");
    digits = `${digits.slice(0, -scale)}.${digits.slice(-scale)}`.replace(/\.?0+$/, "");
  }
  return `${sign}${digits}`;
};

const stepDecimal = (
  literal: string,
  step: number,
  direction: DslValueStepDirection
) => {
  const value = decimalFromText(literal);
  const amount = decimalFromStep(step);
  if (!value || !amount) return null;
  const scale = Math.max(value.scale, amount.scale);
  const scaledValue = scaleDecimal(value, scale);
  const scaledAmount = scaleDecimal(amount, scale);
  if (scaledValue === null || scaledAmount === null) return null;
  const next = formatDecimal(scaledValue + BigInt(direction) * scaledAmount, scale);
  return Number.isFinite(Number(next)) ? next : null;
};

/** Adds a positive finite step to an ordinary DSL expression literal. */
export const stepDslNumericLiteral = (literal: string, step: number, direction: DslValueStepDirection) =>
  numericLiteral.test(literal) ? stepDecimal(literal, step, direction) : null;

/** Formats a finite JavaScript number as the exponent-free DSL numeric grammar requires. */
export const finiteDslNumericLiteral = (value: number): string | null => {
  if (!Number.isFinite(value)) return null;
  const source = `${value}`;
  const exponentMarker = source.search(/e/i);
  if (exponentMarker < 0) return source;

  const sign = source.startsWith("-") ? "-" : "";
  const unsigned = sign ? source.slice(1) : source;
  const [coefficient, exponentText] = unsigned.split(/e/i);
  const exponent = Number(exponentText);
  if (!coefficient || !Number.isInteger(exponent)) return null;
  const [integer, fraction = ""] = coefficient.split(".");
  const digits = `${integer}${fraction}`.replace(/^0+/, "") || "0";
  const decimalIndex = integer.length + exponent;
  if (decimalIndex <= 0) return `${sign}0.${"0".repeat(-decimalIndex)}${digits}`;
  if (decimalIndex >= digits.length) return `${sign}${digits}${"0".repeat(decimalIndex - digits.length)}`;
  return `${sign}${digits.slice(0, decimalIndex)}.${digits.slice(decimalIndex)}`;
};

export const steppedNumberWithinBounds = (
  literal: string,
  step: number,
  direction: DslValueStepDirection,
  min?: number,
  max?: number
): string | null => {
  const current = Number(literal);
  if (!Number.isFinite(current)) return null;

  // An outward step at a bound is a true no-op, not a spelling normalization.
  if ((direction < 0 && current === min) || (direction > 0 && current === max)) return null;

  // An initially out-of-range value may only move toward the allowed interval.
  // This prevents a right step from decreasing || a left step from increasing.
  if (min !== undefined && current < min) return direction > 0 ? finiteDslNumericLiteral(min) : null;
  if (max !== undefined && current > max) return direction < 0 ? finiteDslNumericLiteral(max) : null;

  const stepped = stepDecimal(literal, step, direction);
  if (stepped === null) return null;
  const next = Number(stepped);
  if (!Number.isFinite(next)) return null;
  if (min !== undefined && next < min) return finiteDslNumericLiteral(min);
  if (max !== undefined && next > max) return finiteDslNumericLiteral(max);
  return stepped;
};

/** Shared numeric edit for browser paths that have already proven the value region. */
export const resolveDslNumericLiteralStep = (
  expression: string,
  selection: DslSpan,
  direction: DslValueStepDirection
) => {
  const authored = findAuthoredNumericExpressionLiteralSpanAt(expression, selection);
  if (!authored) return null;
  const { valueSpan: span, metadata } = authored;
  const options = metadata?.options;
  const current = expression.slice(span.start, span.end);
  const insert = steppedNumberWithinBounds(current, options?.step ?? defaultNumericParameterStep, direction, options?.min, options?.max);
  return insert !== null && insert !== current ? { ...span, insert } : null;
};

export const choiceAfterStep = (
  value: string,
  options: readonly string[],
  direction: DslValueStepDirection
) => {
  const index = options.indexOf(value);
  if (index < 0 || options.length === 0) return null;
  return options[(index + direction + options.length) % options.length] ?? null;
};

const quotedExpressionSpan = (lineText: string, span: DslSpan): DslSpan | null => {
  const quote = lineText[span.start];
  if ((quote !== "\"" && quote !== "'") || lineText[span.end - 1] !== quote) return span;
  const inner = { start: span.start + 1, end: span.end - 1 };
  // Unescaping would invalidate offsets. Numeric-expression serialization does
  // not require escapes, so leave ambiguous source safely untouched.
  return lineText.slice(inner.start, inner.end).includes("\\") ? null : inner;
};

/**
 * Resolves && rewrites one editor-native value without parsing parameter mappings
 * independently. Parameter/span semantics are owned by resolveParameterTargetAt.
 */
export const resolveDslValueStep = (
  lineText: string,
  element: CadElement,
  selection: DslSpan,
  direction: DslValueStepDirection,
  context: DslParameterSpanContext = {}
): DslValueStepResult | null => {
  const target = resolveParameterTargetAt(lineText, element, selection, context);
  if (!target) return null;
  return resolveDslValueStepForTarget(lineText,element,selection,direction,target);
};

/** Operation policy consumes an independently established parameter span. */
export const resolveDslValueStepForTarget = (lineText:string,element:CadElement,selection:DslSpan,
  direction:DslValueStepDirection,target:DslParameterValueSpan):DslValueStepResult|null=>{
  const value = lineText.slice(target.start, target.end);
  const definition = findParameterDefinition(element, target.parameterKey);
  if (!definition || definition.kind === "number") {
    const expressionSpan = quotedExpressionSpan(lineText, target);
    if (!expressionSpan) return null;
    const literal = resolveDslNumericLiteralStep(
      lineText.slice(expressionSpan.start, expressionSpan.end),
      { start: selection.start - expressionSpan.start, end: selection.end - expressionSpan.start },
      direction
    );
    if (!literal) return null;
    const from = expressionSpan.start + literal.start;
    const to = expressionSpan.start + literal.end;
    const { insert } = literal;
    return {
      parameterKey: target.parameterKey,
      from,
      to,
      insert,
      selection: { start: from, end: from + insert.length }
    };
  }
  if (selection.start !== selection.end &&
    (selection.start !== target.start || selection.end !== target.end)) return null;
  let insert: string | null = null;
  if (definition.kind === "boolean") {
    insert = value === "true" ? "false" : value === "false" ? "true" : null;
  } else if (definition.kind === "choice" && definition.choiceOptions && value.startsWith("@")) {
    const option = choiceAfterStep(value.slice(1), definition.choiceOptions, direction);
    if (option !== null) insert = `@${option}`;
  }
  if (insert === null || insert === value) return null;
  return {
    parameterKey: target.parameterKey,
    from: target.start,
    to: target.end,
    insert,
    selection: { start: target.start, end: target.start + insert.length }
  };
};
