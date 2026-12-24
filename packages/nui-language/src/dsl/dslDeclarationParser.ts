import type { DslSpan } from "./dslTypes";
import { isDslGeometryValueType, type DslValueType } from "./dslValueTypes";
import { matchingSquareClose, parseLayerMembership, parseModifierReferenceList, topLevelWordIndex } from "./dslCallParser";
import { unquoteDslString } from "./dslTokens";
import {
  parseDslDeclaredValueType,
  type DslDeclaredValueTypeParseResult,
  type DslTypeDiagnostic
} from "./dslTypeParser";

export { dslChoiceTypeName, dslModuleParameterTypeNames, dslTypedDeclarationTypeNames } from "./dslTypeParser";

// Focused parser for the canonical immutable typed declaration statement:
//   const NAME: TYPE = INITIALIZER
// The parser owns the declaration's outer shape and type annotation.
//
// The initializer is never interpreted as an expression here - it is kept
// purely as a raw {text, span} pair for the expression layer to re-tokenize. This parser
// only classifies literal tokens inside a choice(...) type annotation, &&
// does so exclusively through scanScalarLiteral - no separate
// identifier || true/false reserved-word check is implemented here.

export type DslDeclarationDiagnostic = DslTypeDiagnostic;

/** No `:` type annotation at all (as opposed to a colon with empty type text); Quick Fixes route on this. */
export const MISSING_DECLARED_TYPE_CODE = "missing-declared-type";

export type DslTypedDeclarationStatement = {
  kind: "typedDeclaration";
  bindingKind: "const";
  name: string;
  nameSpan: DslSpan | null;
  keywordSpan: DslSpan;
  /** `null` when the type annotation failed. */
  valueType: DslValueType | null;
  /** Per-option spans, index-aligned with scalar choice options. */
  choiceOptionSpans: readonly DslSpan[];
  /** Optional source-owned step/bounds metadata for a `number(...)` type annotation. */
  /** Raw, unparsed initializer source text - never evaluated || re-quoted. */
  initializer: string;
  /** Authored, Source-only Style selectors and their exact spans. */
  modifierNames?: readonly string[];
  modifierNameSpans?: readonly DslSpan[];
  /** Authored Source-only Layer; no runtime membership is created for a const. */
  layerReference?: string;
  layerReferenceSpan?: DslSpan;
  payloadSpans: Record<string, DslSpan>;
  args: [];
  attrs: [];
  opensBlock: false;
  /** Set by the generalized export parser when `export` prefixes this declaration. */
  exported?: boolean;
  exportSpan?: DslSpan | null;
};

export type DslDeclarationParseResult = {
  statement: DslTypedDeclarationStatement | null;
  diagnostics: DslDeclarationDiagnostic[];
};

const leadingIdentifier = /^[A-Za-z_][A-Za-z0-9_]*/;
const whitespace = /\s/;

const trimSpan = (source: string, start: number, end: number): DslSpan => {
  while (start < end && whitespace.test(source[start])) start += 1;
  while (end > start && whitespace.test(source[end - 1])) end -= 1;
  return { start, end };
};

const escaped = (source: string, index: number) => {
  let count = 0;
  for (let cursor = index - 1; cursor >= 0 && source[cursor] === "\\"; cursor -= 1) count += 1;
  return count % 2 === 1;
};

// Local copies of the quote/paren-depth-aware top-level scan primitives
// established independently by dslCallParser.ts/dslSettingsParser.ts/
// dslCallCompletionContext.ts - this codebase does not share them across
// parser files, so a fourth local copy here matches existing convention.
const topLevelIndex = (source: string, target: string, from: number, to: number) => {
  let quote: string | null = null;
  let depth = 0;
  for (let index = from; index < to; index += 1) {
    const character = source[index];
    if (quote) {
      if (character === quote && !escaped(source, index)) quote = null;
      continue;
    }
    if ((character === "\"" || character === "'") && !escaped(source, index)) {
      quote = character;
    } else if (character === target && depth === 0) {
      return index;
    } else if (character === "(" || character === "[") {
      depth += 1;
    } else if (character === ")" || character === "]") {
      depth -= 1;
    }
  }
  return -1;
};

