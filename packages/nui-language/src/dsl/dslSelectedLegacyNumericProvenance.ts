import { tokenize, isNumericArithmeticOperator, type ArithmeticOperator } from "../geometry/numericExpressionParser";
import { coordinateComponent, splitDslTopLevelSpans } from "./dslParameterSpanScanner";
import { bezierKnotFields, parseBezierKnots } from "./dslBezierKnots";
import type { DslSpan } from "./dslTypes";
import { getParameterValue } from "../parameters/parameterAccess";
import type { CadElement, NumericValue } from "../types/geometry";
import type { CompiledDslDocument } from "./dslDocument";
import { physicalSpanForLogicalRange, type SourceSnapshot } from "./logicalStatementSourceMap";
import type { CompiledNumericBinding } from "../scalars/numericBindingCompiler";
import { propertyBindingOccurrenceKey } from "../scalars/propertyBindingCompiler";
import {
  isNumericExpression, traceSelectedNumericMeasurementNames, type ProvenNumericMeasurementName
} from "../geometry/numericExpressions";

const legacyKnotFields = ["point:x", "point:y", "handleAngleDeg", "incomingHandleLength", "outgoingHandleLength"] as const;
type LegacyKnotField = typeof legacyKnotFields[number];
export const legacyBezierCoordinate = (value: unknown) => {
  if (typeof value !== "string") return undefined;
  const match = /^intermediate:([^:\s]+):(point:x|point:y|handleAngleDeg|incomingHandleLength|outgoingHandleLength)$/.exec(value);
  return match && match[0] === value ? { id: match[1]!, field: match[2] as LegacyKnotField } : undefined;
};
export type LegacyCoordinateKey = "x" | "y" | `intermediate:${string}:${LegacyKnotField}` | `points:${number}:${"x" | "y"}` | `${"startPoint" | "endPoint"}:${"x" | "y"}`;
export const isLegacyCoordinateKey = (value: unknown): value is LegacyCoordinateKey =>
  value === "x" || value === "y" || value === "startPoint:x" || value === "startPoint:y" ||
  value === "endPoint:x" || value === "endPoint:y" || !!legacyPolylineCoordinate(value) || !!legacyBezierCoordinate(value);
export const legacyPolylineCoordinate = (value: unknown) => {
  const match = typeof value === "string" ? /^points:(0|[1-9]\d*):(x|y)$/.exec(value) : null;
  if (!match) return undefined;
  const index = Number(match[1]);
  return Number.isSafeInteger(index) && index < 20000 ? { index, axis: match[2] as "x" | "y" } : undefined;
};

