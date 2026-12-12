import { tokenize } from "../geometry/numericExpressionParser";
import {
  isNumericComputedGeometryProperty,
  numericGeometryPropertySupportedByStaticTarget,
  numericGeometryStaticTargetForElementInDocument,
  sourceNumericGeometryPropertySelectors
} from "../geometry/numericGeometryProperties";
import { isLineLikeElement } from "../model/pointAnchors";
import { isNumericExpression } from "../geometry/numericExpressions";
import { elementNameTokensForContext } from "../model/elementNames";
import type { ElementNameContext, ElementNameToken } from "../model/elementNames";
import type { CadElement, ElementId, NumericValue } from "../types/geometry";

// DSL出力用の式フォーマッタ。内部式が持つ要素ID・変数IDを、
// normalizeNumericExpressionInput が同じ内部式へ戻せるトークンに変換する。
// formatNumericExpressionForDisplay と違い、プロパティキーは英語のまま出力し、
// 解決できないIDは生トークンのまま残す(絶対に例外を投げない)。

// elementNameTokensForContext はnamespace毎に同一配列インスタンスを返す
// (ElementNameContext.tokensByNamespaceKeyでキャッシュ済み)。ここではその
// 配列参照をキーに「要素ID→最短トークン」のMapをキャッシュし、シリアライズ時に
// 数値フィールド毎(=要素数×フィールド数回)発生していたMap再構築を避ける。
// contextなし呼び出しは毎回新規contextが作られるためキャッシュは効かず、
// 従来どおりの結果を返す(挙動不変)。
const shortestTokenCache = new WeakMap<readonly ElementNameToken[], Map<ElementId, string>>();

const mapOutsideStringLiterals = (source: string, transform: (segment: string) => string) => {
  let result = "";
  let segmentStart = 0;
  let quote: "\"" | "'" | null = null;

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]!;
    if (!quote) {
      if (char === "\"" || char === "'") {
        result += transform(source.slice(segmentStart, index));
        segmentStart = index;
        quote = char;
      }
      continue;
    }

    if (char === quote) {
      let backslashes = 0;
      for (let cursor = index - 1; cursor >= segmentStart && source[cursor] === "\\"; cursor -= 1) backslashes += 1;
      if (backslashes % 2 === 0) {
        result += source.slice(segmentStart, index + 1);
        segmentStart = index + 1;
        quote = null;
      }
    }
  }

  const tail = source.slice(segmentStart);
  return result + (quote ? tail : transform(tail));
};

export const shortestDslTokensById = (
  elements: CadElement[],
  currentElement?: CadElement,
  context?: ElementNameContext
) => {
  const nameTokens = elementNameTokensForContext({ elements, currentElement, context });
  const cached = shortestTokenCache.get(nameTokens);
  if (cached) return cached;
  const tokenById = new Map<ElementId, string>();
  for (const { token, element } of nameTokens) {
    const existing = tokenById.get(element.id);
    if (!existing || token.length < existing.length) tokenById.set(element.id, token);
  }
  shortestTokenCache.set(nameTokens, tokenById);
  return tokenById;
};

/** Project the legacy runtime token only after finding its exact model ID.
 * Never reinterpret an unknown receiver or an unrecognized property. */
const formatAuthoredGeometryTokens = (
  expression: string,
  tokenById: ReadonlyMap<ElementId, string>,
  elementsById: ReadonlyMap<ElementId, CadElement>,
  elements: readonly CadElement[]
): string => {
  let tokens: ReturnType<typeof tokenize>;
  try {
    tokens = tokenize(expression);
  } catch {
    return expression;
  }
  let result = "";
  let cursor = 0;
  for (const token of tokens) {
    let replacement: string | undefined;
    if (token.type === "reference" && isNumericComputedGeometryProperty(token.property)) {
      const owner = elementsById.get(token.elementId);
      const base = tokenById.get(token.elementId);
      if (base && owner && numericGeometryPropertySupportedByStaticTarget(
        numericGeometryStaticTargetForElementInDocument(owner, elements), token.property
      )) {
        replacement = base + sourceNumericGeometryPropertySelectors(token.property)
          .map(selector => typeof selector === "number" ? `[${selector}]` : `#${selector}`).join("");
      }
    } else if (token.type === "element") {
      const endpoint = /^(.*):(start|end)$/.exec(token.elementId);
      if (endpoint) {
        const owner = elementsById.get(endpoint[1]!);
        const base = tokenById.get(endpoint[1]!);
        if (base && owner && isLineLikeElement(owner)) replacement = `${base}#${endpoint[2]}`;
      }
    }
    if (replacement !== undefined) {
      result += expression.slice(cursor, token.start) + replacement;
      cursor = token.end;
    }
  }
  return result + expression.slice(cursor);
};

export const formatNumericValueForDsl = (
  value: NumericValue,
  elements: CadElement[],
  currentElement?: CadElement,
  context?: ElementNameContext,
  stagedAuthoredGeometry?: true
): string => {
  if (!isNumericExpression(value)) return `${value}`;

  const tokenById = shortestDslTokensById(elements, currentElement, context);
  const elementsById = context?.elementsById ?? new Map(elements.map((element) => [element.id, element]));
  const formatOperators = (expression: string) => expression
    .replace(/&&/g, " and ")
    .replace(/\|\|/g, " or ")
    .replace(/!(?!=)/g, "not ");
  const formatBareArguments = (expression: string) => expression
    .replace(/(^|[(,]\s*)([\w-]+)(?=\s*[,)])/g, (match, prefix: string, elementId: string) => {
      const token = elementsById.has(elementId) ? tokenById.get(elementId) : undefined;
      return token ? `${prefix}${token}` : match;
    });
  if (stagedAuthoredGeometry) {
    return mapOutsideStringLiterals(value.expression, expression =>
      formatBareArguments(formatOperators(formatAuthoredGeometryTokens(expression, tokenById, elementsById, elements))));
  }
  return mapOutsideStringLiterals(value.expression, (expression) => formatBareArguments(formatOperators(expression)
    .replace(/([\w-]+):(\w+)/g, (match, elementId: string, pointKey: string) => {
      const token = elementsById.has(elementId) ? tokenById.get(elementId) : undefined;
      return token ? `${token}:${pointKey}` : match;
    })
    .replace(
      /([^\s()+*/<>!=&|,@.]+)\.([^\s()+*/<>!=&|,@]+)/g,
      (match, elementId: string, property: string) => {
        const token = elementsById.has(elementId) ? tokenById.get(elementId) : undefined;
        return token ? `${token}.${property}` : match;
      }
    )));
};
