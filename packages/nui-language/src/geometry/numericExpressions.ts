import type { CadElement, ElementId, NumericValue, PointAnchor } from "../types/geometry";
import { derivedPointLabel } from "../model/pointAnchors";
import { elementNameTokensForContext, elementQualifiedName } from "../model/elementNames";
import type { ElementNameContext } from "../model/elementNames";
import { tokenize } from "./numericExpressionParser";
import { authoredNumericLiteralParts } from "../dsl/dslNumericLiteralMetadata";
import { findAuthoredNumericExpressionLiteralSpans } from "./numericExpressionLiteralSpan";
import { propertyLabels } from "./numericExpressionProperties";
import {
  NUMERIC_GEOMETRY_PROPERTY_INPUT_ALIASES,
  numericGeometryPropertyInputAlias
} from "./numericExpressionInputAliases";
import type {
  NumericExpressionReference,
  NumericMeasurementKey
} from "./numericExpressionTypes";
export { lineMeasurementLabel } from "./numericExpressionProperties";
export type {
  LineMeasurementKey,
  NumericExpressionError,
  NumericExpressionReference,
  NumericMeasurementKey
} from "./numericExpressionTypes";
export {
  isKnownNumericComputedGeometryProperty,
  isNumericComputedGeometryProperty,
  numericGeometryPropertiesForStaticTarget,
  numericGeometryPropertySupportedByStaticTarget,
  NUMERIC_COMPUTED_GEOMETRY_PROPERTIES,
  NUMERIC_COMPUTED_GEOMETRY_MEASUREMENT_PROPERTIES
} from "./numericGeometryProperties";
export type { NumericComputedGeometryProperty, NumericGeometryStaticTarget } from "./numericGeometryProperties";
export const isNumericExpression = (value: NumericValue): value is Exclude<NumericValue, number> =>
  typeof value === "object" && value !== null && value.kind === "expression";
export const numericValueExpression = (value: NumericValue) =>
  isNumericExpression(value) ? value.expression : `${value}`;

export const makeNumericExpression = (expression: string): NumericValue => {
  const trimmed = expression.trim();
  if (trimmed.length === 0) return 0;
  const numeric = Number(trimmed);
  return trimmed.length > 0 && Number.isFinite(numeric)
    ? numeric
    : { kind: "expression", expression: trimmed };
};

/** Strip only suffixes on complete authored geometry terms. */
export const lowerAuthoredGeometryNumeric = (
  source: string, recordDeletion?: (start: number, end: number) => void
): string => {
  if (source.indexOf("(") < 0 || source.indexOf(":") < 0) return source;
  const decimal = authoredNumericLiteralParts(source.trim());
  if (decimal) {
    if (recordDeletion && decimal.metadata) {
      const leading = source.length - source.trimStart().length;
      recordDeletion(leading + decimal.metadata.span.start, leading + decimal.metadata.span.end);
    }
    return decimal.raw;
  }
  const spans = findAuthoredNumericExpressionLiteralSpans(source);
  if (!spans) return source;
  let result = "";
  let cursor = 0;
  for (const { metadata } of spans) {
    if (!metadata) continue;
    result += source.slice(cursor, metadata.span.start);
    recordDeletion?.(metadata.span.start, metadata.span.end);
    cursor = metadata.span.end;
  }
  return result + source.slice(cursor);
};

/** Converts an authored numeric span to the existing annotation-free runtime input. */
export const makeAuthoredNumericExpression = (source: string): NumericValue =>
  makeNumericExpression(lowerAuthoredGeometryNumeric(source));

export const pointAnchorExpression = (anchor: PointAnchor) => {
  if (anchor.mode === "reference") return anchor.pointId;
  if (anchor.mode === "derived") return `${anchor.elementId}:${anchor.pointKey}`;
  return "";
};

const pointExpressionSourceId = (expressionId: ElementId) => {
  const separatorIndex = expressionId.indexOf(":");
  return separatorIndex < 0 ? expressionId : expressionId.slice(0, separatorIndex);
};

const pointExpressionKey = (expressionId: ElementId) => {
  const separatorIndex = expressionId.indexOf(":");
  return separatorIndex < 0 ? null : expressionId.slice(separatorIndex + 1);
};

const pointExpressionLabel = (
  expressionId: ElementId,
  elementsById: Map<ElementId, CadElement>
) => {
  const pointKey = pointExpressionKey(expressionId);
  if (!pointKey) return elementsById.get(expressionId)?.name ?? expressionId;
  const elementId = pointExpressionSourceId(expressionId);
  return derivedPointLabel(elementId, pointKey, elementsById);
};

const formatExpressionNumber = (value: number) =>
  Number.isInteger(value) ? `${value}` : value.toFixed(10).replace(/\.?0+$/, "");

const hasSingleOuterParentheses = (expression: string) => {
  if (!expression.startsWith("(") || !expression.endsWith(")")) return false;

  let depth = 0;
  for (let index = 0; index < expression.length; index += 1) {
    const char = expression[index];
    if (char === "(") depth += 1;
    if (char === ")") depth -= 1;
    if (depth === 0 && index < expression.length - 1) return false;
    if (depth < 0) return false;
  }

  return depth === 0;
};

