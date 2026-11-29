import { serializeElementStatementLogical } from "@nuinuicad/nui-language";
import type { DslSerializerRefs } from "@nuinuicad/nui-language";
import type {
  CadElement,
  ComputedGeometry,
  ComputedOffsetLineSegment,
  ElementId,
  PointAnchor
} from "../types/geometry";
import { directedSweepDegrees } from "../geometry/evaluateGeometryPrimitives";

export type GeometryPrimitive =
  | { kind: "point"; point: { x: number; y: number } }
  | { kind: "line"; start: { x: number; y: number }; end: { x: number; y: number } }
  | { kind: "arc"; center: { x: number; y: number }; radius: number; startAngleDeg: number; endAngleDeg: number; direction: "counterclockwise" | "clockwise" }
  | {
      kind: "bezier";
      start: { x: number; y: number };
      control1: { x: number; y: number };
      control2: { x: number; y: number };
      end: { x: number; y: number };
    };

export type GeometryPrimitiveFailure =
  | { code: "unsupported-geometry-kind"; geometryKind: ComputedGeometry["kind"] }
  | { code: "not-losslessly-representable"; geometryKind: ComputedGeometry["kind"]; detail?: string };

export type GeometryPrimitiveConversion =
  | { status: "ok"; primitives: GeometryPrimitive[] }
  | { status: "failed"; reason: GeometryPrimitiveFailure };

const EPSILON = 1e-7;

const coordinateAnchor = (point: { x: number; y: number }): PointAnchor => ({
  mode: "coordinate",
  x: point.x,
  y: point.y
});

const exactArc = (
  center: { x: number; y: number },
  radius: number,
  startAngleDeg: number,
  endAngleDeg: number,
  sweepAngleDeg: number
): GeometryPrimitive | null => {
  if (!Number.isFinite(radius) || radius <= 0 || !Number.isFinite(sweepAngleDeg) || Math.abs(sweepAngleDeg) <= EPSILON) return null;
  const direction = sweepAngleDeg < 0 ? "clockwise" : "counterclockwise";
  if (Math.abs(directedSweepDegrees(startAngleDeg, endAngleDeg, direction) - sweepAngleDeg) > EPSILON) return null;
  return { kind: "arc", center, radius, startAngleDeg, endAngleDeg, direction };
};

const bezierPrimitive = (segment: {
  start: { x: number; y: number };
  control1: { x: number; y: number };
  control2: { x: number; y: number };
  end: { x: number; y: number };
}): GeometryPrimitive => ({ kind: "bezier", ...segment });

const notLosslesslyRepresentable = (
  geometryKind: ComputedGeometry["kind"],
  detail: string
): GeometryPrimitiveConversion => ({
  status: "failed",
  reason: { code: "not-losslessly-representable", geometryKind, detail }
});

const primitiveForOffsetSegment = (segment: ComputedOffsetLineSegment): GeometryPrimitive | null => {
  if (segment.kind === "line") return { kind: "line", start: segment.start, end: segment.end };
  if (segment.kind === "bezier") return bezierPrimitive(segment);
  return exactArc(
    segment.center,
    segment.radius,
    segment.startAngleDeg,
    segment.startAngleDeg + segment.sweepAngleDeg,
    segment.sweepAngleDeg
  );
};