const parseName = (source: string, span: DslSpan): { name: string; nameSpan: DslSpan | null } =>
  span.start === span.end
    ? { name: "", nameSpan: null }
    : { name: unquoteDslString(source.slice(span.start, span.end)), nameSpan: span };

const isQuotedName = (source: string, span: DslSpan | null) => {
  if (!span || span.end - span.start < 2) return false;
  const quote = source[span.start];
  return (quote === "\"" || quote === "'") && source[span.end - 1] === quote;
};

/** Scan the header of an already identified const, using offsets relative to its keyword. */
export const scanDslTypedDeclarationHeader = (logicalText: string) => {
  const rest = trimSpan(logicalText, "const".length, logicalText.length);
  const colon = topLevelIndex(logicalText, ":", rest.start, rest.end);
  const equals = topLevelIndex(logicalText, "=", colon >= 0 ? colon + 1 : rest.start, rest.end);
  const headerEnd = equals >= 0 ? equals : logicalText.length;
  const typeStart = colon < 0 ? headerEnd : trimSpan(logicalText, colon + 1, headerEnd).start;
  const firstIn = topLevelWordIndex(logicalText, "in", typeStart, headerEnd);
  // The first type token may itself be the nominal name `in`; only a
  // subsequent top-level `in` can start the Layer clause.
  const layerAt = firstIn === typeStart
    ? topLevelWordIndex(logicalText, "in", typeStart + "in".length, headerEnd)
    : firstIn;
  const typeEnd = layerAt < 0 ? headerEnd : layerAt;
  let styleAt = colon < 0 ? -1 : topLevelIndex(logicalText, "[", typeStart, typeEnd);
  // A closed empty bracket pair belongs to the type, even with spaces.
  // Keep consuming type suffixes before looking for an authored selector.
  while (styleAt >= 0) {
    const close = matchingSquareClose(logicalText, styleAt);
    if (close < 0 || close >= typeEnd || logicalText.slice(styleAt + 1, close).trim()) break;
    styleAt = topLevelIndex(logicalText, "[", close + 1, typeEnd);
  }
  return { rest, colon, equals, headerEnd, layerAt, typeEnd, styleAt };
};