const legacyCoordinateSourceSlots = (
  logical: string, element: CadElement, payload: Readonly<Record<string, DslSpan>>, requested?: LegacyCoordinateKey, caret?: number
): readonly { key: LegacyCoordinateKey; span: DslSpan }[] => {
  const { type } = element;
  if (type === "freePoint") return (["x", "y"] as const).flatMap(key =>
    payload[key] ? [{ key, span: payload[key] }] : []);
  if (logical.length > 1024 * 1024) return [];
  if (type === "polyline") {
    const outer = payload.points;
    if (!outer || logical[outer.start] !== "[" || logical[outer.end - 1] !== "]") return [];
    const vertices = splitDslTopLevelSpans(logical, { start: outer.start + 1, end: outer.end - 1 }, ",");
    if (vertices.length > 20000) return [];
    const slot = legacyPolylineCoordinate(requested);
    const index = slot?.index ?? vertices.findIndex(span => caret !== undefined && span.start <= caret && caret < span.end);
    const vertex = vertices[index];
    if (!vertex) return [];
    return (slot ? [slot.axis] : ["x", "y"] as const).flatMap(axis => {
      const span = coordinateComponent(logical, vertex, axis);
      return span ? [{ key: `points:${index}:${axis}` as const, span }] : [];
    });
  }
  if (type === "bezierCurve") {
    const outer = payload.intermediates;
    if (!outer || element.intermediatePoints.length > 20000) return [];
    const { knots, diagnostics } = parseBezierKnots(logical, outer);
    if (diagnostics.length || knots.length !== element.intermediatePoints.length) return [];
    const wanted = legacyBezierCoordinate(requested);
    if (requested !== undefined && !wanted) return [];
    const ordinal = wanted ? element.intermediatePoints.findIndex(point => point.id === wanted.id)
      : knots.findIndex(({ span }) => caret !== undefined && span.start <= caret && caret < span.end);
    const knot = knots[ordinal], modelSlot = element.intermediatePoints[ordinal];
    if (!knot || !modelSlot?.id || modelSlot.point.mode !== "coordinate" ||
      element.intermediatePoints.filter(point => point.id === modelSlot.id).length !== 1) return [];
    const { id } = modelSlot;
    // At an exact committed revision, the ordinary parameter-span proof's
    // edited-field fallback cannot identify two identical full fingerprints.
    const fields = (entry: typeof knot) => bezierKnotFields.map(field => entry.args.find(arg => arg.key === field)?.valueSpan);
    const own = fields(knot);
    const fingerprint = own.map(span => span && logical.slice(span.start, span.end));
    if (knots.some((other, index) => index !== ordinal && fields(other).every((span, field) =>
      (span && logical.slice(span.start, span.end)) === fingerprint[field]))) return [];
    const lookup = { handleAngleDeg: 1, incomingHandleLength: 2, outgoingHandleLength: 3 } as const;
    return (wanted ? [wanted.field] : legacyKnotFields).flatMap(field => {
      const axis = field === "point:x" ? "x" : field === "point:y" ? "y" : undefined;
      const span = field === "point:x" || field === "point:y" ? (own[0] && axis && coordinateComponent(logical, own[0], axis))
        : own[lookup[field]];
      return span ? [{ key: `intermediate:${id}:${field}` as const, span }] : [];
    });
  }
  if (type !== "line") return [];
  return (["start", "end"] as const).flatMap(anchor => {
    const outer = payload[anchor];
    if (!outer) return [];
    return (["x", "y"] as const).flatMap(axis => {
      const span = coordinateComponent(logical, outer, axis);
      return span ? [{ key: `${anchor}Point:${axis}` as const, span }] : [];
    });
  });
};

const maxSelectedExpressionBytes = 1024 * 1024;
const maxMeasurementNames = 64;

