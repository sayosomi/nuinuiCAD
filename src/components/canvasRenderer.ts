import { resolveTextBackgroundPaint } from "../model/textBackgroundPaint";
import type { CanvasErrorShape } from "../model/canvasOccurrencePresentation";
import type { CanvasViewport } from "../state/cadUiStore";
import type {
  ComputedArcLine,
  ComputedBezierCurve,
  ComputedJoinedPath,
  ComputedLine,
  ComputedOffsetLine,
  ComputedPolyline,
  ComputedPoint,
  DrawingModifierStroke,
  ElementId
} from "../types/geometry";
import type { MirrorCopyPreview } from "../geometry/evaluationTypes";
import { mirrorCopyPreviewFill, mirrorCopyPreviewHasStroke, visibleMirrorCopyPreviewGroups } from "../geometry/mirrorCopyPreviewPresentation";
import {
  canvasThemeColorForRole,
  LEGACY_CANVAS_THEME,
  type CanvasTheme
} from "./canvasTheme";
import type { CanvasOverlayImage, CanvasOverlayText } from "./DrawingCanvasTypes";
import { paintCanvasFill, traceCanvasArc, traceCanvasSegments, type CanvasFillPresentation } from "./canvasFillPresentation";
import type { CanvasPaintOrder } from "./canvasDrawOrder";
import { resolveLogicalTextLayout, textAnchorInBlock, textBackgroundBounds, TEXT_LAYOUT_ASCENT_EM, TEXT_LAYOUT_LINE_HEIGHT_EM } from "../geometry/textLayout";
import type { EffectiveDrawingModifierResolution } from "@nuinuicad/nui-language";
import {
  DEFAULT_CANVAS_GRID_SETTINGS,
  normalizeCanvasGridSettings,
  type CanvasGridSettings
} from "./canvasGrid";
import { imageAssetForSource } from "./imageAssetCache";
import { paintCanvasImageProjection } from "./canvasImagePaint";
import type { ViewportSize } from "./canvasViewport";
import {
  visibleGridStep,
  visibleWorldBounds,
  worldToScreen
} from "./canvasViewport";

const MIN_GRID_SPACING_PX = 8;
const AXIS_GRID_LINE_DASH = [6, 4];

const drawGrid = (
  ctx: CanvasRenderingContext2D,
  size: ViewportSize,
  viewport: CanvasViewport,
  canvasTheme: CanvasTheme,
  canvasGridSettings: CanvasGridSettings
) => {
  ctx.setLineDash([]);
  ctx.clearRect(0, 0, size.width, size.height);
  ctx.fillStyle = canvasTheme.background;
  ctx.fillRect(0, 0, size.width, size.height);

  const normalizedSettings = normalizeCanvasGridSettings(canvasGridSettings);
  if (!normalizedSettings.enabled) return;

  const step = visibleGridStep(viewport.zoom, {
    gridStep: normalizedSettings.spacingMm,
    majorGridMultiplier: normalizedSettings.majorEvery,
    minGridSpacingPx: MIN_GRID_SPACING_PX
  });
  const majorStep = step * normalizedSettings.majorEvery;
  const bounds = visibleWorldBounds(size, viewport);
  const startX = Math.floor(bounds.minX / step) * step;
  const endX = Math.ceil(bounds.maxX / step) * step;
  const startY = Math.floor(bounds.minY / step) * step;
  const endY = Math.ceil(bounds.maxY / step) * step;

  for (let x = startX; x <= endX; x += step) {
    const screenX = worldToScreen({ x, y: 0 }, size, viewport).x;
    const isAxis = Math.abs(x) < Number.EPSILON;
    const isMajor = Math.abs(x % majorStep) < Number.EPSILON;
    ctx.beginPath();
    ctx.moveTo(screenX, 0);
    ctx.lineTo(screenX, size.height);
    ctx.strokeStyle = isAxis ? canvasTheme.axis : isMajor ? canvasTheme.majorGrid : canvasTheme.minorGrid;
    ctx.lineWidth = isAxis ? 1 : isMajor ? 1 : 0.5;
    if (isAxis) ctx.setLineDash(AXIS_GRID_LINE_DASH);
    ctx.stroke();
    if (isAxis) ctx.setLineDash([]);
  }

  for (let y = startY; y <= endY; y += step) {
    const screenY = worldToScreen({ x: 0, y }, size, viewport).y;
    const isAxis = Math.abs(y) < Number.EPSILON;
    const isMajor = Math.abs(y % majorStep) < Number.EPSILON;
    ctx.beginPath();
    ctx.moveTo(0, screenY);
    ctx.lineTo(size.width, screenY);
    ctx.strokeStyle = isAxis ? canvasTheme.axis : isMajor ? canvasTheme.majorGrid : canvasTheme.minorGrid;
    ctx.lineWidth = isAxis ? 1 : isMajor ? 1 : 0.5;
    if (isAxis) ctx.setLineDash(AXIS_GRID_LINE_DASH);
    ctx.stroke();
    if (isAxis) ctx.setLineDash([]);
  }
};

