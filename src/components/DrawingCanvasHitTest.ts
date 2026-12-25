import type { SourceSegment } from "../geometry/offsetPathTypes";
import type { LabelTextReceipt } from "../geometry/labelFontPresentation";
import type {
  ComputedArcLine,
  ComputedBezierCurve,
  ComputedJoinedPath,
  ComputedLine,
  ComputedOffsetLine,
  ComputedPolyline,
  ComputedPoint,
  ElementId,
  TextAnchorPosition
} from "../types/geometry";
import type { NumericMeasurementKey } from "../geometry/numericExpressions";
import { resolveLogicalTextLayout, rotatedTextBlockOffsets, rotateTextLayoutOffset, textAnchorInBlock } from "../geometry/textLayout";
import {
  compareCanvasAuxiliaryHitOrder,
  type CanvasIdentityKind
} from "./canvasDrawOrder";

export type ScreenPoint = {
  x: number;
  y: number;
};

/** Shared screen-space label placement for ordinary and transient names. */
export const canvasIdentityLabelPosition = (anchor: ScreenPoint) => ({x:anchor.x + 8,y:anchor.y - 8});

export const POINT_HIT_RADIUS_PX = 8;
const LINE_HIT_DISTANCE_PX = 6;
const LINE_ENDPOINT_MEASUREMENT_RADIUS_PX = 12;
const CURVE_HIT_STEPS = 32;
const ARC_HIT_STEPS = 32;

type BezierLikeSegment = {
  start: ScreenPoint;
  control1: ScreenPoint;
  control2: ScreenPoint;
  end: ScreenPoint;
};

const squaredDistance = (a: ScreenPoint, b: ScreenPoint) => {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
};

