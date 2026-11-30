import type {
  CadElement,
  ComputedBezierSegment,
  ComputedJoinedPath,
  ComputedOffsetLineSegment,
  ComputedPoint
} from "../types/geometry";
import { dependencyError, geometryError } from "./evaluationContext";
import type { ElementEvaluationContext } from "./elementEvaluatorTypes";
import { approximateBezierSegmentLength } from "./evaluateGeometryPrimitives";
import { offsetLineEndpointMeasurements } from "./lineMeasurements";
import { resolveLineGeometryInputs } from "./lineGeometryInput";
import { materializeGeometryValue } from "./materializedEvaluator";
import { isLineLikeGeometry, type LineLikeGeometry } from "./linePaths";
import { EPSILON } from "./offsetPathMath";
import { reverseLineLikeGeometry } from "./reversePathGeometry";

const endpointDistance = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y);

const endpointsForGeometry = (geometry: LineLikeGeometry): { start: ComputedPoint; end: ComputedPoint } | null => {
  if (geometry.kind === "bezierCurve") {
    const first = geometry.segments[0];
    const last = geometry.segments.at(-1);
    return first && last ? { start: first.start, end: last.end } : null;
  }
  return geometry.start && geometry.end ? { start: geometry.start, end: geometry.end } : null;
};

const segmentsForGeometry = (geometry: LineLikeGeometry): ComputedOffsetLineSegment[] => {
  if (geometry.kind === "line") {
    return [{ kind: "line", start: geometry.start, end: geometry.end, length: geometry.length }];
  }
  if (geometry.kind === "arcLine") {
    return [{
      kind: "arc",
      center: geometry.center,
      start: geometry.start,
      end: geometry.end,
      radius: geometry.radius,
      startAngleDeg: geometry.startAngleDeg,
      sweepAngleDeg: geometry.sweepAngleDeg,
      length: geometry.length
    }];
  }
  if (geometry.kind === "bezierCurve") {
    return geometry.segments.map((segment: ComputedBezierSegment) => ({
      kind: "bezier",
      start: segment.start,
      control1: segment.control1,
      control2: segment.control2,
      end: segment.end,
      length: approximateBezierSegmentLength(segment)
    }));
  }
  return geometry.segments.map((segment) => ({ ...segment }));
};

export const evaluateJoinedPathElement = (element: CadElement, context: ElementEvaluationContext) => {
  if (element.type !== "joinedPath") return false;
  const { computedGeometry, elementsById, errors, disabledByGroupId } = context;
  const inputs = resolveLineGeometryInputs(context, "pathIds", element.pathIds);
  if (inputs.length === 0) {
    errors.push(geometryError(element, `${element.name} の paths は空にできません。少なくとも1つの path を指定してください。`));
    return true;
  }

  const orientedSources: LineLikeGeometry[] = [];
  for (const [index, { elementId: pathId, geometry }] of inputs.entries()) {
    const source = geometry && ("elementId" in geometry ? geometry : materializeGeometryValue(element, geometry));
    const pathName = pathId ? elementsById.get(pathId)?.name ?? pathId : `paths[${index}]`;
    if (!source || !isLineLikeGeometry(source)) {
      errors.push(pathId
        ? dependencyError(element, pathId, elementsById, disabledByGroupId, errors)
        : geometryError(element, `${element.name} の ${pathName} の geometry を評価できません。`));
      return true;
    }
    const endpoints = endpointsForGeometry(source);
    if (!endpoints) {
      errors.push(geometryError(element, `${element.name} の path「${pathName}」には有効な始点または終点がありません。`));
      return true;
    }
    if (orientedSources.length === 0) {
      orientedSources.push(source);
      continue;
    }
    const currentEnd = endpointsForGeometry(orientedSources.at(-1)!)?.end;
    if (!currentEnd) return true;
    if (endpointDistance(endpoints.start, currentEnd) <= EPSILON) {
      orientedSources.push(source);
    } else if (endpointDistance(endpoints.end, currentEnd) <= EPSILON) {
      orientedSources.push(reverseLineLikeGeometry(source));
    } else {
      errors.push(geometryError(
        element,
        `${element.name} の path「${pathName}」は現在の chain end に接続していません。path の順序または向きを確認してください。`
      ));
      return true;
    }
  }

  const first = orientedSources[0]!;
  const last = orientedSources.at(-1)!;
  const firstEndpoints = endpointsForGeometry(first)!;
  const lastEndpoints = endpointsForGeometry(last)!;
  if (element.closed && endpointDistance(lastEndpoints.end, firstEndpoints.start) > EPSILON) {
    errors.push(geometryError(
      element,
      `${element.name} は closed: true ですが、最後の path.end が最初の path.start に接続していません。閉じるための線分は自動生成されません。`
    ));
    return true;
  }

  const segments = orientedSources.flatMap(segmentsForGeometry);
  const measurements = offsetLineEndpointMeasurements(segments);
  const geometry: ComputedJoinedPath = {
    kind: "joinedPath",
    elementId: element.id,
    name: element.name,
    pathIds: inputs.flatMap(input => input.elementId === undefined ? [] : [input.elementId]),
    segments,
    closed: element.closed,
    length: segments.reduce((total, segment) => total + segment.length, 0),
    ...measurements,
    // The endpoint coordinates are source-owned. No snapping is performed.
    start: firstEndpoints.start,
    end: lastEndpoints.end
  };
  computedGeometry.set(element.id, geometry);
  return true;
};
