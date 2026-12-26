import { makeAuthoredNumericExpression } from "../geometry/numericExpressions";
import type { PointAnchor } from "../types/geometry";
import type { StatementIdentity } from "../document/statementIdentity";
import { coordinateComponent } from "./dslParameterSpanScanner";
import { inlineCollectionCoordinateValueId } from "./moduleSemanticTypes";

/** Array coordinate operands use compact literal anchors, or the same
 * immutable typed geometry occurrence registered by the source analyzer.
 * An expression must never reach a collection consumer as a raw string. */
export const geometryArrayCoordinateSource = (source: string, statementId: StatementIdentity, start: number) => {
  const span = { start: 0, end: source.length };
  const x = coordinateComponent(source, span, "x");
  const y = coordinateComponent(source, span, "y");
  if (!x || !y) return null;
  const xValue = makeAuthoredNumericExpression(source.slice(x.start, x.end));
  const yValue = makeAuthoredNumericExpression(source.slice(y.start, y.end));
  return {
    kind: "coordinate" as const,
    source,
    ...(typeof xValue === "number" && typeof yValue === "number"
      ? {}
      : { operandValueId: inlineCollectionCoordinateValueId(statementId, start) })
  };
};

export const geometryArrayCoordinateAnchor = (
  target: { source: string; operandValueId?: StatementIdentity },
  instancePath: readonly string[] = []
): PointAnchor | null => {
  if (target.operandValueId) return {
    mode: "geometryValue",
    occurrence: { sourceStatementId: target.operandValueId, instancePath: [...instancePath] }
  };
  const span = { start: 0, end: target.source.length };
  const x = coordinateComponent(target.source, span, "x");
  const y = coordinateComponent(target.source, span, "y");
  if (!x || !y) return null;
  const xValue = makeAuthoredNumericExpression(target.source.slice(x.start, x.end));
  const yValue = makeAuthoredNumericExpression(target.source.slice(y.start, y.end));
  return typeof xValue === "number" && typeof yValue === "number"
    ? { mode: "coordinate", x: xValue, y: yValue }
    : null;
};
