import { parseIntermediateParameterKey } from "../parameters/parameterAccess";
import { preferredDslCaretHits } from "./dslCaretTarget";
import { knotSpans, knotFields } from "./dslBezierKnots";
import { getParameterDefinitions } from "../parameters/parameterDefinitions";
import type { CadElement } from "../types/geometry";
import { argNameForParameter } from "./dslConstructions";
import { parseDslCallStatement, type DslCallStatement } from "./dslCallParser";
import { coordinateComponent, splitDslTopLevelSpans } from "./dslParameterSpanScanner";
import type { DslSpan } from "./dslTypes";
type ParsedArgumentOwner=Pick<DslCallStatement,"elementType"|"name"|"nameSpan"|"payloadSpans">;

export type DslParameterValueSpan = DslSpan & {
  source: "name" | "arg";
  key: string;
  parameterKey: string;
};

export type DslParameterSpanContext = {
  /** Last committed text for this statement, used only to prove dirty intermediate identity. */
  committedLineText?: string;
};

const hasText = (span: DslSpan) => span.start < span.end;

const sameSpanText = (leftSource: string, left: DslSpan | undefined, rightSource: string, right: DslSpan | undefined) =>
  left === undefined || right === undefined
    ? left === right
    : leftSource.slice(left.start, left.end) === rightSource.slice(right.start, right.end);

const withParameter = (span: DslSpan, source: DslParameterValueSpan["source"], key: string, parameterKey: string): DslParameterValueSpan => ({
  ...span,
  source,
  key,
  parameterKey
});

const coordinateSuffix = (parameterKey: string) => parameterKey.match(/^(.+):(x|y)$/);

const withOptionalCoordinate = (
  source: string,
  span: DslSpan,
  parameterKey: string,
  argKey: string
): DslParameterValueSpan | null => {
  const suffix = coordinateSuffix(parameterKey);
  if (!suffix) return withParameter(span, "arg", argKey, parameterKey);
  const component = coordinateComponent(source, span, suffix[2] as "x" | "y");
  return component ? withParameter(component, "arg", argKey, parameterKey) : null;
};

const intermediateFieldIndex = (field: string) =>
  ({ point: 0, handleAngleDeg: 1, incomingHandleLength: 2, outgoingHandleLength: 3 }[field]);

const resolveIntermediateValueSpan = (
  text: string,
  element: Extract<CadElement, { type: "bezierCurve" }>,
  parameterKey: string,
  statement: ParsedArgumentOwner,
  context: DslParameterSpanContext
): DslParameterValueSpan | null => {
  const coordinate = parameterKey.match(/:point:(x|y)$/)?.[1] as "x" | "y" | undefined;
  const parsed = parseIntermediateParameterKey(coordinate ? parameterKey.slice(0, -2) : parameterKey);
  if (!parsed) return null;
  const expectedIndex = element.intermediatePoints.findIndex(item => item.id === parsed.intermediatePointId);
  if (element.intermediatePoints.filter(item => item.id === parsed.intermediatePointId).length !== 1) return null;
  const fieldIndex = intermediateFieldIndex(parsed.field);
  const outer = statement.payloadSpans.intermediates;
  if (expectedIndex < 0 || fieldIndex === undefined || !outer) return null;
  const liveRecords = knotSpans(text, outer);
  if (!liveRecords) return null;

  const committedLineText = context.committedLineText;
  if (!committedLineText) return null;
  const committedStatement = parseDslCallStatement(committedLineText, { opensBlock: false }).statement;
  const committedOuter = committedStatement?.payloadSpans.intermediates;
  const committedRecords = committedOuter ? knotSpans(committedLineText, committedOuter) : null;
  const committedRecord = committedRecords?.[expectedIndex];
  if (!committedRecords || committedRecords.length !== element.intermediatePoints.length || !committedRecord) return null;
  const committedFields = knotFields(committedLineText, committedRecord);
  const sameFingerprint = (candidateSource: string, candidate: DslSpan, excludeEditedField: boolean) => {
    const candidateFields = knotFields(candidateSource, candidate);
    return [0, 1, 2, 3].every((index) =>
      excludeEditedField && index === fieldIndex || sameSpanText(committedLineText, committedFields[index], candidateSource, candidateFields[index])
    );
  };
  const exactUnique = committedRecords.filter(candidate => sameFingerprint(committedLineText, candidate, false)).length === 1;
  const exactMatches = exactUnique ? liveRecords.filter(candidate => sameFingerprint(text, candidate, false)) : [];
  let record = exactMatches.length === 1 ? exactMatches[0]! : null;
  if (!record) {
    if (committedRecords.filter(candidate => sameFingerprint(committedLineText, candidate, true)).length !== 1) return null;
    const matches = liveRecords.filter(candidate => sameFingerprint(text, candidate, true));
    if (matches.length !== 1) return null;
    record = matches[0]!;
  }

  const base = knotFields(text, record)[fieldIndex];
  if (!base || !hasText(base)) return null;
  const span = coordinate ? coordinateComponent(text, base, coordinate) : base;
  return span ? withParameter(span, "arg", "intermediates", parameterKey) : null;
};