type RenderCanvasGeometryArgs = {
  ctx: CanvasRenderingContext2D;
  size: ViewportSize;
  viewport: CanvasViewport;
  lines: Array<Pick<ComputedLine,"elementId"> & {start:{x:number;y:number};end:{x:number;y:number}}>;
  arcs: ComputedArcLine[];
  curves: Array<Pick<ComputedBezierCurve,"elementId"> & {segments:readonly {start:{x:number;y:number};control1:{x:number;y:number};control2:{x:number;y:number};end:{x:number;y:number}}[]}>;
  offsetLines: ComputedOffsetLine[];
  joinedPaths?: (ComputedJoinedPath & {preserveGaps?: boolean})[];
  polylines?: ComputedPolyline[];
  mirrorCopyPreviews?: ReadonlyMap<ElementId, MirrorCopyPreview>;
  images?: CanvasOverlayImage[];
  points: ComputedPoint[];
  drawingOrder: CanvasPaintOrder;
  texts?: readonly CanvasOverlayText[];
  fontFamily?: string;
  visibleElementIds: Set<ElementId>;
  selectedElementIdSet: Set<ElementId>;
  selectedElementId: ElementId | null;
  effectiveDrawingModifierStrokes?: ReadonlyMap<ElementId, DrawingModifierStroke>;
  effectiveDrawingModifierResolutions?: ReadonlyMap<ElementId, EffectiveDrawingModifierResolution>;
  canvasFills?: ReadonlyMap<ElementId, CanvasFillPresentation>;
  showCanvasFills?: boolean;
  canvasTheme?: CanvasTheme;
  canvasGridSettings?: CanvasGridSettings;
  showCanvasPoints: boolean;
  retainedErrorGeometry?: readonly CanvasErrorShape[];
  showCanvasGeometryNames?: boolean;
  showCanvasPointNames?: boolean;
  isPointPickActive: boolean;
  isNumericReferencePickActive: boolean;
  isLinePickActive: boolean;
  onImageAssetSettled?: () => void;
};

const strokeStyleForGeometry = ({
  isPointPickActive,
  isNumericReferencePickActive,
  isLinePickActive,
  defaultColor,
  canvasTheme
}: {
  isPointPickActive: boolean;
  isNumericReferencePickActive: boolean;
  isLinePickActive: boolean;
  defaultColor: string;
  canvasTheme: CanvasTheme;
}) =>
  isPointPickActive
    ? canvasTheme.pickCandidate
    : isNumericReferencePickActive || isLinePickActive
      ? canvasTheme.pickCandidate
      : defaultColor;

const DEFAULT_GEOMETRY_LINE_WIDTH = 1;
const EMPHASIZED_GEOMETRY_LINE_WIDTH = 1.2;

