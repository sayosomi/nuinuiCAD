// Flat, single-pass tokenizer for typed scalar expressions. Handles
// operators, parentheses, comma, colon, choice `@option` markers, and bare
// lexical references; delegates every literal-shaped token (quote/digit/identifier start) to
// scanScalarLiteral so literal classification lives in exactly one place.
//
// Stops at the first error (its own, || scanScalarLiteral's) rather than
// attempting recovery - matches expressionParser.ts's exclusive
// success/failure contract, && guarantees termination on malformed input.

import { IDENTIFIER_PATTERN, isScalarIdentifierCharacterAt, scanScalarLiteral, type ScalarLiteralToken, type ScalarSpan } from "./literalScanner";
import type { ScalarExpressionIssueCode } from "./expressionAst";
import { scanDslNumericLiteralMetadata, type DslNumericLiteralMetadata } from "../dsl/dslNumericLiteralMetadata";
import {
  isDslReferencePropertyBoundary,
  parseDslSourceReferenceAt,
  readDslReferenceRolePostfix,
  UNASSIGNED_GEOMETRY_REFERENCE_TOKEN,
  type DslReferencePostfix,
  type DslSourceReference
} from "../dsl/dslReferenceTokens";

export type ScalarExpressionOperatorSymbol =
  | "??"
  | "||"
  | "&&"
  | "=="
  | "!="
  | "<"
  | "<="
  | ">"
  | ">="
  | "+"
  | "-"
  | "*"
  | "/"
  | "%"
  | "^"
  | "!";

export type ScalarExpressionToken =
  | { readonly kind: "leftParen"; readonly span: ScalarSpan }
  | { readonly kind: "rightParen"; readonly span: ScalarSpan }
  | { readonly kind: "leftBrace"; readonly span: ScalarSpan }
  | { readonly kind: "rightBrace"; readonly span: ScalarSpan }
  | { readonly kind: "leftBracket"; readonly span: ScalarSpan }
  | { readonly kind: "rightBracket"; readonly span: ScalarSpan }
  | { readonly kind: "comma"; readonly span: ScalarSpan }
  | { readonly kind: "colon"; readonly span: ScalarSpan }
  | { readonly kind: "arrow"; readonly span: ScalarSpan }
  | { readonly kind: "operator"; readonly value: ScalarExpressionOperatorSymbol; readonly span: ScalarSpan }
  | { readonly kind: "reference"; readonly name: string; readonly nameSpan: ScalarSpan; readonly span: ScalarSpan }
  | { readonly kind: "geometryProperty"; readonly elementName: string; readonly elementNameSpan: ScalarSpan; readonly property: string; readonly propertySpan: ScalarSpan; readonly span: ScalarSpan }
  | { readonly kind: "postfixProperty"; readonly property: string; readonly propertySpan: ScalarSpan; readonly span: ScalarSpan }
  | { readonly kind: "rolePostfixProperty"; readonly role: "member" | "geometry"; readonly optional: boolean;
      readonly property: string; readonly propertySpan: ScalarSpan; readonly operatorSpan: ScalarSpan; readonly span: ScalarSpan }
  | { readonly kind: "optionalPostfixProperty"; readonly property: string; readonly propertySpan: ScalarSpan; readonly operatorSpan: ScalarSpan; readonly span: ScalarSpan }
  | { readonly kind: "literal"; readonly literal: ScalarLiteralToken; readonly choiceMarker?: true; readonly numericMetadata?: DslNumericLiteralMetadata };

export interface ScalarExpressionTokenizeError {
  readonly code: ScalarExpressionIssueCode;
  readonly span: ScalarSpan;
  readonly message: string;
}

export interface ScalarExpressionTokenizeResult {
  readonly tokens: readonly ScalarExpressionToken[];
  readonly error: ScalarExpressionTokenizeError | null;
}

// Checked before 1-char operators so ` && `/` || `/`==`/`!=`/`>=`/`<=` never
// tokenize as two separate single-char operators.
const TWO_CHAR_OPERATORS = new Set(["??", "&&", "||", "==", "!=", ">=", "<="]);
const ONE_CHAR_OPERATORS = new Set(["+", "-", "*", "/", "%", "^", "<", ">", "!"]);
const WORD_OPERATORS: Readonly<Record<string, ScalarExpressionOperatorSymbol>> = {
  and: "&&",
  or: "||",
  not: "!"
};

