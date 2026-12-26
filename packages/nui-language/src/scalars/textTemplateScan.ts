// Single forward-pass scan of a `label(text: "...")` raw quoted
// value that resolves string escapes AND template holes (`${...}`) in
// exactly one pass over the characters - never two.
//
// This is deliberately not built on top of scanScalarLiteral's *output*
// (calling it once for escapes, then walking `raw` a second time for
// braces): that would scan the same characters twice. Instead this module
// reuses literalScanner.ts's own escape table (STRING_ESCAPES, exported for
// this purpose) && reimplements the same character-by-character walk with
// one added concern - brace/hole tracking - checked in the same loop
// iteration as the escape check, so escape detection always takes priority
// over brace detection at every position (D08: a hole scanner "distinguishes
// an escaped brace from a real hole delimiter before string-unescaping").
//
// Literal (non-hole) runs also track a *cooked-coordinate* offset range
// (cookedRange) alongside their raw span, && each hole records a single
// cookedInsertOffset - the position, in that same coordinate space, where
// its (length-unknown-until-evaluated) value will be spliced into the final
// text. Raw && cooked lengths diverge whenever an escape appears (`\n` is
// two raw characters but one cooked character), so downstream tasks
// (27, 43) can map between the two without re-scanning.

import { quotedTemplateTokenAt, type QuotedTemplateState } from "./quotedTemplateLexical";
import { scanDslNesting } from "../dsl/dslArgScanner";
import { parseScalarExpression } from "./expressionParser";
import { STRING_ESCAPES, type ScalarSpan, type ScalarStringEscape } from "./literalScanner";

export type TextTemplateRawLiteralSegment = {
  readonly kind: "literal";
  /** Raw span in the original quoted source. */
  readonly span: ScalarSpan;
  /** Offset range in the template's cooked-coordinate space (each hole
   * contributes zero width to this space - its actual rendered length is
   * only known at evaluation time). */
  readonly cookedRange: ScalarSpan;
  /** Fully escape-processed text for this run. */
  readonly cooked: string;
};

export type TextTemplateRawHoleSegment = {
  readonly kind: "hole";
  /** Raw span including both `${` && `}`. */
  readonly span: ScalarSpan;
  /** Raw span of the hole's inner content, excluding `${` && `}`. */
  readonly contentSpan: ScalarSpan;
  /** Position in cooked-coordinate space where this hole's value is spliced in. */
  readonly cookedInsertOffset: number;
  /** A concatenation operand must be string; interpolation holes may also render numbers and booleans. */
  readonly stringOperand?: true;
};

export type TextTemplateRawSegment = TextTemplateRawLiteralSegment | TextTemplateRawHoleSegment;

export type TextTemplateScanIssueCode =
  | "unterminated-string"
  | "physical-newline-in-string"
  | "invalid-string-escape"
  | "interpolation-nested-not-supported"
  | "interpolation-empty"
  | "unterminated-interpolation";

export type TextTemplateScanError = {
  readonly kind: "error";
  readonly issueCode: TextTemplateScanIssueCode;
  readonly span: ScalarSpan;
  readonly message: string;
};

export type TextTemplateRawStringScan = {
  readonly kind: "string";
  /** Span including both quote characters. */
  readonly span: ScalarSpan;
  readonly quote: '"' | "'";
  /** Exact source text between the quotes, escape sequences unprocessed. */
  readonly raw: string;
  readonly escapes: readonly ScalarStringEscape[];
  readonly segments: readonly TextTemplateRawSegment[];
};

export type TextTemplateScanResult = TextTemplateRawStringScan | TextTemplateScanError;

const isQuoteChar = (char: string): char is '"' | "'" => char === "\"" || char === "'";

const scanError = (issueCode: TextTemplateScanIssueCode, span: ScalarSpan, message: string): TextTemplateScanError => ({
  kind: "error",
  issueCode,
  span,
  message
});

/**
 * Scans exactly one quoted string literal starting at `span.start`, never
 * reading past `span.end`, producing both escape-aware literal/hole segments
 * in one linear pass. Mirrors scanScalarLiteral's string-only error
 * repertoire (unterminated-string / invalid-string-escape /
 * physical-newline-in-string) plus four brace-structure errors this module
 * owns. Single fatal error per call, no recovery - matches every other
 * scalar scanner/parser in this subsystem.
 */