const canvasPaintColor = (color: DrawingModifierStroke["color"], canvasTheme: CanvasTheme) =>
  color.kind === "fixed" ? color.hex : canvasThemeColorForRole(canvasTheme, color.role);

const drawingModifierColor = (stroke: DrawingModifierStroke, canvasTheme: CanvasTheme) =>
  canvasPaintColor(stroke.color, canvasTheme);

const drawingModifierDash = (style: DrawingModifierStroke["style"], effectiveLineWidth: number) => {
  if (style === "solid") return [];
  if (style === "dashed") return [6, 4];
  // The two round caps occupy one stroke width of each CSS-pixel gap.
  return [1, Math.max(3, effectiveLineWidth + 1)];
};

const lineWidthForGeometry = ({
  isSelected,
  isPrimarySelected,
  isPointPickActive,
  isNumericReferencePickActive,
  isLinePickActive,
  modifierWidth
}: {
  isSelected: boolean;
  isPrimarySelected: boolean;
  isPointPickActive: boolean;
  isNumericReferencePickActive: boolean;
  isLinePickActive: boolean;
  modifierWidth?: number;
}) => {
  const legacyWidth = isPointPickActive
    ? DEFAULT_GEOMETRY_LINE_WIDTH
    : isNumericReferencePickActive || isLinePickActive
      ? EMPHASIZED_GEOMETRY_LINE_WIDTH
      : isPrimarySelected
        ? EMPHASIZED_GEOMETRY_LINE_WIDTH
        : isSelected
          ? EMPHASIZED_GEOMETRY_LINE_WIDTH
          : DEFAULT_GEOMETRY_LINE_WIDTH;
  const hasInteractionEmphasis = isPointPickActive || isNumericReferencePickActive ||
    isLinePickActive || isPrimarySelected || isSelected;
  return modifierWidth === undefined
    ? legacyWidth
    : hasInteractionEmphasis
      ? Math.max(modifierWidth, legacyWidth)
      : modifierWidth;
};

const applyGeometryStroke = ({
  ctx,
  elementId,
  effectiveDrawingModifierStrokes,
  resolvedStroke,
  defaultColor,
  isSelected,
  isPrimarySelected,
  isPointPickActive,
  isNumericReferencePickActive,
  isLinePickActive,
  canvasTheme
}: {
  ctx: CanvasRenderingContext2D;
  elementId: ElementId;
  effectiveDrawingModifierStrokes?: ReadonlyMap<ElementId, DrawingModifierStroke>;
  resolvedStroke?: DrawingModifierStroke;
  defaultColor: string;
  isSelected: boolean;
  isPrimarySelected: boolean;
  isPointPickActive: boolean;
  isNumericReferencePickActive: boolean;
  isLinePickActive: boolean;
  canvasTheme: CanvasTheme;
}) => {
  const modifierStroke = resolvedStroke ?? effectiveDrawingModifierStrokes?.get(elementId);
  const lineWidth = lineWidthForGeometry({
    isSelected,
    isPrimarySelected,
    isPointPickActive,
    isNumericReferencePickActive,
    isLinePickActive,
    modifierWidth: modifierStroke?.widthPx
  });
  const documentColor = modifierStroke
    ? drawingModifierColor(modifierStroke, canvasTheme)
    : defaultColor;
  ctx.strokeStyle = strokeStyleForGeometry({
    isPointPickActive,
    isNumericReferencePickActive,
    isLinePickActive,
    defaultColor: documentColor,
    canvasTheme
  });
  ctx.lineWidth = lineWidth;
  // Every geometry establishes its own dash state. Interaction emphasis may
  // change color/width, but never replaces the document's explicit dash style.
  ctx.setLineDash(modifierStroke ? drawingModifierDash(modifierStroke.style, lineWidth) : []);
  return lineWidth > 0;
};