const distanceToLineSegment = (point: ScreenPoint, start: ScreenPoint, end: ScreenPoint) => {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return Math.sqrt(squaredDistance(point, start));

  const t = Math.min(
    Math.max(((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared, 0),
    1
  );
  const projection = {
    x: start.x + t * dx,
    y: start.y + t * dy
  };
  return Math.sqrt(squaredDistance(point, projection));
};

const cubicPointAt = (segment: BezierLikeSegment, t: number): ScreenPoint => {
  const inverse = 1 - t;
  const a = inverse * inverse * inverse;
  const b = 3 * inverse * inverse * t;
  const c = 3 * inverse * t * t;
  const d = t * t * t;

  return {
    x:
      a * segment.start.x +
      b * segment.control1.x +
      c * segment.control2.x +
      d * segment.end.x,
    y:
      a * segment.start.y +
      b * segment.control1.y +
      c * segment.control2.y +
      d * segment.end.y
  };
};

export const sampleBezierCurveScreenPoints = (
  curve: ComputedBezierCurve,
  worldToScreen: (point: ScreenPoint) => ScreenPoint
) =>
  curve.segments.flatMap((segment) =>
    Array.from({ length: CURVE_HIT_STEPS + 1 }, (_, index) =>
      worldToScreen(cubicPointAt(segment, index / CURVE_HIT_STEPS))
    )
  );

const degreesToRadians = (degrees: number) => (degrees * Math.PI) / 180;

export const sampleArcLineScreenPoints = (
  arc: ComputedArcLine,
  worldToScreen: (point: ScreenPoint) => ScreenPoint
) => {
  const radius = arc.radius > 0 ? arc.radius : 0;
  const stepCount = Math.max(1, Math.ceil((Math.abs(arc.sweepAngleDeg) / 360) * ARC_HIT_STEPS));
  return Array.from({ length: stepCount + 1 }, (_, index) => {
    const angleDeg = arc.startAngleDeg + (arc.sweepAngleDeg * index) / stepCount;
    const angleRad = degreesToRadians(angleDeg);
    return worldToScreen({
      x: arc.center.x + Math.cos(angleRad) * radius,
      y: arc.center.y + Math.sin(angleRad) * radius
    });
  });
};

export const samplePathSegmentScreenPoints = (
  segment: SourceSegment,
  worldToScreen: (point: ScreenPoint) => ScreenPoint
) => {
  if (segment.kind === "line") {
    return [worldToScreen(segment.start), worldToScreen(segment.end)];
  }
  if (segment.kind === "bezier") {
    return Array.from({ length: CURVE_HIT_STEPS + 1 }, (_, index) =>
      worldToScreen(cubicPointAt(segment, index / CURVE_HIT_STEPS))
    );
  }
  const stepCount = Math.max(1, Math.ceil((Math.abs(segment.sweepAngleDeg) / 360) * ARC_HIT_STEPS));
  return Array.from({ length: stepCount + 1 }, (_, index) => {
    const angleDeg = segment.startAngleDeg + (segment.sweepAngleDeg * index) / stepCount;
    const angleRad = degreesToRadians(angleDeg);
    return worldToScreen({
      x: segment.center.x + Math.cos(angleRad) * segment.radius,
      y: segment.center.y + Math.sin(angleRad) * segment.radius
    });
  });
};

export const sampleOffsetLineScreenPoints = (
  line: ComputedOffsetLine | ComputedJoinedPath,
  worldToScreen: (point: ScreenPoint) => ScreenPoint
) => line.segments.flatMap(segment => samplePathSegmentScreenPoints(segment, worldToScreen));

export const samplePolylineScreenPoints = (
  polyline: ComputedPolyline,
  worldToScreen: (point: ScreenPoint) => ScreenPoint
) => polyline.segments.flatMap((segment, index) => {
  const start = worldToScreen(segment.start);
  const end = worldToScreen(segment.end);
  return index === 0 ? [start, end] : [end];
});

const distanceToPolyline = (point: ScreenPoint, points: readonly ScreenPoint[]) => {
  let distance = Number.POSITIVE_INFINITY;
  for (let index = 0; index < points.length - 1; index += 1) {
    distance = Math.min(distance, distanceToLineSegment(point, points[index], points[index + 1]));
  }
  return distance;
};

const safeScreenPoint = (point: ScreenPoint | undefined): ScreenPoint =>
  point && Number.isFinite(point.x) && Number.isFinite(point.y)
    ? point
    : { x: 0, y: 0 };

/** Returns the midpoint by cumulative screen-space length, not array index. */
export const screenSpaceCumulativeLengthMidpoint = (
  points: readonly ScreenPoint[],
  fallback: ScreenPoint = { x: 0, y: 0 }
): ScreenPoint => {
  const safePoints = points.map(safeScreenPoint);
  if (safePoints.length === 0) return safeScreenPoint(fallback);
  if (safePoints.length === 1) return safePoints[0];

  let totalLength = 0;
  for (let index = 1; index < safePoints.length; index += 1) {
    totalLength += Math.hypot(
      safePoints[index]!.x - safePoints[index - 1]!.x,
      safePoints[index]!.y - safePoints[index - 1]!.y
    );
  }
  if (!(totalLength > 0) || !Number.isFinite(totalLength)) {
    return safePoints[Math.floor(safePoints.length / 2)]!;
  }

  const midpointDistance = totalLength / 2;
  let traversed = 0;
  for (let index = 1; index < safePoints.length; index += 1) {
    const start = safePoints[index - 1]!;
    const end = safePoints[index]!;
    const segmentLength = Math.hypot(end.x - start.x, end.y - start.y);
    if (!(segmentLength > 0)) continue;
    if (traversed + segmentLength >= midpointDistance) {
      const ratio = (midpointDistance - traversed) / segmentLength;
      return {
        x: start.x + (end.x - start.x) * ratio,
        y: start.y + (end.y - start.y) * ratio
      };
    }
    traversed += segmentLength;
  }
  return safePoints.at(-1)!;
};

export type ScreenTextHitBounds = {
  left: number;
  top: number;
  width: number;
  height: number;
};

/** The shared approximate bounds used by both text hit testing and identity labels. */
export const textHitBounds = (
  item: { text: string; screen: ScreenPoint; fontSizePx: number; labelReceipt?: LabelTextReceipt; anchorPosition?: TextAnchorPosition }
): ScreenTextHitBounds => {
  const screen = safeScreenPoint(item.screen);
  const fontSizePx = Number.isFinite(item.fontSizePx) && item.fontSizePx > 0 ? item.fontSizePx : 0;
  const layout = resolveLogicalTextLayout(item.text, fontSizePx, item.labelReceipt);
  const anchor = textAnchorInBlock(layout, item.anchorPosition);
  return {
    left: screen.x - anchor.x,
    top: screen.y + anchor.y,
    width: layout.width,
    height: layout.height
  };
};

export const textHitCorners = (
  item: { text: string; screen: ScreenPoint; fontSizePx: number; labelReceipt?: LabelTextReceipt; angleDeg?: number; anchorPosition?: TextAnchorPosition }
): readonly ScreenPoint[] => {
  const { left, top, width, height } = textHitBounds({ ...item, anchorPosition: undefined });
  return rotatedTextBlockOffsets({ width, height }, item.angleDeg ?? 0, item.anchorPosition).map(
    (point) => ({ x: left + point.x, y: top - point.y })
  );
};

export const averageScreenPoints = (points: readonly ScreenPoint[]): ScreenPoint => {
  const safePoints = points.map(safeScreenPoint);
  if (safePoints.length === 0) return { x: 0, y: 0 };
  return {
    x: safePoints.reduce((sum, point) => sum + point.x, 0) / safePoints.length,
    y: safePoints.reduce((sum, point) => sum + point.y, 0) / safePoints.length
  };
};

export type CanvasGeometryHitCandidate = {
  elementId: ElementId;
  kind: CanvasIdentityKind;
  name: string;
};

type CanvasGeometryHitTestInput = {
  screen: ScreenPoint;
  lines: Array<{ line: ComputedLine; start: ScreenPoint; end: ScreenPoint }>;
  arcs?: Array<{ arc: ComputedArcLine; points: ScreenPoint[] }>;
  curves?: Array<{ curve: ComputedBezierCurve; points: ScreenPoint[] }>;
  offsetLines?: Array<{ line: ComputedOffsetLine; points: ScreenPoint[] }>;
  joinedPaths?: Array<{ line: ComputedJoinedPath; points: ScreenPoint[] }>;
  polylines?: Array<{ polyline: ComputedPolyline; points: ScreenPoint[] }>;
  images?: Array<{ image: { elementId: ElementId; name?: string }; corners: ScreenPoint[] }>;
  texts?: Array<{ text: { elementId: ElementId; name?: string; text: string; angleDeg?: number; anchorPosition?: TextAnchorPosition }; screen: ScreenPoint; fontSizePx: number; labelReceipt?: LabelTextReceipt }>;
  points: Array<{ point: ComputedPoint; screen: ScreenPoint }>;
  isFilledInterior?: (elementId: ElementId, screen: ScreenPoint) => boolean;
  /** Optional fill-only hits appended after existing hit kinds, ordered by actual paint. */
  paintedFillHitRank?: (elementId: ElementId, screen: ScreenPoint) => number | undefined;
  paintRank?: ReadonlyMap<ElementId, number>;
  mirrorPreviewLines?: readonly { elementId: ElementId; name: string; paths: ScreenPoint[][] }[];
};

export const hitTestCanvasGeometryAll = ({
  screen,
  lines,
  arcs = [],
  curves = [],
  offsetLines = [],
  joinedPaths = [],
  polylines = [],
  images = [],
  texts = [],
  points,
  isFilledInterior,
  paintedFillHitRank,
  paintRank,
  mirrorPreviewLines = []
}: CanvasGeometryHitTestInput): CanvasGeometryHitCandidate[] => {
  const candidates: Array<CanvasGeometryHitCandidate & { arrayIndex: number }> = [];
  const fillOnly: Array<CanvasGeometryHitCandidate & { rank: number }> = [];
  const ordinary = (kind: CanvasIdentityKind) => kind !== "point" && kind !== "image";
  const add = (candidate: CanvasGeometryHitCandidate, arrayIndex: number) => {
    if (paintRank && ordinary(candidate.kind) && !paintRank.has(candidate.elementId)) return;
    candidates.push({ ...candidate, arrayIndex });
  };
  const addSegmented = (candidate: CanvasGeometryHitCandidate, index: number, path: readonly ScreenPoint[]) => {
    if (distanceToPolyline(screen, path) <= LINE_HIT_DISTANCE_PX || isFilledInterior?.(candidate.elementId, screen)) {
      add(candidate, index);
    } else {
      const rank = paintedFillHitRank?.(candidate.elementId, screen);
      if (rank !== undefined) fillOnly.push({ ...candidate, rank });
    }
  };

  for (let index = 0; index < points.length; index += 1) {
    const item = points[index]!;
    if (squaredDistance(screen, item.screen) <= POINT_HIT_RADIUS_PX * POINT_HIT_RADIUS_PX) {
      add({ elementId: item.point.elementId, kind: "point", name: item.point.name }, index);
    }
  }
  for (let index = 0; index < texts.length; index += 1) {
    const item = texts[index]!;
    if (pointInTextBounds(screen, item)) {
      add({ elementId: item.text.elementId, kind: "text", name: item.text.name ?? "" }, index);
    }
  }
  for (let index = 0; index < offsetLines.length; index += 1) {
    const item = offsetLines[index]!;
    addSegmented({ elementId: item.line.elementId, kind: "offsetLine", name: item.line.name }, index, item.points);
  }
  for (let index = 0; index < polylines.length; index += 1) {
    const item = polylines[index]!;
    addSegmented({ elementId: item.polyline.elementId, kind: "polyline", name: item.polyline.name }, index, item.points);
  }
  for (let index = 0; index < joinedPaths.length; index += 1) {
    const item = joinedPaths[index]!;
    addSegmented({ elementId: item.line.elementId, kind: "joinedPath", name: item.line.name }, index, item.points);
  }
  for (let index = 0; index < curves.length; index += 1) {
    const item = curves[index]!;
    if (distanceToPolyline(screen, item.points) <= LINE_HIT_DISTANCE_PX) {
      add({ elementId: item.curve.elementId, kind: "bezierCurve", name: item.curve.name }, index);
    }
  }
  for (let index = 0; index < arcs.length; index += 1) {
    const item = arcs[index]!;
    if (distanceToPolyline(screen, item.points) <= LINE_HIT_DISTANCE_PX) {
      add({ elementId: item.arc.elementId, kind: "arcLine", name: item.arc.name }, index);
    }
  }
  for (let index = 0; index < lines.length; index += 1) {
    const item = lines[index]!;
    if (distanceToLineSegment(screen, item.start, item.end) <= LINE_HIT_DISTANCE_PX) {
      add({ elementId: item.line.elementId, kind: "line", name: item.line.name }, index);
    }
  }
  for (let index = 0; index < images.length; index += 1) {
    const item = images[index]!;
    if (pointInPolygon(screen, item.corners)) {
      add({ elementId: item.image.elementId, kind: "image", name: item.image.name ?? "" }, index);
    }
  }
  for (const [index, preview] of mirrorPreviewLines.entries()) {
    if (preview.paths.some(path => distanceToPolyline(screen, path) <= LINE_HIT_DISTANCE_PX)) {
      add({ elementId: preview.elementId, kind: "line", name: preview.name }, index);
    }
  }
  candidates.sort((a, b) => paintRank && ordinary(a.kind) && ordinary(b.kind)
    ? paintRank.get(b.elementId)! - paintRank.get(a.elementId)!
    : compareCanvasAuxiliaryHitOrder(a, b));
  const seen = new Set<ElementId>();
  return [...candidates, ...fillOnly.sort((a, b) => b.rank - a.rank)].filter((candidate) => {
    if (seen.has(candidate.elementId)) return false;
    seen.add(candidate.elementId);
    return true;
  }).map((candidate) => {
    return { elementId: candidate.elementId, name: candidate.name, kind: candidate.kind };
  });
};

export const hitTestCanvasGeometry = ({
  screen,
  lines,
  arcs,
  curves,
  offsetLines,
  joinedPaths,
  polylines,
  images,
  texts,
  points
}: CanvasGeometryHitTestInput): ElementId | null => hitTestCanvasGeometryAll({
  screen,
  lines,
  arcs,
  curves,
  offsetLines,
  joinedPaths,
  polylines,
  images,
  texts,
  points
})[0]?.elementId ?? null;

const pointInTextBounds = (
  point: ScreenPoint,
  item: { text: { text: string; angleDeg?: number; anchorPosition?: TextAnchorPosition }; screen: ScreenPoint; fontSizePx: number; labelReceipt?: LabelTextReceipt }
) => {
  const bounds = textHitBounds({
    text: item.text.text,
    screen: item.screen,
    fontSizePx: item.fontSizePx, labelReceipt: item.labelReceipt
  });
  const local = rotateTextLayoutOffset(
    { x: point.x - bounds.left, y: bounds.top - point.y },
    -(item.text.angleDeg ?? 0)
  );
  const anchor = textAnchorInBlock(bounds, item.text.anchorPosition);
  const x = local.x + anchor.x;
  const y = local.y + anchor.y;
  const epsilon = item.text.angleDeg ? 1e-9 : 0;
  return x >= -epsilon && x <= bounds.width + epsilon &&
    y >= -bounds.height - epsilon && y <= epsilon;
};

const pointInPolygon = (point: ScreenPoint, polygon: ScreenPoint[]) => {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index, index += 1) {
    const currentPoint = polygon[index];
    const previousPoint = polygon[previous];
    const intersects =
      currentPoint.y > point.y !== previousPoint.y > point.y &&
      point.x <
        ((previousPoint.x - currentPoint.x) * (point.y - currentPoint.y)) /
          (previousPoint.y - currentPoint.y) +
          currentPoint.x;
    if (intersects) inside = !inside;
  }
  return inside;
};

export type LineMeasurementCandidate = {
  line: ComputedLine | ComputedArcLine | ComputedBezierCurve | ComputedOffsetLine | ComputedJoinedPath | ComputedPolyline;
  property: NumericMeasurementKey;
};

export const hitTestLineCandidates = ({
  screen,
  lines
}: {
  screen: ScreenPoint;
  lines: Array<{ line: ComputedLine | ComputedArcLine | ComputedBezierCurve | ComputedOffsetLine | ComputedJoinedPath | ComputedPolyline; start?: ScreenPoint; end?: ScreenPoint; points?: ScreenPoint[] }>;
}) => {
  const candidates: Array<ComputedLine | ComputedArcLine | ComputedBezierCurve | ComputedOffsetLine | ComputedJoinedPath | ComputedPolyline> = [];

  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const item = lines[index];
    if (item.line.kind === "line") {
      if (item.start && item.end && distanceToLineSegment(screen, item.start, item.end) <= LINE_HIT_DISTANCE_PX) {
        candidates.push(item.line);
      }
      continue;
    }
    if (item.points && distanceToPolyline(screen, item.points) <= LINE_HIT_DISTANCE_PX) {
      candidates.push(item.line);
    }
  }

  return candidates;
};