const trimRedundantOuterParentheses = (expression: string): string => {
  let trimmed = expression.trim();
  while (hasSingleOuterParentheses(trimmed)) {
    trimmed = trimmed.slice(1, -1).trim();
  }
  return trimmed;
};

const isSimpleNumericTerm = (expression: string) =>
  /^(\d+(?:\.\d+)?|\.\d+)$/.test(expression) ||
  /^@[^\s()+*/.<>!=&|]+$/.test(expression) ||
    /^[^\s()+*/.<>!=&|]+\.[^\s()+*/<>!=&|]+$/.test(expression);

const trimSimpleOuterParentheses = (expression: string): string => {
  const fullyTrimmed = trimRedundantOuterParentheses(expression);
  return isSimpleNumericTerm(fullyTrimmed) ? fullyTrimmed : expression.trim();
};

const appendOffsetToExpression = (expression: string, offset: number) => {
  if (offset === 0) return trimRedundantOuterParentheses(expression);
  const baseExpression = trimSimpleOuterParentheses(expression);
  const operator = offset >= 0 ? "+" : "-";
  return `${baseExpression} ${operator} ${formatExpressionNumber(Math.abs(offset))}`;
};

export const addToNumericValue = (value: NumericValue, delta: number): NumericValue => {
  if (delta === 0) return value;
  if (!isNumericExpression(value)) return value + delta;
  const trimmed = trimRedundantOuterParentheses(value.expression);
  const offsetMatch = trimmed.match(/^(.*?)(?:\s+)([+-])\s+(\d+(?:\.\d+)?|\.\d+)$/);
  const baseExpression = offsetMatch?.[1]?.trim();
  if (offsetMatch && baseExpression) {
    const currentOffset = Number(offsetMatch[3]) * (offsetMatch[2] === "-" ? -1 : 1);
    const nextOffset = currentOffset + delta;
    return {
      kind: "expression",
      expression: appendOffsetToExpression(baseExpression, nextOffset)
    };
  }

  return {
    kind: "expression",
    expression: appendOffsetToExpression(`(${trimmed})`, delta)
  };
};

export const formatNumericExpressionForDisplay = (
  value: NumericValue,
  elements: CadElement[]
) => {
  if (!isNumericExpression(value)) return Number.isInteger(value) ? `${value}` : value.toFixed(2).replace(/\.?0+$/, "");
  const elementsById = new Map(elements.map((element) => [element.id, element]));
  const elementNameCounts = new Map<string, number>();
  for (const element of elements) {
    if (!element.name.trim()) continue;
    elementNameCounts.set(element.name, (elementNameCounts.get(element.name) ?? 0) + 1);
  }
  const displayName = (element: CadElement) =>
    (elementNameCounts.get(element.name) ?? 0) > 1
      ? elementQualifiedName(element, elements)
      : element.name;
  return value.expression
    .replace(
      /(distance|angle|lineDistance|距離|角度|点線距離)\(\s*([^)]*?)\s*\)/g,
      (match, name: string, rawArgs: string) => {
        const args = rawArgs
          .split(",")
          .map((arg) => arg.trim())
          .map((arg) => pointExpressionLabel(arg, elementsById))
          .join(", ");
        return `${name}(${args})`;
      }
    )
    .replace(
      /([^\s()+*/<>!=&|,@.]+)\.([^\s()+*/<>!=&|,@]+)/g,
      (match, elementId: ElementId, property: string) => {
        const element = elementsById.get(elementId);
        const label = propertyLabels[property as NumericMeasurementKey] ?? property;
        return element ? `${displayName(element)}.${label}` : match;
      }
    );
};

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// パターン文字列→コンパイル済みRegExpのプロセス内キャッシュ。normalizeNumericExpressionInput
// はトークン(要素名・変数名)毎に正規表現を組み立てるため、文書内で繰り返し出現する
// トークンほど再構築コストが効いてくる。globalフラグ付き正規表現は String.replace が
// 呼び出し毎に内部でlastIndexを0にリセットしてから走査するため(仕様上の挙動)、
// 同一RegExpインスタンスを複数回のreplaceに使い回しても副作用は無い(test/execの
// ような手動lastIndex管理をここでは一切行わない)。
const regexCache = new Map<string, RegExp>();
const cachedRegExp = (pattern: string, flags = "g"): RegExp => {
  const key = `${flags} ${pattern}`;
  const existing = regexCache.get(key);
  if (existing) return existing;
  const regex = new RegExp(pattern, flags);
  regexCache.set(key, regex);
  return regex;
};

type NumericExpressionCurrentElement = Pick<CadElement, "parentGroupId"> &
  Partial<Pick<CadElement, "name">>;

const numericGeometryPropertyAliasPattern = new RegExp(
  `\\.(${Object.keys(NUMERIC_GEOMETRY_PROPERTY_INPUT_ALIASES).map(escapeRegExp).join("|")})(?=$|[\\s()+*/<>=!&|,])`,
  "g"
);

