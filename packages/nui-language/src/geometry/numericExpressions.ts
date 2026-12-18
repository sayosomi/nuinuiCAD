import { createSelectedNumericSpanProjection } from "./selectedNumericSpanProjection";
import type { CadElement, ElementId, NumericValue, PointAnchor } from "../types/geometry";
import { derivedPointLabel } from "../model/pointAnchors";
import { elementNameTokensForContext, elementQualifiedName } from "../model/elementNames";
import type { ElementNameContext } from "../model/elementNames";
import { tokenize } from "./numericExpressionParser";
import {
  cachedNumericNormalizationRegExp, escapeNumericNormalizationRegExp, lowerAuthoredGeometryNumericWithDeletions, numericMeasurementNamePattern
} from "./numericExpressionNormalizationInternal";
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
export const lowerAuthoredGeometryNumeric = (source: string): string =>
  lowerAuthoredGeometryNumericWithDeletions(source);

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

type NumericExpressionCurrentElement = Pick<CadElement, "parentGroupId"> &
  Partial<Pick<CadElement, "name">>;

const numericGeometryPropertyAliasPattern = new RegExp(
  `\\.(${Object.keys(NUMERIC_GEOMETRY_PROPERTY_INPUT_ALIASES).map(escapeNumericNormalizationRegExp).join("|")})(?=$|[\\s()+*/<>=!&|,])`,
  "g"
);

export type ProvenNumericMeasurementName = {
  start: number;
  end: number;
  token: string;
  elementId: string;
};

/** Command-only normalization for already-resolved positional measurement names.
 * Outputs only actual replacement locations; other lowering is not admitted.
 */
export const traceSelectedNumericMeasurementNames = (
  authored: string,
  compiled: string,
  names: readonly ProvenNumericMeasurementName[]
) => {
  if (authored !== authored.trim() || lowerAuthoredGeometryNumeric(authored) !== authored) return null;
  let previousEnd = 0;
  const seen = new Set<string>();
  for (const { start, end, token, elementId } of names) {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
        start < previousEnd || start >= end || end > authored.length ||
        !token || !elementId || authored.slice(start, end) !== token || seen.has(token)) return null;
    seen.add(token);
    previousEnd = end;
  }

  let expression = authored;
  const edits: { start: number; end: number; replacementLength: number }[] = [];
  for (const name of [...names].sort((a, b) => b.token.length - a.token.length)) {
    const start = name.start + edits.reduce((shift, edit) =>
      edit.end <= name.start ? shift + edit.replacementLength - (edit.end - edit.start) : shift, 0);
    let matches = 0;
    let exact = false;
    expression = expression.replace(numericMeasurementNamePattern(name.token), (match: string, prefix: string, offset: number) => {
      matches++;
      if (offset + prefix.length !== start) return match;
      exact = true;
      return prefix + name.elementId;
    });
    if (!exact || matches !== 1) return null;
    edits.push({ start: name.start, end: name.end, replacementLength: name.elementId.length });
  }
  if (expression !== compiled) return null;
  return createSelectedNumericSpanProjection(authored, compiled, edits);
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
      cachedNumericNormalizationRegExp(`(^|[^@])${escapeNumericNormalizationRegExp(token)}\\.`),
      `$1${element.id}.`
    );
    expression = expression.replace(
      cachedNumericNormalizationRegExp(`(^|[^@])${escapeNumericNormalizationRegExp(token)}:(?=\\w)`),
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
