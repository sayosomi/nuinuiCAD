import { coordinateComponent } from "./dslParameterSpanScanner";
import type { DslSpan } from "./dslTypes";
import { getParameterValue } from "../parameters/parameterAccess";
import type { NumericValue } from "../types/geometry";
import type { CompiledDslDocument } from "./dslDocument";
import { physicalSpanForLogicalRange, type SourceSnapshot } from "./logicalStatementSourceMap";
import { propertyBindingOccurrenceKey } from "../scalars/propertyBindingCompiler";
import {
  isNumericExpression, traceSelectedNumericMeasurementNames, type ProvenNumericMeasurementName
} from "../geometry/numericExpressions";

export type LegacyCoordinateKey = "x" | "y" | `${"startPoint" | "endPoint"}:${"x" | "y"}`;
export const isLegacyCoordinateKey = (value: unknown): value is LegacyCoordinateKey =>
  value === "x" || value === "y" || value === "startPoint:x" || value === "startPoint:y" ||
  value === "endPoint:x" || value === "endPoint:y";

export const legacyCoordinateSourceSlots = (
  logical: string, type: string, payload: Readonly<Record<string, DslSpan>>
): readonly { key: LegacyCoordinateKey; span: DslSpan }[] => {
  if (type === "freePoint") return (["x", "y"] as const).flatMap(key =>
    payload[key] ? [{ key, span: payload[key] }] : []);
  if (type !== "line" || logical.length > 1024 * 1024) return [];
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
  key: LegacyCoordinateKey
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
      (element.type !== "freePoint" && element.type !== "line") || statement.sourceRevision !== snapshot.sourceRevision ||
      element.id !== elementId || compiled.statementMap.elementIdByStatementIndex.get(index) !== elementId) return null;
  const value = getParameterValue(element, key) as NumericValue | undefined;
  const binding = compiled.numericBindings?.get(propertyBindingOccurrenceKey(index, key));
  if (value === undefined || !isNumericExpression(value) || binding?.typedExpression || (binding && binding.expression !== value.expression)) return null;
  const logical = compiled.spans.logicalStatementByRangeFrom.get(statement.documentRange.from);
  const valueSpan = logical && legacyCoordinateSourceSlots(logical.logicalText, element.type, statement.payloadSpans)
    .find(slot => slot.key === key)?.span;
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
  return trace && { sourceSpan, authored, normalized: value.expression, ...trace };
};

export type SelectedLegacyPointAdditiveTarget = {
  elementId: string;
  key: LegacyCoordinateKey;
  sourceRevision: SourceSnapshot["sourceRevision"];
  sourceOffset: number;
  expression: string;
  operator: "+" | "-";
  operatorSpan: { start: number; end: number };
};

/** Resolves an exact normalized-source caret inside the already selected coordinate.
 * Unary +/- candidates are deliberately not classified here: only the actual
 * runtime binary reduction may admit a value for the interval.
 */
export const selectLegacyPointAdditiveTarget = (
  compiled: CompiledDslDocument,
  snapshot: SourceSnapshot,
  elementId: string,
  key: LegacyCoordinateKey,
  sourceOffset: number
): SelectedLegacyPointAdditiveTarget | null => {
  const proof = proveSelectedLegacyPointCoordinate(compiled, snapshot, elementId, key);
  if (!proof) return null;
  return targetFromProof(proof, snapshot, elementId, key, sourceOffset);
};

const targetFromProof = (
  proof: NonNullable<ReturnType<typeof proveSelectedLegacyPointCoordinate>>,
  snapshot: SourceSnapshot,
  elementId: string,
  key: LegacyCoordinateKey,
  sourceOffset: number
): SelectedLegacyPointAdditiveTarget | null => {
  if (!Number.isSafeInteger(sourceOffset) ||
      sourceOffset < proof.sourceSpan.from || sourceOffset >= proof.sourceSpan.to) return null;
  const local = sourceOffset - proof.sourceSpan.from;
  const operator = proof.authored[local];
  if (operator !== "+" && operator !== "-") return null;
  const operatorSpan = proof.project({ start: local, end: local + 1 });
  if (!operatorSpan || proof.normalized.slice(operatorSpan.start, operatorSpan.end) !== operator) return null;
  return { elementId, key, sourceRevision: snapshot.sourceRevision, sourceOffset, expression: proof.normalized, operator, operatorSpan };
};


/** Reads an already observed normalized reduction from the exact current Source.
 * Values/terminal success are verified by the caller, not inferred from text. */
export const readSelectedLegacyPointAdditiveExcerpt = (
  compiled: CompiledDslDocument,
  snapshot: SourceSnapshot,
  target: SelectedLegacyPointAdditiveTarget,
  normalizedReductionSpan: { start: number; end: number }
) => {
  if (target.sourceRevision !== snapshot.sourceRevision) return null;
  const proof = proveSelectedLegacyPointCoordinate(compiled, snapshot, target.elementId, target.key);
  if (!proof) return null;
  const current = targetFromProof(proof, snapshot, target.elementId, target.key, target.sourceOffset);
  if (!current || current.expression !== target.expression || current.operator !== target.operator ||
      current.operatorSpan.start !== target.operatorSpan.start || current.operatorSpan.end !== target.operatorSpan.end ||
      normalizedReductionSpan.start >= current.operatorSpan.start ||
      normalizedReductionSpan.end <= current.operatorSpan.end) return null;
  const authored = proof.reverseProject(normalizedReductionSpan);
  if (!authored) return null;
  return {
    expression: proof.authored.slice(authored.start, authored.end),
    sourceSpan: { from: proof.sourceSpan.from + authored.start, to: proof.sourceSpan.from + authored.end }
  };
};