/** Opt-in Source proof for one exact freePoint coordinate. Does not evaluate it. */
export const proveSelectedLegacyPointCoordinate = (
  compiled: CompiledDslDocument,
  snapshot: SourceSnapshot,
  elementId: string,
  requested: LegacyCoordinateKey | undefined,
  logicalCaret?: number
) => {
  const map = compiled.spans.sourceMap;
  if (!compiled.document || compiled.moduleRuntimeContext || compiled.materializedNumericBindings?.length ||
      !compiled.statementMap || compiled.statementMap.sourceRevision !== snapshot.sourceRevision ||
      map.sourceRevision !== snapshot.sourceRevision || map.source !== snapshot.normalizedSource) return null;
  const owner = compiled.statementMap.byElementId.get(elementId);
  if (!owner) return null;
  const index = owner.statementIndex;
  const statement = compiled.statements[index];
  const element = compiled.sourceElementsByStatementIndex.get(index);
  if (statement?.kind !== "element" || !element || statement.type !== element.type ||
      (element.type !== "freePoint" && element.type !== "line" && element.type !== "polyline" && element.type !== "bezierCurve") || statement.sourceRevision !== snapshot.sourceRevision ||
      element.id !== elementId || compiled.statementMap.elementIdByStatementIndex.get(index) !== elementId) return null;
  const logical = compiled.spans.logicalStatementByRangeFrom.get(statement.documentRange.from);
  const slots = logical && legacyCoordinateSourceSlots(logical.logicalText, element, statement.payloadSpans, requested, logicalCaret)
    .filter(slot => requested !== undefined ? slot.key === requested :
      logicalCaret !== undefined && slot.span.start <= logicalCaret && logicalCaret < slot.span.end);
  if (slots?.length !== 1) return null;
  const { key, span: valueSpan } = slots[0]!;
  const value = getParameterValue(element, key) as NumericValue | undefined;
  const binding = compiled.numericBindings?.get(propertyBindingOccurrenceKey(index, key));
  if (value === undefined || !isNumericExpression(value) || binding?.typedExpression || (binding && binding.expression !== value.expression)) return null;
  if (!logical || !valueSpan || valueSpan.start < 0 || valueSpan.start >= valueSpan.end ||
      valueSpan.end > logical.logicalText.length || valueSpan.end - valueSpan.start > maxSelectedExpressionBytes ||
      value.expression.length > maxSelectedExpressionBytes) return null;
  const authored = logical.logicalText.slice(valueSpan.start, valueSpan.end);
  if (new TextEncoder().encode(authored).length > maxSelectedExpressionBytes ||
      new TextEncoder().encode(value.expression).length > maxSelectedExpressionBytes) return null;
  const physical = physicalSpanForLogicalRange(map, logical, valueSpan);
  const sourceSpan = physical?.segments.length === 1 ? physical.segments[0] : undefined;
  if (!sourceSpan || physical?.sourceRevision !== snapshot.sourceRevision ||
      map.source.slice(sourceSpan.from, sourceSpan.to) !== authored) return null;

  const names: ProvenNumericMeasurementName[] = [];
  if (authored !== value.expression) {
    const sites = compiled.sourceSemanticAnalysis?.rootElementScalarExpressionsByStatementId.get(elementId);
    const site = sites?.find(candidate => candidate.parameterKey === key &&
      candidate.span.start === valueSpan.start && candidate.span.end === valueSpan.end);
    const arguments_ = site?.expression.geometryBuiltinArguments;
    if (!arguments_?.length || arguments_.length > maxMeasurementNames) return null;
    for (const { reference } of arguments_) {
      const target = reference.target;
      if (reference.resolution !== "resolved" || reference.role !== "pointReference" || reference.coordinate ||
          target?.kind !== "sourceGeometry" || target.stagePath?.length !== 1 || target.stagePath[0] !== "final" ||
          !reference.nameSpan) return null;
      const geometry = compiled.sourceElementsByStatementIndex.get(target.statementIndex);
      if (!geometry || geometry.id !== target.statementId ||
          compiled.statementMap.elementIdByStatementIndex.get(target.statementIndex) !== geometry.id) return null;
      names.push({
        token: reference.source,
        start: reference.nameSpan.start - valueSpan.start,
        end: reference.nameSpan.end - valueSpan.start,
        elementId: geometry.id
      });
    }
    names.sort((a, b) => a.start - b.start);
  }
  const trace = traceSelectedNumericMeasurementNames(authored, value.expression, names);
  return trace && { key, sourceSpan, authored, normalized: value.expression, binding, ...trace };
};

export type SelectedLegacyCoordinateArithmeticTarget = {
  elementId: string;
  key: LegacyCoordinateKey;
  sourceRevision: SourceSnapshot["sourceRevision"];
  sourceOffset: number;
  expression: string;
  operator: ArithmeticOperator;
  operatorSpan: { start: number; end: number };
};

/** Resolves an exact normalized-source caret inside the already selected coordinate.
 * Unary and binary signs share the authored token. Only the actual parser
 * invocation identifies which operator consumed the selected interval.
 */
export const selectLegacyCoordinateArithmeticTarget = (
  compiled: CompiledDslDocument,
  snapshot: SourceSnapshot,
  elementId: string,
  key: LegacyCoordinateKey,
  sourceOffset: number
): SelectedLegacyCoordinateArithmeticTarget | null => {
  const proof = proveSelectedLegacyPointCoordinate(compiled, snapshot, elementId, key);
  if (!proof) return null;
  return targetFromProof(proof, snapshot, elementId, key, sourceOffset);
};

/** Command caret path: resolves the one axis with one bounded list walk. */
export const selectLegacyCoordinateArithmeticTargetAtCaret = (
  compiled: CompiledDslDocument,
  snapshot: SourceSnapshot,
  elementId: string,
  logicalOffset: number,
  physicalOffset: number
): SelectedLegacyCoordinateArithmeticTarget | null => {
  const proof = proveSelectedLegacyPointCoordinate(compiled, snapshot, elementId, undefined, logicalOffset);
  return proof && targetFromProof(proof, snapshot, elementId, proof.key, physicalOffset);
};

