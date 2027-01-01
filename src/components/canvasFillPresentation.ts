import type { EffectiveDrawingModifierResolution } from "@nuinuicad/nui-language";
import type { ComputedGeometryValueOffsetLineSegment } from "../geometry/evaluationTypes";
import type { SourceSegment } from "../geometry/offsetPathTypes";
import { sourceStart, sourceEnd } from "../geometry/offsetSourceSegments";
import { isSelfIntersectingClosedPath } from "../geometry/lineIntersections";
import { isFillEligibleClosedPath, type FillEligiblePathGeometry } from "../geometry/linePaths";
import { effectiveDrawingModifierResolutionsFromResult } from "../model/drawingModifierInspection";
import type { CanvasViewport } from "../state/cadUiStore";
import type {
  ComputedArcLine,
  DrawingModifierStrokeColor,
  ComputedGeometry,
  ElementId,
  EvaluationResult
} from "../types/geometry";
import { canvasThemeColorForRole, type CanvasTheme } from "./canvasTheme";
import { worldToScreen, type ViewportSize } from "./canvasViewport";

type CanvasCurvePath = Pick<Path2D, "moveTo" | "lineTo" | "arc" | "bezierCurveTo">;

type CanvasFillPaint = { color: DrawingModifierStrokeColor; opacity: number };
export type CanvasFillPresentation = { geometry: FillEligiblePathGeometry; paint: CanvasFillPaint };

/** Project the existing effective style once per evaluation, not per pointer or repaint. */
export const projectResolvedCanvasFills = (
  resolutions: ReadonlyMap<ElementId, EffectiveDrawingModifierResolution>,
  geometryFor: (id: ElementId) => ComputedGeometry | undefined
): ReadonlyMap<ElementId, CanvasFillPresentation> => {
  const fills = new Map<ElementId, CanvasFillPresentation>();
  for (const [elementId, resolution] of resolutions) {
    const color = resolution.fill.value;
    const opacity = resolution.fillOpacity.value ?? 1;
    if (!color || color.kind === "none" || !Number.isFinite(opacity) || opacity <= 0 || opacity > 1) continue;
    const geometry = geometryFor(elementId);
    if (!isFillEligibleClosedPath(geometry) || isSelfIntersectingClosedPath(geometry)) continue;
    fills.set(elementId, { geometry, paint: { color, opacity } });
  }
  return fills;
};

export const projectCanvasFills = (evaluation: EvaluationResult) => projectResolvedCanvasFills(
  effectiveDrawingModifierResolutionsFromResult(evaluation), id => evaluation.computedGeometry.get(id)
);

export const paintCanvasFill = (ctx: CanvasRenderingContext2D, paint: CanvasFillPaint, theme: CanvasTheme) => {
  ctx.save();
  try {
    ctx.fillStyle = paint.color.kind === "fixed" ? paint.color.hex : canvasThemeColorForRole(theme, paint.color.role);
    ctx.globalAlpha *= paint.opacity;
    ctx.fill("nonzero");
  } finally {
    ctx.restore();
  }
};

export const traceCanvasArc = (
  ctx: CanvasCurvePath,
  size: ViewportSize,
  viewport: CanvasViewport,
  arc: Pick<ComputedArcLine, "radius" | "startAngleDeg" | "sweepAngleDeg"> & { center: { x: number; y: number } }
) => {
  const center = worldToScreen(arc.center, size, viewport);
  ctx.arc(center.x, center.y, Math.max(arc.radius, 0) * viewport.zoom,
    -(arc.startAngleDeg * Math.PI) / 180,
    -((arc.startAngleDeg + arc.sweepAngleDeg) * Math.PI) / 180,
    arc.sweepAngleDeg >= 0);
};

export const traceCanvasSegments = (
  ctx: CanvasCurvePath,
  size: ViewportSize,
  viewport: CanvasViewport,
  segments: readonly (SourceSegment | ComputedGeometryValueOffsetLineSegment | {start:{x:number;y:number};control1:{x:number;y:number};control2:{x:number;y:number};end:{x:number;y:number}})[],
  preserveGaps=false
) => {
  let previous: {x:number;y:number}|undefined;
  for (const [index,segment] of segments.entries()) {
    if(index===0||preserveGaps){
      const worldStart="start" in segment ? segment.start : sourceStart(segment);
      if (!previous || Math.hypot(worldStart.x-previous.x,worldStart.y-previous.y)>1e-9) {
        const start = worldToScreen(worldStart, size, viewport);
        ctx.moveTo(start.x, start.y);
      }
    }
    if ("control1" in segment) {
      const control1 = worldToScreen(segment.control1, size, viewport);
      const control2 = worldToScreen(segment.control2, size, viewport);
      const end = worldToScreen(segment.end, size, viewport);
      ctx.bezierCurveTo(control1.x, control1.y, control2.x, control2.y, end.x, end.y);
    } else if (segment.kind === "arc") {
      traceCanvasArc(ctx, size, viewport, segment);
    } else {
      const end = worldToScreen(segment.end, size, viewport);
      ctx.lineTo(end.x, end.y);
    }
    if(preserveGaps)previous="end" in segment ? segment.end : sourceEnd(segment);
  }
};


/** Candidate frames may be evaluated separately from the displayed frame.
 * Compare the exact path traced by Canvas, not sampled points or fuzzy distances. */
export const sameCanvasFillPath = (
  painted: FillEligiblePathGeometry, candidate: ComputedGeometry
): boolean => {
  if ((candidate.kind !== "offsetLine" && candidate.kind !== "joinedPath" && candidate.kind !== "polyline") ||
      painted.kind !== candidate.kind || painted.elementId !== candidate.elementId || !candidate.closed ||
      painted.segments.length !== candidate.segments.length) return false;
  const samePoint = (a: { x: number; y: number }, b: { x: number; y: number }) => a.x === b.x && a.y === b.y;
  return painted.segments.every((segment, index) => {
    const other = candidate.segments[index]!;
    if (segment.kind !== other.kind || !samePoint(segment.start, other.start) || !samePoint(segment.end, other.end)) return false;
    if ("control1" in segment) return "control1" in other &&
      samePoint(segment.control1, other.control1) && samePoint(segment.control2, other.control2);
    if (segment.kind === "arc") return other.kind === "arc" && samePoint(segment.center, other.center) &&
      segment.radius === other.radius && segment.startAngleDeg === other.startAngleDeg && segment.sweepAngleDeg === other.sweepAngleDeg;
    return true;
  });
};

/** Interior hits use the exact Canvas curve path and fill rule, not sampled outlines.
 * The cached paths are in CSS pixels, independent of the visible context's DPR.
 */
export const canvasFillInteriorHitTest = (
  fills: ReadonlyMap<ElementId, CanvasFillPresentation>,
  size: ViewportSize,
  viewport: CanvasViewport,
  getContext: () => CanvasRenderingContext2D | null
) => {
  const paths = new Map<ElementId, Path2D>();
  return (elementId: ElementId, screen: { x: number; y: number }): boolean => {
    const fill = fills.get(elementId);
    if (!fill || typeof Path2D === "undefined") return false;
    const ctx = getContext();
    if (!ctx) return false;
    let path = paths.get(elementId);
    if (!path) {
      path = new Path2D();
      traceCanvasSegments(path, size, viewport, fill.geometry.segments,fill.geometry.kind==="offsetLine");
      paths.set(elementId, path);
    }
    ctx.save();
    try {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      return ctx.isPointInPath(path, screen.x, screen.y, "nonzero");
    } finally {
      ctx.restore();
    }
  };
};
