import { classifyDslCaretHit, selectDslCaretTarget } from "../dsl/dslCaretTarget";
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
  if (selection.start !== selection.end) {
    const matches = candidates.filter(({ valueSpan }) =>
      valueSpan.start === selection.start && valueSpan.end === selection.end);
    return matches.length === 1 ? matches[0]! : null;
  }
  const caret = selection.start;
  const inMetadata = tokens.some(token => token.type === "number" && token.metadata &&
    classifyDslCaretHit({ from: token.metadata.span.start, to: token.metadata.span.end }, caret, expression.length) !== "none");
  if (inMetadata) return null;
  const hits = candidates.map(candidate => ({
    candidate,
    span: { from: candidate.valueSpan.start, to: candidate.valueSpan.end }
  }));
  return selectDslCaretTarget(hits, caret, expression.length)?.candidate ?? null;
};

export const findNumericExpressionLiteralSpanAt = (
  expression: string,
  selection: NumericExpressionLiteralSpan
): NumericExpressionLiteralSpan | null =>
  findAuthoredNumericExpressionLiteralSpanAt(expression, selection)?.valueSpan ?? null;