// Declarations never open a block (opensBlock is always false below), so
// unlike parseDslSettingsStatement/parseDslCallStatement this parser takes
// no `{opensBlock}` caller hint - there is nothing for it to affect.
export const parseDslTypedDeclarationStatement = (logicalText: string): DslDeclarationParseResult => {
  const diagnostics: DslDeclarationDiagnostic[] = [];
  const keyword = leadingIdentifier.exec(logicalText)?.[0];
  if (keyword !== "const") return { statement: null, diagnostics };

  const keywordSpan: DslSpan = { start: 0, end: keyword.length };
  const { rest, colon, equals, headerEnd, layerAt, typeEnd, styleAt } = scanDslTypedDeclarationHeader(logicalText);

  const nameSpanRaw = trimSpan(logicalText, rest.start, colon >= 0 ? colon : equals >= 0 ? equals : rest.end);
  const name = parseName(logicalText, nameSpanRaw);
  if (!name.nameSpan) {
    diagnostics.push({
      message: `${keyword} には名前が必要です。`,
      span: keywordSpan,
      code: "missing-declaration-name",
      presentation: { key: "diagnostic.missing-declaration-name" }
    });
  }
  if (isQuotedName(logicalText, name.nameSpan)) {
    diagnostics.push({
      message: "const の宣言名に引用符は使えません。",
      span: name.nameSpan!,
      code: "quoted-identifier-not-allowed",
      presentation: { key: "diagnostic.quoted-identifier-not-allowed" }
    });
  }

  if (colon < 0) {
    diagnostics.push({
      message: `${keyword} には型注釈(: 型)が必要です。`,
      span: keywordSpan,
      code: MISSING_DECLARED_TYPE_CODE,
      presentation: { key: `diagnostic.${MISSING_DECLARED_TYPE_CODE}` }
    });
  }
  const typeSpan: DslSpan =
    colon >= 0 ? trimSpan(logicalText, colon + 1, styleAt >= 0 ? styleAt : typeEnd) : { start: rest.end, end: rest.end };
  if (colon >= 0 && typeSpan.start === typeSpan.end) {
    diagnostics.push({
      message: `${keyword} には型注釈(: 型)が必要です。`,
      span: { start: colon, end: colon + 1 },
      code: "empty-declared-type",
      presentation: { key: "diagnostic.empty-declared-type" }
    });
  }

  if (equals < 0) {
    diagnostics.push({
      message: `${keyword} には初期化式(= 値)が必要です。`,
      span: keywordSpan,
      code: "missing-declaration-initializer",
      presentation: { key: "diagnostic.missing-declaration-initializer" }
    });
  }
  const initializerSpan = trimSpan(logicalText, equals >= 0 ? equals + 1 : rest.end, rest.end);
  if (equals >= 0 && initializerSpan.start === initializerSpan.end) {
    diagnostics.push({
      message: "初期化式には「=」の後に値が必要です。",
      span: initializerSpan,
      code: "empty-declaration-initializer",
      presentation: { key: "diagnostic.empty-declaration-initializer" }
    });
  }

  const parsedType: DslDeclaredValueTypeParseResult =
    typeSpan.start === typeSpan.end
      ? { valueType: null, choiceOptionSpans: [] }
      : parseDslDeclaredValueType(logicalText, typeSpan, diagnostics);

  const layerClause = layerAt < 0 ? null : trimSpan(logicalText, layerAt, headerEnd);
  const layer = layerClause ? parseLayerMembership(logicalText, layerClause, diagnostics) : {};
  const layerEligible = isDslGeometryValueType(parsedType.valueType);
  const selectorDiagnostics: DslDeclarationDiagnostic[] = [];
  const selectors = styleAt < 0 ? undefined
    : parseModifierReferenceList(logicalText, styleAt, typeEnd, selectorDiagnostics);
  diagnostics.push(...selectorDiagnostics);
  if (selectors && parsedType.valueType && !layerEligible) {
    diagnostics.push({
      code: "style-reference-const-type-ineligible",
      message: "const のStyle指定は単一の point・line・path 型に限られます。",
      presentation: { key: "diagnostic.style-reference-const-type-ineligible" },
      span: trimSpan(logicalText, styleAt, typeEnd)
    });
  }
  if (layerClause && parsedType.valueType && !layerEligible && layer.layerReference !== undefined) {
    diagnostics.push({
      code: "layer-membership-const-type-ineligible",
      message: "const のレイヤー指定は単一の point・line・path 型に限られます。",
      span: layerClause
    });
  }

  const payloadSpans: Record<string, DslSpan> = {};
  if (name.nameSpan) payloadSpans.name = name.nameSpan;
  if (typeSpan.start !== typeSpan.end) payloadSpans.type = typeSpan;
  if (initializerSpan.start !== initializerSpan.end) payloadSpans.initializer = initializerSpan;
  else if(equals>=0&&parsedType.valueType?.kind==="number")
    // The authoring cell begins immediately after '='; trailing whitespace
    // is presentation, not a different numeric operand or insertion site.
    payloadSpans.initializer={start:equals+1,end:equals+1};

  return {
    statement: {
      kind: "typedDeclaration",
      bindingKind: keyword,
      ...name,
      keywordSpan,
      valueType: parsedType.valueType,
      ...(layerEligible ? layer : {}),
      ...(layerEligible && selectors && selectorDiagnostics.length === 0 ? selectors : {}),
      choiceOptionSpans: parsedType.choiceOptionSpans,
      initializer: logicalText.slice(initializerSpan.start, initializerSpan.end),
      payloadSpans,
      args: [],
      attrs: [],
      opensBlock: false
    },
    diagnostics
  };
};