const drawRetainedErrorGeometry = (
  ctx: CanvasRenderingContext2D,
  size: ViewportSize,
  viewport: CanvasViewport,
  theme: CanvasTheme,
  shape: CanvasErrorShape,
  showName: boolean
) => {
  ctx.save();
  ctx.beginPath();
  let anchor;
  if (shape.kind === "point") {
    anchor = worldToScreen(shape, size, viewport);
    ctx.arc(anchor.x, anchor.y, 3, 0, Math.PI * 2);
  } else if (shape.kind === "line") {
    const start = worldToScreen(shape.start, size, viewport);
    const end = worldToScreen(shape.end, size, viewport);
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(end.x, end.y);
    anchor = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  } else if (shape.kind === "arcLine") {
    traceCanvasArc(ctx, size, viewport, shape);
    anchor = worldToScreen(shape.start, size, viewport);
  } else {
    const firstSegment = shape.segments[0];
    if (!firstSegment) { ctx.restore(); return; }
    traceCanvasSegments(ctx, size, viewport, shape.segments);
    anchor = worldToScreen(firstSegment.start, size, viewport);
  }
  ctx.strokeStyle = theme.error;
  ctx.globalAlpha = 0.28;
  ctx.lineWidth = 8;
  ctx.setLineDash([]);
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.lineWidth = 1.5;
  ctx.setLineDash([5, 4]);
  ctx.stroke();

  const { x, y } = anchor;
  ctx.setLineDash([]);
  ctx.fillStyle = theme.error;
  ctx.beginPath();
  ctx.moveTo(x, y - 18);
  ctx.lineTo(x + 8, y - 4);
  ctx.lineTo(x - 8, y - 4);
  ctx.lineTo(x, y - 18);
  ctx.fill();

  ctx.strokeStyle = theme.background;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(x, y - 13);
  ctx.lineTo(x, y - 9);
  ctx.moveTo(x, y - 6.5);
  ctx.lineTo(x, y - 6.4);
  ctx.stroke();
  if (showName && shape.name.trim()) {
    ctx.fillStyle = theme.error;
    ctx.font = "12px sans-serif";
    ctx.fillText(shape.name, x + 11, y - 6);
  }
  ctx.restore();
};