const isWhitespace = (char: string) => char === " " || char === "\t" || char === "\n" || char === "\r";

const skipWhitespace = (source: string, start: number, end: number): number => {
  let index = start;
  while (index < end && isWhitespace(source[index]!)) index += 1;
  return index;
};

const isOptionalSomeArm = (source: string, wordEnd: number, end: number): boolean => {
  const next = skipWhitespace(source, wordEnd, end);
  if (source.slice(next, next + 2) === "=>") return true;
  const binder = IDENTIFIER_PATTERN.exec(source.slice(next, end))?.[0];
  if (!binder) return false;
  const arrow = skipWhitespace(source, next + binder.length, end);
  return source.slice(arrow, arrow + 2) === "=>";
};

const sourceReferenceToken = (reference: DslSourceReference): ScalarExpressionToken => {
  if (reference.property && reference.propertyRange) {
    return {
      kind: "geometryProperty",
      elementName: reference.pathText,
      elementNameSpan: reference.pathRange,
      property: reference.property,
      propertySpan: reference.propertyRange,
      span: reference.fullRange
    };
  }
  return { kind: "reference", name: reference.pathText, nameSpan: reference.pathRange, span: reference.fullRange };
};

const emitRolePostfix = (tokens: ScalarExpressionToken[], postfix: readonly DslReferencePostfix[]): void => {
  for (const part of postfix) {
    // Scalar expression parsing owns bracket interiors and precedence.
    if (part.kind === "index") continue;
    tokens.push({ kind: "rolePostfixProperty", role: part.kind, optional: part.optional, property: part.name,
      operatorSpan: part.markerRange, propertySpan: part.nameRange,
      span: { start: part.markerRange.start, end: part.nameRange.end } });
  }
};

const emitSourceReference = (tokens: ScalarExpressionToken[], reference: DslSourceReference): void => {
  if (!reference.postfix) {
    tokens.push(sourceReferenceToken(reference));
    return;
  }
  tokens.push({ kind: "reference", name: reference.pathText, nameSpan: reference.pathRange, span: reference.pathRange });
  emitRolePostfix(tokens, reference.postfix);
};

const choiceLiteralToken = (raw: string, span: ScalarSpan): Extract<ScalarExpressionToken, { kind: "literal" }> => ({
  kind: "literal",
  literal: { kind: "choice", raw, span }
});

const wordOperatorAt = (source: string, index: number, start: number, end: number): string | undefined => {
  return Object.keys(WORD_OPERATORS).find((word) => {
    if (!source.startsWith(word, index)) return false;
    const previousIsIdentifier = index > start && isScalarIdentifierCharacterAt(source, index - 1);
    const nextIndex = index + word.length;
    const nextIsIdentifier = nextIndex < end && isScalarIdentifierCharacterAt(source, nextIndex);
    return !previousIsIdentifier && !nextIsIdentifier;
  });
};

/** Shared word-operator scan for expression-shape classification. */
export const containsScalarWordOperator = (source: string): boolean => {
  for (let index = 0; index < source.length; index += 1) {
    if (wordOperatorAt(source, index, 0, source.length)) return true;
  }
  return false;
};

/** Cheap lexical gate before asking the parser about a missing final operand.
 * This is not syntax validation: it may admit a suffix inside another token. */
export const mayEndWithScalarOperator = (source: string): boolean => {
  const end = source.trimEnd().length;
  return ONE_CHAR_OPERATORS.has(source.slice(end - 1, end)) ||
    TWO_CHAR_OPERATORS.has(source.slice(end - 2, end)) ||
    Object.keys(WORD_OPERATORS).some(word =>
      end >= word.length && wordOperatorAt(source, end - word.length, 0, end) === word);
};

const remapLiteralIssueCode = (issueCode: string): ScalarExpressionIssueCode =>
  issueCode === "invalid-literal-token" ? "unexpected-token" : (issueCode as ScalarExpressionIssueCode);