const targetFromProof = (
  proof: NonNullable<ReturnType<typeof proveSelectedLegacyPointCoordinate>>,
  snapshot: SourceSnapshot,
  elementId: string,
  key: LegacyCoordinateKey,
  sourceOffset: number
): SelectedLegacyCoordinateArithmeticTarget | null => {
  if (!Number.isSafeInteger(sourceOffset) ||
      sourceOffset < proof.sourceSpan.from || sourceOffset >= proof.sourceSpan.to) return null;
  const local = sourceOffset - proof.sourceSpan.from;
  const operator = proof.authored[local];
  if (!isNumericArithmeticOperator(operator)) return null;
  const operatorSpan = proof.project({ start: local, end: local + 1 });
  if (!operatorSpan || proof.normalized.slice(operatorSpan.start, operatorSpan.end) !== operator) return null;
  return { elementId, key, sourceRevision: snapshot.sourceRevision, sourceOffset, expression: proof.normalized, operator, operatorSpan };
};


/** Reads an already observed normalized reduction from the exact current Source.
 * Values/terminal success are verified by the caller, not inferred from text. */
export const prepareSelectedLegacyCoordinateArithmeticExcerpt = (
  compiled: CompiledDslDocument,
  snapshot: SourceSnapshot,
  target: SelectedLegacyCoordinateArithmeticTarget
) => {
  if (target.sourceRevision !== snapshot.sourceRevision) return null;
  const proof = proveSelectedLegacyPointCoordinate(compiled, snapshot, target.elementId, target.key);
  if (!proof) return null;
  const current = targetFromProof(proof, snapshot, target.elementId, target.key, target.sourceOffset);
  if (!current || current.expression !== target.expression || current.operator !== target.operator ||
      current.operatorSpan.start !== target.operatorSpan.start || current.operatorSpan.end !== target.operatorSpan.end) return null;
  return (normalizedReductionSpan: { start: number; end: number }) => {
    if (normalizedReductionSpan.start > current.operatorSpan.start ||
        normalizedReductionSpan.end <= current.operatorSpan.end ||
        normalizedReductionSpan.start === current.operatorSpan.start && current.operator !== "+" && current.operator !== "-") return null;
    const authored = proof.reverseProject(normalizedReductionSpan);
    if (!authored) return null;
    return {
      expression: proof.authored.slice(authored.start, authored.end),
      sourceSpan: { from: proof.sourceSpan.from + authored.start, to: proof.sourceSpan.from + authored.end }
    };
  };
};

export const readSelectedLegacyCoordinateArithmeticExcerpt = (
  compiled: CompiledDslDocument,
  snapshot: SourceSnapshot,
  target: SelectedLegacyCoordinateArithmeticTarget,
  normalizedReductionSpan: { start: number; end: number }
) => prepareSelectedLegacyCoordinateArithmeticExcerpt(compiled, snapshot, target)?.(normalizedReductionSpan) ?? null;


export type SelectedLegacyCoordinateReferenceTarget = Omit<SelectedLegacyCoordinateArithmeticTarget, "operator" | "operatorSpan"> & {
  referenceSpan: DslSpan;
  referenceBindingId: string;
};

export type SelectedGeneratedLegacyCoordinateTarget =
  (SelectedLegacyCoordinateArithmeticTarget | SelectedLegacyCoordinateReferenceTarget) & { key: "x" | "y" };