const isExclusivePlacementKey = (element: CadElement, parameterKey: string): parameterKey is "distance" | "ratio" =>
  (element.type === "divisionPoint" || element.type === "lineDivisionPoint") &&
  (parameterKey === "distance" || parameterKey === "ratio");

/**
 * Resolves a parameter against the current live logical text (already
 * row-joined by the projection layer). Never serializes || changes text.
 */
const parameterSpanFromOwner = (
  logicalText:string,element:CadElement,parameterKey:string,statement:ParsedArgumentOwner,
  context:DslParameterSpanContext
):DslParameterValueSpan|null=>{
  if(statement.elementType!==element.type)return null;

  if (parameterKey === "name") {
    return statement.nameSpan ? withParameter(statement.nameSpan, "name", "name", parameterKey) : null;
  }
  if (parameterKey === "placementMode") return null;
  if (isExclusivePlacementKey(element, parameterKey)) {
    if ((element as { placement: { kind: string } }).placement.kind !== parameterKey) return null;
  }
  if (element.type === "bezierCurve" && parameterKey.startsWith("intermediate:")) {
    if (statement.name !== element.name) return null;
    return resolveIntermediateValueSpan(logicalText, element, parameterKey, statement, context);
  }
  if (element.type === "polyline") {
    const vertex = parameterKey.match(/^points:(0|[1-9]\d*):(x|y)$/);
    if (vertex) {
      const list = statement.payloadSpans.points;
      if (!list || logicalText[list.start] !== "[" || logicalText[list.end - 1] !== "]") return null;
      const points = splitDslTopLevelSpans(logicalText, { start: list.start + 1, end: list.end - 1 }, ",");
      const point = points[Number(vertex[1])];
      const component = point && coordinateComponent(logicalText, point, vertex[2] as "x" | "y");
      return component ? withParameter(component, "arg", "points", parameterKey) : null;
    }
  }

  const suffix = coordinateSuffix(parameterKey);
  const baseKey = suffix ? suffix[1] : parameterKey;
  const argName = argNameForParameter(element.type, baseKey);
  if (!argName) return null;
  const span = statement.payloadSpans[argName];
  if (!span) return null;
  return withOptionalCoordinate(logicalText, span, parameterKey, argName);
};

/** Reuse the already parsed current compiler-owned argument envelope. */
export const resolveParameterValueSpanFromOwner = parameterSpanFromOwner;

export const resolveParameterValueSpan = (
  logicalText:string,element:CadElement,parameterKey:string,context:DslParameterSpanContext={}
):DslParameterValueSpan|null=>{
  const statement=parseDslCallStatement(logicalText,{opensBlock:element.type==="group"||element.type==="conditionalGroup"||element.type==="forGroup"}).statement;
  return statement?parameterSpanFromOwner(logicalText,element,parameterKey,statement,context):null;
};

/** Resolves a caret || selection to the most specific proven parameter span. */
export const resolveParameterTargetFromOwner = (
  logicalText:string,element:CadElement,selection:DslSpan,statement:ParsedArgumentOwner,
  context:DslParameterSpanContext={}
):DslParameterValueSpan|null=>{
  if(statement.elementType!==element.type)return null;
  const definitions = getParameterDefinitions(element);
  const parameterKeys = new Set(definitions.map((definition) => definition.key));
  for (const definition of definitions) {
    if (/:(x|y)$/.test(definition.key)) continue;
    for (const component of ["x", "y"] as const) {
      const childKey = `${definition.key}:${component}`;
      if (parameterSpanFromOwner(logicalText, element, childKey, statement, context)) parameterKeys.add(childKey);
    }
  }
  const targets = [...parameterKeys].flatMap((parameterKey) => {
    const target = parameterSpanFromOwner(logicalText, element, parameterKey, statement, context);
    return target ? [target] : [];
  });
  const exact = targets.filter((target) => target.start === selection.start && target.end === selection.end);
  const collapsed = selection.start === selection.end;
  const candidates = collapsed
    ? preferredDslCaretHits(targets, target => ({ from: target.start, to: target.end }), selection.start, logicalText.length)
    : exact.length > 0 ? exact : targets.filter(target => target.start <= selection.start && selection.end <= target.end);
  if (candidates.length === 0) return null;
  const shortestLength = Math.min(...candidates.map((target) => target.end - target.start));
  const mostSpecific = candidates.filter((target) => target.end - target.start === shortestLength);
  return mostSpecific.length === 1 ? mostSpecific[0] : null;
};

export const resolveParameterTargetAt = (
  logicalText:string,element:CadElement,selection:DslSpan,context:DslParameterSpanContext={}
):DslParameterValueSpan|null=>{
  const statement=parseDslCallStatement(logicalText,{opensBlock:element.type==="group"||element.type==="conditionalGroup"||element.type==="forGroup"}).statement;
  return statement?resolveParameterTargetFromOwner(logicalText,element,selection,statement,context):null;
};

export const resolveParameterKeyForValueSpan = (
  logicalText: string,
  element: CadElement,
  span: DslSpan,
  context: DslParameterSpanContext = {}
) => resolveParameterTargetAt(logicalText, element, span, context)?.parameterKey ?? null;