const isNonCallableValueTail = (token: ScalarExpressionToken | undefined): boolean => {
  if (token?.kind === "literal") return token.literal.kind !== "choice" || token.choiceMarker === true || token.literal.raw === "none";
  return token?.kind === "geometryProperty" || token?.kind === "postfixProperty" || token?.kind === "optionalPostfixProperty" || token?.kind === "rolePostfixProperty" ||
    token?.kind === "rightParen" || token?.kind === "rightBracket" || token?.kind === "rightBrace";
};

/**
 * Tokenizes exactly the range `[span.start, span.end)` of `source`, never
 * reading past `span.end`. All token spans are absolute offsets into
 * `source`, matching scanScalarLiteral's own convention.
 */
export const tokenizeScalarExpression = (
  source: string,
  span: ScalarSpan,
  options: { rolePostfix?: boolean; referencePickAuthoringMarkers?: boolean } = {}
): ScalarExpressionTokenizeResult => {
  const tokens: ScalarExpressionToken[] = [];
  const end = Math.min(span.end, source.length);
  let index = Math.max(span.start, 0);
  const referenceOptions = { parseOccurrenceIndex: false, rolePostfix: options.rolePostfix };

  while (index < end) {
    const char = source[index];
    if (isWhitespace(char)) {
      index += 1;
      continue;
    }

    // Only the Source authoring-slot query opts into this token. Keep the
    // exact marker as its own reference spelling; no fake identifier or
    // different source offsets enter the formal parser or evaluator.
    const pickMarker=UNASSIGNED_GEOMETRY_REFERENCE_TOKEN;
    if(options.referencePickAuthoringMarkers&&index+pickMarker.length<=end&&source.startsWith(pickMarker,index)){
      const span={start:index,end:index+pickMarker.length};
      tokens.push({kind:"reference",name:pickMarker,nameSpan:span,span});
      index=span.end;
      continue;
    }

    if (options.rolePostfix && char === "[") {
      const previous = tokens.at(-1);
      if (previous?.kind === "literal" && previous.numericMetadata) {
        return {
          tokens,
          error: {
            code: "invalid-number-literal-options",
            span: previous.numericMetadata.span,
            message: "数値リテラルの設定を含む値に index は指定できません。"
          }
        };
      }
    }

    if (char === "(") {
      // Bare names can still open ordinary named calls. A completed, non-callable
      // value cannot take an options list (including a second numeric suffix).
      const previous = tokens.at(-1);
      if (previous?.kind === "literal" && previous.numericMetadata) {
        const repeated = scanDslNumericLiteralMetadata(source, index, end);
        return {
          tokens,
          error: {
            code: "invalid-number-literal-options",
            span: repeated?.kind === "valid" ? repeated.metadata.span : repeated?.suffixSpan ?? { start: index, end: index + 1 },
            message: "数値リテラルの設定は1回だけ指定してください。"
          }
        };
      }
      if (isNonCallableValueTail(previous)) {
        const keyStart = skipWhitespace(source, index + 1, end);
        const key = IDENTIFIER_PATTERN.exec(source.slice(keyStart, end))?.[0];
        const colon = key ? skipWhitespace(source, keyStart + key.length, end) : end;
        if (colon < end && source[colon] === ":" && source[colon + 1] !== ":") {
          const suffix = scanDslNumericLiteralMetadata(source, index, end);
          return {
            tokens,
            error: {
              code: "invalid-number-literal-options",
              span: suffix?.kind === "valid" ? suffix.metadata.span : suffix?.span ?? { start: index, end: index + 1 },
              message: "数値リテラルの設定は数値の直後に1回だけ指定してください。"
            }
          };
        }
      }
      tokens.push({ kind: "leftParen", span: { start: index, end: index + 1 } });
      index += 1;
      continue;
    }
    if (char === ")") {
      tokens.push({ kind: "rightParen", span: { start: index, end: index + 1 } });
      index += 1;
      continue;
    }
    if (char === "{") {
      tokens.push({ kind: "leftBrace", span: { start: index, end: index + 1 } });
      index += 1;
      continue;
    }
    if (char === "}") {
      tokens.push({ kind: "rightBrace", span: { start: index, end: index + 1 } });
      index += 1;
      continue;
    }
    if (char === "[") {
      tokens.push({ kind: "leftBracket", span: { start: index, end: index + 1 } });
      index += 1;
      continue;
    }
    if (char === "]") {
      tokens.push({ kind: "rightBracket", span: { start: index, end: index + 1 } });
      index += 1;
      continue;
    }
    if (options.rolePostfix && (char === "." || char === "?" || char === "#")) {
      const receiver = tokens.at(-1);
      if ((receiver?.kind === "rightBracket" || receiver?.kind === "rightParen") &&
          (receiver.span.end === index || (char === "?" && (source[index + 1] === "." || source[index + 1] === "#")))) {
        const postfix = readDslReferenceRolePostfix(source, index, end, referenceOptions);
        if (postfix.kind === "invalid") {
          return { tokens, error: { code: "unexpected-token", span: postfix.error.range, message: postfix.error.message } };
        }
        if (postfix.end > index) {
          emitRolePostfix(tokens, postfix.postfix);
          index = postfix.end;
          continue;
        }
      }
    }
    if (!options.rolePostfix && source.slice(index, index + 2) === "?.") {
      let propertyEnd = index + 2;
      while (propertyEnd < end && !isDslReferencePropertyBoundary(source[propertyEnd]!)) propertyEnd += 1;
      if (propertyEnd > index + 2) {
        tokens.push({
          kind: "optionalPostfixProperty",
          property: source.slice(index + 2, propertyEnd),
          propertySpan: { start: index + 2, end: propertyEnd },
          operatorSpan: { start: index, end: index + 2 },
          span: { start: index, end: propertyEnd }
        });
        index = propertyEnd;
        continue;
      }
    }
    if (char === "." && index + 1 < end && !/[0-9]/.test(source[index + 1]!)) {
      let propertyEnd = index + 1;
      while (propertyEnd < end && !isDslReferencePropertyBoundary(source[propertyEnd]!)) propertyEnd += 1;
      if (propertyEnd > index + 1) {
        tokens.push({
          kind: "postfixProperty",
          property: source.slice(index + 1, propertyEnd),
          propertySpan: { start: index + 1, end: propertyEnd },
          span: { start: index, end: propertyEnd }
        });
        index = propertyEnd;
        continue;
      }
    }
    if (char === ",") {
      tokens.push({ kind: "comma", span: { start: index, end: index + 1 } });
      index += 1;
      continue;
    }
    if (source.slice(index, index + 2) === "::") {
      const parsed = parseDslSourceReferenceAt(source, index, end, referenceOptions);
      if (parsed.kind === "invalid") {
        return { tokens, error: { code: "unexpected-token", span: parsed.error.range, message: parsed.error.message } };
      }
      const reference = parsed.reference;
      const next = skipWhitespace(source, parsed.end, end);
      if (!reference.property && !reference.postfix?.length && source[next] === "(") {
        tokens.push(choiceLiteralToken(reference.pathText, reference.pathRange));
      } else {
        emitSourceReference(tokens, reference);
      }
      index = parsed.end;
      continue;
    }
    if (char === ":") {
      tokens.push({ kind: "colon", span: { start: index, end: index + 1 } });
      index += 1;
      continue;
    }

    const twoChar = index + 1 < end ? source.slice(index, index + 2) : "";
    if (twoChar === "=>") {
      tokens.push({ kind: "arrow", span: { start: index, end: index + 2 } });
      index += 2;
      continue;
    }
    if (TWO_CHAR_OPERATORS.has(twoChar)) {
      tokens.push({ kind: "operator", value: twoChar as ScalarExpressionOperatorSymbol, span: { start: index, end: index + 2 } });
      index += 2;
      continue;
    }

    if (ONE_CHAR_OPERATORS.has(char)) {
      tokens.push({ kind: "operator", value: char as ScalarExpressionOperatorSymbol, span: { start: index, end: index + 1 } });
      index += 1;
      continue;
    }

    const wordOperator = wordOperatorAt(source, index, span.start, end);
    if (wordOperator) {
      tokens.push({
        kind: "operator",
        value: WORD_OPERATORS[wordOperator],
        span: { start: index, end: index + wordOperator.length }
      });
      index += wordOperator.length;
      continue;
    }

    if (char === "@") {
      const optionStart = index + 1;
      if (source[optionStart] === '"' || source[optionStart] === "'") {
        const option = scanScalarLiteral(source, { start: optionStart, end });
        return {
          tokens,
          error: { code: "unexpected-token", span: option.span, message: "choice option名に引用符は使えません。" }
        };
      }
      const option = IDENTIFIER_PATTERN.exec(source.slice(optionStart, end))?.[0];
      if (!option) {
        return {
          tokens,
          error: { code: "unexpected-token", span: { start: index, end: index + 1 }, message: "「@」の後にchoice option名が必要です。" }
        };
      }
      const optionEnd = optionStart + option.length;
      tokens.push({ ...choiceLiteralToken(option, { start: index, end: optionEnd }), choiceMarker: true });
      index = optionEnd;
      continue;
    }

    // Everything else (quote, digit, `.digit`, identifier, || any
    // unrecognized character) is scanScalarLiteral's call to make - it
    // already owns the "is this the start of a valid literal" decision.
    const result = scanScalarLiteral(source, { start: index, end });
    if (result.kind === "error") {
      return {
        tokens,
        error: { code: remapLiteralIssueCode(result.issueCode), span: result.span, message: result.message }
      };
    }
    if (result.kind === "choice") {
      if (["if", "else", "match", "none"].includes(result.raw) || (result.raw === "some" && isOptionalSomeArm(source, result.span.end, end))) {
        tokens.push({ kind: "literal", literal: result });
        index = result.span.end;
        continue;
      }

      const parsed = parseDslSourceReferenceAt(source, index, end, referenceOptions);
      if (parsed.kind === "invalid") {
        return { tokens, error: { code: "unexpected-token", span: parsed.error.range, message: parsed.error.message } };
      }
      const reference = parsed.reference;
      const next = skipWhitespace(source, parsed.end, end);
      const isSimpleRelativeName = !reference.path.absolute && reference.path.segments.length === 1 &&
        reference.property === null && !reference.postfix?.length;
      if (!reference.property && !reference.postfix?.length && source[next] === "(") {
        tokens.push(choiceLiteralToken(reference.pathText, reference.pathRange));
      } else if (isSimpleRelativeName && source[next] === ":" && source[next + 1] !== ":") {
        tokens.push(choiceLiteralToken(reference.pathText, reference.pathRange));
      } else {
        emitSourceReference(tokens, reference);
      }
      index = parsed.end;
      continue;
    }
    const annotation = result.kind === "number" && /^[.0-9]/.test(result.raw) ? scanDslNumericLiteralMetadata(source, result.span.end, end) : null;
    if (annotation?.kind === "invalid") {
      return { tokens, error: { code: "invalid-number-literal-options", span: annotation.span, message: annotation.message } };
    }
    if (annotation?.kind === "valid") {
      const suffixEnd = annotation.metadata.span.end;
      if (/^(?:[0-9]|\.[0-9]|[\p{L}_@])/u.test(source.slice(suffixEnd, end))) {
        return {
          tokens,
          error: { code: "invalid-number-literal-options", span: { start: suffixEnd, end: suffixEnd + 1 }, message: "数値リテラルの設定の後に余分なトークンがあります。" }
        };
      }
      tokens.push({ kind: "literal", literal: result, numericMetadata: annotation.metadata });
      index = suffixEnd;
    } else {
      tokens.push({ kind: "literal", literal: result });
      index = result.span.end;
    }
  }

  return { tokens, error: null };
};

/** Read annotation spans from one expression; quoted lookalikes stay opaque. */
export const numericLiteralSourceProjection = (source: string) => {
  if (!source.includes("(") || !source.includes(":")) return { tokens: [], annotations: [], error: null };
  const { tokens, error } = tokenizeScalarExpression(source, { start: 0, end: source.length });
  const annotations = tokens.flatMap(token => token.kind === "literal" && token.numericMetadata
    ? [{ literal: token.literal.span, ...token.numericMetadata }] : []);
  return { tokens, annotations, error };
};

/** Omit lexer-proven suffixes from one authored expression, not a document. */
export const lowerNumericLiteralMetadata = (source: string, keepOffsets = false): string => {
  const { annotations, error } = numericLiteralSourceProjection(source);
  if (error || annotations.length === 0) return source;
  const pieces: string[] = [];
  let start = 0;
  for (const { span } of annotations) {
    pieces.push(source.slice(start, span.start));
    if (keepOffsets) pieces.push(" ".repeat(span.end - span.start));
    start = span.end;
  }
  pieces.push(source.slice(start));
  return pieces.join("");
};