export const scanTextTemplateLiteral = (source: string, span: ScalarSpan): TextTemplateScanResult => {
  const boundEnd = Math.min(span.end, source.length);
  const start = span.start;

  if (start < 0 || start >= boundEnd || !isQuoteChar(source[start])) {
    return scanError("unterminated-string", { start, end: Math.max(start + 1, boundEnd) }, "expected a string literal");
  }
  const quote = source[start] as '"' | "'";
  const contentStart = start + 1;

  const escapes: ScalarStringEscape[] = [];
  const segments: TextTemplateRawSegment[] = [];
  let cookedParts: string[] = [];
  let cookedCursor = 0;

  let segStart = contentStart; // raw start of the current literal run
  let runStart = contentStart; // raw start of the pending plain sub-run awaiting flush
  let holeSpanStart = -1;
  let holeContentStart = -1;
  const lexicalState:QuotedTemplateState={quote,inHole:false};

  const flushPlainRun = (rawEnd: number) => {
    if (rawEnd > runStart) cookedParts.push(source.slice(runStart, rawEnd));
  };

  const commitLiteralSegment = (rawEnd: number) => {
    flushPlainRun(rawEnd);
    if (rawEnd > segStart) {
      const cooked = cookedParts.join("");
      segments.push({
        kind: "literal",
        span: { start: segStart, end: rawEnd },
        cookedRange: { start: cookedCursor, end: cookedCursor + cooked.length },
        cooked
      });
      cookedCursor += cooked.length;
    }
    cookedParts = [];
  };

  let index = contentStart;
  while (index < boundEnd) {
    const token = quotedTemplateTokenAt(source,index,lexicalState,boundEnd);

    if (token === "escape") {
      if (index + 1 >= boundEnd) break; // dangling backslash at the boundary: unterminated below
      const escapedChar = source[index + 1];
      const replacement = STRING_ESCAPES[escapedChar];
      if (replacement === undefined) {
        return scanError("invalid-string-escape", { start: index, end: index + 2 }, `unknown string escape \\${escapedChar}`);
      }
      if (!lexicalState.inHole) flushPlainRun(index);
      escapes.push({ span: { start: index, end: index + 2 }, raw: source.slice(index, index + 2), cooked: replacement });
      if (!lexicalState.inHole) cookedParts.push(replacement);
      index += 2;
      if (!lexicalState.inHole) runStart = index;
      continue;
    }

    if (token === "newline") {
      if(lexicalState.inHole&&!lexicalState.innerQuote){index+=1;continue;}
      return scanError(
        "physical-newline-in-string",
        { start: index, end: index + 1 },
        "string literals cannot contain a physical newline; use \\n || \\r"
      );
    }

    if (token === "innerQuote") { lexicalState.innerQuote=!lexicalState.innerQuote; index+=1; continue; }

    if (token === "quote") {
      if (lexicalState.inHole) {
        return scanError("unterminated-interpolation", { start: holeSpanStart, end: index }, "text template hole is missing its closing '}'");
      }
      commitLiteralSegment(index);
      return { kind: "string", span: { start, end: index + 1 }, quote, raw: source.slice(contentStart, index), escapes, segments };
    }

    if (token === "openHole" || token === "nestedHole") {
      if (token === "nestedHole") {
        return scanError("interpolation-nested-not-supported", { start: index, end: index + 1 }, "nested interpolation is not supported inside a text template hole");
      }
      commitLiteralSegment(index);
      lexicalState.inHole = true;
      holeSpanStart = index;
      holeContentStart = index + 2;
      index += 2;
      continue;
    }

    if (token === "closeHole") {
      if (index === holeContentStart) {
        return scanError("interpolation-empty", { start: holeSpanStart, end: index + 1 }, "text template hole cannot be empty");
      }
      segments.push({
        kind: "hole",
        span: { start: holeSpanStart, end: index + 1 },
        contentSpan: { start: holeContentStart, end: index },
        cookedInsertOffset: cookedCursor
      });
      lexicalState.inHole = false;
      lexicalState.innerQuote = false;
      segStart = index + 1;
      runStart = index + 1;
      index += 1;
      continue;
    }

    index += 1;
  }

  if (lexicalState.inHole) {
    return scanError("unterminated-interpolation", { start: holeSpanStart, end: boundEnd }, "text template hole is missing its closing '}'");
  }
  return scanError("unterminated-string", { start, end: boundEnd }, "string literal is missing its closing quote");
};

