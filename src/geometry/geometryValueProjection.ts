import type { ComputedGeometry, ComputedGeometryValue } from "./evaluationTypes";

/** Canonical geometry value projection: no source drawable or editable slot identity. */
export const identityFreeGeometryValue = (
  geometry: ComputedGeometry | ComputedGeometryValue
): ComputedGeometryValue | undefined => {
  switch (geometry.kind) {
    case "point":
      return { kind: "point", x: geometry.x, y: geometry.y };
    case "line":
      return {
        kind: "line",
        start: { x: geometry.start.x, y: geometry.start.y },
        end: { x: geometry.end.x, y: geometry.end.y },
        length: geometry.length,
        startAngleDeg: geometry.startAngleDeg,
        endAngleDeg: geometry.endAngleDeg,
        startTangentAngleDeg: geometry.startTangentAngleDeg,
        endTangentAngleDeg: geometry.endTangentAngleDeg
      };
    case "arcLine":
      return {
        kind: "arcLine",
        center: { x: geometry.center.x, y: geometry.center.y },
        start: { x: geometry.start.x, y: geometry.start.y },
        end: { x: geometry.end.x, y: geometry.end.y },
        radius: geometry.radius,
        startAngleDeg: geometry.startAngleDeg,
        endAngleDeg: geometry.endAngleDeg,
        startTangentAngleDeg: geometry.startTangentAngleDeg,
        endTangentAngleDeg: geometry.endTangentAngleDeg,
        sweepAngleDeg: geometry.sweepAngleDeg,
        length: geometry.length
      };
    case "bezierCurve":
      return {
        kind: "bezierCurve",
        segments: geometry.segments.map((segment) => ({
          start: { x: segment.start.x, y: segment.start.y },
          control1: { x: segment.control1.x, y: segment.control1.y },
          control2: { x: segment.control2.x, y: segment.control2.y },
          end: { x: segment.end.x, y: segment.end.y }
        })),
        length: geometry.length
      };
    case "polyline":
      return {
        kind: "polyline",
        segments: geometry.segments.map((segment) => ({
          start: { x: segment.start.x, y: segment.start.y },
          end: { x: segment.end.x, y: segment.end.y },
          length: segment.length
        })),
        closed: geometry.closed,
        start: { x: geometry.start.x, y: geometry.start.y },
        end: { x: geometry.end.x, y: geometry.end.y },
        length: geometry.length,
        startTangentAngleDeg: geometry.startTangentAngleDeg,
        endTangentAngleDeg: geometry.endTangentAngleDeg
      };
    case "offsetLine":
    case "joinedPath":
      return {
        kind: geometry.kind,
        start: geometry.start ? { x: geometry.start.x, y: geometry.start.y } : null,
        end: geometry.end ? { x: geometry.end.x, y: geometry.end.y } : null,
        segments: geometry.segments.map((segment) => {
          if (segment.kind === "line") {
            return {
              kind: "line" as const,
              start: { x: segment.start.x, y: segment.start.y },
              end: { x: segment.end.x, y: segment.end.y },
              length: segment.length
            };
          }
          if (segment.kind === "bezier") {
            return {
              kind: "bezier" as const,
              start: { x: segment.start.x, y: segment.start.y },
              control1: { x: segment.control1.x, y: segment.control1.y },
              control2: { x: segment.control2.x, y: segment.control2.y },
              end: { x: segment.end.x, y: segment.end.y },
              length: segment.length
            };
          }
          return {
            kind: "arc" as const,
            center: { x: segment.center.x, y: segment.center.y },
            start: { x: segment.start.x, y: segment.start.y },
            end: { x: segment.end.x, y: segment.end.y },
            radius: segment.radius,
            startAngleDeg: segment.startAngleDeg,
            sweepAngleDeg: segment.sweepAngleDeg,
            length: segment.length
          };
        }),
        closed: geometry.closed,
        length: geometry.length,
        startTangentAngleDeg: geometry.startTangentAngleDeg,
        endTangentAngleDeg: geometry.endTangentAngleDeg
      };
    default:
      return undefined;
  }
};