const numericMeasurementNamePattern = (token: string) =>
  cachedRegExp(`(^|[(,]\\s*)${escapeRegExp(token)}(?=\\s*[,)])`);

/** Track the existing annotation removals, then the normalizer's positional
 * measurement replacements at already-resolved occurrences. Never infer a
 * reference from output text or accept a different normalized operand. */
export const legacyNumericNormalizationProjection = (
  source: string,
  normalized: string,
  occurrences: readonly { start: number; end: number; token: string; elementId: string }[]
): ((span: { start: number; end: number }) => { start: number; end: number } | null) | null => {
  if (source !== source.trim()) return null;
  const applied: { start: number; end: number; shift: number }[] = [];
  let expression = lowerAuthoredGeometryNumeric(source, (start, end) => {
    applied.push({ start, end, shift: start - end });
  });
  if (expression !== expression.trim() || !applied.length && !occurrences.length) return null;
  const overlapsApplied = (start: number, end: number) =>
    applied.some(edit => edit.start < end && start < edit.end);
  const shiftBefore = (start: number) =>
    applied.reduce((sum, edit) => edit.end <= start ? sum + edit.shift : sum, 0);
  const ordered = [...occurrences].sort((a, b) => a.start - b.start);
  const byToken = new Map<string, typeof ordered>();
  let previousEnd = 0;
  for (const occurrence of ordered) {
    const { start, end, token, elementId } = occurrence;
    if (start < previousEnd || start >= end || end > source.length || !elementId ||
        overlapsApplied(start, end) || source.slice(start, end) !== token) return null;
    const prior = byToken.get(token);
    if (prior && prior[0]!.elementId !== elementId) return null;
    if (prior) prior.push(occurrence);
    else byToken.set(token, [occurrence]);
    previousEnd = end;
  }

  for (const [token, expected] of [...byToken].sort(([left], [right]) => right.length - left.length)) {
    const edits: typeof applied = [];
    let cursor = 0;
    let mismatched = false;
    expression = expression.replace(numericMeasurementNamePattern(token), (match: string, prefix: string, index: number) => {
      const occurrence = expected[cursor++];
      if (!occurrence) {
        mismatched = true;
        return match;
      }
      const { start, end, elementId } = occurrence;
      const shift = shiftBefore(start);
      if (index + prefix.length !== start + shift) {
        mismatched = true;
        return match;
      }
      edits.push({ start, end, shift: elementId.length - token.length });
      return prefix + elementId;
    });
    if (mismatched || cursor !== expected.length) return null;
    for (const edit of edits) applied.push(edit);
  }
  if (expression !== normalized) return null;
  return ({ start, end }) => {
    if (start < 0 || start >= end || end > source.length ||
        overlapsApplied(start, end)) return null;
    const shift = shiftBefore(start);
    return { start: start + shift, end: end + shift };
  };
};

export const normalizeNumericExpressionInput = (
  input: string,
  elements: CadElement[],
  currentElement?: NumericExpressionCurrentElement,
  context?: ElementNameContext
) => {
  let expression = lowerAuthoredGeometryNumeric(input).trim();
  if (/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(expression)) return expression;

  const nameTokens = elementNameTokensForContext({ elements, currentElement, context });

  for (const { token, element } of nameTokens) {
    if (!expression.includes(token)) continue;
    expression = expression.replace(
      cachedRegExp(`(^|[^@])${escapeRegExp(token)}\\.`),
      `$1${element.id}.`
    );
    expression = expression.replace(
      cachedRegExp(`(^|[^@])${escapeRegExp(token)}:(?=\\w)`),
      `$1${element.id}:`
    );
    expression = expression.replace(
      numericMeasurementNamePattern(token),
      `$1${element.id}`
    );
  }

  return expression.replace(numericGeometryPropertyAliasPattern, (_match, property: string) =>
    `.${numericGeometryPropertyInputAlias(property)}`
  );
};

export const extractNumericExpressionReferences = (value: NumericValue): NumericExpressionReference[] => {
  if (!isNumericExpression(value)) return [];
  try {
    return tokenize(value.expression)
      .filter((token) => token.type === "reference" || token.type === "element")
      .map((token) =>
        token.type === "reference"
          ? { elementId: token.elementId, property: token.property }
          : { elementId: pointExpressionSourceId(token.elementId) }
      );
  } catch {
    return [];
  }
};

export const singleLocalVariableReference = (value: NumericValue): string | null => {
  if (!isNumericExpression(value)) return null;
  try {
    const tokens = tokenize(value.expression);
    return tokens.length === 1 && tokens[0].type === "localVariable" ? tokens[0].variableId : null;
  } catch {
    return null;
  }
};

export const extractTextReferences = (text: string): NumericExpressionReference[] => {
  const references: NumericExpressionReference[] = [];
  for (const match of text.matchAll(/\{([^{}]+)\}/g)) {
    const expression = match[1].trim();
    references.push(...extractNumericExpressionReferences({ kind: "expression", expression }));
    for (const variableMatch of expression.matchAll(/@([^\s()+*/.<>!=&|、。！？「」（）【】［］{}]+)/g)) {
      references.push({ elementId: variableMatch[1] });
    }
  }
  return references;
};