const labelTemplatePlan = (source: string, span: ScalarSpan):
  | { kind: "literal" | "scalar" }
  | { kind: "concatenation"; operands: readonly ScalarSpan[] } => {
  const value = source.slice(span.start, span.end);
  const startsQuoted = isQuoteChar(source[span.start]);
  if (!value.includes("+") || !/["']/.test(value)) return { kind: startsQuoted ? "literal" : "scalar" };

  const { ast } = parseScalarExpression(source, span);
  if (ast) {
    // The language's own expression tree is authoritative. Only its immediate
    // additive spine is a template; branches guarded by ?? or another scalar
    // operator must remain intact in the ordinary (lazy) scalar evaluator.
    const operands: ScalarSpan[] = [];
    let cursor = ast;
    while (cursor.kind === "binary" && cursor.operator === "+") {
      operands.push(cursor.right.span);
      cursor = cursor.left;
    }
    if (operands.length === 0) return { kind: ast.kind === "stringLiteral" ? "literal" : "scalar" };
    operands.push(cursor.span);
    operands.reverse();
    return operands.some(operand => isQuoteChar(source[operand.start]))
      ? { kind: "concatenation", operands }
      : { kind: "scalar" };
  }

  // Tolerant authoring only: retain an unfinished quoted fragment or missing
  // operand so the scanner can report it or locate the open completion hole.
  // This never determines precedence for a complete legal scalar expression.
  const pluses = [...scanDslNesting(source, span).topLevelPositions].filter(index => source[index] === "+");
  if (!pluses.length) return { kind: startsQuoted ? "literal" : "scalar" };
  let start = span.start;
  const operands = [...pluses, span.end].map(boundary => {
    const part = source.slice(start, boundary);
    const operand = {
      start: start + part.length - part.trimStart().length,
      end: start + part.trimEnd().length
    };
    start = boundary + 1;
    return operand;
  });
  return { kind: "concatenation", operands };
};

const isBareReferenceNameTextExpression = (source: string): boolean =>
  !/^[\s]*["']/u.test(source) && /\b(?:nameOf|sourceName)\s*\(/u.test(source);

export const hasLabelTemplateConcatenation = (source: string): boolean =>
  labelTemplatePlan(source, { start: 0, end: source.length }).kind === "concatenation" ||
  isBareReferenceNameTextExpression(source);

export const isQuotedLabelScalarExpression = (source: string): boolean =>
  isQuoteChar(source[0]) && source.includes("+") &&
  labelTemplatePlan(source, { start: 0, end: source.length }).kind === "scalar";

type LabelTemplateScan = Omit<TextTemplateRawStringScan, "escapes"> & { readonly concatenated?: true };
type LabelTemplateSyntaxError = {
  readonly kind: "error";
  readonly issueCode: "missing-operand" | "unexpected-token";
  readonly span: ScalarSpan;
  readonly message: string;
};

/**
 * Keep one template per label: splice literal runs and independently typed
 * string operands into the existing template representation. Source spans
 * refer to authored operands, never to synthetic quotes or ${} delimiters.
 * Unquoted ordinary property bindings continue through the scalar frontend.
 */
export const scanLabelTextTemplate = (
  source: string, span: ScalarSpan
): LabelTemplateScan | TextTemplateScanError | LabelTemplateSyntaxError | null => {
  const plan = labelTemplatePlan(source, span);
  if (plan.kind !== "concatenation") {
    if (plan.kind === "literal") return scanTextTemplateLiteral(source, span);
    const raw = source.slice(span.start, span.end);
    return isBareReferenceNameTextExpression(raw) ? {
      kind: "string", span, quote: '"', raw, concatenated: true,
      segments: [{ kind: "hole", span, contentSpan: span, cookedInsertOffset: 0, stringOperand: true }]
    } : null;
  }

  const segments: TextTemplateRawSegment[] = [];
  let quote: LabelTemplateScan["quote"] = '"';
  let firstQuoteSeen = false;
  let cookedOffset = 0;
  for (const operand of plan.operands) {
    if (operand.start >= operand.end) {
      const operator = operand.end < span.end ? operand.end : Math.max(span.start, operand.start - 1);
      return {
        kind: "error", issueCode: "missing-operand",
        span: { start: operator, end: operator + 1 },
        message: "expected a string expression next to '+'"
      };
    }
    if (!isQuoteChar(source[operand.start])) {
      segments.push({
        kind: "hole", span: operand, contentSpan: operand,
        cookedInsertOffset: cookedOffset, stringOperand: true
      });
      continue;
    }

    const scanned = scanTextTemplateLiteral(source, operand);
    if (scanned.kind === "error") return scanned;
    if (scanned.span.end !== operand.end) {
      return {
        kind: "error", issueCode: "unexpected-token",
        span: { start: scanned.span.end, end: operand.end },
        message: "expected '+' after the label string literal"
      };
    }
    if (!firstQuoteSeen) {
      quote = scanned.quote;
      firstQuoteSeen = true;
    }
    const base = cookedOffset;
    for (const segment of scanned.segments) {
      if (segment.kind === "literal") {
        const cookedRange = { start: base + segment.cookedRange.start, end: base + segment.cookedRange.end };
        cookedOffset = cookedRange.end;
        segments.push({ ...segment, cookedRange });
      } else {
        segments.push({ ...segment, cookedInsertOffset: base + segment.cookedInsertOffset });
      }
    }
  }
  return {
    kind: "string", span, quote, concatenated: true,
    raw: source.slice(span.start, span.end), segments
  };
};


/** Lexing may carry a quote over a candidate hole newline. Only a parsed
 * label text template with a corresponding hole authorizes those breaks. */
export const templateLineBreaksWithinHoles=(scanned:ReturnType<typeof scanLabelTextTemplate>,offsets:readonly number[]):boolean=>{
  if(!offsets.length)return true;
  return !!scanned&&scanned.kind==="string"&&offsets.every(offset=>scanned.segments.some(segment=>
    segment.kind==="hole"&&!segment.stringOperand&&offset>=segment.contentSpan.start&&offset<segment.contentSpan.end));
};