export const renderCanvasGeometry = ({
  ctx,
  size,
  viewport,
  lines,
  arcs,
  curves,
  offsetLines,
  joinedPaths = [],
  polylines = [],
  mirrorCopyPreviews,
  images = [],
  points,
  drawingOrder,
  texts = [],
  fontFamily = "system-ui, sans-serif",
  visibleElementIds,
  selectedElementIdSet,
  selectedElementId,
  effectiveDrawingModifierStrokes,
  effectiveDrawingModifierResolutions,
  canvasFills,
  showCanvasFills = true,
  canvasTheme = LEGACY_CANVAS_THEME,
  canvasGridSettings = DEFAULT_CANVAS_GRID_SETTINGS,
  showCanvasPoints,
  retainedErrorGeometry = [],
  showCanvasGeometryNames = false,
  showCanvasPointNames = false,
  isPointPickActive,
  isNumericReferencePickActive,
  isLinePickActive,
  onImageAssetSettled
}: RenderCanvasGeometryArgs) => {
  drawGrid(ctx, size, viewport, canvasTheme, canvasGridSettings);

  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const mirrorGroups = Array.from(mirrorCopyPreviews ?? [], ([ownerElementId, preview]) => ({
    ownerElementId, groups: visibleMirrorCopyPreviewGroups(ownerElementId, preview, visibleElementIds)
  }));
  const paintedFills = new Map<ElementId, number>();
  const finalOutlines: Array<() => void> = [];
  const drawGeometryPath = (elementId: ElementId, trace: () => void, mayFill = false) => {
    const isSelected = selectedElementIdSet.has(elementId);
    const isPrimarySelected = elementId === selectedElementId;
    const drawStroke = (emphasis: boolean) => {
      const shouldStroke = applyGeometryStroke({
        ctx, elementId, effectiveDrawingModifierStrokes, defaultColor: canvasTheme.foreground, canvasTheme,
        isSelected: emphasis && isSelected, isPrimarySelected: emphasis && isPrimarySelected,
        isPointPickActive: emphasis && isPointPickActive,
        isNumericReferencePickActive: emphasis && isNumericReferencePickActive,
        isLinePickActive: emphasis && isLinePickActive
      });
      if (shouldStroke) ctx.stroke();
    };
    ctx.beginPath();
    trace();
    const fill = showCanvasFills && mayFill ? canvasFills?.get(elementId) : undefined;
    if (fill) {
      paintCanvasFill(ctx, fill.paint, canvasTheme);
      paintedFills.set(elementId, paintedFills.size);
    }
    const needsOverlay = isSelected || isPrimarySelected || isPointPickActive ||
      isNumericReferencePickActive || isLinePickActive;
    drawStroke(!needsOverlay);
    if (needsOverlay) finalOutlines.push(() => {
      ctx.beginPath();
      trace();
      drawStroke(true);
    });
  };

  const drawImages = () => { for (const item of images) {
    if (!visibleElementIds.has(item.image.elementId)) continue;
    const isSelected = selectedElementIdSet.has(item.image.elementId);
    const isPrimarySelected = item.image.elementId === selectedElementId;
    const asset = imageAssetForSource(item.sourceUrl, onImageAssetSettled);
    paintCanvasImageProjection(ctx,item.image,size,viewport,(width,height)=>{
      if (asset.status === "loaded") {
        ctx.drawImage(asset.image, 0, 0, width, height);
      } else {
        ctx.fillStyle = canvasTheme.background;
        ctx.strokeStyle = asset.status === "error" ? canvasTheme.error : canvasTheme.muted;
        ctx.lineWidth = 1;
        ctx.fillRect(0, 0, width, height);
        ctx.strokeRect(0, 0, width, height);
      }
    });

    if (isSelected || isPrimarySelected) {
      const outline = () => {
        ctx.beginPath();
        item.corners.forEach((corner, index) => {
          if (index === 0) ctx.moveTo(corner.x, corner.y);
          else ctx.lineTo(corner.x, corner.y);
        });
        ctx.closePath();
        ctx.strokeStyle = canvasTheme.selection;
        ctx.lineWidth = isPrimarySelected ? 1.5 : 1;
        ctx.setLineDash([6, 4]);
        ctx.stroke();
        ctx.setLineDash([]);
      };
      finalOutlines.push(outline);
    }
  }};

  const drawLines = (items = lines) => { for (const line of items) {
    if (!visibleElementIds.has(line.elementId)) continue;
    drawGeometryPath(line.elementId, () => {
      const start = worldToScreen(line.start, size, viewport);
      const end = worldToScreen(line.end, size, viewport);
      ctx.moveTo(start.x, start.y);
      ctx.lineTo(end.x, end.y);
    });
  }};

  const drawArcs = (items = arcs) => { for (const arc of items) {
    if (!visibleElementIds.has(arc.elementId)) continue;
    drawGeometryPath(arc.elementId, () => traceCanvasArc(ctx, size, viewport, arc));
  }};

  const drawCurves = (items = curves) => { for (const curve of items) {
    if (!visibleElementIds.has(curve.elementId)) continue;
    drawGeometryPath(curve.elementId, () => traceCanvasSegments(ctx, size, viewport, curve.segments));
  }};

  const drawSegmentedPaths = (paths: readonly (ComputedOffsetLine | (ComputedJoinedPath & {preserveGaps?: boolean}) | ComputedPolyline)[]) => {
    for (const path of paths) {
      if (!visibleElementIds.has(path.elementId)) continue;
      drawGeometryPath(path.elementId, () => traceCanvasSegments(ctx, size, viewport, path.segments, path.kind==="offsetLine" || (path.kind==="joinedPath" && path.preserveGaps===true)), true);
    }
  };

  const drawPoints = (overlay = false) => { for (const point of points) {
    if (!visibleElementIds.has(point.elementId)) continue;
    const isSelected = selectedElementIdSet.has(point.elementId);
    const isPrimarySelected = point.elementId === selectedElementId;
    if (!showCanvasPoints && !isSelected && !isPointPickActive) continue;
    const emphasized = isSelected || isPrimarySelected || isPointPickActive || isNumericReferencePickActive || isLinePickActive;
    if (overlay !== emphasized) continue;
    const screen = worldToScreen(point, size, viewport);
    const pointStroke = effectiveDrawingModifierStrokes?.get(point.elementId);
    const pointColor = pointStroke
      ? drawingModifierColor(pointStroke, canvasTheme)
      : canvasTheme.foreground;
    ctx.beginPath();
    ctx.arc(
      screen.x,
      screen.y,
      isPointPickActive
        ? 5.75
        : isNumericReferencePickActive
          ? 3.5
          : isLinePickActive
            ? 3.5
            : isPrimarySelected
              ? 3.5
              : isSelected
                ? 3.25
                : 4,
      0,
      Math.PI * 2
    );
    ctx.fillStyle = isPointPickActive
      ? canvasTheme.background
      : isNumericReferencePickActive || isLinePickActive
        ? canvasTheme.background
        : isSelected
          ? "transparent"
          : canvasTheme.background;
    ctx.strokeStyle = isPointPickActive
      ? canvasTheme.pickCandidate
      : isNumericReferencePickActive || isLinePickActive
        ? canvasTheme.pickCandidate
        : pointColor;
    const legacyPointWidth = isPointPickActive
      ? 2.5
      : isNumericReferencePickActive || isLinePickActive
        ? 1.25
        : isSelected
          ? 1.25
        : 2;
    const pointInteraction = isPointPickActive || isNumericReferencePickActive || isLinePickActive || isSelected || isPrimarySelected;
    const pointLineWidth = pointStroke && pointInteraction
      ? Math.max(pointStroke.widthPx, legacyPointWidth)
      : pointStroke?.widthPx ?? legacyPointWidth;
    ctx.lineWidth = pointLineWidth;
    ctx.setLineDash(pointStroke ? drawingModifierDash(pointStroke.style, pointLineWidth) : []);
    ctx.fill();
    if (pointLineWidth > 0) ctx.stroke();
  }};

  const drawErrorOverlay = () => {
    for (const shape of retainedErrorGeometry) {
      if (!visibleElementIds.has(shape.elementId) || (shape.kind === "point" && !showCanvasPoints)) continue;
      drawRetainedErrorGeometry(ctx, size, viewport, canvasTheme, shape,
        shape.kind === "point" ? showCanvasPointNames : showCanvasGeometryNames);
    }
  };
  const drawMirrors = (items = mirrorGroups) => {
    if (!items.length) return;
    ctx.save();
    try {
      for (const { ownerElementId, groups } of items) {
        for (const group of groups) {
          const fill = mirrorCopyPreviewFill(group, showCanvasFills);
          ctx.beginPath();
          traceCanvasSegments(ctx, size, viewport, group.segments);
          if (fill) paintCanvasFill(ctx, fill, canvasTheme);
          if (!mirrorCopyPreviewHasStroke(group)) continue;
          const selected = selectedElementIdSet.has(ownerElementId);
          const primary = selectedElementId === ownerElementId;
          const stroke = (emphasis: boolean) => {
            const shouldStroke = applyGeometryStroke({
              ctx,
              elementId: ownerElementId,
              resolvedStroke: group.stroke,
              defaultColor: canvasTheme.foreground,
              isSelected: emphasis && selected,
              isPrimarySelected: emphasis && primary,
              isPointPickActive: false,
              isNumericReferencePickActive: false,
              isLinePickActive: false,
              canvasTheme
            });
            if (shouldStroke) ctx.stroke();
          };
          stroke(false);
          if (selected || primary) finalOutlines.push(() => {
            ctx.save();
            try {
              ctx.beginPath();
              traceCanvasSegments(ctx, size, viewport, group.segments);
              stroke(true);
            } finally {
              ctx.restore();
            }
          });
        }
      }
    } finally {
      ctx.restore();
    }
  };

  const drawText = ({ text, screen, fontSizePx, labelReceipt }: CanvasOverlayText) => {
    if (!visibleElementIds.has(text.elementId) || fontSizePx <= 0) return;
    const stroke = effectiveDrawingModifierStrokes?.get(text.elementId);
    ctx.save();
    ctx.translate(screen.x, screen.y);
    if (text.angleDeg) ctx.rotate(-((text.angleDeg % 360) * Math.PI / 180));
    const positioned = text.anchorPosition && text.anchorPosition !== "topLeft";
    const layout = positioned ? resolveLogicalTextLayout(text.text, fontSizePx, labelReceipt) : undefined;
    if (layout) {
      const aligned = textAnchorInBlock(layout, text.anchorPosition);
      ctx.translate(-aligned.x, aligned.y);
    }
    ctx.font = `${fontSizePx}px ${fontFamily}`;
    ctx.textAlign = "start";
    ctx.textBaseline = "alphabetic";
    ctx.lineWidth = 3;
    ctx.strokeStyle = canvasTheme.background;
    const background = resolveTextBackgroundPaint(
      effectiveDrawingModifierResolutions?.get(text.elementId)?.background?.value, canvasTheme.background
    );
    let paintedBackdrop = false;
    if (background) {
      const bounds = textBackgroundBounds(layout ?? resolveLogicalTextLayout(text.text, fontSizePx, labelReceipt), labelReceipt !== undefined);
      if (bounds) {
        ctx.save();
        ctx.globalAlpha = 1;
        ctx.fillStyle = canvasPaintColor(background, canvasTheme);
        ctx.fillRect(bounds.minX, -bounds.maxY, bounds.maxX - bounds.minX, bounds.maxY - bounds.minY);
        paintedBackdrop = true;
        ctx.restore();
      }
    }
    ctx.fillStyle = stroke ? drawingModifierColor(stroke, canvasTheme) : canvasTheme.foreground;
    ctx.setLineDash([]);
    for (const [line, contents] of text.text.replace(/\r\n?/g, "\n").split("\n").entries()) {
      const y = (TEXT_LAYOUT_ASCENT_EM + line * TEXT_LAYOUT_LINE_HEIGHT_EM) * fontSizePx;
      // The backdrop already separates this label from the drawing. A
      // Canvas-colored halo on top would alter the glyphs in light themes.
      if (!paintedBackdrop) ctx.strokeText(contents, 0, y);
      ctx.fillText(contents, 0, y);
    }
    ctx.restore();
  };

  drawImages();
  const drawing = new Map<ElementId, () => void>();
  for (const line of lines) drawing.set(line.elementId, () => drawLines([line]));
  for (const arc of arcs) drawing.set(arc.elementId, () => drawArcs([arc]));
  for (const curve of curves) drawing.set(curve.elementId, () => drawCurves([curve]));
  for (const paths of [polylines, offsetLines, joinedPaths]) {
    for (const path of paths) drawing.set(path.elementId, () => drawSegmentedPaths([path]));
  }
  for (const mirror of mirrorGroups) drawing.set(mirror.ownerElementId, () => drawMirrors([mirror]));
  for (const label of texts) drawing.set(label.text.elementId, () => drawText(label));
  for (const id of drawingOrder.ids) drawing.get(id)?.();
  drawPoints();
  finalOutlines.forEach(draw => draw());
  drawPoints(true);
  drawErrorOverlay();
  return paintedFills;
};
