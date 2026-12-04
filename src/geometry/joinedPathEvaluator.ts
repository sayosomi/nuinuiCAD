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

type JoinedPathOrientationAttempt =
  | { orientedSources: LineLikeGeometry[] }
  | { failure: { kind: "continuity" | "closure"; message: string } };

const orientJoinedPathSources = (
  sources: readonly LineLikeGeometry[],
  pathNames: readonly string[],
  elementName: string,
  closed: boolean,
  reverseFirst: boolean
): JoinedPathOrientationAttempt => {
  const orientedSources: LineLikeGeometry[] = [];
  for (const [index, authoredSource] of sources.entries()) {
    const source = index === 0 && reverseFirst
      ? reverseLineLikeGeometry(authoredSource)
      : authoredSource;
    const endpoints = endpointsForGeometry(source);
    const currentEnd = orientedSources.length > 0
      ? endpointsForGeometry(orientedSources.at(-1)!)?.end
      : undefined;
    if (currentEnd && endpoints) {
      if (endpointDistance(endpoints.start, currentEnd) <= EPSILON) {
        orientedSources.push(source);
      } else if (endpointDistance(endpoints.end, currentEnd) <= EPSILON) {
        orientedSources.push(reverseLineLikeGeometry(source));
      } else {
        const pathName = pathNames[index] ?? `paths[${index}]`;
        return {
          failure: {
            kind: "continuity",
            message: `${elementName} の path「${pathName}」は現在の chain end に接続していません。path の順序または向きを確認してください。`
          }
        };
      }
    } else {
      orientedSources.push(source);
    }
  }

  const first = orientedSources[0];
  const last = orientedSources.at(-1);
  const firstEndpoints = first ? endpointsForGeometry(first) : null;
  const lastEndpoints = last ? endpointsForGeometry(last) : null;
  if (closed && firstEndpoints && lastEndpoints && endpointDistance(lastEndpoints.end, firstEndpoints.start) > EPSILON) {
    return {
      failure: {
        kind: "closure",
        message: `${elementName} は closed: true ですが、最後の path.end が最初の path.start に接続していません。閉じるための線分は自動生成されません。`
      }
    };
  }
  return { orientedSources };
};

export const evaluateJoinedPathElement = (element: CadElement, context: ElementEvaluationContext) => {
  if (element.type !== "joinedPath") return false;
  const { computedGeometry, elementsById, errors, disabledByGroupId } = context;
  const inputs = resolveLineGeometryInputs(context, "pathIds", element.pathIds);
  if (inputs.length === 0) {
    errors.push(geometryError(element, `${element.name} の paths は空にできません。少なくとも1つの path を指定してください。`));
    return true;
  }

  const sources: LineLikeGeometry[] = [];
  const pathNames: string[] = [];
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
    sources.push(source);
    pathNames.push(pathName);
  }

  const authoredAttempt = orientJoinedPathSources(sources, pathNames, element.name, element.closed, false);
  let orientedSources = "orientedSources" in authoredAttempt ? authoredAttempt.orientedSources : undefined;
  if (!orientedSources && sources.length >= 2) {
    const reversedFirstAttempt = orientJoinedPathSources(sources, pathNames, element.name, element.closed, true);
    if ("orientedSources" in reversedFirstAttempt) orientedSources = reversedFirstAttempt.orientedSources;
  }
  if (!orientedSources) {
    const failure = "failure" in authoredAttempt ? authoredAttempt.failure : undefined;
    errors.push(geometryError(element, failure?.message ?? `${element.name} の join geometry を構成できません。`));
    return true;
  }

  const first = orientedSources[0]!;
  const last = orientedSources.at(-1)!;
  const firstEndpoints = endpointsForGeometry(first)!;
  const lastEndpoints = endpointsForGeometry(last)!;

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