export const primitivesForGeometry = (geometry: ComputedGeometry): GeometryPrimitiveConversion => {
  switch (geometry.kind) {
    case "point":
      return { status: "ok", primitives: [{ kind: "point", point: { x: geometry.x, y: geometry.y } }] };
    case "line":
      return { status: "ok", primitives: [{ kind: "line", start: geometry.start, end: geometry.end }] };
    case "arcLine": {
      const primitive = exactArc(
        geometry.center,
        geometry.radius,
        geometry.startAngleDeg,
        geometry.endAngleDeg,
        geometry.sweepAngleDeg
      );
      return primitive
        ? { status: "ok", primitives: [primitive] }
        : notLosslesslyRepresentable("arcLine", "directed arc cannot be represented exactly");
    }
    case "bezierCurve": {
      const primitives = geometry.segments.map(bezierPrimitive);
      return primitives.length > 0
        ? { status: "ok", primitives }
        : notLosslesslyRepresentable("bezierCurve", "curve has no representable segments");
    }
    case "offsetLine": {
      if (geometry.closed) {
        return notLosslesslyRepresentable("offsetLine", "closed offset cannot be represented exactly");
      }
      const primitives: GeometryPrimitive[] = [];
      for (const segment of geometry.segments) {
        const primitive = primitiveForOffsetSegment(segment);
        if (!primitive) {
          return notLosslesslyRepresentable("offsetLine", "offset arc segment cannot be represented exactly");
        }
        primitives.push(primitive);
      }
      return primitives.length > 0
        ? { status: "ok", primitives }
        : notLosslesslyRepresentable("offsetLine", "offset has no representable segments");
    }
    case "polyline": {
      const primitives = geometry.segments.map((segment) => ({ kind: "line" as const, start: segment.start, end: segment.end }));
      return primitives.length > 0
        ? { status: "ok", primitives }
        : notLosslesslyRepresentable("polyline", "polyline has no representable segments");
    }
    case "joinedPath": {
      if (geometry.closed) {
        return notLosslesslyRepresentable("joinedPath", "closed joined path is outside the v1 primitive conversion boundary");
      }
      const primitives: GeometryPrimitive[] = [];
      for (const segment of geometry.segments) {
        const primitive = primitiveForOffsetSegment(segment);
        if (!primitive) {
          return notLosslesslyRepresentable("joinedPath", "joined arc segment cannot be represented exactly");
        }
        primitives.push(primitive);
      }
      return primitives.length > 0
        ? { status: "ok", primitives }
        : notLosslesslyRepresentable("joinedPath", "joined path has no representable segments");
    }
    case "image":
    case "text":
      return {
        status: "failed",
        reason: { code: "unsupported-geometry-kind", geometryKind: geometry.kind }
      };
  }
};

const angleForVector = (dx: number, dy: number) => Math.atan2(dy, dx) * 180 / Math.PI;

export const primitiveToElement = (
  primitive: GeometryPrimitive,
  id: ElementId,
  name = ""
): CadElement => {
  const common = { id, name, activity: "visible" as const };
  if (primitive.kind === "point") return { ...common, type: "freePoint", x: primitive.point.x, y: primitive.point.y };
  if (primitive.kind === "line") return {
    ...common,
    type: "line",
    startPoint: coordinateAnchor(primitive.start),
    endPoint: coordinateAnchor(primitive.end)
  };
  if (primitive.kind === "arc") return {
    ...common,
    type: "arcLine",
    centerPoint: coordinateAnchor(primitive.center),
    radius: primitive.radius,
    startAngleDeg: primitive.startAngleDeg,
    endAngleDeg: primitive.endAngleDeg,
    direction: primitive.direction
  };
  const startLength = Math.hypot(primitive.control1.x - primitive.start.x, primitive.control1.y - primitive.start.y);
  const endLength = Math.hypot(primitive.end.x - primitive.control2.x, primitive.end.y - primitive.control2.y);
  return {
    ...common,
    type: "bezierCurve",
    startPoint: coordinateAnchor(primitive.start),
    startHandleAngleDeg: startLength > EPSILON ? angleForVector(primitive.control1.x - primitive.start.x, primitive.control1.y - primitive.start.y) : 0,
    startHandleLength: startLength,
    intermediatePoints: [],
    endPoint: coordinateAnchor(primitive.end),
    endHandleAngleDeg: endLength > EPSILON ? angleForVector(primitive.end.x - primitive.control2.x, primitive.end.y - primitive.control2.y) : 0,
    endHandleLength: endLength
  };
};

export const coordinateRefs: DslSerializerRefs = {
  token: (id) => id,
  anchor: (value) => value?.mode === "coordinate" ? `(${String(value.x)}, ${String(value.y)})` : "none",
  endpoint: () => "none",
  numeric: (value) => typeof value === "number" && Object.is(value, -0) ? "0" : String(value),
  name: (element) => element.name.trim(),
  geometryInputSource: () => undefined,
  includeRecordIds: false
};

export const serializedPrimitiveLines = (element: CadElement, indent: string): string[] => {
  const statement = serializeElementStatementLogical(element, coordinateRefs);
  return [`${indent}${statement}`];
};
