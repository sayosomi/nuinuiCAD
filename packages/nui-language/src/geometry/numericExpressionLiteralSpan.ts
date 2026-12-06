import type { DslNumericLiteralMetadata } from "../dsl/dslNumericLiteralMetadata";
import { tokenize, type Token } from "./numericExpressionParser";

export type NumericExpressionLiteralSpan = {
  start: number;
  end: number;
};

type AuthoredNumericExpressionLiteralSpan = {
  valueSpan: NumericExpressionLiteralSpan;
  signSpan: NumericExpressionLiteralSpan | null;
  numberSpan: NumericExpressionLiteralSpan;
  metadata: DslNumericLiteralMetadata | null;
};

const numericLiteral = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/;

const canPrecedeUnaryOperator = (token: Token | undefined) =>
  token === undefined ||
  token.type === "leftParen" ||
  token.type === "comma" ||
  token.type === "comparisonOperator" ||
  token.type === "logicalOperator" ||
  (token.type === "operator");

const signedLiteralStart = (tokens: readonly Token[], numberIndex: number) => {
  const sign = tokens[numberIndex - 1];
  if (!sign || sign.type !== "operator" || (sign.value !== "+" && sign.value !== "-")) return null;
  if (sign.end !== tokens[numberIndex].start || !canPrecedeUnaryOperator(tokens[numberIndex - 2])) return null;
  return sign.start;
};

const canPrecedeNumber = (token: Token | undefined) =>
  token === undefined ||
  token.type === "leftParen" ||
  token.type === "comma" ||
  token.type === "comparisonOperator" ||
  token.type === "logicalOperator" ||
  token.type === "operator";

const canFollowNumber = (token: Token | undefined) =>
  token === undefined ||
  token.type === "rightParen" ||
  token.type === "comma" ||
  token.type === "comparisonOperator" ||
  token.type === "logicalOperator" ||
  token.type === "operator";

const isNotNumericExpressionTerm = (tokens: readonly Token[], numberIndex: number) => {
  const token = tokens[numberIndex];
  const previous = tokens[numberIndex - 1];
  const next = tokens[numberIndex + 1];
  const start = signedLiteralStart(tokens, numberIndex) ?? token.start;
  const beforeLiteral = start === token.start ? previous : tokens[numberIndex - 2];
  return !canPrecedeNumber(beforeLiteral) || !canFollowNumber(next);
};

const numericExpressionLiteralSpans = (
  expression: string
): { tokens: Token[]; spans: AuthoredNumericExpressionLiteralSpan[] } | null => {
  let tokens: Token[];
  try {
    tokens = tokenize(expression, true);
  } catch {
    return null;
  }
  const spans = tokens.flatMap((token, index) => {
    if (token.type !== "number" || isNotNumericExpressionTerm(tokens, index)) return [];
    const start = signedLiteralStart(tokens, index) ?? token.start;
    const end = token.end;
    return numericLiteral.test(expression.slice(start, end)) ? [{
      valueSpan: { start, end },
      signSpan: start < token.start ? { start, end: token.start } : null,
      numberSpan: { start: token.start, end },
      metadata: token.metadata ?? null
    }] : [];
  });
  return { tokens, spans };
};

export const findAuthoredNumericExpressionLiteralSpans = (expression: string) =>
  numericExpressionLiteralSpans(expression)?.spans ?? null;

/** Finds lexer-proven numeric literals without interpreting DSL parameter structure. */
export const findNumericExpressionLiteralSpans = (
  expression: string
): NumericExpressionLiteralSpan[] | null => findAuthoredNumericExpressionLiteralSpans(expression)?.map(({ valueSpan }) => valueSpan) ?? null;

/** Finds one lexer-proven numeric literal without interpreting DSL parameter structure. */
export const findAuthoredNumericExpressionLiteralSpanAt = (
  expression: string,
  selection: NumericExpressionLiteralSpan
): AuthoredNumericExpressionLiteralSpan | null => {
  const parsed = numericExpressionLiteralSpans(expression);
  if (!parsed) return null;
  const { tokens, spans: candidates } = parsed;
  const collapsed = selection.start === selection.end;
  const tokenAtCaret = collapsed
    ? tokens.some((token) => token.start <= selection.start && selection.start < (token.type === "number" ? token.metadata?.span.end ?? token.end : token.end))
    : false;
  const matches = candidates.filter(({ valueSpan: candidate }) =>
    collapsed
      ? (candidate.start <= selection.start && selection.start < candidate.end) ||
        (!tokenAtCaret && candidate.end === selection.start)
      : candidate.start === selection.start && candidate.end === selection.end
  );
  return matches.length === 1 ? matches[0] : null;
};

export const findNumericExpressionLiteralSpanAt = (
  expression: string,
  selection: NumericExpressionLiteralSpan
): NumericExpressionLiteralSpan | null =>
  findAuthoredNumericExpressionLiteralSpanAt(expression, selection)?.valueSpan ?? null;