const referenceTargetFromProof = (
  compiled: CompiledDslDocument,
  proof: NonNullable<ReturnType<typeof proveSelectedLegacyPointCoordinate>>,
  snapshot: SourceSnapshot,
  elementId: string,
  sourceOffset: number
): SelectedLegacyCoordinateReferenceTarget | null => {
  if (!Number.isSafeInteger(sourceOffset) || sourceOffset < proof.sourceSpan.from ||
      sourceOffset >= proof.sourceSpan.to || proof.binding?.typedExpression || !proof.binding ||
      proof.binding.references.length > 20_000) return null;
  let selected: CompiledNumericBinding["references"][number] | undefined;
  for (const reference of proof.binding.references) {
    const physical = reference.physicalNameSpan;
    // Count all overlaps at the caret first. A bad overlapping occurrence
    // cannot be hidden by a valid one that happens to match the same name.
    if (!physical?.segments.some(segment => segment.from <= sourceOffset && sourceOffset < segment.to)) continue;
    if (selected) return null;
    selected = reference;
  }
  if (!selected?.name || !selected.bindingId || selected.expressionStart === null || selected.expressionEnd === null ||
      selected.physicalNameSpan?.sourceRevision !== snapshot.sourceRevision ||
      selected.physicalNameSpan.segments.length !== 1) return null;
  const binding = compiled.bindingAnalysis?.catalog.bindingsById.get(selected.bindingId);
  if (!binding || binding.name !== selected.name || binding.declaredType?.kind !== "number") return null;
  const physical = selected.physicalNameSpan.segments[0]!;
  const local = { start: physical.from - proof.sourceSpan.from, end: physical.to - proof.sourceSpan.from };
  if (local.start < 0 || local.end > proof.authored.length ||
      proof.authored.slice(local.start, local.end) !== selected.name) return null;
  const referenceSpan = proof.project(local);
  if (!referenceSpan || referenceSpan.start !== selected.expressionStart || referenceSpan.end !== selected.expressionEnd ||
      proof.normalized.slice(referenceSpan.start, referenceSpan.end) !== selected.name) return null;
  // Two actual splice entries cannot claim the same proffered normalized slot.
  if (proof.binding.references.some(reference => reference !== selected &&
      reference.expressionStart !== null && reference.expressionEnd !== null &&
      reference.expressionStart < referenceSpan.end && reference.expressionEnd > referenceSpan.start)) return null;
  return { elementId, key: proof.key, sourceRevision: snapshot.sourceRevision, sourceOffset,
    expression: proof.normalized, referenceSpan, referenceBindingId: selected.bindingId };
};

/** One selected direct generated point axis; legacy only, no resolver replay. */
export const selectGeneratedLegacyCoordinateTargetAtCaret = (
  compiled: CompiledDslDocument, snapshot: SourceSnapshot, elementId: string, logicalOffset: number, physicalOffset: number
): SelectedGeneratedLegacyCoordinateTarget | null => {
  const proof = proveSelectedLegacyPointCoordinate(compiled, snapshot, elementId, undefined, logicalOffset);
  if (!proof || (proof.key !== "x" && proof.key !== "y")) return null;
  const selection = targetFromProof(proof, snapshot, elementId, proof.key, physicalOffset) ??
    referenceTargetFromProof(compiled, proof, snapshot, elementId, physicalOffset);
  return selection && { ...selection, key: proof.key };
};

export const prepareSelectedGeneratedLegacyCoordinateExcerpt = (
  compiled: CompiledDslDocument, snapshot: SourceSnapshot, target: SelectedGeneratedLegacyCoordinateTarget
) => {
  if (!("referenceSpan" in target)) return prepareSelectedLegacyCoordinateArithmeticExcerpt(compiled, snapshot, target);
  if (target.sourceRevision !== snapshot.sourceRevision) return null;
  const proof = proveSelectedLegacyPointCoordinate(compiled, snapshot, target.elementId, target.key);
  const current = proof && referenceTargetFromProof(compiled, proof, snapshot, target.elementId, target.sourceOffset);
  if (!proof || !current || current.expression !== target.expression || current.referenceBindingId !== target.referenceBindingId ||
      current.referenceSpan.start !== target.referenceSpan.start || current.referenceSpan.end !== target.referenceSpan.end) return null;
  const original = proof.reverseProject(current.referenceSpan);
  if (!original) return null;
  return (span: DslSpan) => span.start === current.referenceSpan.start && span.end === current.referenceSpan.end ? {
    expression: proof.authored.slice(original.start, original.end),
    sourceSpan: { from: proof.sourceSpan.from + original.start, to: proof.sourceSpan.from + original.end }
  } : null;
};


// Source-side lexical address only; evaluation still uses the one runtime parser.
export const legacyConsumedAddress = (expression: string, caret: number): DslSpan | null => {
  try {
    const tokens = tokenize(expression);
    if (tokens.length > 20_000) return null;
    const index = tokens.findIndex(token => token.start <= caret && caret < token.end);
    const first = tokens[index];
    if (first?.type === "number") return { start: first.start, end: first.end };
    if (first?.type !== "leftParen") return null;
    if (tokens[index - 1]?.type === "function") return null;
    let depth = 0;
    for (let next = index; next < tokens.length; next++) {
      const token = tokens[next]!;
      if (token.type === "leftParen") depth++;
      if (token.type === "rightParen" && --depth === 0) return { start: first.start, end: token.end };
    }
  } catch { return null; }
  return null;
};