export const hitTestLineMeasurementCandidates = ({
  screen,
  lines
}: {
  screen: ScreenPoint;
  lines: Array<{ line: ComputedLine | ComputedArcLine | ComputedBezierCurve | ComputedOffsetLine | ComputedJoinedPath | ComputedPolyline; start?: ScreenPoint; end?: ScreenPoint; points?: ScreenPoint[] }>;
}): LineMeasurementCandidate[] => {
  const candidates: LineMeasurementCandidate[] = [];

  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const item = lines[index];
    if (item.line.kind === "bezierCurve" || item.line.kind === "offsetLine" || item.line.kind === "joinedPath" || item.line.kind === "polyline") {
      if (item.points && distanceToPolyline(screen, item.points) <= LINE_HIT_DISTANCE_PX) {
        candidates.push({ line: item.line, property: "length" });
      }
      continue;
    }
    if (item.line.kind === "arcLine") {
      if (item.points && distanceToPolyline(screen, item.points) <= LINE_HIT_DISTANCE_PX) {
        candidates.push({ line: item.line, property: "length" });
      }
      if (item.start) {
        const startDistance = Math.sqrt(squaredDistance(screen, item.start));
        if (startDistance <= LINE_ENDPOINT_MEASUREMENT_RADIUS_PX) {
          candidates.push({ line: item.line, property: "startAngleDeg" });
          continue;
        }
      }
      if (item.end) {
        const endDistance = Math.sqrt(squaredDistance(screen, item.end));
        if (endDistance <= LINE_ENDPOINT_MEASUREMENT_RADIUS_PX) {
          candidates.push({ line: item.line, property: "endAngleDeg" });
        }
      }
      continue;
    }
    if (!item.start || !item.end) continue;
    const startDistance = Math.sqrt(squaredDistance(screen, item.start));
    const endDistance = Math.sqrt(squaredDistance(screen, item.end));

    if (startDistance <= LINE_ENDPOINT_MEASUREMENT_RADIUS_PX) {
      candidates.push({ line: item.line, property: "startAngleDeg" });
      continue;
    }

    if (endDistance <= LINE_ENDPOINT_MEASUREMENT_RADIUS_PX) {
      candidates.push({ line: item.line, property: "endAngleDeg" });
      continue;
    }

    if (distanceToLineSegment(screen, item.start, item.end) <= LINE_HIT_DISTANCE_PX) {
      candidates.push({ line: item.line, property: "length" });
    }
  }

  return candidates;
};
